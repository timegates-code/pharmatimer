// ============================================================
// Pure UI-state helpers for vista Oggi.
//
// - `getCardState(entry, now)` – one of 6 visual states, derived from entry.stato
//   and the diff between `now` and the effective scheduled time
//   (ora_ricalcolata fallback ora_prevista). See Changelog §5.3 + §6.9.
//   §6.116b (9-A): extracts HH:MM from ora_ricalcolata ISO via local
//   `effHHMM` before feeding `timeToMinutes`.
// - `isCrossMidnightRecalc(entry)` – flags an entry whose ora_ricalcolata
//   ISO date is past entry.dateStr. Replaces the pre-9-A HH:MM heuristic
//   (60-min backwards delta) with a precise ISO date comparison. The Card
//   surfaces the "⚠ orario: domani" badge when this returns true.
//   §6.116/§6.118 (9-A): see DoseCard header for the full design path.
// - `formatDelta/formatDuration/formatGapLabel/formatDateLabel` – ports 1:1
//   from v5 mockup lines 34-68.
// - `groupEntriesByDayAndMomento(entries)` – hybrid grouping helper for
//   Spec §5.4 and mockup gap layout (Sessione 7b-1, AMB-7b.G / §6.29).
//   §6.116b (9-A): time-sort and `primaOra` use `effHHMM` for ISO normalisation.
//
// AMB-7a.E: getCardState never calls `new Date()`; `now` is supplied by the
// caller, whose shape matches `resolveNow` in utils/now.js ({dateStr, minutes}).
// AMB-7a.F: format helpers must not change behaviour — only the file moves.
//
// 9-A note (§6.18 closure, ISO domain layer): `ora_ricalcolata` is now an
// ISO datetime 'YYYY-MM-DDTHH:MM' (stored by recalc.js post-CP3, propagated
// opaque by planBuilder per §6.23 esteso). Local helper `effHHMM` extracts
// the HH:MM portion for any consumer that needs minutes-of-day arithmetic.
// ============================================================

import { timeToMinutes, parseIsoDateTime, addDays } from './time.js';
import { TOLLERANZA_MIN } from '../domain/constants.js';
import { soloDaRegistrare } from '../domain/daRegistrare.js';
import { bloccaCard, offreRegistraConOra } from '../domain/esitoRegistrazione.js';

/**
 * Return the entry's effective time as 'HH:MM'. Reads ora_ricalcolata when
 * set (ISO 'YYYY-MM-DDTHH:MM' post-9-A) and falls back to ora_prevista
 * (always 'HH:MM'). Exported for Sessione 11 §6.206 selectAnchorEntry
 * (formerly internal helper §6.116b).
 *
 * Null for a dose without a time (P3 containment, orario_non_risolvibile):
 * every consumer below treats null as "unplaced", never as a time.
 *
 * @param {import('../domain/types.js').PlanEntry} entry
 * @returns {string|null}  'HH:MM', or null
 */
export function effHHMM(entry) {
  if (entry.ora_ricalcolata) {
    return parseIsoDateTime(entry.ora_ricalcolata).hhmm;
  }
  return entry.ora_prevista ?? null;
}

/**
 * Resolve the entry's effective scheduling date. Reads the ISO date
 * prefix of `ora_ricalcolata` when present (which may differ from
 * `entry.dateStr` after a cross-midnight recalc — see §6.119 / 11-B
 * AMB-11.B.1), otherwise falls back to `entry.dateStr`.
 *
 * Symmetric to `effHHMM`: both helpers cover the "post-recalc" reading
 * of an entry's effective scheduling time, this one for the date.
 *
 * @param {import('../domain/types.js').PlanEntry} entry
 * @returns {string} 'YYYY-MM-DD'
 */
export function effectiveDateStr(entry) {
  if (entry.ora_ricalcolata) {
    return parseIsoDateTime(entry.ora_ricalcolata).dateStr;
  }
  return entry.dateStr;
}

/**
 * Resolve the visual card state for an entry given the current "now".
 *
 * Rules (applied top-down, first match wins):
 *   1. entry.stato === 'presa'    → 'presa'
 *   2. entry.stato === 'saltata'  → 'saltata'
 *   3. entry.stato === 'sospesa'  → 'sospesa'
 *   4. entry.dateStr !== now.dateStr → 'in_attesa'
 *      (other-day entries never become 'in_ritardo'; reviewing history ≠ acting)
 *   5. Otherwise compute diff = doseMin - now.minutes where
 *      doseMin = timeToMinutes(effHHMM(entry)):
 *        diff < -TOLLERANZA_MIN       → 'in_ritardo'
 *        diff >  30                   → 'in_attesa'
 *        otherwise (within tolerance or ≤30 min ahead) → 'prossima'
 *
 * @param {import('../domain/types.js').PlanEntry} entry
 * @param {{dateStr: string, minutes: number}} now
 * @returns {'presa'|'prossima'|'in_attesa'|'in_ritardo'|'saltata'|'sospesa'}
 */
export function getCardState(entry, now) {
  if (entry.stato === 'presa') return 'presa';
  if (entry.stato === 'saltata') return 'saltata';
  if (entry.stato === 'sospesa') return 'sospesa';
  // 11-B CP3 fix (AMB-11.B.1 propagation): use effectiveDateStr to keep
  // card-state consistent with the visual bucket (post-CP1 grouping
  // change). Without this, a cross-midnight recalc card lands in
  // tomorrow's bucket but is rendered as 'in_ritardo' because
  // effHHMM(entry) is compared against today's now.minutes.
  if (effectiveDateStr(entry) !== now.dateStr) return 'in_attesa';

  // A dose without a time (P3) is neither next nor late: neutral state,
  // never a beep and never a red badge on a time nobody can place.
  const hhmm = effHHMM(entry);
  if (hhmm == null) return 'in_attesa';

  const doseMin = timeToMinutes(hhmm);
  const diff = doseMin - now.minutes;
  if (diff < -TOLLERANZA_MIN) return 'in_ritardo';
  if (diff > 30) return 'in_attesa';
  return 'prossima';
}

/**
 * S2b -- the one classification of a card, used by the cards, the counters
 * and the scroll anchor of Oggi. Top-down, first match wins:
 *   1. presa / saltata / sospesa: as they are;
 *   2. an outcome "in corso" or "da verificare": 'bloccata', no choice, even
 *      past T + n (S2a), at its hour;
 *   3. an outcome "non registrata" or "rifiutata" of a presa: inside T + n
 *      'bloccata' with "Registra con l'ora" (decision 13); past T + n
 *      'da_registrare', with the three choices (decision 17);
 *   4. past T + n: 'da_registrare' (condition 5); at once for a dose taken away
 *      from the schedule after its hour (`tolta`, 1f of 2026-12-31);
 *   5. another dose of the same farmaco is declared taken, and this one can
 *      only be registered: 'da_registrare' too, before T + n (decision 3 of
 *      2026-12-30, `perUnaPresa` from domain/postoDellaDose.js);
 *   6. the Mini does not answer: 'copia', neutral (decision 19);
 *   7. otherwise the time states of getCardState.
 * `adessoMs` is the instant of `now` in epoch ms: n is counted in real
 * minutes (domain/daRegistrare.js).
 * SENTINEL_S2B_STATO_CARD
 *
 * @param {import('../domain/types.js').PlanEntry} entry
 * @param {{now: {dateStr: string, minutes: number}, adessoMs: number,
 *          esito?: object|null, copia?: boolean, perUnaPresa?: boolean}} ctx
 * @returns {'presa'|'saltata'|'sospesa'|'bloccata'|'da_registrare'|'copia'|'prossima'|'in_attesa'|'in_ritardo'}
 */
export function statoCard(entry, { now, adessoMs, esito = null, copia = false, perUnaPresa = false }) {
  if (entry.stato === 'presa') return 'presa';
  if (entry.stato === 'saltata') return 'saltata';
  if (entry.stato === 'sospesa') return 'sospesa';
  if (bloccaCard(esito)) {
    return offreRegistraConOra(esito) && soloDaRegistrare(entry, adessoMs) ? 'da_registrare' : 'bloccata';
  }
  if (soloDaRegistrare(entry, adessoMs)) return 'da_registrare';
  if (perUnaPresa === true) return 'da_registrare';
  if (copia === true) return 'copia';
  return getCardState(entry, now);
}

/**
 * How a day is called on the phone, relative to `oggiStr`: 'ieri', 'oggi',
 * 'domani', or 'altro' for any other. The phrases are in utils/testi.js.
 * @param {string} dateStr 'YYYY-MM-DD'
 * @param {string} oggiStr 'YYYY-MM-DD'
 * @returns {'ieri'|'oggi'|'domani'|'altro'}
 */
export function tipoGiorno(dateStr, oggiStr) {
  if (dateStr === oggiStr) return 'oggi';
  if (dateStr === addDays(oggiStr, -1)) return 'ieri';
  if (dateStr === addDays(oggiStr, 1)) return 'domani';
  return 'altro';
}

/**
 * Detect whether an entry has a recalculation that crosses midnight: i.e.
 * `ora_ricalcolata` (ISO 'YYYY-MM-DDTHH:MM') has a date portion strictly
 * greater than `entry.dateStr`. Lex compare on 'YYYY-MM-DD' is chronological.
 *
 * 9-A history (§6.116 + §6.118):
 *   - Pre-9-A: HH:MM heuristic detector (`< ora_prevista − 60min` wraparound).
 *   - CP4 §6.116 first iteration: replaced by `isEntryFutureDate(entry,
 *     todayDateStr)` — wrong semantics, missed the §6.18 case where
 *     entry.dateStr stays "today" but ora_ricalcolata points to tomorrow.
 *     Discovered in CP browser punto 2.
 *   - CP4 §6.118 fix: ISO-aware compare on the recalc's own date prefix vs
 *     the entry's planning date. Catches §6.18 exactly; no external
 *     "today" arg needed.
 *
 * Defensive: returns false when entry is missing or has no ora_ricalcolata.
 *
 * @param {import('../domain/types.js').PlanEntry} entry
 * @returns {boolean}
 */
export function isCrossMidnightRecalc(entry) {
  if (!entry?.ora_ricalcolata) return false;
  return parseIsoDateTime(entry.ora_ricalcolata).dateStr > entry.dateStr;
}

// ============================================================
// Format helpers (ports from v5 mockup lines 34-68)
// ============================================================

/**
 * Formatted delta for display: "in orario" when 0, otherwise "+Xh YYmin" /
 * "-X min" etc. Rule: abs < 60 → minutes only; otherwise hours + optional minutes.
 * @param {number} min
 * @returns {string}
 */
export function formatDelta(min) {
  if (min === 0) return 'in orario';
  const sign = min > 0 ? '+' : '-';
  const abs = Math.abs(min);
  if (abs < 60) return `${sign}${abs} min`;
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m === 0 ? `${sign}${h}h` : `${sign}${h}h ${String(m).padStart(2, '0')}min`;
}

/**
 * Unsigned duration for display. Same rules as formatDelta without the sign.
 * @param {number} min
 * @returns {string}
 */
export function formatDuration(min) {
  const abs = Math.abs(min);
  if (abs < 60) return `${abs} min`;
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, '0')}min`;
}

/**
 * Human-readable gap label: null when 0, otherwise "ritardo X" or "anticipo X".
 * @param {number} min
 * @returns {string|null}
 */
export function formatGapLabel(min) {
  if (min === 0) return null;
  if (min > 0) return `ritardo ${formatDuration(min)}`;
  return `anticipo ${formatDuration(min)}`;
}

/**
 * Localised date label relative to a reference date.
 *   same day → "Oggi · <weekday> <day month>"
 *   next day → "Domani · <weekday> <day month>"
 *   other    → "<weekday> <day month>"
 *
 * Uses toLocaleDateString('it-IT') so weekday/month are Italian; the weekday
 * is NOT capitalised (matches the v5 mockup output).
 *
 * @param {string} dateStr     'YYYY-MM-DD'
 * @param {string} refDateStr  'YYYY-MM-DD'
 * @returns {string}
 */
export function formatDateLabel(dateStr, refDateStr) {
  // Noon avoids TZ-driven day shifts on toISOString/locale parsing.
  const d = new Date(dateStr + 'T12:00:00');
  const r = new Date(refDateStr + 'T12:00:00');
  const diff = Math.round((d - r) / 86400000);
  const wk = d.toLocaleDateString('it-IT', { weekday: 'long' });
  const dm = d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
  if (diff === 0) return `Oggi · ${wk} ${dm}`;
  if (diff === 1) return `Domani · ${wk} ${dm}`;
  return `${wk} ${dm}`;
}

/**
 * Prepositional variant of `formatDateLabel` for "available from" copy
 * (par.198-bis P10): 'da oggi' / 'da domani' / 'da <weekday> <day month>'.
 * Weekday is NOT capitalised (same convention as formatDateLabel).
 *
 * @param {string} dateStr     'YYYY-MM-DD'
 * @param {string} refDateStr  'YYYY-MM-DD'
 * @returns {string}
 */
export function formatDateLabelFrom(dateStr, refDateStr) {
  // Noon avoids TZ-driven day shifts on toISOString/locale parsing.
  const d = new Date(dateStr + 'T12:00:00');
  const r = new Date(refDateStr + 'T12:00:00');
  const diff = Math.round((d - r) / 86400000);
  if (diff === 0) return 'da oggi';
  if (diff === 1) return 'da domani';
  const wk = d.toLocaleDateString('it-IT', { weekday: 'long' });
  const dm = d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
  return `da ${wk} ${dm}`;
}

/**
 * The day written out with its article, 'il 30 dicembre', "l'8 gennaio", or with
 * `del`, 'del 30 dicembre', "dell'8 gennaio"; with the year when it is not the one of
 * `oggiStr`.
 */
export function giornoEsteso(dateStr, oggiStr, { del = false } = {}) {
  const giorno = new Date(dateStr + 'T12:00:00').toLocaleDateString('it-IT', {
    day: 'numeric', month: 'long', ...(dateStr.slice(0, 4) === oggiStr.slice(0, 4) ? {} : { year: 'numeric' }),
  });
  const [il, delIl] = ['08', '11'].includes(dateStr.slice(8)) ? ["l'", "dell'"] : ['il ', 'del '];
  return `${del ? delIl : il}${giorno}`;
}

/** 'di oggi', 'di ieri', 'di domani', or 'del 30 dicembre'. */
export function delGiorno(dateStr, oggiStr) {
  const tipo = tipoGiorno(dateStr, oggiStr);
  return tipo === 'altro' ? giornoEsteso(dateStr, oggiStr, { del: true }) : `di ${tipo}`;
}

/** 'oggi', 'ieri', 'domani', or 'il 30 dicembre'. */
export function ilGiorno(dateStr, oggiStr) {
  const tipo = tipoGiorno(dateStr, oggiStr);
  return tipo === 'altro' ? giornoEsteso(dateStr, oggiStr) : tipo;
}

/** A dose by its day and its hour, 'ieri alle 20:00' and 'di ieri alle 20:00'; an hour that does not read is left out. */
export function quandoDose({ giorno, ora }, oggiStr) {
  const alle = ora ? ` alle ${ora}` : '';
  return { il: `${ilGiorno(giorno, oggiStr)}${alle}`, del: `${delGiorno(giorno, oggiStr)}${alle}` };
}

/** The facts of why "Salva" is off (domain/schedaFarmaco.js) with the day written out. */
export function fattiMotivoSalva(motivo, oggiStr) {
  return motivo.giorno
    ? { ...motivo, il: giornoEsteso(motivo.giorno, oggiStr), del: giornoEsteso(motivo.giorno, oggiStr, { del: true }) }
    : motivo;
}

/** The facts of a date that will not be in Oggi (state/selectors.js selectDateMancanti). */
export function fattiDataMancante(d, oggiStr) {
  return {
    ...d,
    delGiorno: delGiorno(d.giorno, oggiStr),
    altra: d.altra && { ...d.altra, delGiorno: delGiorno(d.altra.giorno, oggiStr), stessoGiorno: d.altra.giorno === d.giorno },
  };
}

/**
 * The facts of a line of the sheet after a change of hours (utils/testi.js
 * testoRigaCambio), with the days as a person calls them.
 * @param {import('../domain/cambioOrario.js').RigaDelCambio} r
 * @param {string} oggiStr 'YYYY-MM-DD'
 */
export function fattiRigaCambio(r, oggiStr) {
  const { dose, nuova } = r;
  return {
    tipo: r.tipo,
    ora: dose?.ora ?? null,
    oggi: dose?.giorno === oggiStr,
    giorno: ilGiorno((dose ?? nuova).giorno, oggiStr),
    // To come, and its new hour is not of a day before it: "Domani resta ..." says it all.
    davanti: Boolean(dose && nuova) && dose.giorno > oggiStr && nuova.giorno >= dose.giorno,
    delGiorno: dose ? delGiorno(dose.giorno, oggiStr) : null,
    stato: r.stato ?? null,
    presaAlle: r.presaAlle ?? null,
    nuovaOra: nuova?.ora ?? null,
    nuovoGiorno: dose && nuova && nuova.giorno !== dose.giorno ? ilGiorno(nuova.giorno, oggiStr) : null,
    manca: r.manca,
    perche: r.perche ?? null,
    vicinaOra: r.vicina ?? null,
    dal: r.dal ? formatDateLabelFrom(r.dal, oggiStr) : null,
  };
}

// ============================================================
// Hybrid grouping for vista Oggi (Sessione 7b-1, AMB-7b.G / §6.29)
// ============================================================

/**
 * Partition plan entries into a per-day layout suited for the Oggi view.
 *
 * Shape:
 *   [{dateStr, groups: [{descrizioneMomento, primaOra, entries: PlanEntry[]}]}]
 *
 * Ordering:
 *   - Days are sorted by dateStr ASC.
 *   - Within a day, entries are sorted by effective time ASC, where effective
 *     time = `effHHMM(entry)` (= ora_ricalcolata HH:MM portion when set,
 *     ora_prevista otherwise). This matches the sort used by Card rendering
 *     and by `selectCountersForDay` for prossimoIn.
 *
 * Grouping rule (§6.29):
 *   A new group opens whenever `orario.descrizione_momento` differs from the
 *   previous entry in the day. This yields one group per momento per day even
 *   when multiple distinct times share the same momento (e.g. 08:00 and 08:30
 *   both "colazione" belong together). Within a group, individual time gaps
 *   drive the visual spacing decision in the UI layer, not the grouping.
 *
 * `descrizioneMomento` is read from `entry.orario?.descrizione_momento` and
 * normalised to `null` when absent. Consecutive nulls collapse into a single
 * group, mirroring any other shared value.
 *
 * `primaOra` is the effective time of the group's first entry as 'HH:MM'
 * (extracted from ora_ricalcolata ISO when set — §6.116b), or null when that
 * entry has no time (P3). Consumers use it directly in the
 * "ORE HH:MM — DESCRIZIONE_MOMENTO" header.
 *
 * The helper is pure: it returns a fresh structure and never mutates `entries`.
 *
 * @param {import('../domain/types.js').PlanEntry[]} entries
 * @returns {Array<{
 *   dateStr: string,
 *   groups: Array<{
 *     descrizioneMomento: string | null,
 *     primaOra: string | null,
 *     entries: import('../domain/types.js').PlanEntry[]
 *   }>
 * }>}
 */
export function groupEntriesByDayAndMomento(entries) {
  if (!entries || entries.length === 0) return [];

  // 1. Partition by effective dateStr (11-B AMB-11.B.1: cross-midnight
  //    recalc promotes the entry into the bucket of ora_ricalcolata's
  //    date prefix; falls back to entry.dateStr when no recalc). The
  //    output `dateStr` is therefore the effective bucket key, while
  //    each entry preserves its original `entry.dateStr` (no mutation,
  //    React keys remain stable, planBuilder invariant unchanged).
  //    Preserve insertion order inside each bucket; the subsequent
  //    sort reorders by effective time anyway.
  const byDate = new Map();
  for (const e of entries) {
    const k = effectiveDateStr(e);
    if (!byDate.has(k)) byDate.set(k, []);
    byDate.get(k).push(e);
  }

  // 2. Build the day-level output: sort the day's entries, then split on
  //    descrizione_momento transitions.
  const days = [];
  const sortedDateKeys = [...byDate.keys()].sort();
  // Sentinel distinct from any possible momento value (string | null).
  const NO_PREV = Symbol('no-prev');

  for (const dateStr of sortedDateKeys) {
    // A dose without a time (P3) sorts LAST within its day.
    const sortMinutes = (e) => {
      const h = effHHMM(e);
      return h == null ? Number.POSITIVE_INFINITY : timeToMinutes(h);
    };
    const sorted = byDate.get(dateStr).slice().sort((a, b) => {
      return sortMinutes(a) - sortMinutes(b);
    });

    const groups = [];
    let current = null;
    let lastMomento = NO_PREV;

    for (const e of sorted) {
      const momento = e.orario?.descrizione_momento ?? null;
      if (momento !== lastMomento) {
        current = {
          descrizioneMomento: momento,
          primaOra: effHHMM(e),
          entries: [e],
        };
        groups.push(current);
        lastMomento = momento;
      } else {
        current.entries.push(e);
      }
    }

    days.push({ dateStr, groups });
  }

  return days;
}
