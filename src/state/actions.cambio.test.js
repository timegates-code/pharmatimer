// ============================================================
// Cambiare orari o profilo non confonde le dosi: causa 7 della fase 1, decisioni
// 1 e 2 del 31/12/2026, con le correzioni della risposta a F1.
// SENTINEL_FO_PIN_CAMBIO_APP
// ============================================================
// L'app vera, coi suoi thunk, davanti a un Mini finto (test/cambioNelTempo.js).
// La regola da sola e in domain/cambioOrario.test.js, coi casi di test/casiCambio.js.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { telefono } from '../test/cambioNelTempo.js';
import { FARMACO, IERI, OGGI, DOMANI, DOPODOMANI, date, fisse, riga } from '../test/orariDiProva.js';
import { CASI } from '../test/casiCambio.js';
import { ORE_TENUTE_LS_KEY } from '../data/repository/oreTenuteStore.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** Un telefono dopo i cambi di un caso. */
async function dopo(prima, cambi) {
  const w = await telefono(prima);
  for (const c of cambi) expect(await w.cambia(c)).toMatchObject({ ok: true });
  return w;
}
const memoria = () => JSON.parse(localStorage.getItem(ORE_TENUTE_LS_KEY) ?? '{}');
/** localStorage che non scrive piu le ore, com'e un telefono pieno. */
function memoriaPiena() {
  const vera = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function scrivi(chiave, valore) {
    if (chiave === ORE_TENUTE_LS_KEY) throw new Error('QuotaExceededError');
    return vera.call(this, chiave, valore);
  });
}

describe('i casi, uno per uno', () => {
  it.each(CASI)('app: %s', async (_nome, prima, cambi, attesi) => {
    // SENTINEL_FO_PIN_CASI
    const w = await dopo(prima, cambi);
    expect(w.tutte()).toEqual(attesi);
  });

  it.each(CASI)('riaperta l app il piano e lo stesso: %s', async (_nome, prima, cambi, attesi) => {
    const w = await dopo(prima, cambi);
    const { plan } = w.stato();
    await w.apri();
    expect(w.tutte()).toEqual(attesi);
    expect(w.stato().plan).toEqual(plan);
    await w.azioni().rebuildPlan();
    expect(w.stato().plan).toEqual(plan);
  });

  it.each(CASI)('al cambio di giorno le dosi sono quelle di prima: %s', async (_nome, prima, cambi) => {
    const w = await dopo(prima, cambi);
    const ore = (giorno) => w.stato().plan.filter((e) => e.dateStr === giorno)
      .map((e) => `${e.ora_prevista} ${e.orario.dose_numero} ${e.stato} ${e.tolta === true}`);
    const [oggi, domani] = [ore(OGGI), ore(DOMANI)];
    await w.vai('00:01', DOMANI);
    expect([ore(OGGI), ore(DOMANI)]).toEqual([oggi, domani]);
    await w.apri();
    expect([ore(OGGI), ore(DOMANI)]).toEqual([oggi, domani]);
  });
});

describe('dentro i casi', () => {
  const caso = (inizio) => CASI.find(([nome]) => nome.startsWith(inizio)).slice(1, 3);

  it('8: la prossima e alle 00:30 della notte dopo', async () => {
    const w = await dopo(...caso('8.'));
    await w.vai('00:10', DOMANI);
    expect(w.carte(DOMANI)).toEqual([]);
    expect(w.carte(DOPODOMANI)).toEqual(['00:30 1 PRESA']);
  });

  it('14: la 20:00 ha PRESA dalle 09:00, quando la 08:00 tolta non tiene piu il posto', async () => {
    const w = await dopo(...caso('14.'));
    await w.vai('08:59');
    expect(w.carte(OGGI)[1]).toBe('20:00 2 aspetta');
    await w.vai('09:00');
    expect(w.carte(OGGI)).toEqual(['08:00 1 da_registrare tolta', '20:00 2 PRESA']);
  });

  it('rimessa la data di ieri, di ieri c e una dose sola, con la sua registrazione', async () => {
    const w = await dopo(...caso('data rimessa, di ieri'));
    expect(w.stato().plan.filter((e) => e.dateStr === IERI)).toMatchObject([
      { key: `${IERI}-1-1`, ora_prevista: '23:00', stato: 'presa', ora_effettiva: `${IERI}T23:00:00` },
    ]);
    expect(w.mini.log.size).toBe(1);
  });

  it('i promemoria seguono il piano: la dose tenuta alla vecchia ora si, quella tolta no', async () => {
    // SENTINEL_FO_PIN_PROMEMORIA_CAMBIO
    const tenuta = await dopo(...caso('2.'));
    expect(tenuta.calendario()).toEqual([`${OGGI} 20:00 2`, `${DOMANI} 08:00 1`, `${DOMANI} 18:00 2`]);
    const tolta = await dopo(...caso('14.'));
    expect(tolta.calendario()).toEqual([`${OGGI} 20:00 2`, `${DOMANI} 20:00 1`]);
    const sparita = await dopo({ righe: fisse('08:00', '20:00'), quando: '10:00' }, [{ righe: fisse('08:00') }]);
    expect(sparita.calendario()).toEqual([`${DOMANI} 08:00 1`]);
  });
});

describe('l avviso dopo un cambio (decisione 7)', () => {
  // Le parole, caso per caso, sono in domain/cambioOrario.test.js.
  const PRIMA = { righe: fisse('08:00', '20:00'), quando: '19:00' };
  const POI = { righe: fisse('08:00', '18:00') };

  it('salvato, dice che cosa oggi non segue gli orari nuovi, finche non si tocca «Ho capito»', async () => {
    // SENTINEL_FO_PIN_AVVISO_DOPO_IL_SALVA
    const w = await dopo(PRIMA, [POI]);
    expect(w.stato().avvisoOrari).toMatchObject([{ farmacoId: 1, nome: 'Medrol 16mg', giorno: OGGI, righe: [{ tipo: 'resta' }] }]);
    await w.azioni().rebuildPlan();
    expect(w.stato().avvisoOrari).toHaveLength(1);
    w.azioni().chiudiAvvisoOrari();
    expect(w.stato().avvisoOrari).toBeNull();
  });

  it('se a restare alla vecchia ora e solo la dose di domani, si apre e lo dice', async () => {
    // SENTINEL_QV_PIN_AVVISO_DOMANI -- il rilievo della consulenza: la 16:30 presa alle 21:00, e alle 22:55 diventa 07:00.
    const w = await dopo({ righe: fisse('16:30'), quando: '22:55', prese: { '16:30': '21:00' } }, [{ righe: fisse('07:00') }]);
    expect(w.carte(DOMANI)).toEqual(['16:30 2 PRESA']);
    expect(w.stato().avvisoOrari).toMatchObject([{ righe: [{ tipo: 'resta', dose: { giorno: DOMANI, ora: '16:30' }, dal: DOPODOMANI }] }]);
  });

  it('se tutto segue gli orari nuovi non c e', async () => {
    const w = await dopo({ ...PRIMA, quando: '10:00' }, [{ righe: fisse('08:00', '21:00') }]);
    expect(w.stato().avvisoOrari).toBeNull();
  });

  it('col profilo dice solo i farmaci che ci si legano', async () => {
    const [prima] = CASI.find(([nome]) => nome.startsWith('16, il ritorno')).slice(1);
    const fisso = { farmaco: { ...FARMACO, id: 2, nome: 'Eutirox 50' }, righe: fisse('07:00') };
    const w = await telefono({ ...prima, simili: [fisso] });
    await w.cambia({ profilo: 1 });
    expect(w.stato().avvisoOrari.map((a) => `${a.nome} ${a.righe.length}`)).toEqual(['Medrol 16mg 2']);
  });

  it('non salvato non c e; se non si sa, arriva quando l elenco dice che e stato scritto', async () => {
    // SENTINEL_FO_PIN_AVVISO_SCIOLTO
    const rifiutato = await telefono(PRIMA);
    rifiutato.mini.risposta = 'rifiuta';
    await rifiutato.cambia(POI);
    expect(rifiutato.stato().avvisoOrari).toBeNull();

    const w = await telefono(PRIMA);
    w.mini.risposta = 'tace';
    await w.cambia(POI);
    expect(w.stato().avvisoOrari).toBeNull();
    // L'invio era arrivato, e il Mini torna a rispondere.
    w.mini.orari = w.mini.orari.map((o) => (o.dose_numero === 2 ? { ...o, offset_minuti: 1080, ora_prevista: '18:00' } : o));
    w.mini.risposta = 'scrive';
    w.azioni().rileggiSalvataggi();
    await w.quiete();
    expect(w.stato().avvisoOrari).toMatchObject([{ farmacoId: 1, righe: [{ tipo: 'resta' }] }]);
    expect(w.carte(OGGI)).toEqual(['08:00 1 presa', '20:00 2 PRESA']);
  });
});

describe('le registrazioni di prima del cambio', () => {
  it('una presa tiene la sua ora, e si annulla ancora: la dose torna alla sua ora di prima', async () => {
    // SENTINEL_FO_PIN_ANNULLO_DOPO_IL_CAMBIO
    const w = await dopo({ righe: fisse('08:00', '20:00'), quando: '08:20' }, [{ righe: fisse('14:00', '20:00') }]);
    expect(w.dose(OGGI, 1)).toMatchObject({ stato: 'presa', ora_prevista: '08:00', ora_effettiva: `${OGGI}T08:00:00` });
    expect(await w.azioni().annullaAssunzione(`${OGGI}-1-1`)).toEqual({ ok: true });
    expect(w.carte(OGGI)).toEqual(['08:00 1 PRESA', '20:00 2 aspetta']);
    await w.apri();
    expect(w.carte(OGGI)).toEqual(['08:00 1 PRESA', '20:00 2 aspetta']);
  });

  it('16 al ritorno: la 20:30 presa si annulla, anche con la 02:00 di oggi gia presa', async () => {
    const w = await dopo(...CASI.find(([nome]) => nome.startsWith('16, il ritorno')).slice(1, 3));
    await w.vai('20:31');
    await w.azioni().presa(`${OGGI}-1-3`);
    expect(await w.azioni().annullaAssunzione(`${OGGI}-1-3`)).toEqual({ ok: true });
    expect(w.dose(OGGI, 3).stato).toBe('prevista');
  });

  it('una dose tolta e presa, se si annulla si puo solo registrare', async () => {
    const w = await dopo({ righe: fisse('08:00', '20:00'), quando: '08:20' }, [{ righe: fisse('20:00') }]);
    await w.azioni().annullaAssunzione(`${OGGI}-1-1`);
    expect(w.carte(OGGI)[0]).toBe('08:00 1 da_registrare tolta');
  });

  it('una dose tenuta alla vecchia ora, registrata dopo il cambio, manda al Mini quell ora', async () => {
    // SENTINEL_FO_PIN_ORA_MANDATA
    const w = await dopo({ righe: fisse('08:00', '20:00'), quando: '19:00' }, [{ righe: fisse('08:00', '18:00') }]);
    await w.vai('20:05');
    await w.azioni().presa(`${OGGI}-1-2`);
    expect(w.mandate).toMatchObject([{ data: OGGI, dose_numero: 2, ora_prevista: '20:00', delta_minuti: 5, stato: 'presa' }]);
    await w.apri();
    expect(w.carte(OGGI)[1]).toBe('20:00 2 presa');
  });

  it('una dose spostata da una presa in ritardo resta all ora spostata, col cambio di profilo, e il Mini lo sa', async () => {
    // SENTINEL_FO_PIN_RICALCOLATA_RESTA -- decision 1g.
    const farmaco = { tipo_frequenza: 'intervallo', intervallo_ore: 8 };
    const righe = [['colazione', 1], ['pranzo', 2]].map(([ancora, n]) => ({
      dose_numero: n, offset_minuti: 0, ancora_riferimento: ancora, descrizione_momento: null, data_specifica: null,
    }));
    const w = await telefono({ righe, farmaco, quando: '08:00', nonRegistrate: ['07:30'] });
    await w.azioni().presa(`${OGGI}-1-1`, { dataEffettiva: OGGI, oraEffettiva: '07:55' });
    const spostata = { stato: 'ricalcolata', ora_prevista: '13:00', ora_ricalcolata: `${OGGI}T15:55` };
    expect(w.dose(OGGI, 2)).toMatchObject(spostata);
    expect(await w.cambia({ alle: '09:00', profilo: 2 })).toEqual({ ok: true });
    expect(w.dose(OGGI, 2)).toMatchObject(spostata);
    expect(w.mini.log.get(`${OGGI}-1-2`)).toMatchObject({ stato: 'ricalcolata' });
    await w.azioni().rebuildPlan();
    expect(w.dose(OGGI, 2)).toMatchObject(spostata);
  });
});

describe('la memoria delle ore', () => {
  const DA_14_A_16 = { alle: '10:00', righe: fisse('16:00') };
  /** Il caso 15 dopo il primo cambio: la 08:00 da registrare, e alle 14:00 niente. */
  const primoCambio = () => dopo(
    { righe: fisse('08:00'), quando: '09:30', nonRegistrate: ['08:00'] }, [{ righe: fisse('14:00') }]
  );
  const COM_ERA = { ieri: ['08:00 1 presa'], oggi: ['08:00 1 da_registrare'], domani: ['14:00 1 PRESA'] };

  it('si scrive prima dell invio', async () => {
    // SENTINEL_FO_PIN_MEMORIA_PRIMA
    const w = await primoCambio();
    expect(w.invii).toHaveLength(1);
    expect(w.invii[0][ORE_TENUTE_LS_KEY]).toContain('08:00');
  });

  it.each([
    ['un farmaco', { righe: fisse('08:00'), quando: '09:30', nonRegistrate: ['08:00'] }, { righe: fisse('14:00') }, 'Salva'],
    ['il profilo attivo', { righe: [riga(1, '00:00', { ancora_riferimento: 'colazione' })], quando: '09:30' },
      { modifica: { id: 1, patch: { ora_colazione: '14:00' } } }, 'Salva'],
    ['un altro profilo', { righe: [riga(1, '00:00', { ancora_riferimento: 'colazione' })], quando: '09:30' }, { profilo: 2 }, 'Attiva'],
  ])('se non si riesce a scriverla il cambio non parte, e lo dice: %s', async (_nome, prima, cambio, tasto) => {
    // SENTINEL_FO_PIN_MEMORIA_PIENA
    const w = await telefono(prima);
    const { plan } = w.stato();
    memoriaPiena();
    const r = await w.cambia(cambio);
    expect(r).toMatchObject({ ok: false });
    expect(r.testo).toMatch(new RegExp(`Il telefono non riesce a ricordare gli orari di oggi\\. Libera un po' di spazio, poi tocca di nuovo ${tasto}\\.$`));
    expect(w.invii).toEqual([]);
    expect(w.stato().plan).toBe(plan);
  });

  it('se il calcolo cade il cambio non parte, e lo dice', async () => {
    const w = await telefono({ righe: fisse('08:00'), quando: '09:30' });
    const r = await w.cambia({ righe: [{ ...riga(1, '14:00'), data_specifica: 'mai' }], farmaco: { tipo_frequenza: 'fisso_date' } });
    expect(r).toMatchObject({ ok: false, testo: expect.stringMatching(/^Non salvato\. L'app non riesce a calcolare gli orari di oggi/) });
    expect(w.invii).toEqual([]);
  });

  it('senza niente da tenere non si scrive niente', async () => {
    const w = await telefono({ righe: fisse('08:00', '20:00'), quando: '07:00' });
    await w.cambia({ farmaco: { note: 'a digiuno' } });
    expect(w.invii[0][ORE_TENUTE_LS_KEY]).toBeUndefined();
    expect(localStorage.getItem(ORE_TENUTE_LS_KEY)).toBeNull();
  });

  it.each([
    ['rifiutato dal Mini', 'rifiuta'],
    ['senza risposta', 'tace'],
  ])('il secondo cambio %s: restano le ore del primo, anche riaprendo', async (_nome, risposta) => {
    // SENTINEL_FO_PIN_DUE_FIRME -- correction g.
    const w = await primoCambio();
    w.mini.risposta = risposta;
    expect(await w.cambia(DA_14_A_16)).toMatchObject({ ok: false });
    expect(w.tutte()).toEqual(COM_ERA);
    await w.apri();
    expect(w.tutte()).toEqual(COM_ERA);
  });

  it.each([
    ['non ancora scritto', false, COM_ERA],
    ['gia scritto dal Mini', true, { ...COM_ERA, domani: ['16:00 1 PRESA'] }],
  ])('l app chiusa a meta del secondo cambio, %s: la 08:00 resta da registrare, e oggi non c e altro', async (_n, scritto, attesi) => {
    const w = await primoCambio();
    w.mini.risposta = 'mai';
    await w.cambia(DA_14_A_16);
    if (scritto) w.mini.orari = w.mini.orari.map((o) => ({ ...o, offset_minuti: 960, ora_prevista: '16:00' }));
    w.mini.risposta = 'scrive';
    await w.apri();
    expect(w.tutte()).toEqual(attesi);
  });

  it('il secondo cambio scritto, ma la risposta si perde: riletto l elenco valgono le sue ore', async () => {
    const w = await primoCambio();
    w.mini.risposta = 'scrive_e_tace';
    expect(await w.cambia(DA_14_A_16)).toMatchObject({ ok: false, esito: 'non_si_sa' });
    expect(w.tutte()).toEqual({ ...COM_ERA, domani: ['16:00 1 PRESA'] });
  });

  it('le ore del cambio prima si tolgono solo quando il Mini ha confermato quello nuovo', async () => {
    const w = await primoCambio();
    const [prima] = memoria()[1];
    w.mini.risposta = 'tace';
    await w.cambia(DA_14_A_16);
    expect(memoria()[1]).toHaveLength(2);
    expect(memoria()[1]).toContainEqual(prima);
    w.mini.risposta = 'scrive';
    await w.cambia({ alle: '10:05', righe: fisse('16:00') });
    expect(memoria()[1]).toHaveLength(1);
    expect(memoria()[1]).not.toContainEqual(prima);
  });

  it('scritto sul Mini ma non nella copia del telefono: le ore di prima restano, perche la copia le vuole', async () => {
    const w = await primoCambio();
    const vera = w.repo.salvaFarmaco;
    w.repo.salvaFarmaco = async (richiesta) => ({ ...(await vera(richiesta)), copia: false });
    await w.cambia(DA_14_A_16);
    expect(memoria()[1]).toHaveLength(2);
  });

  it('tornati agli orari di prima, le ore vecchie di quegli orari non valgono piu', async () => {
    const w = await dopo({ righe: fisse('20:00'), quando: '10:00' }, [{ righe: fisse('08:00') }]);
    expect(w.carte(OGGI)).toEqual(['20:00 1 PRESA']);
    await w.cambia({ alle: '10:10', righe: fisse('20:00') });
    expect(memoria()).toEqual({});
    await w.cambia({ alle: '10:20', righe: fisse('21:00') });
    expect(w.carte(OGGI)).toEqual(['21:00 1 PRESA']);
  });

  it('si butta quando il suo giorno esce dal piano', async () => {
    const w = await primoCambio();
    expect(Object.keys(memoria()[1][0].giorni)).toEqual([IERI, OGGI]);
    await w.vai('08:00', DOMANI);
    expect(Object.keys(memoria()[1][0].giorni)).toEqual([OGGI]);
    await w.vai('08:00', DOPODOMANI);
    expect(memoria()).toEqual({});
  });
});

describe('il profilo', () => {
  const AI_PASTI = [riga(1, '00:00', { ancora_riferimento: 'colazione' }), riga(2, '00:00', { ancora_riferimento: 'cena' })];

  it('cambiare le ore di quello attivo segue la stessa regola di «Attiva»', async () => {
    const w = await dopo({ righe: AI_PASTI, quando: '10:00' }, [{ modifica: { id: 1, patch: { ora_colazione: '12:00', ora_cena: '19:00' } } }]);
    expect(w.carte(OGGI)).toEqual(['07:30 1 presa', '19:00 2 PRESA']);
    expect(w.carte(DOMANI)).toEqual(['12:00 1 aspetta', '19:00 2 aspetta']);
    await w.apri();
    expect(w.carte(OGGI)).toEqual(['07:30 1 presa', '19:00 2 PRESA']);
  });

  it('«Attiva» dice se non e riuscito, e il piano resta quello di prima', async () => {
    // SENTINEL_FO_PIN_ATTIVA_NON_RIUSCITO
    const w = await telefono({ righe: AI_PASTI, quando: '10:00' });
    w.mini.risposta = 'rifiuta';
    const prima = w.tutte();
    const r = await w.cambia({ profilo: 2 });
    expect(r).toMatchObject({ ok: false, testo: expect.stringMatching(/^Non attivato\./) });
    expect(w.stato().profiloAttivo.id).toBe(1);
    await w.apri();
    expect(w.tutte()).toEqual(prima);
  });

  it('un farmaco che non si lega al profilo non cambia, e non lascia niente nella memoria', async () => {
    const w = await dopo({ righe: fisse('08:00', '20:00'), quando: '10:00' }, [{ profilo: 2 }]);
    expect(w.carte(OGGI)).toEqual(['08:00 1 presa', '20:00 2 PRESA']);
    expect(localStorage.getItem(ORE_TENUTE_LS_KEY)).toBeNull();
  });
});

describe('le date del farmaco', () => {
  it('l inizio spostato a domani: le dosi passate restano da registrare, quelle da venire no', async () => {
    const w = await dopo(
      { righe: fisse('08:00', '20:00'), quando: '10:00', nonRegistrate: ['08:00'] }, [{ farmaco: { data_inizio: DOMANI } }]
    );
    expect(w.tutte()).toEqual({
      ieri: ['08:00 1 presa tolta', '20:00 2 presa tolta'], oggi: ['08:00 1 da_registrare tolta'],
      domani: ['08:00 1 PRESA', '20:00 2 aspetta'],
    });
  });

  it('la fine portata a ieri toglie oggi, e lascia ieri', async () => {
    const w = await dopo({ righe: fisse('08:00', '20:00'), quando: '10:00' }, [{ farmaco: { data_fine: IERI } }]);
    expect(w.tutte()).toEqual({ ieri: ['08:00 1 presa', '20:00 2 presa'], oggi: [], domani: [] });
  });

  it('una data scritta da domani in poi compare sempre, anche se quella prima dell elenco e di dieci giorni fa', async () => {
    // Scelta 4: con una data non c'e una prossima volta. La distanza normale sarebbe di undici giorni.
    const w = await dopo(
      { righe: date(['2027-01-03', '08:00'], [OGGI, '08:00']), quando: '10:00' },
      [{ righe: date(['2027-01-03', '08:00'], [DOMANI, '10:00']) }]
    );
    expect(w.tutte()).toEqual({ ieri: [], oggi: ['08:00 1 presa tolta'], domani: ['10:00 1 PRESA'] });
  });
});
