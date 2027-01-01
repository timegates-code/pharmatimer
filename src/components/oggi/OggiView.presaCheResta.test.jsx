// ============================================================
// Oggi, quando una dose appena presa non deve tornare col tasto PRESA: l'app vera.
// Causa 5 della fase 1, avvisi 15 e 6, decisioni dell'1/1/2027.
// ============================================================
// Di finto ci sono solo `fetch` e la data. La catena dei repository, la copia del telefono
// (Dexie), i thunk e le card sono quelli veri. Le risposte del Mini si trattengono e si
// lasciano andare una per una: e cosi che una lettura del registro diventa vecchia.
//
// Ogni prova guarda TUTTI i disegni, non solo l'ultimo: un tasto PRESA che compare per un
// attimo su una dose presa si puo toccare. Per questo si aspetta fuori da act(), che terrebbe
// fermi i disegni fino alla fine dell'attesa e ne farebbe uno solo.
//
// Nel registro c'e sempre un'altra riga dello stesso farmaco, la dose di ieri: senza, la
// copia terrebbe la presa per caso (LocalRepository.mirrorLogWindow) e le prove sarebbero
// cieche. Si trattengono le letture del piano, mai quelle che la registrazione fa da se.
//
// L'ordine conta: `fake-indexeddb/auto` per primo, cosi db.js trova indexedDB, e la
// bandierina del Mini prima di index.js, che sceglie la catena quando si carica.
// SENTINEL_QV_PIN_PRESA_CHE_RESTA

import 'fake-indexeddb/auto';
import { useLayoutEffect } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { configure, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { accendiIlMini, attesa } = vi.hoisted(() => {
  const accendiIlMini = () => localStorage.setItem('pharmatimer.useApiRepo', '1');
  accendiIlMini();
  return { accendiIlMini, attesa: { ms: 10_000 } };
});
// The wait for a registration, so that an answer may come after it without ten seconds.
vi.mock('../../domain/constants.js', async (vero) => {
  const costanti = await vero();
  return { ...costanti, get ATTESA_REGISTRAZIONE_MS() { return attesa.ms; } };
});

import { db } from '../../data/db.js';
import { useAppContext } from '../../state/AppContext.jsx';
import { renderWithRealProvider, waitForReady } from '../../test/renderWithRealProvider.jsx';
import { miniDiProva } from '../../test/miniDiProva.js';
import OggiView from './OggiView.jsx';

// Nothing here measures a time: on a busy computer a test ends later, and says the same.
configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const IERI = '2027-01-14';
const OGGI = '2027-01-15';
const DOMANI = '2027-01-16';
const DOPODOMANI = '2027-01-17';
const MEDROL = `${OGGI}-1-1`; // 08:00
const MEDROL_SERA = `${OGGI}-1-2`; // 23:30
const EUTIROX = `${OGGI}-2-1`; // 08:30

const POST = /^POST /;
const REGISTRO = /^GET .*\/log\?/;
// The plan reads several days; a registration, and the reread of a dose, one.
const PIANO = /^GET .*\/log\?data_from=(.+)&data_to=(?!\1)/;

const farmaco = (id, nome, dosi) => ({
  id, nome, principio_attivo: null, funzione: 'Test', tipo_frequenza: 'fisso', intervallo_ore: null, intervallo_minimo_ore: null,
  dosi_giornaliere: dosi, relazione_pasto: 'indifferente', dettaglio_pasto: null, note: null, data_inizio: '2026-12-01',
  data_fine: null, attivo: true, demo: false,
});
const orario = (id, farmaco_id, dose_numero, offset_minuti) => ({
  id, farmaco_id, dose_numero, offset_minuti, ancora_riferimento: 'assoluto', descrizione_momento: null, data_specifica: null,
});
const presaDiIeri = (id, farmaco_id, dose_numero, ora) => ({
  id, farmaco_id, data: IERI, dose_numero, ora_prevista: `${ora}:00`, ora_effettiva: `${IERI}T${ora}:00`, delta_minuti: 0,
  ora_ricalcolata: null, gap_minuti: 0, recupero_minuti: 0, stato: 'presa', note: null,
});

const carta = (key) => document.querySelector(`[data-entry-key="${key}"]`);
const haPresa = (key) => within(carta(key)).queryByLabelText('Registra dose presa') !== null;
const dicePresa = (key) => within(carta(key)).queryByTestId('spunta-presa') !== null;
const esitoDi = (key) => within(carta(key)).queryByTestId('esito-etichetta')?.textContent ?? null;
const orologio = (ora, giorno = OGGI) => vi.setSystemTime(new Date(`${giorno}T${ora.length === 5 ? `${ora}:00` : ora}`));

// One entry per drawing: the doses whose card had a button to register them, the ones
// that said "Presa", and the days of the plan.
let disegni;
function Sonda() {
  const { state } = useAppContext();
  useLayoutEffect(() => {
    const carteCon = (cosa) => new Set([...document.querySelectorAll(cosa)].map((x) => x.closest('[data-entry-key]').dataset.entryKey));
    disegni.push({
      tasto: carteCon('[aria-label="Registra dose presa"], [data-testid="registra-da-registrare"]'),
      presa: carteCon('[data-testid="spunta-presa"]'),
      giorni: new Set(state.plan.map((e) => e.dateStr)),
    });
  });
  return null;
}
/** The drawings from now on. */
const daQui = () => {
  const inizio = disegni.length;
  const quanti = (prova) => disegni.slice(inizio).filter(prova).length;
  return {
    conIlTasto: (key) => quanti((d) => d.tasto.has(key)),
    /** The button had gone, and is there again. */
    colTastoTornato: (key) => quanti((d, i, poi) => d.tasto.has(key) && poi.slice(0, i).some((x) => !x.tasto.has(key))),
    chePresa: (key) => quanti((d) => d.presa.has(key)),
    senzaIlGiorno: (giorno) => quanti((d) => !d.giorni.has(giorno)),
  };
};

let mini;
let app;

/** L'app aperta a quell'ora, sul Mini di adesso. */
async function apri(ora, giorno) {
  orologio(ora, giorno);
  app = renderWithRealProvider(<MemoryRouter><OggiView /><Sonda /></MemoryRouter>);
  await waitForReady(app.ctxRef);
  await calma();
}
/**
 * Until nothing moves any more. All that a test waits for is in this process -- the fake
 * network, the fake IndexedDB, the drawings -- so it is counted in turns of the loop, and
 * not in milliseconds: a busy computer makes too few of them in any given time.
 */
async function calma() {
  let quieti = 0;
  let prima = '';
  while (quieti < 30) {
    for (let i = 0; i < 10; i += 1) await new Promise((r) => { globalThis.setImmediate(r); });
    await new Promise((r) => { setTimeout(r, 0); });
    const adesso = `${disegni.length} ${mini.richieste.length}`;
    quieti = adesso === prima ? quieti + 1 : 0;
    prima = adesso;
  }
}
const tocca = (key) => { fireEvent.click(within(carta(key)).getByLabelText('Registra dose presa')); };
/** What is held is there: a tap reaches the network some steps later. */
const ferma = (trattenute) => waitFor(() => expect(trattenute.ferme()).toBe(1));
const fai = async (cosa) => {
  cosa();
  await calma();
};
const rileggi = () => fai(() => { void app.ctxRef.current.actions.rebuildPlan(); });
/** Il ritorno in primo piano: a giorno cambiato il piano si rifa. */
const torna = () => fai(() => { window.dispatchEvent(new Event('focus')); });
const nellaCopia = async (key) => (await db.log_assunzioni.toArray())
  .filter((l) => `${l.data}-${l.farmaco_id}-${l.dose_numero}` === key).map((l) => l.stato);
// Not awaited: the plan it reads at the end may never come.
const rileggiGliEsiti = () => fai(() => { void app.ctxRef.current.actions.rileggiEsiti(); });
/** PRESA: the Mini writes it, the answer is lost, and nothing else of the log can be read. */
async function rispostaPersa(key) {
  const post = mini.trattieni(POST);
  mini.spegni(REGISTRO);
  tocca(key);
  await ferma(post);
  await fai(post.perdi);
  post.basta();
  await waitFor(() => expect(esitoDi(key)).toBe('Da verificare'));
}
/**
 * A presa of the 08:00 left by the old queue, whose answer had been lost. The phone wrote its
 * row at the tap; undone since on this phone, that row is open.
 */
async function rimasta(stato) {
  const riga = {
    farmaco_id: 1, data: OGGI, dose_numero: 1, ora_prevista: '08:00', ora_effettiva: `${OGGI}T08:02:00`, delta_minuti: 2,
    ora_ricalcolata: null, gap_minuti: 0, recupero_minuti: 0, stato: 'presa', note: null,
  };
  await db.log_assunzioni.add({ ...riga, stato, ora_effettiva: stato === 'presa' ? riga.ora_effettiva : null });
  return db.outbox.add({
    stato: 'pending', op: 'presa', client_op_id: 'targa', logs: [riga], farmaco_id: 1, data: OGGI, dose_numero: 1,
    created_at: `${OGGI}T07:02:00.000Z`, attempts: 0, parked_reason: null, parked_at: null,
  });
}
/** The other phone of the person registers the 08:00. */
const altroTelefono = () => mini.altrove(1, 'presa', {
  data: OGGI, dose_numero: 1, ora_prevista: '08:00', ora_effettiva: `${OGGI}T08:20:00`, delta_minuti: 20,
});

beforeEach(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = false;
  vi.useFakeTimers({ toFake: ['Date'] });
  localStorage.clear();
  accendiIlMini();
  localStorage.setItem('pharmatimer.userToken', 'prova');
  if (!db.isOpen()) await db.open();
  await Promise.all([db.farmaci, db.orari_base, db.log_assunzioni, db.outbox, db.impostazioni_app].map((t) => t.clear()));
  attesa.ms = 10_000;
  disegni = [];
  mini = miniDiProva({
    farmaci: [farmaco(1, 'Medrol 16mg', 2), farmaco(2, 'Eutirox 50', 1)],
    orari: [orario(11, 1, 1, 480), orario(12, 1, 2, 1410), orario(21, 2, 1, 510)],
    registro: [presaDiIeri(1, 1, 1, '08:00'), presaDiIeri(2, 1, 2, '23:30'), presaDiIeri(3, 2, 1, '08:30')],
  });
  vi.stubGlobal('fetch', mini.fetch);
});
afterEach(async () => {
  app.unmount();
  // The guardian is one for the whole file, and sends one registration at a time: what a
  // test has left on its way would hold the ones of the next.
  mini.libera();
  await calma();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

describe('un tocco mentre il piano si rilegge (avviso 15, sequenza A)', () => {
  it('il registro chiesto prima del tocco arriva dopo la conferma: la dose resta Presa', async () => {
    // SENTINEL_QV_PIN_SEQUENZA_A
    await apri('08:35');
    const vecchia = mini.trattieni(PIANO);
    await rileggi();
    vecchia.basta();
    const poi = daQui();
    tocca(MEDROL);
    await waitFor(() => expect(mini.mandate(POST)).toHaveLength(1));
    await calma();
    expect([dicePresa(MEDROL), esitoDi(MEDROL)]).toEqual([true, null]);

    await fai(vecchia.lascia);
    expect(dicePresa(MEDROL)).toBe(true);
    expect(poi.conIlTasto(MEDROL)).toBe(0);
    expect(await nellaCopia(MEDROL)).toEqual(['presa']);
  });

  it('e se arriva mentre la registrazione e in corso, alla conferma la dose e Presa', async () => {
    await apri('08:35');
    const vecchia = mini.trattieni(PIANO);
    const post = mini.trattieni(POST);
    await rileggi();
    vecchia.basta();
    const poi = daQui();
    tocca(MEDROL);
    await ferma(post);
    await fai(vecchia.lascia);
    expect([haPresa(MEDROL), esitoDi(MEDROL)]).toEqual([false, 'Registrazione in corso…']);

    await fai(post.lascia);
    await waitFor(() => expect(esitoDi(MEDROL)).toBeNull());
    expect(dicePresa(MEDROL)).toBe(true);
    expect(poi.conIlTasto(MEDROL)).toBe(0);
  });

  it('due riletture, e la piu vecchia arriva per ultima: non vince, ne a schermo ne nella copia', async () => {
    // SENTINEL_QV_PIN_DUE_RILETTURE
    await apri('08:35');
    const prima = mini.trattieni(PIANO);
    await rileggi();
    prima.basta();
    altroTelefono();
    await rileggi();
    expect(dicePresa(MEDROL)).toBe(true);

    const poi = daQui();
    await fai(prima.lascia);
    expect(dicePresa(MEDROL)).toBe(true);
    expect(poi.conIlTasto(MEDROL)).toBe(0);
    expect(await nellaCopia(MEDROL)).toEqual(['presa']);
  });

  it('il verso opposto: una rilettura chiesta dopo la conferma vince, e la presa annullata da un altro telefono torna aperta', async () => {
    // SENTINEL_QV_PIN_CHIESTA_DOPO
    await apri('08:35');
    tocca(MEDROL);
    await calma();
    expect(dicePresa(MEDROL)).toBe(true);
    mini.altrove(1, 'undo', { data: OGGI, dose_numero: 1 });
    await rileggi();
    expect(haPresa(MEDROL)).toBe(true);
    expect(await nellaCopia(MEDROL)).toEqual(['prevista']);
  });
});

describe('due dosi di fila, e una non riesce (avviso 15, sequenza B)', () => {
  it('non riesce la prima: la seconda resta Presa', async () => {
    // SENTINEL_QV_PIN_SEQUENZA_B
    await apri('08:35');
    const post = mini.trattieni(POST, { allAndata: true });
    tocca(MEDROL);
    const poi = daQui();
    tocca(EUTIROX);
    const registro = mini.trattieni(PIANO);
    await ferma(post);
    await fai(() => post.perdi(1));
    // La prima si dice da verificare, il piano si richiede, e la seconda parte solo adesso.
    await waitFor(() => expect([post.ferme(), registro.ferme()]).toEqual([1, 2]));
    expect(esitoDi(MEDROL)).toBe('Da verificare');

    await fai(post.lascia);
    await waitFor(() => expect(esitoDi(EUTIROX)).toBeNull());
    await fai(registro.lascia);
    expect(dicePresa(EUTIROX)).toBe(true);
    expect(poi.conIlTasto(EUTIROX)).toBe(0);
  });

  it('non riesce nessuna delle due: nemmeno la prima torna Presa', async () => {
    await apri('08:35');
    const post = mini.trattieni(POST, { allAndata: true });
    tocca(MEDROL);
    tocca(EUTIROX);
    mini.trattieni(PIANO);
    await ferma(post);
    await fai(() => post.perdi(1));
    await waitFor(() => expect(post.ferme()).toBe(1));
    const poi = daQui();
    await fai(() => post.perdi(1));
    await waitFor(() => expect(esitoDi(EUTIROX)).toBe('Da verificare'));
    expect([MEDROL, EUTIROX].map((k) => [dicePresa(k), haPresa(k), esitoDi(k)])).toEqual([
      [false, false, 'Da verificare'], [false, false, 'Da verificare'],
    ]);
    expect(poi.chePresa(MEDROL)).toBe(0);
  });
});

// ============================================================
// Warning 6: the outcome of a dose went away before the plan knew of the presa, and the card
// had PRESA again until the plan was read. That read has no time limit, and if it falls it
// gives the copy, that did not have the presa either.
// ============================================================
describe.each([
  ['la lettura del piano non finisce mai', () => mini.trattieni(PIANO)],
  ['la lettura del piano cade sulla copia', () => mini.spegni(PIANO)],
])('un esito se ne va col suo piano (avviso 6), e %s', (come, senzaPiano) => {
  const laDose = (key) => [dicePresa(key), esitoDi(key)];

  it(`posto 1, la risposta si era persa, e la rilettura del minuto trova la presa: ${come}`, async () => {
    // SENTINEL_QV_PIN_POSTO_1
    await apri('08:35');
    const poi = daQui();
    await rispostaPersa(MEDROL);
    mini.riaccendi();
    senzaPiano();
    orologio('08:37');
    await rileggiGliEsiti();
    expect(laDose(MEDROL)).toEqual([true, null]);
    expect(poi.conIlTasto(MEDROL)).toBe(0);
    expect(await nellaCopia(MEDROL)).toEqual(['presa']);
  });

  it(`posto 2, la risposta si perde, e la rilettura subito dopo trova la presa: ${come}`, async () => {
    // SENTINEL_QV_PIN_POSTO_2
    await apri('08:35');
    const poi = daQui();
    const post = mini.trattieni(POST);
    senzaPiano();
    tocca(MEDROL);
    await ferma(post);
    await fai(post.perdi);
    await waitFor(() => expect(esitoDi(MEDROL)).toBeNull());
    expect(laDose(MEDROL)).toEqual([true, null]);
    expect(poi.conIlTasto(MEDROL)).toBe(0);
    expect(await nellaCopia(MEDROL)).toEqual(['presa']);
  });

  it(`posto 3, la risposta arriva dopo i 10 secondi: ${come}`, async () => {
    // SENTINEL_QV_PIN_POSTO_3
    await apri('08:35');
    const poi = daQui();
    const post = mini.trattieni(POST, { allAndata: true });
    attesa.ms = 20;
    tocca(MEDROL);
    await waitFor(() => expect(esitoDi(MEDROL)).toBe('Da verificare'));
    await calma();
    senzaPiano();
    await fai(post.lascia);
    await waitFor(() => expect(esitoDi(MEDROL)).toBeNull());
    expect(laDose(MEDROL)).toEqual([true, null]);
    expect(poi.conIlTasto(MEDROL)).toBe(0);
  });

  it.each([
    ['la riga del tocco e ancora nella copia', 'presa'],
    ['la riga della copia e aperta', 'prevista'],
  ])(`posto 4, «Elimina» su una rimasta che era gia arrivata, %s: ${come}`, async (_riga, stato) => {
    // SENTINEL_QV_PIN_POSTO_4
    const id = await rimasta(stato);
    altroTelefono();
    await apri('08:35');
    senzaPiano();
    const poi = daQui();
    await fai(() => { void app.ctxRef.current.actions.eliminaRimasta(id); });
    expect(laDose(MEDROL)).toEqual([true, null]);
    // With the row open the card had it before the tap too: nobody knew. It does not come back.
    expect(poi.colTastoTornato(MEDROL)).toBe(0);
  });

  it(`posto 5, gia presa da un altro telefono e rifiutata qui, e Presa con la scritta del rifiuto: ${come}`, async () => {
    // SENTINEL_QV_PIN_POSTO_5
    await apri('08:35');
    altroTelefono();
    senzaPiano();
    const poi = daQui();
    tocca(MEDROL);
    await calma();
    expect(dicePresa(MEDROL)).toBe(true);
    const card = within(carta(MEDROL));
    expect(card.getByTestId('esito-registrazione')).toBeInTheDocument();
    expect(carta(MEDROL)).toHaveTextContent('08:20');
    expect(poi.conIlTasto(MEDROL)).toBe(0);
    await fai(() => { fireEvent.click(card.getByTestId('esito-ho-letto')); });
    expect(laDose(MEDROL)).toEqual([true, null]);
    expect(await nellaCopia(MEDROL)).toEqual(['presa']);
  });

  it(`un sesto posto, «Registra con l ora» su una dose che intanto l altro telefono ha registrato: ${come}`, async () => {
    // SENTINEL_QV_PIN_POSTO_6
    await apri('08:35');
    const post = mini.trattieni(POST, { allAndata: true });
    mini.spegni(REGISTRO);
    tocca(MEDROL);
    await ferma(post);
    await fai(post.perdi);
    post.basta();
    mini.riaccendi();
    orologio('08:37');
    await rileggiGliEsiti();
    expect(esitoDi(MEDROL)).toBe('Non registrata');

    altroTelefono();
    senzaPiano();
    const poi = daQui();
    await fai(() => {
      void app.ctxRef.current.actions.correggiAPresa(MEDROL, { dataEffettiva: OGGI, oraEffettiva: '08:35' });
    });
    expect(dicePresa(MEDROL)).toBe(true);
    expect(poi.conIlTasto(MEDROL)).toBe(0);
    expect(mini.mandate(POST)).toHaveLength(1);
  });

  // The sister of place 4. No outcome is on its card to hold PRESA back: the Mini says that
  // the dose is taken to the list of the elements left, and the card must hear it too.
  it.each([
    ['che il Mini registra', () => {}, 1],
    ['che il Mini ha gia dall altro telefono', altroTelefono, 0],
  ])(`un settimo posto, «Invia adesso» su una rimasta %s: ${come}`, async (_che, prima, mandate) => {
    // SENTINEL_QV_PIN_POSTO_7
    const id = await rimasta('prevista');
    prima();
    await apri('08:35');
    senzaPiano();
    const poi = daQui();
    await fai(() => { void app.ctxRef.current.actions.inviaRimasta(id); });
    expect(laDose(MEDROL)).toEqual([true, null]);
    expect(poi.colTastoTornato(MEDROL)).toBe(0);
    expect(mini.mandate(POST)).toHaveLength(mandate);
  });
});

describe('a cavallo di mezzanotte, e il giorno dopo', () => {
  it('PRESA alle 23:59, il piano nuovo alle 00:00, e alle 00:00:09 il gesto non riesce: domani c e ancora', async () => {
    // SENTINEL_QV_PIN_FOTO_DI_IERI
    await apri('23:59');
    const post = mini.trattieni(POST, { allAndata: true });
    tocca(MEDROL_SERA);
    orologio('00:00', DOMANI);
    await torna();
    expect(app.ctxRef.current.state.plan.some((e) => e.dateStr === DOPODOMANI)).toBe(true);

    const poi = daQui();
    mini.trattieni(PIANO);
    orologio('00:00:09', DOMANI);
    await fai(post.perdi);
    await waitFor(() => expect(esitoDi(MEDROL_SERA)).toBe('Da verificare'));
    expect(poi.senzaIlGiorno(DOPODOMANI)).toBe(0);
    expect(poi.conIlTasto(MEDROL_SERA)).toBe(0);
  });

  it('PRESA alle 23:59:50, confermata alle 00:00:05 mentre si rilegge il giorno nuovo: Presa, una volta sola, sotto ieri', async () => {
    // SENTINEL_QV_PIN_CONFERMA_A_MEZZANOTTE
    await apri('23:59:50');
    const post = mini.trattieni(POST, { allAndata: true });
    const poi = daQui();
    tocca(MEDROL_SERA);
    const giornoNuovo = mini.trattieni(PIANO);
    orologio('00:00', DOMANI);
    await torna();
    orologio('00:00:05', DOMANI);
    await fai(post.lascia);
    await fai(giornoNuovo.lascia);
    await waitFor(() => expect(app.ctxRef.current.state.lastBuiltForDay).toBe(DOMANI));
    expect(document.querySelectorAll(`[data-entry-key="${MEDROL_SERA}"]`)).toHaveLength(1);
    expect(dicePresa(MEDROL_SERA)).toBe(true);
    expect(poi.conIlTasto(MEDROL_SERA)).toBe(0);
  });

  it('«Da verificare» alle 23:58, il Mini la trova alle 23:59 e l app si chiude: alle 09:00 senza rete e Presa', async () => {
    // SENTINEL_QV_PIN_TROVATA_E_CHIUSA
    await apri('23:58');
    await rispostaPersa(MEDROL_SERA);
    mini.riaccendi();
    mini.trattieni(PIANO);
    orologio('23:59:30');
    await rileggiGliEsiti();
    app.unmount();

    mini.spegni(/./);
    await apri('09:00', DOMANI);
    expect([dicePresa(MEDROL_SERA), esitoDi(MEDROL_SERA)]).toEqual([true, null]);
    expect(within(carta(MEDROL_SERA)).queryByTestId('registra-da-registrare')).toBeNull();
  });

  it('presa la sera e annullata nella notte da un altro telefono: al mattino vince la rilettura', async () => {
    await apri('23:35');
    tocca(MEDROL_SERA);
    await calma();
    expect(dicePresa(MEDROL_SERA)).toBe(true);
    mini.altrove(1, 'undo', { data: OGGI, dose_numero: 2 });
    orologio('07:30', DOMANI);
    await torna();
    expect(dicePresa(MEDROL_SERA)).toBe(false);
    expect(within(carta(MEDROL_SERA)).getByTestId('registra-da-registrare')).toBeInTheDocument();
  });
});
