// @test-group engine
// ready-pool-apply-memo.test.mjs — gap-ready-pool-apply-zero-promotion-fixed-overhead.
//
// The mechanism this file pins (the task's C2/C3 and AC5): the status-at-a-ref reader is now
// CONTENT-ADDRESSED — its memo key is `(root, resolved refOid, taskId)`, never the ref NAME — and a
// dependency set is read through ONE `git cat-file --batch` (primed into the same memo) instead of one
// `git show` per dependency. The reading it protects: `ready-pool-check --apply` with zero promotions
// paid 2.55 s / 7,169 `git show` spawns, the same path repeated up to 1,085 times.
//
// What is asserted here, and why each arm can take BOTH values (硬规则 4 推论三 — a criterion only a
// fixture can satisfy proves "can produce", not "produced"):
//   · the oid is IN the key: a ref that MOVES between two reads is observed (positive arm), and the
//     same task id read on two different refs is NOT cross-contaminated (the failure the name-keyed
//     memo produced: 1,085 repeats of one path answered from the first tree).
//   · a snapshot pins the oid for its pass and NOTHING after it: after `endTaskStatusRefSnapshot` a
//     moved ref is read fresh — so the pin cannot degrade into the ref-name cache it replaced.
//   · batch priming answers later reads from the memo with ZERO `git show` / `git rev-parse` spawns
//     (counter readings, not a wall-clock proxy — 硬规则 4b).
//   · the C1 short-circuit is a MEASUREMENT: `sync.short_circuited` true when the doc branch carries
//     nothing develop lacks, false in the negative control (`develop..<doc> > 0`), and false when the
//     range could not be measured at all.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  readTaskStatusAtRef,
  readTaskStatusAtOid,
  resolveTaskStatusRefOid,
  primeTaskStatusAtRefCache,
  beginTaskStatusRefSnapshot,
  endTaskStatusRefSnapshot,
  taskStatusAtRefStats,
  resetTaskStatusAtRefStats,
  statusFromTaskFileRaw,
} from "../scripts/task-schema.ts";
import { computeSyncShortCircuit, applyPromotions } from "../scripts/ready-pool-check.ts";

function taskFile(status) {
  return ["---", "id: gap-memo", `status: ${status}`, "---", "", "## Proposal", "fixture body long enough for the schema.", ""].join("\n");
}

function makeRepo({ branch = "develop" } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rp-apply-memo-"));
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q", "-b", branch);
  git("config", "user.email", "fixture@example.com");
  git("config", "user.name", "fixture");
  git("config", "commit.gpgsign", "false");
  fs.writeFileSync(path.join(root, "tasks", "gap-memo.md"), taskFile("done"));
  git("add", "-A");
  git("commit", "-qm", "baseline");
  return { root, git };
}

test("C2 — the memo key contains the resolved oid: the same task on two refs is never cross-contaminated", (t) => {
  const { root, git } = makeRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git("branch", "author");
  git("checkout", "-q", "author");
  fs.writeFileSync(path.join(root, "tasks", "gap-memo.md"), taskFile("ready"));
  git("add", "-A");
  git("commit", "-qm", "author: ready");

  // Positive arm: each ref answers with ITS OWN status.
  assert.equal(readTaskStatusAtRef(root, "develop", "gap-memo"), "done", "develop carries done");
  assert.equal(
    readTaskStatusAtRef(root, "author", "gap-memo"),
    "ready",
    "⛔ the second read must not answer from the first ref's tree (the name-keyed memo defect)",
  );
  // And the other direction, in a fresh call order (a cache keyed by the FIRST ref name would fail
  // exactly one of the two orders, so both are measured).
  assert.equal(readTaskStatusAtRef(root, "author", "gap-memo"), "ready");
  assert.equal(readTaskStatusAtRef(root, "develop", "gap-memo"), "done");
});

test("C2 — a ref that MOVES inside one process is observed, not answered from the previous tree", (t) => {
  const { root, git } = makeRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  assert.equal(readTaskStatusAtRef(root, "develop", "gap-memo"), "done");
  // The move: a promotion/semantic-sync commit on develop. The oid changes ⇒ the key changes.
  fs.writeFileSync(path.join(root, "tasks", "gap-memo.md"), taskFile("todo"));
  git("add", "-A");
  git("commit", "-qm", "develop: todo");
  assert.equal(
    readTaskStatusAtRef(root, "develop", "gap-memo"),
    "todo",
    "the moved ref must be read fresh — a ref-name-keyed cache would still answer done",
  );
});

test("C2 — a memo hit costs ZERO blob spawns (counter reading, not a timing proxy)", (t) => {
  const { root } = makeRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  resetTaskStatusAtRefStats();
  assert.equal(readTaskStatusAtRef(root, "develop", "gap-memo"), "done");
  const afterFirst = taskStatusAtRefStats();
  assert.equal(afterFirst.readSpawns, 1, "the first read pays exactly one `git show`");
  assert.equal(readTaskStatusAtRef(root, "develop", "gap-memo"), "done");
  const afterSecond = taskStatusAtRefStats();
  assert.equal(afterSecond.readSpawns, afterFirst.readSpawns, "a hit spawns no `git show`");
  assert.equal(afterSecond.hits, afterFirst.hits + 1, "the second read is a hit");
  assert.equal(afterSecond.calls, afterFirst.calls + 1, "both calls are counted as status reads");
});

test("C2 — a snapshot pins the oid for its pass only: zero rev-parse inside, fresh read after", (t) => {
  const { root, git } = makeRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  beginTaskStatusRefSnapshot(root, ["develop"]);
  try {
    resetTaskStatusAtRefStats();
    assert.equal(readTaskStatusAtRef(root, "develop", "gap-memo"), "done");
    assert.equal(readTaskStatusAtRef(root, "develop", "gap-memo"), "done");
    assert.equal(taskStatusAtRefStats().refSpawns, 0, "inside the pass the ref is pinned ⇒ no rev-parse");
  } finally {
    endTaskStatusRefSnapshot(root);
  }

  // The pin is SCOPED: a move after `endTaskStatusRefSnapshot` is observed (⛔ the pin must not decay
  // into the ref-name cache this task removed).
  fs.writeFileSync(path.join(root, "tasks", "gap-memo.md"), taskFile("ready"));
  git("add", "-A");
  git("commit", "-qm", "develop: ready");
  assert.equal(readTaskStatusAtRef(root, "develop", "gap-memo"), "ready", "outside the pass the moved ref is re-resolved");
});

test("C3 — one batched primer answers the whole dependency set with zero per-id spawns", (t) => {
  const { root } = makeRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const oid = resolveTaskStatusRefOid(root, "develop");
  assert.ok(oid, "develop resolves to an oid");

  // The batch half: ready-pool-check feeds raw blobs from ONE `cat-file --batch` through the SAME
  // projection the single reader uses, so the two answers cannot disagree.
  const raw = execFileSync("git", ["-C", root, "show", "develop:tasks/gap-memo.md"], { encoding: "utf8" });
  resetTaskStatusAtRefStats();
  const primed = primeTaskStatusAtRefCache(root, "develop", [["gap-memo", statusFromTaskFileRaw(raw)], ["gap-absent", null]]);
  assert.equal(primed, 2, "both ids (present and absent) are primed");

  assert.equal(readTaskStatusAtOid(root, oid, "gap-memo"), "done", "the primed answer is the ref's status");
  assert.equal(readTaskStatusAtOid(root, oid, "gap-absent"), null, "an absent id is primed as null (an answer, not a miss)");
  const stats = taskStatusAtRefStats();
  assert.equal(stats.readSpawns, 0, "⛔ neither read spawned a `git show`");
  assert.equal(stats.hits, 2, "both reads were memo hits");
  assert.equal(stats.batchIds, 2, "the batched ids are counted as a batch, not as spawned reads");
});

test("C1 — the short-circuit is a measurement: true at zero-to-propagate, false in the negative control, false when unmeasurable", (t) => {
  const { root, git } = makeRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git("branch", "author");
  git("checkout", "-q", "author");

  // ① nothing applied + doc branch carries no commit develop lacks ⇒ short-circuited.
  const zero = computeSyncShortCircuit(root, 0, "author");
  assert.equal(zero.rev_list_count, 0, "develop..author is measured as 0");
  assert.equal(zero.short_circuited, true, "zero-to-propagate ⇒ the doc→develop half is skipped");

  // ② NEGATIVE CONTROL: the doc branch does carry a commit develop lacks ⇒ NOT short-circuited (so the
  //    short-circuit is not a constant).
  fs.writeFileSync(path.join(root, "tasks", "gap-memo.md"), taskFile("ready"));
  git("add", "-A");
  git("commit", "-qm", "author: ready");
  const ahead = computeSyncShortCircuit(root, 0, "author");
  assert.equal(ahead.rev_list_count, 1, "develop..author is measured as 1");
  assert.equal(ahead.short_circuited, false, "something to propagate ⇒ the sync is NOT skipped");

  // ③ A promotion WAS applied ⇒ never short-circuited, whatever the count.
  assert.equal(computeSyncShortCircuit(root, 1, "author").short_circuited, false, "an applied promotion is never short-circuited");

  // ④ UNMEASURABLE (⛔ "could not measure" is not "nothing to propagate"): an absent ref ⇒ null count,
  //    and the answer is false — the sync keeps its pre-fix behavior.
  const missing = computeSyncShortCircuit(root, 0, "no-such-branch");
  assert.equal(missing.rev_list_count, null, "an unreadable range is null, not 0");
  assert.equal(missing.short_circuited, false, "an unmeasurable range must not be read as nothing-to-propagate");
});

test("C1 — the production write path reports the reading it used (`sync` block) and still skips nothing it must not", (t) => {
  const { root, git } = makeRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git("branch", "author");
  git("checkout", "-q", "author");

  const result = applyPromotions({ root, tasksDir: path.join(root, "tasks"), develop: "develop" });
  assert.deepEqual(result.applied_promotions, [], "no candidate is eligible ⇒ zero writes (the measured scenario)");
  assert.equal(result.sync.short_circuited, true, "zero promotions + nothing to propagate ⇒ the doc→develop half is skipped");
  assert.equal(result.sync.rev_list_count, 0, "the reading is carried verbatim");
  assert.equal(result.sync.doc_branch, "author", "the runtime-derived doc branch is named in the reading");
  assert.ok(result.git_read_stats, "the status-reader counters travel with the write path's result");
  assert.ok(result.git_read_stats.calls >= 0, "the counters are numbers, never undefined");
});
