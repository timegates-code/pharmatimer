// @vitest-environment node
// ============================================================
// The sequences of selectors.sequenze.intervallo.test.js with the outcomes that go away by
// themselves: the same walk of selectors.sequenze.fisso.trovate.test.js.
// SENTINEL_QV_SEQUENZE_TROVATE_INTERVALLO_SUITE
// ============================================================

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SCHEMI_A_INTERVALLO, TEMPO_SEQUENZE_MS, sequenzeRotte } from '../test/postoNelTempo.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('sequenze di piu prese, e il Mini ha gia quella che non aveva risposto: a intervallo', () => {
  it.each(SCHEMI_A_INTERVALLO)('%s: nessun esito se ne va senza il suo piano', async (...schema) => {
    // SENTINEL_QV_PIN_SEQUENZE_TROVATE_INTERVALLO
    expect((await sequenzeRotte(schema, 60)).slice(0, 3)).toEqual([]);
  }, TEMPO_SEQUENZE_MS);
});
