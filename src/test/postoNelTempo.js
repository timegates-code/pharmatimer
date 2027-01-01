// ============================================================
// postoNelTempo.js -- a phone, its Mini and the clock, for the tests that follow
// PRESA over time: state/selectors.posto.test.js (the table of F1 1.4) and
// state/selectors.sequenze.*.test.js (sequences of prese and undos).
// SENTINEL_RA_POSTO_NEL_TEMPO
// ============================================================
// The real thunks, the real reducer, the real plan; a fake Mini that keeps its
// rows; one farmaco. The caller fakes Date, and only Date.
//
// What the app proposes is read from the selectors the cards are drawn from.
// What must hold (`controlla`, `condizioni`) is computed here from the rows of the
// Mini, from its answers and from the gestures made, never from the rules under test.
//
// Since 2027-01-01 (cause 5, warnings 6 and 15) the reads of the log take time: one
// may be on its way while the person taps, come back after another one asked later, or
// fall on the copy of the phone; and a second phone may write on the same Mini.

import { vi } from 'vitest';
import { createActions } from '../state/actions.js';
import { reducer, initialState } from '../state/reducer.js';
import { selectDosiCheAspettano, selectStatiCard, selectToday } from '../state/selectors.js';
import {
  bersaglioDi, chiaveEsito, classificaEsito, presaNellEsito, valoriDellaDose,
} from '../domain/esitoRegistrazione.js';
import { buildLogWrite } from '../domain/recalc.js';
import { adesso as momentoDellApp } from '../domain/registro.js';
import { buildMultiDayPlan } from '../domain/planBuilder.js';
import { PLAN_DAYS_BEFORE, PLAN_TOTAL_DAYS } from '../domain/constants.js';
import { addDays } from '../utils/time.js';
import { dado } from './dado.js';

export const IERI = '2026-12-29';
export const OGGI = '2026-12-30';
export const DOMANI = '2026-12-31';
export const MIN = 60_000;
/** T + n, in ms. */
export const N = 60 * MIN;
export const ESITI = ['riuscita', 'in_corso', 'da_verificare', 'non_registrata', 'rifiutata'];

const PROFILO = {
  id: 1, nome_profilo: 'Test', ora_sveglia: '07:00', ora_colazione: '08:00', ora_pranzo: '13:00', ora_cena: '20:00',
  ora_sonno: '23:00', attivo: 1,
};
const CHIUSI = ['presa', 'saltata', 'sospesa'];
const CON_IL_TASTO = ['prossima', 'in_attesa', 'in_ritardo', 'copia'];

export const al = (giorno, hhmm) => new Date(`${giorno}T${hhmm}:00`).getTime();
export const chiave = (giorno, dose) => `${giorno}-1-${dose}`;
const due = (n) => String(n).padStart(2, '0');
const hhmmDi = (ms) => new Date(ms).toTimeString().slice(0, 5);
const aperta = (e) => e.stato === 'prevista' || e.stato === 'ricalcolata';
const chiusa = (riga) => CHIUSI.includes(riga?.stato);
const pillolaDi = (riga) => al(riga.ora_effettiva.slice(0, 10), riga.ora_effettiva.slice(11, 16));
const senza = (mappa, key) => new Map([...mappa].filter(([k]) => k !== key));
/** The row of a dose taken, as an undo leaves it. */
const riaperta = (riga) => ({
  ...riga, stato: riga.ora_ricalcolata ? 'ricalcolata' : 'prevista', ora_effettiva: null, delta_minuti: null,
});

function parete(ms) {
  const d = new Date(ms);
  return {
    dataEffettiva: `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`,
    oraEffettiva: hhmmDi(ms),
  };
}

/** The hour a dose has now, from an entry of the plan or a row of the Mini. */
function oraDella(dose, giorno) {
  const r = dose.ora_ricalcolata;
  return r ? al(r.slice(0, 10), r.slice(11, 16)) : al(giorno, dose.ora_prevista.slice(0, 5));
}

/**
 * A phone and its Mini, at `quando`. With `ieriPrese` the Mini holds the doses
 * of yesterday taken at their hour. Each gesture says how its request ends:
 * one of ESITI, or 'trovata' -- the answer is lost, and the reread right after
 * finds it written. Whatever is asked, the Mini says no to a dose it holds closed,
 * and to the undo of one it holds open, as the real one does. Without `trovate` a reread
 * says how the doses it was asked for are, and not the rows it has read.
 */
export async function mondo(tipo, ore, quando, ieriPrese, { trovate = true } = {}) {
  vi.setSystemTime(quando);
  const farmaco = {
    id: 1, nome: 'Prova', funzione: '', tipo_frequenza: tipo, intervallo_ore: tipo === 'intervallo' ? 24 / ore.length : null,
    intervallo_minimo_ore: null, dosi_giornaliere: ore.length, relazione_pasto: 'indifferente', data_inizio: '2026-12-01',
    data_fine: null, attivo: 1,
  };
  const orari = ore.map((hhmm, i) => ({
    id: i + 1, farmaco_id: 1, dose_numero: i + 1, ancora_riferimento: 'assoluto',
    offset_minuti: Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)),
  }));

  const mini = new Map(!ieriPrese ? [] : ore.map((hhmm, i) => [chiave(IERI, i + 1), {
    farmaco_id: 1, data: IERI, dose_numero: i + 1, ora_prevista: hhmm, ora_effettiva: `${IERI}T${hhmm}:00`,
    delta_minuti: 0, ora_ricalcolata: null, gap_minuti: 0, recupero_minuti: 0, stato: 'presa', note: null,
  }]));
  const persi = new Map(); // the requests whose answer was lost: their rows, and their targa
  const inViaggio = new Map(); // the requests the Mini has not answered yet: how each ends
  const letture = []; // the reads of the log on their way, in the order they were asked
  const cadute = new WeakSet(); // the answers that came from the copy of the phone
  const dichiarate = new Map(); // the prese declared and not registered: their pill
  const saltate = new Set(); // the doses on which a person tapped "Saltata"
  let come = 'riuscita';
  let trattiene = false;
  let senzaElenco = false;
  let senzaRicalcolo = false;
  let ascolta = null;
  let state = { ...initialState };

  // What the cards have been told of each dose, from the answers of the Mini: its row, and
  // the number of the moment it was asked for, or confirmed (`quando` is the app's own).
  let numero = 0;
  let noto = new Map();
  // And what the guardian knows, which is the copy of the phone. It may be more: after a
  // registration it reads those days again, and tells nobody.
  let guardiano = new Map();
  // The doses confirmed one by one, and not by a read of the log: when, here and for the app.
  const confermate = new Map();
  const confermateAllApp = new Map();
  const mancanti = new Set(); // the doses whose last row did not get into the copy
  let inVolo = new Map(); // the gestures of this phone with no answer yet: key -> op
  const momento = () => ({ noto, inVolo, dichiarate: new Set(dichiarate.keys()) });
  let prima = momento(); // as it was when the step began
  let rotta = null;

  const segna = (mappa, nota) => {
    const key = chiaveEsito(nota.riga);
    return (mappa.get(key)?.dal ?? 0) <= nota.dal ? new Map(mappa).set(key, nota) : mappa;
  };
  const annota = (riga, dal, quando) => {
    noto = segna(noto, { riga, dal, quando });
    guardiano = segna(guardiano, { riga, dal, quando });
  };
  /** The guardian hears of these rows now, and the cards do not. */
  const soloIlGuardiano = (righe) => {
    numero += 1;
    const quando = momentoDellApp();
    for (const riga of righe) guardiano = segna(guardiano, { riga, dal: numero, quando });
  };
  const impara = (righe) => {
    numero += 1;
    const quando = momentoDellApp();
    for (const l of righe) {
      annota(l, numero, quando);
      confermate.set(chiaveEsito(l), numero);
      confermateAllApp.set(chiaveEsito(l), quando);
      // Registered, whoever did it: there is nothing left to declare.
      if (l.stato === 'presa') dichiarate.delete(chiaveEsito(l));
    }
  };
  /** What the answer to a gesture says: of its dose, and of the one after, if it was open. */
  const imparaGesto = ([sua, ...dopo]) => impara([sua, ...dopo.filter((l) => !chiusa(noto.get(chiaveEsito(l))?.riga))]);
  /**
   * What the reread of some doses says, asked at `chiesta`. A dose found closed is so from
   * now, but not over what was confirmed of it since. The rest is a read like any other.
   */
  const imparaRilette = (righe, chiesta, chieste, quando = momentoDellApp()) => {
    for (const l of righe) annota(l, chiesta, quando);
    impara(righe.filter((l) => {
      const key = chiaveEsito(l);
      return chieste.includes(key) && chiusa(l) && !(confermate.get(key) > chiesta);
    }));
  };
  /** The rows of the farmaco on the days of these doses, as a reread gives them. */
  const suiGiorniDi = (chiavi) => {
    const giorni = new Set(chiavi.map((k) => k.slice(0, 10)));
    return trovate ? [...mini.values()].filter((l) => giorni.has(l.data)) : [];
  };
  const nega = (riga) => chiusa(riga) === chiusa(mini.get(chiaveEsito(riga)));
  /** The Mini writes a gesture: its dose, and the one after only when it is open. */
  const scrivi = ([sua, dopo]) => {
    mini.set(chiaveEsito(sua), sua);
    if (!dopo || chiusa(mini.get(chiaveEsito(dopo))) || (sua.stato === 'presa' && senzaRicalcolo)) return [sua];
    mini.set(chiaveEsito(dopo), dopo);
    return [sua, dopo];
  };
  const classifica = (e, fatti = {}) => classificaEsito(e, {
    risposto: true, riga: mini.get(e.chiave) ?? null, rete: true, adessoMs: Infinity, attesaMs: 0, margineMs: 0, ...fatti,
  });

  /** The end of a request, as SyncRepository gives it: the rows accepted, or the outcome. */
  function finisce(fine, righe, op) {
    const [riga] = righe;
    const key = chiaveEsito(riga);
    if (inVolo.get(key) === op) inVolo = senza(inVolo, key);
    numero += 1;
    const targa = `targa-${numero}`;
    const esito = (nome, causa) => ({
      chiave: key, farmaco_id: 1, data: riga.data, dose_numero: riga.dose_numero, esito: nome, causa, op,
      presa: op === 'presa', ora_tocco: riga.ora_effettiva ?? null, inviata_ms: Date.now(),
      bersaglio: bersaglioDi(op, riga), ultima_risposta_ms: null, tailscale: false, stato_mini: null, ora_mini: null,
      quando_ms: Date.now(), ...valoriDellaDose(riga), client_op_id: targa,
    });
    const nonRiesce = (fatti) => Object.assign(new Error('Registrazione non riuscita'), {
      code: 'REGISTRAZIONE', registrate: [], esiti: [], righe: [], chiesta: momentoDellApp(), ...fatti,
    });
    const arrivata = fine === 'riuscita' || fine === 'trovata';
    if (arrivata && !nega(riga)) {
      const scritte = scrivi(righe);
      // The undo of a saltata is only the first step of its presa.
      if (op !== 'ripristina') dichiarate.delete(key);
      if (fine === 'trovata') {
        const lette = suiGiorniDi([key]);
        imparaRilette(lette, numero, [key]);
        throw nonRiesce({ registrate: [key], righe: lette });
      }
      // Only the answer to a presa says what became of the dose after.
      const dette = op === 'presa' ? scritte : righe;
      imparaGesto(dette);
      // SENTINEL_QV_RILETTURA_DEL_GUARDIANO -- the days of the gesture, when the Mini answers.
      if (!trattiene) soloIlGuardiano([...mini.values()].filter((l) => righe.some((r) => r.data === l.data)));
      return dette;
    }
    if (arrivata || fine === 'rifiutata') {
      const lette = suiGiorniDi([key]);
      const classificato = classifica(esito('rifiutata', arrivata ? 'chiusa' : 'altro'));
      imparaRilette(lette, numero, [key]);
      throw nonRiesce({ esiti: [classificato], righe: lette });
    }
    if (fine === 'da_verificare') persi.set(key, { righe, op, targa });
    throw nonRiesce({ esiti: [esito(fine, fine === 'da_verificare' ? 'mini' : 'offline')] });
  }

  const repo = {
    getProfili: async () => [PROFILO],
    getFarmaci: async () => [farmaco],
    getAllOrari: async () => orari,
    getAllSettings: async () => [],
    // The answer is the log as the Mini holds it when it is asked; it goes into the copy, and
    // it is the copy that is given.
    getLogByRange: (da, a) => {
      if (senzaElenco) return Promise.resolve(undefined);
      const entro = (l) => l.data >= da && l.data <= a;
      numero += 1;
      const chiesta = numero;
      const quando = momentoDellApp();
      const righe = [...mini.values()].filter(entro);
      const arriva = () => {
        for (const riga of righe) guardiano = segna(guardiano, { riga, dal: chiesta, quando });
        const sue = [...guardiano.values()].map((x) => x.riga).filter(entro);
        for (const riga of sue) noto = segna(noto, { riga, dal: chiesta, quando });
        return sue;
      };
      const cade = () => {
        const sue = [...guardiano].map(([key, { riga }]) => (mancanti.has(key) ? riaperta(riga) : riga)).filter(entro);
        cadute.add(sue);
        for (const nota of guardiano.values()) if (entro(nota.riga)) noto = segna(noto, nota);
        return sue;
      };
      if (!trattiene) return Promise.resolve(arriva());
      return new Promise((risolvi) => {
        letture.push({ arriva: () => risolvi(arriva()), cade: () => risolvi(cade()) });
      });
    },
    dallaCopia: (righe) => cadute.has(righe),
    noto: (da, a) => [...guardiano].filter(([, { riga }]) => riga.data >= da && riga.data <= a)
      .map(([key, { riga, quando }]) => ({ riga, numero: quando, copia: false, confermata: confermateAllApp.get(key) ?? 0 })),
    outboxCounts: async () => ({ pending: 0, parked: 0 }),
    elencaRimaste: async () => [],
    leggiEsiti: () => ({}),
    salvaEsiti: async () => {},
    ascoltaEsiti: (fn) => {
      ascolta = fn;
      return () => {};
    },
    leggiDoseDalMini: async (d) => {
      const riga = mini.get(chiave(d.data, d.dose_numero)) ?? null;
      if (riga) impara([riga]);
      return { risposto: true, riga };
    },
    // One at a time, in the order of the taps, as the guardian sends them: behind one on
    // its way the others wait.
    upsertLogsBatch: async (righe, op) => {
      if (come !== 'in_corso' && inViaggio.size === 0) return finisce(come, righe, op);
      return new Promise((risolvi, rifiuta) => {
        const key = chiaveEsito(righe[0]);
        inViaggio.set(key, (fine) => {
          inViaggio.delete(key);
          try {
            risolvi(finisce(fine, righe, op));
          } catch (err) {
            rifiuta(err);
          }
        });
      });
    },
    // The lost requests had arrived, or not. The answer has what the Mini holds when it is
    // asked, and is judged when it comes, as the guardian does: meanwhile the request may
    // have ended, or the person tapped again.
    rileggiEsiti: (aperti) => {
      numero += 1;
      const chiesta = numero;
      const quando = momentoDellApp();
      for (const { chiave: key } of aperti) {
        const perso = persi.get(key);
        if (perso && come === 'riuscita' && !nega(perso.righe[0])) scrivi(perso.righe);
        // While the answer travels, one that has not arrived may still do.
        if (come === 'riuscita' || !trattiene) persi.delete(key);
      }
      const sulMini = new Map(aperti.map((e) => [e.chiave, mini.get(e.chiave) ?? null]));
      const righe = suiGiorniDi([...sulMini.keys()]);
      const arriva = () => {
        const registrate = [];
        const esiti = [];
        for (const e of aperti) {
          const nuovo = classifica(e, { riga: sulMini.get(e.chiave), aperta: persi.has(e.chiave) });
          if (nuovo !== null) esiti.push(nuovo);
          else {
            registrate.push(e.chiave);
            if (state.esiti[e.chiave] === e) dichiarate.delete(e.chiave);
          }
        }
        imparaRilette(righe, chiesta, [...sulMini.keys()], quando);
        return { registrate, esiti, righe, risposto: true };
      };
      const cade = () => ({ registrate: [], esiti: aperti.map((e) => classifica(e, { risposto: false })), righe: [], risposto: false });
      if (!trattiene) return Promise.resolve(arriva());
      return new Promise((risolvi) => {
        letture.push({ arriva: () => risolvi(arriva()), cade: () => risolvi(cade()) });
      });
    },
  };

  /**
   * The conditions 1 and 2 of 2027-01-01, on the cards as they are now. While a step is
   * on its way they are asked of what the phone knew before it AND of what it knows since:
   * a dose held in both never has PRESA, not even for the time of one drawing. The
   * condition 3 is in `noto`: a read asked after a gesture has taken its place there.
   * SENTINEL_QV_CONDIZIONI
   */
  function condizioni() {
    const stati = selectStatiCard(state);
    const momenti = [prima, momento()];
    for (const e of state.plan) {
      const offre = stati.get(e.key);
      const registrata = (m) => m.noto.get(e.key)?.riga.stato === 'presa';
      const nota = (m) => registrata(m) && m.inVolo.get(e.key) !== 'annullaAssunzione';
      const tenuta = (m) => nota(m) || m.dichiarate.has(e.key);
      if (CON_IL_TASTO.includes(offre) ? momenti.every(tenuta) : offre === 'da_registrare' && momenti.every(nota)) {
        return `condizione 1: questo telefono sa ${e.key} presa, e la card e ${offre}`;
      }
      if (offre === 'presa' && !momenti.some((m) => registrata(m) || m.inVolo.get(e.key) === 'presa')) {
        return `condizione 2: ${e.key} dice Presa, e il Mini non l ha registrata`;
      }
    }
    return null;
  }

  const actions = createActions({
    dispatch: (a) => {
      const { plan, esiti } = state;
      state = reducer(state, a);
      const cambiate = state.plan !== plan || state.esiti !== esiti;
      if (cambiate && rotta === null && state.status === 'ready') rotta = condizioni();
    },
    getState: () => state,
    repo,
  });

  const quiete = async () => {
    for (let i = 0; i < 60; i += 1) await null;
  };

  /**
   * What the answer to a read may do to the outcomes: take them away, or say more of the same
   * gesture. One that had gone does not come back -- "Non registrata", on a dose the Mini has
   * registered -- and the one of a newer gesture stays as it is.
   * SENTINEL_QV_ESITO_CHE_TORNA
   */
  function dopoUnaLettura(erano) {
    const pillola = (e) => presaNellEsito(e)?.ora_tocco;
    for (const [key, e] of Object.entries(state.esiti)) {
      const era = erano[key];
      if (era === undefined) return `torna un esito che se n era andato: ${key}, ${e.esito}`;
      if (era !== e && (inVolo.has(key) || pillola(era) !== pillola(e))) {
        return `una lettura cambia l esito di un gesto piu nuovo: ${key}, da ${era.esito} a ${e.esito}`;
      }
    }
    return null;
  }

  /** One step, to its end or until it waits for the Mini. */
  async function passo(fai) {
    prima = momento();
    fai();
    await quiete();
    prima = momento();
    if (rotta === null) rotta = condizioni();
  }

  /** Run a gesture to its end, or until it waits for the Mini. */
  async function esegui(key, op, esitoDellaRichiesta, fai) {
    let fine = null;
    come = esitoDellaRichiesta;
    await passo(() => {
      if (op) inVolo = new Map(inVolo).set(key, op);
      fai().then((r) => {
        fine = r;
        if (!inViaggio.has(key)) inVolo = senza(inVolo, key);
      });
    });
    return fine;
  }

  const w = {
    tipo,
    mini,
    dichiarate,
    saltate,
    inViaggio,
    persi,
    letture,
    stato: () => state,
    noto: () => noto,
    inVolo: () => inVolo,
    /** The first of the conditions 1 and 2 that did not hold, at any moment; or null. */
    rotta: () => rotta,
    dose: (key) => state.plan.find((e) => e.key === key),
    /** The reads asked from now on, of the log or of some doses, wait for `lettura`, or come at once. */
    trattieni(si) {
      trattiene = si;
    },
    /** From now on a read gives something that is not a list, or not. */
    illeggibile(si) {
      senzaElenco = si;
    },
    /** From now on the Mini registers a presa and refuses to move the dose after it, or not. */
    rifiutaIlRicalcolo(si) {
      senzaRicalcolo = si;
    },
    /** The clock moves on; at midnight the plan is rebuilt, as AppContext does. */
    vai: (ms) => passo(() => {
      vi.setSystemTime(ms);
      if (selectToday(state) !== state.lastBuiltForDay) actions.rebuildPlan();
    }),
    /** A presa, from the door the app opens for that dose now. */
    presa(key, esito = 'riuscita', pillola = Date.now()) {
      const scelta = parete(pillola);
      dichiarate.set(key, al(scelta.dataEffettiva, scelta.oraEffettiva));
      return esegui(key, 'presa', esito, () => {
        if (!w.dose(key)) return actions.registraFuoriPiano(key, 'presa', scelta);
        return presaNellEsito(state.esiti[key]) === null ? actions.presa(key, scelta) : actions.correggiAPresa(key, scelta);
      });
    },
    annulla: (key, esito = 'riuscita') => esegui(key, 'annullaAssunzione', esito, () => actions.annullaAssunzione(key)),
    salta(key) {
      saltate.add(key);
      return esegui(key, 'salta', 'riuscita', () => actions.salta(key));
    },
    rileggi: (arrivate) => (
      esegui(null, null, arrivate ? 'riuscita' : 'non_registrata', () => actions.rileggiEsiti({ forza: true }))
    ),
    /** The Mini answers, late, the request of a gesture still on its way. */
    arriva: (key, fine = 'riuscita') => passo(() => {
      come = fine;
      inViaggio.get(key)(fine);
    }),
    /** The plan is read again: the network is back, or the app. */
    rilettura: () => passo(() => {
      actions.rebuildPlan();
    }),
    /** A read on its way comes back from the Mini ('arriva'), or falls on the copy ('cade'). */
    async lettura(quale, fine) {
      const erano = state.esiti;
      await passo(() => {
        const [l] = letture.splice(quale, 1);
        l[fine]();
      });
      if (rotta === null) rotta = dopoUnaLettura(erano);
    },
    /** The request of a dose da verificare ends, long after: the guardian says how. */
    inRitardo: (key) => passo(() => {
      const { righe, op, targa } = persi.get(key);
      persi.delete(key);
      come = 'riuscita';
      if (nega(righe[0])) {
        ascolta({ chiave: key, tipo: 'rifiutata', causa: 'chiusa', client_op_id: targa });
        return;
      }
      const scritte = scrivi(righe);
      const dette = op === 'presa' ? scritte : righe;
      // On the outcome of another gesture it says nothing: the reread that follows does.
      if (state.esiti[key]?.client_op_id === targa) {
        dichiarate.delete(key);
        imparaGesto(dette);
      } else soloIlGuardiano(dette.slice(0, 1));
      ascolta({ chiave: key, tipo: 'registrata', client_op_id: targa, righe: dette });
    }),
    /** The presa of this dose did not get into the copy, which has its row open: the phone is full. */
    copiaSenza(key) {
      mancanti.add(key);
    },
    /** The other phone of the person registers the dose, or undoes it: this one does not know. */
    altrove(key) {
      const riga = mini.get(key);
      if (riga?.stato === 'presa') {
        mini.set(key, riaperta(riga));
        return;
      }
      const { dataEffettiva, oraEffettiva } = parete(Date.now());
      mini.set(key, {
        ...buildLogWrite(w.dose(key)), ...riga, stato: 'presa', ora_effettiva: `${dataEffettiva}T${oraEffettiva}:00`, delta_minuti: 0,
      });
    },
    /** The plan of the day on screen, made again from the rows this phone knows. */
    rifatto: () => buildMultiDayPlan({
      profilo: PROFILO, farmaci: [farmaco], orari, logAssunzioni: [...noto.values()].map((x) => x.riga),
      startDate: addDays(state.lastBuiltForDay, -PLAN_DAYS_BEFORE), numDays: PLAN_TOTAL_DAYS,
    }),
    /** What the card of each dose offers now: 'PRESA', 'aspetta', or its state. */
    carte() {
      const stati = selectStatiCard(state);
      const aspettano = selectDosiCheAspettano(state);
      return new Map(state.plan.map((e) => {
        const s = stati.get(e.key);
        return [e.key, CON_IL_TASTO.includes(s) ? (aspettano.has(e.key) ? 'aspetta' : 'PRESA') : s];
      }));
    },
  };
  await actions.init();
  prima = momento();
  return w;
}

// ------------------------------------------------------------
// Sequences.
// ------------------------------------------------------------

export const SCHEMI_FISSI = [
  ['tre dosi lontane', 'fisso', ['08:00', '14:00', '20:00']],
  ['coi numeri non in ordine di ora', 'fisso', ['16:00', '00:00', '08:00']],
  ['due dosi a meno di un ora', 'fisso', ['08:00', '08:30', '14:00']],
  ['con una dose alle 23:30', 'fisso', ['08:00', '23:30']],
];
export const SCHEMI_A_INTERVALLO = [
  ['coi numeri in ordine di ora', 'intervallo', ['06:00', '14:00', '22:00']],
  ['con la terza dopo mezzanotte', 'intervallo', ['08:00', '16:00', '00:00']],
  ['a orari scelti', 'intervallo', ['12:30', '20:30', '23:30']],
  ['ogni 12 ore', 'intervallo', ['08:00', '20:00']],
];

/**
 * What a card says of a dose. Not the two marks that only a saltata leaves on the one
 * after, and every reread takes away: its sign, and the gap it passes on.
 */
const fatti = (e) => ['stato', 'ora_prevista', 'ora_ricalcolata', 'ora_effettiva', 'delta_minuti', 'recupero_minuti']
  .map((f) => e[f]).join(' ');

/** What must hold now. Returns the first thing that does not, or null. */
function controlla(w, carte) {
  const adesso = Date.now();
  const plan = w.stato().plan;
  const oraPer = (key) => {
    const e = w.dose(key);
    if (e) return oraDella(e, e.dateStr);
    const riga = w.mini.get(key) ?? w.stato().esiti[key];
    return oraDella(riga, riga.data);
  };
  if (w.rotta() !== null) return w.rotta();
  // SENTINEL_QV_PIANO_DEL_REGISTRO -- the plan on screen is the one of the rows this phone
  // knows, whatever gesture or read has brought it there: the premise of 2027-01-01.
  if (w.inVolo().size === 0) {
    const atteso = new Map(w.rifatto().map((e) => [e.key, fatti(e)]));
    const diversa = plan.find((e) => fatti(e) !== atteso.get(e.key));
    if (diversa) return `premessa: ${diversa.key} a schermo e ${fatti(diversa)}, dal registro ${atteso.get(diversa.key)}`;
  }
  // The prese declared: the rows this phone knows, of every day, and the gestures
  // not registered.
  const prese = new Map();
  for (const [key, { riga }] of w.noto()) {
    // SENTINEL_QV_ANNULLO_VERO -- open on the phone only when its undo is really on its
    // way. Until 2027-01-01 any presa of the Mini open on the phone was let pass here.
    if (riga.stato === 'presa' && w.inVolo().get(key) !== 'annullaAssunzione') prese.set(key, pillolaDi(riga));
  }
  for (const [key, pillola] of w.dichiarate) prese.set(key, pillola);

  for (const e of plan) {
    if (e.stato === 'saltata' && !w.saltate.has(e.key)) return `decisione 1: ${e.key} e saltata, e nessuno l ha toccata`;
    if (!aperta(e)) continue;
    const t = oraDella(e, e.dateStr);
    const offre = carte.get(e.key);
    if (t <= adesso && !['PRESA', 'da_registrare', 'bloccata'].includes(offre)) {
      return `proprieta 2: ${e.key} alla sua ora offre ${offre}`;
    }
    if (offre !== 'PRESA') continue;
    for (const [key, pillola] of prese) {
      if (key === e.key) return `una dose dichiarata ha PRESA: ${key}`;
      const tDichiarata = oraPer(key);
      const aMenoDiUnOra = w.tipo === 'fisso' && t >= tDichiarata && pillola < tDichiarata + N;
      if (t <= pillola && !aMenoDiUnOra) {
        return `proprieta 1: ${e.key} ha PRESA, e la pillola di ${key} e delle ${hhmmDi(pillola)}`;
      }
    }
    const tieneIlPosto = plan.find((z) => {
      const tz = oraDella(z, z.dateStr);
      return z.key !== e.key && tz < t && adesso < tz + N && (aperta(z) || w.dichiarate.has(z.key));
    });
    if (adesso < t && tieneIlPosto) return `decisione 7: ${e.key} ha PRESA, e ${tieneIlPosto.key} tiene il posto`;
  }
  for (const key of w.dichiarate.keys()) {
    if (presaNellEsito(w.stato().esiti[key]) === null) return `causa 2: ${key} ha perso la presa dichiarata`;
  }
  return null;
}

const daRifare = (e) => presaNellEsito(e) !== null && ['non_registrata', 'rifiutata'].includes(e.esito);

/**
 * The gestures the app offers now, and what the network and the other phone may do.
 * With `trovate` also what makes an outcome go away by itself: a lost presa found on the
 * Mini, at once or later, and one the other phone has registered (warning 6).
 */
function mosse(w, carte, scegli, trovate) {
  const adesso = Date.now();
  const { plan, esiti } = w.stato();
  const FINI = ['riuscita', 'riuscita', 'riuscita', 'da_verificare', 'non_registrata', 'rifiutata', ...(trovate ? ['trovata'] : [])];
  const fine = FINI[scegli(FINI.length)];
  const esito = scegli(4) === 0 ? 'in_corso' : fine;
  const ore = plan.map((e) => oraDella(e, e.dateStr) + 5 * MIN).filter((t) => t <= adesso);
  const pillola = scegli(2) === 0 || ore.length === 0 ? adesso : ore[scegli(ore.length)];
  const presa = (key) => [`presa ${key} alle ${hhmmDi(pillola)}, ${esito}`, () => w.presa(key, esito, pillola)];
  const sulMini = (key) => w.mini.get(key)?.stato === 'presa';
  const tutte = [];
  for (const e of plan) {
    const offre = carte.get(e.key);
    const corrente = esiti[e.key];
    if (offre === 'PRESA' || offre === 'da_registrare' || (offre === 'bloccata' && daRifare(corrente))) tutte.push(presa(e.key));
    if (offre === 'presa' && !corrente && (trovate || sulMini(e.key))) {
      tutte.push([`annullo ${e.key}, ${esito}`, () => w.annulla(e.key, esito)]);
    }
    if (scegli(6) === 0 && ['PRESA', 'aspetta', 'da_registrare'].includes(offre)) {
      tutte.push([`saltata ${e.key}`, () => w.salta(e.key)]);
    }
    if (scegli(8) === 0 && !w.inVolo().has(e.key) && (sulMini(e.key) || (trovate && aperta(e) && !chiusa(w.mini.get(e.key))))) {
      tutte.push([`l altro telefono ${sulMini(e.key) ? 'annulla' : 'registra'} ${e.key}`, async () => w.altrove(e.key)]);
    }
  }
  if (Object.values(esiti).some((e) => e.esito === 'da_verificare')) {
    const arrivate = trovate && scegli(2) === 0;
    tutte.push([`il Mini risponde, ${arrivate ? 'erano arrivate' : 'non erano arrivate'}`, () => w.rileggi(arrivate)]);
  }
  for (const key of trovate ? w.persi.keys() : []) {
    tutte.push([`finisce in ritardo la richiesta di ${key}`, () => w.inRitardo(key)]);
  }
  const [prima] = w.inViaggio.keys();
  if (prima !== undefined) tutte.push([`finisce la richiesta di ${prima}: ${fine}`, () => w.arriva(prima, fine)]);
  if (w.letture.length < 3) tutte.push(['parte una rilettura', () => w.rilettura()]);
  if (w.letture.length > 0) {
    const quale = scegli(w.letture.length);
    const come = scegli(3) === 0 ? 'cade' : 'arriva';
    tutte.push([`${come} la rilettura ${quale + 1} di ${w.letture.length}`, () => w.lettura(quale, come)]);
  }
  // "Registrazioni da chiarire": the doses that left the plan at midnight.
  for (const [key, e] of Object.entries(esiti)) {
    if (!w.dose(key) && daRifare(e)) tutte.push(presa(key));
  }
  return tutte;
}

const PASSI = [5, 10, 25, 35, 55, 65, 120, 200];

/** One sequence. Returns null, or the path up to the first thing that breaks. */
async function sequenza([, tipo, ore], seme, trovate) {
  const scegli = dado(seme);
  let t = al(OGGI, '00:05') + scegli(46) * 30 * MIN;
  const ieriPrese = scegli(2) === 0;
  const w = await mondo(tipo, ore, al(OGGI, '00:01'), ieriPrese, { trovate });
  const percorso = [ieriPrese ? 'ieri tutte prese' : 'ieri nessuna registrata'];
  while (t < al(DOMANI, '10:00')) {
    w.trattieni(scegli(2) === 0);
    await w.vai(t);
    const quando = `${t < al(DOMANI, '00:00') ? 'oggi' : 'domani'} ${hhmmDi(t)}`;
    let rotta = controlla(w, w.carte());
    if (rotta) return [...percorso, `${quando}: ${rotta}`];
    // Up to three things at the same hour: a tap, a read and an answer cross there.
    for (let quante = scegli(4); quante > 0; quante -= 1) {
      w.trattieni(scegli(2) === 0);
      w.rifiutaIlRicalcolo(scegli(4) === 0);
      const possibili = mosse(w, w.carte(), scegli, trovate);
      if (possibili.length === 0) break;
      const [nome, fai] = possibili[scegli(possibili.length)];
      percorso.push(`${quando}: ${nome}`);
      await fai();
      rotta = controlla(w, w.carte());
      if (rotta) return [...percorso, `subito dopo: ${rotta}`];
    }
    t += PASSI[scegli(PASSI.length)] * MIN;
  }
  return null;
}

/** The time a schema may take. It is all work, and no waiting: on a slow machine, minutes. */
export const TEMPO_SEQUENZE_MS = 120_000;

/** The sequences that break something, among the first `quante` of a schema. */
export async function sequenzeRotte(schema, quante, { trovate = true } = {}) {
  const rotte = [];
  for (let seme = 1; seme <= quante; seme += 1) {
    const rotta = await sequenza(schema, seme * 7919, trovate);
    if (rotta) rotte.push([`seme ${seme}`, ...rotta]);
  }
  return rotte;
}
