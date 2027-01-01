/**
 * @fileoverview S2b -- condition 5 and the next dose of an interval farmaco.
 * PURE module: no clock read, no I/O. The instant "now" and n come from the
 * caller.
 *
 * Condition 5 (decisions 2 and 5 of S2, 15 and 16 of 2026-12-23): past T + n a
 * dose that is not registered is no longer proposed "da prendere" nor "da
 * recuperare": it can only be registered. A registration is ACCEPTED at any
 * time -- T + n changes what the app proposes, never what it accepts.
 *
 * T is `istanteDose` (promemoria.js), the instant of the page timers and of
 * the published calendar: the same T as the reminders, by construction. n is
 * counted in REAL minutes: two instants in epoch ms, so the night of the DST
 * change counts the minutes that really pass.
 *
 * The next dose of an interval farmaco (Roberto, 2026-12-26: case a and point
 * 1 A of the first stop, point 2 with two cases): registering, correcting or
 * undoing a presa does not take PRESA away from a dose still to take, and does
 * not bring back "da prendere" a dose already registered or past T + n.
 *
 * SENTINEL_S2B_DA_REGISTRARE
 */

import { istanteDose } from './promemoria.js';
import { N_DA_REGISTRARE_MIN } from './constants.js';

const MINUTO_MS = 60_000;
const STATI_APERTI = Object.freeze(['prevista', 'ricalcolata']);

/**
 * The phase of an instant at `adessoMs`: 'davanti' (the instant is ahead,
 * its reminder still to come), 'in_ritardo' (passed, inside n), 'oltre'
 * (past T + n). null when either instant does not read.
 * @param {number|null|undefined} istanteMs
 * @param {number} adessoMs
 * @param {number} [nMin]
 * @returns {'davanti'|'in_ritardo'|'oltre'|null}
 */
export function fase(istanteMs, adessoMs, nMin = N_DA_REGISTRARE_MIN) {
  if (!Number.isFinite(istanteMs) || !Number.isFinite(adessoMs)) return null;
  if (adessoMs < istanteMs) return 'davanti';
  if (adessoMs < istanteMs + nMin * MINUTO_MS) return 'in_ritardo';
  return 'oltre';
}

/**
 * True when the dose is not registered (prevista or ricalcolata) and its T + n
 * has passed. A dose without a time (P3) has no T and is never past it:
 * absence of information never hides a dose.
 * @param {import('./types.js').PlanEntry} entry
 * @param {number} adessoMs
 * @param {number} [nMin]
 */
export function oltreTn(entry, adessoMs, nMin = N_DA_REGISTRARE_MIN) {
  if (!entry || !STATI_APERTI.includes(entry.stato)) return false;
  return fase(istanteDose(entry), adessoMs, nMin) === 'oltre';
}

/**
 * True when the dose is not registered and can only be registered, whatever the
 * others do: past T + n, or `tolta`, taken away from the schedule after its hour
 * (1f of 2026-12-31): that one at once. It still holds the place of the next dose
 * until its own T + n (postoDellaDose.js), as every dose does.
 * SENTINEL_FO_TOLTA
 * @param {import('./types.js').PlanEntry} entry
 * @param {number} adessoMs
 * @param {number} [nMin]
 */
export function soloDaRegistrare(entry, adessoMs, nMin = N_DA_REGISTRARE_MIN) {
  if (!entry || !STATI_APERTI.includes(entry.stato)) return false;
  return entry.tolta === true || oltreTn(entry, adessoMs, nMin);
}

/**
 * The keys of the doses of the plan that can only be registered, but `escludi`: the
 * set the domain receives so that a gesture on one dose never changes the others
 * (decision 16).
 * @param {import('./types.js').Plan} plan
 * @param {number} adessoMs
 * @param {{escludi?: string|null, nMin?: number}} [opzioni]
 * @returns {Set<string>}
 */
export function chiaviDaRegistrare(plan, adessoMs, { escludi = null, nMin = N_DA_REGISTRARE_MIN } = {}) {
  const chiavi = new Set();
  for (const e of plan || []) {
    if (e && e.key !== escludi && soloDaRegistrare(e, adessoMs, nMin)) chiavi.add(e.key);
  }
  return chiavi;
}

/**
 * Whether the recalculation of the next dose may move it from `istanteVecchio`
 * to `istanteNuovo`. It is not done:
 * - when the new hour would be past T + n (case a): the next dose stays as it
 *   was, with its hour and its reminders;
 * - when it would bring to an hour already passed a next dose whose reminder is
 *   still ahead (point 1 A);
 * - when the next dose is already past T + n (decision 16).
 * It is done when the new hour is ahead, or when the next dose was already late
 * and the new hour stays inside T + n. Without a readable clock or instant it
 * is done, as before.
 * @param {{istanteVecchio: number|null, istanteNuovo: number|null, adessoMs: number, nMin?: number}} a
 */
export function ricalcoloAmmesso({ istanteVecchio, istanteNuovo, adessoMs, nMin = N_DA_REGISTRARE_MIN }) {
  const vecchia = fase(istanteVecchio, adessoMs, nMin);
  if (vecchia === 'oltre') return false;
  const nuova = fase(istanteNuovo, adessoMs, nMin);
  if (nuova === null || nuova === 'davanti') return true;
  if (nuova === 'oltre') return false;
  return vecchia !== 'davanti';
}

/**
 * Whether undoing a presa may let the Mini bring its next dose, recalculated,
 * back to the planned hour (the Mini does it by itself, log_assunzioni.py
 * post_undo). It is refused only when the next dose would cross T + n: from
 * "da registrare" back to "da prendere", or from "da prendere" to "da
 * registrare". A next dose that stays "da prendere" goes back to its hour, even
 * late and without the reminder it had ahead (point 2, two cases).
 *
 * `dalleMs`: the later of the two hours plus n. From then on the next dose is
 * past T + n on both hours, and the undo is admitted.
 * @param {{istanteRicalcolata: number|null, istantePrevista: number|null, adessoMs: number, nMin?: number}} a
 * @returns {{ammesso: true} | {ammesso: false, motivo: 'tornerebbe_da_prendere'|'non_piu_da_prendere', dalleMs: number}}
 */
export function annullamentoAmmesso({ istanteRicalcolata, istantePrevista, adessoMs, nMin = N_DA_REGISTRARE_MIN }) {
  const prima = fase(istanteRicalcolata, adessoMs, nMin);
  const dopo = fase(istantePrevista, adessoMs, nMin);
  if (prima === null || dopo === null) return { ammesso: true };
  const daRegistrarePrima = prima === 'oltre';
  const daRegistrareDopo = dopo === 'oltre';
  if (daRegistrarePrima === daRegistrareDopo) return { ammesso: true };
  return {
    ammesso: false,
    motivo: daRegistrarePrima ? 'tornerebbe_da_prendere' : 'non_piu_da_prendere',
    dalleMs: Math.max(istanteRicalcolata, istantePrevista) + nMin * MINUTO_MS,
  };
}
