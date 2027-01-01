// ============================================================
// Root reducer — pure, synchronous, no I/O.
// All async work (repo, domain calls) happens in thunks (actions.js).
// See Changelog Fase 2 §13 for the 16-action design.
// Sessione 7a (AMB-7a.M / §6.27) adds:
//   - state.impostazioni: { [chiave]: valore } generic dict
//   - SET_IMPOSTAZIONE action (used by setSetting thunk + init payload)
// Sessione 8a CP4 (§6.77) removes the legacy `state.nomeUtente` mirror:
//   - Field gone from AppState + initialState.
//   - SET_NOME_UTENTE case removed. Dispatching it is a no-op (default).
//   - INIT_SUCCESS no longer carries a dedicated `nomeUtente`; the value
//     lives under `state.impostazioni.nome_utente` and is read via
//     `selectImpostazione(state, 'nome_utente')`.
// CP5 v3.0.0 Step 1 (§6.176) adds:
//   - state.toast: {key, message} | null (global UI ephemeral slice)
//   - SHOW_TOAST / DISMISS_TOAST actions used by showToast/dismissToast
//     thunks. `key` is a monotonic timestamp set by the thunk so the
//     <Toast /> component can `useEffect([key])` to re-arm the
//     auto-dismiss timer when the same message is fired twice in a row.
// ============================================================

/**
 * @typedef {object} AppError
 * @property {'domain'|'repo'|'init'|'unknown'} kind
 * @property {string} message
 * @property {string} [code]    Optional SCREAMING_SNAKE from DomainError.
 */

/**
 * @typedef {object} ToastState
 * @property {number} key       Monotonic id (Date.now() at dispatch). Re-arm trigger.
 * @property {string} message   Plain text body shown in the Toast.
 */

/**
 * @typedef {object} AppState
 * @property {'idle'|'ready'|'error'} status
 * @property {Record<string, any>} impostazioni   Generic settings dict loaded on init.
 * @property {import('../domain/types.js').Profilo[]} profili
 * @property {import('../domain/types.js').Profilo|null} profiloAttivo
 * @property {import('../domain/types.js').Farmaco[]} farmaci
 * @property {import('../domain/types.js').OrarioBase[]} orari
 * @property {import('../domain/types.js').Plan} plan
 * @property {import('../domain/types.js').AutoPrompt|null} prompt
 * @property {AppError|null} error
 * @property {string|null} simulatedNow       'HH:MM' in DEV, null in prod.
 * @property {string|null} lastBuiltForDay    'YYYY-MM-DD' — latest day the plan was built for.
 * @property {ToastState|null} toast          CP5 §6.176 — ephemeral global toast.
 * @property {{pending: number, parked: number}|null} coda  CS-5.5 -- queue
 *   counts mirror; `null` until the first collection, which is NOT the same
 *   fact as a queue measured empty (Q-LUCERNA-3=A).
 * @property {boolean|null} senzaCollegamento  CS-5.6 -- unreachability
 *   latch mirror; `null` until the first measure. ORTHOGONAL to `coda` and
 *   NOT a fourth value of its precedence (Q-ZAGARA-1=A).
 * @property {Record<string, object>} esiti  S2a -- the outcome of each dose
 *   whose registration did not go through, keyed by entry key
 *   (domain/esitoRegistrazione.js). A registered dose has no record.
 * @property {number|null} ultimaRisposta  S2a -- epoch ms of the Mini's last
 *   answer, `null` until known.
 * @property {object[]|null} rimaste  S2a -- the elements left by the old
 *   queue, `null` until read.
 * @property {number|null} etaCopia  S2b -- epoch ms of the last read of the
 *   Mini that refreshed the local copy, `null` until known.
 * @property {object[]} preseUscite  The rows of the registered prese of the
 *   doses that are not in the plan any more: the day before it begins, read
 *   with it, and the ones registered since. Only for the rules 2 and 3 of
 *   domain/postoDellaDose.js: never shown, counted or stored (answer to the
 *   stop of 2026-12-30).
 * @property {object[]} salvataggiIncerti  The saves of a farmaco whose outcome
 *   was not known, for the list of the farmaci (domain/salvataggio.js): each
 *   stays until the person has read how it ended.
 * @property {Array<{farmacoId: number, nome: string, giorno: string, righe: object[]}>|null} avvisoOrari
 *   After a change of hours or of profile, what from today on does not follow the new
 *   hours (domain/cambioOrario.js), until the person taps "Ho capito".
 */

/** @type {AppState} */
export const initialState = {
  status: 'idle',
  impostazioni: {},
  profili: [],
  profiloAttivo: null,
  farmaci: [],
  orari: [],
  plan: [],
  prompt: null,
  error: null,
  simulatedNow: null,
  lastBuiltForDay: null,
  toast: null,
  // SENTINEL_QOBLO_CODA_IGNOTA
  // Q-LUCERNA-3=A. `null` means NOT YET KNOWN, and that is a DIFFERENT
  // fact from a queue measured empty. `ready` arrives BEFORE the first
  // collection -- INIT_SUCCESS at actions.js :315 against the collector
  // seated inside init() -- so a `{0,0}` seed would let the surface say
  // `Tutto inviato` while elements sit parked, which is M2. The mirror
  // stays EXACT (Q-RINTOCCO-4=A); what changes is that the slice can now
  // say it does not know yet.
  coda: null,
  // SENTINEL_QLESENA_SLICE
  // Q-ZAGARA-6=A / Q-OGIVA-6=A. Triple `null` / `false` / `true`, `null`
  // initial: `false` would assert a connection NEVER MEASURED. The
  // POLARITY LIVES IN THE NAME, so no site has to remember an inversion.
  senzaCollegamento: null,
  // SENTINEL_S2A_SLICES
  esiti: {},
  ultimaRisposta: null,
  rimaste: null,
  // SENTINEL_S2B_SLICE
  etaCopia: null,
  // SENTINEL_RA_SLICE
  preseUscite: [],
  // SENTINEL_FO_SLICE
  salvataggiIncerti: [],
  avvisoOrari: null,
  // The reminder channel ad app chiusa (client of branch A, step 2). `null`
  // until the first measure, like `coda`: in local mode it stays `null`,
  // because there the channel does not exist. `iscrizione` and
  // `pubblicazione` are the records of services/canalePush.js.
  canale: null,
};

/**
 * Pure reducer.
 * @param {AppState} state
 * @param {{type: string, payload?: any}} action
 * @returns {AppState}
 */
export function reducer(state, action) {
  switch (action.type) {

    // --- Init flow ------------------------------------------
    case 'INIT_START':
      return { ...state, status: 'idle', error: null };

    case 'INIT_SUCCESS': {
      const {
        profili, profiloAttivo,
        farmaci, orari, plan, lastBuiltForDay,
        impostazioni, preseUscite,
      } = action.payload;
      return {
        ...state,
        status: 'ready',
        error: null,
        impostazioni: impostazioni ?? {},
        profili,
        profiloAttivo,
        farmaci,
        orari,
        plan,
        lastBuiltForDay,
        preseUscite: preseUscite ?? [],
      };
    }

    case 'INIT_ERROR':
      return {
        ...state,
        status: 'error',
        error: { kind: 'init', ...action.payload },
      };

    // --- Domain commits -------------------------------------
    // Seeded init path used by AppProvider dual-mode (Sessione 7d-2 CP2, Changelog Fase 2 §6.49 / AMB-7d-2.B).
    case 'INIT_FROM_SEED':
      return { ...state, ...action.payload };

    case 'COMMIT_APPLY_RESULT': {
      const { plan, prompt } = action.payload;
      return {
        ...state,
        plan,
        prompt: prompt ?? null,
      };
    }

    case 'APPLY_CAMBIO_PROFILO': {
      const { profiloAttivo, profili, plan, lastBuiltForDay, preseUscite } = action.payload;
      // Cambio profilo invalidates any open prompt.
      return {
        ...state,
        profiloAttivo,
        profili,
        plan,
        lastBuiltForDay,
        preseUscite: preseUscite ?? state.preseUscite,
        prompt: null,
      };
    }

    // --- Plan maintenance -----------------------------------
    case 'SET_PLAN':
      return { ...state, plan: action.payload };

    case 'REBUILD_PLAN': {
      const { plan, lastBuiltForDay, preseUscite } = action.payload;
      return { ...state, plan, lastBuiltForDay, preseUscite: preseUscite ?? [] };
    }

    // A presa registered just now for a dose that is not in the plan any more:
    // it counts until the log is read again (state/applyHelper.js).
    case 'PRESA_USCITA':
      return { ...state, preseUscite: [action.payload, ...state.preseUscite] };

    case 'DISMISS_PROMPT':
      return { ...state, prompt: null };

    // --- Config edits (farmaci / orari) ---------------------
    // SET_NOME_UTENTE was removed in Sessione 8a CP4 (§6.77). The nome is
    // now exclusively a generic setting — read via `selectImpostazione` and
    // written via `SET_IMPOSTAZIONE` / `setSetting('nome_utente', …)`.
    case 'SET_FARMACI':
      return { ...state, farmaci: action.payload };

    case 'SET_ORARI':
      return { ...state, orari: action.payload };

    // --- Profili (AMB-8b.C / Sessione 8b / §11) -------------
    // Full-list replacement pattern (template: SET_FARMACI/SET_ORARI).
    // SET_PROFILI is dispatched by add/update/delete thunks with the
    // post-mutation array; the list shape is small (2-3 profili) so
    // the write amplification is negligible. The hours of the profile in
    // use, another one or this one edited, change through
    // APPLY_CAMBIO_PROFILO only: the profile and its plan together.
    case 'SET_PROFILI':
      return { ...state, profili: action.payload };

    // --- Generic settings (AMB-7a.M / §6.27) ----------------
    // Generic key/value update on state.impostazioni. Spread-merge keeps
    // unrelated keys intact. Post-§6.77 cleanup: no mirrored field to sync
    // — this action is the sole write channel for every setting including
    // `nome_utente`.
    case 'SET_IMPOSTAZIONE': {
      const { chiave, valore } = action.payload;
      return {
        ...state,
        impostazioni: { ...state.impostazioni, [chiave]: valore },
      };
    }

    // --- Toast (CP5 v3.0.0 Step 1, §6.176) ------------------
    // Ephemeral global UI slice. SHOW_TOAST replaces the previous toast
    // outright (no queueing): rapid successive triggers collapse to the
    // most recent. The {key, message} shape lets the consumer re-arm
    // the auto-dismiss useEffect when the same message is fired twice
    // (key changes even when message is identical, since the thunk uses
    // Date.now() at dispatch).
    case 'SHOW_TOAST':
      return { ...state, toast: action.payload };

    case 'DISMISS_TOAST':
      return { ...state, toast: null };

    // --- Coda offline (CS-5.5 parte 2, Spec 14.3 :1115) ------
    // EXACT mirror of the source shape returned by
    // LocalRepository.outboxCounts :684 -- {pending, parked}, zero
    // translation (Q-RINTOCCO-4=A). Italian names on the lexicon of
    // 14.5.1 were rejected: they would tie the state slice to the copy,
    // and the copy is a separate module by s.6.272.
    // The payload is validated by the collector (state/coda.js), never
    // here: the reducer stays pure and dumb.
    // `initialState.coda` is `null` and NOT `{0,0}` (Q-LUCERNA-3=A): the
    // shape below mirrors a MEASURED queue, and the ABSENCE of a measure
    // has a value of its own. See SENTINEL_QOBLO_CODA_IGNOTA above.
    case 'SET_CODA':
      return { ...state, coda: action.payload };

    // SENTINEL_QLESENA_VERBO
    // Q-ZAGARA-6=A, on the shape of SET_CODA above. The payload is
    // validated by the collector (state/coda.js), never here.
    case 'SET_SENZA_COLLEGAMENTO':
      return { ...state, senzaCollegamento: action.payload };

    // --- S2a: the outcomes of the registrations ---------------
    // Validated upstream (state/esiti.js, data/repository/esitiStore.js).
    case 'SET_ESITI':
      return { ...state, esiti: action.payload ?? {} };

    case 'SET_ULTIMA_RISPOSTA':
      return { ...state, ultimaRisposta: action.payload };

    case 'SET_RIMASTE':
      return { ...state, rimaste: action.payload };

    // S2b: the age of the copy, validated by the collector (state/coda.js).
    case 'SET_ETA_COPIA':
      return { ...state, etaCopia: action.payload };

    // The saves whose outcome was not known: one writer, the thunks.
    case 'SET_SALVATAGGI_INCERTI':
      return { ...state, salvataggiIncerti: action.payload ?? [] };

    // The sheet after a change of hours or of profile: null when there is none.
    case 'SET_AVVISO_ORARI':
      return { ...state, avvisoOrari: action.payload };

    // --- Reminder channel (client of branch A) ---------------
    // The payload is the record of services/canalePush.js, validated there.
    case 'CANALE_ISCRIZIONE':
      return { ...state, canale: { ...(state.canale ?? {}), iscrizione: action.payload } };

    case 'CANALE_PUBBLICAZIONE':
      return { ...state, canale: { ...(state.canale ?? {}), pubblicazione: action.payload } };

    // The last reading of /api/push/stato that answered, and the error of a
    // later one that did not. A failed reading keeps the last good one: its
    // age keeps growing, and the state says "non verificati" when it must.
    case 'CANALE_STATO':
      return { ...state, canale: { ...(state.canale ?? {}), stato: action.payload, statoErrore: null } };

    case 'CANALE_STATO_ERRORE':
      return { ...state, canale: { ...(state.canale ?? {}), statoErrore: action.payload } };

    // --- Error channel --------------------------------------
    case 'SET_ERROR':
      return { ...state, error: action.payload };

    case 'CLEAR_ERROR':
      return { ...state, error: null };

    // --- Dev time controls ----------------------------------
    case 'SET_SIMULATED_NOW':
      return { ...state, simulatedNow: action.payload };

    case 'SET_LAST_BUILT_FOR_DAY':
      return { ...state, lastBuiltForDay: action.payload };

    // --- Unknown: no-op -------------------------------------
    default:
      return state;
  }
}
