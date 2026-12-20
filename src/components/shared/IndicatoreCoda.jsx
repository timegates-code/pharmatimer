import { useAppContext } from '../../state/AppContext.jsx';
import { useTheme } from '../../hooks/useTheme.js';
import { STATI_CODA, testoIndicatoreCoda } from '../../utils/testi.js';
import { IconAlertCircle } from './Icons.jsx';

// ============================================================
// IndicatoreCoda -- S2a (decisions 1 and 11 of PharmaTimer; texts of
// decision 8 of 2026-12-20).
// SENTINEL_S2A_INDICATORE
// ------------------------------------------------------------
// Since S2a nothing is queued and nothing leaves by itself, so the three
// old states ("Tutto inviato", "Da inviare", "Da controllare") are gone:
// two of them said "si inviano da sole", which is no longer true. The
// indicator says two facts only:
//   - the registrations LEFT on the phone by the previous release (pending
//     plus parked: both never leave by themselves), listed at the top of
//     Oggi;
//   - the Mini that did not answer the last request (the latch), with the
//     hour of its last answer.
// With neither it renders nothing: there is nothing to report.
//
// `coda == null` is NOT "nothing left": it is "not yet known". The count
// line appears only on a measured queue.
//
// IT READS THE CONTEXT ITSELF (Q-ROSONE-9=A): three mounting seats, one
// reading. ALWAYS ICON PLUS TEXT, NEVER COLOUR ALONE (14.5 p.1). NO
// `aria-live`: the text is readable, it is not announced on its own. TOUCH
// AREA OFF: the list with its buttons lives in Oggi.
// ============================================================

/**
 * Pure core: the left elements of a measured queue, or null.
 * @param {{pending?: number, parked?: number}|null|undefined} coda
 * @returns {number|null}
 */
export function contaRimaste(coda) {
  if (coda == null) return null;
  const parked = Number.isInteger(coda.parked) ? coda.parked : 0;
  const pending = Number.isInteger(coda.pending) ? coda.pending : 0;
  return parked + pending;
}

export default function IndicatoreCoda() {
  const { state } = useAppContext();
  const { tokens: t } = useTheme();

  const testo = testoIndicatoreCoda({
    rimaste: contaRimaste(state?.coda),
    senzaCollegamento: state?.senzaCollegamento,
    ultimaRispostaMs: state?.ultimaRisposta,
  });
  if (testo === null) return null;

  const attenzione = testo.stato === STATI_CODA.RIMASTE;

  return (
    <div data-testid="indicatore-coda">
      <div className="flex items-center gap-1.5">
        <IconAlertCircle color={attenzione ? t.amberTx : t.textSecondary} size={16} />
        <span
          className="text-sm font-medium"
          style={{ color: t.textPrimary }}
          data-testid="indicatore-coda-etichetta"
        >
          {testo.etichetta}
        </span>
      </div>
      {testo.righe.map((riga) => (
        <p
          key={riga}
          className="text-xs mt-0.5"
          style={{ color: t.textSecondary }}
          data-testid="indicatore-coda-rassicurazione"
        >
          {riga}
        </p>
      ))}
    </div>
  );
}
