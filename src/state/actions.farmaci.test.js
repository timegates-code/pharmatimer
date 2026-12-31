// ============================================================
// actions.addFarmaco / updateFarmaco / deleteFarmaco.
// ============================================================
// Decisione 3 del 31/12/2026 (causa 4): un farmaco si salva con un invio solo,
// orari compresi, e dopo «Salva» l'app dice una di tre cose, mai il falso. Prima
// questo file fissava due richieste dentro una "transazione" del telefono e la
// striscia di errore: sono cambiate con quella decisione.
//
// Pattern: repo finto + il reducer vero, cosi si guarda lo stato che arriva a
// schermo e non l'elenco delle azioni.
// SENTINEL_FO_PIN_THUNK_SALVA

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createActions } from './actions.js';
import { reducer, initialState } from './reducer.js';
import { RepositoryError } from '../data/repository/RepositoryError.js';
import { INCERTI_LS_KEY } from '../data/repository/salvataggiStore.js';
import { ATTESA_REGISTRAZIONE_MS, MARGINE_NON_REGISTRATA_MS } from '../domain/constants.js';

const P_ATTIVO = {
  id: 1, nome_profilo: 'Standard',
  ora_sveglia: '07:00', ora_colazione: '07:30',
  ora_pranzo: '13:00', ora_cena: '20:30', ora_sonno: '23:30',
  attivo: 1,
};
const OGGI = '2027-01-02';
const FARMACO_NEW = {
  nome: 'Medrol 16mg', principio_attivo: 'metilprednisolone', funzione: 'Corticosteroide',
  tipo_frequenza: 'fisso', intervallo_ore: null, intervallo_minimo_ore: null,
  dosi_giornaliere: 2, relazione_pasto: 'dopo', dettaglio_pasto: null, note: null,
  data_inizio: OGGI, data_fine: null,
};
const ORARI_NEW = [
  { dose_numero: 1, offset_minuti: 480, ancora_riferimento: 'assoluto', descrizione_momento: null, ora_prevista: '08:00' },
  { dose_numero: 2, offset_minuti: 1200, ancora_riferimento: 'assoluto', descrizione_momento: null, ora_prevista: '20:00' },
];
const INVIO = { id: 'scheda-1', n: 1 };
const sulMini = (id, dati, orari) => ({
  farmaco: { id, ...dati, attivo: 1, demo: 0 },
  orari: orari.map((o, i) => ({ id: id * 10 + i, farmaco_id: id, ...o })),
});

function crea({ stato = {}, repo = {} } = {}) {
  const box = {
    state: {
      ...initialState, status: 'ready', profili: [P_ATTIVO], profiloAttivo: P_ATTIVO,
      lastBuiltForDay: OGGI, ...stato,
    },
    azioni: [],
  };
  const r = {
    salvaFarmaco: vi.fn(async ({ id, farmaco, orari }) => ({ ...sulMini(id ?? 77, farmaco, orari), copia: true })),
    deleteFarmaco: vi.fn().mockResolvedValue(undefined),
    // The reread after a save does not answer, unless a test says so.
    leggiElenco: vi.fn().mockResolvedValue(null),
    getLogByRange: vi.fn().mockResolvedValue([]),
    addFarmaco: vi.fn(), updateFarmaco: vi.fn(), replaceOrariForFarmaco: vi.fn(), withTransaction: vi.fn(),
    outboxCounts: vi.fn().mockResolvedValue({ pending: 0, parked: 0 }),
    // What the opening reads.
    getProfili: vi.fn().mockResolvedValue([P_ATTIVO]),
    getFarmaci: vi.fn().mockResolvedValue([]),
    getAllOrari: vi.fn().mockResolvedValue([]),
    getAllSettings: vi.fn().mockResolvedValue({}),
    ...repo,
  };
  const actions = createActions({
    dispatch: (a) => { box.azioni.push(a); box.state = reducer(box.state, a); },
    getState: () => box.state,
    repo: r,
  });
  return { box, repo: r, actions };
}

const errore = (dati) => Object.assign(new RepositoryError({ code: 'SALVATAGGIO', message: 'x' }), dati);
const respiro = async () => { for (let i = 0; i < 50; i += 1) await Promise.resolve(); };
const rileggi = async (actions) => { await actions.rileggiEsiti({ forza: true }); await respiro(); };
const dosi = (box, giorno = OGGI) => box.state.plan.filter((e) => e.dateStr === giorno).map((e) => `${e.farmaco.nome} ${e.ora_prevista}`);

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${OGGI}T07:00:00`));
});
afterEach(() => vi.useRealTimers());

describe('actions.addFarmaco', () => {
  it('(1) un invio solo: farmaco, orari e segno insieme, e niente delle due richieste di prima', async () => {
    const { repo, actions } = crea();
    const r = await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    expect(r).toMatchObject({ ok: true, id: 77 });
    expect(repo.salvaFarmaco).toHaveBeenCalledTimes(1);
    expect(repo.salvaFarmaco).toHaveBeenCalledWith({
      id: null, farmaco: { ...FARMACO_NEW, attivo: 1 }, orari: ORARI_NEW, invio: INVIO,
    });
    expect(repo.addFarmaco).not.toHaveBeenCalled();
    expect(repo.replaceOrariForFarmaco).not.toHaveBeenCalled();
    expect(repo.withTransaction).not.toHaveBeenCalled();
  });

  it('salvato, e l elenco non si rilegge: compare lo stesso nell elenco e in Oggi, e nessun errore a schermo', async () => {
    const { box, actions } = crea({
      repo: { leggiElenco: vi.fn().mockRejectedValue(new Error('giu')), getLogByRange: vi.fn().mockRejectedValue(new Error('giu')) },
    });
    const r = await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    await respiro();
    expect(r.ok).toBe(true);
    expect(box.state.farmaci.map((f) => f.nome)).toEqual(['Medrol 16mg']);
    expect(dosi(box)).toEqual(['Medrol 16mg 08:00', 'Medrol 16mg 20:00']);
    expect(box.state.error).toBeNull();
  });

  it('salvato, e l elenco si rilegge: vale quello del Mini', async () => {
    const mini = sulMini(77, { ...FARMACO_NEW, note: 'dal Mini' }, ORARI_NEW);
    const { box, actions } = crea({ repo: { leggiElenco: vi.fn().mockResolvedValue({ farmaci: [mini.farmaco], orari: mini.orari }) } });
    await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    await respiro();
    expect(box.state.farmaci[0].note).toBe('dal Mini');
  });

  it('una rilettura partita prima di un altro salvataggio non lo ricopre', async () => {
    let risolvi;
    const { box, repo, actions } = crea({ repo: { leggiElenco: vi.fn(() => new Promise((r) => { risolvi = r; })) } });
    await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    await respiro();
    const vecchia = risolvi;
    repo.salvaFarmaco.mockImplementation(async ({ farmaco, orari }) => ({ ...sulMini(78, farmaco, orari), copia: true }));
    await actions.addFarmaco({ ...FARMACO_NEW, nome: 'Eutirox 50' }, ORARI_NEW, { id: 'scheda-2', n: 1 });
    vecchia({ farmaci: [], orari: [] });
    await respiro();
    expect(box.state.farmaci.map((f) => f.nome)).toEqual(['Medrol 16mg', 'Eutirox 50']);
  });

  it('(2) non salvato: lo dice il testo che torna alla scheda, col motivo del Mini; niente nell elenco e nessuna striscia', async () => {
    const { box, actions } = crea({
      repo: { salvaFarmaco: vi.fn().mockRejectedValue(errore({ esito: 'non_salvato', causa: 'rifiuto', motivo: 'La data di inizio è già passata.' })) },
    });
    const r = await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    expect(r).toMatchObject({ ok: false, esito: 'non_salvato' });
    expect(r.testo).toMatch(/^Non salvato\. Il Mini non ha accettato i dati: La data di inizio è già passata\.$/);
    expect(box.state.farmaci).toEqual([]);
    expect(box.state.error).toBeNull();
    expect(localStorage.getItem(INCERTI_LS_KEY)).toBeNull();
  });

  it('non salvato per la rete: dice di controllare la connessione', async () => {
    const { actions } = crea({ repo: { salvaFarmaco: vi.fn().mockRejectedValue(errore({ esito: 'non_salvato', causa: 'offline' })) } });
    const r = await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    expect(r.testo).toBe('Non salvato. Il telefono non è in rete: controlla la connessione, poi tocca Salva.');
  });

  it('gli orari non sono sul Mini: lo dice, e porta il numero del farmaco per il prossimo Salva', async () => {
    const { actions } = crea({ repo: { salvaFarmaco: vi.fn().mockRejectedValue(errore({ esito: 'orari_non_confermati', farmacoId: 42 })) } });
    const r = await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    expect(r).toMatchObject({ ok: false, esito: 'orari_non_confermati', farmacoId: 42 });
    expect(r.testo).toBe('Il farmaco è sul Mini, i suoi orari no. Tocca di nuovo Salva per mandarli.');
  });

  it('il telefono senza Mini che non riesce a scrivere: non salvato', async () => {
    const { actions } = crea({ repo: { salvaFarmaco: vi.fn().mockRejectedValue(new RepositoryError({ code: 'TRANSACTION_ABORT', message: 'quota' })) } });
    const r = await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    expect(r).toMatchObject({ ok: false, esito: 'non_salvato' });
    expect(r.testo).toMatch(/^Non salvato\. Il telefono non riesce a scrivere i dati\./);
  });
});

describe('actions.updateFarmaco', () => {
  const PRIMA = sulMini(5, { ...FARMACO_NEW, nome: 'Medrol' }, ORARI_NEW);
  const stato = { farmaci: [{ ...PRIMA.farmaco, demo: 1 }], orari: PRIMA.orari };

  it('(3) un invio solo, coi dati che la scheda non mostra presi dal farmaco di adesso', async () => {
    const { box, repo, actions } = crea({ stato });
    const patch = { ...FARMACO_NEW, note: 'riduzione' };
    const r = await actions.updateFarmaco(5, patch, [ORARI_NEW[0]], INVIO);
    expect(r).toMatchObject({ ok: true, id: 5 });
    const [mandato] = repo.salvaFarmaco.mock.calls[0];
    expect(mandato).toMatchObject({ id: 5, orari: [ORARI_NEW[0]], invio: INVIO });
    expect(mandato.farmaco).toMatchObject({ nome: 'Medrol 16mg', note: 'riduzione', demo: 1, attivo: 1 });
    expect(box.state.farmaci).toHaveLength(1);
    expect(dosi(box, '2027-01-03')).toEqual(['Medrol 16mg 08:00']);
  });

  it('(4) senza orari: manda quelli che il farmaco ha gia', async () => {
    const { repo, actions } = crea({ stato });
    await actions.updateFarmaco(5, { data_fine: '2027-02-01' }, undefined, INVIO);
    expect(repo.salvaFarmaco.mock.calls[0][0].orari.map((o) => o.offset_minuti)).toEqual([480, 1200]);
    expect(repo.updateFarmaco).not.toHaveBeenCalled();
  });

  it('eliminato intanto da un altro telefono: non salvato, lo dice, e l elenco si rilegge subito', async () => {
    const { box, repo, actions } = crea({
      stato, repo: { salvaFarmaco: vi.fn().mockRejectedValue(errore({ esito: 'non_salvato', causa: 'assente', motivo: 'Farmaco 5 non trovato' })) },
    });
    repo.leggiElenco.mockResolvedValue({ farmaci: [], orari: [] });
    const r = await actions.updateFarmaco(5, { note: 'x' }, ORARI_NEW, INVIO);
    await respiro();
    expect(r.testo).toBe('Non salvato. Questo farmaco non è più sul Mini: è stato eliminato.');
    expect(box.state.farmaci).toEqual([]);
  });

  it('una presa registrata resta registrata nel piano che si vede subito, senza rileggere il Mini', async () => {
    const { box, actions } = crea({
      stato: {
        ...stato,
        plan: [{
          key: `${OGGI}-5-1`, dateStr: OGGI, farmaco: PRIMA.farmaco, orario: PRIMA.orari[0], ora_prevista: '08:00',
          ora_ricalcolata: null, ora_ricalcolata_originale: null, ora_effettiva: `${OGGI}T06:50:00`, delta_minuti: -70,
          gap_minuti: 0, gap_originale: 0, recupero_minuti: 0, stato: 'presa', dose_prec_saltata: false,
        }],
      },
      repo: { getLogByRange: vi.fn(() => new Promise(() => {})) },
    });
    await actions.updateFarmaco(5, { note: 'x' }, ORARI_NEW, INVIO);
    const presa = box.state.plan.find((e) => e.key === `${OGGI}-5-1`);
    expect(presa).toMatchObject({ stato: 'presa', ora_effettiva: `${OGGI}T06:50:00`, delta_minuti: -70 });
  });
});

describe('non si sa: la riga dell elenco non sparisce da sola', () => {
  const nonSiSa = () => vi.fn().mockRejectedValue(errore({ esito: 'non_si_sa' }));

  it('lo dice alla scheda, e lo ricorda anche dopo una riapertura', async () => {
    const { box, actions } = crea({ repo: { salvaFarmaco: nonSiSa() } });
    const r = await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    expect(r).toMatchObject({ ok: false, esito: 'non_si_sa' });
    expect(r.testo).toBe('Non so se è stato salvato: il Mini non ha risposto. I dati sono ancora qui. Se tocchi di nuovo Salva non nasce un secondo farmaco.');
    expect(box.state.salvataggiIncerti).toMatchObject([{ codice: 'scheda-1', nome: 'Medrol 16mg', farmaco_id: null, stato: 'attesa' }]);

    const riaperta = crea();
    await riaperta.actions.init();
    expect(riaperta.box.state.status).toBe('ready');
    expect(riaperta.box.state.salvataggiIncerti).toMatchObject([{ codice: 'scheda-1', stato: 'attesa' }]);
  });

  it('riletto l elenco dal Mini, il farmaco c e: dice salvato, e compare nell elenco e in Oggi', async () => {
    const { box, repo, actions } = crea({ repo: { salvaFarmaco: nonSiSa() } });
    await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    const mini = sulMini(77, FARMACO_NEW, ORARI_NEW);
    repo.leggiElenco.mockResolvedValue({ farmaci: [mini.farmaco], orari: mini.orari });
    await rileggi(actions);
    expect(box.state.salvataggiIncerti).toMatchObject([{ stato: 'salvato' }]);
    expect(dosi(box)).toEqual(['Medrol 16mg 08:00', 'Medrol 16mg 20:00']);
  });

  it('se il Mini non risponde resta com e; quando risponde e il tempo e passato, dice che va aggiunto di nuovo', async () => {
    const { box, repo, actions } = crea({ repo: { salvaFarmaco: nonSiSa() } });
    await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    vi.setSystemTime(Date.now() + ATTESA_REGISTRAZIONE_MS + MARGINE_NON_REGISTRATA_MS + 1);
    await rileggi(actions);
    expect(box.state.salvataggiIncerti).toMatchObject([{ stato: 'attesa' }]);
    repo.leggiElenco.mockResolvedValue({ farmaci: [], orari: [] });
    await rileggi(actions);
    expect(box.state.salvataggiIncerti).toMatchObject([{ stato: 'da_rifare' }]);
    // non sparisce da sola: la toglie il tocco
    await rileggi(actions);
    expect(box.state.salvataggiIncerti).toHaveLength(1);
    actions.hoLettoSalvataggio('scheda-1');
    expect(box.state.salvataggiIncerti).toEqual([]);
    expect(JSON.parse(localStorage.getItem(INCERTI_LS_KEY))).toEqual([]);
  });

  it('finche la richiesta e aperta non dice che va aggiunto di nuovo; alla sua fine rilegge da se', async () => {
    let chiudi;
    const seguito = new Promise((r) => { chiudi = r; });
    const { box, repo, actions } = crea({ repo: { salvaFarmaco: vi.fn().mockRejectedValue(errore({ esito: 'non_si_sa', seguito })) } });
    await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    vi.setSystemTime(Date.now() + 10 * (ATTESA_REGISTRAZIONE_MS + MARGINE_NON_REGISTRATA_MS));
    repo.leggiElenco.mockResolvedValue({ farmaci: [], orari: [] });
    await rileggi(actions);
    expect(box.state.salvataggiIncerti).toMatchObject([{ stato: 'attesa' }]);

    const mini = sulMini(77, FARMACO_NEW, ORARI_NEW);
    repo.leggiElenco.mockResolvedValue({ farmaci: [mini.farmaco], orari: mini.orari });
    chiudi({ esito: 'salvato' });
    await respiro();
    expect(box.state.salvataggiIncerti).toMatchObject([{ stato: 'salvato' }]);
  });

  it('un altro Salva della stessa scheda che riesce toglie la riga', async () => {
    const { box, repo, actions } = crea({ repo: { salvaFarmaco: nonSiSa() } });
    await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    repo.salvaFarmaco.mockImplementation(async ({ farmaco, orari }) => ({ ...sulMini(77, farmaco, orari), copia: true }));
    await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, { ...INVIO, n: 2 });
    expect(box.state.salvataggiIncerti).toEqual([]);
  });

  it('un altro Salva che non e partito non toglie il dubbio sul primo', async () => {
    const { box, repo, actions } = crea({ repo: { salvaFarmaco: nonSiSa() } });
    await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    repo.salvaFarmaco.mockRejectedValue(errore({ esito: 'non_salvato', causa: 'offline' }));
    await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, { ...INVIO, n: 2 });
    expect(box.state.salvataggiIncerti).toMatchObject([{ stato: 'attesa' }]);
  });

  it('un altro Salva che non parte non dice non salvato: il primo puo essere stato scritto', async () => {
    const { repo, actions } = crea({ repo: { salvaFarmaco: nonSiSa() } });
    await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    repo.salvaFarmaco.mockRejectedValue(errore({ esito: 'non_salvato', causa: 'offline' }));
    const r = await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, { ...INVIO, n: 2 });
    expect(r).toMatchObject({ ok: false, esito: 'non_si_sa', causa: 'offline' });
    expect(r.testo).toBe('Non so se è stato salvato: il Mini non ha risposto, e adesso il telefono non è in rete. Controlla la connessione, poi tocca Salva: non nasce un secondo farmaco.');
    // Un'altra scheda non ha mandato niente: quella di certo non e salvata.
    const altra = await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, { id: 'scheda-2', n: 1 });
    expect(altra).toMatchObject({ esito: 'non_salvato', causa: 'offline' });
  });

  it('due Salva senza risposta dalla stessa scheda: il farmaco scritto dal primo, riletto in mezzo, non diventa uno da aggiungere', async () => {
    const { box, repo, actions } = crea({ repo: { salvaFarmaco: nonSiSa() } });
    await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    const mini = sulMini(77, FARMACO_NEW, ORARI_NEW);
    repo.leggiElenco.mockResolvedValue({ farmaci: [mini.farmaco], orari: mini.orari });
    await rileggi(actions);
    await actions.addFarmaco({ ...FARMACO_NEW, note: 'corretta' }, ORARI_NEW, { ...INVIO, n: 2 });
    vi.setSystemTime(Date.now() + ATTESA_REGISTRAZIONE_MS + MARGINE_NON_REGISTRATA_MS + 1);
    await rileggi(actions);
    expect(box.state.salvataggiIncerti).toMatchObject([{ stato: 'da_rifare', farmaco_id: 77 }]);
  });

  it('va aggiunto di nuovo, e la persona lo aggiunge da un altra scheda: la riga non lo chiede una seconda volta', async () => {
    const { box, repo, actions } = crea({ repo: { salvaFarmaco: nonSiSa() } });
    await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    vi.setSystemTime(Date.now() + ATTESA_REGISTRAZIONE_MS + MARGINE_NON_REGISTRATA_MS + 1);
    repo.leggiElenco.mockResolvedValue({ farmaci: [], orari: [] });
    await rileggi(actions);
    repo.leggiElenco.mockResolvedValue(null);
    repo.salvaFarmaco.mockImplementation(async ({ farmaco, orari }) => ({ ...sulMini(78, farmaco, orari), copia: true }));
    await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, { id: 'scheda-2', n: 1 });
    expect(box.state.salvataggiIncerti).toEqual([]);
  });

  it('il farmaco e sul Mini senza orari: l elenco si rilegge subito, e lo mostra', async () => {
    const { box, repo, actions } = crea({ repo: { salvaFarmaco: vi.fn().mockRejectedValue(errore({ esito: 'orari_non_confermati', farmacoId: 42 })) } });
    repo.leggiElenco.mockResolvedValue({ farmaci: [sulMini(42, FARMACO_NEW, []).farmaco], orari: [] });
    await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    await respiro();
    expect(box.state.farmaci.map((f) => f.id)).toEqual([42]);
    expect(box.state.salvataggiIncerti).toEqual([]);
  });
});

describe('un piano in ricostruzione mentre si salva', () => {
  it('il farmaco salvato mentre il registro si legge resta in Oggi', async () => {
    let rendi;
    const { box, actions } = crea({ repo: { getLogByRange: vi.fn(() => new Promise((r) => { rendi = r; })) } });
    const piano = actions.rebuildPlan();
    await respiro();
    await actions.addFarmaco(FARMACO_NEW, ORARI_NEW, INVIO);
    rendi([]);
    await piano;
    expect(dosi(box)).toEqual(['Medrol 16mg 08:00', 'Medrol 16mg 20:00']);
  });
});

describe('actions.deleteFarmaco', () => {
  const PRIMA = sulMini(5, { ...FARMACO_NEW, nome: 'Medrol' }, ORARI_NEW);
  const stato = { farmaci: [PRIMA.farmaco], orari: PRIMA.orari };

  it('(5) eliminato: via dall elenco e da Oggi subito, anche se l elenco non si rilegge', async () => {
    const { box, repo, actions } = crea({ stato, repo: { leggiElenco: vi.fn().mockRejectedValue(new Error('giu')) } });
    const r = await actions.deleteFarmaco(5);
    expect(r).toEqual({ ok: true });
    expect(repo.deleteFarmaco).toHaveBeenCalledWith(5);
    expect(box.state.farmaci).toEqual([]);
    expect(box.state.plan).toEqual([]);
    expect(box.state.error).toBeNull();
  });

  it('(6) non eliminato: resta nell elenco, e il testo dice perche', async () => {
    const { box, actions } = crea({ stato, repo: { deleteFarmaco: vi.fn().mockRejectedValue(errore({ esito: 'non_salvato', causa: 'offline' })) } });
    const r = await actions.deleteFarmaco(5);
    expect(r).toMatchObject({ ok: false, esito: 'non_salvato' });
    expect(r.testo).toBe('Il telefono non è in rete: controlla la connessione, poi tocca di nuovo Elimina.');
    expect(box.state.farmaci).toHaveLength(1);
    expect(box.state.error).toBeNull();
  });

  it('non si sa: lo dice, e l elenco si rilegge appena si puo', async () => {
    const { box, repo, actions } = crea({ stato, repo: { deleteFarmaco: vi.fn().mockRejectedValue(errore({ esito: 'non_si_sa' })) } });
    const r = await actions.deleteFarmaco(5);
    expect(r.testo).toMatch(/^Non so se è stato eliminato: il Mini non ha risposto\./);
    repo.leggiElenco.mockResolvedValue({ farmaci: [], orari: [] });
    await rileggi(actions);
    expect(box.state.farmaci).toEqual([]);
  });
});
