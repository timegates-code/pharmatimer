// ============================================================
// The outcomes of the registrations, in the state (S2a).
// SENTINEL_S2A_GESTORE_ESITI
// ------------------------------------------------------------
// ONE WRITER for the map. The thunks and commitApplyResult change it only
// through here, so a second change never reads the map one render late:
// stateRef follows a dispatch one render later (AppContext). Every change
// is dispatched AND stored in its two seats (repo.salvaEsiti: localStorage
// for the app, the push worker's copy in IndexedDB).
//
// The doses whose gesture is still on its way in THIS session are "in
// volo": the reread of the triggers leaves them to the write path, which is
// already classifying them.
//
// NEVER throws.
// ============================================================

import { esitoValido } from '../domain/esitoRegistrazione.js';

/**
 * @param {{dispatch: Function, repo: object}} deps
 */
export function creaGestoreEsiti({ dispatch, repo }) {
  let correnti = {};
  const inVolo = new Set();

  function pubblica() {
    try {
      dispatch({ type: 'SET_ESITI', payload: correnti });
    } catch {
      // the dispatch of a test double may be absent
    }
    try {
      const p = repo && typeof repo.salvaEsiti === 'function' ? repo.salvaEsiti(correnti) : null;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // storing is for showing: a failure loses no registration
    }
  }

  return {
    /** The current map, keyed by dose. */
    tutti() {
      return correnti;
    },
    /** Load the stored records (at the opening). */
    carica() {
      let letti = {};
      try {
        letti = repo && typeof repo.leggiEsiti === 'function' ? repo.leggiEsiti() ?? {} : {};
      } catch {
        letti = {};
      }
      const validi = {};
      for (const [k, e] of Object.entries(letti || {})) {
        if (esitoValido(e) && e.chiave === k) validi[k] = e;
      }
      correnti = validi;
      pubblica();
    },
    /** Set or replace the records of some doses. */
    imposta(lista) {
      const nuovi = { ...correnti };
      let cambiato = false;
      for (const e of lista || []) {
        if (esitoValido(e)) {
          nuovi[e.chiave] = e;
          cambiato = true;
        }
      }
      if (cambiato) {
        correnti = nuovi;
        pubblica();
      }
    },
    /** Remove the records of some doses: registered, or read. */
    rimuovi(chiavi) {
      const nuovi = { ...correnti };
      let cambiato = false;
      for (const k of chiavi || []) {
        if (Object.prototype.hasOwnProperty.call(nuovi, k)) {
          delete nuovi[k];
          cambiato = true;
        }
      }
      if (cambiato) {
        correnti = nuovi;
        pubblica();
      }
    },
    /** Replace everything (the reset of the data). */
    sostituisci(mappa) {
      correnti = { ...(mappa || {}) };
      pubblica();
    },
    /** Store again: the left elements changed, and so does the worker copy. */
    risalva() {
      pubblica();
    },
    segnaInVolo(chiave) {
      if (typeof chiave === 'string') inVolo.add(chiave);
    },
    fineVolo(chiave) {
      inVolo.delete(chiave);
    },
    inVolo(chiave) {
      return inVolo.has(chiave);
    },
  };
}
