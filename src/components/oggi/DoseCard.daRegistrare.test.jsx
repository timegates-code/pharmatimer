// ============================================================
// DoseCard -- the dose to register and the dose of the copy (S2b).
// SENTINEL_S2B_DOSECARD_SUITE
// ============================================================
// Pinned here:
//   - a dose to register has no PRESA, no Altro, no tappable gap: only
//     "Nessuna registrazione" and the door "Registra" (decisions 2, 3, 5, 17);
//   - a presa "non registrata" past T + n offers "Registra", not "Registra
//     con l'ora";
//   - a dose of the copy is neutral, with its label, and keeps PRESA
//     (decision 19).

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProvider, buildTestPlan } from '../../test/renderHelpers.jsx';
import { DoseCard } from './DoseCard.jsx';

const [PREVISTA, RICALCOLATA] = buildTestPlan();

function monta(props) {
  return renderWithProvider(
    <DoseCard
      entry={PREVISTA}
      state="da_registrare"
      onPresa={vi.fn()}
      onAltro={vi.fn()}
      onGapTap={vi.fn()}
      onRegistra={vi.fn()}
      onRegistraConOra={vi.fn()}
      onHoLetto={vi.fn()}
      {...props}
    />
  );
}

describe('DoseCard -- da registrare', () => {
  it('una dose da registrare non ha PRESA ne Altro ne recupero: Nessuna registrazione e Registra', () => {
    // SENTINEL_S2B_PIN_DA_REGISTRARE_PRESA
    const onRegistra = vi.fn();
    monta({ entry: RICALCOLATA, onRegistra });
    expect(screen.queryByLabelText('Registra dose presa')).toBeNull();
    expect(screen.queryByLabelText('Altre opzioni')).toBeNull();
    // RICALCOLATA carries a gap of 30 minutes: no tappable badge.
    expect(screen.queryByRole('button', { name: /ritardo 30 min/ })).toBeNull();
    expect(screen.getByTestId('da-registrare-etichetta')).toHaveTextContent('Nessuna registrazione');
    expect(screen.getByText("Se l'hai presa, registra il giorno e l'ora. Se no, scegli saltata o sospesa.")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('registra-da-registrare'));
    expect(onRegistra).toHaveBeenCalledWith(RICALCOLATA, expect.anything());
  });

  it('il verso che lascia fare: la stessa dose da prendere ha PRESA, Altro e il recupero', () => {
    monta({ entry: RICALCOLATA, state: 'in_ritardo' });
    expect(screen.getByLabelText('Registra dose presa')).toBeInTheDocument();
    expect(screen.getByLabelText('Altre opzioni')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ritardo 30 min/ })).toBeInTheDocument();
    expect(screen.queryByTestId('da-registrare')).toBeNull();
  });

  it('una presa non registrata oltre T + n offre Registra, le tre scelte, al posto di Registra con l ora', () => {
    monta({
      esito: {
        chiave: PREVISTA.key, farmaco_id: 1, data: PREVISTA.dateStr, dose_numero: 1,
        esito: 'non_registrata', causa: 'offline', op: 'presa', presa: true,
        ora_tocco: `${PREVISTA.dateStr}T08:02:00`,
      },
    });
    expect(screen.getByTestId('esito-etichetta')).toHaveTextContent('Non registrata');
    expect(screen.queryByTestId('esito-registra-con-ora')).toBeNull();
    expect(screen.getByTestId('registra-da-registrare')).toBeInTheDocument();
    expect(screen.queryByTestId('da-registrare')).toBeNull();
  });
});

describe('DoseCard -- copia', () => {
  it('una dose della copia ha l etichetta della copia e tiene PRESA', () => {
    monta({ state: 'copia', etichettaCopia: 'Copia delle 07:15' });
    expect(screen.getByTestId('etichetta-copia')).toHaveTextContent('Copia delle 07:15');
    expect(screen.getByLabelText('Registra dose presa')).toBeInTheDocument();
    expect(screen.queryByText('⏰ IN RITARDO')).toBeNull();
  });
});
