// ============================================================
// orariDiProva.js -- schedules, logs and a phone made of the pure functions alone,
// for the tests of a change of hours or of profile (cause 7 of the phase 1).
// SENTINEL_FO_ORARI_DI_PROVA
// ============================================================
// test/casiCambio.js holds the cases, test/cambioNelTempo.js the whole app.

import { buildMultiDayPlan } from '../domain/planBuilder.js';
import { cambiaOrario } from '../domain/cambioOrario.js';
import { computeOraPrevista } from '../domain/orarioResolver.js';
import { addDays, localDateStr } from '../utils/time.js';

export const IERI = '2027-01-12';
export const OGGI = '2027-01-13';
export const DOMANI = '2027-01-14';
export const DOPODOMANI = '2027-01-15';

export const PROFILI = [
  {
    id: 1, nome_profilo: 'Standard', ora_sveglia: '07:00', ora_colazione: '07:30', ora_pranzo: '13:00', ora_cena: '20:30',
    ora_sonno: '23:30', attivo: 1,
  },
  {
    id: 2, nome_profilo: 'Nottambulo', ora_sveglia: '10:00', ora_colazione: '10:30', ora_pranzo: '14:30', ora_cena: '22:00',
    ora_sonno: '02:00', attivo: 0,
  },
];

export const al = (giorno, hhmm) => new Date(`${giorno}T${hhmm}:00`).getTime();

/** A row of the schedule at a fixed hour, or on its own date. */
export function riga(numero, hhmm, extra = {}) {
  return {
    dose_numero: numero, offset_minuti: Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)), ancora_riferimento: 'assoluto',
    descrizione_momento: null, ora_prevista: hhmm, data_specifica: null, ...extra,
  };
}
export const fisse = (...ore) => ore.map((hhmm, i) => riga(i + 1, hhmm));
/** The rows of the specific dates, numbered by hour in each day as the form does. */
export const date = (...giorni) => giorni.flatMap(([giorno, ...ore]) => (
  [...ore].sort().map((hhmm, i) => riga(i + 1, hhmm, { data_specifica: giorno }))
));

/** The fields of the farmaco that follow from its rows. */
export function farmacoDi(righe) {
  const giorni = righe.map((r) => r.data_specifica).filter(Boolean).sort();
  if (giorni.length === 0) return { dosi_giornaliere: righe.length };
  return { tipo_frequenza: 'fisso_date', data_inizio: giorni[0], data_fine: giorni.at(-1), dosi_giornaliere: 2 };
}

export const FARMACO = {
  id: 1, nome: 'Medrol 16mg', funzione: '', tipo_frequenza: 'fisso', intervallo_ore: null, intervallo_minimo_ore: null,
  relazione_pasto: 'indifferente', data_inizio: '2026-12-01', data_fine: null, attivo: 1,
};

/** A row of the log; `extra` says what is not a presa at its hour. */
export function rigaDelLog(data, numero, ora, extra = {}) {
  return {
    farmaco_id: 1, data, dose_numero: numero, ora_prevista: `${ora}:00`, ora_effettiva: `${data}T${ora}:00`, delta_minuti: 0,
    ora_ricalcolata: null, gap_minuti: 0, recupero_minuti: 0, stato: 'presa', note: null, ...extra,
  };
}

/**
 * The log of the days past: every dose whose hour has come is taken at its hour,
 * but the ones of today in `nonRegistrate`; `prese` says another hour for the
 * pill of a dose of today, before its time too.
 */
export function registroDi({ farmaco, righe, profilo, ms, nonRegistrate = [], prese = {} }) {
  const log = [];
  for (const data of [IERI, OGGI]) {
    if (data < farmaco.data_inizio || (farmaco.data_fine && data > farmaco.data_fine)) continue;
    for (const r of righe) {
      if (r.data_specifica && r.data_specifica !== data) continue;
      const ora = computeOraPrevista(r, profilo);
      const pillola = data === OGGI ? prese[ora] : undefined;
      if (!pillola && (al(data, ora) > ms || (data === OGGI && nonRegistrate.includes(ora)))) continue;
      log.push(rigaDelLog(data, r.dose_numero, ora, { ora_effettiva: `${data}T${pillola ?? ora}:00` }));
    }
  }
  return log;
}

/**
 * The phone without the app: the plan, the memory and the log, by the pure functions
 * alone. `registro` or, without it, the log of `registroDi`.
 */
export function soloLaRegola({ righe, farmaco = {}, profilo = PROFILI[0], ms, registro, nonRegistrate, prese, esiti = {} }) {
  const s = {
    farmaco: { ...FARMACO, ...farmacoDi(righe), ...farmaco }, righe, profilo, ms, esiti, tenute: [], log: [],
  };
  s.log = registro ?? registroDi({ farmaco: s.farmaco, righe, profilo, ms, nonRegistrate, prese });
  const programma = () => ({ farmaco: s.farmaco, orari: s.righe, profilo: s.profilo });
  const telefono = {
    stato: s,
    oggi: () => localDateStr(new Date(s.ms)),
    piano: (giorni = 3) => buildMultiDayPlan({
      profilo: s.profilo, farmaci: [s.farmaco], orari: s.righe.map((r) => ({ ...r, farmaco_id: 1 })), logAssunzioni: s.log,
      startDate: addDays(telefono.oggi(), -1), numDays: giorni, oreTenute: { 1: s.tenute },
    }),
    /** One change; what it keeps goes through JSON, as in the memory of the phone. */
    cambia({ righe: nuove = s.righe, farmaco: campi = {}, profilo: altro = s.profilo }) {
      const dopo = { farmaco: { ...s.farmaco, ...farmacoDi(nuove), ...campi }, orari: nuove, profilo: altro };
      const c = cambiaOrario({
        prima: programma(), dopo, piano: telefono.piano(), giornoDelPiano: telefono.oggi(), tenute: s.tenute, registro: s.log,
        esiti: s.esiti, oggi: telefono.oggi(), adessoMs: s.ms,
      });
      if (!c.uguale) s.tenute = JSON.parse(JSON.stringify(Object.keys(c.giorni).length > 0 ? [{ firma: c.firma, giorni: c.giorni }] : []));
      Object.assign(s, { farmaco: dopo.farmaco, righe: nuove, profilo: altro });
      return c;
    },
    /** 'HH:MM number', and 'tolta', of the doses of a day. */
    ore: (giorno) => telefono.piano().filter((e) => e.dateStr === giorno).map((e) => (
      `${e.ora_prevista} ${e.orario.dose_numero}${e.tolta ? ' tolta' : ''}`
    )),
  };
  return telefono;
}
