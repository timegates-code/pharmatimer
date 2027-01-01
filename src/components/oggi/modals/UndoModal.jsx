// ============================================================
// UndoModal -- the confirmation sheet of a dose taken.
// SENTINEL_RA_FOGLIO
// ------------------------------------------------------------
// Decisions 2 and 8 of 2026-12-30: a presa is undone in one way only, from
// here. The check of any dose taken opens this sheet, as the body of its card
// does (DoseCard onUndoTap). Form A and choice 2 A of F1, for whoever is old
// (decision 10): buttons of 56 px at least, text of 16 at least, plain words
// with the day and the hour.
//
//   - "Confermo presa" is first and changes nothing, as a tap outside. There
//     is no X.
//   - "Togli la registrazione" undoes that presa (thunk annullaAssunzione) and
//     says where the dose goes. It stays out of the column of PRESA, 80 px at
//     the right of the cards: whoever keeps tapping there never reaches it.
//   - While the undo is on its way, "Annullamento in corso..." in place of the
//     two buttons. The sheet closes when the undo goes through, and as soon as
//     the card holds another outcome: after a lost answer the gesture rereads
//     the whole plan from the Mini, and that read has no limit of time.
//   - An undo refused by the domain says why here, with "Chiudi":
//     DOWNSTREAM_USER_EDITS (§6.61), ANNULLAMENTO_DOSE_SUCCESSIVA (S2b, T8).
//
// a11y (AMB-7d-1.C-F, useModalA11y): role dialog, focus trap, Escape closes,
// focus back to `triggerRef`. The first tabbable is "Confermo presa". While
// the undo is on its way the only tabbable is its line, so that the trap always
// has one.
// ============================================================

import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../../../hooks/useTheme.js';
import { useModalA11y } from '../../../hooks/useModalA11y.js';
import { IconCheck, IconUndo } from '../../shared/Icons.jsx';
import { effHHMM, effectiveDateStr, tipoGiorno } from '../../../utils/uiState.js';
import { ESITI } from '../../../domain/esitoRegistrazione.js';
import {
  ESITO_ANNULLO_IN_CORSO,
  FOGLIO_CONFERMO,
  FOGLIO_TOGLI,
  FOGLIO_CHIUDI,
  testoAnnullamentoRifiutato,
  testoDoseDelFoglio,
  testoDoveTorna,
  testoSceltaOrologio,
} from '../../../utils/testi.js';

const LABEL_ID = 'undo-modal-title';

/** The day and the hour of the pill, from 'YYYY-MM-DDTHH:MM:SS' or 'HH:MM'. */
function presaDi(entry) {
  const m = /^(?:(\d{4}-\d{2}-\d{2})[T ])?(\d{2}:\d{2})/.exec(entry.ora_effettiva ?? '');
  return m ? { dateStr: m[1] ?? entry.dateStr, hhmm: m[2] } : null;
}

/**
 * @param {{
 *   entry: import('../../../domain/types.js').PlanEntry | null,
 *   oggiStr: string,
 *   dove?: 'da_prendere'|'da_registrare',
 *   esito?: object|null,
 *   onConfirm: (entry: import('../../../domain/types.js').PlanEntry) => Promise<{ok: boolean, code?: string}>,
 *   onClose: () => void,
 *   triggerRef?: { current: HTMLElement | null } | null,
 * }} props
 *
 * `dove`: where the dose goes when the presa is undone now (state/selectors.js
 * selectDoveTorna). `esito`: the outcome the card of the dose holds now.
 */
export function UndoModal({
  entry,
  oggiStr,
  dove = 'da_prendere',
  esito = null,
  onConfirm,
  onClose,
  triggerRef = null,
}) {
  const { tokens: t } = useTheme();
  const [errorCode, setErrorCode] = useState(null);
  const [rifiuto, setRifiuto] = useState(null);
  const [busy, setBusy] = useState(false);
  // The sheet is still the one of this dose: a gesture that ends late, after
  // it closed, must not close the sheet of another.
  const vivo = useRef(true);
  const vistoInCorso = useRef(false);

  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);

  // SENTINEL_RA_FOGLIO_UNA_VOLTA
  function chiudi() {
    if (!vivo.current) return;
    vivo.current = false;
    onClose();
  }

  // SENTINEL_RA_FOGLIO_SI_CHIUDE -- the outcome of THIS undo: seen on its way,
  // then another one on the card. From here the card speaks.
  useEffect(() => {
    if (!busy) return;
    if (esito?.esito === ESITI.IN_CORSO) vistoInCorso.current = true;
    else if (esito && vistoInCorso.current) chiudi();
  }, [busy, esito]);

  const { containerRef, modalProps } = useModalA11y({
    isOpen: !!entry,
    onClose,
    labelId: LABEL_ID,
    triggerRef,
  });

  if (!entry) return null;

  const giornoDose = effectiveDateStr(entry);
  const rigaDose = testoDoseDelFoglio({
    hhmm: effHHMM(entry), tipo: tipoGiorno(giornoDose, oggiStr), dateStr: giornoDose,
  });
  const presa = presaDi(entry);
  const rigaPresa = presa
    ? testoSceltaOrologio(tipoGiorno(presa.dateStr, oggiStr), presa.dateStr, presa.hhmm)
    : null;

  async function togli() {
    if (busy) return;
    vistoInCorso.current = false;
    setBusy(true);
    const result = await onConfirm(entry);
    // SENTINEL_RA_FOGLIO_PARLA_LA_CARD -- registered, or not registered with
    // its outcome on the card.
    if (result?.ok || result?.code === 'REGISTRAZIONE') {
      chiudi();
      return;
    }
    setBusy(false);
    const code = result?.code;
    // S2b, point 2 of 2026-12-26: the undo that would move the next dose
    // across T + n is refused, and the banner says from when it is admitted.
    const testo = code === 'ANNULLAMENTO_DOSE_SUCCESSIVA' ? testoAnnullamentoRifiutato(result?.dettagli) : null;
    if (testo) {
      setRifiuto(testo);
      setErrorCode('ANNULLAMENTO_DOSE_SUCCESSIVA');
      return;
    }
    setErrorCode(code === 'DOWNSTREAM_USER_EDITS' ? 'DOWNSTREAM_USER_EDITS' : 'GENERIC');
  }

  let motivo = null;
  if (errorCode === 'DOWNSTREAM_USER_EDITS') {
    motivo = {
      testid: 'undo-banner-downstream',
      titolo: 'Impossibile annullare',
      riga: 'Una dose successiva è già stata registrata o sospesa. Correggi prima quella.',
    };
  } else if (errorCode === 'ANNULLAMENTO_DOSE_SUCCESSIVA' && rifiuto) {
    motivo = {
      testid: 'undo-banner-dose-successiva',
      titolo: rifiuto.titolo,
      riga: `${rifiuto.riga} ${rifiuto.dalle}`,
    };
  } else if (errorCode !== null) {
    motivo = { testid: 'undo-banner-generic', titolo: "Errore durante l'annullamento", riga: null };
  }

  return (
    <div
      data-testid="undo-modal"
      data-tocco="chiude"
      data-tocco-fuori=""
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
        <h3 id={LABEL_ID} className="font-bold" style={{ fontSize: 20, lineHeight: 1.3, color: t.textPrimary }}>
          {entry.farmaco.nome}
        </h3>
        {rigaDose && (
          <p className="mt-1" style={{ fontSize: 16, lineHeight: 1.35, color: t.textPrimary }}>
            {rigaDose}
          </p>
        )}
        {rigaPresa && (
          <p className="mt-2 mb-5 font-bold" style={{ fontSize: 18, lineHeight: 1.35, color: t.textPrimary }}>
            {rigaPresa}
          </p>
        )}

        {motivo ? (
          <>
            <div
              role="alert"
              data-testid={motivo.testid}
              className="w-full py-3 px-4 rounded-xl flex items-start gap-2"
              style={{
                fontSize: 16,
                lineHeight: 1.35,
                marginBottom: 24,
                background: t.modalAlertBg,
                color: t.modalAlertTx,
                border: `1px solid ${t.modalAlertBd}`,
              }}
            >
              <span aria-hidden="true">⚠</span>
              <div>
                <div className="font-semibold">{motivo.titolo}</div>
                {motivo.riga && <div className="mt-0.5">{motivo.riga}</div>}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              data-tocco="chiude"
              className="rounded-xl font-semibold px-4"
              style={{
                width: '100%',
                minHeight: 56,
                fontSize: 18,
                background: t.grayBg,
                color: t.textPrimary,
                border: `1px solid ${t.tapBd}`,
              }}
            >
              {FOGLIO_CHIUDI}
            </button>
          </>
        ) : busy ? (
          <p
            role="status"
            tabIndex={0}
            className="font-semibold py-4"
            style={{ fontSize: 18, lineHeight: 1.35, color: t.textPrimary }}
          >
            {ESITO_ANNULLO_IN_CORSO}
          </p>
        ) : (
          <>
            {/* SENTINEL_RA_CONFERMO -- it changes nothing: it closes. */}
            <button
              type="button"
              onClick={onClose}
              data-tocco="chiude"
              className="rounded-xl font-semibold px-4 flex items-center justify-center gap-2"
              style={{
                width: '100%',
                minHeight: 56,
                marginBottom: 24,
                fontSize: 18,
                background: t.greenBg,
                color: t.greenTx,
                border: `2px solid ${t.checkBd}`,
              }}
            >
              <IconCheck color={t.greenTx} />
              {FOGLIO_CONFERMO}
            </button>
            <button
              type="button"
              onClick={togli}
              data-tocco="registra"
              className="rounded-xl font-semibold px-4 py-2 flex items-center gap-3 text-left"
              style={{
                width: 'calc(100% - 96px)',
                minHeight: 56,
                marginRight: 96,
                background: t.redBg,
                color: t.redTx,
                border: `1px solid ${t.redTx}`,
              }}
            >
              {/* SENTINEL_FO_ICONA_INTERA -- beside a long text a flexible icon shrinks to a
                  dot (decision 9 of 2026-12-31). */}
              <span className="flex flex-shrink-0"><IconUndo color={t.redTx} /></span>
              <span>
                <span className="block" style={{ fontSize: 18, lineHeight: 1.3 }}>{FOGLIO_TOGLI}</span>
                <span className="block font-normal" style={{ fontSize: 16, lineHeight: 1.35 }}>
                  {testoDoveTorna(dove)}
                </span>
              </span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default UndoModal;
