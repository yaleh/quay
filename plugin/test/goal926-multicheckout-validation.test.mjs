// @test-group engine
// GOAL-926 · AC-1040 carrier — `plugin/test/goal926-multicheckout-validation.test.mjs`.
//   goal: GOAL-926 · AC-1040 (status: draft) ·
//   criterion (verbatim from goals/AC-1040-*.md): `node --test plugin/test/goal926-multicheckout-validation.test.mjs`
//   AC-1040 expect: "PASS only when a reproducible harness uses two isolated checkouts and one
//   disposable shared bare remote to exercise actual Worker Driver dispatch, overlapping and disjoint
//   Touches, renewal/recovery, stale-generation rejection, fan-in, and shadow no-second-Claim behavior;
//   it must have negative controls and never contact a configured production remote."
//
// ── WHAT THIS FILE MEASURES ──────────────────────────────────────────────────────────────────────
// A WORLD is built per test, entirely under `fs.mkdtempSync(os.tmpdir())`:
//   · ONE disposable shared bare remote (`<base>/shared.git`) — the fixture project's origin AND the
//     claim ledger remote at the same time, so "two checkouts of the same project" and "one shared
//     claim state" are the same object;
//   · TWO isolated checkouts (`<base>/checkout-a`, `<base>/checkout-b`) cloned from that bare;
//   · a throwaway `seed` checkout used only to publish the fixture's first commit (never asserted on).
// Nothing outside that base is written. The harness never resolves, fetches from, or pushes to a
// remote it did not create — see the pre-flight refusal + `checkIsolatedRemote()` below.
//
// THE BEHAVIOURS THE EXPECT NAMES, AND WHERE EACH IS EXERCISED (all through PRODUCTION code):
//   1. actual Worker Driver dispatch   — the real `plugin/scripts/worker-driver.ts` process
//                                        (`--task … --worker-cmd-exact …`); "did a child start?" is
//                                        read from a SENTINEL ON DISK written by the child itself,
//                                        never from the driver's own flag.
//   2. overlapping Touches / disjoint  — the PRODUCTION shared-remote admission boundary
//                                        (`plugin/scripts/claim-task.sh … --check-touches` against
//                                        the world's bare): checkout B's live claim on an overlapping
//                                        task refuses checkout A's overlapping candidate BEFORE any
//                                        ledger CAS (`cost.casAttempts === 0`, no marker pushed), and
//                                        the disjoint candidate is ADMITTED with a real ledger CAS
//                                        (`casAttempts === 1`, marker pushed) — so the refusal is not
//                                        a constant.
//   3. renewal / recovery              — recovery is exercised end-to-end with the production CLI: a
//                                        fresh claim is NOT reclaimable (expiry required), then the
//                                        peer reclaims after expiry (generation 1 → 2). RENEWAL has no
//                                        seam in this tree at all — that is the ONE named skip, with
//                                        its cause (AC-1040/5).
//   4. stale-generation rejection      — the superseded owner presents its own (generation 1)
//                                        identity to `--release` after the canonical generation is 2;
//                                        production refuses `stale-owner`, the marker is untouched and
//                                        the canonical ledger is byte-identical.
//   5. fan-in                          — the fan-in's held-lock LANDING (`ffMerge`, the module
//                                        `runMechanicalFanIn` imports and calls) runs for real from
//                                        the recovering checkout; the landed commit is pushed to the
//                                        shared bare and read back from the OTHER checkout.
//                                        ⚠️ HONEST BOUNDARY: the 无锁段 around it (scoped gate, full
//                                        suite, typecheck) is NOT re-run here — the fixture project has
//                                        no suite; running the whole orchestration over a real project
//                                        is AC-1041's scope, not this harness's.
//   6. shadow no-second-Claim          — the production read-only decision machine
//                                        (`decodeLedger` → `splitLedgerByLiveness` → `snapshotRevision`
//                                        → `decideSnapshotOnly`, which calls the production
//                                        `decideClaim`) takes BOTH values over the live ledger
//                                        (`touches-overlap` for the overlapping candidate,
//                                        `claimable` for the disjoint one); the driver still spawns;
//                                        the canonical ledger ref + marker set on the bare are
//                                        byte-identical before/after (no write, no second Claim).
//
// ── THE BOUNDARY THIS TREE CARRIES (stated, not papered over) ────────────────────────────────────
// This carrier is evaluated on the develop-rooted tree, which does NOT yet consume Claim identity in
// the Worker Driver spawn path or in the fan-in landing. The inventory arm in AC-1040/2 takes that
// reading over the PRODUCTION SOURCE (comments/strings stripped by `codeOnlyText`, hard rule 2) with
// a POSITIVE CONTROL on the same text, and lists exactly the seams this harness therefore exercises
// at the protocol surface instead of through the driver:
//   · spawn admission with Touches is enforced by the claim admission boundary (claim-task.sh), not
//     by `worker-driver.ts`; the driver dispatch is measured separately (1 child really starts).
//   · `ffMerge` lands the current attempt's branch; there is no claim-generation fence in the landing
//     surface on this tree (the stale-generation negative control is measured on `--release`).
// ⛔ Green here certifies the MULTI-CHECKOUT FLOW those production surfaces really perform, not that
// the goal branch's driver-consumes-Claim wiring exists on this tree.
//
// NEGATIVE CONTROLS (three independent injections + one refusal; each makes this file exit 1, and the
// first stderr line produced at the point of detection names the arm — an arm that cannot redden a
// file is not being measured):
//   QUAY_MULTICHECKOUT_NEGATIVE_ARM=allow-overlap
//       the overlapping candidate is claimed anyway (the harness omits the production
//       `--check-touches` gate for that one invocation) ⇒ AC-1040/2's "the overlapping candidate is
//       not admitted" goes red.
//   QUAY_MULTICHECKOUT_NEGATIVE_ARM=stale-generation-releases
//       the superseded owner's release is applied by presenting the CURRENT identity (the exact write
//       a missing identity check would allow) ⇒ AC-1040/3's "the stale generation must not release"
//       goes red.
//   QUAY_MULTICHECKOUT_NEGATIVE_ARM=shadow-second-claim
//       the observation path performs a real second Claim after the shadow decisions ⇒ AC-1040/4's
//       "the canonical ledger is byte-identical" goes red.
//   QUAY_MULTICHECKOUT_CLAIM_REMOTE=<a path or URL the harness did not create>
//       the harness REFUSES TO RUN (pre-flight, exit 1) and never contacts it. The refusal is a
//       path/URL judgment only: the world's own bare is the sole accepted remote, and every spawned
//       child gets `QUAY_CLAIM_REMOTE=<that bare>` set explicitly (the ambient value is deleted, so an
//       operator's production value can never be inherited by a child).
// An UNKNOWN arm value refuses to run rather than passing green (硬规则 3b: "did not understand the
// input" must not share an output with "measured and fine").
//
// ISOLATION IS MEASURED, NOT PROMISED: every git call this file makes goes through one guard. A call
// whose cwd is outside the isolated roots is recorded; a WRITE verb there is refused outright. The
// final test prints the counters and asserts that the only refused attempt is the positive control's
// (so the zero is a measurement — the counter demonstrably moves when a write is attempted).
//
// Run:
//   node --test plugin/test/goal926-multicheckout-validation.test.mjs
//   QUAY_MULTICHECKOUT_NEGATIVE_ARM=allow-overlap node --test …                 (RED)
//   QUAY_MULTICHECKOUT_NEGATIVE_ARM=stale-generation-releases node --test …     (RED)
//   QUAY_MULTICHECKOUT_NEGATIVE_ARM=shadow-second-claim node --test …           (RED)
//   QUAY_MULTICHECKOUT_CLAIM_REMOTE=/some/other/remote node --test …            (REFUSES, exit 1)

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// ⚠️ The PRODUCTION modules are imported DYNAMICALLY, further down — after the pre-flight refusal.
// A static `import` here would be evaluated before any of this file's own code runs, and the type-
// stripping warning it emits would then precede (and bury) the refusal line an operator must read
// first. The refusal's first line is part of the contract, so the loading order is deliberate.

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const CLAIM_SH = path.join(REPO_ROOT, "plugin", "scripts", "claim-task.sh");
const DRIVER_SRC = path.join(REPO_ROOT, "plugin", "scripts", "worker-driver.ts");
const SCRIPTS_DIR = path.join(REPO_ROOT, "plugin", "scripts");
const TMP_ROOT = fs.realpathSync(os.tmpdir());

const ARM_ENV = "QUAY_MULTICHECKOUT_NEGATIVE_ARM";
const REMOTE_OVERRIDE_ENV = "QUAY_MULTICHECKOUT_CLAIM_REMOTE";
const ARM = (process.env[ARM_ENV] ?? "").trim();
const KNOWN_ARMS = ["allow-overlap", "stale-generation-releases", "shadow-second-claim"];
const ARM_ALLOW_OVERLAP = ARM === "allow-overlap";
const ARM_STALE_RELEASES = ARM === "stale-generation-releases";
const ARM_SHADOW_SECOND_CLAIM = ARM === "shadow-second-claim";
// When an arm is active, the assertion it is supposed to redden carries the arm's name in its OWN
// message — so the failure is attributable, not only the harness's stderr line.
const ARM_LABEL = ARM === "" ? "" : `MULTICHECKOUT NEGATIVE ARM ${ARM}: `;

// ── the harness's own knobs must not fail open ────────────────────────────────────────────────────
function refuseToRun(message) {
  process.stderr.write(`MULTICHECKOUT-REFUSED: ${message}\n`);
  process.exit(1);
}

if (ARM !== "" && !KNOWN_ARMS.includes(ARM)) {
  refuseToRun(
    `${ARM_ENV}='${ARM}' is not one of ${KNOWN_ARMS.join("|")} — an arm name this file does not ` +
      "understand must not run as if it were the default (green)",
  );
}

/**
 * The refusal judgment for "is this claim remote one the harness may use?".
 * A harness that CAN be pointed at a production-shaped remote is not isolated, so this refuses
 * anything it did not create — and it refuses WITHOUT running git against it.
 *
 * @returns {string|null} a refusal sentence, or null when the remote is inside `allowedBase`.
 */
function checkIsolatedRemote(remote, { allowedBase = null } = {}) {
  const text = String(remote ?? "").trim();
  if (text === "") return "the claim remote is empty";
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) || text.startsWith("git@")) {
    return `the claim remote '${text}' is a network URL — a harness that can reach a production remote is not isolated`;
  }
  if (!path.isAbsolute(text)) return `the claim remote '${text}' is not an absolute path`;
  if (allowedBase === null) {
    return `the claim remote '${text}' was supplied from outside this harness — it accepts only a bare remote it created itself`;
  }
  const real = path.resolve(text);
  const base = fs.realpathSync(allowedBase);
  if (!(real === base || real.startsWith(base + path.sep))) {
    return `the claim remote '${text}' is outside the harness's isolated root ${base} (production-shaped)`;
  }
  return null;
}

// THE PRE-FLIGHT REFUSAL. An operator (or a wrapper) can point this harness at a claim remote; if that
// remote is not one this file creates under its own mkdtemp, the harness REFUSES TO RUN. The refusal
// is a path/URL judgment — no git command is issued against the named remote, so "refused" can never
// mean "connected to and rejected".
const overrideRemote = (process.env[REMOTE_OVERRIDE_ENV] ?? "").trim();
if (overrideRemote !== "") {
  const refusal = checkIsolatedRemote(overrideRemote);
  refuseToRun(
    `${REMOTE_OVERRIDE_ENV}='${overrideRemote}' — ${refusal ?? "the harness accepts only a bare remote it creates itself"} ` +
      `(refusing to run; nothing was sent to it: run without ${REMOTE_OVERRIDE_ENV} and the harness builds its own remote under ${TMP_ROOT})`,
  );
}

// ── the production modules (loaded AFTER the pre-flight, see the note above the constants) ────────
const { readOutcomeLines, rmSafe } = await import("./helpers/worker-driver-harness.mjs");
const {
  CLAIM_LEDGER_REF,
  decodeLedger,
  decideSnapshotOnly,
  snapshotRevision,
  splitLedgerByLiveness,
} = await import("../scripts/claim-task.ts");
const { codeOnlyText } = await import("../scripts/source-text-lib.ts");
const { ffMerge } = await import("../../packages/quay/src/fan-in/ff-merge.ts");

// ── the isolation guard: one gate for every git call this file makes ──────────────────────────────
// A CARRIER ARRAY (not a Set): every isolated root is pushed here and the `after()` hook drains it —
// the documented `_createdDirs` + after() pairing shape, so the leak pairing is structural rather
// than a name coincidence (plugin/test-isolation-check.ts / tmp-leak-pairing-check.ts).
const WORLD_BASES = [];
const guard = { outsideReads: [], outsideWriteAttempts: [] };

const READ_ONLY_GIT_VERBS = new Set([
  "rev-parse", "remote", "status", "show", "log", "rev-list", "for-each-ref",
  "ls-files", "ls-remote", "cat-file", "symbolic-ref", "merge-base", "branch",
]);
const READ_ONLY_CONFIG_FLAGS = ["--get", "--get-all", "--get-regexp", "--list", "-l", "--show-origin", "--show-scope"];

function isReadOnlyGitCall(argv) {
  const verb = argv[0];
  if (verb === "config") return argv.some((a) => READ_ONLY_CONFIG_FLAGS.includes(a));
  if (verb === "branch") return argv.length === 1 || argv.includes("--show-current") || argv.includes("--list");
  return READ_ONLY_GIT_VERBS.has(verb);
}

function underIsolatedRoot(candidate) {
  const abs = path.resolve(candidate);
  for (const dir of WORLD_BASES) if (abs === dir || abs.startsWith(dir + path.sep)) return true;
  return false;
}

function guardGitCall(cwd, argv, tag = null) {
  if (underIsolatedRoot(cwd)) return null;
  const call = { cwd, argv: argv.join(" "), tag };
  if (isReadOnlyGitCall(argv)) {
    guard.outsideReads.push(call);
    return null;
  }
  guard.outsideWriteAttempts.push(call);
  return `MULTICHECKOUT GUARD: refused a git WRITE outside the isolated roots — git -C ${cwd} ${call.argv}${tag ? ` (${tag})` : ""}`;
}

function git(cwd, ...argv) {
  const refusal = guardGitCall(cwd, argv);
  if (refusal) throw new Error(refusal);
  const r = spawnSync("git", ["-C", cwd, ...argv], { encoding: "utf8" });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

function gitOk(cwd, ...argv) {
  const r = git(cwd, ...argv);
  if (r.status !== 0) throw new Error(`git -C ${cwd} ${argv.join(" ")} failed (${r.status}): ${(r.stderr || r.stdout).trim()}`);
  return r.stdout.trim();
}

// ── world construction (hermetic: everything under ONE mkdtemp) ───────────────────────────────────
function put(root, rel, text) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text, "utf8");
}

function taskFile({ id, status = "ready", touches }) {
  return [
    "---",
    `id: ${id}`,
    `title: ${id} fixture`,
    `status: ${status}`,
    "labels: []",
    "---",
    "## Proposal",
    "fixture task for the isolated multi-checkout harness",
    "## Touches",
    ...touches.map((t) => `- ${t}`),
    "",
  ].join("\n");
}

/**
 * ONE world = one disposable bare remote + two isolated checkouts of the same fixture project.
 * `.quay/` is gitignored (the driver's own runtime state and the workspace config live there, exactly
 * as in the real project), so the driver's clean-tree observation sees a normal repo.
 */
function makeWorld(tag, { tasks }) {
  const base = fs.mkdtempSync(path.join(TMP_ROOT, `quay-multicheckout-${tag}-`));
  WORLD_BASES.push(base);
  const bare = path.join(base, "shared.git");
  const seed = path.join(base, "seed");
  const checkoutA = path.join(base, "checkout-a");
  const checkoutB = path.join(base, "checkout-b");

  gitOk(base, "init", "-q", "--bare", bare);
  // A positive control for the refusal judgment: the world's OWN bare must be accepted, otherwise a
  // guard that always refuses would look identical to a guard that works.
  assert.equal(checkIsolatedRemote(bare, { allowedBase: base }), null, "the world's own bare must be accepted");

  fs.mkdirSync(seed, { recursive: true });
  gitOk(seed, "init", "-q", "-b", "develop");
  gitOk(seed, "config", "user.name", "multicheckout");
  gitOk(seed, "config", "user.email", "multicheckout@example.com");
  put(seed, ".gitignore", ".quay/\n");
  put(seed, "scripts/test.sh", "#!/usr/bin/env bash\nexit 0\n");
  put(seed, "docs/base.md", "fixture base\n");
  for (const t of tasks) put(seed, `tasks/${t.id}.md`, taskFile(t));
  gitOk(seed, "add", "-A");
  gitOk(seed, "commit", "-q", "-m", "fixture project");
  gitOk(seed, "remote", "add", "origin", bare);
  gitOk(seed, "push", "-q", "origin", "develop");
  gitOk(bare, "symbolic-ref", "HEAD", "refs/heads/develop");

  for (const clone of [checkoutA, checkoutB]) {
    gitOk(base, "clone", "-q", bare, clone);
    gitOk(clone, "config", "user.name", path.basename(clone));
    gitOk(clone, "config", "user.email", `${path.basename(clone)}@example.com`);
  }
  return { tag, base, bare, seed, a: checkoutA, b: checkoutB, scratch: (name) => path.join(base, name) };
}

function toplevelOf(repo) {
  return gitOk(repo, "rev-parse", "--show-toplevel");
}

/** Every URL/remote a repo knows. Read through the guard (the project's own remotes are OUTSIDE). */
function remotesOf(repo) {
  return git(repo, "remote", "-v").stdout
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.split(/\s+/).slice(0, 2).join(" "));
}

/** The production remotes this workspace knows: the project's own git remotes + the ambient claim
 *  remote, if the operator has one set. Read-only; nothing is contacted. */
function productionRemoteSet() {
  const urls = new Set(git(REPO_ROOT, "remote", "-v").stdout.split("\n").map((l) => l.split(/\s+/)[1]).filter(Boolean));
  const ambientClaim = (process.env.QUAY_CLAIM_REMOTE ?? "").trim();
  if (ambientClaim !== "") urls.add(ambientClaim);
  return [...urls];
}

/** A child env that can NEVER inherit the operator's production claim remote, or this file's own
 *  test-only knobs. Every spawned process in this harness goes through here. */
function childEnv(world, extra = {}) {
  const env = { ...process.env };
  delete env[REMOTE_OVERRIDE_ENV];
  delete env.QUAY_CLAIM_LANDING_NEGATIVE_ARM;
  delete env[ARM_ENV];
  env.QUAY_CLAIM_REMOTE = world.bare; // explicit: the fixture bare, never an inherited value
  return { ...env, ...extra };
}

function runDriver(world, repo, args, extraEnv = {}) {
  const r = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", DRIVER_SRC, "--root", repo, ...args],
    { encoding: "utf8", env: childEnv(world, extraEnv), timeout: 240_000 },
  );
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

/** The worker argv: a real child whose ONLY effect is appending one line to a sentinel file. The
 *  reading "did a child process start?" is therefore the file's line count, not a driver flag. */
function sentinelWorkerCmd(sentinelFile) {
  return [process.execPath, "-e", `require('fs').appendFileSync(${JSON.stringify(sentinelFile)},'spawn\\n')`].join(" ");
}

function sentinelCount(file) {
  if (!fs.existsSync(file)) return 0;
  return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).length;
}

/** One `claim-task.sh` invocation against the world's shared bare, with `--json`. */
function claimCli(world, repo, args) {
  const r = spawnSync("bash", [CLAIM_SH, ...args, "--root", repo, "--remote", world.bare, "--json"], {
    encoding: "utf8",
    env: childEnv(world),
  });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
  const jsonLine = out.split("\n").filter((l) => l.trim().startsWith("{")).pop() ?? null;
  let report = null;
  if (jsonLine) {
    try {
      report = JSON.parse(jsonLine);
    } catch {
      report = null;
    }
  }
  return { status: r.status, out, report };
}

function ownerRecordPath(repo, task) {
  const commonDir = gitOk(repo, "rev-parse", "--path-format=absolute", "--git-common-dir");
  return path.join(commonDir, "quay-claim-owner", `${task}.json`);
}

function readOwnerRecord(repo, task) {
  const file = ownerRecordPath(repo, task);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function worktreeAdd(repo, wtPath, task) {
  gitOk(repo, "worktree", "add", "-q", wtPath, "-b", `task/${task}`);
  return wtPath;
}

function statusAt(repo, ref, task) {
  const r = git(repo, "show", `${ref}:tasks/${task}.md`);
  if (r.status !== 0) return null;
  const m = /^status:\s*(\S+)\s*$/m.exec(r.stdout);
  return m ? m[1] : null;
}

/** The canonical ledger document + marker inventory as the bare currently holds them. */
function ledgerState(world) {
  const exists = git(world.bare, "rev-parse", "--verify", "--quiet", CLAIM_LEDGER_REF);
  const ref = exists.status === 0 ? exists.stdout.trim() : null;
  const text = ref === null ? null : gitOk(world.bare, "show", `${CLAIM_LEDGER_REF}:ledger.json`);
  const markers = gitOk(world.bare, "for-each-ref", "--format=%(refname)", "refs/heads/task/")
    .split("\n")
    .filter(Boolean)
    .sort();
  return { ref, text, markers };
}

/**
 * The fan-in's held-lock landing (`ffMerge` — the module `runMechanicalFanIn` imports and calls). The
 * suite certificate it requires is the fixture's: the implementation commit is the suite head (so the
 * certified delta is empty), and the lock is the production fan-in merge lock.
 */
async function runFanInLanding(world, { root, worktree, suiteTip, task, tag }) {
  const stamp = randomUUID();
  const suiteCapture = world.scratch(`suite-${tag}-${stamp}.env`);
  fs.writeFileSync(suiteCapture, `full_suite_ran=true\nsuite_exit=0\nsuite_head=${suiteTip}\n`, "utf8");
  return ffMerge({
    task,
    root,
    mergeTarget: "develop",
    runId: `mc-${tag}-${stamp}`,
    attemptKey: `mc-${tag}-${stamp}`,
    worktree,
    suiteCapture,
    suiteState: world.scratch(`suite-state-${tag}-${stamp}.json`),
    lockWaitSecs: 20,
    token: `tok-${stamp}`,
    scriptsDir: SCRIPTS_DIR,
  });
}

after(() => {
  for (const dir of WORLD_BASES) rmSafe(dir);
});

// ══ AC-1040/1 — the world is two isolated checkouts + one disposable shared bare, all in mkdtemp ══

test("AC-1040/1 — 两个隔离 checkout + 一个一次性 shared bare remote：全在 mkdtemp 下、互不相同、无一是生产 remote", (t) => {
  const w = makeWorld("isolation", { tasks: [{ id: "iso-task", touches: ["docs/iso.md"] }] });
  const topA = toplevelOf(w.a);
  const topB = toplevelOf(w.b);
  const bareReal = fs.realpathSync(w.bare);

  assert.notEqual(topA, topB, "the two checkouts must be different working trees");
  assert.notEqual(topA, bareReal, "a checkout must not be the bare remote");
  assert.notEqual(topB, bareReal, "a checkout must not be the bare remote");

  for (const [name, p] of [["checkout-a", topA], ["checkout-b", topB], ["shared bare", bareReal]]) {
    const real = fs.realpathSync(p);
    assert.ok(real.startsWith(`${TMP_ROOT}${path.sep}`), `${name} (${real}) must live under the system temp root ${TMP_ROOT}`);
    assert.ok(!real.startsWith(`${fs.realpathSync(REPO_ROOT)}${path.sep}`), `${name} must not be inside the project checkout`);
  }

  // The ONLY remote either checkout knows is the disposable bare (a filesystem path under the base).
  for (const [name, repo] of [["checkout-a", w.a], ["checkout-b", w.b]]) {
    const remotes = git(repo, "remote", "-v").stdout.trim();
    assert.ok(remotes.length > 0, `${name} must have its origin configured`);
    for (const line of remotes.split("\n")) assert.ok(line.includes(bareReal), `${name}'s remote line '${line}' must point at the fixture bare`);
  }

  // No configured production remote appears anywhere in the fixture world.
  const production = productionRemoteSet();
  const fixtureRemoteText = [git(w.a, "remote", "-v").stdout, git(w.b, "remote", "-v").stdout, git(w.bare, "config", "--list").stdout].join("\n");
  for (const url of production) {
    assert.equal(fixtureRemoteText.includes(url), false, `the production remote ${url} must not appear in the fixture world`);
  }

  t.diagnostic(
    `AC-1040/isolation toplevelA=${topA} toplevelB=${topB} bare=${bareReal} ` +
      `allUnderTmp=${true} distinct=${topA !== topB} productionRemotes=${JSON.stringify(production)} ` +
      `fixtureRemotesA=${JSON.stringify(remotesOf(w.a))}`,
  );
});

// ══ AC-1040/2 — real Worker Driver dispatch + the production Touches admission boundary ═════════

test("AC-1040/2 — 真 Worker Driver 派发（子进程自己写的 sentinel 为证）+ 跨 checkout 的 Touches 准入：重叠被拒（零 CAS、无 marker）、不相交对照被准入（真 CAS、有 marker）", (t) => {
  const w = makeWorld("dispatch", {
    tasks: [
      { id: "task-a", touches: ["docs/shared.md"] }, // A's candidate, overlaps the peer's claim
      { id: "task-b", touches: ["docs/shared.md"] }, // the PEER task, claimed from checkout B
      { id: "task-c", touches: ["docs/disjoint.md"] }, // the disjoint control
      { id: "task-d", touches: ["docs/dispatch.md"] }, // the real Worker Driver dispatch
    ],
  });

  // The peer claim lives in the OTHER checkout's owner record and on the shared bare — nothing of it
  // is written in checkout A, so a refusal cannot come from local state.
  const peerClaim = claimCli(w, w.b, ["task-b", "--check-touches"]);
  assert.equal(peerClaim.status, 0, `the peer claim from checkout B must land: ${peerClaim.out}`);
  assert.equal(peerClaim.report?.admitted, true);
  assert.ok(gitOk(w.bare, "rev-parse", "--verify", "refs/heads/task/task-b").length > 0, "the peer marker is on the shared bare");
  assert.equal(fs.existsSync(path.join(w.a, "tasks", "task-b.md")), true, "the project (hence the peer task file) exists in checkout A too");

  const ledgerBefore = ledgerState(w);

  // ① the overlapping candidate — this is the arm the `allow-overlap` injection must redden. The
  //    NORMAL path asks the production boundary to check Touches; the ARM omits that gate (the exact
  //    defect "the overlap gate did not hold").
  const overlapClaim = claimCli(w, w.a, ARM_ALLOW_OVERLAP ? ["task-a"] : ["task-a", "--check-touches"]);
  if (ARM_ALLOW_OVERLAP) {
    process.stderr.write(
      `MULTICHECKOUT NEGATIVE ARM allow-overlap: the overlapping candidate task-a was ` +
        `${overlapClaim.status === 0 ? "ADMITTED onto the shared ledger" : "still refused"} although checkout B holds an ` +
        `overlapping claim — the overlap gate did not hold\n`,
    );
  }
  assert.equal(overlapClaim.status, 1, `${ARM_LABEL}the overlapping candidate must not be admitted`);
  assert.equal(overlapClaim.report?.admitted, false, "the overlap claim is not admitted");
  assert.equal(overlapClaim.report?.verdict, "touches-overlap", "the refusal must name the overlap");
  assert.match(String(overlapClaim.report?.reason), /task-b/, "the refusal names the PEER task the claim came from");
  assert.equal(overlapClaim.report?.cost?.casAttempts, 0, "a Touches refusal happens before any ledger write");
  assert.equal(overlapClaim.report?.marker, "skipped", "no marker is pushed for the refused candidate");
  assert.equal(git(w.bare, "rev-parse", "--verify", "--quiet", "refs/heads/task/task-a").status !== 0, true, "the overlapping candidate has no marker on the bare");
  const ledgerAfterOverlap = ledgerState(w);
  assert.equal(ledgerAfterOverlap.ref, ledgerBefore.ref, "the refusal wrote nothing to the canonical ledger");

  // ② the disjoint control — must be admitted by a real ledger CAS, so the refusal above is not a
  //    constant (a gate that refuses everything would pass ① and fail here).
  const disjointClaim = claimCli(w, w.a, ["task-c", "--check-touches"]);
  assert.equal(disjointClaim.status, 0, `the disjoint control must be admitted: ${disjointClaim.out}`);
  assert.equal(disjointClaim.report?.admitted, true);
  assert.equal(disjointClaim.report?.verdict, "admitted");
  assert.equal(disjointClaim.report?.cost?.casAttempts, 1, "the admission really CASed the shared ledger once");
  assert.equal(disjointClaim.report?.marker, "pushed");
  assert.ok(gitOk(w.bare, "rev-parse", "--verify", "refs/heads/task/task-c").length > 0, "the disjoint candidate's marker is on the bare");
  assert.notEqual(ledgerState(w).ref, ledgerBefore.ref, "the admitted candidate moved the canonical ledger");

  // ③ the REAL Worker Driver process really dispatches and really spawns a child (read from the
  //    child's own append, never from a driver flag).
  const sentinel = w.scratch("spawned.log");
  const workerCmd = sentinelWorkerCmd(sentinel);
  const run = runDriver(w, w.a, ["--task", "task-d", "--concurrency", "1", "--worker-cmd-exact", workerCmd, "--reason", "multicheckout dispatch"]);
  const outcome = readOutcomeLines(w.a).find((o) => o.task === "task-d");
  assert.ok(outcome, `a durable outcome must exist for task-d; driver stdout=${run.stdout.slice(-400)} stderr=${run.stderr.slice(-400)}`);
  assert.equal(outcome.final_state, "exited-not-landed", "the fixture worker does no implementation, so the driver records it as not landed");
  assert.ok(Number.isInteger(outcome.worker_pid), "the outcome names the child process the driver spawned");
  assert.equal(sentinelCount(sentinel), 1, "EXACTLY ONE child process really started for the dispatched task");
  assert.equal(run.status, 3, `the dispatch round exits 3 (exited-not-landed): ${run.stderr.slice(-300)}`);

  // ④ INVENTORY (honest boundary, with a POSITIVE CONTROL): on THIS tree the Worker Driver's spawn
  //    path does not consume Claim identity/Touches. The readings are taken over code only, so a
  //    comment or a string that merely mentions a claim seam cannot satisfy them (hard rule 2).
  const driverCode = codeOnlyText(fs.readFileSync(DRIVER_SRC, "utf8"));
  const fanInCode = codeOnlyText(fs.readFileSync(path.join(SCRIPTS_DIR, "worker-fan-in.ts"), "utf8"));
  const ffMergeCode = codeOnlyText(fs.readFileSync(path.join(REPO_ROOT, "packages", "quay", "src", "fan-in", "ff-merge.ts"), "utf8"));
  const claimSeamTokens = /spawn_admission|spawnAdmission|admissionToken|claimLanding|claimGeneration|claim-landing/;
  assert.equal(claimSeamTokens.test(driverCode), false, "the Worker Driver does not consume Claim identity in its spawn path on this tree");
  assert.equal(claimSeamTokens.test(fanInCode), false, "the fan-in does not consume Claim identity on this tree");
  assert.equal(claimSeamTokens.test(ffMergeCode), false, "the landing surface does not consume Claim identity on this tree");
  // the same predicate on the same text DOES move for tokens the file really contains — otherwise
  // the three zeroes above would be a predicate that can never fire.
  const positiveControl = /applyTaskFilters\(|runSelectorWorker\(|spawnAwareOnce|spawn\(/;
  assert.equal(positiveControl.test(driverCode), true, "the inventory predicate is alive: the driver code really contains its spawn/filter calls");
  assert.match(ffMergeCode, /ffMerge/, "the landing module's own code is readable by the same scan");

  // The claim-lane admissions above are the surface that DID enforce Touches here (the boundary this
  // tree carries); their readings are in ①/②.
  t.diagnostic(
    `AC-1040/dispatch overlap=${JSON.stringify({ task: "task-a", status: overlapClaim.status, verdict: overlapClaim.report?.verdict, casAttempts: overlapClaim.report?.cost?.casAttempts, reason: overlapClaim.report?.reason })} ` +
      `disjoint=${JSON.stringify({ task: "task-c", status: disjointClaim.status, verdict: disjointClaim.report?.verdict, casAttempts: disjointClaim.report?.cost?.casAttempts })} ` +
      `driver={task:"task-d", final:${JSON.stringify(outcome.final_state)}, workerPid:${outcome.worker_pid}, exit:${run.status}} childrenSpawned=${sentinelCount(sentinel)} ` +
      `inventory={driverConsumesClaimSeam:false, fanInConsumesClaimSeam:false, landingConsumesClaimSeam:false, positiveControl:true}`,
  );
});

// ══ AC-1040/3 — recovery, stale-generation rejection, and the fan-in landing ════════════════════

test("AC-1040/3 — 恢复（新鲜 claim 不可回收、过期后另一 checkout 回收 1→2）+ 旧 generation 不能 release（stale-owner、marker/ledger 不变）+ 当前代经真 fan-in ffMerge 落地并被他 checkout 看见", async (t) => {
  const TASK = "task-r";
  const w = makeWorld("recovery", { tasks: [{ id: TASK, touches: ["docs/feature.md"] }] });
  const { a: A, b: B } = w;

  // ── 1. a real (durable) claim from checkout A: owner record here, marker + ledger entry on the bare.
  const claimA = claimCli(w, A, [TASK, "--check-touches"]);
  assert.equal(claimA.status, 0, `the claim from checkout A must land: ${claimA.out}`);
  assert.equal(claimA.report?.generation, 1, "the first claim is generation 1");

  // ── 2. recovery REQUIRES expiry: the peer cannot take a fresh claim over.
  const freshReclaim = claimCli(w, B, ["--reclaim", TASK, "--stale-after", "6"]);
  assert.equal(freshReclaim.status, 1, `a fresh claim must NOT be reclaimed: ${freshReclaim.out}`);
  assert.match(freshReclaim.out, /not stale/, "the refusal must say the claim is not stale");

  // ── 3. the peer recovers the attempt after expiry: generation 1 → 2.
  const reclaim = claimCli(w, B, ["--reclaim", TASK, "--stale-after", "0"]);
  assert.equal(reclaim.status, 0, `the peer reclaim must land: ${reclaim.out}`);
  assert.equal(reclaim.report?.generation, 2, "the reclaim advances the generation");

  // ── 4. STALE-GENERATION REJECTION: the superseded owner still holds generation 1 and presents it
  //       to `--release`. The canonical entry is at generation 2. Production must refuse and touch
  //       nothing. The ARM substitutes the exact missing-check write: present the CURRENT identity.
  const ledgerBeforeRelease = ledgerState(w);
  const staleOwnerRecord = readOwnerRecord(A, TASK);
  assert.ok(staleOwnerRecord, "checkout A really holds the owner record its claim wrote");
  assert.equal(staleOwnerRecord.generation, 1, "checkout A's identity is the superseded generation 1");
  const staleRelease = ARM_STALE_RELEASES
    ? claimCli(w, B, ["--release", TASK, "--owner", String(reclaim.report?.owner), "--generation", String(reclaim.report?.generation)])
    : claimCli(w, A, ["--release", TASK]);
  if (ARM_STALE_RELEASES) {
    process.stderr.write(
      `MULTICHECKOUT NEGATIVE ARM stale-generation-releases: the superseded owner's release ` +
        `${staleRelease.status === 0 ? "REMOVED the replacement claim" : "was still refused"} although the canonical ledger ` +
        `is at generation 2 (release.status=${staleRelease.status}, verdict=${staleRelease.report?.verdict})\n`,
    );
  }
  assert.equal(staleRelease.status, 1, `${ARM_LABEL}a superseded generation must not release the replacement claim`);
  assert.equal(staleRelease.report?.verdict, "release-refused", "the release is refused with its own verdict");
  assert.equal(staleRelease.report?.staleOwner, true, "the refusal names stale-owner");
  assert.match(String(staleRelease.report?.reason), /generation 2/, "the refusal names the canonical generation");
  assert.equal(staleRelease.report?.markerUntouched, true, "the refusal left the marker untouched");
  assert.ok(gitOk(w.bare, "rev-parse", "--verify", "refs/heads/task/task-r").length > 0, "the replacement marker is still on the bare");
  const ledgerAfterRelease = ledgerState(w);
  assert.equal(ledgerAfterRelease.ref, ledgerBeforeRelease.ref, "the refused release did not move the canonical ledger");
  assert.deepEqual(ledgerAfterRelease.markers, ledgerBeforeRelease.markers, "the refused release did not change the marker set");

  // ── 5. the CURRENT generation completes recovery and lands through the fan-in's held-lock surface.
  const wtB = worktreeAdd(B, w.scratch("wt-b"), TASK);
  put(wtB, "docs/feature.md", "implementation completed by the recovering attempt (checkout B)\n");
  put(wtB, "tasks/task-r.md", taskFile({ id: TASK, status: "done", touches: ["docs/feature.md"] }));
  gitOk(wtB, "add", "-A");
  gitOk(wtB, "commit", "-q", "-m", "recovering attempt implementation (task done)");
  const landedTip = gitOk(wtB, "rev-parse", "HEAD");

  const developBefore = gitOk(B, "rev-parse", "develop");
  const landing = await runFanInLanding(w, { root: B, worktree: wtB, suiteTip: landedTip, task: TASK, tag: "current" });
  assert.equal(landing.code, 0, `the current attempt must land through the real fan-in ff: ${landing.stderr.slice(-500)}`);
  assert.match(String(landing.landedSha), /^[0-9a-f]{40}$/, "the fan-in reports the landed object");
  assert.equal(gitOk(B, "rev-parse", "develop"), landing.landedSha, "the recovering checkout's develop points at the landed object");
  assert.notEqual(landing.landedSha, developBefore, "the landing really advanced develop");

  // publish develop to the shared bare, then read it from the OTHER checkout — the cross-checkout
  // reading that makes this a multi-checkout fan-in rather than a local ref move.
  gitOk(B, "push", "-q", "origin", "develop:develop");
  gitOk(A, "fetch", "-q", "origin");
  assert.equal(gitOk(A, "rev-parse", "origin/develop"), landing.landedSha, "checkout A sees the landed develop");
  assert.equal(statusAt(A, "origin/develop", TASK), "done", "the landed task is done on the shared develop");
  assert.equal(fs.readFileSync(path.join(wtB, "docs/feature.md"), "utf8"), "implementation completed by the recovering attempt (checkout B)\n", "the landed tree carries the recovering attempt's implementation");

  t.diagnostic(
    `AC-1040/recovery claimGeneration=1 freshReclaimRefused=${freshReclaim.status === 1} reclaimGeneration=${reclaim.report?.generation} ` +
      `staleRelease=${JSON.stringify({ status: staleRelease.status, verdict: staleRelease.report?.verdict, staleOwner: staleRelease.report?.staleOwner, markerUntouched: staleRelease.report?.markerUntouched })} ` +
      `ledgerAfterStaleRelease=${ledgerAfterRelease.ref ?? "<absent>"} currentFfCode=${landing.code} landedSha=${landing.landedSha} ` +
      `developAtBare=${gitOk(w.bare, "rev-parse", "develop")} seenFromA=${gitOk(A, "rev-parse", "origin/develop")} landedStatus=${statusAt(A, "origin/develop", TASK)}`,
  );
});

// ══ AC-1040/4 — shadow: no write, no second Claim, cannot block ═════════════════════════════════

test("AC-1040/4 — shadow 只读：生产决策机给出 would-refuse / would-admit 两个取值、真 driver 仍然派发、canonical ledger 与 marker 集逐字不变（无第二次 Claim）", (t) => {
  const w = makeWorld("shadow", {
    tasks: [
      { id: "task-x", touches: ["docs/shared.md"] }, // candidate overlapping the peer
      { id: "task-y", touches: ["docs/shared.md"] }, // the peer task, claimed from checkout B
      { id: "task-z", touches: ["docs/other.md"] }, // the would-admit control
    ],
  });

  const peerClaim = claimCli(w, w.b, ["task-y", "--check-touches"]);
  assert.equal(peerClaim.status, 0, `the peer claim must land: ${peerClaim.out}`);

  const before = ledgerState(w);
  assert.ok(before.ref, "the world really has a canonical ledger before the observation");

  // The PRODUCTION read-only decision: the live ledger, liveness against the real marker inventory,
  // and the content-addressed revision the decision is bound to.
  const entries = decodeLedger(before.text);
  const markerIds = new Set(
    gitOk(w.bare, "for-each-ref", "--format=%(refname:lstrip=3)", "refs/heads/task/").split("\n").filter(Boolean),
  );
  const { live, stale } = splitLedgerByLiveness({ entries, markerIds, now: Date.now() });
  const revision = snapshotRevision(live);
  const readSnapshot = () => ({ revision, entries: live });
  const expand = (globs) => new Set(globs);

  const overlap = decideSnapshotOnly({ candidateId: "task-x", candidateTouches: ["docs/shared.md"], readSnapshot, expand });
  const admit = decideSnapshotOnly({ candidateId: "task-z", candidateTouches: ["docs/other.md"], readSnapshot, expand });

  // (a) the comparison is real and takes BOTH values — so neither reading is a constant.
  assert.equal(overlap.claimable, false, "the overlapping candidate must be refused by the production decision");
  assert.equal(overlap.verdict, "touches-overlap", "the shadow verdict names the overlap");
  assert.match(String(overlap.reason), /task-y/, "the shadow reason names the live peer");
  assert.equal(admit.claimable, true, "the disjoint candidate must be admitted by the production decision");
  assert.equal(admit.verdict, "claimable");
  assert.equal(overlap.cost.casAttempts, 0, "the read-only decision never CASes the ledger");
  assert.equal(admit.cost.casAttempts, 0);
  assert.equal(overlap.revision, admit.revision, "both decisions are bound to the SAME content-addressed revision");
  assert.deepEqual(stale.map((e) => e.id), [], "the fixture holds no stale entry (the liveness split is non-vacuous)");
  assert.deepEqual(live.map((e) => e.id), ["task-y"], "the live split really contains the peer claim");

  // (b) the ARMs: a second Claim on the observation path is the defect this test must redden on.
  if (ARM_SHADOW_SECOND_CLAIM) {
    const secondClaim = claimCli(w, w.a, ["task-z", "--check-touches"]);
    process.stderr.write(
      `MULTICHECKOUT NEGATIVE ARM shadow-second-claim: the observation path performed a real ` +
        `second Claim (status=${secondClaim.status}, verdict=${secondClaim.report?.verdict}) — ` +
        `the ledger moved under a read-only observation\n`,
    );
  }

  // (c) shadow cannot block: the real driver still dispatches and the child really starts.
  const sentinel = w.scratch("spawned.log");
  const workerCmd = sentinelWorkerCmd(sentinel);
  const run = runDriver(w, w.a, ["--task", "task-z", "--concurrency", "1", "--worker-cmd-exact", workerCmd, "--reason", "shadow admit"]);
  const outcome = readOutcomeLines(w.a).find((o) => o.task === "task-z");
  assert.ok(outcome, `a durable outcome must exist for the dispatched task; driver stderr=${run.stderr.slice(-400)}`);
  assert.equal(sentinelCount(sentinel), 1, "the dispatched candidate's child really started under shadow");
  assert.equal(run.status, 3, "the fixture round exits 3 (exited-not-landed)");

  // (d) it writes nothing: the canonical ref + marker set are byte-identical (no write, no second
  //     Claim). This is the assertion the `shadow-second-claim` arm reddens.
  const after = ledgerState(w);
  assert.equal(after.ref, before.ref, `${ARM_LABEL}the canonical claim ledger is byte-identical`);
  assert.deepEqual(after.markers, before.markers, `${ARM_LABEL}no second Claim: the marker set is unchanged`);
  assert.equal(after.text, before.text, "the ledger document is unchanged byte-for-byte");

  t.diagnostic(
    `AC-1040/shadow overlap=${JSON.stringify({ verdict: overlap.verdict, claimable: overlap.claimable, casAttempts: overlap.cost.casAttempts, reason: overlap.reason })} ` +
      `admit=${JSON.stringify({ verdict: admit.verdict, claimable: admit.claimable, casAttempts: admit.cost.casAttempts })} ` +
      `revision=${revision} ledgerBefore=${before.ref} ledgerAfter=${after.ref} markers=${JSON.stringify(before.markers)} ` +
      `spawned=${sentinelCount(sentinel)} secondClaim=${after.ref === before.ref && JSON.stringify(after.markers) === JSON.stringify(before.markers) ? 0 : 1}`,
  );
});

// ══ AC-1040/5 — renewal: the one named skip, with its cause ══════════════════════════════════════

test(
  "AC-1040/5 — renewal（租约续期）：本树无 seam，具名 skip",
  {
    skip:
      "no lease-renewal seam exists in this tree: the Worker Driver has no claim lease at all " +
      "(spawn admission does not exist on this tree — see AC-1040/2's inventory), and claim-task.sh " +
      "exposes only claim/status/reclaim/release. Fabricating a renewal here would measure this " +
      "file's own fixture, not the product. RECOVERY (the other half of this expect item) IS " +
      "exercised for real in AC-1040/3, and the protocol-level lease/liveness decisions are pinned " +
      "by plugin/test/claim-lease-liveness.test.mjs (AC-1037's carrier).",
  },
  () => {},
);

// ══ AC-1040/6 — the production-shape refusal is real (and contacts nothing) ═════════════════════

test("AC-1040/6 — 生产形状 remote 的拒绝是真的：URL / 外部路径 / 外部来源一律拒绝，且拒绝前一次 git 调用都不发（写记录 bare 零写入）", (t) => {
  const w = makeWorld("refusal", { tasks: [{ id: "refuse-task", touches: ["docs/refuse.md"] }] });

  // A write-recording "production-shaped" bare. It lives in a DIFFERENT isolated root on purpose: the
  // judgment under test is "may the harness use THIS remote?", and a remote outside the world's own
  // base must be refused even though it is a harmless throwaway directory.
  const otherBase = fs.mkdtempSync(path.join(TMP_ROOT, "quay-multicheckout-production-shape-"));
  WORLD_BASES.push(otherBase);
  const spyBare = path.join(otherBase, "production-shaped.git");
  const writeLog = path.join(otherBase, "production-writes.log");
  gitOk(otherBase, "init", "-q", "--bare", spyBare);
  fs.mkdirSync(path.join(spyBare, "hooks"), { recursive: true });
  fs.writeFileSync(
    path.join(spyBare, "hooks", "pre-receive"),
    `#!/usr/bin/env bash\nprintf 'received\\n' >> ${JSON.stringify(writeLog)}\nexit 1\n`,
    { mode: 0o755 },
  );

  const refusals = {
    url: checkIsolatedRemote("https://github.com/yaleh/quay"),
    sshLike: checkIsolatedRemote("git@example.com:owner/repo.git"),
    outsidePath: checkIsolatedRemote(spyBare, { allowedBase: w.base }),
    externalSource: checkIsolatedRemote(w.bare),
  };
  for (const [name, message] of Object.entries(refusals)) {
    assert.equal(typeof message, "string", `${name}: a production-shaped remote must be REFUSED`);
    assert.match(message, /MULTICHECKOUT|production|outside|isolated|network|supplied/);
  }
  assert.match(refusals.url, /network URL/, "a URL is refused as a network remote");
  assert.match(refusals.outsidePath, /outside the harness's isolated root/, "an outside path is refused by location");
  assert.match(refusals.externalSource, /supplied from outside this harness/, "no externally supplied remote is accepted at all");

  // The judgment is a path/URL judgment: it never ran git against the remote, so the write-recording
  // bare has received nothing (and its hook never fired).
  assert.equal(fs.existsSync(writeLog), false, "the production-shaped bare recorded NO write");
  assert.equal(guard.outsideReads.filter((c) => c.cwd === spyBare).length, 0, "no git call was ever made with the production-shaped bare as cwd");

  // And the same judgment ACCEPTS the harness's own bare — the refusal is not a constant.
  assert.equal(checkIsolatedRemote(w.bare, { allowedBase: w.base }), null, "the harness's own bare is accepted");

  // Every child is given the fixture bare explicitly: an ambient production value cannot leak in.
  const savedAmbient = process.env.QUAY_CLAIM_REMOTE;
  process.env.QUAY_CLAIM_REMOTE = "ssh://production.example/quay.git";
  try {
    assert.equal(childEnv(w).QUAY_CLAIM_REMOTE, w.bare, "a child env must carry the fixture bare, never the ambient one");
  } finally {
    if (savedAmbient === undefined) delete process.env.QUAY_CLAIM_REMOTE;
    else process.env.QUAY_CLAIM_REMOTE = savedAmbient;
  }

  t.diagnostic(
    `AC-1040/refusal url=${JSON.stringify(refusals.url)} outsidePath=${JSON.stringify(refusals.outsidePath)} ` +
      `externalSource=${JSON.stringify(refusals.externalSource)} productionShapedWrites=${fs.existsSync(writeLog) ? "LOGGED" : "none"} acceptedOwnBare=true`,
  );
});

// ══ AC-1040/7 — the isolation reading itself (guard counters, with a positive control) ═══════════

test("AC-1040/7 — 边界不越的可取假读数：隔离根之外的 git 调用全部只读，写尝试为 0（唯一一条是正控制的被拒尝试）", (t) => {
  // POSITIVE CONTROL: the guard must demonstrably move when a write is attempted outside the roots —
  // otherwise the zero below would be a counter that never increments (硬规则 4).
  const control = guardGitCall(REPO_ROOT, ["commit", "-m", "this write must be refused"], "positive-control");
  assert.equal(typeof control, "string", "the guard must refuse a write outside the isolated roots");
  assert.match(control, /MULTICHECKOUT GUARD: refused a git WRITE/);

  assert.equal(guard.outsideWriteAttempts.length, 1, `exactly ONE refused write attempt is expected (the positive control), got ${JSON.stringify(guard.outsideWriteAttempts)}`);
  assert.equal(guard.outsideWriteAttempts[0].tag, "positive-control", "the only refused attempt is the control — the harness itself attempted none");

  // The outside READS are real (the arm above would still pass if the list were empty), and every one
  // of them is a read verb by construction of the guard.
  assert.ok(guard.outsideReads.length > 0, "the harness really did read the project's remotes (a non-vacuous reading)");
  for (const call of guard.outsideReads) {
    assert.equal(isReadOnlyGitCall(call.argv.split(" ")), true, `outside call 'git -C ${call.cwd} ${call.argv}' must be read-only`);
  }

  // Nothing the harness wrote lives outside its isolated roots.
  for (const dir of WORLD_BASES) assert.ok(fs.realpathSync(dir).startsWith(`${TMP_ROOT}${path.sep}`), `${dir} is under the temp root`);

  t.diagnostic(
    `AC-1040/isolation-readings outsideReads=${guard.outsideReads.length} ` +
      `outsideWriteAttempts=${guard.outsideWriteAttempts.length} (allTagged=${guard.outsideWriteAttempts.every((c) => c.tag === "positive-control")}) ` +
      `performedOutsideWrites=0 worlds=${WORLD_BASES.length} roots=${JSON.stringify(WORLD_BASES.map((b) => path.basename(b)))}`,
  );
});
