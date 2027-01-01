// ============================================================
// La scheda del farmaco mentre salva, e dopo: decisione 3 del 31/12/2026.
// ============================================================
// Dopo «Salva» la scheda dice una di tre cose, e mai il falso; se non e
// «salvato» resta aperta coi suoi dati. I testi li scrive utils/testi.js e li
// prova actions.farmaci.test.js: qui si guarda che arrivino a schermo, e che la
// scheda porti lo stesso codice a ogni «Salva».
// SENTINEL_FO_PIN_SCHEDA_SALVA

import { describe, it, expect, vi } from 'vitest';
import { screen, within, fireEvent, waitFor, configure } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProvider } from '../../test/renderHelpers.jsx';
import FarmaciTab from './FarmaciTab.jsx';

// A red here prints the first line of its message, not the whole form: thousands
// of characters for each one hid the names of the other reds in the output.
configure({ getElementError: (messaggio) => new Error(String(messaggio).split('\n')[0]) });

const PROFILO = {
  id: 1, nome_profilo: 'Standard', ora_sveglia: '07:00', ora_colazione: '07:30',
  ora_pranzo: '13:00', ora_cena: '20:30', ora_sonno: '23:30', attivo: 1,
};
const PANTORC = {
  id: 1, nome: 'Pantorc 40mg', principio_attivo: null, funzione: null, tipo_frequenza: 'fisso',
  intervallo_ore: null, intervallo_minimo_ore: null, dosi_giornaliere: 1, relazione_pasto: 'prima',
  dettaglio_pasto: null, note: null, data_inizio: '2024-01-01', data_fine: null, attivo: 1,
};
const ORARIO = { id: 11, farmaco_id: 1, dose_numero: 1, offset_minuti: 0, ancora_riferimento: 'colazione', descrizione_momento: null };

function apri({ actions = {}, stato = {} } = {}) {
  renderWithProvider(<FarmaciTab />, {
    stateOverrides: { farmaci: [PANTORC], orari: [ORARIO], profili: [PROFILO], profiloAttivo: PROFILO, ...stato },
    actions: { showToast: vi.fn(), ...actions },
  });
}

async function schedaNuova(user) {
  await user.click(screen.getByRole('button', { name: /nuovo farmaco/i }));
  const scheda = screen.getByTestId('farmaco-drawer');
  await user.type(within(scheda).getByLabelText(/^Nome/), 'Medrol 16mg');
  await user.click(within(scheda).getByLabelText('Fisso'));
  fireEvent.change(within(scheda).getByLabelText(/^Relazione/), { target: { value: 'dopo' } });
  return scheda;
}

const salva = (scheda) => within(scheda).getByRole('button', { name: /^salva$/i });

describe('FarmaciTab: dopo «Salva»', () => {
  it.each([
    ['non_salvato', 'Non salvato. Il telefono non è in rete: controlla la connessione, poi tocca Salva.'],
    ['non_si_sa', 'Non so se è stato salvato: il Mini non ha risposto. I dati sono ancora qui. Se tocchi di nuovo Salva non nasce un secondo farmaco.'],
  ])('%s: la scheda resta aperta coi suoi dati, e dice che cosa e successo', async (esito, testo) => {
    const user = userEvent.setup();
    const addFarmaco = vi.fn().mockResolvedValue({ ok: false, esito, testo });
    apri({ actions: { addFarmaco } });
    const scheda = await schedaNuova(user);
    await user.click(salva(scheda));

    const detto = await within(scheda).findByText(testo);
    expect(detto.closest('[role="status"],[role="alert"]')).not.toBeNull();
    expect(within(scheda).getByLabelText(/^Nome/)).toHaveValue('Medrol 16mg');
    expect(salva(scheda)).toBeEnabled();
    expect(screen.queryByRole('button', { name: /riprova/i })).not.toBeInTheDocument();
  });

  it('un altro «Salva» della stessa scheda, anche corretta, porta lo stesso codice e il numero dopo', async () => {
    const user = userEvent.setup();
    const addFarmaco = vi.fn().mockResolvedValue({ ok: false, esito: 'non_si_sa', testo: 'x' });
    apri({ actions: { addFarmaco } });
    const scheda = await schedaNuova(user);
    await user.click(salva(scheda));
    await waitFor(() => expect(salva(scheda)).toBeEnabled());
    await user.type(within(scheda).getByLabelText(/^Nome/), ' bis');
    await user.click(salva(scheda));

    await waitFor(() => expect(addFarmaco).toHaveBeenCalledTimes(2));
    const [primo, secondo] = addFarmaco.mock.calls.map((c) => c[2]);
    expect(primo.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(secondo.id).toBe(primo.id);
    expect([primo.n, secondo.n]).toEqual([1, 2]);
    expect(addFarmaco.mock.calls[1][0].nome).toBe('Medrol 16mg bis');
  });

  it('due schede hanno due codici', async () => {
    const user = userEvent.setup();
    const addFarmaco = vi.fn().mockResolvedValue({ ok: true, id: 9 });
    apri({ actions: { addFarmaco } });
    await user.click(salva(await schedaNuova(user)));
    await waitFor(() => expect(screen.queryByTestId('farmaco-drawer')).not.toBeInTheDocument());
    await user.click(salva(await schedaNuova(user)));
    await waitFor(() => expect(addFarmaco).toHaveBeenCalledTimes(2));
    expect(addFarmaco.mock.calls[0][2].id).not.toBe(addFarmaco.mock.calls[1][2].id);
  });

  it('mentre salva lo dice, e i tasti sono spenti: anche quelli che chiudono', async () => {
    const user = userEvent.setup();
    let risolvi;
    const addFarmaco = vi.fn(() => new Promise((r) => { risolvi = r; }));
    apri({ actions: { addFarmaco } });
    const scheda = await schedaNuova(user);
    await user.click(salva(scheda));

    const attesa = within(scheda).getByRole('button', { name: 'Salvo...' });
    expect(attesa).toBeDisabled();
    expect(within(scheda).getByRole('button', { name: /^annulla$/i })).toBeDisabled();
    expect(within(scheda).getByRole('button', { name: /^chiudi$/i })).toBeDisabled();
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(screen.getByTestId('farmaco-drawer')).toBeInTheDocument();
    expect(screen.queryByTestId('unsaved-changes-modal')).not.toBeInTheDocument();

    risolvi({ ok: true, id: 9 });
    await waitFor(() => expect(screen.queryByTestId('farmaco-drawer')).not.toBeInTheDocument());
  });

  it('mentre salva la scheda sta ferma: quello che si scrive adesso andrebbe via con lei, senza dirlo', async () => {
    const user = userEvent.setup();
    let risolvi;
    const addFarmaco = vi.fn(() => new Promise((r) => { risolvi = r; }));
    apri({ actions: { addFarmaco } });
    const scheda = await schedaNuova(user);
    await user.click(salva(scheda));
    await user.type(within(scheda).getByLabelText(/^Nome/), ' bis');
    expect(within(scheda).getByLabelText(/^Nome/)).toHaveValue('Medrol 16mg');

    risolvi({ ok: false, esito: 'non_si_sa', testo: 'x' });
    await waitFor(() => expect(salva(scheda)).toBeEnabled());
    await user.type(within(scheda).getByLabelText(/^Nome/), ' bis');
    expect(within(scheda).getByLabelText(/^Nome/)).toHaveValue('Medrol 16mg bis');
  });

  it('mentre salva, «Ripristina» non butta gli orari tolti', async () => {
    const user = userEvent.setup();
    let risolvi;
    apri({ actions: { addFarmaco: vi.fn(() => new Promise((r) => { risolvi = r; })) } });
    const scheda = await schedaNuova(user);
    const dosi = within(scheda).getByLabelText('Dosi giornaliere');
    fireEvent.change(dosi, { target: { value: '3' } });
    ['pranzo', 'cena'].forEach((ancora, i) => fireEvent.change(
      within(within(scheda).getByTestId(`orario-row-${i + 1}`)).getByLabelText('Rispetto a'), { target: { value: ancora } },
    ));
    fireEvent.change(dosi, { target: { value: '1' } });
    await user.click(salva(scheda));
    await user.click(within(scheda).getByRole('button', { name: /ripristina/i }));

    risolvi({ ok: false, esito: 'non_si_sa', testo: 'x' });
    await waitFor(() => expect(salva(scheda)).toBeEnabled());
    await user.click(within(scheda).getByRole('button', { name: /ripristina/i }));
    expect(within(scheda).getByTestId('orario-row-2')).toBeInTheDocument();
  });

  it('mentre salva, «No, ho finito» non butta i giorni della guida', async () => {
    const user = userEvent.setup();
    const traGiorni = (n) => {
      const d = new Date();
      d.setDate(d.getDate() + n);
      return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, '0')).join('-');
    };
    let risolvi;
    apri({ actions: { addFarmaco: vi.fn(() => new Promise((r) => { risolvi = r; })) } });
    const scheda = await schedaNuova(user);
    await user.click(within(scheda).getByLabelText('Date specifiche'));
    const riga = within(scheda).getByTestId('occorrenza-row-0');
    fireEvent.change(within(riga).getByLabelText('Data'), { target: { value: traGiorni(10) } });
    fireEvent.change(within(riga).getByLabelText('Orario'), { target: { value: '08:00' } });
    await user.click(within(scheda).getByTestId('occorrenze-wizard-start'));
    const guida = () => within(within(scheda).getByTestId('occorrenze-wizard'));
    const avanti = () => user.click(guida().getByRole('button', { name: /avanti/i }));
    fireEvent.change(guida().getByLabelText('Giorno'), { target: { value: traGiorni(11) } });
    await avanti();
    await avanti();
    fireEvent.change(guida().getByLabelText('Orario'), { target: { value: '08:00' } });
    await avanti();
    await user.click(guida().getByRole('button', { name: /va bene/i }));
    await user.click(salva(scheda));
    await user.click(guida().getByRole('button', { name: /ho finito/i }));

    risolvi({ ok: false, esito: 'non_si_sa', testo: 'x' });
    await waitFor(() => expect(salva(scheda)).toBeEnabled());
    await user.click(guida().getByRole('button', { name: /ho finito/i }));
    expect(within(scheda).getByTestId('occorrenza-row-1')).toBeInTheDocument();
  });

  it('il farmaco c e gia sul Mini senza orari: il «Salva» dopo e una modifica di quello', async () => {
    const user = userEvent.setup();
    const addFarmaco = vi.fn().mockResolvedValue({ ok: false, esito: 'orari_non_confermati', farmacoId: 42, testo: 'Il farmaco è sul Mini, i suoi orari no. Tocca di nuovo Salva per mandarli.' });
    const updateFarmaco = vi.fn().mockResolvedValue({ ok: true, id: 42 });
    apri({ actions: { addFarmaco, updateFarmaco } });
    const scheda = await schedaNuova(user);
    await user.click(salva(scheda));
    await within(scheda).findByText(/i suoi orari no/);
    await user.click(salva(scheda));
    await waitFor(() => expect(updateFarmaco).toHaveBeenCalledTimes(1));
    expect(updateFarmaco.mock.calls[0][0]).toBe(42);
    expect(addFarmaco).toHaveBeenCalledTimes(1);
  });

  it('l avviso e i due tasti stanno insieme, fermi al bordo in basso: si vedono senza scorrere', async () => {
    // Senza impaginazione, jsdom non misura: si guarda la struttura che li tiene
    // li. Fermo sul bordo ci sta solo un figlio diretto di cio che scorre.
    const user = userEvent.setup();
    const updateFarmaco = vi.fn().mockResolvedValueOnce({ ok: false, esito: 'non_si_sa', testo: 'x' });
    apri({ actions: { updateFarmaco } });
    await user.click(within(screen.getByTestId('farmaco-card-1')).getByRole('button'));
    const scheda = screen.getByTestId('farmaco-drawer');
    const piede = () => within(scheda).getByRole('button', { name: /^salv/i }).closest('footer');
    expect(piede()).not.toHaveClass('sticky');

    await user.type(within(scheda).getByLabelText('Note'), 'a digiuno');
    await user.click(salva(scheda));
    const avviso = await within(scheda).findByRole('alert');
    expect(piede()).toHaveClass('sticky', 'bottom-0');
    expect(piede().parentElement).toBe(scheda);
    expect(piede()).toContainElement(avviso);
    expect(piede()).toContainElement(within(scheda).getByRole('button', { name: /^annulla$/i }));
    // «Elimina» resta al suo posto, fuori: fermo accanto a «Salva» si toccherebbe per sbaglio.
    expect(piede()).not.toContainElement(within(scheda).getByRole('button', { name: /^elimina$/i }));

    // Chi corregge piu in alto e riprova da li deve vedere «Salvo...» dove ha toccato.
    updateFarmaco.mockImplementation(() => new Promise(() => {}));
    await user.click(salva(scheda));
    expect(within(piede()).getByText('Salvo...')).toBeInTheDocument();
    expect(piede()).toHaveClass('sticky', 'bottom-0');
  });

  it('una modifica salvata lo dice', async () => {
    const user = userEvent.setup();
    const showToast = vi.fn();
    apri({ actions: { updateFarmaco: vi.fn().mockResolvedValue({ ok: true, id: 1 }), showToast } });
    await user.click(within(screen.getByTestId('farmaco-card-1')).getByRole('button'));
    const scheda = screen.getByTestId('farmaco-drawer');
    await user.type(within(scheda).getByLabelText('Note'), 'a digiuno');
    await user.click(salva(scheda));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Pantorc 40mg: modifica salvata.'));
  });
});

describe('FarmaciTab: la scheda chiusa senza sapere com e andata', () => {
  const NON_SI_SA = { esito: 'non_si_sa', causa: null };
  const NON_PARTITO = { esito: 'non_si_sa', causa: 'offline' };
  const RIFIUTATO = { esito: 'non_salvato', causa: 'rifiuto' };
  const CORREGGE = 'corregge';

  /** Una scheda nuova, i suoi «Salva» ciascuno con la sua fine, poi «Annulla». */
  async function salvaEChiudi(passi) {
    const user = userEvent.setup();
    const addFarmaco = vi.fn();
    apri({ actions: { addFarmaco } });
    const scheda = await schedaNuova(user);
    for (const passo of passi) {
      if (passo === CORREGGE) {
        await user.type(within(scheda).getByLabelText(/^Nome/), ' bis');
      } else {
        addFarmaco.mockResolvedValueOnce({ ok: false, testo: 'x', ...passo });
        await user.click(salva(scheda));
        await waitFor(() => expect(salva(scheda)).toBeEnabled());
      }
    }
    await user.click(within(scheda).getByRole('button', { name: /^annulla$/i }));
  }

  it.each([
    ['non si sa', [NON_SI_SA]],
    ['non si sa, e il «Salva» dopo non parte', [NON_SI_SA, NON_PARTITO]],
  ])('%s: si chiude e basta, perche «modifiche non salvate» puo essere falso', async (_caso, passi) => {
    await salvaEChiudi(passi);
    expect(screen.queryByTestId('unsaved-changes-modal')).not.toBeInTheDocument();
    expect(screen.queryByTestId('farmaco-drawer')).not.toBeInTheDocument();
  });

  it.each([
    ['corretta dopo un non si sa', [NON_SI_SA, CORREGGE]],
    ['corretta dopo un non si sa, e la correzione non parte', [NON_SI_SA, CORREGGE, NON_PARTITO]],
    ['rifiutata dal Mini dopo un non si sa', [NON_SI_SA, RIFIUTATO]],
  ])('%s: lo chiede, perche quei dati di certo non sono salvati', async (_caso, passi) => {
    await salvaEChiudi(passi);
    expect(screen.getByTestId('unsaved-changes-modal')).toBeInTheDocument();
  });
});

describe('FarmaciTab: «Elimina» aspetta il Mini', () => {
  async function conferma(user) {
    await user.click(within(screen.getByTestId('farmaco-card-1')).getByRole('button'));
    await user.click(within(screen.getByTestId('farmaco-drawer')).getByRole('button', { name: /^elimina$/i }));
    return screen.getByTestId('confirm-modal');
  }

  it('al tocco si spegne e lo dice; un secondo tocco non manda niente', async () => {
    const user = userEvent.setup();
    let risolvi;
    const deleteFarmaco = vi.fn(() => new Promise((r) => { risolvi = r; }));
    apri({ actions: { deleteFarmaco } });
    const finestra = await conferma(user);
    await user.click(within(finestra).getByRole('button', { name: /^elimina$/i }));
    const attesa = within(finestra).getByRole('button', { name: 'Elimino...' });
    expect(attesa).toBeDisabled();
    expect(within(finestra).getByRole('button', { name: /^annulla$/i })).toBeDisabled();
    await user.click(attesa);
    expect(deleteFarmaco).toHaveBeenCalledTimes(1);
    risolvi({ ok: true });
    await waitFor(() => expect(screen.queryByTestId('farmaco-drawer')).not.toBeInTheDocument());
  });

  it('se non riesce la finestra resta aperta e dice perche', async () => {
    const user = userEvent.setup();
    const testo = 'Il telefono non è in rete: controlla la connessione, poi tocca di nuovo Elimina.';
    apri({ actions: { deleteFarmaco: vi.fn().mockResolvedValue({ ok: false, esito: 'non_salvato', testo }) } });
    const finestra = await conferma(user);
    await user.click(within(finestra).getByRole('button', { name: /^elimina$/i }));
    expect(await within(finestra).findByText(testo)).toBeInTheDocument();
    expect(within(finestra).getByRole('button', { name: /^elimina$/i })).toBeEnabled();
  });
});

describe('FarmaciTab: l elenco dice quello che non si sa ancora', () => {
  const INCERTO = {
    codice: 'c1', nome: 'Medrol 16mg', nomi: ['Medrol 16mg'], farmaco_id: null, noti: [1],
    impronta: 'x', inviata_ms: 1, stato: 'attesa',
  };

  it('in attesa: la riga c e, senza un tasto per toglierla', () => {
    apri({ stato: { salvataggiIncerti: [INCERTO] } });
    expect(screen.getByText("Non so ancora se Medrol 16mg è stato salvato. Rileggo l'elenco appena il Mini risponde.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /ho letto/i })).not.toBeInTheDocument();
  });

  it.each([
    [{ stato: 'salvato' }, 'Medrol 16mg è stato salvato.'],
    [{ stato: 'da_rifare' }, 'Medrol 16mg non è stato salvato: va aggiunto di nuovo.'],
    [{ stato: 'salvato', farmaco_id: 1 }, 'Le modifiche a Medrol 16mg sono state salvate.'],
    [{ stato: 'da_rifare', farmaco_id: 1 }, 'Le modifiche a Medrol 16mg non sono state salvate: vanno rifatte.'],
    [{ stato: 'assente', farmaco_id: 1 }, "Medrol 16mg non è più nell'elenco: le modifiche non sono state salvate."],
  ])('saputo com e andata lo dice, e la toglie il tocco: %o', async (extra, testo) => {
    const user = userEvent.setup();
    const hoLettoSalvataggio = vi.fn();
    apri({ stato: { salvataggiIncerti: [{ ...INCERTO, ...extra }] }, actions: { hoLettoSalvataggio } });
    expect(screen.getByText(testo)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /ho letto/i }));
    expect(hoLettoSalvataggio).toHaveBeenCalledWith('c1');
  });

  it('chi apre una scheda nuova fa rileggere l elenco', async () => {
    const user = userEvent.setup();
    const rileggiSalvataggi = vi.fn();
    apri({ stato: { salvataggiIncerti: [INCERTO] }, actions: { rileggiSalvataggi } });
    await user.click(screen.getByRole('button', { name: /nuovo farmaco/i }));
    expect(rileggiSalvataggi).toHaveBeenCalledTimes(1);
  });

  it('un farmaco senza orari lo dice sulla sua card', () => {
    apri({ stato: { farmaci: [PANTORC, { ...PANTORC, id: 2, nome: 'Eutirox 50' }] } });
    const avviso = 'Senza orari: non compare in Oggi. Toccalo per completarlo.';
    expect(within(screen.getByTestId('farmaco-card-2')).getByText(avviso)).toBeInTheDocument();
    expect(within(screen.getByTestId('farmaco-card-1')).queryByText(avviso)).not.toBeInTheDocument();
  });
});
