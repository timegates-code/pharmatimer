// ============================================================
// useToccoRipetuto -- the taps that keep coming on the same point, at the
// edges of its three measures: 40 px, 2 seconds, 10 seconds (F1 3.4 of
// 2026-12-30, changes g and h). SENTINEL_RA_TOCCHI_SUITE
// ============================================================
// What they do on the cards and in the sheets is in OggiView.tocchi.test.jsx.
// Only Date is faked.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useToccoRipetuto, RAGGIO_PX, PAUSA_MS, ALTRA_DOSE_MS } from './useToccoRipetuto.js';

function Banco({ inCorso, arrivato }) {
  const { avviso, gestori } = useToccoRipetuto({ inCorso });
  const tasto = (nome, attributi = {}) => (
    <button type="button" onClick={() => arrivato(nome)} {...attributi}>{nome}</button>
  );
  const presa = { 'data-tocco': 'registra', 'data-tocco-presa': '' };
  return (
    <div {...gestori}>
      <p data-testid="avviso">{avviso ?? 'nessuno'}</p>
      <div data-entry-key="A">
        {tasto('presa A', presa)}
        {tasto('spunta A', { 'data-tocco': 'apre' })}
      </div>
      <div data-entry-key="B">{tasto('presa B', presa)}</div>
      {tasto('un altro tasto')}
      {/* The space around a sheet, and the sheet. */}
      <div
        data-testid="intorno" data-tocco="chiude" data-tocco-fuori="" data-tocco-dose="A"
        onClick={(e) => { if (e.target === e.currentTarget) arrivato('chiuso'); }}
      >
        <p>testo del foglio</p>
        {tasto('togli A', { 'data-tocco': 'registra' })}
      </div>
    </div>
  );
}

let arrivati;
function monta(inCorso = () => false) {
  const arrivato = (nome) => arrivati.push(nome);
  const utils = render(<Banco inCorso={inCorso} arrivato={arrivato} />);
  return { ridisegna: (nuovo) => utils.rerender(<Banco inCorso={nuovo} arrivato={arrivato} />) };
}
const tocca = (nome, x = 300, y = 300) => (
  fireEvent.click(typeof nome === 'string' ? screen.getByText(nome) : nome, { clientX: x, clientY: y, detail: 1 })
);
const avanti = (ms) => vi.setSystemTime(Date.now() + ms);
const avviso = () => screen.getByTestId('avviso').textContent;

beforeEach(() => {
  arrivati = [];
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-30T08:00:00'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('useToccoRipetuto', () => {
  it('le misure sono quelle di F1: 40 px, 2 secondi, 10 secondi', () => {
    expect([RAGGIO_PX, PAUSA_MS, ALTRA_DOSE_MS]).toEqual([40, 2000, 10000]);
  });

  it('entro la pausa i tocchi sullo stesso punto non arrivano, e ognuno la fa ripartire', () => {
    // SENTINEL_RA_PIN_CATENA
    monta();
    tocca('presa A');
    for (let i = 0; i < 3; i += 1) {
      avanti(1999);
      tocca('spunta A');
    }
    expect(arrivati).toEqual(['presa A']);
    avanti(2000);
    tocca('spunta A');
    expect(arrivati).toEqual(['presa A', 'spunta A']);
  });

  it('entro 40 px e lo stesso punto, oltre e un altro', () => {
    // SENTINEL_RA_PIN_ALTRO_PUNTO
    monta();
    tocca('presa A');
    tocca('spunta A', 340, 300);
    expect(arrivati).toEqual(['presa A']);
    tocca('spunta A', 341, 300);
    expect(arrivati).toEqual(['presa A', 'spunta A']);
  });

  it('con la registrazione in viaggio non arrivano nemmeno dopo la pausa', () => {
    // SENTINEL_RA_PIN_CATENA_IN_CORSO
    const { ridisegna } = monta((dose) => dose === 'A');
    tocca('presa A');
    avanti(5000);
    tocca('spunta A');
    expect(arrivati).toEqual(['presa A']);
    ridisegna(() => false);
    avanti(2000);
    tocca('spunta A');
    expect(arrivati).toEqual(['presa A', 'spunta A']);
  });

  it('la pausa riparte dalla fine della registrazione', () => {
    // SENTINEL_RA_PIN_PAUSA_DALLA_FINE -- "while it is on its way, and then
    // until two seconds pass with no tap" (F1 3.4).
    const { ridisegna } = monta((dose) => dose === 'A');
    tocca('presa A');
    ridisegna((dose) => dose === 'A');
    avanti(3000);
    ridisegna(() => false);
    avanti(1999);
    tocca('spunta A');
    expect(arrivati).toEqual(['presa A']);
    avanti(2000);
    tocca('spunta A');
    expect(arrivati).toEqual(['presa A', 'spunta A']);
  });

  it('ma non per la PRESA che ha gia avuto il suo avviso: quel tocco e voluto', () => {
    // SENTINEL_RA_PIN_AVVISATA_PASSA (M2)
    const { ridisegna } = monta((dose) => dose === 'A');
    tocca('presa A');
    ridisegna((dose) => dose === 'A');
    tocca('presa B');
    expect(avviso()).toBe('B');
    avanti(1900);
    ridisegna(() => false);
    avanti(100);
    tocca('presa B');
    expect(arrivati).toEqual(['presa A', 'presa B']);
  });

  it('la PRESA di un altra dose si scarta una volta fino a 10 secondi dalla fine della registrazione, e lo dice', () => {
    // SENTINEL_RA_PIN_DIECI_SECONDI
    const { ridisegna } = monta((dose) => dose === 'A');
    tocca('presa A');
    ridisegna((dose) => dose === 'A');
    avanti(8000);
    ridisegna(() => false);
    avanti(10_000);
    tocca('presa B');
    expect(arrivati).toEqual(['presa A']);
    expect(avviso()).toBe('B');
    avanti(2000);
    tocca('presa B');
    expect(arrivati).toEqual(['presa A', 'presa B']);
    expect(avviso()).toBe('nessuno');
  });

  it('oltre 10 secondi dalla fine si registra', () => {
    monta();
    tocca('presa A');
    avanti(10_001);
    tocca('presa B');
    expect(arrivati).toEqual(['presa A', 'presa B']);
    expect(avviso()).toBe('nessuno');
  });

  it('la regola dell altra dose vale dopo una registrazione, non dopo avere aperto o chiuso un foglio', () => {
    monta();
    tocca('spunta A');
    avanti(2000);
    tocca('presa B');
    expect(arrivati).toEqual(['spunta A', 'presa B']);
  });

  it('scorrere oltre 40 px o la rotella fanno cadere la regola; un dito che trema no', () => {
    // SENTINEL_RA_PIN_SCORSA
    const muovi = (a) => {
      fireEvent.touchStart(screen.getByText('presa B'), { touches: [{ clientX: 100, clientY: 100 }] });
      fireEvent.touchMove(screen.getByText('presa B'), { touches: [{ clientX: 100, clientY: a }] });
    };
    monta();
    tocca('presa A');
    muovi(140);
    tocca('presa B');
    expect(arrivati).toEqual(['presa A']);
    muovi(141);
    tocca('presa B');
    expect(arrivati).toEqual(['presa A', 'presa B']);
    fireEvent.wheel(screen.getByText('presa A'));
    tocca('presa A');
    expect(arrivati).toEqual(['presa A', 'presa B', 'presa A']);
  });

  it('l avviso resta coi tocchi scartati e con la lista che scorre; il tocco che passa lo toglie', () => {
    monta();
    tocca('presa A');
    tocca('presa B');
    tocca('spunta A');
    fireEvent.wheel(screen.getByText('presa A'));
    expect(avviso()).toBe('B');
    tocca('un altro tasto', 10, 10);
    expect(avviso()).toBe('nessuno');
  });

  it('il tocco intorno al foglio conta, quello sul testo del foglio no', () => {
    monta();
    tocca(screen.getByTestId('intorno'));
    tocca('presa B');
    expect(arrivati).toEqual(['chiuso']);
    expect(avviso()).toBe('B');
    avanti(2000);
    tocca('testo del foglio');
    tocca('presa B');
    expect(arrivati).toEqual(['chiuso', 'presa B']);
  });

  it('nel foglio la dose e la sua: dopo Togli la PRESA della stessa dose non e quella di un altra', () => {
    monta();
    tocca('togli A');
    avanti(2000);
    tocca('presa A');
    expect(arrivati).toEqual(['togli A', 'presa A']);
  });

  it('un tocco senza punto passa sempre, toglie l avviso e non lascia un punto', () => {
    monta();
    tocca('presa A');
    tocca('presa B');
    fireEvent.click(screen.getByText('presa B'));
    tocca('presa A');
    expect(arrivati).toEqual(['presa A', 'presa B', 'presa A']);
    expect(avviso()).toBe('nessuno');
  });
});
