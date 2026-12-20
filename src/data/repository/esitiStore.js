// ============================================================
// esitiStore -- the outcomes of the registrations, for SHOWING (S2a).
// SENTINEL_S2A_ESITI_STORE
// ------------------------------------------------------------
// Decision 1 of 2026-11-12: the local data serve to show, never for a
// registration to send later. These records only say what a card shows:
// nothing here is ever sent.
//
// TWO SEATS, point 1 A of the stop of 2026-12-20, on the model of the
// onboarding flag (db.js, BUG-m):
//   - localStorage is the seat of the app: on WebKit mobile IndexedDB was
//     seen to empty itself while localStorage stayed (Finding #10);
//   - a copy for the push worker in IndexedDB, table impostazioni_app, one
//     key: a service worker cannot read localStorage. The copy lists only
//     the doses with an open outcome of a presa, plus the presa elements left
//     in the old queue, so the worker never shows a reminder for a presa the
//     person declared (choice 7 A).
// Both writers NEVER throw. A copy that cannot be written leaves the worker
// with the published text, which is what it shows today for an unknown dose.
// ============================================================

import { db, SETTINGS_KEYS } from "../db.js";
import { esitoValido } from "../../domain/esitoRegistrazione.js";

export const ESITI_LS_KEY = "pharmatimer.esitiRegistrazione";

/**
 * The stored outcomes, keyed by dose. Malformed records are dropped: a card
 * built on a record with holes would state something false.
 * @returns {Record<string, object>}
 */
export function leggiEsiti() {
  let grezzo = null;
  try {
    grezzo = localStorage.getItem(ESITI_LS_KEY);
  } catch {
    return {};
  }
  if (!grezzo) return {};
  let dati;
  try {
    dati = JSON.parse(grezzo);
  } catch {
    return {};
  }
  if (dati === null || typeof dati !== "object" || Array.isArray(dati)) return {};
  const esiti = {};
  for (const [chiave, e] of Object.entries(dati)) {
    if (esitoValido(e) && e.chiave === chiave) esiti[chiave] = e;
  }
  return esiti;
}

/**
 * @param {Record<string, object>} esiti
 * @returns {boolean} true when the record was written
 */
export function salvaEsiti(esiti) {
  try {
    localStorage.setItem(ESITI_LS_KEY, JSON.stringify(esiti ?? {}));
    return true;
  } catch {
    return false;
  }
}

/**
 * Write the worker's copy: one entry per dose, the time the person marked.
 * @param {Array<{farmaco_id: number, data: string, dose_numero: number, ora_tocco: string|null}>} voci
 * @returns {Promise<boolean>}
 */
export async function scriviCopiaWorker(voci) {
  try {
    await db.impostazioni_app.put({
      chiave: SETTINGS_KEYS.ESITI_REGISTRAZIONE,
      valore: Array.isArray(voci) ? voci : [],
    });
    return true;
  } catch {
    return false;
  }
}
