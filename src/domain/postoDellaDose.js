/**
 * @fileoverview The place of a dose among the other doses of its farmaco
 * (decisions 1, 3 and 7 of 2026-12-30, choice 1 A and the changes e and f of
 * the answer to F1 of the same day). PURE module: no clock read, no I/O. The
 * instant "now", n and the outcomes come from the caller.
 *
 * "Before" and "after" are counted on T, the hour of the reminders
 * (promemoria.js istanteDose), across days too, never on dose_numero. A dose
 * whose hour does not resolve does not count.
 *
 * A presa is DECLARED when the person tapped PRESA or chose an hour: it is
 * registered, or its registration is in corso, da verificare, non registrata or
 * rifiutata. Whoever declared it took the pill, even if the Mini has not
 * written it yet.
 *
 * The four rules, as ratified:
 *   1. chiTieneIlPosto -- a dose still to come has no PRESA, and no "L'ho presa
 *      alle...", while a dose of the same farmaco with an earlier hour holds
 *      the place: not registered, and not past T + n. At its own hour every
 *      dose has PRESA (M2). It changes what the app proposes, never what it
 *      accepts.
 *   2. daRegistrarePerUnaPresa, a dose BEFORE the declared one: with its hour
 *      come, it can only be registered as soon as the later dose is declared.
 *   3. daRegistrarePerUnaPresa, a dose AFTER it, whose hour had already come
 *      when the pill was taken: the same. With fixed hours only when the pill
 *      was taken past T + n of the declared dose, so that of two doses less
 *      than an hour apart the second keeps its PRESA (M2).
 *   4. restaLaProssima -- the recalculation of an interval farmaco moves the
 *      next dose only while it stays the next one.
 *
 * Nothing is stored: 1, 2 and 3 follow from the hours, the pill and the
 * outcome, so undoing the presa puts everything back. The rows of the doses
 * that left the plan are read again with it, from the log.
 *
 * SENTINEL_RA_POSTO
 */

import { wallToInstant } from '../utils/time.js';
import { istanteDose } from './promemoria.js';
import { fase } from './daRegistrare.js';
import { N_DA_REGISTRARE_MIN } from './constants.js';
import { bloccaCard, chiaveEsito, presaNellEsito } from './esitoRegistrazione.js';

const STATI_APERTI = Object.freeze(['prevista', 'ricalcolata']);

const aperta = (entry) => STATI_APERTI.includes(entry.stato);

/** T of a dose in epoch ms, or null when it has none that reads. */
function istante(entry) {
  const t = istanteDose(entry);
  return Number.isFinite(t) ? t : null;
}

function farmacoDi(entry) {
  return entry?.farmaco?.id ?? entry?.orario?.farmaco_id ?? null;
}

/** The instant of an ISO wall time, or of 'HH:MM' on `giorno`; null otherwise. */
function istanteDiParete(valore, giorno) {
  if (typeof valore !== 'string') return null;
  const iso = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(valore);
  if (iso) return wallToInstant(iso[1], iso[2]).getTime();
  const ora = /^(\d{2}:\d{2})/.exec(valore);
  return ora && typeof giorno === 'string' ? wallToInstant(giorno, ora[1]).getTime() : null;
}

/**
 * When the pill of a declared presa was taken, or null when the dose has none:
 * the registered hour, the hour of the tap an outcome keeps, the later of the
 * two when both are there. A presa whose hour does not read counts from T.
 */
function istantePillola(entry, esito, t) {
  const presaDellEsito = presaNellEsito(esito);
  const registrata = entry.stato === 'presa';
  if (!registrata && presaDellEsito === null) return null;
  const letti = [
    registrata ? istanteDiParete(entry.ora_effettiva, entry.dateStr) : null,
    presaDellEsito ? istanteDiParete(presaDellEsito.ora_tocco, entry.dateStr) : null,
  ].filter((x) => Number.isFinite(x));
  return letti.length > 0 ? Math.max(...letti) : t;
}

/** A dose that is not in the plan, as the rules read it, from a row of the log. */
function doseDallaRiga(riga) {
  return {
    key: chiaveEsito(riga),
    dateStr: riga.data,
    farmaco: { id: riga.farmaco_id },
    // The Mini gives 'HH:MM:SS'.
    ora_prevista: typeof riga.ora_prevista === 'string' ? riga.ora_prevista.slice(0, 5) : null,
    ora_ricalcolata: riga.ora_ricalcolata ?? null,
    ora_effettiva: riga.ora_effettiva ?? null,
    stato: riga.stato,
  };
}

/**
 * The declared prese: the ones of the plan, and the ones of the doses that left
 * it. SENTINEL_RA_USCITE -- at midnight the doses of the day before yesterday
 * leave the plan, and a presa of one of them, declared in the last hour of the
 * day, still counts for a dose of the evening (answer to the stop of
 * 2026-12-30). They serve the rules 2 and 3, and nothing else.
 * @param {import('./types.js').Plan} plan
 * @param {Record<string, object>} esiti the outcomes, keyed by dose
 * @param {object[]} uscite the rows of the registered prese of the doses that
 *   are not in the plan any more
 * @returns {Array<{key: string, farmacoId: number, istante: number, pillola: number}>}
 */
export function preseDichiarate(plan, esiti = {}, uscite = []) {
  const prese = [];
  const viste = new Set();
  const guarda = (dose) => {
    if (viste.has(dose.key)) return;
    viste.add(dose.key);
    const farmacoId = farmacoDi(dose);
    const t = istante(dose);
    if (farmacoId === null || t === null) return;
    const pillola = istantePillola(dose, esiti?.[dose.key], t);
    if (pillola !== null) prese.push({ key: dose.key, farmacoId, istante: t, pillola });
  };
  for (const entry of plan || []) guarda(entry);
  for (const riga of uscite || []) guarda(doseDallaRiga(riga));
  // An outcome out of the plan: its dose is open, the presa is in the outcome.
  for (const e of Object.values(esiti || {})) guarda(doseDallaRiga({ ...e, stato: 'prevista' }));
  return prese;
}

/**
 * Rules 2 and 3: true when an open dose, whose hour has come, can only be
 * registered because another dose of the same farmaco is declared taken. The
 * caller looks at the outcome of the dose itself first (utils/uiState.js
 * statoCard): a dose with its own declared presa keeps its blocked card.
 * @param {import('./types.js').PlanEntry} entry
 * @param {{prese: ReturnType<typeof preseDichiarate>, adessoMs: number, nMin?: number}} ctx
 */
export function daRegistrarePerUnaPresa(entry, { prese, adessoMs, nMin = N_DA_REGISTRARE_MIN }) {
  if (!entry || !aperta(entry)) return false;
  const t = istante(entry);
  if (t === null || !Number.isFinite(adessoMs) || adessoMs < t) return false;
  const farmacoId = farmacoDi(entry);
  const aIntervallo = entry.farmaco?.tipo_frequenza === 'intervallo';
  return (prese || []).some((p) => {
    if (p.key === entry.key || p.farmacoId !== farmacoId) return false;
    // SENTINEL_RA_PRIMA -- decision 3. The pill was taken when this dose was
    // already due, or the hour of the other has come too.
    if (p.istante > t) return p.pillola >= t || p.istante <= adessoMs;
    // SENTINEL_RA_DOPO -- choice 1 A and change e.
    if (p.istante < t) return p.pillola >= t && (aIntervallo || fase(p.istante, p.pillola, nMin) === 'oltre');
    return false;
  });
}

/**
 * Rule 1: the dose that comes right before a dose still to come and holds its
 * place, or null when the dose has PRESA. It holds the place until its T + n,
 * open or with its card blocked by an outcome, whatever the outcome; when more
 * than one does, the answer is the closest one, the dose this one comes after.
 * @param {import('./types.js').PlanEntry} entry
 * @param {{plan: import('./types.js').Plan, esiti?: Record<string, object>, adessoMs: number, nMin?: number}} ctx
 * @returns {import('./types.js').PlanEntry|null}
 */
export function chiTieneIlPosto(entry, { plan, esiti = {}, adessoMs, nMin = N_DA_REGISTRARE_MIN }) {
  const t = entry ? istante(entry) : null;
  const farmacoId = farmacoDi(entry);
  if (t === null || farmacoId === null || !Number.isFinite(adessoMs)) return null;
  // SENTINEL_RA_ALLA_SUA_ORA -- at its hour a dose has PRESA, whoever holds.
  if (adessoMs >= t) return null;
  let vicina = null;
  let tVicina = null;
  for (const altra of plan || []) {
    if (altra.key === entry.key || farmacoDi(altra) !== farmacoId) continue;
    // SENTINEL_RA_POSTO_NON_REGISTRATA -- open, or blocked by an outcome.
    if (!aperta(altra) && !bloccaCard(esiti?.[altra.key])) continue;
    const tAltra = istante(altra);
    // SENTINEL_RA_POSTO_PRIMA -- an earlier hour, and not past its T + n.
    if (tAltra === null || tAltra >= t || fase(tAltra, adessoMs, nMin) === 'oltre') continue;
    if (tVicina === null || tAltra > tVicina) {
      vicina = altra;
      tVicina = tAltra;
    }
  }
  return vicina;
}

/**
 * Rule 4: whether the next dose of an interval farmaco, found by number, may
 * move to `istanteNuovo` after `presa` is registered. It stays at its hour when
 * it comes BEFORE the dose taken, when another dose lies between the two, or
 * when the new hour would reach or pass an open dose: with two of them close
 * together the app would propose both (M1). Without hours that read, as before.
 * SENTINEL_RA_ORDINE
 * @param {{plan: import('./types.js').Plan, presa: import('./types.js').PlanEntry,
 *          prossima: import('./types.js').PlanEntry, istanteNuovo: number}} a
 */
export function restaLaProssima({ plan, presa, prossima, istanteNuovo }) {
  const tPresa = istante(presa);
  const tProssima = istante(prossima);
  if (tPresa === null || tProssima === null || !Number.isFinite(istanteNuovo)) return true;
  if (tProssima < tPresa) return false;
  return !(plan || []).some((altra) => {
    if (altra.key === presa.key || altra.key === prossima.key) return false;
    if (farmacoDi(altra) !== farmacoDi(presa)) return false;
    const t = istante(altra);
    if (t === null || t <= tPresa) return false;
    const inMezzo = t < tProssima;
    const raggiunta = aperta(altra) && istanteNuovo >= t;
    return inMezzo || raggiunta;
  });
}
