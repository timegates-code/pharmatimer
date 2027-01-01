// ============================================================
// SyncRepository — unit tests (CS-3, par.22.198-sexvicies; S2a).
// ============================================================
//
// Scope: the guardian in isolation. `_api` and `_local` are mocked with
// spies; Dexie is NOT touched here (the mirror reconciliation is covered
// against real Dexie in LocalRepository.mirror.test.js).
//
// Covers:
//   - completeness (anti-drift net): every PUBLIC method of
//     ApiRepository.prototype is present on SyncRepository.prototype.
//   - guarded reads success: mirror-write called with server data +
//     server data returned + freshness bumped AFTER the mirror.
//   - fallback on DB_UNAVAILABLE: local mirror returned, no bump.
//   - propagation: UNAUTHORIZED / generic errors re-thrown, no fallback.
//   - S2a: the registration IN LINE (nothing queued, nothing sent later by
//     itself, the outcomes classified), the elements left by the old queue
//     (sent only on a tap, after a reread), and the latch.
//
// jsdom environment (default): real localStorage for freshness; globals
// off (explicit imports), matching vitest.config.js.

// SENTINEL_QOCT_IMPORT_AFTEREACH
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { SyncRepository } from "./SyncRepository.js";
import { ApiRepository } from "./ApiRepository.js";
import {
  ATTESA_REGISTRAZIONE_MS,
  MARGINE_NON_REGISTRATA_MS,
} from "../../domain/constants.js";

const FRESH_KEY = "pharmatimer.mirrorFreshness";

function makeApi(overrides = {}) {
  return {
    getFarmaci: vi.fn().mockResolvedValue([]),
    getAllOrari: vi.fn().mockResolvedValue([]),
    getLogByRange: vi.fn().mockResolvedValue([]),
    // S2a: the bare reread of one farmaco on one day.
    getLogByFarmacoData: vi.fn().mockResolvedValue([]),
    // Signatures transcribed from the real contract in IRepository.js --
    // upsertLog(farmacoId, data, doseNumero, patch) and upsertLogsBatch(logs).
    upsertLog: vi.fn().mockResolvedValue({}),
    upsertLogsBatch: vi.fn().mockResolvedValue([]),
    ...overrides,
  };
}

function makeLocal(overrides = {}) {
  return {
    mirrorFarmaci: vi.fn().mockResolvedValue(undefined),
    mirrorOrari: vi.fn().mockResolvedValue(undefined),
    mirrorLogWindow: vi.fn().mockResolvedValue(undefined),
    getFarmaci: vi.fn().mockResolvedValue([]),
    getAllOrari: vi.fn().mockResolvedValue([]),
    getLogByRange: vi.fn().mockResolvedValue([]),
    withTransaction: vi.fn(async (mode, storeNames, fn) => fn()),
    upsertLogsBatch: vi.fn().mockResolvedValue([]),
    outboxEnqueue: vi.fn().mockResolvedValue(undefined),
    outboxNextPending: vi.fn().mockResolvedValue(null),
    outboxRemove: vi.fn().mockResolvedValue(undefined),
    outboxPark: vi.fn().mockResolvedValue(undefined),
    outboxNextPendingAfter: vi.fn().mockResolvedValue(null),
    outboxBumpAttempts: vi.fn().mockResolvedValue(1),
    outboxGet: vi.fn().mockResolvedValue(null),
    outboxList: vi.fn().mockResolvedValue([]),
    // FAIL-CLOSED default: a delivery that forgets to declare its farmaco
    // PARKS instead of dropping in silence.
    getFarmaco: vi.fn().mockResolvedValue(null),
    ...overrides,
  };
}

// The external probe, injected: no test reaches the network.
const SONDA_OK = () => vi.fn().mockResolvedValue(true);
const SONDA_KO = () => vi.fn().mockResolvedValue(false);

// Sagoma TRASCRITTA da outboxSplitter.makeElement (undici campi piu lo `id`
// Dexie). I tre campi primari derivano da logs[0], come fa la produzione.
function elemento(id, patch = {}) {
  const riga = {
    farmaco_id: 1,
    data: "2026-07-24",
    dose_numero: 1,
    stato: "presa",
    ...(patch.riga || {}),
  };
  return {
    id,
    stato: patch.stato || "pending",
    op: patch.op || "presa",
    client_op_id: "targa-" + id,
    logs: [riga],
    farmaco_id: riga.farmaco_id,
    data: riga.data,
    dose_numero: riga.dose_numero,
    created_at: patch.created_at || "2026-07-24T13:05:00.000Z",
    attempts: 0,
    parked_reason: null,
    parked_at: null,
  };
}

const PRESA = Object.freeze({
  farmaco_id: 1,
  data: "2026-07-24",
  dose_numero: 2,
  stato: "presa",
  ora_effettiva: "2026-07-24T08:02:00",
});
const RICALC = Object.freeze({
  farmaco_id: 1,
  data: "2026-07-24",
  dose_numero: 3,
  stato: "ricalcolata",
  ora_ricalcolata: "2026-07-24T16:02",
});
const SALTATA_1 = Object.freeze({
  farmaco_id: 1,
  data: "2026-07-24",
  dose_numero: 1,
  stato: "saltata",
});

describe("SyncRepository", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe("completeness (anti-drift net)", () => {
    it("expone ogni metodo pubblico di ApiRepository.prototype", () => {
      const publicApi = Object.getOwnPropertyNames(
        ApiRepository.prototype
      ).filter((n) => n !== "constructor" && !n.startsWith("_"));
      expect(publicApi.length).toBeGreaterThan(0);
      for (const name of publicApi) {
        expect(
          typeof SyncRepository.prototype[name],
          `manca il metodo ${name}`
        ).toBe("function");
      }
    });
  });

  describe("getFarmaci (guarded read)", () => {
    it("successo: mirrorFarmaci(server) + ritorna il dato server", async () => {
      const server = [{ id: 1, attivo: 1 }];
      const api = makeApi({ getFarmaci: vi.fn().mockResolvedValue(server) });
      const local = makeLocal();
      const sync = new SyncRepository(api, local);
      const res = await sync.getFarmaci({ soloAttivi: true });
      expect(res).toBe(server);
      expect(api.getFarmaci).toHaveBeenCalledWith({ soloAttivi: true });
      expect(local.mirrorFarmaci).toHaveBeenCalledWith(server);
    });

    it("freschezza: bump DOPO il mirror-write, mai prima", async () => {
      localStorage.setItem(FRESH_KEY, "OLD");
      let duringMirror = null;
      const server = [{ id: 1, attivo: 1 }];
      const api = makeApi({ getFarmaci: vi.fn().mockResolvedValue(server) });
      const local = makeLocal({
        mirrorFarmaci: vi.fn().mockImplementation(async () => {
          duringMirror = localStorage.getItem(FRESH_KEY);
        }),
      });
      const sync = new SyncRepository(api, local);
      await sync.getFarmaci();
      expect(duringMirror).toBe("OLD"); // not bumped yet during mirror
      expect(localStorage.getItem(FRESH_KEY)).not.toBe("OLD"); // bumped after
    });

    it("fallback DB_UNAVAILABLE: specchio soloAttivi, nessun bump", async () => {
      const mirrored = [{ id: 7, attivo: 1 }];
      const api = makeApi({
        getFarmaci: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
      });
      const local = makeLocal({
        getFarmaci: vi.fn().mockResolvedValue(mirrored),
      });
      const sync = new SyncRepository(api, local);
      const res = await sync.getFarmaci();
      expect(res).toBe(mirrored);
      expect(local.getFarmaci).toHaveBeenCalledWith({ soloAttivi: true });
      expect(local.mirrorFarmaci).not.toHaveBeenCalled();
      expect(sync.getMirrorFreshness()).toBeNull();
    });

    it("UNAUTHORIZED propaga (nessun fallback)", async () => {
      const err = { code: "UNAUTHORIZED" };
      const api = makeApi({ getFarmaci: vi.fn().mockRejectedValue(err) });
      const local = makeLocal();
      const sync = new SyncRepository(api, local);
      await expect(sync.getFarmaci()).rejects.toBe(err);
      expect(local.getFarmaci).not.toHaveBeenCalled();
    });
  });

  describe("getAllOrari (guarded read)", () => {
    it("successo: mirrorOrari(server) + ritorna il dato server", async () => {
      const server = [{ id: 1, farmaco_id: 2 }];
      const api = makeApi({ getAllOrari: vi.fn().mockResolvedValue(server) });
      const local = makeLocal();
      const sync = new SyncRepository(api, local);
      const res = await sync.getAllOrari();
      expect(res).toBe(server);
      expect(local.mirrorOrari).toHaveBeenCalledWith(server);
    });

    it("fallback DB_UNAVAILABLE: specchio getAllOrari(), nessun mirror", async () => {
      const mirrored = [{ id: 3 }];
      const api = makeApi({
        getAllOrari: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
      });
      const local = makeLocal({
        getAllOrari: vi.fn().mockResolvedValue(mirrored),
      });
      const sync = new SyncRepository(api, local);
      const res = await sync.getAllOrari();
      expect(res).toBe(mirrored);
      expect(local.getAllOrari).toHaveBeenCalled();
      expect(local.mirrorOrari).not.toHaveBeenCalled();
    });

    it("errore generico propaga (nessun fallback)", async () => {
      const err = { code: "GENERIC" };
      const api = makeApi({ getAllOrari: vi.fn().mockRejectedValue(err) });
      const local = makeLocal();
      const sync = new SyncRepository(api, local);
      await expect(sync.getAllOrari()).rejects.toBe(err);
      expect(local.getAllOrari).not.toHaveBeenCalled();
    });
  });

  describe("getLogByRange (guarded read)", () => {
    it("successo: mirrorLogWindow(server, da, a) + ritorna lo specchio RILETTO", async () => {
      // CS-4 S2c-2b (c4) + voce 38. The guard no longer returns the raw
      // server payload: it returns the mirror RE-READ after the write, so
      // the rows held by a live outbox promise survive the snapshot
      // (14.4.4, M1/M2). Referential identity with `server` is broken BY
      // CONSTRUCTION -- dovuto realignment, not a regression.
      // SENTINEL_S2C2B_REREAD_TEST
      const server = [{ id: 1, farmaco_id: 10, data: "2026-07-10" }];
      const riletto = [
        { id: 1, farmaco_id: 10, data: "2026-07-10", stato: "presa" },
      ];
      const api = makeApi({ getLogByRange: vi.fn().mockResolvedValue(server) });
      const local = makeLocal({
        getLogByRange: vi.fn().mockResolvedValue(riletto),
      });
      const sync = new SyncRepository(api, local);
      const res = await sync.getLogByRange("2026-07-05", "2026-07-15");
      expect(res).toBe(riletto);
      expect(res).not.toBe(server);
      expect(local.mirrorLogWindow).toHaveBeenCalledWith(
        server,
        "2026-07-05",
        "2026-07-15"
      );
      expect(local.getLogByRange).toHaveBeenCalledWith(
        "2026-07-05",
        "2026-07-15"
      );
    });

    it("fallback DB_UNAVAILABLE: specchio getLogByRange(da, a)", async () => {
      const mirrored = [{ id: 9 }];
      const api = makeApi({
        getLogByRange: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
      });
      const local = makeLocal({
        getLogByRange: vi.fn().mockResolvedValue(mirrored),
      });
      const sync = new SyncRepository(api, local);
      const res = await sync.getLogByRange("2026-07-05", "2026-07-15");
      expect(res).toBe(mirrored);
      expect(local.getLogByRange).toHaveBeenCalledWith(
        "2026-07-05",
        "2026-07-15"
      );
      expect(local.mirrorLogWindow).not.toHaveBeenCalled();
    });

    it("clinico: il server dice prevista, lo specchio dice presa -- affiora presa", async () => {
      // SENTINEL_S2C2B_PIN_REREAD
      // Distinct from the pin above, which fixes referential identity
      // ONLY. Here the CONTENT is the point: a live outbox promise holds
      // the dose as `presa` in the mirror while the server snapshot still
      // says `prevista`. Returning the snapshot would send the card back
      // to "da prendere" (M1) and make the queued gesture look lost (M2),
      // so the re-read must win and the server value must NOT surface.
      const server = [
        {
          id: 1,
          farmaco_id: 10,
          data: "2026-07-10",
          dose_numero: 1,
          stato: "prevista",
        },
      ];
      const riletto = [
        {
          id: 1,
          farmaco_id: 10,
          data: "2026-07-10",
          dose_numero: 1,
          stato: "presa",
        },
      ];
      const api = makeApi({ getLogByRange: vi.fn().mockResolvedValue(server) });
      const local = makeLocal({
        getLogByRange: vi.fn().mockResolvedValue(riletto),
      });
      const sync = new SyncRepository(api, local);
      const res = await sync.getLogByRange("2026-07-05", "2026-07-15");
      expect(res.map((r) => r.stato)).toEqual(["presa"]);
      expect(res.some((r) => r.stato === "prevista")).toBe(false);
    });
  });

  describe("forwarders", () => {
    it("delegano a _api (campione: getProfili, upsertLog, withTransaction)", async () => {
      const api = makeApi({
        getProfili: vi.fn().mockResolvedValue(["p"]),
        upsertLog: vi.fn().mockResolvedValue({ id: 1 }),
        withTransaction: vi.fn().mockResolvedValue("tx"),
      });
      const local = makeLocal();
      const sync = new SyncRepository(api, local);

      expect(await sync.getProfili()).toEqual(["p"]);
      await sync.upsertLog(1, "2026-07-10", 1, { stato: "presa" });
      expect(api.upsertLog).toHaveBeenCalledWith(1, "2026-07-10", 1, {
        stato: "presa",
      });
      const fn = async () => {};
      expect(await sync.withTransaction("rw", ["farmaci"], fn)).toBe("tx");
      expect(api.withTransaction).toHaveBeenCalledWith("rw", ["farmaci"], fn);
    });

    it("getLogByData forwarda raw a _api (nessun mirror)", async () => {
      const api = makeApi({
        getLogByData: vi.fn().mockResolvedValue(["row"]),
      });
      const local = makeLocal();
      const sync = new SyncRepository(api, local);
      expect(await sync.getLogByData("2026-07-10")).toEqual(["row"]);
      expect(api.getLogByData).toHaveBeenCalledWith("2026-07-10");
      expect(local.mirrorLogWindow).not.toHaveBeenCalled();
    });
  });

  // ==========================================================
  // Coda offline -- lettura disponibile (CS-5.5 parte 2)
  // ==========================================================
  // SENTINEL_QTIRANTE_PIN_FORWARD_LOCAL
  // Q-RINTOCCO-2=A. `outboxCounts` NON e un forwarder del blocco dei 27:
  // quelli vanno a `_api`, questo va a `_local`. E la ragione per cui la
  // rete di completezza qui sopra -- che cammina ApiRepository.prototype
  // -- non lo incontra, e il conteggio di 27 resta vero.
  describe("outboxCounts (lettura della coda, CS-5.5)", () => {
    it("inoltra a _local e restituisce il suo valore", async () => {
      const api = makeApi();
      const local = makeLocal({
        outboxCounts: vi.fn().mockResolvedValue({ pending: 2, parked: 1 }),
      });
      const sync = new SyncRepository(api, local);

      await expect(sync.outboxCounts()).resolves.toEqual({
        pending: 2,
        parked: 1,
      });
      expect(local.outboxCounts).toHaveBeenCalledTimes(1);
    });

    it("un rifiuto di _local ARRIVA al chiamante e non diventa uno zero", async () => {
      // SENTINEL_QTIRANTE_PIN_FORWARD_REJECT
      // Q-TIRANTE-1=A si regge su questo: se qualcuno lo assorbisse qui
      // restituendo {0,0}, le rimaste si dipingerebbero assenti mentre ci
      // sono: M2.
      const api = makeApi();
      const local = makeLocal({
        outboxCounts: vi.fn().mockRejectedValue(new Error("DB_UNAVAILABLE")),
      });
      const sync = new SyncRepository(api, local);

      await expect(sync.outboxCounts()).rejects.toThrow("DB_UNAVAILABLE");
    });
  });

  // ==========================================================
  // S2a -- la registrazione in linea (decisione 1 del 12/11)
  // ==========================================================
  // SENTINEL_S2A_PIN_IN_LINEA
  // Niente si annota prima della risposta del Mini e niente resta in coda:
  // la richiesta parte adesso, fallisce a vista e il suo esito si
  // classifica dose per dose.
  describe("registrazione in linea (S2a)", () => {
    afterEach(() => {
      delete navigator.onLine;
      vi.useRealTimers();
    });

    it("riuscita: UNA richiesta, nulla in coda, e la copia locale si scrive DOPO la risposta", async () => {
      const ordine = [];
      const api = makeApi({
        upsertLog: vi.fn(async () => {
          ordine.push("mini");
          return { id: 5, stato: "presa" };
        }),
      });
      const local = makeLocal({
        upsertLogsBatch: vi.fn(async () => {
          ordine.push("copia");
          return [];
        }),
      });
      const sync = new SyncRepository(api, local, { sonda: SONDA_OK() });

      await expect(sync.upsertLogsBatch([PRESA], "presa")).resolves.toEqual([PRESA]);
      expect(api.upsertLog).toHaveBeenCalledTimes(1);
      expect(api.upsertLog.mock.calls[0][3]).toMatchObject({
        stato: "presa",
        client_op_id: expect.any(String),
      });
      expect(local.outboxEnqueue).not.toHaveBeenCalled();
      expect(local.withTransaction).not.toHaveBeenCalled();
      expect(ordine.slice(0, 2)).toEqual(["mini", "copia"]);
    });

    it("s.6.259: la coppia atomica viaggia come UNA sola richiesta", async () => {
      const api = makeApi();
      const sync = new SyncRepository(api, makeLocal(), { sonda: SONDA_OK() });

      await sync.upsertLogsBatch([PRESA, RICALC], "presa");

      expect(api.upsertLogsBatch).toHaveBeenCalledTimes(1);
      const [righe] = api.upsertLogsBatch.mock.calls[0];
      expect(righe.map((r) => r.dose_numero)).toEqual([2, 3]);
      // UNA targa per la coppia, sulle due copie.
      expect(righe[0].client_op_id).toBe(righe[1].client_op_id);
      expect(api.upsertLog).not.toHaveBeenCalled();
    });

    it("in linea: saltata e coppia partono IN ORDINE, una richiesta per elemento", async () => {
      const ordine = [];
      const api = makeApi({
        upsertLog: vi.fn(async (fid, data, dose) => {
          ordine.push(`singola-${dose}`);
          return {};
        }),
        upsertLogsBatch: vi.fn(async (righe) => {
          ordine.push(`coppia-${righe[0].dose_numero}`);
          return [{}, {}];
        }),
      });
      const sync = new SyncRepository(api, makeLocal(), { sonda: SONDA_OK() });

      await sync.upsertLogsBatch([SALTATA_1, PRESA, RICALC], "presa");

      expect(ordine).toEqual(["singola-1", "coppia-2"]);
    });

    it("offline prima dello invio: nessuna richiesta, e NON REGISTRATA per certo", async () => {
      // SENTINEL_S2A_PIN_OFFLINE
      Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
      const api = makeApi();
      const sonda = SONDA_OK();
      const sync = new SyncRepository(api, makeLocal(), { sonda });

      const err = await sync.upsertLogsBatch([PRESA], "presa").catch((e) => e);

      expect(err.code).toBe("REGISTRAZIONE");
      expect(err.esiti).toHaveLength(1);
      expect(err.esiti[0]).toMatchObject({
        chiave: "2026-07-24-1-2",
        esito: "non_registrata",
        causa: "offline",
        presa: true,
        ora_tocco: "2026-07-24T08:02:00",
        inviata_ms: null,
      });
      expect(api.upsertLog).not.toHaveBeenCalled();
      expect(api.getLogByFarmacoData).not.toHaveBeenCalled();
      expect(sync.isUnreachable()).toBe(true);
    });

    it("Mini irraggiungibile: DA VERIFICARE, mai non registrata, con la rilettura e la sonda subito", async () => {
      // SENTINEL_S2A_PIN_INCERTO_MAI_NON_REGISTRATA
      const api = makeApi({
        upsertLog: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
        getLogByFarmacoData: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
      });
      const local = makeLocal();
      const sonda = SONDA_OK();
      const sync = new SyncRepository(api, local, { sonda });

      const err = await sync.upsertLogsBatch([PRESA], "presa").catch((e) => e);

      expect(err.code).toBe("REGISTRAZIONE");
      expect(err.esiti[0]).toMatchObject({ esito: "da_verificare", causa: "mini" });
      expect(api.getLogByFarmacoData).toHaveBeenCalledWith(1, "2026-07-24");
      expect(sonda).toHaveBeenCalledTimes(1);
      expect(local.outboxEnqueue).not.toHaveBeenCalled();
      expect(sync.isUnreachable()).toBe(true);
    });

    it("anche la sonda fallisce: da verificare, il telefono sembra senza rete", async () => {
      const api = makeApi({
        upsertLog: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
        getLogByFarmacoData: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
      });
      const sync = new SyncRepository(api, makeLocal(), { sonda: SONDA_KO() });

      const err = await sync.upsertLogsBatch([PRESA], "presa").catch((e) => e);

      expect(err.esiti[0]).toMatchObject({ esito: "da_verificare", causa: "rete" });
    });

    it("la rilettura dice registrata: lo esito sparisce e la chiave e fra le registrate", async () => {
      const api = makeApi({
        upsertLog: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
        getLogByFarmacoData: vi
          .fn()
          .mockResolvedValue([{ dose_numero: 2, stato: "presa", ora_effettiva: "2026-07-24T08:02:00" }]),
      });
      const sync = new SyncRepository(api, makeLocal(), { sonda: SONDA_OK() });

      const err = await sync.upsertLogsBatch([PRESA], "presa").catch((e) => e);

      expect(err.esiti).toEqual([]);
      expect(err.registrate).toEqual(["2026-07-24-1-2"]);
    });

    it("un rifiuto e definitivo: rifiutata, e la rilettura porta lo stato del Mini", async () => {
      const api = makeApi({
        upsertLog: vi.fn().mockRejectedValue({ code: "CONFLICT" }),
        getLogByFarmacoData: vi
          .fn()
          .mockResolvedValue([{ dose_numero: 2, stato: "presa", ora_effettiva: "2026-07-24T07:50:00" }]),
      });
      const sync = new SyncRepository(api, makeLocal(), { sonda: SONDA_OK() });

      const err = await sync.upsertLogsBatch([PRESA], "presa").catch((e) => e);

      expect(err.esiti[0]).toMatchObject({
        esito: "rifiutata",
        causa: "chiusa",
        stato_mini: "presa",
        ora_mini: "2026-07-24T07:50:00",
      });
      expect(sync.isUnreachable()).toBe(false);
      expect(sync.getUltimaRisposta()).toEqual(expect.any(Number));
    });

    it("dopo un incerto il gesto si FERMA: il resto non parte ed e non registrata per certo", async () => {
      // SENTINEL_S2A_PIN_STOP
      const api = makeApi({
        upsertLog: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
        getLogByFarmacoData: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
      });
      const sync = new SyncRepository(api, makeLocal(), { sonda: SONDA_OK() });

      const err = await sync.upsertLogsBatch([SALTATA_1, PRESA, RICALC], "presa").catch((e) => e);

      expect(api.upsertLog).toHaveBeenCalledTimes(1);
      expect(api.upsertLogsBatch).not.toHaveBeenCalled();
      const perChiave = Object.fromEntries(err.esiti.map((e) => [e.chiave, e]));
      expect(perChiave["2026-07-24-1-1"]).toMatchObject({ esito: "da_verificare" });
      expect(perChiave["2026-07-24-1-2"]).toMatchObject({
        esito: "non_registrata",
        causa: "non_partita",
        inviata_ms: null,
      });
    });

    it("W scaduta: la richiesta resta APERTA, e finche e aperta nessuna rilettura dice non registrata", async () => {
      // SENTINEL_S2A_PIN_APERTA
      vi.useFakeTimers();
      let risolvi;
      const api = makeApi({
        upsertLog: vi.fn(() => new Promise((r) => { risolvi = r; })),
        // Il Mini risponde alla rilettura: nessuna riga per la dose.
        getLogByFarmacoData: vi.fn().mockResolvedValue([]),
      });
      const sync = new SyncRepository(api, makeLocal(), { sonda: SONDA_OK() });
      const eventi = [];
      sync.ascoltaEsiti((e) => eventi.push(e));

      const p = sync.upsertLogsBatch([PRESA], "presa").catch((e) => e);
      await vi.advanceTimersByTimeAsync(ATTESA_REGISTRAZIONE_MS);
      const err = await p;

      expect(err.esiti[0]).toMatchObject({ esito: "da_verificare", causa: "aperta" });
      expect(sync.richiestaAperta("2026-07-24-1-2")).toBe(true);

      risolvi({ id: 5, stato: "presa" });
      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(1);

      // S2b: the end carries the targa of its request (SENTINEL_S2B_PIN_TARGA_DELLA_FINE).
      // Since 2027-01-01 also the rows the Mini accepted, for the plan to show.
      expect(eventi).toEqual([
        { chiave: "2026-07-24-1-2", tipo: "registrata", client_op_id: expect.any(String), righe: [PRESA] },
      ]);
      expect(sync.richiestaAperta("2026-07-24-1-2")).toBe(false);
    });

    it("4.1 B: chiusa ma dentro W + 60 s resta da verificare; oltre, la rilettura dice non registrata", async () => {
      // SENTINEL_S2A_PIN_MARGINE
      const api = makeApi({ getLogByFarmacoData: vi.fn().mockResolvedValue([]) });
      const sync = new SyncRepository(api, makeLocal(), { sonda: SONDA_OK() });
      const adesso = Date.now();
      const base = {
        chiave: "2026-07-24-1-2",
        farmaco_id: 1,
        data: "2026-07-24",
        dose_numero: 2,
        esito: "da_verificare",
        causa: "mini",
        op: "presa",
        presa: true,
        bersaglio: { stato: "presa" },
      };

      const dentro = await sync.rileggiEsiti([{ ...base, inviata_ms: adesso - 30_000 }]);
      expect(dentro.esiti[0]).toMatchObject({ esito: "da_verificare", causa: "aperta" });

      const oltre = await sync.rileggiEsiti([
        { ...base, inviata_ms: adesso - (ATTESA_REGISTRAZIONE_MS + MARGINE_NON_REGISTRATA_MS + 1000) },
      ]);
      expect(oltre.esiti[0]).toMatchObject({ esito: "non_registrata", causa: "mini" });
    });

    it("i gesti vanno uno alla volta: il secondo parte dopo lo esito del primo", async () => {
      let risolvi;
      const api = makeApi({
        upsertLog: vi
          .fn()
          .mockImplementationOnce(() => new Promise((r) => { risolvi = r; }))
          .mockResolvedValue({}),
      });
      const sync = new SyncRepository(api, makeLocal(), { sonda: SONDA_OK() });

      const p1 = sync.upsertLogsBatch([PRESA], "presa");
      const p2 = sync.upsertLogsBatch([{ ...PRESA, dose_numero: 4 }], "presa");
      await new Promise((r) => setTimeout(r, 0));
      expect(api.upsertLog).toHaveBeenCalledTimes(1);

      risolvi({});
      await p1;
      await p2;
      expect(api.upsertLog).toHaveBeenCalledTimes(2);
    });

    it("una rotta non derivabile non manda niente: errore ordinario, nessun esito", async () => {
      const api = makeApi();
      const sync = new SyncRepository(api, makeLocal(), { sonda: SONDA_OK() });

      const err = await sync.upsertLogsBatch([RICALC], "presa").catch((e) => e);

      expect(err.code).toBe("GENERIC");
      expect(err.esiti).toBeUndefined();
      expect(api.upsertLog).not.toHaveBeenCalled();
      expect(api.upsertLogsBatch).not.toHaveBeenCalled();
    });

    it("ultima risposta: timbrata da una risposta, mai da un DB_UNAVAILABLE", async () => {
      const api = makeApi({
        getFarmaci: vi
          .fn()
          .mockRejectedValueOnce({ code: "DB_UNAVAILABLE" })
          .mockResolvedValue([]),
      });
      const sync = new SyncRepository(api, makeLocal());
      await sync.getFarmaci();
      expect(sync.getUltimaRisposta()).toBeNull();
      await sync.getFarmaci();
      expect(sync.getUltimaRisposta()).toEqual(expect.any(Number));
    });
  });

  // ==========================================================
  // S2a -- le rimaste della coda vecchia (scelta 4 A, punti 2 A e 3 A)
  // ==========================================================
  // SENTINEL_S2A_PIN_RIMASTE
  describe("rimaste (S2a)", () => {
    it("Invia adesso rilegge PRIMA: con la dose chiusa sul Mini non manda niente", async () => {
      const api = makeApi({
        getLogByFarmacoData: vi
          .fn()
          .mockResolvedValue([{ dose_numero: 1, stato: "presa", ora_effettiva: "2026-07-24T07:40:00" }]),
      });
      const local = makeLocal({ outboxGet: vi.fn().mockResolvedValue(elemento(11)) });
      const sync = new SyncRepository(api, local);

      await expect(sync.inviaRimasta(11)).resolves.toEqual({
        esito: "non_inviata",
        motivo: "chiusa",
        stato_mini: "presa",
        ora_mini: "2026-07-24T07:40:00",
      });
      expect(api.upsertLog).not.toHaveBeenCalled();
      expect(local.outboxRemove).not.toHaveBeenCalled();
    });

    it("Invia adesso: una riga del Mini nata DOPO lo elemento non si manda", async () => {
      const api = makeApi({
        getLogByFarmacoData: vi
          .fn()
          .mockResolvedValue([{ dose_numero: 1, stato: "prevista", created_at: "2026-07-24T18:00:00" }]),
      });
      const local = makeLocal({ outboxGet: vi.fn().mockResolvedValue(elemento(12)) });
      const sync = new SyncRepository(api, local);

      await expect(sync.inviaRimasta(12)).resolves.toEqual({ esito: "non_inviata", motivo: "cambiata" });
      expect(api.upsertLog).not.toHaveBeenCalled();
    });

    it("Invia adesso: annullamenti, ripristini e recuperi non si mandano mai", async () => {
      // SENTINEL_S2A_PIN_ANNULLAMENTO_MAI
      for (const op of ["annullaUltima", "annullaAssunzione", "ripristina", "recupero"]) {
        const api = makeApi();
        const local = makeLocal({
          outboxGet: vi.fn().mockResolvedValue(elemento(13, { op, riga: { stato: "prevista" } })),
        });
        const sync = new SyncRepository(api, local);
        await expect(sync.inviaRimasta(13)).resolves.toEqual({ esito: "non_inviabile" });
        expect(api.getLogByFarmacoData).not.toHaveBeenCalled();
        expect(api.upsertLog).not.toHaveBeenCalled();
      }
    });

    it("Invia adesso: se il Mini non risponde alla rilettura non parte niente", async () => {
      const api = makeApi({
        getLogByFarmacoData: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
      });
      const local = makeLocal({ outboxGet: vi.fn().mockResolvedValue(elemento(14)) });
      const sync = new SyncRepository(api, local);

      const esito = await sync.inviaRimasta(14);

      expect(esito.esito).toBe("non_risponde");
      expect(api.upsertLog).not.toHaveBeenCalled();
    });

    it("Invia adesso: dose aperta e riga nata prima, parte UNA volta con la stessa targa", async () => {
      const api = makeApi({
        getLogByFarmacoData: vi
          .fn()
          .mockResolvedValue([{ dose_numero: 1, stato: "prevista", created_at: "2026-07-24T08:00:00" }]),
      });
      const local = makeLocal({ outboxGet: vi.fn().mockResolvedValue(elemento(15)) });
      const sync = new SyncRepository(api, local);

      await expect(sync.inviaRimasta(15)).resolves.toEqual({ esito: "inviata" });
      expect(api.upsertLog).toHaveBeenCalledTimes(1);
      expect(api.upsertLog.mock.calls[0][3].client_op_id).toBe("targa-15");
      expect(local.outboxRemove).toHaveBeenCalledWith(15);
    });

    it("Invia adesso: un 4xx parcheggia col motivo, e il motivo torna a chi ha toccato", async () => {
      const api = makeApi({ upsertLog: vi.fn().mockRejectedValue({ code: "GENERIC" }) });
      const local = makeLocal({
        outboxGet: vi
          .fn()
          .mockResolvedValueOnce(elemento(16))
          .mockResolvedValue({ ...elemento(16), stato: "parked", parked_reason: "ERRORE_NON_CLASSIFICATO" }),
      });
      const sync = new SyncRepository(api, local);

      await expect(sync.inviaRimasta(16)).resolves.toEqual({
        esito: "rifiutata",
        motivo: "ERRORE_NON_CLASSIFICATO",
      });
      expect(local.outboxPark).toHaveBeenCalledWith(16, "ERRORE_NON_CLASSIFICATO");
      expect(local.outboxRemove).not.toHaveBeenCalled();
    });

    it("Invia adesso: ogni 4xx parcheggia col SUO motivo, mai drop (Q-QQUIN-2=A)", async () => {
      // Motivi asseriti come LETTERALI GREZZI: sono cio che la persona legge.
      const casi = [
        ["CONSTRAINT_VIOLATION", "RICHIESTA_ROTTA"],
        ["NOT_FOUND", "FARMACO_O_DOSE_ASSENTE"],
        ["GENERIC", "ERRORE_NON_CLASSIFICATO"],
        // CONFLICT con il farmaco ignoto: la nota non si scrive, quindi
        // parcheggia invece di droppare (default fail-closed).
        ["CONFLICT", "CONFLITTO_VERO"],
      ];
      for (const [codice, motivo] of casi) {
        const api = makeApi({ upsertLog: vi.fn().mockRejectedValue({ code: codice }) });
        const local = makeLocal({ outboxGet: vi.fn().mockResolvedValue(elemento(21)) });
        const sync = new SyncRepository(api, local);
        await sync.inviaRimasta(21);
        expect(local.outboxPark, codice).toHaveBeenCalledWith(21, motivo);
        expect(local.outboxRemove, codice).not.toHaveBeenCalled();
      }
    });

    it("Invia adesso: un throw senza codice non parcheggia e non toglie niente", async () => {
      const api = makeApi({ upsertLog: vi.fn().mockRejectedValue(new TypeError("interno")) });
      const local = makeLocal({ outboxGet: vi.fn().mockResolvedValue(elemento(22)) });
      const sync = new SyncRepository(api, local);

      await expect(sync.inviaRimasta(22)).resolves.toEqual({ esito: "errore" });
      expect(local.outboxPark).not.toHaveBeenCalled();
      expect(local.outboxRemove).not.toHaveBeenCalled();
    });

    it("Elimina toglie lo elemento e lo restituisce; assente, restituisce null", async () => {
      const el = elemento(17);
      const local = makeLocal({
        outboxGet: vi.fn().mockResolvedValueOnce(el).mockResolvedValue(null),
      });
      const sync = new SyncRepository(makeApi(), local);

      await expect(sync.eliminaRimasta(17)).resolves.toBe(el);
      expect(local.outboxRemove).toHaveBeenCalledWith(17);
      await expect(sync.eliminaRimasta(17)).resolves.toBeNull();
      expect(local.outboxRemove).toHaveBeenCalledTimes(1);
    });

    it("elencaRimaste: pending e parked, in ordine di tocco", async () => {
      const local = makeLocal({
        outboxList: vi.fn(async (stato) =>
          stato === "pending" ? [elemento(3)] : [elemento(1, { stato: "parked" })]
        ),
      });
      const sync = new SyncRepository(makeApi(), local);

      const lista = await sync.elencaRimaste();

      expect(lista.map((e) => e.id)).toEqual([1, 3]);
    });
  });

  // ==========================================================
  // Terzo stato dell'indicatore: senza collegamento (CS-5.6)
  // ==========================================================
  // Q-ZANCA-8=A. Describe PROPRIO e non pin sparsi nei describe
  // esistenti: sette titoli direbbero meno di cio che il corpo misura,
  // e un titolo verde che dice il falso e M3 sulla suite. Precedente
  // stretto: Q-TIRANTE-7=A.
  describe("senza collegamento (latch ortogonale, Q-ZAGARA-1=A)", () => {
    // Lo stub di `onLine` e una proprieta PROPRIA che ombreggia il
    // getter del prototype di jsdom; il `delete` lo rivela di nuovo. Un
    // globale lasciato sporco romperebbe le suite successive per ORDINE
    // DI ESECUZIONE, che e il guasto peggiore da attribuire.
    afterEach(() => {
      delete navigator.onLine;
    });

    it("Z1 lo stato iniziale e null, che NON e false", () => {
      const sync = new SyncRepository(makeApi(), makeLocal());
      // `null` dice NON ANCORA MISURATO; `false` asserirebbe un
      // collegamento mai osservato (Q-OGIVA-6=A).
      expect(sync.isUnreachable()).toBeNull();
      expect(sync.isUnreachable()).not.toBe(false);
    });

    it("Z2 una lettura riuscita SPEGNE, e i tre siti ereditano la sede unica", async () => {
      const casi = [
        ["getFarmaci", () => []],
        ["getAllOrari", () => []],
        ["getLogByRange", () => []],
      ];
      for (const [nome] of casi) {
        const api = makeApi({
          [nome]: vi
            .fn()
            .mockRejectedValueOnce({ code: "DB_UNAVAILABLE" })
            .mockResolvedValue([]),
        });
        const local = makeLocal();
        const sync = new SyncRepository(api, local);
        await sync[nome]("2026-07-24", "2026-07-24");
        expect(sync.isUnreachable()).toBe(true);
        await sync[nome]("2026-07-24", "2026-07-24");
        expect(sync.isUnreachable()).toBe(false);
      }
    });

    it("Z3 il fallback DB_UNAVAILABLE ACCENDE, su tutti e tre i siti", async () => {
      for (const nome of ["getFarmaci", "getAllOrari", "getLogByRange"]) {
        const api = makeApi({
          [nome]: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
        });
        const local = makeLocal();
        const sync = new SyncRepository(api, local);
        await sync[nome]("2026-07-24", "2026-07-24");
        expect(sync.isUnreachable()).toBe(true);
      }
    });

    it("Z4 un codice DIVERSO spegne anche sulla lettura: il server ha risposto", async () => {
      const api = makeApi({
        getFarmaci: vi
          .fn()
          .mockRejectedValueOnce({ code: "DB_UNAVAILABLE" })
          .mockRejectedValue({ code: "UNAUTHORIZED" }),
      });
      const sync = new SyncRepository(api, makeLocal());
      await sync.getFarmaci();
      expect(sync.isUnreachable()).toBe(true);
      await expect(sync.getFarmaci()).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
      // Q-ZANCA-3=A: senza questo, un latch acceso resterebbe acceso
      // col telefono online, che e il rilievo R-2 sul percorso di
      // lettura invece che su quello di consegna.
      expect(sync.isUnreachable()).toBe(false);
    });

    it("Z5 un guasto Dexie NON tocca nulla: un throw senza code non e connettivita", async () => {
      const api = makeApi({
        getFarmaci: vi
          .fn()
          .mockRejectedValueOnce({ code: "DB_UNAVAILABLE" })
          .mockRejectedValue(new TypeError("dexie giu")),
      });
      const sync = new SyncRepository(api, makeLocal());
      await sync.getFarmaci();
      expect(sync.isUnreachable()).toBe(true);
      await expect(sync.getFarmaci()).rejects.toBeInstanceOf(TypeError);
      expect(sync.isUnreachable()).toBe(true);
    });

    it("Z6 una registrazione che non arriva ACCENDE, e niente resta in coda", async () => {
      const api = makeApi({
        upsertLog: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
        getLogByFarmacoData: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
      });
      const local = makeLocal();
      const sync = new SyncRepository(api, local, { sonda: SONDA_OK() });
      await sync.upsertLogsBatch([PRESA], "presa").catch(() => {});
      expect(sync.isUnreachable()).toBe(true);
      expect(local.outboxEnqueue).not.toHaveBeenCalled();
    });

    it("Z7 un rifiuto di business SPEGNE: il Mini ha risposto", async () => {
      const api = makeApi({
        upsertLog: vi
          .fn()
          .mockRejectedValueOnce({ code: "DB_UNAVAILABLE" })
          .mockRejectedValue({ code: "GENERIC" }),
        getLogByFarmacoData: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
      });
      const sync = new SyncRepository(api, makeLocal(), { sonda: SONDA_OK() });
      await sync.upsertLogsBatch([PRESA], "presa").catch(() => {});
      expect(sync.isUnreachable()).toBe(true);
      api.getLogByFarmacoData.mockResolvedValue([]);
      await sync.upsertLogsBatch([PRESA], "presa").catch(() => {});
      expect(sync.isUnreachable()).toBe(false);
    });

    it("Z8 onLine false ACCENDE senza mandare niente", async () => {
      Object.defineProperty(navigator, "onLine", {
        configurable: true,
        value: false,
      });
      const api = makeApi();
      const sync = new SyncRepository(api, makeLocal(), { sonda: SONDA_OK() });
      await sync.upsertLogsBatch([PRESA], "presa").catch(() => {});
      expect(sync.isUnreachable()).toBe(true);
      expect(api.upsertLog).not.toHaveBeenCalled();
    });

    it("Z9 CONTROLLO NEGATIVO: onLine true da solo NON spegne", async () => {
      Object.defineProperty(navigator, "onLine", {
        configurable: true,
        value: true,
      });
      const api = makeApi({
        getFarmaci: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
        upsertLog: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
        getLogByFarmacoData: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
      });
      const sync = new SyncRepository(api, makeLocal(), { sonda: SONDA_OK() });
      await sync.getFarmaci();
      expect(sync.isUnreachable()).toBe(true);
      // Ruolo ASIMMETRICO (Q-ZAGARA-5=A): accendere si, spegnere mai.
      // La prova e la risposta del Mini, non lo indizio del browser.
      await sync.upsertLogsBatch([PRESA], "presa").catch(() => {});
      expect(sync.isUnreachable()).toBe(true);
    });
  });

  describe("la rilettura di Correggi a presa (S2b)", () => {
    // SENTINEL_S2B_PIN_LEGGI_DOSE -- three outcomes, kept apart: the Mini
    // holds a row, the Mini holds nothing (the dose is open), no answer.
    it("L1 il Mini risponde con la riga della dose: la da, e nient altro", async () => {
      const api = makeApi({
        getLogByFarmacoData: vi.fn().mockResolvedValue([{ ...SALTATA_1 }, { ...PRESA }]),
      });
      const sync = new SyncRepository(api, makeLocal());
      const lettura = await sync.leggiDoseDalMini({ farmaco_id: 1, data: "2026-07-24", dose_numero: 1 });
      expect(lettura).toEqual({ risposto: true, riga: SALTATA_1 });
      expect(api.getLogByFarmacoData).toHaveBeenCalledWith(1, "2026-07-24");
      expect(api.upsertLog).not.toHaveBeenCalled();
    });

    it("L2 il Mini risponde senza la riga: la dose e aperta", async () => {
      const sync = new SyncRepository(makeApi(), makeLocal());
      const lettura = await sync.leggiDoseDalMini({ farmaco_id: 1, data: "2026-07-24", dose_numero: 2 });
      expect(lettura).toEqual({ risposto: true, riga: null });
      expect(sync.isUnreachable()).toBe(false);
    });

    it("L3 il Mini non risponde: nessuna riga, e il latch si accende", async () => {
      const api = makeApi({
        getLogByFarmacoData: vi.fn().mockRejectedValue({ code: "DB_UNAVAILABLE" }),
      });
      const sync = new SyncRepository(api, makeLocal());
      const lettura = await sync.leggiDoseDalMini({ farmaco_id: 1, data: "2026-07-24", dose_numero: 1 });
      expect(lettura).toEqual({ risposto: false, riga: null });
      expect(sync.isUnreachable()).toBe(true);
    });
  });

  describe("la targa della fine tardiva (S2b, risposta alla prima chiusura)", () => {
    // SENTINEL_S2B_PIN_TARGA_DELLA_FINE -- the late end of a request names its
    // gesture, so that it touches only the outcome of that same gesture.
    async function richiestaAperta(fine) {
      vi.useFakeTimers();
      let risolvi;
      let rifiuta;
      const api = makeApi({
        upsertLog: vi.fn(() => new Promise((ok, ko) => { risolvi = ok; rifiuta = ko; })),
        getLogByFarmacoData: vi.fn().mockResolvedValue([]),
      });
      const sync = new SyncRepository(api, makeLocal(), { sonda: SONDA_OK() });
      const eventi = [];
      sync.ascoltaEsiti((e) => eventi.push(e));
      const p = sync.upsertLogsBatch([PRESA], "presa").catch((e) => e);
      await vi.advanceTimersByTimeAsync(ATTESA_REGISTRAZIONE_MS);
      const err = await p;
      const targa = api.upsertLog.mock.calls[0][3].client_op_id;
      if (fine === "ok") risolvi({ id: 5, stato: "presa" });
      else rifiuta({ code: "CONFLICT" });
      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(1);
      vi.useRealTimers();
      return { err, targa, eventi };
    }

    it("T1 l esito della richiesta aperta e la sua fine registrata portano la sua targa", async () => {
      const { err, targa, eventi } = await richiestaAperta("ok");
      expect(targa).toEqual(expect.any(String));
      expect(err.esiti[0]).toMatchObject({ esito: "da_verificare", client_op_id: targa });
      expect(eventi).toEqual([{ chiave: "2026-07-24-1-2", tipo: "registrata", client_op_id: targa, righe: [PRESA] }]);
    });

    it("T2 il rifiuto tardivo porta la targa della sua richiesta", async () => {
      const { targa, eventi } = await richiestaAperta("ko");
      expect(eventi).toEqual([
        { chiave: "2026-07-24-1-2", tipo: "rifiutata", causa: "chiusa", client_op_id: targa },
      ]);
    });
  });

  describe("i valori della dose negli esiti (S2b, decisione 14)", () => {
    it("V1 l esito di una presa che non parte porta le ore e il gap della dose", async () => {
      const sync = new SyncRepository(makeApi(), makeLocal(), { sonda: SONDA_OK() });
      const riga = { ...PRESA, ora_prevista: "08:00", ora_ricalcolata: null, gap_minuti: 2, recupero_minuti: null };
      const el = { op: "presa", logs: [riga], created_at: "2026-07-24T06:02:00.000Z" };
      const record = sync._esitoDi(el, "presa", "non_registrata", "non_partita", null);
      expect(record.chiave).toBe("2026-07-24-1-2");
      expect(record.ora_prevista).toBe("08:00");
      expect(record.ora_ricalcolata).toBeNull();
      expect(record.gap_minuti).toBe(2);
      expect(record.recupero_minuti).toBe(0);
    });
  });
});
