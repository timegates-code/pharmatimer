// @vitest-environment node
// ============================================================
// LocalRepository: il farmaco coi suoi orari, tutto o niente, su Dexie vero.
// L'app senza Mini salva come prima (causa 4, decisione 3 del 31/12/2026).
// SENTINEL_FO_PIN_LOCALE_SALVA
// ============================================================

import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { db } from "../db.js";
import { LocalRepository } from "./LocalRepository.js";

const repo = new LocalRepository();
const RIGHE = [
  { dose_numero: 1, offset_minuti: 480, ancora_riferimento: "assoluto" },
  { dose_numero: 2, offset_minuti: 1200, ancora_riferimento: "assoluto" },
];

beforeEach(async () => {
  if (!db.isOpen()) await db.open();
  await db.transaction("rw", db.farmaci, db.orari_base, async () => {
    await db.farmaci.clear();
    await db.orari_base.clear();
  });
});
afterEach(() => vi.restoreAllMocks());

describe("LocalRepository.salvaFarmaco", () => {
  it("nuovo: scrive farmaco e orari e li rende coi loro numeri", async () => {
    const r = await repo.salvaFarmaco({ id: null, farmaco: { nome: "Medrol", attivo: 1 }, orari: RIGHE, invio: { id: "c1", n: 1 } });
    expect(r.copia).toBe(true);
    expect(r.farmaco).toMatchObject({ nome: "Medrol", attivo: 1, id: expect.any(Number) });
    expect(r.orari).toHaveLength(2);
    expect(r.orari.every((o) => o.farmaco_id === r.farmaco.id && Number.isInteger(o.id))).toBe(true);
    expect(await db.farmaci.get(r.farmaco.id)).toEqual(r.farmaco);
    expect(await repo.getOrariByFarmaco(r.farmaco.id)).toEqual(r.orari);
  });

  it("modifica: cambia il farmaco e sostituisce i suoi orari, non quelli degli altri", async () => {
    await db.farmaci.bulkPut([{ id: 5, nome: "Medrol", note: "a", attivo: 1 }, { id: 6, nome: "Altro", attivo: 1 }]);
    await db.orari_base.bulkPut([{ id: 1, farmaco_id: 5, dose_numero: 1 }, { id: 2, farmaco_id: 6, dose_numero: 1 }]);
    const r = await repo.salvaFarmaco({ id: 5, farmaco: { id: 5, nome: "Medrol 16mg", note: null, attivo: 1 }, orari: RIGHE, invio: null });
    expect(r.farmaco).toMatchObject({ id: 5, nome: "Medrol 16mg", note: null });
    expect((await db.orari_base.toArray()).map((o) => o.farmaco_id).sort()).toEqual([5, 5, 6]);
  });

  it("caduto a meta non resta niente: ne il farmaco ne gli orari", async () => {
    vi.spyOn(db.orari_base, "bulkAdd").mockImplementation(() => {
      throw new Error("guasto fra il farmaco e gli orari");
    });
    await expect(
      repo.salvaFarmaco({ id: null, farmaco: { nome: "Medrol", attivo: 1 }, orari: RIGHE, invio: null }),
    ).rejects.toMatchObject({ code: "TRANSACTION_ABORT" });
    expect(await db.farmaci.count()).toBe(0);
    expect(await db.orari_base.count()).toBe(0);
  });
});

describe("LocalRepository.specchiaFarmaco e leggiElenco", () => {
  it("la copia prende il farmaco e gli orari del Mini, coi numeri del Mini", async () => {
    await db.orari_base.bulkPut([{ id: 1, farmaco_id: 42, dose_numero: 1 }, { id: 2, farmaco_id: 6, dose_numero: 1 }]);
    await repo.specchiaFarmaco({ id: 42, nome: "Medrol", attivo: 1 }, [{ id: 31, farmaco_id: 42, dose_numero: 1 }]);
    expect(await db.farmaci.get(42)).toMatchObject({ nome: "Medrol", attivo: 1 });
    expect((await db.orari_base.toArray()).map((o) => o.id).sort()).toEqual([2, 31]);
  });

  it("senza Mini l elenco e quello del telefono: i farmaci attivi e gli orari", async () => {
    await db.farmaci.bulkPut([{ id: 5, nome: "A", attivo: 1 }, { id: 6, nome: "B", attivo: 0 }]);
    await db.orari_base.bulkPut([{ id: 1, farmaco_id: 5, dose_numero: 1 }]);
    const r = await repo.leggiElenco();
    expect(r.farmaci.map((f) => f.id)).toEqual([5]);
    expect(r.orari.map((o) => o.id)).toEqual([1]);
  });
});
