// ============================================================
// sondaRete -- the neutral external address of decision 7 (2026-12-20).
// SENTINEL_S2A_SONDA_SUITE
// ============================================================

import { describe, it, expect, vi, afterEach } from 'vitest';
import { sondaRete, SONDA_URL, SONDA_OPZIONI } from './sondaRete.js';

afterEach(() => {
  vi.useRealTimers();
});

describe('sondaRete', () => {
  it('chiede il controllo di connessione di iOS, in HTTPS, senza cookie e senza referrer', async () => {
    // SENTINEL_S2A_PIN_SONDA_FORMA
    const f = vi.fn().mockResolvedValue({ type: 'opaque' });
    await sondaRete({ attesaMs: 5000, fetchImpl: f });
    expect(SONDA_URL).toBe('https://captive.apple.com/hotspot-detect.html');
    expect(f).toHaveBeenCalledWith(SONDA_URL, {
      mode: 'no-cors',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
    expect(SONDA_OPZIONI.credentials).toBe('omit');
  });

  it('risposta (anche opaca): true; rifiuto: false', async () => {
    await expect(sondaRete({ attesaMs: 5000, fetchImpl: vi.fn().mockResolvedValue({}) })).resolves.toBe(true);
    await expect(
      sondaRete({ attesaMs: 5000, fetchImpl: vi.fn().mockRejectedValue(new TypeError('rete')) })
    ).resolves.toBe(false);
  });

  it('una richiesta che non risponde: false allo scadere, mai un rifiuto', async () => {
    vi.useFakeTimers();
    const p = sondaRete({ attesaMs: 5000, fetchImpl: () => new Promise(() => {}) });
    await vi.advanceTimersByTimeAsync(5000);
    await expect(p).resolves.toBe(false);
  });

  it('una fetch che lancia subito o che non esiste: false', async () => {
    await expect(
      sondaRete({ attesaMs: 5000, fetchImpl: () => { throw new Error('x'); } })
    ).resolves.toBe(false);
  });
});
