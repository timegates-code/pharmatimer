// ============================================================
// salvataggiStore -- the saves whose outcome is not known yet, for SHOWING.
// SENTINEL_FO_INCERTI_STORE
// ------------------------------------------------------------
// Point l of the answer to F1 (2026-12-31): the line "Non so ancora se ... e
// stato salvato" does not go away by itself, so it survives a closed app too.
// These records only say what the list of the farmaci shows: nothing here is
// ever sent. Seat: localStorage, like the outcomes of the registrations
// (esitiStore.js) -- on WebKit mobile IndexedDB was seen to empty itself.
// Neither function throws.
// ============================================================

import { incertoValido } from "../../domain/salvataggio.js";

export const INCERTI_LS_KEY = "pharmatimer.salvataggiIncerti";

/**
 * The stored records, in the order of the saves. Malformed ones are dropped.
 * @returns {object[]}
 */
export function leggiIncerti() {
  try {
    const dati = JSON.parse(localStorage.getItem(INCERTI_LS_KEY) ?? "[]");
    return Array.isArray(dati) ? dati.filter(incertoValido) : [];
  } catch {
    return [];
  }
}

/**
 * @param {object[]} lista
 * @returns {boolean} true when the list was written
 */
export function scriviIncerti(lista) {
  try {
    localStorage.setItem(INCERTI_LS_KEY, JSON.stringify(lista ?? []));
    return true;
  } catch {
    return false;
  }
}
