// ============================================================
// OggiView -- "Registra con l'ora" (S2a, choice 3 A of 2026-12-20).
// SENTINEL_S2A_OGGI_ESITI_SUITE
// ============================================================
// After "non registrata" of a presa the card opens the clock on the time
// frozen at the tap, and the new gesture registers it on the DAY of the
// tap: a dose of yesterday marked this morning stays this morning (M3).

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProvider, buildTestPlan } from '../../test/renderHelpers.jsx';
import OggiView from './OggiView.jsx';

function oggiStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

describe('OggiView -- Registra con l ora', () => {
  it('apre lo orologio sulla ora del tocco e registra nel GIORNO del tocco', () => {
    // SENTINEL_S2A_PIN_GIORNO_DEL_TOCCO
    const oggi = oggiStr();
    const plan = buildTestPlan({ dateStr: oggi });
    const [prevista] = plan;
    const giornoDelTocco = '2026-01-02';
    const presa = vi.fn().mockResolvedValue({ ok: true });
    renderWithProvider(<OggiView />, {
      stateOverrides: {
        plan,
        farmaci: [prevista.farmaco],
        profiloAttivo: { id: 1, nome_profilo: 'Test' },
        lastBuiltForDay: oggi,
        esiti: {
          [prevista.key]: {
            chiave: prevista.key,
            farmaco_id: 1,
            data: oggi,
            dose_numero: 1,
            esito: 'non_registrata',
            causa: 'offline',
            op: 'presa',
            presa: true,
            ora_tocco: `${giornoDelTocco}T08:02:00`,
            inviata_ms: null,
            bersaglio: { stato: 'presa' },
          },
        },
      },
      actions: { presa },
    });

    fireEvent.click(screen.getByTestId('esito-registra-con-ora'));
    const orologio = screen.getByLabelText('Orario di assunzione');
    expect(orologio.value).toBe('08:02');
    fireEvent.click(screen.getByText('Registra assunzione'));

    expect(presa).toHaveBeenCalledWith(prevista.key, {
      dataEffettiva: giornoDelTocco,
      oraEffettiva: '08:02',
    });
  });
});
