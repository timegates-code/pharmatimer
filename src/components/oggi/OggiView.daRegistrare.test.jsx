// ============================================================
// OggiView -- condition 5, the copy, the outcomes out of the plan (S2b).
// SENTINEL_S2B_OGGI_SUITE
// ============================================================
// The hour is pinned with simulatedNow; the day is the runner's.

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderWithProvider, buildTestPlan } from '../../test/renderHelpers.jsx';
import OggiView from './OggiView.jsx';

function oggiStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function monta(stateOverrides, actions = {}) {
  const oggi = oggiStr();
  const plan = stateOverrides.plan ?? buildTestPlan({ dateStr: oggi });
  return renderWithProvider(<OggiView />, {
    stateOverrides: {
      plan,
      farmaci: [plan[0].farmaco],
      profiloAttivo: { id: 1, nome_profilo: 'Test' },
      lastBuiltForDay: oggi,
      ...stateOverrides,
    },
    actions,
  });
}

const carte = (key) => document.querySelectorAll(`[data-entry-key="${key}"]`);

describe('OggiView -- da registrare', () => {
  it('oltre T + n la dose sta in Da registrare, in cima, e in un posto solo', () => {
    // SENTINEL_S2B_PIN_UN_POSTO_SOLO
    const oggi = oggiStr();
    const plan = buildTestPlan({ dateStr: oggi });
    monta({ plan, simulatedNow: '09:30' });
    const sezione = screen.getByTestId('sezione-da-registrare');
    expect(within(sezione).getByText('Da registrare')).toBeInTheDocument();
    expect(carte(plan[0].key)).toHaveLength(1);
    expect(sezione.contains(carte(plan[0].key)[0])).toBe(true);
    expect(within(sezione).queryByLabelText('Registra dose presa')).toBeNull();
    expect(within(sezione).getByTestId('registra-da-registrare')).toBeInTheDocument();
  });

  it('il verso che lascia fare: dentro T + n la dose resta alla sua ora, con PRESA', () => {
    const oggi = oggiStr();
    const plan = buildTestPlan({ dateStr: oggi });
    monta({ plan, simulatedNow: '08:30' });
    expect(screen.queryByTestId('sezione-da-registrare')).toBeNull();
    expect(within(carte(plan[0].key)[0]).getByLabelText('Registra dose presa')).toBeInTheDocument();
  });

  it('un esito da verificare non offre scelte, nemmeno oltre T + n', () => {
    const oggi = oggiStr();
    const plan = buildTestPlan({ dateStr: oggi });
    monta({
      plan,
      simulatedNow: '11:00',
      esiti: {
        [plan[0].key]: {
          chiave: plan[0].key, farmaco_id: 1, data: oggi, dose_numero: 1,
          esito: 'da_verificare', causa: 'mini', op: 'presa', presa: true,
          ora_tocco: `${oggi}T08:05:00`, inviata_ms: 1, bersaglio: { stato: 'presa' },
        },
      },
    });
    expect(screen.queryByTestId('sezione-da-registrare')).toBeNull();
    const carta = carte(plan[0].key)[0];
    expect(within(carta).queryByLabelText('Registra dose presa')).toBeNull();
    expect(within(carta).queryByTestId('registra-da-registrare')).toBeNull();
    expect(within(carta).queryByTestId('esito-registra-con-ora')).toBeNull();
    expect(within(carta).getByTestId('esito-etichetta')).toHaveTextContent('Da verificare');
  });

  it('il recupero non si apre da solo su una dose oltre T + n', () => {
    // SENTINEL_S2B_PIN_RECUPERO_OLTRE_TN
    const oggi = oggiStr();
    const plan = buildTestPlan({ dateStr: oggi });
    const dismissPrompt = vi.fn();
    monta(
      { plan, simulatedNow: '11:00', prompt: { kind: 'gap_recovery', entryKey: plan[0].key } },
      { dismissPrompt },
    );
    expect(screen.queryByTestId('recupero-modal')).toBeNull();
    expect(dismissPrompt).toHaveBeenCalled();
  });

  it('ne su una dose da registrare per un altra presa, prima di T + n (decisione 3 del 30/12)', () => {
    // SENTINEL_RA_PIN_RECUPERO_PER_UNA_PRESA
    const oggi = oggiStr();
    const [prima, seconda] = buildTestPlan({ dateStr: oggi });
    const presa = {
      ...seconda, ora_prevista: '08:10', ora_ricalcolata: null, stato: 'presa', ora_effettiva: `${oggi}T08:12:00`,
    };
    const dismissPrompt = vi.fn();
    monta(
      { plan: [prima, presa], simulatedNow: '08:30', prompt: { kind: 'gap_recovery', entryKey: prima.key } },
      { dismissPrompt },
    );
    expect(screen.queryByTestId('recupero-modal')).toBeNull();
    expect(dismissPrompt).toHaveBeenCalled();
  });

  it('ne su una dose con la card bloccata da un esito, anche oltre T + n', () => {
    // SENTINEL_RA_PIN_RECUPERO_BLOCCATA
    const oggi = oggiStr();
    const plan = buildTestPlan({ dateStr: oggi });
    const { key } = plan[0];
    const dismissPrompt = vi.fn();
    monta(
      {
        plan,
        simulatedNow: '11:00',
        prompt: { kind: 'gap_recovery', entryKey: key },
        esiti: {
          [key]: {
            chiave: key, farmaco_id: 1, data: oggi, dose_numero: 1, esito: 'da_verificare', causa: 'mini', op: 'presa',
            presa: true, ora_tocco: `${oggi}T08:05:00`, inviata_ms: 1, bersaglio: { stato: 'presa' },
          },
        },
      },
      { dismissPrompt },
    );
    expect(screen.queryByTestId('recupero-modal')).toBeNull();
    expect(dismissPrompt).toHaveBeenCalled();
  });

  it('Registra apre le tre scelte, e L ho presa alle si apre senza giorno e senza ora', () => {
    const oggi = oggiStr();
    const plan = buildTestPlan({ dateStr: oggi });
    const presa = vi.fn().mockResolvedValue({ ok: true });
    const salta = vi.fn().mockResolvedValue({ ok: true });
    monta({ plan, simulatedNow: '10:00' }, { presa, salta });
    fireEvent.click(screen.getByTestId('registra-da-registrare'));
    expect(screen.getByRole('button', { name: /Saltata/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sospesa/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /L.ho presa alle/ }));
    expect(within(screen.getByTestId('orologio-presa')).queryAllByRole('button', { pressed: true })).toHaveLength(0);
    fireEvent.click(within(screen.getByRole('group', { name: 'Giorno' })).getByRole('button', { name: /^Oggi/ }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Ora' })).getByRole('button', { name: '08' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Minuti' })).getByRole('button', { name: '20' }));
    fireEvent.click(screen.getByText('Registra assunzione'));
    expect(presa).toHaveBeenCalledWith(plan[0].key, { dataEffettiva: oggi, oraEffettiva: '08:20' });
  });
});

describe('OggiView -- la copia', () => {
  it('col Mini che non risponde: la fascia con l eta, e la dose da prendere neutra con PRESA', () => {
    // SENTINEL_S2B_PIN_COPIA_OGGI
    const oggi = oggiStr();
    const plan = buildTestPlan({ dateStr: oggi });
    const eta = new Date(`${oggi}T07:15:00`).getTime();
    monta({ plan, simulatedNow: '07:50', senzaCollegamento: true, etaCopia: eta });
    expect(screen.getByTestId('fascia-copia')).toHaveTextContent('Il Mini non risponde');
    const [, mm, dd] = oggi.split('-');
    expect(screen.getByTestId('fascia-copia-riga')).toHaveTextContent(
      `Vedi la copia del telefono delle 07:15 del ${dd}/${mm}. Le registrazioni partono solo quando il Mini risponde.`
    );
    const carta = carte(plan[0].key)[0];
    expect(within(carta).getByTestId('etichetta-copia')).toHaveTextContent('Copia delle 07:15');
    expect(within(carta).getByLabelText('Registra dose presa')).toBeInTheDocument();
  });

  it('il verso che lascia fare: col Mini che risponde niente fascia ne etichetta', () => {
    const oggi = oggiStr();
    const plan = buildTestPlan({ dateStr: oggi });
    monta({ plan, simulatedNow: '07:50', senzaCollegamento: false });
    expect(screen.queryByTestId('fascia-copia')).toBeNull();
    expect(screen.queryByTestId('etichetta-copia')).toBeNull();
  });
});

describe('OggiView -- gli esiti delle dosi uscite dal piano', () => {
  it('si vedono in cima, coi fatti e il testo dell esito, e Registra apre le tre scelte', () => {
    // SENTINEL_S2B_PIN_FUORI_PIANO_IN_CIMA
    const registraFuoriPiano = vi.fn().mockResolvedValue({ ok: true });
    monta(
      {
        simulatedNow: '07:50',
        esiti: {
          '2026-01-02-1-1': {
            chiave: '2026-01-02-1-1', farmaco_id: 1, data: '2026-01-02', dose_numero: 1,
            esito: 'non_registrata', causa: 'mini', op: 'presa', presa: true,
            ora_tocco: '2026-01-02T08:02:00', inviata_ms: null, bersaglio: { stato: 'presa' },
            ora_prevista: '08:00',
          },
        },
      },
      { registraFuoriPiano },
    );
    const sezione = screen.getByTestId('esiti-fuori-piano');
    expect(within(sezione).getByText('Registrazioni da chiarire')).toBeInTheDocument();
    expect(within(sezione).getByTestId('esito-fuori-piano-fatti')).toHaveTextContent('Demo Med, dose 1 del 02/01');
    expect(within(sezione).getByText('Non registrata')).toBeInTheDocument();
    fireEvent.click(within(sezione).getByTestId('fuori-piano-registra'));
    fireEvent.click(screen.getByRole('button', { name: /Saltata/ }));
    expect(registraFuoriPiano).toHaveBeenCalledWith('2026-01-02-1-1', 'salta');
  });

  it('una presa rifiutata perche il Mini non trova il farmaco ha solo Ho letto', () => {
    const hoLetto = vi.fn();
    monta(
      {
        simulatedNow: '07:50',
        esiti: {
          '2026-01-02-9-1': {
            chiave: '2026-01-02-9-1', farmaco_id: 9, data: '2026-01-02', dose_numero: 1,
            esito: 'rifiutata', causa: 'assente', op: 'presa', presa: true,
            ora_tocco: '2026-01-02T08:02:00', inviata_ms: 1, bersaglio: { stato: 'presa' },
          },
        },
      },
      { hoLetto },
    );
    const sezione = screen.getByTestId('esiti-fuori-piano');
    expect(within(sezione).queryByTestId('fuori-piano-registra')).toBeNull();
    fireEvent.click(within(sezione).getByTestId('fuori-piano-ho-letto'));
    expect(hoLetto).toHaveBeenCalledWith('2026-01-02-9-1');
  });
});
