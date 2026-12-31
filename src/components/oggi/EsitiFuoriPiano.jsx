// ============================================================
// EsitiFuoriPiano -- the outcomes of the doses that left the plan (S2b:
// decisions 14 and 17, choice 7 A and text T5 A of 2026-12-26).
// SENTINEL_S2B_ESITI_FUORI_PIANO
// ------------------------------------------------------------
// A dose of a day before yesterday, or of a farmaco gone, is not in the plan
// any more; its outcome stays, at the top of Oggi, and never goes away by
// itself. Each one shows its facts and the doors S2a gives it:
//   - "in corso" and "da verificare": none, the reread decides;
//   - a presa "non registrata" or "rifiutata": "Registra", the three choices
//     (decision 17), registered on a plan of one entry built from the outcome
//     (actions.registraFuoriPiano); the clock starts from the tap;
//   - a presa refused because the Mini does not find the farmaco: "Ho letto",
//     on the person's tap only (choice 7 A), since no registration can go;
//   - an outcome that does not block its dose: "Ho letto", as in S2a.
// ============================================================

import { useState } from 'react';
import { useAppContext } from '../../state/AppContext.jsx';
import { useTheme } from '../../hooks/useTheme.js';
import { IconAlertCircle } from '../shared/Icons.jsx';
import { AltroModal } from './modals/AltroModal.jsx';
import { selectEsitiFuoriPiano } from '../../state/selectors.js';
import {
  ESITI,
  CAUSE,
  offreRegistraConOra,
  offreHoLetto,
} from '../../domain/esitoRegistrazione.js';
import {
  FUORI_PIANO_TITOLO,
  testoFattiFuoriPiano,
  testoEsitoRegistrazione,
  DA_REGISTRARE_AZIONE,
  AVVISO_CONFLITTO_AZIONE,
} from '../../utils/testi.js';

function oraDaIso(iso) {
  const m = typeof iso === 'string' ? /T(\d{2}:\d{2})/.exec(iso) : null;
  return m ? m[1] : null;
}

function dataDaIso(iso) {
  const m = typeof iso === 'string' ? /^(\d{4}-\d{2}-\d{2})T/.exec(iso) : null;
  return m ? m[1] : null;
}

/** True for a presa the Mini refused because it does not find the farmaco. */
function presaSenzaFarmaco(e) {
  return e.presa === true && e.esito === ESITI.RIFIUTATA && e.causa === CAUSE.ASSENTE;
}

/**
 * @param {{oggiStr: string, adesso?: () => Date}} props
 */
export default function EsitiFuoriPiano({ oggiStr, adesso = undefined }) {
  const { state, actions } = useAppContext();
  const { tokens: t } = useTheme();
  const [aperto, setAperto] = useState(null);

  const esiti = selectEsitiFuoriPiano(state);
  if (esiti.length === 0) return null;

  const farmacoDi = (id) => (state.farmaci || []).find((f) => f.id === id) ?? null;
  const nomeDi = (id) => {
    const f = farmacoDi(id);
    return f && typeof f.nome === 'string' && f.nome.trim() !== '' ? f.nome : 'Farmaco';
  };

  // What the sheet of the three choices shows: the dose as its outcome names it.
  const voceDaMostrare = (e) => ({
    key: e.chiave,
    dateStr: e.data,
    farmaco: farmacoDi(e.farmaco_id) ?? { id: e.farmaco_id, nome: nomeDi(e.farmaco_id), tipo_frequenza: 'fisso' },
    orario: { farmaco_id: e.farmaco_id, dose_numero: e.dose_numero },
    ora_prevista: e.ora_prevista ?? null,
    ora_ricalcolata: e.ora_ricalcolata ?? null,
    stato: 'prevista',
  });

  const inizialeDalTocco = (e) => {
    const dateStr = dataDaIso(e?.ora_tocco);
    const hhmm = oraDaIso(e?.ora_tocco);
    return dateStr && hhmm ? { dateStr, hhmm } : null;
  };

  return (
    <div className="my-3" data-testid="esiti-fuori-piano">
      <div
        className="text-xs font-bold uppercase tracking-wider mb-2 mt-3 px-1"
        style={{ color: t.textSecondary }}
      >
        {FUORI_PIANO_TITOLO}
      </div>
      {esiti.map((e) => {
        const testo = testoEsitoRegistrazione(e);
        const senzaFarmaco = presaSenzaFarmaco(e);
        const registra = offreRegistraConOra(e) && !senzaFarmaco;
        const hoLetto = offreHoLetto(e) || senzaFarmaco;
        return (
          <div
            key={e.chiave}
            className="p-3 rounded-xl mb-2"
            style={{ background: t.cardBg.in_attesa, border: `1px solid ${t.cardBorder.in_attesa}` }}
            data-testid="esito-fuori-piano"
          >
            <p className="text-sm font-semibold" style={{ color: t.textCard }} data-testid="esito-fuori-piano-fatti">
              {testoFattiFuoriPiano({ farmacoNome: nomeDi(e.farmaco_id), doseNumero: e.dose_numero, data: e.data }) ??
                nomeDi(e.farmaco_id)}
            </p>
            {testo && (
              <div className="flex items-start gap-1.5 mt-1">
                <IconAlertCircle color={t.amberTx} size={16} />
                <div className="min-w-0">
                  <p className="text-sm font-semibold" style={{ color: t.textPrimary }}>
                    {testo.etichetta}
                  </p>
                  {testo.riga && (
                    <p className="text-xs mt-0.5" style={{ color: t.textSecondary }}>
                      {testo.riga}
                    </p>
                  )}
                </div>
              </div>
            )}
            {(registra || hoLetto) && (
              <div className="flex gap-2 mt-2">
                {registra && (
                  <button
                    type="button"
                    onClick={(ev) => setAperto({ esito: e, triggerEl: ev.currentTarget })}
                    data-tocco="apre"
                    className="px-3 py-2 rounded-lg text-sm font-semibold"
                    style={{ background: t.blueBg, color: t.blueTx, border: `1px solid ${t.blueBd}` }}
                    data-testid="fuori-piano-registra"
                  >
                    {DA_REGISTRARE_AZIONE}
                  </button>
                )}
                {hoLetto && (
                  <button
                    type="button"
                    onClick={() => actions.hoLetto(e.chiave)}
                    className="px-3 py-2 rounded-lg text-sm font-medium"
                    style={{ background: t.grayBg, color: t.textSecondary }}
                    data-testid="fuori-piano-ho-letto"
                  >
                    {AVVISO_CONFLITTO_AZIONE}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
      {aperto && (
        <AltroModal
          entry={voceDaMostrare(aperto.esito)}
          todayStr={oggiStr}
          triggerRef={{ current: aperto.triggerEl }}
          iniziale={inizialeDalTocco(aperto.esito)}
          adesso={adesso}
          onSaltata={() => actions.registraFuoriPiano(aperto.esito.chiave, 'salta')}
          onSospesa={() => actions.registraFuoriPiano(aperto.esito.chiave, 'sospendi')}
          onSetTime={(_entry, scelta) => actions.registraFuoriPiano(aperto.esito.chiave, 'presa', scelta)}
          onClose={() => setAperto(null)}
        />
      )}
    </div>
  );
}
