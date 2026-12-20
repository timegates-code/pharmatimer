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
} from './esitoRegistrazione.js';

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

  it('esitoValido scarta i record coi buchi', () => {
    expect(esitoValido({ ...PRESA, esito: ESITI.DA_VERIFICARE })).toBe(true);
    expect(esitoValido({ ...PRESA, esito: 'registrata' })).toBe(false);
    expect(esitoValido({ ...PRESA, esito: ESITI.DA_VERIFICARE, farmaco_id: '3' })).toBe(false);
    expect(esitoValido(null)).toBe(false);
  });
});
