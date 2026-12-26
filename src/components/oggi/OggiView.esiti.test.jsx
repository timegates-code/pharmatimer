// ============================================================
// OggiView -- "Registra con l'ora" (S2a, choice 3 A of 2026-12-20; decision
// 13), redone through the road of "Correggi a presa" (S2b, answer to F1 of
// 2026-12-26).
// SENTINEL_S2A_OGGI_ESITI_SUITE
// ============================================================
// After "non registrata" of a presa the card opens the clock on the day and
// the time frozen at the tap, both chosen and visible; the new gesture
// registers that day (M3). The hour is pinned with simulatedNow: past T + n
// the same dose would be "da registrare", with its three choices.

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderWithProvider, buildTestPlan } from '../../test/renderHelpers.jsx';
import OggiView from './OggiView.jsx';

function oggiStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function esitoPresa(chiave, data, extra = {}) {
  return {
    chiave,
    farmaco_id: 1,
    data,
    dose_numero: 1,
    esito: 'non_registrata',
    causa: 'offline',
    op: 'presa',
    presa: true,
    ora_tocco: `${data}T08:02:00`,
    inviata_ms: null,
    bersaglio: { stato: 'presa' },
    ...extra,
  };
}

describe('OggiView -- Registra con l ora', () => {
  it('apre lo orologio sulla ora del tocco e registra nel GIORNO del tocco', () => {
    // SENTINEL_S2A_PIN_GIORNO_DEL_TOCCO
    const oggi = oggiStr();
    const plan = buildTestPlan({ dateStr: oggi });
    const [prevista] = plan;
    const giornoDelTocco = '2026-01-02';
    const correggiAPresa = vi.fn().mockResolvedValue({ ok: true });
    renderWithProvider(<OggiView />, {
      stateOverrides: {
        plan,
        farmaci: [prevista.farmaco],
        profiloAttivo: { id: 1, nome_profilo: 'Test' },
        lastBuiltForDay: oggi,
        simulatedNow: '07:30',
        esiti: {
          [prevista.key]: esitoPresa(prevista.key, oggi, { ora_tocco: `${giornoDelTocco}T08:02:00` }),
        },
      },
      actions: { correggiAPresa },
    });

    fireEvent.click(screen.getByTestId('esito-registra-con-ora'));
    // Decision 13: the day of the tap, before yesterday, is offered with its
    // date, and it is chosen with the hour of the tap.
    const giorni = within(screen.getByRole('group', { name: 'Giorno' })).getAllByRole('button');
    expect(giorni[0]).toHaveTextContent('02/01');
    expect(giorni[0]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('orologio-valore-Ora')).toHaveTextContent('08');
    expect(screen.getByTestId('orologio-valore-Minuti')).toHaveTextContent('02');
    expect(screen.getByTestId('orologio-riga')).toHaveTextContent('Presa il 02/01 alle 08:02.');
    fireEvent.click(screen.getByText('Registra assunzione'));

    expect(correggiAPresa).toHaveBeenCalledWith(prevista.key, {
      dataEffettiva: giornoDelTocco,
      oraEffettiva: '08:02',
    });
  });

  it('Correggi a presa non riuscita con la dose ancora saltata: la card lo dice, e la si rifa dalla stessa strada', () => {
    // SENTINEL_S2B_PIN_CORREGGI_RIFATTA -- the answer to F1 of 2026-12-26.
    const oggi = oggiStr();
    const plan = buildTestPlan({ dateStr: oggi });
    const saltata = { ...plan[0], stato: 'saltata' };
    const correggiAPresa = vi.fn().mockResolvedValue({ ok: true });
    const presa = vi.fn().mockResolvedValue({ ok: true });
    renderWithProvider(<OggiView />, {
      stateOverrides: {
        plan: [saltata, plan[1], plan[2]],
        farmaci: [saltata.farmaco],
        profiloAttivo: { id: 1, nome_profilo: 'Test' },
        lastBuiltForDay: oggi,
        simulatedNow: '07:30',
        esiti: {
          [saltata.key]: esitoPresa(saltata.key, oggi, { causa: 'non_partita', ora_tocco: `${oggi}T07:10:00` }),
        },
      },
      actions: { correggiAPresa, presa },
    });

    const card = document.querySelector(`[data-entry-key="${saltata.key}"]`);
    expect(within(card).getByText('saltata')).toBeInTheDocument();
    expect(within(card).getByTestId('esito-etichetta')).toHaveTextContent('Non registrata');
    expect(within(card).getByTestId('esito-riga')).toHaveTextContent('non è partita');

    fireEvent.click(within(card).getByTestId('esito-registra-con-ora'));
    fireEvent.click(screen.getByText('Registra assunzione'));
    expect(correggiAPresa).toHaveBeenCalledWith(saltata.key, { dataEffettiva: oggi, oraEffettiva: '07:10' });
    expect(presa).not.toHaveBeenCalled();
  });

  it('dal foglio della saltata Correggi a presa prende la stessa strada', () => {
    // SENTINEL_S2B_PIN_CORREGGI_DAL_FOGLIO -- the answer to F1: from the sheet
    // of the saltata too, the road is the reread, /undo, /presa.
    const oggi = oggiStr();
    const plan = buildTestPlan({ dateStr: oggi });
    const saltata = { ...plan[0], stato: 'saltata' };
    const correggiAPresa = vi.fn().mockResolvedValue({ ok: true });
    const presa = vi.fn().mockResolvedValue({ ok: true });
    renderWithProvider(<OggiView />, {
      stateOverrides: {
        plan: [saltata, plan[1], plan[2]],
        farmaci: [saltata.farmaco],
        profiloAttivo: { id: 1, nome_profilo: 'Test' },
        lastBuiltForDay: oggi,
        simulatedNow: '07:30',
      },
      actions: { correggiAPresa, presa },
    });

    const card = document.querySelector(`[data-entry-key="${saltata.key}"]`);
    fireEvent.click(within(card).getAllByRole('button', { name: 'Modifica dose saltata' })[0]);
    fireEvent.click(screen.getByRole('button', { name: /L.ho presa alle/i }));
    const giornoOggi = `Oggi ${oggi.slice(8, 10)}/${oggi.slice(5, 7)}`;
    fireEvent.click(within(screen.getByRole('group', { name: 'Giorno' })).getByRole('button', { name: giornoOggi }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Ora' })).getByRole('button', { name: '07' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Minuti' })).getByRole('button', { name: '10' }));
    fireEvent.click(screen.getByText('Registra assunzione'));
    expect(correggiAPresa).toHaveBeenCalledWith(saltata.key, { dataEffettiva: oggi, oraEffettiva: '07:10' });
    expect(presa).not.toHaveBeenCalled();
  });

  it('oltre T+n una presa non registrata offre le tre scelte, e L ho presa alle riparte dal tocco', () => {
    // SENTINEL_S2B_PIN_TRE_SCELTE_NON_REGISTRATA -- decision 17.
    const oggi = oggiStr();
    const plan = buildTestPlan({ dateStr: oggi });
    const [prevista] = plan;
    const correggiAPresa = vi.fn().mockResolvedValue({ ok: true });
    const salta = vi.fn().mockResolvedValue({ ok: true });
    renderWithProvider(<OggiView />, {
      stateOverrides: {
        plan,
        farmaci: [prevista.farmaco],
        profiloAttivo: { id: 1, nome_profilo: 'Test' },
        lastBuiltForDay: oggi,
        simulatedNow: '09:30',
        esiti: { [prevista.key]: esitoPresa(prevista.key, oggi) },
      },
      actions: { correggiAPresa, salta },
    });

    const sezione = screen.getByTestId('sezione-da-registrare');
    const card = within(sezione).getByText('Demo Med').closest('[data-entry-key]');
    expect(card).toHaveAttribute('data-entry-key', prevista.key);
    expect(within(card).queryByTestId('esito-registra-con-ora')).toBeNull();
    expect(within(card).queryByRole('button', { name: 'Registra dose presa' })).toBeNull();
    fireEvent.click(within(card).getByTestId('registra-da-registrare'));
    fireEvent.click(screen.getByRole('button', { name: /L.ho presa alle/i }));
    expect(screen.getByTestId('orologio-riga')).toHaveTextContent(`alle 08:02.`);
    fireEvent.click(screen.getByText('Registra assunzione'));
    expect(correggiAPresa).toHaveBeenCalledWith(prevista.key, { dataEffettiva: oggi, oraEffettiva: '08:02' });
  });
});
