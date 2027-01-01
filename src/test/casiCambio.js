// ============================================================
// casiCambio.js -- the 18 cases of Roberto (2026-12-31), the examples of the
// corrections a-e of the answer to F1, the last day of a therapy, and, of 2027-01-01,
// a date put back and an hour where a dose is registered already.
// SENTINEL_FO_CASI
// ============================================================
// Data only. The doses, the hours and the numbers are the table of F1, section 2;
// what a card offers is in the words of cambioNelTempo.js: 'presa', 'PRESA',
// 'aspetta' (no PRESA: it comes after another), 'da_registrare', 'bloccata'.
// `tolta` marks a dose the schedule does not hold any more: taken or not, it can
// only be registered. The past doses are taken unless the case says otherwise.
// Two suites run them: domain/cambioOrario.test.js, the rule alone, and
// state/actions.cambio.test.js, the app.

import { IERI, OGGI, DOMANI, DOPODOMANI, date, fisse, riga } from './orariDiProva.js';

const AI_PASTI = ['colazione', 'pranzo', 'cena', 'sonno'].map((ancora, i) => ({
  dose_numero: i + 1, offset_minuti: 0, ancora_riferimento: ancora, descrizione_momento: null, data_specifica: null,
}));
const DUE = fisse('08:00', '20:00');
const TRE = fisse('08:00', '14:00', '20:00');
const DATE_DUE = date([IERI, '08:00', '20:00'], [OGGI, '08:00', '20:00'], [DOMANI, '08:00', '20:00']);

/** [name, the phone before, the changes, what each day shows] */
export const CASI = [
  ['1. la 08:00 non registrata passa alle 14:00',
    { righe: fisse('08:00'), quando: '09:30', nonRegistrate: ['08:00'] },
    [{ righe: fisse('14:00') }],
    { ieri: ['08:00 1 presa'], oggi: ['08:00 1 da_registrare'], domani: ['14:00 1 PRESA'] }],
  ['2. la 20:00 passa alle 18:00, che sono passate',
    { righe: DUE, quando: '19:00' },
    [{ righe: fisse('08:00', '18:00') }],
    {
      ieri: ['08:00 1 presa', '20:00 2 presa'], oggi: ['08:00 1 presa', '20:00 2 PRESA'],
      domani: ['08:00 1 aspetta', '18:00 2 aspetta'],
    }],
  ['3. si toglie la 08:00, presa',
    { righe: DUE, quando: '10:00' },
    [{ righe: fisse('20:00') }],
    {
      ieri: ['08:00 1 presa tolta', '20:00 2 presa'], oggi: ['08:00 1 presa tolta', '20:00 2 PRESA'],
      domani: ['20:00 1 aspetta'],
    }],
  ['3, con le date specifiche',
    { righe: DATE_DUE, quando: '10:00' },
    [{ righe: date([IERI, '20:00'], [OGGI, '20:00'], [DOMANI, '20:00']) }],
    {
      ieri: ['08:00 1 presa tolta', '20:00 2 presa'], oggi: ['08:00 1 presa tolta', '20:00 2 PRESA'],
      domani: ['20:00 1 aspetta'],
    }],
  ['4. si aggiunge la 06:00, che sono passate',
    { righe: DUE, quando: '10:00' },
    [{ righe: [...DUE, riga(3, '06:00')] }],
    {
      ieri: ['08:00 1 presa', '20:00 2 presa'], oggi: ['08:00 1 presa', '20:00 2 PRESA'],
      domani: ['06:00 3 aspetta', '08:00 1 aspetta', '20:00 2 aspetta'],
    }],
  ['4, con le date specifiche',
    { righe: DATE_DUE, quando: '10:00' },
    [{ righe: date([IERI, '08:00', '20:00'], [OGGI, '06:00', '08:00', '20:00'], [DOMANI, '06:00', '08:00', '20:00']) }],
    {
      ieri: ['08:00 1 presa', '20:00 2 presa'], oggi: ['08:00 1 presa', '20:00 2 PRESA'],
      domani: ['06:00 1 aspetta', '08:00 2 aspetta', '20:00 3 aspetta'],
    }],
  ['5. si aggiunge la 14:00, che deve venire',
    { righe: DUE, quando: '10:00' },
    [{ righe: [...DUE, riga(3, '14:00')] }],
    {
      ieri: ['08:00 1 presa', '20:00 2 presa'], oggi: ['08:00 1 presa', '14:00 3 PRESA', '20:00 2 aspetta'],
      domani: ['08:00 1 aspetta', '14:00 3 aspetta', '20:00 2 aspetta'],
    }],
  ['6. da tre dosi a due, senza la 14:00',
    { righe: TRE, quando: '15:00' },
    [{ righe: DUE }],
    {
      ieri: ['08:00 1 presa', '14:00 2 presa tolta', '20:00 3 presa'],
      oggi: ['08:00 1 presa', '14:00 2 presa tolta', '20:00 3 PRESA'], domani: ['08:00 1 aspetta', '20:00 2 aspetta'],
    }],
  ['7. la 23:30 passa alle 00:30: stanotte e una sola',
    { righe: fisse('23:30'), quando: '18:00' },
    [{ righe: fisse('00:30') }],
    { ieri: ['23:30 1 presa'], oggi: [], domani: ['00:30 1 PRESA'] }],
  ['8. la stessa, gia presa alle 22:00',
    { righe: fisse('23:30'), quando: '22:15', prese: { '23:30': '22:00' } },
    [{ righe: fisse('00:30') }],
    { ieri: ['23:30 1 presa'], oggi: ['23:30 1 presa'], domani: [] }],
  ['9. la 00:30, presa, passa alle 23:30: e un altra dose dello stesso giorno',
    { righe: fisse('00:30'), quando: '18:00' },
    [{ righe: fisse('23:30') }],
    { ieri: ['00:30 1 presa'], oggi: ['00:30 1 presa', '23:30 2 PRESA'], domani: ['23:30 1 aspetta'] }],
  ['10. 14:00 e 20:30 passano a 08:00 e 14:30',
    { righe: fisse('14:00', '20:30'), quando: '08:15' },
    [{ righe: fisse('08:00', '14:30') }],
    {
      ieri: ['14:00 1 presa', '20:30 2 presa'], oggi: ['14:00 1 PRESA', '20:30 2 aspetta'],
      domani: ['08:00 1 aspetta', '14:30 2 aspetta'],
    }],
  ['11. tre dosi due ore piu avanti: la 14:00 non si ripropone, l ultima va alle 22:00',
    { righe: TRE, quando: '15:00' },
    [{ righe: fisse('10:00', '16:00', '22:00') }],
    {
      ieri: ['08:00 1 presa', '14:00 2 presa', '20:00 3 presa'], oggi: ['08:00 1 presa', '14:00 2 presa', '22:00 3 PRESA'],
      domani: ['10:00 1 aspetta', '16:00 2 aspetta', '22:00 3 aspetta'],
    }],
  ['12. la 20:00 gia presa alle 18:30, poi 08:00, 14:00 e 21:00',
    { righe: DUE, quando: '19:00', prese: { '20:00': '18:30' } },
    [{ righe: fisse('08:00', '14:00', '21:00') }],
    {
      ieri: ['08:00 1 presa', '20:00 2 presa'], oggi: ['08:00 1 presa', '20:00 2 presa'],
      domani: ['08:00 1 PRESA', '14:00 2 aspetta', '21:00 3 aspetta'],
    }],
  ['13. la 08:00, presa, passa alle 20:00',
    { righe: fisse('08:00'), quando: '10:00' },
    [{ righe: fisse('20:00') }],
    { ieri: ['08:00 1 presa'], oggi: ['08:00 1 presa'], domani: ['20:00 1 PRESA'] }],
  ['13, al contrario: la 20:00 passa alle 08:00',
    { righe: fisse('20:00'), quando: '10:00' },
    [{ righe: fisse('08:00') }],
    { ieri: ['20:00 1 presa'], oggi: ['20:00 1 PRESA'], domani: ['08:00 1 aspetta'] }],
  ['14. si toglie la 08:00 non registrata: perde subito PRESA',
    { righe: DUE, quando: '08:30', nonRegistrate: ['08:00'] },
    [{ righe: fisse('20:00') }],
    {
      ieri: ['08:00 1 presa tolta', '20:00 2 presa'], oggi: ['08:00 1 da_registrare tolta', '20:00 2 aspetta'],
      domani: ['20:00 1 aspetta'],
    }],
  ['15. due cambi, 14:00 e poi 16:00',
    { righe: fisse('08:00'), quando: '09:30', nonRegistrate: ['08:00'] },
    [{ righe: fisse('14:00') }, { alle: '10:00', righe: fisse('16:00') }],
    { ieri: ['08:00 1 presa'], oggi: ['08:00 1 da_registrare'], domani: ['16:00 1 PRESA'] }],
  ['16. quattro dosi legate al profilo, e il profilo cambia',
    { righe: AI_PASTI, quando: '10:00' },
    [{ profilo: 2 }],
    {
      ieri: ['07:30 1 presa', '13:00 2 presa', '20:30 3 presa', '23:30 4 presa'],
      oggi: ['07:30 1 presa', '14:30 2 PRESA', '22:00 3 aspetta'],
      domani: ['02:00 4 aspetta', '10:30 1 aspetta', '14:30 2 aspetta', '22:00 3 aspetta'],
    }],
  ['16, il ritorno al profilo di prima',
    { righe: AI_PASTI, profilo: 2, quando: '10:00' },
    [{ profilo: 1 }],
    {
      ieri: ['02:00 4 presa', '10:30 1 presa', '14:30 2 presa', '22:00 3 presa'],
      oggi: ['02:00 4 presa', '10:30 1 PRESA', '14:30 2 aspetta', '20:30 3 aspetta', '23:30 5 aspetta'],
      domani: ['07:30 1 aspetta', '13:00 2 aspetta', '20:30 3 aspetta', '23:30 4 aspetta'],
    }],
  ['17. la 08:00 con la presa da verificare passa alle 14:00',
    {
      righe: fisse('08:00'), quando: '09:30', nonRegistrate: ['08:00'],
      esiti: {
        [`${OGGI}-1-1`]: {
          chiave: `${OGGI}-1-1`, farmaco_id: 1, data: OGGI, dose_numero: 1, esito: 'da_verificare', causa: 'mini', op: 'presa',
          presa: true, ora_tocco: `${OGGI}T08:02:00`, inviata_ms: 1, bersaglio: { stato: 'presa' }, ora_prevista: '08:00',
          ora_ricalcolata: null, gap_minuti: 0, recupero_minuti: 0,
        },
      },
    },
    [{ righe: fisse('14:00') }],
    { ieri: ['08:00 1 presa'], oggi: ['08:00 1 bloccata'], domani: ['14:00 1 PRESA'] }],
  ['18. un farmaco che comincia dopodomani, con l inizio portato a ieri',
    { righe: DUE, quando: '10:30', farmaco: { data_inizio: DOPODOMANI } },
    [{ farmaco: { data_inizio: IERI } }],
    { ieri: [], oggi: ['20:00 2 PRESA'], domani: ['08:00 1 aspetta', '20:00 2 aspetta'] }],

  // The examples of the corrections of the answer to F1.
  ['correzione a: piu tardi ci va sempre, anche vicino a una pillola presa tardi',
    { righe: DUE, quando: '17:10', prese: { '08:00': '17:00' } },
    [{ righe: fisse('08:00', '21:00') }],
    {
      ieri: ['08:00 1 presa', '20:00 2 presa'], oggi: ['08:00 1 presa', '21:00 2 PRESA'],
      domani: ['08:00 1 aspetta', '21:00 2 aspetta'],
    }],
  ['correzione b: due dosi non si scavalcano',
    { righe: fisse('07:00', '10:00'), quando: '02:10' },
    [{ righe: fisse('00:00', '06:00') }],
    {
      ieri: ['07:00 1 presa', '10:00 2 presa'], oggi: ['07:00 1 PRESA', '10:00 2 aspetta'],
      domani: ['00:00 1 aspetta', '06:00 2 aspetta'],
    }],
  ['correzione c: anche domani un numero e di una dose sola',
    { righe: fisse('02:00', '13:00'), quando: '15:15' },
    [{ righe: fisse('21:00') }],
    {
      ieri: ['02:00 1 presa', '13:00 2 presa tolta'], oggi: ['02:00 1 presa', '13:00 2 presa tolta'],
      domani: ['02:00 2 PRESA', '21:00 1 aspetta'],
    }],
  ['correzione d: gli orari continuano oltre la fine, e resta una dose sola',
    { righe: fisse('00:00', '09:30', '20:00'), quando: '03:05', farmaco: { data_fine: OGGI } },
    [{ righe: fisse('00:00', '20:00'), farmaco: { data_fine: OGGI } }],
    {
      ieri: ['00:00 1 presa', '09:30 2 presa tolta', '20:00 3 presa'], oggi: ['00:00 1 presa', '20:00 3 PRESA'], domani: [],
    }],
  ['correzione e: chi resta per la fine ferma anche la dose prima',
    { righe: fisse('10:30', '15:30', '21:30'), quando: '07:40', farmaco: { data_fine: OGGI } },
    [{ righe: fisse('10:30', '01:00', '21:30'), farmaco: { data_fine: OGGI } }],
    {
      ieri: ['10:30 1 presa', '15:30 2 presa', '21:30 3 presa'],
      oggi: ['10:30 1 PRESA', '15:30 2 aspetta', '21:30 3 aspetta'], domani: [],
    }],
  ['scelta 2: l ultimo giorno della terapia la 23:30 resta, perche le 00:30 sono dopo la fine',
    { righe: fisse('23:30'), quando: '18:00', farmaco: { data_fine: OGGI } },
    [{ righe: fisse('00:30'), farmaco: { data_fine: OGGI } }],
    { ieri: ['23:30 1 presa'], oggi: ['23:30 1 PRESA'], domani: [] }],

  // The two examples of 2027-01-01: a date an earlier change had moved, put back in the
  // list beside the new one.
  ['data rimessa, esempio A: la 08:00 di domani era rimasta, perche le 01:00 sono troppo vicine',
    { righe: date([OGGI, '20:00'], [DOMANI, '08:00', '20:00']), quando: '23:40', prese: { '20:00': '23:30' } },
    [
      { righe: date([OGGI, '20:00'], [DOMANI, '01:00', '20:00']) },
      { righe: date([OGGI, '20:00'], [DOMANI, '01:00', '08:00', '20:00']) },
    ],
    { ieri: [], oggi: ['20:00 1 presa'], domani: ['01:00 1 PRESA', '08:00 2 aspetta', '20:00 3 aspetta'] }],
  ['data rimessa, esempio B: la 14:00 di oggi, presa alle 11:00, era diventata 18:00',
    { righe: date([OGGI, '08:00', '14:00'], [DOMANI, '08:00', '14:00']), quando: '11:05', prese: { '14:00': '11:00' } },
    [
      { righe: date([OGGI, '08:00', '18:00'], [DOMANI, '08:00', '14:00']) },
      { righe: date([OGGI, '08:00', '14:00', '18:00'], [DOMANI, '08:00', '14:00']) },
    ],
    {
      ieri: [], oggi: ['08:00 1 presa', '14:00 2 presa', '18:00 3 PRESA'], domani: ['08:00 1 aspetta', '14:00 2 aspetta'],
    }],
  ['data rimessa, di ieri: la 23:00 di ieri, presa, era diventata la 10:30 di oggi',
    { righe: date([IERI, '23:00']), quando: '10:00' },
    [{ righe: date([OGGI, '10:30']) }, { righe: date([IERI, '23:00'], [OGGI, '11:00']) }],
    { ieri: ['23:00 1 presa'], oggi: ['11:00 1 PRESA'], domani: [] }],

  // The answer to the stop of the same day: where a dose of that day is registered nobody
  // else goes, whatever the schedule.
  ['ora occupata, esempio 1: la 20:00 andrebbe alle 14:00, dove oggi c e la 14:00 presa alle 10:00',
    { righe: fisse('14:00', '20:00'), quando: '10:05', prese: { '14:00': '10:00' } },
    [{ righe: fisse('10:00', '14:00') }],
    {
      ieri: ['14:00 1 presa', '20:00 2 presa'], oggi: ['14:00 1 presa', '20:00 2 PRESA'],
      domani: ['10:00 1 aspetta', '14:00 2 aspetta'],
    }],
  ['ora occupata, esempio 2: la 14:00, presa alle 11:00, era diventata 18:00, e si aggiunge di nuovo la 14:00',
    { righe: fisse('08:00', '14:00'), quando: '11:05', prese: { '14:00': '11:00' } },
    [{ righe: fisse('08:00', '18:00') }, { righe: fisse('08:00', '18:00', '14:00') }],
    {
      ieri: ['08:00 1 presa', '14:00 2 presa'], oggi: ['08:00 1 presa', '14:00 2 presa'],
      domani: ['08:00 1 PRESA', '14:00 3 aspetta', '18:00 2 aspetta'],
    }],
];
