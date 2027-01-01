// ============================================================
// GuidaDate -- "Compilazione guidata": one day at a time for a farmaco by specific
// dates (UX-f, par.22.160). SENTINEL_FO_GUIDA_DATE
// ------------------------------------------------------------
// Decision 5 of 2026-12-31: each day goes in the list at "Va bene", and "Annulla", in
// every step that has a day half done, takes away only that one. The last question has
// none: "No, ho finito" closes, and there is nothing left to lose. The steps and their
// state are of FarmaciTab.jsx.
// ============================================================

const MISURA = { minHeight: 48, fontSize: 16 };

function Tasto({ principale = false, theme: t, ...props }) {
  return (
    <button
      type="button"
      className={`rounded-md border font-semibold px-3 disabled:opacity-50 ${principale ? 'w-full' : 'flex-1'}`}
      style={{
        ...MISURA,
        background: principale ? t.textPrimary : t.modalBg,
        color: principale ? t.modalBg : t.textPrimary,
        borderColor: principale ? t.textPrimary : t.tapBd,
      }}
      {...props}
    />
  );
}

/** The button that goes on, alone on its row; under it the ones that go back. */
function Passo({ domanda, avanti = 'Avanti', onAvanti, spento = false, indietro = 'Indietro', onIndietro, onAnnulla, theme, children }) {
  return (
    <>
      <p className="text-base font-semibold" style={{ color: theme.textPrimary }}>{domanda}</p>
      {children}
      <Tasto principale theme={theme} onClick={onAvanti} disabled={spento}>{avanti}</Tasto>
      <div className="flex gap-4">
        {onIndietro && <Tasto theme={theme} onClick={onIndietro}>{indietro}</Tasto>}
        <Tasto theme={theme} onClick={onAnnulla}>Annulla</Tasto>
      </div>
    </>
  );
}

/**
 * @param {{
 *   guida: {step: string, data: string, k: number, orari: string[], oraIdx: number},
 *   riepilogo: string|null,
 *   onPatch: (patch: object) => void, onOra: (ora: string) => void,
 *   onAvanti: () => void, onIndietro: () => void, onAnnulla: () => void,
 *   onVaBene: () => void, onAltroGiorno: () => void, onFine: () => void, theme: object,
 * }} props
 */
export default function GuidaDate({
  guida, riepilogo, onPatch, onOra, onAvanti, onIndietro, onAnnulla, onVaBene, onAltroGiorno, onFine, theme: t,
}) {
  const passo = { onAnnulla, theme: t };
  const campo = {
    className: 'rounded px-3 border tabular-nums',
    style: { ...MISURA, background: t.modalBg, color: t.textPrimary, borderColor: t.tapBd },
  };
  const conta = (nome, segno, k) => (
    <button
      type="button"
      aria-label={nome}
      onClick={() => onPatch({ k })}
      className="flex items-center justify-center text-xl rounded-md border"
      style={{ minHeight: 48, minWidth: 48, background: t.modalBg, color: t.textPrimary, borderColor: t.tapBd }}
    >
      {segno}
    </button>
  );
  const ora = guida.orari[guida.oraIdx] || '';

  return (
    <div
      data-testid="occorrenze-wizard"
      role="group"
      aria-label="Compilazione guidata"
      className="rounded-md border p-4 flex flex-col gap-4"
      style={{ background: t.modalBg, borderColor: t.textPrimary }}
    >
      {guida.step === 'data' && (
        <Passo {...passo} domanda="In quale giorno lo prende?" onAvanti={onAvanti} spento={!guida.data}>
          <input type="date" aria-label="Giorno" value={guida.data} onChange={(e) => onPatch({ data: e.target.value })} {...campo} />
        </Passo>
      )}

      {guida.step === 'quante' && (
        <Passo {...passo} domanda="Quante volte lo prende quel giorno?" onAvanti={onAvanti} onIndietro={onIndietro}>
          <div className="flex items-center gap-4">
            {conta('Diminuisci', '-', Math.max(1, guida.k - 1))}
            <span data-testid="wizard-k-value" className="text-xl font-semibold tabular-nums" style={{ color: t.textPrimary }}>
              {guida.k}
            </span>
            {conta('Aumenta', '+', guida.k + 1)}
          </div>
        </Passo>
      )}

      {guida.step === 'orari' && (
        <Passo
          {...passo}
          domanda={`A che ora? (orario ${guida.oraIdx + 1} di ${guida.k})`}
          onAvanti={onAvanti}
          spento={!ora}
          onIndietro={onIndietro}
        >
          <input type="time" aria-label="Orario" value={ora} onChange={(e) => onOra(e.target.value)} {...campo} />
        </Passo>
      )}

      {guida.step === 'riepilogo' && (
        <Passo
          {...passo}
          domanda={riepilogo}
          avanti="Va bene"
          onAvanti={onVaBene}
          indietro="Correggi"
          onIndietro={onIndietro}
        />
      )}

      {guida.step === 'altra' && (
        <>
          <p className="text-base font-semibold" style={{ color: t.textPrimary }}>Aggiungere un altro giorno?</p>
          <Tasto principale theme={t} onClick={onAltroGiorno}>Sì, aggiungi</Tasto>
          <div className="flex"><Tasto theme={t} onClick={onFine}>No, ho finito</Tasto></div>
        </>
      )}
    </div>
  );
}
