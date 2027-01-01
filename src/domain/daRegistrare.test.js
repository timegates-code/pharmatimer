// @vitest-environment node
// ============================================================
// daRegistrare -- condition 5 and the next dose (S2b).
// SENTINEL_S2B_DA_REGISTRARE_SUITE
// ============================================================
import { describe, it, expect } from 'vitest';
import {
  fase,
  oltreTn,
  chiaviDaRegistrare,
  soloDaRegistrare,
  ricalcoloAmmesso,
  annullamentoAmmesso,
} from './daRegistrare.js';
import { istanteDose } from './promemoria.js';
import { N_DA_REGISTRARE_MIN } from './constants.js';

const D = '2026-12-26';
const alle = (giorno, hhmm) => new Date(`${giorno}T${hhmm}:00`).getTime();

function voce(over = {}) {
  return {
    key: `${D}-1-1`,
    dateStr: D,
    ora_prevista: '08:00',
    ora_ricalcolata: null,
    stato: 'prevista',
    ...over,
  };
}

describe('daRegistrare -- condizione 5', () => {
  it('n e 60 minuti, provvisorio (decisione 15)', () => {
    expect(N_DA_REGISTRARE_MIN).toBe(60);
  });

  it('una dose prevista e da registrare da T + n in poi, non un minuto prima', () => {
    expect(oltreTn(voce(), alle(D, '08:59'))).toBe(false);
    expect(oltreTn(voce(), alle(D, '09:00'))).toBe(true);
  });

  it('T e quella dei promemoria: l ora ricalcolata, anche oltre la mezzanotte', () => {
    // SENTINEL_S2B_PIN_T_COME_PROMEMORIA
    const e = voce({ stato: 'ricalcolata', ora_ricalcolata: '2026-12-27T00:30' });
    expect(oltreTn(e, alle('2026-12-27', '01:29'))).toBe(false);
    expect(oltreTn(e, alle('2026-12-27', '01:30'))).toBe(true);
    expect(oltreTn(e, istanteDose(e) + 60 * 60_000 - 1)).toBe(false);
    expect(oltreTn(e, istanteDose(e) + 60 * 60_000)).toBe(true);
  });

  it('una dose presa, saltata o sospesa non e mai da registrare', () => {
    for (const stato of ['presa', 'saltata', 'sospesa']) {
      expect(oltreTn(voce({ stato }), alle('2026-12-27', '23:00'))).toBe(false);
    }
  });

  it('una dose senza orario non e mai da registrare: l assenza di informazione non nasconde', () => {
    expect(oltreTn(voce({ ora_prevista: null, orario_non_risolvibile: true }), alle('2026-12-27', '23:00'))).toBe(false);
  });

  it('chiaviDaRegistrare: le dosi oltre T + n, e quelle tolte dagli orari, tranne quella del gesto', () => {
    const plan = [
      voce({ key: 'a', ora_prevista: '07:00' }),
      voce({ key: 'b', ora_prevista: '08:00' }),
      voce({ key: 'c', ora_prevista: '12:00' }),
      voce({ key: 'd', ora_prevista: '09:55', tolta: true }),
    ];
    const chiavi = chiaviDaRegistrare(plan, alle(D, '10:00'), { escludi: 'b' });
    expect([...chiavi]).toEqual(['a', 'd']);
  });

  it('una dose tolta dagli orari dopo la sua ora si puo solo registrare, subito; registrata no', () => {
    // SENTINEL_FO_PIN_TOLTA -- 1f del 31/12/2026.
    const adesso = alle(D, '08:30');
    expect(soloDaRegistrare(voce(), adesso)).toBe(false);
    expect(soloDaRegistrare(voce({ tolta: true }), adesso)).toBe(true);
    expect(soloDaRegistrare(voce({ tolta: true, stato: 'presa' }), adesso)).toBe(false);
    expect(soloDaRegistrare(voce(), alle(D, '09:00'))).toBe(true);
  });

  it('fase: davanti, in ritardo, oltre; null senza un istante', () => {
    const t = alle(D, '08:00');
    expect(fase(t, alle(D, '07:59'))).toBe('davanti');
    expect(fase(t, alle(D, '08:00'))).toBe('in_ritardo');
    expect(fase(t, alle(D, '08:59'))).toBe('in_ritardo');
    expect(fase(t, alle(D, '09:00'))).toBe('oltre');
    expect(fase(null, alle(D, '09:00'))).toBeNull();
  });
});

describe('daRegistrare -- la dose dopo', () => {
  const adesso = alle(D, '15:30');

  it('ricalcolo: si fa se la nuova ora e futura', () => {
    expect(ricalcoloAmmesso({ istanteVecchio: alle(D, '16:00'), istanteNuovo: alle(D, '15:45'), adessoMs: adesso })).toBe(true);
  });

  it('ricalcolo, caso a: non si fa se la nuova ora e gia oltre T + n', () => {
    expect(ricalcoloAmmesso({ istanteVecchio: alle(D, '16:00'), istanteNuovo: alle(D, '14:00'), adessoMs: adesso })).toBe(false);
    // A next dose already late, still "da prendere", is not carried past
    // T + n either: it would lose PRESA (the rule of the answer to F1).
    expect(ricalcoloAmmesso({ istanteVecchio: alle(D, '15:00'), istanteNuovo: alle(D, '14:00'), adessoMs: adesso })).toBe(false);
  });

  it('ricalcolo, punto 1 A: non toglie il promemoria ancora davanti', () => {
    expect(ricalcoloAmmesso({ istanteVecchio: alle(D, '16:00'), istanteNuovo: alle(D, '15:00'), adessoMs: adesso })).toBe(false);
  });

  it('ricalcolo, punto 1 A: una dose dopo gia in ritardo si ricalcola dentro T + n', () => {
    expect(ricalcoloAmmesso({ istanteVecchio: alle(D, '15:00'), istanteNuovo: alle(D, '14:45'), adessoMs: adesso })).toBe(true);
  });

  it('ricalcolo, decisione 16: una dose dopo oltre T + n non si sposta', () => {
    expect(ricalcoloAmmesso({ istanteVecchio: alle(D, '14:00'), istanteNuovo: alle(D, '18:00'), adessoMs: adesso })).toBe(false);
  });

  it('ricalcolo senza orologio: si fa, come prima', () => {
    expect(ricalcoloAmmesso({ istanteVecchio: alle(D, '16:00'), istanteNuovo: alle(D, '10:00'), adessoMs: undefined })).toBe(true);
  });

  it('annullamento: si rifiuta solo se la dose dopo attraversa T + n, nei due versi', () => {
    expect(annullamentoAmmesso({ istanteRicalcolata: alle(D, '14:00'), istantePrevista: alle(D, '16:00'), adessoMs: adesso }))
      .toEqual({ ammesso: false, motivo: 'tornerebbe_da_prendere', dalleMs: alle(D, '17:00') });
    expect(annullamentoAmmesso({ istanteRicalcolata: alle(D, '18:00'), istantePrevista: alle(D, '14:00'), adessoMs: adesso }))
      .toEqual({ ammesso: false, motivo: 'non_piu_da_prendere', dalleMs: alle(D, '19:00') });
  });

  it('annullamento: si fa se la dose dopo resta da prendere, anche perdendo il promemoria davanti', () => {
    expect(annullamentoAmmesso({ istanteRicalcolata: alle(D, '18:00'), istantePrevista: alle(D, '15:00'), adessoMs: adesso }))
      .toEqual({ ammesso: true });
  });

  it('annullamento: si fa se le due ore sono oltre T + n', () => {
    expect(annullamentoAmmesso({ istanteRicalcolata: alle(D, '13:00'), istantePrevista: alle(D, '14:00'), adessoMs: adesso }))
      .toEqual({ ammesso: true });
  });
});
