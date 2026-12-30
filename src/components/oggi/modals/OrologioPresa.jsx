// ============================================================
// OrologioPresa -- the one clock of a presa (S2b: decisions 13, 18, 21 and
// 22; choice 6 A and the texts T4 of 2026-12-26).
// SENTINEL_S2B_OROLOGIO
// ------------------------------------------------------------
// Used by "L'ho presa alle..." of the sheet of Altro, inside and past T + n,
// by "Registra con l'ora", and by "Correggi a presa" from the sheet of the
// saltata. The rules:
//   - the days are "Ieri" and "Oggi" with their date, FIXED when the clock
//     opens: they register the date they carry, even if midnight passes while
//     the person chooses;
//   - the hour and the minutes are two lists drawn by the app. No native time
//     field: on iPhone it takes the current hour as soon as it opens
//     (WKDateTimeInputControl.mm), and an hour the phone set is not an hour
//     the person chose;
//   - NOTHING is chosen when the clock opens, except for a presa "non
//     registrata" (decision 13): it starts from the day and the hour of the
//     tap, chosen and visible, and they can be changed. When that day is
//     before yesterday, the clock offers it too, with its date;
//   - the confirmation lights up only with day, hour and minutes chosen, and
//     with an instant that is not in the future. It is checked again at the
//     tap of the confirmation.
// ============================================================

import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../../../hooks/useTheme.js';
import { addDays, wallToInstant } from '../../../utils/time.js';
import {
  OROLOGIO_DOMANDA,
  OROLOGIO_ORA,
  OROLOGIO_MINUTI,
  OROLOGIO_NON_SCELTA,
  OROLOGIO_INCOMPLETO,
  OROLOGIO_FUTURA,
  OROLOGIO_CONFERMA,
  OROLOGIO_INDIETRO,
  testoGiornoOrologio,
  testoSceltaOrologio,
} from '../../../utils/testi.js';

const ORE = Object.freeze(Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')));
const MINUTI = Object.freeze(Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0')));

/**
 * The days the clock offers, fixed at its opening.
 * @param {string} oggiStr 'YYYY-MM-DD'
 * @param {{dateStr: string}|null} iniziale
 */
function giorniDellOrologio(oggiStr, iniziale) {
  const ieri = addDays(oggiStr, -1);
  const giorni = [];
  if (iniziale && typeof iniziale.dateStr === 'string' && iniziale.dateStr < ieri) {
    giorni.push({ tipo: 'altro', dateStr: iniziale.dateStr });
  }
  giorni.push({ tipo: 'ieri', dateStr: ieri }, { tipo: 'oggi', dateStr: oggiStr });
  return giorni;
}

/** The prefilled values of a presa "non registrata", when they read. */
function partenza(iniziale, giorni) {
  const m = iniziale && typeof iniziale.hhmm === 'string' ? /^(\d{2}):(\d{2})$/.exec(iniziale.hhmm) : null;
  const giorno = iniziale && giorni.some((g) => g.dateStr === iniziale.dateStr) ? iniziale.dateStr : null;
  if (!m || giorno === null) return { giorno: null, ora: null, minuto: null };
  return { giorno, ora: m[1], minuto: m[2] };
}

/**
 * @param {{
 *   oggiStr: string,
 *   iniziale?: {dateStr: string, hhmm: string}|null,
 *   adesso?: () => Date,
 *   onConferma: (dateStr: string, hhmm: string) => void,
 *   onIndietro: () => void,
 * }} props
 */
export function OrologioPresa({ oggiStr, iniziale = null, adesso = () => new Date(), onConferma, onIndietro }) {
  const { tokens: t } = useTheme();
  const [giorni] = useState(() => giorniDellOrologio(oggiStr, iniziale));
  const [inizio] = useState(() => partenza(iniziale, giorni));
  const [giorno, setGiorno] = useState(inizio.giorno);
  const [ora, setOra] = useState(inizio.ora);
  const [minuto, setMinuto] = useState(inizio.minuto);

  const oraScelta = useRef(null);
  const minutoScelto = useRef(null);
  // A prefilled hour is brought into view: in a scrolling list it may not
  // show by itself.
  useEffect(() => {
    oraScelta.current?.scrollIntoView?.({ block: 'center' });
    minutoScelto.current?.scrollIntoView?.({ block: 'center' });
  }, []);

  const completo = giorno !== null && ora !== null && minuto !== null;
  const hhmm = completo ? `${ora}:${minuto}` : null;
  const futura = completo && wallToInstant(giorno, hhmm).getTime() > adesso().getTime();
  const tipoScelto = giorni.find((g) => g.dateStr === giorno)?.tipo ?? null;
  const riga = !completo
    ? OROLOGIO_INCOMPLETO
    : futura
      ? OROLOGIO_FUTURA
      : testoSceltaOrologio(tipoScelto, giorno, hhmm);

  function conferma() {
    if (!completo) return;
    // SENTINEL_S2B_ORA_FUTURA -- checked again at the tap, with the clock of
    // the tap: a future hour never leaves, whatever the last render showed
    // (a phone clock set back while the sheet was open).
    if (wallToInstant(giorno, hhmm).getTime() > adesso().getTime()) return;
    onConferma(giorno, hhmm);
  }

  const pulsante = (scelto) => ({
    background: scelto ? t.blue : t.grayBg,
    color: scelto ? '#FFF' : t.textPrimary,
    border: `1px solid ${scelto ? t.blue : t.tapBd}`,
  });

  return (
    <div data-testid="orologio-presa">
      <p className="text-sm font-semibold mb-2" style={{ color: t.textPrimary }}>
        {OROLOGIO_DOMANDA}
      </p>

      <div role="group" aria-label="Giorno" className="flex gap-2 mb-3">
        {giorni.map((g) => {
          const scelto = giorno === g.dateStr;
          return (
            <button
              key={g.dateStr}
              type="button"
              aria-pressed={scelto}
              onClick={() => setGiorno(g.dateStr)}
              className="flex-1 py-2 rounded-xl text-sm font-semibold"
              style={pulsante(scelto)}
            >
              {testoGiornoOrologio(g.tipo, g.dateStr)}
            </button>
          );
        })}
      </div>

      <div className="flex gap-3 mb-3">
        {[
          { etichetta: OROLOGIO_ORA, voci: ORE, valore: ora, scegli: setOra, rif: oraScelta },
          { etichetta: OROLOGIO_MINUTI, voci: MINUTI, valore: minuto, scegli: setMinuto, rif: minutoScelto },
        ].map((elenco) => (
          <div key={elenco.etichetta} className="flex-1">
            <p className="text-xs mb-1" style={{ color: t.textSecondary }}>
              {elenco.etichetta}: <span data-testid={`orologio-valore-${elenco.etichetta}`}>{elenco.valore ?? OROLOGIO_NON_SCELTA}</span>
            </p>
            <div
              role="group"
              aria-label={elenco.etichetta}
              className="grid grid-cols-4 gap-1 overflow-y-auto rounded-xl p-1"
              style={{ maxHeight: 168, background: t.grayBg }}
            >
              {elenco.voci.map((v) => {
                const scelto = elenco.valore === v;
                return (
                  <button
                    key={v}
                    ref={scelto ? elenco.rif : undefined}
                    type="button"
                    aria-pressed={scelto}
                    onClick={() => elenco.scegli(v)}
                    className="py-2 rounded-lg text-sm font-semibold"
                    style={{ ...pulsante(scelto), fontVariantNumeric: 'tabular-nums' }}
                  >
                    {v}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <p
        className="text-xs mb-3 text-center"
        style={{ color: futura ? t.warnTx : t.textSecondary }}
        data-testid="orologio-riga"
      >
        {riga}
      </p>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onIndietro}
          className="flex-1 py-3 rounded-xl text-sm font-medium transition-all active:scale-95"
          style={{ background: t.grayBg, color: t.textSecondary }}
        >
          {OROLOGIO_INDIETRO}
        </button>
        <button
          type="button"
          onClick={conferma}
          data-tocco="registra"
          disabled={!completo || futura}
          className="flex-1 py-3 rounded-xl text-sm font-semibold transition-all active:scale-95"
          style={{
            background: t.blue,
            color: '#FFF',
            opacity: !completo || futura ? 0.45 : 1,
          }}
        >
          {OROLOGIO_CONFERMA}
        </button>
      </div>
    </div>
  );
}

export default OrologioPresa;
