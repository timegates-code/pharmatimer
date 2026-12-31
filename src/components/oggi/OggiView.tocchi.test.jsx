// ============================================================
// OggiView -- taps on a dose taken, and repeated taps (cause 3 and 11 of the
// phase 1; decisions 2 and 8 of 2026-12-30, F1 3.4 with the changes g and h).
// SENTINEL_RA_OGGI_TOCCHI_SUITE
// ============================================================
// The real provider, the real thunks, a fake repo. The day and the hour are
// pinned: only Date is faked, the timers stay real. A tap carries its point,
// as a finger's does.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';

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
import { buildTestPlan, renderWithProvider } from '../../test/renderHelpers.jsx';
import OggiView from './OggiView.jsx';

const IERI = '2026-12-29';
const OGGI = '2026-12-30';

function farmaco(id, nome, extra = {}) {
  return {
    id, nome, funzione: 'Test', tipo_frequenza: 'fisso', intervallo_ore: null, intervallo_minimo_ore: null,
    dosi_giornaliere: 1, relazione_pasto: 'indifferente', data_inizio: '2026-12-29', data_fine: null, attivo: 1,
    ...extra,
  };
}
function orario(id, farmacoId, dose, hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return { id, farmaco_id: farmacoId, dose_numero: dose, offset_minuti: h * 60 + m, ancora_riferimento: 'assoluto' };
}
function presaNelLog(farmacoId, data, oraPrevista, oraEffettiva) {
  return {
    farmaco_id: farmacoId, data, dose_numero: 1, ora_prevista: oraPrevista, ora_effettiva: oraEffettiva,
    delta_minuti: 0, ora_ricalcolata: null, gap_minuti: 0, recupero_minuti: 0, stato: 'presa', note: null,
  };
}

const orologio = (hhmmss, giorno = OGGI) => vi.setSystemTime(new Date(`${giorno}T${hhmmss}`));
const avanti = (ms) => vi.setSystemTime(Date.now() + ms);

async function apri(seed) {
  hoist.repo = makeFakeRepo({ ...DEFAULT_SEED, ...seed });
  const upsert = vi.spyOn(hoist.repo, 'upsertLogsBatch');
  const utils = renderWithRealProvider(<OggiView />);
  await waitForReady(utils.ctxRef);
  return { ...utils, upsert };
}

const carta = (key) => document.querySelector(`[data-entry-key="${key}"]`);
const PUNTO = { clientX: 340, clientY: 400 };
const tocca = (el, punto = PUNTO) => runAction(() => {
  fireEvent.click(el, { ...punto, detail: 1 });
});
const presaDi = (key) => within(carta(key)).getByLabelText('Registra dose presa');
// The figure at the right of a dose taken: the last button of its card, before
// this session and after.
const spuntaDi = (key) => [...carta(key).querySelectorAll('button')].at(-1);
const statoDi = (ctxRef, key) => ctxRef.current.state.plan.find((e) => e.key === key).stato;

const A = `${OGGI}-1-1`;
const B = `${OGGI}-2-1`;
const DUE_FARMACI = {
  farmaci: [
    farmaco(1, 'Cardioaspirina', { data_inizio: OGGI }),
    farmaco(2, 'Bisoprololo', { data_inizio: OGGI }),
  ],
  orari: [orario(1, 1, 1, '08:00'), orario(2, 2, 1, '08:00')],
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  orologio('08:01:00');
});
afterEach(() => {
  vi.useRealTimers();
});

describe('OggiView -- tocchi ripetuti dopo PRESA', () => {
  it('un secondo tocco nello stesso punto non annulla la presa e non apre niente', async () => {
    // SENTINEL_RA_PIN_SECONDO_TOCCO -- the defect of cause 3, as it was: the
    // check that undoes the last presa under the finger that had tapped PRESA.
    const { ctxRef, upsert } = await apri(DUE_FARMACI);
    await tocca(presaDi(A));
    expect(statoDi(ctxRef, A)).toBe('presa');
    avanti(300);
    await tocca(spuntaDi(A));
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(statoDi(ctxRef, A)).toBe('presa');
    expect(screen.queryByTestId('undo-modal')).toBeNull();
  });

  it('una catena di tocchi non fa niente finche non passano 2 secondi senza; poi la spunta apre il foglio', async () => {
    const { ctxRef, upsert } = await apri(DUE_FARMACI);
    await tocca(presaDi(A));
    for (let i = 0; i < 6; i += 1) {
      avanti(1900);
      await tocca(spuntaDi(A));
    }
    expect(screen.queryByTestId('undo-modal')).toBeNull();
    avanti(2000);
    await tocca(spuntaDi(A));
    expect(screen.getByTestId('undo-modal')).toBeInTheDocument();
    // Whoever keeps tapping there closes the sheet or does nothing: the point
    // is the overlay, then "Confermo presa".
    for (const el of [screen.getByTestId('undo-modal'), screen.getByRole('button', { name: 'Confermo presa' })]) {
      avanti(500);
      await tocca(el);
      expect(screen.getByTestId('undo-modal')).toBeInTheDocument();
    }
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(statoDi(ctxRef, A)).toBe('presa');
  });

  it('chi tocca due PRESA diverse non aspetta: si registrano tutte e due', async () => {
    const { ctxRef, upsert } = await apri(DUE_FARMACI);
    await tocca(presaDi(A));
    avanti(200);
    await tocca(presaDi(B), { clientX: 340, clientY: 490 });
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(statoDi(ctxRef, B)).toBe('presa');
  });

  it('un tocco senza punto, da tastiera, non e mai un tocco ripetuto', async () => {
    const { ctxRef } = await apri(DUE_FARMACI);
    await runAction(() => {
      fireEvent.click(presaDi(A));
    });
    await runAction(() => {
      fireEvent.click(presaDi(B));
    });
    expect(statoDi(ctxRef, B)).toBe('presa');
  });
});

describe('OggiView -- la PRESA di un altra dose finita sotto il dito', () => {
  const AVVISO = "Tocco ripetuto: Bisoprololo non è stato registrato. Se l'hai preso, tocca di nuovo PRESA.";

  it('il primo tocco non la registra e lo dice sulla sua card; il secondo, dopo la pausa, si', async () => {
    // SENTINEL_RA_PIN_ALTRA_DOSE
    const { ctxRef, upsert } = await apri(DUE_FARMACI);
    await tocca(presaDi(A));
    avanti(5000);
    await tocca(presaDi(B));
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(statoDi(ctxRef, B)).toBe('prevista');
    expect(within(carta(B)).getByTestId('avviso-tocco')).toHaveTextContent(AVVISO);
    expect(screen.getAllByTestId('avviso-tocco')).toHaveLength(1);

    avanti(2000);
    await tocca(presaDi(B));
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(statoDi(ctxRef, B)).toBe('presa');
    expect(screen.queryByTestId('avviso-tocco')).toBeNull();
  });

  it('chi continua a toccare in fretta non la registra, e l avviso resta', async () => {
    const { ctxRef, upsert } = await apri(DUE_FARMACI);
    await tocca(presaDi(A));
    for (let i = 0; i < 6; i += 1) {
      avanti(300);
      await tocca(presaDi(B));
    }
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(statoDi(ctxRef, B)).toBe('prevista');
    expect(within(carta(B)).getByTestId('avviso-tocco')).toHaveTextContent(AVVISO);
  });

  it('con la registrazione ancora in viaggio, anche dopo la pausa, il primo tocco non la registra', async () => {
    // SENTINEL_RA_PIN_IN_VIAGGIO -- the ten seconds start at the END of the
    // registration, however long it took.
    const { ctxRef, upsert } = await apri(DUE_FARMACI);
    let arriva;
    upsert.mockImplementationOnce(() => new Promise((r) => {
      arriva = r;
    }));
    await tocca(presaDi(A));
    avanti(9000);
    await runAction(() => arriva([]));
    avanti(9000);
    await tocca(presaDi(B));
    expect(statoDi(ctxRef, B)).toBe('prevista');
    expect(within(carta(B)).getByTestId('avviso-tocco')).toBeInTheDocument();
  });

  it('oltre 10 secondi dalla fine della registrazione si registra (modifica g)', async () => {
    const { ctxRef } = await apri(DUE_FARMACI);
    await tocca(presaDi(A));
    avanti(10_001);
    await tocca(presaDi(B));
    expect(statoDi(ctxRef, B)).toBe('presa');
    expect(screen.queryByTestId('avviso-tocco')).toBeNull();
  });

  it.each([
    ['ha scorso la lista', () => {
      fireEvent.touchStart(carta(B), { touches: [{ clientX: 200, clientY: 500 }] });
      fireEvent.touchMove(carta(B), { touches: [{ clientX: 200, clientY: 420 }] });
    }],
    ['ha scorso con la rotella', () => {
      fireEvent.wheel(carta(B), { deltaY: 90 });
    }],
    ['ha toccato altrove', () => {
      fireEvent.click(carta(B), { clientX: 40, clientY: 100, detail: 1 });
    }],
  ])('la regola cade se la persona %s', async (_nome, gesto) => {
    // SENTINEL_RA_PIN_LA_REGOLA_CADE
    const { ctxRef } = await apri(DUE_FARMACI);
    await tocca(presaDi(A));
    avanti(500);
    await runAction(gesto);
    avanti(500);
    await tocca(presaDi(B));
    expect(statoDi(ctxRef, B)).toBe('presa');
  });

  it('scorrere la lista non toglie l avviso (modifica h)', async () => {
    await apri(DUE_FARMACI);
    await tocca(presaDi(A));
    avanti(3000);
    await tocca(presaDi(B));
    await runAction(() => {
      fireEvent.touchStart(carta(B), { touches: [{ clientX: 200, clientY: 500 }] });
      fireEvent.touchMove(carta(B), { touches: [{ clientX: 200, clientY: 300 }] });
      fireEvent.wheel(carta(B), { deltaY: 90 });
    });
    expect(within(carta(B)).getByTestId('avviso-tocco')).toBeInTheDocument();
  });

  it('chiudendo il foglio con Confermo presa, il tocco che segue non registra la dose che c era sotto', async () => {
    const { ctxRef, upsert } = await apri(DUE_FARMACI);
    await tocca(presaDi(A));
    avanti(3000);
    await tocca(spuntaDi(A));
    avanti(3000);
    const sopra = { clientX: 340, clientY: 700 };
    await tocca(screen.getByRole('button', { name: 'Confermo presa' }), sopra);
    expect(screen.queryByTestId('undo-modal')).toBeNull();
    avanti(300);
    await tocca(presaDi(B), sopra);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(statoDi(ctxRef, B)).toBe('prevista');
    expect(within(carta(B)).getByTestId('avviso-tocco')).toBeInTheDocument();
  });
});

describe('OggiView -- annullare una presa', () => {
  // Yesterday's 23:30, taken today at 00:10; the 22:00 of another farmaco,
  // taken yesterday at 22:05. The older code took the second for the last.
  const NOTTE = {
    farmaci: [farmaco(1, 'Cardioaspirina'), farmaco(2, 'Bisoprololo')],
    orari: [orario(1, 1, 1, '23:30'), orario(2, 2, 1, '22:00')],
    logs: [
      presaNelLog(1, IERI, '23:30', `${OGGI}T00:10:00`),
      presaNelLog(2, IERI, '22:00', `${IERI}T22:05:00`),
    ],
  };
  const IERI_23_30 = `${IERI}-1-1`;

  it('si annulla la dose della card toccata, anche se e di ieri ed e stata presa oggi dopo mezzanotte', async () => {
    // SENTINEL_RA_PIN_ANNULLA_QUELLA -- the defect of cause 11.
    orologio('00:20:00');
    const { ctxRef, upsert } = await apri(NOTTE);
    await tocca(spuntaDi(IERI_23_30));
    const foglio = screen.getByTestId('undo-modal');
    expect(within(foglio).getByRole('heading')).toHaveTextContent('Cardioaspirina');
    expect(foglio).toHaveTextContent('Dose delle 23:30 di ieri 29/12');
    expect(foglio).toHaveTextContent('Presa oggi 30/12 alle 00:10.');
    // 23:30 plus an hour is 00:30: at 00:20 it goes back "da prendere".
    expect(foglio).toHaveTextContent('La dose torna da prendere.');
    avanti(3000);
    await tocca(within(foglio).getByRole('button', { name: /^Togli la registrazione/ }), { clientX: 120, clientY: 700 });
    expect(upsert).toHaveBeenCalledTimes(1);
    const [righe, op] = upsert.mock.calls[0];
    expect(op).toBe('annullaAssunzione');
    expect(righe.map((l) => `${l.data}-${l.farmaco_id}-${l.dose_numero}:${l.stato}`)).toEqual([`${IERI_23_30}:prevista`]);
    expect(statoDi(ctxRef, IERI_23_30)).toBe('prevista');
    expect(statoDi(ctxRef, `${IERI}-2-1`)).toBe('presa');
    expect(screen.queryByTestId('undo-modal')).toBeNull();
  });

  it('il foglio dice che la dose torna in Da registrare quando il suo tempo e passato', async () => {
    orologio('00:40:00');
    await apri(NOTTE);
    await tocca(spuntaDi(IERI_23_30));
    expect(screen.getByTestId('undo-modal')).toHaveTextContent('La dose torna in «Da registrare», in cima a Oggi.');
  });

  it('risposta persa: il foglio si chiude, anche col piano che non si rilegge, e la card dice l esito', async () => {
    // SENTINEL_RA_PIN_RISPOSTA_PERSA
    orologio('00:20:00');
    const { upsert } = await apri(NOTTE);
    upsert.mockImplementationOnce(async () => {
      hoist.repo.getLogByRange = () => new Promise(() => {});
      throw Object.assign(new Error('Registrazione non riuscita'), {
        code: 'REGISTRAZIONE',
        registrate: [],
        esiti: [{
          chiave: IERI_23_30, farmaco_id: 1, data: IERI, dose_numero: 1, esito: 'da_verificare', causa: 'mini',
          op: 'annullaAssunzione', presa: false, ora_tocco: null, inviata_ms: Date.now(),
          bersaglio: { stato: 'aperta' }, ultima_risposta_ms: null, tailscale: false,
        }],
      });
    });
    await tocca(spuntaDi(IERI_23_30));
    avanti(3000);
    fireEvent.click(screen.getByRole('button', { name: /^Togli la registrazione/ }), {
      clientX: 120, clientY: 700, detail: 1,
    });
    await waitFor(() => {
      expect(screen.queryByTestId('undo-modal')).toBeNull();
    });
    const card = within(carta(IERI_23_30));
    expect(card.getByTestId('esito-etichetta')).toHaveTextContent('Da verificare');
    expect(card.getByTestId('esito-riga')).toHaveTextContent("Non so se l'annullamento è arrivato");
    expect(card.queryByLabelText('Registra dose presa')).toBeNull();
  });
});

// ============================================================
// The buttons that OPEN a sheet, a window or a choice (lacuna of the phase 1,
// tried by the consultancy on 2026-12-31): the second tap of a double one, on
// the same point, must not register what has come under the finger.
// SENTINEL_FO_DOPPIO_TOCCO
// ============================================================
describe('OggiView -- doppio tocco sui tasti che aprono', () => {
  const RICEVUTA = { ok: true };
  const nonRegistrata = (key, extra = {}) => ({
    chiave: key, farmaco_id: 1, data: key.slice(0, 10), dose_numero: Number(key.split('-').at(-1)), esito: 'non_registrata',
    causa: 'offline', op: 'presa', presa: true, ora_tocco: `${OGGI}T08:05:00`, inviata_ms: null,
    bersaglio: { stato: 'presa' }, ora_prevista: '08:00', ora_ricalcolata: null, gap_minuti: 0, recupero_minuti: 0, ...extra,
  });

  /** The view with one dose of 08:00 in the state asked, and every gesture spied. */
  function monta(ora, cambi = {}, stato = {}) {
    orologio(ora);
    const [dose] = buildTestPlan({ dateStr: OGGI });
    const azioni = {
      salta: vi.fn(async () => RICEVUTA),
      sospendi: vi.fn(async () => RICEVUTA),
      presa: vi.fn(async () => RICEVUTA),
      correggiAPresa: vi.fn(async () => RICEVUTA),
      registraFuoriPiano: vi.fn(async () => RICEVUTA),
      ripristina: vi.fn(async () => RICEVUTA),
      recupero: vi.fn(async () => RICEVUTA),
      eliminaRimasta: vi.fn(async () => RICEVUTA),
    };
    const plan = [{ ...dose, ...cambi }];
    renderWithProvider(<OggiView />, {
      stateOverrides: { plan, farmaci: [dose.farmaco], profiloAttivo: { id: 1, nome_profilo: 'Test' }, lastBuiltForDay: OGGI, ...stato },
      actions: azioni,
    });
    return azioni;
  }

  const DOSE = `${OGGI}-1-1`;
  const FUORI = '2026-12-27-1-1';
  const tasto = (nome) => screen.getByRole('button', { name: nome });
  const RIMASTA = {
    id: 9, op: 'presa', stato: 'pending', farmaco_id: 1, data: IERI, dose_numero: 1, created_at: '2026-12-29T07:02:00.000Z',
    logs: [{ farmaco_id: 1, data: IERI, dose_numero: 1, stato: 'presa', ora_effettiva: `${IERI}T08:02:00` }],
  };

  // name, what is mounted, the button that opens, the one under the finger, the
  // gesture that must not start by itself.
  const CASI = [
    ['ALTRO, poi Saltata', () => monta('08:20:00'), () => screen.getByLabelText('Altre opzioni'),
      () => tasto(/^Saltata/), 'salta'],
    ['ALTRO, poi Sospesa', () => monta('08:20:00'), () => screen.getByLabelText('Altre opzioni'),
      () => tasto(/^Sospesa/), 'sospendi'],
    ['Registra, poi Saltata', () => monta('09:30:00'), () => screen.getByTestId('registra-da-registrare'),
      () => tasto(/^Saltata/), 'salta'],
    ['Registra sotto un esito, poi Saltata',
      () => monta('09:30:00', {}, { esiti: { [DOSE]: nonRegistrata(DOSE) } }),
      () => screen.getByTestId('registra-da-registrare'), () => tasto(/^Saltata/), 'salta'],
    ['Registra fuori dal piano, poi Saltata',
      () => monta('08:20:00', {}, { esiti: { [FUORI]: nonRegistrata(FUORI) } }),
      () => screen.getByTestId('fuori-piano-registra'), () => tasto(/^Saltata/), 'registraFuoriPiano'],
    ['Registra con l ora, poi la conferma gia accesa',
      () => monta('08:20:00', {}, { esiti: { [DOSE]: nonRegistrata(DOSE) } }),
      () => screen.getByTestId('esito-registra-con-ora'), () => tasto('Registra assunzione'), 'correggiAPresa'],
    ['la scritta SALTATA, poi Cambia in sospesa', () => monta('08:20:00', { stato: 'saltata' }),
      () => screen.getAllByLabelText('Modifica dose saltata')[0], () => tasto('Cambia in sospesa'), 'ripristina'],
    ['il cerchio di SALTATA, poi Cambia in sospesa', () => monta('08:20:00', { stato: 'saltata' }),
      () => screen.getAllByLabelText('Modifica dose saltata')[1], () => tasto('Cambia in sospesa'), 'ripristina'],
    ['la scritta SOSPESA, poi Ripristina', () => monta('08:20:00', { stato: 'sospesa' }),
      () => screen.getAllByLabelText('Modifica dose sospesa')[0], () => tasto('Ripristina come da prendere'), 'ripristina'],
    ['il cerchio di SOSPESA, poi Ripristina', () => monta('08:20:00', { stato: 'sospesa' }),
      () => screen.getAllByLabelText('Modifica dose sospesa')[1], () => tasto('Ripristina come da prendere'), 'ripristina'],
    ['il ritardo da recuperare, poi Ripristina',
      () => monta('08:20:00', {
        stato: 'ricalcolata', ora_ricalcolata: `${OGGI}T08:40`, ora_ricalcolata_originale: `${OGGI}T09:00`,
        gap_minuti: 60, recupero_minuti: 20,
      }),
      () => screen.getByRole('button', { name: /^ritardo/ }), () => tasto('Ripristina'), 'recupero'],
    ['Elimina di una rimasta, poi la conferma', () => monta('08:20:00', {}, { rimaste: [RIMASTA] }),
      () => screen.getByTestId('rimasta-elimina'), () => screen.getAllByRole('button', { name: 'Elimina' }).at(-1), 'eliminaRimasta'],
  ];

  it.each(CASI)('%s: il secondo tocco non fa niente; dopo la pausa si', async (_nome, prepara, apre, sotto, gesto) => {
    // SENTINEL_FO_PIN_DOPPIO_TOCCO
    const azioni = prepara();
    await tocca(apre());
    avanti(300);
    await tocca(sotto());
    expect(azioni[gesto]).not.toHaveBeenCalled();
    avanti(2000);
    await tocca(sotto());
    expect(azioni[gesto]).toHaveBeenCalledTimes(1);
  });

  it.each(CASI)('%s: un tocco voluto, piu lontano, passa subito', async (_nome, prepara, apre, sotto, gesto) => {
    const azioni = prepara();
    await tocca(apre());
    avanti(300);
    await tocca(sotto(), { clientX: PUNTO.clientX, clientY: PUNTO.clientY + 60 });
    expect(azioni[gesto]).toHaveBeenCalledTimes(1);
  });

  it('L ho presa alle, quando l orologio si apre con l ora gia scritta: il secondo tocco non la conferma', async () => {
    // SENTINEL_FO_PIN_OROLOGIO_SCRITTO
    const azioni = monta('09:30:00', {}, { esiti: { [DOSE]: nonRegistrata(DOSE) } });
    await tocca(screen.getByTestId('registra-da-registrare'));
    avanti(3000);
    await tocca(tasto(/^L'ho presa alle/));
    avanti(300);
    await tocca(tasto('Registra assunzione'));
    expect(azioni.correggiAPresa).not.toHaveBeenCalled();
    avanti(2000);
    await tocca(tasto('Registra assunzione'));
    expect(azioni.correggiAPresa).toHaveBeenCalledTimes(1);
  });

  it('L ho presa alle, quando l orologio si apre vuoto: il tocco dopo serve, e passa', async () => {
    monta('08:20:00');
    await tocca(screen.getByLabelText('Altre opzioni'));
    avanti(3000);
    await tocca(tasto(/^L'ho presa alle/));
    avanti(300);
    await tocca(tasto(/^Oggi/));
    expect(tasto(/^Oggi/)).toHaveAttribute('aria-pressed', 'true');
  });
});
