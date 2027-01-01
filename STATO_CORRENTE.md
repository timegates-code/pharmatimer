# STATO CORRENTE -- PharmaTimer

Prima del taglio del 2026-10-24: `git show de0a538:STATO_CORRENTE.md`.
Voci chiuse: `docs/chiuse-stato.tsv`, una riga per voce con la sua sezione.

## Ultima sessione -- pt-difetti3b, una dose presa resta presa
2027-01-01, un commit: della causa 5, voce 15, fatti i pezzi 1 e 2 (avvisi 15
e 6); decisioni dell'1/1. Niente deploy: sul Mini resta `d1506fe`. Prossimo
scope: i pezzi 3, 4 e 5 di `~/pt-uscite/pt-piano-causa5.md`, dopo le sue otto
scelte. Chiusura, push e riepilogo in `~/pt-uscite/`: `pt-*-difetti3b.md`.

## In esercizio
- 28/12, 21:55: `d1506fe`, bundle `index-B6Jklqbw`. Ritorno, se servisse:
  `bash ~/pt-d1/pt-d1.sh ritorno`, dalla foto `predeploy-d1-20261228-215525`
  in `~/PharmaTimer/backups/`, provata a vuoto; mai i dati.
- Prima del primo farmaco col minimo, le due verifiche della riga della voce 1
  di `docs/chiuse-stato.tsv`. 13/11: uvicorn su `TCP *:8000` IPv4, anche in LAN.
- 06/10: restano la prova sull'iPhone e la settimana di accettazione (17).
- 03/09: il token e per utente e non si recupera dal server (SHA-256).
- 03/09: ruotarlo e un UPDATE sul DB di produzione, da ratificare ogni volta.
- Foto da togliere quando lo decide Roberto: `predeploy-avviso-20261103`,
  `predeploy-formato-20261107`, `predeploy-minimo-20261113`.

## Coda di rimedio
Si esegue, non si rimisura. Ordinata per rischio clinico. Le 15-17, prima delle
prese vere: cause di `~/pt-uscite/pt-fase1-difetti-20261230.md`.
2. [aperta] **Ricalcolo D+1 rifiutato: il riallineamento riporta la D+1
   all'ora prevista, sotto il minimo** (M1). Sonda del 2026-09-29: 390 minuti
   reali dalla presa contro 450, e col canale anche ad app chiusa. Oggi
   irraggiungibile: **va chiuso prima che entri un farmaco a intervallo con
   un minimo.** Rimedio non deciso; la sonda diventa un pin, rosso prima.
15. [aperta] **Quello che si vede e vero**: causa 5, restano i pezzi 3, 4 e 5.
16. [aperta] **Il calcolo delle ore**: cause 8, 9, 15, 16, 17 e resto della 1.
    Prima del primo farmaco a intervallo: fino ad allora nessuno vero.
17. [aperta] **Telefono e Mini**: cause 12 e 13.
9. [aperta] **La dose che varia, col calendario** (26/12 e 31/12). Il caso: una
   valvola cardiaca meccanica e il Coumadin, che fino ad allora non va nell'app.
   Si scrive uno schema della settimana, in compresse e frazioni, che si ripete
   fino alla data del controllo. Ogni giorno l'app mostra la sua dose, o dice
   che non ce n'e, e non deve sembrare dimenticata. Finito lo schema non ripete
   l'ultima: chiede la dose, e ricorda di compilarlo presto. Un cambio vale
   dalla presa in corso in avanti, e va in un log. Prima di Pushover e delle
   prese vere. Tutto in `~/pt-uscite/pt-requisito-dose-calendario-20261231.md`.
10. [aperta] **n provvisorio: 60 minuti, uno per tutti i farmaci** (decisione
    15, `N_DA_REGISTRARE_MIN`). Prima delle prese vere lo sostituisce quello
    del medico o del farmacista, farmaco per farmaco.
11. [aperta] **Prima delle prese vere** (decisione 6 del 27/12): i punti 2, 5
    e 9 di `~/pt-uscite/pt-riepilogo-s2b.md` sez. 3 (chiusi l'1 e il 3);
    e "Da registrare" divisa per giorno, col giorno fermo in alto e nel foglio
    "Registra" (punto 6, 28/12): fino ad allora li niente prese vere.
12. [aperta] **La UI si ridefinisce dai requisiti gia scritti per anziani e
    caregiver** (decisioni 2-3 del 28/12): recupero, ricerca, confronto,
    specifiche, codice. Sedi: Spec 14.5, 3.9-3.10, 11.6 e 4.8; Changelog Fase 3
    :9504, :10860, :10943, :11117. Vincolo in CLAUDE.md 7.
3. [aperta] **targa annidata nel batch, forma (a) decisa** (M3). Meccanico e
   wire-neutro: `client_op_id` opzionale e ignorato nel modello del ricalcolo,
   e R4 di `ApiRepository.contratto.test.js` perde `it.fails`.
4. [aperta] **estrarre il SQL dai router** in `repository/`, se ancora voluto:
   refactor in sessione propria. Norma oggi: SQL nel router (CLAUDE.md 13).
5. [aperta] **`deploy-mini.sh` non fotografa il bundle** prima del
   `rsync --delete`: lo si fa a mano e deve farlo lo script. Riconferma del
   2026-10-04: il client `80cf0f2` schierato il 03/09 senza foto ne verbale.
6. [aperta] **Il meccanismo delle orfane** (M3). Dal 31/12 il cambio di profilo
   non cancella piu niente in locale; fra registro e orari la giunzione
   `(farmaco_id, dose_numero)` non e una FK. Rimedio non deciso.

### Rilievi chiusi, e cio che resta aperto sotto di loro
- [aperta] **La sonda sul moto g06.** Il `TypeError` del costruttore resta
  dedotto da MDN browser-compat-data: sul telefono, senza codice nel repo.

### Impegni ereditati ancora vivi
- [aperta] **`guardia-demo-apimode` -- M1+M3.** La deviazione `s.6.251`
  nomina sedi diverse da quelle della propria sorgente. Rilievo di MISURA.

### Minori, aperti e non urgenti
- [aperta] **Il gate vicino al suo limite** (dec. 4 del 14/11): Studio 868 s
  l'1/1 su 1200 di un comando; in CI 60 min, mutazioni 551-901 s il 26/12.
- [aperta] `/api/health` dice `"version":"0.1.0"` a `0.7.7`: cablato nel router.
- [aperta] Tre riaperture della PWA non hanno raggiunto il Mini, la quarta si.
  Se ricapita: `api.out.log` e un curl dallo Studio.
- [aperta] I due typedef `LogAssunzione` divergono sull'opzionalita
  (`IRepository.js`, `types.js`): non e sul filo, dichiarato nel test S3.
- [aperta] `UP042` in ignore in `backend/pyproject.toml`: il Mini gira python
  3.13.12, si puo passare a `StrEnum`, wire-neutro.
- [aperta] `src/main.jsx` cita un seed disabilitato; `result.seeded` e falso.
- [aperta] Otto documenti non sono referenziati ne da `CLAUDE.md` ne da README.
- [aperta] Sette endpoint backend, i sette storici, non li chiama il frontend.
- [aperta] npm: due dipendenze non usate e venti non fissate.
- [aperta] pip `26.1.1` nei venv di Studio e Mini; il deploy del 28/12 annuncia
  la `26.3.1`: fuori dal lock, si aggiorna sui due venv o su nessuno. Il suo
  `pip install -e` parla con PyPI, contro la via del lock di CLAUDE.md 11.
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
    vitamina D.** `orari_base` non ha validita nel tempo. Dal 31/12 un cambio
    non riscrive piu le dosi di ieri e di oggi e non ne crea di passate (rilievo
    10 di S2b); resta la storia piu vecchia (D1-D3, M3). Il workaround D4 non e
    normato ed e unidirezionale. Tenere Spec 10.4 o ridefinirla; normare D4 o
    no. Da riaprire PRIMA del primo cambio.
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
