"""
PharmaTimer F3-S1-bis-delta CP3
Pydantic models for farmaci resource.

FarmacoBase: shared writable fields (DRY).
FarmacoScheda: a farmaco with its rows in one request, and the sign of the form.
FarmacoCreate: POST payload (deferred F3-S2 CRUD).
FarmacoResponse: GET response, all 18 columns (Q3=a par.11.D-S1.bis-cont-2)
                 for drop-in ApiRepository symmetry with LocalRepository.
"""
from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from pharmatimer_api.models.orario import (
    OrarioCreate,
    OrarioResponse,
    contrasto_col_tipo,
    valida_orari,
)

TipoFrequenza = Literal["intervallo", "fisso", "fisso_date"]
RelazionePasto = Literal[
    "prima", "durante", "dopo", "stomaco_pieno", "lontano", "indifferente"
]


class FarmacoBase(BaseModel):
    """Shared writable fields. Excludes id/utente_id/timestamps (server-managed)."""

    nome: str = Field(..., min_length=1, max_length=100)
    principio_attivo: str | None = Field(default=None, max_length=100)
    funzione: str | None = Field(default=None, max_length=200)
    tipo_frequenza: TipoFrequenza
    intervallo_ore: Decimal | None = None
    intervallo_minimo_ore: Decimal | None = None
    dosi_giornaliere: int = Field(..., ge=1)
    relazione_pasto: RelazionePasto
    dettaglio_pasto: str | None = Field(default=None, max_length=100)
    note: str | None = None
    data_inizio: date
    data_fine: date | None = None
    attivo: bool = True
    demo: bool = False

    @model_validator(mode="after")
    def _validate_frequenza_consistency(self) -> "FarmacoBase":
        """Enforce tipo_frequenza vs intervallo_ore/intervallo_minimo_ore (F3-S2 CP1).

        Rules (DDL v05_fisso_date.sql + Spec sez. 3.1 + F14 Blocco 2 par.22.148):
        - tipo_frequenza='fisso' OR 'fisso_date': intervallo_ore AND
          intervallo_minimo_ore MUST be None.
        - tipo_frequenza='intervallo': intervallo_ore MUST be set AND > 0.
        - dosi_giornaliere is always required (DDL NOT NULL); ge=1 enforced in Field().
        """
        if self.tipo_frequenza in ("fisso", "fisso_date"):
            if self.intervallo_ore is not None:
                raise ValueError(
                    "intervallo_ore deve essere NULL per "
                    "tipo_frequenza=fisso/fisso_date"
                )
            if self.intervallo_minimo_ore is not None:
                raise ValueError(
                    "intervallo_minimo_ore deve essere NULL per "
                    "tipo_frequenza=fisso/fisso_date"
                )
        else:
            if self.intervallo_ore is None or self.intervallo_ore <= 0:
                raise ValueError(
                    "intervallo_ore obbligatorio (>0) per tipo_frequenza=intervallo"
                )
        return self

    @model_validator(mode="after")
    def _validate_data_range(self) -> "FarmacoBase":
        """Enforce data_fine >= data_inizio when data_fine is not None (F3-S2 CP1)."""
        if self.data_fine is not None and self.data_fine < self.data_inizio:
            raise ValueError("data_fine deve essere >= data_inizio")
        return self


class FarmacoScheda(FarmacoBase):
    """A whole form in one request: the farmaco and its rows, all or nothing.

    Cause 4 of the phase 1, decision 3 of 2026-12-31. The three fields are
    optional: without them the request is the one of the app before them.
    SENTINEL_FO_SCHEDA
    """

    orari: list[OrarioCreate] | None = None
    # The form that sends: born when it opens, the same at every "Salva".
    invio_id: UUID | None = None
    # 1 at the first "Salva" of the form, then 2, 3: an old request that comes
    # late does not write over a newer one.
    invio_n: int | None = Field(default=None, ge=1)

    @model_validator(mode="after")
    def _validate_scheda(self) -> "FarmacoScheda":
        if (self.invio_id is None) != (self.invio_n is None):
            raise ValueError("invio_id e invio_n vanno insieme")
        if self.orari is None:
            if self.invio_id is not None:
                raise ValueError("invio_id vuole gli orari nella stessa richiesta")
            return self
        if not self.orari:
            raise ValueError("un farmaco ha almeno un orario")
        valida_orari(self.orari)
        motivo = contrasto_col_tipo(self.tipo_frequenza, self.orari)
        if motivo is not None:
            raise ValueError(motivo)
        return self


class FarmacoCreate(FarmacoScheda):
    """POST payload. utente_id injected server-side from token.

    Inherits validators from FarmacoBase (F3-S2 CP1).
    """


class FarmacoUpdate(FarmacoScheda):
    """PUT payload (full replace, RFC 7231). utente_id injected server-side.

    Inherits validators from FarmacoBase (F3-S2 CP1).
    """


class FarmacoResponse(FarmacoBase):
    """GET response payload. All 18 columns."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    utente_id: int
    created_at: datetime
    updated_at: datetime


class FarmacoSalvatoResponse(FarmacoResponse):
    """POST and PUT response. `orari` is there only when the request carried them:
    it is the proof, for the phone, that they were written with the farmaco.
    """

    orari: list[OrarioResponse] | None = None
