#!/usr/bin/env node
// GOAL-918 / FANIN-LONGITUDINAL — pre/post longitudinal readings for the fan-in changes
// (tasks/gap-fanin-longitudinal).
//
// ── WHAT IT ANSWERS, AND WHAT IT REFUSES TO ANSWER ─────────────────────────────────────────────
// The fan-in changes landed 2026-12-14..16 (suite verification moved outside the global lock;
// two-slot effective config; develop bookkeeping churn; admission bounded by suite slots; an
// infra-abort retry budget). For EACH change this reads the SAME production carriers and reports,
// per metric and per window (24h / 72h / 7d, pre and post):
//     n (attempts carrying the metric), absent (attempts that could carry it but did not),
//     P50 / P95 / max, the unit, coverage (requested vs covered hours) — every attempt, never a
//     landed-only filter, never a zero imputed for a missing field.
// It does NOT claim causality. The changes are 2-68h apart and their windows overlap, so a delta
// is at most an ASSOCIATION; `changes[].identifiability` says `unidentifiable` wherever another
// listed change landed inside the comparison window, and `--check` enforces that label.
//
// ── THE STATE VOCABULARY IS NOT BOOLEAN (hard rules 3 / 3b / 6) ────────────────────────────────
// Every arm is {state, n, p50, p95, max, ...} with state ∈
//   measured        the window is fully covered AND n > 0
//   unknown         the window is not fully covered (post-7d normally) OR the carrier does not
//                   reach the window → p50/p95/max are null with a NAMED reason. ⛔ Not 0.
//   not-applicable  the metric has no meaning for this change (named reason).
// A missing field is counted in `absent` and in `entities`; the accounting is re-checked:
//     n + absent === entities          (the "all attempts included" rule, as an identity)
// A `rerun` step that recorded `rerun-not-evaluated` is NOT a 0 ms sample — it is excluded from
// n and counted separately (a not-evaluated rerun is the absence of a re-verification, not a fast
// one).
//
// ── THE ANCHOR RECHECK (AC2) ──────────────────────────────────────────────────────────────────
// The prior read-only snapshot claimed: 12/14 16:50 Beijing (= 2026-12-14T08:50:00Z), 24h arms,
// n=19/29 successful COMPLETE records, lock hold P50 630→2 s, P95 1376→34 s. Each item is
// recomputed from `worker-outcome.jsonl` and answered `confirmed` or `unknown` (never "close
// enough"), with the exact basis and the sensitivity that changes the answer. No causal reading.
//
// ── READ-ONLY, BY CONSTRUCTION ────────────────────────────────────────────────────────────────
// `--check` only reads. `--rebuild` writes the artifact (and nothing else). It never touches
// `.quay/` carriers, task status, thresholds, or production config; it starts no load experiment.
//
// ── THE P95 DEFINITION (hard rule 5b) ─────────────────────────────────────────────────────────
// Nearest-rank, `index = ceil((p/100)·n) − 1` clamped to [0,n−1], p as a PERCENT. This is the
// SAME convention as plugin/scripts/dist-stats.ts#nearestRankIndex (that leaf takes p as a
// fraction; ceil(p·n)−1 is identical). It is re-declared here rather than imported because the
// artifact's AC runs `node <this>.mjs` WITHOUT `--experimental-strip-types`; the convention is
// pinned by a golden vector (`PINNED_PERCENTILES`) that `--check` asserts, so a drift reds.
//
// ── USAGE ────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal918-fanin-longitudinal.mjs --check [--root <repo>] [--carriers <dir>]
//       Validate the checked-in artifact (structure, accounting identities, anchor items,
//       identifiability labels, self-hash). Carrier readings are re-derived ONLY when
//       `--carriers <workspace>/.quay` is given; otherwise they are reported NOT-EVALUATED and a
//       pass is never claimed for them. ⛔ Never auto-detects `<root>/.quay`: a task worktree's
//       `.quay` is a PARTIAL snapshot and would fake a red.
//   node scripts/analysis/goal918-fanin-longitudinal.mjs --rebuild --carriers <dir>
//        [--root <repo>] [--out <path>]
//       Regenerate the artifact from live carriers.
//   --json prints the check summary as JSON.
//
// Exit: 0 = every invariant holds (and every re-derived reading agrees when carriers were given);
//       1 = violation (named); 3 = not evaluated (artifact unreadable / --rebuild without carriers).

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const SCHEMA = "quay.goal918-fanin-longitudinal";
export const VERSION = 1;
export const ARTIFACT_REL = "docs/analysis/goal918-fanin-longitudinal.json";
export const SCRIPT_REL = "scripts/analysis/goal918-fanin-longitudinal.mjs";
export const EXPOSURE_MANIFEST_REL = "docs/analysis/goal918-exposure-manifest.json";

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
export const UTC8_OFFSET_MS = 8 * HOUR_MS;

export const STATES = ["measured", "unknown", "not-applicable"];
export const OFFSETS = [
  { id: "24h", hours: 24 },
  { id: "72h", hours: 72 },
  { id: "7d", hours: 168 },
];

/** Nearest-rank percentile, p as a PERCENT (0..100). Mirrors dist-stats.ts's index. */
export function nearestRankIndex(n, p) {
  return Math.min(n - 1, Math.max(0, Math.ceil((p / 100) * n) - 1));
}
export function percentileOf(sample, p) {
  if (!Array.isArray(sample) || sample.length === 0) return null;
  const s = [...sample].sort((a, b) => a - b);
  return s[nearestRankIndex(s.length, p)];
}

/** Golden vectors PIN the convention (a `floor((n−1)·p)` copy would answer 4, not 5). */
export const PINNED_PERCENTILES = [
  { sample: [1, 2, 3, 4, 5], p: 90, expected: 5, note: "ceil(0.9·5)−1 = 4 ⇒ 5th; floor((n−1)·p)=3 ⇒ 4th is the divergence" },
  { sample: [1, 2, 3, 4, 5], p: 50, expected: 3 },
  { sample: [10], p: 95, expected: 10 },
  { sample: [], p: 50, expected: null, note: "an empty sample has no percentile — never 0" },
];

// ── the change ledger ──────────────────────────────────────────────────────────────────────────
// `landedAtUtc` = the done-flip commit's committer instant (the change is on develop).
// `metrics` = the readings this change is expected to move; every one gets 24h/72h/7d arms.
export const CHANGES = [
  {
    id: "suite-out-of-global-lock",
    task: "gap-fanin-validated-candidate-outside-global-lock",
    landedAtUtc: "2026-12-14T08:49:26.000Z",
    mechanism:
      "develop-target candidate is verified OUTSIDE .git/fan-in.lock; the lock is held only for the CAS fast-forward of the already-verified tree",
    metrics: ["lockHoldSecs", "lockWaitMs", "suiteDurationMs", "reverifyDurationMs", "landedPerHour"],
    witness: "structural: first attempt after landing whose lock hold is SHORTER than its own suite duration (a suite cannot run under a lock held for less than the suite)",
  },
  {
    id: "two-slot-effective-config",
    task: "gap-fanin-suite-two-slot-canary",
    landedAtUtc: "2026-12-14T10:34:28.000Z",
    mechanism:
      "suite concurrency slot count has one effective-value source across bash/TS/resource gate; a process-level two-runner canary proves real overlap (production observation optional)",
    metrics: ["suiteDurationMs", "lockHoldSecs", "slotPermitWaitMs", "landedPerHour"],
    witness:
      "not-applicable in production: the task's own AC makes the production two-slot observation optional; the landed canary is process-level and production stayed S=1",
  },
  {
    id: "bookkeeping-churn",
    task: "gap-develop-bookkeeping-churn-inflates-fan-in-base-advances",
    landedAtUtc: "2026-12-14T21:50:41.000Z",
    mechanism:
      "develop bookkeeping commits are batched and promotion is throttled by available suite slots, so fewer base advances invalidate a verified candidate",
    metrics: ["baseAdvancesPerHour", "baseAdvancesPerLanding", "developCommitsPerHour", "reverifyDurationMs", "reverifyCountPerLanding", "landedPerHour"],
    witness: "unknown: no single structural marker; measured through the develop commit/base-advance rate only",
  },
  {
    id: "admission-bounded-by-slots",
    task: "gap-fan-in-admission-bounded-by-suite-slots",
    landedAtUtc: "2026-12-15T02:35:38.000Z",
    mechanism:
      "mechanical fan-in admission is bounded by the suite slot count; candidate-base is read only after a permit, so at most one suite is queued",
    metrics: ["slotPermitWaitMs", "suiteDurationMs", "baseAdvancesPerHour", "baseAdvancesPerLanding", "landedPerHour"],
    witness: "structural: first `suite-admission` step-end written by the driver (the new admission step executing)",
  },
  {
    id: "infra-abort-retry-budget",
    task: "gap-suite-infra-abort-retry-budget",
    landedAtUtc: "2026-12-16T08:24:07.000Z",
    mechanism:
      "confirmed-infrastructure incomplete suites get a separate bounded retry budget instead of consuming the implementation retry cap",
    metrics: ["retriesPerLanding", "failureShare", "suiteDurationMs", "landedPerHour"],
    witness:
      "unknown: the mechanism reuses existing outcome/status-event fields and adds no positive marker that absence would not also produce",
  },
];

// ── carriers and metric definitions ───────────────────────────────────────────────────────────
export const CARRIERS = {
  "worker-outcome": path.join(".quay", "worker-outcome.jsonl"),
  "fan-in-step-trace": path.join(".quay", "fan-in-step-trace.jsonl"),
  "fan-in-validated-candidates": path.join(".quay", "fan-in-validated-candidates.jsonl"),
  "fan-in-retries": path.join(".quay", "fan-in-retries.jsonl"),
  "verification-round": path.join(".quay", "verification-round.jsonl"),
};

const finite = (v) => typeof v === "number" && Number.isFinite(v);
const round = (v, d = 3) => (typeof v === "number" && Number.isFinite(v) ? Number(v.toFixed(d)) : null);

/**
 * Metric definitions. `kind:"distribution"` reads samples + the entity set that COULD carry the
 * metric (so n + absent === entities). `kind:"count"` reads instants and returns count/rate.
 */
export const METRICS = {
  lockHoldSecs: {
    unit: "s",
    kind: "distribution",
    sourceId: "worker-outcome",
    query: "worker-outcome rows whose mechanical_fan_in.lockHoldSecs is numeric (ALL attempts, red included)",
  },
  lockWaitMs: {
    unit: "ms",
    kind: "distribution",
    sourceId: "worker-outcome",
    query: "worker-outcome rows whose fan_in_lock_wait_ms is numeric (ALL attempts)",
  },
  slotPermitWaitMs: {
    unit: "ms",
    kind: "distribution",
    sourceId: "fan-in-step-trace",
    query: "step-end rows with step=suite-admission and numeric waited_ms",
  },
  suiteDurationMs: {
    unit: "ms",
    kind: "distribution",
    sourceId: "fan-in-step-trace",
    query: "step-end rows with step=suite-end and numeric durationMs (red suites included)",
  },
  reverifyDurationMs: {
    unit: "ms",
    kind: "distribution",
    sourceId: "fan-in-step-trace",
    query:
      "step-end rows with step=rerun, ok=true and numeric durationMs (a rerun-not-evaluated row is NOT a 0 ms sample)",
  },
  suiteCpuTimeS: {
    unit: "s",
    kind: "distribution",
    sourceId: "verification-round",
    query: "verification-round rows with numeric cpu_time_s",
  },
  landedPerHour: { unit: "count/h", kind: "count", sourceId: "worker-outcome", query: "rows whose mechanical_fan_in.outcome=landed" },
  attemptsPerHour: { unit: "count/h", kind: "count", sourceId: "worker-outcome", query: "every row carrying mechanical_fan_in" },
  failureShare: { unit: "ratio", kind: "count", sourceId: "worker-outcome", query: "mechanical_fan_in.outcome=red ÷ all mechanical rows" },
  retriesPerLanding: { unit: "count", kind: "count", sourceId: "fan-in-retries", query: "fan-in-retries rows ÷ landings" },
  reverifyCountPerLanding: { unit: "count", kind: "count", sourceId: "fan-in-step-trace", query: "rerun step-end ok=true ÷ landings" },
  baseAdvancesPerHour: { unit: "count/h", kind: "count", sourceId: "fan-in-validated-candidates", query: "validated-candidate rows (each names a baseSha) ÷ hours" },
  baseAdvancesPerLanding: { unit: "count", kind: "count", sourceId: "fan-in-validated-candidates", query: "validated-candidate rows ÷ landings in the SAME arm" },
  developCommitsPerHour: { unit: "count/h", kind: "count", sourceId: "git", query: "git log develop --format=%ct ÷ hours" },
};

// ── carrier loading ───────────────────────────────────────────────────────────────────────────
export function readJsonl(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { evaluated: false, reason: `unreadable: ${e.code || e.message}`, rows: [], malformed: [] };
  }
  const lines = text.split("\n");
  const rows = [];
  const malformed = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim()) continue;
    try {
      const o = JSON.parse(l);
      if (o && typeof o === "object") rows.push(o);
      else malformed.push({ line: i + 1, reason: "not an object" });
    } catch (e) {
      malformed.push({ line: i + 1, reason: e.message });
    }
  }
  rows.sort((a, b) => {
    const ta = Date.parse(a.ts ?? a.startedAt ?? a.judgedAt ?? "");
    const tb = Date.parse(b.ts ?? b.startedAt ?? b.judgedAt ?? "");
    return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
  });
  return { evaluated: true, reason: null, rows, malformed };
}

export function loadCarriers(carriersDir) {
  const out = {};
  for (const [id, rel] of Object.entries(CARRIERS)) {
    out[id] = readJsonl(path.join(carriersDir, path.basename(rel)));
  }
  return out;
}

function carrierTime(r) {
  const v = r.ts ?? r.startedAt ?? r.judgedAt ?? null;
  if (typeof v !== "string") return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

// ── per-metric sample / entity extraction ────────────────────────────────────────────────────
/**
 * Return `{samples:[{ts,value}], entities:[ts], notEvaluated:number, coverageStart:number|null}`
 * for one metric. `entities` = every record that COULD carry the metric; `samples` = those that
 * DID; `coverageStart` = the first instant the carrier itself exists — a window that starts before
 * it is NOT fully covered, so a zero count there is `unknown`, never a measured zero.
 */
function finish(samples, entities, notEvaluated = 0) {
  return {
    samples,
    entities,
    notEvaluated,
    carrierEvaluated: true,
    coverageStart: entities.length ? Math.min(...entities) : null,
  };
}

export function extractMetric(metricId, data) {
  const empty = { samples: [], entities: [], notEvaluated: 0, carrierEvaluated: true };
  switch (metricId) {
    case "lockHoldSecs": {
      const d = data["worker-outcome"];
      if (!d.evaluated) return { ...empty, carrierEvaluated: false };
      const entities = [];
      const samples = [];
      for (const r of d.rows) {
        if (!r.mechanical_fan_in) continue;
        const ts = carrierTime(r);
        if (ts === null) continue;
        entities.push(ts);
        if (finite(r.mechanical_fan_in.lockHoldSecs)) samples.push({ ts, value: r.mechanical_fan_in.lockHoldSecs });
      }
      return finish(samples, entities, 0);
    }
    case "lockWaitMs": {
      const d = data["worker-outcome"];
      if (!d.evaluated) return { ...empty, carrierEvaluated: false };
      const entities = [];
      const samples = [];
      for (const r of d.rows) {
        if (!r.mechanical_fan_in) continue;
        const ts = carrierTime(r);
        if (ts === null) continue;
        entities.push(ts);
        if (finite(r.fan_in_lock_wait_ms)) samples.push({ ts, value: r.fan_in_lock_wait_ms });
      }
      return finish(samples, entities, 0);
    }
    case "slotPermitWaitMs": {
      const d = data["fan-in-step-trace"];
      if (!d.evaluated) return { ...empty, carrierEvaluated: false };
      const entities = [];
      const samples = [];
      for (const r of d.rows) {
        if (r.event !== "step-end" || r.step !== "suite-admission") continue;
        const ts = carrierTime(r);
        if (ts === null) continue;
        entities.push(ts);
        if (finite(r.waited_ms)) samples.push({ ts, value: r.waited_ms });
      }
      return finish(samples, entities, 0);
    }
    case "suiteDurationMs": {
      const d = data["fan-in-step-trace"];
      if (!d.evaluated) return { ...empty, carrierEvaluated: false };
      const entities = [];
      const samples = [];
      for (const r of d.rows) {
        if (r.event !== "step-end" || r.step !== "suite-end") continue;
        const ts = carrierTime(r);
        if (ts === null) continue;
        entities.push(ts);
        if (finite(r.durationMs)) samples.push({ ts, value: r.durationMs });
      }
      return finish(samples, entities, 0);
    }
    case "reverifyDurationMs": {
      const d = data["fan-in-step-trace"];
      if (!d.evaluated) return { ...empty, carrierEvaluated: false };
      const entities = [];
      const samples = [];
      let notEvaluated = 0;
      for (const r of d.rows) {
        if (r.event !== "step-end" || r.step !== "rerun") continue;
        const ts = carrierTime(r);
        if (ts === null) continue;
        if (r.ok === false) {
          // rerun-not-evaluated is the ABSENCE of a re-verification, not a 0 ms one.
          notEvaluated++;
          continue;
        }
        entities.push(ts);
        if (finite(r.durationMs)) samples.push({ ts, value: r.durationMs });
      }
      return finish(samples, entities, notEvaluated);
    }
    case "suiteCpuTimeS": {
      const d = data["verification-round"];
      if (!d.evaluated) return { ...empty, carrierEvaluated: false };
      const entities = [];
      const samples = [];
      for (const r of d.rows) {
        const ts = carrierTime(r);
        if (ts === null) continue;
        entities.push(ts);
        if (finite(r.cpu_time_s)) samples.push({ ts, value: r.cpu_time_s });
      }
      return finish(samples, entities, 0);
    }
    case "landedPerHour":
    case "attemptsPerHour":
    case "failureShare": {
      const d = data["worker-outcome"];
      if (!d.evaluated) return { ...empty, carrierEvaluated: false };
      const entities = [];
      const landed = [];
      const red = [];
      for (const r of d.rows) {
        if (!r.mechanical_fan_in) continue;
        const ts = carrierTime(r);
        if (ts === null) continue;
        entities.push(ts);
        if (r.mechanical_fan_in.outcome === "landed") landed.push(ts);
        else if (r.mechanical_fan_in.outcome === "red") red.push(ts);
      }
      // attemptsPerHour counts EVERY attempt; landedPerHour counts only accepted landings.
      const samples = metricId === "attemptsPerHour" ? entities.map((ts) => ({ ts, value: 1 })) : landed.map((ts) => ({ ts, value: 1 }));
      return { samples, entities, red, notEvaluated: 0, carrierEvaluated: true, coverageStart: entities.length ? Math.min(...entities) : null };
    }
    case "retriesPerLanding": {
      const d = data["fan-in-retries"];
      if (!d.evaluated) return { ...empty, carrierEvaluated: false };
      const entities = [];
      const samples = [];
      for (const r of d.rows) {
        const ts = carrierTime(r);
        if (ts === null) continue;
        entities.push(ts);
        samples.push({ ts, value: 1 });
      }
      return finish(samples, entities, 0);
    }
    case "reverifyCountPerLanding": {
      const d = data["fan-in-step-trace"];
      if (!d.evaluated) return { ...empty, carrierEvaluated: false };
      const entities = [];
      const samples = [];
      for (const r of d.rows) {
        if (r.event !== "step-end" || r.step !== "rerun" || r.ok === false) continue;
        const ts = carrierTime(r);
        if (ts === null) continue;
        entities.push(ts);
        samples.push({ ts, value: 1 });
      }
      return finish(samples, entities, 0);
    }
    case "baseAdvancesPerHour":
    case "baseAdvancesPerLanding": {
      const d = data["fan-in-validated-candidates"];
      if (!d.evaluated) return { ...empty, carrierEvaluated: false };
      const entities = [];
      const samples = [];
      for (const r of d.rows) {
        const ts = carrierTime(r);
        if (ts === null) continue;
        entities.push(ts);
        samples.push({ ts, value: 1, baseSha: typeof r.baseSha === "string" ? r.baseSha : null });
      }
      return finish(samples, entities, 0);
    }
    case "developCommitsPerHour": {
      return { ...empty, git: true };
    }
    default:
      throw new Error(`unknown metric ${metricId}`);
  }
}

// ── window arithmetic ────────────────────────────────────────────────────────────────────────
function windowBounds(landedMs, offset, side) {
  return side === "pre" ? { start: landedMs - offset, end: landedMs } : { start: landedMs, end: landedMs + offset };
}

function coveredUntil(endMs, nowMs) {
  return Math.min(endMs, nowMs);
}

export function distributionArm(extracted, start, end, nowMs) {
  const carrierStart = Number.isFinite(extracted.coverageStart) ? extracted.coverageStart : -Infinity;
  const covStart = Math.max(start, carrierStart);
  const covEnd = Math.min(end, nowMs);
  const carrierOk = start >= carrierStart;
  const timeOk = covEnd >= end;
  const complete = carrierOk && timeOk;
  const inWin = (t) => t >= covStart && t < covEnd;
  const vals = extracted.samples.filter((s) => inWin(s.ts)).map((s) => s.value);
  const entities = extracted.entities.filter(inWin).length;
  const n = vals.length;
  const absent = Math.max(0, entities - n);
  const coveredHours = round(Math.max(0, (covEnd - covStart) / HOUR_MS));
  const sorted = [...vals].sort((a, b) => a - b);
  const stat = n
    ? { n, p50: percentileOf(sorted, 50), p95: percentileOf(sorted, 95), max: sorted[sorted.length - 1], min: sorted[0] }
    : null;
  const base = {
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    coveredHours,
    complete,
    entities,
    n,
    absent,
    p50: null,
    p95: null,
    max: null,
    min: null,
    state: "unknown",
    reason: null,
  };
  if (!complete) {
    const why = [];
    if (!carrierOk) {
      why.push(
        `carrier coverage starts at ${new Date(carrierStart).toISOString()}, after this window starts (${coveredHours}h of ${round((end - start) / HOUR_MS)}h available)`,
      );
    }
    if (!timeOk) why.push(`window ends after generatedAt (${coveredHours}h of ${round((end - start) / HOUR_MS)}h available)`);
    return { ...base, reason: why.join("; "), ...(stat ? { partial: { ...stat, note: "covered portion only — NOT the requested window reading" } } : {}) };
  }
  if (n === 0) {
    return {
      ...base,
      reason: extracted.carrierEvaluated
        ? `carrier covers the window but carries no numeric sample (${entities} candidate record(s), all absent)`
        : "carrier unreadable",
    };
  }
  return { ...base, ...stat, state: "measured" };
}

export function countArm(metricId, extracted, start, end, nowMs) {
  const carrierStart = Number.isFinite(extracted.coverageStart) ? extracted.coverageStart : -Infinity;
  const covStart = Math.max(start, carrierStart);
  const covEnd = Math.min(end, nowMs);
  const carrierOk = start >= carrierStart;
  const timeOk = covEnd >= end;
  const complete = carrierOk && timeOk;
  const inWin = (t) => t >= covStart && t < covEnd;
  const samples = extracted.samples.filter((s) => inWin(s.ts));
  const entities = extracted.entities.filter(inWin).length;
  const coveredHours = Math.max(0, (covEnd - covStart) / HOUR_MS);
  const coverageReason = complete
    ? null
    : [
        !carrierOk
          ? `carrier coverage starts at ${new Date(carrierStart).toISOString()}, after this window starts`
          : null,
        !timeOk ? "window ends after generatedAt" : null,
      ]
        .filter(Boolean)
        .join("; ");
  const base = {
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    coveredHours: round(coveredHours),
    complete,
    entities,
    n: samples.length,
    absent: Math.max(0, entities - samples.length),
  };
  const partialOf = (count, rate) => ({
    coveredHours: round(coveredHours),
    n: count,
    rate: complete ? null : rate,
    note: "covered portion only — NOT the requested window reading",
  });
  if (metricId === "failureShare") {
    const red = (extracted.red || []).filter(inWin).length;
    const ok = complete && entities > 0;
    const rate = entities > 0 ? round(red / entities, 4) : null;
    return {
      ...base,
      red,
      rate: ok ? rate : null,
      state: ok ? "measured" : "unknown",
      reason: complete ? (entities === 0 ? "no attempt in window" : null) : coverageReason,
      ...(complete ? {} : { partial: partialOf(red, rate) }),
    };
  }
  if (metricId === "landedPerHour" || metricId === "attemptsPerHour" || metricId === "baseAdvancesPerHour" || metricId === "developCommitsPerHour") {
    const rate = coveredHours > 0 ? round(samples.length / coveredHours, 4) : null;
    return {
      ...base,
      count: samples.length,
      rate: complete && coveredHours > 0 ? rate : null,
      state: complete && coveredHours > 0 ? "measured" : "unknown",
      reason: complete ? null : coverageReason,
      ...(complete ? {} : { partial: partialOf(samples.length, rate) }),
    };
  }
  // per-landing ratios: count in this window; the denominator (landings in the SAME arm) is filled
  // by the caller so both halves are read from the same window.
  return {
    ...base,
    count: samples.length,
    rate: null,
    state: complete ? "measured" : "unknown",
    reason: complete ? null : coverageReason,
    ...(complete ? {} : { partial: partialOf(samples.length, null) }),
  };
}

// ── git readings ────────────────────────────────────────────────────────────────────────────
export function gitCommitTimes(repoRoot) {
  try {
    const out = execFileSync("git", ["-C", repoRoot, "log", "develop", "--format=%ct"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 120_000,
    });
    return out
      .split("\n")
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n))
      .map((s) => s * 1000);
  } catch {
    return null;
  }
}

// ── derivation ──────────────────────────────────────────────────────────────────────────────
function iso8(ms) {
  // UTC+8 rendering of the same instant (fixed offset, no DST).
  return new Date(ms + UTC8_OFFSET_MS).toISOString().replace("Z", "+08:00");
}

function firstWitness(change, data, landedMs) {
  const id = change.id;
  if (id === "suite-out-of-global-lock") {
    const d = data["worker-outcome"];
    if (!d.evaluated) return { evaluated: false, reason: "worker-outcome unreadable" };
    for (const r of d.rows) {
      const ts = carrierTime(r);
      if (ts === null || ts < landedMs) continue;
      const h = r.mechanical_fan_in?.lockHoldSecs;
      if (!finite(h) || !r.suite_started_at || !r.suite_ended_at) continue;
      const suiteS = (Date.parse(r.suite_ended_at) - Date.parse(r.suite_started_at)) / 1000;
      if (finite(suiteS) && suiteS > 0 && h < suiteS) {
        return {
          evaluated: true,
          at: new Date(ts).toISOString(),
          predicate: "lockHoldSecs < suite duration (suite not under the lock)",
          evidence: { task: r.task, lockHoldSecs: h, suiteSeconds: round(suiteS), rowTs: r.ts },
        };
      }
    }
    return { evaluated: true, at: null, predicate: "lockHoldSecs < suite duration", note: "no witnessing attempt after landing" };
  }
  if (id === "admission-bounded-by-slots") {
    const d = data["fan-in-step-trace"];
    if (!d.evaluated) return { evaluated: false, reason: "fan-in-step-trace unreadable" };
    const hit = d.rows.find((r) => r.event === "step-end" && r.step === "suite-admission" && carrierTime(r) !== null && carrierTime(r) >= landedMs);
    return hit
      ? {
          evaluated: true,
          at: new Date(carrierTime(hit)).toISOString(),
          predicate: "first suite-admission step-end after landing",
          evidence: { task: hit.task, waited_ms: hit.waited_ms ?? null, slots: hit.slots ?? null, rowTs: hit.ts },
        }
      : { evaluated: true, at: null, predicate: "first suite-admission step-end after landing", note: "none after landing" };
  }
  return { evaluated: true, at: null, note: change.witness };
}

function detectOverlaps(change, changeLandedMs, otherChanges) {
  // A change is unidentifiable for the 24h comparison when ANOTHER listed change landed inside
  // [pre-24h, post-24h]. (The 7d arms overlap by construction — reported in the confounder.)
  const start = changeLandedMs - 24 * HOUR_MS;
  const end = changeLandedMs + 24 * HOUR_MS;
  return otherChanges
    .filter((o) => o.id !== change.id)
    .filter((o) => o.landedMs >= start && o.landedMs <= end)
    .map((o) => ({ id: o.id, landedAtUtc: new Date(o.landedMs).toISOString() }));
}

function deriveCore({ root, carriersDir, nowMs }) {
  const data = loadCarriers(carriersDir);
  const landed = CHANGES.map((c) => ({ ...c, landedMs: Date.parse(c.landedAtUtc) }));
  const gitTimes = gitCommitTimes(root);

  const changes = [];
  for (const change of landed) {
    const overlaps = detectOverlaps(change, change.landedMs, landed);
    const readings = {};
    const counters = {};
    for (const metricId of change.metrics) {
      const def = METRICS[metricId];
      const extracted = extractMetric(metricId, data);
      const arms = {};
      if (def.kind === "distribution") {
        for (const off of OFFSETS) {
          for (const side of ["pre", "post"]) {
            const { start, end } = windowBounds(change.landedMs, off.hours * HOUR_MS, side);
            arms[`${side}-${off.id}`] = distributionArm(extracted, start, end, nowMs);
          }
        }
        readings[metricId] = {
          unit: def.unit,
          kind: def.kind,
          source: def.sourceId,
          query: def.query,
          notEvaluated: extracted.notEvaluated || 0, // rerun-not-evaluated rows (not 0 ms samples)
          arms,
        };
      } else if (def.kind === "count") {
        for (const off of OFFSETS) {
          for (const side of ["pre", "post"]) {
            const { start, end } = windowBounds(change.landedMs, off.hours * HOUR_MS, side);
            const ext = metricId === "developCommitsPerHour"
              ? {
                  samples: (gitTimes || []).map((ts) => ({ ts, value: 1 })),
                  entities: (gitTimes || []).map((ts) => ({ ts })).map((x) => x.ts),
                  carrierEvaluated: gitTimes !== null,
                  notEvaluated: 0,
                  coverageStart: gitTimes && gitTimes.length ? Math.min(...gitTimes) : null,
                }
              : extracted;
            arms[`${side}-${off.id}`] = countArm(metricId, ext, start, end, nowMs);
          }
        }
        // Ratios get their denominator from the SAME arm's landing count.
        if (metricId === "retriesPerLanding" || metricId === "reverifyCountPerLanding" || metricId === "baseAdvancesPerLanding") {
          const landedExt = extractMetric("landedPerHour", data);
          for (const off of OFFSETS) {
            for (const side of ["pre", "post"]) {
              const { start, end } = windowBounds(change.landedMs, off.hours * HOUR_MS, side);
              const denom = countArm("landedPerHour", landedExt, start, end, nowMs);
              const arm = arms[`${side}-${off.id}`];
              arm.landings = denom.count;
              arm.rate = denom.count > 0 ? round(arm.count / denom.count, 4) : null;
              if (arm.state !== "measured") arm.rate = null;
            }
          }
        }
        counters[metricId] = {
          unit: def.unit,
          kind: def.kind,
          source: def.sourceId,
          query: def.query,
          arms,
        };
      }
    }

    const witness = firstWitness(change, data, change.landedMs);
    const witnessMs = witness.at ? Date.parse(witness.at) : null;
    changes.push({
      id: change.id,
      task: change.task,
      landedAtUtc: change.landedAtUtc,
      landedAtUtc8: iso8(change.landedMs),
      mechanism: change.mechanism,
      deployment: {
        witnessKind: change.witness,
        firstWitnessedAt: witness.at ?? null,
        firstWitnessedAtUtc8: witnessMs !== null ? iso8(witnessMs) : null,
        lagHours: witnessMs !== null ? round((witnessMs - change.landedMs) / HOUR_MS, 3) : null,
        evaluated: witness.evaluated,
        note: witness.evaluated
          ? witness.at
            ? "a structural carrier reading proves the mechanism executed after landing"
            : witness.note ?? "no structural witness is observable"
          : witness.reason,
        evidence: witness.evidence ?? null,
      },
      readings,
      counters,
      identifiability: {
        level: overlaps.length > 0 ? "unidentifiable" : "associational",
        overlappingChanges: overlaps,
        reason:
          overlaps.length > 0
            ? `another listed change landed inside the ${"24h"} comparison window (${overlaps.map((o) => o.id).join(", ")}); a pre/post delta cannot be assigned to this change`
            : "no other listed change landed inside the 24h comparison window; the delta is associational, still not causal",
        causalClaim: false,
      },
    });
  }

  // rolling readings (daily for December + monthly over the whole carrier span)
  const holdExt = extractMetric("lockHoldSecs", data);
  const suiteExt = extractMetric("suiteDurationMs", data);
  const landedExt = extractMetric("landedPerHour", data);
  const daily = [];
  const decStart = Date.parse("2026-12-01T00:00:00.000Z");
  const dayCount = Math.ceil((nowMs - decStart) / DAY_MS);
  for (let i = 0; i < dayCount; i++) {
    const start = decStart + i * DAY_MS;
    const end = start + DAY_MS;
    const h = distributionArm(holdExt, start, end, nowMs);
    const s = distributionArm(suiteExt, start, end, nowMs);
    const l = countArm("landedPerHour", landedExt, start, end, nowMs);
    daily.push({
      dayUtc: new Date(start).toISOString().slice(0, 10),
      lockHold: { n: h.n, p50: h.p50, p95: h.p95, state: h.state },
      suiteDuration: { n: s.n, p50: s.p50, p95: s.p95, state: s.state },
      landed: { count: l.count, rate: l.rate, state: l.state },
    });
  }
  const monthlyMap = new Map();
  for (const s of holdExt.samples) {
    const key = new Date(s.ts).toISOString().slice(0, 7);
    if (!monthlyMap.has(key)) monthlyMap.set(key, { hold: [], landed: 0, suites: [] });
    monthlyMap.get(key).hold.push(s.value);
  }
  for (const s of suiteExt.samples) {
    const key = new Date(s.ts).toISOString().slice(0, 7);
    if (monthlyMap.has(key)) monthlyMap.get(key).suites.push(s.value);
  }
  for (const s of landedExt.samples) {
    const key = new Date(s.ts).toISOString().slice(0, 7);
    if (monthlyMap.has(key)) monthlyMap.get(key).landed++;
  }
  const monthly = [...monthlyMap.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([month, v]) => ({
      monthUtc: month,
      lockHoldSecs: { n: v.hold.length, p50: percentileOf(v.hold, 50), p95: percentileOf(v.hold, 95) },
      suiteDurationMs: { n: v.suites.length, p50: percentileOf(v.suites, 50), p95: percentileOf(v.suites, 95) },
      landed: v.landed,
    }));

  return { changes, rolling: { daily, monthly }, data, gitTimes };
}

// ── artifact build ──────────────────────────────────────────────────────────────────────────
function sha256File(file) {
  try {
    return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  } catch {
    return null;
  }
}

function scriptPathFrom(root) {
  // The script may be run from the main checkout or a task worktree; prefer <root>, else __dirname.
  const candidate = path.join(root, SCRIPT_REL);
  if (fs.existsSync(candidate)) return candidate;
  return fileURLToPath(import.meta.url);
}

function exposureCrossReference(root) {
  const file = path.join(root, EXPOSURE_MANIFEST_REL);
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return { evaluated: false, reason: "exposure manifest unreadable", digestSha256: null, changes: [] };
  }
  const landed = manifest?.windows?.overlap?.landedInsideBaselineWindow;
  return {
    evaluated: true,
    path: EXPOSURE_MANIFEST_REL,
    digestSha256: sha256File(file),
    generatedAt: manifest.generatedAt ?? null,
    changes: Array.isArray(landed)
      ? landed.map((r) => ({ ac: r.ac, mergedAt: r.mergedAt ?? null, deployedAt: r.deployedAt ?? null }))
      : [],
    note: "the same experiment family landed AC-957..966 inside this longitudinal window; they are a documented confounder, not an attribution",
  };
}

export function buildArtifact({ root, carriersDir, now = new Date() }) {
  const nowMs = now.getTime();
  const { changes, rolling, data, gitTimes } = deriveCore({ root, carriersDir, nowMs });

  const carriers = Object.entries(CARRIERS).map(([id, rel]) => {
    const d = data[id];
    const rows = d.evaluated ? d.rows : [];
    const times = rows.map(carrierTime).filter((t) => t !== null);
    return {
      id,
      path: rel,
      evaluated: d.evaluated,
      reason: d.reason,
      rows: rows.length,
      malformed: d.malformed.length,
      firstTs: times.length ? new Date(Math.min(...times)).toISOString() : null,
      lastTs: times.length ? new Date(Math.max(...times)).toISOString() : null,
    };
  });

  const metricCoverage = {};
  for (const [id, def] of Object.entries(METRICS)) {
    if (id === "developCommitsPerHour") {
      const g = gitTimes || [];
      metricCoverage[id] = {
        unit: def.unit,
        sourceId: def.sourceId,
        carrierEvaluated: gitTimes !== null,
        samples: g.length,
        firstSampleTs: g.length ? new Date(Math.min(...g)).toISOString() : null,
        lastSampleTs: g.length ? new Date(Math.max(...g)).toISOString() : null,
        notEvaluated: 0,
      };
      continue;
    }
    const ext = extractMetric(id, data);
    const times = ext.samples.map((s) => s.ts);
    metricCoverage[id] = {
      unit: def.unit,
      sourceId: def.sourceId,
      carrierEvaluated: ext.carrierEvaluated,
      samples: ext.samples.length,
      firstSampleTs: times.length ? new Date(Math.min(...times)).toISOString() : null,
      lastSampleTs: times.length ? new Date(Math.max(...times)).toISOString() : null,
      notEvaluated: ext.notEvaluated || 0,
    };
  }

  return {
    schema: SCHEMA,
    version: VERSION,
    generatedAt: new Date(nowMs).toISOString(),
    generatedBy: {
      script: SCRIPT_REL,
      scriptSha256: sha256File(scriptPathFrom(root)),
      developSha: gitHead(root),
      carrierRoot: carriersDir,
      node: process.version,
    },
    method: {
      purpose: "pre/post longitudinal readings for the fan-in changes; associations only, never causal attribution",
      readOnly: true,
      productionChanges: [],
      percentile: {
        definition: "nearest-rank, index = ceil((p/100)*n) - 1 clamped to [0,n-1]; p is a percent",
        mirrors: "plugin/scripts/dist-stats.ts#nearestRankIndex (same ceil(p*n)-1 convention)",
        emptyPolicy: "an empty sample answers null, never 0",
        pinned: PINNED_PERCENTILES,
      },
      allAttempts:
        "every carrier record in the window that could carry the metric is an entity; samples are only those with a numeric value; n + absent === entities. No landed-only filter, no zero imputation.",
      stateVocabulary: STATES,
      windows: {
        offsets: OFFSETS,
        rule: "pre = [landed - offset, landed); post = [landed, landed + offset); incomplete coverage is `unknown` with covered hours, never a truncated measurement.",
      },
      timezone: "all instants stored in UTC; UTC+8 is rendered alongside for the anchor and each change",
      baselineBasis: "successful COMPLETE record = a landed attempt with a recorded suite duration (the prior snapshot's stated basis); the all-attempts basis is reported separately",
      causality: "no causal conclusion: overlapping landings make a delta unidentifiable",
    },
    timezones: { primary: "UTC", reported: ["UTC", "UTC+8"], utc8OffsetHours: 8 },
    anchorRecheck: buildAnchorRecheck(data, nowMs),
    windows: {
      offsets: OFFSETS,
      rolling: { definition: "daily UTC buckets for December 2026, and monthly buckets over the whole carrier span", ...rolling },
    },
    changes,
    coverage: {
      carriers,
      metrics: metricCoverage,
      missing: [
        {
          metric: "slotPermitWaitMs",
          reason:
            "the suite-admission step exists only after gap-fan-in-admission-bounded-by-suite-slots landed; every pre arm is therefore unknown, not zero",
        },
        {
          metric: "suiteCpuTimeS",
          reason:
            "verification-round cpu_time_s only exists for the current ledger (2026-12-16 onward); pre arms of the 12/14-15 changes have no carrier (unknown, not 0); this metric is not used in any change's pre/post table",
        },
        {
          metric: "developCommitsPerHour",
          reason: "source is git; only available where the repo is readable. A missing git reading is unknown, never 0",
        },
      ],
    },
    confounders: buildConfounders(changes),
    findings: buildFindings(changes),
    exposureCrossReference: exposureCrossReference(root),
    sources: buildSources(),
  };
}

function gitHead(root) {
  try {
    return execFileSync("git", ["-C", root, "rev-parse", "develop"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

function buildAnchorRecheck(data, nowMs) {
  const ANCHOR_UTC = Date.parse("2026-12-14T08:50:00.000Z");
  const ANCHOR_UTC8 = iso8(ANCHOR_UTC);
  const wo = data["worker-outcome"];
  const items = [];
  items.push({
    item: "anchor-instant",
    recorded: "2026-12-14 16:50 (Beijing, UTC+8)",
    recomputed: `2026-12-14T16:50:00+08:00 = ${new Date(ANCHOR_UTC).toISOString()} (UTC)`,
    basis: "fixed UTC+8 offset arithmetic",
    verdict: "confirmed",
    reason: "16:50 at UTC+8 is 08:50 UTC; no DST in this offset",
  });

  if (!wo.evaluated) {
    items.push({ item: "carrier", recorded: "worker-outcome.jsonl", recomputed: null, verdict: "unknown", reason: wo.reason });
    return { anchor: { utc: new Date(ANCHOR_UTC).toISOString(), utc8: ANCHOR_UTC8 }, method: ANCHOR_METHOD, items, verdict: "unknown", causalClaim: false, note: "carrier unreadable" };
  }

  const arms = {};
  for (const [side, start, end] of [
    ["pre", ANCHOR_UTC - DAY_MS, ANCHOR_UTC],
    ["post", ANCHOR_UTC, ANCHOR_UTC + DAY_MS],
  ]) {
    const all = [];
    const complete = [];
    for (const r of wo.rows) {
      const ts = carrierTime(r);
      if (ts === null || ts < start || ts >= end) continue;
      const mi = r.mechanical_fan_in;
      if (!mi || mi.outcome !== "landed" || !finite(mi.lockHoldSecs)) continue;
      all.push({ ts, value: mi.lockHoldSecs });
      if (r.suite_started_at && r.suite_ended_at) complete.push({ ts, value: mi.lockHoldSecs });
    }
    const stat = (xs) => ({
      n: xs.length,
      p50: percentileOf(xs.map((x) => x.value), 50),
      p95: percentileOf(xs.map((x) => x.value), 95),
      max: xs.length ? Math.max(...xs.map((x) => x.value)) : null,
      min: xs.length ? Math.min(...xs.map((x) => x.value)) : null,
    });
    arms[side] = { allLanded: stat(all), completeRecords: stat(complete) };
  }

  const pre = arms.pre.allLanded;
  const post = arms.post.allLanded;
  const postSorted = wo.rows
    .filter((r) => {
      const ts = carrierTime(r);
      return ts !== null && ts >= ANCHOR_UTC && ts < ANCHOR_UTC + DAY_MS;
    })
    .filter((r) => r.mechanical_fan_in?.outcome === "landed" && finite(r.mechanical_fan_in.lockHoldSecs))
    .map((r) => ({ ts: carrierTime(r), value: r.mechanical_fan_in.lockHoldSecs }))
    .sort((a, b) => a.value - b.value);
  const postWithoutBoundary = postSorted.filter((r) => r.ts !== Date.parse("2026-12-14T08:50:06.314Z"));
  const boundary = postSorted.find((r) => r.ts === Date.parse("2026-12-14T08:50:06.314Z")) || null;

  items.push({
    item: "n-pre",
    recorded: 19,
    recomputed: pre.n,
    basis: "landed attempts with a numeric lockHoldSecs in [anchor-24h, anchor)",
    verdict: pre.n === 19 ? "confirmed" : "unknown",
    reason: pre.n === 19 ? "exact" : `all-attempts pre arm n=${pre.n}`,
  });
  items.push({
    item: "n-post",
    recorded: 29,
    recomputed: post.n,
    basis: "landed attempts with a numeric lockHoldSecs in [anchor, anchor+24h)",
    verdict: post.n === 29 ? "confirmed" : "unknown",
    reason:
      post.n === 29
        ? "exact"
        : `all-attempts post arm n=${post.n}; n=29 is reproducible only by excluding the boundary record at ${boundary ? new Date(boundary.ts).toISOString() : "n/a"} (${boundary ? boundary.value : "n/a"}s), which is 6.3s AFTER the claimed anchor instant. Dropping it would violate the all-attempts rule.`,
  });
  items.push({
    item: "lockHold-p50",
    recorded: { pre: 630, post: 2 },
    recomputed: { pre: pre.p50, post: post.p50 },
    basis: "landed attempts, all included",
    verdict: pre.p50 === 630 && post.p50 === 2 ? "confirmed" : "unknown",
    reason: pre.p50 === 630 && post.p50 === 2 ? "both arms reproduce exactly" : "one arm differs",
  });
  items.push({
    item: "lockHold-p95",
    recorded: { pre: 1376, post: 34 },
    recomputed: { pre: pre.p95, post: post.p95 },
    basis: "landed attempts, all included",
    verdict: pre.p95 === 1376 && post.p95 === 34 ? "confirmed" : "unknown",
    reason:
      pre.p95 === 1376 && post.p95 === 34
        ? "both arms reproduce exactly"
        : `pre P95=${pre.p95} reproduces 1376; post all-attempts P95=${post.p95} (max ${post.max}), NOT 34. P95=34 is reproducible only if the single boundary record ${boundary ? `(${boundary.value}s at ${new Date(boundary.ts).toISOString()}) ` : ""}is excluded, i.e. not every attempt is included. Under this task's all-attempts rule the anchor's post P95 is INCONSISTENT ⇒ unknown.`,
  });

  const nonRecoverable = items.filter((i) => i.verdict === "unknown").length;
  return {
    anchor: { utc: new Date(ANCHOR_UTC).toISOString(), utc8: ANCHOR_UTC8, claimedHoursPerArm: 24 },
    method: ANCHOR_METHOD,
    items,
    sensitivity: {
      pre: { allLanded: arms.pre.allLanded, completeRecords: arms.pre.completeRecords },
      post: { allLanded: arms.post.allLanded, completeRecords: arms.post.completeRecords },
      boundaryRecord: boundary ? { ts: new Date(boundary.ts).toISOString(), lockHoldSecs: boundary.value } : null,
      postWithoutBoundaryRecord: {
        n: postWithoutBoundary.length,
        p50: percentileOf(postWithoutBoundary.map((x) => x.value), 50),
        p95: percentileOf(postWithoutBoundary.map((x) => x.value), 95),
        max: postWithoutBoundary.length ? Math.max(...postWithoutBoundary.map((x) => x.value)) : null,
      },
      note: "the claimed post P95=34 and n=29 are reproduced ONLY by dropping the 08:50:06.314Z record; the all-attempts arm keeps it and reports P95=697",
    },
    verdict: nonRecoverable === 0 ? "fully-reproduced" : "partially-reproduced",
    causalClaim: false,
    note: "reproduction is arithmetic, not causal: the lock-hold drop coincides with the suite-out-of-lock change's deployment, but two listed changes landed within 1h45m and the 24h arms overlap them",
  };
}

const ANCHOR_METHOD =
  "recompute from .quay/worker-outcome.jsonl: landed attempts with numeric mechanical_fan_in.lockHoldSecs in the 24h arms around 2026-12-14T08:50:00Z; nearest-rank P50/P95; the all-attempts basis is primary, the prior snapshot's stated 'successful complete record' basis is reported as sensitivity";

function buildConfounders(changes) {
  const out = [
    {
      id: "overlapping-changes",
      kind: "temporal-overlap",
      status: "unidentifiable",
      detail:
        "the five fan-in changes landed 2026-12-14T08:49Z .. 2026-12-16T08:24Z (2-68h apart). Every 24h and 72h window overlaps at least one other change; differences are reported as associations and never assigned to a single change.",
    },
    {
      id: "deployment-lag",
      kind: "deployment",
      status: "partly-measured",
      detail:
        "the driver loads code from the main checkout at process start, so a landing's effect appears at the next restart. The structural witness instant is recorded per change where one exists (lock hold < suite duration at 2026-12-14T10:34:29Z; first suite-admission step at 2026-12-15T08:11:15Z).",
    },
    {
      id: "experiment-family",
      kind: "composition",
      status: "documented",
      detail:
        "GOAL-918 AC-957..966 landed inside the same span (see exposureCrossReference); their effects are indistinguishable from the fan-in changes in these windows.",
    },
    {
      id: "attempt-basis",
      kind: "measurement-definition",
      status: "measured",
      detail:
        "P95 is sensitive to whether a single boundary attempt is included (anchor post arm: 34s without it, 697s with it). The all-attempts basis is used everywhere here; the prior snapshot's basis is stated in its recheck.",
    },
    {
      id: "host-load",
      kind: "load",
      status: "not-carried",
      detail:
        "no continuous host-load carrier spans the whole window; verification-round load only starts 2026-12-16. The resource gate and scheduler changes are therefore an unmeasured confounder, not a zero.",
    },
  ];
  return out;
}

function buildFindings(changes) {
  const byId = Object.fromEntries(changes.map((c) => [c.id, c]));
  const hold = byId["suite-out-of-global-lock"]?.readings?.lockHoldSecs?.arms ?? {};
  const slot = byId["admission-bounded-by-slots"]?.readings?.slotPermitWaitMs?.arms ?? {};
  return [
    {
      id: "lock-hold-collapse",
      claim:
        "the global fan-in lock is no longer held across the suite: lock hold falls from a pre P50 of ~600s to ~1-2s, and the first attempt whose lock hold is shorter than its own suite duration appears at 2026-12-14T10:34:29Z",
      status: "hypothesis-only",
      attribution: "not-identifiable",
      evidence: {
        pre24: { n: hold["pre-24h"]?.n ?? null, p50: hold["pre-24h"]?.p50 ?? null, p95: hold["pre-24h"]?.p95 ?? null },
        post24: { n: hold["post-24h"]?.n ?? null, p50: hold["post-24h"]?.p50 ?? null, p95: hold["post-24h"]?.p95 ?? null },
      },
      basis: "structural witness + pre/post distribution; the two-slot canary landed 1h45m later, so the exact attribution to the suite-out-of-lock task is not separable",
    },
    {
      id: "slot-permit-wait-unobservable-pre",
      claim: "slot permit wait has NO pre-change reading: the suite-admission step is created by the admission change itself",
      status: "hypothesis-only",
      attribution: "not-identifiable",
      evidence: {
        post24: { n: slot["post-24h"]?.n ?? null, p50: slot["post-24h"]?.p50 ?? null, p95: slot["post-24h"]?.p95 ?? null },
        pre24: { n: slot["pre-24h"]?.n ?? null, p50: slot["pre-24h"]?.p50 ?? null, state: slot["pre-24h"]?.state ?? null },
      },
      basis: "the metric's first sample is after the change; absence of a pre reading is `unknown`, never 0",
    },
  ];
}

function buildSources() {
  return Object.entries(METRICS).map(([metricId, def]) => ({
    id: def.sourceId,
    metric: metricId,
    carrier: CARRIERS[def.sourceId] ?? (def.sourceId === "git" ? "git develop" : "unknown"),
    query: def.query,
    window: "per-change arms: 24h/72h/7d pre and post, UTC",
    readOnly: true,
  }));
}

// ── validation ──────────────────────────────────────────────────────────────────────────────
const REQUIRED_ITEMS = ["anchor-instant", "n-pre", "n-post", "lockHold-p50", "lockHold-p95"];

function sameNumber(a, b) {
  if (a === null || b === null) return a === b;
  return typeof a === "number" && typeof b === "number" && Math.abs(a - b) < 1e-6;
}

export function validate(artifact, opts) {
  const errors = [];
  const notEvaluated = [];
  const push = (where, msg) => errors.push(`${where}: ${msg}`);

  // structural
  if (artifact.schema !== SCHEMA) push("schema", `expected ${SCHEMA}, got ${artifact.schema}`);
  if (artifact.version !== VERSION) push("version", `expected ${VERSION}, got ${artifact.version}`);
  if (typeof artifact.generatedAt !== "string" || !Number.isFinite(Date.parse(artifact.generatedAt))) {
    push("generatedAt", "must be an ISO instant");
  }
  if (artifact.method?.readOnly !== true) push("method.readOnly", "must be true (this analysis writes no production state)");
  if (!Array.isArray(artifact.method?.productionChanges) || artifact.method.productionChanges.length !== 0) {
    push("method.productionChanges", "must be an empty array (no threshold/config change)");
  }
  if (artifact.method?.allAttempts === undefined) push("method.allAttempts", "the all-attempts rule must be stated");

  // percentile convention is pinned
  for (const v of PINNED_PERCENTILES) {
    const got = percentileOf(v.sample, v.p);
    if (!sameNumber(got, v.expected)) push("percentile.pinned", `p${v.p} of ${JSON.stringify(v.sample)} = ${got}, pinned ${v.expected}`);
  }

  // timezones
  if (artifact.timezones?.primary !== "UTC") push("timezones.primary", "must be UTC");
  if (!Array.isArray(artifact.timezones?.reported) || !artifact.timezones.reported.includes("UTC+8")) {
    push("timezones.reported", "must include UTC+8");
  }

  // windows
  const ids = (artifact.windows?.offsets || []).map((o) => o.id);
  for (const want of ["24h", "72h", "7d"]) if (!ids.includes(want)) push("windows.offsets", `missing ${want}`);
  if (!Array.isArray(artifact.windows?.rolling?.daily) || artifact.windows.rolling.daily.length === 0) {
    push("windows.rolling.daily", "must carry daily rolling buckets");
  }
  if (!Array.isArray(artifact.windows?.rolling?.monthly) || artifact.windows.rolling.monthly.length === 0) {
    push("windows.rolling.monthly", "must carry monthly rolling buckets");
  }

  // changes / readings / accounting
  const changes = Array.isArray(artifact.changes) ? artifact.changes : [];
  if (changes.length !== CHANGES.length) push("changes", `expected ${CHANGES.length} changes, got ${changes.length}`);
  const seen = new Set();
  for (const c of changes) {
    const where = `change ${c.id}`;
    if (!CHANGES.some((x) => x.id === c.id)) push(where, "unknown change id");
    seen.add(c.id);
    if (typeof c.task !== "string" || !c.task) push(where, "task must be named");
    const landedMs = Date.parse(c.landedAtUtc);
    if (!Number.isFinite(landedMs)) push(where, "landedAtUtc must be an ISO instant");
    if (c.landedAtUtc8 === undefined) push(where, "landedAtUtc8 is required (UTC+8 rendering)");
    if (typeof c.mechanism !== "string" || c.mechanism.length < 20) push(where, "mechanism must be stated");
    if (!c.deployment || typeof c.deployment.evaluated !== "boolean") push(where, "deployment witness is required");
    if (!["unidentifiable", "associational"].includes(c.identifiability?.level)) push(where, "identifiability.level must be unidentifiable|associational");
    if (c.identifiability?.causalClaim !== false) push(where, "identifiability.causalClaim must be false");
    // overlap → unidentifiable, enforced mechanically
    const overlaps = CHANGES.filter((o) => o.id !== c.id)
      .map((o) => Date.parse(o.landedAtUtc))
      .filter((t) => t >= landedMs - 24 * HOUR_MS && t <= landedMs + 24 * HOUR_MS);
    if (overlaps.length > 0 && c.identifiability?.level !== "unidentifiable") {
      push(where, "another listed change landed inside the 24h comparison window but level is not `unidentifiable`");
    }

    const spec = CHANGES.find((x) => x.id === c.id);
    if (spec) {
      for (const metricId of spec.metrics) {
        const inReadings = c.readings?.[metricId];
        const inCounters = c.counters?.[metricId];
        const reading = inReadings || inCounters;
        const mw = `${where} ${metricId}`;
        if (!reading) {
          push(mw, "missing reading");
          continue;
        }
        if (!reading.unit) push(mw, "unit is required");
        if (!reading.query) push(mw, "source query is required (a reader must be able to re-run it)");
        for (const off of ["24h", "72h", "7d"]) {
          for (const side of ["pre", "post"]) {
            const arm = reading.arms?.[`${side}-${off}`];
            const aw = `${mw} ${side}-${off}`;
            if (!arm) {
              push(aw, "arm missing");
              continue;
            }
            if (!STATES.includes(arm.state)) push(aw, `state ${arm.state} not in ${STATES.join("|")}`);
            if (typeof arm.coveredHours !== "number") push(aw, "coveredHours is required");
            if (typeof arm.complete !== "boolean") push(aw, "complete is required");
            if (typeof arm.entities !== "number" || typeof arm.n !== "number" || typeof arm.absent !== "number") {
              push(aw, "entities/n/absent must be numbers (the all-attempts accounting)");
            } else if (arm.complete && arm.n + arm.absent !== arm.entities) {
              push(aw, `accounting: n(${arm.n}) + absent(${arm.absent}) !== entities(${arm.entities})`);
            }
            if (arm.state === "measured") {
              if (!arm.complete) push(aw, "measured requires complete coverage");
              if (!(arm.n > 0)) push(aw, "measured requires n > 0");
              if (reading.kind === "distribution") {
                for (const k of ["p50", "p95", "max"]) {
                  if (typeof arm[k] !== "number") push(aw, `measured distribution requires numeric ${k}`);
                }
                if (typeof arm.p50 === "number" && typeof arm.p95 === "number" && !(arm.p50 <= arm.p95)) {
                  push(aw, `p50(${arm.p50}) > p95(${arm.p95})`);
                }
                if (typeof arm.p95 === "number" && typeof arm.max === "number" && !(arm.p95 <= arm.max)) {
                  push(aw, `p95(${arm.p95}) > max(${arm.max})`);
                }
              } else {
                if (metricId === "failureShare") {
                  if (typeof arm.rate !== "number") push(aw, "measured failureShare requires a numeric rate");
                } else if (reading.kind === "count") {
                  if (typeof arm.count !== "number") push(aw, `measured count requires numeric count`);
                  if (!(arm.coveredHours > 0)) push(aw, "measured count requires coveredHours > 0");
                  if (arm.rate !== null && typeof arm.rate !== "number") push(aw, "rate must be a number or null");
                }
              }
            } else if (arm.state === "unknown") {
              if (reading.kind === "distribution" && (arm.p50 !== null || arm.p95 !== null)) {
                push(aw, "unknown arm must not carry a percentile (it would read as measured)");
              }
              if (reading.kind !== "distribution" && arm.rate !== null) {
                push(aw, "unknown count arm must not carry a rate");
              }
              if (typeof arm.reason !== "string" || arm.reason.length < 8) push(aw, "unknown arm needs a named reason");
            }
          }
        }
      }
    }
  }
  for (const spec of CHANGES) if (!seen.has(spec.id)) push("changes", `missing change ${spec.id}`);

  // anchor recheck
  const ar = artifact.anchorRecheck;
  if (!ar || !Array.isArray(ar.items)) {
    push("anchorRecheck", "items are required");
  } else {
    const got = new Set(ar.items.map((i) => i.item));
    for (const want of REQUIRED_ITEMS) if (!got.has(want)) push("anchorRecheck.items", `missing ${want}`);
    for (const i of ar.items) {
      if (!["confirmed", "unknown"].includes(i.verdict)) push(`anchorRecheck ${i.item}`, `verdict ${i.verdict} must be confirmed|unknown`);
      if (i.verdict === "unknown" && (typeof i.reason !== "string" || i.reason.length < 8)) push(`anchorRecheck ${i.item}`, "unknown needs a reason");
    }
    if (ar.causalClaim !== false) push("anchorRecheck.causalClaim", "must be false (no causal conclusion from a snapshot)");
    if (ar.sensitivity === undefined) push("anchorRecheck.sensitivity", "the basis sensitivity must be recorded");
  }

  // findings are hypotheses only
  for (const f of artifact.findings || []) {
    if (f.status !== "hypothesis-only") push(`finding ${f.id}`, `status must be hypothesis-only, got ${f.status}`);
    if (f.attribution === "causal") push(`finding ${f.id}`, "attribution must not be causal");
  }
  if (!Array.isArray(artifact.findings) || artifact.findings.length === 0) push("findings", "at least one hypothesis-only finding required");

  // coverage
  if (!Array.isArray(artifact.coverage?.missing) || artifact.coverage.missing.length === 0) {
    push("coverage.missing", "missing-coverage declarations are required (e.g. slot permit wait has no pre carrier)");
  }

  // self-integrity: the script content that produced this artifact
  if (opts?.root) {
    const actual = sha256File(path.join(opts.root, SCRIPT_REL));
    if (actual === null) {
      notEvaluated.push(`self-hash: ${SCRIPT_REL} not readable under ${opts.root}`);
    } else if (artifact.generatedBy?.scriptSha256 !== actual) {
      push("generatedBy.scriptSha256", `artifact says ${artifact.generatedBy?.scriptSha256}, script is ${actual}`);
    }
  }

  // developSha existence (when git is available)
  if (artifact.generatedBy?.developSha && opts?.root) {
    try {
      execFileSync("git", ["-C", opts.root, "cat-file", "-e", `${artifact.generatedBy.developSha}^{commit}`], { stdio: "ignore" });
    } catch {
      push("generatedBy.developSha", `${artifact.generatedBy.developSha} is not a commit in ${opts.root}`);
    }
  }

  // exposure cross-reference digest
  if (opts?.root && artifact.exposureCrossReference?.evaluated) {
    const file = path.join(opts.root, EXPOSURE_MANIFEST_REL);
    const actual = sha256File(file);
    if (actual === null) notEvaluated.push(`exposure manifest not readable under ${opts.root}`);
    else if (actual !== artifact.exposureCrossReference.digestSha256) {
      push("exposureCrossReference.digestSha256", "the exposure manifest changed; the cross-reference must be regenerated");
    }
  } else if (artifact.exposureCrossReference && artifact.exposureCrossReference.evaluated === false) {
    notEvaluated.push(`exposure manifest cross-reference: ${artifact.exposureCrossReference.reason}`);
  }

  // carrier re-derivation (explicit --carriers only)
  if (opts?.carriersDir) {
    const nowMs = Date.parse(artifact.generatedAt);
    const fresh = deriveCore({ root: opts.root, carriersDir: opts.carriersDir, nowMs });
    const freshById = Object.fromEntries(fresh.changes.map((c) => [c.id, c]));
    for (const c of changes) {
      const f = freshById[c.id];
      if (!f) continue;
      for (const [metricId, reading] of Object.entries(c.readings || {})) {
        const fr = f.readings?.[metricId];
        if (!fr) continue;
        for (const [armId, arm] of Object.entries(reading.arms || {})) {
          const fa = fr.arms?.[armId];
          if (!fa) continue;
          for (const k of ["n", "absent", "entities", "p50", "p95", "max"]) {
            if (!sameNumber(arm[k] ?? null, fa[k] ?? null)) {
              push(`rederive ${c.id} ${metricId} ${armId}`, `recorded ${k}=${arm[k]} ≠ re-read ${fa[k]}`);
            }
          }
          for (const k of ["n", "p50", "p95", "max"]) {
            if (!sameNumber(arm.partial?.[k] ?? null, fa.partial?.[k] ?? null)) {
              push(`rederive ${c.id} ${metricId} ${armId} partial`, `recorded ${k}=${arm.partial?.[k]} ≠ re-read ${fa.partial?.[k]}`);
            }
          }
        }
      }
      for (const [metricId, counter] of Object.entries(c.counters || {})) {
        const fc = f.counters?.[metricId];
        if (!fc) continue;
        for (const [armId, arm] of Object.entries(counter.arms || {})) {
          const fa = fc.arms?.[armId];
          if (!fa) continue;
          for (const k of ["n", "count", "entities", "rate", "red", "landings"]) {
            if (arm[k] !== undefined && !sameNumber(arm[k] ?? null, fa[k] ?? null)) {
              push(`rederive ${c.id} ${metricId} ${armId}`, `recorded ${k}=${arm[k]} ≠ re-read ${fa[k]}`);
            }
          }
        }
      }
    }
  } else {
    notEvaluated.push("carrier readings: not re-derived (no --carriers <workspace>/.quay given); a worktree .quay is a partial snapshot");
    notEvaluated.push("rolling buckets: not re-derived (same reason)");
  }

  return { errors, notEvaluated };
}

// ── cli ─────────────────────────────────────────────────────────────────────────────────────
function usage() {
  return [
    "usage: node scripts/analysis/goal918-fanin-longitudinal.mjs [--check | --rebuild]",
    "         [--root <repo>] [--carriers <workspace>/.quay] [--out <path>] [--json]",
    "",
    "  --check      validate the checked-in artifact (default)",
    "  --rebuild    regenerate it from live carriers (requires --carriers)",
    "  --carriers   the production .quay directory; never auto-detected (a task worktree's .quay",
    "               is a partial snapshot and would fake a red)",
    "  --root       repo root (default: cwd)",
    "  --out        artifact path for --rebuild (default: <root>/" + ARTIFACT_REL + ")",
  ].join("\n");
}

function parseArgs(argv) {
  const opts = { mode: "check", root: process.cwd(), carriersDir: null, out: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--check") opts.mode = "check";
    else if (a === "--rebuild") opts.mode = "rebuild";
    else if (a === "--root") opts.root = path.resolve(argv[++i]);
    else if (a === "--carriers") opts.carriersDir = path.resolve(argv[++i]);
    else if (a === "--out") opts.out = path.resolve(argv[++i]);
    else if (a === "--json") opts.json = true;
    else if (a === "--help" || a === "-h") {
      console.log(usage());
      process.exit(0);
    } else {
      console.error(`unknown argument: ${a}\n${usage()}`);
      process.exit(2);
    }
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.mode === "rebuild") {
    if (!opts.carriersDir) {
      console.error(
        "goal918-fanin-longitudinal: --rebuild needs a readable carrier directory (--carriers <workspace>/.quay); a task worktree's .quay holds only config.yml",
      );
      process.exit(3);
    }
    const artifact = buildArtifact({ root: opts.root, carriersDir: opts.carriersDir, now: new Date() });
    const out = opts.out || path.join(opts.root, ARTIFACT_REL);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(artifact, null, 2)}\n`);
    const check = validate(artifact, { root: opts.root, carriersDir: opts.carriersDir });
    if (check.errors.length) {
      for (const e of check.errors) console.error(`FAIL ${e}`);
      console.error(`goal918-fanin-longitudinal: wrote ${out} but it fails its own check (${check.errors.length})`);
      process.exit(1);
    }
    console.log(
      `goal918-fanin-longitudinal: wrote ${path.relative(opts.root, out)} — ${artifact.changes.length} changes; anchor ${artifact.anchorRecheck.verdict}`,
    );
    process.exit(0);
  }

  const artifactPath = path.join(opts.root, ARTIFACT_REL);
  let artifact;
  try {
    artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
  } catch (e) {
    console.error(`goal918-fanin-longitudinal: not evaluated — cannot read ${ARTIFACT_REL} (${e.code || e.message})`);
    process.exit(3);
  }

  const { errors, notEvaluated } = validate(artifact, { root: opts.root, carriersDir: opts.carriersDir });
  const summary = {
    changes: artifact.changes?.length ?? 0,
    anchorVerdict: artifact.anchorRecheck?.verdict ?? null,
    anchorItems: (artifact.anchorRecheck?.items || []).map((i) => ({ item: i.item, verdict: i.verdict })),
    errors,
    notEvaluated,
  };
  if (opts.json) console.log(JSON.stringify(summary, null, 2));
  if (errors.length) {
    for (const e of errors) console.error(`FAIL ${e}`);
    console.error(`goal918-fanin-longitudinal: ${errors.length} violation(s)`);
    process.exit(1);
  }
  if (notEvaluated.length) {
    for (const n of notEvaluated) console.error(`NOT-EVALUATED ${n}`);
    console.error(
      `goal918-fanin-longitudinal: PASS on ${summary.changes} changes; ${notEvaluated.length} reading(s) not re-read (pass NOT claimed for those)`,
    );
    process.exit(0);
  }
  console.log(`goal918-fanin-longitudinal: PASS — ${summary.changes} changes, every re-derivable reading agrees`);
  process.exit(0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}
