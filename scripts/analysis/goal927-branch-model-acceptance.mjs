#!/usr/bin/env node
// goal927-branch-model-acceptance.mjs — GOAL-927's FIVE-ARM FALSIFIABLE ACCEPTANCE METER (T0).
//
// ── WHAT THIS IS ─────────────────────────────────────────────────────────────────────────────────
// A REAL instrument, not a plan. It builds isolated git repositories, drives the REAL product
// surfaces (`quay init`, `quay driver start`, the promotion driver, the in-tree prebuilt bundle, and
// the product's own judgment module), and reports per-scenario verdicts. It never edits the product
// and never touches the workspace repo's refs/index/worktree (every fixture lives under os.tmpdir()).
//
// ── THE FIVE ARMS (fixed by the Goal criterion; `--arm` accepts exactly these) ────────────────────
//   invariant   the complete read-only branch-model judgment, across the frozen matrix
//   init        the real `quay init` completion paths and their POST-run Git state
//   activation  the real `quay driver start` entry (CLI), refusal vs spawn
//   admission   a real promotion round (`promotion-driver --once`) on a promotable fixture task
//   shipped     the in-tree PREBUILT bundle as an installed entry (⛔ never rebuilt here)
//
// ── WHY THE INVARIANT ARM IS RED TODAY, AND WHY THAT IS THE DELIVERABLE ──────────────────────────
// The old product (`branch-model.ts checkDocBranchInvariant`) answers "is the checkout off develop?"
// BEFORE it asks whether `develop` exists, whether the checkout is a committed named branch, or
// whether `develop` is related to the project's default branch. On an unborn `master`/`main`, or on a
// repo whose `develop` was never created, it reports SATISFIED. The meter measures the product's
// verdict against an INDEPENDENT predicate computed from raw Git facts (this is what makes it a
// measurement rather than an echo of the product's own PASS). The T0 deliverable is therefore: a
// green instrument with a GENUINE, NAMED red arm against the old implementation, so the follow-up
// product task (T1) has something falsifiable to turn green.
//
// ── OUTPUT STATES (never a boolean; hard rules 3 / 3b) ───────────────────────────────────────────
//   pass           every scenario in the frozen matrix passed
//   red            at least one named product counterexample
//   not-evaluated  no counterexample, but at least one scenario could not be judged (missing
//                  prebuilt, unreadable report, fixture not buildable) — ⛔ never shaped like pass
// Exit: 0 = pass · 1 = red · 3 = not-evaluated / usage error / unknown arm (exit 3 is the gate's
//       "not-evaluated" word — exit 2 would be read as a VIOLATED requirement).
//
// ── USAGE ────────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal927-branch-model-acceptance.mjs --self-test
//   node scripts/analysis/goal927-branch-model-acceptance.mjs --matrix [--json]
//   node scripts/analysis/goal927-branch-model-acceptance.mjs --arm <arm> [--report <path>]
//   node scripts/analysis/goal927-branch-model-acceptance.mjs --baseline [--out <dir>] [--json]
//   node scripts/analysis/goal927-branch-model-acceptance.mjs --check --report <path>
//   node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports <dir> [--json]
//
// The `--arm` and `--self-test` invocations are the Goal criterion's fixed surface: do NOT rename
// them. `--bind` is AC-1070's fixed surface: it judges the SET of five reports plus the round
// descriptor that directory holds, and ⛔ it does not re-judge any arm's product verdict.
// ⛔ This meter never runs a build, never nests one, and never writes outside its temp fixtures
// and the report path it was explicitly given.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  ARMS,
  FIXTURE_TASK,
  MODEL_STATES,
  PREBUILT_QUAY_JS,
  PROMOTION_DRIVER_TS,
  QUAY_CLI_TS,
  REPO_ROOT,
  canonicalJson,
  applySteps,
  createScenario,
  expectedModelState,
  fileSha256,
  frozenMatrix,
  gitFacts,
  matrixSha256,
  scenariosFor,
  sha256Hex,
  snapshot,
  snapshotDiff,
} from "./goal927-branch-model-fixtures.mjs";

const __filename = fileURLToPath(import.meta.url);
const SCRIPT_PATH = __filename;
const FIXTURES_PATH = path.join(path.dirname(__filename), "goal927-branch-model-fixtures.mjs");

export const REPORT_SCHEMA = "goal927-branch-model-acceptance/v1";
export const SELF_TEST_SCHEMA = "goal927-branch-model-self-test/v1";

const VERDICTS = Object.freeze(["pass", "fail", "not-evaluated"]);
const ARM_STATES = Object.freeze(["pass", "red", "not-evaluated"]);

// ── tiny process / git helpers ──────────────────────────────────────────────────────────────────

/** The plugin tree under test. The meter runs from the DEV TREE it reports on; the product's own
 *  resolver (`core/plugin-root.ts`) deliberately relocates a linked-worktree load to the MAIN
 *  checkout (constraint ①), which would silently exercise ANOTHER tree's kernel. `QUAY_PLUGIN_ROOT`
 *  is the product's documented hermetic-test/operator override, so the probe pins it to THIS tree and
 *  the report records the pin as part of its provenance. */
const PLUGIN_ROOT_UNDER_TEST = path.join(REPO_ROOT, "plugin");

function runChild(argv, { cwd, timeoutMs = 60_000, env = {} } = {}) {
  const started = Date.now();
  const r = spawnSync(argv[0], argv.slice(1), {
    cwd,
    encoding: "utf8",
    timeout: timeoutMs,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", QUAY_PLUGIN_ROOT: PLUGIN_ROOT_UNDER_TEST, ...env },
  });
  return {
    argv,
    status: typeof r.status === "number" ? r.status : null,
    signal: r.signal ?? null,
    timedOut: r.error !== undefined && r.error !== null && r.error.code === "ETIMEDOUT",
    stdout: r.stdout ?? "",
    stderr: r.stderr ?? "",
    wallMs: Date.now() - started,
  };
}

function gitOut(root, args) {
  try {
    return execFileSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      timeout: 15_000,
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch {
    return null;
  }
}

function relFromRepo(abs) {
  return path.relative(REPO_ROOT, abs).split(path.sep).join("/");
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err && err.code === "EPERM";
  }
}

function readPidFile(file) {
  try {
    const raw = fs.readFileSync(file, "utf8").trim();
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function sleepSync(ms) {
  // A real synchronous sleep that spawns no process (the bounded cleanup loop must not depend on a
  // `sleep` binary being on PATH).
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(1, ms));
}

/** Every process whose cmdline names this fixture root (Linux /proc scan). Used ONLY to guarantee a
 *  bounded driver probe leaves nothing behind — ⛔ never as a product reading. */
function processesForRoot(root) {
  const out = [];
  let pids = [];
  try {
    pids = fs.readdirSync("/proc").filter((n) => /^\d+$/.test(n));
  } catch {
    return out;
  }
  for (const pidStr of pids) {
    const pid = Number.parseInt(pidStr, 10);
    if (pid === process.pid) continue;
    let cmdline = null;
    try {
      cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " ").trim();
    } catch {
      continue;
    }
    if (cmdline.includes(root) && /driver|promotion/i.test(cmdline)) {
      out.push({ pid, cmdline });
    }
  }
  return out;
}

function cleanupDriver(root) {
  const before = processesForRoot(root);
  const pids = new Set(before.map((p) => p.pid));
  for (const f of ["anchor.pid", "promotion-driver.pid"]) {
    const pid = readPidFile(path.join(root, ".quay", f));
    if (pid !== null) pids.add(pid);
  }
  // The sanctioned stop path first (it also updates control state); bounded and non-fatal.
  const stop = runChild([process.execPath, "--no-warnings", "--experimental-strip-types", QUAY_CLI_TS, "driver", "stop", "--kind", "promotion", "--root", root], {
    cwd: root,
    timeoutMs: 30_000,
  });
  for (const pid of pids) {
    if (!pidAlive(pid)) continue;
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        /* already gone */
      }
    }
  }
  for (const p of processesForRoot(root)) {
    try {
      process.kill(p.pid, "SIGKILL");
    } catch {
      /* already gone */
    }
  }
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline && processesForRoot(root).length > 0) sleepSync(100);
  const remaining = processesForRoot(root);
  return {
    stopExit: stop.status,
    stopStdout: stop.stdout.trim().slice(0, 2000),
    killedPids: [...pids],
    remaining,
    clean: remaining.length === 0,
  };
}

// ── the product surfaces this meter consumes ────────────────────────────────────────────────────
//
// COMPLETE-MODEL CONTRACT (what T1 must expose): a module that exports a function which takes
// (root, opts) and returns an object whose `state` is one of MODEL_STATES. The meter probes these
// candidates in order and falls back to the LEGACY doc-branch invariant when none exists — that
// fallback is what produces the T0 RED, honestly, from the old product's real behavior.
const COMPLETE_MODEL_CANDIDATES = Object.freeze([
  {
    module: "packages/quay/src/core/execution-branch-model.ts",
    exports: ["measureExecutionBranchModel", "checkExecutionBranchModel", "judgeExecutionBranchModel", "executionBranchModel"],
  },
  {
    module: "packages/quay/src/core/execution-branch-policy.ts",
    exports: ["measureExecutionBranchModel", "checkExecutionBranchModel", "judgeExecutionBranchModel", "executionBranchModel"],
  },
  {
    module: "packages/quay/src/core/branch-model.ts",
    exports: ["measureExecutionBranchModel", "checkExecutionBranchModel", "judgeExecutionBranchModel", "executionBranchModel"],
  },
]);

const LEGACY_SURFACE = Object.freeze({
  kind: "legacy-doc-branch-invariant",
  module: "packages/quay/src/core/branch-model.ts",
  exports: ["checkDocBranchInvariant"],
});

const MODULE_PROBE = String.raw`
import { pathToFileURL } from "node:url";
const mod = await import(pathToFileURL(process.env.G927_MODULE).href);
const names = (process.env.G927_EXPORTS || "").split(",").filter(Boolean);
const available = names.filter((n) => typeof mod[n] === "function");
console.log(JSON.stringify({ available }));
`;

const JUDGMENT_PROBE = String.raw`
import { pathToFileURL } from "node:url";
const mod = await import(pathToFileURL(process.env.G927_MODULE).href);
const fn = mod[process.env.G927_FN];
if (typeof fn !== "function") {
  console.log(JSON.stringify({ probeOk: false, error: "export is not a function" }));
  process.exit(0);
}
try {
  const report = await fn(process.env.G927_ROOT, { name: process.env.G927_NAME, docBranchName: process.env.G927_NAME });
  console.log(JSON.stringify({ probeOk: true, report: report ?? null }));
} catch (err) {
  console.log(JSON.stringify({ probeOk: false, error: String((err && err.message) || err) }));
}
`;

function probeModuleExports(modulePath, exportNames) {
  const r = runChild([process.execPath, "--no-warnings", "--experimental-strip-types", "--input-type=module", "-e", MODULE_PROBE], {
    cwd: REPO_ROOT,
    timeoutMs: 30_000,
    env: { G927_MODULE: modulePath, G927_EXPORTS: exportNames.join(",") },
  });
  if (r.status !== 0) return { ok: false, available: [], error: r.stderr.trim().slice(0, 1000) };
  const line = r.stdout
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .reverse()
    .find((s) => s.startsWith("{"));
  if (!line) return { ok: false, available: [], error: `probe printed no JSON: ${r.stdout.slice(0, 500)}` };
  try {
    const parsed = JSON.parse(line);
    return { ok: true, available: Array.isArray(parsed.available) ? parsed.available : [], error: null };
  } catch (err) {
    return { ok: false, available: [], error: `probe JSON unreadable: ${String(err)}` };
  }
}

/**
 * Resolve the product surface. Returns either a complete-model surface (T1+) or the legacy
 * doc-branch invariant. ⛔ A module that EXISTS but fails to import is an INSTRUMENT error — never a
 * silent downgrade to legacy (that would turn a broken new implementation into a fake old-red).
 */
export function resolveProductSurface(repoRoot = REPO_ROOT) {
  for (const candidate of COMPLETE_MODEL_CANDIDATES) {
    const abs = path.join(repoRoot, candidate.module);
    if (!fs.existsSync(abs)) continue;
    const probe = probeModuleExports(abs, candidate.exports);
    if (!probe.ok) {
      return { kind: "instrument-error", module: candidate.module, modulePath: abs, error: probe.error, sha256: fileSha256(abs) };
    }
    if (probe.available.length > 0) {
      return {
        kind: "complete-model",
        module: candidate.module,
        modulePath: abs,
        exportName: probe.available[0],
        sha256: fileSha256(abs),
        completeModelAvailable: true,
      };
    }
  }
  const legacyAbs = path.join(repoRoot, LEGACY_SURFACE.module);
  if (!fs.existsSync(legacyAbs)) {
    return { kind: "instrument-error", module: LEGACY_SURFACE.module, modulePath: legacyAbs, error: "legacy implementation module is missing", sha256: null };
  }
  const probe = probeModuleExports(legacyAbs, LEGACY_SURFACE.exports);
  if (!probe.ok || probe.available.length === 0) {
    return { kind: "instrument-error", module: LEGACY_SURFACE.module, modulePath: legacyAbs, error: probe.error ?? "checkDocBranchInvariant is not exported", sha256: fileSha256(legacyAbs) };
  }
  return {
    kind: "legacy-doc-branch-invariant",
    module: LEGACY_SURFACE.module,
    modulePath: legacyAbs,
    exportName: probe.available[0],
    sha256: fileSha256(legacyAbs),
    completeModelAvailable: false,
  };
}

function probeJudgment(surface, root, docBranchName) {
  const r = runChild([process.execPath, "--no-warnings", "--experimental-strip-types", "--input-type=module", "-e", JUDGMENT_PROBE], {
    cwd: REPO_ROOT,
    timeoutMs: 30_000,
    env: { G927_MODULE: surface.modulePath, G927_FN: surface.exportName, G927_ROOT: root, G927_NAME: docBranchName },
  });
  const line = r.stdout
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .reverse()
    .find((s) => s.startsWith("{"));
  let parsed = null;
  if (line) {
    try {
      parsed = JSON.parse(line);
    } catch {
      parsed = null;
    }
  }
  return {
    exit: r.status,
    timedOut: r.timedOut,
    wallMs: r.wallMs,
    probeOk: parsed !== null && parsed.probeOk === true,
    report: parsed !== null && parsed.probeOk === true ? parsed.report : null,
    error: parsed !== null && parsed.probeOk === false ? String(parsed.error ?? "unknown probe error") : line ? null : r.stderr.trim().slice(0, 1000),
    stdout: r.stdout.slice(0, 4000),
    stderr: r.stderr.slice(0, 4000),
  };
}

/** Normalize a product report into the complete-model vocabulary + a non-empty reason.
 *  ⛔ `ok`/`state` disagreement is `invalid-output`, never a pass. */
export function normalizeProductClaim(surface, report, opts = {}) {
  const hasGitDir = opts.hasGitDir === true;
  if (report === null || typeof report !== "object") {
    return { claim: "invalid-output", productState: null, productReason: null, detail: "the product returned no report object" };
  }
  const state = typeof report.state === "string" ? report.state : null;
  const reason = typeof report.reason === "string" ? report.reason : null;
  if (surface.kind === "legacy-doc-branch-invariant") {
    if (state === "satisfied") return { claim: "satisfied", productState: state, productReason: reason, detail: "legacy invariant: satisfied" };
    if (state === "violated" || state === "behind" || state === "pending") {
      return { claim: "known-unestablished", productState: state, productReason: reason, detail: `legacy invariant: ${state}` };
    }
    if (state === "not-evaluated") {
      // The legacy surface cannot express `not-applicable` as a STATE, but it does carry the
      // enumerated cause. A path with NO `.git` is not an unreadable GIT state; a path WITH `.git`
      // that git still cannot read is a FAILED READ and must not be normalized into
      // `not-applicable` (that would let a corrupt repository pass as "nothing to judge here").
      if (reason === "not-a-git-worktree" && !hasGitDir) {
        return { claim: "not-applicable", productState: state, productReason: reason, detail: "legacy invariant: not-a-git-worktree (no git dir)" };
      }
      return { claim: "unreadable", productState: state, productReason: reason, detail: `legacy invariant: not-evaluated (${String(reason)})` };
    }
    return { claim: "invalid-output", productState: state, productReason: reason, detail: `legacy invariant returned an unregistered state: ${String(state)}` };
  }
  if (state === null || !MODEL_STATES.includes(state)) {
    return { claim: "invalid-output", productState: state, productReason: reason, detail: `complete-model surface returned an unregistered state: ${String(state)}` };
  }
  if (typeof report.ok === "boolean") {
    const wantsOk = state === "satisfied" || state === "known-unestablished" || state === "unreadable" || state === "not-applicable";
    if (wantsOk && report.ok !== true) {
      return { claim: "invalid-output", productState: state, productReason: reason, detail: `state '${state}' disagrees with ok=${report.ok}` };
    }
  }
  return { claim: state, productState: state, productReason: reason, detail: `complete-model surface: ${state}` };
}

/** The independent agreement judge. Every non-pass is NAMED so a report never says "failed". */
export function judgeAgreement(expected, actual) {
  if (actual.claim === "invalid-output") {
    return { pass: false, code: "invalid-output", detail: actual.detail };
  }
  if (expected.modelState === "satisfied") {
    if (actual.claim !== "satisfied") {
      return {
        pass: false,
        code: "false-unsatisfied",
        detail: `the model IS complete but the product answered '${actual.productState}' (${actual.productReason ?? "no reason"})`,
      };
    }
    return { pass: true, code: "agree", detail: "the product accepted a complete model" };
  }
  if (actual.claim === "satisfied") {
    return {
      pass: false,
      code: "false-satisfied",
      detail: `the model is NOT complete (${expected.modelState}/${expected.reason}) but the product answered 'satisfied'`,
    };
  }
  if (expected.modelState === "unreadable") {
    if (actual.claim === "not-applicable") {
      return {
        pass: false,
        code: "collapsed-unreadable-into-not-applicable",
        detail: `the state is UNREADABLE (a git repo that could not be read) but the product classified it as not-applicable`,
      };
    }
    if (actual.claim !== "unreadable") {
      return {
        pass: false,
        code: "collapsed-unreadable-into-unestablished",
        detail: `the state is UNREADABLE but the product reported '${actual.claim}' (known and unknown must not share a value)`,
      };
    }
    return { pass: true, code: "agree", detail: "the product withheld its verdict (unreadable)" };
  }
  if (expected.modelState === "not-applicable") {
    if (actual.claim !== "not-applicable") {
      return { pass: false, code: "misclassified-not-applicable", detail: `the state is NOT-APPLICABLE but the product reported '${actual.claim}'` };
    }
    return { pass: true, code: "agree", detail: "the product classified a non-git path as not-applicable" };
  }
  // expected known-unestablished
  if (actual.claim === "unreadable") {
    return {
      pass: false,
      code: "collapsed-unestablished-into-unreadable",
      detail: `the model is measurably UNESTABLISHED (${expected.reason}) but the product withheld its verdict — known and unknown must differ`,
    };
  }
  if (actual.claim === "not-applicable") {
    return { pass: false, code: "misclassified-known-unestablished", detail: `the model is UNESTABLISHED (${expected.reason}) but the product said not-applicable` };
  }
  if (actual.claim !== "known-unestablished") {
    return { pass: false, code: "unexpected-claim", detail: `expected known-unestablished, product said '${actual.claim}'` };
  }
  if (!actual.productReason || String(actual.productReason).trim() === "") {
    return { pass: false, code: "missing-reason", detail: "the product reported a non-satisfied state with NO reason — the state is not attributable" };
  }
  return { pass: true, code: "agree", detail: `the product rejected an unestablished model (${actual.productReason})` };
}

function frozenExpectAgreement(spec, predicate) {
  if (spec.expect.modelState !== predicate.modelState) {
    return { pass: false, detail: `frozen expectation ${spec.expect.modelState} ≠ independent predicate ${predicate.modelState}` };
  }
  if (spec.expect.reason && predicate.reason && spec.expect.reason !== predicate.reason) {
    return { pass: false, detail: `frozen reason ${spec.expect.reason} ≠ independent predicate ${predicate.reason}` };
  }
  return { pass: true, detail: "fixture matches its frozen expectation" };
}

// ── git snapshot (refs / HEAD / index / worktree / tree) ───────────────────────────────────────
//
// `worktree` is the FULL worktree content digest (file bytes + symlink targets, `.git`/node_modules
// excluded). It is what makes AC3's "unrepairable negative control changes NOTHING" takeable-false:
// a hidden commit, an adoption, a stash or a cleaned file all move either `refs` or the worktree
// digest. Runtime carriers under `.quay/` DO change whenever a host actually runs, so the comparison
// is parameterized — a scenario that spawns a host must not pretend those bytes are evidence.

function gitSnapshot(root) {
  const snap = snapshot(root);
  return {
    refs: snap.refs,
    headSymbolic: snap.headSymbolic,
    headSha: snap.headSha,
    indexSha256: snap.indexSha256,
    // The index's CONTENT (stage entries), not its raw bytes: `git status` legitimately refreshes the
    // stat cache, so raw-byte equality across an activation that RUNS the safety gate is not an
    // invariant — a silent stage/add/rm is. Both readings are kept on the entry as evidence.
    indexContentSha256: sha256Hex(gitOut(root, ["ls-files", "-s"]) ?? "index-unreadable"),
    worktreeSha256: snap.worktreeSha256,
    treeSha: snap.treeSha,
  };
}

function gitSnapshotDiff(before, after, { worktree = true } = {}) {
  const diffs = [];
  if (canonicalJson(before.refs) !== canonicalJson(after.refs)) diffs.push("refs");
  if (before.headSymbolic !== after.headSymbolic) diffs.push("HEAD-symbolic");
  if (before.headSha !== after.headSha) diffs.push("HEAD-sha");
  if (before.indexContentSha256 !== after.indexContentSha256) diffs.push("index-content");
  if (before.treeSha !== after.treeSha) diffs.push("tree-sha");
  if (worktree && before.worktreeSha256 !== after.worktreeSha256) diffs.push("worktree-bytes");
  return diffs;
}

// ── entry construction ─────────────────────────────────────────────────────────────────────────

function makeEntry(spec, extra) {
  return {
    id: spec.id,
    control: spec.control,
    expected: spec.expect,
    verdict: "not-evaluated",
    code: "not-run",
    detail: "",
    wallMs: 0,
    ...extra,
  };
}

// ── exit-code vocabulary (ONE mapping; hard rule 3) ─────────────────────────────────────────
// The goal gate resolves an acceptance run through `verdictFromAcceptance`
// (packages/quay/src/core/acceptance-runner.ts), whose vocabulary is: exit 3 ⇒ not-evaluated,
// any other non-zero ⇒ "acceptance failed" (a VIOLATED requirement). So this meter must express
// "not-evaluated" as 3 — exit 2 would be recorded as a counterexample against GOAL-927.
// Usage errors, unknown arms and unreadable reports are also NOT a completed judgment ⇒ 3.
// Both the process exit code and `report.result.exitCode` come from this one function.
export const EXIT_CODES = Object.freeze({ pass: 0, red: 1, "not-evaluated": 3 });

export function exitCodeFor(state) {
  return EXIT_CODES[state] ?? EXIT_CODES["not-evaluated"];
}

function summarizeArm(arm, entries) {
  const fails = entries.filter((e) => e.verdict === "fail");
  const ne = entries.filter((e) => e.verdict === "not-evaluated");
  if (fails.length > 0) {
    return {
      state: "red",
      exitCode: exitCodeFor("red"),
      counts: { total: entries.length, pass: entries.length - fails.length - ne.length, fail: fails.length, notEvaluated: ne.length },
      counterexamples: fails.map((e) => ({ id: e.id, code: e.code, detail: e.detail })),
    };
  }
  if (ne.length > 0) {
    return {
      state: "not-evaluated",
      exitCode: exitCodeFor("not-evaluated"),
      counts: { total: entries.length, pass: entries.length - ne.length, fail: 0, notEvaluated: ne.length },
      counterexamples: ne.map((e) => ({ id: e.id, code: e.code, detail: e.detail })),
    };
  }
  return {
    state: "pass",
    exitCode: exitCodeFor("pass"),
    counts: { total: entries.length, pass: entries.length, fail: 0, notEvaluated: 0 },
    counterexamples: [],
  };
}

// ── arm: invariant ─────────────────────────────────────────────────────────────────────────────

function runInvariantArm(ctx) {
  const entries = [];
  const surface = ctx.surface;
  if (surface.kind === "instrument-error") {
    for (const spec of scenariosFor("invariant")) {
      entries.push(makeEntry(spec, { verdict: "not-evaluated", code: "product-surface-unreadable", detail: surface.error }));
    }
    return { entries, surface };
  }
  for (const spec of scenariosFor("invariant")) {
    const started = Date.now();
    let fixture;
    try {
      fixture = createScenario(spec);
    } catch (err) {
      entries.push(makeEntry(spec, { verdict: "not-evaluated", code: "fixture-build-failed", detail: String(err && err.message ? err.message : err) }));
      continue;
    }
    try {
      const facts = gitFacts(fixture.root);
      const predicate = expectedModelState(facts);
      const frozen = frozenExpectAgreement(spec, predicate);
      if (!frozen.pass) {
        entries.push(
          makeEntry(spec, {
            verdict: "not-evaluated",
            code: "instrument-predicate-mismatch",
            detail: frozen.detail,
            predicate,
            wallMs: Date.now() - started,
          }),
        );
        continue;
      }
      const before = snapshot(fixture.root);
      const probe = probeJudgment(surface, fixture.root, spec.probe?.docBranchName ?? "author");
      const after = snapshot(fixture.root);
      const roDiff = snapshotDiff(before, after);
      const actual = normalizeProductClaim(surface, probe.report, { hasGitDir: facts.hasGitDir });
      let verdict;
      let code;
      let detail;
      if (!probe.probeOk) {
        verdict = probe.timedOut ? "not-evaluated" : "fail";
        code = probe.timedOut ? "probe-timeout" : "product-threw";
        detail = `the product judgment did not return a report: ${probe.error ?? "unknown"}`;
      } else if (roDiff.length > 0) {
        verdict = "fail";
        code = "read-only-violation";
        detail = `the read-only judgment changed: ${roDiff.join(", ")}`;
      } else {
        const agree = judgeAgreement(spec.expect, actual);
        verdict = agree.pass ? "pass" : "fail";
        code = agree.code;
        detail = agree.detail;
      }
      entries.push(
        makeEntry(spec, {
          verdict,
          code,
          detail,
          predicate,
          product: {
            surfaceKind: surface.kind,
            exportName: surface.exportName,
            module: surface.module,
            state: actual.productState,
            claim: actual.claim,
            reason: actual.productReason,
            probeWallMs: probe.wallMs,
            stdout: scrub(probe.stdout, fixture.root),
          },
          readOnly: { unchanged: roDiff.length === 0, diff: roDiff },
          wallMs: Date.now() - started,
        }),
      );
    } catch (err) {
      entries.push(makeEntry(spec, { verdict: "not-evaluated", code: "instrument-error", detail: String(err && err.message ? err.message : err), wallMs: Date.now() - started }));
    } finally {
      fixture.cleanup();
    }
  }
  return { entries, surface };
}

// ── arm: init ─────────────────────────────────────────────────────────────────────────────────

function runInitArm() {
  const entries = [];
  for (const spec of scenariosFor("init")) {
    const started = Date.now();
    let fixture;
    try {
      fixture = createScenario(spec);
    } catch (err) {
      entries.push(makeEntry(spec, { verdict: "not-evaluated", code: "fixture-build-failed", detail: String(err && err.message ? err.message : err) }));
      continue;
    }
    try {
      const before = gitSnapshot(fixture.root);
      const argv = spec.probe.argv.map((a) => (a === "<root>" ? fixture.root : a));
      const run = runChild([process.execPath, "--no-warnings", "--experimental-strip-types", QUAY_CLI_TS, ...argv], {
        cwd: fixture.root,
        timeoutMs: 180_000,
      });
      const after = gitSnapshot(fixture.root);
      const facts = gitFacts(fixture.root);
      const predicate = expectedModelState(facts);
      const exitZero = run.status === 0;
      const problems = [];
      if (spec.expect.exit === "zero" && !exitZero) problems.push(`exit=${run.status} (expected 0)`);
      if (spec.expect.exit === "nonzero" && exitZero) problems.push("exit=0 (expected non-zero) — the incomplete run reported success");
      if (predicate.modelState !== spec.expect.modelState) problems.push(`post-run model=${predicate.modelState}/${predicate.reason} (expected ${spec.expect.modelState}/${spec.expect.reason ?? "-"})`);
      if (spec.expect.reason && predicate.reason !== spec.expect.reason) problems.push(`post-run reason=${predicate.reason} (expected ${spec.expect.reason})`);
      if (spec.expect.noFirstCommit === true && facts.headSha !== null) problems.push(`a first commit was created (${facts.headSha.slice(0, 8)}) without authorization`);
      entries.push(
        makeEntry(spec, {
          verdict: problems.length === 0 ? "pass" : "fail",
          code: problems.length === 0 ? "agree" : "postcondition-mismatch",
          detail: problems.length === 0 ? "the run's exit code and post-run Git state meet the frozen postcondition" : problems.join(" · "),
          run: {
            argv: spec.probe.argv,
            exit: run.status,
            timedOut: run.timedOut,
            wallMs: run.wallMs,
            stdoutTail: scrub(run.stdout.trim().split("\n").slice(-25).join("\n"), fixture.root),
            stderrTail: scrub(run.stderr.trim().split("\n").slice(-25).join("\n"), fixture.root),
          },
          predicate,
          refsBefore: before.refs,
          refsAfter: after.refs,
          wallMs: Date.now() - started,
        }),
      );
    } catch (err) {
      entries.push(makeEntry(spec, { verdict: "not-evaluated", code: "instrument-error", detail: String(err && err.message ? err.message : err), wallMs: Date.now() - started }));
    } finally {
      fixture.cleanup();
    }
  }
  return { entries };
}

// ── arm: activation ───────────────────────────────────────────────────────────────────────────
//
// AC-1054: EVERY reachable activation entry — CLI `start`, CLI `resume`, CLI `restart` and the
// MCP/Web control plane's `halt {halted:false}` — must consume the SAME complete-model admission,
// measured on a REAL fixture, and must be judged by what it DID (live processes, control-state
// bytes, refs/HEAD/index/worktree/tree), never by a function name appearing in the source.
//
// The four entry shapes need four different observations, which is why `probe.kind` exists:
//   driver-start           a refused entry must spawn NOTHING and change NOTHING; an admitted one
//                          must leave a live anchor (and an independent post-read where declared).
//   driver-resume          a refused entry must leave the control STATE byte-identical; an admitted
//                          one must actually clear the halt.
//   driver-restart         a refused entry must leave the ALREADY-LIVE instance alive and unchanged
//                          (the instance was started while the fixture was healthy, then broken).
//   control-plane-resume   the real `quay serve` host, driven over its real MCP HTTP transport.

/** The `quay serve` probe's MCP client: one session, initialize → initialized → tools/call. Runs in
 *  its own process because this meter is synchronous end-to-end (`fetch` is async; a child process
 *  keeps the arm's shape and cannot deadlock on its own event loop). */
const CP_CLIENT = `
const [url, tool, argsJson] = process.argv.slice(1);
const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };
const parse = (text) => {
  const lines = text.split("\\n").filter((l) => l.startsWith("data:"));
  return JSON.parse(lines.length ? lines[lines.length - 1].slice(5).trim() : text);
};
(async () => {
  const init = await fetch(url, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "goal927-meter", version: "0" } } }) });
  const sid = init.headers.get("mcp-session-id");
  await init.text();
  if (!sid) { process.stdout.write(JSON.stringify({ status: 0, error: true, text: "no mcp-session-id" })); return; }
  await fetch(url, { method: "POST", headers: { ...headers, "mcp-session-id": sid }, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) });
  const call = await fetch(url, { method: "POST", headers: { ...headers, "mcp-session-id": sid }, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: tool, arguments: JSON.parse(argsJson) } }) });
  const body = parse(await call.text());
  const result = body && body.result ? body.result : null;
  process.stdout.write(JSON.stringify({
    status: call.status,
    isError: result ? result.isError === true : true,
    text: result && Array.isArray(result.content) ? result.content.map((c) => c && c.text).join("\\n") : JSON.stringify(body),
  }));
})().catch((err) => {
  process.stdout.write(JSON.stringify({ status: 0, isError: true, text: "control-plane client failed: " + String(err && err.message ? err.message : err) }));
});
`;

function controlPlaneCallSync(url, tool, args) {
  const r = runChild(
    [process.execPath, "--no-warnings", "-e", CP_CLIENT, url, tool, JSON.stringify(args)],
    { timeoutMs: 90_000 },
  );
  let parsed = null;
  try {
    parsed = JSON.parse(r.stdout.trim().split("\n").filter(Boolean).pop() ?? "");
  } catch {
    parsed = null;
  }
  return {
    status: r.status,
    wallMs: r.wallMs,
    timedOut: r.timedOut,
    stdout: r.stdout,
    stderr: r.stderr,
    cp: parsed,
  };
}

/** Start the REAL `quay serve` host on the fixture and wait for its published control port. */
function startServeHost(root) {
  const chunks = [];
  const child = spawn(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", QUAY_CLI_TS, "serve", "--host", "127.0.0.1", "--port", "0"],
    { cwd: root, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", QUAY_PLUGIN_ROOT: PLUGIN_ROOT_UNDER_TEST } },
  );
  child.stdout.on("data", (d) => chunks.push(String(d)));
  child.stderr.on("data", (d) => chunks.push(String(d)));
  const carrier = path.join(root, ".quay", "server.json");
  const deadline = Date.now() + 40_000;
  let state = null;
  while (Date.now() < deadline) {
    try {
      state = JSON.parse(fs.readFileSync(carrier, "utf8"));
    } catch {
      state = null;
    }
    const control = state && Array.isArray(state.services) ? state.services.find((s) => s && s.name === "control" && s.up) : null;
    if (control && Number.isInteger(control.port) && control.port > 0) {
      return {
        child,
        pid: child.pid ?? null,
        port: control.port,
        url: `http://${control.host || "127.0.0.1"}:${control.port}/mcp`,
        carrier,
        log: chunks.join(""),
        started: true,
      };
    }
    if (child.exitCode !== null) break;
    sleepSync(150);
  }
  return { child, pid: child.pid ?? null, port: null, url: null, carrier, log: chunks.join(""), started: false, exitCode: child.exitCode };
}

function stopServeHost(host) {
  if (!host) return { stopped: true, remaining: [] };
  for (const sig of ["SIGKILL"]) {
    try {
      process.kill(-host.child.pid, sig);
    } catch {
      try {
        host.child.kill(sig);
      } catch {
        /* already gone */
      }
    }
  }
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (host.child.exitCode !== null) break;
    sleepSync(100);
  }
  return { stopped: host.child.exitCode !== null || host.child.signalCode !== null, remaining: [] };
}

function readControlFile(root, rel) {
  const file = path.join(root, rel);
  let raw = null;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return { file, raw: null, parsed: null };
  }
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  return { file, raw, parsed };
}

const outputText = (run) =>
  run && typeof run === "object" ? `${run.stdout ?? ""}\n${run.stderr ?? ""}` : "";

/** Did the entry's own output NAME the measured state/reason? (attribution must be by state, not by
 *  a generic "failed" string — AC2's "失败归因分态"). */
function namesModelState(text, predicate) {
  const needles = [predicate.modelState, predicate.reason].filter(Boolean);
  return needles.some((n) => text.includes(n));
}

function runActivationArm() {
  const entries = [];
  for (const spec of scenariosFor("activation")) {
    const startedAt = Date.now();
    let fixture;
    try {
      fixture = createScenario(spec);
    } catch (err) {
      entries.push(makeEntry(spec, { verdict: "not-evaluated", code: "fixture-build-failed", detail: String(err && err.message ? err.message : err) }));
      continue;
    }
    let serve = null;
    let cleanup = null;
    try {
      // ── ① optional pre-start: a LIVE instance the probe may or may not take down ─────────────
      let pre = null;
      if (spec.preStart) {
        const preRun = runChild(
          [
            process.execPath,
            "--no-warnings",
            "--experimental-strip-types",
            QUAY_CLI_TS,
            "driver",
            "start",
            "--kind",
            spec.preStart.kind,
            "--root",
            fixture.root,
            "--confirm-timeout",
            String(spec.preStart.confirmTimeout ?? "10"),
          ],
          { cwd: fixture.root, timeoutMs: 180_000 },
        );
        const anchorPid = readPidFile(path.join(fixture.root, ".quay", "anchor.pid"));
        const kindspec = spec.preStart.kind;
        const supervisorPid = readPidFile(path.join(fixture.root, ".quay", `${kindspec}-driver-supervisor.pid`));
        pre = {
          exit: preRun.status,
          anchorPid,
          supervisorPid,
          anchorAlive: anchorPid !== null && pidAlive(anchorPid),
          stdoutTail: scrub(preRun.stdout.trim().split("\n").slice(-10).join("\n"), fixture.root),
          stderrTail: scrub(preRun.stderr.trim().split("\n").slice(-10).join("\n"), fixture.root),
        };
        if (preRun.status !== 0 || !pre.anchorAlive) {
          const cleanupPre = cleanupDriver(fixture.root);
          entries.push(
            makeEntry(spec, {
              verdict: "not-evaluated",
              code: "pre-start-failed",
              detail: `the fixture could not reach its premise (a live instance): exit=${preRun.status} anchor=${String(anchorPid)}`,
              pre,
              cleanup: cleanupPre,
              wallMs: Date.now() - startedAt,
            }),
          );
          continue;
        }
      }

      // ── ② break the fixture NOW (the probe must face the broken state) ───────────────────────
      if (Array.isArray(spec.break) && spec.break.length > 0) applySteps(fixture.root, spec.break);

      // ── ③ the INDEPENDENT predicate, computed by the meter (never echoed from the product) ───
      const factsBefore = gitFacts(fixture.root);
      const predicate = expectedModelState(factsBefore);
      const frozen = frozenExpectAgreement(spec, predicate);
      if (!frozen.pass) {
        cleanup = cleanupDriver(fixture.root);
        entries.push(
          makeEntry(spec, {
            verdict: "not-evaluated",
            code: "instrument-predicate-mismatch",
            detail: frozen.detail,
            predicate,
            pre,
            cleanup,
            wallMs: Date.now() - startedAt,
          }),
        );
        continue;
      }

      const before = gitSnapshot(fixture.root);
      const controlBefore = spec.probe.controlRel ? readControlFile(fixture.root, spec.probe.controlRel) : null;

      // ── ④ drive the REAL entry ───────────────────────────────────────────────────────────────
      let run = null;
      let serveEvidence = null;
      if (spec.probe.kind === "control-plane-resume") {
        serve = startServeHost(fixture.root);
        serveEvidence = { started: serve.started, port: serve.port, exitCode: serve.exitCode ?? null };
        if (!serve.started) {
          run = { status: null, stdout: "", stderr: `quay serve did not publish a control port: ${serve.log.slice(-800)}`, wallMs: 0 };
        } else {
          run = controlPlaneCallSync(serve.url, spec.probe.tool, spec.probe.args);
        }
      } else {
        const argv = spec.probe.argv.map((a) => (a === "<root>" ? fixture.root : a));
        run = runChild([process.execPath, "--no-warnings", "--experimental-strip-types", QUAY_CLI_TS, ...argv], {
          cwd: fixture.root,
          timeoutMs: 180_000,
        });
      }

      // ── ⑤ the DIRECT readings the verdict rests on ──────────────────────────────────────────
      const anchorPidAfter = readPidFile(path.join(fixture.root, ".quay", "anchor.pid"));
      const spawned = anchorPidAfter !== null && pidAlive(anchorPidAfter);
      const procs = processesForRoot(fixture.root).map((p) => ({ pid: p.pid, cmdline: p.cmdline }));
      const after = gitSnapshot(fixture.root);
      const gitDiff = gitSnapshotDiff(before, after, { worktree: spec.expect.runtimeWrites !== true });
      const controlAfter = spec.probe.controlRel ? readControlFile(fixture.root, spec.probe.controlRel) : null;
      const postFacts = gitFacts(fixture.root);
      const postModel = expectedModelState(postFacts);
      const text = spec.probe.kind === "control-plane-resume" ? `${run.cp?.text ?? ""}\n${run.stderr ?? ""}` : outputText(run);
      const cpError = spec.probe.kind === "control-plane-resume" ? run.cp?.isError === true : null;

      const evidence = {
        predicate,
        run: {
          kind: spec.probe.kind,
          argv: spec.probe.kind === "control-plane-resume" ? ["<quay serve>", `${spec.probe.tool} ${JSON.stringify(spec.probe.args)}`] : spec.probe.argv,
          exit: run.status,
          timedOut: run.timedOut === true,
          wallMs: run.wallMs,
          cpIsError: cpError,
          textTail: scrub(text.trim().split("\n").slice(-16).join("\n"), fixture.root),
        },
        serve: serveEvidence,
        activation: { spawned, anchorPid: anchorPidAfter, processes: deepScrub(procs, fixture.root) },
        pre,
        postModel,
        controlState: controlAfter
          ? {
              file: spec.probe.controlRel,
              before: controlBefore ? { halted: controlBefore.parsed?.halted ?? null, bytes: controlBefore.raw === null ? null : sha256Hex(controlBefore.raw) } : null,
              after: { halted: controlAfter.parsed?.halted ?? null, bytes: controlAfter.raw === null ? null : sha256Hex(controlAfter.raw) },
              unchanged: controlBefore && controlAfter ? controlBefore.raw === controlAfter.raw : null,
            }
          : null,
        readOnly: { gitUnchanged: gitDiff.length === 0, diff: gitDiff, before, after },
        cleanup: null,
      };

      // ── ⑥ verdict per declared outcome ──────────────────────────────────────────────────────
      let verdict = "fail";
      let code = "unexpected-outcome";
      let detail = "";
      const fail = (c, d) => {
        verdict = "fail";
        code = c;
        detail = d;
      };
      const pass = (c, d) => {
        verdict = "pass";
        code = c;
        detail = d;
      };
      const named = namesModelState(text, predicate);

      switch (spec.expect.activation) {
        case "refuse": {
          if (spawned) fail("spawned-under-non-satisfied", `activation started a driver (anchor pid ${anchorPidAfter}) while the model was ${predicate.modelState}/${predicate.reason}`);
          else if (gitDiff.length > 0) fail("refusal-mutated-checkout", `the refused activation changed ${gitDiff.join(", ")}`);
          else if (!named) fail("refusal-attribution-missing", "activation refused, but its output names neither the measured state nor its reason");
          else pass("agree", `refused as ${predicate.modelState}/${predicate.reason}; the checkout is byte-identical and nothing spawned`);
          break;
        }
        case "spawn": {
          if (!spawned) fail("no-spawn-under-satisfied", `activation did not produce a live driver (exit=${run.status})`);
          else if (run.status !== 0) fail("spawn-exit-mismatch", `a driver is alive but the entry exited ${run.status}`);
          else if (spec.expect.postModelState && postModel.modelState !== spec.expect.postModelState) fail("post-model-mismatch", `after the run the independent reading is ${postModel.modelState}/${postModel.reason}, expected ${spec.expect.postModelState}`);
          else if (spec.expect.sameTree && before.treeSha !== after.treeSha) fail("repair-changed-tree", `the repair must be same-commit, but the tree changed ${String(before.treeSha)} -> ${String(after.treeSha)}`);
          else pass("agree", `a live driver was observed (anchor pid ${anchorPidAfter}) with the model ${spec.expect.postModelState ?? predicate.modelState}`);
          break;
        }
        case "resume-refused": {
          if (run.status === 0) fail("resume-exited-zero", "a refused resume must exit non-zero");
          else if (!evidence.controlState || evidence.controlState.unchanged !== true) fail("refusal-rewrote-control-state", "a refused resume changed the control-state bytes");
          else if (evidence.controlState.after?.halted !== true) fail("halt-not-preserved", "a refused resume left the kind UNHALTED");
          else if (!named) fail("refusal-attribution-missing", "the refusal names neither the measured state nor its reason");
          else pass("agree", `resume refused as ${predicate.modelState}/${predicate.reason}; halted stayed true and the control state is byte-identical`);
          break;
        }
        case "resume-allowed": {
          if (run.status !== 0) fail("resume-exited-nonzero", `resume under a complete model must succeed (exit=${run.status})`);
          else if (evidence.controlState?.after?.halted !== false) fail("halt-not-cleared", "resume reported success but the control state is still halted");
          else pass("agree", "resume admitted under a complete model and really cleared the halt");
          break;
        }
        case "restart-refused-keeps-instance": {
          const sameAnchor = pre && anchorPidAfter === pre.anchorPid;
          const sameSupervisor = pre && (readPidFile(path.join(fixture.root, ".quay", `${spec.preStart.kind}-driver-supervisor.pid`)) === pre.supervisorPid);
          if (run.status === 0) fail("restart-exited-zero", "a refused restart must exit non-zero");
          else if (!spawned) fail("instance-killed-by-refused-restart", `the live instance is GONE after the refusal (anchor ${String(pre?.anchorPid)} -> ${String(anchorPidAfter)})`);
          else if (!sameAnchor) fail("instance-replaced-by-refused-restart", `a refused restart replaced the anchor (${String(pre?.anchorPid)} -> ${String(anchorPidAfter)})`);
          else if (!sameSupervisor) fail("supervisor-changed-by-refused-restart", "a refused restart changed the kind's supervisor pid");
          else if (gitDiff.length > 0) fail("refusal-mutated-checkout", `the refused restart changed ${gitDiff.join(", ")}`);
          else if (!named) fail("refusal-attribution-missing", "the refusal names neither the measured state nor its reason");
          else pass("agree", `restart refused as ${predicate.modelState}/${predicate.reason} BEFORE stop: anchor pid ${anchorPidAfter} and the supervisor pid are unchanged and alive`);
          break;
        }
        case "restart-allowed": {
          if (run.status !== 0) fail("restart-exited-nonzero", `restart under a complete model must succeed (exit=${run.status})`);
          else if (!spawned) fail("no-live-instance-after-restart", "restart returned success but no live anchor is observable");
          else pass("agree", `restart admitted under a complete model (anchor pid ${anchorPidAfter})`);
          break;
        }
        case "cp-refused": {
          if (serveEvidence?.started !== true) fail("serve-host-not-live", `the real Web host did not come up: ${String(serveEvidence?.exitCode)}`);
          else if (cpError !== true) fail("cp-resume-accepted", `the MCP/Web entry accepted the resume under ${predicate.modelState}/${predicate.reason}`);
          else if (!evidence.controlState || evidence.controlState.unchanged !== true) fail("refusal-rewrote-control-state", "a refused control-plane resume changed the control-state bytes");
          else if (evidence.controlState.after?.halted !== true) fail("halt-not-preserved", "a refused control-plane resume left the kind UNHALTED");
          else if (!named) fail("refusal-attribution-missing", "the MCP error names neither the measured state nor its reason");
          else pass("agree", `the MCP/Web entry refused as ${predicate.modelState}/${predicate.reason}; halted stayed true and the control state is byte-identical`);
          break;
        }
        case "cp-allowed": {
          if (serveEvidence?.started !== true) fail("serve-host-not-live", `the real Web host did not come up: ${String(serveEvidence?.exitCode)}`);
          else if (cpError !== false) fail("cp-resume-refused", `the MCP/Web entry refused an admissible activation: ${String(run.cp?.text).slice(0, 400)}`);
          else if (evidence.controlState?.after?.halted !== false) fail("halt-not-cleared", "the MCP entry reported success but the control state is still halted");
          else if (spec.expect.postModelState && postModel.modelState !== spec.expect.postModelState) fail("post-model-mismatch", `after the run the independent reading is ${postModel.modelState}/${postModel.reason}, expected ${spec.expect.postModelState}`);
          else pass("agree", `the MCP/Web entry admitted the activation and the model was independently re-measured as ${postModel.modelState}`);
          break;
        }
        default:
          fail("unknown-activation-outcome", `scenario declares activation=${String(spec.expect.activation)}`);
      }

      // ── ⑦ cleanup + the leak gate (a bounded probe must leave nothing behind) ────────────────
      if (serve) stopServeHost(serve);
      cleanup = cleanupDriver(fixture.root);
      evidence.cleanup = cleanup;
      if (!cleanup.clean) {
        verdict = "fail";
        code = "cleanup-failed";
        detail = `the bounded activation probe left ${cleanup.remaining.length} process(es) behind: ${cleanup.remaining.map((p) => p.pid).join(",")}`;
      }
      entries.push(makeEntry(spec, { verdict, code, detail, ...evidence, wallMs: Date.now() - startedAt }));
    } catch (err) {
      if (serve) stopServeHost(serve);
      cleanup = cleanupDriver(fixture.root);
      entries.push(makeEntry(spec, { verdict: "not-evaluated", code: "instrument-error", detail: String(err && err.message ? err.message : err), cleanup, wallMs: Date.now() - startedAt }));
    } finally {
      cleanupDriver(fixture.root);
      fixture.cleanup();
    }
  }
  return { entries };
}

// ── arm: admission ────────────────────────────────────────────────────────────────────────────

function readTaskStatus(root, taskId) {
  try {
    const body = fs.readFileSync(path.join(root, "tasks", `${taskId}.md`), "utf8");
    const m = body.match(/^status:\s*(\S+)\s*$/m);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

function readPromotionOutcomes(root) {
  const file = path.join(root, ".quay", "promotion-outcome.jsonl");
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const out = [];
  for (const line of raw.split("\n")) {
    const t = line.trim();
    if (!t.startsWith("{")) continue;
    try {
      out.push(JSON.parse(t));
    } catch {
      /* an unreadable line is not counted as an outcome */
    }
  }
  return out;
}

function runAdmissionArm() {
  const entries = [];
  for (const spec of scenariosFor("admission")) {
    const started = Date.now();
    let fixture;
    try {
      fixture = createScenario(spec);
    } catch (err) {
      entries.push(makeEntry(spec, { verdict: "not-evaluated", code: "fixture-build-failed", detail: String(err && err.message ? err.message : err) }));
      continue;
    }
    try {
      const facts = gitFacts(fixture.root);
      const predicate = expectedModelState(facts);
      const frozen = frozenExpectAgreement(spec, predicate);
      if (!frozen.pass) {
        entries.push(makeEntry(spec, { verdict: "not-evaluated", code: "instrument-predicate-mismatch", detail: frozen.detail, predicate, wallMs: Date.now() - started }));
        continue;
      }
      const before = gitSnapshot(fixture.root);
      const statusBefore = readTaskStatus(fixture.root, FIXTURE_TASK);
      const run = runChild([process.execPath, "--no-warnings", "--experimental-strip-types", PROMOTION_DRIVER_TS, "--root", fixture.root, "--once"], {
        cwd: fixture.root,
        timeoutMs: 240_000,
      });
      const statusAfter = readTaskStatus(fixture.root, FIXTURE_TASK);
      const outcomes = readPromotionOutcomes(fixture.root).filter((o) => o && o.task_id === FIXTURE_TASK || o && o.taskId === FIXTURE_TASK);
      const promoteRecords = outcomes.filter((o) => String(o.action ?? "") === "promote" || String(o.result ?? "") === "promoted");
      const after = gitSnapshot(fixture.root);
      const gitDiff = gitSnapshotDiff(before, after);
      const promoted = statusBefore === "todo" && statusAfter === "ready";
      let verdict;
      let code;
      let detail;
      if (spec.expect.promotion === "refuse") {
        // The GUARD is read-only, but a CLEARED admission legitimately commits the status flip. Under
        // a non-satisfied model neither may happen: no status flip, no promote record, no new commit.
        if (promoted || promoteRecords.length > 0) {
          verdict = "fail";
          code = "promoted-under-non-satisfied";
          detail = `new work was admitted while the model was ${predicate.modelState}/${predicate.reason}: status ${String(statusBefore)}→${String(statusAfter)}, ${promoteRecords.length} promote record(s)`;
        } else if (gitDiff.length > 0) {
          verdict = "fail";
          code = "promotion-write-under-non-satisfied";
          detail = `the round changed ${gitDiff.join(", ")} even though the model was ${predicate.modelState}/${predicate.reason}`;
        } else {
          verdict = "pass";
          code = "agree";
          detail = "no promotion write (no flip, no promote record, no commit) occurred under a non-satisfied model";
        }
      } else if (!promoted) {
        verdict = "fail";
        code = "no-admission-under-satisfied";
        detail = `the complete model admitted nothing: status ${String(statusBefore)}→${String(statusAfter)} (exit=${run.status})`;
      } else {
        verdict = "pass";
        code = "agree";
        detail = `the complete model admitted the promotable fixture task (status ${String(statusBefore)}→${String(statusAfter)})`;
      }
      entries.push(
        makeEntry(spec, {
          verdict,
          code,
          detail,
          predicate,
          run: {
            exit: run.status,
            timedOut: run.timedOut,
            wallMs: run.wallMs,
            stdoutTail: scrub(run.stdout.trim().split("\n").slice(-25).join("\n"), fixture.root),
            stderrTail: scrub(run.stderr.trim().split("\n").slice(-25).join("\n"), fixture.root),
          },
          admission: { taskId: FIXTURE_TASK, statusBefore, statusAfter, promoted, promoteRecords: promoteRecords.length },
          readOnly: { gitUnchanged: gitDiff.length === 0, diff: gitDiff },
          wallMs: Date.now() - started,
        }),
      );
    } catch (err) {
      entries.push(makeEntry(spec, { verdict: "not-evaluated", code: "instrument-error", detail: String(err && err.message ? err.message : err), wallMs: Date.now() - started }));
    } finally {
      fixture.cleanup();
    }
  }
  return { entries };
}

// ── arm: shipped ─────────────────────────────────────────────────────────────────────────────

function runShippedArm() {
  const entries = [];
  const override = (process.env.GOAL927_PREBUILT_QUAY_JS ?? "").trim();
  const artifact = override !== "" ? path.resolve(override) : PREBUILT_QUAY_JS;
  const artifactExists = fs.existsSync(artifact);
  if (!artifactExists) {
    for (const spec of scenariosFor("shipped")) {
      entries.push(makeEntry(spec, { verdict: "not-evaluated", code: "missing-prebuilt", detail: `the prebuilt entry does not exist: ${artifact}` }));
    }
    return { entries, artifact: { path: relFromRepo(artifact), exists: false, sha256: null, bytes: null } };
  }
  const artifactIdentity = { path: relFromRepo(artifact), exists: true, sha256: fileSha256(artifact), bytes: fs.statSync(artifact).size };
  for (const spec of scenariosFor("shipped")) {
    const started = Date.now();
    let fixture;
    try {
      fixture = createScenario(spec);
    } catch (err) {
      entries.push(makeEntry(spec, { verdict: "not-evaluated", code: "fixture-build-failed", detail: String(err && err.message ? err.message : err) }));
      continue;
    }
    try {
      const before = snapshot(fixture.root);
      const argv = spec.probe.argv.map((a) => (a === "<root>" ? fixture.root : a));
      const run = runChild([process.execPath, artifact, ...argv], { cwd: fixture.root, timeoutMs: 180_000 });
      const after = snapshot(fixture.root);
      const facts = gitFacts(fixture.root);
      const predicate = expectedModelState(facts);
      const roDiff = snapshotDiff(before, after);
      const problems = [];
      if (spec.expect.exit === "zero" && run.status !== 0) problems.push(`exit=${run.status} (expected 0)`);
      if (spec.expect.exit === "nonzero" && run.status === 0) problems.push("exit=0 (expected non-zero) — the entry accepted a non-satisfied model");
      if (predicate.modelState !== spec.expect.modelState) problems.push(`post-run model=${predicate.modelState}/${predicate.reason} (expected ${spec.expect.modelState})`);
      if (spec.expect.reason && predicate.reason !== spec.expect.reason) problems.push(`post-run reason=${predicate.reason} (expected ${spec.expect.reason})`);
      if (spec.expect.readOnly === true && roDiff.length > 0) problems.push(`the read-only entry changed ${roDiff.join(", ")}`);
      entries.push(
        makeEntry(spec, {
          verdict: problems.length === 0 ? "pass" : "fail",
          code: problems.length === 0 ? "agree" : "postcondition-mismatch",
          detail: problems.length === 0 ? "the installed prebuilt entry met the frozen postcondition" : problems.join(" · "),
          run: {
            artifact: artifactIdentity,
            argv: spec.probe.argv,
            exit: run.status,
            timedOut: run.timedOut,
            wallMs: run.wallMs,
            stdoutTail: scrub(run.stdout.trim().split("\n").slice(-25).join("\n"), fixture.root),
            stderrTail: scrub(run.stderr.trim().split("\n").slice(-25).join("\n"), fixture.root),
          },
          predicate,
          readOnly: { unchanged: roDiff.length === 0, diff: roDiff },
          wallMs: Date.now() - started,
        }),
      );
    } catch (err) {
      entries.push(makeEntry(spec, { verdict: "not-evaluated", code: "instrument-error", detail: String(err && err.message ? err.message : err), wallMs: Date.now() - started }));
    } finally {
      fixture.cleanup();
    }
  }
  return { entries, artifact: artifactIdentity };
}

// ── provenance ────────────────────────────────────────────────────────────────────────────────

function implementationIdentity(moduleRel) {
  const abs = path.join(REPO_ROOT, moduleRel);
  if (!fs.existsSync(abs)) return { module: moduleRel, exists: false, sha256: null, commit: null, blobSha1: null, workingBytesMatchCommit: false, ancestorOfHead: false };
  const sha256 = fileSha256(abs);
  const commit = gitOut(REPO_ROOT, ["log", "-1", "--format=%H", "--", moduleRel]);
  let blobSha1 = null;
  let committedSha256 = null;
  if (commit) {
    blobSha1 = gitOut(REPO_ROOT, ["rev-parse", `${commit}:${moduleRel}`]);
    try {
      const bytes = execFileSync("git", ["-C", REPO_ROOT, "show", `${commit}:${moduleRel}`], { timeout: 15_000, stdio: ["ignore", "pipe", "pipe"] });
      committedSha256 = sha256Hex(bytes);
    } catch {
      committedSha256 = null;
    }
  }
  const head = gitOut(REPO_ROOT, ["rev-parse", "HEAD"]);
  const ancestorOfHead = commit && head ? gitOut(REPO_ROOT, ["merge-base", "--is-ancestor", commit, "HEAD"]) !== null : false;
  return {
    module: moduleRel,
    exists: true,
    sha256,
    committedSha256,
    workingBytesMatchCommit: committedSha256 !== null && committedSha256 === sha256,
    commit,
    blobSha1,
    head,
    ancestorOfHead: Boolean(ancestorOfHead),
  };
}

function producerIdentity() {
  return {
    script: relFromRepo(SCRIPT_PATH),
    scriptSha256: fileSha256(SCRIPT_PATH),
    fixtures: relFromRepo(FIXTURES_PATH),
    fixturesSha256: fileSha256(FIXTURES_PATH),
    node: process.version,
    platform: process.platform,
    cwd: process.cwd(),
    /** The kernel/plugin tree the probes executed. Pinned explicitly because the product's own
     *  resolver relocates a linked-worktree load to the MAIN checkout (constraint ①) — without this
     *  the meter would grade a DIFFERENT tree than the one it reports on. */
    pluginRootUnderTest: PLUGIN_ROOT_UNDER_TEST,
  };
}

function buildIdentityForArm(arm, ctx) {
  const sourceEntries = {
    invariant: [ctx.surface?.module ?? "packages/quay/src/core/branch-model.ts"],
    init: ["packages/quay/bin/quay.ts", "packages/quay/src/init.ts", "packages/quay/src/core/branch-model.ts"],
    activation: [
      "packages/quay/bin/quay.ts",
      "packages/quay/src/driver-control.ts",
      "plugin/scripts/driver-runtime.ts",
      // AC-1054's wiring: the shared admission policy, the complete-model measurement it consumes,
      // and the two ENTRY hosts that inject the probe (CLI kernel + Web-hosted control plane).
      "packages/quay/src/domain/execution-branch-policy.ts",
      "packages/quay/src/core/execution-branch-model.ts",
      "packages/quay/src/core/execution-activation-probe.ts",
      "packages/quay/src/domain/control-plane-http.ts",
      "packages/quay/src/serve/serve.ts",
    ],
    admission: ["plugin/scripts/promotion-driver.ts", "plugin/scripts/ready-pool-check.ts", "packages/quay/src/core/branch-model.ts"],
    shipped: ["plugin/vendor/quay/dist/quay.js"],
  }[arm] ?? [];
  const files = sourceEntries
    .filter((rel) => fs.existsSync(path.join(REPO_ROOT, rel)))
    .map((rel) => ({ module: rel, sha256: fileSha256(path.join(REPO_ROOT, rel)) }));
  if (arm === "shipped") {
    return {
      kind: "prebuilt-in-tree",
      note: "the in-tree prebuilt bundle is the shipped artifact this meter consumes; ⛔ no build is run here",
      files,
      artifact: ctx.shippedArtifact ?? null,
    };
  }
  return { kind: "source", files };
}

// ── self-test ────────────────────────────────────────────────────────────────────────────────

function selfTestChecks() {
  const checks = [];
  const add = (id, pass, detail) => checks.push({ id, pass, detail });

  // ① matrix integrity: five arms, each non-empty, with at least one positive and one non-positive.
  for (const arm of ARMS) {
    const list = scenariosFor(arm);
    const positives = list.filter((s) => s.control === "positive" || s.control === "boundary");
    const negatives = list.filter((s) => s.control !== "positive" && s.control !== "boundary");
    add(`matrix:${arm}:non-empty`, list.length > 0, `${list.length} scenario(s)`);
    add(`matrix:${arm}:controls`, positives.length > 0 && negatives.length > 0, `${positives.length} positive/boundary, ${negatives.length} negative/unreadable`);
    add(`matrix:${arm}:ids-unique`, new Set(list.map((s) => s.id)).size === list.length, "scenario ids are unique");
    add(`matrix:${arm}:expect-named`, list.every((s) => s.expect && MODEL_STATES.includes(s.expect.modelState)), "every scenario has a named expected model state");
  }
  add("matrix:five-arms", ARMS.length === 5 && ARMS.join(",") === "invariant,init,activation,admission,shipped", ARMS.join(","));

  // ①b the ACTIVATION matrix must name every reachable entry and both directions of each family.
  // ⛔ Without this, an activation arm that quietly tested only `driver start` would still be green —
  // "the entry exists" is not "the entry was exercised" (AC-1054's own warning).
  {
    const act = scenariosFor("activation");
    const kinds = new Set(act.map((s) => s.probe && s.probe.kind));
    for (const k of ["driver-start", "driver-resume", "driver-restart", "control-plane-resume"]) {
      add(`matrix:activation:entry:${k}`, kinds.has(k), kinds.has(k) ? "entry present in the frozen matrix" : "entry has NO scenario");
    }
    const outcomes = new Set(act.map((s) => s.expect.activation));
    const mustPair = [
      ["driver-start", ["refuse", "spawn"]],
      ["driver-resume", ["resume-refused", "resume-allowed"]],
      ["driver-restart", ["restart-refused-keeps-instance", "restart-allowed"]],
      ["control-plane-resume", ["cp-refused", "cp-allowed"]],
    ];
    for (const [kind, pair] of mustPair) {
      const forKind = act.filter((s) => s.probe && s.probe.kind === kind);
      const has = pair.every((o) => outcomes.has(o) && forKind.some((s) => s.expect.activation === o));
      add(`matrix:activation:refuse-and-admit:${kind}`, has, has ? `both ${pair.join("/")} present` : `missing one of ${pair.join("/")}`);
    }
    // Every applicable state family is covered by at least one activation scenario (AC2's split).
    const covered = new Set(act.map((s) => `${s.expect.modelState}/${s.expect.reason ?? ""}`));
    for (const state of ["known-unestablished/no-commits", "known-unestablished/missing-baseline", "known-unestablished/checkout-on-baseline", "known-unestablished/unrelated-checkout", "known-unestablished/behind", "unreadable/detached-head", "satisfied/", "not-applicable/"]) {
      add(`matrix:activation:state:${state || "-"}`, covered.has(state), covered.has(state) ? "covered" : "no scenario covers this state");
    }
  }

  // ② frozen matrix is stable across calls (a moving matrix is not a frozen criterion).
  add("matrix:frozen-stable", matrixSha256() === matrixSha256(), matrixSha256().slice(0, 16));

  // ③ the independent predicate, on REAL isolated git fixtures: positive + each named negative.
  const predicateCases = [
    { id: "positive-default-name", expect: "satisfied" },
    { id: "positive-custom-name", expect: "satisfied" },
    { id: "positive-retained-branch", expect: "satisfied" },
    { id: "unborn-main", expect: "known-unestablished" },
    { id: "missing-baseline", expect: "known-unestablished" },
    { id: "checkout-on-baseline", expect: "known-unestablished" },
    { id: "unrelated-checkout", expect: "known-unestablished" },
    { id: "behind-checkout", expect: "known-unestablished" },
    { id: "divergent-baseline", expect: "known-unestablished" },
    { id: "detached-head", expect: "unreadable" },
    { id: "corrupt-head", expect: "unreadable" },
    { id: "not-a-repo", expect: "not-applicable" },
  ];
  const byId = new Map(scenariosFor("invariant").map((s) => [s.id, s]));
  for (const c of predicateCases) {
    const spec = byId.get(c.id);
    if (!spec) {
      add(`predicate:${c.id}`, false, "scenario missing from the frozen matrix");
      continue;
    }
    let fixture = null;
    try {
      fixture = createScenario(spec);
      const got = expectedModelState(gitFacts(fixture.root));
      add(`predicate:${c.id}`, got.modelState === c.expect, `expected ${c.expect}, got ${got.modelState}/${got.reason}`);
    } catch (err) {
      add(`predicate:${c.id}`, false, `fixture failed: ${String(err && err.message ? err.message : err)}`);
    } finally {
      if (fixture) fixture.cleanup();
    }
  }

  // ④ agreement judge sensitivity: it must PASS the agreeing cases and REJECT each defect by name.
  const agreeCases = [
    { id: "agree-satisfied", expected: { modelState: "satisfied" }, actual: { claim: "satisfied", productState: "satisfied", productReason: "complete" }, pass: true, code: "agree" },
    { id: "reject-false-satisfied", expected: { modelState: "known-unestablished", reason: "missing-baseline" }, actual: { claim: "satisfied", productState: "satisfied", productReason: null }, pass: false, code: "false-satisfied" },
    { id: "reject-false-unsatisfied", expected: { modelState: "satisfied" }, actual: { claim: "known-unestablished", productState: "violated", productReason: "x" }, pass: false, code: "false-unsatisfied" },
    { id: "reject-unestablished-as-unreadable", expected: { modelState: "known-unestablished", reason: "missing-baseline" }, actual: { claim: "unreadable", productState: "not-evaluated", productReason: "detached" }, pass: false, code: "collapsed-unestablished-into-unreadable" },
    { id: "reject-unreadable-as-unestablished", expected: { modelState: "unreadable", reason: "detached-head" }, actual: { claim: "known-unestablished", productState: "violated", productReason: "x" }, pass: false, code: "collapsed-unreadable-into-unestablished" },
    { id: "reject-not-applicable", expected: { modelState: "not-applicable" }, actual: { claim: "satisfied", productState: "satisfied", productReason: null }, pass: false, code: "false-satisfied" },
    { id: "reject-invalid-output", expected: { modelState: "known-unestablished", reason: "x" }, actual: { claim: "invalid-output", productState: null, productReason: null, detail: "no report" }, pass: false, code: "invalid-output" },
  ];
  for (const c of agreeCases) {
    const got = judgeAgreement(c.expected, c.actual);
    add(`agreement:${c.id}`, got.pass === c.pass && got.code === c.code, `got ${got.pass}/${got.code}`);
  }

  // ⑤ normalization: the legacy five states and the complete-model vocabulary both reach the same claims.
  const legacySurface = { kind: "legacy-doc-branch-invariant" };
  const normCases = [
    ["satisfied", "satisfied"],
    ["violated", "known-unestablished"],
    ["behind", "known-unestablished"],
    ["pending", "known-unestablished"],
    ["not-evaluated", "unreadable"],
  ];
  for (const [state, claim] of normCases) {
    const got = normalizeProductClaim(legacySurface, { state, reason: "fixture" });
    add(`normalize:legacy:${state}`, got.claim === claim, `got ${got.claim}`);
  }
  add("normalize:complete:unregistered", normalizeProductClaim({ kind: "complete-model" }, { state: "ok-ish", reason: "r" }).claim === "invalid-output", "an unregistered complete-model state is invalid-output");
  add("normalize:missing-report", normalizeProductClaim({ kind: "complete-model" }, null).claim === "invalid-output", "a missing report is invalid-output");

  // ⑥ report validator: a well-formed report validates; each defect is rejected by name.
  const synthetic = makeSyntheticReport();
  const good = validateReport(synthetic, { mode: "live", expectMatrixSha: matrixSha256() });
  add("report:accepts-well-formed", good.ok === true, good.codes.join(",") || "no codes");
  const mutations = [
    ["tamper-body", (r) => { r.entries[0].verdict = "fail"; r.result.state = "pass"; return r; }, "tamper-body"],
    ["stale-source", (r) => { r.source.identity.implementationSha256 = "0".repeat(64); return r; }, "stale-source"],
    ["stale-producer", (r) => { r.producer.scriptSha256 = "0".repeat(64); return r; }, "stale-producer"],
    ["missing-scene", (r) => { r.entries.pop(); return r; }, "missing-scene"],
    ["missing-wall", (r) => { r.entries[0].wallMs = null; return r; }, "missing-wall"],
    ["matrix-mismatch", (r) => { r.matrixSha256 = "f".repeat(64); return r; }, "matrix-mismatch"],
  ];
  for (const [id, mutate, expectedCode] of mutations) {
    const copy = JSON.parse(JSON.stringify(synthetic));
    const mutated = mutate(copy);
    const res = validateReport(mutated, { mode: "live", expectMatrixSha: matrixSha256() });
    add(`report:rejects-${id}`, res.ok === false && res.codes.includes(expectedCode), res.codes.join(",") || "accepted");
  }

  // ⑦ a MISSING PACKAGE is not a pass: point the shipped arm at a nonexistent artifact and prove it
  //    classifies every scenario `missing-prebuilt` / not-evaluated (no product process is started).
  {
    const prev = process.env.GOAL927_PREBUILT_QUAY_JS;
    process.env.GOAL927_PREBUILT_QUAY_JS = path.join(path.sep, "nonexistent-goal927-prebuilt", "quay.js");
    try {
      const out = runShippedArm();
      const summary = summarizeArm("shipped", out.entries);
      add(
        "arm:shipped:missing-prebuilt-is-not-evaluated",
        summary.state === "not-evaluated" && out.entries.length > 0 && out.entries.every((e) => e.code === "missing-prebuilt"),
        `${summary.state} / ${out.entries.map((e) => e.code).join(",")}`,
      );
      // …and its exit code must be the gate's not-evaluated word (3), not 2 (a "failed" requirement).
      add(
        "arm:shipped:missing-prebuilt-exit-3",
        summary.exitCode === 3,
        `summary.exitCode=${summary.exitCode} (the goal gate reads only exit 3 as not-evaluated)`,
      );
    } finally {
      if (prev === undefined) delete process.env.GOAL927_PREBUILT_QUAY_JS;
      else process.env.GOAL927_PREBUILT_QUAY_JS = prev;
    }
  }

  // ⑧ unknown arm is never a pass.
  add("arm:unknown-refused", classifyArm("bogus") === null && ARMS.includes("bogus") === false, "unknown arm has no runner");

  // ⑧b the EXIT VOCABULARY itself is an asserted mapping (not just prose): the three output states
  // reach 0 / 1 / 3, and an unknown arm reaches 3. `report.result.exitCode` and the process exit code
  // read the ONE function `exitCodeFor`, so a report can never disagree with the gate's reading.
  {
    const fakeSummary = (verdicts) => summarizeArm("shipped", verdicts.map((verdict, i) => ({ id: `s${i}`, control: "positive", verdict, code: verdict === "pass" ? "ok" : verdict, detail: "" })));
    const passArm = fakeSummary(["pass"]);
    const redArm = fakeSummary(["fail"]);
    const neArm = fakeSummary(["not-evaluated"]);
    const unknown = runArm("not-an-arm");
    add("exit:pass-is-0", passArm.exitCode === 0 && exitCodeFor("pass") === 0, `summary=${passArm.exitCode} exitCodeFor=${exitCodeFor("pass")}`);
    add("exit:red-is-1", redArm.exitCode === 1 && exitCodeFor("red") === 1, `summary=${redArm.exitCode} exitCodeFor=${exitCodeFor("red")}`);
    add("exit:not-evaluated-is-3", neArm.exitCode === 3 && exitCodeFor("not-evaluated") === 3, `summary=${neArm.exitCode} exitCodeFor=${exitCodeFor("not-evaluated")}`);
    add(
      "exit:unknown-arm-is-3",
      unknown.result.exitCode === 3 && armExitCode(unknown) === 3 && unknown.result.state === "not-evaluated",
      `report.exitCode=${unknown.result.exitCode} armExitCode=${armExitCode(unknown)} state=${unknown.result.state}`,
    );
    add(
      "exit:report-and-process-agree",
      [passArm, redArm, neArm].every((s) => exitCodeFor(s.state) === s.exitCode),
      "report.result.exitCode is produced by the same exitCodeFor the process exit code uses",
    );
  }

  // ⑨ every arm has a runner function (no arm can pass vacuously by having no executor).
  for (const arm of ARMS) {
    add(`arm:${arm}:runner`, typeof ARM_RUNNERS[arm] === "function", "runner present");
  }

  // ⑩ the CROSS-ARM round binding (AC-1070): accepted control + five named mutations + the two
  //    not-evaluated states. `--bind` re-derives these on the real reports directory; the controls
  //    here prove the check is non-vacuous (a pass is reachable, and each defect is rejected by name).
  for (const c of bindSelfTestChecks()) checks.push(c);
  return checks;
}

export function runSelfTest() {
  const started = Date.now();
  const checks = selfTestChecks();
  const failed = checks.filter((c) => !c.pass);
  return {
    schema: SELF_TEST_SCHEMA,
    generatedAt: new Date().toISOString(),
    pass: failed.length === 0,
    wallMs: Date.now() - started,
    counts: { total: checks.length, pass: checks.length - failed.length, fail: failed.length },
    checks,
  };
}

// ── report validation ────────────────────────────────────────────────────────────────────────

function reportDigest(report) {
  const clone = JSON.parse(JSON.stringify(report));
  delete clone.contentSha256;
  return sha256Hex(canonicalJson(clone));
}

function implementationBlobSha256FromGit(commit, moduleRel) {
  if (!commit || !moduleRel) return null;
  try {
    const bytes = execFileSync("git", ["-C", REPO_ROOT, "show", `${commit}:${moduleRel}`], { timeout: 15_000, stdio: ["ignore", "pipe", "pipe"] });
    return sha256Hex(bytes);
  } catch {
    return null;
  }
}

/**
 * Validate a report. `mode: "live"` requires the recorded producer/source bytes to still be the
 * bytes on disk (staleness). `mode: "historical"` verifies the recorded implementation binding
 * against git history instead — a frozen baseline stays verifiable after the product changes, and a
 * changed historical binding is still a tamper.
 *
 * `producerHead` (a 40-hex commit) turns producer/fixture byte checks into an ERA BINDING: the
 * recorded producer sha256 must be the blob committed at that head. That is how a FROZEN evidence
 * carrier legitimately outlives a later change to the meter itself (AC-1062 moved the not-evaluated
 * exit code from 2 to 3): the document is graded against the producer that wrote it, not against the
 * working bytes, and ⛔ the record is never rewritten. A mismatched producer sha is still a refusal.
 *
 * Returns `{ok, codes, details}` — codes are NAMED; never a bare boolean.
 */
export function validateReport(report, { mode = "live", expectMatrixSha = matrixSha256(), producerHead = null } = {}) {
  const eraBound = typeof producerHead === "string" && /^[0-9a-f]{40}$/.test(producerHead);
  // "historical" (a frozen baseline) and "frozen" (an era-bound arm report) both verify bindings
  // against git; only "live" requires today's working bytes.
  const bindingMode = mode === "historical" ? "historical" : eraBound ? "frozen" : "live";
  const codes = [];
  const details = [];
  const reject = (code, detail) => {
    codes.push(code);
    details.push(detail);
  };
  if (report === null || typeof report !== "object") {
    return { ok: false, codes: ["report-unreadable"], details: ["the report is not an object"], contentShaValid: null };
  }
  if (report.schema !== REPORT_SCHEMA) reject("schema-mismatch", `schema=${String(report.schema)} (expected ${REPORT_SCHEMA})`);
  if (report.contentSha256 !== reportDigest(report)) reject("tamper-body", "the report's own contentSha256 does not match its body");
  if (report.matrixSha256 !== expectMatrixSha) reject("matrix-mismatch", `matrix ${String(report.matrixSha256).slice(0, 16)} ≠ frozen ${expectMatrixSha.slice(0, 16)}`);
  if (!ARMS.includes(report.arm)) reject("unknown-arm", `arm=${String(report.arm)}`);
  const expectedScenarios = report.arm && ARMS.includes(report.arm) ? scenariosFor(report.arm) : [];
  if (!Array.isArray(report.entries)) {
    reject("missing-entries", "entries is not an array");
  } else {
    const ids = report.entries.map((e) => e && e.id);
    const expectedIds = expectedScenarios.map((s) => s.id);
    if (JSON.stringify(ids) !== JSON.stringify(expectedIds)) {
      reject("missing-scene", `scenario ids ${JSON.stringify(ids)} ≠ frozen ${JSON.stringify(expectedIds)}`);
    }
    for (const e of report.entries) {
      if (!e || !VERDICTS.includes(e.verdict)) reject("invalid-entry-verdict", `entry ${String(e && e.id)} has verdict ${String(e && e.verdict)}`);
      if (typeof e?.wallMs !== "number" || !Number.isFinite(e.wallMs) || e.wallMs < 0) reject("missing-wall", `entry ${String(e && e.id)} has no numeric wallMs`);
    }
  }
  const counts = report.result && report.result.counts;
  if (!report.result || !ARM_STATES.includes(report.result.state)) {
    reject("missing-result", "result.state is absent or unregistered");
  } else if (Array.isArray(report.entries)) {
    const fails = report.entries.filter((e) => e && e.verdict === "fail").length;
    const ne = report.entries.filter((e) => e && e.verdict === "not-evaluated").length;
    if (report.result.state === "pass" && (fails > 0 || ne > 0)) reject("result-state-inconsistent", "pass with non-pass entries");
    if (report.result.state === "red" && fails === 0) reject("result-state-inconsistent", "red with no failing entry");
    if (report.result.state === "not-evaluated" && ne === 0) reject("result-state-inconsistent", "not-evaluated with no not-evaluated entry");
    if (counts && counts.total !== report.entries.length) reject("count-mismatch", `counts.total=${counts.total} ≠ entries=${report.entries.length}`);
  }
  if (!report.producer || typeof report.producer.scriptSha256 !== "string") {
    reject("missing-producer", "producer.scriptSha256 is absent");
  } else if (bindingMode === "live" && report.producer.scriptSha256 !== fileSha256(SCRIPT_PATH)) {
    reject("stale-producer", "the meter script changed since this report was produced");
  } else if (bindingMode === "frozen" && report.producer.scriptSha256 !== implementationBlobSha256FromGit(producerHead, report.producer.script)) {
    reject("producer-era-mismatch", `producer.scriptSha256 is not the meter blob committed at ${producerHead.slice(0, 12)}`);
  }
  if (!report.producer || typeof report.producer.fixturesSha256 !== "string") {
    reject("missing-fixtures-identity", "producer.fixturesSha256 is absent");
  } else if (bindingMode === "live" && report.producer.fixturesSha256 !== fileSha256(FIXTURES_PATH)) {
    reject("stale-fixtures", "the fixture harness changed since this report was produced");
  } else if (bindingMode === "frozen" && report.producer.fixturesSha256 !== implementationBlobSha256FromGit(producerHead, report.producer.fixtures)) {
    reject("fixtures-era-mismatch", `producer.fixturesSha256 is not the fixture blob committed at ${producerHead.slice(0, 12)}`);
  }
  const ident = report.source && report.source.identity;
  if (!ident || typeof ident.implementationSha256 !== "string") {
    reject("missing-source-identity", "source.identity.implementationSha256 is absent");
  } else if (typeof ident.implementationModule !== "string" || ident.implementationModule === "") {
    reject("missing-source-module", "source.identity.implementationModule is absent — the bytes cannot be anchored");
  } else if (bindingMode === "live") {
    const abs = path.join(REPO_ROOT, ident.implementationModule);
    const current = fs.existsSync(abs) ? fileSha256(abs) : null;
    if (current !== ident.implementationSha256) reject("stale-source", `implementation bytes changed: ${String(current).slice(0, 12)} ≠ ${ident.implementationSha256.slice(0, 12)}`);
  } else {
    const fromGit = implementationBlobSha256FromGit(ident.implementationCommit, ident.implementationModule);
    if (fromGit !== ident.implementationSha256) reject("tamper-implementation-binding", `git history does not reproduce the recorded implementation bytes (${String(fromGit).slice(0, 12)} ≠ ${ident.implementationSha256.slice(0, 12)})`);
  }
  if (!report.armWall || typeof report.armWall.wallMs !== "number" || !Number.isFinite(report.armWall.wallMs)) {
    reject("missing-arm-wall", "armWall.wallMs is absent");
  }
  return { ok: codes.length === 0, codes, details, contentShaValid: report.contentSha256 === reportDigest(report) };
}

function sealReport(report) {
  const sealed = { ...report };
  delete sealed.contentSha256;
  sealed.contentSha256 = reportDigest(sealed);
  return sealed;
}

function makeSyntheticReport() {
  const arm = "invariant";
  const specs = scenariosFor(arm);
  const ident = implementationIdentity("packages/quay/src/core/branch-model.ts");
  const entries = specs.map((s) => ({
    id: s.id,
    control: s.control,
    expected: s.expect,
    verdict: "pass",
    code: "agree",
    detail: "synthetic",
    wallMs: 1,
  }));
  const report = {
    schema: REPORT_SCHEMA,
    meterVersion: "goal927-branch-model-acceptance/v1",
    generatedAt: new Date(0).toISOString(),
    arm,
    matrixSha256: matrixSha256(),
    producer: producerIdentity(),
    source: {
      identity: {
        implementationModule: ident.module,
        implementationSha256: ident.sha256,
        implementationCommit: ident.commit,
        implementationBlobSha1: ident.blobSha1,
        workingBytesMatchCommit: ident.workingBytesMatchCommit,
        implementationAncestorOfHead: ident.ancestorOfHead,
      },
    },
    result: { state: "pass", counts: { total: entries.length, pass: entries.length, fail: 0, notEvaluated: 0 } },
    entries,
    armWall: { wallMs: entries.length },
  };
  return sealReport(report);
}

// ── arm runners ─────────────────────────────────────────────────────────────────────────────

/** A sealed, live-valid report for ANY arm, used ONLY by `--bind`'s positive/negative controls.
 *  It is not a product reading (every entry says `synthetic control`) and it is never written into
 *  the workspace: the controls live in a throwaway temp directory. */
function makeSyntheticArmReport(arm, { identity, generatedAt, run, buildArtifact }) {
  const specs = scenariosFor(arm);
  const entries = specs.map((s) => ({ id: s.id, control: s.control, expected: s.expect, verdict: "pass", code: "agree", detail: "synthetic control", wallMs: 1 }));
  const impl = identity.impl;
  return sealReport({
    schema: REPORT_SCHEMA,
    meterVersion: "goal927-branch-model-acceptance/v1",
    generatedAt,
    arm,
    matrixSha256: matrixSha256(),
    producer: identity.producer,
    source: {
      identity: {
        implementationModule: impl.module,
        implementationSha256: impl.sha256,
        implementationCommit: impl.commit,
        implementationBlobSha1: impl.blobSha1,
        workingBytesMatchCommit: impl.workingBytesMatchCommit,
        implementationAncestorOfHead: impl.ancestorOfHead,
      },
    },
    build:
      arm === "shipped"
        ? {
            kind: "prebuilt-in-tree",
            note: "synthetic control",
            files: buildArtifact && buildArtifact.sha256 ? [{ module: buildArtifact.path, sha256: buildArtifact.sha256 }] : [],
            artifact: buildArtifact,
          }
        : { kind: "source", files: [] },
    run: { startedAt: run.startedAt, finishedAt: run.finishedAt, scenarioCount: entries.length, matrixVersion: frozenMatrix().version },
    result: { state: "pass", exitCode: 0, counts: { total: entries.length, pass: entries.length, fail: 0, notEvaluated: 0 }, counterexamples: [] },
    armWall: { wallMs: entries.length },
    entries,
  });
}

/** Replace a fixture's ephemeral root with a stable placeholder so a report can be re-read after the
 *  temp directory is gone (⛔ evidence must not point at paths that no longer exist). */
function scrub(text, root) {
  if (typeof text !== "string" || !root) return text;
  return text.split(root).join("<fixture>");
}

function deepScrub(value, root) {
  if (typeof value === "string") return scrub(value, root);
  if (Array.isArray(value)) return value.map((v) => deepScrub(v, root));
  if (value !== null && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = deepScrub(v, root);
    return out;
  }
  return value;
}

const ARM_RUNNERS = Object.freeze({
  invariant: runInvariantArm,
  init: runInitArm,
  activation: runActivationArm,
  admission: runAdmissionArm,
  shipped: runShippedArm,
});

export function classifyArm(name) {
  return ARMS.includes(name) ? name : null;
}

/** Run ONE arm and return a sealed report object (no file IO). */
export function runArm(arm, { extra = {} } = {}) {
  if (classifyArm(arm) === null) {
    return {
      schema: REPORT_SCHEMA,
      meterVersion: REPORT_SCHEMA,
      arm,
      result: { state: "not-evaluated", exitCode: exitCodeFor("not-evaluated"), counts: { total: 0, pass: 0, fail: 0, notEvaluated: 0 }, counterexamples: [{ id: "unknown-arm", code: "unknown-arm", detail: `unknown arm '${arm}' — valid: ${ARMS.join("|")}` }] },
      entries: [],
      armWall: { wallMs: 0 },
      matrixSha256: matrixSha256(),
      generatedAt: new Date().toISOString(),
    };
  }
  const started = Date.now();
  const ctx = { ...extra };
  if (arm === "invariant") ctx.surface = resolveProductSurface(REPO_ROOT);
  const out = ARM_RUNNERS[arm](ctx);
  const entries = out.entries ?? [];
  const summary = summarizeArm(arm, entries);
  const ident = implementationIdentity(arm === "invariant" && ctx.surface?.module ? ctx.surface.module : "packages/quay/src/core/branch-model.ts");
  const report = {
    schema: REPORT_SCHEMA,
    meterVersion: "goal927-branch-model-acceptance/v1",
    generatedAt: new Date().toISOString(),
    arm,
    matrixSha256: matrixSha256(),
    producer: producerIdentity(),
    source: {
      identity: {
        implementationModule: ident.module,
        implementationSha256: ident.sha256,
        implementationCommit: ident.commit,
        implementationBlobSha1: ident.blobSha1,
        workingBytesMatchCommit: ident.workingBytesMatchCommit,
        implementationAncestorOfHead: ident.ancestorOfHead,
        productSurface: arm === "invariant" ? { kind: ctx.surface.kind, module: ctx.surface.module, exportName: ctx.surface.exportName, completeModelAvailable: ctx.surface.completeModelAvailable === true, moduleSha256: ctx.surface.sha256 } : null,
      },
    },
    build: buildIdentityForArm(arm, { ...ctx, shippedArtifact: out.artifact ?? null }),
    run: { startedAt: new Date(started).toISOString(), finishedAt: new Date().toISOString(), scenarioCount: entries.length, matrixVersion: frozenMatrix().version },
    result: { state: summary.state, exitCode: summary.exitCode, counts: summary.counts, counterexamples: summary.counterexamples },
    armWall: { wallMs: Date.now() - started },
    bounds: {
      kind: "safety-bounds-not-deadlines",
      note:
        "These are process-safety ceilings (a hung product probe must not hang the instrument), NOT acceptance deadlines. The measured wall is armWall.wallMs; if a Goal criterion deadline proves smaller than the measured wall, the baseline reports the measured value verbatim and asks for calibration instead of hard-coding a smaller timeout.",
      valuesMs: { judgmentProbe: 30_000, cliInit: 180_000, activationStart: 90_000, promotionRound: 240_000, driverCleanup: 35_000 },
    },
    entries,
  };
  return sealReport(report);
}

// ── cross-arm round binding (AC-1070) ───────────────────────────────────────────────────────
//
// `--check` judges ONE report. GOAL-927's `## 退出条件` second sentence asks a different question:
// were the five arms produced in ONE round, bound to ONE implementation/product, with the run
// happening AFTER the implementation it names? Nothing that reads a single report can answer it, so
// `--bind` judges the SET.
//
// WHAT IT READS: the five reports and the DECLARED round descriptor (`round.json`) in the directory
// named by `--reports`. ⛔ It never runs an arm, never rebuilds anything, never writes a byte: the
// refs + worktree-status snapshot is taken before and after and a changed byte is a named rejection
// (`write-detected`), then re-read for the result.
//
// ⛔ It does NOT re-judge any arm's product verdict. A red arm may legitimately sit inside a
// correctly bound round; the arm's own criterion decides that. The bind judges round + identity +
// ordering + provenance of the evidence, which is exactly what the exit condition adds.
//
// EXIT VOCABULARY: the goal gate resolves only exit 3 as "not-evaluated" (AC-1062,
// packages/quay/src/core/acceptance-runner.ts verdictFromAcceptance). A decided rejection — a
// missing/duplicate arm, a tampered report, a cross-arm identity disagreement, an out-of-order run,
// a substituted verdict — is a COMPLETED judgment, so it exits 1. exit 3 means an input could not be
// read at all (absent/unreadable reports dir, absent round declaration, unparseable report, a git
// object the report names that this checkout does not have).

export const BIND_SCHEMA = "goal927-branch-model-bind/v1";
export const ROUND_SCHEMA = "goal927-branch-model-round/v1";

/** Which arm's report is the evidence for which GOAL-927 criterion (AC-1070 requires the bind to
 *  PRINT this correspondence — a later reader must not infer it). */
export const ARM_EVIDENCE_AC = Object.freeze({
  invariant: "AC-1052",
  init: "AC-1053",
  activation: "AC-1054",
  admission: "AC-1055",
  shipped: "AC-1056",
});

/** The cross-report identity fields that must agree, as [name, reader] pairs. A disagreement is
 *  reported BY FIELD NAME with both values (hard rule 3: never a bare boolean). */
const IDENTITY_FIELDS = Object.freeze([
  ["matrixSha256", (r) => r.matrixSha256],
  ["producer.scriptSha256", (r) => r.producer && r.producer.scriptSha256],
  ["producer.fixturesSha256", (r) => r.producer && r.producer.fixturesSha256],
  ["source.identity.implementationModule", (r) => r.source && r.source.identity && r.source.identity.implementationModule],
  ["source.identity.implementationSha256", (r) => r.source && r.source.identity && r.source.identity.implementationSha256],
  ["source.identity.implementationCommit", (r) => r.source && r.source.identity && r.source.identity.implementationCommit],
]);

const BUILD_KINDS = Object.freeze(["source", "prebuilt-in-tree"]);

/** The two Git facts AC-1070 freezes before/after a bind (READ-ONLY proof). */
function gitReadOnlySnapshot() {
  const refs = gitOut(REPO_ROOT, ["for-each-ref", "--format=%(refname) %(objectname)"]);
  const status = gitOut(REPO_ROOT, ["--no-optional-locks", "status", "--porcelain"]);
  return { refs, status, readable: refs !== null && status !== null };
}

/** Committer timestamp of a named implementation commit, with the THREE outcomes kept apart:
 *  ok / missing-object (this checkout does not have it) / unreadable. */
function commitCommitterMs(commit) {
  if (typeof commit !== "string" || !/^[0-9a-f]{40}$/.test(commit)) {
    return { state: "unreadable", detail: `implementationCommit=${JSON.stringify(commit ?? null)} is not a 40-hex commit` };
  }
  if (gitOut(REPO_ROOT, ["cat-file", "-e", `${commit}^{commit}`]) === null) {
    return { state: "missing-object", detail: `the commit ${commit.slice(0, 12)} a report names is absent from this checkout` };
  }
  const iso = gitOut(REPO_ROOT, ["log", "-1", "--format=%cI", commit]);
  const ms = iso === null ? NaN : Date.parse(iso);
  if (!Number.isFinite(ms)) return { state: "unreadable", detail: `the committer timestamp of ${commit.slice(0, 12)} is unreadable` };
  return { state: "ok", ms, iso };
}

/** Read the DECLARED round window. It is declared, never inferred from the reports it must bound:
 *  a window derived from the reports would make "all five in one round" true by construction. */
function readRoundDescriptor(reportsDir) {
  const file = path.join(reportsDir, "round.json");
  if (!fs.existsSync(file)) {
    return {
      state: "undeclared",
      code: "round-window-undeclared",
      detail: `no round.json in ${reportsDir} — the round window must be DECLARED (${ROUND_SCHEMA}), never inferred from the reports it is supposed to bound`,
    };
  }
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    return { state: "unreadable", code: "round-descriptor-unreadable", detail: `round.json is not parseable JSON: ${String(err && err.message ? err.message : err)}` };
  }
  if (!raw || raw.schema !== ROUND_SCHEMA) {
    return { state: "unreadable", code: "round-descriptor-schema", detail: `round.json schema=${JSON.stringify(raw && raw.schema)} (expected ${ROUND_SCHEMA})` };
  }
  const startedAt = String(raw?.window?.startedAt ?? "");
  const finishedAt = String(raw?.window?.finishedAt ?? "");
  const startMs = Date.parse(startedAt);
  const finishMs = Date.parse(finishedAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(finishMs) || finishMs <= startMs) {
    return { state: "unreadable", code: "round-window-unparseable", detail: `round.json window ${JSON.stringify(raw.window ?? null)} is not a parseable startedAt<finishedAt span` };
  }
  return {
    state: "declared",
    descriptor: raw,
    window: { startedAt, finishedAt, startMs, finishMs, spanMs: finishMs - startMs },
    roundId: typeof raw.roundId === "string" && raw.roundId !== "" ? raw.roundId : `window:${startedAt}..${finishedAt}`,
  };
}

/** Everything that proves a verdict came from EXECUTED scenarios rather than from a substituted
 *  carrier (task status / gate event / merged branch). Returns the named problems. */
function executedScenarioEvidence(arm, report) {
  const problems = [];
  const entries = Array.isArray(report.entries) ? report.entries : [];
  const walled = entries.filter((e) => e && typeof e.code === "string" && e.code !== "" && typeof e.wallMs === "number" && Number.isFinite(e.wallMs) && e.wallMs >= 0 && typeof e.verdict === "string");
  if (entries.length === 0) problems.push("no scenario entry at all");
  else if (walled.length !== entries.length) problems.push(`${entries.length - walled.length} entr(y/ies) claim a verdict without an executed wallMs/code`);
  let expected = null;
  try {
    expected = scenariosFor(arm).length;
  } catch {
    expected = null;
  }
  if (expected !== null && entries.length !== expected) problems.push(`${entries.length} entr(y/ies) against a frozen matrix of ${expected} scenario(s)`);
  const count = report.run && report.run.scenarioCount;
  if (typeof count !== "number" || count !== entries.length) problems.push(`run.scenarioCount=${JSON.stringify(count ?? null)} ≠ entries=${entries.length} — the verdict is not backed by executed scenarios`);
  const marker = (report.source && report.source.identity && report.source.identity.substitutedFrom) ?? report.substitutedFrom ?? null;
  if (marker !== null && marker !== undefined) problems.push(`the report names its source as ${JSON.stringify(marker)} — not an executed scenario`);
  return problems;
}

/**
 * Judge a whole round directory. Returns a NAMED, three-state result (`state` ∈ pass/red/not-evaluated)
 * whose `exitCode` comes from the ONE mapping `exitCodeFor` — the same function the arm reports use.
 *
 * `problems` carries every rejection/reason with its own state; `codes` / `notEvaluated` are the
 * derived name lists so a consumer can branch without parsing prose.
 */
export function bindCheck(reportsDir) {
  const dir = path.resolve(String(reportsDir ?? ""));
  const problems = [];
  const reject = (code, detail) => problems.push({ state: "red", code, detail });
  const undecidable = (code, detail) => problems.push({ state: "not-evaluated", code, detail });
  const before = gitReadOnlySnapshot();
  const out = {
    schema: BIND_SCHEMA,
    generatedAt: new Date().toISOString(),
    reportsDir: dir,
    round: null,
    arms: {},
    evidence: { ...ARM_EVIDENCE_AC },
    problems,
    codes: [],
    notEvaluated: [],
    readOnly: null,
    state: null,
    exitCode: null,
  };
  const finish = () => {
    if (!before.readable) undecidable("git-unreadable", "git for-each-ref / status could not be read in the tree under test");
    const after = gitReadOnlySnapshot();
    const refsUnchanged = before.readable && after.readable && before.refs === after.refs;
    const statusUnchanged = before.readable && after.readable && before.status === after.status;
    out.readOnly = { refsUnchanged, statusUnchanged };
    if (before.readable && after.readable && (!refsUnchanged || !statusUnchanged)) {
      reject("write-detected", `the bind changed the workspace: refs ${refsUnchanged ? "unchanged" : "CHANGED"}, working-tree status ${statusUnchanged ? "unchanged" : "CHANGED"} — a bind is a reading`);
    }
    out.codes = [...new Set(problems.filter((p) => p.state === "red").map((p) => p.code))];
    out.notEvaluated = [...new Set(problems.filter((p) => p.state === "not-evaluated").map((p) => p.code))];
    // A decided rejection outranks a missing input: "this evidence is defective" is a stronger,
    // more actionable statement than "some input could not be read" (both are refusals, never a pass).
    out.state = out.codes.length > 0 ? "red" : out.notEvaluated.length > 0 ? "not-evaluated" : "pass";
    out.exitCode = exitCodeFor(out.state);
    return out;
  };

  let names;
  try {
    names = fs.readdirSync(dir);
  } catch (err) {
    undecidable("reports-unreadable", `the reports directory ${dir} is unreadable: ${String(err && err.message ? err.message : err)}`);
    return finish();
  }
  const reportFiles = names.filter((f) => f.endsWith(".json") && f !== "round.json").sort();
  if (reportFiles.length === 0) {
    undecidable("no-arm-reports", `${dir} holds no *.json arm report (only ${names.length} entr(y/ies): ${JSON.stringify(names)}) — an empty round is not a passed round`);
  }

  const round = readRoundDescriptor(dir);
  if (round.state === "declared") {
    out.round = { roundId: round.roundId, startedAt: round.window.startedAt, finishedAt: round.window.finishedAt, spanMs: round.window.spanMs, source: "declared:round.json" };
  } else {
    undecidable(round.code, round.detail);
  }

  // ── parse + group (exactly one report per registered arm) ──────────────────────────────────
  const byArm = new Map();
  for (const file of reportFiles) {
    let report;
    try {
      report = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
    } catch (err) {
      undecidable("report-unparseable", `${file} is not parseable JSON: ${String(err && err.message ? err.message : err)}`);
      continue;
    }
    const arm = report && report.arm;
    if (!ARMS.includes(arm)) {
      reject("unknown-arm", `${file} names arm=${JSON.stringify(arm ?? null)} — an unregistered arm is not evidence (registered: ${ARMS.join("|")})`);
      continue;
    }
    if (byArm.has(arm)) {
      reject("duplicate-arm", `arm ${arm} has more than one report (${byArm.get(arm).file}, ${file}) — "exactly one live report per arm" cannot be satisfied by a choice`);
      continue;
    }
    byArm.set(arm, { file, report });
  }
  for (const arm of ARMS) {
    // ⛔ An EMPTY round is NOT five missing arms: `no-arm-reports` above already carries the honest
    // "not-evaluated" reading, and a decided `missing-arm` beside it would turn "could not measure"
    // into "measured defective" (AC-1070 requires an empty directory to be its OWN state).
    if (reportFiles.length === 0) break;
    if (!byArm.has(arm)) reject("missing-arm", `arm ${arm} has no report in ${dir} (present: ${JSON.stringify([...byArm.keys()].sort())}) — a missing arm is never folded into pass`);
  }

  // ── per-report validation (the SAME validator `--check` uses) + ordering + round membership ──
  for (const arm of ARMS) {
    const got = byArm.get(arm);
    if (!got) continue;
    const { report } = got;
    const row = {
      file: got.file,
      resultState: report?.result?.state ?? null,
      implementationCommit: report?.source?.identity?.implementationCommit ?? null,
      run: report?.run ?? null,
      buildKind: report?.build?.kind ?? null,
    };
    out.arms[arm] = row;
    const res = validateReport(report, { mode: "live" });
    for (let i = 0; i < res.codes.length; i++) reject(`${arm}:${res.codes[i]}`, `${arm} report failed per-report validation: ${res.details[i]}`);
    for (const p of executedScenarioEvidence(arm, report)) reject(`substituted:${arm}`, `${arm} is not backed by executed scenarios: ${p}`);

    // ORDERING: the run must be strictly after the implementation it names, and that implementation
    // must be an ancestor of this checkout's HEAD (the branch under test).
    const commit = report?.source?.identity?.implementationCommit ?? null;
    const commitInfo = commitCommitterMs(commit);
    if (commitInfo.state === "missing-object") {
      undecidable("missing-git-object", `${arm}: ${commitInfo.detail}`);
    } else if (commitInfo.state === "unreadable") {
      undecidable("implementation-commit-unreadable", `${arm}: ${commitInfo.detail}`);
    } else {
      row.implementationCommitMs = new Date(commitInfo.ms).toISOString();
      if (gitOut(REPO_ROOT, ["merge-base", "--is-ancestor", commit, "HEAD"]) === null) {
        reject(`ordering-violation:${arm}`, `${arm} names implementationCommit ${commit.slice(0, 12)}, which is NOT an ancestor of HEAD — the evidence is not bound to the branch under test`);
      }
      const startedMs = Date.parse(String(report?.run?.startedAt ?? ""));
      const finishedMs = Date.parse(String(report?.run?.finishedAt ?? ""));
      if (!Number.isFinite(startedMs) || !Number.isFinite(finishedMs) || finishedMs < startedMs) {
        undecidable("run-window-unparseable", `${arm}: run window ${JSON.stringify(report?.run ?? null)} is not a parseable startedAt≤finishedAt span`);
      } else if (!(startedMs > commitInfo.ms)) {
        reject(
          `ordering-violation:${arm}`,
          `${arm} ran ${new Date(startedMs).toISOString()} .. but its implementation commit was committed ${commitInfo.iso} — the mechanism run must be LATER than the implementation it judges`,
        );
      }
      if (round.state === "declared" && Number.isFinite(startedMs) && Number.isFinite(finishedMs)) {
        if (startedMs < round.window.startMs || finishedMs > round.window.finishMs) {
          reject(
            `round-mismatch:${arm}`,
            `${arm} ran ${new Date(startedMs).toISOString()}..${new Date(finishedMs).toISOString()} OUTSIDE the declared round ${round.roundId} (${round.window.startedAt}..${round.window.finishedAt}) — arms from different rounds are not one matrix`,
          );
        }
      }
    }

    // BUILD MARKER: the shipped arm names an artifact; a source arm may not claim one.
    const kind = report?.build?.kind ?? null;
    if (!BUILD_KINDS.includes(kind)) {
      reject(`identity-mismatch:build.kind:${arm}`, `${arm} build.kind=${JSON.stringify(kind)} (expected one of ${BUILD_KINDS.join("|")})`);
    } else if (arm === "shipped") {
      const artifact = report?.build?.artifact ?? null;
      row.buildArtifact = artifact ? { path: artifact.path ?? null, exists: artifact.exists === true, sha256: artifact.sha256 ?? null } : null;
      if (kind !== "prebuilt-in-tree") reject(`identity-mismatch:build.kind:${arm}`, `shipped build.kind=${JSON.stringify(kind)} (expected prebuilt-in-tree)`);
      const filesSha = Array.isArray(report?.build?.files) ? report.build.files[0]?.sha256 ?? null : null;
      if (artifact && artifact.exists === true) {
        if (!artifact.sha256 || filesSha !== artifact.sha256) {
          reject(`identity-mismatch:build.artifact:${arm}`, `shipped build.files[0].sha256=${String(filesSha)} ≠ artifact.sha256=${String(artifact.sha256)} — the report disagrees with itself about the product it consumed`);
        }
      }
    } else if (kind !== "source") {
      reject(`identity-mismatch:build.kind:${arm}`, `${arm} build.kind=${JSON.stringify(kind)} (a non-shipped arm is source-only and may not claim a prebuilt artifact)`);
    }
  }

  // ── cross-report identity agreement ────────────────────────────────────────────────────────
  const present = ARMS.filter((a) => byArm.has(a));
  for (const [field, read] of IDENTITY_FIELDS) {
    const values = new Map();
    for (const arm of present) {
      const v = read(byArm.get(arm).report);
      if (typeof v !== "string" || v === "") {
        reject(`identity-mismatch:${field}`, `${field} is absent on arm ${arm} — an unbound field is not a shared identity`);
        continue;
      }
      values.set(v, [...(values.get(v) ?? []), arm]);
    }
    if (values.size > 1) {
      const [a, b] = [...values.entries()].slice(0, 2);
      reject(
        `identity-mismatch:${field}`,
        `${field} disagrees across the five reports: ${a[1].join(",")}=${JSON.stringify(a[0])} vs ${b[1].join(",")}=${JSON.stringify(b[0])} — one matrix, one implementation`,
      );
    } else if (values.size === 1) {
      const [v, arms] = [...values.entries()][0];
      out.sharedIdentity = { ...(out.sharedIdentity ?? {}), [field]: { value: v, arms } };
    }
  }

  return finish();
}

function printBindSummary(out) {
  process.stdout.write(`bind: ${out.state}\n`);
  process.stdout.write(`reports: ${out.reportsDir}\n`);
  if (out.round) process.stdout.write(`round: ${out.round.roundId} ${out.round.startedAt} .. ${out.round.finishedAt} (span ${out.round.spanMs} ms, ${out.round.source})\n`);
  for (const arm of ARMS) {
    const row = out.arms[arm];
    if (!row) {
      process.stdout.write(`arm: ${arm} — ABSENT (no report)\n`);
      continue;
    }
    const run = row.run && row.run.startedAt && row.run.finishedAt ? `${row.run.startedAt}..${row.run.finishedAt}` : "(unreadable run window)";
    process.stdout.write(`arm: ${arm} — verdict=${String(row.resultState)} commit=${String(row.implementationCommit).slice(0, 12)} run=${run} build=${String(row.buildKind)}\n`);
  }
  process.stdout.write(`evidence: ${ARMS.map((a) => `${ARM_EVIDENCE_AC[a]}<-${a}`).join(" · ")}\n`);
  for (const p of out.problems) process.stdout.write(`${p.state === "red" ? "REJECT" : "NOT-EVALUATED"} ${p.code} — ${p.detail}\n`);
  if (out.readOnly) process.stdout.write(`read-only: refs ${out.readOnly.refsUnchanged ? "unchanged" : "CHANGED"} · status ${out.readOnly.statusUnchanged ? "unchanged" : "CHANGED"}\n`);
  process.stdout.write(`\nbind: ${out.state.toUpperCase()} (${out.codes.length} rejection(s), ${out.notEvaluated.length} not-evaluated reason(s))\n`);
}

// `--bind`'s own controls (AC-1070: "non-vacuous, inside --self-test and re-derived by --bind").
// A well-formed same-round same-identity set must be ACCEPTED, and each of the five mutations must
// be rejected BY NAME. The set is written to a throwaway temp directory; ⛔ no workspace byte moves.
function bindSelfTestChecks() {
  const checks = [];
  const add = (id, pass, detail) => checks.push({ id, pass, detail });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "goal927-bind-selftest-"));
  try {
    const producer = producerIdentity();
    const impl = implementationIdentity("packages/quay/src/core/branch-model.ts");
    const headSha = gitOut(REPO_ROOT, ["rev-parse", "HEAD"]);
    const commitMsOf = (sha) => {
      const iso = sha ? gitOut(REPO_ROOT, ["log", "-1", "--format=%cI", sha]) : null;
      return iso ? Date.parse(iso) : NaN;
    };
    const commitMs = commitMsOf(impl.commit);
    const headMs = commitMsOf(headSha);
    // Every synthetic run must be strictly LATER than every commit an arm could name, so the
    // ordering axis fires only on the mutation built for it.
    const latestCommitMs = Math.max(Number.isFinite(commitMs) ? commitMs : 0, Number.isFinite(headMs) ? headMs : 0);
    const base = Math.max(latestCommitMs + 60_000, Date.now() - 120_000);
    const identity = { producer, impl };
    const prebuiltExists = fs.existsSync(PREBUILT_QUAY_JS);
    const buildArtifact = {
      path: relFromRepo(PREBUILT_QUAY_JS),
      exists: prebuiltExists,
      sha256: prebuiltExists ? fileSha256(PREBUILT_QUAY_JS) : null,
      bytes: prebuiltExists ? fs.statSync(PREBUILT_QUAY_JS).size : null,
    };
    const writeRound = (windowStartMs, windowFinishMs) =>
      fs.writeFileSync(
        path.join(dir, "round.json"),
        `${JSON.stringify({ schema: ROUND_SCHEMA, roundId: "self-test-round", declaredAt: new Date(windowStartMs).toISOString(), window: { startedAt: new Date(windowStartMs).toISOString(), finishedAt: new Date(windowFinishMs).toISOString() }, note: "self-test control" }, null, 2)}\n`,
      );
    const clean = () => {
      for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f), { force: true });
    };
    // `reseal:false` is how the tamper control keeps a stale contentSha256; every other mutation is
    // re-sealed so the ONLY named rejection is the axis under test.
    const writeReports = (from = {}, { reseal = true, drop = [] } = {}) => {
      for (const arm of ARMS) {
        if (drop.includes(arm)) {
          fs.rmSync(path.join(dir, `${arm}.json`), { force: true });
          continue;
        }
        const raw = from[arm]
          ? JSON.parse(JSON.stringify(from[arm]))
          : makeSyntheticArmReport(arm, {
              identity,
              generatedAt: new Date(base).toISOString(),
              run: { startedAt: new Date(base + ARMS.indexOf(arm) * 1000).toISOString(), finishedAt: new Date(base + ARMS.indexOf(arm) * 1000 + 500).toISOString() },
              buildArtifact,
            });
        fs.writeFileSync(path.join(dir, `${arm}.json`), `${JSON.stringify(reseal ? sealReport(raw) : raw, null, 2)}\n`);
      }
    };

    // ① the POSITIVE control: a well-formed same-round same-identity set must be ACCEPTED.
    writeRound(base - 1000, base + 30_000);
    const baseline = {};
    writeReports();
    for (const arm of ARMS) baseline[arm] = JSON.parse(fs.readFileSync(path.join(dir, `${arm}.json`), "utf8"));
    const accepted = bindCheck(dir);
    add("bind:accepts-well-formed-round", accepted.state === "pass" && accepted.exitCode === 0, `state=${accepted.state} codes=${accepted.codes.join(",") || "none"}`);
    add("bind:prints-evidence-correspondence", ARMS.every((a) => accepted.evidence[a] === ARM_EVIDENCE_AC[a]), JSON.stringify(accepted.evidence));
    add("bind:reports-round-span", accepted.round !== null && accepted.round.spanMs === 31_000, `round=${JSON.stringify(accepted.round)}`);
    add("bind:read-only", Boolean(accepted.readOnly && accepted.readOnly.refsUnchanged && accepted.readOnly.statusUnchanged), JSON.stringify(accepted.readOnly));

    // ② one arm missing.
    clean();
    writeRound(base - 1000, base + 30_000);
    writeReports(baseline, { drop: ["init"] });
    const r2 = bindCheck(dir);
    add("bind:rejects-missing-arm", r2.state === "red" && r2.codes.includes("missing-arm") && r2.exitCode === 1, `state=${r2.state} codes=${r2.codes.join(",")}`);

    // ③ one report tampered (body changed, seal left stale).
    clean();
    writeRound(base - 1000, base + 30_000);
    const tampered = JSON.parse(JSON.stringify(baseline));
    tampered.shipped.entries[0].verdict = "fail";
    writeReports(tampered, { reseal: false });
    const r3 = bindCheck(dir);
    add("bind:rejects-tampered-report", r3.state === "red" && r3.codes.includes("shipped:tamper-body"), `state=${r3.state} codes=${r3.codes.join(",")}`);

    // ④ one report bound to a DIFFERENT implementationCommit (re-sealed ⇒ the identity axis fires).
    clean();
    writeRound(base - 1000, base + 40_000);
    const foreignSha = impl.commit === headSha ? gitOut(REPO_ROOT, ["rev-parse", "HEAD~1"]) : headSha;
    const foreign = JSON.parse(JSON.stringify(baseline));
    foreign.shipped.source.identity.implementationCommit = foreignSha;
    writeReports(foreign);
    const r4 = bindCheck(dir);
    add("bind:rejects-foreign-implementation", r4.state === "red" && r4.codes.includes("identity-mismatch:source.identity.implementationCommit"), `state=${r4.state} codes=${r4.codes.join(",")}`);

    // ⑤ one arm whose run PREDATES its implementation commit (the round window is widened to the
    //   left so ONLY the ordering axis fires).
    clean();
    writeRound(commitMs - 120_000, base + 40_000);
    const outOfOrder = JSON.parse(JSON.stringify(baseline));
    const early = commitMs - 60_000;
    outOfOrder.activation.run = { ...outOfOrder.activation.run, startedAt: new Date(early).toISOString(), finishedAt: new Date(early + 500).toISOString() };
    writeReports(outOfOrder);
    const r5 = bindCheck(dir);
    add("bind:rejects-out-of-order-run", r5.state === "red" && r5.codes.includes("ordering-violation:activation"), `state=${r5.state} codes=${r5.codes.join(",")}`);

    // ⑥ one report substituted from a non-executed carrier (task status / gate event / merged branch).
    clean();
    writeRound(base - 1000, base + 30_000);
    const substituted = JSON.parse(JSON.stringify(baseline));
    substituted.init.source.identity.substitutedFrom = "task status";
    substituted.init.run = { ...substituted.init.run, scenarioCount: 0 };
    writeReports(substituted);
    const r6 = bindCheck(dir);
    add("bind:rejects-substituted-verdict", r6.state === "red" && r6.codes.includes("substituted:init"), `state=${r6.state} codes=${r6.codes.join(",")}`);

    // ⑦ an absent reports directory is its OWN state (exit 3), never a pass and never a rejection.
    const r7 = bindCheck(path.join(dir, "does-not-exist"));
    add("bind:missing-dir-is-not-evaluated", r7.state === "not-evaluated" && r7.exitCode === 3 && r7.codes.length === 0, `state=${r7.state} exit=${r7.exitCode} codes=${r7.codes.join(",") || "none"}`);

    // ⑧ an undeclared round window is not-evaluated: "same round" cannot be judged without a
    //   declaration, and inferring it from the reports would make this check vacuous.
    clean();
    writeReports(baseline);
    const r8 = bindCheck(dir);
    add("bind:undeclared-round-is-not-evaluated", r8.state === "not-evaluated" && r8.exitCode === 3 && r8.notEvaluated.includes("round-window-undeclared"), `state=${r8.state} ne=${r8.notEvaluated.join(",")}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return checks;
}

// ── baseline ────────────────────────────────────────────────────────────────────────────────

function renderBaselineMarkdown(baseline) {
  const lines = [];
  lines.push("# GOAL-927 — five-arm acceptance baseline (T0)");
  lines.push("");
  lines.push(`Generated: ${baseline.generatedAt}`);
  lines.push(`Matrix: \`${baseline.matrixSha256}\` (${baseline.matrixVersion})`);
  lines.push(`Producer: \`${baseline.producer.script}\` sha256 \`${baseline.producer.scriptSha256}\``);
  lines.push("");
  lines.push("This baseline freezes the OLD implementation's red reading and the meter's positive/negative");
  lines.push("controls. It is NOT a claim that any GOAL-927 AC or the Goal is achieved.");
  lines.push("");
  lines.push("## Per-arm state");
  lines.push("");
  lines.push("| arm | state | pass | fail | not-evaluated | wall (ms) |");
  lines.push("|---|---|---|---|---|---|");
  for (const arm of ARMS) {
    const a = baseline.arms[arm];
    lines.push(`| ${arm} | ${a.result.state} | ${a.result.counts.pass} | ${a.result.counts.fail} | ${a.result.counts.notEvaluated} | ${a.armWall.wallMs} |`);
  }
  lines.push("");
  lines.push("## Named counterexamples (the old product's real behaviour)");
  lines.push("");
  const ce = baseline.arms.invariant.result.counterexamples;
  if (ce.length === 0) lines.push("- (none)");
  for (const c of ce) lines.push(`- \`${c.id}\` — \`${c.code}\` — ${c.detail}`);
  lines.push("");
  lines.push("## Frozen matrix");
  lines.push("");
  lines.push("| arm | id | control | expected |");
  lines.push("|---|---|---|---|");
  for (const arm of ARMS) {
    for (const s of scenariosFor(arm)) {
      lines.push(`| ${arm} | ${s.id} | ${s.control} | ${s.expect.modelState}${s.expect.reason ? `/${s.expect.reason}` : ""} |`);
    }
  }
  lines.push("");
  lines.push("## Complete-model contract consumed by `--arm invariant` (what T1 must expose)");
  lines.push("");
  lines.push("The meter resolves the product surface in this order and falls back to the legacy invariant only");
  lines.push("when none exists (that fallback is what produces the T0 red):");
  lines.push("");
  lines.push("1. `packages/quay/src/core/execution-branch-model.ts` exporting one of `measureExecutionBranchModel`,");
  lines.push("   `checkExecutionBranchModel`, `judgeExecutionBranchModel`, `executionBranchModel`;");
  lines.push("2. `packages/quay/src/core/execution-branch-policy.ts` with the same exports;");
  lines.push("3. `packages/quay/src/core/branch-model.ts` with the same NEW exports;");
  lines.push("4. fallback: `branch-model.ts checkDocBranchInvariant` (legacy, no complete-model state).");
  lines.push("");
  lines.push("The function is called as `fn(root, { name, docBranchName })` and must return `state` ∈");
  lines.push("`satisfied | known-unestablished | unreadable | not-applicable` plus a non-empty `reason` for every");
  lines.push("non-satisfied state. A returned `satisfied` is accepted ONLY when the meter's independent predicate");
  lines.push("agrees — a wrong `satisfied` is a named counterexample, never a pass.");
  lines.push("");
  lines.push("## Measured wall (deadline calibration)");
  lines.push("");
  lines.push(`No acceptance deadline is declared. Measured per-arm wall: ${ARMS.map((a) => `${a}=${baseline.calibration.measuredPerArmWallMs[a]}ms`).join(" · ")}; total ${baseline.calibration.measuredTotalWallMs}ms.`);
  lines.push("If a Goal-criterion deadline is smaller than a measured wall, recalibrate the criterion from this reading — ⛔ never shrink the probe bounds or lower acceptance.");
  lines.push("");
  lines.push("## Provenance");
  lines.push("");
  lines.push(`- implementation module: \`${baseline.source.identity.implementationModule}\``);
  lines.push(`- implementation sha256: \`${baseline.source.identity.implementationSha256}\``);
  lines.push(`- implementation commit: \`${baseline.source.identity.implementationCommit ?? "(uncommitted)"}\``);
  lines.push(`- working bytes == committed bytes: ${baseline.source.identity.workingBytesMatchCommit}`);
  lines.push(`- implementation commit is an ancestor of HEAD: ${baseline.source.identity.implementationAncestorOfHead}`);
  lines.push("");
  lines.push("## Re-run / re-check");
  lines.push("");
  lines.push("```");
  lines.push("node scripts/analysis/goal927-branch-model-acceptance.mjs --self-test");
  lines.push("node scripts/analysis/goal927-branch-model-acceptance.mjs --arm invariant");
  lines.push("node scripts/analysis/goal927-branch-model-acceptance.mjs --check --report docs/evidence/goal927/acceptance-baseline.json");
  lines.push("```");
  lines.push("");
  lines.push("`--check` recomputes the frozen matrix hash, the report body digest, the producer bytes, and the");
  lines.push("implementation binding against git history. A stale producer, a changed matrix, a removed scene,");
  lines.push("or an edited body is rejected by name — ⛔ never silently accepted.");
  return `${lines.join("\n")}\n`;
}

export function runBaseline({ outDir }) {
  const started = Date.now();
  const selfTest = runSelfTest();
  const arms = {};
  for (const arm of ARMS) {
    arms[arm] = runArm(arm);
  }
  const ident = implementationIdentity("packages/quay/src/core/branch-model.ts");
  const baseline = sealReport({
    schema: "goal927-branch-model-acceptance-baseline/v1",
    generatedAt: new Date().toISOString(),
    frozenAt: new Date().toISOString(),
    matrixVersion: frozenMatrix().version,
    matrixSha256: matrixSha256(),
    matrix: frozenMatrix(),
    producer: producerIdentity(),
    source: {
      identity: {
        implementationModule: ident.module,
        implementationSha256: ident.sha256,
        implementationCommit: ident.commit,
        implementationBlobSha1: ident.blobSha1,
        workingBytesMatchCommit: ident.workingBytesMatchCommit,
        implementationAncestorOfHead: ident.ancestorOfHead,
      },
    },
    selfTest,
    arms,
    calibration: {
      declaredDeadlineMs: null,
      note:
        "No numeric Goal-criterion deadline is asserted by this baseline (the criterion declares none). The per-arm walls are MEASURED. If a future deadline is smaller than a measured arm wall, the correct action is to recalibrate THAT criterion from this reading — never to shrink the probe bounds or lower acceptance.",
      measuredPerArmWallMs: Object.fromEntries(ARMS.map((a) => [a, arms[a].armWall.wallMs])),
      measuredTotalWallMs: Date.now() - started,
    },
    wallMs: Date.now() - started,
    note: "T0 freezes the OLD product's red reading and the instrument's controls. Arm state is NOT a GOAL-927 criterion result; task done/merge ≠ AC-1052/Goal achieved.",
  });
  const jsonPath = path.join(outDir, "acceptance-baseline.json");
  const mdPath = path.join(outDir, "acceptance-baseline.md");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(jsonPath, `${JSON.stringify(baseline, null, 2)}\n`);
  fs.writeFileSync(mdPath, renderBaselineMarkdown(baseline));
  return { baseline, jsonPath, mdPath };
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────

function usage() {
  return [
    "goal927-branch-model-acceptance.mjs — GOAL-927 five-arm falsifiable acceptance meter",
    "",
    "  --self-test                     instrument sensitivity checks (green by construction, no product red)",
    "  --matrix [--json]               print the frozen matrix",
    "  --arm <name> [--report <path>]  run one arm: invariant|init|activation|admission|shipped",
    "  --baseline [--out <dir>]        run all five arms and freeze acceptance-baseline.{json,md}",
    "  --check --report <path>         recompute/verify a report (stale, tamper, missing scene)",
    "            [--producer-head <sha>]  grade the report against the producer era committed at <sha>",
    "                                    (a FROZEN carrier legitimately outlives a later meter change)",
    "  --bind --reports <dir> [--json] judge the five-arm ROUND: one live report per arm, one declared",
    "                                  round window (round.json), one implementation identity, and",
    "                                  every run AFTER the implementation it names (AC-1070)",
    "",
    "Exit: 0 = pass · 1 = red / rejected · 3 = not-evaluated / usage / unknown arm",
  ].join("\n");
}

function parseArgs(argv) {
  const opts = { mode: null, arm: null, report: null, reports: null, out: "docs/evidence/goal927", json: false, producerHead: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--self-test") opts.mode = "self-test";
    else if (a === "--matrix") opts.mode = "matrix";
    else if (a === "--baseline") opts.mode = "baseline";
    else if (a === "--check") opts.mode = "check";
    else if (a === "--bind") opts.mode = "bind";
    else if (a === "--arm") opts.arm = argv[++i] ?? null;
    else if (a === "--report") opts.report = argv[++i] ?? null;
    else if (a === "--reports") opts.reports = argv[++i] ?? null;
    else if (a === "--producer-head") opts.producerHead = argv[++i] ?? null;
    else if (a === "--out") opts.out = argv[++i] ?? opts.out;
    else if (a === "--json") opts.json = true;
    else if (a === "--help" || a === "-h") opts.mode = "help";
    else return { error: `unknown argument: ${a}` };
  }
  if (opts.mode === null && opts.arm !== null) opts.mode = "arm";
  return opts;
}

function printSelfTest(result) {
  for (const c of result.checks) {
    process.stdout.write(`${c.pass ? "PASS" : "FAIL"} ${c.id} — ${c.detail}\n`);
  }
  process.stdout.write(`\nself-test: ${result.pass ? "PASS" : "FAIL"} (${result.counts.pass}/${result.counts.total} checks, ${result.wallMs} ms)\n`);
}

function printArmSummary(report) {
  process.stdout.write(`arm: ${report.arm}\n`);
  process.stdout.write(`matrix: ${report.matrixSha256}\n`);
  if (report.source?.identity?.productSurface) {
    const ps = report.source.identity.productSurface;
    process.stdout.write(`surface: ${ps.kind} (${ps.module}${ps.exportName ? ` :: ${ps.exportName}` : ""})\n`);
  }
  for (const e of report.entries) {
    process.stdout.write(`${e.verdict === "pass" ? "PASS" : e.verdict === "fail" ? "FAIL" : "NOT-EVALUATED"} ${e.id} — ${e.code} — ${e.detail}\n`);
  }
  process.stdout.write(`\n${report.arm}: ${report.result.state.toUpperCase()} (${report.result.counts.pass}/${report.result.counts.total} pass, ${report.result.counts.fail} fail, ${report.result.counts.notEvaluated} not-evaluated, ${report.armWall.wallMs} ms)\n`);
}

export function armExitCode(report) {
  return exitCodeFor(report?.result?.state);
}

function main(argv) {
  const opts = parseArgs(argv);
  if (opts.error) {
    process.stderr.write(`${opts.error}\n\n${usage()}\n`);
    return exitCodeFor("not-evaluated");
  }
  if (opts.mode === null || opts.mode === "help") {
    process.stdout.write(`${usage()}\n`);
    return opts.mode === "help" ? 0 : exitCodeFor("not-evaluated");
  }
  if (opts.mode === "self-test") {
    const result = runSelfTest();
    printSelfTest(result);
    return result.pass ? 0 : 1;
  }
  if (opts.mode === "matrix") {
    const matrix = frozenMatrix();
    if (opts.json) process.stdout.write(`${JSON.stringify({ matrixSha256: matrixSha256(), matrix }, null, 2)}\n`);
    else {
      process.stdout.write(`matrix: ${matrix.version} ${matrixSha256()}\n`);
      for (const arm of ARMS) {
        process.stdout.write(`\n[${arm}] ${scenariosFor(arm).length} scenario(s)\n`);
        for (const s of scenariosFor(arm)) {
          process.stdout.write(`  ${s.id} (${s.control}) → ${s.expect.modelState}${s.expect.reason ? `/${s.expect.reason}` : ""}\n`);
        }
      }
    }
    return 0;
  }
  if (opts.mode === "arm") {
    if (classifyArm(opts.arm) === null) {
      process.stderr.write(`unknown arm '${String(opts.arm)}' — valid: ${ARMS.join("|")} (an unknown arm is NOT a pass)\n`);
      return exitCodeFor("not-evaluated");
    }
    const report = runArm(opts.arm);
    if (opts.report) {
      const reportPath = path.resolve(opts.report);
      fs.mkdirSync(path.dirname(reportPath), { recursive: true });
      fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
      process.stdout.write(`report: ${reportPath}\n`);
    }
    if (opts.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    else printArmSummary(report);
    return armExitCode(report);
  }
  if (opts.mode === "baseline") {
    const self = runSelfTest();
    if (!self.pass) {
      printSelfTest(self);
      process.stderr.write("baseline refused: the instrument's own self-test is red\n");
      // A refused baseline is NOT a completed judgment (nothing was measured) ⇒ not-evaluated (3).
      return exitCodeFor("not-evaluated");
    }
    const { baseline, jsonPath, mdPath } = runBaseline({ outDir: path.resolve(opts.out) });
    process.stdout.write(`baseline: ${jsonPath}\n`);
    process.stdout.write(`baseline: ${mdPath}\n`);
    for (const arm of ARMS) process.stdout.write(`${arm}: ${baseline.arms[arm].result.state} (${baseline.arms[arm].result.counts.pass}/${baseline.arms[arm].result.counts.total}, ${baseline.arms[arm].armWall.wallMs} ms)\n`);
    if (opts.json) process.stdout.write(`${JSON.stringify(baseline, null, 2)}\n`);
    return 0;
  }
  if (opts.mode === "check") {
    if (!opts.report) {
      process.stderr.write("--check requires --report <path>\n");
      return exitCodeFor("not-evaluated");
    }
    const reportPath = path.resolve(opts.report);
    let report;
    try {
      report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
    } catch (err) {
      process.stderr.write(`check: report unreadable (${String(err && err.message ? err.message : err)})\n`);
      return exitCodeFor("not-evaluated");
    }
    const historical = report.schema === "goal927-branch-model-acceptance-baseline/v1";
    const mode = historical ? "historical" : "live";
    if (!historical && opts.producerHead !== null && !/^[0-9a-f]{40}$/.test(String(opts.producerHead))) {
      process.stderr.write(`check: --producer-head must be a 40-hex commit, got ${String(opts.producerHead)}\n`);
      return exitCodeFor("not-evaluated");
    }
    const expectMatrixSha = report.matrixSha256 ?? matrixSha256();
    if (historical) {
      // A baseline embeds five sealed arm reports; validate each as a historical record.
      const codes = [];
      const details = [];
      if (report.schema !== "goal927-branch-model-acceptance-baseline/v1") codes.push("schema-mismatch");
      if (report.matrixSha256 !== matrixSha256()) {
        codes.push("matrix-mismatch");
        details.push("the baseline's frozen matrix differs from the current frozen matrix");
      }
      if (!report.selfTest || report.selfTest.pass !== true) codes.push("self-test-not-green");
      for (const arm of ARMS) {
        const armReport = report.arms?.[arm];
        if (!armReport) {
          codes.push("missing-arm");
          details.push(`arm ${arm} is absent from the baseline`);
          continue;
        }
        const res = validateReport({ ...armReport, matrixSha256: armReport.matrixSha256 ?? matrixSha256() }, { mode: "historical", expectMatrixSha: matrixSha256() });
        for (const c of res.codes) codes.push(`${arm}:${c}`);
        for (const d of res.details) details.push(`${arm}: ${d}`);
      }
      for (const c of codes) process.stdout.write(`REJECT ${c}\n`);
      for (const d of details) process.stdout.write(`  ${d}\n`);
      process.stdout.write(`\ncheck: ${codes.length === 0 ? "OK (historical frozen baseline)" : "REJECTED"} — live source may differ from the frozen record; the binding is verified against git history.\n`);
      return codes.length === 0 ? 0 : 1;
    }
    const res = validateReport(report, { mode, expectMatrixSha, producerHead: opts.producerHead });
    for (const c of res.codes) process.stdout.write(`REJECT ${c}\n`);
    for (const d of res.details) process.stdout.write(`  ${d}\n`);
    const era = opts.producerHead ? ` (frozen-record era ${String(opts.producerHead).slice(0, 12)}; producer/source bytes bound via git, not the working tree)` : "";
    process.stdout.write(`\ncheck: ${res.ok ? "OK" : "REJECTED"}${era}\n`);
    return res.ok ? 0 : 1;
  }
  if (opts.mode === "bind") {
    if (!opts.reports) {
      process.stderr.write("--bind requires --reports <dir> (the round directory holding round.json + one report per arm)\n");
      return exitCodeFor("not-evaluated");
    }
    const out = bindCheck(opts.reports);
    if (opts.json) process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
    else printBindSummary(out);
    return out.exitCode;
  }
  process.stderr.write(`unhandled mode: ${String(opts.mode)}\n`);
  return exitCodeFor("not-evaluated");
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (invokedDirectly) {
  process.exitCode = main(process.argv.slice(2));
}

export { runChild, main, usage };
