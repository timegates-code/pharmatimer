// ============================================================
// SyncRepository — read-path guard for the API path (CS-3, Spec 14.4).
// ============================================================
// par.22.198-sexvicies (CS-3 sessione 2/2). Composition wrapper placed
// by the repository factory ONLY when shouldUseApiRepo() is true. It
// wraps an ApiRepository (`_api`) and shares the same LocalRepository
// (`_local`, whose Dexie `db` is a module singleton) as a read-mirror.
//
// Contract (metro clinico Spec 14.0 — the THREE NEVERS):
//  - The three server-backed reads (getFarmaci / getAllOrari /
//    getLogByRange) go to the server; on success they refresh the local
//    mirror and stamp freshness, then return the SERVER data.
//  - On `err.code === "DB_UNAVAILABLE"` (offline or server-down, per the
//    apiClient error taxonomy) they fall back to the local mirror and
//    return stale data WITHOUT bumping freshness (staleness is part of
//    the datum). Any other error (UNAUTHORIZED, business) PROPAGATES.
//  - Q-ZANCA-3=A: those same branches also drive the `_unreachable`
//    latch (Spec 14.2.6 :1083, Q-ZAGARA-1=A). DB_UNAVAILABLE lights
//    it; ANY other code extinguishes it, because a code proves the
//    server ANSWERED; a throw with no `.code` is a Dexie fault and
//    touches NOTHING. The single extinction seat is _bumpFreshness().
//  - Composition (not inheritance) is required: ApiRepository.getAllOrari
//    and getLogByRange fan out to `this.getFarmaci()`; a dynamically
//    dispatched inherited override would double-write the mirror and tear
//    the fallback. Here the fan-out stays raw inside `_api`.
//  - Every other method is an explicit one-line forwarder to `_api`. A
//    completeness vitest guards against surface drift.
//  - salvaFarmaco and deleteFarmaco are NOT forwarders: one request with the
//    wait W, and one of three outcomes (cause 4, decision 3 of 2026-12-31). The
//    request of the save is salvaFarmacoMini.js, beside the locked ApiRepository.
//  - upsertLogsBatch is NOT a forwarder: since S2a it is the registration IN
//    LINE (decision 1 of 2026-11-12). Nothing is queued and nothing is sent
//    later by itself: the request goes now, with a wait W, and its outcome is
//    classified (registered, refused, never left, to verify). The old queue
//    keeps only the elements left by the previous release, which leave only
//    on the person's tap ("Invia adesso"). See the sections at the bottom.
//
// Freshness (Q4=A): owned here, persisted in localStorage under
// MIRROR_FRESHNESS_KEY (ISO-8601 UTC), bumped ONLY after a successful
// server read AND after the mirror-write. Persisted (not in-memory) so a
// cold offline boot can read it (Spec 14.4.6 / 14.5.3). Exposed via
// getMirrorFreshness() for CS-5.
//
// SENTINEL_PAR_22_198_QUINVICIES_SYNCREPO

import {
  splitIntoElements,
  deriveDelivery,
  PARK_REASONS,
} from "../../domain/outboxSplitter.js";
// SENTINEL_S6273_IMPORT
// s.6.273 / Q-NODO-2=A. Sibling import, the direction Q-LETTO-6=A chose
// when it seated the notice store beside the guardian: no new edge.
// SENTINEL_QTARGA_IMPORT_ELENCA
// Q-TARGA-2=B. `elencaAvvisi` joins the SAME sibling import that
// Q-LETTO-6=A already opened: zero new edges in the import graph. The
// guardian gains a read exactly where it already writes.
import { salvaAvviso, MOTIVI_AVVISO, elencaAvvisi, tieniAvvisoInMemoria } from "./avvisiStore.js";
// SENTINEL_S2A_IMPORT
import {
  ATTESA_REGISTRAZIONE_MS,
  ATTESA_RILETTURA_MS,
  MARGINE_NON_REGISTRATA_MS,
} from "../../domain/constants.js";
import {
  ESITI,
  CAUSE,
  chiaveEsito,
  bersaglioDi,
  causaDelRifiuto,
  classificaEsito,
  presaNellEsito,
  valoriDellaDose,
} from "../../domain/esitoRegistrazione.js";
import { ESITI_SALVA } from "../../domain/salvataggio.js";
// SENTINEL_QV_IMPORT_REGISTRO_COPIA
import { creaRegistro } from "../../domain/registro.js";
import { RepositoryError } from "./RepositoryError.js";
import { salvaFarmacoMini } from "./salvaFarmacoMini.js";
import { sondaRete } from "./sondaRete.js";
import {
  leggiEsiti as leggiEsitiSalvati,
  salvaEsiti as salvaEsitiSalvati,
  scriviCopiaWorker,
} from "./esitiStore.js";

const MIRROR_FRESHNESS_KEY = "pharmatimer.mirrorFreshness";

// S2a: the time of the Mini's last answer, 2xx or 4xx, in epoch ms. It
// feeds the text "il Mini non risponde (ultima risposta alle ...)".
const ULTIMA_RISPOSTA_KEY = "pharmatimer.ultimaRispostaMini";

const OP_CHE_AGGIUNGONO = Object.freeze(["presa", "salta", "sospendi"]);

/**
 * Race a promise against W. Never rejects: {tipo: 'ok', valore},
 * {tipo: 'errore', err} or {tipo: 'scaduta'}. The promise itself is not
 * cancelled: the caller may keep following it.
 */
function conAttesa(promessa, attesaMs) {
  let timer = null;
  const scadenza = new Promise((risolvi) => {
    timer = setTimeout(() => risolvi({ tipo: "scaduta" }), attesaMs);
  });
  const esito = Promise.resolve(promessa).then(
    (valore) => ({ tipo: "ok", valore }),
    (err) => ({ tipo: "errore", err })
  );
  return Promise.race([esito, scadenza]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

/** The phone reaches the Mini through Tailscale when the origin is MagicDNS. */
function origineTailscale() {
  try {
    return typeof location !== "undefined" && /\.ts\.net$/i.test(location.hostname);
  } catch {
    return false;
  }
}

/**
 * The error a failed registration carries up to the state layer: the records
 * of the doses not registered, the keys of those that are, and what the Mini
 * gave when they were reread: `righe`, and `chiesta`, the moment it was asked
 * (domain/registro.js), that may be hours after the tap.
 */
function erroreRegistrazione(esiti, registrate, { righe = [], chiesta = null } = {}) {
  const err = new RepositoryError({
    code: "REGISTRAZIONE",
    message: "Registrazione non riuscita",
  });
  err.esiti = esiti;
  err.registrate = registrate;
  err.righe = righe;
  err.chiesta = chiesta;
  return err;
}

/** The rows a reread of some doses brought (_rileggi): of their farmaci, on their days. */
function righeRilette(letture) {
  return [...new Set([...letture.values()].flatMap((l) => l.righe))];
}

// The answers of the Mini that refuse a save, each with the cause the form
// says. Any other failure does not say whether the farmaco was written.
const RIFIUTI_SALVA = Object.freeze({
  CONSTRAINT_VIOLATION: "rifiuto",
  CONFLICT: "rifiuto",
  GENERIC: "rifiuto",
  NOT_FOUND: "assente",
  UNAUTHORIZED: "accesso",
  FORBIDDEN: "accesso",
});

/** The error of a save, or of a deletion, that is not confirmed. */
function erroreSalvataggio(fatti) {
  return Object.assign(
    new RepositoryError({ code: "SALVATAGGIO", message: "Salvataggio non confermato" }),
    fatti
  );
}

/** The targa of an element, the identity of its gesture; null when absent. */
function targaDi(el) {
  return el && typeof el.client_op_id === "string" && el.client_op_id !== "" ? el.client_op_id : null;
}

const STATI_CHIUSI = Object.freeze(["presa", "saltata", "sospesa"]);

/**
 * The rows of an element that its 2xx wrote: the one of its dose, and the one of the dose
 * after unless the answer says it stayed where it was. An answer that does not read says
 * nothing of that (decision 2 of 2027-01-01). SENTINEL_QV_RIGHE_ACCETTATE
 */
function righeAccettate(el, risposta) {
  const corpo = Array.isArray(risposta) ? risposta[0] : risposta;
  const ricalcoloApplicato =
    !corpo || corpo.ricalcolo == null || corpo.ricalcolo === "applicato";
  return (el.logs || []).filter((_, i) => i === 0 || ricalcoloApplicato);
}

/**
 * True when the Mini's row was born after the element entered the old
 * queue. The Mini gives `created_at` as wall time of Europe/Rome without an
 * offset (tempo.py: session tz SYSTEM), read here on the phone's clock, the
 * fixed-zone limit of decision 7 of the STATO. Unreadable times count as
 * "after": the element is then not sent, which removes nothing.
 */
function nataDopo(creataMini, creatoElemento) {
  const a = Date.parse(creataMini);
  const b = Date.parse(creatoElemento);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return true;
  return a > b;
}

export class SyncRepository {
  /**
   * @param {object} api
   * @param {object} local
   * @param {{sonda?: Function}} [opzioni]  the external probe, injectable so
   *   that no test ever reaches the network (default: sondaRete.js)
   */
  constructor(api, local, { sonda = sondaRete } = {}) {
    this._api = api;
    this._local = local;
    this._sonda = sonda;
    // SENTINEL_S2A_FIELDS
    // The gestures go one at a time, in the order of the taps, like the old
    // queue did: a second gesture waits for the first outcome.
    this._fila = Promise.resolve();
    // Requests that outlived W: dose key -> {inviataMs}. In memory on
    // purpose: a restart abandons them, and rule 4.1 B covers that case.
    this._aperte = new Map();
    // Listeners of the late outcomes of those requests.
    this._ascoltatori = new Set();
    // The farmaci written so far: a list read before one of them is an old list.
    this._farmaciScritti = 0;
    // SENTINEL_QV_COPIA_NON_TORNA_INDIETRO
    // What the Mini has said of each dose since the app opened, and when (warning 15 of
    // the phase 1, 2027-01-01). A read of the log asked before a registration, or before
    // another read, may come back after it: written as it was, it took the presa off the
    // copy, and the app opened again with no network proposed it.
    this._noti = creaRegistro();
    // The answers of getLogByRange that came from the copy.
    this._dallaCopia = new WeakSet();
    // SENTINEL_QZANCA_UNREACHABLE_FIELD
    // Q-ZAGARA-1=A / Q-OGIVA-6=A: the third indicator state is an
    // ORTHOGONAL latch (Spec 14.2.6 :1083), not a fourth value in the
    // precedence, so it lives in a field instead of widening
    // STATI_CODA. Instance field for the reason `_draining` is one.
    // `null` means NOT YET MEASURED, a DIFFERENT fact from `false`,
    // which would assert a link never observed. THE POLARITY IS IN THE
    // NAME: no site has to remember an inversion.
    this._unreachable = null;
  }

  // ---- Freshness (Q4=A) ------------------------------------

  getMirrorFreshness() {
    try {
      return localStorage.getItem(MIRROR_FRESHNESS_KEY);
    } catch {
      return null;
    }
  }

  _bumpFreshness() {
    // SENTINEL_QZANCA_SPEGNI_SEDE_UNICA
    // Q-OGIVA-4=A -- SINGLE SEAT. The three guarded reads call this
    // AFTER a successful mirror-write, so all three inherit the
    // extinction BY CONSTRUCTION. Placed BEFORE the try on purpose: a
    // lone localStorage failure must not skip a fact about
    // connectivity.
    this._unreachable = false;
    this._timbraRisposta();
    // Benign best-effort: a lone localStorage failure leaves the mirror
    // updated but the timestamp behind (display-only staleness, never
    // M1/M2/M3). Written AFTER the mirror-write by the callers.
    try {
      localStorage.setItem(MIRROR_FRESHNESS_KEY, new Date().toISOString());
    } catch {
      // ignore — freshness is advisory
    }
  }

  // ---- Guarded server-backed reads -------------------------

  async getFarmaci(opts = {}) {
    try {
      const data = await this._api.getFarmaci(opts);
      await this._local.mirrorFarmaci(data);
      this._bumpFreshness();
      return data;
    } catch (err) {
      // SENTINEL_QZANCA_LATCH_READ_FARMACI
      // Q-OGIVA-11=A plus Q-ZANCA-3=A. Any code OTHER than
      // DB_UNAVAILABLE proves the server ANSWERED, so it EXTINGUISHES.
      // A throw with no `.code` is a Dexie fault and touches NOTHING.
      if (err && err.code) this._unreachable = err.code === "DB_UNAVAILABLE";
      if (err && err.code && err.code !== "DB_UNAVAILABLE") this._timbraRisposta();
      if (err && err.code === "DB_UNAVAILABLE") {
        return this._local.getFarmaci({ soloAttivi: true });
      }
      throw err;
    }
  }

  async getAllOrari() {
    try {
      const data = await this._api.getAllOrari();
      await this._local.mirrorOrari(data);
      this._bumpFreshness();
      return data;
    } catch (err) {
      // SENTINEL_QZANCA_LATCH_READ_ORARI
      // Q-OGIVA-11=A plus Q-ZANCA-3=A. Any code OTHER than
      // DB_UNAVAILABLE proves the server ANSWERED, so it EXTINGUISHES.
      // A throw with no `.code` is a Dexie fault and touches NOTHING.
      if (err && err.code) this._unreachable = err.code === "DB_UNAVAILABLE";
      if (err && err.code && err.code !== "DB_UNAVAILABLE") this._timbraRisposta();
      if (err && err.code === "DB_UNAVAILABLE") {
        return this._local.getAllOrari();
      }
      throw err;
    }
  }

  async getLogByRange(dataDa, dataA) {
    const copre = (l) => l.data >= dataDa && l.data <= dataA;
    const chiesta = this._noti.chiedi();
    try {
      this._noti.accogli(chiesta, await this._api.getLogByRange(dataDa, dataA), { copre });
      const data = this._noti.righe(copre);
      await this._local.mirrorLogWindow(data, dataDa, dataA);
      this._bumpFreshness();
    } catch (err) {
      // SENTINEL_QZANCA_LATCH_READ_LOG
      // Q-OGIVA-11=A plus Q-ZANCA-3=A. Any code OTHER than
      // DB_UNAVAILABLE proves the server ANSWERED, so it EXTINGUISHES.
      // A throw with no `.code` is a Dexie fault and touches NOTHING.
      if (err && err.code) this._unreachable = err.code === "DB_UNAVAILABLE";
      if (err && err.code && err.code !== "DB_UNAVAILABLE") this._timbraRisposta();
      if (err && err.code === "DB_UNAVAILABLE") {
        const righe = await this._local.getLogByRange(dataDa, dataA);
        if (righe) this._dallaCopia.add(righe);
        return righe;
      }
      throw err;
    }
    // CS-4 S2c-2b (c4) -- voce 38 + Q-TER-2=A. The window is returned by
    // RE-READING the mirror we have just written, never the raw server
    // payload: mirrorLogWindow shields the rows held by a live outbox
    // promise (14.4.4), so returning the snapshot would hand the caller
    // exactly what the shield had rejected -- the dose would reappear "da
    // prendere" (M1) and the queued gesture would look lost (M2).
    // The re-read sits OUTSIDE the try above ON PURPOSE (Q-TER-2=A): a
    // local Dexie failure classified DB_UNAVAILABLE must NOT be mistaken
    // for a server outage, must NOT trigger the fallback re-read of the
    // very same call, and must reach the caller unmasked.
    // SENTINEL_S2C2B_REREAD_RETURN
    return this._local.getLogByRange(dataDa, dataA);
  }

  /**
   * True when this answer of getLogByRange came from the copy, because the Mini did not
   * answer: it says nothing new. The latch cannot tell, one for all the requests: another
   * one may have reached the Mini meanwhile. SENTINEL_QV_DALLA_COPIA
   * @param {object[]} righe the very array it gave
   */
  dallaCopia(righe) {
    return this._dallaCopia.has(righe);
  }

  /**
   * What the Mini has said last of the doses of these days, each with its moment, for the
   * registry of the plan (domain/registro.js). It may be more than the answers have told:
   * after a registration its days are read again for the copy only, and the dose of an
   * element of the old queue is read before it leaves. SENTINEL_QV_NOTO
   * @returns {object[]} for its `unisci`
   */
  noto(dataDa, dataA) {
    return this._noti.note((l) => l.data >= dataDa && l.data <= dataA);
  }

  // ==========================================================
  // A farmaco, saved or deleted (cause 4, decision 3 of 2026-12-31)
  // ==========================================================
  // SENTINEL_FO_SYNC_TRE_ESITI
  // One request, with the wait W of a registration, and one of three outcomes:
  // done, not done, not known. "Not done" is certain only when nothing left --
  // the browser was offline before the send -- or when the Mini answered NO;
  // anything else is not known, and nobody may call it a failure. The contract
  // to the state layer is in IRepository.js.

  async salvaFarmaco(richiesta) {
    return this._richiestaFarmaco(
      () => salvaFarmacoMini(this._api, richiesta),
      async (scritto) => {
        // The copy of the phone follows the Mini: a phone reopened without it
        // builds the plan from here.
        let copia = true;
        try {
          await this._local.specchiaFarmaco(scritto.farmaco, scritto.orari);
        } catch {
          copia = false;
        }
        return { ...scritto, copia };
      }
    );
  }

  async deleteFarmaco(id) {
    await this._richiestaFarmaco(
      async () => {
        try {
          await this._api.deleteFarmaco(id);
        } catch (err) {
          // SENTINEL_FO_GIA_ELIMINATO -- already deleted is deleted.
          if (!err || err.code !== "NOT_FOUND") throw err;
        }
      },
      async () => {
        try {
          await this._local.deleteFarmaco(id);
        } catch {
          // The copy catches up at the next read of the Mini.
        }
      }
    );
  }

  async _richiestaFarmaco(manda, dopo) {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this._unreachable = true;
      throw erroreSalvataggio({ esito: ESITI_SALVA.NON_SALVATO, causa: "offline" });
    }
    const riuscita = (valore) => {
      this._unreachable = false;
      this._timbraRisposta();
      this._farmaciScritti += 1;
      return dopo(valore);
    };
    const chiamata = Promise.resolve().then(manda);
    const r = await conAttesa(chiamata, ATTESA_REGISTRAZIONE_MS);
    if (r.tipo === "ok") return riuscita(r.valore);
    if (r.tipo === "errore") throw erroreSalvataggio(this._salvataggioCaduto(r.err));
    // SENTINEL_FO_SALVA_SCADUTA
    // The request is still on its way: whoever asked follows it to its end.
    this._unreachable = true;
    const err = erroreSalvataggio({ esito: ESITI_SALVA.NON_SI_SA });
    err.seguito = chiamata.then(
      async (valore) => ({ esito: "salvato", ...(await riuscita(valore)) }),
      (tardivo) => this._salvataggioCaduto(tardivo)
    );
    throw err;
  }

  /** What a failed request says of the farmaco: refused, half written, or unknown. */
  _salvataggioCaduto(err) {
    const codice = err ? err.code : undefined;
    if (codice === "ORARI_NON_CONFERMATI") {
      this._unreachable = err.cause?.code === "DB_UNAVAILABLE";
      return { esito: ESITI_SALVA.ORARI_NON_CONFERMATI, farmacoId: err.farmacoId };
    }
    if (codice === "DB_UNAVAILABLE") this._unreachable = true;
    else if (codice) {
      this._unreachable = false;
      this._timbraRisposta();
    }
    // SENTINEL_FO_RIFIUTO_CERTO
    const causa = RIFIUTI_SALVA[codice] ?? null;
    return causa === null
      ? { esito: ESITI_SALVA.NON_SI_SA }
      : { esito: ESITI_SALVA.NON_SALVATO, causa, motivo: err.message };
  }

  /**
   * SENTINEL_FO_LEGGI_ELENCO
   * The farmaci and their rows FROM THE MINI ONLY, within W: null when it does
   * not answer, never the copy. The copy cannot say that a farmaco is not there,
   * and whoever reads "va aggiunto di nuovo" adds it: a second farmaco, and two
   * doses. A list that a save has made old in the meantime is null too.
   * @returns {Promise<{farmaci: object[], orari: object[]}|null>}
   */
  async leggiElenco() {
    const scritti = this._farmaciScritti;
    const r = await conAttesa(
      Promise.resolve().then(async () => {
        const farmaci = await this._api.getFarmaci();
        const orari = await Promise.all(farmaci.map((f) => this._api.getOrariByFarmaco(f.id)));
        return { farmaci, orari: orari.flat() };
      }),
      ATTESA_REGISTRAZIONE_MS
    );
    if (r.tipo !== "ok") {
      const codice = r.tipo === "errore" && r.err ? r.err.code : undefined;
      if (r.tipo === "scaduta" || codice === "DB_UNAVAILABLE") this._unreachable = true;
      else if (codice) this._unreachable = false;
      return null;
    }
    this._unreachable = false;
    this._timbraRisposta();
    if (scritti !== this._farmaciScritti) return null;
    try {
      await this._local.mirrorFarmaci(r.valore.farmaci);
      await this._local.mirrorOrari(r.valore.orari);
      this._bumpFreshness();
    } catch {
      // The copy catches up at the next read of the Mini.
    }
    return r.valore;
  }

  // ---- Explicit forwarders ---------------------------------
  // SENTINEL_QOCT_FORWARDER_COUNT
  // Everything else delegates verbatim to the ApiRepository. Kept
  // explicit (not a Proxy) so the completeness vitest can see them and
  // the surface stays auditable. `drainOutbox` is NOT a forwarder, and since
  // 2026-12-31 neither is `deleteFarmaco`. getLogByData forwards raw
  // (devCheck-only consumer, no mirror — scope boundary, not a deviation).

  getProfili() { return this._api.getProfili(); }
  getProfiloAttivo() { return this._api.getProfiloAttivo(); }
  addProfilo(p) { return this._api.addProfilo(p); }
  updateProfilo(id, patch) { return this._api.updateProfilo(id, patch); }
  deleteProfilo(id) { return this._api.deleteProfilo(id); }
  setProfiloAttivo(id) { return this._api.setProfiloAttivo(id); }
  setProfiloAttivoConCleanup(profiloId, logsToDelete) { return this._api.setProfiloAttivoConCleanup(profiloId, logsToDelete); }
  getSetting(chiave) { return this._api.getSetting(chiave); }
  setSetting(chiave, valore) { return this._api.setSetting(chiave, valore); }
  getAllSettings() { return this._api.getAllSettings(); }
  getFarmaco(id) { return this._api.getFarmaco(id); }
  addFarmaco(f) { return this._api.addFarmaco(f); }
  updateFarmaco(id, patch) { return this._api.updateFarmaco(id, patch); }
  getOrariByFarmaco(farmacoId) { return this._api.getOrariByFarmaco(farmacoId); }
  addOrario(o) { return this._api.addOrario(o); }
  updateOrario(id, patch) { return this._api.updateOrario(id, patch); }
  deleteOrario(id) { return this._api.deleteOrario(id); }
  replaceOrariForFarmaco(farmacoId, orari) { return this._api.replaceOrariForFarmaco(farmacoId, orari); }
  getLogByData(data) { return this._api.getLogByData(data); }
  getLogByFarmacoData(farmacoId, data) { return this._api.getLogByFarmacoData(farmacoId, data); }
  getLogByDataStato(data, stato) { return this._api.getLogByDataStato(data, stato); }
  addLog(l) { return this._api.addLog(l); }
  updateLog(id, patch) { return this._api.updateLog(id, patch); }
  deleteLog(id) { return this._api.deleteLog(id); }
  upsertLog(farmacoId, data, doseNumero, patch) { return this._api.upsertLog(farmacoId, data, doseNumero, patch); }
  withTransaction(mode, storeNames, fn) { return this._api.withTransaction(mode, storeNames, fn); }

  // ==========================================================
  // The registration in line (S2a, decision 1 of 2026-11-12)
  // ==========================================================
  // SENTINEL_S2A_REGISTRAZIONE_IN_LINEA
  // Nothing is annotated before the Mini answers and nothing stays queued
  // for later: the request goes now, it fails in sight, and its outcome is
  // classified per dose (domain/esitoRegistrazione.js). "Non registrata" is
  // certain only when the request never left -- the browser was offline
  // before the send, or an earlier element of the gesture was uncertain --
  // or when the Mini says so; anything else is "da verificare".
  //
  // The contract to the state layer: full success RESOLVES with the rows the
  // Mini accepted -- the presa without the dose after, when it did not move it;
  // any failure REJECTS with code REGISTRAZIONE, carrying `esiti` (one record per
  // dose that is not registered), `registrate` (the keys that are), `righe` (what
  // the Mini holds, as it was reread) and `chiesta` (when): an outcome goes away
  // only together with a plan that shows its dose as the Mini holds it (warning 6).

  async upsertLogsBatch(logs, op = null) {
    // SENTINEL_S2A_UPSERT
    if (!logs || logs.length === 0) return [];
    return this._inFila(() => this._registra(logs, op));
  }

  _inFila(fn) {
    const turno = this._fila.then(fn, fn);
    this._fila = turno.then(
      () => undefined,
      () => undefined
    );
    return turno;
  }

  async _registra(logs, op) {
    const elementi = splitIntoElements({ op, logs });
    // A gesture whose route cannot be derived is refused before anything
    // leaves: the ordinary error surface, and no record to show.
    const instradabile = (el) => {
      if (el.stato !== "pending") return false;
      const d = deriveDelivery(el);
      if (!d) return false;
      if (d.method === "batch") return true;
      return this._patchForVerb(d.verb, (d.rows || [])[0] || {}, el.client_op_id) !== null;
    };
    if (!elementi.every(instradabile)) {
      throw new RepositoryError({
        code: "GENERIC",
        message: "Registrazione non costruibile: non è partito niente",
      });
    }

    // SENTINEL_S2A_OFFLINE_NON_PARTITA
    // The browser is offline BEFORE the send: nothing leaves, so here and
    // only here "non registrata" is certain without asking the Mini. `true`
    // proves nothing (s.6.271) and never stands for a connection.
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this._unreachable = true;
      throw erroreRegistrazione(
        elementi.map((el) => this._esitoDi(el, op, ESITI.NON_REGISTRATA, CAUSE.OFFLINE, null)),
        []
      );
    }

    const esiti = [];
    const riusciti = [];
    const accettate = [];
    let fermo = false;
    for (const el of elementi) {
      if (fermo) {
        // SENTINEL_S2A_STOP_ALL_INCERTO
        // After an uncertain element the gesture stops: what follows never
        // leaves, so it is "non registrata" for certain.
        esiti.push(this._esitoDi(el, op, ESITI.NON_REGISTRATA, CAUSE.NON_PARTITA, null));
        continue;
      }
      const inviataMs = Date.now();
      const chiamata = this._inviaElemento(el);
      const r = await conAttesa(chiamata, ATTESA_REGISTRAZIONE_MS);
      if (r.tipo === "ok") {
        this._unreachable = false;
        this._timbraRisposta();
        accettate.push(...(await this._dopoLaConsegna(el, r.valore)));
        riusciti.push(el);
        continue;
      }
      const codice = r.tipo === "errore" && r.err ? r.err.code : undefined;
      if (codice && codice !== "DB_UNAVAILABLE") {
        // The Mini answered NO to this request: definitive. The gesture goes
        // on, since a refusal of one dose says nothing of the next one.
        this._unreachable = false;
        this._timbraRisposta();
        esiti.push(this._esitoDi(el, op, ESITI.RIFIUTATA, causaDelRifiuto(codice), inviataMs));
        continue;
      }
      // SENTINEL_S2A_INCERTO
      // Unreachable, a 5xx, a throw with no code, or W elapsed: uncertain.
      // A request that outlived W stays OPEN and is followed to its end.
      if (codice === "DB_UNAVAILABLE" || r.tipo === "scaduta") this._unreachable = true;
      if (r.tipo === "scaduta") this._seguiLaRichiestaAperta(el, chiamata, inviataMs);
      esiti.push(this._esitoDi(el, op, ESITI.DA_VERIFICARE, CAUSE.MINI, inviataMs));
      fermo = true;
    }

    const registrate = riusciti.map((el) => chiaveEsito((el.logs || [])[0] || {}));
    if (esiti.length === 0) {
      // Advisory and bounded: the mirror catches up with the Mini, and a
      // slow answer never holds the next gesture beyond W2.
      await conAttesa(
        this._refreshTouchedWindow(riusciti.flatMap((el) => el.logs || [])),
        ATTESA_RILETTURA_MS
      );
      return accettate;
    }

    // SENTINEL_S2A_RILETTURA_DOPO_IL_FALLIMENTO
    // After a failure: the reread of those doses from the Mini and, together,
    // the external probe (decision 1), each within W2.
    const chiesta = this._noti.chiedi();
    const [letture, rete] = await Promise.all([
      this._rileggi(esiti),
      this._sondaSicura(),
    ]);
    const finali = esiti.map((e) => this._classifica(e, letture, rete));
    throw erroreRegistrazione(
      finali.filter((e) => e.esito !== null),
      [...registrate, ...finali.filter((e) => e.esito === null).map((e) => e.chiave)],
      { righe: [...accettate, ...righeRilette(letture)], chiesta }
    );
  }

  /** The request of ONE element, routed by its verb (Q-TER-1=A). */
  _inviaElemento(el) {
    return Promise.resolve().then(() => {
      const d = deriveDelivery(el);
      const rows = d.rows || [];
      if (d.method === "batch") {
        // The copies keep `stato`, because ApiRepository detects the couple
        // by predicate; the frozen rows are never mutated (M3).
        return this._api.upsertLogsBatch(
          rows.map((r) => ({ ...r, client_op_id: el.client_op_id }))
        );
      }
      const head = rows[0];
      const patch = this._patchForVerb(d.verb, head, el.client_op_id);
      return this._api.upsertLog(head.farmaco_id, head.data, head.dose_numero, patch);
    });
  }

  /**
   * What a 2xx leaves on the phone: the rows the Mini confirmed join the
   * local copy, for showing, and the "due dosi molto vicine" notice is
   * persisted (decision 2 of 2026-11-04). Never throws.
   *
   * With `superata` the copy is left alone: the answer came after another gesture of the
   * person on the same dose (_seguiLaRichiestaAperta).
   * @returns {Promise<object[]>} the rows the Mini accepted
   */
  async _dopoLaConsegna(el, risposta, { superata = false } = {}) {
    const corpo = Array.isArray(risposta) ? risposta[0] : risposta;
    const righe = righeAccettate(el, risposta);
    if (!superata) {
      // A request of before on this dose that is still open has nothing more to say.
      this._aperte.delete(chiaveEsito((el.logs || [])[0] || {}));
      try {
        await this._local.upsertLogsBatch(this._noti.impara(righe));
      } catch {
        // The copy catches up at the next read of the Mini.
      }
    }
    if (corpo && corpo.avviso && typeof corpo.avviso === "object") {
      const scritto = await this._avvisaSuIntervalloMinimo(el, el.logs || [], corpo.avviso);
      // SENTINEL_S2B_AVVISO_NON_PERSO -- rilievo 6 of S2: nothing waits to be
      // redelivered on this path, so a notice the store could not persist is
      // kept in memory and still shown, never lost in silence.
      if (!scritto) await this._avvisoInMemoria(el, el.logs || [], corpo.avviso);
    }
    return righe;
  }

  /**
   * S2b, rilievo 6: the "due dosi molto vicine" notice of a presa registered
   * in line, kept in memory when it could not be persisted. The facts are
   * those of `_avvisaSuIntervalloMinimo`; a farmaco that cannot be read leaves
   * the name out, and the card degrades. Never throws.
   */
  async _avvisoInMemoria(element, rows, avviso) {
    let nome = null;
    try {
      const farmaco = await this._local.getFarmaco(element.farmaco_id);
      nome = farmaco && typeof farmaco.nome === "string" ? farmaco.nome : null;
    } catch {
      nome = null;
    }
    const presa = Array.isArray(rows) ? rows.find((r) => r && r.stato === "presa") : null;
    tieniAvvisoInMemoria({
      client_op_id: element.client_op_id,
      farmaco_nome: nome,
      dose_numero: element.dose_numero,
      data: element.data,
      ora_tocco: element.created_at,
      op: element.op,
      motivo: MOTIVI_AVVISO.INTERVALLO_MINIMO,
      dettagli: {
        lato: avviso.lato,
        minuti_dalla_vicina: avviso.minuti_dalla_vicina,
        intervallo_minimo_minuti: avviso.intervallo_minimo_minuti,
        ora_effettiva: presa ? (presa.ora_effettiva ?? null) : null,
        ora_effettiva_vicina: avviso.ora_effettiva_vicina ?? null,
      },
    });
  }

  /** One outcome record, for the primary row of an element. */
  _esitoDi(el, op, esito, causa, inviataMs) {
    const riga = (el.logs || [])[0] || {};
    const presa = op === "presa" && riga.stato === "presa";
    return {
      chiave: chiaveEsito(riga),
      farmaco_id: riga.farmaco_id,
      data: riga.data,
      dose_numero: riga.dose_numero,
      esito,
      causa,
      op,
      presa,
      // The value frozen at the tap (M3): the time the person marked.
      ora_tocco: presa ? (riga.ora_effettiva ?? null) : (el.created_at ?? null),
      inviata_ms: inviataMs,
      bersaglio: bersaglioDi(op, riga),
      ultima_risposta_ms: null,
      tailscale: false,
      stato_mini: null,
      ora_mini: null,
      quando_ms: Date.now(),
      // S2b, decision 14: the values of the dose, for a dose that leaves the plan.
      ...valoriDellaDose(riga),
      // SENTINEL_S2B_ESITO_CON_TARGA -- the targa of the gesture: the late end
      // of its request touches this outcome only (answer to the first closing
      // of 2026-12-26).
      client_op_id: targaDi(el),
    };
  }

  /**
   * SENTINEL_S2B_LEGGI_DOSE
   * The bare reread of ONE dose from the Mini, within W2, before "Correggi a
   * presa" sends anything (choice 2 A of 2026-12-26): /undo removes a presa
   * too, so the road goes on only when the Mini holds the dose saltata or
   * open. Never throws.
   * @param {{farmaco_id: number, data: string, dose_numero: number}} dose
   * @returns {Promise<{risposto: boolean, riga: object|null}>}
   */
  async leggiDoseDalMini({ farmaco_id, data, dose_numero }) {
    try {
      const chiave = chiaveEsito({ farmaco_id, data, dose_numero });
      const letture = await this._rileggi([{ chiave, farmaco_id, data, dose_numero }]);
      const { risposto, riga } = letture.get(chiave) ?? { risposto: false, riga: null };
      return { risposto, riga };
    } catch {
      return { risposto: false, riga: null };
    }
  }

  /** Classify one record against the reread; `esito: null` = registered. */
  _classifica(e, letture, rete) {
    const l = letture.get(e.chiave);
    const risultato = classificaEsito(e, {
      risposto: Boolean(l && l.risposto),
      riga: l ? l.riga : null,
      rete,
      aperta: this._aperte.has(e.chiave),
      adessoMs: Date.now(),
      attesaMs: ATTESA_REGISTRAZIONE_MS,
      margineMs: MARGINE_NON_REGISTRATA_MS,
      ultimaRispostaMs: this.getUltimaRisposta(),
      tailscale: origineTailscale(),
    });
    return risultato === null ? { chiave: e.chiave, esito: null } : risultato;
  }

  /**
   * Reread doses from the Mini, the bare read with no fallback on the copy.
   * One request per (farmaco, day), each within W2. Never throws.
   *
   * SENTINEL_QV_RILETTA_NELLA_COPIA -- what it reads goes into the copy before anyone
   * hears of it (warning 6, 2027-01-01): a presa found here is taken also for an app
   * closed now and opened again with no network. The elements left by the old queue
   * shield their doses there, as for every read.
   * @returns {Promise<Map<string, {risposto: boolean, riga: object|null, righe: object[]}>>}
   *   `righe`: the ones of that farmaco on that day, the same list for its doses
   */
  async _rileggi(voci) {
    const letture = new Map();
    const gruppi = new Map();
    for (const v of voci) {
      const g = `${v.farmaco_id}|${v.data}`;
      if (!gruppi.has(g)) gruppi.set(g, []);
      gruppi.get(g).push(v);
    }
    await Promise.all(
      [...gruppi.values()].map(async (gruppo) => {
        const { farmaco_id, data } = gruppo[0];
        const copre = (l) => l.farmaco_id === farmaco_id && l.data === data;
        const chiesta = this._noti.chiedi();
        const r = await conAttesa(
          Promise.resolve().then(() => this._api.getLogByFarmacoData(farmaco_id, data)),
          ATTESA_RILETTURA_MS
        );
        const codice = r.tipo === "errore" && r.err ? r.err.code : undefined;
        // Only a row list, or NOT_FOUND (the farmaco is gone), says what the
        // Mini holds for the dose. Any other code proves an answer and no more.
        const risposto = r.tipo === "ok" || codice === "NOT_FOUND";
        if (r.tipo === "ok" || (codice && codice !== "DB_UNAVAILABLE")) {
          this._unreachable = false;
          this._timbraRisposta();
        } else if (r.tipo === "scaduta" || codice === "DB_UNAVAILABLE") {
          this._unreachable = true;
        }
        const righe = r.tipo === "ok" && Array.isArray(r.valore) ? r.valore : [];
        if (righe.length > 0) {
          this._noti.riletto(chiesta, righe, { chieste: gruppo.map((v) => v.chiave), copre });
          // Advisory and bounded, like every other write of the copy.
          await conAttesa(
            Promise.resolve().then(() => this._local.mirrorLogWindow(this._noti.righe(copre), data, data)),
            ATTESA_RILETTURA_MS
          );
        }
        for (const v of gruppo) {
          const riga = righe.find((x) => x && x.dose_numero === v.dose_numero) ?? null;
          letture.set(v.chiave, { risposto, riga: risposto ? riga : null, righe });
        }
      })
    );
    return letture;
  }

  /**
   * SENTINEL_S2A_RILEGGI_ESITI
   * The reread of the triggers: the open outcomes are classified again,
   * with the reread and the probe together. Nothing is ever sent. NEVER
   * throws; null when nothing could be done.
   * @param {object[]} esiti
   * @returns {Promise<{esiti: object[], registrate: string[], righe: object[], risposto: boolean}|null>}
   *   `righe`: what the Mini holds of their farmaci, on their days
   */
  async rileggiEsiti(esiti) {
    try {
      const lista = Array.isArray(esiti)
        ? esiti.filter((e) => e && typeof e.chiave === "string")
        : [];
      if (lista.length === 0) return { esiti: [], registrate: [], righe: [], risposto: false };
      const [letture, rete] = await Promise.all([
        this._rileggi(lista),
        this._sondaSicura(),
      ]);
      const finali = lista.map((e) => this._classifica(e, letture, rete));
      return {
        esiti: finali.filter((e) => e.esito !== null),
        registrate: finali.filter((e) => e.esito === null).map((e) => e.chiave),
        righe: righeRilette(letture),
        risposto: lista.some((e) => letture.get(e.chiave)?.risposto === true),
      };
    } catch {
      return null;
    }
  }

  /**
   * SENTINEL_S2A_RICHIESTA_APERTA
   * A request that outlived W is followed to its end, and its end is told
   * to the listeners: registered on a late 2xx, refused on a late 4xx,
   * closed otherwise. Rule 4.1 B: while it is open no reread concludes "non
   * registrata", and a restart abandons it (the margin covers that).
   */
  _seguiLaRichiestaAperta(el, chiamata, inviataMs) {
    const chiave = chiaveEsito((el.logs || [])[0] || {});
    // SENTINEL_S2B_FINE_CON_TARGA -- the end names its gesture (S2b).
    const client_op_id = targaDi(el);
    const mia = { inviataMs };
    this._aperte.set(chiave, mia);
    // SENTINEL_QV_FINE_SUPERATA -- found on the Mini by a reread, the presa may have been
    // undone since: its own answer, when it comes at last, does not put it back.
    const chiudi = () => {
      const superata = this._aperte.get(chiave) !== mia;
      if (!superata) this._aperte.delete(chiave);
      return { superata };
    };
    chiamata.then(
      async (valore) => {
        this._unreachable = false;
        this._timbraRisposta();
        const righe = await this._dopoLaConsegna(el, valore, chiudi());
        this._notifica({ chiave, tipo: "registrata", client_op_id, righe });
      },
      (err) => {
        chiudi();
        const codice = err && err.code;
        if (codice && codice !== "DB_UNAVAILABLE") {
          this._unreachable = false;
          this._timbraRisposta();
          this._notifica({ chiave, tipo: "rifiutata", causa: causaDelRifiuto(codice), client_op_id });
          return;
        }
        this._notifica({ chiave, tipo: "chiusa", client_op_id });
      }
    );
  }

  /** The external probe within W2: true, false, never a rejection. */
  async _sondaSicura() {
    try {
      return (await this._sonda({ attesaMs: ATTESA_RILETTURA_MS })) === true;
    } catch {
      return false;
    }
  }

  /** True while the request of this dose is still open. */
  richiestaAperta(chiave) {
    return this._aperte.has(chiave);
  }

  /** Listen to the late outcomes; returns the function that stops it. */
  ascoltaEsiti(fn) {
    if (typeof fn !== "function") return () => {};
    this._ascoltatori.add(fn);
    return () => this._ascoltatori.delete(fn);
  }

  _notifica(evento) {
    for (const fn of this._ascoltatori) {
      try {
        fn(evento);
      } catch {
        // a listener never stops the others
      }
    }
  }

  // ---- The time of the Mini's last answer ------------------

  _timbraRisposta() {
    try {
      localStorage.setItem(ULTIMA_RISPOSTA_KEY, String(Date.now()));
    } catch {
      // advisory, like the freshness
    }
  }

  /** Epoch ms of the Mini's last answer, or null. Never throws. */
  getUltimaRisposta() {
    try {
      const v = Number(localStorage.getItem(ULTIMA_RISPOSTA_KEY));
      return Number.isFinite(v) && v > 0 ? v : null;
    } catch {
      return null;
    }
  }

  // ---- The outcomes, for showing ---------------------------

  /** The stored outcomes (esitiStore.js). Never throws. */
  leggiEsiti() {
    return leggiEsitiSalvati();
  }

  /**
   * Store the outcomes in their two seats: localStorage for the app, the
   * worker's copy in IndexedDB (point 1 A of 2026-12-20). The copy lists the
   * open outcomes of a presa and the presa elements left in the old queue. A
   * presa that another gesture on the same dose carries counts too (rule 5 of
   * 2026-12-30). SENTINEL_RA_COPIA_WORKER
   * Never throws.
   * @param {Record<string, object>} esiti
   */
  async salvaEsiti(esiti) {
    salvaEsitiSalvati(esiti);
    const voci = [];
    for (const e of Object.values(esiti || {})) {
      const presa = presaNellEsito(e);
      if (presa) {
        voci.push({ farmaco_id: e.farmaco_id, data: e.data, dose_numero: e.dose_numero, ora_tocco: presa.ora_tocco ?? null });
      }
    }
    try {
      for (const el of await this.elencaRimaste()) {
        const riga = (el.logs || [])[0];
        if (el.op === "presa" && riga && riga.stato === "presa") {
          voci.push({ farmaco_id: riga.farmaco_id, data: riga.data, dose_numero: riga.dose_numero, ora_tocco: riga.ora_effettiva ?? null });
        }
      }
    } catch {
      // the copy goes without them: the worker then shows what it shows today
    }
    await scriviCopiaWorker(voci);
  }

  // SENTINEL_QTARGA_CONTA_AVVISI
  // Q-TARGA-2=B -- the seam through which the trigger-driven thunk learns
  // that a notice was written. The notice store notifies NOBODY (zero
  // listeners and zero subscribe, measured), so the plan-side reread
  // cannot be event-driven: the thunk compares the count ACROSS the pass.
  //
  // Seated on the CONCRETE class and NOT on IRepository, which never names
  // notices: the contract route would have landed on ApiRepository, which
  // is VIETATO. Italian name for coherence with the whole public surface
  // of avvisiStore.js (salvaAvviso, elencaAvvisi, rimuoviAvviso) -- a
  // deliberate, pre-existing derogation from the English-code rule.
  //
  // NEVER throws: `elencaAvvisi` returns [] when the store is unreachable
  // (avvisiStore.js :164-166), so the clinical clause of the thunk holds
  // here by construction. Callers must STILL guard the call, because
  // getRepository() hands out a bare LocalRepository when the API flag is
  // off (index.js :53-59) and that class does not carry this method.
  contaAvvisi() {
    return elencaAvvisi().length;
  }

  // SENTINEL_QZANCA_IS_UNREACHABLE
  // Q-ZANCA-4=A -- reader on the CONCRETE class, on the precedent of
  // `contaAvvisi` and NOT of `outboxCounts`. Synchronous and unable to
  // throw. Callers MUST still guard: getRepository() hands out a bare
  // LocalRepository when the API flag is off, and that class does not
  // carry this method. Absence hides NOTHING there -- with no server
  // there is no "senza collegamento" to report -- which is why the M2
  // argument of Q-RINTOCCO-2=A does not apply here. Returns `null`
  // until the first measure.
  isUnreachable() {
    return this._unreachable;
  }

  // SENTINEL_QTIRANTE_OUTBOX_COUNTS
  // Q-RINTOCCO-2=A -- IDENTICAL surface on both concrete classes, and NO
  // capability check anywhere. `LocalRepository.outboxCounts` :684 exists
  // already; this is its forwarder, so the state layer reads the queue
  // through whichever class the factory handed it (index.js :53-59).
  //
  // Precedent is Q-QSEPT-6=A (LocalRepository :722-732), NOT Q-TARGA-3=A.
  // There, absence of `contaAvvisi` means "no notice", which is the
  // pre-repair behaviour. Here absence would mean "empty parking lot while
  // elements ARE parked", and 14.5.1 makes `Da controllare: N` the one
  // state that asks for human hands. That is M2, so the surface must EXIST
  // on both classes instead of being probed for.
  //
  // NOT a forwarder in the sense of the block above: it delegates to
  // `_local`, not to `_api`, and `outboxCounts` is absent from
  // ApiRepository (measured). The completeness net at
  // SyncRepository.test.js walks ApiRepository.prototype, so it never sees
  // this name.
  //
  // MAY REJECT, unlike `contaAvvisi` right above: `_wrap` (LocalRepository
  // :57-64) re-throws a classified RepositoryError. A caller must NEVER
  // read a rejection as zero -- see src/state/coda.js.
  async outboxCounts() {
    return this._local.outboxCounts();
  }

  // ==========================================================
  // The elements left by the old queue (S2a: decision 11 of 2026-10-30,
  // choice 4 A and points 2 A and 3 A of 2026-12-20)
  // ==========================================================
  // SENTINEL_S2A_RIMASTE
  // They never leave by themselves: no drain, no trigger. They leave only on
  // the person's tap, one at a time, through the delivery of the old queue
  // (same targa, same outcomes). "Invia adesso" exists only for the elements
  // that ADD a registration (presa, salta, sospendi), and only after a reread
  // of the dose: a dose the Mini holds closed, or whose row was born after
  // the element, is not sent. The elements that remove or move a
  // registration (the undos, ripristina, recupero) only have "Elimina": the
  // Mini keeps no modification time on its rows (v01_init.sql), so an old
  // undo could remove a more recent registration unseen (M2).

  /** The left elements, pending and parked, in tap order. MAY reject. */
  async elencaRimaste() {
    const pending = await this._local.outboxList("pending");
    const parked = await this._local.outboxList("parked");
    return [...pending, ...parked].sort((a, b) => a.id - b.id);
  }

  /**
   * "Invia adesso". NEVER throws.
   * @returns {Promise<{esito: string, stato_mini?: string|null, ora_mini?: string|null, motivo?: string|null, ultimaRispostaMs?: number|null}>}
   *   esito: inviata | rifiutata | non_inviata | non_risponde | rimasta |
   *          non_inviabile | assente | errore
   */
  async inviaRimasta(id) {
    let el;
    try {
      el = await this._local.outboxGet(id);
    } catch {
      return { esito: "errore" };
    }
    if (!el) return { esito: "assente" };
    const riga = (el.logs || [])[0];
    if (!OP_CHE_AGGIUNGONO.includes(el.op) || !riga) return { esito: "non_inviabile" };

    // SENTINEL_S2A_RIMASTA_RILETTURA
    // The reread of the dose BEFORE anything leaves.
    const chiave = chiaveEsito(riga);
    const letture = await this._rileggi([
      { chiave, farmaco_id: riga.farmaco_id, data: riga.data, dose_numero: riga.dose_numero },
    ]);
    const l = letture.get(chiave);
    if (!l || !l.risposto) {
      return { esito: "non_risponde", ultimaRispostaMs: this.getUltimaRisposta() };
    }
    const rigaMini = l.riga;
    if (rigaMini && STATI_CHIUSI.includes(rigaMini.stato)) {
      return {
        esito: "non_inviata",
        motivo: "chiusa",
        stato_mini: rigaMini.stato,
        ora_mini: rigaMini.ora_effettiva ?? null,
      };
    }
    if (rigaMini && nataDopo(rigaMini.created_at, el.created_at)) {
      return { esito: "non_inviata", motivo: "cambiata" };
    }

    // The delivery of the old queue, bounded by W. Its effects on the queue
    // (remove, park) still apply when the answer comes later: they are the
    // end of THIS tap's request, not a sending by itself.
    const r = await conAttesa(
      Promise.resolve().then(() => this._deliverElement(el)),
      ATTESA_REGISTRAZIONE_MS
    );
    if (r.tipo === "scaduta") {
      return { esito: "non_risponde", ultimaRispostaMs: this.getUltimaRisposta() };
    }
    if (r.tipo === "errore") return { esito: "errore" };
    const outcome = r.valore;
    if (outcome === "delivered" || outcome === "refused") {
      await conAttesa(this._refreshTouchedWindow(el.logs || []), ATTESA_RILETTURA_MS);
    }
    if (outcome === "delivered") return { esito: "inviata" };
    if (outcome === "halted") {
      return { esito: "non_risponde", ultimaRispostaMs: this.getUltimaRisposta() };
    }
    if (outcome === "ritentabile") return { esito: "rimasta" };
    if (outcome === "refused") return { esito: "rifiutata", motivo: "chiusa" };
    let motivo = null;
    try {
      const dopo = await this._local.outboxGet(id);
      motivo = dopo ? (dopo.parked_reason ?? null) : null;
    } catch {
      motivo = null;
    }
    return { esito: "rifiutata", motivo };
  }

  /**
   * "Elimina", after the person's confirmation. Removes the element; the
   * caller classifies the dose with a reread (point 3 A). MAY reject: the
   * element is then still there, and nothing was lost.
   * @returns {Promise<object|null>} the removed element
   */
  async eliminaRimasta(id) {
    const el = await this._local.outboxGet(id);
    if (!el) return null;
    await this._local.outboxRemove(id);
    return el;
  }

  /**
   * Deliver ONE element. VERB-DRIVEN (Q-TER-1=A): the route is a function
   * of the derived verb, NEVER of `row.stato`. Measured: `stato` travels
   * on none of the five payloads, it only selects the branch, so forcing
   * it cannot falsify the record (M3).
   *
   * @returns {Promise<"delivered"|"parked"|"halted"|"refused"|"ritentabile">}
   *   `ritentabile` (decisione 2): delivered, but the notice the 2xx asked
   *   for could not be persisted -- the element stays pending, no attempt
   *   charged, redelivered at the next pass (dedup server side).
   */
  async _deliverElement(element) {
    const delivery = deriveDelivery(element);
    if (!delivery) {
      // R-4 PARK-ON-UNKNOWN: never guess a route.
      await this._local.outboxPark(
        element.id,
        PARK_REASONS.ROTTA_NON_DERIVABILE
      );
      return "parked";
    }
    const rows = delivery.rows || [];
    let risposta = null;
    try {
      if (delivery.method === "batch") {
        // Atomic couple (Q2.A): the copies keep `stato`, because
        // ApiRepository detects the couple by predicate. COPIES only --
        // the frozen logs are never mutated (M3).
        risposta = await this._api.upsertLogsBatch(
          rows.map((r) => ({ ...r, client_op_id: element.client_op_id }))
        );
      } else {
        const head = rows[0];
        const patch = this._patchForVerb(
          delivery.verb,
          head,
          element.client_op_id
        );
        if (!patch) {
          await this._local.outboxPark(
            element.id,
            PARK_REASONS.ROTTA_NON_DERIVABILE
          );
          return "parked";
        }
        risposta = await this._api.upsertLog(
          head.farmaco_id,
          head.data,
          head.dose_numero,
          patch
        );
      }
    } catch (err) {
      const code = err && err.code;

      // Q-SEX-2=A, POSITIONAL partition. No `.code` means the throw did not
      // come from transport but from the two pure-JS sites inside the try
      // (rows.map, _patchForVerb). That is the INTERNAL class: re-throw, and
      // the caller (S2a: inviaRimasta) reports it, leaving the element as it
      // is. Parking it here was the divergence that -sexies closed.
      // SENTINEL_SEX_RETHROW_NOCODE
      if (!code) throw err;
      if (code !== "DB_UNAVAILABLE") this._timbraRisposta();
      // SENTINEL_QZANCA_LATCH_CONSEGNA
      // Q-OGIVA-3=A / Q-ZANCA-2=A -- ONE statement that lights AND
      // extinguishes, seated ABOVE the halting branch instead of
      // inside it. That branch carries TWO codes, and UNAUTHORIZED
      // proves the server ANSWERED: lighting on the branch itself
      // would leave the latch on with the phone online, which is the
      // taxonomy finding of R-2.
      this._unreachable = code === "DB_UNAVAILABLE";
      // Unreachable and 5xx both surface as DB_UNAVAILABLE (measured in
      // apiClient); together with UNAUTHORIZED they STOP the queue and
      // leave the element in it. Never parked: parking a true dose for
      // someone else's outage would expose it to the Elimina button.
      if (code === "DB_UNAVAILABLE" || code === "UNAUTHORIZED") {
        return "halted";
      }
      // s.6.266 (Q-QUATER-2=A): every business error PARKS, none drops.
      // Dropping a broken 4xx would lose a dose really taken (M2) and send
      // the card back to "da prendere" (M1); parking loses nothing, because
      // the parking lot never discards. The queue proceeds and the
      // protection stays ON (14.4.4). Spec 14.3 norms the ACTION, which is
      // UNCHANGED here -- every 4xx still parks. What changes is the LABEL.
      //
      // Q-QQUIN-2=A: the catch-all becomes FIVE outcomes. In the old form
      // ROTTA_NON_DERIVABILE carried TWO meanings -- the true one at :256
      // and :279, where no route could be derived BEFORE sending, and a
      // false one here, where the route was derived correctly and the
      // SERVER refused. The reason is what the person reads in the parking
      // lot (14.3), so the second label was a false explanation.
      // SENTINEL_S2C2B_CATCH_FIVE
      let reason;
      if (code === "CONFLICT") {
        // SENTINEL_S6273_DROP
        // s.6.273 EMESSA. Spec 14.3 :1102 contemplates TWO outcomes on
        // this row; this branch has THREE (Q-NODO-2=A, -3=A, -4=A).
        //
        // ORDER IS THE CLINICAL CLAUSE and not a style choice: the
        // notice is the M2 compensation for the drop, so it is
        // persisted BEFORE outboxRemove. The only window that can
        // open is "notice without drop", which is benign -- the
        // element stays queued, is redelivered, earns the same 409
        // and rewrites the SAME key, one per targa (Q-LETTO-4=A).
        // The reverse order loses the gesture.
        //
        // s.6.267 EXTINGUISHED here: its premise was that the 14.5
        // surface did not exist. CONFLITTO_VERO stays ACTIVE and does
        // NOT become historical -- the prediction written at its
        // emission assumed two outcomes (Registro voce 158).
        if (await this._avvisaSuConflitto(element, rows)) {
          // Outside a try, exactly like the normal drop at the tail
          // of this method: a failing outboxRemove propagates, spends
          // one attempt and leaves the element queued. Nothing lost.
          await this._local.outboxRemove(element.id);
          return "refused";
        }
        // No presa among the rows SENT, or the notice could not be
        // written: park, which is the pre-F2 behaviour and is safe.
        reason = PARK_REASONS.CONFLITTO_VERO;
      } else if (code === "CONSTRAINT_VIOLATION") {
        // 409 and 422 collapse here (apiClient :33-34, MEASURED). Against a
        // server without CONFLICT a true conflict lands here too: imprecise
        // label, identical action, zero clinical stake.
        reason = PARK_REASONS.RICHIESTA_ROTTA;
      } else if (code === "NOT_FOUND") {
        // Farmaco OR dose: the ownership check collapses missing /
        // other-user / inactive onto 404 by security-by-obscurity.
        reason = PARK_REASONS.FARMACO_O_DOSE_ASSENTE;
      } else {
        // GENERIC, plus any raw throw with no `.code` from inside the try
        // (:267 map, :271 _patchForVerb). The ROUTING of that second case is
        // NOT touched here: it still parks at once, without the N=3 of 14.3.
        // That deviation stays open and is the matter of -sexies. Only the
        // label changes, from a false one to a truthful one.
        reason = PARK_REASONS.ERRORE_NON_CLASSIFICATO;
      }
      await this._local.outboxPark(element.id, reason);
      return "parked";
    }
    // SENTINEL_D2_AVVISO_INTERVALLO
    // Decisione 2. A 2xx on /presa may carry `avviso`: the presa IS
    // registered (M2 holds, nothing to roll back) but lies under the minimum
    // interval from another presa of the same farmaco, in real minutes
    // measured server side. The person must see it (Spec 14.5 p.4), so the
    // notice is persisted BEFORE the drop, in the order the conflict notice
    // already uses: if it cannot be written the element STAYS QUEUED and the
    // redelivery earns dedup:true with the avviso recomputed server side --
    // nothing lost, nothing doubled (targa). The batch answer of
    // ApiRepository is [presaRow, ricalcEcho]: the body is its first element.
    // `ritentabile` is the outcome that leaves the element pending without
    // charging an attempt: the server did not fail, the phone's store did.
    this._timbraRisposta();
    // SENTINEL_QV_RIMASTA_CONSEGNATA -- the copy has these rows since the tap, and the
    // element was their shield: once it is gone, a read asked before would cover them.
    this._noti.impara(righeAccettate(element, risposta));
    const corpo = Array.isArray(risposta) ? risposta[0] : risposta;
    if (corpo && corpo.avviso && typeof corpo.avviso === "object") {
      const scritto = await this._avvisaSuIntervalloMinimo(element, rows, corpo.avviso);
      if (!scritto) return "ritentabile";
    }
    await this._local.outboxRemove(element.id);
    return "delivered";
  }

  /**
   * Decisione 2 -- persist the "due dosi molto vicine" notice for a presa
   * the server registered with an `avviso`. NEVER throws, same clause and
   * same reason as _avvisaSuConflitto. `false` means the caller must NOT
   * drop the element yet.
   *
   * The time shown is the RECORDED dose time, read from the presa row that
   * was actually sent (M3: never the tap for a retroactive presa); the
   * numbers are the server's, in real minutes.
   *
   * @param {object} element the outbox element
   * @param {any[]} rows delivery.rows -- the rows actually SENT
   * @param {object} avviso the server `avviso` object
   * @returns {Promise<boolean>} true only if the notice reads back
   */
  async _avvisaSuIntervalloMinimo(element, rows, avviso) {
    const presa =
      Array.isArray(rows) ? rows.find((r) => r && r.stato === "presa") : null;
    let farmaco = null;
    try {
      farmaco = await this._local.getFarmaco(element.farmaco_id);
    } catch {
      return false;
    }
    if (!farmaco || typeof farmaco.nome !== "string") return false;

    return salvaAvviso({
      client_op_id: element.client_op_id,
      farmaco_nome: farmaco.nome,
      dose_numero: element.dose_numero,
      data: element.data,
      ora_tocco: element.created_at,
      op: element.op,
      motivo: MOTIVI_AVVISO.INTERVALLO_MINIMO,
      dettagli: {
        lato: avviso.lato,
        minuti_dalla_vicina: avviso.minuti_dalla_vicina,
        intervallo_minimo_minuti: avviso.intervallo_minimo_minuti,
        ora_effettiva: presa ? (presa.ora_effettiva ?? null) : null,
        ora_effettiva_vicina: avviso.ora_effettiva_vicina ?? null,
      },
    });
  }

  /**
   * s.6.273 -- decide whether a true conflict may be DROPPED, and pay
   * for the drop with a durable notice (Q-NODO-2=A, Q-NODO-3=A).
   *
   * NEVER throws. A throw from here would leave the catch block of
   * _deliverElement, reach _drainOutbox and be routed to the INTERNAL
   * class, spending an attempt on an element that failed for a
   * business reason -- the outcome avvisiStore.js :22-27 calls wrong.
   *
   * `false` means the caller MUST NOT drop. Parking is the pre-F2
   * behaviour and is clinically safe: the lot never discards.
   *
   * SENTINEL_S6273_AVVISO
   *
   * @param {object} element the outbox element
   * @param {any[]} rows delivery.rows -- the rows actually SENT
   * @returns {Promise<boolean>} true only if the notice reads back
   */
  async _avvisaSuConflitto(element, rows) {
    // Q-NODO-3=A. The discriminant is the ROW and not the gesture:
    // for the annulla* verbs deriveDelivery :277 hands over the FIRST
    // row only and the others are protection-only (s.6.262). A card
    // composed on a row never sent would state something false, which
    // is M3. Measured: `stato: presa` has ONE production writer,
    // recalc.js :395.
    const contienePresa =
      Array.isArray(rows) && rows.some((r) => r && r.stato === "presa");
    if (!contienePresa) return false;

    // Q-NODO-2=A: the MIRROR and not the network. We are inside the
    // catch of a delivery that just failed; if the cause is the
    // network, a second network read fails with it and the notice
    // would never be written in the very scenario it exists for.
    // Read AFTER the discriminant, so the farmaco is fetched only
    // when a drop is actually on the table.
    let farmaco = null;
    try {
      farmaco = await this._local.getFarmaco(element.farmaco_id);
    } catch {
      return false; // Q-LETTO-7=A: a failed read does NOT drop.
    }
    // A missing farmaco is a FAILED read, not an empty one.
    if (!farmaco || typeof farmaco.nome !== "string") return false;

    // The seven facts are ALL element fields (Q-NODO-3=A) except the
    // name, denormalised here at drop time (Q-LETTO-4=A). salvaAvviso
    // validates every one and returns false on any gap, so a
    // malformed element PARKS instead of dropping.
    return salvaAvviso({
      client_op_id: element.client_op_id,
      farmaco_nome: farmaco.nome,
      dose_numero: element.dose_numero,
      data: element.data,
      ora_tocco: element.created_at,
      op: element.op,
      motivo: MOTIVI_AVVISO.CONFLITTO,
    });
  }

  /**
   * Build the ApiRepository patch that FORCES the branch of `verb`.
   * Returns null when the verb has no branch: the caller parks (R-4).
   */
  _patchForVerb(verb, row, targa) {
    const { stato: _dropStato, ...bare } = row;
    const stamped = { ...bare, client_op_id: targa };
    if (verb === "presa") return { ...stamped, stato: "presa" };
    if (verb === "saltata") return { ...stamped, stato: "saltata" };
    if (verb === "sospesa") return { ...stamped, stato: "sospesa" };
    // 'prevista' and 'ricalcolata' select the same /log/undo branch and
    // neither is transmitted: the literal is a branch selector only.
    if (verb === "undo") return { ...stamped, stato: "prevista" };
    // recupero: NO `stato` at all. The guard discriminates by PRESENCE and
    // TYPE of recupero_minuti (s.6.264). This is what extinguishes #18-L1:
    // the recupero row carries stato='ricalcolata' and would otherwise
    // reach /log/undo, losing the recalculation of dose N+1 (M1).
    if (verb === "recupero") return stamped;
    return null;
  }

  /**
   * Chiusura del giro (14.3): re-read the plan window covering the rows
   * just touched, to realign the mirror. ADVISORY -- it goes through the
   * guard (mirror + freshness + shield) and its failure can NEVER fail a
   * touch that is already annotated (Q-QUATER-4=A, Q-QUATER-5=A).
   */
  async _refreshTouchedWindow(logs) {
    const dates = logs
      .map((l) => l && l.data)
      .filter(Boolean)
      .sort();
    if (dates.length === 0) return;
    try {
      await this.getLogByRange(dates[0], dates[dates.length - 1]);
    } catch {
      // advisory only
    }
  }
}
