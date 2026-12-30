// ============================================================
// SaltataModal — correction sheet for a dose already in stato 'saltata'.
//
// Opens from tapping the SALTATA label in the time column of a DoseCard.
// Offers three actions:
//   1. Confermo saltata   → pure onClose (no-op dispatch)
//   2. Cambia in sospesa  → thunk `ripristina(entryKey, 'sospesa')`
//   3. L'ho presa alle... → the one clock (OrologioPresa) → the caller's
//        `correggiAPresa(entryKey, { dataEffettiva, oraEffettiva })`
//
// Note on "Correggi a presa" semantics. CP0 / AMB-7c-1.M called presa() on
// the 'saltata' entry, since `applyAssunzione` has no guard on the state:
// the phone accepted it, but the Mini answers 409 to /presa on a saltata row
// (log_assunzioni.py post_presa). Since S2b (decision 22, choice 2 A of
// 2026-12-26) the caller takes the road the Mini accepts: reread, /undo of the
// saltata, then /presa (state/actions.js correggiAPresa).
//
// Note on "Cambia in sospesa": uses `ripristina(entryKey, 'sospesa')`, not
// `sospendi(entryKey)`. applyRipristino is the domain primitive for
// switching saltata↔sospesa; applySospensione requires a pending state.
//
// 1:1 port of `SaltataCorrectModal` from pharmatimer_oggi_v5.jsx
// (lines 737-800), renamed per AMB-7c-1.C, with AMB-7c-1.I cross-day
// hint above the time picker.
//
// Q1 resolved: the "Confermo saltata" button IS retained (porting fedele,
// bottom-sheet mobile affordance, zero-cost onClose).
//
// 7d-1 update (AMB-7d-1.C/D/F/J): a11y via `useModalA11y`. See AltroModal
// header for the pattern rationale.
//
// AMB-7c-1.C / AMB-7c-1.E / AMB-7c-1.I / AMB-7d-1.C-F / Changelog §11.
// ============================================================

import { useState } from 'react';
import { useTheme } from '../../../hooks/useTheme.js';
import { useModalA11y } from '../../../hooks/useModalA11y.js';
import { IconX, IconClock, IconPause } from '../../shared/Icons.jsx';
import { effHHMM } from '../../../utils/uiState.js';
import { OrologioPresa } from './OrologioPresa.jsx';

const LABEL_ID = 'saltata-modal-title';

/**
 * @param {{
 *   entry: import('../../../domain/types.js').PlanEntry | null,
 *   todayStr: string,
 *   onCambiaInSospesa: (entry: import('../../../domain/types.js').PlanEntry) => void,
 *   onSetTime: (entry: import('../../../domain/types.js').PlanEntry,
 *     scelta: {dataEffettiva: string, oraEffettiva: string}) => void,
 *   onClose: () => void,
 *   triggerRef?: { current: HTMLElement | null } | null,
 *   adesso?: () => Date,
 *   senzaPresa?: boolean,
 * }} props
 *
 * Decision 7 of 2026-12-30 and point a of the answer to F1: `senzaPresa` leaves
 * "L'ho presa alle..." out, for a dose still to come while a dose of the same
 * farmaco comes first.
 *
 * S2b, decision 22: "L'ho presa alle..." -- the path the decision calls
 * "Correggi a presa", label kept (T10 A) -- opens the one clock, with nothing
 * chosen and no future hour; the caller takes the road of "Correggi a presa"
 * (actions.correggiAPresa).
 */
export function SaltataModal({
  entry,
  todayStr,
  onCambiaInSospesa,
  onSetTime,
  onClose,
  triggerRef = null,
  adesso = undefined,
  senzaPresa = false,
}) {
  const { tokens: t } = useTheme();
  const [mode, setMode] = useState('choose');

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
      data-testid="saltata-modal"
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
          Dose prevista alle {effHHMM(entry)}, marcata come saltata.
        </p>

        {mode === 'choose' ? (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={onClose}
              className="w-full py-3 rounded-xl text-sm font-semibold transition-all active:scale-95 flex items-center justify-center gap-2"
              style={{ background: t.grayBg, color: t.textSecondary, border: `1px solid ${t.headerBorder}` }}
            >
              <IconX color={t.textSecondary} size={16} />
              Confermo saltata
            </button>

            <button
              type="button"
              onClick={() => { onCambiaInSospesa(entry); onClose(); }}
              data-tocco="registra"
              className="w-full py-3 rounded-xl text-sm font-semibold transition-all active:scale-95 flex items-center justify-center gap-2"
              style={{ background: t.sospesaBg, color: t.sospesaTx, border: `1px solid ${t.sospesaBd}` }}
            >
              <IconPause color={t.sospesaTx} />
              Cambia in sospesa
            </button>

            {/* SENTINEL_RA_SALTATA_SENZA_PRESA */}
            {!senzaPresa && (
              <button
                type="button"
                onClick={() => setMode('timepick')}
                className="w-full py-3 rounded-xl text-sm font-semibold transition-all active:scale-95 flex items-center justify-center gap-2"
                style={{ background: t.blueBg, color: t.blueTx, border: `1px solid ${t.blueBd}` }}
              >
                <IconClock color={t.blueTx} />
                L'ho presa alle...
              </button>
            )}
          </div>
        ) : (
          <OrologioPresa
            oggiStr={todayStr}
            adesso={adesso}
            onIndietro={() => setMode('choose')}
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
