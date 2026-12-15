// @test-group engine
// driver-filters-retry-cap.test.mjs — the BOOKKEEPING-COALESCE mechanism
// (tasks/gap-develop-bookkeeping-churn-inflates-fan-in-base-advances: develop 的簿记提交是 fan-in base
// 推进的燃料 —— 合批 + 晋升按可用 suite 槽节流).
//
// The file name is the task's declared Touches carrier (the task body names this path); the mechanism it
// pins is the one that task lands:
//   · `commitTaskFiles`  — N already-written task files land as ONE pathspec-limited commit.
//   · `queueBookkeepingCommit` / `flushBookkeepingCommits` — a round-scoped queue: the derived
//     `## Blocker` note is WRITTEN to disk immediately (board visibility unchanged) but its commit is
//     coalesced with the rest of the round's notes; the flush commits once and advances develop once.
//   · tri-state flush — empty queue (`committed:false, files:[]`) must NOT share a shape with a failed
//     commit (`committed:false, files:[…]`) (硬规则 3b).
//   · `throttlePromotionsBySuiteSlots` — available-suite-slot reading decides how many todo→ready
//     promotions this round performs; 0 available ⇒ promote NOTHING and NAME every deferred candidate.
//
// Run: scripts/test.sh plugin/test/driver-filters-retry-cap.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";

import { commitTaskFile, commitTaskFiles } from "../scripts/task-ops.ts";
import {
  queueBookkeepingCommit,
  pendingBookkeepingFiles,
  flushBookkeepingCommits,
  clearBookkeepingQueue,
  bookkeepingBatchMessage,
  classifyBookkeepingMessage,
  markNeedsHuman,
} from "../scripts/driver-filters.ts";
import { projectBlockerToTaskRecord } from "../scripts/worker-driver.ts";
import {
  applyPromotions,
  availableSuiteSlots,
  throttlePromotionsBySuiteSlots,
} from "../scripts/ready-pool-check.ts";
import {
  makeWorkspace,
  writeTask,
  dispatchableBody,
} from "./helpers/slot-refill-harness.mjs";

/** A real git repo shaped like production: `develop` is the write target, the checkout sits on a
 *  doc-only branch (`author`) the way the main checkout does. */
function makeRepo(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `bookkeeping-${Date.now()}-`));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q", "-b", "develop", ".");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  for (const id of ["gap-a", "gap-b", "gap-c"]) {
    fs.writeFileSync(path.join(root, "tasks", `${id}.md`), `---\nid: ${id}\nstatus: ready\n---\n\n## AC\n\n- [ ] x\n`);
  }
  git("add", ".");
  git("commit", "-q", "-m", "init");
  git("checkout", "-q", "-b", "author");
  return { root, git };
}

const commitCount = (git) => Number(git("rev-list", "--count", "HEAD"));

test("commitTaskFiles: N written task files land as ONE commit (the single-file form is unchanged)", (t) => {
  const { root, git } = makeRepo(t);
  for (const id of ["gap-a", "gap-b", "gap-c"]) {
    fs.appendFileSync(path.join(root, "tasks", `${id}.md`), "\nchanged\n");
  }
  const before = commitCount(git);
  const ok = commitTaskFiles(root, ["tasks/gap-a.md", "tasks/gap-b.md", "tasks/gap-c.md"], "tasks: 簿记合批 3 个任务");
  assert.equal(ok, true, "the batch commit landed");
  assert.equal(commitCount(git), before + 1, "ONE commit for THREE files");
  const files = git("show", "--name-only", "--format=", "HEAD").split("\n").filter(Boolean).sort();
  assert.deepEqual(files, ["tasks/gap-a.md", "tasks/gap-b.md", "tasks/gap-c.md"], "all three paths are in the one commit");

  // single-file form still lands one commit (delegation did not change its contract)
  fs.appendFileSync(path.join(root, "tasks", "gap-a.md"), "\nagain\n");
  const b2 = commitCount(git);
  assert.equal(commitTaskFile(root, "tasks/gap-a.md", "tasks: gap-a 单条"), true);
  assert.equal(commitCount(git), b2 + 1);
});

test("commitTaskFiles: pathspec-limited — a concurrent unrelated dirty path is NOT swept into the batch", (t) => {
  const { root, git } = makeRepo(t);
  fs.appendFileSync(path.join(root, "tasks", "gap-a.md"), "\nqueued\n");
  fs.writeFileSync(path.join(root, "UNRELATED.txt"), "must stay out\n");
  assert.equal(commitTaskFiles(root, ["tasks/gap-a.md"], "tasks: 簿记合批 1 个任务"), true);
  const files = git("show", "--name-only", "--format=", "HEAD").split("\n").filter(Boolean);
  assert.deepEqual(files, ["tasks/gap-a.md"], "only the declared path entered the commit");
  assert.match(git("status", "--porcelain"), /UNRELATED\.txt/, "the unrelated file is still untracked");
});

test("flushBookkeepingCommits: empty queue is a DISTINCT reading from a failed commit (硬规则 3b)", (t) => {
  const { root } = makeRepo(t);
  clearBookkeepingQueue(root);
  const empty = flushBookkeepingCommits(root);
  assert.deepEqual(empty, { committed: false, files: [], message: null }, "empty ⇒ no files, no message");
  // failure arm: a queue holding a path that git cannot commit (outside the repo tree)
  assert.equal(queueBookkeepingCommit("/nonexistent-bookkeeping-root", "tasks/x.md", "tasks: x"), true);
  const failed = flushBookkeepingCommits("/nonexistent-bookkeeping-root");
  assert.equal(failed.committed, false);
  assert.deepEqual(failed.files, ["tasks/x.md"], "a failure keeps the files visible (⛔ not confused with empty)");
  clearBookkeepingQueue("/nonexistent-bookkeeping-root");
});

test("flushBookkeepingCommits: the round's notes land as ONE commit and develop advances ONCE", (t) => {
  const { root, git } = makeRepo(t);
  clearBookkeepingQueue(root);
  const developBefore = git("rev-parse", "develop");
  for (const id of ["gap-a", "gap-b", "gap-c"]) {
    fs.appendFileSync(path.join(root, "tasks", `${id}.md`), `\nnote ${id}\n`);
    assert.equal(queueBookkeepingCommit(root, `tasks/${id}.md`, `tasks: ${id} 记录未落地原因（worker exited-not-landed）`), true);
  }
  assert.deepEqual(pendingBookkeepingFiles(root).length, 3, "three notes queued, none committed yet");
  assert.equal(git("rev-parse", "HEAD"), git("rev-parse", "develop"), "no commit happened before the flush");
  assert.match(bookkeepingBatchMessage(root), /簿记合批 3 个任务/, "batch message names the count");
  assert.equal(classifyBookkeepingMessage("tasks: gap-a 记录未落地原因（worker exited-not-landed）"), "记录未落地原因");
  assert.equal(classifyBookkeepingMessage("tasks: gap-a 清除未落地原因（已落地）"), "清除未落地原因");

  const flushed = flushBookkeepingCommits(root);
  assert.equal(flushed.committed, true);
  assert.equal(flushed.files.length, 3);
  assert.equal(commitCount(git), 2, "init + exactly ONE batch commit for the three notes");
  assert.deepEqual(pendingBookkeepingFiles(root), [], "the queue is cleared by a successful flush");
  assert.equal(git("rev-parse", "develop"), git("rev-parse", "author"), "develop advanced to the batch commit (one base advance, not three)");
  assert.notEqual(git("rev-parse", "develop"), developBefore);
  // every id is still grep-able in the single commit subject (evidence not merged away)
  const subject = git("log", "-1", "--format=%s");
  for (const id of ["gap-a", "gap-b", "gap-c"]) assert.match(subject, new RegExp(id));
});

test("projectBlockerToTaskRecord(deferCommit): writes the note to DISK immediately, commits nothing until the flush", (t) => {
  const { root, git } = makeRepo(t);
  clearBookkeepingQueue(root);
  const reason = "suite red: plugin/test/x.test.mjs（step=suite）";
  const headBefore = git("rev-parse", "HEAD");
  const note = projectBlockerToTaskRecord(root, "gap-a", "exited-not-landed", reason, { ts: "2026-12-15T00:00:00.000Z" }, { deferCommit: true });
  // gap-goal918-blockernote-replays-stale-status-unlands-landed-task: the result now ALSO carries the
  // named status-source reading (AC5's `statusPreserved`). The four original values are unchanged.
  assert.deepEqual(
    { ok: note.ok, changed: note.changed, committed: note.committed, queued: note.queued },
    { ok: true, changed: true, committed: false, queued: true },
    "queued=true is a THIRD value: 写盘已完成、提交待合批（⛔ 不与提交失败同形）",
  );
  assert.equal(note.statusPreserved, true, "the note did NOT change status: (AC2 of gap-goal918-…-unlands-landed-task)");
  assert.equal(note.statusSource, "merge-target", "status came from develop, not from the (possibly stale) checkout copy");
  assert.equal(note.mergeTargetStatus, "ready");
  assert.equal(note.refusal, null);
  // visibility is unchanged: the board (disk) carries the reason the instant the worker exits
  assert.match(fs.readFileSync(path.join(root, "tasks", "gap-a.md"), "utf8"), /## Blocker/);
  assert.equal(git("rev-parse", "HEAD"), headBefore, "no commit yet");

  // a second task's note in the SAME round coalesces with the first
  assert.equal(projectBlockerToTaskRecord(root, "gap-b", "exited-not-landed", "merge conflict in code/x.ts", {}, { deferCommit: true }).queued, true);
  const flushed = flushBookkeepingCommits(root);
  assert.equal(flushed.committed, true);
  assert.deepEqual(flushed.files.sort(), ["tasks/gap-a.md", "tasks/gap-b.md"]);
  assert.equal(commitCount(git), 2, "init + ONE commit for the whole round, two notes");

  // EVIDENCE NOT LOST: the full reason text is still in the task body AND in the batch commit's diff
  assert.match(fs.readFileSync(path.join(root, "tasks", "gap-a.md"), "utf8"), new RegExp(reason.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  const diff = git("show", "--format=", "HEAD");
  assert.match(diff, /suite red: plugin\/test\/x\.test\.mjs/);
  assert.match(diff, /merge conflict in code\/x\.ts/);
});

test("throttlePromotionsBySuiteSlots: available=0 ⇒ promote NOTHING and NAME every deferred candidate (AC4 negative control)", () => {
  const promotions = [{ id: "gap-a" }, { id: "gap-b" }, { id: "gap-c" }];
  const zero = throttlePromotionsBySuiteSlots(promotions, { evaluated: true, slots: 1, held: 1, available: 0 });
  assert.deepEqual(zero.promote, [], "no candidate is flipped when no suite slot is free");
  assert.deepEqual(zero.deferred.map((d) => d.id), ["gap-a", "gap-b", "gap-c"], "every deferred candidate is NAMED");
  assert.match(zero.deferred[0].reason, /no-suite-slot/, "the reason is a reading (S/held), not a constant");

  const one = throttlePromotionsBySuiteSlots(promotions, { evaluated: true, slots: 2, held: 1, available: 1 });
  assert.deepEqual(one.promote.map((p) => p.id), ["gap-a"]);
  assert.deepEqual(one.deferred.map((d) => d.id), ["gap-b", "gap-c"]);

  const all = throttlePromotionsBySuiteSlots(promotions, { evaluated: true, slots: 4, held: 0, available: 4 });
  assert.equal(all.promote.length, 3);
  assert.deepEqual(all.deferred, []);

  // unreadable slot reading ⇒ conservative arm, ⛔ NOT the same shape as "slots free"
  const unknown = throttlePromotionsBySuiteSlots(promotions, { evaluated: false, slots: null, held: null, available: null });
  assert.deepEqual(unknown.promote, []);
  assert.deepEqual(unknown.deferred.map((d) => d.reason), Array(3).fill("suite-slot-not-evaluated"));
});

test("availableSuiteSlots: a HELD suite slot is visible in the reading (negative control is falsifiable)", async (t) => {
  const { root, git } = makeRepo(t);
  const base = path.join(root, git("rev-parse", "--git-common-dir"), "full-suite.lock");
  fs.mkdirSync(path.dirname(base), { recursive: true });
  const free = availableSuiteSlots(root);
  assert.equal(free.evaluated, true);
  assert.equal(free.held, 0);
  assert.equal(free.available, free.slots, "all S slots are free before anyone holds one");
  // hold slot .0 with the SAME primitive scripts/test.sh uses (flock on the slot path)
  const holder = spawn("flock", [`${base}.0`, "sleep", "10"], { stdio: "ignore" });
  t.after(() => { try { holder.kill("SIGKILL"); } catch { /* already gone */ } });
  const deadline = Date.now() + 5000;
  let held = 0;
  while (Date.now() < deadline) {
    held = availableSuiteSlots(root).held;
    if (held > 0) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(held, 1, "the held slot is measured (probeLockHeld), ⛔ fail-open blind spot");
  assert.equal(availableSuiteSlots(root).available, Math.max(0, free.slots - 1));
});

test("applyPromotions(suiteSlotThrottle): 0 free slots ⇒ nothing is flipped and the round NAMES the deferred candidates", async (t) => {
  const root = makeWorkspace("throttle-zero");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // a real git repo (suiteLockBase resolves through git-common-dir; the slot paths live in .git/)
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q", "-b", "develop", ".");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  // Two promotable todos (dispatchableBody clears the four-artifact gate; see slot-refill-s12). The
  // stock AC item is 36 non-whitespace chars — below the author→ready gate's MIN_SECTION_CHARS=40 —
  // so lengthen it exactly as that precedent does.
  const longAc = (body) => body.replace(
    "- [ ] an AC item that is long enough",
    "- [ ] a sufficiently long acceptance criterion item that clears the four-artifact author gate",
  );
  writeTask(root, "gap-t1", { status: "todo", labels: ["gap"], body: longAc(dispatchableBody(["- code/t1.ts (new)"])) });
  writeTask(root, "gap-t2", { status: "todo", labels: ["gap"], body: longAc(dispatchableBody(["- code/t2.ts (new)"])) });
  git("add", ".");
  git("commit", "-q", "-m", "init");
  git("checkout", "-q", "-b", "author");
  const base = { tasksDir: path.join(root, "tasks"), root, cap: 3, floorMult: 1 };

  // control arm: throttle OFF ⇒ the pre-change behavior (both promote) is preserved
  const off = applyPromotions({ ...base });
  assert.equal(off.suite_slots, null, "throttle not requested ⇒ suite_slots is null (⛔ not [] )");
  assert.deepEqual(off.deferred_promotions, []);
  assert.equal(off.applied_promotions.length, 2);
  // put them back to todo for the throttle arm
  for (const id of ["gap-t1", "gap-t2"]) {
    const f = path.join(root, "tasks", `${id}.md`);
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^status:\s*ready$/m, "status: todo"));
  }
  // throttle ON with every slot held: S slots, all held ⇒ available 0
  const free = availableSuiteSlots(root);
  assert.equal(free.evaluated, true);
  const slotBase = suiteBase(root);
  fs.mkdirSync(path.dirname(slotBase), { recursive: true });
  const holders = [];
  for (let i = 0; i < free.slots; i += 1) {
    holders.push(spawn("flock", [`${slotBase}.${i}`, "sleep", "15"], { stdio: "ignore" }));
  }
  t.after(() => { for (const h of holders) { try { h.kill("SIGKILL"); } catch { /* gone */ } } });
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && availableSuiteSlots(root).available !== 0) {
    await new Promise((r) => setTimeout(r, 50));
  }
  const held = availableSuiteSlots(root);
  assert.equal(held.available, 0, "precondition: no suite slot is free");

  const on = applyPromotions({ ...base, suiteSlotThrottle: true });
  assert.equal(on.suite_slots.available, 0);
  assert.deepEqual(on.applied_promotions, [], "AC4: nothing is flipped when the suite is saturated");
  assert.deepEqual(on.deferred_promotions.map((d) => d.id).sort(), ["gap-t1", "gap-t2"], "the deferred candidates are NAMED in the round");
  for (const id of ["gap-t1", "gap-t2"]) {
    assert.match(fs.readFileSync(path.join(root, "tasks", `${id}.md`), "utf8"), /^status:\s*todo$/m, `${id} still todo`);
  }
});

function suiteBase(root) {
  let commonDir = ".git";
  try {
    commonDir = execFileSync("git", ["rev-parse", "--git-common-dir"], { cwd: root, encoding: "utf8" }).trim() || ".git";
  } catch { /* non-git root ⇒ suite-lock-slots' own fallback */ }
  return path.join(path.resolve(root, commonDir), "full-suite.lock");
}

// ── 写入面的【状态来源】：注记/flip 不得改变 landed 的 status ───────────────────────────────────────
//
// gap-goal918-blockernote-replays-stale-status-unlands-landed-task: `projectBlockerToTaskRecord` was a
// whole-file read-modify-write of the MAIN-CHECKOUT copy — it echoed `split.frontmatterRaw` (including
// `status:`) back and propagated it to develop. When the checkout lags develop, that `status:` is the
// previous round's value ⇒ a "记录未落地原因" note knocked a task the fan-in had just flipped to `done`
// back to `ready` (62 note commits / 61 writing `ready` / 30 fan-in resets in the AC-973 window).
// The fix takes `status:` from the MERGE TARGET instead, and fails closed (named reason) when it cannot
// be read. `markNeedsHuman` gets the same source for its `status ∈ {todo,ready}` admission judgment.

/** Put `id` at `status` on `develop` and leave the checkout on `author` holding a DIFFERENT (stale)
 *  status — the live defect's exact input shape: develop has the truth, the checkout has yesterday's. */
function divergeCheckoutFromDevelop(t, root, git, id, { developStatus, checkoutStatus }) {
  git("checkout", "-q", "develop");
  fs.writeFileSync(
    path.join(root, "tasks", `${id}.md`),
    `---\nid: ${id}\nstatus: ${developStatus}\n---\n\n## AC\n\n- [x] x\n`,
  );
  git("add", "--", `tasks/${id}.md`);
  git("commit", "-q", "-m", `fan-in: ${id} ${developStatus}`);
  git("checkout", "-q", "author");
  fs.writeFileSync(
    path.join(root, "tasks", `${id}.md`),
    `---\nid: ${id}\nstatus: ${checkoutStatus}\n---\n\n## AC\n\n- [ ] x\n`,
  );
  return root;
}

test("projectBlockerToTaskRecord: the note does NOT replay a stale status — merge target wins (AC2 正臂)", (t) => {
  const { root, git } = makeRepo(t);
  clearBookkeepingQueue(root);
  divergeCheckoutFromDevelop(t, root, git, "gap-a", { developStatus: "done", checkoutStatus: "ready" });
  assert.match(
    fs.readFileSync(path.join(root, "tasks", "gap-a.md"), "utf8"),
    /^status:\s*ready$/m,
    "precondition: the checkout copy is the stale pre-landing one (the defect's input)",
  );

  const note = projectBlockerToTaskRecord(
    root,
    "gap-a",
    "exited-not-landed",
    "suite red: plugin/test/x.test.mjs（step=suite）",
    { ts: "2026-12-15T00:00:00.000Z" },
    { deferCommit: true },
  );
  const written = fs.readFileSync(path.join(root, "tasks", "gap-a.md"), "utf8");
  assert.match(written, /^status:\s*done$/m, "the landed flip SURVIVES the note (⛔ ready replayed from the stale checkout)");
  assert.match(written, /## Blocker/, "and the Blocker channel still works (§ the channel is not sacrificed)");
  assert.match(written, /suite red: plugin\/test\/x\.test\.mjs/, "the reason is still visible on the board");
  assert.equal(note.statusPreserved, true, "the named reading AC5 measures");
  assert.equal(note.statusSource, "merge-target");
  assert.equal(note.mergeTargetStatus, "done");
  assert.equal(note.refusal, null);
});

test("projectBlockerToTaskRecord: merge-target status unreadable ⇒ fail-closed, NAMED, nothing written (AC2)", (t) => {
  // A repo WITHOUT the merge target ref (git init's default branch only): the status cannot be read.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `bookkeeping-nomt-${Date.now()}-`));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q", ".");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  const body = `---\nid: gap-a\nstatus: ready\n---\n\n## AC\n\n- [ ] x\n`;
  fs.writeFileSync(path.join(root, "tasks", "gap-a.md"), body);
  git("add", ".");
  git("commit", "-q", "-m", "init");

  const note = projectBlockerToTaskRecord(root, "gap-a", "exited-not-landed", "suite red", {}, { deferCommit: true });
  assert.equal(note.ok, false, "refused — ⛔ not silently carried over");
  assert.equal(note.changed, false);
  assert.equal(note.statusPreserved, false, "a refusal is its OWN value (⛔ 与 true 同形)");
  assert.match(note.refusal, /^merge-target-status-unreadable: merge-target-ref-unresolvable\(develop\)$/);
  assert.equal(
    fs.readFileSync(path.join(root, "tasks", "gap-a.md"), "utf8"),
    body,
    "⛔ no write at all: neither the stale status nor a null was written back",
  );
});

test("markNeedsHuman: merge target says done ⇒ refuse — a landed task is never turned needs-human (AC3)", (t) => {
  const { root, git } = makeRepo(t);
  divergeCheckoutFromDevelop(t, root, git, "gap-a", { developStatus: "done", checkoutStatus: "ready" });
  const res = markNeedsHuman(root, "gap-a", "worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）");
  assert.equal(res.ok, false, "refused");
  assert.equal(res.reason, "merge-target-status-done", "the NAMED reason carries the value develop actually has");
  assert.match(
    fs.readFileSync(path.join(root, "tasks", "gap-a.md"), "utf8"),
    /^status:\s*ready$/m,
    "the stale checkout copy is NOT rewritten to needs-human",
  );
});

test("markNeedsHuman POSITIVE CONTROL: merge target says ready ⇒ the flip still happens (AC3 negative control)", (t) => {
  const { root, git } = makeRepo(t);
  divergeCheckoutFromDevelop(t, root, git, "gap-b", { developStatus: "ready", checkoutStatus: "ready" });
  const res = markNeedsHuman(root, "gap-b", "reason");
  assert.equal(res.ok, true, "a genuinely-ready task still flips (the guard is not a blanket refusal)");
  assert.match(fs.readFileSync(path.join(root, "tasks", "gap-b.md"), "utf8"), /^status:\s*needs-human$/m);
});
