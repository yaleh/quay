#!/usr/bin/env node
// GOAL-918 / P1 — META-COST-DECOMPOSITION (read-only instrument).
//
// ── WHAT IT ANSWERS ──────────────────────────────────────────────────────────────────────────────
// AC-966 recorded "360 → 82". That number is easy to mis-read as "the loop made 4.4x fewer LLM
// calls". It is not: it is FINDING EXECUTIONS over a frozen replay corpus (360 finding instances;
// 278 carried the same fingerprint+revision and were not executed; 82 were). This task separates the
// cost that number belongs to from the cost people mean when they say "LLM calls", and prices each
// layer on the production carriers:
//
//   L0  mechanical readings      every meta round collects readings and runs the criterion gates —
//                                paid whether or not the semantic half runs
//   L0b per-tick fixed cost      the ring's per-invocation overhead outside meta (GOAL-921 S1:
//                                `ready-pool-check --apply` at zero promotions)
//   L1  pre-LLM digest gate      `readingsDigest()` + `shouldJudge()`: readings unchanged ⇒ the
//                                semantic half is SKIPPED (a skip, recorded as its own state)
//   L2  LLM semantic half        the semantic probe spawn (readings that did change, or the floor)
//   L3  post-LLM incremental     `scanFindingsIncremental()`: duplicate findings are not re-executed
//                                (production flag OFF; the 360/82 reading is its replay)
//
// ── 口径 (definitions, fixed BEFORE any number is read) ──────────────────────────────────────────
// * Window: half-open [start, end) in UTC, closed and literal (`MEASURED_WINDOW`) — a window that
//   moves with the carrier makes the artifact un-recheckable. Every source records its own coverage
//   inside it (`sources[].coverage`); a reading is only taken over the hours its carrier covers.
// * n / P50 / P95: nearest-rank on the recorded sample (index = floor(p·(n−1)) on the sorted list),
//   over the recorded values only. A group with no recorded values is `not-evaluated`, NEVER 0.
// * META EXECUTION identity (checked every run):
//       executions = judged + skipped-unchanged + mechanical-only + failed-before-LLM + failed-after-spawn
//   A round whose Fact carries no `meta-driver` value (5,000+ no-op driver ticks) is NOT an execution
//   and never enters the identity.
// * LLM CALLS: a call is counted only where the carrier shows the probe was spawned. For meta that
//   is `judged` (verified, no `semantic` field — the semantic half returned) PLUS failures that
//   happened AFTER the spawn (`unparseable probe output`, `probe 违约`); failures whose reason is
//   `readings failed` happen BEFORE any LLM and are counted separately. ⛔ The two are never merged.
// * TOKENS: a real measured token count exists only where a carrier records one. The meta/goal
//   carriers record wall time and outcomes, not usage ⇒ `not-evaluated` with a reason (⛔ not 0).
// * DUPLICATE ANALYSIS: the AC-966 replay reports finding-level duplicates (278/360). The production
//   carrier reports finding records appended (one per executed finding), never "duplicates skipped"
//   because the incremental flag is OFF in production ⇒ that saving is NOT realised today.
// * "MISSED RISK": enumerated, not summarised. Each dimension of the readings that does NOT enter the
//   digest is named with why, and each unresolved risk carries its three-valued state.
//
// ── WHAT THE NEGATIVE ARM CAN AND CANNOT CATCH (say it out loud) ────────────────────────────────
// `--check` reds when: a required section/value is missing; the meta execution identity no longer
// holds; a rate does not equal its own numerator/denominator; P50 > P95; a numeric group has no n or
// no unit; the AC-966 reading is stated as anything but finding executions; the replay artifact on
// disk no longer says 360/82/equivalence; the AC-966 carrier task no longer states that reading
// verbatim; a recommendation claims to be implemented or lacks its boundary; a digest-excluded
// dimension has no why; a `not-evaluated` token block has no reason; or a live carrier contradicts
// the artifact over the SAME closed window.
// It CANNOT catch a fabricated carrier reading that is internally consistent: the carriers are
// runtime state, not in-repo state. That is why `--check` re-derives from them when it can and
// reports `NOT-EVALUATED` (never "pass") for every reading it could not re-read.
//
// ── USAGE ──────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal918-meta-cost.mjs --check [--json]
//       Validate the checked-in artifact + every in-repo cross-reading; re-derive from carriers when
//       they are readable. Exit 0 = no violation (unreadable carrier ⇒ NOT-EVALUATED, not pass),
//       1 = violation(s), named, 3 = artifact/carriers unreadable (not evaluated).
//   node scripts/analysis/goal918-meta-cost.mjs --rebuild [--carriers <dir>] [--out <path>]
//       Re-measure the carriers and rewrite the artifact. `--carriers` defaults to `<root>/.quay`
//       (a task worktree's `.quay` holds only config.yml — pass the live main checkout's `.quay`).
//
// ⛔ STRUCTURAL SANDBOX: reads only. The only write is the artifact under `--rebuild`.
// ⛔ It writes no config, changes no threshold, starts no worker and runs no experiment (the task's
//   DO-NOT list).

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

export const SCHEMA = "quay.goal918-meta-cost";
export const VERSION = 1;
export const ARTIFACT_REL = "docs/analysis/goal918-meta-cost.json";
export const REPLAY_REL = "docs/analysis/meta-incremental-replay.json";
export const AC966_TASK_REL = "tasks/gap-meta-incremental-finding-fingerprint.md";
export const PRODUCTION_SOURCE_REL = "plugin/scripts/meta-driver.ts";

/** The closed window this profile measures. Literal on purpose: recomputing it from the live
 *  carriers would move the window whenever a carrier grows, and an artifact whose window moves is
 *  not re-checkable. Chosen so that every ring carrier has records inside it; sources that start
 *  later keep a `partial` coverage block instead of being back-filled. */
export const MEASURED_WINDOW = {
  id: "measured",
  start: "2026-12-13T00:00:00.000Z",
  end: "2026-12-20T00:00:00.000Z",
  why:
    "7 closed days after every ring carrier starts (meta starts 2026-12-12T02:53Z) and before the artifact is written; the goal-round carrier's first record is 2026-12-16T15:11Z, so its reading is recorded with head coverage missing rather than being back-filled or dropped",
};

export const SOURCES = [
  { id: "meta-round", rel: ".quay/meta-driver-round.jsonl", ring: "meta", kind: "jsonl" },
  { id: "goal-round", rel: ".quay/goal-round.jsonl", ring: "goal", kind: "jsonl" },
  { id: "quality-round", rel: ".quay/quality-round.jsonl", ring: "quality", kind: "jsonl" },
  { id: "routine-findings", rel: ".quay/routine-findings.jsonl", ring: "findings", kind: "jsonl" },
  { id: "ready-pool-overhead-ab", rel: ".quay/ready-pool-apply-overhead-ab.json", ring: "goal921", kind: "point" },
  { id: "goal-criteria-parallel-ab", rel: ".quay/goal-criteria-parallel-ab.json", ring: "goal921", kind: "point" },
];

const HOUR_MS = 3600 * 1000;

/** Every reading the artifact prints is keyed to one of these. `--check` reds on an unknown id. */
export const UNITS = {
  durationMs: {
    unit: "milliseconds",
    statistic: "n / P50 / P95 (nearest-rank) over the RECORDED samples of that group",
    denominator:
      "the group's own recorded samples — a group's n is printed beside it; ⛔ never the round count of another group",
  },
  call: {
    unit: "LLM probe spawns",
    statistic: "count over the closed window",
    denominator: "coveredHours of the source carrier (perDay = calls / coveredHours × 24)",
  },
  skipRate: {
    unit: "ratio",
    statistic: "skippedByDigest / (judged + skippedByDigest)",
    denominator:
      "EXCLUDES failed-before-LLM rounds: those never reached the gate's decision, so counting them in the denominator would understate the gate",
  },
  token: {
    unit: "tokens (input/output as the carrier records them)",
    statistic: "n / P50 / P95 / sum over the recorded samples",
    denominator: "the recorded samples of the one routine that records usage; ⛔ not extrapolated to other rings",
  },
  findingInstance: {
    unit: "finding instances",
    statistic: "count",
    denominator:
      "one replay corpus instance (AC-966) or one appended finding record (production); it is NOT an LLM call",
  },
  round: {
    unit: "routine executions",
    statistic: "count",
    denominator: "Fact-bearing records only; no-op driver ticks are excluded",
  },
};

// ── small helpers ────────────────────────────────────────────────────────────────────────────────

function readJsonl(file) {
  const buf = fs.readFileSync(file);
  const text = buf.toString("utf8");
  const lines = text.split("\n");
  const records = [];
  let parseErrors = 0;
  for (const line of lines) {
    if (!line) continue;
    try {
      records.push(JSON.parse(line));
    } catch {
      parseErrors += 1;
    }
  }
  return {
    records,
    parseErrors,
    bytes: buf.length,
    sha256: createHash("sha256").update(buf).digest("hex"),
  };
}

function sha256File(file) {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

/** Nearest-rank percentile on an already-filtered numeric sample. `null` for an empty sample —
 *  never 0 (hard rule 3b: "not measured" must not look like "measured, and it was zero"). */
export function percentile(values, p) {
  const xs = values.filter((v) => typeof v === "number" && Number.isFinite(v)).sort((a, b) => a - b);
  if (!xs.length) return null;
  const idx = Math.min(xs.length - 1, Math.max(0, Math.floor(p * (xs.length - 1))));
  return xs[idx];
}

export function stats(values) {
  const xs = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  if (!xs.length) return { n: 0, p50: null, p95: null, min: null, max: null, sum: null };
  const sorted = [...xs].sort((a, b) => a - b);
  return {
    n: sorted.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    min: sorted[0],
    max: sorted[sorted.length - 1],
    sum: sorted.reduce((a, b) => a + b, 0),
  };
}

function utc8(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const shifted = new Date(d.getTime() + 8 * HOUR_MS);
  return shifted.toISOString().replace("Z", "+08:00");
}

function renderWindow(w) {
  return {
    id: w.id,
    start: w.start,
    end: w.end,
    hours: (Date.parse(w.end) - Date.parse(w.start)) / HOUR_MS,
    utc: { start: w.start, end: w.end },
    utc8: { start: utc8(w.start), end: utc8(w.end) },
    why: w.why,
  };
}

/** Fact-bearing assertions on the recorded records. A record without a `ts` cannot be placed in a
 *  window; it is counted, not silently dropped. */
function tsOf(r) {
  return typeof r?.ts === "string" && !Number.isNaN(Date.parse(r.ts)) ? r.ts : null;
}

function inWindow(records, w) {
  const lo = Date.parse(w.start);
  const hi = Date.parse(w.end);
  const inside = [];
  let undated = 0;
  for (const r of records) {
    const t = tsOf(r);
    if (t === null) {
      undated += 1;
      continue;
    }
    const ms = Date.parse(t);
    if (ms >= lo && ms < hi) inside.push(r);
  }
  return { inside, undated };
}

function coverageOf(records, w) {
  let first = null;
  let last = null;
  for (const r of records) {
    const t = tsOf(r);
    if (t === null) continue;
    if (first === null || t < first) first = t;
    if (last === null || t > last) last = t;
  }
  if (first === null) {
    return { state: "absent", firstRecord: null, lastRecord: null, coveredHours: 0, missingHeadHours: null, missingTailHours: null, reason: "the carrier has no datable record" };
  }
  const ws = Date.parse(w.start);
  const we = Date.parse(w.end);
  const overlapStart = Math.max(ws, Date.parse(first));
  const overlapEnd = Math.min(we, Date.parse(last));
  const coveredHours = Math.max(0, (overlapEnd - overlapStart) / HOUR_MS);
  const missingHeadHours = Math.max(0, (Date.parse(first) - ws) / HOUR_MS);
  const missingTailHours = Math.max(0, (we - Date.parse(last)) / HOUR_MS);
  const state = missingHeadHours === 0 && missingTailHours === 0 ? "full" : coveredHours > 0 ? "partial" : "absent";
  return {
    state,
    firstRecord: first,
    lastRecord: last,
    coveredHours: round2(coveredHours),
    missingHeadHours: round2(missingHeadHours),
    missingTailHours: round2(missingTailHours),
    reason:
      state === "full"
        ? "the carrier covers the closed window end to end"
        : state === "partial"
          ? `the carrier does not cover the whole closed window (${round2(missingHeadHours)}h head, ${round2(missingTailHours)}h tail missing) ⇒ readings are taken over its covered hours only`
          : "the carrier has no record inside the closed window",
  };
}

function round2(x) {
  return typeof x === "number" && Number.isFinite(x) ? Math.round(x * 100) / 100 : null;
}

function round4(x) {
  return typeof x === "number" && Number.isFinite(x) ? Math.round(x * 10000) / 10000 : null;
}

function perDay(count, coveredHours) {
  if (!coveredHours) return null;
  return round2((count / coveredHours) * 24);
}

function metaFacts(records) {
  const out = [];
  for (const r of records) {
    for (const f of r.facts ?? []) {
      if (f && f.name === "meta-driver") out.push({ record: r, fact: f, value: f.value ?? {} });
    }
  }
  return out;
}

// ── measurement: meta ring (L0/L1/L2/L3) ────────────────────────────────────────────────────────

export function measureMeta(records, window) {
  const { inside, undated } = inWindow(records, window);
  const facts = metaFacts(inside);

  const groups = { judged: [], skippedByDigest: [], mechanicalOnly: [], failedBeforeLlm: [], failedAfterSpawn: [] };
  const digestsOnJudged = [];
  const incremental = { readings: 0, enabled: 0, disabled: 0, disabledReason: null };
  const durations = {};

  for (const { fact, value } of facts) {
    const semantic = value.semantic;
    if (fact.state === "failed") {
      const reason = String(fact.reason ?? "");
      if (reason.startsWith("readings failed")) groups.failedBeforeLlm.push({ fact, value });
      else groups.failedAfterSpawn.push({ fact, value });
    } else if (semantic === "skipped-unchanged") {
      groups.skippedByDigest.push({ fact, value });
    } else if (semantic === "mechanical-only") {
      groups.mechanicalOnly.push({ fact, value });
    } else {
      groups.judged.push({ fact, value });
    }
    if (typeof value.durationMs === "number") {
      const key = fact.state === "failed" ? "failed" : semantic === "skipped-unchanged" ? "skippedByDigest" : semantic === "mechanical-only" ? "mechanicalOnly" : "judged";
      (durations[key] ??= []).push(value.durationMs);
    }
    if (groups.judged[groups.judged.length - 1]?.value === value && typeof value.digest === "string") {
      digestsOnJudged.push(value.digest);
    }
    if (value.incrementalFindings && typeof value.incrementalFindings === "object") {
      incremental.readings += 1;
      if (value.incrementalFindings.enabled === true) incremental.enabled += 1;
      else {
        incremental.disabled += 1;
        if (!incremental.disabledReason && typeof value.incrementalFindings.disabledReason === "string") {
          incremental.disabledReason = value.incrementalFindings.disabledReason;
        }
      }
    }
  }

  const executions = facts.length;
  const judged = groups.judged.length;
  const skippedByDigest = groups.skippedByDigest.length;
  const mechanicalOnly = groups.mechanicalOnly.length;
  const failedBeforeLlm = groups.failedBeforeLlm.length;
  const failedAfterSpawn = groups.failedAfterSpawn.length;
  const llmAttempted = judged + failedAfterSpawn;
  const identityTotal = judged + skippedByDigest + mechanicalOnly + failedBeforeLlm + failedAfterSpawn;

  // Digest gate: every recorded digest, and the (un)recorded wake cause.
  const recordedDigests = new Set();
  for (const { value } of facts) if (typeof value.digest === "string") recordedDigests.add(value.digest);

  const wake = digestWakeBounds(facts);

  const cov = coverageOf(records, window);
  const dJudged = stats(durations.judged ?? []);
  const dSkipped = stats(durations.skippedByDigest ?? []);
  const dFailed = stats(durations.failed ?? []);
  const deltaMedian = dJudged.p50 !== null && dSkipped.p50 !== null ? dJudged.p50 - dSkipped.p50 : null;

  return {
    window: window.id,
    recordsInWindow: inside.length,
    recordsUndated: undated,
    coverage: cov,
    executions: {
      total: executions,
      byOutcome: {
        judged,
        skippedByDigest,
        mechanicalOnly,
        failedBeforeLlm,
        failedAfterSpawn,
      },
      identity: {
        holds: executions === identityTotal,
        formula: "executions = judged + skippedByDigest + mechanicalOnly + failedBeforeLlm + failedAfterSpawn",
        left: executions,
        right: identityTotal,
      },
    },
    llm: {
      attempted: llmAttempted,
      verified: judged,
      failedAfterSpawn,
      failedBeforeLlm,
      perDay: perDay(llmAttempted, cov.coveredHours),
      denominator: `coveredHours=${cov.coveredHours} of the meta-round carrier in the closed window`,
    },
    digestGate: {
      evaluated: judged + skippedByDigest,
      skipped: skippedByDigest,
      skipRate: judged + skippedByDigest > 0 ? round4(skippedByDigest / (judged + skippedByDigest)) : null,
      uniqueDigestsRecorded: recordedDigests.size,
      digestRecordedOnJudgedRounds: digestsOnJudged.length,
      wakeCause: {
        state: "not-evaluated",
        reason:
          "the meta-driver carrier records `digest` on the SKIPPED rounds (and on failures) but not on a successful judged round — `runMetaRoundInner` returns `value` built from `base`, which has no `digest` field. So for the rounds that actually spent an LLM call, whether the gate was woken by a CHANGED digest or by the 24h judge floor is not recorded. It cannot be reconstructed from the carrier.",
        lowerBounds: wake,
      },
    },
    durations: {
      unit: "durationMs",
      judged: { ...dJudged, note: "whole round = mechanical readings + the LLM half" },
      skippedByDigest: { ...dSkipped, note: "mechanical readings only (the LLM half was skipped)" },
      failed: { ...dFailed, note: "mixed pre/post-spawn failures" },
      deltaMedianMs: { value: deltaMedian, boundary: "difference of group medians, NOT a paired per-round measurement — the same round is never measured both ways" },
    },
    incrementalFindingsFlag: {
      readings: incremental.readings,
      enabled: incremental.enabled,
      disabled: incremental.disabled,
      disabledReason: incremental.disabledReason,
      state: incremental.readings === 0 ? "not-evaluated" : incremental.enabled === 0 ? "off-in-production" : "enabled-in-production",
    },
  };
}

/** Lower bounds on the gate's wake cause, from the one invariant the carrier does support:
 *  a skipped round proves the persisted state digest equals the digest it printed. Between two
 *  such anchors sit J judged rounds; the last of them wrote the state the next anchor printed.
 *  - digest changed across the segment ⇒ at least ONE judged round was change-woken.
 *  - digest unchanged across the segment ⇒ the LAST judged round was floor-woken.
 *  With J > 1 the rest stay unknown; with J = 1 the attribution is exact. */
export function digestWakeBounds(facts) {
  let lastAnchor = null;
  let pending = 0;
  const out = { changeWokenAtLeast: 0, floorWokenAtLeast: 0, segments: 0, pendingAtEnd: 0, exactSegments: 0, basis: "skip-anchor segments; see digestWakeBounds()" };
  for (const { fact, value } of facts) {
    const isSkip = fact.state !== "failed" && value.semantic === "skipped-unchanged";
    const isJudged = fact.state !== "failed" && value.semantic === undefined;
    if (isJudged) {
      pending += 1;
      continue;
    }
    if (!isSkip || typeof value.digest !== "string") continue;
    if (pending > 0) {
      out.segments += 1;
      if (pending === 1) out.exactSegments += 1;
      if (lastAnchor !== null && value.digest !== lastAnchor) out.changeWokenAtLeast += 1;
      else out.floorWokenAtLeast += 1;
    }
    pending = 0;
    lastAnchor = value.digest;
  }
  out.pendingAtEnd = pending;
  return out;
}

// ── measurement: goal ring ─────────────────────────────────────────────────────────────────────

export function measureGoal(records, window) {
  const { inside } = inWindow(records, window);
  const cov = coverageOf(records, window);
  const ringFacts = [];
  const factNames = {};
  for (const r of inside) {
    for (const f of r.facts ?? []) {
      factNames[f.name] = (factNames[f.name] ?? 0) + 1;
      if (f.name === "goal-ring" && f.value) ringFacts.push(f.value);
    }
  }
  const phaseSamples = {};
  const criterionCounts = [];
  for (const v of ringFacts) {
    if (typeof v.criterionCount === "number") criterionCounts.push(v.criterionCount);
    for (const p of v.phases ?? []) {
      if (p && typeof p.name === "string" && typeof p.durationMs === "number") {
        (phaseSamples[p.name] ??= []).push(p.durationMs);
      }
    }
  }
  const phases = Object.entries(phaseSamples)
    .map(([name, xs]) => ({ name, ...stats(xs) }))
    .sort((a, b) => (b.sum ?? 0) - (a.sum ?? 0));
  const totalPhaseMs = stats(ringFacts.map((v) => (v.phases ?? []).reduce((a, p) => a + (typeof p?.durationMs === "number" ? p.durationMs : 0), 0)));

  return {
    window: window.id,
    recordsInWindow: inside.length,
    coverage: cov,
    facts: factNames,
    ringFacts: ringFacts.length,
    criterionCount: stats(criterionCounts),
    phases: { unit: "durationMs", byName: phases, total: { ...totalPhaseMs, note: "sum of the phases the carrier recorded for one ring round" } },
    llm: {
      state: "not-evaluated",
      reason:
        "the goal-round carrier prices PHASES, not model invocations: the criteria phase runs shell gate commands (`gateCriterion`), and no goal-round Fact records a model-call count, a token count or a probe spawn. Its cost is therefore reported as mechanical phase duration, and LLM calls for this ring are not evaluable from this carrier.",
    },
  };
}

// ── measurement: quality ring (the one ring that records tokens) ───────────────────────────────

export function measureQuality(records, window) {
  const { inside } = inWindow(records, window);
  const cov = coverageOf(records, window);
  const factNames = {};
  const durByFact = {};
  const osd = { facts: 0, modelCalls: [], tokens: [], cost: [], wall: [], zeroUsageCount: 0 };
  let poolJudgeFired = 0;
  let poolJudgeSkipped = 0;
  let taskSemanticCompleted = 0;
  let taskSemanticSelected = 0;

  for (const r of inside) {
    for (const f of r.facts ?? []) {
      factNames[f.name] = (factNames[f.name] ?? 0) + 1;
      const v = f.value ?? {};
      if (typeof v.durationMs === "number") (durByFact[f.name] ??= []).push(v.durationMs);
      if (f.name === "pool-quality-judge") {
        if (v.fired === true) poolJudgeFired += 1;
        else poolJudgeSkipped += 1;
      }
      if (f.name === "task-semantic") {
        if (typeof v.scan?.completed === "number") taskSemanticCompleted += v.scan.completed;
        else if (typeof v.completed === "number") taskSemanticCompleted += v.completed;
        if (typeof v.scan?.selected === "number") taskSemanticSelected += v.scan.selected;
        else if (typeof v.selected === "number") taskSemanticSelected += v.selected;
      }
      if (f.name === "open-semantic-discovery") {
        osd.facts += 1;
        if (typeof v.model_calls === "number") osd.modelCalls.push(v.model_calls);
        const t = v.tokens;
        if (t && typeof t === "object" && typeof t.input === "number" && typeof t.output === "number") {
          if (t.input + t.output > 0) osd.tokens.push({ input: t.input, output: t.output });
          else osd.zeroUsageCount += 1;
        }
        if (typeof v.cost_usd === "number") osd.cost.push(v.cost_usd);
        if (typeof v.wall_ms === "number") osd.wall.push(v.wall_ms);
      }
    }
  }

  const durationGroups = Object.entries(durByFact)
    .map(([name, xs]) => ({ name, ...stats(xs) }))
    .sort((a, b) => (b.sum ?? 0) - (a.sum ?? 0));

  return {
    window: window.id,
    recordsInWindow: inside.length,
    coverage: cov,
    facts: factNames,
    durationGroups: { unit: "durationMs", byRoutine: durationGroups },
    llmBearing: [
      {
        routine: "open-semantic-discovery",
        state: "measured",
        what: "model_calls + tokens{cache-read aware input, output} + cost_usd are recorded per round",
        facts: osd.facts,
      },
      {
        routine: "pool-quality-judge",
        state: "count-only",
        what: "the carrier records `fired` (a judge was invoked) but no model-call count, no tokens and no duration",
        fired: poolJudgeFired,
        skipped: poolJudgeSkipped,
      },
      {
        routine: "task-semantic",
        state: "count-only",
        what: "the carrier records how many task sections were extracted this round; no call/token count",
        selected: taskSemanticSelected,
        completed: taskSemanticCompleted,
      },
    ],
    openSemanticDiscovery: {
      facts: osd.facts,
      modelCalls: stats(osd.modelCalls),
      inputTokens: stats(osd.tokens.map((t) => t.input)),
      outputTokens: stats(osd.tokens.map((t) => t.output)),
      costUsd: stats(osd.cost),
      wallMs: stats(osd.wall),
      zeroUsageRounds: osd.zeroUsageCount,
      note: "zero-usage rounds are counted separately and never mixed into the token percentiles (a round that reported {input:0,output:0} is not a cheap round, it is one whose usage was not reported)",
    },
  };
}

// ── measurement: finding pipeline (production finding executions) ──────────────────────────────

export function measureFindings(records, window) {
  const { inside } = inWindow(records, window);
  const cov = coverageOf(records, window);
  const kinds = {};
  const findingsByRoutine = {};
  let filingRounds = 0;
  let filedTotal = 0;
  let rejectedTotal = 0;
  let dedupNonEmpty = 0;
  for (const r of inside) {
    kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
    if (r.kind === "finding") findingsByRoutine[r.routine] = (findingsByRoutine[r.routine] ?? 0) + 1;
    if (r.kind === "filing-round") {
      filingRounds += 1;
      if (Array.isArray(r.filed)) filedTotal += r.filed.length;
      if (Array.isArray(r.rejected)) rejectedTotal += r.rejected.length;
    }
    if (Array.isArray(r.dedup_state) && r.dedup_state.length) dedupNonEmpty += 1;
  }
  return {
    window: window.id,
    recordsInWindow: inside.length,
    coverage: cov,
    byKind: kinds,
    findingExecutions: { total: kinds.finding ?? 0, byRoutine: findingsByRoutine, unit: "findingInstance" },
    filing: { rounds: filingRounds, filed: filedTotal, rejected: rejectedTotal },
    duplicateMarking: {
      recordsWithDedupState: dedupNonEmpty,
      state: dedupNonEmpty > 0 ? "present" : "not-evaluated",
      reason:
        "the routine-findings carrier records dedup STATE per filing round, not a count of duplicates that were skipped; the only layer that skips duplicates is the meta-driver incremental scan, whose production flag is off (see rings.meta.incrementalFindingsFlag)",
    },
  };
}

// ── measurement: in-repo cross-readings (AC-966 replay, GOAL-921 A/B, production source) ───────

export function readReplay(root) {
  const file = path.join(root, REPLAY_REL);
  if (!fs.existsSync(file)) return { state: "absent", reason: `cannot read ${REPLAY_REL}` };
  let d;
  try {
    d = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    return { state: "unreadable", reason: `${REPLAY_REL}: ${e.message}` };
  }
  const full = d.full ?? {};
  const inc = d.incremental ?? {};
  const corpus = d.corpus ?? {};
  return {
    state: "read",
    sha256: sha256File(file),
    path: REPLAY_REL,
    corpus: { rounds: corpus.rounds ?? null, findings: corpus.findings ?? null, instancesByKind: corpus.instancesByKind ?? null },
    full: { executions: full.executions ?? null, roundsWithExecution: full.roundsWithExecution ?? null, p95WallMs: full.p95WallMs ?? null },
    incremental: { executions: inc.executions ?? null, roundsWithExecution: inc.roundsWithExecution ?? null, p95WallMs: inc.p95WallMs ?? null },
    reductions: d.reductions ?? null,
    equivalence: d.equivalence ?? null,
    thresholds: d.thresholds ?? null,
    verdict: d.verdict ?? null,
    maintainReasons: d.maintainReasons ?? null,
    measurementLimits: d.measurementLimits ?? null,
    wallP95Note: d.wallP95Note ?? null,
    threeRound: d.threeRound
      ? { window: d.threeRound.window ?? null, rounds: (d.threeRound.rounds ?? []).map((r) => ({ corpusRound: r.corpusRound, counts: r.counts })) }
      : null,
  };
}

function readPointCarrier(dir, filename) {
  const file = path.join(dir, filename);
  const rel = `.quay/${filename}`;
  if (!fs.existsSync(file)) return { state: "absent", reason: `cannot read ${rel}` };
  try {
    const d = JSON.parse(fs.readFileSync(file, "utf8"));
    return { state: "read", sha256: sha256File(file), path: rel, value: d };
  } catch (e) {
    return { state: "unreadable", reason: `${rel}: ${e.message}` };
  }
}

/** The digest vocabulary is a DECLARED table here and anchored to the production source on every
 *  check: each entry's `anchor` must appear literally in one of the digest's own source files (the
 *  composition lives in `meta-driver.ts` and in the two extracted part modules it re-exports).
 *  That keeps this instrument from drifting into a second, stale copy of the digest's shape — the
 *  declared `field` is documentation, the `anchor` is the thing that can go red. */
export const DIGEST_PARTS = [
  { id: "criteria", field: "<AC id>:<status>:<verdict>:<cause>", anchor: '${c.id}:${c.status}:${c.verdict}:${c.cause ?? "-"}', inDigest: true, why: "an AC verdict/status change is the conclusion itself" },
  { id: "divergences", field: "<id>:<kind>:<handler.state>:<recurrenceEvaluated>", anchor: '${d.id}:${d.kind}:${d.handler?.state ?? "no-handler"}:${d.recurrenceEvaluated === false ? "u" : "e"}', inDigest: true, why: "a divergence changing kind or handler state changes what must be done" },
  { id: "draft", field: "draft goal id set / draft:none / draft:not-evaluated", anchor: "draft:${r.id}", inDigest: true, why: "a draft goal appearing or being adjudicated is a conclusion change" },
  { id: "drv", field: "<kind>:<running>:<carrierUnreadable>:<lastRoundOutcome>", anchor: "drv:${d.kind}:${run}:${unread}:${outcome}", inDigest: true, why: "a driver going down/up or a round ending failed changes the disposition" },
  { id: "sync", field: "<lastEvent>:<lastDocToDevelop>", anchor: 'sync:${readings.syncHealth.lastEvent ?? "none"}:${readings.syncHealth.lastDocToDevelop ?? "unknown"}', inDigest: true, why: "the sync half failing is the blocking fact" },
  { id: "sync-refusal", field: "<state>:<cause.reason>", anchor: "sync-refusal:${state}:${reason}", inDigest: true, why: "a sustained take-develop refusal is a blocking fact that the two fields above do not show" },
  { id: "meta", field: "<meta record id>:<status>", anchor: "meta:${m.id}:${m.status}", inDigest: true, why: "a new message from the human must wake the semantic half" },
  { id: "inert", field: "inert checker names / inert:not-evaluated:<cause>", anchor: "inert:${n}", inDigest: true, why: "a guard appearing/disappearing is a conclusion change" },
  { id: "sig", field: "<key>:<crossed 0|1|u>", anchor: "sig:${s.key}", inDigest: true, why: "only crossing a threshold changes what the round should do" },
  { id: "focus", field: "the human focus text or `none`", anchor: 'focus:${readings.focus ?? "none"}', inDigest: true, why: "the human steering text is the one input that changes only when a human edits it" },
  { id: "actfail-state", field: "u | unt | none | crossed-empty", anchor: "actfail-state:", inDigest: true, why: "an unreadable/absent aggregate must not look like a healthy one" },
  { id: "actfail-x", field: "<aggregate signature>", anchor: "actfail-x:${s}", inDigest: true, why: "a newly crossed action-failure aggregate is a conclusion change" },
  { id: "parked", field: "parked-passed ids / parked:none / parked:u", anchor: "parked-passed:${id}", inDigest: true, why: "which parked tasks are ready to unpark is the action" },
  { id: "nhparking", field: "needs-human stale ids / nhparking:none / nhparking:u", anchor: '"nhparking:u"', inDigest: true, why: "a needs-human hold going stale is the action" },
  { id: "goaloutcome", field: "<action>[:<goal id>][:pending:<draftGoalId>] / goaloutcome:u:<cause>", anchor: "goaloutcome:${", inDigest: true, why: "an escalation reaching (or leaving) the human is a conclusion change" },
];

/** Source files the declared digest vocabulary must be found in. The composition is in
 *  `meta-driver.ts`; the parking and goal-outcome parts live in the modules it re-exports. */
export const DIGEST_SOURCE_FILES = [
  "plugin/scripts/meta-driver.ts",
  "plugin/scripts/meta-parking-readings.ts",
  "plugin/scripts/meta-goal-outcome-disposition.ts",
];

export const DIGEST_EXCLUSIONS = [
  {
    field: "timeSeries[].count",
    inDigest: false,
    why: "it increments on most rounds; putting it in the digest would make the change test always-unequal and the gate would never skip (hard rule 4 推论一)",
    riskOfMissing: "an increase that has not crossed a threshold is not re-judged by the LLM until it crosses; by design, but it means 'creeping' growth is invisible to the semantic half",
  },
  {
    field: "timeSeries[].skippedAbortedRounds / .value",
    inDigest: false,
    why: "the streak counter moves with every aborted round while crossed/value already carries the decision-relevant bit",
    riskOfMissing: "a metric drifting through aborted rounds without crossing is not re-analysed",
  },
  {
    field: "drivers[].carrierRecords / .staleSecs / .consecutiveFailedRounds",
    inDigest: false,
    why: "all three move every round; only running/carrierUnreadable/lastRoundOutcome carry a conclusion",
    riskOfMissing: "a carrier growing while healthy never wakes the LLM (intended); a driver degrading SLOWLY is only visible when its terminal state flips",
  },
  {
    field: "draftGoals[].ageDays",
    inDigest: false,
    why: "it changes every day; the id set already enters, so appearance/adjudication is covered",
    riskOfMissing: "a draft goal growing arbitrarily old is not re-judged (the age itself never wakes the half)",
  },
  {
    field: "divergences[].repeatCount / .lastRecommendation",
    inDigest: false,
    why: "repeatCount increments every round; the recommendation text is derived guidance, not the reading",
    riskOfMissing: "a divergence repeating more often, or its recommendation text changing, does not wake the LLM — only kind/handler.state/recurrenceEvaluated do",
  },
  {
    field: "actionRecordFailures.recordsScanned / .sessions / .count / .scannedAt",
    inDigest: false,
    why: "scan metadata changes every round; only the crossed aggregates' signatures enter",
    riskOfMissing: "an aggregate approaching its threshold but not crossing it is not re-judged",
  },
  {
    field: "parking.parked.counts / .needsHuman.counts",
    inDigest: false,
    why: "counts move with the pool; the NAMED ids enter instead",
    riskOfMissing: "a parked set whose membership does not change but whose counts move is not re-judged",
  },
  {
    field: "evidenceRestored / evidenceKept / evidenceSkipped (settlement)",
    inDigest: false,
    why: "settlement results are a per-round side effect of reading, not a reading that changes the disposition",
    riskOfMissing: "a large evidence settlement is not re-analysed; only its effect on the readings above can wake the half",
  },
  {
    field: "goalCount / criterionCount / divergenceCount",
    inDigest: false,
    why: "cardinalities are already implied by the enumerated parts",
    riskOfMissing: "count-only changes are invisible — but the enumeration covers every counted object's identity/verdict",
  },
];

export function measureGoal921(carriersDir) {
  const ready = readPointCarrier(carriersDir, "ready-pool-apply-overhead-ab.json");
  const criteria = readPointCarrier(carriersDir, "goal-criteria-parallel-ab.json");
  const out = { state: "read", carriers: {} };
  if (ready.state === "read") {
    const d = ready.value;
    out.carriers.readyPoolApplyOverhead = {
      state: "read",
      path: ready.path,
      sha256: ready.sha256,
      at: d.at ?? null,
      producedAt: d.producerBinding?.producedAt ?? null,
      input: d.input ? { task_files: d.input.task_files ?? null, digest: d.input.digest ?? null, statuses: d.input.statuses ?? null } : null,
      before: d.before ? { wall_ms: d.before.wall_ms ?? null, git_spawns: d.before.git_spawns ?? null, git_show_calls: d.before.git_show_calls ?? null, promotions_applied: d.before.promotions_applied ?? null } : null,
      after: d.after ? { wall_ms: d.after.wall_ms ?? null, git_spawns: d.after.git_spawns ?? null, git_show_calls: d.after.git_show_calls ?? null, max_dup_git_show_per_path: d.after.max_dup_git_show_per_path ?? null, cat_file_batch_used: d.after.cat_file_batch_used ?? null, promotions_applied: d.after.promotions_applied ?? null } : null,
      parity: d.parity ? { keys_compared: d.parity.keys_compared ?? null, mismatches: d.parity.mismatches ?? null } : null,
    };
    const b = out.carriers.readyPoolApplyOverhead.before;
    const a = out.carriers.readyPoolApplyOverhead.after;
    out.carriers.readyPoolApplyOverhead.direction = {
      wallReduced: b && a && typeof b.wall_ms === "number" && typeof a.wall_ms === "number" ? a.wall_ms < b.wall_ms : null,
      spawnsReduced: b && a && typeof b.git_spawns === "number" && typeof a.git_spawns === "number" ? a.git_spawns < b.git_spawns : null,
    };
  } else {
    out.carriers.readyPoolApplyOverhead = { state: ready.state, reason: ready.reason };
  }
  if (criteria.state === "read") {
    const d = criteria.value;
    out.carriers.goalCriteriaParallel = {
      state: "read",
      path: criteria.path,
      sha256: criteria.sha256,
      verdict: d.verdict ?? null,
      reason: d.reason ?? null,
      arms: Array.isArray(d.arms) ? d.arms.map((a) => ({ n: a.n ?? null, criteria_count: a.criteria_count ?? null, criteria_phase_ms: a.criteria_phase_ms ?? null, timeout_count: a.timeout_count ?? null })) : null,
    };
  } else {
    out.carriers.goalCriteriaParallel = { state: criteria.state, reason: criteria.reason };
  }
  return out;
}

/** The production source anchor for the two mechanisms this artifact prices. Read, not imported:
 *  `--check` must run under plain node (no type stripping), so it verifies the SURFACE it depends on
 *  (the exported symbols and the literal anchors of the digest's declared parts), not the runtime
 *  behaviour. */
export function readProductionSource(root) {
  const required = {
    "plugin/scripts/meta-driver.ts": [
      "export function readingsDigest(",
      "export function shouldJudge(",
      "export function scanFindingsIncremental(",
      "export function readingsDigestPartsForDraftGoals(",
      "incrementalFindings",
    ],
    "plugin/scripts/meta-parking-readings.ts": ["export function readingsDigestPartsForParking("],
    "plugin/scripts/meta-goal-outcome-disposition.ts": ["export function readingsDigestPartsForGoalOutcomeDisposition("],
  };
  const texts = {};
  const missingFiles = [];
  for (const rel of DIGEST_SOURCE_FILES) {
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) {
      missingFiles.push(rel);
      continue;
    }
    texts[rel] = fs.readFileSync(file, "utf8");
  }
  const combined = Object.values(texts).join("\n");
  const missingSymbols = [];
  for (const [rel, symbols] of Object.entries(required)) {
    const text = texts[rel];
    if (text === undefined) continue;
    for (const s of symbols) if (!text.includes(s)) missingSymbols.push(`${rel}:${s}`);
  }
  const missingDigestAnchors = DIGEST_PARTS.filter((p) => !combined.includes(p.anchor)).map((p) => p.id);
  return {
    state: missingFiles.length || missingSymbols.length || missingDigestAnchors.length ? "incomplete" : "read",
    files: DIGEST_SOURCE_FILES,
    sha256: Object.fromEntries(Object.entries(texts).map(([rel, text]) => [rel, createHash("sha256").update(text).digest("hex")])),
    missingFiles,
    missingSymbols,
    missingDigestAnchors,
  };
}

export function readAc966Carrier(root) {
  const file = path.join(root, AC966_TASK_REL);
  if (!fs.existsSync(file)) return { state: "absent", reason: `cannot read ${AC966_TASK_REL}` };
  const text = fs.readFileSync(file, "utf8");
  const lines = text.split("\n");
  // Line-anchored: the reading must appear on ONE physical line of an AC bullet (rule 2 — a mention
  // in prose or a comment is not a reading).
  const line = lines.find((l) => l.includes("duplicate") && l.includes("360"));
  const m = line ? line.match(/(\d+)\s*条实例中\s*(\d+)\s*条判 duplicate 不执行、(\d+)\s*条执行/) : null;
  return {
    state: m ? "read" : "missing-reading",
    path: AC966_TASK_REL,
    sha256: sha256File(file),
    instances: m ? Number(m[1]) : null,
    duplicate: m ? Number(m[2]) : null,
    executed: m ? Number(m[3]) : null,
    line: line ? line.trim().slice(0, 400) : null,
  };
}

// ── artifact assembly ──────────────────────────────────────────────────────────────────────────

export function buildArtifact(root, carriersDir, opts = {}) {
  const window = MEASURED_WINDOW;
  const sources = [];
  const loaded = {};

  for (const s of SOURCES) {
    const file = path.join(carriersDir, path.basename(s.rel));
    if (!fs.existsSync(file)) {
      sources.push({ id: s.id, rel: s.rel, ring: s.ring, state: "absent", reason: `no ${s.rel} under the carrier directory` });
      continue;
    }
    if (s.kind === "jsonl") {
      const j = readJsonl(file);
      loaded[s.id] = j.records;
      sources.push({
        id: s.id,
        rel: s.rel,
        ring: s.ring,
        state: "read",
        sha256: j.sha256,
        bytes: j.bytes,
        records: j.records.length,
        parseErrors: j.parseErrors,
        coverage: coverageOf(j.records, window),
      });
    } else {
      const raw = fs.readFileSync(file);
      let at = null;
      try {
        at = JSON.parse(raw.toString("utf8")).at ?? null;
      } catch {
        /* recorded as a parse error downstream */
      }
      sources.push({ id: s.id, rel: s.rel, ring: s.ring, state: "read", sha256: createHash("sha256").update(raw).digest("hex"), bytes: raw.length, pointReadingAt: at, note: "point reading (a carrier snapshot), not a time series — it is not windowed" });
    }
  }

  const meta = loaded["meta-round"] ? measureMeta(loaded["meta-round"], window) : { state: "not-evaluated", reason: "meta-round carrier absent" };
  const goal = loaded["goal-round"] ? measureGoal(loaded["goal-round"], window) : { state: "not-evaluated", reason: "goal-round carrier absent" };
  const quality = loaded["quality-round"] ? measureQuality(loaded["quality-round"], window) : { state: "not-evaluated", reason: "quality-round carrier absent" };
  const findings = loaded["routine-findings"] ? measureFindings(loaded["routine-findings"], window) : { state: "not-evaluated", reason: "routine-findings carrier absent" };

  const replay = readReplay(root);
  const goal921 = measureGoal921(carriersDir);
  const production = readProductionSource(root);
  const ac966 = readAc966Carrier(root);

  const ac966Reading = {
    metric: "finding-executions",
    notMetric: "llm-invocations",
    statement:
      "AC-966's 360 → 82 is a FINDING-EXECUTION count on a frozen replay corpus: of 360 finding instances, 278 were duplicate (same fingerprint+revision) and were not executed; 82 were executed. It is not a reduction of LLM calls, and it is not a production reading — the production flag is off.",
    full: replay.state === "read" ? replay.full.executions : ac966.executed !== null ? null : null,
    incremental: replay.state === "read" ? replay.incremental.executions : null,
    duplicate: replay.state === "read" && replay.full.executions !== null && replay.incremental.executions !== null ? replay.full.executions - replay.incremental.executions : null,
    corpus: replay.state === "read" ? replay.corpus : null,
    equivalence: replay.state === "read" ? replay.equivalence : null,
    verdict: replay.state === "read" ? replay.verdict : null,
    source: replay.state === "read" ? REPLAY_REL : null,
    carrierTask: ac966.state === "read" ? { path: AC966_TASK_REL, instances: ac966.instances, duplicate: ac966.duplicate, executed: ac966.executed } : { path: AC966_TASK_REL, state: ac966.state },
    production: meta.incrementalFindingsFlag ?? { state: "not-evaluated" },
  };

  const tokens = {
    openSemanticDiscovery:
      quality.openSemanticDiscovery && quality.openSemanticDiscovery.facts > 0
        ? {
            state: "measured",
            window: window.id,
            source: ".quay/quality-round.jsonl (open-semantic-discovery facts)",
            n: quality.openSemanticDiscovery.inputTokens.n,
            modelCallSamples: quality.openSemanticDiscovery.modelCalls.n,
            modelCalls: quality.openSemanticDiscovery.modelCalls.sum,
            inputTokens: {
              n: quality.openSemanticDiscovery.inputTokens.n,
              p50: quality.openSemanticDiscovery.inputTokens.p50,
              p95: quality.openSemanticDiscovery.inputTokens.p95,
              sum: quality.openSemanticDiscovery.inputTokens.sum,
            },
            outputTokens: {
              n: quality.openSemanticDiscovery.outputTokens.n,
              p50: quality.openSemanticDiscovery.outputTokens.p50,
              p95: quality.openSemanticDiscovery.outputTokens.p95,
              sum: quality.openSemanticDiscovery.outputTokens.sum,
            },
            costUsd: quality.openSemanticDiscovery.costUsd.sum,
            zeroUsageRounds: quality.openSemanticDiscovery.zeroUsageRounds,
          }
        : { state: "not-evaluated", reason: "no recorded token sample in the measured window" },
    meta: {
      state: "not-evaluated",
      reason:
        "the meta-driver carrier records the round's wall duration and outcome, never a usage block; the semantic probe's tokens are not persisted anywhere in this workspace's carriers",
    },
    goal: {
      state: "not-evaluated",
      reason: "the goal-round carrier records phase durations only; no goal-ring Fact carries a usage block",
    },
    qualityOtherRoutines: {
      state: "not-evaluated",
      reason: "only open-semantic-discovery persists its usage; pool-quality-judge and task-semantic record counts, not tokens",
    },
  };

  const duplicates = {
    replay:
      replay.state === "read"
        ? {
            instances: replay.corpus.findings,
            fullExecutions: replay.full.executions,
            incrementalExecutions: replay.incremental.executions,
            duplicate: replay.full.executions !== null && replay.incremental.executions !== null ? replay.full.executions - replay.incremental.executions : null,
            reduction: replay.reductions?.executions ?? null,
            roundsWithExecution: { full: replay.full.roundsWithExecution, incremental: replay.incremental.roundsWithExecution },
            semanticRoundsReduction: replay.reductions?.semanticRounds ?? null,
            wallP95Reduction: replay.reductions?.wallP95 ?? null,
            verdict: replay.verdict,
            unit: "findingInstance",
          }
        : { state: "not-evaluated", reason: replay.reason },
    production: {
      incrementalEnabledRounds: meta.incrementalFindingsFlag?.enabled ?? null,
      incrementalDisabledRounds: meta.incrementalFindingsFlag?.disabled ?? null,
      duplicatedFindingExecutionsAvoided: meta.incrementalFindingsFlag?.enabled ? "not-evaluated" : 0,
      note:
        "with the flag off, production executes every finding it finds; the 278 skipped instances exist only in the replay. Reporting 0 avoided executions here is a MEASURED zero (no round enabled the scan), not a missing reading.",
    },
  };

  const answer = {
    question: "成本下降发生在哪一层、是否以遗漏风险为代价",
    verdict: buildAnswer(meta, goal, quality, duplicates, tokens),
    layers: [
      { id: "L0", name: "mechanical readings (meta round)", reading: meta.durations?.skippedByDigest, state: meta.durations ? "measured" : "not-evaluated" },
      { id: "L0b", name: "per-tick fixed cost (ready-pool --apply, GOAL-921 S1)", reading: goal921.carriers.readyPoolApplyOverhead, state: goal921.carriers.readyPoolApplyOverhead?.state ?? "not-evaluated" },
      { id: "L1", name: "pre-LLM digest gate", reading: meta.digestGate, state: meta.digestGate ? "measured" : "not-evaluated" },
      { id: "L2", name: "LLM semantic half", reading: { attempted: meta.llm?.attempted, durations: meta.durations?.judged, tokens: tokens.meta }, state: meta.llm ? "measured" : "not-evaluated" },
      { id: "L3", name: "post-LLM incremental finding scan", reading: duplicates, state: replay.state === "read" ? "measured-replay-only" : "not-evaluated" },
    ],
  };

  const recommendations = [
    {
      id: "R1-enable-incremental-in-production",
      status: "recommendation-only",
      implemented: false,
      what: "Enable `--incremental-findings` on the resident meta driver so duplicate findings stop re-running the filing chain.",
      conditions: [
        "the AC-966 启用路径's own precondition: a tasks/h window plus all four guardrails (first-landing rate, rework, regression, human intervention) at matched complexity",
        "the replay verdict must be re-read after the flag is on: the current verdict is `maintain` (execution reduction passes, wall P95 does not)",
      ],
      risks: [
        "a skipped duplicate is skipped on (fingerprint + revision); if the thing that changed is not in the fingerprint, the change is missed — the scan's own `reopen`/`evidence-change` states are the mitigation",
        "the wall cost is not reduced by this layer (replay wall P95 −0.54%): the saving is executed-work, not time",
      ],
      expectedBenefit: duplicates.replay.instances
        ? `${duplicates.replay.duplicate}/${duplicates.replay.instances} finding instances not re-executed (${Math.round(duplicates.replay.reduction * 1000) / 10}%), rounds-with-execution ${duplicates.replay.roundsWithExecution.full} → ${duplicates.replay.roundsWithExecution.incremental}`
        : "not-evaluated",
      boundary: "pre-LLM incremental filtering is NOT what this recommendation enables; it is a post-LLM filter and is priced from a replay corpus, not from production",
    },
    {
      id: "R2-pre-llm-incremental-filter",
      status: "recommendation-only",
      implemented: false,
      what: "A pre-LLM incremental filter (do not even re-collect/re-digest dimensions whose content-addressed identity is unchanged) — the task's '前置增量是否可行' question, answered as a suggestion only.",
      conditions: [
        "the wake cause must first be recorded on judged rounds (R3) — without it the upper bound of any pre-LLM filter is unmeasurable",
        "each reading dimension needs a content-addressed identity whose revision changes exactly when the conclusion changes; today only `readingsDigest` (one hash over all parts) exists, so a per-dimension skip cannot be built on it",
        "a replay carrier must prove the per-dimension equivalence exactly as the AC-966 replay does for findings",
      ],
      risks: [
        "a pre-LLM skip hides the reading from the model entirely; a missed conclusion-relevant change is silent (hard rule 3b) — much sharper than the post-LLM duplicate skip, which at least keeps the finding in the ledger",
        "the mechanical half is the dominant cost (median ~408s vs ~164s of LLM), so a pre-LLM filter that does not cut READING collection would save little",
      ],
      expectedBenefit: {
        state: "not-evaluated",
        reason:
          "the share of rounds woken by a CHANGED digest is not recorded (wakeCause is not-evaluated), so the population a pre-LLM filter could skip has no measured size",
      },
      boundary: "suggestion only — this task implements nothing here (its Proposal says so); no production default, threshold or config is touched",
    },
    {
      id: "R3-record-the-wake-cause",
      status: "recommendation-only",
      implemented: false,
      what: "Record `digest` and the gate's decision reason on SUCCESSFUL judged rounds too (the failure and skip paths already carry `digest`).",
      conditions: ["a one-line change in the success path's `value` (not done here)"],
      risks: ["none to correctness — the digest is already computed before the gate; this only persists it"],
      expectedBenefit: {
        state: "measured",
        reading: "0 of the judged rounds in the window carry `digest`; the wake cause of every one of them is currently unobservable",
      },
      boundary: "observability, not a cost reduction; it is what makes R2 measurable",
    },
  ];

  const hypotheses = [
    {
      id: "F1-mechanical-half-dominates-meta-round",
      claim:
        "the meta round's dominant cost is the mechanical readings half, not the LLM: the skipped group's median round (LLM absent) is ~7 min, and the judged group's median is only ~2.7 min longer",
      status: "hypothesis",
      evidence: {
        skippedMedianMs: meta.durations?.skippedByDigest?.p50 ?? null,
        judgedMedianMs: meta.durations?.judged?.p50 ?? null,
        deltaMedianMs: meta.durations?.deltaMedianMs?.value ?? null,
        n: { skipped: meta.durations?.skippedByDigest?.n ?? null, judged: meta.durations?.judged?.n ?? null },
      },
      needsVerification:
        "the two groups are different rounds, not one round measured with and without the LLM; a paired `--no-llm` run on the same readings is the controlled measurement, and it was NOT run here",
    },
    {
      id: "F2-finding-executions-are-not-llm-calls",
      claim:
        "the 360 → 82 reduction is finding-level, and its LLM saving is indirect: the replay's semantic-round count falls 68.0% while wall P95 falls only 0.54%",
      status: "hypothesis",
      evidence: {
        fullExecutions: duplicates.replay.fullExecutions ?? null,
        incrementalExecutions: duplicates.replay.incrementalExecutions ?? null,
        semanticRoundsReduction: duplicates.replay.semanticRoundsReduction ?? null,
        wallP95Reduction: duplicates.replay.wallP95Reduction ?? null,
      },
      needsVerification: "the wall tail is measured on a replay instrument (docs/analysis/meta-incremental-replay.json), not on the production driver",
    },
    {
      id: "F3-production-does-not-pay-the-L3-saving",
      claim: "the incremental finding scan was never enabled in production, so no production round realised the L3 saving",
      status: "hypothesis",
      evidence: { enabled: meta.incrementalFindingsFlag?.enabled ?? null, disabled: meta.incrementalFindingsFlag?.disabled ?? null, disabledReason: meta.incrementalFindingsFlag?.disabledReason ?? null },
      needsVerification: "a production window with the flag ON is required; this artifact only proves the flag's state on the carrier, not what enabling it would cost",
    },
  ];

  const missedRisk = {
    digestExclusions: DIGEST_EXCLUSIONS,
    digestParts: DIGEST_PARTS,
    wakeCauseUnrecorded: {
      state: meta.digestGate?.wakeCause?.state ?? "not-evaluated",
      judgedWithoutDigest: meta.digestGate?.digestRecordedOnJudgedRounds ?? null,
      judged: meta.executions?.byOutcome?.judged ?? null,
      lowerBounds: meta.digestGate?.wakeCause?.lowerBounds ?? null,
    },
    incrementalScan: {
      evidenceChange: { state: "handled", why: "a new revision of the same fingerprint is executed, not skipped (scanFindingsIncremental ⇒ evidence-change)" },
      reopen: { state: "handled", why: "a prior outcome whose landing target is closed/unreadable is re-executed, not skipped (⇒ reopen)" },
      collision: { state: "handled", why: "a short-fingerprint collision keeps both digests and processes both" },
      ruleVersionRebase: { state: "handled", why: "a fingerprint-version change clears dispositions and re-scans (never silently reuses the old outcome)" },
      productionOff: { state: "measured", why: "no production round enabled the scan in the window ⇒ no production risk is being taken, and no production saving is being earned" },
    },
    notEvaluatedRisks: [
      { risk: "a conclusion-relevant change that does not move any digest part", state: "not-evaluated", why: "the digest's exclusion table is declared from the production composition path; whether some reading outside it could have changed a conclusion is not measurable without a replay of the readings against the judge" },
      { risk: "a duplicate finding whose evidence changed in a way the fingerprint does not capture", state: "not-evaluated", why: "requires a corpus where the same fingerprint carries changed evidence; the replay's equivalence.equal proves the corpus it had, not all corpora" },
    ],
  };

  const methodLimits = [
    "TOKENS: only `open-semantic-discovery` persists usage; the meta and goal rings record wall time and outcomes, so their tokens are `not-evaluated` (⛔ not 0).",
    "LLM TIME: `durationMs` wraps the WHOLE round (mechanical readings + LLM half). The delta of group medians is not a paired measurement; no paired `--no-llm` run was made (the task forbids high-load experiments).",
    "WAKE CAUSE: `digest` is absent on successful judged rounds, so change-woken vs floor-woken is a LOWER BOUND derived from skip anchors (see digestGate.wakeCause.lowerBounds).",
    "WINDOW ROTATION: `.quay/*.jsonl` carriers are rotated/restarted (the meta carrier's run was restarted many times; the goal carrier begins 2026-12-16T15:11Z). Coverage is recorded per source and no reading is back-filled.",
    "PRODUCTION ≠ REPLAY: the 360/82 reading comes from a frozen 128-round replay corpus; the production incremental flag is off. The replay verdict is `maintain`, and its wall P95 is not improved.",
    "A/B CARRIERS ARE POINT READINGS: `ready-pool-apply-overhead-ab.json` and `goal-criteria-parallel-ab.json` are snapshots produced by their own producers; this artifact reads their direction and parity, it does not re-run them.",
    "NO-OP TICKS: the meta carrier contains 4,592 driver ticks with no Fact. They are excluded from every execution count (an appended tick is not a routine execution).",
  ];

  return {
    schema: SCHEMA,
    version: VERSION,
    generatedAt: new Date().toISOString(),
    task: "gap-meta-cost-decomposition",
    goal: "GOAL-918",
    goalAc: "AC-966",
    producer: {
      script: "scripts/analysis/goal918-meta-cost.mjs",
      command: "node scripts/analysis/goal918-meta-cost.mjs --rebuild",
      node: process.version,
      carriersDir: opts.carriersDirLabel ?? null,
    },
    windows: { measured: renderWindow(window) },
    units: UNITS,
    layers: {
      definition: [
        { id: "L0", cost: "mechanical readings + criterion gates, paid on every execution", measuredBy: "rings.meta.durations.skippedByDigest" },
        { id: "L0b", cost: "per-invocation fixed overhead outside the meta ring", measuredBy: "goal921.carriers.readyPoolApplyOverhead" },
        { id: "L1", cost: "the digest comparison that decides whether the LLM runs", measuredBy: "rings.meta.digestGate" },
        { id: "L2", cost: "the semantic probe spawn", measuredBy: "rings.meta.llm + rings.meta.durations.judged" },
        { id: "L3", cost: "re-executing a finding through the full filing chain", measuredBy: "duplicates" },
      ],
    },
    sources,
    rings: { meta, goal, quality, findings },
    tokens,
    duplicates,
    goal921,
    productionSource: production,
    missedRisk,
    ac966Reading,
    answer,
    recommendations,
    findings: hypotheses,
    methodLimits,
    adr007: {
      dark: true,
      note:
        "该轴仍暗,理由:本任务只新增一个只读叶子仪器（scripts/analysis/goal918-meta-cost.mjs）与其 JSON 产物——它不 import 任何生产模块、没有被任何生产模块 import（不入 plugin/scripts 的 L_D 闭包）、不改生产路径；本轮未取 archguard 的 L_D/L_G 数值读数。",
    },
  };
}

function buildAnswer(meta, goal, quality, duplicates, tokens) {
  const parts = [];
  if (meta?.durations?.skippedByDigest?.p50 !== null && meta?.durations?.skippedByDigest?.p50 !== undefined) {
    parts.push(
      `L0: a meta round that SKIPPED the LLM still cost a median ${(meta.durations.skippedByDigest.p50 / 1000).toFixed(0)}s (n=${meta.durations.skippedByDigest.n}) of mechanical readings — that is the largest recurring cost of the meta ring, and no "LLM call reduction" touches it.`,
    );
  }
  if (meta?.durations?.judged?.p50 !== null && meta?.durations?.judged?.p50 !== undefined) {
    parts.push(
      `L2: a judged round's median was ${(meta.durations.judged.p50 / 1000).toFixed(0)}s (n=${meta.durations.judged.n}); the median difference against the skipped group is ${meta.durations.deltaMedianMs?.value !== null ? (meta.durations.deltaMedianMs.value / 1000).toFixed(0) + "s" : "not-evaluated"} — an unpaired estimate of the LLM half.`,
    );
  }
  if (meta?.digestGate) {
    parts.push(
      `L1: the digest gate skipped the LLM on ${meta.digestGate.skipped}/${meta.digestGate.evaluated} gate decisions (${meta.digestGate.skipRate !== null ? (meta.digestGate.skipRate * 100).toFixed(1) + "%" : "n/e"}); the wake cause of the judged rounds is not recorded, so the change-vs-floor split is a lower bound.`,
    );
  }
  if (goal?.phases?.byName?.length) {
    const top = goal.phases.byName[0];
    parts.push(`goal ring: the criteria phase alone costs a median ${(top.p50 / 1000).toFixed(0)}s per round (n=${top.n}) — mechanical gate execution, not model time.`);
  }
  if (duplicates?.replay?.instances) {
    parts.push(
      `L3: AC-966's ${duplicates.replay.fullExecutions} → ${duplicates.replay.incrementalExecutions} is ${duplicates.replay.duplicate} finding instances not re-executed on a REPLAY corpus (semantic rounds −${(duplicates.replay.semanticRoundsReduction * 100).toFixed(1)}%, wall P95 ${(duplicates.replay.wallP95Reduction * 100).toFixed(2)}%); the production flag is off (${meta?.incrementalFindingsFlag?.disabled ?? "n/e"} rounds disabled), so the saving is not realised and no production risk is taken.`,
    );
  }
  parts.push(
    "遗漏风险: the digest's excluded dimensions are enumerated (missedRisk.digestExclusions), the wake cause is unrecorded, and the incremental scan's duplicate skip is priced only on a corpus whose equivalence was proven — the two risks that remain unmeasurable are listed as not-evaluated, not as zero.",
  );
  return parts.join(" ");
}

// ── validation (the negative arm) ─────────────────────────────────────────────────────────────

const TOKEN_STATES = new Set(["measured", "not-evaluated"]);

function isNum(x) {
  return typeof x === "number" && Number.isFinite(x);
}

export function validateArtifact(a) {
  const errors = [];
  const need = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  need(a && typeof a === "object", "artifact is not an object");
  if (!a || typeof a !== "object") return errors;
  need(a.schema === SCHEMA, `schema ${JSON.stringify(a.schema)} ≠ ${SCHEMA}`);
  need(a.version === VERSION, `version ${JSON.stringify(a.version)} ≠ ${VERSION}`);
  need(typeof a.task === "string" && a.task.length > 0, "missing task id");

  // window
  const w = a.windows?.measured;
  need(w && typeof w.start === "string" && typeof w.end === "string", "missing windows.measured start/end");
  if (w) {
    const hours = (Date.parse(w.end) - Date.parse(w.start)) / HOUR_MS;
    need(hours > 0, `measured window is not ordered (${w.start} .. ${w.end})`);
    need(isNum(w.hours) && Math.abs(w.hours - hours) < 1e-6, `windows.measured.hours ${w.hours} ≠ (end−start)/hour = ${hours}`);
    need(w.utc8?.start === utc8(w.start) && w.utc8?.end === utc8(w.end), "windows.measured.utc8 is not UTC+08:00 of the same instants");
  }

  // units
  for (const k of ["durationMs", "call", "skipRate", "token", "findingInstance", "round"]) {
    need(a.units && a.units[k] && typeof a.units[k].unit === "string" && typeof a.units[k].denominator === "string", `units.${k} missing unit/denominator`);
  }

  // layers
  const layerIds = ["L0", "L0b", "L1", "L2", "L3"];
  const defs = a.layers?.definition ?? [];
  for (const id of layerIds) need(defs.some((d) => d.id === id), `layers.definition is missing ${id}`);
  need((a.answer?.layers ?? []).length === layerIds.length, "answer.layers does not carry one entry per layer");

  // findings must stay hypotheses
  for (const f of a.findings ?? []) {
    need(f.status === "hypothesis", `finding ${f.id} is presented as ${f.status}, not hypothesis`);
    need(typeof f.needsVerification === "string" && f.needsVerification.trim().length > 0, `finding ${f.id} has no needsVerification`);
  }
  need((a.findings ?? []).length > 0, "no findings recorded");

  // recommendations: suggestion-only, bounded
  for (const r of a.recommendations ?? []) {
    need(r.status === "recommendation-only", `recommendation ${r.id} status ${JSON.stringify(r.status)} ≠ recommendation-only`);
    need(r.implemented === false, `recommendation ${r.id} claims implemented=${JSON.stringify(r.implemented)}`);
    need(Array.isArray(r.conditions) && r.conditions.length > 0 && r.conditions.every((c) => String(c).trim()), `recommendation ${r.id} has no conditions`);
    need(Array.isArray(r.risks) && r.risks.length > 0 && r.risks.every((c) => String(c).trim()), `recommendation ${r.id} has no risks`);
    need(typeof r.boundary === "string" && r.boundary.trim().length >= 20, `recommendation ${r.id} has no boundary`);
    need(r.expectedBenefit !== undefined && r.expectedBenefit !== null && r.expectedBenefit !== "", `recommendation ${r.id} has no expectedBenefit`);
  }
  need((a.recommendations ?? []).length > 0, "no recommendations recorded (the pre-LLM increment must at least be a suggestion)");

  // missed risk: every excluded dimension names why; every not-evaluated risk names why
  for (const d of a.missedRisk?.digestExclusions ?? []) {
    need(typeof d.field === "string" && d.field, "a digest exclusion has no field");
    need(d.inDigest === false, `digest exclusion ${d.field} does not say inDigest:false`);
    need(typeof d.why === "string" && d.why.trim().length > 10, `digest exclusion ${d.field} has no why`);
    need(typeof d.riskOfMissing === "string" && d.riskOfMissing.trim().length > 10, `digest exclusion ${d.field} has no riskOfMissing`);
  }
  need((a.missedRisk?.digestExclusions ?? []).length > 0, "no digest exclusions enumerated");
  for (const r of a.missedRisk?.notEvaluatedRisks ?? []) {
    need(r.state === "not-evaluated", `missedRisk ${r.risk} is presented as ${r.state}`);
    need(typeof r.why === "string" && r.why.trim().length > 10, `missedRisk ${r.risk} has no why`);
  }

  // tokens: never a silent 0
  for (const k of ["meta", "goal", "openSemanticDiscovery", "qualityOtherRoutines"]) {
    const t = a.tokens?.[k];
    need(t && TOKEN_STATES.has(t.state), `tokens.${k} has no measured|not-evaluated state`);
    if (t?.state === "not-evaluated") need(typeof t.reason === "string" && t.reason.trim().length > 10, `tokens.${k} is not-evaluated without a reason`);
    if (t?.state === "measured") {
      need(isNum(t.n) && t.n > 0, `tokens.${k} is measured with n=${t.n}`);
      if (t.inputTokens) need(isNum(t.inputTokens.n) && t.inputTokens.n > 0 && isNum(t.inputTokens.p50) && isNum(t.inputTokens.p95) && t.inputTokens.p50 <= t.inputTokens.p95, `tokens.${k}.inputTokens has no valid n/P50/P95`);
      if (t.outputTokens) need(isNum(t.outputTokens.n) && t.outputTokens.n > 0 && isNum(t.outputTokens.p50) && isNum(t.outputTokens.p95) && t.outputTokens.p50 <= t.outputTokens.p95, `tokens.${k}.outputTokens has no valid n/P50/P95`);
    }
  }

  // meta ring identities
  const meta = a.rings?.meta;
  need(meta && meta.executions, "rings.meta.executions missing");
  if (meta?.executions) {
    const b = meta.executions.byOutcome ?? {};
    const sum = ["judged", "skippedByDigest", "mechanicalOnly", "failedBeforeLlm", "failedAfterSpawn"].reduce((acc, k) => acc + (isNum(b[k]) ? b[k] : NaN), 0);
    need(meta.executions.identity?.holds === true, "rings.meta.executions.identity does not hold");
    need(meta.executions.total === sum, `rings.meta executions total ${meta.executions.total} ≠ Σoutcomes ${sum}`);
    need(meta.executions.identity?.left === meta.executions.total && meta.executions.identity?.right === sum, "rings.meta.executions.identity left/right disagree with the printed counts");
    need(meta.llm?.attempted === b.judged + b.failedAfterSpawn, `rings.meta.llm.attempted ${meta.llm?.attempted} ≠ judged + failedAfterSpawn ${b.judged + b.failedAfterSpawn}`);
    const gate = meta.digestGate ?? {};
    const denom = (b.judged ?? 0) + (b.skippedByDigest ?? 0);
    need(gate.evaluated === denom, `digestGate.evaluated ${gate.evaluated} ≠ judged+skipped ${denom}`);
    if (denom > 0) {
      need(isNum(gate.skipRate) && Math.abs(gate.skipRate - b.skippedByDigest / denom) < 5e-5, `digestGate.skipRate ${gate.skipRate} ≠ skipped/${denom}`);
    }
    need(gate.wakeCause?.state === "not-evaluated" || gate.digestRecordedOnJudgedRounds > 0, "digestGate.wakeCause is not-evaluated while the carrier records digests on judged rounds (state mismatch)");
    need((gate.digestRecordedOnJudgedRounds ?? 0) === 0 || gate.wakeCause?.state !== "not-evaluated", "digest recorded on judged rounds but wakeCause still not-evaluated");
    for (const g of ["judged", "skippedByDigest", "failed"]) {
      const s = meta.durations?.[g];
      need(s && isNum(s.n), `rings.meta.durations.${g}.n missing`);
      if (s && s.n > 0) {
        need(isNum(s.p50) && isNum(s.p95), `rings.meta.durations.${g} has n>0 but no P50/P95`);
        need(s.p50 <= s.p95, `rings.meta.durations.${g} has P50 ${s.p50} > P95 ${s.p95}`);
      }
    }
  }

  // goal ring
  const goal = a.rings?.goal;
  need(goal && (goal.state === "not-evaluated" || goal.llm), "rings.goal missing");
  if (goal?.phases) {
    for (const p of goal.phases.byName ?? []) {
      need(isNum(p.n) && p.n > 0, `goal phase ${p.name} has no n`);
      need(isNum(p.p50) && isNum(p.p95) && p.p50 <= p.p95, `goal phase ${p.name} P50/P95 invalid`);
    }
  }

  // quality ring
  const q = a.rings?.quality;
  need(q && (q.state === "not-evaluated" || q.llmBearing), "rings.quality missing");
  for (const g of q?.durationGroups?.byRoutine ?? []) {
    need(isNum(g.n) && g.n > 0 && isNum(g.p50) && isNum(g.p95) && g.p50 <= g.p95, `quality routine ${g.name} stats invalid`);
  }

  // duplicate reading consistency
  const dup = a.duplicates?.replay;
  if (dup && isNum(dup.fullExecutions) && isNum(dup.incrementalExecutions)) {
    need(dup.fullExecutions - dup.incrementalExecutions === dup.duplicate, `duplicates.replay duplicate ${dup.duplicate} ≠ full−incremental ${dup.fullExecutions - dup.incrementalExecutions}`);
    need(dup.fullExecutions > 0 && dup.incrementalExecutions >= 0 && dup.incrementalExecutions < dup.fullExecutions, "duplicates.replay does not show a reduction");
  }

  // AC-966 reading: it must be stated as finding executions, and only as that
  const r = a.ac966Reading;
  need(r && r.metric === "finding-executions", `ac966Reading.metric ${JSON.stringify(r?.metric)} ≠ finding-executions`);
  need(r?.notMetric === "llm-invocations", "ac966Reading does not name what it is NOT");
  if (r && isNum(r.full) && isNum(r.incremental)) {
    need(r.full - r.incremental === r.duplicate, "ac966Reading duplicate ≠ full−incremental");
  }
  need(typeof r?.statement === "string" && /finding/i.test(r.statement) && /not.*LLM|LLM.*not/i.test(r.statement), "ac966Reading.statement does not say both 'finding' and 'not LLM'");

  // production source anchor
  const ps = a.productionSource;
  need(ps && ps.state === "read", `productionSource state ${JSON.stringify(ps?.state)} — the digest/incremental surface this artifact prices is not readable`);
  if (ps && ps.state === "read") {
    need((ps.missingDigestAnchors ?? []).length === 0, `productionSource is missing digest anchors ${(ps.missingDigestAnchors ?? []).join(",")}`);
    need(Array.isArray(ps.files) && ps.files.length === DIGEST_SOURCE_FILES.length, "productionSource does not name every digest source file");
  }

  // method limits
  need(Array.isArray(a.methodLimits) && a.methodLimits.length >= 4, "methodLimits must enumerate at least 4 limits");

  return errors;
}

/** Cross-artifact re-readings. Always possible (in-repo); a mismatch is a red, an absence is
 *  NOT-EVALUATED. */
export function checkInRepoReadings(root, artifact, carriersDir) {
  const errors = [];
  const notEvaluated = [];

  const replay = readReplay(root);
  if (replay.state !== "read") {
    notEvaluated.push(`replay artifact: ${replay.reason}`);
  } else {
    const r = artifact.ac966Reading ?? {};
    if (replay.full.executions !== r.full) errors.push(`AC-966 full executions: artifact ${r.full} ≠ ${REPLAY_REL} ${replay.full.executions}`);
    if (replay.incremental.executions !== r.incremental) errors.push(`AC-966 incremental executions: artifact ${r.incremental} ≠ ${REPLAY_REL} ${replay.incremental.executions}`);
    if (replay.verdict !== (artifact.duplicates?.replay?.verdict ?? null)) errors.push(`AC-966 verdict: artifact ${artifact.duplicates?.replay?.verdict} ≠ ${REPLAY_REL} ${replay.verdict}`);
    if (replay.equivalence?.equal !== true) errors.push(`${REPLAY_REL} no longer reports equivalence.equal=true`);
    if (replay.corpus?.findings !== artifact.duplicates?.replay?.instances) errors.push(`corpus findings: artifact ${artifact.duplicates?.replay?.instances} ≠ ${replay.corpus?.findings}`);
    if (!(replay.full.executions > replay.incremental.executions)) errors.push(`${REPLAY_REL} no longer shows full > incremental`);
  }

  const ac = readAc966Carrier(root);
  if (ac.state !== "read") {
    errors.push(`AC-966 carrier ${AC966_TASK_REL} no longer states the finding-execution reading on one line (${ac.state})`);
  } else {
    if (ac.instances !== 360 || ac.duplicate !== 278 || ac.executed !== 82) {
      errors.push(`AC-966 carrier reading drifted: ${ac.instances}/${ac.duplicate}/${ac.executed} (expected 360/278/82)`);
    }
    if (artifact.ac966Reading?.carrierTask?.executed !== ac.executed) errors.push(`artifact ac966Reading.carrierTask.executed ${artifact.ac966Reading?.carrierTask?.executed} ≠ carrier ${ac.executed}`);
  }

  const ps = readProductionSource(root);
  if (ps.state !== "read") {
    errors.push(`production source anchor: ${ps.state} (missing files ${(ps.missingFiles ?? []).join(",") || "-"} / symbols ${(ps.missingSymbols ?? []).join(",") || "-"} / digest anchors ${(ps.missingDigestAnchors ?? []).join(",") || "-"})`);
  }

  const g921 = measureGoal921(carriersDir);
  const art = artifact.goal921?.carriers ?? {};
  for (const id of ["readyPoolApplyOverhead", "goalCriteriaParallel"]) {
    const live = g921.carriers[id];
    const recorded = art[id];
    if (!live || live.state !== "read") {
      notEvaluated.push(`GOAL-921 carrier ${id}: ${live?.reason ?? "absent"}`);
      continue;
    }
    if (!recorded || recorded.state !== "read") {
      errors.push(`artifact does not carry the readable GOAL-921 carrier ${id}`);
      continue;
    }
    if (recorded.sha256 !== live.sha256) {
      notEvaluated.push(`GOAL-921 carrier ${id} changed on disk (sha ${recorded.sha256.slice(0, 12)} → ${live.sha256.slice(0, 12)}) — point reading not re-derived`);
      continue;
    }
    if (id === "readyPoolApplyOverhead" && live.direction) {
      if (live.direction.wallReduced === false) errors.push("GOAL-921 ready-pool A/B no longer shows the after arm's wall below the before arm");
      if (live.direction.spawnsReduced === false) errors.push("GOAL-921 ready-pool A/B no longer shows the after arm's git spawns below the before arm");
    }
    if (id === "goalCriteriaParallel" && live.verdict === null) errors.push("GOAL-921 criteria-parallel A/B no longer carries a verdict");
  }

  return { errors, notEvaluated };
}

/** Re-derive the windowed readings from the live carriers and diff. A carrier that does not cover
 *  the closed window is NOT-EVALUATED (absence is not a pass). */
export function rederiveFromCarriers(root, artifact, carriersDir) {
  const errors = [];
  const notEvaluated = [];
  const window = MEASURED_WINDOW;
  const get = (id) => {
    const s = SOURCES.find((x) => x.id === id);
    const file = path.join(carriersDir, path.basename(s.rel));
    if (!fs.existsSync(file)) return { state: "absent", reason: `no ${s.rel} under ${carriersDir}` };
    return { state: "read", records: readJsonl(file).records };
  };

  const m = get("meta-round");
  if (m.state !== "read") notEvaluated.push(`meta-round carrier: ${m.reason}`);
  else {
    const live = measureMeta(m.records, window);
    const rec = artifact.rings?.meta;
    if (live.coverage.state === "absent") notEvaluated.push("meta-round carrier has no record in the measured window");
    else {
      const pairs = [
        ["executions.total", rec?.executions?.total, live.executions.total],
        ["judged", rec?.executions?.byOutcome?.judged, live.executions.byOutcome.judged],
        ["skippedByDigest", rec?.executions?.byOutcome?.skippedByDigest, live.executions.byOutcome.skippedByDigest],
        ["failedBeforeLlm", rec?.executions?.byOutcome?.failedBeforeLlm, live.executions.byOutcome.failedBeforeLlm],
        ["failedAfterSpawn", rec?.executions?.byOutcome?.failedAfterSpawn, live.executions.byOutcome.failedAfterSpawn],
        ["llm.attempted", rec?.llm?.attempted, live.llm.attempted],
        ["digestGate.skipRate", rec?.digestGate?.skipRate, live.digestGate.skipRate],
        ["durations.judged.n", rec?.durations?.judged?.n, live.durations.judged.n],
        ["durations.skippedByDigest.n", rec?.durations?.skippedByDigest?.n, live.durations.skippedByDigest.n],
        ["incrementalFindingsFlag.enabled", rec?.incrementalFindingsFlag?.enabled, live.incrementalFindingsFlag.enabled],
      ];
      for (const [name, recorded, liveValue] of pairs) {
        if (recorded !== liveValue) errors.push(`meta re-derivation mismatch on ${name}: artifact ${JSON.stringify(recorded)} ≠ live ${JSON.stringify(liveValue)}`);
      }
    }
  }

  const g = get("goal-round");
  if (g.state !== "read") notEvaluated.push(`goal-round carrier: ${g.reason}`);
  else {
    const live = measureGoal(g.records, window);
    if (live.coverage.state === "absent") notEvaluated.push("goal-round carrier has no record in the measured window");
    else {
      if (live.recordsInWindow !== artifact.rings?.goal?.recordsInWindow) {
        // A carrier that starts LATER than the recorded coverage cannot contradict the reading;
        // it can only fail to cover it.
        if (live.coverage.missingHeadHours > (artifact.rings?.goal?.coverage?.missingHeadHours ?? 0) + 1e-6) {
          notEvaluated.push(`goal-round carrier no longer covers the window head (missing ${live.coverage.missingHeadHours}h) — recorded reading not re-derived`);
        } else {
          errors.push(`goal re-derivation mismatch on recordsInWindow: artifact ${artifact.rings?.goal?.recordsInWindow} ≠ live ${live.recordsInWindow}`);
        }
      }
    }
  }

  const q = get("quality-round");
  if (q.state !== "read") notEvaluated.push(`quality-round carrier: ${q.reason}`);
  else {
    const live = measureQuality(q.records, window);
    if (live.coverage.state === "absent") notEvaluated.push("quality-round carrier has no record in the measured window");
    else if (live.recordsInWindow !== artifact.rings?.quality?.recordsInWindow) {
      errors.push(`quality re-derivation mismatch on recordsInWindow: artifact ${artifact.rings?.quality?.recordsInWindow} ≠ live ${live.recordsInWindow}`);
    }
  }

  const f = get("routine-findings");
  if (f.state !== "read") notEvaluated.push(`routine-findings carrier: ${f.reason}`);
  else {
    const live = measureFindings(f.records, window);
    if (live.coverage.state === "absent") notEvaluated.push("routine-findings carrier has no record in the measured window");
    else if (live.recordsInWindow !== artifact.rings?.findings?.recordsInWindow) {
      errors.push(`findings re-derivation mismatch on recordsInWindow: artifact ${artifact.rings?.findings?.recordsInWindow} ≠ live ${live.recordsInWindow}`);
    }
  }

  return { errors, notEvaluated };
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────────

function repoRootFromScript() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
}

function usage() {
  return [
    "usage: node scripts/analysis/goal918-meta-cost.mjs --check [--json] [--carriers <dir>]",
    "       node scripts/analysis/goal918-meta-cost.mjs --rebuild [--carriers <dir>] [--out <path>]",
    "",
    "  --check     validate the checked-in artifact + every in-repo cross-reading; re-derive from",
    "              the carriers when they are readable (unreadable ⇒ NOT-EVALUATED, never a pass)",
    "  --rebuild   re-measure the carriers and rewrite the artifact",
    "  --carriers   directory holding the .quay carriers (default <root>/.quay)",
    "  --out        artifact path for --rebuild (default docs/analysis/goal918-meta-cost.json)",
    "  --root       repo root (default: two levels above this script)",
    "  --json       machine-readable check result",
  ].join("\n");
}

function parseArgs(argv) {
  const opts = { mode: null, root: repoRootFromScript(), carriers: null, out: null, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--check") opts.mode = "check";
    else if (a === "--rebuild") opts.mode = "rebuild";
    else if (a === "--json") opts.json = true;
    else if (a === "--root") opts.root = path.resolve(argv[++i]);
    else if (a === "--carriers") opts.carriers = path.resolve(argv[++i]);
    else if (a === "--out") opts.out = path.resolve(argv[++i]);
    else if (a === "--help" || a === "-h") opts.mode = "help";
    else throw new Error(`unknown argument: ${a}`);
  }
  return opts;
}

async function main(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    console.error(`goal918-meta-cost: ${e.message}\n${usage()}`);
    return 2;
  }
  if (opts.mode === "help" || !opts.mode) {
    console.log(usage());
    return opts.mode === "help" ? 0 : 2;
  }
  const carriersDir = opts.carriers ?? path.join(opts.root, ".quay");

  if (opts.mode === "rebuild") {
    if (!fs.existsSync(carriersDir)) {
      console.error(`goal918-meta-cost: not evaluated — carrier directory ${carriersDir} does not exist`);
      return 3;
    }
    const artifact = buildArtifact(opts.root, carriersDir, { carriersDirLabel: carriersDir });
    const structural = validateArtifact(artifact);
    if (structural.length) {
      console.error(`goal918-meta-cost: refusing to write an artifact that fails its own check (${structural.length}):`);
      for (const e of structural) console.error(`  - ${e}`);
      return 1;
    }
    const out = opts.out ?? path.join(opts.root, ARTIFACT_REL);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(artifact, null, 2)}\n`, "utf8");
    console.log(
      `goal918-meta-cost: wrote ${path.relative(opts.root, out) || out} — meta executions ${artifact.rings.meta.executions?.total ?? "n/e"}, LLM attempted ${artifact.rings.meta.llm?.attempted ?? "n/e"}, skip rate ${artifact.rings.meta.digestGate?.skipRate ?? "n/e"}, AC-966 ${artifact.ac966Reading?.full ?? "n/e"}→${artifact.ac966Reading?.incremental ?? "n/e"} finding executions`,
    );
    return 0;
  }

  // --check
  const artifactPath = path.join(opts.root, ARTIFACT_REL);
  let artifact;
  try {
    artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
  } catch (e) {
    console.error(`goal918-meta-cost: not evaluated — cannot read ${ARTIFACT_REL} (${e.code || e.message})`);
    return 3;
  }

  const errors = [];
  const notEvaluated = [];
  errors.push(...validateArtifact(artifact));

  const inRepo = checkInRepoReadings(opts.root, artifact, carriersDir);
  // A production-source read failure is structural (validateArtifact already flags it); keep the
  // in-repo list for the cross-artifact readings only.
  errors.push(...inRepo.errors.filter((e) => !e.startsWith("production source anchor:")));
  notEvaluated.push(...inRepo.notEvaluated);

  const live = rederiveFromCarriers(opts.root, artifact, carriersDir);
  errors.push(...live.errors);
  notEvaluated.push(...live.notEvaluated);

  if (opts.json) {
    console.log(JSON.stringify({ ok: errors.length === 0, errors, notEvaluated }, null, 2));
  } else if (errors.length) {
    console.error(`goal918-meta-cost: ${errors.length} violation(s)`);
    for (const e of errors) console.error(`  - ${e}`);
    if (notEvaluated.length) {
      console.error(`  (${notEvaluated.length} reading(s) NOT-EVALUATED — a pass is NOT claimed for them)`);
      for (const n of notEvaluated) console.error(`    · ${n}`);
    }
  } else {
    const m = artifact.rings?.meta ?? {};
    console.log(
      `goal918-meta-cost: PASS on the in-repo readings (meta executions ${m.executions?.total ?? "n/e"}, LLM attempted ${m.llm?.attempted ?? "n/e"}, skip rate ${m.digestGate?.skipRate ?? "n/e"}, AC-966 ${artifact.ac966Reading?.full}→${artifact.ac966Reading?.incremental} finding executions, replay verdict ${artifact.duplicates?.replay?.verdict})`,
    );
    if (notEvaluated.length) {
      console.log(`  ${notEvaluated.length} reading(s) NOT-EVALUATED (a pass is NOT claimed for them):`);
      for (const n of notEvaluated) console.log(`    · ${n}`);
    }
  }
  return errors.length ? 1 : 0;
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (invoked) {
  main().then((code) => process.exit(code));
}
