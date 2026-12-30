// @vitest-environment node
// ============================================================
// A declared presa stays (causa 2 of the phase 1, regola 5 of F1, 2026-12-30).
// SENTINEL_RA_PRESA_DICHIARATA_SUITE
// ============================================================
// The person tapped PRESA, or chose an hour, and the registration is in corso,
// da verificare, non registrata or rifiutata. Pinned here:
//   - a gesture on ANOTHER dose neither marks it, nor removes its outcome, nor
//     puts another in its place: the four gestures, the four outcomes, with
//     the network and without; an undo may bring its hour back, as the Mini
//     does by itself, and the card stays blocked;
//   - another gesture on the SAME dose that does not go through leaves the
//     declared presa, with the new reason: in the plan and out of it.

import { describe, it, expect, vi } from 'vitest';
import { createActions } from './actions.js';
import { reducer, initialState } from './reducer.js';
import { splitIntoElements } from '../domain/outboxSplitter.js';
import {
  bloccaCard,
  bersaglioDi,
  chiaveEsito,
  offreRegistraConOra,
  valoriDellaDose,
} from '../domain/esitoRegistrazione.js';

function oggiStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const OGGI = oggiStr();
const PROFILO = {
  id: 1, nome_profilo: 'Test', ora_sveglia: '07:00', ora_colazione: '08:00', ora_pranzo: '12:30',
  ora_cena: '19:30', ora_sonno: '23:00', attivo: 1,
};
const FARMACO = {
  id: 2, nome: 'Intervallo', tipo_frequenza: 'intervallo', intervallo_ore: 8, intervallo_minimo_ore: null,
  dosi_giornaliere: 3, relazione_pasto: 'indifferente', data_inizio: '2020-01-01', data_fine: null, attivo: 1,
};

function voce(doseNumero, oraPrevista, extra = {}) {
  return {
    key: `${OGGI}-2-${doseNumero}`,
    dateStr: OGGI,
    farmaco: FARMACO,
    orario: { id: 20 + doseNumero, farmaco_id: 2, dose_numero: doseNumero },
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

/** The outcome of a presa declared on `entry`, five minutes after its hour. */
function dichiarata(entry, esito, extra = {}) {
  const [h, m] = (entry.ora_ricalcolata ? entry.ora_ricalcolata.slice(11, 16) : entry.ora_prevista).split(':');
  return {
    chiave: entry.key, farmaco_id: 2, data: entry.dateStr, dose_numero: entry.orario.dose_numero,
    esito, causa: esito === 'in_corso' ? null : 'altro', op: 'presa', presa: true,
    ora_tocco: `${entry.dateStr}T${h}:${String(Number(m) + 5).padStart(2, '0')}:00`,
    inviata_ms: esito === 'non_registrata' ? null : Date.now(), bersaglio: { stato: 'presa' },
    ultima_risposta_ms: null, tailscale: false, stato_mini: null, ora_mini: null, quando_ms: 1,
    ...valoriDellaDose(entry), client_op_id: 'targa-della-presa',
    ...extra,
  };
}

/** The records SyncRepository gives for a gesture that does not go through. */
function esitiDi(righe, op, esito, causa, extra = {}) {
  return splitIntoElements({ op, logs: righe }).map((el) => {
    const riga = el.logs[0];
    return {
      chiave: chiaveEsito(riga), farmaco_id: riga.farmaco_id, data: riga.data, dose_numero: riga.dose_numero,
      esito, causa, op, presa: op === 'presa' && riga.stato === 'presa',
      ora_tocco: riga.ora_effettiva ?? null, inviata_ms: esito === 'non_registrata' ? null : Date.now(),
      bersaglio: bersaglioDi(op, riga), ultima_risposta_ms: null, tailscale: false, stato_mini: null,
      ora_mini: null, quando_ms: 2, ...valoriDellaDose(riga), client_op_id: el.client_op_id, ...extra,
    };
  });
}

function nonRiesce(esito, causa, extra) {
  return vi.fn().mockImplementation(async (righe, op) => {
    throw Object.assign(new Error('Registrazione non riuscita'), {
      code: 'REGISTRAZIONE', esiti: esitiDi(righe, op, esito, causa, extra), registrate: [],
    });
  });
}

const SENZA_RETE = () => nonRiesce('non_registrata', 'offline');

/** The app opened with these outcomes stored, then this plan at this hour. */
async function apri(plan, esiti, simulatedNow, repoExtra = {}) {
  let state = { ...initialState, simulatedNow };
  const dispatch = (a) => {
    state = reducer(state, a);
  };
  let ascolta = null;
  const repo = {
    getProfili: vi.fn().mockResolvedValue([PROFILO]),
    getFarmaci: vi.fn().mockResolvedValue([FARMACO]),
    getAllOrari: vi.fn().mockResolvedValue([]),
    getAllSettings: vi.fn().mockResolvedValue([]),
    getLogByRange: vi.fn().mockResolvedValue([]),
    outboxCounts: vi.fn().mockResolvedValue({ pending: 0, parked: 0 }),
    elencaRimaste: vi.fn().mockResolvedValue([]),
    leggiEsiti: () => esiti,
    salvaEsiti: vi.fn().mockResolvedValue(undefined),
    rileggiEsiti: vi.fn().mockResolvedValue({ esiti: [], registrate: [], risposto: false }),
    upsertLogsBatch: vi.fn().mockResolvedValue([]),
    ascoltaEsiti: (fn) => {
      ascolta = fn;
      return () => {};
    },
    ...repoExtra,
  };
  const actions = createActions({ dispatch, getState: () => state, repo });
  await actions.init();
  dispatch({ type: 'SET_PLAN', payload: plan });
  return { actions, repo, stato: () => state, ascolta: (e) => ascolta(e) };
}

const ESITI = ['in_corso', 'da_verificare', 'non_registrata', 'rifiutata'];
const RETE = [['con la rete', undefined], ['senza rete', SENZA_RETE]];

describe('un gesto su un altra dose lascia la presa dichiarata', () => {
  // At 15:30 the 15:00 is declared. The gesture is on the dose before, whose
  // next dose by number is the declared one, or on the dose after.
  const DICHIARATA = voce(2, '15:00', {
    stato: 'ricalcolata', ora_ricalcolata: `${OGGI}T15:10`, ora_ricalcolata_originale: `${OGGI}T15:10`,
  });
  const DOPO = voce(3, '15:20');
  const prima = (extra) => voce(1, '07:00', extra);
  const presaAlle = { stato: 'presa', ora_effettiva: `${OGGI}T07:10:00`, delta_minuti: 10 };
  const PRIMA = `${OGGI}-2-1`;
  const GESTI = [
    ['presa della dose prima', [prima(), DICHIARATA], (a) => a.presa(PRIMA)],
    ['presa della dose dopo', [prima({ stato: 'saltata' }), DICHIARATA, DOPO], (a) => a.presa(DOPO.key)],
    ['saltata della dose prima', [prima(), DICHIARATA], (a) => a.salta(PRIMA)],
    ['ripristino della dose prima', [prima({ stato: 'saltata' }), DICHIARATA], (a) => a.ripristina(PRIMA, 'attiva')],
    ['annullamento della dose prima', [prima(presaAlle), DICHIARATA], (a) => a.annullaAssunzione(PRIMA)],
  ];

  for (const [gesto, piano, fai] of GESTI) {
    for (const esito of ESITI) {
      for (const [rete, upsert] of RETE) {
        it(`${gesto}, ${esito}, ${rete}`, async () => {
          const record = dichiarata(DICHIARATA, esito);
          const { actions, repo, stato } = await apri(
            piano, { [DICHIARATA.key]: record }, '15:30', upsert ? { upsertLogsBatch: upsert() } : {},
          );
          // Without the network the plan is rebuilt from the Mini: here from an
          // empty log, so only the outcome is looked at.
          await fai(actions);
          expect(repo.upsertLogsBatch).toHaveBeenCalledTimes(1);
          expect(stato().esiti[DICHIARATA.key]).toEqual(record);
          expect(bloccaCard(stato().esiti[DICHIARATA.key])).toBe(true);
          const [righe] = repo.upsertLogsBatch.mock.calls[0];
          const sullaDichiarata = righe.filter((l) => l.dose_numero === 2);
          // Only the undo carries its row, and only to say the hour the Mini
          // gives back by itself: never a state that closes it.
          expect(sullaDichiarata.map((l) => l.stato)).toEqual(
            gesto === 'annullamento della dose prima' ? ['prevista'] : [],
          );
        });
      }
    }
  }

  it('l annullamento della dose prima riporta l ora della dichiarata a quella prevista, come il Mini', async () => {
    const record = dichiarata(DICHIARATA, 'non_registrata');
    const { actions, stato } = await apri([prima(presaAlle), DICHIARATA, DOPO], { [DICHIARATA.key]: record }, '15:30');
    expect(await actions.annullaAssunzione(PRIMA)).toEqual({ ok: true });
    const dopo = stato().plan.find((e) => e.key === DICHIARATA.key);
    expect(dopo).toMatchObject({ stato: 'prevista', ora_ricalcolata: null, ora_prevista: '15:00' });
    expect(stato().esiti[DICHIARATA.key]).toEqual(record);
  });

  it('un errore che porta anche l esito o la chiave di un altra dose tocca solo la dose del gesto', async () => {
    // Belt and braces: the split of the logWrites gives one element per
    // gesture, and the rule holds even if one day it gave more.
    const record = dichiarata(DICHIARATA, 'non_registrata');
    const intruso = { ...record, op: 'salta', presa: false, ora_tocco: null };
    for (const extra of [{ esiti: [intruso], registrate: [] }, { esiti: [], registrate: [DICHIARATA.key] }]) {
      const { actions, stato } = await apri([prima(), DICHIARATA, DOPO], { [DICHIARATA.key]: record }, '15:30', {
        upsertLogsBatch: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { code: 'REGISTRAZIONE', ...extra })),
      });
      await actions.salta(PRIMA);
      expect(stato().esiti[DICHIARATA.key]).toEqual(record);
    }
  });

  it('un gesto riuscito toglie solo l esito della dose toccata, non quello della dose che ricalcola', async () => {
    // The 15:00 carries the outcome of a failed "Saltata", which does not block
    // its card: only "Ho letto", or a gesture on it, takes it away.
    const libera = voce(2, '15:00');
    const nonRiuscita = {
      ...dichiarata(libera, 'non_registrata'), op: 'salta', presa: false, bersaglio: { stato: 'saltata' },
    };
    const { actions, repo, stato } = await apri([prima(), libera], { [libera.key]: nonRiuscita }, '07:30');
    await actions.presa(PRIMA);
    expect(repo.upsertLogsBatch.mock.calls[0][0].map((l) => `${l.dose_numero}:${l.stato}`)).toEqual([
      '1:presa', '2:ricalcolata',
    ]);
    expect(stato().esiti[libera.key]).toEqual(nonRiuscita);
  });
});

describe('un altro gesto sulla stessa dose che non riesce lascia la presa dichiarata', () => {
  const DOSE = voce(1, '08:00');
  const PRESA = dichiarata(DOSE, 'non_registrata', { causa: 'mini' });
  const GESTI = [
    ['Saltata', (a) => a.salta(DOSE.key), 'salta'],
    ['Sospesa', (a) => a.sospendi(DOSE.key), 'sospendi'],
  ];

  it.each(GESTI)('%s senza rete: torna la presa, con l ora del suo tocco e il motivo nuovo', async (_n, fai) => {
    const { actions, stato } = await apri([DOSE], { [DOSE.key]: PRESA }, '10:00', { upsertLogsBatch: SENZA_RETE() });
    await fai(actions);
    const esito = stato().esiti[DOSE.key];
    expect(esito).toMatchObject({
      esito: 'non_registrata', causa: 'offline', op: 'presa', presa: true, ora_tocco: PRESA.ora_tocco,
    });
    expect(esito.precedente).toBeUndefined();
    expect(offreRegistraConOra(esito)).toBe(true);
  });

  it.each(GESTI)('%s in corso porta con se la presa, e la salva sul telefono', async (_n, fai, op) => {
    // Stored, not only in memory: an app closed halfway finds it (M2).
    let salvatiAllInvio = null;
    const { actions, repo } = await apri([DOSE], { [DOSE.key]: PRESA }, '10:00', {
      upsertLogsBatch: vi.fn().mockImplementation(async () => {
        salvatiAllInvio = repo.salvaEsiti.mock.calls.at(-1)[0][DOSE.key];
        return [];
      }),
    });
    await fai(actions);
    expect(salvatiAllInvio).toMatchObject({ esito: 'in_corso', op, presa: false });
    expect(salvatiAllInvio.precedente).toEqual(PRESA);
  });

  it.each(GESTI)('%s riuscita chiude la dose: nessun esito resta', async (_n, fai) => {
    const { actions, stato } = await apri([DOSE], { [DOSE.key]: PRESA }, '10:00');
    expect((await fai(actions)).ok).toBe(true);
    expect(stato().esiti[DOSE.key]).toBeUndefined();
  });

  it('da verificare la porta con se, e la rilettura che dice non registrata la rimette', async () => {
    const { actions, repo, stato } = await apri([DOSE], { [DOSE.key]: PRESA }, '10:00', {
      upsertLogsBatch: nonRiesce('da_verificare', 'aperta'),
    });
    await actions.salta(DOSE.key);
    const incerta = stato().esiti[DOSE.key];
    expect(incerta).toMatchObject({ esito: 'da_verificare', op: 'salta', precedente: { ora_tocco: PRESA.ora_tocco } });
    expect(bloccaCard(incerta)).toBe(true);
    // The Mini, past the margin: the "Saltata" never arrived.
    repo.rileggiEsiti.mockResolvedValue({
      esiti: [{ ...incerta, esito: 'non_registrata', causa: 'mini' }], registrate: [], risposto: true,
    });
    await actions.rileggiEsiti({ forza: true });
    expect(stato().esiti[DOSE.key]).toMatchObject({ esito: 'non_registrata', op: 'presa', presa: true, ora_tocco: PRESA.ora_tocco });
  });

  it('da verificare e poi rifiutata in ritardo: la presa torna', async () => {
    const { actions, stato, ascolta } = await apri([DOSE], { [DOSE.key]: PRESA }, '10:00', {
      upsertLogsBatch: nonRiesce('da_verificare', 'aperta'),
    });
    await actions.salta(DOSE.key);
    const { client_op_id } = stato().esiti[DOSE.key];
    ascolta({ chiave: DOSE.key, tipo: 'rifiutata', causa: 'altro', client_op_id });
    expect(stato().esiti[DOSE.key]).toMatchObject({ esito: 'rifiutata', causa: 'altro', presa: true, ora_tocco: PRESA.ora_tocco });
  });

  it('il Mini la da gia chiusa: la presa torna col suo stato, e la card mostra il Mini (20/12)', async () => {
    const { actions, stato } = await apri([DOSE], { [DOSE.key]: PRESA }, '10:00', {
      upsertLogsBatch: nonRiesce('rifiutata', 'chiusa', { stato_mini: 'presa', ora_mini: `${OGGI}T08:04:00` }),
    });
    await actions.salta(DOSE.key);
    const esito = stato().esiti[DOSE.key];
    expect(esito).toMatchObject({ esito: 'rifiutata', causa: 'chiusa', stato_mini: 'presa', presa: true });
    expect(bloccaCard(esito)).toBe(false);
  });

  it('un altro errore del telefono, dopo il quale non e partito niente: la presa resta com era', async () => {
    const { actions, stato } = await apri([DOSE], { [DOSE.key]: PRESA }, '10:00', {
      upsertLogsBatch: vi.fn().mockRejectedValue({ code: 'GENERIC', message: 'boom' }),
    });
    await actions.salta(DOSE.key);
    expect(stato().esiti[DOSE.key]).toEqual(PRESA);
    expect(stato().error).toMatchObject({ kind: 'repo', message: 'boom' });
  });

  it('una presa rifatta che cade per un altro errore lascia la presa di prima; se non si registra, resta la nuova', async () => {
    const cade = await apri([DOSE], { [DOSE.key]: PRESA }, '10:00', {
      upsertLogsBatch: vi.fn().mockRejectedValue({ code: 'GENERIC', message: 'boom' }),
    });
    await cade.actions.presa(DOSE.key, { dataEffettiva: OGGI, oraEffettiva: '08:20' });
    expect(cade.stato().esiti[DOSE.key]).toEqual(PRESA);

    const offline = await apri([DOSE], { [DOSE.key]: PRESA }, '10:00', { upsertLogsBatch: SENZA_RETE() });
    await offline.actions.presa(DOSE.key, { dataEffettiva: OGGI, oraEffettiva: '08:20' });
    const esito = offline.stato().esiti[DOSE.key];
    expect(esito).toMatchObject({ esito: 'non_registrata', presa: true, ora_tocco: `${OGGI}T08:20:00` });
    expect(esito.precedente).toBeUndefined();
  });

  it('fuori dal piano: una Saltata che non riesce rimette la presa, con Registra', async () => {
    const vecchia = {
      ...PRESA, chiave: '2026-01-02-2-1', data: '2026-01-02', ora_tocco: '2026-01-02T08:02:00',
    };
    for (const upsertLogsBatch of [SENZA_RETE(), nonRiesce('rifiutata', 'altro')]) {
      const { actions, stato } = await apri([], { [vecchia.chiave]: vecchia }, '10:00', { upsertLogsBatch });
      await actions.registraFuoriPiano(vecchia.chiave, 'salta');
      const esito = stato().esiti[vecchia.chiave];
      expect(esito).toMatchObject({ op: 'presa', presa: true, ora_tocco: '2026-01-02T08:02:00' });
      expect(offreRegistraConOra(esito)).toBe(true);
    }
  });

  it('il verso che lascia fare: senza una presa dichiarata una Saltata non riuscita resta la sua', async () => {
    const { actions, stato } = await apri([DOSE], {}, '08:10', { upsertLogsBatch: SENZA_RETE() });
    await actions.salta(DOSE.key);
    expect(stato().esiti[DOSE.key]).toMatchObject({ esito: 'non_registrata', op: 'salta', presa: false });
    expect(bloccaCard(stato().esiti[DOSE.key])).toBe(false);
  });
});
