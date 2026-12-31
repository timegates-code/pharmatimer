// ============================================================
// useToccoRipetuto -- the taps that keep coming on the same point (cause 3 of
// the phase 1; F1 3.4 of 2026-12-30 with the changes g and h).
// SENTINEL_RA_TOCCHI
// ------------------------------------------------------------
// Whoever taps PRESA twice, for a tremor or to be sure, must never undo the
// presa nor register another dose with the second tap. The view puts the
// handlers of this hook around itself, and they see every tap BEFORE its button
// does. The buttons that count carry `data-tocco`:
//   'registra'  registers a dose: PRESA, the confirmation of the clock, the two
//               other choices of Altro, "Togli la registrazione";
//   'apre'      opens a sheet, a clock or a window from which a second tap on
//               the same point could register a dose, or delete one;
//   'chiude'    closes it.
// The dose is the nearest `data-tocco-dose`, or the card's `data-entry-key`.
//
// The rules, after a tap on one of them:
//   1. the other taps within RAGGIO_PX do nothing while that registration is on
//      its way, and then until PAUSA_MS pass with no tap;
//   2. a tap on the PRESA of ANOTHER dose, come under the finger because the
//      list moved, is set aside the first time, up to ALTRA_DOSE_MS from the
//      end of the registration, and its card says so (`avviso`). The next one,
//      after the pause, registers it: at that point it is meant;
//   3. both fall when the person scrolls the list or taps elsewhere.
//
// A PRESA set aside always leaves its notice: no tap on PRESA is lost in
// silence (M2). The notice stays until the person taps again: scrolling does not
// count, and neither do the taps of rule 1.
//
// A tap without a point -- the keyboard, a script -- is never a repeated one.
// ============================================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export const RAGGIO_PX = 40;
export const PAUSA_MS = 2_000;
export const ALTRA_DOSE_MS = 10_000;

const distanza = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** The point of a tap, or null when the event has none (keyboard, script). */
function puntoDi(e) {
  const senzaPunto = e.clientX === 0 && e.clientY === 0;
  return senzaPunto || !Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)
    ? null
    : { x: e.clientX, y: e.clientY };
}

function puntoDelTocco(e) {
  const t = e.touches?.[0];
  return t ? { x: t.clientX, y: t.clientY } : null;
}

/** What was tapped: the kind of the button, its dose, whether it is a PRESA. */
function toccato(e) {
  const el = e.target?.closest?.('[data-tocco]') ?? null;
  // The space around a sheet closes it only when tapped itself.
  const vale = el !== null && !(el.hasAttribute('data-tocco-fuori') && e.target !== el);
  if (!vale) return { tipo: null, dose: null, presa: false };
  const conDose = el.closest('[data-tocco-dose]') ?? el.closest('[data-entry-key]');
  return {
    tipo: el.getAttribute('data-tocco'),
    dose: conDose?.getAttribute('data-tocco-dose') ?? conDose?.getAttribute('data-entry-key') ?? null,
    presa: el.hasAttribute('data-tocco-presa'),
  };
}

/**
 * @param {{inCorso: (dose: string) => boolean}} opzioni
 *   inCorso: true while the registration of that dose is on its way
 * @returns {{avviso: string|null, gestori: object}}
 *   avviso: the dose whose PRESA was set aside; gestori: the handlers for the
 *   element that holds the view and its sheets
 */
export function useToccoRipetuto({ inCorso }) {
  const [avviso, setAvviso] = useState(null);
  // The last tap that counts: its point, its dose, the time of the last tap on
  // that point, the end of its registration, the PRESA it already set aside.
  const ancora = useRef(null);
  const partenza = useRef(null);
  const ultimoInCorso = useRef(inCorso);
  ultimoInCorso.current = inCorso;

  // The end of a registration, seen when its outcome stops being "in corso".
  useEffect(() => {
    const a = ancora.current;
    if (!a || a.tipo !== 'registra') return;
    const inViaggio = inCorso(a.dose);
    if (a.inViaggio && !inViaggio) a.fine = Date.now();
    a.inViaggio = inViaggio;
  });

  const onClickCapture = useCallback((e) => {
    const punto = puntoDi(e);
    if (punto === null) {
      setAvviso(null);
      ancora.current = null;
      return;
    }
    const adesso = Date.now();
    const { tipo, dose, presa } = toccato(e);
    const a = ancora.current;

    if (a !== null && distanza(a, punto) <= RAGGIO_PX) {
      const inViaggio = a.tipo === 'registra' && ultimoInCorso.current(a.dose);
      // After its notice, and the pause, a tap on that PRESA is meant: it goes
      // through even with the first registration still on its way.
      const giaAvvisata = presa && dose === a.avvisata;
      // SENTINEL_RA_CATENA -- rule 1. The pause starts again at the end of the
      // registration, but not for the PRESA that had its notice.
      const pausaDa = giaAvvisata ? a.ultimo : Math.max(a.ultimo, a.fine);
      const catena = adesso - pausaDa < PAUSA_MS || (inViaggio && !giaAvvisata);
      // SENTINEL_RA_ALTRA_DOSE -- rule 2.
      const altraDose =
        presa && a.tipo === 'registra' && dose !== a.dose && !giaAvvisata && adesso - a.fine <= ALTRA_DOSE_MS;
      if (catena || altraDose) {
        e.preventDefault();
        e.stopPropagation();
        a.ultimo = adesso;
        if (presa) {
          a.avvisata = dose;
          setAvviso(dose);
        }
        return;
      }
    }

    // SENTINEL_RA_TOCCO_NUOVO -- elsewhere, or after the pause: this tap goes
    // through, and it is the one the next are measured on.
    setAvviso(null);
    ancora.current = tipo === null
      ? null
      : { x: punto.x, y: punto.y, tipo, dose, ultimo: adesso, fine: adesso, inViaggio: false, avvisata: null };
  }, []);

  const onTouchStartCapture = useCallback((e) => {
    partenza.current = puntoDelTocco(e);
  }, []);

  // SENTINEL_RA_SCORSA -- the list moved by the person, not by the app: within
  // RAGGIO_PX it is a trembling finger, beyond it a scroll.
  const onTouchMoveCapture = useCallback((e) => {
    const punto = puntoDelTocco(e);
    if (punto && partenza.current && distanza(partenza.current, punto) > RAGGIO_PX) ancora.current = null;
  }, []);

  const onWheelCapture = useCallback(() => {
    ancora.current = null;
  }, []);

  const gestori = useMemo(
    () => ({ onClickCapture, onTouchStartCapture, onTouchMoveCapture, onWheelCapture }),
    [onClickCapture, onTouchStartCapture, onTouchMoveCapture, onWheelCapture]
  );
  return { avviso, gestori };
}
