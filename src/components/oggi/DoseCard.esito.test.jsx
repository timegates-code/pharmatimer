// ============================================================
// DoseCard -- the outcome of the registration (S2a).
// SENTINEL_S2A_DOSECARD_ESITO_SUITE
// ============================================================
// Pinned here (decision 1; choice 3 of 2026-12-20):
//   - "da verificare" is NOT "da prendere": no PRESA, no Altro;
//   - after "non registrata" of a presa the card offers only "Registra con
//     l'ora", with the time frozen at the tap;
//   - a dose the Mini holds closed shows the Mini, with "Ho letto";
//   - without an outcome the card is the one of always.

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProvider, buildTestPlan } from '../../test/renderHelpers.jsx';
import { DoseCard } from './DoseCard.jsx';

const [PREVISTA] = buildTestPlan();

function esito(extra = {}) {
  return {
    chiave: PREVISTA.key,
    farmaco_id: 1,
    data: PREVISTA.dateStr,
    dose_numero: 1,
    op: 'presa',
    presa: true,
    ora_tocco: `${PREVISTA.dateStr}T08:02:00`,
    ...extra,
  };
}

function monta(props) {
  return renderWithProvider(
    <DoseCard
      entry={PREVISTA}
      state="in_ritardo"
      onPresa={vi.fn()}
      onAltro={vi.fn()}
      {...props}
    />
  );
}

describe('DoseCard -- esito della registrazione', () => {
  it('senza esito: PRESA e Altro come sempre, e nessun blocco di esito', () => {
    monta({});
    expect(screen.getByLabelText('Registra dose presa')).toBeTruthy();
    expect(screen.getByLabelText('Altre opzioni')).toBeTruthy();
    expect(screen.queryByTestId('esito-registrazione')).toBeNull();
  });

  it('da verificare: niente PRESA, niente Altro, e la frase dello esito', () => {
    // SENTINEL_S2A_PIN_DA_VERIFICARE_NON_DA_PRENDERE
    // Un gesto che NON e una presa, di proposito: cosi a bloccare la card e
    // il solo "da verificare", e la prova lo isola dalla regola della
    // scelta 3, che blocca comunque una presa non registrata.
    monta({ esito: esito({ esito: 'da_verificare', causa: 'rete', op: 'salta', presa: false }) });
    expect(screen.queryByLabelText('Registra dose presa')).toBeNull();
    expect(screen.queryByLabelText('Altre opzioni')).toBeNull();
    expect(screen.getByTestId('esito-etichetta').textContent).toBe('Da verificare');
    expect(screen.queryByTestId('esito-registra-con-ora')).toBeNull();
  });

  it('non registrata di una presa: solo "Registra con l ora", con la ora del tocco', () => {
    // SENTINEL_S2A_PIN_REGISTRA_CON_ORA_CARD
    const onRegistraConOra = vi.fn();
    const e = esito({ esito: 'non_registrata', causa: 'offline' });
    monta({ esito: e, onRegistraConOra, onHoLetto: vi.fn() });
    expect(screen.queryByLabelText('Registra dose presa')).toBeNull();
    expect(screen.queryByTestId('esito-ho-letto')).toBeNull();
    fireEvent.click(screen.getByTestId('esito-registra-con-ora'));
    expect(onRegistraConOra).toHaveBeenCalledWith(PREVISTA, e, expect.anything());
  });

  it('non registrata di un gesto diverso dalla presa: la card resta da prendere, con Ho letto', () => {
    monta({ esito: esito({ esito: 'non_registrata', causa: 'offline', op: 'salta', presa: false }), onHoLetto: vi.fn() });
    expect(screen.getByLabelText('Registra dose presa')).toBeTruthy();
    expect(screen.getByTestId('esito-ho-letto')).toBeTruthy();
  });

  it('rifiutata perche il Mini la da gia presa: Ho letto, e la frase col suo orario', () => {
    const onHoLetto = vi.fn();
    monta({
      esito: esito({ esito: 'rifiutata', causa: 'chiusa', stato_mini: 'presa', ora_mini: `${PREVISTA.dateStr}T07:50:00` }),
      onHoLetto,
    });
    expect(screen.getByTestId('esito-riga').textContent).toBe('Per il Mini questa dose risulta già presa alle 07:50.');
    fireEvent.click(screen.getByTestId('esito-ho-letto'));
    expect(onHoLetto).toHaveBeenCalled();
  });

  it('in corso: la etichetta, e nessuna porta', () => {
    monta({ esito: esito({ esito: 'in_corso', causa: null }) });
    expect(screen.getByTestId('esito-etichetta').textContent).toBe('Registrazione in corso…');
    expect(screen.queryByLabelText('Registra dose presa')).toBeNull();
  });
});
