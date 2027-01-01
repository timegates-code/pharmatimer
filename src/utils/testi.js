/**
 * @fileoverview CS-5.3-bis -- shared copy module for user-facing phrases.
 *
 * Seat ratified by Q-PONTE-5=A. Spec 14.5 p.6 declares deferito 66 ABSORBED
 * into CS-5 and asks that new phrases be born here AND that the existing ones
 * converge into it. This module hosts the NEW phrases only; `src/utils/copy.js`
 * keeps its two feature formatters and its three consumers untouched. That
 * departure from the second half of 14.5 p.6 is deviation s.6.272, emitted in
 * this session -- convergence is a mechanical move across three call sites and
 * belongs to a session that can pin it, not to one that also wires a guardian.
 *
 * PURE module: no imports, no state, NO formatting. It receives facts already
 * resolved to display strings and returns phrases. Date and time formatting
 * stay with the caller, so this module never grows a second formatter beside
 * the ones already living in `src/utils/` -- the defect already on the backlog
 * as "nome copy occupato".
 *
 * Clinical constraints, all measured in Spec 14.5:
 *  - p.7: no jargon, present tense, short sentences, and always state what
 *    happens by itself and what is up to the person -- almost always nothing.
 *  - p.1: the lexicon is "inviare"; sync / coda / retry are banned.
 *  - M3, load-bearing: the dose WAS taken. What did not go through is the
 *    REGISTRATION. No phrase here may say or imply that the dose was not
 *    taken, and `Avevi registrato alle` states the PERSON'S gesture, never
 *    its outcome.
 *
 * SENTINEL_S6272_TESTI
 */

/**
 * Label shown IN PLACE OF the time on a dose whose orario could not be
 * resolved (P3 containment, decisione 1): the profile lacks the anchor, the
 * anchor is unknown, or the offset is not a number. The dose stays visible
 * and inert; the label says what is missing, never a time nobody chose.
 */
export const ORARIO_NON_RISOLVIBILE_ETICHETTA = 'orario non risolvibile';

/** Line 1 -- names what happened, asks nothing. */
export const AVVISO_CONFLITTO_TITOLO =
  'Una registrazione non è andata a buon fine';

/** Line 3 -- explains without naming server, conflict or queue (14.5 p.1). */
export const AVVISO_CONFLITTO_SPIEGAZIONE =
  'Nei dati questa dose risulta già diversa, perciò la registrazione non è stata accolta.';

/** Line 4 -- the "what is up to you: nothing" clause of 14.5 p.7. */
export const AVVISO_CONFLITTO_CHIUSURA =
  'Non devi fare niente adesso. Se vuoi, controlla la dose nella schermata Oggi.';

/** The single button. Q-PONTE-7=A: no action inside the card. */
export const AVVISO_CONFLITTO_AZIONE = 'Ho letto';

/** Line 2 of the degraded card -- states the absence without jargon. */
export const AVVISO_CONFLITTO_FATTI_ASSENTI =
  'I dettagli di questa registrazione non sono disponibili.';

/** Line 4 of the degraded card -- same "nothing is up to you" clause. */
export const AVVISO_CONFLITTO_CHIUSURA_ASSENTI =
  'Non devi fare niente adesso. Se vuoi, controlla le tue dosi nella schermata Oggi.';

/**
 * @param {unknown} v
 * @returns {boolean} true when `v` is a non-blank string.
 */
function testoPresente(v) {
  return typeof v === 'string' && v.trim() !== '';
}

/**
 * Compose the four lines of the conflict card from frozen facts.
 *
 * TOTALITY IS DELIBERATE, and so is its absence: the function returns `null`
 * when any required fact is missing or blank, instead of rendering a sentence
 * with a hole in it. A card reading "undefined, dose undefined" would be M3
 * applied to the surface. The consumer's behaviour on `null` is NOT decided
 * here -- it is matter for the Gate, ratified in P-2.
 *
 * @param {object} [fatti]
 * @param {string} [fatti.farmacoNome]  denormalised at drop time (Q-LETTO-4=A)
 * @param {number} [fatti.doseNumero]   1-based dose index
 * @param {string} [fatti.dataLabel]    already formatted by the caller
 * @param {string} [fatti.oraLabel]     already formatted; the TAP time (M3)
 * @returns {{titolo: string, fatti: string, spiegazione: string,
 *            chiusura: string, azione: string}|null}
 */
export function testoAvvisoConflitto(fatti = {}) {
  const { farmacoNome, doseNumero, dataLabel, oraLabel } = fatti || {};
  if (!testoPresente(farmacoNome)) return null;
  if (!testoPresente(dataLabel)) return null;
  if (!testoPresente(oraLabel)) return null;
  if (!Number.isInteger(doseNumero) || doseNumero < 1) return null;

  return Object.freeze({
    titolo: AVVISO_CONFLITTO_TITOLO,
    fatti: `${farmacoNome}, dose ${doseNumero} del ${dataLabel}. Avevi registrato alle ${oraLabel}.`,
    spiegazione: AVVISO_CONFLITTO_SPIEGAZIONE,
    chiusura: AVVISO_CONFLITTO_CHIUSURA,
    azione: AVVISO_CONFLITTO_AZIONE,
  });
}

/* ============================================================
 * Decisione 2 -- avviso "due dosi molto vicine". The server registered the
 * presa (M3: the dose WAS taken and IS recorded) and measured, in real
 * minutes, that it lies under the minimum interval from another presa of the
 * same farmaco, before or after. The card says the fact, the limit, and that
 * nothing is up to the person now (14.5 p.7); it names no server, no queue.
 * `Presa alle` states the RECORDED time of the dose, not the tap.
 * ------------------------------------------------------------ */

/** Line 1 -- names what happened, asks nothing. */
export const AVVISO_INTERVALLO_TITOLO = 'Due dosi molto vicine';

/** Line 4 -- the registration stands; the only pointer is to the doctor. */
export const AVVISO_INTERVALLO_CHIUSURA =
  'La registrazione è valida e non devi fare niente adesso. Se hai un dubbio, parlane con il medico.';

/** Line 3 of the degraded card -- the fact without its numbers. */
export const AVVISO_INTERVALLO_SPIEGAZIONE_ASSENTE =
  'Due registrazioni di questo farmaco risultano più vicine del limite previsto.';

/**
 * Compose the four lines of the "due dosi molto vicine" card.
 *
 * Same totality rule as testoAvvisoConflitto: `null` when any fact is
 * missing, malformed or blank, never a sentence with a hole in it.
 *
 * @param {object} [fatti]
 * @param {string} [fatti.farmacoNome]
 * @param {number} [fatti.doseNumero]   1-based dose index
 * @param {string} [fatti.dataLabel]    already formatted by the caller
 * @param {string} [fatti.oraLabel]     already formatted; the RECORDED dose time
 * @param {'precedente'|'successiva'} [fatti.lato] on which side the near presa lies
 * @param {string} [fatti.minutiLabel]  already formatted duration to the near presa
 * @param {string} [fatti.minimoLabel]  already formatted minimum interval
 * @returns {{titolo: string, fatti: string, spiegazione: string,
 *            chiusura: string, azione: string}|null}
 */
export function testoAvvisoIntervalloMinimo(fatti = {}) {
  const { farmacoNome, doseNumero, dataLabel, oraLabel, lato, minutiLabel, minimoLabel } =
    fatti || {};
  if (!testoPresente(farmacoNome)) return null;
  if (!testoPresente(dataLabel)) return null;
  if (!testoPresente(oraLabel)) return null;
  if (!testoPresente(minutiLabel)) return null;
  if (!testoPresente(minimoLabel)) return null;
  if (!Number.isInteger(doseNumero) || doseNumero < 1) return null;
  if (lato !== 'precedente' && lato !== 'successiva') return null;

  const relazione =
    lato === 'precedente'
      ? `${minutiLabel} dopo la dose precedente`
      : `${minutiLabel} prima della dose successiva`;

  return Object.freeze({
    titolo: AVVISO_INTERVALLO_TITOLO,
    fatti: `${farmacoNome}, dose ${doseNumero} del ${dataLabel}. Presa alle ${oraLabel}, ${relazione}.`,
    spiegazione: `Per questo farmaco fra due dosi devono passare almeno ${minimoLabel}.`,
    chiusura: AVVISO_INTERVALLO_CHIUSURA,
    azione: AVVISO_CONFLITTO_AZIONE,
  });
}

/**
 * The SAME "due dosi molto vicine" card with the numbers left out, for a
 * record whose details cannot be read back. Never null: the server DID
 * warn, and showing nothing would be a silent discard of the warning.
 *
 * @returns {{titolo: string, fatti: string, spiegazione: string,
 *            chiusura: string, azione: string}}
 */
export function testoAvvisoIntervalloMinimoDegradato() {
  return Object.freeze({
    titolo: AVVISO_INTERVALLO_TITOLO,
    fatti: AVVISO_CONFLITTO_FATTI_ASSENTI,
    spiegazione: AVVISO_INTERVALLO_SPIEGAZIONE_ASSENTE,
    chiusura: AVVISO_INTERVALLO_CHIUSURA,
    azione: AVVISO_CONFLITTO_AZIONE,
  });
}

/**
 * The SAME card with the facts left out, for a record whose facts cannot be
 * read back (Q-TRAMA-4=A).
 *
 * Four lines and one button, exactly like the complete card: Q-LETTO-8=A is
 * neither touched nor amended. This function takes no arguments and NEVER
 * returns null -- that is the point. Its caller has already dropped the
 * gesture, so showing nothing would be a silent discard, which is M2.
 *
 * The facts line says the details are unavailable and NOT that the dose was
 * missed: the dose WAS taken, and what did not go through is the
 * registration.
 *
 * SENTINEL_QTRAMA_DEGRADATO
 *
 * @returns {{titolo: string, fatti: string, spiegazione: string,
 *            chiusura: string, azione: string}}
 */
export function testoAvvisoDegradato() {
  return Object.freeze({
    titolo: AVVISO_CONFLITTO_TITOLO,
    fatti: AVVISO_CONFLITTO_FATTI_ASSENTI,
    spiegazione: AVVISO_CONFLITTO_SPIEGAZIONE,
    chiusura: AVVISO_CONFLITTO_CHIUSURA_ASSENTI,
    azione: AVVISO_CONFLITTO_AZIONE,
  });
}

/* ============================================================
 * Indicatore -- S2a (decisions 1 and 11; texts of decision 8, 2026-12-20).
 * SENTINEL_S2A_INDICATORE_TESTI
 * ------------------------------------------------------------
 * Since S2a nothing is queued and nothing leaves by itself, so the old
 * states "Tutto inviato" / "Da inviare" / "Da controllare" said false
 * things ("si inviano da sole"). The indicator now says two facts only:
 *   - the registrations LEFT on the phone by the previous release, which
 *     never leave by themselves and are listed at the top of Oggi;
 *   - the Mini that did not answer the last request, with the hour of its
 *     last answer.
 * With neither, there is nothing to say and the indicator is absent.
 *
 * THE REFERENT OF THE COUNT LIVES IN THE PHRASE (Q-OBLO-1=A): `N` counts
 * outbox ELEMENTS, one gesture each, and the noun says registrations.
 * PLURAL AGREEMENT is phrase composition, not value formatting.
 * ============================================================ */

/** The facts the indicator can say. The surface imports, never types. */
export const STATI_CODA = Object.freeze({
  RIMASTE: 'rimaste',
  MINI: 'mini',
});

/** Line 2 under the left registrations: what does NOT happen by itself, and where they are. */
export const INDICATORE_RIMASTE_RIGA = 'Non partono da sole: le trovi in cima a Oggi.';

/**
 * @param {number} n
 * @returns {string} `1 registrazione` for one, `N registrazioni` otherwise.
 */
function registrazioni(n) {
  return n === 1 ? '1 registrazione' : `${n} registrazioni`;
}

/** 'HH:MM' of an epoch ms, on the phone's wall clock. */
function oraDi(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 'GG/MM' of an epoch ms, on the phone's wall clock. */
function giornoDi(ms) {
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** The Mini that did not answer, with the hour of its last answer when known. */
export function testoMiniNonRisponde(ultimaRispostaMs) {
  return Number.isFinite(ultimaRispostaMs) && ultimaRispostaMs > 0
    ? `Il Mini non risponde, ultima risposta alle ${oraDi(ultimaRispostaMs)}.`
    : 'Il Mini non risponde.';
}

/**
 * Compose the indicator. TOTAL: `null` when there is nothing to say, never a
 * sentence with a hole in it.
 *
 * @param {object} [arg]
 * @param {number} [arg.rimaste]  elements left on the phone (pending + parked)
 * @param {boolean|null} [arg.senzaCollegamento]  read with STRICT `=== true`
 *   (Q-OGIVA-8=A): `null` means NOT YET KNOWN and says nothing
 * @param {number|null} [arg.ultimaRispostaMs]
 * @returns {{stato: string, etichetta: string, righe: string[]}|null}
 */
export function testoIndicatoreCoda(arg = {}) {
  const { rimaste, senzaCollegamento, ultimaRispostaMs } = arg || {};
  const mini = senzaCollegamento === true ? testoMiniNonRisponde(ultimaRispostaMs) : null;
  if (Number.isInteger(rimaste) && rimaste > 0) {
    return Object.freeze({
      stato: STATI_CODA.RIMASTE,
      etichetta: `Rimaste sul telefono: ${registrazioni(rimaste)}`,
      righe: Object.freeze(mini ? [INDICATORE_RIMASTE_RIGA, mini] : [INDICATORE_RIMASTE_RIGA]),
    });
  }
  if (mini) {
    return Object.freeze({ stato: STATI_CODA.MINI, etichetta: mini, righe: Object.freeze([]) });
  }
  return null;
}

/* ============================================================
 * Esiti della registrazione -- S2a, texts of decision 8 (2026-12-20,
 * table 2.6 of F1, and 4.2 A of the stop of 2026-12-20).
 * SENTINEL_S2A_ESITI_TESTI
 * ------------------------------------------------------------
 * "Non registrata" speaks of the REGISTRATION, never of the dose: the M3
 * clause at the top of this file holds here too. Each phrase says what
 * happens by itself and what is up to the person.
 * ============================================================ */

export const ESITO_IN_CORSO = 'Registrazione in corso\u2026';
export const ESITO_NON_REGISTRATA = 'Non registrata';
export const ESITO_DA_VERIFICARE = 'Da verificare';
export const ESITO_REGISTRA_CON_ORA = "Registra con l'ora";

const RIGA_OFFLINE =
  "Il telefono \u00e8 senza rete e la registrazione non \u00e8 partita. Quando torna la rete, registrala con l'ora in cui l'hai presa.";
const RIGA_MINI_NON_RISULTA =
  "Per il Mini questa dose non risulta registrata. Registrala con l'ora in cui l'hai presa.";
const RIGA_NON_PARTITA = 'La registrazione non \u00e8 partita perch\u00e9 il Mini non rispondeva.';
const RIGA_ASSENTE = 'Il Mini non trova questo farmaco o questa dose.';
const RIGA_ACCESSO = 'Il Mini non riconosce pi\u00f9 questo telefono: serve un nuovo accesso.';
const RIGA_ALTRO = 'Il Mini non ha accettato questa registrazione.';
const RIGA_APERTA =
  'Il Mini non ha ancora risposto a questa registrazione. Non so se \u00e8 arrivata: lo controllo da solo appena risponde. Non serve registrarla di nuovo.';
const RIGA_RETE =
  'Il telefono sembra senza rete. Non so se la registrazione \u00e8 arrivata al Mini: lo controllo da solo appena torna la rete. Non serve registrarla di nuovo.';
const RIGA_TAILSCALE = 'Se usi Tailscale, controlla che sia acceso e autorizzato su questo telefono.';

/* The outcomes of an undo (F1 3.5 of 2026-12-30, point b). Said with the texts
 * of a registration they were false: "registrala con l'ora in cui l'hai presa"
 * to whoever was taking a presa away. SENTINEL_RA_TESTI_ANNULLO */
export const ESITO_ANNULLO_IN_CORSO = 'Annullamento in corso\u2026';
export const ESITO_NON_ANNULLATA = 'Non annullata';
export const ESITO_GIA_ANNULLATA = 'Gi\u00e0 annullata';

const OP_ANNULLO = Object.freeze(['annullaAssunzione', 'annullaUltima']);

const ANNULLO_DA_SOLO = 'lo controllo da solo appena risponde. Non serve rifarlo.';
const RIGA_ANNULLO_APERTA =
  `Il Mini non ha ancora risposto all'annullamento. Non so se \u00e8 arrivato: ${ANNULLO_DA_SOLO}`;
const RIGA_ANNULLO_RETE =
  "Il telefono sembra senza rete. Non so se l'annullamento \u00e8 arrivato al Mini: lo controllo da solo appena torna la rete. Non serve rifarlo.";
const RIGA_ANNULLO_OFFLINE =
  "Il telefono \u00e8 senza rete e l'annullamento non \u00e8 partito. La presa resta registrata: se serve, rifallo quando torna la rete.";
const RIGA_ANNULLO_NON_PARTITO =
  "L'annullamento non \u00e8 partito perch\u00e9 il Mini non rispondeva. La presa resta registrata.";
const RIGA_ANNULLO_ANCORA_PRESA = "Per il Mini la presa \u00e8 ancora registrata. Se serve, rifai l'annullamento.";
const RIGA_ANNULLO_GIA_FATTO = 'Per il Mini questa presa era gi\u00e0 stata annullata.';
const RIGA_ANNULLO_ALTRO = "Il Mini non ha accettato l'annullamento. La presa resta registrata.";

const STATO_MINI = Object.freeze({
  presa: 'gi\u00e0 presa',
  saltata: 'gi\u00e0 segnata come saltata',
  sospesa: 'gi\u00e0 segnata come sospesa',
});

/** 'HH:MM' from an ISO date-time or 'HH:MM', or null. */
function oraDaTesto(valore) {
  if (typeof valore !== 'string') return null;
  const m = /(?:^|T)(\d{2}):(\d{2})/.exec(valore);
  return m === null ? null : `${m[1]}:${m[2]}`;
}

function rigaDaVerificareMini(e) {
  const quando = e.ultima_risposta_ms;
  const base = Number.isFinite(quando) && quando > 0
    ? `Il Mini non risponde (ultima risposta alle ${oraDi(quando)} del ${giornoDi(quando)}). Non so se la registrazione \u00e8 arrivata: lo controllo da solo appena risponde. Non serve registrarla di nuovo.`
    : 'Il Mini non risponde. Non so se la registrazione \u00e8 arrivata: lo controllo da solo appena risponde. Non serve registrarla di nuovo.';
  return e.tailscale === true ? `${base} ${RIGA_TAILSCALE}` : base;
}

function rigaChiusa(e) {
  const stato = STATO_MINI[e.stato_mini];
  if (!stato) return RIGA_ALTRO;
  const ora = e.stato_mini === 'presa' ? oraDaTesto(e.ora_mini) : null;
  return ora ? `Per il Mini questa dose risulta ${stato} alle ${ora}.` : `Per il Mini questa dose risulta ${stato}.`;
}

/** The Mini did not answer an undo, with the hour of its last answer when known. */
function rigaAnnulloMini(e) {
  const quando = e.ultima_risposta_ms;
  const testa = Number.isFinite(quando) && quando > 0
    ? `Il Mini non risponde (ultima risposta alle ${oraDi(quando)} del ${giornoDi(quando)}).`
    : 'Il Mini non risponde.';
  const base = `${testa} Non so se l'annullamento \u00e8 arrivato: ${ANNULLO_DA_SOLO}`;
  return e.tailscale === true ? `${base} ${RIGA_TAILSCALE}` : base;
}

/**
 * The refusal, or the certain failure, of an undo. A dose the Mini holds open
 * was undone already: the 409 of /undo says exactly that, with or without a
 * reread behind it (log_assunzioni.py post_undo).
 */
function testoAnnulloFallito(e) {
  if (e.causa === 'chiusa' && e.stato_mini == null) {
    return Object.freeze({ etichetta: ESITO_GIA_ANNULLATA, riga: RIGA_ANNULLO_GIA_FATTO });
  }
  let riga;
  if (e.causa === 'chiusa') riga = e.stato_mini === 'presa' ? RIGA_ANNULLO_ANCORA_PRESA : rigaChiusa(e);
  else if (e.causa === 'mini') riga = RIGA_ANNULLO_ANCORA_PRESA;
  else if (e.causa === 'offline') riga = RIGA_ANNULLO_OFFLINE;
  else if (e.causa === 'non_partita') riga = RIGA_ANNULLO_NON_PARTITO;
  else if (e.causa === 'assente') riga = RIGA_ASSENTE;
  else if (e.causa === 'accesso') riga = RIGA_ACCESSO;
  else riga = RIGA_ANNULLO_ALTRO;
  return Object.freeze({ etichetta: ESITO_NON_ANNULLATA, riga });
}

function testoEsitoAnnullo(e) {
  if (e.esito === 'in_corso') return Object.freeze({ etichetta: ESITO_ANNULLO_IN_CORSO, riga: null });
  if (e.esito === 'da_verificare') {
    const riga =
      e.causa === 'aperta' ? RIGA_ANNULLO_APERTA : e.causa === 'rete' ? RIGA_ANNULLO_RETE : rigaAnnulloMini(e);
    return Object.freeze({ etichetta: ESITO_DA_VERIFICARE, riga });
  }
  if (e.esito === 'non_registrata' || e.esito === 'rifiutata') return testoAnnulloFallito(e);
  return null;
}

/**
 * The two lines of an outcome, for its card. TOTAL: `null` for a record
 * that is not an outcome.
 * @param {object|null|undefined} e
 * @returns {{etichetta: string, riga: string|null}|null}
 */
export function testoEsitoRegistrazione(e) {
  if (!e || typeof e !== 'object') return null;
  if (OP_ANNULLO.includes(e.op)) return testoEsitoAnnullo(e);
  if (e.esito === 'in_corso') return Object.freeze({ etichetta: ESITO_IN_CORSO, riga: null });
  if (e.esito === 'da_verificare') {
    const riga = e.causa === 'aperta' ? RIGA_APERTA : e.causa === 'rete' ? RIGA_RETE : rigaDaVerificareMini(e);
    return Object.freeze({ etichetta: ESITO_DA_VERIFICARE, riga });
  }
  if (e.esito === 'non_registrata' || e.esito === 'rifiutata') {
    let riga;
    if (e.causa === 'chiusa') riga = rigaChiusa(e);
    else if (e.causa === 'offline') riga = RIGA_OFFLINE;
    else if (e.causa === 'non_partita') riga = RIGA_NON_PARTITA;
    else if (e.causa === 'mini') riga = RIGA_MINI_NON_RISULTA;
    else if (e.causa === 'assente') riga = RIGA_ASSENTE;
    else if (e.causa === 'accesso') riga = RIGA_ACCESSO;
    else riga = RIGA_ALTRO;
    return Object.freeze({ etichetta: ESITO_NON_REGISTRATA, riga });
  }
  return null;
}

/* ------------------------------------------------------------
 * The registrations left on the phone (S2a, choice 4 A and point 2 A).
 * ------------------------------------------------------------ */

export const RIMASTE_INVIA = 'Invia adesso';
export const RIMASTE_ELIMINA = 'Elimina';
export const RIMASTE_CONFERMA_TITOLO = 'Eliminare questa registrazione?';
export const RIMASTE_NON_SI_INVIA =
  'Non si invia: un annullamento rimasto potrebbe togliere una registrazione pi\u00f9 recente. Se serve, rifallo dalla card.';
export const RIMASTE_CAMBIATA = 'Non inviata: per il Mini questa dose \u00e8 cambiata dopo.';

// S2b, rilievo 5 of S2 (T9 of 2026-12-26): the line of a left registration
// that is not sent names its own gesture. SENTINEL_S2B_RILIEVO_5
const NON_SI_INVIA_PER_GESTO = Object.freeze({
  ripristina:
    'Non si invia: un ripristino rimasto potrebbe togliere una registrazione pi\u00f9 recente. Se serve, rifallo dalla card.',
  recupero:
    'Non si invia: un recupero rimasto potrebbe spostare una dose cambiata dopo. Se serve, rifallo dalla card.',
});

/** Why a left registration is not sent, by its gesture: an undo otherwise. */
export function testoNonSiInvia(op) {
  return NON_SI_INVIA_PER_GESTO[op] ?? RIMASTE_NON_SI_INVIA;
}

export const RIMASTE_ESITO_RIMASTA =
  "Registrata sul Mini. Resta qui perch\u00e9 l'avviso sulle due dosi vicine non si \u00e8 potuto salvare: puoi eliminarla.";
export const RIMASTE_ESITO_ERRORE =
  'Non \u00e8 partita: il telefono non \u00e8 riuscito a prepararla. Puoi riprovare.';

const GESTI = Object.freeze({
  presa: 'presa',
  salta: 'saltata',
  sospendi: 'sospesa',
  recupero: 'recupero',
  ripristina: 'ripristino',
  annullaUltima: 'annullamento',
  annullaAssunzione: 'annullamento',
});

/**
 * The facts line of one left registration. TOTAL: `null` when a fact is
 * missing, never a line with a hole in it.
 * @param {{farmacoNome?: string, doseNumero?: number, dataLabel?: string, op?: string, oraLabel?: string}} f
 */
export function testoRimasta(f = {}) {
  const { farmacoNome, doseNumero, dataLabel, op, oraLabel } = f || {};
  const gesto = GESTI[op];
  if (!testoPresente(farmacoNome) || !testoPresente(dataLabel) || !testoPresente(oraLabel)) return null;
  if (!Number.isInteger(doseNumero) || doseNumero < 1 || !gesto) return null;
  return `${farmacoNome}, dose ${doseNumero} del ${dataLabel}: ${gesto} alle ${oraLabel}`;
}

/** The confirmation of "Elimina" for a presa, with its frozen time. */
export function testoConfermaEliminaPresa({ oraLabel, dataLabel } = {}) {
  if (!testoPresente(oraLabel) || !testoPresente(dataLabel)) return null;
  return `La presa delle ${oraLabel} del ${dataLabel} non sar\u00e0 registrata sul Mini.`;
}

/** The line a left registration shows after "Invia adesso". */
export function testoEsitoRimasta(r) {
  if (!r || typeof r !== 'object') return null;
  if (r.esito === 'non_inviata' && r.motivo === 'cambiata') return RIMASTE_CAMBIATA;
  if (r.esito === 'non_inviata' && r.motivo === 'chiusa') {
    const stato = STATO_MINI[r.stato_mini];
    if (!stato) return RIMASTE_CAMBIATA;
    const ora = r.stato_mini === 'presa' ? oraDaTesto(r.ora_mini) : null;
    return ora
      ? `Non inviata: per il Mini questa dose risulta ${stato} alle ${ora}.`
      : `Non inviata: per il Mini questa dose risulta ${stato}.`;
  }
  if (r.esito === 'non_risponde') return testoMiniNonRisponde(r.ultimaRispostaMs);
  if (r.esito === 'non_inviabile') return RIMASTE_NON_SI_INVIA;
  if (r.esito === 'rifiutata') return RIGA_ALTRO;
  if (r.esito === 'rimasta') return RIMASTE_ESITO_RIMASTA;
  if (r.esito === 'errore') return RIMASTE_ESITO_ERRORE;
  return null;
}

/* ============================================================
 * S2b -- condition 5, the clock, the copy, the outcomes out of the plan
 * (texts of F1 of 2026-12-26 and of the answers of the same day).
 * SENTINEL_S2B_TESTI
 * ------------------------------------------------------------
 * "Nessuna registrazione" and "non registrata" speak of the REGISTRATION,
 * never of the dose: the M3 clause at the top of this file holds here too.
 * ============================================================ */

/** The label of a dose past T + n with no registration (approved 2026-12-20). */
export const DA_REGISTRARE_ETICHETTA = 'Nessuna registrazione';
/** T1: the line under it. */
export const DA_REGISTRARE_RIGA =
  "Se l'hai presa, registra il giorno e l'ora. Se no, scegli saltata o sospesa.";
/** T2: the door of a dose to register, that opens its three choices. */
export const DA_REGISTRARE_AZIONE = 'Registra';
/** T3: the section at the top of Oggi. */
export const DA_REGISTRARE_TITOLO = 'Da registrare';

/** T4: the clock. */
export const OROLOGIO_DOMANDA = "Quando l'hai presa?";
export const OROLOGIO_ORA = 'Ora';
export const OROLOGIO_MINUTI = 'Minuti';
export const OROLOGIO_NON_SCELTA = '--';
export const OROLOGIO_INCOMPLETO = "Scegli il giorno, l'ora e i minuti.";
export const OROLOGIO_FUTURA = "Quest'ora non \u00e8 ancora arrivata: scegline una gi\u00e0 passata.";
export const OROLOGIO_CONFERMA = 'Registra assunzione';
export const OROLOGIO_INDIETRO = 'Indietro';

/** 'GG/MM' of a 'YYYY-MM-DD', or null. */
function giornoMeseDi(dateStr) {
  const m = typeof dateStr === 'string' ? /^\d{4}-(\d{2})-(\d{2})$/.exec(dateStr) : null;
  return m ? `${m[2]}/${m[1]}` : null;
}

/**
 * T4: the label of a day button. `tipo` is 'ieri', 'oggi' or 'altro' (the day
 * of the tap of a presa "non registrata", before yesterday).
 */
export function testoGiornoOrologio(tipo, dateStr) {
  const gm = giornoMeseDi(dateStr);
  if (gm === null) return null;
  if (tipo === 'ieri') return `Ieri ${gm}`;
  if (tipo === 'oggi') return `Oggi ${gm}`;
  return gm;
}

/** T4: the line that says the chosen moment, in place of the hint. */
export function testoSceltaOrologio(tipo, dateStr, hhmm) {
  const gm = giornoMeseDi(dateStr);
  if (gm === null || typeof hhmm !== 'string' || hhmm === '') return null;
  if (tipo === 'ieri') return `Presa ieri ${gm} alle ${hhmm}.`;
  if (tipo === 'oggi') return `Presa oggi ${gm} alle ${hhmm}.`;
  return `Presa il ${gm} alle ${hhmm}.`;
}

/** T5: the outcomes of the doses that left the plan. */
export const FUORI_PIANO_TITOLO = 'Registrazioni da chiarire';

/** T5: the facts line of one of them. TOTAL: null when a fact is missing. */
export function testoFattiFuoriPiano({ farmacoNome, doseNumero, data } = {}) {
  const gm = giornoMeseDi(data);
  if (!testoPresente(farmacoNome) || gm === null) return null;
  if (!Number.isInteger(doseNumero) || doseNumero < 1) return null;
  return `${farmacoNome}, dose ${doseNumero} del ${gm}`;
}

/** The band of the copy (approved 2026-12-20; T6 without its age). */
export const COPIA_TITOLO = 'Il Mini non risponde';
const COPIA_PARTONO = 'Le registrazioni partono solo quando il Mini risponde.';

export function testoFasciaCopia(etaMs) {
  return Number.isFinite(etaMs) && etaMs > 0
    ? `Vedi la copia del telefono delle ${oraDi(etaMs)} del ${giornoDi(etaMs)}. ${COPIA_PARTONO}`
    : `Vedi la copia del telefono. ${COPIA_PARTONO}`;
}

/** The label of a dose of the copy (decision 19; T7 without its age). */
export function testoEtichettaCopia(etaMs) {
  return Number.isFinite(etaMs) && etaMs > 0 ? `Copia delle ${oraDi(etaMs)}` : 'Copia del telefono';
}

/** T8: the refused undo. */
export const ANNULLAMENTO_RIFIUTATO_TITOLO = 'Impossibile annullare';
const ANNULLAMENTO_MOTIVI = Object.freeze({
  tornerebbe_da_prendere: 'La dose successiva tornerebbe da prendere.',
  non_piu_da_prendere: 'La dose successiva non sarebbe pi\u00f9 da prendere.',
});

/**
 * T8, whole: title, reason, and from when the undo is admitted -- with the
 * date when that is another day than the refusal.
 * @param {{motivo?: string, dalleMs?: number, adessoMs?: number}|null|undefined} d
 * @returns {{titolo: string, riga: string, dalle: string}|null}
 */
export function testoAnnullamentoRifiutato(d) {
  const riga = d ? ANNULLAMENTO_MOTIVI[d.motivo] : undefined;
  if (!riga || !Number.isFinite(d.dalleMs)) return null;
  const altroGiorno =
    Number.isFinite(d.adessoMs) && giornoDi(d.dalleMs) !== giornoDi(d.adessoMs);
  const quando = altroGiorno ? `${oraDi(d.dalleMs)} del ${giornoDi(d.dalleMs)}` : oraDi(d.dalleMs);
  return Object.freeze({
    titolo: ANNULLAMENTO_RIFIUTATO_TITOLO,
    riga,
    dalle: `Puoi annullare dalle ${quando}.`,
  });
}

/* ============================================================
 * Registrare e annullare una dose -- decisions 7, 8 and 10 of 2026-12-30, the
 * texts of F1 section 3 with form A, choice 2 A and the change f.
 * SENTINEL_RA_TESTI
 * ------------------------------------------------------------
 * Plain words, with the day and the hour. `tipo` is the caller's name for the
 * day (utils/uiState.js tipoGiorno).
 * ============================================================ */

/** Under the check of every dose taken: it opens the sheet, it undoes nothing. */
export const PRESA_ETICHETTA = 'Presa';
/** The body of the card of a dose taken, for a screen reader. */
export const PRESA_APRI = 'Apri la dose presa';

/** The sheet of a dose taken: its two buttons, and where the dose goes. */
export const FOGLIO_CONFERMO = 'Confermo presa';
export const FOGLIO_TOGLI = 'Togli la registrazione';
export const FOGLIO_CHIUDI = 'Chiudi';
const FOGLIO_DOVE = Object.freeze({
  da_prendere: 'La dose torna da prendere.',
  da_registrare: 'La dose torna in \u00abDa registrare\u00bb, in cima a Oggi.',
});

export function testoDoveTorna(dove) {
  return FOGLIO_DOVE[dove] ?? FOGLIO_DOVE.da_prendere;
}

/** 'di oggi 30/12', 'di ieri 29/12', 'di domani 31/12', or 'del 28/12'. */
function diQuelGiorno(tipo, dateStr) {
  const gm = giornoMeseDi(dateStr);
  if (gm === null) return null;
  return tipo === 'oggi' || tipo === 'ieri' || tipo === 'domani' ? `di ${tipo} ${gm}` : `del ${gm}`;
}

/** 'Dose delle 08:00 di oggi 30/12'. Without an hour or a day, null. */
export function testoDoseDelFoglio({ hhmm, tipo, dateStr } = {}) {
  const giorno = diQuelGiorno(tipo, dateStr);
  return testoPresente(hhmm) && giorno !== null ? `Dose delle ${hhmm} ${giorno}` : null;
}

/** 'GG/MM' under the check, for a dose taken on another day than its card's. */
export function testoGiornoPresa(dateStr) {
  return giornoMeseDi(dateStr);
}

/**
 * Why a card has no PRESA: the dose it comes after, with its day when it is not
 * the day of the card.
 */
export function testoVieneDopo({ hhmm, altroGiorno = false, tipo, dateStr } = {}) {
  if (!testoPresente(hhmm)) return null;
  const giorno = altroGiorno ? diQuelGiorno(tipo, dateStr) : null;
  return giorno === null ? `Viene dopo la dose delle ${hhmm}.` : `Viene dopo la dose delle ${hhmm} ${giorno}.`;
}

/** The first tap on the PRESA of another dose, come under the finger. */
export function testoToccoRipetuto(farmacoNome) {
  const nome = testoPresente(farmacoNome) ? farmacoNome : 'il farmaco';
  return `Tocco ripetuto: ${nome} non \u00e8 stato registrato. Se l'hai preso, tocca di nuovo PRESA.`;
}

/* ============================================================
 * Salvare un farmaco -- cause 4, decision 3 of 2026-12-31, the texts of F1
 * section 5 and point l of its answer.
 * SENTINEL_FO_TESTI_SALVA
 * ------------------------------------------------------------
 * After "Salva" the form says one of three things, never a false one: saved,
 * not saved, not known. "Riprova" never appears for a farmaco that may already
 * be written.
 * ============================================================ */

export const SALVA_AZIONE = 'Salva';
export const SALVA_IN_CORSO = 'Salvo...';
export const ELIMINA_AZIONE = 'Elimina';
export const ELIMINA_IN_CORSO = 'Elimino...';
export const FARMACO_SENZA_ORARI = 'Senza orari: non compare in Oggi. Toccalo per completarlo.';

/** The strip after a save that went through. */
export function testoModificaSalvata(nome) {
  return `${testoPresente(nome) ? nome : 'Farmaco'}: modifica salvata.`;
}

const NON_SI_SA_SALVATO =
  'Non so se \u00e8 stato salvato: il Mini non ha risposto. I dati sono ancora qui. Se tocchi di nuovo Salva non nasce un secondo farmaco.';
const NON_SI_SA_E_SENZA_RETE =
  'Non so se \u00e8 stato salvato: il Mini non ha risposto, e adesso il telefono non \u00e8 in rete. Controlla la connessione, poi tocca Salva: non nasce un secondo farmaco.';
const ORARI_NON_CONFERMATI =
  'Il farmaco \u00e8 sul Mini, i suoi orari no. Tocca di nuovo Salva per mandarli.';
const NON_SI_SA_ELIMINATO =
  'Non so se \u00e8 stato eliminato: il Mini non ha risposto. Puoi toccare di nuovo Elimina: se era gi\u00e0 eliminato non cambia niente.';
const ACCESSO_PERSO = 'Il Mini non riconosce pi\u00f9 questo telefono: serve un nuovo accesso.';

/** The reason the Mini gives, without the path of the field a 422 puts before it. */
function motivoDelMini(motivo) {
  if (!testoPresente(motivo)) return null;
  const pulito = motivo.replace(/^body(?:\.\w+)*:\s*/, '').replace(/^Value error,\s*/, '').trim();
  return pulito === '' ? null : pulito;
}

/**
 * Why a change of hours, or of profile, did not leave: what to do, with the button
 * of the form. SENTINEL_FO_NON_PARTITO
 */
const NON_PARTITO = Object.freeze({
  memoria: "Il telefono non riesce a ricordare gli orari di oggi. Libera un po' di spazio, poi tocca di nuovo ",
  calcolo: "L'app non riesce a calcolare gli orari di oggi con questi dati: controlla le ore e i giorni, poi tocca di nuovo ",
  telefono: "Il telefono non riesce a scrivere i dati. Libera un po' di spazio, poi tocca di nuovo ",
});

/** What the form of a profile says when "Attiva", or "Salva", did not go through. */
export function testoProfiloNonRiuscito({ azione, causa } = {}) {
  const fatto = azione === 'Attiva' ? 'Non attivato.' : 'Non salvato.';
  return `${fatto} ${NON_PARTITO[causa] ?? NON_PARTITO.telefono}${azione}.`;
}

/**
 * What the form says after a "Salva" that is not confirmed.
 * @param {{esito?: string, causa?: string|null, motivo?: string|null}} fatti
 */
export function testoSalvaNonRiuscito({ esito, causa, motivo } = {}) {
  // This "Salva" did not leave; an earlier one of the same form may be written.
  if (causa === 'memoria' || causa === 'calcolo') {
    return `${esito === 'non_si_sa' ? '' : 'Non salvato. '}${NON_PARTITO[causa]}Salva.`;
  }
  if (esito === 'non_si_sa' && causa === 'offline') return NON_SI_SA_E_SENZA_RETE;
  if (esito === 'non_si_sa') return NON_SI_SA_SALVATO;
  if (esito === 'orari_non_confermati') return ORARI_NON_CONFERMATI;
  if (causa === 'offline') {
    return 'Non salvato. Il telefono non \u00e8 in rete: controlla la connessione, poi tocca Salva.';
  }
  if (causa === 'assente') return 'Non salvato. Questo farmaco non \u00e8 pi\u00f9 sul Mini: \u00e8 stato eliminato.';
  if (causa === 'accesso') return `Non salvato. ${ACCESSO_PERSO}`;
  if (causa === 'rifiuto') {
    const perche = motivoDelMini(motivo);
    return perche
      ? `Non salvato. Il Mini non ha accettato i dati: ${perche}`
      : 'Non salvato. Il Mini non ha accettato i dati.';
  }
  return "Non salvato. Il telefono non riesce a scrivere i dati. Libera un po' di spazio, poi tocca di nuovo Salva.";
}

/* ------------------------------------------------------------
 * The form of a farmaco -- cause 14, decisions 4, 5, 6 and 8 of 2026-12-31, the texts
 * of F1 section 5. SENTINEL_FO_TESTI_SCHEDA
 * ------------------------------------------------------------ */

/** 'a', 'a e b', 'a, b e c'. */
function elenca(cose) {
  return cose.length < 2 ? String(cose[0] ?? '') : `${cose.slice(0, -1).join(', ')} e ${cose.at(-1)}`;
}

const MOTIVI_SALVA = Object.freeze({
  quante_dosi: () => 'Scrivi quante dosi al giorno: un numero intero, da 1 in su.',
  ora_manca: ({ dosi }) => (
    dosi.length === 1 ? `Manca l'ora della dose ${dosi[0]}.` : `Manca l'ora delle dosi ${elenca(dosi)}.`
  ),
  scarto_manca: ({ dosi }) => `Dose ${dosi[0]}: in \u00abOffset (min)\u00bb scrivi i minuti, oppure 0.`,
  stessa_ora: ({ dosi, ora }) => (
    `Le dosi ${elenca(dosi)} sono alla stessa ora, le ${ora}: cambiane ${dosi.length === 2 ? 'una' : dosi.length - 1}.`
  ),
  inizio_manca: () => "Manca la data d'inizio.",
  inizio_passato: ({ il }) => `L'inizio \u00e8 ${il}, che \u00e8 gi\u00e0 passato: scegli un altro giorno.`,
  fine_prima: () => "La data di fine viene prima dell'inizio: cambiane una.",
  intervallo_ore: () => 'Scegli ogni quante ore va preso.',
  intervallo_giorni: () => 'Scrivi ogni quanti giorni va preso: un numero da 2 a 41.',
  minimo: () => "Il limite minimo deve essere pi\u00f9 corto dell'intervallo.",
  // The form has an "Annulla" of its own right under this line.
  guida: () => "Stai aggiungendo un giorno: tocca \u00abVa bene\u00bb per metterlo nell'elenco, o \u00abAnnulla\u00bb nella guida.",
  date_nessuna: () => 'Scegli almeno un giorno, con la sua ora.',
  riga_vuota: () => "C'\u00e8 una riga senza giorno e senza ora: completala, o toglila.",
  data_senza_ora: ({ del }) => `Manca l'ora ${del}.`,
  ora_senza_data: ({ ora }) => `Manca il giorno della dose delle ${ora}.`,
  data_doppia: ({ il, ora }) => `${maiuscola(il)} la dose delle ${ora} c'\u00e8 due volte: togline una.`,
  data_passata: ({ il }) => `${maiuscola(il)} \u00e8 gi\u00e0 passato: scegli un altro giorno.`,
  troppe_date: () => 'I giorni sono pi\u00f9 di 30: togline qualcuno.',
});

const maiuscola = (testo) => `${testo[0].toUpperCase()}${testo.slice(1)}`;

/**
 * Why "Salva" is off (utils/uiState.js fattiMotivoSalva). Null for the fields with the
 * asterisk: the form writes that line itself, with the asterisk in its color.
 */
export function testoMotivoSalva(fatti) {
  return MOTIVI_SALVA[fatti.tipo]?.(fatti) ?? null;
}

/** The day the guide is about to put in the list. `il`: 'il 13 gennaio'. */
export function testoRiepilogoGiorno(il, ore) {
  return `${maiuscola(il)}: ${ore.join(', ')}. Va bene?`;
}

const STATO_ALTRA = Object.freeze({
  presa: 'gi\u00e0 registrata',
  saltata: 'segnata saltata',
  sospesa: 'segnata sospesa',
  da_chiarire: 'che ha una registrazione da chiarire',
});

/**
 * A specific date that will not be in Oggi once saved, said before (choice 4 A and point
 * f of the answer to F1). To have both, the other date goes back in the list: always
 * enough, since 2027-01-01.
 * @param {{delGiorno: string, ora: string, perche: 'passata'|'vicina'|'stessa', vicina: string|null,
 *   altra: {delGiorno: string, ora: string, stessoGiorno: boolean, stato: string|null}|null}} f
 *   (utils/uiState.js fattiDataMancante)
 */
export function testoDataMancante({ delGiorno, ora, perche, vicina, altra }) {
  const testa = `La dose ${delGiorno} delle ${ora} non comparir\u00e0:`;
  if (perche !== 'stessa') {
    const motivo = perche === 'vicina' ? `\u00e8 troppo vicina a quella delle ${vicina}` : 'la sua ora \u00e8 gi\u00e0 passata';
    return `${testa} ${motivo}.${altra ? ` Resta quella ${altra.delGiorno} delle ${altra.ora}.` : ''}`;
  }
  const stessa = `${testa} \u00e8 la stessa di quella ${altra.delGiorno} delle ${altra.ora}, ${STATO_ALTRA[altra.stato] ?? 'gi\u00e0 passata'}.`;
  const lei = `quella ${altra.stessoGiorno ? '' : `${altra.delGiorno} `}delle ${altra.ora}`;
  return `${stessa} Se invece \u00e8 un'altra dose, rimetti nell'elenco anche ${lei}.`;
}

/** Under the start of a therapy moved back (1c). */
export const INIZIO_INDIETRO = 'Le dosi gi\u00e0 passate non compaiono: si parte dalla prossima.';

/** How the last "Salva" of a form still open ended, once the list has said it. */
export function testoSuoEsito(record) {
  return record?.stato === 'da_rifare'
    ? 'Non \u00e8 stato salvato. I dati sono ancora qui: tocca di nuovo Salva.'
    : testoSalvataggioIncerto(record);
}

/** After the name of the farmaco, in the window of "Elimina". */
export const ELIMINA_CHE_COSA = 'Le sue dosi spariscono da Oggi. Quello che hai registrato resta sul Mini.';
export const FINE_PASSATA_TITOLO = 'Data di fine gi\u00e0 passata';
/** The window of an end date already past. `il`: 'il 30 dicembre'. */
export function testoFinePassata(il) {
  return `La terapia finisce ${il}, che \u00e8 gi\u00e0 passato. Le dosi dei giorni dopo spariscono da Oggi. Quello che hai registrato resta sul Mini.`;
}

/**
 * What a window that makes doses go away says of the ones not registered (decision 8)
 * and of the prese still open (point i of the answer to F1).
 * @param {{nonRegistrate: Array<{il: string, del: string}>, daChiarire: Array<{il: string, del: string}>}} dosi
 *   (utils/uiState.js quandoDose)
 * @param {boolean} elimina after "Elimina" the Mini takes nothing more of this farmaco
 * @returns {string[]}
 */
export function testiDaChiuderePrima({ nonRegistrate, daChiarire }, elimina) {
  const righe = [];
  if (nonRegistrate.length === 1) {
    righe.push(`La dose ${nonRegistrate[0].del} non \u00e8 registrata. Se l'hai presa, registrala prima.`);
  } else if (nonRegistrate.length > 1) {
    righe.push(`Non sono registrate: ${elenca(nonRegistrate.map((d) => d.il))}. Se le hai prese, registrale prima.`);
  }
  const quali = elenca(daChiarire.map((d) => d.del));
  const dopo = (la) => (elimina ? ` Dopo \u00abElimina\u00bb il Mini non ${la} accetta pi\u00f9.` : '');
  if (daChiarire.length === 1) {
    righe.push(`La presa ${quali} \u00e8 ancora da chiarire: chiudila prima, in Oggi.${dopo('la')}`);
  } else if (daChiarire.length > 1) {
    righe.push(`Le prese ${quali} sono ancora da chiarire: chiudile prima, in Oggi.${dopo('le')}`);
  }
  return righe;
}

/**
 * What the window says after an "Elimina" that is not confirmed. Offline it does
 * not say "Non eliminato": an earlier tap, with no answer, may have done it.
 */
export function testoEliminaNonRiuscito({ esito, causa, motivo } = {}) {
  if (esito === 'non_si_sa') return NON_SI_SA_ELIMINATO;
  if (causa === 'offline') {
    return 'Il telefono non \u00e8 in rete: controlla la connessione, poi tocca di nuovo Elimina.';
  }
  if (causa === 'accesso') return `Non eliminato. ${ACCESSO_PERSO}`;
  if (causa === 'rifiuto') {
    const perche = motivoDelMini(motivo);
    return perche ? `Non eliminato. Il Mini non lo ha accettato: ${perche}` : 'Non eliminato. Il Mini non lo ha accettato.';
  }
  return "Non eliminato. Il telefono non riesce a scrivere i dati. Libera un po' di spazio, poi tocca di nuovo Elimina.";
}

/**
 * The line of the list for a save whose outcome was not known. TOTAL: null for a
 * record that is not one.
 * @param {{nome?: string, stato?: string, farmaco_id?: number|null}|null|undefined} r
 */
export function testoSalvataggioIncerto(r) {
  if (!r || !testoPresente(r.nome)) return null;
  const nuovo = r.farmaco_id == null;
  if (r.stato === 'attesa') {
    return nuovo
      ? `Non so ancora se ${r.nome} \u00e8 stato salvato. Rileggo l'elenco appena il Mini risponde.`
      : `Non so ancora se le modifiche a ${r.nome} sono state salvate. Rileggo l'elenco appena il Mini risponde.`;
  }
  if (r.stato === 'salvato') {
    return nuovo ? `${r.nome} \u00e8 stato salvato.` : `Le modifiche a ${r.nome} sono state salvate.`;
  }
  if (r.stato === 'da_rifare') {
    return nuovo
      ? `${r.nome} non \u00e8 stato salvato: va aggiunto di nuovo.`
      : `Le modifiche a ${r.nome} non sono state salvate: vanno rifatte.`;
  }
  if (r.stato === 'assente') {
    return `${r.nome} non \u00e8 pi\u00f9 nell'elenco: le modifiche non sono state salvate.`;
  }
  return null;
}

/* ============================================================
 * Cambiare orari o profilo -- cause 7, decision 7 of 2026-12-31, the texts of F1
 * section 5; decision 2 of the same evening for "Attiva"; the title and the lines of a day
 * after today, decision 4 and prompt of 2027-01-01.
 * SENTINEL_FO_TESTI_CAMBIO
 * ------------------------------------------------------------
 * The sheet says only what, from today on, does not follow the new hours: what stays,
 * what is not there, and from when the new hour is worth. The caller resolves the days
 * (utils/uiState.js fattiRigaCambio).
 * ============================================================ */

export const FOGLIO_ORARI_TITOLO = 'Da quando valgono gli orari nuovi';
export const FOGLIO_ORARI_CHIUDI = 'Ho capito';

export const ATTIVA_AZIONE = 'Attiva';
export const ATTIVA_IN_CORSO = 'Attivo...';
/** Under "Attiva", off, in the form of a profile with changes not saved. */
export const ATTIVA_PRIMA_SALVA = 'Hai cambiato questo profilo. Prima tocca Salva, poi attivalo.';

const REGISTRATA = Object.freeze({
  saltata: '\u00e8 saltata',
  sospesa: '\u00e8 sospesa',
  da_chiarire: 'ha una registrazione da chiarire',
});

/**
 * One line of the sheet. TOTAL: null for a line it does not know.
 * @param {{tipo: string, ora: string|null, oggi: boolean, giorno: string, davanti: boolean,
 *          delGiorno: string|null, stato: string|null, presaAlle: string|null, nuovaOra: string|null,
 *          nuovoGiorno: string|null, manca: boolean, perche: string|null, vicinaOra: string|null,
 *          dal: string|null}} f
 *   `giorno` the day of the line, 'domani'; `nuovoGiorno` only when it is not the day of the
 *   dose; `dal` as 'da domani'
 */
export function testoRigaCambio(f) {
  const poi = f.dal ? ` D${f.dal.slice(1)} alle ${f.nuovaOra}.` : '';
  const nessunAltra = `${f.nuovoGiorno ? `${f.nuovoGiorno} ` : ''}alle ${f.nuovaOra} non ce n'\u00e8 un'altra.${poi}`;
  if (f.tipo === 'resta') {
    // SENTINEL_QV_TESTI_DOMANI -- a day after today: at the new hour there is one already, or
    // it begins another day.
    if (!f.oggi && !f.manca) return `${maiuscola(f.giorno)} c'\u00e8 ancora quella delle ${f.ora}.`;
    if (!f.oggi && !(f.davanti && f.dal)) return `Quella ${f.delGiorno} resta alle ${f.ora}: ${nessunAltra}`;
    // With a day when the new hour begins, it is that sentence that says it.
    const resta = `${maiuscola(f.giorno)} resta alle ${f.ora}`;
    return f.manca && !f.dal ? `${resta}: ${nessunAltra}` : `${resta}.${poi}`;
  }
  if (f.tipo === 'registrata') {
    return REGISTRATA[f.stato]
      ? `Quella ${f.delGiorno} delle ${f.ora} ${REGISTRATA[f.stato]}: ${nessunAltra}`
      : `Quella ${f.delGiorno} \u00e8 registrata alle ${f.presaAlle ?? f.ora}: ${nessunAltra}`;
  }
  if (f.tipo === 'tolta') return `Quella ${f.delGiorno} delle ${f.ora} non \u00e8 registrata: \u00e8 in \u00abDa registrare\u00bb.`;
  if (f.tipo === 'aggiunta') {
    const perche = f.perche === 'passata' ? 'la sua ora \u00e8 gi\u00e0 passata' : `\u00e8 troppo vicina a quella delle ${f.vicinaOra}`;
    return f.dal
      ? `Quella delle ${f.nuovaOra} comincia ${f.dal.slice(3)}: ${f.giorno} ${perche}.`
      : `Quella delle ${f.nuovaOra} ${f.giorno} non c'\u00e8: ${perche}.`;
  }
  return null;
}

/* ============================================================
 * Stato del canale dei promemoria ad app chiusa -- passo 4 del client
 * (STATO_CORRENTE.md, "Il commit B del client"). La decisione e di
 * domain/statoCanale.js; qui solo come lo si dice.
 * ------------------------------------------------------------
 * THE WORD SAYS WHAT IS KNOWN (Roberto, 2026-10-01). "non attivi" when we
 * know the reminders will not arrive, "non verificati" only when we do not
 * know, "non aggiornati" when the server keeps the calendar it had. A word
 * that hedges where the fact is known, or asserts where it is not, is read
 * wrong by the person who relies on it.
 *
 * A 201 IS "accettato", NEVER "consegnato" (decision 2): the push service
 * accepting a message proves nothing about the phone (S11).
 *
 * The times are the phone's local wall clock of the server's instants.
 * ============================================================ */

export const CANALE_TITOLO = 'Promemoria ad app chiusa';
const CANALE_TOCCA = 'Tocca per verificare.';

function oraLocale(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function giornoOraLocale(ms) {
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${oraLocale(ms)}`;
}

const conOra = (dalleMs) => Number.isFinite(dalleMs);

/**
 * The head line of the state, for Impostazioni and for the line of Oggi.
 * @param {{esito: string, dalleMs: number|null}|null} valutazione
 * @returns {string|null}
 */
export function testoStatoCanale(valutazione) {
  if (valutazione == null) return null;
  const { esito, dalleMs } = valutazione;
  if (esito === 'attivi') {
    return conOra(dalleMs)
      ? `${CANALE_TITOLO} attivi, ultima verifica alle ${oraLocale(dalleMs)}.`
      : `${CANALE_TITOLO} attivi.`;
  }
  if (esito === 'non_attivi') return `${CANALE_TITOLO} non attivi.`;
  if (esito === 'non_verificati') {
    return conOra(dalleMs)
      ? `${CANALE_TITOLO} non verificati dalle ${oraLocale(dalleMs)}.`
      : `${CANALE_TITOLO} non verificati.`;
  }
  if (esito === 'non_aggiornati') {
    return conOra(dalleMs)
      ? `${CANALE_TITOLO} non aggiornati dalle ${oraLocale(dalleMs)}.`
      : `${CANALE_TITOLO} non aggiornati.`;
  }
  return null;
}

/**
 * The single line of Oggi: shown only when the state is not OK.
 * @returns {string|null}
 */
export function testoRigaCanale(valutazione) {
  if (valutazione == null || valutazione.esito === 'attivi') return null;
  const testa = testoStatoCanale(valutazione);
  return testa === null ? null : `${testa} ${CANALE_TOCCA}`;
}

const PERCHE_CHIAVE_SERVER = Object.freeze({
  pem_non_configurato: 'la chiave non è configurata',
  pem_illeggibile: 'la chiave non si legge',
  pem_non_valido: 'la chiave non è valida',
  sub_assente: 'manca il contatto VAPID',
  sub_non_valido: 'il contatto VAPID non è valido',
});

const PERCHE_ISCRIZIONE = Object.freeze({
  worker_non_pronto: "il service worker non risponde: aggiorna l'app",
  worker_assente: 'il service worker non è attivo',
  non_supportato: 'questo browser non riceve promemoria ad app chiusa',
  permesso: 'le notifiche non sono consentite',
  chiave: 'il server non dà la chiave',
  chiave_non_valida: 'la chiave del server non è valida',
  preparazione: "l'iscrizione non era pronta",
  iscrizione: "il telefono non ha fatto l'iscrizione",
  conferma: "il server non ha confermato l'iscrizione",
  device_id: "manca l'identificativo del telefono",
  revoca: "l'iscrizione è stata spenta",
});

const PERCHE_PUBBLICAZIONE = Object.freeze({
  stato: 'lo stato del server non si leggeva',
  composizione: 'il calendario non si poteva comporre',
  pubblicazione: "l'invio non è riuscito",
  device_id: "mancava l'identificativo del telefono",
});

/**
 * Why the state is what it is, for Impostazioni. Unknown codes are shown as
 * they are, never hidden.
 * @param {{perche: string|null, dalleMs: number|null}|null} valutazione
 * @param {{risposta?: object, iscrizione?: object, pubblicazione?: object, errore?: string}} fatti
 * @returns {string|null}
 */
export function testoPercheCanale(valutazione, fatti = {}) {
  if (valutazione == null || valutazione.perche == null) return null;
  const r = fatti.risposta ?? {};
  switch (valutazione.perche) {
    case 'canale_spento': {
      const motivo = r.canale?.motivo;
      return `Il server non può firmare i promemoria: ${PERCHE_CHIAVE_SERVER[motivo] ?? motivo ?? 'motivo non detto'}.`;
    }
    case 'passata_mai_partita':
      return 'Il pianificatore del server non è mai partito.';
    case 'esito_passata': {
      const b = r.pianificatore ?? {};
      return `L'ultima passata del pianificatore non è andata a buon fine: ${b.esito}${b.dettaglio ? `, ${b.dettaglio}` : ''}.`;
    }
    case 'non_iscritto': {
      const motivo = fatti.iscrizione?.motivo;
      const dettaglio = motivo ? `: ${PERCHE_ISCRIZIONE[motivo] ?? motivo}` : '';
      return `Questo telefono non è iscritto${dettaglio}.`;
    }
    case 'battito_vecchio':
      return conOra(valutazione.dalleMs)
        ? `Nessuna passata del pianificatore verificata dalle ${oraLocale(valutazione.dalleMs)}.`
        : 'Nessuna passata del pianificatore verificata di recente.';
    case 'stato_non_letto':
      return `Lo stato del server non si legge${fatti.errore ? `: ${fatti.errore}` : ''}.`;
    case 'pubblicazione': {
      const motivo = fatti.pubblicazione?.motivo;
      const dettaglio = motivo ? `: ${PERCHE_PUBBLICAZIONE[motivo] ?? motivo}` : '';
      return `L'ultimo piano non è arrivato al server, che tiene il calendario di prima${dettaglio}.`;
    }
    default:
      return valutazione.perche;
  }
}

const STATI_INVIO = Object.freeze({
  in_invio: 'in invio',
  accettato: 'accettato',
  da_ritentare: 'da ritentare',
  respinto: 'respinto',
  non_inviato: 'non inviato',
});

const MOTIVI_INVIO = Object.freeze({
  presa: 'dose già presa',
  saltata: 'dose segnata come saltata',
  sospesa: 'dose segnata come sospesa',
  scaduto: 'finestra scaduta',
  divergenza: 'orario diverso dal telefono',
  chiave_assente: 'chiave del server assente',
  farmaco_non_attivo: 'farmaco non attivo',
  utente_non_attivo: 'utente non attivo',
  voce_ritirata: 'dose tolta dal calendario',
  iscrizione_spenta: 'iscrizione spenta',
  superato: 'superato da uno più recente',
  errore: 'errore',
  esito_ignoto: 'esito ignoto',
  connessione_mai_stabilita: 'connessione non stabilita',
  richiesta_non_partita: 'richiesta non partita',
  iscrizione_morta: 'iscrizione non più valida',
  cambiata: 'dose cambiata',
});

/**
 * One row of the outcomes in Impostazioni. "accettato" for a 201, never
 * "consegnato".
 * @param {{stato: string, motivo?: string|null, http_status?: number|null, forma?: string|null}} invio
 * @returns {string}
 */
export function testoEsitoInvio(invio) {
  const stato = STATI_INVIO[invio?.stato] ?? String(invio?.stato ?? '');
  const parti = [invio?.forma === 'avviso_neutro' ? `avviso neutro, ${stato}` : stato];
  if (invio?.motivo) parti.push(MOTIVI_INVIO[invio.motivo] ?? invio.motivo);
  if (Number.isInteger(invio?.http_status) && invio.stato !== 'accettato') parti.push(`HTTP ${invio.http_status}`);
  return parti.join(', ');
}

/** 'gg/mm HH:MM' of a server instant, on the phone's wall clock. */
export function quandoCanale(ms) {
  return Number.isFinite(ms) ? giornoOraLocale(ms) : '';
}
