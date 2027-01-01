// ============================================================
// Oggi in un giorno senza dosi: le card di ieri, e il riquadro che dice che non ce n'e.
// Causa 10 della fase 1, le sue 11 lacune, e la decisione 3 dell'1/1/2027.
// ============================================================
// La terapia e finita ieri, o il farmaco si prende ogni tre giorni: per oggi non e
// prevista nessuna dose. Il provider e i thunk sono quelli veri, col repo finto e la data
// finta. Fra parentesi, nei test, le lacune che chiudono.
// SENTINEL_QV_PIN_GIORNO_SENZA_DOSI

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';

const hoist = vi.hoisted(() => ({ repo: null }));

vi.mock('../../data/repository/index.js', () => {
  const proxy = new Proxy({}, {
    get(_, prop) {
      if (prop === 'then' || typeof prop === 'symbol') return undefined;
      return hoist.repo[prop];
    },
  });
  return { repo: proxy, getRepository: () => hoist.repo };
});

import { makeFakeRepo, renderWithRealProvider, runAction, waitForReady } from '../../test/renderWithRealProvider.jsx';
import OggiView from './OggiView.jsx';

const IERI = '2027-01-12';
const OGGI = '2027-01-13';
const PRIMA = `${IERI}-1-1`;
const SECONDA = `${IERI}-1-2`;

const FINITO_IERI = {
  id: 1, nome: 'Medrol 16mg', funzione: 'Test', tipo_frequenza: 'intervallo', intervallo_ore: 8, intervallo_minimo_ore: null,
  dosi_giornaliere: 2, relazione_pasto: 'indifferente', data_inizio: '2027-01-10', data_fine: IERI, attivo: 1,
};
const OGNI_TRE_GIORNI = { ...FINITO_IERI, intervallo_ore: 72, dosi_giornaliere: 1, data_inizio: IERI, data_fine: null };

/** Gli orari di ieri, 'HH:MM'. */
const orari = (...ore) => ore.map((hhmm, i) => ({
  id: i + 1, farmaco_id: 1, dose_numero: i + 1, ancora_riferimento: 'assoluto',
  offset_minuti: Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)),
}));
const riga = (dose_numero, stato, altro = {}) => ({
  farmaco_id: 1, data: IERI, dose_numero, ora_prevista: dose_numero === 1 ? '15:30' : '23:30', ora_effettiva: null,
  delta_minuti: null, ora_ricalcolata: null, gap_minuti: 0, recupero_minuti: 0, stato, note: null, ...altro,
});
const PRESA = riga(1, 'presa', { ora_effettiva: `${IERI}T15:32:00`, delta_minuti: 2 });
// La 15:30 presa alle 17:00 porta la 23:30 all'01:00 di oggi.
const SPOSTATA = [
  riga(1, 'presa', { ora_effettiva: `${IERI}T17:00:00`, delta_minuti: 90 }),
  riga(2, 'ricalcolata', { ora_ricalcolata: `${OGGI}T01:00`, gap_minuti: 90 }),
];
const esitoAperto = (key, esito) => ({
  [key]: {
    chiave: key, farmaco_id: 1, data: IERI, dose_numero: Number(key.slice(-1)), esito, causa: esito === 'in_corso' ? null : 'mini',
    op: 'presa', presa: true, ora_tocco: `${IERI}T23:31:00`, inviata_ms: new Date(`${IERI}T23:31:00`).getTime(),
    bersaglio: { stato: 'presa' }, ora_prevista: '23:30',
  },
});

async function apri(hhmm, { farmaco = FINITO_IERI, ore = ['15:30', '23:30'], righe = orari(...ore), registro = [], esiti = {} } = {}) {
  vi.setSystemTime(new Date(`${OGGI}T${hhmm}:00`));
  hoist.repo = makeFakeRepo({ farmaci: [farmaco], orari: righe, logs: registro });
  hoist.repo.leggiEsiti = () => esiti;
  const utils = renderWithRealProvider(<OggiView />);
  await waitForReady(utils.ctxRef);
  return { ...utils, alle: (ora) => runAction(() => utils.ctxRef.current.actions.setSimulatedNow(ora)) };
}

const carte = (key) => document.querySelectorAll(`[data-entry-key="${key}"]`);
const carta = (key) => within(carte(key)[0]);
const tasti = (key) => ['Registra dose presa', 'Altre opzioni'].filter((nome) => carta(key).queryByLabelText(nome) !== null);
const DUE_TASTI = ['Registra dose presa', 'Altre opzioni'];
/** Le dosi sotto il giorno con questo nome. */
const sotto = (giorno) => [...screen.getByText(giorno).parentElement.parentElement.querySelectorAll('[data-entry-key]')]
  .map((c) => c.dataset.entryKey);
const riquadro = () => screen.queryByText(/Nessuna dose programmata\.|Oggi nessuna assunzione programmata\./) !== null;
const tocca = (el) => runAction(() => { fireEvent.click(el); });

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

describe('in un giorno senza dosi le card di ieri restano', () => {
  it('la 23:30 di ieri spostata all 01:00 sta sotto Oggi, una volta sola, e si registra con PRESA', async () => {
    // (SC5-010, SC6-001, SC6-004, RG4-034)
    await apri('00:10', { registro: SPOSTATA });
    expect(carte(SECONDA)).toHaveLength(1);
    expect(sotto(/^Oggi · /)).toEqual([SECONDA]);
    expect(sotto(/^martedì 12 gennaio$/)).toEqual([PRIMA]);
    expect(tasti(SECONDA)).toEqual(DUE_TASTI);

    await tocca(carta(SECONDA).getByLabelText('Registra dose presa'));
    expect(hoist.repo.__db().logs).toContainEqual(
      expect.objectContaining({ data: IERI, dose_numero: 2, stato: 'presa', ora_effettiva: `${OGGI}T00:10:00` })
    );
  });

  it('la 23:30 di ieri ancora da prendere ha PRESA e Altro entro i 60 minuti, poi sta solo in «Da registrare»', async () => {
    // (SC5-014, SC5-010)
    const { alle } = await apri('00:10', { registro: [PRESA] });
    expect(sotto(/^martedì 12 gennaio$/)).toEqual([PRIMA, SECONDA]);
    expect(tasti(SECONDA)).toEqual(DUE_TASTI);

    await alle('00:30');
    expect(carte(SECONDA)).toHaveLength(1);
    expect(screen.getByTestId('sezione-da-registrare').contains(carte(SECONDA)[0])).toBe(true);
    expect(tasti(SECONDA)).toEqual([]);
  });

  it.each([
    ['presa', { ora_effettiva: `${IERI}T23:31:00`, delta_minuti: 1 }],
    ['saltata', {}],
    ['sospesa', {}],
  ])('di ieri si vede anche una dose gia %s', async (stato, altro) => {
    // (RG4-061, SC2-004, SC4-005)
    await apri('09:00', { registro: [PRESA, riga(2, stato, altro)] });
    expect(sotto(/^martedì 12 gennaio$/)).toEqual([PRIMA, SECONDA]);
  });

  it('una saltata di ieri si puo ancora correggere a presa', async () => {
    // (RG1-040)
    await apri('09:00', { registro: [PRESA, riga(2, 'saltata')] });
    await tocca(carta(SECONDA).getAllByLabelText('Modifica dose saltata')[0]);
    const foglio = within(screen.getByTestId('saltata-modal'));
    expect(foglio.getByRole('button', { name: /L.ho presa alle/ })).toBeInTheDocument();
  });

  it('una presa di ieri si apre dalla sua card, e si annulla', async () => {
    // (RG4-053)
    await apri('00:10', { registro: [PRESA, riga(2, 'presa', { ora_effettiva: `${IERI}T23:31:00`, delta_minuti: 1 })] });
    await tocca(carta(SECONDA).getByLabelText('Apri la dose presa'));
    await tocca(screen.getByRole('button', { name: /^Togli la registrazione/ }));
    expect(hoist.repo.__db().logs.find((l) => l.dose_numero === 2)).toMatchObject({ stato: 'prevista', ora_effettiva: null });
    expect(tasti(SECONDA)).toEqual(DUE_TASTI);
  });

  it.each([
    ['da_verificare', /Da verificare/],
    ['in_corso', /Registrazione in corso/],
  ])('una presa di ieri %s resta alla sua ora, senza tasti, anche oltre i 60 minuti', async (esito, testo) => {
    // (SC5-018, SC5-010)
    await apri('01:10', { registro: [PRESA], esiti: esitoAperto(SECONDA, esito) });
    expect(sotto(/^martedì 12 gennaio$/)).toEqual([PRIMA, SECONDA]);
    expect(carta(SECONDA).getByText(testo)).toBeInTheDocument();
    expect(tasti(SECONDA)).toEqual([]);
  });
});

describe('il riquadro che dice che non c e nessuna dose (decisione 3)', () => {
  it.each([
    ['la 23:30 di ieri spostata all 01:00', { registro: SPOSTATA }, /Nessuna dose programmata\./],
    ['la 23:30 di ieri', { registro: [PRESA] }, /Nessuna dose programmata\./],
    ['un farmaco ogni tre giorni', { farmaco: OGNI_TRE_GIORNI, ore: ['23:30'] }, /Oggi nessuna assunzione programmata\./],
  ])('%s ha PRESA: non si mostra, e registrata la dose torna', async (_quale, caso, testo) => {
    await apri('00:10', caso);
    expect(screen.getAllByLabelText('Registra dose presa')).toHaveLength(1);
    expect(riquadro()).toBe(false);

    await tocca(screen.getByLabelText('Registra dose presa'));
    expect(screen.queryByLabelText('Registra dose presa')).toBeNull();
    expect(screen.getByText(testo)).toBeInTheDocument();
  });

  it.each([
    ['la 23:30 spostata all 01:00', { registro: SPOSTATA }, '02:00'],
    ['la 23:30 ancora da prendere', { registro: [PRESA] }, '00:30'],
    ['un farmaco ogni tre giorni', { farmaco: OGNI_TRE_GIORNI, ore: ['23:30'] }, '00:30'],
    ['una dose senza un ora che si legga', { righe: [{ ...orari('23:30')[0], ancora_riferimento: 'merenda' }] }, '00:00'],
    // La 23:20 di ieri tiene il posto fino alle 00:20: fino ad allora la 01:00 aspetta, senza PRESA.
    ['una da verificare, e una che viene dopo', {
      ore: ['23:20', '23:50'], esiti: esitoAperto(PRIMA, 'da_verificare'),
      registro: [riga(2, 'ricalcolata', { ora_prevista: '23:50', ora_ricalcolata: `${OGGI}T01:00`, gap_minuti: 70 })],
    }, '02:00'],
  ])('per tutta la notte c e solo quando nessuna card ha PRESA: %s', async (_caso, caso, fine) => {
    const { alle } = await apri('00:00', caso);
    for (let m = 0; m <= 130; m += 10) {
      const ora = `0${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
      await alle(ora);
      expect(riquadro(), ora).toBe(screen.queryByLabelText('Registra dose presa') === null);
      expect(riquadro(), ora).toBe(ora >= fine || (caso.esiti !== undefined && ora < '00:20'));
    }
  });
});
