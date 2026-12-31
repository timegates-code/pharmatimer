// @vitest-environment node
// ============================================================
// F14 BUG-l -- un farmaco scritto non e mai detto non salvato.
// ============================================================
//
// La regressione del doppione silenzioso: scritto il farmaco, la rilettura
// dell'elenco cade, e il salvataggio passava per fallito: la scheda restava
// aperta e chi risalvava ne faceva un altro.
//
// Decisione 3 del 31/12/2026: la rilettura che cade non mostra piu nemmeno un
// avviso, perche il farmaco compare lo stesso (actions.farmaci.test.js); e la
// scrittura che fallisce la dice la scheda, non una striscia di 4 secondi. Prima
// questo file fissava l'avviso e la striscia.

import { describe, it, expect, vi } from 'vitest';
import { createActions } from './actions.js';

const P_ATTIVO = {
  id: 1, nome_profilo: 'Standard',
  ora_sveglia: '07:00', ora_colazione: '07:30',
  ora_pranzo: '13:00', ora_cena: '20:30', ora_sonno: '23:30',
  attivo: 1,
};
const FARMACO = { id: 5, nome: 'Medrol', tipo_frequenza: 'fisso', data_inizio: '2026-04-24', data_fine: null, attivo: 1 };
const ORARI = [{ dose_numero: 1, offset_minuti: 0, ancora_riferimento: 'colazione', descrizione_momento: null }];

function makeDeps(repoOverrides = {}) {
  const dispatched = [];
  const state = {
    status: 'ready', profili: [P_ATTIVO], profiloAttivo: P_ATTIVO, farmaci: [FARMACO], orari: [], plan: [],
    simulatedNow: null,
  };
  const repo = {
    salvaFarmaco: vi.fn(async ({ id, farmaco, orari }) => ({
      farmaco: { ...farmaco, id: id ?? 77 }, orari: orari.map((o) => ({ ...o, farmaco_id: id ?? 77 })), copia: true,
    })),
    leggiElenco: vi.fn().mockRejectedValue(new Error('refetch boom')),
    getLogByRange: vi.fn().mockRejectedValue(new Error('refetch boom')),
    ...repoOverrides,
  };
  return { dispatched, dispatch: (a) => dispatched.push(a), getState: () => state, repo };
}

describe('F14 BUG-l: scritto e scritto, anche se dopo cade tutto', () => {
  it.each([
    ['nuovo', (a) => a.addFarmaco({ ...FARMACO, id: undefined }, ORARI), 77],
    ['modifica', (a) => a.updateFarmaco(5, { nome: 'Medrol 16mg' }, ORARI), 5],
  ])('%s: la rilettura cade, il farmaco e scritto una volta sola, ok e nessun errore a schermo', async (_caso, salva, id) => {
    const deps = makeDeps();
    const result = await salva(createActions(deps));
    await Promise.resolve();
    expect(result).toEqual({ ok: true, id });
    expect(deps.repo.salvaFarmaco).toHaveBeenCalledTimes(1);
    expect(deps.dispatched.find((a) => a.type === 'SET_ERROR')).toBeUndefined();
  });

  it('la scrittura cade: non salvato, detto alla scheda, e l elenco non cambia', async () => {
    const deps = makeDeps({ salvaFarmaco: vi.fn().mockRejectedValue(new Error('DB write failed')) });
    const result = await createActions(deps).addFarmaco(FARMACO, ORARI);
    expect(result).toMatchObject({ ok: false, esito: 'non_salvato', motivo: 'DB write failed' });
    expect(deps.dispatched.find((a) => a.type === 'SET_FARMACI')).toBeUndefined();
    expect(deps.dispatched.find((a) => a.type === 'SET_ERROR')).toBeUndefined();
  });
});
