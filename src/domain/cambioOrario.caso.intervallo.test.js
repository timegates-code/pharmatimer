// @vitest-environment node
// Cambi di orari a caso, a intervallo, con le dosi spostate da una presa in ritardo: che
// cosa deve valere e in test/cambiACaso.js.
import { describe, it, expect } from 'vitest';
import { corseRotte } from '../test/cambiACaso.js';

describe('cambi di orari a caso, a intervallo', () => {
  it('a intervallo nessuna dose sotto la meta, riproposta, persa, o con l ora o il numero di un altra', () => {
    expect(corseRotte('intervallo', 2000)).toEqual([]);
  }, 30_000);
});
