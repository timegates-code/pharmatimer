// ============================================================
// Action creators — async thunks closing over {dispatch, getState, repo}.
// All domain work stays pure (recalc/planBuilder); thunks orchestrate
// I/O (repo) and state transitions (dispatch).
// See Changelog Fase 2 §11 (AMB-5b2, AMB-6) + §13 + §6.27 (AMB-7a.M).
// ============================================================

import {
  applyAssunzione,
  applySalto,
  applySospensione,
  applyRecupero,
  applyRipristino,
  applyAnnullaAssunzione,
} from '../domain/recalc.js';
import { buildMultiDayPlan } from '../domain/planBuilder.js';
// SENTINEL_QV_IMPORT_REGISTRO
import { creaRegistro } from '../domain/registro.js';
import { cambiaOrario } from '../domain/cambioOrario.js';
import { firmaOrari } from '../domain/firmaOrari.js';
// CP4 par.6.172/175: opt-in seed loader for completeOnboarding('demo').
import { runSeedIfNeeded } from '../data/seed.js';
// CP6 v3.0.0 Step 1 (§6.180-181): direct db access for resetAllData
// thunk transaction (clear+re-add atomic). The repo abstraction does
// not expose a clear-all primitive, and adding one for a single
// 1-shot use-case would be scope-creep. Documented as deviation.
import { db, ONBOARDING_LS_KEY } from '../data/db.js'; // BUG-m fix s.6.251
import { addDays } from '../utils/time.js';
import { resolveNow } from '../utils/now.js';
import {
  PLAN_DAYS_BEFORE,
  PLAN_DAYS_AFTER,
  PLAN_TOTAL_DAYS,
  GET_FARMACI_SOLO_ATTIVI,
  // SENTINEL_S2A_IMPORT_THROTTLE
  RILETTURA_THROTTLE_MS,
  // SENTINEL_S2B_IMPORT_ACTIONS
  N_DA_REGISTRARE_MIN,
} from '../domain/constants.js';
import { chiaviDaRegistrare } from '../domain/daRegistrare.js';
import { preseDichiarate, daRegistrarePerUnaPresa } from '../domain/postoDellaDose.js';
import { selectToday, selectProfiloById, selectEntryByKey } from './selectors.js';
import { commitApplyResult } from './applyHelper.js';
// SENTINEL_QTIRANTE_IMPORT_ACTIONS
import { raccogliCoda, raccogliStatoCopia } from './coda.js';
// SENTINEL_S2A_IMPORT_ACTIONS
import { creaGestoreEsiti } from './esiti.js';
import {
  ESITI,
  CAUSE,
  chiaveEsito,
  bloccaCard,
  valoriDellaDose,
} from '../domain/esitoRegistrazione.js';
// SENTINEL_FO_IMPORT_ACTIONS
import {
  ESITI_SALVA,
  STATI_INCERTO,
  improntaScheda,
  nomeUguale,
  risolviIncerto,
} from '../domain/salvataggio.js';
import { defaultNewId } from '../domain/outboxSplitter.js';
import { leggiIncerti, scriviIncerti } from '../data/repository/salvataggiStore.js';
import {
  leggiOreTenute,
  oreTenuteDal,
  scriviOreTenute,
  svuotaOreTenute,
} from '../data/repository/oreTenuteStore.js';
import {
  testoSalvaNonRiuscito,
  testoEliminaNonRiuscito,
  testoProfiloNonRiuscito,
} from '../utils/testi.js';
import { rescheduleAllNotifications } from '../services/notifications.js';

// ------------------------------------------------------------
// Internal helpers
// ------------------------------------------------------------
// NOTE: `resolveNow` used to live here as a private helper.
// It was extracted to `src/utils/now.js` in Sessione 6 (AMB-6.A)
// so that the hook `useNow`, selectors and thunks share a single
// source of truth for "now" resolution.

/**
 * Convert an array of {chiave, valore} rows (as returned by repo.getAllSettings)
 * into a plain object keyed by `chiave`. Handles both shapes defensively:
 *   - Array<{chiave, valore}> → { chiave: valore, ... }
 *   - Plain object            → returned as-is
 *   - null / undefined        → {}
 */
function normaliseSettingsDict(raw) {
  if (raw == null) return {};
  if (Array.isArray(raw)) {
    const out = {};
    for (const row of raw) {
      if (row && typeof row.chiave === 'string') {
        out[row.chiave] = row.valore;
      }
    }
    return out;
  }
  if (typeof raw === 'object') return { ...raw };
  return {};
}

// ------------------------------------------------------------
// Thunk factory
// ------------------------------------------------------------

/**
 * Default no-op services bag — used when callers (e.g. legacy tests)
 * invoke `createActions` without the `services` parameter. The shape
 * mirrors the production singleton from `services/notifications.js`
 * but every method is a no-op. §6.126 (Sessione 9-B parte 2/2).
 */
function defaultNoopServices() {
  return {
    notifications: {
      isSupported: () => false,
      getPermission: () => 'default',
      requestPermission: () => Promise.resolve('default'),
      scheduleNotification: () => {},
      cancelNotification: () => {},
      cancelAll: () => {},
      showDoseNotification: () => {},
      getPendingCount: () => 0,
    },
    // Client of the reminder channel, step 2: the shape of
    // services/canalePush.js, inert.
    canale: {
      prepara: () => Promise.resolve(null),
      iscriviNelGesto: () => null,
      accendi: () => Promise.resolve(null),
      rinnova: () => Promise.resolve(null),
      spegni: () => Promise.resolve(null),
      pubblica: () => Promise.resolve(null),
      leggiStato: () => Promise.resolve(null),
    },
  };
}

/**
 * Build the action bag bound to the provider's dispatch/getState/repo/services.
 * @param {{
 *   dispatch: (a: {type: string, payload?: any}) => void,
 *   getState: () => import('./reducer.js').AppState,
 *   repo: any,
 *   services?: { notifications: any },
 * }} deps
 */
export function createActions({ dispatch, getState, repo, services = defaultNoopServices() }) {

  // §6.126 — Centralised reschedule helper. Called from every thunk
  // that mutates plan-relevant state (apply* dose actions, cambioProfilo,
  // 7 thunks Config, setSetting toggle on). Gates on:
  //   - state.status === 'ready' (otherwise plan/farmaci may be empty)
  //   - state.impostazioni.notifiche_attive === 1 (master switch)
  // AMB-9.E' (sincrona idempotente cancel-then-rebuild atomico): the
  // helper executes synchronously inside the calling microtask, so
  // back-to-back calls from rapid dispatches are safe.
  function maybeReschedule(state) {
    if (!state || state.status !== 'ready') return;
    if (state.impostazioni?.notifiche_attive !== 1) return;
    rescheduleAllNotifications(state, services.notifications);
  }

  // ----------------------------------------------------------
  // Reminder channel ad app chiusa (client of branch A, step 2)
  // ----------------------------------------------------------
  // The I/O lives in services/canalePush.js, which serializes it and never
  // throws; these thunks only carry its record into the state. They never
  // throw either: the channel is a reminder, and the app opens whatever it
  // does (decision 15). Outside API mode the service answers null and the
  // state is left as it is.
  async function registraCanale(operazione, tipo = 'CANALE_ISCRIZIONE') {
    try {
      const esito = await operazione();
      if (esito) dispatch({ type: tipo, payload: esito });
      return esito ?? null;
    } catch {
      return null;
    }
  }

  /**
   * The renewal: at the opening (end of init) and at every return to the
   * foreground (AppContext). `voluto` is the toggle; when absent it is read
   * from the state.
   */
  function rinnovaCanale({ voluto } = {}) {
    const canale = services.canale;
    if (!canale) return Promise.resolve(null);
    return registraCanale(() => {
      const vuole = typeof voluto === 'boolean'
        ? voluto
        : getState().impostazioni?.notifiche_attive === 1;
      return canale.rinnova({ voluto: vuole });
    });
  }

  /** After the toggle's tap: the outcome of the subscription the tap made, or null. */
  function accendiCanale(esitoGesto) {
    const canale = services.canale;
    if (!canale) return Promise.resolve(null);
    return registraCanale(() => canale.accendi(esitoGesto ?? null));
  }

  /** The toggle off, or the permission revoked. */
  function spegniCanale() {
    const canale = services.canale;
    if (!canale) return Promise.resolve(null);
    return registraCanale(() => canale.spegni());
  }

  /**
   * Publish the plan of this state (step 3). The caller passes the state
   * React has committed: the effect of AppContext, or stateRef at a return
   * to the foreground, never a getState() right after a dispatch. Only with
   * the app ready and the toggle on.
   */
  function pubblicaCanale(stato) {
    const canale = services.canale;
    if (!canale || typeof canale.pubblica !== 'function') return Promise.resolve(null);
    if (!stato || stato.status !== 'ready' || stato.impostazioni?.notifiche_attive !== 1) {
      return Promise.resolve(null);
    }
    return registraCanale(() => canale.pubblica(stato), 'CANALE_PUBBLICAZIONE').then((esito) => {
      // Step 4: the state is read again after every publication that reached
      // for the server, whatever its outcome. Unchanged content did not.
      if (esito && (esito.esito === 'pubblicata' || esito.motivo === 'pubblicazione')) {
        void leggiStatoCanale({ voluto: true });
      }
      return esito;
    });
  }

  /**
   * GET /api/push/stato (step 4): at the opening, at every return to the
   * foreground, at the entry of Oggi and of Impostazioni, after every
   * publication that reached for the server, and at the tap of the line of
   * Oggi. Never at intervals (Q-SYNC). Only with the toggle on: `voluto`
   * when given, else the state's.
   */
  async function leggiStatoCanale({ voluto } = {}) {
    const canale = services.canale;
    if (!canale || typeof canale.leggiStato !== 'function') return null;
    const vuole = typeof voluto === 'boolean' ? voluto : getState().impostazioni?.notifiche_attive === 1;
    if (!vuole) return null;
    try {
      const lettura = await canale.leggiStato();
      if (!lettura) return null;
      if (lettura.risposta) {
        dispatch({
          type: 'CANALE_STATO',
          payload: {
            risposta: lettura.risposta,
            lettoMono: lettura.lettoMono,
            lettoMs: lettura.lettoMs,
            deviceId: lettura.deviceId ?? null,
          },
        });
      } else {
        dispatch({ type: 'CANALE_STATO_ERRORE', payload: lettura.errore ?? 'errore' });
      }
      return lettura;
    } catch {
      return null;
    }
  }


  // ----------------------------------------------------------
  // The log as this phone knows it, and the plan drawn from it
  // ----------------------------------------------------------
  // SENTINEL_QV_PIANO_DAL_REGISTRO
  // Cause 5 of the phase 1, warnings 6 and 15 (2027-01-01). The plan on screen is the log
  // read last, the gestures the Mini has confirmed since, and the ones on their way:
  // domain/registro.js says which row stands. Whatever changes it -- a read, a gesture that
  // does not go through, a save, another profile -- draws it again from there, and never
  // from a picture of before: a picture brings back what the others have changed meanwhile.
  const registro = creaRegistro();

  // SENTINEL_QV_UN_DISEGNO_DOPO
  // The plan sent last, until the state shows it: getState() follows a dispatch one drawing
  // later (AppContext). A gesture made in between started from the plan of before, and put
  // back to take a dose that a reread had just found taken.
  let mandato = null;

  const schermo = {
    /** The plan as the next drawing shows it, and the day it is of. */
    adesso() {
      const { plan, lastBuiltForDay: giorno } = getState();
      return mandato !== null && mandato.sopra === plan ? mandato : { plan, giorno };
    },

    /** Every plan goes to the state from here. A gesture does not change its day. */
    manda(azione) {
      const { plan, lastBuiltForDay: giorno = schermo.adesso().giorno } = azione.payload;
      mandato = { plan, giorno, sopra: getState().plan };
      dispatch(azione);
    },

    /**
     * The plan of that day again, from the log as it is now: the farmaci, the rows and the
     * profile are the ones of `stato`.
     */
    disegna(giorno, stato = getState()) {
      const { profiloAttivo: profilo, farmaci, orari } = stato;
      if (profilo) schermo.manda({ type: 'REBUILD_PLAN', payload: pianoDi(giorno, { profilo, farmaci, orari }) });
    },

    /**
     * After a gesture that did not go through, or that the Mini took only in part, and
     * after the reread of a dose. NEVER throws: an outcome is still to be written.
     */
    ridisegna() {
      try {
        schermo.disegna(schermo.adesso().giorno ?? selectToday(getState()));
      } catch {
        // the reread that follows says it
      }
    },
  };

  /** The plan of a day from the log as it is now, and the prese of the doses that left it. */
  function pianoDi(giorno, { profilo, farmaci, orari }) {
    const startDate = addDays(giorno, -PLAN_DAYS_BEFORE);
    const righe = registro.righe();
    return {
      plan: costruisciPiano({
        profilo, farmaci, orari, today: giorno, logAssunzioni: righe.filter((l) => l.data >= startDate),
      }),
      lastBuiltForDay: giorno,
      preseUscite: righe.filter((l) => l.data < startDate && l.stato === 'presa'),
    };
  }

  // ----------------------------------------------------------
  // S2a -- the outcomes of the registrations, and the reread
  // ----------------------------------------------------------
  // SENTINEL_S2A_RILETTURA_THUNK
  // Decision 1 of 2026-11-12: nothing is sent later by itself. The
  // triggers that used to drain the queue (init, tick, foreground, online)
  // now only REREAD: the doses with an open outcome are classified again
  // against the Mini, and the plan is rebuilt from the Mini when it answers
  // again. The doses whose gesture is still on its way in this session are
  // left to the write path. Throttled at RILETTURA_THROTTLE_MS.
  //
  // NEVER throws, in ANY branch: it is awaited inside the try of init(),
  // where an escaping rejection would dispatch INIT_ERROR over INIT_SUCCESS.
  const esiti = creaGestoreEsiti({ dispatch, repo });
  let ultimaRilettura = 0;
  let ascoltoAttivo = false;

  function daRileggere(e) {
    return bloccaCard(e) && !esiti.inVolo(e.chiave);
  }

  /**
   * SENTINEL_QV_ESITO_COL_SUO_PIANO
   * Warning 6 of the phase 1 (2027-01-01): an outcome goes away only together with a plan
   * that shows its dose as the Mini holds it. The rows just read go into the log, the plan
   * is drawn from it, and only then the outcomes change: nobody ever sees PRESA in between.
   * The whole plan is read again behind, and may take its time, or fall on the copy.
   * @param {{righe?: object[], registrate?: string[], esiti?: object[]}} letti what the
   *   Mini said (SyncRepository.rileggiEsiti)
   * @param {(righe: object[]) => void} impara how those rows go into the log
   */
  function chiudiEsiti({ righe, registrate, esiti: nuovi }, impara) {
    if (Array.isArray(righe) && righe.length > 0) {
      impara(righe);
      schermo.ridisegna();
    }
    esiti.rimuovi(registrate);
    esiti.imposta(nuovi);
  }

  /**
   * Ask the Mini how the gestures of these outcomes ended, and show it. NEVER sends.
   * SENTINEL_QV_ESITO_DI_CUI_SI_CHIEDE -- the answer travels too. An outcome that is not the
   * one asked about any more went away with its plan, or belongs to a newer gesture: the
   * answer leaves it alone, or "Non registrata" would come back on a dose just registered.
   * @param {object[]} aperti records of the map, as they are there
   */
  async function rileggiEMostra(aperti) {
    if (typeof repo.rileggiEsiti !== 'function') return null;
    const chiesta = registro.chiedi();
    const letti = await repo.rileggiEsiti(aperti);
    if (letti) {
      const { righe, registrate = [], esiti: nuovi = [] } = letti;
      const ancora = (chiave) => aperti.some((e) => e.chiave === chiave && esiti.tutti()[chiave] === e);
      chiudiEsiti(
        { righe, registrate: registrate.filter(ancora), esiti: nuovi.filter((e) => ancora(e.chiave)) },
        (rilette) => registro.riletto(chiesta, rilette, { chieste: aperti.map((e) => e.chiave) })
      );
    }
    return letti;
  }

  async function rileggiEsiti({ forza = false } = {}) {
    try {
      const adesso = Date.now();
      if (!forza && adesso - ultimaRilettura < RILETTURA_THROTTLE_MS) return;
      ultimaRilettura = adesso;
      // SENTINEL_FO_RILETTURA_AI_TRIGGER -- the list after a save whose outcome is
      // not known: beside the registrations, which never wait for it. This is its
      // slow way, the opening and the minute; the quick one is rileggiSalvataggi.
      if (elencoInDubbio()) rileggiElenco();
      const aperti = Object.values(esiti.tutti()).filter(daRileggere);
      const latch = getState().senzaCollegamento === true;
      if (aperti.length === 0 && !latch) return;
      const letti = aperti.length > 0 ? await rileggiEMostra(aperti) : null;
      if (latch || letti?.risposto === true) {
        try {
          await rebuildPlan();
        } catch {
          // advisory only
        }
      }
      await raccogliCoda({ dispatch, repo });
    } catch {
      // never throws
    }
  }

  /**
   * SENTINEL_S2B_STESSO_GESTO -- true when the outcome on the dose is the one
   * of the gesture whose request just ended: the same targa. An outcome
   * without a targa (the presa of "Correggi a presa", written before anything
   * left) belongs to no request.
   */
  function stessoGesto(e, evento) {
    return Boolean(e) && typeof e.client_op_id === 'string' && e.client_op_id === evento.client_op_id;
  }

  // The late end of a request that outlived W (SyncRepository,
  // SENTINEL_S2A_RICHIESTA_APERTA). Subscribed once, at the first init.
  // SENTINEL_S2B_FINE_TARDIVA -- S2b, answer to the first closing of
  // 2026-12-26: the late end touches only the outcome of its own gesture. On
  // the outcome of another gesture -- the presa of "Correggi a presa" behind
  // its /undo -- it neither removes nor changes anything: the reread and the
  // plan start again.
  function ascoltaEsitiTardivi() {
    if (ascoltoAttivo || typeof repo.ascoltaEsiti !== 'function') return;
    ascoltoAttivo = true;
    repo.ascoltaEsiti((evento) => {
      if (!evento || typeof evento.chiave !== 'string') return;
      // 'chiusa': rule 4.1 B, the next reread decides after the margin.
      if (evento.tipo !== 'registrata' && evento.tipo !== 'rifiutata') return;
      const e = esiti.tutti()[evento.chiave];
      if (!stessoGesto(e, evento)) {
        void rileggiEsiti({ forza: true });
        void rebuildPlan().catch(() => {});
        void raccogliCoda({ dispatch, repo });
        return;
      }
      if (evento.tipo === 'registrata') {
        chiudiEsiti({ righe: evento.righe, registrate: [evento.chiave] }, registro.impara);
        void rebuildPlan().catch(() => {});
        void raccogliCoda({ dispatch, repo });
        return;
      }
      esiti.imposta([{ ...e, esito: ESITI.RIFIUTATA, causa: evento.causa }]);
      void rileggiEsiti({ forza: true });
    });
  }

  /** The elements left by the old queue, for the list at the top of Oggi. */
  async function caricaRimaste() {
    try {
      const lista =
        typeof repo.elencaRimaste === 'function' ? await repo.elencaRimaste() : [];
      dispatch({ type: 'SET_RIMASTE', payload: Array.isArray(lista) ? lista : [] });
      return lista;
    } catch {
      // the last known list stands: stale, never false
      return null;
    }
  }

  /**
   * "Invia adesso", on the person's tap only (choice 4 A, point 2 A). NEVER
   * throws: returns the outcome the list shows.
   */
  async function inviaRimasta(id) {
    let esito;
    try {
      esito = await repo.inviaRimasta(id);
    } catch {
      esito = { esito: 'errore' };
    }
    // SENTINEL_QV_RIMASTA_A_SCHERMO -- written now, or found there from another phone: the
    // card says it at once. There is no outcome on it to hold PRESA back, and the plan read
    // below may never come.
    ascoltaIlGuardiano(schermo.adesso().giorno ?? selectToday(getState()));
    schermo.ridisegna();
    await caricaRimaste();
    await raccogliCoda({ dispatch, repo });
    esiti.risalva();
    if (esito && (esito.esito === 'inviata' || esito.esito === 'rifiutata')) {
      try {
        await rebuildPlan();
      } catch {
        // advisory only
      }
    }
    return esito ?? { esito: 'errore' };
  }

  /**
   * "Elimina", after the confirmation (choice 4 A, point 3 A). A presa
   * leaves its dose classified with a reread: registered, "non registrata"
   * with "Registra con l'ora", or "da verificare" -- never "da prendere".
   */
  async function eliminaRimasta(id) {
    let el = null;
    try {
      el = await repo.eliminaRimasta(id);
    } catch {
      return { ok: false };
    }
    await caricaRimaste();
    await raccogliCoda({ dispatch, repo });
    const riga = el && Array.isArray(el.logs) ? el.logs[0] : null;
    if (el && el.op === 'presa' && riga && riga.stato === 'presa') {
      // SENTINEL_S2A_ELIMINA_PRESA
      // The element may have reached the Mini with its answer lost: it is
      // treated as a request that LEFT at the tap, long before this release
      // stopped the queue, so only the Mini says what the dose is.
      const inviata = Date.parse(el.created_at);
      const rec = {
        chiave: chiaveEsito(riga),
        farmaco_id: riga.farmaco_id,
        data: riga.data,
        dose_numero: riga.dose_numero,
        esito: ESITI.DA_VERIFICARE,
        causa: CAUSE.MINI,
        op: 'presa',
        presa: true,
        ora_tocco: riga.ora_effettiva ?? null,
        inviata_ms: Number.isFinite(inviata) ? inviata : 0,
        bersaglio: { stato: 'presa' },
        ultima_risposta_ms: null,
        tailscale: false,
        stato_mini: null,
        ora_mini: null,
        quando_ms: Date.now(),
        ...valoriDellaDose(riga),
      };
      esiti.imposta([rec]);
      await rileggiEMostra(Object.values(esiti.tutti()).filter((e) => e.chiave === rec.chiave));
    }
    esiti.risalva();
    try {
      await rebuildPlan();
    } catch {
      // advisory only
    }
    return { ok: true };
  }

  /** "Ho letto": an outcome that does not block its card goes away. */
  function hoLetto(chiave) {
    esiti.rimuovi([chiave]);
  }

  // ----------------------------------------------------------
  // The list of the farmaci after a save, or a deletion (cause 4)
  // ----------------------------------------------------------
  // SENTINEL_FO_DOPO_IL_SALVA
  // Decision 3 of 2026-12-31 and point l of the answer to F1. What the Mini wrote
  // shows at once, from its answer, and the list is read again behind it with no
  // error on screen. A save whose outcome is not known leaves a record: the list
  // is read from the Mini until it is known (rileggiSalvataggi), and the record
  // says how it ended until the person has read it. Nothing is ever sent again.
  let incerti = [];
  // Per form: the farmaci that were there at its first "Salva", and its names.
  const schede = new Map();
  // Per form: how many of its requests outlived W and are still on their way.
  const inViaggio = new Map();
  let elencoDaRileggere = false;
  // The saves and deletions so far: a list, or a log, read before one of them
  // never writes over it.
  let salvataggi = 0;
  // Per form: the change of its last "Salva" whose outcome is not known, with the day
  // of the tap, for the sheet to show when the list says it was written.
  const cambiInDubbio = new Map();

  function impostaIncerti(lista) {
    incerti = lista;
    scriviIncerti(incerti);
    dispatch({ type: 'SET_SALVATAGGI_INCERTI', payload: incerti });
  }

  function dimenticaIncerti(superato) {
    const restano = incerti.filter((r) => !superato(r));
    if (restano.length !== incerti.length) impostaIncerti(restano);
  }

  /** "Ho letto", on the line of a save whose end is known. */
  function hoLettoSalvataggio(codice) {
    dimenticaIncerti((r) => r.codice === codice);
  }

  /** The end of a save, or of a deletion, is not known, or the list did not come. */
  function elencoInDubbio() {
    return elencoDaRileggere || incerti.some((r) => r.stato === STATI_INCERTO.ATTESA);
  }

  /**
   * SENTINEL_FO_RILETTURA_IN_FRETTA
   * While a line says "Non so ancora se ..." the person may add the farmaco a
   * second time, so the list does not wait for the throttle of the registrations:
   * it is read at once when the network or the app comes back and when a new form
   * opens, and every RILETTURA_ELENCO_MS in between. The callers are AppContext
   * and FarmaciTab; with nothing in doubt nothing is read.
   */
  function rileggiSalvataggi() {
    if (getState().status === 'ready' && elencoInDubbio()) rileggiElenco();
  }

  // The read of the list on its way, or null.
  let lettura = null;
  // The lists read so far: the plan of one never covers the plan of the next.
  let elenchi = 0;

  /**
   * The list from the Mini, into the state. ONE read at a time: who asks while
   * one is on its way is served by that one, and another starts at its end only
   * if it brought nothing -- no answer, or a save written after it had left.
   * SENTINEL_FO_UNA_LETTURA
   */
  function rileggiElenco() {
    if (lettura !== null) {
      lettura.richiesta = true;
      return;
    }
    const questa = { richiesta: false };
    lettura = questa;
    void leggiElenco().then((letto) => {
      lettura = null;
      if (!letto && questa.richiesta) rileggiElenco();
    });
  }

  /** True when the list was read and shown. NEVER throws, and shows no error. */
  async function leggiElenco() {
    const da = salvataggi;
    try {
      const elenco = typeof repo.leggiElenco === 'function' ? await repo.leggiElenco() : null;
      // SENTINEL_FO_ELENCO_VECCHIO
      if (!elenco || da !== salvataggi) return false;
      elencoDaRileggere = false;
      elenchi += 1;
      const mio = elenchi;
      dispatch({ type: 'SET_FARMACI', payload: elenco.farmaci });
      dispatch({ type: 'SET_ORARI', payload: elenco.orari });
      const sciolti = incerti.map((r) =>
        risolviIncerto(r, elenco, Date.now(), { aperta: inViaggio.has(r.codice) })
      );
      const adessoSalvati = sciolti.filter((r, i) => r !== incerti[i] && r.stato === STATI_INCERTO.SALVATO);
      if (sciolti.some((r, i) => r !== incerti[i])) impostaIncerti(sciolti);
      for (const { codice } of adessoSalvati) cambioScritto(codice);
      // Not awaited: the log has no time limit of its own, and the next read of
      // the list must not wait for it.
      void rebuildPlanFromFresh({
        farmaci: elenco.farmaci,
        orari: elenco.orari,
        vale: () => da === salvataggi && mio === elenchi,
      }).catch(() => {});
      return true;
    } catch {
      // what was saved is on screen already
      return false;
    }
  }

  /**
   * SENTINEL_FO_MOSTRA_SUBITO
   * The plan from what the phone knows, with no request that may not come back, for these
   * farmaci, rows and profile. A registered presa stays registered.
   */
  const pianoSubito = (programma) => pianoDi(selectToday(getState()), programma);

  /**
   * These farmaci and rows, in the list and in Oggi at once. The page timers and the
   * published calendar follow the plan from their one seat, the effect of AppContext.
   */
  function mostraElenco(farmaci, orari) {
    const { profiloAttivo: profilo } = getState();
    dispatch({ type: 'SET_FARMACI', payload: farmaci });
    dispatch({ type: 'SET_ORARI', payload: orari });
    if (profilo) schermo.manda({ type: 'REBUILD_PLAN', payload: pianoSubito({ profilo, farmaci, orari }) });
  }

  // ----------------------------------------------------------
  // A change of hours, or of profile, and the doses of today (cause 7)
  // ----------------------------------------------------------
  // Decisions 1 and 2 of 2026-12-31. The rule is in domain/cambioOrario.js; here,
  // when it runs and what is remembered.

  /**
   * SENTINEL_FO_UN_PIANO_SOLO
   * The one seat that builds a plan: the opening, every reread, a save, a change of
   * profile. The hours a change keeps are read each time, so the plan is the same
   * whoever asks for it.
   */
  function costruisciPiano({ profilo, farmaci, orari, logAssunzioni, today }) {
    const startDate = addDays(today, -PLAN_DAYS_BEFORE);
    return buildMultiDayPlan({
      profilo, farmaci, orari, logAssunzioni, startDate, numDays: PLAN_TOTAL_DAYS, oreTenute: oreTenuteDal(startDate),
    });
  }

  /** Write the memory without the entries of this farmaco that `superata` names. */
  function dimenticaOre(farmacoId, superata) {
    const { [farmacoId]: sue = [], ...altre } = leggiOreTenute();
    const restano = sue.filter((v) => !superata(v.firma));
    if (restano.length < sue.length) scriviOreTenute(restano.length > 0 ? { ...altre, [farmacoId]: restano } : altre);
  }

  /**
   * SENTINEL_FO_ORE_PRIMA_DELL_INVIO
   * What a change keeps, worked out and remembered BEFORE it leaves. An app closed
   * halfway, or an answer that is lost, finds the right hours whether the change was
   * written or not: each schedule has its own, and the ones of before stay until the
   * new one is confirmed (point g of the answer to F1).
   * @param {Array<{prima: object, dopo: object}>} coppie the schedules, one farmaco each
   * @returns {{causa: null, cambi: object[]}|{causa: 'calcolo'|'memoria'}} with a
   *   `causa` the change must not leave
   */
  function preparaCambi(coppie) {
    const stato = getState();
    const { dateStr: oggi, date } = resolveNow(stato);
    const memoria = leggiOreTenute();
    const nuova = { ...memoria };
    const cambi = [];
    const { plan, giorno } = schermo.adesso();
    try {
      for (const { prima, dopo } of coppie) {
        const { id, nome } = dopo.farmaco;
        const sue = memoria[id] ?? [];
        const c = cambiaOrario({
          prima, dopo, registro: registro.righe(), oggi, adessoMs: date.getTime(), tenute: sue, esiti: esiti.tutti(),
          piano: plan ?? [], giornoDelPiano: giorno ?? oggi,
        });
        if (c.uguale) continue;
        cambi.push({ farmacoId: id, nome, giorno: oggi, prima, firma: c.firma, righe: c.righe });
        const voci = sue.filter((v) => v.firma !== c.firma);
        if (Object.keys(c.giorni).length > 0) voci.push({ firma: c.firma, giorni: c.giorni });
        if (voci.length > 0) nuova[id] = voci;
        else delete nuova[id];
      }
    } catch {
      // SENTINEL_FO_CALCOLO_CADUTO -- point m.
      return { causa: 'calcolo' };
    }
    const cambiata = JSON.stringify(nuova) !== JSON.stringify(memoria);
    return cambiata && !scriviOreTenute(nuova) ? { causa: 'memoria' } : { causa: null, cambi };
  }

  /**
   * The sheet after a change (decision 7 of 2026-12-31): what, from today on, does not
   * follow the new hours, by farmaco. With nothing to say there is no sheet.
   */
  function mostraAvvisoOrari(cambi) {
    const oggi = selectToday(getState());
    const nuovi = cambi
      .filter((c) => c.righe.length > 0 && c.giorno === oggi)
      .map(({ farmacoId, nome, giorno, righe }) => ({ farmacoId, nome, giorno, righe }));
    if (nuovi.length === 0) return;
    const altri = (getState().avvisoOrari ?? []).filter((a) => !nuovi.some((n) => n.farmacoId === a.farmacoId));
    dispatch({ type: 'SET_AVVISO_ORARI', payload: [...altri, ...nuovi] });
  }

  /** "Ho capito". */
  function chiudiAvvisoOrari() {
    dispatch({ type: 'SET_AVVISO_ORARI', payload: null });
  }

  /** The list of the Mini has the change of this form, whose answer had been lost. */
  function cambioScritto(codice) {
    const cambio = cambiInDubbio.get(codice);
    if (!cambio) return;
    cambiInDubbio.delete(codice);
    dimenticaOre(cambio.farmacoId, (firma) => firma !== cambio.firma);
    mostraAvvisoOrari([cambio]);
  }

  /** What a failure says of the farmaco. Without a Mini, the phone wrote nothing. */
  function fattiDelFallimento(err) {
    if (err?.code !== 'SALVATAGGIO') {
      return { esito: ESITI_SALVA.NON_SALVATO, causa: 'telefono', motivo: err?.message ?? null };
    }
    const { esito, causa = null, motivo = null, farmacoId } = err;
    return farmacoId === undefined ? { esito, causa, motivo } : { esito, causa, motivo, farmacoId };
  }

  /** After a save, or a deletion, that is not confirmed. `codice` names it. */
  function seguiIlFallimento(err, fatti, codice) {
    // A token the Mini does not know any more: the next read ends the session, as
    // it does for a registration.
    if (fatti.causa === 'accesso') void rebuildPlan();
    // SENTINEL_FO_ELENCO_DOPO_UN_NO -- a certain no leaves the list as it was, but
    // for a farmaco the Mini does not have any more: another phone deleted it.
    if (fatti.esito === ESITI_SALVA.NON_SALVATO && fatti.causa !== 'assente') return;
    elencoDaRileggere = true;
    if (err.seguito) {
      inViaggio.set(codice, (inViaggio.get(codice) ?? 0) + 1);
      void err.seguito.then(() => {
        const restano = inViaggio.get(codice) - 1;
        if (restano > 0) inViaggio.set(codice, restano);
        else inViaggio.delete(codice);
        rileggiElenco();
      });
    }
    rileggiElenco();
  }

  // ----------------------------------------------------------
  // init / rebuildPlan
  // ----------------------------------------------------------

  /**
   * The log for the plan of a day, read ONE DAY EARLIER for the prese of the
   * doses that left the plan at midnight. SENTINEL_RA_UN_GIORNO_PRIMA -- answer
   * to the stop of 2026-12-30: the plan takes the rows of its own days only; the
   * others serve the rules 2 and 3 of domain/postoDellaDose.js. With the Mini
   * unreachable the same days come from the copy on the phone.
   *
   * SENTINEL_QV_IL_NUMERO_PRIMA -- its number is taken before asking: what happens while
   * it travels is newer than what it brings.
   * @returns {Promise<string>} the day to draw: the one asked for. But when midnight has
   *   come in the meantime the one on screen, or a slow read would bring yesterday back;
   *   the minute asks for the new day
   */
  async function leggiRegistro(giorno) {
    const startDate = addDays(giorno, -PLAN_DAYS_BEFORE);
    const endDate = addDays(giorno, PLAN_DAYS_AFTER);
    const chiesta = registro.chiedi();
    const righe = await repo.getLogByRange(addDays(startDate, -1), endDate);
    // Said, and the plan stays: a log that does not read is not a day with nothing taken.
    if (!Array.isArray(righe)) throw new Error('Errore nel ricalcolo del piano');
    const copia = typeof repo.dallaCopia === 'function' && repo.dallaCopia(righe);
    registro.accogli(chiesta, righe, { copia });
    if (copia) ascoltaIlGuardiano(giorno);
    return selectToday(getState()) === giorno ? giorno : schermo.adesso().giorno ?? giorno;
  }

  /**
   * SENTINEL_QV_GUARDIANO_PIU_NUOVO
   * The guardian hears from the Mini more than it tells (SyncRepository.noto). A read that
   * falls on the copy brings it here with the rows, as the copy has it: without, a dose of
   * which the Mini had given an open row kept PRESA, and the copy knew it was taken.
   */
  function ascoltaIlGuardiano(giorno) {
    if (typeof repo.noto !== 'function') return;
    registro.unisci(repo.noto(addDays(giorno, -PLAN_DAYS_BEFORE - 1), addDays(giorno, PLAN_DAYS_AFTER)));
  }

  async function init() {
    dispatch({ type: 'INIT_START' });
    try {
      // SENTINEL_QOBLO_RACCOLTA_INIT
      // Q-LUCERNA-3=A plus Q-OBLO-2=A. The collection is ANTICIPATED here
      // because `ready` arrives before any pass: INIT_SUCCESS below fires
      // long before the `drainOutbox()` that closes this try, so without
      // this line the slice would stay `null` for the whole boot and the
      // indicator would be mute while elements sit in the queue.
      // INSIDE the try and not above it (Q-OBLO-2=A): the collector never
      // throws today, but resting on a property of the CALLEE means the
      // guard vanishes in silence the day someone touches coda.js. Here
      // any surprise becomes INIT_FAILED, a path already normed, instead
      // of leaving init() without SUCCESS and without FAILED -- the app
      // frozen on `idle`, where the person cannot register at all: M2.
      await raccogliCoda({ dispatch, repo });
      // SENTINEL_S2A_INIT_ESITI
      // S2a: the outcomes of the previous session, and the elements left by
      // the old queue, before the plan: a card never opens as "da prendere"
      // over an outcome that blocks it.
      esiti.carica();
      // SENTINEL_FO_INIT_INCERTI -- the saves whose outcome was not known when the
      // app closed: their lines are there again, and rileggiEsiti below rereads.
      const incertiRimasti = leggiIncerti();
      if (incertiRimasti.length > 0) impostaIncerti(incertiRimasti);
      await caricaRimaste();
      ascoltaEsitiTardivi();

      const [profili, farmaci, orari, allSettings] = await Promise.all([
        repo.getProfili(),
        repo.getFarmaci({ soloAttivi: GET_FARMACI_SOLO_ATTIVI }),
        repo.getAllOrari(),
        repo.getAllSettings(),
      ]);

      const impostazioni = normaliseSettingsDict(allSettings);

      const profiloAttivo = profili.find((p) => p.attivo);
      if (!profiloAttivo) {
        throw new Error('NO_ACTIVE_PROFILE');
      }

      const today = selectToday(getState());
      await leggiRegistro(today);
      // SENTINEL_S2B_COPIA_ALL_APERTURA
      // S2b, decision 1 and 19: the reads above may have fallen on the copy.
      // The latch and the age of the copy reach the state here, after them:
      // the collection at the top of init ran before any request.
      raccogliStatoCopia({ dispatch, repo });

      schermo.manda({
        type: 'INIT_SUCCESS',
        payload: {
          impostazioni,
          profili,
          profiloAttivo,
          farmaci,
          orari,
          ...pianoDi(today, { profilo: profiloAttivo, farmaci, orari }),
        },
      });

      // §6.126 — Trigger 1 (init): reschedule notifications after a
      // successful boot. No-op if notifiche_attive !== 1.
      maybeReschedule(getState());

      // SENTINEL_S2A_INIT_RILETTURA
      // S2a: the opening rereads the outcomes left open (a request of the
      // previous session counts as one that LEFT, rule 4.1 B). Nothing is
      // sent: the old queue does not drain any more.
      await rileggiEsiti({ forza: true });

      // Client of the reminder channel, step 2: the renewal at the opening.
      // Not awaited: it never rejects, and whoever awaits init() (the reset
      // of SezioneDati) must not wait on the registration or the worker. The
      // toggle is the value just loaded, because getState() may not show
      // INIT_SUCCESS yet: stateRef follows a dispatch one render later.
      void rinnovaCanale({ voluto: impostazioni.notifiche_attive === 1 });
      // Step 4: the state of the channel, read after the renewal (the queue
      // of the service keeps the order).
      void leggiStatoCanale({ voluto: impostazioni.notifiche_attive === 1 });
    } catch (err) {
      // SENTINEL_N5QC_CP4BIS_INIT_PROPAGATE_CODE -- drift-N53: propaga err.code
      // (es. UNAUTHORIZED) cosi App puo auto-clear un token stale al reload.
      // Rami NO_ACTIVE_PROFILE + INIT_FAILED preservati (allineamento agli altri thunk).
      let code;
      let message;
      if (err?.message === 'NO_ACTIVE_PROFILE') {
        code = 'NO_ACTIVE_PROFILE';
        message = 'Nessun profilo attivo. Attivane uno per continuare.';
      } else if (err?.code) {
        code = err.code;
        message = err?.message ?? 'Errore di inizializzazione';
      } else {
        code = 'INIT_FAILED';
        message = err?.message ?? 'Errore di inizializzazione';
      }
      dispatch({
        type: 'INIT_ERROR',
        payload: { code, message },
      });
    }
  }

  async function rebuildPlan() {
    const state = getState();
    if (!state.profiloAttivo) return;
    try {
      const giorno = await leggiRegistro(selectToday(state));
      raccogliStatoCopia({ dispatch, repo });
      // SENTINEL_FO_STATO_DI_ADESSO -- the farmaci as they are now, and not as they
      // were when the log was asked for: one saved in the meantime stays in Oggi.
      const adesso = getState();
      schermo.disegna(giorno, adesso);
    } catch (err) {
      dispatch({
        type: 'SET_ERROR',
        payload: {
          kind: 'repo',
          severity: err?.severity ?? 'error',
          code: err?.code,
          message: err?.message ?? 'Errore nel ricalcolo del piano',
        },
      });
    }
  }

  // ----------------------------------------------------------
  // apply* thunks — optimistic via commitApplyResult
  // ----------------------------------------------------------

  // SENTINEL_S2A_GESTO
  // S2a: every gesture goes through here. Its card shows the outcome, and
  // after a registration that did not go through the plan is rebuilt from
  // the Mini: a dose registered before the failure shows the Mini again.
  async function applica(args, chiaveGesto) {
    const result = await commitApplyResult({
      dispatch, getState, repo, esiti, chiaveGesto, registro, schermo,
      ...args,
    });
    if (result && result.ricostruisci) {
      try {
        await rebuildPlan();
      } catch {
        // advisory only
      }
    }
    return result;
  }

  // SENTINEL_S2B_CONTESTO_GESTO
  // S2b: the instant of the gesture -- the same "now" as the cards
  // (resolveNow) -- and the doses that a gesture on another dose must not
  // change: only their own gesture does. They are the doses to register, past
  // T + n (decision 16) or because of another presa (decision 3 of
  // 2026-12-30), and the ones with their card blocked by an outcome. The
  // target itself is left out: a PRESA tapped while its T + n expires is
  // registered.
  function contestoGesto(escludi) {
    const stato = getState();
    const { plan } = schermo.adesso();
    const adessoMs = resolveNow(stato).date.getTime();
    const nMin = N_DA_REGISTRARE_MIN;
    const protette = chiaviDaRegistrare(plan, adessoMs, { escludi, nMin });
    // SENTINEL_RA_PROTETTE_PER_UNA_PRESA -- the presa declared on the target
    // does not count: this gesture takes its place, and the next dose moves as
    // if the first attempt had gone through.
    const prese = preseDichiarate(plan, esiti.tutti(), stato.preseUscite).filter((p) => p.key !== escludi);
    for (const e of plan ?? []) {
      if (e.key !== escludi && daRegistrarePerUnaPresa(e, { prese, adessoMs, nMin })) protette.add(e.key);
    }
    // SENTINEL_S2B_PROTETTE_INCERTE -- answer to the first closing of
    // 2026-12-26, and rule 5 of 2026-12-30: a dose whose request is uncertain,
    // or whose declared presa is not registered, gets no new request from
    // another gesture -- no recalculation -- and its own registration decides.
    for (const [chiave, e] of Object.entries(esiti.tutti())) {
      if (chiave !== escludi && bloccaCard(e)) {
        protette.add(chiave);
      }
    }
    return { adessoMs, nMin, protette };
  }

  async function presa(entryKey, override = undefined) {
    const { dateStr, hhmm } = resolveNow(getState());
    const input = {
      entryKey,
      dataEffettiva: override?.dataEffettiva ?? dateStr,
      oraEffettiva: override?.oraEffettiva ?? hhmm,
      ...contestoGesto(entryKey),
    };
    const result = await applica({
      domainCall: (plan) => applyAssunzione(plan, input),
      op: 'presa',
    }, entryKey);
    maybeReschedule(getState()); // §6.126 trigger 2.1
    return result;
  }

  async function salta(entryKey, override = undefined) {
    // override reserved for API symmetry; applySalto does not consume it today.
    void override;
    const { protette } = contestoGesto(entryKey);
    const result = await applica({
      domainCall: (plan) => applySalto(plan, entryKey, { protette }),
      op: 'salta',
    }, entryKey);
    maybeReschedule(getState()); // §6.126 trigger 2.2
    return result;
  }

  async function sospendi(entryKey) {
    const result = await applica({
      domainCall: (plan) => applySospensione(plan, entryKey),
      op: 'sospendi',
    }, entryKey);
    maybeReschedule(getState()); // §6.126 trigger 2.3
    return result;
  }

  async function recupero(entryKey, minuti) {
    const result = await applica({
      domainCall: (plan) => applyRecupero(plan, entryKey, minuti),
      op: 'recupero',
    }, entryKey);
    maybeReschedule(getState()); // §6.126 trigger 2.4
    return result;
  }

  async function ripristina(entryKey, to) {
    const { protette } = contestoGesto(entryKey);
    const result = await applica({
      domainCall: (plan) => applyRipristino(plan, entryKey, to, { protette }),
      op: 'ripristina',
    }, entryKey);
    maybeReschedule(getState()); // §6.126 trigger 2.5
    return result;
  }

  // SENTINEL_S2B_CORREGGI_A_PRESA
  // Decision 22, choice 2 A of 2026-12-26 and the answer to F1: a saltata
  // becomes a presa through the only road the Mini accepts. In order:
  //   1. the outcome of the presa is written FIRST, in flight, with the day and
  //      the hour the person chose: an app closed halfway finds it at the
  //      opening, "da verificare", never lost (M2);
  //   2. the dose is reread from the Mini: /undo removes a presa too, so the
  //      road goes on only when the Mini holds the dose saltata or open. A
  //      Mini that holds it presa or sospesa shows itself; a Mini that does
  //      not answer leaves the presa "non registrata", since it never left;
  //   3. /undo of the saltata, as a step without an outcome of its own: if it
  //      fails, the presa does not leave, and its card says so -- also when
  //      the dose is still saltata;
  //   4. /presa, as every presa of S2a.
  // "Registra con l'ora" redoes it through the same road (OggiView), and so
  // does the presa of a dose out of the plan (registraFuoriPiano): then the
  // two steps run on a plan of one entry built from its outcome, and the plan
  // of Oggi is not touched.
  async function correggiAPresa(entryKey, scelta) {
    return stradaDellaPresa(entryKey, scelta, null);
  }

  async function stradaDellaPresa(entryKey, { dataEffettiva, oraEffettiva }, voceFuori) {
    const entry = voceFuori ?? selectEntryByKey(getState(), entryKey);
    if (!entry) return { ok: false };
    const dose = {
      farmaco_id: entry.farmaco.id,
      data: entry.dateStr,
      dose_numero: entry.orario.dose_numero,
    };
    const base = {
      chiave: entryKey,
      ...dose,
      causa: null,
      op: 'presa',
      presa: true,
      ora_tocco: `${dataEffettiva}T${oraEffettiva}:00`,
      bersaglio: { stato: 'presa' },
      ultima_risposta_ms: null,
      tailscale: false,
      stato_mini: null,
      ora_mini: null,
      ...valoriDellaDose(entry),
    };
    esiti.segnaInVolo(entryKey);
    esiti.imposta([{ ...base, esito: ESITI.IN_CORSO, inviata_ms: Date.now(), quando_ms: Date.now() }]);

    async function nonPartita(causa, extra = {}) {
      esiti.fineVolo(entryKey);
      esiti.imposta([{
        ...base, esito: ESITI.NON_REGISTRATA, causa, inviata_ms: null, quando_ms: Date.now(), ...extra,
      }]);
      await raccogliCoda({ dispatch, repo });
      try {
        await rebuildPlan();
      } catch {
        // advisory only
      }
      return { ok: false };
    }

    // SENTINEL_S2B_PRESA_DA_VERIFICARE -- the presa behind an uncertain
    // /undo: "da verificare", with the send of the /undo as its own, so that
    // rule 4.1 B counts W + margin from there, also after a restart. The
    // record carries no targa: the late end of the /undo does not touch it.
    async function daVerificare(fallito, partenzaUndo) {
      esiti.fineVolo(entryKey);
      const incerto = fallito && fallito.esito === ESITI.DA_VERIFICARE ? fallito : null;
      esiti.imposta([{
        ...base,
        esito: ESITI.DA_VERIFICARE,
        causa: incerto ? incerto.causa : CAUSE.APERTA,
        inviata_ms: incerto && Number.isFinite(incerto.inviata_ms) ? incerto.inviata_ms : partenzaUndo,
        ultima_risposta_ms: incerto ? (incerto.ultima_risposta_ms ?? null) : null,
        tailscale: incerto ? incerto.tailscale === true : false,
        quando_ms: Date.now(),
      }]);
      await raccogliCoda({ dispatch, repo });
      try {
        await rebuildPlan();
      } catch {
        // advisory only
      }
      return { ok: false };
    }

    let saltataSulMini = entry.stato === 'saltata';
    if (typeof repo.leggiDoseDalMini === 'function') {
      const lettura = await repo.leggiDoseDalMini(dose);
      if (!lettura || !lettura.risposto) return nonPartita(CAUSE.NON_PARTITA);
      const riga = lettura.riga;
      // SENTINEL_QV_DOSE_LETTA -- the plan shows the dose as the Mini has just given it,
      // before anything else: taken on another phone (warning 6, a sixth seat), or saltata
      // there, for the undo below to start from. It used to be read with the whole plan,
      // that may never come.
      if (riga) {
        registro.impara([{ ...riga, ...dose }]);
        schermo.ridisegna();
      }
      if (riga && (riga.stato === 'presa' || riga.stato === 'sospesa')) {
        return nonPartita(CAUSE.CHIUSA, { stato_mini: riga.stato, ora_mini: riga.ora_effettiva ?? null });
      }
      saltataSulMini = Boolean(riga) && riga.stato === 'saltata';
    }

    if (!voceFuori && saltataSulMini) {
      const adesso = schermo.adesso().plan.find((e) => e.key === entryKey);
      if (adesso?.stato !== 'saltata') return nonPartita(CAUSE.ALTRO);
    }

    if (saltataSulMini) {
      const { protette } = contestoGesto(entryKey);
      const partenzaUndo = Date.now();
      const passo = await applica({
        domainCall: (plan) => applyRipristino(plan, entryKey, 'attiva', { protette }),
        op: 'ripristina',
        rendiFallimento: true,
        ...(voceFuori ? { fuoriPiano: true, pianoDelGesto: [{ ...voceFuori, stato: 'saltata' }] } : {}),
      }, null);
      if (!passo || !passo.ok) {
        const fallito = Array.isArray(passo?.esitiFalliti) ? passo.esitiFalliti[0] : null;
        // The /undo never left: the phone was offline, or the gesture stopped
        // before it. The presa is "non registrata" for certain.
        if (fallito && fallito.esito === ESITI.NON_REGISTRATA) {
          return nonPartita(fallito.causa === CAUSE.OFFLINE ? CAUSE.OFFLINE : CAUSE.NON_PARTITA);
        }
        // Refused at once: the Mini answered NO, nothing is left open.
        if (fallito && fallito.esito === ESITI.RIFIUTATA) {
          return nonPartita(fallito.causa !== CAUSE.CHIUSA ? fallito.causa : CAUSE.ALTRO);
        }
        // SENTINEL_S2B_UNDO_INCERTO
        // The /undo LEFT and its end is not known -- open past W, a 5xx, no
        // answer -- or the reread found it done while its request may still
        // be open. /undo removes a presa too: until rule 4.1 B decides, from
        // the send of the /undo, the presa is "da verificare", with no choice
        // (answer to the first closing of 2026-12-26).
        if (passo && passo.code === 'REGISTRAZIONE') return daVerificare(fallito, partenzaUndo);
        return nonPartita(CAUSE.ALTRO);
      }
    }

    esiti.fineVolo(entryKey);
    if (!voceFuori) return presa(entryKey, { dataEffettiva, oraEffettiva });
    const aperta = { ...voceFuori, stato: voceFuori.ora_ricalcolata ? 'ricalcolata' : 'prevista' };
    const result = await applica({
      domainCall: (plan) => applyAssunzione(plan, { entryKey, dataEffettiva, oraEffettiva }),
      op: 'presa',
      fuoriPiano: true,
      pianoDelGesto: [aperta],
    }, entryKey);
    maybeReschedule(getState());
    return result;
  }

  // SENTINEL_S2B_REGISTRA_FUORI_PIANO
  // Decisions 14 and 17: an outcome of a dose that left the plan -- a day
  // before yesterday, a farmaco gone -- is registered on a plan of ONE entry
  // built from the outcome, with the values of the dose it carries since its
  // birth: no recalculation, and the plan of Oggi is not touched.
  // A presa goes through the road of "Correggi a presa".
  function voceDallEsito(e) {
    const stato = getState();
    const farmaco = (stato.farmaci || []).find((f) => f.id === e.farmaco_id) ?? {
      id: e.farmaco_id, nome: 'Farmaco', tipo_frequenza: 'fisso', intervallo_ore: null,
    };
    const orario =
      (stato.orari || []).find((o) => o.farmaco_id === e.farmaco_id && o.dose_numero === e.dose_numero) ??
      { farmaco_id: e.farmaco_id, dose_numero: e.dose_numero };
    return {
      key: e.chiave,
      dateStr: e.data,
      farmaco,
      orario,
      ora_prevista: e.ora_prevista ?? null,
      ora_ricalcolata: e.ora_ricalcolata ?? null,
      ora_ricalcolata_originale: e.ora_ricalcolata ?? null,
      ora_effettiva: null,
      delta_minuti: null,
      gap_minuti: e.gap_minuti ?? 0,
      gap_originale: e.gap_minuti ?? 0,
      recupero_minuti: e.recupero_minuti ?? 0,
      stato: e.ora_ricalcolata ? 'ricalcolata' : 'prevista',
      dose_prec_saltata: false,
    };
  }

  async function registraFuoriPiano(chiave, gesto, scelta = {}) {
    const e = esiti.tutti()[chiave];
    if (!e) return { ok: false };
    const voce = voceDallEsito(e);
    if (gesto === 'presa') return stradaDellaPresa(chiave, scelta, voce);
    let domainCall;
    if (gesto === 'salta') domainCall = (plan) => applySalto(plan, chiave);
    else if (gesto === 'sospendi') domainCall = (plan) => applySospensione(plan, chiave);
    else return { ok: false };
    const result = await applica({
      domainCall,
      op: gesto,
      fuoriPiano: true,
      pianoDelGesto: [voce],
    }, chiave);
    maybeReschedule(getState());
    return result;
  }

  /**
   * Undo the presa of the dose `entryKey` (Sessione 7d-2 CP4, Changelog Fase 2
   * §6.41 + §6.62): the only way a presa is undone since decision 8 of
   * 2026-12-30, always from the sheet of its own card. "The last presa", which
   * picked the dose by itself and could pick the wrong one, is gone.
   *
   * Guard DOWNSTREAM_USER_EDITS (§6.61): the pure domain function throws
   * DomainError when N+1 is 'presa' or 'sospesa'. commitApplyResult maps
   * DomainError to SET_ERROR with kind:'domain' preserving the code; UI
   * consumers read state.error.code to surface the banner.
   */
  async function annullaAssunzione(entryKey) {
    const { adessoMs, nMin } = contestoGesto(entryKey);
    const result = await applica({
      domainCall: (plan) => applyAnnullaAssunzione(plan, entryKey, { adessoMs, nMin }),
      op: 'annullaAssunzione',
    }, entryKey);
    maybeReschedule(getState()); // §6.126 trigger 2.7
    return result;
  }

  // ----------------------------------------------------------
  // The profile in use — pessimistic (persist first, dispatch after)
  // ----------------------------------------------------------

  /**
   * SENTINEL_FO_ORE_DEL_PROFILO
   * The hours of the profile in use change: another profile, or this one edited. The
   * same rule as a change of the hours of a farmaco, one farmaco at a time (decision
   * 1 of 2026-12-31): no dose registered or past moves, a recalculated one stays, and
   * no row of the log is touched. The profile lives on the phone, so the plan follows
   * at once, with no request. A failure is said by the form that asked, with the text
   * returned here.
   * @param {{profilo: object, scrivi: () => Promise<void>, azione: 'Attiva'|'Salva'}} a
   *   the profile as it will be, how the phone writes it, and the button of the form
   * @returns {Promise<{ok: true}|{ok: false, testo: string}>}
   */
  async function cambiaOreDelProfilo({ profilo, scrivi, azione }) {
    const { farmaci, orari, profiloAttivo: prima } = getState();
    const programma = (farmaco, p) => ({ farmaco, orari: orari.filter((o) => o.farmaco_id === farmaco.id), profilo: p });
    const { causa, cambi } = preparaCambi(
      farmaci.map((f) => ({ prima: programma(f, prima), dopo: programma(f, profilo) }))
    );
    if (causa !== null) return { ok: false, testo: testoProfiloNonRiuscito({ azione, causa }) };
    try {
      await scrivi();
    } catch {
      return { ok: false, testo: testoProfiloNonRiuscito({ azione, causa: 'telefono' }) };
    }
    const adesso = getState();
    schermo.manda({
      type: 'APPLY_CAMBIO_PROFILO',
      payload: {
        profiloAttivo: profilo,
        profili: adesso.profili.map((p) => (p.id === profilo.id ? { ...p, ...profilo } : { ...p, attivo: 0 })),
        ...pianoSubito({ profilo, farmaci: adesso.farmaci, orari: adesso.orari }),
      },
    });
    for (const c of cambi) {
      const superata = firmaOrari(c.prima);
      dimenticaOre(c.farmacoId, (firma) => firma === superata);
    }
    mostraAvvisoOrari(cambi);
    return { ok: true };
  }

  async function cambiaProfilo(profilo) {
    return cambiaOreDelProfilo({
      profilo: { ...profilo, attivo: 1 },
      scrivi: () => repo.setProfiloAttivoConCleanup(profilo.id, []),
      azione: 'Attiva',
    });
  }

  // ----------------------------------------------------------
  // UI / settings
  // ----------------------------------------------------------

  function dismissPrompt() {
    dispatch({ type: 'DISMISS_PROMPT' });
  }

  /**
   * Optimistic generic setting update.
   *
   * Dispatch flow (post §6.77 cleanup): SET_IMPOSTAZIONE only — no
   * mirrored dispatch. `nome_utente` is treated exactly like any other
   * setting; consumers read via `selectImpostazione(state, 'nome_utente')`.
   *
   * On repo failure the optimistic SET_IMPOSTAZIONE is rolled back to
   * the previous value.
   */
  async function setSetting(chiave, valore) {
    const stateBefore = getState();
    const prevValore = stateBefore.impostazioni?.[chiave];

    // Optimistic dispatch — unique channel post §6.77.
    dispatch({ type: 'SET_IMPOSTAZIONE', payload: { chiave, valore } });

    try {
      await repo.setSetting(chiave, valore);

      // §6.126 — Wave B notifications toggle dispatch.
      // chiave === 'notifiche_attive' is the dedicated path (AMB-9.G'):
      //   - valore === 1 → schedule all dose notifications now (trigger 6)
      //   - valore === 0 → cancel all pending timers (trigger 7)
      // Other settings (tema, nome_utente, ...) MUST NOT trigger reschedule
      // — that scope was explicitly excluded from AMB-9.G'.
      //
      // §6.132 (CP4 hotfix Sessione 9-B parte 2/2): bypass
      // maybeReschedule's gate. The optimistic dispatch above queued
      // notifiche_attive=valore, but stateRef will not reflect that
      // until React commits + the stateRef-tracking useEffect runs
      // (one tick later). maybeReschedule reads stateRef.current and
      // would see the pre-toggle value, failing its gate. We know the
      // new value here from `valore`, so call reschedule directly.
      // plan + farmaci are unchanged by the SET_IMPOSTAZIONE dispatch,
      // so reading them via stateRef is safe even when stale.
      // status==='ready' guard kept inline as defensive measure
      // (the UI already gates setSetting on ready state).
      if (chiave === 'notifiche_attive') {
        if (valore === 1) {
          const stateNow = getState();
          if (stateNow.status === 'ready') {
            rescheduleAllNotifications(stateNow, services.notifications);
          }
        } else {
          services.notifications.cancelAll();
        }
      }
      return { ok: true };
    } catch (err) {
      // Rollback optimistic write. When the key didn't exist before we
      // still dispatch with `valore: prevValore (undefined)`; the reducer
      // spread-merge puts that key at `undefined`, which is fine — the
      // missing-key semantic is already handled by `selectImpostazione`
      // returning null for undefined.
      dispatch({
        type: 'SET_IMPOSTAZIONE',
        payload: { chiave, valore: prevValore },
      });
      dispatch({
        type: 'SET_ERROR',
        payload: {
          kind: 'repo',
          severity: err?.severity ?? 'error',
          code: err?.code,
          message: err?.message ?? 'Errore nel salvataggio impostazione',
        },
      });
      return { ok: false };
    }
  }

  function setSimulatedNow(hhmm) {
    dispatch({ type: 'SET_SIMULATED_NOW', payload: hhmm });
  }

  // ----------------------------------------------------------
  // Toast (CP5 v3.0.0 Step 1, §6.176-177)
  // ----------------------------------------------------------
  //
  // Synchronous dispatchers — no I/O. `key` is Date.now() so the
  // <Toast /> consumer can `useEffect([state.toast?.key])` to re-arm
  // the auto-dismiss timer when the same message is fired twice in
  // succession (key changes even when message is identical).
  //
  // §6.177: the trigger for Mit-C (post-aggiunta farmaco) lives in
  // FarmaciTab.commitSave caller-side, NOT in addFarmaco thunk. This
  // avoids contaminating the thunk with profiloAttivo dependency for
  // computeOraPrevista, and ensures the seed flow (runSeedIfNeeded
  // bypasses addFarmaco via direct bulkPut) does not trigger spurious
  // toasts on the 3 demo farmaci.

  function showToast(message) {
    dispatch({
      type: 'SHOW_TOAST',
      payload: { key: Date.now(), message },
    });
  }

  function dismissToast() {
    dispatch({ type: 'DISMISS_TOAST' });
  }

  function clearError() {
    dispatch({ type: 'CLEAR_ERROR' });
  }

  // ----------------------------------------------------------
  // Action bag
  // ----------------------------------------------------------


  // ----------------------------------------------------------
  // Profili CRUD thunks (AMB-8b.D / §11)
  // ----------------------------------------------------------
  //
  // Pessimistic pattern: await repo.* before dispatching the state
  // mutation. Ensures state.profili never reflects a write that did
  // not land in IndexedDB. Divergence from setSetting (optimistic) is
  // intentional — profili CRUD is low-frequency and correctness beats
  // perceived latency here.
  //
  // AMB-8b.E guard in updateProfilo: the `attivo` field is stripped
  // from the patch before repo.update. Activation flows exclusively
  // through cambiaProfilo / APPLY_CAMBIO_PROFILO (see attivaProfilo
  // wrapper in CP5). This closes the vulnerability where a buggy form
  // could toggle `attivo` via the generic update channel bypassing
  // the cleanup logic in setProfiloAttivoConCleanup (§6.20).

  async function addProfilo(data) {
    try {
      const toInsert = { ...data, attivo: 0 };
      const id = await repo.addProfilo(toInsert);
      const state = getState();
      const profiliAggiornati = [...state.profili, { ...toInsert, id }];
      dispatch({ type: 'SET_PROFILI', payload: profiliAggiornati });
      maybeReschedule(getState()); // §6.126 trigger 5.1 (addProfilo)
      return { ok: true, id };
    } catch (err) {
      dispatch({
        type: 'SET_ERROR',
        payload: {
          kind: 'repo',
          severity: err?.severity ?? 'error',
          code: err?.code,
          message: err?.message ?? 'Errore nel salvataggio profilo',
        },
      });
      return { ok: false };
    }
  }

  async function updateProfilo(id, patch) {
    // AMB-8b.E: strip `attivo` from patch. Destructuring with rest
    // handles both "attivo present" and "attivo absent" cleanly.
    const { attivo: _drop, ...safePatch } = patch;
    // The hours of the profile in use are the hours of the doses of today.
    const { profiloAttivo } = getState();
    if (profiloAttivo && id === profiloAttivo.id) {
      return cambiaOreDelProfilo({
        profilo: { ...profiloAttivo, ...safePatch },
        scrivi: () => repo.updateProfilo(id, safePatch),
        azione: 'Salva',
      });
    }
    try {
      await repo.updateProfilo(id, safePatch);
      const profiliAggiornati = getState().profili.map((p) =>
        p.id === id ? { ...p, ...safePatch } : p
      );
      dispatch({ type: 'SET_PROFILI', payload: profiliAggiornati });
      return { ok: true };
    } catch (err) {
      dispatch({
        type: 'SET_ERROR',
        payload: {
          kind: 'repo',
          severity: err?.severity ?? 'error',
          code: err?.code,
          message: err?.message ?? 'Errore nell\'aggiornamento profilo',
        },
      });
      return { ok: false };
    }
  }

  async function deleteProfilo(id) {
    // AMB-8b.F: repo.deleteProfilo already raises the §6.5 guard Error
    // when the target is the active profilo. The thunk just catches and
    // routes to SET_ERROR — no duplicate guard here.
    try {
      await repo.deleteProfilo(id);
      const state = getState();
      const profiliAggiornati = state.profili.filter((p) => p.id !== id);
      dispatch({ type: 'SET_PROFILI', payload: profiliAggiornati });
      maybeReschedule(getState()); // §6.126 trigger 5.3 (deleteProfilo)
      return { ok: true };
    } catch (err) {
      dispatch({
        type: 'SET_ERROR',
        payload: {
          kind: 'repo',
          severity: err?.severity ?? 'error',
          code: err?.code,
          message: err?.message ?? 'Errore nell\'eliminazione profilo',
        },
      });
      return { ok: false };
    }
  }

  // ----------------------------------------------------------
  // Farmaci CRUD thunks (Sessione 8c-2 CP5 / §11 v2.5.28)
  // ----------------------------------------------------------
  //
  // SENTINEL_FO_THUNK_FARMACI -- cause 4, decision 3 of 2026-12-31. Pessimistic:
  // one request (repo.salvaFarmaco), and nothing on screen before it is
  // confirmed. After it the list and the plan follow the answer at once
  // (mostraElenco above), and the list is read again behind them. A failure is
  // said by the form that asked, with the text returned here: no strip of a few
  // seconds covers it.
  //
  // §6.95 still holds: `getState()` follows a dispatch one render later, so the
  // farmaci and the rows just written are handed to the plan, never read back.
  //
  // Soft-delete invariant (§6.67): deleteFarmaco sets attivo=0, and its rows and
  // its log stay. The list on screen holds the active ones only.

  // The plan of a list just read. `vale`: false when a save, or a newer list, has
  // made it old by the time the log is read. The profile is the one of then: it may
  // have changed in the meantime.
  async function rebuildPlanFromFresh({ farmaci, orari, vale }) {
    const giorno = await leggiRegistro(selectToday(getState()));
    const { profiloAttivo } = getState();
    if (!vale()) return;
    raccogliStatoCopia({ dispatch, repo });
    schermo.disegna(giorno, { profiloAttivo, farmaci, orari });
  }

  /**
   * @param {number|null} id null for a new farmaco
   * @param {object} farmacoData what the form holds
   * @param {object[]} [orari] absent: the rows the farmaco has now
   * @param {{id: string, n: number}} [invio] the sign of the form: the same code
   *   at every "Salva" of it, and the number of this one
   * @returns {Promise<{ok: true, id: number}
   *   | {ok: false, esito: string, causa: string|null, motivo: string|null, farmacoId?: number, testo: string}>}
   */
  async function salvaFarmaco(id, farmacoData, orari, invio) {
    const stato = getState();
    const farmaci = stato.farmaci ?? [];
    const segno = invio ?? { id: defaultNewId(), n: 1 };
    const { profiloAttivo: profilo } = stato;
    const diPrima = farmaci.find((f) => f.id === id);
    const righeDiPrima = (stato.orari ?? []).filter((o) => o.farmaco_id === id);
    // What the form does not show stays as it is.
    const farmaco = { ...diPrima, ...farmacoData, attivo: 1 };
    const righe = Array.isArray(orari) ? orari : righeDiPrima;
    const scheda = schede.get(segno.id) ?? { noti: farmaci.map((f) => f.id), nomi: [] };
    scheda.nomi = [...scheda.nomi.filter((n) => n !== farmaco.nome), farmaco.nome];
    schede.set(segno.id, scheda);

    // SENTINEL_FO_CAMBIO_DEL_FARMACO -- a farmaco of the list: what the change keeps of
    // today, before it leaves. A new one has nothing to keep.
    const tieni = (dopo) => preparaCambi([{ prima: { farmaco: diPrima, orari: righeDiPrima, profilo }, dopo }]);
    let cambio;
    if (diPrima && profilo) {
      const { causa, cambi } = tieni({ farmaco, orari: righe, profilo });
      if (causa !== null) {
        const detto = { esito: forseGiaScritto(segno.id) ? ESITI_SALVA.NON_SI_SA : ESITI_SALVA.NON_SALVATO, causa, motivo: null };
        return { ok: false, ...detto, testo: testoSalvaNonRiuscito(detto) };
      }
      [cambio] = cambi;
    }

    const inviataMs = Date.now();
    salvataggi += 1;
    let scritto;
    try {
      scritto = await repo.salvaFarmaco({ id, farmaco, orari: righe, invio: segno });
    } catch (err) {
      const fatti = fattiDelFallimento(err);
      // SENTINEL_FO_SEGNA_INCERTO -- before the reread, which may settle it. An
      // earlier doubt on the same form stays: a "Salva" that did not leave says
      // nothing of the one that did.
      if (fatti.esito === ESITI_SALVA.NON_SI_SA) {
        const record = {
          codice: segno.id,
          nome: farmaco.nome,
          nomi: scheda.nomi,
          farmaco_id: id,
          noti: scheda.noti,
          impronta: improntaScheda(farmaco, righe),
          inviata_ms: inviataMs,
          stato: STATI_INCERTO.ATTESA,
        };
        impostaIncerti([...incerti.filter((r) => r.codice !== segno.id), record]);
        cambiInDubbio.set(segno.id, cambio);
      }
      seguiIlFallimento(err, fatti, segno.id);
      // SENTINEL_FO_DUBBIO_DI_PRIMA -- this "Salva" did not leave, but an earlier
      // one of the same form did and may have been written: "Non salvato" would
      // send the person to add the farmaco a second time.
      const forseScritto = forseGiaScritto(segno.id);
      const detto = fatti.causa === 'offline' && forseScritto
        ? { ...fatti, esito: ESITI_SALVA.NON_SI_SA }
        : fatti;
      return { ok: false, ...detto, testo: testoSalvaNonRiuscito(detto) };
    }

    salvataggi += 1;
    const salvato = scritto.farmaco;
    cambiInDubbio.delete(segno.id);
    if (cambio) {
      // SENTINEL_FO_ORE_CONFERMATE -- the hours are the ones of the schedule as the Mini
      // wrote it. The ones of before go with it, unless the copy on the phone still
      // holds the schedule of before: without the Mini the plan is built from there.
      const scritte = { farmaco: salvato, orari: scritto.orari, profilo };
      if (firmaOrari(scritte) !== cambio.firma) cambio = tieni(scritte).cambi?.[0] ?? cambio;
      const { firma: confermata } = cambio;
      if (scritto.copia !== false) dimenticaOre(salvato.id, (firma) => firma !== confermata);
    }
    // SENTINEL_FO_DUBBIO_SUPERATO -- the person has saved it: what an earlier
    // record said of this form, or of this farmaco, or "va aggiunto di nuovo" for
    // this name, would now send them to do it twice.
    dimenticaIncerti((r) =>
      r.codice === segno.id ||
      r.farmaco_id === salvato.id ||
      (r.stato === STATI_INCERTO.DA_RIFARE && nomeUguale(r.nome, salvato.nome))
    );
    const adesso = getState();
    const altri = adesso.farmaci ?? [];
    const conLui = altri.some((f) => f.id === salvato.id)
      ? altri.map((f) => (f.id === salvato.id ? salvato : f))
      : [...altri, salvato];
    mostraElenco(
      conLui.filter((f) => f.attivo !== 0),
      [...(adesso.orari ?? []).filter((o) => o.farmaco_id !== salvato.id), ...scritto.orari]
    );
    if (cambio) mostraAvvisoOrari([cambio]);
    rileggiElenco();
    return { ok: true, id: salvato.id };
  }

  /** An earlier "Salva" of this form left, and may have been written. */
  function forseGiaScritto(codice) {
    return incerti.some(
      (r) => r.codice === codice && [STATI_INCERTO.ATTESA, STATI_INCERTO.SALVATO].includes(r.stato)
    );
  }

  async function addFarmaco(farmacoData, orari, invio) {
    return salvaFarmaco(null, farmacoData, orari, invio);
  }

  async function updateFarmaco(id, patch, orari, invio) {
    return salvaFarmaco(id, patch, orari, invio);
  }

  /** Soft delete (§6.67). A farmaco already deleted is deleted: no error. */
  async function deleteFarmaco(id) {
    salvataggi += 1;
    try {
      await repo.deleteFarmaco(id);
    } catch (err) {
      const fatti = fattiDelFallimento(err);
      seguiIlFallimento(err, fatti, `elimina-${id}`);
      return { ok: false, ...fatti, testo: testoEliminaNonRiuscito(fatti) };
    }
    salvataggi += 1;
    dimenticaIncerti((r) => r.farmaco_id === id);
    const stato = getState();
    mostraElenco(
      (stato.farmaci ?? []).filter((f) => f.id !== id),
      (stato.orari ?? []).filter((o) => o.farmaco_id !== id)
    );
    rileggiElenco();
    return { ok: true };
  }

  // AMB-8b.D / F3: thin wrapper that resolves id -> profilo via
  // selectProfiloById and delegates to cambiaProfilo(profilo).
  // Exists because cambiaProfilo accepts a whole profilo object
  // (scoperta operativa §22.7 #4), and the UI layer naturally has
  // the id from the drawer context — so centralising the resolution
  // here avoids pushing selector knowledge to consumers.
  //
  // SENTINEL_FO_ATTIVA_DICE_IL_VERO -- the outcome is the one of the change: {ok: true},
  // or {ok: false, testo} with the reason the form shows; {ok: false} on an unresolved
  // id. The page timers follow the plan from the effect of AppContext.
  async function attivaProfilo(id) {
    const profilo = selectProfiloById(getState(), id);
    if (profilo == null) {
      dispatch({
        type: 'SET_ERROR',
        payload: {
          kind: 'domain',
          severity: 'error',
          code: undefined,
          message: 'Profilo non trovato',
        },
      });
      return { ok: false };
    }
    return cambiaProfilo(profilo);
  }

  // §6.142 — scheduleTestDose: smoke test thunk per validazione runtime
  // del flusso notifications (CP browser §11 P1-P5+P8 Sessione 9-B parte 5/5).
  // Crea entry sintetica con ora_prevista = now + minutesFromNow nel wall
  // clock reale, bypassando il limite §6.141 (simulatedNow non propaga ai
  // setTimeout). Bypassa intenzionalmente il gate maybeReschedule
  // (notifiche_attive=1 non è prerequisito): il chiamante controlla il
  // toggle quando invoca via Console (`__pt.app.actions.scheduleTestDose(5)`).
  // Shape entry post-§6.138: orario.{farmaco_id, dose_numero} nested.
  // dose_numero=999 sentinel garantisce entryKey stabile per (farmaco, day),
  // quindi 2× invocazioni con stesso farmacoId collassano via tag-as-Map-key
  // del singleton notifications (validazione P8).
  async function scheduleTestDose(minutesFromNow = 5, opts = {}) {
    const state = getState();
    if (state.status !== 'ready') {
      throw new Error('NOT_READY');
    }
    const farmaci = state.farmaci;
    if (!farmaci || farmaci.length === 0) {
      throw new Error('NO_FARMACI');
    }
    const farmaco = opts.farmacoId
      ? farmaci.find((f) => f.id === opts.farmacoId)
      : farmaci[0];
    if (!farmaco) {
      throw new Error('FARMACO_NOT_FOUND');
    }

    const today = selectToday(state);
    const fireAtMs = Date.now() + minutesFromNow * 60_000;
    const fireDate = new Date(fireAtMs);
    const hh = String(fireDate.getHours()).padStart(2, '0');
    const mm = String(fireDate.getMinutes()).padStart(2, '0');
    const ora_prevista = `${hh}:${mm}`;

    const syntheticEntry = {
      dateStr: today,
      orario: { farmaco_id: farmaco.id, dose_numero: 999, offset_minuti: 0 },
      farmaco,
      ora_prevista,
      ora_ricalcolata: null,
      stato: 'prevista',
    };

    // §6.145: build fresh state explicitly. Re-reading via getState()
    // here yields STALE state because dispatch updates stateRef in a
    // useEffect one tick later (pattern §6.95/§6.102 from updateProfilo).
    // The synthetic entry would be invisible to the rescheduler otherwise.
    const newPlan = [...state.plan, syntheticEntry];
    dispatch({ type: 'SET_PLAN', payload: newPlan });
    const freshState = { ...state, plan: newPlan };
    rescheduleAllNotifications(freshState, services.notifications);
    return { ok: true, ora_prevista, farmacoId: farmaco.id };
  }

  /**
   * §6.168 (CP2 v3.0.0 Step 1) — Onboarding completion thunk.
   *
   * Captures `nome_utente` (if non-empty after trim) and flips the
   * `onboarding_completed` gating flag. Reuses the local `setSetting`
   * thunk for IDB persistence + optimistic dispatch + rollback on
   * repo failure (no duplicate I/O logic).
   *
   * `mode='demo'` is a no-op in CP2: the demo seed is allocated to
   * CP4 (par.6.168 carry-over). The mode argument is validated and
   * stored in scope but does not trigger any side-effect here.
   *
   * @param {string} nome    User-typed name (will be trimmed; empty
   *                         skips the nome_utente write).
   * @param {'empty'|'demo'} mode  Onboarding outcome.
   * @returns {Promise<{ok: true} | {ok: false}>}
   */
  async function completeOnboarding(nome, mode) {
    if (mode !== 'empty' && mode !== 'demo') {
      throw new Error(`completeOnboarding: invalid mode "${mode}"`);
    }

    const trimmed = (nome ?? '').trim();
    if (trimmed.length > 0) {
      const r = await setSetting('nome_utente', trimmed);
      if (!r?.ok) return r;
    }

    const r2 = await setSetting('onboarding_completed', 1);
    if (!r2?.ok) return r2;

    // BUG-m fix (s.6.251): mirror the flag to localStorage so the
    // OnboardingGate survives mobile reloads where IndexedDB is wiped
    // (Finding #10). Best-effort: storage failures must not block
    // onboarding (IDB flag above remains authoritative in-session).
    // SENTINEL_BUGM_S6251_COMPLETE_LS
    try {
      localStorage.setItem(ONBOARDING_LS_KEY, '1');
    } catch {
      /* ignore storage errors */
    }

    // par.6.168 closure (CP4 par.6.175): demo seed via opt-in.
    if (mode === 'demo') {
      try {
        await runSeedIfNeeded({ force: true });
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error('completeOnboarding: seed demo failed', err);
        // Non blocking: onboarding_completed gia settato, app procede.
      }
    }

    return { ok: true };
  }

  /**
   * §6.180 (CP6 v3.0.0 Step 1) — "Ricomincia da capo" reset thunk.
   *
   * Atomic wipe + re-init. Triggered by SezioneDati in ImpostazioniTab
   * after user confirms the danger ConfirmModal (Q-UX.7 §22.41).
   *
   * Flow:
   *   1. db.transaction('rw', 5 stores, ...): clear all user-mutable
   *      tables AND profilo_utente, then re-add a default "Standard"
   *      profilo with attivo:1. The re-add inside the same transaction
   *      avoids the NO_ACTIVE_PROFILE error that would otherwise be
   *      raised by init() on a profili-empty DB.
   *   2. await init(): re-reads everything from the now-empty (except
   *      Standard profilo) DB, dispatches INIT_SUCCESS with empty
   *      farmaci/orari/plan + impostazioni={}.
   *   3. OnboardingGate (App.jsx) automatically reopens: it watches
   *      `selectImpostazione(state, 'onboarding_completed')`, which is
   *      now null (key absent from impostazioni_app cleared in step 1),
   *      so the gate condition `null !== 1` becomes true and the
   *      OnboardingModal is mounted.
   *
   * §6.181 — Direct db access (db.transaction) instead of going through
   * `repo.withTransaction`. Rationale: clear+re-add is a one-shot
   * operation that does not warrant adding a `clearAllData()` method
   * to IRepository (which would propagate to LocalRepository,
   * eventually ApiRepository, with attendant test surface). The
   * deviation is contained inside this thunk and documented inline.
   *
   * Defensive DISMISS_PROMPT before init() guards against a stale
   * gap_recovery prompt whose entryKey no longer resolves post-wipe.
   */
  async function resetAllData() {
    try {
      await db.transaction(
        'rw',
        db.farmaci, db.orari_base, db.log_assunzioni,
        db.impostazioni_app, db.profilo_utente, db.outbox,
        async () => {
          await db.farmaci.clear();
          await db.orari_base.clear();
          await db.log_assunzioni.clear();
          await db.impostazioni_app.clear();
          await db.profilo_utente.clear();
          await db.outbox.clear(); // SENTINEL_PAR_22_198_SEPTVICIES_WIPE_OUTBOX (6.205 cross-path)
          // Re-add default "Standard" profilo so init() finds an
          // attivo profile (else throws NO_ACTIVE_PROFILE → INIT_ERROR
          // → OnboardingGate cannot open since gate requires status
          // === 'ready'). Defaults match the seed.js neutral profile
          // (§6.173 CP4 v3.0.0): same canonical Mediterranean rhythm
          // a generic user might recognise.
          await db.profilo_utente.add({
            id: 1, // §6.205: explicit id=1 mirrors §6.196 "Standard is id=1 by-design" convention also post-reset. Dexie clear() does NOT reset the IDB auto-increment counter, so without this id-explicit, post-reset add() could yield id>1 and a subsequent runSeedIfNeeded bulkPut (§6.202 fix) would INSERT instead of REPLACE — re-introducing the double-profile bug §6.201 via the reset+ri-onboarding-demo path.
            nome_profilo: 'Standard',
            ora_sveglia: '07:00',
            ora_colazione: '07:30',
            ora_pranzo: '13:00',
            ora_cena: '20:30',
            ora_sonno: '23:30',
            attivo: 1,
            demo: 0,
          });
        }
      );
      // BUG-m fix (s.6.251): clear the localStorage mirror so the
      // onboarding wizard re-opens after a full reset, preserving the
      // §6.180 "Ricomincia da capo" contract (step 3 of its flow).
      // SENTINEL_BUGM_S6251_RESET_LS
      try {
        localStorage.removeItem(ONBOARDING_LS_KEY);
      } catch {
        /* ignore storage errors */
      }
      // Defensive prompt clear before re-init (any open prompt is now
      // semantically stale — its entryKey no longer resolves).
      dispatch({ type: 'DISMISS_PROMPT' });
      // S2a: the outcomes go with the data they were about. So do the saves whose
      // outcome was not known, and the hours a change had kept.
      esiti.sostituisci({});
      registro.svuota();
      dimenticaIncerti(() => true);
      cambiInDubbio.clear();
      svuotaOreTenute();
      chiudiAvvisoOrari();
      await init();
      return { ok: true };
    } catch (err) {
      dispatch({
        type: 'SET_ERROR',
        payload: {
          kind: 'repo',
          severity: 'error',
          code: err?.code,
          message: err?.message ?? 'Errore nel reset dei dati',
        },
      });
      return { ok: false };
    }
  }

  return {
    init,
    rebuildPlan,
    // SENTINEL_S2A_BAG
    rileggiEsiti,
    caricaRimaste,
    inviaRimasta,
    eliminaRimasta,
    hoLetto,
    // SENTINEL_S2B_BAG
    correggiAPresa,
    registraFuoriPiano,
    // Client of the reminder channel, step 2.
    rinnovaCanale,
    accendiCanale,
    spegniCanale,
    pubblicaCanale,
    leggiStatoCanale,
    addProfilo,
    updateProfilo,
    deleteProfilo,
    attivaProfilo,
    addFarmaco,
    updateFarmaco,
    deleteFarmaco,
    hoLettoSalvataggio,
    rileggiSalvataggi,
    chiudiAvvisoOrari,
    presa,
    salta,
    sospendi,
    recupero,
    ripristina,
    annullaAssunzione,
    cambiaProfilo,
    dismissPrompt,
    setSetting,
    completeOnboarding,
    setSimulatedNow,
    scheduleTestDose,
    // CP5 v3.0.0 Step 1 (§6.176-177) — Toast Mit-C dispatchers.
    showToast,
    dismissToast,
    clearError,
    // CP6 v3.0.0 Step 1 (§6.180-181) — "Ricomincia da capo" reset.
    resetAllData,
  };
}
