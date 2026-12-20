// @vitest-environment node
// ============================================================
// S2a -- the triggers no longer drain: they REREAD (decision 1 of
// 2026-11-12). The file keeps its historical name; until CS-4.26 it pinned
// the drain thunk, which S2a removed together with the drain itself.
// SENTINEL_S2A_RILETTURA_SUITE
// ============================================================
//
// What is pinned here, and nowhere else:
//   - no thunk of the bag sends anything by itself: there is no drain, and
//     init plus the reread never call a write of the repository;
//   - the reread classifies only the outcomes that block a card and are
//     not in flight, removes the registered ones, rebuilds the plan when
//     the Mini answered or the latch was on, and is throttled;
//   - "Elimina" of a presa leaves the dose classified by a reread;
//   - none of these thunks ever throws.
//
// Time through `vi.spyOn(Date, 'now')`. Environment `node`.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createActions } from './actions.js';
import { RILETTURA_THROTTLE_MS } from '../domain/constants.js';

const T0 = 1_700_000_000_000;

const PROFILO = {
  id: 1,
  nome_profilo: 'Test',
  ora_sveglia: '07:00',
  ora_colazione: '08:00',
  ora_pranzo: '13:00',
  ora_cena: '20:00',
  ora_sonno: '23:00',
  attivo: 1,
};

function statoBase(extra = {}) {
  return {
    status: 'ready',
    profiloAttivo: PROFILO,
    farmaci: [],
    orari: [],
    impostazioni: {},
    plan: [],
    lastBuiltForDay: null,
    senzaCollegamento: false,
    ...extra,
  };
}

function esitoAperto(chiave, extra = {}) {
  const [a, m, g, farmaco, dose] = chiave.split('-');
  return {
    chiave,
    farmaco_id: Number(farmaco),
    data: `${a}-${m}-${g}`,
    dose_numero: Number(dose),
    esito: 'da_verificare',
    causa: 'mini',
    op: 'presa',
    presa: true,
    ora_tocco: `${a}-${m}-${g}T08:02:00`,
    inviata_ms: T0 - 10 * 60_000,
    bersaglio: { stato: 'presa' },
    ...extra,
  };
}

function makeRepo(overrides = {}) {
  return {
    getProfili: vi.fn().mockResolvedValue([PROFILO]),
    getFarmaci: vi.fn().mockResolvedValue([]),
    getAllOrari: vi.fn().mockResolvedValue([]),
    getAllSettings: vi.fn().mockResolvedValue([]),
    getLogByRange: vi.fn().mockResolvedValue([]),
    upsertLogsBatch: vi.fn().mockResolvedValue([]),
    leggiEsiti: vi.fn().mockReturnValue({}),
    salvaEsiti: vi.fn().mockResolvedValue(undefined),
    elencaRimaste: vi.fn().mockResolvedValue([]),
    rileggiEsiti: vi.fn().mockResolvedValue({ esiti: [], registrate: [], risposto: false }),
    inviaRimasta: vi.fn().mockResolvedValue({ esito: 'inviata' }),
    eliminaRimasta: vi.fn().mockResolvedValue(null),
    ascoltaEsiti: vi.fn().mockReturnValue(() => {}),
    ...overrides,
  };
}

function build(repo, stato = statoBase()) {
  const dispatch = vi.fn();
  const actions = createActions({ dispatch, getState: () => stato, repo });
  return { actions, dispatch };
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(T0);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('S2a -- niente parte da solo', () => {
  it('il sacco delle azioni non ha piu un drain, e init non scrive niente', async () => {
    // SENTINEL_S2A_PIN_NIENTE_DRAIN
    const repo = makeRepo({ drainOutbox: vi.fn().mockResolvedValue(1) });
    const { actions } = build(repo);
    expect(actions.drainOutbox).toBeUndefined();
    await actions.init();
    await actions.rileggiEsiti({ forza: true });
    expect(repo.drainOutbox).not.toHaveBeenCalled();
    expect(repo.upsertLogsBatch).not.toHaveBeenCalled();
    expect(repo.inviaRimasta).not.toHaveBeenCalled();
  });

  it('init legge gli esiti e le rimaste prima del piano, e ascolta gli esiti tardivi', async () => {
    const rimasta = { id: 7, op: 'presa', stato: 'pending', logs: [] };
    const repo = makeRepo({ elencaRimaste: vi.fn().mockResolvedValue([rimasta]) });
    const { actions, dispatch } = build(repo);
    await actions.init();
    expect(repo.leggiEsiti).toHaveBeenCalled();
    expect(repo.ascoltaEsiti).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_RIMASTE', payload: [rimasta] });
  });
});

describe('S2a -- la rilettura dei trigger', () => {
  it('senza esiti aperti e col latch spento non chiede niente al Mini', async () => {
    const repo = makeRepo();
    const { actions } = build(repo);
    await actions.rileggiEsiti({ forza: true });
    expect(repo.rileggiEsiti).not.toHaveBeenCalled();
    expect(repo.getLogByRange).not.toHaveBeenCalled();
  });

  it('rilegge gli esiti aperti, toglie i registrati e ricostruisce il piano quando il Mini risponde', async () => {
    // SENTINEL_S2A_PIN_RILETTURA_TRIGGER
    const aperto = esitoAperto('2026-12-20-3-1');
    const repo = makeRepo({
      leggiEsiti: vi.fn().mockReturnValue({ [aperto.chiave]: aperto }),
      rileggiEsiti: vi.fn().mockResolvedValue({ esiti: [], registrate: [aperto.chiave], risposto: true }),
    });
    const { actions, dispatch } = build(repo);
    await actions.init();
    expect(repo.rileggiEsiti).toHaveBeenCalledWith([aperto]);
    const ultimi = dispatch.mock.calls.filter(([a]) => a.type === 'SET_ESITI');
    expect(ultimi.at(-1)[0].payload).toEqual({});
    expect(repo.getLogByRange).toHaveBeenCalled();
  });

  it('un esito che non blocca la card non si rilegge', async () => {
    const letto = esitoAperto('2026-12-20-3-1', {
      esito: 'rifiutata',
      causa: 'chiusa',
      stato_mini: 'presa',
    });
    const repo = makeRepo({ leggiEsiti: vi.fn().mockReturnValue({ [letto.chiave]: letto }) });
    const { actions } = build(repo);
    await actions.init();
    expect(repo.rileggiEsiti).not.toHaveBeenCalled();
  });

  it('col latch acceso ricostruisce il piano anche senza esiti', async () => {
    const repo = makeRepo();
    const { actions } = build(repo, statoBase({ senzaCollegamento: true }));
    await actions.rileggiEsiti({ forza: true });
    expect(repo.getLogByRange).toHaveBeenCalled();
  });

  it('il throttle strozza dentro la finestra e riapre oltre', async () => {
    const repo = makeRepo();
    const { actions } = build(repo, statoBase({ senzaCollegamento: true }));
    await actions.rileggiEsiti();
    await actions.rileggiEsiti();
    expect(repo.getLogByRange).toHaveBeenCalledTimes(1);
    Date.now.mockReturnValue(T0 + RILETTURA_THROTTLE_MS);
    await actions.rileggiEsiti();
    expect(repo.getLogByRange).toHaveBeenCalledTimes(2);
  });

  it('un rigetto della rilettura non propaga', async () => {
    const aperto = esitoAperto('2026-12-20-3-1');
    const repo = makeRepo({
      leggiEsiti: vi.fn().mockReturnValue({ [aperto.chiave]: aperto }),
      rileggiEsiti: vi.fn().mockRejectedValue(new Error('boom')),
    });
    const { actions } = build(repo);
    await expect(actions.init()).resolves.toBeUndefined();
    await expect(actions.rileggiEsiti({ forza: true })).resolves.toBeUndefined();
  });
});

describe('S2a -- le rimaste, solo su tocco', () => {
  it('Invia adesso chiama il repo una volta e rilegge elenco e conteggi', async () => {
    const repo = makeRepo({ outboxCounts: vi.fn().mockResolvedValue({ pending: 0, parked: 0 }) });
    const { actions } = build(repo);
    const esito = await actions.inviaRimasta(7);
    expect(esito).toEqual({ esito: 'inviata' });
    expect(repo.inviaRimasta).toHaveBeenCalledTimes(1);
    expect(repo.inviaRimasta).toHaveBeenCalledWith(7);
    expect(repo.elencaRimaste).toHaveBeenCalled();
    expect(repo.outboxCounts).toHaveBeenCalled();
  });

  it('Elimina di una presa lascia la dose classificata dalla rilettura, mai da prendere', async () => {
    // SENTINEL_S2A_PIN_ELIMINA_PRESA
    const el = {
      id: 9,
      op: 'presa',
      created_at: '2026-12-19T07:02:00.000Z',
      logs: [{ farmaco_id: 3, data: '2026-12-19', dose_numero: 1, stato: 'presa', ora_effettiva: '2026-12-19T08:02:00' }],
    };
    const nonRegistrata = esitoAperto('2026-12-19-3-1', { esito: 'non_registrata', causa: 'mini' });
    const repo = makeRepo({
      eliminaRimasta: vi.fn().mockResolvedValue(el),
      rileggiEsiti: vi.fn().mockResolvedValue({ esiti: [nonRegistrata], registrate: [], risposto: true }),
    });
    const { actions, dispatch } = build(repo);
    await actions.eliminaRimasta(9);
    const [chiesti] = repo.rileggiEsiti.mock.calls[0];
    expect(chiesti).toHaveLength(1);
    expect(chiesti[0]).toMatchObject({
      chiave: '2026-12-19-3-1',
      esito: 'da_verificare',
      presa: true,
      ora_tocco: '2026-12-19T08:02:00',
      bersaglio: { stato: 'presa' },
    });
    const ultimi = dispatch.mock.calls.filter(([a]) => a.type === 'SET_ESITI');
    expect(ultimi.at(-1)[0].payload['2026-12-19-3-1'].esito).toBe('non_registrata');
  });

  it('Elimina che il repo rifiuta non propaga e non tocca gli esiti', async () => {
    const repo = makeRepo({ eliminaRimasta: vi.fn().mockRejectedValue(new Error('dexie')) });
    const { actions } = build(repo);
    await expect(actions.eliminaRimasta(9)).resolves.toEqual({ ok: false });
    expect(repo.rileggiEsiti).not.toHaveBeenCalled();
  });
});
