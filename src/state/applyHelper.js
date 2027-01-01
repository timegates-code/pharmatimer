// ============================================================
// commitApplyResult — DRY optimistic-commit helper reused by all
// 6 apply* thunks (presa, salta, sospendi, recupero, ripristina,
// annullaAssunzione). Changelog Fase 2 §13/D7 + §11 AMB-5b2.A.
// ============================================================
//
// Flow:
//   1. pure domainCall on the plan of now (may throw DomainError)
//   2. the rows of the gesture join the log as on their way, and
//      COMMIT_APPLY_RESULT { plan, prompt } shows it
//   3. persist logWrites atomically via repo.upsertLogsBatch
//   4. done: the rows the Mini accepted are in the log (domain/registro.js)
//   5. on fail: the rows of this gesture leave the log, the plan is drawn again
//      from it + maybe DISMISS_PROMPT + SET_ERROR kind=repo
//
// Until 2027-01-01 step 5 put back the picture of the plan taken at the tap, and
// with it took away what had come since: the presa of another dose, the plan of a
// new day (warning 15 of the phase 1).
//
// The list of the prese, with its two options and their rollbacks, is gone
// since decision 8 of 2026-12-30: a presa is undone from its own card, never as
// "the last one".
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
// SENTINEL_QV_IMPORT_APPLYHELPER
import { creaRegistro } from '../domain/registro.js';
// SENTINEL_S2B_IMPORT_APPLYHELPER
import { testoAnnullamentoRifiutato } from '../utils/testi.js';

/**
 * @typedef {object} CommitArgs
 * @property {(a: {type: string, payload?: any}) => void} dispatch
 * @property {() => import('./reducer.js').AppState} getState
 * @property {{upsertLogsBatch: (logs: any[], op?: string|null) => Promise<any[]>}} repo
 * @property {(plan: any) => import('../domain/types.js').ApplyResult} domainCall
 *           Pure function; closes over the thunk's own args.
 * @property {string|null} [op]
 *           Gesture verb (CS-4 Q-OP1=A, par.22.198-novemvicies): one of
 *           'presa', 'salta', 'sospendi', 'recupero', 'ripristina',
 *           'annullaAssunzione' ('annullaUltima' stays in the vocabulary for
 *           the elements an old queue may still hold). Forwarded to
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
 *           the plan, and nothing rolls it back.
 * @property {ReturnType<typeof creaRegistro>} [registro]
 *           The log as this phone knows it: the gesture is in it from the tap.
 * @property {{adesso: () => {plan: any}, manda: (azione: object) => void, ridisegna: () => void}} [schermo]
 *           The one writer of the plan (state/actions.js). Both have a default
 *           for the tests that call this function by itself.
 */

/**
 * SENTINEL_QV_CONFERMATE_AL
 * The moment the Mini had taken the rows of a gesture, the last of them. The guardian knows
 * it, and answers later: before, it reads those days again. undefined, now, when there is no
 * guardian.
 */
function confermateAl(repo, righe) {
  if (typeof repo.noto !== 'function') return undefined;
  const momenti = righe.map((l) => (
    repo.noto(l.data, l.data).find((n) => chiaveEsito(n.riga) === chiaveEsito(l))?.confermata ?? 0
  ));
  return Math.max(0, ...momenti) || undefined;
}

/**
 * @param {CommitArgs} args
 * @returns {Promise<{ok: boolean}>}
 */
export async function commitApplyResult({
  dispatch, getState, repo, domainCall, op = null,
  esiti = null, chiaveGesto = null,
  rendiFallimento = false, fuoriPiano = false, pianoDelGesto = null,
  registro = creaRegistro(),
  schermo = { adesso: getState, manda: dispatch, ridisegna: () => {} },
}) {
  // s.6.261 -- LIVELLO 1 della clausola di irraggiungibilita (Q-NOVEMTRIG-1=A).
  // The gesture verb is the ONLY thing the outbox cannot derive: the delivery
  // route is derived at delivery time, but `op` must be CARRIED. A missing or
  // misspelled verb parks the element as OP_SCONOSCIUTO (level 2): nothing is
  // lost (M2 holds), yet a dose really taken waits for human hands instead of
  // being delivered.
  //
  // It throws outside production only: here a safe degradation EXISTS (the
  // parking lot), so production never throws at all.
  // PLACEMENT IS LOAD-BEARING: the very same check at the persist site would
  // fall inside the try/catch below, whose rollback takes the gesture out of
  // the plan -- the card would go back to "da prendere" (M1) and a gesture
  // already annotated would look lost (M2).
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

  // SENTINEL_S2B_FUORI_PIANO_SNAPSHOT -- a gesture out of the plan runs on its
  // own one-entry plan, never on the plan of Oggi.
  const pianoDiAdesso = fuoriPiano ? pianoDelGesto : schermo.adesso().plan;

  // 1. Pure domain call — may raise DomainError.
  let result;
  try {
    result = domainCall(pianoDiAdesso);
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

  // SENTINEL_QV_GESTO_IN_VIAGGIO -- from here on no read takes it off the screen.
  const gesto = registro.parte(result.logWrites);

  // 2. Optimistic commit. Not for a gesture out of the plan: its plan is its
  // own, and the plan of Oggi does not hold its dose.
  if (!fuoriPiano) {
    schermo.manda({
      type: 'COMMIT_APPLY_RESULT',
      payload: { plan: result.plan, prompt: result.prompt },
    });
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
      // The declared presa the dose may have goes with it (state/esiti.js).
      esiti.apri({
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
      });
    }
  }

  // SENTINEL_RA_SOLO_LA_DOSE_TOCCATA
  // Rule 5 of 2026-12-30: a gesture changes the outcome of the dose it was
  // made on and of no other, whether it goes through or not. The logWrites may
  // name another dose -- the next one, recalculated or brought back to its
  // hour -- and its own outcome stays there: the person has not read it.
  const soloLaToccata = (chiave) => chiave === chiaveGesto;

  // 3. Persist atomically.
  let accettate = result.logWrites ?? [];
  try {
    if (result.logWrites && result.logWrites.length > 0) {
      const scritte = await repo.upsertLogsBatch(result.logWrites, op);
      // Nothing said of the rows: all of them.
      if (Array.isArray(scritte) && scritte.length > 0) accettate = scritte;
    }
  } catch (err) {
    if (scriveEsiti) esiti.fineVolo(chiaveGesto);
    // SENTINEL_QV_SOLO_LE_SUE -- the rows of this gesture leave the log, and the
    // plan is drawn again without them: what came since the tap stays. A gesture
    // out of the plan wrote nothing in the plan, so it rolls nothing back.
    registro.cade(gesto);
    // SENTINEL_QV_RILETTA_DOPO_IL_FALLIMENTO -- unless the reread that follows a
    // failure has found the dose registered, by this gesture or by another phone
    // (warning 6): then the plan shows it before its outcome goes away below.
    const rilette = Array.isArray(err?.righe) ? err.righe : [];
    registro.riletto(err?.chiesta ?? gesto, rilette, {
      chieste: (result.logWrites ?? []).slice(0, 1).map((l) => chiaveEsito(l)),
    });
    if (!fuoriPiano || rilette.length > 0) schermo.ridisegna();
    if (!fuoriPiano && result.prompt) dispatch({ type: 'DISMISS_PROMPT' });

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
    // S2a: a registration that did not go through is shown on its card, and
    // raises no banner. The gesture left the plan above; the caller
    // rebuilds it from the Mini (`ricostruisci`), so a dose registered before
    // the failure shows the Mini's state again.
    if (err?.code === 'REGISTRAZIONE' && scriveEsiti) {
      esiti.rimuovi((Array.isArray(err.registrate) ? err.registrate : []).filter(soloLaToccata));
      esiti.imposta((Array.isArray(err.esiti) ? err.esiti : []).filter((e) => e && soloLaToccata(e.chiave)));
      await raccogliCoda({ dispatch, repo });
      return { ok: false, code: 'REGISTRAZIONE', ricostruisci: true };
    }
    if (scriveEsiti) esiti.lascia(chiaveGesto);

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

  // SENTINEL_QV_SOLO_ACCETTATE -- registered: the rows the Mini took are in the log
  // now, and a read asked before it took them does not cover them. It may have kept the
  // dose after where it was: then its card goes back at once to the hour the Mini has,
  // and nobody is asked any more how much of the delay to make up.
  const entrate = registro.conferma(gesto, accettate, confermateAl(repo, accettate));
  const mandate = (result.logWrites ?? []).length;
  if (!fuoriPiano && entrate.length < mandate) schermo.ridisegna();
  if (!fuoriPiano && accettate.length < mandate && result.prompt) dispatch({ type: 'DISMISS_PROMPT' });

  // S2a: registered. No outcome stays on the dose of the gesture.
  if (scriveEsiti) {
    // SENTINEL_RA_PRESA_USCITA -- a presa of a dose that is not in the plan any
    // more: a dose of decision 14, or midnight came while the request was on its
    // way. The row takes the place of the outcome that goes away here, for the
    // rules 2 and 3 of domain/postoDellaDose.js, until the log is read again.
    const presa = result.logWrites.find((l) => l && l.stato === 'presa' && soloLaToccata(chiaveEsito(l)));
    if (presa && !(schermo.adesso().plan ?? []).some((e) => e.key === chiaveGesto)) {
      dispatch({ type: 'PRESA_USCITA', payload: presa });
    }
    esiti.fineVolo(chiaveGesto);
    esiti.rimuovi((result.logWrites || []).filter(Boolean).map((l) => chiaveEsito(l)).filter(soloLaToccata));
  }

  // SENTINEL_QTIRANTE_RACCOLTA_WRITEPATH
  // Q-RINTOCCO-3=A / Q-TIRANTE-3=A. SEATED HERE and not inside the try above:
  // there it would fall into a catch whose rollback takes the gesture out of
  // the plan -- the card would go back to "da prendere" (M1) and a gesture
  // already annotated would look lost (M2).
  // The rollback path needs no collection: the touch commits ledger AND
  // outbox in ONE transaction (SyncRepository :207-215), so if it aborted
  // the queue never moved.
  await raccogliCoda({ dispatch, repo });

  return { ok: true };
}
