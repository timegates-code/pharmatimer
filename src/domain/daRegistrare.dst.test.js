// @vitest-environment node
// ============================================================
// daRegistrare -- n in REAL minutes on the night of the DST change (S2b,
// rule of the consultancy ratified by the prompt of 2026-12-26).
// SENTINEL_S2B_DA_REGISTRARE_DST
// ------------------------------------------------------------
// A *.dst file: every test must go RED without daylight saving time
// (scripts/audit/controllo_dst.py runs it with TZ=Etc/UTC). On Sunday 28
// March 2027 Europe/Rome jumps from 02:00 to 03:00: a dose at 01:30 is 60 real
// minutes old at 03:30 of the wall clock, not at 02:30. Under UTC there is no
// jump, and the wall clock and the real minutes coincide.
// ============================================================
import { describe, it, expect } from 'vitest';
import { oltreTn } from './daRegistrare.js';

const GIORNO = '2027-03-28';
const dose = {
  key: `${GIORNO}-1-1`,
  dateStr: GIORNO,
  ora_prevista: '01:30',
  ora_ricalcolata: null,
  stato: 'prevista',
};
const alle = (hhmm) => new Date(`${GIORNO}T${hhmm}:00`).getTime();

describe('daRegistrare -- n in minuti reali la notte dell ora legale', () => {
  it('alle 03:15 una dose delle 01:30 ha 45 minuti reali: non e da registrare', () => {
    expect(oltreTn(dose, alle('03:15'))).toBe(false);
  });

  it('diventa da registrare alle 03:30, dopo 60 minuti reali, non un minuto prima', () => {
    expect(oltreTn(dose, alle('03:29'))).toBe(false);
    expect(oltreTn(dose, alle('03:30'))).toBe(true);
  });
});
