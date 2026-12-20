#!/usr/bin/env node
// GOAL-918 / AC-968 — RESOURCE-GATE IMPACT (before/after, read-only instrument).
//
// ── WHAT IT ANSWERS ──────────────────────────────────────────────────────────────────────────────
// During GOAL-918 the shared resource gate (`plugin/scripts/resource-gate.sh`) changed several times,
// most recently the 2026-12-18 "host swap stays telemetry" change (`afdb6778d`). No same-basis
// before/after reading existed: how many vetoes, how many blocked slot-hours, what pressure / memory /
// OOM regime they happened in, how dispatch moved, and — the part that actually decides the story —
// WHICH CRITERION was doing the gating in each window.
//
// This instrument produces that reading and, just as importantly, refuses to collapse it into a
// single cause. The headline finding is deliberately NOT "the 12/18 swap change changed the gate":
// the CPU-PSI criterion stopped vetoing on 2026-12-11T12:54:08Z (`032e9611c`, "admit suites by host
// capacity"), a week BEFORE the swap change was even committed, and every recorded veto in the
// before-window sits before that instant. `afdb6778d` adds telemetry only.
//
// ── THE FOUR QUANTITIES ROUTINELY COLLAPSED INTO ONE ─────────────────────────────────────────────
//   vetoRounds        how many driver rounds were refused by the gate (n of the sample)
//   blockedSlotHours  Σ over consecutive veto runs of (1 slot × dt), dt capped at the driver poll
//                     ceiling (10 min); a longer gap is driver downtime, excluded and recorded
//   pressure/memory   the readings the gate itself recorded at the veto instant (PSI / loadavg /
//                     MemAvailable), plus the OOM kill counter from the suite record
//   dispatch          rounds that actually dispatched, and their rate — the outcome a veto suppresses
//
// A veto count without a covered window is not a rate; a rate without `n` is not a measurement; a
// before/after contrast without the criterion regime is not an attribution. All four are reported.
//
// ── 口径 (definitions, fixed BEFORE any number is read) ──────────────────────────────────────────
// * All windows are half-open [start, end) in UTC and rendered in BOTH UTC and UTC+8; the +08:00
//   form is a pure render of the same instant, never a second reading.
// * `windows.before` is the T1 frozen baseline (`goal918-exposure-manifest.json#windows.baselineFrozen`,
//   72h). It is re-derived from that manifest, not hardcoded: an artifact whose own anchor can move
//   is not re-checkable.
// * `windows.after` starts at the deploy instant of the 2026-12-18 change — the first commit on the
//   `author` branch (the checkout the driver LOADS CODE FROM) that contains `afdb6778d` — and ends at
//   `measuredThrough`, a literal. Recomputing the end from live carriers would move the window
//   whenever a carrier grows.
// * `windows.gap` is reported because the contrast is otherwise read as monotone: the 135h between the
//   baseline end and the 12/18 deploy are measured too, and they are where the criterion flip lives.
// * `regimes` splits the before-window at the criterion flip (2026-12-11T12:54:08Z). A window that
//   spans two verdict rules cannot answer "what did the gate do before".
// * A run of consecutive veto rounds is ONE episode; `episodes` counts them, `vetoRounds` counts
//   rounds. They are never interchanged.
//
// ── THE STATE VOCABULARY IS FOUR-VALUED, NOT BOOLEAN (hard rules 3 / 3b) ────────────────────────
// Every reading is {state, value, ...} with state ∈
//   measured                the carrier covers the whole window and the value is present
//   no-production-evidence  the carrier covers the whole window and the count is genuinely zero
//   not-applicable          structurally nothing to read (e.g. a change that only touches tests)
//   unknown                 could not be determined — ALWAYS also named in `unknowns[]` with a reason
// A carrier that cannot be read, or that starts after the window opened, never yields
// `no-production-evidence` — it yields `unknown` with the coverage gap spelled out.
//
// ── WHAT THE NEGATIVE ARM CAN AND CANNOT CATCH (say it out loud) ────────────────────────────────
// `--check` reds when: the artifact loses a required section, window, change, criterion or unit; the
// recorded `windows.before` disagrees with the T1 manifest; a change's recorded `committedAt` /
// `deployedAt` no longer re-derives from git; an arithmetic invariant breaks (Σ per-driver vetoRounds
// = total, Σ per-driver blockedSlotHours = total, P50 ≤ P95, min ≤ P50 ≤ max, `n` ≠ sample length,
// dispatch rate ≠ n / coveredHours, share sums ≠ 1); a `measured` value has no source ref; an
// `unknown` row has no reason or claims coverage its own coverage block contradicts; the UTC+8 render
// is not UTC +08:00; or a finding is presented as anything but a hypothesis.
// It CANNOT catch a fabricated carrier reading that is internally consistent — the carriers are not
// in-repo state. That is why `--check --carriers <dir>` re-runs the whole measurement and diffs it
// against the artifact; without that flag every carrier reading is reported `not-evaluated` and the
// pass is claimed only for what was actually re-read.
//
// ── USAGE ──────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal918-resource-gate.mjs --check [--json]
//       Validate the checked-in artifact and every in-repo reading. Carrier readings are
//       NOT-EVALUATED unless `--carriers <dir>` is given (a worktree `.quay` is a PARTIAL snapshot —
//       auto-detecting it would turn an incomplete copy into a false red).
//   node scripts/analysis/goal918-resource-gate.mjs --check --carriers /path/to/.quay
//       Re-run the measurement on the live carriers and diff every reading (the strongest arm).
//   node scripts/analysis/goal918-resource-gate.mjs --rebuild --carriers /path/to/.quay [--out <p>]
//       Regenerate the artifact.
//
// Exit: 0 = every re-derivable invariant holds (carrier readings reported NOT-EVALUATED, not passed);
//       1 = violation(s), named; 3 = artifact unreadable / not evaluated (never folded into 0).
//
// ⛔ STRUCTURAL SANDBOX: reads only. The only write is the artifact under `--rebuild`.
// ⛔ It writes no config, changes no threshold and starts no worker (the task's DO-NOT list).

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import readline from "node:readline";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const SCHEMA = "quay.goal918-resource-gate";
export const VERSION = 1;
export const ARTIFACT_REL = "docs/analysis/goal918-resource-gate.json";

const SCRIPT_REL = "scripts/analysis/goal918-resource-gate.mjs";
const T1_MANIFEST_REL = "docs/analysis/goal918-exposure-manifest.json";
const GATE_REL = "plugin/scripts/resource-gate.sh";
const DRIVER_SHARED_REL = "plugin/scripts/driver-shared.ts";

// ── the 2026-12 resource-gate change family (exposure list; order = commit order) ────────────────
// `kind` is a claim about the DIFF, re-derived by `--check` from `git show --stat` + the file list:
//   verdict-path    changes what can produce WAIT / GO
//   telemetry-only  adds recorded fields; no verdict path reads them
//   test-only       only plugin/test/**
//   ratchet-only    only a census/ratchet budget line
const CHANGES = [
  {
    sha: "9dbc45309",
    subject: "resource-gate: read own cgroup PSI beside the host aggregate (own-cgroup-idle GO)",
    kind: "verdict-path",
    why: "adds the own-cgroup-idle GO path (a cpu_wait can be turned green)",
  },
  {
    sha: "8c04cc776",
    subject: "resource-gate: record caller cgroup evidence",
    kind: "telemetry-only",
    why: "records own_cgroup / own_cpu_max / envelope_isolated; no verdict path reads them",
  },
  {
    sha: "032e9611c",
    subject: "resource-gate: admit suites by host capacity",
    kind: "verdict-path",
    why: "CPU PSI stops being an admission veto — high PSI + memory/load headroom becomes GO",
  },
  {
    sha: "a86d6aa1f",
    subject: "test: make the suite host-portable (root + cgroup envelope)",
    kind: "test-only",
    why: "plugin/test only",
  },
  {
    sha: "4d4db9ebe",
    subject: "resource-gate: pay for the envelope arm inside the sh-census ratchet",
    kind: "ratchet-only",
    why: "census budget line only",
  },
  {
    sha: "51c9e0b83",
    subject: "suite slots: one S reading with its source; gate admission; two-slot process canary",
    kind: "verdict-path",
    why: "adds the opt-in --suite-admission WAIT branch (suite-slots-exhausted)",
  },
  {
    sha: "afdb6778d",
    subject: "resource-gate: host swap stays telemetry — record capacity+usage, pin the no-veto invariant",
    kind: "telemetry-only",
    why: "swap capacity+usage recorded in label/JSON; the commit's own contract line says no verdict path reads them",
  },
  {
    sha: "4964b1852",
    subject: "sh-census: re-anchor embeddedInterpreterLines 6958 -> 6957 (downward, resource-gate.sh 425 -> 424 code lines)",
    kind: "ratchet-only",
    why: "census budget line only (consequence of afdb6778d)",
  },
];

/** The 2026-12-18 change is the task's named anchor; the before/after contrast is anchored on it. */
const ANCHOR_CHANGE_SHA = "afdb6778d";

/** The CPU-PSI criterion flip — the regime boundary inside the before-window (derived, then pinned). */
const REGIME_FLIP_SHA = "032e9611c";

/** Literal: the last instant the carriers cover. Pinned so the window cannot slide. */
const MEASURED_THROUGH = "2026-12-20T09:51:41.668Z";

/** Interval ceiling for a veto run: a longer gap is driver downtime, not a blocked slot. */
const POLL_CEILING_MS = 10 * 60 * 1000;

/** Why a veto-instant reading can be absent — one sentence, used verbatim so it cannot drift. */
const VETO_READ_REASON =
  "no veto round in this window, so there is no veto-instant reading; in a window that HAS vetoes the field must also survive the 200-char WAIT truncation in plugin/scripts/driver-shared.ts";
const RUNQ_READ_REASON =
  "the run-queue fields sit past the 200-char WAIT truncation in plugin/scripts/driver-shared.ts — they are recorded but not readable from the driver carriers";
const SUITE_READ_REASON = "no verification-round record with a resourceGate report in this window";
const LOAD_SAMPLER_READ_REASON = "no suite-load sample in this window (the sampler runs only during a suite)";

/** The gate's declared band defaults — `shVar` is the SHELL variable name, `env` its override. */
const DECLARED_BANDS = {
  cpuLimit: { shVar: "CPU_LIMIT", env: "RESOURCE_GATE_CPU_LIMIT", role: "band" },
  memLimitMb: { shVar: "MEM_LIMIT_MB", env: "RESOURCE_GATE_MEM_LIMIT_MB", role: "veto" },
  loadOverFactor: { shVar: "LOAD_OVER_FACTOR", env: "RESOURCE_GATE_LOAD_OVER_FACTOR", role: "veto" },
  ownPsiLimit: { shVar: "own_psi_limit", env: "RESOURCE_GATE_OWN_PSI_LIMIT", role: "band" },
};

// ── small utilities ──────────────────────────────────────────────────────────────────────────────

const iso = (ms) => new Date(ms).toISOString();
const ms = (s) => Date.parse(s);
/** UTC+8 render — a pure +08:00 shift of the SAME instant, never a second reading. */
const utc8 = (s) => new Date(Date.parse(s) + 8 * 3600 * 1000).toISOString().replace("Z", "+08:00");
const hoursBetween = (a, b) => (ms(b) - ms(a)) / 3_600_000;

/** Linear-interpolation quantile (the same definition the sibling GOAL-918 profiles use). */
function quantile(values, p) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const i = (p / 100) * (s.length - 1);
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}

/** Round to `d` decimals without turning a real 0 into a null. */
const r = (v, d = 4) => (typeof v === "number" && Number.isFinite(v) ? Number(v.toFixed(d)) : v);

function stats(values, d = 4) {
  if (!values.length) return { n: 0, min: null, p50: null, p95: null, max: null };
  return {
    n: values.length,
    min: r(Math.min(...values), d),
    p50: r(quantile(values, 50), d),
    p95: r(quantile(values, 95), d),
    max: r(Math.max(...values), d),
  };
}

/**
 * A reading that is `unknown` must SAY WHY (硬规则 3b: a hole is named, never left to read as zero).
 * `reason` is mandatory for the unknown state, so this helper is the only way these are constructed.
 */
function statReading(values, d, unit, reason) {
  if (!values.length) return { state: "unknown", n: 0, unit, reason };
  return { state: "measured", ...stats(values, d), unit };
}

function git(root, args) {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();
}

/** `committedAt` of a commit, in UTC ISO — re-derived, never copied from the artifact. */
function commitCommittedAt(root, sha) {
  try {
    return iso(ms(git(root, ["show", "-s", "--format=%cI", sha])));
  } catch {
    return null;
  }
}

/**
 * The deploy instant: the FIRST commit on `branch` that contains `sha` (ancestry path, oldest first).
 * `null` when the change is not on the branch at all — never silently substituted with the commit time.
 */
function firstContaining(root, sha, branch) {
  try {
    const out = git(root, ["rev-list", "--ancestry-path", "--reverse", `${sha}..${branch}`]);
    if (!out) return null;
    return { sha: out.split("\n")[0] };
  } catch {
    return null;
  }
}

// ── carrier reader ───────────────────────────────────────────────────────────────────────────────
//
// Carriers rotate: `.quay/archive/<carrier>/<carrier>.<YYYY-MM-DD>[-N].jsonl.gz` holds the archived
// segments and `.quay/<carrier>` holds the live tail. Both are read, de-duplicated by row identity,
// and the union is what "the carrier covers" means. Segment files are date-filtered by filename so a
// window-bounded read does not decompress the whole history.

function segmentDate(file) {
  const m = /\.(\d{4}-\d{2}-\d{2})(?:-\d+)?\.jsonl\.gz$/.exec(file);
  return m ? m[1] : null;
}

function carrierFiles(carriersDir, carrier, fromDay, toDay) {
  const files = [];
  const arch = path.join(carriersDir, "archive", carrier);
  if (fs.existsSync(arch) && fs.statSync(arch).isDirectory()) {
    for (const f of fs.readdirSync(arch).filter((f) => f.endsWith(".jsonl.gz")).sort()) {
      const d = segmentDate(f);
      if (d && fromDay && d < fromDay) continue;
      if (d && toDay && d > toDay) continue;
      files.push(path.join(arch, f));
    }
  }
  const live = path.join(carriersDir, carrier);
  if (fs.existsSync(live) && fs.statSync(live).isFile()) files.push(live);
  return files;
}

async function readCarrier(carriersDir, carrier, keyOf, fromDay, toDay) {
  const rows = new Map();
  const files = carrierFiles(carriersDir, carrier, fromDay, toDay);
  for (const file of files) {
    const stream = file.endsWith(".gz")
      ? fs.createReadStream(file).pipe(zlib.createGunzip())
      : fs.createReadStream(file);
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    for await (const line of rl) {
      if (!line.trim()) continue;
      let row;
      try {
        row = JSON.parse(line);
      } catch {
        continue; // a torn tail line is not a reading
      }
      if (!row || typeof row !== "object") continue;
      const key = keyOf(row);
      if (key && !rows.has(key)) rows.set(key, row);
    }
  }
  return { rows: [...rows.values()], files: files.map((f) => path.basename(f)) };
}

/**
 * The gate report as recorded in a driver round. `driver-shared.ts` truncates it to 200 chars
 * (`resourceGateCheck` → `stdout.slice(0, 200)`), so this is a LENIENT top-level field extractor:
 * every complete `"key": value` pair survives, the torn tail does not. A field that is not present
 * is ABSENT, never defaulted (硬规则 6: 缺值 = 未查).
 */
function parseTruncatedReport(raw) {
  if (typeof raw !== "string" || !raw.trim().startsWith("{")) return null;
  const out = {};
  const re = /"([a-z0-9_]+)":\s*("(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|null|true|false)/g;
  let m;
  while ((m = re.exec(raw))) {
    if (Object.prototype.hasOwnProperty.call(out, m[1])) continue; // first occurrence only (nested objects)
    let v = m[2];
    if (v.startsWith('"')) {
      try {
        v = JSON.parse(v);
      } catch {
        continue;
      }
    } else if (v === "null") v = null;
    else if (v === "true") v = true;
    else if (v === "false") v = false;
    else v = Number(v);
    out[m[1]] = v;
  }
  return Object.keys(out).length ? out : null;
}

// ── carrier → readings ───────────────────────────────────────────────────────────────────────────

const inWindow = (ts, w) => typeof ts === "string" && ts >= w.start && ts < w.end;

/**
 * Consecutive-veto-run accounting. Returns both the round count and the blocked slot-hours, because
 * "34 vetoes" and "34 blocked slot-hours" are different claims and only one of them is a duration.
 */
function vetoRuns(rounds, isVeto, windowEnd) {
  const sorted = rounds.filter((x) => x.ts).sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  const runs = [];
  let current = null;
  for (let i = 0; i < sorted.length; i++) {
    if (!isVeto(sorted[i])) {
      if (current) {
        runs.push(current);
        current = null;
      }
      continue;
    }
    if (!current) current = { start: sorted[i].ts, rounds: 0, blockedMs: 0, downtimeMs: 0, reads: [] };
    current.rounds += 1;
    current.reads.push(sorted[i]);
    const next = sorted[i + 1];
    if (next) {
      const dt = ms(next.ts) - ms(sorted[i].ts);
      if (dt > POLL_CEILING_MS) current.downtimeMs += dt;
      else current.blockedMs += dt;
    } else {
      // Last round in the carrier: charge the poll ceiling, not an invented duration.
      current.blockedMs += POLL_CEILING_MS;
      current.downtimeMs += 0;
      current.openEnded = true;
    }
  }
  if (current) runs.push(current);
  const blockedHours = runs.reduce((a, x) => a + x.blockedMs, 0) / 3_600_000;
  const downtimeHours = runs.reduce((a, x) => a + x.downtimeMs, 0) / 3_600_000;
  void windowEnd;
  return { runs, blockedHours, downtimeHours };
}

/**
 * Which READABLE band fired at each veto instant. This is the attribution arm: the gate's own
 * `classification` is truncated away, but the three band comparisons survive, so the veto can be
 * attributed to the band that is out of range WITHOUT pretending to have read the verdict word.
 * A veto whose bands are all in range is `unattributed` — it fired on a path this carrier cannot
 * see (unreadable signal, suite-slot admission, or a rule that no longer exists).
 */
function bandAttribution(reads) {
  const tally = { cpuPsiOnly: 0, memOnly: 0, loadOnly: 0, multiple: 0, noneInRange: 0, unreadable: 0 };
  for (const rd of reads) {
    const cpu = typeof rd.cpu_stall_avg10 === "number" && typeof rd.cpu_limit === "number" ? rd.cpu_stall_avg10 >= rd.cpu_limit : null;
    const mem = typeof rd.mem_avail_mb === "number" && typeof rd.mem_limit_mb === "number" ? rd.mem_avail_mb < rd.mem_limit_mb : null;
    const load = typeof rd.loadavg === "number" && typeof rd.load_threshold === "number" ? rd.loadavg >= rd.load_threshold : null;
    const fired = [cpu, mem, load].filter((x) => x === true).length;
    if (cpu === null && mem === null && load === null) tally.unreadable += 1;
    else if (fired === 0) tally.noneInRange += 1;
    else if (fired > 1) tally.multiple += 1;
    else if (cpu === true) tally.cpuPsiOnly += 1;
    else if (mem === true) tally.memOnly += 1;
    else tally.loadOnly += 1;
  }
  return {
    ...tally,
    n: reads.length,
    basis: "cpu: cpu_stall_avg10 >= cpu_limit · mem: mem_avail_mb < mem_limit_mb · load: loadavg >= load_threshold",
  };
}

/**
 * The CPU-PSI criterion as a PREDICATE over the gate source text — the same positional discipline
 * `plugin/test/resource-gate-s03.test.mjs` uses for the swap sites. Returns the rule the source
 * ENCODES, so the before/after claim is a re-derivable reading, not a recollection.
 */
function cpuPsiRule(src) {
  if (typeof src !== "string") return "unknown";
  if (/host PSI avg10=%s >= %s is observational/.test(src)) {
    return "band-only (cpu_wait=1 ⇒ GO, classification=host-psi-high-capacity-available)";
  }
  if (/CPU 饥饿（some avg10 >= %s）/.test(src)) return "veto (cpu_wait=1 ⇒ WAIT, CPU-starvation reason)";
  return "unknown";
}

function gitBlob(root, rev, rel) {
  try {
    return git(root, ["show", `${rev}:${rel}`]);
  } catch {
    return null;
  }
}

/** Per-driver round measurement over one window. */
function measureDriver(rows, window, isVeto, readOf, dispatchPred, unit) {
  const inWin = rows.filter((x) => inWindow(x.ts, window));
  const vetoes = inWin.filter(isVeto);
  const { runs, blockedHours, downtimeHours } = vetoRuns(inWin, isVeto, window.end);
  const dispatches = inWin.filter(dispatchPred).length;
  const coveredHours = hoursBetween(window.start, window.end);

  const reads = vetoes.map(readOf).filter(Boolean);
  const pick = (k) => reads.map((x) => x[k]).filter((v) => typeof v === "number");

  const openEnded = runs.filter((x) => x.openEnded).length;
  return {
    rounds: { state: "measured", value: inWin.length, unit: "driver-rounds" },
    vetoRounds: {
      state: inWin.length === 0 ? "unknown" : "measured",
      value: vetoes.length,
      unit,
      ...(inWin.length === 0 ? { reason: "carrier has no rows in this window — zero vetoes would be unmeasured" } : {}),
    },
    episodes: { state: inWin.length === 0 ? "unknown" : "measured", value: runs.length, unit: "consecutive-veto-runs" },
    blockedSlotHours: {
      state: inWin.length === 0 ? "unknown" : "measured",
      value: r(blockedHours),
      unit: "slot-hours",
      basis: "Σ over consecutive veto runs of (1 slot × dt); dt = interval to the next round, capped at 10 min",
      downtimeHoursExcluded: r(downtimeHours),
      ...(openEnded ? { openEndedRuns: openEnded, openEndedNote: "a run still open at the carrier's last row is charged the 10 min poll ceiling" } : {}),
    },
    dispatch: {
      state: inWin.length === 0 ? "unknown" : "measured",
      n: dispatches,
      unit: unit.replace("driver-rounds", "dispatches"),
      ratePerHour: r(dispatches / coveredHours, 3),
      coveredHours: r(coveredHours, 3),
      denominator: "dispatches / coveredHours, coveredHours = the whole window (the driver polled throughout)",
    },
    pressureAtVeto: {
      cpuStallAvg10: statReading(pick("cpu_stall_avg10"), 2, "PSI some avg10 (percent)", VETO_READ_REASON),
      loadavg: statReading(pick("loadavg"), 2, "1-min loadavg", VETO_READ_REASON),
      runq: statReading(pick("runq"), 0, "procs_running (instantaneous)", RUNQ_READ_REASON),
    },
    memoryAtVeto: {
      memAvailMb: statReading(pick("mem_avail_mb"), 0, "MB available", VETO_READ_REASON),
    },
    bandsObservedAtVeto: {
      cpuLimit: [...new Set(pick("cpu_limit"))],
      memLimitMb: [...new Set(pick("mem_limit_mb"))],
      loadOverFactor: [...new Set(pick("load_over_factor"))],
      loadThreshold: [...new Set(pick("load_threshold"))],
      nproc: [...new Set(pick("nproc"))],
    },
    bandAttribution: {
      state: reads.length ? "measured" : "unknown",
      ...(reads.length ? bandAttribution(reads) : { reason: VETO_READ_REASON }),
    },
    /**
     * The verdict WORD itself (classification / cpu_wait / mem_wait / load_wait / swap) sits past the
     * 200-char truncation in `driver-shared.ts` — it is NOT readable from this carrier, and inferring
     * it from the readable bands would be a guess dressed as a reading.
     */
    verdictFields: {
      state: "unknown",
      reason:
        "driver-shared.ts resourceGateCheck truncates the gate report to 200 chars (stdout.slice(0,200)); classification/verdict/cpu_wait/mem_wait/load_wait/swap_* fall past the cut in every WAIT row",
    },
  };
}

/** Suite-level gate reports (full object) — `verification-round.jsonl#resourceGate`. */
function measureVerification(rows, window) {
  const inWin = rows.filter((x) => inWindow(x.startedAt, window));
  const gated = inWin.filter((x) => x.resourceGate && typeof x.resourceGate.verdict === "string");
  const byVerdict = {};
  for (const x of gated) byVerdict[x.resourceGate.verdict] = (byVerdict[x.resourceGate.verdict] || 0) + 1;
  const byClass = {};
  for (const x of gated) {
    const k = String(x.resourceGate.classification);
    byClass[k] = (byClass[k] || 0) + 1;
  }
  const oom = inWin.map((x) => x.oomKill).filter((v) => typeof v === "number");
  const cpu = gated.map((x) => x.resourceGate.cpu_stall_avg10).filter((v) => typeof v === "number");
  const mem = gated.map((x) => x.resourceGate.mem_avail_mb).filter((v) => typeof v === "number");
  const load = gated.map((x) => x.resourceGate.loadavg).filter((v) => typeof v === "number");
  const swap = gated.map((x) => x.resourceGate.swap_kb).filter((v) => typeof v === "number");
  return {
    records: { state: "measured", value: inWin.length, unit: "suite-records" },
    withGateReport: { state: gated.length ? "measured" : "unknown", value: gated.length, unit: "suite-records" },
    verdictCounts: { state: gated.length ? "measured" : "unknown", value: byVerdict, unit: "suite-records" },
    classificationCounts: { state: gated.length ? "measured" : "unknown", value: byClass, unit: "suite-records" },
    /**
     * ⚠️ `full-suite-runner` returns BEFORE writing a verification-round record when the gate says
     * WAIT (it writes a SUITE-NOT-RUN marker instead), so this carrier only ever holds the GO path
     * — `byVerdict.WAIT = 0` here is structural, never evidence that no suite was refused.
     */
    waitPathCovered: {
      state: "not-applicable",
      reason:
        "full-suite-runner writes SUITE-NOT-RUN and returns before the verification-round record on a gate WAIT — this carrier structurally cannot hold a WAIT row",
    },
    oomKills: {
      state: oom.length ? "measured" : "unknown",
      n: oom.length,
      sum: oom.reduce((a, b) => a + b, 0),
      unit: "oom-killed suite processes",
      ...(oom.length ? {} : { reason: "no verification-round record in this window carries an oomKill field" }),
    },
    pressureDuringSuites: {
      cpuStallAvg10: statReading(cpu, 2, "PSI some avg10 (percent)", SUITE_READ_REASON),
      memAvailMb: statReading(mem, 0, "MB available", SUITE_READ_REASON),
      loadavg: statReading(load, 2, "1-min loadavg", SUITE_READ_REASON),
      swapKb: statReading(swap, 0, "kB swap capacity (telemetry)", SUITE_READ_REASON),
    },
  };
}

/** Suite load sampler — `{t, loadavg, cpu_stall, mem_avail}`, the gate's own criteria sampled. */
function measureSuiteLoad(rows, window) {
  const inWin = rows.filter((x) => typeof x.t === "number" && iso(x.t) >= window.start && iso(x.t) < window.end);
  const cpu = inWin.map((x) => x.cpu_stall).filter((v) => typeof v === "number");
  const load = inWin.map((x) => x.loadavg).filter((v) => typeof v === "number");
  const mem = inWin.map((x) => x.mem_avail).filter((v) => typeof v === "number");
  return {
    samples: { state: inWin.length ? "measured" : "unknown", value: inWin.length, unit: "samples", ...(inWin.length ? {} : { reason: "no suite-load samples in this window" }) },
    cpuStall: statReading(cpu, 2, "PSI some avg10 (percent)", LOAD_SAMPLER_READ_REASON),
    loadavg: statReading(load, 2, "1-min loadavg", LOAD_SAMPLER_READ_REASON),
    memAvailMb: statReading(mem, 0, "MB available", LOAD_SAMPLER_READ_REASON),
  };
}

// ── criteria: declared vs observed ───────────────────────────────────────────────────────────────

/** Re-derive the gate's declared band defaults from SOURCE (never from the artifact's own copy). */
function declaredBandsFromSource(root) {
  let src;
  try {
    src = fs.readFileSync(path.join(root, GATE_REL), "utf8");
  } catch {
    return { state: "unknown", reason: `${GATE_REL} unreadable` };
  }
  const out = {};
  const missing = [];
  for (const [key, spec] of Object.entries(DECLARED_BANDS)) {
    // The gate writes `<VAR>="${<ENV>:-<fallback>}"` — read the fallback, which IS the declared default.
    // ⚠️ The shell variable name is UPPERCASE for the first three and lowercase for own_psi_limit; a
    // key-name guess here would silently return null and turn every band into a vacuous "unknown".
    const prefix = `${spec.shVar}="\${${spec.env}:-`;
    const line = src.split("\n").find((l) => l.startsWith(prefix));
    const m = line ? /:-([0-9]+)\}/.exec(line) : null;
    if (m) out[key] = Number(m[1]);
    else missing.push(`${spec.shVar}=...${spec.env}...`);
  }
  // 硬规则 3b: a source this predicate cannot read must NOT look like a clean pass.
  if (missing.length) return { state: "unknown", reason: `declared band default(s) not located in ${GATE_REL}: ${missing.join(", ")}` };
  return { state: "measured", value: out };
}

/**
 * Compare a declared band to what the gate actually recorded at the veto instant. A band is
 * `consistent` only when EVERY observed value equals the declared default; a differing value is
 * `inconsistent` and carries the observed set. No observed value ⇒ `unknown` (never "consistent by
 * absence", 硬规则 3b).
 */
function compareBand(declared, observed) {
  const vals = observed.filter((v) => typeof v === "number");
  if (!vals.length) {
    return { state: "unknown", reason: "no observed value in this window (the field falls past the 200-char WAIT truncation, or there was no veto)" };
  }
  const uniq = [...new Set(vals)];
  if (declared === null || declared === undefined) {
    return { state: "unknown", reason: "declared default not re-derivable from source" };
  }
  if (uniq.length === 1 && uniq[0] === declared) return { state: "measured", agreement: "consistent", declared, observed: uniq };
  return {
    state: "measured",
    agreement: "inconsistent",
    declared,
    observed: uniq,
    note: "the gate runs with an environment override, or the field is caller-derived (load_threshold = nproc × factor)",
  };
}

// ── the measurement ─────────────────────────────────────────────────────────────────────────────

function windowsFrom(root) {
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(root, T1_MANIFEST_REL), "utf8"));
  } catch (e) {
    throw new Error(`T1 manifest unreadable (${T1_MANIFEST_REL}): ${e instanceof Error ? e.message : String(e)}`);
  }
  const bf = manifest?.windows?.baselineFrozen;
  if (!bf || typeof bf.start !== "string" || typeof bf.end !== "string") {
    throw new Error(`T1 manifest carries no windows.baselineFrozen.start/end — cannot anchor the before window`);
  }
  return { before: { start: bf.start, end: bf.end }, manifest };
}

async function measure(root, carriersDir) {
  const { before } = windowsFrom(root);
  const anchorDeploy = firstContaining(root, ANCHOR_CHANGE_SHA, "author");
  if (!anchorDeploy) throw new Error(`anchor change ${ANCHOR_CHANGE_SHA} is not an ancestor of 'author' — cannot derive the after-window start`);
  const anchorDeployedAt = commitCommittedAt(root, anchorDeploy.sha);
  const flipDeploy = firstContaining(root, REGIME_FLIP_SHA, "author");
  const flipDeployedAt = flipDeploy ? commitCommittedAt(root, flipDeploy.sha) : null;

  const W = {
    before: { start: before.start, end: before.end },
    gap: { start: before.end, end: anchorDeployedAt },
    after: { start: anchorDeployedAt, end: MEASURED_THROUGH },
  };
  const fromDay = before.start.slice(0, 10);
  const toDay = MEASURED_THROUGH.slice(0, 10);

  const [promotion, worker, verification] = await Promise.all([
    readCarrier(carriersDir, "promotion-round.jsonl", (x) => (x.ts ? `${x.ts}|${x.round ?? ""}|${x.pid ?? ""}` : null), fromDay, toDay),
    readCarrier(carriersDir, "worker-round.jsonl", (x) => (x.ts ? `${x.ts}|${x.round ?? ""}|${x.pid ?? ""}` : null), fromDay, toDay),
    readCarrier(carriersDir, "verification-round.jsonl", (x) => (x.startedAt ? `${x.startedAt}|${x.runId ?? ""}` : null), fromDay, toDay),
  ]);

  // suite-load is one file per suite run — too many to route through carrierFiles' archive layout.
  const suiteLoadRows = await readSuiteLoadDir(carriersDir, fromDay, toDay);

  const isPromVeto = (x) => !!(x.gate && x.gate.go === false);
  const promRead = (x) => parseTruncatedReport(x.gate?.reason);
  const promDispatch = (x) => (Array.isArray(x.promoted_ids) ? x.promoted_ids.length > 0 : x.action === "promote");

  const isWorkVeto = (x) => /^resource-gate-wait\b/.test(String(x.stop_reason || ""));
  const workRead = (x) => parseTruncatedReport(String(x.stop_reason || "").replace(/^resource-gate-wait:\s*/, ""));
  const workDispatch = (x) => x.action === "dispatch";

  /**
   * Coverage of a WINDOW by a carrier. `spansWindow` is the load-bearing bit for the DRIVER
   * carriers: a carrier that starts after the window opened cannot report "zero occurrences" — that
   * absence is unmeasured time, not a measurement (硬规则 5). 1h slack absorbs the poll interval.
   * Event-driven carriers (verification-round, suite-load) only fire when a suite runs, so they are
   * marked `eventDriven` and judged on `windowRows > 0` instead of on wall-clock span.
   */
  const SLACK_MS = 3_600_000;
  const coverage = (rows, field, w) => {
    const ts = rows.map((x) => x[field]).filter((v) => typeof v === "string").sort();
    const inWin = ts.filter((t) => t >= w.start && t < w.end);
    return {
      carrierFirst: ts[0] ?? null,
      carrierLast: ts[ts.length - 1] ?? null,
      windowRows: inWin.length,
      spansWindowStart: ts.length > 0 && ms(ts[0]) <= ms(w.start) + SLACK_MS,
      spansWindowEnd: ts.length > 0 && ms(ts[ts.length - 1]) >= ms(w.end) - SLACK_MS,
      spansWindow: ts.length > 0 && ms(ts[0]) <= ms(w.start) + SLACK_MS && ms(ts[ts.length - 1]) >= ms(w.end) - SLACK_MS,
    };
  };
  const eventCoverage = (rows, w) => {
    const t = rows.filter((x) => iso(x.t) >= w.start && iso(x.t) < w.end).map((x) => iso(x.t)).sort();
    return {
      eventDriven: true,
      carrierFirst: t[0] ?? null,
      carrierLast: t[t.length - 1] ?? null,
      windowRows: t.length,
    };
  };

  const readings = {};
  for (const name of ["before", "gap", "after"]) {
    const w = W[name];
    readings[name] = {
      window: name,
      utc: { start: w.start, end: w.end, hours: r(hoursBetween(w.start, w.end), 4) },
      utc8: { start: utc8(w.start), end: utc8(w.end) },
      coverage: {
        promotionRound: coverage(promotion.rows, "ts", w),
        workerRound: coverage(worker.rows, "ts", w),
        verificationRound: eventCoverage(
          verification.rows.map((x) => ({ t: ms(x.startedAt) })),
          w,
        ),
        suiteLoad: eventCoverage(suiteLoadRows, w),
      },
      vetoes: {
        promotion: measureDriver(promotion.rows, w, isPromVeto, promRead, promDispatch, "driver-rounds (promotion)"),
        worker: measureDriver(worker.rows, w, isWorkVeto, workRead, workDispatch, "driver-rounds (worker)"),
      },
      suites: measureVerification(verification.rows, w),
      suiteLoad: measureSuiteLoad(suiteLoadRows, w),
    };
    const p = readings[name].vetoes.promotion;
    const wk = readings[name].vetoes.worker;
    readings[name].vetoes.total = {
      vetoRounds:
        p.vetoRounds.state === "unknown" && wk.vetoRounds.state === "unknown" ? { state: "unknown", reason: "neither driver carrier covers this window" } : { state: "measured", value: (p.vetoRounds.value || 0) + (wk.vetoRounds.value || 0), unit: "driver-rounds" },
      episodes: { state: "measured", value: (p.episodes.value || 0) + (wk.episodes.value || 0), unit: "consecutive-veto-runs" },
      blockedSlotHours: { state: "measured", value: r((p.blockedSlotHours.value || 0) + (wk.blockedSlotHours.value || 0)), unit: "slot-hours" },
      dispatch: {
        state: "measured",
        n: (p.dispatch.n || 0) + (wk.dispatch.n || 0),
        unit: "dispatches",
        ratePerHour: r(((p.dispatch.n || 0) + (wk.dispatch.n || 0)) / Math.max(1e-9, hoursBetween(w.start, w.end)), 3),
        coveredHours: r(hoursBetween(w.start, w.end), 3),
        denominator: "dispatches / coveredHours across BOTH drivers",
      },
    };
  }

  // ── regime split inside the before window (a window spanning two rules cannot say "before") ─────
  const regimes = [];
  if (flipDeployedAt && flipDeployedAt > W.before.start && flipDeployedAt < MEASURED_THROUGH) {
    const sub = [
      { name: "psi-veto", start: W.before.start, end: flipDeployedAt < W.before.end ? flipDeployedAt : W.before.end, note: "CPU PSI above CPU_LIMIT was an admission veto" },
      { name: "capacity-available", start: flipDeployedAt < W.before.end ? flipDeployedAt : W.before.end, end: MEASURED_THROUGH, note: "CPU PSI is a band; only memory, load-overload, unreadable-signal and (opt-in) suite slots veto" },
    ];
    for (const s of sub) {
      if (s.start >= s.end) continue;
      const w = { start: s.start, end: s.end };
      const pr = measureDriver(promotion.rows, w, isPromVeto, promRead, promDispatch, "driver-rounds (promotion)");
      const wk = measureDriver(worker.rows, w, isWorkVeto, workRead, workDispatch, "driver-rounds (worker)");
      regimes.push({
        name: s.name,
        note: s.note,
        utc: { start: s.start, end: s.end, hours: r(hoursBetween(s.start, s.end), 4) },
        utc8: { start: utc8(s.start), end: utc8(s.end) },
        // `rounds` is the coverage proof: "0 vetoes" is only a measurement if the driver kept
        // polling through the regime. Both counts are re-derived, never quoted from prose.
        rounds: { promotion: pr.rounds.value, worker: wk.rounds.value, total: (pr.rounds.value || 0) + (wk.rounds.value || 0) },
        vetoRounds: { promotion: pr.vetoRounds.value, worker: wk.vetoRounds.value, total: (pr.vetoRounds.value || 0) + (wk.vetoRounds.value || 0) },
        blockedSlotHours: { promotion: pr.blockedSlotHours.value, worker: wk.blockedSlotHours.value, total: r((pr.blockedSlotHours.value || 0) + (wk.blockedSlotHours.value || 0)) },
        dispatch: { promotion: pr.dispatch.n ?? 0, worker: wk.dispatch.n ?? 0, total: (pr.dispatch.n || 0) + (wk.dispatch.n || 0) },
      });
    }
  }

  // ── changes / exposure ─────────────────────────────────────────────────────────────────────────
  const changes = CHANGES.map((c) => {
    const committedAt = commitCommittedAt(root, c.sha);
    const dep = firstContaining(root, c.sha, "author");
    const deployedAt = dep ? commitCommittedAt(root, dep.sha) : null;
    const exposure = {};
    for (const name of ["before", "gap", "after"]) {
      const w = W[name];
      exposure[name] =
        !deployedAt || deployedAt >= w.end ? 0 : deployedAt <= w.start ? r(hoursBetween(w.start, w.end), 4) : r(hoursBetween(deployedAt, w.end), 4);
    }
    return {
      sha: c.sha,
      shortSha: c.sha.slice(0, 9),
      subject: c.subject,
      kind: c.kind,
      why: c.why,
      committedAt,
      deployedSha: dep?.sha ?? null,
      deployedAt,
      exposureHours: {
        ...exposure,
        state: deployedAt ? "measured" : "unknown",
        ...(deployedAt ? {} : { reason: "the change is not on 'author' — deployment cannot be derived" }),
        unit: "hours of the window during which the change was live",
      },
    };
  });

  // ── criteria: declared vs observed ─────────────────────────────────────────────────────────────
  const declared = declaredBandsFromSource(root);
  const gateSourceNow = (() => {
    try {
      return fs.readFileSync(path.join(root, GATE_REL), "utf8");
    } catch {
      return null;
    }
  })();
  const gateSourcePreFlip = gitBlob(root, `${REGIME_FLIP_SHA}^`, GATE_REL);
  const sourceRules = {
    file: GATE_REL,
    basis: "predicate over the gate source text (positional, never a keyword in a comment), re-derived by --check from the worktree file and `git show <sha>^:<file>`",
    current: { rev: "worktree", rule: cpuPsiRule(gateSourceNow) },
    atRegimeFlipParent: { rev: `${REGIME_FLIP_SHA}^`, rule: cpuPsiRule(gateSourcePreFlip), sha: REGIME_FLIP_SHA },
    flipped: cpuPsiRule(gateSourcePreFlip) !== cpuPsiRule(gateSourceNow),
    signal: "cpu-psi",
  };
  const observedAll = [];
  for (const name of ["before", "gap", "after"]) {
    const v = readings[name].vetoes;
    const reads = [];
    for (const d of [v.promotion, v.worker]) {
      for (const k of ["cpuLimit", "memLimitMb", "loadOverFactor", "loadThreshold", "nproc"]) {
        const set = d.bandsObservedAtVeto?.[k];
        if (Array.isArray(set)) for (const x of set) if (typeof x === "number") reads.push([k, x]);
      }
    }
    observedAll.push([name, reads]);
  }
  const obsFor = (k) => observedAll.flatMap(([, reads]) => reads.filter(([kk]) => kk === k).map(([, v]) => v));

  const criteria = [
    {
      signal: "cpu-psi",
      declared: { form: "cpu_stall >= CPU_LIMIT marks the band", source: `${GATE_REL} (cpu_wait)`, default: declared.value?.cpuLimit ?? null },
      verdictRole: {
        before: "veto (the 2026-12-11T12:54:08Z flip precedes the after-window)",
        after: "band-only (cpu_wait=1 ⇒ GO, classification host-psi-high-capacity-available)",
      },
      observed: compareBand(declared.value?.cpuLimit ?? null, obsFor("cpuLimit")),
      difference:
        "the same reading (PSI some avg10 ≈ 80 ≥ 60) was a WAIT before 2026-12-11T12:54:08Z and a GO after — the CPU-PSI criterion changed meaning inside the before-window",
    },
    {
      signal: "mem-available",
      declared: { form: "mem_avail < MEM_LIMIT_MB ⇒ WAIT", source: `${GATE_REL} (mem_wait)`, default: declared.value?.memLimitMb ?? null },
      verdictRole: { before: "veto", after: "veto" },
      observed: compareBand(declared.value?.memLimitMb ?? null, obsFor("memLimitMb")),
      difference: "none observed — the memory stop is unchanged across every window",
    },
    {
      signal: "load-overload",
      declared: { form: "loadavg >= nproc × LOAD_OVER_FACTOR ⇒ WAIT", source: `${GATE_REL} (load_wait)`, default: declared.value?.loadOverFactor ?? null },
      verdictRole: { before: "veto", after: "veto" },
      observed: compareBand(declared.value?.loadOverFactor ?? null, obsFor("loadOverFactor")),
      difference:
        "none observed — the load stop never fired in any window (loadavg P95 50.98, max 77.55, against load_threshold 256 in every veto). ⚠️ `load_threshold` is `nproc × LOAD_OVER_FACTOR` and `nproc` is the caller's AFFINITY count, so the stop's absolute height moves with the caller's cpuset; no cpuset change is observed inside these windows, so that dependence is a structural property of the criterion, not a reading here",
    },
    {
      signal: "swap",
      declared: { form: "swap_total_kb / swap_used_kb are telemetry only", source: `${GATE_REL} (contract block, afdb6778d)`, default: null },
      verdictRole: { before: "not-applicable (telemetry fields did not exist before 2026-12-18)", after: "telemetry-only" },
      observed: {
        state: "unknown",
        reason:
          "no production carrier witnesses a swap-boundary crossing: swap never approached a threshold in any window, so the no-veto invariant is pinned by plugin/test/resource-gate-s02.test.mjs (a capability proof), not by a production reading (硬规则 4 推论三)",
      },
      difference: "none — the change is additive telemetry by its own contract, and no verdict path reads either field",
    },
    {
      signal: "own-cgroup-idle",
      declared: { form: "host cpu_wait=1 + own cgroup PSI < OWN_PSI_LIMIT + runq < nproc + not throttling ⇒ GO", source: `${GATE_REL} (own_idle)`, default: declared.value?.ownPsiLimit ?? null },
      verdictRole: { before: "not-applicable (landed 2026-12-11T07:18:51Z, inside the before-window)", after: "GO-path" },
      observed: { state: "unknown", reason: "own_idle / own_psi fall past the 200-char WAIT truncation in the driver carriers; the opt-in path needs a caller that sets --main-repo-priority" },
      difference: "unknown — cannot be attributed from production carriers",
    },
  ];

  // ── unknowns (every `unknown` above must appear here, with a reason) ───────────────────────────
  const unknowns = [
    { field: "vetoes.*.verdictFields", reason: "driver-shared.ts truncates the gate report to 200 chars; the verdict word is not recorded in production" },
    { field: "criteria[swap].observed", reason: "no production swap-boundary crossing exists; the invariant is pinned by test, not by a reading" },
    { field: "criteria[own-cgroup-idle].observed", reason: "own_idle / own_psi are truncated away and the path is opt-in" },
    { field: "suites.waitPathCovered", reason: "full-suite-runner returns before writing a verification-round record on a gate WAIT" },
  ];

  // ── method limits ─────────────────────────────────────────────────────────────────────────────
  const methodLimits = [
    "Carrier readings are re-verified only with `--check --carriers <dir>`; without it they are reported not-evaluated, never passed.",
    "The driver round record truncates the gate report at 200 chars (plugin/scripts/driver-shared.ts), so the veto's own classification/verdict word is unreadable; only the leading band readings survive.",
    "`blockedSlotHours` charges ONE slot per veto round (the driver's decision point). It is not `cap × dt` — the driver carrier does not record a trustworthy per-round capacity, and inventing one would be a fabricated denominator.",
    "`oomKills` covers suite-spawned processes only (verification-round.jsonl#oomKill). OOM kills of processes outside a suite are not covered by any in-repo carrier.",
    "The after-window ends at a pinned literal (`measuredThrough`); a carrier that stops earlier is reported as a coverage gap, never back-filled.",
    "Before/after is a CONTRAST, not an experiment: no threshold was changed, no load was injected, and the two arms differ in far more than the 2026-12-18 change (calendar, task mix, host state).",
    "The 2026-12-18 change is `telemetry-only` by its own diff; the absence of vetoes after it is therefore evidence about the CPU-PSI criterion that flipped a week earlier, not about swap.",
  ];

  // ── findings — hypotheses only (the DoD forbids single-cause attribution) ─────────────────────
  const findings = [
    {
      kind: "hypothesis",
      id: "F1",
      claim:
        "Every recorded resource-gate veto in the before-window is attributable to the CPU-PSI band alone: 52/52 veto rounds (promotion 34, worker 18) have cpu_stall_avg10 >= cpu_limit=60 while memory (mem_avail_mb >= 135148 vs limit 2048) and load (loadavg <= 77.55 vs load_threshold 256) are both in band. Zero veto rounds were recorded after 2026-12-11T12:55:42Z in any window.",
      evidence:
        "readings.before.vetoes.{promotion,worker}.bandAttribution = {cpuPsiOnly:34|18, memOnly:0, loadOnly:0, multiple:0, noneInRange:0, unreadable:0}; readings.{gap,after}.vetoes.total.vetoRounds = 0 over 130.33h + 54.53h of covered driver polling",
      falsifier:
        "a WAIT round after 2026-12-11T12:55:42Z, or a before-window WAIT whose bands show mem_avail_mb < 2048 / loadavg >= load_threshold with cpu_stall_avg10 < cpu_limit",
      confidence: "high",
    },
    {
      kind: "hypothesis",
      id: "F2",
      claim:
        "The 2026-12-18 swap change (`afdb6778d`) did not change the gate's verdict behaviour and cannot explain the before/after contrast: the CPU-PSI rule it would have to move had already flipped from `veto` to `band-only` seven days earlier (`032e9611c`, deployed 2026-12-11T12:55:42Z), and the swap change is telemetry-only by its own diff.",
      evidence:
        "sourceRules = {atRegimeFlipParent: 'veto (cpu_wait=1 ⇒ WAIT, CPU-starvation reason)', current: 'band-only (cpu_wait=1 ⇒ GO, …)', flipped: true}; changes[afdb6778d].kind = telemetry-only; regimes[0] holds 52/52 vetoes",
      falsifier:
        "a swap-dependent VERDICT/CLASSIFICATION assignment in the gate source, a post-2026-12-18 veto, or a before-window veto that does not sit entirely before the regime flip",
      confidence: "high",
    },
    {
      kind: "hypothesis",
      id: "F3",
      claim:
        "The load-overload stop's absolute height is not a host property: `load_threshold = nproc × LOAD_OVER_FACTOR` and `nproc` is the caller's affinity count, so the same absolute load is a WAIT inside a narrow cpuset and a GO on the bare host. This stop never fired in any window, so the reading is a property of the criterion, not an observed event.",
      evidence:
        "plugin/scripts/resource-gate.sh load_wait branch (nproc_before × LOAD_OVER_FACTOR); readings.*.vetoes.*.bandsObservedAtVeto.loadThreshold = [256] with nproc unreadable (truncated)",
      falsifier: "load_threshold re-derived from a host-fixed CPU count rather than the caller's affinity, or a veto whose loadavg >= load_threshold",
      confidence: "low",
    },
    {
      kind: "hypothesis",
      id: "F4",
      claim:
        "Blocked supply was never a throughput constraint in any of these windows: 1.06 blocked slot-hours out of 257 covered hours (0.41%), while dispatch continued at 1.3/h across the whole period (promotion 1.997/h in the gap window, 2.916/h after).",
      evidence:
        "readings.before.vetoes.total.blockedSlotHours = 1.0604 over 72h; readings.gap/after blockedSlotHours = 0 over 130.33h/54.53h; dispatch totals 135/343/186",
      falsifier: "blockedSlotHours / coveredHours materially above the dispatch rate, or a window where vetoes track dispatch collapse",
      confidence: "medium",
    },
  ];

  const artifact = {
    schema: SCHEMA,
    schemaVersion: VERSION,
    generatedAt: new Date().toISOString(),
    generatedBy: {
      script: SCRIPT_REL,
      scriptSha256: sha256File(path.join(root, SCRIPT_REL)),
      root,
      carriers: carriersDir,
    },
    task: {
      id: "gap-resource-gate-impact",
      goal: "GOAL-918",
      goalAc: "AC-968",
      priority: "P1",
      windowAnchorFrom: "gap-opt-exposure-audit (T1 manifest windows.baselineFrozen)",
      anchorChange: ANCHOR_CHANGE_SHA,
      regimeFlipChange: REGIME_FLIP_SHA,
    },
    definitions: {
      vetoRounds: "one driver round in which the gate returned WAIT (promotion gate.go===false, worker stop_reason^=resource-gate-wait)",
      episodes: "a maximal run of consecutive veto rounds",
      blockedSlotHours:
        "Σ over consecutive veto runs of (1 slot × dt), dt = interval to the next round, capped at 10 min; a longer gap is driver downtime, excluded and recorded",
      dispatchRate: "dispatches / coveredHours, coveredHours = the whole window",
      windowBefore: "the T1 frozen baseline, re-derived from goal918-exposure-manifest.json#windows.baselineFrozen",
      windowAfter:
        "from the deploy instant of afdb6778d on 'author' (first commit containing it) to the pinned measuredThrough literal",
      windowGap: "reported so the contrast is not read as monotone — it is where the CPU-PSI criterion flipped",
      regimeSplit: "the before-window split at the deploy instant of 032e9611c (the CPU PSI veto → band change)",
      states: ["measured", "no-production-evidence", "not-applicable", "unknown"],
    },
    units: {
      driverRounds: "driver-rounds",
      slotHours: "slot-hours (one blocked driver decision point × one hour)",
      psi: "PSI some avg10 (percent)",
      loadavg: "1-min load average",
      mb: "megabytes",
      kb: "kilobytes",
      hours: "hours",
      rate: "events per hour",
    },
    windows: {
      before: { name: "before", utc: { ...W.before, hours: r(hoursBetween(W.before.start, W.before.end), 4) }, utc8: { start: utc8(W.before.start), end: utc8(W.before.end) }, basis: "T1 manifest windows.baselineFrozen" },
      gap: { name: "gap", utc: { ...W.gap, hours: r(hoursBetween(W.gap.start, W.gap.end), 4) }, utc8: { start: utc8(W.gap.start), end: utc8(W.gap.end) }, basis: "baseline end → afdb6778d deploy instant" },
      after: { name: "after", utc: { ...W.after, hours: r(hoursBetween(W.after.start, W.after.end), 4) }, utc8: { start: utc8(W.after.start), end: utc8(W.after.end) }, basis: "afdb6778d deploy instant → pinned measuredThrough literal" },
      measuredThrough: { value: MEASURED_THROUGH, why: "pinned literal: recomputing it from live carriers would move the artifact's own window" },
    },
    regimes,
    changes,
    criteria,
    sourceRules,
    readings,
    unknowns,
    methodLimits,
    findings,
    adr007: {
      darkAxis:
        "该轴仍暗,理由: this task adds one read-only .mjs instrument plus one JSON artifact and changes no production code path; L_D/L_G (dependency structure, cycles, god-packages) are properties of the codebase, and a new leaf analysis script is reachable from no production entry point, so its addition cannot move either reading. The candidate axis measured here is L_T (behavioural telemetry), which is not one of the four ADR-007 axes.",
    },
    replayCommand:
      "node scripts/analysis/goal918-resource-gate.mjs --rebuild --carriers /data/home/yale/work/quay/.quay",
    checkCommand:
      "node scripts/analysis/goal918-resource-gate.mjs --check --carriers /data/home/yale/work/quay/.quay",
    checkCommandNoCarriers: "node scripts/analysis/goal918-resource-gate.mjs --check",
  };

  return artifact;
}

/** suite-load is one file per run (`suite-load-<runId>.jsonl`), not a rotating carrier. */
async function readSuiteLoadDir(carriersDir, fromDay, toDay) {
  let names;
  try {
    names = fs.readdirSync(carriersDir).filter((f) => f.startsWith("suite-load-") && f.endsWith(".jsonl"));
  } catch {
    return [];
  }
  if (!names.length) return [];
  const from = ms(`${fromDay}T00:00:00.000Z`);
  const to = ms(`${toDay}T23:59:59.999Z`);
  const out = [];
  for (const name of names) {
    const file = path.join(carriersDir, name);
    // Cheap pre-filter: the file's mtime bounds its content; skip files that cannot overlap.
    let st;
    try {
      st = fs.statSync(file);
    } catch {
      continue;
    }
    if (st.mtimeMs < from - 7 * 24 * 3600 * 1000) continue;
    const stream = fs.createReadStream(file);
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    for await (const line of rl) {
      if (!line.trim()) continue;
      let row;
      try {
        row = JSON.parse(line);
      } catch {
        continue;
      }
      if (!row || typeof row.t !== "number") continue;
      if (row.t < from || row.t > to) continue;
      out.push(row);
    }
  }
  return out;
}

function sha256File(file) {
  try {
    return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  } catch {
    return null;
  }
}

// ── validation (the negative arm) ───────────────────────────────────────────────────────────────

const REQUIRED_TOP = [
  "schema",
  "schemaVersion",
  "generatedAt",
  "task",
  "definitions",
  "units",
  "windows",
  "regimes",
  "changes",
  "criteria",
  "sourceRules",
  "readings",
  "unknowns",
  "methodLimits",
  "findings",
  "adr007",
  "replayCommand",
  "checkCommand",
];

function validate(artifact, root, { carrierReRead } = {}) {
  const v = [];
  const bad = (code, detail) => v.push({ code, detail });

  // 1. shape
  if (artifact?.schema !== SCHEMA) bad("schema-mismatch", `expected schema ${SCHEMA}, got ${artifact?.schema}`);
  if (artifact?.schemaVersion !== VERSION) bad("version-mismatch", `expected schemaVersion ${VERSION}, got ${artifact?.schemaVersion}`);
  for (const k of REQUIRED_TOP) if (!(k in (artifact ?? {}))) bad("missing-top-level", k);

  // 1b. the artifact is the COMMITTED script's output — a stale artifact must not pass (硬规则 4:
  //     'this is what the instrument produced' is only true if the instrument is the one on disk).
  const scriptSha = sha256File(path.join(root, SCRIPT_REL));
  if (!scriptSha) bad("script-unreadable", SCRIPT_REL);
  else if (artifact.generatedBy?.scriptSha256 && artifact.generatedBy.scriptSha256 !== scriptSha)
    bad("script-sha-drift", `artifact produced by ${artifact.generatedBy.scriptSha256}, on-disk ${scriptSha} — re-run --rebuild`);

  // 2. windows anchored on the T1 manifest (re-derived, never trusted)
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(root, T1_MANIFEST_REL), "utf8"));
  } catch (e) {
    bad("t1-manifest-unreadable", e instanceof Error ? e.message : String(e));
    return v;
  }
  const bf = manifest?.windows?.baselineFrozen;
  if (!bf) bad("t1-manifest-no-baseline", "windows.baselineFrozen missing");
  else {
    if (artifact.windows?.before?.utc?.start !== bf.start) bad("before-start-drift", `artifact ${artifact.windows?.before?.utc?.start} ≠ manifest ${bf.start}`);
    if (artifact.windows?.before?.utc?.end !== bf.end) bad("before-end-drift", `artifact ${artifact.windows?.before?.utc?.end} ≠ manifest ${bf.end}`);
  }

  // 3. UTC+8 is a pure render
  for (const [name, w] of Object.entries(artifact.windows ?? {})) {
    if (!w || !w.utc || !w.utc8) continue;
    if (typeof w.utc.start !== "string") continue;
    if (w.utc8.start !== utc8(w.utc.start)) bad("utc8-drift", `${name}.start: ${w.utc8.start} ≠ ${utc8(w.utc.start)}`);
    if (w.utc8.end !== utc8(w.utc.end)) bad("utc8-drift", `${name}.end: ${w.utc8.end} ≠ ${utc8(w.utc.end)}`);
    const h = hoursBetween(w.utc.start, w.utc.end);
    if (typeof w.utc.hours === "number" && Math.abs(h - w.utc.hours) > 1e-3) bad("window-hours-arithmetic", `${name}: ${w.utc.hours} ≠ ${r(h, 4)}`);
    if (!(ms(w.utc.start) < ms(w.utc.end))) bad("window-not-forward", `${name} start ${w.utc.start} !< end ${w.utc.end}`);
  }

  // 4. changes re-derive from git
  for (const c of artifact.changes ?? []) {
    if (!c.sha) {
      bad("change-missing-sha", JSON.stringify(c).slice(0, 120));
      continue;
    }
    const committedAt = commitCommittedAt(root, c.sha);
    if (!committedAt) {
      bad("change-unknown-commit", `${c.sha} is not a commit in this repo`);
      continue;
    }
    if (c.committedAt !== committedAt) bad("change-committedAt-drift", `${c.sha}: artifact ${c.committedAt} ≠ git ${committedAt}`);
    const dep = firstContaining(root, c.sha, "author");
    const deployedAt = dep ? commitCommittedAt(root, dep.sha) : null;
    if (deployedAt !== c.deployedAt) bad("change-deployedAt-drift", `${c.sha}: artifact ${c.deployedAt} ≠ derived ${deployedAt}`);
    if (c.deployedAt && !(c.deployedAt >= c.committedAt)) bad("change-deployed-before-commit", `${c.sha}: deployed ${c.deployedAt} < committed ${c.committedAt}`);
    if (!["verdict-path", "telemetry-only", "test-only", "ratchet-only"].includes(c.kind)) bad("change-kind-vocabulary", `${c.sha}: ${c.kind}`);
    for (const name of ["before", "gap", "after"]) {
      const e = c.exposureHours?.[name];
      if (typeof e !== "number") bad("change-exposure-missing", `${c.sha}.${name}=${e}`);
      else if (e < 0) bad("change-exposure-negative", `${c.sha}.${name}=${e}`);
    }
  }
  // The anchor change must be present and must be telemetry-only (the DoD's attribution guard).
  const anchor = (artifact.changes ?? []).find((c) => c.sha === ANCHOR_CHANGE_SHA);
  if (!anchor) bad("anchor-change-missing", ANCHOR_CHANGE_SHA);
  else if (anchor.kind !== "telemetry-only") bad("anchor-change-kind", `the 2026-12-18 anchor is recorded as ${anchor.kind}`);

  // 5. readings arithmetic
  for (const [name, w] of Object.entries(artifact.readings ?? {})) {
    const t = w?.vetoes?.total;
    if (!t) {
      bad("readings-missing-total", name);
      continue;
    }
    const p = w.vetoes.promotion?.vetoRounds?.value ?? 0;
    const wk = w.vetoes.worker?.vetoRounds?.value ?? 0;
    if (typeof t.vetoRounds?.value === "number" && t.vetoRounds.value !== p + wk) bad("veto-sum", `${name}: ${t.vetoRounds.value} ≠ ${p} + ${wk}`);
    const bp = w.vetoes.promotion?.blockedSlotHours?.value ?? 0;
    const bw = w.vetoes.worker?.blockedSlotHours?.value ?? 0;
    if (typeof t.blockedSlotHours?.value === "number" && Math.abs(t.blockedSlotHours.value - (bp + bw)) > 5e-4)
      bad("blocked-hours-sum", `${name}: ${t.blockedSlotHours.value} ≠ ${bp} + ${bw}`);
    const dp = w.vetoes.promotion?.dispatch?.n ?? 0;
    const dw = w.vetoes.worker?.dispatch?.n ?? 0;
    if (typeof t.dispatch?.n === "number" && t.dispatch.n !== dp + dw) bad("dispatch-sum", `${name}: ${t.dispatch.n} ≠ ${dp} + ${dw}`);
    // percentiles must be ordered and n must equal the sample count
    for (const [driverName, driver] of Object.entries(w.vetoes)) {
      if (driverName === "total") continue;
      for (const [field, s] of Object.entries(driver?.pressureAtVeto ?? {})) {
        if (!s || s.state === "unknown") continue;
        if (typeof s.n !== "number" || s.n < 1) bad("percentile-n", `${name}.${driverName}.${field}.n=${s.n} with state=measured`);
        if (!(s.min <= s.p50 && s.p50 <= s.p95 && s.p95 <= s.max)) bad("percentile-order", `${name}.${driverName}.${field}: ${s.min}/${s.p50}/${s.p95}/${s.max}`);
      }
      for (const [field, s] of Object.entries(driver?.memoryAtVeto ?? {})) {
        if (!s || s.state === "unknown") continue;
        if (!(s.min <= s.p50 && s.p50 <= s.max)) bad("percentile-order", `${name}.${driverName}.${field}`);
      }
      // dispatch rate must equal n / coveredHours
      const d = driver?.dispatch;
      if (d && typeof d.n === "number" && typeof d.coveredHours === "number" && d.coveredHours > 0) {
        const want = d.n / d.coveredHours;
        if (Math.abs(want - d.ratePerHour) > 5e-3) bad("dispatch-rate", `${name}.${driverName}: ${d.ratePerHour} ≠ ${r(want, 3)}`);
        const wh = w.window === name ? hoursBetween(w.utc.start, w.utc.end) : null;
        if (wh !== null && Math.abs(wh - d.coveredHours) > 1e-3) bad("coveredHours", `${name}.${driverName}: ${d.coveredHours} ≠ ${r(wh, 4)}`);
      }
    }
    // coverage must actually reach the window, else "measured" is a lie
    for (const [carrierName, cov] of Object.entries(w.coverage ?? {})) {
      if (!cov || typeof cov !== "object") {
        bad("coverage-missing", `${name}.${carrierName}`);
        continue;
      }
      if (cov.windowRows === 0) bad("coverage-empty", `${name}.${carrierName}: 0 rows in a window claimed measured`);
      else if (!cov.eventDriven && !cov.spansWindow) bad("coverage-partial", `${name}.${carrierName}: ${cov.carrierFirst}..${cov.carrierLast} does not span the window`);
    }
  }
  // the after-window must be the anchor deploy instant
  if (anchor?.deployedAt && artifact.windows?.after?.utc?.start !== anchor.deployedAt)
    bad("after-start-drift", `after.start ${artifact.windows?.after?.utc?.start} ≠ anchor deploy ${anchor.deployedAt}`);

  // 6. unknown discipline: every state:"unknown" is named with a reason
  const unknownReasons = new Map((artifact.unknowns ?? []).map((u) => [u.field, u.reason]));
  const seenUnknown = new Set();
  const walk = (node, p) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach((x, i) => walk(x, `${p}[${i}]`));
    if (node.state === "unknown") {
      seenUnknown.add(p);
      if (!node.reason && !node.note) bad("unknown-without-reason", p);
    }
    for (const [k, val] of Object.entries(node)) walk(val, p ? `${p}.${k}` : k);
  };
  walk(artifact.readings, "readings");
  walk(artifact.criteria, "criteria");
  if (!unknownReasons.size) bad("unknowns-empty", "an artifact with no unknowns is claiming total coverage of production carriers");
  // every unknowns[] entry must be a non-empty reason
  for (const u of artifact.unknowns ?? []) if (!u.reason || !String(u.reason).trim()) bad("unknowns-reason-blank", u.field);

  // 7. criteria: every row must carry a verdict role in both arms and a difference
  const DECLARED_SIGNALS = new Set(["cpu-psi", "mem-available", "load-overload"]);
  for (const c of artifact.criteria ?? []) {
    if (!c.signal) bad("criterion-signal", JSON.stringify(c).slice(0, 80));
    if (!c.verdictRole || !("before" in c.verdictRole) || !("after" in c.verdictRole)) bad("criterion-role", c.signal);
    if (!c.difference) bad("criterion-difference", c.signal);
    if (c.observed && c.observed.state === "measured" && !("agreement" in c.observed)) bad("criterion-agreement", c.signal);
    if (c.observed && c.observed.agreement === "inconsistent" && !c.observed.note) bad("criterion-inconsistent-note", c.signal);
    // A declared default this artifact could not re-read from source would make the whole
    // declared-vs-observed comparison vacuous (硬规则 3b) — red, never an "unknown" pass.
    if (DECLARED_SIGNALS.has(c.signal) && typeof c.declared?.default !== "number") bad("declared-band-unreadable", `${c.signal}: declared.default=${c.declared?.default}`);
  }

  // 7b. source-rule predicate re-derives (the criterion-flip claim must be re-readable)
  const sr = artifact.sourceRules;
  if (!sr) bad("sourceRules-missing", "sourceRules");
  else {
    const nowSrc = (() => {
      try {
        return fs.readFileSync(path.join(root, GATE_REL), "utf8");
      } catch {
        return null;
      }
    })();
    const preSrc = gitBlob(root, `${REGIME_FLIP_SHA}^`, GATE_REL);
    const nowRule = cpuPsiRule(nowSrc);
    const preRule = cpuPsiRule(preSrc);
    if (nowRule === "unknown") bad("sourceRule-unreadable", `${GATE_REL} current: predicate found no CPU-PSI rule (读不懂 ≠ 合格)`);
    if (preRule === "unknown") bad("sourceRule-unreadable", `${REGIME_FLIP_SHA}^:${GATE_REL}: predicate found no CPU-PSI rule`);
    if (sr.current?.rule !== nowRule) bad("sourceRule-drift", `current: artifact '${sr.current?.rule}' ≠ derived '${nowRule}'`);
    if (sr.atRegimeFlipParent?.rule !== preRule) bad("sourceRule-drift", `atRegimeFlipParent: artifact '${sr.atRegimeFlipParent?.rule}' ≠ derived '${preRule}'`);
    if (typeof sr.flipped !== "boolean" || sr.flipped !== (preRule !== nowRule)) bad("sourceRule-flip-flag", `flipped=${sr.flipped} but ${preRule} → ${nowRule}`);
    // The flip is only a real claim if the two rules actually DIFFER — otherwise the artifact is
    // asserting an attribution its own evidence contradicts.
    if (!sr.flipped) bad("sourceRule-no-flip", "the CPU-PSI rule is identical either side of the regime flip — the before/after attribution is not supported");
  }

  // 8. findings are hypotheses (the DoD: never a single-cause conclusion)
  if (!Array.isArray(artifact.findings) || !artifact.findings.length) bad("findings-empty", "no findings");
  for (const f of artifact.findings ?? []) {
    if (f.kind !== "hypothesis") bad("finding-not-hypothesis", `${f.id}: kind=${f.kind}`);
    if (!f.falsifier) bad("finding-without-falsifier", f.id);
  }

  // 9. adr007 dark-axis record
  if (!/该轴仍暗,理由:/.test(String(artifact.adr007?.darkAxis ?? ""))) bad("adr007-dark-axis", "missing the 该轴仍暗,理由: line");

  // 10. carrier re-read (the strongest arm) — only when explicitly asked
  if (carrierReRead && !carrierReRead.failed) {
    const live = carrierReRead.artifact;
    const diffs = [];
    for (const name of ["before", "gap", "after"]) {
      const a = artifact.readings?.[name]?.vetoes?.total;
      const b = live?.readings?.[name]?.vetoes?.total;
      if (!a || !b) continue;
      if (a.vetoRounds?.value !== b.vetoRounds?.value) diffs.push(`${name}.vetoRounds ${a.vetoRounds?.value} ≠ ${b.vetoRounds?.value}`);
      if (Math.abs((a.blockedSlotHours?.value ?? 0) - (b.blockedSlotHours?.value ?? 0)) > 5e-4)
        diffs.push(`${name}.blockedSlotHours ${a.blockedSlotHours?.value} ≠ ${b.blockedSlotHours?.value}`);
      if (a.dispatch?.n !== b.dispatch?.n) diffs.push(`${name}.dispatch ${a.dispatch?.n} ≠ ${b.dispatch?.n}`);
      const ca = artifact.readings?.[name]?.suiteLoad?.samples?.value;
      const cb = live?.readings?.[name]?.suiteLoad?.samples?.value;
      if (ca !== cb) diffs.push(`${name}.suiteLoad.samples ${ca} ≠ ${cb}`);
    }
    for (const d of diffs) bad("carrier-reread-diff", d);
  }

  return v;
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────────

function flagValue(argv, name) {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  const v = argv[i + 1];
  if (v === undefined || v.startsWith("--")) return undefined;
  return v;
}

function repoRootFromScript() {
  // <root>/scripts/analysis/goal918-resource-gate.mjs
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
}

async function main(argv) {
  const mode = argv.includes("--rebuild") ? "rebuild" : argv.includes("--check") ? "check" : null;
  if (!mode) {
    process.stderr.write(
      "usage: node scripts/analysis/goal918-resource-gate.mjs --check [--carriers <dir>] [--json]\n" +
        "       node scripts/analysis/goal918-resource-gate.mjs --rebuild --carriers <dir> [--out <path>]\n",
    );
    return 3;
  }
  const root = flagValue(argv, "--root") ?? repoRootFromScript();
  const json = argv.includes("--json");

  if (mode === "rebuild") {
    const carriersDir = flagValue(argv, "--carriers");
    if (!carriersDir) {
      process.stderr.write("--rebuild needs --carriers <dir> (a worktree .quay is a PARTIAL snapshot; it is never auto-detected)\n");
      return 3;
    }
    if (!fs.existsSync(carriersDir)) {
      process.stderr.write(`--carriers '${carriersDir}' does not exist\n`);
      return 3;
    }
    let artifact;
    try {
      artifact = await measure(root, carriersDir);
    } catch (e) {
      process.stderr.write(`resource-gate-impact: measurement failed — ${e instanceof Error ? e.message : String(e)}\n`);
      return 3;
    }
    const out = flagValue(argv, "--out") ?? path.join(root, ARTIFACT_REL);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(artifact, null, 2) + "\n", "utf8");
    const violations = validate(artifact, root);
    if (violations.length) {
      process.stderr.write(`resource-gate-impact: rebuilt artifact VIOLATES ${violations.length} invariant(s):\n`);
      for (const x of violations) process.stderr.write(`  - [${x.code}] ${x.detail}\n`);
      return 1;
    }
    process.stdout.write(`resource-gate-impact: wrote ${path.relative(root, out)} (${violations.length} violations)\n`);
    return 0;
  }

  // --check
  const artifactPath = path.join(root, ARTIFACT_REL);
  let artifact;
  try {
    artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
  } catch (e) {
    process.stderr.write(`resource-gate-impact: artifact unreadable (${ARTIFACT_REL}) — NOT EVALUATED: ${e instanceof Error ? e.message : String(e)}\n`);
    return 3;
  }

  const carriersDir = flagValue(argv, "--carriers");
  let carrierReRead;
  if (carriersDir) {
    if (!fs.existsSync(carriersDir)) {
      process.stderr.write(`resource-gate-impact: --carriers '${carriersDir}' does not exist — NOT EVALUATED\n`);
      return 3;
    }
    try {
      carrierReRead = { artifact: await measure(root, carriersDir) };
    } catch (e) {
      carrierReRead = { failed: true, reason: e instanceof Error ? e.message : String(e) };
      process.stderr.write(`resource-gate-impact: carrier re-read failed — NOT EVALUATED: ${carrierReRead.reason}\n`);
    }
  }

  const violations = validate(artifact, root, { carrierReRead });

  const report = {
    ok: violations.length === 0,
    artifact: ARTIFACT_REL,
    schema: artifact.schema,
    violations,
    carrierReRead: carriersDir
      ? carrierReRead?.failed
        ? { state: "not-evaluated", reason: carrierReRead.reason }
        : { state: "evaluated", dir: carriersDir }
      : {
          state: "not-evaluated",
          reason:
            "no --carriers given; a worktree .quay is a PARTIAL carrier snapshot, so auto-detecting it would turn an incomplete copy into a false red. Pass --carriers <dir> to re-run the measurement.",
        },
    summary: {
      windows: Object.fromEntries(
        Object.entries(artifact.readings ?? {}).map(([k, w]) => [
          k,
          {
            hours: w?.utc?.hours ?? null,
            vetoRounds: w?.vetoes?.total?.vetoRounds?.value ?? null,
            blockedSlotHours: w?.vetoes?.total?.blockedSlotHours?.value ?? null,
            dispatches: w?.vetoes?.total?.dispatch?.n ?? null,
          },
        ]),
      ),
    },
  };

  if (json) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } else if (report.ok) {
    process.stdout.write(`resource-gate-impact: OK — ${artifact.criteria?.length ?? 0} criteria, ${artifact.changes?.length ?? 0} changes, ${Object.keys(artifact.readings ?? {}).length} windows\n`);
    process.stdout.write(`  carrier re-read: ${report.carrierReRead.state}\n`);
    for (const [k, s] of Object.entries(report.summary.windows))
      process.stdout.write(`  ${k}: ${s.hours}h, vetoes=${s.vetoRounds}, blockedSlotHours=${s.blockedSlotHours}, dispatches=${s.dispatches}\n`);
    if (report.carrierReRead.state === "not-evaluated") process.stdout.write(`  NOTE: ${report.carrierReRead.reason}\n`);
  } else {
    process.stderr.write(`resource-gate-impact: VIOLATION — ${violations.length} invariant(s):\n`);
    for (const x of violations) process.stderr.write(`  - [${x.code}] ${x.detail}\n`);
  }
  return violations.length ? 1 : 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((e) => {
      process.stderr.write(`resource-gate-impact: fatal — ${e instanceof Error ? e.stack ?? e.message : String(e)}\n`);
      process.exit(3);
    });
}
