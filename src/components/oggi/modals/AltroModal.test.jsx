// AltroModal — 8 unit tests (7c-1: 6, 7d-1: +2 a11y smoke).
// Covers: mount-gate, 3 action dispatches, overlay+header close, cross-day hint,
// a11y focus trap mount activation, a11y Escape-to-close.
import { describe, it, expect, vi } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProvider, buildTestPlan } from '../../../test/renderHelpers.jsx';
import { AltroModal } from './AltroModal.jsx';

const TODAY = '2026-04-19';
const plan = buildTestPlan({ dateStr: TODAY });
const PENDING_ENTRY = plan[0]; // stato 'prevista', ora_prevista 08:00

function renderModal(overrides = {}) {
  const props = {
    entry: PENDING_ENTRY,
    todayStr: TODAY,
    onSaltata: vi.fn(),
    onSospesa: vi.fn(),
    onSetTime: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  const utils = renderWithProvider(<AltroModal {...props} />);
  return { ...utils, props };
}

describe('AltroModal', () => {
  it('does not mount when entry is null', () => {
    const { queryByTestId } = renderWithProvider(
      <AltroModal
        entry={null}
        todayStr={TODAY}
        onSaltata={vi.fn()}
        onSospesa={vi.fn()}
        onSetTime={vi.fn()}
        onClose={vi.fn()}
      />
    );
    expect(queryByTestId('altro-modal')).toBeNull();
  });

  it('dispatches onSaltata(entry) + onClose when "Saltata" is tapped', () => {
    const { props } = renderModal();
    fireEvent.click(screen.getByRole('button', { name: /Saltata/i }));
    expect(props.onSaltata).toHaveBeenCalledTimes(1);
    expect(props.onSaltata).toHaveBeenCalledWith(PENDING_ENTRY);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('dispatches onSospesa(entry) + onClose when "Sospesa" is tapped', () => {
    const { props } = renderModal();
    fireEvent.click(screen.getByRole('button', { name: /Sospesa/i }));
    expect(props.onSospesa).toHaveBeenCalledTimes(1);
    expect(props.onSospesa).toHaveBeenCalledWith(PENDING_ENTRY);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('switches to the clock and dispatches onSetTime(entry, {day, hour}) + onClose', () => {
    // S2b: the one clock (OrologioPresa) hands the chosen day and hour.
    const { props } = renderModal({ adesso: () => new Date('2026-04-19T12:00:00') });
    fireEvent.click(screen.getByRole('button', { name: /L.ho presa alle/i }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Giorno' })).getByRole('button', { name: 'Oggi 19/04' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Ora' })).getByRole('button', { name: '09' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Minuti' })).getByRole('button', { name: '15' }));
    fireEvent.click(screen.getByRole('button', { name: /Registra assunzione/i }));
    expect(props.onSetTime).toHaveBeenCalledTimes(1);
    expect(props.onSetTime).toHaveBeenCalledWith(PENDING_ENTRY, { dataEffettiva: '2026-04-19', oraEffettiva: '09:15' });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('decisione 21: L ho presa alle si apre senza giorno e senza ora anche su una dose da prendere', () => {
    // SENTINEL_S2B_PIN_ALTRO_OROLOGIO_VUOTO
    renderModal({ adesso: () => new Date('2026-04-19T12:00:00') });
    fireEvent.click(screen.getByRole('button', { name: /L.ho presa alle/i }));
    const orologio = screen.getByTestId('orologio-presa');
    expect(within(orologio).queryAllByRole('button', { pressed: true })).toHaveLength(0);
    expect(screen.getByTestId('orologio-valore-Ora')).toHaveTextContent('--');
    expect(screen.getByTestId('orologio-valore-Minuti')).toHaveTextContent('--');
    expect(screen.getByRole('button', { name: /Registra assunzione/i })).toBeDisabled();
  });

  it('closes on overlay click and on close-button click', () => {
    // Overlay close on a fresh mount.
    const first = renderModal();
    fireEvent.click(first.getByTestId('altro-modal'));
    expect(first.props.onClose).toHaveBeenCalledTimes(1);
    first.unmount();

    // Header close button on a new mount (fresh Provider wrapper).
    const second = renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Chiudi' }));
    expect(second.props.onClose).toHaveBeenCalledTimes(1);
  });

  it('decisione 18: il giorno lo sceglie la persona, Ieri e Oggi con la data, anche per una dose di ieri', () => {
    // The clock names the day on its own buttons; nothing is chosen for her.
    const yesterdayEntry = { ...PENDING_ENTRY, dateStr: '2026-04-18' };
    renderModal({ entry: yesterdayEntry });
    fireEvent.click(screen.getByRole('button', { name: /L.ho presa alle/i }));
    const giorni = within(screen.getByRole('group', { name: 'Giorno' })).getAllByRole('button');
    expect(giorni.map((b) => b.textContent)).toEqual(['Ieri 18/04', 'Oggi 19/04']);
    expect(giorni.every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true);
  });

  it('decisione 7 del 30/12: senza PRESA restano Saltata e Sospesa; Registra con l ora si apre lo stesso', () => {
    // SENTINEL_RA_PIN_ALTRO_SENZA_PRESA
    const primo = renderModal({ senzaPresa: true });
    expect(screen.getByRole('button', { name: /^Saltata/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Sospesa/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /L.ho presa alle/i })).toBeNull();
    primo.unmount();
    renderModal({ senzaPresa: true, soloOra: true });
    expect(screen.getByTestId('orologio-presa')).toBeInTheDocument();
  });

  it('la riga sotto la dose dice l ora ricalcolata in HH:MM, mai l ISO', () => {
    const ricalcolata = { ...PENDING_ENTRY, ora_ricalcolata: '2026-04-19T16:30', stato: 'ricalcolata' };
    renderModal({ entry: ricalcolata });
    expect(screen.getByText('Dose prevista alle 16:30')).toBeInTheDocument();
  });

  // --- 7d-1 a11y smoke tests (AMB-7d-1.K) ---

  it('a11y: initial focus lands inside the dialog container', async () => {
    renderModal();
    await waitFor(() => {
      const dialog = screen.getByRole('dialog');
      expect(dialog.contains(document.activeElement)).toBe(true);
    });
  });

  it('a11y: Escape triggers onClose via focus trap', async () => {
    const { props } = renderModal();
    await waitFor(() => {
      expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    });
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    await waitFor(() => {
      expect(props.onClose).toHaveBeenCalledTimes(1);
    });
  });
});
