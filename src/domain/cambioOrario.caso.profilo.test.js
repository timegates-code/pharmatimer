// @vitest-environment node
// Cambi di profilo a caso: che cosa deve valere e in test/cambiACaso.js.
import { describe, it, expect } from 'vitest';
import { corseRotte } from '../test/cambiACaso.js';

describe('cambi di orari a caso, col profilo', () => {
  it('col profilo nessuna dose sotto la meta, riproposta, persa, o con l ora o il numero di un altra', () => {
    expect(corseRotte('profilo', 2000)).toEqual([]);
  }, 30_000);
});
