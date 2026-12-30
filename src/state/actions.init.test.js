// ============================================================
// actions.init() -- thunk tests.
// ============================================================
//
// Until 2026-12-30 this file pinned the list of the prese that init() rebuilt
// from the log, for the check that undid "the last presa". Decision 8 of that
// day removed both: a presa is undone from its own card (OggiView.tocchi.test
// .jsx), so init() keeps no order of the prese that could be wrong.
//
// Strategy: stub repo methods with vi.fn, invoke createActions().init()
// directly, capture dispatched actions.
//
// Environment: node — no DOM needed; createActions is pure JS.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createActions } from './actions.js';

const TODAY = '2026-04-21';
const YESTERDAY = '2026-04-20';

// Minimal viable seed shared across tests.
const PROFILO_ATTIVO = {
  id: 1,
  nome_profilo: 'Test',
  ora_sveglia: '07:00',
  ora_colazione: '08:00',
  ora_pranzo: '13:00',
  ora_cena: '20:00',
  ora_sonno: '23:00',
  attivo: 1,
};

const FARMACO = {
  id: 10,
  nome: 'TestMed',
  tipo_frequenza: 'fisso',
  intervallo_ore: null,
  intervallo_minimo_ore: null,
  dosi_giornaliere: 2,
  relazione_pasto: 'indifferente',
  data_inizio: '2020-01-01',
  data_fine: null,
  attivo: 1,
};

const ORARI = [
  { id: 1, farmaco_id: 10, dose_numero: 1, offset_minuti: 0, ancora_riferimento: 'colazione' },
  { id: 2, farmaco_id: 10, dose_numero: 2, offset_minuti: 0, ancora_riferimento: 'pranzo' },
];

/** Build a fake repo. getLogByRange returns the configured logs. */
function makeRepo(rangeLogs = []) {
  return {
    getProfili: vi.fn().mockResolvedValue([PROFILO_ATTIVO]),
    getFarmaci: vi.fn().mockResolvedValue([FARMACO]),
    getAllOrari: vi.fn().mockResolvedValue(ORARI),
    getAllSettings: vi.fn().mockResolvedValue({}),
    getLogByRange: vi.fn().mockResolvedValue(rangeLogs),
    // Kept as a spy to verify it is NO LONGER called after §6.75.
    getLogByDataStato: vi.fn().mockResolvedValue([]),
  };
}

/**
 * Drive an init() cycle and return the list of dispatched actions.
 */
async function runInit({ repo }) {
  const dispatched = [];
  const dispatch = (a) => dispatched.push(a);
  const getState = () => ({ simulatedNow: null });

  const actions = createActions({ dispatch, getState, repo });
  await actions.init();
  return dispatched;
}

describe('actions.init() — le prese di ieri e di oggi', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${TODAY}T10:30:00`));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('entrano nel piano con la loro ora, e nessun elenco ne sceglie una come ultima (decisione 8 del 30/12)', async () => {
    const presa = (data, dose_numero, ora_effettiva) => ({
      farmaco_id: 10, data, dose_numero, ora_prevista: '08:00', ora_effettiva, stato: 'presa',
    });
    const repo = makeRepo([
      presa(TODAY, 1, `${TODAY}T08:02:00`),
      presa(YESTERDAY, 2, `${TODAY}T00:10:00`),
    ]);
    const dispatched = await runInit({ repo });

    const { plan } = dispatched.find((a) => a.type === 'INIT_SUCCESS').payload;
    const prese = plan.filter((e) => e.stato === 'presa').map((e) => `${e.key} ${e.ora_effettiva}`);
    expect(prese).toEqual([
      `${YESTERDAY}-10-2 ${TODAY}T00:10:00`,
      `${TODAY}-10-1 ${TODAY}T08:02:00`,
    ]);
    expect(dispatched.map((a) => a.type).filter((t) => /PRESO/.test(t))).toEqual([]);
    expect(repo.getLogByDataStato).not.toHaveBeenCalled();
  });
});

// SENTINEL_N5QC_CP4BIS_INIT_CODE_TEST -- drift-N53 (M1): il catch di init()
// deve PROPAGARE err.code (es. UNAUTHORIZED) in INIT_ERROR.payload.code, cosi
// SessionExpiryGate puo auto-clear un token stale al reload. Rami preesistenti
// NO_ACTIVE_PROFILE / INIT_FAILED preservati (verificati dai test sopra).
describe('actions.init() — propagazione err.code nel catch (CP4-bis drift-N53)', () => {
  it('propaga UNAUTHORIZED in INIT_ERROR.payload.code', async () => {
    const repo = makeRepo([]);
    const authErr = new Error('Token non valido');
    authErr.code = 'UNAUTHORIZED';
    repo.getProfili = vi.fn().mockRejectedValue(authErr);

    const dispatched = await runInit({ repo });

    const initError = dispatched.find((a) => a.type === 'INIT_ERROR');
    expect(initError).toBeDefined();
    expect(initError.payload.code).toBe('UNAUTHORIZED');
    expect(initError.payload.message).toBe('Token non valido');
  });

  it('ripiega su INIT_FAILED quando err non ha code', async () => {
    const repo = makeRepo([]);
    repo.getProfili = vi.fn().mockRejectedValue(new Error('boom generico'));

    const dispatched = await runInit({ repo });

    const initError = dispatched.find((a) => a.type === 'INIT_ERROR');
    expect(initError).toBeDefined();
    expect(initError.payload.code).toBe('INIT_FAILED');
  });
});
