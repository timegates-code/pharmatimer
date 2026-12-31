// @vitest-environment node
// ============================================================
// Il salvataggio di cui non si sa l'esito: come si scioglie, riletto l'elenco.
// Correzione l del 31/12/2026: la riga non sparisce da sola, dice se il farmaco
// e stato salvato o se va aggiunto di nuovo.
// SENTINEL_FO_PIN_INCERTO
// ============================================================

import { describe, it, expect } from 'vitest';
import { improntaScheda, risolviIncerto, incertoValido, STATI_INCERTO } from './salvataggio.js';
import { ATTESA_REGISTRAZIONE_MS, MARGINE_NON_REGISTRATA_MS } from './constants.js';

const ADESSO = 1_800_000_000_000;
const OLTRE = ATTESA_REGISTRAZIONE_MS + MARGINE_NON_REGISTRATA_MS + 1;

const FARMACO = {
  id: 7, utente_id: 2, nome: 'Medrol 16mg', principio_attivo: null, funzione: null,
  tipo_frequenza: 'fisso', intervallo_ore: null, intervallo_minimo_ore: null,
  dosi_giornaliere: 1, relazione_pasto: 'dopo', dettaglio_pasto: null, note: null,
  data_inizio: '2026-12-31', data_fine: null, attivo: 1, demo: 0,
  created_at: '2026-12-31T10:00:00', updated_at: '2026-12-31T10:00:00',
};
const ORARI = [
  { id: 1, farmaco_id: 7, dose_numero: 1, offset_minuti: 480, ancora_riferimento: 'assoluto', ora_prevista: '08:00:00', descrizione_momento: null, data_specifica: null },
];

function nuovo(extra = {}) {
  return {
    codice: 'c1', nome: 'Medrol 16mg', nomi: ['Medrol 16mg'], farmaco_id: null, noti: [1, 2],
    impronta: improntaScheda(FARMACO, ORARI), inviata_ms: ADESSO, stato: STATI_INCERTO.ATTESA, ...extra,
  };
}
const elenco = (farmaci, orari = ORARI) => ({ farmaci, orari });

describe('improntaScheda: gli stessi dati, mandati dal telefono o riletti dal Mini', () => {
  it('non guarda i campi del server, l ordine delle righe, l ora calcolata e i numeri scritti come testo', () => {
    const due = [
      { dose_numero: 2, offset_minuti: '1200', ancora_riferimento: 'assoluto', ora_prevista: '20:00', descrizione_momento: null },
      { dose_numero: 1, offset_minuti: 480, ancora_riferimento: 'assoluto', ora_prevista: '08:00' },
    ];
    const riletti = [
      { ...ORARI[0] },
      { ...ORARI[0], id: 2, dose_numero: 2, offset_minuti: 1200, ora_prevista: '20:00:00' },
    ];
    const { id: _id, utente_id: _u, created_at: _c, updated_at: _up, ...scheda } = FARMACO;
    expect(improntaScheda({ ...scheda, intervallo_ore: undefined }, due)).toBe(improntaScheda(FARMACO, riletti));
    expect(improntaScheda({ ...scheda, intervallo_ore: '8.0' }, due)).toBe(
      improntaScheda({ ...FARMACO, intervallo_ore: 8 }, riletti),
    );
  });

  it('cambia con un dato della scheda, un ora o una data', () => {
    const base = improntaScheda(FARMACO, ORARI);
    expect(improntaScheda({ ...FARMACO, note: 'dopo mangiato' }, ORARI)).not.toBe(base);
    expect(improntaScheda(FARMACO, [{ ...ORARI[0], offset_minuti: 540 }])).not.toBe(base);
    expect(improntaScheda(FARMACO, [{ ...ORARI[0], data_specifica: '2027-01-02' }])).not.toBe(base);
  });
});

describe('risolviIncerto: riletto l elenco, dice se e stato salvato', () => {
  it('nuovo: c e un farmaco coi suoi dati che prima non c era, e stato salvato', () => {
    expect(risolviIncerto(nuovo(), elenco([FARMACO]), ADESSO + 1000).stato).toBe(STATI_INCERTO.SALVATO);
  });

  it('nuovo: un farmaco uguale che c era gia non prova niente', () => {
    const r = risolviIncerto(nuovo({ noti: [7] }), elenco([FARMACO]), ADESSO + OLTRE);
    expect(r).toMatchObject({ stato: STATI_INCERTO.DA_RIFARE, farmaco_id: null });
  });

  it('nuovo: non c e, ma l invio puo ancora arrivare: non si sa ancora', () => {
    const r = risolviIncerto(nuovo(), elenco([]), ADESSO + OLTRE - 2);
    expect(r.stato).toBe(STATI_INCERTO.ATTESA);
  });

  it('nuovo: non c e e il tempo e passato, va aggiunto di nuovo', () => {
    expect(risolviIncerto(nuovo(), elenco([]), ADESSO + OLTRE)).toMatchObject({
      stato: STATI_INCERTO.DA_RIFARE, farmaco_id: null, nome: 'Medrol 16mg',
    });
  });

  it('nuovo: c e, ma senza l ultima correzione della scheda: mai va aggiunto di nuovo, sono modifiche da rifare', () => {
    const corretto = nuovo({ nome: 'Medrol 8mg', nomi: ['Medrol 16mg', 'Medrol 8mg'], impronta: improntaScheda({ ...FARMACO, nome: 'Medrol 8mg' }, ORARI) });
    expect(risolviIncerto(corretto, elenco([{ ...FARMACO, nome: ' medrol 16MG ' }]), ADESSO + 1000)).toBe(corretto);
    expect(risolviIncerto(corretto, elenco([FARMACO]), ADESSO + OLTRE)).toMatchObject({
      stato: STATI_INCERTO.DA_RIFARE, farmaco_id: 7, nome: 'Medrol 16mg',
    });
  });

  it('finche la richiesta e aperta non conclude che non e stato salvato, nemmeno oltre il tempo', () => {
    expect(risolviIncerto(nuovo(), elenco([]), ADESSO + 10 * OLTRE, { aperta: true }).stato).toBe(STATI_INCERTO.ATTESA);
    expect(risolviIncerto(nuovo(), elenco([FARMACO]), ADESSO, { aperta: true }).stato).toBe(STATI_INCERTO.SALVATO);
  });

  it('modifica: gli stessi dati sul Mini, e stata salvata; dati diversi, va rifatta', () => {
    const r = nuovo({ farmaco_id: 7, noti: [] });
    expect(risolviIncerto(r, elenco([FARMACO]), ADESSO).stato).toBe(STATI_INCERTO.SALVATO);
    const altri = elenco([{ ...FARMACO, note: 'prima' }]);
    expect(risolviIncerto(r, altri, ADESSO + 1000).stato).toBe(STATI_INCERTO.ATTESA);
    expect(risolviIncerto(r, altri, ADESSO + OLTRE)).toMatchObject({ stato: STATI_INCERTO.DA_RIFARE, farmaco_id: 7 });
  });

  it('modifica: il farmaco non e piu nell elenco', () => {
    const r = nuovo({ farmaco_id: 7, noti: [] });
    expect(risolviIncerto(r, elenco([]), ADESSO).stato).toBe(STATI_INCERTO.ASSENTE);
  });

  it('una volta sciolto non cambia piu: lo toglie solo la persona', () => {
    const r = nuovo({ stato: STATI_INCERTO.DA_RIFARE });
    expect(risolviIncerto(r, elenco([FARMACO]), ADESSO)).toBe(r);
  });
});

describe('incertoValido', () => {
  it('accetta un record intero e rifiuta quello con un buco', () => {
    expect(incertoValido(nuovo())).toBe(true);
    expect(incertoValido(nuovo({ farmaco_id: 7 }))).toBe(true);
    for (const rotto of [
      null, 'x', {}, nuovo({ nome: '' }), nuovo({ codice: null }), nuovo({ inviata_ms: 'ieri' }),
      nuovo({ stato: 'boh' }), nuovo({ noti: null }), nuovo({ nomi: [] }),
    ]) {
      expect(incertoValido(rotto)).toBe(false);
    }
  });
});
