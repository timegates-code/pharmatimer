// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  selectCountersForDay,
  selectEntryByKey,
  selectPromptEntry,
  selectEntriesForDay,
  selectEntriesForEffectiveDay,
  selectPostiNelGiorno,
} from './selectors.js';

// Minimal state factory — selectCountersForDay reads only `plan` and
// `simulatedNow`. No reducer wiring needed.
function mkState(plan, simulatedNow = null) {
  return {
    plan: plan ?? [],
    simulatedNow,
  };
}

// Minimal plan-entry factory aligned with the fields the selector reads.
function mkEntry(over = {}) {
  return {
    key: 'x',
    dateStr: '2026-04-19',
    farmaco: { id: 1 },
    orario: { dose_numero: 1 },
    ora_prevista: '10:00',
    ora_ricalcolata: null,
    stato: 'prevista',
    ...over,
  };
}

// Deterministic "now": 2026-04-19 at 10:00 local → dateStr='2026-04-19',
// minutes = 600. Passed to resolveNow(state, REF) as referenceDate; since
// state.simulatedNow is null, the reference is used verbatim.
const REF = new Date('2026-04-19T10:00:00');

describe('selectPostiNelGiorno (scelta 5 A del 31/12/2026)', () => {
  const dose = (key, numero, ora, extra = {}) => mkEntry({ key, orario: { dose_numero: numero }, ora_prevista: ora, ...extra });

  it('il posto di ogni dose nel suo giorno, per ora e per farmaco', () => {
    // SENTINEL_FO_PIN_SELETTORE_POSTI -- dopo un cambio la 14:00 e la 3, e viene seconda.
    const posti = selectPostiNelGiorno(mkState([
      dose('a', 1, '08:00'), dose('b', 3, '14:00'), dose('c', 2, '20:00'),
      dose('altro', 1, '09:00', { farmaco: { id: 2 } }),
      dose('domani', 1, '08:00', { dateStr: '2026-04-20' }),
    ]));
    expect(Object.fromEntries(posti)).toEqual({
      a: { numero: 1, quante: 3 }, b: { numero: 2, quante: 3 }, c: { numero: 3, quante: 3 },
      altro: { numero: 1, quante: 1 }, domani: { numero: 1, quante: 1 },
    });
  });

  it('una dose spostata oltre mezzanotte conta nel giorno in cui si vede; una senza ora viene ultima', () => {
    const posti = selectPostiNelGiorno(mkState([
      dose('spostata', 3, '23:00', { stato: 'ricalcolata', ora_ricalcolata: '2026-04-20T01:00' }),
      dose('senza', 1, null, { dateStr: '2026-04-20', orario_non_risolvibile: true }),
      dose('domani', 2, '08:00', { dateStr: '2026-04-20' }),
    ]));
    expect(['spostata', 'domani', 'senza'].map((k) => posti.get(k).numero)).toEqual([1, 2, 3]);
  });
});

describe('selectCountersForDay', () => {
  it('returns all zeros / null for an empty plan on the target day', () => {
    const out = selectCountersForDay(mkState([]), '2026-04-19', REF);
    expect(out).toEqual({
      presi: 0,
      saltate: 0,
      sospese: 0,
      inRitardo: 0,
      prossimoIn: null,
      restanti: 0,
    });
  });

  it('counts presi/saltate/sospese only from entries matching dateStr', () => {
    const plan = [
      mkEntry({ key: 'a', stato: 'presa' }),
      mkEntry({ key: 'b', stato: 'saltata' }),
      mkEntry({ key: 'c', stato: 'sospesa' }),
      mkEntry({ key: 'd', stato: 'presa', dateStr: '2026-04-20' }), // other day, ignored
    ];
    const out = selectCountersForDay(mkState(plan), '2026-04-19', REF);
    expect(out.presi).toBe(1);
    expect(out.saltate).toBe(1);
    expect(out.sospese).toBe(1);
    expect(out.restanti).toBe(0);
    expect(out.inRitardo).toBe(0);
  });

  it('flags inRitardo only past TOLLERANZA_MIN (boundary: -15 min is restanti, -16 min is inRitardo)', () => {
    // At REF=10:00 → nowMin=600. Threshold: doseMin < 600 - 15 = 585 → inRitardo.
    const plan = [
      mkEntry({ key: 'a', ora_prevista: '09:45' }), // doseMin=585 → NOT inRitardo
      mkEntry({ key: 'b', ora_prevista: '09:44' }), // doseMin=584 → inRitardo
    ];
    const out = selectCountersForDay(mkState(plan), '2026-04-19', REF);
    expect(out.inRitardo).toBe(1);
    expect(out.restanti).toBe(1);
  });

  it('treats ricalcolata as pending and uses ora_ricalcolata for the temporal check', () => {
    // S2b: ora_ricalcolata in its production form, ISO 'YYYY-MM-DDTHH:MM'
    // (recalc.js since 9-A); the old fixture carried a bare 'HH:MM'. The
    // recalculated 09:30 is late but inside T + n; the planned 10:30 would
    // read "prossima": the check reads the recalculated hour.
    const plan = [
      mkEntry({
        key: 'a', stato: 'ricalcolata',
        ora_prevista: '10:30', ora_ricalcolata: '2026-04-19T09:30',
      }),
      // prevista in the future → restanti
      mkEntry({ key: 'b', stato: 'prevista', ora_prevista: '11:00' }),
    ];
    const out = selectCountersForDay(mkState(plan), '2026-04-19', REF);
    expect(out.inRitardo).toBe(1);
    expect(out.restanti).toBe(1);
  });

  it('scelta 9 A: una ricalcolata conta nel tra X dalla sua ora ricalcolata', () => {
    // SENTINEL_S2B_PIN_CONTATORI_ISO -- before S2b the ISO hour read as NaN,
    // and a recalculated dose was never next nor late.
    const plan = [
      mkEntry({ key: 'a', stato: 'ricalcolata', ora_prevista: '13:00', ora_ricalcolata: '2026-04-19T10:40' }),
    ];
    const out = selectCountersForDay(mkState(plan), '2026-04-19', REF);
    expect(out.prossimoIn).toBe(40);
  });

  it('S2b: una dose oltre T + n non e in ritardo ne restante ne prossima', () => {
    // SENTINEL_S2B_PIN_CONTATORI_DA_REGISTRARE
    const plan = [
      mkEntry({ key: 'a', ora_prevista: '08:59' }), // T + 60 = 09:59 < 10:00: da registrare
      mkEntry({ key: 'b', ora_prevista: '09:01' }), // T + 60 = 10:01: in ritardo
    ];
    const out = selectCountersForDay(mkState(plan), '2026-04-19', REF);
    expect(out.inRitardo).toBe(1);
    expect(out.restanti).toBe(0);
    expect(out.prossimoIn).toBeNull();
  });

  it('S2b: una dose della copia conta fra le restanti, mai in ritardo ne prossima', () => {
    const plan = [
      mkEntry({ key: 'a', ora_prevista: '09:30' }),
      mkEntry({ key: 'b', ora_prevista: '10:20' }),
    ];
    const out = selectCountersForDay({ ...mkState(plan), senzaCollegamento: true }, '2026-04-19', REF);
    expect(out.inRitardo).toBe(0);
    expect(out.restanti).toBe(2);
    expect(out.prossimoIn).toBeNull();
  });

  it('computes prossimoIn as minutes to the earliest pending dose >= nowMin', () => {
    const plan = [
      mkEntry({ key: 'a', stato: 'presa', ora_prevista: '08:00' }),    // taken, skipped
      mkEntry({ key: 'b', stato: 'prevista', ora_prevista: '11:30' }), // +90 min
      mkEntry({ key: 'c', stato: 'prevista', ora_prevista: '14:00' }), // later
    ];
    const out = selectCountersForDay(mkState(plan), '2026-04-19', REF);
    expect(out.prossimoIn).toBe(90);
  });

  it('suppresses temporal fields when dateStr differs from resolved today', () => {
    // Asking for tomorrow's counters while now is 2026-04-19 10:00.
    const plan = [
      mkEntry({ key: 'a', dateStr: '2026-04-20', ora_prevista: '09:00', stato: 'prevista' }),
    ];
    const out = selectCountersForDay(mkState(plan), '2026-04-20', REF);
    expect(out.inRitardo).toBe(0);
    expect(out.prossimoIn).toBeNull();
    expect(out.restanti).toBe(1); // pending still counted, just not classified
  });
});

describe('selectEntryByKey', () => {
  it('returns the matching entry or null (miss / hit / absent plan)', () => {
    const plan = [
      mkEntry({ key: 'a', stato: 'prevista' }),
      mkEntry({ key: 'b', stato: 'presa', ora_prevista: '12:00' }),
    ];
    // Hit.
    const hit = selectEntryByKey(mkState(plan), 'b');
    expect(hit).not.toBeNull();
    expect(hit.key).toBe('b');
    expect(hit.stato).toBe('presa');
    // Miss on a populated plan.
    expect(selectEntryByKey(mkState(plan), 'z')).toBeNull();
    // Empty plan.
    expect(selectEntryByKey(mkState([]), 'a')).toBeNull();
    // Falsy entryKey.
    expect(selectEntryByKey(mkState(plan), '')).toBeNull();
    expect(selectEntryByKey(mkState(plan), null)).toBeNull();
  });
});

// The reminder window: entries planned on the day PLUS entries recalculated
// into it, minus nothing. Pinned as a superset of selectEntriesForDay so the
// fail-safe direction (never fewer deliveries than before) is measurable and
// not merely asserted in a comment.
describe('selectEntriesForEffectiveDay', () => {
  const OGGI = '2026-04-19';

  it('e un soprainsieme di selectEntriesForDay sullo stesso giorno', () => {
    const plan = [
      mkEntry({ key: 'a' }),
      mkEntry({ key: 'b', ora_prevista: '20:00' }),
      mkEntry({ key: 'c', dateStr: '2026-04-20' }),
    ];
    const day = selectEntriesForDay(mkState(plan), OGGI);
    const eff = selectEntriesForEffectiveDay(mkState(plan), OGGI);
    expect(day.map(e => e.key)).toEqual(['a', 'b']);
    for (const e of day) expect(eff).toContain(e);
  });

  it('include la dose di ieri ricalcolata DENTRO il giorno', () => {
    const plan = [
      mkEntry({
        key: 'ieri-oltre-mezzanotte',
        dateStr: '2026-04-18',
        ora_prevista: '22:00',
        ora_ricalcolata: '2026-04-19T07:00',
        stato: 'ricalcolata',
      }),
    ];
    expect(
      selectEntriesForEffectiveDay(mkState(plan), OGGI).map(e => e.key),
    ).toEqual(['ieri-oltre-mezzanotte']);
  });

  it('NON include la dose di ieri rimasta a ieri', () => {
    const plan = [mkEntry({ key: 'ieri', dateStr: '2026-04-18' })];
    expect(selectEntriesForEffectiveDay(mkState(plan), OGGI)).toEqual([]);
  });

  it('include ancora la dose del giorno ricalcolata FUORI, verso domani', () => {
    const plan = [
      mkEntry({
        key: 'oggi-verso-domani',
        ora_prevista: '23:30',
        ora_ricalcolata: '2026-04-20T00:30',
        stato: 'ricalcolata',
      }),
    ];
    expect(
      selectEntriesForEffectiveDay(mkState(plan), OGGI).map(e => e.key),
    ).toEqual(['oggi-verso-domani']);
  });

  it('non duplica la dose ricalcolata dentro il proprio stesso giorno', () => {
    const plan = [
      mkEntry({
        key: 'oggi-oggi',
        ora_prevista: '07:00',
        ora_ricalcolata: '2026-04-19T09:00',
        stato: 'ricalcolata',
      }),
    ];
    expect(selectEntriesForEffectiveDay(mkState(plan), OGGI)).toHaveLength(1);
  });
});

describe('selectPromptEntry', () => {
  it('returns null when state.prompt is absent/null or has no entryKey', () => {
    const plan = [mkEntry({ key: 'a' })];
    // prompt field missing altogether (initial state).
    expect(selectPromptEntry(mkState(plan))).toBeNull();
    // prompt explicitly null (post-dismiss).
    expect(
      selectPromptEntry({ ...mkState(plan), prompt: null })
    ).toBeNull();
    // prompt object present but without entryKey (defensive: malformed payload).
    expect(
      selectPromptEntry({ ...mkState(plan), prompt: { kind: 'gap_recovery' } })
    ).toBeNull();
    // entryKey empty string (falsy gate).
    expect(
      selectPromptEntry({
        ...mkState(plan),
        prompt: { kind: 'gap_recovery', entryKey: '' },
      })
    ).toBeNull();
  });

  it('hydrates via selectEntryByKey: returns the entry on hit, null on stale-key miss', () => {
    const plan = [
      mkEntry({ key: 'a', stato: 'prevista' }),
      mkEntry({ key: 'b', stato: 'ricalcolata', ora_ricalcolata: '11:30' }),
    ];
    // Hit: entryKey matches a plan entry.
    const hit = selectPromptEntry({
      ...mkState(plan),
      prompt: { kind: 'gap_recovery', entryKey: 'b' },
    });
    expect(hit).not.toBeNull();
    expect(hit.key).toBe('b');
    expect(hit.stato).toBe('ricalcolata');
    // Miss: entryKey points to an entry that is not (or no longer) in plan.
    // Robustness: null, not throw.
    expect(
      selectPromptEntry({
        ...mkState(plan),
        prompt: { kind: 'gap_recovery', entryKey: 'ghost' },
      })
    ).toBeNull();
  });
});

// ============================================================
// Profili selectors (Sessione 8b CP3 / AMB-8b.K)
// ============================================================

import {
  selectProfili,
  selectProfiloAttivo,
  selectProfiloById,
} from './selectors.js';

describe('selectProfili / selectProfiloAttivo / selectProfiloById', () => {
  const P1 = {
    id: 1, nome_profilo: 'Standard',
    ora_sveglia: '07:00', ora_colazione: '07:30',
    ora_pranzo: '13:00', ora_cena: '20:30', ora_sonno: '23:30',
    attivo: 1,
  };
  const P2 = {
    id: 2, nome_profilo: 'Nottambulo',
    ora_sveglia: '10:00', ora_colazione: '10:30',
    ora_pranzo: '14:30', ora_cena: '21:30', ora_sonno: '02:00',
    attivo: 0,
  };

  it('selectProfili ritorna state.profili verbatim', () => {
    const state = { profili: [P1, P2] };
    expect(selectProfili(state)).toBe(state.profili);
  });

  it('selectProfiloAttivo ritorna state.profiloAttivo (oggetto o null)', () => {
    expect(selectProfiloAttivo({ profiloAttivo: P1 })).toBe(P1);
    expect(selectProfiloAttivo({ profiloAttivo: null })).toBeNull();
  });

  it('selectProfiloById trova per id, ritorna null su miss', () => {
    const state = { profili: [P1, P2] };
    expect(selectProfiloById(state, 2)).toBe(P2);
    expect(selectProfiloById(state, 999)).toBeNull();
  });
});

// ============================================================
// Farmaci selectors (Sessione 8c-2 CP5 / AMB-8c-2.C)
// ============================================================

import { selectFarmacoById } from './selectors.js';

describe('selectFarmacoById', () => {
  const F1 = { id: 1, nome: 'Pantorc 40mg', attivo: 1 };
  const F2 = { id: 2, nome: 'Ezevast 10mg', attivo: 1 };

  it('trova per id, ritorna null su miss, gestisce state.farmaci assente', () => {
    const state = { farmaci: [F1, F2] };
    expect(selectFarmacoById(state, 2)).toBe(F2);
    expect(selectFarmacoById(state, 999)).toBeNull();
    // Defensive: state.farmaci absent (very-early render).
    expect(selectFarmacoById({}, 1)).toBeNull();
  });
});

// ============================================================
// CP5 v3.0.0 Step 1 — selectDataInizioTerapia (§6.179, Q-S5=2).
// ============================================================

import { selectDataInizioTerapia } from './selectors.js';
import { selectProssimaDose as selectProssimaDoseP3, selectAnchorEntry as selectAnchorEntryP3 } from './selectors.js';

describe('selectDataInizioTerapia (CP5 §6.179)', () => {
  it('ritorna null per lista vuota / state.farmaci assente, picks min su attivi, skip inactive + null data_inizio', () => {
    // Empty list + missing field — both → null.
    expect(selectDataInizioTerapia({ farmaci: [] })).toBeNull();
    expect(selectDataInizioTerapia({})).toBeNull();

    // Single active.
    expect(selectDataInizioTerapia({
      farmaci: [{ id: 1, attivo: 1, data_inizio: '2026-05-05' }],
    })).toBe('2026-05-05');

    // Multiple active → picks lexicographic min (valid for ISO 'YYYY-MM-DD').
    expect(selectDataInizioTerapia({
      farmaci: [
        { id: 1, attivo: 1, data_inizio: '2026-05-10' },
        { id: 2, attivo: 1, data_inizio: '2026-05-05' },
        { id: 3, attivo: 1, data_inizio: '2026-05-15' },
      ],
    })).toBe('2026-05-05');

    // Skip inactive farmaci even if their data_inizio is earlier.
    expect(selectDataInizioTerapia({
      farmaci: [
        { id: 1, attivo: 0, data_inizio: '2025-01-01' },
        { id: 2, attivo: 1, data_inizio: '2026-05-05' },
      ],
    })).toBe('2026-05-05');

    // Skip null data_inizio (migration users defensive guard).
    expect(selectDataInizioTerapia({
      farmaci: [
        { id: 1, attivo: 1, data_inizio: null },
        { id: 2, attivo: 1, data_inizio: '2026-05-05' },
      ],
    })).toBe('2026-05-05');

    // All active but all data_inizio null → null.
    expect(selectDataInizioTerapia({
      farmaci: [{ id: 1, attivo: 1, data_inizio: null }],
    })).toBeNull();
  });
});

// ============================================================
// P3 -- una dose senza orario (orario_non_risolvibile) nei selettori.
// ============================================================
describe('P3 -- dose senza orario nei selettori temporali', () => {
  const orfana = (over = {}) => mkEntry({
    key: 'orfana', ora_prevista: null, ora_ricalcolata: null, orario_non_risolvibile: true, ...over,
  });

  it('selectCountersForDay: conta la dose fra le restanti, mai fra le in ritardo, e non la usa per prossimoIn', () => {
    const plan = [orfana(), mkEntry({ key: 'b', ora_prevista: '10:30' })];
    const out = selectCountersForDay(mkState(plan), '2026-04-19', REF);
    expect(out.restanti).toBe(2);
    expect(out.inRitardo).toBe(0);
    expect(out.prossimoIn).toBe(30);
  });

  it('selectCountersForDay: sola dose senza orario -> restanti 1, prossimoIn null, nessun lancio', () => {
    const out = selectCountersForDay(mkState([orfana()]), '2026-04-19', REF);
    expect(out).toEqual({ presi: 0, saltate: 0, sospese: 0, inRitardo: 0, prossimoIn: null, restanti: 1 });
  });

  it('selectProssimaDose salta la dose senza orario e sceglie quella collocata', () => {
    const b = mkEntry({ key: 'b', ora_prevista: '10:30' });
    expect(selectProssimaDoseP3(mkState([orfana(), b]), REF)).toBe(b);
    expect(selectProssimaDoseP3(mkState([orfana()]), REF)).toBeNull();
  });

  it('selectAnchorEntry non lancia e preferisce una dose collocata; sola orfana -> e lei la ancora', () => {
    const b = mkEntry({ key: 'b', ora_prevista: '10:30' });
    expect(selectAnchorEntryP3(mkState([orfana(), b]), REF)).toBe(b);
    const sola = orfana();
    expect(selectAnchorEntryP3(mkState([sola]), REF)).toBe(sola);
  });
});
