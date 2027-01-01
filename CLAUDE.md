# PharmaTimer -- regole operative per Claude Code

PWA clinica per la gestione della terapia farmacologica quotidiana.
React + Vite, FastAPI + MySQL, Dexie/IndexedDB. Fase 3, percorso rc verso v3.2.0.
Pilota: Roberto, paziente `id=2`; l'owner e `id=1`. **In produzione esistono altri
due pazienti (`id=3`, `id=4`) con token validi e zero farmaci.** Dal 2026-09-18 i
dati dell'utente 2 sono di prova realistici, senza uso reale, fino all'avvio del
pilota; M3 si applica loro per intero, come a dati clinici.

**Convenzione tipografica**, misurata da `make lint` e nient'altro:
- identificatori, path e comandi **solo ASCII**; la prosa e UTF-8 (lettere
  accentate e apostrofi ASCII ammessi);
- **vietati** i caratteri invisibili (NBSP, zero-width, BOM), le virgolette
  tipografiche (U+2018, U+2019, U+201C, U+201D) e i fine riga misti.
Chi misura: `scripts/audit/tipografia.py` per invisibili, virgolette, fine riga
e path; `ruff` (PLC2401, PLC2403) ed `eslint` (`id-match`) per gli
identificatori. I due Changelog archiviati sono fuori perimetro e dichiarati.
Codice e commenti in inglese; UI, messaggi utente e documentazione in italiano.

---

## 1. IL METRO CLINICO -- i TRE MAI

Normativo, Spec sezione 14.0. Governa OGNI decisione di design.

- **M1** -- mai indurre una doppia assunzione.
- **M2** -- mai perdere una presa avvenuta. Nessuno scarto automatico silenzioso.
- **M3** -- mai falsificare il record. Orario del TAP preservato, valori congelati al tocco.

**Regola permanente:** in ratifica si sottopongono **solo opzioni clinicamente
sicure**. Le vie non sicure si citano unicamente come rationale scartato, a verbale.

**Fail-safe ereditato, non negoziabile:** assenza di informazione significa
**PROCEDERE**, mai sopprimere. Sopprimere una consegna perche un dato manca e M2.

---

## 2. LE CINQUE REGOLE CRITICHE

1. **Nessuna riga di codice prima della ratifica esplicita.** Se il prompt pone
   domande numerate, si risponde a tutte e si attende. Se il compito e complesso
   e non ci sono domande, si propone una struttura e si attende approvazione.
   **In Claude Code questa regola vale di piu, non di meno:** poter scrivere sul
   disco rende piu facile attraversare una ambiguita invece di aprirla.
2. **Su incongruenza, ambiguita o difetto di design: FERMARSI e segnalare.**
   Non inventare soluzioni autonome nemmeno se sembrano ovvie. Le fermate
   producono le decisioni migliori: verificato due volte a CS-4.26, ed entrambe
   hanno cambiato lesito.
3. **Ogni deviazione dalla Spec va motivata nel messaggio di commit che la
   introduce.** Nessuna deviazione silenziosa. La numerazione `s.6.NN` e
   STORICA: le deviazioni gia emesse conservano il numero, le nuove non lo
   prendono piu -- il registro che le contava e stato smontato.
4. **Al termine di ogni step, riepilogo strutturato:** cosa e stato fatto, cosa
   NON e stato fatto (deferito o fuori scope), quali deviazioni sono state
   introdotte. Poi si attende approvazione.
5. **Sessione dimensionata.** Se uno step richiede troppo per restare di
   qualita, proporre di chiudere e riprendere a contesto fresco.

---

## 3. FONTI DI VERITA, in ordine di precedenza

1. **Il codice e i test.** Cio che gira e la verita; tutto il resto lo descrive.
2. `STATO_CORRENTE.md` -- **tracciato e corto**: cosa ha fatto lultima sessione,
   la coda di rimedio, le decisioni che spettano a Roberto. Non porta contatori,
   non porta sentinel, non porta scadenze numeriche.
3. `PharmaTimer_Project_Spec_v1_18.md` -- dominio e algoritmi. **E la Spec
   corrente ed e tracciata.** Le versioni precedenti restano fuori dal repo.
4. `LESSONS.md` -- lezioni MANDATORY, tracciato. Non e contato da alcun gate.
5. **`git log` -- la storia.** `PharmaTimer_Changelog_Fase3.md` e archiviato in
   git e **CONGELATO**: si legge, non si scrive piu. Da qui la storia e il log.

Non esistono piu ne un arbitro macchina ne un registro di impegni con scadenze:
`session_state.env`, `impegni.tsv` e `cp0.expected` sono stati cancellati alla
sessione di smontaggio del gate, e il loro contenuto finale vive in git.

---

## 4. APERTURA

**`make check`, e nientaltro.** Il gate e uno solo e vale in apertura e in
chiusura. Non ci sono allineamenti da verificare, sentinel da contare o env da
leggere: erano l'apparato, e l'apparato non c'e piu.

`make check` esegue, in questo ordine: **lint** (ruff piu eslint, in modo
baseline), **test frontend** (vitest), **controllo DST** (i file
`*.dst.test.js` lanciati senza ora legale devono arrossare tutti: e un pin
visto rosso a ogni gate), **dipendenze** (`backend/venv` contro
`backend/requirements.lock`: ogni voce installata alla sua versione, gli
strumenti di sviluppo ammessi in piu), **test backend** (pytest, dietro la
guardia d'identita del server, `backend/tests/guardia_server.py`: la suite
parte solo sul MySQL di dev dello Studio o sul contenitore della CI, e su
ogni altro server si ferma in rosso prima di toccare il DB), **mutazioni**
(ogni riga della tabella del banco muta il prodotto su una copia fuori
dall'albero e deve far arrossare i test che nomina: sezione 6),
**inventario** (le diciannove voci),
**tetto dello STATO** (righe e caratteri per riga di `STATO_CORRENTE.md`
entro i tetti di `scripts/audit/tetto_stato.py`: giudica, a differenza del
contatore, e per questo e un blocco a parte),
**contatore dello STATO** (voci aperte e chiuse per sezione, appese a
`docs/serie-stato.tsv` solo a conteggio cambiato: registra, non giudica), e
**albero** (`TREE` e `AHEAD` letti da git vivo).

**Norma della voce nello STATO.** Una voce di `STATO_CORRENTE.md` e SOLO una
riga che porta `[aperta]` o `[chiusa]` subito dopo il marcatore di lista
(`- `, `12. `) o dopo la prima cella di una riga di tabella; la sua sezione e
l'ultima intestazione `##` o `###` sopra. Il tag e binario: cio che non e
chiuso per intero e `[aperta]`, la sfumatura resta in prosa, il verbale non
porta tag. Una voce chiusa esce dallo STATO ed e una riga di
`docs/chiuse-stato.tsv`, con la sua sezione nel primo campo: il contatore
somma per sezione le voci dello STATO e quelle righe, e cosi la serie resta
cumulativa. Il portatore della norma e `scripts/audit/contatore_stato.py`, che
arrossa solo sulla propria autoprova. La serie registra i cambiamenti dello
STATO, non le esecuzioni del gate: la riga nuova entra nel commit che cambia
lo STATO, e in prepush e ci non si scrive.

**Se e verde si lavora. Se e rosso si legge quale blocco lo ha fatto arrossare
e si decide, prima di qualunque lavoro di scopo.**

Poi si legge `STATO_CORRENTE.md`, che e corto e dice cosa e successo per ultimo.

**Sotto Claude Code il gate E interamente eseguibile**, da quando
`.claude/settings.local.json` porta `sandbox.network` con `allowLocalBinding` e
`allowUnixSockets`. Prima non lo era: il sandbox negava il loopback con EPERM su
socket e su TCP, e `test-backend` arrossava per ambiente e non per mondo.
Il **Mini resta fuori per la tailnet, non per il loopback**: `allowLocalBinding`
apre il loopback, quindi `make prod-check` e `make g21`, che toccano la
tailnet, restano da eseguire dal Terminale; ma una porta di loopback inoltrata
al Mini, come la 3307 di SF Tunnel, il sandbox la raggiunge come le altre.
E dedotto per analogia con la misura del 2026-10-24, non misurato a 3307
aperta. Contro i test c'e la guardia d'identita del server, scritta sopra.

Resta vero che `make check` non puo essere verde PRIMA di un commit: il blocco
`albero` misura `TREE` da git vivo e lo albero e sporco per costruzione finche
il commit non esiste. Prima del commit si pretendono verdi tutti gli altri
blocchi, e rosso il solo `albero` su `TREE`. Dopo commit e push il gate NON si
rilancia: lo hook di pre-push ha appena eseguito `make check-prepush` sullo
stesso commit. Si leggono con git `TREE` e `AHEAD` (`git status --porcelain`
vuoto, `git rev-list --count @{u}..HEAD` a zero), poi l'esito della CI.

---

## 5. DISCIPLINA DI MISURA

Sono le regole che questo progetto ha pagato per imparare. Si applicano sempre.

- **Una sede si trova per CONTENUTO, mai per numero di riga.** I numeri di riga
  citati nel Changelog archiviato e nello STATO invecchiano a ogni commit.
- **Una riga restituita da `grep` non e una misura del suo significato.** Un token
  dentro un commento non e luso di quel token. Contare occorrenze non e misurare
  un ruolo.
- **Una asserzione negativa (*non esiste*) o di esaustivita (*sono tre*) ha per
  perimetro quello della sonda, non quello del repo.**
- **Una sonda dichiara PRIMA i due esiti che distingue.** Se un esito e
  compatibile con entrambe le ipotesi, non e una misura.
- **Un atteso derivato dalla stessa sorgente che il gate deve verificare non e un
  gate, e una tautologia.** Se un gate e tautologico, lo si DICHIARA tale e lo si
  priva del potere di abortire; non lo si spaccia per misura.
- **Un rilievo dedotto senza sonda non e un difetto finche una sonda non lo
  esercita.** Vale nei due sensi.
- **Prima di usare la parola *nuovo*:** sonda di duplicazione sul Changelog
  archiviato, sullo STATO e su `git log`, con almeno DUE chiavi indipendenti. Un
  rilievo gia censito si presenta come RICONFERMA, isolando il solo elemento nuovo.
- **Prima di comporre le opzioni di una ratifica su materia gia normata:** si
  dumpa LA FONTE che la norma -- sezione di Spec, sorgente, testo della
  deviazione, ratifica precedente, riga di TSV -- e mai un suo indice.
- **Un invariante corretto su un percorso va verificato su TUTTI i percorsi che
  quella causa tocca.** Correggerne uno solo e il difetto ricorrente numero uno.

---

## 6. COLLAUDO -- un pin verde non e un pin efficace

**Prima di considerare fatto un pin o un gate, si MUTA il codice che dovrebbe
proteggere e si PRETENDE il rosso.** Un gate mai visto rosso non e una guardia:
e una decorazione.

- Ogni gate deve essere visto rosso almeno una volta e **nominato** nel proprio
  messaggio. I gate irraggiungibili per costruzione si **dichiarano**, non si
  tacciono.
- **Una mutazione che muove piu di una variabile intercetta ma non isola.**
- **Ogni cancello si pinna nei DUE versi.** Un pin del solo verso restrittivo e
  soddisfatto anche da un meccanismo sempre chiuso, che e M2 a sua volta.
- Lo strumento di collaudo va verificato prima di fidarsene: una harness rotta
  maschera i gate e li fa sembrare efficaci.

**Il collaudo per mutazione di un pin nuovo non si fa piu sul posto: si scrive
come riga della tabella di `scripts/audit/mutazioni.py`, nel commit che
introduce il pin.** Una mutazione fatta sul posto, se interrotta, lascia codice
mutato nell'albero da cui il deploy sincronizza, e il ripristino puo cancellare
modifiche non committate. La riga dichiara la sede per CONTENUTO -- un'ancora
che compare una volta sola, poi il testo da mutare -- la sostituzione, i test
che devono arrossare e l'invariante che il pin protegge.

Il blocco `mutazioni` di `make check` esegue ogni riga a ogni gate, su una copia
dell'albero di lavoro fuori dal repo: file veri e suite vera, niente sagome
ricostruite. Pretende il rosso dei test nominati e arrossa se uno resta verde,
se la sede non si trova piu o se un test atteso non esiste. A ogni esecuzione
verifica anche se stesso: una mutazione dentro un commento non deve mordere, e
un'ancora inesistente deve arrossare. Se un cambio di codice sposta una sede, la
riga si aggiorna nello stesso commit.

Il portatore e il blocco, e copre le sole righe scritte: che un pin nuovo abbia
la sua riga non lo misura nessun gate.

---

## 7. VIETATI ATTIVI

Non modificare, per nessun motivo, senza una ratifica esplicita che sciolga il
vincolo:

- `src/data/repository/apiClient.js` -- LETTURA libera.
- `src/data/repository/ApiRepository.js` -- LETTURA libera.
- `vite.config.js` -- LOCKED. La decisione 14 A ne ha sbloccata una riga sola,
  `workbox.importScripts`.
- `backend/tests/test_invariante_coppia.py`: i marcatori `xfail` NON si tolgono
  se non **insieme** al fix della sede corrispondente. `SC-8` non diventa mai
  `xfail`. Il nome `test_n3_stato_destinazione_non_controllato` e STORICO e non
  si rinomina.
- `src/data/repository/WP6.probe.test.js` :234 va lasciato stare.
- **Vincolo append-only:** `OUTBOX_OPS`, `PARK_REASONS` e la lista `CLAUSOLE`
  non perdono e non riciclano mai un valore.
- `PharmaTimer_Changelog_Fase3.md` e **CONGELATO**: archiviato in git e mai piu
  scritto, nemmeno in append. Una riga sbagliata resta: e un archivio, e
  riscriverlo e M3 applicato al record. Le rettifiche vivono nel commit che le
  misura.
- **Riscrivere una citazione storica e M3 applicato al record.** Vale per hash di
  commit, numeri di sessione e valori dichiarati in voci passate.
- **Cio che nell'app si vede e si tocca**, finche Roberto non ha ratificato i
  requisiti della UI (voce 12 dello STATO). Sola eccezione: una correzione
  urgente decisa da lui. Decisione 4 del 2026-12-28.

---

## 8. CHIUSURA

**Tre atti, in questo ordine, e nientaltro.**

1. **`make check` verde.** Se non lo e, la sessione non chiude: si dice cosa e
   rosso e perche.
2. **`git commit` e `git push`.** Comandi git normali. Non esiste piu un
   involucro con pre-gate: latomicita la garantisce chi compone il commit. Dopo
   il push `TREE` e `AHEAD` si leggono con git e si legge l'esito della CI,
   senza rilanciare il gate, che lo hook di pre-push ha appena eseguito
   (sezione 4).
3. **`STATO_CORRENTE.md` riscritto**, corto: cosa ha fatto questa sessione, cosa
   resta in coda, cosa spetta a Roberto decidere. E tracciato, quindi entra nel
   commit come qualunque altro file.

**Non esiste piu la GAMMA.** Niente backup rituali di file ignorati, niente dieci
gate, niente sentinel su due righe, niente rassegna di impegni, niente
`cp0.expected` da riscrivere, niente ordinali di sessione e niente nomi di
sessione. **Niente ricarico in KB:** i file si leggono dal disco e sono correnti
per costruzione.

**Prima di un deploy, e solo allora: `make prod-check`.** Tocca il Mini via rete,
asserisce che il servizio risponde, che **`make g21`** e verde -- cioe che il
livello di migrazione applicato in produzione non e sotto quello che il codice
richiede -- e che il venv del Mini porta `backend/requirements.lock` voce per
voce. Asserisce anche, con `scripts/audit/servizi_mini.py`, che i LaunchAgent
del deploy sono caricati, quello con KeepAlive in esecuzione e la passata
senza un'uscita diversa da 0, e che il battito della passata e `ok` e non piu
vecchio di 5 minuti. Della riga `MONITOR_URL` nel `.env.dev` del Mini conta le
righe senza leggerne il valore: se manca e INFO, se e doppia o non https e
ROSSO. Il resto lo stampa come `INFO` e dice che e INFO.

**Ordine vincolante di schieramento: migrazione PRIMA, codice DOPO.**

---

## 9. AMBIENTE

- Repo: `~/Sviluppo/pharmatimer`, branch `fase-3-backend`. macOS, zsh.
- **PERIMETRO DEL DISCO.** Ogni file utile a PharmaTimer sta nel ramo
  `~/Sviluppo/pharmatimer`. **NON accedere a
  `~/Sviluppo/pharmatimer-archive`**: e la versione precedente, NON e un repo
  git e NON ha alcun backup, quindi un errore la distrugge in via definitiva.
  Ne agli altri progetti sotto `~/Sviluppo` -- StockFusion,
  marketdata-service, Haarness. Non creare cartelle fuori dal repo senza
  avere verificato che il nome sia libero e senza avere chiesto a Roberto.
- Backend venv in `backend/venv/`, NON in `.venv/`. **Non si attiva: si invoca
  per percorso esplicito** -- `venv/bin/python` da `backend/` -- perche una
  attivazione non sopravvive fra due comandi (stessa proprieta della umask,
  sezione 11).
- MySQL Studio: `/usr/local/mysql/bin/mysql --defaults-file="$HOME/.my.cnf"` (con lo UGUALE).
- MySQL Mini: `/opt/homebrew/bin/mysql --defaults-file=/Users/marketreader/.my-pharmatimer.cnf`, via `ssh mini`.
- Output MySQL **sempre** via redirect su file piu `cat`, mai in pipe a `grep`.
- Su macOS: `md5 -q` sta in `/sbin`; `sed -i ''` e forma BSD.
- DB distinti: `pharmatimer_dev` e `pharmatimer_test`. Il `conftest` punta a
  `DB_NAME_TEST` e fa TRUNCATE autouse: **non tocca dev**.
- pytest: `backend/tests/__init__.py` ESISTE, quindi `tests` e un package e gli
  import fra file di test vanno in forma relativa.
- `grep -r` esclude sempre `node_modules`, `venv`, `__pycache__` e `*.bak*`.
- Backup e file transitori in `/tmp`, **mai** in `scripts/`: un untracked non
  ignorato in directory tracciata produce DRIFT.
  Sotto Claude Code il sandbox nega `mkdir` in `/tmp` nudo (misurato,
  `Operation not permitted`): i file di lavoro e i backup vanno in `$TMPDIR`.
  Non e un ripiego -- e per utente e isolato, coerente con la lezione #66
  sulle permission. La prescrizione `/tmp` nasce dal regime in cui i comandi
  erano lanciati a mano dal Terminale.

---

## 10. RATIFICA -- come si chiede una decisione

Una domanda alla volta. Opzione consigliata **per prima**, con il movente
esplicito. Roberto risponde con una lettera.

Ogni ratifica porta la **scheda a quattro campi**:
**(a)** FONTE misurata, con path e righe;
**(b)** PERIMETRO;
**(c)** SEDI toccate, enumerate;
**(d)** cosa lo atto NON tocca.

Se Roberto delega (*decidi tu*), si procede sui default consigliati e lo si
registra a verbale.

Separare sempre le azioni **tue** (Roberto) da quelle **mie** (Claude).

---

## 11. COMANDI

**Sotto Claude Code ogni comando si lancia come sta negli allow del file della
sessione, uno per volta e un file per comando:** due `shasum` su due file sono
due comandi. Niente comandi composti (`&&`, `;`, `|`) e niente redirezioni:
non sono negli allow, e ciascuno diventa una richiesta di permesso. Niente
sostituzioni di processo: il sandbox le nega (`/dev/fd/12: Operation not
permitted`, misurato il 2026-11-07). Un confronto fra due file, o fra due
tratti dello stesso file, si fa leggendoli col tool Read, non con `diff` o
`sed` dalla shell.

**Precondizione a ogni suite: `umask 022` nella STESSA invocazione che lancia
la suite** (lezione #66). Ogni comando apre una shell nuova, quindi una umask
impostata in un comando precedente NON sopravvive. Sotto Claude Code le suite
si lanciano coi target del Makefile, che la impostano da se nella stessa
invocazione: le ricette di `test-frontend` e `test-backend`, e `os.umask` in
`scripts/audit/controllo_dst.py` e `scripts/audit/mutazioni.py`. Dal
Terminale si scrive `umask 022 && npx vitest run`, mai due comandi separati.
Con umask diversa vitest riporta N unhandled errors con 0 test eseguiti e
pytest da `PermissionError` dentro `$TMPDIR`: il guasto e di ambiente, non di
codice.

**Il gate e `make check`**, e vale in apertura e in chiusura (sezioni 4 e 8).
Esegue lint, test frontend, controllo DST, dipendenze, test backend,
mutazioni, inventario, tetto e contatore dello STATO e albero, e stampa un
verdetto unico. **Prima di un deploy, e solo allora, `make prod-check`**, che tocca il
Mini e include `make g21`, il confronto del venv del Mini con il lock, i
LaunchAgent, il battito della passata e la riga del monitor (sezione 8).

Sotto Claude Code il gate gira per intero: la precondizione di
`test-backend`, che e la guardia d'identita del server, passa perche il
sandbox ammette il loopback e il server e il MySQL di dev. Cio che resta fuori
e la tailnet, quindi `make prod-check` e `make g21`; non ne resta fuori una
porta di loopback inoltrata al Mini (sezione 4). La configurazione che lo
permette sta in `.claude/settings.local.json`, non e tracciata, e va rimessa a
mano su una macchina nuova.

Frontend, dalla root:

- `npm run dev` -- Vite su :5173, proxy `/api` verso `http://localhost:8000`.
- `npm run build` -- statico in `dist/`, base `/pharmatimer/` (GitHub Pages).
- `npm run build:mini` -- `dist-mini/`, base `/`, piu
  `scripts/fix-mini-pwa-base.mjs`.
- `npm test` -- vitest in WATCH. Per un run singolo: `npx vitest run`, che e
  la forma usata da `make test-frontend`.
- Un file solo: `npx vitest run src/domain/recalc.test.js`.
- Un test solo: `npx vitest run src/domain/recalc.test.js -t "<nome>"`.

Backend, da `backend/`:

- `venv/bin/python -m pytest -q` -- forma usata da `make test-backend`.
- Un file: `venv/bin/python -m pytest tests/test_farmaci_crud.py -q`.
- Un test: aggiungere `-k "<espressione>"`.
- Server dev:
  `venv/bin/uvicorn pharmatimer_api.app:app --host 127.0.0.1 --port 8000`.
- Config da `backend/.env.dev` via pydantic-settings. `DB_NAME` e obbligatorio
  e senza default; le credenziali sono o `DB_DEFAULTS_FILE`, o `DB_USER` piu
  `DB_PASSWORD`, e un validator cross-field pretende una delle due vie.

Dipendenze del backend, dalla radice:

- `backend/requirements.lock` e la sola fonte delle versioni di esercizio,
  transitive comprese, con lo sha256 di ogni artefatto. Non si scrive a mano:
  `scripts/genera-lock.py` lo rigenera dal report di una risoluzione di pip.
- `bash deploy/installa-dal-lock.sh backend/venv backend` installa il venv dal
  lock: modalita hash, senza cache, senza risoluzione, senza isolamento di
  build. Lo stesso script installa il Mini; `--dev` aggiunge gli strumenti di
  sviluppo. L'installazione tocca PyPI, quindi si lancia dal Terminale.

Config di test:

- `vitest.config.js` e la fonte: jsdom di default, `setupFiles`
  `src/test/setup.js`, `globals: false`, include `src/**/*.{test,spec}.*`.
  Un test DOM-free porta `// @vitest-environment node` in PRIMA riga.
- `vite.config.js` porta un blocco `test:` residuo con `globals: true` che
  NON e in vigore: `vitest.config.js` lo sovrascrive. Il file e LOCKED
  (sezione 7), quindi il residuo resta; non se ne deduca il contratto.

La root del repo contiene decine di `patch_*.py`, `apply_*.py` e `*.bak*`:
sono one-shot storici, tutti IGNORED. Non sono la toolchain e non si imitano.

---

## 12. ARCHITETTURA

Frontend React 18 piu Vite, PWA via vite-plugin-pwa
(`registerType: "prompt"`).

Il perno e la **catena repository**, in `src/data/repository/`:

- `IRepository.js` -- contratto in soli JSDoc; le typedef rispecchiano la
  sezione 3 della Spec, con nomi di campo in italiano.
- `LocalRepository.js` -- Dexie/IndexedDB. Schema in `src/data/db.js`,
  `DB_VERSION 5`.
- `ApiRepository.js` -- FastAPI via `apiClient.js`. Per composizione tiene un
  LocalRepository come delegate per profili e impostazioni.
- `ApiRepositoryElenchi.js` -- estende ApiRepository, che e bloccato, e ne rifa
  le sole quattro letture di elenchi: un 2xx che non si legge vale come il Mini
  che non risponde, `DB_UNAVAILABLE`, mai come un elenco vuoto (causa 6,
  2027-01-01). Tutto il resto e ereditato, e passa da quelle.
- `salvaFarmacoMini.js` -- un farmaco coi suoi orari in UNA richiesta, che il
  Mini scrive tutto o niente (causa 4, 2026-12-31). Sta accanto ad
  ApiRepository, che e bloccato, e ne usa le conversioni senza cambiarle. Lo
  chiama solo `SyncRepository.salvaFarmaco`, che ne fa tre esiti: salvato, non
  salvato, non si sa.
- `SyncRepository.js` -- guardia della via di LETTURA sul percorso API
  (CS-3, Spec 14.4). Le tre letture server-backed rinfrescano lo specchio
  locale; su `DB_UNAVAILABLE` cadono sullo specchio SENZA alzare la
  freschezza, perche la staleness e parte del dato; ogni altro codice
  PROPAGA. Tiene il latch `_unreachable` e, da S2a, la registrazione IN
  LINEA (`upsertLogsBatch`: niente in coda e niente mandato dopo da solo,
  attesa W, rilettura della dose e sonda esterna dopo un fallimento, esito
  per dose classificato in `src/domain/esitoRegistrazione.js`). La coda
  vecchia porta solo gli elementi rimasti, che partono su tocco
  (`inviaRimasta`). Composizione e NON ereditarieta: `getAllOrari` e
  `getLogByRange` di ApiRepository fanno fan-out su `this.getFarmaci()`, e
  un override ereditato raddoppierebbe la scrittura sullo specchio.
- `index.js` -- factory a istanza unica, valutata UNA VOLTA SOLA, nessun
  hot-swap. `shouldUseApiRepo()` e la fonte unica: `VITE_USE_API === "1"` a
  build, oppure `localStorage['pharmatimer.useApiRepo'] === "1"` con reload.
  Flag spento: LocalRepository nudo. Flag acceso:
  `SyncRepository(ApiRepositoryElenchi(local), local)`, con UNA sola
  LocalRepository condivisa fra delegate e specchio.

Dominio puro, `src/domain/`: `planBuilder` (piano multi-giorno), `recalc`
(transizioni presa / saltata / sospesa / recupero / ripristino),
`orarioResolver` (offset dagli ancoraggi del profilo), `outboxSplitter`
(`OUTBOX_OPS` e `PARK_REASONS`, append-only per sezione 7). Zero I/O.

Un cambio di orari o di profilo passa da `cambioOrario` (2026-12-31): quali dosi
vanno alla nuova ora, quali restano alla vecchia, quali spariscono. I giorni che
non seguono ancora gli orari li ricorda `src/data/repository/oreTenuteStore.js`,
in `localStorage`, con la firma degli orari a cui valgono (`firmaOrari`); si
scrivono prima dell'invio, e il piano li legge in una sede sola, `costruisciPiano`
di `src/state/actions.js`. `schedaFarmaco` dice che cosa manca alla scheda del
farmaco per salvarla.

Che cosa il telefono sa di ogni dose lo tiene `src/domain/registro.js` (2027-01-01,
causa 5): una riga per dose, col momento in cui e stata chiesta o confermata. Una
lettura non copre un gesto piu nuovo di lei, un gesto che non riesce toglie solo le
sue righe, e la copia non copre mai il Mini. Ne tengono uno `actions.js`, che ne
disegna ogni piano (`schermo`), e `SyncRepository`, che ne scrive la copia e sa di
piu: quello che ha sentito dal Mini per la sola copia lo da con `noto`. Un esito se
ne va solo dopo che il piano mostra la sua dose com'e sul Mini: `chiudiEsiti` di
`actions.js`, e il ramo del fallimento di `applyHelper.js`.

Stato, `src/state/`: reducer puro piu thunk. `actions.js` orchestra lo I/O
sul repo e le transizioni via dispatch, mentre il dominio resta puro.
`AppContext.jsx` possiede il reducer e un solo `setInterval(TICK_INTERVAL_MS)`
che serve tick, rollover di giornata e reschedule delle notifiche; lo stesso
handler gira su `visibilitychange` per riallineare al rientro da background. Un
secondo intervallo, `RILETTURA_ELENCO_MS`, vive solo finche non si sa come e
finito un salvataggio (2026-12-31).

Backend, `backend/pharmatimer_api/`: FastAPI, MySQL nativo con
mysql-connector-python in pool, NESSUN ORM. Router per farmaci, orari,
log_assunzioni, utenti, permessi, health; `RepositoryError` mappato a
exception handler. Multi-tenant con permessi caregiver; pilota id=2.
`backend/tests/conftest.py` punta a `DB_NAME_TEST` e fa TRUNCATE autouse in
ordine FK-safe: non tocca mai `pharmatimer_dev`.

---

## 13. CONVENZIONE DI CARTELLE

Derivata dalla struttura viva e verificata con sonda, non imposta a priori.
Dice dove mettere il PROSSIMO file; cio che non la rispetta si dichiara qui.

- Cartelle di radice tracciate: `src/`, `backend/`, `scripts/`, `deploy/`,
  `docs/`, `public/`, e `.github/` per il solo workflow del gate. Non se ne
  aprono altre senza ratifica.
- `src/domain/` e `src/utils/` sono PURI. Verificato: zero React, zero Dexie,
  zero rete.
- `src/data/` e la SOLA sede che tocca IndexedDB o la rete, e la catena
  repository vive in `src/data/repository/`. Verificato: fuori di li il nome
  `apiClient` compare soltanto dentro commenti.
- `src/state/` possiede reducer e thunk; `src/hooks/` e `src/services/` stanno
  fra stato e piattaforma. Verificato: nessuno dei tre importa da `components/`.
- `src/components/<vista>/`, una cartella per vista -- `auth`, `config`,
  `cronologia`, `oggi`, `onboarding` -- piu `shared/` per cio che due viste
  usano davvero. Un componente usato da una sola vista sta nella sua vista.
- Il test sta ACCANTO al file che prova, stesso nome piu `.test.js` o
  `.test.jsx`. `src/test/` porta solo setup, finti condivisi e i pin di suite.
- Eccezione dichiarata: i pin degli script di gate e di deploy stanno in
  `backend/tests/` e non accanto allo script, perche il banco delle mutazioni
  lancia solo pytest e vitest: `test_g21_livello.py` per `inventario.py`,
  `test_dipendenze.py` per `dipendenze.py`, `test_servizi_mini.py` per
  `servizi_mini.py`, `test_stato_agenti.py` per `deploy/stato_agenti.py`, e
  `test_riavvia_agenti.py` per `deploy/riavvia_agenti.py`.
- Eccezione dichiarata, fermo visibile, parte 2 del 2026-11-13 e parte 1 del
  2026-11-14: `deploy/stato_agenti.py` e `deploy/riavvia_agenti.py` sono i
  soli moduli Python di `deploy/`. Il primo e la sede unica della lettura di
  `launchctl print`, che prod-check e il riavvio usano; il secondo e il
  riavvio dei LaunchAgent al passo 6 di `deploy-mini.sh`. Stanno li perche
  `deploy/` arriva sul Mini e `scripts/` no.
- `backend/pharmatimer_api/` ha un solo strato: **il SQL sta nel router**.
  Le due impalcature vuote `repository/` e `services/`, che portavano il solo
  `__init__.py` e che nessuno importava, sono state rimosse alla sessione di
  rimedio: non si ricreano se non insieme al codice che le abita.
- Eccezione dichiarata, D1 A del 2026-09-30: il SQL della passata del canale
  Web Push sta in `backend/pharmatimer_api/pianificatore.py`, che non e HTTP
  e gira come processo a se sotto il suo LaunchAgent. E la seconda e ultima
  sede del SQL; sta dentro `pharmatimer_api` perche il livello che g21
  confronta col Mini veda le tabelle che nomina.
- Eccezione dichiarata, decisione 14 A del 2026-10-01: il gestore del push del
  service worker sta in `public/sw-push.js`, perche il `sw.js` generato lo
  carica con `importScripts` da accanto a se. Il suo test sta in
  `src/pwa/sw-push.test.js` e non accanto, perche `public/` si copia in `dist/`
  e vitest legge solo `src/`.
- Eccezione dichiarata, decisione 31 A del 2026-10-01: lo stesso worker legge
  IndexedDB fuori da `src/data/`, in sola lettura: la riga del taccuino della
  dose che sta per mostrare e, da S2a (punto 1 A del 2026-12-20), la chiave
  `esiti_registrazione` di `impostazioni_app`. Non crea, non aggiorna e non
  scrive il database; lo schema che legge lo tiene il suo test contro `db.js`.
- `backend/db/migrations/` e append-only: un file per migrazione, mai riscritto.
- Una cartella che resta senza file si rimuove nello stesso commit che la svuota.
