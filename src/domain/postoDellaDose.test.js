// @vitest-environment node
// ============================================================
// The place of a dose among the others of its farmaco (decisions 1, 3 and 7 of
// 2026-12-30; choice 1 A, changes e and f). SENTINEL_RA_POSTO_DOMINIO_SUITE
// ============================================================
// Every rule is pinned in its two directions: what it takes away, and what it
// must leave (M1 on one side, M2 on the other). What they give over time is in
// state/selectors.posto.test.js.

import { describe, it, expect } from 'vitest';
import {
  chiTieneIlPosto,
  daRegistrarePerUnaPresa,
  preseDichiarate,
  restaLaProssima,
} from './postoDellaDose.js';

const G = '2026-12-30';
const DOPO = '2026-12-31';
const ms = (hhmm, giorno = G) => new Date(`${giorno}T${hhmm}:00`).getTime();

function dose(numero, ora, { giorno = G, tipo = 'fisso', farmacoId = 1, ...resto } = {}) {
  return {
    key: `${giorno}-${farmacoId}-${numero}`,
    dateStr: giorno,
    farmaco: { id: farmacoId, tipo_frequenza: tipo },
    orario: { farmaco_id: farmacoId, dose_numero: numero },
    ora_prevista: ora,
    ora_ricalcolata: null,
    ora_effettiva: null,
    stato: 'prevista',
    ...resto,
  };
}
const presa = (numero, ora, alle, extra) => (
  dose(numero, ora, { stato: 'presa', ora_effettiva: `${G}T${alle}:00`, ...extra })
);
const esito = (entry, tipo, extra = {}) => ({
  [entry.key]: {
    chiave: entry.key, farmaco_id: entry.farmaco.id, data: entry.dateStr, dose_numero: entry.orario.dose_numero,
    esito: tipo, causa: 'altro', op: 'presa', presa: true, ora_tocco: `${G}T08:05:00`, ...extra,
  },
});

describe('regola 1: chi tiene il posto (decisione 7)', () => {
  const chi = (entry, plan, hhmm, esiti) => chiTieneIlPosto(entry, { plan, esiti, adessoMs: ms(hhmm) })?.key ?? null;

  it('una dose futura viene dopo la piu vicina che non e registrata, la prima non viene dopo nessuna', () => {
    const [otto, dodici, venti] = [dose(1, '08:00'), dose(2, '12:00'), dose(3, '20:00')];
    const plan = [otto, dodici, venti];
    expect(plan.map((e) => chi(e, plan, '07:00'))).toEqual([null, otto.key, dodici.key]);
  });

  it('alla sua ora una dose ha PRESA, anche se una prima tiene ancora il posto', () => {
    // SENTINEL_RA_PIN_ALLA_SUA_ORA
    const [prima, dopo] = [dose(1, '08:00'), dose(2, '08:40')];
    expect(chi(dopo, [prima, dopo], '08:39')).toBe(prima.key);
    expect(chi(dopo, [prima, dopo], '08:40')).toBeNull();
  });

  it('una dose tiene il posto fino al suo T + n, non oltre', () => {
    // SENTINEL_RA_PIN_FINO_A_TN
    const [prima, dopo] = [dose(1, '08:00'), dose(2, '14:00')];
    expect(chi(dopo, [prima, dopo], '08:59')).toBe(prima.key);
    expect(chi(dopo, [prima, dopo], '09:00')).toBeNull();
  });

  it.each(['in_corso', 'da_verificare', 'non_registrata', 'rifiutata'])('con una presa dichiarata %s tiene il posto', (tipo) => {
    // SENTINEL_RA_PIN_POSTO_CON_ESITO -- in corso the plan already says presa.
    const prima = tipo === 'in_corso' ? presa(1, '08:00', '08:05') : dose(1, '08:00');
    const dopo = dose(2, '14:00');
    expect(chi(dopo, [prima, dopo], '08:30', esito(prima, tipo))).toBe(prima.key);
    expect(chi(dopo, [prima, dopo], '09:00', esito(prima, tipo))).toBeNull();
  });

  it.each(['presa', 'saltata', 'sospesa'])('una dose %s non tiene il posto', (stato) => {
    const dopo = dose(2, '14:00');
    expect(chi(dopo, [dose(1, '08:00', { stato }), dopo], '08:30')).toBeNull();
  });

  it('a ore uguali nessuna toglie PRESA all altra', () => {
    // SENTINEL_RA_PIN_STESSA_ORA
    const plan = [dose(1, '08:00'), dose(2, '08:00')];
    expect(plan.map((e) => chi(e, plan, '07:00'))).toEqual([null, null]);
  });

  it('una dose senza ora e un altro farmaco non contano', () => {
    const dopo = dose(2, '14:00');
    const senzaOra = dose(1, null, { orario_non_risolvibile: true });
    expect(chi(dopo, [senzaOra, dose(1, '08:00', { farmacoId: 2 }), dopo], '07:00')).toBeNull();
    expect(chi(senzaOra, [dose(1, '06:00'), senzaOra], '05:00')).toBeNull();
  });

  it('prima e dopo si contano per ora, anche fra giorni diversi e con un ora spostata, mai per numero', () => {
    const terza = dose(3, '00:30');
    const prima = dose(1, '08:00');
    expect(chi(prima, [prima, terza], '00:10')).toBe(terza.key);
    const spostata = dose(2, '16:00', { stato: 'ricalcolata', ora_ricalcolata: `${DOPO}T01:00` });
    const domani = dose(1, '08:00', { giorno: DOPO });
    expect(chi(domani, [spostata, domani], '23:00')).toBe(spostata.key);
  });
});

describe('regole 2 e 3: da registrare per un altra presa', () => {
  const daRegistrare = (entry, plan, hhmm, esiti) => (
    daRegistrarePerUnaPresa(entry, { prese: preseDichiarate(plan, esiti), adessoMs: ms(hhmm) })
  );

  it('regola 2: una dose prima con l ora passata e da registrare appena una dopo e presa', () => {
    // SENTINEL_RA_PIN_REGOLA_2
    const prima = dose(1, '08:00');
    expect(daRegistrare(prima, [prima, dose(2, '08:30')], '08:40')).toBe(false);
    expect(daRegistrare(prima, [prima, presa(2, '08:30', '08:40')], '08:40')).toBe(true);
  });

  it('regola 2: una dose prima la cui ora deve venire resta com era', () => {
    // SENTINEL_RA_PIN_PRIMA_FUTURA
    const prima = dose(1, '08:00');
    const plan = [prima, presa(2, '14:00', '07:30')];
    expect(daRegistrare(prima, plan, '07:40')).toBe(false);
    // Its hour came after the pill: PRESA until the hour of the other comes.
    expect(daRegistrare(prima, plan, '08:10')).toBe(false);
    expect(daRegistrare(prima, plan, '14:00')).toBe(true);
  });

  it.each(['in_corso', 'da_verificare', 'non_registrata', 'rifiutata'])('vale appena la presa e dichiarata: %s', (tipo) => {
    // SENTINEL_RA_PIN_DICHIARATA
    const [prima, dopo] = [dose(1, '08:00'), dose(2, '08:30')];
    expect(daRegistrare(prima, [prima, dopo], '08:40', esito(dopo, tipo, { ora_tocco: `${G}T08:35:00` }))).toBe(true);
  });

  it('una presa portata da un altro gesto sulla stessa dose conta ancora', () => {
    const [prima, dopo] = [dose(1, '08:00'), dose(2, '08:30')];
    const portata = esito(dopo, 'da_verificare', { op: 'salta', presa: false, ora_tocco: null });
    portata[dopo.key].precedente = esito(dopo, 'non_registrata', { ora_tocco: `${G}T08:35:00` })[dopo.key];
    expect(daRegistrare(prima, [prima, dopo], '08:40', portata)).toBe(true);
    delete portata[dopo.key].precedente;
    expect(daRegistrare(prima, [prima, dopo], '08:40', portata)).toBe(false);
  });

  it('regola 3, a orario fisso: una dose dopo solo se la pillola e stata presa oltre T + n di quella registrata', () => {
    // SENTINEL_RA_PIN_REGOLA_3_FISSO
    const dopo = dose(2, '08:30');
    expect(daRegistrare(dopo, [presa(1, '08:00', '08:59'), dopo], '09:05')).toBe(false);
    expect(daRegistrare(dopo, [presa(1, '08:00', '09:00'), dopo], '09:05')).toBe(true);
  });

  it('regola 3, a intervallo: una dose dopo che era gia ora, sempre', () => {
    // SENTINEL_RA_PIN_REGOLA_3_INTERVALLO
    const dopo = dose(2, '08:30', { tipo: 'intervallo' });
    expect(daRegistrare(dopo, [presa(1, '08:00', '08:40', { tipo: 'intervallo' }), dopo], '08:45')).toBe(true);
    expect(daRegistrare(dopo, [presa(1, '08:00', '08:20', { tipo: 'intervallo' }), dopo], '08:45')).toBe(false);
  });

  it('per la dose dopo conta l ora che ha adesso', () => {
    const dopo = dose(2, '14:00', { stato: 'ricalcolata', ora_ricalcolata: `${G}T16:00`, tipo: 'intervallo' });
    expect(daRegistrare(dopo, [presa(1, '08:00', '14:10', { tipo: 'intervallo' }), dopo], '16:05')).toBe(false);
  });

  it('un altro farmaco, un ora uguale e una dose chiusa non cambiano', () => {
    const prima = dose(1, '08:00');
    expect(daRegistrare(prima, [prima, presa(2, '08:30', '08:40', { farmacoId: 2 })], '08:45')).toBe(false);
    expect(daRegistrare(prima, [prima, presa(2, '08:00', '08:40')], '08:45')).toBe(false);
    const saltata = dose(1, '08:00', { stato: 'saltata' });
    expect(daRegistrare(saltata, [saltata, presa(2, '08:30', '08:40')], '08:45')).toBe(false);
  });
});

describe('le prese dichiarate', () => {
  it('la pillola e l ora registrata, quella del tocco, o la piu tarda delle due; senza un ora si conta da T', () => {
    const registrata = presa(1, '08:00', '08:10');
    const ore = (plan, esiti) => preseDichiarate(plan, esiti).map((p) => p.pillola);
    expect(ore([registrata])).toEqual([ms('08:10')]);
    expect(ore([registrata], esito(registrata, 'in_corso', { ora_tocco: `${G}T08:20:00` }))).toEqual([ms('08:20')]);
    const aperta = dose(1, '08:00');
    expect(ore([aperta], esito(aperta, 'non_registrata'))).toEqual([ms('08:05')]);
    expect(ore([aperta], esito(aperta, 'non_registrata', { ora_tocco: null }))).toEqual([ms('08:00')]);
    expect(ore([aperta])).toEqual([]);
  });

  it('le dosi uscite dal piano: la riga del registro, con l ora del Mini, e l esito non registrato', () => {
    // SENTINEL_RA_PIN_USCITE
    const riga = {
      farmaco_id: 1, data: '2026-12-28', dose_numero: 1, ora_prevista: '08:00:00', ora_ricalcolata: null,
      ora_effettiva: `${G}T23:55:00`, stato: 'presa',
    };
    const uscita = {
      key: '2026-12-28-1-1', farmacoId: 1, istante: ms('08:00', '2026-12-28'), pillola: ms('23:55'),
    };
    expect(preseDichiarate([], {}, [riga])).toEqual([uscita]);
    const { [uscita.key]: record } = esito(dose(1, '08:00', { giorno: '2026-12-28' }), 'da_verificare', {
      ora_prevista: '08:00', ora_ricalcolata: null, ora_tocco: `${G}T23:55:00`,
    });
    expect(preseDichiarate([], { [uscita.key]: record })).toEqual([uscita]);
    // The two together are one presa.
    expect(preseDichiarate([], { [uscita.key]: record }, [riga])).toEqual([uscita]);
  });
});

describe('regola 4: la dose dopo si sposta solo se resta la prossima (scelta 1 A)', () => {
  const intervallo = (numero, ora, extra) => dose(numero, ora, { tipo: 'intervallo', ...extra });
  const presaA = intervallo(1, '08:00', { stato: 'presa' });
  const prossima = intervallo(2, '16:00');

  it('resta la prossima: si sposta', () => {
    expect(restaLaProssima({ plan: [presaA, prossima], presa: presaA, prossima, istanteNuovo: ms('17:00') })).toBe(true);
  });

  it('un altra dose in mezzo, aperta o chiusa: resta alla sua ora', () => {
    // SENTINEL_RA_PIN_IN_MEZZO
    for (const stato of ['prevista', 'presa']) {
      const inMezzo = intervallo(3, '12:00', { stato });
      expect(restaLaProssima({ plan: [presaA, inMezzo, prossima], presa: presaA, prossima, istanteNuovo: ms('17:00') })).toBe(false);
    }
  });

  it('l ora nuova che raggiunge o supera una dose aperta: resta; una chiusa non conta', () => {
    // SENTINEL_RA_PIN_SCAVALCA
    const con = (stato, ora) => restaLaProssima({
      plan: [presaA, prossima, intervallo(3, '20:00', { stato })], presa: presaA, prossima, istanteNuovo: ms(ora),
    });
    expect(con('prevista', '19:59')).toBe(true);
    expect(con('prevista', '20:00')).toBe(false);
    expect(con('prevista', '21:00')).toBe(false);
    expect(con('presa', '21:00')).toBe(true);
  });

  it('una prossima per numero che viene prima della dose presa resta alla sua ora', () => {
    const mezzanotte = intervallo(2, '00:00');
    expect(restaLaProssima({
      plan: [presaA, mezzanotte], presa: presaA, prossima: mezzanotte, istanteNuovo: ms('16:00'),
    })).toBe(false);
  });
});
