# STATO CORRENTE -- PharmaTimer

Prima del taglio del 2026-10-24: `git show de0a538:STATO_CORRENTE.md`.
Voci chiuse: `docs/chiuse-stato.tsv`, una riga per voce con la sua sezione.

## Ultima sessione -- S2b, la condizione 5 e le dosi dei giorni passati
2026-12-26: decisioni 1-3, 5 e 13-22, risposte a F1 e alla fermata 1. Niente
deploy ne Mini. Oltre T+n una dose non registrata sta in cima, "Da registrare",
senza PRESA ne recupero; un orologio solo, giorno e ora da scegliere; la copia
del telefono con la sua eta; gli esiti delle dosi uscite dal piano in cima; la
dose dopo a intervallo non perde PRESA ne torna da prendere oltre T+n. Rilievi
1, 2, 5 e 6 di S2 fatti. D1 porta `167b580`, le parti 2-4 di `b6f8a6c`, S2a e
S2b; prima, a Roberto: account nel monitor e `MONITOR_URL=https://...` nel
`.env.dev` del Mini, mai nel repo.

## In esercizio
- 13/11: canale Web Push in produzione dal 06/10; dalle 13:18 codice
  `2de8185`, col formato delle notifiche di `02e7cbf` e la guardia del
  minimo su `/recupero` di `6fa9079`, che agisce solo su un farmaco col
  minimo: al 13/11 nessuno. Prima del primo restano le due verifiche
  della decisione 9 dell'11/11, che stanno nella riga della voce 1 di
  `docs/chiuse-stato.tsv`.
- 13/11: bundle `index-CpEj02dF`, lo stesso del 07/11; uvicorn su
  `TCP *:8000` IPv4, anche in LAN.
- 13/11: ritorno, se servisse: la foto `predeploy-minimo-20261113` in
  `~/PharmaTimer/backups/`, coi due plist; rsync dalla foto, plist, bootout
  e bootstrap, senza `pip install -e`. La v07 resta; i dati non si toccano.
- 13/11: le foto `predeploy-avviso-20261103` e `predeploy-formato-20261107`
  restano finche Roberto non decide di toglierle.
- 06/10: restano la prova sull'iPhone e la settimana di accettazione (17).
- 03/09: il token e per utente e non si recupera dal server (SHA-256).
- 03/09: ruotarlo e un UPDATE sul DB di produzione, da ratificare ogni volta.

## Coda di rimedio
Si esegue, non si rimisura. Ordinata per rischio clinico.
2. [aperta] **Ricalcolo D+1 rifiutato: il riallineamento riporta la D+1
   all'ora prevista, sotto il minimo** (M1). Sonda del 2026-09-29: 390 minuti
   reali dalla presa contro 450, e col canale anche ad app chiusa. Oggi
   irraggiungibile: **va chiuso prima che entri un farmaco a intervallo con
   un minimo.** Rimedio non deciso; la sonda diventa un pin, rosso prima.
9. [aperta] **La dose che varia** (decisione 24 del 26/12): farmaci come il
   Cumadin cambiano dose per la dieta o per il medico. L'app mostra la dose da
   prendere e la cambia con una funzione semplice; il cambio vale dalla presa
   in corso, compresa, in avanti, che si registra con la dose indicata, e le
   precedenti restano com'erano; ogni cambio va in un log. Sessione sua, dopo
   D1, prima di S3 e delle prese vere; posto deciso dalla consulenza su delega.
10. [aperta] **n provvisorio: 60 minuti, uno per tutti i farmaci** (decisione
    15, `N_DA_REGISTRARE_MIN`). Prima delle prese vere lo sostituisce quello
    del medico o del farmacista, farmaco per farmaco.
3. [aperta] **targa annidata nel batch, forma (a) decisa** (M3). Meccanico e
   wire-neutro: `client_op_id` opzionale e ignorato nel modello del ricalcolo,
   e R4 di `ApiRepository.contratto.test.js` perde `it.fails`.
4. [aperta] **estrarre il SQL dai router** in `repository/`, se ancora voluto:
   refactor in sessione propria. Norma oggi: SQL nel router (CLAUDE.md 13).
5. [aperta] **`deploy-mini.sh` non fotografa il bundle** prima del
   `rsync --delete`: lo si fa a mano e deve farlo lo script. Riconferma del
   2026-10-04: il client `80cf0f2` schierato il 03/09 senza foto ne verbale.
6. [aperta] **Il meccanismo delle orfane** (M3). Il cambio di profilo cancella
   le ricalcolate solo in locale e lo specchio le rimette; la giunzione
   `(farmaco_id, dose_numero)` non e una FK. Rimedio non deciso.

### Rilievi chiusi, e cio che resta aperto sotto di loro
- [aperta] **La sonda sul moto g06.** Il `TypeError` del costruttore resta
  dedotto da MDN browser-compat-data: sul telefono, senza codice nel repo.

### Impegni ereditati ancora vivi
- [aperta] **`guardia-demo-apimode` -- M1+M3.** La deviazione `s.6.251`
  nomina sedi diverse da quelle della propria sorgente. Rilievo di MISURA.

### Minori, aperti e non urgenti
- [aperta] **Il gate vicino ai 600 s di un comando di Claude Code** (dec. 4
  del 14/11). Studio 529 s il 26/12. CI del 26/12 annullata a 20m19s: limite
  da 20 a 40 min. Macchina variabile: mutazioni 551-901 s, pytest 30-57 s.
- [aperta] `/api/health` risponde `"version":"0.1.0"` anche a `0.7.7`: il
  campo e cablato nel router.
- [aperta] Tre riaperture della PWA non hanno raggiunto il Mini, la quarta si.
  Se ricapita: `api.out.log` e un curl dallo Studio.
- [aperta] I due typedef `LogAssunzione` divergono sull'opzionalita
  (`IRepository.js`, `types.js`): non e sul filo, dichiarato nel test S3.
- [aperta] `OrariBulkPayload._validate_bulk` (`models/orario.py` :106) non
  verifica `tipo_frequenza='fisso_date'` con `data_specifica` valorizzata.
- [aperta] `UP042` in ignore in `backend/pyproject.toml`: il Mini gira python
  3.13.12, si puo passare a `StrEnum`, wire-neutro.
- [aperta] `src/main.jsx`: il commento promette un seed che il CP4 ha
  disabilitato, e `result.seeded` e sempre falso.
- [aperta] Otto documenti non sono referenziati ne da `CLAUDE.md` ne da README.
- [aperta] Sette endpoint backend, i sette storici, non li chiama il frontend.
- [aperta] npm: due dipendenze non usate e venti non fissate.
- [aperta] pip `26.1.1` nei venv di Studio e Mini, disponibile `26.2.1`: fuori
  dal lock, si aggiorna sui due venv o su nessuno. Il 03/11 la `26.3`: lo ha
  detto il passo 6 del deploy, il cui `pip install -e` parla con PyPI, contro
  la via del lock di CLAUDE.md 11; il backend di build da li e dedotto.
- [aperta] L'avviso di fine non ha la guardia per telefono fra due
  iscrizioni (dedotto): `_tenta_avviso` non chiama `_rileggi_telefono`, la
  sola chiave e `uq_push_avviso_fine`, e la Spec 3.13 vuole una decisione per
  istante e per telefono. Non porta dosi: niente M1. Riepilogo del 03/11.
- [aperta] Il deploy porta sul Mini file ignorati da git: `.ruff_cache/` e
  `openapi.json` di `backend/` passano le esclusioni di `deploy-mini.sh`,
  contro il suo "Si schiera cio che git ha". Oggi innocuo; `.env*` esclusi.
- [aperta] Backup sul Mini in `~/PharmaTimer/backups/` al 2026-09-18: rollback
  di `0.7.7` del 02/09, notturni di 7 giorni, quelli di giugno, pre-ripulitura.
- [aperta] **Osservazioni 3-6 della prova a mano del commit B, 2026-10-02:**
  farmaco nuovo da domani; "Verifica ora" non iscrive; il toggle non mostra lo
  stato; iscrizioni a coppie all'accensione, da verificare che sia una.
- [aperta] Fuori dal repo, da rifare su una macchina nuova: i due settings di
  `.claude/` (deny sui vietati; `sandbox.network`, nessun allow, credenziali
  negate a Read e al sandbox), `core.hooksPath scripts/githooks`, gitleaks nel
  PATH. Il `mysql` di CLAUDE.md 9 si lancia dal Terminale. Rimandati il file
  di sessione con gli allow esatti e il gancio `record_gate_event`.

## Decisioni che spettano a Roberto
2. [aperta] **Le notifiche ad app chiusa: DECISA il 2026-09-17, lettera W.**
   Web Push sul ramo A della 8, dichiarato PROMEMORIA DIURNO in README e in
   Spec 6. La notte non e un requisito: se la 19 la porta, D si apre come
   decisione nuova con la sua sonda. Limiti di iOS: suono standard, muto
   sotto Sonno, coda persa a telefono offline, un 201 non prova la consegna.
3. [aperta] **CS-5.7, il blocco Centro invii, resta SOSPESA e non
   abbandonata.** Il mandato integrale vive nel Changelog e in `git log`.
4. [aperta] **"sonno + 60 = 00:30 dello stesso giorno."** Spec 3.6 :258: mai
   cross-midnight, pinnato come DICHIARATO. Tenere il wrap o portare la dose
   al giorno dopo (Spec, `planBuilder`, chiavi); i canali ereditano la scelta.
5. [aperta] **Trascrivere la regola DST in Spec**, sezione 4: oggi vive in
   `src/utils/time.js` e nei test `*.dst`.
6. [aperta] **Spec 3.1 :175, default 50% di `intervallo_minimo_ore`.** Non lo
   realizza nessuna sede: realizzarlo nei due lati, o togliere la riga.
7. [aperta] **Fuso fisso del server** (`Europe/Rome`) contro quello del
   telefono: limite dichiarato, non ora; entra solo nell'opzione B.
8. [aperta] **Il bivio DESIGN-B: DECISO il 2026-09-17, lettera A.** Il telefono
   pubblica il calendario risolto per istante effettivo; il Mini non calcola
   orari e al fuoco rilegge il log: niente invio su presa, saltata o sospesa,
   nessuna riga = invia. Giorni senza aprire l'app: non un requisito; se la
   19 lo porta si riapre prima la 12, B solo dopo.
13. [aperta] **Testo verso terzi**, solo per C: nome del farmaco sui server di
    Pushover o testo neutro.
20. [aperta] **Posologia variabile nel tempo per uno stesso farmaco --
    vitamina D.** `orari_base` non ha validita nel tempo: cambiare ora, righe
    o `intervallo_ore` riscrive il passato nella vista (D1-D3, M3); il
    workaround D4 non e normato ed e unidirezionale. Tenere Spec 10.4 o
    ridefinirla; normare D4 o no. Da riaprire PRIMA del primo cambio.
23. [aperta] **Keychain e file del token dell'utente 2.** La voce
    `pharmatimer-token-2` e stantia (`f33faf3ed991` contro `e93e6178dd6e` nel
    DB); il token vivo sta in `~/pt-token-utente2.txt` e in un appunto.
    Aggiornare la voce e cancellare il file, o tenerlo: spetta a te.
24. [aperta] **Fine silenziosa di ogni `fisso_date`.** Dopo l'ultima data il
    farmaco esce dal piano e nessuna sede lo dice (Dibase: zero voci dal
    2028-11-15); 30 date non reggono una mensile oltre due anni e mezzo. M2
    nell'effetto, se la prescrizione continua. Rimedio non deciso.
36. [aperta] **La dose di domani si registra oggi con un tocco**, senza
    conferma, e il server la accetta (2026-10-02). Domanda clinica; prima la
    sonda su quali sedi lo permettono.
