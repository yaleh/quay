#!/usr/bin/env node
// GOAL-925 / AC-1028 — TYPICAL DELIVERY LATENCY: MEASUREMENT CONTRACT (read-only instrument).
//
// ── WHAT IT ANSWERS ─────────────────────────────────────────────────────────────────────────────
// How long does a REAL task take from the first time it enters `ready` to the moment its work is
// ACCEPTED and landed on the target branch? The answer is one number — the P50 of a cohort of
// accepted deliveries taken from the live production task store — plus P90/P95 as diagnostics and
// three declared strata (declared `## Touches` count, changed-line count, suite test tier).
//
// Nothing here is frozen, injected, or A/B-paired. The cohort is formed from tasks that the
// production promotion/worker/fan-in loop actually ran, in the natural arrival order it ran them.
// That is the whole point of the contract: the reading must come from real work, so it cannot be
// obtained by stopping the loop and running a batch.
//
// ── THE ONE INVARIANT THIS TASK EXISTS FOR (hard rules 3 / 3b / 4 / 4c) ────────────────────────
// A delivery that cannot be measured is NEVER a zero-duration delivery. Every accepted done-flip
// either lands in the cohort with a positive duration, or it lands in an explicit non-cohort state
// with a named cause:
//
//   unjoinable-start          no `ready` event exists in the delivery episode
//   non-positive-duration     the start/end instants are equal or inverted (a data anomaly, not 0 ms)
//   open-at-carrier-end       ready work with no accepted done and no withdrawal (RIGHT-CENSORED)
//   withdrawn-*               ready work the loop abandoned into todo / needs-human / superseded
//   done-not-accepted         a `done` flip whose actor is not fan-in (not an accepted landing)
//   unclassified              a tail state the contract does not know — a VIOLATION, not a bucket
//
// The censored/withdrawn counts are printed next to the P50 because a completed-case P50 is not an
// unconditional delivery latency: the tasks that never landed are absent from the sample, and
// hiding that is what makes a "typical delivery time" look better than the work actually is.
//
// ── PROVENANCE AND REPRODUCIBILITY ─────────────────────────────────────────────────────────────
// The live carriers live under `.quay/` (gitignored, rotated). `--measure` therefore freezes the
// real records the readings are computed from INTO the committed artifact, as a compact per-task
// event stream (one tuple per transition) plus the per-task stratum facts. `--check` re-derives the
// cohort, the censoring partition, every quantile and every stratum from those frozen tuples — never
// from the summary numbers — so the artifact cannot drift from its own records and the reading is
// reproducible in a fresh worktree where `.quay/` is absent.
//
// `--check --live-root <workspace>` additionally re-extracts the live carrier and classifies the
// result: `reproduced` / `extended` (append-only growth since the snapshot) / `diverged` (the FROZEN
// records no longer re-derive the committed reading — a violation) / `not-evaluated` (the carrier no
// longer holds the frozen records; rotation is an absence, not a pass). Without `--live-root` the
// live arm is reported `not-evaluated` and is NEVER folded into the pass.
//
// ⛔ THE VERDICT IS TAKEN FROM THE FROZEN RECORDS, NOT FROM THE LIVE NUMBERS. The live carrier grows
//    append-only: every new accepted delivery changes `live.n` and every live quantile, so comparing
//    the live reading to the committed one reports normal growth as a violation (2026-12-27: frozen
//    n=907/P50=3137985ms vs live n=1069/P50=3156645ms ⇒ a permanent `LIVE-DIVERGED` on an intact
//    snapshot). What must still hold is that the frozen tuples still re-derive the committed reading;
//    growth is then `extended` and the committed reading stays the snapshot it names.
//
// ⛔ A worktree's `.quay/` is a PARTIAL carrier snapshot, so the live arm is opt-in and explicit:
//    auto-detecting a sibling `.quay/` would turn an incomplete copy into a fake red.
//
// ── NEGATIVE ARMS (run in memory on every `--check`) ──────────────────────────────────────────
//   1 missing-input          delete every frozen event ⇒ readings NOT-EVALUATED with NULL
//                            quantiles (a missing carrier must not read as 0 ms)
//   2 unjoinable-not-zero    delete a delivery's ready event ⇒ unjoinable-start +1, no 0 duration
//   3 done-not-accepted      flip a done actor to `mcp` ⇒ it leaves the cohort AND appears in
//                            `done-not-accepted` (+1); it is never silently dropped
//   4 frozen-cohort          require a frozen task batch ⇒ red (forbidden evidence)
//   5 same-task-ab           design that requires same-task A/B ⇒ red (forbidden evidence)
//   6 injected-tasks         design that requires injected tasks ⇒ red (forbidden evidence)
//   7 threshold-injected     a numeric improvement threshold ⇒ red (no threshold before a human
//                            approves one and the baseline/weights exist)
//   8 covariate-as-latency   a supply/arrival/pool covariate placed in the primary reading ⇒ red
//   9 reading-tamper         a primary quantile that no longer re-derives ⇒ red
//  10 censoring-unclassified an unknown tail state ⇒ red (fail-closed, hard rule 3b)
//  11 read-only-mutation     a write call outside the single `writeArtifact` site ⇒ red
//  12 bucket-boundary        a moved changed-line bound (declared domain ≠ code domain) ⇒ red
//  13 live-append-only-growth appending a NEW accepted delivery to the frozen stream ⇒ `extended`,
//                            NEVER `diverged` (the arm that pins the fix)
//  14 live-frozen-tamper     a tampered frozen record OR a tampered committed reading ⇒ `diverged`
//                            (the fix must not have widened the pass to "anything goes")
//  15 live-retention-missing a frozen record dropped from the live stream ⇒ `not-evaluated`, no pass
// Arms 13-15 run through `classifyLive` on in-memory streams — no temp `.quay/` carrier is written.
// A silent mutation of any detector fails the arm and `--check` exits 1.
//
// ── EXIT CODES (four-valued, hard rule 3) ─────────────────────────────────────────────────────
//   0  every invariant holds, every reading re-derives from the frozen records, every negative arm
//      fires, and the artifact carries a POSITIVE real-carrier reading (n ≥ 1, P50 non-null)
//   1  violation (named, one line each; includes a negative arm that did NOT fire)
//   3  not evaluated — the artifact is absent/unreadable (an absent artifact is NOT a pass)
//
// ── WHAT THIS CHECK CANNOT CATCH ──────────────────────────────────────────────────────────────
// It cannot prove the frozen tuples were extracted from the live carrier without tampering — the
// records are committed and a fresh worktree has no `.quay/` to diff against. What it CAN do:
// `sources.events.rawSha256`/`rawBytes` fingerprint the exact carrier file the snapshot was read
// from (re-hash the live file and compare), `sources.events.sha256` pins the frozen tuplestream so
// a summary cannot drift from its records, and `--check --live-root <workspace>` re-extracts the
// live carrier and classifies the result. The two stratum facts that are NOT re-derivable in-repo
// (changedLines, testTier) carry their own per-task provenance (`baseSha`/`candidateSha`, the
// verification round's `buckets`) inside `records.strata`, so each value is traceable to its row.
// It also makes no causal claim: the output is association (a duration distribution and counts),
// never "X made delivery faster".
//
// ── USAGE ─────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal925-measurement-contract.mjs --check [--root <repo>] [--json]
//   node scripts/analysis/goal925-measurement-contract.mjs --check --live-root <workspace>
//   node scripts/analysis/goal925-measurement-contract.mjs --measure --live-root <workspace> \
//        [--root <repo>] [--out <path>]
//   node scripts/analysis/goal925-measurement-contract.mjs --selfcheck [--root <repo>]
//       `--measure` reads the carriers under <workspace>/.quay and writes the artifact.
//       `--check` reads only committed files; `--selfcheck` runs just the negative arms.
//
// ⛔ STRUCTURAL SANDBOX: `--check` / `--selfcheck` write nothing and change no production config,
//    threshold, task, driver or carrier. `--measure` writes only the artifact path.
//
// ADR-007: this file adds no package dependency and no import edge, so `L_D` / `L_G` are not
// measured by it (the reading is recorded in the task body, not here).

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const SCHEMA = "quay.goal925-typical-delivery-measurement-contract";
export const SCHEMA_VERSION = 1;
export const ARTIFACT_REL = "docs/analysis/goal925-measurement-contract.json";
export const SCRIPT_REL = "scripts/analysis/goal925-measurement-contract.mjs";

export const CARRIERS = Object.freeze({
  events: ".quay/task-status-events.jsonl",
  fanIn: ".quay/fan-in-validated-candidates.jsonl",
  verification: ".quay/verification-round.jsonl",
  pool: ".quay/worker-round.jsonl",
});
export const TASKS_DIR_REL = "tasks";

/** The accepted-done marker: the fan-in task-done flip is the landing acceptance on the target branch. */
const ACCEPTED_DONE_ACTOR = "fan-in";

/** Declared stratum domains. Values outside a domain are `other`, never silently pooled. */
export const TOUCHES_BUCKETS = Object.freeze(["1-3", "4-8", ">8", "0", "missing", "unreadable"]);
export const TIER_VALUES = Object.freeze(["P", "M", "P+M", "full", "other"]);
/** Changed-line buckets: upper bounds are inclusive; the last bucket is open-ended. */
export const CHANGED_LINE_BOUNDS = Object.freeze([50, 200, 800]);
export const CHANGED_LINE_BUCKETS = Object.freeze(["0", "1-50", "51-200", "201-800", ">800"]);

const DAY_MS = 24 * 3600 * 1000;

// ── small helpers ─────────────────────────────────────────────────────────────────────────────
export function round(x, dp = 6) {
  if (typeof x !== "number" || !Number.isFinite(x)) return x;
  const f = 10 ** dp;
  return Math.round(x * f) / f;
}

/** Nearest-rank percentile: index = ceil(p/100·n)−1 clamped. Empty ⇒ null, NEVER 0. */
export function nearestRank(xs, p) {
  const vals = xs.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
  if (!vals.length) return null;
  const i = Math.max(0, Math.min(vals.length - 1, Math.ceil((p / 100) * vals.length) - 1));
  return vals[i];
}

export function quantiles(xs) {
  const vals = xs.filter((x) => typeof x === "number" && Number.isFinite(x));
  if (!vals.length) return { n: 0, p50: null, p90: null, p95: null };
  return { n: vals.length, p50: nearestRank(vals, 50), p90: nearestRank(vals, 90), p95: nearestRank(vals, 95) };
}

function sha256(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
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
      /* a malformed line is skipped and counted by the caller, never treated as a record */
    }
  }
  return out;
}

function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}

function parseTs(ts) {
  const t = Date.parse(ts);
  return Number.isFinite(t) ? t : null;
}

function utc8(iso) {
  const t = parseTs(iso);
  if (t === null) return null;
  const d = new Date(t + 8 * 3600 * 1000);
  return d.toISOString().replace(/\.\d{3}Z$/, "+08:00");
}

function dayOf(iso) {
  return typeof iso === "string" && iso.length >= 10 ? iso.slice(0, 10) : null;
}

// ── the event projection (one tuple per lifecycle transition) ─────────────────────────────────
// tuple = [isoTimestamp, to, actor|null, commit|null]
//   `to`     the target status (plus the legacy `to` of a todo→ready promotion)
//   actor    the `actor.kind` — kept ONLY on `done` rows (it decides acceptance)
//   commit   the recorded landing commit — kept ONLY on `done` rows
// The `from` field is not projected: every rule below reads the target state, and a created-at-todo
// row (`from: null, to: todo`) carries no delivery information.
export function projectEvent(row) {
  const to = typeof row.to === "string" ? row.to : null;
  if (!to) return null;
  const ts = row.at ?? row.ts ?? null;
  if (!ts) return null;
  const from = row.from ?? null;
  if (from === null && to === "todo") return null; // creation row: no delivery information
  const actor = to === "done" ? (row.actor && typeof row.actor === "object" ? row.actor.kind ?? null : row.actor ?? null) : null;
  const commit = to === "done" ? (row.evidence && typeof row.evidence === "object" ? row.evidence.commit ?? null : null) : null;
  return { task: row.taskId, ts, tuple: [ts, to, actor, commit] };
}

export function buildEventStream(rows) {
  /** @type {Map<string, any[]>} */
  const byTask = new Map();
  let skipped = 0;
  let skippedNoTask = 0;
  for (const row of rows) {
    const p = projectEvent(row);
    if (!p) {
      skipped += 1;
      continue;
    }
    if (!p.task) {
      skippedNoTask += 1;
      continue;
    }
    if (!byTask.has(p.task)) byTask.set(p.task, []);
    byTask.get(p.task).push(p.tuple);
  }
  const events = {};
  for (const task of [...byTask.keys()].sort()) {
    // stable sort by instant; ties keep carrier order (the carrier is append-only)
    const rows = byTask.get(task).map((tuple, i) => ({ tuple, i, t: parseTs(tuple[0]) ?? 0 }));
    rows.sort((a, b) => a.t - b.t || a.i - b.i);
    events[task] = rows.map((r) => r.tuple);
  }
  return { events, skippedRows: { unprojectable: skipped, noTaskId: skippedNoTask } };
}

// ── the cohort: accepted deliveries, unjoinable deliveries, and the open/withdrawn tail ───────
function isAcceptedDone(tuple) {
  return tuple[1] === "done" && tuple[2] === ACCEPTED_DONE_ACTOR && typeof tuple[3] === "string" && tuple[3].length > 0;
}

/**
 * Pure derivation. Input: the frozen per-task event stream. Output: the delivery cohort, every
 * non-cohort state (named), and the censoring partition. Used by `--measure` AND `--check`, so a
 * change in the rules cannot be hidden behind a pre-computed summary.
 */
export function deriveCohort(events) {
  const deliveries = [];
  const unjoinable = [];
  const exclusions = { doneNotAccepted: [], acceptedWithoutCommit: [] };
  const censoring = {
    "open-at-carrier-end": [],
    "withdrawn-todo": [],
    "withdrawn-needs-human": [],
    "withdrawn-superseded": [],
    "done-not-accepted": [],
    unclassified: [],
  };

  for (const task of Object.keys(events).sort()) {
    const evs = events[task];
    if (!Array.isArray(evs) || !evs.length) continue;
    let cursor = 0; // a new episode may start at or after this index

    for (let i = 0; i < evs.length; i++) {
      const tuple = evs[i];
      if (tuple[1] !== "done") continue;
      if (tuple[2] !== ACCEPTED_DONE_ACTOR) {
        exclusions.doneNotAccepted.push({ task, at: tuple[0], actor: tuple[2] ?? null });
        continue; // a non-fan-in done neither closes an episode nor starts one
      }
      if (!isAcceptedDone(tuple)) {
        exclusions.acceptedWithoutCommit.push({ task, at: tuple[0], actor: tuple[2] ?? null });
        continue;
      }
      let startIdx = -1;
      for (let j = cursor; j < i; j++) {
        if (evs[j][1] === "ready") {
          startIdx = j;
          break;
        }
      }
      const previous = i > 0 ? evs[i - 1] : null;
      if (startIdx < 0) {
        unjoinable.push({
          task,
          endAt: tuple[0],
          cause: "no-ready-event-in-episode",
          lastStateBeforeEnd: previous ? previous[1] : null,
        });
        cursor = i + 1;
        continue;
      }
      const startAt = evs[startIdx][0];
      const startMs = parseTs(startAt);
      const endMs = parseTs(tuple[0]);
      if (startMs === null || endMs === null || endMs <= startMs) {
        unjoinable.push({
          task,
          endAt: tuple[0],
          startAt,
          cause: startMs === null || endMs === null ? "unparseable-instant" : "non-positive-duration",
          lastStateBeforeEnd: previous ? previous[1] : null,
        });
        cursor = i + 1;
        continue;
      }
      let readyReentries = 0;
      let retreats = 0;
      let retreatMs = 0;
      let state = "ready";
      let stateSince = startMs;
      for (let j = startIdx + 1; j < i; j++) {
        const [ts, to] = evs[j];
        const t = parseTs(ts);
        if (t === null) continue;
        if (state !== "ready") retreatMs += Math.max(0, t - stateSince);
        if (to === "ready") {
          if (state !== "ready") readyReentries += 1;
        } else if (state === "ready") {
          retreats += 1;
        }
        state = to;
        stateSince = t;
      }
      if (state !== "ready") retreatMs += Math.max(0, endMs - stateSince);

      deliveries.push({
        task,
        startAt,
        endAt: tuple[0],
        durationMs: endMs - startMs,
        commit: tuple[3],
        readyReentries,
        retreats,
        retreatMs,
      });
      cursor = i + 1;
    }

    // The tail after the last accepted delivery (or the whole task when it never delivered) is
    // an OPEN episode. It is where "never landed" lives, and it must be counted, never dropped.
    // The raw tail is used on purpose: filtering the rows would make `done-not-accepted` an
    // unreachable bucket (hard rule 4 — a bucket that cannot be non-zero is not a measurement).
    const tail = evs.slice(cursor);
    if (!tail.some((t) => t[1] === "ready")) continue; // no post-delivery ready work: nothing open
    const last = tail[tail.length - 1];
    const lastState = last[1];
    if (lastState === "ready") censoring["open-at-carrier-end"].push({ task, since: last[0] });
    else if (lastState === "todo") censoring["withdrawn-todo"].push({ task, since: last[0] });
    else if (lastState === "needs-human") censoring["withdrawn-needs-human"].push({ task, since: last[0] });
    else if (lastState === "superseded") censoring["withdrawn-superseded"].push({ task, since: last[0] });
    else if (lastState === "done" && isAcceptedDone(last)) {
      // By construction the cursor sits after the task's LAST accepted done, so an accepted done
      // here means the episode walk is broken. Fail closed rather than inventing a bucket.
      censoring.unclassified.push({ task, since: last[0], lastState: "accepted-done-in-open-tail" });
    } else if (lastState === "done") censoring["done-not-accepted"].push({ task, since: last[0] });
    else censoring.unclassified.push({ task, since: last[0], lastState });
  }

  const censoringCounts = {};
  for (const k of Object.keys(censoring)) censoringCounts[k] = censoring[k].length;

  const durations = deliveries.map((d) => d.durationMs);
  const q = quantiles(durations);

  return {
    deliveries,
    unjoinable,
    exclusions,
    censoring: { buckets: censoring, counts: censoringCounts },
    summary: {
      tasksInRecords: Object.keys(events).length,
      acceptedDeliveries: deliveries.length + unjoinable.length,
      cohortDeliveries: deliveries.length,
      unjoinableDeliveries: unjoinable.length,
      exclusions: {
        doneNotAccepted: exclusions.doneNotAccepted.length,
        acceptedWithoutCommit: exclusions.acceptedWithoutCommit.length,
      },
      censoring: censoringCounts,
      quantiles: q,
      minMs: durations.length ? Math.min(...durations) : null,
      maxMs: durations.length ? Math.max(...durations) : null,
    },
  };
}

// ── strata ───────────────────────────────────────────────────────────────────────────────────
/** Count the declared `## Touches` entries of a task file. Returns a bucket, or an absence. */
export function touchesBucketOf(tasksDir, taskId) {
  if (!tasksDir || !taskId) return "missing";
  let text;
  try {
    text = fs.readFileSync(path.join(tasksDir, `${taskId}.md`), "utf8");
  } catch {
    return "missing";
  }
  const lines = text.split("\n");
  const hi = lines.findIndex((l) => /^##\s+Touches\s*$/.test(l));
  if (hi < 0) return "unreadable";
  let count = 0;
  for (let i = hi + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) break;
    if (/^\s*-\s+\S/.test(lines[i])) count += 1;
  }
  if (count === 0) return "0";
  if (count <= 3) return "1-3";
  if (count <= 8) return "4-8";
  return ">8";
}

function tierOf(bucketsField) {
  if (typeof bucketsField !== "string" || !bucketsField.trim()) return "other";
  const v = bucketsField.trim();
  return TIER_VALUES.includes(v) ? v : "other";
}

/** Bucket a changed-line count. Bounds are inclusive; null/undefined is an absence, not 0. */
export function changedLineBucketOf(total) {
  if (typeof total !== "number" || !Number.isFinite(total) || total < 0) return null;
  if (total === 0) return "0";
  if (total <= CHANGED_LINE_BOUNDS[0]) return "1-50";
  if (total <= CHANGED_LINE_BOUNDS[1]) return "51-200";
  if (total <= CHANGED_LINE_BOUNDS[2]) return "201-800";
  return ">800";
}

/**
 * Build the per-task stratum facts. `facts.X[task]` present ⇒ that delivery carries the stratum
 * value; absent ⇒ the stratum is NOT-EVALUATED for it (cause recorded by the caller).
 */
export function buildStratumFacts({ deliveries, tasksDir, fanInRows, verificationRows, git }) {
  const touches = {};
  for (const d of deliveries) {
    if (Object.prototype.hasOwnProperty.call(touches, d.task)) continue;
    touches[d.task] = touchesBucketOf(tasksDir, d.task);
  }

  // changed lines: the landed candidate's own diff (base..candidate), frozen at measure time.
  const changedLines = {};
  const changedCauses = { unresolvedShas: 0, gitFailed: 0, noCarrierRow: 0 };
  const lastEndByTask = new Map();
  for (const d of deliveries) {
    const t = parseTs(d.endAt);
    const prev = lastEndByTask.get(d.task);
    if (prev === undefined || (t !== null && t > prev)) lastEndByTask.set(d.task, t ?? -Infinity);
  }
  const byTask = new Map();
  for (const row of fanInRows ?? []) {
    if (row.event !== "candidate-landed" && row.event !== "validated-candidate") continue;
    if (!row.task || !row.baseSha || !row.candidateSha) continue;
    const t = parseTs(row.ts ?? row.at) ?? -Infinity;
    const cur = byTask.get(row.task);
    if (!cur || t > cur.t) byTask.set(row.task, { t, baseSha: row.baseSha, candidateSha: row.candidateSha, event: row.event });
  }
  for (const d of deliveries) {
    if (Object.prototype.hasOwnProperty.call(changedLines, d.task)) continue;
    const row = byTask.get(d.task);
    if (!row) {
      changedCauses.noCarrierRow += 1;
      continue;
    }
    let stat;
    try {
      stat = git(["diff", "--numstat", row.baseSha, row.candidateSha]);
    } catch {
      changedCauses.gitFailed += 1;
      continue;
    }
    if (typeof stat !== "string") {
      changedCauses.unresolvedShas += 1;
      continue;
    }
    let added = 0;
    let deleted = 0;
    let binaryFiles = 0;
    for (const line of stat.split("\n")) {
      if (!line.trim()) continue;
      const [a, b] = line.split("\t");
      if (a === "-" || b === "-") {
        binaryFiles += 1;
        continue;
      }
      added += Number(a) || 0;
      deleted += Number(b) || 0;
    }
    changedLines[d.task] = { added, deleted, total: added + deleted, binaryFiles, baseSha: row.baseSha, candidateSha: row.candidateSha, source: row.event };
  }

  // test tier: the suite bucket composition of the task's last verification round at/before landing.
  const rounds = new Map();
  for (const row of verificationRows ?? []) {
    if (!row.taskId) continue;
    const t = parseTs(row.startedAt) ?? -Infinity;
    const cur = rounds.get(row.taskId);
    if (!cur || t > cur.t) rounds.set(row.taskId, { t, buckets: row.buckets });
  }
  const testTier = {};
  for (const d of deliveries) {
    if (Object.prototype.hasOwnProperty.call(testTier, d.task)) continue;
    const r = rounds.get(d.task);
    if (!r) continue;
    const t = tierOf(r.buckets);
    testTier[d.task] = t;
  }

  return { touches, changedLines, testTier, changedCauses };
}

/** Aggregate one stratum over the cohort. Empty ⇒ every quantile null, never 0. */
export function evaluateStratum(name, deliveries, facts, domain, minSample, cause, keyOf = (v) => String(v)) {
  const groups = new Map();
  let available = 0;
  for (const d of deliveries) {
    const v = Object.prototype.hasOwnProperty.call(facts, d.task) ? facts[d.task] : null;
    if (v === null || v === undefined) continue;
    const key = keyOf(v);
    if (key === null) continue;
    available += 1;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(d.durationMs);
  }
  const order = domain.slice();
  const keys = [...groups.keys()].sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    if (ia === ib) return a < b ? -1 : a > b ? 1 : 0;
    if (ia < 0) return 1;
    if (ib < 0) return -1;
    return ia - ib;
  });
  const out = keys.map((k) => {
    const q = quantiles(groups.get(k));
    const evaluated = q.n >= minSample;
    return {
      value: k,
      n: q.n,
      state: evaluated ? "evaluated" : "not-evaluated",
      p50: evaluated ? q.p50 : null,
      p90: evaluated ? q.p90 : null,
      p95: evaluated ? q.p95 : null,
      cause: evaluated ? null : `n=${q.n} < minSampleForQuantile=${minSample}: a quantile over so few deliveries is an observation, not a distribution`,
    };
  });
  return {
    name,
    state: available > 0 ? "evaluated" : "not-evaluated",
    coverage: {
      available,
      cohort: deliveries.length,
      fraction: deliveries.length ? round(available / deliveries.length, 6) : null,
      partial: deliveries.length > 0 && available > 0 && available < deliveries.length,
    },
    minSampleForQuantile: minSample,
    groups: out,
    notEvaluated: {
      n: deliveries.length - available,
      cause: deliveries.length - available > 0 ? cause : null,
    },
  };
}

// ── the contract text (declared BEFORE any number is read) ───────────────────────────────────
export const CONTRACT = Object.freeze({
  unit: "one accepted delivery = one (task, accepted done-flip) pair",
  goal: "GOAL-925 — typical delivered-task latency under natural supply",
  cohort: {
    definition:
      "Every fan-in accepted done-flip recorded in .quay/task-status-events.jsonl (to=done, actor.kind=fan-in, evidence.commit present) whose task has a joinable ready entry in the same delivery episode. The cohort is observational: it is formed from the tasks the production loop actually ran, in their natural arrival order.",
    frozen: false,
    injected: false,
    requiredEvidence: ["accepted-done-event", "ready-entry-event"],
  },
  start: {
    rule:
      "The FIRST `to=ready` event of the delivery episode, where an episode begins after the task's previous accepted done-flip (or at the task's first record in the carrier). It is not the latest promotion: retreat-then-re-promote keeps the clock running from the first ready entry, so a retry can never shorten a delivery.",
    rationale:
      "GOAL-925 fixes the primary metric as 首次进入 ready → 完整验收后落地; using the latest promotion instead would drop the backlog wait that the typical delivery actually contains.",
  },
  end: {
    rule:
      "The `to=done` event whose actor.kind is `fan-in` and which carries an evidence.commit — the accepted landing on the target branch. A done flip written by cli/mcp is NOT an accepted landing and is excluded by name (exclusions.doneNotAccepted).",
  },
  reentry: {
    rule:
      "A `to=ready` event inside an episode after the first one is a READY RE-ENTRY (recorded per delivery as readyReentries) and the elapsed non-ready time is recorded as retreatMs. Neither restarts the clock; both are disclosed so a rewritten/retried task cannot look like a fast delivery.",
    retriesRepresented: true,
  },
  retry: {
    rule:
      "withdraw/retreat/retry inside an episode is represented by readyReentries, retreats and retreatMs on the delivery, and by the withdrawn-* censoring buckets for work that never returns. Worker attempts, suite runs and fan-in attempts inside an episode are NOT part of this contract's duration; they are the stage decomposition owned by AC-1029 (goal925-stage-carrier-coverage) and are reported here as NOT-EVALUATED, not as zero.",
  },
  exclusions: {
    rule:
      "Nothing is dropped silently. An accepted done-flip with no joinable ready entry, or with equal/inverted instants, is recorded in `unjoinable[]` with its cause. A done flip by a non-fan-in actor is recorded in `exclusions.doneNotAccepted`. Ready work with no accepted landing is recorded in the `censoring` partition by its tail state.",
    states: [
      "unjoinable-start",
      "non-positive-duration",
      "unparseable-instant",
      "open-at-carrier-end",
      "withdrawn-todo",
      "withdrawn-needs-human",
      "withdrawn-superseded",
      "done-not-accepted",
      "unclassified",
    ],
  },
  strata: {
    definitions: {
      touches:
        "declared `## Touches` entry count of tasks/<id>.md, in the GOAL-918/AC-1029 buckets 1-3 / 4-8 / >8 (plus 0 / missing / unreadable)",
      changedLines:
        "added+deleted lines of the landed candidate's own diff (baseSha..candidateSha from .quay/fan-in-validated-candidates.jsonl), bucketed by the declared changedLineBuckets; binary files are counted separately and contribute 0 lines",
      testTier:
        "suite bucket composition (`buckets`) of the task's last verification round before its accepted landing, from .quay/verification-round.jsonl",
    },
    changedLineBuckets: {
      bounds: CHANGED_LINE_BOUNDS.slice(),
      labels: CHANGED_LINE_BUCKETS.slice(),
      why:
        "log-spaced so each bucket holds a distinguishable delivery shape (single-file fix / feature slice / large change). The boundaries are declared HERE and re-checked against the bucketing function, so a silent boundary move cannot re-label a delivery",
    },
    minSampleForQuantile: 5,
    minSampleWhy:
      "a quantile over fewer than 5 deliveries is one or two observations, not a distribution: the stratum reports n and `not-evaluated` instead of a number that would be quoted as a typical value",
    notes:
      "A stratum whose carrier does not reach the delivery is NOT-EVALUATED for that delivery (counted in notEvaluated.n with a named cause), never imputed and never zero.",
  },
  quantile: {
    convention: "nearest-rank",
    definition: "index = ceil(p/100 · n) − 1, clamped to [0, n−1] over the ascending sample; n=0 ⇒ null",
    why: "nearest-rank is an order statistic drawn from the sample — every quoted value IS a real delivery, which a linearly interpolated quantile cannot claim",
  },
  primary: {
    field: "p50",
    metric: "ready-to-accepted-done",
    role: "delivered-latency",
    unit: "ms",
    why: "GOAL-925 fixes P50 of accepted deliveries as the primary metric; the mean is not used because one month-long backlog task would set it",
  },
  diagnostics: ["p90", "p95"],
  covariates: {
    role: "context-only",
    rule:
      "ready arrivals, pool depth and any supply/concurrency reading are recorded as covariates that explain the reading. They are NEVER reported as delivered-task latency, never quantiled into it, and never substituted for it. Supply is the observed input of this goal, not its output.",
    fields: ["readyArrivalsPerDay", "poolDepthPerDay"],
  },
  forbiddenEvidence: [
    {
      id: "frozen-cohort",
      statement: "A cohort of frozen (held) tasks is NOT acceptable evidence: it changes the supply the goal is measured under and the loop is not an experiment rig.",
      detector: "contract.design.requiresFrozenTasks === false AND contract.cohort.frozen === false AND no records.frozenBatch",
      arm: "frozen-cohort",
    },
    {
      id: "same-task-ab",
      statement: "A/B on the same task is NOT acceptable evidence: it double-runs one task and cannot be observed on natural supply.",
      detector: "contract.design.requiresSameTaskAb === false AND contract.design.mode !== 'same-task-ab' AND no records.abPairs",
      arm: "same-task-ab",
    },
    {
      id: "injected-tasks",
      statement: "Injected/synthetic tasks are NOT acceptable evidence: a delivery must be a real accepted landing.",
      detector: "contract.design.requiresInjection === false AND contract.cohort.injected === false AND no records.injectedTasks",
      arm: "injected-tasks",
    },
  ],
  design: {
    mode: "cohort-observational",
    requiresFrozenTasks: false,
    requiresInjection: false,
    requiresSameTaskAb: false,
  },
  notEvaluated: {
    rule:
      "NOT-EVALUATED is a first-class state, distinct from both a pass and a zero. It is emitted whenever the evidence for a reading is absent, retention-truncated or unjoinable, and it is never folded into a numeric reading.",
    states: ["not-evaluated", "evaluated"],
  },
  targetThreshold: null,
  thresholdRequiresHumanApproval: true,
  thresholdNote:
    "No numeric improvement threshold is set here. GOAL-925 forbids one until the baseline and the cohort weighting are established and a human approves them; this contract only makes the baseline measurable.",
  readOnly: {
    statement:
      "The checker reads committed records and the live carriers; it writes nothing. The only write in this script is `--measure` writing the artifact path below.",
    measureWrites: [ARTIFACT_REL],
    checkWrites: [],
    productionSurfacesTouched: [],
  },
});

// ── derivation of the whole report body from the frozen records ──────────────────────────────
export function deriveReport(records) {
  const events = records?.events ?? {};
  const cohort = deriveCohort(events);
  const minSample = CONTRACT.strata.minSampleForQuantile;
  const factsTouches = records?.strata?.touches ?? {};
  const factsChanged = records?.strata?.changedLines ?? {};
  const factsTier = records?.strata?.testTier ?? {};

  const strata = {
    touches: evaluateStratum(
      "touches",
      cohort.deliveries,
      factsTouches,
      TOUCHES_BUCKETS,
      minSample,
      "tasks/<id>.md absent or without a readable `## Touches` section for the delivery's task",
    ),
    changedLines: evaluateStratum(
      "changedLines",
      cohort.deliveries,
      factsChanged,
      CHANGED_LINE_BUCKETS,
      minSample,
      "no .quay/fan-in-validated-candidates.jsonl row (baseSha/candidateSha) for the task inside the carrier's retention window",
      (v) => changedLineBucketOf(typeof v === "object" && v !== null ? v.total : v),
    ),
    testTier: evaluateStratum(
      "testTier",
      cohort.deliveries,
      factsTier,
      TIER_VALUES,
      minSample,
      "no .quay/verification-round.jsonl round for the task inside the carrier's retention window",
    ),
  };

  const q = cohort.summary.quantiles;
  const readings = {
    deliveredLatency: {
      metric: CONTRACT.primary.metric,
      role: CONTRACT.primary.role,
      unit: CONTRACT.primary.unit,
      cohort: "accepted-deliveries (fan-in landed, commit-bearing)",
      n: q.n,
      state: q.n > 0 ? "evaluated" : "not-evaluated",
      primary: { quantile: "p50", value: q.p50, role: "primary" },
      diagnostics: [
        { quantile: "p90", value: q.p90, role: "diagnostic" },
        { quantile: "p95", value: q.p95, role: "diagnostic" },
      ],
      min: cohort.summary.minMs,
      max: cohort.summary.maxMs,
      startEvent: CONTRACT.start.rule,
      endEvent: CONTRACT.end.rule,
    },
  };

  const covariates = {
    role: "context-only",
    usedInPrimary: false,
    rule: CONTRACT.covariates.rule,
    metrics: {
      readyArrivalsPerDay: records?.covariates?.readyArrivalsPerDay ?? { role: "covariate", usedInPrimary: false, days: {} },
      poolDepthPerDay: records?.covariates?.poolDepthPerDay ?? { role: "covariate", usedInPrimary: false, days: {} },
    },
  };

  const notEvaluated = [];
  if (q.n === 0) {
    notEvaluated.push({
      reading: "deliveredLatency.p50",
      cause: "no accepted delivery with a joinable ready entry in the frozen records",
    });
  }
  for (const [name, s] of Object.entries(strata)) {
    if (s.state !== "evaluated") {
      notEvaluated.push({ reading: `strata.${name}`, cause: s.notEvaluated.cause ?? "no carrier row for any cohort delivery" });
    } else if (s.notEvaluated.n > 0) {
      notEvaluated.push({
        reading: `strata.${name}`,
        cause: `${s.notEvaluated.n} of ${s.coverage.cohort} cohort deliveries carry no value for this stratum — read as NOT-EVALUATED, never as a zero-length change: ${s.notEvaluated.cause}`,
      });
    }
    for (const g of s.groups) {
      if (g.state !== "evaluated") {
        notEvaluated.push({ reading: `strata.${name}.groups['${g.value}']`, cause: g.cause });
      }
    }
  }
  notEvaluated.push({
    reading: "stageDecomposition",
    cause: "worker attempt / suite / fan-in stage durations inside an episode are owned by AC-1029 (goal925-stage-carrier-coverage); this contract measures only the end-to-end delivery and reports the stages NOT-EVALUATED rather than zero",
  });
  notEvaluated.push({
    reading: "poolDepthPerDay",
    cause: `the worker-round pool carrier retains only ${Object.keys(covariates.metrics.poolDepthPerDay.days ?? {}).length} day(s); days without rows are absent, not 0`,
  });

  return { cohort, strata, readings, covariates, notEvaluated };
}

// ── validators (each is exercised by a negative arm) ─────────────────────────────────────────
function isNonEmptyString(v) {
  return typeof v === "string" && v.trim().length > 0;
}

export function contractViolations(doc) {
  const v = [];
  const c = doc?.contract;
  if (!c || typeof c !== "object") return ["contract block is missing"];
  for (const [label, val] of [
    ["contract.unit", c.unit],
    ["contract.cohort.definition", c.cohort?.definition],
    ["contract.start.rule", c.start?.rule],
    ["contract.end.rule", c.end?.rule],
    ["contract.reentry.rule", c.reentry?.rule],
    ["contract.retry.rule", c.retry?.rule],
    ["contract.exclusions.rule", c.exclusions?.rule],
    ["contract.quantile.definition", c.quantile?.definition],
    ["contract.quantile.why", c.quantile?.why],
    ["contract.primary.why", c.primary?.why],
    ["contract.covariates.rule", c.covariates?.rule],
    ["contract.notEvaluated.rule", c.notEvaluated?.rule],
    ["contract.thresholdNote", c.thresholdNote],
    ["contract.readOnly.statement", c.readOnly?.statement],
  ]) {
    if (!isNonEmptyString(val)) v.push(`${label} is missing or empty (the contract must state it)`);
  }
  for (const k of ["touches", "changedLines", "testTier"]) {
    if (!isNonEmptyString(c.strata?.definitions?.[k])) v.push(`contract.strata.definitions.${k} is missing`);
  }
  if (!Number.isFinite(c.strata?.minSampleForQuantile) || c.strata.minSampleForQuantile < 1) {
    v.push("contract.strata.minSampleForQuantile must be a number ≥ 1");
  }
  if (!isNonEmptyString(c.strata?.minSampleWhy)) v.push("contract.strata.minSampleWhy is missing (a threshold needs its why)");
  if (c.quantile?.convention !== "nearest-rank") v.push(`contract.quantile.convention is ${JSON.stringify(c.quantile?.convention)}, expected "nearest-rank"`);
  if (c.primary?.field !== "p50") v.push(`contract.primary.field is ${JSON.stringify(c.primary?.field)}, expected "p50" (GOAL-925 fixes P50 as primary)`);
  if (JSON.stringify(c.diagnostics) !== JSON.stringify(["p90", "p95"])) {
    v.push(`contract.diagnostics is ${JSON.stringify(c.diagnostics)}, expected ["p90","p95"]`);
  }
  if (c.covariates?.role !== "context-only") v.push(`contract.covariates.role is ${JSON.stringify(c.covariates?.role)}, expected "context-only"`);
  const ids = new Set((c.forbiddenEvidence ?? []).map((e) => e?.id));
  for (const need of ["frozen-cohort", "same-task-ab", "injected-tasks"]) {
    if (!ids.has(need)) v.push(`contract.forbiddenEvidence is missing the '${need}' entry`);
  }
  for (const e of c.forbiddenEvidence ?? []) {
    if (!isNonEmptyString(e?.statement) || !isNonEmptyString(e?.detector) || !isNonEmptyString(e?.arm)) {
      v.push(`contract.forbiddenEvidence['${e?.id}'] must carry statement, detector and arm`);
    }
  }
  return v;
}

/** The design must not require frozen tasks, injected tasks, or same-task A/B. */
export function forbiddenDesignViolations(doc) {
  const v = [];
  const c = doc?.contract;
  const d = c?.design ?? {};
  if (d.mode !== "cohort-observational") {
    v.push(`contract.design.mode is ${JSON.stringify(d.mode)}: the cohort must be observational (not a frozen batch, an injected set, or a same-task A/B)`);
  }
  if (d.requiresFrozenTasks !== false) v.push("contract.design.requiresFrozenTasks must be false — a frozen task cohort is forbidden evidence");
  if (d.requiresInjection !== false) v.push("contract.design.requiresInjection must be false — injected tasks are forbidden evidence");
  if (d.requiresSameTaskAb !== false) v.push("contract.design.requiresSameTaskAb must be false — same-task A/B is forbidden evidence");
  if (c?.cohort?.frozen === true) v.push("contract.cohort.frozen is true — a frozen task cohort is forbidden evidence");
  if (c?.cohort?.injected === true) v.push("contract.cohort.injected is true — injected tasks are forbidden evidence");
  const required = c?.cohort?.requiredEvidence ?? [];
  for (const bad of ["frozen-cohort", "frozen-batch", "injected-tasks", "same-task-ab"]) {
    if (required.includes(bad)) v.push(`contract.cohort.requiredEvidence requires '${bad}', which is forbidden evidence`);
  }
  const rec = doc?.records ?? {};
  if (rec.frozenBatch && Object.keys(rec.frozenBatch).length) v.push("records.frozenBatch is present — a frozen task batch is not acceptable evidence");
  if (rec.injectedTasks && Object.keys(rec.injectedTasks).length) v.push("records.injectedTasks is present — injected tasks are not acceptable evidence");
  if (Array.isArray(rec.abPairs) && rec.abPairs.length) {
    v.push(`records.abPairs has ${rec.abPairs.length} entry(ies) — same-task A/B is not acceptable evidence`);
  }
  return v;
}

/** Supply/arrival/pool readings are covariates, never the delivery latency. */
export function covariateIsolationViolations(doc) {
  const v = [];
  const lat = doc?.readings?.deliveredLatency;
  if (!lat) return ["readings.deliveredLatency is missing"];
  if (lat.role !== "delivered-latency") v.push(`readings.deliveredLatency.role is ${JSON.stringify(lat.role)}, expected "delivered-latency"`);
  const cov = doc?.covariates;
  if (!cov || typeof cov !== "object") return [...v, "covariates block is missing"];
  if (cov.role !== "context-only") v.push(`covariates.role is ${JSON.stringify(cov.role)}, expected "context-only"`);
  if (cov.usedInPrimary !== false) v.push("covariates.usedInPrimary must be false — supply is not the delivered-task latency");
  const names = Object.keys(cov.metrics ?? {});
  for (const n of names) {
    const m = cov.metrics[n];
    if (m?.role !== "covariate") v.push(`covariates.metrics.${n}.role is ${JSON.stringify(m?.role)}, expected "covariate"`);
    if (m?.usedInPrimary !== false) v.push(`covariates.metrics.${n}.usedInPrimary must be false`);
    if (Object.prototype.hasOwnProperty.call(lat.primary ?? {}, n)) {
      v.push(`readings.deliveredLatency.primary carries the covariate '${n}': a supply/arrival/pool reading is not delivered-task latency`);
    }
    if (Object.prototype.hasOwnProperty.call(lat, n)) {
      v.push(`readings.deliveredLatency carries the covariate '${n}' as a latency reading`);
    }
  }
  if (lat.primary?.quantile !== "p50") v.push(`readings.deliveredLatency.primary.quantile is ${JSON.stringify(lat.primary?.quantile)}, expected "p50"`);
  return v;
}

/** No numeric improvement threshold may exist before a human approves one. */
export function thresholdViolations(doc) {
  const v = [];
  if (doc?.contract?.targetThreshold !== null) {
    v.push(`contract.targetThreshold is ${JSON.stringify(doc.contract.targetThreshold)} — no numeric improvement threshold may be set before the baseline/weights exist and a human approves them`);
  }
  if (doc?.contract?.thresholdRequiresHumanApproval !== true) {
    v.push("contract.thresholdRequiresHumanApproval must be true");
  }
  const badKey = /(improvement|target)[_-]?(threshold|pct|percent|p50|ratio)|threshold(Pct|Percent|Ms)$/i;
  const walk = (node, at) => {
    if (!node || typeof node !== "object") return;
    for (const [k, val] of Object.entries(node)) {
      const here = `${at}.${k}`;
      if (badKey.test(k) && val !== null) v.push(`${here} = ${JSON.stringify(val)} — a numeric improvement threshold is not allowed here`);
      walk(val, here);
    }
  };
  walk(doc?.contract ?? {}, "contract");
  walk(doc?.readings ?? {}, "readings");
  return v;
}

/** True when `offset` sits inside a quoted string on `line` (quote parity; escaped quotes skipped). */
function insideStringAt(line, offset) {
  let open = null;
  for (let i = 0; i < offset && i < line.length; i++) {
    const ch = line[i];
    if (ch === "\\") {
      i += 1;
      continue;
    }
    if (open) {
      if (ch === open) open = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") open = ch;
  }
  return open !== null;
}

/** Read-only: the only write call site in the script is the single artifact writer. */
export function readOnlyViolations(sourceText, doc) {
  const v = [];
  const lines = String(sourceText).split("\n");
  const start = lines.findIndex((l) => /^function writeArtifact\s*\(/.test(l));
  if (start < 0) return ["read-only scan: no `function writeArtifact(` found — the single allowed write site must exist and be nameable"];
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\}/.test(lines[i])) {
      end = i;
      break;
    }
  }
  const writeCall = /\bfs\.(writeFileSync|appendFileSync|rmSync|unlinkSync|renameSync|mkdirSync|writeFile|openSync)\s*\(/;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const code = raw.replace(/\/\*.*?\*\//g, "").replace(/\/\/.*$/, "");
    const m = writeCall.exec(code);
    if (!m) continue;
    if (insideStringAt(code, m.index)) continue; // a quoted fixture is text, not a call (hard rule 2)
    if (i >= start && i <= end) continue;
    v.push(`${SCRIPT_REL}:${i + 1} performs a write outside the single writeArtifact site — the contract is read-only`);
  }
  const ro = doc?.contract?.readOnly;
  if (!ro || typeof ro !== "object") {
    v.push("contract.readOnly block is missing");
    return v;
  }
  const allowed = ro.measureWrites ?? [];
  if (JSON.stringify(allowed) !== JSON.stringify([ARTIFACT_REL])) {
    v.push(`contract.readOnly.measureWrites is ${JSON.stringify(allowed)}, expected exactly ["${ARTIFACT_REL}"]`);
  }
  if (!Array.isArray(ro.checkWrites) || ro.checkWrites.length !== 0) v.push("contract.readOnly.checkWrites must be an empty array — --check writes nothing");
  if (!Array.isArray(ro.productionSurfacesTouched) || ro.productionSurfacesTouched.length !== 0) {
    v.push("contract.readOnly.productionSurfacesTouched must be empty — no production carrier, config, threshold, task or driver state is written");
  }
  for (const [id, src] of Object.entries(doc?.sources ?? {})) {
    const p = src?.path;
    if (!isNonEmptyString(p)) {
      v.push(`sources.${id}.path is missing`);
      continue;
    }
    if (allowed.includes(p)) v.push(`sources.${id}.path '${p}' is also a declared write target — an input cannot be an output`);
  }
  return v;
}

/** The declared bucket domains must be the domains the code actually produces (no silent re-label). */
export function bucketDomainViolations(doc) {
  const v = [];
  const declared = doc?.contract?.strata?.changedLineBuckets;
  if (!declared) return ["contract.strata.changedLineBuckets is missing"];
  if (JSON.stringify(declared.bounds) !== JSON.stringify(CHANGED_LINE_BOUNDS)) {
    v.push(`contract.strata.changedLineBuckets.bounds = ${JSON.stringify(declared.bounds)} but the bucketing function uses ${JSON.stringify(CHANGED_LINE_BOUNDS)}`);
  }
  if (JSON.stringify(declared.labels) !== JSON.stringify(CHANGED_LINE_BUCKETS)) {
    v.push(`contract.strata.changedLineBuckets.labels = ${JSON.stringify(declared.labels)} but the bucketing function uses ${JSON.stringify(CHANGED_LINE_BUCKETS)}`);
  }
  if (!isNonEmptyString(declared.why)) v.push("contract.strata.changedLineBuckets.why is missing");
  const [a, b, c] = CHANGED_LINE_BOUNDS;
  const probes = [
    [0, "0"],
    [1, "1-50"],
    [a, "1-50"],
    [a + 1, "51-200"],
    [b, "51-200"],
    [b + 1, "201-800"],
    [c, "201-800"],
    [c + 1, ">800"],
    [null, null],
  ];
  for (const [input, want] of probes) {
    const got = changedLineBucketOf(input);
    if (got !== want) v.push(`changedLineBucketOf(${JSON.stringify(input)}) = ${JSON.stringify(got)}, expected ${JSON.stringify(want)} (a boundary moved)`);
  }
  const domainOf = {
    touches: TOUCHES_BUCKETS,
    changedLines: CHANGED_LINE_BUCKETS,
    testTier: TIER_VALUES,
  };
  for (const [name, domain] of Object.entries(domainOf)) {
    for (const g of doc?.strata?.[name]?.groups ?? []) {
      if (!domain.includes(g.value)) v.push(`strata.${name} has a group '${g.value}' outside its declared domain ${JSON.stringify(domain)}`);
    }
  }
  return v;
}

/** Re-derivation: every committed number must equal what the frozen records produce. */
export function reDerivationViolations(doc) {
  const v = [];
  const records = doc?.records;
  if (!records || typeof records !== "object") return ["records block is missing — an absent record set is not a pass"];
  const derived = deriveReport(records);
  const lat = doc?.readings?.deliveredLatency;
  if (!lat) return ["readings.deliveredLatency is missing"];
  const dq = derived.readings.deliveredLatency;

  const eq = (a, b) => (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)) : a === b);

  if (lat.n !== dq.n) v.push(`readings.deliveredLatency.n = ${lat.n} but the frozen records produce ${dq.n}`);
  if (!eq(lat.primary?.value, dq.primary.value)) {
    v.push(`readings.deliveredLatency.primary.value = ${JSON.stringify(lat.primary?.value)} but the frozen records produce ${JSON.stringify(dq.primary.value)}`);
  }
  for (const qn of ["p90", "p95"]) {
    const got = (lat.diagnostics ?? []).find((d) => d.quantile === qn)?.value;
    const want = dq.diagnostics.find((d) => d.quantile === qn).value;
    if (!eq(got, want)) v.push(`readings.deliveredLatency.diagnostics.${qn} = ${JSON.stringify(got)} but the frozen records produce ${JSON.stringify(want)}`);
  }
  if (!eq(lat.min, dq.min)) v.push(`readings.deliveredLatency.min = ${JSON.stringify(lat.min)} but the frozen records produce ${JSON.stringify(dq.min)}`);
  if (!eq(lat.max, dq.max)) v.push(`readings.deliveredLatency.max = ${JSON.stringify(lat.max)} but the frozen records produce ${JSON.stringify(dq.max)}`);

  if (lat.n > 0) {
    if (typeof lat.primary?.value !== "number" || !Number.isFinite(lat.primary.value)) {
      v.push("readings.deliveredLatency.primary.value is not a number while the cohort is non-empty (a positive real-carrier reading is required)");
    }
  }

  // the cohort summary must agree with the records, and no delivery may be a zero/imputed value
  const cs = doc?.cohort?.summary;
  if (!cs) v.push("cohort.summary is missing");
  else {
    if (cs.cohortDeliveries !== derived.cohort.summary.cohortDeliveries) {
      v.push(`cohort.summary.cohortDeliveries = ${cs.cohortDeliveries} but the frozen records produce ${derived.cohort.summary.cohortDeliveries}`);
    }
    if (cs.unjoinableDeliveries !== derived.cohort.summary.unjoinableDeliveries) {
      v.push(`cohort.summary.unjoinableDeliveries = ${cs.unjoinableDeliveries} but the frozen records produce ${derived.cohort.summary.unjoinableDeliveries}`);
    }
    if (JSON.stringify(cs.exclusions) !== JSON.stringify(derived.cohort.summary.exclusions)) {
      v.push(`cohort.summary.exclusions = ${JSON.stringify(cs.exclusions)} but the frozen records produce ${JSON.stringify(derived.cohort.summary.exclusions)}`);
    }
    if (JSON.stringify(cs.censoring) !== JSON.stringify(derived.cohort.summary.censoring)) {
      v.push(`cohort.summary.censoring = ${JSON.stringify(cs.censoring)} but the frozen records produce ${JSON.stringify(derived.cohort.summary.censoring)}`);
    }
  }

  // unclassified tail state is fail-closed: a state the contract does not know cannot be a bucket
  const unclassified = derived.cohort.censoring.counts.unclassified ?? 0;
  if (unclassified > 0) {
    const sample = derived.cohort.censoring.buckets.unclassified.slice(0, 3).map((x) => `${x.task}:${x.lastState}`).join(", ");
    v.push(`censoring.unclassified has ${unclassified} task(s) with an unrecognized tail state (${sample}) — add the state to the contract; an unknown state is not a bucket`);
  }

  // no delivery is a zero duration, and every duration is a positive difference of its own instants
  for (const d of derived.cohort.deliveries) {
    if (!(typeof d.durationMs === "number" && Number.isFinite(d.durationMs) && d.durationMs > 0)) {
      v.push(`delivery ${d.task} at ${d.endAt} has durationMs=${JSON.stringify(d.durationMs)} — a delivery duration must be positive (a zero is an imputation, not a measurement)`);
    }
  }

  // strata: every committed group/coverage must re-derive
  for (const name of ["touches", "changedLines", "testTier"]) {
    const committed = doc?.strata?.[name];
    const want = derived.strata[name];
    if (!committed) {
      v.push(`strata.${name} is missing`);
      continue;
    }
    if (committed.state !== want.state) v.push(`strata.${name}.state = ${JSON.stringify(committed.state)} but the frozen records produce ${JSON.stringify(want.state)}`);
    if (committed.coverage?.available !== want.coverage.available) {
      v.push(`strata.${name}.coverage.available = ${JSON.stringify(committed.coverage?.available)} but the frozen records produce ${want.coverage.available}`);
    }
    if (JSON.stringify((committed.groups ?? []).map((g) => [g.value, g.n, g.p50, g.p90, g.p95])) !==
        JSON.stringify(want.groups.map((g) => [g.value, g.n, g.p50, g.p90, g.p95]))) {
      v.push(`strata.${name}.groups do not re-derive from the frozen records`);
    }
    for (const g of committed.groups ?? []) {
      if (g.n < want.minSampleForQuantile && (g.p50 !== null || g.p90 !== null || g.p95 !== null)) {
        v.push(`strata.${name}.groups['${g.value}'] reports a quantile with n=${g.n} < minSampleForQuantile=${want.minSampleForQuantile}`);
      }
      if (g.n === 0) v.push(`strata.${name}.groups['${g.value}'] has n=0 — an empty group is not a reading`);
    }
  }

  // the artifact's notEvaluated list must name the strata that are not evaluated
  const ne = Array.isArray(doc?.notEvaluated) ? doc.notEvaluated.map((x) => x.reading) : [];
  if (derived.readings.deliveredLatency.n === 0 && !ne.includes("deliveredLatency.p50")) {
    v.push("notEvaluated does not record deliveredLatency.p50 while the cohort is empty");
  }
  return v;
}

/** A synthetic append-only continuation of the frozen stream: one NEW task with a real delivery. */
function growthStream(frozen) {
  let last = 0;
  for (const task of Object.keys(frozen)) {
    for (const t of frozen[task]) {
      const ms = parseTs(t[0]);
      if (ms !== null && ms > last) last = ms;
    }
  }
  if (!last) last = Date.now();
  const start = new Date(last + 60_000).toISOString();
  const end = new Date(last + 3_600_000).toISOString();
  return { ...frozen, "live-growth-arm-task": [[start, "ready", null, null], [end, "done", ACCEPTED_DONE_ACTOR, "a".repeat(40)]] };
}

// ── negative arms (in memory, on every --check) ─────────────────────────────────────────────
export function negativeArms(doc, sourceText) {
  const arms = [];
  const push = (name, ok, detail) => arms.push({ name, ok, detail });
  const clone = () => JSON.parse(JSON.stringify(doc));

  // 1. missing input ⇒ NOT-EVALUATED with NULL quantiles, never 0.
  {
    const d = clone();
    d.records = { ...(d.records ?? {}), events: {}, strata: { touches: {}, changedLines: {}, testTier: {} } };
    const derived = deriveReport(d.records);
    const lat = derived.readings.deliveredLatency;
    const nulls = lat.primary.value === null && lat.diagnostics.every((x) => x.value === null);
    const reds = reDerivationViolations(d);
    push(
      "missing-input",
      nulls && lat.state === "not-evaluated" && lat.primary.value !== 0 && reds.length > 0,
      `state=${lat.state} p50=${JSON.stringify(lat.primary.value)} zero=${lat.primary.value === 0} violations=${reds.length}`,
    );
  }

  // 2. unjoinable ⇒ excluded with a cause, never a 0-duration delivery.
  {
    const d = clone();
    const events = d.records?.events ?? {};
    let mutated = null;
    for (const task of Object.keys(events)) {
      const evs = events[task];
      const idx = evs.findIndex((t) => t[1] === "ready");
      if (idx < 0) continue;
      if (evs.filter((t) => t[1] === "ready").length !== 1) continue;
      if (!evs.some((t) => t[1] === "done" && t[2] === ACCEPTED_DONE_ACTOR && t[3])) continue;
      mutated = { task, before: deriveCohort({ [task]: evs }) };
      d.records.events = { ...events, [task]: evs.filter((_, i) => i !== idx) };
      mutated.after = deriveCohort({ [task]: d.records.events[task] });
      break;
    }
    if (!mutated) push("unjoinable-not-zero", false, "no task with exactly one ready event to mutate");
    else {
      const zeros = [...mutated.before.deliveries, ...mutated.after.deliveries].filter((x) => !(x.durationMs > 0)).length;
      push(
        "unjoinable-not-zero",
        mutated.before.deliveries.length === 1 &&
          mutated.after.deliveries.length === 0 &&
          mutated.after.unjoinable.length === 1 &&
          mutated.after.unjoinable[0].cause === "no-ready-event-in-episode" &&
          zeros === 0,
        `before=${mutated.before.deliveries.length} deliveries, after=${mutated.after.unjoinable.length} unjoinable (cause=${mutated.after.unjoinable[0]?.cause ?? "-"}), zeros=${zeros}`,
      );
    }
  }

  // 3. a non-fan-in done leaves the cohort AND lands in exclusions (never dropped).
  {
    const d = clone();
    const events = d.records?.events ?? {};
    let mutated = null;
    for (const task of Object.keys(events)) {
      const evs = events[task];
      const idx = evs.findIndex((t) => t[1] === "done" && t[2] === ACCEPTED_DONE_ACTOR && t[3]);
      if (idx < 0) continue;
      const before = deriveCohort({ [task]: evs });
      const next = evs.map((t, i) => (i === idx ? [t[0], t[1], "mcp", t[3]] : t));
      const after = deriveCohort({ [task]: next });
      mutated = { task, before, after };
      break;
    }
    if (!mutated) push("done-not-accepted", false, "no accepted done event to mutate");
    else {
      push(
        "done-not-accepted",
        mutated.after.deliveries.length === mutated.before.deliveries.length - 1 &&
          mutated.after.summary.exclusions.doneNotAccepted === mutated.before.summary.exclusions.doneNotAccepted + 1,
        `deliveries ${mutated.before.deliveries.length}→${mutated.after.deliveries.length}, doneNotAccepted ${mutated.before.summary.exclusions.doneNotAccepted}→${mutated.after.summary.exclusions.doneNotAccepted}`,
      );
    }
  }

  // 4-6. forbidden evidence: frozen cohort / same-task A/B / injected tasks.
  {
    const base = forbiddenDesignViolations(doc);
    const frozen = clone();
    frozen.contract.cohort.frozen = true;
    frozen.contract.design.requiresFrozenTasks = true;
    const ab = clone();
    ab.contract.design.mode = "same-task-ab";
    ab.contract.design.requiresSameTaskAb = true;
    ab.records = { ...(ab.records ?? {}), abPairs: [{ task: "x", arms: ["A", "B"] }] };
    const injected = clone();
    injected.contract.design.requiresInjection = true;
    injected.records = { ...(injected.records ?? {}), injectedTasks: { "synthetic-1": true } };
    const f = forbiddenDesignViolations(frozen);
    const a = forbiddenDesignViolations(ab);
    const i = forbiddenDesignViolations(injected);
    push("frozen-cohort", base.length === 0 && f.some((x) => /frozen/i.test(x)), `baseline=${base.length} violations, mutated=${f.length} (${f[0] ?? "-"})`);
    push("same-task-ab", base.length === 0 && a.some((x) => /A\/B|abPairs|same-task/i.test(x)), `baseline=${base.length} violations, mutated=${a.length} (${a[0] ?? "-"})`);
    push("injected-tasks", base.length === 0 && i.some((x) => /inject/i.test(x)), `baseline=${base.length} violations, mutated=${i.length} (${i[0] ?? "-"})`);
  }

  // 7. a numeric improvement threshold is rejected.
  {
    const base = thresholdViolations(doc);
    const d = clone();
    d.contract.targetThreshold = 0.15;
    d.contract.improvementThresholdPct = 15;
    const v = thresholdViolations(d);
    push("threshold-injected", base.length === 0 && v.length >= 2, `baseline=${base.length}, mutated=${v.length} (${v[0] ?? "-"})`);
  }

  // 8. a supply/arrival/pool covariate placed in the primary reading is rejected.
  {
    const base = covariateIsolationViolations(doc);
    const d = clone();
    d.covariates.usedInPrimary = true;
    d.readings.deliveredLatency.primary.readyArrivalsPerDay = 12;
    const v = covariateIsolationViolations(d);
    push("covariate-as-latency", base.length === 0 && v.length >= 2, `baseline=${base.length}, mutated=${v.length} (${v[0] ?? "-"})`);
  }

  // 9. a tampered reading no longer re-derives.
  {
    const base = reDerivationViolations(doc);
    const d = clone();
    if (typeof d.readings?.deliveredLatency?.primary?.value === "number") {
      d.readings.deliveredLatency.primary.value += 1000;
    } else {
      d.readings.deliveredLatency.primary.value = 1;
    }
    const v = reDerivationViolations(d);
    push("reading-tamper", base.length === 0 && v.some((x) => /primary\.value/.test(x)), `baseline=${base.length}, mutated=${v.length} (${v[0] ?? "-"})`);
  }

  // 10. an unrecognized tail state is fail-closed, not a bucket.
  {
    const d = clone();
    const events = d.records?.events ?? {};
    let mutated = null;
    for (const task of Object.keys(events)) {
      const evs = events[task];
      const hasReady = evs.some((t) => t[1] === "ready");
      if (!hasReady) continue;
      if (evs.some((t) => t[1] === "done" && t[2] === ACCEPTED_DONE_ACTOR && t[3])) continue;
      const next = [...evs, ["2099-01-01T00:00:00.000Z", "quarantined", null, null]];
      d.records.events = { ...events, [task]: next };
      mutated = task;
      break;
    }
    if (!mutated) push("censoring-unclassified", false, "no never-delivered ready task to attach an unknown state to");
    else {
      const v = reDerivationViolations(d);
      push("censoring-unclassified", v.some((x) => /unclassified/.test(x)), `mutated task=${mutated}, violations=${v.length} (${v.find((x) => /unclassified/.test(x)) ?? "-"})`);
    }
  }

  // 11. a write call outside the single writer is rejected.
  {
    const sample = `${sourceText}\nfunction leak() { fs.appendFileSync(".quay/task-status-events.jsonl", "x"); }\n`;
    const base = readOnlyViolations(sourceText, doc);
    const v = readOnlyViolations(sample, doc);
    push("read-only-mutation", base.length === 0 && v.some((x) => /outside the single writeArtifact site/.test(x)), `baseline=${base.length}, mutated=${v.length} (${v[0] ?? "-"})`);
  }

  // 12. a moved changed-line boundary is rejected (the declared domain must be the code's domain,
  //     and the bucket function must still answer the boundary probes correctly).
  {
    const base = bucketDomainViolations(doc);
    const d = clone();
    d.contract.strata.changedLineBuckets.bounds = CHANGED_LINE_BOUNDS.map((x, i) => (i === 0 ? x + 10 : x));
    const v = bucketDomainViolations(d);
    push("bucket-boundary", base.length === 0 && v.some((x) => /bounds/.test(x)), `baseline=${base.length}, mutated=${v.length} (${v[0] ?? "-"})`);
  }

  // 13. append-only growth in the live carrier is `extended`, NEVER `diverged` (the defect this arm
  //     exists for: a live `n` that grew was read as a violation).
  // 14. a tampered frozen record (or committed reading) is still `diverged` — the fix must not have
  //     widened "reproduced" into "anything goes".
  // 15. a frozen record missing from the live carrier is `not-evaluated`, never a pass.
  {
    const frozen = doc.records?.events ?? {};
    const base = classifyLive(doc, frozen);
    const grown = growthStream(frozen);
    const g = classifyLive(doc, grown);
    push(
      "live-append-only-growth",
      base.state === "reproduced" && g.state === "extended" && g.missing === 0 && g.added === 2 && g.live?.n === (base.live?.n ?? 0) + 1,
      `baseline=${base.state} (n=${base.live?.n}), grown=${g.state} (n=${g.live?.n}) missing=${g.missing} added=${g.added} diverged=${g.state === "diverged"}`,
    );
  }
  {
    const frozen = doc.records?.events ?? {};
    // (a) tamper one FROZEN RECORD: its accepted done actor leaves the cohort.
    const tampered = JSON.parse(JSON.stringify(frozen));
    let tamperedTask = null;
    for (const task of Object.keys(tampered)) {
      const evs = tampered[task];
      const idxs = evs.map((t, i) => (isAcceptedDone(t) ? i : -1)).filter((i) => i >= 0);
      if (idxs.length !== 1) continue;
      tampered[task] = evs.map((t, i) => (i === idxs[0] ? [t[0], t[1], "mcp", t[3]] : t));
      tamperedTask = task;
      break;
    }
    const rec = tamperedTask ? classifyLive({ ...doc, records: { ...doc.records, events: tampered } }, frozen) : { state: "arm-not-constructed", missing: 0, added: 0 };
    // (b) tamper the COMMITTED READING: the frozen store no longer re-derives it.
    const readingTampered = classifyLive(
      { ...doc, readings: { ...doc.readings, deliveredLatency: { ...doc.readings.deliveredLatency, primary: { ...doc.readings.deliveredLatency.primary, value: (doc.readings.deliveredLatency.primary.value ?? 0) + 1000 } } } },
      frozen,
    );
    push(
      "live-frozen-tamper",
      rec.state === "diverged" && readingTampered.state === "diverged",
      `record-tamper(task=${tamperedTask ?? "-"})=${rec.state} missing=${rec.missing}; reading-tamper=${readingTampered.state}`,
    );
  }
  {
    const frozen = doc.records?.events ?? {};
    const firstTask = Object.keys(frozen).sort().find((t) => frozen[t].length > 1) ?? Object.keys(frozen).sort()[0];
    const truncated = firstTask ? { ...frozen, [firstTask]: frozen[firstTask].slice(1) } : frozen;
    const r = firstTask ? classifyLive(doc, truncated) : { state: "arm-not-constructed", missing: 0, added: 0 };
    push(
      "live-retention-missing",
      r.state === "not-evaluated" && r.missing === 1,
      `dropped 1 frozen record of task=${firstTask ?? "-"}: state=${r.state} missing=${r.missing} added=${r.added}`,
    );
  }

  return arms;
}

// ── live re-derivation (opt-in, never auto-detected) ─────────────────────────────────────────
function snapshotKey(events) {
  const parts = [];
  for (const task of Object.keys(events).sort()) for (const t of events[task]) parts.push(`${task}|${t.join("|")}`);
  parts.sort();
  return sha256(parts.join("\n"));
}

/** Do two `deliveredLatency` readings carry the same n / primary / diagnostics values? */
function sameLatency(a, b) {
  const dv = (r) => (Array.isArray(r?.diagnostics) ? r.diagnostics.map((d) => d?.value ?? null) : []);
  const av = dv(a);
  const bv = dv(b);
  return (
    (a?.n ?? null) === (b?.n ?? null) &&
    (a?.primary?.value ?? null) === (b?.primary?.value ?? null) &&
    av.length === bv.length &&
    av.every((v, i) => v === bv[i])
  );
}

/**
 * PURE live classification — the injectable seam. `liveEvents` is the already-projected per-task
 * tuple stream (exactly what `buildEventStream(...).events` returns), so both `liveComparison`
 * (reading a real carrier) and the negative arms (building streams in memory) go through this one
 * verdict function, and no arm has to write a temp `.quay/` file.
 *
 * The verdict is decided by the FROZEN records, not by the live numbers: append-only growth changes
 * `n` and every quantile, so comparing the live reading to the committed one (what this function
 * used to do) reports normal growth as a violation. What must still hold is that the frozen event
 * stream itself re-derives the committed reading:
 *
 *   frozen store ⇒ re-derive ⇒ ≠ committed reading        ⇒ `diverged`  (a record or the reading moved)
 *   frozen record absent from the live carrier            ⇒ `not-evaluated` (retention is an absence)
 *   frozen store reproduces, live holds extra records     ⇒ `extended`  (append-only growth)
 *   frozen store reproduces, live holds the same records  ⇒ `reproduced`
 *
 * The divergence check runs FIRST on purpose: a tampered frozen tuple is also absent from the live
 * carrier, and reading that as retention would launder a tamper into an absence (hard rule 3b).
 */
export function classifyLive(doc, liveEvents) {
  const frozen = doc?.records?.events ?? {};
  const live = liveEvents ?? {};
  const missing = [];
  const added = [];
  for (const task of Object.keys(frozen)) {
    const liveTuples = new Set((live[task] ?? []).map((t) => t.join("|")));
    for (const t of frozen[task]) if (!liveTuples.has(t.join("|"))) missing.push(`${task}|${t.join("|")}`);
  }
  for (const task of Object.keys(live)) {
    const frozenTuples = new Set((frozen[task] ?? []).map((t) => t.join("|")));
    for (const t of live[task]) if (!frozenTuples.has(t.join("|"))) added.push(`${task}|${t.join("|")}`);
  }
  const frozenLat = doc?.readings?.deliveredLatency;
  const frozenDerived = deriveReport({ ...(doc?.records ?? {}), events: frozen }).readings.deliveredLatency;
  const liveDerived = deriveReport({ ...(doc?.records ?? {}), events: live }).readings.deliveredLatency;
  if (!sameLatency(frozenDerived, frozenLat)) {
    return {
      state: "diverged",
      cause: `the frozen event stream re-derives n=${frozenDerived.n}/p50=${JSON.stringify(frozenDerived.primary?.value)} but the artifact commits n=${JSON.stringify(frozenLat?.n)}/p50=${JSON.stringify(frozenLat?.primary?.value)} — a frozen record or the reading no longer reproduces (growth is not an explanation for a changed frozen reading)`,
      missing: missing.length,
      added: added.length,
      live: liveDerived,
    };
  }
  if (missing.length) {
    return {
      state: "not-evaluated",
      cause: `retention-truncated: ${missing.length} frozen record(s) are no longer present in the live carrier (rotation or rewrite) — the snapshot cannot be re-extracted, and an absence is not a pass`,
      missing: missing.length,
      added: added.length,
      live: liveDerived,
    };
  }
  return {
    state: added.length ? "extended" : "reproduced",
    cause: added.length
      ? `append-only growth: ${added.length} new record(s) appeared after the snapshot; every frozen record is still present and still re-derives the committed reading, which stays the snapshot of ${doc.generatedAt} and is not rewritten`
      : "the live carrier holds the frozen records and re-derives the committed reading exactly",
    missing: 0,
    added: added.length,
    live: liveDerived,
  };
}

export function liveComparison(doc, liveRoot) {
  if (!liveRoot) {
    return { state: "not-evaluated", cause: "no --live-root given: the live carrier was not re-extracted, so the live arm is absent and is not folded into the pass" };
  }
  const rows = readJsonl(path.join(liveRoot, CARRIERS.events));
  if (!rows) return { state: "not-evaluated", cause: `${CARRIERS.events} unreadable under ${liveRoot} — an absent carrier is not a pass` };
  let rawSha = null;
  try {
    rawSha = sha256(fs.readFileSync(path.join(liveRoot, CARRIERS.events)));
  } catch {
    rawSha = null;
  }
  const rawSha256Match = rawSha !== null && rawSha === doc.sources?.events?.rawSha256;
  return { ...classifyLive(doc, buildEventStream(rows).events), rawSha256Match };
}

// ── check: committed artifact → re-derive → invariants → arms ────────────────────────────────
export function check(root, { liveRoot = null, sourceText = null } = {}) {
  const artifactPath = path.join(root, ARTIFACT_REL);
  const doc = readJson(artifactPath);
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
  violations.push(...contractViolations(doc));
  violations.push(...forbiddenDesignViolations(doc));
  violations.push(...covariateIsolationViolations(doc));
  violations.push(...thresholdViolations(doc));
  violations.push(...bucketDomainViolations(doc));
  violations.push(...readOnlyViolations(src, doc));
  violations.push(...reDerivationViolations(doc));

  // provenance: the sources block must name real carriers and match the frozen records
  const sources = doc.sources ?? {};
  for (const [id, need] of Object.entries({ events: CARRIERS.events })) {
    if (!sources[id]) violations.push(`sources.${id} is missing — the carrier must be named`);
    else if (sources[id].path !== need) violations.push(`sources.${id}.path is ${JSON.stringify(sources[id].path)}, expected "${need}"`);
  }
  if (sources.events) {
    const recs = doc.records?.events ?? {};
    const flat = [];
    for (const task of Object.keys(recs).sort()) for (const t of recs[task]) flat.push(`${task}|${t.join("|")}`);
    flat.sort();
    if (sources.events.recordCount !== flat.length) {
      violations.push(`sources.events.recordCount = ${sources.events.recordCount} but the frozen stream holds ${flat.length} record(s)`);
    }
    if (sources.events.sha256 !== snapshotKey(recs)) {
      violations.push("sources.events.sha256 does not match the frozen event stream — the readings no longer trace to the stated extraction");
    }
  }

  // a positive real-carrier reading is required (AC1)
  const lat = doc.readings?.deliveredLatency;
  if (!(lat && typeof lat.n === "number" && lat.n >= 1 && typeof lat.primary?.value === "number" && lat.primary.value > 0)) {
    violations.push(`no positive real-carrier reading: n=${JSON.stringify(lat?.n)} p50=${JSON.stringify(lat?.primary?.value)} — the report must carry at least one measured accepted delivery`);
  }

  const arms = negativeArms(doc, src);
  for (const a of arms) if (!a.ok) violations.push(`NEGATIVE-ARM-FAILED ${a.name}: ${a.detail}`);

  const live = liveComparison(doc, liveRoot);
  if (live.state === "diverged") violations.push(`LIVE-DIVERGED: ${live.cause}`);

  return { code: violations.length ? 1 : 0, evaluated: true, reason: null, violations, arms, live };
}

// ── measure: live carriers → frozen artifact ────────────────────────────────────────────────
function makeGit(cwd) {
  return (args) => {
    try {
      return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });
    } catch {
      return null;
    }
  };
}

function median(xs) {
  const v = xs.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2);
}

export function measure({ liveRoot, root }) {
  const q = (rel) => path.join(liveRoot, rel);
  const eventRows = readJsonl(q(CARRIERS.events));
  if (!eventRows) throw new Error(`${CARRIERS.events} unreadable under ${liveRoot}`);
  const { events, skippedRows } = buildEventStream(eventRows);
  const initial = deriveCohort(events);
  const git = makeGit(liveRoot);
  const facts = buildStratumFacts({
    deliveries: initial.deliveries,
    tasksDir: path.join(liveRoot, TASKS_DIR_REL),
    fanInRows: readJsonl(q(CARRIERS.fanIn)) ?? [],
    verificationRows: readJsonl(q(CARRIERS.verification)) ?? [],
    git: (args) => {
      const out = git(args);
      return out === null ? null : out;
    },
  });

  // covariates (context only)
  const arrivalDays = {};
  for (const task of Object.keys(events)) {
    for (const t of events[task]) {
      if (t[1] !== "ready") continue;
      const d = dayOf(t[0]);
      if (!d) continue;
      arrivalDays[d] = (arrivalDays[d] ?? 0) + 1;
    }
  }
  const poolRows = readJsonl(q(CARRIERS.pool)) ?? [];
  const poolByDay = {};
  for (const row of poolRows) {
    const d = dayOf(row.ts);
    if (!d || typeof row.pool !== "number") continue;
    if (!poolByDay[d]) poolByDay[d] = [];
    poolByDay[d].push(row.pool);
  }
  const poolDays = {};
  for (const d of Object.keys(poolByDay).sort()) {
    poolDays[d] = { n: poolByDay[d].length, median: median(poolByDay[d]), max: Math.max(...poolByDay[d]) };
  }

  const frozenTuples = [];
  for (const task of Object.keys(events).sort()) for (const t of events[task]) frozenTuples.push(`${task}|${t.join("|")}`);
  frozenTuples.sort();

  const times = [];
  for (const task of Object.keys(events)) for (const t of events[task]) times.push(t[0]);
  times.sort();

  const rawCarrier = fs.readFileSync(q(CARRIERS.events));

  const records = {
    events,
    strata: {
      touches: facts.touches,
      changedLines: facts.changedLines,
      testTier: facts.testTier,
    },
    covariates: {
      readyArrivalsPerDay: {
        role: "covariate",
        usedInPrimary: false,
        unit: "to=ready events per UTC day",
        days: arrivalDays,
        coverage: { days: Object.keys(arrivalDays).length },
      },
      poolDepthPerDay: {
        role: "covariate",
        usedInPrimary: false,
        unit: "median worker-round `pool` per UTC day",
        days: poolDays,
        coverage: { days: Object.keys(poolDays).length, absentDaysAreNotZero: true },
      },
    },
  };

  const report = deriveReport(records);

  const days = times.length ? (parseTs(times[times.length - 1]) - parseTs(times[0])) / DAY_MS : null;
  const doc = {
    schema: SCHEMA,
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    generatedBy: `${SCRIPT_REL} --measure --live-root ${liveRoot}`,
    task: "gap-goal925-typical-delivery-measurement-contract",
    goalAc: "AC-1028",
    goal: "GOAL-925",
    window: {
      start: times[0] ?? null,
      end: times[times.length - 1] ?? null,
      days: days === null ? null : round(days, 6),
      timezone: "UTC",
      utc8: { start: times.length ? utc8(times[0]) : null, end: times.length ? utc8(times[times.length - 1]) : null },
      why:
        "the window is the FULL observed span of the event carrier: no head or tail is truncated, so no delivery is excluded by a window choice made after the data was seen",
    },
    contract: CONTRACT,
    sources: {
      events: {
        path: CARRIERS.events,
        selection:
          "every task-status-event row with a task id, a `to` state and an instant, EXCEPT creation rows (from=null, to=todo); projected to one tuple per transition [timestamp, to, actor(only on done), commit(only on done)]",
        recordCount: frozenTuples.length,
        rowsRead: eventRows.length,
        skippedRows,
        firstRecordAt: times[0] ?? null,
        lastRecordAt: times[times.length - 1] ?? null,
        sha256: snapshotKey(events),
        rawSha256: sha256(rawCarrier),
        rawBytes: rawCarrier.length,
        why: "the lifecycle carrier is the ONLY authoritative record of the ready entry and the accepted done-flip; the worker/fan-in carriers record attempts, not status",
      },
      fanIn: {
        path: CARRIERS.fanIn,
        selection: "candidate-landed / validated-candidate rows carrying baseSha and candidateSha, latest per task",
        recordCount: (readJsonl(q(CARRIERS.fanIn)) ?? []).length,
        why: "the landed candidate's own diff is the only carrier-side record of how much code a delivery changed",
      },
      verification: {
        path: CARRIERS.verification,
        selection: "rounds carrying taskId and buckets, latest per task",
        recordCount: (readJsonl(q(CARRIERS.verification)) ?? []).length,
        why: "the suite bucket composition of a task's verification round is the only carrier-side record of its test tier",
      },
      pool: {
        path: CARRIERS.pool,
        selection: "worker-round rows carrying `pool`, grouped by UTC day (median/max)",
        recordCount: poolRows.length,
        why: "pool depth is the supply context for the reading; it is a covariate and is never reported as a delivery duration",
      },
    },
    records,
    readings: report.readings,
    cohort: {
      definition: CONTRACT.cohort.definition,
      summary: report.cohort.summary,
      unjoinable: report.cohort.unjoinable,
      exclusions: {
        doneNotAccepted: report.cohort.exclusions.doneNotAccepted.length,
        acceptedWithoutCommit: report.cohort.exclusions.acceptedWithoutCommit.length,
        doneNotAcceptedSample: report.cohort.exclusions.doneNotAccepted.slice(0, 10),
        acceptedWithoutCommitSample: report.cohort.exclusions.acceptedWithoutCommit.slice(0, 10),
      },
      censoring: report.cohort.censoring.counts,
      censoringDetail: Object.fromEntries(
        Object.entries(report.cohort.censoring.buckets).map(([k, rows]) => [k, rows.map((r) => r.task)]),
      ),
      // Columnar on purpose: 900+ rows of named fields would treble the artifact for no reading.
      deliveryColumns: ["task", "startAt", "endAt", "durationMs", "readyReentries", "retreats", "retreatMs", "commit"],
      deliveries: report.cohort.deliveries.map((d) => [d.task, d.startAt, d.endAt, d.durationMs, d.readyReentries, d.retreats, d.retreatMs, d.commit]),
    },
    strata: report.strata,
    covariates: report.covariates,
    notEvaluated: report.notEvaluated,
    stratumCaveats: {
      changedLines: facts.changedCauses,
    },
  };
  return doc;
}

// ── artifact writer: the ONE write site this script owns ─────────────────────────────────────
function writeArtifact(file, doc) {
  fs.writeFileSync(file, `${JSON.stringify(doc, null, 1)}\n`, "utf8");
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────
function repoRootFromScript() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
}

function flagValue(argv, name) {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  const v = argv[i + 1];
  if (v === undefined || v.startsWith("--")) return undefined;
  return v;
}

const USAGE = [
  "usage: goal925-measurement-contract.mjs --check [--root <repo>] [--live-root <workspace>] [--json]",
  "       goal925-measurement-contract.mjs --selfcheck [--root <repo>] [--json]",
  "       goal925-measurement-contract.mjs --measure --live-root <workspace> [--root <repo>] [--out <path>]",
].join("\n");

function main(argv) {
  const json = argv.includes("--json");
  const root = flagValue(argv, "--root") ?? repoRootFromScript();
  const liveRoot = flagValue(argv, "--live-root") ?? null;

  if (argv.includes("--measure")) {
    if (!liveRoot) {
      console.error("--measure requires --live-root <workspace> (the checkout that holds .quay/ and tasks/)");
      return 3;
    }
    const out = flagValue(argv, "--out") ?? path.join(root, ARTIFACT_REL);
    let doc;
    try {
      doc = measure({ liveRoot: path.resolve(liveRoot), root: path.resolve(root) });
    } catch (e) {
      console.error(`NOT-EVALUATED: ${e && e.message ? e.message : e}`);
      return 3;
    }
    writeArtifact(out, doc);
    const lat = doc.readings.deliveredLatency;
    console.log(
      JSON.stringify({
        wrote: out,
        n: lat.n,
        p50Ms: lat.primary.value,
        p90Ms: lat.diagnostics[0].value,
        p95Ms: lat.diagnostics[1].value,
        unjoinable: doc.cohort.summary.unjoinableDeliveries,
        censoring: doc.cohort.censoring,
        events: doc.sources.events.recordCount,
      }),
    );
    return 0;
  }

  if (argv.includes("--selfcheck")) {
    const doc = readJson(path.join(root, ARTIFACT_REL));
    if (!doc) {
      console.error(`NOT-EVALUATED: ${ARTIFACT_REL} unreadable — an absent artifact is not a pass`);
      return 3;
    }
    const src = fs.readFileSync(path.join(root, SCRIPT_REL), "utf8");
    const arms = negativeArms(doc, src);
    const ok = arms.length > 0 && arms.every((a) => a.ok);
    if (json) console.log(JSON.stringify({ ok, arms }, null, 1));
    else if (!ok) for (const a of arms) if (!a.ok) console.error(`NEGATIVE-ARM-FAILED ${a.name}: ${a.detail}`);
    else console.log(JSON.stringify({ negativeArms: arms.length, ok: true }));
    return ok ? 0 : 1;
  }

  if (!argv.includes("--check")) {
    console.error(USAGE);
    return 1;
  }

  const result = check(path.resolve(root), { liveRoot: liveRoot ? path.resolve(liveRoot) : null });
  if (result.code === 3) {
    if (json) console.log(JSON.stringify({ ok: false, evaluated: false, reason: result.reason }));
    else console.error(`NOT-EVALUATED: ${result.reason}`);
    return 3;
  }
  if (json) {
    console.log(JSON.stringify({
      ok: result.code === 0,
      evaluated: true,
      violations: result.violations,
      arms: result.arms,
      live: result.live,
    }, null, 1));
  } else if (result.violations.length) {
    for (const v of result.violations) console.error(`VIOLATION: ${v}`);
  } else {
    const doc = readJson(path.join(root, ARTIFACT_REL));
    const lat = doc.readings.deliveredLatency;
    console.log(JSON.stringify({
      ok: true,
      artifact: ARTIFACT_REL,
      n: lat.n,
      p50Ms: lat.primary.value,
      p90Ms: lat.diagnostics[0].value,
      p95Ms: lat.diagnostics[1].value,
      cohortDeliveries: doc.cohort.summary.cohortDeliveries,
      unjoinable: doc.cohort.summary.unjoinableDeliveries,
      censoring: doc.cohort.summary.censoring,
      strata: Object.fromEntries(Object.entries(doc.strata).map(([k, s]) => [k, { state: s.state, available: s.coverage.available, cohort: s.coverage.cohort }])),
      negativeArms: result.arms.length,
      live: result.live.state,
      liveMissing: result.live.missing ?? null,
      liveAdded: result.live.added ?? null,
      liveCause: result.live.cause,
    }, null, 1));
  }
  return result.code;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (e) {
    console.error(`NOT-EVALUATED: ${e && e.stack ? e.stack : e}`);
    process.exit(3);
  }
}
