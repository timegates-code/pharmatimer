/**
 * @fileoverview The log of the doses as this phone knows it, one row per dose (cause 5 of
 * the phase 1, warnings 6 and 15, 2027-01-01). No network, no database, no clock; it never
 * throws.
 *
 * What comes from the Mini may be older than what the phone already knows: a read of the
 * log takes its time, and meanwhile a registration may have been confirmed, or a read asked
 * later may have come back first. So every row has a number, the moment it was asked for or
 * confirmed, and these rules hold, for the plan on screen (state/actions.js) and for the
 * copy of the phone (data/repository/SyncRepository.js), which keep one of these each:
 *   1. a read covers neither a gesture that was on its way, or confirmed, after the read was
 *      asked, nor a read asked after it. One asked after the confirmation does cover it: a
 *      presa that another phone has undone opens again;
 *   2. a gesture that does not go through takes away its own rows, and no other;
 *   3. what the phone had when the Mini did not answer says nothing new: it takes the place
 *      of nothing that came from the Mini;
 *   4. a dose read by itself and found closed counts from then, as if its gesture had been
 *      confirmed: a log asked for meanwhile may have been read before the Mini wrote it.
 *
 * The rows of a gesture are the one of its dose, first, and sometimes the one of the dose
 * after, moved or put back. The second never opens a dose that is closed, as on the Mini
 * (log_assunzioni.py): it may come back late, when that dose has been taken too.
 * SENTINEL_QV_REGISTRO
 */

import { chiaveEsito } from './esitoRegistrazione.js';

/** @typedef {import('./types.js').LogAssunzione} Riga */

const STATI_CHIUSI = Object.freeze(['presa', 'saltata', 'sospesa']);

// SENTINEL_QV_MOMENTI -- one sequence of moments for the whole app: the guardian reads a dose
// again long after the tap, and the plan must be able to put what it has read in its place.
let momento = 0;

/** The next moment: every event takes one. @returns {number} */
export function adesso() {
  momento += 1;
  return momento;
}

const elenco = (righe) => (Array.isArray(righe) ? righe.filter(Boolean) : []);

/**
 * The rows of a gesture that stand on what is known of each dose.
 * SENTINEL_QV_NON_RIAPRE
 * @param {Riga[]} righe
 * @param {(chiave: string) => string|undefined} statoDi
 */
const valide = (righe, statoDi) => (
  elenco(righe).filter((l, i) => i === 0 || !STATI_CHIUSI.includes(statoDi(chiaveEsito(l))))
);

export function creaRegistro() {
  // `copia`: it is what the phone had. `confermata`: the moment the Mini last confirmed this
  // very dose, which the reads of the log that follow do not take away; 0 when it never did.
  /** @type {Map<string, {riga: Riga, numero: number, copia: boolean, confermata: number}>} */
  const note = new Map();
  /** The gestures with no answer yet, in the order of the taps. @type {Map<number, Riga[]>} */
  const inViaggio = new Map();

  /**
   * The Mini has confirmed these rows: a gesture, or a dose read by itself.
   * @param {Riga[]} righe the one of the dose first
   * @param {number} [quando] the moment it did; now, unless said. What was asked for after it
   *   stands
   * @returns {Riga[]} the ones that were taken in
   */
  function impara(righe, quando = adesso()) {
    const buone = valide(righe, (chiave) => note.get(chiave)?.riga.stato).filter((riga) => {
      const nota = note.get(chiaveEsito(riga));
      return nota === undefined || nota.copia || nota.numero <= quando;
    });
    for (const riga of buone) {
      const chiave = chiaveEsito(riga);
      // What the gesture does not carry stays: the id of the Mini, and when it was born.
      note.set(chiave, { riga: { ...note.get(chiave)?.riga, ...riga }, numero: quando, copia: false, confermata: quando });
    }
    return buone;
  }

  /**
   * A read comes back.
   * SENTINEL_QV_ACCOGLI
   * @param {number} chiesta what `chiedi` gave when it left
   * @param {Riga[]} righe
   * @param {{copia?: boolean, copre?: (riga: Riga) => boolean}} [come] `copia`: the Mini
   *   did not answer, and these are the rows the phone had. `copre`: whether this read
   *   would have brought the row, were it on the Mini; what it covers and does not bring
   *   is gone. It covers every row, unless said. An answer that is not a list is not an
   *   empty log: it says nothing, and takes nothing away
   */
  function accogli(chiesta, righe, { copia = false, copre = () => true } = {}) {
    if (!Array.isArray(righe)) return;
    const cede = (nota) => nota.copia || (!copia && nota.numero < chiesta);
    const lette = new Set();
    for (const riga of elenco(righe)) {
      const chiave = chiaveEsito(riga);
      lette.add(chiave);
      const nota = note.get(chiave);
      if (nota === undefined || cede(nota)) {
        note.set(chiave, { riga, numero: chiesta, copia, confermata: nota?.confermata ?? 0 });
      }
    }
    for (const [chiave, nota] of note) {
      if (!lette.has(chiave) && cede(nota) && copre(nota.riga)) note.delete(chiave);
    }
  }

  return {
    /** A read leaves now. @returns {number} for `accogli`, when it comes back */
    chiedi: adesso,

    accogli,
    impara,

    /**
     * Some doses read by themselves, to know how their gesture ended: the rows of their
     * farmaco on their day. They are a read like the others; but a dose asked for that the
     * Mini holds closed is confirmed now. The log may have been asked for after them and
     * answered before the gesture was written: it does not open again a presa that has just
     * been found. Only what was confirmed of that dose since they were asked for stands over
     * it: the person may have undone it in the meantime.
     * SENTINEL_QV_RILETTO
     * @param {number} chiesta the moment they were asked for, whoever asked
     * @param {Riga[]} righe
     * @param {{chieste: string[], copre?: (riga: Riga) => boolean}} di `chieste`: the doses
     *   asked for
     */
    riletto(chiesta, righe, { chieste, copre = () => false }) {
      accogli(chiesta, righe, { copre });
      for (const riga of elenco(righe)) {
        const chiave = chiaveEsito(riga);
        const trovata = chieste.includes(chiave) && STATI_CHIUSI.includes(riga.stato);
        if (trovata && note.get(chiave).confermata < chiesta) impara([riga]);
      }
    },

    /** What is known of the doses, each with its moment: for the `unisci` of another one. */
    note: (quali = () => true) => [...note.values()].filter(({ riga }) => quali(riga)),

    /**
     * What another one of these knows: of each dose stands what was said last.
     * SENTINEL_QV_UNISCI
     * @param {object[]} altre what its `note` gave
     */
    unisci(altre) {
      for (const nota of altre) {
        const chiave = chiaveEsito(nota.riga);
        const mia = note.get(chiave);
        if (mia === undefined || mia.copia || mia.numero < nota.numero) {
          note.set(chiave, { ...nota, confermata: Math.max(nota.confermata, mia?.confermata ?? 0) });
        }
      }
    },

    /** A gesture leaves, at the tap. @returns {number} its name, for `conferma` and `cade` */
    parte(righe) {
      const gesto = adesso();
      inViaggio.set(gesto, elenco(righe));
      return gesto;
    },

    /** The Mini has written it: `righe`, the ones it accepted and no other, and `quando`. */
    conferma(gesto, righe, quando) {
      inViaggio.delete(gesto);
      return impara(righe, quando);
    },

    /** It did not go through: its rows were never there. */
    cade(gesto) {
      inViaggio.delete(gesto);
    },

    /** The log now: what is known, and over it the gestures on their way. */
    righe(quali = () => true) {
      const ora = new Map([...note].map(([chiave, { riga }]) => [chiave, riga]));
      for (const sue of inViaggio.values()) {
        for (const riga of valide(sue, (chiave) => ora.get(chiave)?.stato)) ora.set(chiaveEsito(riga), riga);
      }
      return [...ora.values()].filter(quali);
    },

    /** The data of the phone were wiped. */
    svuota() {
      note.clear();
      inViaggio.clear();
    },
  };
}
