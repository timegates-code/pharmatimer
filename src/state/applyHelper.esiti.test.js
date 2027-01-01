// @vitest-environment node
// ============================================================
// S2a -- commitApplyResult and the outcomes on the cards.
// SENTINEL_S2A_APPLYHELPER_SUITE
// ============================================================
// Pinned here:
//   - the tapped card says "in corso" BEFORE the request leaves;
//   - a registered gesture leaves no outcome on its doses;
//   - a registration that did not go through leaves the log, has the plan drawn
//     again, puts the outcomes on the cards, raises NO banner, and asks for a rebuild;
//   - any other failure removes the "in corso" and keeps the old banner.

import { describe, it, expect, vi } from 'vitest';
import { commitApplyResult } from './applyHelper.js';
import { creaGestoreEsiti } from './esiti.js';
import { creaRegistro } from '../domain/registro.js';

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
  const registro = creaRegistro();
  const schermo = {
    adesso: () => ({ plan: SNAPSHOT }),
    manda: dispatch,
    // What the log holds, and the outcome of the dose, when the plan is drawn again.
    ridisegna: vi.fn(() => ctx.disegnati.push([registro.righe(), esiti.tutti()[CHIAVE]?.esito])),
  };
  const ctx = { dispatch, repo, esiti, getState: schermo.adesso, registro, schermo, disegnati: [] };
  return ctx;
}

const domainCall = () => ({ plan: ['piano nuovo'], logWrites: [PRESA_ROW], prompt: null });

function chiama({ dispatch, repo, esiti, getState, registro, schermo }) {
  return commitApplyResult({
    dispatch,
    getState,
    repo,
    domainCall,
    op: 'presa',
    esiti,
    chiaveGesto: CHIAVE,
    registro,
    schermo,
  });
}

describe('commitApplyResult -- gli esiti di S2a', () => {
  it('in corso PRIMA dello invio, con la ora del tocco, e via alla riuscita', async () => {
    // SENTINEL_S2A_PIN_IN_CORSO
    const ctx = setup();
    let alloInvio = null;
    let registroAllInvio = null;
    ctx.repo.upsertLogsBatch.mockImplementation(async () => {
      alloInvio = ctx.esiti.tutti()[CHIAVE];
      registroAllInvio = ctx.registro.righe();
      return [];
    });

    const r = await chiama(ctx);

    expect(r).toEqual({ ok: true });
    // In the log from the tap, and there when it is done: nothing to draw again.
    expect([registroAllInvio, ctx.registro.righe()]).toEqual([[PRESA_ROW], [PRESA_ROW]]);
    expect(ctx.schermo.ridisegna).not.toHaveBeenCalled();
    expect(alloInvio).toMatchObject({
      esito: 'in_corso',
      presa: true,
      ora_tocco: '2026-12-20T08:02:00',
      inviata_ms: expect.any(Number),
    });
    expect(ctx.esiti.tutti()).toEqual({});
    expect(ctx.esiti.inVolo(CHIAVE)).toBe(false);
  });

  it('REGISTRAZIONE: il piano rifatto senza il gesto, poi gli esiti sulle card, nessun banner, e la ricostruzione', async () => {
    // SENTINEL_S2A_PIN_ESITI_SULLE_CARD
    // Until 2027-01-01 it wanted the picture of the plan of before the tap, which took
    // away with it the gestures made since (warning 15).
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
    // Drawn once, without the gesture, and with its card still blocked.
    expect(ctx.disegnati).toEqual([[[], 'in_corso']]);
    expect(ctx.dispatch.mock.calls.some(([a]) => ['SET_ERROR', 'SET_PLAN'].includes(a.type))).toBe(false);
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
