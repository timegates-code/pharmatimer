// ============================================================
// DoseCard — single Plan entry renderer for vista Oggi.
//
// Sessione 7b-1 (AMB-7b.L): port of the v5 mockup `Card` (lines 365-565)
// in read-only form. PRESA / UNDO / ALTRO / saltata-sospesa editing / gap
// tap were all stripped.
//
// Sessione 7b-2 (AMB-7b-2.B / AMB-7b-2.C): ACTION AREA reintroduced for the
// two minimal gestures needed to take the view from read-only to functional:
//   - PRESA button for non-done states (prevista / ricalcolata / prossima /
//     in_attesa / in_ritardo), mounted only when `onPresa` is provided
//   - check ✓ for stato === 'presa'. Since decision 8 of 2026-12-30 it is the
//     same on every dose taken, with the word "Presa" under it, and it opens
//     the confirmation sheet, as the body of the card does: the check of "the
//     last presa", dashed and pulsing, that undid it with one tap, is gone.
//
// Sessione 7c-1 (AMB-7c-1.L): four tap affordances added to open the modals
// wired in OggiView:
//   - ALTRO pill (next to PRESA) on non-done states, mounted only when
//     `onAltro` is provided
//   - SALTATA label in the TIME COLUMN becomes a <button> when `onSaltataTap`
//     is provided (dashed underline + IconEdit affordance, per v5)
//   - SOSPESA label analogously with `onSospesaTap`
//   - GAP badge in the badge row becomes a <TapBadge> (chevron, dashed) when
//     `onGapTap` is provided AND entry.gap_minuti > 0
// When the corresponding handler is NOT provided, the Card keeps the 7b-2
// non-interactive rendering (span / static Badge / no ALTRO).
//
// ACTION AREA re-activated for saltata/sospesa (7c-1): the red/gray circle
// on the right becomes a <button> with `onSaltataTap` / `onSospesaTap` as a
// redundant tap target (same modal opens from the time-column label — UX
// redundancy per mockup v5 lines 522-533).
//
// Sessione 7d-1 (AMB-7d-1.D/E):
//   - Root div receives `data-entry-key={entry.key}` (AMB-7d-1.E) so the
//     `useModalA11y` fallback chain can locate the originating card when
//     a modal closes without an explicit triggerRef (auto-open case).
//   - Root div also carries `tabIndex={-1}` so programmatic `.focus()`
//     from the hook's restore chain actually works on a plain `<div>`
//     (AMB-7d-1.D/E clarification, discovered in CP browser 5).
//   - Every modal-opening handler (ALTRO, SALTATA label+circle, SOSPESA
//     label+circle, gap TapBadge) now forwards `e.currentTarget` as the
//     second argument so OggiView can capture the trigger element for
//     focus restore. Signature change is isolated to modal openers —
//     onPresa retains the single-arg contract.
//
// Sessione 7d-2 CP5 (AMB-7d-2p2.D/H, §6.41):
//   - New optional prop `onUndoTap(entry, triggerEl)` opens UndoModal on
//     tap of the Card body when stato === 'presa'. When provided, the
//     TIME / SEPARATOR / CONTENT triplet is wrapped in a transparent
//     `<button>` sibling that does NOT include the ACTION AREA. HTML-valid
//     by construction: the check button is a sibling of the wrapper, not a
//     descendant. Both open the same sheet.
//   - Root `tabIndex={-1}` preserved (§6.54). The wrapper button is
//     keyboard-focusable on its own via Tab order.
//
// Sessione 7d-2 CP6 (AMB-7d-2p3.E/K'', §6.45 + §6.47a):
//   - §6.45: the isPresa branch now labels "in orario" whenever
//     |delta_minuti| ≤ TOLLERANZA_MIN (not just delta===0). Pre-CP6 an
//     anticipation of 1-15 min still rendered "Anticipo" while being
//     coloured green → mixed signal. Post-CP6 label and colour align.
//   - §6.47(a): the gap badge now consumes `gapResiduo = gap_minuti −
//     recupero_minuti` for both the mount guard (`hasGapTap`) and the
//     Badge/TapBadge label. When a recupero fully covers the gap the
//     badge unmounts; partial recupero leaves a reduced badge. Part (b)
//     of §6.47 (dashed-underline affordance on the residual badge) is
//     explicitly out of CP6 scope (prompt §11 v2.5.18).
//
// Sessione 9-A CP4 (AMB-9.D, §6.116 + §6.116b + §6.118):
//   - §6.18 closed at the domain layer (CP3): ora_ricalcolata is now an
//     ISO datetime 'YYYY-MM-DDTHH:MM'. The Card extracts the HH:MM
//     portion for displayTime and the date portion for calcolaDelta's
//     dataEffettiva via parseIsoDateTime — pre-9-A addDays +
//     isCrossMidnightRecalc workaround pair removed.
//   - §6.116: tear-down of the §6.26 cross-midnight HH:MM heuristic
//     workaround. Replaced with an ISO-aware detector.
//   - §6.116a (REVERTED in §6.118): had introduced a `todayDateStr` prop
//     wired through OggiView. CP browser punto 2 showed the gate
//     `entry.dateStr > todayDateStr` had inverted semantics: it FIRED on
//     dose-naturali di domani (correctly placed already, badge redundant)
//     and MISSED the §6.18 case (entry.dateStr stays "today" while
//     ora_ricalcolata points to tomorrow). Prop removed.
//   - §6.118 (current): badge gates on `isCrossMidnightRecalc(entry)` —
//     ISO-aware compare on the recalc's own date prefix vs the entry's
//     planning date. No external arg needed; the Card is self-sufficient.
//   - §6.119 (deferred, NOT closed by CP4): the underlying §6.18 visual
//     bug persists at the planBuilder layer — a recalc that crosses
//     midnight still attaches to the original entry.dateStr=today rather
//     than entry.dateStr=tomorrow. The badge is the UI mitigation; the
//     full fix (entry.dateStr bump) is scheduled for post-9-A or 9-B.
//
// CP9 v3.0.0 Step 2 (§6.187): gap recovery affordance suppressed for
// extended-frequency farmaci (intervallo_ore > 24h). §22.42 EXT.4
// ratified — clinically irrilevante (~0.18% per 168h) and UX-confusing.
// `isExtendedFarmaco` derived locally; gap badge mount gated. Pairs with
// recalc.js gate that suppresses the gap_recovery prompt at domain layer.
//
// Reads:
//   - Theme tokens via `useTheme()` (same pattern as NavBar / DevTimeSlider).
//   - Enum-aligned token keys from CP1 rename (§6.28): cardBg/cardBorder
//     now index as {presa, prossima, in_attesa, in_ritardo, saltata, sospesa}.
//
// Repeated taps: the buttons that register a dose, and every button that opens
// a sheet or a clock from which a second tap on the same point could register
// one, carry `data-tocco`, read by hooks/useToccoRipetuto.js.
// SENTINEL_FO_TOCCO_APRE
// ============================================================

import {
  ORARIO_NON_RISOLVIBILE_ETICHETTA,
  testoEsitoRegistrazione,
  ESITO_REGISTRA_CON_ORA,
  AVVISO_CONFLITTO_AZIONE,
  DA_REGISTRARE_ETICHETTA,
  DA_REGISTRARE_RIGA,
  DA_REGISTRARE_AZIONE,
  // SENTINEL_RA_IMPORT_CARD
  PRESA_ETICHETTA,
  PRESA_APRI,
  testoGiornoPresa,
} from '../../utils/testi.js';
import {
  bloccaCard,
  offreRegistraConOra,
  offreHoLetto,
} from '../../domain/esitoRegistrazione.js';
import { useTheme } from '../../hooks/useTheme.js';
import { Badge } from '../shared/Badge.jsx';
import { TapBadge } from '../shared/TapBadge.jsx';
import { IconCheck, IconX, IconPause, IconEdit, IconAlertCircle } from '../shared/Icons.jsx';
import { calcolaDelta, parseIsoDateTime } from '../../utils/time.js';
import { isCrossMidnightRecalc, formatDelta, formatGapLabel } from '../../utils/uiState.js';
import { TOLLERANZA_MIN } from '../../domain/constants.js';

// ---------- meal-relation helpers (1:1 port from v5 mockup) ----------

const PASTO_TX = {
  stomaco_pieno: { l: '#B91C1C', d: '#FCA5A5' },
  prima:         { l: '#92400E', d: '#FCD34D' },
  lontano:       { l: '#92400E', d: '#FCD34D' },
  durante:       { l: '#57534E', d: '#D6D3D1' },
  dopo:          { l: '#57534E', d: '#D6D3D1' },
  indifferente:  { l: '#6D28D9', d: '#C4B5FD' },
};

function getPastoColor(relazione, dk) {
  const c = PASTO_TX[relazione] || PASTO_TX.indifferente;
  return dk ? c.d : c.l;
}

function getPastoText(f) {
  if (f.relazione_pasto === 'indifferente') {
    return 'Assumere indifferentemente dai pasti';
  }
  if (f.dettaglio_pasto) {
    return `Assumere ${f.dettaglio_pasto}`;
  }
  const map = {
    prima: 'Assumere prima dei pasti',
    durante: 'Assumere durante i pasti',
    dopo: 'Assumere dopo i pasti',
    stomaco_pieno: 'Assumere a stomaco pieno',
    lontano: 'Assumere lontano dai pasti',
  };
  return map[f.relazione_pasto] || 'Assumere indifferentemente dai pasti';
}

// ---------- display helpers ----------

/**
 * Accept either 'HH:MM' or ISO datetime 'YYYY-MM-DDTHH:MM:SS' (per types.js).
 * Returns HH:MM for display. Used for `entry.ora_effettiva` (ISO with seconds).
 * For `entry.ora_ricalcolata` (ISO without seconds, post-§6.117a) prefer the
 * already-parsed `recalcParsed.hhmm`.
 */
function extractHHMM(s) {
  if (!s) return '';
  const t = s.indexOf('T');
  return t >= 0 ? s.slice(t + 1, t + 6) : s.slice(0, 5);
}

/**
 * The day the pill was taken, 'YYYY-MM-DD', or null when `ora_effettiva` does
 * not carry one ('HH:MM' alone: the day of the dose).
 */
function giornoDellaPresa(oraEffettiva) {
  const m = typeof oraEffettiva === 'string' ? /^(\d{4}-\d{2}-\d{2})[T ]/.exec(oraEffettiva) : null;
  return m ? m[1] : null;
}

/**
 * Mockup-exact formatter for the "Ritardo/Anticipo" value under ora_effettiva.
 * Narrow column = terse strings: "45 min", "1h 15", "2h". NOT the same as
 * formatDuration() from uiState.js (which always appends "min").
 */
function formatPresaValue(abs) {
  if (abs < 60) return `${abs} min`;
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, '0')}`;
}

// ---------- component ----------

/**
 * @param {{
 *   entry: import('../../domain/types.js').PlanEntry,
 *   state: 'presa'|'prossima'|'in_attesa'|'in_ritardo'|'saltata'|'sospesa',
 *   isFlashing?: boolean,
 *   onPresa?: (entry: import('../../domain/types.js').PlanEntry) => void,
 *   onUndoTap?: (entry: import('../../domain/types.js').PlanEntry, triggerEl: HTMLElement) => void,
 *   onAltro?: (entry: import('../../domain/types.js').PlanEntry, triggerEl: HTMLElement) => void,
 *   onSaltataTap?: (entry: import('../../domain/types.js').PlanEntry, triggerEl: HTMLElement) => void,
 *   onSospesaTap?: (entry: import('../../domain/types.js').PlanEntry, triggerEl: HTMLElement) => void,
 *   onGapTap?: (entry: import('../../domain/types.js').PlanEntry, triggerEl: HTMLElement | undefined) => void,
 *   attesa?: string|null,
 *   avvisoTocco?: string|null,
 * }} props
 *
 * `attesa` (decision 7 of 2026-12-30): the line that says after which dose
 * this one comes. With it there is no PRESA, and its place stays empty.
 * `avvisoTocco`: the notice of a repeated tap that did not register this dose
 * (change h), under PRESA.
 *
 * All `on*` props are OPTIONAL by contract. Existing 7b-1 tests that render
 * DoseCard without any handler must keep passing. When a handler is absent,
 * the corresponding affordance is NOT mounted (no "ghost" button with a
 * detached onClick).
 */
export function DoseCard({
  entry,
  state,
  isFlashing = false,
  onPresa,
  onUndoTap,
  onAltro,
  onSaltataTap,
  onSospesaTap,
  onGapTap,
  attesa = null,
  avvisoTocco = null,
  bucketDateStr,
  // S2a: the outcome of the registration of this dose, and its two doors.
  esito = null,
  onRegistraConOra,
  onHoLetto,
  // S2b: the door of a dose to register (its three choices), and the label
  // of a dose of the copy.
  onRegistra,
  etichettaCopia = null,
  // The place of the dose in its day: {numero, quante} (state/selectors.js).
  posto,
}) {
  const { dark, tokens: t } = useTheme();
  const f = entry.farmaco;

  const isPresa = entry.stato === 'presa';
  const isSaltata = entry.stato === 'saltata';
  const isSospesa = entry.stato === 'sospesa';
  const isDone = isPresa || isSaltata || isSospesa;
  const isInRitardo = state === 'in_ritardo';

  // CP9 §6.187 EXT.4 (§22.42): gap recovery is hidden for extended-frequency
  // farmaci (intervallo_ore > 24h). Threshold strict ">24" simmetrico al
  // gate domain in recalc.js. Tipo guard preserves "fisso" behaviour
  // (gap badge already off for fisso since gap_minuti stays 0 by spec).
  const isExtendedFarmaco =
    f.tipo_frequenza === 'intervallo' &&
    typeof f.intervallo_ore === 'number' &&
    f.intervallo_ore > 24;

  // Border styling per state (7a enum keys post-§6.28 rename). S2b: dashed
  // for a dose to register and for a dose of the copy.
  const tratto = state === 'da_registrare' || state === 'copia' ? 'dashed' : 'solid';
  const borderLeft = state === 'in_attesa'
    ? 'none'
    : `3px ${tratto} ${t.cardBorder[state] || t.cardBorder.in_attesa}`;
  const borderAll = state === 'in_attesa'
    ? `1px solid ${t.cardBorder.in_attesa}`
    : '1px solid transparent';

  // SENTINEL_FO_POSTO_NEL_GIORNO -- choice 5 A of 2026-12-31: the place in the day, by
  // hour. The number of the dose only where the caller does not know the day.
  const piuDosi = f.dosi_giornaliere > 1 || (posto?.quante ?? 1) > 1;
  const doseLabel = piuDosi ? ` · ${posto?.numero ?? entry.orario.dose_numero}ª dose` : '';
  const freqLabel = f.tipo_frequenza === 'intervallo' ? ` · ogni ${f.intervallo_ore}h` : '';
  const pastoColor = getPastoColor(f.relazione_pasto, dark);

  // §6.116/§6.116b (9-A): ora_ricalcolata is ISO 'YYYY-MM-DDTHH:MM' (CP3).
  // Parse once for both displayTime (HH:MM portion) and recalcDiff
  // (full date + HH:MM for cross-midnight-aware diff via calcolaDelta).
  const recalcParsed = entry.ora_ricalcolata
    ? parseIsoDateTime(entry.ora_ricalcolata)
    : null;
  const recalcHHMM = recalcParsed?.hhmm ?? null;
  const isRecalc = recalcHHMM !== null;
  // P3 containment (decisione 1): a dose whose orario could not be resolved
  // has ora_prevista null and the flag set. It is shown with a label in
  // place of the time and it is INERT: no presa, no altro, no tap on the
  // saltata/sospesa marks. The domain refuses the same writes (recalc.js
  // assertOrarioRisolto), so the two guards agree on one predicate.
  const nonRisolvibile = entry.orario_non_risolvibile === true || entry.ora_prevista == null;
  const isTimeDifferent = isRecalc && !nonRisolvibile && recalcHHMM !== entry.ora_prevista;
  // §6.118: ISO-aware cross-midnight detector. Reads only the entry — no
  // external "today" arg needed (§6.116a was reverted as wrongly-scoped).
  const crossMidnight = isCrossMidnightRecalc(entry);
  // 11-B AMB-11.B.2 (a): suppress the "⚠ orario: domani" badge when
  // the card is rendered in its effective bucket (post-AMB-11.B.1
  // grouping in groupEntriesByDayAndMomento). Legacy behaviour
  // preserved when `bucketDateStr` is undefined (older test fixtures
  // and any caller that does not propagate the bucket key).
  const badgeBucketSuppressed =
    bucketDateStr !== undefined &&
    recalcParsed !== null &&
    bucketDateStr === recalcParsed.dateStr;

  const displayTime =
    recalcHHMM || (nonRisolvibile ? ORARIO_NON_RISOLVIBILE_ETICHETTA : entry.ora_prevista);

  // 7d-2 CP6 (§6.47a): gap residuo = gap_minuti − recupero_minuti. When a
  // RecuperoModal application partially (or fully) covers the gap, the badge
  // label reflects what's left. The `?? 0` fallbacks keep the expression
  // numeric even for plan entries shaped before the recupero_minuti column
  // existed (defensive — types.js always produces numbers).
  const gapResiduo = (entry.gap_minuti ?? 0) - (entry.recupero_minuti ?? 0);

  // Recalculation diff via domain helper (§6.11). Date portion is read
  // directly from the parsed ora_ricalcolata ISO (§6.116: no more
  // crossMidnight / addDays branching).
  let recalcDiff = null;
  if (isTimeDifferent) {
    recalcDiff = calcolaDelta({
      dataPrevista: entry.dateStr,
      oraPrevista: entry.ora_prevista,
      dataEffettiva: recalcParsed.dateStr,
      oraEffettiva: recalcHHMM,
    });
  }

  // ---------- action-area gating ----------

  // SENTINEL_S2A_CARD_BLOCCATA
  // S2a: a dose whose registration is in flight or to verify -- and, for a
  // presa, not registered or refused -- is NOT proposed "da prendere"
  // (decision 1; choice 3 of 2026-12-20): no PRESA, no Altro, no recupero,
  // no undo, no tap on the saltata/sospesa marks. The outcome block below
  // says why, and offers only "Registra con l'ora" or "Ho letto".
  const bloccata = bloccaCard(esito);

  // SENTINEL_S2B_CARD_DA_REGISTRARE
  // S2b, condition 5 (decisions 2, 3, 5 and 17): past T + n a dose that is
  // not registered is no longer proposed "da prendere" nor "da recuperare":
  // no PRESA, no Altro, no tappable gap, no undo. It shows "Nessuna
  // registrazione" and one door, "Registra", that opens its three choices.
  const daRegistrare = state === 'da_registrare';

  // PRESA button shown only for non-done states AND only when onPresa is provided.
  const showPresaButton = !isDone && !nonRisolvibile && !bloccata && !daRegistrare && typeof onPresa === 'function';
  // SENTINEL_RA_CARD_SENZA_PRESA -- decision 7 of 2026-12-30: a dose of the
  // same farmaco comes first. ALTRO stays where it is, the place of PRESA stays
  // empty -- nothing to tap there by mistake -- and the line says why.
  const aspetta = showPresaButton && typeof attesa === 'string' && attesa !== '';
  const avvisa = showPresaButton && !aspetta && typeof avvisoTocco === 'string' && avvisoTocco !== '';
  // ALTRO pill shown only for non-done states AND only when onAltro is provided (7c-1).
  const showAltroButton = !isDone && !nonRisolvibile && !bloccata && !daRegistrare && typeof onAltro === 'function';
  // Saltata / sospesa tap wiring (7c-1).
  const hasSaltataTap = !nonRisolvibile && !bloccata && typeof onSaltataTap === 'function';
  const hasSospesaTap = !nonRisolvibile && !bloccata && typeof onSospesaTap === 'function';
  // Gap tap wiring (7c-1 + 7d-2 CP6 §6.47a): mount only when a handler is
  // provided AND the residual gap (after any applied recupero) is positive.
  const hasGapTap =
    typeof onGapTap === 'function' && gapResiduo > 0 && !isExtendedFarmaco && !bloccata && !daRegistrare;
  // 7d-2 CP5: Card body wrapper for isPresa state opens UndoModal, and so does
  // the check (decision 8 of 2026-12-30). Never with the registration in flight
  // or to verify.
  const undoTapEnabled = isPresa && !bloccata && typeof onUndoTap === 'function';
  // The day of the pill, only when it is not the day the card is under.
  const giornoPresa = isPresa ? giornoDellaPresa(entry.ora_effettiva) : null;
  const altroGiorno =
    giornoPresa !== null && giornoPresa !== (bucketDateStr ?? entry.dateStr) ? testoGiornoPresa(giornoPresa) : null;

  const testoEsito = testoEsitoRegistrazione(esito);
  // A presa "non registrata" past T + n offers the three choices (decision
  // 17): "Registra" in place of "Registra con l'ora".
  const mostraRegistraConOra =
    offreRegistraConOra(esito) && !daRegistrare && typeof onRegistraConOra === 'function';
  const mostraHoLetto = offreHoLetto(esito) && typeof onHoLetto === 'function';
  const mostraRegistra = daRegistrare && typeof onRegistra === 'function';

  // ---------- TIME / SEPARATOR / CONTENT extracted as JSX vars ----------
  // Extraction is necessary so the three blocks can be conditionally wrapped
  // in a `<button>` (7d-2 CP5) without duplicating markup per branch.

  const timeColumn = (
    <div className="flex-shrink-0 w-14 text-center">
      {isSaltata ? (
        <>
          <span
            className="text-sm font-bold block line-through"
            style={{ color: t.textMuted }}
          >
            {displayTime}
          </span>
          {hasSaltataTap ? (
            <button
              type="button"
              onClick={(e) => onSaltataTap(entry, e.currentTarget)}
              data-tocco="apre"
              aria-label="Modifica dose saltata"
              className="inline-flex items-center gap-0.5 mt-0.5 cursor-pointer active:scale-95 transition-transform bg-transparent border-0 p-0"
              style={{ borderBottom: `1px dashed ${t.red}` }}
            >
              <span
                className="text-xs font-black uppercase tracking-wide"
                style={{ color: t.red }}
              >
                saltata
              </span>
              <IconEdit color={t.red} />
            </button>
          ) : (
            <span
              className="text-xs font-black uppercase tracking-wide block mt-0.5"
              style={{ color: t.red }}
            >
              saltata
            </span>
          )}
        </>
      ) : isSospesa ? (
        <>
          <span
            className="text-sm font-bold block line-through"
            style={{ color: t.textMuted }}
          >
            {displayTime}
          </span>
          {hasSospesaTap ? (
            <button
              type="button"
              onClick={(e) => onSospesaTap(entry, e.currentTarget)}
              data-tocco="apre"
              aria-label="Modifica dose sospesa"
              className="inline-flex items-center gap-0.5 mt-0.5 cursor-pointer active:scale-95 transition-transform bg-transparent border-0 p-0"
              style={{ borderBottom: `1px dashed ${t.sospesaTx}` }}
            >
              <span
                className="text-xs font-bold uppercase tracking-wide"
                style={{ color: t.sospesaTx }}
              >
                sospesa
              </span>
              <IconEdit color={t.sospesaTx} />
            </button>
          ) : (
            <span
              className="text-xs font-bold uppercase tracking-wide block mt-0.5"
              style={{ color: t.sospesaTx }}
            >
              sospesa
            </span>
          )}
        </>
      ) : isPresa ? (
        <>
          <span
            className="text-base font-bold block"
            style={{ color: t.green, fontVariantNumeric: 'tabular-nums' }}
          >
            {extractHHMM(entry.ora_effettiva)}
          </span>
          {(() => {
            const delta = entry.delta_minuti ?? 0;
            const abs = Math.abs(delta);
            const color = abs <= TOLLERANZA_MIN ? t.green : t.red;
            // 7d-2 CP6 (§6.45): "in orario" copre tutta la finestra di
            // tolleranza |delta| ≤ TOLLERANZA_MIN. Pre-CP6 solo delta===0
            // mostrava "in orario"; un anticipo di 1-15 min restava etichettato
            // "Anticipo" pur essendo già colorato verde → incoerenza UI.
            if (abs <= TOLLERANZA_MIN) {
              return (
                <span className="text-xs font-medium block" style={{ color }}>
                  in orario
                </span>
              );
            }
            const label = delta > 0 ? 'Ritardo' : 'Anticipo';
            return (
              <>
                <span
                  className="text-xs font-semibold block leading-tight"
                  style={{ color }}
                >
                  {label}
                </span>
                <span
                  className="text-xs font-medium block leading-tight"
                  style={{ color, fontVariantNumeric: 'tabular-nums' }}
                >
                  {formatPresaValue(abs)}
                </span>
              </>
            );
          })()}
        </>
      ) : (
        <>
          <span
            className="text-base font-bold block"
            style={{ color: t.textPrimary, fontVariantNumeric: 'tabular-nums' }}
          >
            {displayTime}
          </span>
          {isTimeDifferent && (
            <span
              className="text-sm block rounded px-1 py-px font-medium"
              style={{
                background: t.recalcOrigBg,
                color: t.recalcOrigTx,
                textDecoration: 'line-through',
              }}
            >
              {entry.ora_prevista}
            </span>
          )}
        </>
      )}
    </div>
  );

  const separator = (
    <div className="w-px self-stretch rounded" style={{ background: t.headerBorder }} />
  );

  const content = (
    <div className="flex-1 min-w-0">
      <p
        className="font-semibold text-sm"
        style={{ color: isDone && !isPresa ? t.textMuted : t.textCard }}
      >
        {f.nome}
      </p>
      <p className="text-xs" style={{ color: t.textCardSub }}>
        {f.funzione}
        {doseLabel}
        {freqLabel}
      </p>
      <p
        className="text-xs mb-1.5 font-medium"
        style={{ color: isDone && !isPresa ? t.textMuted : pastoColor }}
      >
        {getPastoText(f)}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        {isInRitardo && (
          <Badge
            label="⏰ IN RITARDO"
            bg={t.inRitardoBg}
            text={t.inRitardoTx}
            border={t.inRitardoBd}
          />
        )}
        {/* par.198 S2 P13 — SENTINEL_PAR198_S2: label the recalc diff as
            slippage, to disambiguate from the per-dose gap badge/modal. */}
        {isTimeDifferent && !isDone && recalcDiff !== null && (
          <Badge
            label={`slittamento ${formatDelta(recalcDiff)}`}
            bg={t.recalcBg}
            text={t.recalcTx}
            border={t.recalcBd}
          />
        )}
        {crossMidnight && !isDone && !badgeBucketSuppressed && (
          <Badge
            label="⚠ orario: domani"
            bg={t.warnBg}
            text={t.warnTx}
            border={t.warnBd}
          />
        )}
        {/* CP9 §6.187 EXT.4: gap badge hidden for extended-frequency farmaci. */}
        {gapResiduo > 0 && !isDone && !isExtendedFarmaco && (
          hasGapTap ? (
            <TapBadge
              label={formatGapLabel(gapResiduo)}
              bg={t.gapBg}
              text={t.gapTx}
              border={t.gapTx}
              onClick={(e) => onGapTap(entry, e?.currentTarget)}
              tocco="apre"
            />
          ) : (
            <Badge
              label={formatGapLabel(gapResiduo)}
              bg={t.gapBg}
              text={t.gapTx}
              border={t.gapBd}
            />
          )
        )}
        {entry.dose_prec_saltata && !isDone && (
          <Badge
            label="⚠ dose prec. saltata"
            bg={t.warnBg}
            text={t.warnTx}
            border={t.warnBd}
          />
        )}
      </div>
      {f.note && !isDone && (
        <p className="text-xs mt-1 italic" style={{ color: t.textMuted }}>
          {f.note}
        </p>
      )}
      {/* SENTINEL_S2B_ETICHETTA_COPIA -- decision 19: a dose of the copy,
          neutral, with the age of the copy. */}
      {state === 'copia' && etichettaCopia && (
        <p className="text-xs mt-1 font-medium" style={{ color: t.textSecondary }} data-testid="etichetta-copia">
          {etichettaCopia}
        </p>
      )}
    </div>
  );

  // 7d-2 CP5: conditionally wrap TIME / SEP / CONTENT in a button.
  // The wrapper reproduces the parent flex layout (`flex items-center
  // gap-2 flex-1 min-w-0`) so the visual result is identical to the
  // non-wrapped branch. ACTION AREA remains a sibling of the wrapper,
  // avoiding nested <button> HTML invalidity.
  const body = undoTapEnabled ? (
    <button
      type="button"
      onClick={(e) => onUndoTap(entry, e.currentTarget)}
      aria-label={PRESA_APRI}
      data-tocco="apre"
      className="flex items-center gap-2 flex-1 min-w-0 bg-transparent border-0 p-0 text-left cursor-pointer"
    >
      {timeColumn}
      {separator}
      {content}
    </button>
  ) : (
    <>
      {timeColumn}
      {separator}
      {content}
    </>
  );

  return (
    <div
      data-entry-key={entry.key}
      tabIndex={-1}
      className={`rounded-xl overflow-hidden transition-colors duration-200${
        isInRitardo ? ' animate-scaduta' : ''
      }${isFlashing ? ' animate-flash' : ''}`}
      style={{
        background: t.cardBg[state] || t.cardBg.in_attesa,
        borderTop: borderAll,
        borderRight: borderAll,
        borderBottom: borderAll,
        borderLeft,
        opacity: isSaltata || isSospesa ? 0.75 : 1,
      }}
    >
      <div className="flex items-center gap-2 p-3">
        {body}

        {/* ACTION AREA (sibling of body; never nested inside wrapper) */}
        {isPresa ? (
          // SENTINEL_RA_SPUNTA -- the same figure on every dose taken: it opens
          // the sheet and undoes nothing. `aria-disabled` and not `disabled`:
          // the figure stays readable while the registration is in flight.
          <button
            type="button"
            onClick={undoTapEnabled ? (e) => onUndoTap(entry, e.currentTarget) : undefined}
            aria-disabled={undoTapEnabled ? undefined : 'true'}
            data-testid="spunta-presa"
            data-tocco={undoTapEnabled ? 'apre' : undefined}
            className="flex-shrink-0 flex flex-col items-center gap-1 bg-transparent border-0 p-0"
            style={{ minWidth: 48, minHeight: 48, cursor: undoTapEnabled ? 'pointer' : 'default' }}
          >
            <span
              className="w-12 h-12 rounded-full flex items-center justify-center"
              style={{ background: t.checkBg, border: `2px solid ${t.checkBd}` }}
              aria-hidden="true"
            >
              <IconCheck color={t.checkStroke} />
            </span>
            <span className="block font-semibold" style={{ fontSize: 16, lineHeight: 1.2, color: t.textPrimary }}>
              {PRESA_ETICHETTA}
            </span>
            {altroGiorno && (
              <span
                className="block"
                style={{ fontSize: 16, lineHeight: 1.2, color: t.textPrimary, fontVariantNumeric: 'tabular-nums' }}
              >
                {altroGiorno}
              </span>
            )}
          </button>
        ) : isSaltata ? (
          hasSaltataTap ? (
            <button
              type="button"
              onClick={(e) => onSaltataTap(entry, e.currentTarget)}
              data-tocco="apre"
              aria-label="Modifica dose saltata"
              className="flex-shrink-0 w-12 h-12 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer"
              style={{
                background: t.redBg,
                border: `2px dashed ${t.red}60`,
                boxShadow: t.tapShadow,
              }}
            >
              <IconX color={t.red} />
            </button>
          ) : (
            <div
              className="flex-shrink-0 w-12 h-12 rounded-full flex items-center justify-center"
              style={{
                background: t.redBg,
                border: `2px dashed ${t.red}60`,
              }}
              aria-hidden="true"
            >
              <IconX color={t.red} />
            </div>
          )
        ) : isSospesa ? (
          hasSospesaTap ? (
            <button
              type="button"
              onClick={(e) => onSospesaTap(entry, e.currentTarget)}
              data-tocco="apre"
              aria-label="Modifica dose sospesa"
              className="flex-shrink-0 w-12 h-12 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer"
              style={{
                background: t.sospesaBg,
                border: `2px dashed ${t.sospesaBd}`,
                boxShadow: t.tapShadow,
              }}
            >
              <IconPause color={t.sospesaTx} />
            </button>
          ) : (
            <div
              className="flex-shrink-0 w-12 h-12 rounded-full flex items-center justify-center"
              style={{
                background: t.sospesaBg,
                border: `2px dashed ${t.sospesaBd}`,
              }}
              aria-hidden="true"
            >
              <IconPause color={t.sospesaTx} />
            </div>
          )
        ) : showPresaButton ? (
          <>
            {showAltroButton && (
              <>
                <button
                  type="button"
                  onClick={(e) => onAltro(entry, e.currentTarget)}
                  data-tocco="apre"
                  aria-label="Altre opzioni"
                  className="flex-shrink-0 w-10 h-10 rounded-full flex items-center justify-center transition-all active:scale-90"
                  style={{
                    background: t.altroBg,
                    border: `2px solid ${t.altroBd}`,
                    cursor: 'pointer',
                    boxShadow: t.tapShadow,
                  }}
                >
                  <span
                    style={{
                      fontSize: 8,
                      fontWeight: 800,
                      color: t.altroTx,
                      letterSpacing: '0.03em',
                      lineHeight: 1,
                    }}
                  >
                    ALTRO
                  </span>
                </button>
                <div
                  className="flex-shrink-0 w-px self-stretch rounded mx-1.5"
                  style={{ background: aspetta ? 'transparent' : t.headerBorder }}
                />
              </>
            )}
            {aspetta ? (
              <div className="flex-shrink-0" style={{ width: 52, height: 52 }} aria-hidden="true" />
            ) : (
              <button
                type="button"
                onClick={() => onPresa(entry)}
                aria-label="Registra dose presa"
                data-tocco="registra"
                data-tocco-presa=""
                className="flex-shrink-0 rounded-full flex items-center justify-center transition-all active:scale-90"
                style={{
                  width: 52,
                  height: 52,
                  background: t.btnCircleBg,
                  border: `2px solid ${t.btnCircleBd}`,
                  cursor: 'pointer',
                  boxShadow: t.tapShadow,
                }}
              >
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 800,
                    color: t.blue,
                    letterSpacing: '0.03em',
                    lineHeight: 1,
                  }}
                >
                  PRESA
                </span>
              </button>
            )}
          </>
        ) : null}
      </div>

      {aspetta && (
        <p className="px-3 pb-3" style={{ fontSize: 16, lineHeight: 1.35, color: t.textPrimary }} data-testid="riga-attesa">
          {attesa}
        </p>
      )}

      {/* SENTINEL_RA_AVVISO_TOCCO -- change h: on the card of the dose that was
          not registered, under PRESA, in the colours of a warning. */}
      {avvisa && (
        <p
          role="status"
          className="mx-3 mb-3 px-3 py-2 rounded-lg"
          style={{ fontSize: 16, lineHeight: 1.35, background: t.warnBg, color: t.warnTx, border: `1px solid ${t.warnBd}` }}
          data-testid="avviso-tocco"
        >
          {avvisoTocco}
        </p>
      )}

      {/* SENTINEL_S2A_CARD_ESITO -- the outcome of the registration: icon
          PLUS text, never colour alone. */}
      {testoEsito && (
        <div className="px-3 pb-3" data-testid="esito-registrazione">
          <div className="flex items-start gap-1.5">
            <IconAlertCircle color={bloccata ? t.amberTx : t.textSecondary} size={16} />
            <div className="min-w-0">
              <p
                className="text-sm font-semibold"
                style={{ color: t.textPrimary }}
                data-testid="esito-etichetta"
              >
                {testoEsito.etichetta}
              </p>
              {testoEsito.riga && (
                <p
                  className="text-xs mt-0.5"
                  style={{ color: t.textSecondary }}
                  data-testid="esito-riga"
                >
                  {testoEsito.riga}
                </p>
              )}
            </div>
          </div>
          {(mostraRegistraConOra || mostraHoLetto || mostraRegistra) && (
            <div className="flex gap-2 mt-2">
              {mostraRegistra && (
                <button
                  type="button"
                  onClick={(e) => onRegistra(entry, e.currentTarget)}
                  data-tocco="apre"
                  className="px-3 py-2 rounded-lg text-sm font-semibold"
                  style={{ background: t.blueBg, color: t.blueTx, border: `1px solid ${t.blueBd}` }}
                  data-testid="registra-da-registrare"
                >
                  {DA_REGISTRARE_AZIONE}
                </button>
              )}
              {mostraRegistraConOra && (
                <button
                  type="button"
                  onClick={(e) => onRegistraConOra(entry, esito, e.currentTarget)}
                  data-tocco="apre"
                  className="px-3 py-2 rounded-lg text-sm font-semibold"
                  style={{ background: t.blueBg, color: t.blueTx, border: `1px solid ${t.blueBd}` }}
                  data-testid="esito-registra-con-ora"
                >
                  {ESITO_REGISTRA_CON_ORA}
                </button>
              )}
              {mostraHoLetto && (
                <button
                  type="button"
                  onClick={() => onHoLetto(entry, esito)}
                  className="px-3 py-2 rounded-lg text-sm font-medium"
                  style={{ background: t.grayBg, color: t.textSecondary }}
                  data-testid="esito-ho-letto"
                >
                  {AVVISO_CONFLITTO_AZIONE}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* SENTINEL_S2B_NESSUNA_REGISTRAZIONE -- a dose past T + n with no
          outcome: the label, its line, and the door to the three choices. */}
      {daRegistrare && !testoEsito && (
        <div className="px-3 pb-3" data-testid="da-registrare">
          <div className="flex items-start gap-1.5">
            <IconAlertCircle color={t.cardBorder.da_registrare} size={16} />
            <div className="min-w-0">
              <p className="text-sm font-semibold" style={{ color: t.textPrimary }} data-testid="da-registrare-etichetta">
                {DA_REGISTRARE_ETICHETTA}
              </p>
              <p className="text-xs mt-0.5" style={{ color: t.textSecondary }}>
                {DA_REGISTRARE_RIGA}
              </p>
            </div>
          </div>
          {mostraRegistra && (
            <div className="flex gap-2 mt-2">
              <button
                type="button"
                onClick={(e) => onRegistra(entry, e.currentTarget)}
                data-tocco="apre"
                className="px-3 py-2 rounded-lg text-sm font-semibold"
                style={{ background: t.blueBg, color: t.blueTx, border: `1px solid ${t.blueBd}` }}
                data-testid="registra-da-registrare"
              >
                {DA_REGISTRARE_AZIONE}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default DoseCard;
