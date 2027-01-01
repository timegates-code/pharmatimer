// ============================================================
// FoglioOrariDiOggi -- the sheet "Da quando valgono gli orari nuovi", after a change of
// hours, or of profile (decision 7 of 2026-12-31, F1 section 5; its title, decision 4 of
// 2027-01-01). SENTINEL_FO_FOGLIO_ORARI
// ============================================================
// It says, farmaco by farmaco, only what from today on does not follow the new hours
// (domain/cambioOrario.js); when there is nothing to say it is not there. Mounted once
// in App.jsx, like the toast: a farmaco and a profile are saved from two tabs, and the
// sheet stays whatever the person opens.
//
// Only "Ho capito" closes it. The list scrolls, the button never does: a change of
// profile may touch many farmaci, and the button is in sight all the same (rule of the
// consultancy, 2026-12-31).

import { useId } from 'react';
import { useAppContext } from '../../state/AppContext.jsx';
import { useTheme } from '../../hooks/useTheme.js';
import { useModalA11y } from '../../hooks/useModalA11y.js';
import { fattiRigaCambio } from '../../utils/uiState.js';
import { FOGLIO_ORARI_CHIUDI, FOGLIO_ORARI_TITOLO, testoRigaCambio } from '../../utils/testi.js';

export default function FoglioOrariDiOggi() {
  const { state } = useAppContext();
  return state.avvisoOrari ? <Foglio avviso={state.avvisoOrari} /> : null;
}

function Foglio({ avviso }) {
  const { actions } = useAppContext();
  const { tokens: t } = useTheme();
  const titoloId = useId();
  const { containerRef, modalProps } = useModalA11y({ isOpen: true, labelId: titoloId, escapeDeactivates: false });

  return (
    // The room above is of the strip "modifica salvata", which comes with it (Toast.jsx).
    <div
      data-testid="foglio-orari"
      className="fixed inset-0 z-[60] flex items-center justify-center p-4"
      style={{ background: t.modalOverlay, paddingTop: 'calc(env(safe-area-inset-top, 0px) + 84px)' }}
    >
      <div
        ref={containerRef}
        {...modalProps}
        className="max-w-sm w-full rounded-xl p-5 shadow-lg"
        style={{
          background: t.modalBg, color: t.textPrimary, display: 'flex', flexDirection: 'column', maxHeight: '100%',
          fontSize: 16, lineHeight: 1.4,
        }}
      >
        <h2 id={titoloId} className="font-bold mb-3" style={{ fontSize: 20, flexShrink: 0 }}>
          {FOGLIO_ORARI_TITOLO}
        </h2>
        <div data-testid="foglio-orari-elenco" tabIndex={0} style={{ overflowY: 'auto', minHeight: 0 }}>
          {avviso.map(({ farmacoId, nome, giorno, righe }) => (
            <section key={farmacoId} className="mb-4">
              <h3 className="font-semibold mb-1">{nome}</h3>
              <ul>
                {righe.map((r) => {
                  const testo = testoRigaCambio(fattiRigaCambio(r, giorno));
                  return <li key={testo} className="mb-2">{testo}</li>;
                })}
              </ul>
            </section>
          ))}
        </div>
        <button
          type="button"
          onClick={() => actions.chiudiAvvisoOrari()}
          className="w-full rounded-xl font-semibold mt-3"
          style={{ minHeight: 56, fontSize: 16, flexShrink: 0, background: t.blue, color: '#fff' }}
        >
          {FOGLIO_ORARI_CHIUDI}
        </button>
      </div>
    </div>
  );
}
