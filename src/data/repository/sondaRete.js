// ============================================================
// sondaRete -- the neutral external address of decision 1 (2026-11-12),
// chosen by decision 7 of 2026-12-20: the connectivity check of iOS.
// SENTINEL_S2A_SONDA
// ------------------------------------------------------------
// After a registration that failed and a reread of the Mini that did not
// answer, the probe tells the two causes apart: the Mini does not answer
// (the probe reaches the internet), or the phone seems without network
// (the probe fails too). It says NOTHING about the Mini.
//
// Why a PWA can reach it this way:
//   - mode 'no-cors': the server needs no CORS header; the response is
//     opaque and only resolve (the network reached it) or reject counts;
//   - credentials 'omit': no cookie is sent or stored;
//   - referrerPolicy 'no-referrer': the address of the Mini never leaves;
//   - cache 'no-store': no cached answer can fake the network.
// The page is HTTPS and so is the address: no mixed content. The service
// worker caches /icons/ only (vite.config.js), so it does not intercept it.
//
// NEVER rejects: true when the request reached a server within the wait,
// false on any failure, on the timeout, or when fetch does not exist.
// ============================================================

export const SONDA_URL = "https://captive.apple.com/hotspot-detect.html";

export const SONDA_OPZIONI = Object.freeze({
  mode: "no-cors",
  credentials: "omit",
  cache: "no-store",
  referrerPolicy: "no-referrer",
});

/**
 * @param {{attesaMs: number, url?: string, fetchImpl?: Function}} args
 * @returns {Promise<boolean>}
 */
export async function sondaRete({ attesaMs, url = SONDA_URL, fetchImpl } = {}) {
  const f = fetchImpl ?? (typeof fetch === "function" ? fetch : null);
  if (typeof f !== "function") return false;
  let timer = null;
  try {
    const scadenza = new Promise((risolvi) => {
      timer = setTimeout(() => risolvi(false), attesaMs);
    });
    const richiesta = Promise.resolve()
      .then(() => f(url, { ...SONDA_OPZIONI }))
      .then(
        () => true,
        () => false
      );
    return await Promise.race([richiesta, scadenza]);
  } catch {
    return false;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}
