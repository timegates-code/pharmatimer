// ============================================================
// oreTenuteStore -- the hours a change of schedule keeps, on this phone.
// SENTINEL_FO_ORE_TENUTE_STORE
// ------------------------------------------------------------
// Decision 2 of 2026-12-31. After a change of hours or of profile some doses of
// yesterday, today and tomorrow do not follow the schedule yet
// (domain/cambioOrario.js). For each farmaco there is one entry for each schedule,
// named by its signature (domain/firmaOrari.js), with the only days that differ
// from it: { [farmacoId]: [{ firma, giorni: { [day]: { dosi, usati } } }] }. The
// plan reads the entry of the schedule it has in hand, and no other.
//
// Seat: localStorage, like the outcomes of the registrations (esitiStore.js): on
// WebKit mobile IndexedDB was seen to empty itself. Nothing here is ever sent. A
// phone that loses it goes back to the hours as they are written until the day
// after (the price of decision 2). Nothing here throws, and an entry that does not
// read is not there: the plan is built all the same.
// ============================================================

export const ORE_TENUTE_LS_KEY = "pharmatimer.oreTenute";

const eOggetto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function doseValida(d) {
  return eOggetto(d) && Number.isInteger(d.numero) && (d.ora === null || /^\d{2}:\d{2}$/.test(d.ora));
}

function voceValida(v) {
  return (
    eOggetto(v) &&
    typeof v.firma === "string" &&
    eOggetto(v.giorni) &&
    Object.values(v.giorni).every(
      (g) => eOggetto(g) && Array.isArray(g.dosi) && g.dosi.every(doseValida) && Array.isArray(g.usati)
    )
  );
}

/** The entries of each farmaco as `tieni` gives them back: null, and it goes. */
function traVoci(memoria, tieni) {
  const restano = {};
  for (const [farmacoId, voci] of Object.entries(memoria)) {
    const sue = (Array.isArray(voci) ? voci : []).map(tieni).filter((v) => v !== null);
    if (sue.length > 0) restano[farmacoId] = sue;
  }
  return restano;
}

/** @returns {Record<string, Array<{firma: string, giorni: object}>>} */
export function leggiOreTenute() {
  try {
    const dati = JSON.parse(localStorage.getItem(ORE_TENUTE_LS_KEY) ?? "{}");
    return eOggetto(dati) ? traVoci(dati, (v) => (voceValida(v) ? v : null)) : {};
  } catch {
    return {};
  }
}

/** The memory from `giorno` on: the days that have left the plan are thrown away. */
export function oreTenuteDal(giorno) {
  const memoria = leggiOreTenute();
  const vive = traVoci(memoria, (v) => {
    const giorni = Object.fromEntries(Object.entries(v.giorni).filter(([g]) => g >= giorno));
    return Object.keys(giorni).length > 0 ? { firma: v.firma, giorni } : null;
  });
  if (JSON.stringify(vive) !== JSON.stringify(memoria)) scriviOreTenute(vive);
  return vive;
}

/**
 * Write the whole memory, and read it back: only what is there again is written.
 * SENTINEL_FO_SCRITTA_E_RILETTA
 * @returns {boolean} false: the change these hours are for must not leave
 */
export function scriviOreTenute(memoria) {
  if (Object.keys(memoria).length === 0) return svuotaOreTenute();
  const testo = JSON.stringify(memoria);
  try {
    localStorage.setItem(ORE_TENUTE_LS_KEY, testo);
    return localStorage.getItem(ORE_TENUTE_LS_KEY) === testo;
  } catch {
    return false;
  }
}

/** @returns {boolean} true when nothing is left */
export function svuotaOreTenute() {
  try {
    localStorage.removeItem(ORE_TENUTE_LS_KEY);
    return localStorage.getItem(ORE_TENUTE_LS_KEY) === null;
  } catch {
    return false;
  }
}
