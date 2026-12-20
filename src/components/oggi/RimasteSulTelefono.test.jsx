// ============================================================
// RimasteSulTelefono -- the list of the registrations left on the phone
// (S2a, choice 4 A and points 2 A and 3 A of 2026-12-20).
// SENTINEL_S2A_RIMASTE_COMPONENTE_SUITE
// ============================================================

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProvider } from '../../test/renderHelpers.jsx';
import RimasteSulTelefono from './RimasteSulTelefono.jsx';

const FARMACI = [{ id: 3, nome: 'Cardioaspirina' }];

function el(id, op, riga = {}) {
  return {
    id,
    op,
    stato: 'pending',
    farmaco_id: 3,
    data: '2026-12-19',
    dose_numero: 1,
    created_at: '2026-12-19T07:02:00.000Z',
    logs: [{ farmaco_id: 3, data: '2026-12-19', dose_numero: 1, stato: 'presa', ora_effettiva: '2026-12-19T08:02:00', ...riga }],
  };
}

function monta(rimaste, actions = {}) {
  return renderWithProvider(<RimasteSulTelefono />, {
    stateOverrides: { rimaste, farmaci: FARMACI },
    actions,
  });
}

describe('RimasteSulTelefono', () => {
  it('senza rimaste non rende nulla', () => {
    const { container } = monta([]);
    expect(container.querySelector('[data-testid="rimaste-sul-telefono"]')).toBeNull();
  });

  it('una presa rimasta: i fatti, e i due tasti', () => {
    monta([el(9, 'presa')]);
    expect(screen.getByTestId('rimasta-fatti').textContent).toBe(
      'Cardioaspirina, dose 1 del 19/12: presa alle 08:02'
    );
    expect(screen.getByTestId('rimasta-invia')).toBeTruthy();
    expect(screen.getByTestId('rimasta-elimina')).toBeTruthy();
  });

  it('Invia adesso parte SOLO al tocco, una volta, e mostra lo esito', async () => {
    // SENTINEL_S2A_PIN_INVIA_SOLO_AL_TOCCO
    const inviaRimasta = vi.fn().mockResolvedValue({ esito: 'non_inviata', motivo: 'cambiata' });
    monta([el(9, 'presa')], { inviaRimasta });
    expect(inviaRimasta).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('rimasta-invia'));
    await waitFor(() =>
      expect(screen.getByTestId('rimasta-esito').textContent).toBe(
        'Non inviata: per il Mini questa dose è cambiata dopo.'
      )
    );
    expect(inviaRimasta).toHaveBeenCalledTimes(1);
    expect(inviaRimasta).toHaveBeenCalledWith(9);
  });

  it('un annullamento rimasto non ha Invia adesso, e dice perche', () => {
    monta([el(10, 'annullaUltima', { stato: 'prevista', ora_effettiva: null })]);
    expect(screen.queryByTestId('rimasta-invia')).toBeNull();
    expect(screen.getByTestId('rimasta-non-si-invia').textContent).toMatch(/^Non si invia/);
    expect(screen.getByTestId('rimasta-elimina')).toBeTruthy();
  });

  it('Elimina di una presa chiede conferma dicendo la conseguenza, poi elimina', async () => {
    const eliminaRimasta = vi.fn().mockResolvedValue({ ok: true });
    monta([el(9, 'presa')], { eliminaRimasta });
    fireEvent.click(screen.getByTestId('rimasta-elimina'));
    expect(screen.getByText('La presa delle 08:02 del 19/12 non sarà registrata sul Mini.')).toBeTruthy();
    expect(eliminaRimasta).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Elimina' }).at(-1));
    await waitFor(() => expect(eliminaRimasta).toHaveBeenCalledWith(9));
  });
});
