// ============================================================
// FarmaciTab — CP8 v3.0.0 Step 2 (UI giorni+ore extended branch).
// ============================================================
//
// CP5 (Sessione 8c-2 baseline) extended CP4 with:
//   - actions.addFarmaco / updateFarmaco / deleteFarmaco wiring
//     via useAppContext (pessimistic thunks, §6.93 refetch orari).
//   - "Elimina" button in drawer footer (edit mode only, danger).
//   - ConfirmModal shared for delete (copy §6.67) and data_fine-past
//     pre-save interceptor (copy §6.68). §6.89 consumed.
//   - handleSalva normalises the form payload, routes through the
//     data_fine-past check when applicable, and delegates to
//     add/update thunks.
//
// CP5 v3.0.0 Step 1 layer (§6.176-179):
//   - §6.178: `EMPTY_FORM.data_inizio` default flipped from
//     `todayIso()` to `tomorrowIso()` (Q-UX.4 Mit-A preview garantito
//     out-of-the-box, Q-S6=a). Validation `>= today` added but
//     **mode-gated** (`mode === 'edit' || form.data_inizio >= todayIso()`)
//     to preserve editing of legacy farmaci with past data_inizio
//     — without this gate, editing a farmaco started 6 months ago
//     would disable Salva (regressione UX inaccettabile).
//   - §6.177: post-save Mit-C toast trigger in commitSave (caller-
//     side, only mode === 'create'). Computes ora_prevista from
//     orariPreview[0] (already in scope) and dispatches
//     actions.showToast with formatPrimaDose-formatted message.
//
// CP8 v3.0.0 Step 2 layer (§6.183-185):
//   - §6.183: form-state internal split intervallo into
//     `intervallo_giorni` + `intervallo_ore_residue`. DB column
//     `intervallo_ore` rebuilt at normalize-time. Single source of
//     truth on disk preserved (§22.42 EXT.3' Q1=b).
//     P15-B (s.6.255) RESHAPED the pair: the old domains (giorni
//     0..365 step 1, ore_residue 0..23.5 step 0.5) and the ADDITIVE
//     reading giorni*24 + ore_residue are GONE. The two fields are now
//     MUTUALLY EXCLUSIVE branches selected by `intervallo_modo` -- see
//     the semantic note on EMPTY_FORM below. Q-SEPT-4: the historical
//     name `intervallo_ore_residue` is kept although it no longer holds
//     a "residue"; rename deferred to MOD-1/(R).
//     SENTINEL_P15B_HEAD_NOTE
//   - §6.184: `dosi_giornaliere` auto-locked to '1' (readonly) when
//     form is extended (giorni*24 + ore_residue > 24 strict).
//     Re-editable when user reverts under threshold (§22.42 EXT.2).
//   - §6.185: cascade ConfirmModal (4° consumer of shared, post-
//     §6.180 ImpostazioniTab promoted 3°; §11.G nominazione "3°"
//     superata by §22.44 timeline). Triggered at handleSalva when
//     form is extended AND form.orari.length > 1: warns about N-1
//     orari rows being trimmed. On confirm proceeds through normal
//     data_fine-past interceptor chain (§22.42 EXT.2.a).
//   - micro: `formatFrequencyLabel` in FarmacoCard renders "ogni
//     7 giorni" / "ogni 1g 6h" instead of "ogni 168h" / "ogni 30h"
//     for extended intervals (UX-readable for v3.0.0 novices).
//
// CP9 v3.0.0 Step 2 layer (§6.187):
//   - §6.187: gap recovery affordance hidden for extended-frequency
//     farmaci. Two effects in this file:
//       (a) JSX gate `!isExtendedForm` on the `custom_minimo` checkbox
//           and `intervallo_minimo_ore` field — they have no semantic
//           meaning for intervalli > 24h (§22.42 EXT.4 ratified).
//       (b) `updateField` cleanup: when transitioning into extended
//           state, clear `custom_minimo` and `intervallo_minimo_ore`
//           form fields. Prevents ghost values leaking via normalizeForm
//           if user later reverts back under 24h.
//     Pairs with `recalc.js` gate (gap_recovery prompt suppressed) +
//     `DoseCard.jsx` gate (gap badge hidden).
//
// Deviations consumed by this file:
//   §6.88 (CP3)      — campo attivo OMESSO dal form.
//   §6.91 (CP2)      — badge Temporaneo t.orange vs amber letterale.
//   §6.89 (CP5)      — ConfirmModal shared promozione 2° consumer.
//   §6.92 (CP5)      — ConfirmModal shared mounts useModalA11y.
//   §6.93 (CP5)      — thunks farmaci also dispatch SET_ORARI.
//   §6.177 (CP5 v3)  — Mit-C trigger caller-side.
//   §6.178 (CP5 v3)  — data_inizio default tomorrow + validation
//                      mode-gated.
//   §6.183 (CP8 v3)  — form-state intervallo split giorni+ore.
//   §6.184 (CP8 v3)  — dosi_giornaliere auto-locked extended.
//   §6.185 (CP8 v3)  — cascade ConfirmModal 4° consumer + sequencing.
//   §6.187 (CP9 v3)  — gate UI custom_minimo + cleanup form-state extended.
//
// Since 2026-12-31 (cause 14 of the phase 1) the rows that follow the number of
// doses, and the reason "Salva" is off, are in domain/schedaFarmaco.js: §6.178's
// check on data_inizio is one of its reasons.
// ============================================================

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useAppContext } from '../../state/AppContext.jsx';
import { selectDateDiIeri, selectDateMancanti, selectDosiDaChiudere, selectFarmaci } from '../../state/selectors.js';
import { leggiOreTenute } from '../../data/repository/oreTenuteStore.js';
import { useNow } from '../../hooks/useNow.js';
import { useTheme } from '../../hooks/useTheme.js';
import { useModalA11y } from '../../hooks/useModalA11y.js';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges.js';
import { computeOraPrevista } from '../../domain/planBuilder.js';
import { formatPrimaDose } from '../../utils/copy.js';
import { computeTInizio, firstDoseAfterTInizio } from '../../domain/startBoundary.js';
// P15-B (P4): PRIMO consumer esterno di `isCivilDayStride`. La regola
// "rappresentabile come giorni civili" vive in extendedStride.js (P15-A) e
// si RIUSA: riscriverla qui sarebbe LC-64. Nuovo arco UI -> domain; il
// grafo resta ACICLICO (extendedStride importa solo utils/time).
import { isCivilDayStride } from '../../domain/extendedStride.js';
import {
  DATE_MAX, GIORNI_MAX, cambiaRiga, motivoSalva, quanteDosi, ridimensiona, rigaDaScegliere, senzaOra, senzaScarto,
} from '../../domain/schedaFarmaco.js';
import { ESITI_SALVA, STATI_INCERTO } from '../../domain/salvataggio.js';
import { defaultNewId } from '../../domain/outboxSplitter.js';
import { resolveNow } from '../../utils/now.js';
import { addDays, localDateStr } from '../../utils/time.js';
import { fattiDataMancante, fattiMotivoSalva, giornoEsteso, quandoDose } from '../../utils/uiState.js';
import {
  SALVA_AZIONE,
  SALVA_IN_CORSO,
  ELIMINA_AZIONE,
  ELIMINA_CHE_COSA,
  ELIMINA_IN_CORSO,
  AVVISO_CONFLITTO_AZIONE,
  FARMACO_SENZA_ORARI,
  FINE_PASSATA_TITOLO,
  INIZIO_INDIETRO,
  testiDaChiuderePrima,
  testoDataMancante,
  testoFinePassata,
  testoModificaSalvata,
  testoMotivoSalva,
  testoRiepilogoGiorno,
  testoSalvaNonRiuscito,
  testoEliminaNonRiuscito,
  testoSalvataggioIncerto,
  testoSuoEsito,
} from '../../utils/testi.js';
import ConfirmModal from '../shared/ConfirmModal.jsx';
import UnsavedChangesModal from './UnsavedChangesModal.jsx';
import GuidaDate from './GuidaDate.jsx';
import OrarioRow from './OrarioRow.jsx';
import OccorrenzaRow from './OccorrenzaRow.jsx';
import FormField from './FormField.jsx';
import FormSelect from './FormSelect.jsx';
import FormTextarea from './FormTextarea.jsx';
import FormCheckbox from './FormCheckbox.jsx';

/** The causes of a "Salva" that never left the phone. */
const NON_PARTITO = Object.freeze(['offline', 'memoria', 'calcolo']);

// ------------------------------------------------------------
// Enums + defaults.
// ------------------------------------------------------------

const RELAZIONE_PASTO_OPTIONS = [
  { value: 'prima',         label: 'Prima del pasto' },
  { value: 'durante',       label: 'Durante il pasto' },
  { value: 'dopo',          label: 'Dopo il pasto' },
  { value: 'stomaco_pieno', label: 'A stomaco pieno' },
  { value: 'lontano',       label: 'Lontano dai pasti' },
  { value: 'indifferente',  label: 'Indifferente' },
];

// CP8 §6.183: extended threshold strict > 24h (§22.42 EXT.3' Q2=a).
const EXTENDED_THRESHOLD_HOURS = 24;

// P15-B (P5): dominio chiuso del ramo 'ore' (Q-P15-1-A', label neutre).
// Sede unica: consumato dal <select> del widget e dalla derivazione al
// load (P4). SENTINEL_P15B_ORE_OPTIONS
const ORE_OPTIONS = [
  { value: '1',  label: 'Ogni 1 ora' },
  { value: '2',  label: 'Ogni 2 ore' },
  { value: '3',  label: 'Ogni 3 ore' },
  { value: '4',  label: 'Ogni 4 ore' },
  { value: '6',  label: 'Ogni 6 ore' },
  { value: '8',  label: 'Ogni 8 ore' },
  { value: '12', label: 'Ogni 12 ore' },
  { value: '24', label: 'Ogni 24 ore' },
];

function makeDefaultOrario(doseNumero) {
  return {
    dose_numero: doseNumero,
    offset_minuti: 0,
    ancora_riferimento: 'colazione',
    descrizione_momento: '',
  };
}

// P3 par.22.198-ter: helpers modalita' 'orari specifici' (intervallo <=24h).
// SENTINEL_PAR_22_198_TER_P3
const SPECIFICI_PRIMA_DOSE_MIN = 8 * 60; // default prima dose 08:00

// P15-B (P2): sede 1 di 4 del totale, instradata sul lettore unico
// `intervalloOreAttivo`. La somma a mano g*24+h e MORTA: i due campi non
// sono piu addendi. SENTINEL_P15B_STEPMINUTES
function intervalloStepMinutes(form) {
  const tot = intervalloOreAttivo(form);
  if (!(tot > 0) || tot > EXTENDED_THRESHOLD_HOURS) return null;
  return Math.round(tot * 60);
}

function makeAssolutoOrario(doseNumero, offsetMinuti, descrizione = '') {
  const norm = ((Math.round(Number(offsetMinuti) || 0) % 1440) + 1440) % 1440;
  return {
    dose_numero: doseNumero,
    offset_minuti: norm,
    ancora_riferimento: 'assoluto',
    descrizione_momento: descrizione,
  };
}

const EMPTY_FORM = {
  nome: '',
  principio_attivo: '',
  funzione: '',
  tipo_frequenza: '',
  // P15-B (P1): `intervallo_modo` seleziona quale dei due campi sottostanti
  // e ATTIVO. I due NON sono addendi: sono RAMI MUTUAMENTE ESCLUSIVI.
  //   'ore'    -> `intervallo_ore_residue` = intervallo in ORE (dominio
  //               chiuso ORE_OPTIONS);       `intervallo_giorni`      = ''
  //   'giorni' -> `intervallo_giorni`      = intervallo in GIORNI civili
  //               (2..GIORNI_MAX);           `intervallo_ore_residue` = ''
  //   ''       -> QUARANTENA: valore DB non rappresentabile nel nuovo
  //               dominio. Salva bloccato finche l utente non sceglie.
  // INVARIANTE DI SEDE (Q-SEPT-1): '' e scrivibile SOLO dalla quarantena
  // nel ramo edit di `initial`. Ogni altro scrittore scrive 'ore'/'giorni'.
  // Form-only: il modo NON e persistito, si DERIVA da `intervallo_ore` (P4).
  // Q-SEPT-4: `intervallo_ore_residue` non contiene piu un "residuo"; il
  // rename e deferito a MOD-1/(R). SENTINEL_P15B_EMPTY_FORM_MODO
  intervallo_modo: 'ore',
  intervallo_giorni: '',
  intervallo_ore_residue: '',
  intervallo_minimo_ore: '',
  custom_minimo: false,
  dosi_giornaliere: '1',
  relazione_pasto: '',
  dettaglio_pasto: '',
  note: '',
  data_inizio: tomorrowIso(),
  data_fine: '',
  orari: [makeDefaultOrario(1)],
  occorrenze: [],
};

function todayIso() {
  return localDateStr(new Date());
}

/** The day after on the calendar: 24 hours later is another day on two nights a year. */
function tomorrowIso() {
  return addDays(todayIso(), 1);
}

// ------------------------------------------------------------
// Intervallo conversion helpers (CP8 §6.183).
// ------------------------------------------------------------

// P15-B (CS-9): lo splitter DB -> form e MORTO, con il suo jsdoc. Il suo
// unico consumer era il ramo edit di `initial`, ora sostituito dalla
// derivazione P4: il valore DB non si "spezza" piu in giorni+ore, si
// CLASSIFICA in uno dei due rami. `joinIntervalloHours` SOPRAVVIVE: il suo
// consumer e il lettore unico qui sotto.

function joinIntervalloHours(giorni, oreResidue) {
  const g = Number.isFinite(giorni) ? giorni : 0;
  const o = Number.isFinite(oreResidue) ? oreResidue : 0;
  // Round to 1 decimal to match DECIMAL(4,1) DB column.
  return Math.round((g * 24 + o) * 10) / 10;
}

/**
 * P15-B (P2) -- LETTORE UNICO dell intervallo attivo, in ore.
 *
 * Sede unica che sappia QUALE dei due campi form vale: `intervallo_modo`
 * seleziona il ramo, l altro campo e ignorato (e per invariante ''). Le
 * QUATTRO sedi che calcolavano il totale a mano (stepMinutes,
 * isExtendedFromForm, normalizeForm, intervalloOreTotal) sono instradate
 * qui o sulla stessa regola: quattro implementazioni della stessa lettura
 * erano una divergenza in attesa di accadere.
 *
 * Contratto: coercizione '' -> 0 come oggi. Ogni consumer CONSERVA il
 * proprio guard odierno (difensivo).
 *
 * SENTINEL_P15B_ORE_ATTIVO
 */
function intervalloOreAttivo(form) {
  const raw = form.intervallo_modo === 'giorni'
    ? form.intervallo_giorni
    : form.intervallo_ore_residue;
  const n = raw === '' ? 0 : Number(raw);
  return form.intervallo_modo === 'giorni'
    ? joinIntervalloHours(n, 0)
    : joinIntervalloHours(0, n);
}

/**
 * Whether the current form represents an extended-frequency drug.
 * Strict: intervallo attivo > 24, tipo_frequenza === 'intervallo'.
 *
 * P15-B (P2): sede 2 di 4, instradata sul lettore unico. Il campo del ramo
 * inattivo NON entra piu nel conto. In quarantena (`intervallo_modo === ''`)
 * il lettore ricade sul ramo 'ore', vuoto -> 0 -> non extended: corretto,
 * perche un valore non classificabile non deve pilotare la UI.
 * SENTINEL_P15B_ISEXTENDED
 */
function isExtendedFromForm(form) {
  if (form.tipo_frequenza !== 'intervallo') return false;
  const tot = intervalloOreAttivo(form);
  return Number.isFinite(tot) && tot > EXTENDED_THRESHOLD_HOURS;
}

/**
 * Render a human-readable frequency label for FarmacoCard.
 * (CP8 micro-extension: replaces "ogni 168h" with "ogni 7 giorni".)
 */
function formatFrequencyLabel(intervalloOre) {
  if (intervalloOre == null) return null;
  if (intervalloOre <= EXTENDED_THRESHOLD_HOURS) return `ogni ${intervalloOre}h`;
  const giorni = Math.floor(intervalloOre / 24);
  const ore = Math.round((intervalloOre - giorni * 24) * 10) / 10;
  if (ore === 0) return giorni === 1 ? 'ogni giorno' : `ogni ${giorni} giorni`;
  return `ogni ${giorni}g ${ore}h`;
}

// ------------------------------------------------------------
// fisso_date helpers (F14 Blocco 2, Spec v1.16 — lista piatta).
// SENTINEL_PAR_22_154_FISSODATE
// ------------------------------------------------------------

// SENTINEL_PAR_22_157_UXG_GROUPING -- F14 Blocco 4 (par.22.157), UX-g A-flat/visual.
// Re-layout presentazionale della sezione "Date e orari": grouping per data.
// Modello lista-piatta, helper di derivazione, validazione e OccorrenzaRow
// restano INVARIATI. Nessuna deviazione.
const MESI_IT = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

/** 'YYYY-MM-DD' -> 'D mmm YYYY' (italiano), parsing per-parte (no timezone). */
function formatDataHeader(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return iso || '';
  const [, y, mm, dd] = m;
  const idx = Number(mm) - 1;
  const mese = idx >= 0 && idx < 12 ? MESI_IT[idx] : mm;
  return `${Number(dd)} ${mese} ${y}`;
}

function makeEmptyOccorrenza() {
  return { data: '', ora: '' };
}

/** 'HH:MM' -> minuti da mezzanotte, null se malformato. */
function hhmmToOffset(hhmm) {
  if (typeof hhmm !== 'string') return null;
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/** minuti da mezzanotte -> 'HH:MM'. */
function offsetToHHMM(offset) {
  const o = Number.isFinite(offset) ? ((offset % 1440) + 1440) % 1440 : 0;
  const h = Math.floor(o / 60);
  const m = o % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Ricostruisce le occorrenze form [{data,ora}] dalle righe orari datate
 * (data_specifica valorizzata). Usato in init edit. Ordinato (data, ora).
 */
function occorrenzeFromOrari(rows) {
  return (rows || [])
    .filter((o) => o.data_specifica != null)
    .map((o) => ({
      data: String(o.data_specifica),
      ora: offsetToHHMM(Number(o.offset_minuti) || 0),
    }))
    .sort((a, b) => (a.data === b.data ? a.ora.localeCompare(b.ora) : a.data.localeCompare(b.data)));
}

/**
 * Derivazione pura dalle occorrenze. Raggruppa per data, ordina per ora,
 * assegna dose_numero 1..k_D per data (lista piatta, validatore par.153).
 * Righe incomplete (data/ora mancante o ora invalida) scartate qui;
 * la completezza e validata a parte per il gating di canSave.
 */
function deriveOccorrenzePayload(occorrenze) {
  const clean = (occorrenze || []).filter(
    (oc) => oc && oc.data && oc.ora && hhmmToOffset(oc.ora) != null,
  );
  const byDate = {};
  for (const oc of clean) {
    (byDate[oc.data] = byDate[oc.data] || []).push(oc.ora);
  }
  const dates = Object.keys(byDate).sort();
  const orari = [];
  let maxK = 0;
  for (const d of dates) {
    const ore = byDate[d].slice().sort((a, b) => a.localeCompare(b));
    maxK = Math.max(maxK, ore.length);
    ore.forEach((ora, idx) => {
      orari.push({
        dose_numero: idx + 1,
        offset_minuti: hhmmToOffset(ora),
        ancora_riferimento: 'assoluto',
        ora_prevista: ora,
        descrizione_momento: null,
        data_specifica: d,
      });
    });
  }
  return {
    orari,
    dataInizio: dates.length ? dates[0] : null,
    dataFine: dates.length ? dates[dates.length - 1] : null,
    dosiGiornaliere: maxK || 1,
    distinctDates: dates.length,
  };
}

/**
 * Branch di normalizeForm per tipo_frequenza === 'fisso_date'.
 * farmacoData con data_inizio/fine/dosi derivati + orari lista piatta.
 */
function normalizeFissoDate(f) {
  const trimOrNull = (s) => {
    const v = (s ?? '').trim();
    return v === '' ? null : v;
  };
  const d = deriveOccorrenzePayload(f.occorrenze);
  const farmacoData = {
    nome: (f.nome ?? '').trim(),
    principio_attivo: trimOrNull(f.principio_attivo),
    funzione: trimOrNull(f.funzione),
    tipo_frequenza: 'fisso_date',
    intervallo_ore: null,
    intervallo_minimo_ore: null,
    dosi_giornaliere: d.dosiGiornaliere,
    relazione_pasto: f.relazione_pasto,
    dettaglio_pasto: trimOrNull(f.dettaglio_pasto),
    note: trimOrNull(f.note),
    data_inizio: d.dataInizio,
    data_fine: d.dataFine,
  };
  return { farmacoData, orari: d.orari };
}

// ============================================================
// FarmaciTab — root component.
// ============================================================

export default function FarmaciTab(props) {
  const { state, actions } = useAppContext();
  const { tokens: t } = useTheme();
  const farmaci = selectFarmaci(state);
  const conOrari = useMemo(() => new Set((state.orari ?? []).map((o) => o.farmaco_id)), [state.orari]);

  // eslint-disable-next-line no-unused-vars
  const [_isDirty, setDirty] = useUnsavedChanges({ onChange: props?.setDirty });

  const [drawer, setDrawer] = useState(null);
  const openerRef = useRef(null);

  const sortedFarmaci = useMemo(
    () => [...farmaci].sort((a, b) => a.nome.localeCompare(b.nome, 'it')),
    [farmaci],
  );

  function openCreate(e) {
    openerRef.current = e?.currentTarget ?? null;
    setDrawer({ mode: 'create' });
    // The farmaco they are about to add may be the one of a line in doubt.
    actions.rileggiSalvataggi();
  }
  function openEdit(id, e) {
    openerRef.current = e?.currentTarget ?? null;
    setDrawer({ mode: 'edit', id });
  }
  function closeDrawer() {
    setDirty(false);
    setDrawer(null);
  }

  return (
    <section
      data-testid="config-tab-farmaci"
      className="p-4"
      style={{ color: t.textPrimary }}
    >
      {/* B24 par.22.198-ter (D5): sticky action header sotto la ConfigTabBar.
          Q-TRABEAZIONE-4=A: lo offset NON e piu trascritto a mano. La
          fascia pubblica la propria altezza in --sticky-offset (ConfigView
          monta useStickyOffset sul contenitore) e questo header la legge.
          Il letterale sopravvive come FALLBACK e vale la altezza della
          barra SENZA lo indicatore di coda: e il valore giusto proprio
          quando il var manca, cioe con FarmaciTab montato nudo fuori da
          ConfigView (FarmaciTab.198ter.test.jsx) o dove ResizeObserver
          non esiste. SENTINEL_PAR_22_198_TER_B24 SENTINEL_QTRABEAZIONE_OFFSET */}
      <header
        className="flex items-center justify-between mb-4 sticky z-20 -mx-4 px-4 py-2"
        style={{
          top: 'var(--sticky-offset, calc(env(safe-area-inset-top) + 2.75rem + 1px))',
          background: t.headerBg,
          borderBottom: `1px solid ${t.headerBorder}`,
        }}
      >
        <h2 className="text-xl font-semibold">Farmaci</h2>
        <button
          type="button"
          onClick={openCreate}
          aria-label="Nuovo farmaco"
          className="px-3 py-1.5 rounded-md text-sm font-medium"
          style={{
            background: t.modalBg,
            color: t.textPrimary,
            border: `1px solid ${t.tapBd}`,
          }}
        >
          + Nuovo
        </button>
      </header>

      <SalvataggiIncerti
        righe={state.salvataggiIncerti ?? []}
        onLetto={(codice) => actions.hoLettoSalvataggio(codice)}
        theme={t}
      />

      {sortedFarmaci.length === 0 ? (
        <p className="text-sm" style={{ color: t.textSecondary }}>
          Nessun farmaco configurato.
        </p>
      ) : (
        <ul className="flex flex-col gap-2 list-none p-0" role="list">
          {sortedFarmaci.map((farmaco) => (
            <FarmacoCard
              key={farmaco.id}
              farmaco={farmaco}
              senzaOrari={!conOrari.has(farmaco.id)}
              theme={t}
              onOpen={openEdit}
            />
          ))}
        </ul>
      )}

      {drawer !== null && (
        <FarmacoDrawer
          mode={drawer.mode}
          editingId={drawer.mode === 'edit' ? drawer.id : null}
          allFarmaci={farmaci}
          onClose={closeDrawer}
          setDirty={setDirty}
          triggerRef={openerRef}
          theme={t}
        />
      )}
    </section>
  );
}

// ============================================================
// SalvataggiIncerti -- the saves whose outcome was not known, above the list.
// SENTINEL_FO_RIGHE_INCERTE
// ------------------------------------------------------------
// Point l of the answer to F1 (2026-12-31): a line never goes away by itself.
// While nobody knows it has no button; once the list has been read from the Mini
// it says how it ended, and the person's tap takes it away.
// ============================================================

function SalvataggiIncerti({ righe, onLetto, theme: t }) {
  if (righe.length === 0) return null;
  return (
    <div className="flex flex-col gap-3 mb-4" role="status" data-testid="salvataggi-incerti">
      {righe.map((r) => (
        <div
          key={r.codice}
          className="rounded-lg p-3"
          style={{ background: t.amberBg, color: t.amberTx, border: `1px solid ${t.amberTx}` }}
        >
          <p style={{ fontSize: 16, lineHeight: 1.4 }}>{testoSalvataggioIncerto(r)}</p>
          {r.stato !== STATI_INCERTO.ATTESA && (
            <button
              type="button"
              onClick={() => onLetto(r.codice)}
              className="mt-3 px-4 rounded-lg font-semibold"
              style={{
                minHeight: 48,
                fontSize: 16,
                background: t.modalBg,
                color: t.textPrimary,
                border: `1px solid ${t.tapBd}`,
              }}
            >
              {AVVISO_CONFLITTO_AZIONE}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

// ============================================================
// AvvisoEsito -- what a "Salva", or an "Elimina", that is not confirmed says,
// above the buttons and until the next one. SENTINEL_FO_AVVISO_ESITO
// ============================================================

function AvvisoEsito({ testo, theme: t }) {
  return (
    <p
      role="alert"
      className="rounded-xl px-4 py-3"
      style={{
        fontSize: 16,
        lineHeight: 1.4,
        background: t.modalAlertBg,
        color: t.modalAlertTx,
        border: `1px solid ${t.modalAlertBd}`,
      }}
    >
      {testo}
    </p>
  );
}

// ============================================================
// FarmacoCard — compact card.
// CP8: uses formatFrequencyLabel for human-readable extended copy.
// ============================================================

function FarmacoCard({ farmaco, senzaOrari = false, theme: t, onOpen }) {
  const cronico = farmaco.data_fine === null || farmaco.data_fine === undefined;
  const accent = cronico ? t.green : t.orange;
  const badgeLabel = cronico ? 'Cronico' : 'Temporaneo';
  const isIntervallo = farmaco.tipo_frequenza === 'intervallo';
  const frequencyLabel = isIntervallo ? formatFrequencyLabel(farmaco.intervallo_ore) : null;
  // P12 par.22.198-ter: extended (>24h) card hides the misleading '1x/die'.
  // SENTINEL_PAR_22_198_TER_P12
  const isExtendedCard = isIntervallo &&
    Number(farmaco.intervallo_ore) > EXTENDED_THRESHOLD_HOURS;

  return (
    <li
      data-testid={`farmaco-card-${farmaco.id}`}
      className="rounded-lg border flex items-stretch"
      style={{
        background: t.modalBg,
        borderColor: t.tapBd,
        borderLeft: `4px solid ${accent}`,
      }}
    >
      <button
        type="button"
        onClick={(e) => onOpen(farmaco.id, e)}
        className="flex-1 text-left p-3"
        style={{ background: 'transparent', color: t.textPrimary }}
      >
        <div className="flex items-center gap-2 mb-1">
          <h3
            className="text-base font-semibold truncate"
            style={{ color: t.textPrimary }}
          >
            {farmaco.nome}
          </h3>
          <span
            className="text-xs font-medium px-2 py-0.5 rounded-full"
            style={{
              background: `${accent}22`,
              color: accent,
              border: `1px solid ${accent}`,
            }}
          >
            {badgeLabel}
          </span>
        </div>
        {farmaco.funzione && (
          <p
            className="text-sm italic mb-1 truncate"
            style={{ color: t.textSecondary }}
          >
            {farmaco.funzione}
          </p>
        )}
        <p
          className="text-xs font-mono tabular-nums"
          style={{ color: t.textSecondary }}
        >
          {!isExtendedCard && <>{farmaco.dosi_giornaliere}×/die</>}
          {frequencyLabel && (
            <span>{isExtendedCard ? frequencyLabel : <> · {frequencyLabel}</>}</span>
          )}
        </p>
        {/* SENTINEL_FO_SENZA_ORARI -- a farmaco the Mini holds without rows has no
            dose anywhere: never in silence (decision 3 of 2026-12-31). */}
        {senzaOrari && (
          <p className="mt-2 font-semibold" style={{ fontSize: 16, lineHeight: 1.4, color: t.orange }}>
            {FARMACO_SENZA_ORARI}
          </p>
        )}
      </button>
    </li>
  );
}

// ============================================================
// FarmacoDrawer — CP4-CP5-CP8.
// ============================================================

function FarmacoDrawer({
  mode, editingId, allFarmaci, onClose, setDirty, triggerRef, theme: t,
}) {
  const { state, actions } = useAppContext();
  const titleId = useId();
  // The clock walks while the form is open: "today" may change under it.
  const adesso = useNow();
  const { dateStr: oggi } = adesso;
  const [, rinfresca] = useState(0);

  const profiloAttivo = useMemo(() => {
    const direct = state.profiloAttivo;
    if (direct && typeof direct === 'object' && direct.ora_colazione) return direct;
    const fromList = (state.profili || []).find((p) => p.attivo === 1);
    return fromList || (state.profili || [])[0] || null;
  }, [state.profiloAttivo, state.profili]);

  // Initial snapshot at mount (drawer remounts on open).
  const initial = useMemo(() => {
    if (mode === 'edit' && editingId != null) {
      const f = allFarmaci.find((x) => x.id === editingId);
      if (f) {
        // SENTINEL_FO_ORARI_DELLA_SCHEDA -- the rows of the specific dates are not rows
        // of every day: they are in `occorrenze` below. A farmaco without rows of its
        // own has them to fill in, and never a breakfast the Mini does not hold.
        const filtered = (state.orari || [])
          .filter((o) => o.farmaco_id === editingId && o.data_specifica == null)
          .sort((a, b) => a.dose_numero - b.dose_numero)
          .map((o) => ({
            dose_numero: o.dose_numero,
            offset_minuti: o.offset_minuti ?? 0,
            ancora_riferimento: o.ancora_riferimento ?? 'colazione',
            descrizione_momento: o.descrizione_momento ?? '',
          }));
        const orariInit = filtered.length > 0
          ? filtered
          : ridimensiona({ orari: [], daParte: [] }, f.dosi_giornaliere ?? 1).orari;
        // F14 Blocco 2 (fisso_date): ricostruzione occorrenze (data,ora) dalle
        // righe datate. SENTINEL_PAR_22_154_FISSODATE.
        const occorrenzeInit = occorrenzeFromOrari(
          (state.orari || []).filter((o) => o.farmaco_id === editingId),
        );
        const dosi = String(orariInit.length);
        // P15-B (P4): DERIVAZIONE del ramo di inserimento dal valore DB.
        // `intervallo_modo` non e persistito: `intervallo_ore` e la sola
        // fonte. L ordine delle regole e VINCOLANTE.
        // SENTINEL_P15B_INITIAL_DERIVA
        let intervalloModoInit = 'ore';
        let intervalloGiorniStr = '';
        let intervalloOreResStr = '';
        if (f.tipo_frequenza === 'intervallo') {
          const oreDb = f.intervallo_ore != null ? Number(f.intervallo_ore) : null;
          if (oreDb == null) {
            // Nessun valore: campi vuoti, Salva bloccato da motivoSalva.
          } else if (ORE_OPTIONS.some((opt) => Number(opt.value) === oreDb)) {
            intervalloOreResStr = String(oreDb);
          } else if (
            oreDb > EXTENDED_THRESHOLD_HOURS &&
            isCivilDayStride(oreDb) &&
            Number.isInteger(oreDb / 24) &&
            oreDb / 24 >= 2 &&
            oreDb / 24 <= GIORNI_MAX
          ) {
            intervalloModoInit = 'giorni';
            intervalloGiorniStr = String(oreDb / 24);
          } else {
            // QUARANTENA: valore fuori dal dominio rappresentabile (es. 30h,
            // 26.4h, 1000h). UNICA sede autorizzata a scrivere '' nel modo
            // (INVARIANTE DI SEDE, Q-SEPT-1). Il ramo ms di P15-A preserva
            // il RUNTIME corretto di questi farmaci: la quarantena agisce al
            // primo edit, non sul piano.
            intervalloModoInit = '';
          }
        }
        // NB (gate CS-6): con tipo_frequenza != 'intervallo' i campi restano
        // vuoti e il valore DB e IGNORATO, coerente con normalizeForm che
        // gia scrive null. La sentinella non dipende dalla popolazione.
        return {
          nome: f.nome ?? '',
          principio_attivo: f.principio_attivo ?? '',
          funzione: f.funzione ?? '',
          tipo_frequenza: f.tipo_frequenza ?? '',
          // P15-B (P4). SENTINEL_P15B_INITIAL_RETURN
          intervallo_modo: intervalloModoInit,
          intervallo_giorni: intervalloGiorniStr,
          intervallo_ore_residue: intervalloOreResStr,
          intervallo_minimo_ore: f.intervallo_minimo_ore != null ? String(f.intervallo_minimo_ore) : '',
          custom_minimo: f.intervallo_minimo_ore != null,
          dosi_giornaliere: dosi,
          relazione_pasto: f.relazione_pasto ?? '',
          dettaglio_pasto: f.dettaglio_pasto ?? '',
          note: f.note ?? '',
          data_inizio: f.data_inizio ?? todayIso(),
          data_fine: f.data_fine ?? '',
          orari: orariInit,
          occorrenze: occorrenzeInit,
        };
      }
    }
    return { ...EMPTY_FORM, data_inizio: tomorrowIso(), orari: [makeDefaultOrario(1)] };
    // deps volutamente incomplete -- react-hooks non e installato in eslint.config.js
  }, []);

  const [form, scriviForm] = useState(initial);
  const [removedOrari, scriviRemovedOrari] = useState([]);

  // SENTINEL_FO_SEGNO_SCHEDA
  // The sign of this form (cause 4): one code for as long as it is open, and one
  // more at every "Salva", so that the Mini knows a repeated save, corrected or
  // not, and never makes a second farmaco of it.
  const invio = useRef(null);
  if (invio.current === null) invio.current = { id: defaultNewId(), n: 0 };
  // The number of the farmaco the Mini wrote without its rows: from then on the
  // form of a new farmaco saves THAT one.
  const [scrittoSulMini, setScrittoSulMini] = useState(null);
  // The form as it left with a "Salva" whose outcome is not known; null once the
  // Mini has said no to it.
  const formIncerto = useRef(null);
  // SENTINEL_FO_SCHEDA_FERMA -- while a save is on its way the form stands still:
  // what was typed now would go away with it, unsaved, when the answer comes. ALL
  // that the person wrote goes through here, the days of the guide and the rows
  // put aside too: still by itself, the form would lose the ones handed to it.
  const inCorso = useRef(false);
  const seNonSalva = (scrivi) => (prossimo) => {
    if (!inCorso.current) scrivi(prossimo);
  };
  const setForm = seNonSalva(scriviForm);
  const setRemovedOrari = seNonSalva(scriviRemovedOrari);

  // CP8 §6.184: derive isExtendedForm live; used to lock dosi_giornaliere
  // and to gate the cascade ConfirmModal at save-time.
  const isExtendedForm = useMemo(() => isExtendedFromForm(form), [form]);

  /**
   * P15-B (P3) -- CHOKEPOINT UNICO della transizione verso extended.
   *
   * Scatta SOLO sul FRONTE DI SALITA (was=false, is=true). Sul fronte
   * discendente NESSUNA azione: comportamento odierno preservato (le righe
   * restano, l utente e libero di rimaneggiarle).
   *
   * Prima di P15-B la transizione era gestita in UNA sede (il blocco dentro
   * `updateField`) mentre `updateTipoFrequenza` scriveva gli stessi campi
   * SENZA passare di li (CS-2): due scrittori, un solo presidio. Ora ogni
   * scrittore dei campi intervallo passa da qui.
   *
   * SENTINEL_P15B_CHOKEPOINT
   */
  function applyExtendedTransition(f, next) {
    const was = isExtendedFromForm(f);
    const is = isExtendedFromForm(next);
    if (was || !is) return next;
    const out = { ...next };
    // (1) CP8 §6.184: dose unica per ciclo.
    out.dosi_giornaliere = '1';
    // (2) CP9 §6.187 EXT.4: il ramo extended non ha recupero gap. Cleanup
    // per non lasciare valori fantasma che normalizeForm rileggerebbe se
    // l utente tornasse sotto soglia.
    out.custom_minimo = false;
    out.intervallo_minimo_ore = '';
    // (3) FIX CS-5 (D3, bug-fix di coerenza par.6.184/6.185, senza s.6.NN).
    // Catena misurata: dosi 3->1 riempie `removedOrari` e accende il banner;
    // il flip a extended NON lo svuotava e il banner non e gated su extended;
    // `undoTrim` riscriveva allora dosi_giornaliere FUORI dal lock, mentre la
    // UI mostra gia la riga statica -> si sarebbe persistito extended con
    // dosi_giornaliere=3 e 1 orario. Svuotare lo stato AL FRONTE estingue la
    // catena a monte, senza toccare i gate del banner (Q4/C-1).
    setRemovedOrari([]);
    // (4) Q-P15-5-A1: in extended le righe nascono TUTTE 'assoluto' @480 --
    // ora CONTRATTO esplicito e non piu effetto accidentale di `null ?? 0`
    // in switchOrariMode (CS-3). Poi liberamente editabili; l ancora-pasto
    // resta ammessa con offset forzato a 0 (DEV-2, s.6.255).
    out.orari = f.orari.map((o, i) => makeAssolutoOrario(
      o.dose_numero ?? i + 1,
      SPECIFICI_PRIMA_DOSE_MIN,
      o.descrizione_momento || '',
    ));
    return out;
  }

  function updateField(name, value) {
    setForm((f) => {
      let next = { ...f, [name]: value };

      // P15-B (P3): ogni scrittura dei campi intervallo passa dal chokepoint.
      // Il disgiunto `name === 'tipo_frequenza'` e MORTO (CS-1): i 3 radio
      // chiamano `updateTipoFrequenza`, mai `updateField` -- censimento
      // esaustivo dei 12 call-site, par.22.198-septdecies S6a/S6b/S10c. Il
      // commento che descriveva quell ingresso descriveva un ingresso
      // inesistente (LC-68). `intervallo_modo` e difensivo: la UI usa
      // `updateIntervalloModo`. SENTINEL_P15B_UPDATEFIELD_CHOKE
      if (
        name === 'intervallo_giorni' ||
        name === 'intervallo_ore_residue' ||
        name === 'intervallo_modo'
      ) {
        next = applyExtendedTransition(f, next);
      }

      return next;
    });
    setDirty(true);
  }

  /**
   * The number of doses, and the rows that follow it (AMB-8c.C). SENTINEL_FO_QUANTE_DOSI
   * -- decision 4 of 2026-12-31: an empty field, or one that is not a number of doses,
   * changes nothing, and the hour of a dose added is chosen by the person.
   */
  function updateDosi(value) {
    const quante = quanteDosi(value);
    const passo = intervalloStepMinutes(form);
    // P3 par.22.198-ter: in modalita' 'orari specifici' (tutte le righe assoluto) le
    // nuove righe continuano il passo di intervallo dall'ultima.
    // SENTINEL_PAR_22_198_TER_P3_ADD
    const colPasso = passo !== null &&
      form.orari.every((o) => o.ancora_riferimento === 'assoluto' && !senzaOra(o));
    const righe = { orari: form.orari, daParte: removedOrari };
    const { orari, daParte } = quante === null ? righe : ridimensiona(righe, quante, (sue) => (
      colPasso
        ? makeAssolutoOrario(sue.length + 1, Number(sue.at(-1).offset_minuti) + passo)
        : rigaDaScegliere(sue.length + 1)
    ));
    setForm((f) => ({ ...f, dosi_giornaliere: value, orari }));
    setRemovedOrari(daParte);
    setDirty(true);
  }

  function updateOrarioField(index, name, value) {
    setForm((f) => {
      // P15-B (P6) -- INVARIANTE DI STATO DEV-2 (s.6.255): in extended
      // l ancora-pasto e ammessa, ma `offset_minuti` e forzato a 0. Un
      // offset rispetto a un ancora-pasto in una cadenza a giorni civili
      // non ha lettura univoca (l ancora ricorre ogni giorno, la dose no).
      // Difensivo: la UI gia sostituisce l input con un testo statico (P6).
      // SENTINEL_P15B_ORARIO_INVARIANTE
      const ext = isExtendedFromForm(f);
      const orari = f.orari.map((o, i) => {
        if (i !== index) return o;
        const row = cambiaRiga(o, name, value);
        if (ext && row.ancora_riferimento !== 'assoluto') {
          row.offset_minuti = 0;
        }
        return row;
      });
      return { ...f, orari };
    });
    setDirty(true);
  }

  // P3 par.22.198-ter: toggle 'ai pasti' / 'orari specifici'. La modalita'
  // e' DERIVATA dalle righe (tutte assoluto -> specifici), nessuno stato
  // extra. Prefill one-shot allo switch; righe poi liberamente editabili
  // (nessun ricalcolo retroattivo). SENTINEL_PAR_22_198_TER_P3_SWITCH
  function switchOrariMode(mode) {
    setForm((f) => {
      // P15-B (P5) -- CONTRATTO (CS-3): in extended il passo e 0, quindi le
      // righe prefillate nascono TUTTE 'assoluto' @480 BY DESIGN. Prima di
      // P15-B lo stesso esito era un ACCIDENTE: `intervalloStepMinutes`
      // ritorna null sopra soglia e il `?? 0` lo assorbiva in silenzio,
      // senza che alcun commento lo dichiarasse. Q4=(A) rende il radio
      // "Modalita orari" raggiungibile anche in extended: l esito qui e
      // ora enunciato, non dedotto. SENTINEL_P15B_SWITCH_CONTRATTO
      const step = isExtendedFromForm(f) ? 0 : (intervalloStepMinutes(f) ?? 0);
      const orari = f.orari.map((o, i) => (
        mode === 'specifici'
          ? makeAssolutoOrario(
              o.dose_numero ?? i + 1,
              SPECIFICI_PRIMA_DOSE_MIN + i * step,
              o.descrizione_momento || '',
            )
          : {
              ...makeDefaultOrario(o.dose_numero ?? i + 1),
              descrizione_momento: o.descrizione_momento || '',
            }
      ));
      return { ...f, orari };
    });
    setDirty(true);
  }

  // F14 Blocco 2 (fisso_date): handler repeater occorrenze. SENTINEL_PAR_22_154_FISSODATE.
  function addOccorrenza() {
    setForm((f) => ({ ...f, occorrenze: [...(f.occorrenze || []), makeEmptyOccorrenza()] }));
    setDirty(true);
  }

  function updateOccorrenza(index, name, value) {
    setForm((f) => {
      const occorrenze = (f.occorrenze || []).map((oc, i) => (
        i === index ? { ...oc, [name]: value } : oc
      ));
      return { ...f, occorrenze };
    });
    setDirty(true);
  }

  function removeOccorrenza(index) {
    setForm((f) => ({
      ...f,
      occorrenze: (f.occorrenze || []).filter((_, i) => i !== index),
    }));
    setDirty(true);
  }

  // F14 Blocco 4 (par.22.157, UX-g): aggiunge un orario al gruppo-data esistente.
  function addOccorrenzaForData(data) {
    setForm((f) => ({ ...f, occorrenze: [...(f.occorrenze || []), { data, ora: '' }] }));
    setDirty(true);
  }

  // F14 Blocco 4 (par.22.160, UX-f): merge additivo delle coppie raccolte
  // dal flusso guidato. Semantica A: rimuove le righe INTERAMENTE vuote
  // (seed placeholder) e appende le coppie; le righe gia compilate a mano
  // sopravvivono. Nessun dose_numero qui (resta a deriveOccorrenzePayload).
  // SENTINEL_PAR_22_160_UXF_WIZARD.
  function mergeOccorrenzeFromWizard(pairs) {
    if (!pairs || pairs.length === 0) return;
    setForm((f) => {
      const kept = (f.occorrenze || []).filter((oc) => oc.data || oc.ora);
      return { ...f, occorrenze: [...kept, ...pairs] };
    });
    setDirty(true);
  }

  function wizardStart() {
    setWizard({ step: 'data', data: '', k: 1, orari: [''], oraIdx: 0 });
  }
  function wizardCancel() {
    setWizard(null);
  }
  function wizardPatch(patch) {
    setWizard((w) => (w ? { ...w, ...patch } : w));
  }
  function wizardSetOra(value) {
    setWizard((w) => (
      w ? { ...w, orari: w.orari.map((o, i) => (i === w.oraIdx ? value : o)) } : w
    ));
  }
  function wizardGoNext() {
    setWizard((w) => {
      if (!w) return w;
      if (w.step === 'data') return { ...w, step: 'quante' };
      if (w.step === 'quante') {
        const k = Math.max(1, w.k);
        const orari = Array.from({ length: k }, (_, i) => w.orari[i] || '');
        return { ...w, k, orari, oraIdx: 0, step: 'orari' };
      }
      if (w.step === 'orari') {
        if (w.oraIdx < w.k - 1) return { ...w, oraIdx: w.oraIdx + 1 };
        return { ...w, step: 'riepilogo' };
      }
      return w;
    });
  }
  function wizardGoBack() {
    setWizard((w) => {
      if (!w) return w;
      if (w.step === 'quante') return { ...w, step: 'data' };
      if (w.step === 'orari') {
        if (w.oraIdx > 0) return { ...w, oraIdx: w.oraIdx - 1 };
        return { ...w, step: 'quante' };
      }
      if (w.step === 'riepilogo') return { ...w, step: 'orari', oraIdx: Math.max(0, w.k - 1) };
      return w;
    });
  }
  // SENTINEL_FO_VA_BENE -- decision 5 of 2026-12-31: the day goes in the list now. Kept
  // aside until "No, ho finito", it went away with "Annulla" and with "Salva".
  function wizardConfirmDay() {
    mergeOccorrenzeFromWizard(wizard.orari.filter(Boolean).map((ora) => ({ data: wizard.data, ora })));
    wizardPatch({ step: 'altra' });
  }

  function undoTrim() {
    updateDosi(String(form.orari.length + removedOrari.length));
  }

  /**
   * P15-B (P5) -- switch del ramo di inserimento.
   *
   * AZZERA sempre il campo del ramo che si lascia: l invariante e che il
   * campo inattivo valga ''. Passa dal chokepoint P3 per uniformita -- qui
   * il fronte di salita e impossibile (il campo del ramo entrante e vuoto,
   * quindi il totale attivo e 0), ma non ci sono scrittori dei campi
   * intervallo fuori dal chokepoint. Costo zero, una sede in meno da
   * ricordare. SENTINEL_P15B_UPDATE_MODO
   */
  function updateIntervalloModo(value) {
    setForm((f) => {
      let next = { ...f, intervallo_modo: value };
      if (value === 'ore') {
        next = { ...next, intervallo_giorni: '' };
      } else if (value === 'giorni') {
        next = { ...next, intervallo_ore_residue: '' };
      }
      return applyExtendedTransition(f, next);
    });
    setDirty(true);
  }

  function updateTipoFrequenza(value) {
    setForm((f) => {
      const clearsIntervallo = value === 'fisso' || value === 'fisso_date';
      // P15-B (CS-2 + Q-SEPT-1): questa era la SECONDA sede di scrittura dei
      // campi intervallo e non passava dal presidio della transizione. Ora vi
      // passa (in coda) e resetta anche il modo a 'ore' su clearsIntervallo:
      // il rientro in 'intervallo' avviene sempre da uno stato pulito, mai da
      // '' (la quarantena e riservata al load). SENTINEL_P15B_TIPOFREQ_RESET
      const next = {
        ...f,
        tipo_frequenza: value,
        intervallo_modo: clearsIntervallo ? 'ore' : f.intervallo_modo,
        intervallo_giorni: clearsIntervallo ? '' : f.intervallo_giorni,
        intervallo_ore_residue: clearsIntervallo ? '' : f.intervallo_ore_residue,
        custom_minimo: clearsIntervallo ? false : f.custom_minimo,
        intervallo_minimo_ore: clearsIntervallo ? '' : f.intervallo_minimo_ore,
        // F14 Blocco 2: seed una occorrenza vuota all'ingresso in fisso_date.
        occorrenze: value === 'fisso_date' && (f.occorrenze || []).length === 0
          ? [makeEmptyOccorrenza()]
          : f.occorrenze,
      };
      // P15-B (P3): chiamante 3 del chokepoint. Il rientro in 'intervallo'
      // con valori extended gia impostati e un FRONTE DI SALITA a tutti gli
      // effetti e va presidiato qui, non delegato a un useMemo di render.
      return applyExtendedTransition(f, next);
    });
    setDirty(true);
  }

  function toggleCustomMinimo(checked) {
    setForm((f) => ({
      ...f,
      custom_minimo: checked,
      intervallo_minimo_ore: checked ? f.intervallo_minimo_ore : '',
    }));
    setDirty(true);
  }

  function doAnnulla() {
    setForm(initial);
    setRemovedOrari([]);
    onClose();
  }

  function handleAnnulla() {
    if (inCorso.current) return;
    // SENTINEL_FO_CHIUDE_SENZA_SAPERLO -- the data as they were sent, and nobody
    // knows whether they were written: "modifiche non salvate" would say that they
    // were not. The line of the list says how it ended.
    if (isDirty && form !== formIncerto.current) {
      setUnsavedConfirmOpen(true);
      return;
    }
    doAnnulla();
  }

  // --- CP5: normalization helpers + thunks wire -----------------

  function normalizeForm(f) {
    const trimOrNull = (s) => {
      const v = (s ?? '').trim();
      return v === '' ? null : v;
    };
    const numOrNull = (s) => {
      if (s === '' || s == null) return null;
      const n = Number(s);
      return Number.isFinite(n) ? n : null;
    };
    const tipo = f.tipo_frequenza;
    // F14 Blocco 2 (fisso_date, Spec v1.16): lista piatta (data,ora). SENTINEL_PAR_22_154_FISSODATE.
    if (tipo === 'fisso_date') {
      return normalizeFissoDate(f);
    }
    // P15-B (P2): sede 3 di 4. La colonna DB `intervallo_ore` si ricostruisce
    // dal RAMO ATTIVO, non dalla somma dei due campi. Con modo '' (quarantena)
    // resta null: Salva e comunque bloccato da motivoSalva.
    // SENTINEL_P15B_NORMALIZE_RAMO
    let intervalloOre = null;
    if (tipo === 'intervallo') {
      const raw = f.intervallo_modo === 'giorni'
        ? f.intervallo_giorni
        : f.intervallo_ore_residue;
      const n = numOrNull(raw);
      if (n != null) {
        intervalloOre = f.intervallo_modo === 'giorni'
          ? joinIntervalloHours(n, 0)
          : joinIntervalloHours(0, n);
        if (intervalloOre === 0) intervalloOre = null;
      }
    }
    const farmacoData = {
      nome: (f.nome ?? '').trim(),
      principio_attivo: trimOrNull(f.principio_attivo),
      funzione: trimOrNull(f.funzione),
      tipo_frequenza: tipo,
      intervallo_ore: intervalloOre,
      intervallo_minimo_ore: (tipo === 'intervallo' && f.custom_minimo)
        ? numOrNull(f.intervallo_minimo_ore)
        : null,
      // P15-B (D2): cintura sotto CS-5. Il `?? 1` cattura solo null: un
      // '3' scritto fuori dal lock passava indenne fino al payload. Qui la
      // regola di dominio (extended => 1 dose) e applicata al confine di
      // uscita, indipendentemente da come lo stato ci sia arrivato. Pattern
      // s.6.205: un invariante applicato a un solo percorso non e un
      // invariante. SENTINEL_P15B_D2
      dosi_giornaliere: isExtendedFromForm(f)
        ? 1
        : (numOrNull(f.dosi_giornaliere) ?? 1),
      relazione_pasto: f.relazione_pasto,
      dettaglio_pasto: trimOrNull(f.dettaglio_pasto),
      note: trimOrNull(f.note),
      data_inizio: f.data_inizio || null,
      data_fine: f.data_fine || null,
    };
    const orari = f.orari.map((o) => ({
      dose_numero: Number(o.dose_numero),
      offset_minuti: Number(o.offset_minuti),
      ancora_riferimento: o.ancora_riferimento,
      descrizione_momento: trimOrNull(o.descrizione_momento),
      // BUG-k fix (s.6.246, Opzione B): include the PWA-computed
      // ora_prevista snapshot in the bulk-replace payload. The backend
      // OrarioCreate model requires ora_prevista (non-nullable); without
      // it PUT /api/farmaci/{id}/orari returns 422 and the orari are never
      // persisted (farmaco left orphaned with orari=[]). profiloAttivo is
      // guaranteed present here: the drawer is only reachable when
      // status==='ready', which init() reaches only with an active profilo
      // (else NO_ACTIVE_PROFILE), so computeOraPrevista always returns
      // 'HH:MM'. In Dexie/local mode the snapshot is harmless: planBuilder
      // recomputes ora_prevista at read time.
      // SENTINEL_BUGK_S6246_ORA_PREVISTA
      ora_prevista: computeOraPrevista(
        {
          dose_numero: Number(o.dose_numero),
          offset_minuti: Number(o.offset_minuti),
          ancora_riferimento: o.ancora_riferimento,
        },
        profiloAttivo,
      ),
    }));
    return { farmacoData, orari };
  }

  // --- ConfirmModal state — 3 independent flows -----------------
  // §6.68 data_fine-past, §6.67 delete, §6.185 cascade extended trim.

  const [dataFineConfirmOpen, setDataFineConfirmOpen] = useState(false);
  const salvaTriggerRef = useRef(null);
  const [dataFinePendingPayload, setDataFinePendingPayload] = useState(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const deleteTriggerRef = useRef(null);
  const [unsavedConfirmOpen, setUnsavedConfirmOpen] = useState(false);
  // CP8 §6.185: cascade ConfirmModal state for extended trim.
  const [cascadeConfirmOpen, setCascadeConfirmOpen] = useState(false);
  const [cascadePendingPayload, setCascadePendingPayload] = useState(null);
  const [cascadeOrariCount, setCascadeOrariCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  // What the last "Salva", and the last "Elimina", said when not confirmed.
  const [avvisoSalva, setAvvisoSalva] = useState(null);
  const [avvisoElimina, setAvvisoElimina] = useState(null);

  // SENTINEL_FO_SUO_ESITO -- the list has said how the last "Salva" of this very form
  // ended: "Non so se ..." is not true any more. The other lines are at its top.
  const incerti = state.salvataggiIncerti ?? [];
  const suo = incerti.find((r) => r.codice === invio.current.id);
  useEffect(() => {
    if (!suo || suo.stato === STATI_INCERTO.ATTESA || inCorso.current) return;
    if (suo.stato === STATI_INCERTO.DA_RIFARE) formIncerto.current = null;
    setAvvisoSalva(testoSuoEsito(suo));
    // deps volutamente incomplete -- react-hooks non e installato in eslint.config.js
  }, [suo?.stato]);

  function inizia() {
    inCorso.current = true;
    setSubmitting(true);
  }
  function finisci() {
    inCorso.current = false;
    setSubmitting(false);
  }

  // F14 Blocco 4 (par.22.160, UX-f): stato locale del flusso guidato
  // ("Compilazione guidata"). null = chiuso. SENTINEL_PAR_22_160_UXF_WIZARD.
  const [wizard, scriviWizard] = useState(null);
  const setWizard = seNonSalva(scriviWizard);

  // P20 par.4.8 -- local wall-clock 'YYYY-MM-DDTHH:MM'. In create-mode
  // the farmaco has no created_at yet: "now" is the proxy of the
  // imminent insert (the same boundary the server-side created_at will
  // pin, timezone invariant measured par.22.198-duodecies).
  // SENTINEL_P20_NOW_PROXY
  function localNowIsoMinutes(now = new Date()) {
    const y = now.getFullYear();
    const mo = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const h = String(now.getHours()).padStart(2, '0');
    const mi = String(now.getMinutes()).padStart(2, '0');
    return `${y}-${mo}-${d}T${h}:${mi}`;
  }

  // SENTINEL_FO_COMMIT_SAVE -- decision 3 of 2026-12-31: saved, not saved, not
  // known. The form closes only on the first; on the others it stays with its
  // data, and says which above its buttons.
  async function commitSave({ farmacoData, orari }) {
    setAvvisoSalva(null);
    inizia();
    const segno = { id: invio.current.id, n: invio.current.n + 1 };
    invio.current = segno;
    const id = mode === 'edit' ? editingId : scrittoSulMini;
    try {
      const result = id === null
        ? await actions.addFarmaco(farmacoData, orari, segno)
        : await actions.updateFarmaco(id, farmacoData, orari, segno);
      if (!result?.ok) {
        if (result?.farmacoId != null) setScrittoSulMini(result.farmacoId);
        // A "Salva" that did not leave says nothing of the one before.
        if (!NON_PARTITO.includes(result?.causa)) {
          formIncerto.current = result?.esito === ESITI_SALVA.NON_SI_SA ? form : null;
        }
        setAvvisoSalva(result?.testo ?? testoSalvaNonRiuscito(result ?? {}));
        return result;
      }
      if (mode === 'create') {
        // R4 (deferito 44, P20 par.4.8): the toast announces the FIRST
        // OCCURRENCE >= T_inizio, not data_inizio blindly. In create the
        // boundary proxy is "now" (SENTINEL_P20_NOW_PROXY); payload rows
        // carry ora_prevista (BUG-k s.6.246) and, for fisso_date,
        // data_specifica. Null -> the toast says only that it was added.
        // SENTINEL_P20_R4_PRIMADOSE
        const tInizio = computeTInizio(
          farmacoData.data_inizio, localNowIsoMinutes(),
        );
        const first = firstDoseAfterTInizio({
          tInizio,
          tipo: farmacoData.tipo_frequenza,
          dataInizio: farmacoData.data_inizio,
          dataFine: farmacoData.data_fine,
          intervalloOre: farmacoData.intervallo_ore,
          orari,
        });
        const primaDose = first
          ? ` Prima dose: ${formatPrimaDose(first.dateStr, first.hhmm, todayIso())}.`
          : '';
        actions.showToast(`✅ ${farmacoData.nome} aggiunto.${primaDose}`);
      } else {
        actions.showToast(testoModificaSalvata(farmacoData.nome));
      }
      onClose();
      return result;
    } finally {
      finisci();
    }
  }

  /**
   * Apply data_fine-past interceptor (§6.68) and delegate to commitSave.
   * Extracted so cascade-confirmed payloads can re-enter the chain
   * without duplicating the past-date check (§6.185 sequencing).
   */
  async function proceedSaveOrIntercept(payload) {
    if (payload.farmacoData.data_fine && payload.farmacoData.data_fine < todayIso()) {
      setDataFinePendingPayload(payload);
      setDataFineConfirmOpen(true);
      return;
    }
    await commitSave(payload);
  }

  async function handleSalva() {
    // SENTINEL_FO_RICONTROLLA -- the form was drawn up to a minute ago: midnight, or the
    // hour of a dose, may have gone by. What it has not said yet comes before the save.
    const poi = guardaScheda(resolveNow(state));
    if (poi.motivo !== null || JSON.stringify(poi.mancanti) !== JSON.stringify(mancanti)) {
      rinfresca((n) => n + 1);
      return;
    }
    const payload = normalizeForm(form);
    // CP8 §6.185: cascade interceptor — extended form with >1 orari rows
    // means user added rows before flipping to extended (or imported
    // legacy). Trim payload.orari to first row, surface confirm modal.
    if (isExtendedForm && form.orari.length > 1) {
      const trimmed = {
        ...payload,
        orari: payload.orari.slice(0, 1),
      };
      setCascadeOrariCount(form.orari.length - 1);
      setCascadePendingPayload(trimmed);
      setCascadeConfirmOpen(true);
      return;
    }
    await proceedSaveOrIntercept(payload);
  }

  async function confirmCascade() {
    const payload = cascadePendingPayload;
    setCascadeConfirmOpen(false);
    setCascadePendingPayload(null);
    setCascadeOrariCount(0);
    if (payload) await proceedSaveOrIntercept(payload);
  }

  function cancelCascade() {
    setCascadeConfirmOpen(false);
    setCascadePendingPayload(null);
    setCascadeOrariCount(0);
    // Drawer stays open; form dirty preserved.
  }

  async function confirmDataFine() {
    const payload = dataFinePendingPayload;
    setDataFineConfirmOpen(false);
    setDataFinePendingPayload(null);
    if (payload) await commitSave(payload);
  }

  function cancelDataFine() {
    setDataFineConfirmOpen(false);
    setDataFinePendingPayload(null);
  }

  async function confirmDelete() {
    if (editingId == null) {
      setDeleteConfirmOpen(false);
      return;
    }
    setAvvisoElimina(null);
    inizia();
    try {
      const result = await actions.deleteFarmaco(editingId);
      if (result?.ok) {
        setDeleteConfirmOpen(false);
        onClose();
      } else {
        // The window stays, and says why.
        setAvvisoElimina(result?.testo ?? testoEliminaNonRiuscito(result ?? {}));
      }
    } finally {
      finisci();
    }
  }

  function cancelDelete() {
    setDeleteConfirmOpen(false);
    setAvvisoElimina(null);
  }

  // --- Validation -----------------------------------------------

  // CP8 §6.183: intervallo total > 0 required when tipo='intervallo'.
  // P15-B (P2): sede 4 di 4, instradata sul lettore unico. Il guard finite
  // e CONSERVATO (difensivo). SENTINEL_P15B_ORETOTAL
  const intervalloOreTotal = useMemo(() => {
    if (form.tipo_frequenza !== 'intervallo') return 0;
    const tot = intervalloOreAttivo(form);
    if (!Number.isFinite(tot)) return 0;
    return tot;
  }, [
    form.tipo_frequenza,
    form.intervallo_modo,
    form.intervallo_giorni,
    form.intervallo_ore_residue,
  ]);

  const isFissoDate = form.tipo_frequenza === 'fisso_date';
  // A day of the guide that is not in the list yet: something written, not saved.
  const guidaAMeta = isFissoDate && wizard !== null && wizard.step !== 'altra' &&
    (wizard.data !== '' || wizard.orari.some(Boolean));

  // P1 par.22.198-ter: progressive disclosure flag (D1).
  // SENTINEL_PAR_22_198_TER_P1_FLAG
  const tipoSelected = form.tipo_frequenza !== '';

  // F14 Blocco 2 (fisso_date): derivazioni read-only. SENTINEL_PAR_22_154_FISSODATE.
  const fissoDateDerived = useMemo(() => {
    const occ = form.occorrenze || [];
    const filled = occ.filter((oc) => oc.data && oc.ora);
    const allFilled =
      occ.length > 0 &&
      filled.length === occ.length &&
      occ.every((oc) => hhmmToOffset(oc.ora) != null);
    const seen = new Set();
    let hasDuplicate = false;
    for (const oc of filled) {
      const key = `${oc.data}T${oc.ora}`;
      if (seen.has(key)) { hasDuplicate = true; break; }
      seen.add(key);
    }
    const distinctDates = new Set(filled.map((oc) => oc.data)).size;
    const hasPastInCreate = mode === 'create' && filled.some((oc) => oc.data < oggi);
    const d = deriveOccorrenzePayload(occ);
    return {
      dataInizio: d.dataInizio,
      dataFine: d.dataFine,
      dosiGiornaliere: d.dosiGiornaliere,
      distinctDates,
      hasDuplicate,
      hasPastInCreate,
      allFilled,
    };
  }, [form.occorrenze, mode, oggi]);

  // F14 Blocco 4 (par.22.157, UX-g): sequenza di RENDER raggruppata per data.
  // Produce una lista PIATTA di item (header | row | add) renderizzati come
  // fratelli in UN UNICO parent: cosi una OccorrenzaRow che cambia data viene
  // SPOSTATA (non rimontata) da React -> il nodo resta montato (focus + il
  // riferimento DOM catturato dai test restano validi). Le righe datate sono
  // raggruppate per valore `data` (date ascending), ordine-array dentro il
  // gruppo; le righe senza data restano in coda (A-flat). Nessun re-sort
  // dell'array di stato form.occorrenze.
  const occorrenzeGroups = useMemo(() => {
    const indexed = (form.occorrenze || []).map((oc, i) => ({ oc, i }));
    const datate = indexed.filter(({ oc }) => oc.data);
    const senzaData = indexed.filter(({ oc }) => !oc.data);
    const dateOrd = Array.from(new Set(datate.map(({ oc }) => oc.data))).sort();
    const items = [];
    for (const d of dateOrd) {
      const righe = datate.filter(({ oc }) => oc.data === d);
      items.push({ kind: 'header', data: d, count: righe.length });
      for (const r of righe) items.push({ kind: 'row', i: r.i, oc: r.oc });
      items.push({ kind: 'add', data: d });
    }
    for (const r of senzaData) items.push({ kind: 'row', i: r.i, oc: r.oc });
    return items;
  }, [form.occorrenze]);

  const duplicateMatch = useMemo(() => {
    const q = form.nome.trim().toLowerCase();
    if (!q) return null;
    const other = allFarmaci.find((f) => (
      f.id !== editingId &&
      (f.nome ?? '').trim().toLowerCase() === q
    ));
    return other ? other.nome : null;
  }, [form.nome, allFarmaci, editingId]);

  const minimoInvalid =
    form.custom_minimo &&
    form.intervallo_minimo_ore !== '' &&
    intervalloOreTotal > 0 &&
    Number(form.intervallo_minimo_ore) >= intervalloOreTotal;

  const orariPreview = useMemo(() => {
    if (!profiloAttivo) return form.orari.map(() => null);
    return form.orari.map((o) => {
      if (senzaOra(o) || senzaScarto(o)) return null;
      try {
        return computeOraPrevista(
          {
            dose_numero: o.dose_numero,
            offset_minuti: Number(o.offset_minuti),
            ancora_riferimento: o.ancora_riferimento,
          },
          profiloAttivo,
        );
      } catch {
        return null;
      }
    });
  }, [form.orari, profiloAttivo]);

  const orariOrderWarning = useMemo(() => {
    const valid = orariPreview.filter((x) => typeof x === 'string' && /^\d{2}:\d{2}$/.test(x));
    if (valid.length < 2) return null;
    const toMin = (hhmm) => {
      const [h, m] = hhmm.split(':').map(Number);
      return h * 60 + m;
    };
    const mins = valid.map(toMin);
    let wrapCount = 0;
    for (let i = 1; i < mins.length; i++) {
      if (mins[i] < mins[i - 1]) wrapCount++;
    }
    return wrapCount > 1
      ? 'Ordine orari anomalo: più di un attraversamento di mezzanotte'
      : null;
  }, [orariPreview]);

  // SENTINEL_FO_INIZIO_INDIETRO -- 1c of 2026-12-31: a start moved back creates no past
  // dose. Said only where some would have been: Oggi shows yesterday and today, and a
  // therapy already going before yesterday changes nothing there. In place of the P14 of
  // par.22.198-ter ("compariranno come in ritardo"), extended and specific dates out as
  // it had them (Q3).
  const inizioIndietro = mode === 'edit' && !isFissoDate && !isExtendedForm &&
    form.data_inizio !== '' && form.data_inizio < initial.data_inizio && initial.data_inizio >= oggi &&
    (form.data_inizio < oggi || (form.data_inizio === oggi && orariPreview.some((ora) => ora !== null && ora <= adesso.hhmm)));

  const isDirty = useMemo(() => {
    if (guidaAMeta) return true;
    for (const k of Object.keys(EMPTY_FORM)) {
      if (k === 'orari' || k === 'occorrenze') continue;
      if (form[k] !== initial[k]) return true;
    }
    // F14 Blocco 2 (fisso_date): diff contenuto occorrenze. SENTINEL_PAR_22_154_FISSODATE.
    {
      const ao = form.occorrenze || [];
      const bo = initial.occorrenze || [];
      if (ao.length !== bo.length) return true;
      for (let i = 0; i < ao.length; i++) {
        if (!bo[i] || ao[i].data !== bo[i].data || ao[i].ora !== bo[i].ora) return true;
      }
    }
    if (form.orari.length !== initial.orari.length) return true;
    for (let i = 0; i < form.orari.length; i++) {
      const a = form.orari[i];
      const b = initial.orari[i];
      if (!b) return true;
      if (
        a.dose_numero !== b.dose_numero ||
        a.offset_minuti !== b.offset_minuti ||
        a.ancora_riferimento !== b.ancora_riferimento ||
        a.descrizione_momento !== b.descrizione_momento
      ) return true;
    }
    return false;
  }, [form, initial, guidaAMeta]);

  /**
   * What the form has to say at an instant: the reason "Salva" is off, and the dates it
   * holds that will not be in Oggi. The dates only when nothing else is in the way.
   */
  function guardaScheda({ dateStr, date }) {
    const perche = motivoSalva(form, {
      oggi: dateStr, nuovo: mode === 'create', esteso: isExtendedForm, intervalloOre: intervalloOreTotal,
      minimoTroppoLungo: minimoInvalid, ore: orariPreview, guidaAMeta,
      salvate: [...initial.occorrenze, ...selectDateDiIeri(state, editingId, dateStr)],
    });
    if (perche !== null || !isFissoDate) return { motivo: perche, mancanti: [] };
    const { farmacoData, orari } = normalizeFissoDate(form);
    const id = mode === 'edit' ? editingId : scrittoSulMini;
    const scheda = { id, farmaco: farmacoData, orari, tenute: leggiOreTenute()[id] };
    return { motivo: null, mancanti: selectDateMancanti(state, scheda, date) };
  }
  const { motivo, mancanti } = guardaScheda(adesso);
  const canSave = (mode === 'create' || isDirty) && motivo === null;

  // SENTINEL_FO_RESTA_FERMO -- once at the bottom the footer stays there: "Salva", just
  // turned on again, would go below the screen under the finger, and "Salvo..." with it.
  const haDetto = useRef(false);
  if (motivo !== null || mancanti.length > 0 || avvisoSalva !== null) haDetto.current = true;
  const piedeFermo = haDetto.current;

  /** What a window that makes doses go away says of them: the ones after `dopoIl`, or all. */
  function daChiuderePrima(dopoIl) {
    const dosi = selectDosiDaChiudere(state, editingId, { dopoIl }, adesso.date);
    const quando = (elenco) => elenco.map((d) => quandoDose(d, oggi));
    return testiDaChiuderePrima(
      { nonRegistrate: quando(dosi.nonRegistrate), daChiarire: quando(dosi.daChiarire) }, dopoIl === undefined
    ).map((testo) => <p key={testo} className="mt-4 font-semibold">{testo}</p>);
  }

  const { containerRef, modalProps } = useModalA11y({
    isOpen: true,
    onClose: handleAnnulla,
    labelId: titleId,
    triggerRef,
    escapeDeactivates: () => !inCorso.current,
  });

  const isIntervallo = form.tipo_frequenza === 'intervallo';

  // P3 par.22.198-ter: modalita' orari derivata dalle righe.
  // SENTINEL_PAR_22_198_TER_P3_MODE
  const orariMode = form.orari.length > 0 &&
    form.orari.every((o) => o.ancora_riferimento === 'assoluto')
    ? 'specifici'
    : 'pasti';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      style={{ background: t.modalOverlay }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isDirty) handleAnnulla();
      }}
    >
      <div
        ref={containerRef}
        {...modalProps}
        data-testid="farmaco-drawer"
        className="w-full max-w-md rounded-t-2xl p-5 pb-8 flex flex-col gap-3 max-h-[92vh] overflow-y-auto"
        style={{ background: t.modalBg }}
      >
        <header className="flex items-center justify-between">
          <h3
            id={titleId}
            className="font-bold text-base"
            style={{ color: t.textPrimary }}
          >
            {mode === 'create'
              ? 'Nuovo farmaco'
              : `Modifica ${initial.nome || 'farmaco'}`}
          </h3>
          <button
            type="button"
            onClick={handleAnnulla}
            disabled={submitting}
            aria-label="Chiudi"
            className="px-2 py-0.5 text-xl leading-none rounded disabled:opacity-50"
            style={{ color: t.textSecondary, background: 'transparent' }}
          >
            ×
          </button>
        </header>

        {/* SENTINEL_FO_INCERTI_IN_CIMA -- decision 1 of the evening of 2026-12-31: whoever
            has this form open does not see the list, and would add the same farmaco again. */}
        {mode === 'create' && (
          <SalvataggiIncerti
            righe={incerti.filter((r) => r !== suo)}
            onLetto={(codice) => actions.hoLettoSalvataggio(codice)}
            theme={t}
          />
        )}

        {/* --- Sezione 1: Anagrafica ---------------------------- */}
        <SectionHeading theme={t}>Anagrafica</SectionHeading>

        <FormField
          id="farmaco-nome"
          label="Nome farmaco"
          value={form.nome}
          onChange={(v) => updateField('nome', v)}
          type="text"
          theme={t}
          required
          warning={duplicateMatch ? `Nome già usato da «${duplicateMatch}»` : null}
        />
        {/* P1 par.22.198-ter: anagrafica estesa gated su tipoSelected (D1).
            SENTINEL_PAR_22_198_TER_P1_ANAG */}
        {tipoSelected && (<>
        <FormField
          id="farmaco-principio-attivo"
          label="Principio attivo"
          value={form.principio_attivo}
          onChange={(v) => updateField('principio_attivo', v)}
          type="text"
          theme={t}
        />
        <FormField
          id="farmaco-funzione"
          label="Funzione"
          value={form.funzione}
          onChange={(v) => updateField('funzione', v)}
          type="text"
          theme={t}
        />
        </>)}

        {/* --- Sezione 2: Frequenza & Dosi ---------------------- */}
        <SectionHeading theme={t}>Frequenza & Dosi</SectionHeading>

        <fieldset className="flex flex-col gap-1">
          <legend className="text-sm font-medium" style={{ color: t.textPrimary }}>
            Tipo frequenza
            <span aria-hidden="true" className="text-red-500 ml-1">*</span>
          </legend>
          <div className="flex gap-4 py-1">
            <label className="flex items-center gap-2" style={{ color: t.textPrimary }}>
              <input
                type="radio"
                name="tipo_frequenza"
                value="fisso"
                checked={form.tipo_frequenza === 'fisso'}
                onChange={() => updateTipoFrequenza('fisso')}
              />
              <span>Fisso</span>
            </label>
            <label className="flex items-center gap-2" style={{ color: t.textPrimary }}>
              <input
                type="radio"
                name="tipo_frequenza"
                value="intervallo"
                checked={form.tipo_frequenza === 'intervallo'}
                onChange={() => updateTipoFrequenza('intervallo')}
              />
              <span>A intervallo</span>
            </label>
            <label className="flex items-center gap-2" style={{ color: t.textPrimary }}>
              <input
                type="radio"
                name="tipo_frequenza"
                value="fisso_date"
                checked={form.tipo_frequenza === 'fisso_date'}
                onChange={() => updateTipoFrequenza('fisso_date')}
              />
              <span>Date specifiche</span>
            </label>
          </div>
        </fieldset>

        {/* P1 par.22.198-ter (D1): tutte le sezioni successive restano
            nascoste finche' non e' scelto un tipo frequenza.
            SENTINEL_PAR_22_198_TER_P1_GATE */}
        {tipoSelected && (<>

        {/* P15-B (P5): due rami MUTUAMENTE ESCLUSIVI al posto della coppia
            giorni+ore additiva. Prima si potevano digitare "1 giorno e 6
            ore" (30h, non rappresentabile come cadenza civile) o 365
            giorni (8760h, fuori dalla colonna DECIMAL(4,1) -> B28). Ora il
            dominio della UI COINCIDE con il dominio del modello.
            SENTINEL_P15B_WIDGET */}
        {isIntervallo && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium" style={{ color: t.textPrimary }}>
              Intervallo
            </span>

            <fieldset className="flex flex-col gap-1">
              <legend className="text-xs font-medium" style={{ color: t.textSecondary }}>
                Modalita intervallo
              </legend>
              <div className="flex gap-4 py-1">
                <label className="flex items-center gap-2 text-sm" style={{ color: t.textPrimary }}>
                  <input
                    type="radio"
                    name="intervallo_modo"
                    value="ore"
                    checked={form.intervallo_modo === 'ore'}
                    onChange={() => updateIntervalloModo('ore')}
                  />
                  Ogni tot ore
                </label>
                <label className="flex items-center gap-2 text-sm" style={{ color: t.textPrimary }}>
                  <input
                    type="radio"
                    name="intervallo_modo"
                    value="giorni"
                    checked={form.intervallo_modo === 'giorni'}
                    onChange={() => updateIntervalloModo('giorni')}
                  />
                  Ogni tot giorni
                </label>
              </div>
            </fieldset>

            {form.intervallo_modo === 'ore' && (
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="farmaco-intervallo-ore-residue"
                  className="text-xs font-medium"
                  style={{ color: t.textSecondary }}
                >
                  Ore
                </label>
                <select
                  id="farmaco-intervallo-ore-residue"
                  value={form.intervallo_ore_residue}
                  onChange={(e) => updateField('intervallo_ore_residue', e.target.value)}
                  className="rounded px-3 py-2 border"
                  style={{
                    background: t.modalBg,
                    color: t.textPrimary,
                    borderColor: t.tapBd,
                  }}
                >
                  <option value="" disabled>-- scegli --</option>
                  {ORE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>
            )}

            {form.intervallo_modo === 'giorni' && (
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="farmaco-intervallo-giorni"
                  className="text-xs font-medium"
                  style={{ color: t.textSecondary }}
                >
                  Giorni
                </label>
                <input
                  id="farmaco-intervallo-giorni"
                  type="number"
                  inputMode="numeric"
                  min={2}
                  max={GIORNI_MAX}
                  step={1}
                  value={form.intervallo_giorni}
                  onChange={(e) => updateField('intervallo_giorni', e.target.value)}
                  className="rounded px-3 py-2 border tabular-nums"
                  style={{
                    background: t.modalBg,
                    color: t.textPrimary,
                    borderColor: t.tapBd,
                  }}
                />
                <p className="text-xs" style={{ color: t.textSecondary }}>
                  {'Per prendere il farmaco ogni giorno scegli "Fisso".'}
                </p>
              </div>
            )}

            {form.intervallo_modo === '' && (
              <p
                data-testid="intervallo-quarantena"
                role="status"
                className="text-xs rounded p-2"
                style={{
                  background: `${t.orange}22`,
                  color: t.textPrimary,
                  border: `1px solid ${t.orange}`,
                }}
              >
                {'Frequenza non valida per la nuova versione: scegli "Ogni tot ore" o "Ogni tot giorni" e reinserisci il valore.'}
              </p>
            )}
          </div>
        )}

        {isIntervallo && !isExtendedForm && (
          <FormCheckbox
            id="farmaco-custom-minimo"
            label="Personalizza limite minimo"
            checked={form.custom_minimo}
            onChange={toggleCustomMinimo}
            theme={t}
          />
        )}

        {isIntervallo && !isExtendedForm && form.custom_minimo && (
          <FormField
            id="farmaco-intervallo-minimo-ore"
            label="Limite minimo (ore)"
            value={form.intervallo_minimo_ore}
            onChange={(v) => updateField('intervallo_minimo_ore', v)}
            type="number"
            theme={t}
            warning={
              minimoInvalid
                ? 'Deve essere minore dell\u2019intervallo regolare'
                : null
            }
          />
        )}

        {isFissoDate && (
          <>
            {/* --- Sezione 3 (fisso_date): Date e orari ----------- */}
            <SectionHeading theme={t}>Date e orari</SectionHeading>
            {/* SENTINEL_PAR_22_158_UXE_NESTING -- R1: nesting righe sotto data + gerarchia bottoni + box periodo (presentazionale) */}

            <p className="text-xs italic" style={{ color: t.textSecondary }}>
              Aggiungi una riga per ogni assunzione: scegli la data e l'orario.
            </p>

            {/* SENTINEL_PAR_22_160_UXF_WIZARD -- UX-f: flusso guidato anziani (parallelo opt-in, inline) */}
            {!wizard && (
              <button
                type="button"
                onClick={wizardStart}
                data-testid="occorrenze-wizard-start"
                className="self-start text-sm font-semibold px-3 py-2 rounded-md border min-h-[44px]"
                style={{ background: t.modalBg, color: t.textPrimary, borderColor: t.textPrimary }}
              >
                Compilazione guidata
              </button>
            )}

            {wizard && (
              <GuidaDate
                guida={wizard}
                riepilogo={wizard.step === 'riepilogo'
                  ? testoRiepilogoGiorno(giornoEsteso(wizard.data, oggi), wizard.orari.filter(Boolean))
                  : null}
                onPatch={wizardPatch}
                onOra={wizardSetOra}
                onAvanti={wizardGoNext}
                onIndietro={wizardGoBack}
                onAnnulla={wizardCancel}
                onVaBene={wizardConfirmDay}
                onAltroGiorno={wizardStart}
                onFine={wizardCancel}
                theme={t}
              />
            )}

            <div className="flex flex-col gap-2">
              {occorrenzeGroups.map((item) => {
                if (item.kind === 'header') {
                  return (
                    <div
                      key={`occ-hdr-${item.data}`}
                      className="flex items-center justify-between mt-4 pb-1 border-b"
                      style={{ borderColor: t.tapBd }}
                    >
                      <span className="text-sm font-semibold" style={{ color: t.textPrimary }}>
                        {formatDataHeader(item.data)}
                      </span>
                      <span className="text-xs" style={{ color: t.textSecondary }}>
                        {item.count} {item.count === 1 ? 'orario' : 'orari'}
                      </span>
                    </div>
                  );
                }
                if (item.kind === 'add') {
                  return (
                    <button
                      key={`occ-add-${item.data}`}
                      type="button"
                      onClick={() => addOccorrenzaForData(item.data)}
                      className="self-start ml-3 text-xs font-medium px-1 py-0.5 rounded"
                      style={{ background: 'transparent', color: t.textSecondary }}
                    >
                      + orario
                    </button>
                  );
                }
                return (
                  <div
                    key={`occ-${item.i}`}
                    className="pl-3"
                    style={{ borderLeft: `2px solid ${t.tapBd}` }}
                  >
                    <OccorrenzaRow
                      index={item.i}
                      occorrenza={item.oc}
                      onChange={(name, value) => updateOccorrenza(item.i, name, value)}
                      onRemove={() => removeOccorrenza(item.i)}
                      theme={t}
                    />
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={addOccorrenza}
              className="self-start text-sm font-medium px-3 py-2 rounded-md border"
              style={{ background: t.textPrimary, color: t.modalBg, borderColor: t.textPrimary }}
            >
              + Aggiungi data
            </button>

            {form.occorrenze.length > 0 && fissoDateDerived.allFilled && !fissoDateDerived.hasDuplicate && (
              <div
                role="status"
                className="text-xs rounded-md border px-3 py-2"
                style={{ background: t.modalBg, borderColor: t.tapBd, color: t.textSecondary }}
              >
                Periodo: {fissoDateDerived.dataInizio} → {fissoDateDerived.dataFine}
                {' · '}Max dosi in un giorno: {fissoDateDerived.dosiGiornaliere}
              </div>
            )}

            {fissoDateDerived.hasDuplicate && (
              <p className="text-xs" role="status" style={{ color: t.red }}>
                Data e orario duplicati: ogni assunzione deve essere distinta.
              </p>
            )}

            {fissoDateDerived.distinctDates > DATE_MAX && (
              <p className="text-xs" role="status" style={{ color: t.red }}>
                Troppe date: massimo {DATE_MAX}.
              </p>
            )}

            {fissoDateDerived.hasPastInCreate && (
              <p className="text-xs" role="status" style={{ color: t.red }}>
                Le date non possono essere nel passato.
              </p>
            )}
          </>
        )}

        {!isFissoDate && (
        <>
        {/* P2 par.22.198-ter: extended -> riga statica al posto dell'input
            bloccato (input nascosto, non disabled).
            SENTINEL_PAR_22_198_TER_P2 */}
        {isExtendedForm ? (
          <p
            data-testid="farmaco-dosi-statica"
            role="status"
            className="text-sm rounded px-3 py-2 border"
            style={{
              background: t.modalBg,
              color: t.textSecondary,
              borderColor: t.tapBd,
            }}
          >
            Dosi giornaliere: 1 — fissata per intervalli oltre le 24 ore.
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            <label
              htmlFor="farmaco-dosi-giornaliere"
              className="text-sm font-medium"
              style={{ color: t.textPrimary }}
            >
              Dosi giornaliere
            </label>
            <input
              id="farmaco-dosi-giornaliere"
              type="number"
              value={form.dosi_giornaliere}
              onChange={(e) => updateDosi(e.target.value)}
              data-testid="farmaco-dosi-giornaliere-input"
              className="rounded px-3 py-2 border"
              style={{
                background: t.modalBg,
                color: t.textPrimary,
                borderColor: t.tapBd,
              }}
            />
          </div>
        )}

        {/* --- Sezione 3: Orari di assunzione ------------------- */}
        <SectionHeading theme={t}>Orari di assunzione</SectionHeading>

        {/* P3 par.22.198-ter: modalita' orari (D3).
            SENTINEL_PAR_22_198_TER_P3_UI
            P15-B (Q4=A): il gate `!isExtendedForm` e CADUTO. Il default
            derivato (`orariMode`) resta invariato e in extended le righe
            nascono gia tutte 'assoluto' (P3 azione 4), quindi il radio
            mostra 'Orari specifici' e il ritorno ad 'Ai pasti' e una
            scelta legittima: ripara una scopertura, non estende il
            dominio. SENTINEL_P15B_RADIO_GATE */}
        {isIntervallo && (
          <fieldset className="flex flex-col gap-1">
            <legend className="text-sm font-medium" style={{ color: t.textPrimary }}>
              Modalità orari
            </legend>
            <div className="flex gap-4 py-1">
              <label className="flex items-center gap-2" style={{ color: t.textPrimary }}>
                <input
                  type="radio"
                  name="orari_mode"
                  value="pasti"
                  checked={orariMode === 'pasti'}
                  onChange={() => switchOrariMode('pasti')}
                />
                <span>Ai pasti</span>
              </label>
              <label className="flex items-center gap-2" style={{ color: t.textPrimary }}>
                <input
                  type="radio"
                  name="orari_mode"
                  value="specifici"
                  checked={orariMode === 'specifici'}
                  onChange={() => switchOrariMode('specifici')}
                />
                <span>Orari specifici</span>
              </label>
            </div>
          </fieldset>
        )}

        {!profiloAttivo && (
          <p
            className="text-xs italic"
            role="status"
            style={{ color: t.textSecondary }}
          >
            Nessun profilo attivo — anteprima ora non disponibile.
          </p>
        )}

        {removedOrari.length > 0 && (
          <div
            role="status"
            className="text-base rounded pl-3 pr-1 flex items-center justify-between gap-4"
            style={{
              background: `${t.orange}22`,
              color: t.textPrimary,
              border: `1px solid ${t.orange}`,
            }}
          >
            <span>
              {removedOrari.length === 1
                ? '1 orario rimosso'
                : `${removedOrari.length} orari rimossi`}
            </span>
            <button
              type="button"
              onClick={undoTrim}
              className="underline font-semibold px-3"
              style={{ minHeight: 48, color: t.textPrimary, background: 'transparent' }}
            >
              Ripristina
            </button>
          </div>
        )}

        <div className="flex flex-col gap-2">
          {form.orari.map((orario, i) => (
            <OrarioRow
              key={`orario-${i}`}
              index={i}
              orario={orario}
              oraPreview={orariPreview[i]}
              onChange={(name, value) => updateOrarioField(i, name, value)}
              theme={t}
              /* P15-B (P6, DEV-2 s.6.255). SENTINEL_P15B_ORARIOROW_PROP */
              offsetLocked={isExtendedForm}
            />
          ))}
        </div>

        {orariOrderWarning && (
          <p
            className="text-xs"
            role="status"
            style={{ color: t.orange }}
          >
            {orariOrderWarning}
          </p>
        )}
        </>
        )}

        {/* --- Sezione 4: Avanzate ------------------------------ */}
        <SectionHeading theme={t}>Avanzate</SectionHeading>

        <FormSelect
          id="farmaco-relazione-pasto"
          label="Relazione con il pasto"
          value={form.relazione_pasto}
          onChange={(v) => updateField('relazione_pasto', v)}
          options={RELAZIONE_PASTO_OPTIONS}
          theme={t}
          required
        />
        <FormField
          id="farmaco-dettaglio-pasto"
          label="Dettaglio pasto"
          value={form.dettaglio_pasto}
          onChange={(v) => updateField('dettaglio_pasto', v)}
          type="text"
          theme={t}
        />
        {!isFissoDate && (
        <>
        <FormField
          id="farmaco-data-inizio"
          label="Data inizio"
          value={form.data_inizio}
          onChange={(v) => updateField('data_inizio', v)}
          type="date"
          theme={t}
          warning={
            mode === 'create' && form.data_inizio !== '' && form.data_inizio < oggi
              ? 'La data inizio non può essere nel passato'
              : null
          }
        />
        <FormField
          id="farmaco-data-fine"
          label="Data fine"
          value={form.data_fine}
          onChange={(v) => updateField('data_fine', v)}
          type="date"
          theme={t}
        />
        </>
        )}

        </>)}

        {/* T1 par.22.198-ter (P1/D1): Note sempre visibile — spostata da
            Avanzate per il form vergine Nome+Tipo+Note.
            SENTINEL_PAR_22_198_TER_NOTE */}
        <FormTextarea
          id="farmaco-note"
          label="Note"
          value={form.note}
          onChange={(v) => updateField('note', v)}
          theme={t}
        />

        {/* P14 par.22.198-ter (D4): avviso non bloccante dosi gia' trascorse.
            SENTINEL_PAR_22_198_TER_P14_UI */}
        {inizioIndietro && (
          <p
            className="text-base"
            role="status"
            data-testid="farmaco-past-doses-warning"
            style={{ color: t.textPrimary }}
          >
            {INIZIO_INDIETRO}
          </p>
        )}

        {mode === 'edit' && (
          <button
            ref={deleteTriggerRef}
            type="button"
            onClick={() => setDeleteConfirmOpen(true)}
            disabled={submitting}
            className="w-full mt-4 py-3 rounded-xl font-semibold border disabled:opacity-50"
            style={{
              minHeight: 48,
              fontSize: 16,
              background: t.modalBg,
              color: t.red,
              borderColor: t.red,
            }}
          >
            {ELIMINA_AZIONE}
          </button>
        )}

        {/* SENTINEL_FO_PIEDE_FERMO -- from the first thing the form has to say -- why "Salva"
            is off, a date that will not be in Oggi, a "Salva" not confirmed -- that text
            and the two buttons stay at the bottom edge of the form, whatever the scroll
            (Roberto, 2026-12-31). Sticky holds only in a direct child of the box that
            scrolls, so "Elimina" is out of here and keeps its place, 16 px above.
            The shadow is the 2rem of padding under it: on the iPhone a sticky box
            stops at the padding and not at the edge, and the text of the form was
            seen going by in the strip that is left (B26, Changelog Fase 3). */}
        <footer
          className={`flex flex-col gap-4 ${mode === 'edit' ? 'mt-1' : 'mt-4'} ${
            piedeFermo ? 'sticky bottom-0 z-20 -mx-5 px-5 pt-4 pb-3' : ''
          }`}
          style={piedeFermo ? {
            background: t.modalBg,
            borderTop: `1px solid ${t.tapBd}`,
            boxShadow: `0 2rem 0 ${t.modalBg}`,
          } : undefined}
        >
          {avvisoSalva && <AvvisoEsito testo={avvisoSalva} theme={t} />}
          {mancanti.length > 0 && (
            <div
              role="status"
              className="rounded-xl px-4 py-3 flex flex-col gap-3"
              style={{
                maxHeight: '40vh', overflowY: 'auto', fontSize: 16, lineHeight: 1.4,
                background: t.amberBg, color: t.amberTx, border: `1px solid ${t.amberTx}`,
              }}
            >
              {mancanti.map((d) => (
                <p key={`${d.giorno} ${d.ora}`}>{testoDataMancante(fattiDataMancante(d, oggi))}</p>
              ))}
            </div>
          )}
          {motivo !== null && (
            <p
              className="text-center"
              role="status"
              style={{ fontSize: 16, lineHeight: 1.4, color: t.textPrimary }}
            >
              {testoMotivoSalva(fattiMotivoSalva(motivo, oggi)) ?? (
                <>Compila i campi obbligatori (<span aria-hidden="true" className="text-red-500">*</span>)</>
              )}
            </p>
          )}
          <div className="flex gap-4">
            <button
              type="button"
              onClick={handleAnnulla}
              disabled={submitting}
              className="flex-1 py-3 rounded-xl font-semibold border disabled:opacity-50"
              style={{
                minHeight: 48,
                fontSize: 16,
                background: t.modalBg,
                color: t.textPrimary,
                borderColor: t.tapBd,
              }}
            >
              Annulla
            </button>
            <button
              ref={salvaTriggerRef}
              type="button"
              onClick={handleSalva}
              disabled={!canSave || submitting}
              className="flex-1 py-3 rounded-xl font-semibold disabled:opacity-50"
              style={{ minHeight: 48, fontSize: 16, background: t.blue, color: '#fff' }}
            >
              {submitting && !deleteConfirmOpen ? SALVA_IN_CORSO : SALVA_AZIONE}
            </button>
          </div>
        </footer>
      </div>

      {/* --- ConfirmModal: cascade extended trim (§6.185) ----------- */}
      <ConfirmModal
        open={cascadeConfirmOpen}
        triggerRef={salvaTriggerRef}
        title="Intervallo oltre le 24 ore"
        body={
          <p>
            Per intervalli oltre le 24 ore è prevista una sola dose per ciclo.
            {' '}
            {cascadeOrariCount === 1
              ? 'Verrà rimosso 1 orario aggiuntivo.'
              : `Verranno rimossi ${cascadeOrariCount} orari aggiuntivi.`}
            {' '}
            Confermi?
          </p>
        }
        confirmLabel="Conferma"
        cancelLabel="Annulla"
        onConfirm={confirmCascade}
        onCancel={cancelCascade}
      />

      {/* --- ConfirmModal: data_fine nel passato (§6.68) ------------ */}
      <ConfirmModal
        open={dataFineConfirmOpen}
        triggerRef={salvaTriggerRef}
        title={FINE_PASSATA_TITOLO}
        body={dataFinePendingPayload && (
          <>
            <p>{testoFinePassata(giornoEsteso(dataFinePendingPayload.farmacoData.data_fine, oggi))}</p>
            {daChiuderePrima(dataFinePendingPayload.farmacoData.data_fine)}
          </>
        )}
        grande
        confirmLabel="Conferma"
        cancelLabel="Annulla"
        onConfirm={confirmDataFine}
        onCancel={cancelDataFine}
      />

      {/* --- ConfirmModal: delete soft (§6.67) ---------------------- */}
      <ConfirmModal
        open={deleteConfirmOpen}
        triggerRef={deleteTriggerRef}
        title="Elimina farmaco?"
        body={
          <>
            <p>
              Vuoi eliminare <strong>{initial.nome || 'questo farmaco'}</strong>? {ELIMINA_CHE_COSA}
            </p>
            {deleteConfirmOpen && daChiuderePrima()}
            {avvisoElimina && <div className="mt-4"><AvvisoEsito testo={avvisoElimina} theme={t} /></div>}
          </>
        }
        grande
        attesa={submitting}
        confirmLabel={submitting ? ELIMINA_IN_CORSO : ELIMINA_AZIONE}
        cancelLabel="Annulla"
        danger={true}
        onConfirm={confirmDelete}
        onCancel={cancelDelete}
      />

      {/* --- UnsavedChangesModal: close path guard (§6.98) ---------- */}
      <UnsavedChangesModal
        open={unsavedConfirmOpen}
        onCancel={() => setUnsavedConfirmOpen(false)}
        onDiscard={() => {
          setUnsavedConfirmOpen(false);
          doAnnulla();
        }}
      />
    </div>
  );
}

// ============================================================
// Internal form helpers.
// ============================================================

function SectionHeading({ children, theme: t }) {
  return (
    <h4
      className="sticky top-0 -mx-5 px-5 py-2 mt-2 text-sm font-bold z-10"
      style={{
        background: t.modalBg,
        color: t.textPrimary,
        borderBottom: `1px solid ${t.tapBd}`,
      }}
    >
      {children}
    </h4>
  );
}
