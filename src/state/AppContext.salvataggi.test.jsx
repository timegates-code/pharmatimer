// ============================================================
// Finche non si sa com'e finito un salvataggio, l'elenco si rilegge in fretta.
// ============================================================
// Risposta di Roberto alla chiusura del 31/12/2026: col Mini di nuovo
// raggiungibile dopo 5 secondi, la riga «Non so ancora se ...» si scioglieva dopo
// 115, per il freno di un minuto delle registrazioni. In quel tempo il farmaco si
// puo aggiungere un'altra volta, e diventano due.
//
// Il provider vero con un repository finto: qui si guardano gli eventi e il tempo.
// SENTINEL_FO_PIN_RILETTURA_IN_FRETTA

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useEffect } from 'react';
import { render, act } from '@testing-library/react';

const { repoMock } = vi.hoisted(() => {
  const mk = (val) => vi.fn().mockResolvedValue(val);
  return {
    repoMock: {
      getProfili: vi.fn(),
      getFarmaci: mk([]),
      getAllOrari: mk([]),
      getAllSettings: mk([]),
      getLogByRange: mk([]),
      drainOutbox: mk(0),
      salvaFarmaco: vi.fn(),
      leggiElenco: vi.fn(),
    },
  };
});

vi.mock('../data/repository/index.js', () => ({ repo: repoMock, shouldUseApiRepo: () => false }));

import { AppProvider, useAppContext } from './AppContext.jsx';
import { RepositoryError } from '../data/repository/RepositoryError.js';

const PROFILO = {
  id: 1, nome_profilo: 'Standard', ora_sveglia: '07:00', ora_colazione: '07:30',
  ora_pranzo: '13:00', ora_cena: '20:00', ora_sonno: '23:30', attivo: 1,
};
const FARMACO = {
  nome: 'Medrol 16mg', principio_attivo: null, funzione: null, tipo_frequenza: 'fisso',
  intervallo_ore: null, intervallo_minimo_ore: null, dosi_giornaliere: 1, relazione_pasto: 'dopo',
  dettaglio_pasto: null, note: null, data_inizio: '2027-01-02', data_fine: null,
};
const ORARIO = {
  dose_numero: 1, offset_minuti: 480, ancora_riferimento: 'assoluto', descrizione_momento: null, ora_prevista: '08:00',
};
const ELENCO = {
  farmaci: [{ id: 77, ...FARMACO, attivo: 1, demo: 0 }],
  orari: [{ id: 770, farmaco_id: 77, ...ORARIO }],
};

const EVENTI = [
  ['al ritorno della rete', () => window.dispatchEvent(new Event('online'))],
  ['al ritorno in primo piano', () => document.dispatchEvent(new Event('visibilitychange'))],
];

let contesto = null;

function Sonda() {
  const c = useAppContext();
  useEffect(() => {
    contesto = c;
  }, [c]);
  return null;
}

const passa = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const righe = () => contesto.state.salvataggiIncerti.map((r) => r.stato);

async function apri() {
  render(<AppProvider><Sonda /></AppProvider>);
  await passa(0);
  expect(contesto.state.status).toBe('ready');
}

/** L'app aperta, e un «Salva» senza risposta: la rilettura subito dopo non riesce. */
async function apriConUnDubbio() {
  await apri();
  await act(async () => { await contesto.actions.addFarmaco(FARMACO, [ORARIO], { id: 'scheda-1', n: 1 }); });
  await passa(0);
  expect(righe()).toEqual(['attesa']);
  repoMock.leggiElenco.mockClear();
}

beforeEach(() => {
  localStorage.clear();
  contesto = null;
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2027-01-02T07:00:00'));
  repoMock.getProfili.mockResolvedValue([PROFILO]);
  repoMock.salvaFarmaco.mockRejectedValue(
    Object.assign(new RepositoryError({ code: 'SALVATAGGIO', message: 'x' }), { esito: 'non_si_sa' })
  );
  repoMock.leggiElenco.mockReset();
  repoMock.leggiElenco.mockResolvedValue(null);
});

afterEach(() => vi.useRealTimers());

describe('un salvataggio di cui non si sa: l elenco si rilegge in fretta', () => {
  it.each(EVENTI)('%s subito, e non dopo il minuto delle registrazioni', async (_quando, evento) => {
    await apriConUnDubbio();
    await passa(5_000);
    repoMock.leggiElenco.mockResolvedValue(ELENCO);
    await act(async () => { evento(); });
    await passa(0);
    expect(righe()).toEqual(['salvato']);
  });

  it('altrimenti ogni 15 secondi, e quando si sa smette', async () => {
    await apriConUnDubbio();
    await passa(15_000);
    expect(repoMock.leggiElenco).toHaveBeenCalledTimes(1);
    repoMock.leggiElenco.mockResolvedValue(ELENCO);
    await passa(15_000);
    expect(righe()).toEqual(['salvato']);
    expect(repoMock.leggiElenco).toHaveBeenCalledTimes(2);
    await passa(120_000);
    expect(repoMock.leggiElenco).toHaveBeenCalledTimes(2);
  });

  it('una lettura per volta: chi la chiede intanto aspetta quella, e un altra parte solo se non e riuscita', async () => {
    await apriConUnDubbio();
    const risposte = [];
    repoMock.leggiElenco.mockImplementation(() => new Promise((rendi) => { risposte.push(rendi); }));
    for (const [, evento] of EVENTI) await act(async () => { evento(); });
    await passa(30_000);
    expect(risposte).toHaveLength(1);

    await act(async () => { risposte[0](null); });
    await passa(0);
    expect(risposte).toHaveLength(2);
    await act(async () => { risposte[1](ELENCO); });
    await passa(0);
    expect(righe()).toEqual(['salvato']);
    expect(risposte).toHaveLength(2);
  });

  it('senza niente in attesa non si legge niente', async () => {
    await apri();
    for (const [, evento] of EVENTI) await act(async () => { evento(); });
    await passa(120_000);
    expect(repoMock.leggiElenco).not.toHaveBeenCalled();
  });
});
