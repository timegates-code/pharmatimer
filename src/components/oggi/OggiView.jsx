// ============================================================
// OggiView — vista principale (Sessione 7b-1 + 7b-2 + 7c-1 + 7c-2 + 7d-1 + 9-A).
//
// 7b-1 foundation: header + counters + multi-day grouping + DoseCard
// read-only + DEV slider + auto-beep.
//
// 7b-2 wiring (AMB-7b-2.D):
//   - `actions.presa(entry.key)` wired via DoseCard's onPresa prop
//
// 2026-12-30, decisions 3, 7, 8 and 10 (domain/postoDellaDose.js,
// hooks/useToccoRipetuto.js): one classification of the cards for the whole
// plan; no PRESA on a dose that comes after another of its farmaco; a presa is
// undone only from the sheet of its own card; the taps that keep coming on the
// same point undo nothing and register no other dose.
//
// 7c-1 wiring (AMB-7c-1.K):
//   - 4 local useState slots for modal open-state, 4 handlers forwarded
//     to DoseCard, 4 modals mounted after the main layout.
//
// 7c-2 wiring (AMB-7c-2 A-J):
//   - `recuperoModal` shape changed to `{entry, source, triggerEl} | null`.
//     Auto-prompt hook populates it with source='auto' from state.prompt.
//   - `closeRecupero` implements dismissPrompt branching per AMB-7c-2.E/F.
//
// 7d-1 wiring (AMB-7d-1.C/D/E):
//   - Each of the 4 modal state slots tracks the DOM element that opened
//     the modal (`triggerEl`) so it can be passed as `triggerRef` to
//     `useModalA11y` inside each modal. DoseCard forwards
//     `e.currentTarget` as the 2nd arg of each modal-opening handler.
//   - Auto-opened RecuperoModal has no trigger element (opened by state
//     transition, not by a tap). For it we pass `fallbackEntryKey`, and the
//     hook's restore chain queries `[data-entry-key="<key>"]` first (see
//     DoseCard root div `data-entry-key={entry.key}`) before falling back
//     to `document.body`.
//
// 7d-1 CP4 (AMB-7d-1.H / §6.34+§6.44):
//   - DATE SEPARATOR turned into a sticky pill. `position: sticky` with
//     `top-16` (initial estimate, calibrated visually in CP browser — the
//     actual header height depends on DEV slider presence and counter row
//     wrap). `z-20` sits below the header (`z-30`) and above the cards.
//   - Uses the new `dateSepBgStrong` token for higher contrast against
//     pageBg while scrolling.
//   - Prefixed by `IconCalendar` glyph (replaces the inline ─ line dashes
//     of the 7b-1 layout — line decorations read poorly when pinned).
//   - Tiny drop shadow `0 1px 2px rgba(0,0,0,0.1)` visually separates the
//     pinned pill from the content scrolling underneath.
//
// 7d-2 CP7 wiring (AMB-7d-2p3.G / §6.46+§G):
//   - CSS promoted from top-level `CARD_AND_SLIDER_CSS` const to factory
//     `buildCss(t)`. Consumer uses `useMemo(() => buildCss(t), [t])` so
//     the string is rebuilt only on theme-token identity change.
//   - `:focus-visible` ring colour now reads `t.focusRing` (light #3B82F6
//     dark #60A5FA) instead of the 7d-1 hardcoded #3B82F6. AA contrast
//     preserved on all primary backgrounds; documented degrade on dark
//     `gapBg`/`redBg` (§theme.js comment at token definition).
//
// 9-A CP4 (AMB-9.D, §6.116b + §6.118):
//   - §6.116b (consumer drift): the gap-spacing calculation between
//     consecutive cards within a momento group used direct string
//     comparison on `entry.ora_ricalcolata || entry.ora_prevista`.
//     Post-CP3 ora_ricalcolata is ISO 'YYYY-MM-DDTHH:MM', so that mixed
//     ISO/HH:MM compare always returned !== when only one side had a
//     recalc. Now we extract HH:MM via the `entryHHMM` helper.
//   - §6.116a (REVERTED in §6.118): the first iteration introduced a
//     `todayDateStr={today}` prop pass to DoseCard so the cross-midnight
//     badge could gate on `entry.dateStr > todayDateStr`. CP browser
//     punto 2 showed the gate had inverted semantics — fired on dose-
//     naturali-di-domani and missed the §6.18 case. The Card now uses
//     `isCrossMidnightRecalc(entry)` directly, no prop needed.
//   - §6.119 (deferred): the underlying §6.18 visual mis-placement (a
//     recalc that crosses midnight still attaches to entry.dateStr=today
//     rather than getting bumped to tomorrow's plan slot) persists. The
//     badge is the UI mitigation; full fix scheduled post-9-A or 9-B.
// ============================================================

import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppContext } from '../../state/AppContext.jsx';
import { useTheme } from '../../hooks/useTheme.js';
import { useNow } from '../../hooks/useNow.js';
import { useAutoBeep } from '../../hooks/useAutoBeep.js';
import { useStickyOffset } from '../../hooks/useStickyOffset.js';
import { useToccoRipetuto } from '../../hooks/useToccoRipetuto.js';
import {
  selectCountersForDay,
  selectPromptEntry,
  selectImpostazione,
  selectAnchorEntry,
  // SENTINEL_S2B_IMPORT_OGGI
  selectDaRegistrare,
  selectEsitiFuoriPiano,
  // SENTINEL_RA_IMPORT_OGGI
  selectStatiCard,
  selectDosiCheAspettano,
  selectDoveTorna,
  selectPostiNelGiorno,
  NON_DA_PRENDERE,
} from '../../state/selectors.js';
import {
  groupEntriesByDayAndMomento,
  effHHMM,
  effectiveDateStr,
  tipoGiorno,
  formatDateLabel,
  formatDateLabelFrom,
  formatDuration,
} from '../../utils/uiState.js';
import { minutesToTime, parseIsoDateTime } from '../../utils/time.js';
import { resolveNow } from '../../utils/now.js';
import { playBeep } from '../../services/audio.js';
import { DoseCard } from './DoseCard.jsx';
import { DevTimeSlider } from './DevTimeSlider.jsx';
import { Badge } from '../shared/Badge.jsx';
import { IconCalendar } from '../shared/Icons.jsx';
import { AltroModal } from './modals/AltroModal.jsx';
import { SaltataModal } from './modals/SaltataModal.jsx';
import { SospesaModal } from './modals/SospesaModal.jsx';
import { RecuperoModal } from './modals/RecuperoModal.jsx';
import { UndoModal } from './modals/UndoModal.jsx';
// CP3 v3.0.0 Step 1 (par.6.169-171): empty states + preview giorno successivo.
import { selectFarmaciAttivi, selectProssimoGiornoConDosi, selectProssimaDoseFuoriPlan, selectFarmaciConDataInizioFutura, selectDataInizioTerapia } from '../../state/selectors.js';
import EmptyStateZeroFarmaci from './EmptyStateZeroFarmaci.jsx';
import PreviewBlock from './PreviewBlock.jsx';
import IndicatoreCoda from '../shared/IndicatoreCoda.jsx'; // SENTINEL_QMETOPA_IMPORT
import RigaCanale from '../shared/RigaCanale.jsx';
import {
  ORARIO_NON_RISOLVIBILE_ETICHETTA,
  DA_REGISTRARE_TITOLO,
  testoEtichettaCopia,
  testoVieneDopo,
  testoToccoRipetuto,
} from '../../utils/testi.js';
// SENTINEL_S2A_IMPORT_OGGI
import { ESITI, bloccaCard, offreRegistraConOra } from '../../domain/esitoRegistrazione.js';
import RimasteSulTelefono from './RimasteSulTelefono.jsx';
import FasciaCopia from './FasciaCopia.jsx';
import EsitiFuoriPiano from './EsitiFuoriPiano.jsx';

const IS_DEV = import.meta.env.DEV;

// 9-A §6.116b: extract effective HH:MM from a plan entry. Inlined here
// (also implemented file-scope inside utils/uiState.js as `effHHMM`) so
// OggiView can compare consecutive entries' visible times for the gap
// spacing rule (§6.29) without depending on the sort path inside
// groupEntriesByDayAndMomento.
function entryHHMM(entry) {
  if (entry.ora_ricalcolata) {
    return parseIsoDateTime(entry.ora_ricalcolata).hhmm;
  }
  return entry.ora_prevista;
}

// Inline CSS: keyframes consumed by DoseCard via className + inline style +
// slider thumb styling. Both animations are simple filter/shadow effects —
// no GPU layers, safe for the sticky header.
//
// 7d-2 CP7 (AMB-7d-2p3.G / §6.46+§G): promoted from top-level const to
// factory function so the :focus-visible ring can consume `t.focusRing`
// (light #3B82F6 / dark #60A5FA) instead of the 7d-1 hardcoded #3B82F6.
// The consumer memoises with useMemo([t]) so the string is rebuilt only
// when the tokens object identity changes (once per theme toggle).
function buildCss(t) {
  return `
  @keyframes scaduta-pulse {
    0%, 100% { box-shadow: 0 0 0 0 rgba(249, 115, 22, 0); }
    50%      { box-shadow: 0 0 0 4px rgba(249, 115, 22, 0.3); }
  }
  .animate-scaduta { animation: scaduta-pulse 2s ease-in-out infinite; }
  @keyframes flash-alert {
    0%   { filter: brightness(1); }
    15%  { filter: brightness(1.6); }
    30%  { filter: brightness(1); }
    45%  { filter: brightness(1.6); }
    60%  { filter: brightness(1); }
    75%  { filter: brightness(1.4); }
    100% { filter: brightness(1); }
  }
  .animate-flash { animation: flash-alert 1.5s ease-out; }
  input[type=range]::-webkit-slider-thumb {
    -webkit-appearance: none; width: 20px; height: 20px; border-radius: 50%;
    background: #2563EB; cursor: pointer; border: 2px solid white;
    box-shadow: 0 1px 3px rgba(0,0,0,0.3);
  }
  /* 7d-1 (AMB-7d-1.J clarification, extended in CP browser): visible focus
     ring for ANY focusable element in the app. Tailwind's base reset
     removes outline on buttons; without this rule the focus-trap from
     useModalA11y is active but invisible, which defeats the a11y goal.
     Initially scoped to [role=dialog]; CP browser 4 showed the ring is
     equally needed on tappable badges outside dialogs (e.g. gap
     TapBadge) — so the rule is now global. offset 3px + 2.5px width
     provides clear separation even from dashed/rounded badge borders.
     7d-2 CP7: colour now token-aware via t.focusRing — dark-mode lift to
     #60A5FA for better contrast against #15141A pageBg. */
  :focus-visible {
    outline: 2.5px solid ${t.focusRing};
    outline-offset: 3px;
    border-radius: 4px;
  }
`;
}

// ---------- SVG icon paths (1:1 mockup v5 theme toggle) ----------
const MOON_PATH = 'M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z';
const SUN_PATHS = 'M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42';

// 7d-1: CLOSED shape extended with triggerEl slot (AMB-7d-1.D).
const CLOSED = { open: false, entry: null, triggerEl: null };

// S2a: 'HH:MM' and 'YYYY-MM-DD' of the time frozen at the tap, read from
// its ISO form; null when it does not read.
function oraDaIso(iso) {
  const m = typeof iso === 'string' ? /T(\d{2}:\d{2})/.exec(iso) : null;
  return m ? m[1] : null;
}

function dataDaIso(iso) {
  const m = typeof iso === 'string' ? /^(\d{4}-\d{2}-\d{2})T/.exec(iso) : null;
  return m ? m[1] : null;
}

// ---------- main view ----------

export default function OggiView() {
  const { state, actions } = useAppContext();
  const { tokens: t, mode } = useTheme();
  const now = useNow();

  // Client of the reminder channel, step 4: the state of the channel is read
  // again at the entry of the view, never at intervals (Q-SYNC).
  useEffect(() => {
    actions?.leggiStatoCanale?.();
    // deps volutamente incomplete -- react-hooks non e installato in eslint.config.js
  }, []);

  // --- 7c-1 modal open-state (+ 7d-1 triggerEl for a11y focus restore) ---
  const [altroModal, setAltroModal] = useState(CLOSED);
  const [saltataModal, setSaltataModal] = useState(CLOSED);
  const [sospesaModal, setSospesaModal] = useState(CLOSED);
  const [undoModal, setUndoModal] = useState(CLOSED);

  // --- 7c-2 RecuperoModal shape: {entry, source, triggerEl?} | null.
  //     source='manual' (tap on gap badge, triggerEl present) vs
  //     source='auto' (from state.prompt, no triggerEl).
  //     Null means closed; a single instance serves both triggers.
  const [recuperoModal, setRecuperoModal] = useState(null);

  // --- CP11 §6.190 (Q-UX.8): dynamic sticky offset for the DATE
  //     SEPARATOR pill. containerRef is attached to the OggiView
  //     root wrapper; setHeaderEl is the callback ref attached to
  //     the sticky header. useStickyOffset writes `--sticky-offset`
  //     on the container; the DATE SEPARATOR reads it via
  //     `top-[var(--sticky-offset,149px)]`. The 149px fallback
  //     preserves §6.110 calibration if ResizeObserver is
  //     unavailable or the header has not yet measured.
  //     See useStickyOffset.js for the §6.107 anti-pattern
  //     rationale (callback ref vs useRef + useEffect dep=[]).
  const containerRef = useRef(null);
  const setHeaderEl = useStickyOffset(containerRef);

  // --- memoised derivations (hooks-before-returns rule) ---

  const today = now.dateStr;

  const todayEntries = useMemo(
    () => state.plan.filter((e) => e.dateStr === today),
    [state.plan, today]
  );

  // CP3 v3.0.0 Step 1 (par.6.171): preview giorno successivo se oggi vuoto.
  // Returns null when farmaci_attivi.length===0 OR plan ha 0 entries future.
  const proxData = useMemo(
    () => selectProssimoGiornoConDosi(state, today),
    [state.farmaci, state.plan, today]
  );

  // CP3-bis Sessione 11-quater (par.6.207 re-design Opzione A): hint
  // "Piano disponibile dal..." quando TUTTI i farmaci attivi hanno
  // data_inizio futura (piano non ancora iniziato). dataInizioMin
  // strict > today garantisce skip quando piano e' in corso.
  const farmaciFuturi = useMemo(
    () => selectFarmaciConDataInizioFutura(state, today),
    [state.farmaci, today]
  );
  const dataInizioMin = useMemo(
    () => selectDataInizioTerapia(state),
    [state.farmaci]
  );

  // S2a: a dose whose card is blocked by an outcome is not "da prendere",
  // so it neither beeps nor flashes at its time.
  const esiti = state.esiti;
  const todayEntriesDaPrendere = useMemo(
    () => todayEntries.filter((e) => !bloccaCard(esiti?.[e.key])),
    [todayEntries, esiti]
  );

  // Auto-beep on dose crossings. Returns the Set of flashing entry keys
  // read by DoseCard via the `isFlashing` prop.
  const flashingKeys = useAutoBeep(todayEntriesDaPrendere, now, playBeep);

  // The one classification of the cards (utils/uiState.js statoCard), at the
  // instant of `now`: T + n in real minutes, and the prese already declared
  // (decision 3 of 2026-12-30). The sections, the cards and the recupero that
  // opens by itself read the same answer.
  const statiCard = selectStatiCard(state, now.date);
  // SENTINEL_RA_ASPETTANO -- decision 7: the doses still to come that have no
  // PRESA, each with the dose it comes after.
  const aspettano = selectDosiCheAspettano(state, now.date);

  // SENTINEL_RA_TOCCHI_OGGI -- the taps that keep coming on the same point,
  // for the whole view and its sheets.
  const tocchi = useToccoRipetuto({ inCorso: (key) => esiti?.[key]?.esito === ESITI.IN_CORSO });

  // SENTINEL_S2B_UN_POSTO_SOLO
  // S2b, condition 5: the doses past T + n go to "Da registrare" at the top,
  // and a dose is in one place only -- there, or at its hour.
  const daRegistrare = selectDaRegistrare(state, now.date);
  const chiaviDaRegistrare = new Set(daRegistrare.map((e) => e.key));
  const fuoriPiano = selectEsitiFuoriPiano(state);
  const pianoAllaSuaOra = state.plan.filter((e) => !chiaviDaRegistrare.has(e.key));
  const groupedDays = groupEntriesByDayAndMomento(pianoAllaSuaOra);
  const posti = selectPostiNelGiorno(state);

  // SENTINEL_FO_CARD_DI_IERI -- choice 3 A of 2026-12-31: with no dose today the cards of
  // yesterday stay, above the next therapy. One of last evening may still be to take.
  const giorni = todayEntries.length > 0 ? groupedDays : groupedDays.filter((day) => day.dateStr <= today);

  // SENTINEL_QV_CON_PRESA -- decision 3 of 2027-01-01: with no dose today, the box that
  // says so is not shown while one of those cards has PRESA. The conditions of DoseCard.
  const conPresa = (entry) =>
    !NON_DA_PRENDERE.includes(statiCard.get(entry.key)) && !aspettano.has(entry.key) &&
    entry.orario_non_risolvibile !== true && entry.ora_prevista != null;
  const qualcunaDaPrendere = giorni.some((day) => day.groups.some((g) => g.entries.some(conPresa)));

  const counters = useMemo(
    () => selectCountersForDay(state, today, now.date),
    [state, today, now.date]
  );

  // 7d-2 CP7 (AMB-7d-2p3.G / §6.46+§G): theme-aware CSS string. Rebuilt
  // only when the tokens object identity changes (once per theme toggle)
  // so the :focus-visible ring colour follows t.focusRing without paying
  // the cost of string interpolation on every render.
  const cssString = useMemo(() => buildCss(t), [t]);

  // 7c-2 (AMB-7c-2.C): auto-prompt hook. When the domain raises a
  // gap_recovery prompt via state.prompt and no other modal is currently
  // open, hydrate RecuperoModal with source='auto'. Any open modal
  // suspends this effect; closing that modal (transitioning back to
  // all-closed) re-runs the effect via dep tracking and opens the
  // auto-prompt if state.prompt is still set.
  //
  // Null-entry gate (documented contract of selectPromptEntry):
  //   if the prompt's entryKey no longer resolves to a plan entry
  //   (stale pointer after plan refresh, defensive malformed payload),
  //   this effect is a no-op. state.prompt remains set — the user's
  //   fallback is the manual tap on the gap badge (or the next commit
  //   overwriting the prompt per §6.48 ephemeral behaviour).
  useEffect(() => {
    if (
      altroModal.open ||
      saltataModal.open ||
      sospesaModal.open ||
      undoModal.open ||
      recuperoModal ||
      state.prompt?.kind !== 'gap_recovery'
    ) return;
    const entry = selectPromptEntry(state);
    if (!entry) return;
    // SENTINEL_S2B_NIENTE_RECUPERO_OLTRE_TN
    // S2b, condition 5: a dose to register -- past T + n, or because of another
    // presa (decision 3 of 2026-12-30) -- is no longer proposed "da
    // recuperare", and neither is one with its card blocked by an outcome. The
    // prompt raised on it is set aside, and nothing opens.
    if (['da_registrare', 'bloccata'].includes(statiCard.get(entry.key))) {
      actions.dismissPrompt();
      return;
    }
    // Auto-open has no trigger element (opened by state transition, not tap).
    setRecuperoModal({ entry, source: 'auto', triggerEl: null });
  }, [
    state.prompt,
    state.plan,
    altroModal.open,
    saltataModal.open,
    sospesaModal.open,
    undoModal.open,
    recuperoModal,
  ]);

  // CP2 Sessione 11-bis (par.6.206) -- scroll-to-anchor on ready + rollover.
  //
  // AMB-10.A: anchor priority composita via selectAnchorEntry (getCardState
  //   runtime, par.6.118 empirically validated par.22.54).
  // AMB-10.B: trigger discreti su [state.status, today] -- mount + ready
  //   transition + rollover mezzanotte. NO re-fire su useNow tick (render
  //   frequenti via tick non triggerano l'effect grazie a deps discrete).
  // AMB-10.C: fallback scroll-to-top quando anchor null.
  // AMB-10.D: behavior 'auto' instant (mobile-first, no jank cross-day).
  // AMB-10.E: compose scrollIntoView + scrollBy --sticky-offset compensation.
  //
  // requestAnimationFrame defers 1 frame post-render to ensure DoseCard
  // mounted before querySelector (CP2-SUB-2 ratified). Sticky offset read
  // from containerRef CSS var (CP2-SUB-1 ratified, matching useStickyOffset
  // par.6.190 setter target), fallback '149' matching the Tailwind arbitrary
  // value top-[var(--sticky-offset,149px)] on DATE SEPARATOR pill.
  //
  // NOTE: rollover mezzanotte (today change) interrupts a manual scroll the
  // user might be doing at 23:59. Caso raro accettato (AMB-10.B trigger
  // discreti, par.22.53 risk-note 4).
  useEffect(() => {
    if (state.status !== 'ready') return;
    // SENTINEL_S2B_PARTE_DALL_ALTO
    // S2b, decision 1: at the opening the doses past T + n come first. With
    // a section at the top -- "Da registrare", the outcomes out of the plan,
    // or the band of the copy -- the view starts from the top.
    const inCima =
      selectDaRegistrare(state, now.date).length > 0 ||
      selectEsitiFuoriPiano(state).length > 0 ||
      state.senzaCollegamento === true;
    const anchor = inCima ? null : selectAnchorEntry(state, now.date);
    if (!anchor) {
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-entry-key="${anchor.key}"]`);
      if (!el) return;
      el.scrollIntoView({ block: 'start', behavior: 'auto' });
      const stickyOffsetPx = parseInt(
        getComputedStyle(containerRef.current ?? document.body)
          .getPropertyValue('--sticky-offset') || '149',
        10,
      );
      window.scrollBy(0, -(stickyOffsetPx + 8));
    });
    // CP2-SUB-3 ratified: deps intentionally discrete per AMB-10.B; reading
    // state/now inside is correct (closure captures latest values at trigger).
    // deps volutamente incomplete -- react-hooks non e installato in eslint.config.js
  }, [state.status, today]);

  // --- loading / error branches ---

  if (state.status === 'idle') {
    return (
      <div
        className="min-h-screen flex items-center justify-center p-8 text-center"
        style={{ color: t.textSecondary }}
      >
        Caricamento…
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="min-h-screen flex items-center justify-center p-8 text-center">
        <div>
          <p className="mb-4" style={{ color: t.modalAlertTx }}>
            Errore: {state.error?.message || 'inizializzazione fallita'}
          </p>
          <button
            onClick={() => actions.init()}
            className="px-4 py-2 rounded-lg font-medium"
            style={{
              background: t.blueBg,
              color: t.blueTx,
              border: `1px solid ${t.blueBd}`,
            }}
          >
            Riprova
          </button>
        </div>
      </div>
    );
  }

  // --- ready: full layout ---

  // Theme toggle cycle: auto → dark → light → auto (AMB-7b.K).
  const nextMode = mode === 'auto' ? 'dark' : mode === 'dark' ? 'light' : 'auto';
  const onToggleTheme = () => actions.setSetting('tema', nextMode);

  const profileName = state.profiloAttivo?.nome_profilo ?? '';
  const dateLabel = now.date.toLocaleDateString('it-IT', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  const subtitle = profileName ? `${dateLabel} · ${profileName}` : dateLabel;

  // --- 7c-1 modal handlers (fire-and-forget: thunks update state) ---
  const closeAltro    = () => setAltroModal(CLOSED);
  const closeSaltata  = () => setSaltataModal(CLOSED);
  const closeSospesa  = () => setSospesaModal(CLOSED);
  const closeUndo     = () => setUndoModal(CLOSED);

  // 7c-2 (AMB-7c-2.E + F): close RecuperoModal.
  //   source='auto'                      → dismissPrompt (always)
  //   source='manual', same target entry → dismissPrompt (prompt satisfied, F)
  //   source='manual', other entry       → no dismiss (prompt left pending)
  // dispatch is idempotent: dismissPrompt on already-null prompt is a no-op.
  // apply/reset paths are handled by the commit chain (§6.48) — this branch
  // only runs on overlay/close-button dismissal.
  const closeRecupero = () => {
    if (recuperoModal) {
      const { source, entry } = recuperoModal;
      if (source === 'auto') {
        actions.dismissPrompt();
      } else if (entry?.key === state.prompt?.entryKey) {
        actions.dismissPrompt();
      }
    }
    setRecuperoModal(null);
  };

  // CP1b CP3 (AMB-11.A.10/11): header greeting "Ciao [nome]" with defensive
  // fallback "Ciao!" when nome_utente is unset (variant B, §6.NN).
  const nomeUtente = selectImpostazione(state, 'nome_utente');
  const greeting = nomeUtente ? `Ciao ${nomeUtente}` : 'Ciao!';

  // S2a and decision 13: the day and the hour of the tap of a presa "non
  // registrata", chosen and visible on the clock that redoes it.
  const inizialeDalTocco = (es) => {
    const dateStr = dataDaIso(es?.ora_tocco);
    const hhmm = oraDaIso(es?.ora_tocco);
    return dateStr && hhmm ? { dateStr, hhmm } : null;
  };
  // The "now" of the clock, checked again at the tap of its confirmation.
  const adessoOrologio = () => resolveNow(state, new Date()).date;

  // S2b, choice 5 A: "Registra" opens the sheet of Altro with its three
  // choices. For a presa "non registrata" past T + n the clock starts from the
  // tap (decision 13), and redoing it takes the road of "Correggi a presa".
  const apriRegistra = (en, el) => {
    const es = esiti?.[en.key] ?? null;
    const presaNonRegistrata = offreRegistraConOra(es);
    setAltroModal({
      open: true,
      entry: en,
      triggerEl: el,
      iniziale: presaNonRegistrata ? inizialeDalTocco(es) : null,
      viaStrada: presaNonRegistrata,
    });
  };

  // Choice 3 A and change f: why a card has no PRESA. The day is said when the
  // dose it comes after is on another day than the card.
  const rigaAttesa = (entry) => {
    const prima = aspettano.get(entry.key);
    if (!prima) return null;
    const giorno = effectiveDateStr(prima);
    return testoVieneDopo({
      hhmm: effHHMM(prima),
      altroGiorno: giorno !== effectiveDateStr(entry),
      tipo: tipoGiorno(giorno, today),
      dateStr: giorno,
    });
  };

  const renderCard = (entry, statoVisivo, bucketDateStr) => (
    <DoseCard
      entry={entry}
      bucketDateStr={bucketDateStr}
      state={statoVisivo}
      posto={posti.get(entry.key)}
      attesa={rigaAttesa(entry)}
      avvisoTocco={tocchi.avviso === entry.key ? testoToccoRipetuto(entry.farmaco.nome) : null}
      esito={esiti?.[entry.key] ?? null}
      etichettaCopia={statoVisivo === 'copia' ? testoEtichettaCopia(state.etaCopia) : null}
      onRegistra={apriRegistra}
      onRegistraConOra={(en, es, el) =>
        setAltroModal({
          open: true,
          entry: en,
          triggerEl: el,
          soloOra: true,
          iniziale: inizialeDalTocco(es),
          viaStrada: true,
        })
      }
      onHoLetto={(en) => actions.hoLetto(en.key)}
      isFlashing={flashingKeys.has(entry.key)}
      onPresa={() => actions.presa(entry.key)}
      onUndoTap={(en, el) => setUndoModal({ open: true, entry: en, triggerEl: el })}
      // 7d-1: modal-opening handlers now capture the
      // trigger element (e.currentTarget) so
      // useModalA11y can restore focus to it on close.
      onAltro={(en, el) => setAltroModal({ open: true, entry: en, triggerEl: el })}
      onSaltataTap={(en, el) => setSaltataModal({ open: true, entry: en, triggerEl: el })}
      onSospesaTap={(en, el) => setSospesaModal({ open: true, entry: en, triggerEl: el })}
      onGapTap={(en, el) => setRecuperoModal({ entry: en, source: 'manual', triggerEl: el })}
    />
  );

  const renderGiorno = (day) => (
    <div key={day.dateStr}>
      {/* DATE SEPARATOR — 7d-1 sticky pill (AMB-7d-1.H / §6.34+§6.44).
          Replaces the 7b-1 "line · label · line" layout: line dashes
          don't read well pinned; a full-width pill with icon +
          label + strong bg reads instantly while scrolling.
          `top-[149px]` recalibrated in 8d-C (§6.110) after 8d-B
          (§6.107) rolled back the dynamic ResizeObserver approach
          (scroll lock regression + CSS var never set due to
          early-return idle->ready). 149px = header measured
          post-mount in 8d-B browser DevTools; static calibration
          accepts residual gap if header layout reflows. Closes
          §6.96. */}
      <div
        className="sticky top-[var(--sticky-offset,149px)] z-20 my-4 py-1.5 px-3 rounded-md flex items-center justify-center gap-2"
        style={{
          background: t.dateSepBgStrong,
          boxShadow: '0 1px 2px rgba(0,0,0,0.1)',
        }}
      >
        <IconCalendar color={t.dateSepTx} size={12} />
        <span
          className="text-xs font-bold uppercase tracking-wider"
          style={{ color: t.dateSepTx }}
        >
          {formatDateLabel(day.dateStr, today)}
        </span>
      </div>

      {/* MOMENTO GROUPS */}
      {day.groups.map((group, gIdx) => (
        <div key={`${day.dateStr}-g${gIdx}`} className="mb-3">
          <div
            className="text-xs font-semibold uppercase tracking-wider mb-2 mt-3 px-1"
            style={{ color: t.textSecondary }}
          >
            {group.primaOra == null
              ? ORARIO_NON_RISOLVIBILE_ETICHETTA.toUpperCase()
              : `ORE ${group.primaOra}`}
            {group.descrizioneMomento
              ? ` — ${group.descrizioneMomento.toUpperCase()}`
              : ''}
          </div>
          {group.entries.map((entry, eIdx) => {
            // Gap +12px on time change within the same momento (§6.29).
            // 9-A §6.116b: extract HH:MM via entryHHMM helper —
            // ora_ricalcolata is now ISO 'YYYY-MM-DDTHH:MM' (CP3),
            // so direct string compare across mixed ISO/HH:MM
            // values would always return !== when only one side
            // had a recalc.
            const thisTime = entryHHMM(entry);
            const prevEntry = eIdx > 0 ? group.entries[eIdx - 1] : null;
            const prevTime = prevEntry ? entryHHMM(prevEntry) : null;
            const needsGap = prevTime !== null && thisTime !== prevTime;
            const marginTop = eIdx === 0 ? 0 : needsGap ? 12 : 4;
            // S2b: the one classification of the cards. A card
            // blocked by an outcome keeps a neutral look, never
            // "in ritardo" or "prossima": it is not da prendere (S2a).
            const classe = statiCard.get(entry.key);
            const statoVisivo = classe === 'bloccata' ? 'in_attesa' : classe;
            return (
              <div key={entry.key} style={{ marginTop }}>
                {renderCard(entry, statoVisivo, day.dateStr)}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );

  return (
    <div {...tocchi.gestori}>
      <style>{cssString}</style>
      <div ref={containerRef} className="min-h-screen pb-24" style={{ maxWidth: 430, margin: '0 auto' }}>
        {/* HEADER */}
        <div
          ref={setHeaderEl}
          className="sticky top-0 z-30 px-4 pt-4 pb-3 transition-colors duration-200"
          style={{ background: t.headerBg, borderBottom: `1px solid ${t.headerBorder}` }}
        >
          <div className="flex items-center justify-between mb-2.5">
            <div className="min-w-0">
              <h1
                className="text-lg font-bold truncate"
                style={{ color: t.textPrimary, letterSpacing: '-0.02em' }}
              >
                PharmaTimer
              </h1>
              <p className="text-xs truncate" style={{ color: t.textSecondary }}>
                {greeting} · {subtitle}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                onClick={onToggleTheme}
                aria-label={`Cambia tema (attuale: ${mode})`}
                className="w-8 h-8 rounded-full flex items-center justify-center"
                style={{ background: t.grayBg }}
              >
                {mode === 'auto' ? (
                  // Half-filled circle = standard OS/system "auto theme" glyph
                  // (macOS / iOS settings pattern). Distinct from both moon and
                  // sun so the three cycle states remain visually unambiguous.
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                    stroke={t.textSecondary} strokeWidth="2"
                    strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 3 A9 9 0 0 1 12 21 Z"
                      fill={t.textSecondary} stroke="none" />
                  </svg>
                ) : mode === 'dark' ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                    stroke={t.textSecondary} strokeWidth="2"
                    strokeLinecap="round" strokeLinejoin="round">
                    <path d={MOON_PATH} />
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                    stroke={t.textSecondary} strokeWidth="2"
                    strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="5" />
                    <path d={SUN_PATHS} />
                  </svg>
                )}
              </button>
              <span
                className="text-2xl font-bold"
                style={{ color: t.textPrimary, fontVariantNumeric: 'tabular-nums' }}
              >
                {now.hhmm}
              </span>
            </div>
          </div>

          {/* SENTINEL_QMETOPA_OGGI -- Q-ROSONE-8=A: lo indicatore e riga
              propria DOPO i COUNTERS e PRIMA del DevTimeSlider; accanto a
              cinque numeri che contano DOSI un sesto che conta
              REGISTRAZIONI si leggerebbe come il sesto della serie, che e
              M3 sulla superficie.
              Q-METOPA-4=A: mb-2.5 MIGRA dal div COUNTERS al wrapper, cosi
              il ritmo verso il basso resta 10px in ogni stato e in DEV
              come in produzione, mentre la spaziatura interna e gap-2 e
              MAI un margine: a coda null lo indicatore rende null, il gap
              non nasce e costa altezza ZERO. */}
          <div className="flex flex-col gap-2 mb-2.5">
          {/* COUNTERS */}
          <div className="flex items-center gap-2 flex-wrap">
            <Badge
              label={`${counters.presi} presi`}
              bg={t.greenBg} text={t.greenTx} border={t.greenBg}
            />
            {counters.saltate > 0 && (
              <Badge
                label={`${counters.saltate} saltati`}
                bg={t.redBg} text={t.redTx} border={t.redBg}
              />
            )}
            {counters.sospese > 0 && (
              <Badge
                label={`${counters.sospese} sospesi`}
                bg={t.sospesaBg} text={t.sospesaTx} border={t.sospesaBg}
              />
            )}
            {counters.inRitardo > 0 && (
              <Badge
                label={`⏰ ${counters.inRitardo} in ritardo`}
                bg={t.inRitardoBg} text={t.inRitardoTx} border={t.inRitardoBd}
              />
            )}
            {counters.prossimoIn !== null && counters.prossimoIn >= 0 && (
              <Badge
                label={`tra ${formatDuration(counters.prossimoIn)}`}
                bg={t.amberBg} text={t.amberTx} border={t.amberBg}
              />
            )}
            <Badge
              label={`${counters.restanti} restanti`}
              bg={t.grayBg} text={t.grayTx} border={t.grayBg}
            />
          </div>
          <IndicatoreCoda />
          <RigaCanale />
          </div>

          {/* DEV SLIDER — guarded here, not inside the component (AMB-7b.J) */}
          {IS_DEV && (
            <DevTimeSlider
              minutes={now.minutes}
              onMinutesChange={(v) => actions.setSimulatedNow(minutesToTime(v))}
            />
          )}
        </div>

        {/* MULTI-DAY CARDS */}
        <div className="px-4 mt-1">
          {/* SENTINEL_S2A_RIMASTE_IN_CIMA -- decision 11, choice 4 A: the
              registrations left by the old queue, at the top, only when
              there are some. Nothing leaves without a tap. */}
          {/* SENTINEL_S2B_IN_CIMA -- the band of the copy, the left
              registrations of S2a, the doses to register, the outcomes out
              of the plan; then the days. */}
          <FasciaCopia />
          {Array.isArray(state.rimaste) && state.rimaste.length > 0 && <RimasteSulTelefono />}
          {daRegistrare.length > 0 && (
            <div className="mb-3" data-testid="sezione-da-registrare">
              <div
                className="text-xs font-bold uppercase tracking-wider mb-2 mt-3 px-1"
                style={{ color: t.cardBorder.da_registrare }}
              >
                {DA_REGISTRARE_TITOLO}
              </div>
              {daRegistrare.map((entry, i) => (
                <div key={entry.key} style={{ marginTop: i === 0 ? 0 : 4 }}>
                  {renderCard(entry, 'da_registrare', entry.dateStr)}
                </div>
              ))}
            </div>
          )}
          {fuoriPiano.length > 0 && <EsitiFuoriPiano oggiStr={today} adesso={adessoOrologio} />}
          {giorni.map(renderGiorno)}
          {todayEntries.length === 0 && (
            // CP3-bis Sessione 11-quater (par.6.207 Opzione A): quaternario
            // lineare. L2-NEW PianoFuturoEmptyState PRECEDE L2-OLD
            // PreviewBlock per coprire il caso "piano non ancora iniziato"
            // (tutti i farmaci attivi hanno data_inizio > today). Quando
            // piano e' in corso, dataInizioMin <= today -> L2-NEW skipped
            // e PreviewBlock prevale (parity CP3 originale par.6.169-171).
            selectFarmaciAttivi(state).length === 0 ? (
              <EmptyStateZeroFarmaci />
            ) : (farmaciFuturi.length > 0 && dataInizioMin != null && dataInizioMin > today) ? (
              <PianoFuturoEmptyState farmaciFuturi={farmaciFuturi} today={today} theme={t} />
            ) : proxData ? (
              <PreviewBlock proxData={proxData} />
            ) : qualcunaDaPrendere ? null : (
              <NoDosesEmptyState state={state} today={today} theme={t} />
            )
          )}
        </div>
      </div>

      {/* 7c-1 MODALS (mounted after the main layout, outside the scrolling area) */}
      {/* 7d-1: each modal receives `triggerRef` as a synthetic { current: el }
           object so useModalA11y can restore focus to the opener. */}
      {altroModal.open && (
        <AltroModal
          entry={altroModal.entry}
          todayStr={today}
          triggerRef={{ current: altroModal.triggerEl }}
          // SENTINEL_RA_FOGLI_SENZA_PRESA -- decision 7, here and in the sheet
          // of a saltata: no "L'ho presa alle..." on a dose that comes after
          // another.
          senzaPresa={aspettano.has(altroModal.entry?.key)}
          onSaltata={(en) => actions.salta(en.key)}
          onSospesa={(en) => actions.sospendi(en.key)}
          // SENTINEL_S2A_REGISTRA_CON_ORA
          // S2a, choice 3 A, and decision 13: after "non registrata" or
          // "rifiutata" of a presa the clock opens on the day and the time
          // frozen at the tap (M3): a new gesture the person confirms. Since
          // S2b it takes the road of "Correggi a presa" (answer to F1): the
          // dose may still be saltata on the Mini.
          soloOra={altroModal.soloOra === true}
          iniziale={altroModal.iniziale ?? null}
          adesso={adessoOrologio}
          onSetTime={(en, scelta) =>
            altroModal.viaStrada === true
              ? actions.correggiAPresa(en.key, scelta)
              : actions.presa(en.key, scelta)
          }
          onClose={closeAltro}
        />
      )}
      {saltataModal.open && (
        <SaltataModal
          entry={saltataModal.entry}
          todayStr={today}
          triggerRef={{ current: saltataModal.triggerEl }}
          senzaPresa={aspettano.has(saltataModal.entry?.key)}
          adesso={adessoOrologio}
          onCambiaInSospesa={(en) => actions.ripristina(en.key, 'sospesa')}
          // SENTINEL_S2B_CORREGGI_DAL_FOGLIO -- decision 22: the road the Mini
          // accepts, reread, /undo, /presa.
          onSetTime={(en, scelta) => actions.correggiAPresa(en.key, scelta)}
          onClose={closeSaltata}
        />
      )}
      {sospesaModal.open && (
        <SospesaModal
          entry={sospesaModal.entry}
          triggerRef={{ current: sospesaModal.triggerEl }}
          onRipristina={(en) => actions.ripristina(en.key, 'attiva')}
          onClose={closeSospesa}
        />
      )}
      {undoModal.open && (
        <UndoModal
          entry={undoModal.entry}
          oggiStr={today}
          dove={selectDoveTorna(state, undoModal.entry?.key, now.date)}
          esito={esiti?.[undoModal.entry?.key] ?? null}
          triggerRef={{ current: undoModal.triggerEl }}
          // SENTINEL_RA_ANNULLA_QUELLA -- the dose of the card that was tapped,
          // never "the last one" (decision 8 of 2026-12-30).
          onConfirm={(en) => actions.annullaAssunzione(en.key)}
          onClose={closeUndo}
        />
      )}
      {recuperoModal && (
        <RecuperoModal
          entry={recuperoModal.entry}
          // Manual opens pass triggerRef; auto opens pass null (no opener).
          // Both pass fallbackEntryKey — belt-and-suspenders:
          // - auto: primary restore path via [data-entry-key] → body
          // - manual: safety net if TapBadge doesn't forward the native event
          //   (shared component, see DoseCard.test.jsx rationale)
          triggerRef={recuperoModal.triggerEl ? { current: recuperoModal.triggerEl } : null}
          fallbackEntryKey={recuperoModal.entry?.key ?? null}
          onApply={(en, rec) => actions.recupero(en.key, rec)}
          onReset={(en) => actions.recupero(en.key, 0)}
          onClose={closeRecupero}
        />
      )}
    </div>
  );
}


// ============================================================
// CP10 v3.0.0 Step 2 (§6.188 + sub-AMB 13.d §22.43):
// NoDosesEmptyState — wrapper per il leaf finale del ternario empty
// state in OggiView. Quando il branch raggiunge questa foglia (no
// farmaci preview Q-UX.4 plan-based), interroga
// selectProssimaDoseFuoriPlan: se trova una prossima dose fuori plan
// (caso Q-UX.13 — extended off-day o standard data_inizio futura
// oltre il plan window) renderizza il copy ratificato §22.42; altrimenti
// fallback al generico "Nessuna dose programmata."
//
// Componente inline (non file separato) per evitare nuovo test surface
// e per coerenza col pattern PreviewBlock che, pur essendo file
// separato, e' consumato unicamente qui.
// ============================================================
function NoDosesEmptyState({ state, today, theme: t }) {
  const prossima = selectProssimaDoseFuoriPlan(state, today);
  if (prossima) {
    const { dateStr, oraPrevista, farmaco } = prossima;
    return (
      <div className="text-center mt-8 px-4">
        <p className="text-base mb-3" style={{ color: t.textSecondary }}>
          📅 Oggi nessuna assunzione programmata.
        </p>
        <p className="text-sm mb-1" style={{ color: t.textSecondary }}>
          Prossima dose:
        </p>
        <p
          className="text-base font-semibold"
          style={{ color: t.textPrimary }}
        >
          {formatDateLabel(dateStr, today)} alle {oraPrevista}
        </p>
        <p
          className="text-base font-medium"
          style={{ color: t.textPrimary }}
        >
          {farmaco.nome}
        </p>
      </div>
    );
  }
  return (
    <p className="text-center text-sm mt-8" style={{ color: t.textSecondary }}>
      Nessuna dose programmata.
    </p>
  );
}

// ============================================================
// CP3-bis Sessione 11-quater (par.6.207 Opzione A) -- PianoFuturoEmptyState
// inline. Visualizza l'hint "Piano disponibile dal..." quando il ternario
// OggiView lo raggiunge (L2-NEW: tutti i farmaci attivi hanno data_inizio
// > today). Renderizza solo il gruppo earliest (farmaciFuturi[0]),
// alfabetico it-IT garantito dal selector selectFarmaciConDataInizioFutura.
// Componente inline (non file separato) per coerenza col pattern locale
// di NoDosesEmptyState.
// ============================================================
function PianoFuturoEmptyState({ farmaciFuturi, today, theme: t }) {
  const earliest = farmaciFuturi[0];
  if (!earliest) return null;
  return (
    <div className="text-center mt-8 px-4" data-testid="empty-state-piano-futuro">
      <p className="text-base mb-3" style={{ color: t.textSecondary }}>
        📅 Piano disponibile {formatDateLabelFrom(earliest.data_inizio, today)}
      </p>
      <ul className="text-sm" style={{ color: t.textPrimary }}>
        {earliest.farmaci.map((f) => (
          <li key={f.id}>{f.nome}</li>
        ))}
      </ul>
    </div>
  );
}
