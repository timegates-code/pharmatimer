// @vitest-environment node
// ============================================================
// S2b -- "Correggi a presa" (decision 22, choice 2 A and the answer to F1 of
// 2026-12-26): the road the Mini accepts, reread, /undo of the saltata,
// /presa; the outcome of the presa written first; a failure said on the card.
// SENTINEL_S2B_CORREGGI_SUITE
// ============================================================

import { describe, it, expect, vi } from 'vitest';
import { createActions } from './actions.js';
import { reducer, initialState } from './reducer.js';
import { bloccaCard, offreRegistraConOra } from '../domain/esitoRegistrazione.js';

function oggiStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const OGGI = oggiStr();
const FARMACO = {
  id: 1, nome: 'Med', tipo_frequenza: 'fisso', intervallo_ore: null, intervallo_minimo_ore: null,
  dosi_giornaliere: 1, relazione_pasto: 'indifferente', data_inizio: '2020-01-01', data_fine: null, attivo: 1,
};
const PROFILO = {
  id: 1, nome_profilo: 'Test', ora_sveglia: '07:00', ora_colazione: '08:00', ora_pranzo: '12:30',
  ora_cena: '19:30', ora_sonno: '23:00', attivo: 1,
};
const ORARIO = { id: 11, farmaco_id: 1, dose_numero: 1, offset_minuti: 480, ancora_riferimento: 'assoluto' };
// The row of the dose, skipped this morning, and its key.
const RIGA_SALTATA = {
  farmaco_id: 1, data: OGGI, dose_numero: 1, ora_prevista: '08:00', ora_effettiva: null, delta_minuti: null,
  ora_ricalcolata: null, gap_minuti: 0, recupero_minuti: 0, stato: 'saltata', note: null,
};
const SALTATA = { key: `${OGGI}-1-1` };
const SCELTA = { dataEffettiva: OGGI, oraEffettiva: '08:10' };

// The outcome of the /undo step as SyncRepository returns it, and the error
// that carries it (code REGISTRAZIONE, with the doses the reread found done).
const INVIO_UNDO = 1_700_000_000_000;
const UNDO = Object.freeze({
  chiave: SALTATA.key, farmaco_id: 1, data: OGGI, dose_numero: 1,
  op: 'ripristina', presa: false, bersaglio: { stato: 'aperta' }, client_op_id: 'targa-undo',
});
function erroreUndo(esiti, registrate = []) {
  return Object.assign(new Error('Registrazione non riuscita'), { code: 'REGISTRAZIONE', esiti, registrate });
}

/**
 * The app opened at 09:00 on a log with the dose saltata. Until 2027-01-01 the plan was put
 * in the state by hand, with no log behind it: a step that does not go through now draws
 * the plan again from the log.
 */
async function banco(repoExtra = {}) {
  let state = { ...initialState, simulatedNow: '09:00' };
  const dispatched = [];
  const dispatch = (a) => {
    dispatched.push(a);
    state = reducer(state, a);
  };
  const chiamate = [];
  const repo = {
    getProfili: async () => [PROFILO],
    getFarmaci: async () => [FARMACO],
    getAllOrari: async () => [ORARIO],
    getAllSettings: async () => [],
    getLogByRange: async () => [RIGA_SALTATA],
    upsertLogsBatch: vi.fn().mockImplementation(async (righe, op) => {
      chiamate.push(`upsert:${op}`);
      return righe;
    }),
    leggiDoseDalMini: vi.fn().mockImplementation(async () => {
      chiamate.push('rilettura');
      return { risposto: true, riga: RIGA_SALTATA };
    }),
    outboxCounts: vi.fn().mockResolvedValue({ pending: 0, parked: 0 }),
    salvaEsiti: vi.fn().mockResolvedValue(undefined),
    ...repoExtra,
  };
  const actions = createActions({ dispatch, getState: () => state, repo });
  await actions.init();
  dispatched.length = 0;
  return { actions, dispatched, repo, chiamate, stato: () => state };
}

const esitoDi = (stato) => stato().esiti[SALTATA.key];
const doseDi = (stato) => stato().plan.find((e) => e.key === SALTATA.key);

describe('Correggi a presa', () => {
  it('rilettura, poi /undo della saltata, poi /presa col giorno e l ora scelti', async () => {
    // SENTINEL_S2B_PIN_CORREGGI_STRADA
    const { actions, repo, chiamate, stato } = await banco();
    const r = await actions.correggiAPresa(SALTATA.key, SCELTA);
    expect(r.ok).toBe(true);
    expect(chiamate).toEqual(['rilettura', 'upsert:ripristina', 'upsert:presa']);
    const [righeUndo] = repo.upsertLogsBatch.mock.calls[0];
    expect(righeUndo.map((l) => l.stato)).toEqual(['prevista']);
    const [righePresa] = repo.upsertLogsBatch.mock.calls[1];
    expect(righePresa.map((l) => l.stato)).toEqual(['presa']);
    expect(righePresa[0].ora_effettiva).toBe(`${OGGI}T08:10:00`);
    expect(esitoDi(stato)).toBeUndefined();
  });

  it('saltata dall altro telefono, e qui ancora aperta: /undo e /presa partono, senza aspettare il piano', async () => {
    // SENTINEL_QV_PIN_SALTATA_ALTROVE -- the whole plan used to be read again first, and that
    // read may never end.
    const { actions, chiamate, stato } = await banco({
      getLogByRange: vi.fn().mockResolvedValueOnce([]).mockImplementation(() => new Promise(() => {})),
    });
    expect(doseDi(stato).stato).toBe('prevista');
    await actions.correggiAPresa(SALTATA.key, SCELTA);
    expect(chiamate).toEqual(['rilettura', 'upsert:ripristina', 'upsert:presa']);
    expect(doseDi(stato).stato).toBe('presa');
  });

  it('l esito della presa si scrive per primo, prima di ogni richiesta', async () => {
    // SENTINEL_S2B_PIN_CORREGGI_PRIMA -- an app closed halfway finds it.
    const { actions, dispatched, chiamate } = await banco();
    let primoEsito = null;
    const originale = chiamate.push.bind(chiamate);
    chiamate.push = (x) => {
      if (primoEsito === null) {
        primoEsito = dispatched.filter((a) => a.type === 'SET_ESITI').at(-1)?.payload?.[SALTATA.key] ?? false;
      }
      return originale(x);
    };
    await actions.correggiAPresa(SALTATA.key, SCELTA);
    expect(primoEsito).toMatchObject({ esito: 'in_corso', op: 'presa', presa: true, ora_tocco: `${OGGI}T08:10:00` });
  });

  it('il Mini da la dose gia presa: niente parte, e la card mostra il Mini', async () => {
    const { actions, repo, stato } = await banco({
      leggiDoseDalMini: vi.fn().mockResolvedValue({
        risposto: true, riga: { stato: 'presa', dose_numero: 1, ora_effettiva: `${OGGI}T08:05:00` },
      }),
    });
    const r = await actions.correggiAPresa(SALTATA.key, SCELTA);
    expect(r.ok).toBe(false);
    expect(repo.upsertLogsBatch).not.toHaveBeenCalled();
    expect(esitoDi(stato)).toMatchObject({ esito: 'non_registrata', causa: 'chiusa', stato_mini: 'presa' });
  });

  it('il Mini non risponde alla rilettura: la presa non parte ed e non registrata', async () => {
    const { actions, repo, stato } = await banco({
      leggiDoseDalMini: vi.fn().mockResolvedValue({ risposto: false, riga: null }),
    });
    await actions.correggiAPresa(SALTATA.key, SCELTA);
    expect(repo.upsertLogsBatch).not.toHaveBeenCalled();
    expect(esitoDi(stato)).toMatchObject({ esito: 'non_registrata', causa: 'non_partita', presa: true });
  });

  it('l /undo non riesce: la presa non parte, e la card lo dice anche con la dose ancora saltata', async () => {
    // SENTINEL_S2B_PIN_CORREGGI_NON_RIUSCITA -- the /undo never left (the
    // phone was offline): the presa is "non registrata" for certain.
    const errore = erroreUndo([{ ...UNDO, esito: 'non_registrata', causa: 'offline', inviata_ms: null }]);
    const { actions, repo, stato } = await banco({
      upsertLogsBatch: vi.fn().mockRejectedValue(errore),
    });
    const r = await actions.correggiAPresa(SALTATA.key, SCELTA);
    expect(r.ok).toBe(false);
    expect(repo.upsertLogsBatch).toHaveBeenCalledTimes(1);
    expect(doseDi(stato).stato).toBe('saltata');
    expect(esitoDi(stato)).toMatchObject({ esito: 'non_registrata', causa: 'offline', presa: true });
    expect(offreRegistraConOra(esitoDi(stato))).toBe(true);
    expect(stato().error).toBeNull();
  });

  it('l /undo rifiutato subito: la presa resta non registrata, col motivo del Mini', async () => {
    // The Mini answered NO to the /undo within W: nothing is open, and the
    // presa never left. As before S2b's second closing.
    const errore = erroreUndo([{ ...UNDO, esito: 'rifiutata', causa: 'accesso', inviata_ms: INVIO_UNDO }]);
    const { actions, repo, stato } = await banco({ upsertLogsBatch: vi.fn().mockRejectedValue(errore) });
    await actions.correggiAPresa(SALTATA.key, SCELTA);
    expect(repo.upsertLogsBatch).toHaveBeenCalledTimes(1);
    expect(esitoDi(stato)).toMatchObject({ esito: 'non_registrata', causa: 'accesso', presa: true });
  });

  it('l /undo partito senza risposta: la presa e da verificare, senza scelte, dall invio dell /undo', async () => {
    // SENTINEL_S2B_PIN_UNDO_INCERTO -- answer to the first closing, 26/12:
    // while the /undo is uncertain (open, or within W + margin from its send)
    // the presa is "da verificare", with no choice; rule 4.1 B decides later,
    // also after a restart, from the send of the /undo.
    const errore = erroreUndo([{ ...UNDO, esito: 'da_verificare', causa: 'aperta', inviata_ms: INVIO_UNDO }]);
    const { actions, repo, stato } = await banco({ upsertLogsBatch: vi.fn().mockRejectedValue(errore) });
    const r = await actions.correggiAPresa(SALTATA.key, SCELTA);
    expect(r.ok).toBe(false);
    expect(repo.upsertLogsBatch).toHaveBeenCalledTimes(1);
    const esito = esitoDi(stato);
    expect(esito).toMatchObject({
      esito: 'da_verificare', op: 'presa', presa: true, inviata_ms: INVIO_UNDO,
      bersaglio: { stato: 'presa' }, ora_tocco: `${OGGI}T08:10:00`,
    });
    expect(esito.client_op_id).not.toBe('targa-undo');
    expect(bloccaCard(esito)).toBe(true);
    expect(offreRegistraConOra(esito)).toBe(false);
    // The stored copy, the one an app restarted finds.
    const salvati = repo.salvaEsiti.mock.calls.at(-1)[0];
    expect(salvati[SALTATA.key]).toMatchObject({ esito: 'da_verificare', inviata_ms: INVIO_UNDO });
  });

  it('l /undo che la rilettura trova fatto, con la sua richiesta forse aperta: la presa e da verificare', async () => {
    // The reread after the failure found the dose open: the /undo arrived,
    // but its request may still be open, and it is within W + margin.
    const errore = erroreUndo([], [SALTATA.key]);
    const { actions, repo, stato } = await banco({ upsertLogsBatch: vi.fn().mockRejectedValue(errore) });
    const prima = Date.now();
    await actions.correggiAPresa(SALTATA.key, SCELTA);
    const dopo = Date.now();
    expect(repo.upsertLogsBatch).toHaveBeenCalledTimes(1);
    const esito = esitoDi(stato);
    expect(esito).toMatchObject({ esito: 'da_verificare', presa: true });
    expect(esito.inviata_ms).toBeGreaterThanOrEqual(prima);
    expect(esito.inviata_ms).toBeLessThanOrEqual(dopo);
    expect(offreRegistraConOra(esito)).toBe(false);
  });

  it('senza Mini, sul solo telefono: la saltata si annulla e la presa si registra', async () => {
    const { actions, chiamate } = await banco({ leggiDoseDalMini: undefined });
    await actions.correggiAPresa(SALTATA.key, SCELTA);
    expect(chiamate).toEqual(['upsert:ripristina', 'upsert:presa']);
  });
});
