// @vitest-environment node
// Cambi di date a caso: che cosa deve valere e in test/cambiACaso.js.
import { describe, it, expect } from 'vitest';
import { corseRotte } from '../test/cambiACaso.js';

describe('cambi di orari a caso, con le date specifiche', () => {
  it('con le date nessuna dose sotto la meta oggi, spostata se registrata, o con l ora o il numero di un altra', () => {
    expect(corseRotte('date', 2000)).toEqual([]);
  }, 30_000);
});
