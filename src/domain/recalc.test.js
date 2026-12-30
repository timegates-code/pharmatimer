// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import {
  calcolaRecuperoMax,
  applySospensione,
  applySalto,
  applyAssunzione,
  applyRecupero,
  applyAnnullaAssunzione,
  ricalcolaPianoDaProfilo,
  applyRipristino,
} from './recalc.js';
import { DomainError } from './errors.js';

// ============================================================
// FIXTURES
// ============================================================

/**
 * Build a Farmaco with sensible defaults. Override as needed per test.
 */
function makeFarmaco(overrides = {}) {
  return {
    id: 1,
    nome: 'Test 100mg',
    funzione: 'Test',
    tipo_frequenza: 'fisso',
    intervallo_ore: null,
    intervallo_minimo_ore: null,
    dosi_giornaliere: 1,
    relazione_pasto: 'indifferente',
    dettaglio_pasto: null,
    note: null,
    data_inizio: '2024-01-01',
    data_fine: null,
    attivo: 1,
    ...overrides,
  };
}

/**
 * Build an OrarioBase with defaults.
 */
function makeOrario(farmaco_id, dose_numero, offset_minuti = 0, ancora = 'colazione') {
  return {
    id: farmaco_id * 10 + dose_numero,
    farmaco_id,
    dose_numero,
    offset_minuti,
    ancora_riferimento: ancora,
    descrizione_momento: null,
  };
}

/**
 * Build a PlanEntry directly without going through buildMultiDayPlan.
 * Useful for unit-testing recalc in isolation.
 */
function makeEntry(farmaco, orario, dateStr, ora_prevista, overrides = {}) {
  return {
    key: `${dateStr}-${farmaco.id}-${orario.dose_numero}`,
    dateStr,
    farmaco,
    orario,
    ora_prevista,
    ora_ricalcolata: null,
    ora_ricalcolata_originale: null,
    ora_effettiva: null,
    delta_minuti: null,
    gap_minuti: 0,
    gap_originale: 0,
    recupero_minuti: 0,
    stato: 'prevista',
    dose_prec_saltata: false,
    ...overrides,
  };
}

// ============================================================
// T12 — calcolaRecuperoMax
// ============================================================

describe('T12 — calcolaRecuperoMax', () => {
  it('dovrebbe ritornare 0 per gap 0', () => {
    const f = makeFarmaco();
    expect(calcolaRecuperoMax(f, 0)).toBe(0);
  });

  it('dovrebbe ritornare il gap intero se il farmaco non ha intervallo_minimo_ore', () => {
    const f = makeFarmaco({ intervallo_ore: 8, intervallo_minimo_ore: null });
    expect(calcolaRecuperoMax(f, 60)).toBe(60);
  });

  it('dovrebbe ritornare il gap quando gap < safety (gap=120, safety=240)', () => {
    const f = makeFarmaco({
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
    });
    expect(calcolaRecuperoMax(f, 120)).toBe(120);
  });

  it('dovrebbe ritornare safety quando gap > safety (gap=300, safety=240)', () => {
    const f = makeFarmaco({
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
    });
    expect(calcolaRecuperoMax(f, 300)).toBe(240);
  });

  it('dovrebbe ritornare 0 per gap negativo (anticipo residuo)', () => {
    const f = makeFarmaco({ intervallo_ore: 8, intervallo_minimo_ore: 4 });
    expect(calcolaRecuperoMax(f, -30)).toBe(0);
  });
});

// ============================================================
// T09 — applySospensione non propaga nulla
// ============================================================

describe('T09 — applySospensione', () => {
  let farmaco, orario1, orario2, entry1, entry2, plan;

  beforeEach(() => {
    farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 2,
    });
    orario1 = makeOrario(1, 1);
    orario2 = makeOrario(1, 2);
    entry1 = makeEntry(farmaco, orario1, '2026-04-16', '08:00');
    entry2 = makeEntry(farmaco, orario2, '2026-04-16', '16:00');
    plan = [entry1, entry2];
  });

  it('dovrebbe marcare la dose come sospesa', () => {
    const result = applySospensione(plan, entry1.key);
    const updated = result.plan.find((e) => e.key === entry1.key);
    expect(updated.stato).toBe('sospesa');
  });

  it('dovrebbe lasciare la dose successiva invariata', () => {
    const result = applySospensione(plan, entry1.key);
    const next = result.plan.find((e) => e.key === entry2.key);
    expect(next.stato).toBe('prevista');
    expect(next.gap_minuti).toBe(0);
    expect(next.dose_prec_saltata).toBe(false);
  });

  it('dovrebbe produrre 1 logWrite (solo target) e nessun prompt', () => {
    const result = applySospensione(plan, entry1.key);
    expect(result.logWrites).toHaveLength(1);
    expect(result.logWrites[0].stato).toBe('sospesa');
    expect(result.logWrites[0].farmaco_id).toBe(1);
    expect(result.logWrites[0].dose_numero).toBe(1);
    expect(result.prompt).toBeNull();
  });
});

// ============================================================
// T07 — applySalto intervallo pass-through gap
// ============================================================

describe('T07 — applySalto farmaco a intervallo (pass-through gap)', () => {
  let farmaco, orario1, orario2, entry1, entry2, plan;

  beforeEach(() => {
    farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 2,
    });
    orario1 = makeOrario(1, 1);
    orario2 = makeOrario(1, 2);
    // Dose 1 ALREADY recalculated to 17:00 with gap_minuti=60 (scenario:
    // the preceding dose was taken late and propagated the gap here).
    entry1 = makeEntry(farmaco, orario1, '2026-04-16', '08:00', {
      stato: 'ricalcolata',
      ora_ricalcolata: '2026-04-16T17:00',
      ora_ricalcolata_originale: '2026-04-16T17:00',
      gap_minuti: 60,
      gap_originale: 60,
    });
    entry2 = makeEntry(farmaco, orario2, '2026-04-16', '16:00');
    plan = [entry1, entry2];
  });

  it('dovrebbe marcare la dose target come saltata', () => {
    const result = applySalto(plan, entry1.key);
    const updated = result.plan.find((e) => e.key === entry1.key);
    expect(updated.stato).toBe('saltata');
  });

  it('dovrebbe propagare il gap esistente INVARIATO alla dose N+1 (pass-through)', () => {
    const result = applySalto(plan, entry1.key);
    const next = result.plan.find((e) => e.key === entry2.key);
    expect(next.gap_minuti).toBe(60);
    expect(next.gap_originale).toBe(60);
    expect(next.dose_prec_saltata).toBe(true);
  });

  it('dovrebbe produrre 1 logWrite (solo target; N+1 plan-only, s.6.253) e nessun prompt anche se gap > SOGLIA', () => {
    // SENTINEL_S6253_ANOM2: N+1 patch is plan-only, no N+1 logWrite (ANOM-2).
    const result = applySalto(plan, entry1.key);
    expect(result.logWrites).toHaveLength(1);
    expect(result.logWrites[0].stato).toBe('saltata');
    expect(result.prompt).toBeNull();
  });
});

// ============================================================
// T08 — applySalto farmaco fisso
// ============================================================

describe('T08 — applySalto farmaco fisso', () => {
  let farmaco, orario, entry, plan;

  beforeEach(() => {
    farmaco = makeFarmaco({
      id: 2,
      nome: 'Fixed 50mg',
      tipo_frequenza: 'fisso',
      dosi_giornaliere: 1,
    });
    orario = makeOrario(2, 1);
    entry = makeEntry(farmaco, orario, '2026-04-16', '07:30');
    plan = [entry];
  });

  it('dovrebbe marcare la dose come saltata', () => {
    const result = applySalto(plan, entry.key);
    const updated = result.plan.find((e) => e.key === entry.key);
    expect(updated.stato).toBe('saltata');
  });

  it('dovrebbe produrre 1 logWrite (solo target, nessuna N+1) e nessun prompt', () => {
    const result = applySalto(plan, entry.key);
    expect(result.logWrites).toHaveLength(1);
    expect(result.logWrites[0].stato).toBe('saltata');
    expect(result.prompt).toBeNull();
  });

  it('dovrebbe settare dose_prec_saltata=true su N+1 anche per farmaco fisso (multi-dose)', () => {
    // Edge case: a fixed-schedule farmaco with multiple daily doses (rare).
    // Verifies that the warning flag is propagated even without gap propagation.
    const fissoMulti = makeFarmaco({
      id: 3,
      tipo_frequenza: 'fisso',
      dosi_giornaliere: 2,
    });
    const o1 = makeOrario(3, 1);
    const o2 = makeOrario(3, 2);
    const e1 = makeEntry(fissoMulti, o1, '2026-04-16', '07:30');
    const e2 = makeEntry(fissoMulti, o2, '2026-04-16', '20:30');
    const p = [e1, e2];
    const result = applySalto(p, e1.key);
    const next = result.plan.find((x) => x.key === e2.key);
    expect(next.dose_prec_saltata).toBe(true);
    expect(next.gap_minuti).toBe(0); // no gap propagation for fixed
    expect(result.logWrites).toHaveLength(1); // N+1 plan-only (s.6.253, ANOM-2)
  });
});

// ============================================================
// T03 — applyAssunzione su farmaco fisso (caso base)
// ============================================================

describe('T03 — applyAssunzione su farmaco fisso (caso base)', () => {
  let farmaco, orario, entry, plan;

  beforeEach(() => {
    farmaco = makeFarmaco({
      id: 1,
      nome: 'Fixed 50mg',
      tipo_frequenza: 'fisso',
      dosi_giornaliere: 1,
    });
    orario = makeOrario(1, 1);
    entry = makeEntry(farmaco, orario, '2026-04-16', '07:30');
    plan = [entry];
  });

  it('dovrebbe marcare la dose come presa con ora_effettiva e delta corretti', () => {
    const result = applyAssunzione(plan, {
      entryKey: entry.key,
      dataEffettiva: '2026-04-16',
      oraEffettiva: '07:35',
    });
    const updated = result.plan.find((e) => e.key === entry.key);
    expect(updated.stato).toBe('presa');
    expect(updated.ora_effettiva).toBe('2026-04-16T07:35:00');
    expect(updated.delta_minuti).toBe(5);
  });

  it('dovrebbe produrre 1 logWrite e nessun prompt per farmaco fisso', () => {
    const result = applyAssunzione(plan, {
      entryKey: entry.key,
      dataEffettiva: '2026-04-16',
      oraEffettiva: '07:35',
    });
    expect(result.logWrites).toHaveLength(1);
    expect(result.prompt).toBeNull();
  });
});

// ============================================================
// T04 — applyAssunzione intervallo, ricalcolo dose N+1, prompt
// ============================================================

describe('T04 — applyAssunzione farmaco a intervallo (ricalcolo N+1)', () => {
  let farmaco, orario1, orario2, entry1, entry2, plan;

  beforeEach(() => {
    farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 2,
    });
    orario1 = makeOrario(1, 1);
    orario2 = makeOrario(1, 2);
    entry1 = makeEntry(farmaco, orario1, '2026-04-16', '08:00');
    entry2 = makeEntry(farmaco, orario2, '2026-04-16', '16:00');
    plan = [entry1, entry2];
  });

  it('dovrebbe marcare dose 1 come presa con delta +120', () => {
    const result = applyAssunzione(plan, {
      entryKey: entry1.key,
      dataEffettiva: '2026-04-16',
      oraEffettiva: '10:00',
    });
    const d1 = result.plan.find((e) => e.key === entry1.key);
    expect(d1.stato).toBe('presa');
    expect(d1.delta_minuti).toBe(120);
  });

  it('dovrebbe ricalcolare dose 2 a 18:00 con gap_minuti=120, recupero=0', () => {
    const result = applyAssunzione(plan, {
      entryKey: entry1.key,
      dataEffettiva: '2026-04-16',
      oraEffettiva: '10:00',
    });
    const d2 = result.plan.find((e) => e.key === entry2.key);
    expect(d2.stato).toBe('ricalcolata');
    expect(d2.ora_ricalcolata).toBe('2026-04-16T18:00');
    expect(d2.ora_ricalcolata_originale).toBe('2026-04-16T18:00');
    expect(d2.gap_minuti).toBe(120);
    expect(d2.gap_originale).toBe(120);
    expect(d2.recupero_minuti).toBe(0);
  });

  it('dovrebbe emettere prompt gap_recovery con entryKey di dose 2', () => {
    const result = applyAssunzione(plan, {
      entryKey: entry1.key,
      dataEffettiva: '2026-04-16',
      oraEffettiva: '10:00',
    });
    expect(result.prompt).not.toBeNull();
    expect(result.prompt.kind).toBe('gap_recovery');
    expect(result.prompt.entryKey).toBe(entry2.key);
  });

  it('dovrebbe produrre 2 logWrites (target + N+1 ricalcolata)', () => {
    const result = applyAssunzione(plan, {
      entryKey: entry1.key,
      dataEffettiva: '2026-04-16',
      oraEffettiva: '10:00',
    });
    expect(result.logWrites).toHaveLength(2);
  });
});

// ============================================================
// T05 — applyAssunzione non tocca le dosi prima (decisione 1 del 30/12: una
// dose diventa saltata solo se una persona tocca Saltata). Fino al 30/12 qui
// si pretendeva l'auto-skip.
// ============================================================

describe('T05 — applyAssunzione non segna saltata nessun altra dose', () => {
  let farmaco, orario1, orario2, orario3, entry1, entry2, entry3, plan;

  beforeEach(() => {
    farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 3,
    });
    orario1 = makeOrario(1, 1);
    orario2 = makeOrario(1, 2);
    orario3 = makeOrario(1, 3);
    entry1 = makeEntry(farmaco, orario1, '2026-04-16', '08:00');
    entry2 = makeEntry(farmaco, orario2, '2026-04-16', '16:00');
    entry3 = makeEntry(farmaco, orario3, '2026-04-16', '00:00');
    plan = [entry1, entry2, entry3];
  });

  it('la dose 1, ancora aperta, resta com era', () => {
    const result = applyAssunzione(plan, {
      entryKey: entry2.key,
      dataEffettiva: '2026-04-16',
      oraEffettiva: '16:00',
    });
    expect(result.plan.find((e) => e.key === entry1.key)).toBe(entry1);
  });

  it('dovrebbe marcare dose 2 come presa con delta 0', () => {
    const result = applyAssunzione(plan, {
      entryKey: entry2.key,
      dataEffettiva: '2026-04-16',
      oraEffettiva: '16:00',
    });
    const d2 = result.plan.find((e) => e.key === entry2.key);
    expect(d2.stato).toBe('presa');
    expect(d2.delta_minuti).toBe(0);
  });

  it('scelta 1 A: la dose 3, alle 00:00 dello stesso giorno, viene prima e non si sposta', () => {
    // By number it is the dose after the 16:00; by hour it is sixteen hours
    // before it. Until 2026-12-30 it moved to the midnight that follows.
    const result = applyAssunzione(plan, {
      entryKey: entry2.key,
      dataEffettiva: '2026-04-16',
      oraEffettiva: '16:00',
    });
    expect(result.plan.find((e) => e.key === entry3.key)).toBe(entry3);
  });

  it('una riga sola parte per il Mini, la presa, e nessun prompt', () => {
    const result = applyAssunzione(plan, {
      entryKey: entry2.key,
      dataEffettiva: '2026-04-16',
      oraEffettiva: '16:00',
    });
    expect(result.logWrites.map((l) => `${l.dose_numero}:${l.stato}`)).toEqual(['2:presa']);
    expect(result.prompt).toBeNull();
  });
});

// ============================================================
// Decisione 1 del 30/12, causa 1 della fase 1. Registrare una dose non segna
// saltata nessun'altra dose, ne nel piano ne in cio che parte per il Mini: coi
// numeri in ordine di ora e no, con una dose dopo mezzanotte, toccando una
// dose piu avanti.
// SENTINEL_RA_PIN_NIENTE_SALTATE
// ============================================================
describe('registrare una dose non segna saltata nessun altra dose', () => {
  const D = '2026-12-30';
  const casi = [
    ['numeri in ordine, toccando una dose piu avanti', ['08:00', '14:00', '20:00'], 3, '07:00'],
    ['numeri in ordine, dentro T+n della prima', ['08:00', '08:30'], 2, '08:35'],
    ['numeri non in ordine: la 2 a colazione, la 1 a cena', ['20:00', '08:00'], 2, '08:00'],
    ['la terza dopo mezzanotte, presa alle 00:05', ['08:00', '16:00', '00:00'], 3, '00:05'],
  ];

  for (const tipo of ['fisso', 'intervallo']) {
    it.each(casi)(`${tipo}: %s`, (_nome, ore, doseToccata, hhmm) => {
      const farmaco = makeFarmaco({
        tipo_frequenza: tipo, intervallo_ore: tipo === 'intervallo' ? 8 : null, dosi_giornaliere: ore.length,
      });
      const plan = ore.map((ora, i) => makeEntry(farmaco, makeOrario(1, i + 1), D, ora));
      const target = plan[doseToccata - 1];
      const { plan: dopo, logWrites } = applyAssunzione(plan, {
        entryKey: target.key, dataEffettiva: D, oraEffettiva: hhmm,
        adessoMs: new Date(`${D}T${hhmm}:00`).getTime(), nMin: 60,
      });
      expect(dopo.filter((e) => e.stato === 'saltata')).toEqual([]);
      expect(logWrites.filter((l) => l.stato === 'saltata')).toEqual([]);
      expect(dopo.find((e) => e.key === target.key).stato).toBe('presa');
      expect(dopo.every((e) => e.dose_prec_saltata === false)).toBe(true);
    });
  }
});

// ============================================================
// T06 — applyAssunzione cross-day (dose 1 del giorno dopo)
// ============================================================

describe('T06 — applyAssunzione cross-day', () => {
  let farmaco, o16_d3, o17_d1, e16_d3, e17_d1, plan;

  beforeEach(() => {
    farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 3,
    });
    o16_d3 = makeOrario(1, 3);
    o17_d1 = makeOrario(1, 1);
    // Dose 3 del 2026-04-16 prevista alle 23:00
    e16_d3 = makeEntry(farmaco, o16_d3, '2026-04-16', '23:00');
    // Dose 1 del 2026-04-17 prevista alle 07:00
    e17_d1 = makeEntry(farmaco, o17_d1, '2026-04-17', '07:00');
    plan = [e16_d3, e17_d1];
  });

  it('dovrebbe ricalcolare dose 1 del 17 a 07:30 quando dose 3 del 16 è presa alle 23:30', () => {
    const result = applyAssunzione(plan, {
      entryKey: e16_d3.key,
      dataEffettiva: '2026-04-16',
      oraEffettiva: '23:30',
    });
    const next = result.plan.find((e) => e.key === e17_d1.key);
    expect(next.stato).toBe('ricalcolata');
    expect(next.ora_ricalcolata).toBe('2026-04-17T07:30');
    expect(next.dateStr).toBe('2026-04-17');
  });

  it('dovrebbe settare gap=30 su dose 1 del 17 (delta=+30) e prompt=null (30 non > 30)', () => {
    const result = applyAssunzione(plan, {
      entryKey: e16_d3.key,
      dataEffettiva: '2026-04-16',
      oraEffettiva: '23:30',
    });
    const next = result.plan.find((e) => e.key === e17_d1.key);
    expect(next.gap_minuti).toBe(30);
    expect(result.prompt).toBeNull();
  });
});

// ============================================================
// T10 — applyRecupero (valido + validazioni)
// ============================================================

describe('T10 — applyRecupero', () => {
  let farmaco, orario1, orario2, entryRicalc, entryPrevista, plan;

  beforeEach(() => {
    farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 2,
    });
    orario1 = makeOrario(1, 1);
    orario2 = makeOrario(1, 2);
    // Dose 2 già ricalcolata a 18:00 con gap=120 (scenario post-T04)
    entryRicalc = makeEntry(farmaco, orario2, '2026-04-16', '16:00', {
      stato: 'ricalcolata',
      ora_ricalcolata: '2026-04-16T18:00',
      ora_ricalcolata_originale: '2026-04-16T18:00',
      gap_minuti: 120,
      gap_originale: 120,
      recupero_minuti: 0,
    });
    // Dose 1 in stato prevista (per test di validazione)
    entryPrevista = makeEntry(farmaco, orario1, '2026-04-17', '08:00');
    plan = [entryRicalc, entryPrevista];
  });

  describe('caso valido', () => {
    it('dovrebbe anticipare ora_ricalcolata a 17:00 con recupero=60 e lasciare gap invariato', () => {
      const result = applyRecupero(plan, entryRicalc.key, 60);
      const updated = result.plan.find((e) => e.key === entryRicalc.key);
      expect(updated.ora_ricalcolata).toBe('2026-04-16T17:00');
      expect(updated.recupero_minuti).toBe(60);
      expect(updated.gap_minuti).toBe(120);
      expect(updated.gap_originale).toBe(120);
    });

    it('dovrebbe produrre 1 logWrite e nessun prompt', () => {
      const result = applyRecupero(plan, entryRicalc.key, 60);
      expect(result.logWrites).toHaveLength(1);
      expect(result.prompt).toBeNull();
    });
  });

  describe('validazioni', () => {
    it('dovrebbe sollevare RECUPERO_ECCESSIVO per recupero > max', () => {
      // gap=120, intervallo_minimo=4h → max=min(120, (8-4)*60)=120. 300 > 120.
      expect(() => applyRecupero(plan, entryRicalc.key, 300)).toThrow(DomainError);
      try {
        applyRecupero(plan, entryRicalc.key, 300);
      } catch (e) {
        expect(e.code).toBe('RECUPERO_ECCESSIVO');
      }
    });

    it('dovrebbe sollevare RECUPERO_NEGATIVO per recupero < 0', () => {
      try {
        applyRecupero(plan, entryRicalc.key, -10);
        throw new Error('should have thrown');
      } catch (e) {
        expect(e).toBeInstanceOf(DomainError);
        expect(e.code).toBe('RECUPERO_NEGATIVO');
      }
    });

    it('dovrebbe sollevare RECUPERO_SU_DOSE_NON_RICALCOLATA per dose in stato prevista', () => {
      try {
        applyRecupero(plan, entryPrevista.key, 30);
        throw new Error('should have thrown');
      } catch (e) {
        expect(e).toBeInstanceOf(DomainError);
        expect(e.code).toBe('RECUPERO_SU_DOSE_NON_RICALCOLATA');
      }
    });
  });
});

// ============================================================
// BONUS — Immutabilità del plan in ingresso
// ============================================================

describe('Immutabilità — il plan originale non viene mutato', () => {
  let farmaco, orario1, orario2, entry1, entry2, plan;

  beforeEach(() => {
    farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 2,
    });
    orario1 = makeOrario(1, 1);
    orario2 = makeOrario(1, 2);
    entry1 = makeEntry(farmaco, orario1, '2026-04-16', '08:00');
    entry2 = makeEntry(farmaco, orario2, '2026-04-16', '16:00');
    plan = [entry1, entry2];
  });

  it('applyAssunzione non dovrebbe mutare il plan originale', () => {
    const snapshot = structuredClone(plan);
    applyAssunzione(plan, {
      entryKey: entry1.key,
      dataEffettiva: '2026-04-16',
      oraEffettiva: '10:00',
    });
    expect(plan).toEqual(snapshot);
  });

  it('applySospensione non dovrebbe mutare il plan originale', () => {
    const snapshot = structuredClone(plan);
    applySospensione(plan, entry1.key);
    expect(plan).toEqual(snapshot);
  });

  it('applySalto non dovrebbe mutare il plan originale', () => {
    const snapshot = structuredClone(plan);
    applySalto(plan, entry1.key);
    expect(plan).toEqual(snapshot);
  });

  it('applyRecupero non dovrebbe mutare il plan originale', () => {
    // Serve un plan con una dose ricalcolata per testare applyRecupero.
    const ricalcEntry = makeEntry(farmaco, orario2, '2026-04-16', '16:00', {
      stato: 'ricalcolata',
      ora_ricalcolata: '2026-04-16T18:00',
      ora_ricalcolata_originale: '2026-04-16T18:00',
      gap_minuti: 120,
      gap_originale: 120,
    });
    const testPlan = [entry1, ricalcEntry];
    const snapshot = structuredClone(testPlan);
    applyRecupero(testPlan, ricalcEntry.key, 60);
    expect(testPlan).toEqual(snapshot);
  });
});

// ============================================================
// T11 — applyAnnullaAssunzione ripristina dose e N+1 (post-T04 + recupero)
// ============================================================

describe('T11 — applyAnnullaAssunzione ripristina dose e N+1', () => {
  let farmaco, orario1, orario2, plan, entry1Key, entry2Key;

  beforeEach(() => {
    // Reconstruct the post-T04 + recupero scenario by wiring up the final
    // state directly (avoids chaining through applyAssunzione + applyRecupero).
    farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 2,
    });
    orario1 = makeOrario(1, 1);
    orario2 = makeOrario(1, 2);
    const e1 = makeEntry(farmaco, orario1, '2026-04-16', '08:00', {
      stato: 'presa',
      ora_effettiva: '2026-04-16T10:00:00',
      delta_minuti: 120,
    });
    const e2 = makeEntry(farmaco, orario2, '2026-04-16', '16:00', {
      stato: 'ricalcolata',
      ora_ricalcolata: '2026-04-16T17:00',        // post-recupero 60
      ora_ricalcolata_originale: '2026-04-16T18:00',
      gap_minuti: 120,
      gap_originale: 120,
      recupero_minuti: 60,
    });
    plan = [e1, e2];
    entry1Key = e1.key;
    entry2Key = e2.key;
  });

  it('dovrebbe ripristinare dose 1 a prevista con ora_effettiva e delta azzerati', () => {
    const result = applyAnnullaAssunzione(plan, entry1Key);
    const d1 = result.plan.find((e) => e.key === entry1Key);
    expect(d1.stato).toBe('prevista');
    expect(d1.ora_effettiva).toBeNull();
    expect(d1.delta_minuti).toBeNull();
  });

  it('dovrebbe azzerare tutti i campi di ricalcolo su dose 2 e riportarla a prevista', () => {
    const result = applyAnnullaAssunzione(plan, entry1Key);
    const d2 = result.plan.find((e) => e.key === entry2Key);
    expect(d2.stato).toBe('prevista');
    expect(d2.ora_ricalcolata).toBeNull();
    expect(d2.ora_ricalcolata_originale).toBeNull();
    expect(d2.gap_minuti).toBe(0);
    expect(d2.gap_originale).toBe(0);
    expect(d2.recupero_minuti).toBe(0);
    expect(d2.dose_prec_saltata).toBe(false);
  });

  it('dovrebbe produrre 2 logWrites (target + N+1) e nessun prompt', () => {
    const result = applyAnnullaAssunzione(plan, entry1Key);
    expect(result.logWrites).toHaveLength(2);
    expect(result.prompt).toBeNull();
  });
});

// ============================================================
// CP3 bonus — applyAnnullaAssunzione NON tocca N+1 se non 'ricalcolata'
// ============================================================

describe('applyAnnullaAssunzione su farmaco fisso (nessuna N+1 da ripristinare)', () => {
  it('dovrebbe ripristinare solo la dose target (1 logWrite)', () => {
    const farmaco = makeFarmaco({
      id: 2,
      tipo_frequenza: 'fisso',
      dosi_giornaliere: 1,
    });
    const orario = makeOrario(2, 1);
    const entry = makeEntry(farmaco, orario, '2026-04-16', '07:30', {
      stato: 'presa',
      ora_effettiva: '2026-04-16T07:35:00',
      delta_minuti: 5,
    });
    const plan = [entry];
    const result = applyAnnullaAssunzione(plan, entry.key);
    const updated = result.plan.find((e) => e.key === entry.key);
    expect(updated.stato).toBe('prevista');
    expect(updated.ora_effettiva).toBeNull();
    expect(updated.delta_minuti).toBeNull();
    expect(result.logWrites).toHaveLength(1);
    expect(result.prompt).toBeNull();
  });
});

// ============================================================
// Sessione 7d-2 CP4 — applyAnnullaAssunzione guard DOWNSTREAM_USER_EDITS (§6.61)
// ============================================================

describe('applyAnnullaAssunzione guard DOWNSTREAM_USER_EDITS', () => {
  let farmaco, orario1, orario2, plan, entry1Key, entry2Key;

  beforeEach(() => {
    farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 2,
    });
    orario1 = makeOrario(1, 1);
    orario2 = makeOrario(1, 2);
    const e1 = makeEntry(farmaco, orario1, '2026-04-16', '08:00', {
      stato: 'presa',
      ora_effettiva: '2026-04-16T10:00:00',
      delta_minuti: 120,
    });
    const e2 = makeEntry(farmaco, orario2, '2026-04-16', '16:00', {});
    plan = [e1, e2];
    entry1Key = e1.key;
    entry2Key = e2.key;
  });

  it('solleva DomainError se N+1 e in stato presa', () => {
    const patched = plan.map((e) =>
      e.key === entry2Key
        ? {
            ...e,
            stato: 'presa',
            ora_effettiva: '2026-04-16T18:00:00',
            delta_minuti: 0,
          }
        : e
    );
    expect(() => applyAnnullaAssunzione(patched, entry1Key)).toThrow(DomainError);
    try {
      applyAnnullaAssunzione(patched, entry1Key);
    } catch (err) {
      expect(err.code).toBe('DOWNSTREAM_USER_EDITS');
    }
  });

  it('solleva DomainError se N+1 e in stato sospesa', () => {
    const patched = plan.map((e) =>
      e.key === entry2Key ? { ...e, stato: 'sospesa' } : e
    );
    expect(() => applyAnnullaAssunzione(patched, entry1Key)).toThrow(DomainError);
    try {
      applyAnnullaAssunzione(patched, entry1Key);
    } catch (err) {
      expect(err.code).toBe('DOWNSTREAM_USER_EDITS');
    }
  });
});

// ============================================================
// ricalcolaPianoDaProfilo — fixtures + tests (AMB-3)
// ============================================================

const profiloNottambulo = {
  id: 2,
  nome_profilo: 'Nottambulo',
  ora_sveglia: '10:00',
  ora_colazione: '10:30',
  ora_pranzo: '14:30',
  ora_cena: '21:30',
  ora_sonno: '02:00',
  attivo: 0,
};

describe('ricalcolaPianoDaProfilo — ricalcolo ora_prevista base', () => {
  it('dovrebbe ricalcolare ora_prevista da Standard a Nottambulo per entry prevista', () => {
    const farmaco = makeFarmaco({ id: 1 });
    const orario = makeOrario(1, 1, 0, 'colazione'); // offset 0, anchor colazione
    const entry = makeEntry(farmaco, orario, '2026-04-16', '07:30');
    const plan = [entry];
    const newPlan = ricalcolaPianoDaProfilo(plan, profiloNottambulo);
    expect(newPlan[0].ora_prevista).toBe('10:30');
    expect(newPlan[0].stato).toBe('prevista');
  });
});

describe('ricalcolaPianoDaProfilo — invariante delta storico (AMB-3 #1)', () => {
  it('dovrebbe aggiornare ora_prevista ma lasciare ora_effettiva e delta invariati su entry presa', () => {
    const farmaco = makeFarmaco({ id: 1 });
    const orario = makeOrario(1, 1, 0, 'colazione'); // colazione offset 0 → 07:30 std, 10:30 nottambulo
    const entry = makeEntry(farmaco, orario, '2026-04-16', '07:30', {
      stato: 'presa',
      ora_effettiva: '2026-04-16T07:35:00',
      delta_minuti: 5,
    });
    const plan = [entry];
    const newPlan = ricalcolaPianoDaProfilo(plan, profiloNottambulo);
    const updated = newPlan[0];
    expect(updated.ora_prevista).toBe('10:30');
    expect(updated.ora_effettiva).toBe('2026-04-16T07:35:00');
    expect(updated.delta_minuti).toBe(5);
    expect(updated.stato).toBe('presa');
  });
});

describe('ricalcolaPianoDaProfilo — invariante reset su ricalcolata (AMB-3 #2)', () => {
  it('dovrebbe resettare una entry ricalcolata a prevista azzerando tutti i campi di ricalcolo', () => {
    const farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 2,
    });
    const orario = makeOrario(1, 2, 0, 'cena'); // cena → 20:30 std, 21:30 nottambulo
    const entry = makeEntry(farmaco, orario, '2026-04-16', '20:30', {
      stato: 'ricalcolata',
      ora_ricalcolata: '2026-04-16T18:00',
      ora_ricalcolata_originale: '2026-04-16T18:00',
      gap_minuti: 120,
      gap_originale: 120,
      recupero_minuti: 60,
      dose_prec_saltata: true,
    });
    const plan = [entry];
    const newPlan = ricalcolaPianoDaProfilo(plan, profiloNottambulo);
    const updated = newPlan[0];
    expect(updated.stato).toBe('prevista');
    expect(updated.ora_prevista).toBe('21:30');
    expect(updated.ora_ricalcolata).toBeNull();
    expect(updated.ora_ricalcolata_originale).toBeNull();
    expect(updated.gap_minuti).toBe(0);
    expect(updated.gap_originale).toBe(0);
    expect(updated.recupero_minuti).toBe(0);
    expect(updated.dose_prec_saltata).toBe(false);
  });
});

describe('ricalcolaPianoDaProfilo — non muta il plan originale', () => {
  it('dovrebbe lasciare invariato il plan in ingresso', () => {
    const farmaco = makeFarmaco({ id: 1 });
    const orario = makeOrario(1, 1, 0, 'colazione');
    const entry = makeEntry(farmaco, orario, '2026-04-16', '07:30', {
      stato: 'presa',
      ora_effettiva: '2026-04-16T07:35:00',
      delta_minuti: 5,
    });
    const plan = [entry];
    const snapshot = structuredClone(plan);
    ricalcolaPianoDaProfilo(plan, profiloNottambulo);
    expect(plan).toEqual(snapshot);
  });
});

// ============================================================
// CP4 — Copertura branch residui
// ============================================================

describe('CP4 — branch coverage', () => {
  it('decisione 1 del 30/12: la presa delle 00:00 non cancella le dosi del giorno che comincia, nemmeno una ricalcolata', () => {
    const farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 3,
    });
    const o1 = makeOrario(1, 1);
    const o2 = makeOrario(1, 2);
    const o3 = makeOrario(1, 3);
    // Dose 1 'ricalcolata' (scenario: una catena era già in corso).
    const e1 = makeEntry(farmaco, o1, '2026-04-16', '08:00', {
      stato: 'ricalcolata',
      ora_ricalcolata: '2026-04-16T09:00',
      ora_ricalcolata_originale: '2026-04-16T09:00',
      gap_minuti: 60,
      gap_originale: 60,
    });
    const e2 = makeEntry(farmaco, o2, '2026-04-16', '16:00');
    const e3 = makeEntry(farmaco, o3, '2026-04-16', '00:00');
    const plan = [e1, e2, e3];
    // The 00:00 comes before both by hour: they are still to come.
    const result = applyAssunzione(plan, {
      entryKey: e3.key,
      dataEffettiva: '2026-04-16',
      oraEffettiva: '00:00',
    });
    expect(result.plan.find((e) => e.key === e1.key)).toBe(e1);
    expect(result.plan.find((e) => e.key === e2.key)).toBe(e2);
  });

  it('applyRecupero dovrebbe usare ora_ricalcolata se ora_ricalcolata_originale è null', () => {
    const farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 2,
    });
    const orario = makeOrario(1, 2);
    // ora_ricalcolata_originale null, solo ora_ricalcolata valorizzato.
    const entry = makeEntry(farmaco, orario, '2026-04-16', '16:00', {
      stato: 'ricalcolata',
      ora_ricalcolata: '2026-04-16T18:00',
      ora_ricalcolata_originale: null,
      gap_minuti: 60,
      gap_originale: 60,
    });
    const plan = [entry];
    const result = applyRecupero(plan, entry.key, 30);
    const updated = result.plan.find((e) => e.key === entry.key);
    // 18:00 - 30min = 17:30 (fallback su ora_ricalcolata)
    expect(updated.ora_ricalcolata).toBe('2026-04-16T17:30');
    expect(updated.recupero_minuti).toBe(30);
  });

  it('applyAnnullaAssunzione dovrebbe ripristinare target a ricalcolata se aveva ora_ricalcolata', () => {
    const farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 2,
    });
    const orario = makeOrario(1, 2);
    // Target era ricalcolata e poi presa: ora_ricalcolata persiste sul campo.
    const entry = makeEntry(farmaco, orario, '2026-04-16', '16:00', {
      stato: 'presa',
      ora_effettiva: '2026-04-16T18:00:00',
      delta_minuti: 0,
      ora_ricalcolata: '2026-04-16T18:00',
      ora_ricalcolata_originale: '2026-04-16T18:00',
      gap_minuti: 0,
      gap_originale: 0,
    });
    const plan = [entry];
    const result = applyAnnullaAssunzione(plan, entry.key);
    const updated = result.plan.find((e) => e.key === entry.key);
    // Ramo 'ricalcolata': ora_ricalcolata non-null sul target al momento dell'undo.
    expect(updated.stato).toBe('ricalcolata');
    expect(updated.ora_effettiva).toBeNull();
    expect(updated.delta_minuti).toBeNull();
  });
});

// ============================================================
// T13 — applyRipristino (Sessione 5a)
// ============================================================

describe('T13 — applyRipristino: sospesa → attiva', () => {
  let farmaco, orario1, orario2, entry1, entry2, plan;

  beforeEach(() => {
    farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 2,
    });
    orario1 = makeOrario(1, 1);
    orario2 = makeOrario(1, 2);
    entry1 = makeEntry(farmaco, orario1, '2026-04-16', '08:00', {
      stato: 'sospesa',
    });
    entry2 = makeEntry(farmaco, orario2, '2026-04-16', '16:00');
    plan = [entry1, entry2];
  });

  it('dovrebbe ripristinare target a prevista se ora_ricalcolata è null', () => {
    const result = applyRipristino(plan, entry1.key, 'attiva');
    const updated = result.plan.find((e) => e.key === entry1.key);
    expect(updated.stato).toBe('prevista');
  });

  it('dovrebbe ripristinare target a ricalcolata se ora_ricalcolata è valorizzata', () => {
    const planRic = [
      { ...entry1, stato: 'sospesa', ora_ricalcolata: '2026-04-16T09:00', ora_ricalcolata_originale: '2026-04-16T09:00', gap_minuti: 60 },
      entry2,
    ];
    const result = applyRipristino(planRic, entry1.key, 'attiva');
    const updated = result.plan.find((e) => e.key === entry1.key);
    expect(updated.stato).toBe('ricalcolata');
    expect(updated.ora_ricalcolata).toBe('2026-04-16T09:00');
    expect(updated.gap_minuti).toBe(60);
  });

  it('non dovrebbe toccare la dose N+1', () => {
    const result = applyRipristino(plan, entry1.key, 'attiva');
    const next = result.plan.find((e) => e.key === entry2.key);
    expect(next.stato).toBe('prevista');
    expect(next.gap_minuti).toBe(0);
    expect(next.dose_prec_saltata).toBe(false);
  });

  it('dovrebbe produrre 1 logWrite e nessun prompt', () => {
    const result = applyRipristino(plan, entry1.key, 'attiva');
    expect(result.logWrites).toHaveLength(1);
    expect(result.logWrites[0].stato).toBe('prevista');
    expect(result.prompt).toBeNull();
  });
});

describe('T13 — applyRipristino: saltata → sospesa (intervallo con rollback)', () => {
  let farmaco, orario1, orario2, entry1, entry2, plan;

  beforeEach(() => {
    // Scenario: target (dose 1) saltata con pass-through gap=60 verso N+1 (dose 2).
    farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 2,
    });
    orario1 = makeOrario(1, 1);
    orario2 = makeOrario(1, 2);
    entry1 = makeEntry(farmaco, orario1, '2026-04-16', '08:00', {
      stato: 'saltata',
      gap_minuti: 60,
      gap_originale: 60,
    });
    entry2 = makeEntry(farmaco, orario2, '2026-04-16', '16:00', {
      stato: 'prevista',
      gap_minuti: 60,           // ricevuto dal pass-through di applySalto
      gap_originale: 60,
      dose_prec_saltata: true,  // marker del pass-through
    });
    plan = [entry1, entry2];
  });

  it('dovrebbe cambiare stato target a sospesa', () => {
    const result = applyRipristino(plan, entry1.key, 'sospesa');
    const updated = result.plan.find((e) => e.key === entry1.key);
    expect(updated.stato).toBe('sospesa');
  });

  it('dovrebbe rollback N+1: gap=0, gap_originale=0, dose_prec_saltata=false', () => {
    const result = applyRipristino(plan, entry1.key, 'sospesa');
    const next = result.plan.find((e) => e.key === entry2.key);
    expect(next.gap_minuti).toBe(0);
    expect(next.gap_originale).toBe(0);
    expect(next.dose_prec_saltata).toBe(false);
    expect(next.stato).toBe('prevista');
  });

  it('dovrebbe produrre 1 logWrite (solo target; N+1 rollback plan-only, s.6.260)', () => {
    // SENTINEL_S6260_RIPRISTINO_N1: N+1 rollback plan-only, nessun logWrite N+1.
    const result = applyRipristino(plan, entry1.key, 'sospesa');
    expect(result.logWrites).toHaveLength(1);
    expect(result.logWrites[0].stato).toBe('sospesa');
    expect(result.prompt).toBeNull();
  });

  it('s.6.260: rollback N+1 applicato al plan MA logWrites resta 1', () => {
    // Ancora combinata, simmetrica a SENTINEL_S6253_ANOM2 (applySalto):
    // il rollback N+1 e nel result.plan ma NON produce logWrite.
    const result = applyRipristino(plan, entry1.key, 'sospesa');
    const next = result.plan.find((e) => e.key === entry2.key);
    expect(next.dose_prec_saltata).toBe(false);
    expect(next.gap_minuti).toBe(0);
    expect(result.logWrites).toHaveLength(1);
  });
});

describe('T13 — applyRipristino: saltata → attiva (con rollback)', () => {
  let farmaco, orario1, orario2, entry1, entry2, plan;

  beforeEach(() => {
    farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 2,
    });
    orario1 = makeOrario(1, 1);
    orario2 = makeOrario(1, 2);
    entry1 = makeEntry(farmaco, orario1, '2026-04-16', '08:00', {
      stato: 'saltata',
    });
    entry2 = makeEntry(farmaco, orario2, '2026-04-16', '16:00', {
      stato: 'prevista',
      gap_minuti: 0,
      dose_prec_saltata: true,
    });
    plan = [entry1, entry2];
  });

  it('dovrebbe ripristinare target a prevista e fare rollback N+1 plan-only (s.6.260)', () => {
    // SENTINEL_S6260_RIPRISTINO_N1: N+1 rollback nel plan, nessun logWrite N+1.
    const result = applyRipristino(plan, entry1.key, 'attiva');
    const target = result.plan.find((e) => e.key === entry1.key);
    const next = result.plan.find((e) => e.key === entry2.key);
    expect(target.stato).toBe('prevista');
    expect(next.dose_prec_saltata).toBe(false);
    expect(result.logWrites).toHaveLength(1);
  });
});

describe('T13 — applyRipristino: rollback conservativo (N+1 non eleggibile)', () => {
  let farmaco, orario1, orario2;

  beforeEach(() => {
    farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 2,
    });
    orario1 = makeOrario(1, 1);
    orario2 = makeOrario(1, 2);
  });

  it('non dovrebbe toccare N+1 se N+1.stato !== prevista (es. presa)', () => {
    const e1 = makeEntry(farmaco, orario1, '2026-04-16', '08:00', { stato: 'saltata' });
    const e2 = makeEntry(farmaco, orario2, '2026-04-16', '16:00', {
      stato: 'presa',
      ora_effettiva: '2026-04-16T16:00:00',
      delta_minuti: 0,
      dose_prec_saltata: true,
    });
    const p = [e1, e2];
    const result = applyRipristino(p, e1.key, 'sospesa');
    const next = result.plan.find((e) => e.key === e2.key);
    expect(next.stato).toBe('presa');
    expect(next.dose_prec_saltata).toBe(true); // non toccato
    expect(result.logWrites).toHaveLength(1);
  });

  it('non dovrebbe toccare N+1 se dose_prec_saltata === false', () => {
    const e1 = makeEntry(farmaco, orario1, '2026-04-16', '08:00', { stato: 'saltata' });
    const e2 = makeEntry(farmaco, orario2, '2026-04-16', '16:00', {
      stato: 'prevista',
      dose_prec_saltata: false,  // marker assente
    });
    const p = [e1, e2];
    const result = applyRipristino(p, e1.key, 'sospesa');
    expect(result.logWrites).toHaveLength(1);
  });

  it('non dovrebbe toccare N+1 quando target era sospesa (no propagazione da rollback)', () => {
    const e1 = makeEntry(farmaco, orario1, '2026-04-16', '08:00', { stato: 'sospesa' });
    const e2 = makeEntry(farmaco, orario2, '2026-04-16', '16:00', {
      stato: 'prevista',
      dose_prec_saltata: true, // marker spurio: sospesa non doveva averlo messo, ma rollback non deve rimuoverlo
    });
    const p = [e1, e2];
    const result = applyRipristino(p, e1.key, 'attiva');
    const next = result.plan.find((e) => e.key === e2.key);
    expect(next.dose_prec_saltata).toBe(true); // non toccato: ripristino da sospesa non fa rollback
    expect(result.logWrites).toHaveLength(1);
  });
});

describe('T13 — applyRipristino: validazioni', () => {
  let farmaco, orario, plan;

  beforeEach(() => {
    farmaco = makeFarmaco({ id: 1 });
    orario = makeOrario(1, 1);
  });

  it('RIPRISTINO_STATO_INVALIDO: target in stato prevista', () => {
    const entry = makeEntry(farmaco, orario, '2026-04-16', '07:30', { stato: 'prevista' });
    plan = [entry];
    try {
      applyRipristino(plan, entry.key, 'attiva');
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect(e.code).toBe('RIPRISTINO_STATO_INVALIDO');
    }
  });

  it('RIPRISTINO_STATO_INVALIDO: target in stato presa', () => {
    const entry = makeEntry(farmaco, orario, '2026-04-16', '07:30', { stato: 'presa' });
    plan = [entry];
    expect(() => applyRipristino(plan, entry.key, 'attiva')).toThrow(DomainError);
  });

  it('RIPRISTINO_TARGET_INVALIDO: to non valido', () => {
    const entry = makeEntry(farmaco, orario, '2026-04-16', '07:30', { stato: 'saltata' });
    plan = [entry];
    try {
      applyRipristino(plan, entry.key, 'invalid');
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect(e.code).toBe('RIPRISTINO_TARGET_INVALIDO');
    }
  });

  it('RIPRISTINO_NOOP: sospesa → sospesa', () => {
    const entry = makeEntry(farmaco, orario, '2026-04-16', '07:30', { stato: 'sospesa' });
    plan = [entry];
    try {
      applyRipristino(plan, entry.key, 'sospesa');
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect(e.code).toBe('RIPRISTINO_NOOP');
    }
  });
});

describe('T13 — applyRipristino: immutabilità', () => {
  it('non dovrebbe mutare il plan originale', () => {
    const farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 2,
    });
    const o1 = makeOrario(1, 1);
    const o2 = makeOrario(1, 2);
    const e1 = makeEntry(farmaco, o1, '2026-04-16', '08:00', { stato: 'saltata', gap_minuti: 60 });
    const e2 = makeEntry(farmaco, o2, '2026-04-16', '16:00', {
      gap_minuti: 60, gap_originale: 60, dose_prec_saltata: true,
    });
    const plan = [e1, e2];
    const snapshot = structuredClone(plan);
    applyRipristino(plan, e1.key, 'sospesa');
    expect(plan).toEqual(snapshot);
  });
});

// ============================================================
// CP3 §6.115b — recalc ISO propagation cross-midnight (Sessione 9-A)
// ============================================================

describe('CP3 §6.115b — recalc cross-midnight ISO propagation (Sessione 9-A)', () => {
  let farmaco;

  beforeEach(() => {
    farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 3,
    });
  });

  it('applyAssunzione: dose 8h presa alle 23:00 il 26 → N+1 ricalcolata 2026-04-27T07:00', () => {
    // Setup: dose 1 il 26/4 alle 23:00 + dose 1 il 27/4 alle 07:00 (cross-day pattern T06).
    const e26 = makeEntry(farmaco, makeOrario(1, 1), '2026-04-26', '23:00');
    const e27 = makeEntry(farmaco, makeOrario(1, 1), '2026-04-27', '07:00');
    const plan = [e26, e27];
    const result = applyAssunzione(plan, {
      entryKey: e26.key,
      dataEffettiva: '2026-04-26',
      oraEffettiva: '23:00',
    });
    const next = result.plan.find((e) => e.key === e27.key);
    expect(next.stato).toBe('ricalcolata');
    expect(next.ora_ricalcolata).toBe('2026-04-27T07:00');
    expect(next.ora_ricalcolata_originale).toBe('2026-04-27T07:00');
    // Entry's own dateStr resta 2026-04-27 (entry pre-allocata): solo ora_ricalcolata e ISO.
    expect(next.dateStr).toBe('2026-04-27');
  });

  it('applySalto: pass-through preserva ora_ricalcolata ISO cross-midnight su target saltata', () => {
    // Setup: target gia 'ricalcolata' con ora_ricalcolata cross-midnight (es. 2026-04-27T07:00).
    const target = makeEntry(farmaco, makeOrario(1, 1), '2026-04-26', '23:00', {
      stato: 'ricalcolata',
      ora_ricalcolata: '2026-04-27T07:00',
      ora_ricalcolata_originale: '2026-04-27T07:00',
      gap_minuti: 60,
      gap_originale: 60,
    });
    const next = makeEntry(farmaco, makeOrario(1, 2), '2026-04-26', '07:00');
    const plan = [target, next];
    const result = applySalto(plan, target.key);
    // Target diventa saltata, ma la sua ora_ricalcolata (fatto storico) resta ISO invariata.
    const updatedTarget = result.plan.find((e) => e.key === target.key);
    expect(updatedTarget.stato).toBe('saltata');
    expect(updatedTarget.ora_ricalcolata).toBe('2026-04-27T07:00');
    // Il log scritto per target preserva la stringa ISO.
    const targetLog = result.logWrites.find(
      (l) => l.farmaco_id === 1 && l.dose_numero === 1 && l.data === '2026-04-26'
    );
    expect(targetLog.ora_ricalcolata).toBe('2026-04-27T07:00');
  });

  it('applyRecupero: 60min su ora_ricalcolata=2026-04-27T07:00 → 2026-04-27T06:00', () => {
    const target = makeEntry(farmaco, makeOrario(1, 1), '2026-04-27', '07:00', {
      stato: 'ricalcolata',
      ora_ricalcolata: '2026-04-27T07:00',
      ora_ricalcolata_originale: '2026-04-27T07:00',
      gap_minuti: 120,
      gap_originale: 120,
    });
    const plan = [target];
    const result = applyRecupero(plan, target.key, 60);
    const updated = result.plan.find((e) => e.key === target.key);
    expect(updated.ora_ricalcolata).toBe('2026-04-27T06:00');
    expect(updated.recupero_minuti).toBe(60);
  });

  it('decisione 1 del 30/12: una dose ricalcolata oltre la mezzanotte resta com era quando se ne registra un altra', () => {
    // Scenario: dose 1 era 'ricalcolata' con ora_ricalcolata cross-midnight (2026-04-27T05:00,
    // venuta da una catena precedente). La dose 2 si prende alle 16:00: la 1 deve ancora venire.
    const e1 = makeEntry(farmaco, makeOrario(1, 1), '2026-04-26', '08:00', {
      stato: 'ricalcolata',
      ora_ricalcolata: '2026-04-27T05:00',
      ora_ricalcolata_originale: '2026-04-27T05:00',
      gap_minuti: 60,
      gap_originale: 60,
    });
    const e2 = makeEntry(farmaco, makeOrario(1, 2), '2026-04-26', '16:00');
    const plan = [e1, e2];
    const result = applyAssunzione(plan, {
      entryKey: e2.key,
      dataEffettiva: '2026-04-26',
      oraEffettiva: '16:00',
    });
    expect(result.plan.find((e) => e.key === e1.key)).toBe(e1);
    expect(result.logWrites.map((l) => `${l.dose_numero}:${l.stato}`)).toEqual(['2:presa']);
  });
});


// ============================================================
// BUG-n (par.22.141) -- applyAssunzione su dose gia 'ricalcolata' (no NaN)
// Step 2 passava ora_ricalcolata (ISO completo) a calcolaDelta come HH:MM
// -> 'YYYY-MM-DDT<ISO>:00' -> Invalid Date -> delta=NaN. Nessun test
// pre-esistente prendeva una dose con ora_ricalcolata != null. Prerequisito
// P3 round-trip lato client.
// ============================================================

describe('BUG-n -- applyAssunzione su dose gia ricalcolata (no NaN)', () => {
  let farmaco, orario1, orario2;

  beforeEach(() => {
    farmaco = makeFarmaco({
      id: 1,
      tipo_frequenza: 'intervallo',
      intervallo_ore: 8,
      intervallo_minimo_ore: 4,
      dosi_giornaliere: 2,
    });
    orario1 = makeOrario(1, 1);
    orario2 = makeOrario(1, 2);
  });

  it('same-day: dose ricalcolata a 18:00 presa alle 18:05 -> delta +5 (non NaN)', () => {
    const e1 = makeEntry(farmaco, orario1, '2026-04-16', '08:00', {
      stato: 'presa',
      ora_effettiva: '2026-04-16T10:00:00',
      delta_minuti: 120,
    });
    const e2 = makeEntry(farmaco, orario2, '2026-04-16', '16:00', {
      stato: 'ricalcolata',
      ora_ricalcolata: '2026-04-16T18:00',
      ora_ricalcolata_originale: '2026-04-16T18:00',
      gap_minuti: 120,
      gap_originale: 120,
    });
    const result = applyAssunzione([e1, e2], {
      entryKey: e2.key,
      dataEffettiva: '2026-04-16',
      oraEffettiva: '18:05',
    });
    const d2 = result.plan.find((e) => e.key === e2.key);
    expect(d2.stato).toBe('presa');
    expect(Number.isNaN(d2.delta_minuti)).toBe(false);
    expect(d2.delta_minuti).toBe(5);
  });

  it('cross-midnight: dose ricalcolata 2026-04-27T07:00 presa alle 07:10 del 27 -> delta +10', () => {
    const e1 = makeEntry(farmaco, makeOrario(1, 1), '2026-04-26', '23:00', {
      stato: 'presa',
      ora_effettiva: '2026-04-26T23:00:00',
      delta_minuti: 0,
    });
    const e2 = makeEntry(farmaco, makeOrario(1, 1), '2026-04-27', '07:00', {
      stato: 'ricalcolata',
      ora_ricalcolata: '2026-04-27T07:00',
      ora_ricalcolata_originale: '2026-04-27T07:00',
      gap_minuti: 0,
      gap_originale: 0,
    });
    const result = applyAssunzione([e1, e2], {
      entryKey: e2.key,
      dataEffettiva: '2026-04-27',
      oraEffettiva: '07:10',
    });
    const d2 = result.plan.find((e) => e.key === e2.key);
    expect(d2.stato).toBe('presa');
    expect(d2.delta_minuti).toBe(10);
  });

  it('round-trip P3: dose1 in ritardo -> dose2 ricalcolata -> presa dose2 -> delta +30 (no NaN)', () => {
    const e1 = makeEntry(farmaco, orario1, '2026-04-16', '08:00');
    const e2 = makeEntry(farmaco, orario2, '2026-04-16', '16:00');
    const r1 = applyAssunzione([e1, e2], {
      entryKey: e1.key,
      dataEffettiva: '2026-04-16',
      oraEffettiva: '10:00',
    });
    const d2recalc = r1.plan.find((e) => e.key === e2.key);
    expect(d2recalc.stato).toBe('ricalcolata');
    expect(d2recalc.ora_ricalcolata).toBe('2026-04-16T18:00');
    const r2 = applyAssunzione(r1.plan, {
      entryKey: e2.key,
      dataEffettiva: '2026-04-16',
      oraEffettiva: '18:30',
    });
    const d2presa = r2.plan.find((e) => e.key === e2.key);
    expect(d2presa.stato).toBe('presa');
    expect(Number.isNaN(d2presa.delta_minuti)).toBe(false);
    expect(d2presa.delta_minuti).toBe(30);
  });
});


// ============================================================
// F14 Blocco 2 (par.22.150) — fisso_date / lista piatta
// Guard cross-data in findNextDose: una dose datata (data_specifica != null) non
// ha successore cross-day -> nessun dose_prec_saltata fra date scollegate.
// Same-day resta attivo. Modello LISTA PIATTA, NON Pattern S.
// ============================================================

describe('F14 fisso_date — lista piatta (guard cross-data findNextDose)', () => {
  function makeOrarioDatato(farmaco_id, dose_numero, offset_minuti, data_specifica) {
    return { ...makeOrario(farmaco_id, dose_numero, offset_minuti), data_specifica };
  }

  it('E — salto puntuale 25 -> 27: la dose del 27 NON riceve dose_prec_saltata (no cross-data)', () => {
    const farmaco = makeFarmaco({ id: 54, tipo_frequenza: 'fisso_date', dosi_giornaliere: 1 });
    const o25 = makeOrarioDatato(54, 1, 480, '2026-06-25');
    const o27 = makeOrarioDatato(54, 1, 540, '2026-06-27');
    const e25 = makeEntry(farmaco, o25, '2026-06-25', '08:00');
    const e27 = makeEntry(farmaco, o27, '2026-06-27', '09:00');
    const plan = [e25, e27];
    const result = applySalto(plan, e25.key);
    const target = result.plan.find((e) => e.key === e25.key);
    const cross = result.plan.find((e) => e.key === e27.key);
    expect(target.stato).toBe('saltata');
    expect(cross.dose_prec_saltata).toBe(false); // guard: nessun successore cross-data
    expect(result.logWrites).toHaveLength(1);     // solo il target
    expect(result.prompt).toBeNull();
  });

  it('F — due dosi stessa data 25 (08:00 + 20:00), salto 08:00: la 20:00 riceve il marker', () => {
    const farmaco = makeFarmaco({ id: 55, tipo_frequenza: 'fisso_date', dosi_giornaliere: 2 });
    const o1 = makeOrarioDatato(55, 1, 480, '2026-06-25');
    const o2 = makeOrarioDatato(55, 2, 1200, '2026-06-25');
    const e1 = makeEntry(farmaco, o1, '2026-06-25', '08:00');
    const e2 = makeEntry(farmaco, o2, '2026-06-25', '20:00');
    const plan = [e1, e2];
    const result = applySalto(plan, e1.key);
    const next = result.plan.find((e) => e.key === e2.key);
    expect(next.dose_prec_saltata).toBe(true);  // same-day: successore trovato
    expect(next.gap_minuti).toBe(0);            // fisso_date: nessuna propagazione gap
    expect(result.logWrites).toHaveLength(1);   // N+1 plan-only (s.6.253, ANOM-2)
    expect(result.prompt).toBeNull();
  });
});

// ============================================================
// P3 -- nessuna scrittura su una dose senza orario (ORARIO_NON_RISOLVIBILE).
// ============================================================
describe('P3 -- le scritture su una dose senza orario sono rifiutate con DomainError', () => {
  const farmaco = makeFarmaco({ tipo_frequenza: 'intervallo', intervallo_ore: 8, dosi_giornaliere: 2 });
  const orario = makeOrario(1, 1);
  const orfana = (stato = 'prevista') => ({
    ...makeEntry(farmaco, orario, '2026-07-15', null, { stato }),
    orario_non_risolvibile: true,
  });

  function attesoRifiuto(fn) {
    let err = null;
    try {
      fn();
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(DomainError);
    expect(err.code).toBe('ORARIO_NON_RISOLVIBILE');
  }

  it('applyAssunzione, applySalto, applySospensione', () => {
    const plan = [orfana()];
    attesoRifiuto(() => applyAssunzione(plan, { entryKey: plan[0].key, dataEffettiva: '2026-07-15', oraEffettiva: '08:00' }));
    attesoRifiuto(() => applySalto(plan, plan[0].key));
    attesoRifiuto(() => applySospensione(plan, plan[0].key));
  });

  it('applyRipristino, da saltata e da sospesa', () => {
    attesoRifiuto(() => applyRipristino([orfana('saltata')], '2026-07-15-1-1', 'attiva'));
    attesoRifiuto(() => applyRipristino([orfana('sospesa')], '2026-07-15-1-1', 'attiva'));
  });

  it('il rifiuto non tocca il piano: le altre dosi restano scrivibili', () => {
    const altra = makeEntry(farmaco, makeOrario(1, 2), '2026-07-15', '16:00');
    const plan = [orfana(), altra];
    attesoRifiuto(() => applySalto(plan, plan[0].key));
    const { plan: dopo, logWrites } = applySalto(plan, altra.key);
    expect(dopo.find((e) => e.key === altra.key).stato).toBe('saltata');
    expect(logWrites).toHaveLength(1);
    expect(dopo.find((e) => e.key === plan[0].key)).toBe(plan[0]);
  });
});

// ============================================================
// S2b -- la dose dopo, per i farmaci a intervallo (Roberto, 26/12, la
// risposta a F1). Registrare, correggere o annullare una presa non toglie
// PRESA e promemoria a una dose ancora da prendere, e non rimette da prendere
// una dose gia registrata o oltre T+n. n = 60 minuti (decisione 15).
// SENTINEL_S2B_DOSE_DOPO_SUITE
// ============================================================
describe('S2b -- la dose dopo, farmaci a intervallo', () => {
  const D = '2026-12-26';
  const farmaco = makeFarmaco({ tipo_frequenza: 'intervallo', intervallo_ore: 8, dosi_giornaliere: 2 });
  const o1 = makeOrario(1, 1);
  const o2 = makeOrario(1, 2);
  const alle = (hhmm) => new Date(`${D}T${hhmm}:00`).getTime();

  it('caso a: una presa registrata tardi che porterebbe la dose dopo oltre T+n non la ricalcola', () => {
    // Ogni 8 ore, dosi alle 08:00 e alle 16:00; la prima presa alle 06:00 e
    // registrata alle 15:30: il ricalcolo la porterebbe alle 14:00, gia oltre
    // T+n. La dose dopo resta com'era, con la sua ora e i suoi promemoria.
    const plan = [makeEntry(farmaco, o1, D, '08:00'), makeEntry(farmaco, o2, D, '16:00')];
    const { plan: dopo, logWrites, prompt } = applyAssunzione(plan, {
      entryKey: plan[0].key, dataEffettiva: D, oraEffettiva: '06:00',
      adessoMs: alle('15:30'), nMin: 60,
    });
    const d2 = dopo.find((e) => e.key === plan[1].key);
    expect(d2.stato).toBe('prevista');
    expect(d2.ora_ricalcolata).toBeNull();
    expect(logWrites.map((l) => l.stato)).toEqual(['presa']);
    expect(prompt).toBeNull();
  });

  it('caso a, il verso che lascia fare: dentro T+n il ricalcolo si fa', () => {
    // Presa alle 07:30 registrata alle 15:00: la dose dopo va alle 15:30,
    // futura, e si ricalcola come sempre.
    const plan = [makeEntry(farmaco, o1, D, '08:00'), makeEntry(farmaco, o2, D, '16:00')];
    const { plan: dopo } = applyAssunzione(plan, {
      entryKey: plan[0].key, dataEffettiva: D, oraEffettiva: '07:30',
      adessoMs: alle('15:00'), nMin: 60,
    });
    const d2 = dopo.find((e) => e.key === plan[1].key);
    expect(d2.stato).toBe('ricalcolata');
    expect(d2.ora_ricalcolata).toBe(`${D}T15:30`);
  });

  it.each(['saltata', 'sospesa'])('caso b: la dose dopo gia %s non si tocca (decisione 2, condizione 4)', (stato) => {
    const plan = [makeEntry(farmaco, o1, D, '08:00'), makeEntry(farmaco, o2, D, '16:00', { stato })];
    const { plan: dopo, logWrites } = applyAssunzione(plan, {
      entryKey: plan[0].key, dataEffettiva: D, oraEffettiva: '09:00',
      adessoMs: alle('09:05'), nMin: 60,
    });
    const d2 = dopo.find((e) => e.key === plan[1].key);
    expect(d2.stato).toBe(stato);
    expect(d2.ora_ricalcolata).toBeNull();
    expect(logWrites.map((l) => l.stato)).toEqual(['presa']);
  });

  it('caso c, il telefono: ripristinare una saltata non sposta la dose dopo ricalcolata', () => {
    const plan = [
      makeEntry(farmaco, o1, D, '08:00', { stato: 'saltata' }),
      makeEntry(farmaco, o2, D, '16:00', {
        stato: 'ricalcolata', ora_ricalcolata: `${D}T17:00`, ora_ricalcolata_originale: `${D}T17:00`,
        gap_minuti: 60, gap_originale: 60,
      }),
    ];
    const { plan: dopo, logWrites } = applyRipristino(plan, plan[0].key, 'attiva');
    expect(dopo.find((e) => e.key === plan[1].key)).toBe(plan[1]);
    expect(logWrites).toHaveLength(1);
  });

  it('punto 1 A: non porta a un ora gia passata una dose dopo che ha ancora il promemoria davanti', () => {
    // Presa alle 07:00 registrata alle 15:30: il ricalcolo porterebbe la dose
    // dopo alle 15:00, passata ma dentro T+n, togliendole il promemoria delle
    // 16:00. Resta com'era.
    const plan = [makeEntry(farmaco, o1, D, '08:00'), makeEntry(farmaco, o2, D, '16:00')];
    const { plan: dopo, logWrites } = applyAssunzione(plan, {
      entryKey: plan[0].key, dataEffettiva: D, oraEffettiva: '07:00',
      adessoMs: alle('15:30'), nMin: 60,
    });
    const d2 = dopo.find((e) => e.key === plan[1].key);
    expect(d2.stato).toBe('prevista');
    expect(d2.ora_ricalcolata).toBeNull();
    expect(logWrites.map((l) => l.stato)).toEqual(['presa']);
  });

  it('punto 1 A, il verso che lascia fare: la dose dopo gia in ritardo si ricalcola dentro T+n', () => {
    // Dosi alle 07:00 e alle 15:00; la prima presa alle 06:45 e registrata
    // alle 15:30. La dose dopo era gia in ritardo e va alle 14:45: dentro T+n.
    const f7 = makeEntry(farmaco, o1, D, '07:00');
    const f15 = makeEntry(farmaco, o2, D, '15:00');
    const { plan: dopo } = applyAssunzione([f7, f15], {
      entryKey: f7.key, dataEffettiva: D, oraEffettiva: '06:45',
      adessoMs: alle('15:30'), nMin: 60,
    });
    const d2 = dopo.find((e) => e.key === f15.key);
    expect(d2.stato).toBe('ricalcolata');
    expect(d2.ora_ricalcolata).toBe(`${D}T14:45`);
  });

  it('decisione 16: la registrazione di un altra dose non segna saltata una dose oltre T+n', () => {
    const f3 = makeFarmaco({ tipo_frequenza: 'fisso', dosi_giornaliere: 2 });
    const d1 = makeEntry(f3, makeOrario(1, 1), D, '08:00');
    const d2 = makeEntry(f3, makeOrario(1, 2), D, '12:00');
    const { plan: dopo, logWrites } = applyAssunzione([d1, d2], {
      entryKey: d2.key, dataEffettiva: D, oraEffettiva: '12:05',
      protette: new Set([d1.key]), adessoMs: alle('12:05'), nMin: 60,
    });
    expect(dopo.find((e) => e.key === d1.key).stato).toBe('prevista');
    expect(logWrites.map((l) => l.stato)).toEqual(['presa']);
  });

  it('decisione 1 del 30/12: anche senza protezione la dose precedente resta com era', () => {
    const f3 = makeFarmaco({ tipo_frequenza: 'fisso', dosi_giornaliere: 2 });
    const d1 = makeEntry(f3, makeOrario(1, 1), D, '08:00');
    const d2 = makeEntry(f3, makeOrario(1, 2), D, '12:00');
    const { plan: dopo } = applyAssunzione([d1, d2], {
      entryKey: d2.key, dataEffettiva: D, oraEffettiva: '12:05',
    });
    expect(dopo.find((e) => e.key === d1.key)).toBe(d1);
  });

  // ----------------------------------------------------------
  // Scelta 1 A del 30/12 (regola 4 di F1): la dose dopo si sposta solo se resta
  // la prossima. I tre casi di F1 1.5, coi loro giorni veri attorno.
  // SENTINEL_RA_PIN_ORDINE
  // ----------------------------------------------------------
  const DOMANI = '2026-12-27';
  const giorni = (ore, dosi = ore.length) => {
    const f = makeFarmaco({ tipo_frequenza: 'intervallo', intervallo_ore: 8, dosi_giornaliere: dosi });
    return [D, DOMANI].flatMap((g) => ore.map((ora, i) => makeEntry(f, makeOrario(1, i + 1), g, ora)));
  };
  const chiave = (g, n) => `${g}-1-${n}`;
  const registra = (plan, key, hhmm, adesso = hhmm) => applyAssunzione(plan, {
    entryKey: key, dataEffettiva: D, oraEffettiva: hhmm, adessoMs: alle(adesso), nMin: 60,
  });

  it('scelta 1 A: con altre dosi in mezzo la dose dopo non si sposta (08:00, 16:00, 00:00, presa la 00:00)', () => {
    const plan = giorni(['08:00', '16:00', '00:00']);
    const { plan: dopo, logWrites } = registra(plan, chiave(D, 3), '00:05');
    expect(dopo.filter((e) => e.stato === 'ricalcolata')).toEqual([]);
    expect(logWrites.map((l) => l.stato)).toEqual(['presa']);
  });

  it('scelta 1 A: la dose dopo non raggiunge una dose aperta (06:00, 14:00, 22:00, la 06:00 presa alle 14:10)', () => {
    const plan = giorni(['06:00', '14:00', '22:00']);
    const { plan: dopo, logWrites } = registra(plan, chiave(D, 1), '14:10', '14:12');
    expect(dopo.find((e) => e.key === chiave(D, 2)).ora_ricalcolata).toBeNull();
    expect(logWrites.map((l) => l.stato)).toEqual(['presa']);
  });

  it('scelta 1 A: la dose dopo non scavalca una dose aperta (12:30, 20:30, 23:30, la 12:30 presa alle 16:00)', () => {
    const plan = giorni(['12:30', '20:30', '23:30']);
    const { plan: dopo, logWrites } = registra(plan, chiave(D, 1), '16:00');
    expect(dopo.find((e) => e.key === chiave(D, 2)).ora_ricalcolata).toBeNull();
    expect(logWrites.map((l) => l.stato)).toEqual(['presa']);
  });

  it('scelta 1 A, il confine: un minuto prima della dose aperta si sposta, alla stessa ora no', () => {
    const plan = giorni(['06:00', '14:00', '22:00']);
    const prima = registra(plan, chiave(D, 1), '13:59', '14:12').plan.find((e) => e.key === chiave(D, 2));
    expect(prima.ora_ricalcolata).toBe(`${D}T21:59`);
    const pari = registra(plan, chiave(D, 1), '14:00', '14:12').plan.find((e) => e.key === chiave(D, 2));
    expect(pari.ora_ricalcolata).toBeNull();
  });

  it('scelta 1 A, il verso che lascia fare: la prossima si sposta come sempre, anche al giorno dopo', () => {
    const plan = giorni(['08:00', '16:00', '23:30']);
    const { plan: dopo } = registra(plan, chiave(D, 1), '08:30');
    expect(dopo.find((e) => e.key === chiave(D, 2)).ora_ricalcolata).toBe(`${D}T16:30`);
    const notte = registra(plan, chiave(D, 3), '23:45').plan.find((e) => e.key === chiave(DOMANI, 1));
    expect(notte.ora_ricalcolata).toBe(`${DOMANI}T07:45`);
  });

  it('scelta 1 A: una dose chiusa oltre la prossima non la ferma, conta solo una dose aperta', () => {
    const plan = giorni(['06:00', '14:00', '22:00']).map((e) => (
      e.key === chiave(D, 3) ? { ...e, stato: 'saltata' } : e));
    const { plan: dopo } = registra(plan, chiave(D, 1), '14:10', '14:12');
    expect(dopo.find((e) => e.key === chiave(D, 2)).ora_ricalcolata).toBe(`${D}T22:10`);
  });

  it('decisione 16: un ricalcolo non sposta una dose dopo oltre T+n', () => {
    const plan = [makeEntry(farmaco, o1, D, '08:00'), makeEntry(farmaco, o2, D, '16:00')];
    const { plan: dopo, logWrites } = applyAssunzione(plan, {
      entryKey: plan[0].key, dataEffettiva: D, oraEffettiva: '09:00',
      protette: [plan[1].key],
    });
    expect(dopo.find((e) => e.key === plan[1].key)).toBe(plan[1]);
    expect(logWrites.map((l) => l.stato)).toEqual(['presa']);
  });

  it('decisione 16: la presa della dose stessa si registra anche se e fra le protette', () => {
    const plan = [makeEntry(farmaco, o1, D, '08:00'), makeEntry(farmaco, o2, D, '16:00')];
    const { plan: dopo } = applyAssunzione(plan, {
      entryKey: plan[0].key, dataEffettiva: D, oraEffettiva: '09:30',
      protette: [plan[0].key], adessoMs: alle('09:30'), nMin: 60,
    });
    expect(dopo.find((e) => e.key === plan[0].key).stato).toBe('presa');
  });

  it('decisione 16: applySalto e applyRipristino non toccano una dose dopo oltre T+n', () => {
    const plan = [makeEntry(farmaco, o1, D, '08:00'), makeEntry(farmaco, o2, D, '16:00')];
    const salto = applySalto(plan, plan[0].key, { protette: [plan[1].key] });
    expect(salto.plan.find((e) => e.key === plan[1].key)).toBe(plan[1]);

    const saltata = [
      makeEntry(farmaco, o1, D, '08:00', { stato: 'saltata' }),
      makeEntry(farmaco, o2, D, '16:00', { dose_prec_saltata: true, gap_minuti: 30 }),
    ];
    const rip = applyRipristino(saltata, saltata[0].key, 'attiva', { protette: new Set([saltata[1].key]) });
    expect(rip.plan.find((e) => e.key === saltata[1].key)).toBe(saltata[1]);
  });

  function annulla(plan, hhmm) {
    try {
      applyAnnullaAssunzione(plan, plan[0].key, { adessoMs: alle(hhmm), nMin: 60 });
      return null;
    } catch (e) {
      return e;
    }
  }

  const presaDelle = (hhmmPresa, hhmmRicalcolata) => [
    makeEntry(farmaco, o1, D, '08:00', { stato: 'presa', ora_effettiva: `${D}T${hhmmPresa}:00`, delta_minuti: 0 }),
    makeEntry(farmaco, o2, D, '16:00', {
      stato: 'ricalcolata', ora_ricalcolata: `${D}T${hhmmRicalcolata}`,
      ora_ricalcolata_originale: `${D}T${hhmmRicalcolata}`, gap_minuti: 0, gap_originale: 0,
    }),
  ];

  it('annullare una presa non toglie PRESA alla dose dopo ancora da prendere', () => {
    // Dose 1 presa alle 10:00, dose 2 ricalcolata alle 18:00 (prevista 16:00).
    // Alle 17:30 la dose 2 e da prendere; il ritorno alle 16:00, che il Mini
    // fa da se col /undo, la porterebbe oltre T+n.
    const err = annulla(presaDelle('10:00', '18:00'), '17:30');
    expect(err).toBeInstanceOf(DomainError);
    expect(err.code).toBe('ANNULLAMENTO_DOSE_SUCCESSIVA');
    expect(err.dettagli.motivo).toBe('non_piu_da_prendere');
    expect(err.dettagli.dalleMs).toBe(alle('19:00'));
    // The moment of the gesture travels with the refusal: the text adds the
    // date when "dalle" falls on another day.
    expect(err.dettagli.adessoMs).toBe(alle('17:30'));
  });

  it('scelta 3: annullare una presa non rimette da prendere la dose dopo oltre T+n', () => {
    // Dose 1 presa alle 06:00, dose 2 ricalcolata alle 14:00 (prevista 16:00).
    // Alle 15:30 la dose 2 e oltre T+n; tornerebbe alle 16:00, da prendere.
    const err = annulla(presaDelle('06:00', '14:00'), '15:30');
    expect(err).toBeInstanceOf(DomainError);
    expect(err.code).toBe('ANNULLAMENTO_DOSE_SUCCESSIVA');
    expect(err.dettagli.motivo).toBe('tornerebbe_da_prendere');
    expect(err.dettagli.dalleMs).toBe(alle('17:00'));
  });

  it('alle 16:10 la presa delle 08:00 registrata per errore alle 10:00 si annulla subito', () => {
    // La dose dopo passa alle 18:00; annullando torna alle 16:00, in ritardo
    // ma dentro T+n: resta da prendere, con PRESA. Il promemoria delle 18:00
    // si perde: e l'eccezione del punto 2.
    const plan = presaDelle('10:00', '18:00');
    const err = annulla(plan, '16:10');
    expect(err).toBeNull();
    const { plan: dopo } = applyAnnullaAssunzione(plan, plan[0].key, { adessoMs: alle('16:10'), nMin: 60 });
    const d2 = dopo.find((e) => e.key === plan[1].key);
    expect(d2.stato).toBe('prevista');
    expect(d2.ora_ricalcolata).toBeNull();
  });

  it('annullare con le due ore della dose dopo oltre T+n si fa: resta da registrare', () => {
    expect(annulla(presaDelle('06:00', '14:00'), '17:30')).toBeNull();
  });
});
