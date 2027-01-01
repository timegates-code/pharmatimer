// @vitest-environment node
// ============================================================
// Un gesto non si perde (avviso 15 della fase 1, decisioni dell'1/1/2027): cio che una
// rilettura, un altro gesto o il Mini possono fare al piano, un caso per volta.
// SENTINEL_QV_PIN_GESTI
// ============================================================
// Il telefono e il suo Mini sono quelli di test/postoNelTempo.js, dove le stesse cose si
// incrociano a caso. L'app intera, coi disegni, e in OggiView.presaCheResta.test.jsx.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createActions } from './actions.js';
import { reducer, initialState } from './reducer.js';
import { creaRegistro } from '../domain/registro.js';
import { DOMANI, IERI, OGGI, al, chiave, mondo } from '../test/postoNelTempo.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const PRIMA = chiave(OGGI, 1);
const SECONDA = chiave(OGGI, 2);

describe('le righe che il Mini ha accettato, e solo quelle', () => {
  const OTTO_SEDICI = ['08:00', '16:00'];

  it('registra la presa e non sposta la dose dopo: a schermo c e l ora che ha il Mini, da subito', async () => {
    // SENTINEL_QV_PIN_SOLO_ACCETTATE
    const w = await mondo('intervallo', OTTO_SEDICI, al(OGGI, '10:00'), true);
    w.rifiutaIlRicalcolo(true);
    expect(await w.presa(PRIMA)).toEqual({ ok: true });
    expect(w.dose(PRIMA).stato).toBe('presa');
    expect(w.dose(SECONDA)).toMatchObject({ stato: 'prevista', ora_ricalcolata: null, ora_prevista: '16:00' });
    expect(w.stato().prompt).toBeNull();
  });

  it('il verso che lascia fare: accettato lo spostamento, resta l ora nuova', async () => {
    const w = await mondo('intervallo', OTTO_SEDICI, al(OGGI, '10:00'), true);
    await w.presa(PRIMA);
    expect(w.dose(SECONDA)).toMatchObject({ stato: 'ricalcolata', ora_ricalcolata: `${OGGI}T22:00` });
    expect(w.stato().prompt).toMatchObject({ entryKey: SECONDA });
  });
});

describe('una lettura che cade sulla copia non porta niente dal Mini', () => {
  it('se la copia non ha la presa che il Mini ha confermato, la presa resta', async () => {
    // SENTINEL_QV_PIN_COPIA_SENZA_LA_PRESA -- il telefono pieno: la copia non si e scritta.
    const w = await mondo('fisso', ['08:00', '20:00'], al(OGGI, '08:10'), true);
    await w.presa(PRIMA);
    w.copiaSenza(PRIMA);
    w.trattieni(true);
    await w.rilettura();
    await w.lettura(0, 'cade');
    expect(w.dose(PRIMA).stato).toBe('presa');
  });

  it('ma cio che il guardiano ha saputo dal Mini per conto suo lo porta: la dose presa altrove e presa', async () => {
    // SENTINEL_QV_PIN_COPIA_PIU_NUOVA -- dopo una registrazione rilegge quei giorni, per la
    // copia, e non lo dice: la prima lettura che cade su di lei deve farlo vedere.
    const w = await mondo('fisso', ['08:00', '08:30'], al(OGGI, '08:40'), true);
    // Presa e annullata: di lei le card hanno una riga del Mini, aperta.
    await w.presa(SECONDA);
    await w.annulla(SECONDA);
    w.altrove(SECONDA);
    await w.presa(PRIMA);
    expect(w.dose(SECONDA).stato).toBe('prevista');
    w.trattieni(true);
    await w.rilettura();
    await w.lettura(0, 'cade');
    expect([w.dose(PRIMA).stato, w.dose(SECONDA).stato]).toEqual(['presa', 'presa']);
  });

  it('anche se un gesto di qui l aveva appena rimessa a posto: lui vale dal si del Mini, e la rilettura e venuta dopo', async () => {
    // SENTINEL_QV_PIN_CONFERMA_DAL_SI -- l annullo della prima riporta la seconda alla sua ora.
    const w = await mondo('intervallo', ['08:00', '20:00'], al(OGGI, '10:00'), true);
    await w.presa(PRIMA);
    w.altrove(SECONDA);
    await w.annulla(PRIMA);
    expect(w.dose(SECONDA).stato).toBe('prevista');
    w.trattieni(true);
    await w.rilettura();
    await w.lettura(0, 'cade');
    expect(w.dose(SECONDA).stato).toBe('presa');
  });

  it('e una lettura del Mini chiesta prima, che arriva dopo quella caduta, vale ancora', async () => {
    const w = await mondo('fisso', ['08:00', '20:00'], al(OGGI, '08:10'), true);
    w.altrove(PRIMA);
    w.trattieni(true);
    await w.rilettura();
    await w.rilettura();
    await w.lettura(1, 'cade');
    expect(w.dose(PRIMA).stato).toBe('prevista');
    await w.lettura(0, 'arriva');
    expect(w.dose(PRIMA).stato).toBe('presa');
  });
});

describe('la rilettura di una dose dopo un fallimento', () => {
  it('vale da quando e chiesta, e non dal tocco: cio che l altro telefono ha annullato in mezzo si vede', async () => {
    // SENTINEL_QV_PIN_CHIESTA_DOPO_IL_TOCCO -- a request may fail hours after its tap, and a
    // read of the log come in between.
    const w = await mondo('fisso', ['08:00', '08:30'], al(OGGI, '08:40'), true);
    await w.presa(PRIMA, 'in_corso');
    w.altrove(SECONDA);
    await w.rilettura();
    expect(w.dose(SECONDA).stato).toBe('presa');
    w.altrove(SECONDA);
    w.trattieni(true);
    await w.arriva(PRIMA, 'rifiutata');
    expect(w.dose(SECONDA).stato).toBe('prevista');
    expect(w.rotta()).toBeNull();
  });
});

describe('una dose da verificare si rilegge, e mentre la risposta viaggia', () => {
  /** Le 08:00 da verificare e la sua rilettura in viaggio, chiesta prima che il Mini la scrivesse. */
  async function rilettaInViaggio() {
    const w = await mondo('fisso', ['08:00', '08:30'], al(OGGI, '08:40'), true);
    // Presa e annullata: cosi il Mini ha anche la riga delle 08:30, aperta, e la rilettura la porta.
    await w.presa(SECONDA);
    await w.annulla(SECONDA);
    await w.presa(PRIMA, 'da_verificare');
    w.trattieni(true);
    await w.rileggi(false);
    return w;
  }
  const detto = (w, key) => [w.dose(key).stato, w.stato().esiti[key]?.esito ?? null];

  it('il Mini risponde alla sua richiesta: la dose e presa, e non torna «Non registrata»', async () => {
    // SENTINEL_QV_PIN_ESITO_CHE_TORNA
    const w = await rilettaInViaggio();
    await w.inRitardo(PRIMA);
    expect(detto(w, PRIMA)).toEqual(['presa', null]);
    await w.lettura(0, 'arriva');
    expect(detto(w, PRIMA)).toEqual(['presa', null]);
    expect(w.rotta()).toBeNull();
  });

  it('PRESA su un altra dose: quando arriva non la copre', async () => {
    // SENTINEL_QV_PIN_RILETTA_E_UN_ALTRO_GESTO
    const w = await rilettaInViaggio();
    await w.presa(SECONDA);
    await w.lettura(0, 'arriva');
    expect([detto(w, PRIMA), detto(w, SECONDA)]).toEqual([['prevista', 'da_verificare'], ['presa', null]]);
    expect(w.rotta()).toBeNull();
  });

  it('il verso che lascia fare: trovata, l esito se ne va e la dose e presa, in ogni disegno', async () => {
    // SENTINEL_QV_PIN_PRIMA_IL_PIANO
    const w = await mondo('fisso', ['08:00', '08:30'], al(OGGI, '08:40'), true);
    await w.presa(PRIMA, 'da_verificare');
    w.trattieni(true);
    await w.rileggi(true);
    expect(detto(w, PRIMA)).toEqual(['prevista', 'da_verificare']);
    await w.lettura(0, 'arriva');
    expect(detto(w, PRIMA)).toEqual(['presa', null]);
    expect(w.rotta()).toBeNull();
  });
});

describe('un registro che non si legge', () => {
  it('non e un giorno senza prese: lo dice, e il piano resta', async () => {
    // SENTINEL_QV_PIN_REGISTRO_ILLEGGIBILE
    const w = await mondo('fisso', ['08:00', '20:00'], al(OGGI, '08:10'), true);
    await w.presa(PRIMA);
    w.illeggibile(true);
    await w.rilettura();
    expect(w.dose(PRIMA).stato).toBe('presa');
    expect(w.stato().error).toMatchObject({ kind: 'repo', message: 'Errore nel ricalcolo del piano' });
  });
});

describe('il giorno del piano', () => {
  it('una lettura chiesta prima di mezzanotte e arrivata dopo non riporta il piano a ieri', async () => {
    // SENTINEL_QV_PIN_GIORNO_DEL_PIANO
    const w = await mondo('fisso', ['08:00', '20:00'], al(OGGI, '23:59'), true);
    w.trattieni(true);
    await w.rilettura();
    w.trattieni(false);
    await w.vai(al(DOMANI, '00:00'));
    expect(w.stato().lastBuiltForDay).toBe(DOMANI);
    await w.lettura(0, 'arriva');
    expect(w.stato().lastBuiltForDay).toBe(DOMANI);
    expect(w.stato().plan.some((e) => e.dateStr === IERI)).toBe(false);
  });
});

// ============================================================
// Un telefono solo, senza la corsa di postoNelTempo.js: le 08:00 e le 08:30, alle 08:35, e il
// registro che gli da la prova. Nell'app getState() segue un dispatch di un disegno: qui il
// disegno lo fa la prova.
// ============================================================
const PROFILO = {
  id: 1, nome_profilo: 'Test', ora_sveglia: '07:00', ora_colazione: '08:00', ora_pranzo: '13:00', ora_cena: '20:00',
  ora_sonno: '23:00', attivo: 1,
};
const FARMACO = {
  id: 1, nome: 'Prova', funzione: '', tipo_frequenza: 'fisso', intervallo_ore: null, intervallo_minimo_ore: null,
  dosi_giornaliere: 2, relazione_pasto: 'indifferente', data_inizio: '2026-12-01', data_fine: null, attivo: 1,
};
const ORARI = [[1, 480], [2, 510]].map(([n, offset_minuti]) => ({
  id: n, farmaco_id: 1, dose_numero: n, offset_minuti, ancora_riferimento: 'assoluto',
}));
const RIGA = {
  farmaco_id: 1, data: OGGI, dose_numero: 1, ora_prevista: '08:00', ora_effettiva: `${OGGI}T08:05:00`, delta_minuti: 5,
  ora_ricalcolata: null, gap_minuti: 0, recupero_minuti: 0, stato: 'presa', note: null,
};

async function apri(repoExtra = {}) {
  vi.setSystemTime(al(OGGI, '08:35'));
  let vero = { ...initialState };
  let disegnato = vero;
  const registro = { righe: [] };
  const repo = {
    getProfili: async () => [PROFILO],
    getFarmaci: async () => [FARMACO],
    getAllOrari: async () => ORARI,
    getAllSettings: async () => [],
    getLogByRange: async () => registro.righe,
    outboxCounts: async () => ({ pending: 0, parked: 0 }),
    upsertLogsBatch: async (righe) => righe,
    ...repoExtra,
  };
  const actions = createActions({
    dispatch: (a) => {
      vero = reducer(vero, a);
    },
    getState: () => disegnato,
    repo,
  });
  const disegna = () => {
    disegnato = vero;
  };
  await actions.init();
  disegna();
  return { actions, registro, disegna, stato: (key) => vero.plan.find((e) => e.key === key).stato };
}

describe('«Invia adesso» su una registrazione rimasta dalla coda vecchia', () => {
  it.each([
    ['il Mini la registra', { esito: 'inviata' }],
    ['il Mini la ha gia', { esito: 'non_inviata', motivo: 'chiusa', stato_mini: 'presa' }],
  ])('%s: la dose e presa a schermo, anche se il piano non si rilegge mai', async (_che, detto) => {
    // SENTINEL_QV_PIN_RIMASTA_A_SCHERMO
    const guardiano = creaRegistro();
    const t = await apri({
      noto: () => guardiano.note(),
      inviaRimasta: async () => {
        guardiano.impara([RIGA]);
        return detto;
      },
    });
    t.registro.righe = new Promise(() => {});
    void t.actions.inviaRimasta(7);
    await vi.waitFor(() => expect(t.stato(PRIMA)).toBe('presa'));
  });
});

// Fra il piano mandato e il piano disegnato passa un momento, e in quel momento si puo toccare
// un'altra dose.
describe('un tocco prima che il piano appena riletto sia disegnato', () => {
  it('non riporta aperta la dose che la rilettura aveva trovato presa', async () => {
    // SENTINEL_QV_PIN_UN_DISEGNO_DOPO
    const t = await apri();
    t.registro.righe = [RIGA];
    await t.actions.rebuildPlan();
    await t.actions.presa(SECONDA);
    t.disegna();
    expect([t.stato(PRIMA), t.stato(SECONDA)]).toEqual(['presa', 'presa']);
  });

  it('e se non riesce rimette a posto solo la sua', async () => {
    const t = await apri({ upsertLogsBatch: vi.fn().mockRejectedValue({ code: 'TRANSACTION_ABORT', message: 'boom' }) });
    t.registro.righe = [RIGA];
    await t.actions.rebuildPlan();
    expect(await t.actions.presa(SECONDA)).toEqual({ ok: false });
    t.disegna();
    expect([t.stato(PRIMA), t.stato(SECONDA)]).toEqual(['presa', 'prevista']);
  });
});
