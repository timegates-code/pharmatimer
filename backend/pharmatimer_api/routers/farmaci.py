"""
PharmaTimer F3-S1-bis-delta CP3
GET /api/farmaci endpoint (auth scoped per utente).

Returns active farmaci of authenticated user only.
Filter: WHERE utente_id = current_user.id AND attivo = TRUE.
Order: nome ASC.

POST and PUT take a farmaco with its rows in ONE request, all or nothing (cause 4
of the phase 1, decision 3 of 2026-12-31): three optional fields, `orari`,
`invio_id` and `invio_n` (models/farmaco.py). Without them a request answers as it
did before them: a phone may still run the app of before the deploy.
"""
import json
from datetime import timedelta

from fastapi import APIRouter, Depends, Response, status
from mysql.connector.pooling import PooledMySQLConnection

from pharmatimer_api.db.dependencies import CurrentUser, get_current_user, get_db
from pharmatimer_api.exceptions import RepositoryError, RepositoryErrorCode
from pharmatimer_api.models.farmaco import (
    FarmacoCreate,
    FarmacoResponse,
    FarmacoSalvatoResponse,
    FarmacoScheda,
    FarmacoUpdate,
)
from pharmatimer_api.models.orario import OrarioResponse
from pharmatimer_api.routers.orari import leggi_orari, sostituisci_orari
from pharmatimer_api.tempo import oggi_parete

router = APIRouter(prefix="/api", tags=["farmaci"])

_COLONNE = (
    "id, utente_id, nome, principio_attivo, funzione, tipo_frequenza, "
    "intervallo_ore, intervallo_minimo_ore, dosi_giornaliere, relazione_pasto, "
    "dettaglio_pasto, note, data_inizio, data_fine, attivo, demo, "
    "created_at, updated_at"
)

# What the server refuses about the past leaves one day: midnight just gone by
# with the form open, a phone in another time zone (rule of 2026-12-31).
_MARGINE = timedelta(days=1)


def _leggi_farmaco(cur, utente_id: int, farmaco_id: int) -> dict | None:
    """The farmaco of this user, active or not; None when it is not theirs."""
    cur.execute(
        f"SELECT {_COLONNE} "
        "FROM farmaci WHERE id = %s AND utente_id = %s",
        (farmaco_id, utente_id),
    )
    return cur.fetchone()


def _valori(payload: FarmacoScheda) -> tuple:
    return (
        payload.nome,
        payload.principio_attivo,
        payload.funzione,
        payload.tipo_frequenza,
        payload.intervallo_ore,
        payload.intervallo_minimo_ore,
        payload.dosi_giornaliere,
        payload.relazione_pasto,
        payload.dettaglio_pasto,
        payload.note,
        payload.data_inizio,
        payload.data_fine,
        payload.attivo,
        payload.demo,
    )


def _inserisci(cur, utente_id: int, payload: FarmacoScheda) -> int:
    cur.execute(
        "INSERT INTO farmaci ("
        "utente_id, nome, principio_attivo, funzione, tipo_frequenza, "
        "intervallo_ore, intervallo_minimo_ore, dosi_giornaliere, relazione_pasto, "
        "dettaglio_pasto, note, data_inizio, data_fine, attivo, demo"
        ") VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
        (utente_id, *_valori(payload)),
    )
    return cur.lastrowid


def _aggiorna(cur, utente_id: int, farmaco_id: int, payload: FarmacoScheda) -> None:
    cur.execute(
        "UPDATE farmaci SET "
        "nome = %s, principio_attivo = %s, funzione = %s, tipo_frequenza = %s, "
        "intervallo_ore = %s, intervallo_minimo_ore = %s, dosi_giornaliere = %s, "
        "relazione_pasto = %s, dettaglio_pasto = %s, note = %s, "
        "data_inizio = %s, data_fine = %s, attivo = %s, demo = %s "
        "WHERE id = %s AND utente_id = %s",
        (*_valori(payload), farmaco_id, utente_id),
    )


# --- the sign of the form ----------------------------------------------------
# SENTINEL_FO_SEGNO
# One row of impostazioni_app for every form that was saved: which farmaco it
# wrote and with which "Salva". No migration: the table is of v01 and this is its
# only use on the server. Its key is unique per user, so the row is also the lock
# that puts two requests of the same form one after the other.

def _chiave_segno(payload: FarmacoScheda) -> str:
    return f"farmaco_inviato:{payload.invio_id}"


def _apri_segno(conn, cur, utente_id: int, payload: FarmacoScheda) -> dict:
    """The sign of this form, locked until the end of the transaction.

    {} when the form was never saved, or when the request carries no code.

    The commit closes the read of the token (db/dependencies.py), which had
    already opened a snapshot: whoever waits here for another request of the same
    form must then read what that one wrote, not the database of before.
    """
    conn.commit()
    if payload.invio_id is None:
        return {}
    chiave = _chiave_segno(payload)
    cur.execute(
        "INSERT INTO impostazioni_app (utente_id, chiave, valore) VALUES (%s, %s, NULL) "
        "ON DUPLICATE KEY UPDATE valore = valore",
        (utente_id, chiave),
    )
    cur.execute(
        "SELECT valore FROM impostazioni_app WHERE utente_id = %s AND chiave = %s FOR UPDATE",
        (utente_id, chiave),
    )
    valore = cur.fetchone()["valore"]
    return json.loads(valore) if valore else {}


def _scrivi_segno(cur, utente_id: int, payload: FarmacoScheda, farmaco_id: int) -> None:
    if payload.invio_id is None:
        return
    cur.execute(
        "UPDATE impostazioni_app SET valore = %s WHERE utente_id = %s AND chiave = %s",
        (json.dumps({"farmaco_id": farmaco_id, "n": payload.invio_n}), utente_id, _chiave_segno(payload)),
    )


def _gia_scritto(segno: dict, payload: FarmacoScheda) -> bool:
    """A request already written, or older than the last one written. It creates
    nothing and writes over nothing, not even when the farmaco has been deleted in
    the meantime: a new one is created only by a "Salva" tapped after (point h of
    the answer to F1). SENTINEL_FO_GIA_SCRITTO
    """
    return "n" in segno and payload.invio_n <= segno["n"]


def _attivo(cur, utente_id: int, farmaco_id: int | None) -> bool:
    """Whether the farmaco is there, not deleted; it stays locked."""
    cur.execute(
        "SELECT id FROM farmaci WHERE id = %s AND utente_id = %s AND attivo = TRUE FOR UPDATE",
        (farmaco_id, utente_id),
    )
    return cur.fetchone() is not None


# --- the past ----------------------------------------------------------------

def _controlla_inizio(payload: FarmacoScheda) -> None:
    if payload.data_inizio < oggi_parete() - _MARGINE:
        raise RepositoryError(
            code=RepositoryErrorCode.CONSTRAINT_VIOLATION,
            message="La data di inizio è già passata: scegli oggi o un giorno dopo.",
        )


def _controlla_date(payload: FarmacoScheda, salvate: list[dict]) -> None:
    """No past date that was not there already (decision 6). The ones already
    saved stay. SENTINEL_FO_DATE_PASSATE
    """
    limite = oggi_parete() - _MARGINE
    tenute = {(o.data_specifica, o.ora_prevista) for o in (OrarioResponse(**r) for r in salvate)}
    for o in payload.orari or []:
        giorno = o.data_specifica
        if giorno is not None and giorno < limite and (giorno, o.ora_prevista) not in tenute:
            raise RepositoryError(
                code=RepositoryErrorCode.CONSTRAINT_VIOLATION,
                message=f"Il {giorno:%d/%m/%Y} è già passato: scegli un altro giorno.",
            )


# --- the answers -------------------------------------------------------------

def _risposta(row: dict, orari: list[dict] | None = None) -> FarmacoSalvatoResponse:
    if orari is None:
        return FarmacoSalvatoResponse(**row)
    return FarmacoSalvatoResponse(**row, orari=[OrarioResponse(**o) for o in orari])


def _non_trovato(farmaco_id: int) -> RepositoryError:
    return RepositoryError(
        code=RepositoryErrorCode.NOT_FOUND,
        message=f"Farmaco {farmaco_id} non trovato",
    )


@router.get("/farmaci", response_model=list[FarmacoResponse])
def list_farmaci(
    current_user: CurrentUser = Depends(get_current_user),
    conn: PooledMySQLConnection = Depends(get_db),
) -> list[FarmacoResponse]:
    """List active farmaci of authenticated user, ordered by nome ASC."""
    cur = conn.cursor(dictionary=True)
    try:
        cur.execute(
            f"SELECT {_COLONNE} "
            "FROM farmaci "
            "WHERE utente_id = %s AND attivo = TRUE "
            "ORDER BY nome ASC",
            (current_user.id,),
        )
        rows = cur.fetchall()
    finally:
        cur.close()

    return [FarmacoResponse(**row) for row in rows]


@router.post(
    "/farmaci",
    response_model=FarmacoSalvatoResponse,
    response_model_exclude_unset=True,
    status_code=status.HTTP_201_CREATED,
)
def create_farmaco(
    payload: FarmacoCreate,
    response: Response,
    current_user: CurrentUser = Depends(get_current_user),
    conn: PooledMySQLConnection = Depends(get_db),
) -> FarmacoSalvatoResponse:
    """Create new farmaco scoped to authenticated user (F3-S2 CP1).

    Returns 201 Created + Location header + full FarmacoResponse body
    (RFC 7231 sez. 6.3.2; Q-E ratified par.11.D-S2). With `orari` the rows are
    written in the same transaction and come back in the body.

    A "Salva" repeated from the same form (`invio_id`) updates the farmaco that
    form created, and answers 200. SENTINEL_FO_SALVA_RIPETUTO
    """
    cur = conn.cursor(dictionary=True)
    try:
        segno = _apri_segno(conn, cur, current_user.id, payload)
        farmaco_id = segno.get("farmaco_id")
        if _gia_scritto(segno, payload):
            row = _leggi_farmaco(cur, current_user.id, farmaco_id)
            orari = leggi_orari(cur, current_user.id, farmaco_id)
            conn.commit()
            response.status_code = status.HTTP_200_OK
            return _risposta(row, orari)

        _controlla_inizio(payload)
        ripetuto = farmaco_id is not None and _attivo(cur, current_user.id, farmaco_id)
        _controlla_date(payload, leggi_orari(cur, current_user.id, farmaco_id) if ripetuto else [])
        if ripetuto:
            _aggiorna(cur, current_user.id, farmaco_id, payload)
        else:
            farmaco_id = _inserisci(cur, current_user.id, payload)
        orari = None
        if payload.orari is not None:
            orari = sostituisci_orari(cur, current_user.id, farmaco_id, payload.orari)
        _scrivi_segno(cur, current_user.id, payload, farmaco_id)
        row = _leggi_farmaco(cur, current_user.id, farmaco_id)
        conn.commit()
    except (RepositoryError, Exception):
        conn.rollback()
        raise
    finally:
        cur.close()

    if ripetuto:
        response.status_code = status.HTTP_200_OK
    else:
        response.headers["Location"] = f"/api/farmaci/{farmaco_id}"
    return _risposta(row, orari)


@router.put(
    "/farmaci/{farmaco_id}",
    response_model=FarmacoSalvatoResponse,
    response_model_exclude_unset=True,
)
def update_farmaco(
    farmaco_id: int,
    payload: FarmacoUpdate,
    current_user: CurrentUser = Depends(get_current_user),
    conn: PooledMySQLConnection = Depends(get_db),
) -> FarmacoSalvatoResponse:
    """Full-replace update farmaco scoped to authenticated user (F3-S2 CP1).

    RFC 7231 PUT semantics. Raises RepositoryError NOT_FOUND when farmaco_id
    does not exist OR belongs to another user (security-by-obscurity). With
    `orari` the rows are written in the same transaction, and a farmaco deleted
    in the meantime is not found: a save never brings it back.
    """
    cur = conn.cursor(dictionary=True)
    try:
        orari = None
        if payload.orari is None:
            _aggiorna(cur, current_user.id, farmaco_id, payload)
        else:
            segno = _apri_segno(conn, cur, current_user.id, payload)
            if _gia_scritto(segno, payload):
                orari = leggi_orari(cur, current_user.id, farmaco_id)
            else:
                if not _attivo(cur, current_user.id, farmaco_id):
                    raise _non_trovato(farmaco_id)
                _controlla_date(payload, leggi_orari(cur, current_user.id, farmaco_id))
                _aggiorna(cur, current_user.id, farmaco_id, payload)
                orari = sostituisci_orari(cur, current_user.id, farmaco_id, payload.orari)
                _scrivi_segno(cur, current_user.id, payload, farmaco_id)
        # Existence is read from the scoped SELECT, not from rowcount: MySQL
        # counts changed rows, so a PUT with unchanged values would read as 0.
        row = _leggi_farmaco(cur, current_user.id, farmaco_id)
        if row is None:
            raise _non_trovato(farmaco_id)
        conn.commit()
    except (RepositoryError, Exception):
        conn.rollback()
        raise
    finally:
        cur.close()

    return _risposta(row, orari)


@router.delete(
    "/farmaci/{farmaco_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_farmaco(
    farmaco_id: int,
    current_user: CurrentUser = Depends(get_current_user),
    conn: PooledMySQLConnection = Depends(get_db),
) -> Response:
    """Soft delete: set attivo=FALSE scoped to authenticated user (F3-S2 CP1).

    F3-S2.B + F3-S2.B-bis ratified par.11.D-S2: returns 404 NOT_FOUND when farmaco
    does not exist OR is already inactive (coherent with GET scope attivo=TRUE).
    """
    cur = conn.cursor()
    try:
        cur.execute(
            "UPDATE farmaci SET attivo = FALSE "
            "WHERE id = %s AND utente_id = %s AND attivo = TRUE",
            (farmaco_id, current_user.id),
        )
        if cur.rowcount == 0:
            conn.rollback()
            raise RepositoryError(
                code=RepositoryErrorCode.NOT_FOUND,
                message=f"Farmaco {farmaco_id} non trovato o gia inattivo",
            )
        conn.commit()
    finally:
        cur.close()

    return Response(status_code=status.HTTP_204_NO_CONTENT)
