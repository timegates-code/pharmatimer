// ============================================================
// OrarioRow -- single dose timing row.
// Extracted from FarmaciTab.jsx (deferito 45, par.22.198-undecies):
// mechanical refactor, behavior-invariant. One component per file
// as per project rules.
// ------------------------------------------------------------
// Decision 4 of 2026-12-31: a row can have no hour yet ("Scegli"), and an hour that is
// cleared is missing, never 00:00 (domain/schedaFarmaco.js). SENTINEL_FO_RIGA_SENZA_ORA
// ============================================================

// ANCORA_OPTIONS, minutesToHHMM and hhmmToMinutes migrate here as
// module-private symbols (sole consumer measured: this component).

const ANCORA_OPTIONS = [
  { value: 'sveglia',   label: 'Sveglia' },
  { value: 'colazione', label: 'Colazione' },
  { value: 'pranzo',    label: 'Pranzo' },
  { value: 'cena',      label: 'Cena' },
  { value: 'sonno',     label: 'Sonno' },
  { value: 'assoluto',  label: 'Orario assoluto' },
];

const MISURA = { minHeight: 48, fontSize: 16 };

function minutesToHHMM(min) {
  if (min === '') return '';
  const m = ((Number(min) || 0) % 1440 + 1440) % 1440;
  const h = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return `${h}:${mm}`;
}

function hhmmToMinutes(hhmm) {
  if (typeof hhmm !== 'string' || !/^\d{2}:\d{2}$/.test(hhmm)) return '';
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export default function OrarioRow({
  index,
  orario,
  oraPreview,
  onChange,
  theme: t,
  // P15-B (P6, DEV-2 s.6.255): in intervallo esteso l ancora-pasto e
  // ammessa ma l offset e fisso a 0 e non editabile. Default false: i
  // consumer che non lo passano conservano il comportamento odierno.
  offsetLocked = false,
}) {
  const ancoraId = `orario-ancora-${index}`;
  const offsetId = `orario-offset-${index}`;
  const descrId  = `orario-descr-${index}`;
  const { ancora_riferimento: ancora } = orario;
  const campo = {
    className: 'rounded px-2 border tabular-nums',
    style: { ...MISURA, background: t.modalBg, color: t.textPrimary, borderColor: t.tapBd },
  };
  const etichetta = { className: 'text-base font-medium', style: { color: t.textPrimary } };

  return (
    <div
      data-testid={`orario-row-${index}`}
      className="rounded border p-3 flex flex-col gap-2"
      style={{ background: t.modalBg, borderColor: t.tapBd }}
    >
      <div className="flex items-center justify-between">
        <span className="text-base font-semibold" style={{ color: t.textSecondary }}>
          Dose {index + 1}
        </span>
        {oraPreview && (
          <span
            className="text-base font-mono tabular-nums"
            style={{ color: t.textPrimary }}
          >
            {oraPreview}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-1">
          {/* B20 par.22.198-ter (D7): 'Ancora' era gergo ambiguo per
              utenti anziani. SENTINEL_PAR_22_198_TER_B20 */}
          <label htmlFor={ancoraId} {...etichetta}>Rispetto a</label>
          <select
            id={ancoraId}
            value={ancora}
            onChange={(e) => onChange('ancora_riferimento', e.target.value)}
            {...campo}
          >
            {ancora === '' && <option value="" disabled>Scegli</option>}
            {ANCORA_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>

        {/* P3 par.22.198-ter: con ancora=assoluto l'offset (minuti da
            mezzanotte) si edita come input time — elderly-friendly.
            SENTINEL_PAR_22_198_TER_P3_ROW */}
        {ancora === 'assoluto' && (
          <div className="flex flex-col gap-1">
            <label htmlFor={offsetId} {...etichetta}>Orario</label>
            <input
              id={offsetId}
              type="time"
              value={minutesToHHMM(orario.offset_minuti)}
              onChange={(e) => onChange('offset_minuti', hhmmToMinutes(e.target.value))}
              {...campo}
            />
          </div>
        )}
        {/* P15-B (P6). SENTINEL_P15B_OFFSET_LOCKED */}
        {ancora !== 'assoluto' && ancora !== '' && (offsetLocked ? (
          <div className="flex flex-col justify-end gap-1">
            <p
              data-testid={`orario-offset-locked-${index}`}
              className="rounded px-2 py-1.5 border text-xs"
              style={{
                background: t.modalBg,
                color: t.textSecondary,
                borderColor: t.tapBd,
              }}
            >
              Offset fisso a 0 per intervalli oltre le 24 ore.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <label htmlFor={offsetId} {...etichetta}>Offset (min)</label>
            <input
              id={offsetId}
              type="number"
              value={orario.offset_minuti}
              onChange={(e) => onChange('offset_minuti', e.target.value)}
              {...campo}
            />
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={descrId} {...etichetta}>Descrizione (opz.)</label>
        <input
          id={descrId}
          type="text"
          value={orario.descrizione_momento || ''}
          onChange={(e) => onChange('descrizione_momento', e.target.value)}
          {...campo}
        />
      </div>
    </div>
  );
}
