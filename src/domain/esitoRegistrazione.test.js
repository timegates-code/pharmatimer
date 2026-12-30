// @vitest-environment node
// ============================================================
// S2a -- the classification of the outcome of a registration, in its
// single seat (domain/esitoRegistrazione.js).
// SENTINEL_S2A_ESITO_SUITE
// ============================================================
// The clinical clauses pinned here:
//   - an uncertain outcome is NEVER "non registrata" while the request is
//     open, nor within W + MARGINE from the send (rule 4.1 B, 2026-12-20);
//   - only a reread made after that says "non registrata";
//   - a refusal is definitive, and a dose the Mini holds closed shows the
//     Mini (exception of choice 3);
//   - "da verificare" blocks the card for every gesture; "non registrata"
//     and "rifiutata" block it for a presa (choice 3), unless the Mini's
//     closed state is KNOWN.

import { describe, it, expect } from 'vitest';
import {
  ESITI,
  CAUSE,
  chiaveEsito,
  bersaglioDi,
  raggiunto,
  causaDelRifiuto,
  classificaEsito,
  bloccaCard,
  offreRegistraConOra,
  offreHoLetto,
  presaAperta,
  esitoValido,
  valoriDellaDose,
  apriEsito,
  seguiEsito,
  rimettiPrecedente,
} from './esitoRegistrazione.js';
import { buildMultiDayPlan } from './planBuilder.js';
import { applyAssunzione, applySalto, applySospensione } from './recalc.js';

// ============================================================
// S2b, rilievo 1 of S2: the key of an outcome and the key of the plan are
// the same, through the REAL builder of the plan -- standard branch and
// extended branch -- and the rows the real domain writes. If one side changed
// alone, the cards would not see their outcomes and a dose to verify would
// come back with PRESA (M1).
// SENTINEL_S2B_PIN_CHIAVI
// ============================================================
describe('rilievo 1: la chiave degli esiti e quella del piano sono uguali', () => {
  const profilo = {
    id: 1, nome_profilo: 'Standard', ora_sveglia: '07:00', ora_colazione: '07:30',
    ora_pranzo: '13:00', ora_cena: '20:30', ora_sonno: '23:30', attivo: 1,
  };
  const base = {
    funzione: 'Test', intervallo_minimo_ore: null, relazione_pasto: 'indifferente',
    dettaglio_pasto: null, note: null, data_fine: null, attivo: 1,
  };
  const fisso = { ...base, id: 7, nome: 'Fisso', tipo_frequenza: 'fisso', intervallo_ore: null, dosi_giornaliere: 2, data_inizio: '2026-12-01' };
  const esteso = { ...base, id: 9, nome: 'Esteso', tipo_frequenza: 'intervallo', intervallo_ore: 48, dosi_giornaliere: 1, data_inizio: '2026-12-24' };
  const orari = [
    { id: 71, farmaco_id: 7, dose_numero: 1, offset_minuti: 0, ancora_riferimento: 'colazione', descrizione_momento: null },
    { id: 72, farmaco_id: 7, dose_numero: 2, offset_minuti: 0, ancora_riferimento: 'cena', descrizione_momento: null },
    { id: 91, farmaco_id: 9, dose_numero: 1, offset_minuti: 0, ancora_riferimento: 'colazione', descrizione_momento: null },
  ];
  const piano = buildMultiDayPlan({
    profilo, farmaci: [fisso, esteso], orari, logAssunzioni: [], startDate: '2026-12-25', numDays: 3,
  });
  const gesti = [
    (p, k) => applyAssunzione(p, { entryKey: k, dataEffettiva: '2026-12-26', oraEffettiva: '08:00' }),
    (p, k) => applySalto(p, k),
    (p, k) => applySospensione(p, k),
  ];

  it('nei due rami del costruttore, per presa, saltata e sospesa', () => {
    const standard = piano.filter((e) => e.farmaco.id === 7);
    const estese = piano.filter((e) => e.farmaco.id === 9);
    expect(standard.length).toBeGreaterThan(0);
    expect(estese.length).toBeGreaterThan(0);
    const chiaviDelPiano = new Set(piano.map((e) => e.key));
    for (const entry of [...standard, ...estese]) {
      for (const gesto of gesti) {
        const { logWrites } = gesto(piano, entry.key);
        const riga = logWrites.find((l) => l.farmaco_id === entry.farmaco.id && l.data === entry.dateStr && l.dose_numero === entry.orario.dose_numero);
        expect(chiaveEsito(riga)).toBe(entry.key);
        for (const l of logWrites) expect(chiaviDelPiano.has(chiaveEsito(l))).toBe(true);
      }
    }
  });

  it('i valori della dose che un esito porta vengono dalla riga del gesto', () => {
    const entry = piano.find((e) => e.farmaco.id === 7);
    const { logWrites } = applyAssunzione(piano, { entryKey: entry.key, dataEffettiva: '2026-12-26', oraEffettiva: '08:00' });
    expect(valoriDellaDose(logWrites[logWrites.length - 1])).toEqual({
      ora_prevista: entry.ora_prevista, ora_ricalcolata: null, gap_minuti: 0, recupero_minuti: 0,
    });
  });
});

const W = 10_000;
const MARGINE = 60_000;
const T = 1_800_000_000_000;

const PRESA = Object.freeze({
  chiave: '2026-12-20-3-1',
  farmaco_id: 3,
  data: '2026-12-20',
  dose_numero: 1,
  op: 'presa',
  presa: true,
  bersaglio: { stato: 'presa' },
});

function fatti(extra = {}) {
  return { adessoMs: T, attesaMs: W, margineMs: MARGINE, ...extra };
}

describe('chiavi e bersagli', () => {
  it('la chiave e quella della card del piano', () => {
    expect(chiaveEsito({ data: '2026-12-20', farmaco_id: 3, dose_numero: 1 })).toBe('2026-12-20-3-1');
  });

  it('il bersaglio: lo stato chiuso, aperto per un annullamento, il totale per un recupero', () => {
    expect(bersaglioDi('presa', { stato: 'presa' })).toEqual({ stato: 'presa' });
    expect(bersaglioDi('annullaUltima', { stato: 'prevista' })).toEqual({ stato: 'aperta' });
    expect(bersaglioDi('recupero', { stato: 'ricalcolata', recupero_minuti: 20 })).toEqual({
      stato: 'ricalcolata',
      recupero_minuti: 20,
    });
  });

  it('raggiunto nei due versi', () => {
    expect(raggiunto({ stato: 'presa' }, { stato: 'presa' })).toBe(true);
    expect(raggiunto({ stato: 'presa' }, { stato: 'prevista' })).toBe(false);
    expect(raggiunto({ stato: 'presa' }, null)).toBe(false);
    expect(raggiunto({ stato: 'aperta' }, null)).toBe(true);
    expect(raggiunto({ stato: 'aperta' }, { stato: 'presa' })).toBe(false);
    expect(raggiunto({ stato: 'ricalcolata', recupero_minuti: 20 }, { stato: 'ricalcolata', recupero_minuti: 20 })).toBe(true);
    expect(raggiunto({ stato: 'ricalcolata', recupero_minuti: 20 }, { stato: 'ricalcolata', recupero_minuti: 0 })).toBe(false);
  });

  it('i codici di rifiuto e le loro cause', () => {
    expect(causaDelRifiuto('CONFLICT')).toBe(CAUSE.CHIUSA);
    expect(causaDelRifiuto('NOT_FOUND')).toBe(CAUSE.ASSENTE);
    expect(causaDelRifiuto('UNAUTHORIZED')).toBe(CAUSE.ACCESSO);
    expect(causaDelRifiuto('CONSTRAINT_VIOLATION')).toBe(CAUSE.ALTRO);
  });
});

describe('classificaEsito -- la regola 4.1 B', () => {
  const partita = { ...PRESA, esito: ESITI.DA_VERIFICARE, causa: CAUSE.MINI, inviata_ms: T - 30_000 };

  it('richiesta APERTA anche oltre il margine: il Mini dice "nessuna riga" e lo esito resta da verificare', () => {
    // SENTINEL_S2A_PIN_APERTA_DOMINIO
    // Oltre W + margine di proposito: cosi la sola clausola che tiene e
    // quella della richiesta aperta, e la prova la isola.
    const vecchia = { ...partita, inviata_ms: T - (W + MARGINE + 1) };
    const r = classificaEsito(vecchia, fatti({ risposto: true, riga: null, aperta: true }));
    expect(r).toMatchObject({ esito: ESITI.DA_VERIFICARE, causa: CAUSE.APERTA });
  });

  it('chiusa ma DENTRO W + margine: ancora da verificare, anche dopo un riavvio', () => {
    // SENTINEL_S2A_PIN_MARGINE_DOMINIO
    const r = classificaEsito(partita, fatti({ risposto: true, riga: null, aperta: false }));
    expect(r).toMatchObject({ esito: ESITI.DA_VERIFICARE, causa: CAUSE.APERTA });
  });

  it('chiusa e OLTRE W + margine: la rilettura dice non registrata', () => {
    const vecchia = { ...partita, inviata_ms: T - (W + MARGINE + 1) };
    const r = classificaEsito(vecchia, fatti({ risposto: true, riga: { stato: 'prevista' } }));
    expect(r).toMatchObject({ esito: ESITI.NON_REGISTRATA, causa: CAUSE.MINI });
  });

  it('esattamente al limite: ancora dentro il margine', () => {
    const limite = { ...partita, inviata_ms: T - (W + MARGINE) + 1 };
    expect(classificaEsito(limite, fatti({ risposto: true, riga: null }))).toMatchObject({
      esito: ESITI.DA_VERIFICARE,
    });
  });

  it('una registrazione mai partita e non registrata SUBITO', () => {
    const offline = { ...PRESA, esito: ESITI.NON_REGISTRATA, causa: CAUSE.OFFLINE, inviata_ms: null };
    expect(classificaEsito(offline, fatti({ risposto: true, riga: null }))).toMatchObject({
      esito: ESITI.NON_REGISTRATA,
      causa: CAUSE.OFFLINE,
    });
  });

  it('il Mini ha la presa: registrata, lo esito sparisce', () => {
    expect(classificaEsito(partita, fatti({ risposto: true, riga: { stato: 'presa' }, aperta: true }))).toBeNull();
  });

  it('un in corso di una sessione chiusa si tratta come partito', () => {
    const inCorso = { ...PRESA, esito: ESITI.IN_CORSO, causa: null, inviata_ms: T - 5_000 };
    expect(classificaEsito(inCorso, fatti({ risposto: true, riga: null }))).toMatchObject({
      esito: ESITI.DA_VERIFICARE,
      causa: CAUSE.APERTA,
    });
  });

  it('il Mini non risponde: da verificare, con la causa della sonda', () => {
    const mini = classificaEsito(partita, fatti({ risposto: false, rete: true, ultimaRispostaMs: 123, tailscale: true }));
    expect(mini).toMatchObject({ esito: ESITI.DA_VERIFICARE, causa: CAUSE.MINI, ultima_risposta_ms: 123, tailscale: true });
    const rete = classificaEsito(partita, fatti({ risposto: false, rete: false }));
    expect(rete).toMatchObject({ esito: ESITI.DA_VERIFICARE, causa: CAUSE.RETE });
  });

  it('un incerto non diventa MAI non registrata senza una risposta del Mini', () => {
    // SENTINEL_S2A_PIN_INCERTO_DOMINIO
    for (const rete of [true, false, null]) {
      const r = classificaEsito({ ...partita, inviata_ms: 0 }, fatti({ risposto: false, rete }));
      expect(r.esito).toBe(ESITI.DA_VERIFICARE);
    }
  });
});

describe('classificaEsito -- i rifiuti e le dosi chiuse', () => {
  it('un rifiuto resta rifiutato, e una dose chiusa porta lo stato del Mini', () => {
    const rif = { ...PRESA, esito: ESITI.RIFIUTATA, causa: CAUSE.CHIUSA, inviata_ms: T };
    const r = classificaEsito(rif, fatti({ risposto: true, riga: { stato: 'presa', ora_effettiva: '2026-12-20T07:50:00' } }));
    expect(r).toMatchObject({
      esito: ESITI.RIFIUTATA,
      causa: CAUSE.CHIUSA,
      stato_mini: 'presa',
      ora_mini: '2026-12-20T07:50:00',
    });
  });

  it('oltre il margine, una dose chiusa diversamente e non registrata col suo stato', () => {
    const vecchia = { ...PRESA, esito: ESITI.DA_VERIFICARE, causa: CAUSE.MINI, inviata_ms: 0 };
    expect(classificaEsito(vecchia, fatti({ risposto: true, riga: { stato: 'saltata' } }))).toMatchObject({
      esito: ESITI.NON_REGISTRATA,
      causa: CAUSE.CHIUSA,
      stato_mini: 'saltata',
    });
  });
});

describe('la card: bloccata o no', () => {
  it('da verificare e in corso bloccano per ogni gesto', () => {
    // SENTINEL_S2A_PIN_BLOCCA_DOMINIO
    expect(bloccaCard({ esito: ESITI.DA_VERIFICARE, presa: false })).toBe(true);
    expect(bloccaCard({ esito: ESITI.IN_CORSO, presa: false })).toBe(true);
  });

  it('non registrata e rifiutata bloccano una presa, non gli altri gesti', () => {
    expect(bloccaCard({ esito: ESITI.NON_REGISTRATA, causa: CAUSE.OFFLINE, presa: true })).toBe(true);
    expect(bloccaCard({ esito: ESITI.RIFIUTATA, causa: CAUSE.ALTRO, presa: true })).toBe(true);
    expect(bloccaCard({ esito: ESITI.NON_REGISTRATA, causa: CAUSE.OFFLINE, presa: false })).toBe(false);
  });

  it('una dose che il Mini da gia chiusa, con lo stato noto, mostra il Mini', () => {
    expect(bloccaCard({ esito: ESITI.RIFIUTATA, causa: CAUSE.CHIUSA, presa: true, stato_mini: 'presa' })).toBe(false);
    // Senza lo stato del Mini la card resta bloccata.
    expect(bloccaCard({ esito: ESITI.RIFIUTATA, causa: CAUSE.CHIUSA, presa: true, stato_mini: null })).toBe(true);
  });

  it('le porte: Registra con l ora per una presa bloccata, Ho letto per cio che non blocca', () => {
    const nonReg = { esito: ESITI.NON_REGISTRATA, causa: CAUSE.MINI, presa: true };
    expect(offreRegistraConOra(nonReg)).toBe(true);
    expect(offreHoLetto(nonReg)).toBe(false);
    const verificare = { esito: ESITI.DA_VERIFICARE, causa: CAUSE.MINI, presa: true };
    expect(offreRegistraConOra(verificare)).toBe(false);
    expect(offreHoLetto(verificare)).toBe(false);
    const chiusa = { esito: ESITI.RIFIUTATA, causa: CAUSE.CHIUSA, presa: true, stato_mini: 'presa' };
    expect(offreHoLetto(chiusa)).toBe(true);
    expect(offreRegistraConOra(chiusa)).toBe(false);
  });

  it('presaAperta: solo un esito di una presa', () => {
    expect(presaAperta({ esito: ESITI.DA_VERIFICARE, presa: true })).toBe(true);
    expect(presaAperta({ esito: ESITI.DA_VERIFICARE, presa: false })).toBe(false);
    expect(presaAperta(null)).toBe(false);
  });

  it('presaAperta vede anche la presa che un altro gesto porta con se', () => {
    const precedente = { esito: ESITI.NON_REGISTRATA, presa: true };
    expect(presaAperta({ esito: ESITI.IN_CORSO, presa: false, precedente })).toBe(true);
    expect(presaAperta({ esito: ESITI.IN_CORSO, presa: false, precedente: { ...precedente, presa: false } })).toBe(false);
  });

  it('esitoValido scarta i record coi buchi', () => {
    expect(esitoValido({ ...PRESA, esito: ESITI.DA_VERIFICARE })).toBe(true);
    expect(esitoValido({ ...PRESA, esito: 'registrata' })).toBe(false);
    expect(esitoValido({ ...PRESA, esito: ESITI.DA_VERIFICARE, farmaco_id: '3' })).toBe(false);
    expect(esitoValido(null)).toBe(false);
  });
});

// ============================================================
// Rule 5 of 2026-12-30: another gesture on the same dose carries the declared
// presa with it, and gives it back when it fails for certain. How the thunks use
// it is in state/actions.presaDichiarata.test.js.
// SENTINEL_RA_PIN_PRECEDENTE
// ============================================================
describe('la presa dichiarata che un altro gesto sulla stessa dose porta con se', () => {
  const dichiarata = {
    chiave: 'k', esito: ESITI.NON_REGISTRATA, causa: CAUSE.OFFLINE, op: 'presa', presa: true,
    ora_tocco: '2026-12-30T08:05:00', stato_mini: null, ora_mini: null, quando_ms: 1,
  };
  const saltata = { chiave: 'k', esito: ESITI.IN_CORSO, causa: null, op: 'salta', presa: false, ora_tocco: null, quando_ms: 2 };

  it('apre portandola, solo se blocca ancora la sua card', () => {
    expect(apriEsito(saltata, dichiarata)).toEqual({ ...saltata, precedente: dichiarata });
    const chiusa = { ...dichiarata, causa: CAUSE.CHIUSA, stato_mini: 'presa' };
    for (const corrente of [undefined, chiusa, { ...dichiarata, presa: false }]) {
      expect(apriEsito(saltata, corrente)).toBe(saltata);
    }
  });

  it('non porta una catena: la presa rifatta porta solo quella che c era', () => {
    const rifatta = { ...dichiarata, esito: ESITI.IN_CORSO, ora_tocco: '2026-12-30T08:20:00' };
    const { precedente } = apriEsito(saltata, { ...rifatta, precedente: dichiarata });
    expect(precedente).toEqual(rifatta);
  });

  it('incerto la tiene; fallito per certo la rimette, col motivo nuovo e l ora di prima', () => {
    const aperto = apriEsito(saltata, dichiarata);
    const incerto = { ...saltata, esito: ESITI.DA_VERIFICARE, causa: CAUSE.MINI };
    expect(seguiEsito(incerto, aperto)).toEqual({ ...incerto, precedente: dichiarata });
    for (const esito of [ESITI.NON_REGISTRATA, ESITI.RIFIUTATA]) {
      expect(seguiEsito({ ...saltata, esito, causa: CAUSE.ALTRO, quando_ms: 9 }, aperto)).toEqual({
        ...dichiarata, esito, causa: CAUSE.ALTRO, quando_ms: 9,
      });
    }
  });

  it('una presa rifatta che non riesce e la presa dichiarata, con la sua ora; senza niente da portare il record e il suo', () => {
    const rifatta = { ...dichiarata, ora_tocco: '2026-12-30T08:20:00' };
    expect(seguiEsito(rifatta, { ...rifatta, esito: ESITI.IN_CORSO, precedente: dichiarata })).toEqual(rifatta);
    expect(seguiEsito(saltata, undefined)).toBe(saltata);
  });

  it('un gesto che si ferma prima di partire la lascia com era; una trovata in corso non e piu in viaggio', () => {
    expect(rimettiPrecedente(apriEsito(saltata, dichiarata))).toEqual(dichiarata);
    const inCorso = { ...dichiarata, esito: ESITI.IN_CORSO, causa: null };
    expect(rimettiPrecedente(apriEsito(saltata, inCorso))).toEqual({
      ...inCorso, esito: ESITI.NON_REGISTRATA, causa: CAUSE.ALTRO,
    });
    expect(rimettiPrecedente(saltata)).toBeNull();
  });
});
