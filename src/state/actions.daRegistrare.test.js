// @vitest-environment node
// ============================================================
// S2b -- the thunks and condition 5: the instant of the gesture and the doses
// past T + n reach the domain; a registration is accepted at any time; the
// copy and the outcomes out of the plan reach the state.
// SENTINEL_S2B_ACTIONS_SUITE
// ============================================================

import { describe, it, expect, vi } from 'vitest';
import { createActions } from './actions.js';
import { reducer, initialState } from './reducer.js';

function oggiStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const OGGI = oggiStr();
const FISSO = {
  id: 1, nome: 'Fisso', tipo_frequenza: 'fisso', intervallo_ore: null, intervallo_minimo_ore: null,
  dosi_giornaliere: 2, relazione_pasto: 'indifferente', data_inizio: '2020-01-01', data_fine: null, attivo: 1,
};
const INTERVALLO = { ...FISSO, id: 2, nome: 'Intervallo', tipo_frequenza: 'intervallo', intervallo_ore: 8 };

function voce(farmaco, doseNumero, oraPrevista, extra = {}) {
  return {
    key: `${OGGI}-${farmaco.id}-${doseNumero}`,
    dateStr: OGGI,
    farmaco,
    orario: { id: farmaco.id * 10 + doseNumero, farmaco_id: farmaco.id, dose_numero: doseNumero },
    ora_prevista: oraPrevista,
    ora_ricalcolata: null,
    ora_ricalcolata_originale: null,
    ora_effettiva: null,
    delta_minuti: null,
    gap_minuti: 0,
    gap_originale: 0,
    recupero_minuti: 0,
    stato: 'prevista',
    dose_prec_saltata: false,
    ...extra,
  };
}

function banco(statoIniziale, repoExtra = {}) {
  let state = { ...initialState, status: 'ready', ...statoIniziale };
  const dispatched = [];
  const dispatch = (a) => {
    dispatched.push(a);
    state = reducer(state, a);
  };
  const repo = { upsertLogsBatch: vi.fn().mockResolvedValue([]), ...repoExtra };
  const actions = createActions({ dispatch, getState: () => state, repo });
  return { actions, dispatched, repo, stato: () => state };
}

describe('i thunk e la condizione 5', () => {
  it('una PRESA toccata mentre T + n scade si registra', async () => {
    // SENTINEL_S2B_PIN_PRESA_A_TN -- T + n changes what the app proposes,
    // never what it accepts.
    const d1 = voce(FISSO, 1, '08:00');
    const { actions, repo } = banco({ plan: [d1], simulatedNow: '09:30' });
    const r = await actions.presa(d1.key);
    expect(r.ok).toBe(true);
    expect(repo.upsertLogsBatch).toHaveBeenCalledTimes(1);
    const [righe, op] = repo.upsertLogsBatch.mock.calls[0];
    expect(op).toBe('presa');
    expect(righe.map((l) => l.stato)).toEqual(['presa']);
    expect(righe[0].ora_effettiva).toBe(`${OGGI}T09:30:00`);
  });

  it('decisione 16 nel thunk: la presa di un altra dose non segna saltata una dose oltre T + n', async () => {
    // SENTINEL_S2B_PIN_THUNK_PROTETTE
    const d1 = voce(FISSO, 1, '08:00');
    const d2 = voce(FISSO, 2, '12:00');
    const { actions, repo } = banco({ plan: [d1, d2], simulatedNow: '12:30' });
    await actions.presa(d2.key);
    const [righe] = repo.upsertLogsBatch.mock.calls[0];
    expect(righe.map((l) => `${l.dose_numero}:${l.stato}`)).toEqual(['2:presa']);
  });

  it('decisione 16 nel thunk: la presa di un altra dose non ricalcola una dose oltre T + n', async () => {
    // The instant of the gesture and the doses not to touch reach the domain
    // together: without them the 16:00, past T + n, would move to 01:20.
    const d1 = voce(INTERVALLO, 1, '08:00');
    const d2 = voce(INTERVALLO, 2, '16:00');
    const { actions, repo } = banco({ plan: [d1, d2], simulatedNow: '17:30' });
    await actions.presa(d1.key, { oraEffettiva: '17:20' });
    const [righe] = repo.upsertLogsBatch.mock.calls[0];
    expect(righe.map((l) => `${l.dose_numero}:${l.stato}`)).toEqual(['1:presa']);
  });

  it('punto 2 nel thunk: l annullamento che toglierebbe PRESA alla dose dopo si rifiuta, col quando', async () => {
    // SENTINEL_S2B_PIN_THUNK_ANNULLA
    const d1 = voce(INTERVALLO, 1, '08:00', { stato: 'presa', ora_effettiva: `${OGGI}T10:00:00`, delta_minuti: 120 });
    const d2 = voce(INTERVALLO, 2, '16:00', {
      stato: 'ricalcolata', ora_ricalcolata: `${OGGI}T18:00`, ora_ricalcolata_originale: `${OGGI}T18:00`,
    });
    const { actions, repo, dispatched } = banco({ plan: [d1, d2], simulatedNow: '17:30' });
    const r = await actions.annullaAssunzione(d1.key);
    expect(r.ok).toBe(false);
    expect(r.code).toBe('ANNULLAMENTO_DOSE_SUCCESSIVA');
    expect(repo.upsertLogsBatch).not.toHaveBeenCalled();
    const errore = dispatched.find((a) => a.type === 'SET_ERROR');
    expect(errore.payload.message).toBe(
      'Impossibile annullare. La dose successiva non sarebbe più da prendere. Puoi annullare dalle 19:00.'
    );
  });
});

describe('la copia e gli esiti fuori dal piano', () => {
  const profilo = {
    id: 1, nome_profilo: 'Test', ora_sveglia: '07:00', ora_colazione: '08:00', ora_pranzo: '12:30',
    ora_cena: '19:30', ora_sonno: '23:00', attivo: 1,
  };
  const chiaveVecchia = '2026-01-02-1-1';
  const esitoVecchio = {
    chiave: chiaveVecchia, farmaco_id: 1, data: '2026-01-02', dose_numero: 1,
    esito: 'non_registrata', causa: 'mini', op: 'presa', presa: true,
    ora_tocco: '2026-01-02T08:02:00', inviata_ms: null, bersaglio: { stato: 'presa' },
    ora_prevista: '08:00', ora_ricalcolata: null, gap_minuti: 0, recupero_minuti: 0,
  };

  function repoDiInit(extra = {}) {
    let irraggiungibile = null;
    return {
      getProfili: vi.fn().mockResolvedValue([profilo]),
      getFarmaci: vi.fn().mockResolvedValue([FISSO]),
      getAllOrari: vi.fn().mockResolvedValue([]),
      getAllSettings: vi.fn().mockResolvedValue([]),
      getLogByRange: vi.fn().mockImplementation(async () => {
        irraggiungibile = extra.copia === true ? true : irraggiungibile;
        return [];
      }),
      isUnreachable: () => irraggiungibile,
      getMirrorFreshness: () => (extra.copia === true ? '2026-12-26T07:15:00.000Z' : null),
      outboxCounts: vi.fn().mockResolvedValue({ pending: 0, parked: 0 }),
      elencaRimaste: vi.fn().mockResolvedValue([]),
      leggiEsiti: () => (extra.esiti ?? {}),
      salvaEsiti: vi.fn().mockResolvedValue(undefined),
      rileggiEsiti: vi.fn().mockResolvedValue({ esiti: [], registrate: [], risposto: false }),
      leggiDoseDalMini: vi.fn().mockResolvedValue({ risposto: true, riga: null }),
      ...extra.repo,
    };
  }

  it('dopo un apertura dalla copia il latch e l eta della copia arrivano nello stato', async () => {
    // SENTINEL_S2B_PIN_FASCIA_ALL_APERTURA
    const { actions, stato } = banco({ status: 'idle' }, repoDiInit({ copia: true }));
    await actions.init();
    expect(stato().senzaCollegamento).toBe(true);
    expect(stato().etaCopia).toBe(Date.parse('2026-12-26T07:15:00.000Z'));
  });

  it('gli esiti delle dosi uscite dal piano non si tolgono da soli', async () => {
    // SENTINEL_S2B_PIN_FUORI_PIANO_RESTA
    const { actions, stato } = banco({ status: 'idle' }, repoDiInit({ esiti: { [chiaveVecchia]: esitoVecchio } }));
    await actions.init();
    expect(stato().esiti[chiaveVecchia]).toBeDefined();
    await actions.rebuildPlan();
    await actions.rileggiEsiti({ forza: true });
    expect(stato().esiti[chiaveVecchia]).toBeDefined();
  });

  it('la registrazione di una dose fuori dal piano non tocca il piano di Oggi', async () => {
    // SENTINEL_S2B_PIN_FUORI_PIANO_PIANO
    const { actions, stato, dispatched, repo } = banco(
      { status: 'idle' },
      repoDiInit({ esiti: { [chiaveVecchia]: esitoVecchio } }),
    );
    await actions.init();
    const pianoPrima = stato().plan;
    const daQui = dispatched.length;
    const r = await actions.registraFuoriPiano(chiaveVecchia, 'salta');
    expect(r.ok).toBe(true);
    const tipi = dispatched.slice(daQui).map((a) => a.type);
    expect(tipi).not.toContain('COMMIT_APPLY_RESULT');
    expect(tipi).not.toContain('SET_PLAN');
    expect(stato().plan).toBe(pianoPrima);
    const [righe, op] = repo.upsertLogsBatch.mock.calls.at(-1);
    expect(op).toBe('salta');
    expect(righe).toEqual([expect.objectContaining({
      farmaco_id: 1, data: '2026-01-02', dose_numero: 1, stato: 'saltata', ora_prevista: '08:00',
    })]);
    expect(stato().esiti[chiaveVecchia]).toBeUndefined();
  });

  it('la presa di una dose fuori dal piano con l /undo partito senza risposta resta da verificare', async () => {
    // SENTINEL_S2B_PIN_UNDO_INCERTO_FUORI_PIANO -- the same road, the same rule.
    const invio = 1_700_000_000_000;
    const errore = Object.assign(new Error('Registrazione non riuscita'), {
      code: 'REGISTRAZIONE',
      registrate: [],
      esiti: [{
        chiave: chiaveVecchia, farmaco_id: 1, data: '2026-01-02', dose_numero: 1, esito: 'da_verificare',
        causa: 'aperta', op: 'ripristina', presa: false, inviata_ms: invio, bersaglio: { stato: 'aperta' },
      }],
    });
    const { actions, repo, stato } = banco(
      { status: 'idle' },
      repoDiInit({
        esiti: { [chiaveVecchia]: esitoVecchio },
        repo: {
          leggiDoseDalMini: vi.fn().mockResolvedValue({ risposto: true, riga: { stato: 'saltata', dose_numero: 1 } }),
          upsertLogsBatch: vi.fn().mockRejectedValue(errore),
        },
      }),
    );
    await actions.init();
    await actions.registraFuoriPiano(chiaveVecchia, 'presa', { dataEffettiva: '2026-01-02', oraEffettiva: '08:02' });
    expect(repo.upsertLogsBatch).toHaveBeenCalledTimes(1);
    expect(stato().esiti[chiaveVecchia]).toMatchObject({ esito: 'da_verificare', presa: true, inviata_ms: invio });
  });

  it('la presa di una dose fuori dal piano passa dalla strada di Correggi a presa', async () => {
    const { actions, repo } = banco(
      { status: 'idle' },
      repoDiInit({ esiti: { [chiaveVecchia]: esitoVecchio } }),
    );
    await actions.init();
    await actions.registraFuoriPiano(chiaveVecchia, 'presa', { dataEffettiva: '2026-01-02', oraEffettiva: '08:02' });
    expect(repo.leggiDoseDalMini).toHaveBeenCalledWith({ farmaco_id: 1, data: '2026-01-02', dose_numero: 1 });
    const [righe, op] = repo.upsertLogsBatch.mock.calls.at(-1);
    expect(op).toBe('presa');
    expect(righe).toEqual([expect.objectContaining({ stato: 'presa', ora_effettiva: '2026-01-02T08:02:00' })]);
  });
});

// ============================================================
// S2b, risposta alla prima chiusura del 26/12: nessuna strada manda una
// richiesta nuova su una dose che ne ha una ancora incerta (in corso o da
// verificare). La presa di un'altra dose non la segna saltata e non la
// ricalcola: la cambia solo la sua registrazione, come una dose oltre T + n.
// SENTINEL_S2B_PIN_INCERTA_PROTETTA
// ============================================================
describe('una dose con la sua richiesta ancora incerta', () => {
  const profilo = {
    id: 1, nome_profilo: 'Test', ora_sveglia: '07:00', ora_colazione: '08:00', ora_pranzo: '12:30',
    ora_cena: '19:30', ora_sonno: '23:00', attivo: 1,
  };

  async function apriCon(plan, esitiIniziali, simulatedNow) {
    let state = { ...initialState, status: 'idle', simulatedNow };
    const dispatch = (a) => {
      state = reducer(state, a);
    };
    const repo = {
      getProfili: vi.fn().mockResolvedValue([profilo]),
      getFarmaci: vi.fn().mockResolvedValue([FISSO, INTERVALLO]),
      getAllOrari: vi.fn().mockResolvedValue([]),
      getAllSettings: vi.fn().mockResolvedValue([]),
      getLogByRange: vi.fn().mockResolvedValue([]),
      outboxCounts: vi.fn().mockResolvedValue({ pending: 0, parked: 0 }),
      elencaRimaste: vi.fn().mockResolvedValue([]),
      leggiEsiti: () => esitiIniziali,
      salvaEsiti: vi.fn().mockResolvedValue(undefined),
      rileggiEsiti: vi.fn().mockResolvedValue({ esiti: [], registrate: [], risposto: false }),
      upsertLogsBatch: vi.fn().mockResolvedValue([]),
    };
    const actions = createActions({ dispatch, getState: () => state, repo });
    await actions.init();
    dispatch({ type: 'SET_PLAN', payload: plan });
    return { actions, repo };
  }

  const incerta = (entry) => ({
    chiave: entry.key, farmaco_id: entry.farmaco.id, data: entry.dateStr, dose_numero: entry.orario.dose_numero,
    esito: 'da_verificare', causa: 'aperta', op: 'presa', presa: true, ora_tocco: `${entry.dateStr}T08:05:00`,
    inviata_ms: Date.now(), bersaglio: { stato: 'presa' }, client_op_id: 'targa-aperta',
  });
  const righeDi = (repo) => repo.upsertLogsBatch.mock.calls.at(-1)[0].map((l) => `${l.dose_numero}:${l.stato}`);

  it('la presa di un altra dose non la segna saltata', async () => {
    const d1 = voce(FISSO, 1, '08:00');
    const d2 = voce(FISSO, 2, '12:00');
    const { actions, repo } = await apriCon([d1, d2], { [d1.key]: incerta(d1) }, '08:30');
    await actions.presa(d2.key);
    expect(righeDi(repo)).toEqual(['2:presa']);
  });

  it('la presa della dose prima non la ricalcola', async () => {
    const d1 = voce(INTERVALLO, 1, '08:00');
    const d2 = voce(INTERVALLO, 2, '16:00');
    const { actions, repo } = await apriCon([d1, d2], { [d2.key]: incerta(d2) }, '08:30');
    await actions.presa(d1.key);
    expect(righeDi(repo)).toEqual(['1:presa']);
  });

  it('il verso che lascia fare: senza una richiesta incerta la dose dopo si ricalcola', async () => {
    // Until 2026-12-30 the dose before was marked saltata too: decision 1 of
    // that day, only the person's tap on Saltata marks it.
    const f1 = voce(FISSO, 1, '08:00');
    const f2 = voce(FISSO, 2, '12:00');
    const fisso = await apriCon([f1, f2], {}, '08:30');
    await fisso.actions.presa(f2.key);
    expect(righeDi(fisso.repo)).toEqual(['2:presa']);

    const i1 = voce(INTERVALLO, 1, '08:00');
    const i2 = voce(INTERVALLO, 2, '16:00');
    const intervallo = await apriCon([i1, i2], {}, '08:30');
    await intervallo.actions.presa(i1.key);
    expect(righeDi(intervallo.repo)).toEqual(['1:presa', '2:ricalcolata']);
  });
});

// ============================================================
// S2b, risposta alla prima chiusura del 26/12: la fine tardiva di una
// richiesta tocca solo lo esito del suo stesso gesto. Sullo esito di un altro
// gesto non toglie e non cambia niente: fa ripartire la rilettura e il piano.
// SENTINEL_S2B_PIN_FINE_TARDIVA
// ============================================================
describe('la fine tardiva di una richiesta', () => {
  const profilo = {
    id: 1, nome_profilo: 'Test', ora_sveglia: '07:00', ora_colazione: '08:00', ora_pranzo: '12:30',
    ora_cena: '19:30', ora_sonno: '23:00', attivo: 1,
  };
  const CHIAVE = '2026-01-02-1-1';
  // The presa of "Correggi a presa", da verificare while its /undo is open:
  // it carries no targa, the /undo is another gesture.
  const presaDaVerificare = {
    chiave: CHIAVE, farmaco_id: 1, data: '2026-01-02', dose_numero: 1,
    esito: 'da_verificare', causa: 'aperta', op: 'presa', presa: true,
    ora_tocco: '2026-01-02T08:02:00', inviata_ms: 1_700_000_000_000, bersaglio: { stato: 'presa' },
  };

  async function apri(esito) {
    let ascolta = null;
    const repo = {
      getProfili: vi.fn().mockResolvedValue([profilo]),
      getFarmaci: vi.fn().mockResolvedValue([FISSO]),
      getAllOrari: vi.fn().mockResolvedValue([]),
      getAllSettings: vi.fn().mockResolvedValue([]),
      getLogByRange: vi.fn().mockResolvedValue([]),
      outboxCounts: vi.fn().mockResolvedValue({ pending: 0, parked: 0 }),
      elencaRimaste: vi.fn().mockResolvedValue([]),
      leggiEsiti: () => ({ [CHIAVE]: esito }),
      salvaEsiti: vi.fn().mockResolvedValue(undefined),
      rileggiEsiti: vi.fn().mockResolvedValue({ esiti: [], registrate: [], risposto: false }),
      ascoltaEsiti: vi.fn((fn) => {
        ascolta = fn;
        return () => {};
      }),
    };
    const b = banco({ status: 'idle' }, repo);
    await b.actions.init();
    const riletture = repo.rileggiEsiti.mock.calls.length;
    const letture = repo.getLogByRange.mock.calls.length;
    return { ...b, repo, ascolta, riletture, letture };
  }

  const scorri = async () => {
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  };

  it('l /undo registrato in ritardo non toglie la presa: rilettura e piano ripartono', async () => {
    const { stato, repo, ascolta, riletture, letture } = await apri(presaDaVerificare);
    ascolta({ chiave: CHIAVE, tipo: 'registrata', client_op_id: 'targa-undo' });
    await scorri();
    expect(stato().esiti[CHIAVE]).toMatchObject({ esito: 'da_verificare', op: 'presa', presa: true });
    expect(repo.rileggiEsiti.mock.calls.length).toBeGreaterThan(riletture);
    expect(repo.getLogByRange.mock.calls.length).toBeGreaterThan(letture);
  });

  it('l /undo rifiutato in ritardo non fa rifiutata una presa mai partita', async () => {
    const { stato, repo, ascolta, riletture } = await apri(presaDaVerificare);
    ascolta({ chiave: CHIAVE, tipo: 'rifiutata', causa: 'chiusa', client_op_id: 'targa-undo' });
    await scorri();
    expect(stato().esiti[CHIAVE]).toMatchObject({ esito: 'da_verificare', causa: 'aperta' });
    expect(repo.rileggiEsiti.mock.calls.length).toBeGreaterThan(riletture);
  });

  it('il verso che lascia fare: la fine tardiva del suo stesso gesto toglie il suo esito', async () => {
    const proprio = { ...presaDaVerificare, client_op_id: 'targa-1' };
    const { stato, ascolta } = await apri(proprio);
    ascolta({ chiave: CHIAVE, tipo: 'registrata', client_op_id: 'targa-1' });
    await scorri();
    expect(stato().esiti[CHIAVE]).toBeUndefined();
  });

  it('il verso che lascia fare: il rifiuto tardivo del suo stesso gesto lo fa rifiutata', async () => {
    const proprio = { ...presaDaVerificare, client_op_id: 'targa-1' };
    const { stato, ascolta } = await apri(proprio);
    ascolta({ chiave: CHIAVE, tipo: 'rifiutata', causa: 'chiusa', client_op_id: 'targa-1' });
    await scorri();
    expect(stato().esiti[CHIAVE]).toMatchObject({ esito: 'rifiutata', causa: 'chiusa' });
  });
});
