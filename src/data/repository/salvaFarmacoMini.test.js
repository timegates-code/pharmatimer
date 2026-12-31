// ============================================================
// Decisione 3 del 31/12/2026: un farmaco si salva con un invio solo.
// ============================================================
// apiClient e finto, le conversioni sono quelle vere di ApiRepository.
// SENTINEL_FO_PIN_API_SALVA

import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./apiClient.js', () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

import { salvaFarmacoMini } from './salvaFarmacoMini.js';
import { ApiRepository } from './ApiRepository.js';
import { apiClient } from './apiClient.js';
import { RepositoryError } from './RepositoryError.js';

const INVIO = { id: '11111111-2222-4333-8444-555555555555', n: 2 };
const RIGA = { dose_numero: 1, offset_minuti: 480, ancora_riferimento: 'assoluto', ora_prevista: '08:00', descrizione_momento: null };
const FARMACO = { nome: 'Medrol 16mg', tipo_frequenza: 'fisso', data_inizio: '2027-01-02', dosi_giornaliere: 1 };
const RIGA_MINI = { id: 31, utente_id: 2, farmaco_id: 42, ...RIGA, ora_prevista: '08:00:00', data_specifica: null };
const RISPOSTA = { id: 42, utente_id: 2, ...FARMACO, attivo: true, demo: false, intervallo_ore: null, orari: [RIGA_MINI] };

const salva = (richiesta) => salvaFarmacoMini(new ApiRepository({}), richiesta);

beforeEach(() => vi.resetAllMocks());

describe('salvaFarmacoMini: un invio solo, orari compresi', () => {
  it('farmaco nuovo: una richiesta sola, con gli orari, il codice della scheda e il numero dell invio', async () => {
    apiClient.post.mockResolvedValue(RISPOSTA);
    const r = await salva({ id: null, farmaco: FARMACO, orari: [{ ...RIGA, id: 9, farmaco_id: 5 }], invio: INVIO });

    expect(apiClient.post).toHaveBeenCalledTimes(1);
    const [url, corpo] = apiClient.post.mock.calls[0];
    expect(url).toBe('/api/farmaci');
    expect(corpo).toMatchObject({ nome: 'Medrol 16mg', attivo: true, invio_id: INVIO.id, invio_n: 2 });
    expect(corpo.orari).toEqual([RIGA]);
    expect(apiClient.get).not.toHaveBeenCalled();
    expect(apiClient.put).not.toHaveBeenCalled();

    expect(r.farmaco).toMatchObject({ id: 42, nome: 'Medrol 16mg', attivo: 1, demo: 0 });
    expect(r.farmaco).not.toHaveProperty('orari');
    expect(r.orari).toEqual([RIGA_MINI]);
  });

  it('modifica: una richiesta sola sul farmaco, senza rileggerlo prima', async () => {
    apiClient.put.mockResolvedValue(RISPOSTA);
    await salva({ id: 42, farmaco: { ...RISPOSTA, attivo: 1 }, orari: [RIGA], invio: INVIO });

    expect(apiClient.put).toHaveBeenCalledTimes(1);
    const [url, corpo] = apiClient.put.mock.calls[0];
    expect(url).toBe('/api/farmaci/42');
    for (const campo of ['id', 'utente_id', 'created_at', 'updated_at']) expect(corpo).not.toHaveProperty(campo);
    expect(corpo.orari).toEqual([RIGA]);
    expect(apiClient.get).not.toHaveBeenCalled();
  });

  it('un Mini di prima, che non conferma gli orari: partono con la richiesta di prima, sul farmaco appena scritto', async () => {
    const { orari: _orari, ...senza } = RISPOSTA;
    apiClient.post.mockResolvedValue(senza);
    apiClient.put.mockResolvedValue([RIGA_MINI]);
    const r = await salva({ id: null, farmaco: FARMACO, orari: [RIGA], invio: INVIO });

    expect(apiClient.put).toHaveBeenCalledWith('/api/farmaci/42/orari', [RIGA]);
    expect(r.farmaco.id).toBe(42);
    expect(r.orari).toEqual([RIGA_MINI]);
  });

  it('un Mini di prima, e gli orari non passano: lo dice portando il numero del farmaco', async () => {
    const { orari: _orari, ...senza } = RISPOSTA;
    apiClient.post.mockResolvedValue(senza);
    apiClient.put.mockRejectedValue(new RepositoryError({ code: 'DB_UNAVAILABLE', message: 'giu' }));
    const err = await salva({ id: null, farmaco: FARMACO, orari: [RIGA], invio: INVIO }).catch((e) => e);

    expect(err).toBeInstanceOf(RepositoryError);
    expect(err).toMatchObject({ code: 'ORARI_NON_CONFERMATI', farmacoId: 42 });
  });

  it('un 2xx che non si legge non e una conferma e non e un rifiuto', async () => {
    apiClient.post.mockResolvedValue({});
    const err = await salva({ id: null, farmaco: FARMACO, orari: [RIGA], invio: INVIO }).catch((e) => e);
    expect(err).toMatchObject({ code: 'RISPOSTA_ILLEGGIBILE' });
    expect(apiClient.put).not.toHaveBeenCalled();
  });

  it('un rifiuto del Mini sale com e, col suo motivo', async () => {
    const rifiuto = new RepositoryError({ code: 'CONSTRAINT_VIOLATION', message: 'La data di inizio è già passata.' });
    apiClient.post.mockRejectedValue(rifiuto);
    await expect(salva({ id: null, farmaco: FARMACO, orari: [RIGA], invio: INVIO })).rejects.toBe(rifiuto);
  });
});
