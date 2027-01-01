// ============================================================
// Il foglio «Da quando valgono gli orari nuovi», dopo un cambio di orari o di profilo:
// decisione 7 del 31/12/2026, F1 sezione 5, la regola della consulenza sul tasto, e il
// titolo e i giorni dopo oggi dell'1/1/2027.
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

describe('il foglio «Da quando valgono gli orari nuovi»', () => {
  it('senza niente da dire non c e', () => {
    monta(null);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('dice il farmaco, e che cosa oggi non segue gli orari nuovi', () => {
    monta([{ ...avviso(1)[0], nome: 'Medrol 16mg', righe: [resta('14:00', '08:00'), resta('20:30', '14:30')] }]);
    const foglio = within(screen.getByRole('dialog', { name: 'Da quando valgono gli orari nuovi' }));
    expect(foglio.getByRole('heading', { name: 'Medrol 16mg' })).toBeInTheDocument();
    expect(foglio.getAllByRole('listitem').map((r) => r.textContent)).toEqual([
      'Oggi resta alle 14:00. Da domani alle 08:00.', 'Oggi resta alle 20:30. Da domani alle 14:30.',
    ]);
  });

  it('di una dose dei giorni dopo dice il giorno, e da quando vale l ora nuova', () => {
    // SENTINEL_QV_PIN_TESTI_DOMANI
    const di = (giorno, ora, nuova, dal) => ({
      tipo: 'resta', dose: { giorno, ora }, nuova: { giorno, ora: nuova }, manca: dal !== null, dal,
    });
    monta([{ ...avviso(1)[0], righe: [
      di('2027-01-14', '16:30', '07:00', '2027-01-15'),
      di('2027-01-15', '08:00', '01:30', '2027-01-16'),
      di('2027-01-15', '22:00', '23:30', null),
      { tipo: 'aggiunta', dose: null, nuova: { giorno: '2027-01-15', ora: '00:00' }, manca: true, perche: 'vicina', vicina: '23:30', dal: '2027-01-16' },
      { tipo: 'aggiunta', dose: null, nuova: { giorno: '2027-01-14', ora: '16:30' }, manca: true, perche: 'vicina', vicina: '22:00', dal: null },
    ] }]);
    expect(screen.getAllByRole('listitem').map((r) => r.textContent)).toEqual([
      'Domani resta alle 16:30. Da venerdì 15 gennaio alle 07:00.',
      'Il 15 gennaio resta alle 08:00. Da sabato 16 gennaio alle 01:30.',
      "Il 15 gennaio c'è ancora quella delle 22:00.",
      'Quella delle 00:00 comincia sabato 16 gennaio: il 15 gennaio è troppo vicina a quella delle 23:30.',
      "Quella delle 16:30 domani non c'è: è troppo vicina a quella delle 22:00.",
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
