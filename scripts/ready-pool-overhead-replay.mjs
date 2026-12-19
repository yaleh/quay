#!/usr/bin/env node
// ready-pool-overhead-replay.mjs — the INDEPENDENT REPLAY for AC-996's three MECHANISM readings
// (tasks/gap-ac996-mechanism-readings-independent-replay).
//
// WHY THIS FILE EXISTS (the self-certification this task removes)
// --------------------------------------------------------------
// `.quay/ready-pool-apply-overhead-ab.json` is written by the SAME change that implements the
// mechanism (short-circuit + content-addressed memo + `git cat-file --batch`), and that carrier is
// judged by the SAME change. It proves the producer is willing to WRITE the three keys; it does not
// prove the three readings still hold when someone else executes the landed path. GOAL-921's exit
// condition 5 demands that every conclusion's carrier be independently re-runnable, and that an
// unreadable carrier be recorded as NOT EVALUATED rather than as a pass. This script is that replay:
// it changes NO implementation, builds a FRESH workspace in a private temp dir, actually executes
// the production argv (`ready-pool-check --apply --json`) against the implementation, and re-derives
// the three readings from THREE independent surfaces:
//
//   readings.max_dup_git_show_per_path   ← the PATH `git` shim's argv log. Every `show <ref>:tasks/
//                                          <id>.md` is grouped by its path and the WORST repeat is
//                                          reported (the defect's "same path read up to 1,085×").
//   readings.cat_file_batch_used         ← the same argv log: did any process run `cat-file --batch`?
//   readings.read_task_status_calls      ← the implementation's OWN counter outlet (`git_read_stats.
//                                          calls` in the `--json` result). The shim cannot see calls
//                                          answered from the memo, so this one deliberately comes
//                                          from the exposed counter — and when that outlet is ABSENT
//                                          the reading is UNEVALUATED, never 0 (硬规则 6).
//
// Requires `max_dup<=1` AND `cat_file_batch_used===true` AND `read_task_status_calls>0` together.
//
// THREE-STATE OUTPUT (硬规则 3b — never a pass-shaped value for "could not measure")
// ----------------------------------------------------------------------------------
//   {evaluated:true,  passed:true,  readings:{…}}   exit 0   fresh execution, band satisfied
//   {evaluated:true,  passed:false, readings:{…}, failures:[…]}  exit 1   measured, band failed
//   {evaluated:false, reason:"…"}                   exit 3   not evaluated (no carrier written)
//
// The validator half (`--validate`) is DELIBERATELY able to go red: three tampered carriers
// (`max_dup=3` / `cat_file_batch_used=false` / `read_task_status_calls=0`) each exit 1 and name the
// corresponding key on stderr's first line, and an unreadable carrier exits 3 (distinct from both).
//
// It does NOT import, patch or rewrite `ready-pool-check.ts` / `task-schema.ts`; it only executes the
// CLI. The sandbox is built by THIS script under a private `mkdtemp` dir (never the repo root), and
// the only repository-tree write is the carrier at `--out` (default `.quay/ac996-replay.json`).
//
// Usage:
//   node scripts/ready-pool-overhead-replay.mjs [--json] [--out <carrier.json>]
//                                               [--sandbox-root <existing git workspace>]
//   node scripts/ready-pool-overhead-replay.mjs --validate [--carrier <carrier.json>] [--json]
//
// Exit: 0 = evaluated and band satisfied · 1 = evaluated and band failed (validator: carrier
//       rejected) · 3 = NOT EVALUATED · 2 = usage error.

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..");

export const SCHEMA = "quay.ac996-mechanism-readings-replay";
export const TASK_ID = "gap-ac996-mechanism-readings-independent-replay";
export const MAX_DUP_LIMIT = 1;

// The sandbox is sized to reach the measured scenario mechanically, not to be a toy: a few hundred
// `done`/`ready` fillers, plus `todo` candidates whose single dependency is itself still `todo` — so
// the dependency scan runs (⇒ status reads and the batch prefetch happen) while `promotions` stays
// empty (⇒ the zero-promotion path under test). `develop` is one commit AHEAD of the doc branch and
// the doc working tree carries a tracked edit, exactly the production shape the carrier measured;
// `develop..author` is 0 so the sync short-circuit is what is exercised.
export const SANDBOX_SIZE = { done: 200, ready: 20, todo: 40 };

function takeValue(argv, i, flag) {
  const v = argv[i + 1];
  if (v === undefined || v.startsWith("--")) throw new Error(`${flag} requires a value`);
  return v;
}

/** Parse the CLI surface. Unknown flags are a usage error (exit 2), never silently ignored. */
export function parseArgs(argv) {
  const opts = { json: false, validate: false, out: null, sandboxRoot: null, carrier: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--json") opts.json = true;
    else if (a === "--validate") opts.validate = true;
    else if (a === "--out") opts.out = path.resolve(takeValue(argv, i++, "--out"));
    else if (a === "--sandbox-root") opts.sandboxRoot = path.resolve(takeValue(argv, i++, "--sandbox-root"));
    else if (a === "--carrier") opts.carrier = path.resolve(takeValue(argv, i++, "--carrier"));
    else if (a === "--help" || a === "-h") opts.help = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  return opts;
}

/** Read a git ref from the implementation's checkout. null when it does not resolve — the freshness
 *  invariant is then UNEVALUATED (a missing value is not the develop tip). */
function revParse(ref) {
  try {
    return execFileSync("git", ["-C", REPO_ROOT, "rev-parse", "--verify", "--quiet", ref], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function taskBody(id, { status, dependsOn } = {}) {
  const lines = [
    "---",
    `id: ${id}`,
    `status: ${status}`,
    ...(dependsOn ? [`depends_on: [${dependsOn}]`] : []),
    "---",
    "",
    "## Proposal",
    `Sandbox task ${id}: a proposal paragraph comfortably longer than forty non-whitespace characters.`,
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
    `- [ ] ${id} carries a verifiable acceptance criterion long enough to pass the shape gate`,
    "",
    "## Definition of Done",
    "",
    "- [ ] the sandbox body is complete enough for the candidate builder to judge it",
    "",
  ];
  return lines.join("\n");
}

/** Build a real, disposable git workspace: `develop` one commit ahead of the doc branch `author`,
 *  a dirty tracked edit on the doc side, and a task store whose todo candidates are all blocked by
 *  one still-todo dependency (⇒ the measured zero-promotion `--apply` path). */
export function buildSandbox(root) {
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, "code"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), "provider: native\nnative:\n  tasks_dir: tasks\n");
  fs.writeFileSync(path.join(root, "NOTES.md"), "sandbox notes\n");

  const depId = "gap-replay-dep-blocking";
  fs.writeFileSync(path.join(root, "tasks", `${depId}.md`), taskBody(depId, { status: "todo" }));
  for (let i = 0; i < SANDBOX_SIZE.done; i += 1) {
    const id = `gap-replay-done-${String(i).padStart(5, "0")}`;
    fs.writeFileSync(path.join(root, "tasks", `${id}.md`), taskBody(id, { status: "done" }));
  }
  for (let i = 0; i < SANDBOX_SIZE.ready; i += 1) {
    const id = `gap-replay-ready-${String(i).padStart(5, "0")}`;
    fs.writeFileSync(path.join(root, "tasks", `${id}.md`), taskBody(id, { status: "ready" }));
  }
  for (let i = 0; i < SANDBOX_SIZE.todo; i += 1) {
    const id = `gap-replay-todo-${String(i).padStart(5, "0")}`;
    fs.writeFileSync(path.join(root, "tasks", `${id}.md`), taskBody(id, { status: "todo", dependsOn: `"${depId}"` }));
  }

  git(root, "init", "-q", "-b", "develop");
  git(root, "config", "user.email", "fixture@example.com");
  git(root, "config", "user.name", "fixture");
  git(root, "config", "commit.gpgsign", "false");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "sandbox seed: the task store");
  git(root, "branch", "author");
  git(root, "checkout", "-q", "develop");
  fs.writeFileSync(path.join(root, "NOTES.md"), "sandbox notes\ndevelop-side change\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "develop: a commit the doc branch does not carry");
  git(root, "checkout", "-q", "author");
  // The production doc checkout is dirty on a path `develop` also touches (the ff merge refuses).
  fs.writeFileSync(path.join(root, "NOTES.md"), "sandbox notes\ndirty author-side edit\n");
  return { taskFiles: 1 + SANDBOX_SIZE.done + SANDBOX_SIZE.ready + SANDBOX_SIZE.todo, depId };
}

function shellQuote(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

/** The PATH `git` shim: append the raw argv to `$GIT_SPAWN_LOG`, then exec the REAL binary. This is
 *  the direct spawn observation (硬规则 4b) — not a wall-clock proxy, not a self-reported count. */
export function makeGitShim(dir) {
  fs.mkdirSync(dir, { recursive: true });
  let real = "";
  try {
    real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  } catch {
    real = "";
  }
  if (!real) throw new Error("the real git binary is not on PATH; cannot build the spawn shim");
  const shim = path.join(dir, "git");
  fs.writeFileSync(shim, `#!/bin/sh\nprintf '%s\\n' "$*" >> "$GIT_SPAWN_LOG"\nexec ${shellQuote(real)} "$@"\n`);
  fs.chmodSync(shim, 0o755);
  return shim;
}

/** Turn the shim's argv log into the two shim-derived readings. Grouping is by the TASK PATH
 *  (`tasks/<id>.md`), so reads of the same path at two different refs/oids still collapse to one
 *  path — the exact duplication the defect was about. */
export function spawnReading(logText) {
  const lines = String(logText ?? "")
    .split("\n")
    .filter((l) => l.length > 0);
  const perPath = new Map();
  let showCalls = 0;
  let catFileBatch = false;
  for (const line of lines) {
    if (/(?:^|\s)cat-file\s+--batch(?:\s|$)/.test(line)) catFileBatch = true;
    if (!/(?:^|\s)show(?:\s|$)/.test(line)) continue;
    const m = /(\S+):tasks\/(\S+\.md)(?:\s|$)/.exec(line);
    if (!m) continue;
    showCalls += 1;
    perPath.set(m[2], (perPath.get(m[2]) ?? 0) + 1);
  }
  let maxDupShowPerPath = 0;
  for (const n of perPath.values()) if (n > maxDupShowPerPath) maxDupShowPerPath = n;
  return { gitSpawns: lines.length, showCalls, maxDupShowPerPath, catFileBatch };
}

/** Combine the two surfaces into the three readings. Returns the tri-state: an unreadable spawn log,
 *  a log with ZERO spawns (the shim was not in effect — "no duplicates" would be fabricated), or a
 *  missing `git_read_stats.calls` outlet are all UNEVALUATED, never a zero-valued pass. */
export function collectReadings({ spawn, cliJson } = {}) {
  if (!spawn || !Number.isFinite(spawn.gitSpawns)) {
    return { evaluated: false, reason: "git spawn log unreadable — no independent spawn observation" };
  }
  if (spawn.gitSpawns === 0) {
    return {
      evaluated: false,
      reason: "the PATH git shim observed zero spawns — it was not in effect, so 'no duplicates / no batch' would be fabricated",
    };
  }
  const stats = cliJson && typeof cliJson === "object" ? cliJson.git_read_stats : null;
  if (!stats || typeof stats !== "object" || !Number.isFinite(stats.calls)) {
    return {
      evaluated: false,
      reason: "status-read counter outlet absent: the implementation's --json output carries no git_read_stats.calls (缺值 ≠ 0)",
    };
  }
  return {
    evaluated: true,
    readings: {
      max_dup_git_show_per_path: spawn.maxDupShowPerPath,
      cat_file_batch_used: spawn.catFileBatch,
      read_task_status_calls: stats.calls,
    },
  };
}

/** Judge a readings object against the band. Absent/ill-typed readings are NOT EVALUATED (the judge
 *  cannot say they pass OR fail); present-but-out-of-band readings are `passed:false` and name every
 *  failing key. This is the validator half — the three tampered fixtures each land here. */
export function judgeReadings(readings) {
  if (!readings || typeof readings !== "object") {
    return { evaluated: false, reason: "carrier has no readings object" };
  }
  const missing = [];
  if (!Number.isFinite(readings.max_dup_git_show_per_path)) missing.push("readings.max_dup_git_show_per_path");
  if (typeof readings.cat_file_batch_used !== "boolean") missing.push("readings.cat_file_batch_used");
  if (!Number.isFinite(readings.read_task_status_calls)) missing.push("readings.read_task_status_calls");
  if (missing.length > 0) {
    return { evaluated: false, reason: `carrier reading(s) missing or ill-typed: ${missing.join(", ")}` };
  }
  const failures = [];
  if (!(readings.max_dup_git_show_per_path <= MAX_DUP_LIMIT)) {
    failures.push({ key: "readings.max_dup_git_show_per_path", expected: `<= ${MAX_DUP_LIMIT}`, got: readings.max_dup_git_show_per_path });
  }
  if (readings.cat_file_batch_used !== true) {
    failures.push({ key: "readings.cat_file_batch_used", expected: "true", got: readings.cat_file_batch_used });
  }
  if (!(readings.read_task_status_calls > 0)) {
    failures.push({ key: "readings.read_task_status_calls", expected: "> 0", got: readings.read_task_status_calls });
  }
  return { evaluated: true, passed: failures.length === 0, failures };
}

function tail(s, n = 1500) {
  const t = String(s ?? "");
  return t.length > n ? t.slice(-n) : t;
}

function sandboxProblem(dir) {
  let st;
  try {
    st = fs.statSync(dir);
  } catch {
    return `sandbox root does not exist: ${dir}`;
  }
  if (!st.isDirectory()) return `sandbox root is not a directory: ${dir}`;
  const r = spawnSync("git", ["-C", dir, "rev-parse", "--verify", "--quiet", "develop"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  if (r.status !== 0) return `sandbox root is not a git workspace with a develop ref: ${dir}`;
  return null;
}

function unevaluated(reason) {
  return { evaluated: false, reason };
}

/** Execute the implementation on a FRESH sandbox and write the carrier. Every failure before the
 *  three readings are collected returns `evaluated:false` and writes NOTHING — a partial carrier
 *  must never look like a reading. */
export function runReplay(opts) {
  const startedAt = new Date().toISOString();
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "ac996-replay-"));
  const shimDir = path.join(work, "shim");
  const logPath = path.join(work, "git-spawn.log");

  let sandbox;
  let fresh = false;
  if (opts.sandboxRoot) {
    const problem = sandboxProblem(opts.sandboxRoot);
    if (problem) return { ...unevaluated(problem), work };
    sandbox = opts.sandboxRoot;
  } else {
    sandbox = path.join(work, "sandbox");
    fs.mkdirSync(sandbox, { recursive: true });
    buildSandbox(sandbox);
    fresh = true;
  }

  const cliPath = path.join(REPO_ROOT, "plugin", "scripts", "ready-pool-check.ts");
  if (!fs.existsSync(cliPath)) return { ...unevaluated(`implementation absent: ${cliPath}`), work };
  try {
    makeGitShim(shimDir);
  } catch (e) {
    return { ...unevaluated(e?.message ?? String(e)), work };
  }
  fs.writeFileSync(logPath, "");

  const r = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", cliPath, "--root", sandbox, "--apply", "--json"],
    {
      cwd: sandbox,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      timeout: 600_000,
      env: {
        ...process.env,
        PATH: `${shimDir}:${process.env.PATH ?? ""}`,
        GIT_SPAWN_LOG: logPath,
        // The two declared seams the A/B carrier also pinned, identically for every run: neither is
        // part of the mechanism under measurement (the replay cache would replay a report instead of
        // deriving; the test-process count probe sleeps on the host's suite state).
        QUAY_READY_POOL_BACKOFF: "0",
        RESOURCE_GATE_TEST_NODE_PROCS: "0",
      },
    },
  );
  if (r.error) return { ...unevaluated(`could not execute ready-pool-check --apply: ${r.error.message}`), work };
  if (r.status !== 0) {
    return { ...unevaluated(`ready-pool-check --apply exited ${r.status}: ${tail(r.stderr)}`), work };
  }
  let cliJson;
  try {
    cliJson = JSON.parse(r.stdout);
  } catch {
    return { ...unevaluated(`ready-pool-check --apply stdout was not JSON: ${tail(r.stdout, 400)}`), work };
  }

  const spawn = spawnReading(fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8") : "");
  const collected = collectReadings({ spawn, cliJson });
  if (!collected.evaluated) return { ...unevaluated(collected.reason), work };

  const developSha = revParse("develop");
  if (developSha === null) {
    return { ...unevaluated("develop ref unreadable at replay time — the freshness invariant cannot be recorded"), work };
  }

  const verdict = judgeReadings(collected.readings);
  if (!verdict.evaluated) return { ...unevaluated(verdict.reason), work };

  const ranAt = new Date().toISOString();
  const outPath = opts.out ?? path.join(REPO_ROOT, ".quay", "ac996-replay.json");
  const carrier = {
    schema: SCHEMA,
    task: TASK_ID,
    ran_at: ranAt,
    started_at: startedAt,
    develop_sha: developSha,
    implementation: {
      cli: cliPath,
      root_head: revParse("HEAD"),
      // ⛔ Not imported / rewritten: only EXECUTED. Recorded so the carrier names what was run.
      mode: "executed, never imported or modified",
    },
    sandbox: {
      root: sandbox,
      fresh_mkdtemp: fresh,
      task_files: SANDBOX_SIZE.done + SANDBOX_SIZE.ready + SANDBOX_SIZE.todo + 1,
      git_spawns: spawn.gitSpawns,
      git_show_calls: spawn.showCalls,
      applied_promotions: Array.isArray(cliJson.applied_promotions) ? cliJson.applied_promotions.length : null,
      dep_status_prefetch: cliJson.dep_status_prefetch ?? null,
      sync: cliJson.sync ?? null,
    },
    readings: collected.readings,
    band: { passed: verdict.passed, failures: verdict.failures },
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(carrier, null, 2)}\n`);

  return {
    evaluated: true,
    passed: verdict.passed,
    readings: collected.readings,
    failures: verdict.failures,
    ran_at: ranAt,
    develop_sha: developSha,
    carrier: outPath,
    sandbox,
    work,
  };
}

function renderHuman(obj) {
  if (obj.evaluated === false) return `NOT EVALUATED — ${obj.reason}`;
  const r = obj.readings ?? {};
  const lines = [
    `readings: max_dup_git_show_per_path=${r.max_dup_git_show_per_path} cat_file_batch_used=${r.cat_file_batch_used} read_task_status_calls=${r.read_task_status_calls}`,
    obj.passed ? "band: PASS" : `band: FAIL (${(obj.failures ?? []).map((f) => f.key).join(", ")})`,
  ];
  if (obj.carrier) lines.push(`carrier: ${obj.carrier}`);
  if (obj.sandbox) lines.push(`sandbox: ${obj.sandbox}`);
  return lines.join("\n");
}

function emit(obj, opts, code) {
  process.stdout.write(opts.json ? `${JSON.stringify(obj)}\n` : `${renderHuman(obj)}\n`);
  return code;
}

export function main(argv) {
  const opts = parseArgs(argv);
  if (opts.help) {
    process.stdout.write(
      "usage: node scripts/ready-pool-overhead-replay.mjs [--json] [--out <carrier.json>] [--sandbox-root <dir>]\n" +
        "       node scripts/ready-pool-overhead-replay.mjs --validate [--carrier <carrier.json>] [--json]\n",
    );
    return 0;
  }

  if (opts.validate) {
    const carrierPath = opts.carrier ?? path.join(REPO_ROOT, ".quay", "ac996-replay.json");
    let carrier;
    try {
      carrier = JSON.parse(fs.readFileSync(carrierPath, "utf8"));
    } catch (e) {
      return emit(unevaluated(`carrier unreadable: ${carrierPath} (${e?.code ?? e?.message ?? "error"})`), opts, 3);
    }
    const verdict = judgeReadings(carrier?.readings);
    if (!verdict.evaluated) return emit(unevaluated(`${carrierPath}: ${verdict.reason}`), opts, 3);
    if (!verdict.passed) {
      const detail = verdict.failures.map((f) => `${f.key} (expected ${f.expected}, got ${JSON.stringify(f.got)})`).join("; ");
      process.stderr.write(`ac996-replay: carrier rejected: ${detail}\n`);
      return emit({ evaluated: true, passed: false, carrier: carrierPath, readings: carrier.readings, failures: verdict.failures }, opts, 1);
    }
    return emit({ evaluated: true, passed: true, carrier: carrierPath, readings: carrier.readings, failures: [] }, opts, 0);
  }

  const result = runReplay(opts);
  if (!result.evaluated) return emit({ evaluated: false, reason: result.reason }, opts, 3);
  if (!result.passed) {
    const detail = result.failures.map((f) => `${f.key} (expected ${f.expected}, got ${JSON.stringify(f.got)})`).join("; ");
    process.stderr.write(`ac996-replay: band failed: ${detail}\n`);
    return emit(result, opts, 1);
  }
  return emit(result, opts, 0);
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return fs.realpathSync(entry) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`ready-pool-overhead-replay: ${e?.message ?? e}\n`);
    process.exitCode = 2;
  }
}
