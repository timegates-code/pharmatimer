// SaltataModal — 7 unit tests (7c-1: 5, 7d-1: +2 a11y smoke).
// Covers: mount gate, confermo saltata (pure close), cambia in sospesa,
// correggi a presa via timepick, overlay + header close, a11y focus
// mount activation, a11y Escape.
import { describe, it, expect, vi } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProvider, buildTestPlan } from '../../../test/renderHelpers.jsx';
import { SaltataModal } from './SaltataModal.jsx';

const TODAY = '2026-04-19';
const basePlan = buildTestPlan({ dateStr: TODAY });
// Promote first entry to 'saltata' for these tests.
const SALTATA_ENTRY = { ...basePlan[0], stato: 'saltata' };

function renderModal(overrides = {}) {
  const props = {
    entry: SALTATA_ENTRY,
    todayStr: TODAY,
    onCambiaInSospesa: vi.fn(),
    onSetTime: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  const utils = renderWithProvider(<SaltataModal {...props} />);
  return { ...utils, props };
}

describe('SaltataModal', () => {
  it('does not mount when entry is null', () => {
    const { queryByTestId } = renderWithProvider(
      <SaltataModal
        entry={null}
        todayStr={TODAY}
        onCambiaInSospesa={vi.fn()}
        onSetTime={vi.fn()}
        onClose={vi.fn()}
      />
    );
    expect(queryByTestId('saltata-modal')).toBeNull();
  });

  it('"Confermo saltata" only calls onClose (no other handler)', () => {
    const { props } = renderModal();
    fireEvent.click(screen.getByRole('button', { name: /Confermo saltata/i }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(props.onCambiaInSospesa).not.toHaveBeenCalled();
    expect(props.onSetTime).not.toHaveBeenCalled();
  });

  it('"Cambia in sospesa" dispatches onCambiaInSospesa(entry) + onClose', () => {
    const { props } = renderModal();
    fireEvent.click(screen.getByRole('button', { name: /Cambia in sospesa/i }));
    expect(props.onCambiaInSospesa).toHaveBeenCalledTimes(1);
    expect(props.onCambiaInSospesa).toHaveBeenCalledWith(SALTATA_ENTRY);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('Correggi a presa: the clock dispatches onSetTime(entry, {day, hour}) + onClose on confirm', () => {
    const { props } = renderModal({ adesso: () => new Date('2026-04-19T12:00:00') });
    fireEvent.click(screen.getByRole('button', { name: /L'ho presa alle/i }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Giorno' })).getByRole('button', { name: 'Ieri 18/04' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Ora' })).getByRole('button', { name: '10' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Minuti' })).getByRole('button', { name: '42' }));
    fireEvent.click(screen.getByRole('button', { name: /Registra assunzione/i }));
    expect(props.onSetTime).toHaveBeenCalledTimes(1);
    expect(props.onSetTime).toHaveBeenCalledWith(SALTATA_ENTRY, { dataEffettiva: '2026-04-18', oraEffettiva: '10:42' });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('decisione 22: Correggi a presa si apre senza giorno e senza ora, e un ora futura non passa', () => {
    // SENTINEL_S2B_PIN_CORREGGI_OROLOGIO
    const { props } = renderModal({ adesso: () => new Date('2026-04-19T12:00:00') });
    fireEvent.click(screen.getByRole('button', { name: /L'ho presa alle/i }));
    const orologio = screen.getByTestId('orologio-presa');
    expect(within(orologio).queryAllByRole('button', { pressed: true })).toHaveLength(0);
    expect(screen.getByRole('button', { name: /Registra assunzione/i })).toBeDisabled();
    fireEvent.click(within(screen.getByRole('group', { name: 'Giorno' })).getByRole('button', { name: 'Oggi 19/04' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Ora' })).getByRole('button', { name: '13' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Minuti' })).getByRole('button', { name: '00' }));
    expect(screen.getByRole('button', { name: /Registra assunzione/i })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Registra assunzione/i }));
    expect(props.onSetTime).not.toHaveBeenCalled();
  });

  it('punto a del 30/12: senza PRESA manca L ho presa alle, e le altre due voci restano', () => {
    // SENTINEL_RA_PIN_SALTATA_SENZA_PRESA
    renderModal({ senzaPresa: true });
    expect(screen.queryByRole('button', { name: /L'ho presa alle/i })).toBeNull();
    expect(screen.getByRole('button', { name: /Confermo saltata/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cambia in sospesa/i })).toBeInTheDocument();
  });

  it('closes on overlay click and on close-button click; the clock names Ieri and Oggi for a dose of yesterday', () => {
    // Overlay close.
    const first = renderModal();
    fireEvent.click(first.getByTestId('saltata-modal'));
    expect(first.props.onClose).toHaveBeenCalledTimes(1);
    first.unmount();

    // A dose of yesterday: the clock offers Ieri and Oggi with their date.
    const yesterdayEntry = { ...SALTATA_ENTRY, dateStr: '2026-04-18' };
    const second = renderModal({ entry: yesterdayEntry });
    fireEvent.click(screen.getByRole('button', { name: /L'ho presa alle/i }));
    const giorni = within(screen.getByRole('group', { name: 'Giorno' })).getAllByRole('button');
    expect(giorni.map((b) => b.textContent)).toEqual(['Ieri 18/04', 'Oggi 19/04']);
    // Header close button.
    fireEvent.click(screen.getByRole('button', { name: 'Chiudi' }));
    expect(second.props.onClose).toHaveBeenCalledTimes(1);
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
