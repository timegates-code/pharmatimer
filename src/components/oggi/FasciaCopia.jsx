// ============================================================
// FasciaCopia -- the band of the copy (S2b: decision 1, last points, and
// decision 19; texts approved on 2026-12-20, T6 of 2026-12-26).
// SENTINEL_S2B_FASCIA_COPIA
// ------------------------------------------------------------
// When the Mini does not answer, what Oggi shows comes from the copy of the
// phone. The band says so, with the age of the copy, and that the
// registrations leave only when the Mini answers. It is drawn only on the
// latch measured "on" (`=== true`): `null` means not yet known.
// ============================================================

import { useAppContext } from '../../state/AppContext.jsx';
import { useTheme } from '../../hooks/useTheme.js';
import { IconAlertCircle } from '../shared/Icons.jsx';
import { COPIA_TITOLO, testoFasciaCopia } from '../../utils/testi.js';

export default function FasciaCopia() {
  const { state } = useAppContext();
  const { tokens: t } = useTheme();
  if (state?.senzaCollegamento !== true) return null;
  return (
    <div
      className="my-3 p-3 rounded-xl"
      style={{ background: t.cardBg.copia, border: `1px dashed ${t.cardBorder.copia}` }}
      data-testid="fascia-copia"
      role="status"
    >
      <div className="flex items-start gap-1.5">
        <IconAlertCircle color={t.textSecondary} size={16} />
        <div className="min-w-0">
          <p className="text-sm font-semibold" style={{ color: t.textPrimary }}>
            {COPIA_TITOLO}
          </p>
          <p className="text-xs mt-0.5" style={{ color: t.textSecondary }} data-testid="fascia-copia-riga">
            {testoFasciaCopia(state.etaCopia)}
          </p>
        </div>
      </div>
    </div>
  );
}
