// ============================================================
// ProfiliTab — tests (CP1 + CP2 Sessione 8b).
// ============================================================

import { describe, it, expect, vi } from 'vitest';
import { act, screen, within, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProvider } from '../../test/renderHelpers.jsx';
import ProfiliTab from './ProfiliTab.jsx';

function buildProfili() {
  return [
    {
      id: 1,
      nome_profilo: 'Standard',
      ora_sveglia: '07:00',
      ora_colazione: '07:30',
      ora_pranzo: '13:00',
      ora_cena: '20:30',
      ora_sonno: '23:30',
      attivo: 1,
    },
    {
      id: 2,
      nome_profilo: 'Nottambulo',
      ora_sveglia: '10:00',
      ora_colazione: '10:30',
      ora_pranzo: '14:30',
      ora_cena: '21:30',
      ora_sonno: '02:00',
      attivo: 0,
    },
  ];
}

describe('ProfiliTab — CP1 lista read-only', () => {
  it('renderizza una card per profilo con nome e orari preview', () => {
    renderWithProvider(<ProfiliTab />, {
      stateOverrides: { profili: buildProfili() },
    });
    expect(screen.getByTestId('config-tab-profili')).toBeInTheDocument();
    expect(screen.getByTestId('profilo-card-1')).toBeInTheDocument();
    expect(screen.getByTestId('profilo-card-2')).toBeInTheDocument();
    expect(screen.getByText('Standard')).toBeInTheDocument();
    expect(screen.getByText('Nottambulo')).toBeInTheDocument();

    const cardStandard = screen.getByTestId('profilo-card-1');
    expect(within(cardStandard).getByText('07:30')).toBeInTheDocument();
    expect(within(cardStandard).getByText('13:00')).toBeInTheDocument();
    expect(within(cardStandard).getByText('20:30')).toBeInTheDocument();
  });

  it('badge "Attivo" visibile solo sulla card del profilo con attivo===1', () => {
    renderWithProvider(<ProfiliTab />, {
      stateOverrides: { profili: buildProfili() },
    });
    const cardStandard = screen.getByTestId('profilo-card-1');
    const cardNottambulo = screen.getByTestId('profilo-card-2');
    expect(within(cardStandard).getByText('Attivo')).toBeInTheDocument();
    expect(within(cardNottambulo).queryByText('Attivo')).not.toBeInTheDocument();
  });

  it('bottone "+ Nuovo" presente in header e accessibile via role button', () => {
    renderWithProvider(<ProfiliTab />, {
      stateOverrides: { profili: buildProfili() },
    });
    expect(screen.getByRole('button', { name: /nuovo/i })).toBeInTheDocument();
  });
});

// ============================================================
// CP2 — drawer edit/create + form 6 campi + warning ordine.
// ============================================================

describe('ProfiliTab — CP2 drawer form', () => {
  it('click su card apre drawer in edit-mode con campi popolati', async () => {
    const user = userEvent.setup();
    renderWithProvider(<ProfiliTab />, {
      stateOverrides: { profili: buildProfili() },
    });
    await user.click(within(screen.getByTestId('profilo-card-1')).getByRole('button'));
    const drawer = await screen.findByTestId('profilo-drawer');
    expect(drawer).toBeInTheDocument();
    expect(within(drawer).getByText(/modifica profilo/i)).toBeInTheDocument();
    expect(within(drawer).getByLabelText('Nome profilo')).toHaveValue('Standard');
    expect(within(drawer).getByLabelText('Sveglia')).toHaveValue('07:00');
    expect(within(drawer).getByLabelText('Colazione')).toHaveValue('07:30');
    expect(within(drawer).getByLabelText('Pranzo')).toHaveValue('13:00');
    expect(within(drawer).getByLabelText('Cena')).toHaveValue('20:30');
    expect(within(drawer).getByLabelText('Sonno')).toHaveValue('23:30');
  });

  it('click su "+ Nuovo" apre drawer in create-mode con campi vuoti', async () => {
    const user = userEvent.setup();
    renderWithProvider(<ProfiliTab />, {
      stateOverrides: { profili: buildProfili() },
    });
    await user.click(screen.getByRole('button', { name: /nuovo/i }));
    const drawer = await screen.findByTestId('profilo-drawer');
    expect(within(drawer).getByText(/nuovo profilo/i)).toBeInTheDocument();
    expect(within(drawer).getByLabelText('Nome profilo')).toHaveValue('');
    expect(within(drawer).getByLabelText('Sveglia')).toHaveValue('');
    expect(within(drawer).getByLabelText('Cena')).toHaveValue('');
    // Il bottone Salva esiste ma è disabled perché form vuoto + !dirty.
    expect(within(drawer).getByRole('button', { name: 'Salva' })).toBeDisabled();
  });

  it('warning inline compare se pranzo <= colazione (ordine violato)', async () => {
    const user = userEvent.setup();
    renderWithProvider(<ProfiliTab />, {
      stateOverrides: { profili: buildProfili() },
    });
    await user.click(within(screen.getByTestId('profilo-card-1')).getByRole('button'));
    const drawer = await screen.findByTestId('profilo-drawer');
    // Stato iniziale: nessun warning.
    expect(
      within(drawer).queryByText(/dopo la colazione/i)
    ).not.toBeInTheDocument();
    // Imposta pranzo < colazione → violazione.
    const pranzo = within(drawer).getByLabelText('Pranzo');
    await user.clear(pranzo);
    await user.type(pranzo, '06:00');
    expect(
      within(drawer).getByText(/dopo la colazione/i)
    ).toBeInTheDocument();
  });
});

// ============================================================
// «Salva» e «Attiva»: F1 sezione 5 e misura a, e la decisione 2 della sera del
// 31/12/2026. SENTINEL_FO_PIN_PROFILO
// ============================================================

describe('ProfiliTab — «Salva» e «Attiva»', () => {
  const PRIMA_SALVA = 'Hai cambiato questo profilo. Prima tocca Salva, poi attivalo.';
  const tasto = (nome) => within(screen.getByTestId('profilo-drawer')).getByRole('button', { name: nome });

  async function apri(id, actions = {}) {
    renderWithProvider(<ProfiliTab />, { stateOverrides: { profili: buildProfili() }, actions });
    fireEvent.click(id === 'nuovo'
      ? screen.getByRole('button', { name: /nuovo/i })
      : within(screen.getByTestId(`profilo-card-${id}`)).getByRole('button'));
    await screen.findByTestId('profilo-drawer');
  }
  const scrivi = (campo, valore) => fireEvent.change(screen.getByLabelText(campo), { target: { value: valore } });
  function riempi() {
    scrivi('Nome profilo', 'Vacanza');
    ['Sveglia', 'Colazione', 'Pranzo', 'Cena', 'Sonno'].forEach((c, i) => scrivi(c, `${10 + i * 2}:00`));
  }
  /** Una risposta che arriva quando lo dice il test. */
  function sospesa() {
    let arriva;
    const azione = vi.fn(() => new Promise((r) => { arriva = r; }));
    return { azione, arriva: (r) => act(async () => { arriva(r); }) };
  }

  it('con modifiche non salvate «Attiva» e spento, e si legge perche; rimessa l ora di prima si riaccende', async () => {
    // SENTINEL_FO_PIN_ATTIVA_PRIMA_SALVA
    const attivaProfilo = vi.fn();
    await apri(2, { attivaProfilo });
    expect(tasto('Attiva')).toBeEnabled();
    expect(screen.queryByText(PRIMA_SALVA)).toBeNull();
    scrivi('Colazione', '11:00');
    expect(tasto('Attiva')).toBeDisabled();
    expect(tasto('Attiva')).toHaveAccessibleDescription(PRIMA_SALVA);
    fireEvent.click(tasto('Attiva'));
    expect(attivaProfilo).not.toHaveBeenCalled();
    expect(tasto('Salva')).toBeEnabled();
    scrivi('Colazione', '10:30');
    expect(tasto('Attiva')).toBeEnabled();
    expect(screen.queryByText(PRIMA_SALVA)).toBeNull();
  });

  it('due tocchi su «Salva» di un profilo nuovo fanno un profilo solo', async () => {
    // SENTINEL_FO_PIN_UN_PROFILO_SOLO
    const { azione, arriva } = sospesa();
    await apri('nuovo', { addProfilo: azione });
    riempi();
    const salva = tasto('Salva');
    fireEvent.click(salva);
    fireEvent.click(salva);
    expect(azione).toHaveBeenCalledTimes(1);
    await arriva({ ok: true, id: 3 });
    expect(screen.queryByTestId('profilo-drawer')).toBeNull();
  });

  it.each([
    ['Salva', 'updateProfilo', 'Salvo...', () => scrivi('Colazione', '11:00')],
    ['Attiva', 'attivaProfilo', 'Attivo...', () => {}],
  ])('mentre lavora «%s» i tasti sono spenti, e la scheda non si chiude; poi si chiude', async (nome, thunk, inCorso, prima) => {
    const { azione, arriva } = sospesa();
    await apri(2, { [thunk]: azione });
    prima();
    fireEvent.click(tasto(nome));
    expect(tasto(inCorso)).toBeDisabled();
    within(screen.getByTestId('profilo-drawer')).getAllByRole('button').forEach((b) => expect(b).toBeDisabled());
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    fireEvent.click(screen.getByTestId('profilo-drawer').parentElement);
    expect(screen.getByTestId('profilo-drawer')).toBeInTheDocument();
    await arriva({ ok: true });
    expect(screen.queryByTestId('profilo-drawer')).toBeNull();
  });

  it.each([
    ['Attiva', 'attivaProfilo', { ok: false, testo: 'Non attivato. Motivo.' }, 'Non attivato. Motivo.'],
    ['Attiva', 'attivaProfilo', { ok: false }, /^Non attivato\. .* tocca di nuovo Attiva\.$/],
    ['Salva', 'updateProfilo', { ok: false }, /^Non salvato\. .* tocca di nuovo Salva\.$/],
  ])('se «%s» non riesce la scheda resta aperta, e lo dice finche non si cambia qualcosa', async (nome, thunk, esito, testo) => {
    // SENTINEL_FO_PIN_PROFILO_NON_RIUSCITO
    await apri(2, { [thunk]: vi.fn().mockResolvedValue(esito) });
    if (nome === 'Salva') scrivi('Colazione', '11:00');
    fireEvent.click(tasto(nome));
    expect(await screen.findByRole('alert')).toHaveTextContent(testo);
    expect(tasto(nome)).toBeEnabled();
    scrivi('Cena', '21:00');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('i tasti sono alti 48 e distanti 16, col testo di 16', async () => {
    await apri(2);
    for (const nome of ['Annulla', 'Salva', 'Attiva', 'Elimina']) {
      expect(tasto(nome).style).toMatchObject({ minHeight: '48px', fontSize: '16px' });
    }
    expect(tasto('Salva').closest('footer').style.gap).toBe('16px');
    expect(tasto('Salva').parentElement.style.gap).toBe('16px');
  });
});

// ============================================================
// CP4 — delete confirm modal render + wire thunk.
// ============================================================

describe('ProfiliTab — CP4 elimina profilo (non-attivo)', () => {
  it('click su Elimina apre ConfirmModal shared e conferma chiama actions.deleteProfilo', async () => {
    const user = userEvent.setup();
    const deleteProfilo = vi.fn().mockResolvedValue({ ok: true });
    renderWithProvider(<ProfiliTab />, {
      stateOverrides: { profili: buildProfili() },
      actions: { deleteProfilo },
    });
    await user.click(within(screen.getByTestId('profilo-card-2')).getByRole('button'));
    const drawer = await screen.findByTestId('profilo-drawer');

    // §6.89 retrofit (8d-A-continue CP5): testid è ora 'confirm-modal'
    // (shared component in ../shared/ConfirmModal.jsx), non più
    // 'confirm-delete-profilo' (inline predecessor removed).
    expect(screen.queryByTestId('confirm-modal')).not.toBeInTheDocument();

    await user.click(within(drawer).getByRole('button', { name: 'Elimina' }));
    const confirm = await screen.findByTestId('confirm-modal');
    expect(within(confirm).getByText(/elimina profilo\?/i)).toBeInTheDocument();
    expect(within(confirm).getByText('Nottambulo')).toBeInTheDocument();

    await user.click(within(confirm).getByRole('button', { name: 'Elimina profilo' }));
    expect(deleteProfilo).toHaveBeenCalledTimes(1);
    expect(deleteProfilo).toHaveBeenCalledWith(2);
  });

  // 8d-B CP2 regression guard (§6.105): tap Elimina apre ConfirmModal,
  // Escape lo chiude, focus deve tornare al button Elimina che lo ha
  // originato. Pre-fix il focus cadeva su document.body perché
  // ConfirmModal non riceveva triggerRef.
  it('Escape su ConfirmModal restituisce il focus al button Elimina (§6.105)', async () => {
    const user = userEvent.setup();
    renderWithProvider(<ProfiliTab />, {
      stateOverrides: { profili: buildProfili() },
      actions: { deleteProfilo: vi.fn().mockResolvedValue({ ok: true }) },
    });

    await user.click(within(screen.getByTestId('profilo-card-2')).getByRole('button'));
    const drawer = await screen.findByTestId('profilo-drawer');
    const eliminaBtn = within(drawer).getByRole('button', { name: 'Elimina' });

    await user.click(eliminaBtn);
    const confirm = await screen.findByTestId('confirm-modal');
    // Sanity: focus-trap ha portato focus dentro il modal.
    await waitFor(() => expect(confirm.contains(document.activeElement)).toBe(true));

    // Escape → onCancel via useModalA11y → restore focus a triggerRef.
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });

    await waitFor(() => expect(document.activeElement).toBe(eliminaBtn));
  });
});
