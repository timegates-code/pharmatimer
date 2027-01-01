// ============================================================
// Selectors — pure read-only projections of AppState.
// Kept minimal per Changelog §13/D (scope 5b). More are added on demand.
// Sessione 7a (§6.27): `selectImpostazione` exposes the generic
// `state.impostazioni` dict introduced with AMB-7a.M.
// Sessione 7b-1 (AMB-7b.F): `selectCountersForDay` computes the header
// counters for a given day with TOLLERANZA_MIN-aware "in ritardo" logic
// (Changelog §6.9 bugfix versus the mockup's `diff < 0`).
// Sessione 7c-1 (AMB-7c-1.J): `selectEntryByKey` added as a pure lookup
// helper. Preparatory for 7c-2 auto-prompt hydration, but also useful
// to modals that need fresh entry data post-dispatch. Not used by the
// 4 tap-driven modals of 7c-1 themselves (they receive `entry` via
// props); keeping it here contains the surface area of 7c-2.
// Sessione 7c-2 (AMB-7c-2.H): `selectPromptEntry` hydrates the entry
// pointed to by `state.prompt.entryKey`, composing `selectEntryByKey`.
// Consumed by OggiView's auto-prompt useEffect to open RecuperoModal
// with source='auto' when the domain raises a 'gap_recovery' prompt.
// CP5 v3.0.0 Step 1 (§6.176/§6.179):
//   - `selectToast` exposes `state.toast` (CP5 §6.176 — Toast Mit-C).
//   - `selectDataInizioTerapia` derives min(farmaci_attivi.data_inizio)
//     for UI/debug (Q-S5=2). The actual plan-window filter lives in
//     planBuilder.isFarmacoActiveOn (already active since Step 4a),
//     so this selector is purely additive — see §6.179 rationale.
// ============================================================
//
// Purity: selectors never call `new Date()` internally for clock
// resolution — they delegate to `utils/now.resolveNow`, which accepts
// a `referenceDate` defaulted to `new Date()`. Tests can inject a
// deterministic referenceDate; the `useNow` hook invokes selectors
// with the tick-driven reference.

import { resolveNow } from '../utils/now.js';
import { addDays, minutesToTime } from '../utils/time.js';
import { istanteDose } from '../domain/promemoria.js';
import { applyAnnullaAssunzione } from '../domain/recalc.js';
import {
  preseDichiarate,
  daRegistrarePerUnaPresa,
  chiTieneIlPosto,
} from '../domain/postoDellaDose.js';
import {
  groupEntriesByDayAndMomento,
  formatDateLabel,
  effHHMM,
  effectiveDateStr,
  statoCard,
} from '../utils/uiState.js';
// CP10 v3.0.0 Step 2 (§6.188): selectProssimaDoseFuoriPlan dependencies.
import {
  computeOraPrevistaOnDay,
  isOrarioNonRisolvibile,
} from '../domain/orarioResolver.js';
import {
  isExtendedInterval,
  computeExtendedOccurrencesInWindow,
} from '../domain/extendedFrequency.js';
import { valutaCanale } from '../domain/statoCanale.js';
import { cambiaOrario } from '../domain/cambioOrario.js';
import { giorniTenuti } from '../domain/planBuilder.js';
import { bloccaCard, presaNellEsito } from '../domain/esitoRegistrazione.js';

/** Convert 'HH:MM' to minutes-from-midnight. */
function hhmmToMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Effective time of a plan entry as 'HH:MM', or null for a dose without a
 * time (P3 containment: orario_non_risolvibile). Every temporal selector below
 * skips such a dose -- it is neither late nor next, it is unplaced -- while
 * the counters still count it among the doses still to take. S2b: through
 * effHHMM, so a recalculated hour (ISO 'YYYY-MM-DDTHH:MM') reads as HH:MM too.
 */
function effOrNull(e) {
  return effHHMM(e);
}

/**
 * S2b: the classification of the cards (utils/uiState.js statoCard) for every
 * entry of the state at `now`, with the outcome and the copy of the state.
 * Decision 3 of 2026-12-30: the declared prese come from the WHOLE plan, and
 * from the doses that left it, whatever `entries` is asked for: a presa of
 * yesterday's dose counts for today's. SENTINEL_RA_CLASSIFICA
 */
function classifica(state, risolto, entries) {
  const adessoMs = risolto.date.getTime();
  const copia = state.senzaCollegamento === true;
  const prese = preseDichiarate(state.plan, state.esiti ?? {}, state.preseUscite);
  return entries.map((e) => ({
    entry: e,
    stato: statoCard(e, {
      now: risolto,
      adessoMs,
      esito: state.esiti?.[e.key] ?? null,
      copia,
      perUnaPresa: daRegistrarePerUnaPresa(e, { prese, adessoMs }),
    }),
  }));
}

/** The states of a card (utils/uiState.js statoCard) of a dose that is not to take. */
export const NON_DA_PRENDERE = Object.freeze(['presa', 'saltata', 'sospesa', 'bloccata', 'da_registrare']);

/**
 * Today's date as 'YYYY-MM-DD' (local TZ). Independent of
 * `simulatedNow`: the simulator shifts the clock within a day,
 * not the calendar.
 * @param {import('./reducer.js').AppState} state
 * @param {Date} [now]
 * @returns {string}
 */
export function selectToday(state, now = new Date()) {
  return resolveNow(state, now).dateStr;
}

/**
 * All plan entries for a given day, preserving plan sort order.
 * @param {import('./reducer.js').AppState} state
 * @param {string} dateStr 'YYYY-MM-DD'
 * @returns {import('../domain/types.js').PlanEntry[]}
 */
export function selectEntriesForDay(state, dateStr) {
  return state.plan.filter(e => e.dateStr === dateStr);
}

/**
 * Entries whose dose actually falls on `dateStr`: the ones PLANNED on that
 * day, plus the ones planned on another day and recalculated INTO it (a
 * recalc keeps its original `dateStr` and moves only `ora_ricalcolata`, so
 * `effectiveDateStr` is the only field that tells where the dose lands).
 *
 * Superset of `selectEntriesForDay` by construction: the union adds, it
 * never drops an entry the day filter would return. That is the fail-safe
 * direction -- a dose recalculated OUT of `dateStr` (today -> tomorrow) is
 * still returned here, because dropping a delivery is M2 whichever side of
 * midnight it happens on.
 *
 * Single seat of the reminder window (`rescheduleAllNotifications`): any new
 * delivery channel inherits this selector, not the raw `dateStr` filter.
 *
 * @param {import('./reducer.js').AppState} state
 * @param {string} dateStr 'YYYY-MM-DD'
 * @returns {import('../domain/types.js').PlanEntry[]}
 */
export function selectEntriesForEffectiveDay(state, dateStr) {
  const pianificate = selectEntriesForDay(state, dateStr);
  const ricalcolateDentro = (state.plan ?? []).filter(
    e => e.dateStr !== dateStr && effectiveDateStr(e) === dateStr,
  );
  return [...pianificate, ...ricalcolateDentro];
}

/**
 * Next due dose for today: first entry with stato in
 * {'prevista','ricalcolata'} whose effective scheduled time
 * (ora_ricalcolata ?? ora_prevista) is >= current HH:MM. If none
 * (all past or none remaining), returns null.
 * Current time is resolved via `resolveNow(state, now)` so that
 * `state.simulatedNow` is honoured uniformly with hook/thunks.
 * @param {import('./reducer.js').AppState} state
 * @param {Date} [now]
 * @returns {import('../domain/types.js').PlanEntry|null}
 */
export function selectProssimaDose(state, now = new Date()) {
  const { dateStr: today, minutes: nowMin } = resolveNow(state, now);

  const candidates = state.plan
    .filter(e =>
      e.dateStr === today &&
      (e.stato === 'prevista' || e.stato === 'ricalcolata') &&
      effOrNull(e) !== null
    )
    .map(e => ({ entry: e, min: hhmmToMinutes(effOrNull(e)) }))
    .filter(x => x.min >= nowMin)
    .sort((a, b) => a.min - b.min);

  return candidates.length > 0 ? candidates[0].entry : null;
}

/**
 * Full farmaci list from state. Post-CP1 flip GET_FARMACI_SOLO_ATTIVI=true,
 * the array already contains only active farmaci (filtered at repo level).
 * Use this selector in Config/Oggi UI; `selectFarmaciAttivi` is retained for
 * defensive filtering when a stale cache might include `attivo=0` entries.
 * @param {import('./reducer.js').AppState} state
 * @returns {import('../domain/types.js').Farmaco[]}
 */
export function selectFarmaci(state) {
  return state.farmaci || [];
}

/**
 * Active farmaci (attivo=1 or truthy).
 * @param {import('./reducer.js').AppState} state
 * @returns {import('../domain/types.js').Farmaco[]}
 */
export function selectFarmaciAttivi(state) {
  return state.farmaci.filter(f => f.attivo);
}

/**
 * Lookup a farmaco by id. Returns null if not found (never undefined).
 *
 * Sessione 8c-2 CP5 / AMB-8c-2.C: signature aligned with selectProfiloById
 * `(state, id) => ...` for internal consistency. The §11 v2.5.28 prompt
 * sketched a curried form `(id) => (s) => ...`; the non-curried shape here
 * wins because every existing call-site reads selectors that way
 * (actions.js:514 `selectProfiloById(getState(), id)`).
 *
 * Defensive `state.farmaci || []` guards against very-early render paths
 * where the slice might not yet be initialised.
 *
 * @param {import('./reducer.js').AppState} state
 * @param {number} id
 * @returns {import('../domain/types.js').Farmaco | null}
 */
export function selectFarmacoById(state, id) {
  return (state.farmaci || []).find((f) => f.id === id) ?? null;
}

/**
 * True if an error is currently set on the state.
 * @param {import('./reducer.js').AppState} state
 * @returns {boolean}
 */
export function selectHasError(state) {
  return state.error !== null;
}

/**
 * Read a value from the generic `state.impostazioni` dict.
 * Returns `null` when the key is absent (never undefined).
 * AMB-7a.M / Changelog §6.27.
 * @param {import('./reducer.js').AppState} state
 * @param {string} chiave
 * @returns {any | null}
 */
export function selectImpostazione(state, chiave) {
  const v = state.impostazioni?.[chiave];
  return v === undefined ? null : v;
}

/**
 * Aggregate counters for the Oggi header, computed for a given `dateStr`
 * relative to a given `now`.
 *
 * Returned shape:
 *   {
 *     presi:      number,          // count of stato === 'presa'
 *     saltate:    number,          // count of stato === 'saltata'
 *     sospese:    number,          // count of stato === 'sospesa'
 *     inRitardo:  number,          // pending entries past TOLLERANZA_MIN
 *     prossimoIn: number | null,   // minutes to the next pending dose ≥ now
 *     restanti:   number,          // pending entries NOT in ritardo
 *   }
 *
 * Rules (align with Spec §5.3 / §5.5 and getCardState):
 *   - "pending" := stato ∈ {'prevista', 'ricalcolata'}
 *   - An entry is "in ritardo" only when
 *         doseMin < nowMin - TOLLERANZA_MIN
 *     i.e. strictly past the tolerance window. At exactly -15 min it is still
 *     "prossima" (boundary inclusive), mirroring getCardState. This is the
 *     Changelog §6.9 / AMB-7b.F bugfix against the mockup's `doseMin < nowMin`.
 *   - `restanti = pending − inRitardo` (invariant: pending = inRitardo + restanti).
 *   - `prossimoIn` considers pending entries whose effective time ≥ nowMin,
 *     sorted ASC; returns the diff in minutes for the earliest one, or null
 *     if none.
 *
 * Other-day behaviour: when `dateStr !== resolvedNow.dateStr`, the temporal
 * concepts "in ritardo" and "prossimoIn" do not apply (a dose at 09:00
 * yesterday is not an alert today; the comparison is HH:MM only and would be
 * misleading across days). In that case the selector returns
 * `inRitardo = 0`, `prossimoIn = null`, and `restanti = pending.length`.
 * Historical counters (presi/saltate/sospese) are always computed from the
 * day's own entries regardless.
 *
 * Purity: `resolveNow(state, now)` is used to honour `state.simulatedNow`
 * uniformly with selectProssimaDose / thunks.
 *
 * @param {import('./reducer.js').AppState} state
 * @param {string} dateStr 'YYYY-MM-DD'
 * @param {Date} [now]
 * @returns {{
 *   presi: number,
 *   saltate: number,
 *   sospese: number,
 *   inRitardo: number,
 *   prossimoIn: number | null,
 *   restanti: number,
 * }}
 */
export function selectCountersForDay(state, dateStr, now = new Date()) {
  const risolto = resolveNow(state, now);
  const { dateStr: todayStr, minutes: nowMin } = risolto;
  const isToday = dateStr === todayStr;

  const dayEntries = state.plan.filter(e => e.dateStr === dateStr);

  const presi = dayEntries.filter(e => e.stato === 'presa').length;
  const saltate = dayEntries.filter(e => e.stato === 'saltata').length;
  const sospese = dayEntries.filter(e => e.stato === 'sospesa').length;

  // SENTINEL_S2B_CONTATORI -- choice 9 A of 2026-12-26: the counters come
  // from the classification of the cards. Not "da prendere": a dose whose
  // registration is in flight, to verify, or (for a presa) not registered
  // (S2a), and a dose past T + n (condition 5). A dose of the copy counts
  // among the "restanti", never as late nor as next: the copy never says what
  // is da prendere (decision 1).
  const pending = classifica(state, risolto, dayEntries).filter(
    x => !NON_DA_PRENDERE.includes(x.stato)
  );

  // Default (non-today) behaviour: no temporal classification.
  let inRitardo = 0;
  let restanti = pending.length;
  let prossimoIn = null;

  if (isToday) {
    inRitardo = pending.filter(x => x.stato === 'in_ritardo').length;
    restanti = pending.length - inRitardo;

    const future = pending
      .filter(x => x.stato !== 'copia' && effOrNull(x.entry) !== null && effectiveDateStr(x.entry) === todayStr)
      .map(x => ({ entry: x.entry, min: hhmmToMinutes(effOrNull(x.entry)) }))
      .filter(x => x.min >= nowMin)
      .sort((a, b) => a.min - b.min);
    prossimoIn = future.length > 0 ? future[0].min - nowMin : null;
  }

  return { presi, saltate, sospese, inRitardo, prossimoIn, restanti };
}

/**
 * S2b, condition 5: the doses of the plan past T + n, not registered -- or
 * with a presa "non registrata" past T + n -- for the section "Da registrare"
 * at the top of Oggi, oldest first. A dose is in one place only: here, or at
 * its hour.
 * @param {import('./reducer.js').AppState} state
 * @param {Date} [now]
 * @returns {import('../domain/types.js').PlanEntry[]}
 */
export function selectDaRegistrare(state, now = new Date()) {
  const risolto = resolveNow(state, now);
  return classifica(state, risolto, state.plan ?? [])
    .filter(x => x.stato === 'da_registrare')
    .map(x => x.entry)
    .sort((a, b) => (istanteDose(a) ?? 0) - (istanteDose(b) ?? 0));
}

/**
 * S2b, decision 14: the outcomes of the doses that are not in the plan any
 * more -- a day before yesterday, a farmaco gone -- for the section at the top
 * of Oggi. They never go away by themselves: only the Mini's registration, or
 * "Ho letto" where S2a offers it, removes them.
 * SENTINEL_S2B_FUORI_PIANO_SELETTORE
 * @param {import('./reducer.js').AppState} state
 * @returns {object[]}
 */
export function selectEsitiFuoriPiano(state) {
  const chiavi = new Set((state.plan ?? []).map(e => e.key));
  return Object.values(state.esiti ?? {})
    .filter(e => e && typeof e.chiave === 'string' && !chiavi.has(e.chiave))
    .sort((a, b) => {
      if (a.data !== b.data) return a.data < b.data ? -1 : 1;
      if (a.farmaco_id !== b.farmaco_id) return a.farmaco_id - b.farmaco_id;
      return a.dose_numero - b.dose_numero;
    });
}

/**
 * The state of every card of the plan, keyed by dose: the one classification
 * (utils/uiState.js statoCard) that Oggi draws and that the counters and the
 * scroll anchor read.
 * @param {import('./reducer.js').AppState} state
 * @param {Date} [now]
 * @returns {Map<string, string>}
 */
export function selectStatiCard(state, now = new Date()) {
  const risolto = resolveNow(state, now);
  return new Map(classifica(state, risolto, state.plan ?? []).map(x => [x.entry.key, x.stato]));
}

/**
 * Decision 7 of 2026-12-30: the doses still to come that have no PRESA, and no
 * "L'ho presa alle...", because a dose of the same farmaco comes first; each
 * with the dose it comes after (domain/postoDellaDose.js chiTieneIlPosto).
 * SENTINEL_RA_CHI_ASPETTA
 * @param {import('./reducer.js').AppState} state
 * @param {Date} [now]
 * @returns {Map<string, import('../domain/types.js').PlanEntry>}
 */
export function selectDosiCheAspettano(state, now = new Date()) {
  const adessoMs = resolveNow(state, now).date.getTime();
  const plan = state.plan ?? [];
  const aspettano = new Map();
  for (const e of plan) {
    const prima = chiTieneIlPosto(e, { plan, esiti: state.esiti ?? {}, adessoMs });
    if (prima !== null) aspettano.set(e.key, prima);
  }
  return aspettano;
}

/**
 * Choice 5 A of 2026-12-31: the place of each dose among the ones of its farmaco on the
 * day it is shown, by hour. After a change of hours the number of a dose is only its
 * name: the 14:00 may be the third, and come second.
 * SENTINEL_FO_POSTI_NEL_GIORNO
 * @param {import('./reducer.js').AppState} state
 * @returns {Map<string, {numero: number, quante: number}>} keyed by dose
 */
export function selectPostiNelGiorno(state) {
  const posti = new Map();
  for (const { groups } of groupEntriesByDayAndMomento(state.plan ?? [])) {
    const perFarmaco = new Map();
    for (const e of groups.flatMap(g => g.entries)) {
      perFarmaco.set(e.farmaco.id, [...(perFarmaco.get(e.farmaco.id) ?? []), e.key]);
    }
    for (const chiavi of perFarmaco.values()) {
      chiavi.forEach((key, i) => posti.set(key, { numero: i + 1, quante: chiavi.length }));
    }
  }
  return posti;
}

/**
 * The specific dates of a form that will not be in Oggi once it is saved, from today on:
 * the rule of a change (domain/cambioOrario.js) asked before it leaves, for the form to
 * say it (choice 4 A of 2026-12-31 and point f of the answer to F1). Of a new farmaco,
 * only the hours of today already past. A date that was there already is the same dose
 * as before the change, and there is nothing to say of it. Not so the one a dose was
 * counted for, when that dose goes back to its own date: from now on it is another dose.
 * SENTINEL_FO_DATE_MANCANTI
 * @param {import('./reducer.js').AppState} state
 * @param {{id: number|null, farmaco: object, orari: object[], tenute?: object[]}} scheda
 *   what would leave with "Salva", and the hours the farmaco has kept on this phone
 * @param {Date} [now]
 * @returns {Array<{giorno: string, ora: string, perche: 'passata'|'vicina'|'stessa', vicina: string|null,
 *   altra: {giorno: string, ora: string, stato: string|null}|null}>}
 *   `altra`: the dose that is there instead of it
 */
export function selectDateMancanti(state, { id, farmaco, orari, tenute = [] }, now = new Date()) {
  const { dateStr: oggi, hhmm, date } = resolveNow(state, now);
  const { profiloAttivo: profilo } = state;
  const diPrima = (state.farmaci ?? []).find(f => f.id === id);
  if (!diPrima || !profilo) {
    return orari
      .filter(o => o.data_specifica === oggi && o.ora_prevista <= hhmm)
      .map(o => ({ giorno: oggi, ora: o.ora_prevista, perche: 'passata', vicina: null, altra: null }));
  }
  const prima = { farmaco: diPrima, orari: (state.orari ?? []).filter(o => o.farmaco_id === id), profilo };
  let righe;
  try {
    ({ righe } = cambiaOrario({
      prima,
      dopo: { farmaco: { ...diPrima, ...farmaco }, orari, profilo },
      piano: state.plan ?? [], giornoDelPiano: state.lastBuiltForDay ?? oggi, tenute,
      registro: state.preseUscite ?? [], esiti: state.esiti ?? {}, oggi, adessoMs: date.getTime(),
    }));
  } catch {
    // The same failure stops the change at "Salva", and is said there (point m).
    return [];
  }
  const elenco = new Set(orari.map(o => `${o.data_specifica} ${o.ora_prevista}`));
  const lasciate = new Set(Object.entries(giorniTenuti(tenute, prima)).flatMap(([giorno, { dosi }]) => (
    dosi.filter(d => elenco.has(`${giorno} ${d.ora}`)).map(d => d.alPostoDi)
  )));
  const cera = new Set(
    prima.orari.map(o => `${o.data_specifica} ${minutesToTime(Number(o.offset_minuti))}`).filter(d => !lasciate.has(d))
  );
  return righe
    // SENTINEL_QV_SCHEDA_COM_ERA -- since 2027-01-01 the sheet has a line also for a dose of a
    // day after that stays at its old hour with nothing missing. The form says what it said.
    .filter(r => r.nuova !== null && (r.manca || r.dose.giorno === oggi))
    .filter(r => r.nuova.giorno >= oggi && !cera.has(`${r.nuova.giorno} ${r.nuova.ora}`))
    .map(r => ({
      ...r.nuova,
      perche: r.perche ?? (r.manca ? 'stessa' : 'passata'),
      vicina: r.vicina ?? null,
      altra: r.dose && { ...r.dose, stato: r.stato ?? null },
    }));
}

/**
 * The doses of yesterday a farmaco still has in Oggi, as dates of its form: one of them
 * can go back in the list though its day is past. It is that very dose, and no past one
 * comes of it (answer 2 of 2027-01-01; domain/cambioOrario.js).
 * SENTINEL_FO_DATE_DI_IERI
 * @param {import('./reducer.js').AppState} state
 * @param {number|null} farmacoId
 * @param {string} oggi 'YYYY-MM-DD'
 * @returns {Array<{data: string, ora: string}>}
 */
export function selectDateDiIeri(state, farmacoId, oggi) {
  const ieri = addDays(oggi, -1);
  return (state.plan ?? [])
    .filter(e => e.farmaco.id === farmacoId && e.dateStr === ieri && e.ora_prevista !== null)
    .map(e => ({ data: ieri, ora: e.ora_prevista }));
}

/**
 * What a farmaco would take away with it, deleted or ended before today: its doses whose
 * hour has come and that nobody has registered (decision 8 of 2026-12-31), and its
 * declared prese the Mini has not registered (point i of the answer to F1), the ones of
 * the doses that left the plan too.
 * SENTINEL_FO_DA_CHIUDERE
 * @param {import('./reducer.js').AppState} state
 * @param {number} farmacoId
 * @param {{dopoIl?: string}} [opzioni] only the doses of the days after this one
 * @param {Date} [now]
 * @returns {{nonRegistrate: Array<{giorno: string, ora: string}>, daChiarire: Array<{giorno: string, ora: string|null}>}}
 */
export function selectDosiDaChiudere(state, farmacoId, { dopoIl = '' } = {}, now = new Date()) {
  const adessoMs = resolveNow(state, now).date.getTime();
  const esitoDi = e => state.esiti?.[e.key] ?? null;
  const presaAperta = esito => bloccaCard(esito) && presaNellEsito(esito) !== null;
  const quando = e => ({ giorno: effectiveDateStr(e), ora: effHHMM(e) });
  const passata = e => {
    const t = istanteDose(e);
    return t !== null && t <= adessoMs;
  };
  const sue = (state.plan ?? []).filter(e => e.farmaco.id === farmacoId && e.dateStr > dopoIl);
  const uscite = selectEsitiFuoriPiano(state)
    .filter(e => dopoIl === '' && e.farmaco_id === farmacoId && presaAperta(e))
    .map(e => ({ dateStr: e.data, ora_prevista: e.ora_prevista?.slice(0, 5) ?? null, ora_ricalcolata: e.ora_ricalcolata ?? null }));
  return {
    nonRegistrate: sue
      .filter(e => ['prevista', 'ricalcolata'].includes(e.stato) && !bloccaCard(esitoDi(e)) && passata(e))
      .map(quando),
    daChiarire: [...uscite, ...sue.filter(e => presaAperta(esitoDi(e)))].map(quando),
  };
}

/**
 * Where the dose goes when its presa is undone now: 'da_registrare' or
 * 'da_prendere'. The sheet of a dose taken says it before the tap (F1 3.2 of
 * 2026-12-30). It is the classification of the plan as the undo leaves it, so
 * the answer is the one the card gives a moment later.
 * SENTINEL_RA_DOVE_TORNA
 * @param {import('./reducer.js').AppState} state
 * @param {string} entryKey
 * @param {Date} [now]
 * @returns {'da_registrare'|'da_prendere'}
 */
export function selectDoveTorna(state, entryKey, now = new Date()) {
  let plan;
  try {
    ({ plan } = applyAnnullaAssunzione(state.plan ?? [], entryKey));
  } catch {
    // An undo refused at the tap: only the dose itself, reopened.
    plan = (state.plan ?? []).map(e => (
      e.key === entryKey ? { ...e, stato: e.ora_ricalcolata ? 'ricalcolata' : 'prevista', ora_effettiva: null } : e
    ));
  }
  const { [entryKey]: _suo, ...esiti } = state.esiti ?? {};
  const stato = selectStatiCard({ ...state, plan, esiti }, now).get(entryKey);
  return stato === 'da_registrare' ? 'da_registrare' : 'da_prendere';
}

/**
 * Return the plan entry matching `entryKey`, or null if none is found.
 *
 * Pure helper. Preparatory for 7c-2 auto-prompt hydration (the prompt in
 * state.prompt stores an `entryKey`; consumers need to hydrate the full
 * entry before rendering). The 4 tap-driven modals of 7c-1 do not use
 * this selector — they receive `entry` directly via props from DoseCard
 * — but introducing it here keeps the 7c-2 surface minimal.
 *
 * AMB-7c-1.J / Changelog §11.
 *
 * @param {import('./reducer.js').AppState} state
 * @param {string} entryKey
 * @returns {import('../domain/types.js').PlanEntry | null}
 */
export function selectEntryByKey(state, entryKey) {
  if (!state.plan || !entryKey) return null;
  return state.plan.find(e => e.key === entryKey) ?? null;
}

/**
 * Return the plan entry pointed to by `state.prompt.entryKey`, or null
 * when no prompt is pending or the pointed entry is not in the plan.
 *
 * Composition of AMB-7c-2.H:
 *   - `state.prompt?.entryKey` gates the lookup (null/undefined/'' → null)
 *   - `selectEntryByKey` resolves the entry; its own miss-returns-null
 *     behaviour provides robustness against stale entryKey pointers
 *     (entry removed from plan between domain emission and UI consumption).
 *
 * Consumed by OggiView's auto-prompt useEffect (7c-2) to hydrate
 * `recuperoModal.entry` when a 'gap_recovery' prompt is raised by the
 * domain. Returning null is a safe no-op: the caller simply does not
 * open the modal.
 *
 * Not specific to kind='gap_recovery' — future prompt kinds can reuse
 * this selector for entry hydration. The kind discriminant lives in the
 * consumer's guard, not here.
 *
 * AMB-7c-2.H / Changelog §11.
 *
 * @param {import('./reducer.js').AppState} state
 * @returns {import('../domain/types.js').PlanEntry | null}
 */
export function selectPromptEntry(state) {
  const entryKey = state.prompt?.entryKey;
  if (!entryKey) return null;
  return selectEntryByKey(state, entryKey);
}

/**
 * Return the full list of profili (ordered by id as returned by repo).
 *
 * AMB-8b.K / Sessione 8b / Changelog §11.
 *
 * @param {import('./reducer.js').AppState} state
 * @returns {import('../domain/types.js').Profilo[]}
 */
export function selectProfili(state) {
  return state.profili;
}

/**
 * Return the currently active profilo, or null if none is set.
 *
 * AMB-8b.K / Sessione 8b / Changelog §11.
 *
 * @param {import('./reducer.js').AppState} state
 * @returns {import('../domain/types.js').Profilo | null}
 */
export function selectProfiloAttivo(state) {
  return state.profiloAttivo;
}

/**
 * Lookup a profilo by id. Returns null if not found (never undefined).
 *
 * AMB-8b.K / Sessione 8b / Changelog §11.
 *
 * @param {import('./reducer.js').AppState} state
 * @param {number} id
 * @returns {import('../domain/types.js').Profilo | null}
 */
export function selectProfiloById(state, id) {
  return state.profili.find((p) => p.id === id) ?? null;
}
/**
 * §6.171 (CP3 v3.0.0 Step 1) — Preview giorno successivo (Q-UX.4).
 *
 * Returns the first day in `state.plan` strictly later than `today`
 * with at least one entry, grouped by momento via the existing
 * `groupEntriesByDayAndMomento` helper. Used by OggiView to render
 * the "PROSSIMA TERAPIA" preview when oggi is empty but at least
 * one farmaco is active.
 *
 * Trigger logic (par.6.171): plan-based instead of explicit
 * `data_inizio_terapia > today` (allocated to CP5). The two are
 * functionally equivalent for the first-day case (the only
 * scenario Q-UX.4 was designed for).
 *
 * @param {object} state    AppState root.
 * @param {string} today    'YYYY-MM-DD' date string for "today".
 * @returns {{dateStr:string, dateLabel:string, groups:Array}|null}
 */
export function selectProssimoGiornoConDosi(state, today) {
  const farmaciAttivi = (state.farmaci ?? []).filter((f) => f.attivo);
  if (farmaciAttivi.length === 0) return null;

  const futureEntries = (state.plan ?? []).filter((e) => e.dateStr > today);
  if (futureEntries.length === 0) return null;

  const grouped = groupEntriesByDayAndMomento(futureEntries);
  if (grouped.length === 0) return null;

  // Defensive sort: ensure the earliest day comes first.
  grouped.sort((a, b) => a.dateStr.localeCompare(b.dateStr));
  const firstDay = grouped[0];

  return {
    dateStr: firstDay.dateStr,
    dateLabel: formatDateLabel(firstDay.dateStr, today),
    groups: firstDay.groups,
  };
}

// ============================================================
// CP5 v3.0.0 Step 1 (§6.176 + §6.179) — Toast + data_inizio_terapia.
// ============================================================

/**
 * §6.176 — Read the current ephemeral toast, or null if none is shown.
 *
 * Consumed by `<Toast />` in App.jsx to gate render + auto-dismiss
 * useEffect. Re-renders triggered by `state.toast.key` changing
 * (Date.now() at SHOW_TOAST dispatch) re-arm the 4-second timer
 * even when the message text is identical — see reducer §6.176.
 *
 * @param {import('./reducer.js').AppState} state
 * @returns {{key: number, message: string} | null}
 */
export function selectToast(state) {
  return state.toast ?? null;
}

/**
 * §6.179 — Earliest `data_inizio` among active farmaci, or null.
 *
 * Q-S5=2 ratification: `data_inizio_terapia` is computed dynamically
 * from `min(farmaci_attivi.data_inizio)` rather than being persisted
 * as a profilo field. The actual plan-window filter lives in
 * `planBuilder.isFarmacoActiveOn` (already active since Step 4a),
 * which guards each (farmaco × day) cell with
 * `farmaco.data_inizio > dateStr → skip`. This selector is purely
 * additive: UI/debug consumers can read the global "therapy start"
 * label, while the plan computation does not need it.
 *
 * Returns null when no active farmaci have a `data_inizio` (defensive
 * guard for migration users with NULL pre-CP2 records). Strings are
 * compared lexicographically — safe for ISO 'YYYY-MM-DD' format.
 *
 * @param {import('./reducer.js').AppState} state
 * @returns {string | null} 'YYYY-MM-DD' or null.
 */
export function selectDataInizioTerapia(state) {
  const dates = (state.farmaci ?? [])
    .filter((f) => f.attivo && typeof f.data_inizio === 'string' && f.data_inizio)
    .map((f) => f.data_inizio);
  if (dates.length === 0) return null;
  // Lexicographic min — valid for ISO 'YYYY-MM-DD'.
  let minDate = dates[0];
  for (let i = 1; i < dates.length; i++) {
    if (dates[i] < minDate) minDate = dates[i];
  }
  return minDate;
}

// ============================================================
// CP10 v3.0.0 Step 2 (§6.188 + sub-AMB 13.d §22.43)
// — selectProssimaDoseFuoriPlan.
// ============================================================

/**
 * §6.188 — Q-UX.13 generalized selector. Returns the next future
 * occurrence "out of plan window" for any active farmaco, covering:
 *   - Standard `intervallo_ore <= 24h` with `data_inizio > today`
 *     (terapia rinviata)
 *   - Extended `intervallo_ore > 24h` with any data_inizio
 *     (off-day oggi: stride aritmetico cade fuori plan window)
 *
 * Generalizes the original §22.42 EXT.3'.a `selectProssimaDoseExtendedFuoriPlan`
 * to cover the misto case (sub-AMB 13.d §22.43): >=1 standard
 * `<=24h` con data_inizio > today + >=1 extended off-day oggi.
 *
 * Algorithm: per ogni farmaco attivo, compute next occurrence via
 * appropriate branch; sort cronologico (dateStr, oraPrevista,
 * farmaco.id); return primo. Edge cases:
 *   - 0 farmaci attivi -> null
 *   - state.profiloAttivo === null -> null (no oraPrevista computabile)
 *   - data_fine < today -> escluso
 *   - data_inizio === today -> escluso (already covered by plan if active today)
 *
 * Output shape:
 *   { dateStr: 'YYYY-MM-DD', oraPrevista: 'HH:MM', farmaco, orario }
 *
 * Consumer: OggiView Q-UX.13 empty state branch when
 * `groupedDays.length === 0 && selectProssimoGiornoConDosi() === null`.
 *
 * @param {object} state AppState root.
 * @param {string} today 'YYYY-MM-DD'.
 * @returns {{dateStr: string, oraPrevista: string, farmaco: object, orario: object} | null}
 */
export function selectProssimaDoseFuoriPlan(state, today) {
  const farmaciAttivi = (state.farmaci ?? []).filter((f) => f.attivo);
  if (farmaciAttivi.length === 0) return null;

  const profilo = state.profiloAttivo;
  if (!profilo) return null;

  const orariAll = state.orari ?? [];
  const candidates = [];

  for (const farmaco of farmaciAttivi) {
    if (farmaco.data_fine && farmaco.data_fine < today) continue;
    const orariFarmaco = orariAll.filter((o) => o.farmaco_id === farmaco.id);
    if (orariFarmaco.length === 0) continue;

    const occ = isExtendedInterval(farmaco)
      ? nextExtendedOccurrence(farmaco, orariFarmaco, profilo, today)
      : nextStandardOccurrence(farmaco, orariFarmaco, profilo, today);
    if (occ) {
      candidates.push({ ...occ, farmaco });
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (a.dateStr !== b.dateStr) return a.dateStr.localeCompare(b.dateStr);
    if (a.oraPrevista !== b.oraPrevista) return a.oraPrevista.localeCompare(b.oraPrevista);
    return a.farmaco.id - b.farmaco.id;
  });

  return candidates[0];
}

/**
 * Standard branch (intervallo_ore <= 24 OR fisso): occurrence solo se
 * data_inizio strettamente futura. Primo orario cronologicamente.
 */
function nextStandardOccurrence(farmaco, orariFarmaco, profilo, today) {
  if (!farmaco.data_inizio) return null;
  if (farmaco.data_inizio <= today) return null; // === today: già nel plan
  // Label ON data_inizio (decisione 1, DST). P3 containment: an orario the
  // profile cannot resolve is left out of this PREVIEW -- the dose itself
  // stays visible in the plan on its day, with its flag.
  const orariConOra = [];
  for (const o of orariFarmaco) {
    try {
      orariConOra.push({
        orario: o,
        oraPrevista: computeOraPrevistaOnDay(o, profilo, farmaco.data_inizio),
      });
    } catch (err) {
      if (!isOrarioNonRisolvibile(err)) throw err;
    }
  }
  if (orariConOra.length === 0) return null;
  orariConOra.sort((a, b) => a.oraPrevista.localeCompare(b.oraPrevista));
  return {
    dateStr: farmaco.data_inizio,
    oraPrevista: orariConOra[0].oraPrevista,
    orario: orariConOra[0].orario,
  };
}

/**
 * Extended branch (intervallo_ore > 24): riusa
 * computeExtendedOccurrencesInWindow su window grande (365 giorni)
 * partendo da today, ritorna il primo strettamente > today.
 * Filtra eventuale occorrenza == today (gia' coperta dal plan se attiva).
 */
function nextExtendedOccurrence(farmaco, orariFarmaco, profilo, today) {
  const occ = computeExtendedOccurrencesInWindow(
    farmaco,
    orariFarmaco,
    profilo,
    today,
    365,
  );
  // A farmaco whose orario cannot be resolved (P3) yields occurrences with
  // no time: they are not previewed here, they stay visible in the plan.
  const future = occ.filter((o) => o.dateStr > today && o.oraPrevista !== null);
  if (future.length === 0) return null;
  return future[0];
}


// ============================================================
// Sessione 11 CP1 v3.0.1-rc.1 (§6.206 + §6.207)
// - selectAnchorEntry: priority-based scroll anchor for vista Oggi
//   (AMB-10.A÷E + 10.L: classification via getCardState runtime).
// - selectFarmaciConDataInizioFutura: grouped list of inactive-today
//   farmaci with future data_inizio for empty-state hint (AMB-10.F÷I).
// ============================================================

/**
 * §6.206 — Scroll-to-now anchor selector for vista Oggi.
 *
 * Returns the plan entry that should serve as the scroll anchor when
 * OggiView mounts / transitions to 'ready' / rolls over midnight
 * (AMB-10.B). Priority composite (AMB-10.A + 10.L: classification via
 * getCardState runtime, NOT entry.stato raw):
 *
 *   P1 — getCardState === 'in_ritardo' → max effHHMM (latest late)
 *   P2 — getCardState ∈ {'prossima', 'in_attesa'} → min effHHMM (soonest)
 *   P3 — none of the above → null (consumer scrolls to top, AMB-10.C)
 *
 * Pre-filter: entries are restricted to the current-day bucket via
 * effectiveDateStr(entry) === resolvedNow.dateStr. This honours the
 * visual bucketing of groupEntriesByDayAndMomento (11-B AMB-11.B.1):
 * cross-midnight recalc cards live in tomorrow's bucket and must NOT
 * anchor today's scroll.
 *
 * getCardState's own early returns for 'presa' / 'saltata' / 'sospesa'
 * naturally exclude closed entries from both P1 and P2.
 *
 * @param {import('./reducer.js').AppState} state
 * @param {Date} [now]
 * @returns {import('../domain/types.js').PlanEntry | null}
 */
export function selectAnchorEntry(state, now = new Date()) {
  const resolvedNow = resolveNow(state, now);
  const candidates = (state.plan ?? []).filter(
    (e) => effectiveDateStr(e) === resolvedNow.dateStr,
  );
  if (candidates.length === 0) return null;

  // A dose without a time (P3) is 'in_attesa' by getCardState and sorts
  // LAST among the pending: it is never the anchor while a placed dose is.
  // S2b: the classification of the cards, so a dose past T + n -- shown in
  // "Da registrare" at the top -- is never the anchor.
  const annotated = classifica(state, resolvedNow, candidates).map(({ entry, stato }) => ({
    entry,
    cardState: stato,
    effMinutes:
      effHHMM(entry) == null
        ? Number.POSITIVE_INFINITY
        : hhmmToMinutes(effHHMM(entry)),
  }));

  // P1: in_ritardo → max effMinutes (most recent late, AMB-10.A)
  const inRitardo = annotated.filter((x) => x.cardState === 'in_ritardo');
  if (inRitardo.length > 0) {
    inRitardo.sort((a, b) => b.effMinutes - a.effMinutes);
    return inRitardo[0].entry;
  }

  // P2: prossima or in_attesa (pending future) → min effMinutes (soonest)
  const pendingFuture = annotated.filter(
    (x) => x.cardState === 'prossima' || x.cardState === 'in_attesa',
  );
  if (pendingFuture.length > 0) {
    pendingFuture.sort((a, b) => a.effMinutes - b.effMinutes);
    return pendingFuture[0].entry;
  }

  // P3: all closed (presa/saltata/sospesa) → null (AMB-10.C scroll-to-top)
  return null;
}

/**
 * §6.207 — Future therapy hint for empty-state Oggi.
 *
 * Returns active farmaci whose data_inizio is strictly in the future,
 * grouped by data_inizio (ASC), with each group's farmaci sorted by
 * nome (it-IT locale). Output shape:
 *
 *   [{ data_inizio: 'YYYY-MM-DD', farmaci: Farmaco[] }]
 *
 * Filter rules (parity with §6.188 selectProssimaDoseFuoriPlan):
 *   - f.attivo === true
 *   - typeof f.data_inizio === 'string' && f.data_inizio > today
 *     (strict greater: data_inizio === today is already covered by plan)
 *   - !f.data_fine || f.data_fine >= today
 *
 * Empty input or no matching farmaci → returns [] (consumer falls
 * back to the generic empty state, AMB-10.G).
 *
 * Distinct from selectProssimaDoseFuoriPlan (§6.188): that one is a
 * single-occurrence selector (any branch incl. extended); this one is
 * a grouped list (standard branch only) for visual cumulative hint.
 *
 * Consumer: OggiView NoDosesEmptyState sub-branch (CP3 §6.207).
 *
 * @param {import('./reducer.js').AppState} state
 * @param {string} today 'YYYY-MM-DD'
 * @returns {Array<{ data_inizio: string, farmaci: object[] }>}
 */
export function selectFarmaciConDataInizioFutura(state, today) {
  const farmaciFuturi = (state.farmaci ?? []).filter(
    (f) =>
      f.attivo &&
      typeof f.data_inizio === 'string' &&
      f.data_inizio > today &&
      (!f.data_fine || f.data_fine >= today),
  );
  if (farmaciFuturi.length === 0) return [];

  const byDate = new Map();
  for (const f of farmaciFuturi) {
    if (!byDate.has(f.data_inizio)) byDate.set(f.data_inizio, []);
    byDate.get(f.data_inizio).push(f);
  }

  const sortedKeys = [...byDate.keys()].sort();
  return sortedKeys.map((data_inizio) => ({
    data_inizio,
    farmaci: byDate
      .get(data_inizio)
      .slice()
      .sort((a, b) => a.nome.localeCompare(b.nome, 'it')),
  }));
}


/**
 * Filter and sort log_assunzioni entries for the Log view.
 *
 * Deviation s.6.215.A: input is a local logs array (not `state`), since
 * LogView fetches via repository.getLogByRange() onMount to support
 * multi-day ranges outside state.plan window (Spec §3.8 by-design).
 *
 * @param {Array} logsArray - log_assunzioni rows from repository
 * @param {Object} filters
 * @param {string} [filters.from] - YYYY-MM-DD inclusive (null = no lower bound)
 * @param {string} [filters.to]   - YYYY-MM-DD inclusive (null = no upper bound)
 * @param {number} [filters.farmacoId] - filter to single farmaco (null = all)
 * @returns {Array} filtered + sorted DESC by (data, ora_effettiva ?? ora_prevista, dose_numero)
 */
export function selectLogEntriesFiltered(logsArray, filters = {}) {
  if (!Array.isArray(logsArray) || logsArray.length === 0) return [];
  const { from, to, farmacoId } = filters;
  const filtered = logsArray.filter((entry) => {
    if (from != null && entry.data < from) return false;
    if (to != null && entry.data > to) return false;
    if (farmacoId != null && entry.farmaco_id !== farmacoId) return false;
    return true;
  });
  return filtered.sort((a, b) => {
    if (a.data !== b.data) return a.data < b.data ? 1 : -1;
    const ka = a.ora_effettiva ?? a.ora_prevista ?? "";
    const kb = b.ora_effettiva ?? b.ora_prevista ?? "";
    if (ka !== kb) return ka < kb ? 1 : -1;
    return (b.dose_numero ?? 0) - (a.dose_numero ?? 0);
  });
}

/**
 * The state of the reminder channel ad app chiusa for the views (client of
 * branch A, step 4; domain/statoCanale.js). null when the channel is not in
 * play: app not ready, toggle off, local mode (where no record is ever
 * written), or nothing known yet.
 * @param {import('./reducer.js').AppState} state
 * @param {{mono: number, ms: number}} adesso the phone's two clocks, now
 */
export function selectValutazioneCanale(state, adesso) {
  if (state?.status !== 'ready') return null;
  if (state.impostazioni?.notifiche_attive !== 1) return null;
  const canale = state.canale;
  if (canale == null) return null;
  return valutaCanale({
    lettura: canale.stato ?? null,
    letturaFallita: canale.statoErrore != null,
    adesso,
    pubblicazione: canale.pubblicazione ?? null,
  });
}
