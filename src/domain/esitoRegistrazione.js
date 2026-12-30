/**
 * @fileoverview S2a -- the outcome of a registration with the Mini
 * unreachable (decision 1 of 2026-11-12; rules of 2026-12-20). PURE module:
 * no I/O, no clock read. The write path of the guardian and the reread of
 * the triggers classify through the SAME function, so the two can never
 * disagree on what a dose shows.
 *
 * The four outcomes, one per dose (the primary row of each element):
 *   in_corso        the request is on its way (at most W);
 *   non_registrata  CERTAIN: the request never left, or the Mini says so;
 *   rifiutata       the Mini answered NO to this request (a 4xx);
 *   da_verificare   uncertain: the Mini did not answer, or the request may
 *                   still be written by the Mini.
 * A registered dose has NO outcome: the record is removed.
 *
 * Rule 4.1 B of 2026-12-20: a request that LEFT is never concluded "non
 * registrata" while it is open, nor before W + MARGINE from the send, even
 * after a restart. A request that never left is "non registrata" at once.
 *
 * SENTINEL_S2A_ESITO_DOMINIO
 */

export const ESITI = Object.freeze({
  IN_CORSO: 'in_corso',
  NON_REGISTRATA: 'non_registrata',
  RIFIUTATA: 'rifiutata',
  DA_VERIFICARE: 'da_verificare',
});

export const CAUSE = Object.freeze({
  // non_registrata
  OFFLINE: 'offline',
  NON_PARTITA: 'non_partita',
  MINI: 'mini',
  // rifiutata, and non_registrata on a dose the Mini holds closed
  CHIUSA: 'chiusa',
  ASSENTE: 'assente',
  ACCESSO: 'accesso',
  ALTRO: 'altro',
  // da_verificare
  APERTA: 'aperta',
  RETE: 'rete',
});

const STATI_CHIUSI = Object.freeze(['presa', 'saltata', 'sospesa']);
const STATI_APERTI = Object.freeze(['prevista', 'ricalcolata']);
const ESITI_NOTI = Object.freeze(Object.values(ESITI));

/** The key of a dose, the same as the plan entry key (planBuilder). */
export function chiaveEsito(riga) {
  return `${riga.data}-${riga.farmaco_id}-${riga.dose_numero}`;
}

/**
 * S2b, decision 14: the values of a dose an outcome carries from its birth,
 * read from the row of the gesture, so that a dose that leaves the plan can
 * still be registered: planned hour, recalculated hour, gap and recovery.
 * They name the dose, never the gesture: the registration they serve is a NEW
 * gesture with the person's own choice (decision 13). SENTINEL_S2B_VALORI_DOSE
 * @param {object|null|undefined} riga
 */
export function valoriDellaDose(riga) {
  const r = riga && typeof riga === 'object' ? riga : {};
  return {
    ora_prevista: typeof r.ora_prevista === 'string' ? r.ora_prevista : null,
    ora_ricalcolata: typeof r.ora_ricalcolata === 'string' ? r.ora_ricalcolata : null,
    gap_minuti: Number.isFinite(r.gap_minuti) ? r.gap_minuti : 0,
    recupero_minuti: Number.isFinite(r.recupero_minuti) ? r.recupero_minuti : 0,
  };
}

/**
 * What the gesture wanted the Mini to hold for the primary row of an
 * element: a closed state, an open one (an undo), or a recupero total.
 * @param {string|null} op
 * @param {object} riga
 * @returns {{stato: string, recupero_minuti?: number}}
 */
export function bersaglioDi(op, riga) {
  if (op === 'recupero') {
    return { stato: 'ricalcolata', recupero_minuti: riga.recupero_minuti };
  }
  if (STATI_CHIUSI.includes(riga.stato)) return { stato: riga.stato };
  return { stato: 'aperta' };
}

/**
 * True when the Mini's row shows what the gesture wanted.
 * @param {{stato: string, recupero_minuti?: number}} bersaglio
 * @param {object|null} rigaMini  null: the Mini has no row for the dose
 */
export function raggiunto(bersaglio, rigaMini) {
  if (!bersaglio) return false;
  if (bersaglio.stato === 'aperta') {
    return rigaMini == null || STATI_APERTI.includes(rigaMini.stato);
  }
  if (rigaMini == null) return false;
  if (bersaglio.stato === 'ricalcolata' && typeof bersaglio.recupero_minuti === 'number') {
    return rigaMini.stato === 'ricalcolata' && rigaMini.recupero_minuti === bersaglio.recupero_minuti;
  }
  return rigaMini.stato === bersaglio.stato;
}

/** The cause a refusal code names. */
export function causaDelRifiuto(codice) {
  if (codice === 'CONFLICT') return CAUSE.CHIUSA;
  if (codice === 'NOT_FOUND') return CAUSE.ASSENTE;
  if (codice === 'UNAUTHORIZED' || codice === 'FORBIDDEN') return CAUSE.ACCESSO;
  return CAUSE.ALTRO;
}

function conStatoMini(esito, rigaMini) {
  return {
    ...esito,
    stato_mini: rigaMini ? rigaMini.stato : null,
    ora_mini: rigaMini ? (rigaMini.ora_effettiva ?? null) : null,
  };
}

/**
 * Classify an outcome against a reread of the Mini.
 *
 * @param {object} esito  the current record of the dose
 * @param {object} fatti
 * @param {boolean} fatti.risposto  the Mini answered the reread of this dose
 * @param {object|null} [fatti.riga]  the Mini's row, null when absent
 * @param {boolean|null} [fatti.rete]  the probe: true reached, false failed,
 *   null not run
 * @param {boolean} [fatti.aperta]  the request of this dose is still open
 * @param {number} fatti.adessoMs
 * @param {number} fatti.attesaMs  W
 * @param {number} fatti.margineMs  rule 4.1 B
 * @param {number|null} [fatti.ultimaRispostaMs]
 * @param {boolean} [fatti.tailscale]
 * @returns {object|null}  the new record, or null when the dose is registered
 */
export function classificaEsito(esito, fatti) {
  const {
    risposto,
    riga = null,
    rete = null,
    aperta = false,
    adessoMs,
    attesaMs,
    margineMs,
    ultimaRispostaMs = null,
    tailscale = false,
  } = fatti;

  if (risposto) {
    const chiusa = riga != null && STATI_CHIUSI.includes(riga.stato);

    if (esito.esito === ESITI.RIFIUTATA || esito.esito === ESITI.NON_REGISTRATA) {
      // RIFIUTATA: the Mini answered NO to this very request, definitive.
      // NON_REGISTRATA: the request never left, or the conclusion is drawn.
      // A dose the Mini holds closed shows the Mini's state, even when it is
      // the state the gesture wanted: that registration is not this one (the
      // exception of choice 3, 2026-12-20). An open dose keeps the outcome.
      return chiusa
        ? conStatoMini({ ...esito, causa: CAUSE.CHIUSA }, riga)
        : { ...esito };
    }
    // in_corso or da_verificare: the request LEFT. The target reached on the
    // Mini is the registration, whoever wrote it.
    if (raggiunto(esito.bersaglio, riga)) return null;
    const inviata = Number.isFinite(esito.inviata_ms) ? esito.inviata_ms : null;
    const dentroMargine =
      aperta || inviata === null || adessoMs < inviata + attesaMs + margineMs;
    if (dentroMargine) {
      return { ...esito, esito: ESITI.DA_VERIFICARE, causa: CAUSE.APERTA };
    }
    return chiusa
      ? conStatoMini({ ...esito, esito: ESITI.NON_REGISTRATA, causa: CAUSE.CHIUSA }, riga)
      : { ...esito, esito: ESITI.NON_REGISTRATA, causa: CAUSE.MINI };
  }

  // The Mini did not answer the reread.
  if (esito.esito === ESITI.NON_REGISTRATA || esito.esito === ESITI.RIFIUTATA) {
    return { ...esito };
  }
  return {
    ...esito,
    esito: ESITI.DA_VERIFICARE,
    causa: rete === false ? CAUSE.RETE : CAUSE.MINI,
    ultima_risposta_ms: ultimaRispostaMs,
    tailscale: tailscale === true,
  };
}

/**
 * True when the card must NOT be proposed as "da prendere": no PRESA, no
 * Altro, no recupero, no undo. Decision 1 for "da verificare" (any gesture);
 * the rule of choice 3 (2026-12-20) for "non registrata" and "rifiutata" of a
 * presa, except a dose the Mini holds closed, whose card shows the Mini.
 * @param {object|null|undefined} esito
 */
export function bloccaCard(esito) {
  if (!esito || !ESITI_NOTI.includes(esito.esito)) return false;
  if (esito.esito === ESITI.IN_CORSO || esito.esito === ESITI.DA_VERIFICARE) return true;
  if (esito.presa !== true) return false;
  // The card shows the Mini only when the Mini's state is KNOWN: a refusal
  // "already closed" with no reread behind it keeps the card blocked.
  return !(esito.causa === CAUSE.CHIUSA && esito.stato_mini != null);
}

/** "Registra con l'ora" is offered: a blocked presa that is not in flight. */
export function offreRegistraConOra(esito) {
  return (
    bloccaCard(esito) &&
    esito.presa === true &&
    (esito.esito === ESITI.NON_REGISTRATA || esito.esito === ESITI.RIFIUTATA)
  );
}

/** "Ho letto" is offered: an outcome that does not block its card. */
export function offreHoLetto(esito) {
  if (!esito || !ESITI_NOTI.includes(esito.esito)) return false;
  if (esito.esito === ESITI.IN_CORSO || esito.esito === ESITI.DA_VERIFICARE) return false;
  return !bloccaCard(esito);
}

/**
 * The declared presa an outcome holds: itself when it is of a presa, else the
 * one another gesture on the same dose carries with it (`precedente`). null
 * when there is none.
 */
export function presaNellEsito(esito) {
  if (!esito || !ESITI_NOTI.includes(esito.esito)) return null;
  if (esito.presa === true) return esito;
  const p = esito.precedente;
  return p && p.presa === true && ESITI_NOTI.includes(p.esito) ? p : null;
}

/** An outcome of a presa still open: no page reminder, no worker reminder. */
export function presaAperta(esito) {
  return presaNellEsito(esito) !== null;
}

/* ------------------------------------------------------------
 * A gesture on a dose with a declared presa (rule 5 of F1, 2026-12-30).
 * SENTINEL_RA_PRECEDENTE
 *
 * A declared presa that blocks its card is changed only by a gesture on that
 * same dose, and only when the gesture goes through. While the gesture is on
 * its way, or uncertain, its record CARRIES the presa in `precedente`, stored
 * with it: an app closed halfway finds both (M2). If the gesture fails for
 * certain the presa comes back, with the new reason.
 * ------------------------------------------------------------ */

/** The declared presa of a dose that a new gesture must not lose, or null. */
function presaDaPortare(esito) {
  if (!esito || esito.presa !== true || !bloccaCard(esito)) return null;
  const { precedente: _precedente, ...presa } = esito;
  return presa;
}

/** The first record of a gesture, over the record the dose has now. */
export function apriEsito(nuovo, corrente) {
  const precedente = presaDaPortare(corrente);
  return precedente === null ? nuovo : { ...nuovo, precedente };
}

/**
 * The record that follows the one the dose has now. A gesture that is not a
 * presa and failed for certain gives the dose back to the presa it carried; a
 * new presa that failed is the declared presa now, with its own hour.
 */
export function seguiEsito(nuovo, corrente) {
  const { precedente: portato, ...solo } = nuovo;
  const precedente = portato ?? corrente?.precedente;
  if (!precedente) return nuovo;
  const fallito = solo.esito === ESITI.NON_REGISTRATA || solo.esito === ESITI.RIFIUTATA;
  if (!fallito) return { ...solo, precedente };
  if (solo.presa === true) return solo;
  return {
    ...precedente,
    esito: solo.esito,
    causa: solo.causa ?? null,
    stato_mini: solo.stato_mini ?? null,
    ora_mini: solo.ora_mini ?? null,
    quando_ms: solo.quando_ms ?? null,
  };
}

/**
 * The record after a gesture that stopped before anything left (an error of
 * the phone): the presa it carried, as it was, or null when it carried none. A
 * presa found "in corso" is not on its way any more: it is "non registrata".
 */
export function rimettiPrecedente(corrente) {
  const p = corrente?.precedente;
  if (!p) return null;
  return p.esito === ESITI.IN_CORSO ? { ...p, esito: ESITI.NON_REGISTRATA, causa: CAUSE.ALTRO } : p;
}

/**
 * A stored record is trusted only when it carries the facts a card needs.
 * @param {unknown} e
 */
export function esitoValido(e) {
  return (
    e !== null &&
    typeof e === 'object' &&
    typeof e.chiave === 'string' &&
    ESITI_NOTI.includes(e.esito) &&
    Number.isInteger(e.farmaco_id) &&
    typeof e.data === 'string' &&
    Number.isInteger(e.dose_numero)
  );
}
