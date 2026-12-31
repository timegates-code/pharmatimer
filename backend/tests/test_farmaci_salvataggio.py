"""
Il salvataggio di un farmaco in un invio solo (causa 4 della fase 1, decisioni 3
e 6 del 2026-12-31, correzione h della risposta a F1).

POST /api/farmaci e PUT /api/farmaci/{id} con tre campi facoltativi in piu:
`orari`, `invio_id` (il codice della scheda) e `invio_n` (1 al primo Salva).
Il Mini scrive tutto o niente; un Salva ripetuto dalla stessa scheda non crea
un secondo farmaco; un invio vecchio, o gia scritto, non riscrive niente. Senza
i campi nuovi le richieste dell'app vecchia rispondono come prima.
"""
import threading
import time
from collections.abc import Callable
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from pharmatimer_api.app import app
from pharmatimer_api.routers import farmaci as router_farmaci
from pharmatimer_api.tempo import oggi_parete

SCHEDA = "6f1d1c1e-6d0f-4a53-9c3b-0d6b0a7f1a01"
ALTRA = "0b7a4a52-9d3c-4a52-8f51-7c1f2f9b6e02"


def _oggi(giorni: int = 0) -> str:
    return (oggi_parete() + timedelta(days=giorni)).isoformat()


def _orario(n: int, ora: str, **altro) -> dict:
    h, m = ora.split(":")
    return {
        "dose_numero": n, "offset_minuti": int(h) * 60 + int(m), "ancora_riferimento": "assoluto",
        "ora_prevista": ora, "descrizione_momento": None, **altro,
    }


def _farmaco(**altro) -> dict:
    base = {
        "nome": "Medrol 16mg", "principio_attivo": None, "funzione": None, "tipo_frequenza": "fisso",
        "intervallo_ore": None, "intervallo_minimo_ore": None, "dosi_giornaliere": 1,
        "relazione_pasto": "indifferente", "dettaglio_pasto": None, "note": None,
        "data_inizio": _oggi(), "data_fine": None, "attivo": True, "demo": False,
    }
    base.update(altro)
    return base


def _scheda(n: int = 1, invio: str = SCHEDA, orari: list | None = None, **altro) -> dict:
    return _farmaco(
        orari=[_orario(1, "08:00")] if orari is None else orari, invio_id=invio, invio_n=n, **altro,
    )


def _a_date(*giorni_e_ore, n: int = 1, invio: str = SCHEDA, **altro) -> dict:
    per_giorno: dict = {}
    orari = []
    for giorno, ora in giorni_e_ore:
        per_giorno[giorno] = per_giorno.get(giorno, 0) + 1
        orari.append(_orario(per_giorno[giorno], ora, data_specifica=giorno))
    giorni = sorted(per_giorno)
    campi = {"tipo_frequenza": "fisso_date", "data_inizio": giorni[0], "data_fine": giorni[-1], **altro}
    return _scheda(n=n, invio=invio, orari=orari, **campi)


@pytest.fixture
def testa(seed_owner_test: tuple[str, int]) -> dict:
    return {"X-User-Token": seed_owner_test[0]}


@pytest.fixture
def conta(db_test_pool) -> Callable[[str], int]:
    def _conta(tabella: str) -> int:
        conn = db_test_pool.get_connection()
        try:
            cur = conn.cursor()
            cur.execute(f"SELECT COUNT(*) FROM {tabella}")
            (quante,) = cur.fetchone()
            cur.close()
            return quante
        finally:
            conn.close()
    return _conta


def _elenco(client: TestClient, testa: dict) -> list[dict]:
    return client.get("/api/farmaci", headers=testa).json()


def _orari_di(client: TestClient, testa: dict, farmaco_id: int) -> list[str]:
    righe = client.get(f"/api/farmaci/{farmaco_id}/orari", headers=testa).json()
    return [r["ora_prevista"] for r in righe]


# --- un invio solo -----------------------------------------------------------

def test_farmaco_nuovo_e_orari_in_un_invio(client: TestClient, testa: dict) -> None:
    corpo = _scheda(orari=[_orario(1, "08:00"), _orario(2, "20:00")], dosi_giornaliere=2)
    risposta = client.post("/api/farmaci", json=corpo, headers=testa)
    assert risposta.status_code == 201
    dati = risposta.json()
    assert dati["nome"] == "Medrol 16mg"
    assert [o["ora_prevista"] for o in dati["orari"]] == ["08:00:00", "20:00:00"]
    assert all(o["farmaco_id"] == dati["id"] for o in dati["orari"])
    assert _orari_di(client, testa, dati["id"]) == ["08:00:00", "20:00:00"]


def test_modifica_farmaco_e_orari_in_un_invio(client: TestClient, testa: dict) -> None:
    creato = client.post("/api/farmaci", json=_scheda(), headers=testa).json()
    corpo = _scheda(invio=ALTRA, nome="Medrol 4mg", orari=[_orario(1, "09:30")])
    risposta = client.put(f"/api/farmaci/{creato['id']}", json=corpo, headers=testa)
    assert risposta.status_code == 200
    assert risposta.json()["nome"] == "Medrol 4mg"
    assert [o["ora_prevista"] for o in risposta.json()["orari"]] == ["09:30:00"]
    assert _orari_di(client, testa, creato["id"]) == ["09:30:00"]


@pytest.mark.parametrize("modo", ["nuovo", "modifica"])
def test_caduto_fra_farmaco_e_orari_non_resta_niente(
    testa: dict, conta: Callable[[str], int], db_test_pool, client: TestClient, monkeypatch, modo: str,
) -> None:
    """Il guasto dopo la scrittura del farmaco: ne farmaco, ne orari, ne segno."""
    prima = client.post("/api/farmaci", json=_scheda(invio=ALTRA, nome="Prima"), headers=testa).json()
    orari_prima, segni_prima = conta("orari_base"), conta("impostazioni_app")

    def guasto(*_a, **_k):
        raise RuntimeError("guasto fra farmaco e orari")

    monkeypatch.setattr(router_farmaci, "sostituisci_orari", guasto)
    morbido = TestClient(app, raise_server_exceptions=False)
    corpo = _scheda(nome="Dopo", orari=[_orario(1, "09:30")])
    if modo == "nuovo":
        risposta = morbido.post("/api/farmaci", json=corpo, headers=testa)
    else:
        risposta = morbido.put(f"/api/farmaci/{prima['id']}", json=corpo, headers=testa)
    assert risposta.status_code == 500
    assert [f["nome"] for f in _elenco(client, testa)] == ["Prima"]
    assert conta("orari_base") == orari_prima
    assert conta("impostazioni_app") == segni_prima


# --- il segno dell'invio -----------------------------------------------------

def test_salva_ripetuto_dalla_stessa_scheda_non_crea_un_secondo_farmaco(client: TestClient, testa: dict) -> None:
    primo = client.post("/api/farmaci", json=_scheda(n=1), headers=testa)
    secondo = client.post("/api/farmaci", json=_scheda(n=2), headers=testa)
    assert (primo.status_code, secondo.status_code) == (201, 200)
    assert secondo.json()["id"] == primo.json()["id"]
    assert len(_elenco(client, testa)) == 1


def test_salva_ripetuto_con_la_scheda_corretta_scrive_i_dati_nuovi(client: TestClient, testa: dict) -> None:
    primo = client.post("/api/farmaci", json=_scheda(n=1), headers=testa).json()
    corretta = _scheda(n=2, nome="Medrol 4mg", orari=[_orario(1, "09:00"), _orario(2, "21:00")], dosi_giornaliere=2)
    secondo = client.post("/api/farmaci", json=corretta, headers=testa).json()
    assert secondo["id"] == primo["id"]
    assert [f["nome"] for f in _elenco(client, testa)] == ["Medrol 4mg"]
    assert _orari_di(client, testa, primo["id"]) == ["09:00:00", "21:00:00"]


def test_due_invii_insieme_un_farmaco_solo(client: TestClient, testa: dict, monkeypatch) -> None:
    """Il primo e ancora aperto quando arriva il secondo: vanno uno dopo l'altro."""
    vera = router_farmaci.sostituisci_orari

    def lenta(*a, **k):
        time.sleep(0.15)
        return vera(*a, **k)

    monkeypatch.setattr(router_farmaci, "sostituisci_orari", lenta)
    insieme = threading.Barrier(2)
    esiti: dict[int, tuple] = {}

    def manda(n: int) -> None:
        # The timeouts keep a deadlock from hanging the suite.
        insieme.wait(timeout=10)
        r = TestClient(app, raise_server_exceptions=False).post("/api/farmaci", json=_scheda(n=n), headers=testa)
        esiti[n] = (r.status_code, r.json().get("id"), len(r.json().get("orari") or []))

    fili = [threading.Thread(target=manda, args=(n,)) for n in (1, 2)]
    for f in fili:
        f.start()
    for f in fili:
        f.join(timeout=20)
    assert sorted(esiti) == [1, 2]
    assert {stato for stato, _id, _o in esiti.values()} <= {200, 201}
    assert len({farmaco for _s, farmaco, _o in esiti.values()}) == 1
    assert all(orari == 1 for _s, _id, orari in esiti.values())
    assert len(_elenco(client, testa)) == 1


@pytest.mark.parametrize("vecchio", [1, 2])
def test_un_invio_vecchio_o_gia_scritto_non_riscrive_niente(client: TestClient, testa: dict, vecchio: int) -> None:
    """Correzione h: un numero gia scritto, o piu basso, risponde com'e adesso."""
    creato = client.post("/api/farmaci", json=_scheda(n=1), headers=testa).json()
    client.post("/api/farmaci", json=_scheda(n=2, nome="Corretto", orari=[_orario(1, "09:00")]), headers=testa)
    tardi = client.post(
        "/api/farmaci", json=_scheda(n=vecchio, nome="Vecchio", orari=[_orario(1, "07:00")]), headers=testa,
    )
    assert tardi.status_code == 200
    assert (tardi.json()["id"], tardi.json()["nome"]) == (creato["id"], "Corretto")
    assert [o["ora_prevista"] for o in tardi.json()["orari"]] == ["09:00:00"]
    assert _orari_di(client, testa, creato["id"]) == ["09:00:00"]


def test_una_modifica_vecchia_in_ritardo_non_riscrive_quella_nuova(client: TestClient, testa: dict) -> None:
    creato = client.post("/api/farmaci", json=_scheda(invio=ALTRA), headers=testa).json()
    via = f"/api/farmaci/{creato['id']}"
    client.put(via, json=_scheda(n=2, nome="Seconda", orari=[_orario(1, "09:00")]), headers=testa)
    tardi = client.put(via, json=_scheda(n=1, nome="Prima", orari=[_orario(1, "07:00")]), headers=testa)
    assert tardi.status_code == 200
    assert tardi.json()["nome"] == "Seconda"
    assert _orari_di(client, testa, creato["id"]) == ["09:00:00"]


def test_eliminato_in_mezzo_lo_ricrea_solo_un_salva_toccato_dopo(client: TestClient, testa: dict) -> None:
    creato = client.post("/api/farmaci", json=_scheda(n=1), headers=testa).json()
    assert client.delete(f"/api/farmaci/{creato['id']}", headers=testa).status_code == 204
    ripetuto = client.post("/api/farmaci", json=_scheda(n=1), headers=testa)
    assert (ripetuto.status_code, ripetuto.json()["id"], ripetuto.json()["attivo"]) == (200, creato["id"], False)
    assert _elenco(client, testa) == []
    dopo = client.post("/api/farmaci", json=_scheda(n=2), headers=testa)
    assert dopo.status_code == 201
    assert dopo.json()["id"] != creato["id"]
    assert [f["id"] for f in _elenco(client, testa)] == [dopo.json()["id"]]
    # Il segno segue il farmaco nuovo.
    client.post("/api/farmaci", json=_scheda(n=3, nome="Terzo"), headers=testa)
    assert [f["nome"] for f in _elenco(client, testa)] == ["Terzo"]


def test_una_modifica_di_un_farmaco_eliminato_non_lo_rimette(client: TestClient, testa: dict) -> None:
    creato = client.post("/api/farmaci", json=_scheda(invio=ALTRA), headers=testa).json()
    client.delete(f"/api/farmaci/{creato['id']}", headers=testa)
    risposta = client.put(f"/api/farmaci/{creato['id']}", json=_scheda(), headers=testa)
    assert risposta.status_code == 404
    assert _elenco(client, testa) == []


def test_un_altro_utente_con_lo_stesso_codice_ha_il_suo_farmaco(
    client: TestClient, testa: dict, insert_test_user: Callable[..., tuple[str, int]],
) -> None:
    altro = {"X-User-Token": insert_test_user(nome="Mario")[0]}
    mio = client.post("/api/farmaci", json=_scheda(n=1), headers=testa)
    suo = client.post("/api/farmaci", json=_scheda(n=1, nome="Suo"), headers=altro)
    assert (mio.status_code, suo.status_code) == (201, 201)
    assert [f["nome"] for f in _elenco(client, testa)] == ["Medrol 16mg"]
    assert [f["nome"] for f in _elenco(client, altro)] == ["Suo"]
    assert client.put(f"/api/farmaci/{mio.json()['id']}", json=_scheda(n=5), headers=altro).status_code == 404


# --- la forma e le date ------------------------------------------------------

@pytest.mark.parametrize(
    ("che_cosa", "corpo"),
    [
        ("elenco vuoto", _scheda(orari=[])),
        ("numeri non in sequenza", _scheda(orari=[_orario(2, "08:00")])),
        ("una data su un farmaco a orari fissi", _scheda(orari=[_orario(1, "08:00", data_specifica=_oggi(2))])),
        ("un farmaco a date senza la data", _scheda(tipo_frequenza="fisso_date")),
        ("il codice della scheda non e un UUID", _scheda(invio="scheda-1")),
        ("il codice senza il numero", {k: v for k, v in _scheda().items() if k != "invio_n"}),
        ("il codice senza gli orari", {k: v for k, v in _scheda().items() if k != "orari"}),
        ("il numero zero", _scheda(n=0)),
    ],
    ids=lambda v: v if isinstance(v, str) else "",
)
def test_forma_sbagliata_422(
    client: TestClient, testa: dict, conta: Callable[[str], int], che_cosa: str, corpo: dict,
) -> None:
    assert client.post("/api/farmaci", json=corpo, headers=testa).status_code == 422, che_cosa
    assert conta("farmaci") == 0


def test_un_farmaco_nuovo_non_comincia_nel_passato(client: TestClient, testa: dict) -> None:
    """Un giorno di margine: la mezzanotte appena passata, un telefono in un altro fuso."""
    passato = client.post("/api/farmaci", json=_scheda(data_inizio=_oggi(-2)), headers=testa)
    assert passato.status_code == 409
    assert "già passata" in passato.json()["error"]["message"]
    assert _elenco(client, testa) == []
    assert client.post("/api/farmaci", json=_scheda(data_inizio=_oggi(-1)), headers=testa).status_code == 201


def test_un_farmaco_nuovo_non_porta_date_passate(client: TestClient, testa: dict) -> None:
    corpo = _a_date((_oggi(-2), "08:00"), (_oggi(1), "08:00"), data_inizio=_oggi())
    assert client.post("/api/farmaci", json=corpo, headers=testa).status_code == 409
    assert _elenco(client, testa) == []
    margine = _a_date((_oggi(-1), "08:00"), (_oggi(1), "08:00"))
    assert client.post("/api/farmaci", json=margine, headers=testa).status_code == 201


def test_una_modifica_tiene_le_date_salvate_e_non_ne_aggiunge_di_passate(
    client: TestClient, seed_owner_test: tuple[str, int], testa: dict, insert_test_farmaco: Callable[..., int],
) -> None:
    vecchia = _oggi(-9)
    farmaco_id = insert_test_farmaco(
        utente_id=seed_owner_test[1], tipo_frequenza="fisso_date", data_inizio=vecchia, data_fine=_oggi(3),
    )
    via = f"/api/farmaci/{farmaco_id}"
    # Le righe di prima ci sono gia, scritte dalla richiesta vecchia.
    righe = _a_date((vecchia, "08:00"), (_oggi(3), "08:00"))["orari"]
    assert client.put(f"{via}/orari", json=righe, headers=testa).status_code == 200

    tenute = _a_date((vecchia, "08:00"), (_oggi(3), "09:00"), n=1)
    assert client.put(via, json=tenute, headers=testa).status_code == 200
    aggiunta = _a_date((vecchia, "08:00"), (_oggi(-5), "08:00"), (_oggi(3), "09:00"), n=2)
    rifiuto = client.put(via, json=aggiunta, headers=testa)
    assert rifiuto.status_code == 409
    assert "già pass" in rifiuto.json()["error"]["message"]
    altra_ora = _a_date((vecchia, "08:00"), (vecchia, "20:00"), (_oggi(3), "09:00"), n=3)
    assert client.put(via, json=altra_ora, headers=testa).status_code == 409
    assert len(_orari_di(client, testa, farmaco_id)) == 2


# --- le richieste dell'app vecchia -------------------------------------------

def test_le_richieste_dell_app_vecchia_rispondono_come_prima(client: TestClient, testa: dict) -> None:
    creato = client.post("/api/farmaci", json=_farmaco(), headers=testa)
    assert creato.status_code == 201
    assert "orari" not in creato.json()
    via = f"/api/farmaci/{creato.json()['id']}"
    orari = client.put(f"{via}/orari", json=[_orario(1, "08:00")], headers=testa)
    assert orari.status_code == 200
    modificato = client.put(via, json=_farmaco(nome="Altro"), headers=testa)
    assert modificato.status_code == 200
    assert "orari" not in modificato.json()
    assert "orari" not in _elenco(client, testa)[0]
    assert _orari_di(client, testa, creato.json()["id"]) == ["08:00:00"]
    assert client.put(f"{via}/orari", json=[], headers=testa).json() == []


def test_gli_orari_della_richiesta_vecchia_seguono_il_tipo_del_farmaco(
    client: TestClient, seed_owner_test: tuple[str, int], testa: dict, insert_test_farmaco: Callable[..., int],
) -> None:
    fisso = insert_test_farmaco(utente_id=seed_owner_test[1], nome="Fisso")
    a_date = insert_test_farmaco(utente_id=seed_owner_test[1], nome="A date", tipo_frequenza="fisso_date")
    con_data = [_orario(1, "08:00", data_specifica=_oggi(-20))]
    senza_data = [_orario(1, "08:00")]
    for farmaco_id, righe, atteso in (
        (fisso, con_data, 409), (a_date, senza_data, 409), (fisso, senza_data, 200),
        # Una data passata qui non si rifiuta: l'app vecchia ha gia scritto il farmaco.
        (a_date, con_data, 200),
    ):
        risposta = client.put(f"/api/farmaci/{farmaco_id}/orari", json=righe, headers=testa)
        assert risposta.status_code == atteso, (farmaco_id, righe)
