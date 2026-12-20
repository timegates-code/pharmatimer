// ============================================================
// IndicatoreCoda -- pins. S2a: the left registrations and the Mini that
// does not answer, never "si inviano da sole".
// SENTINEL_S2A_INDICATORE_TEST
// ------------------------------------------------------------
// Mocking strategy of the seat next door, ErrorSurface.test.jsx: `vi.mock`
// replaces AppContext and useTheme at module-resolution time, and
// `mockState` is a let-binding the mocked hook closes over.
//
// `testi.js` is NOT mocked, on purpose: the phrases are imported and
// asserted by IDENTITY, so a copy edit either propagates or breaks these
// pins -- it can never drift silently between copy and surface.
// ============================================================

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import IndicatoreCoda, { contaRimaste } from './IndicatoreCoda.jsx';
import { INDICATORE_RIMASTE_RIGA } from '../../utils/testi.js';

let mockState = { coda: null };

vi.mock('../../state/AppContext.jsx', () => ({
  useAppContext: () => ({ state: mockState }),
}));

vi.mock('../../hooks/useTheme.js', () => ({
  useTheme: () => ({
    tokens: {
      textPrimary: '#1C1917',
      textSecondary: '#57534E',
      amberTx: '#92400E',
    },
    mode: 'light',
  }),
}));

function montaCon(stato) {
  mockState = stato;
  return render(<IndicatoreCoda />);
}

beforeEach(() => {
  mockState = { coda: null };
});

afterEach(() => {
  cleanup();
});

describe('contaRimaste -- coda misurata o ignota', () => {
  it('coda null o undefined: NON ANCORA NOTO, non zero', () => {
    expect(contaRimaste(null)).toBeNull();
    expect(contaRimaste(undefined)).toBeNull();
  });

  it('pending e parked si sommano: nessuno dei due parte da solo', () => {
    expect(contaRimaste({ pending: 2, parked: 1 })).toBe(3);
    expect(contaRimaste({ pending: 0, parked: 0 })).toBe(0);
  });

  it('conteggi non interi degradano a zero invece di sollevare', () => {
    expect(contaRimaste({ pending: 'x', parked: 1.5 })).toBe(0);
  });
});

describe('IndicatoreCoda -- S2a', () => {
  it('niente rimaste e Mini che risponde: non rende NULLA (non esiste piu "Tutto inviato")', () => {
    // SENTINEL_S2A_PIN_NIENTE_TUTTO_INVIATO
    const { container } = montaCon({ coda: { pending: 0, parked: 0 }, senzaCollegamento: false });
    expect(container.querySelector('[data-testid="indicatore-coda"]')).toBeNull();
  });

  it('rimaste: etichetta col conteggio e la riga che dice che NON partono da sole', () => {
    montaCon({ coda: { pending: 1, parked: 1 }, senzaCollegamento: false });
    expect(screen.getByTestId('indicatore-coda-etichetta').textContent).toBe(
      'Rimaste sul telefono: 2 registrazioni'
    );
    const righe = screen.getAllByTestId('indicatore-coda-rassicurazione').map((n) => n.textContent);
    expect(righe).toEqual([INDICATORE_RIMASTE_RIGA]);
  });

  it('accordo di numero: una sola non dice "1 registrazioni"', () => {
    montaCon({ coda: { pending: 1, parked: 0 } });
    expect(screen.getByTestId('indicatore-coda-etichetta').textContent).toBe(
      'Rimaste sul telefono: 1 registrazione'
    );
  });

  it('Mini che non risponde: lo dice con la ora della ultima risposta', () => {
    const ultima = new Date(2026, 11, 20, 18, 7).getTime();
    montaCon({ coda: { pending: 0, parked: 0 }, senzaCollegamento: true, ultimaRisposta: ultima });
    expect(screen.getByTestId('indicatore-coda-etichetta').textContent).toBe(
      'Il Mini non risponde, ultima risposta alle 18:07.'
    );
  });

  it('rimaste e Mini insieme: le rimaste restano in testa, il Mini viene dopo', () => {
    montaCon({ coda: { pending: 0, parked: 3 }, senzaCollegamento: true, ultimaRisposta: null });
    expect(screen.getByTestId('indicatore-coda-etichetta').textContent).toBe(
      'Rimaste sul telefono: 3 registrazioni'
    );
    const righe = screen.getAllByTestId('indicatore-coda-rassicurazione').map((n) => n.textContent);
    expect(righe).toEqual([INDICATORE_RIMASTE_RIGA, 'Il Mini non risponde.']);
  });

  it('latch null: NON ANCORA MISURATO, non dice nulla del Mini', () => {
    const { container } = montaCon({ coda: { pending: 0, parked: 0 }, senzaCollegamento: null });
    expect(container.querySelector('[data-testid="indicatore-coda"]')).toBeNull();
  });

  it('nessuna frase dice che si inviano da sole', () => {
    montaCon({ coda: { pending: 4, parked: 0 }, senzaCollegamento: true });
    expect(document.body.textContent).not.toMatch(/inviano da sole|al sicuro sul telefono/);
  });

  it('sempre icona PIU testo, e area di tocco spenta: niente bottone, niente aria-live', () => {
    const { container } = montaCon({ coda: { pending: 1, parked: 0 } });
    const radice = container.querySelector('[data-testid="indicatore-coda"]');
    expect(radice.querySelector('svg')).not.toBeNull();
    expect(radice.querySelector('button')).toBeNull();
    expect(radice.querySelector('[aria-live]')).toBeNull();
  });
});
