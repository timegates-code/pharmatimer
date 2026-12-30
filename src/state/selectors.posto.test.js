// @vitest-environment node
// ============================================================
// Where PRESA stays after a presa, and after its undo (decisions 1, 3 and 7 of
// 2026-12-30, choice 1 A and the change e of the answer to F1).
// SENTINEL_RA_POSTO_SUITE
// ============================================================
// The table of F1 1.4, row by row, and the case of midnight (answer to the stop
// of the same day). The phone, the Mini and the clock are in
// test/postoNelTempo.js; the long sequences in selectors.sequenze.*.test.js.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  selectCountersForDay,
  selectDaRegistrare,
  selectDoveTorna,
  selectEsitiFuoriPiano,
} from './selectors.js';
import { presaNellEsito } from '../domain/esitoRegistrazione.js';
import { IERI, OGGI, DOMANI, MIN, N, ESITI, al, chiave, mondo } from '../test/postoNelTempo.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const PRIMA = chiave(OGGI, 1);
const TOCCATA = chiave(OGGI, 2);

/** The doses of today, at an hour of today, with the ones of yesterday taken. */
const oggiAlle = (tipo, ore, hhmm) => mondo(tipo, ore, al(OGGI, hhmm), true);

describe('la tabella della decisione 3: dove sta PRESA dopo una presa, e dopo il suo annullo', () => {
  it.each([
    ['deve venire, e la prima anche', ['08:00', '14:00'], '07:30'],
    ['deve venire, e la prima e passata da meno di 60 minuti', ['08:00', '08:55'], '08:40'],
  ])('la dose toccata %s: non si puo toccare, la prima tiene il posto', async (_n, ore, ora) => {
    for (const tipo of ['fisso', 'intervallo']) {
      const w = await oggiAlle(tipo, ore, ora);
      expect(w.carte().get(PRIMA)).toBe('PRESA');
      expect(w.carte().get(TOCCATA)).toBe('aspetta');
    }
  });

  // [name, hours, now, what the dose before offers before the tap, what the
  //  dose tapped offers after the undo]. After the tap the dose before is
  //  always da registrare.
  const RIGHE = [
    ['deve venire, la prima passata da piu di 60', ['08:00', '14:00'], '10:00', 'da_registrare', 'PRESA'],
    ['passata da meno di 60, la prima da meno di 60', ['08:00', '08:30'], '08:40', 'PRESA', 'PRESA'],
    ['passata da meno di 60, la prima da piu di 60', ['08:00', '14:00'], '14:10', 'da_registrare', 'PRESA'],
    ['passata da piu di 60, la prima anche', ['08:00', '14:00'], '15:30', 'da_registrare', 'da_registrare'],
  ];
  for (const [nome, ore, ora, primaDelTocco, dopoAnnullo] of RIGHE) {
    for (const tipo of ['fisso', 'intervallo']) {
      it.each(ESITI)(`la dose toccata ${nome}, ${tipo}, registrazione %s`, async (esito) => {
        // SENTINEL_RA_PIN_TABELLA
        const w = await oggiAlle(tipo, ore, ora);
        const comeEra = w.carte();
        expect(comeEra.get(PRIMA)).toBe(primaDelTocco);
        await w.presa(TOCCATA, esito);
        expect(selectDaRegistrare(w.stato()).map((e) => e.key)).toContain(PRIMA);
        // At once, until T + n of both, and past it: never saltata, never PRESA.
        const adesso = Date.now();
        for (const m of [0, 5, 25, 55, 90]) {
          await w.vai(adesso + m * MIN);
          expect(w.carte().get(PRIMA)).toBe('da_registrare');
        }
        expect(w.dose(PRIMA).stato).toBe('prevista');
        if (esito !== 'riuscita') return;
        // The undo puts everything back, at the same instant.
        await w.vai(adesso);
        expect(selectDoveTorna(w.stato(), TOCCATA)).toBe(dopoAnnullo === 'PRESA' ? 'da_prendere' : 'da_registrare');
        expect(await w.annulla(TOCCATA)).toEqual({ ok: true });
        expect(w.carte()).toEqual(comeEra);
        expect(w.carte().get(TOCCATA)).toBe(dopoAnnullo);
        await w.vai(al(OGGI, ore[0]) + N);
        expect(w.carte().get(PRIMA)).toBe('da_registrare');
      });
    }
  }

  it.each(ESITI.slice(1))('la dose prima con una presa dichiarata %s tiene la sua card e il posto', async (esito) => {
    const w = await oggiAlle('fisso', ['08:00', '14:00'], '08:10');
    await w.presa(PRIMA, esito);
    expect(w.carte().get(PRIMA)).toBe(esito === 'in_corso' ? 'presa' : 'bloccata');
    expect(w.carte().get(TOCCATA)).toBe('aspetta');
    // Past its T + n it no longer holds the place.
    await w.vai(al(OGGI, '09:00'));
    expect(w.carte().get(TOCCATA)).toBe('PRESA');
    await w.vai(al(OGGI, '14:05'));
    await w.presa(TOCCATA);
    expect(presaNellEsito(w.stato().esiti[PRIMA])).toMatchObject({ ora_tocco: `${OGGI}T08:10:00` });
    expect(w.carte().get(PRIMA)).not.toBe('PRESA');
  });

  it('la 7 cambia cio che si propone, mai cio che si accetta: una PRESA arrivata su una dose che aspetta si registra', async () => {
    // SENTINEL_RA_PIN_SI_ACCETTA (M2)
    const w = await oggiAlle('fisso', ['08:00', '14:00'], '07:30');
    expect(w.carte().get(TOCCATA)).toBe('aspetta');
    expect(await w.presa(TOCCATA)).toEqual({ ok: true });
    expect(w.mini.get(TOCCATA).stato).toBe('presa');
    // The dose before is still to come: it keeps PRESA until the other's hour.
    expect(w.carte().get(PRIMA)).toBe('PRESA');
  });

  it('modifica e: a orario fisso, una presa oltre T + n toglie PRESA a una dose dopo che era gia ora', async () => {
    // SENTINEL_RA_PIN_MODIFICA_E
    const w = await oggiAlle('fisso', ['08:00', '14:00', '20:00'], '14:10');
    expect(w.carte().get(TOCCATA)).toBe('PRESA');
    await w.presa(PRIMA);
    expect(w.carte().get(TOCCATA)).toBe('da_registrare');
    // The 14:00 holds the place of the 20:00 until its own T + n (rule 1).
    expect(w.carte().get(chiave(OGGI, 3))).toBe('aspetta');
    await w.vai(al(OGGI, '15:00'));
    expect(w.carte().get(chiave(OGGI, 3))).toBe('PRESA');
  });

  it('modifica e: fra due dosi a meno di un ora, con la prima entro il suo T + n, PRESA resta', async () => {
    const w = await oggiAlle('fisso', ['08:00', '08:30'], '08:40');
    await w.presa(PRIMA);
    expect(w.carte().get(TOCCATA)).toBe('PRESA');
  });
});

describe('una dose da registrare per un altra presa', () => {
  const TERZA = chiave(OGGI, 3);

  it('non la sposta nessun altro gesto: la presa della dose prima non la ricalcola', async () => {
    // SENTINEL_RA_PIN_PROTETTA_PER_UNA_PRESA
    const w = await oggiAlle('intervallo', ['08:00', '16:00', '16:20'], '16:30');
    await w.presa(TERZA);
    expect(w.carte().get(TOCCATA)).toBe('da_registrare');
    await w.presa(PRIMA, 'riuscita', al(OGGI, '15:50'));
    expect(w.dose(TOCCATA)).toMatchObject({ stato: 'prevista', ora_ricalcolata: null });
    expect(w.carte().get(TOCCATA)).toBe('da_registrare');
  });

  it('rifatta dopo una registrazione non riuscita, la presa sposta la dose dopo come la prima volta', async () => {
    // SENTINEL_RA_PIN_PRESA_RIFATTA -- the presa being redone does not protect
    // the next dose from itself.
    const spostata = async (tentativi) => {
      const w = await oggiAlle('intervallo', ['08:00', '16:00'], '16:10');
      for (const esito of tentativi) await w.presa(PRIMA, esito, al(OGGI, '16:05'));
      return w.dose(TOCCATA).ora_ricalcolata;
    };
    expect(await spostata(['riuscita'])).toBe(`${DOMANI}T04:05`);
    expect(await spostata(['non_registrata', 'riuscita'])).toBe(`${DOMANI}T04:05`);
  });

  it('i contatori di oggi guardano anche le prese delle dosi di ieri', async () => {
    // SENTINEL_RA_PIN_CONTATORI_TUTTO_IL_PIANO
    const w = await mondo('fisso', ['08:00', '23:30'], al(OGGI, '23:50'), false);
    expect(selectCountersForDay(w.stato(), OGGI)).toMatchObject({ inRitardo: 1, restanti: 0 });
    await w.presa(chiave(IERI, 1));
    expect(selectCountersForDay(w.stato(), OGGI)).toMatchObject({ inRitardo: 0, restanti: 0 });
  });
});

// ------------------------------------------------------------
// At midnight the doses of the day before leave the plan. Their prese still
// count for the rules 2 and 3: the log is read one day before the plan begins.
// ------------------------------------------------------------

describe('a cavallo di mezzanotte la presa di una dose uscita dal piano conta ancora', () => {
  // [type, hours, the dose of yesterday, the dose of today whose hour had come]
  const CASI = [
    ['fisso', ['08:00', '23:30'], chiave(IERI, 1), chiave(OGGI, 2)],
    ['intervallo', ['12:30', '20:30', '23:30'], chiave(IERI, 3), chiave(OGGI, 3)],
  ];

  for (const [tipo, ore, diIeri, tardi] of CASI) {
    it.each(ESITI)(`${tipo}: una dose di ieri presa alle 23:55, registrazione %s, e la 23:30 resta da registrare`, async (esito) => {
      // SENTINEL_RA_PIN_MEZZANOTTE
      const w = await mondo(tipo, ore, al(OGGI, '23:55'), false);
      expect(w.carte().get(tardi)).toBe('PRESA');
      await w.presa(diIeri, esito);
      expect(w.carte().get(tardi)).toBe('da_registrare');
      for (const ora of ['00:00', '00:15', '00:29']) {
        await w.vai(al(DOMANI, ora));
        expect(w.dose(diIeri)).toBeUndefined();
        expect(w.carte().get(tardi)).toBe('da_registrare');
      }
    });
  }

  const [, ORE, DI_IERI, TARDI] = CASI[0];

  it('il verso che lascia fare: una dose di ieri presa alla sua ora non toglie PRESA alla 23:30', async () => {
    const w = await mondo('fisso', ORE, al(OGGI, '23:55'), false);
    await w.presa(DI_IERI, 'riuscita', al(IERI, '08:05'));
    for (const [giorno, ora] of [[OGGI, '23:55'], [DOMANI, '00:00'], [DOMANI, '00:29']]) {
      await w.vai(al(giorno, ora));
      expect(w.carte().get(TARDI)).toBe('PRESA');
    }
    await w.vai(al(DOMANI, '00:30'));
    expect(w.carte().get(TARDI)).toBe('da_registrare');
  });

  it('annullata dopo mezzanotte, la 23:30 torna da registrare, e il foglio lo dice prima', async () => {
    const w = await mondo('fisso', ORE, al(OGGI, '23:50'), false);
    await w.presa(DI_IERI);
    await w.presa(TARDI);
    await w.vai(al(DOMANI, '00:10'));
    expect(selectDoveTorna(w.stato(), TARDI)).toBe('da_registrare');
    await w.annulla(TARDI);
    expect(w.carte().get(TARDI)).toBe('da_registrare');
  });

  it('la presa registrata dopo mezzanotte da Registrazioni da chiarire conta da subito', async () => {
    // SENTINEL_RA_PIN_USCITA_REGISTRATA -- its outcome goes away, and nothing
    // reads the log again.
    const w = await mondo('fisso', ORE, al(OGGI, '23:55'), false);
    await w.presa(DI_IERI, 'non_registrata');
    await w.vai(al(DOMANI, '00:10'));
    expect(selectEsitiFuoriPiano(w.stato()).map((e) => e.chiave)).toEqual([DI_IERI]);
    expect(await w.presa(DI_IERI, 'riuscita', al(OGGI, '23:55'))).toEqual({ ok: true });
    expect(selectEsitiFuoriPiano(w.stato())).toEqual([]);
    expect(w.carte().get(TARDI)).toBe('da_registrare');
  });

  it('la registrazione che finisce dopo mezzanotte conta da subito', async () => {
    const w = await mondo('fisso', ORE, al(OGGI, '23:59'), false);
    await w.presa(DI_IERI, 'in_corso');
    await w.vai(al(DOMANI, '00:00'));
    await w.arriva(DI_IERI);
    expect(w.stato().esiti).toEqual({});
    expect(w.carte().get(TARDI)).toBe('da_registrare');
  });

  it('serve solo alle regole 2 e 3: la dose dell altro ieri non torna a schermo e non si conta', async () => {
    const con = await mondo('fisso', ORE, al(OGGI, '23:55'), false);
    await con.presa(DI_IERI);
    await con.vai(al(DOMANI, '01:00'));
    const senza = await mondo('fisso', ORE, al(DOMANI, '01:00'), false);
    expect(con.stato().plan).toEqual(senza.stato().plan);
    expect(con.carte()).toEqual(senza.carte());
    expect(selectCountersForDay(con.stato(), DOMANI)).toEqual(selectCountersForDay(senza.stato(), DOMANI));
    expect(selectDaRegistrare(con.stato()).map((e) => e.key)).toEqual(selectDaRegistrare(senza.stato()).map((e) => e.key));
  });
});
