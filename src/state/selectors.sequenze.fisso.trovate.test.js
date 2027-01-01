// @vitest-environment node
// ============================================================
// The sequences of selectors.sequenze.fisso.test.js, and with them the outcomes that go
// away by themselves (warning 6 of the phase 1, 2027-01-01): a lost presa that the Mini
// has all the same, found at once, by the reread of the minute or by its own late answer;
// and one that the other phone of the person has registered, refused here.
// SENTINEL_QV_SEQUENZE_TROVATE_FISSO_SUITE
// ============================================================
// Another file, so that they run at the same time as the others.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SCHEMI_FISSI, TEMPO_SEQUENZE_MS, sequenzeRotte } from '../test/postoNelTempo.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('sequenze di piu prese, e il Mini ha gia quella che non aveva risposto: a orario fisso', () => {
  it.each(SCHEMI_FISSI)('%s: nessun esito se ne va senza il suo piano', async (...schema) => {
    // SENTINEL_QV_PIN_SEQUENZE_TROVATE_FISSO
    expect((await sequenzeRotte(schema, 60)).slice(0, 3)).toEqual([]);
  }, TEMPO_SEQUENZE_MS);
});
