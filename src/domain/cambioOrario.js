/**
 * @fileoverview A change of the hours of a farmaco, or of the profile: which doses
 * move, which stay where they are, which come in and which go away (cause 7 of the
 * phase 1). Decision 1 of 2026-12-31, the rule of F1 section 3 with the corrections
 * a-e and m of its answer. PURE module: no clock read, no I/O.
 * SENTINEL_FO_CAMBIO
 *
 * A dose that is moved is always the same dose: at its new hour nobody proposes it
 * a second time (M1), and at its old one it is still there to register (M2). The
 * change is worth from now on:
 *   1. the doses of before are the ones on screen, the kept ones included, and some
 *      days around them; the ones of after are what the new schedule gives. Both go
 *      on before the start and past the end of the therapy (correction d), or the
 *      last doses would have nobody to be paired with and make all the pairs slip;
 *   2. they are paired, twelve hours apart at most and without crossing: as many
 *      pairs as possible, then the shortest total distance, then the same day. One at
 *      another hour than its own counts from the place it holds in the schedule. With
 *      the specific dates two kinds of pairs come before the others, which may pass
 *      over them: a dose whose own day and hour are in the list is that one, wherever
 *      an earlier change had put it (2027-01-01), and then a date that did not change
 *      is itself (decision A of 2026-12-31, 23:29);
 *   3. a dose registered, declared, past, or moved by a late presa stays. Without a
 *      pair it is `tolta`: it can only be registered, and at once (1f);
 *   4. one still to come goes to its new hour: always when that is later
 *      (correction a), and when it is earlier only if half of the normal distance
 *      from the dose before is left (1d). Never where a dose of that day is registered,
 *      or declared: not even later (2027-01-01). Otherwise it stays, this once. Without
 *      a pair it goes away;
 *   5. a new one without a pair comes in if it is still to come, at half of the
 *      normal distance at least from the doses around it, and not where one of that day
 *      is registered or declared. A specific date from tomorrow on comes in whatever the
 *      distance (choice 4): there is no next time;
 *   6. in a day a number names one dose only, for ever: the reminder of a second one
 *      would not leave (pianificatore.py). From tomorrow on the numbers are the ones
 *      written in the schedule, the same on every phone (choice 1).
 *
 * Distances are counted in REAL minutes, the pairs on the wall clock.
 */

import { addDays, localDateStr, parseIsoDateTime, timeToMinutes, wallToInstant } from '../utils/time.js';
import { isExtendedInterval } from './extendedFrequency.js';
import { dosiNaturali, giorniTenuti, oraDelLog } from './planBuilder.js';
import { firmaOrari } from './firmaOrari.js';
import { bloccaCard, chiaveEsito, presaNellEsito } from './esitoRegistrazione.js';
import { preseDichiarate } from './postoDellaDose.js';

const DODICI_ORE_MIN = 12 * 60;
/** Days looked at on each side of yesterday and tomorrow. */
const MARGINE_GIORNI = 4;
const STATI_CHIUSI = Object.freeze(['presa', 'saltata', 'sospesa']);

/**
 * @typedef {object} Programma  a schedule: when the doses of ONE farmaco are
 * @property {import('./types.js').Farmaco} farmaco
 * @property {import('./types.js').OrarioBase[]} orari the rows of this farmaco
 * @property {import('./types.js').Profilo} profilo
 */

/**
 * @typedef {object} GiornoTenuto  a day that does not follow the schedule
 * @property {Array<{numero: number, ora: string|null, momento: string|null, data: string|null, tolta?: true, alPostoDi?: string}>} dosi
 *   all its doses; `data` only for the specific dates; `alPostoDi`, for a dose at its old
 *   hour, the day and the hour it has in the schedule, 'YYYY-MM-DD HH:MM'
 * @property {number[]} usati the numbers that day has used, of doses gone too
 */

/**
 * @typedef {object} RigaDelCambio  what a dose, from today on, does that the new schedule
 *   does not say
 * @property {'resta'|'registrata'|'tolta'|'aggiunta'} tipo
 *   resta: still at its old hour. registrata: registered, or declared, and at the
 *   new hour there is no other. tolta: of today, gone from the schedule, and not
 *   registered. aggiunta: an hour written where nobody is
 * @property {{giorno: string, ora: string}|null} dose where its card is; null: aggiunta
 * @property {string} [stato] of a registrata: 'presa', 'saltata', 'sospesa', or
 *   'da_chiarire' for one declared and not registered; `presaAlle` 'HH:MM'
 * @property {{giorno: string, ora: string}|null} nuova the hour written
 * @property {boolean} manca at the hour written, still to come, there is no dose
 * @property {'passata'|'vicina'} [perche] of an aggiunta; 'vicina' of a resta too
 * @property {string} [vicina] the hour of the dose it is too close to
 * @property {string|null} dal the first day with a dose at the hour written, after the one
 *   where it is missing, or, when nothing is missing, after the one of the dose
 */

const aDate = (farmaco) => farmaco.tipo_frequenza === 'fisso_date';

const numeroDelGiorno = (giorno) => (
  Date.UTC(Number(giorno.slice(0, 4)), Number(giorno.slice(5, 7)) - 1, Number(giorno.slice(8, 10))) / 86_400_000
);

const due = (n) => String(n).padStart(2, '0');
function hhmmDi(ms) {
  const d = new Date(ms);
  return `${due(d.getHours())}:${due(d.getMinutes())}`;
}

/**
 * A day and an hour as the rule reads them: the instant, and the minutes of the wall
 * clock. A change computed on an hour that does not read must not leave (point m).
 */
function quando(giorno, ora) {
  const t = wallToInstant(giorno, ora).getTime();
  const parete = numeroDelGiorno(giorno) * 1440 + timeToMinutes(ora);
  if (!Number.isFinite(t) || !Number.isFinite(parete)) throw new Error(`ora illeggibile: ${giorno} ${ora}`);
  return { t, parete };
}

/** The place a kept dose holds in its schedule: 'YYYY-MM-DD HH:MM' in the memory. */
function postoNelProgramma(alPostoDi) {
  const [giorno, ora] = alPostoDi.split(' ');
  return { giorno, ...quando(giorno, ora) };
}

function margineDi(farmaco) {
  return isExtendedInterval(farmaco) ? Math.ceil(farmaco.intervallo_ore / 24) + 1 : MARGINE_GIORNI;
}

/**
 * The doses of a schedule from `da` to `a`, and for the specific dates the whole
 * list. `vera` is false for the ones before the start or after the end: they are
 * there for the pairs, and nobody ever sees them.
 */
function dosiDelProgramma(programma, da, a) {
  const { farmaco, orari } = programma;
  const date = aDate(farmaco) ? orari.map((o) => o.data_specifica).filter(Boolean).sort() : [];
  const primo = date.length > 0 && date[0] < da ? date[0] : da;
  const ultimo = date.length > 0 && date.at(-1) > a ? date.at(-1) : a;
  const giorni = numeroDelGiorno(ultimo) - numeroDelGiorno(primo) + 1;
  if (!Number.isFinite(giorni)) throw new Error('giorno illeggibile');
  const vere = dosiNaturali(programma, primo, giorni);
  const senzaLimiti = isExtendedInterval(farmaco)
    ? { ...farmaco, data_fine: null }
    : { ...farmaco, data_inizio: null, data_fine: null, created_at: null };
  // SENTINEL_FO_OLTRE_LA_FINE
  const tutte = aDate(farmaco) ? vere : dosiNaturali({ ...programma, farmaco: senzaLimiti }, primo, giorni);
  const nome = (d) => `${d.giorno} ${d.orario.dose_numero}`;
  const sue = new Set(vere.map(nome));
  return tutte.filter((d) => d.ora !== null).map((d) => ({
    giorno: d.giorno, numero: d.orario.dose_numero, ora: d.ora, momento: d.orario.descrizione_momento ?? null,
    vera: sue.has(nome(d)), ...quando(d.giorno, d.ora),
  }));
}

/** The doses of before: on screen, kept, and as the schedule gives them elsewhere. */
function dosiDiPrima({ prima, piano, schermo, tenuti, registrate, esiti, pillole }, da, a) {
  const { farmaco } = prima;
  const programma = dosiDelProgramma(prima, da, a);
  const posti = new Set(programma.map((d) => `${d.giorno} ${d.ora}`));
  const occupati = new Set();
  const conLoStato = (d) => {
    const key = chiaveEsito({ data: d.giorno, farmaco_id: farmaco.id, dose_numero: d.numero });
    const stato = d.stato ?? registrate.get(key)?.stato ?? 'prevista';
    const esito = esiti[key];
    const chiusa = STATI_CHIUSI.includes(stato);
    // Its place in the schedule: the one it was kept for, or its own planned hour.
    const alPostoDi = tenuti[d.giorno]?.dosi.find((x) => x.numero === d.numero)?.alPostoDi ?? `${d.giorno} ${d.ora}`;
    const haPosto = posti.has(alPostoDi);
    if (haPosto) occupati.add(alPostoDi);
    return {
      ...d, stato, chiusa, vera: true, pillola: pillole.get(key) ?? null, posto: haPosto ? postoNelProgramma(alPostoDi) : null,
      // A card blocked by an outcome counts as declared, whatever its gesture.
      dichiarata: stato === 'presa' || presaNellEsito(esito) !== null || bloccaCard(esito),
    };
  };
  const dosi = piano.filter((e) => e.ora_prevista !== null).map((e) => {
    const spostata = e.ora_ricalcolata ? parseIsoDateTime(e.ora_ricalcolata) : null;
    return conLoStato({
      giorno: e.dateStr, numero: e.orario.dose_numero, ora: e.ora_prevista, momento: e.orario.descrizione_momento ?? null,
      stato: e.stato, spostata: spostata !== null, oraVera: spostata?.hhmm ?? e.ora_prevista, tolta: e.tolta === true,
      ...quando(spostata?.dateStr ?? e.dateStr, spostata?.hhmm ?? e.ora_prevista),
    });
  });
  // SENTINEL_FO_NASCOSTE -- registered on a day on screen, and out of the plan: an earlier
  // change had ended the therapy before it. Left out, it was proposed again when its day
  // came back (2027-01-01). It is as one taken away: a pair only if its own hour is back.
  const viste = new Set(piano.map((e) => e.key));
  for (const [key, l] of registrate) {
    const ora = oraDelLog(l);
    if (viste.has(key) || !schermo.has(l.data) || !STATI_CHIUSI.includes(l.stato) || ora === null) continue;
    dosi.push(conLoStato({ giorno: l.data, numero: l.dose_numero, ora, momento: null, oraVera: ora, tolta: true, ...quando(l.data, ora) }));
  }
  for (const [giorno, { dosi: sue }] of Object.entries(tenuti)) {
    if (schermo.has(giorno)) continue;
    for (const d of sue) if (d.ora !== null) dosi.push(conLoStato({ ...d, giorno, oraVera: d.ora, ...quando(giorno, d.ora) }));
  }
  for (const d of programma) {
    // A day on screen, or kept, is already here; out of the therapy it has only the
    // doses that nobody sees. A place one of the doses above holds is taken.
    const nellaTerapia = d.giorno >= (farmaco.data_inizio || '') && !(farmaco.data_fine && d.giorno > farmaco.data_fine);
    if (nellaTerapia && (schermo.has(d.giorno) || tenuti[d.giorno] !== undefined)) continue;
    if (occupati.has(`${d.giorno} ${d.ora}`)) continue;
    dosi.push(d.vera ? conLoStato({ ...d, oraVera: d.ora }) : d);
  }
  return dosi;
}

const perOra = (a, b) => a.parete - b.parete || a.numero - b.numero;

/**
 * Pair the doses of before with the ones of after (the rule 2 of the header), without
 * crossing: `nuova` and `vecchia` on the ones that have a pair. On a tie the earliest
 * of two old ones stays alone, and the latest of two new ones: so a tie never takes
 * away a dose still to come. SENTINEL_FO_COPPIE
 *
 * SENTINEL_FO_IL_SUO_POSTO -- a dose is paired from the place it holds in the schedule
 * of now, not from the hour it stayed at after an earlier change, nor from the one a
 * late presa moved it to. One an earlier change has taken away has no place there, and
 * a pair only if its own hour is back. Or it would take the new hour of a dose still to
 * come, and that one, alone, would go away.
 *
 * SENTINEL_FO_DATE_INTATTE -- with `date`, the ones written before and after for the same
 * day and hour are paired first, each with itself: `intatta`. Without, one date taken off
 * the list and one put at its end made all the others slip by one place.
 *
 * SENTINEL_FO_DATA_SUA -- and before them the doses whose own day and hour are in the list,
 * whatever place an earlier change had given them (2027-01-01). Put back beside the new
 * one, the old date was taken for another dose: two cards at the same hour.
 */
function abbina(dosiVecchie, dosiNuove, date) {
  const posto = (v) => v.posto ?? v;
  const unisci = (v, n) => {
    v.nuova = n;
    n.vecchia = v;
  };
  const sua = (v, n) => v.giorno === n.giorno && v.ora === n.ora;
  const alSuoPosto = (v, n) => posto(v).parete === n.parete;
  for (const stessa of date ? [sua, alSuoPosto] : []) {
    for (const n of dosiNuove) {
      const v = n.vecchia ? undefined : dosiVecchie.find((x) => !x.nuova && stessa(x, n));
      if (v) {
        unisci(v, n);
        v.intatta = true;
      }
    }
  }
  const nuove = dosiNuove.filter((n) => !n.vecchia);
  const vecchie = dosiVecchie.filter((v) => !v.nuova)
    .sort((a, b) => posto(a).parete - posto(b).parete || a.numero - b.numero);
  // One number for the three criteria, in their order: a pair is worth more than
  // any distance, a minute more than any number of days in common.
  const vale = (v, n) => {
    const { giorno, parete } = posto(v);
    const distanza = Math.abs(parete - n.parete);
    if (distanza > (v.tolta && !v.posto ? 0 : DODICI_ORE_MIN)) return null;
    return 1e10 - distanza * 1000 + (giorno === n.giorno ? 1 : 0);
  };
  const largo = nuove.length + 1;
  const punti = new Float64Array((vecchie.length + 1) * largo);
  for (let i = 1; i <= vecchie.length; i += 1) {
    for (let j = 1; j <= nuove.length; j += 1) {
      const coppia = vale(vecchie[i - 1], nuove[j - 1]);
      punti[i * largo + j] = Math.max(
        punti[(i - 1) * largo + j], punti[i * largo + j - 1], coppia === null ? 0 : punti[(i - 1) * largo + j - 1] + coppia
      );
    }
  }
  let i = vecchie.length;
  let j = nuove.length;
  while (i > 0 && j > 0) {
    const qui = punti[i * largo + j];
    const v = vecchie[i - 1];
    const n = nuove[j - 1];
    const coppia = vale(v, n);
    if (qui === punti[i * largo + j - 1]) j -= 1;
    else if (coppia !== null && qui === punti[(i - 1) * largo + j - 1] + coppia) {
      unisci(v, n);
      i -= 1;
      j -= 1;
    } else i -= 1;
  }
}

/** The numbers of a day (the rule 6 of the header). SENTINEL_FO_NUMERI */
function numera(dosi, { passato, presi, scritti }) {
  const alti = () => Math.max(0, ...scritti);
  const oltre = () => {
    if (passato) return Math.max(alti(), ...presi) + 1;
    let n = alti() + 1;
    while (presi.has(n)) n += 1;
    return n;
  };
  const dai = (d, numero) => {
    d.numero = numero;
    presi.add(numero);
  };
  for (const d of dosi) if (d.scritto != null) dai(d, presi.has(d.scritto) ? oltre() : d.scritto);
  for (const d of dosi) if (d.numero == null) dai(d, oltre());
}

/**
 * What a change keeps, and what it leaves to say.
 *
 * @param {object} a
 * @param {Programma|null} a.prima the schedule of before; null: the phone does not
 *   know it, and there is nothing to keep
 * @param {Programma} a.dopo
 * @param {import('./types.js').Plan} a.piano the plan on screen, of every farmaco
 * @param {string} a.giornoDelPiano the day it was built for: it shows the one before,
 *   that one and the one after
 * @param {Array<{firma: string, giorni: object}>} [a.tenute] the memory of this farmaco
 * @param {import('./types.js').LogAssunzione[]} [a.registro] the log, as it is now
 * @param {Record<string, object>} [a.esiti] the outcomes, keyed by dose
 * @param {string} a.oggi 'YYYY-MM-DD'
 * @param {number} a.adessoMs
 * @returns {{firma: string, uguale: boolean, giorni: Record<string, GiornoTenuto>, righe: RigaDelCambio[]}}
 *   `giorni`: only the days, from yesterday on, that differ from the new schedule.
 *   `uguale`: the change does not touch the hours, and nothing has to move
 */
export function cambiaOrario({
  prima, dopo, piano, giornoDelPiano, tenute = [], registro = [], esiti = {}, oggi, adessoMs,
}) {
  const firma = firmaOrari(dopo);
  if (prima === null) return { firma, uguale: false, giorni: {}, righe: [] };
  if (firmaOrari(prima) === firma) return { firma, uguale: true, giorni: {}, righe: [] };

  const { farmaco } = dopo;
  const date = aDate(farmaco);
  // SENTINEL_FO_CONFINI_DELLE_DATE -- the start and the end of the specific dates are the
  // first and the last of the list: nobody has moved them. Only an end before today is a
  // therapy the person has ended, and has confirmed.
  const inizio = date ? '' : farmaco.data_inizio || '';
  const fine = date && farmaco.data_fine >= oggi ? null : farmaco.data_fine;
  const oltreLaFine = (giorno) => Boolean(fine) && giorno > fine;
  const entro = (giorno) => giorno >= inizio && !oltreLaFine(giorno);
  const margine = Math.max(margineDi(prima.farmaco), margineDi(farmaco));
  const da = addDays(oggi, -1 - margine);
  const a = addDays(oggi, 1 + margine);

  const suo = piano.filter((e) => e.farmaco.id === farmaco.id);
  const righeSue = registro.filter((l) => l.farmaco_id === farmaco.id);
  const tenuti = giorniTenuti(tenute, prima);
  const prese = preseDichiarate(suo, esiti, righeSue.filter((l) => l.stato === 'presa')).filter((p) => p.farmacoId === farmaco.id);
  const vecchie = dosiDiPrima({
    prima, piano: suo, schermo: new Set([-1, 0, 1].map((n) => addDays(giornoDelPiano, n))), tenuti,
    registrate: new Map(righeSue.map((l) => [chiaveEsito(l), l])), esiti,
    pillole: new Map(prese.map((p) => [p.key, p.pillola])),
  }, da, a).sort(perOra);
  const nuove = dosiDelProgramma(dopo, addDays(da, -1), addDays(a, 1)).sort(perOra);
  abbina(vecchie, nuove, date);
  // The normal distances: what the new schedule wants before and after each dose.
  // 0 at the ends of a list: nothing to hold.
  nuove.forEach((n, j) => {
    n.sopra = j > 0 ? n.t - nuove[j - 1].t : 0;
    n.sotto = j + 1 < nuove.length ? nuove[j + 1].t - n.t : 0;
  });

  // ---- the doses of before, from the earliest ----
  // Every pill declared counts as a dose before, whatever dose it is of.
  const pillole = prese.map((p) => ({ t: p.pillola, ora: hhmmDi(p.pillola) }));
  const doveResta = (v) => (v.pillola === null ? { t: v.t, ora: v.oraVera } : { t: v.pillola, ora: hhmmDi(v.pillola) });
  // SENTINEL_FO_PASSA_OLTRE -- a date nobody touched, at its hour, holds only what comes
  // after it: another dose may pass over it, and is then as far as it is written.
  const davanti = [...pillole];
  const laPrimaDi = (t) => davanti.filter((p) => !(p.intatta && p.t > t))
    .reduce((x, y) => (y.t > x.t ? y : x), { t: Number.NEGATIVE_INFINITY });
  // SENTINEL_FO_OCCUPATA -- the dose registered, or declared, at that very hour of that day,
  // whenever its pill was taken: nobody else goes there, or the two cards would read as one
  // dose, taken and to take (answer to the stop of 2027-01-01).
  const registrataAlle = (t) => {
    const v = vecchie.find((x) => x.vera && (x.chiusa || x.dichiarata) && x.t === t);
    return v ? { t, ora: v.oraVera } : null;
  };
  const sistemate = [];
  // Registered, and after the end: out of the plan, but nobody takes their new hour.
  const uscite = [];
  const assenti = [];
  for (const v of vecchie) {
    if (!v.vera) continue;
    const n = v.nuova ?? null;
    // SENTINEL_FO_FERME -- 1a, 1b, 1e, and 1g while its day is in the therapy (point m).
    const ferma = v.chiusa || v.dichiarata || v.t <= adessoMs || (v.spostata && n !== null && entro(v.giorno));
    const s = { v, n, resta: true };
    if (ferma) {
      if (oltreLaFine(v.giorno)) {
        if (n?.vera && (v.chiusa || v.dichiarata)) uscite.push(s);
        continue;
      }
      s.tolta = n === null || v.giorno < inizio;
    } else if (n === null || (!n.vera && n.giorno < inizio)) {
      // SENTINEL_FO_SPARISCE -- 1f, before its hour: it goes, with its reminder.
      continue;
    } else if (v.intatta) {
      // SENTINEL_FO_INTATTA_FERMA -- a date nobody touched stays where it is, at the old
      // hour too when an earlier change had left it there.
      s.resta = n.t !== v.t;
    } else if (n.vera && n.t > adessoMs) {
      // SENTINEL_FO_META -- 1d with the corrections a and b, and the exception to a.
      const ultima = laPrimaDi(n.t);
      s.vicina = registrataAlle(n.t) ?? (n.t < v.t && 2 * (n.t - ultima.t) < n.sopra ? ultima : null);
      s.resta = s.vicina !== null;
    }
    // Its new hour is past, after the end (choice 2) or too close: it stays, this
    // once, unless its day is out of the therapy. SENTINEL_FO_USCITA_CON_LA_FINE
    if (s.resta && !entro(v.giorno) && !ferma) {
      if (n.vera) assenti.push({ n, perche: s.vicina ? 'vicina' : 'passata', vicina: s.vicina ?? null });
      continue;
    }
    s.posto = s.resta ? doveResta(v) : { t: n.t, ora: n.ora };
    sistemate.push(s);
    davanti.push({ ...s.posto, intatta: v.intatta && s.posto.t === n.t });
  }
  /** The dose to take, among the ones after it, that a move later to `n` would bring too close. */
  const troppoVicina = (n, seguono) => {
    for (const x of seguono) {
      const distanza = x.posto.t - n.t;
      const passaOltre = x.v.intatta && x.n.t < n.t;
      if (!passaOltre) return x.resta && 2 * distanza < n.sotto ? x.posto : null;
      if (x.resta && 2 * Math.abs(distanza) < n.sopra) return x.posto;
    }
    return null;
  };
  // SENTINEL_FO_FERMA_ANCHE_PRIMA -- correction e: one that has moved later, and is
  // now too close to the next to take, that could not move, stays too. A dose closed
  // or declared is not to take: what counts is the one after it.
  const seguono = [];
  for (const s of [...sistemate].reverse()) {
    const { v, n } = s;
    if (v.chiusa || v.dichiarata) continue;
    const vicina = s.resta || v.intatta || !entro(v.giorno) ? null : troppoVicina(n, seguono);
    if (vicina !== null) Object.assign(s, { resta: true, vicina, posto: doveResta(v) });
    seguono.unshift(s);
  }

  // ---- the new ones without a pair ----
  const presenti = [...pillole, ...sistemate.map((s) => s.posto)];
  const aggiunte = [];
  for (const n of nuove) {
    if (!n.vera || n.vecchia?.vera) continue;
    // SENTINEL_FO_AGGIUNTE -- 1c.
    let perche = n.t <= adessoMs ? 'passata' : null;
    let vicina = registrataAlle(n.t);
    if (perche === null) {
      if (vicina === null && !(date && n.giorno > oggi)) {
        const primaDi = presenti.filter((p) => p.t <= n.t).reduce((x, y) => (x && x.t >= y.t ? x : y), null);
        const dopoDi = presenti.filter((p) => p.t > n.t).reduce((x, y) => (x && x.t <= y.t ? x : y), null);
        if (primaDi && 2 * (n.t - primaDi.t) < n.sopra) vicina = primaDi;
        else if (dopoDi && 2 * (dopoDi.t - n.t) < n.sotto) vicina = dopoDi;
      }
      if (vicina !== null) perche = 'vicina';
    }
    if (perche === null) {
      aggiunte.push(n);
      presenti.push({ t: n.t, ora: n.ora });
    } else assenti.push({ n, perche, vicina });
  }

  // ---- the days ----
  const giorni = {};
  const risultato = new Map();
  for (let i = -1; i <= 1 + margine; i += 1) {
    const giorno = addDays(oggi, i);
    const passato = giorno <= oggi;
    const dosi = [];
    for (const { v, n, resta, tolta } of sistemate) {
      if ((resta ? v : n).giorno !== giorno) continue;
      if (resta) {
        const suoNumero = passato || v.chiusa || v.dichiarata || v.spostata;
        const alPostoDi = n !== null && (n.giorno !== v.giorno || n.ora !== v.ora) ? `${n.giorno} ${n.ora}` : null;
        dosi.push({ numero: suoNumero ? v.numero : null, scritto: null, ora: v.ora, momento: v.momento, t: v.t, tolta, alPostoDi });
      } else {
        const lo = passato && v.giorno === giorno;
        dosi.push({ numero: lo ? v.numero : null, scritto: lo ? null : n.numero, ora: n.ora, momento: n.momento, t: n.t });
      }
    }
    for (const n of aggiunte) {
      if (n.giorno === giorno) dosi.push({ numero: null, scritto: n.numero, ora: n.ora, momento: n.momento, t: n.t });
    }
    const naturali = dosiNaturali(dopo, giorno, 1);
    // A dose without an hour is out of the pairs (point m), never out of the plan:
    // yesterday the ones of before, from today on the ones of the new schedule.
    const senzaOra = suo.filter((e) => e.dateStr === giorno && e.ora_prevista === null).map((e) => e.orario);
    for (const orario of giorno < oggi ? senzaOra : naturali.filter((d) => d.ora === null).map((d) => d.orario)) {
      const { dose_numero: suoNumero, descrizione_momento: momento = null } = orario;
      const eraGia = senzaOra.some((o) => o.dose_numero === suoNumero);
      dosi.push({ numero: eraGia ? suoNumero : null, scritto: eraGia ? null : suoNumero, ora: null, momento, t: Infinity });
    }
    dosi.sort((x, y) => x.t - y.t);
    const presi = new Set(
      vecchie.filter((v) => v.vera && v.giorno === giorno && (passato || v.chiusa || v.dichiarata || v.spostata)).map((v) => v.numero)
    );
    for (const l of righeSue) if (l.data === giorno && l.stato !== 'prevista') presi.add(l.dose_numero);
    if (passato) (tenuti[giorno]?.usati ?? []).forEach((x) => presi.add(x));
    const scritti = [...nuove.filter((n) => n.giorno === giorno).map((n) => n.numero), ...naturali.map((d) => d.orario.dose_numero)];
    numera(dosi, { passato, presi, scritti });
    risultato.set(giorno, dosi);

    // SENTINEL_FO_SOLO_I_DIVERSI
    const comeScritto = dosi.length === naturali.length && naturali.every(({ orario, ora }) => (
      dosi.some((d) => d.numero === orario.dose_numero && d.ora === ora && !d.tolta && !d.alPostoDi)
    ));
    const altriNumeri = passato && [...presi].some((x) => !naturali.some(({ orario }) => orario.dose_numero === x));
    if (comeScritto && !altriNumeri) continue;
    giorni[giorno] = {
      dosi: dosi.map(({ numero, ora, momento, tolta, alPostoDi }) => ({
        numero, ora, momento, data: aDate(farmaco) ? giorno : null, ...(tolta ? { tolta: true } : {}), ...(alPostoDi ? { alPostoDi } : {}),
      })),
      usati: passato ? [...presi].sort((x, y) => x - y) : [],
    };
  }

  const righe = righeDelCambio({ sistemate: [...sistemate, ...uscite], nuove, assenti, risultato, farmaco, oggi, adessoMs });
  return { firma, uguale: false, giorni, righe };
}

/**
 * What is left to say of a change, in order of hour (decision 7 of 2026-12-31): every dose
 * that from today on does not follow the new hours, and not only the ones of today
 * (2027-01-01). SENTINEL_QV_DA_OGGI_IN_AVANTI
 */
function righeDelCambio({ sistemate, nuove, assenti, risultato, farmaco, oggi, adessoMs }) {
  const date = aDate(farmaco);
  const eScritta = ({ giorno, ora }) => nuove.some((n) => n.vera && n.giorno === giorno && n.ora === ora);
  // Past the days looked at nothing is kept: there every dose is where it is written. Before
  // them no: one registered two days ago may still hold the place of one of today.
  const ultimo = [...risultato.keys()].at(-1);
  const oltre = (giorno) => giorno > ultimo;
  const ce = ({ giorno, ora }) => oltre(giorno) || risultato.get(giorno)?.some((d) => d.ora === ora && !d.tolta) === true;
  // With the dates there is no next time to say.
  const dal = (ora, suo) => (date ? null : [...risultato.keys()].find((giorno) => giorno > suo && ce({ giorno, ora })) ?? null);
  const quella = ({ giorno, ora }) => ({ giorno, ora });
  const righe = [];
  for (const { v, n, resta, tolta, vicina } of sistemate) {
    if (!resta || oltre(v.giorno)) continue;
    const registrata = v.chiusa || v.dichiarata;
    // The new hour is still to come, and nothing is there.
    const manca = Boolean(n?.vera) && n.t > adessoMs && !ce(n);
    // SENTINEL_QV_DOVE_CADE -- the day its card is under: a late presa may have moved a dose
    // of today past midnight, and "Oggi resta alle 02:00" was false.
    const dose = { giorno: localDateStr(new Date(v.t)), ora: v.oraVera };
    const comune = { t: v.t, dose };
    if (tolta && !manca) {
      if (v.giorno === oggi && !registrata) righe.push({ ...comune, tipo: 'tolta', nuova: null, manca, dal: null });
      continue;
    }
    // SENTINEL_FO_MAI_IN_SILENZIO -- at an hour that is written for that day there is
    // nothing to say, but for a dose written that will not be there.
    const fuori = !registrata && dose.giorno >= oggi && !eScritta(v);
    if (!manca && !fuori) continue;
    // "Da ..." counts from the day of the one that is not there, or of this one.
    Object.assign(comune, { nuova: quella(n), manca, dal: dal(n.ora, (manca ? n : dose).giorno) });
    righe.push(registrata
      ? {
        ...comune, tipo: 'registrata', stato: v.chiusa ? v.stato : 'da_chiarire',
        presaAlle: v.pillola === null ? null : hhmmDi(v.pillola),
      }
      : { ...comune, tipo: 'resta', ...(vicina ? { perche: 'vicina', vicina: vicina.ora } : {}) });
  }
  for (const { n, perche, vicina } of assenti) {
    // Nor when a dose is there at that very hour: one an earlier change had kept.
    if (n.giorno < oggi || ce(n)) continue;
    righe.push({
      t: n.t, tipo: 'aggiunta', dose: null, nuova: quella(n), manca: true, perche, dal: dal(n.ora, n.giorno),
      ...(vicina ? { vicina: vicina.ora } : {}),
    });
  }
  return righe.sort((x, y) => x.t - y.t).map(({ t: _t, ...r }) => r);
}
