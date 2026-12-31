// ============================================================
// I salvataggi di cui non si sa ancora: restano fra un'apertura e l'altra
// (correzione l del 31/12/2026).
// SENTINEL_FO_PIN_INCERTI_STORE
// ============================================================

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { INCERTI_LS_KEY, leggiIncerti, scriviIncerti } from "./salvataggiStore.js";

const RECORD = {
  codice: "c1",
  nome: "Medrol 16mg",
  nomi: ["Medrol 16mg"],
  farmaco_id: null,
  noti: [1, 2],
  impronta: "x",
  inviata_ms: 1_800_000_000_000,
  stato: "attesa",
};

describe("salvataggiStore", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it("quello che si scrive si rilegge", () => {
    expect(scriviIncerti([RECORD])).toBe(true);
    expect(leggiIncerti()).toEqual([RECORD]);
  });

  it("un record rotto o un testo illeggibile non arrivano allo schermo", () => {
    localStorage.setItem(INCERTI_LS_KEY, JSON.stringify([RECORD, { nome: "senza codice" }]));
    expect(leggiIncerti()).toEqual([RECORD]);
    localStorage.setItem(INCERTI_LS_KEY, "{non json");
    expect(leggiIncerti()).toEqual([]);
  });

  it("la memoria del telefono che si rifiuta non fa cadere niente", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(scriviIncerti([RECORD])).toBe(false);
  });
});
