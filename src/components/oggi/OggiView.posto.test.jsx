// ============================================================
// OggiView -- where PRESA stays, on the cards and in the sheets (decisions 1, 3
// and 7 of 2026-12-30, choice 3 A, change f, point a of the answer to F1).
// SENTINEL_RA_OGGI_POSTO_SUITE
// ============================================================
// The real provider, the real thunks, a fake repo; only Date is faked. The rules
// over time are in state/selectors.posto.test.js: here, what one sees.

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

import {
  DEFAULT_SEED,
  makeFakeRepo,
  renderWithRealProvider,
  waitForReady,
  runAction,
} from '../../test/renderWithRealProvider.jsx';
import OggiView from './OggiView.jsx';

const OGGI = '2026-12-30';
const DOMANI = '2026-12-31';
const chiave = (dose, giorno = OGGI) => `${giorno}-1-${dose}`;

/** One farmaco with these hours, from today: yesterday has no doses. */
function schema(ore, logs = []) {
  return {
    farmaci: [{
      id: 1, nome: 'Cardioaspirina', funzione: 'Test', tipo_frequenza: 'fisso', intervallo_ore: null,
      intervallo_minimo_ore: null, dosi_giornaliere: ore.length, relazione_pasto: 'indifferente', data_inizio: OGGI,
      data_fine: null, attivo: 1,
    }],
    orari: ore.map((hhmm, i) => ({
      id: i + 1, farmaco_id: 1, dose_numero: i + 1, ancora_riferimento: 'assoluto',
      offset_minuti: Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)),
    })),
    logs,
  };
}

async function apri(hhmm, seed, esiti = {}) {
  vi.setSystemTime(new Date(`${OGGI}T${hhmm}:00`));
  hoist.repo = makeFakeRepo({ ...DEFAULT_SEED, ...seed });
  hoist.repo.leggiEsiti = () => esiti;
  const utils = renderWithRealProvider(<OggiView />);
  await waitForReady(utils.ctxRef);
  return utils;
}

const carta = (key) => within(document.querySelector(`[data-entry-key="${key}"]`));
const haPresa = (key) => carta(key).queryByLabelText('Registra dose presa') !== null;
const riga = (key) => carta(key).queryByTestId('riga-attesa')?.textContent ?? null;
const tocca = (el) => runAction(() => {
  fireEvent.click(el);
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('OggiView -- PRESA sulla prima dose che tiene il posto', () => {
  it('le altre dicono dopo quale dose vengono, col giorno se e un altro; registrata la prima, PRESA passa alla seguente', async () => {
    // SENTINEL_RA_PIN_OGGI_POSTO
    await apri('07:50', schema(['08:00', '14:00', '20:00']));
    expect([1, 2, 3].map((d) => haPresa(chiave(d)))).toEqual([true, false, false]);
    expect([1, 2, 3].map((d) => riga(chiave(d)))).toEqual([
      null, 'Viene dopo la dose delle 08:00.', 'Viene dopo la dose delle 14:00.',
    ]);
    expect(riga(chiave(1, DOMANI))).toBe('Viene dopo la dose delle 20:00 di oggi 30/12.');
    expect(riga(chiave(2, DOMANI))).toBe('Viene dopo la dose delle 08:00.');

    await tocca(carta(chiave(1)).getByLabelText('Registra dose presa'));
    expect([2, 3].map((d) => haPresa(chiave(d)))).toEqual([true, false]);
    expect(riga(chiave(2))).toBeNull();
    expect(riga(chiave(3))).toBe('Viene dopo la dose delle 14:00.');
  });

  it('la scritta «Nª dose» segue l ora, e non il numero della riga', async () => {
    // SENTINEL_FO_PIN_OGGI_NESIMA -- scelta 5 A del 31/12/2026.
    await apri('07:50', schema(['20:00', '02:00', '08:00']));
    const scritta = (key) => document.querySelector(`[data-entry-key="${key}"]`).textContent.match(/\dª dose/)[0];
    expect([2, 3, 1].map((d) => scritta(chiave(d, DOMANI)))).toEqual(['1ª dose', '2ª dose', '3ª dose']);
  });

  it.each([['08:39', false], ['08:40', true]])('alle %s la dose delle 08:40 ha PRESA: %s', async (ora, atteso) => {
    await apri(ora, schema(['08:00', '08:40']));
    expect(haPresa(chiave(1))).toBe(true);
    expect(haPresa(chiave(2))).toBe(atteso);
  });

  it('nel foglio di Altro di una dose che aspetta restano Saltata e Sospesa, senza L ho presa alle', async () => {
    // SENTINEL_RA_PIN_OGGI_ALTRO
    await apri('07:50', schema(['08:00', '14:00']));
    for (const [key, voci] of [[chiave(2), 0], [chiave(1), 1]]) {
      await tocca(carta(key).getByLabelText('Altre opzioni'));
      const foglio = within(screen.getByTestId('altro-modal'));
      expect(foglio.getByRole('button', { name: /^Saltata/ })).toBeInTheDocument();
      expect(foglio.getByRole('button', { name: /^Sospesa/ })).toBeInTheDocument();
      expect(foglio.queryAllByRole('button', { name: /L.ho presa alle/ })).toHaveLength(voci);
      await tocca(foglio.getByLabelText('Chiudi'));
    }
  });

  it.each([['07:50', 0], ['09:00', 1]])('il foglio di una dose saltata che deve venire, alle %s: L ho presa alle c e %s volte', async (ora, voci) => {
    // SENTINEL_RA_PIN_OGGI_SALTATA -- point a: the 08:00 holds the place until
    // its T + n.
    const saltata = {
      farmaco_id: 1, data: OGGI, dose_numero: 2, ora_prevista: '14:00', ora_effettiva: null, delta_minuti: null,
      ora_ricalcolata: null, gap_minuti: 0, recupero_minuti: 0, stato: 'saltata', note: null,
    };
    await apri(ora, schema(['08:00', '14:00'], [saltata]));
    await tocca(carta(chiave(2)).getAllByLabelText('Modifica dose saltata')[0]);
    const foglio = within(screen.getByTestId('saltata-modal'));
    expect(foglio.queryAllByRole('button', { name: /L.ho presa alle/ })).toHaveLength(voci);
  });

  it('una presa dichiarata si puo sempre rifare, anche su una dose che aspetta: Registra con l ora resta', async () => {
    // SENTINEL_RA_PIN_REGISTRA_CON_ORA_RESTA (M2)
    const key = chiave(2);
    await apri('07:50', schema(['08:00', '14:00']), {
      [key]: {
        chiave: key, farmaco_id: 1, data: OGGI, dose_numero: 2, esito: 'non_registrata', causa: 'offline', op: 'presa',
        presa: true, ora_tocco: `${OGGI}T07:40:00`, inviata_ms: null, bersaglio: { stato: 'presa' }, ora_prevista: '14:00',
      },
    });
    expect(haPresa(key)).toBe(false);
    expect(riga(key)).toBeNull();
    await tocca(carta(key).getByTestId('esito-registra-con-ora'));
    expect(screen.getByTestId('orologio-presa')).toBeInTheDocument();
  });
});

describe('OggiView -- dopo una presa la dose prima e da registrare (decisione 3)', () => {
  it('va in Da registrare, in un posto solo, senza PRESA e non saltata; annullata la presa torna com era', async () => {
    // SENTINEL_RA_PIN_OGGI_PRIMA
    const { ctxRef } = await apri('08:40', schema(['08:00', '08:30']));
    expect(haPresa(chiave(1))).toBe(true);
    expect(screen.queryByTestId('sezione-da-registrare')).toBeNull();

    await tocca(carta(chiave(2)).getByLabelText('Registra dose presa'));
    const sezione = screen.getByTestId('sezione-da-registrare');
    expect(document.querySelectorAll(`[data-entry-key="${chiave(1)}"]`)).toHaveLength(1);
    expect(sezione.querySelector(`[data-entry-key="${chiave(1)}"]`)).not.toBeNull();
    expect(haPresa(chiave(1))).toBe(false);
    expect(carta(chiave(1)).getByTestId('registra-da-registrare')).toBeInTheDocument();
    expect(ctxRef.current.state.plan.find((e) => e.key === chiave(1)).stato).toBe('prevista');

    await tocca(carta(chiave(2)).getByTestId('spunta-presa'));
    await tocca(screen.getByRole('button', { name: /^Togli la registrazione/ }));
    expect(screen.queryByTestId('sezione-da-registrare')).toBeNull();
    expect([1, 2].map((d) => haPresa(chiave(d)))).toEqual([true, true]);
  });
});
