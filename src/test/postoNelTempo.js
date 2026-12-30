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
// What must hold (`controlla`) is computed here from the rows of the Mini and
// from the gestures made, never from the rules under test.

import { vi } from 'vitest';
import { createActions } from '../state/actions.js';
import { reducer, initialState } from '../state/reducer.js';
import { selectDosiCheAspettano, selectStatiCard, selectToday } from '../state/selectors.js';
import { bersaglioDi, chiaveEsito, presaNellEsito, valoriDellaDose } from '../domain/esitoRegistrazione.js';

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

export const al = (giorno, hhmm) => new Date(`${giorno}T${hhmm}:00`).getTime();
export const chiave = (giorno, dose) => `${giorno}-1-${dose}`;
const due = (n) => String(n).padStart(2, '0');
const hhmmDi = (ms) => new Date(ms).toTimeString().slice(0, 5);
const aperta = (e) => e.stato === 'prevista' || e.stato === 'ricalcolata';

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
 * of yesterday taken at their hour. Each gesture says how its request ends.
 */
export async function mondo(tipo, ore, quando, ieriPrese) {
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
  const persi = new Map(); // the rows of the requests whose answer was lost
  const inViaggio = new Map(); // the requests the Mini has not answered yet
  const dichiarate = new Map(); // the prese declared and not registered: their pill
  const saltate = new Set(); // the doses on which a person tapped "Saltata"
  let come = 'riuscita';
  let toccata = null;
  let state = { ...initialState };

  const scrivi = (righe) => righe.forEach((l) => mini.set(chiaveEsito(l), l));
  const repo = {
    getProfili: async () => [PROFILO],
    getFarmaci: async () => [farmaco],
    getAllOrari: async () => orari,
    getAllSettings: async () => [],
    getLogByRange: async (da, a) => [...mini.values()].filter((l) => l.data >= da && l.data <= a),
    outboxCounts: async () => ({ pending: 0, parked: 0 }),
    elencaRimaste: async () => [],
    leggiEsiti: () => ({}),
    salvaEsiti: async () => {},
    ascoltaEsiti: () => () => {},
    leggiDoseDalMini: async (d) => ({ risposto: true, riga: mini.get(chiave(d.data, d.dose_numero)) ?? null }),
    upsertLogsBatch: async (righe, op) => {
      if (come === 'riuscita') return scrivi(righe);
      if (come === 'in_corso') {
        return new Promise((risolvi) => {
          inViaggio.set(toccata, () => {
            scrivi(righe);
            risolvi(righe);
          });
        });
      }
      const riga = righe.find((l) => chiaveEsito(l) === toccata);
      if (come === 'da_verificare') persi.set(toccata, righe);
      throw Object.assign(new Error('Registrazione non riuscita'), {
        code: 'REGISTRAZIONE',
        registrate: [],
        esiti: [{
          chiave: toccata, farmaco_id: 1, data: riga.data, dose_numero: riga.dose_numero, esito: come,
          causa: { da_verificare: 'mini', non_registrata: 'offline', rifiutata: 'altro' }[come], op,
          presa: op === 'presa', ora_tocco: riga.ora_effettiva ?? null, inviata_ms: Date.now(),
          bersaglio: bersaglioDi(op, riga), ultima_risposta_ms: null, tailscale: false, stato_mini: null, ora_mini: null,
          quando_ms: Date.now(), ...valoriDellaDose(riga),
        }],
      });
    },
    // The Mini answers: the lost requests had arrived, or not.
    rileggiEsiti: async (aperti) => {
      const registrate = [];
      const esiti = [];
      for (const e of aperti) {
        if (come === 'riuscita' && persi.has(e.chiave)) {
          scrivi(persi.get(e.chiave));
          dichiarate.delete(e.chiave);
          registrate.push(e.chiave);
        } else {
          esiti.push(e.esito === 'da_verificare' ? { ...e, esito: 'non_registrata', causa: 'mini' } : e);
        }
        persi.delete(e.chiave);
      }
      return { registrate, esiti, risposto: true };
    },
  };
  const actions = createActions({
    dispatch: (a) => {
      state = reducer(state, a);
    },
    getState: () => state,
    repo,
  });

  const quiete = async () => {
    for (let i = 0; i < 40; i += 1) await null;
  };

  /** Run a gesture to its end, or until it waits for the Mini. */
  async function esegui(key, esitoDellaRichiesta, fai) {
    come = esitoDellaRichiesta;
    toccata = key;
    let fine = null;
    fai().then((r) => {
      fine = r;
    });
    await quiete();
    return fine;
  }

  const w = {
    tipo,
    mini,
    dichiarate,
    saltate,
    stato: () => state,
    dose: (key) => state.plan.find((e) => e.key === key),
    /** The clock moves on; at midnight the plan is rebuilt, as AppContext does. */
    async vai(ms) {
      vi.setSystemTime(ms);
      if (selectToday(state) !== state.lastBuiltForDay) await actions.rebuildPlan();
    },
    /** A presa, from the door the app opens for that dose now. */
    async presa(key, esito = 'riuscita', pillola = Date.now()) {
      const scelta = parete(pillola);
      const r = await esegui(key, esito, () => {
        if (!w.dose(key)) return actions.registraFuoriPiano(key, 'presa', scelta);
        return presaNellEsito(state.esiti[key]) === null ? actions.presa(key, scelta) : actions.correggiAPresa(key, scelta);
      });
      if (esito === 'riuscita') dichiarate.delete(key);
      else dichiarate.set(key, al(scelta.dataEffettiva, scelta.oraEffettiva));
      return r;
    },
    annulla: (key, esito = 'riuscita') => esegui(key, esito, () => actions.annullaAssunzione(key)),
    async salta(key) {
      saltate.add(key);
      const r = await esegui(key, 'riuscita', () => actions.salta(key));
      dichiarate.delete(key);
      return r;
    },
    rileggi: (arrivate) => (
      esegui(null, arrivate ? 'riuscita' : 'non_registrata', () => actions.rileggiEsiti({ forza: true }))
    ),
    /** The Mini answers, late, the request of a gesture still on its way. */
    async arriva(key) {
      inViaggio.get(key)();
      dichiarate.delete(key);
      await quiete();
    },
    /** What the card of each dose offers now: 'PRESA', 'aspetta', or its state. */
    carte() {
      const stati = selectStatiCard(state);
      const aspettano = selectDosiCheAspettano(state);
      return new Map(state.plan.map((e) => {
        const s = stati.get(e.key);
        const tasto = ['prossima', 'in_attesa', 'in_ritardo', 'copia'].includes(s);
        return [e.key, tasto ? (aspettano.has(e.key) ? 'aspetta' : 'PRESA') : s];
      }));
    },
  };
  await actions.init();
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

/** The same numbers at every run: a sequence that fails is found again. */
function dado(seme) {
  let s = seme;
  return (n) => {
    s = (s * 48271) % 2147483647;
    return s % n;
  };
}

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
  // The prese declared: the rows of the Mini, of every day, and the gestures
  // not registered.
  const prese = new Map();
  for (const [key, l] of w.mini) {
    const e = w.dose(key);
    // An undo on its way: the dose is open on the phone.
    if (l.stato === 'presa' && !(e && aperta(e))) prese.set(key, al(l.ora_effettiva.slice(0, 10), l.ora_effettiva.slice(11, 16)));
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

/** The gestures the app offers now. */
function mosse(w, carte, scegli) {
  const adesso = Date.now();
  const { plan, esiti } = w.stato();
  const esito = ESITI[[0, 0, 0, 1, 2, 3, 4][scegli(7)]];
  const ore = plan.map((e) => oraDella(e, e.dateStr) + 5 * MIN).filter((t) => t <= adesso);
  const pillola = scegli(2) === 0 || ore.length === 0 ? adesso : ore[scegli(ore.length)];
  const presa = (key) => [`presa ${key} alle ${hhmmDi(pillola)}, ${esito}`, () => w.presa(key, esito, pillola)];
  const tutte = [];
  for (const e of plan) {
    const offre = carte.get(e.key);
    const corrente = esiti[e.key];
    if (offre === 'PRESA' || offre === 'da_registrare' || (offre === 'bloccata' && daRifare(corrente))) tutte.push(presa(e.key));
    if (offre === 'presa' && !corrente) {
      const fine = esito === 'in_corso' ? 'riuscita' : esito;
      tutte.push([`annullo ${e.key}, ${fine}`, () => w.annulla(e.key, fine)]);
    }
    if (scegli(6) === 0 && ['PRESA', 'aspetta', 'da_registrare'].includes(offre)) {
      tutte.push([`saltata ${e.key}`, () => w.salta(e.key)]);
    }
  }
  if (Object.values(esiti).some((e) => e.esito === 'da_verificare')) {
    const arrivate = scegli(2) === 0;
    tutte.push([`il Mini risponde, ${arrivate ? 'erano arrivate' : 'non erano arrivate'}`, () => w.rileggi(arrivate)]);
  }
  // "Registrazioni da chiarire": the doses that left the plan at midnight.
  for (const [key, e] of Object.entries(esiti)) {
    if (!w.dose(key) && daRifare(e)) tutte.push(presa(key));
  }
  return tutte;
}

const PASSI = [5, 10, 25, 35, 55, 65, 120, 200];

/** One sequence. Returns null, or the path up to the first thing that breaks. */
async function sequenza([, tipo, ore], seme) {
  const scegli = dado(seme);
  let t = al(OGGI, '00:05') + scegli(46) * 30 * MIN;
  const ieriPrese = scegli(2) === 0;
  const w = await mondo(tipo, ore, al(OGGI, '00:01'), ieriPrese);
  const percorso = [ieriPrese ? 'ieri tutte prese' : 'ieri nessuna registrata'];
  while (t < al(DOMANI, '10:00')) {
    await w.vai(t);
    const quando = `${t < al(DOMANI, '00:00') ? 'oggi' : 'domani'} ${hhmmDi(t)}`;
    const carte = w.carte();
    let rotta = controlla(w, carte);
    if (rotta) return [...percorso, `${quando}: ${rotta}`];
    const possibili = mosse(w, carte, scegli);
    if (possibili.length > 0 && scegli(3) > 0) {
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

/** The sequences that break something, among the first `quante` of a schema. */
export async function sequenzeRotte(schema, quante) {
  const rotte = [];
  for (let seme = 1; seme <= quante; seme += 1) {
    const rotta = await sequenza(schema, seme * 7919);
    if (rotta) rotte.push([`seme ${seme}`, ...rotta]);
  }
  return rotte;
}
