// @vitest-environment node
// ============================================================
// Sequences of several prese with their undos, fixed hours (answer to F1 of
// 2026-12-30). SENTINEL_RA_SEQUENZE_FISSO_SUITE
// ============================================================
// The two properties of the answer hold at every step of every sequence, across
// midnight too: after a declared presa no PRESA stays on a dose whose hour had
// come when the pill was taken, but for two doses less than an hour apart; and
// at its hour every dose not registered has PRESA, or is in "Da registrare", or
// has its card blocked by an outcome. Three more with them: no dose becomes
// saltata by itself (decision 1), PRESA stays on the first dose that holds the
// place (decision 7), a declared presa keeps its outcome (cause 2). The walk and
// the oracle are in test/postoNelTempo.js.
//
// Since 2027-01-01 the reads of the log travel, cross and fall, and two conditions
// hold at every drawing: a dose this phone knows taken never has PRESA, and none says
// "Presa" when its gesture failed and the Mini does not hold it. The outcomes that go
// away by themselves (warning 6) are another seat, in selectors.sequenze.*.trovate.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SCHEMI_FISSI, TEMPO_SEQUENZE_MS, sequenzeRotte } from '../test/postoNelTempo.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('sequenze di piu prese con gli annulli, a orario fisso', () => {
  it.each(SCHEMI_FISSI)('%s: le due proprieta tengono', async (...schema) => {
    // SENTINEL_RA_PIN_SEQUENZE_FISSO
    expect((await sequenzeRotte(schema, 60, { trovate: false })).slice(0, 3)).toEqual([]);
  }, TEMPO_SEQUENZE_MS);
});
