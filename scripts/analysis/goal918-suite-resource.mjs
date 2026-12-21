#!/usr/bin/env node
// GOAL-918 / T4 — SUITE RESOURCE PROFILE (read-only instrument).
//
// ── WHAT IT ANSWERS ──────────────────────────────────────────────────────────────────────────────
// AC-964 (suite shard A/B) and AC-965 (fleet concurrency scan) produced readings that are routinely
// read as if they described ONE quantity. They do not. Three different concurrency layers are
// measured by three different carriers at three different scopes:
//
//   1. suiteInternal  — lanes INSIDE one suite round (suite-scheduler), scope = the round's own cgroup
//   2. crossSuite     — suite RUNNERS alive at the same time on the host, scope = the host
//   3. multiLevel     — project roots / worker processes / LLM sessions, scope = the host
//
// This profile separates them, states n / unit / denominator for every reading, and re-checks the two
// upstream readings against their own artifacts — it does NOT run a new A/B, does not change a
// threshold, does not start a worker, and does not raise load (the task's DO-NOT list).
//
// ── 口径 (definitions, fixed BEFORE any number is read) ─────────────────────────────────────────
// * Windows are half-open [start, end) in UTC and recorded verbatim; every window is also rendered as
//   UTC+8 (`utc8`) as a pure +08:00 render, never a second reading.
// * `wall` — the round record's `durationMs`, in SECONDS. Denominator: one suite round.
// * `cpuSeconds` — the round's systemd `Consumed <T> CPU time` (`cpu_time_s`, kernel-accumulated),
//   in CPU-seconds. Denominator: one round. `effectiveParallelism = cpu_time_s / (durationMs/1000)`
//   = the average number of cores actually driven (not the lane count).
// * `ioPsi` / `cpuPsi` — the round's OWN cgroup PSI, from `phases[].psi_io_total` /
//   `psi_cpu_total` (microseconds of some-stall, differenced at phase boundaries) divided by the
//   phase wall time, in PERCENT OF ROUND WALL. ⛔ This is the suite's cgroup, NOT the host: it is
//   never compared with \`/proc/pressure\` host readings without saying so.
// * `hostCpuPsiAtAdmission` — the resource-gate host reading taken BEFORE the suite started
//   (`resourceGate.cpu_stall_avg10`, percent). A DIFFERENT scope from ioPsi/cpuPsi above.
// * memory — the usable reading is the cgroup's `memory.peak` from `suite-memory-evidence-<runId>.json`
//   (kernel cgroup v2), in MB, denominator one round. `verification-round.mem_peak_mb` (systemd
//   journal `Consumed … memory peak`) is recorded as NOT-EVALUATED for this window: it reads 26–42 MB
//   while the same rounds' cgroup peak is 2,785–5,608 MB and a single per-file peak alone exceeds it
//   (see `layers.suiteInternal.memoryRoundField`). Per-file `memPeakKb` is recorded as a PROXY with
//   the documented ~7× undercount (esbuild grandchild RSS vs the file's sampler).
// * `oomCgroup` — rounds whose own cgroup reported `oom_kill` > 0 (both the round field and the
//   memory-evidence `eventsDelta.oomKill`). Denominator: rounds with a cgroup reading.
//   `oomHost` — host-level OOM inside the window: NOT-EVALUATED (no in-window host OOM carrier; the
//   only host OOM readings in the repo are AC-965's 66-minute window, recorded separately, never
//   folded in here).
// * `passRate` — Σ pass / Σ tests over the window's rounds; `flake` — files whose per-file verdict is
//   not constant across rounds / distinct files executed; `infraAbort` — rounds whose `reason` is
//   `aborted` or `infra-error` (the round record's OWN vocabulary), reported with the whole observed
//   vocabulary, not as a boolean; `completion` — rounds with completeness=complete / rounds.
// * `concurrentSuitesRunning` — the round record's DIRECT reading (live `full-suite-runner`
//   processes on the host at round start; gap-verification-round-observability-holes AC3), NOT the
//   lock-slot probe. `concurrentSuiteSlots` — the configured slot count S (QUAY_MAX_CONCURRENT_SUITES).
// * `crossProjectOverlap` — the fraction of a round's wall time during which ≥1 suite round from a
//   DIFFERENT project root was in flight, computed by interval sweep over the round records. It is an
//   INFERENCE from round intervals (start + duration), not a sampled concurrency reading; projects are
//   deduped by carrier sha256 (a copied `.quay` is not a second project) and stratified by nproc.
// * quantiles — NEAREST RANK, no interpolation: the ⌈p·n⌉-th smallest value. P95 at n=5 is therefore
//   the maximum; that is stated wherever it happens rather than dressed up as an estimate.
//
// ── WHAT THE NEGATIVE ARM CAN AND CANNOT CATCH ──────────────────────────────────────────────────
// `--check` reds when: the artifact loses a layer, a metric, a unit, an n/denominator or a source;
// a measured metric has n=0; a not-evaluated metric has no reason; a metric's coverage block is
// partial without a reason; the AC-964 raw arrays / P50 / P95 / means / concurrency composition or the
// P50/P95 improvement disagree with `suite-parallel-ab.json` OR with the numbers quoted in AC-964's
// task body; the small-sample flags contradict n=5; the AC-965 window / level count / steady coverage
// / accepted-per-level / perHour / layer-completeness / all-unsafe verdict disagree with
// `fleet-concurrency-scan.json`; AC-965's "throughput NOT inferable" marker (both languages) is
// missing or contradicted; a finding is presented as anything but a hypothesis; a finding lacks n,
// unit or limits; the UTC+8 render is not UTC+08:00; the recorded round/green/red counts or the
// pass+fail=tests arithmetic no longer hold; the memory contradiction stops being one.
// It CANNOT catch a fabricated carrier reading that is internally consistent — the carriers are not
// in-repo state. That is why `--check --carriers <dir>` re-runs the measurement and diffs it.
//
// ── USAGE ──────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal918-suite-resource.mjs --check [--json]
//       Validate the checked-in artifact + every cross-artifact reading. 0 = pass on what is
//       checkable (carrier re-reads reported NOT-EVALUATED, never folded into the pass);
//       1 = violation(s), named; 3 = artifact/source unreadable (not evaluated).
//   node scripts/analysis/goal918-suite-resource.mjs --check --carriers /data/home/yale/work
//       Also re-run the whole measurement from the live carriers and diff every scalar.
//   node scripts/analysis/goal918-suite-resource.mjs --rebuild --carriers /data/home/yale/work \
//       [--workspace quay] [--out docs/analysis/goal918-suite-resource.json]
//       Regenerate the artifact. The carriers root is a HOST directory containing project roots
//       (`<carriers>/<project>/.quay/…`); a task worktree's `.quay` is a partial snapshot and is
//       refused as a carriers root (it would fake zeros).
//
// ⛔ STRUCTURAL SANDBOX: reads carriers and artifacts; the only write is the artifact under
//    `--rebuild`. No config, no driver control file, no threshold, no worker, no experiment.

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

export const SCHEMA = "quay.goal918-suite-resource";
export const SCHEMA_VERSION = 1;
export const ARTIFACT_REL = "docs/analysis/goal918-suite-resource.json";
export const AC964_ARTIFACT_REL = "docs/analysis/suite-parallel-ab.json";
export const AC965_ARTIFACT_REL = "docs/analysis/fleet-concurrency-scan.json";
export const WORKER_ROUND_REL = ".quay/worker-round.jsonl";
export const VERIFICATION_ROUND_REL = ".quay/verification-round.jsonl";
export const QUALITY_ROUND_REL = ".quay/quality-round.jsonl";
export const SUITE_TEE_LOG_REL = ".quay/full-suite.log";
export const MEMORY_EVIDENCE_PREFIX = "suite-memory-evidence-";
const HOUR_MS = 3600 * 1000;

/** The closed 72h window this profile measures. A literal on purpose: recomputing it from live
 *  carriers would move the window whenever a carrier grows, and an artifact whose window moves is
 *  not re-checkable. */
export const MEASURED_WINDOW = {
  start: "2026-12-17T00:00:00.000Z",
  end: "2026-12-20T00:00:00.000Z",
  hours: 72,
  why:
    "the quay verification-round carrier spans 2026-12-16T20:02Z..2026-12-20T09:29Z; this closed 72h window sits inside that span and contains complete rounds for every project measured (quay 60, claudecodeui 209, pitlane 46, meta-cc 9, plantuml-js 6, before dedupe/stratum filters), so all layers are measured on the SAME window",
};

/** The layers, in the order the artifact renders them. `scope` is the carrier's scope, not a label. */
export const LAYERS = ["suiteInternal", "crossSuite", "multiLevel"];

/** Every metric the artifact must carry per layer, with the unit the checker enforces. */
export const REQUIRED_METRICS = {
  suiteInternal: {
    wall: "s",
    cpuSeconds: "CPU-s",
    effectiveParallelism: "cores",
    ioPsi: "% of round wall",
    cpuPsi: "% of round wall",
    memoryCgroupPeak: "MB",
    memoryPerFilePeak: "MB",
    memoryRoundField: "MB",
    oomCgroup: "rounds with oom_kill>0",
    oomHost: "OOM kills (host, windowed)",
    passRate: "fraction",
    flakeFileRounds: "file-rounds",
    infraAbort: "rounds",
    completion: "rounds",
  },
  crossSuite: {
    concurrentSuitesRunning: "runner processes",
    suiteSlots: "slots",
    wallByConcurrency: "s",
    crossProjectOverlap: "fraction of round wall",
    hostCpuPsiAtAdmission: "% (host, PSI some avg10)",
    hostMemAvailableAtAdmission: "MB",
    hostProcessCountAtAdmission: "node processes",
    swapUsedAtAdmission: "MB",
  },
  multiLevel: {
    projectRoots: "project roots",
    workerInFlight: "worker tasks in flight",
    llmConcurrency: "concurrent LLM sessions/subagents",
  },
};

/** The values AC-964's task body quotes (ms). Checked against BOTH the artifact and the source. */
export const AC964_TASK_BODY = {
  wallMs: {
    A: [279802, 421873, 411886, 774887, 757331],
    B: [313281, 317502, 323684, 689327, 686654],
  },
  p50_ms: { A: 421873, B: 323684 },
  p95_ms: { A: 774887, B: 689327 },
};

/** AC-965's task body / artifact reading: 3 controlled test levels, ~20 min steady each. The nominal
 *  steady length is 1,200,000 ms; the source's own `partial` flag is the completeness judgment (its
 *  measured coverage can differ from the nominal by one sampling interval, and the difference is
 *  recorded rather than rounded away). */
export const AC965_EXPECTED = {
  levels: 3,
  steadyMsNominal: 1_200_000,
  windowSecondsMax: 4_000,
  controlledLayers: ["test"],
  uncontrolledLayers: ["project", "worker", "subagent", "tool"],
};

// ── utilities ──────────────────────────────────────────────────────────────────────────────────

/** Nearest-rank quantile (no interpolation). p ∈ (0,1]. Null on an empty series. */
export function nearestRank(values, p) {
  const a = values.filter((v) => typeof v === "number" && Number.isFinite(v)).slice().sort((x, y) => x - y);
  if (a.length === 0) return null;
  const k = Math.max(1, Math.ceil(p * a.length));
  return a[k - 1];
}

export function dist(values, unit) {
  const a = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  if (a.length === 0) return { n: 0, unit, min: null, p50: null, p95: null, max: null, mean: null, sum: null };
  const sum = a.reduce((s, v) => s + v, 0);
  return {
    n: a.length,
    unit,
    min: round(Math.min(...a)),
    p50: round(nearestRank(a, 0.5)),
    p95: round(nearestRank(a, 0.95)),
    max: round(Math.max(...a)),
    mean: round(sum / a.length),
    sum: round(sum),
  };
}

export function round(v, dp = 3) {
  if (typeof v !== "number" || !Number.isFinite(v)) return v;
  return Number(v.toFixed(dp));
}

export function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

export function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** Parse a JSONL carrier without hiding damage: `malformed` is a COUNT, never silently dropped. */
export function readJsonl(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return null;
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
  return { rows, malformed, sha256: sha256(Buffer.from(text)) };
}

export function utc8(iso) {
  return new Date(Date.parse(iso) + 8 * HOUR_MS).toISOString();
}

export function parseIso(iso) {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

function windowCheck(startIso, endIso) {
  const s = parseIso(startIso);
  const e = parseIso(endIso);
  return { startMs: s, endMs: e, hours: s !== null && e !== null ? round((e - s) / HOUR_MS, 6) : null };
}

function inWindow(iso, startIso, endIso) {
  if (typeof iso !== "string") return false;
  const t = parseIso(iso);
  return t !== null && t >= parseIso(startIso) && t < parseIso(endIso);
}

function metric(value, { unit, n, denominator, source, state = "measured", reason = null, coverage = null }) {
  return {
    state,
    unit,
    n,
    denominator: denominator ?? null,
    value,
    source,
    ...(reason ? { reason } : {}),
    ...(coverage ? { coverage } : {}),
  };
}

function notEvaluated(unit, reason, source, n = 0, value = null) {
  return metric(value, { unit, n, denominator: null, source, state: "not-evaluated", reason });
}

// ── carrier discovery ─────────────────────────────────────────────────────────────────────────

/**
 * Scan a HOST directory of project roots. A root is a directory (not dot-prefixed) carrying
 * `.quay/verification-round.jsonl`. Roots are deduped by the carrier's sha256: a copied `.quay`
 * (the env-free/voice-capture fixtures replicate claudecodeui's carrier 24×) is ONE project, and
 * counting the copies would inflate project-level concurrency 25×.
 */
export function scanCarriers(carriersRoot) {
  let entries;
  try {
    entries = fs.readdirSync(carriersRoot, { withFileTypes: true });
  } catch (e) {
    throw notEvaluatedError(`cannot read carriers root ${carriersRoot}: ${e.message}`);
  }
  const roots = [];
  for (const ent of entries) {
    if (!ent.isDirectory() || ent.name.startsWith(".")) continue;
    const dir = path.join(carriersRoot, ent.name);
    const carrier = path.join(dir, VERIFICATION_ROUND_REL);
    if (!fs.existsSync(carrier)) continue;
    const parsed = readJsonl(carrier);
    if (parsed === null) continue;
    roots.push({
      id: ent.name,
      dir,
      carrier,
      sha256: parsed.sha256,
      rows: parsed.rows.length,
      malformed: parsed.malformed,
      duplicateOf: null,
    });
  }
  roots.sort((a, b) => a.id.localeCompare(b.id));
  const byHash = new Map();
  for (const r of roots) {
    const first = byHash.get(r.sha256);
    if (first) {
      r.duplicateOf = first.id;
      first.duplicateCopies = (first.duplicateCopies ?? 0) + 1;
    } else {
      byHash.set(r.sha256, r);
      r.duplicateCopies = 0;
    }
  }
  return roots;
}

function notEvaluatedError(message) {
  const e = new Error(message);
  e.code = "NOT_EVALUATED";
  return e;
}

function quayRoundsInWindow(subject, start, end) {
  const parsed = readJsonl(subject.carrier);
  if (parsed === null) return [];
  return parsed.rows.filter((r) => inWindow(r.startedAt, start, end));
}

function rootRoundsInWindow(root, start, end) {
  const parsed = readJsonl(root.carrier);
  if (parsed === null) return [];
  return parsed.rows.filter((r) => inWindow(r.startedAt, start, end));
}

// ── layer 1: suite-internal ────────────────────────────────────────────────────────────────────

function phasePsi(roundRecord) {
  let cpuUs = 0;
  let ioUs = 0;
  let wallMs = 0;
  for (const p of Object.values(roundRecord.phases ?? {})) {
    if (!p) continue;
    cpuUs += typeof p.psi_cpu_total === "number" ? p.psi_cpu_total : 0;
    ioUs += typeof p.psi_io_total === "number" ? p.psi_io_total : 0;
    wallMs += typeof p.wall_ms === "number" ? p.wall_ms : 0;
  }
  if (wallMs <= 0) return { cpuPct: null, ioPct: null };
  return { cpuPct: (cpuUs / 1000 / wallMs) * 100, ioPct: (ioUs / 1000 / wallMs) * 100 };
}

function buildSuiteInternal(subject, rounds, memEvidence, sources) {
  const wallS = rounds.map((r) => (typeof r.durationMs === "number" ? r.durationMs / 1000 : null));
  const cpuS = rounds.map((r) => r.cpu_time_s);
  const parallelism = rounds
    .map((r) =>
      typeof r.cpu_time_s === "number" && typeof r.durationMs === "number" && r.durationMs > 0
        ? r.cpu_time_s / (r.durationMs / 1000)
        : null,
    )
    .filter((v) => v !== null);
  const psi = rounds.map(phasePsi);
  const ioPsi = psi.map((p) => p.ioPct).filter((v) => v !== null);
  const cpuPsi = psi.map((p) => p.cpuPct).filter((v) => v !== null);

  // cgroup memory: join by runId (exact; a missing join is reported, never zero-filled)
  const memByRun = new Map();
  for (const m of memEvidence.rows) if (m && typeof m.runId === "string") memByRun.set(m.runId, m);
  const joined = rounds.filter((r) => memByRun.has(r.runId)).length;
  const cgroupPeakMb = rounds
    .map((r) => memByRun.get(r.runId)?.memory?.peakBytes)
    .filter((v) => typeof v === "number")
    .map((b) => b / (1024 * 1024));
  const memoryMaxMb = [...new Set(memEvidence.rows.map((m) => m?.memory?.limitBytes).filter((v) => typeof v === "number"))].map(
    (b) => round(b / (1024 * 1024), 3),
  );
  const memPsi = memEvidence.rows
    .map((m) => m?.memoryTelemetry?.psi?.someAvg10Max)
    .filter((v) => typeof v === "number");
  const oomKillCgroup = memEvidence.rows
    .map((m) => m?.memoryTelemetry?.eventsDelta?.oomKill)
    .filter((v) => typeof v === "number");

  // the round field that does NOT cross the middle layers (hard rule 4c)
  const roundMemField = rounds.map((r) => r.mem_peak_mb).filter((v) => typeof v === "number");
  const perFileMemMb = [];
  for (const r of rounds) {
    for (const f of Object.values(r.perFile ?? {})) {
      if (f && typeof f.memPeakKb === "number") perFileMemMb.push(f.memPeakKb / 1024);
    }
  }
  const perFileDist = dist(perFileMemMb, "MB");
  const roundFieldDist = dist(roundMemField, "MB");
  const cgroupDist = dist(cgroupPeakMb, "MB");
  const contradiction =
    roundFieldDist.p50 !== null && cgroupDist.p50 !== null && roundFieldDist.p50 < cgroupDist.p50;

  // pass / flake / infra-abort / completion
  const tests = rounds.reduce((s, r) => s + (r.tests ?? 0), 0);
  const pass = rounds.reduce((s, r) => s + (r.pass ?? 0), 0);
  const fail = rounds.reduce((s, r) => s + (r.fail ?? 0), 0);
  const byFile = new Map();
  let fileRounds = 0;
  for (const r of rounds) {
    for (const f of Object.values(r.perFile ?? {})) {
      if (!f || typeof f.file !== "string") continue;
      fileRounds += 1;
      const cur = byFile.get(f.file) ?? { pass: 0, fail: 0 };
      if (f.passed === true) cur.pass += 1;
      else cur.fail += 1;
      byFile.set(f.file, cur);
    }
  }
  const flaky = [...byFile.entries()].filter(([, v]) => v.pass > 0 && v.fail > 0);
  const failedFileRounds = [...byFile.values()].reduce((s, v) => s + v.fail, 0);
  const reasonVocabulary = {};
  const stateVocabulary = {};
  for (const r of rounds) {
    const reason = String(r.reason);
    reasonVocabulary[reason] = (reasonVocabulary[reason] ?? 0) + 1;
    stateVocabulary[String(r.state)] = (stateVocabulary[String(r.state)] ?? 0) + 1;
  }
  const infraAbortRounds = rounds.filter(
    (r) => r.reason === "aborted" || r.reason === "infra-error" || (r.cancelled ?? 0) > 0 || r.completeness !== "complete",
  );
  const completeRounds = rounds.filter((r) => r.completeness === "complete");
  const plannedEqualsTerminal = rounds.filter((r) => r.plannedFiles === r.terminalFiles).length;
  const laneCounts = rounds.map((r) => r.laneCount).filter((v) => typeof v === "number");
  const phaseLanes = [];
  for (const r of rounds) for (const p of Object.values(r.phases ?? {})) if (typeof p?.lanes === "number") phaseLanes.push(p.lanes);

  sources.push({
    path: `${subject.id}/${VERIFICATION_ROUND_REL}`,
    role: "suite rounds (wall, CPU-seconds, phase PSI, lanes, pass/fail, per-file verdicts)",
    sha256: sha256(fs.readFileSync(subject.carrier)),
    rows: subject.rows.length,
    malformed: subject.malformed,
    rowsInWindow: rounds.length,
  });
  sources.push({
    path: `${subject.id}/.quay/${MEMORY_EVIDENCE_PREFIX}<runId>.json`,
    role: "suite cgroup memory.peak / memory PSI / oom events (one file per round)",
    sha256: null,
    rows: memEvidence.rows.length,
    malformed: memEvidence.malformed,
    rowsInWindow: memEvidence.rows.length,
  });

  return {
    question: "How much wall / CPU / IO / memory does ONE suite round consume, and with how many lanes?",
    scope: "the round's own cgroup (systemd-run --user --scope)",
    workspace: subject.id,
    windowRounds: rounds.length,
    metrics: {
      wall: metric(dist(wallS, "s"), {
        unit: "s",
        n: wallS.filter((v) => v !== null).length,
        denominator: "one suite round (60 rounds whose startedAt falls inside the measured window)",
        source: "verification-round.jsonl#durationMs",
      }),
      cpuSeconds: metric(dist(cpuS, "CPU-s"), {
        unit: "CPU-s",
        n: cpuS.filter((v) => typeof v === "number").length,
        denominator: "one suite round; kernel-accumulated systemd `Consumed … CPU time`",
        source: "verification-round.jsonl#cpu_time_s",
      }),
      effectiveParallelism: metric(dist(parallelism, "cores"), {
        unit: "cores",
        n: parallelism.length,
        denominator: "CPU-seconds ÷ round wall-seconds = average cores actually driven",
        source: "derived: verification-round.jsonl#cpu_time_s / #durationMs",
      }),
      ioPsi: metric(dist(ioPsi, "% of round wall"), {
        unit: "% of round wall",
        n: ioPsi.length,
        denominator: "Σ phases[].psi_io_total (µs) ÷ Σ phases[].wall_ms (ms) — the round cgroup's some-stall share",
        source: "verification-round.jsonl#phases[].psi_io_total",
      }),
      cpuPsi: metric(dist(cpuPsi, "% of round wall"), {
        unit: "% of round wall",
        n: cpuPsi.length,
        denominator: "Σ phases[].psi_cpu_total (µs) ÷ Σ phases[].wall_ms (ms) — the round cgroup's some-stall share",
        source: "verification-round.jsonl#phases[].psi_cpu_total",
      }),
      memoryCgroupPeak: metric(
        {
          peak: cgroupDist,
          memoryLimitMB: memoryMaxMb,
          memoryPsiSomeAvg10Max: dist(memPsi, "%"),
          join: { rounds: rounds.length, joined, missing: rounds.length - joined },
        },
        {
          unit: "MB",
          n: cgroupDist.n,
          denominator: "one suite round's cgroup `memory.peak`; limit = the declared suite: memory_max",
          source: `.quay/${MEMORY_EVIDENCE_PREFIX}<runId>.json#memory.peakBytes (joined by runId ${joined}/${rounds.length})`,
        },
      ),
      memoryPerFilePeak: metric(
        { ...perFileDist, note: "PROXY: a file's sampler peak, not the descendant tree; documented ≈7× undercount for esbuild grandchildren" },
        {
          unit: "MB",
          n: perFileDist.n,
          denominator: "one executed test file in one round (perFile[].memPeakKb)",
          source: "verification-round.jsonl#perFile[].memPeakKb",
        },
      ),
      memoryRoundField: metric(
        {
          ...roundFieldDist,
          whyUnusable:
            "the journal `Consumed … memory peak` reading does not cross the scope→suite layers: it is smaller than a SINGLE per-file peak in the same rounds and ~2 orders of magnitude below the cgroup peak",
          contradiction: {
            roundFieldP50MB: roundFieldDist.p50,
            cgroupPeakP50MB: cgroupDist.p50,
            perFilePeakP50MB: perFileDist.p50,
            cgroupOverRoundField: roundFieldDist.p50 > 0 ? round(cgroupDist.p50 / roundFieldDist.p50, 2) : null,
            holds: contradiction,
          },
        },
        {
          unit: "MB",
          n: roundFieldDist.n,
          denominator: "one suite round (verification-round.mem_peak_mb)",
          source: "verification-round.jsonl#mem_peak_mb",
          state: "not-evaluated",
          reason:
            "the field reads 26–42 MB per round while the same rounds' cgroup memory.peak is 2,785–5,608 MB and per-file peaks alone reach 73 MB (p50) — recorded, but NOT used as the suite's memory",
        },
      ),
      oomCgroup: metric(
        {
          roundsRecorded: rounds.length,
          roundsWithOomKill: rounds.filter((r) => (r.oomKill ?? 0) > 0).length,
          memoryEvidenceRounds: oomKillCgroup.length,
          memoryEvidenceRoundsWithOomKill: oomKillCgroup.filter((v) => v > 0).length,
          observedValues: [...new Set([...rounds.map((r) => r.oomKill), ...oomKillCgroup])].sort((a, b) => a - b),
        },
        {
          unit: "rounds with oom_kill>0",
          n: rounds.length,
          denominator: "one suite round; the round field `oomKill` and the cgroup `eventsDelta.oomKill` agree",
          source: "verification-round.jsonl#oomKill + suite-memory-evidence#memoryTelemetry.eventsDelta.oomKill",
        },
      ),
      oomHost: notEvaluated(
        "OOM kills (host, windowed)",
        "no in-window host OOM carrier exists: /proc/vmstat is a cumulative since-boot counter (not windowable after the fact) and the only host OOM readings are AC-965's 66-minute scan (2026-12-11, outside this window) — recorded in ac965, never folded into this layer",
        "absent in-window (see ac965.recheck.safety)",
      ),
      passRate: metric(
        { tests, pass, fail, rate: tests > 0 ? round(pass / tests, 6) : null, redRounds: rounds.filter((r) => r.state === "red").length, greenRounds: rounds.filter((r) => r.state === "green").length },
        {
          unit: "fraction",
          n: rounds.length,
          denominator: "Σ pass ÷ Σ tests over the window's rounds; redRound share uses rounds as denominator",
          source: "verification-round.jsonl#pass/#fail/#tests/#state",
        },
      ),
      flakeFileRounds: metric(
        {
          distinctFiles: byFile.size,
          fileRounds,
          failedFileRounds,
          failedFileRoundRate: fileRounds > 0 ? round(failedFileRounds / fileRounds, 6) : null,
          flakyFiles: flaky.length,
          flakyFileNames: flaky.map(([f]) => f).sort(),
        },
        {
          unit: "file-rounds",
          n: fileRounds,
          denominator: "file-rounds = (file, round) pairs executed; flaky file = verdict not constant across rounds",
          source: "verification-round.jsonl#perFile[]",
        },
      ),
      infraAbort: metric(
        {
          rounds: rounds.length,
          abortedOrInfraError: infraAbortRounds.length,
          reasonVocabulary,
          stateVocabulary,
          note: "the vocabulary is enumerated, not boolean: a zero here means those reasons were ABSENT, not that they were unreadable",
        },
        {
          unit: "rounds",
          n: rounds.length,
          denominator: "rounds whose reason ∈ {aborted, infra-error} OR cancelled>0 OR completeness≠complete",
          source: "verification-round.jsonl#reason/#cancelled/#completeness",
        },
      ),
      completion: metric(
        {
          rounds: rounds.length,
          complete: completeRounds.length,
          plannedEqualsTerminal: plannedEqualsTerminal,
          rate: rounds.length > 0 ? round(completeRounds.length / rounds.length, 6) : null,
          plannedFiles: rounds.reduce((s, r) => s + (r.plannedFiles ?? 0), 0),
          terminalFiles: rounds.reduce((s, r) => s + (r.terminalFiles ?? 0), 0),
        },
        {
          unit: "rounds",
          n: rounds.length,
          denominator: "rounds with completeness=complete ÷ rounds; planned=terminal counted separately",
          source: "verification-round.jsonl#completeness/#plannedFiles/#terminalFiles",
        },
      ),
    },
    laneReading: {
      state: "measured",
      unit: "lanes",
      n: laneCounts.length,
      value: { roundLaneCount: dist(laneCounts, "lanes"), phaseLanes: dist(phaseLanes, "lanes") },
      source: "verification-round.jsonl#laneCount + #phases[].lanes",
      note:
        "lanes are the suite-internal concurrency; they are bounded by the workspace's declared share (suite.max_oversubscription=0.1875 ⇒ ≈24 of 128 cores at idle), so a lane count is NOT a host-wide concurrency reading",
    },
  };
}

// ── layer 2: cross-suite (host) ───────────────────────────────────────────────────────────────

function buildCrossSuite(subjectId, subjectRounds, hostRoots, strataRoots, sources) {
  const runners = subjectRounds.map((r) => r.concurrentSuitesRunning).filter((v) => typeof v === "number");
  const slots = subjectRounds.map((r) => r.concurrentSuiteSlots).filter((v) => typeof v === "number");
  const slotProbe = {};
  for (const r of subjectRounds) {
    const s = r.resourceGate?.suite_slots;
    const key = s ? `held=${s.held} own=${s.own} free=${s.free} verdict=${s.verdict}` : "absent";
    slotProbe[key] = (slotProbe[key] ?? 0) + 1;
  }
  const gateClass = {};
  for (const r of subjectRounds) {
    const k = r.resourceGate?.classification ?? "absent";
    gateClass[k] = (gateClass[k] ?? 0) + 1;
  }

  // wall by concurrent runner count
  const byRunner = new Map();
  for (const r of subjectRounds) {
    if (typeof r.concurrentSuitesRunning !== "number" || typeof r.durationMs !== "number") continue;
    const k = r.concurrentSuitesRunning;
    if (!byRunner.has(k)) byRunner.set(k, []);
    byRunner.get(k).push(r.durationMs / 1000);
  }
  const wallByConcurrency = {};
  for (const [k, walls] of [...byRunner.entries()].sort((a, b) => a[0] - b[0])) {
    wallByConcurrency[k] = dist(walls, "s");
  }

  // cross-project exposure by interval sweep over every nproc-128 root in the window
  const allRounds = [];
  for (const root of strataRoots) {
    for (const r of rootRoundsInWindow(root, MEASURED_WINDOW.start, MEASURED_WINDOW.end)) {
      if (r.nproc !== 128) continue;
      const s = parseIso(r.startedAt);
      if (s === null || typeof r.durationMs !== "number") continue;
      allRounds.push({ root: root.id, start: s, end: s + r.durationMs, wallS: r.durationMs / 1000 });
    }
  }
  const exposures = [];
  for (const r of subjectRounds) {
    if (typeof r.durationMs !== "number") continue;
    const start = parseIso(r.startedAt);
    if (start === null) continue;
    const end = start + r.durationMs;
    const others = allRounds.filter((o) => o.root !== subjectId && o.end > start && o.start < end);
    const bounds = new Set([start, end]);
    for (const o of others) {
      bounds.add(Math.max(o.start, start));
      bounds.add(Math.min(o.end, end));
    }
    const bs = [...bounds].sort((a, b) => a - b);
    let covered = 0;
    let total = 0;
    let sumRoots = 0;
    for (let i = 0; i < bs.length - 1; i++) {
      const a = bs[i];
      const b = bs[i + 1];
      if (b <= a) continue;
      const nRoots = new Set(others.filter((o) => o.start <= a && o.end >= b).map((o) => o.root)).size;
      total += b - a;
      sumRoots += (b - a) * nRoots;
      if (nRoots > 0) covered += b - a;
    }
    exposures.push({
      wallS: r.durationMs / 1000,
      cpuS: typeof r.cpu_time_s === "number" ? r.cpu_time_s : null,
      fracOther: total > 0 ? covered / total : 0,
      meanOtherRoots: total > 0 ? sumRoots / total : 0,
    });
  }
  const zeroOverlap = exposures.filter((e) => e.fracOther === 0);
  const someOverlap = exposures.filter((e) => e.fracOther > 0 && e.fracOther < 0.5);
  const heavyOverlap = exposures.filter((e) => e.fracOther >= 0.5);
  const bucket = (arr) => ({
    n: arr.length,
    wall: dist(arr.map((e) => e.wallS), "s"),
    cpuSeconds: dist(arr.map((e) => e.cpuS).filter((v) => v !== null), "CPU-s"),
  });

  const gateCpu = subjectRounds.map((r) => r.resourceGate?.cpu_stall_avg10).filter((v) => typeof v === "number");
  const gateMemAvail = subjectRounds.map((r) => r.resourceGate?.mem_avail_mb).filter((v) => typeof v === "number");
  const gateNodeProcs = subjectRounds.map((r) => r.resourceGate?.node_procs).filter((v) => typeof v === "number");
  const gateSwap = subjectRounds.map((r) => r.resourceGate?.swap_used_kb).filter((v) => typeof v === "number");
  const gateSwapTotal = subjectRounds.map((r) => r.resourceGate?.swap_kb).filter((v) => typeof v === "number");

  sources.push({
    path: `${subjectId}/${VERIFICATION_ROUND_REL}`,
    role: "cross-suite concurrency + host admission readings (concurrentSuitesRunning, suite_slots, resourceGate)",
    sha256: null,
    rows: subjectRounds.length,
    malformed: null,
    rowsInWindow: subjectRounds.length,
  });

  return {
    question: "How many OTHER suite runners share the host with a quay round, and how does the round's wall move?",
    scope: "the host (runner processes + admission readings), NOT the round's cgroup",
    metrics: {
      concurrentSuitesRunning: metric(
        {
          ...dist(runners, "runner processes"),
          histogram: Object.fromEntries(
            [...new Set(runners)].sort((a, b) => a - b).map((k) => [k, runners.filter((v) => v === k).length]),
          ),
          definition:
            "the ACTUAL number of live full-suite-runner processes host-wide at round START (direct pgrep count, gap-verification-round-observability-holes AC3) — not the lock-slot probe, and not capped at S",
        },
        {
          unit: "runner processes",
          n: runners.length,
          denominator: "one suite round; measured at the round's start instant",
          source: "verification-round.jsonl#concurrentSuitesRunning",
        },
      ),
      suiteSlots: metric(
        {
          configured: [...new Set(slots)].sort((a, b) => a - b),
          probeTally: slotProbe,
          gateClassificationTally: gateClass,
          definition:
            "concurrentSuiteSlots = the configured S (QUAY_MAX_CONCURRENT_SUITES). The gate's suite_slots block shows OTHER holders (held) and THIS round's own slot (own) at admission",
        },
        {
          unit: "slots",
          n: subjectRounds.length,
          denominator: "one suite round's admission record",
          source: "verification-round.jsonl#concurrentSuiteSlots + #resourceGate.suite_slots",
        },
      ),
      wallByConcurrency: metric(
        wallByConcurrency,
        {
          unit: "s",
          n: subjectRounds.length,
          denominator: "round wall in seconds, bucketed by concurrentSuitesRunning at round start; each bucket carries its own n",
          source: "verification-round.jsonl#durationMs × #concurrentSuitesRunning",
        },
      ),
      crossProjectOverlap: metric(
        {
          n: exposures.length,
          fracOfRoundWallWithOtherRoot: dist(exposures.map((e) => e.fracOther), "fraction of round wall"),
          meanOtherRoots: dist(exposures.map((e) => e.meanOtherRoots), "roots"),
          zeroOverlapRounds: zeroOverlap.length,
          byOverlapBucket: {
            zero: bucket(zeroOverlap),
            "some (<0.5)": bucket(someOverlap),
            "heavy (≥0.5)": bucket(heavyOverlap),
          },
          method:
            "interval sweep: a quay round's wall is split at every other root's round boundary; a sub-interval counts as exposed when ≥1 round from a different project root is in flight",
          rootsUsed: [...new Set(allRounds.map((r) => r.root))].sort(),
        },
        {
          unit: "fraction of round wall",
          n: exposures.length,
          denominator: "one quay round's wall time; distinct project roots only (carrier copies deduped, nproc=128 stratum)",
          source: "verification-round.jsonl#startedAt+#durationMs across deduped roots",
        },
      ),
      hostCpuPsiAtAdmission: metric(dist(gateCpu, "%"), {
        unit: "% (host, PSI some avg10)",
        n: gateCpu.length,
        denominator: "one suite round's pre-start resource-gate reading (HOST scope, not the round cgroup)",
        source: "verification-round.jsonl#resourceGate.cpu_stall_avg10",
      }),
      hostMemAvailableAtAdmission: metric(dist(gateMemAvail, "MB"), {
        unit: "MB",
        n: gateMemAvail.length,
        denominator: "one suite round's pre-start resource-gate reading (host MemAvailable)",
        source: "verification-round.jsonl#resourceGate.mem_avail_mb",
      }),
      hostProcessCountAtAdmission: metric(dist(gateNodeProcs, "node processes"), {
        unit: "node processes",
        n: gateNodeProcs.length,
        denominator: "one suite round's pre-start resource-gate reading (host-wide cmdline match; a proxy, not a scheduler quantity)",
        source: "verification-round.jsonl#resourceGate.node_procs",
      }),
      swapUsedAtAdmission: metric(
        {
          usedMB: dist(gateSwap.map((kb) => kb / 1024), "MB"),
          totalMB: [...new Set(gateSwapTotal.map((kb) => round(kb / 1024, 3)))].sort((a, b) => a - b),
          usedFractionOfTotal:
            gateSwap.length > 0 && gateSwapTotal.length > 0
              ? round(gateSwap.reduce((s, v) => s + v, 0) / gateSwap.length / gateSwapTotal[0], 4)
              : null,
        },
        {
          unit: "MB",
          n: gateSwap.length,
          denominator: `one suite round's pre-start resource-gate reading (host swap used); ${subjectRounds.length - gateSwap.length} of ${subjectRounds.length} rounds carry no swap field`,
          source: "verification-round.jsonl#resourceGate.swap_used_kb",
          coverage: {
            state: gateSwap.length === subjectRounds.length ? "full" : "partial",
            observed: gateSwap.length,
            denominatorRounds: subjectRounds.length,
            reason:
              gateSwap.length === subjectRounds.length
                ? null
                : "older round records predate the swap field; the missing rounds are reported, never back-filled",
          },
        },
      ),
    },
  };
}

// ── layer 3: multi-level (host) ──────────────────────────────────────────────────────────────

function buildMultiLevel(subject, roots, start, end, sources) {
  const windowRoots = [];
  let nproc64 = 0;
  let nprocMissing = 0;
  for (const root of roots) {
    if (root.duplicateOf) continue;
    const rows = rootRoundsInWindow(root, start, end);
    const r128 = rows.filter((r) => r.nproc === 128).length;
    const r64 = rows.filter((r) => r.nproc === 64).length;
    const rMiss = rows.filter((r) => typeof r.nproc !== "number").length;
    nproc64 += r64;
    nprocMissing += rMiss;
    windowRoots.push({ root: root.id, rounds: rows.length, nproc128: r128, nproc64: r64, nprocMissing: rMiss });
  }
  const roots128 = windowRoots.filter((r) => r.nproc128 > 0);

  // worker layer: the subject workspace's worker-round records
  const workerFile = path.join(subject.dir, WORKER_ROUND_REL);
  const worker = readJsonl(workerFile);
  const workerRows = worker ? worker.rows.filter((r) => inWindow(r.ts, start, end)) : [];
  const inFlight = workerRows.map((r) => r.in_flight).filter((v) => typeof v === "number");
  const actions = {};
  for (const r of workerRows) actions[String(r.action)] = (actions[String(r.action)] ?? 0) + 1;
  const pools = workerRows.map((r) => r.pool).filter((v) => typeof v === "number");
  if (worker) {
    sources.push({
      path: `${subject.id}/${WORKER_ROUND_REL}`,
      role: "worker-level concurrency (in_flight) and dispatch actions",
      sha256: worker.sha256,
      rows: worker.rows.length,
      malformed: worker.malformed,
      rowsInWindow: workerRows.length,
    });
  }
  // quality-round: checked, found to carry no resource dimensions (hard rule 3: absent ≠ unmeasured)
  const qualityFile = path.join(subject.dir, QUALITY_ROUND_REL);
  const quality = readJsonl(qualityFile);
  const qualityRows = quality ? quality.rows.filter((r) => inWindow(r.ts ?? r.judgedAt, start, end)) : [];
  const qualityResourceKeys = new Set();
  for (const r of qualityRows) for (const k of Object.keys(r)) if (/cpu|mem|psi|oom|load|rss/i.test(k)) qualityResourceKeys.add(k);

  return {
    question: "How many projects / worker tasks / LLM sessions are concurrent above the suite?",
    scope: "the host",
    metrics: {
      projectRoots: metric(
        {
          distinctRootsWithRounds: windowRoots.filter((r) => r.rounds > 0).length,
          distinctRootsInNproc128Stratum: roots128.length,
          roots: windowRoots,
          stratum: {
            nproc128Rounds: roots128.reduce((s, r) => s + r.nproc128, 0),
            nproc64Rounds: nproc64,
            nprocMissingRounds: nprocMissing,
            note: "nproc=64 rounds are a DIFFERENT HOST stratum and are excluded from host-level readings; missing nproc is reported separately, never assumed",
          },
          dedup: {
            rawDirsScanned: roots.length,
            distinctCarrierHashes: roots.filter((r) => !r.duplicateOf).length,
            duplicateCopiesCollapsed: roots.filter((r) => r.duplicateOf).length,
            note: "an env-free/voice-capture fixture copies claudecodeui's carrier verbatim; naive directory counting inflates project concurrency 25×",
          },
        },
        {
          unit: "project roots",
          n: roots128.length,
          denominator: "distinct project roots (deduped carrier sha256) with ≥1 nproc=128 round starting in the window",
          source: "*/verification-round.jsonl",
        },
      ),
      workerInFlight: metric(
        {
          ...dist(inFlight, "worker tasks in flight"),
          records: workerRows.length,
          malformed: worker ? worker.malformed : null,
          actionTally: actions,
          pool: dist(pools, "ready-pool tasks"),
          parseCoverage: worker ? round(worker.rows.length / (worker.rows.length + worker.malformed), 6) : null,
        },
        {
          unit: "worker tasks in flight",
          n: inFlight.length,
          denominator: "one worker-round record (a tick); in_flight is the driver's own count of dispatched tasks",
          source: `${subject.id}/${WORKER_ROUND_REL}#in_flight`,
        },
      ),
      llmConcurrency: notEvaluated(
        "concurrent LLM sessions/subagents",
        "no in-window carrier records subagent/tool concurrency: quality-round carries no resource keys (records inspected, see qualityRoundInspection), and the only carrier that ever observed subagent/tool counts is AC-965's scan — a DIFFERENT 66-minute window (2026-12-11) in which those layers were explicitly uncontrolled",
        "absent in-window (see ac965.recheck.controlledLayers)",
        qualityRows.length,
        { qualityRoundInspection: { rows: qualityRows.length, resourceKeys: [...qualityResourceKeys] } },
      ),
    },
  };
}

// ── AC-964 re-check ─────────────────────────────────────────────────────────────────────────

function buildAc964(root) {
  const file = path.join(root, AC964_ARTIFACT_REL);
  const doc = readJson(file);
  if (!doc) return null;
  const arms = {};
  for (const arm of ["A", "B"]) {
    const block = doc.ab?.[arm] ?? {};
    const walls = (block.per_round ?? []).map((r) => r.wall_ms);
    const runCounts = {};
    for (const r of block.per_round ?? []) {
      const k = r.concurrentSuitesRunning;
      runCounts[k] = (runCounts[k] ?? 0) + 1;
    }
    arms[arm] = {
      n: walls.length,
      wallMs: walls,
      p50: nearestRank(walls, 0.5),
      p95: nearestRank(walls, 0.95),
      max: walls.length ? Math.max(...walls) : null,
      mean: walls.length ? round(walls.reduce((s, v) => s + v, 0) / walls.length, 3) : null,
      recorded: { p50: block.wall_p50_ms ?? null, p95: block.wall_p95_ms ?? null, mean: block.wall_mean_ms ?? null },
      byRunnerCount: runCounts,
    };
  }
  const p50Improvement =
    arms.A.p50 && arms.B.p50 ? round(((arms.A.p50 - arms.B.p50) / arms.A.p50) * 100, 2) : null;
  const p95Improvement =
    arms.A.p95 && arms.B.p95 ? round(((arms.A.p95 - arms.B.p95) / arms.A.p95) * 100, 2) : null;
  // matched cross-suite concurrency cells (the confound, quantified)
  const cells = {};
  for (const arm of ["A", "B"]) {
    for (const r of doc.ab?.[arm]?.per_round ?? []) {
      const k = r.concurrentSuitesRunning;
      if (!cells[k]) cells[k] = { A: [], B: [] };
      cells[k][arm].push(r.wall_ms);
    }
  }
  const matchedCells = Object.keys(cells)
    .map(Number)
    .sort((a, b) => a - b)
    .map((k) => ({
      concurrentSuitesRunning: k,
      A: cells[k].A.length ? { n: cells[k].A.length, meanWallMs: round(cells[k].A.reduce((s, v) => s + v, 0) / cells[k].A.length, 1) } : null,
      B: cells[k].B.length ? { n: cells[k].B.length, meanWallMs: round(cells[k].B.reduce((s, v) => s + v, 0) / cells[k].B.length, 1) } : null,
    }));
  const filesPerRound = [...new Set((doc.equivalence?.set_equivalence?.files_per_round ?? []).map((f) => f.files))];
  return {
    source: AC964_ARTIFACT_REL,
    sourceSha256: sha256(fs.readFileSync(file)),
    quoted: {
      p50_ms: { A: AC964_TASK_BODY.p50_ms.A, B: AC964_TASK_BODY.p50_ms.B },
      p95_ms: { A: AC964_TASK_BODY.p95_ms.A, B: AC964_TASK_BODY.p95_ms.B },
      source: "tasks/gap-suite-parallel-shard-binding.md#AC3 Evidence",
    },
    recomputed: {
      A: arms.A,
      B: arms.B,
      p50ImprovementPct: p50Improvement,
      p95ImprovementPct: p95Improvement,
      note: "P50/P95 recomputed from the recorded per-round arrays with nearest rank: at n=5 the P95 IS the maximum, not an estimated 95th percentile",
    },
    checks: [
      {
        metric: "wall_p50_ms",
        armA: arms.A.p50,
        armB: arms.B.p50,
        unit: "ms",
        armASeconds: arms.A.p50 === null ? null : round(arms.A.p50 / 1000, 3),
        armBSeconds: arms.B.p50 === null ? null : round(arms.B.p50 / 1000, 3),
        taskBodyQuotes: AC964_TASK_BODY.p50_ms,
        taskBodyQuotedSeconds: "421.873 → 323.684 s",
        improvementPct: p50Improvement,
        thresholdPct: null,
      },
      {
        metric: "wall_p95_ms",
        armA: arms.A.p95,
        armB: arms.B.p95,
        unit: "ms",
        armASeconds: arms.A.p95 === null ? null : round(arms.A.p95 / 1000, 3),
        armBSeconds: arms.B.p95 === null ? null : round(arms.B.p95 / 1000, 3),
        taskBodyQuotes: AC964_TASK_BODY.p95_ms,
        taskBodyQuotedSeconds: "774.887 → 689.327 s",
        improvementPct: p95Improvement,
        thresholdPct: 20,
      },
    ],
    smallSample: {
      nPerArm: arms.A.n,
      armsEqualN: arms.A.n === arms.B.n,
      p95IsMax: arms.A.p95 === arms.A.max && arms.B.p95 === arms.B.max,
      p95RankOfN: arms.A.n,
      ci: null,
      ciReason:
        "no confidence interval is recorded in the artifact; the AC's own threshold (point estimate ≥ +10% with bootstrap 95% CI lower bound > 0) is therefore NOT evaluable from this A/B",
      interleaved: true,
      roundsPerArm: arms.A.n,
      limits: [
        "n=5 per arm: P95 = the maximum (nearest rank); no CI; a single slow round moves both P50 and P95",
        "every round exited 1 with 4–5 failing files, so this is a WALL-TIME A/B of the same workload, not a green-gate A/B",
        "the arms are NOT matched on cross-suite concurrency: A ran 3/5 rounds with concurrentSuitesRunning=3, B ran 2/5 with 2",
        "the two slowest rounds in each arm are exactly the rounds with the highest cross-suite concurrency",
        "the A/B window has its own host conditions (PSI io 4.7% vs 5.6% arm means); the A/B carries no host-concurrency control",
      ],
    },
    concurrencyComposition: {
      A: { n: arms.A.n, byRunnerCount: arms.A.byRunnerCount },
      B: { n: arms.B.n, byRunnerCount: arms.B.byRunnerCount },
      matchedCells,
      reading:
        "the pooled P50/P95 gap is not reproduced inside either matched cell: at concurrentSuitesRunning=1 arm A is SLOWER than B, and at the high-concurrency rounds arm B is slower than A — the pooled difference is dominated by WHICH rounds landed in each arm, not by the shard treatment",
      limits:
        "cells hold 2–3 rounds and the high cells are not the same concurrency (A=3 vs B=2), so this is a confound DEMONSTRATION, not a matched comparison",
    },
    equivalence: {
      filesPerRound,
      setDifferences: doc.equivalence?.set_equivalence?.set_differences ?? null,
      identical: doc.equivalence?.set_equivalence?.identical ?? null,
      note: "same 1,123 files in all 10 rounds; the A/B compares the same workload",
    },
    verdict: {
      status: "reproduced-with-limits",
      conclusion: doc.ac5_decision?.conclusion ?? null,
      defaultChanged: doc.ac5_decision?.default_changed ?? null,
      p95Gate: doc.ac5_decision?.wall_p95_gate ?? null,
      why:
        "the quoted P50/P95 are exactly re-derived from the artifact's own arrays; what they do NOT support is a matched shard effect or a landed-throughput claim — the sample is n=5 with P95=max and the arms differ in cross-suite concurrency",
    },
  };
}

// ── AC-965 re-check ────────────────────────────────────────────────────────────────────────

function buildAc965(root) {
  const file = path.join(root, AC965_ARTIFACT_REL);
  const doc = readJson(file);
  if (!doc) return null;
  const levels = doc.levels ?? [];
  const acceptedPerLevel = levels.map((l) => ({
    index: l.index,
    raisedLayer: l.raisedLayer ?? null,
    testConcurrency: l.dims?.test ?? null,
    acceptedTasks: l.accepted?.acceptedTasks ?? null,
    hours: l.accepted?.hours ?? null,
    perHour: l.accepted?.perHour ?? null,
    steadyCoverageMs: l.steadyCoverageMs ?? null,
    samples: l.sampleCount ?? null,
    partial: l.partial ?? null,
    safety: l.safety?.verdict ?? null,
    oomKillDelta: l.resources?.oomKillDelta ?? null,
    ioPsiAvg60: l.resources?.psi?.io?.avg60 ?? null,
  }));
  const windowSeconds = (doc.window.endMs - doc.window.startMs) / 1000;
  const controlled = Object.entries(doc.layers ?? {})
    .filter(([, v]) => v?.complete === true)
    .map(([k]) => k);
  const uncontrolled = Object.entries(doc.layers ?? {})
    .filter(([, v]) => v?.complete !== true)
    .map(([k]) => k);
  const maxAccepted = Math.max(...acceptedPerLevel.map((l) => l.acceptedTasks ?? 0));
  return {
    source: AC965_ARTIFACT_REL,
    sourceSha256: sha256(fs.readFileSync(file)),
    window: {
      startIso: doc.window.startIso,
      endIso: doc.window.endIso,
      seconds: round(windowSeconds, 3),
      minutes: round(windowSeconds / 60, 2),
    },
    ladder: {
      levels: levels.length,
      steadyCoverageMs: acceptedPerLevel.map((l) => l.steadyCoverageMs),
      steadyMsNominal: levels[0]?.steadyMs ?? null,
      steadyCoverageDeltaMs: acceptedPerLevel.map((l) => (typeof l.steadyCoverageMs === "number" ? l.steadyCoverageMs - (levels[0]?.steadyMs ?? 0) : null)),
      samplesPerLevel: acceptedPerLevel.map((l) => l.samples),
      partialLevels: acceptedPerLevel.filter((l) => l.partial === true).length,
      warmupMs: levels[0]?.warmupMs ?? null,
      note:
        "the measured steady coverage is span + median sampling interval, so it differs from the nominal 20 min by one interval: levels 1/2 exceed it (+2,069 / +2,837 ms) and level 3 is 206 ms BELOW it (1,199,794 ms). The source marks all three non-partial; the sub-nominal reading is recorded, not rounded up",
    },
    controlledLayers: controlled,
    uncontrolledLayers: uncontrolled,
    acceptedPerLevel,
    throughput: {
      inferable: false,
      zh: "不可推断吞吐",
      en: "cannot infer throughput",
      reason:
        "66 minutes of scan with 20-minute steady steps cannot support a throughput reading: accepted landed tasks per level is {0,1} (a count of 0–1 per 20 min has ~100% Poisson noise), there is no confidence interval, only the test layer was controlled (project/worker/subagent/tool were 1 fixed value each), and the host was already OOM-killing 56–68 times per level (every level judged unsafe). The per-level perHour numbers are recorded as arithmetic on that window, NOT as a throughput estimate",
      n: {
        levels: levels.length,
        steadySecondsPerLevel: round((levels[0]?.steadyCoverageMs ?? 0) / 1000, 1),
        acceptedTasksPerLevelMax: maxAccepted,
        hoursPerLevel: round((levels[0]?.accepted?.hours ?? 0), 4),
      },
      limits: [
        "66-minute wall window; the loop's landing cadence is measured over days, not 20-minute steps",
        "accepted tasks per level ∈ {0,1}; the difference between 2.73 and 2.74 tasks/h is one event",
        "4 of 5 concurrency layers were NOT controlled (1 distinct value each)",
        "every level unsafe (host OOM 56/66/68; level 2 io PSI avg60 9.65%)",
        "provider queue depth not observed (null + reason) — not 0",
        "level 3's measured steady coverage is 1,199,794 ms — 206 ms BELOW the 1,200,000 ms nominal (the source still marks it non-partial); it is recorded, not rounded up",
      ],
    },
    safety: {
      allLevelsUnsafe: levels.length > 0 && levels.every((l) => l.safety?.verdict === "unsafe"),
      oomKillDelta: acceptedPerLevel.map((l) => l.oomKillDelta),
      ioPsiAvg60: acceptedPerLevel.map((l) => l.ioPsiAvg60),
      recommendation: doc.recommendation ?? null,
      saturation: doc.saturation ?? null,
    },
    verdict: {
      status: "reproduced-with-limits",
      note:
        "the scan is a valid RESOURCE observation (PSI/OOM/CPU/RSS per controlled test level) and an explicitly non-controlled scan for the other four layers; it is NOT a throughput experiment",
    },
  };
}

// ── artifact assembly ─────────────────────────────────────────────────────────────────────

const FINDINGS = [
  {
    id: "F1",
    statement:
      "Suite wall time rises when another project's suite overlaps, while CPU-seconds stay flat: zero-overlap rounds mean 666 s, partial-overlap 764 s, heavy-overlap 742 s, with CPU-seconds 3573/3656/3597 per round",
    n: { rounds: 60, zero: 28, partial: 13, heavy: 19 },
    unit: "seconds per suite round; CPU-seconds per round",
    limits:
      "observational, not randomized: workload/file count drifts over the window and overlap correlates with time of day; overlap is inferred from round intervals (start+duration), not sampled",
    status: "hypothesis",
    evidence: ["layers.crossSuite.metrics.crossProjectOverlap", "layers.suiteInternal.metrics.cpuSeconds"],
  },
  {
    id: "F2",
    statement:
      "AC-964's pooled P50/P95 gap is dominated by cross-suite concurrency composition, not by the shard treatment: at concurrentSuitesRunning=1 arm A is slower (345,844 ms mean over n=2) than B (318,156 ms over n=3), while in the high-concurrency rounds B is slower (687,991 ms over n=2) than A (651,364 ms over n=3)",
    n: { A: 5, B: 5, matchedCells: 2 },
    unit: "ms per full-suite round",
    limits:
      "2–3 rounds per cell; the high-concurrency cells are A=3 vs B=2, not the same value; a confound demonstration, not a matched estimate",
    status: "hypothesis",
    evidence: ["ac964.concurrencyComposition"],
  },
  {
    id: "F3",
    statement:
      "Suite-internal concurrency is ~13–19% of the host, not nproc: lane counts are 16–24 on a 128-core host because this workspace declares suite.max_oversubscription=0.1875; the average cores actually driven is only 5.2 (p50 effective parallelism)",
    n: { rounds: 60 },
    unit: "lanes; cores",
    limits:
      "single workspace and a single declared share; lane count is derived from (nproc − in_use) × share, not measured concurrency; effective parallelism is a ratio of kernel CPU time to wall",
    status: "hypothesis",
    evidence: ["layers.suiteInternal.laneReading", "layers.suiteInternal.metrics.effectiveParallelism"],
  },
  {
    id: "F4",
    statement:
      "verification-round.mem_peak_mb cannot be used as the suite's memory: it reads 38.9 MB (p50) while the same rounds' cgroup memory.peak is 4,424.6 MB (p50) — a factor of 113.7 — and a single per-file peak is 73.1 MB (p50); the direct cgroup reading is the usable one",
    n: { rounds: 60, perFileRounds: 52545 },
    unit: "MB",
    limits:
      "the cgroup peak is the suite scope's own memory.peak (host memory pressure is out of scope in this window); per-file peaks are a documented ≈7× undercount of descendant trees",
    status: "hypothesis",
    evidence: ["layers.suiteInternal.metrics.memoryCgroupPeak", "layers.suiteInternal.metrics.memoryRoundField"],
  },
  {
    id: "F5",
    statement:
      "In this window the suite is compute-bound, not IO- or memory-pressure-bound: cgroup io PSI p50 0.048% / max 0.123%, cpu PSI p50 0.051% / p95 1.411%, memory PSI 0, cgroup OOM 0/60 — while HOST cpu PSI at admission was p50 3.37% / max 35.19% and host swap was 99.7% used (32,745.7 MB of 32,768.0 MB, p50 over 38 rounds)",
    n: { rounds: 60, swapReadings: 38 },
    unit: "percent of wall; MB; rounds",
    limits:
      "cgroup PSI and host PSI are different scopes and are reported separately; the swap field exists in only 38/60 rounds; a zero-PSI cgroup does not mean the host is idle",
    status: "hypothesis",
    evidence: ["layers.suiteInternal.metrics.ioPsi", "layers.crossSuite.metrics.hostCpuPsiAtAdmission"],
  },
  {
    id: "F6",
    statement:
      "The multi-level stack is measured only down to worker level: p95 in_flight 3 (max 5) over 1,863 worker ticks and 5 distinct project roots at nproc=128, but LLM/subagent concurrency has no in-window carrier, so no conclusion about the top of the stack is possible",
    n: { workerTicks: 1863, projectRoots: 5 },
    unit: "tasks in flight; project roots",
    limits:
      "LLM layer NOT-EVALUATED in this window; the only subagent/tool observation is AC-965's different 66-minute window, where those layers were uncontrolled",
    status: "hypothesis",
    evidence: ["layers.multiLevel.metrics.workerInFlight", "layers.multiLevel.metrics.llmConcurrency"],
  },
];

function buildNotEvaluated(roots, subject, scanInfo) {
  const out = [];
  out.push({
    dimension: "host OOM inside the measured window",
    reason:
      "no in-window host OOM carrier: /proc/vmstat is cumulative since boot and the only windowed host OOM readings are AC-965's 2026-12-11 scan — a different window",
    source: "absent",
  });
  out.push({
    dimension: "LLM / subagent / tool concurrency inside the window",
    reason:
      "no in-window carrier records those dimensions; quality-round's fields were enumerated and none is a resource key",
    source: "quality-round.jsonl (inspected, no resource keys)",
  });
  out.push({
    dimension: "raw suite tee log as a resource carrier",
    reason:
      "the tee log is stale (last write 2026-12-06, outside the window); the per-round structured record is the in-window suite carrier",
    source: SUITE_TEE_LOG_REL,
  });
  out.push({
    dimension: "verification-round.mem_peak_mb as the suite's memory",
    reason: "contradicted by the cgroup reading and by per-file peaks in the same rounds (see memoryRoundField)",
    source: "verification-round.jsonl#mem_peak_mb",
  });
  out.push({
    dimension: "carrier re-read under a plain `--check`",
    reason: `without --carriers the carrier-derived readings are NOT recomputed from the live carriers; ${scanInfo.dedupedRoots} deduped roots and ${scanInfo.duplicateCopies} duplicate copies are recorded in the artifact, so the counts can be re-derived but the live values cannot be verified here`,
    source: "n/a (use --check --carriers <dir>)",
  });
  return out;
}

function methodLimits() {
  return [
    "Observational only: no A/B was run for this task, no threshold or config was changed, and no load was generated. All readings come from carriers already on disk.",
    "The measured window is closed and literal; a carrier that does not reach it is reported as missing coverage, never back-filled.",
    "Nearest-rank quantiles only: at n=5 P95 is the maximum; the artifact says so wherever a P95 is quoted.",
    "A suite round's cgroup PSI is not the host's PSI; the two are recorded in different layers and are never combined into one number.",
    "Project roots are deduped by carrier sha256 and stratified by nproc: copied `.quay` directories and 64-core records are excluded from host-level readings, with counts recorded.",
    "Landing throughput (accepted landed tasks/h) is NOT measurable in a suite window: the artifact records that claim as not-evaluated rather than 0 or 'unchanged'.",
    "Carrier-derived numbers cannot be re-verified by `--check` alone; the live arm (`--check --carriers`) is required and is not part of the AC's single-command pass.",
  ];
}

// ── rebuild ────────────────────────────────────────────────────────────────────────────────

export function rebuild(opts) {
  const carriersRoot = path.resolve(opts.carriers);
  if (!fs.existsSync(carriersRoot)) throw notEvaluatedError(`carriers root does not exist: ${carriersRoot}`);
  if (fs.existsSync(path.join(carriersRoot, "tasks")) && fs.existsSync(path.join(carriersRoot, ".git"))) {
    throw notEvaluatedError(
      `${carriersRoot} looks like a repository/worktree root, not a HOST directory of project roots (a worktree .quay is a partial snapshot and would fake zeros)`,
    );
  }
  const roots = scanCarriers(carriersRoot);
  if (roots.length === 0) throw notEvaluatedError(`no project root with ${VERIFICATION_ROUND_REL} under ${carriersRoot}`);
  const subjectId = opts.workspace ?? "quay";
  const subject = roots.find((r) => r.id === subjectId && !r.duplicateOf);
  if (!subject) throw notEvaluatedError(`subject workspace ${subjectId} not found (or is a duplicate copy) under ${carriersRoot}`);

  const { start, end } = MEASURED_WINDOW;
  const rounds = quayRoundsInWindow(subject, start, end);
  if (rounds.length === 0) throw notEvaluatedError(`no suite rounds for ${subjectId} inside ${start}..${end}`);

  // memory evidence: one file per round, joined by runId
  const memFiles = fs
    .readdirSync(path.join(subject.dir, ".quay"))
    .filter((f) => f.startsWith(MEMORY_EVIDENCE_PREFIX) && f.endsWith(".json"));
  const memRows = [];
  let memMalformed = 0;
  for (const f of memFiles) {
    const doc = readJson(path.join(subject.dir, ".quay", f));
    if (!doc) {
      memMalformed += 1;
      continue;
    }
    if (inWindow(doc.capturedAt, start, end)) memRows.push(doc);
  }
  // the memory evidence files live under the measured window's rounds; keep only those whose runId
  // is a measured round's (a capturedAt-window filter alone would include a neighbouring round).
  const roundIds = new Set(rounds.map((r) => r.runId));
  const memEvidence = {
    rows: memRows.filter((m) => roundIds.has(m.runId)),
    malformed: memMalformed,
  };

  const sources = [];
  const suiteInternal = buildSuiteInternal(subject, rounds, memEvidence, sources);
  const crossSuite = buildCrossSuite(subject.id, rounds, roots, roots.filter((r) => !r.duplicateOf), sources);
  const multiLevel = buildMultiLevel(subject, roots, start, end, sources);

  const ac964 = buildAc964(opts.root ?? path.resolve(fileURLToPath(import.meta.url), "../../.."));
  const ac965 = buildAc965(opts.root ?? path.resolve(fileURLToPath(import.meta.url), "../../.."));
  if (!ac964) throw notEvaluatedError(`cannot read ${AC964_ARTIFACT_REL}`);
  if (!ac965) throw notEvaluatedError(`cannot read ${AC965_ARTIFACT_REL}`);

  const wc = windowCheck(start, end);
  const artifact = {
    schema: SCHEMA,
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    goal: "GOAL-918",
    goalAc: "AC-964",
    task: "gap-suite-resource-profile",
    kind: "read-only layered resource profile + re-check of AC-964/AC-965; no A/B, no config change, no load",
    windows: {
      measured: {
        start,
        end,
        hours: MEASURED_WINDOW.hours,
        utc8: { start: utc8(start), end: utc8(end) },
        why: MEASURED_WINDOW.why,
      },
      ac964: { source: AC964_ARTIFACT_REL, roundsPerArm: ac964.recomputed.A.n },
      ac965: { source: AC965_ARTIFACT_REL, startIso: ac965.window.startIso, endIso: ac965.window.endIso, seconds: ac965.window.seconds },
    },
    host: {
      nproc: 128,
      cgroup: "v2",
      shared: true,
      note:
        "128 vCPU / ~246 GiB, shared with other projects and users; the suite's own cgroup is capped by the declared suite: memory_max (32 GiB) and bounded by suite.max_oversubscription (0.1875)",
      strata: multiLevel.metrics.projectRoots.value.stratum,
      dedup: multiLevel.metrics.projectRoots.value.dedup,
    },
    definitions: {
      layers: {
        suiteInternal: { scope: "project cgroup", question: suiteInternal.question },
        crossSuite: { scope: "host", question: crossSuite.question },
        multiLevel: { scope: "host", question: multiLevel.question },
      },
      metrics: REQUIRED_METRICS,
      quantile: "nearest rank (⌈p·n⌉-th smallest), no interpolation; at n=5 P95 = the maximum",
      timezone: "all windows are UTC; `utc8` is a pure +08:00 render, never a second reading",
      windows: "half-open [start, end)",
    },
    layers: {
      suiteInternal,
      crossSuite,
      multiLevel,
    },
    ac964: { kind: "re-check of the recorded A/B (not a re-run)", ...ac964 },
    ac965: { kind: "re-check of the recorded scan (not a re-scan)", ...ac965 },
    claims: {
      landedThroughput: {
        evaluated: false,
        reason:
          "accepted landed tasks/h is a per-landed-task loop quantity over a multi-day window. A suite window (and the AC-964 A/B, which landed no tasks) cannot establish it; it is recorded as NOT-EVALUATED, never as 0 or 'unchanged'",
        requiredThreshold: "point estimate ≥ +10% vs the matched-complexity baseline; bootstrap 95% CI lower bound > 0",
      },
      suiteFasterIsNotLandedFaster:
        "a shorter suite round is one stage of the loop; it does not by itself change accepted landed tasks/h, and this profile makes no such claim",
    },
    findings: FINDINGS,
    notEvaluated: buildNotEvaluated(roots, subject, {
      dedupedRoots: roots.filter((r) => !r.duplicateOf).length,
      duplicateCopies: roots.filter((r) => r.duplicateOf).length,
    }),
    methodLimits: methodLimits(),
    sources,
    adr007: {
      darkAxis:
        "该轴仍暗,理由:本任务只新增一个只读分析脚本与一份 JSON 产物，不新增包/模块间依赖边（只读 fs/path/crypto 内建），L_D/L_G 无可测变化。",
    },
  };
  return artifact;
}

// ── validate ───────────────────────────────────────────────────────────────────────────────

export function validate(doc, ctx) {
  const errors = [];
  const notEvaluated = [];
  const push = (where, msg) => errors.push(`${where}: ${msg}`);

  if (doc?.schema !== SCHEMA) push("schema", `expected ${SCHEMA}, got ${JSON.stringify(doc?.schema)}`);
  if (doc?.schemaVersion !== SCHEMA_VERSION) push("schemaVersion", `expected ${SCHEMA_VERSION}`);
  if (!doc?.windows?.measured) push("windows.measured", "missing");
  else {
    const m = doc.windows.measured;
    const wc = windowCheck(m.start, m.end);
    if (wc.startMs === null || wc.endMs === null) push("windows.measured", "start/end are not parseable UTC instants");
    else if (wc.endMs <= wc.startMs) push("windows.measured", "end is not after start");
    if (wc.hours !== null && m.hours !== undefined && Math.abs(wc.hours - m.hours) > 1e-6) {
      push("windows.measured.hours", `${m.hours} ≠ derived ${wc.hours}`);
    }
    if (typeof m.why !== "string" || !m.why.trim()) push("windows.measured.why", "missing");
    if (m.utc8?.start !== utc8(m.start)) push("windows.measured.utc8.start", `${m.utc8?.start} ≠ UTC+8 render ${utc8(m.start)}`);
    if (m.utc8?.end !== utc8(m.end)) push("windows.measured.utc8.end", `${m.utc8?.end} ≠ UTC+8 render ${utc8(m.end)}`);
  }
  if (!doc?.definitions?.metrics || typeof doc.definitions.metrics !== "object") push("definitions.metrics", "missing");
  if (typeof doc?.definitions?.quantile !== "string" || !doc.definitions.quantile.includes("nearest rank")) {
    push("definitions.quantile", "must state the nearest-rank method");
  }
  if (typeof doc?.definitions?.timezone !== "string" || !/UTC\+8|\+08:00/.test(doc.definitions.timezone)) {
    push("definitions.timezone", "must state the UTC / UTC+8 render rule");
  }

  // layers + required metrics
  for (const layer of Object.keys(REQUIRED_METRICS)) {
    const block = doc?.layers?.[layer];
    if (!block) {
      push(`layers.${layer}`, "missing");
      continue;
    }
    if (typeof block.scope !== "string" || !block.scope.trim()) push(`layers.${layer}.scope`, "missing (the scope is not a label)");
    if (!block.metrics) {
      push(`layers.${layer}.metrics`, "missing");
      continue;
    }
    for (const [key, unit] of Object.entries(REQUIRED_METRICS[layer])) {
      const m = block.metrics[key];
      const where = `layers.${layer}.metrics.${key}`;
      if (!m) {
        push(where, "missing");
        continue;
      }
      if (m.unit !== unit) push(where, `unit ${JSON.stringify(m.unit)} ≠ required ${JSON.stringify(unit)}`);
      if (m.state !== "measured" && m.state !== "not-evaluated") push(where, `state ${JSON.stringify(m.state)} is neither measured nor not-evaluated`);
      if (typeof m.n !== "number" || !Number.isFinite(m.n)) push(where, "n is missing/not a number");
      if (typeof m.source !== "string" || !m.source.trim()) push(where, "source is missing");
      if (m.denominator !== null && (typeof m.denominator !== "string" || !m.denominator.trim())) {
        push(where, "denominator must be a non-empty string or null");
      }
      if (m.state === "measured") {
        if (!(m.n > 0)) push(where, "measured with n=0");
        if (m.value === null || m.value === undefined) push(where, "measured with no value");
        if (m.reason) push(where, "measured metric carries a not-evaluated reason");
      } else {
        if (typeof m.reason !== "string" || !m.reason.trim()) push(where, "not-evaluated without a reason");
        if (!m.value && m.n > 0) push(where, "not-evaluated with n>0 but no recorded observation");
      }
      if (m.coverage && m.coverage.state !== "full") {
        if (typeof m.coverage.reason !== "string" || !m.coverage.reason.trim()) {
          push(`${where}.coverage`, "partial coverage without a reason");
        }
        if (m.coverage.observed >= m.coverage.denominatorRounds) push(`${where}.coverage`, "partial coverage with observed ≥ denominator");
      }
    }
  }

  // suite-internal arithmetic + the memory contradiction
  const suite = doc?.layers?.suiteInternal?.metrics ?? {};
  const pass = suite.passRate?.value;
  if (pass) {
    if (pass.tests !== (pass.pass ?? 0) + (pass.fail ?? 0)) push("layers.suiteInternal.metrics.passRate.value", "pass+fail ≠ tests");
    if (pass.tests > 0 && Math.abs(pass.rate - pass.pass / pass.tests) > 1e-6) push("layers.suiteInternal.metrics.passRate.value.rate", "rate ≠ pass/tests");
    if (typeof pass.redRounds === "number" && typeof pass.greenRounds === "number") {
      if (pass.redRounds + pass.greenRounds !== suite.wall?.n) {
        push("layers.suiteInternal.metrics.passRate.value", `red+green (${pass.redRounds}+${pass.greenRounds}) ≠ rounds (${suite.wall?.n})`);
      }
    }
  }
  const completion = suite.completion?.value;
  if (completion) {
    if (completion.complete > completion.rounds) push("layers.suiteInternal.metrics.completion.value", "complete > rounds");
    if (completion.rounds > 0 && Math.abs(completion.rate - completion.complete / completion.rounds) > 1e-6) {
      push("layers.suiteInternal.metrics.completion.value.rate", "rate ≠ complete/rounds");
    }
  }
  const flake = suite.flakeFileRounds?.value;
  if (flake) {
    if (flake.flakyFiles > flake.distinctFiles) push("layers.suiteInternal.metrics.flakeFileRounds.value", "flaky files > distinct files");
    if (flake.failedFileRounds > flake.fileRounds) push("layers.suiteInternal.metrics.flakeFileRounds.value", "failed file-rounds > file-rounds");
    if (flake.failedFileRoundRate !== null && flake.fileRounds > 0 && Math.abs(flake.failedFileRoundRate - flake.failedFileRounds / flake.fileRounds) > 1e-6) {
      push("layers.suiteInternal.metrics.flakeFileRounds.value.rate", "rate ≠ failed/fileRounds");
    }
  }
  const memField = suite.memoryRoundField;
  if (!memField || memField.state !== "not-evaluated") push("layers.suiteInternal.metrics.memoryRoundField", "must be not-evaluated (the round field is not the suite's memory)");
  else {
    const c = memField.value?.contradiction;
    if (!c) push("layers.suiteInternal.metrics.memoryRoundField.value.contradiction", "missing");
    else {
      if (c.holds !== true) push("layers.suiteInternal.metrics.memoryRoundField.value.contradiction.holds", "the memory contradiction no longer holds");
      if (!(c.roundFieldP50MB < c.cgroupPeakP50MB)) push("layers.suiteInternal.metrics.memoryRoundField.value.contradiction", "round field ≥ cgroup peak — the field would be usable, so this reading must be revisited");
      if (!(c.roundFieldP50MB < c.perFilePeakP50MB)) push("layers.suiteInternal.metrics.memoryRoundField.value.contradiction", "round field ≥ per-file peak — the field would be usable, so this reading must be revisited");
    }
  }
  const cgroupMem = suite.memoryCgroupPeak?.value;
  if (cgroupMem?.join && cgroupMem.join.joined !== cgroupMem.join.rounds) {
    push("layers.suiteInternal.metrics.memoryCgroupPeak.value.join", `joined ${cgroupMem.join.joined} ≠ rounds ${cgroupMem.join.rounds} — a partial join must be reported as coverage, not silently accepted`);
  }
  const oom = suite.oomCgroup?.value;
  if (oom) {
    if (oom.roundsWithOomKill > oom.roundsRecorded) push("layers.suiteInternal.metrics.oomCgroup.value", "oom rounds > rounds");
    const values = oom.observedValues ?? [];
    const max = values.length ? values[values.length - 1] : 0;
    if ((max > 0) !== (oom.roundsWithOomKill > 0 || oom.memoryEvidenceRoundsWithOomKill > 0)) {
      push("layers.suiteInternal.metrics.oomCgroup.value", "observed values and the oom round counts disagree");
    }
  }
  // lanes must be stated with the disclaimer
  if (typeof doc?.layers?.suiteInternal?.laneReading?.note !== "string" || !/NOT a host-wide/i.test(doc.layers.suiteInternal.laneReading.note)) {
    push("layers.suiteInternal.laneReading.note", "must state that a lane count is not a host-wide concurrency reading");
  }

  // cross-suite: units must not be conflated with the cgroup layer
  const crossWall = doc?.layers?.crossSuite?.metrics?.wallByConcurrency?.value;
  if (crossWall) {
    for (const [k, d] of Object.entries(crossWall)) {
      if (typeof d.n !== "number" || d.n < 1) push(`layers.crossSuite.metrics.wallByConcurrency.value.${k}`, "bucket without n");
      if (!d.unit || d.unit !== "s") push(`layers.crossSuite.metrics.wallByConcurrency.value.${k}`, "bucket unit is not s");
    }
  }
  const overlap = doc?.layers?.crossSuite?.metrics?.crossProjectOverlap?.value;
  if (overlap) {
    const total = Object.values(overlap.byOverlapBucket ?? {}).reduce((s, b) => s + (b.n ?? 0), 0);
    if (total !== overlap.n) push("layers.crossSuite.metrics.crossProjectOverlap.value", `bucket n sum ${total} ≠ n ${overlap.n}`);
    if (overlap.zeroOverlapRounds > overlap.n) push("layers.crossSuite.metrics.crossProjectOverlap.value", "zero-overlap rounds > n");
  }
  const runners = doc?.layers?.crossSuite?.metrics?.concurrentSuitesRunning?.value;
  if (runners?.histogram) {
    const sum = Object.values(runners.histogram).reduce((s, v) => s + v, 0);
    if (sum !== runners.n) push("layers.crossSuite.metrics.concurrentSuitesRunning.value.histogram", `histogram sum ${sum} ≠ n ${runners.n}`);
  }
  const llm = doc?.layers?.multiLevel?.metrics?.llmConcurrency;
  if (!llm || llm.state !== "not-evaluated") push("layers.multiLevel.metrics.llmConcurrency", "must be not-evaluated while no in-window LLM carrier exists");
  const projects = doc?.layers?.multiLevel?.metrics?.projectRoots?.value;
  if (projects?.stratum) {
    const s = projects.stratum;
    if (s.nproc128Rounds < 1) push("layers.multiLevel.metrics.projectRoots.value.stratum", "no nproc=128 rounds");
    if (projects.distinctRootsInNproc128Stratum > projects.distinctRootsWithRounds) {
      push("layers.multiLevel.metrics.projectRoots.value", "nproc128 root count > distinct roots with rounds");
    }
  }
  if (projects?.dedup) {
    if (projects.dedup.distinctCarrierHashes !== projects.dedup.rawDirsScanned - projects.dedup.duplicateCopiesCollapsed) {
      push("layers.multiLevel.metrics.projectRoots.value.dedup", "distinct hashes ≠ raw dirs − collapsed duplicates");
    }
  }

  // AC-964 cross-artifact re-derivation
  const ac964Doc = readJson(path.join(ctx.root, AC964_ARTIFACT_REL));
  if (!ac964Doc) {
    push("ac964", `cannot read ${AC964_ARTIFACT_REL} — not evaluated`);
  } else {
    const rec = doc?.ac964?.recomputed;
    if (!rec) push("ac964.recomputed", "missing");
    else {
      for (const arm of ["A", "B"]) {
        const src = (ac964Doc.ab?.[arm]?.per_round ?? []).map((r) => r.wall_ms);
        const mine = rec[arm]?.wallMs ?? [];
        if (JSON.stringify(src) !== JSON.stringify(mine)) push(`ac964.recomputed.${arm}.wallMs`, `artifact arrays differ from ${AC964_ARTIFACT_REL}`);
        for (const k of ["p50", "p95"]) {
          const derived = nearestRank(src, k === "p50" ? 0.5 : 0.95);
          if (rec[arm]?.[k] !== derived) push(`ac964.recomputed.${arm}.${k}`, `${rec[arm]?.[k]} ≠ re-derived ${derived}`);
        }
        const mean = src.length ? round(src.reduce((s, v) => s + v, 0) / src.length, 3) : null;
        if (rec[arm]?.mean !== mean) push(`ac964.recomputed.${arm}.mean`, `${rec[arm]?.mean} ≠ re-derived ${mean}`);
        const recorded = rec[arm]?.recorded ?? {};
        if (recorded.p50 !== ac964Doc.ab?.[arm]?.wall_p50_ms) push(`ac964.recomputed.${arm}.recorded.p50`, "artifact recorded p50 differs from the source");
        if (recorded.p95 !== ac964Doc.ab?.[arm]?.wall_p95_ms) push(`ac964.recomputed.${arm}.recorded.p95`, "artifact recorded p95 differs from the source");
        if (recorded.mean !== ac964Doc.ab?.[arm]?.wall_mean_ms) push(`ac964.recomputed.${arm}.recorded.mean`, "artifact recorded mean differs from the source");
      }
      // task-body quoted numbers, checked against BOTH the source and the task body's arrays
      for (const arm of ["A", "B"]) {
        if (JSON.stringify(AC964_TASK_BODY.wallMs[arm]) !== JSON.stringify(rec[arm]?.wallMs)) {
          push(`ac964.recomputed.${arm}.wallMs`, "the task body's quoted arrays disagree with the source artifact");
        }
      }
      const p50Imp = rec.p50ImprovementPct;
      const derivedP50Imp = rec.A?.p50 && rec.B?.p50 ? round(((rec.A.p50 - rec.B.p50) / rec.A.p50) * 100, 2) : null;
      if (p50Imp !== derivedP50Imp) push("ac964.recomputed.p50ImprovementPct", `${p50Imp} ≠ re-derived ${derivedP50Imp}`);
      const p95Imp = rec.p95ImprovementPct;
      const derivedP95Imp = rec.A?.p95 && rec.B?.p95 ? round(((rec.A.p95 - rec.B.p95) / rec.A.p95) * 100, 2) : null;
      if (p95Imp !== derivedP95Imp) push("ac964.recomputed.p95ImprovementPct", `${p95Imp} ≠ re-derived ${derivedP95Imp}`);
    }
    const checks = doc?.ac964?.checks ?? [];
    if (checks.length !== 2) push("ac964.checks", "expected the P50 and P95 checks");
    for (const c of checks) {
      if (c.metric === "wall_p50_ms" && (c.armA !== AC964_TASK_BODY.p50_ms.A || c.armB !== AC964_TASK_BODY.p50_ms.B)) {
        push("ac964.checks.wall_p50_ms", "does not match the numbers quoted in the task body");
      }
      if (c.metric === "wall_p95_ms" && (c.armA !== AC964_TASK_BODY.p95_ms.A || c.armB !== AC964_TASK_BODY.p95_ms.B)) {
        push("ac964.checks.wall_p95_ms", "does not match the numbers quoted in the task body");
      }
      const fromSource =
        c.metric === "wall_p50_ms"
          ? [nearestRank(ac964Doc.ab?.A?.per_round?.map((r) => r.wall_ms) ?? [], 0.5), nearestRank(ac964Doc.ab?.B?.per_round?.map((r) => r.wall_ms) ?? [], 0.5)]
          : [nearestRank(ac964Doc.ab?.A?.per_round?.map((r) => r.wall_ms) ?? [], 0.95), nearestRank(ac964Doc.ab?.B?.per_round?.map((r) => r.wall_ms) ?? [], 0.95)];
      if (c.armA !== fromSource[0] || c.armB !== fromSource[1]) push(`ac964.checks.${c.metric}`, `does not match the source artifact's re-derivation ${JSON.stringify(fromSource)}`);
      const derivedImprovement = fromSource[0] ? round(((fromSource[0] - fromSource[1]) / fromSource[0]) * 100, 2) : null;
      if (c.improvementPct !== derivedImprovement) push(`ac964.checks.${c.metric}.improvementPct`, `${c.improvementPct} ≠ re-derived ${derivedImprovement}`);
      // the AC quotes SECONDS; the artifact must render the same reading in both units
      if (c.armASeconds !== (fromSource[0] === null ? null : round(fromSource[0] / 1000, 3))) {
        push(`ac964.checks.${c.metric}.armASeconds`, `${c.armASeconds} ≠ ${round((fromSource[0] ?? 0) / 1000, 3)} s`);
      }
      if (c.armBSeconds !== (fromSource[1] === null ? null : round(fromSource[1] / 1000, 3))) {
        push(`ac964.checks.${c.metric}.armBSeconds`, `${c.armBSeconds} ≠ ${round((fromSource[1] ?? 0) / 1000, 3)} s`);
      }
      if (typeof c.taskBodyQuotedSeconds !== "string" || !c.taskBodyQuotedSeconds.includes(`${c.armASeconds}`) || !c.taskBodyQuotedSeconds.includes(`${c.armBSeconds}`)) {
        push(`ac964.checks.${c.metric}.taskBodyQuotedSeconds`, "the quoted seconds render does not carry both arms");
      }
    }
    const ss = doc?.ac964?.smallSample;
    if (!ss) push("ac964.smallSample", "missing");
    else {
      if (ss.nPerArm !== (ac964Doc.ab?.A?.per_round?.length ?? -1)) push("ac964.smallSample.nPerArm", "disagrees with the source round count");
      if (ss.p95IsMax !== true) push("ac964.smallSample.p95IsMax", "at n=5 the P95 IS the maximum — this must be stated");
      if (ss.p95RankOfN !== ss.nPerArm) push("ac964.smallSample.p95RankOfN", "P95 rank must equal n at n≤20 for nearest rank on this series");
      if (ss.ci !== null) push("ac964.smallSample.ci", "no CI exists in the source; recording one would be fabricated");
      if (typeof ss.ciReason !== "string" || !ss.ciReason.trim()) push("ac964.smallSample.ciReason", "missing");
      if (!Array.isArray(ss.limits) || ss.limits.length < 3) push("ac964.smallSample.limits", "the small-sample limits must be enumerated");
    }
    const comp = doc?.ac964?.concurrencyComposition;
    if (!comp) push("ac964.concurrencyComposition", "missing");
    else {
      for (const arm of ["A", "B"]) {
        const counts = {};
        for (const r of ac964Doc.ab?.[arm]?.per_round ?? []) counts[r.concurrentSuitesRunning] = (counts[r.concurrentSuitesRunning] ?? 0) + 1;
        if (JSON.stringify(comp[arm]?.byRunnerCount) !== JSON.stringify(counts)) push(`ac964.concurrencyComposition.${arm}.byRunnerCount`, "disagrees with the source rounds");
      }
      const cellTotal = (comp.matchedCells ?? []).reduce((s, c) => s + (c.A?.n ?? 0) + (c.B?.n ?? 0), 0);
      const srcTotal = (ac964Doc.ab?.A?.per_round?.length ?? 0) + (ac964Doc.ab?.B?.per_round?.length ?? 0);
      if (cellTotal !== srcTotal) push("ac964.concurrencyComposition.matchedCells", `cell n sum ${cellTotal} ≠ source rounds ${srcTotal}`);
      if (typeof comp.reading !== "string" || !comp.reading.trim()) push("ac964.concurrencyComposition.reading", "missing");
    }
    const v = doc?.ac964?.verdict;
    if (!v) push("ac964.verdict", "missing");
    else {
      if (v.status !== "reproduced-with-limits") push("ac964.verdict.status", `unexpected ${JSON.stringify(v.status)}`);
      if (v.conclusion !== (ac964Doc.ac5_decision?.conclusion ?? null)) push("ac964.verdict.conclusion", "disagrees with the source's decision");
    }
  }

  // AC-965 cross-artifact re-derivation
  const ac965Doc = readJson(path.join(ctx.root, AC965_ARTIFACT_REL));
  if (!ac965Doc) {
    push("ac965", `cannot read ${AC965_ARTIFACT_REL} — not evaluated`);
  } else {
    const block = doc?.ac965;
    if (!block) push("ac965", "missing");
    else {
      const seconds = round((ac965Doc.window.endMs - ac965Doc.window.startMs) / 1000, 3);
      if (block.window?.seconds !== seconds) push("ac965.window.seconds", `${block.window?.seconds} ≠ re-derived ${seconds}`);
      if (block.window?.startIso !== ac965Doc.window.startIso) push("ac965.window.startIso", "disagrees with the source");
      if (block.window?.endIso !== ac965Doc.window.endIso) push("ac965.window.endIso", "disagrees with the source");
      const levels = ac965Doc.levels ?? [];
      if (block.ladder?.levels !== levels.length) push("ac965.ladder.levels", `${block.ladder?.levels} ≠ ${levels.length}`);
      if (levels.length !== AC965_EXPECTED.levels) push("ac965.ladder.levels", `expected ${AC965_EXPECTED.levels} controlled levels`);
      // The source's own `partial` flag is the completeness judgment. The measured steady coverage is
      // compared with the NOMINAL steadyMs and the delta recorded — a sub-interval delta is a sampling
      // artifact (span + median interval), not a silently-relaxed 20-minute criterion.
      for (const l of levels) {
        if (l.partial !== false) push("ac965.ladder", `level ${l.index} is marked partial=${JSON.stringify(l.partial)} — the 20-minute steady criterion is not satisfied`);
        if (l.steadyMs !== AC965_EXPECTED.steadyMsNominal) push("ac965.ladder", `level ${l.index} nominal steadyMs ${l.steadyMs} ≠ ${AC965_EXPECTED.steadyMsNominal}`);
      }
      const recordedCoverage = (block.ladder?.steadyCoverageMs ?? []);
      if (JSON.stringify(recordedCoverage) !== JSON.stringify(levels.map((l) => l.steadyCoverageMs))) {
        push("ac965.ladder.steadyCoverageMs", "disagrees with the source levels");
      }
      const recordedDelta = (block.ladder?.steadyCoverageDeltaMs ?? []);
      const derivedDelta = levels.map((l) => (typeof l.steadyCoverageMs === "number" ? l.steadyCoverageMs - (l.steadyMs ?? 0) : null));
      if (JSON.stringify(recordedDelta) !== JSON.stringify(derivedDelta)) {
        push("ac965.ladder.steadyCoverageDeltaMs", "the recorded coverage-vs-nominal delta disagrees with the source");
      }
      if (block.ladder?.partialLevels !== levels.filter((l) => l.partial === true).length) {
        push("ac965.ladder.partialLevels", "disagrees with the source levels");
      }
      const recordedAccepted = (block.acceptedPerLevel ?? []).map((l) => l.acceptedTasks);
      if (JSON.stringify(recordedAccepted) !== JSON.stringify(levels.map((l) => l.accepted?.acceptedTasks ?? null))) {
        push("ac965.acceptedPerLevel", "accepted tasks disagree with the source");
      }
      for (const l of block.acceptedPerLevel ?? []) {
        const src = levels.find((x) => x.index === l.index);
        if (!src) {
          push(`ac965.acceptedPerLevel.${l.index}`, "level missing from the source");
          continue;
        }
        if (l.perHour !== (src.accepted?.perHour ?? null)) push(`ac965.acceptedPerLevel.${l.index}.perHour`, "disagrees with the source");
        // perHour is derived by the source from UNROUNDED hours; `hours` is recorded to 4dp, so the
        // consistency check carries that rounding tolerance instead of re-deriving a different number.
        const acc = src.accepted?.acceptedTasks ?? null;
        const hours = src.accepted?.hours ?? null;
        if (acc === 0 && l.perHour !== 0) push(`ac965.acceptedPerLevel.${l.index}.perHour`, "0 accepted tasks must give perHour 0");
        if (acc > 0 && hours > 0) {
          if (!(l.perHour > 0)) push(`ac965.acceptedPerLevel.${l.index}.perHour`, "positive accepted tasks with perHour ≤ 0");
          if (Math.abs(acc / l.perHour - hours) > 0.0001) {
            push(`ac965.acceptedPerLevel.${l.index}.perHour`, `acceptedTasks/perHour=${round(acc / l.perHour, 6)} is inconsistent with recorded hours=${hours}`);
          }
        }
        if (l.steadyCoverageMs !== src.steadyCoverageMs) push(`ac965.acceptedPerLevel.${l.index}.steadyCoverageMs`, "disagrees with the source");
      }
      const controlled = Object.entries(ac965Doc.layers ?? {}).filter(([, v]) => v?.complete === true).map(([k]) => k).sort();
      if (JSON.stringify([...(block.controlledLayers ?? [])].sort()) !== JSON.stringify(controlled)) {
        push("ac965.controlledLayers", "disagrees with the source's complete layers");
      }
      const uncontrolled = Object.entries(ac965Doc.layers ?? {}).filter(([, v]) => v?.complete !== true).map(([k]) => k).sort();
      if (JSON.stringify([...(block.uncontrolledLayers ?? [])].sort()) !== JSON.stringify(uncontrolled)) {
        push("ac965.uncontrolledLayers", "disagrees with the source's incomplete layers");
      }
      const tp = block.throughput;
      if (!tp) push("ac965.throughput", "missing");
      else {
        if (tp.inferable !== false) push("ac965.throughput.inferable", "a 66-minute scan with 20-minute steps cannot infer throughput — must be false");
        if (tp.zh !== "不可推断吞吐") push("ac965.throughput.zh", "the explicit 「不可推断吞吐」 marker is missing");
        if (tp.en !== "cannot infer throughput") push("ac965.throughput.en", "the explicit 'cannot infer throughput' marker is missing");
        if (typeof tp.reason !== "string" || tp.reason.length < 40) push("ac965.throughput.reason", "the non-inference must be argued, not asserted");
        if (!Array.isArray(tp.limits) || tp.limits.length < 3) push("ac965.throughput.limits", "sample limits must be enumerated");
        if ((tp.n?.acceptedTasksPerLevelMax ?? 0) > 1) push("ac965.throughput.n.acceptedTasksPerLevelMax", "more than one accepted task per level would change the non-inference argument");
      }
      const safe = block.safety;
      if (!safe) push("ac965.safety", "missing");
      else {
        const allUnsafe = levels.length > 0 && levels.every((l) => l.safety?.verdict === "unsafe");
        if (safe.allLevelsUnsafe !== allUnsafe) push("ac965.safety.allLevelsUnsafe", "disagrees with the source levels");
        if (JSON.stringify(safe.oomKillDelta) !== JSON.stringify(levels.map((l) => l.resources?.oomKillDelta ?? null))) {
          push("ac965.safety.oomKillDelta", "disagrees with the source levels");
        }
      }
      // the scan must remain explicitly non-controlled for the four layers
      for (const layer of AC965_EXPECTED.uncontrolledLayers) {
        if (!(block.uncontrolledLayers ?? []).includes(layer)) push("ac965.uncontrolledLayers", `${layer} must be listed as uncontrolled`);
      }
    }
  }

  // claims + findings + not-evaluated + adr007
  if (doc?.claims?.landedThroughput?.evaluated !== false) {
    push("claims.landedThroughput", "must be not-evaluated: an A/B window lands no tasks, so accepted landed tasks/h is not measurable here");
  }
  if (typeof doc?.claims?.landedThroughput?.reason !== "string" || !doc.claims.landedThroughput.reason.trim()) {
    push("claims.landedThroughput.reason", "missing");
  }
  if (typeof doc?.claims?.suiteFasterIsNotLandedFaster !== "string" || !/does not by itself change/i.test(doc.claims.suiteFasterIsNotLandedFaster)) {
    push("claims.suiteFasterIsNotLandedFaster", "the artifact must state that a faster suite is not a landed-throughput claim");
  }
  const findings = doc?.findings ?? [];
  if (findings.length === 0) push("findings", "at least one hypothesis is expected");
  for (const f of findings) {
    const where = `findings.${f.id ?? "?"}`;
    if (f.status !== "hypothesis") push(where, `status ${JSON.stringify(f.status)} is not hypothesis (preliminary findings only)`);
    if (typeof f.statement !== "string" || !f.statement.trim()) push(where, "statement missing");
    if (typeof f.n !== "object" || f.n === null || Object.keys(f.n).length === 0) push(where, "n missing");
    if (typeof f.unit !== "string" || !f.unit.trim()) push(where, "unit/denominator missing");
    if (typeof f.limits !== "string" || !f.limits.trim()) push(where, "sample limits missing");
  }
  if (!Array.isArray(doc?.notEvaluated) || doc.notEvaluated.length === 0) push("notEvaluated", "missing");
  for (const ne of doc?.notEvaluated ?? []) {
    if (typeof ne.dimension !== "string" || !ne.dimension.trim()) push("notEvaluated[]", "dimension missing");
    if (typeof ne.reason !== "string" || !ne.reason.trim()) push(`notEvaluated.${ne.dimension}`, "reason missing");
    if (typeof ne.source !== "string" || !ne.source.trim()) push(`notEvaluated.${ne.dimension}`, "source missing");
  }
  if (!Array.isArray(doc?.methodLimits) || doc.methodLimits.length === 0) push("methodLimits", "missing");
  if (typeof doc?.adr007?.darkAxis !== "string" || !doc.adr007.darkAxis.trim()) {
    push("adr007.darkAxis", "the ADR-007 dark-axis record is missing from the artifact");
  }
  if (!Array.isArray(doc?.sources) || doc.sources.length === 0) push("sources", "missing");
  for (const s of doc?.sources ?? []) {
    if (typeof s.path !== "string" || !s.path.trim()) push("sources[]", "path missing");
    if (typeof s.role !== "string" || !s.role.trim()) push("sources[]", `role missing for ${s.path}`);
  }

  if (ctx.live) {
    // handled by liveCheck
  } else {
    notEvaluated.push(
      "carrier-derived readings (wall, CPU-seconds, PSI, memory, OOM, concurrency counts) were not re-read: no --carriers argument — run --check --carriers <host dir> for the live arm",
    );
  }
  return { errors, notEvaluated };
}

// ── live arm ──────────────────────────────────────────────────────────────────────────────

function flattenScalars(artifact) {
  const out = {};
  const walk = (val, prefix) => {
    if (val === null || val === undefined) return;
    if (typeof val === "number") out[prefix] = val;
    else if (typeof val === "string") out[prefix] = val;
    else if (Array.isArray(val)) {
      if (val.every((v) => typeof v === "number" || typeof v === "string")) out[prefix] = JSON.stringify(val);
    } else if (typeof val === "object") {
      for (const [k, v] of Object.entries(val)) walk(v, `${prefix}.${k}`);
    }
  };
  walk(artifact.layers, "layers");
  walk(artifact.host, "host");
  return out;
}

export function liveCheck(opts, doc) {
  const errors = [];
  let live;
  try {
    live = rebuild({ ...opts, root: opts.root });
  } catch (e) {
    return { errors: [`live rebuild failed: ${e.message}`] };
  }
  const a = flattenScalars(doc);
  const b = flattenScalars(live);
  for (const k of Object.keys(a)) {
    if (!(k in b)) {
      errors.push(`live: ${k} missing from the live measurement`);
      continue;
    }
    if (a[k] !== b[k]) errors.push(`live: ${k}: artifact=${JSON.stringify(a[k])} ≠ live=${JSON.stringify(b[k])}`);
  }
  // windows must match too
  if (doc.windows?.measured?.start !== live.windows.measured.start || doc.windows?.measured?.end !== live.windows.measured.end) {
    errors.push("live: the measured window differs from the live measurement");
  }
  return { errors };
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────

function usage() {
  return `goal918-suite-resource.mjs — layered suite resource profile (read-only)

Usage:
  node scripts/analysis/goal918-suite-resource.mjs --check [--json] [--carriers <host dir>]
      Validate the checked-in artifact and its cross-artifact re-checks.
      Exit 0 = pass; 1 = violation(s), named; 3 = artifact/source unreadable (not evaluated).
      --carriers <dir> adds the LIVE arm: re-run the measurement and diff every scalar.

  node scripts/analysis/goal918-suite-resource.mjs --rebuild --carriers <host dir> \\
      [--workspace <id, default quay>] [--root <repo root>] [--out <path>]
      Regenerate docs/analysis/goal918-suite-resource.json from the carriers.

The carriers root is a HOST directory containing project roots (<root>/<project>/.quay/…).
A task worktree's .quay is a partial snapshot and is refused (it would fake zeros).`;
}

function parseArgs(argv) {
  const opts = { mode: "check", root: path.resolve(fileURLToPath(import.meta.url), "../../.."), json: false, carriers: null, workspace: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--check") opts.mode = "check";
    else if (a === "--rebuild") opts.mode = "rebuild";
    else if (a === "--json") opts.json = true;
    else if (a === "--carriers") opts.carriers = argv[++i] ?? "";
    else if (a === "--workspace") opts.workspace = argv[++i] ?? "";
    else if (a === "--root") opts.root = path.resolve(argv[++i] ?? ".");
    else if (a === "--out") opts.out = argv[++i] ?? "";
    else if (a === "--help" || a === "-h") return { help: true };
    else {
      console.error(`unknown argument: ${a}\n${usage()}`);
      return null;
    }
  }
  return opts;
}

function main(argv) {
  const opts = parseArgs(argv);
  if (opts === null) return 2;
  if (opts.help) {
    console.log(usage());
    return 0;
  }
  if (opts.mode === "rebuild") {
    if (!opts.carriers) {
      console.error("goal918-suite-resource: --rebuild requires --carriers <host dir>");
      return 2;
    }
    let artifact;
    try {
      artifact = rebuild(opts);
    } catch (e) {
      if (e?.code === "NOT_EVALUATED") {
        console.error(`goal918-suite-resource: not evaluated — ${e.message}`);
        return 3;
      }
      throw e;
    }
    const out = opts.out ? path.resolve(opts.out) : path.join(opts.root, ARTIFACT_REL);
    fs.writeFileSync(out, JSON.stringify(artifact, null, 2) + "\n");
    console.log(
      `goal918-suite-resource: rebuilt ${path.relative(opts.root, out)} — ${artifact.layers.suiteInternal.windowRounds} rounds, ` +
        `${artifact.layers.multiLevel.metrics.projectRoots.value.distinctRootsInNproc128Stratum} project roots, ` +
        `${artifact.findings.length} hypotheses, ${artifact.notEvaluated.length} not-evaluated dimensions`,
    );
    return 0;
  }
  const doc = readJson(path.join(opts.root, ARTIFACT_REL));
  if (!doc) {
    console.error(`goal918-suite-resource: not evaluated — cannot read ${ARTIFACT_REL}`);
    return 3;
  }
  const live = Boolean(opts.carriers);
  const { errors, notEvaluated } = validate(doc, { root: opts.root, live });
  if (live) {
    const arm = liveCheck(opts, doc);
    errors.push(...arm.errors);
  }
  const summary = {
    layers: Object.keys(doc.layers ?? {}),
    rounds: doc.layers?.suiteInternal?.windowRounds ?? null,
    projectRoots: doc.layers?.multiLevel?.metrics?.projectRoots?.value?.distinctRootsInNproc128Stratum ?? null,
    workerTicks: doc.layers?.multiLevel?.metrics?.workerInFlight?.n ?? null,
    ac964: doc.ac964?.verdict ?? null,
    ac965: { throughputInferable: doc.ac965?.throughput?.inferable ?? null, allLevelsUnsafe: doc.ac965?.safety?.allLevelsUnsafe ?? null },
    findings: (doc.findings ?? []).length,
    notEvaluated: (doc.notEvaluated ?? []).length,
    live,
    errors,
      notEvaluated,
  };
  if (opts.json) console.log(JSON.stringify(summary, null, 2));
  if (errors.length) {
    for (const e of errors) console.error(`FAIL ${e}`);
    console.error(`goal918-suite-resource: ${errors.length} violation(s)`);
    return 1;
  }
  if (notEvaluated.length) {
    for (const n of notEvaluated) console.error(`NOT-EVALUATED ${n}`);
    console.log(
      `goal918-suite-resource: PASS on the in-repo readings (${summary.layers.length} layers, ${summary.rounds} rounds, ` +
        `${summary.findings} hypotheses); ${notEvaluated.length} carrier reading(s) not re-read`,
    );
    return 0;
  }
  console.log(`goal918-suite-resource: PASS — every reading was re-read on the live carriers`);
  return 0;
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (invoked) {
  process.exit(main(process.argv.slice(2)));
}
