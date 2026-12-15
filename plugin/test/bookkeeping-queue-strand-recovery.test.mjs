// @test-group engine
// bookkeeping-queue-strand-recovery.test.mjs — the BOOKKEEPING COALESCE QUEUE must survive the process
// (tasks/gap-meta-flushbookkeepingcommits).
//
// THE DEFECT THIS PINS: `queueBookkeepingCommit` writes the derived `## Blocker` annotation to the task
// file FIRST and held the "this path still owes a commit" fact only in a module-level `Map`. A driver
// that exits / restarts between the write and `flushBookkeepingCommits` loses the queue while the dirty
// file stays on disk — and then there is NO surviving object that remembers the file owes a commit.
// `take-develop`'s dirty-tree guard refuses doc→develop on every tick (and the refusal is debounced, so
// it stops even re-logging). Live carrier of the wedge:
// `tasks/gap-routine-semantic-dedup-scan-write-state-unguarded-on-full-suite-state.md` — tracked-dirty
// with exactly a cleared `## Blocker` section, and the single `offendingPaths` entry of the
// 2026-12-15T02:49:33Z refusal.
//
// THE JUDGMENT (one command, runnable): clear a `## Blocker` section into a task file, then drop ALL
// in-memory queue state (a FRESH module instance — the module-level `Map` is brand new and empty, which
// is exactly the state a restarted driver starts from), and the stranded path must still end up
// committed: `git status --porcelain -- tasks/` empty.
//
// ⛔ The queue is not a second source of truth: the task body on disk remains the only truth (the write
// happens before the enqueue). The carrier only records WHICH paths still owe a commit — the bookkeeping
// fact whose loss is this task's Finding.
//
// Run: scripts/test.sh plugin/test/bookkeeping-queue-strand-recovery.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  BOOKKEEPING_QUEUE_REL,
  clearBookkeepingQueue,
  flushBookkeepingCommits,
  pendingBookkeepingFiles,
  queueBookkeepingCommit,
} from "../scripts/driver-filters.ts";
import { projectBlockerToTaskRecord } from "../scripts/worker-driver.ts";

/** Absolute path of the module under test — the fresh-instance import below must name the SAME file. */
const DRIVER_FILTERS_PATH = fileURLToPath(new URL("../scripts/driver-filters.ts", import.meta.url));

/** A task body that CARRIES a `## Blocker` section (the exited-not-landed annotation a previous round
 *  projected), so the `completed` projection has something to clear — the live carrier's exact shape. */
const TASK_WITH_BLOCKER = `---
id: gap-a
status: ready
---

## AC

- [ ] x

## Blocker

**2026-12-15T00:00:00.000Z — worker 未落地（exited-not-landed）**

- 未落地原因：suite red: plugin/test/x.test.mjs（step=suite）
`;

/** A real git repo shaped like production: `develop` is the write target, the checkout sits on a
 *  doc-only branch (`author`) the way the main checkout does. Same shape as
 *  driver-filters-retry-cap.test.mjs's makeRepo (the two files pin two halves of one mechanism). */
function makeRepo(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `bookkeeping-strand-${Date.now()}-`));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q", "-b", "develop", ".");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  fs.writeFileSync(path.join(root, "tasks", "gap-a.md"), TASK_WITH_BLOCKER);
  git("add", ".");
  git("commit", "-q", "-m", "init");
  git("checkout", "-q", "-b", "author");
  return { root, git };
}

/** The one reading this whole file is about: is any task file still tracked-dirty? */
const dirtyTasks = (git) => git("status", "--porcelain", "--", "tasks/");

/** Progressive counter so two fresh instances in one process never collide on the cache-busting query. */
let freshSeq = 0;

/** Drop ALL in-process queue state by importing a BRAND NEW module instance.
 *
 *  WHY a cache-busting dynamic import rather than `clearBookkeepingQueue`: clearing the map is what the
 *  OLD implementation would also have "survived", so it would pass vacuously. The defect is that the
 *  queue's only holder was a module-level `Map`; a fresh module instance has a brand new empty one —
 *  structurally identical to the first statement of a restarted driver process. (The disk carrier is
 *  shared, which is exactly the point: it is the only thing that crosses the boundary.) */
async function freshDriverFilters() {
  freshSeq += 1;
  return import(`${DRIVER_FILTERS_PATH}?strand-recovery=${process.pid}-${freshSeq}`);
}

test("a stranded bookkeeping write is RECOVERED by a fresh process: the queue survives the driver", async (t) => {
  const { root, git } = makeRepo(t);
  clearBookkeepingQueue(root);

  // ── the worker-exit point: the derived annotation is WRITTEN immediately, its commit is queued ──
  const note = projectBlockerToTaskRecord(
    root,
    "gap-a",
    "completed",
    null,
    { ts: "2026-12-15T03:10:00.000Z" },
    { deferCommit: true },
  );
  assert.deepEqual(
    { ok: note.ok, changed: note.changed, committed: note.committed, queued: note.queued },
    { ok: true, changed: true, committed: false, queued: true },
    "写盘已完成、提交待合批（⛔ 不与提交失败同形）",
  );
  // Board visibility is unchanged: the clearing is on disk the instant the worker exits…
  assert.doesNotMatch(
    fs.readFileSync(path.join(root, "tasks", "gap-a.md"), "utf8"),
    /## Blocker/,
    "the derived annotation was cleared on disk",
  );
  // …and that is precisely the stranded state: written, not committed.
  assert.notEqual(dirtyTasks(git), "", "the task file is tracked-dirty — the pre-restart state");

  // ── the driver dies here. Everything the process held in memory is gone. ──
  const fresh = await freshDriverFilters();
  assert.deepEqual(
    fresh.pendingBookkeepingFiles(root),
    ["tasks/gap-a.md"],
    "the queue itself crossed the process boundary (⛔ an empty map = the Finding)",
  );

  // ── the next process's startup / round-end flush ──
  const flushed = fresh.flushBookkeepingCommits(root);
  assert.equal(flushed.committed, true, "the stranded write finally lands a commit");
  assert.deepEqual(flushed.files, ["tasks/gap-a.md"]);
  assert.equal(dirtyTasks(git), "", "git status --porcelain -- tasks/ is EMPTY ⇒ doc→develop is not wedged");
  // the recovery is a real commit, not a checkout: it is in history
  assert.match(git("log", "-1", "--format=%s"), /gap-a/);
  assert.deepEqual(fresh.pendingBookkeepingFiles(root), [], "a successful flush empties the queue");
  assert.equal(
    fs.existsSync(path.join(root, BOOKKEEPING_QUEUE_REL)),
    false,
    "and removes the on-disk carrier (a stale carrier would be re-read forever)",
  );
});

test("NEGATIVE CONTROL — without the on-disk carrier a fresh process recovers NOTHING", async (t) => {
  const { root, git } = makeRepo(t);
  clearBookkeepingQueue(root);

  projectBlockerToTaskRecord(
    root,
    "gap-a",
    "completed",
    null,
    { ts: "2026-12-15T03:10:00.000Z" },
    { deferCommit: true },
  );
  assert.notEqual(dirtyTasks(git), "", "the same stranded state as the arm above");

  // Simulate the OLD implementation: the queue lives ONLY in the (now gone) process's memory.
  fs.rmSync(path.join(root, BOOKKEEPING_QUEUE_REL), { force: true });

  const fresh = await freshDriverFilters();
  assert.deepEqual(
    fresh.pendingBookkeepingFiles(root),
    [],
    "a memory-only queue reads back EMPTY from a fresh process — 硬规则 3b: the recovery is gone, not 'never needed'",
  );
  const flushed = fresh.flushBookkeepingCommits(root);
  assert.equal(flushed.committed, false, "nothing is recoverable");
  assert.notEqual(
    dirtyTasks(git),
    "",
    "the task file stays dirty ⇒ the criterion above is FALSIFIABLE (it reds when the carrier is removed)",
  );
});

test("a queued path that no longer owes a commit LEAVES the queue (⛔ no permanent wedge)", async (t) => {
  const { root, git } = makeRepo(t);
  clearBookkeepingQueue(root);

  // A stale entry from a PREVIOUS process, whose file has since been reverted (`git checkout -- tasks/`).
  // The file is clean — `git commit -- tasks/gap-a.md` would be "nothing to commit" on every single round.
  assert.equal(queueBookkeepingCommit(root, "tasks/gap-a.md", "tasks: gap-a 清除未落地原因（已落地）"), true);
  assert.deepEqual(pendingBookkeepingFiles(root), ["tasks/gap-a.md"]);
  assert.equal(dirtyTasks(git), "", "the path is genuinely clean (nothing to commit)");

  const fresh = await freshDriverFilters();
  const flushed = fresh.flushBookkeepingCommits(root);
  assert.deepEqual(
    flushed,
    { committed: false, files: [], message: null },
    "干净路径 ⇒ 无物可提交（⛔ 不是提交失败 —— 否则整批失败每一轮重演，比原缺陷更硬的永久 wedge）",
  );
  assert.deepEqual(fresh.pendingBookkeepingFiles(root), [], "the clean entry left the queue");
  assert.equal(
    fs.existsSync(path.join(root, BOOKKEEPING_QUEUE_REL)),
    false,
    "and the carrier was removed — not left behind to be re-read next round",
  );
});

test("the queue is APPEND-ONLY on disk: two processes' entries coalesce into ONE commit", async (t) => {
  const { root, git } = makeRepo(t);
  clearBookkeepingQueue(root);
  fs.writeFileSync(path.join(root, "tasks", "gap-b.md"), "---\nid: gap-b\nstatus: ready\n---\n\n## AC\n\n- [ ] y\n");
  git("add", "tasks/gap-b.md");
  git("commit", "-q", "-m", "tasks: gap-b 登记");

  const before = Number(git("rev-list", "--count", "HEAD"));

  // process 1 enqueues gap-a, then dies
  assert.equal(queueBookkeepingCommit(root, "tasks/gap-a.md", "tasks: gap-a 清除未落地原因（已落地）"), true);
  const fresh = await freshDriverFilters();
  // process 2 enqueues gap-b on top of the entry it inherited from disk
  fs.appendFileSync(path.join(root, "tasks", "gap-b.md"), "\nnote\n");
  assert.equal(fresh.queueBookkeepingCommit(root, "tasks/gap-b.md", "tasks: gap-b 记录未落地原因（worker exited-not-landed）"), true);
  assert.deepEqual(
    fresh.pendingBookkeepingFiles(root).sort(),
    ["tasks/gap-a.md", "tasks/gap-b.md"],
    "process 1's entry was NOT lost by process 2's append",
  );

  fs.appendFileSync(path.join(root, "tasks", "gap-a.md"), "\nnote\n");
  const flushed = fresh.flushBookkeepingCommits(root);
  assert.equal(flushed.committed, true);
  assert.equal(Number(git("rev-list", "--count", "HEAD")), before + 1, "ONE commit for both rounds' notes");
  const files = git("show", "--name-only", "--format=", "HEAD").split("\n").filter(Boolean).sort();
  assert.deepEqual(files, ["tasks/gap-a.md", "tasks/gap-b.md"]);
  assert.equal(dirtyTasks(git), "");
});
