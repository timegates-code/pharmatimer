// ============================================================
// Oggi, quando una risposta del Mini non si legge: l'app vera.
// Causa 6 della fase 1, decisioni 1 e 2 dell'1/1/2027.
// ============================================================
// Di finto ci sono solo `fetch` e la data. La catena dei repository come la costruisce
// index.js, la copia del telefono (Dexie), i thunk, le card e il calendario dei
// promemoria sono quelli veri.
//
// L'ordine conta: `fake-indexeddb/auto` per primo, cosi db.js trova indexedDB, e la
// bandierina del Mini prima di index.js, che sceglie la catena quando si carica.
// SENTINEL_QV_PIN_OGGI_ILLEGGIBILE

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { accendiIlMini } = vi.hoisted(() => {
  const accendiIlMini = () => localStorage.setItem('pharmatimer.useApiRepo', '1');
  accendiIlMini();
  return { accendiIlMini };
});

import { db } from '../../data/db.js';
import { repo } from '../../data/repository/index.js';
import { notifications } from '../../services/notifications.js';
import { renderWithRealProvider, runAction, waitForReady } from '../../test/renderWithRealProvider.jsx';
import { miniDiProva } from '../../test/miniDiProva.js';
import OggiView from './OggiView.jsx';

const IERI = '2027-01-14';
const OGGI = '2027-01-15';
const DOMANI = '2027-01-16';
const MEDROL = `${OGGI}-1-1`;
const EUTIROX = `${OGGI}-2-1`;

const FARMACI = /^GET \/api\/farmaci$/;
const REGISTRO = /^GET .*\/log\?/;
const tagliato = async () => '[{"id":1,"nome":"Medr';

const farmaco = (id, nome) => ({
  id, nome, principio_attivo: null, funzione: 'Test', tipo_frequenza: 'fisso', intervallo_ore: null, intervallo_minimo_ore: null,
  dosi_giornaliere: 1, relazione_pasto: 'indifferente', dettaglio_pasto: null, note: null, data_inizio: '2026-12-01',
  data_fine: null, attivo: true, demo: false,
});
const orario = (id, farmaco_id, offset_minuti) => ({
  id, farmaco_id, dose_numero: 1, offset_minuti, ancora_riferimento: 'assoluto', descrizione_momento: null, data_specifica: null,
});

const carta = (key) => document.querySelector(`[data-entry-key="${key}"]`);
const haPresa = (key) => carta(key) !== null && within(carta(key)).queryByLabelText('Registra dose presa') !== null;
const orologio = (hhmm) => vi.setSystemTime(new Date(`${OGGI}T${hhmm}:00`));

let mini;
// Il telefono non ripubblica un calendario uguale all'ultimo: ogni prova ha il suo.
let prova = 0;
/** I farmaci di ogni calendario arrivato al Mini. */
const calendari = () => mini.mandate(/^PUT \/api\/push\/calendario$/).map((r) => [...new Set(r.corpo.voci.map((v) => v.farmaco_id))]);

/** L'app aperta alle 07:50, sul telefono che alle 06:00 aveva letto tutto dal Mini. */
async function apri(guasto = () => {}) {
  orologio('06:00');
  await repo.getFarmaci();
  await repo.getAllOrari();
  await repo.getLogByRange(IERI, DOMANI);
  orologio('07:50');
  guasto();
  const utils = renderWithRealProvider(<MemoryRouter><OggiView /></MemoryRouter>);
  await waitForReady(utils.ctxRef);
  return utils;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  localStorage.clear();
  accendiIlMini();
  localStorage.setItem('pharmatimer.userToken', 'prova');
  if (!db.isOpen()) await db.open();
  await Promise.all([db.farmaci, db.orari_base, db.log_assunzioni, db.outbox, db.impostazioni_app].map((t) => t.clear()));
  await db.impostazioni_app.put({ chiave: 'notifiche_attive', valore: 1 });
  prova += 1;
  mini = miniDiProva({
    farmaci: [farmaco(1, 'Medrol 16mg'), farmaco(2, 'Eutirox 50')], orari: [orario(11, 1, 480), orario(21, 2, 840 + prova)],
  });
  vi.stubGlobal('fetch', mini.fetch);
  vi.spyOn(notifications, 'showDoseNotification').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('l app aperta mentre una risposta del Mini arriva tagliata', () => {
  it('l elenco dei farmaci: Oggi mostra le dosi della copia, e nessun calendario vuoto parte', async () => {
    await apri(() => mini.guasta(FARMACI, tagliato));
    expect([MEDROL, EUTIROX].map(haPresa)).toEqual([true, true]);
    expect(screen.queryByTestId('empty-state-zero-farmaci')).toBeNull();
    expect(screen.getByTestId('fascia-copia-riga')).toHaveTextContent('Vedi la copia del telefono delle 06:00 del 15/01.');
    await waitFor(() => expect(calendari()).toEqual([[1, 2]]));
  });

  it.each([
    ['l elenco dei farmaci, una volta sola', FARMACI, 1],
    ['gli orari di un farmaco solo', /^GET .*\/2\/orari$/, Infinity],
  ])('%s: le sue dosi restano in Oggi e nel calendario', async (_che, rotta, volte) => {
    await apri(() => mini.guasta(rotta, tagliato, volte));
    expect([MEDROL, EUTIROX].map(haPresa)).toEqual([true, true]);
    await waitFor(() => expect(calendari()).toEqual([[1, 2]]));
  });

  it('un elenco davvero vuoto invece toglie le dosi, e il calendario si svuota', async () => {
    await apri(() => { mini.farmaci = []; });
    expect(document.querySelector('[data-entry-key]')).toBeNull();
    expect(screen.getByTestId('empty-state-zero-farmaci')).toBeInTheDocument();
    await waitFor(() => expect(calendari()).toEqual([[]]));
  });
});

describe('una registrazione, e una rilettura che non si legge', () => {
  const esitoDi = (key) => within(carta(key)).queryByTestId('esito-registrazione')?.textContent ?? '';

  it('una presa senza risposta resta «Da verificare», anche passati i 70 secondi', async () => {
    const { ctxRef } = await apri();
    mini.spegni(/^POST /);
    mini.guasta(REGISTRO, tagliato);
    await runAction(() => { fireEvent.click(within(carta(MEDROL)).getByLabelText('Registra dose presa')); });
    await waitFor(() => expect(esitoDi(MEDROL)).toMatch(/Da verificare/));

    orologio('07:53');
    await runAction(() => ctxRef.current.actions.rileggiEsiti());
    expect(esitoDi(MEDROL)).toMatch(/Da verificare/);
    expect(haPresa(MEDROL)).toBe(false);
  });

  it('«Correggi a presa» non prosegue: non parte niente, e la presa e non registrata', async () => {
    mini.registro = [{
      id: 1, farmaco_id: 1, data: OGGI, dose_numero: 1, ora_prevista: '08:00', ora_effettiva: null, delta_minuti: null,
      ora_ricalcolata: null, gap_minuti: 0, recupero_minuti: 0, stato: 'saltata', note: null,
    }];
    const { ctxRef } = await apri();
    mini.guasta(REGISTRO, tagliato);
    await runAction(() => ctxRef.current.actions.correggiAPresa(MEDROL, { dataEffettiva: OGGI, oraEffettiva: '07:45' }));
    expect(mini.mandate(/^POST /)).toEqual([]);
    expect(esitoDi(MEDROL)).toMatch(/Non registrata/);
  });
});
