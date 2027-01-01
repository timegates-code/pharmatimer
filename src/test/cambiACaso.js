// ============================================================
// cambiACaso.js -- changes of hours at random, one, two or three in a row: what the
// answer to F1 of 2026-12-31 wants to hold always (cause 7 of the phase 1).
// SENTINEL_FO_CAMBI_A_CASO
// ============================================================
// Fixed hours, hours of the profile, specific dates, interval farmaci with the
// recalculated doses; rows not in order of hour; a start and an end; a date of an earlier
// list that comes back; prese late, early, skipped, suspended, declared and not
// registered. The day after the doses of the night are registered too, and comes one more
// change, for the sheet. The seed is fixed: a run that fails is found again. One suite for
// each kind (domain/cambioOrario.caso.*.test.js), so that they run side by side.
//
// What must hold is worked out here, from the doses on screen before and after and from
// the hours written, never from the rule under test.

import { dosiNaturali } from '../domain/planBuilder.js';
import { istanteDose } from '../domain/promemoria.js';
import { addDays, wallToInstant } from '../utils/time.js';
import { IERI, OGGI, DOMANI, PROFILI, al, date, fisse, riga, rigaDelLog, soloLaRegola } from './orariDiProva.js';
import { dado } from './dado.js';

const MIN = 60_000;
const due = (n) => String(n).padStart(2, '0');
const hhmm = (min) => `${due(Math.floor(min / 60))}:${due(min % 60)}`;
const minuti = (ora) => Number(ora.slice(0, 2)) * 60 + Number(ora.slice(3));
const parete = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}T${hhmm(d.getHours() * 60 + d.getMinutes())}:00`;
};
/** The days looked at, from yesterday: the ends of the therapies are inside. */
const GIORNI = 7;
const CHIUSE = ['presa', 'saltata', 'sospesa'];
const FINI = [null, null, null, IERI, OGGI, DOMANI, addDays(OGGI, 2), addDays(OGGI, 3)];
const PASTI = ['colazione', 'pranzo', 'cena', 'sonno'];

// ------------------------------------------------------------
// The phone before, and the changes.
// ------------------------------------------------------------

function oreACaso(scegli, quante) {
  const ore = new Set();
  while (ore.size < quante) ore.add(hhmm(scegli(48) * 30));
  return [...ore];
}

function profiloACaso(scegli) {
  const [ora_colazione, ora_pranzo, ora_cena, ora_sonno] = oreACaso(scegli, 4);
  return { ...PROFILI[0], ora_colazione, ora_pranzo, ora_cena, ora_sonno };
}

function righeACaso(tipo, scegli) {
  const quante = 1 + scegli(4);
  if (tipo === 'profilo') {
    return PASTI.slice(0, quante).map((ancora, i) => ({
      dose_numero: i + 1, offset_minuti: 0, ancora_riferimento: ancora, descrizione_momento: null, data_specifica: null,
    }));
  }
  if (tipo === 'date') {
    const giorni = [-3, -1, 0, 1, 2, 4].filter(() => scegli(3) > 0).map((n) => addDays(OGGI, n));
    return date(...(giorni.length > 0 ? giorni : [OGGI]).map((g) => [g, ...oreACaso(scegli, 1 + scegli(2))]));
  }
  return fisse(...oreACaso(scegli, quante));
}

const campiDi = (tipo, righe) => (tipo === 'intervallo' ? { tipo_frequenza: 'intervallo', intervallo_ore: 24 / righe.length } : {});

/** The registrations of yesterday and today, and a few before their time; who has one keeps it. */
function registra(w, tipo, scegli) {
  const { stato } = w;
  const piano = w.piano();
  let prossima = true;
  piano.forEach((e, i) => {
    if (CHIUSE.includes(e.stato) || stato.esiti[e.key]) return;
    const t = istanteDose(e);
    const scritta = (extra) => stato.log.push(rigaDelLog(e.dateStr, e.orario.dose_numero, e.ora_prevista, extra));
    const presa = (ms) => scritta({ ora_effettiva: parete(Math.min(ms, stato.ms)) });
    if (t <= stato.ms) {
      const come = scegli(12);
      if (come < 7) presa(t + [0, 0, 0, 20, 90, 300, -40][come] * MIN);
      else if (come === 7) scritta({ stato: 'saltata', ora_effettiva: null });
      else if (come === 8) scritta({ stato: 'sospesa', ora_effettiva: null });
      else if (come === 9) {
        stato.esiti[e.key] = {
          chiave: e.key, farmaco_id: 1, data: e.dateStr, dose_numero: e.orario.dose_numero, esito: 'da_verificare', causa: 'mini',
          op: 'presa', presa: true, ora_tocco: parete(Math.min(t + 10 * MIN, stato.ms)), inviata_ms: 1, bersaglio: { stato: 'presa' },
          ora_prevista: e.ora_prevista, ora_ricalcolata: e.ora_ricalcolata ?? null, gap_minuti: 0, recupero_minuti: 0,
        };
      }
      return;
    }
    const dopo = piano[i + 1] ? istanteDose(piano[i + 1]) : Infinity;
    const spostata = t + 30 * (1 + scegli(6)) * MIN;
    if (prossima && scegli(8) === 0) presa(stato.ms - scegli(60) * MIN);
    else if (scegli(15) === 0) scritta({ stato: 'saltata', ora_effettiva: null });
    else if (prossima && tipo === 'intervallo' && spostata < dopo && scegli(2) === 0) {
      scritta({ stato: 'ricalcolata', ora_effettiva: null, ora_ricalcolata: parete(spostata), gap_minuti: 30 });
    }
    prossima = false;
  });
}

const quandoScritta = (r) => `${r.data_specifica} ${r.ora_prevista}`;

/**
 * One change of the list. Now and then a date of an earlier list (`diPrima`, their rows)
 * comes back, and the ones of now stay (2027-01-01).
 */
function dateCambiate(righe, scegli, diPrima) {
  const giorni = [...new Set(righe.map((r) => r.data_specifica))];
  const elenco = giorni.map((g) => [g, ...righe.filter((r) => r.data_specifica === g).map((r) => r.ora_prevista)]);
  const scritte = new Set(righe.map(quandoScritta));
  const tolte = diPrima.filter((r) => !scritte.has(quandoScritta(r)));
  if (tolte.length > 0 && scegli(3) === 0) {
    const { data_specifica: g, ora_prevista: ora } = tolte[scegli(tolte.length)];
    const suo = elenco.find((x) => x[0] === g);
    if (suo) suo.push(ora);
    else elenco.push([g, ora]);
    return date(...elenco);
  }
  const quale = elenco[scegli(elenco.length)];
  const che = scegli(3);
  if (che === 0) quale.splice(1, quale.length, ...oreACaso(scegli, quale.length - 1));
  else if (che === 1 && elenco.length > 1) elenco.splice(elenco.indexOf(quale), 1);
  else {
    const g = addDays(OGGI, scegli(5));
    const suo = elenco.find((x) => x[0] === g);
    const [ora] = oreACaso(scegli, 1);
    if (!suo) elenco.push([g, ora]);
    else if (!suo.includes(ora)) suo.push(ora);
  }
  return date(...elenco);
}

/** One change; `soloOre` when the doses stay as many, and the days of the therapy too. */
function cambioACaso(tipo, { righe, farmaco }, scegli, diPrima) {
  if (tipo === 'date') return { cambio: { righe: dateCambiate(righe, scegli, diPrima) }, soloOre: false };
  const che = scegli(8);
  if (che === 6) return { cambio: { righe, farmaco: { data_fine: FINI[scegli(FINI.length)] } }, soloOre: false };
  if (che === 7) return { cambio: { righe, farmaco: { data_inizio: addDays(OGGI, scegli(4) - 2) } }, soloOre: false };
  if (tipo === 'profilo') return { cambio: { profilo: profiloACaso(scegli) }, soloOre: true };
  if (che >= 4 && !(che === 5 && righe.length === 1)) {
    const ore = righe.map((r) => r.ora_prevista);
    if (che === 5) ore.splice(scegli(ore.length), 1);
    else ore.push(oreACaso(scegli, 5).find((o) => !ore.includes(o)));
    return { cambio: { righe: fisse(...ore), farmaco: campiDi(tipo, ore) }, soloOre: false };
  }
  // One row, or all of them.
  const nuove = oreACaso(scegli, righe.length);
  const [una] = nuove;
  const libera = !righe.some((r) => r.ora_prevista === una);
  const quale = scegli(righe.length);
  const ore = che < 2 && libera ? righe.map((r, i) => (i === quale ? una : r.ora_prevista)) : nuove;
  return { cambio: { righe: ore.map((o, i) => riga(i + 1, o)), farmaco: { data_fine: farmaco.data_fine } }, soloOre: true };
}

// ------------------------------------------------------------
// What must hold.
// ------------------------------------------------------------

/** Two doses are never at the same hour of a day: who follows both cards takes a double one. */
function stessaOra(piano) {
  const ore = piano.map(istanteDose);
  const doppia = ore.find((t, i) => ore.indexOf(t) < i);
  return doppia === undefined ? null : `due dosi alla stessa ora: ${parete(doppia)}`;
}

/** When each dose is taken, or was: the pill when it is declared, else its hour. */
function posizioni(piano, esiti, ms) {
  return piano.filter((e) => e.stato !== 'saltata' && e.stato !== 'sospesa').map((e) => {
    const pillola = e.stato === 'presa' ? e.ora_effettiva : esiti[e.key]?.ora_tocco;
    const t = pillola ? new Date(pillola).getTime() : istanteDose(e);
    return { t, key: e.key, giorno: e.dateStr, pillola: Boolean(pillola), futura: !pillola && t > ms };
  }).sort((a, b) => a.t - b.t);
}

/** The hours written, past the start and the end of the therapy too. */
function istantiScritti({ farmaco, righe, profilo }) {
  const senza = farmaco.tipo_frequenza === 'fisso_date' ? {} : { data_inizio: null, data_fine: null };
  return dosiNaturali({ farmaco: { ...farmaco, ...senza }, orari: righe, profilo }, addDays(OGGI, -5), 14)
    .map((d) => wallToInstant(d.giorno, d.ora).getTime()).sort((a, b) => a - b);
}

/** The minutes of the day of each row, in order. */
const minutiScritti = ({ farmaco, righe, profilo }) => righe.map((r) => (
  minuti(dosiNaturali({ farmaco: { ...farmaco, data_inizio: null, data_fine: null }, orari: [r], profilo }, OGGI, 1)[0].ora)
)).sort((a, b) => a - b);

/** Every pair of doses, one after the other, where something changed: at half at least, or further than before. */
function sottoLaMeta(prima, dopo, scritti, finoA) {
  for (let i = 1; i < dopo.length; i += 1) {
    const [a, b] = [dopo[i - 1], dopo[i]];
    if (!b.futura || b.giorno > finoA) continue;
    const ia = prima.findLastIndex((x) => x.t === a.t);
    const ib = prima.findIndex((x) => x.t === b.t);
    const seguiva = ia >= 0 ? prima[ia + 1] : undefined;
    const precedeva = ib > 0 ? prima[ib - 1] : undefined;
    if ((seguiva && b.t >= seguiva.t) || (precedeva && a.t <= precedeva.t)) continue;
    const distanza = b.t - a.t;
    const [na, nb] = [scritti.indexOf(a.t), scritti.indexOf(b.t)];
    if (nb >= 0 && 2 * distanza >= (nb > 0 ? b.t - scritti[nb - 1] : 0)) continue;
    if (na >= 0 && !a.pillola && 2 * distanza >= (na + 1 < scritti.length ? scritti[na + 1] - a.t : 0)) continue;
    return `sotto la meta: ${a.key} e ${b.key} a ${distanza / MIN} minuti`;
  }
  return null;
}

/**
 * Who is who, with regular hours and when only the hours change: the new doses are the old
 * ones, all moved by the same number of places, the one that costs less. null when two
 * cost the same.
 */
function spostamenti(vecchie, nuove) {
  const k = vecchie.length;
  const conti = [];
  for (let c = -2 * k; c <= 2 * k; c += 1) {
    const passi = vecchie.map((o, j) => {
      const giorno = Math.floor((j + c) / k);
      return { giorno, minuti: nuove[j + c - giorno * k] + 1440 * giorno - o };
    });
    if (passi.every((p) => Math.abs(p.minuti) <= 720)) {
      conti.push({ passi, costo: passi.reduce((s, p) => s + Math.abs(p.minuti), 0) * 100 - passi.filter((p) => p.giorno === 0).length });
    }
  }
  conti.sort((x, y) => x.costo - y.costo);
  return conti.length > 1 && conti[0].costo === conti[1].costo ? null : conti[0].passi.map((p) => p.minuti);
}

/** No dose past, registered or declared is proposed again; none still to come is lost. */
function ripropostaOPersa({ pianoPrima, prima, dopo, spostate, orePrima, ferma, fine }) {
  for (const e of pianoPrima) {
    const t = istanteDose(e);
    const nuova = t + spostate[orePrima.indexOf(minuti(e.ora_prevista))] * MIN;
    if (ferma(e)) {
      const altra = prima.some((x) => x.t === nuova);
      if (nuova !== t && !altra && dopo.some((x) => x.futura && x.t === nuova)) return `${e.key} riproposta alle ${parete(nuova)}`;
    } else if (!(fine && e.dateStr > fine) && !dopo.some((x) => x.futura && (x.t === t || x.t === nuova))) return `${e.key} persa`;
  }
  return null;
}

const quandoE = (e) => `${e.dateStr} ${e.ora_prevista}`;
/** Where its card is: a late presa may have moved it, to the day after too. */
const dove = (quando, ricalcolata) => (ricalcolata ? ricalcolata.slice(0, 16).replace('T', ' ') : quando);
const quandoDice = ({ giorno, ora }) => `${giorno} ${ora}`;
const istante = (quando) => wallToInstant(quando.slice(0, 10), quando.slice(11)).getTime();

/**
 * The sheet says every dose that from today on does not follow the new hours, and every line
 * is true (2027-01-01; only for today until then). Whatever the kind, on all the days looked
 * at:
 *   a. a dose written and still to come is there at its hour, or has its line;
 *   b. a dose to take at an hour that is not written for its day has its line, but for the
 *      ones a late presa has moved;
 *   c. the dose of a line is where the line says, and in the log when it says registered; the
 *      one it says is not there is not; and "Da ..." is the first day, after the one of the
 *      line, with a dose at that hour.
 */
function foglioStorto({ tipo, oggi, stato: { farmaco, righe, profilo, ms, esiti, log }, pianoDopo, foglio }) {
  const scritte = dosiNaturali({ farmaco, orari: righe, profilo }, addDays(oggi, -1), GIORNI).map(quandoDice);
  const ci = new Set(pianoDopo.filter((e) => !e.tolta).map(quandoE));
  const giorni = [...new Set(pianoDopo.map((e) => e.dateStr))].sort();
  const daPrendere = (e) => !CHIUSE.includes(e.stato) && !esiti[e.key];

  const muta = scritte.find((q) => istante(q) > ms && !ci.has(q) && !foglio.some((r) => r.nuova && quandoDice(r.nuova) === q));
  if (muta) return `la ${muta} non c e, e il foglio tace`;

  const rimasta = pianoDopo.find((e) => (
    e.dateStr >= oggi && e.stato === 'prevista' && daPrendere(e) && !e.tolta && !scritte.includes(quandoE(e))
    && !foglio.some((r) => r.dose && quandoDice(r.dose) === quandoE(e))
  ));
  if (rimasta) return `la ${quandoE(rimasta)} non segue gli orari, e il foglio tace`;

  // A registered one may be out of the plan, past an end that an earlier change had set.
  const registrate = [...log.filter((l) => CHIUSE.includes(l.stato)), ...Object.values(esiti).map((x) => ({ ...x, stato: 'da_chiarire' }))]
    .map((l) => `${dove(`${l.data} ${l.ora_prevista.slice(0, 5)}`, l.ora_ricalcolata)} ${l.stato}`);
  const aperte = pianoDopo.filter(daPrendere).map((e) => dove(quandoE(e), e.ora_ricalcolata));
  for (const r of foglio) {
    const falsa = (che) => `${che}: ${JSON.stringify(r)}`;
    const ciSta = r.tipo === 'registrata' ? () => registrate.includes(`${quandoDice(r.dose)} ${r.stato}`) : () => aperte.includes(quandoDice(r.dose));
    if (r.dose && !ciSta()) return falsa('la dose non e li');
    if (!r.nuova) continue;
    const nuova = quandoDice(r.nuova);
    const manca = scritte.includes(nuova) && !ci.has(nuova);
    const deveVenire = istante(nuova) > ms;
    if (r.tipo === 'aggiunta' ? !manca || (r.perche === 'passata') === deveVenire : r.manca !== (manca && deveVenire)) {
      return falsa('non e vero che manca, o che c e');
    }
    const suo = r.manca ? r.nuova.giorno : r.dose.giorno;
    const dal = tipo === 'date' ? null : giorni.find((g) => g > suo && ci.has(`${g} ${r.nuova.ora}`)) ?? null;
    if (r.dal !== dal) return falsa(`«Da ...» e ${dal}`);
  }
  return null;
}

/**
 * A dose whose own day and hour are in the new list is that one, at its hour and in its
 * state, and it is not `tolta` any more (2027-01-01). Of the others, a date written before
 * and after at the same hour is the same dose, and nobody proposes it again (decision A of
 * 2026-12-31 23:29): a dose still at its old hour counts from the place it has in the
 * schedule of now, as the memory keeps it.
 */
function dataMossa({ pianoPrima, pianoDopo, tenute, righePrima, righeDopo, fine }) {
  const [erano, sono] = [righePrima, righeDopo].map((righe) => new Set(righe.map(quandoScritta)));
  for (const e of pianoPrima) {
    const suo = quandoE(e);
    const tenuta = tenute[0]?.giorni[e.dateStr]?.dosi.find((d) => d.numero === e.orario.dose_numero);
    const posto = tenuta?.alPostoDi ?? suo;
    const sua = sono.has(suo);
    if (!(sua || (erano.has(posto) && sono.has(posto))) || (fine < OGGI && e.dateStr > fine)) continue;
    const lei = pianoDopo.find((x) => (
      quandoE(x) === suo && x.stato === e.stato && !x.tolta === (sua || !e.tolta) && (e.dateStr > OGGI || x.key === e.key)
    ));
    if (!lei) return `${e.key}, scritta per ${sua ? suo : `${posto} prima e dopo`}, non e piu lei`;
    if (!sua && [pianoDopo, pianoPrima].map((p) => p.some((x) => quandoE(x) === posto)).join() === 'true,false') {
      return `${e.key} riproposta per ${posto}`;
    }
  }
  return null;
}

/**
 * With the dates, a dose whose own day and hour are in the list stands for no other date
 * (2027-01-01): the sheet never says of one written that it is that same dose.
 */
function ancheUnAltra(righe, foglio) {
  const scritte = new Set(righe.map(quandoScritta));
  const r = foglio.find(({ dose, nuova }) => dose && nuova && scritte.has(`${dose.giorno} ${dose.ora}`));
  return r ? `la ${r.dose.ora} del ${r.dose.giorno} e scritta, e vale anche per la ${r.nuova.ora} del ${r.nuova.giorno}` : null;
}

/** One run: null, or what does not hold, with the way there. */
function corsa(tipo, seme) {
  const scegli = dado(seme);
  const righe = righeACaso(tipo, scegli);
  const quando = al(OGGI, '00:00') + scegli(288) * 5 * MIN;
  const fine = tipo === 'date' ? {} : { data_fine: FINI[scegli(FINI.length)] };
  const w = soloLaRegola({ righe, farmaco: { ...campiDi(tipo, righe), ...fine }, profilo: profiloACaso(scegli), ms: quando, registro: [] });
  registra(w, tipo, scegli);
  const strada = [`seme ${seme}, ${tipo}`];
  const elenco = (p) => p.map((e) => `${e.dateStr.slice(8)} ${e.ora_prevista} ${e.orario.dose_numero} ${e.stato}${e.tolta ? ' tolta' : ''}`).join(', ');
  const viste = new Set();
  const sparite = new Set();
  const diPrima = [];
  const quanti = 1 + scegli(3);
  for (let i = 0; i < quanti; i += 1) {
    const { ms, esiti, tenute, righe: righePrima } = w.stato;
    const pianoPrima = w.piano(GIORNI);
    const prima = posizioni(pianoPrima, esiti, ms);
    const orePrima = tipo === 'date' ? null : minutiScritti(w.stato);
    const ferma = (e) => CHIUSE.includes(e.stato) || Boolean(esiti[e.key]) || istanteDose(e) <= ms;
    const { cambio, soloOre } = cambioACaso(tipo, w.stato, scegli, diPrima);
    diPrima.push(...righePrima);
    const { uguale, righe: foglio } = w.cambia(cambio);
    const { farmaco } = w.stato;
    const pianoDopo = w.piano(GIORNI);
    const dopo = posizioni(pianoDopo, esiti, ms);
    strada.push(`alle ${parete(ms).slice(11, 16)}: ${elenco(pianoPrima)}`, `da ${farmaco.data_inizio} a ${farmaco.data_fine}: ${elenco(pianoDopo)}`);
    const rotta = (che) => [...strada, che];

    const doppia = stessaOra(pianoDopo);
    if (doppia) return rotta(doppia);

    // The dates from tomorrow on come in whatever the distance (choice 4).
    const vicine = sottoLaMeta(prima, dopo, istantiScritti(w.stato), tipo === 'date' ? OGGI : '9999');
    if (vicine) return rotta(vicine);

    const storto = uguale ? null : foglioStorto({ tipo, oggi: OGGI, stato: w.stato, pianoDopo, foglio });
    if (storto) return rotta(storto);
    const mossa = tipo !== 'date' ? null : ancheUnAltra(w.stato.righe, foglio) ?? dataMossa({
      pianoPrima, pianoDopo, tenute, righePrima, righeDopo: w.stato.righe, fine: farmaco.data_fine,
    });
    if (mossa) return rotta(mossa);

    for (const e of pianoPrima) {
      if (!ferma(e) || e.dateStr > DOMANI || (farmaco.data_fine && e.dateStr > farmaco.data_fine)) continue;
      const lei = pianoDopo.find((x) => x.key === e.key);
      if (!lei || lei.ora_prevista !== e.ora_prevista || lei.stato !== e.stato) return rotta(`${e.key} non e piu dov era`);
    }

    // One number for each dose, and a number of yesterday or today never to another. With
    // the end moved on again a registered dose comes back: it is that one, from the log.
    const chiavi = pianoDopo.map((e) => e.key);
    if (new Set(chiavi).size !== chiavi.length) return rotta('due dosi con lo stesso numero');
    [...pianoPrima, ...pianoDopo].filter((e) => e.dateStr <= OGGI).forEach((e) => viste.add(e.key));
    const tornata = pianoDopo.find((e) => sparite.has(e.key) && !CHIUSE.includes(e.stato) && !esiti[e.key]);
    if (tornata) return rotta(`${tornata.key} era di un altra dose`);
    viste.forEach((k) => { if (!chiavi.includes(k)) sparite.add(k); });

    // When only the hours change, no fewer doses to the end of the therapy; the ones taken
    // away by an earlier change are not of the schedule. If it begins in these days no: the
    // first one may fall before the start.
    const giaTolte = pianoPrima.filter((e) => e.tolta).map((e) => e.key);
    const quante = (p) => p.filter((e) => !(e.tolta && giaTolte.includes(e.key))).length;
    if (soloOre && farmaco.data_fine && farmaco.data_inizio < IERI && quante(pianoDopo) < quante(pianoPrima)) return rotta('meno dosi di prima');

    if (soloOre && i === 0 && !pianoPrima.some((e) => e.stato === 'ricalcolata')) {
      const spostate = spostamenti(orePrima, minutiScritti(w.stato));
      const chi = spostate && ripropostaOPersa({
        pianoPrima: pianoPrima.filter((e) => e.dateStr <= DOMANI), prima, dopo, spostate, orePrima, ferma, fine: farmaco.data_fine,
      });
      if (chi) return rotta(chi);
    }

    // Tomorrow the plan of today and of tomorrow is the same.
    const giorni = (p) => p.filter((e) => e.dateStr === OGGI || e.dateStr === DOMANI).map((e) => `${e.key} ${e.ora_prevista} ${e.tolta}`).join(', ');
    w.stato.ms = al(DOMANI, '00:01');
    const domani = giorni(w.piano());
    w.stato.ms = Math.min(ms + scegli(5) * 45 * MIN, al(OGGI, '23:55'));
    if (domani !== giorni(pianoDopo)) return rotta(`a mezzanotte il piano cambia: ${domani}`);
  }

  // The day after one more change, for the sheet: what is kept is of the days before by then.
  w.stato.ms = al(DOMANI, '00:00') + scegli(288) * 5 * MIN;
  registra(w, tipo, scegli);
  strada.push(`il giorno dopo, alle ${parete(w.stato.ms).slice(11, 16)}: ${elenco(w.piano(GIORNI))}`);
  const { cambio } = cambioACaso(tipo, w.stato, scegli, diPrima);
  const { uguale, righe: foglio } = w.cambia(cambio);
  const pianoDopo = w.piano(GIORNI);
  const storto = uguale ? null : foglioStorto({ tipo, oggi: DOMANI, stato: w.stato, pianoDopo, foglio });
  return storto && [...strada, elenco(pianoDopo), storto];
}

/** The first runs that break something, at most three, among the first `quante` of a kind. */
export function corseRotte(tipo, quante) {
  const rotte = [];
  for (let seme = 1; seme <= quante && rotte.length < 3; seme += 1) {
    const rotta = corsa(tipo, seme * 7919);
    if (rotta) rotte.push(rotta);
  }
  return rotte;
}
