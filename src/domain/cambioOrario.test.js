// @vitest-environment node
// ============================================================
// Cambiare orari o profilo: la regola da sola (causa 7 della fase 1, decisione 1
// del 31/12/2026, F1 sezione 3 con le correzioni a-e e m).
// SENTINEL_FO_PIN_REGOLA_CAMBIO
// ============================================================
// Gli stessi casi, con l'app intera, in state/actions.cambio.test.js; i cambi a caso
// in cambioOrario.caso.test.js; le due notti del cambio d'ora in cambioOrario.dst.test.js.

import { describe, it, expect } from 'vitest';
import { cambiaOrario } from './cambioOrario.js';
import {
  IERI, OGGI, DOMANI, DOPODOMANI, PROFILI, FARMACO, al, date, farmacoDi, fisse, riga, rigaDelLog, soloLaRegola,
} from '../test/orariDiProva.js';
import { CASI } from '../test/casiCambio.js';
import { fattiRigaCambio } from '../utils/uiState.js';
import { testoRigaCambio } from '../utils/testi.js';

/** Un caso fino alla fine: il telefono, e l'ultimo cambio. */
function dopo(prima, cambi) {
  const w = soloLaRegola({ ...prima, profilo: PROFILI[(prima.profilo ?? 1) - 1], ms: al(OGGI, prima.quando) });
  let ultimo;
  for (const { alle, profilo, ...cambio } of cambi) {
    if (alle) w.stato.ms = al(OGGI, alle);
    ultimo = w.cambia({ ...cambio, ...(profilo ? { profilo: PROFILI[profilo - 1] } : {}) });
  }
  return { w, ultimo };
}
/** «08:00 1 presa tolta» senza quello che la card offre. */
const soloOre = (attesi) => attesi.map((a) => a.replace(/ (presa|PRESA|aspetta|da_registrare|bloccata)/, ''));
const foglio = (cambio) => cambio.righe.map((r) => testoRigaCambio(fattiRigaCambio(r, OGGI)));

describe('i casi: dosi, ore e numeri', () => {
  it.each(CASI)('regola: %s', (_nome, prima, cambi, attesi) => {
    const { w } = dopo(prima, cambi);
    expect({ ieri: w.ore(IERI), oggi: w.ore(OGGI), domani: w.ore(DOMANI) }).toEqual({
      ieri: soloOre(attesi.ieri), oggi: soloOre(attesi.oggi), domani: soloOre(attesi.domani),
    });
  });
});

describe('che cosa dice il foglio «Da quando valgono gli orari nuovi»', () => {
  // SENTINEL_FO_PIN_FOGLIO -- i testi di F1, sezione 5. Un caso che manca non ha niente da dire.
  const DICE = {
    '1.': ['Oggi resta alle 08:00. Da domani alle 14:00.'],
    '2.': ['Oggi resta alle 20:00. Da domani alle 18:00.'],
    '4. ': ['Quella delle 06:00 comincia domani: oggi la sua ora è già passata.'],
    '4,': ["Quella delle 06:00 oggi non c'è: la sua ora è già passata."],
    '8.': ["Quella di oggi è registrata alle 22:00: domani alle 00:30 non ce n'è un'altra. Da venerdì 15 gennaio alle 00:30."],
    '10.': ['Oggi resta alle 14:00. Da domani alle 08:00.', 'Oggi resta alle 20:30. Da domani alle 14:30.'],
    '11.': ["Quella di oggi è registrata alle 14:00: alle 16:00 non ce n'è un'altra. Da domani alle 16:00."],
    '12.': [
      'Quella delle 14:00 comincia domani: oggi la sua ora è già passata.',
      "Quella di oggi è registrata alle 18:30: alle 21:00 non ce n'è un'altra. Da domani alle 21:00.",
    ],
    '13.': ["Quella di oggi è registrata alle 08:00: alle 20:00 non ce n'è un'altra. Da domani alle 20:00."],
    '13,': ['Oggi resta alle 20:00. Da domani alle 08:00.'],
    '14.': ['Quella di oggi delle 08:00 non è registrata: è in «Da registrare».'],
    '15.': ['Oggi resta alle 08:00. Da domani alle 16:00.'],
    '16.': ["Quella di oggi è registrata alle 07:30: alle 10:30 non ce n'è un'altra. Da domani alle 10:30."],
    '16,': ['Oggi resta alle 10:30. Da domani alle 07:30.', 'Oggi resta alle 14:30. Da domani alle 13:00.'],
    '17.': ["Quella di oggi delle 08:00 ha una registrazione da chiarire: alle 14:00 non ce n'è un'altra. Da domani alle 14:00."],
    '18.': ['Quella delle 08:00 comincia domani: oggi la sua ora è già passata.'],
    'correzione b': ['Oggi resta alle 07:00. Da domani alle 00:00.', 'Oggi resta alle 10:00. Da domani alle 06:00.'],
    'correzione c': ["Quella di domani resta alle 02:00: oggi alle 21:00 non ce n'è un'altra. Da domani alle 21:00."],
    'correzione e': ['Oggi resta alle 15:30.'],
    'scelta 2': ['Oggi resta alle 23:30.'],
    'ora occupata, esempio 1': ['Oggi resta alle 20:00. Da domani alle 14:00.'],
    'ora occupata, esempio 2': ["Quella di oggi è registrata alle 11:00: alle 18:00 non ce n'è un'altra. Da domani alle 18:00."],
  };

  it.each(CASI)('foglio: %s', (nome, prima, cambi) => {
    const chiave = Object.keys(DICE).find((c) => nome.startsWith(c));
    expect(foglio(dopo(prima, cambi).ultimo)).toEqual(DICE[chiave] ?? []);
  });

  it('una dose saltata, o sospesa, lo dice con la sua parola', () => {
    const conStato = (stato) => dopo(
      { righe: fisse('08:00'), quando: '10:00', registro: [rigaDelLog(OGGI, 1, '08:00', { stato, ora_effettiva: null })] },
      [{ righe: fisse('20:00') }]
    ).ultimo;
    expect(foglio(conStato('saltata'))).toEqual(["Quella di oggi delle 08:00 è saltata: alle 20:00 non ce n'è un'altra. Da domani alle 20:00."]);
    expect(foglio(conStato('sospesa'))).toEqual(["Quella di oggi delle 08:00 è sospesa: alle 20:00 non ce n'è un'altra. Da domani alle 20:00."]);
  });

  it('una dose segnata saltata prima della sua ora e gia decisa: resta li, e alla nuova ora non ce n e un altra', () => {
    // SENTINEL_FO_PIN_CHIUSA_IN_ANTICIPO -- 1a.
    const registro = [rigaDelLog(OGGI, 1, '08:00'), rigaDelLog(OGGI, 2, '20:00', { stato: 'saltata', ora_effettiva: null })];
    const { w, ultimo } = dopo({ righe: fisse('08:00', '20:00'), quando: '10:00', registro }, [{ righe: fisse('08:00', '21:00') }]);
    expect(w.ore(OGGI)).toEqual(['08:00 1', '20:00 2']);
    expect(foglio(ultimo)).toEqual(["Quella di oggi delle 20:00 è saltata: alle 21:00 non ce n'è un'altra. Da domani alle 21:00."]);
  });

  it('una dose aggiunta troppo vicina dice a quale', () => {
    const { w, ultimo } = dopo({ righe: fisse('08:00', '20:00'), quando: '13:00', prese: { '08:00': '12:00' } }, [
      { righe: [...fisse('08:00', '20:00'), riga(3, '14:00')] },
    ]);
    expect(w.ore(OGGI)).toEqual(['08:00 1', '20:00 2']);
    expect(foglio(ultimo)).toEqual(['Quella delle 14:00 comincia domani: oggi è troppo vicina a quella delle 12:00.']);
  });

  it.each([
    // SENTINEL_FO_PIN_MAI_IN_SILENZIO -- i tre della consulenza, 31/12 alle 23:29: la dose di cui prende il posto e
    // ancora scritta per oggi, e il foglio taceva.
    ['la 23:00, al posto della 19:30 non registrata', '23:00', { righe: fisse('14:00', '19:30'), quando: '22:35', nonRegistrate: ['19:30'] },
      fisse('23:00', '19:30'), ['Oggi resta alle 19:30. Da domani alle 23:00.']],
    ['la 05:00, al posto della 23:00 di ieri non registrata', '05:00', {
      righe: fisse('09:00', '14:30', '19:30', '23:00'), quando: '00:05',
      registro: ['09:00', '14:30', '19:30'].map((ora, i) => rigaDelLog(IERI, i + 1, ora)),
    }, fisse('09:00', '14:30', '05:00', '23:00'), ["Quella di ieri resta alle 23:00: oggi alle 05:00 non ce n'è un'altra. Da domani alle 05:00."]],
    ['la 17:00, troppo vicina alla 11:00 presa tardi', '17:00', {
      righe: fisse('03:30', '06:30', '11:00', '21:30'), quando: '16:40', prese: { '11:00': '14:45' },
    }, fisse('17:00', '06:30', '11:00', '21:30'), ['Oggi resta alle 21:30. Da domani alle 17:00.', "Domani c'è ancora quella delle 03:30."]],
  ])('una dose scritta per oggi che non c e ha la sua riga: %s', (_nome, ora, prima, righe, dice) => {
    const { w, ultimo } = dopo(prima, [{ righe }]);
    expect(w.ore(OGGI).some((d) => d.startsWith(ora))).toBe(false);
    expect(foglio(ultimo)).toEqual(dice);
  });

  it('anche se con lo stesso cambio la terapia finisce oggi, la dose che manca ha la sua riga', () => {
    // SENTINEL_FO_PIN_FINE_OGGI -- trovati dalla corsa a caso. La dose delle 18:30 e quella di domani all una.
    const saltata = rigaDelLog(DOMANI, 1, '01:00', { stato: 'saltata', ora_effettiva: null });
    const finisceOggi = (registro, quando) => foglio(dopo({ righe: fisse('01:00'), quando, registro }, [
      { righe: fisse('18:30'), farmaco: { data_fine: OGGI } },
    ]).ultimo);
    const presaTardi = (ora) => rigaDelLog(OGGI, 1, '01:00', { ora_effettiva: `${OGGI}T${ora}:00` });
    expect(finisceOggi([presaTardi('01:00'), saltata], '06:00')).toEqual([
      "Quella di domani delle 01:00 è saltata: oggi alle 18:30 non ce n'è un'altra.",
    ]);
    expect(finisceOggi([presaTardi('12:00')], '13:00')).toEqual(["Quella delle 18:30 oggi non c'è: è troppo vicina a quella delle 12:00."]);
  });

  it('di un ora dove una dose c e, tenuta da un cambio prima, il foglio non dice che manca', () => {
    // SENTINEL_FO_PIN_NON_DIRE_CHE_MANCA -- la 08:00, non registrata, e diventata 12:00; poi si aggiunge anche la 08:00.
    const { w, ultimo } = dopo({ righe: fisse('08:00'), quando: '09:00', nonRegistrate: ['08:00'] }, [
      { righe: fisse('12:00') }, { righe: fisse('12:00', '08:00') },
    ]);
    expect(w.ore(OGGI)).toEqual(['08:00 1']);
    expect(foglio(ultimo)).toEqual(['Oggi resta alle 08:00. Da domani alle 12:00.']);
  });

  it('una dose presa prima della sua ora, che resta scritta li, non ha niente da dire', () => {
    const { ultimo } = dopo({ righe: fisse('08:00', '20:00'), quando: '19:00', prese: { '20:00': '18:30' } }, [
      { righe: fisse('07:00', '20:00') },
    ]);
    expect(foglio(ultimo)).toEqual([]);
  });
});

describe('il foglio dice anche le dosi dei giorni dopo', () => {
  // SENTINEL_QV_PIN_FOGLIO_DOMANI -- 1/1/2027: fino ad allora diceva solo oggi. Le stesse condizioni,
  // su tutti i giorni, nelle corse a caso.
  const finisce = (giorno) => ({ data_fine: giorno });

  it('domani resta alla vecchia ora, e la nuova comincia il giorno dopo', () => {
    // La 16:30 di oggi presa alle 21:00: le 07:00 di domani sono a dieci ore, meno della meta di 24.
    const { w, ultimo } = dopo({ righe: fisse('16:30'), quando: '22:55', prese: { '16:30': '21:00' } }, [{ righe: fisse('07:00') }]);
    expect(w.ore(DOMANI)).toEqual(['16:30 2']);
    expect(foglio(ultimo)).toEqual(['Domani resta alle 16:30. Da venerdì 15 gennaio alle 07:00.']);
  });

  it('una dose nuova che domani non c e: a quale e troppo vicina, e da quando comincia', () => {
    const registro = [rigaDelLog(OGGI, 1, '06:00'), rigaDelLog(DOMANI, 1, '06:00', { ora_effettiva: `${OGGI}T19:02:00` })];
    const { w, ultimo } = dopo({ righe: fisse('06:00'), quando: '19:55', registro }, [{ righe: [...fisse('06:00'), riga(2, '01:30')] }]);
    expect(w.ore(DOMANI)).toEqual(['06:00 1']);
    expect(foglio(ultimo)).toEqual([
      'Quella delle 01:30 comincia venerdì 15 gennaio: oggi la sua ora è già passata.',
      'Quella delle 01:30 comincia venerdì 15 gennaio: domani è troppo vicina a quella delle 19:02.',
    ]);
  });

  it('se la terapia finisce domani: quella che non c e, e quella che c e ancora', () => {
    const { w, ultimo } = dopo({ righe: fisse('22:00'), quando: '22:30', farmaco: finisce(DOMANI) }, [
      { righe: fisse('08:00'), farmaco: finisce(DOMANI) }, { righe: fisse('08:00', '16:30'), farmaco: finisce(DOMANI) },
    ]);
    expect(w.ore(DOMANI)).toEqual(['22:00 3']);
    expect(foglio(ultimo)).toEqual([
      "Quella delle 16:30 oggi non c'è: la sua ora è già passata.",
      "Quella di oggi è registrata alle 22:00: domani alle 08:00 non ce n'è un'altra.",
      "Quella delle 16:30 domani non c'è: è troppo vicina a quella delle 22:00.",
      "Domani c'è ancora quella delle 22:00.",
    ]);
  });

  it('e di un giorno ancora dopo scrive la data', () => {
    const { ultimo } = dopo({ righe: fisse('22:00'), quando: '18:00', farmaco: finisce(DOPODOMANI) }, [
      { righe: fisse('08:00'), farmaco: finisce(DOPODOMANI) },
    ]);
    expect(foglio(ultimo)).toEqual(["Il 15 gennaio c'è ancora quella delle 22:00."]);
  });

  it('«Da ...» e dopo il giorno della riga: domani la 22:30 c e, e del 15 non lo dice', () => {
    // SENTINEL_QV_PIN_DA_QUANDO -- l ultimo giorno la 21:30 resta per la fine, e ferma la 15:30 (correzione e).
    const { w, ultimo } = dopo({ righe: fisse('10:30', '15:30', '21:30'), quando: '07:40', farmaco: finisce(DOPODOMANI) }, [
      { righe: fisse('10:30', '01:00', '22:30'), farmaco: finisce(DOPODOMANI) },
    ]);
    expect(w.ore(DOMANI)).toEqual(['01:00 2', '10:30 1', '22:30 3']);
    expect(foglio(ultimo)).toEqual([
      "Quella del 15 gennaio resta alle 15:30: alle 22:30 non ce n'è un'altra.", "Il 15 gennaio c'è ancora quella delle 21:30.",
    ]);
  });

  it('una dose registrata due giorni fa, che dopo tre cambi tiene il posto di una di oggi, ha la sua riga', () => {
    // SENTINEL_QV_PIN_DUE_GIORNI_FA -- due cambi ieri e uno oggi: ognuno la porta avanti di undici ore.
    const w = soloLaRegola({ righe: fisse('23:00'), ms: al(IERI, '08:00'), registro: [rigaDelLog('2027-01-11', 1, '23:00')] });
    w.cambia({ righe: fisse('10:00') });
    w.cambia({ righe: fisse('21:00') });
    w.stato.ms = al(OGGI, '07:00');
    const ultimo = w.cambia({ righe: fisse('08:00') });
    expect(w.ore(OGGI)).toEqual([]);
    expect(foglio(ultimo)).toEqual(["Quella dell'11 gennaio è registrata alle 23:00: oggi alle 08:00 non ce n'è un'altra. Da domani alle 08:00."]);
  });

  it('una dose di oggi portata dopo mezzanotte da una presa in ritardo e di domani, come la sua card', () => {
    // SENTINEL_QV_PIN_DOVE_CADE -- la 11:00 presa alle 13:00 porta la 23:00 all una. Diceva «Oggi resta alle 01:00».
    const registro = [
      rigaDelLog(OGGI, 1, '11:00', { ora_effettiva: `${OGGI}T13:00:00` }),
      rigaDelLog(OGGI, 2, '23:00', { stato: 'ricalcolata', ora_effettiva: null, ora_ricalcolata: `${DOMANI}T01:00:00`, gap_minuti: 120 }),
    ];
    const { ultimo } = dopo(
      { righe: fisse('11:00', '23:00'), farmaco: { tipo_frequenza: 'intervallo', intervallo_ore: 12 }, quando: '13:30', registro },
      [{ righe: fisse('10:00', '22:00') }]
    );
    expect(foglio(ultimo)).toEqual(["Quella di domani resta alle 01:00: oggi alle 22:00 non ce n'è un'altra. Da domani alle 22:00."]);
  });
});

describe('quando non c e niente da spostare', () => {
  const programma = { farmaco: { ...FARMACO, ...farmacoDi(fisse('08:00')) }, orari: fisse('08:00'), profilo: PROFILI[0] };
  const chiedi = (prima, poi) => cambiaOrario({ prima, dopo: poi, piano: [], giornoDelPiano: OGGI, oggi: OGGI, adessoMs: al(OGGI, '10:00') });

  it('le note, il nome, la fine scritta vuota: il cambio non tocca gli orari', () => {
    const altro = { ...programma, farmaco: { ...programma.farmaco, nome: 'Medrol', note: 'a digiuno', data_fine: '' } };
    expect(chiedi(programma, altro)).toMatchObject({ uguale: true, giorni: {}, righe: [] });
  });

  it('un orario che non si legge non passa per buono: il cambio non deve partire', () => {
    expect(() => chiedi(programma, { ...programma, orari: [{ ...riga(1, '14:00'), data_specifica: 'mai' }], farmaco: { ...FARMACO, tipo_frequenza: 'fisso_date' } })).toThrow();
  });
});

describe('chi e chi', () => {
  it('a pari di coppie e di distanza vince lo stesso giorno: 20:00 e 08:00 sono a dodici ore da tutte e due le parti', () => {
    const { w } = dopo({ righe: fisse('20:00'), quando: '07:00' }, [{ righe: fisse('08:00') }]);
    expect(w.ore(OGGI)).toEqual(['08:00 1']);
    expect(w.ore(DOMANI)).toEqual(['08:00 1']);
  });

  it('a pari in tutto resta sola la piu presto: la dose che deve venire c e ancora', () => {
    // SENTINEL_FO_PIN_PARI -- le 14:00 sono a meta fra le 08:00, presa, e le 20:00: la 14:00 e la 20:00.
    const { w } = dopo({ righe: fisse('08:00', '20:00'), quando: '10:00' }, [{ righe: fisse('14:00') }]);
    expect(w.ore(OGGI)).toEqual(['08:00 1 tolta', '20:00 2']);
    expect(w.ore(DOMANI)).toEqual(['14:00 1']);
  });

  it('fra due dosi nuove a pari resta sola la piu tardi, che entra se c e posto', () => {
    const { w } = dopo({ righe: fisse('14:00'), quando: '10:00' }, [{ righe: fisse('12:00', '16:00') }]);
    expect(w.ore(OGGI)).toEqual(['12:00 1', '16:00 2']);
  });
});

describe('le distanze', () => {
  it('la meta esatta basta, un minuto meno no', () => {
    // SENTINEL_FO_PIN_META -- dalle 03:00 alle 13:00 sono dieci ore; la 08:00 resta, perche le 03:00 sono passate.
    const alle = (ora) => dopo({ righe: fisse('08:00', '18:00'), quando: '07:00' }, [{ righe: fisse('03:00', ora) }]).w.ore(OGGI);
    expect(alle('13:00')).toEqual(['08:00 1', '13:00 2']);
    expect(alle('12:59')).toEqual(['08:00 1', '18:00 2']);
  });

  it('conta la pillola, e non l ora della dose', () => {
    const { w } = dopo({ righe: fisse('08:00', '20:00'), quando: '13:30', prese: { '08:00': '13:00' } }, [{ righe: fisse('08:00', '16:00') }]);
    expect(w.ore(OGGI)).toEqual(['08:00 1', '20:00 2']);
  });

  it('conta anche la pillola di una dose che viene dopo, presa in anticipo', () => {
    // La 20:00 e gia stata presa alle 13:00: la 18:00 non puo andare alle 14:00.
    const { w } = dopo({ righe: fisse('08:00', '18:00', '20:00'), quando: '13:30', prese: { '20:00': '13:00' } }, [
      { righe: fisse('08:00', '14:00', '20:00') },
    ]);
    expect(w.ore(OGGI)).toEqual(['08:00 1', '18:00 2', '20:00 3']);
  });

  it('chi va piu tardi non si ferma accanto a una che resta, nemmeno se in mezzo ce n e una gia saltata', () => {
    // La 22:00 resta perche le 02:00 sono dopo la fine; la 20:00 andrebbe alle 21:45.
    const registro = [rigaDelLog(OGGI, 2, '21:00', { stato: 'saltata', ora_effettiva: null })];
    const { w } = dopo({ righe: fisse('20:00', '21:00', '22:00'), quando: '19:00', farmaco: { data_fine: OGGI }, registro }, [
      { righe: fisse('21:45', '23:45', '02:00'), farmaco: { data_fine: OGGI } },
    ]);
    expect(w.ore(OGGI)).toEqual(['20:00 1', '21:00 2', '22:00 3']);
  });
});

describe('due cambi di fila', () => {
  const FINE = { data_fine: DOMANI };

  it('una dose tenuta per la fine della terapia non si perde al cambio dopo', () => {
    // SENTINEL_FO_PIN_AL_POSTO_DI -- la 18:00 di domani resta: le 03:30 sarebbero dopo la fine.
    const { w } = dopo({ righe: fisse('18:00'), quando: '13:45', farmaco: FINE }, [
      { righe: fisse('03:30'), farmaco: FINE }, { alle: '16:45', righe: fisse('05:30'), farmaco: FINE },
    ]);
    expect(w.ore(OGGI)).toEqual([]);
    expect(w.ore(DOMANI)).toEqual(['05:30 1', '18:00 2']);
  });

  it('una dose rimasta alla vecchia ora non prende il posto di una che deve venire', () => {
    // SENTINEL_FO_PIN_IL_SUO_POSTO -- la 02:00 di oggi e la 18:00 di ieri: alle 07:00 di oggi ci va la 18:00 di stasera.
    const { w } = dopo({ righe: fisse('02:00'), quando: '05:15', nonRegistrate: ['02:00'] }, [
      { righe: fisse('18:00') }, { alle: '06:45', righe: fisse('07:00') },
    ]);
    expect(w.ore(OGGI)).toEqual(['02:00 1', '18:00 2']);
    expect(w.ore(DOMANI)).toEqual(['07:00 1']);
  });

  it('una dose gia tolta non prende il posto di una che deve venire', () => {
    // SENTINEL_FO_PIN_TOLTA_SOLA -- senza la 08:00, le 13:00 sono piu vicine a lei che alla 20:00.
    const { w } = dopo({ righe: fisse('08:00', '20:00'), quando: '10:00' }, [{ righe: fisse('20:00') }, { alle: '10:05', righe: fisse('13:00') }]);
    expect(w.ore(OGGI)).toEqual(['08:00 1 tolta', '20:00 2']);
    expect(w.ore(DOMANI)).toEqual(['13:00 1']);
  });

  it('l inizio portato a oggi, e poi un altro cambio: nessuna dose di oggi si perde', () => {
    // SENTINEL_FO_PIN_POSTI_OCCUPATI -- le dosi di ieri, tolte, hanno gia il loro posto: contate due volte, le altre scorrono.
    const { w } = dopo({ righe: fisse('08:00', '14:00', '20:00'), quando: '10:00' }, [
      { farmaco: { data_inizio: OGGI } }, { righe: fisse('08:00', '14:00', '21:00') },
    ]);
    expect(w.ore(OGGI)).toEqual(['08:00 1', '14:00 2', '21:00 3']);
  });

  it('l inizio portato avanti due volte: una dose per ora, coi numeri scritti', () => {
    const righe = fisse('02:00', '12:00', '16:00');
    const { w } = dopo({ righe, quando: '09:10' }, [{ farmaco: { data_inizio: OGGI } }, { farmaco: { data_inizio: DOMANI } }]);
    expect(w.ore(OGGI)).toEqual(['02:00 1 tolta']);
    expect(w.ore(DOMANI)).toEqual(['02:00 1', '12:00 2', '16:00 3']);
  });

  it('una dose di domani gia presa e ancora quella, dopo una fine messa a oggi e poi tolta', () => {
    // SENTINEL_FO_PIN_NASCOSTA -- la fine la toglie dal piano, e non dal registro: senza, tornava da prendere.
    const registro = [
      rigaDelLog(OGGI, 1, '08:00'), rigaDelLog(OGGI, 2, '20:00'), rigaDelLog(DOMANI, 1, '08:00', { ora_effettiva: `${OGGI}T21:30:00` }),
    ];
    const { w } = dopo({ righe: fisse('08:00', '20:00'), quando: '22:00', registro }, [
      { farmaco: { data_fine: OGGI } }, { farmaco: { data_fine: null } },
    ]);
    expect(w.ore(DOMANI)).toEqual(['08:00 1', '20:00 2']);
    expect(w.piano().find((e) => e.key === `${DOMANI}-1-1`).stato).toBe('presa');
  });

  it('e non prende il posto di una che deve venire', () => {
    // SENTINEL_FO_PIN_NASCOSTA_SOLA -- la 17:30 di domani, gia saltata, e quella di oggi, tenuta li per la fine.
    const registro = [rigaDelLog(IERI, 1, '17:30'), rigaDelLog(DOMANI, 1, '17:30', { stato: 'saltata', ora_effettiva: null })];
    const { w } = dopo({ righe: fisse('17:30'), quando: '16:00', registro }, [
      { farmaco: { data_fine: OGGI } }, { righe: fisse('04:00') }, { righe: fisse('15:30') },
    ]);
    expect(w.ore(OGGI)).toEqual(['17:30 1']);
  });

  it('una dose tolta per sbaglio, rimessa, e di nuovo quella', () => {
    const { w } = dopo({ righe: fisse('08:00', '20:00'), quando: '08:30', nonRegistrate: ['08:00'] }, [
      { righe: fisse('20:00') }, { alle: '08:31', righe: fisse('08:00', '20:00') },
    ]);
    expect(w.ore(OGGI)).toEqual(['08:00 1', '20:00 2']);
  });
});

describe('una presa dichiarata e non ancora registrata', () => {
  it('prima della sua ora vale come presa: la dose resta, e alla nuova ora non ce n e un altra', () => {
    // SENTINEL_FO_PIN_DICHIARATA_IN_ANTICIPO -- 1e, caso 17: la 20:00 toccata alle 18:30, col Mini che non risponde.
    const key = `${OGGI}-1-2`;
    const esito = {
      chiave: key, farmaco_id: 1, data: OGGI, dose_numero: 2, esito: 'da_verificare', causa: 'mini', op: 'presa', presa: true,
      ora_tocco: `${OGGI}T18:30:00`, inviata_ms: 1, bersaglio: { stato: 'presa' }, ora_prevista: '20:00',
    };
    const { w, ultimo } = dopo({ righe: fisse('08:00', '20:00'), quando: '19:00', esiti: { [key]: esito } }, [
      { righe: fisse('08:00', '21:00') },
    ]);
    expect(w.ore(OGGI)).toEqual(['08:00 1', '20:00 2']);
    expect(foglio(ultimo)).toEqual([
      "Quella di oggi delle 20:00 ha una registrazione da chiarire: alle 21:00 non ce n'è un'altra. Da domani alle 21:00.",
    ]);
  });
});

describe('le dosi spostate da una presa in ritardo', () => {
  const INTERVALLO = { tipo_frequenza: 'intervallo', intervallo_ore: 12 };
  const spostata = rigaDelLog(OGGI, 2, '20:00', {
    stato: 'ricalcolata', ora_effettiva: null, ora_ricalcolata: `${OGGI}T22:00:00`, gap_minuti: 120,
  });
  const presa = rigaDelLog(OGGI, 1, '08:00', { ora_effettiva: `${OGGI}T10:00:00` });
  const prima = { righe: fisse('08:00', '20:00'), farmaco: INTERVALLO, quando: '11:00', registro: [presa, spostata] };

  it('restano alla loro ora, col loro numero', () => {
    // SENTINEL_FO_PIN_RICALCOLATA_FERMA -- 1g.
    const { w, ultimo } = dopo(prima, [{ righe: fisse('09:00', '21:00') }]);
    expect(w.ore(OGGI)).toEqual(['08:00 1', '20:00 2']);
    expect(w.piano().find((e) => e.key === `${OGGI}-1-2`)).toMatchObject({ stato: 'ricalcolata', ora_ricalcolata: `${OGGI}T22:00:00` });
    expect(foglio(ultimo)).toEqual(['Oggi resta alle 22:00. Da domani alle 21:00.']);
  });

  it('si abbina dalla sua ora scritta, e non da quella a cui e andata', () => {
    // SENTINEL_FO_PIN_RICALCOLATA_DAL_SUO_POSTO -- le 08:00 di domani restano della dose di domani.
    const registro = [rigaDelLog(OGGI, 1, '19:30', { stato: 'ricalcolata', ora_effettiva: null, ora_ricalcolata: `${OGGI}T22:00:00` })];
    const { w } = dopo({ righe: fisse('19:30'), farmaco: { tipo_frequenza: 'intervallo', intervallo_ore: 24 }, quando: '15:35', registro }, [
      { righe: fisse('08:00') },
    ]);
    expect(w.ore(OGGI)).toEqual(['19:30 1']);
    expect(w.ore(DOMANI)).toEqual(['19:30 2']);
  });

  it('tolta prima della sua ora sparisce, anche se l aveva spostata una presa', () => {
    // SENTINEL_FO_PIN_RICALCOLATA_TOLTA -- punto m. Anche quando e l'inizio che va a domani.
    expect(dopo(prima, [{ righe: fisse('08:00') }]).w.ore(OGGI)).toEqual(['08:00 1']);
    expect(dopo(prima, [{ farmaco: { ...INTERVALLO, data_inizio: DOMANI } }]).w.ore(OGGI)).toEqual(['08:00 1 tolta']);
  });

  it('se con lo stesso cambio la terapia finisce prima del suo giorno, va alla sua ora nuova come le altre', () => {
    // SENTINEL_FO_PIN_RICALCOLATA_OLTRE_LA_FINE -- la 02:00 di domani, spostata alle 04:00, diventa la 23:00 di oggi.
    const registro = [
      rigaDelLog(OGGI, 1, '02:00'), rigaDelLog(OGGI, 2, '14:00', { ora_effettiva: `${OGGI}T16:00:00` }),
      rigaDelLog(DOMANI, 1, '02:00', { stato: 'ricalcolata', ora_effettiva: null, ora_ricalcolata: `${DOMANI}T04:00:00`, gap_minuti: 120 }),
    ];
    const { w, ultimo } = dopo({ righe: fisse('02:00', '14:00'), farmaco: INTERVALLO, quando: '17:00', registro }, [
      { righe: fisse('23:00', '14:00'), farmaco: { ...INTERVALLO, data_fine: OGGI } },
    ]);
    expect(w.ore(OGGI)).toEqual(['02:00 1', '14:00 2', '23:00 3']);
    expect(foglio(ultimo)).toEqual([]);
  });
});

describe('i numeri', () => {
  it('un numero di oggi non passa a un altra dose nemmeno al cambio dopo', () => {
    // SENTINEL_FO_PIN_NUMERI_USATI -- la 2 di oggi era delle 20:00, sparita: la nuova e la 3.
    const { w } = dopo({ righe: fisse('08:00', '20:00'), quando: '10:00' }, [
      { righe: fisse('08:00') }, { alle: '10:05', righe: fisse('08:00', '19:00') },
    ]);
    expect(w.ore(OGGI)).toEqual(['08:00 1', '19:00 3']);
    expect(w.ore(DOMANI)).toEqual(['08:00 1', '19:00 2']);
  });

  it('una dose presa in anticipo da domani tiene il suo, e l altra ne prende uno libero', () => {
    const registro = [rigaDelLog(DOMANI, 1, '08:00', { ora_effettiva: `${OGGI}T21:00:00` })];
    const { w } = dopo({ righe: fisse('08:00', '20:00'), quando: '22:00', registro }, [{ righe: fisse('20:00', '08:00') }]);
    expect(w.ore(DOMANI)).toEqual(['08:00 1', '20:00 3']);
  });
});

describe('le date specifiche', () => {
  it('una data gia presa e spostata di poche ore e la stessa dose, e non si ripropone', () => {
    const { w, ultimo } = dopo({ righe: date([OGGI, '20:00']), quando: '20:30' }, [{ righe: date([DOMANI, '07:00']) }]);
    expect(w.ore(DOMANI)).toEqual([]);
    expect(foglio(ultimo)).toEqual(["Quella di oggi è registrata alle 20:00: domani alle 07:00 non ce n'è un'altra."]);
  });

  it('e se non e registrata lo dice lo stesso', () => {
    const { ultimo } = dopo({ righe: date([OGGI, '20:00']), quando: '20:30', nonRegistrate: ['20:00'] }, [{ righe: date([DOMANI, '07:00']) }]);
    expect(foglio(ultimo)).toEqual(["Oggi resta alle 20:00: domani alle 07:00 non ce n'è un'altra."]);
  });

  it('una data che non cambia e sempre lei: tolte quelle di oggi e aggiunto un giorno in fondo, domani resta com era', () => {
    // SENTINEL_FO_PIN_DATE_INTATTE -- decisione A delle 23:29. Ogni dodici ore: senza, scorrono tutte di un posto.
    const { w, ultimo } = dopo({ righe: date([OGGI, '08:00', '20:00'], [DOMANI, '08:00', '20:00']), quando: '21:00' }, [
      { righe: date([DOMANI, '08:00', '20:00'], [DOPODOMANI, '08:00', '20:00']) },
    ]);
    expect(w.ore(OGGI)).toEqual(['08:00 1 tolta', '20:00 2 tolta']);
    expect(w.ore(DOMANI)).toEqual(['08:00 1', '20:00 2']);
    expect(foglio(ultimo)).toEqual([]);
  });

  it('le altre si abbinano fra loro anche con una data uguale in mezzo: la dose gia presa non torna da prendere', () => {
    // SENTINEL_FO_PIN_DATA_IN_MEZZO -- la 08:00 presa diventa 12:00; la 10:00 resta da prendere.
    const { w, ultimo } = dopo({ righe: date([OGGI, '08:00', '10:00']), quando: '09:00' }, [{ righe: date([OGGI, '10:00', '12:00']) }]);
    expect(w.ore(OGGI)).toEqual(['08:00 1', '10:00 2']);
    expect(foglio(ultimo)).toEqual(["Quella di oggi è registrata alle 08:00: alle 12:00 non ce n'è un'altra."]);
  });

  it('una dose passa oltre una data che non cambia, prima o dopo, e quella non si muove', () => {
    // SENTINEL_FO_PIN_PASSA_OLTRE
    const alle = (prima, poi) => dopo({ righe: date([OGGI, ...prima]), quando: '07:00' }, [{ righe: date([OGGI, ...poi]) }]).w.ore(OGGI);
    expect(alle(['08:00', '10:00'], ['10:00', '12:00'])).toEqual(['10:00 2', '12:00 1']);
    expect(alle(['10:00', '12:00'], ['09:00', '10:00'])).toEqual(['09:00 2', '10:00 1']);
  });

  it('una dose non passa oltre se finirebbe accanto a una che un cambio prima ha lasciato alla vecchia ora', () => {
    // SENTINEL_FO_PIN_ACCANTO_A_UNA_TENUTA -- la 20:00 resta perche le 18:00 sono passate; la 19:10 andrebbe alle 20:10.
    const w = soloLaRegola({ righe: date([OGGI, '12:00', '19:10', '20:00']), ms: al(OGGI, '19:00') });
    w.cambia({ righe: date([OGGI, '12:00', '18:00', '19:10']) });
    w.cambia({ righe: date([OGGI, '12:00', '18:00', '20:10']) });
    expect(w.ore(OGGI)).toEqual(['12:00 1', '19:10 2', '20:00 3']);
  });

  it('chi voleva un altra dose rimette nell elenco quella gia presa, e basta', () => {
    // SENTINEL_FO_PIN_COME_FARE -- quello che dice la scheda (testoDataMancante). La 08:00 presa era diventata 12:00.
    const { w, ultimo } = dopo({ righe: date([OGGI, '08:00', '10:00']), quando: '09:00' }, [
      { righe: date([OGGI, '10:00', '12:00']) }, { righe: date([OGGI, '08:00', '10:00', '12:00']) },
    ]);
    expect(w.ore(OGGI)).toEqual(['08:00 1', '10:00 2', '12:00 3']);
    expect(foglio(ultimo)).toEqual([]);
  });

  it('una dose rimasta alla vecchia ora, se la sua data non cambia, non si muove al cambio dopo', () => {
    // SENTINEL_FO_PIN_INTATTA_TENUTA -- la 20:00 resta perche le 19:30 sono troppo vicine alle 17:00; poi quella presa si annulla.
    const w = soloLaRegola({ righe: date([OGGI, '08:00', '20:00']), ms: al(OGGI, '19:00'), prese: { '08:00': '17:00' } });
    w.cambia({ righe: date([OGGI, '08:00', '19:30']) });
    expect(w.ore(OGGI)).toEqual(['08:00 1', '20:00 2']);
    w.stato.log = [];
    w.cambia({ righe: date([OGGI, '08:00', '19:30'], [DOPODOMANI, '08:00']) });
    expect(w.ore(OGGI)).toEqual(['08:00 1', '20:00 2']);
  });

  it('una dose tenuta non si perde perche era l ultima data dell elenco', () => {
    // SENTINEL_FO_PIN_FINE_DELLE_DATE -- la fine delle date viene dall elenco: nessuno ha chiuso la terapia.
    const { w, ultimo } = dopo(
      { righe: date([OGGI, '11:00'], [DOMANI, '01:00']), quando: '23:20', prese: { '11:00': '23:00' } }, [{ righe: date([OGGI, '11:00', '23:50']) }]
    );
    expect(w.ore(DOMANI)).toEqual(['01:00 1']);
    expect(foglio(ultimo)).toEqual(["Quella di domani resta alle 01:00: oggi alle 23:50 non ce n'è un'altra."]);
  });

  it('una dose passata da poco e spostata a domani ha ancora PRESA: l inizio delle date viene dall elenco', () => {
    const { w } = dopo({ righe: date([OGGI, '20:00']), quando: '20:30', nonRegistrate: ['20:00'] }, [{ righe: date([DOMANI, '07:00']) }]);
    expect(w.ore(OGGI)).toEqual(['20:00 1']);
  });

  it('una data di domani gia presa, tolta quando era l ultima dell elenco e poi rimessa, e ancora quella', () => {
    // SENTINEL_FO_PIN_NASCOSTA_DATE
    const registro = [rigaDelLog(DOMANI, 1, '08:00', { ora_effettiva: `${OGGI}T21:30:00` })];
    const { w } = dopo({ righe: date([IERI, '08:00'], [DOMANI, '08:00']), quando: '22:00', registro }, [
      { righe: date([IERI, '08:00']) }, { righe: date([IERI, '08:00'], [DOMANI, '08:00']) },
    ]);
    expect(w.piano().filter((e) => e.dateStr === DOMANI).map((e) => `${e.ora_prevista} ${e.stato}`)).toEqual(['08:00 presa']);
  });

  it('a piu di dodici ore e un altra dose', () => {
    const { w } = dopo({ righe: date([OGGI, '08:00']), quando: '08:30' }, [{ righe: date([DOMANI, '08:00']) }]);
    expect(w.ore(OGGI)).toEqual(['08:00 1 tolta']);
    expect(w.ore(DOMANI)).toEqual(['08:00 1']);
  });
});

describe('gli orari ogni piu giorni', () => {
  const OGNI_TRE = { tipo_frequenza: 'intervallo', intervallo_ore: 72, data_inizio: '2027-01-10' };

  it('la dose presa oggi non si ripropone a un altra ora, e la prossima segue la cadenza', () => {
    const w = soloLaRegola({
      righe: fisse('08:00'), farmaco: OGNI_TRE, ms: al(OGGI, '09:00'), registro: [rigaDelLog(OGGI, 1, '08:00')],
    });
    const c = w.cambia({ righe: fisse('18:00') });
    expect(w.piano(6).map((e) => `${e.dateStr} ${e.ora_prevista} ${e.stato}`)).toEqual([
      `${OGGI} 08:00 presa`, '2027-01-16 18:00 prevista',
    ]);
    expect(foglio(c)).toEqual(["Quella di oggi è registrata alle 08:00: alle 18:00 non ce n'è un'altra. Da sabato 16 gennaio alle 18:00."]);
  });

  it('da ogni tre giorni a ogni giorno: la prossima e domani', () => {
    const w = soloLaRegola({
      righe: fisse('08:00'), farmaco: OGNI_TRE, ms: al(OGGI, '09:00'), registro: [rigaDelLog(OGGI, 1, '08:00')],
    });
    w.cambia({ farmaco: { tipo_frequenza: 'fisso', intervallo_ore: null } });
    expect(w.ore(OGGI)).toEqual(['08:00 1']);
    expect(w.ore(DOMANI)).toEqual(['08:00 1']);
    expect(w.piano(4).at(-1).dateStr).toBe(DOPODOMANI);
  });
});

describe('le dosi senza ora', () => {
  const SENZA_SONNO = { ...PROFILI[0], ora_sonno: null };
  const conSonno = (ora) => [riga(1, ora), { ...riga(2, '00:00'), ancora_riferimento: 'sonno', offset_minuti: 0 }];

  it('restano nel piano, coi loro numeri, e non entrano negli abbinamenti', () => {
    const w = soloLaRegola({ righe: conSonno('20:00'), profilo: SENZA_SONNO, ms: al(OGGI, '10:00'), registro: [] });
    w.cambia({ righe: conSonno('21:00') });
    expect(w.ore(IERI)).toEqual(['20:00 1', 'null 2']);
    expect(w.ore(OGGI)).toEqual(['21:00 1', 'null 2']);
  });
});
