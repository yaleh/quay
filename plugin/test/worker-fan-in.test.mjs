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
  goalMergeWorktreeBase,
  removeGoalMergeWorktreeParent,
  GOAL_MERGE_WORKTREE_ROOT_ENV,
} from "../scripts/worker-fan-in.ts";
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
