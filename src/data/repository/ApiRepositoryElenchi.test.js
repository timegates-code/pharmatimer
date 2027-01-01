// ============================================================
// Una risposta del Mini che non si legge non vale mai come un elenco vuoto.
// Causa 6 della fase 1, decisione 1 dell'1/1/2027.
// ============================================================
// Di finto c'e solo `fetch`: apiClient e le conversioni di ApiRepository sono quelli
// veri. Che cosa ne fa il telefono sta in SyncRepository.illeggibile.test.js.
// SENTINEL_QV_PIN_ELENCHI

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ApiRepositoryElenchi } from './ApiRepositoryElenchi.js';
import { ApiRepository } from './ApiRepository.js';
import { RepositoryError } from './RepositoryError.js';
import { ILLEGGIBILI, miniDiProva } from '../../test/miniDiProva.js';

const IERI = '2027-01-14';
const OGGI = '2027-01-15';
const DOMANI = '2027-01-16';

const farmaco = (id, nome) => ({
  id, utente_id: 2, nome, tipo_frequenza: 'intervallo', intervallo_ore: '8.0', intervallo_minimo_ore: '6.5', attivo: true, demo: false,
});
const orario = (id, farmaco_id, dose_numero) => ({
  id, utente_id: 2, farmaco_id, dose_numero, offset_minuti: 480 * dose_numero, ancora_riferimento: 'assoluto',
});
const riga = (id, farmaco_id, data) => ({ id, farmaco_id, data, dose_numero: 1, stato: 'presa', ora_effettiva: `${data}T08:02:00` });

// Le quattro letture, e le due che passano da loro per un farmaco solo.
const LETTURE = [
  ['i farmaci', /^GET \/api\/farmaci$/, (r) => r.getFarmaci()],
  ['gli orari di un farmaco', /^GET .*\/1\/orari$/, (r) => r.getOrariByFarmaco(1)],
  ['tutti gli orari, e non si leggono quelli di uno solo', /^GET .*\/2\/orari$/, (r) => r.getAllOrari()],
  ['il registro, e non si leggono i farmaci', /^GET \/api\/farmaci$/, (r) => r.getLogByRange(IERI, DOMANI)],
  ['il registro, e non si legge quello di uno solo', /^GET .*\/2\/log\?/, (r) => r.getLogByRange(IERI, DOMANI)],
  ['il registro di un giorno', /^GET .*\/1\/log\?/, (r) => r.getLogByFarmacoData(1, OGGI)],
];
const CASI = LETTURE.flatMap(([lettura, rotta, leggi]) => ILLEGGIBILI.map(([come, testo]) => [lettura, come, rotta, testo, leggi]));

// Leggono quello che c'e, e lo riscrivono cambiato.
const SCRITTURE = [
  ['addOrario', /^GET .*\/orari$/, (r) => r.addOrario(orario(13, 1, 3))],
  ['updateOrario', /^GET .*\/orari$/, (r) => r.updateOrario(11, { offset_minuti: 600 })],
  ['deleteOrario', /^GET .*\/orari$/, (r) => r.deleteOrario(11)],
  ['updateFarmaco', /^GET \/api\/farmaci$/, (r) => r.updateFarmaco(1, { nome: 'Altro' })],
];

let mini;
let api;

beforeEach(() => {
  localStorage.setItem('pharmatimer.userToken', 'prova');
  mini = miniDiProva({
    farmaci: [farmaco(1, 'Medrol 16mg'), farmaco(2, 'Eutirox 50')],
    orari: [orario(11, 1, 1), orario(12, 1, 2), orario(21, 2, 1)],
    registro: [riga(101, 1, OGGI), riga(102, 2, OGGI)],
  });
  vi.stubGlobal('fetch', mini.fetch);
  api = new ApiRepositoryElenchi({});
});
afterEach(() => vi.unstubAllGlobals());

describe('un 2xx che non si legge', () => {
  it.each(CASI)('%s, %s: vale come il Mini che non risponde', async (_lettura, _come, rotta, testo, leggi) => {
    mini.guasta(rotta, testo);
    const err = await leggi(api).catch((e) => e);
    expect(err).toBeInstanceOf(RepositoryError);
    expect(err).toMatchObject({ code: 'DB_UNAVAILABLE' });
  });

  it.each(SCRITTURE)('%s: se non legge quello che c e, non scrive niente', async (_metodo, rotta, scrivi) => {
    for (const [, testo] of ILLEGGIBILI) {
      mini.guasta(rotta, testo, 1);
      await expect(scrivi(api)).rejects.toMatchObject({ code: 'DB_UNAVAILABLE' });
    }
    expect(mini.mandate(/^(?!GET )/)).toEqual([]);
  });
});

describe('un elenco che si legge', () => {
  it('davvero vuoto resta vuoto, in ogni lettura', async () => {
    mini.orari = [];
    mini.registro = [];
    for (const [, , leggi] of LETTURE.slice(1)) await expect(leggi(api)).resolves.toEqual([]);
    mini.farmaci = [];
    for (const [, , leggi] of LETTURE) await expect(leggi(api)).resolves.toEqual([]);
  });

  it('e quello di ApiRepository, con le sue conversioni', async () => {
    const prima = new ApiRepository({});
    for (const [, , leggi] of LETTURE) {
      const letto = await leggi(api);
      expect(letto.length).toBeGreaterThan(0);
      expect(letto).toEqual(await leggi(prima));
    }
    expect((await api.getFarmaci())[0]).toMatchObject({ attivo: 1, demo: 0, intervallo_ore: 8, intervallo_minimo_ore: 6.5 });
  });
});
