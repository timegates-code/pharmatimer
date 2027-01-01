// ============================================================
// Repository interface — JSDoc-only contract.
// ============================================================
// Purpose: define the single data-access contract that the rest
// of the app depends on. Concrete implementations:
//   - LocalRepository (IndexedDB via Dexie)   — implemented now
//   - ApiRepository   (FastAPI + MariaDB)     — future (Fase backend)
//
// When the backend arrives, only the factory in `index.js`
// swaps; consumers (reducer, planBuilder, UI) stay unchanged.
// ============================================================

// --- Entity typedefs (mirror spec section 3) ----------------

/**
 * @typedef {Object} Profilo
 * @property {number} [id]
 * @property {string} nome_profilo
 * @property {string} ora_sveglia      HH:MM
 * @property {string} ora_colazione    HH:MM
 * @property {string} ora_pranzo       HH:MM
 * @property {string} ora_cena         HH:MM
 * @property {string} ora_sonno        HH:MM
 * @property {0|1}    attivo           Only one active profile at a time
 * @property {0|1}    [demo]
 */

/**
 * @typedef {Object} Farmaco
 * @property {number} [id]
 * @property {string} nome
 * @property {string} [principio_attivo]
 * @property {string} [funzione]
 * @property {"intervallo"|"fisso"} tipo_frequenza
 * @property {number|null} intervallo_ore
 * @property {number|null} intervallo_minimo_ore
 * @property {number} dosi_giornaliere
 * @property {"prima"|"durante"|"dopo"|"stomaco_pieno"|"lontano"|"indifferente"} relazione_pasto
 * @property {string|null} [dettaglio_pasto]
 * @property {string|null} [note]
 * @property {string} data_inizio      YYYY-MM-DD
 * @property {string|null} data_fine   YYYY-MM-DD or null (chronic)
 * @property {0|1} attivo
 * @property {0|1} [demo]
 */

/**
 * @typedef {Object} OrarioBase
 * @property {number} [id]
 * @property {number} farmaco_id
 * @property {number} dose_numero
 * @property {number} offset_minuti
 * @property {"sveglia"|"colazione"|"pranzo"|"cena"|"sonno"|"assoluto"} ancora_riferimento
 * @property {string} [descrizione_momento]
 */

/**
 * @typedef {Object} LogAssunzione
 * @property {number} [id]
 * @property {number} farmaco_id
 * @property {string} data                 YYYY-MM-DD
 * @property {number} dose_numero
 * @property {string} ora_prevista         HH:MM
 * @property {string|null} [ora_effettiva] ISO datetime 'YYYY-MM-DDTHH:MM:SS' or null: the RECORDED
 *           instant of the intake, whose date may differ from `data` across midnight (a dose of
 *           the 16th taken at 00:30 of the 17th). Was documented as 'HH:MM' while the producer
 *           (recalc.js buildLogWrite) and domain/types.js said ISO: rectified by decisione 3, and
 *           pinned by ApiRepository.contratto.test.js against the OpenAPI document.
 * @property {number|null} [delta_minuti]
 * @property {string|null} [ora_ricalcolata] ISO 'YYYY-MM-DDTHH:MM' (post-§6.18 fix Sessione 9-A; was HH:MM in schema v1, migrated by §6.117 upgrade hook in v2)
 * @property {number} gap_minuti
 * @property {number} recupero_minuti
 * @property {"prevista"|"presa"|"saltata"|"sospesa"|"ricalcolata"} stato
 * @property {string|null} [note]
 */

// --- Repository interface -----------------------------------

/**
 * @typedef {Object} IRepository
 *
 * // --- Profili ---
 * @property {() => Promise<Profilo[]>}                   getProfili
 * @property {() => Promise<Profilo|null>}                getProfiloAttivo
 * @property {(p: Profilo) => Promise<number>}            addProfilo
 * @property {(id: number, patch: Partial<Profilo>) => Promise<void>} updateProfilo
 * @property {(id: number) => Promise<void>}              deleteProfilo
 * @property {(id: number) => Promise<void>}              setProfiloAttivo
 * @property {(profiloId: number, logsToDelete: Array<{farmaco_id: number, data: string, dose_numero: number}>) => Promise<void>} setProfiloAttivoConCleanup
 *
 * // --- Farmaci ---
 * @property {(opts?: {soloAttivi?: boolean}) => Promise<Farmaco[]>} getFarmaci
 * @property {(id: number) => Promise<Farmaco|null>}      getFarmaco
 * @property {(f: Farmaco) => Promise<number>}            addFarmaco
 * @property {(id: number, patch: Partial<Farmaco>) => Promise<void>} updateFarmaco
 * @property {(id: number) => Promise<void>}              deleteFarmaco
 *           With a Mini: a farmaco already deleted is not an error, and a
 *           failure rejects like salvaFarmaco.
 * @property {(a: {id: number|null, farmaco: Farmaco, orari: OrarioBase[], invio: {id: string, n: number}|null}) => Promise<{farmaco: Farmaco, orari: OrarioBase[], copia: boolean}>} salvaFarmaco
 *           A farmaco with its rows, all or nothing (cause 4). RESOLVES only
 *           when they are written, with what was written; `copia` says the phone
 *           holds them too. REJECTS with code SALVATAGGIO, carrying `esito`
 *           (domain/salvataggio.js ESITI_SALVA), `causa`, `motivo`, `farmacoId`
 *           and, for a request still on its way, `seguito`. LocalRepository and
 *           SyncRepository carry it, the two the factory hands out; the request
 *           to the Mini is salvaFarmacoMini.js, beside ApiRepository.
 * @property {() => Promise<{farmaci: Farmaco[], orari: OrarioBase[]}|null>} leggiElenco
 *           The list from its one truth, never from a copy; null when the Mini
 *           did not answer.
 *
 * // --- Orari base ---
 * @property {(farmacoId: number) => Promise<OrarioBase[]>} getOrariByFarmaco
 * @property {() => Promise<OrarioBase[]>}                getAllOrari
 * @property {(o: OrarioBase) => Promise<number>}         addOrario
 * @property {(id: number, patch: Partial<OrarioBase>) => Promise<void>} updateOrario
 * @property {(id: number) => Promise<void>}              deleteOrario
 * @property {(farmacoId: number, orari: OrarioBase[]) => Promise<void>} replaceOrariForFarmaco
 *
 * // --- Log assunzioni ---
 * @property {(data: string) => Promise<LogAssunzione[]>} getLogByData
 * @property {(dataDa: string, dataA: string) => Promise<LogAssunzione[]>} getLogByRange
 * @property {(farmacoId: number, data: string) => Promise<LogAssunzione[]>} getLogByFarmacoData
 * @property {(data: string, stato: "prevista"|"presa"|"saltata"|"sospesa"|"ricalcolata") => Promise<LogAssunzione[]>} getLogByDataStato
 * @property {(l: LogAssunzione) => Promise<number>}      addLog
 * @property {(id: number, patch: Partial<LogAssunzione>) => Promise<void>} updateLog
 * @property {(id: number) => Promise<void>}              deleteLog
 * @property {(farmacoId: number, data: string, doseNumero: number, patch: Partial<LogAssunzione>) => Promise<LogAssunzione>} upsertLog
 * @property {(logs: LogAssunzione[], op?: string|null) => Promise<LogAssunzione[]>} upsertLogsBatch
 *           `op` (CS-4 Q-OP1=A) is the gesture verb. LIVE since S2c-2b:
 *           SyncRepository OVERRIDES this method with the offline
 *           write-path (indivisible touch + FIFO delivery, Spec 14.3).
 *           ApiRepository and LocalRepository keep arity 1 and ignore it.
 *           RETURN: the rows written to the LOCAL ledger, never the server
 *           response -- invariant with respect to the network, because
 *           offline no server response exists (s.6.265, Q-TER-3=A). With a
 *           Mini, the rows it accepted and no other (2027-01-01): without the
 *           dose after, when it did not move it.
 *           SENTINEL_S2B_OP_EXPLICIT
 *
 * // --- Impostazioni (key/value) ---
 * @property {(chiave: string) => Promise<any>}           getSetting
 * @property {(chiave: string, valore: any) => Promise<void>} setSetting
 * @property {() => Promise<Record<string, any>>}         getAllSettings
 *
 * // --- Transactions ---
 * @property {(mode: 'r'|'rw', storeNames: string[], fn: () => Promise<any>) => Promise<any>} withTransaction
 */

// This file exports nothing at runtime — it's a pure contract.
// The factory in `./index.js` returns an object matching IRepository.

/**
 * --- Error contract (CP1a Step 11-A, AMB-11.A.1/2) ---
 *
 * All methods of any IRepository implementation MUST throw
 * `RepositoryError` (or a subclass) on failure. Raw IndexedDB /
 * Dexie / HTTP errors MUST be wrapped via `wrapRepoError` or an
 * equivalent classifier.
 *
 * Code vocabulary (extensible; see RepositoryError.js):
 *   DB_UNAVAILABLE        — connection lost / DB closed       → critical
 *   TRANSACTION_ABORT     — atomic op rolled back              → critical
 *   CONSTRAINT_VIOLATION  — uniqueness / FK / business-rule    → error or warning
 *   NOT_FOUND             — record absent                      → warning
 *   GENERIC               — unclassified                       → error
 *
 * Future ApiRepository (Fase 3) MUST honor this contract:
 *   HTTP 5xx              → DB_UNAVAILABLE   (critical)
 *   HTTP 409 conflict     → CONSTRAINT_VIOLATION
 *   HTTP 404              → NOT_FOUND
 *   HTTP 4xx other        → GENERIC
 *   network error         → DB_UNAVAILABLE   (critical)
 *
 * Severity values are exactly: 'warning' | 'error' | 'critical'.
 * Consumers (reducer.SET_ERROR) read payload.severity to decide UI
 * surface (toast vs banner — see ErrorSurface, CP1b).
 */

export {};