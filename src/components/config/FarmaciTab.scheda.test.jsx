// ============================================================
// La scheda del farmaco non cambia e non perde dati senza dirlo, e dice perche
// «Salva» e spento: causa 14, decisioni 4, 5, 6 e 8 del 31/12/2026.
// SENTINEL_FO_PIN_SCHEDA
// ============================================================
// Oggi e il 13 gennaio 2027. Le regole da sole sono in domain/schedaFarmaco.test.js; che
// cosa si aggiorna da se, e dopo quanto, in FarmaciTab.tempo.test.jsx.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, configure, fireEvent, screen, within } from '@testing-library/react';
import { renderWithProvider } from '../../test/renderHelpers.jsx';
import { ORE_TENUTE_LS_KEY } from '../../data/repository/oreTenuteStore.js';
import { buildMultiDayPlan } from '../../domain/planBuilder.js';
import { firmaOrari } from '../../domain/firmaOrari.js';
import {
  IERI, OGGI, DOMANI, DOPODOMANI, PROFILI, FARMACO, al, date, farmacoDi, fisse, riga, rigaDelLog,
} from '../../test/orariDiProva.js';
import FarmaciTab from './FarmaciTab.jsx';

configure({ getElementError: (messaggio) => new Error(String(messaggio).split('\n')[0]) });

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(al(OGGI, '10:00'));
});
afterEach(() => vi.useRealTimers());

const scheda = () => screen.getByTestId('farmaco-drawer');
const tasto = (nome, dove = scheda()) => within(dove).getByRole('button', { name: nome });
const salva = () => tasto(/^salva$/i);
const piede = () => salva().closest('footer');
const tocca = async (elemento) => { await act(async () => { fireEvent.click(elemento); }); };
const scrivi = (campo, valore, dove = scheda()) => (
  fireEvent.change(within(dove).getByLabelText(campo), { target: { value: valore } })
);
const orario = (n) => within(scheda()).getByTestId(`orario-row-${n - 1}`);
const quantiOrari = () => within(scheda()).queryAllByTestId(/^orario-row-/).length;
const giorno = (n) => within(scheda()).getByTestId(`occorrenza-row-${n - 1}`);
const quantiGiorni = () => within(scheda()).queryAllByTestId(/^occorrenza-row-/).length;
const ora = (n) => within(orario(n)).getByLabelText('Orario').value;

/** Un farmaco che c'e gia, aperto nella sua scheda. */
async function modifica(righe, { farmaco = {}, registro = [], tenute = {}, actions = {}, stato = {} } = {}) {
  const f = { ...FARMACO, ...farmacoDi(righe), ...farmaco };
  const orari = righe.map((r, i) => ({ id: i + 1, farmaco_id: 1, ...r }));
  const plan = buildMultiDayPlan({
    profilo: PROFILI[0], farmaci: [f], orari, logAssunzioni: registro, startDate: IERI, numDays: 3, oreTenute: tenute,
  });
  renderWithProvider(<FarmaciTab />, {
    stateOverrides: { farmaci: [f], orari, profili: PROFILI, profiloAttivo: PROFILI[0], plan, lastBuiltForDay: OGGI, ...stato },
    actions,
  });
  await tocca(within(screen.getByTestId('farmaco-card-1')).getByRole('button'));
}

/** Una scheda nuova, coi campi obbligatori compilati. */
async function nuova(tipo, actions = {}) {
  renderWithProvider(<FarmaciTab />, { stateOverrides: { farmaci: [], profili: PROFILI, profiloAttivo: PROFILI[0] }, actions });
  await tocca(screen.getByRole('button', { name: /nuovo farmaco/i }));
  scrivi(/^Nome/, 'Medrol 16mg');
  await tocca(within(scheda()).getByLabelText(tipo));
  scrivi(/^Relazione/, 'dopo');
}

/** «Salva» e spento, e il piede fermo in basso dice perche. */
function spentoPerche(testo) {
  expect(salva()).toBeDisabled();
  expect(within(piede()).getByText(testo)).toBeInTheDocument();
  expect(piede()).toHaveClass('sticky', 'bottom-0');
}

describe('il numero di dosi', () => {
  it('a campo vuoto non cambia niente, e «Salva» si spegne dicendo perche', async () => {
    // SENTINEL_FO_PIN_CAMPO_VUOTO
    await modifica(fisse('08:00', '14:00', '20:00'));
    for (const valore of ['', '0', '2.5']) {
      scrivi('Dosi giornaliere', valore);
      expect(quantiOrari()).toBe(3);
      spentoPerche('Scrivi quante dosi al giorno: un numero intero, da 1 in su.');
    }
    scrivi('Dosi giornaliere', '3');
    expect([1, 2, 3].map(ora)).toEqual(['08:00', '14:00', '20:00']);
  });

  it('gli orari tolti restano da parte tutti, e tornano prima di quelli nuovi', async () => {
    await modifica(fisse('08:00', '14:00', '20:00'));
    scrivi('Dosi giornaliere', '2');
    scrivi('Dosi giornaliere', '1');
    expect(within(scheda()).getByText('2 orari rimossi')).toBeInTheDocument();
    scrivi('Dosi giornaliere', '4');
    expect([1, 2, 3].map(ora)).toEqual(['08:00', '14:00', '20:00']);
    expect(within(scheda()).queryByText(/orari rimossi/)).not.toBeInTheDocument();
    spentoPerche("Manca l'ora della dose 4.");
  });

  it('l ora di una dose aggiunta la sceglie la persona, e finche manca non si salva', async () => {
    // SENTINEL_FO_PIN_DOSE_SENZA_ORA
    const addFarmaco = vi.fn().mockResolvedValue({ ok: true, id: 9 });
    await nuova('Fisso', { addFarmaco });
    scrivi('Dosi giornaliere', '2');
    expect(within(orario(2)).getByLabelText('Rispetto a')).toHaveDisplayValue('Scegli');
    spentoPerche("Manca l'ora della dose 2.");
    scrivi('Rispetto a', 'assoluto', orario(2));
    expect(ora(2)).toBe('');
    spentoPerche("Manca l'ora della dose 2.");
    scrivi('Orario', '20:00', orario(2));
    await tocca(salva());
    expect(addFarmaco.mock.calls[0][1].map((o) => o.ora_prevista)).toEqual(['07:30', '20:00']);
  });

  it('a intervallo, con gli orari specifici, la dose aggiunta continua il passo come prima', async () => {
    await modifica(fisse('06:00', '14:00'), { farmaco: { tipo_frequenza: 'intervallo', intervallo_ore: 8 } });
    scrivi('Dosi giornaliere', '3');
    expect([1, 2, 3].map(ora)).toEqual(['06:00', '14:00', '22:00']);
    expect(salva()).toBeEnabled();
  });

  it('due dosi alla stessa ora non si salvano, anche se una e scritta col pasto', async () => {
    await modifica(fisse('08:00', '14:00', '20:00'));
    scrivi('Orario', '08:00', orario(3));
    spentoPerche('Le dosi 1 e 3 sono alla stessa ora, le 08:00: cambiane una.');
    scrivi('Rispetto a', 'colazione', orario(3));
    expect(salva()).toBeEnabled();
    scrivi('Offset (min)', '30', orario(3));
    spentoPerche('Le dosi 1 e 3 sono alla stessa ora, le 08:00: cambiane una.');
  });

  it('un ora cancellata manca: non diventa mezzanotte, ne lo scarto zero', async () => {
    // SENTINEL_FO_PIN_ORA_CANCELLATA
    await modifica([riga(1, '08:00'), { ...riga(2, '00:00'), ancora_riferimento: 'cena', offset_minuti: 15 }]);
    scrivi('Orario', '', orario(1));
    expect(ora(1)).toBe('');
    spentoPerche("Manca l'ora della dose 1.");
    scrivi('Orario', '09:00', orario(1));
    scrivi('Offset (min)', '', orario(2));
    spentoPerche('Dose 2: in «Offset (min)» scrivi i minuti, oppure 0.');
  });
});

describe('gli orari che la scheda non ha', () => {
  it('da date specifiche a orari fissi le date non diventano orari di ogni giorno', async () => {
    // SENTINEL_FO_PIN_DA_DATE_A_FISSI
    await modifica(date([DOMANI, '08:00', '20:00'], [DOPODOMANI, '08:00', '20:00']));
    await tocca(within(scheda()).getByLabelText('Fisso'));
    expect(quantiOrari()).toBe(2);
    spentoPerche("Manca l'ora delle dosi 1 e 2.");
  });

  it('un farmaco senza orari non ne finge uno a colazione', async () => {
    await modifica([], { farmaco: { dosi_giornaliere: 1 } });
    expect(within(orario(1)).getByLabelText('Rispetto a')).toHaveDisplayValue('Scegli');
    spentoPerche("Manca l'ora della dose 1.");
  });
});

describe('la compilazione guidata', () => {
  const guida = () => within(scheda()).getByTestId('occorrenze-wizard');
  const apriGuida = () => tocca(within(scheda()).getByTestId('occorrenze-wizard-start'));
  const avanti = () => tocca(tasto(/avanti/i, guida()));
  async function finoAlRiepilogo(quale) {
    scrivi('Giorno', quale, guida());
    await avanti();
    await avanti();
    scrivi('Orario', '09:00', guida());
    await avanti();
  }
  const A_META = "Stai aggiungendo un giorno: tocca «Va bene» per metterlo nell'elenco, o «Annulla» nella guida.";

  it('«Va bene» mette il giorno nell elenco subito, e «Annulla» toglie solo quello non finito', async () => {
    // SENTINEL_FO_PIN_GUIDA_VA_BENE
    await nuova('Date specifiche');
    await apriGuida();
    await finoAlRiepilogo(DOMANI);
    await tocca(tasto('Va bene', guida()));
    expect(within(giorno(1)).getByLabelText('Data')).toHaveValue(DOMANI);
    expect(salva()).toBeEnabled();

    await tocca(tasto(/aggiungi/i, guida()));
    await finoAlRiepilogo(DOPODOMANI);
    spentoPerche(A_META);
    await tocca(tasto('Annulla', guida()));
    expect(within(scheda()).queryByTestId('occorrenze-wizard')).not.toBeInTheDocument();
    expect(quantiGiorni()).toBe(1);
    expect(salva()).toBeEnabled();
  });

  it('«Annulla» c e in ogni passo che ha un giorno a meta', async () => {
    await nuova('Date specifiche');
    await apriGuida();
    expect(tasto('Annulla', guida())).toBeInTheDocument();
    scrivi('Giorno', DOMANI, guida());
    for (let passo = 0; passo < 3; passo += 1) {
      await avanti();
      expect(tasto('Annulla', guida())).toBeInTheDocument();
      if (passo === 1) scrivi('Orario', '09:00', guida());
    }
  });

  it('un giorno a meta conta come una modifica: chiudendo la scheda lo chiede', async () => {
    await modifica(date([DOMANI, '08:00']));
    await apriGuida();
    scrivi('Giorno', DOPODOMANI, guida());
    spentoPerche(A_META);
    await tocca(tasto('Annulla', piede()));
    expect(screen.getByTestId('unsaved-changes-modal')).toBeInTheDocument();
  });
});

describe('le date specifiche', () => {
  it('una data nuova gia passata non si salva nemmeno modificando; quelle gia salvate restano', async () => {
    // SENTINEL_FO_PIN_DATA_PASSATA
    await modifica(date([IERI, '08:00'], [DOMANI, '08:00']), { registro: [rigaDelLog(IERI, 1, '08:00')] });
    await tocca(tasto(/aggiungi data/i));
    scrivi('Data', IERI, giorno(3));
    scrivi('Orario', '20:00', giorno(3));
    spentoPerche('Il 12 gennaio è già passato: scegli un altro giorno.');
    scrivi('Data', DOPODOMANI, giorno(3));
    expect(salva()).toBeEnabled();
  });

  it('su uno schermo stretto la riga di una data va a capo: il tasto che la toglie non esce', async () => {
    // SENTINEL_FO_PIN_TOGLI_DATA -- senza impaginazione si guarda la struttura che lo fa.
    await modifica(date([DOMANI, '08:00']));
    expect(giorno(1)).toHaveClass('flex', 'flex-wrap');
    expect(giorno(1)).toContainElement(tasto('Rimuovi data 1'));
  });

  it('una riga a meta dice che cosa manca', async () => {
    await modifica(date([DOMANI, '08:00']));
    await tocca(tasto(/aggiungi data/i));
    spentoPerche("C'è una riga senza giorno e senza ora: completala, o toglila.");
    scrivi('Data', DOPODOMANI, giorno(2));
    spentoPerche("Manca l'ora del 15 gennaio.");
  });
});

describe('le date che non compariranno in Oggi: si dice prima di salvare', () => {
  // SENTINEL_FO_PIN_NON_COMPARIRA -- scelta 4 A e correzione f.
  const dette = () => within(piede()).queryAllByText(/non comparirà/).map((p) => p.textContent);

  it('in un farmaco nuovo: quella di oggi con l ora gia passata, e solo quella', async () => {
    await nuova('Date specifiche');
    scrivi('Data', OGGI, giorno(1));
    scrivi('Orario', '08:00', giorno(1));
    expect(dette()).toEqual(['La dose di oggi delle 08:00 non comparirà: la sua ora è già passata.']);
    expect(salva()).toBeEnabled();
    scrivi('Orario', '18:00', giorno(1));
    expect(dette()).toEqual([]);
  });

  it('la stessa dose di una gia registrata: dice anche che cosa fare se e un altra', async () => {
    await modifica(date([OGGI, '08:00']), { registro: [rigaDelLog(OGGI, 1, '08:00')] });
    scrivi('Orario', '14:00', giorno(1));
    expect(dette()).toEqual([
      "La dose di oggi delle 14:00 non comparirà: è la stessa di quella di oggi delle 08:00, già registrata. Se invece è un'altra dose, rimetti nell'elenco anche quella delle 08:00.",
    ]);
    // Rimessa, la 14:00 e un'altra dose, e compare.
    await tocca(tasto(/^\+ orario/i));
    scrivi('Orario', '08:00', giorno(2));
    expect(dette()).toEqual([]);
  });

  /** Un cambio prima ha lasciato cosi questi giorni: il numero, l'ora e, se e un'altra, il giorno e l'ora scritti. */
  function tiene(righe, giorni) {
    const programma = { farmaco: { ...FARMACO, ...farmacoDi(righe) }, orari: righe, profilo: PROFILI[0] };
    const tenuti = Object.entries(giorni).map(([data, dosi]) => [data, {
      dosi: dosi.map(([numero, hhmm, alPostoDi]) => ({ numero, ora: hhmm, momento: null, data, ...(alPostoDi ? { alPostoDi } : {}) })),
      usati: dosi.map(([numero]) => numero),
    }]);
    const tenute = { 1: [{ firma: firmaOrari(programma), giorni: Object.fromEntries(tenuti) }] };
    localStorage.setItem(ORE_TENUTE_LS_KEY, JSON.stringify(tenute));
    return tenute;
  }

  it('la stessa di una che un cambio prima aveva gia spostato: basta rimetterla', async () => {
    // SENTINEL_FO_PIN_BASTA_RIMETTERLA -- la 08:00 presa era diventata 12:00. Che cosi si faccia, in cambioOrario.test.js.
    vi.setSystemTime(al(OGGI, '09:00'));
    const righe = date([OGGI, '10:00', '12:00']);
    await modifica(righe, {
      registro: [rigaDelLog(OGGI, 1, '08:00')], tenute: tiene(righe, { [OGGI]: [[1, '08:00', `${OGGI} 12:00`], [2, '10:00']] }),
    });
    expect(dette()).toEqual([]);
    scrivi('Orario', '13:00', giorno(2));
    expect(dette()).toEqual([
      "La dose di oggi delle 13:00 non comparirà: è la stessa di quella di oggi delle 08:00, già registrata. Se invece è un'altra dose, rimetti nell'elenco anche quella delle 08:00.",
    ]);
    await tocca(tasto(/^\+ orario/i));
    scrivi('Orario', '08:00', giorno(3));
    expect(dette()).toEqual([]);
    scrivi('Orario', '12:00', giorno(2));
    expect(dette()).toEqual([]);
    expect(salva()).toBeEnabled();
  });

  it('rimessa quella di prima, l altra e una dose sua: se non compare lo dice, anche se nell elenco c era gia', async () => {
    // SENTINEL_FO_PIN_DATA_LASCIATA -- la 14:00, presa alle 11:00, era diventata 12:30.
    vi.setSystemTime(al(OGGI, '11:10'));
    const righe = date([OGGI, '08:00', '12:30']);
    await modifica(righe, {
      registro: [rigaDelLog(OGGI, 1, '08:00'), rigaDelLog(OGGI, 2, '14:00', { ora_effettiva: `${OGGI}T11:00:00` })],
      tenute: tiene(righe, { [OGGI]: [[1, '08:00'], [2, '14:00', `${OGGI} 12:30`]] }),
    });
    await tocca(tasto(/^\+ orario/i));
    scrivi('Orario', '14:00', giorno(3));
    expect(dette()).toEqual(['La dose di oggi delle 12:30 non comparirà: è troppo vicina a quella delle 11:00.']);
  });

  it('una data di ieri si rimette solo se e proprio quella di una dose che si vede ancora in Oggi', async () => {
    // SENTINEL_FO_PIN_DATA_DI_IERI -- risposta 2 dell 1/1/2027: la 23:00 di ieri, presa, era diventata la 10:30 di oggi.
    const righe = date([OGGI, '10:30']);
    await modifica(righe, {
      registro: [rigaDelLog(IERI, 1, '23:00')], tenute: tiene(righe, { [IERI]: [[1, '23:00', `${OGGI} 10:30`]], [OGGI]: [] }),
    });
    scrivi('Orario', '11:00', giorno(1));
    expect(dette()).toEqual([
      "La dose di oggi delle 11:00 non comparirà: è la stessa di quella di ieri delle 23:00, già registrata. Se invece è un'altra dose, rimetti nell'elenco anche quella di ieri delle 23:00.",
    ]);
    await tocca(tasto(/aggiungi data/i));
    scrivi('Data', IERI, giorno(2));
    spentoPerche("Manca l'ora del 12 gennaio.");
    scrivi('Orario', '22:00', giorno(2));
    spentoPerche('Il 12 gennaio è già passato: scegli un altro giorno.');
    scrivi('Orario', '23:00', giorno(2));
    expect(salva()).toBeEnabled();
    expect(dette()).toEqual([]);
    scrivi('Data', '2027-01-11', giorno(2));
    spentoPerche("L'11 gennaio è già passato: scegli un altro giorno.");
  });

  it('una data che c era gia non ha niente da dire, nemmeno se un cambio prima la tiene a un altra ora', async () => {
    // SENTINEL_FO_PIN_DATA_GIA_DETTA -- la 20:00 resta perche le 18:00 erano passate: lo ha detto il foglio, allora.
    vi.setSystemTime(al(OGGI, '19:00'));
    const righe = date([OGGI, '08:00', '18:00']);
    await modifica(righe, {
      registro: [rigaDelLog(OGGI, 1, '08:00')], tenute: tiene(righe, { [OGGI]: [[1, '08:00'], [2, '20:00', `${OGGI} 18:00`]] }),
    });
    await tocca(tasto(/aggiungi data/i));
    scrivi('Data', DOMANI, giorno(3));
    scrivi('Orario', '08:00', giorno(3));
    expect(salva()).toBeEnabled();
    expect(dette()).toEqual([]);
  });

  it('la stessa dose di una passata e non registrata, in un altro giorno', async () => {
    await modifica(date([IERI, '23:00']));
    scrivi('Data', OGGI, giorno(1));
    scrivi('Orario', '10:30', giorno(1));
    expect(dette()).toEqual([
      "La dose di oggi delle 10:30 non comparirà: è la stessa di quella di ieri delle 23:00, già passata. Se invece è un'altra dose, rimetti nell'elenco anche quella di ieri delle 23:00.",
    ]);
  });

  it('troppo vicina a un altra, o gia passata mentre la vecchia resta', async () => {
    vi.setSystemTime(al(OGGI, '19:00'));
    await modifica(date([OGGI, '08:00', '20:00']), {
      registro: [rigaDelLog(OGGI, 1, '08:00', { ora_effettiva: `${OGGI}T17:00:00` })],
    });
    scrivi('Orario', '19:30', giorno(2));
    expect(dette()).toEqual(['La dose di oggi delle 19:30 non comparirà: è troppo vicina a quella delle 17:00. Resta quella di oggi delle 20:00.']);
    scrivi('Orario', '18:00', giorno(2));
    expect(dette()).toEqual(['La dose di oggi delle 18:00 non comparirà: la sua ora è già passata. Resta quella di oggi delle 20:00.']);
  });

  it('di una dose di domani che resta alla vecchia ora parla il foglio, dopo: la scheda e quella di prima', async () => {
    // SENTINEL_QV_PIN_SCHEDA_COM_ERA -- decisione 6 dell 1/1/2027. Le 14:00 di oggi sono gia passate.
    vi.setSystemTime(al(OGGI, '15:00'));
    await modifica(date([DOMANI, '01:00']));
    scrivi('Data', OGGI, giorno(1));
    scrivi('Orario', '14:00', giorno(1));
    expect(dette()).toEqual([]);
  });
});

describe('l inizio portato indietro', () => {
  const AVVISO = 'Le dosi già passate non compaiono: si parte dalla prossima.';

  it('le dosi gia passate non compaiono, e lo dice', async () => {
    await modifica(fisse('08:00', '20:00'), { farmaco: { data_inizio: DOPODOMANI } });
    expect(within(scheda()).queryByText(AVVISO)).not.toBeInTheDocument();
    scrivi('Data inizio', IERI);
    expect(within(scheda()).getByText(AVVISO)).toBeInTheDocument();
    scrivi('Data inizio', DOMANI);
    expect(within(scheda()).queryByText(AVVISO)).not.toBeInTheDocument();
  });

  it('se la terapia era gia cominciata prima di ieri non cambia niente, e non lo dice', async () => {
    await modifica(fisse('08:00', '20:00'));
    scrivi('Data inizio', '2026-11-01');
    expect(within(scheda()).queryByText(AVVISO)).not.toBeInTheDocument();
  });
});

describe('al tocco di «Salva» si ricontrolla con l ora di adesso', () => {
  it('una data d inizio passata a mezzanotte non parte, e lo dice', async () => {
    // SENTINEL_FO_PIN_RICONTROLLA
    vi.setSystemTime(al(OGGI, '23:59'));
    const addFarmaco = vi.fn().mockResolvedValue({ ok: true, id: 9 });
    await nuova('Fisso', { addFarmaco });
    scrivi('Data inizio', OGGI);
    expect(salva()).toBeEnabled();
    vi.setSystemTime(al(DOMANI, '00:00'));
    await tocca(salva());
    expect(addFarmaco).not.toHaveBeenCalled();
    spentoPerche("L'inizio è il 13 gennaio, che è già passato: scegli un altro giorno.");
  });

  it('una data la cui ora passa intanto si dice, e parte al tocco dopo', async () => {
    const addFarmaco = vi.fn().mockResolvedValue({ ok: true, id: 9 });
    await nuova('Date specifiche', { addFarmaco });
    scrivi('Data', OGGI, giorno(1));
    scrivi('Orario', '10:01', giorno(1));
    vi.setSystemTime(al(OGGI, '10:01'));
    await tocca(salva());
    expect(addFarmaco).not.toHaveBeenCalled();
    expect(within(piede()).getByText(/10:01 non comparirà/)).toBeInTheDocument();
    await tocca(salva());
    expect(addFarmaco).toHaveBeenCalledTimes(1);
  });
});

describe('il piede della scheda', () => {
  it('dice perche «Salva» e spento, e resta fermo in basso anche quando si riaccende', async () => {
    // SENTINEL_FO_PIN_PIEDE_FERMO_COL_MOTIVO -- senza impaginazione si guarda la struttura che lo tiene li.
    await modifica(fisse('08:00', '20:00'));
    expect(piede()).not.toHaveClass('sticky');
    scrivi('Orario', '', orario(2));
    spentoPerche("Manca l'ora della dose 2.");
    expect(piede().parentElement).toBe(scheda());
    scrivi('Orario', '21:00', orario(2));
    expect(salva()).toBeEnabled();
    expect(piede()).toHaveClass('sticky', 'bottom-0');
  });

  it('un «Salva» che non parte per la memoria del telefono non dice niente di quello di prima', async () => {
    const addFarmaco = vi.fn()
      .mockResolvedValueOnce({ ok: false, esito: 'non_si_sa', causa: null, testo: 'x' })
      .mockResolvedValueOnce({ ok: false, esito: 'non_si_sa', causa: 'memoria', testo: 'y' });
    await nuova('Fisso', { addFarmaco });
    await tocca(salva());
    scrivi(/^Nome/, 'Medrol 32mg');
    await tocca(salva());
    await tocca(tasto(/^annulla$/i));
    expect(screen.getByTestId('unsaved-changes-modal')).toBeInTheDocument();
  });
});

describe('le finestre che fanno sparire delle dosi', () => {
  const finestra = () => screen.getByTestId('confirm-modal');
  const esito = (data, numero, tipo) => ({
    [`${data}-1-${numero}`]: {
      chiave: `${data}-1-${numero}`, farmaco_id: 1, data, dose_numero: numero, esito: tipo, causa: 'mini', op: 'presa', presa: true,
      ora_tocco: `${data}T20:05:00`, inviata_ms: 1, bersaglio: { stato: 'presa' }, ora_prevista: '20:00',
    },
  });
  // Oggi alle 10:00: la 20:00 di ieri e la 08:00 di oggi non sono registrate.
  const REGISTRO = [rigaDelLog(IERI, 1, '08:00')];
  const elimina = () => tocca(tasto(/^elimina$/i));

  it('«Elimina» dice quali dosi non sono registrate, di oggi e di ieri', async () => {
    // SENTINEL_FO_PIN_ELIMINA_DICE
    await modifica(fisse('08:00', '20:00'), { registro: REGISTRO });
    await elimina();
    expect(finestra()).toHaveTextContent('Vuoi eliminare Medrol 16mg? Le sue dosi spariscono da Oggi. Quello che hai registrato resta sul Mini.');
    expect(within(finestra()).getByText('Non sono registrate: ieri alle 20:00 e oggi alle 08:00. Se le hai prese, registrale prima.')).toBeInTheDocument();
  });

  it('con tutto registrato non elenca niente', async () => {
    await modifica(fisse('08:00', '20:00'), {
      registro: [...REGISTRO, rigaDelLog(IERI, 2, '20:00', { stato: 'saltata', ora_effettiva: null }), rigaDelLog(OGGI, 1, '08:00')],
    });
    await elimina();
    expect(within(finestra()).queryByText(/registrat[ae] prima|registrala prima|registrale prima/)).not.toBeInTheDocument();
    expect(within(finestra()).queryByText(/da chiarire/)).not.toBeInTheDocument();
  });

  it.each(['in_corso', 'da_verificare', 'non_registrata', 'rifiutata'])('«Elimina» dice di chiudere prima una presa %s', async (tipo) => {
    // SENTINEL_FO_PIN_ELIMINA_PRESE -- correzione i: dopo «Elimina» il Mini non le accetta piu.
    const registro = [...REGISTRO, rigaDelLog(OGGI, 1, '08:00')];
    await modifica(fisse('08:00', '20:00'), { registro, stato: { esiti: esito(IERI, 2, tipo) } });
    await elimina();
    expect(within(finestra()).getByText('La presa di ieri alle 20:00 è ancora da chiarire: chiudila prima, in Oggi. Dopo «Elimina» il Mini non la accetta più.')).toBeInTheDocument();
    expect(within(finestra()).queryByText(/registrala prima|registrale prima/)).not.toBeInTheDocument();
  });

  it('anche una presa da chiarire di una dose che in Oggi non c e piu', async () => {
    await modifica(fisse('08:00', '20:00'), {
      registro: [...REGISTRO, rigaDelLog(IERI, 2, '20:00'), rigaDelLog(OGGI, 1, '08:00')],
      stato: { esiti: { ...esito('2027-01-08', 2, 'non_registrata'), ...esito(IERI, 2, 'da_verificare') } },
    });
    await elimina();
    expect(within(finestra()).getByText(/^Le prese dell'8 gennaio alle 20:00 e di ieri alle 20:00 sono ancora da chiarire: chiudile prima, in Oggi\./)).toBeInTheDocument();
  });

  it('la data di fine passata dice il giorno per esteso, e solo le dosi che spariscono', async () => {
    // SENTINEL_FO_PIN_FINE_PASSATA -- con la fine a ieri quelle di ieri restano: dirle sparite sarebbe falso.
    const updateFarmaco = vi.fn().mockResolvedValue({ ok: true, id: 1 });
    await modifica(fisse('08:00', '20:00'), { registro: REGISTRO, actions: { updateFarmaco } });
    scrivi('Data fine', IERI);
    await tocca(salva());
    expect(finestra()).toHaveTextContent('La terapia finisce il 12 gennaio, che è già passato. Le dosi dei giorni dopo spariscono da Oggi. Quello che hai registrato resta sul Mini.');
    expect(within(finestra()).getByText("La dose di oggi alle 08:00 non è registrata. Se l'hai presa, registrala prima.")).toBeInTheDocument();
    await tocca(tasto('Annulla', finestra()));
    scrivi('Data fine', '2027-01-11');
    await tocca(salva());
    expect(within(finestra()).getByText(/^Non sono registrate: ieri alle 20:00 e oggi alle 08:00\./)).toBeInTheDocument();
    await tocca(tasto('Conferma', finestra()));
    expect(updateFarmaco.mock.calls[0][1]).toMatchObject({ data_fine: '2027-01-11' });
  });
});
