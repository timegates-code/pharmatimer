// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { reducer, initialState } from './reducer.js';

// ============================================================
// Helpers
// ============================================================

function makeProfilo(overrides = {}) {
  return {
    id: 1, nome_profilo: 'Standard',
    ora_sveglia: '07:00', ora_colazione: '07:30',
    ora_pranzo: '13:00', ora_cena: '20:00', ora_sonno: '23:00',
    attivo: 1, ...overrides,
  };
}

function makeFarmaco(overrides = {}) {
  return {
    id: 1, nome: 'Test',
    tipo_frequenza: 'fisso', intervallo_ore: null,
    intervallo_minimo_ore: null, dosi_giornaliere: 1,
    relazione_pasto: 'indifferente',
    data_inizio: '2026-01-01', data_fine: null, attivo: 1,
    ...overrides,
  };
}

function makeEntry(key = '2026-04-18-1-1', overrides = {}) {
  return {
    key, dateStr: '2026-04-18',
    farmaco: makeFarmaco(), orario: { id: 1, farmaco_id: 1, dose_numero: 1, offset_minuti: 0, ancora_riferimento: 'sveglia' },
    ora_prevista: '07:00', ora_ricalcolata: null, ora_ricalcolata_originale: null,
    ora_effettiva: null, delta_minuti: null,
    gap_minuti: 0, gap_originale: 0, recupero_minuti: 0,
    stato: 'prevista', dose_prec_saltata: false,
    ...overrides,
  };
}

// ============================================================
// Tests
// ============================================================

describe('reducer — stato iniziale', () => {
  it('ha tutti i campi attesi con i default corretti', () => {
    expect(initialState).toEqual({
      status: 'idle',
      impostazioni: {},
      profili: [],
      profiloAttivo: null,
      farmaci: [],
      orari: [],
      plan: [],
      prompt: null,
      presoStack: [],
      error: null,
      simulatedNow: null,
      lastBuiltForDay: null,
      // CP5 v3.0.0 Step 1 (§6.176): toast slice for global UI ephemeral feedback.
      toast: null,
      // SENTINEL_QTIRANTE_ATTESO_CODA
      // SENTINEL_QOBLO_ATTESO_CODA_NULL
      // CS-5.5 parte 2 (Q-RINTOCCO-4=A): specchio esatto della sorgente,
      // LocalRepository.outboxCounts :684. Questo pin resta a uguaglianza
      // ESATTA di proposito: un campo nuovo in initialState deve passare
      // da qui e non entrare in silenzio -- ed e esattamente cio che ha
      // fatto a CS-5.5-ter, dove il ROSSO e stato VISTO e NOMINATO prima
      // di aggiornare questo atteso.
      // Q-LUCERNA-3=A: il valore iniziale e `null`, che dice NON ANCORA
      // NOTO, e non `{0,0}`, che direbbe coda MISURATA vuota. La
      // differenza e clinica e non stilistica: la seconda direbbe
      // `Tutto inviato` con elementi parcheggiati, che e M2.
      coda: null,
      // SENTINEL_QLESENA_ATTESO_SLICE
      // CS-5.6-bis PARTE 2. Il ROSSO di questo pin e stato VISTO e
      // NOMINATO prima che questa riga fosse toccata: UNA riga aggiunta e
      // ZERO rimosse, quindici campi ricevuti contro quattordici attesi.
      // Il campo e passato da questa porta invece di entrare in silenzio,
      // che e esattamente cio per cui la uguaglianza qui e ESATTA.
      // Q-ZAGARA-6=A: `null` dice NON ANCORA MISURATO. `false` direbbe
      // collegamento PRESENTE, che e una asserzione mai misurata: M3.
      senzaCollegamento: null,
      // S2a. Il ROSSO di questo pin e stato VISTO prima di toccare queste
      // righe: tre campi ricevuti in piu. Nessun esito, ultima risposta e
      // rimaste NON ANCORA lette (`null`, non una lista vuota).
      esiti: {},
      ultimaRisposta: null,
      rimaste: null,
      // S2b: l'eta della copia, NON ANCORA letta.
      etaCopia: null,
      // Client del canale, passo 2. Il ROSSO di questo pin e stato VISTO e
      // NOMINATO prima di toccare questa riga: un solo campo ricevuto in
      // piu, `canale: null`. `null` dice NON ANCORA MISURATO, e in
      // modalita locale resta tale perche il canale non esiste.
      canale: null,
    });
  });

  it('S2a: SET_ESITI sostituisce la mappa, SET_ULTIMA_RISPOSTA e SET_RIMASTE la loro fetta', () => {
    const e = { chiave: '2026-12-20-1-1', esito: 'da_verificare' };
    let s = reducer(initialState, { type: 'SET_ESITI', payload: { [e.chiave]: e } });
    expect(s.esiti).toEqual({ [e.chiave]: e });
    s = reducer(s, { type: 'SET_ESITI', payload: {} });
    expect(s.esiti).toEqual({});
    s = reducer(s, { type: 'SET_ULTIMA_RISPOSTA', payload: 1234 });
    expect(s.ultimaRisposta).toBe(1234);
    s = reducer(s, { type: 'SET_RIMASTE', payload: [] });
    expect(s.rimaste).toEqual([]);
  });
});

describe('reducer — canale dei promemoria ad app chiusa', () => {
  it('CANALE_STATO scrive la lettura e azzera l errore; CANALE_STATO_ERRORE tiene la lettura', () => {
    const lettura = { risposta: { x: 1 }, lettoMono: 1, lettoMs: 2, deviceId: 'd' };
    const conErrore = reducer(initialState, { type: 'CANALE_STATO_ERRORE', payload: 'prima' });
    const letto = reducer(conErrore, { type: 'CANALE_STATO', payload: lettura });
    expect(letto.canale).toEqual({ statoErrore: null, stato: lettura });
    const fallito = reducer(letto, { type: 'CANALE_STATO_ERRORE', payload: 'dopo' });
    expect(fallito.canale).toEqual({ statoErrore: 'dopo', stato: lettura });
  });

  it('CANALE_ISCRIZIONE scrive il record della iscrizione e lascia il resto', () => {
    const record = { esito: 'non_attiva', motivo: 'chiave', dettaglio: 'chiave VAPID assente' };
    const next = reducer(initialState, { type: 'CANALE_ISCRIZIONE', payload: record });
    expect(next.canale).toEqual({ iscrizione: record });
    const dopo = reducer({ ...next, canale: { ...next.canale, altro: 1 } }, {
      type: 'CANALE_ISCRIZIONE',
      payload: { esito: 'attiva', motivo: null, dettaglio: null },
    });
    expect(dopo.canale).toEqual({ altro: 1, iscrizione: { esito: 'attiva', motivo: null, dettaglio: null } });
  });
});

describe('reducer — init flow', () => {
  it('INIT_START resetta error e lascia status idle', () => {
    const s = { ...initialState, error: { kind: 'init', message: 'old' } };
    const next = reducer(s, { type: 'INIT_START' });
    expect(next.status).toBe('idle');
    expect(next.error).toBeNull();
  });

  it('INIT_SUCCESS popola tutti i dati e porta status a ready', () => {
    const payload = {
      impostazioni: { nome_utente: 'Mario' },
      profili: [makeProfilo()],
      profiloAttivo: makeProfilo(),
      farmaci: [makeFarmaco()],
      orari: [{ id: 1, farmaco_id: 1, dose_numero: 1, offset_minuti: 0, ancora_riferimento: 'sveglia' }],
      plan: [makeEntry()],
      lastBuiltForDay: '2026-04-18',
    };
    const next = reducer(initialState, { type: 'INIT_SUCCESS', payload });
    expect(next.status).toBe('ready');
    expect(next.error).toBeNull();
    expect(next.impostazioni).toEqual({ nome_utente: 'Mario' });
    expect(next.profiloAttivo.nome_profilo).toBe('Standard');
    expect(next.farmaci).toHaveLength(1);
    expect(next.plan).toHaveLength(1);
    expect(next.lastBuiltForDay).toBe('2026-04-18');
  });

  it('INIT_ERROR porta status a error e imposta kind=init', () => {
    const next = reducer(initialState, {
      type: 'INIT_ERROR',
      payload: { message: 'DB non disponibile' },
    });
    expect(next.status).toBe('error');
    expect(next.error).toEqual({ kind: 'init', message: 'DB non disponibile' });
  });
});

describe('reducer — COMMIT_APPLY_RESULT', () => {
  const base = { ...initialState, status: 'ready', plan: [makeEntry()] };

  it('aggiorna plan e prompt, non modifica presoStack se pushPresoKey è null', () => {
    const newPlan = [makeEntry('2026-04-18-1-1', { stato: 'presa' })];
    const next = reducer(base, {
      type: 'COMMIT_APPLY_RESULT',
      payload: { plan: newPlan, prompt: null, pushPresoKey: null },
    });
    expect(next.plan).toBe(newPlan);
    expect(next.prompt).toBeNull();
    expect(next.presoStack).toEqual([]);
  });

  it('imposta prompt quando fornito dal dominio', () => {
    const prompt = { kind: 'gap_recovery', entryKey: '2026-04-18-1-2' };
    const next = reducer(base, {
      type: 'COMMIT_APPLY_RESULT',
      payload: { plan: base.plan, prompt, pushPresoKey: null },
    });
    expect(next.prompt).toEqual(prompt);
  });

  it('appende pushPresoKey alla presoStack preservando ordine', () => {
    const s = { ...base, presoStack: ['k1'] };
    const next = reducer(s, {
      type: 'COMMIT_APPLY_RESULT',
      payload: { plan: base.plan, prompt: null, pushPresoKey: 'k2' },
    });
    expect(next.presoStack).toEqual(['k1', 'k2']);
  });
});

describe('reducer — plan maintenance', () => {
  it('SET_PLAN sostituisce il plan (usato per rollback)', () => {
    const s = { ...initialState, plan: [makeEntry()] };
    const snapshot = [makeEntry('old-key')];
    const next = reducer(s, { type: 'SET_PLAN', payload: snapshot });
    expect(next.plan).toBe(snapshot);
  });

  it('REBUILD_PLAN aggiorna plan + lastBuiltForDay insieme', () => {
    const newPlan = [makeEntry()];
    const next = reducer(initialState, {
      type: 'REBUILD_PLAN',
      payload: { plan: newPlan, lastBuiltForDay: '2026-04-19' },
    });
    expect(next.plan).toBe(newPlan);
    expect(next.lastBuiltForDay).toBe('2026-04-19');
  });

  it('DISMISS_PROMPT azzera solo prompt', () => {
    const s = { ...initialState, prompt: { kind: 'gap_recovery', entryKey: 'x' } };
    const next = reducer(s, { type: 'DISMISS_PROMPT' });
    expect(next.prompt).toBeNull();
  });

  it('POP_PRESO_STACK rimuove l\'ultimo entry', () => {
    const s = { ...initialState, presoStack: ['a', 'b', 'c'] };
    const next = reducer(s, { type: 'POP_PRESO_STACK' });
    expect(next.presoStack).toEqual(['a', 'b']);
  });

  it('POP_PRESO_STACK su stack vuoto ritorna lo stato invariato', () => {
    const next = reducer(initialState, { type: 'POP_PRESO_STACK' });
    expect(next).toBe(initialState);
  });
});

describe('reducer — APPLY_CAMBIO_PROFILO', () => {
  it('aggiorna profiloAttivo/profili/plan/lastBuiltForDay e resetta prompt + presoStack', () => {
    const s = {
      ...initialState,
      status: 'ready',
      profiloAttivo: makeProfilo({ id: 1 }),
      profili: [makeProfilo({ id: 1, attivo: 1 }), makeProfilo({ id: 2, attivo: 0, nome_profilo: 'Nottambulo' })],
      prompt: { kind: 'gap_recovery', entryKey: 'k' },
      presoStack: ['k1', 'k2'],
      plan: [makeEntry()],
    };
    const nuovoAttivo = makeProfilo({ id: 2, attivo: 1, nome_profilo: 'Nottambulo' });
    const next = reducer(s, {
      type: 'APPLY_CAMBIO_PROFILO',
      payload: {
        profiloAttivo: nuovoAttivo,
        profili: [makeProfilo({ id: 1, attivo: 0 }), nuovoAttivo],
        plan: [],
        lastBuiltForDay: '2026-04-18',
      },
    });
    expect(next.profiloAttivo.id).toBe(2);
    expect(next.plan).toEqual([]);
    expect(next.lastBuiltForDay).toBe('2026-04-18');
    expect(next.prompt).toBeNull();
    expect(next.presoStack).toEqual([]);
  });
});

describe('reducer — config edits', () => {
  it('SET_FARMACI sostituisce la lista farmaci', () => {
    const farmaci = [makeFarmaco({ id: 7, nome: 'Nuovo' })];
    const next = reducer(initialState, { type: 'SET_FARMACI', payload: farmaci });
    expect(next.farmaci).toBe(farmaci);
  });

  it('SET_ORARI sostituisce la lista orari', () => {
    const orari = [{ id: 99, farmaco_id: 7, dose_numero: 1, offset_minuti: 0, ancora_riferimento: 'sveglia' }];
    const next = reducer(initialState, { type: 'SET_ORARI', payload: orari });
    expect(next.orari).toBe(orari);
  });
});

describe('reducer — error channel', () => {
  it('SET_ERROR imposta l\'oggetto error fornito', () => {
    const err = { kind: 'domain', code: 'RECUPERO_INVALIDO', message: 'Recupero eccessivo' };
    const next = reducer(initialState, { type: 'SET_ERROR', payload: err });
    expect(next.error).toEqual(err);
  });

  it('CLEAR_ERROR azzera error', () => {
    const s = { ...initialState, error: { kind: 'repo', message: 'x' } };
    const next = reducer(s, { type: 'CLEAR_ERROR' });
    expect(next.error).toBeNull();
  });

  // CP1a Step 11-A (AMB-11.A.2): severity + code propagation.
  it('SET_ERROR propaga severity e code dal payload', () => {
    const err = {
      kind: 'repo',
      severity: 'critical',
      code: 'DB_UNAVAILABLE',
      message: 'IndexedDB chiuso',
    };
    const next = reducer(initialState, { type: 'SET_ERROR', payload: err });
    expect(next.error).toEqual(err);
    expect(next.error.severity).toBe('critical');
    expect(next.error.code).toBe('DB_UNAVAILABLE');
  });

  // CP1a Step 11-A: backward-compat. Reducer must accept legacy payload
  // shape (no severity, no code) without breaking. Consumers that read
  // only state.error.message keep working.
  it('SET_ERROR backward-compat: payload legacy senza severity/code accettato', () => {
    const legacy = { kind: 'domain', message: 'errore vecchio formato' };
    const next = reducer(initialState, { type: 'SET_ERROR', payload: legacy });
    expect(next.error).toEqual(legacy);
    expect(next.error.severity).toBeUndefined();
    expect(next.error.code).toBeUndefined();
  });
});

describe('reducer — dev controls', () => {
  it('SET_SIMULATED_NOW imposta l\'orario simulato', () => {
    const next = reducer(initialState, { type: 'SET_SIMULATED_NOW', payload: '15:30' });
    expect(next.simulatedNow).toBe('15:30');
  });

  it('SET_SIMULATED_NOW accetta null per tornare a new Date()', () => {
    const s = { ...initialState, simulatedNow: '10:00' };
    const next = reducer(s, { type: 'SET_SIMULATED_NOW', payload: null });
    expect(next.simulatedNow).toBeNull();
  });

  it('SET_LAST_BUILT_FOR_DAY aggiorna lastBuiltForDay', () => {
    const next = reducer(initialState, {
      type: 'SET_LAST_BUILT_FOR_DAY', payload: '2026-04-19',
    });
    expect(next.lastBuiltForDay).toBe('2026-04-19');
  });
});

describe('reducer — default case', () => {
  it('azione sconosciuta ritorna lo stesso stato (referential equality)', () => {
    const next = reducer(initialState, { type: 'AZIONE_MAI_VISTA', payload: 'x' });
    expect(next).toBe(initialState);
  });
});

describe('reducer — invarianti', () => {
  it('SET_ERROR non tocca plan / profiloAttivo / farmaci', () => {
    const s = {
      ...initialState,
      plan: [makeEntry()],
      profiloAttivo: makeProfilo(),
      farmaci: [makeFarmaco()],
    };
    const next = reducer(s, {
      type: 'SET_ERROR',
      payload: { kind: 'repo', message: 'write failed' },
    });
    expect(next.plan).toBe(s.plan);
    expect(next.profiloAttivo).toBe(s.profiloAttivo);
    expect(next.farmaci).toBe(s.farmaci);
  });

  it('SET_SIMULATED_NOW non tocca plan / lastBuiltForDay / presoStack', () => {
    const s = {
      ...initialState,
      plan: [makeEntry()],
      lastBuiltForDay: '2026-04-18',
      presoStack: ['k1'],
    };
    const next = reducer(s, { type: 'SET_SIMULATED_NOW', payload: '14:00' });
    expect(next.plan).toBe(s.plan);
    expect(next.lastBuiltForDay).toBe(s.lastBuiltForDay);
    expect(next.presoStack).toBe(s.presoStack);
  });
});

// ============================================================
// SET_IMPOSTAZIONE (Sessione 7a, §6.27)
// ============================================================
describe('SET_IMPOSTAZIONE (Sessione 7a, §6.27)', () => {
  it('initialises impostazioni as {} and merges new keys without overwriting existing ones', () => {
    // Baseline: initialState seeds impostazioni as empty object.
    expect(initialState.impostazioni).toEqual({});

    const s1 = reducer(initialState, {
      type: 'SET_IMPOSTAZIONE',
      payload: { chiave: 'tema', valore: 'dark' },
    });
    expect(s1.impostazioni).toEqual({ tema: 'dark' });

    const s2 = reducer(s1, {
      type: 'SET_IMPOSTAZIONE',
      payload: { chiave: 'nome_utente', valore: 'Ada' },
    });
    expect(s2.impostazioni).toEqual({ tema: 'dark', nome_utente: 'Ada' });

    // Overwrite an existing key.
    const s3 = reducer(s2, {
      type: 'SET_IMPOSTAZIONE',
      payload: { chiave: 'tema', valore: 'light' },
    });
    expect(s3.impostazioni).toEqual({ tema: 'light', nome_utente: 'Ada' });
  });
});

// ============================================================
// REMOVE_PRESO_KEY (Sessione 7d-2 CP4, §6.62)
// ============================================================
describe('REMOVE_PRESO_KEY (Sessione 7d-2 CP4, §6.62)', () => {
  it('rimuove la key dal presoStack preservando ordine delle altre', () => {
    const s = { ...initialState, presoStack: ['k1', 'k2', 'k3'] };
    const next = reducer(s, { type: 'REMOVE_PRESO_KEY', payload: 'k2' });
    expect(next.presoStack).toEqual(['k1', 'k3']);
  });
});

// ============================================================
// §6.77 cleanup — state.nomeUtente mirror removal (Sessione 8a CP4)
// ============================================================
describe('cleanup §6.77 — legacy nomeUtente mirror rimosso', () => {
  it('initialState non espone più il campo nomeUtente', () => {
    expect(initialState).not.toHaveProperty('nomeUtente');
  });

  it('SET_NOME_UTENTE è un action type non più gestita → default case (no-op)', () => {
    // Post-cleanup the reducer has no dedicated branch. Dispatching
    // SET_NOME_UTENTE must hit the default case and return the SAME
    // state reference (referential equality), and must NOT introduce
    // a nomeUtente field onto the state.
    const next = reducer(initialState, { type: 'SET_NOME_UTENTE', payload: 'Giulia' });
    expect(next).toBe(initialState);
    expect(next).not.toHaveProperty('nomeUtente');
  });
});

// ============================================================
// SET_PROFILI / SET_PROFILO_ATTIVO (Sessione 8b CP3 / AMB-8b.C)
// ============================================================

describe('reducer — SET_PROFILI / SET_PROFILO_ATTIVO', () => {
  it('SET_PROFILI sostituisce state.profili con il payload', () => {
    const before = { ...initialState, profili: [makeProfilo({ id: 1 })] };
    const next = [
      makeProfilo({ id: 1 }),
      makeProfilo({ id: 2, nome_profilo: 'Nottambulo', attivo: 0 }),
    ];
    const after = reducer(before, { type: 'SET_PROFILI', payload: next });
    expect(after.profili).toBe(next);
    expect(after.profili).toHaveLength(2);
  });

  it('SET_PROFILO_ATTIVO sostituisce state.profiloAttivo con il payload (oggetto o null)', () => {
    const p = makeProfilo({ id: 1, ora_colazione: '08:00' });
    const before = { ...initialState, profiloAttivo: null };
    const after1 = reducer(before, { type: 'SET_PROFILO_ATTIVO', payload: p });
    expect(after1.profiloAttivo).toBe(p);

    const after2 = reducer(after1, { type: 'SET_PROFILO_ATTIVO', payload: null });
    expect(after2.profiloAttivo).toBeNull();
  });
});

// ============================================================
// SHOW_TOAST / DISMISS_TOAST (CP5 v3.0.0 Step 1, §6.176)
// ============================================================
// Reducer semantica banale (set / replace via spread / set null);
// validazione del campo `toast: null` nel baseline `toEqual` qui sopra
// è sufficiente. Coverage end-to-end del flow Mit-C in FarmaciTab.test.jsx
// (CP5 — trigger commitSave → showToast → state.toast.message).

// ============================================================
// SENTINEL_QLESENA_SUITE_VERBI
// SET_CODA e SET_SENZA_COLLEGAMENTO -- il CABLAGGIO verbo verso slice.
// ------------------------------------------------------------
// Q-LESENA-10=A. La convenzione qui sopra dichiara il baseline
// sufficiente per SHOW_TOAST e DISMISS_TOAST, e NELLA STESSA FRASE nomina
// la copertura end-to-end che li copre davvero. Per questi due verbi
// quella copertura NON esiste: coda.test.js pinna che il dispatch venga
// EMESSO, nessuno pinnava che il reducer lo RICEVESSE. La convenzione era
// stata ereditata dove la sua premessa era caduta.
//
// MISURATO PRIMA DI SCRIVERE: cancellando `case SET_CODA` le 1005 prove
// restavano VERDI e lo indicatore smetteva di funzionare in silenzio.
// SET_CODA e pinnato QUI e non rinviato: il difetto e preesistente e
// costa quattro righe, e lasciarlo aperto avrebbe voluto una riga di
// backlog su un margine gia esaurito da sei rassegne.
// ============================================================
describe('reducer -- cablaggio dei verbi di coda (Q-LESENA-10=A)', () => {
  it('V1 SET_CODA scrive la sua slice e non tocca il resto', () => {
    const next = reducer(initialState, {
      type: 'SET_CODA', payload: { pending: 2, parked: 1 },
    });
    expect(next.coda).toEqual({ pending: 2, parked: 1 });
    expect(next.senzaCollegamento).toBeNull();
    expect(next.plan).toBe(initialState.plan);
  });

  it('V2 SET_SENZA_COLLEGAMENTO scrive la sua slice e non tocca coda', () => {
    const next = reducer(initialState, {
      type: 'SET_SENZA_COLLEGAMENTO', payload: true,
    });
    expect(next.senzaCollegamento).toBe(true);
    expect(next.coda).toBeNull();
  });

  it.each([[true], [false], [null]])(
    'V3 la terna passa tale e quale: %s', (v) => {
      const next = reducer(initialState, {
        type: 'SET_SENZA_COLLEGAMENTO', payload: v,
      });
      expect(next.senzaCollegamento).toBe(v);
    });

  it('V4 CONTROLLO POSITIVO: un verbo IGNOTO cade sul default', () => {
    // Senza questo, V1 e V2 sarebbero verdi anche se il reducer scrivesse
    // qualunque payload su qualunque campo: si misura che la porta esista
    // e che sia CHIUSA per cio che non le compete.
    const next = reducer(initialState, {
      type: 'SET_SENZA_COLLEGAMENTO_XX', payload: true,
    });
    expect(next).toBe(initialState);
  });

  it('V5 le due slice sono INDIPENDENTI e coesistono', () => {
    // Q-ZAGARA-1=A: il collegamento e una dimensione ORTOGONALE e non un
    // quarto valore della precedenza. Qui si pinna che le due si possano
    // scrivere in sequenza senza scavalcarsi.
    const s1 = reducer(initialState, {
      type: 'SET_CODA', payload: { pending: 0, parked: 3 },
    });
    const s2 = reducer(s1, { type: 'SET_SENZA_COLLEGAMENTO', payload: true });
    expect(s2.coda).toEqual({ pending: 0, parked: 3 });
    expect(s2.senzaCollegamento).toBe(true);
  });
});

