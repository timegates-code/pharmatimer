// ============================================================
// La copia del telefono non torna indietro: avviso 15 della fase 1, 1/1/2027.
// ============================================================
// Una risposta del Mini puo arrivare dopo un'altra piu nuova di lei. Scritta cosi com'era,
// toglieva dalla copia una presa gia confermata: a schermo c'era ancora, ma riaprendo
// l'app senza rete la dose tornava col tasto PRESA. La copia e quella vera (Dexie); di
// finto c'e solo il Mini, che risponde quando lo dice la prova.
//
// L'ordine conta: `fake-indexeddb/auto` per primo, cosi db.js trova indexedDB.
// SENTINEL_QV_PIN_COPIA

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { db } from '../db.js';
import { LocalRepository } from './LocalRepository.js';
import { SyncRepository } from './SyncRepository.js';
import { RepositoryError } from './RepositoryError.js';
import { ATTESA_REGISTRAZIONE_MS } from '../../domain/constants.js';
import { chiaveEsito } from '../../domain/esitoRegistrazione.js';
import { adesso } from '../../domain/registro.js';

const IERI = '2027-01-14';
const OGGI = '2027-01-15';
const DOMANI = '2027-01-16';

const riga = (data, dose_numero, stato, extra = {}) => ({
  farmaco_id: 1, data, dose_numero, stato, ora_prevista: '08:00', ora_effettiva: stato === 'presa' ? `${data}T08:05:00` : null,
  delta_minuti: null, ora_ricalcolata: null, gap_minuti: 0, recupero_minuti: 0, note: null, ...extra,
});
const PRESA = riga(OGGI, 1, 'presa');
const SPOSTATA = riga(OGGI, 2, 'ricalcolata', { ora_ricalcolata: `${OGGI}T18:00` });

let mini;
let sync;
let eventi;

/** Il Mini: le sue righe, e le risposte che la prova trattiene. */
function creaMini() {
  const righe = new Map();
  const m = {
    righe,
    scrive: (...nuove) => nuove.forEach((l) => righe.set(chiaveEsito(l), { id: righe.size + 1, ...righe.get(chiaveEsito(l)), ...l })),
    /** Le risposte ferme, una per richiesta, nell'ordine: {parte, cade}. */
    ferme: [],
    trattiene: null,
    ricalcolo: 'applicato',
    /** Da adesso a queste letture non risponde piu: cosi cio che resta nella copia non
     *  viene da una rilettura fatta dopo, come quella che la registrazione fa da se. */
    spente: false,
    /** Le registrazioni si scrivono, e la risposta si perde. */
    cade: false,
  };
  /** La risposta si prepara adesso, e parte quando lo dice la prova. */
  const risponde = (che, valore) => {
    if (che === 'presa' ? m.cade : m.spente) return Promise.reject(new RepositoryError({ code: 'DB_UNAVAILABLE', message: 'spento' }));
    if (m.trattiene !== che) return Promise.resolve(valore);
    return new Promise((risolvi, rifiuta) => {
      m.ferme.push({
        parte: () => risolvi(valore),
        cade: () => rifiuta(new RepositoryError({ code: 'DB_UNAVAILABLE', message: 'caduta' })),
      });
    });
  };
  m.api = {
    getLogByRange: (da, a) => risponde('registro', [...righe.values()].filter((l) => l.data >= da && l.data <= a)),
    getLogByFarmacoData: (id, data) => risponde('dose', [...righe.values()].filter((l) => l.farmaco_id === id && l.data === data)),
    upsertLog: (farmaco_id, data, dose_numero, patch) => {
      const { client_op_id: _targa, ...resto } = patch;
      m.scrive({ ...resto, farmaco_id, data, dose_numero });
      return risponde('presa', { ...righe.get(chiaveEsito({ farmaco_id, data, dose_numero })) });
    },
    upsertLogsBatch: ([presa, dopo]) => {
      const { client_op_id: _targa, ...sua } = presa;
      const { client_op_id: _altra, ...spostata } = dopo;
      m.scrive(sua);
      if (m.ricalcolo === 'applicato') m.scrive(spostata);
      return risponde('presa', [{ ...sua, ricalcolo: m.ricalcolo }, spostata]);
    },
  };
  return m;
}

const nellaCopia = async () => Object.fromEntries(
  (await db.log_assunzioni.toArray()).map((l) => [`${l.data} ${l.dose_numero}`, l.stato])
);
/** La presa della prima dose, rimasta dalla coda vecchia, con la sua riga nella copia. */
async function rimasta() {
  await db.log_assunzioni.add(PRESA);
  return db.outbox.add({
    stato: 'pending', op: 'presa', client_op_id: 'targa', logs: [PRESA], farmaco_id: 1, data: OGGI, dose_numero: 1,
    created_at: `${OGGI}T07:05:00.000Z`, attempts: 0, parked_reason: null, parked_at: null,
  });
}
/** La fine tardiva si dice dopo che la copia e scritta: allora si puo guardare. */
const fineDetta = () => vi.waitFor(() => expect(eventi).toMatchObject([{ tipo: 'registrata' }]));

beforeEach(async () => {
  localStorage.clear();
  if (!db.isOpen()) await db.open();
  await Promise.all([db.log_assunzioni, db.outbox].map((t) => t.clear()));
  mini = creaMini();
  // Un'altra riga dello stesso farmaco in ogni lettura: senza, la copia non toglie niente
  // (mirrorLogWindow) e la presa resterebbe per caso.
  mini.scrive(riga(IERI, 1, 'presa'), riga(OGGI, 2, 'prevista'));
  sync = new SyncRepository(mini.api, new LocalRepository(), { sonda: async () => true });
  eventi = [];
  sync.ascoltaEsiti((e) => eventi.push(e));
  await sync.getLogByRange(IERI, DOMANI);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('una lettura del registro che arriva tardi', () => {
  it('chiesta prima di una presa e arrivata dopo la conferma: la presa resta nella copia', async () => {
    mini.trattiene = 'registro';
    const vecchia = sync.getLogByRange(IERI, DOMANI);
    mini.trattiene = null;
    mini.spente = true;
    await sync.upsertLogsBatch([PRESA], 'presa');
    mini.ferme[0].parte();
    const letta = await vecchia;
    expect(letta.find((l) => l.data === OGGI && l.dose_numero === 1)?.stato).toBe('presa');
    expect(await nellaCopia()).toMatchObject({ [`${OGGI} 1`]: 'presa' });
  });

  it('due letture, e la piu vecchia per ultima: di ogni giorno resta la piu nuova che lo ha letto', async () => {
    mini.trattiene = 'registro';
    const larga = sync.getLogByRange(IERI, DOMANI);
    mini.trattiene = null;
    mini.scrive(PRESA);
    await sync.getLogByRange(OGGI, OGGI);
    mini.ferme[0].parte();
    await larga;
    expect(await nellaCopia()).toEqual({ [`${IERI} 1`]: 'presa', [`${OGGI} 1`]: 'presa', [`${OGGI} 2`]: 'prevista' });
  });

  it('il verso opposto: chiesta dopo la conferma vince, e l annullo di un altro telefono arriva nella copia', async () => {
    await sync.upsertLogsBatch([PRESA], 'presa');
    mini.scrive(riga(OGGI, 1, 'prevista'));
    await sync.getLogByRange(IERI, DOMANI);
    expect(await nellaCopia()).toMatchObject({ [`${OGGI} 1`]: 'prevista' });
  });

  it('cade sulla copia, e lo dice: lei, e non la risposta del Mini', async () => {
    // SENTINEL_QV_PIN_DALLA_COPIA
    const delMini = await sync.getLogByRange(IERI, DOMANI);
    mini.trattiene = 'registro';
    const caduta = sync.getLogByRange(IERI, DOMANI);
    mini.trattiene = null;
    // Un'altra richiesta raggiunge il Mini: il segno di irraggiungibile non basta a dirlo.
    mini.ferme[0].cade();
    const righe = await caduta;
    await sync.getLogByRange(OGGI, OGGI);
    expect(sync.isUnreachable()).toBe(false);
    expect([sync.dallaCopia(righe), sync.dallaCopia(delMini)]).toEqual([true, false]);
  });

  it('una rimasta consegnata mentre una lettura viaggia resta nella copia', async () => {
    // SENTINEL_QV_PIN_RIMASTA_CONSEGNATA
    const id = await rimasta();
    mini.trattiene = 'registro';
    const vecchia = sync.getLogByRange(IERI, DOMANI);
    mini.trattiene = 'dose';
    const invio = sync.inviaRimasta(id);
    await vi.waitFor(() => expect(mini.ferme).toHaveLength(2));
    mini.trattiene = null;
    mini.spente = true;
    mini.ferme[1].parte();
    await expect(invio).resolves.toEqual({ esito: 'inviata' });
    mini.ferme[0].parte();
    await vecchia;
    expect(await nellaCopia()).toMatchObject({ [`${OGGI} 1`]: 'presa' });
  });

  it('cio che sa dal Mini lo dice, per le card: i giorni chiesti, e per ultima la cosa piu nuova', async () => {
    // SENTINEL_QV_PIN_NOTO
    const sapeva = (giorno) => sync.noto(giorno, giorno).map(({ riga: l, numero }) => [l.dose_numero, l.stato, numero]);
    const [[dose, stato, allora]] = sapeva(OGGI);
    expect([dose, stato]).toEqual([2, 'prevista']);
    // Another phone: the guardian hears of it when it reads again the day it has just written.
    mini.scrive(riga(OGGI, 2, 'presa'));
    await sync.upsertLogsBatch([PRESA], 'presa');
    const adessoSa = new Map(sapeva(OGGI).map(([n, ...resto]) => [n, resto]));
    expect([adessoSa.get(1)[0], adessoSa.get(2)[0]]).toEqual(['presa', 'presa']);
    expect(adessoSa.get(2)[1]).toBeGreaterThan(allora);
    expect(sapeva(IERI).map(([n, s]) => [n, s])).toEqual([[1, 'presa']]);
  });
});

describe('le righe che il Mini ha accettato', () => {
  it.each([
    ['la dose dopo spostata', 'applicato', [PRESA, SPOSTATA], 'ricalcolata'],
    ['la dose dopo troppo vicina', 'rifiutato_intervallo_minimo', [PRESA], 'prevista'],
    ['la dose dopo gia chiusa', 'omesso_stato_destinazione', [PRESA], 'prevista'],
  ])('sono quelle che rende, e quelle che scrive nella copia: %s', async (_che, ricalcolo, attese, dopo) => {
    // SENTINEL_QV_PIN_RENDE_LE_ACCETTATE
    mini.ricalcolo = ricalcolo;
    await expect(sync.upsertLogsBatch([PRESA, SPOSTATA], 'presa')).resolves.toEqual(attese);
    expect(await nellaCopia()).toMatchObject({ [`${OGGI} 1`]: 'presa', [`${OGGI} 2`]: dopo });
  });
});

describe('la risposta di una registrazione che arriva dopo i 10 secondi', () => {
  /** La presa della prima dose, che resta aperta oltre l'attesa; e la dose non si rilegge. */
  async function senzaRisposta(righe) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    mini.trattiene = 'presa';
    mini.spente = true;
    const p = sync.upsertLogsBatch(righe, 'presa').catch((e) => e);
    await vi.advanceTimersByTimeAsync(ATTESA_REGISTRAZIONE_MS);
    vi.useRealTimers();
    mini.trattiene = null;
    await p;
    mini.spente = false;
    return mini.ferme[0];
  }

  it('non riapre la dose dopo, presa intanto', async () => {
    // SENTINEL_QV_PIN_TARDI_DOSE_DOPO
    const tardi = await senzaRisposta([PRESA, SPOSTATA]);
    await sync.upsertLogsBatch([riga(OGGI, 2, 'presa')], 'presa');
    mini.spente = true;
    tardi.parte();
    await fineDetta();
    expect(await nellaCopia()).toMatchObject({ [`${OGGI} 1`]: 'presa', [`${OGGI} 2`]: 'presa' });
  });

  it('non rimette la presa che intanto la persona ha annullato', async () => {
    // SENTINEL_QV_PIN_FINE_SUPERATA
    const tardi = await senzaRisposta([PRESA]);
    await sync.upsertLogsBatch([riga(OGGI, 1, 'prevista')], 'annullaAssunzione');
    mini.spente = true;
    tardi.parte();
    await fineDetta();
    expect(await nellaCopia()).toMatchObject({ [`${OGGI} 1`]: 'prevista' });
  });

  it('il verso che lascia fare: se nessuno ha toccato niente, la scrive', async () => {
    const tardi = await senzaRisposta([PRESA]);
    expect(await nellaCopia()).not.toMatchObject({ [`${OGGI} 1`]: 'presa' });
    mini.spente = true;
    tardi.parte();
    await fineDetta();
    expect(eventi[0].righe).toEqual([PRESA]);
    expect(await nellaCopia()).toMatchObject({ [`${OGGI} 1`]: 'presa' });
  });
});

// ============================================================
// Avviso 6: cio che si rilegge per sapere com'e finito un gesto va nella copia prima che
// altri lo sappiano, e risale con l'esito, per il piano.
// ============================================================
describe('la rilettura di una dose', () => {
  const CHIAVE = `${OGGI}-1-1`;
  const DA_VERIFICARE = {
    chiave: CHIAVE, farmaco_id: 1, data: OGGI, dose_numero: 1, esito: 'da_verificare', causa: 'mini', op: 'presa', presa: true,
    ora_tocco: `${OGGI}T08:05:00`, inviata_ms: 0, bersaglio: { stato: 'presa' },
  };
  const conLaPresa = () => mini.scrive(PRESA);

  it('trova la presa: la rende con le altre righe del giorno, ed e gia nella copia', async () => {
    // SENTINEL_QV_PIN_RILETTA_NELLA_COPIA
    conLaPresa();
    const r = await sync.rileggiEsiti([DA_VERIFICARE]);
    expect(r).toMatchObject({ registrate: [CHIAVE], esiti: [], risposto: true });
    expect(r.righe.map((l) => [l.dose_numero, l.stato])).toEqual([[2, 'prevista'], [1, 'presa']]);
    // Ieri, che non ha letto, resta com'era.
    expect(await nellaCopia()).toEqual({ [`${IERI} 1`]: 'presa', [`${OGGI} 1`]: 'presa', [`${OGGI} 2`]: 'prevista' });
  });

  it('arriva dopo un annullo confermato intanto: nella copia la dose resta aperta', async () => {
    // SENTINEL_QV_PIN_RILETTA_TARDI
    conLaPresa();
    mini.trattiene = 'dose';
    const riletta = sync.rileggiEsiti([DA_VERIFICARE]);
    await vi.waitFor(() => expect(mini.ferme).toHaveLength(1));
    mini.trattiene = null;
    await sync.upsertLogsBatch([riga(OGGI, 1, 'prevista')], 'annullaAssunzione');
    mini.spente = true;
    mini.ferme[0].parte();
    await riletta;
    expect(await nellaCopia()).toMatchObject({ [`${OGGI} 1`]: 'prevista' });
  });

  it('dopo un fallimento risale con l errore, e col momento in cui e stata chiesta', async () => {
    // SENTINEL_QV_PIN_ERRORE_CON_LE_RIGHE
    const prima = adesso();
    mini.cade = true;
    const err = await sync.upsertLogsBatch([PRESA], 'presa').catch((e) => e);
    expect(err).toMatchObject({ code: 'REGISTRAZIONE', registrate: [CHIAVE], esiti: [] });
    expect(err.righe.map((l) => [l.dose_numero, l.stato])).toEqual([[2, 'prevista'], [1, 'presa']]);
    expect(err.chiesta).toBeGreaterThan(prima);
    expect(await nellaCopia()).toMatchObject({ [`${OGGI} 1`]: 'presa' });
  });

  it('una registrazione rimasta sulla stessa dose: la copia non si tocca', async () => {
    // SENTINEL_QV_PIN_RILETTA_COL_LUCCHETTO
    await db.log_assunzioni.add(riga(OGGI, 1, 'saltata'));
    await db.outbox.add({
      stato: 'pending', op: 'salta', client_op_id: 'targa', logs: [riga(OGGI, 1, 'saltata')], farmaco_id: 1, data: OGGI,
      dose_numero: 1, created_at: `${OGGI}T07:05:00.000Z`, attempts: 0, parked_reason: null, parked_at: null,
    });
    conLaPresa();
    await expect(sync.rileggiEsiti([DA_VERIFICARE])).resolves.toMatchObject({ registrate: [CHIAVE] });
    expect(await nellaCopia()).toMatchObject({ [`${OGGI} 1`]: 'saltata', [`${OGGI} 2`]: 'prevista' });
  });
});
