// ============================================================
// salvaFarmacoMini -- a farmaco with its rows, in ONE request to the Mini
// (cause 4 of the phase 1, decision 3 of 2026-12-31).
// SENTINEL_FO_SALVA_FARMACO_MINI
// ------------------------------------------------------------
// It sits beside ApiRepository.js and not inside it: that file stays locked
// (CLAUDE.md section 7; Roberto's answer of 2026-12-31, choice B). It uses the
// conversions ApiRepository already has, unchanged, and SyncRepository is its
// only caller.
//
// The Mini writes farmaco and rows all or nothing (routers/farmaci.py): POST for
// a new one, PUT for one that is there. `invio` is the sign of the form: its code
// and the number of the "Salva", so a repeated one never makes a second farmaco.
// ============================================================

import { apiClient } from "./apiClient.js";
import { RepositoryError } from "./RepositoryError.js";

/**
 * A Mini of before the single request answers without `orari`: it wrote the
 * farmaco and ignored the rows. They leave with the request of before, and if
 * they do not go through the error carries the number of the farmaco, so that
 * the next "Salva" is an edit of that one (ORARI_NON_CONFERMATI). A 2xx that does
 * not read confirms nothing and refuses nothing (RISPOSTA_ILLEGGIBILE). Any other
 * failure goes up as apiClient names it.
 *
 * @param {import('./ApiRepository.js').ApiRepository} api for its conversions
 * @param {{id: number|null, farmaco: object, orari: object[], invio: {id: string, n: number}|null}} richiesta
 * @returns {Promise<{farmaco: object, orari: object[]}>} as the Mini wrote them
 */
export async function salvaFarmacoMini(api, { id = null, farmaco, orari, invio = null }) {
  const righe = orari.map((o) => api._stripOrarioServerFields(o));
  const corpo = { ...api._toApiFarmaco({ ...farmaco, attivo: 1 }), orari: righe };
  if (invio) {
    corpo.invio_id = invio.id;
    corpo.invio_n = invio.n;
  }
  const risposta = id === null
    ? await apiClient.post("/api/farmaci", corpo)
    : await apiClient.put(`/api/farmaci/${id}`, corpo);
  if (!risposta || typeof risposta.id !== "number") {
    throw new RepositoryError({
      code: "RISPOSTA_ILLEGGIBILE",
      message: "La risposta del Mini non si legge",
    });
  }
  const { orari: confermati, ...scritto } = risposta;
  if (Array.isArray(confermati)) {
    return { farmaco: api._fromApiFarmaco(scritto), orari: confermati };
  }
  let mandati;
  try {
    mandati = await apiClient.put(`/api/farmaci/${scritto.id}/orari`, righe);
  } catch (err) {
    const senzaOrari = new RepositoryError({
      code: "ORARI_NON_CONFERMATI",
      message: "Il farmaco è sul Mini, i suoi orari no",
      cause: err,
    });
    senzaOrari.farmacoId = scritto.id;
    throw senzaOrari;
  }
  return {
    farmaco: api._fromApiFarmaco(scritto),
    orari: Array.isArray(mandati) ? mandati : righe.map((r) => ({ ...r, farmaco_id: scritto.id })),
  };
}
