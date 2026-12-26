// ============================================================
// OrologioPresa -- the one clock of a presa (S2b: decisions 13, 18, 21, 22;
// choice 6 A and T4 of 2026-12-26).
// SENTINEL_S2B_OROLOGIO_SUITE
// ============================================================

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderWithProvider } from '../../../test/renderHelpers.jsx';
import { OrologioPresa } from './OrologioPresa.jsx';

const OGGI = '2026-12-26';

function monta(props = {}) {
  const onConferma = vi.fn();
  const onIndietro = vi.fn();
  const utils = renderWithProvider(
    <OrologioPresa
      oggiStr={OGGI}
      adesso={() => new Date('2026-12-26T12:00:00')}
      onConferma={onConferma}
      onIndietro={onIndietro}
      {...props}
    />
  );
  return { ...utils, onConferma, onIndietro };
}

function scegli(gruppo, nome) {
  fireEvent.click(within(screen.getByRole('group', { name: gruppo })).getByRole('button', { name: nome }));
}

const conferma = () => screen.getByRole('button', { name: 'Registra assunzione' });

describe('OrologioPresa', () => {
  it('si apre senza giorno e senza ora: niente scelto e la conferma spenta', () => {
    // SENTINEL_S2B_PIN_OROLOGIO_VUOTO
    monta();
    expect(within(screen.getByTestId('orologio-presa')).queryAllByRole('button', { pressed: true })).toHaveLength(0);
    expect(screen.getByTestId('orologio-valore-Ora')).toHaveTextContent('--');
    expect(screen.getByTestId('orologio-valore-Minuti')).toHaveTextContent('--');
    expect(screen.getByTestId('orologio-riga')).toHaveTextContent("Scegli il giorno, l'ora e i minuti.");
    expect(conferma()).toBeDisabled();
  });

  it('nessun campo nativo: un ora che il telefono mette non accende la conferma', () => {
    // The clock has no input the phone could fill; the confirmation needs the
    // day, the hour and the minutes chosen by a tap, each.
    const { container, onConferma } = monta();
    expect(container.querySelector('input')).toBeNull();
    scegli('Ora', '09');
    scegli('Minuti', '15');
    expect(conferma()).toBeDisabled();
    fireEvent.click(conferma());
    expect(onConferma).not.toHaveBeenCalled();
    scegli('Giorno', 'Oggi 26/12');
    expect(conferma()).not.toBeDisabled();
  });

  it('Oggi e Ieri registrano la data che portano scritta, anche se intanto passa la mezzanotte', () => {
    // SENTINEL_S2B_PIN_GIORNO_SCRITTO -- the days are fixed when the clock
    // opens; the parent re-renders after midnight with the new day.
    let adesso = new Date('2026-12-26T23:58:00');
    const { rerender, onConferma } = monta({ adesso: () => adesso });
    scegli('Giorno', 'Oggi 26/12');
    scegli('Ora', '23');
    scegli('Minuti', '50');
    adesso = new Date('2026-12-27T00:01:00');
    rerender(
      <OrologioPresa oggiStr="2026-12-27" adesso={() => adesso} onConferma={onConferma} onIndietro={() => {}} />
    );
    expect(within(screen.getByRole('group', { name: 'Giorno' })).getByRole('button', { name: 'Oggi 26/12' })).toBeInTheDocument();
    fireEvent.click(conferma());
    expect(onConferma).toHaveBeenCalledWith('2026-12-26', '23:50');
  });

  it('un ora futura non passa: la riga lo dice e la conferma resta spenta', () => {
    // SENTINEL_S2B_PIN_ORA_FUTURA
    const { onConferma } = monta({ adesso: () => new Date('2026-12-26T23:58:00') });
    scegli('Giorno', 'Oggi 26/12');
    scegli('Ora', '23');
    scegli('Minuti', '59');
    expect(screen.getByTestId('orologio-riga')).toHaveTextContent("Quest'ora non è ancora arrivata: scegline una già passata.");
    expect(conferma()).toBeDisabled();
    fireEvent.click(conferma());
    expect(onConferma).not.toHaveBeenCalled();
    scegli('Minuti', '57');
    fireEvent.click(conferma());
    expect(onConferma).toHaveBeenCalledWith('2026-12-26', '23:57');
  });

  it('T4: la riga dice il giorno e l ora scelti', () => {
    monta();
    scegli('Giorno', 'Ieri 25/12');
    scegli('Ora', '23');
    scegli('Minuti', '45');
    expect(screen.getByTestId('orologio-riga')).toHaveTextContent('Presa ieri 25/12 alle 23:45.');
    scegli('Giorno', 'Oggi 26/12');
    scegli('Ora', '08');
    scegli('Minuti', '10');
    expect(screen.getByTestId('orologio-riga')).toHaveTextContent('Presa oggi 26/12 alle 08:10.');
  });

  it('decisione 13: una presa non registrata parte dal giorno e dall ora del tocco, anche di prima di ieri', () => {
    // SENTINEL_S2B_PIN_OROLOGIO_DEL_TOCCO
    const { onConferma } = monta({ iniziale: { dateStr: '2026-12-23', hhmm: '08:10' } });
    const giorni = within(screen.getByRole('group', { name: 'Giorno' })).getAllByRole('button');
    expect(giorni.map((b) => b.textContent)).toEqual(['23/12', 'Ieri 25/12', 'Oggi 26/12']);
    expect(giorni[0]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('orologio-riga')).toHaveTextContent('Presa il 23/12 alle 08:10.');
    expect(conferma()).not.toBeDisabled();
    fireEvent.click(conferma());
    expect(onConferma).toHaveBeenCalledWith('2026-12-23', '08:10');
  });

  it('Indietro chiama chi ha aperto l orologio', () => {
    const { onIndietro } = monta();
    fireEvent.click(screen.getByRole('button', { name: 'Indietro' }));
    expect(onIndietro).toHaveBeenCalledTimes(1);
  });
});
