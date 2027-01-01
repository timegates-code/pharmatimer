// ============================================================
// The Mini behind `fetch`, for the tests that go through the real apiClient, and the
// ways in which one of its 2xx does not read (cause 6 of the phase 1, 2027-01-01).
// ============================================================
// Only what those tests ask of it: the lists of the farmaci, of their rows and of the
// log, the registrations, and the calendar of the reminders.

/** [how, the content as the phone receives it]: a 2xx that is not the list asked for. */
export const ILLEGGIBILI = Object.freeze([
  ['il contenuto manca', async () => ''],
  ['il contenuto cade a meta', async () => { throw new TypeError('Load failed'); }],
  ['il contenuto arriva tagliato', async () => '[{"id":1,"nome":"Medr'],
  ['il contenuto non e JSON', async () => '<!doctype html><title>PharmaTimer</title>'],
  ['il contenuto e JSON, ma non un elenco', async () => '{"detail":"x"}'],
]);

/**
 * @param {{farmaci?: object[], orari?: object[], registro?: object[]}} dati as the Mini
 *   holds them, in the shapes of its answers
 */
export function miniDiProva({ farmaci = [], orari = [], registro = [] } = {}) {
  const guasti = [];

  const mini = {
    farmaci,
    orari,
    registro,
    /** Every request, in order: {rotta: 'GET /api/farmaci', corpo}. */
    richieste: [],
    mandate: (rotta) => mini.richieste.filter((r) => rotta.test(r.rotta)),
    /** From now on, for `volte` times, the 2xx of this route carries this content. */
    guasta(rotta, testo, volte = Infinity) {
      guasti.push({ rotta, testo, volte });
    },
    /** From now on nobody answers on this route. */
    spegni(rotta) {
      guasti.push({ rotta, volte: Infinity, spento: true });
    },
    async fetch(url, { method = 'GET', body } = {}) {
      const rotta = `${method} ${url}`;
      const corpo = body === undefined ? null : JSON.parse(body);
      mini.richieste.push({ rotta, corpo });
      const guasto = guasti.find((g) => g.volte > 0 && g.rotta.test(rotta));
      if (guasto) guasto.volte -= 1;
      if (guasto?.spento) throw new TypeError('Load failed');
      const servita = ROTTE.find(([forma]) => forma.test(rotta));
      if (!servita) return { status: 404, text: async () => '{"detail":"Not Found"}' };
      const [forma, rispondi] = servita;
      const valore = rispondi(forma.exec(rotta), corpo);
      return { status: 200, text: guasto?.testo ?? (async () => JSON.stringify(valore)) };
    },
  };

  /** The row of the dose, as the verb leaves it. */
  function registra(farmaco_id, verbo, corpo) {
    const stessa = (l) => l.farmaco_id === farmaco_id && l.data === corpo.data && l.dose_numero === corpo.dose_numero;
    const prima = mini.registro.find(stessa);
    const stato = verbo === 'undo' ? 'prevista' : verbo;
    const riga = { id: mini.registro.length + 1, ...prima, ...corpo, farmaco_id, stato };
    mini.registro = [...mini.registro.filter((l) => !stessa(l)), riga];
    return riga;
  }

  const ROTTE = [
    [/^GET \/api\/farmaci$/, () => mini.farmaci],
    [/^GET \/api\/farmaci\/(\d+)\/orari$/, ([, id]) => mini.orari.filter((o) => o.farmaco_id === Number(id))],
    [/^GET \/api\/farmaci\/(\d+)\/log\?data_from=(.+)&data_to=(.+)$/, ([, id, da, a]) =>
      mini.registro.filter((l) => l.farmaco_id === Number(id) && l.data >= da && l.data <= a)],
    [/^POST \/api\/farmaci\/(\d+)\/log\/(\w+)$/, ([, id, verbo], corpo) => registra(Number(id), verbo, corpo)],
    [/^GET \/api\/push\/stato$/, () => ({ tolleranza_min: 30 })],
    [/^PUT \/api\//, (_trovata, corpo) => corpo],
  ];

  return mini;
}
