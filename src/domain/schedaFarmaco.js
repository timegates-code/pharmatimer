/**
 * @fileoverview The form of a farmaco: the rows that follow the number of doses, and
 * what keeps "Salva" off (cause 14 of the phase 1, decisions 4, 5 and 6 of 2026-12-31).
 * PURE module: no clock read, no I/O. The phrases are in utils/testi.js
 * (testoMotivoSalva).
 * SENTINEL_FO_REGOLE_SCHEDA
 *
 * Nothing the person wrote changes or goes away without saying it: an hour that is not
 * there is MISSING, never midnight, and it is the person who chooses it.
 */

/** Civil days an interval can hold: 41 * 24 fits `intervallo_ore` DECIMAL(4,1). */
export const GIORNI_MAX = 41;
export const DATE_MAX = 30;

/** How many doses a day the field says, or null when it is not a whole number from 1 on. */
export function quanteDosi(testo) {
  const t = String(testo).trim();
  return /^\d+$/.test(t) && Number(t) >= 1 ? Number(t) : null;
}

/** A row whose hour is still to be chosen. */
export function rigaDaScegliere(numero) {
  return { dose_numero: numero, offset_minuti: '', ancora_riferimento: '', descrizione_momento: '' };
}

const scritta = (r) => r.ancora_riferimento !== '' || Boolean(r.descrizione_momento);
const inFila = (righe) => righe.map((r, i) => (r.dose_numero === i + 1 ? r : { ...r, dose_numero: i + 1 }));

/**
 * The rows for `quante` doses. The ones taken away stay aside, all of them, and come
 * back before any new one; a row nobody wrote in has nothing to keep.
 * SENTINEL_FO_RIGHE_DA_PARTE
 * @param {{orari: object[], daParte: object[]}} righe
 * @param {number} quante
 * @param {(righe: object[]) => object} [nuova] the row to add after these
 */
export function ridimensiona({ orari, daParte }, quante, nuova = (righe) => rigaDaScegliere(righe.length + 1)) {
  if (quante <= orari.length) {
    return { orari: orari.slice(0, quante), daParte: [...orari.slice(quante).filter(scritta), ...daParte] };
  }
  const mancano = quante - orari.length;
  const righe = inFila([...orari, ...daParte.slice(0, mancano)]);
  while (righe.length < quante) righe.push(nuova(righe));
  return { orari: righe, daParte: daParte.slice(mancano) };
}

/**
 * A row with one field changed. SENTINEL_FO_CAMBIA_RIFERIMENTO -- the minutes are worth
 * only with what they refer to: 0 after breakfast is not midnight. A clock hour is to be
 * chosen, a meal starts from its own hour.
 */
export function cambiaRiga(riga, campo, valore) {
  const nuova = { ...riga, [campo]: valore };
  if (campo !== 'ancora_riferimento') return nuova;
  const aOrario = (ancora) => ancora === 'assoluto' || ancora === '';
  if (valore === 'assoluto') return { ...nuova, offset_minuti: '' };
  return aOrario(riga.ancora_riferimento) ? { ...nuova, offset_minuti: 0 } : nuova;
}

export const senzaOra = (r) => (
  r.ancora_riferimento === '' || (r.ancora_riferimento === 'assoluto' && r.offset_minuti === '')
);
export const senzaScarto = (r) => (
  !senzaOra(r) && (r.offset_minuti === '' || !Number.isInteger(Number(r.offset_minuti)))
);

const numeriDi = (righe, manca) => righe.flatMap((r, i) => (manca(r) ? [i + 1] : []));

function motivoOrari(form, { esteso, ore }) {
  if (!esteso && quanteDosi(form.dosi_giornaliere) === null) return { tipo: 'quante_dosi' };
  // Over 24 hours there is one dose: the other rows go away at the save.
  const righe = esteso ? form.orari.slice(0, 1) : form.orari;
  const daScegliere = numeriDi(righe, senzaOra);
  if (daScegliere.length > 0) return { tipo: 'ora_manca', dosi: daScegliere };
  const daScrivere = numeriDi(righe, senzaScarto);
  if (daScrivere.length > 0) return { tipo: 'scarto_manca', dosi: daScrivere };
  const sue = ore.slice(0, righe.length);
  const doppia = sue.find((ora, i) => ora !== null && sue.indexOf(ora) < i);
  return doppia === undefined ? null : { tipo: 'stessa_ora', ora: doppia, dosi: numeriDi(sue, (ora) => ora === doppia) };
}

function motivoInizioEFine(form, { oggi, nuovo }) {
  if (form.data_inizio === '') return { tipo: 'inizio_manca' };
  if (nuovo && form.data_inizio < oggi) return { tipo: 'inizio_passato', giorno: form.data_inizio };
  return form.data_fine !== '' && form.data_fine < form.data_inizio ? { tipo: 'fine_prima' } : null;
}

function motivoDate(form, { oggi, salvate, guidaAMeta }) {
  if (guidaAMeta) return { tipo: 'guida' };
  const righe = form.occorrenze;
  if (!righe.some((r) => r.data || r.ora)) return { tipo: 'date_nessuna' };
  // SENTINEL_FO_DATA_PASSATA -- decision 6: the ones already saved stay, and the one of a
  // dose of yesterday still in Oggi can come back (answer 2 of 2027-01-01).
  const nuovaEPassata = (r) => (
    r.data && r.data < oggi && !salvate.some((s) => s.data === r.data && (!r.ora || s.ora === r.ora))
  );
  const passata = righe.find(nuovaEPassata);
  if (passata) return { tipo: 'data_passata', giorno: passata.data };
  const aMeta = righe.find((r) => !r.data || !r.ora);
  if (aMeta?.data) return { tipo: 'data_senza_ora', giorno: aMeta.data };
  if (aMeta?.ora) return { tipo: 'ora_senza_data', ora: aMeta.ora };
  if (aMeta) return { tipo: 'riga_vuota' };
  const doppia = righe.find((r, i) => righe.findIndex((x) => x.data === r.data && x.ora === r.ora) < i);
  if (doppia) return { tipo: 'data_doppia', giorno: doppia.data, ora: doppia.ora };
  return new Set(righe.map((r) => r.data)).size > DATE_MAX ? { tipo: 'troppe_date' } : null;
}

function motivoIntervallo(form, { intervalloOre, minimoTroppoLungo }) {
  if (form.intervallo_modo === 'giorni') {
    const giorni = quanteDosi(form.intervallo_giorni);
    if (giorni === null || giorni < 2 || giorni > GIORNI_MAX) return { tipo: 'intervallo_giorni' };
  } else if (!(intervalloOre > 0)) return { tipo: 'intervallo_ore' };
  return minimoTroppoLungo ? { tipo: 'minimo' } : null;
}

/**
 * The first thing to put right before the form can be saved, or null. "Salva" is off for
 * one of these and for nothing else, so the form always says why.
 * SENTINEL_FO_MOTIVO_SALVA
 * @param {object} form
 * @param {object} fatti
 * @param {string} fatti.oggi 'YYYY-MM-DD'
 * @param {boolean} fatti.nuovo a farmaco not saved yet
 * @param {boolean} fatti.esteso more than 24 hours between two doses
 * @param {number} fatti.intervalloOre
 * @param {boolean} fatti.minimoTroppoLungo
 * @param {Array<string|null>} fatti.ore 'HH:MM' of each row with the profile in use
 * @param {Array<{data: string, ora: string}>} fatti.salvate the dates it may hold though
 *   past: the ones it already has, and the doses of yesterday still in Oggi
 * @param {boolean} fatti.guidaAMeta a day of the guide not in the list yet
 * @returns {{tipo: string, dosi?: number[], ora?: string, giorno?: string}|null}
 */
export function motivoSalva(form, fatti) {
  const { tipo_frequenza: tipo } = form;
  let motivo = null;
  if (tipo === 'fisso_date') motivo = motivoDate(form, fatti);
  else if (tipo !== '') {
    motivo = (tipo === 'intervallo' ? motivoIntervallo(form, fatti) : null)
      ?? motivoOrari(form, fatti)
      ?? motivoInizioEFine(form, fatti);
  }
  if (motivo !== null) return motivo;
  const compilata = form.nome.trim() !== '' && tipo !== '' && form.relazione_pasto !== '';
  return compilata ? null : { tipo: 'obbligatori' };
}
