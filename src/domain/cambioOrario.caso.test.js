// @vitest-environment node
// Cambi di orari a caso, a orari fissi: che cosa deve valere e in test/cambiACaso.js.
// SENTINEL_FO_PIN_CAMBI_A_CASO
import { describe, it, expect } from 'vitest';
import { corseRotte } from '../test/cambiACaso.js';

describe('cambi di orari a caso, a orari fissi', () => {
  it('a orari fissi nessuna dose sotto la meta, riproposta, persa, o con l ora o il numero di un altra', () => {
    expect(corseRotte('fisso', 2000)).toEqual([]);
  }, 30_000);
});
