/**
 * @fileoverview The save of a farmaco with its rows (cause 4 of the phase 1,
 * decision 3 of 2026-12-31). PURE module: no I/O, no clock read.
 *
 * After "Salva" the app says one of three things, never a false one: saved, not
 * saved, not known. A save whose outcome is not known leaves a record, and the
 * list of the farmaci shows it until the person reads how it ended (point l of
 * the answer to F1): reread the list FROM THE MINI, it says whether the farmaco
 * was saved or has to be added again.
 *
 * SENTINEL_FO_SALVATAGGIO_DOMINIO
 */

import { ATTESA_REGISTRAZIONE_MS, MARGINE_NON_REGISTRATA_MS } from './constants.js';

/** What a save that is not confirmed is. */
export const ESITI_SALVA = Object.freeze({
  // Certain: nothing left, or the Mini answered no.
  NON_SALVATO: 'non_salvato',
  NON_SI_SA: 'non_si_sa',
  // A Mini of before the single save: the farmaco is written, its rows are not.
  ORARI_NON_CONFERMATI: 'orari_non_confermati',
});

/** The states of the record of a save whose outcome was not known. */
export const STATI_INCERTO = Object.freeze({
  ATTESA: 'attesa',
  SALVATO: 'salvato',
  DA_RIFARE: 'da_rifare',
  // The edit of a farmaco that is not in the list any more.
  ASSENTE: 'assente',
});

const STATI_NOTI = Object.freeze(Object.values(STATI_INCERTO));

const testo = (v) => (v === undefined || v === '' ? null : v);
const numero = (v) => (v == null || v === '' ? null : Number(v));

/**
 * The data of a form as one string, the same for what the phone sent and for
 * what the Mini gives back: without the fields the server owns, with the numbers
 * as numbers and the rows in their own order. The hour of a row is left out: it
 * follows from the anchor and the profile.
 * @param {object} farmaco
 * @param {object[]} orari
 * @returns {string}
 */
export function improntaScheda(farmaco, orari) {
  const f = farmaco ?? {};
  const righe = (orari ?? [])
    .map((o) => [
      testo(o.data_specifica),
      Number(o.dose_numero),
      numero(o.offset_minuti),
      testo(o.ancora_riferimento),
      testo(o.descrizione_momento),
    ])
    .sort((a, b) => String(a[0] ?? '').localeCompare(String(b[0] ?? '')) || a[1] - b[1]);
  return JSON.stringify([
    testo(f.nome), testo(f.principio_attivo), testo(f.funzione), testo(f.tipo_frequenza),
    numero(f.intervallo_ore), numero(f.intervallo_minimo_ore), numero(f.dosi_giornaliere),
    testo(f.relazione_pasto), testo(f.dettaglio_pasto), testo(f.note),
    testo(f.data_inizio), testo(f.data_fine), righe,
  ]);
}

/** Two names a person reads as the same one. */
export function nomeUguale(a, b) {
  return String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
}

/**
 * How a save whose outcome was not known ended, against the list the MINI gave:
 * never against the copy of the phone, which does not know.
 *
 * Saved: the farmaco holds the data that were sent. For a new one it is looked
 * for among those that were not in the list when its form was first sent, by any
 * of the names the form had. When it is there with other data -- an earlier
 * "Salva" of the same form was written, the last correction was not -- the
 * record becomes the one of an EDIT to redo: "va aggiunto di nuovo" would make a
 * second farmaco, and two doses.
 *
 * "Not saved" is concluded only when the request can no longer be written: not
 * while it is open, and not before the same margin as a registration (rule 4.1 B
 * of 2026-12-20). Once told, it does not change: only the person takes the
 * record away. SENTINEL_FO_RISOLVI_INCERTO
 *
 * @param {object} record
 * @param {{farmaci: object[], orari: object[]}} elenco
 * @param {number} adessoMs
 * @param {{aperta?: boolean}} [opzioni] the request is still on its way
 */
export function risolviIncerto(record, elenco, adessoMs, { aperta = false } = {}) {
  if (record.stato !== STATI_INCERTO.ATTESA) return record;
  const farmaci = elenco?.farmaci ?? [];
  const nuovo = record.farmaco_id === null;
  const candidati = nuovo
    ? farmaci.filter((f) => !record.noti.includes(f.id) && record.nomi.some((n) => nomeUguale(f.nome, n)))
    : farmaci.filter((f) => f.id === record.farmaco_id);
  if (!nuovo && candidati.length === 0) return { ...record, stato: STATI_INCERTO.ASSENTE };
  const scritto = candidati.some((f) => {
    const righe = (elenco?.orari ?? []).filter((o) => o.farmaco_id === f.id);
    return improntaScheda(f, righe) === record.impronta;
  });
  if (scritto) return { ...record, stato: STATI_INCERTO.SALVATO };
  if (aperta || adessoMs < record.inviata_ms + ATTESA_REGISTRAZIONE_MS + MARGINE_NON_REGISTRATA_MS) return record;
  const { id = null, nome = record.nome } = candidati[0] ?? {};
  return { ...record, stato: STATI_INCERTO.DA_RIFARE, farmaco_id: id, nome };
}

/** A stored record is trusted only when it carries the facts its line needs. */
export function incertoValido(r) {
  return (
    r !== null &&
    typeof r === 'object' &&
    typeof r.codice === 'string' && r.codice !== '' &&
    typeof r.nome === 'string' && r.nome !== '' &&
    (r.farmaco_id === null || Number.isInteger(r.farmaco_id)) &&
    Array.isArray(r.nomi) && r.nomi.length > 0 &&
    Array.isArray(r.noti) &&
    typeof r.impronta === 'string' &&
    Number.isFinite(r.inviata_ms) &&
    STATI_NOTI.includes(r.stato)
  );
}
