// ============================================================
// AltroModal — "Altro" action sheet for a pending dose.
//
// Opens from the ALTRO pill on a DoseCard in state 'prevista' | 'ricalcolata'.
// Offers three actions:
//   1. Saltata   → thunk `salta(entryKey)` (no override)
//   2. Sospesa   → thunk `sospendi(entryKey)`
//   3. L'ho presa alle...  → the one clock (OrologioPresa, S2b) → the caller's
//        `onSetTime(entry, { dataEffettiva, oraEffettiva })`
//
// 1:1 port of `AltroModal` from pharmatimer_oggi_v5.jsx (lines 570-645),
// femminine rename (isPreso→isPresa dropped here: not applicable). The
// AMB-7c-1.I cross-day hint is gone with S2b: the clock names the day on its
// own buttons, "Ieri" and "Oggi" with their date (decision 18).
//
// Theme source: useTheme() from AppContext (AMB-7a.C), NOT a prop.
// Close pattern: overlay-click (outer div onClick where target===currentTarget)
// + explicit close button in the header.
//
// 7d-1 update (AMB-7d-1.C/D/F/J): a11y via `useModalA11y` — focus trap on
// mount, Escape-to-close, restore focus to `triggerRef.current` at deactivate.
// `role="dialog"` + `aria-modal="true"` + `aria-labelledby` applied to the
// sheet (inner container) via `modalProps`. Overlay div no longer carries
// role/aria-label. New optional `triggerRef` prop captured by OggiView.
//
// AMB-7c-1.C / AMB-7c-1.D / AMB-7c-1.I / AMB-7d-1.C-F / Changelog §11.
// ============================================================

import { useState } from 'react';
import { useTheme } from '../../../hooks/useTheme.js';
import { useModalA11y } from '../../../hooks/useModalA11y.js';
import { IconX, IconClock, IconPause } from '../../shared/Icons.jsx';
import { effHHMM } from '../../../utils/uiState.js';
import { OrologioPresa } from './OrologioPresa.jsx';

const LABEL_ID = 'altro-modal-title';

/**
 * @param {{
 *   entry: import('../../../domain/types.js').PlanEntry | null,
 *   todayStr: string,
 *   onSaltata: (entry: import('../../../domain/types.js').PlanEntry) => void,
 *   onSospesa: (entry: import('../../../domain/types.js').PlanEntry) => void,
 *   onSetTime: (entry: import('../../../domain/types.js').PlanEntry,
 *     scelta: {dataEffettiva: string, oraEffettiva: string}) => void,
 *   onClose: () => void,
 *   triggerRef?: { current: HTMLElement | null } | null,
 *   soloOra?: boolean,
 *   iniziale?: {dateStr: string, hhmm: string} | null,
 *   adesso?: () => Date,
 *   senzaPresa?: boolean,
 * }} props
 *
 * S2b: "L'ho presa alle..." opens the one clock (OrologioPresa), with
 * nothing chosen (decision 21) -- the day too (decision 18) -- and hands the
 * chosen day and hour to `onSetTime`.
 *
 * S2a, choice 3 A, and decision 13: `soloOra` opens straight on the clock
 * ("Registra con l'ora" after a presa not registered or refused), with
 * `iniziale` the day and the hour of the tap, chosen and visible. "Indietro"
 * closes.
 *
 * Decision 7 of 2026-12-30: `senzaPresa` leaves "L'ho presa alle..." out, for a
 * dose still to come while a dose of the same farmaco comes first. It never
 * touches `soloOra`: a declared presa can always be registered again (M2).
 */
export function AltroModal({
  entry,
  todayStr,
  onSaltata,
  onSospesa,
  onSetTime,
  onClose,
  triggerRef = null,
  soloOra = false,
  iniziale = null,
  adesso = undefined,
  senzaPresa = false,
}) {
  const { tokens: t } = useTheme();
  const [mode, setMode] = useState(soloOra ? 'timepick' : 'choose');

  const { containerRef, modalProps } = useModalA11y({
    isOpen: !!entry,
    onClose,
    labelId: LABEL_ID,
    triggerRef,
  });

  if (!entry) return null;
  const f = entry.farmaco;

  return (
    <div
      data-testid="altro-modal"
      data-tocco-dose={entry.key}
      className="fixed inset-0 z-50 flex items-end justify-center"
      style={{ background: t.modalOverlay }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={containerRef}
        {...modalProps}
        className="w-full max-w-md rounded-t-2xl p-5 pb-8"
        style={{ background: t.modalBg }}
      >
        <div className="flex items-center justify-between mb-4">
          <h3 id={LABEL_ID} className="font-bold text-base" style={{ color: t.textPrimary }}>
            {f.nome}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi"
            className="w-8 h-8 flex items-center justify-center rounded-full"
            style={{ background: t.modalCloseBtn }}
          >
            <IconX color={t.textSecondary} size={14} />
          </button>
        </div>

        <p className="text-xs mb-4" style={{ color: t.textSecondary }}>
          Dose prevista alle {effHHMM(entry)}
        </p>

        {mode === 'choose' ? (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => { onSaltata(entry); onClose(); }}
              data-tocco="registra"
              className="w-full py-3 rounded-xl text-sm font-semibold transition-all active:scale-95 flex items-center gap-3 px-4"
              style={{ background: t.redBg, color: t.redTx, border: `1px solid ${t.red}30` }}
            >
              <IconX color={t.redTx} />
              <div className="text-left">
                <div>Saltata (dimenticata)</div>
                <div className="text-xs font-normal opacity-70 mt-0.5">
                  {f.tipo_frequenza === 'intervallo'
                    ? 'Il ritardo si propaga alla dose successiva'
                    : 'La dose risulterà non assunta'}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => { onSospesa(entry); onClose(); }}
              data-tocco="registra"
              className="w-full py-3 rounded-xl text-sm font-semibold transition-all active:scale-95 flex items-center gap-3 px-4"
              style={{ background: t.sospesaBg, color: t.textSecondary, border: `1px solid ${t.sospesaBd}` }}
            >
              <IconPause color={t.textSecondary} />
              <div className="text-left">
                <div>Sospesa (intenzionale)</div>
                <div className="text-xs font-normal opacity-70 mt-0.5">
                  Nessun effetto sulle dosi successive
                </div>
              </div>
            </button>

            {/* SENTINEL_RA_ALTRO_SENZA_PRESA */}
            {!senzaPresa && (
              <button
                type="button"
                onClick={() => setMode('timepick')}
                // The clock that opens with the hour already written has its
                // confirmation lit; the empty one waits for the next tap.
                data-tocco={iniziale ? 'apre' : undefined}
                className="w-full py-3 rounded-xl text-sm font-semibold transition-all active:scale-95 flex items-center gap-3 px-4"
                style={{ background: t.blueBg, color: t.blueTx, border: `1px solid ${t.blueBd}` }}
              >
                <IconClock color={t.blueTx} />
                <div className="text-left">
                  <div>L'ho presa alle...</div>
                  <div className="text-xs font-normal opacity-70 mt-0.5">
                    Registra un orario passato
                  </div>
                </div>
              </button>
            )}
          </div>
        ) : (
          <OrologioPresa
            oggiStr={todayStr}
            iniziale={iniziale}
            adesso={adesso}
            onIndietro={() => (soloOra ? onClose() : setMode('choose'))}
            onConferma={(dataEffettiva, oraEffettiva) => {
              onSetTime(entry, { dataEffettiva, oraEffettiva });
              onClose();
            }}
          />
        )}
      </div>
    </div>
  );
}
