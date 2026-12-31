// ============================================================
// RimasteSulTelefono -- the registrations left by the old queue (S2a:
// decision 11 of 2026-10-30, choice 4 A and points 2 A and 3 A of
// 2026-12-20).
// SENTINEL_S2A_RIMASTE_COMPONENTE
// ------------------------------------------------------------
// Nothing here leaves by itself. Each element shows its facts and two
// doors:
//   - "Invia adesso", only for the elements that ADD a registration
//     (presa, saltata, sospesa): the guardian rereads the dose first and
//     does not send it when the Mini holds it closed or changed it after;
//   - "Elimina", after a confirmation that names the consequence for a
//     presa. The dose of a presa then shows its outcome on its card, and
//     never goes back to "da prendere".
// The undos, ripristino and recupero have only "Elimina", and say why.
// ============================================================

import { useState } from 'react';
import { useAppContext } from '../../state/AppContext.jsx';
import { useTheme } from '../../hooks/useTheme.js';
import ConfirmModal from '../shared/ConfirmModal.jsx';
import { IconAlertCircle } from '../shared/Icons.jsx';
import {
  testoRimasta,
  testoEsitoRimasta,
  testoConfermaEliminaPresa,
  testoNonSiInvia,
  RIMASTE_INVIA,
  RIMASTE_ELIMINA,
  RIMASTE_CONFERMA_TITOLO,
} from '../../utils/testi.js';

const OP_INVIABILI = Object.freeze(['presa', 'salta', 'sospendi']);

function dueCifre(n) {
  return String(n).padStart(2, '0');
}

/** 'GG/MM' of a 'YYYY-MM-DD'. */
function giornoMese(data) {
  const m = typeof data === 'string' ? /^\d{4}-(\d{2})-(\d{2})$/.exec(data) : null;
  return m ? `${m[2]}/${m[1]}` : null;
}

/** 'HH:MM' of the time the element carries: the presa's, else the tap's. */
function oraDellElemento(el) {
  const riga = Array.isArray(el.logs) ? el.logs[0] : null;
  if (riga && riga.stato === 'presa' && typeof riga.ora_effettiva === 'string') {
    const m = /T(\d{2}):(\d{2})/.exec(riga.ora_effettiva);
    if (m) return `${m[1]}:${m[2]}`;
  }
  const ms = Date.parse(el.created_at);
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);
  return `${dueCifre(d.getHours())}:${dueCifre(d.getMinutes())}`;
}

function eUnaPresa(el) {
  const riga = Array.isArray(el.logs) ? el.logs[0] : null;
  return el.op === 'presa' && riga != null && riga.stato === 'presa';
}

export default function RimasteSulTelefono() {
  const { state, actions } = useAppContext();
  const { tokens: t } = useTheme();
  const [esiti, setEsiti] = useState({});
  const [inCorso, setInCorso] = useState(null);
  const [daEliminare, setDaEliminare] = useState(null);

  const rimaste = Array.isArray(state?.rimaste) ? state.rimaste : [];
  if (rimaste.length === 0) return null;

  const nomeDi = (id) => {
    const f = (state.farmaci || []).find((x) => x.id === id);
    return f && typeof f.nome === 'string' && f.nome.trim() !== '' ? f.nome : 'Farmaco';
  };

  async function invia(el) {
    setInCorso(el.id);
    try {
      const r = await actions.inviaRimasta(el.id);
      setEsiti((prima) => ({ ...prima, [el.id]: r }));
    } finally {
      setInCorso(null);
    }
  }

  async function elimina() {
    const el = daEliminare;
    setDaEliminare(null);
    if (el) await actions.eliminaRimasta(el.id);
  }

  const corpoConferma =
    daEliminare && eUnaPresa(daEliminare)
      ? testoConfermaEliminaPresa({
          oraLabel: oraDellElemento(daEliminare),
          dataLabel: giornoMese(daEliminare.data),
        })
      : null;

  return (
    <div
      className="my-3 p-3 rounded-xl"
      style={{ background: t.cardBg?.in_attesa, border: `1px solid ${t.amberTx}` }}
      data-testid="rimaste-sul-telefono"
    >
      {rimaste.map((el) => {
        const fatti =
          testoRimasta({
            farmacoNome: nomeDi(el.farmaco_id),
            doseNumero: el.dose_numero,
            dataLabel: giornoMese(el.data),
            op: el.op,
            oraLabel: oraDellElemento(el),
          }) ?? 'Registrazione rimasta sul telefono';
        const inviabile = OP_INVIABILI.includes(el.op);
        const esito = testoEsitoRimasta(esiti[el.id]);
        return (
          <div key={el.id} className="py-2" data-testid="rimasta">
            <div className="flex items-start gap-1.5">
              <IconAlertCircle color={t.amberTx} size={16} />
              <p className="text-sm" style={{ color: t.textPrimary }} data-testid="rimasta-fatti">
                {fatti}
              </p>
            </div>
            {!inviabile && (
              <p className="text-xs mt-1" style={{ color: t.textSecondary }} data-testid="rimasta-non-si-invia">
                {/* S2b, rilievo 5: the text names the gesture. */}
                {testoNonSiInvia(el.op)}
              </p>
            )}
            {esito && (
              <p className="text-xs mt-1" style={{ color: t.textSecondary }} data-testid="rimasta-esito">
                {esito}
              </p>
            )}
            <div className="flex gap-2 mt-2">
              {inviabile && (
                <button
                  type="button"
                  disabled={inCorso !== null}
                  onClick={() => invia(el)}
                  className="px-3 py-2 rounded-lg text-sm font-semibold"
                  style={{ background: t.blueBg, color: t.blueTx, border: `1px solid ${t.blueBd}` }}
                  data-testid="rimasta-invia"
                >
                  {RIMASTE_INVIA}
                </button>
              )}
              <button
                type="button"
                disabled={inCorso !== null}
                onClick={() => setDaEliminare(el)}
                data-tocco="apre"
                className="px-3 py-2 rounded-lg text-sm font-medium"
                style={{ background: t.grayBg, color: t.textSecondary }}
                data-testid="rimasta-elimina"
              >
                {RIMASTE_ELIMINA}
              </button>
            </div>
          </div>
        );
      })}
      <ConfirmModal
        open={daEliminare !== null}
        title={RIMASTE_CONFERMA_TITOLO}
        body={corpoConferma}
        confirmLabel={RIMASTE_ELIMINA}
        danger
        onConfirm={elimina}
        onCancel={() => setDaEliminare(null)}
      />
    </div>
  );
}
