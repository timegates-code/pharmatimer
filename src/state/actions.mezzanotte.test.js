// ============================================================
// Midnight with the Mini that does not answer: the plan is read from the copy on
// the phone, and the presa of a dose that left the plan still counts for the
// rules 2 and 3 (answer to the stop of 2026-12-30).
// SENTINEL_RA_MEZZANOTTE_COPIA_SUITE
// ============================================================
// The real SyncRepository over the real copy (Dexie, under fake-indexeddb): only
// the Mini is fake, and it can be switched off. Only Date is faked: the
// guardian has its own timers.
//
// Order matters: `fake-indexeddb/auto` first, so that db.js finds indexedDB.

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { db } from '../data/db.js';
import { LocalRepository } from '../data/repository/LocalRepository.js';
import { SyncRepository } from '../data/repository/SyncRepository.js';
import { RepositoryError } from '../data/repository/RepositoryError.js';
import { createActions } from './actions.js';
import { reducer, initialState } from './reducer.js';
import { selectStatiCard } from './selectors.js';

const PROFILO = {
  id: 1, nome_profilo: 'Test', ora_sveglia: '07:00', ora_colazione: '08:00', ora_pranzo: '13:00', ora_cena: '20:00',
  ora_sonno: '23:00', attivo: 1,
};
const FARMACO = {
  id: 1, nome: 'Prova', funzione: '', tipo_frequenza: 'fisso', intervallo_ore: null, intervallo_minimo_ore: null,
  dosi_giornaliere: 2, relazione_pasto: 'indifferente', data_inizio: '2026-12-01', data_fine: null, attivo: 1,
};
const ORARI = [
  { id: 1, farmaco_id: 1, dose_numero: 1, offset_minuti: 480, ancora_riferimento: 'assoluto' },
  { id: 2, farmaco_id: 1, dose_numero: 2, offset_minuti: 1410, ancora_riferimento: 'assoluto' },
];
const DI_IERI = '2026-12-29-1-1';
const TARDI = '2026-12-30-1-2';

let miniAcceso;

/** The Mini: its rows, and its answers while it is on. */
function mini() {
  const righe = new Map();
  const risponde = async (valore) => {
    if (!miniAcceso) throw new RepositoryError({ code: 'DB_UNAVAILABLE', message: 'spento' });
    return valore();
  };
  return {
    // The profile and the settings live on the phone (ApiRepository delegates).
    getProfili: async () => [PROFILO],
    getAllSettings: async () => [],
    getFarmaci: () => risponde(() => [FARMACO]),
    getAllOrari: () => risponde(() => ORARI),
    getLogByRange: (da, a) => risponde(() => [...righe.values()].filter((l) => l.data >= da && l.data <= a)),
    getLogByFarmacoData: (_id, data) => risponde(() => [...righe.values()].filter((l) => l.data === data)),
    upsertLog: (farmaco_id, data, dose_numero, patch) => risponde(() => {
      const riga = { id: righe.size + 1, ...patch, farmaco_id, data, dose_numero };
      righe.set(`${data}-${farmaco_id}-${dose_numero}`, riga);
      return riga;
    }),
  };
}

/** The app, opened over the copy this phone has. */
async function apri(api) {
  let state = { ...initialState };
  const actions = createActions({
    dispatch: (a) => {
      state = reducer(state, a);
    },
    getState: () => state,
    repo: new SyncRepository(api, new LocalRepository(), { sonda: async () => false }),
  });
  await actions.init();
  return { actions, stato: () => state, card: (key) => selectStatiCard(state).get(key) };
}

const orologio = (iso) => vi.setSystemTime(new Date(iso));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  miniAcceso = true;
  localStorage.clear();
  if (!db.isOpen()) await db.open();
  await Promise.all([db.farmaci, db.orari_base, db.log_assunzioni, db.outbox].map((t) => t.clear()));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('a mezzanotte il Mini non risponde, e il piano viene dalla copia del telefono', () => {
  it('la presa di una dose di ieri registrata alle 23:55 tiene la 23:30 da registrare, anche riaprendo l app', async () => {
    // SENTINEL_RA_PIN_MEZZANOTTE_COPIA
    const api = mini();
    orologio('2026-12-30T23:55:00');
    const app = await apri(api);
    expect(await app.actions.presa(DI_IERI)).toEqual({ ok: true });
    expect(app.card(TARDI)).toBe('da_registrare');

    miniAcceso = false;
    orologio('2026-12-31T00:05:00');
    await app.actions.rebuildPlan();
    expect(app.stato().senzaCollegamento).toBe(true);
    expect(app.stato().plan.some((e) => e.key === DI_IERI)).toBe(false);
    expect(app.card(TARDI)).toBe('da_registrare');

    const riaperta = await apri(api);
    expect(riaperta.stato().senzaCollegamento).toBe(true);
    expect(riaperta.card(TARDI)).toBe('da_registrare');
  });

  it('il verso che lascia fare: senza quella presa la 23:30 della copia tiene PRESA fino al suo T + n', async () => {
    const api = mini();
    orologio('2026-12-30T23:55:00');
    const app = await apri(api);
    miniAcceso = false;
    orologio('2026-12-31T00:05:00');
    await app.actions.rebuildPlan();
    expect(app.card(TARDI)).toBe('copia');
    orologio('2026-12-31T00:30:00');
    expect(app.card(TARDI)).toBe('da_registrare');
  });
});
