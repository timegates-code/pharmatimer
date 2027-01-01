// ============================================================
// Che cosa fa il telefono di una risposta del Mini che non si legge.
// Causa 6 della fase 1, decisioni 1 e 2 dell'1/1/2027.
// ============================================================
// Un elenco che non si legge vale come il Mini che non risponde: l'app usa la copia, e
// non la tocca. Una registrazione col suo 2xx e registrata, anche se il contenuto non si
// legge. Di finto c'e solo `fetch`: la catena e quella vera, e la copia e Dexie.
//
// L'ordine conta: `fake-indexeddb/auto` per primo, cosi db.js trova indexedDB.
// SENTINEL_QV_PIN_ILLEGGIBILE

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { db } from '../db.js';
import { ApiRepositoryElenchi } from './ApiRepositoryElenchi.js';
import { LocalRepository } from './LocalRepository.js';
import { SyncRepository } from './SyncRepository.js';
import { ATTESA_REGISTRAZIONE_MS, MARGINE_NON_REGISTRATA_MS } from '../../domain/constants.js';
import { ILLEGGIBILI, miniDiProva } from '../../test/miniDiProva.js';

const IERI = '2027-01-14';
const OGGI = '2027-01-15';
const DOMANI = '2027-01-16';
const FRESCHEZZA = 'pharmatimer.mirrorFreshness';
const LETTA = '2027-01-15T06:00:00.000Z';

const farmaco = (id, nome) => ({ id, nome, tipo_frequenza: 'fisso', dosi_giornaliere: 1, data_inizio: '2026-12-01', attivo: true, demo: false });
const orario = (id, farmaco_id) => ({ id, farmaco_id, dose_numero: 1, offset_minuti: 480, ancora_riferimento: 'assoluto' });
const PRESA = Object.freeze({
  farmaco_id: 1, data: OGGI, dose_numero: 1, stato: 'presa', ora_prevista: '08:00', ora_effettiva: `${OGGI}T08:02:00`,
  delta_minuti: 2, gap_minuti: 2, recupero_minuti: 0,
});
const DI_IERI = Object.freeze({ id: 101, farmaco_id: 2, data: IERI, dose_numero: 1, stato: 'presa', ora_effettiva: `${IERI}T08:00:00` });

const FARMACI_MINI = /^GET \/api\/farmaci$/;
const LETTURE = [
  ['i farmaci', FARMACI_MINI, (r) => r.getFarmaci()],
  ['gli orari, di un farmaco solo', /^GET .*\/2\/orari$/, (r) => r.getAllOrari()],
  ['il registro, di un farmaco solo', /^GET .*\/2\/log\?/, (r) => r.getLogByRange(IERI, DOMANI)],
];

const copia = async () => ({
  farmaci: await db.farmaci.toArray(), orari: await db.orari_base.toArray(), registro: await db.log_assunzioni.toArray(),
});

let mini;
let sync;

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem('pharmatimer.userToken', 'prova');
  if (!db.isOpen()) await db.open();
  await Promise.all([db.farmaci, db.orari_base, db.log_assunzioni, db.outbox].map((t) => t.clear()));
  mini = miniDiProva({
    farmaci: [farmaco(1, 'Medrol 16mg'), farmaco(2, 'Eutirox 50')], orari: [orario(11, 1), orario(21, 2)], registro: [DI_IERI],
  });
  vi.stubGlobal('fetch', mini.fetch);
  const local = new LocalRepository();
  sync = new SyncRepository(new ApiRepositoryElenchi(local), local, { sonda: async () => true });
  // La copia, come l'ha lasciata l'ultima lettura riuscita.
  for (const [, , leggi] of LETTURE) await leggi(sync);
  localStorage.setItem(FRESCHEZZA, LETTA);
  mini.richieste.length = 0;
});
afterEach(() => vi.unstubAllGlobals());

describe('un elenco che non si legge vale come il Mini che non risponde', () => {
  it.each(LETTURE)('%s: l app usa la copia, e non la tocca', async (_che, rotta, leggi) => {
    const prima = await copia();
    const letto = await leggi(sync);
    for (const [come, testo] of ILLEGGIBILI) {
      mini.guasta(rotta, testo, 1);
      expect(await leggi(sync), come).toEqual(letto);
      expect(await copia(), come).toEqual(prima);
      expect(sync.isUnreachable(), come).toBe(true);
    }
    expect(letto.length).toBeGreaterThan(0);
  });

  it('e la copia non diventa piu giovane', async () => {
    mini.guasta(/^GET /, ILLEGGIBILI[2][1]);
    for (const [, , leggi] of LETTURE) await leggi(sync);
    expect(sync.getMirrorFreshness()).toBe(LETTA);
  });

  it('un elenco davvero vuoto resta un elenco vuoto: la copia lo segue, e il Mini risponde', async () => {
    mini.farmaci = [];
    await expect(sync.getFarmaci()).resolves.toEqual([]);
    expect((await db.farmaci.toArray()).map((f) => f.attivo)).toEqual([0, 0]);
    await expect(sync.getAllOrari()).resolves.toEqual([]);
    expect(await db.orari_base.toArray()).toEqual([]);
    expect(sync.isUnreachable()).toBe(false);
  });

  it('dopo un salvataggio di cui non si sa, non dice che il farmaco non c e', async () => {
    const prima = await copia();
    for (const rotta of [FARMACI_MINI, /^GET .*\/2\/orari$/]) {
      mini.guasta(rotta, ILLEGGIBILI[2][1], 1);
      await expect(sync.leggiElenco()).resolves.toBeNull();
    }
    expect(await copia()).toEqual(prima);
  });
});

describe('una registrazione, e una risposta che non si legge', () => {
  it.each(ILLEGGIBILI)('col suo 2xx la presa e registrata: %s', async (_come, testo) => {
    mini.guasta(/^POST /, testo);
    await expect(sync.upsertLogsBatch([PRESA], 'presa')).resolves.toEqual([PRESA]);
    expect(mini.mandate(/^POST /)).toHaveLength(1);
    expect((await copia()).registro).toContainEqual(expect.objectContaining({ farmaco_id: 1, data: OGGI, stato: 'presa' }));
  });

  it.each(ILLEGGIBILI)('dopo un invio incerto la rilettura non dice mai non registrata: %s', async (_come, testo) => {
    mini.spegni(/^POST /);
    mini.guasta(/^GET /, testo);
    const err = await sync.upsertLogsBatch([PRESA], 'presa').catch((e) => e);
    expect(err.esiti).toEqual([expect.objectContaining({ esito: 'da_verificare', causa: 'mini', presa: true })]);

    const oltre = Date.now() - ATTESA_REGISTRAZIONE_MS - MARGINE_NON_REGISTRATA_MS - 1000;
    const r = await sync.rileggiEsiti([{ ...err.esiti[0], inviata_ms: oltre }]);
    expect(r).toMatchObject({ esiti: [{ esito: 'da_verificare' }], registrate: [], risposto: false });
  });

  it('se invece si legge, e la dose non c e, oltre i 70 secondi e non registrata', async () => {
    mini.spegni(/^POST /);
    const err = await sync.upsertLogsBatch([PRESA], 'presa').catch((e) => e);
    const oltre = Date.now() - ATTESA_REGISTRAZIONE_MS - MARGINE_NON_REGISTRATA_MS - 1000;
    const r = await sync.rileggiEsiti([{ ...err.esiti[0], inviata_ms: oltre }]);
    expect(r).toMatchObject({ esiti: [{ esito: 'non_registrata', causa: 'mini' }], risposto: true });
  });

  it('una rimasta sul telefono non parte, se non si legge com e la dose sul Mini', async () => {
    const id = await db.outbox.add({
      stato: 'pending', op: 'presa', client_op_id: 'targa', logs: [PRESA], farmaco_id: 1, data: OGGI, dose_numero: 1,
      created_at: `${OGGI}T07:02:00.000Z`, attempts: 0, parked_reason: null, parked_at: null,
    });
    mini.guasta(/^GET .*\/log\?/, ILLEGGIBILI[2][1]);
    await expect(sync.inviaRimasta(id)).resolves.toMatchObject({ esito: 'non_risponde' });
    expect(mini.mandate(/^POST /)).toEqual([]);
    expect(await db.outbox.count()).toBe(1);
  });
});
