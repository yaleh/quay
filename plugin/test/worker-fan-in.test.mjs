// @test-group serial
// worker-fan-in.test.mjs — gap-goal-branch-done-means-landed-on-merge-target (the B2 carrier:
// "`done` 的语义 = 已落到它的 mergeTarget").
//
// WHAT IS UNDER TEST: plugin/scripts/worker-fan-in.ts — the state dual-write added after the ff step
// (SPEC-goal-branch-2026-10-03 §5 B2, ruling ⑪: `done` means "landed on ITS mergeTarget").
//
// THE DEFECT: `flipTaskDone` commits `status: done` on the task branch, which is ff'd into
// `mergeTarget`. When mergeTarget is a `goal/<id>` branch, `develop` still says `ready` — and
// dispatch/promotion read the main checkout's `tasks/*.md` (which follows develop, CLAUDE.md
// hard-rule 11b). So once the worktree is reclaimed the task is re-dispatched forever. The fix:
// after the ff succeeds, write the SAME done flip to the doc face (main-checkout commit +
// propagateDocBranchToDevelop → develop). mergeTarget === "develop" is byte-for-byte unchanged.
//
// These tests drive the REAL `runMechanicalFanIn` end-to-end against temp git repos: the task
// statuses on `develop` and on the main checkout, and the code-commit ancestry, are all read back
// from git/the filesystem after a real run.
//
//   ① goal target — after the fan-in lands on `goal/GOAL-901`: `git show develop:tasks/<id>.md` AND
//      the main-checkout `tasks/<id>.md` are BOTH `status: done`, while the task's code commit is an
//      ancestor of `goal/GOAL-901` but NOT of `develop` (code stays isolated on the goal branch).
//   ② develop target — the SAME fixture shape with mergeTarget `develop`: the main checkout's task
//      file is STILL `ready` (no extra doc-face commit) and the trace carries no `doc-face-done-sync`
//      step; the code commit IS on develop (develop is the landing target).
//
// FALSIFIABILITY (AC2): revert the post-ff dual-write block with a `cp` backup (⛔ never
// `git checkout --`, which would wipe the fix) ⇒ ① goes red (develop stays `ready`) while ② stays
// green. See the task's ## Evidence for the real run outputs.
//
// Run:
//   node --test plugin/test/worker-fan-in.test.mjs
//   bash scripts/test.sh --for-task gap-goal-branch-done-means-landed-on-merge-target

import { test } from "node:test";
import { FIXTURE_SUITE_SILENCE_MS } from "./helpers/fixture-silence-budget.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";

// The module UNDER TEST — imported directly (the fan-in orchestration module, not a re-export hub).
import {
  runMechanicalFanIn,
  runGoalMergeFanIn,
  goalMergeWorktreeBase,
  removeGoalMergeWorktreeParent,
  isGoalRecordConflictPath,
  findGoalBranchUnmergedTask,
  nextGoalGapTaskId,
  GOAL_UNMERGED_GAP_KIND,
  GOAL_MERGE_TRACE_KIND,
  GOAL_MERGE_WORKTREE_ROOT_ENV,
} from "../scripts/worker-fan-in.ts";
// 读数是 goal-record-authority.ts 的（与 goal-driver / meta-driver 同一实现）——测它，⛔ 不在用例里重算。
import {
  readGoalRecordConflictResolutions,
  formatGoalRecordConflictResolution,
} from "../scripts/goal-record-authority.ts";
import { snapshotQuayDirInto, PREVIEW_SNAPSHOT_SKIP_DIRS } from "../../packages/quay/src/goal-preview.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
// Shared with the worker-driver-fan-in family: the ff-merge TS module lives in packages/, the suite
// slot helper in plugin/scripts (the hermetic repo has neither, so both are pinned to this tree).
const FF_MERGE_MODULE = path.join(REPO, "packages", "quay", "src", "fan-in", "ff-merge.ts");
const SLOT_LIB = path.join(REPO, "plugin", "scripts", "suite-slot-lib.sh");

const TASK = "gap-doneface-fixture";
const GOAL_BRANCH = "goal/GOAL-901";
const CODE_FILE = "src/feature.js";

function git(cwd, args) {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}
function gitStatus(cwd, args) {
  try { git(cwd, args); return 0; } catch (e) { return e.status ?? 1; }
}
function write(cwd, rel, body) {
  const p = path.join(cwd, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body, "utf8");
}

/** The `status:` value from a task file's YAML frontmatter (first line-match). */
function statusOf(text) {
  const m = /^status:\s*(\S+)\s*$/m.exec(text);
  return m ? m[1] : null;
}

/** Task body: every AC checked (the flip's ac-completion gate must pass) and a Touches section
 *  covering the fixture's own files. */
function taskBody() {
  return [
    "---",
    `id: ${TASK}`,
    "title: done-face fixture",
    "status: ready",
    "labels: []",
    "extra: {}",
    "---",
    "## Proposal",
    "fixture",
    "## Plan",
    "fixture",
    "## Touches",
    `- ${CODE_FILE}`,
    `- tasks/${TASK}.md`,
    "## Acceptance Criteria",
    "- [x] AC1 fixture",
    "## Definition of Done",
    "- [x] landed",
    "",
  ].join("\n");
}

/**
 * Hermetic repo. `forkFrom` = the branch the task worktree is cut from ("develop" or
 * "goal/GOAL-901"). The MAIN checkout is put on `author` — a doc branch equal to develop at the base
 * commit, mirroring production (`author` tracks develop; develop itself stays an un-checked-out ref
 * so the doc→develop ff-push is a pure ref update).
 */
function makeFixture(tag, { forkFrom }) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), `doneface-${tag}-`));
  const repo = path.join(base, "repo");
  const worktree = path.join(base, "wt");
  fs.mkdirSync(repo, { recursive: true });
  git(repo, ["init", "-q"]);
  git(repo, ["config", "user.name", "done-face-test"]);
  git(repo, ["config", "user.email", "done-face@example.com"]);
  git(repo, ["branch", "-M", "develop"]);
  // scripts/test.sh + an empty static-check registry: docs/ is doc-only, anything else is code.
  write(repo, "scripts/test.sh", "#!/usr/bin/env bash\nexit 0\n");
  write(repo, "plugin/scripts/runner-static-gate.ts", "// hermetic registry stub — empty registry\n");
  write(repo, `tasks/${TASK}.md`, taskBody());
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "base"]);
  git(repo, ["branch", GOAL_BRANCH]);
  // Main checkout → the doc branch (`author`). develop stays a ref, not a checked-out branch.
  git(repo, ["checkout", "-q", "-b", "author"]);

  // The task branch, cut from the requested line.
  git(repo, ["worktree", "add", "-q", worktree, "-b", `task/${TASK}`, forkFrom]);
  // The task's own committed work — a CODE file, so "code only on the goal branch" is a real
  // assertion (not a doc-only delta that the classifier would wave through).
  write(worktree, CODE_FILE, "export const feature = 1;\n");
  git(worktree, ["add", "-A"]);
  git(worktree, ["commit", "-q", "-m", "implement feature"]);

  const slotBase = path.join(base, "full-suite.lock");
  const capture = path.join(base, "suite.env");
  return { base, repo, worktree, slotBase, capture };
}

function fanInOpts(fx, runId, mergeTarget, overrides = {}) {
  return {
    task: TASK,
    worktree: fx.worktree,
    root: fx.repo,
    runId,
    mergeTarget,
    forceSuite: true,
    scriptsDir: path.join(REPO, "plugin", "scripts"),
    slotBase: fx.slotBase,
    slotLib: SLOT_LIB,
    silenceMs: FIXTURE_SUITE_SILENCE_MS,
    ffMergeModule: FF_MERGE_MODULE,
    suiteCapture: fx.capture,
    suiteLogFile: path.join(fx.base, "suite.log"),
    suiteCommand: ["bash", "-c", "echo suite-running; exit 0"],
    scopedGateCommand: ["true"],
    docCheckCommand: ["true"],
    ...overrides,
  };
}

/** The per-run fan-in trace lines (`.quay/fan-in-<task>-<runId>.log`), parsed. */
function traceSteps(repo, runId) {
  const f = path.join(repo, ".quay", `fan-in-${TASK}-${runId}.log`);
  return fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean)
    .map((l) => JSON.parse(l)).map((r) => r.step);
}

function cleanup(fx) {
  try { fs.rmSync(fx.base, { recursive: true, force: true }); } catch { /* best-effort */ }
}

test("① goal target — after landing on goal/GOAL-901, BOTH develop and the main checkout carry status: done; code stays on the goal branch", async (t) => {
  const fx = makeFixture("goal", { forkFrom: GOAL_BRANCH });
  t.after(() => cleanup(fx));
  const codeCommit = git(fx.worktree, ["rev-parse", "HEAD"]);

  const r = await runMechanicalFanIn(fanInOpts(fx, "doneface-goal", GOAL_BRANCH));
  assert.equal(r.outcome, "landed", `fan-in must land on the goal branch (step=${r.step} reason=${r.reason})`);

  // (a) develop carries the done flip (this is the whole point — otherwise re-dispatch).
  const onDevelop = git(fx.repo, ["show", `develop:tasks/${TASK}.md`]);
  assert.equal(statusOf(onDevelop), "done", "develop:tasks/<id>.md must be status: done (B2 dual-write)");

  // (b) the main checkout's own task file is done (dispatch/promotion read THIS file — hard-rule 11b).
  const onMain = fs.readFileSync(path.join(fx.repo, `tasks/${TASK}.md`), "utf8");
  assert.equal(statusOf(onMain), "done", "main-checkout tasks/<id>.md must be status: done");

  // (c) the goal branch carries done too (the primary landing).
  const onGoal = git(fx.repo, ["show", `${GOAL_BRANCH}:tasks/${TASK}.md`]);
  assert.equal(statusOf(onGoal), "done", "goal branch tasks/<id>.md must be status: done");

  // (d) code isolation: the task's code commit is on the goal branch, NOT on develop.
  assert.equal(
    gitStatus(fx.repo, ["merge-base", "--is-ancestor", codeCommit, GOAL_BRANCH]), 0,
    `code commit ${codeCommit} must be an ancestor of ${GOAL_BRANCH}`,
  );
  assert.equal(
    gitStatus(fx.repo, ["merge-base", "--is-ancestor", codeCommit, "develop"]), 1,
    `code commit ${codeCommit} must NOT be an ancestor of develop (code stays isolated on the goal branch)`,
  );
  // The develop line advanced by EXACTLY the doc-face commit(s) — the code file is absent from its
  // tree (a stronger check than ancestry: the file cannot be on develop via any commit).
  assert.equal(
    git(fx.repo, ["ls-tree", "-r", "--name-only", "develop", "--", CODE_FILE]), "",
    `develop must not contain the code file ${CODE_FILE}`,
  );

  // (e) the trace names the new step.
  const steps = traceSteps(fx.repo, "doneface-goal");
  assert.ok(steps.includes("doc-face-done-sync"), `trace must carry doc-face-done-sync; got ${steps.join(",")}`);
});

test("② develop target — unchanged path: no doc-face commit, the main checkout stays ready, code lands on develop", async (t) => {
  const fx = makeFixture("develop", { forkFrom: "develop" });
  t.after(() => cleanup(fx));
  const codeCommit = git(fx.worktree, ["rev-parse", "HEAD"]);

  const r = await runMechanicalFanIn(fanInOpts(fx, "doneface-develop", "develop"));
  assert.equal(r.outcome, "landed", `fan-in must land (step=${r.step} reason=${r.reason})`);

  // No extra doc-face write: the main checkout's task file is untouched (`ready`).
  const onMain = fs.readFileSync(path.join(fx.repo, `tasks/${TASK}.md`), "utf8");
  assert.equal(statusOf(onMain), "ready", "develop target must NOT write the doc face — main checkout stays ready");

  // The trace must NOT gain the new step on the develop path (AC1 element-wise invariance).
  const steps = traceSteps(fx.repo, "doneface-develop");
  assert.ok(!steps.includes("doc-face-done-sync"), `develop target must NOT run the doc-face step; got ${steps.join(",")}`);

  // develop IS the landing target: the code commit is on it.
  assert.equal(
    gitStatus(fx.repo, ["merge-base", "--is-ancestor", codeCommit, "develop"]), 0,
    `develop target: code commit ${codeCommit} must be an ancestor of develop`,
  );
  assert.equal(
    git(fx.repo, ["show", `develop:tasks/${TASK}.md`]).includes("status: done"), true,
    "develop target: the done flip is on develop via the task-branch ff",
  );
});

// ── ③ the fan-in's status writes leave v1 transition events (AC(d) of
//    tasks/gap-task-status-events-contract-v1-all-driver-writers) ────────────────────────────────
//
// Before that task the fan-in wrote ZERO events: 139 ready→done transitions in the reading window,
// 0 events — the largest measured coverage hole. What is pinned here is not "a field exists" but
// "the event's `evidence.commit` RESOLVES on the repo and names the commit whose diff flips that
// task's status", which is the form the task's AC(d) asks for.

/** The fan-in's transition events, read from the workspace carrier at `fx.repo/.quay/`. */
function readTransitionEvents(fx) {
  const file = path.join(fx.repo, ".quay", "task-status-events.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l));
}

test("③ develop target — ONE v1 event for the ready→done flip, whose evidence.commit resolves to the flipping commit", async (t) => {
  const fx = makeFixture("events-develop", { forkFrom: "develop" });
  t.after(() => cleanup(fx));

  const r = await runMechanicalFanIn(fanInOpts(fx, "fanin-events-develop", "develop"));
  assert.equal(r.outcome, "landed", `fan-in must land (step=${r.step} reason=${r.reason})`);

  const events = readTransitionEvents(fx);
  assert.equal(events.length, 1, `one status change on this path ⇒ exactly ONE event; got ${JSON.stringify(events)}`);
  const ev = events[0];
  assert.equal(ev.schema, "task-status-event/v1");
  assert.equal(ev.taskId, TASK);
  assert.equal(ev.from, "ready");
  assert.equal(ev.to, "done");
  assert.equal(ev.kind, "promote");
  assert.deepEqual(ev.actor, { kind: "fan-in", id: "worker-fan-in flipTaskDone" });
  assert.equal(ev.cause.runId, "fanin-events-develop", "the cause names the fan-in round that wrote it");

  // The evidence is CHECKABLE, not decorative: the sha exists on develop (the ff carried it there),
  // and the diff at that commit flips THIS task's status to done with exactly the blob the event names.
  assert.match(ev.evidence.commit, /^[0-9a-f]{40}$/);
  assert.equal(
    gitStatus(fx.repo, ["merge-base", "--is-ancestor", ev.evidence.commit, "develop"]), 0,
    `evidence.commit ${ev.evidence.commit} must be an ancestor of develop (the flip was ff'd there)`,
  );
  assert.match(git(fx.repo, ["show", `${ev.evidence.commit}:tasks/${TASK}.md`]), /^status:\s*done$/m, "the evidencing commit carries status: done");
  assert.equal(
    ev.evidence.statusBlobSha,
    git(fx.repo, ["rev-parse", `${ev.evidence.commit}:tasks/${TASK}.md`]),
    "statusBlobSha is the blob hash of the task file at that commit",
  );
});

// gap-goal918-flipreset-emits-done-ready-per-landing: this shape used to pin TWO events
// (`done→ready`, then `ready→done`) — the reset commit was branch-internal bookkeeping that never
// held on the merge target (which stays `ready` throughout), yet it landed in
// `.quay/task-status-events.jsonl` ~70ms before the re-flip and was counted by AC-973's
// `regressionPerLandedTask` ("the share rolled back after landing"): 15 of that guardrail's 16
// numerator events, 0.467/h, the only guardrail numerator still growing. What is pinned now is the
// END STATE's property: ONE landing ⇒ exactly ONE `ready→done`, ZERO `done→ready`.
test("③ landing shape — the 'done but not landed' rerun emits exactly ONE event (ready→done, no done→ready)", async (t) => {
  const fx = makeFixture("events-reset", { forkFrom: "develop" });
  t.after(() => cleanup(fx));

  // Put the worktree into the intermediate state the rerun must converge: done on the task branch,
  // NOT landed on develop (gap-fan-in-flip-done-already-done-not-landed).
  const wtTask = path.join(fx.worktree, `tasks/${TASK}.md`);
  fs.writeFileSync(wtTask, fs.readFileSync(wtTask, "utf8").replace(/^status:\s*ready$/m, "status: done"), "utf8");
  git(fx.worktree, ["add", "-A"]);
  git(fx.worktree, ["commit", "-q", "-m", "flip done on the branch only"]);

  const r = await runMechanicalFanIn(fanInOpts(fx, "fanin-events-reset", "develop"));
  assert.equal(r.outcome, "landed", `fan-in must converge and land (step=${r.step} reason=${r.reason})`);

  const events = readTransitionEvents(fx);
  assert.deepEqual(
    events.map((e) => `${e.from}→${e.to}`),
    ["ready→done"],
    "one landing is ONE status change on the merge target ⇒ exactly one event; a done→ready here is " +
      "branch-internal bookkeeping counted as a post-landing rollback by regressionPerLandedTask",
  );
  const ev = events[0];
  assert.equal(ev.kind, "promote");
  assert.deepEqual(ev.actor, { kind: "fan-in", id: "worker-fan-in flipTaskDone" });
  assert.equal(ev.cause.runId, "fanin-events-reset", "the cause names the fan-in round that wrote it");
  // The evidence is CHECKABLE, not decorative (the same property test ③ pins for the plain path):
  // the commit resolves on develop after the ff, carries `status: done`, and names exactly the blob
  // the event reports.
  assert.match(ev.evidence.commit, /^[0-9a-f]{40}$/);
  assert.equal(
    gitStatus(fx.repo, ["merge-base", "--is-ancestor", ev.evidence.commit, "develop"]), 0,
    `evidence.commit ${ev.evidence.commit} must be an ancestor of develop (the landing carried it there)`,
  );
  assert.match(git(fx.repo, ["show", `${ev.evidence.commit}:tasks/${TASK}.md`]), /^status:\s*done$/m, "the evidencing commit carries status: done");
  assert.equal(
    ev.evidence.statusBlobSha,
    git(fx.repo, ["rev-parse", `${ev.evidence.commit}:tasks/${TASK}.md`]),
    "statusBlobSha is the blob hash of the task file at that commit",
  );
  // And the landing really landed: develop's task file says done (not just the event's story).
  assert.match(git(fx.repo, ["show", `develop:tasks/${TASK}.md`]), /^status:\s*done$/m, "develop must carry status: done after the ff");
});

test("③ goal target — the doc-face done write emits its own event whose commit resolves to a done flip", async (t) => {
  const fx = makeFixture("events-goal", { forkFrom: GOAL_BRANCH });
  t.after(() => cleanup(fx));

  const r = await runMechanicalFanIn(fanInOpts(fx, "fanin-events-goal", GOAL_BRANCH));
  assert.equal(r.outcome, "landed", `fan-in must land (step=${r.step} reason=${r.reason})`);

  const events = readTransitionEvents(fx);
  const docFace = events.find((e) => e.actor.id === "worker-fan-in syncDoneToDocFace");
  assert.ok(docFace, `the doc-face write must emit its own event; got ${JSON.stringify(events.map((e) => e.actor.id))}`);
  assert.equal(docFace.from, "ready");
  assert.equal(docFace.to, "done");
  // The doc-face commit is propagated to develop (the state dual-write this fixture exists for), so
  // its sha resolves there and carries the done flip.
  assert.match(docFace.evidence.commit, /^[0-9a-f]{40}$/);
  assert.match(git(fx.repo, ["show", `${docFace.evidence.commit}:tasks/${TASK}.md`]), /^status:\s*done$/m);
  assert.equal(gitStatus(fx.repo, ["merge-base", "--is-ancestor", docFace.evidence.commit, "develop"]), 0);
});

// ── ADR-007 per-milestone predicate at the MECHANICAL flip ────────────────────────────────────────
//    (tasks/gap-mechanical-fan-in-flip-bypasses-adr007-dark-axis-predicate, AC1/AC2/AC3)
//
// Before this task `runMechanicalFanIn` flipped `status: done` with the ac-gate as its only
// completeness check: `grep -n -i 'darkaxis\|dark-axis' plugin/scripts/worker-fan-in.ts` returned
// zero hits while 795 of 816 `complete` events since 2026-09-14 came from this path. These tests pin
// the new step at the three states the predicate can reach, plus its negative/positive controls.

/** A fixture whose workspace DECLARES ADR-007 (`gates.adr`) — the same switch the lifecycle verbs
 *  read — and whose task body is `body`. The body lives in the WORKTREE (the tree the flip merges),
 *  so it is committed on the task branch; the config lives in the main checkout (the workspace root
 *  `workspaceEnforcesDarkAxis(root)` reads). */
function makeDarkAxisFixture(tag, { body }) {
  const fx = makeFixture(tag, { forkFrom: "develop" });
  write(fx.repo, ".quay/config.yml", 'providers:\n  native:\n    enabled: true\n    path: ./tasks\ngates:\n  adr:\n    - "ADR-007"\n');
  git(fx.repo, ["add", "-A"]);
  git(fx.repo, ["commit", "-q", "-m", "declare ADR-007 in gates.adr"]);
  write(fx.worktree, `tasks/${TASK}.md`, body);
  git(fx.worktree, ["add", "-A"]);
  // The base body (no dark-axis material) is byte-identical to the fixture's own — commit only a
  // real change rather than an empty commit.
  if (git(fx.worktree, ["status", "--porcelain"]).trim() !== "") {
    git(fx.worktree, ["commit", "-q", "-m", "task body under test"]);
  }
  return fx;
}

/** The base body (all AC/DoD boxes checked) with dark-axis material spliced in ahead of `## Touches`. */
function taskBodyWithDarkAxis({ record = null, disclaimer = null } = {}) {
  const lines = taskBody().split("\n");
  const extra = [];
  if (record) extra.push("## Dark-axis reading", record, "");
  if (disclaimer) extra.push(disclaimer, "");
  lines.splice(lines.indexOf("## Touches"), 0, ...extra);
  return lines.join("\n");
}

function readGateEvents(fx) {
  const file = path.join(fx.repo, ".quay", "gate-events.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l));
}

test("AC1 (能取假) — every AC/DoD box checked but NO L_D/L_G record: the flip is REFUSED at the dark-axis step, status stays ready, a fail event lands", async (t) => {
  const fx = makeDarkAxisFixture("darkaxis-missing", { body: taskBodyWithDarkAxis() });
  t.after(() => cleanup(fx));

  const r = await runMechanicalFanIn(fanInOpts(fx, "darkaxis-missing", "develop"));

  // The failure is the NEW step, and it names the missing artifact.
  assert.equal(r.outcome, "red", `a record-less task must NOT land; got outcome=${r.outcome} step=${r.step}`);
  assert.equal(r.step, "dark-axis");
  assert.match(r.reason, /MISSING/);
  assert.match(r.reason, /L_D\/L_G/);

  // mergeTarget is untouched (the flip never ran), and so is the worktree's own task file.
  assert.match(git(fx.repo, ["show", `develop:tasks/${TASK}.md`]), /^status:\s*ready$/m, "develop must still say ready");
  assert.equal(statusOf(fs.readFileSync(path.join(fx.worktree, `tasks/${TASK}.md`), "utf8")), "ready");

  // The judgment left a ledger entry — the readout AC6 joins on.
  const darkEvents = readGateEvents(fx).filter((e) => e.gate === "dark-axis");
  assert.equal(darkEvents.length, 1, `exactly one dark-axis event; got ${JSON.stringify(readGateEvents(fx))}`);
  assert.equal(darkEvents[0].item_id, TASK);
  assert.equal(darkEvents[0].verdict, "fail");
  assert.equal(darkEvents[0].actor, "quay-driver");
  assert.equal(darkEvents[0].payload.state, "MISSING");
  // ⛔ No `complete` event: a refused flip is not a landing.
  assert.equal(readGateEvents(fx).filter((e) => e.gate === "complete").length, 0);

  // The step is visible in the per-run trace.
  assert.ok(traceSteps(fx.repo, "darkaxis-missing").includes("dark-axis"));
});

test("AC2 (能取假) — a RECORDED reading lets the flip through and writes a pass event", async (t) => {
  const fx = makeDarkAxisFixture("darkaxis-recorded", {
    body: taskBodyWithDarkAxis({ record: "- L_G archguard: cycles=0, god-modules=0" }),
  });
  t.after(() => cleanup(fx));

  const r = await runMechanicalFanIn(fanInOpts(fx, "darkaxis-recorded", "develop"));
  assert.equal(r.outcome, "landed", `a recorded reading must land (step=${r.step} reason=${r.reason})`);
  assert.match(git(fx.repo, ["show", `develop:tasks/${TASK}.md`]), /^status:\s*done$/m);

  const darkEvents = readGateEvents(fx).filter((e) => e.gate === "dark-axis");
  assert.equal(darkEvents.length, 1);
  assert.equal(darkEvents[0].verdict, "pass");
  assert.equal(darkEvents[0].payload.state, "RECORDED");
});

test("AC2 (能取假) — an explicit 该轴仍暗,理由: declaration also lands, with a pass event whose state is DISCLAIMED", async (t) => {
  const fx = makeDarkAxisFixture("darkaxis-disclaimed", {
    body: taskBodyWithDarkAxis({ disclaimer: "- L_G：该轴仍暗,理由:the git-lens probes are archived; this fixture consults no structural instrument" }),
  });
  t.after(() => cleanup(fx));

  const r = await runMechanicalFanIn(fanInOpts(fx, "darkaxis-disclaimed", "develop"));
  assert.equal(r.outcome, "landed", `a reasoned declaration must land (step=${r.step} reason=${r.reason})`);

  const darkEvents = readGateEvents(fx).filter((e) => e.gate === "dark-axis");
  assert.equal(darkEvents.length, 1);
  assert.equal(darkEvents[0].verdict, "pass");
  assert.equal(darkEvents[0].payload.state, "DISCLAIMED");
});

test("AC2 (硬规则 3b) — an UNREADABLE body is NOT-EVALUATED, with its own reason and its own ledger verdict (never folded into MISSING)", async (t) => {
  // Two fixtures differing ONLY in readability: (a) a readable body with no record, (b) an
  // unreadable one. The refusal must be distinguishable — same step, DIFFERENT state/verdict/reason.
  const missingFx = makeDarkAxisFixture("darkaxis-ne-missing", { body: taskBodyWithDarkAxis() });
  t.after(() => cleanup(missingFx));
  const missingRun = await runMechanicalFanIn(fanInOpts(missingFx, "darkaxis-ne-missing", "develop"));

  const unreadableFx = makeDarkAxisFixture("darkaxis-ne", { body: taskBodyWithDarkAxis() });
  t.after(() => cleanup(unreadableFx));
  // The production reader is `<worktree>/tasks/<id>.md`; the seam points at a file that cannot be
  // read, which is the ONLY way to reach this state while ac-gate (same file) still passes.
  const unreadableRun = await runMechanicalFanIn(
    fanInOpts(unreadableFx, "darkaxis-ne", "develop", { darkAxisTaskFile: path.join(unreadableFx.base, "absent-task.md") }),
  );

  assert.equal(unreadableRun.outcome, "red");
  assert.equal(unreadableRun.step, "dark-axis");
  assert.match(unreadableRun.reason, /NOT-EVALUATED/);
  assert.doesNotMatch(unreadableRun.reason, /MISSING —/);
  assert.notEqual(unreadableRun.reason, missingRun.reason, "the two states must not share a reason (硬规则 3b)");

  const neEvent = readGateEvents(unreadableFx).filter((e) => e.gate === "dark-axis");
  assert.equal(neEvent.length, 1);
  assert.equal(neEvent[0].payload.state, "NOT-EVALUATED");
  assert.equal(neEvent[0].verdict, "not-evaluated", "the ledger keeps 'could not read' distinct from 'recorded nothing'");

  const missingEvent = readGateEvents(missingFx).filter((e) => e.gate === "dark-axis");
  assert.equal(missingEvent.length, 1);
  assert.equal(missingEvent[0].verdict, "fail");
});

test("AC3 (能取假) — the flip's judgment and the standalone CLI agree state-for-state / exit-code-for-exit-code", async () => {
  // The mechanical step must NOT carry a second rule. Drive the exported judgment and the CLI over
  // the same four fixtures: RECORDED / DISCLAIMED / MISSING / absent file.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "darkaxis-parity-"));
  try {
    fs.mkdirSync(path.join(dir, "tasks"), { recursive: true });
    const files = {
      "fixture-recorded": `---\nid: fixture-recorded\nstatus: ready\n---\n- L_G archguard: cycles=0\n`,
      "fixture-disclaimed": `---\nid: fixture-disclaimed\nstatus: ready\n---\n- L_G：该轴仍暗,理由:probes archived\n`,
      "fixture-missing": `---\nid: fixture-missing\nstatus: ready\n---\n## Plan\nnothing recorded here\n`,
    };
    for (const [id, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, "tasks", `${id}.md`), text, "utf8");
    const cases = [
      ["fixture-recorded", "RECORDED", 0],
      ["fixture-disclaimed", "DISCLAIMED", 0],
      ["fixture-missing", "MISSING", 1],
      ["fixture-absent", "NOT-EVALUATED", 2],
    ];
    const { darkAxisVerdictForTaskFile } = await import("../scripts/worker-fan-in.ts");
    for (const [id, state, exit] of cases) {
      const mine = darkAxisVerdictForTaskFile(path.join(dir, "tasks", `${id}.md`));
      assert.equal(mine.state, state, `${id}: the flip's judgment must be ${state}`);
      const cli = spawnSync(process.execPath, [
        "--no-warnings", "--experimental-strip-types",
        path.join(REPO, "plugin", "scripts", "dark-axis-record-check.ts"), id, "--root", dir,
      ], { encoding: "utf8" });
      assert.equal(cli.status, exit, `${id}: CLI exit ${cli.status} must be ${exit} (stderr=${cli.stderr})`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ── gap-goal-merge-worktree-root-tmp-ephemeral ─────────────────────────────────────────────────────
//
// 被测对象 = goal→develop 并入使用的**临时 worktree 父根**（`runGoalMergeFanIn` 的 `git worktree add`
// 目标，是 suite 的唯一执行树）。旧形态是 `os.tmpdir()`：消费方项目按**路径**把临时根判成 ephemeral
// （claudecodeui `server/shared/utils/workspace.ts::classifyEphemeralProjectPath`，2026-12-19 读源：
// 任一带 `.baseline-` 前缀的段 ⇒ `baseline-worktree`；`/var/tmp` 下 ⇒ `var-tmp`；`os.tmpdir()` /
// `/tmp` / `/private/tmp` 下 ⇒ `tmp`；否则 `null`）。并入 worktree 一旦在临时根下，任何「把 cwd/HOME
// 当真实项目」的测试都会系统性变红（2026-12-18 GOAL-057：两条测试各自钉死一个稳定根来绕过），而且
// `/tmp` 不保证活过一次 20+ 分钟的并入。
//
// 读数 = 父根的**分类**，同一个后缀两臂取到不同值：默认根是项目路径（`null`），覆盖值指到 `/tmp`
// 时是 `tmp`（负控制，证明 oracle 不是恒 `null`）。quay 没有消费方分类器的副本（它住在那个产品里），
// 所以 oracle 是上面四条规则的镜像；刻意只镜像那四条，任一侧漂移都会在这里显形。
const EPHEMERAL_FIXED_ROOTS = ["/tmp", "/private/tmp"];
function classifyEphemeralProjectPath(p) {
  if (typeof p !== "string" || p.trim() === "") return null;
  const abs = path.resolve(p);
  if (abs.split(/[\\/]+/).some((s) => s.startsWith(".baseline-"))) return "baseline-worktree";
  const under = (root) => abs === root || abs.startsWith(`${root}/`);
  if (under("/var/tmp")) return "var-tmp";
  if (under(os.tmpdir()) || EPHEMERAL_FIXED_ROOTS.some(under)) return "tmp";
  return null;
}

test("AC1 — goal-merge worktree 父根是【项目路径】(null)；同样后缀放 /tmp 下非 null（能取假的两臂）", () => {
  const stableRoot = "/data/work/example-repo";
  const base = goalMergeWorktreeBase(stableRoot);
  assert.equal(base, path.join(stableRoot, ".quay", "goal-merge-worktrees"), "默认父根在 <root>/.quay/ 下");
  assert.equal(classifyEphemeralProjectPath(base), null, "默认父根必须被判为项目路径");
  assert.equal(classifyEphemeralProjectPath(`${base}/goal-merge-GOAL-901-hvdsQr/wt`), null, "worktree 本身同样是项目路径");
  // 负控制（AC1 要求的另一半）：同一形状在 /tmp 下 ⇒ 非 null，证明这个 oracle 不是恒 null。
  assert.equal(classifyEphemeralProjectPath("/tmp/goal-merge-GOAL-901-hvdsQr/wt"), "tmp");
  // 同一个 resolver 的第二臂：覆盖值指到临时根 ⇒ 它的产物被判成 ephemeral（⛔ resolver 不是恒返回项目路径）。
  const prev = process.env[GOAL_MERGE_WORKTREE_ROOT_ENV];
  process.env[GOAL_MERGE_WORKTREE_ROOT_ENV] = "/tmp/gm-override";
  try {
    assert.equal(classifyEphemeralProjectPath(goalMergeWorktreeBase(stableRoot)), "tmp",
      "覆盖到 /tmp 后 classifier 给出非 null（两臂来自同一个 resolver）");
  } finally {
    if (prev === undefined) delete process.env[GOAL_MERGE_WORKTREE_ROOT_ENV];
    else process.env[GOAL_MERGE_WORKTREE_ROOT_ENV] = prev;
  }
});

test("AC2 — QUAY_GOAL_MERGE_WORKTREE_ROOT 覆盖生效；未设置/空白时默认根在 <root>/.quay/ 下（不在 os.tmpdir() 下）", () => {
  const root = "/data/work/example-repo";
  const prev = process.env[GOAL_MERGE_WORKTREE_ROOT_ENV];
  try {
    process.env[GOAL_MERGE_WORKTREE_ROOT_ENV] = "/data/work/scratch-base";
    assert.equal(goalMergeWorktreeBase(root), "/data/work/scratch-base", "覆盖值就是父根");
    process.env[GOAL_MERGE_WORKTREE_ROOT_ENV] = "   ";
    assert.equal(goalMergeWorktreeBase(root), path.join(root, ".quay", "goal-merge-worktrees"), "空白覆盖 = 未设置（⛔ 不产出空根）");
    delete process.env[GOAL_MERGE_WORKTREE_ROOT_ENV];
    const base = goalMergeWorktreeBase(root);
    assert.equal(base.startsWith(`${path.resolve(os.tmpdir())}/`), false, `默认父根不在 os.tmpdir() 下（实测 ${base}）`);
    assert.equal(base.includes(`${path.sep}.quay${path.sep}`), true, "默认父根在 .quay/ 下");
  } finally {
    if (prev === undefined) delete process.env[GOAL_MERGE_WORKTREE_ROOT_ENV];
    else process.env[GOAL_MERGE_WORKTREE_ROOT_ENV] = prev;
  }
});

test("AC3 — 收尾只删本函数 mkdtemp 出来的父目录：不属于并入的目录（keep-me）与安全判据取假的路径都原样保留", () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "gm-cleanup-"));
  try {
    const base = path.join(fixture, ".quay", "goal-merge-worktrees");
    fs.mkdirSync(base, { recursive: true });
    const mkParent = (dir, name) => {
      const p = path.join(dir, name);
      fs.mkdirSync(path.join(p, "wt"), { recursive: true });
      fs.writeFileSync(path.join(p, "wt", "partial.txt"), "mid-merge\n");
      return p;
    };
    // ① 本函数建的那个 ⇒ 删掉；父根空了 ⇒ 一并收掉（AC3 的「不留 worktree 目录和父目录」）。
    const ours = mkParent(base, "goal-merge-GOAL-1-abc");
    removeGoalMergeWorktreeParent(ours, path.join(ours, "wt"), base);
    assert.equal(fs.existsSync(ours), false, "mkdtemp 父目录被删掉");
    assert.equal(fs.existsSync(base), false, "空的父根被收掉");
    // ② 不属于并入的目录 ⇒ 原样还在（同 e2e 里 `keep-me` 的安全断言，单元层的同一判据）。
    fs.mkdirSync(base, { recursive: true });
    const keep = path.join(base, "keep-me");
    fs.mkdirSync(keep);
    removeGoalMergeWorktreeParent(keep, path.join(keep, "wt"), base);
    assert.equal(fs.existsSync(keep), true, "basename 不以 goal-merge- 开头的目录不得删除");
    // ③ 是 goal-merge-* 但【不是本次父根的直接子目录】⇒ 不删（安全判据取假）。
    const otherBase = path.join(fixture, "other-base");
    fs.mkdirSync(otherBase, { recursive: true });
    const foreign = mkParent(otherBase, "goal-merge-GOAL-2-def");
    removeGoalMergeWorktreeParent(foreign, path.join(foreign, "wt"), base);
    assert.equal(fs.existsSync(foreign), true, "不是本次父根的直接子目录 ⇒ 不删");
    // ④ worktree 不是它的 dirname ⇒ 不删（第三条件取假）。
    removeGoalMergeWorktreeParent(foreign, path.join(fixture, "elsewhere", "wt"), otherBase);
    assert.equal(fs.existsSync(foreign), true, "worktree 不在它下面 ⇒ 不删");
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

test("AC2b — `.quay/` 快照跳过【活的】goal-merge worktree 目录（否则把进行中的并入拷进快照/自身）", () => {
  const main = fs.mkdtempSync(path.join(os.tmpdir(), "gm-snap-main-"));
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), "gm-snap-dst-"));
  try {
    fs.mkdirSync(path.join(main, ".quay"), { recursive: true });
    fs.writeFileSync(path.join(main, ".quay", "config.yml"), "loop: {}\n", "utf8");
    const wt = path.join(main, ".quay", "goal-merge-worktrees", "goal-merge-GOAL-901-abc", "wt");
    fs.mkdirSync(wt, { recursive: true });
    fs.writeFileSync(path.join(wt, "in-flight.txt"), "mid-merge\n", "utf8");
    const r = snapshotQuayDirInto(main, dst);
    assert.equal(r.state, "copied");
    assert.ok(r.excluded.includes("goal-merge-worktrees/"), `该目录必须作为 excluded 被报告（实测 ${JSON.stringify(r)}）`);
    assert.equal(fs.existsSync(path.join(dst, ".quay", "goal-merge-worktrees")), false, "活的 worktree 目录不得进入快照");
    // 负控制：普通 carrier 仍必须被复制（证明不是「什么都没拷」）。
    assert.equal(fs.readFileSync(path.join(dst, ".quay", "config.yml"), "utf8"), "loop: {}\n");
    // 名单与 worker-fan-in 的父根派生是同一份布局知识：两处必须同名。
    assert.ok(PREVIEW_SNAPSHOT_SKIP_DIRS.includes("goal-merge-worktrees"), "skip 名单里必须有这个目录名");
  } finally {
    fs.rmSync(main, { recursive: true, force: true });
    fs.rmSync(dst, { recursive: true, force: true });
  }
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-goal-merge-record-conflict-reuse-authority — goal-merge 的 `goals/*.md` 冲突机械处置
//
// 缺陷：`runGoalMergeFanIn` 的 merge 步在同一类 `goals/*.md` 冲突上反复 red（2027-01-02 实测
// AC-1110 ×2 / AC-1111 ×1），每次只能由人裁「取 develop 侧」⇒ 同一处循环、branch-mode goal 存活期内
// 一直复发。裁决（人 2026-12-26）早已存在：landed 权威，分支上更新的记录只是 `record-behind-branch`
// 读数。本组用例把「处置 + 读数」两件事都钉在**真跑一次并入**的直接量上：
//   · 读数的直接量 = `goal-merge-result` 台账 + 其上的 CLI（⛔ 不是「函数被调用过」）；
//   · 处置的直接量 = 落地后 develop 上那条记录的文本 + 分支侧 blob 是否仍可按名取回；
//   · 「不再让 fan-in red」的直接量 = `.quay/fan-in-step-trace.jsonl` 里 kind=goal-merge 的步序列。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

const GOAL_ID = "GOAL-927";
const GOAL_REF = `goal/${GOAL_ID}`;
const AUTHORITY_CLI = path.join(REPO, "plugin", "scripts", "goal-record-authority.ts");

/** 一条 goal 记录（frontmatter + 正文标记行）：两侧各改一行就足以让 git 在同一个 hunk 上冲突。 */
function goalRecordText(id, { status = "active", criterion = "exit 0", marker = "base" } = {}) {
  return `---\nid: ${id}\nstatus: ${status}\ncriterion: "${criterion}"\n---\n${marker}\n`;
}

/**
 * 真并入夹具：`develop` 与 `goal/GOAL-927` 从**同一个 base** 各自改同一批记录 ⇒ 真冲突。
 * 时间刻意拉开（develop 侧改得更早、分支侧更晚）：`record-behind-branch` 断言的正是「分支更晚」，
 * 同秒提交会让 `%ct` 相等而读成 `landed-authoritative`（⛔ 那是夹具缺陷，不是判据放宽）。
 * 主检出错开 develop（`develop-work`）——与生产一致：develop 永远不是一个被检出的分支。
 */
function makeGoalRecordConflictRepo(tag, { developEdits = {}, branchEdits = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `goal-record-conflict-${tag}-`));
  const run = (args, env) => execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...(env === undefined ? {} : { env }),
  }).trim();
  const write = (rel, body) => {
    const p = path.join(root, rel);
    if (body === null) { fs.rmSync(p, { force: true }); return; } // null = 该侧删掉这条路径
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, body, "utf8");
  };
  const datedEnv = (msAgo) => ({ ...process.env, GIT_AUTHOR_DATE: new Date(Date.now() - msAgo).toISOString(), GIT_COMMITTER_DATE: new Date(Date.now() - msAgo).toISOString() });

  run(["init", "-q"]);
  run(["config", "user.email", "t@example.com"]);
  run(["config", "user.name", "T"]);
  run(["branch", "-M", "develop"]);
  write(".gitignore", ".quay/\n");
  write(`goals/${GOAL_ID}-a-goal.md`, goalRecordText(GOAL_ID, { status: "active", criterion: "exit 0", marker: "a goal" }));
  write("goals/AC-1110-a-record.md", goalRecordText("AC-1110"));
  write("goals/AC-1111-b-record.md", goalRecordText("AC-1111"));
  write("goals/AC-1112-c-record.md", goalRecordText("AC-1112"));
  write("src/code.js", "export const v = 1;\n");
  run(["add", "-A"]);
  run(["commit", "-q", "-m", "base"], datedEnv(3 * 3600_000));
  const base = run(["rev-parse", "HEAD"]);

  // develop 侧（更早）：landed 权威面被改。
  for (const [rel, body] of Object.entries(developEdits)) write(rel, body);
  if (Object.keys(developEdits).length > 0) {
    run(["add", "-A"]);
    run(["commit", "-q", "-m", "develop: authority edit"], datedEnv(2 * 3600_000));
  }
  // 分支从 base 分出（两侧真的分叉），分支侧（更晚）。
  run(["branch", GOAL_REF, base]);
  run(["checkout", "-q", GOAL_REF]);
  for (const [rel, body] of Object.entries(branchEdits)) write(rel, body);
  if (Object.keys(branchEdits).length > 0) {
    run(["add", "-A"]);
    run(["commit", "-q", "-m", "branch: repair records"], datedEnv(60 * 60_000));
  }
  run(["checkout", "-q", "-b", "develop-work", "develop"]);
  return root;
}

function goalMergeRequest(root) {
  return {
    eventId: "evt-goal-927-fixture",
    goalId: GOAL_ID,
    actor: "fixture",
    reason: "fixture",
    tipSha: execFileSync("git", ["-C", root, "rev-parse", GOAL_REF], { encoding: "utf8" }).trim(),
    override: null,
    unmetAcs: [],
    timestamp: new Date().toISOString(),
  };
}

const goalMergeOpts = (root, suiteCommand) => ({
  root, goalId: GOAL_ID, suiteCommand,
  ffMergeModule: FF_MERGE_MODULE,
  scriptsDir: path.join(REPO, "plugin", "scripts"),
});

/** `.quay/fan-in-step-trace.jsonl` 里 kind=goal-merge ∧ task=本 GOAL 的记录（判别键只取一次）。 */
function goalMergeSteps(root) {
  const file = path.join(root, ".quay", "fan-in-step-trace.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").map((l) => l.trim()).filter(Boolean)
    .map((l) => JSON.parse(l))
    .filter((e) => e.kind === GOAL_MERGE_TRACE_KIND && e.task === GOAL_ID);
}

/** AC1 的读数命令（⛔ 不调内部函数取读数：读数形状本身就是被验的对象）。 */
function goalConflictCli(root) {
  return execFileSync(process.execPath, [
    "--no-warnings", "--experimental-strip-types", AUTHORITY_CLI,
    "--goal-merge-conflicts", "--root", root,
  ], { encoding: "utf8" });
}

test("AC1 + DoD — 三次真实形态的 goals/*.md 冲突（AC-1110 ×2、AC-1111 ×1）：机械处置落 develop，一条命令 3 行读数，分支侧改写按名可取回", async () => {
  const devRecord1110 = goalRecordText("AC-1110", { status: "superseded", criterion: "exit 0", marker: "develop-side authority" });
  const devRecord1111 = goalRecordText("AC-1111", { status: "superseded", criterion: "exit 0", marker: "develop-side authority" });
  const brRecord1110 = goalRecordText("AC-1110", { criterion: "exit 1", marker: "branch-side rewrite marker" });
  const brRecord1111 = goalRecordText("AC-1111", { criterion: "exit 1", marker: "branch-side rewrite marker" });
  const root = makeGoalRecordConflictRepo("ac1", {
    developEdits: { "goals/AC-1110-a-record.md": devRecord1110, "goals/AC-1111-b-record.md": devRecord1111 },
    branchEdits: { "goals/AC-1110-a-record.md": brRecord1110, "goals/AC-1111-b-record.md": brRecord1111 },
  });
  try {
    const marker = path.join(root, ".quay", "red-once-marker");
    // 第一次尝试 suite 红、第二次绿：两条尝试都会在 merge 步撞同一批冲突 ⇒ 台账里 AC-1110 出现两次
    // （与 2027-01-02 的真实形态同形：同一记录跨两次执行各撞一次）。
    const suite = ["bash", "-c", `if [ -f "${marker}" ]; then exit 0; fi; mkdir -p "${path.dirname(marker)}"; touch "${marker}"; exit 1`];
    const devBefore = execFileSync("git", ["-C", root, "rev-parse", "develop"], { encoding: "utf8" }).trim();

    // ── 尝试 1：冲突被机械处置，但 suite 红 ⇒ refs 不动，读数照样落台账 ──────────────────────────
    const r1 = await runGoalMergeFanIn({ ...goalMergeOpts(root, suite), request: goalMergeRequest(root) });
    assert.equal(r1.outcome, "red");
    assert.equal(r1.step, "suite", `红在 suite 而不是 merge-conflict（实测 step=${r1.step}）——冲突已被处置`);
    assert.equal(execFileSync("git", ["-C", root, "rev-parse", "develop"], { encoding: "utf8" }).trim(), devBefore,
      "红尝试不动 develop");

    // 第二次尝试前，把分支上的 AC-1111 对齐到已落地的 develop 文本（现实里人裁「取 develop」的等价物）
    // ⇒ 这次只剩 AC-1110 一处冲突。⛔ 不是为了让用例变绿而放宽判据：它复现的正是「同一条记录撞两次」。
    const landed1111 = execFileSync("git", ["-C", root, "show", `develop:goals/AC-1111-b-record.md`], { encoding: "utf8" });
    execFileSync("git", ["-C", root, "checkout", "-q", GOAL_REF], { stdio: ["ignore", "pipe", "pipe"] });
    fs.writeFileSync(path.join(root, "goals", "AC-1111-b-record.md"), landed1111, "utf8");
    execFileSync("git", ["-C", root, "add", "-A"], { stdio: ["ignore", "pipe", "pipe"] });
    execFileSync("git", ["-C", root, "commit", "-q", "-m", "branch: adopt landed AC-1111"], { stdio: ["ignore", "pipe", "pipe"] });
    execFileSync("git", ["-C", root, "checkout", "-q", "develop-work"], { stdio: ["ignore", "pipe", "pipe"] });

    // ── 尝试 2：同上，suite 绿 ⇒ 并入落 develop ────────────────────────────────────────────────
    const r2 = await runGoalMergeFanIn({ ...goalMergeOpts(root, suite), request: goalMergeRequest(root) });
    assert.equal(r2.outcome, "landed", `第二次并入必须落地（step=${r2.step} reason=${r2.reason}）`);
    const devTip = execFileSync("git", ["-C", root, "rev-parse", "develop"], { encoding: "utf8" }).trim();
    assert.equal(r2.landedSha, devTip, "develop 被 ff 到合并提交");

    // ── AC1 读数：一条命令、3 行、每行 记录 → resolved-by → behind-branch 摘要 ──────────────────
    const lines = goalConflictCli(root).trim().split("\n").filter(Boolean);
    assert.equal(lines.length, 3, `读数必须是 3 行（实测 ${JSON.stringify(lines)}）`);
    assert.deepEqual(
      lines.map((l) => l.split(" → ")[0]),
      ["goals/AC-1110-a-record.md", "goals/AC-1111-b-record.md", "goals/AC-1110-a-record.md"],
      "逐条点名三次真实冲突（AC-1110 ×2、AC-1111 ×1）",
    );
    for (const line of lines) {
      assert.match(line, / → resolved-by=develop-authority → /, `resolved-by 是 develop 权威（实测 ${line}）`);
      assert.match(line, /behind-branch=yes/, `behind-branch 摘要非空（实测 ${line}）`);
      assert.match(line, /state=record-behind-branch/, `复用的权威读数是 record-behind-branch（实测 ${line}）`);
      assert.match(line, /behind-branch=yes/, `「分支侧改写被覆盖」是两侧 blob 的直接量（实测 ${line}）`);
    }

    // ── 分支侧被覆盖的改写按名可取回（读数里的 branchBlob 就是它的名字）────────────────────────
    const ledger = readGoalRecordConflictResolutions(path.join(root, ".quay", "gate-events.jsonl"), GOAL_ID);
    assert.equal(ledger.entries.length, 3, "台账里的处置读数 = 3 条");
    assert.equal(ledger.unreadable, 0, "台账里没有被读不懂的处置条目");
    assert.equal(ledger.events, 2, "两次 goal-merge-result 事件（一红一绿）都带读数");
    for (const entry of ledger.entries) {
      assert.equal(entry.resolution.resolvedBy, "develop-authority");
      assert.equal(entry.resolution.branchSideOverwritten, true, "两侧 blob 不同 ⇒ 分支侧改写确实被覆盖");
      const branchText = execFileSync("git", ["-C", root, "cat-file", "-p", entry.resolution.branchBlob], { encoding: "utf8" });
      assert.match(branchText, /branch-side rewrite marker/, "被覆盖的分支侧内容按 blob sha 取回得原文");
      assert.match(formatGoalRecordConflictResolution(entry), /→ resolved-by=develop-authority → /);
    }

    // ── DoD：develop 上的记录 = develop 侧内容（分支侧改写没有被静默「合并」进来）────────────────
    const landed1110 = execFileSync("git", ["-C", root, "show", "develop:goals/AC-1110-a-record.md"], { encoding: "utf8" });
    assert.equal(landed1110, devRecord1110, "落地文本逐字 = develop 侧（AC-1110）");
    assert.equal(landed1110.includes("branch-side rewrite marker"), false, "分支侧改写不得混进落地树");
    assert.equal(
      execFileSync("git", ["-C", root, "show", "develop:goals/AC-1111-b-record.md"], { encoding: "utf8" }),
      landed1111,
      "AC-1111 落地文本 = develop 侧",
    );

    // ── AC3：连续 2 次 goal fan-in 的 step trace 里没有 merge-conflict ────────────────────────────
    const trace = goalMergeSteps(root);
    assert.deepEqual(trace.filter((e) => e.step === "merge-conflict"), [],
      `goal-merge 的步序列里不得再出现 merge-conflict（实测 ${JSON.stringify(trace.filter((e) => e.step === "merge-conflict"))}）`);
    const mergeEnds = trace.filter((e) => e.step === "merge" && e.event === "step-end");
    assert.equal(mergeEnds.length, 2, "两次尝试各一条 merge 步 end");
    assert.ok(mergeEnds.every((e) => e.ok === true), `两次 merge 步都是 ok:true（实测 ${JSON.stringify(mergeEnds.map((e) => e.ok))}）`);
    assert.ok(mergeEnds.every((e) => e.resolvedBy === "develop-authority"),
      "merge 步的 end 自己就带着处置方式（读 step 的人不必回读台账）");
    const suiteEnds = trace.filter((e) => e.step === "suite" && e.event === "step-end");
    assert.deepEqual(suiteEnds.map((e) => e.ok), [false, true], "第一次红在 suite、第二次绿——两次都走完了整个并入路径");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2 负控制 — 「只有分支侧改过 criterion」：develop 侧生效，且该分支侧差异出现在读数里（⛔ 不是静默消失）", async () => {
  // develop 侧只改 `status:`；分支侧只改 `criterion:`（相邻行 ⇒ 同一个 hunk ⇒ 真冲突）。
  const devRecord1110 = goalRecordText("AC-1110", { status: "superseded", criterion: "exit 0", marker: "develop-side authority" });
  const brRecord1110 = goalRecordText("AC-1110", { status: "active", criterion: "exit 1", marker: "branch-side rewrite marker" });
  const devRecord1112 = goalRecordText("AC-1112", { status: "superseded", criterion: "exit 0", marker: "develop-side authority" });
  const root = makeGoalRecordConflictRepo("ac2", {
    developEdits: { "goals/AC-1110-a-record.md": devRecord1110, "goals/AC-1112-c-record.md": devRecord1112 },
    branchEdits: { "goals/AC-1110-a-record.md": brRecord1110 },
  });
  try {
    const r = await runGoalMergeFanIn({ ...goalMergeOpts(root, ["bash", "-c", "exit 0"]), request: goalMergeRequest(root) });
    assert.equal(r.outcome, "landed", `正臂必须落地（step=${r.step} reason=${r.reason}）`);

    // develop 侧内容生效：criterion 仍是 develop 的 "exit 0"（分支的 "exit 1" 不落地）。
    const landed = execFileSync("git", ["-C", root, "show", "develop:goals/AC-1110-a-record.md"], { encoding: "utf8" });
    assert.equal(landed, devRecord1110, "落地文本逐字 = develop 侧");
    assert.match(landed, /criterion: "exit 0"/, "分支侧 criterion 改写未生效");
    assert.match(landed, /status: superseded/, "develop 侧的 status 生效");

    // 分支侧差异**在读数里**（同一条命令的字段），且可按名取回。
    const lines = goalConflictCli(root).trim().split("\n").filter(Boolean);
    assert.equal(lines.length, 1, `只有一条记录撞了冲突 ⇒ 一行（实测 ${JSON.stringify(lines)}）`);
    assert.match(lines[0], /^goals\/AC-1110-a-record\.md → resolved-by=develop-authority → /);
    assert.match(lines[0], /behind-branch=yes/, "分支侧改过 ∧ 被覆盖 ⇒ behind-branch=yes（两侧 blob 的直接量）");
    const ledger = readGoalRecordConflictResolutions(path.join(root, ".quay", "gate-events.jsonl"), GOAL_ID);
    const entry = ledger.entries[0];
    assert.equal(entry.resolution.branchSideOverwritten, true);
    assert.match(
      execFileSync("git", ["-C", root, "cat-file", "-p", entry.resolution.branchBlob], { encoding: "utf8" }),
      /criterion: "exit 1"/,
      "被覆盖的 criterion 按 blob sha 取回得原文",
    );

    // 另一半：分支**没改**的那条记录（AC-1112 只有 develop 改过）不得被报成「被覆盖」
    // ——「分支侧本来就没改」与「分支侧改写被覆盖」必须区分得开。
    assert.ok(ledger.entries.every((e) => e.resolution.record !== "goals/AC-1112-c-record.md"),
      "只有 develop 改过的记录不产生「被覆盖」读数");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("负控制 — 非 goal 记录的冲突仍然 red（⛔ 不越权处置代码/生成物，并逐条点名非 goal 路径）", async () => {
  const root = makeGoalRecordConflictRepo("code", {
    developEdits: { "src/code.js": "export const v = 2; // develop side\n" },
    branchEdits: { "src/code.js": "export const v = 3; // branch side\n" },
  });
  try {
    const devBefore = execFileSync("git", ["-C", root, "rev-parse", "develop"], { encoding: "utf8" }).trim();
    const r = await runGoalMergeFanIn({ ...goalMergeOpts(root, ["bash", "-c", "exit 0"]), request: goalMergeRequest(root) });
    assert.equal(r.outcome, "red");
    assert.equal(r.step, "merge-conflict", "代码冲突没有机械的权威面 ⇒ 仍 red 在 merge-conflict");
    assert.match(r.reason, /src\/code\.js/, "reason 逐条点名非 goal 路径");
    assert.equal(execFileSync("git", ["-C", root, "rev-parse", "develop"], { encoding: "utf8" }).trim(), devBefore,
      "red 尝试不动 develop");
    const ledger = readGoalRecordConflictResolutions(path.join(root, ".quay", "gate-events.jsonl"), GOAL_ID);
    assert.equal(ledger.entries.length, 0, "没有 goal 记录被处置 ⇒ 台账里没有处置读数（⛔ 不凭空产一条）");
    assert.deepEqual(goalMergeSteps(root).filter((e) => e.step === "merge-conflict"), [],
      "merge-conflict 不进 step trace（它是 merge 步的红，不另成一步）");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("负控制 — 两侧只有一侧可读（develop 删、分支改）⇒ 具名拒绝，⛔ 不装作处置过", async () => {
  const root = makeGoalRecordConflictRepo("delete-modify", {
    developEdits: { "goals/AC-1110-a-record.md": null },
    branchEdits: { "goals/AC-1110-a-record.md": goalRecordText("AC-1110", { criterion: "exit 1", marker: "branch-side rewrite marker" }) },
  });
  try {
    const devBefore = execFileSync("git", ["-C", root, "rev-parse", "develop"], { encoding: "utf8" }).trim();
    const r = await runGoalMergeFanIn({ ...goalMergeOpts(root, ["bash", "-c", "exit 0"]), request: goalMergeRequest(root) });
    assert.equal(r.outcome, "red");
    assert.equal(r.step, "merge-conflict");
    assert.match(r.reason, /landed-blob-unreadable/, "读不出的那一面被具名（⛔ 不折成「取 develop 侧」）");
    assert.equal(execFileSync("git", ["-C", root, "rev-parse", "develop"], { encoding: "utf8" }).trim(), devBefore,
      "red 尝试不动 develop");
    const ledger = readGoalRecordConflictResolutions(path.join(root, ".quay", "gate-events.jsonl"), GOAL_ID);
    assert.equal(ledger.entries.length, 0, "未处置 ⇒ 台账里没有处置读数");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("判据 — isGoalRecordConflictPath：goal 记录正臂 / 非记录负臂（两条都直接测，⛔ 不从并入结局反推）", () => {
  assert.equal(isGoalRecordConflictPath("goals/AC-1110-a-record.md"), true);
  assert.equal(isGoalRecordConflictPath("goals/GOAL-927-a-goal.md"), true);
  for (const p of [
    "goals/sub/AC-1110-record.md", // 子目录 ⇒ 不是 store 的记录布局
    "goals/AC-1110-record.txt",    // 不是 markdown
    "goals/.md",                   // 只有扩展名
    "tasks/gap-x.md",              // 别的目录
    "src/code.js",
    "goals",                       // 裸目录
  ]) {
    assert.equal(isGoalRecordConflictPath(p), false, `${p} 不得被判成 goal 记录`);
  }
});


// ── gap-meta-findgoalbranchunmergedtask ─────────────────────────────────────────────────────────
//
// THE DEFECT: `findGoalBranchUnmergedTask` matched on (extra.kind, extra.goal) and ignored the
// task's `status`, while the filed-then-stop contract is "the branch actually merges"
// (`stalledGoalMerges` stops reporting the goal once it lands). So a gap task that went `done`
// WITHOUT the branch landing bricked that goal permanently: no live carrier, yet every later
// round answers `already filed as <done task>`.
//
// The judge must answer "is there a LIVE carrier?", so the two fixtures below are one root apart:
// the SAME identity with `status: done` (retired ⇒ no carrier) vs `ready` (live ⇒ carrier).

/** 建一个只有 `tasks/` 的 fixture 根，写一条带身份的 gap 任务；`extraGoal`/`goalAc` 各自可单开一条识别臂。 */
function goalGapFixture({ status, extraGoal = "GOAL-ZZZ", goalAc = null }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gbu-"));
  fs.mkdirSync(path.join(root, "tasks"));
  const fm = ["---", "id: gap-goal-branch-unmerged-goal-zzz", `status: ${status}`];
  fm.push("extra:", `  kind: ${GOAL_UNMERGED_GAP_KIND}`);
  if (extraGoal !== null) fm.push(`  goal: ${extraGoal}`);
  if (goalAc !== null) fm.push(`goal_ac: ${goalAc}`);
  fm.push("---", "");
  fs.writeFileSync(path.join(root, "tasks", "gap-goal-branch-unmerged-goal-zzz.md"), fm.join("\n"));
  return root;
}

test("AC1 — 退役的 gap 任务（done/superseded）不再答 already-filed；活载体（ready/todo/needs-human）仍然答", () => {
  const ID = "gap-goal-branch-unmerged-goal-zzz";
  for (const retired of ["done", "superseded"]) {
    const root = goalGapFixture({ status: retired });
    try {
      assert.equal(findGoalBranchUnmergedTask(root, "GOAL-ZZZ", []), null,
        `status=${retired} 的任务已退役，不是活载体——答 already-filed 会永久堵死该 goal 的再次立案`);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }
  for (const live of ["ready", "todo", "needs-human"]) {
    const root = goalGapFixture({ status: live });
    try {
      assert.equal(findGoalBranchUnmergedTask(root, "GOAL-ZZZ", []), ID,
        `status=${live} 是活载体，必须仍答 already-filed（否则每轮重立一条重复任务）`);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }
});

test("AC1b — 两条识别臂都过状态闸：只靠 goal_ac 命中的 done 任务同样不算活载体", () => {
  const ID = "gap-goal-branch-unmerged-goal-zzz";
  // extra.goal 缺失/不同 ⇒ 只能靠 goal_ac 命中（本仓现成的 gap-goal-branch-unmerged-goal-927 同时命中两臂，
  // 只闸一条会把 done 任务从另一条臂放回来）。
  const doneRoot = goalGapFixture({ status: "done", extraGoal: "GOAL-OTHER", goalAc: "AC-1052" });
  try {
    assert.equal(findGoalBranchUnmergedTask(doneRoot, "GOAL-ZZZ", ["AC-1052"]), null,
      "goal_ac 臂漏了状态闸，退役任务会从这里被当成活载体");
  } finally { fs.rmSync(doneRoot, { recursive: true, force: true }); }
  const readyRoot = goalGapFixture({ status: "ready", extraGoal: "GOAL-OTHER", goalAc: "AC-1052" });
  try {
    assert.equal(findGoalBranchUnmergedTask(readyRoot, "GOAL-ZZZ", ["AC-1052"]), ID,
      "goal_ac 臂仍须认出活载体");
  } finally { fs.rmSync(readyRoot, { recursive: true, force: true }); }
});

test("AC1c — 新立案取一个空闲 id：规范 id 被退役任务占着时⛔不原地 upsert 那条 done 任务", () => {
  const BASE = "gap-goal-branch-unmerged-goal-zzz";
  const emptyRoot = fs.mkdtempSync(path.join(os.tmpdir(), "gbu-id-"));
  fs.mkdirSync(path.join(emptyRoot, "tasks"));
  try {
    assert.equal(nextGoalGapTaskId(emptyRoot, BASE), BASE, "id 空闲 ⇒ 用规范 id（不制造无谓后缀）");
  } finally { fs.rmSync(emptyRoot, { recursive: true, force: true }); }

  const takenRoot = goalGapFixture({ status: "done" });
  try {
    const fresh = nextGoalGapTaskId(takenRoot, BASE);
    assert.notEqual(fresh, BASE,
      "规范 id 已被 done 任务占用 ⇒ 原地 upsert 只会改写那条 done 任务的 body，新载体永远不会被派发");
    assert.equal(fs.existsSync(path.join(takenRoot, "tasks", `${fresh}.md`)), false, "返回的必须是空闲 id");
    // 连号占用也要往后走（不是只试一次）。
    fs.writeFileSync(path.join(takenRoot, "tasks", `${fresh}.md`), "---\nid: x\nstatus: done\n---\n");
    assert.equal(nextGoalGapTaskId(takenRoot, BASE), `${BASE}-r3`, "第二个被占 ⇒ 继续往后取");
  } finally { fs.rmSync(takenRoot, { recursive: true, force: true }); }
});
