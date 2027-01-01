// ============================================================
// cambioNelTempo.js -- a phone, its Mini and the clock, for the tests of a change
// of hours or of profile (cause 7 of the phase 1, decision 1 of 2026-12-31).
// SENTINEL_FO_CAMBIO_NEL_TEMPO
// ============================================================
// The real thunks, the real reducer, the real plan and the real memory in
// localStorage; a fake Mini that keeps its farmaco, its rows and its log. What
// the app offers is read from the selectors the cards are drawn from. The caller
// fakes Date, and only Date.

import { vi } from 'vitest';
import { createActions } from '../state/actions.js';
import { reducer, initialState } from '../state/reducer.js';
import { selectDosiCheAspettano, selectStatiCard, selectToday } from '../state/selectors.js';
import { vociDelCalendario } from '../domain/pubblicatore.js';
import { chiaveEsito } from '../domain/esitoRegistrazione.js';
import { RepositoryError } from '../data/repository/RepositoryError.js';
import { IERI, OGGI, DOMANI, PROFILI, FARMACO, al, farmacoDi, registroDi } from './orariDiProva.js';

const copia = (x) => JSON.parse(JSON.stringify(x));
const errore = (dati) => Object.assign(new RepositoryError({ code: 'SALVATAGGIO', message: 'x' }), dati);

/**
 * A phone and its Mini, opened at `quando` of today. `mini.risposta` says how the
 * next save ends: 'scrive', 'rifiuta', 'tace' (nothing written, no answer),
 * 'scrive_e_tace', 'mai' (the request never ends).
 */
export async function telefono({
  righe, farmaco = {}, profilo = 1, quando, nonRegistrate, prese, registro, esiti = {}, simili = [],
}) {
  localStorage.clear();
  vi.setSystemTime(al(OGGI, quando));
  let profili = PROFILI.map((p) => ({ ...p, attivo: p.id === profilo ? 1 : 0 }));
  const f = { ...FARMACO, ...farmacoDi(righe), ...farmaco };
  const conNumero = (elenco, id) => elenco.map((r, i) => ({ id: id * 100 + i, farmaco_id: id, ...r }));
  const righeDelLog = registro ?? registroDi({
    farmaco: f, righe, profilo: profili.find((p) => p.attivo), ms: Date.now(), nonRegistrate, prese,
  });
  const mini = {
    farmaci: [f, ...simili.map((s) => s.farmaco)],
    orari: [...conNumero(righe, f.id), ...simili.flatMap((s) => conNumero(s.righe, s.farmaco.id))],
    log: new Map(righeDelLog.map((l) => [chiaveEsito(l), l])),
    risposta: 'scrive',
  };
  const mandate = []; // the rows of the registrations, as they left
  const invii = []; // what localStorage held when each change left
  let esitiSalvati = esiti;

  const scrivi = ({ id, farmaco: dati, orari }) => {
    const scritto = { ...mini.farmaci.find((x) => x.id === id), ...dati, id };
    mini.farmaci = mini.farmaci.map((x) => (x.id === id ? scritto : x));
    mini.orari = [...mini.orari.filter((o) => o.farmaco_id !== id), ...conNumero(orari, id)];
    return { farmaco: copia(scritto), orari: copia(mini.orari.filter((o) => o.farmaco_id === id)), copia: true };
  };
  const repo = {
    getProfili: async () => copia(profili),
    getFarmaci: async () => copia(mini.farmaci),
    getAllOrari: async () => copia(mini.orari),
    getAllSettings: async () => [],
    getLogByRange: async (da, a) => copia([...mini.log.values()].filter((l) => l.data >= da && l.data <= a)),
    outboxCounts: async () => ({ pending: 0, parked: 0 }),
    elencaRimaste: async () => [],
    leggiEsiti: () => esitiSalvati,
    salvaEsiti: async (e) => { esitiSalvati = e; },
    ascoltaEsiti: () => () => {},
    upsertLogsBatch: async (logs) => {
      mandate.push(...copia(logs));
      logs.forEach((l) => mini.log.set(chiaveEsito(l), l));
      return logs;
    },
    salvaFarmaco: async (richiesta) => {
      invii.push({ ...localStorage });
      if (mini.risposta === 'rifiuta') throw errore({ esito: 'non_salvato', causa: 'rifiuto', motivo: 'no' });
      if (mini.risposta === 'tace') throw errore({ esito: 'non_si_sa' });
      if (mini.risposta === 'mai') return new Promise(() => {});
      const scritto = scrivi(richiesta);
      if (mini.risposta === 'scrive_e_tace') throw errore({ esito: 'non_si_sa' });
      return scritto;
    },
    leggiElenco: async () => (
      ['tace', 'mai'].includes(mini.risposta) ? null : { farmaci: copia(mini.farmaci), orari: copia(mini.orari) }
    ),
    setProfiloAttivoConCleanup: async (id, daTogliere) => {
      invii.push({ ...localStorage });
      if (mini.risposta === 'rifiuta') throw new RepositoryError({ code: 'TRANSACTION_ABORT', message: 'x' });
      profili = profili.map((p) => ({ ...p, attivo: p.id === id ? 1 : 0 }));
      for (const l of daTogliere) mini.log.delete(chiaveEsito(l));
    },
    updateProfilo: async (id, patch) => {
      invii.push({ ...localStorage });
      if (mini.risposta === 'rifiuta') throw new RepositoryError({ code: 'TRANSACTION_ABORT', message: 'x' });
      profili = profili.map((p) => (p.id === id ? { ...p, ...patch } : p));
    },
  };

  const quiete = async () => { for (let i = 0; i < 60; i += 1) await null; };
  let state;
  let actions;
  const w = {
    mini,
    repo,
    mandate,
    invii,
    quiete,
    stato: () => state,
    azioni: () => actions,
    dose: (giorno, numero) => state.plan.find((e) => e.key === `${giorno}-1-${numero}`),
    /** The app opened, or closed and opened again, on what the phone and the Mini hold. */
    async apri() {
      state = { ...initialState };
      actions = createActions({ dispatch: (a) => { state = reducer(state, a); }, getState: () => state, repo });
      await actions.init();
      await quiete();
      return w;
    },
    /** The clock moves on; at midnight the plan is built again, as AppContext does. */
    async vai(hhmm, giorno = OGGI) {
      vi.setSystemTime(al(giorno, hhmm));
      if (selectToday(state) !== state.lastBuiltForDay) await actions.rebuildPlan();
    },
    /** One change: `righe`, the fields of the farmaco, a profile to activate, or to edit. */
    async cambia({ alle, righe: nuove, farmaco: campi = {}, profilo: attiva, modifica }) {
      if (alle) await w.vai(alle);
      let esito;
      if (attiva) esito = await actions.attivaProfilo(attiva);
      else if (modifica) esito = await actions.updateProfilo(modifica.id, modifica.patch);
      else {
        const { id, ...prima } = state.farmaci.find((x) => x.id === 1);
        esito = actions.updateFarmaco(
          id, { ...prima, ...(nuove ? farmacoDi(nuove) : {}), ...campi }, nuove, { id: `scheda-${invii.length}`, n: 1 }
        );
        if (mini.risposta === 'mai') {
          await quiete();
          return null;
        }
        esito = await esito;
      }
      await quiete();
      return esito;
    },
    /** The doses of a day as their cards say: 'HH:MM number what-it-offers'. */
    carte(giorno, farmacoId = 1) {
      const stati = selectStatiCard(state);
      const aspettano = selectDosiCheAspettano(state);
      return state.plan.filter((e) => e.dateStr === giorno && e.farmaco.id === farmacoId).map((e) => {
        const s = stati.get(e.key);
        const tasto = ['prossima', 'in_attesa', 'in_ritardo', 'copia'].includes(s);
        const offre = tasto ? (aspettano.has(e.key) ? 'aspetta' : 'PRESA') : s;
        return `${e.ora_prevista} ${e.orario.dose_numero} ${offre}${e.tolta ? ' tolta' : ''}`;
      });
    },
    tutte: () => ({ ieri: w.carte(IERI), oggi: w.carte(OGGI), domani: w.carte(DOMANI) }),
    /** The reminders the phone publishes: 'day HH:MM number'. */
    calendario: () => vociDelCalendario(state.plan).map((v) => (
      `${v.data} ${new Date(v.istante_ms).toTimeString().slice(0, 5)} ${v.dose_numero}`
    )),
  };
  return w.apri();
}
