// @vitest-environment node
// ============================================================
// Sequences of several prese with their undos, farmaci with an interval: the
// same properties, and the same walk, of selectors.sequenze.fisso.test.js.
// Another file, so that the two run at the same time.
// SENTINEL_RA_SEQUENZE_INTERVALLO_SUITE
// ============================================================

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SCHEMI_A_INTERVALLO, TEMPO_SEQUENZE_MS, sequenzeRotte } from '../test/postoNelTempo.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('sequenze di piu prese con gli annulli, a intervallo', () => {
  it.each(SCHEMI_A_INTERVALLO)('%s: le due proprieta tengono', async (...schema) => {
    // SENTINEL_RA_PIN_SEQUENZE_INTERVALLO
    expect((await sequenzeRotte(schema, 60, { trovate: false })).slice(0, 3)).toEqual([]);
  }, TEMPO_SEQUENZE_MS);
});
