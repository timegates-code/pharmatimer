import { addDays, timeToMinutes, addMinutesToIso } from '../utils/time.js';
import {
  computeOraPrevista,
  computeOraPrevistaOnDay,
  isOrarioNonRisolvibile,
} from './orarioResolver.js';
import {
  isExtendedInterval,
  computeExtendedOccurrencesInWindow,
} from './extendedFrequency.js';
import { computeTInizio } from './startBoundary.js';
import { firmaOrari } from './firmaOrari.js';

// Re-export for backward compatibility with existing consumers and tests
// that import { computeOraPrevista } from './planBuilder.js'.
// Canonical location is ./orarioResolver.js — see Changelog Fase 2 §6.16.
export { computeOraPrevista };

/**
 * Pure plan builder. Computes a derived view of (date, farmaco, dose) rows
 * from profilo + farmaci + orari_base + log_assunzioni, and from the hours a change
 * of schedule has kept.
 *
 * Purity rule: no Date.now(), no DB, no globals. Everything comes from ctx.
 * Input contract: data is well-formed (Step 4a — no defensive validation).
 *
 * The doses of a farmaco come from dosiNaturali below, in two branches (§22.42 opt
 * B' modulare):
 *   - Standard branch (tipo_frequenza='fisso' OR intervallo_ore<=24): per-day
 *     loop, one dose per orario_base row per active day.
 *   - Extended branch (intervallo_ore>24): computeExtendedOccurrencesInWindow().
 *
 * On the days a change of hours or of profile keeps (domain/cambioOrario.js), the
 * doses are the kept ones (decision 1 of 2026-12-31). A registered dose is where
 * the log says, at the hour of the log, even when the schedule does not hold it any
 * more (1a): a presa never moves and never goes away with its row.
 */

const STATI_CHIUSI = Object.freeze(['presa', 'saltata', 'sospesa']);

/**
 * Check whether a farmaco is active on a given date.
 * Inactive farmaci (attivo=0) are always filtered out.
 * data_inizio and data_fine (if present) bound the range inclusively.
 *
 * @param {import('./types.js').Farmaco} farmaco
 * @param {string} dateStr 'YYYY-MM-DD'
 * @returns {boolean}
 */
function isFarmacoActiveOn(farmaco, dateStr) {
  if (!farmaco.attivo) return false;
  if (farmaco.data_inizio && farmaco.data_inizio > dateStr) return false;
  if (farmaco.data_fine && farmaco.data_fine < dateStr) return false;
  return true;
}

/**
 * The doses a schedule gives in a window of days, with no log and no kept hour: the
 * one generator, of the plan and of the rule of a change (domain/cambioOrario.js).
 * SENTINEL_FO_DOSI_NATURALI
 *
 * @param {{farmaco: import('./types.js').Farmaco, orari: import('./types.js').OrarioBase[],
 *          profilo: import('./types.js').Profilo}} programma the rows of THIS farmaco
 * @param {string} startDate 'YYYY-MM-DD'
 * @param {number} numDays
 * @returns {Array<{giorno: string, orario: import('./types.js').OrarioBase, ora: string|null}>}
 *   `ora` is null when the profile cannot resolve it (P3)
 */
export function dosiNaturali({ farmaco, orari, profilo }, startDate, numDays) {
  if (!farmaco.attivo) return [];
  // Extended branch (§22.42 opt B'): data_inizio/data_fine handled inside helper.
  if (isExtendedInterval(farmaco)) {
    return computeExtendedOccurrencesInWindow(farmaco, orari, profilo, startDate, numDays)
      .map((o) => ({ giorno: o.dateStr, orario: o.orario, ora: o.oraPrevista }));
  }

  // P20 par.4.8 (s.6.254): therapy-start boundary (immutable rule on
  // DATE(created_at), see startBoundary.js). Fallback (A): rows without
  // created_at (Dexie) degrade to data_inizio 00:00 = the pre-P20 date bound
  // already enforced by isFarmacoActiveOn -> filter inert in local mode.
  // SENTINEL_P20_PLAN_TINIZIO
  const tInizio = computeTInizio(farmaco.data_inizio, farmaco.created_at);
  const dosi = [];
  for (let d = 0; d < numDays; d++) {
    const giorno = addDays(startDate, d);
    if (!isFarmacoActiveOn(farmaco, giorno)) continue;
    for (const orario of orari) {
      // F14 fisso_date flat-list per-date predicate (par.22.150): a valued
      // orario.data_specifica materializes the row ONLY on its own day;
      // NULL/absent = recurring row (fisso / intervallo behaviour unchanged).
      // Direct ISO 'YYYY-MM-DD' string compare; nullish-safe (!= null) so a
      // Dexie local-mode row lacking the column is treated as recurring.
      if (orario.data_specifica != null && orario.data_specifica !== giorno) continue;
      // Decisione 1 (DST): the label is resolved ON THIS DAY, so a dose
      // planned in the skipped hour slides to the first existing time.
      // P3 containment, PER DOSE: an orario the profile cannot resolve
      // becomes a visible entry with no time and the flag set; the rest of
      // the plan is untouched. Any other error still propagates.
      let ora = null;
      try {
        ora = computeOraPrevistaOnDay(orario, profilo, giorno);
      } catch (err) {
        if (!isOrarioNonRisolvibile(err)) throw err;
      }
      // P20 par.4.8 visibility rule: occurrence generated <=>
      // T_dose >= T_inizio (ISO string compare, sub-day precision on
      // the creation day). SENTINEL_P20_PLAN_SKIP
      // Not applied to a dose without a time: absence of information
      // must never hide it (fail-safe, CLAUDE.md sez. 1).
      if (ora !== null && tInizio != null && `${giorno}T${ora}` < tInizio) continue;
      dosi.push({ giorno, orario, ora });
    }
  }
  return dosi;
}

/**
 * Build the plan entry key. Stable across sessions.
 * @param {string} dateStr
 * @param {number} farmacoId
 * @param {number} doseNumero
 * @returns {string}
 */
function entryKey(dateStr, farmacoId, doseNumero) {
  return `${dateStr}-${farmacoId}-${doseNumero}`;
}

/** 'HH:MM' of the hour a log row carries ('HH:MM:SS' from the Mini), or null. */
export function oraDelLog(log) {
  return /^\d{2}:\d{2}/.test(log.ora_prevista ?? '') ? log.ora_prevista.slice(0, 5) : null;
}

/** The row of a dose that is not among the rows of the schedule. */
function orarioFuori(farmacoId, { numero, ora, momento = null, data = null }) {
  return {
    farmaco_id: farmacoId, dose_numero: numero, ancora_riferimento: 'assoluto',
    offset_minuti: ora === null ? null : timeToMinutes(ora), descrizione_momento: momento, data_specifica: data,
  };
}

/**
 * Merge a log row into a plan entry. Mutates the entry in place.
 * The log is the source of truth: fields present on the log override defaults.
 *
 * @param {import('./types.js').PlanEntry} entry
 * @param {import('./types.js').LogAssunzione} log
 */
function mergeLogIntoEntry(entry, log) {
  entry.stato = log.stato;
  entry.ora_effettiva = log.ora_effettiva ?? null;
  entry.delta_minuti = log.delta_minuti ?? null;
  entry.ora_ricalcolata = log.ora_ricalcolata ?? null;
  entry.gap_minuti = log.gap_minuti ?? 0;
  entry.recupero_minuti = log.recupero_minuti ?? 0;
  // SENTINEL_FO_ORA_DAL_REGISTRO -- 1a: a registered dose keeps the hour it was
  // registered with, whatever the schedule says today.
  const ora = STATI_CHIUSI.includes(log.stato) ? oraDelLog(log) : null;
  if (ora !== null) {
    entry.ora_prevista = ora;
    delete entry.orario_non_risolvibile;
  }
  // SENTINEL_QPERNO_SNAPSHOT -- snapshot-recupero-client (Q-PERNO-4=A).
  // The pre-recovery snapshot is a client-side session artifact: the server
  // has no such column by DDL, so a plan rebuilt from server logs lost it and
  // RecuperoModal fell back to the ALREADY-recovered time -- the dose walked
  // backwards one step per confirmation (M1) and the person read a base she
  // never chose (M3).
  // DERIVATION, not invention: under the absolute recupero semantics of
  // s.6.263 the stored total is exactly what was subtracted, so the original
  // is recovered by adding it back. It is the same computation the server
  // performs at post_recupero. addMinutesToIso recomposes the string field by
  // field, so any incoming form -- with or without seconds -- is normalised.
  // GUARD, LOAD-BEARING: derive ONLY when ora_ricalcolata is valued. Date(null)
  // does not throw, it yields the epoch, and an unguarded derivation would
  // write a 1970 timestamp into the plan.
  // gap_originale stays INERT: zero production read sites (Q-PERNO-4=A).
  entry.ora_ricalcolata_originale =
    entry.ora_ricalcolata === null
      ? null
      : addMinutesToIso(entry.ora_ricalcolata, entry.recupero_minuti);
}

function perFarmaco(righe) {
  const mappa = new Map();
  for (const r of righe) {
    if (!mappa.has(r.farmaco_id)) mappa.set(r.farmaco_id, []);
    mappa.get(r.farmaco_id).push(r);
  }
  return mappa;
}

/**
 * The days a change keeps for this schedule, from the memory of this farmaco: only
 * the entry with its signature. SENTINEL_FO_GIORNI_TENUTI
 * @param {Array<{firma: string, giorni: object}>|undefined} voci
 */
export function giorniTenuti(voci, programma) {
  if (!Array.isArray(voci) || voci.length === 0) return {};
  const firma = firmaOrari(programma);
  return voci.find((v) => v.firma === firma)?.giorni ?? {};
}

/**
 * Build a multi-day plan from the given context.
 * Entries are sorted by (dateStr ASC, ora_prevista ASC).
 *
 * @param {import('./types.js').PlanContext} ctx
 * @returns {import('./types.js').Plan}
 */
export function buildMultiDayPlan(ctx) {
  const { profilo, farmaci, orari, logAssunzioni, startDate, numDays, oreTenute = {} } = ctx;
  const dopo = addDays(startDate, numDays);
  const fuoriFinestra = (giorno) => giorno < startDate || giorno >= dopo;
  const orariByFarmaco = perFarmaco(orari);
  const logByFarmaco = perFarmaco(logAssunzioni);

  /** @type {import('./types.js').Plan} */
  const plan = [];

  // The extended ones last: at the same hour the order of the cards is this one.
  const inOrdine = [...farmaci.filter((f) => !isExtendedInterval(f)), ...farmaci.filter(isExtendedInterval)];
  for (const farmaco of inOrdine) {
    if (!farmaco.attivo) continue;
    const programma = { farmaco, orari: orariByFarmaco.get(farmaco.id) ?? [], profilo };
    const logByKey = new Map(
      (logByFarmaco.get(farmaco.id) ?? []).map((l) => [entryKey(l.data, l.farmaco_id, l.dose_numero), l])
    );
    const viste = new Set();

    const aggiungi = (giorno, orario, ora, tolta = false) => {
      /** @type {import('./types.js').PlanEntry} */
      const entry = {
        key: entryKey(giorno, farmaco.id, orario.dose_numero),
        dateStr: giorno,
        farmaco,
        orario,
        ora_prevista: ora,
        ora_ricalcolata: null,
        ora_ricalcolata_originale: null,
        ora_effettiva: null,
        delta_minuti: null,
        gap_minuti: 0,
        gap_originale: 0,
        recupero_minuti: 0,
        stato: 'prevista',
        dose_prec_saltata: false,
      };
      if (ora === null) entry.orario_non_risolvibile = true;
      if (tolta) entry.tolta = true;
      const log = logByKey.get(entry.key);
      if (log) mergeLogIntoEntry(entry, log);
      viste.add(entry.key);
      plan.push(entry);
    };

    const tenuti = giorniTenuti(oreTenute[farmaco.id], programma);
    for (const { giorno, orario, ora } of dosiNaturali(programma, startDate, numDays)) {
      if (!tenuti[giorno]) aggiungi(giorno, orario, ora);
    }
    for (const [giorno, { dosi }] of Object.entries(tenuti)) {
      if (fuoriFinestra(giorno)) continue;
      for (const d of dosi) aggiungi(giorno, orarioFuori(farmaco.id, d), d.ora, d.tolta === true);
    }
    // SENTINEL_FO_REGISTRATE_SENZA_ORARIO -- 1a: a dose the schedule does not hold
    // any more, and that is registered, is shown all the same; not after the end of
    // the therapy, that the person has confirmed.
    for (const [key, log] of logByKey) {
      if (viste.has(key) || !STATI_CHIUSI.includes(log.stato) || fuoriFinestra(log.data)) continue;
      if (farmaco.data_fine && log.data > farmaco.data_fine) continue;
      const ora = oraDelLog(log);
      aggiungi(log.data, orarioFuori(farmaco.id, { numero: log.dose_numero, ora }), ora, true);
    }
  }

  // Sort: dateStr ASC, then ora_prevista ASC. A dose without a time (P3
  // containment) sorts LAST within its day and never breaks the sort.
  const sortMinutes = (e) =>
    e.ora_prevista === null ? Number.POSITIVE_INFINITY : timeToMinutes(e.ora_prevista);
  plan.sort((a, b) => {
    if (a.dateStr !== b.dateStr) return a.dateStr < b.dateStr ? -1 : 1;
    return sortMinutes(a) - sortMinutes(b);
  });

  return plan;
}
