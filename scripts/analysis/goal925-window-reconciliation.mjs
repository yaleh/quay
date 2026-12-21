#!/usr/bin/env node
// GOAL-925 / AC-1032 — SAME-WINDOW DELIVERY + STAGE RECONCILIATION (read-only instrument).
//
// ── WHAT IT ANSWERS ─────────────────────────────────────────────────────────────────────────────
// The GOAL-925 audits published their readings on DIFFERENT windows and DIFFERENT populations:
// the delivery contract (AC-1028) on the whole event-carrier span, the stage-coverage audit
// (AC-1029) on a 23.8 h carrier-intersection span, the attempt-join audit (AC-1030) on the
// `worker-exit-day:2026-12-20` UTC day, and the suite-tail audit (AC-1031) on the 2026-12-20
// UTC+8 day. This instrument re-derives BOTH kinds of reading on ONE continuous natural window
// and reports their intersection, every exclusion, and every unjoinable reading:
//
//   delivery    accepted ready→done (fan-in landed, commit-bearing): n, coverage, P50/P90/P95,
//               right-censoring, and the full exclusion partition
//   stages      per-stage duration marginals, each from its OWN carrier and its OWN population
//   joined      the SAME-TASK path: the composing stages of exactly those deliveries whose
//               attempt identity is valid, so a stage value is attributable to one delivery
//
// ── THE INVARIANT THIS TASK EXISTS FOR (hard rules 3 / 3b / 4 / 4c) ──────────────────────────────
// ⛔ MARGINAL PERCENTILES ARE NEVER ADDED TO RECONSTRUCT THE DELIVERY P50.
// Percentiles are not additive, and the marginal populations differ from the joined population
// (a stage can be measurable on attempts that never produced an accepted delivery, and a delivery
// can lack the attempt identity that its stage marginals do not need). The report therefore keeps
// three strictly separate blocks:
//
//   delivery                 ready→accepted-done over the accepted cohort (task-level)
//   marginals[stage]         a stage over the maximal population that carries its own boundaries
//   joinedPath               all COMPOSING stages on the SAME task, valid identity only
//
// The forbidden reconstruction is nevertheless COMPUTED and printed — as a labelled diagnostic
// (`forbiddenReconstruction`, `usedForDelivery:false`) — together with the gap between it and the
// real delivery P50. A control arm fails the check if the delivery reading ever equals it.
//
// ── THE STAGE MODEL (which stages compose the delivery, and which do not) ───────────────────────
// COMPOSING (their per-task values partition ready→accepted-done exactly):
//   queue-wait        ready entry          → first worker dispatch        (events + worker)
//   worker-session    first dispatch       → worker_exited_at             (worker)
//   fan-in            worker_exited_at     → accepted done flip           (worker + events)
// NON-COMPOSING (they overlap a composing stage or lie after the delivery; never added):
//   suite-admission-wait  `waited_ms` on the fan-in trace's `suite-admission` row  (inside fan-in)
//   suite                 `durationMs` of a verification round                     (inside fan-in)
//   post-acceptance-fan-in-tail  accepted done flip → `fanin_ended_at`             (AFTER delivery)
//   landing               push-lag carrier: branch-level lag, NO task identity      (not joinable)
//
// `fanin_ended_at` is written by the fan-in tail (ff merge + doc sync), i.e. AFTER the accepted
// done flip — so it is a post-delivery reading, not the end of the delivery. The independent
// fan-in trace corroborates the composing fan-in stage: a task whose trace rows fall OUTSIDE
// `[worker_exited_at, done]`, or whose trace holds more than one `merge-develop` begin, is
// `NOT-EVALUATED` (an inconsistent or repeated identity is never presented as a joined reading).
//
// ── THE WINDOW ─────────────────────────────────────────────────────────────────────────────────
// One continuous natural UTC calendar day, selected BEFORE any reading by a declared rule: the
// latest COMPLETE day whose half-open interval is fully covered (first record ≤ start, last
// record ≥ end) by every COMPOSING carrier (events, worker, fan-in trace). The rule is re-derived
// at `--measure` and re-CHECKED at `--check` from the frozen carrier spans, so the window cannot
// be picked after seeing the numbers. Non-composing carriers report their own head/tail coverage;
// a missing tail is declared (`missingTailMs`) and never counted as complete coverage.
//
// ── IDENTITY RULES ────────────────────────────────────────────────────────────────────────────
// A delivery joins a stage only through a VALID identity:
//   task identity        a non-empty `taskId` / `task` on the carrier row
//   attempt identity     exactly ONE attempt whose dispatch instant lies in `[ready, done]`
//                        (two attempts ⇒ `ambiguous-attempt-identity`; an identical duplicate ⇒
//                        `duplicate-attempt-identity`; both are NOT-EVALUATED)
//   boundary identity    `worker_exited_at` present and ready ≤ dispatch ≤ exit ≤ done
//                        (a missing/inverted boundary ⇒ NOT-EVALUATED, never a nearest-neighbour
//                        substitution, never a zero)
// `run_id` / `runId` are driver GENERATIONS (AC-1030 measured 68 worker / 84 fan-in values across
// thousands of rows). They are reported as labels and NEVER used as a join key; a control arm
// fails the check if making two ambiguous attempts share a `run_id` makes them joinable.
//
// ── RIGHT-CENSORING ───────────────────────────────────────────────────────────────────────────
// A ready episode that started inside the window and holds no accepted done by the window end is
// RIGHT-CENSORED: it is counted with its age at the window end and a NULL duration. It never
// enters the P50 as a fast delivery. Episodes that started BEFORE the window and are still open at
// its end are reported apart (`predating-window`) — they belong to an earlier cohort, and folding
// them in would silently mix cohorts.
//
// ── PROVENANCE AND REPRODUCIBILITY ────────────────────────────────────────────────────────────
// The live carriers live under `.quay/` (gitignored, rotated). `--measure` freezes the real rows
// the readings are computed from INTO the committed artifact: the full projected status-event
// stream of every task with an event in the window, every worker attempt of those tasks (plus
// every attempt dispatched in the window), the fan-in boundary-step rows of those tasks, the
// verification rounds and the push-lag rows of the window, together with each carrier's observed
// first/last instant, row counts, malformed-line count and sha256 at measure time.
// `--check` RE-DERIVES the entire report from the frozen rows and compares it field-by-field with
// the committed report, so the artifact cannot drift from its own records; it reads no `.quay/`
// and runs in a fresh worktree. What it cannot prove is that the frozen rows were extracted
// without tampering — that is a human-audited provenance claim recorded in `carriers` and
// `semantics` (the same limit the sibling analyses state).
//
// ── SOURCE-DERIVED SEMANTICS (AC2) ───────────────────────────────────────────────────────────
// `semantics.anchors` names every source construct the field semantics depend on. `--check`
// re-reads those files and requires each pattern to still be present, so a renamed/re-removed
// writer REDS the check instead of leaving a stale semantic claim in the artifact (hard rule 4b).
//
// ── CONTROLS (run in memory on every `--check`) ───────────────────────────────────────────────
//   positive-control        the committed rows yield a non-empty delivery cohort AND a non-empty
//                           joined path with non-null quantiles
//   missing-identity        erase an attempt's task ⇒ that delivery's join is NOT-EVALUATED
//                           (cause `no-attempt-record-for-task`), never silently joined
//   repeated-identity       clone a joined attempt ⇒ `ambiguous-attempt-identity`, joined n drops
//   duplicate-identity      clone an attempt byte-identically ⇒ `duplicate-attempt-identity`
//   missing-boundary        null `worker_exited_at` ⇒ `missing-worker-exit`, joined n drops and
//                           the worker-session marginal n drops by one
//   non-monotone-boundary   move `worker_exited_at` after done ⇒ `non-monotone-boundary`
//   generation-is-not-key   equalise `run_id` on two ambiguous attempts ⇒ still NOT-EVALUATED
//   outside-window          move an accepted done before the window ⇒ it leaves the cohort
//   censoring-not-zero      inject an open ready episode ⇒ right-censored with NULL duration
//   report-tamper           perturb a committed delivery quantile ⇒ the re-derivation diff is red
//   marginal-sum-as-delivery set the delivery P50 to the marginal P50 sum ⇒ diff is red AND the
//                           forbidden-reconstruction flag is false
//   threshold-injected      add a numeric target/threshold ⇒ red (no invented target)
//   forbidden-evidence      declare frozen tasks / injected tasks / same-task A/B / production
//                           change / a causal claim ⇒ red
//   anchor-drift            point an anchor at an absent pattern ⇒ red
//   read-only-mutation      a write call outside the single `writeArtifact` site ⇒ red
//
// ── EXIT CODES (four-valued, hard rule 3) ────────────────────────────────────────────────────
//   0  report re-derives exactly, every invariant holds, the window rule holds, every control
//      fires, and the artifact carries a POSITIVE real-carrier reading
//   1  violation (named, one line each; includes a control that did NOT fire)
//   3  not evaluated — the artifact or this script is absent/unreadable (NOT a pass)
//
// ── WHAT THIS CHECK CANNOT CATCH ─────────────────────────────────────────────────────────────
// It cannot prove the frozen rows were extracted from the live carriers without tampering, and it
// makes no causal claim: the output is association (counts, coverage, durations, joins), never
// "X made delivery faster". It freezes nothing, injects no task, runs no A/B, and writes only the
// artifact path — there is no production configuration, task supply, driver or carrier writer in
// its write surface.
//
// ── USAGE ─────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal925-window-reconciliation.mjs --check [--root <repo>] [--json]
//   node scripts/analysis/goal925-window-reconciliation.mjs --measure --live-root <workspace> \
//        [--root <repo>] [--out <path>]
//   node scripts/analysis/goal925-window-reconciliation.mjs --selfcheck [--root <repo>]
//       `--measure` reads the carriers under <workspace>/.quay and writes the artifact.
//       `--check` reads only committed files and writes nothing. `--selfcheck` runs the controls.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import { quantiles, round } from "./goal925-stage-coverage.mjs";

export const SCHEMA = "quay.goal925-window-reconciliation";
export const SCHEMA_VERSION = 1;
export const ARTIFACT_REL = "docs/analysis/goal925-window-reconciliation.json";
export const SCRIPT_REL = "scripts/analysis/goal925-window-reconciliation.mjs";

/** The five carriers this reconciliation reads. `landing` is branch-level (no task identity). */
export const CARRIERS = Object.freeze({
  events: ".quay/task-status-events.jsonl",
  worker: ".quay/worker-outcome.jsonl",
  fanIn: ".quay/fan-in-step-trace.jsonl",
  suite: ".quay/verification-round.jsonl",
  landing: ".quay/fan-in-push-lag.jsonl",
});

/** Carriers that must cover both edges of the window for the window rule to hold. */
export const COMPOSING_CARRIERS = Object.freeze(["events", "worker", "fanIn"]);

/** The stages whose per-task values partition ready→accepted-done. Order is part of the contract. */
export const COMPOSING_STAGES = Object.freeze(["queue-wait", "worker-session", "fan-in"]);

/** Stages that overlap a composing stage or lie after the delivery. Never added to anything. */
export const NON_COMPOSING_STAGES = Object.freeze([
  "suite-admission-wait",
  "suite",
  "post-acceptance-fan-in-tail",
]);

/** The accepted landing marker on the status-event carrier (AC-1028's acceptance rule). */
export const ACCEPTED_ACTOR = "fan-in";

/** The fan-in trace steps that carry boundary evidence for the composing fan-in stage. */
export const FANIN_BOUNDARY_STEPS = Object.freeze([
  "merge-develop",
  "suite-admission",
  "suite-start",
  "suite-end",
  "ac-gate",
  "anti-drift-land",
  "dark-axis",
  "ff",
]);

/** Per-carrier instant field. The status-event carrier moved `ts` → `at` in schema v1. */
const INSTANT_FIELD = Object.freeze({
  events: ["at", "ts"],
  worker: ["ts"],
  fanIn: ["ts"],
  suite: ["startedAt"],
  landing: ["ts"],
});

const DAY_MS = 24 * 3600 * 1000;

// ── small helpers ─────────────────────────────────────────────────────────────────────────────
function parseTs(v) {
  if (typeof v !== "string") return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

function iso(ms) {
  return typeof ms === "number" && Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function numOrNull(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function strOrNull(v) {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function quantileBlock(values) {
  const q = quantiles(values);
  const finite = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  return {
    n: q.n,
    p50: q.p50,
    p90: q.p90,
    p95: q.p95,
    min: finite.length ? Math.min(...finite) : null,
    max: finite.length ? Math.max(...finite) : null,
  };
}

function coverageOf(n, denominator) {
  if (!Number.isFinite(denominator) || denominator <= 0) return null;
  return round(n / denominator, 6);
}

function countBy(list, keyOf) {
  const out = {};
  for (const item of list) {
    const k = keyOf(item);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

export function carrierInstant(key, row) {
  for (const field of INSTANT_FIELD[key] ?? ["ts"]) {
    const t = parseTs(row?.[field]);
    if (t !== null) return t;
  }
  return null;
}

// ── JSONL reading (a malformed line is counted, never treated as a record) ────────────────────
export function readJsonlWithMeta(absPath) {
  let text;
  try {
    text = fs.readFileSync(absPath, "utf8");
  } catch {
    return { rows: null, malformed: 0, bytes: 0, sha256: null };
  }
  const rows = [];
  let malformed = 0;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      malformed += 1;
    }
  }
  return {
    rows,
    malformed,
    bytes: Buffer.byteLength(text, "utf8"),
    sha256: crypto.createHash("sha256").update(text).digest("hex"),
  };
}

function readJson(absPath) {
  try {
    return JSON.parse(fs.readFileSync(absPath, "utf8"));
  } catch {
    return null;
  }
}

// ── the window rule ──────────────────────────────────────────────────────────────────────────
/**
 * The latest COMPLETE UTC calendar day whose half-open interval every composing carrier covers
 * (first record ≤ start AND last record ≥ end). Pure: takes carrier spans + a measure instant.
 * Returns `{ start, end }` in epoch ms, or null when no day in the 60-day look-back qualifies.
 */
export function selectWindow(spans, nowMs) {
  let end = Math.floor(nowMs / DAY_MS) * DAY_MS; // the last complete day ends at the last 00:00Z
  for (let i = 0; i < 60; i++) {
    const start = end - DAY_MS;
    const covered = COMPOSING_CARRIERS.every((key) => {
      const s = spans?.[key];
      return s && s.firstMs !== null && s.lastMs !== null && s.firstMs <= start && s.lastMs >= end;
    });
    if (covered) return { start, end };
    end = start;
  }
  return null;
}

function windowObject(startMs, endMs, spans) {
  const derivation = {
    rule:
      "the latest COMPLETE UTC calendar day (half-open [00:00Z, 24:00Z)) whose interval is fully covered " +
      "by every COMPOSING carrier — first record ≤ start AND last record ≥ end — evaluated at measure " +
      "time before any reading is taken",
    composingCarriers: [...COMPOSING_CARRIERS],
    spans: Object.fromEntries(
      COMPOSING_CARRIERS.map((key) => [
        key,
        {
          path: CARRIERS[key],
          firstRecordAt: iso(spans?.[key]?.firstMs ?? null),
          lastRecordAt: iso(spans?.[key]?.lastMs ?? null),
        },
      ]),
    ),
  };
  return {
    state: "selected",
    kind: "utc-calendar-day",
    name: `utc-day:${new Date(startMs).toISOString().slice(0, 10)}`,
    start: iso(startMs),
    end: iso(endMs),
    hours: round((endMs - startMs) / 3600000, 6),
    timezone: "UTC",
    utc8: {
      start: iso(startMs + 8 * 3600000).replace(".000Z", "+08:00"),
      end: iso(endMs + 8 * 3600000).replace(".000Z", "+08:00"),
    },
    derivation,
    why:
      "a calendar day is a boundary fixed before the data is read, and full coverage by every composing " +
      "carrier is what lets one window carry the delivery cohort and the stage readings at once; the " +
      "non-composing carriers declare their own head/tail coverage instead of borrowing this one's",
  };
}

// ── frozen-record extraction ────────────────────────────────────────────────────────────────
function projectEventRow(row) {
  const to = strOrNull(row?.to);
  if (!to) return null;
  const instant = carrierInstant("events", row);
  if (instant === null) return null;
  if ((row.from ?? null) === null && to === "todo") return null; // creation row: no delivery info
  const task = strOrNull(row.taskId);
  if (!task) return null;
  if (to === "done") {
    const actor = row.actor && typeof row.actor === "object" ? strOrNull(row.actor.kind) : strOrNull(row.actor);
    const commit = row.evidence && typeof row.evidence === "object" ? strOrNull(row.evidence.commit) : null;
    return { task, instant, tuple: [row.at ?? row.ts, to, actor, commit] };
  }
  return { task, instant, tuple: [row.at ?? row.ts, to, null, null] };
}

/**
 * Build the frozen records + carrier metadata from already-read carrier rows.
 * Deterministic: the same rows and window always produce the same frozen object.
 */
export function buildRecords(raw, window) {
  const W0 = Date.parse(window.start);
  const W1 = Date.parse(window.end);

  // status events: full history of every task with an event instant in the window
  const projected = [];
  let unprojectable = 0;
  let noTaskId = 0;
  for (const row of raw.events ?? []) {
    const p = projectEventRow(row);
    if (!p) {
      if (strOrNull(row?.to) && carrierInstant("events", row) !== null) noTaskId += 1;
      else unprojectable += 1;
      continue;
    }
    projected.push(p);
  }
  const selectedTasks = new Set();
  for (const p of projected) if (p.instant >= W0 && p.instant <= W1) selectedTasks.add(p.task);

  const byTask = new Map();
  for (const p of projected) {
    if (!selectedTasks.has(p.task)) continue;
    if (!byTask.has(p.task)) byTask.set(p.task, []);
    byTask.get(p.task).push(p);
  }
  const events = [];
  for (const task of [...byTask.keys()].sort()) {
    const rows = byTask.get(task).map((p, i) => ({ p, i, t: p.instant }));
    rows.sort((a, b) => a.t - b.t || a.i - b.i);
    events.push({ task, tuples: rows.map((r) => r.p.tuple) });
  }

  // worker attempts: every attempt of a selected task up to the window end, plus every attempt
  // dispatched inside the window (its task may have no status event in the window)
  const attempts = [];
  let attemptsSkippedNoTask = 0;
  for (const row of raw.worker ?? []) {
    const task = strOrNull(row?.task);
    const dispatchAt = parseTs(row?.dispatched_at);
    const dispatchFallback = parseTs(row?.started_at);
    const dispatchMs = dispatchAt ?? dispatchFallback;
    const tsMs = parseTs(row?.ts);
    if (!task) {
      attemptsSkippedNoTask += 1;
      continue;
    }
    const inScope =
      selectedTasks.has(task) ||
      (dispatchMs !== null && dispatchMs >= W0 && dispatchMs <= W1) ||
      (tsMs !== null && tsMs >= W0 && tsMs <= W1);
    if (!inScope) continue;
    if (dispatchMs !== null && dispatchMs > W1) continue;
    attempts.push({
      task,
      runId: strOrNull(row.run_id),
      ts: strOrNull(row.ts),
      dispatchAt: dispatchMs === null ? null : iso(dispatchMs),
      dispatchSource: dispatchAt !== null ? "dispatched_at" : dispatchFallback !== null ? "started_at" : null,
      workerExitedAt: iso(parseTs(row.worker_exited_at)),
      faninEndedAt: iso(parseTs(row.fanin_ended_at)),
      lockAcquiredAt: iso(parseTs(row.lock_acquired_at)),
      suiteStartedAt: iso(parseTs(row.suite_started_at)),
      suiteEndedAt: iso(parseTs(row.suite_ended_at)),
      wallClockMs: numOrNull(row.wall_clock_ms),
      finalState: strOrNull(row.final_state),
      adoptedAfterExit: row.adopted_after_exit === true,
      reconstructed: row.reconstructed === true,
    });
  }
  attempts.sort(
    (a, b) =>
      (parseTs(a.dispatchAt) ?? Number.MAX_SAFE_INTEGER) - (parseTs(b.dispatchAt) ?? Number.MAX_SAFE_INTEGER) ||
      a.task.localeCompare(b.task) ||
      String(a.ts ?? "").localeCompare(String(b.ts ?? "")),
  );

  // fan-in boundary steps of the selected tasks, interned ([taskIdx, eventIdx, stepIdx, ts, dur, waited])
  const stepNames = [...FANIN_BOUNDARY_STEPS];
  const fanInTasks = [...selectedTasks].sort();
  const taskIndex = new Map(fanInTasks.map((t, i) => [t, i]));
  const fanInRows = [];
  for (const row of raw.fanIn ?? []) {
    const task = strOrNull(row?.task);
    if (!task || !taskIndex.has(task)) continue;
    const step = strOrNull(row?.step);
    const stepIdx = stepNames.indexOf(step);
    if (stepIdx < 0) continue;
    const t = parseTs(row.ts);
    if (t === null || t < W0 || t >= W1) continue;
    const event = row.event === "step-begin" ? "begin" : row.event === "step-end" ? "end" : null;
    if (!event) continue;
    fanInRows.push([taskIndex.get(task), event, stepIdx, t, numOrNull(row.durationMs), numOrNull(row.waited_ms)]);
  }
  fanInRows.sort((a, b) => a[0] - b[0] || a[3] - b[3] || a[2] - b[2]);

  // verification rounds in the window (non-composing `suite` marginal)
  const suites = [];
  for (const row of raw.suite ?? []) {
    const startedMs = parseTs(row?.startedAt);
    if (startedMs === null || startedMs < W0 || startedMs >= W1) continue;
    const task = strOrNull(row.taskId);
    suites.push({
      task,
      startedAt: row.startedAt,
      durationMs: numOrNull(row.durationMs),
      mainPhaseMs: numOrNull(row.main_phase_ms),
      round: numOrNull(row.round),
      pass: numOrNull(row.pass),
      fail: numOrNull(row.fail),
      tests: numOrNull(row.tests),
    });
  }
  suites.sort((a, b) => (parseTs(a.startedAt) ?? 0) - (parseTs(b.startedAt) ?? 0));

  // push-lag rows in the window: branch-level, NO task identity (reported, never joined)
  const landings = [];
  for (const row of raw.landing ?? []) {
    const t = parseTs(row?.ts);
    if (t === null || t < W0 || t >= W1) continue;
    landings.push({
      ts: row.ts,
      verdict: strOrNull(row.verdict),
      branch: strOrNull(row.branch),
      lagMs: numOrNull(row.lagMs),
      ahead: numOrNull(row.ahead),
      behind: numOrNull(row.behind),
    });
  }

  return {
    records: {
      events,
      attempts,
      fanIn: { tasks: fanInTasks, steps: stepNames, rows: fanInRows },
      suites,
      landings,
    },
    stats: { projectedEvents: projected.length, unprojectable, noTaskId, attemptsSkippedNoTask },
    inWindowRows: {
      events: projected.filter((p) => p.instant >= W0 && p.instant <= W1).length,
      worker: attempts.filter((a) => {
        const d = parseTs(a.dispatchAt);
        return d !== null && d >= W0 && d < W1;
      }).length,
      fanIn: fanInRows.length,
      suite: suites.length,
      landing: landings.length,
    },
  };
}

export function buildCarrierMeta(raw, meta, window, inWindowRows) {
  const W0 = Date.parse(window.start);
  const W1 = Date.parse(window.end);
  const out = {};
  for (const key of Object.keys(CARRIERS)) {
    const rows = raw[key] ?? [];
    let firstMs = null;
    let lastMs = null;
    for (const row of rows) {
      const t = carrierInstant(key, row);
      if (t === null) continue;
      if (firstMs === null || t < firstMs) firstMs = t;
      if (lastMs === null || t > lastMs) lastMs = t;
    }
    const coveredStart = firstMs !== null && firstMs <= W0;
    const coveredEnd = lastMs !== null && lastMs >= W1;
    const missingHeadMs = coveredStart ? 0 : firstMs === null ? null : Math.max(0, firstMs - W0);
    const missingTailMs = coveredEnd ? 0 : lastMs === null ? null : Math.max(0, W1 - lastMs);
    out[key] = {
      path: CARRIERS[key],
      rowsRead: rows.length,
      malformedRows: meta[key]?.malformed ?? 0,
      rowsInWindow: inWindowRows[key] ?? 0,
      firstRecordAt: iso(firstMs),
      lastRecordAt: iso(lastMs),
      coveredStart,
      coveredEnd,
      missingHeadMs,
      missingTailMs,
      state:
        rows.length === 0
          ? "empty"
          : coveredStart && coveredEnd
            ? "full"
            : !coveredStart && !coveredEnd
              ? "uncovered"
              : coveredStart
                ? "tail-truncated"
                : "head-truncated",
      rawBytes: meta[key]?.bytes ?? 0,
      rawSha256: meta[key]?.sha256 ?? null,
      instantFields: [...(INSTANT_FIELD[key] ?? ["ts"])],
    };
  }
  return out;
}

export function readCarrierSpans(liveRoot) {
  const spans = {};
  for (const [key, rel] of Object.entries(CARRIERS)) {
    const { rows } = readJsonlWithMeta(path.join(liveRoot, rel));
    let firstMs = null;
    let lastMs = null;
    for (const row of rows ?? []) {
      const t = carrierInstant(key, row);
      if (t === null) continue;
      if (firstMs === null || t < firstMs) firstMs = t;
      if (lastMs === null || t > lastMs) lastMs = t;
    }
    spans[key] = { firstMs, lastMs };
  }
  return spans;
}

// ── derivation: frozen records → the whole report (used by `--measure` AND `--check`) ────────
function measureStage({ stage, klass, source, values, denominator, notEvaluated, note, extra = {} }) {
  const block = quantileBlock(values);
  const evaluated = block.n > 0;
  return {
    stage,
    class: klass,
    source,
    unit: "ms",
    state: evaluated ? "measured" : "not-evaluated",
    n: block.n,
    denominator,
    coverage: coverageOf(block.n, denominator),
    p50: block.p50,
    p90: block.p90,
    p95: block.p95,
    min: block.min,
    max: block.max,
    notEvaluated: Object.entries(countBy(notEvaluated, (x) => x.cause)).map(([cause, n]) => ({ cause, n })),
    ...(note ? { note } : {}),
    ...extra,
  };
}

function attemptExitCause(attempt) {
  if (attempt.workerExitedAt !== null) return null;
  if (attempt.adoptedAfterExit) return "adopted_after_exit — adopted after the worker had gone, no exit instant captured";
  if (attempt.reconstructed) return "reconstructed — the record was rebuilt without a worker exit instant";
  return "no-worker-exit-field — the record predates the phase-field writer or the worker never exited through the recorded path";
}

/**
 * Pure derivation. Every number in the committed report comes from here, from the frozen records.
 */
export function deriveReport(records, window, carriers) {
  const W0 = Date.parse(window.start);
  const W1 = Date.parse(window.end);

  // ── 1. episodes and accepted deliveries ────────────────────────────────────────────────────
  const taskStreams = [];
  for (const e of records.events ?? []) {
    const tuples = (e.tuples ?? [])
      .map((t, i) => ({ ts: t[0], t: parseTs(t[0]), to: t[1], actor: t[2] ?? null, commit: t[3] ?? null, i }))
      .filter((x) => x.t !== null);
    tuples.sort((a, b) => a.t - b.t || a.i - b.i);
    taskStreams.push({ task: e.task, tuples });
  }
  taskStreams.sort((a, b) => a.task.localeCompare(b.task));

  const allDeliveries = [];
  const unjoinable = [];
  const exclusions = {
    "done-not-accepted": { n: 0, rows: [] },
    "accepted-without-commit": { n: 0, rows: [] },
    "unjoinable-start": { n: 0, rows: [] },
    "non-positive-duration": { n: 0, rows: [] },
  };
  const tails = [];

  for (const { task, tuples } of taskStreams) {
    let cursor = 0;
    for (let i = 0; i < tuples.length; i++) {
      const row = tuples[i];
      if (row.to !== "done") continue;
      const inWindow = row.t > W0 && row.t <= W1;
      if (row.actor !== ACCEPTED_ACTOR) {
        if (inWindow) {
          exclusions["done-not-accepted"].n += 1;
          if (exclusions["done-not-accepted"].rows.length < 50)
            exclusions["done-not-accepted"].rows.push({ task, at: row.ts, actor: row.actor });
        }
        continue; // a non-fan-in done neither closes an episode nor starts one
      }
      if (!(typeof row.commit === "string" && row.commit.length > 0)) {
        if (inWindow) {
          exclusions["accepted-without-commit"].n += 1;
          if (exclusions["accepted-without-commit"].rows.length < 50)
            exclusions["accepted-without-commit"].rows.push({ task, at: row.ts });
        }
        continue;
      }
      let startIdx = -1;
      for (let j = cursor; j < i; j++) {
        if (tuples[j].to === "ready") {
          startIdx = j;
          break;
        }
      }
      if (startIdx < 0) {
        if (inWindow) {
          exclusions["unjoinable-start"].n += 1;
          if (exclusions["unjoinable-start"].rows.length < 50)
            exclusions["unjoinable-start"].rows.push({
              task,
              endAt: row.ts,
              cause: "no-ready-event-in-episode",
              lastStateBeforeEnd: i > 0 ? tuples[i - 1].to : null,
            });
          unjoinable.push({ task, endAt: row.ts, cause: "no-ready-event-in-episode" });
        }
        cursor = i + 1;
        continue;
      }
      const startMs = tuples[startIdx].t;
      const endMs = row.t;
      if (endMs <= startMs) {
        if (inWindow) {
          exclusions["non-positive-duration"].n += 1;
          if (exclusions["non-positive-duration"].rows.length < 50)
            exclusions["non-positive-duration"].rows.push({ task, startAt: tuples[startIdx].ts, endAt: row.ts });
        }
        cursor = i + 1;
        continue;
      }
      allDeliveries.push({
        task,
        startAt: tuples[startIdx].ts,
        startMs,
        endAt: row.ts,
        endMs,
        durationMs: endMs - startMs,
        commit: row.commit,
        startBeforeWindow: startMs < W0,
        inWindow,
      });
      cursor = i + 1;
    }

    // The tail after the last accepted done is the only place an OPEN episode can live.
    const tail = tuples.slice(cursor);
    if (tail.some((t) => t.to === "ready")) tails.push({ task, tail });
  }

  const cohort = allDeliveries.filter((d) => d.inWindow);
  const acceptedBeforeWindow = allDeliveries.filter((d) => d.endMs <= W0).length;
  const acceptedAfterWindow = allDeliveries.filter((d) => d.endMs > W1).length;

  // ── 2. right-censoring and withdrawals (episodes that START inside the window) ─────────────
  const rightCensored = [];
  const preWindowOpen = [];
  const withdrawn = {
    "withdrawn-todo": { n: 0, rows: [] },
    "withdrawn-needs-human": { n: 0, rows: [] },
    "withdrawn-superseded": { n: 0, rows: [] },
    "done-not-accepted": { n: 0, rows: [] },
  };
  for (const { task, tail } of tails) {
    const atWindow = tail.filter((t) => t.t <= W1);
    const ready = atWindow.find((t) => t.to === "ready");
    if (!ready) continue;
    const last = atWindow[atWindow.length - 1];
    const row = { task, readyAt: ready.ts, state: last.to, at: last.ts };
    if (ready.t < W0) {
      preWindowOpen.push(row);
      continue;
    }
    if (last.to === "ready") {
      rightCensored.push({ ...row, ageMs: W1 - ready.t, deliveryMs: null });
    } else if (last.to === "todo" || last.to === "needs-human" || last.to === "superseded") {
      const key = `withdrawn-${last.to}`;
      withdrawn[key].n += 1;
      if (withdrawn[key].rows.length < 50) withdrawn[key].rows.push(row);
    } else if (last.to === "done") {
      withdrawn["done-not-accepted"].n += 1;
      if (withdrawn["done-not-accepted"].rows.length < 50) withdrawn["done-not-accepted"].rows.push(row);
    }
  }

  // ── 3. attempts by task and the attempt join ──────────────────────────────────────────────
  const attemptsByTask = new Map();
  for (const a of records.attempts ?? []) {
    if (!attemptsByTask.has(a.task)) attemptsByTask.set(a.task, []);
    attemptsByTask.get(a.task).push(a);
  }
  for (const list of attemptsByTask.values()) {
    list.sort(
      (a, b) =>
        (parseTs(a.dispatchAt) ?? Number.MAX_SAFE_INTEGER) - (parseTs(b.dispatchAt) ?? Number.MAX_SAFE_INTEGER) ||
        String(a.ts ?? "").localeCompare(String(b.ts ?? "")),
    );
  }

  const fanInRows = (records.fanIn?.rows ?? []).map((r) => ({
    taskIdx: r[0],
    event: r[1],
    step: records.fanIn.steps[r[2]],
    ts: r[3],
    durationMs: r[4],
    waitedMs: r[5],
    task: records.fanIn.tasks[r[0]],
  }));
  const fanInByTask = new Map();
  for (const r of fanInRows) {
    if (!fanInByTask.has(r.task)) fanInByTask.set(r.task, []);
    fanInByTask.get(r.task).push(r);
  }
  for (const list of fanInByTask.values()) list.sort((a, b) => a.ts - b.ts);

  const joinCauses = [];
  const joinedRows = [];
  const attemptJoin = [];
  for (const d of cohort) {
    const atts = attemptsByTask.get(d.task) ?? [];
    const inEpisode = atts.filter((a) => {
      const t = parseTs(a.dispatchAt);
      return t !== null && t >= d.startMs && t <= d.endMs;
    });
    let row = { task: d.task, state: "not-evaluated", cause: null, attemptsInEpisode: inEpisode.length };
    if (!atts.length) {
      row.cause = "no-attempt-record-for-task";
    } else if (!inEpisode.length) {
      row.cause = "no-attempt-in-episode";
    } else {
      const instants = inEpisode.map((a) => parseTs(a.dispatchAt));
      const duplicate = instants.length !== new Set(instants).size;
      if (inEpisode.length > 1) {
        row.cause = duplicate ? "duplicate-attempt-identity" : "ambiguous-attempt-identity";
      } else {
        const a = inEpisode[0];
        const dispatchMs = parseTs(a.dispatchAt);
        const exitMs = parseTs(a.workerExitedAt);
        if (exitMs === null) {
          row.cause = "missing-worker-exit";
          row.reason = attemptExitCause(a);
        } else if (!(d.startMs <= dispatchMs && dispatchMs <= exitMs && exitMs <= d.endMs)) {
          row.cause = "non-monotone-boundary";
          row.boundaries = {
            ready: iso(d.startMs),
            dispatch: a.dispatchAt,
            workerExitedAt: a.workerExitedAt,
            done: iso(d.endMs),
          };
        } else {
          row = {
            task: d.task,
            state: "joined",
            cause: null,
            attemptsInEpisode: 1,
            row: {
              task: d.task,
              readyAt: d.startAt,
              dispatchAt: a.dispatchAt,
              workerExitedAt: a.workerExitedAt,
              doneAt: d.endAt,
              queueWaitMs: dispatchMs - d.startMs,
              workerSessionMs: exitMs - dispatchMs,
              fanInMs: d.endMs - exitMs,
              deliveryMs: d.durationMs,
              dispatchSource: a.dispatchSource,
              startBeforeWindow: d.startBeforeWindow,
            },
          };
        }
      }
    }
    if (row.state !== "joined") joinCauses.push({ task: d.task, cause: row.cause });
    else joinedRows.push(row.row);
    attemptJoin.push(row);
  }

  // ── 4. fan-in trace corroboration for the joined rows ────────────────────────────────────
  // The trace keeps running AFTER the accepted done flip (the `ff` merge + doc-sync tail), so the
  // corroboration window is `[worker_exited_at, done]`; rows after `done` are counted as the
  // post-flip tail (`postFlipRows`) instead of invalidating the corroboration. A row BEFORE the
  // worker exit, or more than one `merge-develop` begin, is a contradicting/repeated identity and
  // makes the corroborating reading NOT-EVALUATED (the joined row itself keeps its own valid
  // worker-outcome + status-event identity, and the trace arm never overrides it).
  let traceMeasured = 0;
  const traceCauses = [];
  for (const jr of joinedRows) {
    const rows = fanInByTask.get(jr.task) ?? [];
    const exitMs = parseTs(jr.workerExitedAt);
    const doneMs = parseTs(jr.doneAt);
    const begins = rows.filter((r) => r.event === "begin" && r.step === "merge-develop").length;
    const preFlip = rows.filter((r) => r.ts <= doneMs);
    const postFlipRows = rows.length - preFlip.length;
    if (!rows.length) {
      jr.trace = { state: "not-evaluated", cause: "no-fan-in-boundary-rows-frozen-for-task" };
      traceCauses.push({ cause: "no-fan-in-boundary-rows-frozen-for-task", task: jr.task });
      continue;
    }
    if (begins > 1) {
      jr.trace = {
        state: "not-evaluated",
        cause: "repeated-fan-in-run-identity",
        mergeDevelopBegins: begins,
        postFlipRows,
      };
      traceCauses.push({ cause: "repeated-fan-in-run-identity", task: jr.task });
      continue;
    }
    if (!preFlip.length) {
      jr.trace = { state: "not-evaluated", cause: "no-pre-flip-step-row", postFlipRows };
      traceCauses.push({ cause: "no-pre-flip-step-row", task: jr.task });
      continue;
    }
    if (preFlip[0].ts < exitMs) {
      jr.trace = {
        state: "not-evaluated",
        cause: "step-rows-before-worker-exit",
        firstStepAt: iso(preFlip[0].ts),
        workerExitedAt: jr.workerExitedAt,
        postFlipRows,
      };
      traceCauses.push({ cause: "step-rows-before-worker-exit", task: jr.task });
      continue;
    }
    const spanMs = preFlip[preFlip.length - 1].ts - preFlip[0].ts;
    jr.trace = {
      state: "measured",
      cause: null,
      firstStepAt: iso(preFlip[0].ts),
      lastPreFlipStepAt: iso(preFlip[preFlip.length - 1].ts),
      spanMs,
      stepRows: preFlip.length,
      postFlipRows,
      deltaMs: jr.fanInMs - spanMs,
      note: "trace pre-flip span vs the attempt's own worker_exited_at → done interval; post-flip trace rows (ff/doc-sync) are counted apart, never inside the delivery",
    };
    traceMeasured += 1;
  }

  // ── 5. delivery reading ───────────────────────────────────────────────────────────────────
  const deliveryValues = cohort.map((d) => d.durationMs);
  const deliveryQ = quantileBlock(deliveryValues);
  const attempted = cohort.length + exclusions["unjoinable-start"].n + exclusions["non-positive-duration"].n;

  // ── 6. stage marginals ───────────────────────────────────────────────────────────────────
  // queue-wait: deliveries with at least one attempt dispatched inside the episode
  const queueValues = [];
  const queueMissing = [];
  for (const d of cohort) {
    const atts = (attemptsByTask.get(d.task) ?? [])
      .map((a) => parseTs(a.dispatchAt))
      .filter((t) => t !== null && t >= d.startMs && t <= d.endMs);
    if (!atts.length) {
      queueMissing.push({ cause: "no-dispatch-instant-inside-episode" });
      continue;
    }
    queueValues.push(Math.min(...atts) - d.startMs);
  }

  // worker-session: ALL attempts dispatched in the window (attempt-level population)
  const windowAttempts = (records.attempts ?? []).filter((a) => {
    const t = parseTs(a.dispatchAt);
    return t !== null && t >= W0 && t < W1;
  });
  const workerValues = [];
  const workerMissing = [];
  for (const a of windowAttempts) {
    const d = parseTs(a.dispatchAt);
    const e = parseTs(a.workerExitedAt);
    if (e === null) {
      workerMissing.push({ cause: attemptExitCause(a) });
      continue;
    }
    if (e < d) {
      workerMissing.push({ cause: "inverted-dispatch-exit" });
      continue;
    }
    workerValues.push(e - d);
  }

  // fan-in: deliveries with a valid single-attempt join (identical rule to the joined path)
  const fanInValues = [];
  const fanInMissing = [];
  for (const jr of joinedRows) fanInValues.push(jr.fanInMs);
  for (const r of attemptJoin) if (r.state !== "joined" && r.cause) fanInMissing.push({ cause: r.cause });

  // post-acceptance tail: accepted done → fanin_ended_at (AFTER the delivery)
  const postValues = [];
  const postMissing = [];
  for (const r of joinedRows) {
    const att = (attemptsByTask.get(r.task) ?? []).find((a) => a.dispatchAt === r.dispatchAt);
    const f = parseTs(att?.faninEndedAt ?? null);
    const doneMs = parseTs(r.doneAt);
    if (f === null) {
      postMissing.push({ cause: "no-fanin-ended-at" });
      continue;
    }
    if (f < doneMs) {
      postMissing.push({ cause: "fanin-ended-before-accepted-done" });
      continue;
    }
    postValues.push(f - doneMs);
  }

  // suite-admission-wait: every suite-admission row frozen in the window
  const admissionRows = fanInRows.filter((r) => r.step === "suite-admission");
  const admissionValues = [];
  const admissionMissing = [];
  for (const r of admissionRows) {
    if (r.waitedMs === null) admissionMissing.push({ cause: "row-carries-no-waited_ms" });
    else admissionValues.push(r.waitedMs);
  }
  const admissionTasks = new Set(admissionRows.map((r) => r.task));
  const admissionTaskCounts = countBy(admissionRows, (r) => r.task);
  const repeatedAdmissionTasks = Object.values(admissionTaskCounts).filter((n) => n > 1).length;

  // suite: every verification round frozen in the window
  const suiteValues = [];
  const suiteMissing = [];
  for (const r of records.suites ?? []) {
    if (r.durationMs === null) suiteMissing.push({ cause: "round-carries-no-durationMs" });
    else suiteValues.push(r.durationMs);
  }
  const suiteTasks = new Set((records.suites ?? []).map((r) => r.task).filter(Boolean));
  const suiteTaskCounts = countBy((records.suites ?? []).filter((r) => r.task), (r) => r.task);
  const repeatedSuiteTasks = Object.values(suiteTaskCounts).filter((n) => n > 1).length;

  // landing: branch-level only — the carrier has no task identity
  const landingValues = (records.landings ?? []).map((r) => r.lagMs).filter((v) => v !== null);
  const landingQ = quantileBlock(landingValues);

  const marginals = {
    order: [...COMPOSING_STAGES, ...NON_COMPOSING_STAGES, "landing"],
    stages: {
      "queue-wait": measureStage({
        stage: "queue-wait",
        klass: "composing",
        source: `${CARRIERS.events} (ready entry) + ${CARRIERS.worker} (dispatch instant)`,
        values: queueValues,
        denominator: cohort.length,
        notEvaluated: queueMissing,
        note: "task-level: ready entry → the FIRST dispatch inside the episode; the episode may start before the window",
      }),
      "worker-session": measureStage({
        stage: "worker-session",
        klass: "composing",
        source: `${CARRIERS.worker} (dispatched_at → worker_exited_at)`,
        values: workerValues,
        denominator: windowAttempts.length,
        notEvaluated: workerMissing,
        note: "attempt-level population: every attempt DISPATCHED in the window, including attempts that never produced an accepted delivery",
      }),
      "fan-in": measureStage({
        stage: "fan-in",
        klass: "composing",
        source: `${CARRIERS.worker} (worker_exited_at) + ${CARRIERS.events} (accepted done)`,
        values: fanInValues,
        denominator: cohort.length,
        notEvaluated: fanInMissing,
        note: "delivery-level: worker exit → accepted done flip; requires the same valid single-attempt identity as the joined path",
      }),
      "suite-admission-wait": measureStage({
        stage: "suite-admission-wait",
        klass: "non-composing",
        source: `${CARRIERS.fanIn} (suite-admission.waited_ms)`,
        values: admissionValues,
        denominator: admissionRows.length,
        notEvaluated: admissionMissing,
        note: `inside the fan-in stage; ${admissionTasks.size} distinct task(s), ${repeatedAdmissionTasks} task(s) hold more than one admission row in the window (never joined per task)`,
      }),
      suite: measureStage({
        stage: "suite",
        klass: "non-composing",
        source: `${CARRIERS.suite} (durationMs)`,
        values: suiteValues,
        denominator: (records.suites ?? []).length,
        notEvaluated: suiteMissing,
        note: `inside the fan-in stage; ${suiteTasks.size} distinct task(s), ${repeatedSuiteTasks} task(s) hold more than one round in the window (never joined per task)`,
      }),
      "post-acceptance-fan-in-tail": measureStage({
        stage: "post-acceptance-fan-in-tail",
        klass: "non-composing",
        source: `${CARRIERS.worker} (fanin_ended_at) − ${CARRIERS.events} (accepted done)`,
        values: postValues,
        denominator: joinedRows.length,
        notEvaluated: postMissing,
        note: "AFTER the delivery: fanin_ended_at is written by the ff merge/doc-sync tail, not by the accepted done flip",
      }),
      landing: {
        stage: "landing",
        class: "non-composing",
        source: CARRIERS.landing,
        unit: "ms",
        state: "not-evaluated",
        n: 0,
        denominator: (records.landings ?? []).length,
        coverage: 0,
        p50: null,
        p90: null,
        p95: null,
        min: null,
        max: null,
        notEvaluated: [
          {
            cause: "carrier-carries-no-task-identity",
            n: (records.landings ?? []).length,
          },
        ],
        note: "the push-lag carrier records branch-level push lag with no `task` field; a per-task landing stage cannot be joined and is NOT-EVALUATED",
        branchLevel: {
          state: landingQ.n > 0 ? "measured" : "not-evaluated",
          metric: "lagMs",
          ...landingQ,
          tasksJoinable: false,
          note: "branch-level (develop) push lag, reported as a carrier reading only — it is not a per-task delivery stage",
        },
      },
    },
  };

  // ── 7. joined path ──────────────────────────────────────────────────────────────────────
  const joinedQ = quantileBlock(joinedRows.map((r) => r.deliveryMs));
  const joinedPath = {
    state: joinedRows.length ? "measured" : "not-evaluated",
    identity:
      "task id + exactly ONE attempt whose dispatch instant lies inside [ready, done]; run_id/runId are driver generations and are never keys",
    n: joinedRows.length,
    denominator: cohort.length,
    coverage: coverageOf(joinedRows.length, cohort.length),
    delivery: joinedQ,
    stages: Object.fromEntries(
      COMPOSING_STAGES.map((stage) => {
        const field = stage === "queue-wait" ? "queueWaitMs" : stage === "worker-session" ? "workerSessionMs" : "fanInMs";
        return [stage, quantileBlock(joinedRows.map((r) => r[field]))];
      }),
    ),
    partition: {
      state: "definitional",
      note:
        "queue-wait + worker-session + fan-in === delivery BY DEFINITION (the three boundaries partition [ready, done]); " +
        "this identity is structurally impossible to falsify and is therefore NOT a measurement (hard rule 4). " +
        "The falsifiable readings are the boundary-present + monotone checks below and the independent trace corroboration.",
    },
    boundaryChecks: {
      ready_to_dispatch: joinedRows.filter((r) => Date.parse(r.readyAt) <= Date.parse(r.dispatchAt)).length,
      dispatch_to_exit: joinedRows.filter((r) => Date.parse(r.dispatchAt) <= Date.parse(r.workerExitedAt)).length,
      exit_to_done: joinedRows.filter((r) => Date.parse(r.workerExitedAt) <= Date.parse(r.doneAt)).length,
      nonMonotoneExcluded: attemptJoin.filter((r) => r.cause === "non-monotone-boundary").length,
      note: "the three ordering checks are the falsifiable part; they are counted over the joined rows, and a delivery failing any of them is excluded with the `non-monotone-boundary` cause",
    },
    notEvaluated: Object.entries(countBy(joinCauses, (x) => x.cause)).map(([cause, n]) => ({ cause, n })),
    rows: joinedRows,
    traceCorroboration: {
      state: traceMeasured ? "measured" : "not-evaluated",
      measured: traceMeasured,
      denominator: joinedRows.length,
      notEvaluated: Object.entries(countBy(traceCauses, (x) => x.cause)).map(([cause, n]) => ({ cause, n })),
    },
  };

  // ── 8. intersection cohort ──────────────────────────────────────────────────────────────
  const deliveryTasks = [...new Set(cohort.map((d) => d.task))].sort();
  const joinedTasks = [...new Set(joinedRows.map((r) => r.task))].sort();
  const joinedSet = new Set(joinedTasks);
  const traceTasks = new Set(fanInRows.map((r) => r.task));
  const deliverySet = new Set(deliveryTasks);
  const intersectionTasks = deliveryTasks.filter((t) => joinedSet.has(t));
  const allCarriersTasks = intersectionTasks.filter(
    (t) => traceTasks.has(t) && suiteTasks.has(t) && admissionTasks.has(t),
  );
  const intersection = {
    definition:
      "the tasks that hold an accepted delivery AND a valid joined stage path on the SAME natural window; " +
      "carriers with no task identity (landing) can never enter it",
    deliveryCohortTasks: deliveryTasks.length,
    joinedTasks: joinedTasks.length,
    intersectionTasks: intersectionTasks.length,
    deliveryOnlyTasks: deliveryTasks.length - intersectionTasks.length,
    joinedOnlyTasks: joinedTasks.filter((t) => !deliverySet.has(t)).length,
    members: intersectionTasks,
    allCarriers: {
      state: allCarriersTasks.length ? "measured" : "not-evaluated",
      n: allCarriersTasks.length,
      cause: allCarriersTasks.length
        ? null
        : "no-delivery-task-holds-a-unique-identity-in-every-carrier (the suite/admission carriers repeat per task; the landing carrier carries no task identity)",
      members: allCarriersTasks,
    },
  };

  // ── 9. the forbidden reconstruction, computed and labelled ─────────────────────────────
  const marginalP50Sum =
    (marginals.stages["queue-wait"].p50 ?? 0) +
    (marginals.stages["worker-session"].p50 ?? 0) +
    (marginals.stages["fan-in"].p50 ?? 0);
  const forbiddenReconstruction = {
    computed: true,
    usedForDelivery: false,
    marginalP50SumMs: marginalP50Sum,
    deliveryP50Ms: deliveryQ.p50,
    differenceMs: deliveryQ.p50 === null ? null : marginalP50Sum - deliveryQ.p50,
    marginalNs: {
      "queue-wait": marginals.stages["queue-wait"].n,
      "worker-session": marginals.stages["worker-session"].n,
      "fan-in": marginals.stages["fan-in"].n,
    },
    why:
      "percentiles are not additive and the marginal populations differ (worker-session is attempt-level over every " +
      "dispatch in the window; queue-wait is delivery-level with a potentially different n; fan-in is delivery-level " +
      "over valid single-attempt joins). The sum is printed only so the gap is visible; it is NEVER the delivery P50.",
  };

  // ── 10. cross-carrier drift (two independent carriers for the same interval) ────────────
  const suiteSpanByTask = new Map();
  for (const [task, rows] of fanInByTask) {
    const starts = rows.filter((r) => r.event === "end" && r.step === "suite-start");
    const ends = rows.filter((r) => r.event === "end" && r.step === "suite-end");
    if (starts.length === 1 && ends.length === 1) suiteSpanByTask.set(task, ends[0].ts - starts[0].ts);
  }
  const suiteDeltas = [];
  const suitePairs = [];
  for (const r of records.suites ?? []) {
    if (!r.task || r.durationMs === null) continue;
    if (!suiteSpanByTask.has(r.task)) continue;
    suiteDeltas.push(suiteSpanByTask.get(r.task) - r.durationMs);
    suitePairs.push({
      task: r.task,
      traceSpanMs: suiteSpanByTask.get(r.task),
      roundDurationMs: r.durationMs,
      deltaMs: suiteSpanByTask.get(r.task) - r.durationMs,
    });
  }
  const traceDeltas = joinedRows.filter((r) => r.trace?.state === "measured").map((r) => r.trace.deltaMs);
  const crossCarrierDrift = {
    suiteSpanVsRound: {
      state: suiteDeltas.length ? "measured" : "not-evaluated",
      pairs: suiteDeltas.length,
      delta: quantileBlock(suiteDeltas),
      nonNegative: suiteDeltas.filter((d) => d >= 0).length,
      rows: suitePairs.slice(0, 50),
      note:
        "the fan-in trace's suite-start/suite-end markers bracket the verification round's own startedAt/durationMs; " +
        "two independent carriers for the same run, so a systematic non-zero delta is a carrier-semantics reading, not a delivery claim",
    },
    fanInTraceVsAttempt: {
      state: traceDeltas.length ? "measured" : "not-evaluated",
      pairs: traceDeltas.length,
      delta: quantileBlock(traceDeltas),
      note: "trace pre-flip step span vs the attempt's own worker_exited_at → done interval; a large residual means the trace is not a complete account of the interval",
    },
  };

  // ── 11. quality readings ───────────────────────────────────────────────────────────────
  const duplicateIdentities = [];
  for (const [task, list] of attemptsByTask) {
    const seen = new Map();
    for (const a of list) {
      const key = a.dispatchAt;
      if (key === null) continue;
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      if (n === 2) duplicateIdentities.push({ task, dispatchAt: key });
    }
  }
  const multiAttemptDeliveries = attemptJoin.filter((r) => r.cause === "ambiguous-attempt-identity").length;
  const quality = {
    events: {
      tasksFrozen: (records.events ?? []).length,
      tuplesFrozen: (records.events ?? []).reduce((s, e) => s + (e.tuples ?? []).length, 0),
    },
    attempts: {
      frozen: (records.attempts ?? []).length,
      dispatchedInWindow: windowAttempts.length,
      withTaskIdentity: (records.attempts ?? []).filter((a) => a.task).length,
      withRunId: (records.attempts ?? []).filter((a) => a.runId !== null).length,
      distinctRunIds: new Set((records.attempts ?? []).map((a) => a.runId).filter(Boolean)).size,
      usedRunIdAsJoinKey: false,
      missingWorkerExitedAt: (records.attempts ?? []).filter((a) => a.workerExitedAt === null).length,
      missingWorkerExitedAtCauses: countBy(
        (records.attempts ?? []).filter((a) => a.workerExitedAt === null),
        (a) => attemptExitCause(a).split(" —")[0],
      ),
      duplicateIdentities: duplicateIdentities.length,
      duplicateIdentityRows: duplicateIdentities.slice(0, 50),
      dispatchSource: countBy((records.attempts ?? []).filter((a) => a.dispatchSource), (a) => a.dispatchSource),
    },
    joins: {
      deliveries: cohort.length,
      joined: joinedRows.length,
      ambiguous: multiAttemptDeliveries,
      byCause: countBy(joinCauses, (x) => x.cause),
    },
    fanInTrace: {
      frozenRows: fanInRows.length,
      tasks: fanInByTask.size,
      repeatedFanInTasks: [...fanInByTask.values()].filter(
        (rows) => rows.filter((r) => r.event === "begin" && r.step === "merge-develop").length > 1,
      ).length,
    },
    suites: {
      frozenRows: (records.suites ?? []).length,
      withoutTask: (records.suites ?? []).filter((r) => !r.task).length,
    },
    landings: {
      frozenRows: (records.landings ?? []).length,
      withTaskIdentity: 0,
    },
    carrierCoverage: Object.fromEntries(
      Object.entries(carriers ?? {}).map(([k, v]) => [
        k,
        {
          state: v.state,
          coveredStart: v.coveredStart,
          coveredEnd: v.coveredEnd,
          missingHeadMs: v.missingHeadMs,
          missingTailMs: v.missingTailMs,
          rowsInWindow: v.rowsInWindow,
          malformedRows: v.malformedRows,
        },
      ]),
    ),
  };

  // ── 12. explicit NOT-EVALUATED list ────────────────────────────────────────────────────
  const notEvaluated = [];
  if (!deliveryQ.n)
    notEvaluated.push({ reading: "delivery", cause: "no-accepted-delivery-in-window", n: 0 });
  for (const [stage, block] of Object.entries(marginals.stages)) {
    if (block.state !== "measured")
      notEvaluated.push({
        reading: `marginal.${stage}`,
        cause: block.notEvaluated.length ? block.notEvaluated.map((x) => x.cause).join("; ") : "no-sample",
        n: block.denominator ?? 0,
      });
  }
  for (const [cause, n] of Object.entries(countBy(joinCauses, (x) => x.cause)))
    notEvaluated.push({ reading: "joinedPath", cause, n });
  for (const c of joinedPath.traceCorroboration.notEvaluated)
    notEvaluated.push({ reading: "joinedPath.traceCorroboration", cause: c.cause, n: c.n });
  if (intersection.allCarriers.state === "not-evaluated")
    notEvaluated.push({ reading: "intersection.allCarriers", cause: intersection.allCarriers.cause, n: 0 });

  // ── 13. the report ──────────────────────────────────────────────────────────────────────
  return {
    window: {
      state: window.state,
      kind: window.kind,
      name: window.name,
      start: window.start,
      end: window.end,
      hours: window.hours,
      timezone: window.timezone,
      completeDay: Date.parse(window.end) - Date.parse(window.start) === DAY_MS &&
        Date.parse(window.start) % DAY_MS === 0,
      derivation: window.derivation,
    },
    cohort: {
      definition:
        "every fan-in accepted done-flip (to=done, actor.kind=fan-in, evidence.commit present) whose instant lies in the " +
        "window, joined to the FIRST `to=ready` event of the same delivery episode; the episode may start before the " +
        "window (the delivery clock is the episode's own clock), and that is counted, never trimmed",
      deliveries: cohort
        .map((d) => ({
          task: d.task,
          readyAt: d.startAt,
          doneAt: d.endAt,
          durationMs: d.durationMs,
          commit: d.commit,
          startBeforeWindow: d.startBeforeWindow,
        }))
        .sort((a, b) => a.doneAt.localeCompare(b.doneAt)),
      n: cohort.length,
      tasks: deliveryTasks.length,
      startBeforeWindow: cohort.filter((d) => d.startBeforeWindow).length,
    },
    delivery: {
      metric: "ready-to-accepted-done",
      unit: "ms",
      state: deliveryQ.n ? "measured" : "not-evaluated",
      n: deliveryQ.n,
      denominator: attempted,
      coverage: coverageOf(deliveryQ.n, attempted),
      ...deliveryQ,
    },
    rightCensoring: {
      rule:
        "ready episodes that STARTED inside the window and hold no accepted done by the window end are right-censored: " +
        "counted with their age at the window end and a NULL duration, never as a 0 ms delivery",
      n: rightCensored.length,
      rows: rightCensored.slice(0, 100),
      predatingWindow: { n: preWindowOpen.length, rows: preWindowOpen.slice(0, 50) },
      withdrawn,
    },
    exclusions: {
      "done-not-accepted": exclusions["done-not-accepted"],
      "accepted-without-commit": exclusions["accepted-without-commit"],
      "unjoinable-start": exclusions["unjoinable-start"],
      "non-positive-duration": exclusions["non-positive-duration"],
      "accepted-before-window": { n: acceptedBeforeWindow },
      "accepted-after-window": { n: acceptedAfterWindow },
      unjoinable,
    },
    marginals,
    joinedPath,
    intersection,
    forbiddenReconstruction,
    crossCarrierDrift,
    quality,
    notEvaluated,
  };
}

// ── source anchors (AC2: the field semantics are re-read on every check) ─────────────────────
export const SEMANTICS_ANCHORS = Object.freeze([
  {
    id: "worker-exit-field",
    file: "plugin/scripts/worker-driver.ts",
    pattern: "worker_exited_at:",
    claim: "the per-attempt worker-exit instant is a written field on worker-outcome, not a derived label",
  },
  {
    id: "fan-in-end-field",
    file: "plugin/scripts/worker-driver.ts",
    pattern: "fanin_ended_at:",
    claim: "fanin_ended_at is written by the fan-in tail, separately from the worker exit",
  },
  {
    id: "accepted-done-actor-vocabulary",
    file: "packages/quay/src/domain/task-status-events.ts",
    pattern: '| "fan-in"',
    claim: "`fan-in` is a declared actor.kind, so an accepted done flip is identifiable positionally",
  },
  {
    id: "done-commit-evidence",
    file: "packages/quay/src/domain/task-status-events.ts",
    pattern: "passes the commit sha in `evidence.commit`",
    claim: "the accepted landing commit is carried on the done event's evidence",
  },
  {
    id: "suite-admission-trace",
    file: "plugin/scripts/worker-fan-in.ts",
    pattern: 'traceSuiteEvent("suite-admission"',
    claim: "the suite-admission step (waited_ms) is emitted by the fan-in driver",
  },
  {
    id: "verification-round-duration",
    file: "plugin/scripts/full-suite-runner.ts",
    pattern: "{round, startedAt, durationMs, laneCount, pass, fail, load}",
    claim: "a verification round's durationMs is the runner's own measure",
  },
]);

export function semanticsViolations(doc, root) {
  const out = [];
  const anchors = doc.semantics?.anchors;
  if (!Array.isArray(anchors) || anchors.length === 0) {
    out.push("semantics.anchors is empty — the field semantics must be traceable to source");
    return out;
  }
  for (const a of anchors) {
    let text;
    try {
      text = fs.readFileSync(path.join(root, a.file), "utf8");
    } catch {
      out.push(`semantics anchor ${a.id}: source file ${a.file} is unreadable`);
      continue;
    }
    if (!text.includes(a.pattern)) {
      out.push(`semantics anchor ${a.id}: pattern ${JSON.stringify(a.pattern)} is absent from ${a.file} — the semantic claim is stale`);
    }
  }
  return out;
}

// ── forbidden design / invented thresholds (AC3) ──────────────────────────────────────────
const THRESHOLD_KEY = /(threshold|target|sla\b|budget|expected|acceptable|goalMs|maxAllowed)/i;

function walk(node, visit, keyPath = "") {
  if (Array.isArray(node)) {
    node.forEach((v, i) => walk(v, visit, `${keyPath}[${i}]`));
    return;
  }
  if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      visit(k, v, keyPath ? `${keyPath}.${k}` : k);
      walk(v, visit, keyPath ? `${keyPath}.${k}` : k);
    }
  }
}

export function thresholdViolations(doc) {
  const out = [];
  walk(doc.report ?? {}, (k, v, p) => {
    if (THRESHOLD_KEY.test(k) && typeof v === "number" && Number.isFinite(v)) {
      out.push(`invented numeric target/threshold at report.${p} = ${v} — no target may be introduced`);
    }
  });
  if (Array.isArray(doc.contract?.thresholds) && doc.contract.thresholds.length) {
    out.push(`contract.thresholds must be empty, found ${doc.contract.thresholds.length} entr(ies)`);
  }
  return out;
}

export function forbiddenEvidenceViolations(doc) {
  const out = [];
  const c = doc.contract?.forbiddenEvidence ?? {};
  for (const key of ["frozenTasks", "injectedTasks", "sameTaskAb", "productionChange", "causalClaim"]) {
    if (c[key] !== false) out.push(`contract.forbiddenEvidence.${key} must be false, found ${JSON.stringify(c[key])}`);
  }
  for (const key of ["frozeTasks", "injectedTasks", "sameTaskAb", "changedProduction", "causalClaim"]) {
    if (doc.report?.[key] === true) out.push(`report.${key} is true — a forbidden evidence mode was used`);
  }
  return out;
}

/** The only allowed write site is `function writeArtifact(`. Everything else is read-only. */
export function readOnlyViolations(sourceText) {
  const lines = sourceText.split("\n");
  const start = lines.findIndex((l) => /^function writeArtifact\s*\(/.test(l));
  if (start < 0) {
    return ["read-only scan: no `function writeArtifact(` found — the single allowed write site must exist and be nameable"];
  }
  let depth = 0;
  let seenOpen = false;
  let end = lines.length - 1;
  for (let i = start; i < lines.length; i++) {
    for (const ch of lines[i]) {
      if (ch === "{") {
        depth += 1;
        seenOpen = true;
      } else if (ch === "}") {
        depth -= 1;
      }
    }
    if (seenOpen && depth === 0) {
      end = i;
      break;
    }
  }
  // Positional, not keyword: a write is an `fs.<writer>(` CALL in code. String and comment
  // contents are stripped first, so this scanner's own pattern line and a control's planted
  // string are not read as writes (hard rule 2).
  const writeRe = /\bfs\.(writeFileSync|appendFileSync|createWriteStream|mkdirSync|rmSync|unlinkSync|renameSync|copyFileSync|openSync)\s*\(/;
  const strip = (line) =>
    line
      .replace(/\/\/.*$/, "")
      .replace(/`(?:[^`\\]|\\.)*`/g, '""')
      .replace(/"(?:[^"\\]|\\.)*"/g, '""')
      .replace(/'(?:[^'\\]|\\.)*'/g, "''");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (i >= start && i <= end) continue;
    const code = strip(lines[i]);
    if (writeRe.test(code)) out.push(`read-only scan: write call outside writeArtifact at line ${i + 1}: ${lines[i].trim()}`);
  }
  return out;
}

// ── derivation diff ──────────────────────────────────────────────────────────────────────
export function diffPaths(a, b, prefix = "", out = [], limit = 40) {
  if (out.length >= limit) return out;
  if (a === b) return out;
  const aObj = a && typeof a === "object";
  const bObj = b && typeof b === "object";
  if (!aObj || !bObj) {
    out.push(`${prefix || "<root>"}: committed=${JSON.stringify(a)} derived=${JSON.stringify(b)}`);
    return out;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    out.push(`${prefix || "<root>"}: shape mismatch (array vs object)`);
    return out;
  }
  if (Array.isArray(a)) {
    if (a.length !== b.length) out.push(`${prefix}: committed length=${a.length} derived length=${b.length}`);
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n && out.length < limit; i++) diffPaths(a[i], b[i], `${prefix}[${i}]`, out, limit);
    return out;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of [...keys].sort()) {
    if (out.length >= limit) break;
    diffPaths(a[k], b[k], prefix ? `${prefix}.${k}` : k, out, limit);
  }
  return out;
}

// ── controls ─────────────────────────────────────────────────────────────────────────────
function cloneRecords(records) {
  return JSON.parse(JSON.stringify(records));
}

function findJoinedRow(report) {
  return (report.joinedPath?.rows ?? [])[0] ?? null;
}

function findAttempt(records, task, dispatchAt) {
  return (records.attempts ?? []).find((a) => a.task === task && a.dispatchAt === dispatchAt) ?? null;
}

export function runControls(doc) {
  const w = doc.window;
  const carriers = doc.carriers ?? {};
  const records = doc.records;
  const controlRoot = doc.__root ?? repoRootFromScript();
  const controlSource = doc.__source ?? "";
  const base = deriveReport(records, w, carriers);
  const arms = [];
  const push = (name, ok, detail) => arms.push({ name, ok, detail });

  // 1 positive control
  push(
    "positive-control",
    base.delivery.n >= 1 && base.delivery.p50 !== null && base.joinedPath.n >= 1,
    `delivery n=${base.delivery.n} p50=${base.delivery.p50}; joined n=${base.joinedPath.n}`,
  );

  const jr = findJoinedRow(base);
  if (!jr) {
    push("missing-identity", false, "no joined row to mutate — the positive control already failed");
    push("repeated-identity", false, "no joined row to mutate");
    push("duplicate-identity", false, "no joined row to mutate");
    push("missing-boundary", false, "no joined row to mutate");
    push("non-monotone-boundary", false, "no joined row to mutate");
    push("generation-is-not-key", false, "no joined row to mutate");
  } else {
    // 2 missing task identity
    {
      const r = cloneRecords(records);
      const a = findAttempt(r, jr.task, jr.dispatchAt);
      if (a) a.task = null;
      const d = deriveReport(r, w, carriers);
      const row = d.joinedPath.rows.find((x) => x.task === jr.task);
      push(
        "missing-identity",
        !row && d.joinedPath.n === base.joinedPath.n - 1 &&
          (d.joinedPath.notEvaluated ?? []).some((x) => x.cause === "no-attempt-record-for-task"),
        `joined n ${base.joinedPath.n}→${d.joinedPath.n}; causes=${JSON.stringify(d.joinedPath.notEvaluated)}`,
      );
    }
    // 3 repeated identity
    {
      const r = cloneRecords(records);
      const a = findAttempt(r, jr.task, jr.dispatchAt);
      if (a) r.attempts.push({ ...a, dispatchAt: iso(Date.parse(a.dispatchAt) + 1000), ts: a.ts });
      const d = deriveReport(r, w, carriers);
      const cause = (d.joinedPath.notEvaluated ?? []).find((x) => x.cause === "ambiguous-attempt-identity");
      push(
        "repeated-identity",
        d.joinedPath.n === base.joinedPath.n - 1 && !!cause,
        `joined n ${base.joinedPath.n}→${d.joinedPath.n}; ambiguous=${JSON.stringify(cause)}`,
      );
    }
    // 4 duplicate identity
    {
      const r = cloneRecords(records);
      const a = findAttempt(r, jr.task, jr.dispatchAt);
      if (a) r.attempts.push({ ...a });
      const d = deriveReport(r, w, carriers);
      const cause = (d.joinedPath.notEvaluated ?? []).find((x) => x.cause === "duplicate-attempt-identity");
      push(
        "duplicate-identity",
        d.joinedPath.n === base.joinedPath.n - 1 && !!cause && d.quality.attempts.duplicateIdentities >= 1,
        `joined n ${base.joinedPath.n}→${d.joinedPath.n}; duplicates=${d.quality.attempts.duplicateIdentities}`,
      );
    }
    // 5 missing boundary
    {
      const r = cloneRecords(records);
      const a = findAttempt(r, jr.task, jr.dispatchAt);
      if (a) a.workerExitedAt = null;
      const d = deriveReport(r, w, carriers);
      const cause = (d.joinedPath.notEvaluated ?? []).find((x) => x.cause === "missing-worker-exit");
      const baseWorker = base.marginals.stages["worker-session"].n;
      const derivedWorker = d.marginals.stages["worker-session"].n;
      push(
        "missing-boundary",
        d.joinedPath.n === base.joinedPath.n - 1 && !!cause && derivedWorker === baseWorker - 1,
        `joined n ${base.joinedPath.n}→${d.joinedPath.n}; worker-session n ${baseWorker}→${derivedWorker}`,
      );
    }
    // 6 non-monotone boundary
    {
      const r = cloneRecords(records);
      const a = findAttempt(r, jr.task, jr.dispatchAt);
      if (a) a.workerExitedAt = iso(Date.parse(jr.doneAt) + 1000);
      const d = deriveReport(r, w, carriers);
      const cause = (d.joinedPath.notEvaluated ?? []).find((x) => x.cause === "non-monotone-boundary");
      push(
        "non-monotone-boundary",
        d.joinedPath.n === base.joinedPath.n - 1 && !!cause,
        `joined n ${base.joinedPath.n}→${d.joinedPath.n}; nonMonotone=${JSON.stringify(cause)}`,
      );
    }
    // 7 run_id is a generation, never a key
    {
      const ambiguous = base.joinedPath.notEvaluated?.find((x) => x.cause === "ambiguous-attempt-identity");
      const r = cloneRecords(records);
      const target = (base.cohort.deliveries ?? []).find((d) => {
        const n = (r.attempts ?? []).filter(
          (a) =>
            a.task === d.task &&
            Date.parse(a.dispatchAt) >= Date.parse(d.readyAt) &&
            Date.parse(a.dispatchAt) <= Date.parse(d.doneAt),
        ).length;
        return n > 1;
      });
      if (target) {
        for (const a of r.attempts) {
          if (
            a.task === target.task &&
            Date.parse(a.dispatchAt) >= Date.parse(target.readyAt) &&
            Date.parse(a.dispatchAt) <= Date.parse(target.doneAt)
          ) {
            a.runId = "wk-control-equalised";
          }
        }
      }
      const d = deriveReport(r, w, carriers);
      push(
        "generation-is-not-key",
        !!ambiguous && !!target && d.joinedPath.n === base.joinedPath.n,
        `ambiguous sample=${ambiguous ? ambiguous.n : 0}; joined n ${base.joinedPath.n}→${d.joinedPath.n} (must not change)`,
      );
    }
  }

  // 8 an accepted delivery outside the window neither enters the cohort nor disappears
  {
    const r = cloneRecords(records);
    const W0 = Date.parse(w.start);
    r.events.push({
      task: "__control-outside-window__",
      tuples: [
        [iso(W0 - 7200000), "ready", null, null],
        [iso(W0 - 3600000), "done", "fan-in", "c".repeat(40)],
      ],
    });
    const d = deriveReport(r, w, carriers);
    const before = base.exclusions["accepted-before-window"].n;
    push(
      "outside-window",
      d.cohort.n === base.cohort.n && d.exclusions["accepted-before-window"].n === before + 1 &&
        !d.cohort.deliveries.some((x) => x.task === "__control-outside-window__"),
      `cohort n ${base.cohort.n}→${d.cohort.n} (must not change); before-window ${before}→${d.exclusions["accepted-before-window"].n} (must +1)`,
    );
  }

  // 9 censoring is never a zero-duration delivery
  {
    const r = cloneRecords(records);
    const readyAt = iso(Date.parse(w.start) + 3600000);
    r.events.push({
      task: "__control-open-episode__",
      tuples: [[readyAt, "ready", null, null]],
    });
    const d = deriveReport(r, w, carriers);
    const row = d.rightCensoring.rows.find((x) => x.task === "__control-open-episode__");
    push(
      "censoring-not-zero",
      d.rightCensoring.n === base.rightCensoring.n + 1 && !!row && row.deliveryMs === null && typeof row.ageMs === "number",
      `censored ${base.rightCensoring.n}→${d.rightCensoring.n}; row=${JSON.stringify(row)}`,
    );
  }

  // 10 report tamper is caught by the re-derivation diff
  {
    const tampered = JSON.parse(JSON.stringify(base));
    tampered.delivery.p50 = tampered.delivery.p50 === null ? 1 : tampered.delivery.p50 + 1;
    push(
      "report-tamper",
      diffPaths(tampered, base).length > 0,
      `diff paths=${diffPaths(tampered, base).length}`,
    );
  }

  // 11 the marginal-percentile sum is never the delivery reading
  {
    const tampered = JSON.parse(JSON.stringify(base));
    tampered.delivery.p50 = tampered.forbiddenReconstruction.marginalP50SumMs;
    push(
      "marginal-sum-as-delivery",
      diffPaths(tampered, base).length > 0 &&
        base.forbiddenReconstruction.usedForDelivery === false &&
        base.forbiddenReconstruction.marginalP50SumMs !== base.delivery.p50,
      `sum=${base.forbiddenReconstruction.marginalP50SumMs} deliveryP50=${base.delivery.p50} usedForDelivery=${base.forbiddenReconstruction.usedForDelivery}`,
    );
  }

  // 12 invented threshold is rejected
  {
    const tampered = JSON.parse(JSON.stringify(doc));
    tampered.report.deliveryTargetMs = 1000;
    push("threshold-injected", thresholdViolations(tampered).length > 0, `violations=${thresholdViolations(tampered).length}`);
  }

  // 13 forbidden evidence mode is rejected
  {
    const tampered = JSON.parse(JSON.stringify(doc));
    tampered.contract.forbiddenEvidence.frozenTasks = true;
    push(
      "forbidden-evidence",
      forbiddenEvidenceViolations(tampered).length > 0,
      `violations=${forbiddenEvidenceViolations(tampered).length}`,
    );
  }

  // 14 anchor drift is rejected
  {
    const tampered = JSON.parse(JSON.stringify(doc));
    tampered.semantics.anchors[0].pattern = "__absent_pattern__";
    push("anchor-drift", semanticsViolations(tampered, controlRoot).length > 0, `violations=${semanticsViolations(tampered, controlRoot).length}`);
  }

  // 15 a write outside writeArtifact is rejected
  {
    const leaked = `${controlSource}\nfunction leak() { fs.appendFileSync(".quay/x.jsonl", "x"); }\n`;
    push("read-only-mutation", readOnlyViolations(leaked).length > 0, `violations=${readOnlyViolations(leaked).length}`);
  }

  return arms;
}

// ── check ────────────────────────────────────────────────────────────────────────────────
export function check(root, { sourceText = null } = {}) {
  const doc = readJson(path.join(root, ARTIFACT_REL));
  if (!doc) {
    return { code: 3, evaluated: false, reason: `${ARTIFACT_REL} unreadable — an absent artifact is not a pass`, violations: [], arms: [] };
  }
  let src = sourceText;
  if (src === null) {
    try {
      src = fs.readFileSync(path.join(root, SCRIPT_REL), "utf8");
    } catch {
      return { code: 3, evaluated: false, reason: `${SCRIPT_REL} unreadable — the read-only scan cannot run`, violations: [], arms: [] };
    }
  }
  if (doc.schema !== SCHEMA) {
    return { code: 1, evaluated: true, reason: null, violations: [`artifact schema is ${JSON.stringify(doc.schema)}, expected "${SCHEMA}"`], arms: [] };
  }

  const violations = [];
  if (doc.task !== "gap-goal925-same-window-delivery-stage-reconciliation")
    violations.push(`artifact task is ${JSON.stringify(doc.task)} — it must name this task`);
  if (doc.goalAc !== "AC-1032") violations.push(`artifact goalAc is ${JSON.stringify(doc.goalAc)} — it must name AC-1032`);

  // window rule re-check from the frozen spans
  const w = doc.window ?? {};
  const startMs = Date.parse(w.start);
  const endMs = Date.parse(w.end);
  if (!(Number.isFinite(startMs) && Number.isFinite(endMs) && endMs - startMs === DAY_MS && startMs % DAY_MS === 0)) {
    violations.push(`window is not a complete UTC calendar day: start=${w.start} end=${w.end}`);
  }
  for (const key of COMPOSING_CARRIERS) {
    const c = doc.carriers?.[key];
    if (!c) {
      violations.push(`carriers.${key} is missing — the composing carrier must be named`);
      continue;
    }
    const first = Date.parse(c.firstRecordAt);
    const last = Date.parse(c.lastRecordAt);
    if (!(first <= startMs && last >= endMs)) {
      violations.push(
        `window rule broken for ${key}: firstRecordAt=${c.firstRecordAt} lastRecordAt=${c.lastRecordAt} does not cover [${w.start}, ${w.end})`,
      );
    }
    const frozenSpan = w.derivation?.spans?.[key];
    if (frozenSpan && (frozenSpan.firstRecordAt !== c.firstRecordAt || frozenSpan.lastRecordAt !== c.lastRecordAt)) {
      violations.push(
        `window.derivation.spans.${key} (${frozenSpan.firstRecordAt}..${frozenSpan.lastRecordAt}) disagrees with carriers.${key} (${c.firstRecordAt}..${c.lastRecordAt})`,
      );
    }
  }

  // route names must be the real carriers
  for (const [key, rel] of Object.entries(CARRIERS)) {
    if (doc.carriers?.[key]?.path !== rel) {
      violations.push(`carriers.${key}.path is ${JSON.stringify(doc.carriers?.[key]?.path)}, expected "${rel}"`);
    }
  }

  // re-derive the whole report
  const derived = deriveReport(doc.records ?? {}, w, doc.carriers ?? {});
  const diffs = diffPaths(doc.report, derived);
  for (const d of diffs) violations.push(`RE-DERIVATION-DRIFT ${d}`);

  // positive real-carrier reading
  if (!(derived.delivery.n >= 1 && typeof derived.delivery.p50 === "number" && derived.delivery.p50 > 0)) {
    violations.push(
      `no positive real-carrier delivery reading: n=${JSON.stringify(derived.delivery.n)} p50=${JSON.stringify(derived.delivery.p50)}`,
    );
  }
  if (!(derived.joinedPath.n >= 1)) {
    violations.push(`no joined-path reading: joined n=${derived.joinedPath.n} — the same-task stages were not rederived`);
  }

  // stage classes must be declared correctly
  for (const stage of COMPOSING_STAGES) {
    if (derived.marginals.stages[stage]?.class !== "composing")
      violations.push(`marginal ${stage} must be declared composing`);
  }
  for (const stage of NON_COMPOSING_STAGES) {
    if (derived.marginals.stages[stage]?.class !== "non-composing")
      violations.push(`marginal ${stage} must be declared non-composing`);
  }
  if (derived.marginals.stages.landing?.state !== "not-evaluated") {
    violations.push("landing must be NOT-EVALUATED: the push-lag carrier carries no task identity");
  }

  // design constraints
  violations.push(...thresholdViolations(doc));
  violations.push(...forbiddenEvidenceViolations(doc));
  violations.push(...readOnlyViolations(src));
  violations.push(...semanticsViolations(doc, root));

  // contract declaration: the forbidden reconstruction is computed but unused
  if (doc.report?.forbiddenReconstruction?.usedForDelivery !== false) {
    violations.push("report.forbiddenReconstruction.usedForDelivery must be false");
  }
  if (doc.report?.forbiddenReconstruction?.computed !== true) {
    violations.push("report.forbiddenReconstruction.computed must be true — the gap is reported, not hidden");
  }

  // controls
  const docForControls = { ...doc, __root: root, __source: src };
  const arms = runControls(docForControls);
  for (const a of arms) if (!a.ok) violations.push(`CONTROL-FAILED ${a.name}: ${a.detail}`);

  // the committed control record must match the controls that actually run
  const stored = Array.isArray(doc.controls) ? doc.controls : [];
  if (!stored.length) {
    violations.push("controls is empty — the committed artifact must record the control arms it was measured with");
  } else {
    const storedNames = stored.map((c) => c.name).sort().join(",");
    const freshNames = arms.map((a) => a.name).sort().join(",");
    if (storedNames !== freshNames) {
      violations.push(`committed controls (${storedNames}) differ from the controls that run now (${freshNames})`);
    }
    for (const c of stored) if (c.ok !== true) violations.push(`committed control ${c.name} is not ok: ${c.detail}`);
  }

  return { code: violations.length ? 1 : 0, evaluated: true, reason: null, violations, arms, report: derived };
}

// ── measure ──────────────────────────────────────────────────────────────────────────────
export function measure({ liveRoot, root, outPath = null, nowMs = Date.now() }) {
  const raw = {};
  const meta = {};
  for (const [key, rel] of Object.entries(CARRIERS)) {
    const r = readJsonlWithMeta(path.join(liveRoot, rel));
    if (r.rows === null) throw new Error(`carrier unreadable: ${rel}`);
    raw[key] = r.rows;
    meta[key] = { malformed: r.malformed, bytes: r.bytes, sha256: r.sha256 };
  }
  const spans = readCarrierSpans(liveRoot);
  const win = selectWindow(spans, nowMs);
  if (!win) throw new Error("no complete UTC day is fully covered by every composing carrier in the 60-day look-back");
  const window = windowObject(win.start, win.end, spans);
  const { records, stats, inWindowRows } = buildRecords(raw, window);
  const carriers = buildCarrierMeta(raw, meta, window, inWindowRows);
  const report = deriveReport(records, window, carriers);

  const doc = {
    schema: SCHEMA,
    schemaVersion: SCHEMA_VERSION,
    generatedAt: iso(nowMs),
    generatedBy: `${SCRIPT_REL} --measure`,
    task: "gap-goal925-same-window-delivery-stage-reconciliation",
    goalAc: "AC-1032",
    window,
    contract: {
      readOnly: true,
      produces: ["one accepted ready-to-done cohort", "stage marginals", "a same-task joined path", "coverage/censoring/quality readings"],
      forbiddenEvidence: {
        frozenTasks: false,
        injectedTasks: false,
        sameTaskAb: false,
        productionChange: false,
        causalClaim: false,
      },
      thresholds: [],
      marginalPercentilesAreNotAdditive: true,
      forbiddenReconstructionReported: true,
    },
    definitions: {
      delivery: "ready → accepted done (fan-in landed, commit-bearing), measured on the episode's own clock",
      episode:
        "an episode begins at the FIRST `to=ready` event after the task's previous accepted done flip (or at the carrier's first record for the task); a retreat-then-re-promote keeps the original start",
      acceptance: "`to=done` with `actor.kind=fan-in` and a non-empty `evidence.commit`",
      attemptIdentity:
        "exactly one worker attempt whose dispatch instant (`dispatched_at`, fallback `started_at`) lies in `[ready, done]`; `run_id`/`runId` are driver generations, never keys",
      marginal:
        "a stage duration over the maximal frozen population that carries that stage's own boundaries — a different population from the delivery cohort",
      joined:
        "the composing stages of ONE delivery with a valid attempt identity; never assembled from marginal percentiles",
      percentile: "nearest-rank, index = ceil(p/100·n)−1 clamped; an empty sample is null, never 0",
      rightCensoring:
        "a ready episode that started in the window and has no accepted done by its end: age at window end, NULL duration",
      notEvaluated: "an explicit state with a named cause and a NULL reading — never 0 and never silently dropped",
    },
    semantics: {
      anchors: SEMANTICS_ANCHORS.map((a) => ({ ...a })),
      note: "`--check` re-reads every anchor file and requires the pattern to be present (hard rule 4b)",
    },
    carriers,
    sources: {
      liveRootAtMeasure: liveRoot,
      selection: {
        events:
          "every status-event row with a task id, a target state and an instant, except creation rows (from=null,to=todo); " +
          "the FULL history of every task with an event instant in the window is frozen",
        worker:
          "every worker-outcome attempt of a frozen task with dispatch ≤ window end, plus every attempt dispatched in the window",
        fanIn:
          `the boundary-step rows of the frozen tasks inside the window, steps ∈ [${FANIN_BOUNDARY_STEPS.join(", ")}]`,
        suite: "every verification round started in the window",
        landing: "every push-lag row in the window",
      },
      extraction: stats,
    },
    records,
    report,
  };

  // Record the control arms that ran against this very artifact, so the AC-1032 control evidence
  // travels with the reading instead of living only in a session transcript.
  let sourceText = "";
  try {
    sourceText = fs.readFileSync(path.join(root, SCRIPT_REL), "utf8");
  } catch {
    sourceText = "";
  }
  doc.controls = runControls({ ...doc, __root: root, __source: sourceText }).map((a) => ({
    name: a.name,
    ok: a.ok,
    detail: a.detail,
  }));

  const target = outPath ?? path.join(root, ARTIFACT_REL);
  writeArtifact(target, doc);
  return { doc, outPath: target, report };
}

function writeArtifact(file, doc) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(doc, null, 1)}\n`, "utf8");
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────
function repoRootFromScript() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
}

function flagValue(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null;
}

const USAGE = [
  "goal925-window-reconciliation — same-window delivery + stage reconciliation (read-only)",
  "",
  "  node scripts/analysis/goal925-window-reconciliation.mjs --check [--root <repo>] [--json]",
  "  node scripts/analysis/goal925-window-reconciliation.mjs --measure --live-root <workspace> [--root <repo>] [--out <path>]",
  "  node scripts/analysis/goal925-window-reconciliation.mjs --selfcheck [--root <repo>] [--json]",
  "",
  "  --check      re-derive every reading from the committed frozen rows; writes nothing; exit 0/1/3",
  "  --measure    read <workspace>/.quay carriers, select the window by rule, write the artifact",
  "  --selfcheck  run only the control arms",
].join("\n");

function printResult(result, { json = false } = {}) {
  if (json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          code: result.code,
          evaluated: result.evaluated,
          reason: result.reason ?? null,
          violations: result.violations ?? [],
          controls: (result.arms ?? []).map((a) => ({ name: a.name, ok: a.ok })),
          delivery: result.report
            ? {
                state: result.report.delivery.state,
                n: result.report.delivery.n,
                p50: result.report.delivery.p50,
                p90: result.report.delivery.p90,
                p95: result.report.delivery.p95,
              }
            : null,
          joinedPath: result.report
            ? { state: result.report.joinedPath.state, n: result.report.joinedPath.n, coverage: result.report.joinedPath.coverage }
            : null,
        },
        null,
        2,
      )}\n`,
    );
    return;
  }
  if (result.code === 3) {
    console.error(`NOT-EVALUATED: ${result.reason}`);
    return;
  }
  if (result.report) {
    const r = result.report;
    console.log(
      `window ${r.window.name} [${r.window.start}, ${r.window.end}) — delivery n=${r.delivery.n} ` +
        `p50=${r.delivery.p50} p90=${r.delivery.p90} p95=${r.delivery.p95} (coverage ${r.delivery.coverage})`,
    );
    console.log(
      `joined n=${r.joinedPath.n}/${r.cohort.n} (coverage ${r.joinedPath.coverage}); ` +
        `censored=${r.rightCensoring.n}; marginal-sum=${r.forbiddenReconstruction.marginalP50SumMs} (usedForDelivery=false)`,
    );
  }
  for (const a of result.arms ?? []) console.log(`CONTROL ${a.ok ? "OK  " : "FAIL"} ${a.name} — ${a.detail}`);
  for (const v of result.violations ?? []) console.error(`VIOLATION: ${v}`);
}

export function main(argv) {
  const root = flagValue(argv, "--root") ?? repoRootFromScript();
  const json = argv.includes("--json");

  if (argv.includes("--measure")) {
    const liveRoot = flagValue(argv, "--live-root");
    if (!liveRoot) {
      console.error("NOT-EVALUATED: --measure requires --live-root <workspace>");
      return 3;
    }
    const out = flagValue(argv, "--out");
    try {
      const { report, outPath } = measure({ liveRoot, root, outPath: out });
      console.log(`wrote ${outPath}`);
      console.log(
        `window ${report.window.name}: delivery n=${report.delivery.n} p50=${report.delivery.p50}; joined n=${report.joinedPath.n}; censored=${report.rightCensoring.n}`,
      );
      return 0;
    } catch (e) {
      console.error(`NOT-EVALUATED: ${e && e.message ? e.message : e}`);
      return 3;
    }
  }

  if (argv.includes("--selfcheck")) {
    const doc = readJson(path.join(root, ARTIFACT_REL));
    if (!doc) {
      console.error(`NOT-EVALUATED: ${ARTIFACT_REL} unreadable`);
      return 3;
    }
    let src;
    try {
      src = fs.readFileSync(path.join(root, SCRIPT_REL), "utf8");
    } catch {
      console.error(`NOT-EVALUATED: ${SCRIPT_REL} unreadable`);
      return 3;
    }
    const arms = runControls({ ...doc, __root: root, __source: src });
    const failed = arms.filter((a) => !a.ok);
    printResult({ code: failed.length ? 1 : 0, evaluated: true, reason: null, violations: failed.map((a) => `CONTROL-FAILED ${a.name}: ${a.detail}`), arms }, { json });
    return failed.length ? 1 : 0;
  }

  if (argv.includes("--check")) {
    const result = check(root);
    printResult(result, { json });
    return result.code;
  }

  console.log(USAGE);
  return 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  // ⛔ Never `process.exit()` right after a large console.log: exit() truncates a piped stdout at
  // the pipe buffer (~64 KiB). Set exitCode and let the event loop drain the write.
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error(`NOT-EVALUATED: ${e && e.stack ? e.stack : e}`);
    process.exitCode = 3;
  }
}
