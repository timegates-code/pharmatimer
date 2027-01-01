// ============================================================
// «Ricomincia da capo», passando dal tasto, con l'app vera.
// SENTINEL_FO_PIN_RICOMINCIA_SUITE
// ============================================================
// Il tasto e la sua finestra, con le azioni finte, sono in ImpostazioniTab.test.jsx. Qui di
// finto c'e solo l'orologio: AppProvider, i thunk e LocalRepository sono quelli veri, su
// Dexie e fake-indexeddb.
//
// L'ordine conta: `fake-indexeddb/auto` per primo, cosi db.js trova indexedDB.

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { db } from '../../data/db.js';
import { ORE_TENUTE_LS_KEY, scriviOreTenute } from '../../data/repository/oreTenuteStore.js';
import { renderWithRealProvider, waitForReady } from '../../test/renderWithRealProvider.jsx';
import { FARMACO, OGGI, al } from '../../test/orariDiProva.js';
import ImpostazioniTab from './ImpostazioniTab.jsx';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(al(OGGI, '10:00'));
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe('«Ricomincia da capo», dal tasto', () => {
  it('pulisce anche le ore tenute', async () => {
    // SENTINEL_FO_PIN_RICOMINCIA
    await db.farmaci.add({ ...FARMACO, dosi_giornaliere: 1 });
    const giorni = { [OGGI]: { dosi: [{ numero: 1, ora: '08:00', momento: null, data: null }], usati: [1] } };
    expect(scriviOreTenute({ 1: [{ firma: 'x', giorni }] })).toBe(true);
    const { ctxRef } = renderWithRealProvider(<ImpostazioniTab />);
    await waitForReady(ctxRef);
    expect(ctxRef.current.state.farmaci).toHaveLength(1);
    expect(localStorage.getItem(ORE_TENUTE_LS_KEY)).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Ricomincia da capo' }));
    const finestra = screen.getByTestId('confirm-modal');
    fireEvent.click(within(finestra).getByRole('button', { name: 'Cancella tutto' }));
    // La finestra si chiude quando e finito tutto.
    await waitFor(() => expect(finestra).not.toBeInTheDocument());
    expect(ctxRef.current.state.farmaci).toEqual([]);
    expect(localStorage.getItem(ORE_TENUTE_LS_KEY)).toBeNull();
  });
});
