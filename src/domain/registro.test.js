// @vitest-environment node
// ============================================================
// Il registro come lo sa questo telefono (avvisi 6 e 15 della fase 1, 1/1/2027).
// SENTINEL_QV_PIN_REGISTRO
// ============================================================
// Le regole da sole. Coi thunk, il Mini e l'orologio sono in test/postoNelTempo.js, e con
// l'app intera in components/oggi/OggiView.presaCheResta.test.jsx.

import { describe, it, expect } from 'vitest';
import { creaRegistro } from './registro.js';

const riga = (dose_numero, stato, extra = {}) => ({ farmaco_id: 1, data: '2027-01-15', dose_numero, stato, ...extra });
const PRESA = riga(1, 'presa');
const APERTA = riga(1, 'prevista');

/** Un registro dopo una lettura del Mini con queste righe. */
function dopo(...righe) {
  const r = creaRegistro();
  r.accogli(r.chiedi(), righe);
  return r;
}
const stati = (r) => Object.fromEntries(r.righe().map((l) => [l.dose_numero, l.stato]));

describe('una lettura non copre un gesto piu nuovo di lei', () => {
  it('ne uno in viaggio, ne uno confermato dopo che era stata chiesta', () => {
    const r = dopo(APERTA);
    const prima = r.chiedi();
    const gesto = r.parte([PRESA]);
    r.accogli(prima, [APERTA]);
    expect(stati(r)).toEqual({ 1: 'presa' });

    const seconda = r.chiedi();
    r.conferma(gesto, [PRESA]);
    r.accogli(seconda, [APERTA]);
    expect(stati(r)).toEqual({ 1: 'presa' });
  });

  it('nemmeno se la riga sul Mini non c era ancora', () => {
    const r = dopo();
    const chiesta = r.chiedi();
    r.conferma(r.parte([PRESA]), [PRESA]);
    r.accogli(chiesta, []);
    expect(stati(r)).toEqual({ 1: 'presa' });
  });

  it('il verso opposto: una chiesta dopo la conferma vince, e toglie anche cio che il Mini non ha piu', () => {
    const r = dopo();
    r.conferma(r.parte([PRESA]), [PRESA]);
    r.accogli(r.chiedi(), [APERTA]);
    expect(stati(r)).toEqual({ 1: 'prevista' });
    r.accogli(r.chiedi(), []);
    expect(stati(r)).toEqual({});
  });

  it('ne copre una lettura chiesta dopo di lei', () => {
    const r = dopo(APERTA);
    const vecchia = r.chiedi();
    r.accogli(r.chiedi(), [PRESA]);
    r.accogli(vecchia, [APERTA]);
    expect(stati(r)).toEqual({ 1: 'presa' });
  });

  it('toglie solo cio che avrebbe portato: quello che ha letto un altra, altrove, resta', () => {
    const r = dopo(PRESA, { ...PRESA, farmaco_id: 2, dose_numero: 2 });
    r.accogli(r.chiedi(), [], { copre: (l) => l.farmaco_id === 1 });
    expect(stati(r)).toEqual({ 2: 'presa' });
  });
});

describe('un gesto confermato', () => {
  it('vale da quando il Mini ha detto si, e non da quando lo si sa qui: una lettura chiesta in mezzo resta', () => {
    // SENTINEL_QV_PIN_CONFERMA_DA_QUANDO
    const r = dopo(APERTA);
    const gesto = r.parte([PRESA]);
    const quando = r.chiedi();
    r.accogli(r.chiedi(), [APERTA, riga(2, 'presa')]);
    expect(r.conferma(gesto, [PRESA], quando)).toEqual([]);
    expect(stati(r)).toEqual({ 1: 'prevista', 2: 'presa' });
  });
});

describe('un gesto che non riesce toglie solo le sue righe', () => {
  it('quelle degli altri gesti restano, in viaggio e confermate', () => {
    const r = dopo();
    const prima = r.parte([riga(1, 'presa')]);
    const seconda = r.parte([riga(2, 'presa')]);
    r.conferma(r.parte([riga(3, 'presa')]), [riga(3, 'presa')]);
    r.cade(prima);
    expect(stati(r)).toEqual({ 2: 'presa', 3: 'presa' });
    r.cade(seconda);
    expect(stati(r)).toEqual({ 3: 'presa' });
  });

  it('sotto torna cio che si sapeva, e non cio che si sapeva al tocco', () => {
    const r = dopo(APERTA);
    const gesto = r.parte([riga(1, 'saltata')]);
    r.accogli(r.chiedi(), [PRESA]);
    expect(stati(r)).toEqual({ 1: 'saltata' });
    r.cade(gesto);
    expect(stati(r)).toEqual({ 1: 'presa' });
  });
});

describe('la riga della dose dopo', () => {
  const COPPIA = [riga(1, 'presa'), riga(2, 'ricalcolata', { ora_ricalcolata: '2027-01-15T18:00' })];

  it('sposta una dose aperta', () => {
    const r = dopo(riga(2, 'prevista'));
    const gesto = r.parte(COPPIA);
    expect(stati(r)).toEqual({ 1: 'presa', 2: 'ricalcolata' });
    expect(r.conferma(gesto, COPPIA)).toEqual(COPPIA);
    expect(stati(r)).toEqual({ 1: 'presa', 2: 'ricalcolata' });
  });

  it.each(['presa', 'saltata', 'sospesa'])('non ne riapre una %s: ne in viaggio, ne confermata in ritardo', (stato) => {
    const r = dopo(riga(2, stato));
    const gesto = r.parte(COPPIA);
    expect(stati(r)).toEqual({ 1: 'presa', 2: stato });
    expect(r.conferma(gesto, COPPIA)).toEqual([COPPIA[0]]);
    expect(stati(r)).toEqual({ 1: 'presa', 2: stato });
  });

  it('la dose del gesto invece si riapre: e il suo annullo', () => {
    const r = dopo(PRESA);
    r.conferma(r.parte([APERTA]), [APERTA]);
    expect(stati(r)).toEqual({ 1: 'prevista' });
  });
});

describe('una dose riletta da sola, per sapere com e finito il suo gesto', () => {
  const LA_PRIMA = { chieste: ['2027-01-15-1-1'] };

  it('trovata presa, vale da adesso: non la riapre un registro chiesto dopo di lei e letto prima che il Mini la scrivesse', () => {
    // SENTINEL_QV_PIN_RILETTO
    const r = dopo(APERTA);
    const sola = r.chiedi();
    const registro = r.chiedi();
    r.riletto(sola, [PRESA], LA_PRIMA);
    r.accogli(registro, [APERTA]);
    expect(stati(r)).toEqual({ 1: 'presa' });
  });

  it('ma non copre cio che e stato confermato dopo che era stata chiesta: la presa annullata intanto resta aperta', () => {
    // SENTINEL_QV_PIN_RILETTO_SOTTO_UN_GESTO
    const r = dopo(PRESA);
    const sola = r.chiedi();
    r.conferma(r.parte([APERTA]), [APERTA]);
    r.accogli(r.chiedi(), [APERTA]); // the log has said it again since
    r.riletto(sola, [PRESA], LA_PRIMA);
    expect(stati(r)).toEqual({ 1: 'prevista' });
  });

  it('trovata aperta, e una lettura come le altre: un annullo la riapre, ma non se un registro chiesto dopo la da presa', () => {
    const r = dopo(PRESA);
    r.riletto(r.chiedi(), [APERTA], LA_PRIMA);
    expect(stati(r)).toEqual({ 1: 'prevista' });
    const sola = r.chiedi();
    r.accogli(r.chiedi(), [PRESA]);
    r.riletto(sola, [APERTA], LA_PRIMA);
    expect(stati(r)).toEqual({ 1: 'presa' });
  });

  it('delle altre dosi del giorno dice cio che dice una lettura: non copre un gesto confermato intanto, e non toglie niente', () => {
    const r = dopo(riga(2, 'prevista'), riga(3, 'presa'), riga(4, 'prevista'));
    const sola = r.chiedi();
    r.conferma(r.parte([riga(2, 'presa')]), [riga(2, 'presa')]);
    r.riletto(sola, [PRESA, riga(2, 'prevista'), riga(4, 'ricalcolata')], LA_PRIMA);
    expect(stati(r)).toEqual({ 1: 'presa', 2: 'presa', 3: 'presa', 4: 'ricalcolata' });
  });
});

describe('due registri, quello del piano e quello del guardiano', () => {
  it('di ogni dose vale cio che si e saputo per ultimo, da qualunque dei due', () => {
    // SENTINEL_QV_PIN_UNISCI
    const piano = dopo(APERTA, riga(2, 'prevista'), riga(3, 'prevista'));
    const guardiano = dopo(PRESA, riga(2, 'prevista'));
    piano.conferma(piano.parte([riga(2, 'presa')]), [riga(2, 'presa')]);
    piano.unisci(guardiano.note());
    expect(stati(piano)).toEqual({ 1: 'presa', 2: 'presa', 3: 'prevista' });
  });

  it('vale piu della copia, e solo per i giorni chiesti', () => {
    const piano = creaRegistro();
    const guardiano = dopo(PRESA, { ...riga(1, 'presa'), data: '2026-12-15' });
    piano.accogli(piano.chiedi(), [APERTA], { copia: true });
    piano.unisci(guardiano.note((l) => l.data >= '2027-01-01'));
    expect(piano.righe()).toEqual([PRESA]);
  });
});

describe('la copia del telefono, quando il Mini non risponde', () => {
  it('non porta via niente che venga dal Mini, e dice solo cio che non si sa', () => {
    const r = dopo(APERTA);
    r.conferma(r.parte([PRESA]), [PRESA]);
    r.accogli(r.chiedi(), [APERTA, riga(2, 'presa')], { copia: true });
    expect(stati(r)).toEqual({ 1: 'presa', 2: 'presa' });
  });

  it('e una lettura del Mini vale piu di lei, anche chiesta prima', () => {
    const r = creaRegistro();
    const delMini = r.chiedi();
    r.accogli(r.chiedi(), [APERTA, riga(2, 'presa')], { copia: true });
    r.accogli(delMini, [PRESA]);
    expect(stati(r)).toEqual({ 1: 'presa' });
  });
});

describe('le righe', () => {
  it('di un gesto tengono cio che il gesto non porta: il numero della riga del Mini', () => {
    const r = dopo({ ...APERTA, id: 41, created_at: '2027-01-15T07:00:00' });
    r.impara([PRESA]);
    expect(r.righe()).toEqual([{ ...PRESA, id: 41, created_at: '2027-01-15T07:00:00' }]);
  });

  it('cio che non e un elenco non e un registro vuoto: non porta niente, e non toglie niente', () => {
    // SENTINEL_QV_PIN_NON_ELENCO
    const r = dopo(PRESA);
    for (const nulla of [undefined, null, {}]) r.accogli(r.chiedi(), nulla);
    r.conferma(r.parte(undefined), undefined);
    expect(stati(r)).toEqual({ 1: 'presa' });
    r.svuota();
    expect(r.righe()).toEqual([]);
  });
});
