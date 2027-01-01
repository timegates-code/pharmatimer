// ============================================================
// Il foglio «Gli orari di oggi», dopo un cambio di orari o di profilo: decisione 7
// del 31/12/2026, F1 sezione 5, e la regola della consulenza sul tasto.
// SENTINEL_FO_PIN_FOGLIO_ORARI
// ============================================================
// Le righe, caso per caso, sono in domain/cambioOrario.test.js.

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderWithProvider } from '../../test/renderHelpers.jsx';
import FoglioOrariDiOggi from './FoglioOrariDiOggi.jsx';

const OGGI = '2027-01-13';
const resta = (dose, nuova) => ({
  tipo: 'resta', dose: { giorno: OGGI, ora: dose }, nuova: { giorno: OGGI, ora: nuova }, manca: false, dal: '2027-01-14',
});
const avviso = (quanti) => Array.from({ length: quanti }, (_x, i) => ({
  farmacoId: i + 1, nome: `Farmaco ${i + 1}`, giorno: OGGI, righe: [resta('20:00', '18:00')],
}));

function monta(avvisoOrari) {
  const chiudiAvvisoOrari = vi.fn();
  renderWithProvider(<FoglioOrariDiOggi />, { stateOverrides: { avvisoOrari }, actions: { chiudiAvvisoOrari } });
  return chiudiAvvisoOrari;
}

describe('il foglio «Gli orari di oggi»', () => {
  it('senza niente da dire non c e', () => {
    monta(null);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('dice il farmaco, e che cosa oggi non segue gli orari nuovi', () => {
    monta([{ ...avviso(1)[0], nome: 'Medrol 16mg', righe: [resta('14:00', '08:00'), resta('20:30', '14:30')] }]);
    const foglio = within(screen.getByRole('dialog', { name: 'Gli orari di oggi' }));
    expect(foglio.getByRole('heading', { name: 'Medrol 16mg' })).toBeInTheDocument();
    expect(foglio.getAllByRole('listitem').map((r) => r.textContent)).toEqual([
      'Oggi resta alle 14:00. Da domani alle 08:00.', 'Oggi resta alle 20:30. Da domani alle 14:30.',
    ]);
  });

  it('resta finche non si tocca «Ho capito»: ne Escape ne un tocco fuori lo chiudono', () => {
    const chiudi = monta(avviso(1));
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    fireEvent.click(screen.getByTestId('foglio-orari'));
    expect(chiudi).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Ho capito' }));
    expect(chiudi).toHaveBeenCalledTimes(1);
  });

  it('con molti farmaci scorre l elenco, e «Ho capito» resta sempre in vista', () => {
    monta(avviso(12));
    const foglio = screen.getByRole('dialog');
    const elenco = screen.getByTestId('foglio-orari-elenco');
    const tasto = screen.getByRole('button', { name: 'Ho capito' });
    // L'altezza del foglio sta nello schermo, solo l'elenco scorre, e il tasto ne e fuori.
    expect(foglio).toHaveStyle({ display: 'flex', flexDirection: 'column', maxHeight: '100%' });
    expect(foglio.style.overflowY).toBe('');
    expect(elenco).toHaveStyle({ overflowY: 'auto', minHeight: 0 });
    expect(elenco.contains(tasto)).toBe(false);
    expect(tasto).toHaveStyle({ minHeight: '56px', fontSize: '16px', flexShrink: 0 });
    // L'elenco che scorre si raggiunge anche da tastiera.
    expect(elenco).toHaveAttribute('tabindex', '0');
  });
});
