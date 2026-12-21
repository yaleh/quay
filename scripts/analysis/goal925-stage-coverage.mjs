#!/usr/bin/env node
// GOAL-925 — STAGE CARRIER COVERAGE + TASK/RUN JOINABILITY (read-only instrument).
//
// ── WHAT IT ANSWERS ─────────────────────────────────────────────────────────────────────────────
// For real accepted tasks on this workspace, which lifecycle STAGES are visible in an authoritative
// production carrier, how many records cover a named observation window, what are the duration
// readings (P50/P90/P95) where a duration is actually present, and which stages CANNOT be joined to
// a task or a run. The six stages are:
//
//   queue-ready          queue → ready-to-dispatch      .quay/task-status-events.jsonl
//   worker-session       worker session (attempt)       .quay/worker-outcome.jsonl
//   suite-admission-wait suite admission / slot wait    .quay/fan-in-step-trace.jsonl (suite-admission)
//   suite                full suite run                 .quay/verification-round.jsonl
//   fan-in               merge/delta/typecheck/suite    .quay/fan-in-step-trace.jsonl
//   landing              push to develop                .quay/fan-in-push-lag.jsonl
//
// ── THE ONE INVARIANT THIS TASK EXISTS FOR (hard rules 3 / 3b / 4 / 4c) ────────────────────────
// A stage that is MISSING, RETENTION-TRUNCATED, or NOT-JOINABLE is reported as an explicit
// `not-evaluated` state with a named cause and a NULL reading. It is NEVER reported as 0, and a
// missing carrier is never folded into a pass. An empty sample answers `null`, never `0` — an
// absent measurement and a measured zero MUST be distinguishable in the output.
//
// ── PROVENANCE AND REPRODUCIBILITY ─────────────────────────────────────────────────────────────
// The live carriers live under `.quay/` (gitignored, rotated). `--measure` therefore freezes the
// real records the readings are computed from INTO the committed artifact
// (`docs/analysis/goal925-stage-carrier-coverage.json`), together with each carrier's observed
// first/last instant and a per-stage selection rule. `--check` re-derives every stage summary from
// those frozen records — never from the summary numbers — so the artifact cannot drift from its
// own carriers, and the reading is reproducible in a fresh worktree where `.quay/` is absent.
// The frozen records are real carrier rows (projected to the fields used), not synthetic fixtures:
// the provenance block names the carrier, the window and the extraction selection.
//
// ── GOAL-918 LEADS ARE RE-DERIVED, NEVER ACCEPTED ─────────────────────────────────────────────
// The GOAL-918 facet artifacts are leads only. This check re-derives the lead's metric from the
// frozen authoritative records (same selection the lead declares) and compares:
//   reproduced     the lead's value equals the re-derivation on the lead's own window
//   stale-snapshot the lead's window was still open when the lead was generated (append-only
//                  carrier grew afterwards) — recorded, never accepted as a live reading
//   diverged       the re-derivation disagrees for a reason other than an open window
//   not-evaluated  the lead's window is not covered by the frozen records
// At least one lead MUST be `reproduced`; a lead with no re-derivation is a violation.
//
// ── NEGATIVE ARMS (run in memory every `--check`) ──────────────────────────────────────────────
//   1 missing input        delete a stage's records   ⇒ state=not-evaluated, every reading null
//   2 duplicate record     clone a record             ⇒ duplicate count +1
//   3 overlapping records  inject an overlap          ⇒ overlap count +1
//   4 retention boundary   window starts before the carrier's first record ⇒ coversStart=false,
//                          the uncovered head is reported not-evaluated (never counted as zero)
//   5 stale lead           the lead whose day was still open must NOT classify `reproduced`
// A silent mutation of any detector fails the arm and `--check` exits 1.
//
// ── EXIT CODES (four-valued, hard rule 3) ──────────────────────────────────────────────────────
//   0  every invariant holds, every stage summary re-derives, every negative arm fires, and at
//      least one stage is measured over full carrier coverage of the named window
//   1  violation (named, one line each; includes a negative arm that did NOT fire)
//   3  not evaluated — the committed artifact is absent/unreadable (an absent artifact is NOT a
//      pass) or the task store needed for the complexity strata is unreadable
//
// ── WHAT THIS CHECK CANNOT CATCH ───────────────────────────────────────────────────────────────
// It cannot prove that the frozen records were extracted from the live carrier without tampering
// (records are committed, and a fresh worktree has no `.quay/` to diff against); provenance is a
// human-audited claim recorded in `sources[]`. It also cannot attribute causation between stages:
// the output is association (counts, coverage, joins, durations), never a causal claim.
//
// ── USAGE ──────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal925-stage-coverage.mjs --check [--root <repo>] [--json]
//   node scripts/analysis/goal925-stage-coverage.mjs --measure --main-root <workspace> \
//        [--root <repo>] [--out <path>]
//   node scripts/analysis/goal925-stage-coverage.mjs --selfcheck [--root <repo>]
//       `--measure` reads `.quay/` from <workspace> (the live checkout) and writes the artifact.
//       `--check` reads only committed files and writes nothing. `--selfcheck` runs just the
//       negative arms against the committed artifact's frozen records.
//
// ⛔ STRUCTURAL SANDBOX: `--check` / `--selfcheck` write nothing and change no production config,
//    threshold, task or driver state. `--measure` writes only the named artifact path.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

export const SCHEMA = "quay.goal925-stage-carrier-coverage";
export const SCHEMA_VERSION = 1;
export const ARTIFACT_REL = "docs/analysis/goal925-stage-carrier-coverage.json";
export const LEAD_ARTIFACT_REL = "docs/analysis/goal918-fanin-longitudinal.json";

/** The named observation window: the intersection of every stage carrier's observed span. */
export const WINDOW = Object.freeze({
  start: "2026-12-19T16:18:19.120Z",
  end: "2026-12-20T16:05:14.989Z",
  hours: 23.779130277777778,
  timezone: "UTC",
  utc8: { start: "2026-12-20T00:18:19.120+08:00", end: "2026-12-21T00:05:14.989+08:00" },
  why:
    "start = the verification-round carrier's first record; end = the worker-outcome carrier's last record; " +
    "every other stage carrier was observed before the start and after the end, so all six stages are " +
    "measured on one fully covered window instead of six different spans each counted as if it were the same one",
});

/** Stage order is part of the report contract. */
export const STAGES = Object.freeze([
  "queue-ready",
  "worker-session",
  "suite-admission-wait",
  "suite",
  "fan-in",
  "landing",
]);

/**
 * Stage definitions fixed BEFORE any reading: carrier, selection, task/run key, sample field.
 * `sample:null` means the stage has a record count but no per-stage duration in its carrier.
 */
export const STAGE_DEFS = Object.freeze({
  "queue-ready": {
    carrier: ".quay/task-status-events.jsonl",
    selection: "events with to=='ready' whose at|ts lies in the window",
    taskKey: "taskId",
    runKey: null,
    sample: null,
    sampleName: "queue transition instant",
    durationCause:
      "task-status-events records the ready transition instant, not the queue-entry→dispatch interval; " +
      "no per-task dispatch instant exists in this carrier, so a duration is NOT-EVALUATED (not zero)",
  },
  "worker-session": {
    carrier: ".quay/worker-outcome.jsonl",
    selection: "attempts whose ended_at|ts lies in the window",
    taskKey: "task",
    runKey: "runId",
    sample: "wallClockMs",
    sampleName: "worker attempt wall wallClockMs",
  },
  "suite-admission-wait": {
    carrier: ".quay/fan-in-step-trace.jsonl",
    selection: "step-end rows with step=='suite-admission' and a numeric waited_ms in the window",
    taskKey: "task",
    runKey: "runId",
    sample: "waitedMs",
    sampleName: "slot admission waited_ms",
  },
  suite: {
    carrier: ".quay/verification-round.jsonl",
    selection: "rounds whose startedAt lies in the window",
    taskKey: "taskId",
    runKey: "runId",
    sample: "durationMs",
    sampleName: "full suite durationMs",
  },
  "fan-in": {
    carrier: ".quay/fan-in-step-trace.jsonl",
    selection: "every step record in the window, grouped by task+runId into one fan-in run",
    taskKey: "task",
    runKey: "runId",
    sample: "runDurationMs",
    sampleName: "fan-in run span (last step ts − first step ts)",
  },
  landing: {
    carrier: ".quay/fan-in-push-lag.jsonl",
    selection: "push-lag events in the window",
    taskKey: null,
    runKey: null,
    sample: "lagMs",
    sampleName: "develop push lagMs",
    taskJoinCause:
      "fan-in-push-lag records a BRANCH-level push (branch/remote/ahead), not a task or run id; " +
      "landing cannot be joined to a task/run without a carrier that does not exist — reported NOT-EVALUATED, not zero",
  },
});

export const COMPLEXITY_BUCKETS = Object.freeze(["1-3", "4-8", ">8", "missing", "unreadable"]);

// ── small helpers ─────────────────────────────────────────────────────────────────────────────
const DAY_MS = 24 * 3600 * 1000;

export function round(x, dp = 6) {
  if (typeof x !== "number" || !Number.isFinite(x)) return x;
  const f = 10 ** dp;
  return Math.round(x * f) / f;
}

/** Nearest-rank percentile: index = ceil(p/100*n)−1 clamped. Empty ⇒ null, never 0. */
export function nearestRank(xs, p) {
  const vals = xs.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
  if (!vals.length) return null;
  const i = Math.max(0, Math.min(vals.length - 1, Math.ceil((p / 100) * vals.length) - 1));
  return vals[i];
}

export function quantiles(xs) {
  const vals = xs.filter((x) => typeof x === "number" && Number.isFinite(x));
  if (!vals.length) return { n: 0, p50: null, p90: null, p95: null };
  return {
    n: vals.length,
    p50: nearestRank(vals, 50),
    p90: nearestRank(vals, 90),
    p95: nearestRank(vals, 95),
  };
}

function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
}

function sha256(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}

function readJsonl(p) {
  let text;
  try {
    text = fs.readFileSync(p, "utf8");
  } catch {
    return null;
  }
  const out = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      /* a malformed line is skipped, not treated as a valid record */
    }
  }
  return out;
}

function primaryTs(o) {
  return o.ts ?? o.at ?? o.recordedAt ?? o.startedAt ?? o.ended_at ?? null;
}

function inWindow(ts, window) {
  if (!ts) return false;
  const t = Date.parse(ts);
  const a = Date.parse(window.start);
  const b = Date.parse(window.end);
  return Number.isFinite(t) && t >= a && t <= b;
}

/** Count declared `## Touches` entries in a task file. Returns a bucket or an explicit absence. */
export function complexityBucketOf(tasksDir, taskId) {
  if (!tasksDir || !taskId) return "missing";
  const p = path.join(tasksDir, `${taskId}.md`);
  let text;
  try {
    text = fs.readFileSync(p, "utf8");
  } catch {
    return "missing";
  }
  const lines = text.split("\n");
  const hi = lines.findIndex((l) => /^## Touches\s*$/.test(l));
  if (hi < 0) return "unreadable";
  let count = 0;
  for (let i = hi + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) break;
    if (/^\s*-\s+\S/.test(lines[i])) count += 1;
  }
  if (count >= 1 && count <= 3) return "1-3";
  if (count >= 4 && count <= 8) return "4-8";
  if (count > 8) return ">8";
  return "0";
}

function joinBlock(records, taskKey, runKey) {
  const withTask = taskKey ? records.filter((r) => !!r[taskKey]).length : 0;
  const withRun = runKey ? records.filter((r) => !!r[runKey]).length : 0;
  return {
    taskKey,
    runKey,
    withTask,
    withRun,
    withoutTask: taskKey ? records.length - withTask : records.length,
    withoutRun: runKey ? records.length - withRun : records.length,
    toTask: !!taskKey && withTask > 0,
    toRun: !!runKey && withRun > 0,
  };
}

/** Count exact duplicate records by a stage-specific canonical key. */
function duplicateCount(records, keyOf) {
  const keys = records.map((r) => keyOf(r));
  return records.length - new Set(keys).size;
}

/** Count overlapping [start,end) intervals sharing a group key. Zero-length intervals never overlap. */
function overlapCount(records, endOf) {
  const groups = new Map();
  for (const r of records) {
    const s = Date.parse(r.__start);
    const e = Number.isFinite(endOf(r)) ? endOf(r) : s;
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) continue;
    const g = r.__group ?? "";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push([s, e]);
  }
  let overlaps = 0;
  for (const iv of groups.values()) {
    iv.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < iv.length; i++) if (iv[i][0] < iv[i - 1][1]) overlaps += 1;
  }
  return overlaps;
}

// ── stage evaluation (pure: records + context in, summary out) ────────────────────────────────
function emptyStage(stage, def, window, cause) {
  return {
    stage,
    carrier: def.carrier,
    state: "not-evaluated",
    n: 0,
    reading: { state: "not-evaluated", n: 0, p50: null, p90: null, p95: null, unit: null },
    coverage: {
      carrier: def.carrier,
      firstRecordAt: null,
      lastRecordAt: null,
      coversStart: false,
      coversEnd: false,
      missingHeadMs: null,
      missingTailMs: null,
      state: "unknown",
    },
    join: { taskKey: def.taskKey, runKey: def.runKey, withTask: 0, withRun: 0, withoutTask: 0, withoutRun: 0, toTask: false, toRun: false },
    duplicates: 0,
    overlaps: 0,
    exclusions: [],
    byComplexity: Object.fromEntries(COMPLEXITY_BUCKETS.map((b) => [b, { n: 0, p50: null, p90: null, p95: null, state: "not-evaluated" }])),
    notEvaluated: cause ? [{ reading: "all", reason: cause }] : [],
  };
}

/**
 * Evaluate one stage from its frozen records. Pure function: no clock, no live carrier. The
 * negative arms call THIS same function on mutated inputs — so a detector that silently stops
 * firing fails the arm.
 */
export function evaluateStage(stage, records, ctx) {
  const def = STAGE_DEFS[stage];
  const window = ctx.window ?? WINDOW;
  const src = (ctx.sources && ctx.sources[stage]) || {};
  if (!Array.isArray(records)) return emptyStage(stage, def, window, `no frozen records for ${stage}`);

  const out = emptyStage(stage, def, window, null);
  out.coverage = {
    carrier: def.carrier,
    firstRecordAt: src.firstRecordAt ?? null,
    lastRecordAt: src.lastRecordAt ?? null,
    coversStart: !!src.firstRecordAt && Date.parse(src.firstRecordAt) <= Date.parse(window.start),
    coversEnd: !!src.lastRecordAt && Date.parse(src.lastRecordAt) >= Date.parse(window.end),
    missingHeadMs:
      src.firstRecordAt ? Math.max(0, Date.parse(src.firstRecordAt) - Date.parse(window.start)) : null,
    missingTailMs:
      src.lastRecordAt ? Math.max(0, Date.parse(window.end) - Date.parse(src.lastRecordAt)) : null,
    state: "unknown",
  };
  out.coverage.state =
    out.coverage.coversStart && out.coverage.coversEnd
      ? "full"
      : out.coverage.firstRecordAt && out.coverage.lastRecordAt
        ? "partial"
        : "unknown";

  if (!out.coverage.coversStart) {
    out.notEvaluated.push({
      reading: "head",
      reason: `window start ${window.start} precedes the carrier's first observed record ${src.firstRecordAt ?? "(unknown)"}; the uncovered head is retention, not zero`,
    });
  }
  if (!out.coverage.coversEnd) {
    out.notEvaluated.push({
      reading: "tail",
      reason: `window end ${window.end} follows the carrier's last observed record ${src.lastRecordAt ?? "(unknown)"}; the uncovered tail is retention, not zero`,
    });
  }

  // Stage-specific projections of the frozen records into a measurement sample.
  let samples = [];
  let join = joinBlock(records.map(() => ({})), def.taskKey, def.runKey);
  let taskIdOf = () => null;
  let duplicateKey = () => "";
  let overlapRecords = [];
  let overlapEnd = () => NaN;

  if (stage === "queue-ready") {
    const valid = records.filter((r) => r && typeof r.taskId === "string" && r.taskId.length);
    out.exclusions.push(
      ...records
        .filter((r) => !(r && typeof r.taskId === "string" && r.taskId.length))
        .map(() => "record without a taskId (cannot be joined to a task)"),
    );
    join = joinBlock(valid, def.taskKey, def.runKey);
    taskIdOf = (r) => r.taskId;
    duplicateKey = (r) => `${r.taskId}|${r.ts}|${r.to}`;
    out.n = valid.length;
    out.reading = {
      state: "not-evaluated",
      n: 0,
      p50: null,
      p90: null,
      p95: null,
      unit: null,
      why: def.durationCause,
    };
    out.notEvaluated.push({ reading: "duration", reason: def.durationCause });
  } else if (stage === "worker-session") {
    const valid = records.filter((r) => r && typeof r.wallClockMs === "number" && Number.isFinite(r.wallClockMs));
    out.exclusions.push(
      ...records
        .filter((r) => !(r && typeof r.wallClockMs === "number" && Number.isFinite(r.wallClockMs)))
        .map(() => "attempt without a numeric wallClockMs"),
    );
    join = joinBlock(valid, def.taskKey, def.runKey);
    samples = valid.map((r) => r.wallClockMs);
    taskIdOf = (r) => r.task;
    duplicateKey = (r) => `${r.task}|${r.runId}|${r.startedAt}`;
    overlapRecords = valid.map((r) => ({ __start: r.startedAt, __group: `${r.task}|${r.runId}`, r }));
    overlapEnd = (x) => Date.parse(x.r.endedAt);
  } else if (stage === "suite-admission-wait") {
    const valid = records.filter((r) => r && typeof r.waitedMs === "number" && Number.isFinite(r.waitedMs));
    out.exclusions.push(
      ...records
        .filter((r) => !(r && typeof r.waitedMs === "number" && Number.isFinite(r.waitedMs)))
        .map(() => "suite-admission step without a numeric waited_ms"),
    );
    join = joinBlock(valid, def.taskKey, def.runKey);
    samples = valid.map((r) => r.waitedMs);
    taskIdOf = (r) => r.task;
    duplicateKey = (r) => `${r.task}|${r.runId}|${r.ts}|${r.slot ?? ""}`;
    // A step-end row's ts is the END of the admission step, so its waiting interval is
    // [ts − waitedMs, ts]. Reading it as [ts, ts + waitedMs] would turn two sequential admissions
    // into a false overlap.
    overlapRecords = valid.map((r) => ({
      __start: new Date(Date.parse(r.ts) - r.waitedMs).toISOString(),
      __group: `${r.task}|${r.runId}`,
      r,
    }));
    overlapEnd = (x) => Date.parse(x.r.ts);
  } else if (stage === "suite") {
    const valid = records.filter((r) => r && typeof r.durationMs === "number" && Number.isFinite(r.durationMs));
    out.exclusions.push(
      ...records
        .filter((r) => !(r && typeof r.durationMs === "number" && Number.isFinite(r.durationMs)))
        .map(() => "round without a numeric durationMs"),
    );
    join = joinBlock(valid, def.taskKey, def.runKey);
    samples = valid.map((r) => r.durationMs);
    taskIdOf = (r) => r.taskId;
    duplicateKey = (r) => `${r.taskId}|${r.runId}|${r.startedAt}`;
    overlapRecords = valid.map((r) => ({ __start: r.startedAt, __group: r.taskId, r }));
    overlapEnd = (x) => Date.parse(x.r.startedAt) + x.r.durationMs;
  } else if (stage === "fan-in") {
    const valid = records.filter((r) => r && typeof r.task === "string" && r.task && typeof r.runId === "string" && r.runId);
    out.exclusions.push(
      ...records
        .filter((r) => !(r && typeof r.task === "string" && r.task && typeof r.runId === "string" && r.runId))
        .map(() => "step record without task+runId"),
    );
    join = joinBlock(records, def.taskKey, def.runKey);
    const runs = new Map();
    for (const r of valid) {
      const key = `${r.task}|${r.runId}`;
      let run = runs.get(key);
      if (!run) {
        run = { task: r.task, runId: r.runId, first: r.ts, last: r.ts, begins: 0, ends: 0 };
        runs.set(key, run);
      }
      if (Date.parse(r.ts) < Date.parse(run.first)) run.first = r.ts;
      if (Date.parse(r.ts) > Date.parse(run.last)) run.last = r.ts;
      if (r.event === "step-begin") run.begins += 1;
      if (r.event === "step-end") run.ends += 1;
    }
    const complete = [...runs.values()].filter((x) => x.begins > 0 && x.ends > 0);
    for (const x of [...runs.values()]) {
      if (x.begins === 0 || x.ends === 0) out.exclusions.push(`fan-in run ${x.task}|${x.runId} has no matching step-begin/step-end`);
    }
    samples = complete.map((x) => Math.max(0, Date.parse(x.last) - Date.parse(x.first)));
    taskIdOf = (r) => r.task;
    duplicateKey = (r) => `${r.task}|${r.runId}|${r.ts}|${r.event}|${r.step}`;
    overlapRecords = complete.map((x) => ({ __start: x.first, __group: x.task, r: x }));
    overlapEnd = (o) => Date.parse(o.r.last);
    out.runs = runs.size;
    out.completeRuns = complete.length;
  } else if (stage === "landing") {
    const measured = records.filter((r) => r && typeof r.lagMs === "number" && Number.isFinite(r.lagMs));
    out.exclusions.push(
      ...records
        .filter((r) => !(r && typeof r.lagMs === "number" && Number.isFinite(r.lagMs)))
        .map(() => "push-lag event without a numeric lagMs"),
    );
    const pushed = measured.filter((r) => r.verdict === "pushed");
    samples = measured.map((r) => r.lagMs);
    out.n = measured.length;
    taskIdOf = () => null;
    duplicateKey = (r) => `${r.ts}|${r.branch}|${r.verdict}`;
    out.verdicts = records.reduce((a, r) => {
      const k = r && r.verdict ? r.verdict : "unreadable";
      a[k] = (a[k] || 0) + 1;
      return a;
    }, {});
    out.pushed = pushed.length;
    out.notEvaluated.push({ reading: "task-join", reason: def.taskJoinCause });
    join = { taskKey: null, runKey: null, withTask: 0, withRun: 0, withoutTask: records.length, withoutRun: records.length, toTask: false, toRun: false };
  } else {
    return emptyStage(stage, def, window, `unknown stage ${stage}`);
  }

  if (stage !== "queue-ready" && stage !== "landing") out.n = samples.length;
  out.join = join;
  out.samples = samples.length;

  const q = quantiles(samples);
  if (stage === "queue-ready") {
    // Count is measured; the duration is not.
    out.state = out.coverage.coversStart && out.coverage.coversEnd ? "measured-count" : "not-evaluated";
  } else {
    out.reading = {
      state: q.n > 0 ? (out.coverage.state === "full" ? "measured" : "measured-partial") : "not-evaluated",
      n: q.n,
      p50: q.p50,
      p90: q.p90,
      p95: q.p95,
      unit: "ms",
      sample: def.sample,
      sampleName: def.sampleName,
    };
    out.state = out.reading.state;
    if (q.n === 0) {
      out.notEvaluated.push({ reading: "duration", reason: `no numeric ${def.sample} sample in the window` });
      out.reading = { ...out.reading, p50: null, p90: null, p95: null };
    }
  }

  out.duplicates = duplicateCount(records, duplicateKey);
  out.overlaps = overlapCount(overlapRecords, overlapEnd);

  // Per-complexity strata: measured only where a task join exists.
  const buckets = Object.fromEntries(
    COMPLEXITY_BUCKETS.map((b) => [b, { n: 0, p50: null, p90: null, p95: null, state: "not-evaluated" }]),
  );
  const hasTaskJoin = !!def.taskKey;
  if (hasTaskJoin) {
    const bucketOf = (taskId) => (ctx.complexity && Object.prototype.hasOwnProperty.call(ctx.complexity, taskId) ? ctx.complexity[taskId] : "missing");
    const grouped = new Map(COMPLEXITY_BUCKETS.map((b) => [b, []]));
    let unreadableTasks = 0;
    for (const rec of stage === "fan-in" ? [] : records) {
      const id = taskIdOf(rec);
      const bucket = bucketOf(id);
      if (bucket === "unreadable" || bucket === "missing") unreadableTasks += 1;
      if (stage === "queue-ready") grouped.get(bucket).push(1);
      else if (typeof rec[def.sample] === "number" && Number.isFinite(rec[def.sample])) grouped.get(bucket).push(rec[def.sample]);
    }
    if (stage === "fan-in") {
      // Re-walk the grouped runs so fan-in strata are per RUN, not per step.
      const runById = new Map();
      for (const r of records) {
        if (!r || !r.task || !r.runId) continue;
        const k = `${r.task}|${r.runId}`;
        let x = runById.get(k);
        if (!x) {
          x = { task: r.task, first: r.ts, last: r.ts, begins: 0, ends: 0 };
          runById.set(k, x);
        }
        if (Date.parse(r.ts) < Date.parse(x.first)) x.first = r.ts;
        if (Date.parse(r.ts) > Date.parse(x.last)) x.last = r.ts;
        if (r.event === "step-begin") x.begins += 1;
        if (r.event === "step-end") x.ends += 1;
      }
      for (const x of runById.values()) {
        if (x.begins === 0 || x.ends === 0) continue;
        const bucket = bucketOf(x.task);
        grouped.get(bucket).push(Math.max(0, Date.parse(x.last) - Date.parse(x.first)));
      }
    }
    for (const b of COMPLEXITY_BUCKETS) {
      const vals = grouped.get(b);
      const bq = quantiles(vals);
      buckets[b] =
        vals.length === 0
          ? { n: 0, p50: null, p90: null, p95: null, state: "not-evaluated", why: "no records in this stratum" }
          : stage === "queue-ready"
            ? { n: vals.length, p50: null, p90: null, p95: null, state: "count-only", why: "a ready transition has no duration in this carrier" }
            : { n: bq.n, p50: bq.p50, p90: bq.p90, p95: bq.p95, state: "measured" };
    }
    if (unreadableTasks) {
      out.notEvaluated.push({
        reading: "complexity",
        reason: `${unreadableTasks} record(s) name a task whose ## Touches could not be read; those strata are missing, not zero`,
      });
    }
  } else {
    for (const b of COMPLEXITY_BUCKETS) {
      buckets[b] = { n: 0, p50: null, p90: null, p95: null, state: "not-evaluated", why: "no task join in this carrier" };
    }
  }
  out.byComplexity = buckets;

  // A stage with no records at all must never look measured.
  if (!records.length) {
    out.state = "not-evaluated";
    out.n = 0;
    out.reading = { state: "not-evaluated", n: 0, p50: null, p90: null, p95: null, unit: null };
    out.notEvaluated.push({ reading: "all", reason: `no frozen records for ${stage}` });
  } else if (out.reading && out.reading.state === "not-evaluated" && stage !== "queue-ready") {
    out.state = "not-evaluated";
  }

  return out;
}

// ── measure (live carriers → frozen artifact) ────────────────────────────────────────────────
function carrierSpan(rows) {
  let first = null;
  let last = null;
  for (const r of rows) {
    const t = primaryTs(r);
    if (!t) continue;
    if (!first || Date.parse(t) < Date.parse(first)) first = t;
    if (!last || Date.parse(t) > Date.parse(last)) last = t;
  }
  return { firstRecordAt: first, lastRecordAt: last };
}

function projectUnique(records) {
  const seen = new Set();
  const out = [];
  for (const r of records) {
    const key = stableStringify(r);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

export function measure({ mainRoot, root, outPath }) {
  const quay = path.join(mainRoot, ".quay");
  const load = (name) => {
    const rows = readJsonl(path.join(quay, name));
    if (rows === null) throw Object.assign(new Error(`carrier unreadable: ${path.join(quay, name)}`), { code: "NOT_EVALUATED" });
    return rows;
  };

  const status = load("task-status-events.jsonl");
  const outcome = load("worker-outcome.jsonl");
  const step = load("fan-in-step-trace.jsonl");
  const rounds = load("verification-round.jsonl");
  const pushLag = load("fan-in-push-lag.jsonl");

  const pick = (rows, sel) => rows.filter((r) => inWindow(primaryTs(r), WINDOW) && sel(r));

  const records = {};
  records["queue-ready"] = pick(status, (r) => r.to === "ready").map((r) => ({
    taskId: r.taskId,
    ts: r.at ?? r.ts,
    from: r.from ?? null,
    to: r.to,
    kind: r.kind ?? null,
  }));

  records["worker-session"] = pick(outcome, () => true).map((r) => ({
    task: r.task,
    runId: r.run_id ?? null,
    startedAt: r.started_at ?? null,
    endedAt: r.ended_at ?? r.ts ?? null,
    wallClockMs: typeof r.wall_clock_ms === "number" ? r.wall_clock_ms : null,
    finalState: r.final_state ?? null,
  }));

  records["suite-admission-wait"] = pick(step, (r) => r.event === "step-end" && r.step === "suite-admission").map((r) => ({
    task: r.task ?? null,
    runId: r.runId ?? null,
    ts: r.ts,
    waitedMs: typeof r.waited_ms === "number" ? r.waited_ms : null,
    durationMs: typeof r.durationMs === "number" ? r.durationMs : null,
    source: r.source ?? null,
    slot: r.slot ?? null,
  }));

  records.suite = pick(rounds, () => true).map((r) => ({
    taskId: r.taskId ?? null,
    runId: r.runId ?? null,
    startedAt: r.startedAt ?? r.ts ?? null,
    durationMs: typeof r.durationMs === "number" ? r.durationMs : null,
    state: r.state ?? null,
    laneCount: r.laneCount ?? null,
    pass: r.pass ?? null,
    fail: r.fail ?? null,
  }));

  records["fan-in"] = pick(step, () => true).map((r) => ({
    task: r.task ?? null,
    runId: r.runId ?? null,
    ts: r.ts,
    event: r.event ?? null,
    step: r.step ?? null,
    exit: r.exit ?? null,
    ok: typeof r.ok === "boolean" ? r.ok : null,
    durationMs: typeof r.durationMs === "number" ? r.durationMs : null,
  }));

  records.landing = pick(pushLag, () => true).map((r) => ({
    ts: r.ts,
    event: r.event ?? null,
    verdict: r.verdict ?? null,
    branch: r.branch ?? null,
    remote: r.remote ?? null,
    ahead: r.ahead ?? null,
    behind: r.behind ?? null,
    lagMs: typeof r.lagMs === "number" ? r.lagMs : null,
    thresholdMs: r.thresholdMs ?? null,
  }));

  const sources = {};
  const carrierRows = {
    "queue-ready": status,
    "worker-session": outcome,
    "suite-admission-wait": step,
    suite: rounds,
    "fan-in": step,
    landing: pushLag,
  };
  for (const stage of STAGES) {
    const span = carrierSpan(carrierRows[stage]);
    const carrierPath = path.join(quay, path.basename(STAGE_DEFS[stage].carrier));
    let carrierBytes = null;
    let carrierSha256 = null;
    try {
      const buf = fs.readFileSync(carrierPath);
      carrierBytes = buf.length;
      carrierSha256 = crypto.createHash("sha256").update(buf).digest("hex");
    } catch {
      /* provenance is best-effort; the required fields below are not */
    }
    sources[stage] = {
      carrier: STAGE_DEFS[stage].carrier,
      selection: STAGE_DEFS[stage].selection,
      recordCountInCarrier: carrierRows[stage].length,
      extractedCount: records[stage].length,
      firstRecordAt: span.firstRecordAt,
      lastRecordAt: span.lastRecordAt,
      carrierFile: { path: STAGE_DEFS[stage].carrier, bytes: carrierBytes, sha256AtMeasure: carrierSha256 },
      extractSha256: sha256(stableStringify(records[stage])),
    };
  }

  // GOAL-918 lead extract: suite-end step rows for the three December days the lead reports.
  const LEAD_DAYS = ["2026-12-18", "2026-12-19", "2026-12-20"];
  const leadRecords = step
    .filter(
      (r) =>
        r.event === "step-end" &&
        r.step === "suite-end" &&
        typeof r.durationMs === "number" &&
        LEAD_DAYS.includes(String(r.ts).slice(0, 10)),
    )
    .map((r) => ({ ts: r.ts, task: r.task ?? null, runId: r.runId ?? null, durationMs: r.durationMs }));

  const doc = {
    schema: SCHEMA,
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    generatedBy: "scripts/analysis/goal925-stage-coverage.mjs --measure",
    task: "gap-goal925-stage-carrier-coverage",
    goalAc: "AC-1029",
    window: WINDOW,
    definitions: {
      percentile:
        "nearest-rank, index = ceil(p/100*n)−1 clamped to [0,n−1]; an empty sample answers null, never 0",
      notEvaluated:
        "a stage/reading that is missing, retention-truncated or not joinable is recorded with state='not-evaluated' and a NULL value; it is never folded into a pass or counted as zero",
      duplicate: "an exact duplicate under the stage's canonical key; counted, and every copy is kept in the frozen extract",
      overlap: "two intervals sharing the stage's group key (task, or task+run) whose [start,end) ranges intersect",
      join: "toTask/toRun means the carrier actually carries the key for at least one record; a stage without the key reports toTask/toRun=false, never a guessed join",
      complexity:
        "declared ## Touches entry count in buckets 1-3 / 4-8 / >8, FROZEN per task at measure time in `complexity` so a later edit to tasks/*.md cannot retroactively change this artifact's strata; an absent/unreadable task file is its own bucket and never silently zero",
    },
    sources,
    stages: {},
    records,
    lead918: {
      artifact: LEAD_ARTIFACT_REL,
      metric: "suiteDurationMs",
      selection: "fan-in-step-trace step-end rows with step=='suite-end' and a numeric durationMs, per UTC day",
      days: LEAD_DAYS,
      records: leadRecords,
      extractSha256: sha256(stableStringify(leadRecords)),
    },
  };

  // Freeze the task→complexity bucket map so the committed artifact re-derives on its own.
  const taskIds = new Set();
  const idFields = { "queue-ready": "taskId", "worker-session": "task", "suite-admission-wait": "task", suite: "taskId", "fan-in": "task" };
  for (const [stage, field] of Object.entries(idFields)) {
    for (const r of records[stage]) if (r[field]) taskIds.add(r[field]);
  }
  doc.complexitySource = "tasks/<id>.md ## Touches entry count, frozen at measure time";
  doc.complexity = Object.fromEntries([...taskIds].map((id) => [id, complexityBucketOf(path.join(root, "tasks"), id)]));

  const ctx = { window: WINDOW, sources, complexity: doc.complexity };
  for (const stage of STAGES) doc.stages[stage] = evaluateStage(stage, records[stage], ctx);

  const dest = outPath ?? path.join(root, ARTIFACT_REL);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, `${JSON.stringify(doc, null, 1)}\n`);
  return { doc, dest };
}

// ── lead re-derivation ───────────────────────────────────────────────────────────────────────
export function rederiveLeads(doc, root) {
  const lead = readJson(path.join(root, LEAD_ARTIFACT_REL));
  const rows = doc.lead918?.records ?? [];
  const out = { rows: [], violations: [], reproduced: 0 };
  if (!lead) {
    out.violations.push(`lead artifact unreadable: ${LEAD_ARTIFACT_REL}`);
    return out;
  }
  const daily = lead?.windows?.rolling?.daily;
  if (!Array.isArray(daily)) {
    out.violations.push(`lead artifact has no windows.rolling.daily array: ${LEAD_ARTIFACT_REL}`);
    return out;
  }
  for (const day of doc.lead918?.days ?? []) {
    const leadRow = daily.find((d) => d.dayUtc === day);
    if (!leadRow || !leadRow.suiteDuration) {
      out.violations.push(`lead has no suiteDuration reading for day ${day}`);
      continue;
    }
    const vals = rows.filter((r) => String(r.ts).slice(0, 10) === day).map((r) => r.durationMs);
    const q = quantiles(vals);
    const cls = classifyLead({
      day,
      lead: leadRow.suiteDuration,
      reDerived: q,
      generatedAt: lead.generatedAt,
    });
    if (cls.state === "reproduced") out.reproduced += 1;
    if (cls.state === "diverged") {
      out.violations.push(`lead ${day} suiteDuration DIVERGED from the authoritative records: ${cls.reason}`);
    }
    if (cls.state === "not-evaluated") {
      out.violations.push(`lead ${day} suiteDuration cannot be re-derived (not-evaluated): ${cls.reason}`);
    }
    out.rows.push({
      day,
      lead: { n: leadRow.suiteDuration.n, p50: leadRow.suiteDuration.p50, p95: leadRow.suiteDuration.p95, state: leadRow.suiteDuration.state ?? null },
      reDerived: { n: q.n, p50: q.p50, p95: q.p95 },
      state: cls.state,
      reason: cls.reason,
    });
  }
  if (out.reproduced < 1) {
    out.violations.push("no GOAL-918 lead was reproduced from the frozen authoritative records (a lead may not be accepted without re-derivation)");
  }
  return out;
}

/** Pure classifier for a lead row vs its re-derivation. Used by the check AND the stale-lead arm. */
export function classifyLead({ day, lead, reDerived, generatedAt }) {
  const dayEnd = Date.parse(`${day}T24:00:00.000Z`) || Date.parse(`${day}T00:00:00.000Z`) + DAY_MS;
  const generated = Date.parse(generatedAt ?? "");
  if (!reDerived || reDerived.n === 0) {
    return { state: "not-evaluated", reason: "no frozen record covers this day" };
  }
  if (reDerived.n === lead.n && reDerived.p50 === lead.p50 && reDerived.p95 === lead.p95) {
    return { state: "reproduced", reason: "the same selection re-derives the lead's n and both percentiles exactly" };
  }
  if (Number.isFinite(generated) && generated < dayEnd) {
    return {
      state: "stale-snapshot",
      reason:
        `the lead was generated ${generatedAt} while ${day} was still open; the append-only carrier ` +
        `has since grown (lead n=${lead.n}, re-derived n=${reDerived.n}) — the lead is a snapshot, not a live reading`,
    };
  }
  return {
    state: "diverged",
    reason: `re-derivation disagrees outside an open-window explanation (lead n=${lead.n}/p50=${lead.p50}/p95=${lead.p95}; re-derived n=${reDerived.n}/p50=${reDerived.p50}/p95=${reDerived.p95})`,
  };
}

// ── negative arms (in memory) ────────────────────────────────────────────────────────────────
export function negativeArms(doc) {
  const arms = [];
  const ctx = {
    window: doc.window,
    sources: doc.sources,
    complexity: doc.complexity ?? {},
  };
  const push = (name, ok, detail) => arms.push({ name, ok, detail });

  // 1. missing input: a stage with no records must be not-evaluated with NULL readings.
  {
    const stage = "suite";
    const baseline = evaluateStage(stage, (doc.records?.[stage] ?? []).slice(0, 1), ctx);
    const missing = evaluateStage(stage, [], ctx);
    const nulls = [missing.reading.p50, missing.reading.p90, missing.reading.p95].every((v) => v === null);
    push(
      "missing-input",
      missing.state === "not-evaluated" && missing.n === 0 && nulls && missing.reading.p50 !== 0,
      `state=${missing.state} n=${missing.n} p50=${JSON.stringify(missing.reading.p50)} (baseline n=${baseline.n})`,
    );
  }

  // 2. duplicate record: cloning a record must increment the duplicate count by exactly 1.
  {
    const stage = "suite";
    const recs = doc.records?.[stage] ?? [];
    if (!recs.length) {
      push("duplicate-record", false, "no frozen suite records to mutate");
    } else {
      const base = evaluateStage(stage, recs, ctx);
      const dup = evaluateStage(stage, [...recs, { ...recs[0] }], ctx);
      push(
        "duplicate-record",
        dup.duplicates === base.duplicates + 1,
        `duplicates ${base.duplicates} → ${dup.duplicates} (expected +1)`,
      );
    }
  }

  // 3. overlapping records: injecting an overlap for the same task must increment overlaps by 1.
  {
    const stage = "suite";
    const recs = (doc.records?.[stage] ?? []).filter(
      (r) => r && r.taskId && typeof r.durationMs === "number" && Number.isFinite(Date.parse(r.startedAt)),
    );
    const base = evaluateStage(stage, recs, ctx);
    if (!recs.length) {
      push("overlapping-records", false, "no suite record with a task+interval to overlap");
    } else {
      const src = recs[0];
      const clone = { ...src, runId: `${src.runId ?? "run"}-overlap-arm`, startedAt: new Date(Date.parse(src.startedAt) + 1).toISOString() };
      const overlap = evaluateStage(stage, [...recs, clone], ctx);
      push(
        "overlapping-records",
        overlap.overlaps === base.overlaps + 1,
        `overlaps ${base.overlaps} → ${overlap.overlaps} (expected +1)`,
      );
    }
  }

  // 4. retention boundary: a window starting before the carrier's first record must report the
  //    uncovered head as not-evaluated — never count it as zero / never pass it as measured.
  {
    const stage = "suite";
    const recs = doc.records?.[stage] ?? [];
    const src = doc.sources?.[stage] ?? {};
    if (!src.firstRecordAt || !recs.length) {
      push("retention-boundary", false, "no carrier first-record to construct a retention boundary");
    } else {
      const shifted = {
        ...doc.window,
        start: new Date(Date.parse(src.firstRecordAt) - 6 * 3600 * 1000).toISOString(),
      };
      const evaluated = evaluateStage(stage, recs, { ...ctx, window: shifted });
      const head = evaluated.notEvaluated.some((n) => n.reading === "head");
      const zeros = [evaluated.reading.p50, evaluated.reading.p90, evaluated.reading.p95].some((v) => v === 0);
      push(
        "retention-boundary",
        evaluated.coverage.coversStart === false && head && !zeros,
        `coversStart=${evaluated.coverage.coversStart} headReason=${head} zeros=${zeros} missingHeadMs=${evaluated.coverage.missingHeadMs}`,
      );
    }
  }

  // 5. retention boundary (tail): a window ending after the carrier's last record must report the
  //    uncovered tail, not silently treat it as measured.
  {
    const stage = "suite";
    const recs = doc.records?.[stage] ?? [];
    const src = doc.sources?.[stage] ?? {};
    if (!src.lastRecordAt || !recs.length) {
      push("retention-tail", false, "no carrier last-record to construct a tail boundary");
    } else {
      const shifted = {
        ...doc.window,
        end: new Date(Date.parse(src.lastRecordAt) + 6 * 3600 * 1000).toISOString(),
      };
      const evaluated = evaluateStage(stage, recs, { ...ctx, window: shifted });
      const tail = evaluated.notEvaluated.some((n) => n.reading === "tail");
      push(
        "retention-tail",
        evaluated.coverage.coversEnd === false && tail && evaluated.coverage.missingTailMs === 21600000,
        `coversEnd=${evaluated.coverage.coversEnd} tailReason=${tail} missingTailMs=${evaluated.coverage.missingTailMs}`,
      );
    }
  }

  // 6. stale lead: an open-window lead must classify `stale-snapshot`, not `reproduced`; a matching
  //    lead must classify `reproduced`. Built in memory, so the arm does not depend on the external
  //    lead artifact happening to be stale today.
  {
    const day = doc.lead918?.days?.[0] ?? null;
    const leadRow = (doc.__leadRederivation?.rows ?? []).find((r) => r.day === day);
    if (!day || !leadRow || !leadRow.reDerived || leadRow.reDerived.n < 2) {
      push("stale-lead", false, "no re-derived lead row with at least 2 samples to classify");
    } else {
      const reDerived = leadRow.reDerived;
      const openLead = { n: Math.max(1, Math.floor(reDerived.n / 2)), p50: null, p95: null };
      const stale = classifyLead({ day, lead: openLead, reDerived, generatedAt: `${day}T12:00:00.000Z` });
      const same = classifyLead({ day, lead: reDerived, reDerived, generatedAt: `${day}T12:00:00.000Z` });
      push(
        "stale-lead",
        stale.state === "stale-snapshot" && same.state === "reproduced",
        `open-window=${stale.state} matching=${same.state}`,
      );
    }
  }

  return arms;
}

// ── check (committed artifact → re-derive → invariants) ─────────────────────────────────────
export function check(root) {
  const doc = readJson(path.join(root, ARTIFACT_REL));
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
  if (doc.schemaVersion !== SCHEMA_VERSION) violations.push(`schemaVersion is ${JSON.stringify(doc.schemaVersion)}, expected ${SCHEMA_VERSION}`);
  if (doc.window?.start !== WINDOW.start || doc.window?.end !== WINDOW.end) {
    violations.push(`window is ${doc.window?.start}..${doc.window?.end}, expected the named window ${WINDOW.start}..${WINDOW.end}`);
  }

  const complexity = doc.complexity && typeof doc.complexity === "object" ? doc.complexity : null;
  if (!complexity) {
    violations.push("artifact has no frozen `complexity` task→bucket map; the per-complexity strata cannot be re-derived");
  }
  const ctx = { window: doc.window ?? WINDOW, sources: doc.sources ?? {}, complexity: complexity ?? {} };

  if (!doc.records || typeof doc.records !== "object") violations.push("artifact has no records object to re-derive from");
  if (!doc.sources || typeof doc.sources !== "object") violations.push("artifact has no sources provenance object");

  for (const stage of STAGES) {
    if (!doc.stages || !doc.stages[stage]) {
      violations.push(`stages.${stage} is missing`);
    }
    if (!doc.records || !Array.isArray(doc.records[stage])) {
      violations.push(`records.${stage} is missing (a stage with no frozen records cannot be re-derived)`);
      continue;
    }
    if (!doc.sources || !doc.sources[stage]) {
      violations.push(`sources.${stage} is missing (no carrier provenance)`);
    }
  }

  // Re-derive every stage summary from the frozen records and require exact equality.
  for (const stage of STAGES) {
    if (!doc.records?.[stage] || !doc.stages?.[stage]) continue;
    const recomputed = evaluateStage(stage, doc.records[stage], ctx);
    if (stableStringify(recomputed) !== stableStringify(doc.stages[stage])) {
      violations.push(`stages.${stage} does not re-derive from records.${stage} (summary drifted from its carrier records)`);
    }
    const src = doc.sources?.[stage] ?? {};
    if (!src.carrier) violations.push(`sources.${stage}.carrier is empty`);
    if (typeof src.firstRecordAt !== "string" || typeof src.lastRecordAt !== "string") {
      violations.push(`sources.${stage} lacks a parseable first/last record instant`);
    }
    if (src.extractedCount !== doc.records[stage].length) {
      violations.push(`sources.${stage}.extractedCount=${src.extractedCount} ≠ records.${stage}.length=${doc.records[stage].length}`);
    }
  }

  // NOT-EVALUATED invariant: every non-measured reading is null, never 0; every empty stage has a cause.
  for (const stage of STAGES) {
    const s = doc.stages?.[stage];
    if (!s) continue;
    const r = s.reading ?? {};
    if (r.state !== "measured" && r.state !== "measured-partial" && r.state !== "not-evaluated") {
      violations.push(`stages.${stage}.reading.state=${JSON.stringify(r.state)} is not a known state`);
    }
    if (r.state === "not-evaluated") {
      for (const k of ["p50", "p90", "p95"]) {
        if (r[k] !== null) violations.push(`stages.${stage}.reading.${k}=${JSON.stringify(r[k])} must be null when not-evaluated (never 0)`);
      }
    }
    if (s.n === 0 && s.state !== "not-evaluated" && s.state !== "measured-count") {
      violations.push(`stages.${stage} has n=0 but state=${JSON.stringify(s.state)} (an empty sample must be not-evaluated)`);
    }
    if (!s.notEvaluated?.length && s.state === "not-evaluated") {
      violations.push(`stages.${stage} is not-evaluated with no named cause`);
    }
    for (const [b, v] of Object.entries(s.byComplexity ?? {})) {
      for (const k of ["p50", "p90", "p95"]) {
        if (v.state === "not-evaluated" && v[k] !== null) {
          violations.push(`stages.${stage}.byComplexity.${b}.${k} must be null when not-evaluated`);
        }
      }
    }
  }

  // Coverage must be a statement about the carrier, not a promise.
  for (const stage of STAGES) {
    const s = doc.stages?.[stage];
    const src = doc.sources?.[stage];
    if (!s || !src || !src.firstRecordAt) continue;
    const expectStart = Date.parse(src.firstRecordAt) <= Date.parse(doc.window.start);
    const expectEnd = Date.parse(src.lastRecordAt) >= Date.parse(doc.window.end);
    if (s.coverage?.coversStart !== expectStart) violations.push(`stages.${stage}.coverage.coversStart disagrees with sources.${stage}.firstRecordAt`);
    if (s.coverage?.coversEnd !== expectEnd) violations.push(`stages.${stage}.coverage.coversEnd disagrees with sources.${stage}.lastRecordAt`);
    if (!expectStart && !s.notEvaluated?.some((n) => n.reading === "head")) {
      violations.push(`stages.${stage} has an uncovered head but no head not-evaluated cause`);
    }
  }

  // Landing must explicitly refuse the task join it cannot make.
  const landing = doc.stages?.landing;
  if (landing && (landing.join?.toTask !== false || landing.join?.toRun !== false)) {
    violations.push("stages.landing claims a task/run join; the push-lag carrier is branch-level and cannot support it");
  }

  // At least one stage must be measured over full carrier coverage of the named window.
  const fullyMeasured = STAGES.filter((s) => {
    const x = doc.stages?.[s];
    return x && (x.state === "measured" || x.state === "measured-count") && x.coverage?.state === "full";
  });
  if (!fullyMeasured.length) violations.push("no stage is measured over full carrier coverage of the named window");

  const lead = rederiveLeads(doc, root);
  violations.push(...lead.violations);
  doc.__leadRederivation = lead; // negative arm 5 reads this; not persisted

  const arms = negativeArms(doc);
  for (const a of arms) if (!a.ok) violations.push(`NEGATIVE-ARM-FAILED ${a.name}: ${a.detail}`);

  return {
    code: violations.length ? 1 : 0,
    evaluated: true,
    window: doc.window,
    stages: Object.fromEntries(
      STAGES.map((s) => {
        const x = doc.stages?.[s] ?? {};
        return [
          s,
          {
            state: x.state,
            n: x.n,
            carrier: x.carrier,
            coverage: x.coverage ? { state: x.coverage.state, coversStart: x.coverage.coversStart, coversEnd: x.coverage.coversEnd } : null,
            reading: x.reading ? { state: x.reading.state, p50: x.reading.p50, p90: x.reading.p90, p95: x.reading.p95 } : null,
            join: x.join ? { toTask: x.join.toTask, toRun: x.join.toRun, withTask: x.join.withTask, withRun: x.join.withRun } : null,
            overlaps: x.overlaps,
            duplicates: x.duplicates,
            exclusions: x.exclusions ?? [],
            notEvaluated: (x.notEvaluated ?? []).map((n) => ({ reading: n.reading, reason: n.reason })),
            byComplexity: x.byComplexity ?? null,
          },
        ];
      }),
    ),
    leads: lead.rows,
    arms,
    violations,
  };
}

// ── cli ─────────────────────────────────────────────────────────────────────────────────────
function repoRootFromScript() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
}

function usage() {
  return [
    "usage: node scripts/analysis/goal925-stage-coverage.mjs --check [--root <repo>] [--json]",
    "       node scripts/analysis/goal925-stage-coverage.mjs --selfcheck [--root <repo>] [--json]",
    "       node scripts/analysis/goal925-stage-coverage.mjs --measure --main-root <workspace> [--root <repo>] [--out <path>]",
    "",
    "  --check       re-derive the committed artifact from its frozen records and run the negative arms",
    "  --selfcheck   run only the negative arms against the committed artifact's frozen records",
    "  --measure     read the live .quay carriers under --main-root and write the artifact",
    "  --root        repo root holding docs/analysis and tasks (default: this script's two parents)",
    "  --main-root   live checkout whose .quay/ holds the carriers (required by --measure; never hardcoded)",
    "  --out         measure output path (default: <root>/docs/analysis/goal925-stage-carrier-coverage.json)",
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
  const mode = argv.includes("--measure") ? "measure" : argv.includes("--selfcheck") ? "selfcheck" : argv.includes("--check") ? "check" : null;
  if (!mode) {
    console.error(usage());
    return 2;
  }
  const root = path.resolve(flagValue(argv, "--root") ?? repoRootFromScript());
  const json = argv.includes("--json");

  if (mode === "measure") {
    const mainRoot = flagValue(argv, "--main-root");
    if (!mainRoot) {
      console.error("goal925-stage-coverage: --measure requires --main-root <workspace> (the live checkout holding .quay/)");
      return 2;
    }
    const outPath = flagValue(argv, "--out") ?? undefined;
    try {
      const { doc, dest } = measure({ mainRoot: path.resolve(mainRoot), root, outPath });
      const summary = {
        ok: true,
        artifact: dest,
        window: doc.window,
        stages: Object.fromEntries(STAGES.map((s) => [s, { state: doc.stages[s].state, n: doc.stages[s].n }])),
      };
      if (json) console.log(JSON.stringify(summary, null, 1));
      else console.log(JSON.stringify(summary));
      return 0;
    } catch (e) {
      if (e?.code === "NOT_EVALUATED") {
        console.error(`goal925-stage-coverage: not evaluated — ${e.message}`);
        return 3;
      }
      throw e;
    }
  }

  const result = check(root);
  const selfcheckArms = result.arms ?? [];
  if (mode === "selfcheck") {
    const armsOk = selfcheckArms.length > 0 && selfcheckArms.every((a) => a.ok);
    if (json) console.log(JSON.stringify({ ok: armsOk, arms: selfcheckArms }, null, 1));
    else if (!armsOk) for (const a of selfcheckArms) if (!a.ok) console.error(`NEGATIVE-ARM-FAILED ${a.name}: ${a.detail}`);
    else console.log(JSON.stringify({ negativeArms: selfcheckArms.length, ok: true }));
    return armsOk ? 0 : 1;
  }

  if (json) {
    console.log(JSON.stringify({ ok: result.code === 0, ...result }, null, 1));
  } else if (result.code === 0) {
    console.log(
      JSON.stringify({
        ok: true,
        window: result.window,
        stages: result.stages,
        leads: result.leads,
        negativeArms: result.arms.length,
      }),
    );
  } else if (result.code === 3) {
    console.error(`NOT-EVALUATED: ${result.reason}`);
  } else {
    for (const v of result.violations) console.error(`VIOLATION: ${v}`);
  }
  return result.code;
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
