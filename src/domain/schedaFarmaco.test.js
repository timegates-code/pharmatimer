// @vitest-environment node
// ============================================================
// La scheda del farmaco: le righe che seguono il numero di dosi, e il motivo per cui
// «Salva» e spento (causa 14, decisioni 4, 5 e 6 del 31/12/2026).
// SENTINEL_FO_PIN_REGOLE_SCHEDA
// ============================================================
// Gli stessi casi a schermo sono in components/config/FarmaciTab.scheda.test.jsx.

import { describe, it, expect } from 'vitest';
import { cambiaRiga, motivoSalva, quanteDosi, ridimensiona, rigaDaScegliere } from './schedaFarmaco.js';
import { testoMotivoSalva } from '../utils/testi.js';
import { fattiMotivoSalva } from '../utils/uiState.js';

const OGGI = '2027-01-13';
const alle = (numero, offset_minuti, extra = {}) => ({
  dose_numero: numero, offset_minuti, ancora_riferimento: 'assoluto', descrizione_momento: '', ...extra,
});
const ORE = [alle(1, 480), alle(2, 840), alle(3, 1200)];
const numeri = (righe) => righe.map((r) => [r.dose_numero, r.offset_minuti]);

describe('quante dosi', () => {
  it('conta solo un numero intero da 1 in su', () => {
    expect(['3', ' 12 ', '03'].map(quanteDosi)).toEqual([3, 12, 3]);
    expect(['', '0', '-1', '2.5', '2,5', '1e1', 'tre'].map(quanteDosi)).toEqual(Array(7).fill(null));
  });
});

describe('le righe seguono il numero di dosi', () => {
  it('quelle tolte restano da parte tutte, anche in due volte, e tornano prima di quelle nuove', () => {
    // SENTINEL_FO_PIN_DA_PARTE
    let r = ridimensiona({ orari: ORE, daParte: [] }, 2);
    expect(numeri(r.daParte)).toEqual([[3, 1200]]);
    r = ridimensiona(r, 1);
    expect(numeri(r.orari)).toEqual([[1, 480]]);
    expect(numeri(r.daParte)).toEqual([[2, 840], [3, 1200]]);
    r = ridimensiona(r, 4);
    expect(numeri(r.orari)).toEqual([[1, 480], [2, 840], [3, 1200], [4, '']]);
    expect(r.daParte).toEqual([]);
  });

  it('una riga mai scritta non resta da parte, e i numeri restano in fila', () => {
    const conUnaVuota = [ORE[0], rigaDaScegliere(2), ORE[2]];
    const r = ridimensiona({ orari: conUnaVuota, daParte: [] }, 1);
    expect(r.daParte).toHaveLength(1);
    expect(numeri(ridimensiona(r, 2).orari)).toEqual([[1, 480], [2, 1200]]);
  });
});

describe('cambiare a che cosa si riferisce una riga', () => {
  it('i minuti valgono solo col loro riferimento: un ora si sceglie, a un pasto si parte da 0', () => {
    // SENTINEL_FO_PIN_CAMBIA_RIFERIMENTO
    const a = (r, ancora) => cambiaRiga(r, 'ancora_riferimento', ancora).offset_minuti;
    const colazione = alle(1, '30', { ancora_riferimento: 'colazione' });
    expect(a(rigaDaScegliere(1), 'colazione')).toBe(0);
    expect(a(rigaDaScegliere(1), 'assoluto')).toBe('');
    expect(a(colazione, 'assoluto')).toBe('');
    expect(a(ORE[0], 'cena')).toBe(0);
    expect(a(colazione, 'cena')).toBe('30');
  });
});

describe('il motivo per cui «Salva» e spento', () => {
  const FISSO = {
    nome: 'Medrol 16mg', tipo_frequenza: 'fisso', relazione_pasto: 'dopo', dosi_giornaliere: '3', orari: ORE, occorrenze: [],
    data_inizio: '2027-01-14', data_fine: '', intervallo_modo: 'ore', intervallo_giorni: '', custom_minimo: false,
  };
  const DATE = { ...FISSO, tipo_frequenza: 'fisso_date' };
  const INTERVALLO = { ...FISSO, tipo_frequenza: 'intervallo' };
  const FATTI = {
    oggi: OGGI, nuovo: true, esteso: false, intervalloOre: 0, minimoTroppoLungo: false, ore: ['08:00', '14:00', '20:00'],
    salvate: [], guidaAMeta: false,
  };
  const perche = (form, fatti = {}) => {
    const m = motivoSalva(form, { ...FATTI, ...fatti });
    return m && testoMotivoSalva(fattiMotivoSalva(m, OGGI));
  };
  const giorni = (...righe) => ({ ...DATE, occorrenze: righe.map(([data, ora]) => ({ data, ora })) });

  it('compilata non ne ha', () => {
    expect(perche(FISSO)).toBeNull();
    expect(perche({ ...INTERVALLO, dosi_giornaliere: '1', orari: [ORE[0]] }, { intervalloOre: 8 })).toBeNull();
    expect(perche(giorni(['2027-01-13', '08:00'], ['2027-01-14', '08:00']))).toBeNull();
  });

  it.each([
    ['il numero di dosi vuoto', { ...FISSO, dosi_giornaliere: '' }, {}, 'Scrivi quante dosi al giorno: un numero intero, da 1 in su.'],
    ['una dose senza ora', { ...FISSO, orari: [...ORE.slice(0, 2), rigaDaScegliere(3)] }, {}, "Manca l'ora della dose 3."],
    ['tre dosi senza ora', { ...FISSO, orari: [1, 2, 3].map(rigaDaScegliere) }, {}, "Manca l'ora delle dosi 1, 2 e 3."],
    ['un ora cancellata', { ...FISSO, orari: [ORE[0], alle(2, ''), ORE[2]] }, {}, "Manca l'ora della dose 2."],
    [
      'lo scarto cancellato', { ...FISSO, orari: [alle(1, '', { ancora_riferimento: 'colazione' }), ...ORE.slice(1)] }, {},
      'Dose 1: in «Offset (min)» scrivi i minuti, oppure 0.',
    ],
    ['due dosi alla stessa ora', FISSO, { ore: ['08:00', '14:00', '08:00'] }, 'Le dosi 1 e 3 sono alla stessa ora, le 08:00: cambiane una.'],
    ['tre dosi alla stessa ora', FISSO, { ore: ['08:00', '08:00', '08:00'] }, 'Le dosi 1, 2 e 3 sono alla stessa ora, le 08:00: cambiane 2.'],
    ['l inizio che manca', { ...FISSO, data_inizio: '' }, {}, "Manca la data d'inizio."],
    ['l inizio gia passato', { ...FISSO, data_inizio: '2027-01-12' }, {}, "L'inizio è il 12 gennaio, che è già passato: scegli un altro giorno."],
    ['la fine prima dell inizio', { ...FISSO, data_fine: '2027-01-13' }, {}, "La data di fine viene prima dell'inizio: cambiane una."],
    ['ogni quante ore', INTERVALLO, {}, 'Scegli ogni quante ore va preso.'],
    [
      'ogni quanti giorni', { ...INTERVALLO, intervallo_modo: 'giorni', intervallo_giorni: '42' }, { intervalloOre: 1008, esteso: true },
      'Scrivi ogni quanti giorni va preso: un numero da 2 a 41.',
    ],
    ['il minimo troppo lungo', INTERVALLO, { intervalloOre: 8, minimoTroppoLungo: true }, "Il limite minimo deve essere più corto dell'intervallo."],
    ['la guida a meta', giorni(['2027-01-14', '08:00']), { guidaAMeta: true }, "Stai aggiungendo un giorno: tocca «Va bene» per metterlo nell'elenco, o «Annulla» nella guida."],
    ['nessun giorno', giorni(['', '']), {}, 'Scegli almeno un giorno, con la sua ora.'],
    ['una riga vuota', giorni(['2027-01-14', '08:00'], ['', '']), {}, "C'è una riga senza giorno e senza ora: completala, o toglila."],
    ['un giorno senza ora', giorni(['2027-01-18', '']), {}, "Manca l'ora del 18 gennaio."],
    ['un ora senza giorno', giorni(['', '08:00']), {}, 'Manca il giorno della dose delle 08:00.'],
    ['lo stesso giorno e la stessa ora', giorni(['2027-01-18', '08:00'], ['2027-01-18', '08:00']), {}, "Il 18 gennaio la dose delle 08:00 c'è due volte: togline una."],
    ['una data passata', giorni(['2026-12-30', '08:00']), {}, 'Il 30 dicembre 2026 è già passato: scegli un altro giorno.'],
    ['una data passata, l 8 e l 11', giorni(['2027-01-11', '08:00']), {}, "L'11 gennaio è già passato: scegli un altro giorno."],
    ['un campo obbligatorio', { ...FISSO, nome: ' ' }, {}, null],
  ])('%s', (_nome, form, fatti, testo) => {
    expect(motivoSalva(form, { ...FATTI, ...fatti })).not.toBeNull();
    expect(perche(form, fatti)).toBe(testo);
  });

  it('una data passata e gia salvata resta; cambiata di ora e una data nuova', () => {
    const fatti = { nuovo: false, salvate: [{ data: '2027-01-12', ora: '08:00' }] };
    expect(perche(giorni(['2027-01-12', '08:00'], ['2027-01-14', '08:00']), fatti)).toBeNull();
    expect(perche(giorni(['2027-01-12', '09:00']), fatti)).toBe('Il 12 gennaio è già passato: scegli un altro giorno.');
    expect(perche(giorni(['2027-01-12', '']), fatti)).toBe("Manca l'ora del 12 gennaio.");
  });

  it('piu di trenta giorni', () => {
    const tanti = Array.from({ length: 31 }, (_, i) => [`2027-03-${String(i + 1).padStart(2, '0')}`, '08:00']);
    expect(perche(giorni(...tanti))).toBe('I giorni sono più di 30: togline qualcuno.');
    expect(perche(giorni(...tanti.slice(0, 30)))).toBeNull();
  });

  it('oltre le 24 ore conta solo la prima riga: le altre si tolgono al salvataggio', () => {
    const form = { ...INTERVALLO, intervallo_modo: 'giorni', intervallo_giorni: '2' };
    expect(perche(form, { intervalloOre: 48, esteso: true, ore: ['08:00', '08:00', '08:00'] })).toBeNull();
    expect(perche({ ...form, orari: [alle(1, '')] }, { intervalloOre: 48, esteso: true })).toBe("Manca l'ora della dose 1.");
  });

  it('in un farmaco che c e gia l inizio si porta anche indietro', () => {
    expect(perche({ ...FISSO, data_inizio: '2027-01-12' }, { nuovo: false })).toBeNull();
  });
});
