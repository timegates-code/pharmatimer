import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createNotificationsService, rescheduleAllNotifications } from './notifications';

// 10 test su API singleton + 5 nuovi (CP4 §6.131) per rescheduleAllNotifications
// fix §6.127/§6.128. Pattern mock replicato da services/audio.js (Sessione 7b-1):
//  - globalThis.Notification mock class con permission='granted' + requestPermission vi.fn
//  - vi.useFakeTimers()
//  - cleanup afterEach (restore Notification + useRealTimers)
//
// Nota CP4: il blocco "rescheduleAllNotifications" testa la pure function
// con stato sintetico; il wiring React (8 trigger AMB-9.G') è testato in
// AppContext.test.jsx (integration).

let MockNotification;
let originalNotification;

beforeEach(() => {
  vi.useFakeTimers();
  // Mock constructor: spy on calls + capture instance for onclick assertion if needed.
  MockNotification = vi.fn(function (title, opts) {
    this.title = title;
    this.body = opts && opts.body;
    this.tag = opts && opts.tag;
    this.onclick = null;
  });
  MockNotification.permission = 'granted';
  MockNotification.requestPermission = vi.fn().mockResolvedValue('granted');
  originalNotification = globalThis.Notification;
  globalThis.Notification = MockNotification;
});

afterEach(() => {
  vi.useRealTimers();
  if (originalNotification === undefined) {
    delete globalThis.Notification;
  } else {
    globalThis.Notification = originalNotification;
  }
});

describe('notifications service', () => {
  // §6.156: fix race timezone — clock fissato in fascia diurna safe per
  // evitare drift cross-midnight tra dateStr UTC e hh:mm locali nei
  // test showDoseNotification (esposto in fascia notturna CEST).
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-04-27T12:00:00'));
  });

  it('schedule fires Notification constructor with title/body/tag after delay', () => {
    const svc = createNotificationsService();
    const fireAt = Date.now() + 5 * 60 * 1000;
    svc.scheduleNotification({ tag: 'k1', fireAt, title: 'Test', body: 'Body' });
    expect(svc.getPendingCount()).toBe(1);
    expect(MockNotification).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5 * 60 * 1000);
    expect(MockNotification).toHaveBeenCalledTimes(1);
    expect(MockNotification).toHaveBeenCalledWith('Test', {
      body: 'Body\nPharmaTimer h.12:05 - 27/04/2026',
      tag: 'k1',
    });
    expect(svc.getPendingCount()).toBe(0);
  });

  it('cancelNotification clears timer and removes from pending Map', () => {
    const svc = createNotificationsService();
    svc.scheduleNotification({ tag: 'k1', fireAt: Date.now() + 60_000, title: 't', body: 'b' });
    expect(svc.getPendingCount()).toBe(1);
    svc.cancelNotification('k1');
    expect(svc.getPendingCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(MockNotification).not.toHaveBeenCalled();
  });

  it('cancelAll clears all pending timers, no leak', () => {
    const svc = createNotificationsService();
    svc.scheduleNotification({ tag: 'k1', fireAt: Date.now() + 60_000, title: 't', body: 'b' });
    svc.scheduleNotification({ tag: 'k2', fireAt: Date.now() + 120_000, title: 't', body: 'b' });
    svc.scheduleNotification({ tag: 'k3', fireAt: Date.now() + 180_000, title: 't', body: 'b' });
    expect(svc.getPendingCount()).toBe(3);
    svc.cancelAll();
    expect(svc.getPendingCount()).toBe(0);
    vi.advanceTimersByTime(200_000);
    expect(MockNotification).not.toHaveBeenCalled();
  });

  it('isSupported reflects Notification global presence', () => {
    const svc = createNotificationsService();
    expect(svc.isSupported()).toBe(true);
    delete globalThis.Notification;
    expect(svc.isSupported()).toBe(false);
  });

  it('getPermission reflects Notification.permission', () => {
    const svc = createNotificationsService();
    MockNotification.permission = 'granted';
    expect(svc.getPermission()).toBe('granted');
    MockNotification.permission = 'denied';
    expect(svc.getPermission()).toBe('denied');
    MockNotification.permission = 'default';
    expect(svc.getPermission()).toBe('default');
  });

  it('requestPermission delegates to Notification.requestPermission', async () => {
    const svc = createNotificationsService();
    const result = await svc.requestPermission();
    expect(MockNotification.requestPermission).toHaveBeenCalledTimes(1);
    expect(result).toBe('granted');
  });

  it('scheduleNotification with fireAt in the past is silent no-op (Q-CP2.3=A)', () => {
    const svc = createNotificationsService();
    svc.scheduleNotification({ tag: 'k1', fireAt: Date.now() - 1000, title: 't', body: 'b' });
    expect(svc.getPendingCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(MockNotification).not.toHaveBeenCalled();
  });

  it('tag-based replacement: rescheduling same tag cancels previous timer', () => {
    const svc = createNotificationsService();
    const t0 = Date.now();
    svc.scheduleNotification({ tag: 'k1', fireAt: t0 + 5 * 60_000, title: 'first', body: 'b1' });
    svc.scheduleNotification({ tag: 'k1', fireAt: t0 + 10 * 60_000, title: 'second', body: 'b2' });
    expect(svc.getPendingCount()).toBe(1);
    vi.advanceTimersByTime(11 * 60_000);
    // Solo la 2° schedule deve aver fired (la 1° è stata cancellata).
    expect(MockNotification).toHaveBeenCalledTimes(1);
    expect(MockNotification).toHaveBeenCalledWith('second', {
      body: 'b2\nPharmaTimer h.12:10 - 27/04/2026',
      tag: 'k1',
    });
  });

  // Decisione 32 A (2026-10-01): il testo dei timer di pagina e quello del
  // push di dose (domain/promemoria.js). I ROSSI dei due attesi di prima,
  // "30 min prima colazione" e "Promemoria farmaco", sono stati VISTI e
  // NOMINATI prima di toccarli: ora il corpo porta l'ora dell'istante, la
  // relazione col pasto se c'e, e l'invito ad aprire l'app.
  it('showDoseNotification builds dose-tag and uses the text of the push, with the meal relation', () => {
    const svc = createNotificationsService();
    const t0 = Date.now();
    const fireAt = t0 + 30 * 60_000;
    const dateStr = new Date(fireAt).toISOString().slice(0, 10);
    const hh = String(new Date(fireAt).getHours()).padStart(2, '0');
    const mm = String(new Date(fireAt).getMinutes()).padStart(2, '0');
    const entry = {
      orario: { farmaco_id: 7, dose_numero: 2 },
      dateStr,
      ora_prevista: `${hh}:${mm}`,
      ora_ricalcolata: null,
      stato: 'prevista',
    };
    const farmaco = {
      id: 7,
      nome: 'Pantorc 40mg',
      relazione_pasto: 'prima',
      dettaglio_pasto: '30 min prima colazione',
    };
    svc.showDoseNotification(entry, farmaco);
    expect(svc.getPendingCount()).toBe(1);
    vi.advanceTimersByTime(30 * 60_000);
    expect(MockNotification).toHaveBeenCalledTimes(1);
    // Decision 8 of 2026-11-04: "per procedere", and the last line with the
    // hour the timer fired, 12:30 of the day the beforeEach fixes.
    expect(MockNotification).toHaveBeenCalledWith('Pantorc 40mg', {
      body: `Dose delle ${hh}:${mm}, 30 min prima colazione. Apri l'app per procedere.\n`
        + `PharmaTimer h.${hh}:${mm} - 27/04/2026`,
      tag: `dose-7-2-${dateStr}`,
    });
  });

  it('showDoseNotification with indifferente+null farmaco: the text of the push without meal relation', () => {
    const svc = createNotificationsService();
    const t0 = Date.now();
    const fireAt = t0 + 30 * 60_000;
    const dateStr = new Date(fireAt).toISOString().slice(0, 10);
    const hh = String(new Date(fireAt).getHours()).padStart(2, '0');
    const mm = String(new Date(fireAt).getMinutes()).padStart(2, '0');
    const entry = {
      orario: { farmaco_id: 11, dose_numero: 1 },
      dateStr,
      ora_prevista: `${hh}:${mm}`,
      ora_ricalcolata: null,
      stato: 'prevista',
    };
    const farmaco = {
      id: 11,
      nome: 'Levotuss 10ml',
      relazione_pasto: 'indifferente',
      dettaglio_pasto: null,
    };
    svc.showDoseNotification(entry, farmaco);
    vi.advanceTimersByTime(30 * 60_000);
    expect(MockNotification).toHaveBeenCalledWith('Levotuss 10ml', {
      body: `Dose delle ${hh}:${mm}. Apri l'app per procedere.\nPharmaTimer h.${hh}:${mm} - 27/04/2026`,
      tag: `dose-11-1-${dateStr}`,
    });
  });
});

// ============================================================
// CP4 §6.131 — rescheduleAllNotifications pure function tests.
// Validano i fix §6.127 (selectEntriesForDay vs state.pianoOggi) e
// §6.128 (selectFarmacoById vs state.farmaci[id] dict access).
// State sintetico minimale: solo i campi richiesti dai 3 selettori
// usati dalla funzione (selectToday, selectEntriesForDay,
// selectFarmacoById) + impostazioni placeholder.
// vi.setSystemTime fissa today='2026-04-27' per stabilità.
// ============================================================

function makeMockState({ today = '2026-04-27', plan = [], farmaci = [] } = {}) {
  return {
    status: 'ready',
    plan,
    farmaci,
    impostazioni: { notifiche_attive: 1 },
    simulatedNow: null,
    profiloAttivo: null,
    profili: [],
    orari: [],
    error: null,
    lastBuiltForDay: today,
    prompt: null,
  };
}

function makeServiceMock() {
  return {
    cancelAll: vi.fn(),
    showDoseNotification: vi.fn(),
    isSupported: () => true,
    getPermission: () => 'granted',
  };
}

describe('rescheduleAllNotifications — CP4 fix §6.127 + §6.128', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-04-27T08:00:00'));
  });

  it('§6.127: legge da state.plan via selectEntriesForDay (today filter)', () => {
    const state = makeMockState({
      today: '2026-04-27',
      plan: [
        { dateStr: '2026-04-27', stato: 'prevista', orario: { farmaco_id: 1, dose_numero: 1 }, ora_prevista: '12:00' },
        { dateStr: '2026-04-26', stato: 'prevista', orario: { farmaco_id: 1, dose_numero: 1 }, ora_prevista: '12:00' }, // ieri, skip
        { dateStr: '2026-04-28', stato: 'prevista', orario: { farmaco_id: 1, dose_numero: 1 }, ora_prevista: '12:00' }, // domani, skip
      ],
      farmaci: [{ id: 1, nome: 'Test1', relazione_pasto: 'durante' }],
    });
    const service = makeServiceMock();
    rescheduleAllNotifications(state, service);
    expect(service.cancelAll).toHaveBeenCalledTimes(1);
    expect(service.showDoseNotification).toHaveBeenCalledTimes(1);
    const callArgs = service.showDoseNotification.mock.calls[0];
    expect(callArgs[0].dateStr).toBe('2026-04-27');
  });

  it('S2a scelta 7 A: una dose con un esito aperto di una presa non arma il timer; le altre si', () => {
    // SENTINEL_S2A_PIN_NIENTE_TIMER
    const state = {
      ...makeMockState({
        today: '2026-04-27',
        plan: [
          { key: '2026-04-27-1-1', dateStr: '2026-04-27', stato: 'prevista', orario: { farmaco_id: 1, dose_numero: 1 }, ora_prevista: '12:00' },
          { key: '2026-04-27-1-2', dateStr: '2026-04-27', stato: 'prevista', orario: { farmaco_id: 1, dose_numero: 2 }, ora_prevista: '18:00' },
        ],
        farmaci: [{ id: 1, nome: 'Test1', relazione_pasto: 'durante' }],
      }),
      esiti: {
        '2026-04-27-1-1': { chiave: '2026-04-27-1-1', esito: 'da_verificare', presa: true },
        '2026-04-27-1-2': { chiave: '2026-04-27-1-2', esito: 'non_registrata', presa: false },
      },
    };
    const service = makeServiceMock();
    rescheduleAllNotifications(state, service);
    expect(service.showDoseNotification).toHaveBeenCalledTimes(1);
    expect(service.showDoseNotification.mock.calls[0][0].key).toBe('2026-04-27-1-2');
  });

  it('una dose tolta dagli orari non arma il timer; le altre si', () => {
    // SENTINEL_FO_PIN_TOLTA_SENZA_TIMER -- 1f del 31/12/2026.
    const dose = (n, ora, extra = {}) => ({
      key: `2026-04-27-1-${n}`, dateStr: '2026-04-27', stato: 'prevista', orario: { farmaco_id: 1, dose_numero: n }, ora_prevista: ora, ...extra,
    });
    const service = makeServiceMock();
    rescheduleAllNotifications(makeMockState({
      today: '2026-04-27', plan: [dose(1, '12:00', { tolta: true }), dose(2, '18:00')], farmaci: [{ id: 1, nome: 'Test1' }],
    }), service);
    expect(service.showDoseNotification.mock.calls.map(([e]) => e.key)).toEqual(['2026-04-27-1-2']);
  });

  it('§6.128: legge state.farmaci come array (non come dict)', () => {
    const state = makeMockState({
      today: '2026-04-27',
      plan: [
        { dateStr: '2026-04-27', stato: 'prevista', orario: { farmaco_id: 42, dose_numero: 1 }, ora_prevista: '12:00' },
      ],
      // Array, NON dict. Pre-fix `farmaci[42]` avrebbe restituito undefined.
      farmaci: [
        { id: 1, nome: 'Wrong' },
        { id: 42, nome: 'Correct' },
        { id: 99, nome: 'Wrong2' },
      ],
    });
    const service = makeServiceMock();
    rescheduleAllNotifications(state, service);
    expect(service.showDoseNotification).toHaveBeenCalledTimes(1);
    const farmacoArg = service.showDoseNotification.mock.calls[0][1];
    expect(farmacoArg.id).toBe(42);
    expect(farmacoArg.nome).toBe('Correct');
  });

  it('skippa entries con stato non in {prevista,ricalcolata}', () => {
    const state = makeMockState({
      today: '2026-04-27',
      plan: [
        { dateStr: '2026-04-27', stato: 'presa', orario: { farmaco_id: 1, dose_numero: 1 }, ora_prevista: '08:00' },
        { dateStr: '2026-04-27', stato: 'saltata', orario: { farmaco_id: 1, dose_numero: 2 }, ora_prevista: '14:00' },
        { dateStr: '2026-04-27', stato: 'sospesa', orario: { farmaco_id: 1, dose_numero: 3 }, ora_prevista: '20:00' },
        { dateStr: '2026-04-27', stato: 'prevista', orario: { farmaco_id: 1, dose_numero: 4 }, ora_prevista: '22:00' },
        { dateStr: '2026-04-27', stato: 'ricalcolata', orario: { farmaco_id: 1, dose_numero: 5 }, ora_prevista: '23:00', ora_ricalcolata: '2026-04-27T23:30' },
      ],
      farmaci: [{ id: 1, nome: 'Test', relazione_pasto: 'indifferente' }],
    });
    const service = makeServiceMock();
    rescheduleAllNotifications(state, service);
    // Solo 'prevista' (dose 4) e 'ricalcolata' (dose 5) → 2 chiamate
    expect(service.showDoseNotification).toHaveBeenCalledTimes(2);
  });

  it('skippa entries il cui farmaco_id non risolve in state.farmaci', () => {
    const state = makeMockState({
      today: '2026-04-27',
      plan: [
        { dateStr: '2026-04-27', stato: 'prevista', orario: { farmaco_id: 999, dose_numero: 1 }, ora_prevista: '12:00' },
      ],
      farmaci: [{ id: 1, nome: 'Other' }],
    });
    const service = makeServiceMock();
    rescheduleAllNotifications(state, service);
    expect(service.cancelAll).toHaveBeenCalledTimes(1);
    expect(service.showDoseNotification).toHaveBeenCalledTimes(0);
  });

  it('integration: createNotificationsService + reschedule produce un timer pendente', () => {
    const state = makeMockState({
      today: '2026-04-27',
      plan: [
        { dateStr: '2026-04-27', stato: 'prevista', orario: { farmaco_id: 1, dose_numero: 1 }, ora_prevista: '23:30' },
      ],
      farmaci: [{ id: 1, nome: 'Test', relazione_pasto: 'durante' }],
    });
    const service = createNotificationsService();
    rescheduleAllNotifications(state, service);
    expect(service.getPendingCount()).toBe(1);
  });
});

// ============================================================
// Chrome Android: `new Notification()` lancia sempre TypeError.
//
// Il costruttore in contesto di pagina non e implementato su Chrome per
// Android (MDN browser-compat-data, chrome_android "partial"): l'oggetto
// Notification esiste, `permission` risponde, ma la costruzione lancia
// "Illegal constructor. Use ServiceWorkerRegistration.showNotification()".
// Il fire-callback lo chiamava senza guardia, quindi sul moto g06 lo scatto
// del timer moriva sull'eccezione e portava con se tutto cio che viene dopo.
//
// Pinnato nei due versi:
//   - costruttore che lancia -> lo scatto non propaga, il resto della catena
//     (onclick a parte, che non esiste) gira lo stesso, gli altri timer
//     scattano, la contabilita dei pendenti resta consistente;
//   - costruttore funzionante (iOS in PWA installata) -> nulla cambia: la
//     notifica si costruisce, onclick e assegnato, onFire e chiamato. La
//     guardia non deve inghiottire il percorso buono.
// ============================================================
describe('scheduleNotification -- costruttore che lancia (Chrome Android)', () => {
  let ThrowingNotification;

  beforeEach(() => {
    vi.setSystemTime(new Date('2026-04-27T12:00:00'));
    ThrowingNotification = vi.fn(function () {
      throw new TypeError(
        "Failed to construct 'Notification': Illegal constructor. Use " +
          'ServiceWorkerRegistration.showNotification() instead.',
      );
    });
    ThrowingNotification.permission = 'granted';
    ThrowingNotification.requestPermission = vi.fn().mockResolvedValue('granted');
    globalThis.Notification = ThrowingNotification;
  });

  it('lo scatto del timer non propaga il TypeError', () => {
    const svc = createNotificationsService();
    svc.scheduleNotification({ tag: 'k1', fireAt: Date.now() + 60_000, title: 't', body: 'b' });
    expect(() => vi.advanceTimersByTime(60_000)).not.toThrow();
    expect(ThrowingNotification).toHaveBeenCalledTimes(1);
    expect(svc.getPendingCount()).toBe(0);
  });

  it('onFire viene chiamato lo stesso: la catena non cade sul costruttore', () => {
    const svc = createNotificationsService();
    const onFire = vi.fn();
    svc.scheduleNotification({ tag: 'k1', fireAt: Date.now() + 60_000, title: 't', body: 'b', onFire });
    vi.advanceTimersByTime(60_000);
    expect(onFire).toHaveBeenCalledTimes(1);
  });

  it('un timer che fallisce non impedisce agli altri di scattare', () => {
    const svc = createNotificationsService();
    const primo = vi.fn();
    const secondo = vi.fn();
    svc.scheduleNotification({ tag: 'k1', fireAt: Date.now() + 60_000, title: 't1', body: 'b', onFire: primo });
    svc.scheduleNotification({ tag: 'k2', fireAt: Date.now() + 120_000, title: 't2', body: 'b', onFire: secondo });
    expect(() => vi.advanceTimersByTime(200_000)).not.toThrow();
    expect(primo).toHaveBeenCalledTimes(1);
    expect(secondo).toHaveBeenCalledTimes(1);
    expect(svc.getPendingCount()).toBe(0);
  });

  it('verso opposto: con costruttore funzionante nulla cambia (iOS)', () => {
    const svc = createNotificationsService();
    const onFire = vi.fn();
    globalThis.Notification = MockNotification;
    svc.scheduleNotification({ tag: 'k1', fireAt: Date.now() + 60_000, title: 't', body: 'b', onFire });
    vi.advanceTimersByTime(60_000);
    expect(MockNotification).toHaveBeenCalledTimes(1);
    expect(MockNotification).toHaveBeenCalledWith('t', {
      body: 'b\nPharmaTimer h.12:01 - 27/04/2026',
      tag: 'k1',
    });
    const istanza = MockNotification.mock.instances[0];
    expect(typeof istanza.onclick).toBe('function');
    expect(onFire).toHaveBeenCalledTimes(1);
  });
});

// ============================================================
// L'ultima riga dei timer di pagina -- decisione 8 del 2026-11-04, D3.
//
// Ogni notifica dei timer di pagina chiude con "PharmaTimer h.HH:MM -
// GG/MM/AAAA", uno spazio solo prima del trattino dalla decisione 3 del
// 2026-11-13, l'ora e la data in cui il timer scatta: non l'istante per cui
// era armato, che su iOS una pagina sospesa supera. Regola 1 della sessione:
// un'ultima riga che non si compone non costa la notifica, che parte senza.
// Le righe nel banco: timer-ultima-riga-dall-istante-armato,
// timer-ultima-riga-senza-guardia.
// ============================================================
describe('l ultima riga dei timer di pagina (decisione 8, D3)', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-04-27T12:00:00'));
  });

  it('un timer di pagina chiude con l ultima riga, con l ora in cui scatta e non quella per cui era armato', () => {
    const svc = createNotificationsService();
    svc.scheduleNotification({ tag: 'k1', fireAt: Date.now() + 5 * 60_000, title: 't', body: 'b' });
    // The page was suspended: the wall clock went on, the timer did not fire.
    vi.setSystemTime(new Date('2026-04-27T12:20:00'));
    vi.advanceTimersByTime(5 * 60_000);
    expect(MockNotification).toHaveBeenCalledTimes(1);
    expect(MockNotification).toHaveBeenCalledWith('t', {
      body: 'b\nPharmaTimer h.12:25 - 27/04/2026',
      tag: 'k1',
    });
  });

  it('regola 1: un ultima riga che non si compone non costa la notifica, che parte senza', () => {
    const svc = createNotificationsService();
    const onFire = vi.fn();
    svc.scheduleNotification({ tag: 'k1', fireAt: Date.now() + 60_000, title: 't', body: 'b', onFire });
    const orologio = vi.spyOn(Date, 'now').mockImplementation(() => {
      throw new Error('orologio guasto allo scatto');
    });
    try {
      expect(() => vi.advanceTimersByTime(60_000)).not.toThrow();
    } finally {
      orologio.mockRestore();
    }
    expect(MockNotification).toHaveBeenCalledTimes(1);
    expect(MockNotification).toHaveBeenCalledWith('t', { body: 'b', tag: 'k1' });
    expect(onFire).toHaveBeenCalledTimes(1);
    expect(svc.getPendingCount()).toBe(0);
  });
});

// ============================================================
// Dose oltre la mezzanotte -- M2 sul promemoria.
//
// The reschedule window is the EFFECTIVE day, not `entry.dateStr`: a dose
// planned yesterday and recalculated into today still has yesterday's
// dateStr, so a dateStr-only window drops it and the first rollover (or
// visibilitychange) after midnight cancels the timer armed the evening
// before -- the delivery is lost without a tap. Fail-safe: the window only
// ever ADDS entries, it never suppresses one that used to be armed.
//
// Pinned in both directions, one variable at a time:
//   (a) ieri -> oggi   : must be scheduled  (the defect, seen red)
//   (b) ieri -> ieri   : must NOT be scheduled (a window that swallows all
//                        of yesterday would satisfy (a) too -- restrictive
//                        verse, also covered by the §6.127 test above)
//   (c) oggi -> domani : must STAY scheduled (an effective-day-only window
//                        would suppress it: that is M2 the other way round)
// ============================================================
describe('rescheduleAllNotifications -- finestra sulla data EFFETTIVA', () => {
  beforeEach(() => {
    // Subito dopo il rollover: e l'istante in cui il difetto morde.
    vi.setSystemTime(new Date('2026-04-27T00:10:00'));
  });

  it('(a) riprogramma la dose di IERI ricalcolata a OGGI', () => {
    const state = makeMockState({
      plan: [
        {
          dateStr: '2026-04-26',
          stato: 'ricalcolata',
          orario: { farmaco_id: 1, dose_numero: 3 },
          ora_prevista: '22:00',
          ora_ricalcolata: '2026-04-27T07:00',
        },
      ],
      farmaci: [{ id: 1, nome: 'Test', relazione_pasto: 'durante' }],
    });
    const service = makeServiceMock();
    rescheduleAllNotifications(state, service);
    expect(service.showDoseNotification).toHaveBeenCalledTimes(1);
    const entryArg = service.showDoseNotification.mock.calls[0][0];
    expect(entryArg.dateStr).toBe('2026-04-26');
    expect(entryArg.ora_ricalcolata).toBe('2026-04-27T07:00');
  });

  it('(b) NON riprogramma la dose di ieri rimasta a ieri', () => {
    const state = makeMockState({
      plan: [
        {
          dateStr: '2026-04-26',
          stato: 'prevista',
          orario: { farmaco_id: 1, dose_numero: 3 },
          ora_prevista: '22:00',
          ora_ricalcolata: null,
        },
      ],
      farmaci: [{ id: 1, nome: 'Test', relazione_pasto: 'durante' }],
    });
    const service = makeServiceMock();
    rescheduleAllNotifications(state, service);
    expect(service.showDoseNotification).toHaveBeenCalledTimes(0);
  });

  it('(c) continua a riprogrammare la dose di OGGI ricalcolata a DOMANI', () => {
    const state = makeMockState({
      plan: [
        {
          dateStr: '2026-04-27',
          stato: 'ricalcolata',
          orario: { farmaco_id: 1, dose_numero: 1 },
          ora_prevista: '23:30',
          ora_ricalcolata: '2026-04-28T00:30',
        },
      ],
      farmaci: [{ id: 1, nome: 'Test', relazione_pasto: 'durante' }],
    });
    const service = makeServiceMock();
    rescheduleAllNotifications(state, service);
    expect(service.showDoseNotification).toHaveBeenCalledTimes(1);
    const entryArg = service.showDoseNotification.mock.calls[0][0];
    expect(entryArg.dateStr).toBe('2026-04-27');
  });

  it('(d) niente doppioni: una entry entra una volta sola nella finestra', () => {
    const state = makeMockState({
      plan: [
        {
          dateStr: '2026-04-27',
          stato: 'ricalcolata',
          orario: { farmaco_id: 1, dose_numero: 1 },
          ora_prevista: '07:00',
          ora_ricalcolata: '2026-04-27T09:00',
        },
      ],
      farmaci: [{ id: 1, nome: 'Test', relazione_pasto: 'durante' }],
    });
    const service = makeServiceMock();
    rescheduleAllNotifications(state, service);
    expect(service.showDoseNotification).toHaveBeenCalledTimes(1);
  });
});

// ============================================================
// Il riarmo non fa ripartire un avviso gia mostrato.
//
// Decisione 10 A e condizione di Roberto del 2026-10-01: AppContext riarma
// i timer di pagina a ogni cambio applicato del piano, quindi molto piu
// spesso di prima. Un avviso gia mostrato non riparte per lo stesso istante,
// nemmeno quando l orologio di parete legge qualche ms prima dell istante,
// cioe il caso che `delay <= 0` da solo non copre. Nei due versi: i riarmi
// prima dello scatto non lo impediscono, e una dose spostata a un istante
// nuovo si arma per il nuovo. Le righe nel banco: timer-riarmo-riparte,
// timer-riarmo-bloccato, timer-riarmo-per-dose.
// ============================================================
describe('il riarmo non fa ripartire un avviso gia mostrato', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-04-27T08:00:00'));
  });

  const farmaci = [{ id: 7, nome: 'Eutirox 50', relazione_pasto: 'prima' }];
  const dose = (oraPrevista) => ({
    dateStr: '2026-04-27',
    stato: 'prevista',
    orario: { farmaco_id: 7, dose_numero: 1 },
    ora_prevista: oraPrevista,
    ora_ricalcolata: null,
  });

  it('dopo lo scatto un riarmo non lo fa ripartire, nemmeno con l orologio un poco indietro', () => {
    const svc = createNotificationsService();
    const stato = makeMockState({ plan: [dose('08:01')], farmaci });
    rescheduleAllNotifications(stato, svc);
    vi.advanceTimersByTime(60_000);
    expect(MockNotification).toHaveBeenCalledTimes(1);
    // L orologio legge mezzo secondo prima dell istante dello scatto.
    vi.setSystemTime(new Date('2026-04-27T08:00:59.500'));
    rescheduleAllNotifications(stato, svc);
    rescheduleAllNotifications(stato, svc);
    vi.advanceTimersByTime(120_000);
    expect(MockNotification).toHaveBeenCalledTimes(1);
  });

  it('i riarmi prima dello scatto non lo impediscono: un solo avviso, all istante', () => {
    const svc = createNotificationsService();
    const stato = makeMockState({ plan: [dose('08:01')], farmaci });
    for (let i = 0; i < 3; i += 1) {
      rescheduleAllNotifications(stato, svc);
      vi.advanceTimersByTime(10_000);
    }
    expect(MockNotification).not.toHaveBeenCalled();
    vi.advanceTimersByTime(30_000);
    expect(MockNotification).toHaveBeenCalledTimes(1);
  });

  it('una dose spostata a un istante nuovo si arma per il nuovo', () => {
    const svc = createNotificationsService();
    rescheduleAllNotifications(makeMockState({ plan: [dose('08:01')], farmaci }), svc);
    vi.advanceTimersByTime(60_000);
    expect(MockNotification).toHaveBeenCalledTimes(1);
    rescheduleAllNotifications(makeMockState({ plan: [dose('08:03')], farmaci }), svc);
    vi.advanceTimersByTime(120_000);
    expect(MockNotification).toHaveBeenCalledTimes(2);
  });
});
