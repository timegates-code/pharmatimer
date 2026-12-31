// CS-5.3-bis -- suite of the shared copy module (s.6.272).
//
// The suite is written to DISCRIMINATE, not to be green: every phrase constant
// is pinned against the clinical clauses that produced it, so a future edit
// that quietly breaks one of them turns this file red instead of shipping.
//
// SENTINEL_S6272_TESTI_SUITE

import { describe, it, expect } from 'vitest';
import {
  testoAvvisoConflitto,
  AVVISO_CONFLITTO_TITOLO,
  AVVISO_CONFLITTO_SPIEGAZIONE,
  AVVISO_CONFLITTO_CHIUSURA,
  AVVISO_CONFLITTO_AZIONE,
  testoIndicatoreCoda,
  STATI_CODA,
  INDICATORE_RIMASTE_RIGA,
  testoEsitoRegistrazione,
  testoRimasta,
  testoEsitoRimasta,
  testoConfermaEliminaPresa,
  RIMASTE_NON_SI_INVIA,
  RIMASTE_CAMBIATA,
  testoNonSiInvia,
  DA_REGISTRARE_ETICHETTA,
  DA_REGISTRARE_RIGA,
  DA_REGISTRARE_AZIONE,
  DA_REGISTRARE_TITOLO,
  testoGiornoOrologio,
  testoSceltaOrologio,
  COPIA_TITOLO,
  testoFasciaCopia,
  testoEtichettaCopia,
  FUORI_PIANO_TITOLO,
  testoFattiFuoriPiano,
  testoAnnullamentoRifiutato,
  PRESA_ETICHETTA,
  PRESA_APRI,
  FOGLIO_CONFERMO,
  FOGLIO_TOGLI,
  FOGLIO_CHIUDI,
  testoDoveTorna,
  testoDoseDelFoglio,
  testoGiornoPresa,
  testoVieneDopo,
  testoToccoRipetuto,
  testoSalvaNonRiuscito,
  testoEliminaNonRiuscito,
  testoSalvataggioIncerto,
} from './testi.js';
import {
  testoAvvisoIntervalloMinimo,
  testoAvvisoIntervalloMinimoDegradato,
  AVVISO_INTERVALLO_TITOLO,
  AVVISO_INTERVALLO_CHIUSURA,
  AVVISO_INTERVALLO_SPIEGAZIONE_ASSENTE,
} from './testi.js';

const FATTI = Object.freeze({
  farmacoNome: 'Cardioaspirina',
  doseNumero: 2,
  dataLabel: 'venerdì 24 luglio',
  oraLabel: '13:05',
});

describe('testi -- avviso presa in conflitto (Q-PONTE-7=A, Q-LETTO-8=A)', () => {
  it('T1 compone le quattro righe piu il bottone, coi fatti interpolati', () => {
    const t = testoAvvisoConflitto(FATTI);
    expect(t).not.toBeNull();
    expect(t.titolo).toBe(AVVISO_CONFLITTO_TITOLO);
    expect(t.spiegazione).toBe(AVVISO_CONFLITTO_SPIEGAZIONE);
    expect(t.chiusura).toBe(AVVISO_CONFLITTO_CHIUSURA);
    expect(t.azione).toBe(AVVISO_CONFLITTO_AZIONE);
    expect(t.fatti).toBe(
      'Cardioaspirina, dose 2 del venerdì 24 luglio. Avevi registrato alle 13:05.',
    );
  });

  it('T2 il bottone e esattamente "Ho letto": nessuna azione dentro la scheda', () => {
    expect(AVVISO_CONFLITTO_AZIONE).toBe('Ho letto');
  });

  it('T3 M3 -- afferma il GESTO della persona, mai lo esito della dose', () => {
    const t = testoAvvisoConflitto(FATTI);
    // La forma che tiene M3 in piedi: "Avevi registrato" e un fatto della
    // persona. "Hai preso" o "non presa" sarebbero asserzioni sullo esito.
    expect(t.fatti).toContain('Avevi registrato alle');
    const tutto = [t.titolo, t.fatti, t.spiegazione, t.chiusura].join(' ');
    expect(tutto).not.toMatch(/non\s+(hai\s+)?pres[ao]/i);
    expect(tutto).not.toMatch(/dose\s+non\s+/i);
    // Cio che non e passato e la REGISTRAZIONE, e il testo lo dice.
    expect(tutto).toMatch(/registrazione/i);
  });

  it('T4 lessico 14.5 p.1 -- niente gergo tecnico in nessuna riga', () => {
    const t = testoAvvisoConflitto(FATTI);
    const tutto = [t.titolo, t.fatti, t.spiegazione, t.chiusura, t.azione].join(' ');
    for (const gergo of ['sync', 'queue', 'retry', 'coda', 'server', 'conflitt', 'errore', '409']) {
      expect(tutto.toLowerCase()).not.toContain(gergo);
    }
  });

  it('T5 14.5 p.7 -- dichiara che alla persona non tocca niente', () => {
    const t = testoAvvisoConflitto(FATTI);
    expect(t.chiusura.toLowerCase()).toContain('non devi fare niente');
  });

  it.each([
    ['farmacoNome assente', { farmacoNome: undefined }],
    ['farmacoNome vuoto', { farmacoNome: '   ' }],
    ['dataLabel assente', { dataLabel: undefined }],
    ['dataLabel vuota', { dataLabel: '' }],
    ['oraLabel assente', { oraLabel: undefined }],
    ['oraLabel vuota', { oraLabel: '  ' }],
    ['doseNumero assente', { doseNumero: undefined }],
    ['doseNumero non intero', { doseNumero: 1.5 }],
    ['doseNumero zero', { doseNumero: 0 }],
    ['doseNumero stringa', { doseNumero: '2' }],
  ])('T6 ritorna null quando %s: mai una frase col buco', (_nome, patch) => {
    expect(testoAvvisoConflitto({ ...FATTI, ...patch })).toBeNull();
  });

  it('T7 argomento assente o non oggetto: null, non eccezione', () => {
    expect(testoAvvisoConflitto()).toBeNull();
    expect(testoAvvisoConflitto(null)).toBeNull();
    expect(testoAvvisoConflitto(undefined)).toBeNull();
  });

  it('T8 CONTROLLO POSITIVO -- coi fatti completi NON ritorna null', () => {
    // Senza questo, T6 sarebbe verde anche se la funzione ritornasse sempre
    // null: intercetterebbe senza isolare.
    expect(testoAvvisoConflitto(FATTI)).not.toBeNull();
  });
});

// ============================================================
// S2a -- lo indicatore, gli esiti della registrazione e le rimaste.
// SENTINEL_S2A_TESTI_SUITE
// ------------------------------------------------------------
// Testi della decisione 8 del 20/12 (tabella 2.6 di F1, punto 4.2 A della
// fermata). Le clausole: nessuna frase dice che le registrazioni partono da
// sole; "Non registrata" parla della registrazione, mai della dose; niente
// gergo.
// ============================================================

const ESITO_BASE = Object.freeze({
  chiave: '2026-12-20-3-1',
  farmaco_id: 3,
  data: '2026-12-20',
  dose_numero: 1,
  op: 'presa',
  presa: true,
});

const CASI_ESITO = [
  { esito: 'in_corso', causa: null },
  { esito: 'non_registrata', causa: 'offline' },
  { esito: 'non_registrata', causa: 'mini' },
  { esito: 'non_registrata', causa: 'non_partita' },
  { esito: 'rifiutata', causa: 'chiusa', stato_mini: 'presa', ora_mini: '2026-12-20T07:50:00' },
  { esito: 'rifiutata', causa: 'chiusa', stato_mini: 'saltata' },
  { esito: 'rifiutata', causa: 'assente' },
  { esito: 'rifiutata', causa: 'accesso' },
  { esito: 'rifiutata', causa: 'altro' },
  { esito: 'da_verificare', causa: 'mini', ultima_risposta_ms: new Date(2026, 11, 20, 8, 1).getTime() },
  { esito: 'da_verificare', causa: 'mini', ultima_risposta_ms: null, tailscale: true },
  { esito: 'da_verificare', causa: 'aperta' },
  { esito: 'da_verificare', causa: 'rete' },
];

function tutteLeFrasiEsito() {
  return CASI_ESITO.map((c) => {
    const t = testoEsitoRegistrazione({ ...ESITO_BASE, ...c });
    return [t.etichetta, t.riga ?? ''].join(' ');
  });
}

describe('testi -- indicatore S2a', () => {
  it('I1 rimaste: etichetta col referente e la riga che dice che NON partono da sole', () => {
    const t = testoIndicatoreCoda({ rimaste: 4 });
    expect(t.stato).toBe(STATI_CODA.RIMASTE);
    expect(t.etichetta).toBe('Rimaste sul telefono: 4 registrazioni');
    expect(t.righe).toEqual([INDICATORE_RIMASTE_RIGA]);
    expect(testoIndicatoreCoda({ rimaste: 1 }).etichetta).toBe('Rimaste sul telefono: 1 registrazione');
  });

  it('I2 Mini che non risponde: la ora della ultima risposta, o la frase senza ora', () => {
    const ms = new Date(2026, 11, 20, 18, 7).getTime();
    expect(testoIndicatoreCoda({ rimaste: 0, senzaCollegamento: true, ultimaRispostaMs: ms })).toEqual({
      stato: STATI_CODA.MINI,
      etichetta: 'Il Mini non risponde, ultima risposta alle 18:07.',
      righe: [],
    });
    expect(testoIndicatoreCoda({ senzaCollegamento: true }).etichetta).toBe('Il Mini non risponde.');
  });

  it('I3 null e mai una frase col buco: niente da dire, o latch non ancora misurato', () => {
    expect(testoIndicatoreCoda({ rimaste: 0, senzaCollegamento: false })).toBeNull();
    expect(testoIndicatoreCoda({ rimaste: null, senzaCollegamento: null })).toBeNull();
    expect(testoIndicatoreCoda({ senzaCollegamento: 'true' })).toBeNull();
    expect(testoIndicatoreCoda()).toBeNull();
    expect(testoIndicatoreCoda(null)).toBeNull();
  });

  it('I4 nessuna frase dello indicatore dice che si inviano da sole', () => {
    // SENTINEL_S2A_PIN_NESSUN_INVIO_DA_SOLO_TESTI
    const t = testoIndicatoreCoda({ rimaste: 2, senzaCollegamento: true });
    const frasi = [t.etichetta, ...t.righe].join(' ');
    expect(frasi).not.toMatch(/inviano da sole|al sicuro sul telefono|Da inviare|Tutto inviato/);
    expect(frasi).toContain('Non partono da sole');
  });
});

describe('testi -- esiti della registrazione (tabella 2.6)', () => {
  it('E1 le righe approvate, una per esito', () => {
    const t = (c) => testoEsitoRegistrazione({ ...ESITO_BASE, ...c });
    expect(t({ esito: 'in_corso' })).toEqual({ etichetta: 'Registrazione in corso\u2026', riga: null });
    expect(t({ esito: 'non_registrata', causa: 'offline' }).riga).toBe(
      "Il telefono \u00e8 senza rete e la registrazione non \u00e8 partita. Quando torna la rete, registrala con l'ora in cui l'hai presa.",
    );
    expect(t({ esito: 'non_registrata', causa: 'mini' }).riga).toBe(
      "Per il Mini questa dose non risulta registrata. Registrala con l'ora in cui l'hai presa.",
    );
    expect(t({ esito: 'non_registrata', causa: 'non_partita' }).riga).toBe(
      'La registrazione non \u00e8 partita perch\u00e9 il Mini non rispondeva.',
    );
    expect(t({ esito: 'rifiutata', causa: 'chiusa', stato_mini: 'presa', ora_mini: '2026-12-20T07:50:00' }).riga).toBe(
      'Per il Mini questa dose risulta gi\u00e0 presa alle 07:50.',
    );
    expect(t({ esito: 'rifiutata', causa: 'chiusa', stato_mini: 'sospesa' }).riga).toBe(
      'Per il Mini questa dose risulta gi\u00e0 segnata come sospesa.',
    );
    expect(t({ esito: 'rifiutata', causa: 'assente' }).riga).toBe('Il Mini non trova questo farmaco o questa dose.');
    expect(t({ esito: 'rifiutata', causa: 'accesso' }).riga).toBe(
      'Il Mini non riconosce pi\u00f9 questo telefono: serve un nuovo accesso.',
    );
    expect(t({ esito: 'rifiutata', causa: 'altro' }).riga).toBe('Il Mini non ha accettato questa registrazione.');
    expect(t({ esito: 'da_verificare', causa: 'aperta' }).riga).toBe(
      'Il Mini non ha ancora risposto a questa registrazione. Non so se \u00e8 arrivata: lo controllo da solo appena risponde. Non serve registrarla di nuovo.',
    );
    expect(t({ esito: 'da_verificare', causa: 'rete' }).riga).toBe(
      'Il telefono sembra senza rete. Non so se la registrazione \u00e8 arrivata al Mini: lo controllo da solo appena torna la rete. Non serve registrarla di nuovo.',
    );
  });

  it('E2 da verificare per il Mini: ora e giorno della ultima risposta, e Tailscale solo se serve', () => {
    const ms = new Date(2026, 11, 20, 8, 1).getTime();
    const conOra = testoEsitoRegistrazione({ ...ESITO_BASE, esito: 'da_verificare', causa: 'mini', ultima_risposta_ms: ms });
    expect(conOra.etichetta).toBe('Da verificare');
    expect(conOra.riga).toBe(
      'Il Mini non risponde (ultima risposta alle 08:01 del 20/12). Non so se la registrazione \u00e8 arrivata: lo controllo da solo appena risponde. Non serve registrarla di nuovo.',
    );
    const ts = testoEsitoRegistrazione({ ...ESITO_BASE, esito: 'da_verificare', causa: 'mini', tailscale: true });
    expect(ts.riga).toMatch(/^Il Mini non risponde\. /);
    expect(ts.riga).toMatch(/Se usi Tailscale, controlla che sia acceso e autorizzato su questo telefono\.$/);
  });

  it('E3 M3: nessuna frase afferma che la dose non e stata presa', () => {
    // SENTINEL_S2A_PIN_M3_TESTI
    for (const frase of tutteLeFrasiEsito()) {
      expect(frase).not.toMatch(/non\s+(hai\s+)?pres[ao]/i);
      expect(frase).not.toMatch(/dose\s+non\s+(e|\u00e8)\s+stata/i);
    }
  });

  it('E4 un esito incerto non dice MAI "Non registrata"', () => {
    for (const causa of ['mini', 'aperta', 'rete']) {
      const t = testoEsitoRegistrazione({ ...ESITO_BASE, esito: 'da_verificare', causa });
      expect(t.etichetta).toBe('Da verificare');
      expect(t.riga).not.toMatch(/non risulta registrata/);
    }
  });

  it('E5 lessico: niente gergo in nessuna frase degli esiti', () => {
    const frasi = tutteLeFrasiEsito();
    expect(frasi).toHaveLength(13);
    for (const frase of frasi) {
      for (const gergo of ['sync', 'queue', 'retry', 'coda', 'server', 'conflitt', 'errore', '409', 'timeout']) {
        expect(frase.toLowerCase()).not.toContain(gergo);
      }
    }
  });

  it('E6 null per un record che non e un esito', () => {
    expect(testoEsitoRegistrazione(null)).toBeNull();
    expect(testoEsitoRegistrazione({ esito: 'registrata' })).toBeNull();
  });
});

describe('testi -- le rimaste sul telefono', () => {
  it('R1 la riga dei fatti, e null su un fatto mancante', () => {
    const f = { farmacoNome: 'Cardioaspirina', doseNumero: 2, dataLabel: '19/12', op: 'presa', oraLabel: '08:02' };
    expect(testoRimasta(f)).toBe('Cardioaspirina, dose 2 del 19/12: presa alle 08:02');
    expect(testoRimasta({ ...f, op: 'annullaUltima' })).toBe('Cardioaspirina, dose 2 del 19/12: annullamento alle 08:02');
    expect(testoRimasta({ ...f, farmacoNome: ' ' })).toBeNull();
    expect(testoRimasta({ ...f, op: 'boh' })).toBeNull();
  });

  it('R2 gli esiti di "Invia adesso" coi testi approvati', () => {
    expect(testoEsitoRimasta({ esito: 'non_inviata', motivo: 'cambiata' })).toBe(RIMASTE_CAMBIATA);
    expect(
      testoEsitoRimasta({ esito: 'non_inviata', motivo: 'chiusa', stato_mini: 'presa', ora_mini: '2026-12-19T07:40:00' }),
    ).toBe('Non inviata: per il Mini questa dose risulta gi\u00e0 presa alle 07:40.');
    expect(testoEsitoRimasta({ esito: 'non_inviabile' })).toBe(RIMASTE_NON_SI_INVIA);
    expect(testoEsitoRimasta({ esito: 'non_risponde', ultimaRispostaMs: null })).toBe('Il Mini non risponde.');
    expect(testoEsitoRimasta({ esito: 'inviata' })).toBeNull();
  });

  it('R3 la conferma di Elimina per una presa dice la conseguenza', () => {
    expect(testoConfermaEliminaPresa({ oraLabel: '08:02', dataLabel: '19/12' })).toBe(
      'La presa delle 08:02 del 19/12 non sar\u00e0 registrata sul Mini.',
    );
    expect(testoConfermaEliminaPresa({ oraLabel: '', dataLabel: '19/12' })).toBeNull();
  });

  it('S2b, rilievo 5: la riga di una rimasta che non si invia dice il suo gesto', () => {
    // SENTINEL_S2B_PIN_RILIEVO_5
    expect(testoNonSiInvia('annullaUltima')).toBe(RIMASTE_NON_SI_INVIA);
    expect(testoNonSiInvia('annullaAssunzione')).toBe(RIMASTE_NON_SI_INVIA);
    expect(testoNonSiInvia('ripristina')).toBe(
      'Non si invia: un ripristino rimasto potrebbe togliere una registrazione pi\u00f9 recente. Se serve, rifallo dalla card.',
    );
    expect(testoNonSiInvia('recupero')).toBe(
      'Non si invia: un recupero rimasto potrebbe spostare una dose cambiata dopo. Se serve, rifallo dalla card.',
    );
  });

  it('S2b, rilievo 5: gli esiti rimasta ed errore di Invia adesso hanno il loro testo', () => {
    expect(testoEsitoRimasta({ esito: 'rimasta' })).toBe(
      "Registrata sul Mini. Resta qui perch\u00e9 l'avviso sulle due dosi vicine non si \u00e8 potuto salvare: puoi eliminarla.",
    );
    expect(testoEsitoRimasta({ esito: 'errore' })).toBe(
      'Non \u00e8 partita: il telefono non \u00e8 riuscito a prepararla. Puoi riprovare.',
    );
  });
});

// ============================================================
// S2b -- i testi della condizione 5, dell'orologio, della copia, degli esiti
// fuori dal piano e dell'annullamento rifiutato (F1 e risposte del 26/12).
// SENTINEL_S2B_TESTI_SUITE
// ============================================================
describe('S2b -- testi', () => {
  it('la dose da registrare: etichetta, riga, tasto e sezione', () => {
    expect(DA_REGISTRARE_ETICHETTA).toBe('Nessuna registrazione');
    expect(DA_REGISTRARE_RIGA).toBe("Se l'hai presa, registra il giorno e l'ora. Se no, scegli saltata o sospesa.");
    expect(DA_REGISTRARE_AZIONE).toBe('Registra');
    expect(DA_REGISTRARE_TITOLO).toBe('Da registrare');
  });

  it("l'orologio: i giorni e la riga della scelta", () => {
    expect(testoGiornoOrologio('ieri', '2026-12-25')).toBe('Ieri 25/12');
    expect(testoGiornoOrologio('oggi', '2026-12-26')).toBe('Oggi 26/12');
    expect(testoGiornoOrologio('altro', '2026-12-23')).toBe('23/12');
    expect(testoSceltaOrologio('ieri', '2026-12-25', '23:45')).toBe('Presa ieri 25/12 alle 23:45.');
    expect(testoSceltaOrologio('oggi', '2026-12-26', '08:10')).toBe('Presa oggi 26/12 alle 08:10.');
    expect(testoSceltaOrologio('altro', '2026-12-23', '08:10')).toBe('Presa il 23/12 alle 08:10.');
  });

  it('la copia: la fascia e l etichetta, con e senza eta', () => {
    const eta = new Date('2026-12-26T07:15:00').getTime();
    expect(COPIA_TITOLO).toBe('Il Mini non risponde');
    expect(testoFasciaCopia(eta)).toBe(
      'Vedi la copia del telefono delle 07:15 del 26/12. Le registrazioni partono solo quando il Mini risponde.',
    );
    expect(testoFasciaCopia(null)).toBe('Vedi la copia del telefono. Le registrazioni partono solo quando il Mini risponde.');
    expect(testoEtichettaCopia(eta)).toBe('Copia delle 07:15');
    expect(testoEtichettaCopia(null)).toBe('Copia del telefono');
  });

  it('gli esiti fuori dal piano: titolo e fatti, null su un fatto mancante', () => {
    expect(FUORI_PIANO_TITOLO).toBe('Registrazioni da chiarire');
    expect(testoFattiFuoriPiano({ farmacoNome: 'Cardioaspirina', doseNumero: 1, data: '2026-12-23' })).toBe(
      'Cardioaspirina, dose 1 del 23/12',
    );
    expect(testoFattiFuoriPiano({ farmacoNome: '', doseNumero: 1, data: '2026-12-23' })).toBeNull();
  });

  it("l'annullamento rifiutato: perche e da quando, con la data se e un altro giorno", () => {
    const adessoMs = new Date('2026-12-26T15:30:00').getTime();
    expect(testoAnnullamentoRifiutato({
      motivo: 'tornerebbe_da_prendere', dalleMs: new Date('2026-12-26T17:00:00').getTime(), adessoMs,
    })).toEqual({
      titolo: 'Impossibile annullare',
      riga: 'La dose successiva tornerebbe da prendere.',
      dalle: 'Puoi annullare dalle 17:00.',
    });
    expect(testoAnnullamentoRifiutato({
      motivo: 'non_piu_da_prendere', dalleMs: new Date('2026-12-27T00:30:00').getTime(), adessoMs,
    })).toEqual({
      titolo: 'Impossibile annullare',
      riga: 'La dose successiva non sarebbe pi\u00f9 da prendere.',
      dalle: 'Puoi annullare dalle 00:30 del 27/12.',
    });
    expect(testoAnnullamentoRifiutato({ motivo: 'boh', dalleMs: 1, adessoMs })).toBeNull();
  });
});

// ============================================================
// Registrare e annullare una dose: i testi di F1 del 30/12, sezione 3, con la
// modifica f e il punto b.
// SENTINEL_RA_TESTI_SUITE
// ============================================================
describe('registrare e annullare -- testi', () => {
  it('la spunta e il foglio: i due tasti, dove va la dose, la dose col suo giorno', () => {
    expect([PRESA_ETICHETTA, PRESA_APRI, FOGLIO_CONFERMO, FOGLIO_TOGLI, FOGLIO_CHIUDI]).toEqual([
      'Presa', 'Apri la dose presa', 'Confermo presa', 'Togli la registrazione', 'Chiudi',
    ]);
    expect(testoDoveTorna('da_prendere')).toBe('La dose torna da prendere.');
    expect(testoDoveTorna('da_registrare')).toBe('La dose torna in \u00abDa registrare\u00bb, in cima a Oggi.');
    const dose = (tipo) => testoDoseDelFoglio({ hhmm: '08:00', tipo, dateStr: '2026-12-30' });
    expect(['oggi', 'ieri', 'domani', 'altro'].map(dose)).toEqual([
      'Dose delle 08:00 di oggi 30/12', 'Dose delle 08:00 di ieri 30/12', 'Dose delle 08:00 di domani 30/12',
      'Dose delle 08:00 del 30/12',
    ]);
    expect(testoDoseDelFoglio({ hhmm: null, tipo: 'oggi', dateStr: '2026-12-30' })).toBeNull();
    expect(testoDoseDelFoglio({ hhmm: '08:00', tipo: 'oggi', dateStr: 'boh' })).toBeNull();
    expect(testoGiornoPresa('2026-12-30')).toBe('30/12');
  });

  it('modifica f: la riga della card senza PRESA, col giorno solo se e un altro', () => {
    // SENTINEL_RA_PIN_VIENE_DOPO
    const dose = { hhmm: '08:00', tipo: 'oggi', dateStr: '2026-12-30' };
    expect(testoVieneDopo(dose)).toBe('Viene dopo la dose delle 08:00.');
    expect(testoVieneDopo({ ...dose, altroGiorno: true })).toBe('Viene dopo la dose delle 08:00 di oggi 30/12.');
    expect(testoVieneDopo({ ...dose, tipo: 'altro', altroGiorno: true })).toBe('Viene dopo la dose delle 08:00 del 30/12.');
    expect(testoVieneDopo({ ...dose, hhmm: null })).toBeNull();
  });

  it('l avviso di un tocco ripetuto dice che cosa non e successo e che cosa fare', () => {
    expect(testoToccoRipetuto('Bisoprololo')).toBe(
      "Tocco ripetuto: Bisoprololo non \u00e8 stato registrato. Se l'hai preso, tocca di nuovo PRESA.",
    );
    expect(testoToccoRipetuto(' ')).toMatch(/^Tocco ripetuto: il farmaco non/);
  });

  const annullo = (c, op = 'annullaAssunzione') => testoEsitoRegistrazione({ ...ESITO_BASE, op, presa: false, ...c });

  it('punto b: gli esiti di un annullo hanno testi loro, uno per esito', () => {
    // SENTINEL_RA_PIN_TESTI_ANNULLO
    const ms = new Date(2026, 11, 30, 8, 1).getTime();
    const DA_SOLO = 'lo controllo da solo appena risponde. Non serve rifarlo.';
    const righe = [
      [{ esito: 'in_corso' }, 'Annullamento in corso\u2026', null],
      [{ esito: 'da_verificare', causa: 'mini', ultima_risposta_ms: ms }, 'Da verificare',
        `Il Mini non risponde (ultima risposta alle 08:01 del 30/12). Non so se l'annullamento \u00e8 arrivato: ${DA_SOLO}`],
      [{ esito: 'da_verificare', causa: 'mini' }, 'Da verificare',
        `Il Mini non risponde. Non so se l'annullamento \u00e8 arrivato: ${DA_SOLO}`],
      [{ esito: 'da_verificare', causa: 'aperta' }, 'Da verificare',
        `Il Mini non ha ancora risposto all'annullamento. Non so se \u00e8 arrivato: ${DA_SOLO}`],
      [{ esito: 'da_verificare', causa: 'rete' }, 'Da verificare',
        "Il telefono sembra senza rete. Non so se l'annullamento \u00e8 arrivato al Mini: lo controllo da solo appena torna la rete. Non serve rifarlo."],
      [{ esito: 'non_registrata', causa: 'offline' }, 'Non annullata',
        "Il telefono \u00e8 senza rete e l'annullamento non \u00e8 partito. La presa resta registrata: se serve, rifallo quando torna la rete."],
      [{ esito: 'non_registrata', causa: 'non_partita' }, 'Non annullata',
        "L'annullamento non \u00e8 partito perch\u00e9 il Mini non rispondeva. La presa resta registrata."],
      [{ esito: 'non_registrata', causa: 'mini' }, 'Non annullata',
        "Per il Mini la presa \u00e8 ancora registrata. Se serve, rifai l'annullamento."],
      [{ esito: 'non_registrata', causa: 'chiusa', stato_mini: 'presa' }, 'Non annullata',
        "Per il Mini la presa \u00e8 ancora registrata. Se serve, rifai l'annullamento."],
      [{ esito: 'rifiutata', causa: 'chiusa' }, 'Gi\u00e0 annullata',
        'Per il Mini questa presa era gi\u00e0 stata annullata.'],
      [{ esito: 'rifiutata', causa: 'altro' }, 'Non annullata',
        "Il Mini non ha accettato l'annullamento. La presa resta registrata."],
      [{ esito: 'rifiutata', causa: 'assente' }, 'Non annullata', 'Il Mini non trova questo farmaco o questa dose.'],
      [{ esito: 'rifiutata', causa: 'accesso' }, 'Non annullata',
        'Il Mini non riconosce pi\u00f9 questo telefono: serve un nuovo accesso.'],
    ];
    for (const [e, etichetta, riga] of righe) {
      expect(annullo(e)).toEqual({ etichetta, riga });
      // An undo of the version before, still on the phone.
      expect(annullo(e, 'annullaUltima')).toEqual({ etichetta, riga });
      // Never the words of a registration, false for whoever takes a presa away.
      expect(`${etichetta} ${riga}`).not.toMatch(/registrala|Registrazione in corso|Non registrata/i);
    }
    expect(annullo({ esito: 'da_verificare', causa: 'mini', tailscale: true }).riga).toMatch(/Se usi Tailscale/);
    expect(annullo({ esito: 'boh' })).toBeNull();
  });

  it('il verso che lascia fare: una presa e un ripristino tengono i testi di prima', () => {
    for (const op of ['presa', 'ripristina', 'salta']) {
      expect(annullo({ esito: 'in_corso' }, op).etichetta).toBe('Registrazione in corso\u2026');
      expect(annullo({ esito: 'non_registrata', causa: 'mini' }, op).etichetta).toBe('Non registrata');
    }
  });
});

// ============================================================
// Salvare ed eliminare un farmaco: decisione 3 del 31/12/2026, testi di F1.
// ============================================================
describe('salvare un farmaco -- testi', () => {
  const OGNI_ESITO = [
    { esito: 'non_si_sa' }, { esito: 'non_si_sa', causa: 'offline' }, { esito: 'orari_non_confermati' },
    ...['offline', 'rifiuto', 'assente', 'accesso', 'telefono'].map((causa) => ({ esito: 'non_salvato', causa, motivo: 'no' })),
  ];

  it('solo un rifiuto certo dice Non salvato, e un esito che non si sa non lo dice mai', () => {
    for (const fatti of OGNI_ESITO) {
      expect(testoSalvaNonRiuscito(fatti).startsWith('Non salvato.')).toBe(fatti.esito === 'non_salvato');
    }
    expect(testoSalvaNonRiuscito({ esito: 'non_si_sa' })).toMatch(/^Non so se è stato salvato/);
    expect(testoEliminaNonRiuscito({ esito: 'non_si_sa' })).toMatch(/^Non so se è stato eliminato/);
  });

  it('eliminare senza rete non dice Non eliminato: un tocco di prima puo averlo eliminato', () => {
    const testo = testoEliminaNonRiuscito({ esito: 'non_salvato', causa: 'offline' });
    expect(testo).toMatch(/non è in rete/);
    expect(testo).not.toMatch(/non eliminato/i);
    expect(testoEliminaNonRiuscito({ esito: 'non_salvato', causa: 'rifiuto' })).toMatch(/^Non eliminato\./);
  });

  it('nessun testo dice Riprova: per un farmaco che forse c e gia farebbe il doppione', () => {
    const tutti = OGNI_ESITO.flatMap((f) => [testoSalvaNonRiuscito(f), testoEliminaNonRiuscito(f)]);
    for (const testo of tutti) expect(testo).not.toMatch(/riprova/i);
  });

  it('il motivo del Mini si legge senza il percorso del campo', () => {
    const rifiuto = (motivo) => testoSalvaNonRiuscito({ esito: 'non_salvato', causa: 'rifiuto', motivo });
    expect(rifiuto('body: Value error, un farmaco ha almeno un orario')).toBe(
      'Non salvato. Il Mini non ha accettato i dati: un farmaco ha almeno un orario',
    );
    expect(rifiuto('body.orari.0.ora_prevista: Field required')).toBe(
      'Non salvato. Il Mini non ha accettato i dati: Field required',
    );
    expect(rifiuto('Il 30/12/2026 è già passato: scegli un altro giorno.')).toBe(
      'Non salvato. Il Mini non ha accettato i dati: Il 30/12/2026 è già passato: scegli un altro giorno.',
    );
    expect(rifiuto(null)).toBe('Non salvato. Il Mini non ha accettato i dati.');
  });

  it('la riga dell elenco: in attesa per una modifica parla delle modifiche; un record rotto non si mostra', () => {
    expect(testoSalvataggioIncerto({ nome: 'Medrol 16mg', stato: 'attesa', farmaco_id: 7 })).toBe(
      "Non so ancora se le modifiche a Medrol 16mg sono state salvate. Rileggo l'elenco appena il Mini risponde.",
    );
    for (const rotto of [null, {}, { nome: 'x', stato: 'boh' }]) expect(testoSalvataggioIncerto(rotto)).toBeNull();
  });
});

// ============================================================
// Decisione 2 -- le frasi della scheda "due dosi molto vicine".
// ============================================================
describe('D2 -- testoAvvisoIntervalloMinimo', () => {
  const F = Object.freeze({
    farmacoNome: 'Cardioaspirina',
    doseNumero: 2,
    dataLabel: '24 luglio 2026',
    oraLabel: '10:00',
    lato: 'precedente',
    minutiLabel: '1h',
    minimoLabel: '4h',
  });

  it('compone le quattro righe e il bottone, lato precedente', () => {
    const t = testoAvvisoIntervalloMinimo(F);
    expect(t.titolo).toBe(AVVISO_INTERVALLO_TITOLO);
    expect(t.fatti).toBe('Cardioaspirina, dose 2 del 24 luglio 2026. Presa alle 10:00, 1h dopo la dose precedente.');
    expect(t.spiegazione).toBe('Per questo farmaco fra due dosi devono passare almeno 4h.');
    expect(t.chiusura).toBe(AVVISO_INTERVALLO_CHIUSURA);
    expect(t.azione).toBe('Ho letto');
    expect(Object.isFrozen(t)).toBe(true);
  });

  it('lato successiva cambia il verso della frase', () => {
    const t = testoAvvisoIntervalloMinimo({ ...F, lato: 'successiva', minutiLabel: '1h 30min' });
    expect(t.fatti).toBe('Cardioaspirina, dose 2 del 24 luglio 2026. Presa alle 10:00, 1h 30min prima della dose successiva.');
  });

  it('null su ogni fatto mancante, vuoto o malformato: mai una frase col buco', () => {
    for (const chiave of Object.keys(F)) {
      expect(testoAvvisoIntervalloMinimo({ ...F, [chiave]: undefined })).toBeNull();
      expect(testoAvvisoIntervalloMinimo({ ...F, [chiave]: '' })).toBeNull();
    }
    expect(testoAvvisoIntervalloMinimo({ ...F, lato: 'altrove' })).toBeNull();
    expect(testoAvvisoIntervalloMinimo({ ...F, doseNumero: 0 })).toBeNull();
    expect(testoAvvisoIntervalloMinimo({ ...F, doseNumero: '2' })).toBeNull();
    expect(testoAvvisoIntervalloMinimo()).toBeNull();
    expect(testoAvvisoIntervalloMinimo(null)).toBeNull();
  });

  it('clausole cliniche: la registrazione e detta valida, niente da fare, nessun gergo', () => {
    const t = testoAvvisoIntervalloMinimo(F);
    expect(t.chiusura).toMatch(/valida/);
    expect(t.chiusura).toMatch(/non devi fare niente/);
    const tutto = Object.values(t).join(' ');
    expect(tutto).not.toMatch(/server|coda|sync|retry|errore/i);
    // M3: mai dire o lasciar intendere che la dose non e stata presa.
    expect(tutto).not.toMatch(/non (e|è) stata presa|non presa/i);
  });

  it('degradato: mai null, titolo nuovo, spiegazione senza numeri, stessa chiusura', () => {
    const t = testoAvvisoIntervalloMinimoDegradato();
    expect(t.titolo).toBe(AVVISO_INTERVALLO_TITOLO);
    expect(t.spiegazione).toBe(AVVISO_INTERVALLO_SPIEGAZIONE_ASSENTE);
    expect(t.spiegazione).not.toMatch(/\d/);
    expect(t.chiusura).toBe(AVVISO_INTERVALLO_CHIUSURA);
    expect(t.azione).toBe('Ho letto');
    expect(typeof t.fatti).toBe('string');
    expect(t.fatti.trim()).not.toBe('');
  });
});
