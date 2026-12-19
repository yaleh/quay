#!/usr/bin/env node
// ready-pool-apply-overhead-ab.mjs — the RE-RUNNABLE A/B carrier generator for AC-995 / AC-996
// (task gap-ready-pool-apply-overhead-ab-rerunnable-carrier).
//
// WHAT PROBLEM THIS SOLVES
// ------------------------
// AC-995's criterion reads ONE JSON file (`.quay/ready-pool-apply-overhead-ab.json`): `before.git_spawns
// >= 1000`, `after.git_spawns <= 50`, `after.wall_ms < before.wall_ms && <= 1000`, `parity.mismatches
// === 0` and `keys_compared >= 6`; unreadable carrier ⇒ exit 3 (not-evaluated, never the shape of a
// pass). The criterion therefore constrains the READINGS, not "who produced them, and can anyone else
// produce them again" — the earlier readings came from a one-shot audit script that was never a
// repository artifact. This script IS that missing producer: same input, same command, anyone, any day.
//
// HOW IT MEASURES (and why each piece can take a FALSE value)
// ---------------------------------------------------------
//   · INPUT IS REPRODUCIBLE, NOT "whatever tasks/ happens to hold". `--task-count 3582` writes EXACTLY
//     3582 task files from a fixed seed; the carrier records `input.task_files` (counted on disk, not
//     echoed from argv) and `input.digest` (sha256 over the generated bodies). Pointing at the live
//     `tasks/` store instead would make the reading drift with the repository — a measurement of the
//     repository's growth, not of the mechanism.
//   · THE SANDBOX IS A LEGAL WORKSPACE. A bare `tasks/` directory is not one: the sandbox carries
//     `.quay/config.yml` (native provider + `tasks_dir`), is a real git repo, and has BOTH `author` and
//     `develop` branches — the zero-promotion path reads `git rev-list --count develop..author`.
//   · SPAWNS ARE COUNTED BY A DIRECT INSTRUMENT, NOT A PROXY. A `git` shim is prepended to `PATH`; every
//     invocation appends its argv to a log and execs the real binary. `git_spawns` = log line count.
//     The instrument is PROBED at start with a known number (K) of `git --version` calls: a reading that
//     is not K is an INSTRUMENT FAULT (non-zero exit, stderr names 仪器故障), never a silent 0 — a
//     constant-zero counter and a dead loop have the same output (硬规则 4 推论二).
//   · BEFORE/AFTER ARE TWO REVISIONS OVER ONE INPUT. `--before-rev` is REQUIRED (the commit before the
//     fix; there is no built-in constant to go stale) and `--after-rev` defaults to `develop`. Each is
//     extracted with `git archive` into `<root>/.quay/ab-revs/<sha>/` — deliberately UNDER the repo root,
//     because the extracted `plugin/scripts/ready-pool-check.ts` must resolve `packages/` (relative
//     imports) and the `yaml` dependency (node_modules lookup walks up to `<root>/node_modules`).
//   · PARITY CAN TAKE FALSE. The judgment surface of the two revisions is compared key by key;
//     `keys_compared` counts the keys ACTUALLY compared (a key missing from either side goes to
//     `missing_keys` and is NOT counted), and a mismatch makes the generator EXIT NON-ZERO. A hardcoded
//     `keys_compared: 8` would be a constant, not a reading.
//   · WALL CLOCK IS THE PROCESS ONLY. `process.hrtime.bigint()` brackets spawn→exit; nothing else is in
//     the window. Three runs per arm; `wall_ms_runs` keeps the raw series and `wall_ms` is the median
//     (one loaded moment must not become the reading).
//
// USAGE
//   node scripts/ready-pool-apply-overhead-ab.mjs --before-rev <rev> [--after-rev develop]
//        [--task-count 3582] [--seed 20261218] [--runs 3] [--root <repo>] [--out <path>]
//        [--interval-minutes 720]
//   test-only seams: --shim-log <path> (instrument control), --inject-after-json <path> (parity control;
//                    requires an explicit --out so an injected carrier can never take the production path)
//
// PRODUCER BINDING (AC-1000 / task gap-meta-ready-pool-apply-overhead-ab-refresh-routine)
// ------------------------------------------------------------------------------------
// A carrier that does not say WHICH mechanism produced it and AT WHAT CADENCE cannot be told apart
// from a one-shot artifact someone left behind. Every carrier this script writes therefore carries
// `producerBinding {producedBy, producedAt, intervalMinutes}` — `producedBy` is the probe-spec name
// (`plugin/probes/ready-pool-apply-overhead-ab.md` is its tracked witness) and `intervalMinutes` is
// the refresh cadence the CALLER (the quality driver's `ready-pool-apply-overhead-ab-refresh`
// routine) declares, so the document is self-describing. ⛔ `producedAt` is stamped at WRITE time,
// never copied from the incumbent carrier: a producer that re-serializes an old timestamp would make
// 「曾产出过」 and 「刚产出」 the same shape (硬规则 3b).
//
// EXIT
//   0 = carrier written and every measured precondition holds
//   1 = a measured judgment failed (parity mismatch, failed arm, non-ancestor revisions …) — never a
//       partial "looks fine" carrier
//   2 = bad argv (missing `--before-rev`, unknown flag, …)
//   3 = INSTRUMENT FAULT (`仪器故障`): the spawn counter could not be trusted, so no reading is reported
//
// The pure pieces (`buildTaskStore`, `compareParity`, `spawnReading`, `median`, `parseArgs`) are exported
// and unit-tested by `scripts/ready-pool-apply-overhead-ab.test.mjs`; `main()` is a thin CLI over them.

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "..");
const TASK_ID = "gap-ready-pool-apply-overhead-ab-rerunnable-carrier";
export const SCHEMA = "quay.ready-pool-apply-overhead-ab";
const DEFAULT_TASK_COUNT = 3582;
const DEFAULT_SEED = 20261218;
const DEFAULT_RUNS = 3;
/** The producer identity the carrier declares (AC-1000). It is ALSO the probe-spec basename:
 *  `plugin/probes/<producedBy>.md` must exist as a TRACKED witness, so this string is load-bearing
 *  in two places and is written ONCE here (the routine imports it, ⛔ no second literal). */
export const PRODUCED_BY = "ready-pool-apply-overhead-ab";
/** The tracked witness spec the identity above resolves to. Spelled once; the routine and the test
 *  compare against this constant instead of re-typing the path. */
export const PROBE_SPEC_REL = `plugin/probes/${PRODUCED_BY}.md`;
/** Default refresh cadence (minutes) when the caller does not declare one. It MUST equal the
 *  routine's `DEFAULT_INTERVAL_MINUTES` (pinned by `plugin/test/ready-pool-apply-overhead-ab-refresh-
 *  routine.test.mjs`): the carrier's `producerBinding.intervalMinutes` is what AC-1000 ages against,
 *  so a generator default that drifted from the routine's cadence would publish a freshness budget
 *  the mechanism never keeps. */
export const DEFAULT_PRODUCER_INTERVAL_MINUTES = 720;

/** Build the `producerBinding` block — the carrier's own declaration of WHO produces it and HOW
 *  OFTEN. Fail-closed (throws) on a cadence/timestamp that cannot be declared: a binding with a
 *  malformed field is exactly the «declared» state AC-1000 refuses, and writing it silently would
 *  make a one-shot carrier look live. */
export function buildProducerBinding(intervalMinutes = DEFAULT_PRODUCER_INTERVAL_MINUTES, producedAt = new Date().toISOString()) {
  if (!Number.isFinite(intervalMinutes) || !(intervalMinutes > 0)) {
    throw new ArgvError(`producer intervalMinutes must be a positive number (got ${JSON.stringify(intervalMinutes)})`);
  }
  if (!Number.isFinite(Date.parse(producedAt))) {
    throw new ArgvError(`producer producedAt must be a parseable timestamp (got ${JSON.stringify(producedAt)})`);
  }
  return {
    producedBy: PRODUCED_BY,
    producedAt,
    intervalMinutes,
    producerScript: "scripts/ready-pool-apply-overhead-ab.mjs",
    probeSpec: PROBE_SPEC_REL,
  };
}
/** Known number of probe invocations. The counter must read EXACTLY this after the probe. */
export const PROBE_INVOCATIONS = 3;
const PROBE_ARGV = ["--version"];
/** The measured argv: the heartbeat write path. */
const MEASURED_ARGS = ["--apply", "--json"];
/** The pure-detector argv used for the parity arm (C4 compares the judgment surface, not the writes). */
const DETECTOR_ARGS = ["--json"];
/** The judgment surface the two revisions must agree on. `keys_compared` is the count ACTUALLY found
 *  on both sides — never this array's length. */
const PARITY_KEYS = ["pool", "floor", "deficit", "dispatchable_disjoint", "criterion_met", "landing_blocked", "excluded", "promotions"];
/**
 * The environment BOTH arms run under, pinned identically so the comparison isolates the mechanism:
 *   · QUAY_READY_POOL_BACKOFF=0 — the pure detector's replay cache would otherwise answer with a
 *     previous report instead of deriving (a replayed report is not a reading).
 *   · RESOURCE_GATE_TEST_NODE_PROCS=0 — the declared deterministic seam for the cross-worktree
 *     test-process count (`runner-concurrency.ts` `testProcessesInUse`). Unset it shells out to
 *     `process-budget.sh --json`, which sleeps and probes /proc — a host-probe cost unrelated to this
 *     mechanism, and it would make the reading unrepeatable on a box that is running a suite.
 */
const ARM_ENV = { QUAY_READY_POOL_BACKOFF: "0", RESOURCE_GATE_TEST_NODE_PROCS: "0" };

const EXIT_OK = 0;
const EXIT_FAILED = 1;
const EXIT_ARGV = 2;
const EXIT_INSTRUMENT = 3;

// ────────────────────────────────────────────────────────────────────────────────────────────────
// pure pieces (exported for the unit test)
// ────────────────────────────────────────────────────────────────────────────────────────────────

export class ArgvError extends Error {}
class InstrumentFault extends Error {}
class JudgmentError extends Error {}

/** Deterministic 32-bit PRNG (mulberry32) — `--seed` is honoured, so the generated store is a function
 *  of (taskCount, seed) and its digest is a real content fingerprint. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function parseArgs(argv) {
  const out = {
    taskCount: DEFAULT_TASK_COUNT,
    seed: DEFAULT_SEED,
    runs: DEFAULT_RUNS,
    beforeRev: null,
    afterRev: "develop",
    root: REPO_ROOT,
    out: null,
    shimLog: null,
    injectAfterJson: null,
    keepTrees: false,
    intervalMinutes: DEFAULT_PRODUCER_INTERVAL_MINUTES,
  };
  const value = (i, flag) => {
    const v = argv[i];
    if (v === undefined || v.startsWith("--")) throw new ArgvError(`${flag} needs a value`);
    return v;
  };
  const int = (raw, flag) => {
    const n = Number(raw);
    if (!Number.isInteger(n)) throw new ArgvError(`${flag} must be an integer (got ${JSON.stringify(raw)})`);
    return n;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--help" || a === "-h") out.help = true;
    else if (a === "--task-count") out.taskCount = int(value(++i, a), a);
    else if (a === "--seed") out.seed = int(value(++i, a), a);
    else if (a === "--runs") out.runs = int(value(++i, a), a);
    else if (a === "--before-rev") out.beforeRev = value(++i, a);
    else if (a === "--after-rev") out.afterRev = value(++i, a);
    else if (a === "--root") out.root = path.resolve(value(++i, a));
    else if (a === "--out") out.out = path.resolve(value(++i, a));
    else if (a === "--shim-log") out.shimLog = path.resolve(value(++i, a));
    else if (a === "--inject-after-json") out.injectAfterJson = path.resolve(value(++i, a));
    else if (a === "--interval-minutes") out.intervalMinutes = Number(value(++i, a));
    else if (a === "--keep-trees") out.keepTrees = true;
    else throw new ArgvError(`unknown flag: ${a}`);
  }
  if (!out.help) {
    if (!out.beforeRev) {
      throw new ArgvError("--before-rev is required: it is the pre-fix commit this A/B compares against (no built-in default — a constant would silently measure the wrong tree)");
    }
    if (out.taskCount < 8) throw new ArgvError(`--task-count must be at least 8 (got ${out.taskCount})`);
    if (out.runs < 1) throw new ArgvError(`--runs must be at least 1 (got ${out.runs})`);
    if (!Number.isFinite(out.intervalMinutes) || !(out.intervalMinutes > 0)) {
      throw new ArgvError(`--interval-minutes must be a positive number (got ${JSON.stringify(out.intervalMinutes)}): the carrier's producerBinding declares it and AC-1000 ages the reading against it`);
    }
    // An injected carrier must be distinguishable AND must not be able to occupy the production path:
    // a fixture-satisfied reading is not a measurement (硬规则 4 推论三), so injection requires an
    // explicit --out.
    if (out.injectAfterJson && !out.out) {
      throw new ArgvError("--inject-after-json requires an explicit --out (an injected carrier must never overwrite the production carrier path)");
    }
  }
  return out;
}

/**
 * The generated task store: a function of (taskCount, seed) and nothing else. Shape mirrors the store
 * the defect was measured on — a large `done` mass, a ready pool, and `todo` candidates whose single
 * dependency is still `todo` (⇒ deps-not-ready ⇒ ZERO promotions, reached mechanically rather than by
 * editing the assertion).
 */
export function buildTaskStore({ taskCount, seed }) {
  const rnd = mulberry32(seed);
  const ratio = taskCount / DEFAULT_TASK_COUNT;
  const nReady = Math.max(1, Math.round(60 * ratio));
  const nTodo = Math.max(1, Math.round(40 * ratio));
  const nDone = taskCount - 1 - nReady - nTodo;
  if (nDone < 1) throw new ArgvError(`--task-count ${taskCount} is too small for the store shape (needs at least ${3 + 1})`);

  const files = new Map();
  const body = (id, { status, dependsOn }) => {
    const token = Math.floor(rnd() * 1e9).toString(36);
    return [
      "---",
      `id: ${id}`,
      `status: ${status}`,
      ...(dependsOn ? [`depends_on: [${dependsOn}]`] : []),
      "---",
      "",
      "## Proposal",
      `Fixture ${id} (${token}): a proposal paragraph comfortably longer than forty non-whitespace characters.`,
      "",
      "## Plan",
      "1. Do the thing. 2. Verify the thing.",
      "",
      "## Touches",
      `- code/${id}.ts`,
      `- tasks/${id}.md`,
      "",
      "## Acceptance Criteria",
      "",
      `- [ ] ${id} has a verifiable acceptance criterion long enough to pass the shape gate`,
      "",
      "## Definition of Done",
      "",
      "- [ ] the fixture body is complete enough for the candidate builder to judge it",
      "",
    ].join("\n");
  };

  const depId = "ab-dep-blocking";
  files.set(depId, body(depId, { status: "todo" }));
  for (let i = 0; i < nDone; i += 1) {
    const id = `ab-done-${String(i).padStart(5, "0")}`;
    files.set(id, body(id, { status: "done" }));
  }
  for (let i = 0; i < nReady; i += 1) {
    const id = `ab-ready-${String(i).padStart(5, "0")}`;
    files.set(id, body(id, { status: "ready" }));
  }
  for (let i = 0; i < nTodo; i += 1) {
    const id = `ab-todo-${String(i).padStart(5, "0")}`;
    files.set(id, body(id, { status: "todo", dependsOn: `"${depId}"` }));
  }

  const digest = createHash("sha256");
  for (const id of [...files.keys()].sort()) {
    digest.update(id);
    digest.update("\0");
    digest.update(files.get(id));
    digest.update("\n");
  }
  return {
    files,
    digest: `sha256:${digest.digest("hex")}`,
    statuses: { done: nDone, ready: nReady, todo: nTodo + 1, total: files.size },
  };
}

/**
 * Compare the judgment surface of two `--json` reports.
 *
 * `keys_compared` is the number of keys PRESENT ON BOTH SIDES — a key absent from either report is not
 * compared (it goes to `missing_keys`) and is never counted. That is what makes the reading able to take
 * a false value: a revision that stopped emitting `promotions` cannot inflate the count.
 */
export function compareParity(beforeJson, afterJson, keys = PARITY_KEYS) {
  const present = (obj, k) => obj !== null && typeof obj === "object" && Object.prototype.hasOwnProperty.call(obj, k);
  const out = { keys_compared: 0, mismatches: 0, missing_keys: [], keys: {} };
  for (const key of keys) {
    const inBefore = present(beforeJson, key);
    const inAfter = present(afterJson, key);
    if (!inBefore || !inAfter) {
      out.missing_keys.push({ key, before: inBefore, after: inAfter });
      continue;
    }
    out.keys_compared += 1;
    const b = beforeJson[key];
    const a = afterJson[key];
    const equal = JSON.stringify(b) === JSON.stringify(a);
    if (!equal) out.mismatches += 1;
    out.keys[key] = { before: b, after: a, equal };
  }
  return out;
}

/** Spawn bookkeeping over the shim's argv log: process count, `show` calls, the worst per-path
 *  duplication of a `git show`, and whether the batch reader was exercised. */
export function spawnReading(lines) {
  const perPath = new Map();
  let showCalls = 0;
  let catFileBatch = false;
  for (const line of lines) {
    if (/(?:^|\s)cat-file\s+--batch(?:\s|$)/.test(line)) catFileBatch = true;
    // A standalone `show` subcommand — `branch --show-current` is not one.
    if (!/(?:^|\s)show(?:\s|$)/.test(line)) continue;
    const m = /(\S+):tasks\/([^\s]+\.md)/.exec(line);
    if (!m) continue;
    showCalls += 1;
    perPath.set(m[2], (perPath.get(m[2]) ?? 0) + 1);
  }
  let maxDupShowPerPath = 0;
  for (const n of perPath.values()) if (n > maxDupShowPerPath) maxDupShowPerPath = n;
  return { gitSpawns: lines.length, gitShowCalls: showCalls, maxDupShowPerPath, catFileBatch };
}

export function median(values) {
  if (values.length === 0) throw new Error("median of an empty series is not a reading");
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** The index of the MEDIAN element of `values` (first occurrence) — the run whose spawn count is
 *  reported alongside the median wall time, so both readings describe the same execution. */
export function medianIndex(values) {
  const target = median(values);
  return values.findIndex((v) => v === target);
}

// ────────────────────────────────────────────────────────────────────────────────────────────────
// process / git plumbing
// ────────────────────────────────────────────────────────────────────────────────────────────────

/** The generator's OWN git calls never go through the shim: the instrument must only ever count the
 *  measured CLI's spawns. */
function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function resolveCommit(root, rev) {
  try {
    return git(root, "rev-parse", "--verify", `${rev}^{commit}`);
  } catch {
    throw new ArgvError(`cannot resolve revision ${JSON.stringify(rev)} in ${root}`);
  }
}

/** Write the sandbox template: a legal workspace (config.yml + tasks/), a real git repo, `author` and
 *  `develop` branches, `develop` ahead of `author` by one commit (⇒ `rev-list --count develop..author`
 *  is 0, the zero-promotion state), and a dirty tracked edit on a path `develop` also touches (the
 *  ordinary production state in which the mechanical develop→doc fast-forward refuses — without it the
 *  pre-fix arm would take the ff branch and never reach the per-task two-ref scan).
 *
 *  Returns the ACTUAL task-file count read back from disk (never the requested number). */
function buildSandboxTemplate(root, store) {
  const tasksDir = path.join(root, "tasks");
  fs.mkdirSync(tasksDir, { recursive: true });
  fs.mkdirSync(path.join(root, "code"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), "provider: native\nnative:\n  tasks_dir: tasks\n");
  fs.writeFileSync(path.join(root, "NOTES.md"), "sandbox notes\n");
  for (const [id, content] of store.files) fs.writeFileSync(path.join(tasksDir, `${id}.md`), content);

  git(root, "init", "-q", "-b", "develop");
  git(root, "config", "user.email", "fixture@example.com");
  git(root, "config", "user.name", "fixture");
  git(root, "config", "commit.gpgsign", "false");
  git(root, "config", "advice.detachedHead", "false");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "sandbox seed: the task store");
  git(root, "branch", "author");
  git(root, "checkout", "-q", "author");
  // `develop` moves ahead: nothing for the doc branch to propagate.
  git(root, "checkout", "-q", "develop");
  fs.writeFileSync(path.join(root, "NOTES.md"), "sandbox notes\ndevelop-side change\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "develop: a commit author does not carry");
  git(root, "checkout", "-q", "author");
  fs.writeFileSync(path.join(root, "NOTES.md"), "sandbox notes\ndirty author-side edit\n");

  const taskFiles = fs.readdirSync(tasksDir).filter((f) => f.endsWith(".md")).length;
  return { taskFiles };
}

/** Extract `ref`'s tree into `<root>/.quay/ab-revs/<sha>/` and return the directory. Under the repo root
 *  BY DESIGN: the extracted CLI's relative imports (`packages/`) come from its own tree, and the `yaml`
 *  dependency resolves by walking up to `<root>/node_modules`.
 *
 *  The tree is REMOVED again when the run ends (see `cleanupExtractedTrees`). A full checkout left there
 *  is ~180 MB and ~46k untracked entries — enough to make `git ls-files --others`-style delta readers
 *  give up ("NOT-EVALUATED: --changed") and to feed whole-store scanners a second, stale copy of
 *  `tasks/`. `--keep-trees` keeps them for inspection; nothing else depends on their persistence. */
function ensureTree(root, sha) {
  const dest = path.join(root, ".quay", "ab-revs", sha);
  const entry = path.join(dest, "plugin", "scripts", "ready-pool-check.ts");
  if (fs.existsSync(entry)) return { dir: dest, cached: true };
  fs.mkdirSync(dest, { recursive: true });
  EXTRACTED.push(dest);
  const archive = execFileSync("git", ["-C", root, "archive", sha], { maxBuffer: 1024 * 1024 * 1024 });
  const untar = spawnSync("tar", ["-x", "-C", dest], { input: archive, maxBuffer: 1024 * 1024 * 1024 });
  if (untar.status !== 0) throw new JudgmentError(`git archive ${sha} could not be extracted: ${untar.stderr?.toString() ?? ""}`);
  if (!fs.existsSync(entry)) throw new JudgmentError(`extracted tree for ${sha} has no plugin/scripts/ready-pool-check.ts`);
  return { dir: dest, cached: false };
}

/** Every tree this process extracted, removed again on the way out (success OR failure). */
const EXTRACTED = [];
function cleanupExtractedTrees() {
  for (const dir of EXTRACTED) fs.rmSync(dir, { recursive: true, force: true });
  EXTRACTED.length = 0;
}

function makeGitShim(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  if (!real) throw new InstrumentFault("cannot resolve the real git binary for the shim");
  const shim = path.join(dir, "git");
  // No `set -e`: a log write that fails must NOT change what the measured process observes (the git
  // call still happens). A failed write shows up as a probe/count mismatch — an instrument fault — and
  // never as a silent zero (硬规则 4 推论二).
  fs.writeFileSync(shim, `#!/bin/sh\nprintf '%s\\n' "$*" >> "$GIT_SPAWN_LOG" 2>/dev/null\nexec ${real} "$@"\n`);
  fs.chmodSync(shim, 0o755);
  return shim;
}

/** A log path the instrument cannot write is an INSTRUMENT FAULT, not "zero spawns". */
function freshLog(logPath) {
  try {
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.writeFileSync(logPath, "");
  } catch (e) {
    throw new InstrumentFault(`仪器故障 — the spawn log ${logPath} cannot be created (${e.code ?? e.message}); a counter that cannot write cannot count, so no reading is reported`);
  }
  return logPath;
}

function readLogLines(logPath) {
  try {
    return fs.readFileSync(logPath, "utf8").split("\n").filter(Boolean);
  } catch {
    // Unreadable after the probe passed: still an instrument fault (missing value ≠ zero).
    throw new InstrumentFault(`仪器故障 — the spawn log ${logPath} cannot be read back`);
  }
}

function probeInstrument(shimDir, logPath) {
  freshLog(logPath);
  for (let i = 0; i < PROBE_INVOCATIONS; i += 1) {
    const r = spawnSync("git", PROBE_ARGV, {
      encoding: "utf8",
      env: { ...process.env, PATH: `${shimDir}${path.delimiter}${process.env.PATH}`, GIT_SPAWN_LOG: logPath },
    });
    if (r.status !== 0) throw new InstrumentFault(`仪器故障 — probe invocation ${i + 1} of \`git ${PROBE_ARGV.join(" ")}\` failed (status ${r.status}): ${(r.stderr || "").slice(-400)}`);
  }
  const counted = readLogLines(logPath).length;
  return { command: `git ${PROBE_ARGV.join(" ")}`, probe_invocations: PROBE_INVOCATIONS, counted, ok: counted === PROBE_INVOCATIONS, log: logPath };
}

/** Run the measured CLI once. The wall clock brackets THIS spawn and nothing else. */
function runCli(tree, sandbox, shimDir, logPath, args) {
  const cli = path.join(tree, "plugin", "scripts", "ready-pool-check.ts");
  const t0 = process.hrtime.bigint();
  const r = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", cli, "--root", sandbox, ...args], {
    cwd: sandbox,
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
    timeout: 900_000,
    env: { ...process.env, PATH: `${shimDir}${path.delimiter}${process.env.PATH}`, GIT_SPAWN_LOG: logPath, ...ARM_ENV },
  });
  const wallMs = Number(process.hrtime.bigint() - t0) / 1e6;
  if (r.status !== 0) {
    throw new JudgmentError(`ready-pool-check (${args.join(" ")}) failed with status ${r.status}: ${(r.stderr || "").slice(-2000)}`);
  }
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    throw new JudgmentError(`ready-pool-check (${args.join(" ")}) stdout was not JSON: ${String(r.stdout).slice(0, 400)}`);
  }
  return { wallMs, json, spawns: spawnReading(readLogLines(logPath)) };
}

function cloneSandbox(template, dest) {
  fs.cpSync(template, dest, { recursive: true, preserveTimestamps: true });
  return dest;
}

// ────────────────────────────────────────────────────────────────────────────────────────────────
// main
// ────────────────────────────────────────────────────────────────────────────────────────────────

function usage() {
  return [
    "usage: node scripts/ready-pool-apply-overhead-ab.mjs --before-rev <rev> [--after-rev develop]",
    "       [--task-count 3582] [--seed 20261218] [--runs 3] [--root <repo>] [--out <path>] [--keep-trees]",
    `       [--interval-minutes ${DEFAULT_PRODUCER_INTERVAL_MINUTES}]   (declared in the carrier's producerBinding, AC-1000)`,
    "test-only: --shim-log <path>, --inject-after-json <path> (requires --out)",
  ].join("\n");
}

function main(argv) {
  const opts = parseArgs(argv);
  if (opts.help) {
    process.stdout.write(`${usage()}\n`);
    return EXIT_OK;
  }
  const root = opts.root;
  const outPath = opts.out ?? path.join(root, ".quay", "ready-pool-apply-overhead-ab.json");

  // ── revisions ─────────────────────────────────────────────────────────────────────────────────
  const beforeSha = resolveCommit(root, opts.beforeRev);
  const afterSha = resolveCommit(root, opts.afterRev);
  if (beforeSha === afterSha) {
    throw new JudgmentError(`--before-rev and --after-rev resolve to the same commit (${beforeSha}); an A/B over one tree is not an A/B`);
  }
  let ancestor = true;
  try {
    git(root, "merge-base", "--is-ancestor", beforeSha, afterSha);
  } catch {
    ancestor = false;
  }
  if (!ancestor) throw new JudgmentError(`before (${beforeSha}) is not an ancestor of after (${afterSha}) — the two arms would not be a before/after pair`);

  // ── the instrument (probed FIRST: a broken counter must fail before anything is measured) ──────
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "rp-apply-ab-"));
  const shimDir = path.join(work, "shim");
  makeGitShim(shimDir);
  const probeLog = opts.shimLog ?? path.join(work, "git-probe.log");
  const shim = probeInstrument(shimDir, probeLog);
  if (!shim.ok) {
    throw new InstrumentFault(`仪器故障 — the spawn counter read ${shim.counted} invocation(s) after ${PROBE_INVOCATIONS} known \`git ${PROBE_ARGV.join(" ")}\` calls; the instrument cannot be trusted, so no A/B reading is reported`);
  }
  const logFor = (arm, run) => (opts.shimLog ? `${opts.shimLog}.${arm}.${run}` : path.join(work, `git-${arm}-${run}.log`));

  // ── input ─────────────────────────────────────────────────────────────────────────────────────
  const store = buildTaskStore({ taskCount: opts.taskCount, seed: opts.seed });
  const template = path.join(work, "sandbox-template");
  const { taskFiles } = buildSandboxTemplate(template, store);
  if (taskFiles !== opts.taskCount) {
    throw new JudgmentError(`the sandbox holds ${taskFiles} task file(s) but --task-count ${opts.taskCount} was requested; the input is not reproducible`);
  }
  const developToAuthor = Number(git(template, "rev-list", "--count", "develop..author"));
  if (developToAuthor !== 0) throw new JudgmentError(`sandbox is not in the zero-promotion state (develop..author = ${developToAuthor})`);

  // ── code trees (both revisions, same input) ───────────────────────────────────────────────────
  const beforeTree = ensureTree(root, beforeSha);
  const afterTree = ensureTree(root, afterSha);

  // ── the two arms, three runs each, identical treatment ────────────────────────────────────────
  const arms = {};
  for (const [label, tree] of [["before", beforeTree.dir], ["after", afterTree.dir]]) {
    const walls = [];
    const spawnSeries = [];
    const readings = [];
    for (let run = 1; run <= opts.runs; run += 1) {
      const sandbox = cloneSandbox(template, path.join(work, `sandbox-${label}-${run}`));
      // WARM-UP (identical for both arms and every run): one read-only detector run on the same
      // sandbox. It touches no ref and writes only the runtime caches. Without it the measured run
      // pays the page-cache misses of a just-copied tree — a property of the copy, not of the
      // mechanism; production's promotion driver ticks on a warm tree every ~30 s.
      runCli(tree, sandbox, shimDir, freshLog(logFor(label, `${run}-warmup`)), DETECTOR_ARGS);
      const log = freshLog(logFor(label, run));
      const res = runCli(tree, sandbox, shimDir, log, MEASURED_ARGS);
      if (res.spawns.gitSpawns === 0) {
        throw new InstrumentFault(`仪器故障 — the ${label} run ${run} logged 0 git spawns over ${taskFiles} task files; a counter reading zero is not a reading of zero`);
      }
      walls.push(res.wallMs);
      spawnSeries.push(res.spawns.gitSpawns);
      readings.push(res);
    }
    const mid = medianIndex(walls);
    const chosen = readings[mid];
    arms[label] = { walls, spawnSeries, chosen, mid };
  }

  // ── parity of the judgment surface (same pristine input ⇒ one copy serves both revisions) ─────
  const paritySandbox = cloneSandbox(template, path.join(work, "sandbox-parity"));
  const detector = {};
  for (const [label, tree] of [["before", beforeTree.dir], ["after", afterTree.dir]]) {
    const log = freshLog(logFor(`parity-${label}`, 0));
    detector[label] = runCli(tree, paritySandbox, shimDir, log, DETECTOR_ARGS);
  }
  let afterJson = detector.after.json;
  let injected = false;
  if (opts.injectAfterJson) {
    afterJson = JSON.parse(fs.readFileSync(opts.injectAfterJson, "utf8"));
    injected = true;
  }
  const parity = compareParity(detector.before.json, afterJson);
  parity.injected = injected;
  if (injected) parity.injected_from = opts.injectAfterJson;
  parity.note = "keys_compared counts only keys present on BOTH sides (see missing_keys); an injected parity arm is marked `injected: true` and is never a measurement";

  // ── mechanism readings for AC-996 (only what was OBSERVED) ────────────────────────────────────
  const afterReading = arms.after.chosen;
  const afterStats = afterReading.json?.git_read_stats;
  const mechanismFields = {
    max_dup_git_show_per_path: { observed: true, how: "PATH-shim argv log of the median after run", value: afterReading.spawns.maxDupShowPerPath, before: arms.before.chosen.spawns.maxDupShowPerPath },
    cat_file_batch_used: { observed: true, how: "PATH-shim argv log (`git cat-file --batch`)", value: afterReading.spawns.catFileBatch, before: arms.before.chosen.spawns.catFileBatch },
  };
  if (afterStats && typeof afterStats.calls === "number") {
    mechanismFields.read_task_status_calls = { observed: true, how: "ready-pool-check --json `git_read_stats.calls` of the median after run", value: afterStats.calls };
  } else {
    mechanismFields.read_task_status_calls = { observed: false, how: "ready-pool-check --json `git_read_stats.calls`", reason: "the after revision does not expose `git_read_stats.calls`; the field is ABSENT from `after` rather than filled with a fabricated 0/1" };
  }
  const mechanismEvaluated = Object.values(mechanismFields).every((f) => f.observed === true);

  const after = {
    rev: afterSha,
    rev_name: opts.afterRev,
    wall_ms: Math.round(median(arms.after.walls)),
    wall_ms_runs: arms.after.walls.map((ms) => Math.round(ms)),
    git_spawns: arms.after.chosen.spawns.gitSpawns,
    git_spawns_runs: arms.after.spawnSeries,
    git_show_calls: afterReading.spawns.gitShowCalls,
    max_dup_git_show_per_path: afterReading.spawns.maxDupShowPerPath,
    cat_file_batch_used: afterReading.spawns.catFileBatch,
    promotions_applied: (afterReading.json?.applied_promotions ?? []).length,
    sync: afterReading.json?.sync ?? null,
  };
  if (mechanismFields.read_task_status_calls.observed) after.read_task_status_calls = mechanismFields.read_task_status_calls.value;
  if (afterStats && typeof afterStats.hits === "number") after.read_task_status_hits = afterStats.hits;
  if (afterStats && typeof afterStats.readSpawns === "number") after.read_task_status_blob_spawns = afterStats.readSpawns;
  if (afterStats && typeof afterStats.refSpawns === "number") after.ref_resolve_spawns = afterStats.refSpawns;
  if (afterStats && typeof afterStats.batchIds === "number") after.batched_status_ids = afterStats.batchIds;
  if (afterReading.json?.dep_status_prefetch) after.dep_status_prefetch = afterReading.json.dep_status_prefetch;

  const beforeReading = arms.before.chosen;
  // ONE timestamp for the whole document: `at` and `producerBinding.producedAt` are the same instant
  // (two `new Date()` calls would disagree by milliseconds and invite a reader to pick the kinder one).
  const producedAt = new Date().toISOString();
  const carrier = {
    schema: SCHEMA,
    task: TASK_ID,
    at: producedAt,
    producerBinding: buildProducerBinding(opts.intervalMinutes, producedAt),
    generator: {
      script: "scripts/ready-pool-apply-overhead-ab.mjs",
      argv: ["--task-count", String(opts.taskCount), "--before-rev", opts.beforeRev, "--after-rev", opts.afterRev, "--seed", String(opts.seed), "--runs", String(opts.runs)],
      rerun: `node scripts/ready-pool-apply-overhead-ab.mjs --task-count ${opts.taskCount} --before-rev ${opts.beforeRev} --after-rev ${opts.afterRev}`,
      node: process.version,
    },
    input: {
      task_files: taskFiles,
      digest: store.digest,
      seed: opts.seed,
      statuses: store.statuses,
      develop_to_author_count: developToAuthor,
      working_tree: "tracked edit on a path develop also touches (the ff merge must refuse)",
      argv: MEASURED_ARGS.join(" "),
      env: ARM_ENV,
      warmup: "one read-only detector run (--json) per arm per run on the same sandbox before the measured run — the production tick's caches are warm (the promotion driver ticks every ~30 s)",
      runs_per_arm: opts.runs,
      trees: { location: "<root>/.quay/ab-revs/<sha>/ (under the repo root so packages/ and node_modules resolve)", before_cached: beforeTree.cached, after_cached: afterTree.cached, removed_after_run: !opts.keepTrees },
    },
    before: {
      rev: beforeSha,
      rev_name: opts.beforeRev,
      wall_ms: Math.round(median(arms.before.walls)),
      wall_ms_runs: arms.before.walls.map((ms) => Math.round(ms)),
      git_spawns: beforeReading.spawns.gitSpawns,
      git_spawns_runs: arms.before.spawnSeries,
      git_show_calls: beforeReading.spawns.gitShowCalls,
      max_dup_git_show_per_path: beforeReading.spawns.maxDupShowPerPath,
      cat_file_batch_used: beforeReading.spawns.catFileBatch,
      promotions_applied: (beforeReading.json?.applied_promotions ?? []).length,
      sync: beforeReading.json?.sync ?? null,
    },
    after,
    parity,
    harness: {
      shim: shim,
      measured_argv: MEASURED_ARGS,
      detector_argv: DETECTOR_ARGS,
      counters: { git_spawns: "PATH-shim argv log line count", wall_ms: "process.hrtime.bigint() around spawn→exit only", wall_ms_aggregate: "median of the per-run series (`wall_ms_runs`)" },
    },
    mechanism: {
      evaluated: mechanismEvaluated,
      source: "after arm (post-fix revision): process-exposed counters + PATH-shim argv log",
      fields: mechanismFields,
      ...(mechanismEvaluated ? {} : { reason: "at least one mechanism reading was not observable on the after revision — see fields[*].reason; nothing was filled in with a constant" }),
    },
  };

  // ── fenced judged precondition: the A/B must MOVE, and the judgment must not (C4) ─────────────
  const judged = [];
  if (!(carrier.before.git_spawns > carrier.after.git_spawns)) judged.push(`before.git_spawns (${carrier.before.git_spawns}) must exceed after.git_spawns (${carrier.after.git_spawns})`);
  if (carrier.after.promotions_applied !== 0) judged.push(`after.promotions_applied is ${carrier.after.promotions_applied}, expected the zero-promotion path`);
  if (parity.mismatches !== 0) judged.push(`parity mismatches (${parity.mismatches}) — the two revisions judge the same input differently: ${JSON.stringify(parity.keys)}`);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(carrier, null, 2)}\n`);
  if (judged.length > 0) {
    throw new JudgmentError(`carrier written to ${outPath} but it does NOT prove the claim: ${judged.join("; ")}`);
  }
  process.stdout.write(`${JSON.stringify({
    ok: true,
    out: outPath,
    input: { task_files: carrier.input.task_files, digest: carrier.input.digest },
    before: { rev: carrier.before.rev, wall_ms: carrier.before.wall_ms, git_spawns: carrier.before.git_spawns, promotions_applied: carrier.before.promotions_applied },
    after: { rev: carrier.after.rev, wall_ms: carrier.after.wall_ms, git_spawns: carrier.after.git_spawns, promotions_applied: carrier.after.promotions_applied },
    parity: { keys_compared: parity.keys_compared, mismatches: parity.mismatches, missing_keys: parity.missing_keys },
    harness: { shim: { probe_invocations: shim.probe_invocations, counted: shim.counted, ok: shim.ok } },
    mechanism: { evaluated: mechanismEvaluated },
  }, null, 2)}\n`);
  return EXIT_OK;
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntry) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    const code = e instanceof ArgvError ? EXIT_ARGV : e instanceof InstrumentFault ? EXIT_INSTRUMENT : EXIT_FAILED;
    process.stderr.write(`ready-pool-apply-overhead-ab: ${e?.message ?? e}\n`);
    if (code === EXIT_ARGV) process.stderr.write(`${usage()}\n`);
    process.exitCode = code;
  } finally {
    // The extracted revision trees are a means, not the product: they are removed whether the run
    // succeeded or failed, so a refused run never leaves ~180 MB × 2 of untracked checkout behind.
    if (!process.argv.includes("--keep-trees")) cleanupExtractedTrees();
  }
}
