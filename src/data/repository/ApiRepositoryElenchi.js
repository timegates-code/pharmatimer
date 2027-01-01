// ============================================================
// ApiRepositoryElenchi -- the lists of the Mini: the list asked for, or an error,
// never an empty one in its place (cause 6 of the phase 1, decision 1 of 2027-01-01).
// SENTINEL_QV_ELENCHI
// ------------------------------------------------------------
// It sits beside ApiRepository.js and not inside it: that file and apiClient.js stay
// locked (CLAUDE.md section 7). apiClient hands over an empty object for a 2xx whose
// content is missing, cut halfway or not JSON, and the four reads of ApiRepository made
// an empty list of it: no farmaci, no hours, no registration. SyncRepository then wrote
// that on the copy of the phone, and the calendar of the reminders went out empty.
//
// A Mini whose answer does not read is a Mini that does not answer, DB_UNAVAILABLE, and
// whoever reads already knows what to do with that: the copy of the phone, or "da
// verificare". Only these four reads change. Everything else is inherited and goes
// through them: getAllOrari, getFarmaco, getLogByData, and the methods that read before
// they write, which then write nothing.
//
// The 2xx of a registration is not read here: the Mini answers after its commit, so a
// registration is done even when its answer does not read (decision 2).
// ============================================================

import { ApiRepository } from "./ApiRepository.js";
import { apiClient } from "./apiClient.js";
import { RepositoryError } from "./RepositoryError.js";

async function elencoDalMini(path) {
  const elenco = await apiClient.get(path);
  if (Array.isArray(elenco)) return elenco;
  throw new RepositoryError({
    code: "DB_UNAVAILABLE",
    message: "La risposta del Mini non si legge",
  });
}

const registroDalMini = (farmacoId, da, a) =>
  elencoDalMini(`/api/farmaci/${farmacoId}/log?data_from=${da}&data_to=${a}`);

export class ApiRepositoryElenchi extends ApiRepository {
  async getFarmaci(_opts = {}) {
    const farmaci = await elencoDalMini("/api/farmaci");
    return farmaci.map((f) => this._fromApiFarmaco(f));
  }

  async getOrariByFarmaco(farmacoId) {
    return elencoDalMini(`/api/farmaci/${farmacoId}/orari`);
  }

  async getLogByRange(dataDa, dataA) {
    const farmaci = await this.getFarmaci();
    const registri = await Promise.all(farmaci.map((f) => registroDalMini(f.id, dataDa, dataA)));
    return registri.flat();
  }

  async getLogByFarmacoData(farmacoId, data) {
    return registroDalMini(farmacoId, data, data);
  }
}
