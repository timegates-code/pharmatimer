// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { firmaOrari } from './firmaOrari.js';
import { FARMACO, PROFILI, OGGI, DOMANI, date, fisse } from '../test/orariDiProva.js';

const PRANZO = [{ dose_numero: 1, ancora_riferimento: 'pranzo', offset_minuti: 30, data_specifica: null }];
const firma = (orari, { farmaco = {}, profilo = PROFILI[0] } = {}) => firmaOrari({ farmaco: { ...FARMACO, ...farmaco }, orari, profilo });

describe('la firma degli orari', () => {
  it('la stessa per quello che manda il telefono e per quello che rende il Mini', () => {
    const [a, b] = fisse('08:00', '20:00');
    const dalMini = [
      { ...b, id: 12, farmaco_id: 1, dose_numero: '2', offset_minuti: '1200', ora_prevista: '20:00:00' },
      { ...a, id: 11, farmaco_id: 1, descrizione_momento: 'colazione' },
    ];
    expect(firma(dalMini, { farmaco: { nome: 'Medrol', note: 'x', data_fine: '' } })).toBe(firma([a, b]));
  });

  it('un ora scritta in un altro modo e la stessa ora: conta quella, non l ancora', () => {
    expect(firma(PRANZO)).toBe(firma(fisse('13:30')));
  });

  it.each([
    ['l ora di una dose', () => firma(fisse('08:00', '21:00'))],
    ['una dose in meno', () => firma(fisse('08:00'))],
    ['i numeri', () => firma(fisse('20:00', '08:00'))],
    ['l inizio', () => firma(fisse('08:00', '20:00'), { farmaco: { data_inizio: OGGI } })],
    ['la fine', () => firma(fisse('08:00', '20:00'), { farmaco: { data_fine: OGGI } })],
    ['il tipo', () => firma(fisse('08:00', '20:00'), { farmaco: { tipo_frequenza: 'intervallo', intervallo_ore: 12 } })],
  ])('cambia con %s', (_cosa, altra) => {
    expect(altra()).not.toBe(firma(fisse('08:00', '20:00')));
  });

  it('cambia col profilo solo se una dose ci si lega', () => {
    const altro = { profilo: PROFILI[1] };
    expect(firma(PRANZO, altro)).not.toBe(firma(PRANZO));
    expect(firma(fisse('08:00'), altro)).toBe(firma(fisse('08:00')));
  });

  it('cambia con l intervallo, e coi giorni delle date', () => {
    const ogni = (ore) => firma(fisse('08:00'), { farmaco: { tipo_frequenza: 'intervallo', intervallo_ore: ore } });
    expect(ogni(48)).not.toBe(ogni(72));
    expect(ogni('48.0')).toBe(ogni(48));
    expect(firma(date([OGGI, '08:00']))).not.toBe(firma(date([DOMANI, '08:00'])));
  });

  it('un ora che il profilo non da non fa cadere niente', () => {
    expect(() => firma(PRANZO, { profilo: { ...PROFILI[0], ora_pranzo: null } })).not.toThrow();
  });
});
