// @vitest-environment node
// ============================================================
// Cambiare orari nelle due notti del cambio d'ora: le distanze fra due dosi sono in
// minuti VERI (F1 sezione 3 del 31/12/2026, «Una notte all'anno»).
// Ogni test asserisce un fatto falso senza ora legale (`make controllo-dst`).
// ============================================================
import { describe, it, expect } from 'vitest';
import { al, fisse, soloLaRegola } from '../test/orariDiProva.js';
import { fattiRigaCambio } from '../utils/uiState.js';
import { testoRigaCambio } from '../utils/testi.js';

describe('28 marzo 2027, torna l ora legale', () => {
  it('sabato, da 20:00 a 08:00: domenica resta alle 20:00, perche da sabato sera sono 11 ore vere', () => {
    const w = soloLaRegola({ righe: fisse('20:00'), ms: al('2027-03-27', '10:00'), registro: [] });
    const c = w.cambia({ righe: fisse('08:00') });
    expect(w.piano(4).slice(1).map((e) => `${e.dateStr} ${e.ora_prevista} ${e.orario.dose_numero}`)).toEqual([
      '2027-03-27 20:00 1', '2027-03-28 20:00 2', '2027-03-29 08:00 1',
    ]);
    expect(c.righe.map((r) => testoRigaCambio(fattiRigaCambio(r, '2027-03-27')))).toEqual([
      'Oggi resta alle 20:00. Da lunedì 29 marzo alle 08:00.', 'Domani resta alle 20:00. Da lunedì 29 marzo alle 08:00.',
    ]);
  });
});

describe('31 ottobre 2027, torna l ora solare', () => {
  it('sabato alle 18:00, da 10:00 e 23:00 a 04:00 e 17:30: domenica va alle 04:00, a sei ore vere dalle 23:00', () => {
    // La meta e cinque ore e tre quarti: fra le 17:30 e le 04:00 di quella notte ce ne sono undici e mezza.
    const w = soloLaRegola({ righe: fisse('10:00', '23:00'), ms: al('2027-10-30', '18:00'), registro: [] });
    w.cambia({ righe: fisse('04:00', '17:30') });
    expect(w.ore('2027-10-30')).toEqual(['10:00 1', '23:00 2']);
    expect(w.ore('2027-10-31')).toEqual(['04:00 1', '17:30 2']);
  });
});
