// UndoModal -- the confirmation sheet of a dose taken (decisions 2, 8 and 10
// of 2026-12-30; form A and choice 2 A of F1).
// SENTINEL_RA_FOGLIO_SUITE
// Pinned here:
//   - "Confermo presa" is first and changes nothing; there is no X;
//   - "Togli la registrazione" undoes that dose, away from the column of
//     PRESA, and says where the dose goes;
//   - the sheet closes as soon as the card holds the outcome, also when the
//     answer is lost and the plan is still being reread;
//   - a refused undo keeps its reason on the sheet, with "Chiudi".
import { describe, it, expect, vi } from 'vitest';
import { act, screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProvider, buildTestPlan } from '../../../test/renderHelpers.jsx';
import { UndoModal } from './UndoModal.jsx';

const OGGI = '2026-04-19';
const PRESA_ENTRY = {
  ...buildTestPlan({ dateStr: OGGI })[0], stato: 'presa', ora_effettiva: `${OGGI}T08:02:00`, delta_minuti: 2,
};

function proprieta(overrides = {}) {
  return {
    entry: PRESA_ENTRY,
    oggiStr: OGGI,
    dove: 'da_prendere',
    esito: null,
    onConfirm: vi.fn().mockResolvedValue({ ok: true }),
    onClose: vi.fn(),
    ...overrides,
  };
}

function renderModal(overrides = {}) {
  const props = proprieta(overrides);
  const utils = renderWithProvider(<UndoModal {...props} />);
  return { ...utils, props };
}

const confermo = () => screen.getByRole('button', { name: 'Confermo presa' });
const togli = () => screen.getByRole('button', { name: /^Togli la registrazione/ });
const esitoAnnullo = (esito, extra = {}) => ({
  chiave: PRESA_ENTRY.key, farmaco_id: 1, data: OGGI, dose_numero: 1, esito, op: 'annullaAssunzione', presa: false, ...extra,
});

describe('UndoModal', () => {
  it('does not mount when entry is null', () => {
    const { queryByTestId } = renderModal({ entry: null });
    expect(queryByTestId('undo-modal')).toBeNull();
  });

  it('a11y: initial focus lands on the first button, Confermo presa', async () => {
    renderModal();
    await waitFor(() => {
      expect(document.activeElement).toBe(confermo());
    });
  });

  it('dice il farmaco, la dose col suo giorno, e il giorno e l ora della presa', () => {
    renderModal();
    expect(screen.getByRole('heading', { name: 'Demo Med' })).toHaveStyle({ fontSize: '20px' });
    expect(screen.getByText('Dose delle 08:00 di oggi 19/04')).toHaveStyle({ fontSize: '16px' });
    expect(screen.getByText('Presa oggi 19/04 alle 08:02.')).toHaveStyle({ fontSize: '18px' });
  });

  it('una dose di ieri presa oggi dopo mezzanotte porta i suoi due giorni, e una ricalcolata la sua ora', () => {
    renderModal({
      entry: {
        ...PRESA_ENTRY, dateStr: '2026-04-18', ora_prevista: '23:00', ora_ricalcolata: '2026-04-18T23:30',
        ora_effettiva: `${OGGI}T00:10:00`,
      },
    });
    expect(screen.getByText('Dose delle 23:30 di ieri 18/04')).toBeInTheDocument();
    expect(screen.getByText('Presa oggi 19/04 alle 00:10.')).toBeInTheDocument();
  });

  it('Confermo presa e il primo tasto, e non cambia niente: chiude e basta', () => {
    // SENTINEL_RA_PIN_CONFERMO
    const { props } = renderModal();
    expect(screen.getAllByRole('button')[0]).toBe(confermo());
    fireEvent.click(confermo());
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(props.onConfirm).not.toHaveBeenCalled();
  });

  it('non c e la X: si esce con Confermo presa o toccando fuori, e non cambia niente', () => {
    const { props } = renderModal();
    expect(screen.getAllByRole('button')).toHaveLength(2);
    fireEvent.click(screen.getByTestId('undo-modal'));
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(props.onConfirm).not.toHaveBeenCalled();
  });

  it('i due tasti: alti almeno 56, distanti 24, e quello che toglie lontano dalla colonna di PRESA', () => {
    // SENTINEL_RA_PIN_FUORI_COLONNA -- on the cards PRESA sits in the 80 px at
    // the right: whoever keeps tapping there never reaches this button.
    renderModal();
    expect(confermo()).toHaveStyle({ minHeight: '56px', fontSize: '18px', marginBottom: '24px', width: '100%' });
    expect(togli()).toHaveStyle({ minHeight: '56px', marginRight: '96px' });
    expect(screen.getByText('Togli la registrazione')).toHaveStyle({ fontSize: '18px' });
  });

  it('l icona di «Togli la registrazione» non si restringe accanto al testo', () => {
    // SENTINEL_FO_PIN_ICONA -- senza impaginazione si guarda la classe che glielo vieta.
    renderModal();
    expect(togli().querySelector('svg').parentElement).toHaveClass('flex-shrink-0');
  });

  it('la riga del secondo tasto dice dove va la dose, calcolato in quel momento', () => {
    // SENTINEL_RA_PIN_DOVE_TORNA
    const { props, rerender } = renderModal();
    expect(screen.getByText('La dose torna da prendere.')).toHaveStyle({ fontSize: '16px' });
    rerender(<UndoModal {...props} dove="da_registrare" />);
    expect(screen.getByText('La dose torna in «Da registrare», in cima a Oggi.')).toHaveStyle({ fontSize: '16px' });
    expect(screen.queryByText('La dose torna da prendere.')).toBeNull();
  });

  it('Togli la registrazione annulla quella dose, e riuscita chiude il foglio', async () => {
    const { props } = renderModal();
    fireEvent.click(togli());
    expect(props.onConfirm).toHaveBeenCalledTimes(1);
    expect(props.onConfirm).toHaveBeenCalledWith(PRESA_ENTRY);
    await waitFor(() => {
      expect(props.onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('mentre l annullamento e in viaggio al posto dei due tasti c e la sua riga', () => {
    renderModal({ onConfirm: vi.fn(() => new Promise(() => {})) });
    fireEvent.click(togli());
    expect(screen.getByText('Annullamento in corso…')).toHaveStyle({ fontSize: '18px' });
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('risposta persa: il foglio si chiude appena la card ha l esito, anche se il gesto non e finito', async () => {
    // SENTINEL_RA_PIN_FOGLIO_SI_CHIUDE -- after a lost answer the gesture
    // rereads the whole plan from the Mini, and that read has no limit.
    const { props, rerender } = renderModal({ onConfirm: vi.fn(() => new Promise(() => {})) });
    fireEvent.click(togli());
    rerender(<UndoModal {...props} esito={esitoAnnullo('in_corso')} />);
    expect(props.onClose).not.toHaveBeenCalled();
    rerender(<UndoModal {...props} esito={esitoAnnullo('da_verificare', { causa: 'mini' })} />);
    await waitFor(() => {
      expect(props.onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('un esito gia li prima dell annullamento non chiude il foglio da solo', () => {
    const { props, rerender } = renderModal({ onConfirm: vi.fn(() => new Promise(() => {})) });
    rerender(<UndoModal {...props} esito={esitoAnnullo('non_registrata', { causa: 'offline' })} />);
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.click(togli());
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('il gesto che dice di non essere riuscito chiude il foglio: parla la card', async () => {
    const { props } = renderModal({ onConfirm: vi.fn().mockResolvedValue({ ok: false, code: 'REGISTRAZIONE' }) });
    fireEvent.click(togli());
    await waitFor(() => {
      expect(props.onClose).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('chiuso una volta, la fine tardiva del gesto non chiude il foglio di un altra dose', async () => {
    let finisci;
    const { props, rerender, unmount } = renderModal({
      onConfirm: vi.fn(() => new Promise((r) => {
        finisci = r;
      })),
    });
    fireEvent.click(togli());
    rerender(<UndoModal {...props} esito={esitoAnnullo('in_corso')} />);
    rerender(<UndoModal {...props} esito={esitoAnnullo('da_verificare')} />);
    await waitFor(() => {
      expect(props.onClose).toHaveBeenCalledTimes(1);
    });
    unmount();
    await act(async () => {
      finisci({ ok: false, code: 'REGISTRAZIONE' });
    });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('shows DOWNSTREAM_USER_EDITS banner with Chiudi, and does NOT close by itself', async () => {
    const onConfirm = vi.fn().mockResolvedValue({ ok: false, code: 'DOWNSTREAM_USER_EDITS' });
    const { props } = renderModal({ onConfirm });
    fireEvent.click(togli());
    const banner = await screen.findByTestId('undo-banner-downstream');
    expect(banner).toHaveTextContent('Una dose successiva è già stata registrata o sospesa. Correggi prima quella.');
    expect(banner).toHaveStyle({ fontSize: '16px' });
    expect(props.onClose).not.toHaveBeenCalled();
    const chiudi = screen.getByRole('button', { name: 'Chiudi' });
    expect(chiudi).toHaveStyle({ minHeight: '56px' });
    fireEvent.click(chiudi);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('S2b, T8: l annullamento rifiutato dice perche e da quando si puo, con la data se e un altro giorno', async () => {
    // SENTINEL_S2B_PIN_UNDO_BANNER
    const adessoMs = new Date('2026-04-19T23:30:00').getTime();
    const dalleMs = new Date('2026-04-20T00:30:00').getTime();
    const onConfirm = vi.fn().mockResolvedValue({
      ok: false,
      code: 'ANNULLAMENTO_DOSE_SUCCESSIVA',
      dettagli: { motivo: 'tornerebbe_da_prendere', dalleMs, adessoMs },
    });
    const { props } = renderModal({ onConfirm });
    fireEvent.click(togli());
    const banner = await screen.findByTestId('undo-banner-dose-successiva');
    expect(banner).toHaveTextContent('Impossibile annullare');
    expect(banner).toHaveTextContent('La dose successiva tornerebbe da prendere. Puoi annullare dalle 00:30 del 20/04.');
    expect(banner).toHaveStyle({ fontSize: '16px' });
    expect(screen.getByRole('button', { name: 'Chiudi' })).toBeInTheDocument();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('un altro errore resta scritto sul foglio, con Chiudi', async () => {
    const { props } = renderModal({ onConfirm: vi.fn().mockResolvedValue({ ok: false }) });
    fireEvent.click(togli());
    expect(await screen.findByTestId('undo-banner-generic')).toHaveTextContent("Errore durante l'annullamento");
    expect(screen.getByRole('button', { name: 'Chiudi' })).toBeInTheDocument();
    expect(props.onClose).not.toHaveBeenCalled();
  });
});
