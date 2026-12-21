#!/usr/bin/env node
// GOAL-925 — WORKER-EXIT BOUNDARY + FAN-IN↔ATTEMPT JOIN AUDIT (read-only instrument).
//
// ── WHAT IT ANSWERS ─────────────────────────────────────────────────────────────────────────────
// Two questions the stage-coverage audit (AC-1029) could not answer, asked of the SAME real
// production carriers:
//   1. How long is the WORKER phase? The worker record carries `wall_clock_ms`, but that number runs
//      from dispatch to the end of fan-in (`merge-develop` → suite → ff), so it is attempt+fan-in,
//      not worker-only. The worker phase ends at `worker_exited_at`; the authoritative definition
//      lives in `plugin/scripts/duration-report.ts` (`implementationMs = worker_exited_at −
//      dispatched_at`, with that module's explicit refusal to substitute `ended_at`).
//   2. Can a fan-in step be attributed to an individual ATTEMPT? The worker record's `run_id` and
//      the fan-in trace's `runId` are DRIVER GENERATIONS (`wk-prod-anchor` is one generation that
//      spans thousands of attempts — `duration-report.ts` documents the same fact for its retired
//      per-run lock reading), so a (task, runId) key cannot separate two attempts of one task inside
//      one generation. The per-attempt identity used here is the attempt BOUNDARY itself:
//      `[worker_exited_at, fan-in end]`, which the record declares per attempt. A fan-in step is
//      joined to exactly one attempt iff exactly one attempt of that task contains its `ts`; zero
//      candidates or several candidates both answer `not-evaluated`, never a guess.
//
// ── THE NAMED WINDOW IS DERIVED, NOT ACCEPTED ───────────────────────────────────────────────────
// The audit window is the latest COMPLETE UTC day (per the carrier watermark = the last observed
// record instant, frozen at measure) that contains at least one record carrying `worker_exited_at`.
// `deriveWindow` recomputes it from the frozen records on every `--check`; a recorded window that no
// longer re-derives is a violation, not a pass. Days with no `worker_exited_at` are SKIPPED with the
// count named — a day whose attempts all predate the phase writer is not a day with zero attempts.
//
// ── RECORD → FIELDS (established from source, not guessed) ──────────────────────────────────────
//   `.quay/worker-outcome.jsonl` (writer: worker-driver outcome record)
//     task, run_id                 join label / DRIVER GENERATION (not an attempt identity)
//     dispatched_at | started_at   attempt start (`dispatched_at` is the正名 of `started_at` —
//                                  duration-report.ts `toAttemptRecord`)
//     worker_exited_at             WORKER PHASE BOUNDARY (primary, the only source used)
//     fanin_ended_at | ended_at    attempt's terminal instant ⇒ fan-in containment upper bound
//     wall_clock_ms                dispatch → terminal, i.e. INCLUDES fan-in (rejected as worker-only)
//   `.quay/fan-in-step-trace.jsonl` (writer: fan-in step trace)
//     task, runId, ts, event, step  a step row belongs to the attempt whose boundary contains its ts
//
// ── WHY FROZEN RECORDS ARE COMMITTED ────────────────────────────────────────────────────────────
// `.quay/` is gitignored and rotated, so `--measure` freezes the real records the readings were
// computed from into `docs/analysis/goal925-attempt-join.json` (projected to the fields above, with
// carrier size/sha256 and the extraction span), exactly as AC-1029's artifact does. `--check` then
// re-derives every section from those frozen rows — never from the recorded summary numbers — so the
// artifact cannot drift from its own evidence and the reading reproduces in a fresh worktree where
// `.quay/` is absent.
//
// ── DRIFT AGAINST THE CURRENT STAGE REPORT (named, numeric, recomputed) ─────────────────────────
// The stage report (`goal925-stage-carrier-coverage.mjs`'s artifact) is re-read on every `--check`.
// Its `worker-session` reading is first REPRODUCED exactly from the frozen rows in the report's own
// window (if it does not reproduce, that is a violation — the drift claim would be window noise, not
// a method difference) and then the definitional drift is named with exact numbers:
//   · worker-session-duration-field   reported sample `wallClockMs` (fan-in inclusive) vs worker-only
//   · worker-session-run-key          reported `runKey: runId, toRun: true` vs generation semantics
//   · fan-in-generation-grouping      reported one run per (task, runId) vs attempt windows
// When the stage report is regenerated, this artifact is STALE and `--check` says so (it does not
// silently accept the new report).
//
// ── CONTROLS (run in memory on every `--check`; a silent detector fails them) ──────────────────
//   1 valid-attempt-join            a real 1:1 containment join exists and is named
//   2 missing-attempt-identity      drop `worker_exited_at` ⇒ those rows become unjoinable
//   3 ambiguous-attempt-identity    duplicate the boundary ⇒ those rows become ambiguous, unjoined
//   4 false-group-by-generation     the (task, runId) "latest attempt" rule misattributes real rows
//   5 wall-clock-inflation          `wall_clock_ms` ≥ worker-only on every shared record, > on some
//   6 unjoinable-claimed-as-joined   a row outside every window claimed as joined is rejected
//   7 exit-field-substitution       substituting another field for the exit instant changes the
//                                   reading ⇒ the declared field is load-bearing, not decorative
//
// ── EXIT CODES (hard rule 3: an unevaluable reading is its own state) ───────────────────────────
//   0  the window re-derives, every section re-derives from the frozen records, every control fires,
//      and the drift is named with numeric deltas
//   1  violation (named one per line) — including stale evidence, a section that does not
//      re-derive, and any control that did not fire
//   2  usage error
//   3  not evaluated — the artifact is absent/unreadable, the carrier watermark is absent, no
//      `worker_exited_at` exists in the lookback, or the stage report needed for the drift is absent
//
// ── WHAT THIS CHECK CANNOT CATCH ───────────────────────────────────────────────────────────────
// It cannot prove the frozen rows were extracted from the live carrier untampered (a fresh worktree
// has no `.quay/` to diff against; provenance is a recorded, human-audited claim, as in AC-1029).
// It reports association (counts, durations, joins), never causation. And it does not re-measure the
// stage report; it reproduces that report's own window from the frozen rows and requires the current
// report to still match what was measured.
//
// ⛔ STRUCTURAL SANDBOX: `--check` / `--selfcheck` write nothing and change no carrier, task, driver
//    state or production config. `--measure` writes only the named artifact path.
//
// ── USAGE ──────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal925-attempt-join.mjs --check [--root <repo>] [--json]
//   node scripts/analysis/goal925-attempt-join.mjs --selfcheck [--root <repo>] [--json]
//   node scripts/analysis/goal925-attempt-join.mjs --measure --main-root <workspace> \
//        [--root <repo>] [--out <path>]

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
// Percentile + rounding semantics are a single source: AC-1029's audit already defines them
// ("nearest-rank, index = ceil(p/100·n)−1 clamped; an empty sample answers null, never 0").
import { quantiles, round } from "./goal925-stage-coverage.mjs";

export const SCHEMA = "quay.goal925-attempt-join";
export const SCHEMA_VERSION = 1;
export const ARTIFACT_REL = "docs/analysis/goal925-attempt-join.json";
export const STAGE_REPORT_REL = "docs/analysis/goal925-stage-carrier-coverage.json";
export const WORKER_CARRIER = ".quay/worker-outcome.jsonl";
export const FANIN_CARRIER = ".quay/fan-in-step-trace.jsonl";

/** How many complete UTC days the day ranking looks at. A DATA lookback (not a host limit, hard
 *  rule 4 推论二): it bounds the frozen worker extract so the committed evidence stays reviewable. */
export const LOOKBACK_DAYS = 7;

/**
 * The worker phase boundary: fixed BEFORE any reading. `worker_exited_at` is the only field that
 * ends the worker phase (`duration-report.ts` states the same and refuses `ended_at` as a stand-in,
 * because the terminal instant includes fan-in). No declared fallback preserves the meaning, so the
 * chain is deliberately empty and every rejection is named with its reason: a record without the
 * field is UNEVALUABLE for the worker phase, never "zero implementation time".
 */
export const WORKER_EXIT = Object.freeze({
  field: "worker_exited_at",
  declaredFallbacks: Object.freeze([]),
  rejected: Object.freeze([
    { field: "wall_clock_ms", why: "starts at dispatch and ends with fan-in — the whole attempt, not the worker phase" },
    { field: "ended_at", why: "the record's terminal instant (fan-in end); substituting it turns the worker phase into attempt+fan-in" },
    { field: "fanin_ended_at", why: "the fan-in end by definition; later than the worker exit" },
    { field: "ts", why: "the write instant of the outcome record, after fan-in" },
  ]),
});

/** Attempt start. `dispatched_at` is the正名 of `started_at` (same instant, single source in the
 *  writer); the fallback is declared, counted per record and reported (`sourcesUsed`). */
export const DISPATCH = Object.freeze({ field: "dispatched_at", declaredFallback: "started_at" });

/** Fan-in containment upper bound: the record's own terminal instant. Used ONLY to bound the join,
 *  never as the end of the worker phase (see WORKER_EXIT.rejected). */
export const JOIN_UPPER = Object.freeze({
  field: "fanin_ended_at",
  declaredFallbacks: Object.freeze(["ended_at", "ts"]),
});

const DAY_MS = 86_400_000;

// ── small helpers ─────────────────────────────────────────────────────────────────────────────
function strOrNull(v) {
  return typeof v === "string" && v !== "" ? v : null;
}

function numOrNull(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** ISO string → epoch ms; anything unreadable ⇒ null (hard rule 6: missing is not 0). */
function ms(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v !== "string") return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

function isoOf(v) {
  const t = ms(v);
  return t === null ? null : new Date(t).toISOString();
}

function dayStart(epochMs) {
  return Math.floor(epochMs / DAY_MS) * DAY_MS;
}

function dayOf(epochMs) {
  return new Date(dayStart(epochMs)).toISOString().slice(0, 10);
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

function notEvaluatedError(message) {
  return Object.assign(new Error(message), { code: "NOT_EVALUATED" });
}

// ── projections (the frozen evidence is exactly these fields) ─────────────────────────────────
export function projectWorker(rec) {
  return {
    task: strOrNull(rec.task),
    runId: strOrNull(rec.run_id),
    ts: strOrNull(rec.ts),
    dispatchedAt: strOrNull(rec.dispatched_at),
    startedAt: strOrNull(rec.started_at),
    endedAt: strOrNull(rec.ended_at),
    workerExitedAt: strOrNull(rec.worker_exited_at),
    faninEndedAt: strOrNull(rec.fanin_ended_at),
    wallClockMs: numOrNull(rec.wall_clock_ms),
    finalState: strOrNull(rec.final_state),
    adoptedAfterExit: rec.adopted_after_exit === true,
    reconstructed: rec.reconstructed === true,
  };
}

export function projectFanin(rec) {
  return {
    task: strOrNull(rec.task),
    runId: strOrNull(rec.runId),
    ts: strOrNull(rec.ts),
    event: strOrNull(rec.event),
    step: strOrNull(rec.step),
  };
}

function workerInstants(r) {
  return [ms(r.ts), ms(r.endedAt), ms(r.workerExitedAt), ms(r.faninEndedAt)].filter((x) => x !== null);
}

function workerSortKey(r) {
  return `${String(r.ts ?? r.endedAt ?? r.workerExitedAt ?? "")}|${String(r.task ?? "")}|${String(r.runId ?? "")}`;
}

function faninSortKey(r) {
  return `${String(r.ts ?? "")}|${String(r.task ?? "")}|${String(r.event ?? "")}|${String(r.step ?? "")}`;
}

// ── attempt boundary (single definition; every consumer reads THIS) ──────────────────────────
/**
 * The per-attempt identity tuple. `state:"ok"` requires a worker exit instant; the join upper bound
 * is required separately (`joinable`), because a record can declare the worker phase and still lack
 * a fan-in end (then its worker-only duration is measured but its fan-in rows are unjoinable).
 */
export function attemptBoundary(rec) {
  const exitAt = ms(rec.workerExitedAt);
  const dispatchAt = ms(rec.dispatchedAt) ?? ms(rec.startedAt);
  const dispatchSource = ms(rec.dispatchedAt) !== null ? "dispatched_at" : ms(rec.startedAt) !== null ? "started_at" : null;
  const upperPrimary = ms(rec.faninEndedAt);
  const upperAlt = ms(rec.endedAt) ?? ms(rec.ts);
  const upperAt = upperPrimary ?? upperAlt;
  const upperSource =
    upperPrimary !== null ? "fanin_ended_at" : ms(rec.endedAt) !== null ? "ended_at" : ms(rec.ts) !== null ? "ts" : null;
  const base = {
    task: rec.task,
    runId: rec.runId,
    exitAt,
    exitSource: exitAt === null ? null : WORKER_EXIT.field,
    dispatchAt,
    dispatchSource,
    upperAt: upperAt === null ? null : Math.max(upperAt, exitAt ?? upperAt),
    upperSource,
    wallClockMs: rec.wallClockMs,
  };
  if (exitAt === null) {
    return { ...base, state: "not-evaluated", joinable: false, workerOnlyMs: null, cause: noExitCause(rec) };
  }
  return {
    ...base,
    state: "ok",
    joinable: upperAt !== null,
    workerOnlyMs: dispatchAt === null ? null : exitAt - dispatchAt,
  };
}

function noExitCause(rec) {
  if (rec.adoptedAfterExit) return "adopted_after_exit — the attempt was adopted after the worker had gone; no worker exit instant was captured";
  if (rec.reconstructed) return "reconstructed — the record was rebuilt from another source and carries no worker exit instant";
  return "record predates the phase-field writer (no worker_exited_at)";
}

// ── window derivation (the AC's named natural production window) ─────────────────────────────
/**
 * The latest COMPLETE UTC day that carries at least one `worker_exited_at`, ranked over
 * LOOKBACK_DAYS ending at the carrier watermark. Re-derived from the frozen records on every check:
 * the caller passes the watermark recorded in `sources.worker.lastRecordAt`.
 */
export function deriveWindow(workerRecords, watermarkMs) {
  if (watermarkMs === null) {
    return {
      state: "not-evaluated",
      cause: "the carrier watermark (last observed record instant) is not recorded, so no day can be called complete",
    };
  }
  // The latest complete day: a day [d, d+1) is complete once the watermark reaches d+1.
  let completeStart = dayStart(watermarkMs);
  while (completeStart + DAY_MS > watermarkMs) completeStart -= DAY_MS;

  const exitRows = workerRecords
    .map((r) => ({ rec: r, at: ms(r.workerExitedAt) }))
    .filter((x) => x.at !== null);

  const ranked = [];
  for (let i = 0; i < LOOKBACK_DAYS; i++) {
    const s = completeStart - i * DAY_MS;
    const e = s + DAY_MS;
    const exits = exitRows.filter((x) => x.at >= s && x.at < e).length;
    ranked.push({ day: dayOf(s), start: isoOf(s), end: isoOf(e), exits });
  }
  const chosen = ranked.find((d) => d.exits > 0) ?? null;
  if (!chosen) {
    return {
      state: "not-evaluated",
      cause:
        `no record carrying ${WORKER_EXIT.field} in the ${LOOKBACK_DAYS} complete UTC days ending ` +
        `${dayOf(completeStart)} (ranked: ${ranked.map((d) => `${d.day}=${d.exits}`).join(", ")}) — ` +
        "the worker phase is unmeasurable on this extract, not zero",
      ranked,
    };
  }

  const inDay = exitRows.filter((x) => x.at >= Date.parse(chosen.start) && x.at < Date.parse(chosen.end));  const first = Math.min(...inDay.map((x) => x.at));
  const last = Math.max(...inDay.map((x) => x.at));
  return {
    state: "measured",
    window: {
      state: "measured",
      name: `worker-exit-day:${chosen.day}`,
      day: chosen.day,
      start: chosen.start,
      end: chosen.end,
      hours: 24,
      timezone: "UTC",
      derivation: {
        rule:
          "the latest COMPLETE UTC day (day end ≤ the carrier watermark) whose records include at least one " +
          `${WORKER_EXIT.field}; ties cannot occur (the latest complete day wins by construction), and a day ` +
          "without the boundary field is skipped with its exit count named — never read as zero worker time",
        exitField: WORKER_EXIT.field,
        exitFallbacks: WORKER_EXIT.declaredFallbacks,
        fallbackPolicy:
          "declared fallbacks for the worker exit instant: NONE (an attempt without " +
          `${WORKER_EXIT.field} is excluded and counted, because every candidate substitute is fan-in inclusive); ` +
          "declared fallbacks used elsewhere are named and counted per record (dispatch → started_at, " +
          `fan-in upper bound → ${JOIN_UPPER.declaredFallbacks.join(" → ")})`,
        rejectedExitFields: WORKER_EXIT.rejected,
        watermark: isoOf(watermarkMs),
        watermarkSource: "sources.worker.lastRecordAt (frozen at measure from the live carrier)",
        latestCompleteDay: dayOf(completeStart),
        lookbackDays: LOOKBACK_DAYS,
        ranked,
        chosen: chosen.day,
        observedExitSpan: { first: isoOf(first), last: isoOf(last), spanHours: round((last - first) / 3_600_000) },
      },
    },
    ranked,
  };
}

function windowOf(doc) {
  const w = doc?.window;
  if (!w || w.state !== "measured") return null;
  const a = ms(w.start);
  const b = ms(w.end);
  return a === null || b === null ? null : { ...w, a, b };
}

// ── worker-only duration (never wall_clock_ms) ───────────────────────────────────────────────
export function workerOnlyReadings(workerRecords, win) {
  const rows = workerRecords.filter((r) => {
    const e = ms(r.workerExitedAt);
    return e !== null && e >= win.a && e < win.b;
  });
  const withoutExit = workerRecords.filter((r) => {
    const e = ms(r.workerExitedAt);
    const t = ms(r.endedAt) ?? ms(r.ts);
    return e === null && t !== null && t >= win.a && t < win.b;
  });

  const samples = [];
  const excluded = [];
  const sourcesUsed = { worker_exited_at: 0, dispatched_at: 0, started_at: 0 };
  for (const r of rows) {
    const b = attemptBoundary(r);
    if (b.workerOnlyMs === null) {
      excluded.push({ task: r.task, cause: "attempt has worker_exited_at but no dispatch instant (neither dispatched_at nor started_at)" });
      continue;
    }
    sourcesUsed.worker_exited_at += 1;
    sourcesUsed[b.dispatchSource] += 1;
    samples.push({ task: r.task, runId: r.runId, ms: b.workerOnlyMs, dispatchSource: b.dispatchSource });
  }

  const values = samples.map((s) => s.ms);
  const q = quantiles(values);
  const out = {
    name: "worker-session (worker-only)",
    field: `${WORKER_EXIT.field} − ${DISPATCH.field}`,
    unit: "ms",
    state: q.n > 0 ? "measured" : "not-evaluated",
    n: q.n,
    p50: q.n > 0 ? q.p50 : null,
    p90: q.n > 0 ? q.p90 : null,
    p95: q.n > 0 ? q.p95 : null,
    min: values.length ? Math.min(...values) : null,
    max: values.length ? Math.max(...values) : null,
    sourcesUsed,
    dispatchFallbacks: samples.filter((s) => s.dispatchSource === DISPATCH.declaredFallback).length,
    rejectedFields: WORKER_EXIT.rejected,
    excluded: summariseExclusions(excluded.map((e) => e.cause)),
    notEvaluated: [],
  };
  const attemptsWithoutExit = withoutExit.length;
  if (attemptsWithoutExit) {
    const causes = {};
    for (const r of withoutExit) causes[noExitCause(r)] = (causes[noExitCause(r)] ?? 0) + 1;
    out.excluded.push(...Object.entries(causes).map(([cause, n]) => ({ cause, n })));
    out.notEvaluated.push({
      reading: "worker-only duration",
      reason: `${attemptsWithoutExit} record(s) whose terminal instant falls in the window carry no ${WORKER_EXIT.field}; their worker phase is NOT-EVALUATED (ended_at/ts/wall_clock_ms include fan-in and are rejected, not substituted)`,
    });
  }
  if (q.n === 0) {
    out.notEvaluated.push({ reading: "worker-only duration", reason: `no attempt in ${win.name} carries both ${WORKER_EXIT.field} and a dispatch instant` });
  }
  return out;
}

function summariseExclusions(causes) {
  const counts = {};
  for (const c of causes) counts[c] = (counts[c] ?? 0) + 1;
  return Object.entries(counts).map(([cause, n]) => ({ cause, n }));
}

/** wall_clock_ms vs worker-only on the SAME attempts: the empirical proof that the stage report's
 *  `worker-session` sample is fan-in inclusive. */
export function wallClockComparison(workerRecords, win) {
  const rows = workerRecords.filter((r) => {
    const e = ms(r.workerExitedAt);
    return e !== null && e >= win.a && e < win.b;
  });
  const pairs = [];
  for (const r of rows) {
    const b = attemptBoundary(r);
    if (b.workerOnlyMs === null || r.wallClockMs === null) continue;
    pairs.push({ wall: r.wallClockMs, workerOnly: b.workerOnlyMs });
  }
  if (!pairs.length) {
    return {
      state: "not-evaluated",
      n: 0,
      cause: `no record in ${win.name} carries both wall_clock_ms and ${WORKER_EXIT.field} + a dispatch instant`,
      wallClock: { p50: null, p90: null, p95: null },
      workerOnly: { p50: null, p90: null, p95: null },
      inflationMs: { p50: null, p90: null, p95: null },
    };
  }
  const wall = quantiles(pairs.map((p) => p.wall));
  const workerOnly = quantiles(pairs.map((p) => p.workerOnly));
  const strictlyGreater = pairs.filter((p) => p.wall > p.workerOnly).length;
  return {
    state: "measured",
    n: pairs.length,
    wallClock: { p50: wall.p50, p90: wall.p90, p95: wall.p95 },
    workerOnly: { p50: workerOnly.p50, p90: workerOnly.p90, p95: workerOnly.p95 },
    inflationMs: {
      p50: wall.p50 === null || workerOnly.p50 === null ? null : wall.p50 - workerOnly.p50,
      p90: wall.p90 === null || workerOnly.p90 === null ? null : wall.p90 - workerOnly.p90,
      p95: wall.p95 === null || workerOnly.p95 === null ? null : wall.p95 - workerOnly.p95,
    },
    allWallClockAtLeastWorkerOnly: pairs.every((p) => p.wall >= p.workerOnly),
    strictlyGreater,
    why:
      "wall_clock_ms runs from dispatch to the record's terminal instant (fan-in end), so it is attempt+fan-in; " +
      "worker-only stops at worker_exited_at. The gap below is the fan-in+lock phase inside the same records",
  };
}

// ── generation semantics ─────────────────────────────────────────────────────────────────────
export function generationSemantics(workerRecords, faninRows, win) {
  const workerGen = groupCounts(workerRecords.filter((r) => r.runId), (r) => r.runId);
  const faninGen = groupCounts(faninRows.filter((r) => r.runId), (r) => r.runId);

  const windowAttempts = workerRecords.filter((r) => {
    const e = ms(r.workerExitedAt);
    return e !== null && e >= win.a && e < win.b;
  });
  const pairs = new Map();
  for (const r of windowAttempts) {
    const key = `${r.task}|${String(r.runId)}`;
    pairs.set(key, (pairs.get(key) ?? 0) + 1);
  }
  const multi = [...pairs.entries()].filter(([, n]) => n > 1);
  const windowRunIds = new Set(windowAttempts.map((r) => String(r.runId)));

  const faninInWindow = faninRows.filter((r) => {
    const t = ms(r.ts);
    return t !== null && t >= win.a && t < win.b;
  });
  const faninPairs = new Set(faninInWindow.map((r) => `${r.task}|${String(r.runId)}`));

  const verdict =
    windowAttempts.length > 0 && windowRunIds.size < windowAttempts.length
      ? { runIdIsAttemptIdentity: false, why: "one generation token covers many attempts, and some (task, runId) pairs hold several attempts" }
      : { runIdIsAttemptIdentity: false, why: "no per-attempt field exists on the carrier; run_id/runId are driver generations by definition (writer: worker-driver spawn generation)" };

  return {
    worker: {
      carrier: WORKER_CARRIER,
      field: "run_id",
      records: workerRecords.length,
      distinct: workerGen.size,
      top: topGroups(workerGen, 5),
      maxRecordsPerRunId: maxCount(workerGen),
      window: {
        name: win.name,
        attempts: windowAttempts.length,
        distinctRunIds: windowRunIds.size,
        maxAttemptsPerRunId: maxCount(windowRunIds.size ? groupCounts(windowAttempts, (r) => String(r.runId)) : new Map()),
        taskRunPairs: pairs.size,
        taskRunPairsWithMultipleAttempts: multi.length,
        attemptsInMultiAttemptPairs: multi.reduce((a, [, n]) => a + n, 0),
      },
    },
    fanin: {
      carrier: FANIN_CARRIER,
      field: "runId",
      rows: faninRows.length,
      distinct: faninGen.size,
      top: topGroups(faninGen, 5),
      maxRowsPerRunId: maxCount(faninGen),
      window: {
        name: win.name,
        rows: faninInWindow.length,
        distinctRunIds: new Set(faninInWindow.map((r) => String(r.runId))).size,
        tasks: new Set(faninInWindow.map((r) => String(r.task))).size,
        taskRunPairs: faninPairs.size,
      },
    },
    verdict,
  };
}

function groupCounts(rows, keyOf) {
  const m = new Map();
  for (const r of rows) {
    const k = String(keyOf(r));
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

function maxCount(m) {
  let max = 0;
  for (const v of m.values()) if (v > max) max = v;
  return max;
}

function topGroups(m, n) {
  return [...m.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n)
    .map(([key, count]) => ({ key, count }));
}

// ── fan-in → attempt join (containment in the attempt boundary) ─────────────────────────────
/**
 * A fan-in step row joins an attempt iff the row's `ts` lies inside `[worker_exited_at, fan-in end]`
 * of exactly one attempt of the same task. `run_id`/`runId` are carried as labels only.
 */
export function joinFaninToAttempts(workerRecords, faninRows, win) {
  const attempts = [];
  const withoutBoundary = [];
  for (const r of workerRecords) {
    const b = attemptBoundary(r);
    if (b.state !== "ok") continue;
    if (b.exitAt < win.a || b.exitAt >= win.b) continue;
    if (!b.joinable) {
      withoutBoundary.push({
        task: r.task,
        runId: r.runId,
        cause: `no fan-in end boundary (${JOIN_UPPER.field} / ${JOIN_UPPER.declaredFallbacks.join(" / ")} all absent) ⇒ its fan-in rows cannot be bounded`,
      });
      continue;
    }
    attempts.push({
      task: b.task,
      runId: b.runId,
      exitAt: b.exitAt,
      upperAt: b.upperAt,
      upperSource: b.upperSource,
      rows: [],
    });
  }
  attempts.sort((x, y) => x.exitAt - y.exitAt || String(x.task).localeCompare(String(y.task)));

  const byTask = new Map();
  for (const a of attempts) {
    if (!byTask.has(a.task)) byTask.set(a.task, []);
    byTask.get(a.task).push(a);
  }

  const rowsIn = faninRows.filter((r) => {
    const t = ms(r.ts);
    return t !== null && t >= win.a && t < win.b;
  });

  let joined = 0;
  let ambiguous = 0;
  const unjoinable = [];
  for (const row of rowsIn) {
    const t = ms(row.ts);
    const candidates = (byTask.get(row.task) ?? []).filter((a) => t >= a.exitAt && t <= a.upperAt);
    if (candidates.length === 1) {
      candidates[0].rows.push(row);
      joined += 1;
    } else if (candidates.length === 0) {
      unjoinable.push({
        task: row.task,
        cause: byTask.has(row.task)
          ? "row lies outside every attempt boundary of this task in the window"
          : "no worker attempt of this task has a boundary inside the window",
      });
    } else {
      ambiguous += 1;
    }
  }

  const outAttempts = attempts.map((a) => {
    const tsList = a.rows.map((r) => ms(r.ts)).sort((x, y) => x - y);
    return {
      task: a.task,
      runId: a.runId,
      exitAt: isoOf(a.exitAt),
      upperAt: isoOf(a.upperAt),
      upperSource: a.upperSource,
      rows: a.rows.length,
      firstRowTs: tsList.length ? isoOf(tsList[0]) : null,
      lastRowTs: tsList.length ? isoOf(tsList[tsList.length - 1]) : null,
      spanMs: tsList.length ? tsList[tsList.length - 1] - tsList[0] : null,
      digest: sha256(a.rows.map((r) => `${r.task}|${r.ts}|${r.event}|${r.step}`).sort().join("\n")),
    };
  });

  const withoutRows = outAttempts.filter((a) => a.rows === 0);
  return {
    joinKey:
      "task + containment of the fan-in step ts in the attempt boundary " +
      `[${WORKER_EXIT.field}, ${JOIN_UPPER.field} | ${JOIN_UPPER.declaredFallbacks.join(" | ")}]`,
    runIdUsedAsJoinKey: false,
    attemptIdentity: {
      fields: ["task", WORKER_EXIT.field, `${JOIN_UPPER.field} (or its declared fallback)`],
      why:
        "the boundary pair is declared per attempt by the record, so it separates two attempts of one task inside " +
        "one driver generation; run_id/runId name the generation and cannot do that",
      nonIdentifying: ["run_id (worker record)", "runId (fan-in trace)"],
    },
    windowAttempts: attempts.length,
    attemptsWithoutBoundary: withoutBoundary.length,
    attemptsWithoutFaninRows: withoutRows.length,
    attempts: outAttempts,
    rows: {
      total: rowsIn.length,
      joined,
      ambiguous,
      unjoinable: unjoinable.length,
      unjoinableCauses: summariseExclusions(unjoinable.map((u) => u.cause)),
    },
    notEvaluated: [
      {
        reading: "fan-in ↔ attempt association by (task, run_id/runId) driver generation",
        reason:
          "NOT-EVALUATED as an attempt-level reading: the generation token is not an attempt identity (one token covers " +
          "many attempts, and several task+generation pairs hold more than one attempt), so no per-attempt fan-in " +
          "reading is inferred from it. See `generation` for the counts and `generationTrap` for the misattribution control",
      },
      ...(withoutBoundary.length
        ? [
            {
              reading: "fan-in ↔ attempt join for attempts without a fan-in end boundary",
              reason: `${withoutBoundary.length} attempt(s) declare worker_exited_at but no terminal instant; NOT-EVALUATED (never attributed to the nearest run)`,
              causes: summariseExclusions(withoutBoundary.map((x) => x.cause)),
            },
          ]
        : []),
      ...(withoutRows.length
        ? [
            {
              reading: "fan-in ↔ attempt join for attempts without fan-in step rows",
              reason: `${withoutRows.length} attempt(s) with a boundary have no fan-in step row inside it; zero rows is a coverage fact, not zero fan-in`,
              causes: summariseExclusions([`attempt boundary [${WORKER_EXIT.field}, fan-in end] contains no step row of its task`]).map((c) => ({ ...c, n: withoutRows.length })),
            },
          ]
        : []),
      ...(unjoinable.length
        ? [
            {
              reading: "fan-in rows with no single attempt",
              reason: `${unjoinable.length} row(s) are not attributable to exactly one attempt (window edge, retention, or an attempt without boundary); NOT-EVALUATED, never folded into a group`,
              causes: summariseExclusions(unjoinable.map((u) => u.cause)),
            },
          ]
        : []),
      ...(ambiguous
        ? [{ reading: "fan-in rows matching several attempts", reason: `${ambiguous} row(s) fall inside more than one attempt boundary; NOT-EVALUATED rather than guessed` }]
        : []),
    ],
  };
}

/** Verify a recorded join against its own attempt boundaries + the frozen rows. Pure: used by the
 *  check AND by the "unjoinable claimed as joined" control. */
export function verifyJoins(joinSection, faninRows, win) {
  const violations = [];
  const rowsById = new Map();
  for (const r of faninRows) {
    const t = ms(r.ts);
    if (t !== null && t >= win.a && t < win.b) rowsById.set(`${r.task}|${r.ts}|${r.event}|${r.step}`, r);
  }
  if (joinSection?.runIdUsedAsJoinKey !== false) {
    violations.push("join claims run_id/runId as the attempt key; the carrier establishes no per-attempt run identity");
  }
  const attempts = Array.isArray(joinSection?.attempts) ? joinSection.attempts : null;
  if (!attempts) return ["join has no attempts array"];
  let totalRows = 0;
  for (const a of attempts) {
    const exitAt = ms(a.exitAt);
    const upperAt = ms(a.upperAt);
    if (exitAt === null || upperAt === null) {
      violations.push(`attempt ${a.task}@${a.exitAt} has an unreadable boundary`);
      continue;
    }
    if (upperAt < exitAt) violations.push(`attempt ${a.task}@${a.exitAt} has a fan-in end before its worker exit`);
    totalRows += a.rows ?? 0;
    const claimed = [];
    for (const id of rowsById.keys()) {
      const row = rowsById.get(id);
      if (row.task !== a.task) continue;
      const t = ms(row.ts);
      if (t >= exitAt && t <= upperAt) claimed.push(id);
    }
    const expected = sha256(claimed.sort().join("\n"));
    if ((a.rows ?? 0) !== claimed.length) {
      violations.push(`attempt ${a.task}@${a.exitAt} records rows=${a.rows} but its boundary contains ${claimed.length} frozen row(s)`);
    }
    if (a.digest !== expected) {
      violations.push(`attempt ${a.task}@${a.exitAt} digest does not match the frozen rows inside its boundary`);
    }
    if (a.rows > 0 && (ms(a.firstRowTs) === null || ms(a.lastRowTs) === null)) {
      violations.push(`attempt ${a.task}@${a.exitAt} claims ${a.rows} joined row(s) without row instants`);
    } else if (a.rows > 0 && (ms(a.firstRowTs) < exitAt || ms(a.lastRowTs) > upperAt)) {
      violations.push(`attempt ${a.task}@${a.exitAt} claims rows outside its own boundary (${a.firstRowTs}..${a.lastRowTs})`);
    }
  }
  if (joinSection?.rows?.joined !== totalRows) {
    violations.push(`join.rows.joined=${joinSection?.rows?.joined} disagrees with the per-attempt row sum ${totalRows}`);
  }
  return violations;
}

// ── false group-by-generation (the trap this audit exists for) ───────────────────────────────
/**
 * The stage report groups fan-in rows by (task, runId). Under that key the only way to name "the
 * attempt" is to pick one (e.g. the latest attempt of the task), which is what the retired per-run
 * lock reading did. This function does exactly that and counts how many real rows it misattributes.
 */
export function falseGroupByGeneration(workerRecords, faninRows, win) {
  const attempts = [];
  for (const r of workerRecords) {
    const b = attemptBoundary(r);
    if (b.state !== "ok" || !b.joinable) continue;
    if (b.exitAt < win.a || b.exitAt >= win.b) continue;
    attempts.push({ task: b.task, runId: b.runId, exitAt: b.exitAt, upperAt: b.upperAt });
  }
  const byTask = new Map();
  for (const a of attempts) {
    if (!byTask.has(a.task)) byTask.set(a.task, []);
    byTask.get(a.task).push(a);
  }
  const latest = new Map();
  for (const [task, list] of byTask) {
    latest.set(task, [...list].sort((x, y) => y.exitAt - x.exitAt)[0]);
  }
  const rowsIn = faninRows.filter((r) => {
    const t = ms(r.ts);
    return t !== null && t >= win.a && t < win.b;
  });
  let agreements = 0;
  let disagreements = 0;
  let rowsWithoutAttempt = 0;
  const examples = [];
  for (const row of rowsIn) {
    const list = byTask.get(row.task);
    if (!list || !list.length) {
      rowsWithoutAttempt += 1;
      continue;
    }
    const t = ms(row.ts);
    const generationAttempt = latest.get(row.task);
    const containing = list.filter((a) => t >= a.exitAt && t <= a.upperAt);
    const containmentExit = containing.length === 1 ? containing[0].exitAt : null;
    if (containmentExit === generationAttempt.exitAt) agreements += 1;
    else {
      disagreements += 1;
      if (examples.length < 3) {
        examples.push({
          task: row.task,
          ts: row.ts,
          step: row.step,
          generationAttributedTo: isoOf(generationAttempt.exitAt),
          containmentAttempt: isoOf(containmentExit),
        });
      }
    }
  }
  return {
    state: rowsIn.length ? "measured" : "not-evaluated",
    rule: "attribute every fan-in row of a task to the LATEST attempt of that task under the (task, runId) grouping",
    rows: rowsIn.length,
    agreements,
    disagreements,
    rowsWithoutAttempt,
    examples,
    verdict: "invalid",
    why:
      "the generation token is not an attempt key: two attempts of one task inside one generation collapse to a " +
      "single group, so 'the latest attempt' silently lends one attempt's rows to another (or to a retry that " +
      "never had them)",
  };
}

// ── drift against the current stage report ──────────────────────────────────────────────────
export function stageDrift(stageReport, workerRecords, faninRows) {
  if (!stageReport) {
    return { state: "not-evaluated", cause: `stage report unreadable or absent: ${STAGE_REPORT_REL}`, items: [] };
  }
  const sw = stageReport.window;
  const ws = stageReport?.stages?.["worker-session"];
  const fs2 = stageReport?.stages?.["fan-in"];
  if (!sw || !ws) {
    return {
      state: "not-evaluated",
      cause: "stage report has no window or no stages['worker-session'] reading; the drift cannot be named",
      items: [],
    };
  }
  const a = ms(sw.start);
  const b = ms(sw.end);
  if (a === null || b === null) {
    return { state: "not-evaluated", cause: "stage report window is unreadable", items: [] };
  }
  const reportWin = { name: `stage-report-window:${sw.start}..${sw.end}`, start: sw.start, end: sw.end, a, b };

  // 1. Reproduce the report's OWN reading from the frozen rows in ITS window.
  const reportRows = workerRecords.filter((r) => {
    const t = ms(r.ts);
    return t !== null && t >= a && t <= b;
  });
  const wall = reportRows.map((r) => r.wallClockMs).filter((x) => x !== null);
  const reproducedQ = quantiles(wall);
  const recorded = {
    n: ws.reading?.n ?? null,
    p50: ws.reading?.p50 ?? null,
    p90: ws.reading?.p90 ?? null,
    p95: ws.reading?.p95 ?? null,
    sample: ws.reading?.sample ?? null,
  };
  const reproduced =
    recorded.n === reproducedQ.n &&
    recorded.p50 === reproducedQ.p50 &&
    recorded.p90 === reproducedQ.p90 &&
    recorded.p95 === reproducedQ.p95;
  const reproduction = {
    id: "worker-session-reproduction",
    state: reproduced ? "reproduced" : recorded.n === null ? "not-evaluated" : "mismatch",
    window: { start: sw.start, end: sw.end },
    recorded,
    rederived: { n: reproducedQ.n, p50: reproducedQ.p50, p90: reproducedQ.p90, p95: reproducedQ.p95, sample: "wallClockMs" },
    why: reproduced
      ? "the report's own worker-session reading re-derives exactly from the frozen rows in its own window, so the drift below is a definition difference and not window noise"
      : "the report's reading does NOT re-derive from the frozen rows in its window; the drift claim is not trustworthy until it does",
  };

  // 2. Worker-only on the report's own window (the corrected reading).
  const wo = workerOnlyReadings(workerRecords, reportWin);
  // The same-population comparison isolates the FIELD definition from the population difference:
  // the report measures wall_clock_ms on every record; only boundary-carrying attempts can be
  // measured worker-only. On the attempts that support both, the gap is purely fan-in.
  const same = wallClockComparison(workerRecords, reportWin);

  // 3. Generation semantics on the report's window, over the SAME population the report counts
  //    (records with ts in its window), so the comparison is like-for-like.
  const reportPairs = new Map();
  for (const r of reportRows) {
    const key = `${r.task}|${String(r.runId)}`;
    reportPairs.set(key, (reportPairs.get(key) ?? 0) + 1);
  }
  const reportPairsMulti = [...reportPairs.values()].filter((n) => n > 1).length;
  const reportRunIds = new Set(reportRows.map((r) => String(r.runId)));
  const gen = generationSemantics(workerRecords, faninRows, reportWin);
  const join = joinFaninToAttempts(workerRecords, faninRows, reportWin);

  const items = [
    {
      id: "worker-session-duration-field",
      state: "diverged",
      reported: { sample: recorded.sample, n: recorded.n, p50: recorded.p50, p90: recorded.p90, p95: recorded.p95, unit: "ms" },
      rederived: { field: wo.field, n: wo.n, p50: wo.p50, p90: wo.p90, p95: wo.p95, unit: "ms" },
      sameAttemptsComparison: {
        n: same.n ?? 0,
        reportedField: { field: "wall_clock_ms", p50: same.wallClock?.p50, p90: same.wallClock?.p90, p95: same.wallClock?.p95 },
        workerOnly: { field: wo.field, p50: same.workerOnly?.p50, p90: same.workerOnly?.p90, p95: same.workerOnly?.p95 },
        strictlyGreater: same.strictlyGreater ?? 0,
      },
      coverageGap: {
        reportedRecords: recorded.n,
        measurableWorkerOnlyAttempts: wo.n,
        unmeasurable: recorded.n === null || wo.n === null ? null : recorded.n - wo.n,
        why: "the report's duration sample covers every record with a wall_clock_ms; the worker phase is measurable only where worker_exited_at exists — the difference is not-evaluated, not quick work",
      },
      deltaMs: same.inflationMs
        ? {
            p50: same.inflationMs.p50 === null ? null : -same.inflationMs.p50,
            p90: same.inflationMs.p90 === null ? null : -same.inflationMs.p90,
            p95: same.inflationMs.p95 === null ? null : -same.inflationMs.p95,
          }
        : { p50: null, p90: null, p95: null },
      why:
        "the report's `worker-session` sample is wall_clock_ms, which spans dispatch → fan-in end; worker-only spans " +
        `dispatch → ${WORKER_EXIT.field}. deltaMs is measured on the SAME ${same.n ?? 0} attempt(s) that carry both, so it ` +
        "is the fan-in+lock phase counted as worker time, not a population difference",
    },
    {
      id: "worker-session-run-key",
      state: "diverged",
      reported: { runKey: ws.join?.runKey ?? null, toRun: ws.join?.toRun ?? null, withRun: ws.join?.withRun ?? null },
      rederived: {
        recordsInReportWindow: reportRows.length,
        distinctRunIds: reportRunIds.size,
        taskRunPairs: reportPairs.size,
        taskRunPairsWithMultipleAttempts: reportPairsMulti,
        attemptsWithBoundary: wo.n,
        distinctRunIdsOnAttempts: gen.worker.window.distinctRunIds,
        maxAttemptsPerRunIdOnAttempts: gen.worker.window.maxAttemptsPerRunId,
      },
      deltaMs: null,
      why:
        `the report's run join is satisfied by a DRIVER GENERATION: ${reportRows.length} record(s) share ${reportRunIds.size} ` +
        `run_id(s), and ${reportPairsMulti} task+run_id pair(s) hold two attempts — so toRun:true does not establish a per-attempt join`,
    },
    {
      id: "fan-in-generation-grouping",
      state: fs2 ? "diverged" : "not-evaluated",
      reported: {
        grouping: "task + runId",
        runs: fs2?.runs ?? null,
        completeRuns: fs2?.completeRuns ?? null,
        sample: fs2?.reading?.sample ?? null,
      },
      rederived: {
        attemptWindows: join.windowAttempts,
        joinedRows: join.rows.joined,
        unjoinableRows: join.rows.unjoinable,
        attemptsWithoutFaninRows: join.attemptsWithoutFaninRows,
        taskRunPairsWithMultipleAttempts: reportPairsMulti,
      },
      deltaMs: null,
      why:
        `grouping by task+runId yields one group per pair (${reportPairs.size} pair(s)) regardless of retries ` +
        `(${reportPairsMulti} pair(s) hold two attempts); the attempt boundary yields ${join.windowAttempts} window(s), so ` +
        "retries inside one generation are separable and rows outside every boundary are reported not-evaluated",
    },
  ];

  return {
    state:
      reproduction.state === "reproduced" && items.every((i) => i.state === "diverged")
        ? "measured"
        : reproduction.state === "reproduced"
          ? "partial"
          : reproduction.state === "not-evaluated"
            ? "not-evaluated"
            : "mismatch",
    stageReport: {
      path: STAGE_REPORT_REL,
      generatedAt: stageReport.generatedAt ?? null,
      window: { start: sw.start, end: sw.end },
      workerSession: recorded,
      reportedFanin: fs2 ? { runs: fs2.runs ?? null, completeRuns: fs2.completeRuns ?? null } : null,
    },
    reproduction,
    items,
  };
}

// ── sections assembled from frozen records (single code path for measure and check) ─────────
export function computeSections({ worker, fanin, stageReport, watermarkMs }) {
  const derived = deriveWindow(worker, watermarkMs);
  if (derived.state !== "measured") {
    return { state: "not-evaluated", cause: derived.cause, windowSection: { state: "not-evaluated", cause: derived.cause } };
  }
  const win = windowOf({ window: derived.window });
  const workerOnly = workerOnlyReadings(worker, win);
  const wallClock = wallClockComparison(worker, win);
  const generation = generationSemantics(worker, fanin, win);
  const joins = joinFaninToAttempts(worker, fanin, win);
  const generationTrap = falseGroupByGeneration(worker, fanin, win);
  const drift = stageDrift(stageReport, worker, fanin);
  return {
    state: "measured",
    windowSection: derived.window,
    workerOnly,
    wallClock,
    generation,
    joins,
    generationTrap,
    drift,
  };
}

// ── measure (live carriers → frozen artifact) ────────────────────────────────────────────────
export function measure({ mainRoot, root, outPath }) {
  const workerAll = readJsonl(path.join(mainRoot, WORKER_CARRIER));
  if (workerAll === null) throw notEvaluatedError(`carrier unreadable: ${path.join(mainRoot, WORKER_CARRIER)}`);
  const faninAll = readJsonl(path.join(mainRoot, FANIN_CARRIER));
  if (faninAll === null) throw notEvaluatedError(`carrier unreadable: ${path.join(mainRoot, FANIN_CARRIER)}`);

  const worker = workerAll.map(projectWorker);
  const fanin = faninAll.map(projectFanin);

  const tsList = worker.map((r) => ms(r.ts)).filter((x) => x !== null);
  if (!tsList.length) throw notEvaluatedError(`${WORKER_CARRIER} carries no readable ts; the window cannot be bounded`);
  const watermarkMs = Math.max(...tsList);
  let completeStart = dayStart(watermarkMs);
  while (completeStart + DAY_MS > watermarkMs) completeStart -= DAY_MS;
  const lookbackStart = completeStart - (LOOKBACK_DAYS - 1) * DAY_MS;

  const stageReport = readJson(path.join(root, STAGE_REPORT_REL));
  // The drift against the stage report is part of this audit's deliverable: measuring without it
  // would produce an artifact whose own --check refuses (an unnameable drift is not a pass).
  if (!stageReport) throw notEvaluatedError(`stage report unreadable or absent: ${path.join(root, STAGE_REPORT_REL)}`);
  const stageStart = ms(stageReport?.window?.start);
  const stageEnd = ms(stageReport?.window?.end);

  // Worker extract: the whole ranking lookback plus the stage report's window (needed to reproduce
  // that report's own reading). Fan-in extract is bounded after the window is derived.
  const wStart = Math.min(lookbackStart, stageStart ?? lookbackStart);
  const wEnd = Math.max(watermarkMs + 1, stageEnd === null ? watermarkMs + 1 : stageEnd + 1);
  const frozenWorker = worker
    .filter((r) => workerInstants(r).some((t) => t >= wStart && t < wEnd))
    .sort((x, y) => workerSortKey(x).localeCompare(workerSortKey(y)));

  const sections = computeSections({ worker: frozenWorker, fanin: [], stageReport, watermarkMs });
  if (sections.state !== "measured") throw notEvaluatedError(sections.cause);
  const win = windowOf({ window: sections.windowSection });

  // Fan-in extract: the audit window plus the stage report window.
  const fStart = Math.min(win.a, stageStart ?? win.a);
  const fEnd = Math.max(win.b, stageEnd === null ? win.b : stageEnd + 1);
  const frozenFanin = fanin
    .filter((r) => {
      const t = ms(r.ts);
      return t !== null && t >= fStart && t < fEnd;
    })
    .sort((x, y) => faninSortKey(x).localeCompare(faninSortKey(y)));

  // Recompute with the real fan-in extract (the join / generation sections depend on it).
  const full = computeSections({ worker: frozenWorker, fanin: frozenFanin, stageReport, watermarkMs });
  if (full.state !== "measured") throw notEvaluatedError(full.cause);

  const carrierMeta = (carrierRel) => {
    const p = path.join(mainRoot, carrierRel);
    let bytes = null;
    let sha = null;
    try {
      const buf = fs.readFileSync(p);
      bytes = buf.length;
      sha = crypto.createHash("sha256").update(buf).digest("hex");
    } catch {
      /* provenance is best-effort; the frozen rows are the evidence */
    }
    return { path: carrierRel, bytes, sha256AtMeasure: sha };
  };
  const workerTs = worker.map((r) => ms(r.ts)).filter((x) => x !== null);
  const faninTs = fanin.map((r) => ms(r.ts)).filter((x) => x !== null);
  const stagePath = path.join(root, STAGE_REPORT_REL);
  let stageSha = null;
  try {
    stageSha = crypto.createHash("sha256").update(fs.readFileSync(stagePath)).digest("hex");
  } catch {
    stageSha = null;
  }

  // Carrier-wide generation provenance, measured over the WHOLE carrier (not the extract), so the
  // "one token, many attempts" fact is stated at the scale the carrier actually holds. Like the
  // carrier size/sha256 this is a `atMeasure` claim (human-audited), not re-derivable from the
  // frozen rows — the re-derivable generation semantics are in `generation`.
  const carrierGeneration = (rows, fieldOf) => {
    const counts = new Map();
    const tasksOf = new Map();
    for (const r of rows) {
      const k = fieldOf(r);
      if (k === null) continue;
      counts.set(k, (counts.get(k) ?? 0) + 1);
      if (!tasksOf.has(k)) tasksOf.set(k, new Set());
      tasksOf.get(k).add(r.task);
    }
    return {
      distinct: counts.size,
      maxRecordsPerRunId: maxCount(counts),
      top: [...counts.entries()]
        .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
        .slice(0, 5)
        .map(([runId, records]) => ({ runId, records, tasks: tasksOf.get(runId).size })),
    };
  };

  const doc = {
    schema: SCHEMA,
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    generatedBy: "scripts/analysis/goal925-attempt-join.mjs --measure",
    task: "gap-goal925-worker-and-fanin-attempt-join-audit",
    goalAc: "AC-1030",
    definitions: {
      workerPhase: `starts at ${DISPATCH.field} (declared fallback ${DISPATCH.declaredFallback}) and ends at ${WORKER_EXIT.field}; wall_clock_ms is rejected as worker-only because it runs through fan-in`,
      attemptIdentity: "task + the attempt's own boundary [worker_exited_at, fan-in end]; run_id/runId are driver generations and are labels, never keys",
      join: "a fan-in step row joins an attempt iff its ts lies inside exactly one attempt boundary of its task; zero or several candidates answer not-evaluated",
      notEvaluated: "missing carrier, missing boundary field, retention-truncated rows and unjoinable rows are reported as not-evaluated with a named cause and a null value; never 0",
      percentile: "nearest-rank, index = ceil(p/100·n)−1 clamped to [0,n−1] (single source: goal925-stage-coverage.mjs); an empty sample answers null",
      drift: "the stage report is reproduced on its own window first; the drift items then name the definitional difference with numeric deltas",
    },
    sources: {
      worker: {
        ...carrierMeta(WORKER_CARRIER),
        recordsInCarrier: workerAll.length,
        firstRecordAt: workerTs.length ? isoOf(Math.min(...workerTs)) : null,
        lastRecordAt: workerTs.length ? isoOf(Math.max(...workerTs)) : null,
        extracted: frozenWorker.length,
        extractSpan: { start: isoOf(wStart), end: isoOf(wEnd) },
        extractSha256: sha256(stableStringify(frozenWorker)),
        generationAtMeasure: carrierGeneration(worker, (r) => r.runId),
        fields: ["task", "run_id", "ts", "dispatched_at", "started_at", "ended_at", "worker_exited_at", "fanin_ended_at", "wall_clock_ms", "final_state", "adopted_after_exit", "reconstructed"],
      },
      fanin: {
        ...carrierMeta(FANIN_CARRIER),
        recordsInCarrier: faninAll.length,
        firstRecordAt: faninTs.length ? isoOf(Math.min(...faninTs)) : null,
        lastRecordAt: faninTs.length ? isoOf(Math.max(...faninTs)) : null,
        extracted: frozenFanin.length,
        extractSpan: { start: isoOf(fStart), end: isoOf(fEnd) },
        extractSha256: sha256(stableStringify(frozenFanin)),
        generationAtMeasure: carrierGeneration(fanin, (r) => r.runId),
        fields: ["task", "runId", "ts", "event", "step"],
      },
      stageReport: {
        path: STAGE_REPORT_REL,
        sha256AtMeasure: stageSha,
        generatedAt: stageReport?.generatedAt ?? null,
        present: stageReport !== null,
      },
    },
    window: full.windowSection,
    workerOnly: full.workerOnly,
    wallClockVsWorkerOnly: full.wallClock,
    generation: full.generation,
    joins: full.joins,
    generationTrap: full.generationTrap,
    drift: full.drift,
    notEvaluated: [
      ...full.workerOnly.notEvaluated,
      ...full.joins.notEvaluated,
      ...(full.drift.state === "not-evaluated" ? [{ reading: "drift against the stage report", reason: full.drift.cause }] : []),
    ],
    records: { worker: frozenWorker, fanin: frozenFanin },
  };

  const controls = runControls(doc);
  doc.controls = controls;

  const dest = outPath ?? path.join(root, ARTIFACT_REL);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, `${JSON.stringify(doc, null, 1)}\n`);
  return { doc, dest };
}

// ── controls ────────────────────────────────────────────────────────────────────────────────
/**
 * Every control runs on the artifact's OWN frozen records, mutating only in-memory copies. A detector
 * that silently stops working turns its control to `did-not-fire`, and `--check` refuses that.
 */
export function runControls(doc) {
  const worker = doc?.records?.worker;
  const fanin = doc?.records?.fanin;
  const win = windowOf(doc);
  const out = [];
  if (!Array.isArray(worker) || !Array.isArray(fanin) || !win) {
    return [{ id: "controls-runnable", state: "did-not-fire", detail: "the artifact carries no frozen records or no measured window" }];
  }
  const base = joinFaninToAttempts(worker, fanin, win);
  const withRows = base.attempts.filter((a) => a.rows > 0);

  // 1 — a real 1:1 join exists and is named.
  out.push({
    id: "valid-attempt-join",
    state: withRows.length > 0 ? "fired" : "did-not-fire",
    detail: withRows.length
      ? `${withRows.length} attempt(s) in ${win.name} carry a 1:1 containment join; e.g. ${withRows[0].task} rows=${withRows[0].rows} boundary=${withRows[0].exitAt}..${withRows[0].upperAt}`
      : `no attempt in ${win.name} has a fan-in row inside its boundary; the join is unproven, not empty`,
  });

  // 2 — dropping the worker exit boundary must make those rows unjoinable.
  if (withRows.length) {
    const target = withRows[0];
    const targetRec = findAttemptRecord(worker, target);
    const mutated = worker.map((r) => (r === targetRec ? { ...r, workerExitedAt: null } : r));
    const after = joinFaninToAttempts(mutated, fanin, win);
    const targetRows = after.attempts.filter((a) => a.task === target.task).reduce((n, a) => n + a.rows, 0);
    const dropped = base.rows.joined - after.rows.joined;
    out.push({
      id: "missing-attempt-identity",
      state: dropped > 0 && targetRows < target.rows ? "fired" : "did-not-fire",
      detail: `removing ${WORKER_EXIT.field} from ${target.task} dropped ${dropped} joined row(s) (their boundary no longer exists ⇒ not-evaluated)`,
    });
  } else {
    out.push({ id: "missing-attempt-identity", state: "did-not-fire", detail: "no joined attempt to mutate" });
  }

  // 3 — a duplicated boundary must make its rows ambiguous, not silently attributed.
  if (withRows.length) {
    const target = withRows[0];
    const targetRec = findAttemptRecord(worker, target);
    const after = joinFaninToAttempts([...worker, { ...targetRec }], fanin, win);
    out.push({
      id: "ambiguous-attempt-identity",
      state: after.rows.ambiguous >= target.rows && after.rows.joined <= base.rows.joined ? "fired" : "did-not-fire",
      detail: `duplicating ${target.task}'s boundary [${target.exitAt}..${target.upperAt}] produced ambiguous=${after.rows.ambiguous} and joined ${after.rows.joined} (was ${base.rows.joined})`,
    });
  } else {
    out.push({ id: "ambiguous-attempt-identity", state: "did-not-fire", detail: "no joined attempt to duplicate" });
  }

  // 4 — the false group-by-generation join must actually misattribute real rows here.
  const trap = doc?.generationTrap ?? falseGroupByGeneration(worker, fanin, win);
  const trapLive = trap && trap.state === "measured" && trap.disagreements > 0;
  out.push({
    id: "false-group-by-generation",
    state: trapLive ? "fired" : "did-not-fire",
    detail: trapLive
      ? `the (task, runId) 'latest attempt' rule misattributes ${trap.disagreements} of ${trap.rows} real fan-in row(s); the containment join is the one that survives`
      : `the generation-keyed rule did not disagree on this extract (rows=${trap?.rows}, disagreements=${trap?.disagreements}) — the control proves nothing here`,
  });

  // 5 — wall_clock_ms is strictly larger than the worker phase on real records.
  const wc = doc?.wallClockVsWorkerOnly;
  const inflationFires = wc && wc.state === "measured" && wc.allWallClockAtLeastWorkerOnly && wc.strictlyGreater > 0;
  out.push({
    id: "wall-clock-inflation",
    state: inflationFires ? "fired" : "did-not-fire",
    detail: inflationFires
      ? `wall_clock_ms ≥ worker-only on all ${wc.n} shared record(s) and strictly greater on ${wc.strictlyGreater}; p50 inflation ${wc.inflationMs.p50} ms — it is not the worker phase`
      : `no measurable inflation on this extract (n=${wc?.n ?? 0}); the control proves nothing here`,
  });

  // 6 — a row outside every boundary claimed as joined must be rejected.
  const fabricated = fabricatedJoin(worker, fanin, win, base);
  const fabricatedViolations = fabricated ? verifyJoins(fabricated, fanin, win) : [];
  out.push({
    id: "unjoinable-claimed-as-joined",
    state: fabricatedViolations.length > 0 ? "fired" : "did-not-fire",
    detail: fabricatedViolations.length
      ? `a fabricated join was rejected: ${fabricatedViolations[0]}`
      : "a fabricated join passed verification — the join records are not falsifiable",
  });

  // 7 — substituting another field for the exit instant must change the reading.
  const wo = doc?.workerOnly;
  const substituted = substitutedExitReading(worker, win);
  const fires = wo && substituted && (substituted.n !== wo.n || substituted.p50 !== wo.p50);
  out.push({
    id: "exit-field-substitution",
    state: fires ? "fired" : "did-not-fire",
    detail: fires
      ? `using the terminal instant instead of ${WORKER_EXIT.field} gives n=${substituted.n} p50=${substituted.p50} vs the declared n=${wo.n} p50=${wo.p50} — the declared field is load-bearing`
      : `substituting the terminal instant did not change the reading (n=${wo?.n}, p50=${wo?.p50}) — the declared field claim is unproven`,
  });

  return out;
}

/** The frozen record a joined attempt was built from (boundary compared as instants, not strings). */
function findAttemptRecord(worker, attempt) {
  const exitMs = ms(attempt.exitAt);
  return worker.find((r) => r.task === attempt.task && ms(r.workerExitedAt) === exitMs);
}

/** Build a join section that claims a row no boundary contains (in-memory only). */
function fabricatedJoin(worker, fanin, win, base) {
  const attempts = base.attempts.map((a) => ({ ...a }));
  if (!attempts.length) return null;
  const rowsIn = fanin.filter((r) => {
    const t = ms(r.ts);
    return t !== null && t >= win.a && t < win.b;
  });
  const orphan = rowsIn.find((r) => !attempts.some((a) => a.task === r.task && ms(r.ts) >= ms(a.exitAt) && ms(r.ts) <= ms(a.upperAt)));
  if (!orphan) return null;
  const host = attempts.find((a) => a.task !== orphan.task) ?? attempts[0];
  host.rows = (host.rows ?? 0) + 1;
  return { ...base, attempts, rows: { ...base.rows, joined: base.rows.joined + 1 } };
}

/** The worker-only reading computed from the record's terminal instant instead of its exit. */
function substitutedExitReading(worker, win) {
  const values = [];
  for (const r of worker) {
    const t = ms(r.endedAt) ?? ms(r.ts);
    const d = ms(r.dispatchedAt) ?? ms(r.startedAt);
    if (t === null || d === null) continue;
    if (t < win.a || t >= win.b) continue;
    values.push(t - d);
  }
  const q = quantiles(values);
  return { n: q.n, p50: q.n ? q.p50 : null };
}

// ── check ──────────────────────────────────────────────────────────────────────────────────
export function check(root) {
  const artifactPath = path.join(root, ARTIFACT_REL);
  const doc = readJson(artifactPath);
  if (!doc) {
    return { code: 3, evaluated: false, reason: `artifact absent or unreadable: ${ARTIFACT_REL}` };
  }
  if (doc.schema !== SCHEMA) {
    return { code: 1, evaluated: false, violations: [`artifact schema is ${JSON.stringify(doc.schema)}, expected ${JSON.stringify(SCHEMA)}`] };
  }
  const watermarkMs = ms(doc?.sources?.worker?.lastRecordAt);
  if (watermarkMs === null) {
    return { code: 3, evaluated: false, reason: "artifact records no carrier watermark (sources.worker.lastRecordAt); the window cannot re-derive" };
  }
  const worker = doc?.records?.worker;
  const fanin = doc?.records?.fanin;
  if (!Array.isArray(worker) || !Array.isArray(fanin)) {
    return { code: 3, evaluated: false, reason: "artifact carries no frozen records; nothing to re-derive from" };
  }

  const stagePath = path.join(root, STAGE_REPORT_REL);
  const stageReport = readJson(stagePath);
  if (!stageReport) {
    return { code: 3, evaluated: false, reason: `stage report absent or unreadable: ${STAGE_REPORT_REL} (the drift cannot be named)` };
  }

  const violations = [];
  const recordedStageSha = doc?.sources?.stageReport?.sha256AtMeasure ?? null;
  let currentStageSha = null;
  try {
    currentStageSha = crypto.createHash("sha256").update(fs.readFileSync(stagePath)).digest("hex");
  } catch {
    currentStageSha = null;
  }
  if (recordedStageSha && currentStageSha && recordedStageSha !== currentStageSha) {
    violations.push(
      `STALE: ${STAGE_REPORT_REL} changed since this artifact was measured (recorded sha ${recordedStageSha.slice(0, 12)}, current ${currentStageSha.slice(0, 12)}) — re-run --measure, do not accept the old drift`,
    );
  }

  const recomputed = computeSections({ worker, fanin, stageReport, watermarkMs });
  if (recomputed.state !== "measured") {
    return { code: 3, evaluated: false, reason: `the window does not re-derive from the frozen records: ${recomputed.cause}` };
  }

  // 1. Every section must re-derive from the frozen records (tamper-evident), including the controls.
  const workspace = { ...doc, records: { worker, fanin } };
  const recomputedControls = runControls(workspace);
  const sections = [
    ["window", recomputed.windowSection],
    ["workerOnly", recomputed.workerOnly],
    ["wallClockVsWorkerOnly", recomputed.wallClock],
    ["generation", recomputed.generation],
    ["joins", recomputed.joins],
    ["generationTrap", recomputed.generationTrap],
    ["drift", recomputed.drift],
    ["controls", recomputedControls],
  ];
  for (const [key, expected] of sections) {
    if (stableStringify(doc[key]) !== stableStringify(expected)) {
      violations.push(`section "${key}" does not re-derive from the artifact's frozen records (the recorded numbers are not the evidence)`);
    }
  }

  // The frozen extract must hash to what measure recorded: editing a row in place is visible even
  // when the summary sections are edited to match.
  for (const [key, rows] of [
    ["worker", worker],
    ["fanin", fanin],
  ]) {
    const recorded2 = doc?.sources?.[key]?.extractSha256 ?? null;
    if (typeof recorded2 !== "string") violations.push(`sources.${key}.extractSha256 is missing; the frozen extract is not pinned`);
    else if (recorded2 !== sha256(stableStringify(rows))) {
      violations.push(`sources.${key}.extractSha256 does not match the frozen rows (the evidence was edited after measure)`);
    }
    const declared = doc?.sources?.[key]?.extracted;
    if (declared !== rows.length) violations.push(`sources.${key}.extracted=${declared} but the frozen rows number ${rows.length}`);
  }

  // 2. Structural invariants that do not depend on the re-derivation succeeding.
  const win = windowOf(doc);
  if (!win) {
    violations.push("window is not measured (an absent window is not a pass)");
  } else {
    if (!(win.a < win.b)) violations.push(`window ${win.name} has a non-positive length`);
    const d = doc.window?.derivation;
    if (!d?.rule) violations.push("window carries no derivation rule");
    if (d?.exitField !== WORKER_EXIT.field) violations.push(`window.derivation.exitField=${JSON.stringify(d?.exitField)} is not ${WORKER_EXIT.field}`);
    if (!Array.isArray(d?.ranked) || !d.ranked.length) violations.push("window.derivation.ranked is empty; the day choice is unexplained");
    else if (!d.ranked.some((r) => r.day === d.chosen && r.exits > 0)) violations.push("window.derivation.chosen is not a ranked day with a worker exit");
  }

  const wo = doc.workerOnly ?? {};
  if (wo.state === "measured") {
    if (!(wo.n > 0)) violations.push("workerOnly is measured with n=0 (an empty sample cannot be measured)");
    for (const k of ["p50", "p90", "p95"]) if (typeof wo[k] !== "number") violations.push(`workerOnly.${k} is not a number while measured`);
    if (wo.sourcesUsed?.worker_exited_at !== wo.n) {
      violations.push(`workerOnly.sourcesUsed.worker_exited_at=${wo.sourcesUsed?.worker_exited_at} but n=${wo.n} (every sample must come from ${WORKER_EXIT.field})`);
    }
    if (String(wo.field ?? "").includes("wall_clock")) {
      violations.push("workerOnly.field names wall_clock_ms; that field is fan-in inclusive and cannot be the worker phase");
    }
    if (wo.sourcesUsed && wo.sourcesUsed.dispatched_at + wo.sourcesUsed.started_at !== wo.n) {
      violations.push("workerOnly.sourcesUsed dispatch sources do not add up to n");
    }
  } else if (wo.state === "not-evaluated") {
    for (const k of ["p50", "p90", "p95"]) if (wo[k] !== null) violations.push(`workerOnly.${k} must be null when not-evaluated (never 0)`);
    if (!(doc.notEvaluated ?? []).some((n) => String(n.reading ?? "").includes("worker-only"))) {
      violations.push("workerOnly is not-evaluated with no named cause");
    }
  } else {
    violations.push(`workerOnly.state=${JSON.stringify(wo.state)} is not a known state`);
  }

  const joins = doc.joins ?? {};
  if (joins.runIdUsedAsJoinKey !== false) violations.push("joins.runIdUsedAsJoinKey must be false (run_id/runId are generations)");
  if (!joins.attemptIdentity?.fields?.length) violations.push("joins.attemptIdentity names no fields");
  if (joins.attempts?.length && joins.windowAttempts !== joins.attempts.length) {
    violations.push(`joins.windowAttempts=${joins.windowAttempts} disagrees with attempts.length=${joins.attempts.length}`);
  }
  if (Array.isArray(joins.attempts) && !joins.attempts.every((a, i, arr) => i === 0 || ms(arr[i - 1].exitAt) <= ms(a.exitAt))) {
    violations.push("joins.attempts is not ordered by worker exit");
  }
  if (win) violations.push(...verifyJoins(joins, fanin, win));

  const wall = doc.wallClockVsWorkerOnly ?? {};
  if (wall.state === "measured") {
    if (wall.allWallClockAtLeastWorkerOnly !== true) {
      violations.push("wall_clock_ms is smaller than the worker phase on some record; the reading's direction is unexplained");
    }
    if (!(wall.strictlyGreater > 0)) {
      violations.push("wall_clock_ms is never strictly greater than the worker phase; the 'fan-in inclusive' claim is unproven on this extract");
    }
  }

  const gen = doc.generation ?? {};
  if (gen.verdict?.runIdIsAttemptIdentity !== false) violations.push("generation.verdict must state runIdIsAttemptIdentity:false");
  if (gen.worker?.window && gen.worker.window.attempts > 0 && gen.worker.window.distinctRunIds === null) {
    violations.push("generation.worker.window.distinctRunIds is null while attempts exist");
  }

  // 3. The drift must be named with numeric deltas, on a reproduced report.
  const drift = doc.drift ?? {};
  if (drift.state === "not-evaluated") {
    violations.push(`drift is not-evaluated (${drift.cause ?? "no cause named"}); the AC requires a named drift`);
  } else {
    if (drift.reproduction?.state !== "reproduced") {
      violations.push(`drift.reproduction.state=${JSON.stringify(drift.reproduction?.state)}; the stage report's own window must re-derive before any drift is claimed`);
    }
    const items = Array.isArray(drift.items) ? drift.items : [];
    if (items.length < 2) violations.push("drift names fewer than 2 items");
    for (const it of items) {
      if (it.state !== "diverged") violations.push(`drift item ${it.id} state=${JSON.stringify(it.state)} (expected diverged)`);
      if (!it.reported || !it.rederived) violations.push(`drift item ${it.id} does not name both the reported and the rederived reading`);
      if (it.id === "worker-session-duration-field" && it.deltaMs?.p50 === null) {
        violations.push("drift item worker-session-duration-field has no numeric p50 delta");
      }
    }
  }

  // 4. Every control must fire on the artifact's own records.
  const controls = Array.isArray(doc.controls) ? doc.controls : [];
  if (!controls.length) violations.push("artifact records no controls");
  for (const c of controls) if (c.state !== "fired") violations.push(`CONTROL-DID-NOT-FIRE ${c.id}: ${c.detail}`);

  return {
    code: violations.length ? 1 : 0,
    evaluated: true,
    window: doc.window,
    workerOnly: { state: wo.state, n: wo.n, p50: wo.p50, p90: wo.p90, p95: wo.p95, field: wo.field },
    wallClock: wall.state === "measured" ? { n: wall.n, p50: wall.wallClock?.p50, inflationP50: wall.inflationMs?.p50 } : { state: wall.state },
    joins: { attempts: joins.windowAttempts, rows: joins.rows, runIdUsedAsJoinKey: joins.runIdUsedAsJoinKey },
    drift: Array.isArray(drift.items) ? drift.items.map((i) => ({ id: i.id, state: i.state, deltaMs: i.deltaMs })) : [],
    controls,
    violations,
  };
}

// ── cli ────────────────────────────────────────────────────────────────────────────────────
function repoRootFromScript() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
}

function usage() {
  return [
    "usage: node scripts/analysis/goal925-attempt-join.mjs --check [--root <repo>] [--json]",
    "       node scripts/analysis/goal925-attempt-join.mjs --selfcheck [--root <repo>] [--json]",
    "       node scripts/analysis/goal925-attempt-join.mjs --measure --main-root <workspace> [--root <repo>] [--out <path>]",
    "",
    "  --check       re-derive the committed artifact from its frozen records, re-run every control",
    "  --selfcheck   run only the controls against the committed artifact",
    "  --measure     read the live .quay carriers under --main-root and write the artifact",
    "  --root        repo root holding docs/analysis (default: this script's two parents)",
    "  --main-root   live checkout whose .quay/ holds the carriers (required by --measure; never hardcoded)",
    "  --out         measure output path (default: <root>/docs/analysis/goal925-attempt-join.json)",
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
      console.error("goal925-attempt-join: --measure requires --main-root <workspace> (the live checkout holding .quay/)");
      return 2;
    }
    try {
      const { doc, dest } = measure({ mainRoot: path.resolve(mainRoot), root, outPath: flagValue(argv, "--out") });
      const summary = {
        ok: true,
        artifact: dest,
        window: doc.window,
        workerOnly: { state: doc.workerOnly.state, n: doc.workerOnly.n, p50: doc.workerOnly.p50 },
        joins: { attempts: doc.joins.windowAttempts, rows: doc.joins.rows },
        drift: doc.drift.items.map((i) => ({ id: i.id, state: i.state })),
        controls: doc.controls.map((c) => ({ id: c.id, state: c.state })),
      };
      console.log(JSON.stringify(summary, null, 1));
      return doc.controls.every((c) => c.state === "fired") ? 0 : 1;
    } catch (e) {
      if (e?.code === "NOT_EVALUATED") {
        console.error(`goal925-attempt-join: not evaluated — ${e.message}`);
        return 3;
      }
      throw e;
    }
  }

  if (mode === "selfcheck") {
    const doc = readJson(path.join(root, ARTIFACT_REL));
    if (!doc) {
      console.error(`NOT-EVALUATED: artifact absent or unreadable: ${ARTIFACT_REL}`);
      return 3;
    }
    const controls = runControls(doc);
    const ok = controls.length > 0 && controls.every((c) => c.state === "fired");
    if (json) console.log(JSON.stringify({ ok, controls }, null, 1));
    else if (!ok) for (const c of controls) if (c.state !== "fired") console.error(`CONTROL-DID-NOT-FIRE ${c.id}: ${c.detail}`);
    else console.log(JSON.stringify({ ok: true, controls: controls.length }));
    return ok ? 0 : 1;
  }

  const result = check(root);
  if (json) {
    console.log(JSON.stringify({ ok: result.code === 0, ...result }, null, 1));
  } else if (result.code === 0) {
    console.log(
      JSON.stringify({
        ok: true,
        window: result.window.name,
        workerOnly: result.workerOnly,
        wallClock: result.wallClock,
        joins: result.joins,
        drift: result.drift,
        controls: result.controls.length,
      }),
    );
  } else if (result.code === 3) {
    console.error(`NOT-EVALUATED: ${result.reason}`);
  } else {
    for (const v of result.violations) console.error(`VIOLATION: ${v}`);
  }
  return result.code;
}

/**
 * Main-module detection by REAL path. `path.resolve(argv[1])` alone is not enough: when the script
 * is invoked through an absolute symlinked path (this workspace's `/home/yale/work/...` worktrees
 * are symlinks to `/data/home/yale/work/...`), the ESM loader realpaths `import.meta.url` while
 * `argv[1]` keeps the symlink, the two disagree, and the process exits 0 having run NOTHING — a
 * silent pass that looks like a green criterion (hard rule 3b). Compare realpaths.
 */
function isMainModule() {
  const entry = process.argv[1];
  if (!entry) return false;
  const self = fileURLToPath(import.meta.url);
  try {
    return fs.realpathSync(entry) === fs.realpathSync(self);
  } catch {
    return path.resolve(entry) === path.resolve(self);
  }
}

if (isMainModule()) {
  // ⛔ Never `process.exit()` right after a large console.log: exit() truncates a piped stdout at
  // the pipe buffer (~64 KiB). Set exitCode and let the event loop drain the write.
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error(`NOT-EVALUATED: ${e && e.stack ? e.stack : e}`);
    process.exitCode = 3;
  }
}
