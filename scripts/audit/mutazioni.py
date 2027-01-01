#!/usr/bin/env python3
"""PharmaTimer -- collaudo per mutazione dei pin M1, M2 e M3 (`make mutazioni`).

Uso:  backend/venv/bin/python scripts/audit/mutazioni.py [--compatto]
      --compatto  il solo esito quando e verde, il dettaglio quando e rosso:
                  e la forma di make check.

Un pin verde non e un pin efficace (CLAUDE.md sezione 6). Per ogni riga della
tabella MUTAZIONI il blocco muta il codice che la riga nomina -- di prodotto, o
di un gate come il calcolo del livello di g21 --, lancia i file di test
veri e pretende il rosso dei test che la riga nomina. Il collaudo che prima si
faceva a mano e si dichiarava nei corpi di commit qui si misura a ogni gate.

NON TOCCA MAI L'ALBERO DI LAVORO. Le mutazioni si fanno su copie dell'albero
di lavoro -- file tracciati piu non tracciati non ignorati, cioe cio che si
sta per committare -- in una cartella temporanea, rimossa in uscita anche su
interruzione. node_modules e backend/.env.dev entrano nelle copie per link:
vitest gira con --no-cache, e il banco rifiuta di scrivere un file la cui
realpath esce dalla copia. Nessun gancio nel codice di prodotto: la mutazione
e una sostituzione di testo nella copia.

LA SEDE SI TROVA PER CONTENUTO: un'ancora che compare UNA volta sola nel file,
poi la prima occorrenza del testo da mutare dopo l'ancora. Ancora assente o
ripetuta, testo assente: ROSSO, mai saltato.

IL DB DI TEST. pytest nella copia legge backend/.env.dev relativo alla propria
cartella (config.py), e .env.dev e ignorato, quindi non viene copiato: entra
per link. Prima di ogni pytest il banco confronta la risoluzione della copia
con quella di backend/ dell'albero, cioe con quella di test-backend, e
pretende DB_NAME_TEST diverso da DB_NAME. Senza link la config non si risolve
e pytest si ferma alla raccolta, prima di ogni TRUNCATE. Ogni pytest della
copia passa poi dalla guardia d'identita del server di conftest.py (STATO
voce 7): su un server non ammesso si ferma senza rapporto, e qui e HARNESS.

Esiti che distingue, dichiarati prima della misura:
  VERDE  la harness e verificata e ogni riga MORDE: ogni test atteso e rosso
         sotto la sua mutazione. I rossi fuori attesa si stampano come INFO.
  ROSSO  NON MORDE: un test atteso resta verde, il pin non protegge la sede;
         BERSAGLIO: la sede non si trova piu per contenuto;
         HARNESS: baseline non verde, test atteso assente o ambiguo, DB di
         test della copia diverso da quello di test-backend, backend importato
         fuori dalla copia, rapporto illeggibile, ripristino non identico, o
         autoprova tradita.

AUTOPROVA, a ogni esecuzione: una mutazione dentro un commento deve dare NON
MORDE sia su pytest sia su vitest -- una harness che vedesse rosso ovunque
renderebbe verde ogni riga -- e un'ancora inesistente deve dare BERSAGLIO.

pytest gira in SERIE: il DB di test e condiviso e conftest.py fa TRUNCATE
autouse. vitest gira su piu copie in parallelo, in concorrenza con pytest.

Uscita 0 se VERDE, 1 altrimenti.
"""
from __future__ import annotations

import concurrent.futures as cf
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import xml.etree.ElementTree as ET

RADICE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
COPIE_VITEST = 4
TIMEOUT_S = 300

LA = "backend/pharmatimer_api/routers/log_assunzioni.py"
SR = "src/data/repository/SyncRepository.js"
AH = "src/state/applyHelper.js"
SPLIT = "src/domain/outboxSplitter.js"
# pytest: percorsi relativi a backend/. vitest: relativi alla radice.
T_IM = "tests/test_intervallo_minimo.py"
T_RM = "tests/test_recupero_minimo.py"
T_CO = "tests/test_invariante_coppia.py"
T_SRIM = "src/data/repository/SyncRepository.intervalloMinimo.test.js"
T_SR = "src/data/repository/SyncRepository.test.js"
T_CT = "src/data/repository/ApiRepository.contratto.test.js"
T_OS = "src/domain/outboxSplitter.test.js"
T_AG = "src/state/applyHelper.opguard.test.js"
T_AS = "src/utils/avvisoScheda.test.js"
V7 = "backend/db/migrations/v07_push.sql"
T_V7 = "tests/test_v07_schema.py"
INV = "scripts/audit/inventario.py"
T_G21 = "tests/test_g21_livello.py"
DIP = "scripts/audit/dipendenze.py"
T_DIP = "tests/test_dipendenze.py"
CAN = "backend/pharmatimer_api/canale.py"
CFG = "backend/pharmatimer_api/config.py"
PU = "backend/pharmatimer_api/routers/push.py"
MPU = "backend/pharmatimer_api/models/promemoria.py"
T_CAN = "tests/test_canale.py"
T_CFG = "tests/test_config_validator.py"
T_PST = "tests/test_push_stato.py"
T_PIS = "tests/test_push_iscrizione.py"
T_PCA = "tests/test_push_calendario.py"
TRA = "backend/pharmatimer_api/invio.py"
T_TRA = "tests/test_invio.py"
PIAN = "backend/pharmatimer_api/pianificatore.py"
T_PIAN = "tests/test_pianificatore.py"
SW = "public/sw-push.js"
T_SW = "src/pwa/sw-push.test.js"
# Client del canale, passo 2: iscrizione e rinnovo.
CPU = "src/services/canalePush.js"
T_CPU = "src/services/canalePush.test.js"
UNO = "src/hooks/useNotifications.js"
T_UNO = "src/hooks/useNotifications.test.jsx"
NOTI = "src/services/notifications.js"
T_TOC = "src/services/notifications.tocco.test.js"
ACX = "src/state/AppContext.jsx"
T_ACX = "src/state/AppContext.test.jsx"
ACT = "src/state/actions.js"
T_ACAN = "src/state/actions.canale.test.js"
RCAN = "src/data/repository/canale.js"
T_RCAN = "src/data/repository/canale.test.js"
T_NOTI = "src/services/notifications.test.js"
T_ACR = "src/state/AppContext.riarmo.test.jsx"
# Client del canale, passo 3: il pubblicatore e il testo della dose.
PUB = "src/domain/pubblicatore.js"
T_PUB = "src/domain/pubblicatore.test.js"
PRO = "src/domain/promemoria.js"
T_PRO = "src/domain/promemoria.test.js"
# Client del canale, passo 4: lo stato del canale, la riga di Oggi, Impostazioni.
STC = "src/domain/statoCanale.js"
T_STC = "src/domain/statoCanale.test.js"
TES = "src/utils/testi.js"
T_TES = "src/utils/testi.canale.test.js"
RIGA = "src/components/shared/RigaCanale.jsx"
T_RIGA = "src/components/shared/RigaCanale.test.jsx"
IMP = "src/components/config/ImpostazioniTab.jsx"
T_IMP = "src/components/config/ImpostazioniTab.canale.test.jsx"
OGGI = "src/components/oggi/OggiView.jsx"
T_OGGI = "src/components/oggi/OggiView.canale.test.jsx"
T_IMPT = "src/components/config/ImpostazioniTab.test.jsx"
# PUT farmaci: l esistenza si legge dalla SELECT con scope, non da rowcount.
FA = "backend/pharmatimer_api/routers/farmaci.py"
T_FC = "tests/test_farmaci_crud.py"
# S2a, la registrazione col Mini irraggiungibile: decisioni 1, 2, 3 e 11, e
# le scelte e i punti del 2026-12-20.
ESR = "src/domain/esitoRegistrazione.js"
T_ESR = "src/domain/esitoRegistrazione.test.js"
T_AHE = "src/state/applyHelper.esiti.test.js"
T_DRA = "src/state/actions.drain.test.js"
T_DCE = "src/components/oggi/DoseCard.esito.test.jsx"
T_OGE = "src/components/oggi/OggiView.esiti.test.jsx"
# La guardia d'identita del server nei test, STATO voce 7.
GUA = "backend/tests/guardia_server.py"
T_GUA = "tests/test_guardia_server.py"
# Il battito verso il monitor, decisione 1 del 2026-11-13.
MON = "backend/pharmatimer_api/monitor.py"
T_MON = "tests/test_monitor.py"
T_MONP = "tests/test_monitor_processo.py"
# I servizi del Mini in make prod-check, parte 2 del fermo visibile.
SA = "deploy/stato_agenti.py"
T_SA = "tests/test_stato_agenti.py"
SM = "scripts/audit/servizi_mini.py"
T_SM = "tests/test_servizi_mini.py"
# Il riavvio dei LaunchAgent al deploy, parte 1 del fermo visibile.
RA = "deploy/riavvia_agenti.py"
T_RA = "tests/test_riavvia_agenti.py"
DM = "deploy/deploy-mini.sh"
# S2b: la condizione 5, la copia del telefono, gli esiti delle dosi uscite dal
# piano, la dose dopo dei farmaci a intervallo e i rilievi 1 e 6 di S2
# (decisioni del 12/11 e del 23/12, risposte a F1 e alla fermata 1 del 26/12).
DR = "src/domain/daRegistrare.js"
T_DR = "src/domain/daRegistrare.test.js"
RC = "src/domain/recalc.js"
T_RC = "src/domain/recalc.test.js"
PB = "src/domain/planBuilder.js"
UI = "src/utils/uiState.js"
T_UI = "src/utils/uiState.test.js"
SEL = "src/state/selectors.js"
T_SEL = "src/state/selectors.test.js"
CODA = "src/state/coda.js"
T_CODA = "src/state/coda.test.js"
T_ADR = "src/state/actions.daRegistrare.test.js"
T_ACP = "src/state/actions.correggiAPresa.test.js"
DC = "src/components/oggi/DoseCard.jsx"
T_DCR = "src/components/oggi/DoseCard.daRegistrare.test.jsx"
T_OGD = "src/components/oggi/OggiView.daRegistrare.test.jsx"
T_OGS = "src/components/oggi/OggiView.scroll.test.jsx"
FAS = "src/components/oggi/FasciaCopia.jsx"
OR = "src/components/oggi/modals/OrologioPresa.jsx"
T_OR = "src/components/oggi/modals/OrologioPresa.test.jsx"
ALT = "src/components/oggi/modals/AltroModal.jsx"
T_ALT = "src/components/oggi/modals/AltroModal.test.jsx"
SAL = "src/components/oggi/modals/SaltataModal.jsx"
T_SAL = "src/components/oggi/modals/SaltataModal.test.jsx"
AVS = "src/data/repository/avvisiStore.js"
T_AVS = "src/data/repository/avvisiStore.test.js"
T_LTU = "tests/test_log_transitions_undo.py"
# Registrare e annullare una dose, sessione del 2026-12-30: decisioni 1, 2, 3, 7,
# 8 e 10, scelta 1 A, modifiche da e a h, e la risposta alla fermata 1.
PDD = "src/domain/postoDellaDose.js"
T_PDD = "src/domain/postoDellaDose.test.js"
T_POS = "src/state/selectors.posto.test.js"
T_SQF = "src/state/selectors.sequenze.fisso.test.js"
T_MEZ = "src/state/actions.mezzanotte.test.js"
T_PRD = "src/state/actions.presaDichiarata.test.js"
T_OGP = "src/components/oggi/OggiView.posto.test.jsx"
T_OGK = "src/components/oggi/OggiView.tocchi.test.jsx"
T_DC = "src/components/oggi/DoseCard.test.jsx"
UM = "src/components/oggi/modals/UndoModal.jsx"
T_UM = "src/components/oggi/modals/UndoModal.test.jsx"
RIP = "src/hooks/useToccoRipetuto.js"
T_RIP = "src/hooks/useToccoRipetuto.test.jsx"
T_TXT = "src/utils/testi.test.js"
T_ESS = "src/data/repository/esitiStore.test.js"
# Farmaci e orari, sessione del 2026-12-31, parti 4.1 e 4.2: il secondo tocco sui
# tasti che aprono, e il farmaco salvato in un invio solo (causa 4, decisione 3).
EFP = "src/components/oggi/EsitiFuoriPiano.jsx"
RST = "src/components/oggi/RimasteSulTelefono.jsx"
MOO = "backend/pharmatimer_api/models/orario.py"
T_FS = "tests/test_farmaci_salvataggio.py"
SF = "src/data/repository/salvaFarmacoMini.js"
T_SF = "src/data/repository/salvaFarmacoMini.test.js"
T_SRF = "src/data/repository/SyncRepository.salvaFarmaco.test.js"
LR = "src/data/repository/LocalRepository.js"
T_LRF = "src/data/repository/LocalRepository.salvaFarmaco.test.js"
SLV = "src/domain/salvataggio.js"
T_SLV = "src/domain/salvataggio.test.js"
T_AFA = "src/state/actions.farmaci.test.js"
FT = "src/components/config/FarmaciTab.jsx"
T_FTS = "src/components/config/FarmaciTab.salva.test.jsx"
T_ACS = "src/state/AppContext.salvataggi.test.jsx"
CM = "src/components/shared/ConfirmModal.jsx"
# Farmaci e orari, seconda parte del 2026-12-31. La 4.3: cambiare orari o profilo
# (causa 7, decisioni 1 e 2, correzioni a-g e m della risposta a F1).
CAM = "src/domain/cambioOrario.js"
T_CAM = "src/domain/cambioOrario.test.js"
T_CAC = "src/domain/cambioOrario.caso.test.js"
T_CAD = "src/domain/cambioOrario.caso.date.test.js"
T_PB = "src/domain/planBuilder.test.js"
OTS = "src/data/repository/oreTenuteStore.js"
T_OTS = "src/data/repository/oreTenuteStore.test.js"
T_ACM = "src/state/actions.cambio.test.js"
FOG = "src/components/shared/FoglioOrariDiOggi.jsx"
T_FOG = "src/components/shared/FoglioOrariDiOggi.test.jsx"
PRT = "src/components/config/ProfiliTab.jsx"
T_PRT = "src/components/config/ProfiliTab.test.jsx"
T_OGV = "src/components/oggi/OggiView.empty.test.jsx"
APP = "src/App.jsx"
T_APP = "src/App.avvisogate.test.jsx"
# La 4.4 e la 4.5: la scheda del farmaco e le finestre (causa 14, decisioni 4, 5, 6,
# 8 e 9), e la riga in cima alla scheda nuova (decisione 1 della sera).
SCH = "src/domain/schedaFarmaco.js"
T_SCH = "src/domain/schedaFarmaco.test.js"
ORW = "src/components/config/OrarioRow.jsx"
T_FTC = "src/components/config/FarmaciTab.scheda.test.jsx"
T_FTT = "src/components/config/FarmaciTab.tempo.test.jsx"
OCR = "src/components/config/OccorrenzaRow.jsx"
MOD = "src/hooks/useModalA11y.js"
T_MOD = "src/hooks/useModalA11y.test.jsx"
T_RIC = "src/components/config/ImpostazioniTab.ricomincia.test.jsx"
# Quello che si vede e vero, sessione del 2027-01-01. La causa 6: una risposta del Mini
# che non si legge (decisioni 1 e 2).
ELE = "src/data/repository/ApiRepositoryElenchi.js"
T_ELE = "src/data/repository/ApiRepositoryElenchi.test.js"
T_ILL = "src/data/repository/SyncRepository.illeggibile.test.js"
IDX = "src/data/repository/index.js"
T_IDX = "src/data/repository/index.test.js"
T_OGI = "src/components/oggi/OggiView.illeggibile.test.jsx"
# La causa 10: un giorno senza dosi, e il riquadro che lo dice (decisione 3).
T_OGZ = "src/components/oggi/OggiView.giornoSenzaDosi.test.jsx"
# La causa 5, avvisi 15 e 6: una dose presa non torna col tasto PRESA.
REG = "src/domain/registro.js"
T_REG = "src/domain/registro.test.js"
T_GES = "src/state/actions.gesti.test.js"
T_COP = "src/data/repository/SyncRepository.copia.test.js"
T_OGC = "src/components/oggi/OggiView.presaCheResta.test.jsx"

# Il tocco del toggle (ratifica A del 2026-10-01): subscribe() primo atto del gesto.
SUBSCRIBE_NEL_GESTO = (
    "      promessa = p.registrazione.pushManager.subscribe({\n"
    "        userVisibleOnly: true,\n"
    "        applicationServerKey: p.chiave,\n"
    "      });"
)
SUBSCRIBE_DOPO_ATTESA = (
    "      promessa = Promise.resolve().then(() => p.registrazione.pushManager.subscribe({\n"
    "        userVisibleOnly: true,\n"
    "        applicationServerKey: p.chiave,\n"
    "      }));"
)

# Com'era fino al 2026-12-30, causa 1: registrare una dose segnava saltate le
# dosi prima dello stesso giorno, nel piano e verso il Mini.
SALTATE_DI_PRIMA = (
    "  const prima = (e) => STATI_DA_PRENDERE.includes(e.stato) && e.farmaco.id === target.farmaco.id\n"
    "    && e.dateStr === target.dateStr && e.orario.dose_numero < target.orario.dose_numero;\n"
    "  let p = planWithTarget.map((e) => (prima(e) ? { ...e, stato: 'saltata' } : e));\n"
    "  logWrites.unshift(...p.filter((e, i) => e !== planWithTarget[i]).map((e) => buildLogWrite(e)));\n"
)
# Com'era fino al 2026-12-30, causa 11: "annulla ultima" sceglieva la presa da
# se, per giorno della dose e poi per ora, senza il giorno della pillola.
ULTIMA_DI_PRIMA = (
    "onConfirm={() => actions.annullaAssunzione([...state.plan]\n"
    "            .filter((e) => e.stato === 'presa')\n"
    "            .sort((a, b) => (`${a.dateStr} ${a.ora_effettiva.slice(11)}`"
    " < `${b.dateStr} ${b.ora_effettiva.slice(11)}` ? -1 : 1))\n"
    "            .at(-1).key)}"
)

# Il segno della scheda senza il suo lucchetto: la riga che mette in fila due
# invii insieme non nasce prima di leggerla.
LUCCHETTO_DEL_SEGNO = (
    "    cur.execute(\n"
    "        \"INSERT INTO impostazioni_app (utente_id, chiave, valore) VALUES (%s, %s, NULL) \"\n"
    "        \"ON DUPLICATE KEY UPDATE valore = valore\",\n"
    "        (utente_id, chiave),\n"
    "    )\n"
)

# Il ramo scartato "materializzare le previste" (M3), scritto dentro la
# rilettura del log: una riga 'prevista' quando il log non ne ha.
MATERIALIZZA_PREVISTA = (
    "    riga = cur.fetchone()\n"
    "    if riga is None:\n"
    "        cur.execute(\"INSERT INTO log_assunzioni (utente_id, farmaco_id, data, \"\n"
    "                    \"dose_numero, ora_prevista, stato) VALUES (%s, %s, %s, %s, \"\n"
    "                    \"'08:00:00', 'prevista')\", (voce[\"utente_id\"], voce[\"farmaco_id\"],\n"
    "                    voce[\"data\"], voce[\"dose_numero\"]))\n"
)

GUARDIA_VERBO = (
    "  if (opGuardActive && !OUTBOX_OPS.includes(op)) {\n"
    "    throw new Error(\n"
    "      'commitApplyResult: verbo di gesto non riconosciuto: ' + String(op)\n"
    "    );\n"
    "  }\n"
)
GUARDIA_VERBO_NEL_TRY = "".join("  " + r + "\n" for r in GUARDIA_VERBO.splitlines())


def riga(ident, fonte, invariante, edits, suite, files, attesi, openapi=False):
    """Una mutazione: edits e una lista di (file, ancora, testo, sostituto)."""
    return dict(id=ident, fonte=fonte, invariante=invariante, edits=edits,
                suite=suite, files=files, attesi=attesi, openapi=openapi)


# La tabella. Un pin nuovo porta qui la sua riga nel commit che lo introduce
# (CLAUDE.md sezione 6). La fonte dice da dove viene la forma: dal corpo del
# commit, dal Changelog archiviato, o ricostruita.
MUTAZIONI = [
    # f5b7e88, decisione 2: intervallo minimo lato server. Forme dal corpo.
    riga("d2-minuti-reali", "f5b7e88 MS1", "M1",
         [("backend/pharmatimer_api/tempo.py", "def minuti_reali(",
           "(istante(a) - istante(b))", "(parete(a) - parete(b))")],
         "pytest", [T_IM], ["test_dst_la_guardia_misura_minuti_reali"]),
    riga("d2-vicina-successiva", "f5b7e88 MS2", "M1",
         [(LA, "def _avviso_intervallo_minimo(", "    if dopo is not None:\n", "    if False:\n")],
         "pytest", [T_IM], ["test_vicina_successiva_su_presa_retroattiva"]),
    riga("d2-rifiuto-mai", "f5b7e88 MS3", "M1",
         [(LA, "# SENTINEL_D2_AVVISO_PRESA",
           "and minuti_reali(ricalc.ora_ricalcolata, payload.ora_effettiva) < minimo_minuti",
           "and False")],
         "pytest", [T_IM], ["test_ricalcolo_sotto_minimo_rifiutato_presa_registrata"]),
    riga("d2-rifiuto-sempre", "f5b7e88 MS4", "M1",
         [(LA, "# SENTINEL_D2_AVVISO_PRESA",
           "and minuti_reali(ricalc.ora_ricalcolata, payload.ora_effettiva) < minimo_minuti",
           "and True")],
         "pytest", [T_IM], ["test_ricalcolo_regolare_applicato"]),
    riga("d2-avviso-ignorato", "f5b7e88 MC1", "M1",
         [(SR, "// SENTINEL_D2_AVVISO_INTERVALLO",
           'if (corpo && corpo.avviso && typeof corpo.avviso === "object") {', "if (false) {")],
         "vitest", [T_SRIM],
         ["A1 consegna con avviso: nota scritta PRIMA del drop, motivo INTERVALLO_MINIMO, "
          "numeri del server e ora della PRESA"]),
    riga("d2-drop-senza-nota", "f5b7e88 MC2", "M1",
         [(SR, "// SENTINEL_D2_AVVISO_INTERVALLO", '      if (!scritto) return "ritentabile";\n', "")],
         "vitest", [T_SRIM],
         ["A4 nota non scrivibile (farmaco ignoto nello specchio): lo elemento RESTA in coda, "
          "ne drop ne parcheggio ne tentativo speso"]),
    riga("d2-scheda-senza-ramo", "f5b7e88 MC3", "M1",
         [("src/utils/avvisoScheda.js", "export function componiScheda(",
           "  if (r.motivo === MOTIVO_INTERVALLO_MINIMO) {\n    return componiSchedaIntervalloMinimo(r);\n  }\n",
           "")],
         "vitest", [T_AS], ["I2 record completo -> COMPLETA, con la ora della PRESA e non del tocco"]),
    # STATO voce 1, la guardia del minimo su /recupero (scelte 1A e 2A del
    # 2026-11-09): il rifiuto e lo accettato, i minuti reali nei due versi, e
    # il gesto che posticipa non giudicato.
    riga("recupero-minimo-mai", "voce 1, 2026-11-09", "M1",
         [(LA, "# SENTINEL_RECUPERO_MINIMO", "if minuti < minimo_minuti:", "if False:")],
         "pytest", [T_RM], ["test_recupero_sotto_il_minimo_rifiutato_e_righe_intatte"]),
    riga("recupero-minimo-sempre", "voce 1, 2026-11-09", "M1",
         [(LA, "# SENTINEL_RECUPERO_MINIMO", "if minuti < minimo_minuti:", "if True:")],
         "pytest", [T_RM],
         ["test_recupero_esattamente_al_minimo_accettato", "test_recupero_sopra_il_minimo_accettato"]),
    riga("recupero-minimo-parete", "voce 1, 2026-11-09", "M1",
         [(LA, "# SENTINEL_RECUPERO_MINIMO",
           'minuti = minuti_reali(row["ora_ricalcolata"], precedente["ora_effettiva"])',
           'minuti = round((row["ora_ricalcolata"] - precedente["ora_effettiva"]).total_seconds() / 60)')],
         "pytest", [T_RM],
         ["test_dst_primavera_sotto_il_minimo_reale_rifiutato", "test_dst_autunno_e_notte_ordinaria_accettati"]),
    riga("recupero-minimo-ogni-gesto", "voce 1, 2026-11-09", "M1",
         [(LA, "# SENTINEL_RECUPERO_MINIMO", " and payload.recupero_minuti > rec_old:", ":")],
         "pytest", [T_RM], ["test_recupero_che_posticipa_accettato_quello_che_anticipa_rifiutato"]),
    # 012e34a, decisione 3: contratto dei tipi. Forme dal corpo.
    riga("d3-scavalco-mezzanotte", "012e34a MD3", "M3",
         [("src/domain/recalc.js", "// Step 3: patch target",
           "const oraEffettivaIso = `${dataEffettiva}T${oraEffettiva}:00`;",
           "const oraEffettivaIso = `${target.dateStr}T${oraEffettiva}:00`;")],
         "vitest", [T_CT],
         ["T2 scavalco, client -> server: la dose delle 23:30 del 16 presa alle 00:30 del 17 "
          "viaggia con data 16 e ora_effettiva del 17, dal produttore al filo"]),
    riga("d3-targa-annidata", "012e34a MD5", "M3",
         [("backend/pharmatimer_api/models/log_assunzione.py",
           "class RicalcoloDoseSuccessivaPayload(BaseModel):",
           "    gap_minuti: int\n", "    gap_minuti: int\n    client_op_id: str | None = None\n")],
         "vitest", [T_CT],
         ["R4 DIVERGENZA VERA, in coda: il ponte manda client_op_id annidato e il server non lo "
          "dichiara (pydantic lo scarta in silenzio, misurato)"],
         openapi=True),
    # e2ac85a, pin d5: ritorno dalla fotografia del server. Forma dal corpo.
    riga("rilettura-specchio", "e2ac85a d5", "M1",
         [(SR, "  async getLogByRange(dataDa, dataA) {",
           "      await this._local.mirrorLogWindow(data, dataDa, dataA);\n      this._bumpFreshness();\n",
           "      await this._local.mirrorLogWindow(data, dataDa, dataA);\n      this._bumpFreshness();\n"
           "      return data;\n")],
         "vitest", [T_SR],
         ["successo: mirrorLogWindow(server, da, a) + ritorna lo specchio RILETTO",
          "clinico: il server dice prevista, lo specchio dice presa -- affiora presa"]),
    # 4228d48, guardia di livello 1 sul verbo e coppia atomica. Forme dal
    # Changelog archiviato, :13504 (LC-98): il corpo dice solo "provata".
    riga("verbo-guardia-sempre", "4228d48 MUT-1", "M1",
         [(AH, "// SENTINEL_S6261_L1_OP_GUARD",
           "const opGuardActive = Boolean(import.meta.env && import.meta.env.DEV);",
           "const opGuardActive = true;")],
         "vitest", [T_AG], ["PROD: NON solleva e il tocco viene persistito lo stesso"]),
    riga("verbo-guardia-mai", "4228d48 MUT-2", "M1",
         [(AH, "// SENTINEL_S6261_L1_OP_GUARD",
           "const opGuardActive = Boolean(import.meta.env && import.meta.env.DEV);",
           "const opGuardActive = false;")],
         "vitest", [T_AG],
         ["DEV: un verbo fuori vocabolario SOLLEVA",
          "DEV: solleva PRIMA di ogni dispatch e PRIMA di ogni persist"]),
    riga("verbo-guardia-spostata", "4228d48 guardia al sito di persist", "M1",
         [(AH, "// SENTINEL_S6261_L1_OP_GUARD", GUARDIA_VERBO, ""),
          (AH, "// 3. Persist atomically.", "  try {\n", "  try {\n" + GUARDIA_VERBO_NEL_TRY)],
         "vitest", [T_AG],
         ["DEV: un verbo fuori vocabolario SOLLEVA",
          "DEV: solleva PRIMA di ogni dispatch e PRIMA di ogni persist"]),
    riga("coppia-mai-riconosciuta", "4228d48 MUT-3", "M1",
         [(SPLIT, "export function isAtomicPresaPlusRicalc(logs) {",
           "logs.length !== 2) return false;", "logs.length !== 2 || true) return false;")],
         "vitest", [T_SR],
         ["s.6.259: la coppia atomica viaggia come UNA sola richiesta",
          "in linea: saltata e coppia partono IN ORDINE, una richiesta per elemento"]),
    riga("coppia-farmaco-cieco", "4228d48 MUT-4", "M1",
         [(SPLIT, "export function isAtomicPresaPlusRicalc(logs) {",
           "first.farmaco_id === second.farmaco_id,", "first.farmaco_id === first.farmaco_id,")],
         "vitest", [T_OS], ["esige stesso farmaco_id e ordine [presa, ricalcolata]"]),
    # b6b4471, invariante di coppia ora_ricalcolata / recupero_minuti. Il
    # Changelog archiviato (:14036) conta le mutazioni sulle cinque sedi senza
    # scriverle: forma RICOSTRUITA, la sede torna al difetto riparato. Il
    # modulo di test gira intero, perche SC-8 conta la copertura.
    riga("coppia-presa", "b6b4471, ricostruita", "M1+M3",
         [(LA, "# SENTINEL_S6268_COPPIA_PRESA", "rec_old,\n", "rec_new,\n")],
         "pytest", [T_CO], ["test_s154_presa_ramo_update"]),
    riga("coppia-ricalcolo", "b6b4471, ricostruita", "M1+M3",
         [(LA, "# SENTINEL_S6268_COPPIA_RICALCOLO",
           "\"recupero_minuti = 0, stato = 'ricalcolata' \"", "\"stato = 'ricalcolata' \"")],
         "pytest", [T_CO], ["test_s205_ricalcolo_totale_residuo"]),
    riga("coppia-saltata", "b6b4471, ricostruita", "M1+M3",
         [(LA, "# SENTINEL_S6268_COPPIA_SALTATA", "rec_old,\n", "rec_new,\n")],
         "pytest", [T_CO], ["test_s346_saltata_intra_giorno", "test_s346_saltata_cross_midnight"]),
    riga("coppia-sospesa", "b6b4471, ricostruita", "M1+M3",
         [(LA, "# SENTINEL_S6268_COPPIA_SOSPESA", "rec_old,\n", "rec_new,\n")],
         "pytest", [T_CO], ["test_s443_sospesa"]),
    riga("coppia-undo", "b6b4471, ricostruita", "M1+M3",
         [(LA, "# SENTINEL_S6268_COPPIA_UNDO", "rec_old,\n", "rec_new,\n")],
         "pytest", [T_CO], ["test_s546_undo_su_totale_vivo"]),
    # v07, canale Web Push, decisioni 9, 11 e 12. I pin girano su oggetti usa
    # e getta (tabelle TEMPORARY in test_v07_schema.py), mai sulle tabelle
    # condivise del DB di test. Ogni chiave nei due versi: senza UNIQUE passa
    # il doppio (M1, due invii); con la chiave piu larga cade il distinto (M2
    # sul canale, un promemoria soppresso).
    riga("v07-calendario-doppio", "v07, questa sessione", "M1",
         [(V7, "UNIQUE INDEX uq_push_cal_slot", "UNIQUE INDEX", "INDEX")],
         "pytest", [T_V7], ["test_calendario_una_voce_per_dose"]),
    riga("v07-calendario-largo", "v07, questa sessione", "M2",
         [(V7, "UNIQUE INDEX uq_push_cal_slot", "(utente_id, farmaco_id, data, dose_numero)",
           "(utente_id, farmaco_id, data)")],
         "pytest", [T_V7], ["test_calendario_una_voce_per_dose"]),
    riga("v07-dispatch-doppio", "v07, questa sessione", "M1",
         [(V7, "UNIQUE INDEX uq_push_dispatch_slot", "UNIQUE INDEX", "INDEX")],
         "pytest", [T_V7], ["test_dispatch_una_decisione_per_dose_e_telefono"]),
    riga("v07-dispatch-largo", "v07, questa sessione", "M2",
         [(V7, "UNIQUE INDEX uq_push_dispatch_slot",
           "(subscription_id, farmaco_id, data, dose_numero)", "(farmaco_id, data, dose_numero)")],
         "pytest", [T_V7], ["test_dispatch_una_decisione_per_dose_e_telefono"]),
    riga("v07-avviso-doppio", "v07, questa sessione", "M1",
         [(V7, "UNIQUE INDEX uq_push_avviso_fine", "UNIQUE INDEX", "INDEX")],
         "pytest", [T_V7], ["test_avviso_fine_uno_per_istante_e_telefono"]),
    riga("v07-avviso-largo", "v07, questa sessione", "M2",
         [(V7, "UNIQUE INDEX uq_push_avviso_fine", "(subscription_id, avviso_fine_ms)",
           "(subscription_id)")],
         "pytest", [T_V7], ["test_avviso_fine_uno_per_istante_e_telefono"]),
    riga("v07-endpoint-doppio", "v07, questa sessione", "M1",
         [(V7, "ADD UNIQUE INDEX uq_push_sub_endpoint_hash", "ADD UNIQUE INDEX", "ADD INDEX")],
         "pytest", [T_V7], ["test_subscription_un_endpoint_una_riga"]),
    riga("v07-endpoint-su-endpoint", "v07, questa sessione", "M2",
         [(V7, "ADD UNIQUE INDEX uq_push_sub_endpoint_hash", "(endpoint_hash)", "(endpoint)")],
         "pytest", [T_V7], ["test_subscription_un_endpoint_una_riga"]),
    # g21 interroga il Mini sui marcatori del livello che l inventario calcola.
    # Un file o una cartella letti in silenzio come vuoti abbassano il livello:
    # g21 verde su un Mini sotto il livello del codice, cioe il deploy che la
    # migrazione PRIMA deve impedire (sulla v06, ogni insert di presa fallita:
    # M2). Una riga per via, lettura e cammino: ciascuna lascia stretta l altra.
    riga("g21-lettura-in-silenzio", "g21, sonda del 2026-09-29", "M2",
         [(INV, "def leggi_intero(p):",
           'raise LivelloNonCalcolabile("file non leggibile: %s (%s)" % (p, exc)) from exc',
           'return ""')],
         "pytest", [T_G21],
         ["test_unreadable_migration_never_lowers_the_level",
          "test_unreadable_product_file_never_lowers_the_level",
          "test_non_utf8_product_file_never_lowers_the_level"]),
    riga("g21-cartella-saltata", "g21, sonda del 2026-09-29", "M2",
         [(INV, "def _codice_di_prodotto():", "onerror=_cartella_illeggibile", "onerror=None")],
         "pytest", [T_G21], ["test_unlistable_product_dir_never_lowers_the_level"]),
    # Il blocco dipendenze: il venv contro backend/requirements.lock. Un venv
    # che diverge dal lock sul Mini e un servizio che non e quello provato
    # sullo Studio; con il canale, il pianificatore che non parte e un canale
    # che tace (M2 sul canale). Una riga per via, versione e presenza.
    riga("dipendenze-versione-ignorata", "lock, 2026-09-29", "M2",
         [(DIP, "def confronta(lock, presenti):",
           "if n in presenti and presenti[n] != lock[n])", "if n in presenti and False)")],
         "pytest", [T_DIP], ["test_version_other_than_the_lock_is_red"]),
    riga("dipendenze-mancante-ignorata", "lock, 2026-09-29", "M2",
         [(DIP, "def confronta(lock, presenti):",
           "mancanti = sorted(n for n in lock if n not in presenti)", "mancanti = []")],
         "pytest", [T_DIP], ["test_entry_missing_from_the_venv_is_red"]),
    # Canale Web Push, ramo A, passo 1: la meta API. Decisioni 2, 8, 11, 12,
    # 15 e 16 dello STATO. "--" dove l invariante non e uno dei TRE MAI e la
    # riga lo dice.
    # L API non carica pywebpush ne aiohttp (indicazione di Roberto, misurata
    # il 2026-09-30): la chiave pubblica si legge con la sola cryptography.
    riga("push-api-carica-pywebpush", "canale, passo 1", "--",
         [(CAN, "def leggi_chiave_privata(",
           "from cryptography.hazmat.primitives import serialization",
           "from pywebpush import serialization")],
         "pytest", [T_CAN], ["test_api_non_carica_pywebpush_ne_aiohttp"]),
    # Un PEM assente resta assente (decisione 15): un lettore che crea il file,
    # come Vapid.from_file di py_vapid, darebbe al canale una chiave nuova senza
    # custodia e ucciderebbe in silenzio le subscription legate alla vera.
    riga("push-pem-creato", "canale, passo 1", "M2",
         [(CAN, "def leggi_chiave_privata(", 'with open(pem_file, "rb") as fh:',
           'with open(pem_file, "a+b") as fh:')],
         "pytest", [T_CAN], ["test_pem_assente_resta_assente"]),
    # Il sub: senza, il canale si dice spento; con un sub valido, acceso.
    riga("push-sub-ignorato", "canale, passo 1", "M2",
         [(CAN, "def stato_chiave(", "if not sub:", "if False:")],
         "pytest", [T_CAN], ["test_sub_assente_o_non_valido_spegne_ma_la_chiave_si_legge"]),
    riga("push-sub-sempre-assente", "canale, passo 1", "M2",
         [(CAN, "def stato_chiave(", "if not sub:", "if True:")],
         "pytest", [T_CAN], ["test_sub_assente_o_non_valido_spegne_ma_la_chiave_si_legge"]),
    # Il testo dell avviso di fine (27, 2026-11-03): dice che i promemoria si
    # fermano e cosa fare, sotto un titolo suo. Il pin confronta con la
    # decisione e non con la costante: il testo vecchio e il titolo comune
    # devono arrossare. Una variabile per riga.
    riga("avviso-fine-testo-vecchio", "avviso esplicito, 03/11", "--",
         [(CAN, "CORPO_AVVISO_FINE =",
           '"Fra poco non riceverai altri promemoria. Apri PharmaTimer per rinnovarli."',
           "\"Apri l'app per aggiornare i promemoria.\"")],
         "pytest", [T_CAN], ["test_testo_dell_avviso_di_fine_decisione_27"]),
    riga("avviso-fine-titolo-comune", "avviso esplicito, 03/11", "--",
         [(CAN, "TITOLO_AVVISO_FINE =", '"Promemoria in scadenza"', '"PharmaTimer"')],
         "pytest", [T_CAN], ["test_testo_dell_avviso_di_fine_decisione_27"]),
    # Impostazioni VAPID mai validate all avvio (decisione 15): un sub validato
    # dal modello fermerebbe l API, e con essa la consegna della coda.
    riga("push-config-validata", "canale, passo 1", "M2",
         [(CFG, "Web Push reminder channel, decision 15", "VAPID_SUB: str | None = None",
           'VAPID_SUB: str | None = __import__("pydantic").Field('
           'default=None, pattern="^(mailto:|https://)")')],
         "pytest", [T_CFG], ["test_settings_vapid_facoltative_mai_validate"]),
    # GET /api/push/chiave nei due versi: 503 senza PEM, 200 con.
    riga("push-chiave-sempre-spenta", "router push, passo 1", "M2",
         [(PU, "def chiave(", "if stato.chiave_pubblica is None:", "if True:")],
         "pytest", [T_PST], ["test_chiave_con_pem_valido"]),
    riga("push-chiave-mai-spenta", "router push, passo 1", "M2",
         [(PU, "def chiave(", "if stato.chiave_pubblica is None:", "if False:")],
         "pytest", [T_PST], ["test_chiave_senza_pem_503_e_nessun_file_creato"]),
    # Un telefono, una subscription attiva (v07): due sullo stesso telefono
    # porterebbero ogni dose due volte (M1). Nell altro verso, gli altri
    # telefoni e gli altri utenti tengono la loro (M2 sul loro canale).
    riga("push-iscrizione-doppia", "router push, passo 1", "M1",
         [(PU, "motivo_disattivazione = 'sostituita'",
           "AND attiva = TRUE AND endpoint_hash <> %s",
           "AND attiva = TRUE AND FALSE AND endpoint_hash <> %s")],
         "pytest", [T_PIS], ["test_iscrizione_nuova_sostituisce_la_vecchia_dello_stesso_telefono",
                             "test_iscrizione_non_tocca_altri_telefoni_ne_altri_utenti"]),
    riga("push-iscrizione-altri-telefoni", "router push, passo 1", "M2",
         [(PU, "motivo_disattivazione = 'sostituita'",
           "AND device_id = %s AND attiva = TRUE AND endpoint_hash <> %s",
           "AND (device_id = %s OR TRUE) AND attiva = TRUE AND endpoint_hash <> %s")],
         "pytest", [T_PIS], ["test_iscrizione_non_tocca_altri_telefoni_ne_altri_utenti"]),
    riga("push-iscrizione-altri-utenti", "router push, passo 1", "M2",
         [(PU, "motivo_disattivazione = 'sostituita'",
           "WHERE utente_id = %s AND device_id = %s AND attiva = TRUE AND endpoint_hash",
           "WHERE (utente_id = %s OR TRUE) AND device_id = %s AND attiva = TRUE AND endpoint_hash")],
         "pytest", [T_PIS], ["test_iscrizione_non_tocca_altri_telefoni_ne_altri_utenti"]),
    # La revoca (il toggle spento) nei due versi: spegne quel telefono, e solo
    # quello. Continuare a spingere dopo la revoca e consenso, non un MAI.
    riga("push-revoca-muta", "router push, passo 1", "--",
         [(PU, "motivo_disattivazione = 'revocata'",
           "WHERE utente_id = %s AND device_id = %s AND attiva = TRUE",
           "WHERE utente_id = %s AND device_id = %s AND attiva = TRUE AND FALSE")],
         "pytest", [T_PIS], ["test_revoca_spegne_solo_quel_telefono_dell_utente"]),
    riga("push-revoca-larga", "router push, passo 1", "M2",
         [(PU, "motivo_disattivazione = 'revocata'",
           "AND device_id = %s AND attiva = TRUE", "AND (device_id = %s OR TRUE) AND attiva = TRUE")],
         "pytest", [T_PIS], ["test_revoca_spegne_solo_quel_telefono_dell_utente"]),
    # La pubblicazione sostituisce il calendario intero (decisioni 8 e 12): una
    # voce che il telefono ha ritirato resterebbe al pianificatore (M1); le voci
    # nuove devono esserci tutte (M2); il calendario degli altri non si tocca.
    riga("push-calendario-resti", "router push, passo 1", "M1",
         [(PU, "def pubblica(", '"DELETE FROM push_calendario WHERE utente_id = %s"',
           '"DELETE FROM push_calendario WHERE utente_id = %s AND FALSE"')],
         "pytest", [T_PCA], ["test_pubblicazione_sostituisce_il_calendario_intero"]),
    riga("push-calendario-vuoto", "router push, passo 1", "M2",
         [(PU, "def pubblica(", "        if payload.voci:\n", "        if False:\n")],
         "pytest", [T_PCA], ["test_pubblicazione_sostituisce_il_calendario_intero"]),
    riga("push-calendario-altri-utenti", "router push, passo 1", "M2",
         [(PU, "def pubblica(", '"DELETE FROM push_calendario WHERE utente_id = %s"',
           '"DELETE FROM push_calendario WHERE (utente_id = %s OR TRUE)"')],
         "pytest", [T_PCA], ["test_pubblicazione_non_tocca_il_calendario_di_un_altro_utente"]),
    # Il farmaco di un altro utente rifiuta la pubblicazione intera; i propri
    # passano. L isolamento fra utenti non e uno dei TRE MAI.
    riga("push-calendario-estraneo", "router push, passo 1", "--",
         [(PU, "def pubblica(", "            if estranei:\n", "            if False:\n")],
         "pytest", [T_PCA],
         ["test_pubblicazione_di_un_farmaco_altrui_e_rifiutata_e_non_tocca_il_calendario"]),
    riga("push-calendario-proprio-rifiutato", "router push, passo 1", "M2",
         [(PU, "def pubblica(", "estranei = [f for f in farmaci if f not in propri]",
           "estranei = [f for f in farmaci if f in propri]")],
         "pytest", [T_PCA], ["test_pubblicazione_sostituisce_il_calendario_intero"]),
    # ora_ricalcolata di parete, senza fuso e al secondo intero: il
    # pianificatore la confronta col log per uguaglianza (decisione 11), e un
    # valore convertito o arrotondato sposterebbe l esito. Nei due versi.
    riga("push-ricalcolata-con-fuso", "modelli push, passo 1", "M1",
         [(MPU, "def _parete_al_secondo(", "if v.tzinfo is not None:", "if False:")],
         "pytest", [T_PCA], ["test_ora_ricalcolata_con_fuso_e_rifiutata"]),
    riga("push-ricalcolata-sempre-rifiutata", "modelli push, passo 1", "M2",
         [(MPU, "def _parete_al_secondo(", "if v.tzinfo is not None:", "if True:")],
         "pytest", [T_PCA], ["test_pubblicazione_sostituisce_il_calendario_intero"]),
    riga("push-ricalcolata-frazioni", "modelli push, passo 1", "M1",
         [(MPU, "def _parete_al_secondo(", "if v.microsecond != 0:", "if False:")],
         "pytest", [T_PCA], ["test_ora_ricalcolata_con_frazioni_di_secondo_e_rifiutata"]),
    # L avviso di fine orizzonte dopo la finestra dell ultima dose (condizione
    # della 12), al confine esatto nei due versi.
    riga("push-avviso-fine-presto", "modelli push, passo 1", "--",
         [(MPU, "def _coerenza(", "if self.avviso_fine_ms < ultimo + canale.TOLLERANZA_PUSH_MS:",
           "if self.avviso_fine_ms < ultimo:")],
         "pytest", [T_PCA], ["test_avviso_fine_dopo_la_finestra_dell_ultima_dose"]),
    riga("push-avviso-fine-al-limite", "modelli push, passo 1", "--",
         [(MPU, "def _coerenza(", "if self.avviso_fine_ms < ultimo + canale.TOLLERANZA_PUSH_MS:",
           "if self.avviso_fine_ms <= ultimo + canale.TOLLERANZA_PUSH_MS:")],
         "pytest", [T_PCA], ["test_avviso_fine_dopo_la_finestra_dell_ultima_dose"]),
    # L eta del battito sul solo orologio del server (condizione della 9): un
    # pianificatore fermo che sembrasse vivo e un canale muto che non lo dice.
    riga("push-stato-eta-nascosta", "router push, passo 1", "M2",
         [(PU, "def stato(", 'eta_ms=adesso - battito["ultima_passata_ms"],', "eta_ms=0,")],
         "pytest", [T_PST], ["test_stato_eta_sul_solo_orologio_del_server"]),
    # Canale Web Push, passo 2. created_at e l inizio dell attivazione
    # corrente per l utente corrente (Roberto, 2026-09-30): la passata non
    # scrive 'scaduto' per una finestra chiusa prima. Nei due versi: se non
    # ripartisse, il registro del canale direbbe non inviate dosi di un
    # periodo in cui il canale era spento (M3 sul registro del canale); se
    # ripartisse a ogni conferma, le scadute fra due aperture tacerebbero
    # (M2, I3).
    riga("push-attivazione-mai-riparte", "router push, passo 2", "M3",
         [(PU, "created_at = IF(push_subscriptions.attiva ",
           "push_subscriptions.created_at, CURRENT_TIMESTAMP)",
           "push_subscriptions.created_at, push_subscriptions.created_at)")],
         "pytest", [T_PIS], ["test_attivazione_riparte_dopo_una_riattivazione_o_un_cambio_di_utente"]),
    riga("push-attivazione-utente-ignorato", "router push, passo 2", "M3",
         [(PU, "created_at = IF(push_subscriptions.attiva ",
           "AND push_subscriptions.utente_id = nuova.utente_id, ", ", ")],
         "pytest", [T_PIS], ["test_attivazione_riparte_dopo_una_riattivazione_o_un_cambio_di_utente"]),
    riga("push-attivazione-sempre-riparte", "router push, passo 2", "M2",
         [(PU, "created_at = IF(push_subscriptions.attiva ",
           "push_subscriptions.created_at, CURRENT_TIMESTAMP)",
           "CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)")],
         "pytest", [T_PIS], ["test_attivazione_resta_alla_conferma_di_una_riga_attiva"]),
    # Condizione 2 di Roberto (2026-09-30): si ritenta solo su cio che
    # certifica il rifiuto, per lista bianca; il resto non certificato e
    # esito_ignoto e non riparte. Nei due versi: un ritentativo dopo una
    # POST forse accettata e un secondo avviso per la stessa dose (M1); un
    # rifiuto certificato non ritentato e un promemoria perso (M2).
    riga("invio-generica-ritentata", "trasporto, passo 2", "M1",
         [(TRA, "def esito_di_eccezione(", "if connessione_mai_stabilita(exc):", "if True:")],
         "pytest", [T_TRA, T_PIAN],
         ["test_connection_error_generica_e_esito_ignoto",
          "test_connection_error_generica_da_esito_ignoto_e_nessun_secondo_tentativo"]),
    riga("invio-mai-stabilita-ignota", "trasporto, passo 2", "M2",
         [(TRA, "def esito_di_eccezione(", "if connessione_mai_stabilita(exc):", "if False:")],
         "pytest", [T_TRA, T_PIAN],
         ["test_connessione_mai_stabilita_si_ritenta",
          "test_passata_ritenta_la_connessione_mai_stabilita"]),
    riga("invio-gateway-ritentato", "trasporto, passo 2", "M1",
         [(TRA, "RITENTABILI = frozenset(", "frozenset({408, 429, 503})",
           "frozenset({408, 429, 500, 502, 503, 504, 507})")],
         "pytest", [T_TRA], ["test_500_502_504_non_certificano_e_non_si_ritentano"]),
    riga("invio-503-non-ritentato", "trasporto, passo 2", "M2",
         [(TRA, "RITENTABILI = frozenset(", "frozenset({408, 429, 503})", "frozenset({408, 429})")],
         "pytest", [T_TRA], ["test_408_429_503_certificano_il_rifiuto_e_si_ritentano"]),
    # 'accettato' solo su 201 e 202 (RFC 8030): chiamare accettato cio che
    # non lo certifica e M3 sul registro del canale (decisione 2).
    riga("invio-200-accettato", "trasporto, passo 2", "M3",
         [(TRA, "ACCETTATI = frozenset(", "frozenset({201, 202})", "frozenset({200, 201, 202})")],
         "pytest", [T_TRA], ["test_200_204_e_3xx_non_certificano_nulla"]),
    riga("invio-201-non-accettato", "trasporto, passo 2", "M2",
         [(TRA, "ACCETTATI = frozenset(", "frozenset({201, 202})", "frozenset({202})")],
         "pytest", [T_TRA], ["test_201_e_202_sono_accettati"]),
    # Una POST senza timeout appesa ferma la passata, e launchd salta gli
    # intervalli finche gira: canale muto (M2).
    riga("invio-timeout-assente", "trasporto, passo 2", "M2",
         [(TRA, "def post(self, url, **kwargs):",
           'kwargs["timeout"] = (TIMEOUT_CONNESSIONE_S, TIMEOUT_LETTURA_S)', 'kwargs["timeout"] = None')],
         "pytest", [T_TRA], ["test_la_post_porta_timeout_diviso_niente_redirect_ttl_urgency_e_niente_topic"]),
    # 404 e 410: la subscription e morta e si spegne, cosi le Impostazioni
    # non mostrano attivo un canale che non consegna (M2).
    riga("invio-410-non-spegne", "trasporto, passo 2", "M2",
         [(TRA, "SPENGONO = frozenset(", "frozenset({404, 410})", "frozenset()")],
         "pytest", [T_TRA], ["test_4xx_sono_rifiuti_definitivi_e_404_410_spengono"]),
    # Una richiesta mai partita e un rifiuto certificato: registrarla come
    # esito ignoto direbbe forse consegnata una notifica mai spedita (M3 sul
    # registro del canale).
    riga("invio-non-partita-ignota", "trasporto, passo 2", "M3",
         [(TRA, "def esito_di_eccezione(", "if not partita:", "if False:")],
         "pytest", [T_TRA], ["test_richiesta_mai_partita_e_un_rifiuto_non_un_esito_ignoto"]),
    # La firma di prova con la libreria: senza, un sub che py_vapid rifiuta
    # darebbe un canale acceso a vuoto, ogni POST respinta (M2).
    riga("firma-senza-prova", "trasporto, passo 2", "M2",
         [(TRA, "def prepara_firma(", 'vapid.sign({"sub": sub, "aud": "https://pharmatimer.invalid"})',
           "vapid")],
         "pytest", [T_TRA], ["test_prepara_firma_usa_la_regola_del_sub_della_libreria"]),
    # La passata (decisioni 8, 9, 11, 12, 15, 16 e 22; D2 A; condizione 1).
    # La finestra della 16: mai prima dell ora (M1); una dose dovuta parte (M2).
    riga("passata-prima-dell-ora", "passata, passo 2", "M1",
         [(PIAN, "_DOSI_DOVUTE = (", "WHERE c.istante_ms <= %(adesso)s",
           "WHERE c.istante_ms <= %(adesso)s + 60000")],
         "pytest", [T_PIAN], ["test_voce_futura_non_parte"]),
    riga("passata-sempre-muta", "passata, passo 2", "M2",
         [(PIAN, "_DOSI_DOVUTE = (", "WHERE c.istante_ms <= %(adesso)s",
           "WHERE c.istante_ms <= %(adesso)s - 86400000")],
         "pytest", [T_PIAN], ["test_voce_dovuta_parte_con_ttl_del_resto_della_finestra"]),
    # Il TTL e il resto della finestra, calcolato all invio: un TTL pieno, o
    # misurato all inizio della passata, lascerebbe arrivare un promemoria
    # oltre l ora piu venti minuti (M1).
    riga("passata-ttl-fisso", "passata, passo 2", "M1",
         [(PIAN, "def decidi_dose(", "ttl_s = (fine_ms - ora_ms) // 1000",
           "ttl_s = canale.TOLLERANZA_PUSH_MS // 1000")],
         "pytest", [T_PIAN], ["test_voce_dovuta_parte_con_ttl_del_resto_della_finestra"]),
    riga("passata-ttl-dall-inizio", "passata, passo 2", "M1",
         [(PIAN, "def passata(", "conteggi[_tenta_dose(conn, cur, voce, firma, invia, orologio)] += 1",
           "conteggi[_tenta_dose(conn, cur, voce, firma, invia, lambda: adesso)] += 1")],
         "pytest", [T_PIAN], ["test_ttl_calcolato_all_invio"]),
    riga("passata-oltre-la-finestra", "passata, passo 2", "M1",
         [(PIAN, "def decidi_dose(", "if ttl_s <= 0:", "if False:")],
         "pytest", [T_PIAN], ["test_finestra_al_confine"]),
    riga("passata-finestra-sempre-chiusa", "passata, passo 2", "M2",
         [(PIAN, "def decidi_dose(", "if ttl_s <= 0:", "if True:")],
         "pytest", [T_PIAN], ["test_voce_dovuta_parte_con_ttl_del_resto_della_finestra"]),
    # La rilettura del log (8), nei due versi del rapporto :916-919.
    riga("passata-log-ignorato", "passata, passo 2", "M1",
         [(PIAN, "def decidi_dose(", "if letto_stato in STATI_CHIUSI:", "if False:")],
         "pytest", [T_PIAN], ["test_log_chiuso_non_invia[presa]", "test_log_chiuso_non_invia[saltata]",
                              "test_log_chiuso_non_invia[sospesa]"]),
    riga("passata-log-sempre-chiuso", "passata, passo 2", "M2",
         [(PIAN, "def decidi_dose(", "if letto_stato in STATI_CHIUSI:", "if True:")],
         "pytest", [T_PIAN], ["test_senza_riga_o_prevista_invia[None]",
                              "test_senza_riga_o_prevista_invia[prevista]"]),
    # L uguaglianza della 11, vuote comprese: quella di SQL darebbe un avviso
    # neutro dove spetta il push di dose (M2); ignorarla darebbe il push di
    # dose dove il log smentisce la pubblicazione (M1); e il pin 1 della 22.
    riga("passata-uguaglianza-sql", "passata, passo 2", "M2",
         [(PIAN, "def decidi_dose(", "uguale = letto_ora == pubblicata_ora",
           "uguale = letto_ora is not None and letto_ora == pubblicata_ora")],
         "pytest", [T_PIAN], ["test_senza_riga_o_prevista_invia[None]",
                              "test_senza_riga_o_prevista_invia[prevista]"]),
    riga("passata-divergenza-ignorata", "passata, passo 2", "M1",
         [(PIAN, "def decidi_dose(", "uguale = letto_ora == pubblicata_ora", "uguale = True")],
         "pytest", [T_PIAN], ["test_ricalcolata_non_pubblicata_da_avviso_neutro",
                              "test_ricalcolata_diversa_da_avviso_neutro"]),
    riga("passata-sempre-neutro", "passata, passo 2", "M2",
         [(PIAN, "def decidi_dose(", "uguale = letto_ora == pubblicata_ora", "uguale = False")],
         "pytest", [T_PIAN], ["test_ricalcolata_uguale_da_push_di_dose"]),
    # L avviso neutro della 11 non porta farmaco ne ora.
    riga("passata-neutro-con-farmaco", "passata, passo 2", "M1",
         [(PIAN, "def _tenta_dose(", "dati = canale.payload_avviso_neutro(inviato_ms=ora)",
           'dati = canale.payload_dose(voce["titolo"], voce["corpo"], voce["istante_ms"], '
           'voce["farmaco_id"], voce["data"], voce["dose_numero"], inviato_ms=ora)')],
         "pytest", [T_PIAN], ["test_ricalcolata_non_pubblicata_da_avviso_neutro"]),
    # Decisione 8 del 2026-11-04, D1 e S1 A: ogni push porta l istante
    # dell invio, lo ora del tentativo che il registro scrive come
    # inviato_ms; mai l istante della dose. E l avviso di fine lo porta.
    riga("passata-inviato-dall-istante-della-dose", "decisione 8, 2026-11-04", "--",
         [(PIAN, "def _tenta_dose(", "            inviato_ms=ora,\n",
           '            inviato_ms=voce["istante_ms"],\n')],
         "pytest", [T_PIAN], ["test_ogni_push_porta_l_ora_del_tentativo_la_stessa_del_registro"]),
    riga("canale-fine-senza-istante", "decisione 8, 2026-11-04", "--",
         [(CAN, "def payload_avviso_fine(", '            "inviato_ms": inviato_ms,\n', "")],
         "pytest", [T_CAN], ["test_testo_dell_avviso_di_fine_decisione_27",
                             "test_ogni_push_porta_l_istante_dell_invio_in_millisecondi"]),
    # D2 A: farmaco e utente riletti a ogni tentativo. Un farmaco sospeso che
    # suona col suo nome e l errore clinico di Spec 14.4.3 (M1).
    riga("passata-farmaco-non-attivo", "passata, passo 2", "M1",
         [(PIAN, "def decidi_dose(", "if not farmaco_attivo:", "if False:")],
         "pytest", [T_PIAN], ["test_farmaco_non_attivo_non_invia"]),
    riga("passata-utente-non-attivo", "passata, passo 2", "M1",
         [(PIAN, "def decidi_dose(", "if not utente_attivo:", "if False:")],
         "pytest", [T_PIAN], ["test_utente_non_attivo_non_invia"]),
    riga("passata-d2-sempre-spento", "passata, passo 2", "M2",
         [(PIAN, "def decidi_dose(", "if not farmaco_attivo:", "if True:")],
         "pytest", [T_PIAN], ["test_voce_dovuta_parte_con_ttl_del_resto_della_finestra"]),
    # Al piu una volta per dose e telefono (v07). La scrittura condizionata del
    # ritentativo si isola chiamando il tentativo su una riga letta da
    # ritentare e poi accettata. La selezione dei soli non decisi e sorretta
    # da quella scrittura: mutata da sola non morde, per costruzione, e la
    # riga che segue muta le due insieme -- intercetta, non isola.
    riga("passata-ritentativo-non-condizionato", "passata, passo 2", "M1",
         [(PIAN, "def _scrivi_dose(", "WHERE d.id = %s AND d.stato = 'da_ritentare' ", "WHERE d.id = %s ")],
         "pytest", [T_PIAN], ["test_riga_non_piu_da_ritentare_non_riparte"]),
    riga("passata-doppio-invio", "passata, passo 2", "M1",
         [(PIAN, "_DOSI_DOVUTE = (", "AND (d.id IS NULL OR d.stato = 'da_ritentare') ", "AND TRUE "),
          (PIAN, "def _scrivi_dose(", "WHERE d.id = %s AND d.stato = 'da_ritentare' ", "WHERE d.id = %s ")],
         "pytest", [T_PIAN], ["test_due_passate_un_solo_invio", "test_decisione_gia_presa_non_riparte"]),
    # Al piu una volta per dose anche fra due iscrizioni dello stesso
    # telefono (Roberto, 2026-10-30), nei due versi: la reiscrizione dentro la
    # finestra non riceve la dose gia accettata, o dall esito ignoto (M1); la
    # dose respinta, e quella di un altro telefono, partono (M2).
    riga("passata-telefono-ignorato", "passata, 30/10", "M1",
         [(PIAN, "def decidi_dose(", "if stesso_telefono:", "if False:")],
         "pytest", [T_PIAN], ["test_reiscrizione_nella_finestra_non_rimanda_la_dose_accettata",
                              "test_reiscrizione_nella_finestra_non_rimanda_la_dose_dall_esito_ignoto"]),
    riga("passata-telefono-201-ignorato", "passata, 30/10", "M1",
         [(PIAN, "def _rileggi_telefono(", "AND d.stato IN ('accettato', 'in_invio')",
           "AND d.stato IN ('in_invio')")],
         "pytest", [T_PIAN], ["test_reiscrizione_nella_finestra_non_rimanda_la_dose_accettata"]),
    riga("passata-telefono-ignoto-ignorato", "passata, 30/10", "M1",
         [(PIAN, "def _rileggi_telefono(", "AND d.stato IN ('accettato', 'in_invio')",
           "AND d.stato IN ('accettato')")],
         "pytest", [T_PIAN], ["test_reiscrizione_nella_finestra_non_rimanda_la_dose_dall_esito_ignoto"]),
    riga("passata-telefono-sempre-chiuso", "passata, 30/10", "M2",
         [(PIAN, "def decidi_dose(", "if stesso_telefono:", "if True:")],
         "pytest", [T_PIAN], ["test_voce_dovuta_parte_con_ttl_del_resto_della_finestra",
                              "test_reiscrizione_nella_finestra_riceve_la_dose_respinta"]),
    riga("passata-telefono-dopo-rifiuto", "passata, 30/10", "M2",
         [(PIAN, "def _rileggi_telefono(", "AND d.stato IN ('accettato', 'in_invio')",
           "AND d.stato IN ('accettato', 'in_invio', 'respinto')")],
         "pytest", [T_PIAN], ["test_reiscrizione_nella_finestra_riceve_la_dose_respinta"]),
    riga("passata-telefono-per-utente", "passata, 30/10", "M2",
         [(PIAN, "def _rileggi_telefono(", "AND q.device_id = s.device_id",
           "AND q.utente_id = s.utente_id")],
         "pytest", [T_PIAN], ["test_un_altro_telefono_dello_stesso_utente_riceve_la_dose"]),
    # Condizione 1: ogni tentativo rifa i controlli al fuoco. Nei due versi:
    # un ritentativo che non rilegge il log parte dopo una presa (M1); una
    # riga da ritentare che non riparte mai perde il promemoria (M2).
    riga("passata-ritentativo-senza-controlli", "passata, passo 2", "M1",
         [(PIAN, "def _tenta_dose(", "letto_stato, letto_ora = _rileggi_log(cur, voce)",
           'letto_stato, letto_ora = _rileggi_log(cur, voce) if voce["riga_id"] is None else (None, None)')],
         "pytest", [T_PIAN], ["test_ritentativo_rifa_i_controlli_e_non_parte_dopo_una_presa"]),
    riga("passata-mai-ritentato", "passata, passo 2", "M2",
         [(PIAN, "_DOSI_DOVUTE = (", "AND (d.id IS NULL OR d.stato = 'da_ritentare') ",
           "AND (d.id IS NULL OR FALSE) ")],
         "pytest", [T_PIAN], ["test_ritentativo_senza_presa_parte",
                              "test_passata_ritenta_la_connessione_mai_stabilita"]),
    # La voce ancora quella letta: una ripubblicazione fra lettura e decisione
    # non fa partire la voce vecchia (M1).
    riga("passata-voce-cambiata", "passata, passo 2", "M1",
         [(PIAN, "def _scrivi_dose(", "AND c.istante_ms = %s AND c.ora_ricalcolata <=> %s",
           "AND (c.istante_ms = %s OR TRUE) AND (c.ora_ricalcolata <=> %s OR TRUE)")],
         "pytest", [T_PIAN], ["test_voce_cambiata_fra_lettura_e_decisione_non_parte"]),
    # Il confine dell attivazione corrente (Roberto, 2026-09-30), nei due
    # versi: nessuno 'scaduto' prima (M3 sul registro del canale), e lo
    # 'scaduto' dopo (M2, I3).
    riga("passata-scaduto-prima-dell-attivazione", "passata, passo 2", "M3",
         [(PIAN, "_DOSI_DOVUTE = (",
           "AND c.istante_ms + %(tolleranza)s > UNIX_TIMESTAMP(s.created_at) * 1000 ", "AND TRUE ")],
         "pytest", [T_PIAN], ["test_finestra_chiusa_prima_dell_attivazione_non_da_scaduto"]),
    riga("passata-scaduto-taciuto", "passata, passo 2", "M2",
         [(PIAN, "_DOSI_DOVUTE = (",
           "AND c.istante_ms + %(tolleranza)s > UNIX_TIMESTAMP(s.created_at) * 1000 ",
           "AND c.istante_ms + %(tolleranza)s > UNIX_TIMESTAMP(s.created_at) * 1000 + 86400000 ")],
         "pytest", [T_PIAN], ["test_finestra_chiusa_dopo_l_attivazione_da_scaduto"]),
    # Senza chiave (15): nessuna POST, e la riga resta da ritentare dentro la
    # finestra; una riga definitiva perderebbe il promemoria alla chiave
    # tornata (M2).
    riga("passata-senza-chiave-invia", "passata, passo 2", "M2",
         [(PIAN, "def decidi_dose(", "if not firma_pronta:", "if False:")],
         "pytest", [T_PIAN], ["test_chiave_assente_ritenta_dentro_la_finestra"]),
    riga("passata-chiave-assente-definitiva", "passata, passo 2", "M2",
         [(PIAN, "def decidi_dose(", "return Decisione(invio.DA_RITENTARE, CHIAVE_ASSENTE, forma, None)",
           "return Decisione(NON_INVIATO, CHIAVE_ASSENTE, forma, None)")],
         "pytest", [T_PIAN], ["test_chiave_assente_ritenta_dentro_la_finestra"]),
    riga("passata-morta-non-spenta", "passata, passo 2", "M2",
         [(PIAN, "def _tenta_dose(", "if esito.iscrizione_morta:", "if False:")],
         "pytest", [T_PIAN], ["test_iscrizione_morta_si_spegne"]),
    # L avviso di fine orizzonte (12): la sua finestra e il suo TTL.
    riga("passata-avviso-prima", "passata, passo 2", "--",
         [(PIAN, "_AVVISI_DOVUTI = (", "WHERE p.avviso_fine_ms <= %(adesso)s",
           "WHERE p.avviso_fine_ms <= %(adesso)s + 60000")],
         "pytest", [T_PIAN], ["test_avviso_fine_non_parte_prima"]),
    riga("passata-avviso-ttl-fisso", "passata, passo 2", "--",
         [(PIAN, "def decidi_avviso(", "ttl_s = (entro_ms - ora_ms) // 1000", "ttl_s = 20 * 60")],
         "pytest", [T_PIAN], ["test_avviso_fine_parte_nella_sua_finestra"]),
    riga("passata-avviso-oltre-entro", "passata, passo 2", "--",
         [(PIAN, "def decidi_avviso(", "if ttl_s <= 0:", "if False:")],
         "pytest", [T_PIAN], ["test_avviso_fine_oltre_entro_scade"]),
    riga("passata-avviso-utente-non-attivo", "passata, passo 2", "--",
         [(PIAN, "def decidi_avviso(", "if not utente_attivo:", "if False:")],
         "pytest", [T_PIAN], ["test_avviso_fine_utente_non_attivo"]),
    # Nessun silenzio (I3): cio che non si puo piu tentare si chiude col suo
    # motivo, e un in_invio orfano si dice esito_ignoto.
    riga("passata-avviso-superato-sospeso", "passata, passo 2", "--",
         [(PIAN, "def _chiudi_sospesi(", "WHERE a.stato = 'da_ritentare' AND p.utente_id IS NULL",
           "WHERE a.stato = 'da_ritentare' AND p.utente_id IS NULL AND FALSE")],
         "pytest", [T_PIAN], ["test_avviso_fine_superato_da_una_pubblicazione_piu_recente"]),
    riga("passata-spenta-sospesa", "passata, passo 2", "--",
         [(PIAN, "def _chiudi_sospesi(", "WHERE d.stato = 'da_ritentare' AND (s.attiva = FALSE OR",
           "WHERE d.stato = 'da_ritentare' AND FALSE AND (s.attiva = FALSE OR")],
         "pytest", [T_PIAN], ["test_ritentativo_su_iscrizione_spenta_si_chiude"]),
    riga("passata-orfano-muto", "passata, passo 2", "--",
         [(PIAN, "def _chiudi_sospesi(", "WHERE stato = 'in_invio' AND inviato_ms IS NULL AND deciso_ms < %s",
           "WHERE stato = 'in_invio' AND inviato_ms IS NULL AND deciso_ms < %s AND FALSE")],
         "pytest", [T_PIAN], ["test_in_invio_orfano_diventa_esito_ignoto_e_non_riparte"]),
    # I2: la passata non scrive il log. Il ramo scartato "materializzare le
    # previste" dentro la rilettura deve arrossare (M3).
    riga("passata-scrive-il-log", "passata, passo 2", "M3",
         [(PIAN, "def _rileggi_log(", "    riga = cur.fetchone()\n", MATERIALIZZA_PREVISTA)],
         "pytest", [T_PIAN], ["test_la_passata_non_scrive_il_log"]),
    # Il battito (9 e 15): scritto a ogni passata, col motivo della chiave, e
    # con l errore quando la passata cade. Un battito muto o sempre "ok" e un
    # canale fermo che non lo dice (M2).
    riga("passata-battito-assente", "passata, passo 2", "M2",
         [(PIAN, "def passata(", "_scrivi_battito(cur, orologio(), OK, _riassunto(conteggi))", "None")],
         "pytest", [T_PIAN], ["test_battito_a_ogni_passata"]),
    riga("passata-battito-sempre-ok", "passata, passo 2", "M2",
         [(PIAN, "def passata(", "_scrivi_battito(cur, orologio(), CHIAVE_ASSENTE, firma.motivo)",
           "_scrivi_battito(cur, orologio(), OK, None)")],
         "pytest", [T_PIAN], ["test_battito_a_ogni_passata", "test_chiave_assente_ritenta_dentro_la_finestra"]),
    riga("passata-errore-taciuto", "passata, passo 2", "M2",
         [(PIAN, "def main(", 'ERRORE, f"{type(exc).__name__}: {exc}"[:255])', "OK, None)")],
         "pytest", [T_PIAN], ["test_main_dice_l_errore_nel_battito"]),
    # Il worker del push (client, passo 1; decisioni 2, 14 e 31). Ogni push
    # mostra una notifica, nei due versi: la sua se leggibile, la neutra se no.
    riga("worker-illeggibile-muto", "client, passo 1", "M2",
         [(SW, "async function mostra(", "      notifica = notificaNeutra();\n", "      return;\n")],
         "vitest", [T_SW], ["un push illeggibile (senza dati) mostra il testo neutro, mai zero"]),
    riga("worker-sempre-neutro", "client, passo 1", "--",
         [(SW, "async function mostra(", "notifica = await componi(dati);", "notifica = null;")],
         "vitest", [T_SW],
         ["un push di dose leggibile mostra titolo e corpo pubblicati, col tag della dose"]),
    # Il taccuino all arrivo (31), nei due versi: una dose chiusa sul telefono
    # lo dice e la notifica parte (M1 se non si legge, M2 se si sopprime); una
    # dose aperta, di un altra dose o ambigua non si dice chiusa (M3 sul
    # promemoria).
    riga("worker-taccuino-mai-letto", "client, passo 1", "M1",
         [(SW, "async function componi(", "riga = await rigaNelTaccuino(messaggio.dose);", "riga = null;")],
         "vitest", [T_SW], ["dose presa nel taccuino: il corpo lo dice, e la notifica parte"]),
    riga("worker-chiusa-soppressa", "client, passo 1", "M2",
         [(SW, "async function mostra(",
           "    return self.registration.showNotification(notifica.titolo, notifica.opzioni);\n",
           "    if (/ come (presa|saltata|sospesa)/.test(notifica.opzioni.body)) return;\n"
           "    return self.registration.showNotification(notifica.titolo, notifica.opzioni);\n")],
         "vitest", [T_SW], ["dose presa nel taccuino: il corpo lo dice, e la notifica parte"]),
    riga("worker-sempre-riscritto", "client, passo 1", "M3",
         [(SW, "function statoChiuso(",
           "return Object.prototype.hasOwnProperty.call(CHIUSE, riga.stato) ? riga.stato : null;",
           'return "presa";')],
         "vitest", [T_SW], ["dose prevista nel taccuino: resta il testo pubblicato"]),
    riga("worker-altra-dose", "client, passo 1", "M3",
         [(SW, "function rigaNelTaccuino(", "r.dose_numero === dose.dose_numero", "true")],
         "vitest", [T_SW], ["la riga di un'altra dose non conta: resta il testo pubblicato"]),
    riga("worker-righe-ambigue", "client, passo 1", "M3",
         [(SW, "function rigaNelTaccuino(", "fine(righe.length === 1 ? righe[0] : null);",
           "fine(righe.length >= 1 ? righe[0] : null);")],
         "vitest", [T_SW], ["due righe per la stessa dose: nulla si afferma, resta il testo pubblicato"]),
    riga("worker-frase-minuscola", "client, passo 1", "--",
         [(SW, "function corpoRiscritto(", "return frase.charAt(0).toUpperCase() + frase.slice(1);",
           "return frase;")],
         "vitest", [T_SW], ["senza istante nel payload il corpo riscritto comincia dalla frase"]),
    # Il taccuino si legge e non si scrive (I2); non si crea e non resta aperto,
    # perche l app possa sempre aprirlo e aggiornarlo (M2); la lettura ha un
    # tempo massimo, perche un push che aspetta non mostri nulla (M2). La riga
    # che scrive muta due cose insieme: intercetta, non isola.
    riga("worker-scrive-il-taccuino", "client, passo 1", "M3",
         [(SW, "function rigaNelTaccuino(", '.transaction(TABELLA, "readonly")',
           '.transaction(TABELLA, "readwrite")'),
          (SW, "function rigaNelTaccuino(", "const lettura = archivio.index(INDICE).getAll(",
           "archivio.clear();\n          const lettura = archivio.index(INDICE).getAll(")],
         "vitest", [T_SW], ["il worker non scrive nel taccuino"]),
    riga("worker-crea-il-db", "client, passo 1", "M2",
         [(SW, "richiesta.onupgradeneeded = function () {", "richiesta.transaction.abort();", "void 0;")],
         "vitest", [T_SW], ["database assente: resta il testo pubblicato, e il worker non lo crea"]),
    riga("worker-blocca-schema", "client, passo 1", "M2",
         [(SW, "function chiudiConnessione() {", "connessione.close();", "void connessione;")],
         "vitest", [T_SW],
         ["il worker chiude il database: un aggiornamento dello schema non resta bloccato"]),
    riga("worker-senza-tempo-massimo", "client, passo 1", "M2",
         [(SW, "function rigaNelTaccuino(",
           "timer = setTimeout(function () { fine(null); }, ATTESA_TACCUINO_MS);", "timer = null;")],
         "vitest", [T_SW], ["una lettura che non risponde: allo scadere resta il testo pubblicato"]),
    # Il tocco (14): Oggi sotto lo scope, mai /oggi assoluto; una finestra
    # aperta viene avanti e basta.
    riga("worker-click-assoluto", "client, passo 1", "--",
         [(SW, "function urlOggi(", 'new URL("oggi", self.registration.scope)',
           'new URL("/oggi", self.registration.scope)')],
         "vitest", [T_SW],
         ["senza finestre aperte apre Oggi sotto lo scope del worker, non /oggi assoluto"]),
    riga("worker-tocco-doppio", "client, passo 1", "--",
         [(SW, "async function portaInPrimoPiano(", "        await finestra.focus();\n        return;\n",
           "        await finestra.focus();\n")],
         "vitest", [T_SW],
         ["con una finestra aperta la porta in primo piano, senza navigarla ne aprirne un'altra"]),
    # La domanda della pagina prima dell iscrizione, nei due versi.
    riga("worker-risposta-muta", "client, passo 1", "--",
         [(SW, 'self.addEventListener("message",',
           "porta.postMessage({ tipo: DOMANDA_PRONTO, versione: VERSIONE_PROTOCOLLO });", "void porta;")],
         "vitest", [T_SW], ["risponde sulla porta che riceve, con la versione del protocollo"]),
    riga("worker-risponde-a-tutto", "client, passo 1", "--",
         [(SW, 'self.addEventListener("message",', " || dati.tipo !== DOMANDA_PRONTO) return;", ") return;")],
         "vitest", [T_SW], ["non risponde ad altri messaggi"]),
    # Le copie che il test tiene: il testo neutro (27), il tag dei timer di
    # pagina, e la riga di vite.config.js che carica il worker (14). Senza la
    # riga il worker non c e, e un push non mostra nulla (M2).
    riga("worker-testo-neutro-divergente", "client, passo 1", "--",
         [(SW, "const TITOLO_NEUTRO", "Apri l'app per controllare i promemoria.", "Apri l'app.")],
         "vitest", [T_SW],
         ["il testo di un push illeggibile e quello dell'avviso neutro del server (decisione 27)"]),
    riga("worker-tag-divergente", "client, passo 1", "--",
         [(SW, "function tagDose(", '"dose-" + dose.farmaco_id + "-" + dose.dose_numero + "-" + dose.data',
           '"dose-" + dose.farmaco_id + "-" + dose.data + "-" + dose.dose_numero')],
         "vitest", [T_SW], ["il tag di una dose e quello dei timer di pagina (services/notifications.js)"]),
    riga("worker-non-incluso", "client, passo 1", "M2",
         [("vite.config.js", "workbox: {", 'importScripts: ["sw-push.js"],', "")],
         "vitest", [T_SW], ["vite.config.js carica il worker con una riga (decisione 14)"]),
    # L ultima riga di ogni notifica del worker (decisione 8 del 2026-11-04):
    # l istante che il server ha messo nel push (D1), l ora del telefono senza
    # un istante leggibile (D2), la stessa riga dei timer di pagina. Regola 1
    # della sessione: una riga che non si compone non costa la notifica, che
    # parte senza; senza la guardia il push non mostra nulla (M2).
    riga("worker-ultima-riga-senza-guardia", "decisione 8, 2026-11-04", "M2",
         [(SW, "async function mostra(", "      aggiungiUltimaRiga(notifica);\n    } catch {",
           "      aggiungiUltimaRiga(notifica);\n    } finally {")],
         "vitest", [T_SW],
         ["regola 1: un'ultima riga che non si compone non costa la notifica, che parte senza, "
          "e una dose resta una dose"]),
    riga("worker-ultima-riga-dal-telefono", "decisione 8, 2026-11-04", "--",
         [(SW, "function aggiungiUltimaRiga(", "rigaInvio(notifica.inviato) || rigaInvio(Date.now())",
           "rigaInvio(Date.now())")],
         "vitest", [T_SW],
         ["un push di dose porta l'istante che il server ci ha messo, nell'ora del telefono (D1)"]),
    riga("worker-ultima-riga-senza-ripiego", "decisione 8, 2026-11-04", "--",
         [(SW, "function aggiungiUltimaRiga(", "rigaInvio(notifica.inviato) || rigaInvio(Date.now())",
           "rigaInvio(notifica.inviato)")],
         "vitest", [T_SW],
         ["un push senza un istante dell'invio leggibile (da un server non ancora aggiornato) "
          "porta l'ora in cui il telefono lo mostra (D2)"]),
    # Decisione 3 del 2026-11-13: uno spazio solo prima del trattino. La
    # mutazione rimette i due spazi di prima nel solo worker.
    riga("worker-ultima-riga-divergente", "decisione 8, 2026-11-04; decisione 3, 2026-11-13", "--",
         [(SW, "function rigaInvio(", '" - "', '"  - "')],
         "vitest", [T_SW], ["l'ultima riga del worker e quella dei timer di pagina (domain/promemoria.js)"]),
    # Client del canale, passo 2: iscrizione e rinnovo. Ci si iscrive, o si
    # conferma, solo se il worker attivo risponde: un worker che non mostra i
    # push fa estinguere la subscription a iOS (S11). Nei due versi: un
    # canale che non si accende mai e anch esso M2.
    riga("canale-iscrive-senza-worker", "client, passo 2", "M2",
         [(CPU, "async function leggiPreparazione() {",
           "if (!(await chiediAlWorker(registrazione, attesaWorkerMs))) {", "if (false) {")],
         "vitest", [T_CPU],
         ["worker muto: nessuna iscrizione nel tocco", "worker muto: nessuna iscrizione e nessun PUT",
          "worker muto con una subscription gia presente: non la conferma"]),
    riga("canale-worker-mai-pronto", "client, passo 2", "M2",
         [(CPU, "export function chiediAlWorker(",
           "&& dati.tipo === DOMANDA_PRONTO && dati.versione === VERSIONE_PROTOCOLLO", "&& false")],
         "vitest", [T_CPU],
         ["il worker vero risponde alla domanda: pronto",
          "toggle acceso e nessuna subscription: nuova iscrizione, poi il PUT"]),
    # Senza chiave nessuna iscrizione (15): una subscription su una chiave
    # inventata sarebbe confermata e non riceverebbe nulla. Nei due versi.
    riga("canale-senza-chiave-iscrive", "client, passo 2", "M2",
         [(CPU, "async function leggiPreparazione() {",
           "return { registrazione, motivo: M.CHIAVE, dettaglio: dettaglioDi(errore) };",
           "testo = 'B' + 'A'.repeat(86);")],
         "vitest", [T_CPU],
         ["senza chiave nessuna iscrizione nel tocco", "senza chiave: nessuna iscrizione, e lo stato lo dice"]),
    riga("canale-chiave-mai-letta", "client, passo 2", "M2",
         [(CPU, "async function leggiPreparazione() {", "testo = await rete.leggiChiave();",
           "testo = await Promise.reject(new Error('mutazione'));")],
         "vitest", [T_CPU],
         ["toggle acceso e nessuna subscription: nuova iscrizione, poi il PUT",
          "dopo il tocco il PUT conferma la subscription, con il device_id"]),
    # La chiave della subscription: un altra chiave si rifa (una subscription
    # legata alla vecchia sarebbe confermata e muta), la stessa no.
    riga("canale-chiave-diversa-tenuta", "client, passo 2", "M2",
         [(CPU, "export function stessaChiave(", "if (legata[i] !== chiave[i]) return false;",
           "if (legata[i] !== chiave[i]) return true;")],
         "vitest", [T_CPU],
         ["subscription legata a un altra chiave: si disfa e se ne fa una nuova, poi il PUT"]),
    riga("canale-stessa-chiave-rifatta", "client, passo 2", "--",
         [(CPU, "async function eseguiRinnovo(voluto) {",
           "if (iscrizione && stessaChiave(iscrizione, p.chiave) === false) {", "if (iscrizione) {")],
         "vitest", [T_CPU],
         ["subscription legata alla stessa chiave: solo il PUT che la conferma",
          "subscription che non dice la sua chiave: si tiene e si conferma"]),
    # Toggle spento o permesso revocato: unsubscribe e DELETE. Nei due versi:
    # un rinnovo a toggle acceso non disfa la subscription.
    riga("canale-spento-resta-iscritto", "client, passo 2", "--",
         [(CPU, "async function annulla(iscrizione) {", "await iscrizione.unsubscribe();", "void iscrizione;")],
         "vitest", [T_CPU],
         ["toggle spento con una subscription sul telefono: unsubscribe e DELETE", "unsubscribe e DELETE",
          "permesso revocato con una subscription sul telefono: unsubscribe e DELETE, e il motivo"]),
    riga("canale-spento-senza-delete", "client, passo 2", "--",
         [(CPU, "async function annulla(iscrizione) {", "await rete.revocaIscrizione(id);", "void id;")],
         "vitest", [T_CPU],
         ["toggle spento con una subscription sul telefono: unsubscribe e DELETE", "unsubscribe e DELETE",
          "il DELETE anche senza subscription sul telefono: il server puo averne una attiva"]),
    riga("canale-permesso-ignorato", "client, passo 2", "--",
         [(CPU, "async function eseguiRinnovo(voluto) {",
           "if (!voluto || piattaforma.permesso() !== 'granted') {", "if (!voluto) {")],
         "vitest", [T_CPU],
         ["permesso revocato con una subscription sul telefono: unsubscribe e DELETE, e il motivo"]),
    riga("canale-acceso-disfatto", "client, passo 2", "M2",
         [(CPU, "async function eseguiRinnovo(voluto) {",
           "if (!voluto || piattaforma.permesso() !== 'granted') {", "if (true) {")],
         "vitest", [T_CPU],
         ["subscription legata alla stessa chiave: solo il PUT che la conferma",
          "toggle acceso e nessuna subscription: nuova iscrizione, poi il PUT"]),
    # Modalita locale: il canale non esiste, nessuna chiamata a /api/push.
    riga("canale-modalita-locale", "client, passo 2", "--",
         [(CPU, "function rinnova({ voluto } = {}) {",
           "if (!inModalitaApi()) return Promise.resolve(null);", "void inModalitaApi;")],
         "vitest", [T_CPU], ["nessuna chiamata a /api/push e nessuna iscrizione"]),
    # Un rinnovo alla volta: due richieste uguali in attesa sono una sola,
    # una diversa gira dopo. Nei due versi.
    riga("canale-rinnovo-doppio", "client, passo 2", "--",
         [(CPU, "function rinnova({ voluto } = {}) {",
           "if (rinnovoInAttesa !== null && rinnovoInAttesa.valore === valore) return rinnovoInAttesa.turno;",
           "void rinnovoInAttesa;")],
         "vitest", [T_CPU], ["due richieste uguali mentre una aspetta: un solo rinnovo"]),
    riga("canale-rinnovo-fuso-sempre", "client, passo 2", "--",
         [(CPU, "function rinnova({ voluto } = {}) {",
           "if (rinnovoInAttesa !== null && rinnovoInAttesa.valore === valore) return rinnovoInAttesa.turno;",
           "if (rinnovoInAttesa !== null) return rinnovoInAttesa.turno;")],
         "vitest", [T_CPU], ["una richiesta diversa non si fonde: gira dopo, nell ordine"]),
    # Ratifica A del 2026-10-01: subscribe() e il primo atto del tocco, la via
    # che S1 ha misurato. Nel servizio e nell hook.
    riga("canale-gesto-attende", "client, passo 2", "--",
         [(CPU, "function iscriviNelGesto() {", SUBSCRIBE_NEL_GESTO, SUBSCRIBE_DOPO_ATTESA)],
         "vitest", [T_CPU],
         ["a preparazione completa subscribe() parte dentro la chiamata, prima di ogni attesa"]),
    riga("toggle-gesto-attende", "client, passo 2", "--",
         [(UNO, "const requestEnable = useCallback(async () => {",
           "    const gesto = typeof canale?.iscriviNelGesto",
           "    await Promise.resolve();\n    const gesto = typeof canale?.iscriviNelGesto")],
         "vitest", [T_UNO],
         ["subscribe e il primo atto del tocco: prima di ogni attesa, e senza requestPermission"]),
    riga("toggle-senza-preparazione", "client, passo 2", "--",
         [(UNO, "// The channel gets ready before any tap needs it.", "      canale?.prepara?.();",
           "      void canale;")],
         "vitest", [T_UNO], ["all ingresso nella sezione il canale si prepara"]),
    riga("toggle-spento-resta-iscritto", "client, passo 2", "--",
         [(UNO, "const disable = useCallback(async () => {", "    await actions.spegniCanale?.();",
           "    void actions;")],
         "vitest", [T_UNO], ["toggle spento: anche il canale si spegne"]),
    riga("revoca-resta-iscritta", "client, passo 2", "--",
         [(UNO, "function checkRevocation() {", "        actions.spegniCanale?.();", "        void actions;")],
         "vitest", [T_UNO], ["permesso revocato: anche il canale si spegne"]),
    # Il cablaggio: rinnovo a ogni rientro e all apertura; l apertura non
    # aspetta il canale e il canale non la rompe mai (15): M2.
    riga("canale-rinnovo-al-rientro", "client, passo 2", "--",
         [(ACX, "const onForegroundEvent = () => {", "        actions.rinnovaCanale();", "        void actions;")],
         "vitest", [T_ACX], ["visibilitychange chiede un rinnovo, col valore del toggle"]),
    riga("canale-rinnovo-all-avvio", "client, passo 2", "--",
         [(ACT, "// Client of the reminder channel, step 2: the renewal at the opening.",
           "void rinnovaCanale({ voluto: impostazioni.notifiche_attive === 1 });", "void impostazioni;")],
         "vitest", [T_ACAN], ["dopo INIT_SUCCESS, col valore del toggle appena caricato"]),
    riga("canale-avvio-senza-guardia", "client, passo 2", "M2",
         [(ACT, "// Client of the reminder channel, step 2: the renewal at the opening.",
           "void rinnovaCanale({ voluto: impostazioni.notifiche_attive === 1 });",
           "await services.canale.rinnova({ voluto: impostazioni.notifiche_attive === 1 });")],
         "vitest", [T_ACAN], ["un canale che rifiuta o lancia non rompe l apertura: nessun INIT_ERROR"]),
    # L id del telefono: uno che non resta scritto non si usa.
    riga("canale-device-id-instabile", "client, passo 2", "--",
         [(RCAN, "export function deviceId() {", "return leggiDeviceId() === nuovo ? nuovo : null;",
           "return nuovo;")],
         "vitest", [T_RCAN], ["uno storage che non tiene la scrittura non da alcun id"]),
    # Decisione 10 A: il tocco di un timer di pagina porta avanti la finestra e
    # non la naviga. Nei due versi.
    riga("timer-tocco-naviga", "client, passo 2", "--",
         [(NOTI, "notif.onclick = () => {", "try { window.focus(); } catch { /* noop */ }",
           "try { window.focus(); } catch { /* noop */ }\n"
           "          try { window.location.href = '/oggi'; } catch { /* noop */ }")],
         "vitest", [T_TOC], ["non naviga la finestra: puo avere un modulo non salvato"]),
    riga("timer-tocco-senza-focus", "client, passo 2", "--",
         [(NOTI, "notif.onclick = () => {", "try { window.focus(); } catch { /* noop */ }", "void 0;")],
         "vitest", [T_TOC], ["porta avanti la finestra"]),
    # Ratifica A del 2026-10-01: i timer di pagina si riarmano sullo stato
    # applicato (effetto di AppContext). Le sedi di maybeReschedule leggono
    # stateRef un render indietro: misurato, all apertura a freddo non armano
    # nulla e dopo addFarmaco riarmano il piano senza il farmaco nuovo (M2).
    riga("effetto-apertura-non-arma", "client, passo 3", "M2",
         [(ACX, "// Ratification A of 2026-10-01 (client of the reminder channel, step 3):",
           "    rescheduleAllNotifications(state, services.notifications);", "    void state;")],
         "vitest", [T_ACR],
         ["all apertura a freddo la dose di oggi e armata, senza alcun evento",
          "un farmaco aggiunto ha la sua dose armata, senza alcun evento"]),
    # Condizione di Roberto alla ratifica A: un riarmo non fa ripartire
    # l avviso di una dose gia mostrata (M1), nei due versi: i riarmi prima
    # dello scatto non lo impediscono (M2), e una dose spostata a un istante
    # nuovo si arma per il nuovo (M2).
    riga("timer-riarmo-riparte", "client, passo 3", "M1",
         [(NOTI, "function scheduleNotification(",
           "    if (fired.has(firma)) return; // already shown: a re-arm never starts it again",
           "    void firma;")],
         "vitest", [T_NOTI],
         ["dopo lo scatto un riarmo non lo fa ripartire, nemmeno con l orologio un poco indietro"]),
    riga("timer-riarmo-bloccato", "client, passo 3", "M2",
         [(NOTI, "function scheduleNotification(", "    if (fired.has(firma)) return;", "    if (firma) return;")],
         "vitest", [T_NOTI], ["i riarmi prima dello scatto non lo impediscono: un solo avviso, all istante"]),
    # S2b, rilievo 2 di S2: la chiave del timer si chiama `tag`, non piu
    # entryKey; le tre sedi qui sotto seguono il nome, la mutazione e la stessa.
    riga("timer-riarmo-per-dose", "client, passo 3", "M2",
         [(NOTI, "function scheduleNotification(", "const firma = `${tag}|${fireAt}`;",
           "const firma = tag;")],
         "vitest", [T_NOTI], ["una dose spostata a un istante nuovo si arma per il nuovo"]),
    # Un solo avviso per dose anche quando due riarmi si susseguono, come
    # all accensione del toggle (il thunk e l effetto): lo tengono cancelAll,
    # che svuota i timer pendenti, e la sostituzione per tag. Ciascuno basta
    # da solo, quindi ciascuno ha la sua riga sul suo test, e il pin di
    # percorso arrossa solo se cadono entrambi: quella riga muove due
    # variabili, intercetta e non isola.
    riga("timer-cancelall-non-svuota", "client, passo 3", "M1",
         [(NOTI, "function cancelAll() {", "      clearTimeout(timeoutId);", "      void timeoutId;")],
         "vitest", [T_NOTI], ["cancelAll clears all pending timers, no leak"]),
    riga("timer-tag-non-sostituisce", "client, passo 3", "M1",
         [(NOTI, "function scheduleNotification(", "      clearTimeout(pending.get(tag));",
           "      void tag;")],
         "vitest", [T_NOTI], ["tag-based replacement: rescheduling same tag cancels previous timer"]),
    riga("timer-riarmo-doppio", "client, passo 3", "M1",
         [(NOTI, "function cancelAll() {", "      clearTimeout(timeoutId);", "      void timeoutId;"),
          (NOTI, "function scheduleNotification(", "      clearTimeout(pending.get(tag));",
           "      void tag;")],
         "vitest", [T_NOTI], ["i riarmi prima dello scatto non lo impediscono: un solo avviso, all istante"]),
    # L ultima riga dei timer di pagina (decisione 8 del 2026-11-04, D3): l ora
    # in cui il timer scatta, non l istante per cui era armato. Regola 1 della
    # sessione: senza la guardia lo scatto muore prima del costruttore (M2).
    riga("timer-ultima-riga-dall-istante-armato", "decisione 8, 2026-11-04", "--",
         [(NOTI, "function scheduleNotification(", "const riga = rigaInvio(Date.now());",
           "const riga = rigaInvio(fireAt);")],
         "vitest", [T_NOTI],
         ["un timer di pagina chiude con l ultima riga, con l ora in cui scatta e non quella per cui era armato"]),
    riga("timer-ultima-riga-senza-guardia", "decisione 8, 2026-11-04", "M2",
         [(NOTI, "function scheduleNotification(",
           "      } catch { /* the notification leaves without its last line */ }",
           "      } finally { /* the notification leaves without its last line */ }")],
         "vitest", [T_NOTI], ["regola 1: un ultima riga che non si compone non costa la notifica, che parte senza"]),
    # Il calendario pubblicato (passo 3). La chiave e quella che buildLogWrite
    # proietta: la passata rilegge il log per quella chiave, e una chiave che
    # scivola legge la riga di un altra dose (M1). Le tre righe nominate dalla
    # struttura approvata.
    riga("calendario-data-dall-istante", "client, passo 3", "M1",
         [(PUB, "export function vociDelCalendario(", "data: entry.dateStr,",
           "data: localDateStr(new Date(istante)),")],
         "vitest", [T_PUB],
         ["dal calendario al log: ogni voce ha la chiave della riga che la sua transizione scrive",
          "la dose di ieri ricalcolata a oggi: la data e quella del log, l istante e oggi"]),
    riga("calendario-dose-numero", "client, passo 3", "M1",
         [(PUB, "export function vociDelCalendario(", "dose_numero: entry.orario.dose_numero,",
           "dose_numero: entry.orario.id,")],
         "vitest", [T_PUB],
         ["dal calendario al log: ogni voce ha la chiave della riga che la sua transizione scrive",
          "il numero della dose e quello del log, non dell orario"]),
    riga("calendario-ricalcolata-vuota", "client, passo 3", "--",
         [(PUB, "export function vociDelCalendario(",
           "ora_ricalcolata: oraRicalcolataAlSecondo(entry.ora_ricalcolata),",
           "ora_ricalcolata: oraRicalcolataAlSecondo(entry.ora_ricalcolata ?? `${entry.dateStr}T${entry.ora_prevista}`),")],
         "vitest", [T_PUB],
         ["una dose prevista pubblica ora_ricalcolata vuota",
          "dal calendario al log: ogni voce ha la chiave della riga che la sua transizione scrive"]),
    riga("calendario-chiusa-pubblicata", "client, passo 3", "M1",
         [(PUB, "function pubblicabile(entry) {",
           "if (!entry || (entry.stato !== 'prevista' && entry.stato !== 'ricalcolata')) return false;",
           "if (!entry) return false;")],
         "vitest", [T_PUB],
         ["le dosi chiuse sul telefono non entrano: presa, saltata, sospesa",
          "dal log al calendario: una dose chiusa esce, la ricalcolata resta con la sua riga"]),
    # L avviso di fine (12): fuori dal sonno, con la tolleranza del server e
    # mai una copia, e anche senza voci.
    riga("calendario-avviso-nel-sonno", "client, passo 3", "--",
         [(PUB, "export function fuoriDalSonno(",
           "if (avvisoMs < fine && avvisoMs + finestraMs > inizio) return fine;", "void inizio;")],
         "vitest", [T_PUB],
         ["un avviso la cui finestra tocca il sonno va alla sveglia",
          "senza voci l avviso parte dalla fine dell orizzonte, con la regola del sonno"]),
    riga("calendario-tolleranza-copiata", "client, passo 3", "--",
         [(PUB, "export function componiCalendario(", "const tolleranzaMs = tolleranzaMin * MINUTO_MS;",
           "const tolleranzaMs = 20 * MINUTO_MS;")],
         "vitest", [T_PUB],
         ["l avviso e l ultima voce piu la tolleranza letta dal server, e l entro altrettanto dopo"]),
    riga("calendario-senza-voci", "client, passo 3", "--",
         [(PUB, "export function componiCalendario(", ": orizzonte;", ": 1;")],
         "vitest", [T_PUB], ["senza voci l avviso parte dalla fine dell orizzonte, con la regola del sonno"]),
    # Il testo della dose (32 A): mai uno stato (I1), sempre l ora, nei limiti
    # del server, uguale sul timer di pagina.
    riga("testo-asserisce-stato", "client, passo 3", "M1",
         [(PRO, "const INVITO =", "\"Apri l'app per procedere.\"",
           "\"Non ancora presa: apri l'app per registrarla.\"")],
         "vitest", [T_PRO], ["non asserisce mai uno stato della dose (I1), qualunque esso sia"]),
    # Decisione 8 del 2026-11-04: l invito della dose e "per procedere", e
    # l ultima riga ha la forma decisa, nell ora locale del telefono; dalla
    # decisione 3 del 2026-11-13 con uno spazio solo prima del trattino.
    riga("testo-invito-di-prima", "decisione 8, 2026-11-04", "--",
         [(PRO, "const INVITO =", "\"Apri l'app per procedere.\"", "\"Apri l'app per controllare.\"")],
         "vitest", [T_PRO],
         ["decisione 8: il banner di Assonal delle 12:30, lontano dai pasti, invita a procedere"]),
    riga("riga-invio-spazio-doppio", "decisione 3, 2026-11-13", "--",
         [(PRO, "export function rigaInvio(", "`PharmaTimer h.${ora} - ${giorno}`",
           "`PharmaTimer h.${ora}  - ${giorno}`")],
         "vitest", [T_PRO], ["l esempio di Roberto: un push mandato alle 12:31 del 04/11/2026"]),
    riga("riga-invio-in-utc", "decisione 8, 2026-11-04", "--",
         [(PRO, "export function rigaInvio(", "dueCifre(quando.getHours())", "dueCifre(quando.getUTCHours())")],
         "vitest", [T_PRO],
         ["nell ora locale del telefono, non in UTC: le 23:30 UTC del 04/11 sono le 00:30 del 05/11 a Roma"]),
    riga("testo-senza-ora", "client, passo 3", "--",
         [(PRO, "export function testoDose(",
           "`Dose delle ${dueCifre(quando.getHours())}:${dueCifre(quando.getMinutes())}`", "'Dose'")],
         "vitest", [T_PRO], ["titolo il nome, corpo l ora, la relazione col pasto e l invito"]),
    riga("testo-fuori-misura", "client, passo 3", "M2",
         [(PRO, "function tronca(", "return testo.length <= massimo ? testo : `${testo.slice(0, massimo - 3)}...`;",
           "return testo;")],
         "vitest", [T_PRO], ["i campi restano nei limiti del server, anche con dati fuori misura"]),
    riga("testo-timer-diverso", "client, passo 3", "--",
         [(NOTI, "function showDoseNotification(", "title: titolo, body: corpo",
           "title: titolo, body: 'Promemoria farmaco'")],
         "vitest", [T_NOTI], ["showDoseNotification builds dose-tag and uses the text of the push, with the meal relation"]),
    # Il ciclo di pubblicazione: l invariato non si ripubblica (Q-SYNC) e il
    # cambiato si; vince l ultimo stato; un errore non segna pubblicato; la
    # tolleranza e del server; in modalita locale nulla.
    riga("pubblica-invariato-ripubblicato", "client, passo 3", "--",
         [(CPU, "async function eseguiPubblicazione(stato) {",
           "if (giaPubblicata(firma)) return esitoPubblicazione(P.INVARIATA);", "void giaPubblicata;")],
         "vitest", [T_CPU], ["il contenuto invariato non si ripubblica, e non legge nemmeno lo stato"]),
    riga("pubblica-mai-ripubblicato", "client, passo 3", "M2",
         [(CPU, "async function eseguiPubblicazione(stato) {", "if (giaPubblicata(firma)) return",
           "if (ultimaFirma !== null) return")],
         "vitest", [T_CPU], ["un contenuto cambiato si ripubblica"]),
    riga("pubblica-vince-il-primo", "client, passo 3", "M2",
         [(CPU, "function pubblica(stato) {", "pubblicazioneInAttesa.stato = stato;", "void stato;")],
         "vitest", [T_CPU], ["mentre una aspetta vince l ultimo stato chiesto"]),
    riga("pubblica-errore-segna-pubblicato", "client, passo 3", "M2",
         [(CPU, "async function eseguiPubblicazione(stato) {",
           "      await rete.pubblicaCalendario({ device_id: id, ...calendario });",
           "      ricordaPubblicata(firma);\n      await rete.pubblicaCalendario({ device_id: id, ...calendario });")],
         "vitest", [T_CPU], ["un errore non riprova da solo: il record lo dice, e la richiesta dopo riprova"]),
    riga("pubblica-tolleranza-fissa", "client, passo 3", "--",
         [(CPU, "async function eseguiPubblicazione(stato) {", "tolleranzaMin: statoServer?.tolleranza_min,",
           "tolleranzaMin: 20,")],
         "vitest", [T_CPU], ["la tolleranza e quella del server, letta nello stesso ciclo"]),
    riga("pubblica-modalita-locale", "client, passo 3", "--",
         [(CPU, "function pubblica(stato) {", "if (!inModalitaApi()) return Promise.resolve(null);",
           "void inModalitaApi;")],
         "vitest", [T_CPU], ["nessuna chiamata a /api/push e nessuna iscrizione"]),
    # Le sedi della pubblicazione: l effetto sullo stato applicato (ratifica
    # A) e il rientro in primo piano; a toggle spento nulla.
    riga("effetto-non-pubblica", "client, passo 3", "M2",
         [(ACX, "// Ratification A of 2026-10-01 (client of the reminder channel, step 3):",
           "    actions.pubblicaCanale(state);", "    void state;")],
         "vitest", [T_ACR],
         ["all apertura a freddo il calendario si pubblica, senza alcun evento",
          "un farmaco aggiunto ripubblica il calendario con la sua dose, senza alcun evento"]),
    riga("rientro-non-pubblica", "client, passo 3", "--",
         [(ACX, "const onForegroundEvent = () => {", "        actions.pubblicaCanale(stateRef.current);",
           "        void stateRef;")],
         "vitest", [T_ACX], ["visibilitychange pubblica il calendario, sullo stato di adesso"]),
    riga("pubblica-senza-toggle", "client, passo 3", "--",
         [(ACT, "function pubblicaCanale(stato) {", "stato.impostazioni?.notifiche_attive !== 1", "false")],
         "vitest", [T_ACAN], ["a toggle spento o app non pronta nessuna pubblicazione"]),
    # Il battito (passo 4; condizione della 9, soglia della 33 B): mai un OK
    # vecchio. La soglia nei due versi; l eta cresce col tempo del telefono, il
    # maggiore dei due orologi; un valore che non si legge non e un OK (M2).
    riga("battito-soglia-larga", "client, passo 4", "M2",
         [(STC, "export const SOGLIA_BATTITO_MS", "5 * 60_000", "60 * 60_000")],
         "vitest", [T_STC], ["oltre la soglia: non verificati, dalle l ora dell ultima passata"]),
    riga("battito-soglia-stretta", "client, passo 4", "--",
         [(STC, "export const SOGLIA_BATTITO_MS", "5 * 60_000", "3 * 60_000")],
         "vitest", [T_STC], ["cinque minuti meno un secondo di eta: attivi"]),
    riga("battito-senza-trascorso", "client, passo 4", "M2",
         [(STC, "export function valutaCanale(", "const eta = battito.eta_ms + trascorso(lettura, adesso);",
           "const eta = battito.eta_ms;")],
         "vitest", [T_STC],
         ["oltre la soglia: non verificati, dalle l ora dell ultima passata",
          "l eta cresce col tempo passato sul telefono dopo la lettura"]),
    riga("battito-solo-monotono", "client, passo 4", "M2",
         [(STC, "export function trascorso(",
           "[adesso?.mono - lettura?.lettoMono, adesso?.ms - lettura?.lettoMs]", "[adesso?.mono - lettura?.lettoMono]")],
         "vitest", [T_STC], ["un salto avanti della parete lo invecchia"]),
    riga("battito-solo-parete", "client, passo 4", "M2",
         [(STC, "export function trascorso(",
           "[adesso?.mono - lettura?.lettoMono, adesso?.ms - lettura?.lettoMs]", "[adesso?.ms - lettura?.lettoMs]")],
         "vitest", [T_STC], ["un salto indietro della parete non ringiovanisce il battito"]),
    riga("battito-illeggibile-ok", "client, passo 4", "M2",
         [(STC, "export function valutaCanale(", "if (!(eta <= SOGLIA_BATTITO_MS))", "if (eta > SOGLIA_BATTITO_MS)")],
         "vitest", [T_STC], ["orologi che non si leggono non danno un OK"]),
    # Non attivi quando sappiamo che i promemoria non arrivano (Roberto,
    # 2026-10-01): ciascun motivo, e la parola che lo dice.
    riga("stato-spento-ignorato", "client, passo 4", "M2",
         [(STC, "export function valutaCanale(",
           "if (risposta.canale?.attivo !== true) return esito(E.NON_ATTIVI, P.CANALE_SPENTO);", "void 0;")],
         "vitest", [T_STC],
         ["canale spento sul server", "cio che sappiamo vince su cio che non sappiamo: canale spento e battito vecchio"]),
    riga("stato-mai-partita-ignorata", "client, passo 4", "M2",
         [(STC, "export function valutaCanale(",
           "if (battito === null) return esito(E.NON_ATTIVI, P.PASSATA_MAI_PARTITA);",
           "if (battito === null) return esito(E.ATTIVI);")],
         "vitest", [T_STC], ["passata mai partita"]),
    riga("stato-esito-ignorato", "client, passo 4", "M2",
         [(STC, "export function valutaCanale(",
           "if (battito.esito !== 'ok') return esito(E.NON_ATTIVI, P.ESITO_PASSATA);", "void 0;")],
         "vitest", [T_STC], ["ultima passata con esito non ok"]),
    riga("stato-iscrizione-ignorata", "client, passo 4", "M2",
         [(STC, "export function valutaCanale(", "if (!iscritto) return esito(E.NON_ATTIVI, P.NON_ISCRITTO);",
           "void iscritto;")],
         "vitest", [T_STC], ["questo telefono non iscritto: assente, spento, o senza id"]),
    riga("stato-noto-come-dubbio", "client, passo 4", "--",
         [(STC, "export function valutaCanale(", "return esito(E.NON_ATTIVI, P.CANALE_SPENTO);",
           "return esito(E.NON_VERIFICATI, P.CANALE_SPENTO);")],
         "vitest", [T_STC], ["canale spento sul server"]),
    # Non aggiornati (aggiunta di Roberto al passo 4), nei due versi.
    riga("stato-pubblicazione-ignorata", "client, passo 4", "M2",
         [(STC, "export function valutaCanale(", "if (pubblicazione?.esito === 'non_pubblicata') {", "if (false) {")],
         "vitest", [T_STC], ["una pubblicazione fallita accende, con l ora dell ultima riuscita"]),
    riga("stato-pubblicazione-perpetua", "client, passo 4", "--",
         [(STC, "export function valutaCanale(", "if (pubblicazione?.esito === 'non_pubblicata') {",
           "if (pubblicazione != null) {")],
         "vitest", [T_STC], ["una pubblicazione riuscita, o invariata, spegne"]),
    # Le parole: ciascuna nei due versi; un 201 e accettato, mai consegnato
    # (M3 sul registro del canale, decisione 2).
    riga("testo-non-attivi-sfumato", "client, passo 4", "--",
         [(TES, "export function testoStatoCanale(",
           "if (esito === 'non_attivi') return `${CANALE_TITOLO} non attivi.`;",
           "if (esito === 'non_attivi') return `${CANALE_TITOLO} non verificati.`;")],
         "vitest", [T_TES], ["non attivi: lo dice in chiaro, senza ora e senza dubbio"]),
    riga("testo-non-verificati-assertivo", "client, passo 4", "--",
         [(TES, "export function testoStatoCanale(", "      : `${CANALE_TITOLO} non verificati.`;",
           "      : `${CANALE_TITOLO} non attivi.`;")],
         "vitest", [T_TES], ["non verificati: solo quando non sappiamo, con l ora se la sappiamo"]),
    riga("testo-non-aggiornati-confuso", "client, passo 4", "--",
         [(TES, "export function testoStatoCanale(", "non aggiornati dalle", "non verificati dalle")],
         "vitest", [T_TES], ["non aggiornati: il server tiene il calendario di prima"]),
    riga("testo-consegnato", "client, passo 4", "M3",
         [(TES, "const STATI_INVIO = Object.freeze({", "accettato: 'accettato',", "accettato: 'consegnato',")],
         "vitest", [T_TES, T_IMP],
         ["un 201 e accettato, mai consegnato", "un 201 si legge accettato, mai consegnato"]),
    # La riga di Oggi: solo quando lo stato non e OK, nei due versi; il tocco
    # iscrive dentro il gesto (ratifica A).
    riga("riga-ok-mostrata", "client, passo 4", "--",
         [(TES, "export function testoRigaCanale(",
           "if (valutazione == null || valutazione.esito === 'attivi') return null;",
           "if (valutazione == null) return null;")],
         "vitest", [T_RIGA], ["attivi: nessuna riga"]),
    riga("riga-taciuta", "client, passo 4", "M2",
         [(RIGA, "export default function RigaCanale() {", "  if (testo === null) return null;", "  return null;")],
         "vitest", [T_RIGA],
         ["non attivi: la riga lo dice in chiaro", "non verificati: battito vecchio",
          "non aggiornati: l ultima pubblicazione non e arrivata"]),
    riga("riga-tocco-non-nel-gesto", "client, passo 4", "--",
         [(RIGA, "export default function RigaCanale() {",
           "        void verificaCanale({ services, actions, valutazione });",
           "        void Promise.resolve().then(() => verificaCanale({ services, actions, valutazione }));")],
         "vitest", [T_RIGA],
         ["telefono non iscritto: subscribe e il primo atto del tocco, poi la conferma e la rilettura"]),
    # Le letture dello stato: orologi prima della richiesta (mai un OK
    # vecchio), in coda dopo il rinnovo, una alla volta; all ingresso delle
    # viste, al rientro, dopo una pubblicazione col PUT; mai al tick (Q-SYNC);
    # a toggle spento nessuna.
    riga("lettura-orologi-dopo", "client, passo 4", "M2",
         [(CPU, "function leggiStato() {",
           "      const lettoMono = orologi.mono();\n      const lettoMs = orologi.ms();\n      try {\n"
           "        const risposta = await rete.leggiStato();\n",
           "      let lettoMono;\n      let lettoMs;\n      try {\n"
           "        const risposta = await rete.leggiStato();\n"
           "        lettoMono = orologi.mono();\n        lettoMs = orologi.ms();\n")],
         "vitest", [T_CPU], ["i due orologi si leggono prima che la richiesta parta"]),
    riga("lettura-fuori-coda", "client, passo 4", "--",
         [(CPU, "function leggiStato() {", "    attesa.turno = inCoda(async () => {",
           "    attesa.turno = Promise.resolve().then(async () => {")],
         "vitest", [T_CPU], ["una lettura chiesta dopo un rinnovo lo vede: viene dopo il PUT"]),
    riga("lettura-doppia", "client, passo 4", "--",
         [(CPU, "function leggiStato() {", "if (letturaInAttesa !== null) return letturaInAttesa.turno;",
           "void letturaInAttesa;")],
         "vitest", [T_CPU], ["due richieste mentre una aspetta: una lettura"]),
    riga("stato-non-riletto-al-rientro", "client, passo 4", "--",
         [(ACX, "const onForegroundEvent = () => {", "        actions.leggiStatoCanale();", "        void actions;")],
         "vitest", [T_ACX], ["visibilitychange rilegge lo stato del canale"]),
    riga("stato-letto-al-tick", "client, passo 4", "--",
         [(ACX, "const tick = () => {", "      actions.rileggiEsiti();\n    };",
           "      actions.rileggiEsiti();\n      actions.leggiStatoCanale();\n    };")],
         "vitest", [T_ACX], ["il tick non rilegge lo stato del canale: mai a intervalli (Q-SYNC)"]),
    riga("stato-non-riletto-dopo-pubblicazione", "client, passo 4", "--",
         [(ACT, "function pubblicaCanale(stato) {", "        void leggiStatoCanale({ voluto: true });", "        void 0;")],
         "vitest", [T_ACAN],
         ["dopo una pubblicazione che ha fatto il PUT lo stato si rilegge; dopo una invariata no"]),
    riga("stato-riletto-dopo-invariata", "client, passo 4", "--",
         [(ACT, "function pubblicaCanale(stato) {",
           "if (esito && (esito.esito === 'pubblicata' || esito.motivo === 'pubblicazione')) {", "if (esito) {")],
         "vitest", [T_ACAN],
         ["dopo una pubblicazione che ha fatto il PUT lo stato si rilegge; dopo una invariata no"]),
    riga("stato-letto-a-toggle-spento", "client, passo 4", "--",
         [(ACT, "async function leggiStatoCanale(", "    if (!vuole) return null;", "    void vuole;")],
         "vitest", [T_ACAN], ["a toggle spento nessuna lettura"]),
    riga("sezione-non-riletta", "client, passo 4", "--",
         [(IMP, "function SezioneCanale() {", "    actions?.leggiStatoCanale?.();", "    void actions;")],
         "vitest", [T_IMP], ["all ingresso rilegge lo stato; Verifica ora rinnova e rilegge"]),
    riga("oggi-non-riletta", "client, passo 4", "--",
         [(OGGI, "export default function OggiView() {", "    actions?.leggiStatoCanale?.();", "    void actions;")],
         "vitest", [T_OGGI], ["all ingresso nella vista rilegge lo stato del canale, una volta"]),
    # D4, parte client (passo 5): la copy del toggle dice il vero, l avviso
    # all ora della dose e ad app aperta; "poco prima" non lo era.
    riga("copia-avviso-poco-prima", "client, passo 5", "--",
         [(IMP, "{showActiveHint && (", "Avviso all'ora di ogni dose, con l'app aperta.",
           "Avviso poco prima di ogni dose.")],
         "vitest", [T_IMPT], ["standalone + granted + enabled=true \u2192 toggle on, click invoca disable"]),
    # PUT farmaci, nei due versi: valori invariati non sono "non trovato"
    # (rowcount conta le righe cambiate e bloccava il PUT degli orari), e un
    # id inesistente o di un altro utente resta 404.
    riga("farmaci-put-sempre-404", "router farmaci, 404 su valori invariati", "--",
         [(FA, "def update_farmaco(", "        if row is None:\n", "        if True:\n")],
         "pytest", [T_FC], ["test_put_identical_values_then_orari_saved", "test_put_happy_full_replace"]),
    riga("farmaci-put-mai-404", "router farmaci, 404 su valori invariati", "--",
         [(FA, "def update_farmaco(", "        if row is None:\n", "        if False:\n")],
         "pytest", [T_FC], ["test_put_not_found"]),
    riga("farmaci-put-altrui", "router farmaci, 404 su valori invariati", "--",
         [(FA, "def _leggi_farmaco(", '"FROM farmaci WHERE id = %s AND utente_id = %s"',
           '"FROM farmaci WHERE id = %s AND (utente_id = %s OR TRUE)"')],
         "pytest", [T_FC], ["test_put_scope_violation_other_user"]),
    # La guardia d'identita del server nei test (STATO voce 7, decisione 3 del
    # 2026-11-04): aperta, ammetterebbe il Mini della riapertura e un server
    # sconosciuto. Chiusa non si collauda qui: fermerebbe anche la sessione
    # della copia, che il banco legge come HARNESS.
    riga("guardia-server-ammette-chiunque", "guardia d'identita del server, voce 7", "M2",
         [(GUA, "def giudica(", "    if identita.server_uuid not in SERVER_AMMESSI:\n", "    if False:\n")],
         "pytest", [T_GUA], ["test_il_mini_della_riapertura_si_ferma", "test_un_server_sconosciuto_si_ferma"]),
    # Il battito verso il monitor: decisione 1 del 2026-11-13, scelte 3 A e
    # 4 A della F1 del fermo visibile, con la condizione delle 21:41. Una GET
    # sola, senza dati e senza redirect, all indirizzo della configurazione;
    # nessuna senza indirizzo o senza https; un esito che non porta mai
    # l indirizzo; un attesa limitata, in un thread daemon che non tiene vivo
    # il processo. Dal main: solo dopo una passata completa con battito ok,
    # dopo il battito nel DB, dentro il tetto dei 40 s, senza ritentare, e un
    # fallimento che va nel log e basta. Nei due versi dove c e un cancello.
    # M2 dove la mutazione puo ritardare una passata o nascondere un fermo.
    riga("monitor-senza-indirizzo-parte", "decisione 1, 2026-11-13", "--",
         [(MON, "def batti(", "    if not url:\n        return NON_CONFIGURATO\n",
           "    if False:\n        return NON_CONFIGURATO\n")],
         "pytest", [T_MON], ["test_senza_indirizzo_nessuna_richiesta[nessuno]",
                             "test_senza_indirizzo_nessuna_richiesta[vuoto]"]),
    riga("monitor-http-ammesso", "decisione 1, 2026-11-13", "--",
         [(MON, "def batti(", '    if not url.startswith("https://"):\n        return NON_VALIDO\n',
           "    if False:\n        return NON_VALIDO\n")],
         "pytest", [T_MON], ["test_indirizzo_non_https_nessuna_richiesta[http]",
                             "test_indirizzo_non_https_nessuna_richiesta[senza-schema]"]),
    riga("monitor-indirizzo-nell-esito", "decisione 1, 2026-11-13", "--",
         [(MON, "def batti(", "esito[0] = type(exc).__name__", 'esito[0] = f"{type(exc).__name__}: {exc}"')],
         "pytest", [T_MON], ["test_eccezione_solo_il_nome_della_classe"]),
    riga("monitor-attesa-senza-limite", "scelta 4 A, 2026-11-13", "M2",
         [(MON, "def batti(", "filo.join(attesa_s)", "filo.join()")],
         "pytest", [T_MON], ["test_richiesta_appesa_torna_entro_l_attesa"]),
    riga("monitor-due-richieste", "decisione 1, 2026-11-13", "M2",
         [(MON, "def batti(", "            stato = richiedi(url, attesa_s)\n",
           "            richiedi(url, attesa_s)\n            stato = richiedi(url, attesa_s)\n")],
         "pytest", [T_MON], ["test_una_sola_richiesta_all_indirizzo"]),
    riga("monitor-segue-i-redirect", "decisione 1, 2026-11-13", "--",
         [(MON, "def _get(", "allow_redirects=False", "allow_redirects=True")],
         "pytest", [T_MON], ["test_la_get_porta_solo_l_indirizzo"]),
    riga("monitor-get-con-dati", "decisione 1, 2026-11-13", "--",
         [(MON, "def _get(", "allow_redirects=False", 'allow_redirects=False, params={"esito": "ok"}')],
         "pytest", [T_MON], ["test_la_get_porta_solo_l_indirizzo"]),
    riga("monitor-thread-non-daemon", "condizione delle 21:41 sulla scelta 4 A, 2026-11-13", "M2",
         [(MON, "def batti(", "daemon=True", "daemon=False")],
         "pytest", [T_MONP], ["test_con_la_get_appesa_il_processo_della_passata_finisce_entro_l_attesa"]),
    riga("battito-monitor-mai", "scelta 3 A, 2026-11-13", "--",
         [(PIAN, "def main(", "    if firma.motivo is None:\n        _batti_al_monitor(inizio)\n",
           "    if False:\n        _batti_al_monitor(inizio)\n")],
         "pytest", [T_PIAN], ["test_battito_al_monitor_dopo_una_passata_ok"]),
    riga("battito-monitor-con-chiave-assente", "scelta 3 A, 2026-11-13", "M2",
         [(PIAN, "def main(", "    if firma.motivo is None:\n        _batti_al_monitor(inizio)\n",
           "    if True:\n        _batti_al_monitor(inizio)\n")],
         "pytest", [T_PIAN], ["test_nessun_battito_con_la_chiave_assente"]),
    riga("battito-monitor-prima-della-passata", "decisione 1, 2026-11-13", "M2",
         [(PIAN, "def main(", "        conteggi = passata(conn, firma)\n",
           "        _batti_al_monitor(inizio)\n        conteggi = passata(conn, firma)\n")],
         "pytest", [T_PIAN], ["test_battito_al_monitor_dopo_una_passata_ok"]),
    riga("battito-monitor-senza-tetto", "scelta 4 A, 2026-11-13", "M2",
         [(PIAN, "def _batti_al_monitor(", "    if trascorso > LIMITE_BATTITO_S:\n", "    if False:\n")],
         "pytest", [T_PIAN], ["test_battito_oltre_il_tetto_non_parte_e_lo_dice"]),
    riga("battito-monitor-senza-indirizzo-parte", "decisione 1, 2026-11-13", "--",
         [(PIAN, "def _batti_al_monitor(", "    if not url:\n        return\n", "    if False:\n        return\n")],
         "pytest", [T_PIAN], ["test_senza_indirizzo_nessun_battito_e_nessuna_riga"]),
    riga("battito-monitor-ritenta", "decisione 1, 2026-11-13", "M2",
         [(PIAN, "def _batti_al_monitor(", "    esito = monitor.batti(url)\n",
           "    esito = monitor.batti(url)\n    if esito != monitor.OK:\n        esito = monitor.batti(url)\n")],
         "pytest", [T_PIAN], ["test_battito_fallito_solo_nel_log[ConnectTimeout]",
                              "test_battito_fallito_solo_nel_log[http_500]"]),
    riga("battito-monitor-fallito-solleva", "decisione 1, 2026-11-13", "--",
         [(PIAN, "def _batti_al_monitor(", '        _scrivi_log(f"battito al monitor non riuscito: {esito}")\n',
           "        raise RuntimeError(esito)\n")],
         "pytest", [T_PIAN], ["test_battito_fallito_solo_nel_log[ConnectTimeout]",
                              "test_battito_fallito_solo_nel_log[scaduto]"]),
    riga("battito-monitor-indirizzo-nel-log", "decisione 1, 2026-11-13", "--",
         [(PIAN, "def _batti_al_monitor(", '_scrivi_log(f"battito al monitor non riuscito: {esito}")',
           '_scrivi_log(f"battito al monitor non riuscito: {esito} {url}")')],
         "pytest", [T_PIAN], ["test_battito_fallito_solo_nel_log[non_valido]"]),
    riga("monitor-config-validata", "decisione 1, 2026-11-13", "M2",
         [(CFG, "The heartbeat toward the external monitor, decision 1 of 2026-11-13.",
           "MONITOR_URL: str | None = None",
           'MONITOR_URL: str | None = __import__("pydantic").Field(default=None, pattern="^https://")')],
         "pytest", [T_CFG], ["test_settings_monitor_facoltativo_mai_validato"]),
    riga("config-rifiuta-chiavi-sconosciute", "risposta a Roberto, 21:41 del 2026-11-13", "--",
         [(CFG, "model_config = SettingsConfigDict(", 'extra="ignore",', 'extra="forbid",')],
         "pytest", [T_CFG], ["test_settings_chiave_sconosciuta_del_file_ignorata"]),
    # I servizi del Mini in make prod-check: parte 2 del fermo visibile,
    # decisioni del 2026-11-13. La lettura di launchctl print (una sede,
    # deploy/stato_agenti.py: contano le sole righe a un tab, e un codice
    # diverso da 0 e un servizio non caricato) e i verdetti dello script, nei
    # due versi: un LaunchAgent non caricato, quello con KeepAlive fermo, la
    # passata uscita con 1, il battito assente, vecchio o non ok sono ROSSO;
    # la riga del monitor assente e INFO (scelta 5 B), doppia, non https o
    # illeggibile e ROSSO; le letture chiedono al Mini solo launchctl print.
    # M2 dove la mutazione nasconde un servizio fermo o un battito perso.
    riga("stato-agenti-righe-annidate", "parte 2, 2026-11-13", "M2",
         [(SA, "_CAMPO = re.compile(", r'r"^\t(state', r'r"^\t+(state')],
         "pytest", [T_SA], ["test_le_righe_annidate_non_contano", "test_solo_righe_annidate_nessuno_stato"]),
    riga("stato-agenti-uscita-ignorata", "parte 2, 2026-11-13", "M2",
         [(SA, "def leggi(", "    if codice != 0:\n        return Agente(etichetta, False)\n",
           "    if False:\n        return Agente(etichetta, False)\n")],
         "pytest", [T_SA], ["test_codice_diverso_da_zero_non_caricato"]),
    riga("servizi-scaricato-verde", "parte 2, 2026-11-13", "M2",
         [(SM, "def giudica_agente(", '        return ROSSO, (\n            "%s NON CARICATO',
           '        return OK, (\n            "%s NON CARICATO')],
         "pytest", [T_SM], ["test_agente_non_caricato_rosso[api]", "test_agente_non_caricato_rosso[passata]"]),
    riga("servizi-api-ferma-taciuta", "parte 2, 2026-11-13", "M2",
         [(SM, "def giudica_agente(", "        if not agente.in_esecuzione:\n", "        if False:\n")],
         "pytest", [T_SM], ["test_api_wrapper_non_in_esecuzione_rosso"]),
    riga("servizi-uscita-della-passata-taciuta", "parte 2, 2026-11-13", "M2",
         [(SM, "def giudica_agente(", '    if agente.ultima_uscita not in ("0", stato_agenti.MAI_USCITO):\n',
           "    if False:\n")],
         "pytest", [T_SM], ["test_pianificatore_uscito_con_1_rosso"]),
    riga("servizi-keepalive-ignorato", "parte 2, 2026-11-13", "M2",
         [(SM, "def sempre_vivo(", 'return plist.get("KeepAlive") is True', "return False")],
         "pytest", [T_SM], ["test_sempre_vivo_dal_plist_di_git"]),
    riga("servizi-battito-vecchio-taciuto", "parte 2, decisione 33 B", "M2",
         [(SM, "def giudica_battito(", " or eta_s > SOGLIA_BATTITO_S", " or False")],
         "pytest", [T_SM], ["test_battito_vecchio_rosso", "test_battito_al_confine_della_soglia"]),
    riga("servizi-battito-esito-taciuto", "parte 2, 2026-11-13", "M2",
         [(SM, "def giudica_battito(", 'if esito != "ok" or ', "if False or ")],
         "pytest", [T_SM], ["test_battito_con_esito_non_ok_rosso[chiave_assente]",
                            "test_battito_con_esito_non_ok_rosso[errore]"]),
    riga("servizi-battito-assente-verde", "parte 2, 2026-11-13", "M2",
         [(SM, "def giudica_battito(", '        return ROSSO, "BATTITO assente', '        return OK, "BATTITO assente')],
         "pytest", [T_SM], ["test_battito_assente_rosso"]),
    riga("servizi-soglia-copiata", "parte 2, decisione 33 B", "--",
         [(SM, "SOGLIA_BATTITO_S = ", "300", "600")],
         "pytest", [T_SM], ["test_soglia_uguale_a_quella_del_client"]),
    riga("servizi-monitor-assente-rosso", "scelta 5 B, 2026-11-13", "--",
         [(SM, "def giudica_monitor(", '        return INFO, "MONITOR non configurato',
           '        return ROSSO, "MONITOR non configurato')],
         "pytest", [T_SM], ["test_monitor_assente_info", "test_main_verde_col_monitor_assente"]),
    riga("servizi-monitor-doppio-taciuto", "scelta 5 B, 2026-11-13", "--",
         [(SM, "def giudica_monitor(", "    if chiave > 1:\n", "    if False:\n")],
         "pytest", [T_SM], ["test_monitor_due_righe_rosso[due-https]", "test_monitor_due_righe_rosso[due-una-https]"]),
    riga("servizi-monitor-non-https-taciuto", "parte 2, 2026-11-13", "--",
         [(SM, "def giudica_monitor(", "    if https != 1:\n", "    if False:\n")],
         "pytest", [T_SM], ["test_monitor_non_https_rosso"]),
    riga("servizi-monitor-illeggibile-info", "scelta 5 B, 2026-11-13", "--",
         [(SM, "def giudica_monitor(", "    if conteggi is None:\n        return ROSSO",
           "    if conteggi is None:\n        return INFO")],
         "pytest", [T_SM], ["test_monitor_che_non_si_legge_rosso"]),
    riga("servizi-lettura-che-agisce", "parte 2, 2026-11-13", "M2",
         [(SM, "def comando_launchctl(", 'launchctl print \\"gui', 'launchctl kickstart \\"gui')],
         "pytest", [T_SM], ["test_le_letture_sono_in_sola_lettura"]),
    riga("servizi-sempre-verde", "parte 2, 2026-11-13", "M2",
         [(SM, "def main(", "    return 1 if any(livello == ROSSO for livello, _ in esiti) else 0", "    return 0")],
         "pytest", [T_SM], ["test_main_rosso_con_un_agente_scaricato", "test_main_rosso_col_mini_che_non_risponde"]),
    riga("servizi-sempre-rosso", "parte 2, 2026-11-13", "--",
         [(SM, "def main(", "    return 1 if any(livello == ROSSO for livello, _ in esiti) else 0", "    return 1")],
         "pytest", [T_SM], ["test_main_verde_col_monitor_assente"]),
    # Il riavvio dei LaunchAgent al deploy: parte 1 del fermo visibile,
    # scelte 1 A e 2 A della F1 del 2026-11-13 (decisione 1 delle 21:41). La
    # passata non si uccide mai: nessun comando a plist invariato, e a plist
    # cambiato bootout solo a passata finita e mai oltre il tetto; il
    # bootstrap solo a servizio uscito dal dominio, ritentato, e tentato
    # anche dopo un errore; uno scaricato si dice col suo comando e ferma
    # gli agenti dopo di lui; la verifica vuole una passata partita dopo il
    # riavvio e uscita con 0, e l API con un pid nuovo; SIGHUP e SIGINT
    # ignorati, e un uscita chiusa non ferma la sequenza; un plist di git che
    # non regge non tocca niente. Nei due versi dove c e un cancello. M2 dove
    # la mutazione lascia un servizio scaricato, taglia una passata o
    # nasconde una passata che cade.
    riga("riavvio-passata-col-kickstart", "parte 1, scelta 1 A, 2026-11-13", "M2",
         [(RA, "def a_giri(", '    return "StartInterval" in plist\n', "    return False\n")],
         "pytest", [T_RA], ["test_plist_invariati_kickstart_dell_api_e_passata_verificata",
                            "test_dai_plist_di_git_la_passata_va_a_giri_l_api_no"]),
    riga("riavvio-bootout-a-passata-in-corso", "parte 1, scelta 1 A, 2026-11-13", "M2",
         [(RA, "def riavvia_agente(", "lambda g: not g.caricato or g.state == stato_agenti.NON_IN_ESECUZIONE,",
           "lambda g: True,")],
         "pytest", [T_RA], ["test_plist_cambiato_a_passata_in_corso_nessun_bootout_finche_gira"]),
    riga("riavvio-bootout-oltre-il-tetto", "parte 1, scelta 1 A, 2026-11-13", "M2",
         [(RA, "def riavvia_agente(", "            if ferma is None:\n", "            if False:\n")],
         "pytest", [T_RA], ["test_passata_oltre_il_tetto_nessun_bootout_resta_caricato"]),
    riga("riavvio-un-solo-bootstrap", "parte 1, scelta 1 A, 2026-11-13", "M2",
         [(RA, "TENTATIVI = 10", "10", "1")],
         "pytest", [T_RA], ["test_bootstrap_che_fallisce_due_volte_poi_riesce"]),
    riga("riavvio-bootstrap-senza-attesa-dello-scarico", "parte 1, caso d della F1, 2026-11-13", "M2",
         [(RA, "def riavvia_agente(",
           "            if aspetta(amb, etichetta, lambda g: not g.caricato, ATTESA_SCARICO_S) is None:\n",
           "            if False:\n")],
         "pytest", [T_RA], ["test_bootstrap_solo_dopo_che_il_servizio_e_uscito_dal_dominio"]),
    riga("riavvio-errore-dopo-il-bootout-scarica", "parte 1, caso c della F1, 2026-11-13", "M2",
         [(RA, "def riavvia_agente(", '            out.di(f"   {etichetta}: errore dopo il bootout',
           '            raise\n            out.di(f"   {etichetta}: errore dopo il bootout')],
         "pytest", [T_RA], ["test_errore_dopo_il_bootout_il_bootstrap_si_tenta_lo_stesso"]),
    riga("riavvio-scaricato-all-inizio-lasciato", "parte 1, scelta 1 A, 2026-11-13", "M2",
         [(RA, "def riavvia_agente(", "    if prima.caricato and not cambiato:\n", "    if not cambiato:\n")],
         "pytest", [T_RA], ["test_agente_scaricato_all_inizio_ricaricato_senza_bootout"]),
    riga("riavvio-scaricato-taciuto", "parte 1, casi a e b della F1, 2026-11-13", "M2",
         [(RA, "def rapporto(", "        if not agente.caricato:\n", "        if False:\n")],
         "pytest", [T_RA], ["test_bootstrap_sempre_fallito_scaricato_col_comando[api]",
                            "test_bootstrap_sempre_fallito_scaricato_col_comando[passata]"]),
    riga("riavvio-tocca-dopo-uno-scaricato", "parte 1, scelta 1 A, 2026-11-13", "M2",
         [(RA, "def riavvia(", "            scaricato = a\n", "            pass\n")],
         "pytest", [T_RA], ["test_dopo_uno_scaricato_gli_agenti_seguenti_non_si_toccano"]),
    riga("riavvio-uscita-della-passata-taciuta", "parte 1, caso e della F1, 2026-11-13", "M2",
         [(RA, "def verifica_giro(", '    if agente.ultima_uscita != "0":\n', "    if False:\n")],
         "pytest", [T_RA], ["test_passata_dopo_il_riavvio_che_esce_1_rosso",
                            "test_la_passata_in_corso_all_avvio_non_e_quella_del_codice_nuovo"]),
    riga("riavvio-passata-di-prima-accettata", "parte 1, caso e della F1, 2026-11-13", "M2",
         [(RA, "def verifica_giro(", "and g.runs > riferimento.runs", "and g.runs >= riferimento.runs")],
         "pytest", [T_RA], ["test_la_passata_in_corso_all_avvio_non_e_quella_del_codice_nuovo"]),
    riga("riavvio-api-senza-pid-nuovo", "parte 1, scelta 1 A, 2026-11-13", "--",
         [(RA, "def verifica_processo(", "and g.pid != pid_prima", "and True")],
         "pytest", [T_RA], ["test_kickstart_senza_pid_nuovo_rosso"]),
    riga("riavvio-plist-di-git-non-controllato", "parte 1, scelta 1 A, 2026-11-13", "M2",
         [(RA, "def prepara(", '        if dati is None or dati.get("Label") != a:\n', "        if False:\n")],
         "pytest", [T_RA], ["test_plist_di_git_che_non_regge_nessun_comando_che_cambia_lo_stato[illeggibile]",
                            "test_plist_di_git_che_non_regge_nessun_comando_che_cambia_lo_stato[etichetta]"]),
    riga("riavvio-sighup-non-ignorato", "parte 1, caso c della F1, 2026-11-13", "M2",
         [(RA, "def ignora_segnali(", "    signal.signal(signal.SIGHUP, signal.SIG_IGN)\n", "")],
         "pytest", [T_RA], ["test_sighup_e_sigint_ignorati_al_primo_comando_che_cambia_un_servizio"]),
    riga("riavvio-sigint-non-ignorato", "parte 1, caso c della F1, 2026-11-13", "M2",
         [(RA, "def ignora_segnali(", "    signal.signal(signal.SIGINT, signal.SIG_IGN)\n", "")],
         "pytest", [T_RA], ["test_sighup_e_sigint_ignorati_al_primo_comando_che_cambia_un_servizio"]),
    riga("riavvio-uscita-chiusa-ferma", "parte 1, caso c della F1, 2026-11-13", "M2",
         [(RA, "class Uscita:", "            self.chiusa = True\n", "            raise\n")],
         "pytest", [T_RA], ["test_uscita_chiusa_la_sequenza_arriva_in_fondo"]),
    riga("riavvio-sempre-verde", "parte 1, 2026-11-13", "M2",
         [(RA, "def rapporto(", "    return 1\n", "    return 0\n")],
         "pytest", [T_RA], ["test_dopo_uno_scaricato_gli_agenti_seguenti_non_si_toccano",
                            "test_passata_dopo_il_riavvio_che_esce_1_rosso"]),
    riga("riavvio-sempre-rosso", "parte 1, 2026-11-13", "--",
         [(RA, "def rapporto(", "        return 0\n", "        return 1\n")],
         "pytest", [T_RA], ["test_plist_invariati_kickstart_dell_api_e_passata_verificata"]),
    riga("riavvio-deploy-senza-agenti", "parte 1, scelta 2 A, 2026-11-13", "--",
         [(DM, 'IN_CORSO="passo 6, deploy/riavvia_agenti.py per $AGENTI', "deploy/riavvia_agenti.py $AGENTI",
           "deploy/riavvia_agenti.py com.pharmatimer.api-wrapper")],
         "pytest", [T_RA], ["test_deploy_mini_lancia_il_riavvio_con_agenti"]),
    # S2a, la registrazione col Mini irraggiungibile (decisione 1 del
    # 12/11; scelte 3, 4 e 7 A e punti 1-4 del 20/12). Niente resta in coda e
    # niente parte da solo; un esito incerto non e mai "non registrata"; una
    # card bloccata non e da prendere; la presa si riscrive con la ora e il
    # giorno del tocco; le rimaste partono solo su tocco e mai per togliere.
    riga("s2a-coda-dopo-il-fallimento", "S2a, decisione 1", "M1",
         [(SR, "// SENTINEL_S2A_INCERTO",
           "      esiti.push(this._esitoDi(el, op, ESITI.DA_VERIFICARE, CAUSE.MINI, inviataMs));\n",
           "      await this._local.outboxEnqueue([el]);\n"
           "      esiti.push(this._esitoDi(el, op, ESITI.DA_VERIFICARE, CAUSE.MINI, inviataMs));\n")],
         "vitest", [T_SR],
         ["Mini irraggiungibile: DA VERIFICARE, mai non registrata, con la rilettura e la sonda subito",
          "Z6 una registrazione che non arriva ACCENDE, e niente resta in coda"]),
    riga("s2a-tick-drena", "S2a, decisione 1", "M1",
         [(ACX, "const tick = () => {", "      actions.rileggiEsiti();\n    };",
           "      actions.rileggiEsiti();\n      repo.drainOutbox?.();\n    };")],
         "vitest", [T_ACX], ["il tick: chiede una rilettura senza toccare alcun timer, e niente parte"]),
    riga("s2a-init-drena", "S2a, decisione 1", "M1",
         [(ACT, "// SENTINEL_S2A_INIT_RILETTURA", "      await rileggiEsiti({ forza: true });",
           "      await repo.drainOutbox?.();\n      await rileggiEsiti({ forza: true });")],
         "vitest", [T_DRA], ["il sacco delle azioni non ha piu un drain, e init non scrive niente"]),
    riga("s2a-offline-parte", "S2a, decisione 1", "M3",
         [(SR, "// SENTINEL_S2A_OFFLINE_NON_PARTITA",
           'if (typeof navigator !== "undefined" && navigator.onLine === false) {', "if (false) {")],
         "vitest", [T_SR], ["offline prima dello invio: nessuna richiesta, e NON REGISTRATA per certo"]),
    riga("s2a-incerto-non-registrata", "S2a, decisione 1", "M1+M3",
         [(SR, "// SENTINEL_S2A_INCERTO",
           "ESITI.DA_VERIFICARE, CAUSE.MINI, inviataMs));\n      fermo = true;",
           "ESITI.NON_REGISTRATA, CAUSE.MINI, inviataMs));\n      fermo = true;")],
         "vitest", [T_SR],
         ["Mini irraggiungibile: DA VERIFICARE, mai non registrata, con la rilettura e la sonda subito"]),
    riga("s2a-aperta-ignorata", "S2a, punto 4.1 B del 20/12", "M3",
         [(ESR, "export function classificaEsito(", "aperta || inviata === null || ", "inviata === null || ")],
         "vitest", [T_ESR],
         ['richiesta APERTA anche oltre il margine: il Mini dice "nessuna riga" e lo esito resta da verificare']),
    riga("s2a-margine-ignorato", "S2a, punto 4.1 B del 20/12", "M3",
         [(ESR, "export function classificaEsito(", "adessoMs < inviata + attesaMs + margineMs", "false")],
         "vitest", [T_ESR, T_SR],
         ["chiusa ma DENTRO W + margine: ancora da verificare, anche dopo un riavvio",
          "4.1 B: chiusa ma dentro W + 60 s resta da verificare; oltre, la rilettura dice non registrata"]),
    riga("s2a-niente-rilettura", "S2a, decisione 1", "M3",
         [(SR, "// SENTINEL_S2A_RILETTURA_DOPO_IL_FALLIMENTO", "      this._rileggi(esiti),\n",
           "      Promise.resolve(new Map()),\n")],
         "vitest", [T_SR],
         ["Mini irraggiungibile: DA VERIFICARE, mai non registrata, con la rilettura e la sonda subito",
          "la rilettura dice registrata: lo esito sparisce e la chiave e fra le registrate"]),
    riga("s2a-gesto-non-si-ferma", "S2a, decisione 1", "M3",
         [(SR, "// SENTINEL_S2A_INCERTO", "      fermo = true;\n", "")],
         "vitest", [T_SR],
         ["dopo un incerto il gesto si FERMA: il resto non parte ed e non registrata per certo"]),
    riga("s2a-sonda-ignorata", "S2a, decisioni 1 e 7", "M3",
         [(ESR, "// The Mini did not answer the reread.",
           "causa: rete === false ? CAUSE.RETE : CAUSE.MINI,", "causa: CAUSE.MINI,")],
         "vitest", [T_ESR, T_SR],
         ["il Mini non risponde: da verificare, con la causa della sonda",
          "anche la sonda fallisce: da verificare, il telefono sembra senza rete"]),
    riga("s2a-da-verificare-da-prendere", "S2a, decisione 1", "M1",
         [(ESR, "export function bloccaCard(",
           "if (esito.esito === ESITI.IN_CORSO || esito.esito === ESITI.DA_VERIFICARE) return true;",
           "if (false) return true;")],
         "vitest", [T_DCE, T_ESR],
         ["da verificare: niente PRESA, niente Altro, e la frase dello esito",
          "da verificare e in corso bloccano per ogni gesto"]),
    # S2b: la sede si e spostata nell'orologio unico, inizialeDalTocco.
    riga("s2a-registra-giorno-di-oggi", "S2a, scelta 3 A del 20/12; S2b, decisione 13", "M3",
         [(OGGI, "const inizialeDalTocco = (es) => {",
           "    const dateStr = dataDaIso(es?.ora_tocco);", "    const dateStr = today;")],
         "vitest", [T_OGE], ["apre lo orologio sulla ora del tocco e registra nel GIORNO del tocco"]),
    riga("s2a-registra-ora-di-prima", "S2a, scelta 3 A del 20/12; S2b, decisione 13", "M3",
         [(OGGI, "const inizialeDalTocco = (es) => {", "    const hhmm = oraDaIso(es?.ora_tocco);",
           "    const hhmm = null;")],
         "vitest", [T_OGE], ["apre lo orologio sulla ora del tocco e registra nel GIORNO del tocco"]),
    riga("s2a-timer-presa-aperta", "S2a, scelta 7 A del 20/12", "M1",
         [(NOTI, "// SENTINEL_S2A_NIENTE_TIMER_PRESA_APERTA",
           "    if (presaAperta(state.esiti?.[entry.key])) continue;\n", "")],
         "vitest", [T_NOTI],
         ["S2a scelta 7 A: una dose con un esito aperto di una presa non arma il timer; le altre si"]),
    riga("s2a-worker-promemoria", "S2a, scelta 7 A e punto 1 A del 20/12", "M1",
         [(SW, "async function componi(", "      if (voce !== null) {", "      if (false) {")],
         "vitest", [T_SW], ["il corpo dice presa segnata e registrazione da verificare, e la notifica parte"]),
    riga("s2a-rimasta-annullamento-inviato", "S2a, punto 2 A del 20/12", "M2",
         [(SR, "// SENTINEL_S2A_RIMASTE",
           'if (!OP_CHE_AGGIUNGONO.includes(el.op) || !riga) return { esito: "non_inviabile" };',
           'if (!riga) return { esito: "non_inviabile" };')],
         "vitest", [T_SR], ["Invia adesso: annullamenti, ripristini e recuperi non si mandano mai"]),
    riga("s2a-rimasta-chiusa-inviata", "S2a, scelta 4 A del 20/12", "M2",
         [(SR, "// SENTINEL_S2A_RIMASTA_RILETTURA",
           "    if (rigaMini && STATI_CHIUSI.includes(rigaMini.stato)) {", "    if (false) {")],
         "vitest", [T_SR], ["Invia adesso rilegge PRIMA: con la dose chiusa sul Mini non manda niente"]),
    riga("s2a-elimina-presa-da-prendere", "S2a, punto 3 A del 20/12", "M1",
         [(ACT, "async function eliminaRimasta(id) {",
           "if (el && el.op === 'presa' && riga && riga.stato === 'presa') {", "if (false) {")],
         "vitest", [T_DRA],
         ["Elimina di una presa lascia la dose classificata dalla rilettura, mai da prendere"]),
    riga("s2a-in-corso-assente", "S2a, decisione 1", "M3",
         [(AH, "// SENTINEL_S2A_IN_CORSO",
           "const scriveEsiti = Boolean(esiti) && typeof chiaveGesto === 'string';",
           "const scriveEsiti = false;")],
         "vitest", [T_AHE], ["in corso PRIMA dello invio, con la ora del tocco, e via alla riuscita"]),
    # S2b, la condizione 5 (decisioni 2, 5, 15 e 16; regole della consulenza):
    # oltre T + n una dose non registrata non e piu proposta da prendere ne da
    # recuperare, si puo solo registrare; T e quella dei promemoria; un esito
    # aperto viene prima; una dose sta in un posto solo.
    riga("s2b-t-come-promemoria", "S2b, regole della consulenza", "M1",
         [(DR, "export function oltreTn(",
           "return fase(istanteDose(entry), adessoMs, nMin) === 'oltre';",
           "return fase(istanteDose({ ...entry, ora_ricalcolata: null }), adessoMs, nMin) === 'oltre';")],
         "vitest", [T_DR], ["T e quella dei promemoria: l ora ricalcolata, anche oltre la mezzanotte"]),
    # T + n cambia cio che l'app propone, mai cio che accetta.
    riga("s2b-presa-a-tn", "S2b, regole della consulenza", "M2",
         [(ACT, "async function presa(entryKey, override = undefined) {",
           "    const { dateStr, hhmm } = resolveNow(getState());\n",
           "    if (contestoGesto(null).protette.has(entryKey)) return { ok: false };\n"
           "    const { dateStr, hhmm } = resolveNow(getState());\n")],
         "vitest", [T_ADR], ["una PRESA toccata mentre T + n scade si registra"]),
    riga("s2b-oltre-da-t-piu-n", "S2b, decisione 15", "--",
         [(DR, "export function fase(", "  if (adessoMs < istanteMs + nMin * MINUTO_MS) return 'in_ritardo';",
           "  if (adessoMs <= istanteMs + nMin * MINUTO_MS) return 'in_ritardo';")],
         "vitest", [T_DR], ["una dose prevista e da registrare da T + n in poi, non un minuto prima"]),
    riga("s2b-esito-prima-di-da-registrare", "S2b, regole della consulenza", "M1+M3",
         [(UI, "export function statoCard(", "  if (bloccaCard(esito)) {", "  if (false) {")],
         "vitest", [T_UI, T_OGD],
         ["un esito in corso o da verificare viene prima di da registrare: nessuna scelta",
          "un esito da verificare non offre scelte, nemmeno oltre T + n"]),
    riga("s2b-non-registrata-oltre-tn", "S2b, decisione 17", "--",
         [(UI, "export function statoCard(",
           "return offreRegistraConOra(esito) && soloDaRegistrare(entry, adessoMs) ? 'da_registrare' : 'bloccata';",
           "return 'bloccata';")],
         "vitest", [T_UI, T_OGE],
         ["una presa non registrata dentro T + n resta com e, oltre ha le tre scelte",
          "oltre T+n una presa non registrata offre le tre scelte, e L ho presa alle riparte dal tocco"]),
    riga("s2b-da-registrare", "S2b, decisione 2, condizione 5", "M1",
         [(UI, "export function statoCard(", "  if (soloDaRegistrare(entry, adessoMs)) return 'da_registrare';\n", "")],
         "vitest", [T_UI, T_OGD],
         ["oltre T + n una dose non registrata e da registrare; prima no",
          "oltre T + n la dose sta in Da registrare, in cima, e in un posto solo"]),
    riga("s2b-card-niente-presa", "S2b, decisioni 2, 3 e 5", "M1",
         [(DC, "// SENTINEL_S2B_CARD_DA_REGISTRARE",
           "const showPresaButton = !isDone && !nonRisolvibile && !bloccata && !daRegistrare && ",
           "const showPresaButton = !isDone && !nonRisolvibile && !bloccata && ")],
         "vitest", [T_DCR],
         ["una dose da registrare non ha PRESA ne Altro ne recupero: Nessuna registrazione e Registra"]),
    riga("s2b-card-niente-recupero", "S2b, decisione 5", "M1",
         [(DC, "// SENTINEL_S2B_CARD_DA_REGISTRARE",
           "gapResiduo > 0 && !isExtendedFarmaco && !bloccata && !daRegistrare;",
           "gapResiduo > 0 && !isExtendedFarmaco && !bloccata;")],
         "vitest", [T_DCR],
         ["una dose da registrare non ha PRESA ne Altro ne recupero: Nessuna registrazione e Registra"]),
    riga("s2b-un-posto-solo", "S2b, regole della consulenza", "--",
         [(OGGI, "// SENTINEL_S2B_UN_POSTO_SOLO",
           "  const pianoAllaSuaOra = state.plan.filter((e) => !chiaviDaRegistrare.has(e.key));",
           "  const pianoAllaSuaOra = state.plan;")],
         "vitest", [T_OGD], ["oltre T + n la dose sta in Da registrare, in cima, e in un posto solo"]),
    riga("s2b-recupero-oltre-tn", "S2b, decisione 5, condizione 5", "M1",
         [(OGGI, "// SENTINEL_S2B_NIENTE_RECUPERO_OLTRE_TN",
           "    if (['da_registrare', 'bloccata'].includes(statiCard.get(entry.key))) {", "    if (false) {")],
         "vitest", [T_OGD],
         ["il recupero non si apre da solo su una dose oltre T + n",
          "ne su una dose da registrare per un altra presa, prima di T + n (decisione 3 del 30/12)"]),
    riga("s2b-parte-dall-alto", "S2b, decisione 1", "--",
         [(OGGI, "// SENTINEL_S2B_PARTE_DALL_ALTO",
           "    const anchor = inCima ? null : selectAnchorEntry(state, now.date);",
           "    const anchor = selectAnchorEntry(state, now.date);")],
         "vitest", [T_OGS], ["[S4] S2b: con una dose da registrare la vista parte dall alto"]),
    # I contatori dalla classificazione delle card (scelta 9 A del 26/12).
    riga("s2b-contatori-da-registrare", "S2b, scelta 9 A del 26/12", "M1",
         [(SEL, "// SENTINEL_S2B_CONTATORI", "    x => !NON_DA_PRENDERE.includes(x.stato)",
           "    x => !['presa', 'saltata', 'sospesa'].includes(x.stato)")],
         "vitest", [T_SEL], ["S2b: una dose oltre T + n non e in ritardo ne restante ne prossima"]),
    riga("s2b-contatori-copia-prossima", "S2b, decisione 1", "M1",
         [(SEL, "// SENTINEL_S2B_CONTATORI", ".filter(x => x.stato !== 'copia' && effOrNull(x.entry) !== null",
           ".filter(x => effOrNull(x.entry) !== null")],
         "vitest", [T_SEL], ["S2b: una dose della copia conta fra le restanti, mai in ritardo ne prossima"]),
    riga("s2b-contatori-ora-iso", "S2b, scelta 9 A del 26/12", "--",
         [(SEL, "function effOrNull(e) {", "  return effHHMM(e);", "  return e.ora_ricalcolata ?? e.ora_prevista;")],
         "vitest", [T_SEL], ["scelta 9 A: una ricalcolata conta nel tra X dalla sua ora ricalcolata"]),
    # Gli esiti delle dosi uscite dal piano (decisione 14): in cima, mai tolti
    # da soli, registrati su un piano di una voce che non tocca quello di Oggi.
    riga("s2b-fuori-piano-in-cima", "S2b, decisione 14", "M2",
         [(OGGI, "SENTINEL_S2B_IN_CIMA",
           "{fuoriPiano.length > 0 && <EsitiFuoriPiano oggiStr={today} adesso={adessoOrologio} />}",
           "{false && <EsitiFuoriPiano oggiStr={today} adesso={adessoOrologio} />}")],
         "vitest", [T_OGD], ["si vedono in cima, coi fatti e il testo dell esito, e Registra apre le tre scelte"]),
    riga("s2b-fuori-piano-selettore", "S2b, decisione 14", "M2",
         [(SEL, "export function selectEsitiFuoriPiano(state) {",
           ".filter(e => e && typeof e.chiave === 'string' && !chiavi.has(e.chiave))",
           ".filter(e => e && typeof e.chiave === 'string' && false)")],
         "vitest", [T_OGD], ["si vedono in cima, coi fatti e il testo dell esito, e Registra apre le tre scelte"]),
    riga("s2b-fuori-piano-tolto", "S2b, decisione 14", "M2",
         [(ACT, "SENTINEL_QV_ESITO_COL_SUO_PIANO",
           "    esiti.rimuovi(registrate);",
           "    esiti.rimuovi([...registrate, ...Object.keys(esiti.tutti())"
           ".filter((k) => !getState().plan.some((e) => e.key === k))]);")],
         "vitest", [T_ADR], ["gli esiti delle dosi uscite dal piano non si tolgono da soli"]),
    riga("s2b-fuori-piano-tocca-il-piano", "S2b, decisione 14", "M3",
         [(AH, "// 2. Optimistic commit.", "  if (!fuoriPiano) {", "  if (true) {")],
         "vitest", [T_ADR], ["la registrazione di una dose fuori dal piano non tocca il piano di Oggi"]),
    riga("s2b-fuori-piano-presa-strada", "S2b, decisioni 14 e 17", "M3",
         [(ACT, "async function registraFuoriPiano(chiave, gesto, scelta = {}) {",
           "    if (gesto === 'presa') return stradaDellaPresa(chiave, scelta, voce);\n", "")],
         "vitest", [T_ADR], ["la presa di una dose fuori dal piano passa dalla strada di Correggi a presa"]),
    riga("s2b-valori-della-dose", "S2b, decisione 14", "M3",
         [(ESR, "export function valoriDellaDose(riga) {",
           "    ora_prevista: typeof r.ora_prevista === 'string' ? r.ora_prevista : null,",
           "    ora_prevista: null,")],
         "vitest", [T_ESR, T_SR],
         ["i valori della dose che un esito porta vengono dalla riga del gesto",
          "V1 l esito di una presa che non parte porta le ore e il gap della dose"]),
    # Correggi a presa (decisione 22, scelta 2 A e risposta a F1 del 26/12):
    # l'esito per primo, la rilettura, /undo della saltata, /presa; rifarla
    # passa dalla stessa strada, da Registra con l'ora e dal foglio.
    riga("s2b-correggi-esito-per-primo", "S2b, scelta 2 A del 26/12", "M2",
         [(ACT, "// SENTINEL_S2B_CORREGGI_A_PRESA",
           "    esiti.imposta([{ ...base, esito: ESITI.IN_CORSO, inviata_ms: Date.now(), quando_ms: Date.now() }]);\n",
           "")],
         "vitest", [T_ACP], ["l esito della presa si scrive per primo, prima di ogni richiesta"]),
    riga("s2b-correggi-senza-rilettura", "S2b, scelta 2 A del 26/12", "M2",
         [(ACT, "// SENTINEL_S2B_CORREGGI_A_PRESA", "    if (typeof repo.leggiDoseDalMini === 'function') {",
           "    if (false) {")],
         "vitest", [T_ACP],
         ["il Mini da la dose gia presa: niente parte, e la card mostra il Mini",
          "il Mini non risponde alla rilettura: la presa non parte ed e non registrata"]),
    riga("s2b-correggi-senza-undo", "S2b, scelta 2 A del 26/12", "M3",
         [(ACT, "// SENTINEL_S2B_CORREGGI_A_PRESA", "    if (saltataSulMini) {", "    if (false) {")],
         "vitest", [T_ACP], ["rilettura, poi /undo della saltata, poi /presa col giorno e l ora scelti"]),
    riga("s2b-correggi-presa-dopo-undo-fallito", "S2b, risposta a F1 del 26/12", "M3",
         [(ACT, "// SENTINEL_S2B_CORREGGI_A_PRESA", "      if (!passo || !passo.ok) {", "      if (false) {")],
         "vitest", [T_ACP],
         ["l /undo non riesce: la presa non parte, e la card lo dice anche con la dose ancora saltata"]),
    riga("s2b-correggi-dal-foglio", "S2b, decisione 22 e risposta a F1 del 26/12", "M3",
         [(OGGI, "// SENTINEL_S2B_CORREGGI_DAL_FOGLIO",
           "onSetTime={(en, scelta) => actions.correggiAPresa(en.key, scelta)}",
           "onSetTime={(en, scelta) => actions.presa(en.key, scelta)}")],
         "vitest", [T_OGE], ["dal foglio della saltata Correggi a presa prende la stessa strada"]),
    riga("s2b-registra-con-ora-strada", "S2b, risposta a F1 del 26/12", "M3",
         [(OGGI, "// SENTINEL_S2A_REGISTRA_CON_ORA", "            altroModal.viaStrada === true\n",
           "            false\n")],
         "vitest", [T_OGE],
         ["apre lo orologio sulla ora del tocco e registra nel GIORNO del tocco",
          "Correggi a presa non riuscita con la dose ancora saltata: la card lo dice, e la si rifa dalla stessa strada"]),
    # La dose dopo dei farmaci a intervallo (risposte del 26/12: casi a, b e
    # c, punto 1 A, decisione 16, punto 2 con due casi).
    riga("s2b-thunk-protette", "S2b, decisione 16", "M3",
         [(ACT, "async function presa(entryKey, override = undefined) {", "      ...contestoGesto(entryKey),\n", "")],
         "vitest", [T_ADR],
         ["decisione 16 nel thunk: la presa di un altra dose non ricalcola una dose oltre T + n"]),
    riga("s2b-thunk-annulla", "S2b, punto 2 della fermata 1", "--",
         [(ACT, "async function annullaAssunzione(entryKey) {",
           "applyAnnullaAssunzione(plan, entryKey, { adessoMs, nMin })", "applyAnnullaAssunzione(plan, entryKey)")],
         "vitest", [T_ADR],
         ["punto 2 nel thunk: l annullamento che toglierebbe PRESA alla dose dopo si rifiuta, col quando"]),
    riga("s2b-ricalcolo-oltre-tn", "S2b, caso a della risposta a F1", "--",
         [(DR, "export function ricalcoloAmmesso(", "  if (nuova === 'oltre') return false;\n", "")],
         "vitest", [T_DR], ["ricalcolo, caso a: non si fa se la nuova ora e gia oltre T + n"]),
    riga("s2b-ricalcolo-promemoria-davanti", "S2b, punto 1 A della fermata 1", "--",
         [(DR, "export function ricalcoloAmmesso(", "  return vecchia !== 'davanti';", "  return true;")],
         "vitest", [T_DR, T_RC],
         ["ricalcolo, punto 1 A: non toglie il promemoria ancora davanti",
          "punto 1 A: non porta a un ora gia passata una dose dopo che ha ancora il promemoria davanti"]),
    riga("s2b-ricalcolo-dose-oltre-tn", "S2b, decisione 16", "M1",
         [(DR, "export function ricalcoloAmmesso(", "  if (vecchia === 'oltre') return false;\n", "")],
         "vitest", [T_DR], ["ricalcolo, decisione 16: una dose dopo oltre T + n non si sposta"]),
    riga("s2b-ricalcolo-dose-chiusa", "S2b, caso b della risposta a F1", "M3",
         [(RC, "// SENTINEL_S2B_RICALCOLO_DOSE_DOPO", "      STATI_DA_PRENDERE.includes(nextDose.stato) &&\n", "")],
         "vitest", [T_RC],
         ["caso b: la dose dopo gia saltata non si tocca (decisione 2, condizione 4)",
          "caso b: la dose dopo gia sospesa non si tocca (decisione 2, condizione 4)"]),
    riga("s2b-ricalcolo-protetta", "S2b, decisione 16", "M1",
         [(RC, "// SENTINEL_S2B_RICALCOLO_DOSE_DOPO", "      !protette.has(nextDose.key);", "      true;")],
         "vitest", [T_RC], ["decisione 16: un ricalcolo non sposta una dose dopo oltre T+n"]),
    riga("s2b-ricalcolo-senza-ammesso", "S2b, caso a e punto 1 A", "--",
         [(RC, "// SENTINEL_S2B_RICALCOLO_DOSE_DOPO", "    if (ammesso) {", "    if (daRicalcolare) {")],
         "vitest", [T_RC],
         ["caso a: una presa registrata tardi che porterebbe la dose dopo oltre T+n non la ricalcola",
          "punto 1 A: non porta a un ora gia passata una dose dopo che ha ancora il promemoria davanti"]),
    riga("s2b-salto-protetta", "S2b, decisione 16", "M3",
         [(RC, "export function applySalto(",
           "  if (nextDose && nextDose.stato !== 'presa' && !protette.has(nextDose.key)) {",
           "  if (nextDose && nextDose.stato !== 'presa') {")],
         "vitest", [T_RC], ["decisione 16: applySalto e applyRipristino non toccano una dose dopo oltre T+n"]),
    riga("s2b-ripristino-protetta", "S2b, decisione 16", "M3",
         [(RC, "export function applyRipristino(",
           "      nextDose.dose_prec_saltata === true &&\n      !protette.has(nextDose.key)\n",
           "      nextDose.dose_prec_saltata === true\n")],
         "vitest", [T_RC], ["decisione 16: applySalto e applyRipristino non toccano una dose dopo oltre T+n"]),
    riga("s2b-annulla-due-versi", "S2b, punto 2 della fermata 1", "M1",
         [(DR, "export function annullamentoAmmesso(",
           "  if (daRegistrarePrima === daRegistrareDopo) return { ammesso: true };",
           "  return { ammesso: true };")],
         "vitest", [T_DR, T_RC, T_ADR],
         ["annullamento: si rifiuta solo se la dose dopo attraversa T + n, nei due versi",
          "annullare una presa non toglie PRESA alla dose dopo ancora da prendere",
          "scelta 3: annullare una presa non rimette da prendere la dose dopo oltre T+n",
          "punto 2 nel thunk: l annullamento che toglierebbe PRESA alla dose dopo si rifiuta, col quando"]),
    riga("s2b-annulla-resta-da-prendere", "S2b, punto 2 della fermata 1", "M3",
         [(DR, "export function annullamentoAmmesso(",
           "  if (daRegistrarePrima === daRegistrareDopo) return { ammesso: true };",
           "  if (daRegistrarePrima === daRegistrareDopo && prima === dopo) return { ammesso: true };")],
         "vitest", [T_DR, T_RC],
         ["annullamento: si fa se la dose dopo resta da prendere, anche perdendo il promemoria davanti",
          "alle 16:10 la presa delle 08:00 registrata per errore alle 10:00 si annulla subito"]),
    riga("s2b-annulla-sede", "S2b, punto 2 della fermata 1", "M1",
         [(RC, "SENTINEL_S2B_ANNULLA_DOSE_DOPO",
           "if (nextDoseBefore && nextDoseBefore.stato === 'ricalcolata' && Number.isFinite(opzioni.adessoMs)) {",
           "if (false) {")],
         "vitest", [T_RC],
         ["annullare una presa non toglie PRESA alla dose dopo ancora da prendere",
          "scelta 3: annullare una presa non rimette da prendere la dose dopo oltre T+n"]),
    # Caso c della risposta a F1: il /undo di una saltata non riporta la D+1
    # all'ora prevista (misurato col T5); se un giorno lo facesse, il T5 arrossa.
    riga("s2b-undo-saltata-d1", "S2b, caso c della risposta a F1", "M1",
         [(LA, "def post_undo(", '        if original_stato == "presa":',
           '        if original_stato in ("presa", "saltata"):')],
         "pytest", [T_LTU], ["test_post_undo_from_saltata_intervallo_non_tocca_la_d_piu_uno"]),
    # L'orologio unico (decisioni 13, 18, 21 e 22; scelta 6 A e T4 del 26/12):
    # il giorno lo sceglie la persona, nessuna ora futura, nessun precompilato
    # tranne il tocco di una presa non registrata.
    riga("s2b-orologio-giorno-scritto", "S2b, decisione 18", "M3",
         [(OR, "export function OrologioPresa(",
           "  const [giorni] = useState(() => giorniDellOrologio(oggiStr, iniziale));",
           "  const giorni = giorniDellOrologio(oggiStr, iniziale);")],
         "vitest", [T_OR], ["Oggi e Ieri registrano la data che portano scritta, anche se intanto passa la mezzanotte"]),
    riga("s2b-orologio-ora-futura", "S2b, decisione 18", "M3",
         [(OR, "export function OrologioPresa(",
           "  const futura = completo && wallToInstant(giorno, hhmm).getTime() > adesso().getTime();",
           "  const futura = false;")],
         "vitest", [T_OR], ["un ora futura non passa: la riga lo dice e la conferma resta spenta"]),
    riga("s2b-orologio-giorno-del-tocco", "S2b, decisione 13", "M3",
         [(OR, "function giorniDellOrologio(",
           "  if (iniziale && typeof iniziale.dateStr === 'string' && iniziale.dateStr < ieri) {",
           "  if (false) {")],
         "vitest", [T_OR, T_OGE],
         ["decisione 13: una presa non registrata parte dal giorno e dall ora del tocco, anche di prima di ieri",
          "apre lo orologio sulla ora del tocco e registra nel GIORNO del tocco"]),
    riga("s2b-orologio-vuoto", "S2b, decisioni 18, 21 e 22", "M3",
         [(OR, "function partenza(iniziale, giorni) {",
           "  if (!m || giorno === null) return { giorno: null, ora: null, minuto: null };",
           "  if (!m || giorno === null) return { giorno: giorni[giorni.length - 1].dateStr, ora: '08', minuto: '00' };")],
         "vitest", [T_OR, T_ALT, T_SAL],
         ["si apre senza giorno e senza ora: niente scelto e la conferma spenta",
          "decisione 21: L ho presa alle si apre senza giorno e senza ora anche su una dose da prendere",
          "decisione 22: Correggi a presa si apre senza giorno e senza ora, e un ora futura non passa"]),
    riga("s2b-orologio-giorno-scelto", "S2b, regole della consulenza", "M3",
         [(OR, "export function OrologioPresa(",
           "  const completo = giorno !== null && ora !== null && minuto !== null;",
           "  const completo = ora !== null && minuto !== null;")],
         "vitest", [T_OR], ["nessun campo nativo: un ora che il telefono mette non accende la conferma"]),
    riga("s2b-orologio-vuoto-altro", "S2b, decisione 21", "M3",
         [(ALT, "<OrologioPresa", "            iniziale={iniziale}",
           "            iniziale={iniziale ?? { dateStr: todayStr, hhmm: entry.ora_prevista }}")],
         "vitest", [T_ALT],
         ["decisione 21: L ho presa alle si apre senza giorno e senza ora anche su una dose da prendere"]),
    riga("s2b-orologio-vuoto-saltata", "S2b, decisione 22", "M3",
         [(SAL, "<OrologioPresa", "            oggiStr={todayStr}\n",
           "            oggiStr={todayStr}\n            iniziale={{ dateStr: todayStr, hhmm: entry.ora_prevista }}\n")],
         "vitest", [T_SAL],
         ["decisione 22: Correggi a presa si apre senza giorno e senza ora, e un ora futura non passa"]),
    # La copia del telefono (decisioni 1 e 19; scelte 7 A e 8 A del 26/12).
    riga("s2b-copia-neutra", "S2b, decisioni 1 e 19", "M1",
         [(UI, "export function statoCard(", "  if (copia === true) return 'copia';\n", "")],
         "vitest", [T_UI, T_OGD],
         ["col Mini che non risponde una dose da prendere e della copia, mai in ritardo prossima o in attesa",
          "col Mini che non risponde: la fascia con l eta, e la dose da prendere neutra con PRESA"]),
    riga("s2b-copia-all-apertura", "S2b, decisione 1, scelta 8 A del 26/12", "M3",
         [(ACT, "// SENTINEL_S2B_COPIA_ALL_APERTURA", "      raccogliStatoCopia({ dispatch, repo });\n", "")],
         "vitest", [T_ADR], ["dopo un apertura dalla copia il latch e l eta della copia arrivano nello stato"]),
    riga("s2b-eta-copia-inventata", "S2b, decisione 19", "M3",
         [(CODA, "export function raccogliEtaCopia(",
           "  dispatch({ type: 'SET_ETA_COPIA', payload: Number.isFinite(ms) && ms > 0 ? ms : null });",
           "  dispatch({ type: 'SET_ETA_COPIA', payload: Date.now() });")],
         "vitest", [T_CODA],
         ["E1 la freschezza dello specchio arriva come istante in ms",
          "E2 uno specchio mai rinfrescato da null, non un eta inventata"]),
    riga("s2b-fascia-copia", "S2b, decisione 1", "M3",
         [(FAS, "export default function FasciaCopia() {", "  if (state?.senzaCollegamento !== true) return null;",
           "  return null;")],
         "vitest", [T_OGD], ["col Mini che non risponde: la fascia con l eta, e la dose da prendere neutra con PRESA"]),
    riga("s2b-fascia-sempre", "S2b, decisione 1", "--",
         [(FAS, "export default function FasciaCopia() {", "  if (state?.senzaCollegamento !== true) return null;",
           "  if (false) return null;")],
         "vitest", [T_OGD], ["il verso che lascia fare: col Mini che risponde niente fascia ne etichetta"]),
    riga("s2b-etichetta-copia", "S2b, decisione 19", "M3",
         [(DC, "SENTINEL_S2B_ETICHETTA_COPIA", "{state === 'copia' && etichettaCopia && (", "{false && (")],
         "vitest", [T_DCR], ["una dose della copia ha l etichetta della copia e tiene PRESA"]),
    # Rilievo 6 di S2: l'avviso delle due dosi vicine che non si salva resta in
    # memoria e si vede fino a Ho letto, mai perso in silenzio.
    riga("s2b-avviso-non-perso", "S2b, rilievo 6 di S2", "M1",
         [(SR, "// SENTINEL_S2B_AVVISO_NON_PERSO",
           "      if (!scritto) await this._avvisoInMemoria(el, el.logs || [], corpo.avviso);\n", "")],
         "vitest", [T_SRIM],
         ["B2 in linea, rilievo 6: localStorage che non scrive non perde lo avviso, che resta in memoria e si vede",
          "B3 in linea, rilievo 6: un farmaco che non si legge non perde lo avviso, che resta senza nome"]),
    riga("s2b-avviso-in-memoria-elencato", "S2b, rilievo 6 di S2", "M1",
         [(AVS, "function conLaMemoria(avvisi) {", "    if (!visti.has(r.client_op_id)) avvisi.push({ ...r });\n", "")],
         "vitest", [T_AVS],
         ["M1 con localStorage che non scrive, l avviso tenuto in memoria si elenca e salvaAvviso resta false",
          "M2 senza localStorage del tutto, l avviso in memoria si vede lo stesso"]),
    # Rilievo 1 di S2: la chiave degli esiti e quella del piano sono uguali,
    # nei due rami del costruttore, che dal 31/12 scrive la chiave in una sede sola.
    riga("s2b-chiave-esito", "S2b, rilievo 1 di S2", "M3",
         [(ESR, "export function chiaveEsito(riga) {",
           "  return `${riga.data}-${riga.farmaco_id}-${riga.dose_numero}`;",
           "  return `${riga.data}-${riga.dose_numero}-${riga.farmaco_id}`;")],
         "vitest", [T_ESR], ["nei due rami del costruttore, per presa, saltata e sospesa"]),
    riga("s2b-chiave-piano", "S2b, rilievo 1 di S2", "M3",
         [(PB, "const aggiungi = (giorno, orario, ora, tolta = false) => {",
           "key: entryKey(giorno, farmaco.id, orario.dose_numero),",
           "key: entryKey(giorno, orario.dose_numero, farmaco.id),")],
         "vitest", [T_ESR], ["nei due rami del costruttore, per presa, saltata e sospesa"]),
    # Risposta alla prima chiusura di S2b (26/12): finche l'/undo di
    # "Correggi a presa" e incerto la presa e da verificare, senza scelte; la
    # fine tardiva di una richiesta tocca solo l'esito del suo stesso gesto;
    # nessuna strada manda una richiesta nuova su una dose che ne ha una
    # incerta. Un /undo mai partito o rifiutato subito resta com'era.
    riga("s2b-undo-incerto", "S2b, risposta alla prima chiusura", "M2",
         [(ACT, "// SENTINEL_S2B_UNDO_INCERTO",
           "        if (passo && passo.code === 'REGISTRAZIONE') return daVerificare(fallito, partenzaUndo);",
           "        if (false) return daVerificare(fallito, partenzaUndo);")],
         "vitest", [T_ACP, T_ADR],
         ["l /undo partito senza risposta: la presa e da verificare, senza scelte, dall invio dell /undo",
          "l /undo che la rilettura trova fatto, con la sua richiesta forse aperta: la presa e da verificare",
          "la presa di una dose fuori dal piano con l /undo partito senza risposta resta da verificare"]),
    riga("s2b-undo-incerto-dall-invio", "S2b, risposta alla prima chiusura", "M2",
         [(ACT, "// SENTINEL_S2B_PRESA_DA_VERIFICARE",
           "        inviata_ms: incerto && Number.isFinite(incerto.inviata_ms) ? incerto.inviata_ms : partenzaUndo,",
           "        inviata_ms: null,")],
         "vitest", [T_ACP, T_ADR],
         ["l /undo partito senza risposta: la presa e da verificare, senza scelte, dall invio dell /undo",
          "la presa di una dose fuori dal piano con l /undo partito senza risposta resta da verificare"]),
    riga("s2b-presa-senza-targa-dell-undo", "S2b, risposta alla prima chiusura", "M2",
         [(ACT, "// SENTINEL_S2B_PRESA_DA_VERIFICARE",
           "        tailscale: incerto ? incerto.tailscale === true : false,\n",
           "        tailscale: incerto ? incerto.tailscale === true : false,\n"
           "        client_op_id: incerto ? incerto.client_op_id : null,\n")],
         "vitest", [T_ACP],
         ["l /undo partito senza risposta: la presa e da verificare, senza scelte, dall invio dell /undo"]),
    riga("s2b-undo-mai-partito", "S2b, risposta alla prima chiusura", "--",
         [(ACT, "const partenzaUndo = Date.now();",
           "        if (fallito && fallito.esito === ESITI.NON_REGISTRATA) {", "        if (false) {")],
         "vitest", [T_ACP],
         ["l /undo non riesce: la presa non parte, e la card lo dice anche con la dose ancora saltata"]),
    riga("s2b-undo-rifiutato-subito", "S2b, risposta alla prima chiusura", "--",
         [(ACT, "const partenzaUndo = Date.now();",
           "        if (fallito && fallito.esito === ESITI.RIFIUTATA) {", "        if (false) {")],
         "vitest", [T_ACP], ["l /undo rifiutato subito: la presa resta non registrata, col motivo del Mini"]),
    riga("s2b-fine-tardiva-altro-gesto", "S2b, risposta alla prima chiusura", "M2",
         [(ACT, "// SENTINEL_S2B_FINE_TARDIVA", "      if (!stessoGesto(e, evento)) {", "      if (false) {")],
         "vitest", [T_ADR],
         ["l /undo registrato in ritardo non toglie la presa: rilettura e piano ripartono",
          "l /undo rifiutato in ritardo non fa rifiutata una presa mai partita"]),
    riga("s2b-fine-tardiva-stesso-gesto", "S2b, risposta alla prima chiusura", "--",
         [(ACT, "function stessoGesto(e, evento) {",
           "    return Boolean(e) && typeof e.client_op_id === 'string' && e.client_op_id === evento.client_op_id;",
           "    return false;")],
         "vitest", [T_ADR],
         ["il verso che lascia fare: la fine tardiva del suo stesso gesto toglie il suo esito",
          "il verso che lascia fare: il rifiuto tardivo del suo stesso gesto lo fa rifiutata"]),
    riga("s2b-esito-con-targa", "S2b, risposta alla prima chiusura", "--",
         [(SR, "// SENTINEL_S2B_ESITO_CON_TARGA", "      client_op_id: targaDi(el),", "      client_op_id: null,")],
         "vitest", [T_SR], ["T1 l esito della richiesta aperta e la sua fine registrata portano la sua targa"]),
    riga("s2b-fine-registrata-con-targa", "S2b, risposta alla prima chiusura", "--",
         [(SR, "// SENTINEL_S2B_FINE_CON_TARGA",
           '        this._notifica({ chiave, tipo: "registrata", client_op_id, righe });',
           '        this._notifica({ chiave, tipo: "registrata", righe });')],
         "vitest", [T_SR], ["T1 l esito della richiesta aperta e la sua fine registrata portano la sua targa"]),
    riga("s2b-fine-rifiutata-con-targa", "S2b, risposta alla prima chiusura", "--",
         [(SR, "// SENTINEL_S2B_FINE_CON_TARGA",
           '"rifiutata", causa: causaDelRifiuto(codice), client_op_id });',
           '"rifiutata", causa: causaDelRifiuto(codice) });')],
         "vitest", [T_SR], ["T2 il rifiuto tardivo porta la targa della sua richiesta"]),
    riga("s2b-protette-incerte", "S2b, risposta alla prima chiusura", "M2",
         [(ACT, "// SENTINEL_S2B_PROTETTE_INCERTE", "      if (chiave !== escludi && bloccaCard(e)) {",
           "      if (false) {")],
         "vitest", [T_ADR], ["la presa della dose prima non la ricalcola"]),
    riga("s2b-protette-incerte-sempre", "S2b, risposta alla prima chiusura", "--",
         [(ACT, "// SENTINEL_S2B_PROTETTE_INCERTE",
           "    for (const [chiave, e] of Object.entries(esiti.tutti())) {",
           "    for (const [chiave, e] of (stato.plan || []).map((x) => [x.key, { esito: ESITI.IN_CORSO }])) {")],
         "vitest", [T_ADR],
         ["il verso che lascia fare: senza una richiesta incerta la dose dopo si ricalcola"]),
    # Registrare e annullare una dose, 2026-12-30. Causa 1 e decisione 1: una
    # dose diventa saltata solo se una persona tocca Saltata. La riga rimette
    # com'era.
    riga("ra-niente-saltate", "30/12, decisione 1", "M2",
         [(RC, "SENTINEL_RA_NIENTE_SALTATE", "  let p = planWithTarget;\n", SALTATE_DI_PRIMA)],
         "vitest", [T_RC, T_PRD],
         ["fisso: numeri in ordine, toccando una dose piu avanti",
          "intervallo: la terza dopo mezzanotte, presa alle 00:05",
          "presa della dose dopo, non_registrata, con la rete"]),
    # Decisione 3, scelta 1 A e modifica e: chi e da registrare per un'altra
    # presa, nei due versi.
    riga("ra-prima-da-registrare", "30/12, decisione 3", "M1",
         [(PDD, "// SENTINEL_RA_PRIMA", "    if (p.istante > t) return p.pillola >= t || p.istante <= adessoMs;",
           "    if (p.istante > t) return false;")],
         "vitest", [T_PDD, T_POS],
         ["regola 2: una dose prima con l ora passata e da registrare appena una dopo e presa",
          "la dose toccata passata da meno di 60, la prima da meno di 60, fisso, registrazione riuscita"]),
    riga("ra-prima-futura-intatta", "30/12, decisione 3", "M2",
         [(PDD, "// SENTINEL_RA_PRIMA", "return p.pillola >= t || p.istante <= adessoMs;", "return true;")],
         "vitest", [T_PDD], ["regola 2: una dose prima la cui ora deve venire resta com era"]),
    riga("ra-prima-presa-dichiarata", "30/12, decisione 3", "M1",
         [(PDD, "function istantePillola(", "  const presaDellEsito = presaNellEsito(esito);",
           "  const presaDellEsito = null;")],
         "vitest", [T_PDD],
         ["vale appena la presa e dichiarata: da_verificare", "vale appena la presa e dichiarata: non_registrata"]),
    riga("ra-prima-nella-card", "30/12, decisione 3", "M1",
         [(UI, "export function statoCard(", "  if (perUnaPresa === true) return 'da_registrare';\n", "")],
         "vitest", [T_UI, T_SQF, T_OGP],
         ["decisione 3 del 30/12: da registrare per un altra presa, prima di T + n; il suo esito viene prima, la copia dopo",
          "due dosi a meno di un ora: le due proprieta tengono",
          "va in Da registrare, in un posto solo, senza PRESA e non saltata; annullata la presa torna com era"]),
    riga("ra-prima-contatori", "30/12, decisione 3", "M1",
         [(SEL, "SENTINEL_RA_CLASSIFICA", "preseDichiarate(state.plan, ", "preseDichiarate(entries, ")],
         "vitest", [T_POS], ["i contatori di oggi guardano anche le prese delle dosi di ieri"]),
    riga("ra-recupero-bloccata", "30/12, decisione 3", "M1",
         [(OGGI, "// SENTINEL_S2B_NIENTE_RECUPERO_OLTRE_TN", "['da_registrare', 'bloccata']", "['da_registrare']")],
         "vitest", [T_OGD], ["ne su una dose con la card bloccata da un esito, anche oltre T + n"]),
    riga("ra-prima-protetta", "30/12, decisione 3", "M1",
         [(ACT, "// SENTINEL_RA_PROTETTE_PER_UNA_PRESA",
           "      if (e.key !== escludi && daRegistrarePerUnaPresa(e, { prese, adessoMs, nMin })) protette.add(e.key);",
           "      if (false) protette.add(e.key);")],
         "vitest", [T_POS], ["non la sposta nessun altro gesto: la presa della dose prima non la ricalcola"]),
    riga("ra-prima-protetta-da-se", "30/12, decisione 3", "--",
         [(ACT, "// SENTINEL_RA_PROTETTE_PER_UNA_PRESA", ".filter((p) => p.key !== escludi);", ";")],
         "vitest", [T_POS],
         ["rifatta dopo una registrazione non riuscita, la presa sposta la dose dopo come la prima volta"]),
    riga("ra-intervallo-gia-ora", "30/12, scelta 1 A", "M1",
         [(PDD, "// SENTINEL_RA_DOPO", "return p.pillola >= t && (aIntervallo || ", "return p.pillola >= t && (")],
         "vitest", [T_PDD], ["regola 3, a intervallo: una dose dopo che era gia ora, sempre"]),
    riga("ra-dopo-futura-intatta", "30/12, scelta 1 A", "M2",
         [(PDD, "// SENTINEL_RA_DOPO", "return p.pillola >= t && ", "return ")],
         "vitest", [T_PDD], ["per la dose dopo conta l ora che ha adesso"]),
    riga("ra-modifica-e", "30/12, modifica e", "M1",
         [(PDD, "// SENTINEL_RA_DOPO", "(aIntervallo || fase(p.istante, p.pillola, nMin) === 'oltre')", "aIntervallo")],
         "vitest", [T_PDD, T_POS],
         ["regola 3, a orario fisso: una dose dopo solo se la pillola e stata presa oltre T + n di quella registrata",
          "modifica e: a orario fisso, una presa oltre T + n toglie PRESA a una dose dopo che era gia ora"]),
    riga("ra-modifica-e-sempre", "30/12, modifica e", "M2",
         [(PDD, "// SENTINEL_RA_DOPO", "(aIntervallo || fase(p.istante, p.pillola, nMin) === 'oltre')", "true")],
         "vitest", [T_PDD, T_POS],
         ["regola 3, a orario fisso: una dose dopo solo se la pillola e stata presa oltre T + n di quella registrata",
          "modifica e: fra due dosi a meno di un ora, con la prima entro il suo T + n, PRESA resta"]),
    riga("ra-ordine-in-mezzo", "30/12, scelta 1 A", "M1",
         [(PDD, "SENTINEL_RA_ORDINE", "    const inMezzo = t < tProssima;", "    const inMezzo = false;")],
         "vitest", [T_PDD], ["un altra dose in mezzo, aperta o chiusa: resta alla sua ora"]),
    riga("ra-ordine-scavalca", "30/12, scelta 1 A", "M1",
         [(PDD, "SENTINEL_RA_ORDINE", "    const raggiunta = aperta(altra) && istanteNuovo >= t;",
           "    const raggiunta = false;")],
         "vitest", [T_PDD, T_RC],
         ["l ora nuova che raggiunge o supera una dose aperta: resta; una chiusa non conta",
          "scelta 1 A: la dose dopo non raggiunge una dose aperta (06:00, 14:00, 22:00, la 06:00 presa alle 14:10)"]),
    # La mezzanotte (risposta alla fermata 1): le prese delle dosi uscite dal
    # piano valgono per le regole 2 e 3, anche dalla copia del telefono.
    riga("ra-mezzanotte-registrate", "30/12, fermata 1", "M1",
         [(ACT, "SENTINEL_RA_UN_GIORNO_PRIMA", "repo.getLogByRange(addDays(startDate, -1), endDate)",
           "repo.getLogByRange(startDate, endDate)")],
         "vitest", [T_POS, T_MEZ],
         ["fisso: una dose di ieri presa alle 23:55, registrazione riuscita, e la 23:30 resta da registrare",
          "la presa di una dose di ieri registrata alle 23:55 tiene la 23:30 da registrare, anche riaprendo l app"]),
    riga("ra-mezzanotte-non-registrate", "30/12, fermata 1", "M1",
         [(PDD, "SENTINEL_RA_USCITE",
           "  for (const e of Object.values(esiti || {})) guarda(doseDallaRiga({ ...e, stato: 'prevista' }));\n", "")],
         "vitest", [T_POS],
         ["fisso: una dose di ieri presa alle 23:55, registrazione non_registrata, e la 23:30 resta da registrare"]),
    riga("ra-mezzanotte-da-subito", "30/12, fermata 1", "M1",
         [(AH, "// SENTINEL_RA_PRESA_USCITA", "      dispatch({ type: 'PRESA_USCITA', payload: presa });\n", "")],
         "vitest", [T_POS],
         # Quella che finisce dopo mezzanotte dall'1/1/2027 la tiene anche il registro: il
         # gesto in viaggio e gia fra le prese uscite, e una mutazione sola non la arrossa.
         ["la presa registrata dopo mezzanotte da Registrazioni da chiarire conta da subito"]),
    # Decisione 7: PRESA e "L'ho presa alle..." sulla prima dose che tiene il
    # posto, e su ogni dose alla sua ora. Cambia cio che si propone, mai cio che
    # si accetta.
    riga("ra-posto-alla-sua-ora", "30/12, decisione 7", "M2",
         [(PDD, "// SENTINEL_RA_ALLA_SUA_ORA", "  if (adessoMs >= t) return null;\n", "")],
         "vitest", [T_PDD, T_SQF],
         ["alla sua ora una dose ha PRESA, anche se una prima tiene ancora il posto",
          "due dosi a meno di un ora: le due proprieta tengono"]),
    riga("ra-posto-fino-a-tn", "30/12, decisione 7", "M2",
         [(PDD, "// SENTINEL_RA_POSTO_PRIMA", " || fase(tAltra, adessoMs, nMin) === 'oltre'", "")],
         "vitest", [T_PDD], ["una dose tiene il posto fino al suo T + n, non oltre"]),
    riga("ra-posto-con-esito", "30/12, decisione 7", "M1",
         [(PDD, "// SENTINEL_RA_POSTO_NON_REGISTRATA",
           "    if (!aperta(altra) && !bloccaCard(esiti?.[altra.key])) continue;", "    if (!aperta(altra)) continue;")],
         "vitest", [T_PDD], ["con una presa dichiarata in_corso tiene il posto"]),
    riga("ra-posto-stessa-ora", "30/12, decisione 7", "M2",
         [(PDD, "// SENTINEL_RA_POSTO_PRIMA", "tAltra >= t", "tAltra > t")],
         "vitest", [T_PDD], ["a ore uguali nessuna toglie PRESA all altra"]),
    riga("ra-posto-tolto", "30/12, decisione 7", "M1",
         [(DC, "// SENTINEL_RA_CARD_SENZA_PRESA",
           "  const aspetta = showPresaButton && typeof attesa === 'string' && attesa !== '';", "  const aspetta = false;")],
         "vitest", [T_DC, T_OGP],
         ["niente PRESA, ALTRO resta, e la riga a 16 px dice dopo quale dose viene",
          "le altre dicono dopo quale dose vengono, col giorno se e un altro; registrata la prima, "
          "PRESA passa alla seguente"]),
    riga("ra-posto-giorno", "30/12, modifica f", "--",
         [(OGGI, "const rigaAttesa = (entry) => {", "      altroGiorno: giorno !== effectiveDateStr(entry),",
           "      altroGiorno: false,")],
         "vitest", [T_OGP],
         ["le altre dicono dopo quale dose vengono, col giorno se e un altro; registrata la prima, "
          "PRESA passa alla seguente"]),
    riga("ra-posto-altro", "30/12, decisione 7", "M1",
         [(ALT, "SENTINEL_RA_ALTRO_SENZA_PRESA", "{!senzaPresa && (", "{true && (")],
         "vitest", [T_ALT],
         ["decisione 7 del 30/12: senza PRESA restano Saltata e Sospesa; Registra con l ora si apre lo stesso"]),
    riga("ra-posto-altro-vista", "30/12, decisione 7", "M1",
         [(OGGI, "// SENTINEL_RA_FOGLI_SENZA_PRESA", "senzaPresa={aspettano.has(altroModal.entry?.key)}",
           "senzaPresa={false}")],
         "vitest", [T_OGP], ["nel foglio di Altro di una dose che aspetta restano Saltata e Sospesa, senza L ho presa alle"]),
    riga("ra-posto-saltata", "30/12, punto a", "M1",
         [(SAL, "SENTINEL_RA_SALTATA_SENZA_PRESA", "{!senzaPresa && (", "{true && (")],
         "vitest", [T_SAL], ["punto a del 30/12: senza PRESA manca L ho presa alle, e le altre due voci restano"]),
    riga("ra-posto-saltata-vista", "30/12, punto a", "M1",
         [(OGGI, "<SaltataModal", "senzaPresa={aspettano.has(saltataModal.entry?.key)}", "senzaPresa={false}")],
         "vitest", [T_OGP],
         ["il foglio di una dose saltata che deve venire, alle 07:50: L ho presa alle c e 0 volte"]),
    riga("ra-posto-si-accetta", "30/12, decisione 7", "M2",
         [(ACT, "async function presa(entryKey, override = undefined) {",
           "    const { dateStr, hhmm } = resolveNow(getState());\n",
           "    if (selectEntryByKey(getState(), entryKey)?.ora_prevista > resolveNow(getState()).hhmm) return { ok: false };\n"
           "    const { dateStr, hhmm } = resolveNow(getState());\n")],
         "vitest", [T_POS],
         ["la 7 cambia cio che si propone, mai cio che si accetta: una PRESA arrivata su una dose che aspetta si registra"]),
    # Causa 2, regola 5: un gesto cambia l'esito della dose toccata e di
    # nessun'altra; un altro gesto sulla stessa dose porta con se la presa.
    riga("ra-esito-riuscita", "30/12, causa 2", "M2",
         [(AH, "// S2a: registered. No outcome stays on the dose of the gesture.",
           ".map((l) => chiaveEsito(l)).filter(soloLaToccata));", ".map((l) => chiaveEsito(l)));")],
         "vitest", [T_PRD],
         ["un gesto riuscito toglie solo l esito della dose toccata, non quello della dose che ricalcola",
          "annullamento della dose prima, non_registrata, con la rete"]),
    riga("ra-esito-fallita", "30/12, causa 2", "M2",
         [(AH, "// SENTINEL_S2A_ESITI_SULLE_CARD", ".filter((e) => e && soloLaToccata(e.chiave))", "")],
         "vitest", [T_PRD],
         ["un errore che porta anche l esito o la chiave di un altra dose tocca solo la dose del gesto"]),
    riga("ra-dichiarate-protette", "30/12, causa 2", "M2",
         [(ACT, "// SENTINEL_S2B_PROTETTE_INCERTE", "      if (chiave !== escludi && bloccaCard(e)) {",
           "      if (chiave !== escludi && (e.esito === ESITI.IN_CORSO || e.esito === ESITI.DA_VERIFICARE)) {")],
         "vitest", [T_PRD],
         ["presa della dose prima, non_registrata, con la rete", "presa della dose prima, rifiutata, con la rete"]),
    riga("ra-precedente-tenuta", "30/12, causa 2", "M2",
         [(ESR, "export function apriEsito(", "  return precedente === null ? nuovo : { ...nuovo, precedente };",
           "  return nuovo;")],
         "vitest", [T_ESR, T_PRD],
         ["apre portandola, solo se blocca ancora la sua card",
          "Saltata senza rete: torna la presa, con l ora del suo tocco e il motivo nuovo"]),
    riga("ra-precedente-rimessa", "30/12, causa 2", "M2",
         [(ESR, "export function seguiEsito(", "  if (!fallito) return { ...solo, precedente };",
           "  return { ...solo, precedente };")],
         "vitest", [T_ESR, T_PRD],
         ["incerto la tiene; fallito per certo la rimette, col motivo nuovo e l ora di prima",
          "fuori dal piano: una Saltata che non riesce rimette la presa, con Registra"]),
    riga("ra-precedente-altro-errore", "30/12, causa 2", "M2",
         [(AH, "// SENTINEL_S2A_ESITI_SULLE_CARD", "    if (scriveEsiti) esiti.lascia(chiaveGesto);",
           "    if (scriveEsiti) esiti.rimuovi([chiaveGesto]);")],
         "vitest", [T_PRD],
         ["un altro errore del telefono, dopo il quale non e partito niente: la presa resta com era"]),
    riga("ra-precedente-promemoria", "30/12, causa 2", "M1",
         [(ESR, "export function presaNellEsito(",
           "  return p && p.presa === true && ESITI_NOTI.includes(p.esito) ? p : null;", "  return null;")],
         "vitest", [T_ESR, T_ESS],
         ["presaAperta vede anche la presa che un altro gesto porta con se",
          "una presa dichiarata ci resta mentre un altro gesto sulla stessa dose e in viaggio o incerto"]),
    # Cause 3 e 11, decisioni 2 e 8: una presa si annulla solo dal foglio della
    # sua card. Le prime due righe rimettono com'era.
    riga("ra-com-era-secondo-tocco", "30/12, causa 3", "M1",
         [(OGGI, "<div {...tocchi.gestori}>", "<div {...tocchi.gestori}>", "<div>"),
          (OGGI, "const renderCard = (entry, statoVisivo, bucketDateStr) => (",
           "onUndoTap={(en, el) => setUndoModal({ open: true, entry: en, triggerEl: el })}",
           "onUndoTap={(en) => actions.annullaAssunzione(en.key)}")],
         "vitest", [T_OGK], ["un secondo tocco nello stesso punto non annulla la presa e non apre niente"]),
    riga("ra-annulla-quella", "30/12, causa 11", "M1",
         [(OGGI, "// SENTINEL_RA_ANNULLA_QUELLA", "onConfirm={(en) => actions.annullaAssunzione(en.key)}",
           ULTIMA_DI_PRIMA)],
         "vitest", [T_OGK],
         ["si annulla la dose della card toccata, anche se e di ieri ed e stata presa oggi dopo mezzanotte"]),
    riga("ra-spunta-apre", "30/12, decisione 8", "--",
         [(DC, "// SENTINEL_RA_SPUNTA",
           "onClick={undoTapEnabled ? (e) => onUndoTap(entry, e.currentTarget) : undefined}", "onClick={undefined}")],
         "vitest", [T_DC], ["la spunta apre il foglio di conferma, e non annulla niente"]),
    riga("ra-spunta-in-corso", "30/12, decisione 8", "M2",
         [(DC, "const undoTapEnabled = ", "isPresa && !bloccata && ", "isPresa && ")],
         "vitest", [T_DC],
         ["con la registrazione in_corso la figura e la stessa ma non si tocca",
          "con la registrazione da_verificare la figura e la stessa ma non si tocca"]),
    riga("ra-confermo", "30/12, decisione 2", "M2",
         [(UM, "SENTINEL_RA_CONFERMO", "onClick={onClose}", "onClick={togli}")],
         "vitest", [T_UM], ["Confermo presa e il primo tasto, e non cambia niente: chiude e basta"]),
    riga("ra-annullo-fuori-colonna", "30/12, decisione 10", "M2",
         [(UM, "SENTINEL_RA_CONFERMO", "                marginRight: 96,", "                marginRight: 0,")],
         "vitest", [T_UM],
         ["i due tasti: alti almeno 56, distanti 24, e quello che toglie lontano dalla colonna di PRESA"]),
    riga("ra-foglio-si-chiude", "30/12, causa 3", "M3",
         [(UM, "// SENTINEL_RA_FOGLIO_SI_CHIUDE", "else if (esito && vistoInCorso.current) chiudi();",
           "else if (false) chiudi();")],
         "vitest", [T_UM, T_OGK],
         ["risposta persa: il foglio si chiude appena la card ha l esito, anche se il gesto non e finito",
          "risposta persa: il foglio si chiude, anche col piano che non si rilegge, e la card dice l esito"]),
    riga("ra-foglio-una-volta", "30/12, causa 3", "--",
         [(UM, "// SENTINEL_RA_FOGLIO_UNA_VOLTA", "    if (!vivo.current) return;\n", "")],
         "vitest", [T_UM], ["chiuso una volta, la fine tardiva del gesto non chiude il foglio di un altra dose"]),
    riga("ra-foglio-dove-torna", "30/12, decisione 8", "M3",
         [(SEL, "SENTINEL_RA_DOVE_TORNA", "  return stato === 'da_registrare' ? 'da_registrare' : 'da_prendere';",
           "  return 'da_prendere';")],
         "vitest", [T_OGK, T_POS],
         ["il foglio dice che la dose torna in Da registrare quando il suo tempo e passato",
          "annullata dopo mezzanotte, la 23:30 torna da registrare, e il foglio lo dice prima"]),
    riga("ra-testi-annullo", "30/12, punto b", "M3",
         [(TES, "export function testoEsitoRegistrazione(",
           "  if (OP_ANNULLO.includes(e.op)) return testoEsitoAnnullo(e);\n", "")],
         "vitest", [T_TXT], ["punto b: gli esiti di un annullo hanno testi loro, uno per esito"]),
    # I tocchi ripetuti (F1 3.4, modifiche g e h): la pausa, la registrazione in
    # viaggio, la PRESA di un'altra dose, i dieci secondi dalla fine, il punto,
    # la lista che scorre, l'avviso sulla card.
    riga("ra-tocchi-catena", "30/12, causa 3", "M1",
         [(RIP, "// SENTINEL_RA_CATENA", "adesso - pausaDa < PAUSA_MS || ", "")],
         "vitest", [T_RIP, T_OGK],
         ["entro la pausa i tocchi sullo stesso punto non arrivano, e ognuno la fa ripartire",
          "una catena di tocchi non fa niente finche non passano 2 secondi senza; poi la spunta apre il foglio"]),
    riga("ra-tocchi-pausa-dalla-fine", "30/12, causa 3", "M1",
         [(RIP, "// SENTINEL_RA_CATENA", "giaAvvisata ? a.ultimo : Math.max(a.ultimo, a.fine)", "a.ultimo")],
         "vitest", [T_RIP], ["la pausa riparte dalla fine della registrazione"]),
    riga("ra-tocchi-avvisata-passa", "30/12, causa 3", "M2",
         [(RIP, "// SENTINEL_RA_CATENA", "giaAvvisata ? a.ultimo : Math.max(a.ultimo, a.fine)",
           "Math.max(a.ultimo, a.fine)")],
         "vitest", [T_RIP], ["ma non per la PRESA che ha gia avuto il suo avviso: quel tocco e voluto"]),
    riga("ra-tocchi-in-corso", "30/12, causa 3", "M1",
         [(RIP, "// SENTINEL_RA_CATENA", " || (inViaggio && !giaAvvisata)", "")],
         "vitest", [T_RIP], ["con la registrazione in viaggio non arrivano nemmeno dopo la pausa"]),
    riga("ra-tocchi-altra-dose", "30/12, causa 3", "M1",
         [(RIP, "// SENTINEL_RA_ALTRA_DOSE", "        presa && a.tipo === 'registra' && ",
           "        false && a.tipo === 'registra' && ")],
         "vitest", [T_RIP, T_OGK],
         ["la PRESA di un altra dose si scarta una volta fino a 10 secondi dalla fine della registrazione, e lo dice",
          "il primo tocco non la registra e lo dice sulla sua card; il secondo, dopo la pausa, si"]),
    riga("ra-tocchi-dieci-secondi", "30/12, modifica g", "M2",
         [(RIP, "// SENTINEL_RA_ALTRA_DOSE", " && adesso - a.fine <= ALTRA_DOSE_MS", "")],
         "vitest", [T_RIP, T_OGK],
         ["oltre 10 secondi dalla fine si registra",
          "oltre 10 secondi dalla fine della registrazione si registra (modifica g)"]),
    riga("ra-tocchi-dalla-fine", "30/12, modifica g", "M1",
         [(RIP, "// The end of a registration, seen when its outcome stops",
           "    if (a.inViaggio && !inViaggio) a.fine = Date.now();\n", "")],
         "vitest", [T_RIP, T_OGK],
         ["la PRESA di un altra dose si scarta una volta fino a 10 secondi dalla fine della registrazione, e lo dice",
          "con la registrazione ancora in viaggio, anche dopo la pausa, il primo tocco non la registra"]),
    riga("ra-tocchi-altro-punto", "30/12, causa 3", "M2",
         [(RIP, "const onClickCapture = useCallback(", "distanza(a, punto) <= RAGGIO_PX", "true")],
         "vitest", [T_RIP, T_OGK],
         ["entro 40 px e lo stesso punto, oltre e un altro",
          "chi tocca due PRESA diverse non aspetta: si registrano tutte e due"]),
    riga("ra-tocchi-scorsa", "30/12, causa 3", "M2",
         [(RIP, "// SENTINEL_RA_SCORSA", "ancora.current = null;", "void ancora;")],
         "vitest", [T_RIP, T_OGK],
         ["scorrere oltre 40 px o la rotella fanno cadere la regola; un dito che trema no",
          "la regola cade se la persona ha scorso la lista"]),
    riga("ra-avviso-resta", "30/12, modifica h", "M2",
         [(RIP, "const onWheelCapture = useCallback(() => {", "    ancora.current = null;",
           "    ancora.current = null;\n    setAvviso(null);")],
         "vitest", [T_RIP, T_OGK],
         ["l avviso resta coi tocchi scartati e con la lista che scorre; il tocco che passa lo toglie",
          "scorrere la lista non toglie l avviso (modifica h)"]),
    riga("ra-avviso-sulla-card", "30/12, modifica h", "M2",
         [(DC, "// SENTINEL_RA_CARD_SENZA_PRESA", "  const avvisa = showPresaButton && ", "  const avvisa = false && ")],
         "vitest", [T_DC], ["l avviso di un tocco ripetuto sta sotto PRESA, a 16 px, e non e verde (modifica h)"]),
    # Farmaci e orari, 31/12/2026, parte 4.1: un tasto che apre un foglio, un
    # orologio o una finestra ferma il secondo tocco nello stesso punto. Una riga
    # per tasto, o per tasti che aprono la stessa cosa: ogni sede ha il suo test.
    riga("fo-tocco-altro", "31/12, doppio tocco", "M3",
         [(DC, "onClick={(e) => onAltro(entry, e.currentTarget)}", 'data-tocco="apre"', "")],
         "vitest", [T_OGK],
         ["ALTRO, poi Saltata: il secondo tocco non fa niente; dopo la pausa si",
          "ALTRO, poi Sospesa: il secondo tocco non fa niente; dopo la pausa si"]),
    riga("fo-tocco-registra", "31/12, doppio tocco", "M3",
         [(DC, "{(mostraRegistraConOra || mostraHoLetto || mostraRegistra) && (", 'data-tocco="apre"', ""),
          (DC, "SENTINEL_S2B_NESSUNA_REGISTRAZIONE", 'data-tocco="apre"', ""),
          (EFP, 'data-tocco="apre"', 'data-tocco="apre"', "")],
         "vitest", [T_OGK],
         ["Registra sotto un esito, poi Saltata: il secondo tocco non fa niente; dopo la pausa si",
          "Registra, poi Saltata: il secondo tocco non fa niente; dopo la pausa si",
          "Registra fuori dal piano, poi Saltata: il secondo tocco non fa niente; dopo la pausa si"]),
    riga("fo-tocco-ora-scritta", "31/12, doppio tocco", "M3",
         [(DC, "onClick={(e) => onRegistraConOra(entry, esito, e.currentTarget)}", 'data-tocco="apre"', ""),
          (ALT, "data-tocco={iniziale ? 'apre' : undefined}", "data-tocco={iniziale ? 'apre' : undefined}", "")],
         "vitest", [T_OGK],
         ["Registra con l ora, poi la conferma gia accesa: il secondo tocco non fa niente; dopo la pausa si",
          "L ho presa alle, quando l orologio si apre con l ora gia scritta: il secondo tocco non la conferma"]),
    riga("fo-tocco-saltata-sospesa", "31/12, doppio tocco", "M3",
         [(DC, "const timeColumn = (", 'data-tocco="apre"', ""),
          (DC, "{hasSospesaTap ? (", 'data-tocco="apre"', ""),
          (DC, "<IconCheck color={t.checkStroke} />", 'data-tocco="apre"', ""),
          (DC, "          hasSospesaTap ? (", 'data-tocco="apre"', "")],
         "vitest", [T_OGK],
         ["la scritta SALTATA, poi Cambia in sospesa: il secondo tocco non fa niente; dopo la pausa si",
          "la scritta SOSPESA, poi Ripristina: il secondo tocco non fa niente; dopo la pausa si",
          "il cerchio di SALTATA, poi Cambia in sospesa: il secondo tocco non fa niente; dopo la pausa si",
          "il cerchio di SOSPESA, poi Ripristina: il secondo tocco non fa niente; dopo la pausa si"]),
    riga("fo-tocco-ritardo-rimaste", "31/12, doppio tocco", "M2",
         [(DC, "onClick={(e) => onGapTap(entry, e?.currentTarget)}", 'tocco="apre"', ""),
          (RST, 'data-tocco="apre"', 'data-tocco="apre"', "")],
         "vitest", [T_OGK],
         ["il ritardo da recuperare, poi Ripristina: il secondo tocco non fa niente; dopo la pausa si",
          "Elimina di una rimasta, poi la conferma: il secondo tocco non fa niente; dopo la pausa si"]),
    riga("fo-tocco-orologio-vuoto", "31/12, doppio tocco", "M2",
         [(ALT, "data-tocco={iniziale ? 'apre' : undefined}", "data-tocco={iniziale ? 'apre' : undefined}",
           'data-tocco="apre"')],
         "vitest", [T_OGK], ["L ho presa alle, quando l orologio si apre vuoto: il tocco dopo serve, e passa"]),
    riga("fo-tocco-voluto", "31/12, doppio tocco", "M2",
         [(RIP, "const onClickCapture = useCallback(", "distanza(a, punto) <= RAGGIO_PX", "true")],
         "vitest", [T_OGK],
         ["ALTRO, poi Saltata: un tocco voluto, piu lontano, passa subito",
          "Registra, poi Saltata: un tocco voluto, piu lontano, passa subito"]),
    # Parte 4.2, causa 4: il Mini scrive farmaco e orari tutto o niente, e conosce
    # la scheda che salva due volte (decisione 3, correzione h).
    riga("fo-mini-tutto-o-niente", "31/12, decisione 3", "M2",
         [(FA, "def create_farmaco(", "            farmaco_id = _inserisci(cur, current_user.id, payload)\n",
           "            farmaco_id = _inserisci(cur, current_user.id, payload)\n            conn.commit()\n"),
          (FA, "def update_farmaco(", "                _aggiorna(cur, current_user.id, farmaco_id, payload)\n",
           "                _aggiorna(cur, current_user.id, farmaco_id, payload)\n                conn.commit()\n")],
         "pytest", [T_FS],
         ["test_caduto_fra_farmaco_e_orari_non_resta_niente[nuovo]",
          "test_caduto_fra_farmaco_e_orari_non_resta_niente[modifica]"]),
    riga("fo-mini-salva-ripetuto", "31/12, decisione 3", "M1",
         [(FA, "SENTINEL_FO_SALVA_RIPETUTO",
           "ripetuto = farmaco_id is not None and _attivo(cur, current_user.id, farmaco_id)", "ripetuto = False")],
         "pytest", [T_FS],
         ["test_salva_ripetuto_dalla_stessa_scheda_non_crea_un_secondo_farmaco",
          "test_salva_ripetuto_con_la_scheda_corretta_scrive_i_dati_nuovi"]),
    riga("fo-mini-due-insieme", "31/12, decisione 3", "M1",
         [(FA, "# SENTINEL_FO_SEGNO", LUCCHETTO_DEL_SEGNO, ""),
          (FA, "# SENTINEL_FO_SEGNO", 'cur.fetchone()["valore"]', '(cur.fetchone() or {"valore": None})["valore"]')],
         "pytest", [T_FS], ["test_due_invii_insieme_un_farmaco_solo"]),
    riga("fo-mini-invio-vecchio", "31/12, correzione h", "M1+M3",
         [(FA, "SENTINEL_FO_GIA_SCRITTO", '    return "n" in segno and payload.invio_n <= segno["n"]', "    return False")],
         "pytest", [T_FS],
         ["test_un_invio_vecchio_o_gia_scritto_non_riscrive_niente[1]",
          "test_un_invio_vecchio_o_gia_scritto_non_riscrive_niente[2]",
          "test_una_modifica_vecchia_in_ritardo_non_riscrive_quella_nuova",
          "test_eliminato_in_mezzo_lo_ricrea_solo_un_salva_toccato_dopo"]),
    riga("fo-mini-invio-nuovo", "31/12, correzione h", "M2",
         [(FA, "SENTINEL_FO_GIA_SCRITTO", '    return "n" in segno and payload.invio_n <= segno["n"]',
           '    return "n" in segno')],
         "pytest", [T_FS], ["test_salva_ripetuto_con_la_scheda_corretta_scrive_i_dati_nuovi"]),
    riga("fo-mini-non-rimette", "31/12, decisione 3", "M1",
         [(FA, "def update_farmaco(", "if not _attivo(cur, current_user.id, farmaco_id):", "if False:")],
         "pytest", [T_FS], ["test_una_modifica_di_un_farmaco_eliminato_non_lo_rimette"]),
    riga("fo-mini-passato", "31/12, decisione 6", "M1",
         [(FA, "def _controlla_inizio(", "if payload.data_inizio < oggi_parete() - _MARGINE:", "if False:"),
          (FA, "SENTINEL_FO_DATE_PASSATE", " and giorno < limite and ", " and False and ")],
         "pytest", [T_FS],
         ["test_un_farmaco_nuovo_non_comincia_nel_passato", "test_un_farmaco_nuovo_non_porta_date_passate",
          "test_una_modifica_tiene_le_date_salvate_e_non_ne_aggiunge_di_passate"]),
    riga("fo-mini-date-salvate", "31/12, decisione 6", "M2",
         [(FA, "SENTINEL_FO_DATE_PASSATE", " and (giorno, o.ora_prevista) not in tenute:", ":")],
         "pytest", [T_FS], ["test_una_modifica_tiene_le_date_salvate_e_non_ne_aggiunge_di_passate"]),
    riga("fo-mini-margine", "31/12, decisione 6", "M2",
         [(FA, "_MARGINE = timedelta(days=1)", "timedelta(days=1)", "timedelta(days=0)")],
         "pytest", [T_FS],
         ["test_un_farmaco_nuovo_non_comincia_nel_passato", "test_un_farmaco_nuovo_non_porta_date_passate"]),
    riga("fo-mini-orari-e-tipo", "31/12, regole del salvataggio", "M1",
         [(MOO, "SENTINEL_FO_ORARI_E_TIPO", "if any(o.data_specifica is None for o in orari):", "if False:"),
          (MOO, "SENTINEL_FO_ORARI_E_TIPO", "elif any(o.data_specifica is not None for o in orari):", "elif False:")],
         "pytest", [T_FS], ["test_gli_orari_della_richiesta_vecchia_seguono_il_tipo_del_farmaco"]),
    # La richiesta del telefono: una sola, con gli orari; e un Mini di prima, che
    # non li conferma, non passa mai per salvato.
    riga("fo-telefono-un-invio", "31/12, decisione 3", "M2",
         [(SF, "const corpo = {", ", orari: righe };", " };")],
         "vitest", [T_SF, T_CT],
         ["farmaco nuovo: una richiesta sola, con gli orari, il codice della scheda e il numero dell invio",
          "F1 con id null: ogni campo mandato e dichiarato da FarmacoCreate, orari compresi",
          "F1 con id 42: ogni campo mandato e dichiarato da FarmacoUpdate, orari compresi"]),
    riga("fo-telefono-campo-ignoto", "31/12, decisione 3", "M2",
         [(SF, "const corpo = {", ", orari: righe };", ", orari: righe, scheda: 1 };")],
         "vitest", [T_CT],
         ["F1 con id null: ogni campo mandato e dichiarato da FarmacoCreate, orari compresi",
          "F1 con id 42: ogni campo mandato e dichiarato da FarmacoUpdate, orari compresi"]),
    riga("fo-telefono-mini-di-prima", "31/12, regole del salvataggio", "M2",
         [(SF, "const { orari: confermati, ...scritto } = risposta;", "if (Array.isArray(confermati)) {", "if (true) {")],
         "vitest", [T_SF],
         ["un Mini di prima, che non conferma gli orari: partono con la richiesta di prima, sul farmaco appena scritto",
          "un Mini di prima, e gli orari non passano: lo dice portando il numero del farmaco"]),
    riga("fo-telefono-illeggibile", "31/12, regole del salvataggio", "M2",
         [(SF, "const risposta = id === null", 'if (!risposta || typeof risposta.id !== "number") {', "if (false) {")],
         "vitest", [T_SF], ["un 2xx che non si legge non e una conferma e non e un rifiuto"]),
    # I tre esiti, e mai il falso: un incerto non e un rifiuto, un rifiuto non e
    # un incerto.
    riga("fo-esito-incerto-negato", "31/12, decisione 3", "M1",
         [(SR, "// SENTINEL_FO_RIFIUTO_CERTO", "RIFIUTI_SALVA[codice] ?? null;", 'RIFIUTI_SALVA[codice] ?? "rifiuto";')],
         "vitest", [T_SRF],
         ["nessuna conferma (DB_UNAVAILABLE): non si sa, mai non salvato",
          "nessuna conferma (RISPOSTA_ILLEGGIBILE): non si sa, mai non salvato",
          "un errore senza codice: non si sa"]),
    riga("fo-esito-rifiuto-sfumato", "31/12, decisione 3", "M2",
         [(SR, "// SENTINEL_FO_RIFIUTO_CERTO", "RIFIUTI_SALVA[codice] ?? null;", "null;")],
         "vitest", [T_SRF],
         ["il Mini ha detto no (CONSTRAINT_VIOLATION): non salvato, col motivo",
          "un altro no del Mini: non eliminato, col motivo, e la copia non si tocca"]),
    riga("fo-esito-senza-rete", "31/12, decisione 3", "M3",
         [(SR, "async _richiestaFarmaco(manda, dopo) {",
           'if (typeof navigator !== "undefined" && navigator.onLine === false) {', "if (false) {")],
         "vitest", [T_SRF],
         ["telefono senza rete prima dell invio: non salvato, e non parte niente",
          "senza rete prima dell invio: non eliminato, e non parte niente"]),
    riga("fo-esito-tardivo", "31/12, decisione 3", "M2",
         [(SR, "// SENTINEL_FO_SALVA_SCADUTA", "err.seguito = chiamata.then(", "void chiamata.then(")],
         "vitest", [T_SRF],
         ["nessuna risposta entro l attesa: non si sa; la fine tardiva dice salvato e scrive la copia",
          "la fine tardiva che e un rifiuto dice non salvato, e una caduta non dice niente"]),
    riga("fo-copia-del-telefono", "31/12, decisione 3", "M1",
         [(SR, "// SENTINEL_FO_SYNC_TRE_ESITI",
           "          await this._local.specchiaFarmaco(scritto.farmaco, scritto.orari);\n", "")],
         "vitest", [T_SRF],
         ["salvato: rende quello che il Mini ha scritto, dopo averlo messo nella copia del telefono"]),
    riga("fo-gia-eliminato", "31/12, regole del salvataggio", "--",
         [(SR, "// SENTINEL_FO_GIA_ELIMINATO", 'if (!err || err.code !== "NOT_FOUND") throw err;', "throw err;")],
         "vitest", [T_SRF], ["gia eliminato (404): non e un errore"]),
    riga("fo-elenco-dalla-copia", "31/12, correzione l", "M1",
         [(SR, "SENTINEL_FO_LEGGI_ELENCO", "      return null;\n",
           "      return { farmaci: await this._local.getFarmaci({ soloAttivi: true }), orari: await this._local.getAllOrari() };\n")],
         "vitest", [T_SRF],
         ["se il Mini non risponde rende null, e mai la copia: dalla copia non si dice che un farmaco non c e",
          "oltre l attesa rende null"]),
    riga("fo-senza-mini-tutto-o-niente", "31/12, regole del salvataggio", "M2",
         [(LR, "SENTINEL_FO_LOCALE_SALVA", 'db.transaction("rw", [db.farmaci, db.orari_base], async () => {',
           '((_m, _t, f) => f())("rw", [db.farmaci, db.orari_base], async () => {')],
         "vitest", [T_LRF], ["caduto a meta non resta niente: ne il farmaco ne gli orari"]),
    # Dopo il salvataggio: elenco e Oggi seguono la risposta subito, una presa
    # registrata resta registrata, e niente di letto prima li ricopre.
    riga("fo-mostra-subito", "31/12, regole del salvataggio", "M2",
         [(ACT, "// SENTINEL_FO_DUBBIO_SUPERATO", "    mostraElenco(\n      conLui", "    void ((..._a) => {})(\n      conLui")],
         "vitest", [T_AFA],
         ["salvato, e l elenco non si rilegge: compare lo stesso nell elenco e in Oggi, e nessun errore a schermo"]),
    riga("fo-mostra-presa-registrata", "31/12, regole del salvataggio", "M1",
         [(AH, "SENTINEL_QV_SOLO_ACCETTATE",
           "  const entrate = registro.conferma(gesto, accettate, confermateAl(repo, accettate));\n",
           "  const entrate = accettate;\n  registro.cade(gesto);\n")],
         "vitest", [T_AFA],
         ["una presa registrata resta registrata nel piano che si vede subito, senza rileggere il Mini"]),
    riga("fo-elenco-vecchio", "31/12, regole del salvataggio", "M2",
         [(ACT, "// SENTINEL_FO_ELENCO_VECCHIO", "if (!elenco || da !== salvataggi) return false;",
           "if (!elenco) return false;")],
         "vitest", [T_AFA], ["una rilettura partita prima di un altro salvataggio non lo ricopre"]),
    riga("fo-piano-in-volo", "31/12, regole del salvataggio", "M2",
         [(ACT, "// SENTINEL_FO_STATO_DI_ADESSO", "const adesso = getState();", "const adesso = state;")],
         "vitest", [T_AFA], ["il farmaco salvato mentre il registro si legge resta in Oggi"]),
    riga("fo-eliminato-altrove", "31/12, regole del salvataggio", "M1",
         [(ACT, "// SENTINEL_FO_ELENCO_DOPO_UN_NO", " && fatti.causa !== 'assente') return;", ") return;")],
         "vitest", [T_AFA],
         ["eliminato intanto da un altro telefono: non salvato, lo dice, e l elenco si rilegge subito"]),
    riga("fo-elimina-subito", "31/12, regole del salvataggio", "M1",
         [(ACT, "async function deleteFarmaco(id) {", "    mostraElenco(\n", "    void ((..._a) => {})(\n")],
         "vitest", [T_AFA],
         ["(5) eliminato: via dall elenco e da Oggi subito, anche se l elenco non si rilegge"]),
    # La riga «Non so ancora se ...»: non sparisce da sola, non dice «va aggiunto
    # di nuovo» finche puo arrivare, e non lo dice mai di un farmaco che c'e.
    riga("fo-incerto-conclude-presto", "31/12, correzione l", "M1",
         [(SLV, "SENTINEL_FO_RISOLVI_INCERTO",
           "  if (aperta || adessoMs < record.inviata_ms + ATTESA_REGISTRAZIONE_MS + MARGINE_NON_REGISTRATA_MS) return record;\n",
           "  void aperta;\n")],
         "vitest", [T_SLV],
         ["nuovo: non c e, ma l invio puo ancora arrivare: non si sa ancora",
          "finche la richiesta e aperta non conclude che non e stato salvato, nemmeno oltre il tempo"]),
    riga("fo-incerto-scritto-a-meta", "31/12, correzione l", "M1",
         [(SLV, "SENTINEL_FO_RISOLVI_INCERTO", "farmaco_id: id, nome };", "farmaco_id: record.farmaco_id };")],
         "vitest", [T_SLV],
         ["nuovo: c e, ma senza l ultima correzione della scheda: mai va aggiunto di nuovo, sono modifiche da rifare"]),
    riga("fo-incerto-elenco-di-prima", "31/12, correzione l", "M1",
         [(ACT, "async function salvaFarmaco(id, farmacoData, orari, invio) {",
           "const scheda = schede.get(segno.id) ?? { noti:", "const scheda = { noti:")],
         "vitest", [T_AFA],
         ["due Salva senza risposta dalla stessa scheda: il farmaco scritto dal primo, riletto in mezzo, "
          "non diventa uno da aggiungere"]),
    riga("fo-incerto-gia-rifatto", "31/12, correzione l", "M1",
         [(ACT, "// SENTINEL_FO_DUBBIO_SUPERATO",
           "(r.stato === STATI_INCERTO.DA_RIFARE && nomeUguale(r.nome, salvato.nome))", "false")],
         "vitest", [T_AFA],
         ["va aggiunto di nuovo, e la persona lo aggiunge da un altra scheda: la riga non lo chiede una seconda volta"]),
    riga("fo-dubbio-di-prima", "31/12, decisione 3", "M1",
         [(ACT, "// SENTINEL_FO_DUBBIO_DI_PRIMA", "fatti.causa === 'offline' && forseScritto", "false")],
         "vitest", [T_AFA],
         ["un altro Salva che non parte non dice non salvato: il primo puo essere stato scritto"]),
    riga("fo-dubbio-inventato", "31/12, decisione 3", "M2",
         [(ACT, "// SENTINEL_FO_DUBBIO_DI_PRIMA", "fatti.causa === 'offline' && forseScritto", "fatti.causa === 'offline'")],
         "vitest", [T_AFA], ["non salvato per la rete: dice di controllare la connessione"]),
    riga("fo-incerto-riletto", "31/12, regole del salvataggio", "M2",
         [(ACT, "// SENTINEL_FO_RILETTURA_AI_TRIGGER", "if (elencoInDubbio()) rileggiElenco();", "")],
         "vitest", [T_AFA],
         ["riletto l elenco dal Mini, il farmaco c e: dice salvato, e compare nell elenco e in Oggi"]),
    # In fretta, e non al minuto delle registrazioni: in quel tempo il farmaco si
    # aggiunge un'altra volta. Una lettura per volta, e nessuna senza un dubbio.
    riga("fo-elenco-in-fretta", "31/12, risposta alla chiusura, punto 1", "M1",
         [(ACT, "SENTINEL_FO_RILETTURA_IN_FRETTA",
           "if (getState().status === 'ready' && elencoInDubbio()) rileggiElenco();", "void rileggiEsiti();")],
         "vitest", [T_ACS],
         ["al ritorno della rete subito, e non dopo il minuto delle registrazioni",
          "al ritorno in primo piano subito, e non dopo il minuto delle registrazioni",
          "altrimenti ogni 15 secondi, e quando si sa smette"]),
    riga("fo-elenco-ogni-15", "31/12, risposta alla chiusura, punto 1", "M1",
         [(ACX, "// SENTINEL_FO_TIMER_ELENCO", "if (!salvataggioInAttesa) return undefined;", "return undefined;")],
         "vitest", [T_ACS], ["altrimenti ogni 15 secondi, e quando si sa smette"]),
    riga("fo-elenco-una-per-volta", "31/12, risposta alla chiusura, punto 1", "--",
         [(ACT, "SENTINEL_FO_UNA_LETTURA", "if (lettura !== null) {", "if (false) {")],
         "vitest", [T_ACS],
         ["una lettura per volta: chi la chiede intanto aspetta quella, e un altra parte solo se non e riuscita"]),
    riga("fo-elenco-senza-dubbio", "31/12, risposta alla chiusura, punto 1", "--",
         [(ACT, "function elencoInDubbio() {",
           "return elencoDaRileggere || incerti.some((r) => r.stato === STATI_INCERTO.ATTESA);", "return true;")],
         "vitest", [T_ACS], ["senza niente in attesa non si legge niente"]),
    riga("fo-elenco-scheda-nuova", "31/12, risposta alla chiusura, punto 1", "M1",
         [(FT, "// The farmaco they are about to add may be the one of a line in doubt.",
           "actions.rileggiSalvataggi();", "")],
         "vitest", [T_FTS], ["chi apre una scheda nuova fa rileggere l elenco"]),
    riga("fo-incerto-riaperta", "31/12, correzione l", "M2",
         [(ACT, "// SENTINEL_FO_INIT_INCERTI", "if (incertiRimasti.length > 0) impostaIncerti(incertiRimasti);", "")],
         "vitest", [T_AFA], ["lo dice alla scheda, e lo ricorda anche dopo una riapertura"]),
    # La scheda: un codice solo finche e aperta, aperta coi suoi dati se non e
    # salvato, ferma e coi tasti spenti mentre aspetta.
    riga("fo-scheda-codice", "31/12, decisione 3", "M1",
         [(FT, "// SENTINEL_FO_COMMIT_SAVE", "const segno = { id: invio.current.id, n: invio.current.n + 1 };",
           "const segno = { id: defaultNewId(), n: 1 };")],
         "vitest", [T_FTS],
         ["un altro «Salva» della stessa scheda, anche corretta, porta lo stesso codice e il numero dopo"]),
    riga("fo-scheda-si-chiude", "31/12, regole del salvataggio", "M2",
         [(FT, "// SENTINEL_FO_COMMIT_SAVE",
           "        setAvvisoSalva(result?.testo ?? testoSalvaNonRiuscito(result ?? {}));\n",
           "        setAvvisoSalva(result?.testo ?? testoSalvaNonRiuscito(result ?? {}));\n        onClose();\n")],
         "vitest", [T_FTS],
         ["non_salvato: la scheda resta aperta coi suoi dati, e dice che cosa e successo",
          "non_si_sa: la scheda resta aperta coi suoi dati, e dice che cosa e successo"]),
    # Chiusa senza sapere: «modifiche non salvate» si dice solo quando e certo.
    riga("fo-chiusa-senza-sapere", "31/12, regole del salvataggio", "M1",
         [(FT, "// SENTINEL_FO_CHIUDE_SENZA_SAPERLO", "if (isDirty && form !== formIncerto.current) {", "if (isDirty) {")],
         "vitest", [T_FTS],
         ["non si sa: si chiude e basta, perche «modifiche non salvate» puo essere falso",
          "non si sa, e il «Salva» dopo non parte: si chiude e basta, perche «modifiche non salvate» puo essere falso"]),
    riga("fo-chiusa-corretta", "31/12, regole del salvataggio", "M2",
         [(FT, "// SENTINEL_FO_CHIUDE_SENZA_SAPERLO", "if (isDirty && form !== formIncerto.current) {",
           "if (isDirty && formIncerto.current === null) {")],
         "vitest", [T_FTS],
         ["corretta dopo un non si sa: lo chiede, perche quei dati di certo non sono salvati"]),
    riga("fo-chiusa-non-partita", "31/12, regole del salvataggio", "M2",
         [(FT, "// SENTINEL_FO_COMMIT_SAVE", "if (!NON_PARTITO.includes(result?.causa)) {", "if (true) {")],
         "vitest", [T_FTS, T_FTC],
         ["corretta dopo un non si sa, e la correzione non parte: lo chiede, perche quei dati di certo non sono salvati",
          "un «Salva» che non parte per la memoria del telefono non dice niente di quello di prima"]),
    riga("fo-chiusa-rifiutata", "31/12, regole del salvataggio", "M2",
         [(FT, "// SENTINEL_FO_COMMIT_SAVE", "=== ESITI_SALVA.NON_SI_SA ? form : null;",
           "=== ESITI_SALVA.NON_SI_SA ? form : formIncerto.current;")],
         "vitest", [T_FTS],
         ["rifiutata dal Mini dopo un non si sa: lo chiede, perche quei dati di certo non sono salvati"]),
    riga("fo-scheda-senza-orari", "31/12, regole del salvataggio", "M1",
         [(FT, "// SENTINEL_FO_COMMIT_SAVE",
           "        if (result?.farmacoId != null) setScrittoSulMini(result.farmacoId);\n", "")],
         "vitest", [T_FTS],
         ["il farmaco c e gia sul Mini senza orari: il «Salva» dopo e una modifica di quello"]),
    riga("fo-tasti-spenti", "31/12, regole del salvataggio", "M1",
         [(FT, "onClick={handleSalva}", "disabled={!canSave || submitting}", "disabled={!canSave}"),
          (CM, "onClick={onConfirm}", "disabled={attesa}", "")],
         "vitest", [T_FTS],
         ["mentre salva lo dice, e i tasti sono spenti: anche quelli che chiudono",
          "al tocco si spegne e lo dice; un secondo tocco non manda niente"]),
    riga("fo-scheda-ferma", "31/12, regole del salvataggio", "M2",
         [(FT, "// SENTINEL_FO_SCHEDA_FERMA", "if (!inCorso.current) scrivi(prossimo);", "scrivi(prossimo);")],
         "vitest", [T_FTS],
         ["mentre salva la scheda sta ferma: quello che si scrive adesso andrebbe via con lei, senza dirlo"]),
    riga("fo-scheda-ferma-tutta", "31/12, regole del salvataggio", "M2",
         [(FT, "// SENTINEL_FO_SCHEDA_FERMA", "seNonSalva(scriviRemovedOrari)", "scriviRemovedOrari"),
          (FT, "const [wizard, scriviWizard] = useState(null);", "seNonSalva(scriviWizard)", "scriviWizard")],
         "vitest", [T_FTS],
         ["mentre salva, «Ripristina» non butta gli orari tolti",
          "mentre salva, «No, ho finito» non butta i giorni della guida"]),
    riga("fo-piede-fermo", "31/12, risposta alla chiusura, punto 2", "M2",
         [(FT, "SENTINEL_FO_PIEDE_FERMO", "piedeFermo ? 'sticky bottom-0 z-20", "false ? 'sticky bottom-0 z-20")],
         "vitest", [T_FTS],
         ["l avviso e i due tasti stanno insieme, fermi al bordo in basso: si vedono senza scorrere"]),
    riga("fo-elenco-dice", "31/12, correzione l", "M2",
         [(FT, "// SENTINEL_FO_RIGHE_INCERTE", "  if (righe.length === 0) return null;", "  return null;"),
          (FT, "SENTINEL_FO_SENZA_ORARI", "{senzaOrari && (", "{false && (")],
         "vitest", [T_FTS],
         ["in attesa: la riga c e, senza un tasto per toglierla", "un farmaco senza orari lo dice sulla sua card"]),
    riga("fo-testo-incerto", "31/12, decisione 3", "M3",
         [(TES, "export function testoSalvaNonRiuscito(", "  if (esito === 'non_si_sa') return NON_SI_SA_SALVATO;\n", "")],
         "vitest", [T_TXT],
         ["solo un rifiuto certo dice Non salvato, e un esito che non si sa non lo dice mai"]),
    # La 4.3: la regola del cambio, da sola. Chi resta dov'e: passate, dichiarate,
    # chiuse, ricalcolate.
    riga("fo-cambio-passata", "31/12, decisione 1b", "M1",
         [(CAM, "SENTINEL_FO_FERME", "v.dichiarata || v.t <= adessoMs || ", "v.dichiarata || ")],
         "vitest", [T_CAM], ["regola: 1. la 08:00 non registrata passa alle 14:00"]),
    riga("fo-cambio-dichiarata", "31/12, decisione 1e", "M1",
         [(CAM, "SENTINEL_FO_FERME", "v.chiusa || v.dichiarata || ", "v.chiusa || ")],
         "vitest", [T_CAM], ["prima della sua ora vale come presa: la dose resta, e alla nuova ora non ce n e un altra"]),
    riga("fo-cambio-chiusa", "31/12, decisione 1a", "M3",
         [(CAM, "SENTINEL_FO_FERME", "v.chiusa || v.dichiarata || ", "v.dichiarata || ")],
         "vitest", [T_CAM],
         ["una dose segnata saltata prima della sua ora e gia decisa: resta li, e alla nuova ora non ce n e un altra"]),
    riga("fo-cambio-ricalcolata", "31/12, decisione 1g", "M3",
         [(CAM, "SENTINEL_FO_FERME", " || (v.spostata && n !== null && entro(v.giorno));", ";")],
         "vitest", [T_CAM], ["restano alla loro ora, col loro numero"]),
    riga("fo-cambio-ricalcolata-fuori", "31/12, correzione m", "M2",
         [(CAM, "SENTINEL_FO_FERME", "n !== null && entro(v.giorno)", "n !== null")],
         "vitest", [T_CAM],
         ["tolta prima della sua ora sparisce, anche se l aveva spostata una presa",
          "se con lo stesso cambio la terapia finisce prima del suo giorno, va alla sua ora nuova come le altre"]),
    # Dove vanno quelle che devono venire: la meta, piu tardi sempre, senza scavalcarsi.
    riga("fo-cambio-meta", "31/12, decisione 1d", "M1",
         [(CAM, "SENTINEL_FO_META", "2 * (n.t - ultima.t) < n.sopra ? ultima : null", "false ? ultima : null")],
         "vitest", [T_CAM], ["la meta esatta basta, un minuto meno no"]),
    riga("fo-cambio-piu-tardi", "31/12, correzione a", "M2",
         [(CAM, "SENTINEL_FO_META", "n.t < v.t && 2 * (", "2 * (")],
         "vitest", [T_CAM], ["regola: correzione a: piu tardi ci va sempre, anche vicino a una pillola presa tardi"]),
    riga("fo-cambio-scavalca", "31/12, correzione b", "M1",
         [(CAM, "SENTINEL_FO_META", "    davanti.push({ ...s.posto,", "    if (!s.resta) davanti.push({ ...s.posto,")],
         "vitest", [T_CAM], ["regola: correzione b: due dosi non si scavalcano"]),
    riga("fo-cambio-pillola", "31/12, decisione 1d", "M1",
         [(CAM, "// Every pill declared counts as a dose before", "const davanti = [...pillole];", "const davanti = [];")],
         "vitest", [T_CAM], ["conta anche la pillola di una dose che viene dopo, presa in anticipo"]),
    # La fine della terapia, e i cambi di fila.
    riga("fo-cambio-ultimo-giorno", "31/12, scelta 2 A", "M2",
         [(CAM, "    } else if (n === null || (!n.vera", "(!n.vera && n.giorno < inizio)", "!n.vera")],
         "vitest", [T_CAM],
         ["regola: scelta 2: l ultimo giorno della terapia la 23:30 resta, perche le 00:30 sono dopo la fine"]),
    riga("fo-cambio-fine-ferma", "31/12, correzione e", "M1",
         [(CAM, "SENTINEL_FO_FERMA_ANCHE_PRIMA", "? null : troppoVicina(n, seguono);", "? null : null;")],
         "vitest", [T_CAM], ["regola: correzione e: chi resta per la fine ferma anche la dose prima"]),
    riga("fo-cambio-oltre-fine", "31/12, correzione d", "M1",
         [(CAM, "// A day on screen, or kept, is already here",
           "dosi.push(d.vera ? conLoStato({ ...d, oraVera: d.ora }) : d);", "if (d.vera) dosi.push(conLoStato({ ...d, oraVera: d.ora }));")],
         "vitest", [T_CAM], ["regola: correzione d: gli orari continuano oltre la fine, e resta una dose sola"]),
    riga("fo-cambio-oltre-fine-tutti", "31/12, correzione d", "M2",
         [(CAM, "SENTINEL_FO_OLTRE_LA_FINE", "aDate(farmaco) ? vere : dosiNaturali(", "true ? vere : dosiNaturali(")],
         "vitest", [T_CAM],
         ["regola: scelta 2: l ultimo giorno della terapia la 23:30 resta, perche le 00:30 sono dopo la fine"]),
    riga("fo-cambio-il-suo-posto", "31/12, F1, meno dosi di prima mai", "M2",
         [(CAM, "SENTINEL_FO_IL_SUO_POSTO", "const posto = (v) => v.posto ?? v;", "const posto = (v) => v;")],
         "vitest", [T_CAM],
         ["una dose rimasta alla vecchia ora non prende il posto di una che deve venire",
          "si abbina dalla sua ora scritta, e non da quella a cui e andata"]),
    riga("fo-cambio-tolta-sola", "31/12, F1, meno dosi di prima mai", "M2",
         [(CAM, "SENTINEL_FO_IL_SUO_POSTO", "v.tolta && !v.posto ? 0 : DODICI_ORE_MIN", "DODICI_ORE_MIN")],
         "vitest", [T_CAM], ["una dose gia tolta non prende il posto di una che deve venire"]),
    riga("fo-cambio-occupati", "31/12, F1, meno dosi di prima mai", "M2",
         [(CAM, "// A day on screen, or kept, is already here", "    if (occupati.has(`${d.giorno} ${d.ora}`)) continue;\n", "")],
         "vitest", [T_CAM], ["l inizio portato a oggi, e poi un altro cambio: nessuna dose di oggi si perde"]),
    # Chi e chi: i pari.
    riga("fo-cambio-pari", "31/12, F1 sezione 3, passo 3", "M2",
         [(CAM, "SENTINEL_FO_COPPIE", "    if (qui === punti[i * largo + j - 1]) j -= 1;\n",
           "    if (qui === punti[(i - 1) * largo + j]) i -= 1;\n    else if (qui === punti[i * largo + j - 1]) j -= 1;\n")],
         "vitest", [T_CAM], ["a pari in tutto resta sola la piu presto: la dose che deve venire c e ancora"]),
    riga("fo-cambio-stesso-giorno", "31/12, F1 sezione 3, passo 3", "M1",
         [(CAM, "SENTINEL_FO_COPPIE", "(giorno === n.giorno ? 1 : 0)", "0")],
         "vitest", [T_CAM], ["regola: 13. la 08:00, presa, passa alle 20:00"]),
    # Le aggiunte, e i numeri.
    riga("fo-cambio-aggiunta-passata", "31/12, decisione 1c", "M1",
         [(CAM, "SENTINEL_FO_AGGIUNTE", "n.t <= adessoMs ? 'passata' : null", "null")],
         "vitest", [T_CAM], ["regola: 4. si aggiunge la 06:00, che sono passate"]),
    riga("fo-cambio-aggiunta-vicina", "31/12, decisione 1c", "M1",
         [(CAM, "SENTINEL_FO_AGGIUNTE", "      if (vicina !== null) perche = 'vicina';\n", "")],
         "vitest", [T_CAM], ["una dose aggiunta troppo vicina dice a quale"]),
    riga("fo-cambio-data-domani", "31/12, scelta 4 A", "M2",
         [(CAM, "SENTINEL_FO_AGGIUNTE", "!(date && n.giorno > oggi)", "true")],
         "vitest", [T_ACM],
         ["una data scritta da domani in poi compare sempre, anche se quella prima dell elenco e di dieci giorni fa"]),
    riga("fo-cambio-numeri-usati", "31/12, F1 misura c", "M2",
         [(CAM, "// ---- the days ----", "    if (passato) (tenuti[giorno]?.usati ?? []).forEach((x) => presi.add(x));\n", "")],
         "vitest", [T_CAM], ["un numero di oggi non passa a un altra dose nemmeno al cambio dopo"]),
    riga("fo-cambio-numero-domani", "31/12, scelta 1 A e correzione c", "M1",
         [(CAM, "// ---- the days ----", "const suoNumero = passato || v.chiusa || v.dichiarata || v.spostata;",
           "const suoNumero = true;")],
         "vitest", [T_CAM], ["regola: correzione c: anche domani un numero e di una dose sola"]),
    riga("fo-cambio-a-caso", "31/12, F1, la corsa a caso", "M1",
         [(CAM, "SENTINEL_FO_AGGIUNTE", "        else if (dopoDi && 2 * (dopoDi.t - n.t) < n.sotto) vicina = dopoDi;\n", "")],
         "vitest", [T_CAC],
         ["a orari fissi nessuna dose sotto la meta, riproposta, persa, o con l ora o il numero di un altra"]),
    # Dove quel giorno c'e una dose registrata non ne va un'altra: ne spostata ne aggiunta.
    riga("fo-ora-occupata", "01/01, risposta 1 alla fermata", "M1",
         [(CAM, "SENTINEL_FO_META", "registrataAlle(n.t) ?? (", "null ?? (")],
         "vitest", [T_CAM, T_CAC],
         ["regola: ora occupata, esempio 1: la 20:00 andrebbe alle 14:00, dove oggi c e la 14:00 presa alle 10:00",
          "a orari fissi nessuna dose sotto la meta, riproposta, persa, o con l ora o il numero di un altra"]),
    riga("fo-ora-occupata-nuova", "01/01, risposta 1 alla fermata", "M1",
         [(CAM, "SENTINEL_FO_AGGIUNTE", "let vicina = registrataAlle(n.t);", "let vicina = null;")],
         "vitest", [T_CAM],
         ["regola: ora occupata, esempio 2: la 14:00, presa alle 11:00, era diventata 18:00, e si aggiunge di nuovo la 14:00"]),
    # Una dose registrata che una fine anticipata nasconde: e ancora quella, e non fa sparire
    # quelle che devono venire.
    riga("fo-nascosta", "01/01, risposta 3 alla fermata", "M1",
         [(CAM, "SENTINEL_FO_NASCOSTE", "if (viste.has(key) || ", "if (true || ")],
         "vitest", [T_CAM],
         ["una dose di domani gia presa e ancora quella, dopo una fine messa a oggi e poi tolta",
          "una data di domani gia presa, tolta quando era l ultima dell elenco e poi rimessa, e ancora quella"]),
    riga("fo-nascosta-sola", "01/01, risposta 3 alla fermata", "M2",
         [(CAM, "SENTINEL_FO_NASCOSTE", "tolta: true, ", "")],
         "vitest", [T_CAM], ["e non prende il posto di una che deve venire"]),
    # Il costruttore: l'ora dal registro, le registrate senza orario, le ore tenute.
    riga("fo-ora-dal-registro", "31/12, decisione 1a", "M3",
         [(PB, "SENTINEL_FO_ORA_DAL_REGISTRO", "STATI_CHIUSI.includes(log.stato) ? oraDelLog(log) : null", "null")],
         "vitest", [T_PB], ["presa: l ora e quella del registro, non quella nuova degli orari"]),
    riga("fo-registrata-senza-orario", "31/12, decisione 1a", "M2",
         [(PB, "SENTINEL_FO_REGISTRATE_SENZA_ORARIO", "if (viste.has(key) || ", "if (true || ")],
         "vitest", [T_PB],
         ["se negli orari non c e piu, c e lo stesso", "se e di prima della nuova data d inizio, c e lo stesso"]),
    riga("fo-registrata-dopo-la-fine", "31/12, F1 sezione 3", "--",
         [(PB, "SENTINEL_FO_REGISTRATE_SENZA_ORARIO", "      if (farmaco.data_fine && log.data > farmaco.data_fine) continue;\n", "")],
         "vitest", [T_PB], ["dopo la data di fine no: chi l ha messa lo ha confermato"]),
    riga("fo-giorni-tenuti", "31/12, decisione 1", "M1",
         [(PB, "const tenuti = giorniTenuti(oreTenute[farmaco.id], programma);", "if (!tenuti[giorno]) aggiungi(", "if (true) aggiungi(")],
         "vitest", [T_PB], ["nei giorni che tiene valgono quelle, negli altri gli orari"]),
    riga("fo-tenute-firma", "31/12, decisione 2", "M1",
         [(PB, "SENTINEL_FO_GIORNI_TENUTI", "voci.find((v) => v.firma === firma)?.giorni", "voci[0]?.giorni")],
         "vitest", [T_PB], ["con la firma di altri orari non valgono"]),
    riga("fo-dose-dopo-per-ora", "31/12, F1 4.3", "M2",
         [(RC, "function findNextDose(", "  if (target && target.farmaco.tipo_frequenza !== 'intervallo') return dopoPerOra(sue, target);\n", "")],
         "vitest", [T_RC], ["una presa si annulla anche se la dose col numero dopo, che viene prima, e gia presa"]),
    # Una dose tolta: da registrare subito, e nessuno la ricorda.
    riga("fo-tolta-da-registrare", "31/12, decisione 1f", "M1",
         [(DR, "SENTINEL_FO_TOLTA", "entry.tolta === true || ", "")],
         "vitest", [T_DR], ["una dose tolta dagli orari dopo la sua ora si puo solo registrare, subito; registrata no"]),
    riga("fo-tolta-promemoria", "31/12, decisione 1f", "M1",
         [(PUB, "SENTINEL_FO_TOLTA_SENZA_PROMEMORIA", "  if (entry.tolta === true) return false;\n", "")],
         "vitest", [T_ACM], ["i promemoria seguono il piano: la dose tenuta alla vecchia ora si, quella tolta no"]),
    riga("fo-tolta-timer", "31/12, decisione 1f", "M1",
         [(NOTI, "SENTINEL_FO_TOLTA_SENZA_TIMER", "    if (entry.tolta === true) continue;\n", "")],
         "vitest", [T_NOTI], ["una dose tolta dagli orari non arma il timer; le altre si"]),
    # La memoria: prima dell'invio, riletta, una voce per firma.
    riga("fo-memoria-non-scritta", "31/12, decisione 2", "M1",
         [(ACT, "SENTINEL_FO_CALCOLO_CADUTO", "cambiata && !scriviOreTenute(nuova) ?", "false ?")],
         "vitest", [T_ACM], ["si scrive prima dell invio"]),
    riga("fo-memoria-piena", "31/12, decisione 2", "M1",
         [(ACT, "SENTINEL_FO_CALCOLO_CADUTO", "cambiata && !scriviOreTenute(nuova) ?",
           "cambiata && scriviOreTenute(nuova) === null ?")],
         "vitest", [T_ACM], ["se non si riesce a scriverla il cambio non parte, e lo dice: un farmaco",
                             "se non si riesce a scriverla il cambio non parte, e lo dice: un altro profilo"]),
    riga("fo-memoria-riletta", "31/12, decisione 2", "M1",
         [(OTS, "SENTINEL_FO_SCRITTA_E_RILETTA", "return localStorage.getItem(ORE_TENUTE_LS_KEY) === testo;", "return true;")],
         "vitest", [T_OTS], ["se la scrittura tace, e non scrive lo dice: conta solo quello che si rilegge"]),
    riga("fo-memoria-due-firme", "31/12, correzione g", "M1",
         [(ACT, "SENTINEL_FO_ORE_PRIMA_DELL_INVIO", "const voci = sue.filter((v) => v.firma !== c.firma);", "const voci = [];")],
         "vitest", [T_ACM], ["il secondo cambio senza risposta: restano le ore del primo, anche riaprendo"]),
    riga("fo-memoria-confermata", "31/12, correzione g", "--",
         [(ACT, "SENTINEL_FO_ORE_CONFERMATE", "if (scritto.copia !== false) ", "if (false) ")],
         "vitest", [T_ACM], ["le ore del cambio prima si tolgono solo quando il Mini ha confermato quello nuovo"]),
    riga("fo-memoria-copia", "31/12, correzione g", "M1",
         [(ACT, "SENTINEL_FO_ORE_CONFERMATE", "if (scritto.copia !== false) ", "")],
         "vitest", [T_ACM],
         ["scritto sul Mini ma non nella copia del telefono: le ore di prima restano, perche la copia le vuole"]),
    riga("fo-calcolo-caduto", "31/12, correzione m", "M3",
         [(ACT, "SENTINEL_FO_CALCOLO_CADUTO", "return { causa: 'calcolo' };", "return { causa: null, cambi };")],
         "vitest", [T_ACM], ["se il calcolo cade il cambio non parte, e lo dice"]),
    # Il profilo: dice il vero, non tocca le ricalcolate, un tocco alla volta.
    riga("fo-attiva-dice-il-vero", "31/12, F1 4.3", "M3",
         [(ACT, "SENTINEL_FO_ATTIVA_DICE_IL_VERO", "return cambiaProfilo(profilo);",
           "await cambiaProfilo(profilo);\n    return { ok: true };")],
         "vitest", [T_ACM], ["«Attiva» dice se non e riuscito, e il piano resta quello di prima"]),
    riga("fo-profilo-ricalcolate", "31/12, decisione 1g", "M3",
         [(ACT, "async function cambiaProfilo(profilo) {", "repo.setProfiloAttivoConCleanup(profilo.id, [])",
           "repo.setProfiloAttivoConCleanup(profilo.id, getState().plan.filter((e) => e.stato === 'ricalcolata')"
           ".map((e) => ({ farmaco_id: e.farmaco.id, data: e.dateStr, dose_numero: e.orario.dose_numero })))")],
         "vitest", [T_ACM],
         ["una dose spostata da una presa in ritardo resta all ora spostata, col cambio di profilo, e il Mini lo sa"]),
    riga("fo-attiva-prima-salva", "31/12, decisione 2 della sera", "M3",
         [(PRT, "SENTINEL_FO_ATTIVA_PRIMA_SALVA", "mode === 'edit' && !isProfiloAttivo && isDirty;", "false;")],
         "vitest", [T_PRT],
         ["con modifiche non salvate «Attiva» e spento, e si legge perche; rimessa l ora di prima si riaccende"]),
    riga("fo-profilo-doppio", "31/12, F1 misura a", "--",
         [(PRT, "onClick={handleSalva}", "disabled={!canSave || lavora}", "disabled={!canSave}")],
         "vitest", [T_PRT], ["due tocchi su «Salva» di un profilo nuovo fanno un profilo solo"]),
    riga("fo-profilo-non-riuscito", "31/12, F1 sezione 5", "M3",
         [(PRT, "async function esegui(azione, thunk) {",
           "else setNonRiuscito(result?.testo ?? testoProfiloNonRiuscito({ azione }));", "else onClose();")],
         "vitest", [T_PRT], ["se «Salva» non riesce la scheda resta aperta, e lo dice finche non si cambia qualcosa"]),
    # Quello che si vede dopo: il foglio, il posto nel giorno, le card di ieri.
    riga("fo-foglio-dopo-il-salva", "31/12, decisione 7", "M2",
         [(ACT, "SENTINEL_FO_CAMBIO_DEL_FARMACO", "    if (cambio) mostraAvvisoOrari([cambio]);\n", "")],
         "vitest", [T_ACM], ["salvato, dice che cosa oggi non segue gli orari nuovi, finche non si tocca «Ho capito»"]),
    riga("fo-foglio-sciolto", "31/12, decisione 7", "M2",
         [(ACT, "function cambioScritto(codice) {", "    mostraAvvisoOrari([cambio]);\n", "")],
         "vitest", [T_ACM], ["non salvato non c e; se non si sa, arriva quando l elenco dice che e stato scritto"]),
    riga("fo-foglio-montato", "31/12, decisione 7", "M2",
         [(APP, "<AvvisoConflittoGate />", "      <FoglioOrariDiOggi />\n", "")],
         "vitest", [T_APP], ["dopo un cambio si vede da qualunque schermata"]),
    riga("fo-foglio-scorre", "31/12, regola della consulenza", "--",
         [(FOG, "data-testid=\"foglio-orari-elenco\"", "overflowY: 'auto', ", "")],
         "vitest", [T_FOG], ["con molti farmaci scorre l elenco, e «Ho capito» resta sempre in vista"]),
    riga("fo-posto-nel-giorno", "31/12, scelta 5 A", "--",
         [(DC, "SENTINEL_FO_POSTO_NEL_GIORNO", "posto?.numero ?? entry.orario.dose_numero", "entry.orario.dose_numero")],
         "vitest", [T_DC, T_OGP],
         ["dice il posto per ora, e non il numero della riga; senza posto il numero",
          "la scritta «Nª dose» segue l ora, e non il numero della riga"]),
    riga("fo-card-di-ieri", "31/12, scelta 3 A; causa 10", "M2",
         [(OGGI, "SENTINEL_FO_CARD_DI_IERI", "groupedDays.filter((day) => day.dateStr <= today)", "[]")],
         "vitest", [T_OGV, T_OGZ],
         ["alle 00:10 la 23:30 di ieri si vede, con PRESA, sopra «Prossima terapia»",
          "la 23:30 di ieri spostata all 01:00 sta sotto Oggi, una volta sola, e si registra con PRESA",
          "la 23:30 di ieri ancora da prendere ha PRESA e Altro entro i 60 minuti, poi sta solo in «Da registrare»",
          "di ieri si vede anche una dose gia presa", "di ieri si vede anche una dose gia saltata",
          "di ieri si vede anche una dose gia sospesa", "una saltata di ieri si puo ancora correggere a presa",
          "una presa di ieri si apre dalla sua card, e si annulla",
          "una presa di ieri da_verificare resta alla sua ora, senza tasti, anche oltre i 60 minuti",
          "una presa di ieri in_corso resta alla sua ora, senza tasti, anche oltre i 60 minuti"]),
    riga("fo-foglio-mai-in-silenzio", "31/12, decisione 7", "M2",
         [(CAM, "SENTINEL_FO_MAI_IN_SILENZIO", "if (!manca && !fuori) continue;", "if (registrata ? !manca : !fuori) continue;")],
         "vitest", [T_CAM],
         ["una dose scritta per oggi che non c e ha la sua riga: la 23:00, al posto della 19:30 non registrata",
          "una dose scritta per oggi che non c e ha la sua riga: la 05:00, al posto della 23:00 di ieri non registrata",
          "una dose scritta per oggi che non c e ha la sua riga: la 17:00, troppo vicina alla 11:00 presa tardi"]),
    riga("fo-foglio-uscita-registrata", "31/12, consulenza delle 23:29", "M2",
         [(CAM, "SENTINEL_FO_FERME", "if (n?.vera && (v.chiusa || v.dichiarata)) uscite.push(s);", "if (n?.vera && (v.chiusa || v.dichiarata)) continue;")],
         "vitest", [T_CAM], ["anche se con lo stesso cambio la terapia finisce oggi, la dose che manca ha la sua riga"]),
    riga("fo-foglio-uscita-vicina", "31/12, consulenza delle 23:29", "M2",
         [(CAM, "SENTINEL_FO_USCITA_CON_LA_FINE",
           "      if (n.vera) assenti.push({ n, perche: s.vicina ? 'vicina' : 'passata', vicina: s.vicina ?? null });\n", "")],
         "vitest", [T_CAM], ["anche se con lo stesso cambio la terapia finisce oggi, la dose che manca ha la sua riga"]),
    riga("fo-foglio-non-manca", "31/12, regole di quello che si vede", "M3",
         [(CAM, "// Nor when a dose is there at that very hour", "n.giorno < oggi || ce(n)", "n.giorno < oggi")],
         "vitest", [T_CAM], ["di un ora dove una dose c e, tenuta da un cambio prima, il foglio non dice che manca"]),
    # Le date specifiche: una dose la cui data e nell'elenco e quella (1/1/2027), e poi una
    # data che non cambia e sempre lei (decisione A delle 23:29).
    riga("fo-data-sua", "01/01, correzione 1", "M1",
         [(CAM, "SENTINEL_FO_DATA_SUA", "[sua, alSuoPosto]", "[alSuoPosto]")],
         "vitest", [T_CAM, T_CAD],
         ["regola: data rimessa, esempio A: la 08:00 di domani era rimasta, perche le 01:00 sono troppo vicine",
          "regola: data rimessa, esempio B: la 14:00 di oggi, presa alle 11:00, era diventata 18:00",
          "regola: data rimessa, di ieri: la 23:00 di ieri, presa, era diventata la 10:30 di oggi",
          "con le date nessuna dose sotto la meta oggi, spostata se registrata, o con l ora o il numero di un altra"]),
    riga("fo-data-al-suo-posto", "31/12, decisione A delle 23:29", "M3",
         [(CAM, "SENTINEL_FO_DATA_SUA", "[sua, alSuoPosto]", "[sua]")],
         "vitest", [T_CAM], ["una dose rimasta alla vecchia ora, se la sua data non cambia, non si muove al cambio dopo"]),
    riga("fo-date-intatte", "31/12, decisione A delle 23:29", "M1+M2",
         [(CAM, "SENTINEL_FO_DATE_INTATTE", "date ? [sua, alSuoPosto] : []", "[]")],
         "vitest", [T_CAM],
         ["una data che non cambia e sempre lei: tolte quelle di oggi e aggiunto un giorno in fondo, domani resta com era",
          "le altre si abbinano fra loro anche con una data uguale in mezzo: la dose gia presa non torna da prendere"]),
    riga("fo-date-passa-oltre", "31/12, decisione A delle 23:29", "M2",
         [(CAM, "SENTINEL_FO_PASSA_OLTRE", "!(p.intatta && p.t > t)", "true")],
         "vitest", [T_CAM], ["una dose passa oltre una data che non cambia, prima o dopo, e quella non si muove"]),
    riga("fo-date-accanto", "31/12, decisione 1d", "M1",
         [(CAM, "const troppoVicina = (n, seguono) => {",
           "      if (x.resta && 2 * Math.abs(distanza) < n.sopra) return x.posto;\n", "")],
         "vitest", [T_CAM],
         ["una dose non passa oltre se finirebbe accanto a una che un cambio prima ha lasciato alla vecchia ora"]),
    riga("fo-date-tenuta-ferma", "31/12, decisione A delle 23:29", "M3",
         [(CAM, "// SENTINEL_FO_SPARISCE", "} else if (v.intatta) {", "} else if (false) {")],
         "vitest", [T_CAM], ["una dose rimasta alla vecchia ora, se la sua data non cambia, non si muove al cambio dopo"]),
    riga("fo-date-inizio", "31/12, decisione 1b", "M2",
         [(CAM, "SENTINEL_FO_CONFINI_DELLE_DATE", "const inizio = date ? '' : ", "const inizio = ")],
         "vitest", [T_CAM],
         ["una dose passata da poco e spostata a domani ha ancora PRESA: l inizio delle date viene dall elenco"]),
    riga("fo-date-fine", "31/12, decisione 1d", "M2",
         [(CAM, "SENTINEL_FO_CONFINI_DELLE_DATE", "date && farmaco.data_fine >= oggi ? null : ", "")],
         "vitest", [T_CAM], ["una dose tenuta non si perde perche era l ultima data dell elenco"]),
    riga("fo-data-gia-detta", "31/12, decisione A delle 23:29", "--",
         [(SEL, "SENTINEL_FO_DATE_MANCANTI", " && !cera.has(`${r.nuova.giorno} ${r.nuova.ora}`)", "")],
         "vitest", [T_FTC],
         ["una data che c era gia non ha niente da dire, nemmeno se un cambio prima la tiene a un altra ora"]),
    riga("fo-data-lasciata", "31/12, scelta 4 A e correzione f", "M2",
         [(SEL, "SENTINEL_FO_DATE_MANCANTI", ".filter(d => !lasciate.has(d))", "")],
         "vitest", [T_FTC],
         ["rimessa quella di prima, l altra e una dose sua: se non compare lo dice, anche se nell elenco c era gia"]),
    # Una data di ieri si rimette solo se e proprio quella di una dose ancora in Oggi.
    riga("fo-data-di-ieri", "01/01, risposta 2 alla fermata", "M2",
         [(SEL, "SENTINEL_FO_DATE_DI_IERI", "e.dateStr === ieri", "false")],
         "vitest", [T_FTC], ["una data di ieri si rimette solo se e proprio quella di una dose che si vede ancora in Oggi"]),
    riga("fo-data-di-ieri-sola", "01/01, risposta 2 alla fermata", "M1",
         [(SCH, "SENTINEL_FO_DATA_PASSATA", "s.data === r.data && (!r.ora || s.ora === r.ora)", "s.data === r.data")],
         "vitest", [T_FTC],
         ["una data di ieri si rimette solo se e proprio quella di una dose che si vede ancora in Oggi",
          "una data nuova gia passata non si salva nemmeno modificando; quelle gia salvate restano"]),
    # La scheda: il numero di dosi e le sue righe, un'ora che manca, due uguali.
    riga("fo-dosi-campo-vuoto", "31/12, decisione 4", "M2",
         [(FT, "SENTINEL_FO_QUANTE_DOSI", "quante === null ? righe : ridimensiona(righe, quante,", "ridimensiona(righe, quante ?? 1,")],
         "vitest", [T_FTC], ["a campo vuoto non cambia niente, e «Salva» si spegne dicendo perche"]),
    riga("fo-dosi-da-parte", "31/12, F1 4.4", "M2",
         [(SCH, "SENTINEL_FO_RIGHE_DA_PARTE", "[...orari.slice(quante).filter(scritta), ...daParte]", "orari.slice(quante).filter(scritta)")],
         "vitest", [T_SCH], ["quelle tolte restano da parte tutte, anche in due volte, e tornano prima di quelle nuove"]),
    riga("fo-dose-senza-ora", "31/12, decisione 4", "M1",
         [(FT, "SENTINEL_FO_QUANTE_DOSI", ": rigaDaScegliere(sue.length + 1)", ": makeDefaultOrario(sue.length + 1)")],
         "vitest", [T_FTC], ["l ora di una dose aggiunta la sceglie la persona, e finche manca non si salva"]),
    riga("fo-ora-che-manca", "31/12, decisione 4", "M3",
         [(SCH, "function motivoOrari(", "  if (daScegliere.length > 0) return { tipo: 'ora_manca', dosi: daScegliere };\n", ""),
          (SCH, "function motivoOrari(", "  if (daScrivere.length > 0) return { tipo: 'scarto_manca', dosi: daScrivere };\n", "")],
         "vitest", [T_SCH], ["una dose senza ora", "lo scarto cancellato"]),
    riga("fo-ora-cancellata", "31/12, F1 misura f", "M3",
         [(ORW, "function hhmmToMinutes(", "return '';", "return 0;")],
         "vitest", [T_FTC], ["un ora cancellata manca: non diventa mezzanotte, ne lo scarto zero"]),
    riga("fo-minuti-e-riferimento", "31/12, F1 4.4", "M3",
         [(SCH, "SENTINEL_FO_CAMBIA_RIFERIMENTO", "  if (valore === 'assoluto') return { ...nuova, offset_minuti: '' };\n", "")],
         "vitest", [T_SCH], ["i minuti valgono solo col loro riferimento: un ora si sceglie, a un pasto si parte da 0"]),
    riga("fo-stessa-ora", "31/12, decisione 4", "M1",
         [(SCH, "function motivoOrari(", "return doppia === undefined ? null", "return true ? null")],
         "vitest", [T_FTC], ["due dosi alla stessa ora non si salvano, anche se una e scritta col pasto"]),
    riga("fo-orari-della-scheda", "31/12, F1 misura f", "M1",
         [(FT, "SENTINEL_FO_ORARI_DELLA_SCHEDA", " && o.data_specifica == null)", ")")],
         "vitest", [T_FTC], ["da date specifiche a orari fissi le date non diventano orari di ogni giorno"]),
    # La guida e le date.
    riga("fo-guida-va-bene", "31/12, decisione 5", "M2",
         [(FT, "SENTINEL_FO_VA_BENE",
           "    mergeOccorrenzeFromWizard(wizard.orari.filter(Boolean).map((ora) => ({ data: wizard.data, ora })));\n", "")],
         "vitest", [T_FTC], ["«Va bene» mette il giorno nell elenco subito, e «Annulla» toglie solo quello non finito"]),
    riga("fo-guida-a-meta", "31/12, decisione 5", "M2",
         [(SCH, "function motivoDate(", "  if (guidaAMeta) return { tipo: 'guida' };\n", "")],
         "vitest", [T_SCH], ["la guida a meta"]),
    riga("fo-guida-modifica", "31/12, decisione 5", "M2",
         [(FT, "const isDirty = useMemo(", "    if (guidaAMeta) return true;\n", "")],
         "vitest", [T_FTC], ["un giorno a meta conta come una modifica: chiudendo la scheda lo chiede"]),
    riga("fo-data-passata", "31/12, decisione 6", "M1",
         [(SCH, "SENTINEL_FO_DATA_PASSATA", "  if (passata) return { tipo: 'data_passata', giorno: passata.data };\n", "")],
         "vitest", [T_FTC], ["una data nuova gia passata non si salva nemmeno modificando; quelle gia salvate restano"]),
    riga("fo-data-passata-salvata", "31/12, decisione 6", "M2",
         [(SCH, "SENTINEL_FO_DATA_PASSATA", "&& !salvate.some(", "&& ![].some(")],
         "vitest", [T_SCH], ["una data passata e gia salvata resta; cambiata di ora e una data nuova"]),
    riga("fo-date-mancanti", "31/12, scelta 4 A e correzione f", "M2",
         [(FT, "function guardaScheda(", "mancanti: selectDateMancanti(state, scheda, date)", "mancanti: []")],
         "vitest", [T_FTC],
         ["in un farmaco nuovo: quella di oggi con l ora gia passata, e solo quella",
          "la stessa dose di una gia registrata: dice anche che cosa fare se e un altra"]),
    riga("fo-inizio-indietro", "31/12, decisione 1c", "M3",
         [(FT, "SENTINEL_PAR_22_198_TER_P14_UI", "{inizioIndietro && (", "{false && (")],
         "vitest", [T_FTC], ["le dosi gia passate non compaiono, e lo dice"]),
    # L'orologio: a scheda aperta passa la mezzanotte, o l'ora di una dose.
    riga("fo-ricontrolla", "31/12, F1 4.4", "M1",
         [(FT, "SENTINEL_FO_RICONTROLLA", "guardaScheda(resolveNow(state))", "{ motivo, mancanti }")],
         "vitest", [T_FTC],
         ["una data d inizio passata a mezzanotte non parte, e lo dice",
          "una data la cui ora passa intanto si dice, e parte al tocco dopo"]),
    riga("fo-domani", "31/12, F1 misura f", "M3",
         [(FT, "/** The day after on the calendar", "addDays(todayIso(), 1)", "localDateStr(new Date(Date.now() + 86400000))")],
         "vitest", [T_FTT], ["l inizio proposto e il giorno dopo anche nelle due notti del cambio d ora"]),
    # Il piede: il motivo si vede senza scorrere, e «Salva» riacceso non scappa.
    riga("fo-piede-col-motivo", "31/12, regola della consulenza", "--",
         [(FT, "SENTINEL_FO_RESTA_FERMO", "if (motivo !== null || mancanti.length > 0 || ", "if (")],
         "vitest", [T_FTC], ["dice perche «Salva» e spento, e resta fermo in basso anche quando si riaccende"]),
    riga("fo-piede-resta", "31/12, regola della consulenza", "--",
         [(FT, "SENTINEL_FO_RESTA_FERMO", "const piedeFermo = haDetto.current;", "const piedeFermo = motivo !== null;")],
         "vitest", [T_FTC], ["dice perche «Salva» e spento, e resta fermo in basso anche quando si riaccende"]),
    # Un salvataggio di cui non si sa, detto anche nella scheda.
    riga("fo-incerti-in-cima", "31/12, decisione 1 della sera", "M1",
         [(FT, "SENTINEL_FO_INCERTI_IN_CIMA", "{mode === 'create' && (", "{false && (")],
         "vitest", [T_FTT],
         ["in cima a una scheda nuova lo dice, e si scioglie li: entro 15 secondi da quando il Mini risponde"]),
    riga("fo-suo-esito", "31/12, decisione 1 della sera", "M3",
         [(FT, "SENTINEL_FO_SUO_ESITO", "    setAvvisoSalva(testoSuoEsito(suo));\n", "")],
         "vitest", [T_FTT],
         ["nella scheda che lo ha mandato lo dice una volta sola, accanto ai tasti, e si scioglie li entro 15 secondi",
          "se non e stato salvato lo dice, coi dati ancora li, e chiudendo lo chiede"]),
    # La 4.5: le finestre che fanno sparire delle dosi, e l'icona.
    riga("fo-elimina-dice", "31/12, decisione 8", "M2",
         [(FT, "title=\"Elimina farmaco?\"", "{deleteConfirmOpen && daChiuderePrima()}", "")],
         "vitest", [T_FTC], ["«Elimina» dice quali dosi non sono registrate, di oggi e di ieri"]),
    riga("fo-elimina-prese", "31/12, correzione i", "M2",
         [(SEL, "SENTINEL_FO_DA_CHIUDERE", "bloccaCard(esito) && presaNellEsito(esito) !== null;", "false;")],
         "vitest", [T_FTC],
         ["«Elimina» dice di chiudere prima una presa in_corso", "«Elimina» dice di chiudere prima una presa da_verificare",
          "«Elimina» dice di chiudere prima una presa non_registrata", "«Elimina» dice di chiudere prima una presa rifiutata"]),
    riga("fo-fine-passata", "31/12, F1 4.5", "M3",
         [(SEL, "SENTINEL_FO_DA_CHIUDERE", " && e.dateStr > dopoIl);", ");")],
         "vitest", [T_FTC], ["la data di fine passata dice il giorno per esteso, e solo le dosi che spariscono"]),
    riga("fo-icona-intera", "31/12, decisione 9", "--",
         [(UM, "SENTINEL_FO_ICONA_INTERA", "className=\"flex flex-shrink-0\"", "className=\"flex\"")],
         "vitest", [T_UM], ["l icona di «Togli la registrazione» non si restringe accanto al testo"]),
    # Dalle prove in un browser dell'1/1/2027: la guida resta dov'e, e il tasto che toglie
    # una data si vede. E «Ricomincia da capo», provato dal tasto.
    riga("fo-senza-scorrere", "01/01, correzione 2", "--",
         [(MOD, "SENTINEL_FO_SENZA_SCORRERE", "preventScroll: true,", "preventScroll: false,")],
         "vitest", [T_MOD], ["quando il tasto col fuoco sparisce, la finestra si riprende il fuoco e chiede di non scorrere"]),
    riga("fo-riga-a-capo", "01/01, correzione 3", "--",
         [(OCR, "SENTINEL_FO_RIGA_A_CAPO", "flex flex-wrap items-end", "flex items-end")],
         "vitest", [T_FTC], ["su uno schermo stretto la riga di una data va a capo: il tasto che la toglie non esce"]),
    riga("fo-ricomincia-ore-tenute", "31/12, decisione 2", "M1",
         [(ACT, "async function resetAllData() {", "      svuotaOreTenute();\n", "")],
         "vitest", [T_RIC], ["pulisce anche le ore tenute"]),
    # Quello che si vede e vero, 1/1/2027. Causa 6: una risposta che non si legge non e un
    # elenco vuoto, e un elenco vuoto non e una risposta che non si legge.
    riga("qv-elenco-illeggibile", "01/01/2027, decisione 1", "M1+M2",
         [(ELE, "async function elencoDalMini(", "if (Array.isArray(elenco)) return elenco;",
           "return Array.isArray(elenco) ? elenco : [];")],
         "vitest", [T_ELE, T_ILL, T_OGI],
         ["i farmaci, il contenuto arriva tagliato: vale come il Mini che non risponde",
          "gli orari di un farmaco, il contenuto arriva tagliato: vale come il Mini che non risponde",
          "il registro, e non si legge quello di uno solo, il contenuto arriva tagliato: vale come il Mini che non risponde",
          "il registro di un giorno, il contenuto arriva tagliato: vale come il Mini che non risponde",
          "addOrario: se non legge quello che c e, non scrive niente",
          "i farmaci: l app usa la copia, e non la tocca",
          "dopo un invio incerto la rilettura non dice mai non registrata: il contenuto arriva tagliato",
          "l elenco dei farmaci: Oggi mostra le dosi della copia, e nessun calendario vuoto parte",
          "«Correggi a presa» non prosegue: non parte niente, e la presa e non registrata"]),
    riga("qv-elenco-vuoto", "01/01/2027, decisione 1", "M1",
         [(ELE, "async function elencoDalMini(", "if (Array.isArray(elenco)) return elenco;",
           "if (elenco?.length > 0) return elenco;")],
         "vitest", [T_ELE, T_OGI],
         ["davvero vuoto resta vuoto, in ogni lettura",
          "un elenco davvero vuoto invece toglie le dosi, e il calendario si svuota"]),
    riga("qv-elenchi-collegati", "01/01/2027, decisione 1", "M1+M2",
         [(IDX, "SENTINEL_QV_INDEX_ELENCHI", "new ApiRepositoryElenchi(local)",
           "new (Object.getPrototypeOf(ApiRepositoryElenchi))(local)")],
         "vitest", [T_IDX, T_OGI],
         ["col Mini, acceso con la build del Mini, gli elenchi si leggono con ApiRepositoryElenchi",
          "l elenco dei farmaci: Oggi mostra le dosi della copia, e nessun calendario vuoto parte"]),
    riga("qv-presa-col-suo-2xx", "01/01/2027, decisione 2", "M1+M2",
         [(SR, "const inviataMs = Date.now();", 'if (r.tipo === "ok") {',
           'if (r.tipo === "ok" && r.valore?.id !== undefined) {')],
         "vitest", [T_ILL], ["col suo 2xx la presa e registrata: il contenuto arriva tagliato"]),
    # Causa 10: il riquadro che dice che non c'e nessuna dose, se e solo se nessuna card ha PRESA.
    riga("qv-riquadro-con-presa", "01/01/2027, decisione 3", "M2",
         [(OGGI, "<PreviewBlock proxData={proxData} />", "qualcunaDaPrendere ? null :", "false ? null :")],
         "vitest", [T_OGZ],
         ["la 23:30 di ieri spostata all 01:00 ha PRESA: non si mostra, e registrata la dose torna",
          "la 23:30 di ieri ha PRESA: non si mostra, e registrata la dose torna",
          "un farmaco ogni tre giorni ha PRESA: non si mostra, e registrata la dose torna"]),
    riga("qv-riquadro-resta", "01/01/2027, decisione 3", "--",
         [(OGGI, "<PreviewBlock proxData={proxData} />", "qualcunaDaPrendere ? null :", "giorni.length > 0 ? null :")],
         "vitest", [T_OGZ],
         ["la 23:30 di ieri ha PRESA: non si mostra, e registrata la dose torna",
          "per tutta la notte c e solo quando nessuna card ha PRESA: la 23:30 spostata all 01:00"]),
    riga("qv-riquadro-chi-aspetta", "01/01/2027, decisione 3", "--",
         [(OGGI, "SENTINEL_QV_CON_PRESA", " && !aspettano.has(entry.key)", "")],
         "vitest", [T_OGZ],
         ["per tutta la notte c e solo quando nessuna card ha PRESA: una da verificare, e una che viene dopo"]),
    riga("qv-riquadro-senza-ora", "01/01/2027, decisione 3", "--",
         [(OGGI, "SENTINEL_QV_CON_PRESA", "entry.orario_non_risolvibile !== true && entry.ora_prevista != null", "true")],
         "vitest", [T_OGZ],
         ["per tutta la notte c e solo quando nessuna card ha PRESA: una dose senza un ora che si legga"]),
    # Il foglio degli orari nuovi: ogni dose che da oggi in avanti non li segue, e il vero.
    riga("qv-foglio-solo-oggi", "01/01/2027, condizione b", "M2",
         [(CAM, "SENTINEL_FO_MAI_IN_SILENZIO", "dose.giorno >= oggi && !eScritta(v)", "dose.giorno === oggi && !eScritta(v)")],
         "vitest", [T_CAM, T_CAC],
         ["e di un giorno ancora dopo scrive la data",
          "se la terapia finisce domani: quella che non c e, e quella che c e ancora",
          "a orari fissi nessuna dose sotto la meta, riproposta, persa, o con l ora o il numero di un altra"]),
    riga("qv-foglio-manca-domani", "01/01/2027, condizione a", "M2",
         [(CAM, "SENTINEL_FO_MAI_IN_SILENZIO", "if (!manca && !fuori) continue;",
           "if ((!manca && !fuori) || (dose.giorno !== oggi && n.giorno !== oggi)) continue;")],
         "vitest", [T_CAM, T_ACM, T_CAC],
         ["domani resta alla vecchia ora, e la nuova comincia il giorno dopo",
          "se a restare alla vecchia ora e solo la dose di domani, si apre e lo dice",
          "a orari fissi nessuna dose sotto la meta, riproposta, persa, o con l ora o il numero di un altra"]),
    riga("qv-foglio-nuova-domani", "01/01/2027, condizione a", "M2",
         [(CAM, "// Nor when a dose is there at that very hour", "n.giorno < oggi || ce(n)", "n.giorno !== oggi || ce(n)")],
         "vitest", [T_CAM],
         ["una dose nuova che domani non c e: a quale e troppo vicina, e da quando comincia"]),
    riga("qv-foglio-due-giorni-fa", "01/01/2027, condizione a", "M2",
         [(CAM, "SENTINEL_QV_DA_OGGI_IN_AVANTI", "if (!resta || oltre(v.giorno)) continue;",
           "if (!resta || !risultato.has(v.giorno)) continue;")],
         "vitest", [T_CAM],
         ["una dose registrata due giorni fa, che dopo tre cambi tiene il posto di una di oggi, ha la sua riga"]),
    riga("qv-foglio-da-quando", "01/01/2027, condizione c", "M3",
         [(CAM, "SENTINEL_FO_MAI_IN_SILENZIO", "(manca ? n : dose).giorno", "oggi")],
         "vitest", [T_CAM, T_CAC],
         ["«Da ...» e dopo il giorno della riga: domani la 22:30 c e, e del 15 non lo dice",
          "a orari fissi nessuna dose sotto la meta, riproposta, persa, o con l ora o il numero di un altra"]),
    riga("qv-foglio-registrata", "01/01/2027, condizione c", "M3",
         [(CAM, "SENTINEL_FO_MAI_IN_SILENZIO", "stato: v.chiusa ? v.stato : 'da_chiarire',", "stato: 'presa',")],
         "vitest", [T_CAM, T_CAC],
         ["una dose saltata, o sospesa, lo dice con la sua parola",
          "a orari fissi nessuna dose sotto la meta, riproposta, persa, o con l ora o il numero di un altra"]),
    riga("qv-foglio-dove-cade", "01/01/2027, condizione c", "M3",
         [(CAM, "SENTINEL_QV_DOVE_CADE", "localDateStr(new Date(v.t))", "v.giorno")],
         "vitest", [T_CAM], ["una dose di oggi portata dopo mezzanotte da una presa in ritardo e di domani, come la sua card"]),
    riga("qv-foglio-testi-domani", "01/01/2027, i testi nuovi", "M3",
         [(TES, "SENTINEL_QV_TESTI_DOMANI", "if (!f.oggi && !f.manca) return", "if (false) return")],
         "vitest", [T_FOG], ["di una dose dei giorni dopo dice il giorno, e da quando vale l ora nuova"]),
    riga("qv-foglio-testi-resta", "01/01/2027, i testi nuovi", "--",
         [(TES, "SENTINEL_QV_TESTI_DOMANI", "if (!f.oggi && !(f.davanti && f.dal)) return", "if (!f.oggi) return")],
         "vitest", [T_FOG], ["di una dose dei giorni dopo dice il giorno, e da quando vale l ora nuova"]),
    riga("qv-foglio-testi-nuova", "01/01/2027, i testi nuovi", "M3",
         [(TES, "SENTINEL_QV_TESTI_DOMANI", "${f.dal.slice(3)}: ${f.giorno} ${perche}", "${f.dal.slice(3)}: oggi ${perche}")],
         "vitest", [T_FOG], ["di una dose dei giorni dopo dice il giorno, e da quando vale l ora nuova"]),
    riga("qv-foglio-manca-prima", "01/01/2027, i testi nuovi", "M3",
         [(UI, "export function fattiRigaCambio(", " && nuova.giorno >= dose.giorno", "")],
         "vitest", [T_CAM], ["foglio: correzione c: anche domani un numero e di una dose sola"]),
    riga("qv-scheda-com-era", "01/01/2027, decisione 6", "--",
         [(SEL, "SENTINEL_QV_SCHEDA_COM_ERA", " && (r.manca || r.dose.giorno === oggi)", "")],
         "vitest", [T_FTC],
         ["di una dose di domani che resta alla vecchia ora parla il foglio, dopo: la scheda e quella di prima"]),
    # Causa 5, avviso 15: un gesto non si perde. Una lettura non copre ne un gesto piu nuovo
    # di lei ne una lettura chiesta dopo, a schermo e nella copia; una chiesta dopo la
    # conferma si, e sono i due versi. Le prime due rimettono il codice com'era.
    riga("qv-lettura-vince-sempre", "01/01/2027, avviso 15", "M1",
         [(REG, "SENTINEL_QV_ACCOGLI", "nota.copia || (!copia && nota.numero < chiesta);", "true;")],
         "vitest", [T_REG, T_COP, T_OGC],
         ["ne uno in viaggio, ne uno confermato dopo che era stata chiesta",
          "ne copre una lettura chiesta dopo di lei",
          "chiesta prima di una presa e arrivata dopo la conferma: la presa resta nella copia",
          "due letture, e la piu vecchia per ultima: di ogni giorno resta la piu nuova che lo ha letto",
          "il registro chiesto prima del tocco arriva dopo la conferma: la dose resta Presa",
          "due riletture, e la piu vecchia arriva per ultima: non vince, ne a schermo ne nella copia",
          "PRESA alle 23:59:50, confermata alle 00:00:05 mentre si rilegge il giorno nuovo: Presa, una volta sola, sotto ieri"]),
    riga("qv-foto-di-prima", "01/01/2027, avviso 15", "M1",
         [(AH, "SENTINEL_QV_SOLO_LE_SUE", "    if (!fuoriPiano || rilette.length > 0) schermo.ridisegna();\n",
           "    if (!fuoriPiano) dispatch({ type: 'SET_PLAN', payload: pianoDiAdesso });\n")],
         "vitest", [T_OGC],
         ["non riesce la prima: la seconda resta Presa",
          "non riesce nessuna delle due: nemmeno la prima torna Presa",
          "PRESA alle 23:59, il piano nuovo alle 00:00, e alle 00:00:09 il gesto non riesce: domani c e ancora"]),
    riga("qv-conferma-vince-sempre", "01/01/2027, avviso 15", "M2",
         [(REG, "SENTINEL_QV_ACCOGLI", "nota.copia || (!copia && nota.numero < chiesta);", "nota.copia;")],
         "vitest", [T_REG, T_COP, T_OGC],
         ["il verso opposto: una chiesta dopo la conferma vince, e toglie anche cio che il Mini non ha piu",
          "il verso opposto: chiesta dopo la conferma vince, e l annullo di un altro telefono arriva nella copia",
          "il verso opposto: una rilettura chiesta dopo la conferma vince, e la presa annullata da un altro telefono torna aperta",
          "presa la sera e annullata nella notte da un altro telefono: al mattino vince la rilettura"]),
    riga("qv-gesto-in-viaggio", "01/01/2027, avviso 15", "M1",
         [(AH, "SENTINEL_QV_GESTO_IN_VIAGGIO", "registro.parte(result.logWrites);", "registro.parte([]);")],
         "vitest", [T_AHE], ["in corso PRIMA dello invio, con la ora del tocco, e via alla riuscita"]),
    riga("qv-un-disegno-dopo", "01/01/2027, avviso 15", "M1",
         [(ACT, "SENTINEL_QV_UN_DISEGNO_DOPO",
           "return mandato !== null && mandato.sopra === plan ? mandato : { plan, giorno };", "return { plan, giorno };")],
         "vitest", [T_GES], ["non riporta aperta la dose che la rilettura aveva trovato presa"]),
    riga("qv-giorno-del-piano", "01/01/2027, avviso 15", "--",
         [(ACT, "SENTINEL_QV_IL_NUMERO_PRIMA",
           "return selectToday(getState()) === giorno ? giorno : schermo.adesso().giorno ?? giorno;", "return giorno;")],
         "vitest", [T_GES], ["una lettura chiesta prima di mezzanotte e arrivata dopo non riporta il piano a ieri"]),
    # Solo le righe che il Mini ha accettato, e la seconda non riapre una dose chiusa.
    riga("qv-righe-tutte", "01/01/2027, avviso 15", "M3",
         [(SR, "SENTINEL_QV_RIGHE_ACCETTATE", "i === 0 || ricalcoloApplicato", "true")],
         "vitest", [T_COP],
         ["sono quelle che rende, e quelle che scrive nella copia: la dose dopo troppo vicina",
          "sono quelle che rende, e quelle che scrive nella copia: la dose dopo gia chiusa"]),
    riga("qv-accettate-ignorate", "01/01/2027, avviso 15", "M3",
         [(AH, "SENTINEL_QV_SOLO_ACCETTATE", "registro.conferma(gesto, accettate, ", "registro.conferma(gesto, result.logWrites, ")],
         "vitest", [T_GES],
         ["registra la presa e non sposta la dose dopo: a schermo c e l ora che ha il Mini, da subito"]),
    riga("qv-accettate-non-disegnate", "01/01/2027, avviso 15", "M3",
         [(AH, "SENTINEL_QV_SOLO_ACCETTATE", "  if (!fuoriPiano && entrate.length < mandate) schermo.ridisegna();\n", "")],
         "vitest", [T_GES],
         ["registra la presa e non sposta la dose dopo: a schermo c e l ora che ha il Mini, da subito"]),
    # Vale dal si del Mini, e non da quando lo si sa qui: in mezzo il guardiano ha riletto.
    riga("qv-conferma-da-qui", "01/01/2027, avviso 15", "M1",
         [(AH, "SENTINEL_QV_CONFERMATE_AL", "return Math.max(0, ...momenti) || undefined;", "return void momenti;")],
         "vitest", [T_GES],
         ["anche se un gesto di qui l aveva appena rimessa a posto: lui vale dal si del Mini, e la rilettura e venuta dopo"]),
    riga("qv-conferma-copre-dopo", "01/01/2027, avviso 15", "M2",
         [(REG, "function impara(", "nota === undefined || nota.copia || nota.numero <= quando", "true")],
         "vitest", [T_REG],
         ["vale da quando il Mini ha detto si, e non da quando lo si sa qui: una lettura chiesta in mezzo resta"]),
    riga("qv-dose-dopo-riaperta", "01/01/2027, avviso 15", "M1",
         [(REG, "SENTINEL_QV_NON_RIAPRE", "i === 0 || !STATI_CHIUSI.includes(statoDi(chiaveEsito(l)))", "true")],
         "vitest", [T_REG, T_COP],
         ["non ne riapre una presa: ne in viaggio, ne confermata in ritardo", "non riapre la dose dopo, presa intanto"]),
    # La copia, e una lettura che cade su di lei o che non si legge.
    riga("qv-copia-senza-conferma", "01/01/2027, avviso 15", "M1",
         [(SR, "async _dopoLaConsegna(", "this._noti.impara(righe)", "righe")],
         "vitest", [T_COP],
         ["chiesta prima di una presa e arrivata dopo la conferma: la presa resta nella copia",
          "non riapre la dose dopo, presa intanto"]),
    riga("qv-copia-rimasta", "01/01/2027, avviso 15", "M1",
         [(SR, "SENTINEL_QV_RIMASTA_CONSEGNATA", "    this._noti.impara(righeAccettate(element, risposta));\n", "")],
         "vitest", [T_COP], ["una rimasta consegnata mentre una lettura viaggia resta nella copia"]),
    riga("qv-copia-fine-superata", "01/01/2027, avviso 15", "M2",
         [(SR, "SENTINEL_QV_FINE_SUPERATA", "const superata = this._aperte.get(chiave) !== mia;", "const superata = false;")],
         "vitest", [T_COP], ["non rimette la presa che intanto la persona ha annullato"]),
    riga("qv-copia-per-vera", "01/01/2027, avviso 15", "M1",
         [(ACT, "SENTINEL_QV_IL_NUMERO_PRIMA", "registro.accogli(chiesta, righe, { copia });",
           "registro.accogli(chiesta, righe);")],
         "vitest", [T_GES], ["se la copia non ha la presa che il Mini ha confermato, la presa resta"]),
    # Il guardiano sa dal Mini piu di quanto dice: cio che ha saputo per ultimo vale, quando
    # il piano cade sulla copia e dopo «Invia adesso» su una rimasta.
    riga("qv-guardiano-ignorato", "01/01/2027, avviso 15", "M1",
         [(ACT, "SENTINEL_QV_IL_NUMERO_PRIMA", "    if (copia) ascoltaIlGuardiano(giorno);\n", "")],
         "vitest", [T_GES],
         ["ma cio che il guardiano ha saputo dal Mini per conto suo lo porta: la dose presa altrove e presa"]),
    riga("qv-guardiano-muto", "01/01/2027, avviso 15", "M1",
         [(SR, "SENTINEL_QV_NOTO", "return this._noti.note((l) => l.data >= dataDa && l.data <= dataA);", "return [];")],
         "vitest", [T_COP],
         ["cio che sa dal Mini lo dice, per le card: i giorni chiesti, e per ultima la cosa piu nuova"]),
    riga("qv-guardiano-vince-sempre", "01/01/2027, avviso 15", "M1",
         [(REG, "SENTINEL_QV_UNISCI", "mia === undefined || mia.copia || mia.numero < nota.numero", "true")],
         "vitest", [T_REG], ["di ogni dose vale cio che si e saputo per ultimo, da qualunque dei due"]),
    riga("qv-rimasta-a-schermo", "01/01/2027, avviso 6", "M1",
         [(ACT, "SENTINEL_QV_RIMASTA_A_SCHERMO",
           "    ascoltaIlGuardiano(schermo.adesso().giorno ?? selectToday(getState()));\n    schermo.ridisegna();\n", "")],
         "vitest", [T_GES],
         ["il Mini la registra: la dose e presa a schermo, anche se il piano non si rilegge mai",
          "il Mini la ha gia: la dose e presa a schermo, anche se il piano non si rilegge mai"]),
    riga("qv-copia-non-detta", "01/01/2027, avviso 15", "M1",
         [(SR, "SENTINEL_QZANCA_LATCH_READ_LOG", "        if (righe) this._dallaCopia.add(righe);\n", "")],
         "vitest", [T_COP], ["cade sulla copia, e lo dice: lei, e non la risposta del Mini"]),
    riga("qv-registro-vuoto", "01/01/2027, avviso 15", "M1",
         [(REG, "SENTINEL_QV_ACCOGLI", "    if (!Array.isArray(righe)) return;\n", "")],
         "vitest", [T_REG],
         ["cio che non e un elenco non e un registro vuoto: non porta niente, e non toglie niente"]),
    riga("qv-registro-illeggibile", "01/01/2027, avviso 15", "M3",
         [(ACT, "SENTINEL_QV_IL_NUMERO_PRIMA", "if (!Array.isArray(righe)) throw new Error('Errore nel ricalcolo del piano');", "")],
         "vitest", [T_GES], ["non e un giorno senza prese: lo dice, e il piano resta"]),
    # Causa 5, avviso 6: un esito se ne va col suo piano. Nei sei posti le righe rilette
    # vanno nel registro, il piano si disegna, e solo allora l'esito cambia. Si nominano le
    # prove in cui il piano non si rilegge mai: sulla copia la presa c'e gia, e sotto la
    # mutazione resterebbe solo un disegno in mezzo.
    riga("qv-esito-senza-disegno", "01/01/2027, avviso 6", "M1",
         [(ACT, "SENTINEL_QV_ESITO_COL_SUO_PIANO", "      schermo.ridisegna();\n", "")],
         "vitest", [T_OGC],
         ["posto 1, la risposta si era persa, e la rilettura del minuto trova la presa: la lettura del piano non finisce mai",
          "posto 3, la risposta arriva dopo i 10 secondi: la lettura del piano non finisce mai",
          "posto 4, «Elimina» su una rimasta che era gia arrivata, la riga della copia e aperta: "
          "la lettura del piano non finisce mai"]),
    riga("qv-esito-prima-del-piano", "01/01/2027, avviso 6", "M1",
         [(ACT, "SENTINEL_QV_ESITO_COL_SUO_PIANO",
           "    if (Array.isArray(righe) && righe.length > 0) {\n      impara(righe);\n      schermo.ridisegna();\n    }\n"
           "    esiti.rimuovi(registrate);\n",
           "    esiti.rimuovi(registrate);\n"
           "    if (Array.isArray(righe) && righe.length > 0) {\n      impara(righe);\n      schermo.ridisegna();\n    }\n")],
         "vitest", [T_GES],
         ["il verso che lascia fare: trovata, l esito se ne va e la dose e presa, in ogni disegno"]),
    riga("qv-esito-senza-righe", "01/01/2027, avviso 6", "M1",
         [(AH, "SENTINEL_QV_RILETTA_DOPO_IL_FALLIMENTO", "const rilette = Array.isArray(err?.righe) ? err.righe : [];",
           "const rilette = [];")],
         "vitest", [T_OGC],
         ["posto 2, la risposta si perde, e la rilettura subito dopo trova la presa: la lettura del piano non finisce mai",
          "posto 5, gia presa da un altro telefono e rifiutata qui, e Presa con la scritta del rifiuto: "
          "la lettura del piano non finisce mai"]),
    riga("qv-esito-dose-letta", "01/01/2027, avviso 6", "M1",
         [(ACT, "SENTINEL_QV_DOSE_LETTA", "        registro.impara([{ ...riga, ...dose }]);\n", "")],
         "vitest", [T_ACP],
         ["saltata dall altro telefono, e qui ancora aperta: /undo e /presa partono, senza aspettare il piano"]),
    # Anche la risposta di una rilettura viaggia: non riporta un esito che se n'e andato, e
    # non copre ne un gesto confermato intanto ne le altre dosi.
    riga("qv-esito-che-torna", "01/01/2027, avviso 6", "M3",
         [(ACT, "SENTINEL_QV_ESITO_DI_CUI_SI_CHIEDE", " && esiti.tutti()[chiave] === e);", ");")],
         "vitest", [T_GES], ["il Mini risponde alla sua richiesta: la dose e presa, e non torna «Non registrata»"]),
    riga("qv-rilettura-numero-dopo", "01/01/2027, avviso 6", "M1",
         [(ACT, "SENTINEL_QV_ESITO_DI_CUI_SI_CHIEDE", "registro.riletto(chiesta,", "registro.riletto(registro.chiedi(),")],
         "vitest", [T_GES], ["PRESA su un altra dose: quando arriva non la copre"]),
    riga("qv-copia-numero-dopo", "01/01/2027, avviso 6", "M2",
         [(SR, "SENTINEL_QV_RILETTA_NELLA_COPIA", "this._noti.riletto(chiesta,", "this._noti.riletto(this._noti.chiedi(),")],
         "vitest", [T_COP], ["arriva dopo un annullo confermato intanto: nella copia la dose resta aperta"]),
    riga("qv-esito-fine-tardiva", "01/01/2027, avviso 6", "M1",
         [(SR, "// SENTINEL_S2B_FINE_CON_TARGA",
           '        this._notifica({ chiave, tipo: "registrata", client_op_id, righe });',
           '        this._notifica({ chiave, tipo: "registrata", client_op_id });')],
         "vitest", [T_COP], ["il verso che lascia fare: se nessuno ha toccato niente, la scrive"]),
    riga("qv-errore-senza-righe", "01/01/2027, avviso 6", "M1",
         [(SR, "// SENTINEL_S2A_RILETTURA_DOPO_IL_FALLIMENTO",
           "{ righe: [...accettate, ...righeRilette(letture)], chiesta }", "{}")],
         "vitest", [T_COP], ["dopo un fallimento risale con l errore, e col momento in cui e stata chiesta"]),
    riga("qv-chiesta-dal-tocco", "01/01/2027, avviso 6", "M2",
         [(AH, "SENTINEL_QV_RILETTA_DOPO_IL_FALLIMENTO", "err?.chiesta ?? gesto", "gesto")],
         "vitest", [T_GES],
         ["vale da quando e chiesta, e non dal tocco: cio che l altro telefono ha annullato in mezzo si vede"]),
    # Una dose riletta vale da adesso se e chiusa, e se niente l'ha confermata intanto.
    riga("qv-riletta-come-le-altre", "01/01/2027, avviso 6", "M1",
         [(REG, "SENTINEL_QV_RILETTO", "if (trovata && note.get(chiave).confermata < chiesta) impara([riga]);", "void trovata;")],
         "vitest", [T_REG],
         ["trovata presa, vale da adesso: non la riapre un registro chiesto dopo di lei e letto prima che il Mini "
          "la scrivesse"]),
    riga("qv-rilette-tutte-da-adesso", "01/01/2027, avviso 6", "M1",
         [(REG, "SENTINEL_QV_RILETTO", "if (trovata && note.get(chiave).confermata < chiesta) impara([riga]);",
           "void trovata;\n        impara([riga]);")],
         "vitest", [T_REG],
         ["trovata aperta, e una lettura come le altre: un annullo la riapre, ma non se un registro chiesto dopo la da presa",
          "delle altre dosi del giorno dice cio che dice una lettura: non copre un gesto confermato intanto, e non toglie niente"]),
    riga("qv-riletta-sopra-un-gesto", "01/01/2027, avviso 6", "M2",
         [(REG, "SENTINEL_QV_RILETTO", " && note.get(chiave).confermata < chiesta", "")],
         "vitest", [T_REG],
         ["ma non copre cio che e stato confermato dopo che era stata chiesta: la presa annullata intanto resta aperta"]),
    riga("qv-conferma-dimenticata", "01/01/2027, avviso 6", "M2",
         [(REG, "SENTINEL_QV_ACCOGLI", "confermata: nota?.confermata ?? 0", "confermata: 0")],
         "vitest", [T_REG],
         ["ma non copre cio che e stato confermato dopo che era stata chiesta: la presa annullata intanto resta aperta"]),
    riga("qv-riletta-nella-copia", "01/01/2027, avviso 6", "M1",
         [(SR, "SENTINEL_QV_RILETTA_NELLA_COPIA", "        if (righe.length > 0) {\n", "        if (false) {\n")],
         "vitest", [T_COP], ["trova la presa: la rende con le altre righe del giorno, ed e gia nella copia"]),
]

# L'autoprova: righe il cui esito e FISSATO, e che il banco pretende.
CONTROLLI = [
    dict(riga("controllo-commento-pytest", "autoprova", "--",
              [("backend/pharmatimer_api/tempo.py", "def minuti_reali(",
                "positive when `a` is later", "positive when `a` is LATER")],
              "pytest", [T_IM], ["test_dst_la_guardia_misura_minuti_reali"]),
         deve="NON MORDE"),
    dict(riga("controllo-commento-vitest", "autoprova", "--",
              [(SR, "// SENTINEL_D2_AVVISO_INTERVALLO", "the presa IS", "the presa is")],
              "vitest", [T_SRIM],
              ["A1 consegna con avviso: nota scritta PRIMA del drop, motivo INTERVALLO_MINIMO, "
               "numeri del server e ora della PRESA"]),
         deve="NON MORDE"),
    dict(riga("controllo-ancora-assente", "autoprova", "--",
              [(SR, "// ANCORA_CHE_NESSUN_FILE_PORTA", "x", "y")],
              "vitest", [T_SRIM],
              ["A1 consegna con avviso: nota scritta PRIMA del drop, motivo INTERVALLO_MINIMO, "
               "numeri del server e ora della PRESA"]),
         deve="BERSAGLIO"),
]

SONDA_DB = (
    "import hashlib, json\n"
    "from pharmatimer_api.config import settings as s\n"
    "print(json.dumps({'host': s.DB_HOST, 'porta': s.DB_PORT, 'utente': s.DB_USER,\n"
    "    'password': hashlib.sha256((s.DB_PASSWORD or '').encode()).hexdigest(),\n"
    "    'defaults_file': s.DB_DEFAULTS_FILE, 'db': s.DB_NAME, 'db_test': s.DB_NAME_TEST}))\n"
)
SONDA_IMPORT = "import os, pharmatimer_api; print(os.path.realpath(pharmatimer_api.__file__))"

FERMO = threading.Event()


class Rosso(Exception):
    """La harness non regge: il blocco arrossa senza misurare le righe."""


def lancia(cmd, cwd):
    """Un sottoprocesso con tempo massimo; None se non termina."""
    try:
        return subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=TIMEOUT_S)
    except subprocess.TimeoutExpired:
        return None


def leggi_byte(p):
    with open(p, "rb") as fh:
        return fh.read()


def copia(dest):
    """Fotografa l'albero di lavoro in dest: tracciati piu non tracciati non ignorati."""
    ls = subprocess.run(["git", "ls-files", "-z", "-co", "--exclude-standard"], cwd=RADICE,
                        capture_output=True)
    if ls.returncode != 0:
        raise Rosso("git ls-files fallito: " + ls.stderr.decode("utf-8", "replace").strip())
    elenco = ls.stdout.decode("utf-8")
    nomi = [n for n in elenco.split("\0") if n and os.path.lexists(os.path.join(RADICE, n))]
    os.makedirs(dest)
    crea = subprocess.Popen(["tar", "--null", "-T", "-", "-cf", "-"], cwd=RADICE,
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    estrai = subprocess.Popen(["tar", "-xf", "-", "-C", dest], stdin=crea.stdout)
    crea.stdout.close()
    crea.stdin.write(("\0".join(nomi) + "\0").encode("utf-8"))
    crea.stdin.close()
    if estrai.wait() != 0 or crea.wait() != 0:
        raise Rosso("copia dell'albero di lavoro fallita in " + dest)
    os.symlink(os.path.join(RADICE, "node_modules"), os.path.join(dest, "node_modules"))
    env_dev = os.path.join(RADICE, "backend", ".env.dev")
    if os.path.exists(env_dev):
        os.symlink(env_dev, os.path.join(dest, "backend", ".env.dev"))


def risoluzione_db(cartella_backend):
    r = lancia([sys.executable, "-c", SONDA_DB], cartella_backend)
    if r is None or r.returncode != 0:
        return None
    try:
        return json.loads(r.stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        return None


def esporta_openapi(radice):
    r = lancia([sys.executable, "export_openapi.py", "openapi.json"], os.path.join(radice, "backend"))
    return r is not None and r.returncode == 0


def prepara_copia(radice, con_openapi):
    """Verifica che il backend della copia sia quello della copia; esporta openapi."""
    r = lancia([sys.executable, "-c", SONDA_IMPORT], os.path.join(radice, "backend"))
    if r is None:
        raise Rosso("import del backend nella copia oltre il tempo massimo: " + radice)
    percorso = r.stdout.strip()
    if r.returncode != 0 or not percorso.startswith(os.path.realpath(radice) + os.sep):
        raise Rosso("il backend non si importa dalla copia %s: %s"
                    % (radice, percorso or r.stderr.strip()[-200:]))
    if con_openapi and not esporta_openapi(radice):
        raise Rosso("export di openapi.json fallito nella copia " + radice)


def esegui(radice, suite, files, tmp):
    """Lancia i file di test; ritorna la lista di (nome, stato), o None se illeggibile."""
    if suite == "vitest":
        rapporto = os.path.join(tmp, "vitest.json")
        if os.path.exists(rapporto):
            os.remove(rapporto)
        # Lo exit code e 1 PER COSTRUZIONE quando un test arrossa: si legge il rapporto.
        if lancia(["npx", "vitest", "run", *files, "--no-cache", "--reporter=json",
                   "--outputFile=" + rapporto], radice) is None:
            return None
        try:
            with open(rapporto, encoding="utf-8") as fh:
                dati = json.load(fh)
        except (OSError, ValueError):
            return None
        return [(a.get("title"), a.get("status")) for r in dati.get("testResults", [])
                for a in r.get("assertionResults", [])]
    rapporto = os.path.join(tmp, "pytest.xml")
    if os.path.exists(rapporto):
        os.remove(rapporto)
    if lancia([sys.executable, "-m", "pytest", *files, "-q", "-p", "no:cacheprovider",
               "--junitxml=" + rapporto], os.path.join(radice, "backend")) is None:
        return None
    try:
        albero = ET.parse(rapporto)
    except (OSError, ET.ParseError):
        return None
    esiti = []
    for caso in albero.iter("testcase"):
        stato = "passed"
        for figlio in caso:
            if figlio.tag in ("failure", "error"):
                stato = "failed"
            elif figlio.tag == "skipped":
                stato = "skipped"
        esiti.append((caso.get("name"), stato))
    return esiti


def stato_di(esiti, nome):
    trovati = [s for (n, s) in esiti if n == nome]
    return trovati[0] if len(trovati) == 1 else None


def muta(radice, r, tmp):
    """Applica la riga nella copia, misura, ripristina. Ritorna un dict di esito."""
    originali = {}
    openapi = os.path.join(radice, "backend", "openapi.json")
    openapi_prima = leggi_byte(openapi) if r["openapi"] else None
    try:
        sedi = []
        for (f, ancora, testo_vecchio, testo_nuovo) in r["edits"]:
            p = os.path.join(radice, f)
            if not os.path.realpath(p).startswith(os.path.realpath(radice) + os.sep):
                return dict(esito="HARNESS", nota="scrittura fuori dalla copia rifiutata: " + f, sedi=sedi)
            with open(p, encoding="utf-8") as fh:
                testo = fh.read()
            originali.setdefault(p, testo)
            n = testo.count(ancora)
            if n != 1:
                return dict(esito="BERSAGLIO", nota="ancora trovata %d volte in %s: %r" % (n, f, ancora),
                            sedi=sedi)
            j = testo.find(testo_vecchio, testo.index(ancora))
            if j < 0:
                return dict(esito="BERSAGLIO", nota="testo assente dopo l'ancora in %s: %r"
                            % (f, testo_vecchio), sedi=sedi)
            sedi.append("%s:%d" % (f, testo.count("\n", 0, j) + 1))
            with open(p, "w", encoding="utf-8") as fh:
                fh.write(testo[:j] + testo_nuovo + testo[j + len(testo_vecchio):])
        if r["openapi"] and not esporta_openapi(radice):
            return dict(esito="HARNESS", nota="export di openapi.json fallito sotto mutazione", sedi=sedi)
        t0 = time.monotonic()
        esiti = esegui(radice, r["suite"], r["files"], tmp)
        secondi = time.monotonic() - t0
        if esiti is None:
            return dict(esito="HARNESS", nota="rapporto di %s illeggibile" % r["suite"], sedi=sedi)
        # Un atteso che SPARISCE sotto mutazione non e un pin che morde: la
        # mutazione ha rotto il caricamento del file, cioe intercetta ma non isola.
        assenti = [a for a in r["attesi"] if stato_di(esiti, a) is None]
        if assenti:
            return dict(esito="HARNESS", nota="test atteso assente sotto mutazione, il file non si "
                        "carica: la riga non isola -- " + "; ".join(assenti), sedi=sedi)
        caduti = [n for (n, s) in esiti if s == "failed"]
        verdi = [a for a in r["attesi"] if stato_di(esiti, a) != "failed"]
        fuori = [c for c in caduti if c not in r["attesi"]]
        if verdi:
            return dict(esito="NON MORDE", nota="attesi rimasti verdi: " + "; ".join(verdi),
                        sedi=sedi, fuori=fuori, secondi=secondi)
        return dict(esito="MORDE", sedi=sedi, fuori=fuori, secondi=secondi)
    finally:
        for p, testo in originali.items():
            with open(p, "w", encoding="utf-8") as fh:
                fh.write(testo)
            with open(p, encoding="utf-8") as fh:
                if fh.read() != testo:
                    raise Rosso("ripristino NON identico nella copia: " + p)
        if originali and r["openapi"]:
            if not esporta_openapi(radice) or leggi_byte(openapi) != openapi_prima:
                raise Rosso("openapi.json della copia non torna identico dopo " + r["id"])


def lavora(radice, coda):
    """Un lavoratore: una copia, una coda di righe, in serie."""
    tmp = tempfile.mkdtemp(dir=os.path.dirname(radice))
    esiti = {}
    for r in coda:
        if FERMO.is_set():
            break
        try:
            esiti[r["id"]] = muta(radice, r, tmp)
        except Rosso as e:
            esiti[r["id"]] = dict(esito="HARNESS", nota=str(e), sedi=[])
    return esiti


def main():
    compatto = "--compatto" in sys.argv
    os.umask(0o022)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    t0 = time.monotonic()
    righe_out = []  # dettaglio, stampato per intero solo se rosso o non compatto
    rossi = []

    ids = [r["id"] for r in MUTAZIONI + CONTROLLI]
    doppi = sorted({i for i in ids if ids.count(i) > 1})
    print("== MUTAZIONI: collaudo per mutazione dei pin M1, M2 e M3, su copie fuori dall albero ==")
    if doppi:
        print("ROSSO  identificativi ripetuti nella tabella: " + ", ".join(doppi))
        return 1
    if not os.path.isdir(os.path.join(RADICE, "node_modules")):
        print("ROSSO  node_modules assente: npm ci")
        return 1

    base = tempfile.mkdtemp(prefix="mutazioni-")
    try:
        radici = [os.path.join(base, "copia%d" % i) for i in range(COPIE_VITEST + 1)]
        for r in radici:
            copia(r)

        # Il DB di test della copia e quello di test-backend, e non e DB_NAME.
        vera = risoluzione_db(os.path.join(RADICE, "backend"))
        della_copia = risoluzione_db(os.path.join(radici[0], "backend"))
        if vera is None or della_copia is None:
            raise Rosso("la config del backend non si risolve (%s): senza DB di test pytest non gira"
                        % ("albero" if vera is None else "copia"))
        if vera != della_copia:
            diversi = sorted(k for k in vera if vera.get(k) != della_copia.get(k))
            raise Rosso("il DB della copia NON e quello di test-backend: differiscono " + ", ".join(diversi))
        if della_copia["db_test"] == della_copia["db"]:
            raise Rosso("DB_NAME_TEST coincide con DB_NAME (%s): il TRUNCATE autouse colpirebbe il DB di sviluppo"
                        % della_copia["db"])
        righe_out.append("   DB di test   %s su %s:%s come %s: uguale a test-backend, diverso da DB_NAME"
                         % (della_copia["db_test"], della_copia["host"], della_copia["porta"],
                            della_copia["utente"]))

        with cf.ThreadPoolExecutor(max_workers=len(radici)) as ex:
            list(ex.map(lambda i: prepara_copia(radici[i], i > 0), range(len(radici))))
        righe_out.append("   copie        %d, backend importato da ciascuna copia" % len(radici))

        # Baseline: ogni file bersaglio, non mutato, verde; ogni atteso presente
        # UNA volta e verde. Un nome atteso sbagliato renderebbe vuoto il confronto.
        tutte = MUTAZIONI + CONTROLLI
        f_py = sorted({f for r in tutte if r["suite"] == "pytest" for f in r["files"]})
        f_vi = sorted({f for r in tutte if r["suite"] == "vitest" for f in r["files"]})
        tmp_b = tempfile.mkdtemp(dir=base)
        tmp_b2 = tempfile.mkdtemp(dir=base)
        with cf.ThreadPoolExecutor(max_workers=2) as ex:
            fut_py = ex.submit(esegui, radici[0], "pytest", f_py, tmp_b)
            fut_vi = ex.submit(esegui, radici[1], "vitest", f_vi, tmp_b2)
            base_py, base_vi = fut_py.result(), fut_vi.result()
        if base_py is None or base_vi is None:
            raise Rosso("baseline illeggibile (%s)" % ("pytest" if base_py is None else "vitest"))
        non_verdi = [n for (n, s) in base_py + base_vi if s != "passed"]
        if non_verdi:
            raise Rosso("baseline NON verde, prima di ogni mutazione: " + "; ".join(non_verdi[:5]))
        for r in tutte:
            esiti = base_py if r["suite"] == "pytest" else base_vi
            for a in r["attesi"]:
                if stato_di(esiti, a) != "passed":
                    raise Rosso("%s: test atteso assente o ripetuto nella baseline: %s" % (r["id"], a))
        righe_out.append("   baseline     pytest %d file %d test, vitest %d file %d test: verdi, attesi presenti"
                         % (len(f_py), len(base_py), len(f_vi), len(base_vi)))

        # Righe: pytest in serie sulla copia 0, vitest ripartite sulle altre.
        code = [[r for r in tutte if r["suite"] == "pytest"]] + [[] for _ in range(COPIE_VITEST)]
        for i, r in enumerate(r for r in tutte if r["suite"] == "vitest"):
            code[1 + i % COPIE_VITEST].append(r)
        esiti = {}
        with cf.ThreadPoolExecutor(max_workers=len(radici)) as ex:
            futuri = [ex.submit(lavora, radici[i], code[i]) for i in range(len(radici))]
            try:
                for f in futuri:
                    esiti.update(f.result())
            except BaseException:
                FERMO.set()
                raise

        auto = []
        for c in CONTROLLI:
            e = esiti.get(c["id"], dict(esito="HARNESS", nota="non eseguito"))
            auto.append("%s %s" % (c["id"], e["esito"]))
            if e["esito"] != c["deve"]:
                rossi.append("%s: autoprova tradita, atteso %s, misurato %s" % (c["id"], c["deve"], e["esito"]))
        righe_out.append("   autoprova    " + ", ".join(auto))

        conteggio = {}
        for r in MUTAZIONI:
            e = esiti.get(r["id"], dict(esito="HARNESS", nota="non eseguito", sedi=[]))
            riga_txt = "   %-24s %-5s %-50s %s" % (r["id"], r["invariante"], ",".join(e.get("sedi", [])) or "-",
                                                    e["esito"])
            if e.get("nota"):
                riga_txt += " -- " + e["nota"]
            righe_out.append(riga_txt)
            if e.get("fuori"):
                righe_out.append("      INFO rossi fuori attesa: " + "; ".join(x[:60] for x in e["fuori"]))
            if e["esito"] == "MORDE":
                conteggio[r["invariante"]] = conteggio.get(r["invariante"], 0) + 1
            else:
                rossi.append("%s %s" % (r["id"], e["esito"]))
    except Rosso as e:
        rossi.append("HARNESS " + str(e))
    finally:
        FERMO.set()
        shutil.rmtree(base, ignore_errors=True)

    secondi = time.monotonic() - t0
    if rossi or not compatto:
        for t in righe_out:
            print(t)
    elif righe_out:
        print(righe_out[0])
        print(next((t for t in righe_out if t.startswith("   autoprova")), ""))
    if rossi:
        print("ROSSO  il collaudo per mutazione non regge:")
        for t in rossi:
            print("       " + t)
        return 1
    dettaglio = ", ".join("%s %d" % (k, v) for k, v in sorted(conteggio.items()))
    print("VERDE  %d mutazioni su %d mordono (%s), %.1f s" % (sum(conteggio.values()), len(MUTAZIONI),
                                                            dettaglio, secondi))
    return 0


if __name__ == "__main__":
    sys.exit(main())
