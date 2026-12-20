// @vitest-environment node
// ============================================================
// S2a -- commitApplyResult and the outcomes on the cards.
// SENTINEL_S2A_APPLYHELPER_SUITE
// ============================================================
// Pinned here:
//   - the tapped card says "in corso" BEFORE the request leaves;
//   - a registered gesture leaves no outcome on its doses;
//   - a registration that did not go through rolls the plan back, puts the
//     outcomes on the cards, raises NO banner, and asks for a rebuild;
//   - any other failure removes the "in corso" and keeps the old banner.

import { describe, it, expect, vi } from 'vitest';
import { commitApplyResult } from './applyHelper.js';
import { creaGestoreEsiti } from './esiti.js';

const PRESA_ROW = Object.freeze({
  farmaco_id: 3,
  data: '2026-12-20',
  dose_numero: 1,
  stato: 'presa',
  ora_effettiva: '2026-12-20T08:02:00',
});
const CHIAVE = '2026-12-20-3-1';
const SNAPSHOT = Object.freeze(['piano di prima']);

function setup(repoOverrides = {}) {
  const dispatch = vi.fn();
  const repo = {
    upsertLogsBatch: vi.fn().mockResolvedValue([]),
    salvaEsiti: vi.fn().mockResolvedValue(undefined),
    ...repoOverrides,
  };
  const esiti = creaGestoreEsiti({ dispatch, repo });
  const getState = () => ({ plan: SNAPSHOT, presoStack: [] });
  return { dispatch, repo, esiti, getState };
}

const domainCall = () => ({ plan: ['piano nuovo'], logWrites: [PRESA_ROW], prompt: null });

function chiama({ dispatch, repo, esiti, getState }) {
  return commitApplyResult({
    dispatch,
    getState,
    repo,
    domainCall,
    op: 'presa',
    pushPresoKey: CHIAVE,
    esiti,
    chiaveGesto: CHIAVE,
  });
}

describe('commitApplyResult -- gli esiti di S2a', () => {
  it('in corso PRIMA dello invio, con la ora del tocco, e via alla riuscita', async () => {
    // SENTINEL_S2A_PIN_IN_CORSO
    const ctx = setup();
    let alloInvio = null;
    ctx.repo.upsertLogsBatch.mockImplementation(async () => {
      alloInvio = ctx.esiti.tutti()[CHIAVE];
      return [];
    });

    const r = await chiama(ctx);

    expect(r).toEqual({ ok: true });
    expect(alloInvio).toMatchObject({
      esito: 'in_corso',
      presa: true,
      ora_tocco: '2026-12-20T08:02:00',
      inviata_ms: expect.any(Number),
    });
    expect(ctx.esiti.tutti()).toEqual({});
    expect(ctx.esiti.inVolo(CHIAVE)).toBe(false);
  });

  it('REGISTRAZIONE: piano di prima, esiti sulle card, nessun banner, e la ricostruzione', async () => {
    // SENTINEL_S2A_PIN_ESITI_SULLE_CARD
    const record = {
      chiave: CHIAVE,
      farmaco_id: 3,
      data: '2026-12-20',
      dose_numero: 1,
      esito: 'non_registrata',
      causa: 'offline',
      op: 'presa',
      presa: true,
      ora_tocco: '2026-12-20T08:02:00',
      inviata_ms: null,
      bersaglio: { stato: 'presa' },
    };
    const ctx = setup({
      upsertLogsBatch: vi.fn().mockRejectedValue(
        Object.assign(new Error('Registrazione non riuscita'), {
          code: 'REGISTRAZIONE',
          esiti: [record],
          registrate: [],
        })
      ),
    });

    const r = await chiama(ctx);

    expect(r).toEqual({ ok: false, code: 'REGISTRAZIONE', ricostruisci: true });
    expect(ctx.dispatch).toHaveBeenCalledWith({ type: 'SET_PLAN', payload: SNAPSHOT });
    expect(ctx.dispatch.mock.calls.some(([a]) => a.type === 'SET_ERROR')).toBe(false);
    expect(ctx.esiti.tutti()[CHIAVE]).toMatchObject({ esito: 'non_registrata', causa: 'offline' });
    expect(ctx.repo.salvaEsiti).toHaveBeenCalled();
  });

  it('REGISTRAZIONE con chiavi registrate: le loro card restano senza esito', async () => {
    const ctx = setup({
      upsertLogsBatch: vi.fn().mockRejectedValue(
        Object.assign(new Error('x'), { code: 'REGISTRAZIONE', esiti: [], registrate: [CHIAVE] })
      ),
    });
    await chiama(ctx);
    expect(ctx.esiti.tutti()).toEqual({});
  });

  it('un altro errore: via lo in corso, e il banner di sempre', async () => {
    const ctx = setup({
      upsertLogsBatch: vi.fn().mockRejectedValue({ code: 'TRANSACTION_ABORT', message: 'boom' }),
    });

    const r = await chiama(ctx);

    expect(r).toEqual({ ok: false });
    expect(ctx.esiti.tutti()).toEqual({});
    expect(ctx.dispatch.mock.calls.some(([a]) => a.type === 'SET_ERROR')).toBe(true);
  });
});
