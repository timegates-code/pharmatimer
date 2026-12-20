// ============================================================
// esitiStore -- the outcomes in their two seats (S2a, point 1 A).
// SENTINEL_S2A_ESITI_STORE_SUITE
// ------------------------------------------------------------
// REAL Dexie under fake-indexeddb, imported first so the global exists
// before db.js opens: the worker's copy is read back from the very table
// public/sw-push.js reads.
// ============================================================
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { db, SETTINGS_KEYS } from '../db.js';
import { leggiEsiti, salvaEsiti, scriviCopiaWorker, ESITI_LS_KEY } from './esitiStore.js';

const ESITO = Object.freeze({
  chiave: '2026-12-20-3-1',
  farmaco_id: 3,
  data: '2026-12-20',
  dose_numero: 1,
  esito: 'da_verificare',
  causa: 'mini',
  presa: true,
  ora_tocco: '2026-12-20T08:02:00',
});

beforeEach(async () => {
  localStorage.clear();
  if (!db.isOpen()) await db.open();
  await db.impostazioni_app.clear();
});

describe('esitiStore -- localStorage, la sede della app', () => {
  it('salva e rilegge la mappa', () => {
    expect(salvaEsiti({ [ESITO.chiave]: ESITO })).toBe(true);
    expect(leggiEsiti()).toEqual({ [ESITO.chiave]: ESITO });
  });

  it('scarta i record coi buchi e le chiavi che non tornano', () => {
    localStorage.setItem(
      ESITI_LS_KEY,
      JSON.stringify({
        [ESITO.chiave]: ESITO,
        storta: { ...ESITO, chiave: 'altra' },
        bucata: { chiave: 'bucata', esito: 'da_verificare' },
      })
    );
    expect(Object.keys(leggiEsiti())).toEqual([ESITO.chiave]);
  });

  it('niente o illeggibile: una mappa vuota, mai un lancio', () => {
    expect(leggiEsiti()).toEqual({});
    localStorage.setItem(ESITI_LS_KEY, '{non json');
    expect(leggiEsiti()).toEqual({});
    localStorage.setItem(ESITI_LS_KEY, '[1,2]');
    expect(leggiEsiti()).toEqual({});
  });
});

describe('esitiStore -- la copia del worker in impostazioni_app', () => {
  it('scrive la lista sotto la chiave che il worker legge', async () => {
    // SENTINEL_S2A_PIN_COPIA_WORKER
    const voci = [{ farmaco_id: 3, data: '2026-12-20', dose_numero: 1, ora_tocco: '2026-12-20T08:02:00' }];
    await expect(scriviCopiaWorker(voci)).resolves.toBe(true);
    const riga = await db.impostazioni_app.get(SETTINGS_KEYS.ESITI_REGISTRAZIONE);
    expect(SETTINGS_KEYS.ESITI_REGISTRAZIONE).toBe('esiti_registrazione');
    expect(riga.valore).toEqual(voci);
  });

  it('una lista non valida diventa vuota', async () => {
    await scriviCopiaWorker(null);
    const riga = await db.impostazioni_app.get(SETTINGS_KEYS.ESITI_REGISTRAZIONE);
    expect(riga.valore).toEqual([]);
  });
});
