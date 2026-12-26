// ============================================================
// commitApplyResult — DRY optimistic-commit helper reused by all
// 7 apply* thunks (presa, salta, sospendi, recupero, ripristina,
// annullaUltima, annullaAssunzione). Changelog Fase 2 §13/D7 +
// §11 AMB-5b2.A.
// ============================================================
//
// Flow (pushPresoKey OR neither):
//   1. snapshot plan
//   2. pure domainCall (may throw DomainError)
//   3. dispatch COMMIT_APPLY_RESULT { plan, prompt, pushPresoKey }
//   4. persist logWrites atomically via repo.upsertLogsBatch
//   5. on fail: SET_PLAN(snapshot) + maybe DISMISS_PROMPT +
//      maybe POP_PRESO_STACK + SET_ERROR kind=repo
//
// Flow (popPresoKey=true, annullaUltima only):
//   1. snapshot plan + snapshot poppedKey (last of presoStack)
//   2. pure domainCall
//   3. dispatch COMMIT_APPLY_RESULT { plan, prompt, pushPresoKey:null }
//      + dispatch POP_PRESO_STACK
//   4. persist
//   5. on fail: SET_PLAN(snapshot) + dispatch COMMIT_APPLY_RESULT
//      { plan:snapshot, prompt:null, pushPresoKey:poppedKey }
//      + SET_ERROR kind=repo
//
// Idempotency: pushPresoKey and popPresoKey are mutually
// exclusive. If both truthy, the helper throws synchronously.
//
// React 18 automatic batching collapses each dispatch cluster
// into a single render.

import { DomainError } from '../domain/errors.js';
// s.6.261 livello 1: il vocabolario dei verbi e la SOLA fonte di verita
// del confine del tocco. Direzione state -> domain, gia in uso in actions.js.
import { OUTBOX_OPS } from '../domain/outboxSplitter.js';
// SENTINEL_QTIRANTE_IMPORT_APPLYHELPER
import { raccogliCoda } from './coda.js';
// SENTINEL_S2A_IMPORT_APPLYHELPER
import {
  ESITI,
  chiaveEsito,
  bersaglioDi,
  valoriDellaDose,
} from '../domain/esitoRegistrazione.js';
// SENTINEL_S2B_IMPORT_APPLYHELPER
import { testoAnnullamentoRifiutato } from '../utils/testi.js';

/**
 * @typedef {object} CommitArgs
 * @property {(a: {type: string, payload?: any}) => void} dispatch
 * @property {() => import('./reducer.js').AppState} getState
 * @property {{upsertLogsBatch: (logs: any[], op?: string|null) => Promise<any[]>}} repo
 * @property {(plan: any) => import('../domain/types.js').ApplyResult} domainCall
 *           Pure function; closes over the thunk's own args.
 * @property {string|null} [pushPresoKey]
 *           If set, push this key onto presoStack on success
 *           (and pop it on rollback). Mutually exclusive with popPresoKey.
 * @property {boolean} [popPresoKey]
 *           If true, pop the last key from presoStack on success
 *           (and re-push it on rollback). Only used by annullaUltima.
 *           Mutually exclusive with pushPresoKey.
 * @property {string|null} [op]
 *           Gesture verb (CS-4 Q-OP1=A, par.22.198-novemvicies): one of
 *           'presa', 'salta', 'sospendi', 'recupero', 'ripristina',
 *           'annullaUltima', 'annullaAssunzione'. Forwarded to
 *           repo.upsertLogsBatch as the 2nd argument so the outbox
 *           splitter can label the queued element with the GESTURE
 *           (the delivery route is derived later, never frozen).
 *           CONSUMED by SyncRepository.upsertLogsBatch (arity 2) since
 *           S2c-2b; LocalRepository and ApiRepository keep arity 1 and
 *           ignore it, so the verb only matters on the guarded path.
 *           Checked at the touch boundary: SENTINEL_S6261_L1_OP_GUARD.
 *           SENTINEL_S2B_OP_EXPLICIT
 * @property {object|null} [esiti]
 *           S2a: the manager of the outcomes (state/esiti.js). Absent in the
 *           tests that predate S2a: then no outcome is shown, as before.
 * @property {string|null} [chiaveGesto]
 *           S2a: the entry key of the dose the person tapped. Its card shows
 *           "Registrazione in corso…" while the request is on its way.
 * @property {boolean} [rendiFallimento]
 *           S2b: a step of a longer gesture ("Correggi a presa"). A failed
 *           registration is returned to the caller, with the outcomes the
 *           guardian classified, and raises no banner: the caller writes the
 *           outcome on the card of the gesture.
 * @property {boolean} [fuoriPiano]
 *           S2b: the gesture is on a dose that left the plan (decision 14).
 *           The domain call runs on a plan of its own, so nothing here writes
 *           the plan or the stack of the prese, and nothing rolls them back.
 */

/**
 * @param {CommitArgs} args
 * @returns {Promise<{ok: boolean}>}
 */
export async function commitApplyResult({
  dispatch, getState, repo, domainCall,
  pushPresoKey = null, popPresoKey = false, op = null,
  esiti = null, chiaveGesto = null,
  rendiFallimento = false, fuoriPiano = false, pianoDelGesto = null,
}) {
  // Guard: the two stack operations are mutually exclusive.
  if (pushPresoKey && popPresoKey) {
    throw new Error(
      'commitApplyResult: pushPresoKey and popPresoKey are mutually exclusive'
    );
  }

  // s.6.261 -- LIVELLO 1 della clausola di irraggiungibilita (Q-NOVEMTRIG-1=A).
  // The gesture verb is the ONLY thing the outbox cannot derive: the delivery
  // route is derived at delivery time, but `op` must be CARRIED. A missing or
  // misspelled verb parks the element as OP_SCONOSCIUTO (level 2): nothing is
  // lost (M2 holds), yet a dose really taken waits for human hands instead of
  // being delivered.
  //
  // ASYMMETRIC ON PURPOSE, unlike the guard just above. There the two stack
  // keys admit no safe degradation, so it throws everywhere. Here a safe
  // degradation EXISTS (the parking lot), so production never throws at all.
  // PLACEMENT IS LOAD-BEARING: the very same check at the persist site would
  // fall inside the try/catch below, whose rollback restores the plan
  // snapshot and re-pushes presoStack -- the card would go back to "da
  // prendere" (M1) and a gesture already annotated would look lost (M2).
  // Up here, above every dispatch, there is nothing to roll back, so outside
  // production the omission can be LOUD: an eighth gesture that forgets its
  // verb can never reach a pilot.
  //
  // The env read is DEFENSIVE (same shape as data/repository/index.js): the
  // bare form would raise TypeError right here, at the touch boundary, if
  // import.meta.env were undefined -- exactly the failure this design avoids.
  // SENTINEL_S6261_L1_OP_GUARD
  const opGuardActive = Boolean(import.meta.env && import.meta.env.DEV);
  if (opGuardActive && !OUTBOX_OPS.includes(op)) {
    throw new Error(
      'commitApplyResult: verbo di gesto non riconosciuto: ' + String(op)
    );
  }

  // --- Snapshots BEFORE any dispatch (rollback source of truth). ---
  // SENTINEL_S2B_FUORI_PIANO_SNAPSHOT -- a gesture out of the plan runs on its
  // own one-entry plan, never on the plan of Oggi.
  const snapshotPlan = fuoriPiano ? pianoDelGesto : getState().plan;
  let poppedKey = null;
  if (popPresoKey) {
    const stack = getState().presoStack;
    poppedKey = stack.length > 0 ? stack[stack.length - 1] : null;
  }

  // 1. Pure domain call — may raise DomainError.
  let result;
  try {
    result = domainCall(snapshotPlan);
  } catch (err) {
    if (err instanceof DomainError) {
      // S2b: the refused undo carries when it will be admitted; the banner
      // says it whole (the texts of T8, 2026-12-26).
      const rifiuto =
        err.code === 'ANNULLAMENTO_DOSE_SUCCESSIVA' ? testoAnnullamentoRifiutato(err.dettagli) : null;
      dispatch({
        type: 'SET_ERROR',
        payload: {
          kind: 'domain',
          severity: err?.severity ?? 'error',
          code: err.code,
          message: rifiuto ? `${rifiuto.titolo}. ${rifiuto.riga} ${rifiuto.dalle}` : err.message,
        },
      });
      // Surface the domain code in the thunk return value so UI consumers
      // (e.g. UndoModal) can branch on it directly, without reading back
      // from state.error. Sessione 7d-2 CP5 / §6.63.
      return err.dettagli
        ? { ok: false, code: err.code, dettagli: err.dettagli }
        : { ok: false, code: err.code };
    }
    dispatch({
      type: 'SET_ERROR',
      payload: {
        kind: 'unknown',
        severity: err?.severity ?? 'error',
        code: err?.code,
        message: err?.message ?? String(err),
      },
    });
    return { ok: false };
  }

  // 2. Optimistic commit. Not for a gesture out of the plan: its plan is its
  // own, and the plan of Oggi does not hold its dose.
  if (!fuoriPiano) {
    dispatch({
      type: 'COMMIT_APPLY_RESULT',
      payload: {
        plan: result.plan,
        prompt: result.prompt,
        pushPresoKey: popPresoKey ? null : pushPresoKey,
      },
    });
    if (popPresoKey) {
      dispatch({ type: 'POP_PRESO_STACK' });
    }
  }

  // SENTINEL_S2A_IN_CORSO
  // S2a: while the request is on its way the tapped card says so. The
  // record is stored too: an app closed now finds it at the opening and
  // treats it as a request that left (rule 4.1 B of 2026-12-20).
  const scriveEsiti = Boolean(esiti) && typeof chiaveGesto === 'string';
  if (scriveEsiti) {
    const riga =
      (result.logWrites || []).find((l) => l && chiaveEsito(l) === chiaveGesto) ?? null;
    if (riga) {
      const presa = op === 'presa' && riga.stato === 'presa';
      esiti.segnaInVolo(chiaveGesto);
      esiti.imposta([{
        chiave: chiaveGesto,
        farmaco_id: riga.farmaco_id,
        data: riga.data,
        dose_numero: riga.dose_numero,
        esito: ESITI.IN_CORSO,
        causa: null,
        op,
        presa,
        ora_tocco: presa ? (riga.ora_effettiva ?? null) : new Date().toISOString(),
        inviata_ms: Date.now(),
        bersaglio: bersaglioDi(op, riga),
        ultima_risposta_ms: null,
        tailscale: false,
        stato_mini: null,
        ora_mini: null,
        quando_ms: Date.now(),
        // S2b: the values of the dose travel with its outcome, so that a dose
        // that leaves the plan can still be registered (decision 14).
        ...valoriDellaDose(riga),
      }]);
    }
  }

  // 3. Persist atomically.
  try {
    if (result.logWrites && result.logWrites.length > 0) {
      await repo.upsertLogsBatch(result.logWrites, op);
    }
  } catch (err) {
    if (scriveEsiti) esiti.fineVolo(chiaveGesto);
    // Rollback composed from existing actions. A gesture out of the plan
    // wrote nothing in the plan, so it rolls nothing back.
    if (!fuoriPiano) {
      dispatch({ type: 'SET_PLAN', payload: snapshotPlan });

      if (popPresoKey) {
        // Re-push the popped key. COMMIT_APPLY_RESULT with prompt:null
        // and plan:snapshot also clears any prompt raised above.
        dispatch({
          type: 'COMMIT_APPLY_RESULT',
          payload: {
            plan: snapshotPlan,
            prompt: null,
            pushPresoKey: poppedKey,
          },
        });
      } else {
        if (result.prompt) dispatch({ type: 'DISMISS_PROMPT' });
        if (pushPresoKey) dispatch({ type: 'POP_PRESO_STACK' });
      }
    }

    // SENTINEL_S2B_RENDI_FALLIMENTO -- a step of "Correggi a presa": the
    // caller writes the outcome on the card of the presa, no banner.
    if (err?.code === 'REGISTRAZIONE' && rendiFallimento) {
      await raccogliCoda({ dispatch, repo });
      return {
        ok: false,
        code: 'REGISTRAZIONE',
        esitiFalliti: Array.isArray(err.esiti) ? err.esiti : [],
        ricostruisci: true,
      };
    }

    // SENTINEL_S2A_ESITI_SULLE_CARD
    // S2a: a registration that did not go through is shown on its cards,
    // dose by dose, and raises no banner. The plan went back to the snapshot
    // above; the caller rebuilds it from the Mini (`ricostruisci`), so a dose
    // registered before the failure shows the Mini's state again.
    if (err?.code === 'REGISTRAZIONE' && scriveEsiti) {
      esiti.rimuovi(Array.isArray(err.registrate) ? err.registrate : []);
      esiti.imposta(Array.isArray(err.esiti) ? err.esiti : []);
      await raccogliCoda({ dispatch, repo });
      return { ok: false, code: 'REGISTRAZIONE', ricostruisci: true };
    }
    if (scriveEsiti) esiti.rimuovi([chiaveGesto]);

    dispatch({
      type: 'SET_ERROR',
      payload: {
        kind: 'repo',
        severity: err?.severity ?? 'error',
        code: err?.code,
        message: err?.message ?? 'Errore di persistenza',
      },
    });
    return { ok: false };
  }

  // S2a: registered. No outcome stays on the doses of the gesture.
  if (scriveEsiti) {
    esiti.fineVolo(chiaveGesto);
    esiti.rimuovi((result.logWrites || []).filter(Boolean).map((l) => chiaveEsito(l)));
  }

  // SENTINEL_QTIRANTE_RACCOLTA_WRITEPATH
  // Q-RINTOCCO-3=A / Q-TIRANTE-3=A. SEATED HERE AND NOT AT :165, and the
  // reason is this file's own clause at :90-96: the same call inside the
  // try above would fall into a catch whose rollback restores the plan
  // snapshot and re-pushes presoStack -- the card would go back to "da
  // prendere" (M1) and a gesture already annotated would look lost (M2).
  // The rollback path needs no collection: the touch commits ledger AND
  // outbox in ONE transaction (SyncRepository :207-215), so if it aborted
  // the queue never moved.
  await raccogliCoda({ dispatch, repo });

  return { ok: true };
}
