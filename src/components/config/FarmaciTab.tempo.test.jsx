// ============================================================
// Che cosa cambia da se nella scheda del farmaco, e dopo quanto tempo.
// SENTINEL_FO_PIN_SCHEDA_NEL_TEMPO
// ============================================================
// Il provider vero, con un repository finto e l'orologio in mano al test: la riga «Non
// so ancora se ...» in cima a una scheda nuova (decisione 1 della sera del 31/12/2026) e
// la mezzanotte a scheda aperta.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, configure, fireEvent, render, screen, within } from '@testing-library/react';

const { repoMock } = vi.hoisted(() => {
  const mk = (val) => vi.fn().mockResolvedValue(val);
  return {
    repoMock: {
      getProfili: vi.fn(), getFarmaci: mk([]), getAllOrari: mk([]), getAllSettings: mk([]), getLogByRange: mk([]),
      drainOutbox: mk(0), salvaFarmaco: vi.fn(), leggiElenco: vi.fn(),
    },
  };
});

vi.mock('../../data/repository/index.js', () => ({ repo: repoMock, shouldUseApiRepo: () => false }));

import { AppProvider } from '../../state/AppContext.jsx';
import { RepositoryError } from '../../data/repository/RepositoryError.js';
import FarmaciTab from './FarmaciTab.jsx';

configure({ getElementError: (messaggio) => new Error(String(messaggio).split('\n')[0]) });

const PROFILO = {
  id: 1, nome_profilo: 'Standard', ora_sveglia: '07:00', ora_colazione: '07:30', ora_pranzo: '13:00', ora_cena: '20:30',
  ora_sonno: '23:30', attivo: 1,
};
const NON_SO = "Non so ancora se Medrol 16mg è stato salvato. Rileggo l'elenco appena il Mini risponde.";

const passa = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const tocca = async (elemento) => {
  await act(async () => { fireEvent.click(elemento); });
  await passa(0);
};
const scheda = () => screen.getByTestId('farmaco-drawer');
const tasto = (nome) => within(scheda()).getByRole('button', { name: nome });
const scrivi = (campo, valore) => fireEvent.change(within(scheda()).getByLabelText(campo), { target: { value: valore } });

/** L'elenco del Mini col farmaco dell'ultimo «Salva», come se lo avesse scritto. */
function conQuelloMandato() {
  const { farmaco, orari } = repoMock.salvaFarmaco.mock.calls.at(-1)[0];
  return { farmaci: [{ ...farmaco, id: 77 }], orari: orari.map((o, i) => ({ ...o, id: 770 + i, farmaco_id: 77 })) };
}

async function apri(quando) {
  vi.setSystemTime(new Date(quando));
  render(<AppProvider><FarmaciTab /></AppProvider>);
  await passa(0);
  await tocca(screen.getByRole('button', { name: /nuovo farmaco/i }));
  scrivi(/^Nome/, 'Medrol 16mg');
  await tocca(within(scheda()).getByLabelText('Fisso'));
  scrivi(/^Relazione/, 'dopo');
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  repoMock.getProfili.mockResolvedValue([PROFILO]);
  repoMock.salvaFarmaco.mockReset();
  repoMock.salvaFarmaco.mockRejectedValue(
    Object.assign(new RepositoryError({ code: 'SALVATAGGIO', message: 'x' }), { esito: 'non_si_sa' })
  );
  repoMock.leggiElenco.mockReset();
  repoMock.leggiElenco.mockResolvedValue(null);
});
afterEach(() => vi.useRealTimers());

describe('un salvataggio di cui non si sa', () => {
  it('in cima a una scheda nuova lo dice, e si scioglie li: entro 15 secondi da quando il Mini risponde', async () => {
    // SENTINEL_FO_PIN_RIGA_NELLA_SCHEDA
    await apri('2027-01-02T07:00:00');
    await tocca(tasto(/^salva$/i));
    await tocca(tasto(/^annulla$/i));
    await tocca(screen.getByRole('button', { name: /nuovo farmaco/i }));
    expect(within(scheda()).getByText(NON_SO)).toBeInTheDocument();

    repoMock.leggiElenco.mockResolvedValue(conQuelloMandato());
    await passa(15_000);
    expect(within(scheda()).getByText('Medrol 16mg è stato salvato.')).toBeInTheDocument();
    await passa(120_000);
    expect(within(scheda()).getByText('Medrol 16mg è stato salvato.')).toBeInTheDocument();
    await tocca(tasto(/ho letto/i));
    expect(within(scheda()).queryByText('Medrol 16mg è stato salvato.')).not.toBeInTheDocument();
  });

  it('nella scheda che lo ha mandato lo dice una volta sola, accanto ai tasti, e si scioglie li entro 15 secondi', async () => {
    // SENTINEL_FO_PIN_SUO_ESITO
    await apri('2027-01-02T07:00:00');
    await tocca(tasto(/^salva$/i));
    expect(within(scheda()).queryByText(NON_SO)).not.toBeInTheDocument();
    expect(within(scheda()).getByText(/^Non so se è stato salvato/)).toBeInTheDocument();

    repoMock.leggiElenco.mockResolvedValue(conQuelloMandato());
    await passa(15_000);
    expect(within(scheda()).getByText('Medrol 16mg è stato salvato.')).toBeInTheDocument();
    expect(within(scheda()).queryByText(/^Non so/)).not.toBeInTheDocument();
    await tocca(tasto(/^annulla$/i));
    expect(screen.queryByTestId('unsaved-changes-modal')).not.toBeInTheDocument();
    expect(screen.queryByTestId('farmaco-drawer')).not.toBeInTheDocument();
  });

  it('se non e stato salvato lo dice, coi dati ancora li, e chiudendo lo chiede', async () => {
    await apri('2027-01-02T07:00:00');
    await tocca(tasto(/^salva$/i));
    repoMock.leggiElenco.mockResolvedValue({ farmaci: [], orari: [] });
    await passa(120_000);
    expect(within(scheda()).getByText('Non è stato salvato. I dati sono ancora qui: tocca di nuovo Salva.')).toBeInTheDocument();
    await tocca(tasto(/^annulla$/i));
    expect(screen.getByTestId('unsaved-changes-modal')).toBeInTheDocument();
  });
});

describe('la mezzanotte, a scheda aperta', () => {
  it('un inizio che era oggi si spegne da se, entro un minuto', async () => {
    // SENTINEL_FO_PIN_MEZZANOTTE_SCHEDA
    await apri('2027-01-13T23:59:30');
    scrivi('Data inizio', '2027-01-13');
    expect(tasto(/^salva$/i)).toBeEnabled();
    await passa(60_000);
    expect(tasto(/^salva$/i)).toBeDisabled();
    expect(within(scheda()).getByText("L'inizio è il 13 gennaio, che è già passato: scegli un altro giorno.")).toBeInTheDocument();
  });

  it('l inizio proposto e il giorno dopo anche nelle due notti del cambio d ora', async () => {
    // SENTINEL_FO_PIN_DOMANI -- 27 marzo 23:30 piu 24 ore e gia il 29; 31 ottobre 00:30 piu 24 ore e ancora il 31.
    await apri('2027-03-27T23:30:00');
    expect(within(scheda()).getByLabelText('Data inizio')).toHaveValue('2027-03-28');
    await tocca(tasto(/^annulla$/i));
    await tocca(screen.getByRole('button', { name: /scarta/i }));
    vi.setSystemTime(new Date('2027-10-31T00:30:00'));
    await tocca(screen.getByRole('button', { name: /nuovo farmaco/i }));
    await tocca(within(scheda()).getByLabelText('Fisso'));
    expect(within(scheda()).getByLabelText('Data inizio')).toHaveValue('2027-11-01');
  });
});
