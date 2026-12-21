#!/usr/bin/env node
// GOAL-925 / AC-1031 — SUITE `main` SCHEDULER WALL vs the POST-MAIN TAIL, SPLIT ONLY AT SOURCE BOUNDARIES.
//
// ── WHAT IT ANSWERS ─────────────────────────────────────────────────────────────────────────────
// A real full-suite round records a long runner phase named `end` (P50 ≈ 674 s on the named window)
// while the scheduler's own `main` group wall is much shorter (P50 ≈ 152 s), and the round total is
// ≈ 906 s. The open question this instrument exists for is: **what is inside `end`?**
//
//   (a) the unified scheduler still EXECUTING test files after the `main` group closed, or
//   (b) the post-run namespace / leak cleanup and process teardown (scripts/test.sh's suite tail),
//   (c) both, in what proportion.
//
// It answers that by splitting `end` at a boundary the CARRIER ITSELF carries — the last dispatched
// test file's finish (`perFile[].endedAtMs`, emitted by the scheduler as `__PERFILE__ … end_ms=`).
// It never answers it from the phase's NAME (`end` sounds like "cleanup") or from a configuration
// flag; a phase whose interval has no in-interval file evidence is reported `not-evaluated`.
//
// ── THE INTERVALS, AND WHAT EACH ONE INCLUDES (all re-derived, never asserted) ──────────────────
//   total_ms                     record.durationMs — runner wall, round start → verdict write
//   static_phase_wall_ms         phases[static].wall_ms — suite-child start → scheduler start marker
//                                (lock wait + resource gate + build + the static checks)
//   static_checks_ms             record.static_phase_ms — only the static-check segment (absent on
//                                rounds that did not emit the fixed-overhead burst ⇒ null, never 0)
//   main_phase_wall_ms           phases[main].wall_ms — scheduler start marker → main-group close
//   main_group_ms                record.main_phase_ms — the scheduler's OWN main group wall
//   scheduler_pre_main_ms        main_phase_wall_ms − main_group_ms — scheduler start-up (LPT order,
//                                group classification) up to the first main-group dispatch
//   serial_group_ms/lowconc_group_ms  record.serial_phase_ms / lowconc_phase_ms — the sibling groups'
//                                own walls, which OVERLAP main (never additive; reported apart)
//   end_phase_ms                 phases[end].wall_ms — main-group close → suite exit (finalize())
//   tail_execution_ms            max(perFile[].endedAtMs) − phases[main].end_ms — test execution
//                                INSIDE `end` (files still finishing/draining after main closed)
//   tail_cleanup_ms              phases[end].end_ms − max(perFile[].endedAtMs) — everything after the
//                                last test file finished: the scheduler's close tick + test.sh's
//                                suite tail (namespace sweep, tmux-leak scan, slot release) + exit
//   test_execution_ms            max(perFile[].endedAtMs) − min(perFile[].startedAtMs) — the whole
//                                scheduler execution span (independent of where main closed)
//
// IDENTITY (checked per round, exact): tail_execution_ms + tail_cleanup_ms === end_phase_ms.
// It holds because phases[main].end_ms === phases[end].start_ms (the accumulator writes both from
// one `now`), so the split is a partition of the SAME interval — not two overlapping estimates.
//
// ── WHY perFile.end_ms IS A REAL BOUNDARY AND `end` IS NOT (hard rules 3 / 3b / 4 / 4b / 4c) ────
// `plugin/scripts/suite-scheduler.ts` emits `__PERFILE__ duration_ms=<d> <path> passed=<b>
// end_ms=<epoch>` in finishFile() for EVERY dispatched file (heavy tail included), and the runner
// projects it into `perFile[].endedAtMs`. The clocks are the same host clock the phase accumulator
// reads (Date.now()), so max(endedAtMs) is directly comparable with phases[*].start_ms/end_ms.
// The scheduler's own total-wall marker (`__OVERHEAD__ scheduler_ms=`, emitted in the tick right
// after the last finishFile) is NOT persisted in the round record — so the sub-second close tick
// cannot be separated from the test.sh tail and is explicitly counted as `not-evaluated` for that
// narrower reading (`schedulerCloseVsCleanup`) rather than attributed to either side.
// The phase NAME is never an input to the classification: `classifyEnd()` reads only the interval
// arithmetic and the per-file evidence.
//
// ── PROVENANCE AND REPRODUCIBILITY ─────────────────────────────────────────────────────────────
// The live carrier (`.quay/verification-round.jsonl`, gitignored, rotated) is read ONLY by
// `--measure`, which freezes onto the committed artifact every projected round (phase records,
// group walls, and a per-round per-file summary: count / files with end_ms / first start / last
// end / files started-after-main-close / files finished-after-main-close) plus the carrier's
// observed first/last instant and the selection rule. `--check` re-derives every report number
// from those frozen projections and writes nothing — so it runs in a fresh worktree where `.quay/`
// does not exist. What the check CANNOT prove is that the frozen projections were extracted from
// the live carrier without tampering (a human-audited claim recorded in `sources`).
//
// ── SOURCE-DERIVED SEMANTICS (AC2) ─────────────────────────────────────────────────────────────
// The artifact carries `semantics.anchors`: every marker/reader the decomposition depends on, as
// {id, file, pattern, claim}. `--check` re-reads those source files and requires every pattern to
// still be present. A rename/removal of a marker therefore REDS the check instead of silently
// leaving a stale semantic claim in the artifact (hard rule 4b: the reading is only as good as the
// producer it names).
//
// ── NEGATIVE / POSITIVE ARMS (run in memory on every --check) ──────────────────────────────────
//   1  positive control      the committed rounds yield ≥1 split-measured round and the exact
//                            tail_execution+tail_cleanup=end identity
//   2  missing end phase     delete `end` from a frozen round ⇒ that round is not-evaluated (named
//                            reason), never counted as zero
//   3  ambiguous boundary    last test file finishes BEFORE main closed ⇒ split not-evaluated,
//                            readings null (never a negative duration, never 0)
//   4  missing file evidence remove perFile ⇒ phase readings stay measured, the split is
//                            not-evaluated with a named cause
//   5  name-only             a phase literally named `end` with no per-file evidence is NOT
//                            classified as a scheduler tail
//   6  config-only           a round carrying buckets="full" and a duration but no phase/file
//                            evidence is NOT classified
//   7  measured zero         last file finishes exactly at main close ⇒ tail_execution=0 is a
//                            MEASURED zero and classifies `post-scheduler-tail-only` (distinct
//                            from not-evaluated)
//   8  tampered phase record a mutated wall_ms breaks the phase integrity check
//   9  tampered report       a mutated stored percentile fails re-derivation
//  10  dropped round         removing a frozen round changes n and fails re-derivation
//  11  tampered main_phase_ms a mutated main group wall fails re-derivation
//  12  source anchor missing dropping one anchor pattern makes the source-semantics check fail
//  13  exclusion has cause   every excluded round carries ≥1 named reason
//
// ── EXIT CODES (four-valued, hard rule 3) ──────────────────────────────────────────────────────
//   0  every invariant holds, every report number re-derives, every arm fires, and ≥1 real round in
//      the named window is split-measured
//   1  violation (one named line each, including a negative arm that did NOT fire)
//   3  not evaluated — the committed artifact or a named source file is absent/unreadable (an
//      absent artifact is NOT a pass)
//
// ── USAGE ──────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal925-suite-tail.mjs --check [--root <repo>] [--json]
//   node scripts/analysis/goal925-suite-tail.mjs --selfcheck [--root <repo>] [--json]
//   node scripts/analysis/goal925-suite-tail.mjs --measure --main-root <workspace> \
//        [--root <repo>] [--out <path>]
//       `--measure` reads `<workspace>/.quay/verification-round.jsonl` and writes the artifact.
//       `--check` / `--selfcheck` read committed files only and write nothing.
//
// ⛔ STRUCTURAL SANDBOX: no test is removed, no concurrency knob, threshold, production writer or
//    driver state is touched. `--measure` writes only the named artifact path.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

export const SCHEMA = "quay.goal925-suite-tail";
export const SCHEMA_VERSION = 1;
export const ARTIFACT_REL = "docs/analysis/goal925-suite-tail.json";
export const CARRIER_REL = ".quay/verification-round.jsonl";

/**
 * The named natural window. NOT an arbitrary span: one complete UTC+8 calendar day (the workspace's
 * local production day), which is also the window the AC-1031 origin readings were taken from
 * (total P50 ≈ 906 s, main_phase_ms P50 ≈ 152 s, `end` P50 ≈ 674 s — all three reproduce on it).
 * Half-open: [start, end).
 */
export const WINDOW = Object.freeze({
  name: "2026-12-20 (UTC+8 calendar day — one complete natural production day)",
  start: "2026-12-19T16:00:00.000Z",
  end: "2026-12-20T16:00:00.000Z",
  localStart: "2026-12-20T00:00:00+08:00",
  localEnd: "2026-12-21T00:00:00+08:00",
  timezone: "UTC+8",
  selection: "round.startedAt ∈ [start, end) — the round is attributed to the day it STARTED in",
  why:
    "a calendar day is a natural production window (not an arbitrary slice of the carrier), and the " +
    "AC's origin readings reproduce exactly on it; the half-open bound keeps a round starting exactly " +
    "at midnight in exactly one day",
});

/** The unified-scheduler phase sequence this instrument's semantics are defined on. */
export const PHASE_SEQUENCE = Object.freeze(["static", "main", "end"]);

/**
 * Source anchors the decomposition depends on. FROZEN INTO THE ARTIFACT; `--check` re-reads these
 * files and requires every pattern to still be present (AC2 — semantics come from source, not from
 * a phase name). A pattern that disappears REDS the check: the artifact would otherwise keep
 * claiming a boundary the current producer no longer emits.
 */
export const REQUIRED_ANCHORS = Object.freeze([
  {
    id: "scheduler-main-group-close",
    file: "plugin/scripts/suite-scheduler.ts",
    pattern: "__OVERHEAD__ ${group}_phase_ms=",
    claim:
      "each group (serial/lowconc/main/heavy) emits its own wall at close; `main_phase_ms` in the " +
      "round record is this marker's value for the main group — a GROUP wall, not the suite wall",
  },
  {
    id: "scheduler-total-wall",
    file: "plugin/scripts/suite-scheduler.ts",
    pattern: "__OVERHEAD__ scheduler_ms=",
    claim:
      "the scheduler's total wall is emitted when every queue has drained — in the tick right after " +
      "the last finishFile. This marker is NOT persisted in the round record, which is why the " +
      "scheduler's exact close instant is reported not-evaluated",
  },
  {
    id: "per-file-end-instant",
    file: "plugin/scripts/suite-scheduler.ts",
    pattern: "__PERFILE__ duration_ms=",
    claim:
      "every dispatched file (heavy tail included) emits `__PERFILE__ … end_ms=<epoch>` at its finish; " +
      "the runner projects it into perFile[].endedAtMs — THE boundary the `end` split uses",
  },
  {
    id: "runner-scheduler-start-boundary",
    file: "plugin/scripts/full-suite-runner.ts",
    pattern: "schedulerStartRe",
    claim:
      "the runner opens the `main` phase at test.sh's `scheduler: unified group-budget scheduler` " +
      "marker — so phases[main].start_ms is the scheduler window start",
  },
  {
    id: "runner-main-end-boundary",
    file: "plugin/scripts/full-suite-runner.ts",
    pattern: "schedulerMainDoneRe",
    claim:
      "the runner closes `main` and opens `end` at `__OVERHEAD__ main_phase_ms=` (falling back to " +
      "`scheduler_ms` when main never ran) — so phases[main].end_ms === phases[end].start_ms",
  },
  {
    id: "runner-phase-finalize",
    file: "plugin/scripts/full-suite-runner.ts",
    pattern: "phaseAccount?.finalize()",
    claim:
      "the `end` record is closed at suite exit, BEFORE the post-suite journal poll — so end.wall_ms " +
      "is the real exit-spanning wall of the suite child, not a poll tail",
  },
  {
    id: "runner-round-main-phase-ms",
    file: "plugin/scripts/full-suite-runner.ts",
    pattern: "main_phase_ms: phaseMs.main_phase",
    claim: "the round record's main_phase_ms is the scheduler's main-group marker value",
  },
  {
    id: "runner-round-phases",
    file: "plugin/scripts/full-suite-runner.ts",
    pattern: "phases: phaseAccount.records",
    claim: "the round record's phases[] is the accumulator's record sequence (static → main → end)",
  },
  {
    id: "test-sh-post-scheduler-tail",
    file: "scripts/test.sh",
    pattern: "full_suite_lock_release",
    claim:
      "after the scheduler child exits test.sh runs the suite tail (namespace sweep, tmux leak scan, " +
      "slot release) and exits — this is what `tail_cleanup_ms` covers, and it is the ONLY thing " +
      "after the last test file finishes",
  },
]);

export const REQUIRED_ANCHOR_IDS = Object.freeze(REQUIRED_ANCHORS.map((a) => a.id));

/** Classification vocabulary for the `end` interval. `not-evaluated` is a first-class member. */
export const END_CLASSES = Object.freeze([
  "scheduler-execution-tail", // files were still being DISPATCHED after main closed
  "scheduler-drain-tail", // no new dispatch, but already-running files finished inside `end`
  "post-scheduler-tail-only", // zero file completions inside `end` — a MEASURED zero
  "not-evaluated", // no usable boundary (named cause), never silently 0
]);

// ── small helpers ─────────────────────────────────────────────────────────────────────────────
const finite = (x) => typeof x === "number" && Number.isFinite(x);

export function nearestRank(xs, p) {
  const vals = xs.filter(finite).sort((a, b) => a - b);
  if (!vals.length) return null;
  const i = Math.max(0, Math.min(vals.length - 1, Math.ceil((p / 100) * vals.length) - 1));
  return vals[i];
}

/** Nearest-rank percentiles. Empty sample ⇒ n=0 and NULL readings (never 0 — hard rules 3/3b). */
export function quantiles(xs) {
  const vals = xs.filter(finite);
  if (!vals.length) return { n: 0, p50: null, p90: null, p95: null };
  return { n: vals.length, p50: nearestRank(vals, 50), p90: nearestRank(vals, 90), p95: nearestRank(vals, 95) };
}

/** Deterministic serialisation: the artifact must not drift because of key order. */
export function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
}

function sha256(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

export function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}

function readText(p) {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return null;
  }
}

function readJsonl(p) {
  const text = readText(p);
  if (text === null) return null;
  const out = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      /* a malformed line is skipped, never treated as a valid record */
    }
  }
  return out;
}

// ── per-round derivation (pure: frozen projection in, readings + reasons out) ──────────────────
function emptyReadings() {
  return {
    total_ms: null,
    static_phase_wall_ms: null,
    static_checks_ms: null,
    static_pre_check_wall_ms: null,
    main_phase_wall_ms: null,
    main_group_ms: null,
    scheduler_pre_main_ms: null,
    serial_group_ms: null,
    lowconc_group_ms: null,
    end_phase_ms: null,
    tail_execution_ms: null,
    tail_cleanup_ms: null,
    test_execution_ms: null,
    outside_phase_accumulator_ms: null,
  };
}

/**
 * Derive one round's readings from its FROZEN projection. Pure — no clock, no live carrier — so the
 * negative arms can hand it mutated inputs and a detector that silently stops firing fails its arm.
 *
 * Three states, each with a NAMED cause when it is not `measured`:
 *   phaseState  the phase records (static/main/end) are structurally usable
 *   splitState  the `end` interval can be partitioned at the last test-file finish
 */
export function deriveRound(round) {
  // `integrity` = the record CONTRADICTS ITSELF (arithmetic that cannot hold). That is different
  // from a legitimately incomplete carrier: an incomplete round is excluded from the sample, but a
  // self-contradictory one is a CORRUPT frozen record and the check treats it as a violation — a
  // tampered record must not be able to shrink the sample silently by "earn-ing" a reason.
  const integrity = [];
  const phaseReasons = [];
  const splitReasons = [];
  const r = round ?? {};
  const phases = Array.isArray(r.phases) ? r.phases : null;
  const names = phases ? phases.map((p) => (p && typeof p.phase === "string" ? p.phase : "(unnamed)")) : [];

  if (!phases || phases.length === 0) {
    phaseReasons.push("the round carries no phases[] — the runner never reached its phase accumulator");
  } else if (names.join(",") !== PHASE_SEQUENCE.join(",")) {
    phaseReasons.push(
      `phases are [${names.join(",")}], not the unified-scheduler sequence [${PHASE_SEQUENCE.join(",")}]`,
    );
  } else {
    for (const p of phases) {
      if (!finite(p.start_ms) || !finite(p.end_ms) || !finite(p.wall_ms)) {
        phaseReasons.push(`phase ${p.phase} lacks a numeric start_ms/end_ms/wall_ms`);
        continue;
      }
      if (p.wall_ms !== p.end_ms - p.start_ms) {
        integrity.push(`phase ${p.phase}: wall_ms=${p.wall_ms} ≠ end_ms−start_ms=${p.end_ms - p.start_ms}`);
      }
      if (p.end_ms < p.start_ms) integrity.push(`phase ${p.phase}: end_ms=${p.end_ms} < start_ms=${p.start_ms}`);
    }
    const [, mainP, endP] = phases;
    if (finite(mainP.end_ms) && finite(endP.start_ms) && mainP.end_ms !== endP.start_ms) {
      integrity.push(
        `main.end_ms=${mainP.end_ms} ≠ end.start_ms=${endP.start_ms} — the phase boundary is not contiguous, ` +
          `so the two records do not partition one interval`,
      );
    }
    if (!finite(r.main_phase_ms)) {
      phaseReasons.push("the round carries no numeric main_phase_ms (the scheduler's main-group wall)");
    } else if (finite(mainP.wall_ms) && mainP.wall_ms - r.main_phase_ms < 0) {
      integrity.push(
        `the scheduler's main-group wall (main_phase_ms=${r.main_phase_ms}) EXCEEDS the runner's main phase ` +
          `window (${mainP.wall_ms}) that contains it — the two carriers disagree about the same interval`,
      );
    }
    if (!finite(r.durationMs) || r.durationMs <= 0) {
      phaseReasons.push("the round carries no positive durationMs (the runner's total wall)");
    }
  }
  phaseReasons.push(...integrity);

  let readings = emptyReadings();
  if (phaseReasons.length === 0) {
    const [staticP, mainP, endP] = phases;
    const phaseSum = phases.reduce((s, p) => s + p.wall_ms, 0);
    readings.total_ms = r.durationMs;
    readings.static_phase_wall_ms = staticP.wall_ms;
    readings.static_checks_ms = finite(r.static_phase_ms) ? r.static_phase_ms : null;
    readings.static_pre_check_wall_ms =
      readings.static_checks_ms === null ? null : staticP.wall_ms - readings.static_checks_ms;
    readings.main_phase_wall_ms = mainP.wall_ms;
    readings.main_group_ms = r.main_phase_ms;
    readings.scheduler_pre_main_ms = mainP.wall_ms - r.main_phase_ms;
    readings.serial_group_ms = finite(r.serial_phase_ms) ? r.serial_phase_ms : null;
    readings.lowconc_group_ms = finite(r.lowconc_phase_ms) ? r.lowconc_phase_ms : null;
    readings.end_phase_ms = endP.wall_ms;
    readings.outside_phase_accumulator_ms = r.durationMs - phaseSum;
    if (readings.outside_phase_accumulator_ms < 0) {
      integrity.push(
        `Σ phases (${phaseSum} ms) EXCEEDS durationMs (${r.durationMs} ms) — the phase records cannot fit ` +
          `inside the round that produced them`,
      );
      phaseReasons.push(integrity[integrity.length - 1]);
    }
  }

  // A reading derived from a record that does not close is NOT published: if ANY reason fired, the
  // whole reading block goes back to null (never a partially-trusted number — hard rule 3b).
  const phaseState = phaseReasons.length ? "not-evaluated" : "measured";
  if (phaseState !== "measured") readings = emptyReadings();

  // ── the split boundary: the last dispatched test file's finish, from the scheduler's own emitter.
  const pf = r.perFile && typeof r.perFile === "object" ? r.perFile : null;
  if (!pf) {
    splitReasons.push(
      "the round carries no perFile projection — the last test-file finish (the only in-carrier boundary " +
        "inside `end`) is absent, so the split is not-evaluated",
    );
  } else if (!finite(pf.count) || pf.count <= 0) {
    splitReasons.push("perFile.count is not a positive number — no dispatched file is recorded");
  } else if (pf.withEndMs !== pf.count) {
    splitReasons.push(
      `only ${pf.withEndMs}/${pf.count} per-file records carry end_ms — the scheduler's per-file boundary ` +
        `is incomplete, so the last finish cannot be trusted`,
    );
  } else if (finite(r.plannedFiles) && r.plannedFiles !== pf.count) {
    splitReasons.push(
      `perFile.count=${pf.count} ≠ plannedFiles=${r.plannedFiles} — the file set is incomplete, so the ` +
        `last finish may not be the scheduler's last file`,
    );
  } else if (!finite(pf.lastEndAtMs)) {
    splitReasons.push("perFile carries no last end_ms instant");
  }

  let fileEvidence = {
    count: finite(pf?.count) ? pf.count : null,
    withEndMs: finite(pf?.withEndMs) ? pf.withEndMs : null,
    filesStartedAfterMainClose: finite(pf?.startedAfterMainClose) ? pf.startedAfterMainClose : null,
    filesFinishedAfterMainClose: finite(pf?.finishedAfterMainClose) ? pf.finishedAfterMainClose : null,
  };

  let splitState = "not-evaluated";
  if (phaseState !== "measured") {
    splitReasons.push(...phaseReasons.map((x) => `phase records unusable: ${x}`));
  } else if (splitReasons.length === 0) {
    const mainP = phases[1];
    const endP = phases[2];
    const tail = pf.lastEndAtMs - mainP.end_ms;
    if (tail < 0) {
      splitReasons.push(
        `the last test file finished ${-tail} ms BEFORE the main group closed — the file evidence and the ` +
          `phase boundary disagree, so the \`end\` interval cannot be split at this boundary (ambiguous)`,
      );
    } else {
      const cleanup = endP.end_ms - pf.lastEndAtMs;
      if (cleanup < 0) {
        splitReasons.push(
          `the last test file finished ${-cleanup} ms AFTER the suite-exit boundary (phases[end].end_ms) — ` +
            `the records disagree, so the split is ambiguous`,
        );
      } else {
        splitState = "measured";
        readings.tail_execution_ms = tail;
        readings.tail_cleanup_ms = cleanup;
        readings.test_execution_ms =
          finite(pf.firstStartAtMs) && pf.lastEndAtMs >= pf.firstStartAtMs ? pf.lastEndAtMs - pf.firstStartAtMs : null;
        if (readings.tail_execution_ms + readings.tail_cleanup_ms !== readings.end_phase_ms) {
          splitReasons.push(
            `the split does not partition \`end\` (tail_execution ${readings.tail_execution_ms} + tail_cleanup ` +
              `${readings.tail_cleanup_ms} ≠ end_phase ${readings.end_phase_ms})`,
          );
          splitState = "not-evaluated";
          readings.tail_execution_ms = null;
          readings.tail_cleanup_ms = null;
          readings.test_execution_ms = null;
        }
      }
    }
  }

  const derived = {
    taskId: r.taskId ?? null,
    runId: r.runId ?? null,
    startedAt: r.startedAt ?? null,
    state: r.state ?? null,
    buckets: r.buckets ?? null,
    phaseState,
    splitState,
    readings,
    fileEvidence,
    phaseReasons,
    splitReasons,
    integrity,
  };
  derived.endClass = classifyEnd(derived);
  return derived;
}

/**
 * Classify the `end` interval. ⛔ The phase's NAME and the round's configuration (`buckets`, knobs)
 * are NOT inputs: only the interval arithmetic and the scheduler's per-file evidence are. A phase
 * that is merely NAMED `end`, or a round merely CONFIGURED as a full suite, cannot be classified.
 */
export function classifyEnd(derived) {
  const d = derived ?? {};
  if (d.phaseState !== "measured") {
    return {
      class: "not-evaluated",
      reason: (d.phaseReasons ?? ["no phase records"])[0] ?? "no phase records",
    };
  }
  if (d.splitState !== "measured") {
    return {
      class: "not-evaluated",
      reason: (d.splitReasons ?? ["no split evidence"])[0] ?? "no split evidence",
    };
  }
  const tail = d.readings?.tail_execution_ms;
  if (!finite(tail)) {
    return { class: "not-evaluated", reason: "tail_execution_ms is absent — no in-interval file evidence" };
  }
  if (tail === 0) {
    return {
      class: "post-scheduler-tail-only",
      reason: "no dispatched test file finished inside `end` — the whole interval is post-scheduler tail",
    };
  }
  const started = d.fileEvidence?.filesStartedAfterMainClose;
  if (finite(started) && started > 0) {
    return {
      class: "scheduler-execution-tail",
      reason: `${started} file(s) were DISPATCHED after the main group closed; ${tail} ms of ` +
        `test execution sit inside \`end\``,
    };
  }
  return {
    class: "scheduler-drain-tail",
    reason:
      `no new dispatch after the main group closed, but already-running file(s) finished inside \`end\` ` +
      `(${tail} ms)`,
  };
}

// ── the window report (pure: frozen rounds in, every reported number out) ──────────────────────
const READING_KEYS = Object.freeze([
  "total_ms",
  "static_phase_wall_ms",
  "static_checks_ms",
  "static_pre_check_wall_ms",
  "main_phase_wall_ms",
  "main_group_ms",
  "scheduler_pre_main_ms",
  "serial_group_ms",
  "lowconc_group_ms",
  "end_phase_ms",
  "tail_execution_ms",
  "tail_cleanup_ms",
  "test_execution_ms",
  "outside_phase_accumulator_ms",
]);

function quantileBlock(derived, key) {
  return quantiles(derived.map((d) => d.readings?.[key]).filter(finite));
}

function sharesOf(derived) {
  const vals = [];
  for (const d of derived) {
    if (d.splitState !== "measured") continue;
    const end = d.readings.end_phase_ms;
    if (!finite(end) || end <= 0) continue;
    vals.push(d.readings.tail_execution_ms / end);
  }
  return quantiles(vals);
}

/** Every number this instrument publishes is computed HERE — from the frozen rounds, nothing else. */
export function summarizeRounds(rounds, window = WINDOW) {
  const list = Array.isArray(rounds) ? rounds : [];
  const derived = list.map((r) => deriveRound(r));
  const included = derived.filter((d) => d.phaseState === "measured");
  const splitMeasured = included.filter((d) => d.splitState === "measured");

  const readings = {};
  for (const key of READING_KEYS) readings[key] = quantileBlock(included, key);

  const endClassCounts = Object.fromEntries(END_CLASSES.map((c) => [c, 0]));
  for (const d of included) endClassCounts[d.endClass.class] = (endClassCounts[d.endClass.class] ?? 0) + 1;

  // Exclusions, each with a NAMED cause. A round that cannot be read is never silently dropped.
  const phaseExclusions = derived
    .filter((d) => d.phaseState !== "measured")
    .map((d) => ({ taskId: d.taskId, runId: d.runId, startedAt: d.startedAt, reasons: d.phaseReasons }));
  const splitExclusions = included
    .filter((d) => d.splitState !== "measured")
    .map((d) => ({ taskId: d.taskId, runId: d.runId, startedAt: d.startedAt, reasons: d.splitReasons }));

  // Per-bucket strata: the runner's OWN `buckets` marker ("full" / "P+M" / "M" / "P"). A round is
  // never merged into a stratum it did not declare; an absent marker is its own stratum.
  const bucketKeys = [...new Set(included.map((d) => d.buckets ?? "(absent)"))].sort();
  const byBucket = {};
  for (const key of bucketKeys) {
    const group = included.filter((d) => (d.buckets ?? "(absent)") === key);
    const groupSplit = group.filter((d) => d.splitState === "measured");
    byBucket[key] = {
      n: group.length,
      nSplit: groupSplit.length,
      total_ms: quantileBlock(group, "total_ms"),
      main_group_ms: quantileBlock(group, "main_group_ms"),
      end_phase_ms: quantileBlock(group, "end_phase_ms"),
      tail_execution_ms: quantileBlock(group, "tail_execution_ms"),
      tail_cleanup_ms: quantileBlock(group, "tail_cleanup_ms"),
    };
  }

  return {
    window: {
      name: window.name,
      start: window.start,
      end: window.end,
      timezone: window.timezone,
      selection: window.selection,
    },
    n: included.length,
    nSplit: splitMeasured.length,
    roundsFrozen: list.length,
    readings,
    endClass: endClassCounts,
    shareOfEnd: {
      tailExecution: sharesOf(included),
      note:
        "tail_execution_ms ÷ end_phase_ms per round (nearest-rank quantiles). 1.0 would mean the whole " +
        "`end` interval is scheduler test execution; 0.0 means none of it is.",
    },
    // The ANSWER, computed from the readings above (never hand-written, so it cannot drift from
    // them). `not-evaluated` when the split has no sample — an absent reading is never stated as 0.
    findings: (() => {
      const end = readings.end_phase_ms.p50;
      const exec = readings.tail_execution_ms.p50;
      const clean = readings.tail_cleanup_ms.p50;
      if (!finite(end) || end <= 0 || !finite(exec) || !finite(clean)) {
        return {
          state: "not-evaluated",
          dominantComponentOfEnd: "not-evaluated",
          statement:
            "the p50 `end` interval cannot be decomposed on the named window — the split has no measured sample",
        };
      }
      const shareExec = exec / end;
      const dominant = shareExec >= 0.5 ? "scheduler-execution" : "post-scheduler-tail";
      const pct = (x) => Math.round(x * 1000) / 10;
      return {
        state: "measured",
        dominantComponentOfEnd: dominant,
        tailExecutionShareOfEndP50: shareExec,
        statement:
          `on ${window.name}, the p50 \`end\` interval (${end} ms) is ${pct(shareExec)}% scheduler test ` +
          `execution (${exec} ms, files still being dispatched/finishing after the main group closed) and ` +
          `${pct(1 - shareExec)}% post-scheduler tail (${clean} ms, namespace sweep + leak scan + slot ` +
          `release + exit). The phase NAME alone would have attributed the whole interval to cleanup`,
      };
    })(),
    byBucket,
    exclusions: { phase: phaseExclusions, split: splitExclusions },
    // Boundaries the CARRIER does not carry. They are reported HERE, as `not-evaluated` with a named
    // cause, instead of being folded into a neighbouring reading (hard rules 3 / 3b): the reader can
    // see exactly which sub-intervals of `end` remain unattributed.
    notEvaluated: [
      {
        reading: "scheduler_close_tick_ms",
        value: null,
        reason:
          "the scheduler's own total-wall marker (`__OVERHEAD__ scheduler_ms=`) is consumed by the runner " +
          "but NOT persisted in the round record, so the tick between the last file finish and the " +
          "scheduler process exit cannot be separated — it lies inside tail_cleanup_ms and is not " +
          "attributed to cleanup",
      },
      {
        reading: "namespace_sweep_ms",
        value: null,
        reason:
          "test.sh's post-scheduler steps (run-namespace-sweep-kill.mjs, tmux-leak-scan.sh --check, " +
          "full_suite_lock_release) emit no per-step timing into the round record; their SUM is bounded " +
          "by tail_cleanup_ms, their split is not-evaluated",
      },
      {
        reading: "leak_scan_ms",
        value: null,
        reason:
          "the tmux leak scan's bounded reap-wait is not instrumented in any carrier the round record " +
          "carries; it is part of tail_cleanup_ms only as a bound",
      },
      {
        reading: "lock_release_ms",
        value: null,
        reason:
          "slot release emits no duration into the round record; it is inside tail_cleanup_ms, not " +
          "separately readable",
      },
    ],
  };
}

/** The report = window coverage (from the frozen provenance) + the pure summary. */
export function buildReport(doc) {
  const src = doc.sources ?? {};
  const window = doc.window ?? WINDOW;
  const first = src.firstRecordAt ?? null;
  const last = src.lastRecordAt ?? null;
  const coversStart = !!first && Date.parse(first) <= Date.parse(window.start);
  const coversEnd = !!last && Date.parse(last) >= Date.parse(window.end);
  const summary = summarizeRounds(doc.rounds, window);
  return {
    coverage: {
      carrier: src.carrier ?? CARRIER_REL,
      carrierFirstRecordAt: first,
      carrierLastRecordAt: last,
      coversStart,
      coversEnd,
      missingHeadMs: first ? Math.max(0, Date.parse(first) - Date.parse(window.start)) : null,
      missingTailMs: last ? Math.max(0, Date.parse(window.end) - Date.parse(last)) : null,
      roundsInWindow: summary.roundsFrozen,
      roundsIncluded: summary.n,
      roundsSplitMeasured: summary.nSplit,
      roundsExcludedPhase: summary.exclusions.phase.length,
      roundsExcludedSplit: summary.exclusions.split.length,
      state:
        summary.n === 0 ? "not-evaluated" : coversStart && coversEnd ? "full" : "measured-partial",
    },
    ...summary,
  };
}

/** Compare the stored report against the re-derivation. Returns the top-level sections that moved. */
export function diffReport(stored, rebuilt) {
  const keys = new Set([...Object.keys(stored ?? {}), ...Object.keys(rebuilt ?? {})]);
  const moved = [];
  for (const k of keys) {
    if (stableStringify(stored?.[k]) !== stableStringify(rebuilt?.[k])) moved.push(k);
  }
  return moved;
}

/**
 * The NOT-EVALUATED invariant for the boundaries the carrier cannot carry: they must be DECLARED
 * (silence would read as "measured"), carry a NULL value (an unread boundary is never 0), and name a
 * cause. Exported so a control arm can prove the detector fires on a mutated entry.
 */
export function notEvaluatedViolations(report) {
  const out = [];
  const list = report?.notEvaluated;
  if (!Array.isArray(list) || list.length === 0) {
    out.push("report.notEvaluated is empty — boundaries the carrier cannot carry must be declared, not omitted");
    return out;
  }
  for (const entry of list) {
    const name = entry && typeof entry.reading === "string" && entry.reading ? entry.reading : "(unnamed)";
    if (name === "(unnamed)") out.push("report.notEvaluated has an entry with no reading name");
    if (!entry || entry.value !== null) {
      out.push(`report.notEvaluated.${name} must be null — an unread boundary is never 0`);
    }
    if (!entry || typeof entry.reason !== "string" || entry.reason.trim().length === 0) {
      out.push(`report.notEvaluated.${name} carries no named cause`);
    }
  }
  return out;
}

// ── source semantics (AC2) ─────────────────────────────────────────────────────────────────────
/**
 * Re-read every declared anchor's source file and require its pattern to still be present.
 * `anchors` is taken from the ARTIFACT (the artifact carries its own semantic claim); the caller
 * additionally requires the REQUIRED_ANCHOR_IDS to be present so an emptied list cannot pass.
 */
export function checkSourceSemantics(root, anchors) {
  const out = { ok: true, missing: [], unreadable: [], checked: 0 };
  const list = Array.isArray(anchors) ? anchors : [];
  for (const a of list) {
    const text = readText(path.join(root, a.file));
    if (text === null) {
      out.unreadable.push(`${a.id}: ${a.file} unreadable`);
      out.ok = false;
      continue;
    }
    if (typeof a.pattern !== "string" || a.pattern.length === 0 || !text.includes(a.pattern)) {
      out.missing.push(`${a.id}: ${a.file} no longer contains ${JSON.stringify(a.pattern)}`);
      out.ok = false;
      continue;
    }
    out.checked += 1;
  }
  return out;
}

// ── negative / positive arms (in memory, on the committed artifact) ───────────────────────────
function clone(x) {
  return JSON.parse(JSON.stringify(x));
}

function firstIncludedIndex(rounds) {
  return (rounds ?? []).findIndex((r) => deriveRound(r).phaseState === "measured");
}

export function negativeArms(doc, root) {
  const arms = [];
  const push = (name, ok, detail) => arms.push({ name, ok, detail });
  const rounds = Array.isArray(doc?.rounds) ? doc.rounds : [];

  // 1. positive control — the frozen real rounds yield a measured split and the exact partition.
  {
    const built = buildReport(doc);
    const sumOk = rounds.every((r) => {
      const d = deriveRound(r);
      if (d.splitState !== "measured") return true;
      return d.readings.tail_execution_ms + d.readings.tail_cleanup_ms === d.readings.end_phase_ms;
    });
    push(
      "positive-control-split-measured",
      built.nSplit >= 1 && sumOk,
      `nSplit=${built.nSplit} exactPartition=${sumOk} (the split is exercised by REAL carrier rows, not fixtures)`,
    );
  }

  // 2. missing phase boundary — deleting `end` must remove the round from the measured set with a cause.
  {
    const i = firstIncludedIndex(rounds);
    if (i < 0) {
      push("missing-end-phase", false, "no included round to mutate");
    } else {
      const mutated = clone(rounds);
      mutated[i].phases = mutated[i].phases.filter((p) => p.phase !== "end");
      const d = deriveRound(mutated[i]);
      const named = d.phaseReasons.some((r) => /\[static,main\]/.test(r) || /sequence/.test(r));
      push(
        "missing-end-phase",
        d.phaseState === "not-evaluated" && d.readings.end_phase_ms === null && named,
        `state=${d.phaseState} end=null:${d.readings.end_phase_ms === null} causeNamed=${named}`,
      );
    }
  }

  // 3. ambiguous boundary — last file before main closed ⇒ not-evaluated, never a negative duration.
  {
    const i = firstIncludedIndex(rounds);
    if (i < 0) {
      push("ambiguous-boundary", false, "no included round to mutate");
    } else {
      const mutated = clone(rounds);
      const mainEnd = mutated[i].phases.find((p) => p.phase === "main").end_ms;
      mutated[i].perFile.lastEndAtMs = mainEnd - 1000;
      const d = deriveRound(mutated[i]);
      push(
        "ambiguous-boundary",
        d.splitState === "not-evaluated" &&
          d.readings.tail_execution_ms === null &&
          d.readings.tail_cleanup_ms === null &&
          d.endClass.class === "not-evaluated",
        `state=${d.splitState} tail=${JSON.stringify(d.readings.tail_execution_ms)} class=${d.endClass.class}`,
      );
    }
  }

  // 4. missing file evidence — phase readings survive, the split does not (and is NOT zero).
  {
    const i = firstIncludedIndex(rounds);
    if (i < 0) {
      push("missing-file-evidence", false, "no included round to mutate");
    } else {
      const mutated = clone(rounds);
      delete mutated[i].perFile;
      const d = deriveRound(mutated[i]);
      push(
        "missing-file-evidence",
        d.phaseState === "measured" &&
          d.splitState === "not-evaluated" &&
          d.readings.tail_execution_ms === null &&
          d.readings.tail_cleanup_ms === null,
        `phase=${d.phaseState} split=${d.splitState} tail=${JSON.stringify(d.readings.tail_execution_ms)} (null ≠ 0)`,
      );
    }
  }

  // 5. name-only — a phase literally named `end`, with no per-file evidence, is NOT classified.
  {
    const synthetic = {
      taskId: "synthetic",
      startedAt: "2026-12-20T00:00:00.000Z",
      durationMs: 500000,
      main_phase_ms: 100000,
      phases: [
        { phase: "static", wall_ms: 20000, start_ms: 1, end_ms: 20001 },
        { phase: "main", wall_ms: 150000, start_ms: 20001, end_ms: 170001 },
        { phase: "end", wall_ms: 330000, start_ms: 170001, end_ms: 500001 },
      ],
    };
    const d = deriveRound(synthetic);
    push(
      "name-only-classification",
      d.phaseState === "measured" && d.endClass.class === "not-evaluated",
      `phase=${d.phaseState} class=${d.endClass.class} (a 330 s phase NAMED end is not evidence)`,
    );
  }

  // 6. config-only — buckets="full" + a duration, no phase/file evidence ⇒ NOT classified.
  {
    const synthetic = { taskId: "synthetic-config", startedAt: "2026-12-20T00:00:00.000Z", durationMs: 900000, buckets: "full" };
    const d = deriveRound(synthetic);
    push(
      "config-only-classification",
      d.phaseState === "not-evaluated" && d.endClass.class === "not-evaluated",
      `phase=${d.phaseState} class=${d.endClass.class} (buckets="full" is configuration, not a boundary)`,
    );
  }

  // 7. measured zero — last file exactly at main close ⇒ tail_execution=0 as a MEASURED zero.
  {
    const i = firstIncludedIndex(rounds);
    if (i < 0) {
      push("measured-zero", false, "no included round to mutate");
    } else {
      const mutated = clone(rounds);
      const mainEnd = mutated[i].phases.find((p) => p.phase === "main").end_ms;
      mutated[i].perFile.lastEndAtMs = mainEnd;
      mutated[i].perFile.startedAfterMainClose = 0;
      mutated[i].perFile.finishedAfterMainClose = 0;
      const d = deriveRound(mutated[i]);
      push(
        "measured-zero",
        d.splitState === "measured" &&
          d.readings.tail_execution_ms === 0 &&
          d.endClass.class === "post-scheduler-tail-only",
        `tail=${JSON.stringify(d.readings.tail_execution_ms)} class=${d.endClass.class} (0 is MEASURED here; an absent boundary is null)`,
      );
    }
  }

  // 8. tampered phase record — a mutated wall_ms must break the integrity check.
  {
    const i = firstIncludedIndex(rounds);
    if (i < 0) {
      push("tampered-phase-record", false, "no included round to mutate");
    } else {
      const mutated = clone(rounds);
      const main = mutated[i].phases.find((p) => p.phase === "main");
      main.wall_ms += 1;
      const d = deriveRound(mutated[i]);
      push(
        "tampered-phase-record",
        d.phaseState === "not-evaluated" && d.integrity.length > 0 && d.phaseReasons.some((r) => /wall_ms/.test(r)),
        `state=${d.phaseState} integrity=${d.integrity.length} cause=${d.phaseReasons[0] ?? "(none)"}`,
      );
    }
  }

  // 9. tampered report — a mutated stored percentile must fail re-derivation.
  {
    const stored = clone(doc?.report ?? {});
    const built = buildReport(doc);
    const before = diffReport(stored, built);
    if (stored.readings && stored.readings.end_phase_ms) stored.readings.end_phase_ms.p50 += 1;
    const after = diffReport(stored, built);
    push(
      "tampered-report",
      before.length === 0 && after.includes("readings"),
      `clean=${before.length === 0} after=${after.join(",") || "(none)"}`,
    );
  }

  // 10. dropped round — removing a frozen round must change n and fail re-derivation.
  {
    const stored = clone(doc?.report ?? {});
    const mutated = clone(doc ?? {});
    if (!Array.isArray(mutated.rounds) || mutated.rounds.length < 2) {
      push("dropped-round", false, "not enough frozen rounds to drop one");
    } else {
      mutated.rounds.pop();
      const after = diffReport(stored, buildReport(mutated));
      push("dropped-round", after.includes("n") || after.includes("readings"), `moved=${after.join(",") || "(none)"}`);
    }
  }

  // 11. tampered main_phase_ms — a mutated group wall must fail re-derivation. WHICH published
  //     section moves depends on the mutated round's rank inside its quantile/bucket samples (a
  //     non-median round may move only `byBucket`), so the arm asserts that SOME section moved —
  //     that is the property the check enforces (`diffReport` runs over every top-level section).
  {
    const stored = clone(doc?.report ?? {});
    const mutated = clone(doc ?? {});
    const i = firstIncludedIndex(mutated.rounds);
    if (i < 0) {
      push("tampered-main-phase-ms", false, "no included round to mutate");
    } else {
      mutated.rounds[i].main_phase_ms += 5000;
      const after = diffReport(stored, buildReport(mutated));
      push(
        "tampered-main-phase-ms",
        after.length > 0,
        `moved=${after.join(",") || "(none)"} (a mutated main_phase_ms must move at least one published section)`,
      );
    }
  }

  // 12. source anchor missing — the semantics detector must fire when a pattern disappears.
  {
    const anchors = Array.isArray(doc?.semantics?.anchors) ? clone(doc.semantics.anchors) : [];
    if (!anchors.length) {
      push("source-anchor-missing", false, "the artifact declares no source anchors");
    } else {
      const real = checkSourceSemantics(root, anchors);
      const sabotaged = clone(anchors);
      sabotaged[0].pattern = `${sabotaged[0].pattern}__circle_marker_that_cannot_exist__`;
      const broken = checkSourceSemantics(root, sabotaged);
      push(
        "source-anchor-missing",
        real.ok && real.checked === anchors.length && !broken.ok && broken.missing.length === 1,
        `realChecked=${real.checked}/${anchors.length} sabotagedMissing=${broken.missing.length}`,
      );
    }
  }

  // 13. every excluded round carries a named cause — proven NON-VACUOUSLY: a round is broken on
  //     purpose so the exclusion set is populated, then its cause is required (hard rule 2: a
  //     zero-count reading is dry-run against a sample known to be true).
  {
    const clean = buildReport(doc);
    const mutated = clone(doc ?? {});
    const i = firstIncludedIndex(mutated.rounds);
    let excludedProbe = null;
    if (i >= 0) {
      mutated.rounds[i].phases = [];
      const probe = buildReport(mutated);
      excludedProbe = probe.exclusions.phase.find((e) => e.startedAt === mutated.rounds[i].startedAt) ?? null;
    }
    const cleanOk = [...clean.exclusions.phase, ...clean.exclusions.split].every(
      (e) => Array.isArray(e.reasons) && e.reasons.length > 0 && e.reasons.every((r) => String(r).trim().length > 0),
    );
    const probeOk =
      !!excludedProbe && excludedProbe.reasons.length > 0 && excludedProbe.reasons.every((r) => String(r).trim().length > 0);
    push(
      "exclusion-has-cause",
      cleanOk && probeOk,
      `realExclusions=${clean.exclusions.phase.length + clean.exclusions.split.length} ` +
        `injectedExclusionCause=${probeOk ? excludedProbe.reasons[0].slice(0, 60) + "…" : "(none)"}`,
    );
  }

  // 14. undeclared boundaries — the un-carried sub-intervals must be declared null+cause, and a
  //     value smuggled into one (0, the classic "absent reads as zero") must be caught.
  {
    const clean = buildReport(doc);
    const cleanViolations = notEvaluatedViolations(clean);
    const sabotaged = clone(clean);
    if (Array.isArray(sabotaged.notEvaluated) && sabotaged.notEvaluated.length) {
      sabotaged.notEvaluated[0].value = 0;
    }
    const sabotagedViolations = notEvaluatedViolations(sabotaged);
    push(
      "not-evaluated-boundaries-declared",
      cleanViolations.length === 0 && sabotagedViolations.length > 0,
      `clean=${cleanViolations.length} declared=${(clean.notEvaluated ?? []).length} afterZeroInjection=${sabotagedViolations.length}`,
    );
  }

  return arms;
}

// ── check (committed artifact → re-derive → invariants) ───────────────────────────────────────
export function check(root) {
  const artifactPath = path.join(root, ARTIFACT_REL);
  const doc = readJson(artifactPath);
  if (!doc) {
    return {
      code: 3,
      evaluated: false,
      reason: `${ARTIFACT_REL} unreadable — an absent artifact is not a pass`,
      violations: [],
      arms: [],
    };
  }

  const violations = [];
  if (doc.schema !== SCHEMA) violations.push(`schema is ${JSON.stringify(doc.schema)}, expected ${SCHEMA}`);
  if (doc.schemaVersion !== SCHEMA_VERSION) {
    violations.push(`schemaVersion is ${JSON.stringify(doc.schemaVersion)}, expected ${SCHEMA_VERSION}`);
  }
  if (doc.window?.start !== WINDOW.start || doc.window?.end !== WINDOW.end) {
    violations.push(
      `window is ${doc.window?.start}..${doc.window?.end}, expected the named natural window ${WINDOW.start}..${WINDOW.end}`,
    );
  }
  if (!Array.isArray(doc.rounds)) violations.push("artifact has no rounds[] to re-derive from");
  if (!doc.sources || typeof doc.sources !== "object") violations.push("artifact has no sources provenance object");
  if (!doc.report || typeof doc.report !== "object") violations.push("artifact has no stored report to re-derive against");

  // Source-derived semantics: every declared anchor must still be emitted by the named source.
  const anchors = Array.isArray(doc.semantics?.anchors) ? doc.semantics.anchors : [];
  const declaredIds = new Set(anchors.map((a) => a.id));
  for (const id of REQUIRED_ANCHOR_IDS) {
    if (!declaredIds.has(id)) violations.push(`semantics.anchors is missing the required anchor ${JSON.stringify(id)}`);
  }
  const semantics = checkSourceSemantics(root, anchors);
  if (semantics.unreadable.length) {
    // Hard rule 3b: "the source could not be read" is NOT "the semantics failed" — it is an
    // independent, honest NOT-EVALUATED (exit 3), distinguishable from a green verdict.
    return {
      code: 3,
      evaluated: false,
      reason: `source file(s) unreadable — the phase semantics cannot be re-derived from source: ${semantics.unreadable.join("; ")}`,
      violations: [],
      arms: [],
    };
  }
  for (const m of semantics.missing) violations.push(`SOURCE-SEMANTICS-DRIFT ${m}`);

  // Re-derive the report from the frozen projections and require exact equality.
  const rebuilt = buildReport(doc);
  const moved = diffReport(doc.report, rebuilt);
  for (const section of moved) {
    violations.push(
      `report.${section} does not re-derive from the frozen rounds (the stored report drifted from its carrier projections)`,
    );
  }

  // Per-round invariants that must hold on EVERY frozen round (not just the summary).
  const rounds = Array.isArray(doc.rounds) ? doc.rounds : [];
  for (const round of rounds) {
    const d = deriveRound(round);
    const id = round.taskId ?? round.runId ?? "(unknown round)";
    // A record that CONTRADICTS ITSELF is a corrupt frozen artifact, not an incomplete carrier: it
    // is a violation even though the round is also dropped from the sample (otherwise a tampered
    // record could silently shrink n by "earning" an exclusion reason).
    for (const x of d.integrity) violations.push(`round ${id}: PHASE-INTEGRITY ${x}`);
    if (d.phaseState !== "measured") {
      if (!d.phaseReasons.length) violations.push(`round ${id}: not-evaluated phase records with no named cause`);
      continue;
    }
    if (d.readings.tail_execution_ms !== null && d.readings.tail_execution_ms < 0) {
      violations.push(`round ${id}: a negative tail_execution_ms (${d.readings.tail_execution_ms}) is not a measurement`);
    }
    if (d.splitState === "measured" && d.readings.tail_execution_ms + d.readings.tail_cleanup_ms !== d.readings.end_phase_ms) {
      violations.push(
        `round ${id}: tail_execution + tail_cleanup ≠ end_phase (${d.readings.tail_execution_ms} + ${d.readings.tail_cleanup_ms} ≠ ${d.readings.end_phase_ms})`,
      );
    }
    if (d.splitState !== "measured" && !d.splitReasons.length) {
      violations.push(`round ${id}: split not-evaluated with no named cause`);
    }
    if (d.readings.outside_phase_accumulator_ms !== null && d.readings.outside_phase_accumulator_ms < 0) {
      violations.push(`round ${id}: Σ phases exceeds durationMs by ${-d.readings.outside_phase_accumulator_ms} ms`);
    }
  }

  // Non-vacuity: the split must be exercised by REAL carrier rows, and the window must have a sample.
  if (rebuilt.n < 1) violations.push("no complete suite round in the named window — nothing is re-derived");
  if (rebuilt.nSplit < 1) {
    violations.push(
      "no round in the named window is split-measured — the `end` decomposition is not exercised by real carrier rows",
    );
  }

  // The boundaries the carrier cannot carry must be DECLARED null+cause, never omitted or zeroed.
  violations.push(...notEvaluatedViolations(rebuilt));

  const arms = negativeArms(doc, root);
  for (const a of arms) if (!a.ok) violations.push(`NEGATIVE-ARM-FAILED ${a.name}: ${a.detail}`);

  return {
    code: violations.length ? 1 : 0,
    evaluated: true,
    window: doc.window,
    coverage: rebuilt.coverage,
    n: rebuilt.n,
    nSplit: rebuilt.nSplit,
    readings: rebuilt.readings,
    endClass: rebuilt.endClass,
    shareOfEnd: rebuilt.shareOfEnd,
    findings: rebuilt.findings,
    byBucket: rebuilt.byBucket,
    notEvaluated: rebuilt.notEvaluated,
    exclusions: rebuilt.exclusions,
    sourceAnchors: { declared: anchors.length, checked: semantics.checked },
    arms,
    violations,
  };
}

// ── measure (live carrier → frozen artifact) ──────────────────────────────────────────────────
function projectRound(r) {
  const phases = Array.isArray(r.phases)
    ? r.phases.map((p) => ({ phase: p?.phase ?? null, wall_ms: p?.wall_ms ?? null, start_ms: p?.start_ms ?? null, end_ms: p?.end_ms ?? null }))
    : null;
  const mainEnd = phases ? phases.find((p) => p.phase === "main")?.end_ms : null;
  const perFileRaw = Array.isArray(r.perFile) ? r.perFile : null;
  const withEnd = perFileRaw ? perFileRaw.filter((f) => finite(f?.endedAtMs)) : [];
  const perFile = perFileRaw
    ? {
        count: perFileRaw.length,
        withEndMs: withEnd.length,
        firstStartAtMs: perFileRaw.map((f) => f?.startedAtMs).filter(finite).reduce((a, b) => (a === null || b < a ? b : a), null),
        lastEndAtMs: withEnd.map((f) => f.endedAtMs).reduce((a, b) => (a === null || b > a ? b : a), null),
        startedAfterMainClose: finite(mainEnd) ? perFileRaw.filter((f) => finite(f?.startedAtMs) && f.startedAtMs >= mainEnd).length : null,
        finishedAfterMainClose: finite(mainEnd) ? withEnd.filter((f) => f.endedAtMs > mainEnd).length : null,
      }
    : null;
  return {
    taskId: r.taskId ?? null,
    runId: r.runId ?? null,
    startedAt: r.startedAt ?? null,
    durationMs: finite(r.durationMs) ? r.durationMs : null,
    state: r.state ?? null,
    reason: r.reason ?? null,
    scope: r.scope ?? null,
    buckets: r.buckets ?? null,
    plannedFiles: finite(r.plannedFiles) ? r.plannedFiles : null,
    main_phase_ms: finite(r.main_phase_ms) ? r.main_phase_ms : null,
    serial_phase_ms: finite(r.serial_phase_ms) ? r.serial_phase_ms : null,
    lowconc_phase_ms: finite(r.lowconc_phase_ms) ? r.lowconc_phase_ms : null,
    static_phase_ms: finite(r.static_phase_ms) ? r.static_phase_ms : null,
    phases,
    perFile,
  };
}

export function measure({ mainRoot, root, outPath }) {
  const carrierPath = path.join(mainRoot, CARRIER_REL);
  const rows = readJsonl(carrierPath);
  if (rows === null) {
    throw Object.assign(new Error(`carrier unreadable: ${carrierPath}`), { code: "NOT_EVALUATED" });
  }

  let firstRecordAt = null;
  let lastRecordAt = null;
  for (const r of rows) {
    const t = r?.startedAt;
    if (typeof t !== "string" || !Number.isFinite(Date.parse(t))) continue;
    if (!firstRecordAt || Date.parse(t) < Date.parse(firstRecordAt)) firstRecordAt = t;
    if (!lastRecordAt || Date.parse(t) > Date.parse(lastRecordAt)) lastRecordAt = t;
  }

  const inWindow = rows.filter((r) => {
    const t = typeof r?.startedAt === "string" ? Date.parse(r.startedAt) : NaN;
    return Number.isFinite(t) && t >= Date.parse(WINDOW.start) && t < Date.parse(WINDOW.end);
  });
  const rounds = inWindow.map(projectRound);

  let carrierBytes = null;
  let carrierSha256 = null;
  try {
    const buf = fs.readFileSync(carrierPath);
    carrierBytes = buf.length;
    carrierSha256 = crypto.createHash("sha256").update(buf).digest("hex");
  } catch {
    /* provenance is best-effort; the required fields are not */
  }

  const doc = {
    schema: SCHEMA,
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    generatedBy: "scripts/analysis/goal925-suite-tail.mjs --measure",
    task: "gap-goal925-suite-main-tail-accounting",
    goalAc: "AC-1031",
    window: {
      name: WINDOW.name,
      start: WINDOW.start,
      end: WINDOW.end,
      localStart: WINDOW.localStart,
      localEnd: WINDOW.localEnd,
      timezone: WINDOW.timezone,
      selection: WINDOW.selection,
      why: WINDOW.why,
    },
    definitions: {
      percentile:
        "nearest-rank, index = ceil(p/100*n)−1 clamped to [0,n−1]; an empty sample answers null, never 0",
      measured:
        "a reading is `measured` only when every carrier field it needs is present and the interval arithmetic " +
        "closes; otherwise it is `not-evaluated` with a NAMED cause and a NULL value",
      endSplit:
        "`end` is partitioned at max(perFile[].endedAtMs) — the last dispatched test-file finish, emitted by the " +
        "scheduler as `__PERFILE__ … end_ms=<epoch>` — which lies inside the interval because " +
        "phases[main].end_ms === phases[end].start_ms",
      neverFromName:
        "the phase name `end` and the round's configuration (`buckets`, knobs) are NOT inputs to the " +
        "classification; only interval arithmetic + the scheduler's per-file evidence are",
      schedulerClose:
        "the scheduler's own total-wall marker (`__OVERHEAD__ scheduler_ms=`) is NOT persisted in the round " +
        "record, so the sub-second close tick cannot be separated from the test.sh tail and rolls into " +
        "tail_cleanup_ms (reported, never attributed to either side)",
    },
    semantics: {
      anchors: REQUIRED_ANCHORS.map((a) => ({ ...a })),
      intervalDefinitions: [
        "main_group_ms = record.main_phase_ms — the scheduler's own main GROUP wall (not the suite wall)",
        "main_phase_wall_ms = phases[main].wall_ms — scheduler start marker → main-group close",
        "scheduler_pre_main_ms = main_phase_wall_ms − main_group_ms — scheduler start-up up to the first main dispatch",
        "end_phase_ms = phases[end].wall_ms — main-group close → suite exit (phaseAccount.finalize())",
        "tail_execution_ms = max(perFile.end_ms) − phases[main].end_ms — test execution INSIDE `end`",
        "tail_cleanup_ms = phases[end].end_ms − max(perFile.end_ms) — everything after the last test file finished",
        "test_execution_ms = max(perFile.end_ms) − min(perFile.start_ms) — the whole scheduler execution span",
      ],
    },
    sources: {
      carrier: CARRIER_REL,
      selection: WINDOW.selection,
      recordCountInCarrier: rows.length,
      selectedCount: rounds.length,
      firstRecordAt,
      lastRecordAt,
      carrierFile: { path: CARRIER_REL, bytes: carrierBytes, sha256AtMeasure: carrierSha256 },
      extractSha256: sha256(stableStringify(rounds)),
      provenanceNote:
        "the frozen `rounds` are REAL carrier rows projected to the fields this instrument reads " +
        "(segments still project perFile to a summary: count / withEndMs / first start / last end / " +
        "files started|finished after main close). That the projection was extracted without tampering " +
        "is a human-audited claim — a check without `.quay/` cannot re-read the live carrier.",
    },
    rounds,
    report: null,
  };
  doc.report = buildReport(doc);

  const dest = outPath ?? path.join(root, ARTIFACT_REL);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, `${JSON.stringify(doc, null, 1)}\n`);
  return { doc, dest };
}

// ── cli ─────────────────────────────────────────────────────────────────────────────────────
function repoRootFromScript() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
}

function usage() {
  return [
    "usage: node scripts/analysis/goal925-suite-tail.mjs --check [--root <repo>] [--json]",
    "       node scripts/analysis/goal925-suite-tail.mjs --selfcheck [--root <repo>] [--json]",
    "       node scripts/analysis/goal925-suite-tail.mjs --measure --main-root <workspace> [--root <repo>] [--out <path>]",
    "",
    "  --check       re-derive the committed artifact from its frozen rounds and run the control arms",
    "  --selfcheck   run only the control arms against the committed artifact",
    "  --measure     read the live .quay carrier under --main-root and write the artifact",
    "  --root        repo root holding docs/analysis, tasks and the named sources (default: this script's two parents)",
    "  --main-root   live checkout whose .quay/ holds the carrier (required by --measure; never hardcoded)",
    "  --out         measure output path (default: <root>/docs/analysis/goal925-suite-tail.json)",
    "  --json        emit a single JSON object on stdout",
  ].join("\n");
}

function flagValue(argv, name) {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  const v = argv[i + 1];
  return v === undefined || v.startsWith("--") ? undefined : v;
}

function main(argv) {
  const mode = argv.includes("--measure")
    ? "measure"
    : argv.includes("--selfcheck")
      ? "selfcheck"
      : argv.includes("--check")
        ? "check"
        : null;
  if (!mode) {
    console.error(usage());
    return 2;
  }
  const root = path.resolve(flagValue(argv, "--root") ?? repoRootFromScript());
  const json = argv.includes("--json");

  if (mode === "measure") {
    const mainRoot = flagValue(argv, "--main-root");
    if (!mainRoot) {
      console.error("goal925-suite-tail: --measure requires --main-root <workspace> (the live checkout holding .quay/)");
      return 2;
    }
    const outPath = flagValue(argv, "--out") ?? undefined;
    try {
      const { doc, dest } = measure({ mainRoot: path.resolve(mainRoot), root, outPath });
      const summary = {
        ok: true,
        artifact: dest,
        window: doc.window.name,
        rounds: doc.report.n,
        splitMeasured: doc.report.nSplit,
        endClass: doc.report.endClass,
      };
      console.log(JSON.stringify(summary));
      return 0;
    } catch (e) {
      if (e?.code === "NOT_EVALUATED") {
        console.error(`goal925-suite-tail: not evaluated — ${e.message}`);
        return 3;
      }
      throw e;
    }
  }

  const result = check(root);
  if (mode === "selfcheck") {
    if (!result.evaluated) {
      // An absent/unreadable artifact yields no arms at all — say so instead of reporting "no arms".
      console.error(`NOT-EVALUATED: ${result.reason}`);
      return 3;
    }
    const armsOk = result.arms.length > 0 && result.arms.every((a) => a.ok);
    if (json) {
      console.log(JSON.stringify({ ok: armsOk, arms: result.arms }, null, 1));
    } else if (!armsOk) {
      for (const a of result.arms) if (!a.ok) console.error(`NEGATIVE-ARM-FAILED ${a.name}: ${a.detail}`);
    } else {
      console.log(JSON.stringify({ negativeArms: result.arms.length, ok: true }));
    }
    return armsOk ? 0 : 1;
  }

  if (result.code === 3) {
    if (json) console.log(JSON.stringify({ ok: false, evaluated: false, ...result }, null, 1));
    else console.error(`NOT-EVALUATED: ${result.reason}`);
    return 3;
  }
  if (json) {
    console.log(JSON.stringify({ ok: result.code === 0, ...result }, null, 1));
  } else if (result.code === 0) {
    console.log(
      JSON.stringify({
        ok: true,
        window: result.window?.name,
        coverage: result.coverage,
        n: result.n,
        nSplit: result.nSplit,
        readings: {
          total_ms: result.readings.total_ms,
          main_group_ms: result.readings.main_group_ms,
          main_phase_wall_ms: result.readings.main_phase_wall_ms,
          end_phase_ms: result.readings.end_phase_ms,
          tail_execution_ms: result.readings.tail_execution_ms,
          tail_cleanup_ms: result.readings.tail_cleanup_ms,
        },
        endClass: result.endClass,
        shareOfEnd: result.shareOfEnd,
        findings: result.findings,
        notEvaluated: (result.notEvaluated ?? []).map((x) => x.reading),
        negativeArms: result.arms.length,
      }),
    );
  } else {
    for (const v of result.violations) console.error(`VIOLATION: ${v}`);
  }
  return result.code;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  // ⛔ Never `process.exit()` right after a large console.log: exit() truncates a piped stdout at
  // the pipe buffer. Set exitCode and let the event loop drain the write.
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error(`NOT-EVALUATED: ${e && e.stack ? e.stack : e}`);
    process.exitCode = 3;
  }
}
