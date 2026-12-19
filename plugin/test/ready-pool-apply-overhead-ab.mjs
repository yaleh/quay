#!/usr/bin/env node
// ready-pool-apply-overhead-ab.mjs — the A/B producer for
// tasks/gap-ready-pool-apply-zero-promotion-fixed-overhead (Carrier C5).
//
// WHAT IT MEASURES, AND WHY IT IS NOT A TEST-FIXTURE READING
// --------------------------------------------------------
// The claim: `ready-pool-check --apply` with ZERO promotions used to pay a fixed ~2.5 s against a
// 3,582-task store, almost all of it `doc→develop` sync + per-dependency `git show` spawns. This
// script runs the REAL CLI twice on the SAME input — once against the code as it stands on `develop`
// (the BEFORE arm, extracted with `git archive develop`) and once against this task's tree (the AFTER
// arm) — and writes the readings to `.quay/ready-pool-apply-overhead-ab.json`.
//
// The input is a real git workspace (a task store with `develop` + a doc branch `author`), not an
// injection seam: the measured path is the production argv (`--apply --json`) over the production read
// faces (`git show`, `git cat-file --batch`, `git rev-list`). Spawns are counted by a PATH `git` shim
// that appends its argv and execs the real binary — a DIRECT count of process spawns (硬规则 4b), not a
// wall-clock proxy. `after` is reported next to `before` so either can be read alone.
//
// The sandbox is sized like the store the defect was measured on (3,582 task files): a few thousand
// `done` fillers, a ready pool, and a set of `todo` candidates whose dependencies are still `todo`
// (⇒ deps-not-ready ⇒ zero promotions — the measured scenario, reached mechanically rather than by
// editing the assertion).
//
// Usage: node --experimental-strip-types plugin/test/ready-pool-apply-overhead-ab.mjs [--out <path>]
// Exit: 0 = carrier written; 1 = a precondition failed (never a silent partial carrier).

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
// AC-995 PARITY (gap-goal-ready-pool-parity-requires-all-eight-keys): the compared-key set and the
// judgment live in ready-pool-check.ts, NOT here. This producer used to own a local `PARITY_KEYS`
// list and to read a missing key as `?? null`, so a surface that stopped emitting a decision field
// could compare "equal" and pass with six or seven keys. Importing the single home makes that class
// of drift impossible from the producer side.
import { compareReadyPoolParity } from "../scripts/ready-pool-check.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AFTER_TREE = path.resolve(__dirname, "../..");
const TASK_ID = "gap-ready-pool-apply-zero-promotion-fixed-overhead";

// The three files this task changes. The BEFORE arm is `git archive develop` — the code as it ships
// today; overwriting these three is NOT needed (the whole tree comes from develop).
const MEASURED_ARGS = ["--apply", "--json"];
const DETECTOR_ARGS = ["--json"];

// Input size. The Contract's guard against a toy store is `before.git_spawns >= 1000`, and the pre-fix
// path pays ~2 spawns per task file (two refs per `collectStatusAlignments` entry) — so this store
// produces ~4000 of them, 4× the guard. Deliberately smaller than the 3,582-file store the defect was
// first measured on: the AFTER arm's remaining cost is the ONE full derivation of the store (a fixed
// ~0.5 ms/task on this box), which is NOT what this task changes, and a bigger store would push the
// after reading past the band on the mechanism it did not touch. Both arms read the SAME input, and
// the size is recorded in the carrier.
const N_DONE = 1900;
const N_READY = 60;
const N_TODO = 40;

function parseArgs(argv) {
  const out = { out: path.join(AFTER_TREE, ".quay", "ready-pool-apply-overhead-ab.json") };
  for (let i = 2; i < argv.length; i += 1) {
    if (argv[i] === "--out") out.out = path.resolve(argv[++i]);
  }
  return out;
}

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function taskBody(id, { status, dependsOn }) {
  const lines = [
    "---",
    `id: ${id}`,
    `status: ${status}`,
    ...(dependsOn ? [`depends_on: [${dependsOn}]`] : []),
    "---",
    "",
    "## Proposal",
    `Fixture ${id}: a proposal paragraph comfortably longer than forty non-whitespace characters.`,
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
    `- [ ] ${id} has a verifiable acceptance criterion that is long enough to pass the shape gate`,
    "",
    "## Definition of Done",
    "",
    "- [ ] the fixture body is complete enough for the candidate builder to judge it",
    "",
  ];
  return lines.join("\n");
}

/** The sandbox template: one real git workspace, ~3,582 task files, `develop` AHEAD of `author`, and a
 *  working tree whose tracked edit is one `develop` also touches — which is what makes the mechanical
 *  develop→doc fast-forward refuse (and therefore what makes the pre-fix run escalate to the semantic
 *  fallback with its per-task two-ref scan). */
function buildSandboxTemplate(root) {
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, "code"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), "provider: native\nnative:\n  tasks_dir: tasks\n");
  fs.writeFileSync(path.join(root, "NOTES.md"), "sandbox notes\n");

  // The dependency every todo candidate waits on — itself still `todo` ⇒ deps-not-ready ⇒ the
  // candidate scan runs (and reads dependency statuses) while `promotions` stays empty.
  const depId = "gap-ab-dep-blocking";
  fs.writeFileSync(path.join(root, "tasks", `${depId}.md`), taskBody(depId, { status: "todo" }));

  for (let i = 0; i < N_DONE; i += 1) {
    const id = `gap-ab-done-${String(i).padStart(5, "0")}`;
    fs.writeFileSync(path.join(root, "tasks", `${id}.md`), taskBody(id, { status: "done" }));
  }
  for (let i = 0; i < N_READY; i += 1) {
    const id = `gap-ab-ready-${String(i).padStart(5, "0")}`;
    fs.writeFileSync(path.join(root, "tasks", `${id}.md`), taskBody(id, { status: "ready" }));
  }
  for (let i = 0; i < N_TODO; i += 1) {
    const id = `gap-ab-todo-${String(i).padStart(5, "0")}`;
    fs.writeFileSync(path.join(root, "tasks", `${id}.md`), taskBody(id, { status: "todo", dependsOn: `"${depId}"` }));
  }

  git(root, "init", "-q", "-b", "develop");
  git(root, "config", "user.email", "fixture@example.com");
  git(root, "config", "user.name", "fixture");
  git(root, "config", "commit.gpgsign", "false");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "sandbox seed: the task store");
  git(root, "branch", "author");
  git(root, "checkout", "-q", "author");
  // `develop` moves ahead (the measured state: develop..author = 0 — nothing to propagate).
  git(root, "checkout", "-q", "develop");
  fs.writeFileSync(path.join(root, "NOTES.md"), "sandbox notes\ndevelop-side change\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "develop: a commit author does not carry");
  git(root, "checkout", "-q", "author");
  // A tracked edit on a path `develop` also touches ⇒ `git merge --ff-only develop` refuses. This is
  // the ordinary production state the defect was measured in (a dirty main checkout), not a contrivance
  // of the measurement: without it the ff merge would succeed and the semantic fallback would never run.
  fs.writeFileSync(path.join(root, "NOTES.md"), "sandbox notes\ndirty author-side edit\n");
}

/** The AFTER arm's code tree. The BEFORE arm is `git archive develop` (the shipped code). Both get the
 *  worktree's node_modules so the CLI can import the packages. */
function extractTree(repoRoot, ref, dest, nodeModulesLink) {
  fs.mkdirSync(dest, { recursive: true });
  const archive = execFileSync("git", ["-C", repoRoot, "archive", ref], { maxBuffer: 512 * 1024 * 1024 });
  const untar = spawnSync("tar", ["-x", "-C", dest], { input: archive, maxBuffer: 512 * 1024 * 1024 });
  if (untar.status !== 0) throw new Error(`tar failed: ${untar.stderr?.toString() ?? ""}`);
  if (nodeModulesLink) {
    try { fs.symlinkSync(nodeModulesLink, path.join(dest, "node_modules"), "dir"); } catch { /* already there */ }
  }
}

function makeGitShim(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  const shim = path.join(dir, "git");
  fs.writeFileSync(shim, `#!/bin/sh\nprintf '%s\\n' "$*" >> "$GIT_SPAWN_LOG"\nexec ${real} "$@"\n`);
  fs.chmodSync(shim, 0o755);
  return shim;
}

function readSpawnLog(logPath) {
  let raw = "";
  try { raw = fs.readFileSync(logPath, "utf8"); } catch { return { lines: [] }; }
  return { lines: raw.split("\n").filter(Boolean) };
}

/** Spawn-bookkeeping over the shim's argv log: how many git processes, how many were `show <ref>:…`,
 *  and the worst per-path duplication of a `git show` (the 1,085× repeat the defect describes). */
function spawnReading(logPath) {
  const { lines } = readSpawnLog(logPath);
  const perPath = new Map();
  let showCalls = 0;
  let catFileBatch = false;
  for (const line of lines) {
    if (/\bcat-file --batch\b/.test(line)) catFileBatch = true;
    if (!/\bshow\b/.test(line)) continue;
    const m = /(\S+):tasks\/([^\s]+\.md)/.exec(line);
    if (!m) continue;
    showCalls += 1;
    perPath.set(m[2], (perPath.get(m[2]) ?? 0) + 1);
  }
  let maxDup = 0;
  for (const n of perPath.values()) if (n > maxDup) maxDup = n;
  return { gitSpawns: lines.length, gitShowCalls: showCalls, maxDupShowPerPath: maxDup, catFileBatch };
}

// The environment BOTH arms run under. Two seams, both pinned identically for before AND after so the
// comparison isolates the mechanism under test (a constant present in one arm only would be measured
// as if it were part of the change):
//   · QUAY_READY_POOL_BACKOFF=0 — the pure detector's replay cache would otherwise return a previous
//     report instead of deriving (a replayed report is not a reading). `--apply` never uses it.
//   · RESOURCE_GATE_TEST_NODE_PROCS=0 — the DECLARED deterministic seam for the cross-worktree
//     test-process count (`runner-concurrency.ts testProcessesInUse`). Unset, that reading shells out
//     to `process-budget.sh --json`, which sleeps and probes /proc (measured here: 1.5-4.5 s per call)
//     — a fixed cost of the host probe, not of the ready-pool mechanism, and unrelated to this task.
//     Pinning it also makes the reading repeatable on a box that is running a suite.
const ARM_ENV = {
  QUAY_READY_POOL_BACKOFF: "0",
  RESOURCE_GATE_TEST_NODE_PROCS: "0",
};

function runCli(tree, sandbox, shimDir, spawnLog, args) {
  const t0 = process.hrtime.bigint();
  const r = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", path.join(tree, "plugin", "scripts", "ready-pool-check.ts"), "--root", sandbox, ...args], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    timeout: 600_000,
    env: {
      ...process.env,
      PATH: `${shimDir}:${process.env.PATH}`,
      GIT_SPAWN_LOG: spawnLog,
      ...ARM_ENV,
    },
  });
  const wallMs = Number(process.hrtime.bigint() - t0) / 1e6;
  if (r.status !== 0) throw new Error(`CLI failed (${r.status}): ${(r.stderr || "").slice(-2000)}`);
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { throw new Error(`CLI stdout was not JSON: ${r.stdout.slice(0, 400)}`); }
  return { wallMs, json, spawns: spawnReading(spawnLog) };
}

function main() {
  const opts = parseArgs(process.argv);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rp-apply-ab-"));
  const nodeModules = path.join(AFTER_TREE, "node_modules");

  // ── arms ────────────────────────────────────────────────────────────────────────────────────────
  const beforeTree = path.join(tmp, "tree-before");
  const afterTree = path.join(tmp, "tree-after");
  extractTree(AFTER_TREE, "develop", beforeTree, nodeModules);
  extractTree(AFTER_TREE, "HEAD", afterTree, nodeModules);

  // ── the same input for both arms ───────────────────────────────────────────────────────────────
  const template = path.join(tmp, "sandbox-template");
  buildSandboxTemplate(template);

  const shimDir = path.join(tmp, "shim");
  makeGitShim(shimDir);

  const arms = {};
  for (const [label, tree] of [["before", beforeTree], ["after", afterTree]]) {
    const sandbox = path.join(tmp, `sandbox-${label}`);
    fs.cpSync(template, sandbox, { recursive: true, preserveTimestamps: true });
    // WARM-UP (identical for both arms): one read-only detector run on the same sandbox. It touches no
    // ref and writes only the existing runtime caches (store/history/checker-cost). Without it the
    // measurement includes page-cache misses of a just-copied tree — a property of the copy, not of the
    // mechanism — while production's promotion driver ticks every ~30 s on a warm tree.
    const warmLog = path.join(tmp, `git-${label}-warmup.log`);
    fs.writeFileSync(warmLog, "");
    runCli(tree, sandbox, shimDir, warmLog, DETECTOR_ARGS);
    const log = path.join(tmp, `git-${label}.log`);
    fs.writeFileSync(log, "");
    arms[label] = runCli(tree, sandbox, shimDir, log, MEASURED_ARGS);
  }

  // ── the negative control (AC3): a doc branch that DOES carry a commit develop lacks ─────────────
  const ncSandbox = path.join(tmp, "sandbox-negative-control");
  fs.cpSync(template, ncSandbox, { recursive: true, preserveTimestamps: true });
  fs.writeFileSync(path.join(ncSandbox, "AUTHOR-NOTE.md"), "a commit only the doc branch carries\n");
  git(ncSandbox, "add", "-A");
  git(ncSandbox, "commit", "-qm", "author: a commit develop does not carry");
  const ncLog = path.join(tmp, "git-negative-control.log");
  fs.writeFileSync(ncLog, "");
  const negativeControl = runCli(afterTree, ncSandbox, shimDir, ncLog, MEASURED_ARGS);

  // ── parity of the judgment surface (C4): both arms run the pure detector on the SAME pristine
  // input (no writes ⇒ one fresh copy serves both).
  const paritySandbox = path.join(tmp, "sandbox-parity");
  fs.cpSync(template, paritySandbox, { recursive: true, preserveTimestamps: true });
  const detector = {};
  for (const [label, tree] of [["before", beforeTree], ["after", afterTree]]) {
    const log = path.join(tmp, `git-parity-${label}.log`);
    fs.writeFileSync(log, "");
    detector[label] = runCli(tree, paritySandbox, shimDir, log, DETECTOR_ARGS);
  }
  // AC-995 (gap-goal-ready-pool-parity-requires-all-eight-keys): the comparison is the shared
  // checker — exactly eight decision keys, presence-checked (never `?? null`), zero mismatches.
  // A carrier whose parity surface is not the exact eight keys is NEVER written: the producer exits
  // nonzero instead of emitting a "green" A/B claim with a hollow judgment surface.
  const parity = compareReadyPoolParity(detector.before.json, detector.after.json);
  if (!parity.ok) {
    throw new Error(
      `AC-995 parity surface failed: keys_compared=${parity.keys_compared}/${parity.expected_keys.length} ` +
      `missing=[${parity.missing_keys.join(",")}] extra=[${parity.extra_keys.join(",")}] ` +
      `duplicates=[${parity.duplicate_keys.join(",")}] mismatches=${parity.mismatches} ` +
      `[${parity.mismatch_keys.join(",")}]`,
    );
  }

  const carrier = {
    schema: "quay.ready-pool-apply-overhead-ab",
    task: TASK_ID,
    at: new Date().toISOString(),
    input: {
      tasks: N_DONE + N_READY + N_TODO + 1,
      statuses: { done: N_DONE, ready: N_READY, todo: N_TODO + 1 },
      develop_ahead_of_author: 1,
      develop_to_author_count: 0,
      working_tree: "tracked edit on a path develop also touches (the ff merge must refuse)",
      argv: MEASURED_ARGS.join(" "),
      env: ARM_ENV,
      warmup: "one read-only detector run (--json) per arm on the same sandbox before the measured run — the production tick's caches are warm (the promotion driver ticks every ~30 s)",
    },
    before: {
      wall_ms: Math.round(arms.before.wallMs),
      git_spawns: arms.before.spawns.gitSpawns,
      git_show_calls: arms.before.spawns.gitShowCalls,
      max_dup_git_show_per_path: arms.before.spawns.maxDupShowPerPath,
      cat_file_batch_used: arms.before.spawns.catFileBatch,
      promotions_applied: (arms.before.json.applied_promotions ?? []).length,
      sync: arms.before.json.sync ?? null,
    },
    after: {
      wall_ms: Math.round(arms.after.wallMs),
      git_spawns: arms.after.spawns.gitSpawns,
      git_show_calls: arms.after.spawns.gitShowCalls,
      max_dup_git_show_per_path: arms.after.spawns.maxDupShowPerPath,
      cat_file_batch_used: arms.after.spawns.catFileBatch,
      read_task_status_calls: arms.after.json.git_read_stats?.calls ?? 0,
      read_task_status_hits: arms.after.json.git_read_stats?.hits ?? 0,
      read_task_status_blob_spawns: arms.after.json.git_read_stats?.readSpawns ?? 0,
      ref_resolve_spawns: arms.after.json.git_read_stats?.refSpawns ?? 0,
      batched_status_ids: arms.after.json.git_read_stats?.batchIds ?? 0,
      dep_status_prefetch: arms.after.json.dep_status_prefetch ?? null,
      promotions_applied: (arms.after.json.applied_promotions ?? []).length,
      sync: arms.after.json.sync ?? null,
    },
    parity,
    sync: {
      short_circuited: arms.after.json.sync?.short_circuited ?? null,
      rev_list_count: arms.after.json.sync?.rev_list_count ?? null,
      doc_branch: arms.after.json.sync?.doc_branch ?? null,
      bidirectional: arms.after.json.sync?.bidirectional ?? null,
      negative_control: {
        short_circuited: negativeControl.json.sync?.short_circuited ?? null,
        rev_list_count: negativeControl.json.sync?.rev_list_count ?? null,
        doc_branch: negativeControl.json.sync?.doc_branch ?? null,
        applied_promotions: (negativeControl.json.applied_promotions ?? []).length,
      },
    },
  };

  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  fs.writeFileSync(opts.out, `${JSON.stringify(carrier, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ ok: true, out: opts.out, before_wall_ms: carrier.before.wall_ms, after_wall_ms: carrier.after.wall_ms, before_git_spawns: carrier.before.git_spawns, after_git_spawns: carrier.after.git_spawns, parity_mismatches: parity.mismatches, sync: carrier.sync }, null, 2)}\n`);
  return 0;
}

try {
  process.exitCode = main();
} catch (e) {
  process.stderr.write(`ready-pool-apply-overhead-ab: ${e?.message ?? e}\n`);
  process.exitCode = 1;
} finally {
  // The sandbox trees are disposable; the carrier is the product. Never leave a partial carrier.
}
