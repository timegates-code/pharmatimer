/**
 * @fileoverview The signature of a schedule: the farmaco, its rows and the
 * profile, for what they say about WHEN. PURE module.
 *
 * Two schedules with the same signature give the same doses, so a change that
 * leaves it as it was moves nothing. The hours a change keeps are stored under the
 * signature of the schedule they are for (data/repository/oreTenuteStore.js): with
 * the schedule of before, or another one, in hand, nobody takes them.
 *
 * The hour is computed with the profile, never read from the row: the one a row
 * carries is of the profile of the day it was saved.
 * SENTINEL_FO_FIRMA
 */

import { computeOraPrevista, isOrarioNonRisolvibile } from './orarioResolver.js';

function oraRicorrente(orario, profilo) {
  try {
    return computeOraPrevista(orario, profilo);
  } catch (err) {
    if (!isOrarioNonRisolvibile(err)) throw err;
    return null;
  }
}

/**
 * @param {{farmaco: import('./types.js').Farmaco, orari: import('./types.js').OrarioBase[],
 *          profilo: import('./types.js').Profilo}} programma
 * @returns {string} type, interval, start, end, then [date, number, hour] of each row
 */
export function firmaOrari({ farmaco, orari, profilo }) {
  const righe = orari
    .map((o) => [o.data_specifica || null, Number(o.dose_numero), oraRicorrente(o, profilo)])
    .sort((a, b) => String(a[0] ?? '').localeCompare(String(b[0] ?? '')) || a[1] - b[1]);
  const aIntervallo = farmaco.tipo_frequenza === 'intervallo' && farmaco.intervallo_ore != null;
  return JSON.stringify([
    farmaco.tipo_frequenza, aIntervallo ? Number(farmaco.intervallo_ore) : null,
    farmaco.data_inizio || null, farmaco.data_fine || null, righe,
  ]);
}
