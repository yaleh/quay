#!/usr/bin/env node
// GOAL-918 / T3 — READY-SUPPLY PROFILE (read-only instrument).
//
// ── WHAT IT ANSWERS ──────────────────────────────────────────────────────────────────────────────
// AC-958 decomposed the slot-release→dispatch gap of three projects over one 72h window. This task
// re-checks that reading and re-decomposes IDLE SLOT-HOURS by the layer that held the slot:
//
//   depends-on          the ready candidates all had a live unmet `depends_on`
//   no-ready-candidate  no task was in `ready` status (or every candidate was already running)
//   touches             a ready candidate overlapped an in-flight task's declared `## Touches`
//   selector            the selector reported an infra failure in the interval
//   poll-wait           a free slot AND an eligible candidate existed, but the driver had not polled
//
// and layers the answer by project, by the dispatched task's TYPE (declared labels) and by its
// COMPLEXITY (declared `## Touches` count, in the buckets AC-958's own Proposal fixed: 1–3 / 4–8 / >8).
//
// The three quantities this profile separates are routinely collapsed into one:
//   idle slot-hours   worker-slot-hours: Σ over worker-round intervals of (cap − in_flight) × dt
//   dispatch supply   per dispatched task: dispatched_at − slot-idle instant (how fast supply moved)
//   concurrency       cap vs occupancy: is the resource the binding constraint, or is supply?
//
// ── SINGLE SOURCE OF TRUTH (ADR-004) ────────────────────────────────────────────────────────────
// The idle-slot decomposition is NOT re-implemented here. `--rebuild` imports
// `plugin/scripts/dispatch-gap-profile.ts` and calls its `buildProjectProfile` — the same function
// that produced `docs/analysis/dispatch-gap-72h.json` (AC-958). The interval loop (dt capped at the
// driver-down window), the capacity resolution (`drivers.yml` kinds.worker.cap), the class
// attribution and the touches/deps re-verification are therefore the SAME code, not a copy. What
// this instrument adds is: the T1-anchored window and its coverage, the stratified views, the
// concurrency-match reading (pool vs capacity), and the per-item re-verification of the legacy
// record.
//
// ── 口径 (definitions, fixed BEFORE any number is read) ──────────────────────────────────────────
// * All windows are half-open [start, end) in UTC, recorded verbatim. Every window is rendered in
//   BOTH UTC and UTC+8 (`utc`/`utc8`); the offset is a pure +08:00 render, never a second reading.
// * `windows.anchor` — the T1 manifest's `windows.baselineFrozen`
//   (`docs/analysis/goal918-exposure-manifest.json`). It is an ANCHOR: a carrier that no longer
//   reaches it leaves that project's reading `not-evaluated`, recorded as missing coverage (never
//   back-filled, never zero).
// * `windows.measured` — the closed 72h window this profile actually measures. A literal constant:
//   recomputing it from live carriers would move the window whenever a carrier grows, and an
//   artifact whose window moves is not re-checkable. See its `why`.
// * `windows.legacyAc958` — `docs/analysis/dispatch-gap-72h.json#window`, read from that artifact
//   (not hardcoded) so the record being re-verified is the record on disk.
// * slot-hours — `idleSlots × dt`, `idleSlots = cap − in_flight`, `dt` = interval to the next round
//   capped at 10 minutes; a longer gap is driver downtime, excluded and recorded
//   (`downtimeHoursExcluded`), so the concurrency denominator is covered time, not wall time.
// * n / P50 / P95 — in `byClass` these are over DISPATCH samples (the AC-958 attribution samples):
//   n = dispatches whose gap carries the class, P50/P95 = quantiles of that class's per-dispatch
//   seconds. The idle slot-hours view is time-weighted over worker-round intervals; its sample
//   count is `idleRounds`. Both are reported and never conflated.
// * task TYPE — the dispatched task's declared `labels` (frontmatter), sorted and joined by "+".
// * task COMPLEXITY — the declared `## Touches` entry count in AC-958's buckets
//   1–3 / 4–8 / >8 (plus `none` / `unreadable`).
// * `reproduced` / `unknown` / `diverged` — a legacy reading is `reproduced` only when the same
//   instrument re-derives the same number (|Δ| ≤ 0.005 slot-hours) from a carrier that still covers
//   the legacy window. A carrier that starts later makes it `unknown` (absence over an uncovered
//   window is not a measurement). A differing re-derivation is `diverged` and keeps both numbers
//   plus a note; the legacy record is never rewritten.
//
// ── WHAT THE NEGATIVE ARM CAN AND CANNOT CATCH (say it out loud) ────────────────────────────────
// `--check` reds when: the artifact loses a project, a class, a window, a unit/denominator or a
// source ref; the recorded anchor disagrees with the T1 manifest; the recorded legacy window or a
// legacy value disagrees with `dispatch-gap-72h.json`; a `reproduced` row's value differs from the
// legacy artifact's; an `unknown` row has no reason or claims coverage its own coverage block
// contradicts; the class arithmetic (`Σ slotHours = total`, `Σ share = 1`,
// `idleShareOfCap = idle/(cap·coveredHours)`, `meanOccupancy = cap − idle/coveredHours`) no longer
// holds; a stratified group's counts do not add up; the UTC+8 render is not UTC +08:00; or a finding
// is presented as anything but a hypothesis.
// It CANNOT catch a fabricated carrier reading that is internally consistent — the carriers are not
// in-repo state. That is why `--check --project id=root ...` re-runs the whole measurement on the
// live carriers and diffs it against the artifact. Without those arguments the re-derivation is
// reported as `not-evaluated`, never folded into the pass.
//
// ── USAGE ──────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal918-ready-supply.mjs --check [--json]
//       Validate the checked-in artifact and every in-repo cross-artifact reading. Exit 0 = every
//       re-derivable invariant holds (carrier readings reported NOT-EVALUATED, not passed);
//       1 = violation(s), named; 3 = artifact/manifest unreadable (not evaluated).
//   node --experimental-strip-types scripts/analysis/goal918-ready-supply.mjs --check \\
//       --project quay=/path --project claudecodeui=/path --project meta-cc=/path
//       Re-run the measurement on the live carriers and diff every reading (the strongest arm).
//   node --experimental-strip-types scripts/analysis/goal918-ready-supply.mjs --rebuild \\
//       --project quay=/path --project ... [--out <path>]
//       Regenerate the artifact. The decomposition lives in a `.ts` single source, so the rebuild
//       needs the type-stripping flag; under plain `node` it refuses loudly (exit 3) instead of
//       re-implementing the decomposition.
//
// ⛔ STRUCTURAL SANDBOX: reads only. The only write is the artifact under `--rebuild`.
// ⛔ It writes no config, changes no threshold and starts no worker (the task's DO-NOT list).

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

export const SCHEMA = "quay.goal918-ready-supply";
export const SCHEMA_VERSION = 1;
export const ARTIFACT_REL = "docs/analysis/goal918-ready-supply.json";
export const T1_MANIFEST_REL = "docs/analysis/goal918-exposure-manifest.json";
export const LEGACY_ARTIFACT_REL = "docs/analysis/dispatch-gap-72h.json";
export const GAP_INSTRUMENT_REL = "plugin/scripts/dispatch-gap-profile.ts";

/** The closed window this profile measures. A literal on purpose (see the header). */
export const MEASURED_WINDOW = {
  start: "2026-12-15T12:00:00.000Z",
  end: "2026-12-18T12:00:00.000Z",
  hours: 72,
  why:
    "the T1 anchor window (2026-12-09T17:00Z..2026-12-12T17:00Z) is no longer covered by quay's worker-round carrier (first record 2026-12-15T10:38Z — the carrier was rotated), so measuring on it would leave quay not-evaluated; this closed 72h window begins after every project's carrier starts and ends after every project's carrier has records, so all three projects are measured on the same window",
};

/** Fallback vocabulary used ONLY to keep validating when the source shape is unreadable; a
 *  mismatch with the source is a red, never silently accepted. */
export const IDLE_CLASSES_FALLBACK = [
  "poll-wait",
  "selector",
  "touches",
  "depends-on",
  "wrong-root",
  "no-ready-candidate",
  "pool-ineligible",
  "task-not-ready",
  "unknown",
];
const HOUR_MS = 3600 * 1000;
export const ROUND_TOL = 0.005; // 3-decimal slot-hour readings: two roundings differ by ≤ 0.005
const SHARE_TOL = 0.002;
export const COMPLEXITY_BUCKETS = ["none", "1-3", "4-8", ">8", "unreadable"];

/** Every metric the legacy artifact records per project, in a fixed order. */
export const LEGACY_METRICS = [
  ["totalSlotHours", (idle) => idle.totalSlotHours],
  ["depends-on", (idle) => idle.byClassSlotHours["depends-on"]],
  ["no-ready-candidate", (idle) => idle.byClassSlotHours["no-ready-candidate"]],
  ["touches", (idle) => idle.byClassSlotHours["touches"]],
  ["selector", (idle) => idle.byClassSlotHours["selector"]],
  ["poll-wait", (idle) => idle.byClassSlotHours["poll-wait"]],
  ["wrong-root", (idle) => idle.byClassSlotHours["wrong-root"]],
  ["pool-ineligible", (idle) => idle.byClassSlotHours["pool-ineligible"]],
  ["task-not-ready", (idle) => idle.byClassSlotHours["task-not-ready"]],
  ["unknown", (idle) => idle.byClassSlotHours["unknown"]],
];

/** The values the AC-958 task body quotes (2-decimal render), for the "old record unchanged"
 *  check. The authoritative numbers are the legacy artifact's 3-decimal readings. */
export const TASK_BODY_QUOTED = {
  quay: {
    totalSlotHours: 187.56,
    "depends-on": 148.15,
    "no-ready-candidate": 20.42,
    touches: 18.26,
    "poll-wait": 0.13,
  },
};

// ── tiny helpers ─────────────────────────────────────────────────────────────────────────────
export function round3(x) {
  return typeof x === "number" && Number.isFinite(x) ? Math.round(x * 1000) / 1000 : null;
}
function round2(x) {
  return typeof x === "number" && Number.isFinite(x) ? Math.round(x * 100) / 100 : null;
}
function iso(ms) {
  return typeof ms === "number" && Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}
function utc8(isoStr) {
  const ms = Date.parse(isoStr);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + 8 * HOUR_MS).toISOString().replace(/\.\d{3}Z$/, "Z").replace("Z", "+08:00");
}
function readText(p) {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return null;
  }
}
function readJson(p) {
  const t = readText(p);
  if (t === null) return null;
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}
function pointer(obj, ptr) {
  let cur = obj;
  for (const key of String(ptr).split(".")) {
    if (cur === null || typeof cur !== "object" || !(key in cur)) return undefined;
    cur = cur[key];
  }
  return cur;
}
/** Same percentile convention as the instrument: ceil(p·n)−1 over the sorted values. */
export function quantile(xs, p) {
  const a = xs.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  const i = Math.min(a.length - 1, Math.max(0, Math.ceil(p * a.length) - 1));
  return a[i];
}
function mean(xs) {
  const a = xs.filter((x) => typeof x === "number" && Number.isFinite(x));
  return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
}
function windowBounds(w) {
  const from = Date.parse(w.start);
  const to = Date.parse(w.end);
  return { from, to, hours: (to - from) / HOUR_MS };
}
function renderWindow(startIso, endIso, extra = {}) {
  const b = windowBounds({ start: startIso, end: endIso });
  return {
    start: startIso,
    end: endIso,
    hours: round3(b.hours),
    utc: { start: startIso, end: endIso },
    utc8: { start: utc8(startIso), end: utc8(endIso) },
    timezone: "UTC",
    timezoneLabel: "UTC+8",
    ...extra,
  };
}

// ── the class vocabulary: extracted from the instrument's source, never assumed ─────────────-
/** Read `export const GAP_CLASSES = [` … `] as const;` at LINE START and collect its string rows.
 *  Position-based: comments/strings mentioning a class are not the array. */
export function extractGapClasses(root) {
  const text = readText(path.join(root, GAP_INSTRUMENT_REL));
  if (text === null) return { evaluated: false, reason: `unreadable ${GAP_INSTRUMENT_REL}` };
  const lines = text.split("\n");
  const start = lines.findIndex((l) => /^export const GAP_CLASSES = \[\s*$/.test(l));
  if (start < 0) {
    return {
      evaluated: false,
      reason: `${GAP_INSTRUMENT_REL}: \`export const GAP_CLASSES = [\` not found at line start — this vocabulary reader must be updated with the source shape`,
    };
  }
  const classes = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\s*\]\s*as const;\s*$/.test(lines[i])) break;
    const m = /^\s*"([^"]+)",\s*$/.exec(lines[i]);
    if (m) classes.push(m[1]);
  }
  if (!classes.length) {
    return { evaluated: false, reason: `${GAP_INSTRUMENT_REL}: GAP_CLASSES region parsed to 0 entries` };
  }
  return { evaluated: true, classes };
}

// ── carrier coverage ────────────────────────────────────────────────────────────────────────-
export function coverageOf(cov, win) {
  const b = windowBounds(win);
  const firstMs = cov.firstRecordAt === null ? null : Date.parse(cov.firstRecordAt);
  const lastMs = cov.lastRecordAt === null ? null : Date.parse(cov.lastRecordAt);
  const coversStart = firstMs !== null && firstMs <= b.from;
  const coversEnd = lastMs !== null && lastMs >= b.to;
  const missingHeadHours =
    firstMs !== null && firstMs > b.from ? round3((firstMs - b.from) / HOUR_MS) : coversStart ? 0 : null;
  const missingTailHours =
    lastMs !== null && lastMs < b.to ? round3((b.to - lastMs) / HOUR_MS) : coversEnd ? 0 : null;
  const state = !cov.evaluated
    ? "carrier-absent"
    : firstMs === null || lastMs === null
      ? "unevaluable"
      : coversStart && coversEnd
        ? "full"
        : !coversStart && !coversEnd
          ? "head-and-tail-missing"
          : !coversStart
            ? "head-missing"
            : "tail-missing";
  return {
    carrier: cov.carrier ?? ".quay/worker-round.jsonl",
    firstRecordAt: cov.firstRecordAt,
    lastRecordAt: cov.lastRecordAt,
    coversWindowStart: coversStart,
    coversWindowEnd: coversEnd,
    missingHeadHours,
    missingTailHours,
    state,
  };
}

// ── stratification helpers ──────────────────────────────────────────────────────────────────-
export function complexityBucket(touchesCount) {
  if (touchesCount === null || touchesCount === undefined) return "unreadable";
  if (touchesCount === 0) return "none";
  if (touchesCount <= 3) return "1-3";
  if (touchesCount <= 8) return "4-8";
  return ">8";
}
export function taskTypeOf(labels) {
  if (!Array.isArray(labels) || labels.length === 0) return "(no labels)";
  return [...labels].map(String).sort().join("+");
}

export function groupStats(samples, keyOf) {
  const buckets = new Map();
  for (const s of samples) {
    const key = keyOf(s);
    if (!buckets.has(key)) buckets.set(key, { key, n: 0, gap: [], supply: [], spine: [] });
    const b = buckets.get(key);
    b.n += 1;
    b.gap.push(s.gapSeconds);
    b.supply.push(s.supplySeconds);
    b.spine.push(s.spineSeconds);
  }
  return [...buckets.values()]
    .sort((a, b) => b.n - a.n || String(a.key).localeCompare(String(b.key)))
    .map((b) => ({
      key: b.key,
      n: b.n,
      share: samples.length ? round3(b.n / samples.length) : null,
      p50GapSeconds: round3(quantile(b.gap, 0.5)),
      p95GapSeconds: round3(quantile(b.gap, 0.95)),
      p50SupplySeconds: round3(quantile(b.supply, 0.5)),
      p95SupplySeconds: round3(quantile(b.supply, 0.95)),
      p50SpineSeconds: round3(quantile(b.spine, 0.5)),
      p95SpineSeconds: round3(quantile(b.spine, 0.95)),
    }));
}

// ── pool depth vs capacity: a DIRECT supply reading from the driver's own round record ────────-
/** Every worker round records the driver's own two numbers: `pool` (dispatchable candidates AFTER
 *  the eligibility predicates) and `in_flight` (occupied slots). Cross-tabulating them answers the
 *  task's DoD question directly — with capacity free, was there supply? — and it needs no status
 *  timeline.
 *
 *  ⛔ WHY NOT the `task-status-events` ready queue: measured 2026-12-20, 143 tasks that are
 *  currently `done` have no `to: done` event in that carrier (they were promoted to `ready` on
 *  2026-10-08/09 and completed on a path that did not emit an event), so an event-derived "tasks in
 *  ready status" reads 173 against the store's 18–21 and is an instrument artefact, not a queue.
 *  `pool` is the driver's own reading of the same thing and is never reconstructed here. */
export function poolDepth(roundFile, relRounds, win, cap) {
  const text = readText(roundFile);
  if (text === null) return { evaluated: false, reason: `unreadable ${relRounds}` };
  const b = windowBounds(win);
  const rounds = [];
  let malformed = 0;
  let inWindow = 0;
  let skippedMissingFields = 0;
  let firstTs = null;
  let lastTs = null;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let o;
    try {
      o = JSON.parse(line);
    } catch {
      malformed += 1;
      continue;
    }
    const t = Date.parse(o.ts ?? "");
    const inFlight = typeof o.in_flight === "number" ? o.in_flight : null;
    const pool = typeof o.pool === "number" ? o.pool : null;
    if (!Number.isFinite(t)) {
      malformed += 1;
      continue;
    }
    if (firstTs === null || t < firstTs) firstTs = t;
    if (lastTs === null || t > lastTs) lastTs = t;
    if (t < b.from || t >= b.to) continue;
    inWindow += 1;
    if (inFlight === null || pool === null) {
      skippedMissingFields += 1;
      continue;
    }
    rounds.push({ t, inFlight, pool, idleSlots: cap === null ? null : Math.max(0, cap - inFlight) });
  }
  if (firstTs === null || firstTs > b.from) {
    return {
      evaluated: false,
      reason: `${relRounds} starts at ${iso(firstTs)}, after the window start ${win.start} — a supply/capacity cross-tab over the uncovered head is not a measurement`,
      firstRecordAt: iso(firstTs),
      lastRecordAt: iso(lastTs),
      malformed,
    };
  }
  if (!rounds.length) {
    return {
      evaluated: false,
      reason: `${relRounds} has no round carrying both \`pool\` and \`in_flight\` inside the window`,
      firstRecordAt: iso(firstTs),
      lastRecordAt: iso(lastTs),
      malformed,
      rounds: 0,
    };
  }
  const pools = rounds.map((r) => r.pool);
  const inflight = rounds.map((r) => r.inFlight);
  const idle = cap === null ? [] : rounds.map((r) => r.idleSlots);
  const poolZero = pools.filter((p) => p === 0).length;
  const cross = {
    idleWithNoSupply: rounds.filter((r) => cap !== null && r.idleSlots > 0 && r.pool === 0).length,
    idleWithSupply: rounds.filter((r) => cap !== null && r.idleSlots > 0 && r.pool > 0).length,
    fullWithSupply: rounds.filter((r) => cap !== null && r.idleSlots === 0 && r.pool > 0).length,
    fullWithNoSupply: rounds.filter((r) => cap !== null && r.idleSlots === 0 && r.pool === 0).length,
  };
  const total = rounds.length;
  return {
    evaluated: true,
    rounds: total,
    firstRoundAt: iso(rounds[0].t),
    lastRoundAt: iso(rounds[rounds.length - 1].t),
    firstRecordAt: iso(firstTs),
    lastRecordAt: iso(lastTs),
    malformed,
    roundsInWindow: inWindow,
    roundsSkippedMissingPoolOrInFlight: skippedMissingFields,
    cap,
    pool: {
      p50: quantile(pools, 0.5),
      p95: quantile(pools, 0.95),
      max: Math.max(...pools),
      mean: round3(mean(pools)),
      zeroRounds: poolZero,
      zeroShare: round3(poolZero / total),
    },
    occupancy: {
      p50: quantile(inflight, 0.5),
      p95: quantile(inflight, 0.95),
      max: Math.max(...inflight),
      mean: round3(mean(inflight)),
    },
    idleSlots: cap === null ? null : { p50: quantile(idle, 0.5), p95: quantile(idle, 0.95), max: Math.max(...idle), mean: round3(mean(idle)) },
    crossTab: {
      idleWithNoSupply: { rounds: cross.idleWithNoSupply, share: round3(cross.idleWithNoSupply / total) },
      idleWithSupply: { rounds: cross.idleWithSupply, share: round3(cross.idleWithSupply / total) },
      fullWithSupply: { rounds: cross.fullWithSupply, share: round3(cross.fullWithSupply / total) },
      fullWithNoSupply: { rounds: cross.fullWithNoSupply, share: round3(cross.fullWithNoSupply / total) },
    },
    reading:
      "`idleWithNoSupply` = capacity was free and the dispatchable pool was empty (supply starvation); `idleWithSupply` = capacity was free AND candidates were dispatchable (a scheduling/eligibility/poll question); `fullWithSupply` = candidates queued behind a full capacity (concurrency binding for those rounds)",
    note:
      "pool and in_flight are the DRIVER'S OWN per-round readings; nothing is reconstructed from the status-event carrier (see the source comment for the measured reason)",
  };
}

// ── rebuild ─────────────────────────────────────────────────────────────────────────────────-
async function loadTypescriptInstrument() {
  const instrumentAbs = fileURLToPath(new URL(`../../${GAP_INSTRUMENT_REL}`, import.meta.url));
  const schemaAbs = fileURLToPath(new URL("../../plugin/scripts/task-schema.ts", import.meta.url));
  const touchesAbs = fileURLToPath(new URL("../../plugin/scripts/touches-orthogonality-check.ts", import.meta.url));
  try {
    return {
      instrument: await import(`file://${instrumentAbs}`),
      schema: await import(`file://${schemaAbs}`),
      touches: await import(`file://${touchesAbs}`),
    };
  } catch (e) {
    const hint = /Unknown file extension|ERR_UNKNOWN_FILE_EXTENSION|strip/i.test(String(e?.message ?? e))
      ? " — run the rebuild under `node --experimental-strip-types`: the decomposition lives in a .ts single source and is deliberately NOT re-implemented in this .mjs"
      : "";
    const err = new Error(`cannot load ${GAP_INSTRUMENT_REL}: ${e?.message ?? e}${hint}`);
    err.code = "NOT_EVALUATED";
    throw err;
  }
}

function metaIndex(tasksDir, { parseTask, parseFrontmatterCompletely, frontmatterLabels }, parseTouches) {
  const out = new Map();
  let names = [];
  try {
    names = fs.readdirSync(tasksDir).filter((n) => n.endsWith(".md") && !n.startsWith("."));
  } catch {
    return { index: out, reason: `unreadable tasks dir ${tasksDir}` };
  }
  for (const name of names) {
    const id = name.slice(0, -3);
    const text = readText(path.join(tasksDir, name));
    if (text === null) {
      out.set(id, { labels: null, touchesCount: null, readable: false });
      continue;
    }
    try {
      const parsed = parseTask(text);
      const fm = parseFrontmatterCompletely(parsed.frontmatterRaw);
      const labels = frontmatterLabels(fm);
      const touchesCount = parseTouches(parsed.body)?.globs?.length ?? 0;
      out.set(id, { labels, touchesCount, readable: true });
    } catch {
      out.set(id, { labels: null, touchesCount: null, readable: false });
    }
  }
  return { index: out, reason: null };
}

async function rebuild(opts) {
  const root = path.resolve(opts.root);
  const projects = opts.projects;
  if (!projects.length) {
    console.error("goal918-ready-supply: --rebuild needs at least one `--project <id>=<root>`");
    return 2;
  }
  const { instrument, schema, touches } = await loadTypescriptInstrument();
  const { buildProjectProfile, scanJsonl, GAP_CLASSES } = instrument;
  const classes = [...GAP_CLASSES];

  const t1 = readJson(path.join(root, T1_MANIFEST_REL));
  if (!t1) {
    console.error(`goal918-ready-supply: not evaluated — cannot read ${T1_MANIFEST_REL} (the window anchor)`);
    return 3;
  }
  const anchor = pointer(t1, "windows.baselineFrozen");
  if (!anchor || !anchor.start || !anchor.end) {
    console.error(`goal918-ready-supply: not evaluated — ${T1_MANIFEST_REL} has no windows.baselineFrozen`);
    return 3;
  }
  const legacy = readJson(path.join(root, LEGACY_ARTIFACT_REL));
  if (!legacy || !legacy.window || !legacy.window.start || !legacy.window.end) {
    console.error(`goal918-ready-supply: not evaluated — cannot read ${LEGACY_ARTIFACT_REL} window`);
    return 3;
  }
  const legacyWindow = { start: legacy.window.start, end: legacy.window.end, hours: legacy.window.hours };
  const legacyProjects = (legacy.projects || []).map((p) => p.id);

  const allRoots = projects.map((p) => path.resolve(p.root));
  const profileCache = new Map();
  async function profileOf(id, win) {
    const key = `${id}|${win.start}|${win.end}`;
    if (!profileCache.has(key)) {
      const input = projects.find((p) => p.id === id);
      const b = windowBounds(win);
      profileCache.set(key, await buildProjectProfile(input, b.from, b.to, allRoots));
    }
    return profileCache.get(key);
  }
  const roundSourceOf = (prof) => (prof?.sources ?? []).find((s) => s.relPath === ".quay/worker-round.jsonl");

  const now = new Date().toISOString();

  // ── anchor window: coverage for every project, idle reading only where fully covered ──
  const anchorCoverage = [];
  for (const p of projects) {
    const scan = await scanJsonl(
      path.join(p.root, ".quay", "worker-round.jsonl"),
      ".quay/worker-round.jsonl",
      (r) => {
        const t = Date.parse(r.ts ?? "");
        return Number.isFinite(t) ? t : null;
      },
      () => {},
    );
    const c = coverageOf(
      {
        evaluated: scan.exists,
        firstRecordAt: scan.firstRecordAt,
        lastRecordAt: scan.lastRecordAt,
        carrier: ".quay/worker-round.jsonl",
      },
      anchor,
    );
    let idle = null;
    if (c.state === "full") {
      const prof = await profileOf(p.id, anchor);
      if (prof?.idleSlot?.evaluated) {
        idle = {
          evaluated: true,
          idleSlotHours: prof.idleSlot.totalSlotHours,
          byClassSlotHours: prof.idleSlot.byClassSlotHours,
          cap: prof.capacity?.cap ?? null,
        };
      } else {
        idle = { evaluated: false, reason: prof?.idleSlot?.reason ?? "idle reading not evaluated" };
      }
    }
    anchorCoverage.push({
      project: p.id,
      root: path.resolve(p.root),
      carrier: c.carrier,
      firstRecordAt: c.firstRecordAt,
      lastRecordAt: c.lastRecordAt,
      coversWindowStart: c.coversWindowStart,
      coversWindowEnd: c.coversWindowEnd,
      missingHeadHours: c.missingHeadHours,
      missingTailHours: c.missingTailHours,
      state: c.state,
      measured: Boolean(idle?.evaluated),
      idleSlotHours: idle?.evaluated ? idle.idleSlotHours : null,
      byClassSlotHours: idle?.evaluated ? idle.byClassSlotHours : null,
      cap: idle?.evaluated ? idle.cap : null,
      reason: idle?.evaluated
        ? null
        : idle?.reason ??
          `${c.carrier} does not cover the anchor window (${c.state}: first record ${c.firstRecordAt}, last record ${c.lastRecordAt}) ⇒ the anchor window's idle slot-hours cannot be re-derived; the recorded legacy reading is kept, not back-filled`,
    });
  }

  // ── measured window: the full profile ──
  const supplyByProject = [];
  for (const p of projects) {
    const prof = await profileOf(p.id, MEASURED_WINDOW);
    const idle = prof.idleSlot ?? { evaluated: false, reason: "no idleSlot reading" };
    const cap = prof.capacity?.cap ?? null;
    const downtimeHours = round3((idle.downtimeMsExcluded ?? 0) / HOUR_MS);
    const coveredHours = round3(MEASURED_WINDOW.hours - downtimeHours);
    const maxSlotHours = typeof cap === "number" && cap > 0 ? round3(cap * coveredHours) : null;
    const idleSlotHours = idle.evaluated ? idle.totalSlotHours : null;
    const samples = (prof.samplesDetail ?? []).map((s) => ({
      task: s.task,
      gapSeconds: s.gapSeconds,
      supplySeconds: s.supplySeconds,
      spineSeconds: s.spineSeconds,
      primaryClass: s.primaryClass,
      classes: s.classes ?? [],
    }));

    const byClass = {};
    for (const cls of classes) {
      const secs = [];
      let dispatchN = 0;
      for (const s of samples) {
        const hit = (s.classes || []).filter((c) => c.class === cls);
        if (!hit.length) continue;
        dispatchN += 1;
        secs.push(hit.reduce((a, c) => a + c.seconds, 0));
      }
      byClass[cls] = {
        slotHours: idle.byClassSlotHours ? idle.byClassSlotHours[cls] ?? 0 : 0,
        share:
          idle.evaluated && idle.totalSlotHours > 0
            ? round3((idle.byClassSlotHours[cls] ?? 0) / idle.totalSlotHours)
            : null,
        dispatchN,
        p50Seconds: round3(quantile(secs, 0.5)),
        p95Seconds: round3(quantile(secs, 0.95)),
        sourceRefs: [
          `${GAP_INSTRUMENT_REL}#classifyIdleRound (slot-hours) / #samplesDetail (dispatchN, percentiles)`,
          `${LEGACY_ARTIFACT_REL}#definitions.${cls === "no-ready-candidate" ? "classNoReadyCandidate" : cls}`,
        ],
      };
    }

    const src = roundSourceOf(prof);
    const cov = coverageOf(
      {
        evaluated: Boolean(src?.exists),
        firstRecordAt: src?.firstRecordAt ?? null,
        lastRecordAt: src?.lastRecordAt ?? null,
        carrier: ".quay/worker-round.jsonl",
      },
      MEASURED_WINDOW,
    );

    const { index, reason: metaReason } = metaIndex(
      path.join(p.root, "tasks"),
      schema,
      touches.parseTouches,
    );
    const enriched = samples.map((s) => {
      const m = index.get(s.task);
      return { ...s, labels: m?.labels ?? null, touchesCount: m?.touchesCount ?? null };
    });
    const rq = poolDepth(
      path.join(p.root, ".quay", "worker-round.jsonl"),
      ".quay/worker-round.jsonl",
      MEASURED_WINDOW,
      cap,
    );

    supplyByProject.push({
      project: p.id,
      root: path.resolve(p.root),
      evaluated: Boolean(idle.evaluated),
      reason: idle.evaluated ? null : idle.reason ?? "idle reading not evaluated",
      window: { start: MEASURED_WINDOW.start, end: MEASURED_WINDOW.end, hours: MEASURED_WINDOW.hours },
      capacity: {
        cap,
        capSource: prof.capacity?.capSource ?? null,
        pollIntervalMs: prof.capacity?.pollIntervalMs ?? null,
        pollSource: prof.capacity?.pollSource ?? null,
      },
      concurrency: {
        windowHours: MEASURED_WINDOW.hours,
        downtimeHoursExcluded: downtimeHours,
        coveredHours,
        maxSlotHours,
        idleSlotHours,
        idleShareOfCap:
          idleSlotHours !== null && maxSlotHours !== null && maxSlotHours > 0
            ? round3(idleSlotHours / maxSlotHours)
            : null,
        idleRounds: idle.rounds ?? null,
        dispatches: prof.attribution?.n ?? null,
        dispatchRatePerHour: prof.counterfactual?.observedDispatchesPerHour ?? null,
        meanOccupancy:
          idleSlotHours !== null && coveredHours > 0 && typeof cap === "number"
            ? round3(cap - idleSlotHours / coveredHours)
            : null,
        definition:
          "maxSlotHours = cap × coveredHours; idleShareOfCap = idleSlotHours / maxSlotHours; meanOccupancy = cap − idleSlotHours / coveredHours. `coveredHours` excludes driver-silent intervals > 10 min (the instrument's downtime rule)",
      },
      coverage: cov,
      byClass,
      byClassDefinition:
        "slotHours/share are the time-weighted idle-slot reading over worker-round intervals; dispatchN/p50Seconds/p95Seconds are over DISPATCH samples whose gap carries that class (the AC-958 attribution samples). Both are reported; neither substitutes for the other.",
      strata: {
        evaluated: samples.length > 0,
        samples: samples.length,
        samplesDetailCapped: (prof.attribution?.n ?? 0) > samples.length,
        taskMeta: metaReason,
        byTaskType: samples.length ? groupStats(enriched, (s) => taskTypeOf(s.labels)) : [],
        byComplexity: samples.length ? groupStats(enriched, (s) => complexityBucket(s.touchesCount)) : [],
        byPrimaryClass: samples.length ? groupStats(enriched, (s) => String(s.primaryClass ?? "unknown")) : [],
        definitions: {
          taskType: "the dispatched task's declared frontmatter `labels`, sorted and joined by `+`",
          complexity: `declared \`## Touches\` entry count in AC-958's buckets ${COMPLEXITY_BUCKETS.join(" / ")}`,
        },
      },
      poolDepth: rq,
      attribution: {
        n: prof.attribution?.n ?? null,
        byMsShare: prof.attribution?.byMsShare ?? null,
        byCountShare: prof.attribution?.byCountShare ?? null,
        coverageByMs: prof.attribution?.coverageByMs ?? null,
        coverageByCount: prof.attribution?.coverageByCount ?? null,
        unknownSamples: prof.attribution?.unknownSamples ?? null,
      },
      spine: prof.spine ?? null,
      sources: (prof.sources ?? []).map((s) => ({
        relPath: s.relPath,
        exists: s.exists,
        lineCount: s.lineCount ?? null,
        malformed: s.malformed ?? null,
        firstRecordAt: s.firstRecordAt ?? null,
        lastRecordAt: s.lastRecordAt ?? null,
        coversWindowStart: s.coversWindowStart ?? null,
      })),
    });
  }

  // ── legacy window: item-by-item re-verification ──
  const legacyByProject = [];
  let reproduced = 0;
  let unknown = 0;
  let diverged = 0;
  for (const lp of legacy.projects ?? []) {
    const id = lp.id;
    const known = projects.find((p) => p.id === id);
    const legacyIdle = lp.idleSlot ?? null;
    const prof = known ? await profileOf(id, legacyWindow) : null;
    const idle = prof?.idleSlot ?? null;
    const entries = [];
    for (const [metric, get] of LEGACY_METRICS) {
      const legacyValue = legacyIdle ? get(legacyIdle) ?? null : null;
      const reDerivedValue = idle?.evaluated ? get(idle) ?? null : null;
      let state;
      let reason = null;
      let difference = null;
      if (legacyValue === null) {
        state = "unknown";
        reason = "the legacy artifact records no reading for this metric";
      } else if (!known) {
        state = "unknown";
        reason = `project ${id} was not supplied to this rebuild (--project ${id}=<root>)`;
      } else if (!idle?.evaluated) {
        state = "unknown";
        reason = `re-derivation not evaluated: ${idle?.reason ?? "no idle reading"}`;
      } else if (reDerivedValue !== null && Math.abs(reDerivedValue - legacyValue) <= ROUND_TOL) {
        state = "reproduced";
      } else {
        state = "diverged";
        difference = {
          legacyValue,
          reDerivedValue,
          delta: reDerivedValue === null ? null : round3(reDerivedValue - legacyValue),
          note:
            "the same instrument re-derived a different number over the same closed window; the difference comes from task files that changed after the legacy window (Touches/dependency re-judgement reads the CURRENT task store) or from a carrier whose head moved — the legacy record is kept as-is and this row shows both readings",
        };
      }
      if (state === "reproduced") reproduced += 1;
      else if (state === "unknown") unknown += 1;
      else diverged += 1;
      entries.push({ metric, legacyValue, reDerivedValue, state, reason, difference });
    }
    const quoted = TASK_BODY_QUOTED[id] ?? null;
    const quotedChecks = quoted
      ? Object.entries(quoted).map(([metric, q]) => {
          const lv =
            metric === "totalSlotHours"
              ? legacyIdle?.totalSlotHours ?? null
              : legacyIdle?.byClassSlotHours?.[metric] ?? null;
          return {
            metric,
            taskBodyValue: q,
            legacyArtifactValue: lv,
            renderedFromLegacy: lv === null ? null : round2(lv),
            agrees: lv !== null && round2(lv) === q,
          };
        })
      : [];
    const src = roundSourceOf(prof);
    legacyByProject.push({
      project: id,
      supplied: Boolean(known),
      root: known ? path.resolve(known.root) : null,
      legacyIdleEvaluated: Boolean(legacyIdle?.evaluated),
      legacyTotalSlotHours: legacyIdle?.totalSlotHours ?? null,
      reDerivedIdleEvaluated: Boolean(idle?.evaluated),
      reDerivedTotalSlotHours: idle?.evaluated ? idle.totalSlotHours ?? null : null,
      coverage: prof
        ? coverageOf(
            {
              evaluated: Boolean(src?.exists),
              firstRecordAt: src?.firstRecordAt ?? null,
              lastRecordAt: src?.lastRecordAt ?? null,
              carrier: ".quay/worker-round.jsonl",
            },
            legacyWindow,
          )
        : null,
      metrics: entries,
      taskBodyQuoted: quotedChecks,
    });
  }

  const classTotals = {};
  for (const cls of classes) {
    classTotals[cls] = round3(supplyByProject.reduce((a, p) => a + (p.byClass?.[cls]?.slotHours ?? 0), 0));
  }
  const totalIdle = round3(supplyByProject.reduce((a, p) => a + (p.concurrency?.idleSlotHours ?? 0), 0));
  const ranked = classes
    .map((cls) => ({ cls, slotHours: classTotals[cls] ?? 0 }))
    .sort((a, b) => b.slotHours - a.slotHours);

  const doc = {
    schema: SCHEMA,
    schemaVersion: SCHEMA_VERSION,
    generatedAt: now,
    generatedBy: {
      script: "scripts/analysis/goal918-ready-supply.mjs",
      scriptSha256: createHash("sha256").update(readText(fileURLToPath(import.meta.url)) ?? "").digest("hex"),
      instrument: GAP_INSTRUMENT_REL,
      instrumentExports: ["buildProjectProfile", "scanJsonl", "GAP_CLASSES"],
      root,
    },
    task: {
      id: "gap-ready-supply-profile",
      goal: "GOAL-918",
      goalAc: "AC-958",
      windowAnchorFrom: "gap-opt-exposure-audit (T1 manifest)",
    },
    definitions: {
      slotHours:
        "worker-slot-hours = Σ over worker-round intervals of (cap − in_flight) × dt, where dt = next round − this round capped at 10 minutes; a longer gap is driver downtime, excluded and recorded as `downtimeHoursExcluded`",
      nAndPercentiles:
        "n / P50 / P95 in `byClass` are over DISPATCH samples (the AC-958 attribution samples); `idleRounds` is the number of worker-round intervals the slot-hours view integrates over. The two views are never mixed",
      classVocabulary: classes,
      classViews:
        "a class with `slotHours=0` and `dispatchN>0` is NOT a contradiction: the idle-slot classifier can only emit poll-wait / selector / touches / depends-on / no-ready-candidate / wrong-root / unknown for a worker-round interval, while `task-not-ready` and `pool-ineligible` are SUPPLY-gap classes observed over dispatch samples (the dispatched task itself was not ready / the pool's eligibility predicates rejected candidates). Both numbers are recorded so neither zero is read as 'nothing there'.",
      windowAnchor:
        "windows.anchor is copied from the T1 manifest (`goal918-exposure-manifest.json#windows.baselineFrozen`); windows.measured is a literal closed 72h window (see its `why`); windows.legacyAc958 is copied from `dispatch-gap-72h.json#window`",
      reproducedRule:
        "a legacy reading is `reproduced` only when the same instrument re-derives the same number (|Δ| ≤ 0.005 slot-hours) from a carrier that still covers the legacy window; a carrier that starts later makes it `unknown`, never 0",
      poolDepth:
        "`poolDepth` reads the driver's own per-round `pool` (dispatchable candidates AFTER the eligibility predicates) against `cap − in_flight`: `idleWithNoSupply` = capacity free and pool empty (supply starvation); `idleWithSupply` = capacity free and candidates dispatchable (a scheduling/eligibility/poll question); `fullWithSupply` = candidates queued behind a full capacity. The status-event carrier is NOT used: 143 currently-`done` tasks have no `to: done` event in it, so an event-derived ready count reads ~173 against the store's 18–21",
    },
    units: {
      slotHours: "worker-slot-hours (one idle worker slot × one hour)",
      seconds: "seconds",
      hours: "hours",
      share: "fraction of the project's total idle slot-hours (0..1)",
      rate: "dispatches per hour",
    },
    denominators: {
      perProject: "maxSlotHours = cap × coveredHours, where coveredHours = windowHours − downtimeHoursExcluded",
      windowHours: MEASURED_WINDOW.hours,
      definition:
        "every `share` divides by the TOTAL IDLE SLOT-HOURS of the same project and window; every concurrency ratio divides by cap × coveredHours; the denominator is recorded next to each reading",
    },
    windows: {
      anchor: renderWindow(anchor.start, anchor.end, {
        sourceRefs: [`${T1_MANIFEST_REL}#windows.baselineFrozen`],
        measurement:
          "coverage re-read for every project; the idle reading is re-derived only where the carrier fully covers the window",
        byProject: anchorCoverage,
      }),
      measured: renderWindow(MEASURED_WINDOW.start, MEASURED_WINDOW.end, {
        why: MEASURED_WINDOW.why,
        sourceRefs: [`${GAP_INSTRUMENT_REL} (buildProjectProfile over each project root)`],
        closed: true,
      }),
      legacyAc958: renderWindow(legacyWindow.start, legacyWindow.end, {
        sourceRefs: [`${LEGACY_ARTIFACT_REL}#window`],
        projects: legacyProjects,
        measurement: "re-derived over the same closed window; per-metric outcome in legacyAc958Reverification",
      }),
    },
    supply: {
      window: "measured",
      evaluated: supplyByProject.some((p) => p.evaluated),
      byProject: supplyByProject,
      totals: {
        projects: supplyByProject.length,
        measuredProjects: supplyByProject.filter((p) => p.evaluated).length,
        idleSlotHours: totalIdle,
        byClassSlotHours: classTotals,
        rankedClasses: ranked,
        topClass: ranked[0]?.cls ?? null,
        topClassShare: totalIdle > 0 && ranked[0] ? round3((ranked[0].slotHours ?? 0) / totalIdle) : null,
      },
      unknown: supplyByProject
        .filter((p) => !p.evaluated)
        .map((p) => ({ project: p.project, reason: p.reason ?? "not evaluated" })),
      findings: [
        {
          id: "F1-anchor-window-not-reproducible-for-quay",
          status: "hypothesis",
          statement:
            "quay's worker-round carrier was rotated (first record 2026-12-15T10:38Z), so the T1 anchor window and the AC-958 legacy window cannot be re-derived for quay; the recorded 187.56 slot-hours is preserved but unverifiable, and only the measured window carries a live quay reading.",
          evidence: ["windows.anchor.byProject", "legacyAc958Reverification.byProject"],
          needsVerification:
            "confirm with whoever rotates `.quay/worker-round.jsonl` that rotation is intentional and that no archival copy is retained; if a copy exists, point the rebuild at it",
        },
        {
          id: "F2-depends-on-and-no-ready-dominate",
          status: "hypothesis",
          statement:
            "on the measured window, depends-on plus no-ready-candidate account for the large majority of idle slot-hours in every measured project, while poll-wait is a fraction of one percent — the ~50s poll is not the binding layer.",
          evidence: ["supply.byProject[].byClass", "supply.totals.rankedClasses"],
          needsVerification:
            "re-measure after any change to promotion cadence; the `unknown` residue must be resolved before attributing the remainder",
        },
        {
          id: "F3-capacity-is-not-the-binding-constraint",
          status: "hypothesis",
          statement:
            "every project runs at cap 5 yet spends the majority of its covered slot-hours below it; dispatch rates are far below cap × window, so concurrency is not what limits landed throughput — ready supply is.",
          evidence: ["supply.byProject[].concurrency", "supply.byProject[].poolDepth.crossTab"],
          needsVerification:
            "read the pool/capacity cross-tab: `idleWithNoSupply` dominating is supply starvation; `idleWithSupply` dominating would instead indicate a scheduling/predicate block",
        },
      ],
    },
    legacyAc958Reverification: {
      window: "legacyAc958",
      summary: {
        metrics: reproduced + unknown + diverged,
        reproduced,
        unknown,
        diverged,
        rule: "`reproduced` requires the same instrument to re-derive the same number; `unknown` keeps the legacy value and names why; `diverged` carries both numbers",
      },
      byProject: legacyByProject,
      taskBodyQuoted: TASK_BODY_QUOTED,
    },
    methodLimits: [
      "`.quay/*.jsonl` records no root and no process tree: an execution produced by a task worktree's own scoped gate is indistinguishable from a production execution in these carriers.",
      "the idle-slot view is time-weighted over worker-round intervals only: a driver-silent gap > 10 minutes is excluded from slot-hours and recorded as downtime, so the concurrency denominator is covered time, not wall time.",
      "Touches/dependency classification re-judges against the CURRENT task store; a task file edited after the window can change a legacy class attribution. That is exactly what the `diverged` state exposes instead of hiding.",
      "the supply side of the pool/capacity cross-tab uses the driver's own per-round `pool`, which is read AFTER the eligibility predicates — it measures what the dispatcher was offered, not how many tasks were in `ready` status. The status-event carrier cannot answer the latter: measured 2026-12-20, 143 currently-`done` tasks have no `to: done` event (an event-derived ready count reads 173 against the store's 18–21), so it is deliberately not used.",
      "`idleWithSupply` rounds are NOT attributable to a single cause from this tab alone: the byClass decomposition says whether they were touches / dependencies / poll / unknown for the dispatch samples, but a round that never produced a dispatch has no sample in that view.",
      "this instrument reads and reports; it changes no config, threshold, driver state or task status (the task's explicit DO-NOT list).",
    ],
    adr007: {
      darkAxis:
        "该轴仍暗,理由: this task adds one read-only leaf instrument (.mjs) plus one JSON artifact and imports the existing dispatch-gap-profile.ts / task-schema.ts / touches-orthogonality-check.ts modules; nothing imports it, so it adds no dependency edge and no cycle, and no numeric L_D/L_G reading was taken this round.",
      note: "recorded because the task has no numeric L_D/L_G reading of its own; see the task body's ADR-007 section.",
    },
    replayCommand: [
      "node --experimental-strip-types scripts/analysis/goal918-ready-supply.mjs --rebuild",
      ...projects.map((p) => `--project ${p.id}=${path.resolve(p.root)}`),
      `--out ${ARTIFACT_REL}`,
    ].join(" "),
    checkCommand: "node scripts/analysis/goal918-ready-supply.mjs --check",
  };

  const outPath = opts.out ? path.resolve(opts.out) : path.join(root, ARTIFACT_REL);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(doc, null, 2)}\n`);
  console.log(
    `goal918-ready-supply: wrote ${path.relative(root, outPath)} — ${supplyByProject.length} projects, ${classes.length} classes, legacy ${reproduced} reproduced/${unknown} unknown/${diverged} diverged`,
  );
  return 0;
}

// ── validation (the check arm) ──────────────────────────────────────────────────────────────
export function validate(doc, ctx) {
  const errors = [];
  const notEvaluated = [];
  const push = (where, msg) => errors.push(`${where}: ${msg}`);
  if (!doc || typeof doc !== "object") return { errors: ["artifact is not an object"], notEvaluated };

  if (doc.schema !== SCHEMA) push("schema", `expected ${SCHEMA}, got ${JSON.stringify(doc.schema)}`);
  if (doc.schemaVersion !== SCHEMA_VERSION) {
    push("schemaVersion", `expected ${SCHEMA_VERSION}, got ${JSON.stringify(doc.schemaVersion)}`);
  }
  for (const k of [
    "generatedAt",
    "generatedBy",
    "task",
    "definitions",
    "units",
    "denominators",
    "windows",
    "supply",
    "legacyAc958Reverification",
    "methodLimits",
    "adr007",
  ]) {
    if (!(k in doc)) push("artifact", `missing \`${k}\``);
  }
  if (doc.task?.id !== "gap-ready-supply-profile") {
    push("task.id", `expected gap-ready-supply-profile, got ${JSON.stringify(doc.task?.id)}`);
  }
  if (!doc.definitions || typeof doc.definitions !== "object") return { errors, notEvaluated };
  for (const k of ["slotHours", "nAndPercentiles", "windowAnchor", "reproducedRule", "poolDepth", "classViews"]) {
    if (typeof doc.definitions?.[k] !== "string" || !doc.definitions[k].trim()) {
      push("definitions", `missing/empty \`${k}\``);
    }
  }
  if (!Array.isArray(doc.definitions?.classVocabulary) || doc.definitions.classVocabulary.length === 0) {
    push("definitions", "missing/empty `classVocabulary` (must be the enumerated list, not a prose string)");
  }
  for (const k of ["slotHours", "seconds", "hours", "share", "rate"]) {
    if (typeof doc.units?.[k] !== "string" || !doc.units[k].trim()) push("units", `missing/empty \`${k}\``);
  }
  for (const k of ["perProject", "windowHours", "definition"]) {
    if (!(k in (doc.denominators ?? {}))) push("denominators", `missing \`${k}\``);
    else if (typeof doc.denominators[k] === "string" && !doc.denominators[k].trim()) {
      push("denominators", `empty \`${k}\``);
    }
  }

  // ── the class vocabulary: the artifact must carry EXACTLY the instrument's list ──
  const vocab = extractGapClasses(ctx.root);
  let classes;
  if (!vocab.evaluated) {
    push("classVocabulary", vocab.reason);
    classes = IDLE_CLASSES_FALLBACK;
  } else classes = vocab.classes;
  const recordedVocab = doc.definitions?.classVocabulary;
  if (!Array.isArray(recordedVocab) || JSON.stringify(recordedVocab) !== JSON.stringify(classes)) {
    push(
      "definitions.classVocabulary",
      `artifact=${JSON.stringify(recordedVocab)} ≠ instrument GAP_CLASSES=${JSON.stringify(classes)} (a class was added/deleted, or a rebuild was not run)`,
    );
  }

  // ── windows: arithmetic, UTC/UTC+8, anchor == T1 manifest, legacy == legacy artifact ──
  const w = doc.windows ?? {};
  for (const key of ["anchor", "measured", "legacyAc958"]) {
    const win = w[key];
    if (!win || typeof win !== "object") {
      push(`windows.${key}`, "missing");
      continue;
    }
    const from = Date.parse(win.start);
    const to = Date.parse(win.end);
    if (!Number.isFinite(from) || !Number.isFinite(to)) {
      push(`windows.${key}`, "start/end not parseable as instants");
      continue;
    }
    if (!(from < to)) push(`windows.${key}`, "start is not before end");
    const hours = (to - from) / HOUR_MS;
    if (typeof win.hours !== "number" || Math.abs(win.hours - hours) > 1e-3) {
      push(`windows.${key}.hours`, `recorded ${win.hours} ≠ (end−start)=${round3(hours)}`);
    }
    if (win.timezone !== "UTC") push(`windows.${key}.timezone`, `expected UTC, got ${JSON.stringify(win.timezone)}`);
    if (!win.utc || typeof win.utc !== "object" || !win.utc.start || !win.utc.end) {
      push(`windows.${key}.utc`, "missing start/end");
    } else if (win.utc.start !== win.start || win.utc.end !== win.end) {
      push(`windows.${key}.utc`, "UTC render disagrees with the window's own start/end");
    }
    if (!win.utc8 || typeof win.utc8 !== "object" || !win.utc8.start || !win.utc8.end) {
      push(`windows.${key}.utc8`, "missing start/end");
    } else if (win.utc8.start !== utc8(win.start) || win.utc8.end !== utc8(win.end)) {
      push(`windows.${key}.utc8`, `UTC+8 render ${JSON.stringify(win.utc8)} ≠ UTC+08:00`);
    }
  }
  const t1 = readJson(path.join(ctx.root, T1_MANIFEST_REL));
  if (t1 === null) {
    push("windows.anchor", `cannot read ${T1_MANIFEST_REL} — the anchor cannot be re-derived`);
  } else {
    const a = pointer(t1, "windows.baselineFrozen");
    if (!a || !a.start || !a.end) push("windows.anchor", `${T1_MANIFEST_REL} has no windows.baselineFrozen`);
    else {
      if (w.anchor?.start !== a.start) push("windows.anchor.start", `artifact=${w.anchor?.start} ≠ T1=${a.start}`);
      if (w.anchor?.end !== a.end) push("windows.anchor.end", `artifact=${w.anchor?.end} ≠ T1=${a.end}`);
      if (typeof a.hours === "number" && typeof w.anchor?.hours === "number" && Math.abs(w.anchor.hours - a.hours) > 1e-3) {
        push("windows.anchor.hours", `artifact=${w.anchor.hours} ≠ T1=${a.hours}`);
      }
    }
  }
  const legacy = readJson(path.join(ctx.root, LEGACY_ARTIFACT_REL));
  if (legacy === null) {
    push("windows.legacyAc958", `cannot read ${LEGACY_ARTIFACT_REL} — the legacy record cannot be re-verified`);
  } else {
    const lw = legacy.window ?? {};
    if (w.legacyAc958?.start !== lw.start) {
      push("windows.legacyAc958.start", `artifact=${w.legacyAc958?.start} ≠ legacy=${lw.start}`);
    }
    if (w.legacyAc958?.end !== lw.end) {
      push("windows.legacyAc958.end", `artifact=${w.legacyAc958?.end} ≠ legacy=${lw.end}`);
    }
  }

  // ── anchor coverage: enumerated, coherent, and never a reading over an uncovered window ──
  const anchorProjects = Array.isArray(w.anchor?.byProject) ? w.anchor.byProject : [];
  if (!anchorProjects.length) push("windows.anchor.byProject", "no project coverage rows");
  for (const c of anchorProjects) {
    const where = `windows.anchor.byProject[${c?.project}]`;
    for (const k of [
      "project",
      "carrier",
      "firstRecordAt",
      "lastRecordAt",
      "coversWindowStart",
      "coversWindowEnd",
      "missingHeadHours",
      "missingTailHours",
      "state",
      "measured",
      "reason",
    ]) {
      if (!c || !(k in c)) push(where, `missing \`${k}\``);
    }
    if (!c) continue;
    if (c.coversWindowStart === false && !(typeof c.missingHeadHours === "number" && c.missingHeadHours > 0)) {
      push(where, "coversWindowStart=false but missingHeadHours is not > 0");
    }
    if (c.coversWindowStart === true && c.missingHeadHours !== 0) {
      push(where, `coversWindowStart=true but missingHeadHours=${c.missingHeadHours}`);
    }
    if (c.coversWindowEnd === false && !(typeof c.missingTailHours === "number" && c.missingTailHours > 0)) {
      push(where, "coversWindowEnd=false but missingTailHours is not > 0");
    }
    if (c.coversWindowEnd === true && c.missingTailHours !== 0) {
      push(where, `coversWindowEnd=true but missingTailHours=${c.missingTailHours}`);
    }
    if (c.measured === false) {
      if (typeof c.reason !== "string" || !c.reason.trim()) push(where, "measured=false without a reason");
      if (c.idleSlotHours !== null) {
        push(where, "measured=false but idleSlotHours is not null (an uncovered window cannot carry a reading)");
      }
    } else if (c.measured === true) {
      if (c.state !== "full") push(where, `measured=true but coverage state=${c.state}`);
      if (c.idleSlotHours === null) push(where, "measured=true but idleSlotHours is null");
    } else {
      push(where, `measured=${JSON.stringify(c.measured)} is not a boolean`);
    }
    if (c.state === "full" && (c.coversWindowStart !== true || c.coversWindowEnd !== true)) {
      push(where, `state=full but coversWindowStart/End=${c.coversWindowStart}/${c.coversWindowEnd}`);
    }
  }

  // ── supply readings ──
  const supply = doc.supply ?? {};
  const projects = Array.isArray(supply.byProject) ? supply.byProject : [];
  const legacyIds = new Set(((legacy?.projects ?? []) || []).map((p) => p.id));
  if (!projects.length) push("supply.byProject", "no projects");
  for (const p of projects) {
    const where = `supply.byProject[${p?.project}]`;
    for (const k of ["project", "evaluated", "capacity", "concurrency", "coverage", "byClass", "strata", "poolDepth"]) {
      if (!p || !(k in p)) push(where, `missing \`${k}\``);
    }
    if (!p) continue;
    const cap = p.capacity?.cap;
    if (p.evaluated) {
      if (!(typeof cap === "number" && cap > 0)) push(where, `cap=${JSON.stringify(cap)} is not a positive number`);
      if (typeof p.concurrency?.idleSlotHours !== "number") {
        push(where, "evaluated project has no numeric idleSlotHours");
      }
      if (p.coverage?.state !== "full") {
        push(where, `evaluated project's measured-window coverage is ${p.coverage?.state}, not full`);
      }
    } else if (typeof p.reason !== "string" || !p.reason.trim()) {
      push(where, "evaluated=false without a reason");
    }
    const cov = p.coverage ?? {};
    if (cov.coversWindowStart === false && !(typeof cov.missingHeadHours === "number" && cov.missingHeadHours > 0)) {
      push(where, "measured coverage head missing but missingHeadHours is not > 0");
    }
    const byClass = p.byClass ?? {};
    const got = Object.keys(byClass).sort();
    const want = [...classes].sort();
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      push(where, `byClass keys ${JSON.stringify(got)} ≠ vocabulary ${JSON.stringify(want)}`);
    }
    let sum = 0;
    let shareSum = 0;
    for (const cls of classes) {
      const c = byClass[cls];
      if (!c || typeof c !== "object") {
        push(where, `byClass.${cls} missing`);
        continue;
      }
      for (const k of ["slotHours", "share", "dispatchN", "p50Seconds", "p95Seconds", "sourceRefs"]) {
        if (!(k in c)) push(where, `byClass.${cls} missing \`${k}\``);
      }
      if (typeof c.slotHours !== "number" || c.slotHours < 0) {
        push(where, `byClass.${cls}.slotHours is not ≥ 0`);
      } else sum += c.slotHours;
      if (c.share !== null) {
        if (typeof c.share !== "number" || c.share < 0 || c.share > 1) {
          push(where, `byClass.${cls}.share out of [0,1]`);
        } else shareSum += c.share;
      }
      if (!Array.isArray(c.sourceRefs) || c.sourceRefs.length === 0) {
        push(where, `byClass.${cls} has no sourceRefs`);
      }
      if (!p.evaluated && (c.slotHours !== 0 || c.dispatchN !== 0)) {
        push(where, `evaluated=false but byClass.${cls} carries readings (${c.slotHours}h / n=${c.dispatchN})`);
      }
      if (c.dispatchN > 0 && (c.p50Seconds === null || c.p95Seconds === null)) {
        push(where, `byClass.${cls} has dispatchN=${c.dispatchN} but a null percentile`);
      }
      if (c.dispatchN === 0 && (c.p50Seconds !== null || c.p95Seconds !== null)) {
        push(where, `byClass.${cls} has dispatchN=0 but non-null percentiles`);
      }
    }
    if (p.evaluated) {
      const idle = p.concurrency?.idleSlotHours;
      if (typeof idle === "number" && Math.abs(sum - idle) > ROUND_TOL * classes.length) {
        push(where, `Σ byClass.slotHours=${round3(sum)} ≠ concurrency.idleSlotHours=${idle}`);
      }
      if (typeof idle === "number" && idle > 0 && Math.abs(shareSum - 1) > SHARE_TOL * classes.length) {
        push(where, `Σ byClass.share=${round3(shareSum)} ≠ 1`);
      }
      const coveredHours = p.concurrency?.coveredHours;
      const maxSlotHours = p.concurrency?.maxSlotHours;
      if (typeof cap === "number" && typeof coveredHours === "number") {
        const expectMax = round3(cap * coveredHours);
        if (maxSlotHours !== expectMax) push(where, `maxSlotHours=${maxSlotHours} ≠ cap×coveredHours=${expectMax}`);
      }
      if (typeof maxSlotHours === "number" && maxSlotHours > 0 && typeof idle === "number") {
        const expectShare = round3(idle / maxSlotHours);
        if (p.concurrency?.idleShareOfCap !== expectShare) {
          push(where, `idleShareOfCap=${p.concurrency?.idleShareOfCap} ≠ idle/maxSlotHours=${expectShare}`);
        }
      }
      if (typeof idle === "number" && typeof coveredHours === "number" && coveredHours > 0 && typeof cap === "number") {
        const expectOcc = round3(cap - idle / coveredHours);
        if (p.concurrency?.meanOccupancy !== expectOcc) {
          push(where, `meanOccupancy=${p.concurrency?.meanOccupancy} ≠ cap−idle/coveredHours=${expectOcc}`);
        }
      }
      if (typeof coveredHours === "number" && typeof p.concurrency?.windowHours === "number") {
        if (coveredHours > p.concurrency.windowHours + 1e-6) {
          push(where, `coveredHours=${coveredHours} exceeds windowHours=${p.concurrency.windowHours}`);
        }
      }
    }
    // strata counts add up
    const strata = p.strata ?? {};
    if (!strata.evaluated) {
      if ((strata.samples ?? 0) !== 0) push(where, "strata.evaluated=false but samples > 0");
    } else {
      if (!(strata.samples > 0)) push(where, "strata.evaluated=true but samples is not > 0");
      for (const dim of ["byTaskType", "byComplexity", "byPrimaryClass"]) {
        const gs = Array.isArray(strata[dim]) ? strata[dim] : null;
        if (!gs) {
          push(where, `strata.${dim} missing`);
          continue;
        }
        const total = gs.reduce((a, g) => a + (g.n ?? 0), 0);
        if (total !== strata.samples) {
          push(where, `strata.${dim} n sums to ${total} ≠ strata.samples=${strata.samples}`);
        }
        for (const g of gs) {
          if (!g || typeof g.key !== "string" || !g.key) push(where, `strata.${dim} has a group without a key`);
          if (!g || !(typeof g.n === "number" && g.n > 0)) push(where, `strata.${dim}[${g?.key}] has n=${g?.n}`);
          for (const k of ["p50GapSeconds", "p95GapSeconds", "p50SupplySeconds", "p95SupplySeconds"]) {
            if (g && g.n > 0 && typeof g[k] !== "number") push(where, `strata.${dim}[${g.key}].${k} is not numeric`);
          }
        }
      }
      for (const g of strata.byComplexity ?? []) {
        if (!COMPLEXITY_BUCKETS.includes(g.key)) {
          push(where, `strata.byComplexity key ${JSON.stringify(g.key)} is not one of ${COMPLEXITY_BUCKETS.join("/")}`);
        }
      }
    }
    // pool depth vs capacity (the driver's own per-round readings)
    const rq = p.poolDepth ?? {};
    if (rq.evaluated) {
      if (!(typeof rq.rounds === "number" && rq.rounds > 0)) push(where, "poolDepth.evaluated but rounds ≤ 0");
      if (
        typeof rq.roundsInWindow === "number" &&
        typeof rq.roundsSkippedMissingPoolOrInFlight === "number" &&
        rq.rounds + rq.roundsSkippedMissingPoolOrInFlight !== rq.roundsInWindow
      ) {
        push(
          where,
          `poolDepth rounds=${rq.rounds} + skipped=${rq.roundsSkippedMissingPoolOrInFlight} ≠ roundsInWindow=${rq.roundsInWindow} (a round was dropped silently)`,
        );
      }
      for (const k of ["pool", "occupancy", "crossTab"]) {
        if (!rq[k] || typeof rq[k] !== "object") push(where, `poolDepth.${k} missing`);
      }
      if (typeof rq.pool?.zeroShare === "number" && (rq.pool.zeroShare < 0 || rq.pool.zeroShare > 1)) {
        push(where, "poolDepth.pool.zeroShare out of [0,1]");
      }
      if (rq.pool && typeof rq.pool.zeroRounds === "number" && typeof rq.rounds === "number" && rq.rounds > 0) {
        if (Math.abs(round3(rq.pool.zeroRounds / rq.rounds) - (rq.pool.zeroShare ?? -1)) > 0.002) {
          push(where, `poolDepth.pool.zeroShare=${rq.pool.zeroShare} ≠ zeroRounds/rounds=${round3(rq.pool.zeroRounds / rq.rounds)}`);
        }
      }
      if (rq.crossTab && typeof rq.rounds === "number") {
        const sum = ["idleWithNoSupply", "idleWithSupply", "fullWithSupply", "fullWithNoSupply"].reduce(
          (a, k) => a + (rq.crossTab[k]?.rounds ?? 0),
          0,
        );
        if (sum !== rq.rounds) push(where, `poolDepth.crossTab rounds sum to ${sum} ≠ rounds=${rq.rounds}`);
        for (const k of ["idleWithNoSupply", "idleWithSupply", "fullWithSupply", "fullWithNoSupply"]) {
          const cell = rq.crossTab[k];
          if (!cell || typeof cell.rounds !== "number" || cell.rounds < 0) {
            push(where, `poolDepth.crossTab.${k} is not a counted cell`);
          } else if (typeof cell.share === "number" && Math.abs(round3(cell.rounds / rq.rounds) - cell.share) > 0.002) {
            push(where, `poolDepth.crossTab.${k}.share=${cell.share} ≠ rounds/rounds=${round3(cell.rounds / rq.rounds)}`);
          }
        }
      }
    } else if (typeof rq.reason !== "string" || !rq.reason.trim()) {
      push(where, "poolDepth.evaluated=false without a reason");
    }
  }
  if (
    legacyIds.size &&
    JSON.stringify([...legacyIds].sort()) !== JSON.stringify(projects.map((p) => p.project).sort())
  ) {
    push(
      "supply.byProject",
      `project set ${JSON.stringify(projects.map((p) => p.project))} ≠ the legacy artifact's project set ${JSON.stringify([...legacyIds])}`,
    );
  }
  const totals = supply.totals ?? {};
  if (typeof totals.idleSlotHours === "number") {
    const expect = round3(projects.reduce((a, p) => a + (p.concurrency?.idleSlotHours ?? 0), 0));
    if (Math.abs(expect - totals.idleSlotHours) > ROUND_TOL * Math.max(1, projects.length)) {
      push("supply.totals.idleSlotHours", `recorded ${totals.idleSlotHours} ≠ Σ projects ${expect}`);
    }
  }
  if (totals.byClassSlotHours && typeof totals.byClassSlotHours === "object") {
    for (const cls of classes) {
      const expect = round3(projects.reduce((a, p) => a + (p.byClass?.[cls]?.slotHours ?? 0), 0));
      if (Math.abs((totals.byClassSlotHours[cls] ?? 0) - expect) > ROUND_TOL * Math.max(1, projects.length)) {
        push("supply.totals.byClassSlotHours", `${cls}: recorded ${totals.byClassSlotHours[cls]} ≠ Σ projects ${expect}`);
      }
    }
  }
  const findings = Array.isArray(supply.findings) ? supply.findings : [];
  if (!findings.length) push("supply.findings", "missing — the initial findings must be recorded as hypotheses");
  for (const f of findings) {
    if (f?.status !== "hypothesis") {
      push(`supply.findings[${f?.id}]`, `status=${JSON.stringify(f?.status)} — every initial finding must stay \`hypothesis\``);
    }
    if (typeof f?.needsVerification !== "string" || !f.needsVerification.trim()) {
      push(`supply.findings[${f?.id}]`, "no needsVerification");
    }
  }

  // ── legacy re-verification: per metric vs the legacy ARTIFACT (in-repo) ──
  const rev = doc.legacyAc958Reverification ?? {};
  const revProjects = Array.isArray(rev.byProject) ? rev.byProject : [];
  if (!revProjects.length) push("legacyAc958Reverification.byProject", "no rows");
  const legacyProjectById = new Map(((legacy?.projects ?? []) || []).map((p) => [p.id, p]));
  for (const r of revProjects) {
    const where = `legacyAc958Reverification.byProject[${r?.project}]`;
    const lp = legacyProjectById.get(r?.project);
    if (!lp) {
      push(where, `project ${r?.project} is not in ${LEGACY_ARTIFACT_REL}`);
      continue;
    }
    const legacyIdle = lp.idleSlot ?? null;
    if (r.legacyTotalSlotHours !== (legacyIdle?.totalSlotHours ?? null)) {
      push(
        where,
        `legacyTotalSlotHours=${r.legacyTotalSlotHours} ≠ legacy artifact=${legacyIdle?.totalSlotHours ?? null}`,
      );
    }
    if (r.legacyIdleEvaluated !== Boolean(legacyIdle?.evaluated)) {
      push(where, "legacyIdleEvaluated disagrees with the legacy artifact");
    }
    const metrics = Array.isArray(r.metrics) ? r.metrics : [];
    const expectedMetrics = LEGACY_METRICS.map(([m]) => m);
    if (JSON.stringify(metrics.map((m) => m.metric)) !== JSON.stringify(expectedMetrics)) {
      push(where, `metrics ${JSON.stringify(metrics.map((m) => m.metric))} ≠ ${JSON.stringify(expectedMetrics)}`);
    }
    for (const m of metrics) {
      const find = LEGACY_METRICS.find(([k]) => k === m.metric);
      if (!find) continue;
      const legacyValue = legacyIdle ? find[1](legacyIdle) ?? null : null;
      if (m.legacyValue !== legacyValue) {
        push(
          `${where}.${m.metric}`,
          `legacyValue=${m.legacyValue} ≠ ${LEGACY_ARTIFACT_REL}=${legacyValue} (the legacy record was changed)`,
        );
      }
      if (m.state === "unknown") {
        if (typeof m.reason !== "string" || !m.reason.trim()) push(`${where}.${m.metric}`, "unknown without a reason");
        if (m.reDerivedValue !== null) push(`${where}.${m.metric}`, "unknown but reDerivedValue is not null");
        if (r.coverage && r.coverage.coversWindowStart === true && r.coverage.state === "full") {
          push(
            `${where}.${m.metric}`,
            `unknown under a coverage block that says the carrier fully covers the legacy window (${r.coverage.state})`,
          );
        }
      } else if (m.state === "reproduced") {
        if (m.reDerivedValue === null || Math.abs(m.reDerivedValue - (legacyValue ?? NaN)) > ROUND_TOL) {
          push(
            `${where}.${m.metric}`,
            `reproduced but reDerivedValue=${m.reDerivedValue} ≠ legacyValue=${legacyValue}`,
          );
        }
        if (!r.coverage || r.coverage.coversWindowStart !== true) {
          push(`${where}.${m.metric}`, "reproduced without the carrier covering the legacy window start");
        }
      } else if (m.state === "diverged") {
        if (!m.difference || typeof m.difference.note !== "string" || !m.difference.note.trim()) {
          push(`${where}.${m.metric}`, "diverged without a difference note (old and new readings must be shown)");
        }
        if (m.difference && m.difference.legacyValue !== legacyValue) {
          push(`${where}.${m.metric}`, "diverged difference.legacyValue disagrees with the legacy artifact");
        }
      } else {
        push(`${where}.${m.metric}`, `state=${JSON.stringify(m.state)} is not reproduced/unknown/diverged`);
      }
    }
    for (const q of Array.isArray(r.taskBodyQuoted) ? r.taskBodyQuoted : []) {
      if (!q.agrees) {
        push(
          `${where}.taskBodyQuoted.${q.metric}`,
          `task body says ${q.taskBodyValue} but the legacy artifact renders ${q.renderedFromLegacy}`,
        );
      }
    }
  }
  const summary = rev.summary ?? {};
  const counted = { reproduced: 0, unknown: 0, diverged: 0 };
  for (const r of revProjects) for (const m of r.metrics ?? []) counted[m.state] = (counted[m.state] ?? 0) + 1;
  for (const k of ["reproduced", "unknown", "diverged"]) {
    if (summary[k] !== counted[k]) {
      push(`legacyAc958Reverification.summary.${k}`, `recorded ${summary[k]} ≠ counted ${counted[k]}`);
    }
  }
  if (summary.metrics !== revProjects.reduce((a, r) => a + (r.metrics?.length ?? 0), 0)) {
    push("legacyAc958Reverification.summary.metrics", "metric count disagrees with the rows");
  }
  if (!Array.isArray(doc.methodLimits) || doc.methodLimits.length === 0) push("methodLimits", "missing");
  if (typeof doc.adr007?.darkAxis !== "string" || !doc.adr007.darkAxis.trim()) {
    push("adr007.darkAxis", "missing — the artifact must carry the dark-axis record");
  }

  if (ctx.live) {
    // the live arm re-runs the whole measurement; nothing carrier-derived is left unevaluated
  } else {
    notEvaluated.push(
      "carrier readings (slot-hours, strata, pool/capacity cross-tab, legacy re-derivation) were not re-read: no `--project` arguments — a task worktree's `.quay` is a partial snapshot and would fake a red",
    );
  }
  return { errors, notEvaluated };
}

// ── live arm: rebuild into a scratch file and diff every reading ────────────────────────────
async function liveCheck(opts, doc) {
  const errors = [];
  const scratch = path.join(opts.root, ".quay", "goal918-ready-supply.live-check.json");
  const code = await rebuild({ ...opts, out: scratch, json: false });
  if (code !== 0) return { errors: [`live rebuild failed (exit ${code})`] };
  const live = readJson(scratch);
  try {
    fs.unlinkSync(scratch);
  } catch {
    /* best effort */
  }
  if (live === null) return { errors: ["live rebuild produced no readable artifact"] };
  const byId = new Map((live.supply?.byProject ?? []).map((p) => [p.project, p]));
  for (const p of doc.supply?.byProject ?? []) {
    const l = byId.get(p.project);
    if (!l) {
      errors.push(`live: project ${p.project} missing from the live run`);
      continue;
    }
    for (const cls of Object.keys(p.byClass ?? {})) {
      if (p.byClass[cls]?.slotHours !== l.byClass?.[cls]?.slotHours) {
        errors.push(
          `live supply.${p.project}.byClass.${cls}.slotHours: artifact=${p.byClass[cls]?.slotHours} ≠ live=${l.byClass?.[cls]?.slotHours}`,
        );
      }
    }
    const pairs = [
      ["concurrency.idleSlotHours", p.concurrency?.idleSlotHours, l.concurrency?.idleSlotHours],
      ["concurrency.coveredHours", p.concurrency?.coveredHours, l.concurrency?.coveredHours],
      ["concurrency.dispatches", p.concurrency?.dispatches, l.concurrency?.dispatches],
      ["poolDepth.rounds", p.poolDepth?.rounds, l.poolDepth?.rounds],
      ["poolDepth.pool.zeroShare", p.poolDepth?.pool?.zeroShare, l.poolDepth?.pool?.zeroShare],
      ["poolDepth.crossTab.idleWithNoSupply.rounds", p.poolDepth?.crossTab?.idleWithNoSupply?.rounds, l.poolDepth?.crossTab?.idleWithNoSupply?.rounds],
      ["strata.samples", p.strata?.samples, l.strata?.samples],
    ];
    for (const [k, a, b] of pairs) if (a !== b) errors.push(`live supply.${p.project}.${k}: artifact=${a} ≠ live=${b}`);
  }
  for (const r of doc.legacyAc958Reverification?.byProject ?? []) {
    const l = (live.legacyAc958Reverification?.byProject ?? []).find((x) => x.project === r.project);
    if (!l) continue;
    for (let i = 0; i < (r.metrics ?? []).length; i++) {
      const a = r.metrics[i];
      const b = l.metrics?.[i];
      if (!b) continue;
      if (a.state !== b.state) {
        errors.push(`live legacy.${r.project}.${a.metric}.state: artifact=${a.state} ≠ live=${b.state}`);
      }
      if (a.reDerivedValue !== b.reDerivedValue) {
        errors.push(
          `live legacy.${r.project}.${a.metric}.reDerivedValue: artifact=${a.reDerivedValue} ≠ live=${b.reDerivedValue}`,
        );
      }
    }
  }
  return { errors };
}

// ── cli ──────────────────────────────────────────────────────────────────────────────────────
function repoRootFromScript() {
  return path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
}
function usage() {
  return [
    "usage: node scripts/analysis/goal918-ready-supply.mjs --check [--json]",
    "       node scripts/analysis/goal918-ready-supply.mjs --check --project <id>=<root> [...]",
    "       node --experimental-strip-types scripts/analysis/goal918-ready-supply.mjs --rebuild --project <id>=<root> [...] [--out <path>]",
    "",
    "  --check     validate the checked-in artifact and every in-repo cross-artifact reading",
    "  --project   <id>=<workspace root> — repeatable. With --check it re-runs the measurement",
    "              and diffs every carrier reading; with --rebuild it selects what to measure.",
    "  --rebuild   regenerate the artifact from the live carriers (needs --experimental-strip-types)",
    "  --root      repo root holding docs/analysis + plugin (default: this script's two parents)",
    "  --out       rebuild output path (default: <root>/docs/analysis/goal918-ready-supply.json)",
  ].join("\n");
}
function parseArgs(argv) {
  const opts = { mode: "check", root: repoRootFromScript(), projects: [], out: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--check") opts.mode = "check";
    else if (a === "--rebuild") opts.mode = "rebuild";
    else if (a === "--root") opts.root = path.resolve(argv[++i] ?? ".");
    else if (a === "--out") opts.out = argv[++i] ?? null;
    else if (a === "--project") {
      const v = argv[++i] ?? "";
      const eq = v.indexOf("=");
      if (eq <= 0) {
        console.error(`goal918-ready-supply: --project expects <id>=<root>, got ${JSON.stringify(v)}`);
        return null;
      }
      opts.projects.push({ id: v.slice(0, eq), root: path.resolve(v.slice(eq + 1)) });
    } else if (a === "--json") opts.json = true;
    else if (a === "--help" || a === "-h") {
      console.log(usage());
      return { help: true };
    } else {
      console.error(`unknown argument: ${a}\n${usage()}`);
      return null;
    }
  }
  return opts;
}

async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts === null) return 2;
  if (opts.help) return 0;
  const root = path.resolve(opts.root);
  if (opts.mode === "rebuild") {
    try {
      return await rebuild({ ...opts, root });
    } catch (e) {
      if (e?.code === "NOT_EVALUATED") {
        console.error(`goal918-ready-supply: not evaluated — ${e.message}`);
        return 3;
      }
      throw e;
    }
  }
  const doc = readJson(path.join(root, ARTIFACT_REL));
  if (doc === null) {
    console.error(`goal918-ready-supply: not evaluated — cannot read ${ARTIFACT_REL}`);
    return 3;
  }
  const live = opts.projects.length > 0;
  const { errors, notEvaluated } = validate(doc, { root, live });
  if (live) {
    const arm = await liveCheck({ ...opts, root }, doc);
    errors.push(...arm.errors);
  }
  const summary = {
    projects: doc.supply?.byProject?.length ?? 0,
    classes: doc.definitions?.classVocabulary?.length ?? 0,
    idleSlotHours: doc.supply?.totals?.idleSlotHours ?? null,
    topClass: doc.supply?.totals?.topClass ?? null,
    legacy: doc.legacyAc958Reverification?.summary ?? null,
    live,
    errors,
    notEvaluated,
  };
  if (opts.json) console.log(JSON.stringify(summary, null, 2));
  if (errors.length) {
    for (const e of errors) console.error(`FAIL ${e}`);
    console.error(`goal918-ready-supply: ${errors.length} violation(s)`);
    return 1;
  }
  if (notEvaluated.length) {
    for (const n of notEvaluated) console.error(`NOT-EVALUATED ${n}`);
    console.log(
      `goal918-ready-supply: PASS on the in-repo readings (${summary.projects} projects, ${summary.classes} classes, legacy ${JSON.stringify(summary.legacy)}); ${notEvaluated.length} carrier reading(s) not re-read`,
    );
    return 0;
  }
  console.log(
    `goal918-ready-supply: PASS — ${summary.projects} projects, ${summary.classes} classes, top class ${summary.topClass} (${summary.idleSlotHours}h idle), legacy ${JSON.stringify(summary.legacy)}; every reading was re-read on the live carriers`,
  );
  return 0;
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (invoked) {
  main().then((code) => process.exit(code));
}
