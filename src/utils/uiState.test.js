// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  getCardState,
  isCrossMidnightRecalc,
  formatDelta,
  formatDuration,
  formatGapLabel,
  formatDateLabel,
  formatDateLabelFrom,
  groupEntriesByDayAndMomento,
} from './uiState.js';
import { getCardState as getCardStateP3, groupEntriesByDayAndMomento as groupP3, effHHMM as effHHMMP3 } from './uiState.js';
import { delGiorno, giornoEsteso, ilGiorno, quandoDose, statoCard, tipoGiorno } from './uiState.js';

// ============================================================
// S2b -- the one classification of a card (statoCard).
// SENTINEL_S2B_STATO_CARD_SUITE
// ============================================================
describe('statoCard -- condizione 5, esiti e copia', () => {
  const D = '2026-04-19';
  const ctx = (hhmm, extra = {}) => {
    const [h, m] = hhmm.split(':').map(Number);
    return {
      now: { dateStr: D, minutes: h * 60 + m },
      adessoMs: new Date(`${D}T${hhmm}:00`).getTime(),
      ...extra,
    };
  };
  const voce = (over = {}) => ({
    key: 'x', dateStr: D, ora_prevista: '08:00', ora_ricalcolata: null, stato: 'prevista', ...over,
  });
  const esitoPresa = (esito, extra = {}) => ({
    chiave: 'x', farmaco_id: 1, data: D, dose_numero: 1, esito, causa: 'mini', op: 'presa', presa: true, ...extra,
  });

  it('oltre T + n una dose non registrata e da registrare; prima no', () => {
    expect(statoCard(voce(), ctx('08:59'))).toBe('in_ritardo');
    expect(statoCard(voce(), ctx('09:00'))).toBe('da_registrare');
  });

  it('una dose tolta dagli orari e da registrare subito; se la sua presa e da verificare resta bloccata', () => {
    expect(statoCard(voce({ tolta: true }), ctx('08:30'))).toBe('da_registrare');
    expect(statoCard(voce({ tolta: true, stato: 'presa' }), ctx('08:30'))).toBe('presa');
    expect(statoCard(voce({ tolta: true }), ctx('08:30', { esito: esitoPresa('da_verificare') }))).toBe('bloccata');
    expect(statoCard(voce({ tolta: true }), ctx('08:30', { esito: esitoPresa('non_registrata') }))).toBe('da_registrare');
  });

  it('un esito in corso o da verificare viene prima di da registrare: nessuna scelta', () => {
    // SENTINEL_S2B_PIN_ESITO_PRIMA
    expect(statoCard(voce(), ctx('12:00', { esito: esitoPresa('da_verificare') }))).toBe('bloccata');
    expect(statoCard(voce(), ctx('12:00', { esito: esitoPresa('in_corso') }))).toBe('bloccata');
  });

  it('una presa non registrata dentro T + n resta com e, oltre ha le tre scelte', () => {
    expect(statoCard(voce(), ctx('08:30', { esito: esitoPresa('non_registrata') }))).toBe('bloccata');
    expect(statoCard(voce(), ctx('09:30', { esito: esitoPresa('non_registrata') }))).toBe('da_registrare');
  });

  it('col Mini che non risponde una dose da prendere e della copia, mai in ritardo prossima o in attesa', () => {
    // SENTINEL_S2B_PIN_COPIA_NEUTRA
    expect(statoCard(voce({ ora_prevista: '08:40' }), ctx('09:00', { copia: true }))).toBe('copia');
    expect(statoCard(voce({ ora_prevista: '09:10' }), ctx('09:00', { copia: true }))).toBe('copia');
    expect(statoCard(voce({ ora_prevista: '12:00' }), ctx('09:00', { copia: true }))).toBe('copia');
    // past T + n the copy too shows the dose to register
    expect(statoCard(voce(), ctx('10:00', { copia: true }))).toBe('da_registrare');
  });

  it('presa, saltata e sospesa restano quello che sono', () => {
    for (const stato of ['presa', 'saltata', 'sospesa']) {
      expect(statoCard(voce({ stato }), ctx('23:00', { copia: true }))).toBe(stato);
      expect(statoCard(voce({ stato }), ctx('08:10', { perUnaPresa: true }))).toBe(stato);
    }
  });

  it('decisione 3 del 30/12: da registrare per un altra presa, prima di T + n; il suo esito viene prima, la copia dopo', () => {
    // SENTINEL_RA_PIN_STATO_CARD
    expect(statoCard(voce(), ctx('08:10', { perUnaPresa: true }))).toBe('da_registrare');
    expect(statoCard(voce(), ctx('08:10', { perUnaPresa: true, copia: true }))).toBe('da_registrare');
    for (const esito of ['in_corso', 'da_verificare', 'non_registrata', 'rifiutata']) {
      expect(statoCard(voce(), ctx('08:10', { perUnaPresa: true, esito: esitoPresa(esito) }))).toBe('bloccata');
    }
    expect(statoCard(voce(), ctx('08:10', { perUnaPresa: false }))).toBe('prossima');
  });
});

describe('tipoGiorno', () => {
  it('ieri, oggi, domani, o un altro, anche a cavallo dell anno', () => {
    const oggi = '2026-12-31';
    expect(['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'].map((g) => tipoGiorno(g, oggi))).toEqual([
      'altro', 'ieri', 'oggi', 'domani', 'altro',
    ]);
  });
});

// Minimal entry factory — only the fields uiState reads from.
// Note (9-A): `ora_ricalcolata` shape is now ISO 'YYYY-MM-DDTHH:MM' (§6.18 fix
// CP3 + §6.117a typedef). HH:MM is reserved for `ora_prevista`.
function mkEntry(over = {}) {
  return {
    key: 'x',
    dateStr: '2026-04-19',
    farmaco: { id: 1 },
    orario: { dose_numero: 1 },
    ora_prevista: '10:00',
    ora_ricalcolata: null,
    ora_ricalcolata_originale: null,
    ora_effettiva: null,
    delta_minuti: null,
    gap_minuti: 0,
    gap_originale: 0,
    recupero_minuti: 0,
    stato: 'prevista',
    dose_prec_saltata: false,
    ...over,
  };
}

describe('i giorni come li dice una persona', () => {
  const OGGI = '2027-01-13';

  it('ieri, oggi e domani per nome; gli altri col loro articolo, e con l anno se e un altro', () => {
    expect(['2027-01-12', OGGI, '2027-01-14', '2027-01-08', '2026-12-30'].map((g) => ilGiorno(g, OGGI))).toEqual([
      'ieri', 'oggi', 'domani', "l'8 gennaio", 'il 30 dicembre 2026',
    ]);
    expect(['2027-01-12', '2027-01-11', '2027-01-20'].map((g) => delGiorno(g, OGGI))).toEqual([
      'di ieri', "dell'11 gennaio", 'del 20 gennaio',
    ]);
    expect(giornoEsteso(OGGI, OGGI)).toBe('il 13 gennaio');
  });

  it('una dose con un ora che non si legge si dice col solo giorno', () => {
    expect(quandoDose({ giorno: '2027-01-12', ora: '20:00' }, OGGI)).toEqual({ il: 'ieri alle 20:00', del: 'di ieri alle 20:00' });
    expect(quandoDose({ giorno: '2027-01-08', ora: null }, OGGI)).toEqual({ il: "l'8 gennaio", del: "dell'8 gennaio" });
  });
});

describe('getCardState', () => {
  // now = 2026-04-19 10:00
  const now = { dateStr: '2026-04-19', minutes: 10 * 60 };

  it('returns "presa" for stato=presa regardless of time', () => {
    expect(getCardState(mkEntry({ stato: 'presa', ora_prevista: '09:00' }), now)).toBe('presa');
  });

  it('returns "saltata" for stato=saltata regardless of time', () => {
    expect(getCardState(mkEntry({ stato: 'saltata', ora_prevista: '09:00' }), now)).toBe('saltata');
  });

  it('returns "sospesa" for stato=sospesa regardless of time', () => {
    expect(getCardState(mkEntry({ stato: 'sospesa', ora_prevista: '09:00' }), now)).toBe('sospesa');
  });

  it('returns "in_attesa" for entries on a different day (future)', () => {
    expect(getCardState(mkEntry({ dateStr: '2026-04-20', ora_prevista: '06:00' }), now)).toBe('in_attesa');
  });

  it('returns "in_attesa" for entries on a different day (past, never in_ritardo)', () => {
    expect(getCardState(mkEntry({ dateStr: '2026-04-18', ora_prevista: '06:00' }), now)).toBe('in_attesa');
  });

  it('returns "in_attesa" for doses more than 30 min in the future', () => {
    expect(getCardState(mkEntry({ ora_prevista: '10:31' }), now)).toBe('in_attesa');
  });

  it('returns "prossima" at exactly 30 min ahead (upper boundary inclusive)', () => {
    expect(getCardState(mkEntry({ ora_prevista: '10:30' }), now)).toBe('prossima');
  });

  it('returns "prossima" at dose time exactly (diff = 0)', () => {
    expect(getCardState(mkEntry({ ora_prevista: '10:00' }), now)).toBe('prossima');
  });

  it('returns "prossima" within tolerance past (-15 min exactly, lower boundary inclusive)', () => {
    expect(getCardState(mkEntry({ ora_prevista: '09:45' }), now)).toBe('prossima');
  });

  it('returns "in_ritardo" just past tolerance (-16 min)', () => {
    expect(getCardState(mkEntry({ ora_prevista: '09:44' }), now)).toBe('in_ritardo');
  });

  it('prefers ora_ricalcolata (ISO) over ora_prevista when present', () => {
    // §6.116b: ora_ricalcolata is now ISO 'YYYY-MM-DDTHH:MM'; getCardState
    // must extract HH:MM before feeding timeToMinutes.
    expect(
      getCardState(
        mkEntry({ ora_prevista: '09:00', ora_ricalcolata: '2026-04-19T10:30' }),
        now
      )
    ).toBe('prossima');
  });

  it('state="ricalcolata" uses temporal state (not a stato of its own)', () => {
    // ricalcolata + ora_ricalcolata past tolerance → in_ritardo
    expect(
      getCardState(
        mkEntry({ stato: 'ricalcolata', ora_prevista: '08:00', ora_ricalcolata: '2026-04-19T09:00' }),
        now
      )
    ).toBe('in_ritardo');
  });
});

describe('isCrossMidnightRecalc', () => {
  // §6.116 + §6.118: ISO-aware detector. Replaces both the pre-9-A HH:MM
  // heuristic and the CP4-first-iteration `isEntryFutureDate(entry,
  // todayDateStr)` helper that had inverted semantics.

  it('returns false when ora_ricalcolata ISO date matches entry.dateStr (same-day recalc)', () => {
    expect(
      isCrossMidnightRecalc(
        mkEntry({ dateStr: '2026-04-26', ora_ricalcolata: '2026-04-26T20:00' })
      )
    ).toBe(false);
  });

  it('returns true when ora_ricalcolata ISO date is past entry.dateStr (cross-midnight)', () => {
    expect(
      isCrossMidnightRecalc(
        mkEntry({ dateStr: '2026-04-26', ora_ricalcolata: '2026-04-27T07:30' })
      )
    ).toBe(true);
  });

  it('returns false when ora_ricalcolata is null', () => {
    expect(
      isCrossMidnightRecalc(
        mkEntry({ dateStr: '2026-04-26', ora_ricalcolata: null })
      )
    ).toBe(false);
  });
});

describe('formatDelta', () => {
  it('returns "in orario" for 0', () => {
    expect(formatDelta(0)).toBe('in orario');
  });

  it('formats small positive values in minutes with sign', () => {
    expect(formatDelta(15)).toBe('+15 min');
  });

  it('formats hours and minutes for larger negative values', () => {
    expect(formatDelta(-75)).toBe('-1h 15min');
  });
});

describe('formatDuration', () => {
  it('formats values below 60 as minutes', () => {
    expect(formatDuration(30)).toBe('30 min');
  });

  it('formats whole hours without minutes suffix', () => {
    expect(formatDuration(120)).toBe('2h');
  });
});

describe('formatGapLabel', () => {
  it('returns null for zero gap', () => {
    expect(formatGapLabel(0)).toBeNull();
  });

  it('prefixes "ritardo" for positive gap', () => {
    expect(formatGapLabel(45)).toBe('ritardo 45 min');
  });
});

describe('formatDateLabel', () => {
  it('prefixes "Oggi" when dateStr matches refDateStr', () => {
    const s = formatDateLabel('2026-04-19', '2026-04-19');
    expect(s.startsWith('Oggi ·')).toBe(true);
  });
});

describe('formatDateLabelFrom', () => {
  it('returns "da oggi" when dateStr matches refDateStr', () => {
    expect(formatDateLabelFrom('2026-04-19', '2026-04-19')).toBe('da oggi');
  });

  it('returns "da domani" for the next day', () => {
    expect(formatDateLabelFrom('2026-04-20', '2026-04-19')).toBe('da domani');
  });

  it('prefixes "da " with the weekday form for other days', () => {
    const s = formatDateLabelFrom('2026-04-22', '2026-04-19');
    expect(s.startsWith('da ')).toBe(true);
    expect(s).not.toContain('oggi');
    expect(s).not.toContain('domani');
  });
});

describe('groupEntriesByDayAndMomento', () => {
  it('returns an empty array for empty input', () => {
    expect(groupEntriesByDayAndMomento([])).toEqual([]);
  });

  it('sorts days by dateStr ascending even when input order is reversed', () => {
    const entries = [
      mkEntry({ key: 'a', dateStr: '2026-04-20', ora_prevista: '08:00' }),
      mkEntry({ key: 'b', dateStr: '2026-04-19', ora_prevista: '08:00' }),
    ];
    const out = groupEntriesByDayAndMomento(entries);
    expect(out.map(d => d.dateStr)).toEqual(['2026-04-19', '2026-04-20']);
  });

  it('sorts entries within a day by effective time, using ora_ricalcolata (ISO) when set', () => {
    // §6.116b: ora_ricalcolata is ISO 'YYYY-MM-DDTHH:MM'; sort must extract HH:MM.
    // "a" is scheduled at 15:00 but recalculated to 09:00 → must appear before "b" (12:00).
    const entries = [
      mkEntry({ key: 'b', ora_prevista: '12:00' }),
      mkEntry({ key: 'a', ora_prevista: '15:00', ora_ricalcolata: '2026-04-19T09:00' }),
    ];
    const out = groupEntriesByDayAndMomento(entries);
    expect(out).toHaveLength(1);
    expect(out[0].groups[0].entries.map(e => e.key)).toEqual(['a', 'b']);
    // primaOra must be HH:MM (extracted from ISO), not the raw ISO string.
    expect(out[0].groups[0].primaOra).toBe('09:00');
  });

  it('opens a new group whenever descrizione_momento changes', () => {
    const entries = [
      mkEntry({
        key: 'a', ora_prevista: '08:00',
        orario: { dose_numero: 1, descrizione_momento: 'colazione' },
      }),
      mkEntry({
        key: 'b', ora_prevista: '08:30',
        orario: { dose_numero: 1, descrizione_momento: 'colazione' },
      }),
      mkEntry({
        key: 'c', ora_prevista: '13:00',
        orario: { dose_numero: 1, descrizione_momento: 'pranzo' },
      }),
    ];
    const out = groupEntriesByDayAndMomento(entries);
    expect(out[0].groups).toHaveLength(2);
    expect(out[0].groups[0].descrizioneMomento).toBe('colazione');
    expect(out[0].groups[0].primaOra).toBe('08:00');
    expect(out[0].groups[0].entries.map(e => e.key)).toEqual(['a', 'b']);
    expect(out[0].groups[1].descrizioneMomento).toBe('pranzo');
    expect(out[0].groups[1].primaOra).toBe('13:00');
  });

  it('collapses consecutive entries with the same momento into a single group', () => {
    // Both entries share the same momento (and both have null momento variants
    // would collapse the same way — tested implicitly by absence of the field).
    const entries = [
      mkEntry({
        key: 'a', ora_prevista: '07:00',
        orario: { dose_numero: 1, descrizione_momento: 'colazione' },
      }),
      mkEntry({
        key: 'b', ora_prevista: '08:00',
        orario: { dose_numero: 1, descrizione_momento: 'colazione' },
      }),
    ];
    const out = groupEntriesByDayAndMomento(entries);
    expect(out[0].groups).toHaveLength(1);
    expect(out[0].groups[0].entries).toHaveLength(2);
    expect(out[0].groups[0].primaOra).toBe('07:00');
  });
});

// 11-B AMB-11.B.1: cross-midnight bucket promotion (§6.119 effetto collaterale).
// `groupEntriesByDayAndMomento` partiziona per effectiveDateStr (= ora_ricalcolata
// ISO date prefix when set, fallback entry.dateStr).
describe('groupEntriesByDayAndMomento (11-B AMB-11.B.1, cross-midnight promotion)', () => {
  it('promotes a cross-midnight recalc entry into the next day bucket', () => {
    const entries = [
      mkEntry({
        key: 'a',
        dateStr: '2026-04-19',
        ora_prevista: '23:30',
        ora_ricalcolata: '2026-04-20T07:00',
      }),
    ];
    const out = groupEntriesByDayAndMomento(entries);
    expect(out).toHaveLength(1);
    expect(out[0].dateStr).toBe('2026-04-20');
  });

  it('keeps a same-day recalc entry in the original bucket', () => {
    const entries = [
      mkEntry({
        key: 'a',
        dateStr: '2026-04-19',
        ora_prevista: '08:00',
        ora_ricalcolata: '2026-04-19T08:30',
      }),
    ];
    const out = groupEntriesByDayAndMomento(entries);
    expect(out).toHaveLength(1);
    expect(out[0].dateStr).toBe('2026-04-19');
  });

  it('falls back to entry.dateStr when ora_ricalcolata is null', () => {
    const entries = [
      mkEntry({ key: 'a', dateStr: '2026-04-19', ora_ricalcolata: null }),
    ];
    const out = groupEntriesByDayAndMomento(entries);
    expect(out).toHaveLength(1);
    expect(out[0].dateStr).toBe('2026-04-19');
  });

  it('sorts effective bucket keys ascending across promoted and non-promoted entries', () => {
    const entries = [
      mkEntry({
        key: 'a',
        dateStr: '2026-04-19',
        ora_prevista: '23:00',
        ora_ricalcolata: '2026-04-20T07:00',
      }),
      mkEntry({ key: 'b', dateStr: '2026-04-19', ora_prevista: '08:00' }),
    ];
    const out = groupEntriesByDayAndMomento(entries);
    expect(out.map((d) => d.dateStr)).toEqual(['2026-04-19', '2026-04-20']);
  });

  it('mixes promoted and non-promoted entries on the same target day into one bucket', () => {
    const entries = [
      mkEntry({
        key: 'a',
        dateStr: '2026-04-19',
        ora_prevista: '22:00',
        ora_ricalcolata: '2026-04-20T06:00',
      }),
      mkEntry({ key: 'b', dateStr: '2026-04-20', ora_prevista: '09:00' }),
    ];
    const out = groupEntriesByDayAndMomento(entries);
    expect(out).toHaveLength(1);
    expect(out[0].dateStr).toBe('2026-04-20');
    const allKeys = out[0].groups.flatMap((g) => g.entries.map((e) => e.key));
    expect(allKeys).toEqual(expect.arrayContaining(['a', 'b']));
    expect(allKeys).toHaveLength(2);
  });

  it('preserves entry.key and entry.dateStr after promotion (no mutation, no remount)', () => {
    const original = mkEntry({
      key: '2026-04-19-1-1',
      dateStr: '2026-04-19',
      ora_prevista: '23:30',
      ora_ricalcolata: '2026-04-20T07:00',
    });
    const out = groupEntriesByDayAndMomento([original]);
    expect(out[0].groups[0].entries[0].key).toBe('2026-04-19-1-1');
    expect(out[0].groups[0].entries[0].dateStr).toBe('2026-04-19');
  });
});

// 11-B CP2 - edge cases promotion (AMB-11.B.1 stress post-CP1).
// Cover stato='ricalcolata' propagation, PRESA non-promotion, and
// same-day backwards recalc (anticipo).
describe('groupEntriesByDayAndMomento (11-B CP2 - edge cases promotion)', () => {
  it('EC1 - promotes entry with stato=ricalcolata + cross-midnight recalc', () => {
    const entries = [
      mkEntry({
        key: 'a',
        dateStr: '2026-04-19',
        ora_prevista: '23:00',
        ora_ricalcolata: '2026-04-20T07:30',
        stato: 'ricalcolata',
      }),
    ];
    const out = groupEntriesByDayAndMomento(entries);
    expect(out).toHaveLength(1);
    expect(out[0].dateStr).toBe('2026-04-20');
    expect(out[0].groups[0].entries[0].stato).toBe('ricalcolata');
  });

  it('EC2 - keeps stato=presa entry without ora_ricalcolata in original bucket', () => {
    // PRESA does not set ora_ricalcolata on the entry itself (the recalc
    // lands on dose N+1). Even if ora_effettiva crosses midnight, the
    // taken entry stays in its original day bucket.
    const entries = [
      mkEntry({
        key: 'a',
        dateStr: '2026-04-19',
        ora_prevista: '20:00',
        ora_effettiva: '2026-04-19T23:55',
        ora_ricalcolata: null,
        stato: 'presa',
      }),
    ];
    const out = groupEntriesByDayAndMomento(entries);
    expect(out).toHaveLength(1);
    expect(out[0].dateStr).toBe('2026-04-19');
  });

  it('EC3 - keeps entry with same-day backwards recalc (anticipo) in original bucket', () => {
    // Recalc that anticipates within the same day: ora_prevista 14:00,
    // ora_ricalcolata 13:30 (negative delta, no cross-midnight).
    const entries = [
      mkEntry({
        key: 'a',
        dateStr: '2026-04-19',
        ora_prevista: '14:00',
        ora_ricalcolata: '2026-04-19T13:30',
      }),
    ];
    const out = groupEntriesByDayAndMomento(entries);
    expect(out).toHaveLength(1);
    expect(out[0].dateStr).toBe('2026-04-19');
  });
});

// 11-B CP3 fix (AMB-11.B.1 propagation in getCardState).
// A cross-midnight recalc entry must render as 'in_attesa' on the
// original day (its effective bucket is tomorrow), not as 'in_ritardo'.
describe('getCardState (11-B CP3 - cross-midnight recalc effective-day awareness)', () => {
  it('returns "in_attesa" for a cross-midnight recalc entry on its original day', () => {
    // entry.dateStr=2026-04-19, ora_ricalcolata=2026-04-20T11:00.
    // now=2026-04-19 19:30. Pre-fix: 'in_ritardo' (effHHMM=11:00,
    // diff vs 19:30 = -510min). Post-fix: 'in_attesa' because
    // effectiveDateStr(entry)='2026-04-20' !== now.dateStr.
    const entry = mkEntry({
      dateStr: '2026-04-19',
      ora_prevista: '20:30',
      ora_ricalcolata: '2026-04-20T11:00',
      stato: 'ricalcolata',
    });
    const now = { dateStr: '2026-04-19', minutes: 19 * 60 + 30 };
    expect(getCardState(entry, now)).toBe('in_attesa');
  });

  it('returns temporal state for a same-day backwards recalc (no cross-midnight)', () => {
    // Regression guard: same-day recalc must NOT fall through to
    // 'in_attesa'. effectiveDateStr === now.dateStr, so the function
    // proceeds to the normal time comparison branch.
    const entry = mkEntry({
      dateStr: '2026-04-19',
      ora_prevista: '14:00',
      ora_ricalcolata: '2026-04-19T13:30',
    });
    const now = { dateStr: '2026-04-19', minutes: 13 * 60 + 30 };
    expect(getCardState(entry, now)).toBe('prossima');
  });
});

// ============================================================
// P3 -- una dose senza orario (orario_non_risolvibile) non rompe la vista.
// ============================================================
describe('P3 -- dose senza orario: contenimento nella vista Oggi', () => {
  const senzaOrario = (over = {}) => ({
    ...mkEntry({ key: 'orfana', ora_prevista: null, ora_ricalcolata: null }),
    orario_non_risolvibile: true,
    ...over,
  });

  it('effHHMM rende null, e getCardState rende in_attesa oggi come negli altri giorni', () => {
    const e = senzaOrario();
    expect(effHHMMP3(e)).toBeNull();
    expect(getCardStateP3(e, { dateStr: e.dateStr, minutes: 600 })).toBe('in_attesa');
    expect(getCardStateP3(e, { dateStr: e.dateStr, minutes: 1400 })).toBe('in_attesa');
    expect(getCardStateP3(e, { dateStr: '2030-01-01', minutes: 600 })).toBe('in_attesa');
  });

  it('groupEntriesByDayAndMomento non lancia, ordina la dose senza orario ultima, e il suo gruppo ha primaOra null', () => {
    const collocata = mkEntry({ key: 'a', ora_prevista: '15:00' });
    const orfana = senzaOrario({ orario: { dose_numero: 1, descrizione_momento: 'sera' } });
    const out = groupP3([orfana, collocata]);
    expect(out).toHaveLength(1);
    const giorno = out[0];
    const chiavi = giorno.groups.flatMap((g) => g.entries.map((x) => x.key));
    expect(chiavi).toEqual(['a', 'orfana']);
    expect(giorno.groups[giorno.groups.length - 1].primaOra).toBeNull();
    expect(giorno.groups[0].primaOra).toBe('15:00');
  });
});
