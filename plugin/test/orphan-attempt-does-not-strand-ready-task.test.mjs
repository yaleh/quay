// @test-group engine
// plugin/test/orphan-attempt-does-not-strand-ready-task.test.mjs — gap-meta-finalizeorphandispatch
//
// THE DEFECT THIS WITNESS PINS. `ready-pool-check.notYetFlipped`'s THIRD arm classifies a ready task
// as a legal done-flip candidate purely from its SELF-DECLARED completion boxes (`allChecked`) — the
// one arm that fires with NO work-landed evidence. An attempt the worker driver's reconcile
// orphan-finalizes (driver restart / takeover) writes its task-body checkboxes through the MCP
// writeback BEFORE it produces any commit; when the driver then measures the dead worker AND a task
// branch carrying ZERO commits, the task is left `ready` + all boxes checked + no worktree/branch/
// commit trace. `allChecked` alone then excluded it from the dispatchable pool, and NO fan-in exists
// to flip it (nothing was dispatched to land) — structurally stranded at both ends.
// Measured 2026-12-23: `gap-goal923-served-model-provenance-enforceable-ac` (6/6 boxes, single
// attempt orphan-finalized at 02:53:10Z with `worktree_cleanup_has_commits:false`) sat outside the
// pool while AC-1045/AC-1046 stayed not-evaluated and the pool read empty.
//
// THE FIX THIS TEST IS FALSIFIABLE AGAINST. The driver's own MEASUREMENT (`.quay/worker-outcome.jsonl`
// latest row for the task: `orphan_pid_liveness:"exited"` + `worktree_cleanup_has_commits:false`)
// vetoes ONLY that arm. Every landing-evidence arm is untouched, and a body whose boxes are checked
// with NO measured zero-commit attempt stays a done-flip candidate (the 2026-08-08 completion-complete
// signal, gap-closure-detection-reads-symbols-not-checkboxes, is preserved — see LANDED_* below).
//
// Run: node --test --test-reporter=tap plugin/test/orphan-attempt-does-not-strand-ready-task.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  analyzeTasks,
  fourArtifactBody,
  gitCommit,
  makeRealGitRepo,
  notYetFlipped,
  parseTask,
  fs,
  path,
} from "./helpers/ready-pool-check-harness.mjs";
import {
  isZeroCommitOrphanFinalizedOutcome,
  readZeroCommitOrphanFinalizedTasks,
} from "../scripts/ready-pool-check.ts";

// Three ready tasks, same body shape (all completion boxes checked, Touches pointing at a file that
// EXISTS on the landing ref — so the touch-absent-from-ref veto is not what any assertion reads):
//   ORPHAN   the stranded shape — its LATEST attempt is a zero-commit orphan finalize
//   LANDED   a genuinely landed done-flip candidate — a commit subject traces the task (`inner: <id>`)
//   UNTOUCHED a completion-complete body with NO driver attempt recorded (the 2026-08-08 signal)
const ORPHAN_ID = "gap-fixture-orphan-zero-commit-attempt";
const LANDED_ID = "gap-fixture-landed-done-flip-candidate";
const UNTOUCHED_ID = "gap-fixture-all-checked-no-attempt";

function body() {
  return fourArtifactBody({ checkedAc: 4, touches: ["- code/landed.ts"] });
}

/** The EXACT carrier shape `finalizeOrphanDispatch` appends (worker-driver.ts computeOrphanFinalized-
 *  Outcome + cleanupOrphanWorktree): a MEASURED dead pid, a MEASURED zero-commit task branch. */
function orphanZeroCommitRecord(task) {
  return {
    ts: "2026-12-23T02:53:10.935Z",
    task,
    selector_reason: "fixture — the only ready candidate",
    exit_code: null,
    signal: null,
    wall_clock_ms: 593702,
    final_state: "failed",
    failure_reason:
      "orphaned worker finalized by reconcile: driver restarted mid-flight and worker pid 4077736 already exited (or was recycled) before a new instance could adopt it",
    started_at: "2026-12-23T02:43:17.233Z",
    ended_at: "2026-12-23T02:53:10.935Z",
    worker_pid: 4077736,
    run_id: "wk-prod-anchor",
    in_flight_count: 0,
    timed_out: false,
    session_id: null,
    orphan_pid_liveness: "exited",
    worktree_cleaned: true,
    worktree_cleanup_error: null,
    worktree_cleanup_skipped_live: false,
    worktree_cleanup_has_commits: false,
    worktree_cleanup_preserved_commits: false,
    worktree_cleanup_sigterm_external: false,
  };
}

/** A normal finished attempt — the shape whose checkboxes DO describe landed work. */
function completedRecord(task) {
  return {
    ts: "2026-12-23T02:53:10.935Z",
    task,
    selector_reason: "fixture",
    exit_code: 0,
    signal: null,
    wall_clock_ms: 1000,
    final_state: "completed",
    failure_reason: null,
    started_at: "2026-12-23T02:53:00.000Z",
    ended_at: "2026-12-23T02:53:10.935Z",
    worker_pid: 4077736,
    run_id: "wk-prod-anchor",
    in_flight_count: 0,
    timed_out: false,
    session_id: null,
  };
}

function appendOutcome(root, rec) {
  const dir = path.join(root, ".quay");
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, "worker-outcome.jsonl"), `${JSON.stringify(rec)}\n`, "utf8");
}

/** A real git repo (the pool's landing-ref / worktree / commit-trace signals need one): the task's
 *  Touches file exists on master, and a commit subject traces the LANDED task only. */
function makeRepo(t) {
  const root = makeRealGitRepo("nyf-orphan");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, "code"), { recursive: true });
  fs.writeFileSync(path.join(root, "code", "landed.ts"), "export const landed = 1;\n");
  gitCommit(root, "seed: the touched file exists on the landing ref");
  return root;
}

function writePool(root) {
  fs.writeFileSync(path.join(root, "tasks", `${ORPHAN_ID}.md`), taskFile(ORPHAN_ID));
  fs.writeFileSync(path.join(root, "tasks", `${LANDED_ID}.md`), taskFile(LANDED_ID));
  fs.writeFileSync(path.join(root, "tasks", `${UNTOUCHED_ID}.md`), taskFile(UNTOUCHED_ID));
  // The landed candidate's work-landed record: an `inner: <id>` commit subject on a branch `--all`
  // reads (the same convention the mechanical driver writes). The orphan task gets NO commit.
  gitCommit(root, `inner: ${LANDED_ID} landed the fixture work`);
}

function taskFile(id) {
  return [
    "---",
    `id: ${id}`,
    `title: fixture ${id}`,
    "status: ready",
    "labels:",
    "  - gap",
    "parent: null",
    "children: []",
    "extra:",
    "  schema: v1",
    "---",
    body(),
  ].join("\n");
}

// ── AC1 (predicate + reader): the carrier shape, three-state, and the latest-row rule ─────────────
// The judge must read STRUCTURED fields, never the failure prose, and must never treat "unmeasured"
// as "zero commits" (硬规则 3b: `worktree_cleanup_has_commits:null` is what cleanupOrphanWorktree
// writes when it could not read the branch — it is NOT zero).
test("zero-commit orphan-finalize is recognized from measured fields only", () => {
  const base = orphanZeroCommitRecord("t");
  assert.equal(isZeroCommitOrphanFinalizedOutcome(base), true, "measured dead pid + measured zero commits");

  const unmeasured = [
    ["alive pid (the finalize gate's refusal shape)", { orphan_pid_liveness: "alive" }],
    ["unknown liveness (/proc unreadable — NOT a death measurement)", { orphan_pid_liveness: "unknown" }],
    ["branch unreadable (hasCommits:null means 读不懂, not 零提交)", { worktree_cleanup_has_commits: null }],
    ["commits present", { worktree_cleanup_has_commits: true }],
    ["not a finalize", { final_state: "completed" }],
  ];
  for (const [why, patch] of unmeasured) {
    assert.equal(isZeroCommitOrphanFinalizedOutcome({ ...base, ...patch }), false, why);
  }
  // Missing keys are NOT a positive (缺值 = 未查).
  assert.equal(isZeroCommitOrphanFinalizedOutcome({ task: "t" }), false, "no fields ⇒ not judged positive");
  assert.equal(isZeroCommitOrphanFinalizedOutcome(null), false);
});

test("the reader uses the LATEST row per task and is empty when the ledger is absent", (t) => {
  const root = makeRealGitRepo("nyf-ledger");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  // Absent ledger ⇒ empty set (no veto ⇒ today's behavior — the only direction that can un-exclude).
  assert.equal(readZeroCommitOrphanFinalizedTasks(root).size, 0);

  appendOutcome(root, orphanZeroCommitRecord("stays-orphan"));
  appendOutcome(root, orphanZeroCommitRecord("superseded-by-completed"));
  appendOutcome(root, completedRecord("superseded-by-completed"));
  appendOutcome(root, completedRecord("completed-then-orphaned"));
  appendOutcome(root, orphanZeroCommitRecord("completed-then-orphaned"));

  const set = readZeroCommitOrphanFinalizedTasks(root);
  assert.equal(set.has("stays-orphan"), true, "the only attempt was a zero-commit orphan finalize");
  assert.equal(set.has("superseded-by-completed"), false, "a LATER completed attempt supersedes the orphan");
  assert.equal(set.has("completed-then-orphaned"), true, "a later zero-commit orphan is the current state");
  assert.equal(set.size, 2);
});

// ── AC2 (the witness): the stranded shape stays DISPATCHABLE, the landed shape is still EXCLUDED ───
test("a zero-commit orphan-finalized ready task stays in the dispatchable pool (census truthful)", (t) => {
  const root = makeRepo(t);
  writePool(root);
  // The ONLY difference between ORPHAN_ID and UNTOUCHED_ID is this row: same body, same Touches,
  // same absence of commits/worktree. Pre-fix both were excluded as `not-yet-flipped`.
  appendOutcome(root, orphanZeroCommitRecord(ORPHAN_ID));
  appendOutcome(root, completedRecord(LANDED_ID));

  const r = analyzeTasks({ tasksDir: path.join(root, "tasks"), root });

  assert.ok(r.ready.includes(ORPHAN_ID), "the stranded ready task must be back in the dispatchable pool");
  assert.equal(
    r.excluded.some((e) => e.id === ORPHAN_ID),
    false,
    "it must NOT be excluded as a done-flip — nothing landed and no fan-in exists to flip it",
  );

  // Negative control: a genuinely landed done-flip candidate is still excluded, by the SAME judge.
  const landed = r.excluded.find((e) => e.id === LANDED_ID);
  assert.ok(landed, "a landed (commit-traced) all-checked ready task is still a done-flip candidate");
  assert.ok(landed.reasons.includes("not-yet-flipped"), `expected not-yet-flipped, got ${JSON.stringify(landed.reasons)}`);

  // The 2026-08-08 completion-complete signal is preserved: checked boxes + NO measured attempt ⇒
  // still excluded (this arm is NOT deleted, only vetoed by the driver's own measurement).
  const untouched = r.excluded.find((e) => e.id === UNTOUCHED_ID);
  assert.ok(untouched && untouched.reasons.includes("not-yet-flipped"), "all-checked with no measured zero-commit attempt stays a done-flip candidate");

  // 甲 census (nyf_backlog) counts exactly the two genuine candidates — the stranded task is not a
  // phantom backlog row, and the landed/untouched rows are not lost from the count.
  assert.equal(r.nyf_backlog, 2, `甲 must count LANDED_ID + UNTOUCHED_ID only, got ${r.nyf_backlog}`);
  assert.equal(r.nyf_contradiction, 0);
});

// ── AC3 (unit form): notYetFlipped itself (the judge every consumer shares) ────────────────────────
test("notYetFlipped applies the veto without an injected set (its own ledger read)", (t) => {
  const root = makeRepo(t);
  writePool(root);
  appendOutcome(root, orphanZeroCommitRecord(ORPHAN_ID));

  const taskOf = (id) => {
    const parsed = parseTask(fs.readFileSync(path.join(root, "tasks", `${id}.md`), "utf8"));
    return { id, status: "ready", body: parsed.body };
  };

  assert.equal(notYetFlipped(taskOf(ORPHAN_ID), root), false, "zero-commit orphan attempt ⇒ stays dispatchable");
  assert.equal(notYetFlipped(taskOf(UNTOUCHED_ID), root), true, "same body without that measurement ⇒ done-flip candidate");
  assert.equal(notYetFlipped(taskOf(LANDED_ID), root), true, "commit-traced ⇒ done-flip candidate");
});
