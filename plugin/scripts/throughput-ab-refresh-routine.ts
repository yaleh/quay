#!/usr/bin/env node --experimental-strip-types
// throughput-ab-refresh-routine.ts — GOAL-918 / AC-971: the main-metric carrier needs a WALL-CLOCK
// producer on a standing wheel.
//
// THE DEFECT (measured 2026-12-12T09:03Z, main checkout): AC-971's criterion reads
// `.quay/throughput-ab.json`'s `candidate.windowEnd` and goes red once that window ended more than
// 24h ago — but NOTHING in the repo re-measures the carrier. `grep -rn throughput-ab plugin/
// packages/ scripts/` hits only the producer, its unit test and the capability-catalog declaration
// (zero callers); `grep -n throughput plugin/freshness-producers.json` = 0 (that table is the
// FILE-ONLY commit-margin model and deliberately never executes a producer). Both producer tasks
// (`gap-goal918-throughput-ab-production-carrier` / `gap-goal918-exclusive-arm-window`) are already
// `done` ⇒ no future dispatch re-runs it either. AC-968 / AC-970 read only the artifact's FIELDS,
// so once written they stay true forever while the number they report freezes at the moment the
// optimization was first demonstrated. AC-971 is the only criterion that goes red on the wall
// clock, and it goes red BECAUSE nothing refreshes the carrier.
//
// THIS MODULE is that standing producer: a Layer-1b routine of the quality driver — the same
// declarative track as `arch_coverage_report` / `arch_cycle_report` / `design_evolution_readings` /
// `instrument_decay` / `adr-enforcement-report` (assembled in quality-gate-driver.ts, one Fact per
// round into `.quay/quality-round.jsonl`). Every DUE round it judges the carrier's age
// (`now − candidate.windowEnd`); when the age exceeds the declared threshold it runs
// `throughput-ab.ts` ONCE, validates the fresh measurement, and only then replaces the carrier.
//
// ── THE ROUND, IN ORDER (every early return names WHICH gate stopped it) ────────────────────────
//   ① a malformed `loop.throughput_ab_refresh:` section        ⇒ `failed` (fail-closed), zero spawn
//   ② `enabled:false` (kill switch)                            ⇒ `not-evaluated:disabled`, zero spawn
//   ③ carrier absent                                           ⇒ `not-evaluated:no-carrier`, zero spawn
//   ④ carrier unreadable (unreadable / not JSON / no parseable
//      `candidate.windowEnd`)                                  ⇒ `not-evaluated:carrier-unreadable`, zero spawn
//   ⑤ foreign `schema`                                         ⇒ `not-evaluated:foreign-schema`, zero spawn
//   ⑤b producer identity (`AC-977`) — the carrier's `producerBinding.producerSha` vs the blob id of
//      `<PRODUCER_REL>` (under `<root>`, the same reading the producer binds) READ THIS ROUND via
//      `git hash-object`. `mismatch` / absent / malformed ⇒ the round is DUE even when the age is
//      under the threshold; `unavailable` (the identity cannot be read at all) is its OWN state and
//      never counts as a match — it falls back to the age gate alone. A NEW on-disk producer blob
//      also bypasses ⑧ ONCE (the same state-change bypass ⑤d has — see ⑧ below).
//   ⑤c measurement (`AC-979`) — the carrier's top-level `evaluated`, read as THREE states
//      (`evaluated` / `not-evaluated` / `unknown`). `not-evaluated` (the producer's
//      `evaluated:false` + `reason`) and `unknown` (absent field / unreadable / foreign schema) both
//      make the round DUE with trigger `carrier-not-evaluated`; ⛔ only the literal `true` may read
//      as current, so a young `evaluated:false` document can no longer look fresh.
//   ⑤d goal-outcome AC set — the carrier's `goalOutcome.notMet` vs the AC ids `goals/*.md` says are
//      `status: active` under the goal NOW, compared as SETS. `mismatch` makes the round DUE with
//      trigger `goal-outcome-ac-set` (and bypasses ⑧ ONCE per observed mismatch — see below);
//      `match` does not; `carrier-unreadable` / `goal-set-unreadable` are their own states and do
//      not fabricate a due-ness.
//   ⑥ `age <= T` AND the binding matches (or is unavailable) AND the carrier is a measurement AND
//      the published AC set still equals the live one AND no write-path invalidation marker is newer
//      than the carrier                      ⇒ verified, `action:"current"`, zero spawn
//   ⑦ halted                                                   ⇒ `not-evaluated`, zero spawn (halt gates the SPAWN)
//   ⑧ within the durable attempt window                        ⇒ `not-evaluated`, `action:"not-due"`, zero spawn
//      (THREE exceptions, all STATE-CHANGE triggers rather than overrides: ⑤d's AC-set mismatch,
//       ⑤b's producer-identity mismatch and ⑤e's fresh write-path invalidation marker. The FIRST
//       time a given observation is seen it bypasses the window, because waiting out the interval
//       would leave an already-stale carrier published for up to `interval`; the observed signature
//       (or, for ⑤e, the marker's own `ts`) is stamped next to the attempt so the SAME
//       observation never bypasses twice — the spawn storm bound of ⑧ is preserved)
//   ⑨ otherwise: spawn the producer EXACTLY ONCE and:
//        · producer unresolvable / non-zero exit / timeout     ⇒ `failed:<named reason>`, carrier untouched
//        · stdout not JSON / `evaluated:false`                 ⇒ `failed:<producer reason>`, carrier untouched
//        · `candidate.windowEnd` unparseable                  ⇒ `failed:window-end-unparseable`, carrier untouched
//        · window end NOT strictly later than the incumbent    ⇒ `failed:stale-window`, carrier untouched
//        · all three hold ⇒ atomic rename staging → carrier    ⇒ verified, `action:"refreshed"`
//
// ── A STOPPED ROUND WRITES NOTHING (RoutineRunContext.signal) ────────────────────────────────────
// The quality driver's stop grace ABANDONS a round that does not settle within `graceMs` and records
// that its Facts are not part of the (stopped) round, warning that "any write it still performs after
// this point may land on disk". This routine used to ignore `ctx.signal` entirely, so a round
// abandoned while the ~35s producer was in flight would still `rename(2)` the fresh measurement onto
// the carrier — publishing a NEW carrier whose `goal-outcome-disposition` Fact is never recorded (the
// round that would have carried it was already closed) ⇒ a live carrier no completed round describes
// (AC-988). The signal is the ONLY channel that tells a running round it was abandoned, so observing
// it is this routine's obligation. At each reachable interruptible boundary — the round head, and the
// moment the producer settles BEFORE the staging write and the promotion — an aborted signal answers
// `not-evaluated: stopped-mid-round` (the shared `STOPPED_MID_ROUND` token the driver keys on) and
// writes NOTHING: no staging artifact, no rename, carrier byte-identical.
// ⛔ Never `verified`/`refreshed`: a half round and a completed round must not share a shape (3b).
// ⛔ The durable attempt window is still advanced when the producer ALREADY RAN — that spend is real,
// so a stopped round is not a refunded round; only a stop observed at the round head leaves the
// window alone (nothing was attempted ⇒ the next round is free to re-measure).
// ⛔ The producer is invoked read-only (`--no-write`), so the run's only possible disk effect on the
// carrier is the promotion — which is exactly what this gate removes.
//
// ── WHY THE PRODUCER *IDENTITY* IS A SECOND DUE CLOCK (AC-977) ─────────────────────────────────
// The age gate can only see TIME. A producer source change (the fix that landed 64 min after the
// carrier was written — see goals/AC-977's origin) leaves the carrier's numbers superseded while
// its `candidate.windowEnd` is still minutes old, so the age gate answers `current` and the stale
// numbers keep being read as a live measurement. AC-977 makes the carrier carry
// `producerBinding.producerSha`; this module is the only mechanism that can RE-MEASURE, so it must
// read the same identity and treat a carrier that does not bind the producer ON DISK NOW as NOT
// current — regardless of age. The comparison is five-valued (see `classifyProducerIdentity`):
// `unavailable` (identity unreadable) is NOT `match`; it falls back to the age gate and the Fact
// says so, because "could not judge" must not share a shape with "judged current" (hard rule 3b).
// The durable interval window still rate-limits a REPEATED spawn (a failed re-measure must not
// become a duty cycle), but a NEW producer blob is a state change, not an interval: it bypasses ⑧
// ONCE (the same discipline as ⑤d), so a source change becomes visible in the SAME round instead of
// up to one interval later — the red window ⑤b exists to close (measured 2026-12-15T12:31:10.571Z:
// identity `mismatch` was judged due, and the 120m window still swallowed the spawn).
// The fresh measurement is validated to BIND the on-disk producer BEFORE the rename: promoting a
// carrier that would still read as superseded is refused (`failed:producer-binding-*`), which is
// what keeps "the fix landed but was never run" from hiding behind a successful spawn.
//
// ── WHY "THE CARRIER IS YOUNG" IS NOT "THE CARRIER IS A MEASUREMENT" (AC-979) ──────────────────
// The age gate reads ONE field (`candidate.windowEnd`) and the identity gate reads ONE block. Neither
// can see whether the document those came from is a measurement at all: the producer writes
// `evaluated:false` + `reason:"candidate-sample-too-small"` whenever its window is unusable, and the
// documented `--out .quay/throughput-ab.json` write refreshes `candidate.windowEnd` even then. So a
// `evaluated:false` carrier minutes old would be read as `current`/`verified`, zero spawn — washing
// AC-979 (and AC-971's wall-clock freshness) green on a document that measured nothing. This module
// therefore reads the top-level `evaluated` as a THREE-STATE enum (`evaluated` / `not-evaluated` /
// `unknown`; ⛔ `unknown` never becomes `evaluated`) and refuses `current` unless it is `evaluated`.
// It changes NO producer, NO threshold and NO sampling rule — only what "verified" is allowed to mean.
//
// ── WHY "THE CARRIER IS FRESH" IS NOT "THE GOAL OUTCOME IS CURRENT" (⑤d) ──────────────────────
// `goalOutcome` (AC-981) is a READING derived at BUILD time: `notMet` is the list of AC ids that
// `goals/*.md` said were `status: active` at the moment the producer ran. Its staleness is invisible
// to all three gates above — the window can be minutes young, the producer source can be unchanged,
// and the document can be a real `evaluated:true` measurement — so an AC activated between two
// windows leaves the block naming the OLD set while every round reports `action:"current"`.
// Measured 2026-12-13T18:03Z: the live carrier's `notMet` still listed AC-973 / AC-981 after both
// had been achieved, and AC-981 (whose entire criterion reads that block) was red with no mechanism
// able to see why. This gate compares the two SETS the block was derived from (the carrier's
// published `notMet` and the live `status: active` set, both read through the producer's own reader
// and goal id) and treats disagreement as its own due reason. It re-measures; it does not adjudicate
// — the verdict stays the producer's (see "NOT A JUDGE").
// ⛔ ⑤d compares `notMet` ONLY. Since AC-987 the producer also publishes
// `goalOutcome.contradictedAchieved` (ACHIEVED ACs its own guardrail criterion refutes); that field
// is DELIBERATELY outside the set this gate reads. Folding a refuted-achieved id into `notMet` would
// make every round a set mismatch — i.e. a re-measure duty cycle bought by mislabelling an achieved
// AC as outstanding — and the new field is where that fact belongs instead.
//
// ── WHY ⑤d ALONE IS NOT ENOUGH (⑤e, tasks/gap-goal918-carrier-invalidation-on-ac-status-write) ───
// ⑤d compares the two sets WHEN A ROUND RUNS, and a round runs on the routine's own cadence. So an
// AC activated moments after a round still leaves the carrier stale until the NEXT round — and the
// measured episode that motivated this gate (AC-983, 2026-12-13T22:08:58Z → 23:02:53Z) shows what
// that costs: 8 AC-981 fail events over 54 minutes, with the round that COULD have noticed running
// at 22:23:43 and answering `current` because that process was still executing pre-⑤d code and the
// only gate that eventually fired was `age` at 6.37h. The write path is the one place that knows the
// change happened AT THE MOMENT it happens, so Core's goal store appends a marker (timestamp + the
// active-set signature at that instant) before `write()` returns. This gate reads it: a PENDING
// marker NEWER than the carrier's `candidate.windowEnd` is proof the derived block cannot contain
// that change, whatever `age` / `interval` / the durable window say. On a successful rebuild the
// marker is CONSUMED (appended, never rewritten) so it forces exactly once.
// ⛔ Still ONE writer: the routine remains the carrier's only writer; ⑤e changes only WHEN it is due.
// ⛔ Residual, named: the marker closes the "the routine did not know" half, NOT the "no round is
// running" half — a marker written just after a round is acted on by the next one, so the closed
// window is bounded by the routine's evaluation cadence (measured 13-43 min in the production
// workspace), not by zero.
//
// ── WHY THE PRODUCER IS INVOKED READ-ONLY, AND THE ROUTINE WRITES THE STAGING ARTIFACT ─────────
// AC(b) pins the invocation as bearing `--root <root>` and `--out <root>/.quay/throughput-ab.json`;
// AC(c)/(d) pin the harder property that a FAILED re-measure must leave the production carrier's
// BYTES UNCHANGED. Those two are only jointly satisfiable if the producer never holds a write handle
// on the carrier: this routine therefore invokes it in its documented read-only mode
// (`--no-write --json`, the same form AC5 exercises by hand), writes the returned document to
// `<root>/.quay/throughput-ab.staging.json`, validates it, and only then `rename(2)`s it onto the
// carrier. So a producer that exits non-zero, times out, or answers `evaluated:false` can never
// overwrite the carrier — the failure lives in the round Fact (and, when the producer did produce a
// document, in the staging artifact for inspection), never in a "carrier is fresh again" reading.
// ⛔ The one thing this module must never do is write `action:"refreshed"` because a re-measure
// failed: that would wash AC-971 green and turn GOAL-918's headline number into a snapshot.
//
// ── THE THRESHOLD IS A FUNCTION, NOT A MAGIC NUMBER ────────────────────────────────────────────
// `T + I + W <= 18h`, where T = the carrier's max age, I = this routine's interval, and W = the
// producer's MEASURED wall clock (34.7s = 0.0096h, measured 2026-12-12 on the main checkout; see
// PRODUCER_WALLCLOCK_HOURS). 18h leaves >= 6h of margin under AC-971's 24h. Defaults
// T = 6h, I = 120m give 6 + 2 + 0.0096 = 8.01h — even if the driver is down for ~15h between two
// refreshes the carrier cannot reach 24h. Cost is ~35s / 2h ≈ 7 min/day. A config that would break
// the inequality is REFUSED with a named error (the bound is load-bearing in production, not only in
// the unit test).
//
// ── DEFAULT-ON, CONDITIONED ON THE CARRIER EXISTING ────────────────────────────────────────────
// The routine is assembled when `.quay/throughput-ab.json` exists OR `loop.throughput_ab_refresh:`
// is declared. The carrier's existence IS the declaration that this workspace's main metric depends
// on it (the `adr-enforcement-report` precedent: an already-declared thing must not need a second
// declaration to be enforced). The optional section only tunes `interval` / `max_age_hours` or is
// the kill switch. ⛔ `.quay/config.yml` is NOT the switch, because it is gitignored workspace state:
// a fix that only works where someone edited an untracked file lands in "code supports it,
// production never switched it on" — exactly the shape this task exists to remove.
//
// ── NOT A JUDGE ────────────────────────────────────────────────────────────────────────────────
// This routine only WRITES the carrier. AC-968 / AC-970 / AC-971 are still adjudicated by the
// goal-driver reading it — producer and judge stay separate (hard rule 4: the thing that produces
// the reading never certifies it).
//
// ── THE CARRIER'S VERDICT GETS A DISPOSITION RECORD (AC-988) ──────────────────────────────────
// Every ENABLED invocation also emits a `goal-outcome-disposition` Fact carrying the carrier's
// `goalOutcome.goal` + `goalOutcome.verdict` verbatim (built by `buildGoalOutcomeDispositionFact`,
// section "THE GOAL-LEVEL VERDICT NEEDS AN ADDRESSEE" below). It exists because the block's only
// consumer used to be ⑤d, which reads `notMet` as a re-measure clock — so a `not-achieved`
// conclusion had no record and no addressee. The Fact COPIES the verdict (⛔ re-derives nothing) and
// is `recorded` only for an evaluated, vocabulary-valid verdict; every other state is a named
// `not-evaluated`. The kill switch suppresses it: a disabled routine must not keep producing a live
// reading.
//
// ⚠️ THE FACT IS A RECORD, NOT THE ADDRESSEE ITSELF. The consumer that turns this verdict into an
// ACTION lives in `goal-driver.ts` (`readGoalOutcomeDisposition` /
// `consumeGoalOutcomeDisposition`, tasks/gap-meta-goaloutcomedispositionconsumer): it calls THIS
// module's `readThroughputAbCarrier` + `buildGoalOutcomeDispositionFact` and then decides
// (`escalate-needs-human` for a live `not-achieved` goal). ⛔ It does NOT read the Fact rows back out
// of `.quay/quality-round.jsonl`: a row there is a snapshot of whenever the QUALITY driver last ran,
// so a consumer in another process could act on a conclusion older than the carrier it can read
// itself. One reader + one builder, both re-used ⇒ the two records cannot drift apart.
//
// ⛔ Not on the fan-in / scoped-gate / CI hot path: it spawns a 35s git-reading producer and is
// only reachable from the quality driver's routine table.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { isDue } from "./routine-scheduler.ts";
import { kernelSiblingArgv, runAsync, stampFactOutcome, STOPPED_MID_ROUND, type Fact, type RoutineSpec } from "./driver-runtime.ts";
import { ROUTINE_LAST_RUN_REL, readLastRunMap, writeLastRun } from "./probe-routine.ts";
// `.quay/config.yml` loop-section envelope + its three-state contract (semantic-dedup-scan finding
// `discovery-config-reader-template`) — shared, never re-implemented at a call site.
import { readLoopSectionConfig, parseDeclaredRoutineSection } from "./loop-section-config.ts";
// ⑤d reads the SAME goal-AC facts the producer publishes in `goalOutcome.notMet`. Imported (never
// re-parsed here) so the staleness comparison can never drift from the derivation that wrote the
// block: one goal id, one frontmatter reader, one `status: active` filter.
// `GOAL_OUTCOME_VERDICTS` is imported for the same reason (AC-988): "is this a verdict the producer
// can emit" must have ONE spelling — a local copy would let a new producer verdict read as unreadable.
import { GOAL_ID, GOAL_OUTCOME_VERDICTS, readGoalAcFactsSync } from "./throughput-ab.ts";
// ⑤e — the WRITE-PATH invalidation marker (tasks/gap-goal918-carrier-invalidation-on-ac-status-write).
// The AC status write (Core's goal store) appends it; this routine reads and consumes it. Imported
// from Core (⛔ never re-implemented here) so "what counts as a fresh marker" has ONE definition —
// the same discipline as ⑤d's shared goal-AC reader above.
import {
  consumeGoalOutcomeInvalidation,
  goalOutcomeInvalidationForcesRemeasure,
  readGoalOutcomeInvalidation,
  type GoalOutcomeInvalidationReading,
} from "../../packages/quay/src/core/goal-outcome-invalidation.ts";
// The ONE "plain object, recognised without coercion" narrowing (kernel leaf, semantic-dedup-scan
// finding `asrecord-pair`). Imported, ⛔ never re-spelled inline: AC-1100's incumbent-block read below
// needs exactly this question answered, and a second copy of the three-conjunct body would be a second
// home for it — which `packages/quay/test/kernel-record-narrow.test.mjs` ①a reds on, wherever the copy
// sits (a module-level declaration OR an inline use, since the finding's predicate is byte-identical).
import { recordOrNull } from "../../packages/quay/src/kernel/plain-record.ts";

/** The routine's name — ONE key in `.quay/routine-last-run.json` (shared map; names never collide). */
export const ROUTINE_NAME = "throughput-ab-refresh";

/** The carrier AC-971 reads (gitignored; `.gitignore` carries the per-carrier rule). */
export const CARRIER_REL = path.posix.join(".quay", "throughput-ab.json");

/** Where a fresh measurement lands before validation. Same directory as the carrier so the
 *  promotion is a single-filesystem `rename(2)` (no EXDEV, no partially-written carrier). */
export const STAGING_REL = path.posix.join(".quay", "throughput-ab.staging.json");

/** The producer's declared `schema` (plugin/scripts/throughput-ab.ts). A carrier carrying anything
 *  else is not this routine's artifact — reported as `foreign-schema`, never overwritten. */
export const CARRIER_SCHEMA = "quay.goal918-throughput-ab";

/** The producer this routine runs — resolved through the kernel's own script dir, never as a path
 *  under the workspace root (that path exists only in quay's own checkout). */
export const PRODUCER_SIBLING = "throughput-ab.ts";

/** The producer's path INSIDE the workspace root — the literal AC-977's criterion hashes and the
 *  producer itself binds (`producerBinding.producerPath`). ⛔ Not a spawn path: the spawn is
 *  `PRODUCER_SIBLING` through the kernel. This one exists only to READ the source identity. */
export const PRODUCER_REL = "plugin/scripts/throughput-ab.ts";

/** A git BLOB id (sha1) — the only shape a producer identity is allowed to have. */
export const PRODUCER_SHA_RE = /^[0-9a-f]{40}$/;

/** The carrier's maximum age before a re-measure is due. 6h (see the header's inequality). */
export const DEFAULT_MAX_AGE_HOURS = 6;

/** Default cadence: every 2h. Rounding up costs ~7 min/day of producer wall clock. */
export const DEFAULT_INTERVAL_MINUTES = 120;
export const INTERVAL_FLOOR_MINUTES = 60;

/** The producer's MEASURED wall clock: 34.7s = 0.0096h (2026-12-12, main checkout, warm page
 *  cache; the `--no-write` read-only form AC5 exercises). ⛔ Not a guess — the threshold inequality
 *  `T + I + W <= 18h` is only meaningful with a measured W. */
export const PRODUCER_WALLCLOCK_HOURS = 34.7 / 3600;

/** The margin the inequality must stay under (AC-971's 24h minus >= 6h of slack). */
export const THRESHOLD_BUDGET_HOURS = 18;

/** Spawn bound: 300s ≈ 8.6x the measured 34.7s. A producer that exceeds it is `failed:timeout`
 *  (never "slow but healthy"). */
export const PRODUCER_TIMEOUT_MS = 300_000;

/** `T + I/60 + W` — the worst-case carrier age at the moment the NEXT refresh lands, in hours.
 *  Exported so the unit test can prove the inequality is falsifiable (a mutated T/I/W goes red)
 *  instead of restating a constant. */
export function refreshBudgetHours(args: {
  maxAgeHours: number;
  intervalMinutes: number;
  producerWallclockHours: number;
}): number {
  return args.maxAgeHours + args.intervalMinutes / 60 + args.producerWallclockHours;
}

/** Does this (T, I, W) triple keep the carrier inside AC-971's 24h with the declared margin? */
export function withinThresholdBudget(args: {
  maxAgeHours: number;
  intervalMinutes: number;
  producerWallclockHours: number;
}): boolean {
  return refreshBudgetHours(args) <= THRESHOLD_BUDGET_HOURS;
}

// ── config: `.quay/config.yml` `loop.throughput_ab_refresh:` ──────────────────────────────────────
export interface ThroughputAbRefreshConfig {
  enabled: boolean;
  intervalMinutes: number;
  maxAgeHours: number;
}
export interface ThroughputAbRefreshConfigRead {
  present: boolean;
  config: ThroughputAbRefreshConfig | null;
  error: string | null;
}

const configBad = (why: string): string => `FAIL-CLOSED: loop.throughput_ab_refresh ${why}`;

/** Parse ONE `loop.throughput_ab_refresh:` section. `enabled` is REQUIRED and boolean (sibling
 *  grammar: a section that cannot say whether it is on is a bad declaration, not a default);
 *  `interval` is `interval:<N>m` with N >= the floor; `max_age_hours` is a positive finite number
 *  whose resulting `T + I/60 + W` must stay inside the budget — a threshold that cannot keep the
 *  carrier fresh is REFUSED, never silently clamped.
 *  The cadence grammar lives ONCE in `parseDeclaredRoutineSection`; this call site keeps only its
 *  section key, its floor, and the config object it builds from the resolved cadence. */
export function parseThroughputAbRefreshSection(raw: unknown): { config: ThroughputAbRefreshConfig | null; error: string | null } {
  const declared = parseDeclaredRoutineSection(raw, {
    sectionName: "throughput_ab_refresh",
    floorMinutes: INTERVAL_FLOOR_MINUTES,
    floorReason: "refused, not silently rounded",
    defaultMinutes: DEFAULT_INTERVAL_MINUTES,
    failClosed: true,
  });
  if (declared.state === "refused") return { config: null, error: declared.error };
  // A DISABLED section still carries a cadence: "off" is a declaration an operator made, ⛔ not the
  // same shape as "declared but unusable" (硬规则 3b).
  if (declared.state === "disabled") {
    return { config: { enabled: false, intervalMinutes: DEFAULT_INTERVAL_MINUTES, maxAgeHours: DEFAULT_MAX_AGE_HOURS }, error: null };
  }
  const intervalMinutes = declared.minutes;
  const rec = raw as Record<string, unknown>;
  let maxAgeHours = DEFAULT_MAX_AGE_HOURS;
  if (rec.max_age_hours !== undefined && rec.max_age_hours !== null) {
    if (typeof rec.max_age_hours !== "number" || !Number.isFinite(rec.max_age_hours) || rec.max_age_hours <= 0) {
      return { config: null, error: configBad(`'max_age_hours' must be a positive finite number (got ${JSON.stringify(rec.max_age_hours)})`) };
    }
    maxAgeHours = rec.max_age_hours;
  }
  const budget = refreshBudgetHours({ maxAgeHours, intervalMinutes, producerWallclockHours: PRODUCER_WALLCLOCK_HOURS });
  if (!withinThresholdBudget({ maxAgeHours, intervalMinutes, producerWallclockHours: PRODUCER_WALLCLOCK_HOURS })) {
    return {
      config: null,
      error: configBad(
        `T + I/60 + W = ${maxAgeHours} + ${intervalMinutes}/60 + ${PRODUCER_WALLCLOCK_HOURS.toFixed(4)} = ${budget.toFixed(4)}h exceeds the ${THRESHOLD_BUDGET_HOURS}h budget ` +
          `(AC-971's 24h needs >= ${(24 - THRESHOLD_BUDGET_HOURS).toFixed(0)}h of slack) — refused`,
      ),
    };
  }
  return { config: { enabled: true, intervalMinutes, maxAgeHours }, error: null };
}

/** Read `.quay/config.yml` `loop.throughput_ab_refresh:`. No config / no `loop:` / no section ⇒
 *  `present:false` (the routine is still assembled when the carrier exists — see the header).
 *  Malformed YAML or a bad section ⇒ `present:true` + `error` (fail-closed, and OBSERVABLE). */
export function readThroughputAbRefreshConfig(workspaceRoot: string): ThroughputAbRefreshConfigRead {
  return readLoopSectionConfig(workspaceRoot, "throughput_ab_refresh", parseThroughputAbRefreshSection);
}

// ── the carrier read (five-valued: ok / missing / unreadable / foreign-schema) ───────────────────
/** Is this document a MEASUREMENT at all? Three states, never a boolean (hard rule 3/3b): the
 *  producer writes `evaluated:false` + a reason when its window could not be evaluated
 *  (`candidate-sample-too-small` on the live carrier, 2026-12-13). Such a document is a real
 *  artifact with a real `candidate.windowEnd` — it just is not a measurement. `unknown` (absent /
 *  non-boolean / unreadable) is its OWN state: ⛔ it never falls back to `evaluated`, because
 *  "could not tell whether this is a measurement" must not share a shape with "it is one". */
export type CarrierMeasurement = "evaluated" | "not-evaluated" | "unknown";

/** Read the document's top-level `evaluated` as the three-state enum. Pure. */
export function readCarrierMeasurement(doc: Record<string, unknown> | null | undefined): CarrierMeasurement {
  const evaluated = doc?.evaluated;
  if (evaluated === true) return "evaluated";
  if (evaluated === false) return "not-evaluated";
  return "unknown";
}

export interface CarrierRead {
  /** Enumerated, never boolean (hard rule 3): "could not read it" must not share a shape with
   *  "read it and it's fine". */
  state: "ok" | "missing" | "unreadable" | "foreign-schema";
  /** The AC-971 reason token that names this state (`no-carrier` / `carrier-unreadable` /
   *  `foreign-schema`); null when `state === "ok"`. */
  reason: string | null;
  detail: string | null;
  carrier: Record<string, unknown> | null;
  windowEnd: string | null;
  windowEndMs: number | null;
  /** Is the carrier a MEASUREMENT (`evaluated:true`), a non-measurement (`evaluated:false`) or
   *  unauditable (absent field / unreadable / foreign schema — all `unknown`)? The age gate alone
   *  cannot see this: a young `evaluated:false` carrier would otherwise read as `current`. */
  measurement: CarrierMeasurement;
  /** The carrier's bytes as read — the unit test uses this to prove a failed re-measure left them
   *  byte-identical. */
  raw: string | null;
}

/** Read + validate the carrier. Reads ONLY (never writes): the caller decides the round's fate. */
export function readThroughputAbCarrier(root: string): CarrierRead {
  const carrierPath = path.join(path.resolve(root), CARRIER_REL);
  let raw: string;
  try {
    raw = fs.readFileSync(carrierPath, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") {
      return { state: "missing", reason: "no-carrier", detail: `${CARRIER_REL} does not exist`, carrier: null, windowEnd: null, windowEndMs: null, measurement: "unknown", raw: null };
    }
    return { state: "unreadable", reason: "carrier-unreadable", detail: `cannot read ${CARRIER_REL} — ${(e as Error).message}`, carrier: null, windowEnd: null, windowEndMs: null, measurement: "unknown", raw: null };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { state: "unreadable", reason: "carrier-unreadable", detail: `${CARRIER_REL} is not JSON — ${(e as Error).message}`, carrier: null, windowEnd: null, windowEndMs: null, measurement: "unknown", raw };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { state: "unreadable", reason: "carrier-unreadable", detail: `${CARRIER_REL} is not a JSON object`, carrier: null, windowEnd: null, windowEndMs: null, measurement: "unknown", raw };
  }
  const carrier = parsed as Record<string, unknown>;
  if (carrier.schema !== CARRIER_SCHEMA) {
    return {
      state: "foreign-schema",
      reason: "foreign-schema",
      detail: `${CARRIER_REL} declares schema ${JSON.stringify(carrier.schema ?? null)}, not ${JSON.stringify(CARRIER_SCHEMA)} — not this routine's artifact`,
      carrier, windowEnd: null, windowEndMs: null, measurement: "unknown", raw,
    };
  }
  const candidate = carrier.candidate && typeof carrier.candidate === "object" && !Array.isArray(carrier.candidate)
    ? (carrier.candidate as Record<string, unknown>)
    : null;
  const windowEndRaw = candidate?.windowEnd;
  const windowEndMs = typeof windowEndRaw === "string" ? Date.parse(windowEndRaw) : NaN;
  if (!Number.isFinite(windowEndMs)) {
    return {
      state: "unreadable",
      reason: "carrier-unreadable",
      detail: `${CARRIER_REL} carries no parseable candidate.windowEnd (got ${JSON.stringify(windowEndRaw ?? null)}) — its age cannot be judged`,
      carrier, windowEnd: null, windowEndMs: null, measurement: "unknown", raw,
    };
  }
  return { state: "ok", reason: null, detail: null, carrier, windowEnd: String(windowEndRaw), windowEndMs, measurement: readCarrierMeasurement(carrier), raw };
}

// ── the producer identity the carrier binds, vs the producer ON DISK NOW (AC-977) ────────────────
/** The `producerBinding` block read off a carrier (or a fresh producer document). Three states, and
 *  they do not share a shape (hard rule 3b): `absent` (no block, or `producerSha: null` — the
 *  producer's own "unbound" answer) vs `malformed` (a non-null claim that is not 40-hex) vs
 *  `bound`. ⛔ `absent` never silently becomes "matches an older producer". */
export interface ProducerBindingRead {
  /** The 40-hex blob id the document binds; null unless `state === "bound"`. */
  sha: string | null;
  state: "bound" | "absent" | "malformed";
  detail: string | null;
}

/** Read the `producerBinding` block from a parsed carrier / fresh-production document. Pure. */
export function readProducerBindingBlock(doc: Record<string, unknown> | null | undefined): ProducerBindingRead {
  const raw = doc?.producerBinding;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { sha: null, state: "absent", detail: doc ? "carries no producerBinding block" : "no carrier document" };
  }
  const sha = (raw as Record<string, unknown>).producerSha;
  if (typeof sha === "string" && PRODUCER_SHA_RE.test(sha)) return { sha, state: "bound", detail: null };
  if (sha === null || sha === undefined) return { sha: null, state: "absent", detail: "producerBinding.producerSha is null/absent" };
  return { sha: null, state: "malformed", detail: `producerBinding.producerSha is ${JSON.stringify(sha)} — not a 40-hex blob id` };
}

/** The on-disk producer's identity. `unreadable` is its OWN state — an unusable git, a missing
 *  producer file, or a non-blob answer must not read as `bound` (hard rule 3b). */
export interface ProducerIdentityRead {
  sha: string | null;
  state: "bound" | "unreadable";
  detail: string | null;
}

/** Read `<PRODUCER_REL>` (under `<root>`)'s git blob id EXACTLY the way the producer binds it
 *  (`git -C <root> hash-object <PRODUCER_REL>`). Never throws. */
export function readProducerIdentity(root: string): ProducerIdentityRead {
  const abs = path.resolve(root);
  try {
    const out = execFileSync("git", ["-C", abs, "hash-object", PRODUCER_REL], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (PRODUCER_SHA_RE.test(out)) return { sha: out, state: "bound", detail: null };
    return { sha: null, state: "unreadable", detail: `git hash-object answered ${JSON.stringify(out.slice(0, 80))} — not a 40-hex blob id` };
  } catch (e) {
    const first = String((e as Error).message ?? e).split("\n")[0];
    return { sha: null, state: "unreadable", detail: `cannot hash ${PRODUCER_REL} in ${abs} — ${first}` };
  }
}

/** Five-valued comparison: `unavailable` (the on-disk identity could not be read) is a DISTINCT
 *  answer from `match`, and only it falls back to the age gate. */
export type ProducerIdentityState = "match" | "mismatch" | "carrier-unbound" | "carrier-binding-malformed" | "unavailable";

export function classifyProducerIdentity(binding: ProducerBindingRead, producer: ProducerIdentityRead): ProducerIdentityState {
  if (producer.state !== "bound") return "unavailable";
  if (binding.state === "absent") return "carrier-unbound";
  if (binding.state === "malformed") return "carrier-binding-malformed";
  return binding.sha === producer.sha ? "match" : "mismatch";
}

/** Does this identity reading force a re-measure even when `age <= maxAgeHours`? ⛔ `unavailable`
 *  does NOT (we cannot judge it), and it must never be counted as a match either — the Fact keeps
 *  the distinction. */
export function producerIdentityForcesRemeasure(state: ProducerIdentityState): boolean {
  return state === "mismatch" || state === "carrier-unbound" || state === "carrier-binding-malformed";
}

// ── the identity mismatch's own state-change bypass of the durable window (⑤b) ───────────────────
// WHY ⑤b NEEDS THE ⑤d MECHANISM (measured 2026-12-15T12:31:10.571Z, `.quay/quality-round.jsonl`):
// the producer source changed at 12:03:37Z, so ⑤b correctly answered `mismatch` and the round was
// due — but ⑧ only had ⑤d's bypass, so the 120m durable window turned the whole round into
// `action:"not-due"` (last attempt 56m earlier) and NOTHING spawned until 13:35Z. The carrier stays
// red for the entire remainder of the interval, on every round, while ⑤b keeps saying "due". AC-977
// is a PER-MOMENT criterion: a newly committed producer source must be re-measured NOW, not at the
// next interval boundary.
//
// The fix is ⑤d's discipline applied to the identity reading: the bypass is a STATE-CHANGE trigger,
// not an override. The signature is the blob id of the producer ON DISK (plus the identity state, so
// a carrier edit that changes `carrier-unbound` → `mismatch` is also a new observation). It is
// stamped next to the attempt, so the SAME blob never bypasses twice — a persistently failing
// producer still costs at most ONE extra spawn per new producer blob (the ⑧ storm bound survives).
// ⛔ `unavailable` (the identity could not be read) is NOT a state change: "could not judge" must
// never fabricate a due-ness (hard rule 3b), so it has no signature and falls back to the interval.

/** The signature of an identity reading that FORCES a re-measure: the on-disk producer blob plus
 *  the identity state. `null` ⇔ the reading does not force (`match` / `unavailable`) ⇒ no bypass.
 *  Both components are in the signature because either one moving is a new observation (the same
 *  rule ⑤d's two-set signature follows). */
export function producerIdentitySignature(state: ProducerIdentityState, producerSha: string | null): string | null {
  if (!producerIdentityForcesRemeasure(state)) return null;
  return `producerIdentity=${state} producerSha=${String(producerSha)}`;
}

/** The two sibling keys this routine stamps next to its own `routine-last-run.json` entry (same
 *  discipline as ⑤d's `@goal_outcome_ac_set` pair): WHICH identity reading was last acted on, and
 *  WHEN. Bounded to exactly two keys — ⛔ never one key per blob (that map is the durable window for
 *  every routine in the workspace). */
export const producerIdentitySignatureKey = (name: string): string => `${name}@producer_identity`;
export const producerIdentityAttemptKey = (name: string): string => `${name}@producer_identity@attempt`;

export interface ProducerIdentityAttempt {
  signature: string | null;
  ts: number | null;
}

/** Read the last identity reading ACTED ON. `signature:null` ⇔ no attempt has ever been made for an
 *  identity mismatch (so the next one bypasses the window — it is new by definition). */
export function readProducerIdentityAttempt(lastRunPath: string, name: string = ROUTINE_NAME): ProducerIdentityAttempt {
  const map = readLastRunMap(lastRunPath) as Record<string, unknown>;
  const sig = map[producerIdentitySignatureKey(name)];
  const ts = map[producerIdentityAttemptKey(name)];
  return {
    signature: typeof sig === "string" && sig !== "" ? sig : null,
    ts: typeof ts === "number" && Number.isFinite(ts) && ts > 0 ? ts : null,
  };
}

/** Record the identity reading this round is about to act on (one read-modify-write, both keys). */
export function recordProducerIdentityAttempt(lastRunPath: string, signature: string, ts: number, name: string = ROUTINE_NAME): void {
  const map = readLastRunMap(lastRunPath) as Record<string, unknown>;
  map[producerIdentitySignatureKey(name)] = signature;
  map[producerIdentityAttemptKey(name)] = ts;
  fs.mkdirSync(path.dirname(lastRunPath), { recursive: true });
  fs.writeFileSync(lastRunPath, JSON.stringify(map, null, 1), "utf8");
}

/** Is THIS identity reading one the durable window must still rate-limit? Only when the routine
 *  already attempted exactly this reading — a new producer blob (or a new identity state) is a new
 *  observation and bypasses the interval, because the ordinary spawn it would otherwise wait for is
 *  up to `interval` away while the carrier is already superseded. */
export function producerIdentityBypassesWindow(attempt: ProducerIdentityAttempt, signature: string): boolean {
  return attempt.signature !== signature;
}

// ── the carrier's goal-level AC set, vs the AC set active under the goal NOW (⑤d) ─────────────────
// WHY THIS IS A FOURTH DUE CLOCK (measured 2026-12-13T18:03Z on the production carrier):
// `goalOutcome.notMet` is derived at BUILD time from `goals/*.md`, so an AC that is activated (or a
// different one that changes its status) BETWEEN two measurement windows leaves that list frozen.
// None of the three existing gates can see it: the window is young (`age`), the producer on disk is
// unchanged (`producer-identity`), and the carrier really is an `evaluated:true` measurement
// (`carrier-not-evaluated`). So every round answered `current` while the block still named ACs that
// were already achieved — and AC-981, whose whole reading IS that block, went red with no mechanism
// on earth able to notice the staleness. The fix is one more due clock that compares the two sets
// the block was derived from; it changes NO threshold, NO producer and NO verdict rule.
//
// Three-plus states, never a boolean (hard rule 3/3b): `carrier-unreadable` (the carrier publishes
// no readable `goalOutcome.notMet`) and `goal-set-unreadable` (`goals/` cannot be enumerated) are
// DISTINCT from `match` and from each other, and only `mismatch` forces a re-measure.

/** The carrier's `goalOutcome.notMet`, read as a list or as its own named refusal. `absent` (no
 *  block — a carrier written before the block existed) and `malformed` (not an array of AC ids) are
 *  different states from `notMet: []`, which is a real reading that says "nothing is outstanding". */
export interface CarrierGoalOutcomeAcSetRead {
  state: "read" | "absent" | "malformed";
  /** The ids as published, normalized (trimmed, deduped, sorted); null unless `state === "read"`. */
  notMet: string[] | null;
  detail: string | null;
}

/** The AC-id shape a `goals/AC-*.md` entry (and therefore `notMet`) is allowed to have. */
const AC_ID_RE = /^AC-\d+$/;

/** Normalize an AC-id list for SET comparison (order and duplicates are not content). */
function normalizeAcIds(ids: readonly string[]): string[] {
  return [...new Set(ids.map((s) => s.trim()).filter((s) => s !== ""))].sort();
}

/** Read `goalOutcome.notMet` off a parsed carrier. Pure. ⛔ Never folds "no block" / "not a list"
 *  into an empty list — `[]` means "the producer measured and nothing is outstanding". */
export function readCarrierGoalOutcomeAcSet(carrier: Record<string, unknown> | null | undefined): CarrierGoalOutcomeAcSetRead {
  const block = carrier?.goalOutcome;
  if (!block || typeof block !== "object" || Array.isArray(block)) {
    return { state: "absent", notMet: null, detail: carrier ? "carries no goalOutcome block" : "no carrier document" };
  }
  const notMet = (block as Record<string, unknown>).notMet;
  if (notMet === null) {
    return { state: "absent", notMet: null, detail: "goalOutcome.notMet is null (the producer could not read the AC set when it wrote this carrier)" };
  }
  if (!Array.isArray(notMet)) {
    return { state: "malformed", notMet: null, detail: `goalOutcome.notMet is ${JSON.stringify(notMet ?? null)} — not a list of AC ids` };
  }
  const bad = notMet.find((v) => typeof v !== "string" || !AC_ID_RE.test(String(v).trim()));
  if (bad !== undefined) {
    return { state: "malformed", notMet: null, detail: `goalOutcome.notMet carries ${JSON.stringify(bad)} — not an AC id` };
  }
  return { state: "read", notMet: normalizeAcIds(notMet as string[]), detail: null };
}

/** The ids still `status: active` under `goal`, read from `<root>/goals/AC-*.md` NOW — the SAME
 *  facts `buildGoalOutcome` filters into `goalOutcome.inputs.activeAcs` (one reader, one filter;
 *  a second frontmatter parser here is how the two halves would drift apart). `null` ⇔ `goals/`
 *  could not be enumerated — ⛔ never `[]`, which would read as "nothing outstanding". */
export function readActiveGoalAcIds(root: string, goal: string = GOAL_ID): string[] | null {
  const facts = readGoalAcFactsSync(root);
  if (facts === null) return null;
  return normalizeAcIds(facts.filter((f) => f.goal === goal && f.status === "active").map((f) => f.id));
}

/** Four-valued comparison of the carrier's published set against the live one. Only `mismatch`
 *  forces; the two unreadable states fall back to the age/identity/measurement gates and SAY SO. */
export type GoalOutcomeAcSetState = "match" | "mismatch" | "carrier-unreadable" | "goal-set-unreadable";

export function classifyGoalOutcomeAcSet(carrier: CarrierGoalOutcomeAcSetRead, activeNow: string[] | null): GoalOutcomeAcSetState {
  if (activeNow === null) return "goal-set-unreadable";
  if (carrier.state !== "read" || carrier.notMet === null) return "carrier-unreadable";
  const a = carrier.notMet;
  const b = normalizeAcIds(activeNow);
  return a.length === b.length && a.every((id, i) => id === b[i]) ? "match" : "mismatch";
}

/** Does this reading force a re-measure even when `age <= maxAgeHours`? ⛔ Only `mismatch` — "could
 *  not judge" must never fabricate a due-ness (mirrors `producerIdentityForcesRemeasure`). */
export function goalOutcomeAcSetForcesRemeasure(state: GoalOutcomeAcSetState): boolean {
  return state === "mismatch";
}

/** The two sets a mismatch was observed on, as ONE stable string. Stamped next to the attempt
 *  timestamp so a mismatch the routine ALREADY tried to clear does not respawn every round: the
 *  bypass below is a STATE-CHANGE trigger, not a permanent override of the durable interval window
 *  (a persistently failing producer must never become a duty cycle — see the header's ⑧).
 *  Both sides are in the signature because either one moving is a new observation. */
export function goalOutcomeAcSetSignature(carrierNotMet: readonly string[], activeNow: readonly string[]): string {
  return `goalOutcome.notMet=[${normalizeAcIds(carrierNotMet).join(",")}] goals.active=[${normalizeAcIds(activeNow).join(",")}]`;
}

/** The two sibling keys this routine stamps next to its own `routine-last-run.json` entry (same
 *  discipline as `${name}@invoked_by`): WHAT mismatch was last acted on, and WHEN. Kept per-routine
 *  so no other routine's key is touched, and bounded to exactly two keys (⛔ no per-signature key
 *  accumulation). */
export const goalOutcomeAcSetSignatureKey = (name: string): string => `${name}@goal_outcome_ac_set`;
export const goalOutcomeAcSetAttemptKey = (name: string): string => `${name}@goal_outcome_ac_set@attempt`;

export interface GoalOutcomeAcSetAttempt {
  signature: string | null;
  ts: number | null;
}

/** Read the last mismatch ACTED ON. `signature:null` ⇔ no attempt has ever been made for a
 *  mismatch (so the next one bypasses the window — it is new by definition). */
export function readGoalOutcomeAcSetAttempt(lastRunPath: string, name: string = ROUTINE_NAME): GoalOutcomeAcSetAttempt {
  const map = readLastRunMap(lastRunPath) as Record<string, unknown>;
  const sig = map[goalOutcomeAcSetSignatureKey(name)];
  const ts = map[goalOutcomeAcSetAttemptKey(name)];
  return {
    signature: typeof sig === "string" && sig !== "" ? sig : null,
    ts: typeof ts === "number" && Number.isFinite(ts) && ts > 0 ? ts : null,
  };
}

/** Record the mismatch this round is about to act on (one read-modify-write, both keys). */
export function recordGoalOutcomeAcSetAttempt(lastRunPath: string, signature: string, ts: number, name: string = ROUTINE_NAME): void {
  const map = readLastRunMap(lastRunPath) as Record<string, unknown>;
  map[goalOutcomeAcSetSignatureKey(name)] = signature;
  map[goalOutcomeAcSetAttemptKey(name)] = ts;
  fs.mkdirSync(path.dirname(lastRunPath), { recursive: true });
  fs.writeFileSync(lastRunPath, JSON.stringify(map, null, 1), "utf8");
}

/** Is THIS mismatch one the durable window must still rate-limit? Only when the routine already
 *  attempted exactly this mismatch — a changed set (either side) is a new observation and bypasses
 *  the interval, because the ordinary spawn it would otherwise wait for is up to `interval` away
 *  and the whole point of ⑤d is that the staleness is visible NOW. */
export function goalOutcomeAcSetBypassesWindow(attempt: GoalOutcomeAcSetAttempt, signature: string): boolean {
  return attempt.signature !== signature;
}

// ── ⑤e: the write-path invalidation marker's own attempt stamp ────────────────────────────────────
/** The key holding the marker `ts` the routine already spawned FOR (⑤e). ONE key, the same
 *  bounded-shape discipline as ⑤d's pair (⛔ no per-marker key accumulation). Kept separate from
 *  ⑤d's pair on purpose: the two gates observe DIFFERENT facts, and folding them into one signature
 *  would let one gate's consumption silence the other's. */
export const goalOutcomeInvalidationAttemptKey = (name: string): string => `${name}@goal_outcome_invalidated@attempt`;

/** Read the marker `ts` the routine already acted on. `null` ⇔ never (so the first marker bypasses
 *  the durable window by definition — it is a new observation). */
export function readGoalOutcomeInvalidationAttempt(lastRunPath: string, name: string = ROUTINE_NAME): string | null {
  const map = readLastRunMap(lastRunPath) as Record<string, unknown>;
  const ts = map[goalOutcomeInvalidationAttemptKey(name)];
  return typeof ts === "string" && ts.trim() !== "" ? ts.trim() : null;
}

/** Stamp the marker `ts` this attempt was FOR. ⛔ Only ever written after an attempt (a halted /
 *  not-due round must leave the previous stamp alone), so the bypass stays a state-change trigger. */
export function recordGoalOutcomeInvalidationAttempt(lastRunPath: string, invalidatedTs: string, name: string = ROUTINE_NAME): void {
  const map = readLastRunMap(lastRunPath) as Record<string, unknown>;
  map[goalOutcomeInvalidationAttemptKey(name)] = invalidatedTs;
  fs.mkdirSync(path.dirname(lastRunPath), { recursive: true });
  fs.writeFileSync(lastRunPath, JSON.stringify(map, null, 1), "utf8");
}

// ── producer resolution ──────────────────────────────────────────────────────────────────────────
/** Resolve the producer to a spawnable argv. Order: an explicit argv (tests/embedders) → an
 *  explicit path → the kernel's own sibling (source tree `.ts`, installed artifact `dist/*.js`).
 *  Resolvable nowhere ⇒ null, and the round records a named `failed:producer-unresolvable`
 *  (⛔ never a silent "ran, nothing to do"). `node` in argv[0] is replaced with `process.execPath`
 *  so a round is not defeated by a PATH with no `node` on it (the negative-control stimulus). */
export function resolveProducerArgv(opts: { producerArgv?: string[] | null; producerPath?: string | null } = {}): string[] | null {
  const normalize = (argv: string[]): string[] => argv.map((a, i) => (i === 0 && a === "node" ? process.execPath : a));
  if (Array.isArray(opts.producerArgv) && opts.producerArgv.length > 0) return normalize(opts.producerArgv);
  if (opts.producerPath) {
    const abs = path.resolve(opts.producerPath);
    const strip = /\.(?:ts|mts)$/.test(abs);
    return [process.execPath, "--no-warnings", ...(strip ? ["--experimental-strip-types"] : []), abs];
  }
  const sibling = kernelSiblingArgv("throughput-ab.ts", []);
  if (!sibling) return null;
  return normalize(sibling);
}

// ── WHY a round is due, enumerated (age / producer-identity / carrier-not-evaluated / goal-outcome-ac-set)
/** The three PRE-⑤d gates and their composites (components joined with `+`, always in this order).
 *  Kept separate so the fourth gate can only ever be APPENDED — a composite the three-gate routine
 *  could already emit must keep its exact spelling, or every stored Fact and every test that names
 *  one would silently change meaning. */
export type ThroughputAbRefreshBaseTrigger =
  | "age"
  | "producer-identity"
  | "carrier-not-evaluated"
  | "age+producer-identity"
  | "age+carrier-not-evaluated"
  | "producer-identity+carrier-not-evaluated"
  | "age+producer-identity+carrier-not-evaluated";

/** Every gate that can make a carrier NOT current, plus their composites (components joined with
 *  `+`, always in this order). Null ⇔ the carrier WAS current. Kept as a closed union — a bare
 *  string would let a typo or an unknown cause read as "some reason", which is how "current" and
 *  "not judged" end up looking alike (hard rule 3).
 *
 *  The two GOAL-CYCLE components are APPENDED in a fixed order (⑤d's live set comparison, then ⑤e's
 *  write-path marker), so every composite the pre-⑤e routine could already emit keeps its exact
 *  spelling — a stored Fact or a test that names one must not silently change meaning. */
export type ThroughputAbRefreshGoalCycleTrigger = "goal-outcome-ac-set" | "goal-outcome-invalidated";

export type ThroughputAbRefreshTrigger =
  | null
  | ThroughputAbRefreshBaseTrigger
  | ThroughputAbRefreshGoalCycleTrigger
  | `${ThroughputAbRefreshBaseTrigger}+${ThroughputAbRefreshGoalCycleTrigger}`
  | `${ThroughputAbRefreshBaseTrigger}+goal-outcome-ac-set+goal-outcome-invalidated`
  | "goal-outcome-ac-set+goal-outcome-invalidated";

/** Compose the trigger from the gate booleans. Pure, so the unit test can prove each gate
 *  contributes its own component (and that an all-false round yields `null`, not a default). */
export function buildThroughputAbRefreshTrigger(gates: {
  ageDue: boolean;
  identityForces: boolean;
  measurementNotEvaluated: boolean;
  /** ⑤d. Optional so an embedder that only knows the three gates composes the pre-change
   *  composite verbatim; the round ALWAYS passes it. */
  goalOutcomeAcSetForces?: boolean;
  /** ⑤e — a write-path invalidation marker NEWER than the carrier. Optional for the same reason. */
  goalOutcomeInvalidationForces?: boolean;
}): ThroughputAbRefreshTrigger {
  const parts: string[] = [];
  if (gates.ageDue) parts.push("age");
  if (gates.identityForces) parts.push("producer-identity");
  if (gates.measurementNotEvaluated) parts.push("carrier-not-evaluated");
  if (gates.goalOutcomeAcSetForces) parts.push("goal-outcome-ac-set");
  if (gates.goalOutcomeInvalidationForces) parts.push("goal-outcome-invalidated");
  return parts.length === 0 ? null : (parts.join("+") as ThroughputAbRefreshTrigger);
}

// ── THE SECOND DUE CLOCK, EVALUATED BEFORE THE ROUTINE IS INVOKED (the invocation-timing gate) ──
// WHY THIS EXISTS (measured 2026-12-16T08:10Z; tasks/gap-goal918-carrier-remeasure-invocation-
// interval-gate): every gate above lives INSIDE `runThroughputAbRefreshRound`, and the only
// production caller is the quality driver's routine loop, which invokes a routine only when
// `scheduleIsDue(r.schedule, …)` says yes — a PURE interval (120m). So a producer source change
// (the carrier binds `bf5238f…`, the producer on disk is `a070d64…`) is judged `due` by ⑤b on every
// round, and the round still never calls this function until the interval boundary: the ⑤b
// state-change bypass of ⑧ (gap-goal918-producer-identity-bypasses-durable-window) was UNREACHABLE
// in production — it correctly fixed the spawn gate of a routine that was never invoked. The red
// window is therefore unbounded: it is decided by the OTHER routines' intervals and table positions
// (measured: 8.5h with zero re-measures; `throughput-ab-refresh` is 17/18 in the table, worst case
// ≈ 17 × the 30min routine watchdog).
//
// The fix is one cheap, ZERO-SPAWN, per-round-evaluable predicate that answers "is a re-measure
// forced by a STATE CHANGE right now?" — ⑤b (producer identity), ⑤c (the carrier is not a
// measurement) and ⑤d (the published AC set drifted). The driver evaluates it at the head of every
// round; `forced` invokes this routine unconditionally (bypassing `scheduleIsDue`) and at the HEAD of
// the round, so the re-measure is not queued behind routines that have nothing to do with it.
// ⛔ The SPAWN is still capped by ⑧ + the per-blob signature stamp below: this predicate decides
// WHETHER the routine runs, never whether the producer is spawned. A persistently stale carrier
// therefore costs at most one spawn per new observation, exactly as before.
// ⛔ The age gate is deliberately NOT part of this reading: `scheduleIsDue` already bounds age (the
// interval is 120m, the max age 6h), and a reading that folded age in would make "forced" fire on
// every round after a quiet period — i.e. it would re-measure by wall clock, not by state change.
// ⛔ ONE implementation of every comparison (hard rule 5b): this predicate reuses
// `readThroughputAbCarrier` / `readProducerBindingBlock` / `readProducerIdentity` /
// `classifyProducerIdentity` / `producerIdentityForcesRemeasure` / `readCarrierGoalOutcomeAcSet` /
// `readActiveGoalAcIds` / `classifyGoalOutcomeAcSet` / `goalOutcomeAcSetForcesRemeasure` /
// `buildThroughputAbRefreshTrigger` — the SAME functions the round body uses, so "forced" and the
// round's own `trigger` can never disagree.

/** The force-due reading: the composite trigger with the AGE component deliberately absent, plus the
 *  three gate states (so a reader of the round record / a test can see WHICH clock fired). */
export interface ThroughputAbForceDueReading {
  /** The composite state-change trigger — `null` ⇔ no state change forces a re-measure. */
  trigger: ThroughputAbRefreshTrigger;
  producerIdentity: ProducerIdentityState;
  carrierMeasurement: CarrierMeasurement;
  goalOutcomeAcSet: GoalOutcomeAcSetState;
  /** Was there a carrier to judge at all? `false` ⇒ `trigger:null` means "could not judge", NOT
   *  "judged current" (hard rule 3b) — the routine falls back to its interval, exactly as it did
   *  before this mechanism existed. */
  evaluated: boolean;
  detail: string | null;
}

/** Evaluate the state-change force-due predicate for ONE workspace root. Cheap (one carrier JSON
 *  read + one `git hash-object` + the `goals/*.md` frontmatter read), ZERO spawn, never throws. */
export function evaluateThroughputAbForceDue(root: string): ThroughputAbForceDueReading {
  const resolved = path.resolve(root);
  const carrier = readThroughputAbCarrier(resolved);
  if (carrier.state !== "ok" || carrier.carrier === null) {
    return {
      trigger: null,
      producerIdentity: "unavailable",
      carrierMeasurement: "unknown",
      goalOutcomeAcSet: "carrier-unreadable",
      evaluated: false,
      detail: carrier.detail ?? `${CARRIER_REL} is not readable`,
    };
  }
  const binding = readProducerBindingBlock(carrier.carrier);
  const producer = readProducerIdentity(resolved);
  const identity = classifyProducerIdentity(binding, producer);
  const carrierAcSet = readCarrierGoalOutcomeAcSet(carrier.carrier);
  const activeGoalAcs = readActiveGoalAcIds(resolved);
  const goalOutcomeAcSet = classifyGoalOutcomeAcSet(carrierAcSet, activeGoalAcs);
  const trigger = buildThroughputAbRefreshTrigger({
    ageDue: false,
    identityForces: producerIdentityForcesRemeasure(identity),
    measurementNotEvaluated: carrier.measurement !== "evaluated",
    goalOutcomeAcSetForces: goalOutcomeAcSetForcesRemeasure(goalOutcomeAcSet),
  });
  return {
    trigger,
    producerIdentity: identity,
    carrierMeasurement: carrier.measurement,
    goalOutcomeAcSet,
    evaluated: true,
    detail: trigger === null ? null : `forced by ${trigger}`,
  };
}

// ── THE GOAL-LEVEL VERDICT NEEDS AN ADDRESSEE, NOT ONLY A RE-MEASURE CLOCK (AC-988) ─────────────
// `goalOutcome` (AC-981 / AC-986 / AC-987) is the goal-level CONCLUSION: `verdict` says whether
// GOAL-918 is `achieved` / `continue` / `not-achieved`, `notMet` names the ACs still outstanding, and
// `guardrailViolations` / `contradictedAchieved` say what refutes it. Before this Fact, the block's
// only reader was ⑤d — and ⑤d reads `notMet` SOLELY as the question "is a re-measure due". So a
// carrier that had concluded `not-achieved` (production reading 2026-12-15T17:34:50Z: verdict
// `not-achieved`, four guardrail arms breached, `contradictedAchieved:["AC-973"]`) left NO record
// anywhere saying a goal-level disposition had been taken, and the mechanism's reply to a negative
// verdict was to measure again. ⇒ every enabled invocation of this routine now ALSO emits ONE
// `goal-outcome-disposition` Fact carrying `goal` + `verdict` verbatim from the carrier it reads.
// The routine still does not ADJUDICATE (see "NOT A JUDGE" in the header) and derives nothing new.
//
// SIX REFUSAL STATES, never a boolean (hard rules 3/3b/6): the Fact is `recorded` ONLY when the
// carrier carries `goalOutcome.evaluated:true` ∧ a verdict from the producer's own closed vocabulary
// ∧ a non-empty goal id. Every other state is `not-evaluated` WITH a named cause (`no-carrier` /
// `carrier-unreadable` / `foreign-schema` / `no-goal-outcome` / `not-evaluated` /
// `unreadable-verdict`) — a refused conclusion must never share a shape with a recorded disposition,
// because the disposition is the record a downstream consumer would act on.
//
// ── AND THE VERDICT ALONE IS NOT THE WHOLE CONCLUSION (tasks/gap-meta-goaloutcomedispositionvalue)
// `continue` is a HOLDING verdict with an EXPIRY (AC-992): the carrier publishes
// `continueBudget.consecutiveRounds / maxConsecutiveRounds`, and once the count passes the ceiling
// the hold is exhausted — "a disposition is required now". This record used to copy `goal` +
// `verdict` + the three lists and ⛔ NOT the budget, so the consumer's only available reading of
// `continue` was "keep measuring": the production carrier read `continueBudget 9/8` (EXPIRED) while
// every round's disposition was `carry-on` with `escalation:null`. The one signal that says a
// disposition is due never reached the disposition channel. `continueBudget` is therefore copied
// VERBATIM here as a FOUR-state reading (`within-ceiling` / `exhausted` / `absent` / `unreadable`) —
// ⛔ not a boolean, because "the carrier published no expiry" and "the expiry has not passed" are
// different operational facts and only the second one means the hold may continue.
//
// ⛔ The verdict is COPIED, never re-derived: re-deriving it here would be a second judge of the same
// reading (hard rule 4 — the producer that computes the reading is not the one that certifies it),
// and the two derivations would drift silently. `GOAL_OUTCOME_VERDICTS` is imported from the
// producer so "is this a verdict it can emit" has one spelling.
//
// ⛔ NOT emitted when the kill switch is off (`enabled:false`): that section's contract is "the WHOLE
// routine is off, observably" — a routine that keeps producing a live reading while `disabled` has
// not been switched off. Every other early return (not-due / halted / failed / unreadable) DOES emit
// it, because the carrier those paths leave published is exactly what a disposition has to describe.

/** The Fact name AC-988 reads. Exported, so producer and criterion cannot drift on the spelling. */
export const GOAL_OUTCOME_DISPOSITION_FACT = "goal-outcome-disposition";

/** What the disposition record IS, enumerated. The carrier's OWN unreadable states are mirrored
 *  one-for-one (`no-carrier` / `carrier-unreadable` / `foreign-schema`) rather than folded into a
 *  single "could not read it": "there is no artifact", "the artifact is not JSON" and "the artifact
 *  belongs to someone else" are three different operational facts (hard rule 3). */
export type GoalOutcomeDispositionKind =
  | "recorded"
  | "no-carrier"
  | "carrier-unreadable"
  | "foreign-schema"
  | "no-goal-outcome"
  | "not-evaluated"
  | "unreadable-verdict";

/** AC-992's hold expiry, carried through the disposition record — FOUR states, ⛔ never a boolean
 *  (硬规则 3/3b): `within-ceiling` (`continue` may keep measuring), `exhausted` (the hold is past its
 *  ceiling ⇒ a disposition is REQUIRED now), `absent` (the carrier published no budget: a verdict
 *  that is not `continue` by contract, or a pre-AC-992 carrier), `unreadable` (the block exists but
 *  its two integers are not integers ⇒ `detail` names why). `absent`/`unreadable` ⛔ must not read
 *  as `within-ceiling`: "no expiry was published" is not "the expiry has not passed".
 *
 *  ⛔ The verdict is COPIED, never re-derived — this is the producer's own `continueBudget` block,
 *  read off the same carrier document as `goal`/`verdict` (see `readCarrierContinueBudget`). */
export type GoalOutcomeContinueBudgetReading =
  | {
      state: "within-ceiling" | "exhausted";
      /** The carrier's own two integers, verbatim. */
      consecutiveRounds: number;
      maxConsecutiveRounds: number;
      /** The carrier's own provenance note (`carried-forward` / `fresh`) and its chain detail. */
      source: string | null;
      detail: string | null;
    }
  | { state: "absent"; detail: string }
  | { state: "unreadable"; detail: string };

/** The `goal-outcome-disposition` Fact's value surface. */
export interface GoalOutcomeDispositionValue {
  mode: "goal-outcome-disposition";
  disposition: GoalOutcomeDispositionKind;
  /** AC-988's two fields, VERBATIM from `carrier.goalOutcome` — `null` iff no conclusion exists. */
  goal: string | null;
  verdict: string | null;
  /** The carrier's own reading-derived reason (verbatim) when recorded; the named refusal otherwise. */
  reason: string | null;
  /** The rest of the goal-level block, verbatim. `null` = the carrier published no such list;
   *  `[]` = it published a MEASURED empty one (硬规则 3b: the two are different states). */
  notMet: string[] | null;
  guardrailViolations: string[] | null;
  contradictedAchieved: string[] | null;
  /** AC-992: the hold's expiry, so the "a disposition is required now" signal reaches the
   *  disposition channel instead of dying on the carrier's prose. `null` ⇔ NO `goalOutcome` block
   *  was read at all (the carrier-read refusals: there is no conclusion, hence no hold either). */
  continueBudget: GoalOutcomeContinueBudgetReading | null;
  /** The window this disposition DESCRIBES (`candidate.windowEnd` of the carrier read for it), so a
   *  consumer can place the record relative to the reading it disposes of (AC-988's own
   *  `ts >= windowEnd` rule) without re-reading the carrier. */
  carrierWindowEnd: string | null;
  carrierPath: string;
}

/** A published string list, or `null` when the carrier did not publish one (`[]` stays `[]`). */
function stringListOrNull(v: unknown): string[] | null {
  return Array.isArray(v) ? v.filter((x) => typeof x === "string").map(String) : null;
}

/** A published non-empty string, trimmed; `null` when absent / blank / not a string. */
function nonEmptyStringOrNull(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

/** The carrier's `goalOutcome.continueBudget` (AC-992), read into the disposition record's FOUR
 *  states. ⛔ No `>` comparison happens here: `exhausted` is decided by `isContinueBudgetExhausted`,
 *  the SAME predicate the producer's own prose uses (`continueBudgetClause` in `throughput-ab.ts`),
 *  so "the carrier says the hold is exhausted" and "the disposition acts on an exhausted hold" cannot
 *  drift into two spellings. ⛔ It never invents a budget: a carrier that published none stays
 *  `absent`, not `within-ceiling`. */
export function isContinueBudgetExhausted(b: { consecutiveRounds: number; maxConsecutiveRounds: number }): boolean {
  return b.consecutiveRounds > b.maxConsecutiveRounds;
}

/** Read `goalOutcome.continueBudget` verbatim from an already-read goal-level block. Pure. */
export function readCarrierContinueBudget(rec: Record<string, unknown>): GoalOutcomeContinueBudgetReading {
  const raw = rec.continueBudget;
  if (raw === null || raw === undefined) {
    // The producer's contract: the block is an OBJECT iff verdict is `continue`. So its absence on a
    // non-`continue` verdict is BY CONTRACT; on a `continue` verdict it means a pre-AC-992 carrier.
    const verdict = nonEmptyStringOrNull(rec.verdict);
    return {
      state: "absent",
      detail:
        verdict === "continue"
          ? "the carrier read continue but published no continueBudget (written before AC-992) — its hold carries no expiry, so ⛔ no expiry has been measured"
          : `the carrier's verdict is ${JSON.stringify(rec.verdict ?? null)} — no hold exists to budget (continueBudget is published only on continue)`,
    };
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { state: "unreadable", detail: `goalOutcome.continueBudget is ${Array.isArray(raw) ? "an array" : typeof raw}, not an object` };
  }
  const b = raw as Record<string, unknown>;
  const consecutiveRounds =
    typeof b.consecutiveRounds === "number" && Number.isInteger(b.consecutiveRounds) && b.consecutiveRounds >= 0
      ? b.consecutiveRounds
      : null;
  const maxConsecutiveRounds =
    typeof b.maxConsecutiveRounds === "number" && Number.isInteger(b.maxConsecutiveRounds) && b.maxConsecutiveRounds >= 0
      ? b.maxConsecutiveRounds
      : null;
  if (consecutiveRounds === null || maxConsecutiveRounds === null) {
    return {
      state: "unreadable",
      detail:
        `goalOutcome.continueBudget carries consecutiveRounds=${JSON.stringify(b.consecutiveRounds ?? null)} / ` +
        `maxConsecutiveRounds=${JSON.stringify(b.maxConsecutiveRounds ?? null)} — both must be non-negative integers, ` +
        "so whether the hold has expired is NOT measured",
    };
  }
  return {
    state: isContinueBudgetExhausted({ consecutiveRounds, maxConsecutiveRounds }) ? "exhausted" : "within-ceiling",
    consecutiveRounds,
    maxConsecutiveRounds,
    source: nonEmptyStringOrNull(b.source),
    detail: nonEmptyStringOrNull(b.detail),
  };
}

// ── AC-1100 · the settled negative's re-measurement budget, read by the PUBLISHER ────────────────
//
// AC-992 bounded the `continue` HOLD; AC-1100 bounds what happens after it: a `not-achieved` verdict
// carries `dispositionBudget` naming the draft GOAL adjudicating it and the round count against its
// ceiling. The producer can only SAY that (it counts publications). Whether another round is even
// measured is this routine's decision — it is the artifact's only writer — so the ceiling is enforced
// HERE: at `consecutiveRounds === maxConsecutiveRounds` a further re-measurement would produce an
// M+1-th conclusion of a negative that already has M of them, which is exactly "a settled verdict
// re-measured in the shape of still measuring". The round therefore publishes NOTHING, leaves the
// carrier byte-identical, and says `awaiting-adjudication` in a NAMED action — a measured refusal,
// ⛔ never a silent no-op and ⛔ never `current`, which would report "this carrier needs nothing from
// the wheel" for a wheel that is parked on a human decision (reported whether or not the carrier is
// still fresh, so the parked state is visible from the first round after the ceiling).
//
// The reading is FOUR-state for the same reason `continueBudget` is: `absent` ("the carrier published
// no budget" — a non-not-achieved carrier, or one written before AC-1100) must not read as
// `within-budget` ("the budget was measured and has room"). ⛔ No comparison happens in the reader:
// the predicate is `isDispositionBudgetSpent` below, ONE spelling, consumed by the round gate.

/** The carrier's `goalOutcome.dispositionBudget` (AC-1100), read into the publisher's four states. */
export type GoalOutcomeDispositionBudgetReading =
  | {
      state: "within-budget" | "at-ceiling";
      /** The draft GOAL the carrier named as adjudicating the negative (`null` ⇔ it named none). */
      draftGoalId: string | null;
      consecutiveRounds: number;
      maxConsecutiveRounds: number;
      source: string | null;
      detail: string | null;
    }
  | { state: "absent"; detail: string }
  | { state: "unreadable"; detail: string };

/** The ceiling predicate — ONE spelling. `>=` (not `>`) because the next publication would make the
 *  count M+1, and a published carrier may never carry a count past its own ceiling. */
export function isDispositionBudgetSpent(b: { consecutiveRounds: number; maxConsecutiveRounds: number }): boolean {
  return b.consecutiveRounds >= b.maxConsecutiveRounds;
}

/** Read `goalOutcome.dispositionBudget` verbatim from an already-read goal-level block. Pure. */
export function readCarrierDispositionBudget(rec: Record<string, unknown>): GoalOutcomeDispositionBudgetReading {
  const raw = rec.dispositionBudget;
  if (raw === null || raw === undefined) {
    const verdict = nonEmptyStringOrNull(rec.verdict);
    return {
      state: "absent",
      detail:
        verdict === "not-achieved"
          ? "the carrier read not-achieved but published no dispositionBudget (written before AC-1100) — its re-measurement budget was never measured"
          : `the carrier's verdict is ${JSON.stringify(rec.verdict ?? null)} — no settled negative exists to budget (dispositionBudget is published only on not-achieved)`,
    };
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return {
      state: "unreadable",
      detail: `goalOutcome.dispositionBudget is ${Array.isArray(raw) ? "an array" : typeof raw}, not an object`,
    };
  }
  const b = raw as Record<string, unknown>;
  const consecutiveRounds =
    typeof b.consecutiveRounds === "number" && Number.isInteger(b.consecutiveRounds) && b.consecutiveRounds >= 0
      ? b.consecutiveRounds
      : null;
  const maxConsecutiveRounds =
    typeof b.maxConsecutiveRounds === "number" && Number.isInteger(b.maxConsecutiveRounds) && b.maxConsecutiveRounds >= 1
      ? b.maxConsecutiveRounds
      : null;
  if (consecutiveRounds === null || maxConsecutiveRounds === null) {
    return {
      state: "unreadable",
      detail:
        `goalOutcome.dispositionBudget carries consecutiveRounds=${JSON.stringify(b.consecutiveRounds ?? null)} / ` +
        `maxConsecutiveRounds=${JSON.stringify(b.maxConsecutiveRounds ?? null)} — consecutiveRounds must be a ` +
        "non-negative integer and maxConsecutiveRounds a positive one, so whether the budget is spent is NOT measured",
    };
  }
  return {
    state: isDispositionBudgetSpent({ consecutiveRounds, maxConsecutiveRounds }) ? "at-ceiling" : "within-budget",
    draftGoalId: nonEmptyStringOrNull(b.draftGoalId),
    consecutiveRounds,
    maxConsecutiveRounds,
    source: nonEmptyStringOrNull(b.source),
    detail: nonEmptyStringOrNull(b.detail),
  };
}

/** Does this reading REFUSE the next re-measurement? `true` only for `at-ceiling`: `absent` and
 *  `unreadable` are named states that do NOT block (a carrier written before AC-1100 must still be
 *  rebuildable into one that has the budget), and the round reports which state it saw. */
export function dispositionBudgetBlocksRemeasure(r: GoalOutcomeDispositionBudgetReading): boolean {
  return r.state === "at-ceiling";
}

/** Build the disposition Fact from ONE carrier read. Pure. The caller passes the read it made
 *  (⛔ never a document held from before a promotion — see the call site). */
export function buildGoalOutcomeDispositionFact(root: string, carrier: CarrierRead): Fact<GoalOutcomeDispositionValue> {
  const carrierPath = path.join(path.resolve(root), CARRIER_REL);
  const base: GoalOutcomeDispositionValue = {
    mode: "goal-outcome-disposition",
    disposition: "no-carrier",
    goal: null,
    verdict: null,
    reason: null,
    notMet: null,
    guardrailViolations: null,
    contradictedAchieved: null,
    continueBudget: null,
    carrierWindowEnd: carrier.windowEnd,
    carrierPath,
  };
  const refused = (disposition: Exclude<GoalOutcomeDispositionKind, "recorded">, detail: string): Fact<GoalOutcomeDispositionValue> =>
    stampFactOutcome(
      {
        name: GOAL_OUTCOME_DISPOSITION_FACT,
        value: { ...base, disposition, reason: detail },
        state: "not-evaluated",
        reason: `not-evaluated:${disposition} — ${detail}`,
      },
      "unknown",
    );

  if (carrier.state !== "ok" || carrier.carrier === null) {
    // The carrier read is four-valued and its refusals are THREE DIFFERENT facts — mirror them
    // (⛔ never fold "not JSON" and "someone else's artifact" into "there is none").
    const kind: Exclude<GoalOutcomeDispositionKind, "recorded"> =
      carrier.state === "missing" ? "no-carrier" : carrier.state === "foreign-schema" ? "foreign-schema" : "carrier-unreadable";
    return refused(
      kind,
      `${carrier.detail ?? `${CARRIER_REL} is not readable`} — there is no goal-level conclusion to dispose of`,
    );
  }
  const block = carrier.carrier.goalOutcome;
  if (block === null || typeof block !== "object" || Array.isArray(block)) {
    return refused(
      "no-goal-outcome",
      `${CARRIER_REL} carries no goalOutcome block — no goal-level conclusion was published, so none is disposed of`,
    );
  }
  const rec = block as Record<string, unknown>;
  const goal = typeof rec.goal === "string" && rec.goal.trim() !== "" ? rec.goal.trim() : null;
  const withBlock: GoalOutcomeDispositionValue = {
    ...base,
    goal,
    notMet: stringListOrNull(rec.notMet),
    guardrailViolations: stringListOrNull(rec.guardrailViolations),
    contradictedAchieved: stringListOrNull(rec.contradictedAchieved),
    // AC-992's expiry is part of the conclusion, not carrier decoration: a `continue` together with
    // an EXHAUSTED hold is the one reading that says "a disposition is required now". Copying the
    // block without it left the consumer staring at `continue` with no way to tell "keep measuring"
    // from "the hold has expired" — the exact reading this task starts from (9/8, disposition
    // `carry-on`). VERBATIM: the two integers are the carrier's own, the state is their comparison.
    continueBudget: readCarrierContinueBudget(rec),
  };
  // The producer's OWN refusal (main metric not evaluated / AC set unreadable) is published, never
  // overwritten: a refused conclusion is not a disposition, and the reason it refused is the reading.
  if (rec.evaluated !== true) {
    const producerReason = typeof rec.reason === "string" && rec.reason.trim() !== "" ? rec.reason.trim() : null;
    const refusal = "the carrier's goalOutcome is not evaluated (`evaluated:" + JSON.stringify(rec.evaluated ?? null) + "`)" +
      (producerReason === null ? "" : ` with reason ${producerReason}`) + " — a refused conclusion is not a disposition";
    return stampFactOutcome(
      {
        name: GOAL_OUTCOME_DISPOSITION_FACT,
        value: { ...withBlock, disposition: "not-evaluated", reason: producerReason ?? refusal },
        state: "not-evaluated",
        reason: `not-evaluated:not-evaluated — ${refusal}`,
      },
      "unknown",
    );
  }
  const verdict =
    typeof rec.verdict === "string" && (GOAL_OUTCOME_VERDICTS as readonly string[]).includes(rec.verdict) ? rec.verdict : null;
  if (verdict === null || goal === null) {
    const detail =
      verdict === null
        ? `goalOutcome.evaluated is true but verdict ${JSON.stringify(rec.verdict ?? null)} is not one of ${GOAL_OUTCOME_VERDICTS.join("|")}`
        : `goalOutcome.evaluated is true but goal ${JSON.stringify(rec.goal ?? null)} is not a goal id`;
    return stampFactOutcome(
      { name: GOAL_OUTCOME_DISPOSITION_FACT, value: { ...withBlock, disposition: "unreadable-verdict", reason: detail }, state: "not-evaluated", reason: `not-evaluated:unreadable-verdict — ${detail}; no disposition recorded` },
      "unknown",
    );
  }
  const carrierReason = typeof rec.reason === "string" && rec.reason.trim() !== "" ? rec.reason.trim() : null;
  const counts: string[] = [];
  if (withBlock.guardrailViolations !== null) counts.push(`${withBlock.guardrailViolations.length} guardrail violation(s)`);
  if (withBlock.notMet !== null) counts.push(`${withBlock.notMet.length} AC(s) still active`);
  if (withBlock.contradictedAchieved !== null) counts.push(`${withBlock.contradictedAchieved.length} achieved AC(s) contradicted`);
  return stampFactOutcome(
    {
      name: GOAL_OUTCOME_DISPOSITION_FACT,
      value: { ...withBlock, disposition: "recorded", verdict, reason: carrierReason },
      state: "verified",
      // A RECORDED disposition is `verified` in the driver's Fact vocabulary because the reading was
      // made — ⛔ not because the verdict is good news. `not-achieved` is a reading like any other;
      // reporting it as `failed` would make every quality round red for a conclusion it merely read.
      reason:
        `recorded: ${goal} goal-level verdict "${verdict}" for the carrier window ending ${carrier.windowEnd}` +
        (counts.length ? ` (${counts.join(", ")})` : "") +
        " — the recorded conclusion now has a disposition record",
    },
    "ran-with-clusters",
  );
}

// ── PER-ROUND RECONCILIATION: "the carrier is newer than the last disposition ⇒ dispose NOW" ────
// TARGET (tasks/gap-goal-outcome-disposition-tied-to-routine-cadence; production reading
// 2026-12-29T02:26:49Z, main checkout): the disposition above is emitted from THIS routine's
// `run()` return value ⇒ it exists only on rounds in which the routine is INVOKED, and the routine's
// cadence is `DEFAULT_INTERVAL_MINUTES` (120m). The carrier, however, is written by TWO paths that
// do NOT go through the routine:
//   ① a carrier produced elsewhere is COPIED into `<root>/.quay/throughput-ab.json`;
//   ② the producer is run DIRECTLY: `throughput-ab.ts --root <root> --out <root>/.quay/throughput-ab.json`.
// Measured that day: the carrier's window ended 01:56:28Z and the next 32 quality rounds
// (`pid=2563257`, ≈1/min) carried ZERO `goal-outcome-disposition` rows, while the next routine
// invocation was ≈2h away (last attempt 00:50:20Z + 120m) ⇒ AC-988 read exit 1 for up to 2h per
// swapped-in carrier. The defect is NOT a record that lags its window — all 353 historical
// dispositions satisfy `ts >= carrierWindowEnd` — it is that a window that arrived by another path
// has NO DISPOSER.
//
// ⇒ THE TRIGGER IS THE FACT "a carrier newer than the last disposition is on disk", ⛔ not the
// routine's 2h tick. The quality driver's round assembly calls `reconcileGoalOutcomeDisposition`
// ONCE PER ROUND: it reads the carrier, reads the LAST disposition out of the round log's TAIL, and
// answers `shouldEmit`. It ⛔ spawns nothing, ⛔ writes no carrier (the routine stays the carrier's
// ONLY writer), ⛔ adds no vocabulary: the Fact it hands back is built by
// `buildGoalOutcomeDispositionFact` (the ONE builder) from a `readThroughputAbCarrier` read (the ONE
// reader), so the two records cannot drift.
//
// COST (AC2's "cheap"): one carrier read (≈175KB JSON in production) + one TAIL read of the round
// log per round — ⛔ never the whole multi-MB log, ⛔ never a producer spawn. Measured line cost
// 62MB/113,973 lines ⇒ ≈544B/line ⇒ 1MiB ≈ 1,800 records of headroom.
export const CARRIER_DISPOSITION_RECONCILE_PRODUCER = "carrier-disposition-reconcile";

/** How much of the round log's TAIL is scanned for the last disposition. See the COST note above. */
export const DISPOSITION_TAIL_SCAN_BYTES = 1 << 20;

/** What the tail scan found. `found:false` is its OWN state (⛔ not "the carrier is disposed"):
 *  it means the scanned tail carries no disposition row at all, which is exactly the state in which
 *  the reconciliation MUST emit (the alternative would be a silent no-op that looks like "already
 *  disposed" — hard rule 3b). */
export interface LastGoalOutcomeDispositionReading {
  found: boolean;
  /** The last disposition record's own `ts` (when the row was appended), null ⇔ not found. */
  ts: string | null;
  /** The carrier window that record DISPOSES OF (`value.carrierWindowEnd`), null ⇔ not found, or a
   *  refusal row that carried no window (e.g. `no-carrier`). */
  carrierWindowEnd: string | null;
  /** Bytes actually read — the cost reading, so "we scanned the tail" is measurable, not asserted. */
  scannedBytes: number;
}

/** Read the LAST `goal-outcome-disposition` row out of a round log's tail. Pure read; never throws
 *  (a missing/unreadable log is `found:false`). */
export function readLastGoalOutcomeDisposition(
  file: string,
  tailBytes: number = DISPOSITION_TAIL_SCAN_BYTES,
): LastGoalOutcomeDispositionReading {
  const none = { found: false, ts: null, carrierWindowEnd: null, scannedBytes: 0 } as const;
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch {
    return { ...none };
  }
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - Math.max(1, tailBytes));
    const len = size - start;
    if (len <= 0) return { ...none };
    const buf = Buffer.allocUnsafe(len);
    fs.readSync(fd, buf, 0, len, start);
    const lines = buf.toString("utf8").split("\n");
    // A scan that started mid-file begins with (at most) a PARTIAL record ⇒ drop it. At byte 0 the
    // first line is whole, so dropping it would hide the oldest row for no reason.
    if (start > 0) lines.shift();
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const line = lines[i];
      // Cheap pre-filter (the log is large): the name appears in a disposition row and nowhere else
      // in a round carrier. A row that MENTIONS the name without carrying the Fact is skipped by the
      // parsed check below, ⛔ not accepted on the string match (hard rule 2: judge by position).
      if (line.indexOf(GOAL_OUTCOME_DISPOSITION_FACT) < 0) continue;
      let rec: Record<string, unknown>;
      try {
        rec = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }
      const facts = Array.isArray(rec?.facts) ? (rec.facts as unknown[]) : [];
      const fact = facts.find(
        (f): f is { name: string; value?: { carrierWindowEnd?: unknown } } =>
          !!f && typeof f === "object" && (f as { name?: unknown }).name === GOAL_OUTCOME_DISPOSITION_FACT,
      );
      if (!fact) continue;
      const windowEnd = fact.value?.carrierWindowEnd;
      return {
        found: true,
        ts: typeof rec.ts === "string" ? rec.ts : null,
        carrierWindowEnd: typeof windowEnd === "string" ? windowEnd : null,
        scannedBytes: len,
      };
    }
    return { found: false, ts: null, carrierWindowEnd: null, scannedBytes: len };
  } catch {
    return { ...none };
  } finally {
    try { fs.closeSync(fd); } catch { /* read-only fd; a close failure cannot change the reading */ }
  }
}

/** Why the reconciliation did or did not emit. Enumerated — ⛔ not a boolean, because "there is
 *  nothing to dispose of", "it is already disposed of" and "a new window needs a record" are three
 *  different operational facts (hard rules 3/3b). */
export type CarrierDispositionReconcileReason =
  /** No readable carrier (`readThroughputAbCarrier` state ≠ ok): nothing to place a disposition on. */
  | "carrier-not-measured"
  /** The last disposition already describes this window (or a newer one) — nothing to do. */
  | "already-disposed"
  /** The carrier is newer than the last disposition ⇒ `fact` must be emitted now. */
  | "carrier-newer";

export interface CarrierDispositionReconcileReading {
  /** Was the question ANSWERED? `false` ⇔ the carrier could not be read, so "already disposed" was
   *  NOT established (硬规则 3b: an unreadable input must never report the shape of a pass). */
  evaluated: boolean;
  /** Should the caller emit `fact` this round? */
  shouldEmit: boolean;
  reason: CarrierDispositionReconcileReason;
  /** `candidate.windowEnd` of the carrier read for this decision (null ⇔ no readable carrier). */
  carrierWindowEnd: string | null;
  /** The last disposition's window end (null ⇔ none found in the tail, or that row carried none). */
  lastDispositionWindowEnd: string | null;
  /** The last disposition's own `ts` — so "how old is the record that says this carrier is disposed"
   *  is readable next to the decision. */
  lastDispositionTs: string | null;
  /** The Fact to emit — non-null ⇔ `shouldEmit`. Built by the routine's ONE builder. */
  fact: Fact<GoalOutcomeDispositionValue> | null;
}

/** One per-round reconciliation pass: "is the carrier on disk newer than the last disposition?".
 *
 *  ⛔ It never runs the producer, never writes the carrier, and never invents a disposition state:
 *  a readable carrier is handed to `buildGoalOutcomeDispositionFact` verbatim (including its six
 *  named refusal states), and an unreadable carrier emits NOTHING (`evaluated:false`) — the routine's
 *  own six-state record is what reports carrier readability.
 *
 *  The caller decides WHEN (once per round) and whether the mechanism is on (`enabled:false` = the
 *  kill switch ⇒ the caller must not call this at all; see `runResidentQualityGateLoop`). */
export function reconcileGoalOutcomeDisposition(args: {
  root: string;
  /** The round log the last disposition is read from — the SAME file the caller appends to. */
  roundLogFile: string;
  tailBytes?: number;
}): CarrierDispositionReconcileReading {
  const carrier = readThroughputAbCarrier(args.root);
  const last = readLastGoalOutcomeDisposition(args.roundLogFile, args.tailBytes);
  const common = {
    carrierWindowEnd: carrier.state === "ok" ? carrier.windowEnd : null,
    lastDispositionWindowEnd: last.carrierWindowEnd,
    lastDispositionTs: last.ts,
  };
  if (carrier.state !== "ok" || carrier.windowEndMs === null) {
    return { ...common, evaluated: false, shouldEmit: false, reason: "carrier-not-measured", fact: null };
  }
  const lastMs = last.carrierWindowEnd === null ? NaN : Date.parse(last.carrierWindowEnd);
  if (Number.isFinite(lastMs) && lastMs >= carrier.windowEndMs) {
    return { ...common, evaluated: true, shouldEmit: false, reason: "already-disposed", fact: null };
  }
  return {
    ...common,
    evaluated: true,
    shouldEmit: true,
    reason: "carrier-newer",
    // The SAME builder the routine calls — one disposition vocabulary, one record shape. The carrier
    // read above is passed through (⛔ not re-read): the record describes exactly the bytes judged.
    fact: buildGoalOutcomeDispositionFact(args.root, carrier),
  };
}

// ── the round ────────────────────────────────────────────────────────────────────────────────────
export interface ThroughputAbRefreshFactValue {
  mode: "throughput-ab-refresh-round";
  /** What this round DID — enumerated (a bare state string cannot say "refreshed" vs "still current"
   *  vs "the re-measure failed"). AC(b)/(c) read this field. */
  action: "current" | "refreshed" | "failed" | "disabled" | "not-due" | "halted" | "no-carrier" | "carrier-unreadable" | "foreign-schema" | "stopped-mid-round" | "awaiting-adjudication";
  carrierPath: string;
  stagingPath: string;
  schema: string;
  maxAgeHours: number;
  intervalMinutes: number;
  /** The carrier's window end BEFORE this round (null when there was no readable carrier). */
  beforeWindowEnd: string | null;
  /** The carrier's window end AFTER a successful promotion (null on every non-refreshed action). */
  afterWindowEnd: string | null;
  /** `now − beforeWindowEnd` in hours (null when unreadable). */
  ageHours: number | null;
  /** AC-977: the on-disk producer's blob id READ THIS ROUND (`git hash-object`, the same reading
   *  the producer binds). null ⇔ `producerIdentity === "unavailable"`. */
  producerSha: string | null;
  /** AC-977: the blob id the CARRIER bound BEFORE this round (null when absent/malformed). */
  carrierProducerSha: string | null;
  /** AC-977: five-valued comparison of the carrier's binding against `producerSha`. `unavailable`
   *  is its own state — "could not judge" never shares a shape with "judged current" (3b). */
  producerIdentity: ProducerIdentityState;
  /** WHY the carrier was judged NOT current this round (`null` ⇔ the carrier WAS current, i.e.
   *  action `current`). Enumerated components joined with `+`, always in the order age →
   *  producer-identity → carrier-not-evaluated → goal-outcome-ac-set:
   *    • `age`                      — `now − candidate.windowEnd` exceeded `maxAgeHours`;
   *    • `producer-identity`        — the carrier does not bind the producer on disk NOW (AC-977);
   *    • `carrier-not-evaluated`    — the carrier's top-level `evaluated` is not `true` (AC-979): a
   *      document with a young `candidate.windowEnd` but `evaluated:false` is a REAL artifact that
   *      is NOT a measurement, so it must never read as `current`.
   *    • `goal-outcome-ac-set`      — the carrier's `goalOutcome.notMet` is NOT the AC set active
   *      under the goal NOW (⑤d): the block is derived at BUILD time, so an AC that changed status
   *      between two windows leaves it frozen while every other gate reads `current`.
   *    • `goal-outcome-invalidated` — a WRITE-PATH invalidation marker (⑤e) is PENDING and NEWER
   *      than the carrier's window end: an AC's active-set membership changed after the carrier was
   *      built, so its derived block cannot contain that change.
   *  ⛔ The first four values keep their meanings verbatim; the new component is the fifth. */
  trigger: ThroughputAbRefreshTrigger;
  /** ⑤d: the four-valued comparison the round made (`match` / `mismatch` / and two DISTINCT
   *  "could not judge" states). Reported on EVERY round whose carrier was readable, so "the sets
   *  agree" and "the sets could not be compared" never share a shape (hard rule 3b). A round that
   *  exits before ⑤d (missing / unreadable / foreign-schema carrier) reports `carrier-unreadable`:
   *  there is no published block to compare, which is exactly what that state says. */
  goalOutcomeAcSet: GoalOutcomeAcSetState;
  /** ⑤d: the ids the carrier PUBLISHES as not-met (`null` ⇔ unreadable/absent/malformed). */
  carrierGoalOutcomeNotMet: string[] | null;
  /** ⑤d: the ids `goals/*.md` says are active NOW (`null` ⇔ `goals/` could not be enumerated). */
  activeGoalAcs: string[] | null;
  /** ⑤e: the folded state of the WRITE-PATH invalidation carrier (`none` / `pending` / `consumed` /
   *  `unreadable`). Reported on every round so "no marker was ever written" and "the marker was
   *  already folded in" never share a shape (hard rule 3b). */
  goalOutcomeInvalidation: GoalOutcomeInvalidationReading["state"];
  /** ⑤e: the newest marker's active-set signature (`null` ⇔ no marker). */
  goalOutcomeInvalidationSignature: string | null;
  /** ⑤e: the newest marker's own timestamp (`null` ⇔ no marker) — the quantity the "newer than the
   *  carrier" test is made on. */
  goalOutcomeInvalidationTs: string | null;
  /** AC-1100: the incumbent's `goalOutcome.dispositionBudget` state, read on every round whose carrier
   *  was readable (`within-budget` / `at-ceiling` / `absent` / `unreadable`). `at-ceiling` is what
   *  makes the round `awaiting-adjudication`; `absent` and `unreadable` never block (a pre-AC-1100
   *  carrier must stay rebuildable) and must not read as `within-budget`. */
  carrierDispositionBudget: GoalOutcomeDispositionBudgetReading["state"];
  /** Is the incumbent carrier a MEASUREMENT? Read at the START of this round (before any promotion),
   *  so `current` / `failed` / `halted` / `not-due` / `refreshed` can all say whether the carrier
   *  they were talking about was a measurement or merely a document. `unknown` covers absent /
   *  non-boolean / unreadable / foreign-schema — ⛔ never folded into `evaluated`. */
  carrierMeasurement: CarrierMeasurement;
  /** AC-977: the blob id ON DISK after a successful promotion (null on every non-refreshed action). */
  afterProducerSha: string | null;
  /** The producer's own named reason token (e.g. `candidate-sample-too-small`) on failure. */
  producerReason: string | null;
  /** The producer's exit code (null when it never produced one — timeout / unresolvable). */
  producerExit: number | null;
  producerMs: number | null;
}

export interface RunThroughputAbRefreshOptions {
  /** Workspace root: the carrier, the staging artifact and the durable window all live under it
   *  (⛔ never the driver process's cwd — a driver started elsewhere would read/write ANOTHER
   *  workspace's carrier). */
  root: string;
  config?: ThroughputAbRefreshConfig | null;
  configError?: string | null;
  /** Round context: `halted` gates the SPAWN, not the routine track (observation continues). */
  halted?: boolean;
  /** Cooperative CANCEL signal (`RoutineRunContext.signal`). Observed at every interruptible boundary
   *  (see "A STOPPED ROUND WRITES NOTHING" in the header). An aborted signal turns this round into a
   *  `not-evaluated: stopped-mid-round` Fact that promotes NOTHING — the point of the signal is that
   *  the caller has already stopped waiting, so a write this round still performed would land on a
   *  carrier no completed round describes. ⛔ Absent ⇒ behaviour is byte-identical to before. */
  signal?: AbortSignal;
  /** Test seams: the producer argv, the clock, the durable window, the spawn bound. */
  producerArgv?: string[] | null;
  producerPath?: string | null;
  now?: () => number;
  lastRunPath?: string;
  timeoutMs?: number;
}

const round = (n: number): number => Math.round(n * 100) / 100;

/** ONE due round. See the header for the ordered gate list; every early return names WHICH gate
 *  stopped it, so "disabled", "not due", "halted", "no carrier", "current" and "refreshed" never
 *  share a shape (hard rules 3b/9). */
export async function runThroughputAbRefreshRound(opts: RunThroughputAbRefreshOptions): Promise<Fact<ThroughputAbRefreshFactValue | null>> {
  const name = ROUTINE_NAME;
  const now = opts.now ?? Date.now;
  const started = now();
  const root = path.resolve(opts.root);
  const config = opts.config ?? { enabled: true, intervalMinutes: DEFAULT_INTERVAL_MINUTES, maxAgeHours: DEFAULT_MAX_AGE_HOURS };

  const base: ThroughputAbRefreshFactValue = {
    mode: "throughput-ab-refresh-round",
    action: "current",
    carrierPath: path.join(root, CARRIER_REL),
    stagingPath: path.join(root, STAGING_REL),
    schema: CARRIER_SCHEMA,
    maxAgeHours: config.maxAgeHours,
    intervalMinutes: config.intervalMinutes,
    beforeWindowEnd: null,
    afterWindowEnd: null,
    ageHours: null,
    producerSha: null,
    carrierProducerSha: null,
    producerIdentity: "unavailable",
    trigger: null,
    goalOutcomeAcSet: "carrier-unreadable",
    carrierGoalOutcomeNotMet: null,
    activeGoalAcs: null,
    goalOutcomeInvalidation: "none",
    goalOutcomeInvalidationSignature: null,
    goalOutcomeInvalidationTs: null,
    // AC-1100: the round only ever reads a disposition budget once it has a readable carrier, so every
    // pre-carrier exit (missing / unreadable / foreign schema) reports the named `absent` state.
    carrierDispositionBudget: "absent",
    carrierMeasurement: "unknown",
    afterProducerSha: null,
    producerReason: null,
    producerExit: null,
    producerMs: null,
  };
  const fact = (state: Fact["state"], value: ThroughputAbRefreshFactValue, reason: string | null): Fact<ThroughputAbRefreshFactValue> => ({ name, value, state, reason });

  // ── A STOPPED ROUND WRITES NOTHING (RoutineRunContext.signal) ──────────────────────────────────
  // WHY this checkpoint exists at all: the caller-side stop grace ABANDONS a round after `graceMs`
  // and records a Fact that says "any write it still performs after this point may land on disk".
  // This routine's only write is the atomic rename of a fresh measurement onto the carrier — so an
  // abandoned-but-still-running round could publish a carrier whose `goal-outcome-disposition` Fact
  // is never recorded (the quality round that would have carried it was already closed), leaving a
  // live carrier no completed round describes. The signal is the ONE channel that tells this round
  // it has been abandoned; observing it is the routine's obligation, not the caller's.
  //
  // The answer is `not-evaluated: stopped-mid-round` (the shared token the driver keys on — ⛔ never
  // `verified`, so "half a round" and "a completed round" cannot share a shape, hard rule 3b), and
  // NOTHING is written: no staging artifact, no promotion. The durable attempt window is treated
  // exactly like any other attempt (see ⑨b): if the producer already RAN, the attempt is recorded
  // before the stop is judged, because it really was spent.
  //
  // ⛔ The check is at BOUNDARIES only, and exactly TWO are reachable: the round head, and the moment
  // the producer settles. Every step in between (carrier read, `git hash-object` identity, goal-AC
  // frontmatter, the durable window) is SYNCHRONOUS, so the event loop cannot deliver an abort there —
  // a "just before the spawn" check would be unreachable code pretending to be a second guard. From
  // the producer's settle to the `rename(2)` there is likewise no await, so the post-producer check is
  // the LAST moment the signal can still change this round's fate.
  const stopped = (step: string, value: ThroughputAbRefreshFactValue): Fact<ThroughputAbRefreshFactValue> =>
    stampFactOutcome(
      fact(
        "not-evaluated",
        { ...value, action: "stopped-mid-round" },
        `${STOPPED_MID_ROUND}: the driver's stop signal arrived ${step} — the round was abandoned mid-flight, so NOTHING was promoted: ${CARRIER_REL} is byte-identical and no staging artifact was written (a stopped round is NOT a completed round)`,
      ),
      "unknown",
    );
  const stopRequested = (): boolean => opts.signal?.aborted === true;

  // ① a bad declaration is `failed` (fail-closed), never a silent default.
  if (opts.configError) return fact("failed", { ...base, action: "failed" }, `config invalid — ${opts.configError} (nothing spawned)`);
  // ② the kill switch is OBSERVABLE (the section was declared, so the routine is assembled).
  if (config.enabled === false) {
    return stampFactOutcome(fact("not-evaluated", { ...base, action: "disabled" }, "disabled: loop.throughput_ab_refresh.enabled=false — nothing spawned"), "disabled");
  }
  // ⓪ the caller already stopped: the round had not started, so it judges nothing and writes nothing.
  if (stopRequested()) return stopped("before the round read anything", base);

  // ③④⑤ the carrier must be readable AND ours — "could not read it" is never "fresh".
  const carrier = readThroughputAbCarrier(root);
  if (carrier.state === "missing") {
    return fact("not-evaluated", { ...base, action: "no-carrier" }, `not-evaluated:no-carrier — ${carrier.detail}; nothing spawned`);
  }
  if (carrier.state === "unreadable") {
    return fact("not-evaluated", { ...base, action: "carrier-unreadable" }, `not-evaluated:carrier-unreadable — ${carrier.detail}; nothing spawned`);
  }
  if (carrier.state === "foreign-schema") {
    return fact("not-evaluated", { ...base, action: "foreign-schema" }, `not-evaluated:foreign-schema — ${carrier.detail}; nothing spawned`);
  }

  const withCarrier: ThroughputAbRefreshFactValue = { ...base, beforeWindowEnd: carrier.windowEnd, carrierMeasurement: carrier.measurement };
  const ageHours = (started - carrier.windowEndMs!) / 3_600_000;

  // ⑤b AC-977: the carrier must bind the producer that is ON DISK NOW. The age gate is blind to a
  //     source change — a carrier written 64 min before the fix landed is minutes "young" and its
  //     numbers are still superseded. The identity is read ONCE here (the same `git hash-object`
  //     the producer binds with) and reused for the pre-promotion validation below.
  const binding = readProducerBindingBlock(carrier.carrier);
  const producer = readProducerIdentity(root);
  const identity = classifyProducerIdentity(binding, producer);
  const identityForces = producerIdentityForcesRemeasure(identity);
  const withIdentity: ThroughputAbRefreshFactValue = {
    ...withCarrier,
    producerSha: producer.sha,
    carrierProducerSha: binding.sha,
    producerIdentity: identity,
  };
  /** The identity half of the due judgment, as one clause every reason can name. */
  const identityClause =
    identity === "match"
      ? `producerBinding matches the on-disk producer ${String(producer.sha).slice(0, 12)}`
      : identity === "unavailable"
        ? `producer identity unreadable (${producer.detail}) — judged by age alone`
        : `producerBinding is ${identity}${binding.detail ? ` (${binding.detail})` : ""}, on-disk producer ${String(producer.sha).slice(0, 12)}`;

  // ⑤c AC-979: the carrier must BE a measurement, not merely a young document. The producer writes
  //     `evaluated:false` + a named reason when its window cannot be evaluated, and such a document
  //     still carries a `candidate.windowEnd` (the moment it was attempted) — so the age gate alone
  //     calls it `current`, turning "we tried and measured nothing" into "the carrier is fresh".
  //     The reading is THREE-VALUED: `unknown` (absent field / unreadable / foreign schema) is also
  //     not a measurement — a missing value is never a `true` (hard rule 6).
  const measurementNotEvaluated = carrier.measurement !== "evaluated";
  const measurementClause =
    carrier.measurement === "evaluated"
      ? "carrier evaluated:true (a measurement)"
      : carrier.measurement === "not-evaluated"
        ? "carrier evaluated:false (a document, NOT a measurement)"
        : "carrier carries no boolean evaluated (unknown — treated as NOT a measurement)";

  const ageDue = ageHours > config.maxAgeHours;

  // ⑤d the carrier's goal-level AC set must still be the AC set active under the goal NOW. The block
  //    is derived at BUILD time; between two windows an AC can be activated (or achieved) and leave
  //    `goalOutcome.notMet` frozen — a stale block that the age, identity and measurement gates all
  //    read as `current` because none of them looks at `goals/*.md` at all. Both sides are read HERE
  //    (the carrier's published list and the live file set) and compared as SETS.
  const carrierAcSet = readCarrierGoalOutcomeAcSet(carrier.carrier);
  const activeGoalAcs = readActiveGoalAcIds(root);
  const goalOutcomeAcSet = classifyGoalOutcomeAcSet(carrierAcSet, activeGoalAcs);
  const goalOutcomeForces = goalOutcomeAcSetForcesRemeasure(goalOutcomeAcSet);
  const withGoalOutcome: ThroughputAbRefreshFactValue = {
    ...withIdentity,
    goalOutcomeAcSet,
    carrierGoalOutcomeNotMet: carrierAcSet.notMet,
    activeGoalAcs,
  };
  /** The AC-set half of the due judgment, as one clause every reason can name (the same discipline
   *  as `identityClause`: a reader must not have to re-derive WHY from the state token). */
  const goalOutcomeClause =
    goalOutcomeAcSet === "match"
      ? `goalOutcome.notMet matches the ${(activeGoalAcs ?? []).length} AC(s) active under ${GOAL_ID} now`
      : goalOutcomeAcSet === "mismatch"
        ? `goalOutcome.notMet is [${(carrierAcSet.notMet ?? []).join(", ")}] but ${(activeGoalAcs ?? []).length} AC(s) are active now ([${(activeGoalAcs ?? []).join(", ")}]) — the published block is STALE`
        : goalOutcomeAcSet === "carrier-unreadable"
          ? `goalOutcome.notMet unreadable (${carrierAcSet.detail}) — AC-set staleness cannot be judged`
          : `goals/ cannot be enumerated — AC-set staleness cannot be judged`;
  const acSetSignature =
    goalOutcomeAcSet === "mismatch"
      ? goalOutcomeAcSetSignature(carrierAcSet.notMet ?? [], activeGoalAcs ?? [])
      : null;
  // ⑤b's own state-change signature (null ⇔ the identity reading does not force a re-measure).
  const identitySignature = producerIdentitySignature(identity, producer.sha);

  // ⑤e the WRITE-PATH invalidation marker (gap-goal918-carrier-invalidation-on-ac-status-write).
  //    ⑤d can only see staleness while a round is RUNNING, and a round runs on the routine's own
  //    cadence — so an AC activated 10 s after a round, moments before AC-981's judge runs, still
  //    waits for the NEXT round. The goal store's `write()` therefore appends a marker (timestamp +
  //    the active-set signature at that instant) BEFORE it returns; a marker NEWER than the carrier
  //    is proof the derived block cannot contain the change, whatever `age`/`interval`/the durable
  //    attempt window say. The routine stays the carrier's ONLY writer — this gate only decides WHEN
  //    it is due.
  const invalidation = readGoalOutcomeInvalidation(root);
  const invalidationForces = goalOutcomeInvalidationForcesRemeasure(invalidation, carrier.windowEndMs);
  // ⑦a AC-1100: is the incumbent carrier's settled negative ALREADY at its re-measurement ceiling?
  //     Read here (before the trigger is composed) because this reading REFUSES the round rather than
  //     forcing it; the block is `{}` when the carrier is unreadable, which reads as `absent` (the
  //     named state that does NOT block — a pre-AC-1100 carrier must stay rebuildable).
  const incumbentBlock = carrier.carrier?.goalOutcome;
  // `recordOrNull` is the leaf's answer to "is this a plain record" — ⛔ no second spelling of the
  // guard here. The `?? {}` is THIS call site's `absent` contract (readCarrierDispositionBudget reads
  // `dispositionBudget` off a `{}` block as the named `absent` state), ⛔ not the leaf's: the leaf
  // never coerces and never defaults.
  const dispositionBudget = readCarrierDispositionBudget(recordOrNull(incumbentBlock) ?? {});
  const withInvalidation: ThroughputAbRefreshFactValue = {
    ...withGoalOutcome,
    goalOutcomeInvalidation: invalidation.state,
    goalOutcomeInvalidationSignature: invalidation.last?.signature ?? null,
    goalOutcomeInvalidationTs: invalidation.last?.ts ?? null,
    carrierDispositionBudget: dispositionBudget.state,
  };
  /** AC-1100: the settled negative's budget as ONE clause every reason can name. */
  const dispositionClause =
    dispositionBudget.state === "within-budget" || dispositionBudget.state === "at-ceiling"
      ? `dispositionBudget ${dispositionBudget.consecutiveRounds}/${dispositionBudget.maxConsecutiveRounds} (${dispositionBudget.state}) on ${dispositionBudget.draftGoalId ?? "NO named draft GOAL"}`
      : `dispositionBudget ${dispositionBudget.state} (${dispositionBudget.detail})`;
  /** The write-path half of the due judgment, as one clause every reason can name. */
  const invalidationClause =
    invalidation.state === "none"
      ? "no write-path invalidation marker exists"
      : invalidation.state === "consumed"
        ? `the last invalidation marker (${invalidation.last?.signature ?? "?"}, written ${invalidation.last?.ts ?? "?"}) was already consumed`
        : invalidation.state === "unreadable"
          ? `the invalidation carrier is unreadable (${invalidation.detail}) — marker freshness cannot be judged`
          : invalidationForces
            ? `an invalidation marker (${invalidation.last?.signature ?? "?"}) was written at ${invalidation.last?.ts ?? "?"}, AFTER the carrier's window ended ${carrier.windowEnd} — the carrier predates that AC status write`
            : `the invalidation marker (${invalidation.last?.signature ?? "?"}, written ${invalidation.last?.ts ?? "?"}) is older than the carrier's window end ${carrier.windowEnd} — already folded in`;

  // Why the carrier is NOT current — enumerated, never a bare boolean.
  const trigger = buildThroughputAbRefreshTrigger({
    ageDue,
    identityForces,
    measurementNotEvaluated,
    goalOutcomeAcSetForces: goalOutcomeForces,
    goalOutcomeInvalidationForces: invalidationForces,
  });

  // ⑥ fresh enough AND bound to the producer on disk AND a measurement AND the published AC set still
  //   agrees with the live one AND no write-path marker is newer than the carrier AND the carrier is
  //   not a settled negative sitting at its re-measurement ceiling — ZERO spawn, and the Fact says so
  //   explicitly. ⛔ Only the literal `evaluated:true` reads as current, and only an EQUAL AC set (and
  //   a folded-in marker) does. AC-1100: a carrier whose `not-achieved` budget is spent is NOT
  //   `current` — nothing will be measured again until a human adjudicates — so it falls through to
  //   ⑦b and says so (⛔ the two states must not share one word, 硬规则 9).
  if (!ageDue && !identityForces && !measurementNotEvaluated && !goalOutcomeForces && !invalidationForces && !dispositionBudgetBlocksRemeasure(dispositionBudget)) {
    return stampFactOutcome(
      fact(
        "verified",
        { ...withInvalidation, action: "current", trigger, ageHours: round(ageHours) },
        `current: carrier window ended ${round(ageHours)}h ago (<= ${config.maxAgeHours}h threshold), ${identityClause}, ${measurementClause}, ${goalOutcomeClause} and ${invalidationClause} — nothing spawned`,
      ),
      "ran-empty",
    );
  }

  // ⑦ halt gates the SPAWN (observation itself keeps running).
  if (opts.halted) {
    return fact(
      "not-evaluated",
      { ...withInvalidation, action: "halted", ageHours: round(ageHours), trigger },
      `halted: producer spawn suppressed while due by ${trigger} (${identityClause}; ${measurementClause}; ${goalOutcomeClause}; ${invalidationClause}; halt gates the spawn, not the routine track) — nothing spawned`,
    );
  }

  // ⑦b AC-1100 — a SETTLED NEGATIVE AT ITS CEILING is not re-measured. This is the publisher side of
  //    the budget: past the ceiling the producer may only re-publish the same conclusion, so the round
  //    would produce an M+1-th `not-achieved` for a negative that already has M of them. That is the
  //    defect AC-1100 names, and the ceiling is enforced HERE because this routine is the artifact's
  //    ONLY writer. Nothing is spawned, the carrier stays byte-identical, and the round reports
  //    `awaiting-adjudication` — a MEASURED refusal with a named action, ⛔ not a silent no-op and ⛔
  //    not folded into `current`: `current` says "this carrier needs nothing from the wheel", while
  //    this reports that the wheel is PARKED on a human decision (and it is reported whether or not
  //    the carrier is stale, so the parked state is visible from the first round after the ceiling).
  //    The block clears by itself the moment a recorded adjudication changes the chain (a new/renamed
  //    draft GOAL restarts `consecutiveRounds`, so the reading stops being `at-ceiling`).
  if (dispositionBudgetBlocksRemeasure(dispositionBudget)) {
    return stampFactOutcome(
      fact(
        "not-evaluated",
        { ...withInvalidation, action: "awaiting-adjudication", ageHours: round(ageHours), trigger },
        `awaiting-adjudication: the carrier's goalOutcome.verdict is not-achieved and its re-measurement ` +
          `budget is spent — ${dispositionClause}; another round would publish conclusion ` +
          `${(dispositionBudget as { consecutiveRounds: number }).consecutiveRounds + 1} of a settled negative, so the ` +
          `re-measure is REFUSED and the carrier is left untouched until ${(dispositionBudget as { draftGoalId: string | null }).draftGoalId ?? "a draft GOAL"} records a decision (carrier window ended ${round(ageHours)}h ago against a ${config.maxAgeHours}h threshold; ${trigger === null ? "no gate other than the disposition ceiling made this round due" : `also due by ${trigger}`}; ${identityClause}; ${measurementClause}; ${goalOutcomeClause}; ${invalidationClause}) — nothing spawned`,
      ),
      "ran-empty",
    );
  }

  // ⑧ durable attempt window: the loop's own lastRun map is in-memory, so a driver restart would
  //    re-fire every round; the durable window lives in `.quay/routine-last-run.json` (the SAME map
  //    the probe track and the sibling routines use). The window is advanced on EVERY attempt
  //    (success or failure) — otherwise a persistently `evaluated:false` producer would spawn every
  //    driver round (its 35s wall clock would become the duty cycle). The Fact's `action` keeps
  //    "attempted and failed" distinguishable from "did not attempt".
  //    ⑤d's AC-set mismatch, ⑤b's identity mismatch and ⑤e's fresh marker are the THREE exceptions,
  //    each only ONCE per observed state: waiting out the interval would leave an already-stale
  //    carrier published for up to `interval` after the AC set / the producer source already
  //    changed — the exact window those gates exist to close. Each bypass is therefore a
  //    STATE-CHANGE trigger, not an override: the signature acted on is stamped next to the
  //    attempt, so the SAME observation does not bypass again (a persistently failing producer still
  //    costs at most one spawn per distinct AC-set / producer-blob observation, never one per round).
  //    ⑤e's SHORT-CIRCUIT carries the same "once per observation" bound: a fresh marker forces the
  //    round past the interval, and the marker's own `ts` is stamped next to the attempt so a
  //    producer that keeps FAILING cannot turn this into a duty cycle. The marker is also CONSUMED
  //    on a successful rebuild (below), so the normal steady state is `consumed`.
  const lastRunPath = opts.lastRunPath ?? path.join(root, ROUTINE_LAST_RUN_REL);
  const lastMap = readLastRunMap(lastRunPath);
  const last = Number(lastMap[ROUTINE_NAME]);
  const acSetBypassesWindow = acSetSignature !== null && goalOutcomeAcSetBypassesWindow(readGoalOutcomeAcSetAttempt(lastRunPath), acSetSignature);
  const invalidationTs = invalidation.last?.ts ?? null;
  const invalidationBypassesWindow =
    invalidationForces && invalidationTs !== null && readGoalOutcomeInvalidationAttempt(lastRunPath) !== invalidationTs;
  const identityBypassesWindow = identitySignature !== null && producerIdentityBypassesWindow(readProducerIdentityAttempt(lastRunPath), identitySignature);
  if (
    !isDue({ kind: "interval" as const, minutes: config.intervalMinutes }, { now: started, lastRun: last }) &&
    !acSetBypassesWindow &&
    !invalidationBypassesWindow &&
    !identityBypassesWindow
  ) {
    const agoMin = Number.isFinite(last) && last > 0 ? Math.round((started - last) / 60_000) : null;
    return stampFactOutcome(
      fact(
        "not-evaluated",
        { ...withInvalidation, action: "not-due", ageHours: round(ageHours), trigger },
        `not due: due by ${trigger} (${identityClause}; ${measurementClause}; ${goalOutcomeClause}; ${invalidationClause}) but the last attempt was ${agoMin === null ? "never" : `${agoMin}m ago`} within the ${config.intervalMinutes}m interval — nothing spawned`,
      ),
      "not-due",
    );
  }

  // ⑨ the re-measure.
  const producerArgv = resolveProducerArgv({ producerArgv: opts.producerArgv, producerPath: opts.producerPath });
  if (!producerArgv) {
    return stampFactOutcome(
      fact("failed", { ...withInvalidation, action: "failed", ageHours: round(ageHours), producerReason: "producer-unresolvable", trigger }, `failed:producer-unresolvable — the kernel sibling ${PRODUCER_SIBLING} is not resolvable and no --producer <path> was given; nothing spawned`),
      "failed",
    );
  }
  // The producer is aimed at the carrier path in its READ-ONLY form (see the header): it prints the
  // document, this routine writes the staging artifact and promotes it only after validation.
  const argv = [...producerArgv, "--root", root, "--out", path.join(root, CARRIER_REL), "--no-write", "--json"];
  const t0 = now();
  const run = await runAsync(argv, { timeoutMs: opts.timeoutMs ?? PRODUCER_TIMEOUT_MS, collectStderr: true });
  const producerMs = now() - t0;
  // Advance the attempt window BEFORE judging the outcome: the attempt happened either way, and a
  // failed attempt that did not consume the interval would spawn-storm.
  try {
    writeLastRun(lastRunPath, ROUTINE_NAME, started);
    // ⑤d: stamp the mismatch this attempt was FOR, next to the window. Recorded on every spawn that
    // happened with a mismatch (whether or not ⑤d was the gate that made the round due), because
    // this attempt re-derives `goalOutcome.notMet` either way — so the same observation must not
    // bypass the window a second time. ⛔ Only ever written after an attempt: a halted / not-due
    // round must leave the previous stamp alone.
    if (acSetSignature !== null) recordGoalOutcomeAcSetAttempt(lastRunPath, acSetSignature, started);
    // ⑤e: same stamp for the invalidation marker this attempt was FOR. ⛔ Attempted, not consumed —
    // consumption is the SUCCESS path's business; a failure must leave the marker pending (the
    // stamp is what keeps that from spawning every round).
    if (invalidationForces && invalidationTs !== null) recordGoalOutcomeInvalidationAttempt(lastRunPath, invalidationTs);
    // ⑤b: same discipline for the identity reading — the attempt re-derives the carrier's binding
    // either way, so the SAME producer blob must not bypass the window a second time. ⛔ Only ever
    // written after an attempt: a halted / not-due round must leave the previous stamp alone.
    if (identitySignature !== null) recordProducerIdentityAttempt(lastRunPath, identitySignature, started);
  } catch {
    /* a window we cannot persist degrades to "every round is due" — reported by the next attempt's
       Fact, but it must not make THIS attempt's reading disappear. */
  }

  // ⑨b THE LOAD-BEARING CHECKPOINT — the producer has settled, and the only thing this round would
  //     do next is write the staging artifact and rename it onto the carrier. Everything from here to
  //     the promotion is SYNCHRONOUS, so this is the last place the signal can still change fate: if
  //     the caller stopped while the producer was in flight, the fresh measurement is DROPPED (never
  //     staged, never promoted) and the round answers `stopped-mid-round`. The attempt window was
  //     already advanced above — the producer really ran, so that spend stays spent (a stopped round
  //     is not a refunded round).
  if (stopRequested()) {
    return stopped("while the producer was in flight (before the staging write and the promotion)", {
      ...withInvalidation,
      ageHours: round(ageHours),
      trigger,
      producerExit: run.status,
      producerMs,
    });
  }

  const failed = (reasonToken: string, detail: string): Fact<ThroughputAbRefreshFactValue> =>
    stampFactOutcome(
      fact("failed", { ...withInvalidation, action: "failed", ageHours: round(ageHours), trigger, producerReason: reasonToken, producerExit: run.status, producerMs }, `failed:${reasonToken} — ${detail} (carrier left untouched)`),
      "failed",
    );

  if (run.error) {
    const timedOut = /spawn timeout/i.test(run.error.message);
    return failed(timedOut ? "timeout" : "spawn-error", timedOut ? `producer exceeded ${opts.timeoutMs ?? PRODUCER_TIMEOUT_MS}ms` : run.error.message);
  }
  if (run.status !== 0) {
    const stderr = String(run.stderr ?? "").trim().slice(0, 300);
    return failed(`producer-exit-${run.status}`, `producer exited ${run.status}${stderr ? ` — ${stderr}` : ""}`);
  }
  let doc: unknown;
  try {
    doc = JSON.parse(String(run.stdout ?? "").trim());
  } catch (e) {
    return failed("producer-output-unparseable", `stdout is not JSON — ${(e as Error).message}`);
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return failed("producer-output-unparseable", "stdout is not a JSON object");
  }
  const docRec = doc as Record<string, unknown>;

  // Persist the measurement to the staging artifact (inspectable whatever it says). A staging write
  // failure is itself a failed round — and the carrier is still untouched.
  try {
    fs.mkdirSync(path.dirname(base.stagingPath), { recursive: true });
    fs.writeFileSync(base.stagingPath, `${JSON.stringify(docRec, null, 2)}\n`, "utf8");
  } catch (e) {
    return failed("staging-unwritable", `cannot write ${STAGING_REL} — ${(e as Error).message}`);
  }

  if (docRec.evaluated !== true) {
    const producerReason = typeof docRec.reason === "string" && docRec.reason.trim() !== "" ? docRec.reason.trim() : "producer-not-evaluated";
    return failed(producerReason, `the fresh measurement is evaluated:${JSON.stringify(docRec.evaluated ?? null)} (staging artifact kept at ${STAGING_REL}, carrier untouched)`);
  }
  const candidate = docRec.candidate && typeof docRec.candidate === "object" && !Array.isArray(docRec.candidate)
    ? (docRec.candidate as Record<string, unknown>)
    : null;
  const afterRaw = candidate?.windowEnd;
  const afterMs = typeof afterRaw === "string" ? Date.parse(afterRaw) : NaN;
  if (!Number.isFinite(afterMs)) {
    return failed("window-end-unparseable", `the fresh measurement carries no parseable candidate.windowEnd (got ${JSON.stringify(afterRaw ?? null)})`);
  }
  // "strictly later" — a re-measure that re-derives the SAME window is not a refresh (it would
  // otherwise report success while the carrier's freshness never advanced).
  if (afterMs <= carrier.windowEndMs!) {
    return failed("stale-window", `the fresh measurement's windowEnd ${String(afterRaw)} is not later than the incumbent ${carrier.windowEnd}`);
  }

  // AC-977: the fresh measurement must BIND the producer on disk — validated on the STAGING
  // document BEFORE the rename, so a carrier that would still read as superseded never replaces the
  // incumbent (and a refusal leaves the carrier byte-identical, like every other failed predicate).
  // When the identity itself is unreadable we cannot judge the binding: promote as before and let
  // the Fact carry `producerIdentity:"unavailable"` (⛔ never a silent "it matched").
  const freshBinding = readProducerBindingBlock(docRec);
  if (producer.state === "bound") {
    if (freshBinding.state === "absent") {
      return failed(
        "producer-binding-missing",
        `the fresh measurement carries no producerBinding.producerSha (${freshBinding.detail}) while the on-disk producer is ${producer.sha} — refusing to promote a carrier AC-977 would still reject`,
      );
    }
    if (freshBinding.state === "malformed" || freshBinding.sha !== producer.sha) {
      return failed(
        "producer-binding-stale",
        `the fresh measurement binds producer ${String(freshBinding.sha).slice(0, 12)}${freshBinding.state === "malformed" ? ` (${freshBinding.detail})` : ""} but the on-disk producer is ${producer.sha.slice(0, 12)} — refusing to promote a carrier that would still read as superseded`,
      );
    }
  }

  // Promote: ONE same-directory rename. Then read the carrier back — the fact reports what is on
  // disk, not what we intended to write (hard rule 4c).
  try {
    fs.renameSync(base.stagingPath, base.carrierPath);
  } catch (e) {
    return failed("promotion-failed", `cannot rename ${STAGING_REL} onto ${CARRIER_REL} — ${(e as Error).message}`);
  }
  const readBack = readThroughputAbCarrier(root);
  const readBackBinding = readProducerBindingBlock(readBack.carrier);
  if (readBack.state !== "ok" || readBack.windowEndMs !== afterMs) {
    return stampFactOutcome(
      fact(
        "failed",
        { ...withInvalidation, action: "failed", ageHours: round(ageHours), trigger, producerReason: "post-write-mismatch", producerExit: run.status, producerMs, afterWindowEnd: readBack.windowEnd, afterProducerSha: readBackBinding.sha },
        `failed:post-write-mismatch — the carrier reads back as ${readBack.state} with windowEnd ${JSON.stringify(readBack.windowEnd)} after the promotion (expected ${String(afterRaw)})`,
      ),
      "failed",
    );
  }
  if (producer.state === "bound" && readBackBinding.sha !== producer.sha) {
    return stampFactOutcome(
      fact(
        "failed",
        { ...withInvalidation, action: "failed", ageHours: round(ageHours), trigger, producerReason: "post-write-binding-mismatch", producerExit: run.status, producerMs, afterWindowEnd: readBack.windowEnd, afterProducerSha: readBackBinding.sha },
        `failed:post-write-binding-mismatch — the carrier on disk binds producer ${String(readBackBinding.sha).slice(0, 12)} after the promotion (expected ${producer.sha.slice(0, 12)})`,
      ),
      "failed",
    );
  }
  // AC-979: the thing ON DISK after the rename must itself be a measurement. The producer document
  // was already required to carry `evaluated:true` (above), so this is a READ-BACK, not a restated
  // intent (hard rule 4c): if the bytes that landed do not say `evaluated:true`, the round is a
  // failure — ⛔ a non-measurement may never be written as `refreshed`.
  if (readBack.measurement !== "evaluated") {
    return stampFactOutcome(
      fact(
        "failed",
        { ...withInvalidation, action: "failed", ageHours: round(ageHours), trigger, producerReason: "post-write-not-evaluated", producerExit: run.status, producerMs, afterWindowEnd: readBack.windowEnd, afterProducerSha: readBackBinding.sha },
        `failed:post-write-not-evaluated — the carrier reads back with evaluated:${JSON.stringify((readBack.carrier ?? {}).evaluated ?? null)} (measurement ${readBack.measurement}) after the promotion — a non-measurement must not read as refreshed`,
      ),
      "failed",
    );
  }
  const beforeBindingLabel = binding.sha === null ? binding.state : binding.sha.slice(0, 12);
  const afterBindingLabel = readBackBinding.sha === null ? `${readBackBinding.state} (identity unavailable)` : readBackBinding.sha.slice(0, 12);
  // ⑤e CONSUME: the carrier on disk is now NEWER than every marker that was pending at judgement
  // time, so those markers have done their job. Appended (never rewritten) and keyed on the marker's
  // own `ts`, so a marker written WHILE this rebuild ran stays pending for the next round. ⛔ Only on
  // this path — every failure above returns before it, leaving the marker pending (the attempt stamp
  // is what keeps a failing producer from becoming a duty cycle).
  const consumed =
    invalidation.state === "pending" && invalidation.last !== null
      ? consumeGoalOutcomeInvalidation(root, {
          invalidatedTs: invalidation.last.ts,
          signature: invalidation.last.signature,
          carrierWindowEnd: readBack.windowEnd,
          at: new Date(now()).toISOString(),
        })
      : false;
  return stampFactOutcome(
    fact(
      "verified",
      {
        ...withInvalidation,
        action: "refreshed",
        ageHours: round(ageHours),
        trigger,
        goalOutcomeInvalidation: consumed || invalidation.state !== "pending" ? "consumed" : invalidation.state,
        afterWindowEnd: readBack.windowEnd,
        afterProducerSha: readBackBinding.sha,
        producerExit: run.status,
        producerMs,
      },
      `refreshed: carrier window advanced ${carrier.windowEnd} -> ${readBack.windowEnd} and producerBinding ${beforeBindingLabel} -> ${afterBindingLabel} (due by ${trigger}; was ${round(ageHours)}h old; ${goalOutcomeClause}; ${invalidationClause}; producer ${producerMs}ms)`,
    ),
    "ran-empty",
  );
}

// ── the routine ─────────────────────────────────────────────────────────────────────────────────
export interface ThroughputAbRefreshRoutineOptions extends Omit<RunThroughputAbRefreshOptions, "root" | "config" | "configError"> {}

/** Build the Layer-1b routine from an ALREADY-PARSED config read (the injection discipline: the
 *  driver's routine table must not read workspace state itself). */
export function buildThroughputAbRefreshRoutine(
  root: string,
  read: ThroughputAbRefreshConfigRead,
  opts: ThroughputAbRefreshRoutineOptions = {},
): RoutineSpec {
  const minutes = read.config?.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES;
  // The SECOND due clock (see `evaluateThroughputAbForceDue`'s header). ⛔ Absent when the routine
  // is not actually on: `enabled:false` / a malformed section are OBSERVABLE states (the routine
  // still runs on its interval and records `disabled` / `failed`), but they are not "state changes
  // that force a re-measure" — forcing them would spawn a Fact per round for a routine that is
  // deliberately off, which is the noise the kill switch exists to avoid.
  const forceDue =
    read.error !== null || read.config?.enabled === false
      ? undefined
      : (): { forced: boolean; reason: string | null; evaluated: boolean } => {
          const reading = evaluateThroughputAbForceDue(root);
          return {
            forced: reading.evaluated && reading.trigger !== null,
            reason: reading.detail,
            evaluated: reading.evaluated,
          };
        };
  return {
    name: ROUTINE_NAME,
    schedule: { kind: "interval", minutes },
    ...(forceDue ? { forceDue } : {}),
    run: async (ctx) => {
      const roundFact = await runThroughputAbRefreshRound({
        ...opts,
        root,
        config: read.config,
        configError: read.error,
        halted: ctx?.halted === true,
        // The driver's cooperative stop signal is the routine's ONLY way to learn it has been
        // abandoned by the caller-side stop grace (see "A STOPPED ROUND WRITES NOTHING" in the
        // header). ⛔ Not `ctx?.signal` alone: an embedder/test that passed `signal` in `opts` must
        // keep it when the loop supplies a context without one.
        signal: ctx?.signal ?? opts.signal,
      });
      // AC-988: an invocation must leave behind MORE than "the carrier's age was judged" — the carrier's
      // goal-level verdict gets a disposition record every time it is read. The carrier is read AGAIN
      // from disk, AFTER the round (hard rule 4c): when this round promoted a fresh measurement, the
      // disposition must describe the bytes that landed, ⛔ not the incumbent held in memory before the
      // rename. The kill switch is the ONE path that suppresses it — see the section header.
      if ((roundFact.value as ThroughputAbRefreshFactValue | null)?.action === "disabled") return [roundFact];
      return [roundFact, buildGoalOutcomeDispositionFact(root, readThroughputAbCarrier(root))];
    },
  };
}

export interface ThroughputAbRefreshAssemblyRead {
  present: boolean;
  carrierPresent: boolean;
  error: string | null;
  enabled: boolean;
}

/** Production entry: read `.quay/config.yml` and build the routine. NEVER throws (an optional
 *  routine track must not take down the driver's startup) — an unreadable config is reported through
 *  `error` for the caller to surface VISIBLY (hard rules 3b/9).
 *
 *  `routine` is null ONLY when neither the section nor the carrier exists: an undeclared workspace
 *  with no main-metric carrier keeps the EXACT routine set it had before. A declared section (even
 *  `enabled:false`, even malformed) always yields a routine, and so does an existing carrier
 *  (DEFAULT-ON — see the header for why the carrier's presence is itself the declaration). */
export function throughputAbRefreshRoutineFromConfig(
  root: string,
  opts: ThroughputAbRefreshRoutineOptions = {},
): { routine: RoutineSpec | null; error: string | null; present: boolean; enabled: boolean; carrierPresent: boolean; maxAgeHours: number } {
  const read = readThroughputAbRefreshConfig(root);
  const carrierPresent = fs.existsSync(path.join(path.resolve(root), CARRIER_REL));
  const assemble = read.present || carrierPresent;
  return {
    routine: assemble ? buildThroughputAbRefreshRoutine(root, read, opts) : null,
    error: read.error,
    present: read.present,
    enabled: assemble && read.config?.enabled !== false,
    carrierPresent,
    // The threshold the process actually assembled (a declared `max_age_hours` wins over the
    // default) — the startup line must name it, not restate the default (硬规则 3b/9).
    maxAgeHours: read.config?.maxAgeHours ?? DEFAULT_MAX_AGE_HOURS,
  };
}

/** The assembly line for the driver's startup log, as ONE string (hard rule 3b/9: absent /
 *  disabled / malformed / running must not look the same in the startup log, and the cadence +
 *  threshold + budget the process actually assembled must be readable from the reload line). */
export function formatThroughputAbRefreshAssembly(a: ThroughputAbRefreshAssemblyRead & { intervalMinutes: number; maxAgeHours?: number }): string {
  if (a.error !== null) return `throughput-ab-refresh 例程已装配（${a.error} — 每轮记 failed、零 spawn）`;
  if (!a.present && !a.carrierPresent) {
    return `未声明 loop.throughput_ab_refresh 且 ${CARRIER_REL} 不存在 — throughput-ab-refresh 例程未装配（例程表与未接此轨时逐条一致）`;
  }
  if (!a.enabled) return "throughput-ab-refresh 例程已装配（enabled:false — 每轮记 not-evaluated:disabled，零 spawn）";
  const maxAge = a.maxAgeHours ?? DEFAULT_MAX_AGE_HOURS;
  const budget = refreshBudgetHours({ maxAgeHours: maxAge, intervalMinutes: a.intervalMinutes, producerWallclockHours: PRODUCER_WALLCLOCK_HOURS });
  const declared = a.present ? "声明的节奏" : `未声明 loop.throughput_ab_refresh ⇒ 缺省节奏（default-on：${CARRIER_REL} 存在即装配）`;
  return `throughput-ab-refresh 例程已装配（enabled, interval=${a.intervalMinutes}m, max_age=${maxAge}h, T+I/60+W=${budget.toFixed(2)}h <= ${THRESHOLD_BUDGET_HOURS}h，${declared}；report-only：每 due 轮按墙钟判龄，超阈值才 spawn 生产者一次，校验通过才 rename 覆盖载体）`;
}
