import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  ORE_TENUTE_LS_KEY, leggiOreTenute, oreTenuteDal, scriviOreTenute, svuotaOreTenute,
} from './oreTenuteStore.js';

const giorno = (ora) => ({ dosi: [{ numero: 1, ora, momento: null, data: null }], usati: [1] });
const voce = (firma, giorni) => ({ firma, giorni });
const MEMORIA = { 5: [voce('a', { '2027-01-12': giorno('08:00'), '2027-01-13': giorno('09:00') }), voce('b', { '2027-01-12': giorno('10:00') })] };

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('la memoria delle ore vecchie', () => {
  it('si scrive e si rilegge uguale; vuota non lascia niente', () => {
    expect(scriviOreTenute(MEMORIA)).toBe(true);
    expect(leggiOreTenute()).toEqual(MEMORIA);
    expect(scriviOreTenute({})).toBe(true);
    expect(localStorage.getItem(ORE_TENUTE_LS_KEY)).toBeNull();
  });

  it.each([
    ['cade', () => { throw new Error('QuotaExceededError'); }],
    ['tace, e non scrive', () => {}],
  ])('se la scrittura %s lo dice: conta solo quello che si rilegge', (_come, setItem) => {
    // SENTINEL_FO_PIN_SCRITTA_E_RILETTA
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(setItem);
    expect(scriviOreTenute(MEMORIA)).toBe(false);
  });

  it('i giorni usciti dal piano si buttano, e con loro le voci rimaste vuote', () => {
    scriviOreTenute(MEMORIA);
    const restano = { 5: [voce('a', { '2027-01-13': giorno('09:00') })] };
    expect(oreTenuteDal('2027-01-13')).toEqual(restano);
    expect(leggiOreTenute()).toEqual(restano);
    expect(oreTenuteDal('2027-01-14')).toEqual({});
    expect(localStorage.getItem(ORE_TENUTE_LS_KEY)).toBeNull();
  });

  it.each([
    ['che non e JSON', '{'],
    ['di un altra forma', '[1]'],
    ['nulla', 'null'],
    ['con una voce senza firma', JSON.stringify({ 5: [{ giorni: {} }] })],
    ['con un giorno senza dosi', JSON.stringify({ 5: [voce('a', { '2027-01-13': { usati: [] } })] })],
    ['con un ora che non si legge', JSON.stringify({ 5: [voce('a', { '2027-01-13': giorno('8 e mezza') })] })],
  ])('una memoria %s e una memoria vuota: il piano si costruisce lo stesso', (_come, testo) => {
    localStorage.setItem(ORE_TENUTE_LS_KEY, testo);
    expect(leggiOreTenute()).toEqual({});
  });

  it('una voce che non si legge non porta via le altre', () => {
    localStorage.setItem(ORE_TENUTE_LS_KEY, JSON.stringify({ 5: [{ giorni: {} }, ...MEMORIA[5]], 6: 'x' }));
    expect(leggiOreTenute()).toEqual(MEMORIA);
  });

  it('senza memoria nel telefono niente cade', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('SecurityError'); });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('SecurityError'); });
    expect(leggiOreTenute()).toEqual({});
    expect(oreTenuteDal('2027-01-13')).toEqual({});
    expect(svuotaOreTenute()).toBe(false);
  });
});
