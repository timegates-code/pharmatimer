// Domain constants (from mockup v5 + spec).
export const TOLLERANZA_MIN = 15;
export const SOGLIA_PROMPT_RECUPERO = 30;

// Plan window — ieri + oggi + domani. AMB-5b2.D.
// Yesterday is kept in the plan so cross-midnight UNDO can still
// target a dose taken just before midnight. Tomorrow is kept as
// a single-day lookahead for next-dose preview.
export const PLAN_DAYS_BEFORE = 1;
export const PLAN_DAYS_AFTER = 1;
export const PLAN_TOTAL_DAYS = PLAN_DAYS_BEFORE + 1 + PLAN_DAYS_AFTER;

// Init fetches all farmaci (active + inactive) so the Config view
// can display inactive ones. Plan builder itself filters internally.
export const GET_FARMACI_SOLO_ATTIVI = true;

// Provider tick + rollover detect (AMB-6.G, Sessione 6)
export const TICK_INTERVAL_MS = 60_000;

// SENTINEL_S2A_CONSTANTS
// S2a, the registration with the Mini unreachable (decision 1 of 2026-11-12,
// waits of decision 8 and rule 4.1 B of 2026-12-20). The outbox drain and its
// two constants are gone: nothing is sent later by itself.
//
// ATTESA_REGISTRAZIONE_MS -- W, the longest a registration request is waited
// for before the outcome becomes uncertain. The request itself is not aborted
// (apiClient.js is locked): it stays OPEN and is followed to its end.
//
// ATTESA_RILETTURA_MS -- W2, the longest the reread of the dose and the
// external probe are waited for, together.
//
// MARGINE_NON_REGISTRATA_MS -- rule 4.1 B: a request that LEFT may still be
// written by the Mini after the phone closed or abandoned it, so "non
// registrata" is never concluded before W + this margin from the send, even
// after a restart. A request that never left is "non registrata" at once.
//
// RILETTURA_THROTTLE_MS -- minimum spacing between two trigger rereads.
export const ATTESA_REGISTRAZIONE_MS = 10_000;
export const ATTESA_RILETTURA_MS = 5_000;
export const MARGINE_NON_REGISTRATA_MS = 60_000;
export const RILETTURA_THROTTLE_MS = 60_000;

// RILETTURA_ELENCO_MS -- how often the list of the farmaci is read again while
// the end of a save is not known. Not the minute of the registrations: in a
// minute the person adds the farmaco a second time (Roberto, 2026-12-31).
export const RILETTURA_ELENCO_MS = 15_000;

// SENTINEL_S2B_N_PROVVISORIO
// S2b, condition 5 (decision 2 of S2; decision 15 of 2026-12-23): past T + n a
// dose that is not registered is no longer proposed "da prendere" nor "da
// recuperare", it can only be registered. n is PROVISIONAL: one value for every
// farmaco while the therapies are test data. Before the real intakes the
// doctor's or the pharmacist's n replaces it, farmaco by farmaco (STATO, Coda
// di rimedio). T is the instant of the reminders (domain/daRegistrare.js).
export const N_DA_REGISTRARE_MIN = 60;
