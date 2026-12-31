// ============================================================
// Salvare ed eliminare un farmaco: tre esiti, e mai il falso.
// Decisione 3 del 31/12/2026, causa 4 della fase 1.
// ============================================================
// La richiesta al Mini (salvaFarmacoMini.js), `_api` e `_local` sono finti:
// nessun test arriva alla rete.
// SENTINEL_FO_PIN_SYNC_SALVA

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const { salvaFarmacoMini } = vi.hoisted(() => ({ salvaFarmacoMini: vi.fn() }));
vi.mock("./salvaFarmacoMini.js", () => ({ salvaFarmacoMini }));

import { SyncRepository } from "./SyncRepository.js";
import { RepositoryError } from "./RepositoryError.js";
import { ATTESA_REGISTRAZIONE_MS } from "../../domain/constants.js";

const FARMACO = { id: 42, nome: "Medrol 16mg", attivo: 1 };
const ORARI = [{ id: 31, farmaco_id: 42, dose_numero: 1 }];
const ARGOMENTI = { id: null, farmaco: { nome: "Medrol 16mg" }, orari: [{ dose_numero: 1 }], invio: { id: "c1", n: 1 } };

function crea({ api = {}, local = {} } = {}) {
  const a = {
    deleteFarmaco: vi.fn().mockResolvedValue(undefined),
    getFarmaci: vi.fn().mockResolvedValue([FARMACO]),
    getOrariByFarmaco: vi.fn().mockResolvedValue(ORARI),
    ...api,
  };
  const l = {
    specchiaFarmaco: vi.fn().mockResolvedValue(undefined),
    deleteFarmaco: vi.fn().mockResolvedValue(undefined),
    mirrorFarmaci: vi.fn().mockResolvedValue(undefined),
    mirrorOrari: vi.fn().mockResolvedValue(undefined),
    getFarmaci: vi.fn().mockResolvedValue([{ id: 9, nome: "dalla copia" }]),
    getAllOrari: vi.fn().mockResolvedValue([]),
    ...local,
  };
  return { a, l, sync: new SyncRepository(a, l, { sonda: vi.fn().mockResolvedValue(true) }) };
}

const errore = (codice, messaggio = "x") => new RepositoryError({ code: codice, message: messaggio });

beforeEach(() => {
  localStorage.clear();
  salvaFarmacoMini.mockReset();
  salvaFarmacoMini.mockResolvedValue({ farmaco: FARMACO, orari: ORARI });
});
afterEach(() => {
  delete navigator.onLine;
  vi.useRealTimers();
});

describe("SyncRepository.salvaFarmaco", () => {
  it("salvato: rende quello che il Mini ha scritto, dopo averlo messo nella copia del telefono", async () => {
    const { a, l, sync } = crea();
    const r = await sync.salvaFarmaco(ARGOMENTI);
    expect(salvaFarmacoMini).toHaveBeenCalledTimes(1);
    expect(salvaFarmacoMini).toHaveBeenCalledWith(a, ARGOMENTI);
    expect(l.specchiaFarmaco).toHaveBeenCalledWith(FARMACO, ORARI);
    expect(r).toEqual({ farmaco: FARMACO, orari: ORARI, copia: true });
    expect(sync.isUnreachable()).toBe(false);
  });

  it("salvato, ma la copia non si scrive: resta salvato, e lo dice", async () => {
    const { sync } = crea({ local: { specchiaFarmaco: vi.fn().mockRejectedValue(new Error("piena")) } });
    await expect(sync.salvaFarmaco(ARGOMENTI)).resolves.toEqual({ farmaco: FARMACO, orari: ORARI, copia: false });
  });

  it("telefono senza rete prima dell invio: non salvato, e non parte niente", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    const { sync } = crea();
    const err = await sync.salvaFarmaco(ARGOMENTI).catch((e) => e);
    expect(err).toMatchObject({ code: "SALVATAGGIO", esito: "non_salvato", causa: "offline" });
    expect(salvaFarmacoMini).not.toHaveBeenCalled();
  });

  it.each([
    ["CONSTRAINT_VIOLATION", "rifiuto"],
    ["CONFLICT", "rifiuto"],
    ["GENERIC", "rifiuto"],
    ["NOT_FOUND", "assente"],
    ["UNAUTHORIZED", "accesso"],
    ["FORBIDDEN", "accesso"],
  ])("il Mini ha detto no (%s): non salvato, col motivo", async (codice, causa) => {
    salvaFarmacoMini.mockRejectedValue(errore(codice, "La data di inizio e gia passata."));
    const { l, sync } = crea();
    const err = await sync.salvaFarmaco(ARGOMENTI).catch((e) => e);
    expect(err).toMatchObject({ code: "SALVATAGGIO", esito: "non_salvato", causa, motivo: "La data di inizio e gia passata." });
    expect(l.specchiaFarmaco).not.toHaveBeenCalled();
    expect(sync.isUnreachable()).toBe(false);
  });

  it.each([["DB_UNAVAILABLE"], ["RISPOSTA_ILLEGGIBILE"]])("nessuna conferma (%s): non si sa, mai non salvato", async (codice) => {
    salvaFarmacoMini.mockRejectedValue(errore(codice));
    const { sync } = crea();
    const err = await sync.salvaFarmaco(ARGOMENTI).catch((e) => e);
    expect(err).toMatchObject({ code: "SALVATAGGIO", esito: "non_si_sa" });
  });

  it("un errore senza codice: non si sa", async () => {
    salvaFarmacoMini.mockRejectedValue(new TypeError("boh"));
    const { sync } = crea();
    await expect(sync.salvaFarmaco(ARGOMENTI)).rejects.toMatchObject({ esito: "non_si_sa" });
  });

  it("nessuna risposta entro l attesa: non si sa; la fine tardiva dice salvato e scrive la copia", async () => {
    vi.useFakeTimers();
    let risolvi;
    salvaFarmacoMini.mockImplementation(() => new Promise((r) => { risolvi = r; }));
    const { l, sync } = crea();
    const p = sync.salvaFarmaco(ARGOMENTI).catch((e) => e);
    await vi.advanceTimersByTimeAsync(ATTESA_REGISTRAZIONE_MS);
    const err = await p;
    expect(err).toMatchObject({ code: "SALVATAGGIO", esito: "non_si_sa" });
    expect(sync.isUnreachable()).toBe(true);
    expect(l.specchiaFarmaco).not.toHaveBeenCalled();

    risolvi({ farmaco: FARMACO, orari: ORARI });
    await expect(err.seguito).resolves.toMatchObject({ esito: "salvato", farmaco: FARMACO, orari: ORARI });
    expect(l.specchiaFarmaco).toHaveBeenCalledTimes(1);
    expect(sync.isUnreachable()).toBe(false);
  });

  it("la fine tardiva che e un rifiuto dice non salvato, e una caduta non dice niente", async () => {
    vi.useFakeTimers();
    for (const [codice, esito] of [["CONSTRAINT_VIOLATION", "non_salvato"], ["DB_UNAVAILABLE", "non_si_sa"]]) {
      let rifiuta;
      salvaFarmacoMini.mockImplementation(() => new Promise((_r, no) => { rifiuta = no; }));
      const { sync } = crea();
      const p = sync.salvaFarmaco(ARGOMENTI).catch((e) => e);
      await vi.advanceTimersByTimeAsync(ATTESA_REGISTRAZIONE_MS);
      const err = await p;
      rifiuta(errore(codice, "no"));
      await expect(err.seguito).resolves.toMatchObject({ esito });
    }
  });

  it("il farmaco c e e gli orari no: lo dice, col numero del farmaco", async () => {
    salvaFarmacoMini.mockRejectedValue(Object.assign(errore("ORARI_NON_CONFERMATI"), { farmacoId: 42 }));
    const { sync } = crea();
    await expect(sync.salvaFarmaco(ARGOMENTI)).rejects.toMatchObject({
      code: "SALVATAGGIO", esito: "orari_non_confermati", farmacoId: 42,
    });
  });
});

describe("SyncRepository.deleteFarmaco", () => {
  it("eliminato: sparisce anche dalla copia del telefono", async () => {
    const { a, l, sync } = crea();
    await sync.deleteFarmaco(42);
    expect(a.deleteFarmaco).toHaveBeenCalledWith(42);
    expect(l.deleteFarmaco).toHaveBeenCalledWith(42);
  });

  it("gia eliminato (404): non e un errore", async () => {
    const { l, sync } = crea({ api: { deleteFarmaco: vi.fn().mockRejectedValue(errore("NOT_FOUND")) } });
    await expect(sync.deleteFarmaco(42)).resolves.toBeUndefined();
    expect(l.deleteFarmaco).toHaveBeenCalledWith(42);
  });

  it("un altro no del Mini: non eliminato, col motivo, e la copia non si tocca", async () => {
    const { l, sync } = crea({ api: { deleteFarmaco: vi.fn().mockRejectedValue(errore("GENERIC", "no")) } });
    await expect(sync.deleteFarmaco(42)).rejects.toMatchObject({ code: "SALVATAGGIO", esito: "non_salvato", causa: "rifiuto", motivo: "no" });
    expect(l.deleteFarmaco).not.toHaveBeenCalled();
  });

  it("senza rete prima dell invio: non eliminato, e non parte niente", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    const { a, sync } = crea();
    await expect(sync.deleteFarmaco(42)).rejects.toMatchObject({ code: "SALVATAGGIO", esito: "non_salvato", causa: "offline" });
    expect(a.deleteFarmaco).not.toHaveBeenCalled();
  });

  it("nessuna risposta: non si sa, e la copia non si tocca", async () => {
    vi.useFakeTimers();
    const { l, sync } = crea({ api: { deleteFarmaco: vi.fn(() => new Promise(() => {})) } });
    const p = sync.deleteFarmaco(42).catch((e) => e);
    await vi.advanceTimersByTimeAsync(ATTESA_REGISTRAZIONE_MS);
    expect(await p).toMatchObject({ code: "SALVATAGGIO", esito: "non_si_sa" });
    expect(l.deleteFarmaco).not.toHaveBeenCalled();
  });
});

describe("SyncRepository.leggiElenco", () => {
  it("legge farmaci e orari dal Mini e li mette nella copia", async () => {
    const { l, sync } = crea();
    await expect(sync.leggiElenco()).resolves.toEqual({ farmaci: [FARMACO], orari: ORARI });
    expect(l.mirrorFarmaci).toHaveBeenCalledWith([FARMACO]);
    expect(l.mirrorOrari).toHaveBeenCalledWith(ORARI);
  });

  it("se il Mini non risponde rende null, e mai la copia: dalla copia non si dice che un farmaco non c e", async () => {
    const { l, sync } = crea({ api: { getOrariByFarmaco: vi.fn().mockRejectedValue(errore("DB_UNAVAILABLE")) } });
    await expect(sync.leggiElenco()).resolves.toBeNull();
    expect(l.getFarmaci).not.toHaveBeenCalled();
    expect(l.mirrorFarmaci).not.toHaveBeenCalled();
  });

  it("oltre l attesa rende null", async () => {
    vi.useFakeTimers();
    const { sync } = crea({ api: { getFarmaci: vi.fn(() => new Promise(() => {})) } });
    const p = sync.leggiElenco();
    await vi.advanceTimersByTimeAsync(ATTESA_REGISTRAZIONE_MS);
    await expect(p).resolves.toBeNull();
  });
});
