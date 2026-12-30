// @test-group engine
// driver-filters.test.mjs — AC152 (tasks/gap-ac152-filter-composable-predicate-list): the dispatch-pre-
// filter is a COMPOSABLE PREDICATE LIST shared by the two task-processing drivers (worker / promotion),
// not a per-kind private branch. The five predicates (notInFlight / depsSatisfied / touchesDisjointOrAged /
// retryCapNotExhausted / notNeedsHuman) are elements of ONE list (TASK_FILTERS); both drivers consume it
// via applyTaskFilters. AC1 falsifiable: adding a new predicate to BOTH drivers must be a ONE-place change
// (append to TASK_FILTERS); if it required editing both driver files ⇒ false.
//
// Run: scripts/test.sh plugin/test/driver-filters.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  TASK_FILTERS,
  applyTaskFilters,
  makeFilterContext,
  computeDispatchExclusion,
  allDepsDone,
  judgeDeps,
  judgeDepStatus,
  readTaskStatus,
  readTaskStatusAtRef,
  markNeedsHuman,
  applyNeedsHumanTransition,
  reconcileNeedsHumanWithDisk,
  WORKER_OUTCOME_REL,
  propagateDocBranchToDevelop,
  resolveStatusPriority,
  DOC_DEVELOP_SYNC_EVENT_REL,
  STATUS_PRIORITY,
  syncDevelopToDoc,
  docBranchForkedFromDevelop,
  syncDocDevelopBidirectional,
  discardedCommitsAreDisposable,
  // gap-doc-develop-discard-patch-recovery-handle（人 2026-12-12 裁定 = 选项 A + 恢复把手）：
  // 终局解丢弃 tasks//goals/ 提交前写 `.quay/doc-develop-sync-archive/<ts>.patch`，事件用 archivePatch 引用。
  takeDevelopDiscardingDoc,
  archiveDiscardedBoardCommits,
  DISCARD_ARCHIVE_DIR_REL,
  // gap-develop-sync-take-develop-reset-hard-wipes-uncommitted-tracked-edits-in-shared-checkout:
  // 终局解的【工作树】守卫（reset --hard 除丢提交外还静默丢工作树状态）。
  workingTreeDirtiness,
  parsePorcelain,
  // gap-ac991-report-refresh-producer-not-on-production-surface：已跟踪脏文件的【可弃性】判别
  // （盘上字节 == develop 侧字节 ⇒ 覆盖它零信息损失；有独有内容 ⇒ 逐字保留 2026-11-06 的拒绝）。
  partitionTrackedDirt,
  worktreeMatchesRef,
  // gap-task-status-events-contract-v1 AC(d): the second status writer this file owns (the
  // develop↔doc determinism alignment) is reached through this exported entry.
  semanticSyncDocToDevelop,
  // gap-status-sync-priority-drops-superseded-resurrects-or-loses-retired-tasks: the status-divergence
  // scanner + its three distinguishable result kinds (aligned / terminal-tie / not-evaluated).
  collectStatusAlignments,
  UNKNOWN_STATUS_PREFIX,
  TERMINAL_TASK_STATUSES,
  isTerminalTaskStatus,
  assertStatusPriorityCoversVocabulary,
  // gap-suite-infra-abort-retry-budget（AC4/AC5）：infra 预算的两个读面（resolve 代际边界 +
  // outcome 记账行）。单一真相源在本文件 ⇒ 测试从这里 import，⛔ 不从 worker-driver 反向取。
  readResolveGenerationBoundary,
  exitedNotLandedOutcomeRecords,
} from "../scripts/driver-filters.ts";
// 生产写入器（⛔ 测试不手搓状态事件的 jsonl 形状）：边界身份三键必须由真实 carrier 产生。
import { appendTaskStatusEvent } from "../../packages/quay/src/domain/task-transition.ts";
import { TASK_STATUSES } from "../scripts/task-status.ts";
import { readTaskStatus as workerReadTaskStatus } from "../scripts/worker-driver.ts";
// gap-superseded-dependency-blocks-dispatch-forever AC7: the relation-edge judgment that lives in
// ready-pool-check (parent edge + depends_on edge share ONE reading) — imported here so the NOVEL
// retired-dependency shapes (multiple superseded / superseded-as-parent) get their own assertions.
import { depsReadinessFor } from "../scripts/ready-pool-check.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// 测试夹具的 doc 工作分支名（本仓库自己的命名约定 "author"）。⛔ 测试局部常量，非 shipped kernel——
// 生产代码里该值早已只经 resolveDocBranch 运行时派生（gap-ac226-target-identity-literal-check 消除
// DOC_BRANCH 残量）。
const DOC_BRANCH = "author";

function makeRoot(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `driver-filters-${tag}-`));
  fs.mkdirSync(path.join(dir, "tasks"), { recursive: true });
  return dir;
}

/** 写一个任务文件（fm = frontmatter 文本，body 可选，缺省给一个带【每任务唯一】## Touches 的合法 body）。 */
function writeTask(root, id, fm, body) {
  const b = body ?? `## Proposal\n\nprose\n\n## Touches\n\n- plugin/scripts/own-${id}.ts\n`;
  fs.writeFileSync(path.join(root, "tasks", `${id}.md`), `${fm}\n\n${b}`, "utf8");
}

const ctx = (root, overrides = {}) => makeFilterContext(root, overrides);

/** 跑一条 git 命令（cwd=root，编码 utf8，非零退出抛错）。 */
function git(root, ...args) {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

/** 建一个可提交的 git 临时仓库（git init + user 身份 + tasks/ 目录）。 */
function makeGitRoot(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `driver-filters-git-${tag}-`));
  execFileSync("git", ["init", "-q", dir]);
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "driver-filters-test");
  fs.mkdirSync(path.join(dir, "tasks"), { recursive: true });
  return dir;
}

// ── AC1：五个谓词是一个列表里的元素 ──────────────────────────────────────────────────────────────
//
// ⚠️ 这份五名清单有【第二个 pin】，本注释就是那两个 pin 互相点名的地方
// （gap-ac152-filter-carrier-renamed-criterion-stale，2026-10-17 立）：
// `goals/AC-152-filter-composable-predicate-list.md` 的 `criterion` 里有一份**逐字相同**的
// `want` 数组。两处此前互不知晓 —— 2026-10-16 的合法改名（commit `efb4c8e85`，GOAL-037 / AC-365）
// 把 `touchesDisjoint` 换成 `touchesDisjointOrAged` 时，**测试跟着改了、判据没改**，判据因此
// 静默 stale 了一轮又一轮（`AC-152` verdict: fail ⇒ 连带 `AC-241` 报「unattributable failing
// goal AC(s)」）。⇒ **下次再改这一格的名字，两个 pin 必须同轮一起改。**
// 取假（一条命令可验）：`grep -c 'goals/AC-152' plugin/test/driver-filters.test.mjs` ⇒ ≥1。

test("AC1 — TASK_FILTERS is the single list of the five composable predicates", () => {
  assert.deepEqual(
    TASK_FILTERS.map((f) => f.name),
    ["notInFlight", "depsSatisfied", "touchesDisjointOrAged", "retryCapNotExhausted", "notNeedsHuman"],
    "五个谓词是一个列表里的元素（顺序固定，取假：缺任一名或散落他处 ⇒ 假）",
  );
  assert.equal(new Set(TASK_FILTERS.map((f) => f.name)).size, TASK_FILTERS.length, "names are unique");
});

test("AC1 — worker-driver re-exports the SAME readTaskStatus（两 driver 共用单一实现，非平行副本）", async () => {
  assert.equal(workerReadTaskStatus, readTaskStatus, "worker re-export is the driver-filters function (identity)");
});

// ── allDepsDone ──────────────────────────────────────────────────────────────────────────────────

test("allDepsDone — empty deps ⇒ true; all done ⇒ true; any not-done/missing ⇒ false", () => {
  assert.equal(allDepsDone([], () => null), true, "empty deps = 真无依赖 (not 读不懂)");
  assert.equal(allDepsDone(["a"], (id) => "done"), true);
  assert.equal(allDepsDone(["a", "b"], (id) => (id === "a" ? "done" : "ready")), false, "not-done dep blocks");
  assert.equal(allDepsDone(["a"], () => null), false, "missing dep (statusOf → null) ⇒ fail-closed");
});

// ── judgeDeps / judgeDepStatus — the THREE-VALUE kernel (gap-superseded-dependency-blocks-───────
// dispatch-forever). WHY the boolean was not enough (硬规则 3b): `superseded` is a TERMINAL status —
// a prerequisite a human ruling RETIRED. A `depends_on` edge pointing at it could never be flipped to
// done by any future event, so pre-fix the depending task's `depsReady` was permanently false and
// read EXACTLY like "the prerequisite simply hasn't happened yet" (production: 260+ consecutive
// promotion rounds of `unfixable:["depsReady=false"]`). The boolean is the projection; the three
// disjoint sets are the READING. ⛔ The fix must not be "non-done ⇒ true": ready/todo/needs-human and
// an UNREADABLE status (null) all stay blocking.

test("judgeDepStatus — done / superseded / blocking are three DISTINCT values; unreadable is blocking", () => {
  assert.equal(judgeDepStatus("done"), "done");
  assert.equal(judgeDepStatus("superseded"), "superseded", "retired is its own value, not done and not blocking");
  assert.equal(judgeDepStatus("ready"), "blocking");
  assert.equal(judgeDepStatus("todo"), "blocking");
  assert.equal(judgeDepStatus("needs-human"), "blocking");
  assert.equal(judgeDepStatus(null), "blocking", "读不懂 ⇒ blocking (fail-closed, never done/superseded)");
  assert.equal(judgeDepStatus(""), "blocking", "junk token ⇒ blocking");
  assert.equal(judgeDepStatus("in-progress"), "blocking", "unknown word ⇒ blocking");
});

test("judgeDeps — superseded dep no longer blocks, and is reported in its OWN set (⛔ not merged into doneDeps)", () => {
  const r = judgeDeps(["gap-retired"], () => "superseded");
  assert.equal(r.ready, true, "a retired prerequisite is not a LIVE unmet prerequisite ⇒ not blocking");
  assert.deepEqual(r.supersededDeps, ["gap-retired"]);
  assert.deepEqual(r.doneDeps, [], "⛔ NOT reported as done — '前提被删除' must not read as '前提做完了'");
  assert.deepEqual(r.blockingDeps, []);
  // The distinguishable reading vs the all-done case (same `ready`, different shape — 硬规则 3b):
  const allDone = judgeDeps(["gap-retired"], () => "done");
  assert.equal(allDone.ready, true);
  assert.deepEqual(allDone.doneDeps, ["gap-retired"]);
  assert.deepEqual(allDone.supersededDeps, [], "the two readings are disjoint and tellable apart");
});

test("judgeDeps — AC5 negative control: ready / todo / needs-human / unreadable deps stay BLOCKING (semantics not widened)", () => {
  for (const [status, label] of [["ready", "ready"], ["todo", "todo"], ["needs-human", "needs-human"], [null, "读不出(null)"], ["", "空串"]]) {
    const r = judgeDeps(["gap-dep"], () => status);
    assert.equal(r.ready, false, `${label} dep must block (fail-closed)`);
    assert.deepEqual(r.blockingDeps, ["gap-dep"], `${label} dep lands in blockingDeps`);
    assert.deepEqual(r.supersededDeps, [], `${label} dep must NOT be reported as retired`);
  }
});

test("judgeDeps — empty dep set ⇒ ready with all three sets empty (真无依赖, ⛔ not 「读不懂」)", () => {
  const r = judgeDeps([], () => null);
  assert.equal(r.ready, true);
  assert.deepEqual([r.doneDeps, r.supersededDeps, r.blockingDeps], [[], [], []]);
});

test("judgeDeps — a retired dep and a blocking dep COEXIST: ready=false AND supersededDeps still names the retired one", () => {
  // The shape that proves the two conditions never collapse into one (硬规则 3b): the task is still
  // blocked (a live prerequisite), but the retired edge is not silently the reason.
  const r = judgeDeps(["gap-retired", "gap-live"], (d) => (d === "gap-retired" ? "superseded" : "todo"));
  assert.equal(r.ready, false, "a live unmet prerequisite still blocks");
  assert.deepEqual(r.supersededDeps, ["gap-retired"], "the retired edge stays visible in its own set");
  assert.deepEqual(r.blockingDeps, ["gap-live"], "⛔ the retired dep is NOT what is blocking");
});

// ── AC7: NOVEL retired-dependency shapes (never seen in production) ─────────────────────────────
// The production instance was a single superseded `depends_on` edge. These are shapes nobody has hit
// yet: several retired deps at once, and a retired dep that is ALSO the parent edge. Both must
// produce a distinguishable reading, never a permanent false.

test("AC7 (novel shape A) — MULTIPLE superseded deps coexist ⇒ ready, every retired id named", () => {
  const r = judgeDeps(["gap-r1", "gap-r2", "gap-r3"], () => "superseded");
  assert.equal(r.ready, true, "3 retired deps ⇒ still not blocked");
  assert.deepEqual(r.supersededDeps, ["gap-r1", "gap-r2", "gap-r3"]);
  assert.deepEqual(r.blockingDeps, []);
});

test("AC7 (novel shape B) — a SUPERSEDED dep that is ALSO the parent edge ⇒ ready, parent named in supersededDeps", (t) => {
  const root = makeRoot("ac7-parent-superseded");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // parent edge (read from frontmatter `parent:`), no depends_on at all.
  const task = { parent: "gap-retired-parent", frontmatterRaw: "parent: gap-retired-parent\n", body: "" };
  const allTasks = new Map([["gap-retired-parent", { status: "superseded" }]]);
  const r = depsReadinessFor(task, allTasks, null /* no git ref ⇒ allTasks fallback */);
  assert.equal(r.ready, true, "a retired PARENT edge no longer blocks the child forever");
  assert.deepEqual(r.supersededDeps, ["gap-retired-parent"], "the retired parent edge is reported, not swallowed");
  assert.deepEqual(r.blockingDeps, []);
  // negative control: the SAME parent edge with a live (ready) status still blocks.
  const live = depsReadinessFor(task, new Map([["gap-retired-parent", { status: "ready" }]]), null);
  assert.equal(live.ready, false, "a non-retired parent still blocks (semantics unchanged)");
  assert.deepEqual(live.blockingDeps, ["gap-retired-parent"]);
});

test("AC7 (novel shape C) — retired parent edge + a retired depends_on edge together ⇒ both named, ready", (t) => {
  const root = makeRoot("ac7-mixed-retired");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const task = {
    parent: "gap-retired-parent",
    frontmatterRaw: "parent: gap-retired-parent\ndepends_on:\n  - gap-retired-dep\n",
    body: "",
  };
  const r = depsReadinessFor(task, new Map([
    ["gap-retired-parent", { status: "superseded" }],
    ["gap-retired-dep", { status: "superseded" }],
  ]), null);
  assert.equal(r.ready, true);
  assert.deepEqual(r.supersededDeps, ["gap-retired-parent", "gap-retired-dep"]);
});

// ── notInFlight ─────────────────────────────────────────────────────────────────────────────────

test("notInFlight — filters the in-flight ids, keeps the rest", () => {
  const p = TASK_FILTERS[0].predicate(ctx("/none", { inFlight: ["gap-a", "gap-b"] }));
  assert.equal(p("gap-a"), false);
  assert.equal(p("gap-b"), false);
  assert.equal(p("gap-c"), true);
});

// ── depsSatisfied ───────────────────────────────────────────────────────────────────────────────

test("depsSatisfied — no deps ⇒ true; all done ⇒ true; not-done ⇒ false; missing dep ⇒ false; unreadable ⇒ false", (t) => {
  const root = makeRoot("deps");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pred = TASK_FILTERS[1].predicate(ctx(root));
  const write = (id, fm) => fs.writeFileSync(path.join(root, "tasks", `${id}.md`), fm);

  write("gap-none", "---\nid: gap-none\nstatus: ready\n---\n\nbody\n");
  assert.equal(pred("gap-none"), true, "no depends_on ⇒ true (真无依赖)");

  write("gap-prereq", "---\nid: gap-prereq\nstatus: done\n---\n\nbody\n");
  write("gap-ok", "---\nid: gap-ok\nstatus: ready\ndepends_on:\n  - gap-prereq\n---\n\nbody\n");
  assert.equal(pred("gap-ok"), true, "dep done ⇒ true");

  write("gap-prereq2", "---\nid: gap-prereq2\nstatus: ready\n---\n\nbody\n");
  write("gap-blocked", "---\nid: gap-blocked\nstatus: ready\ndepends_on:\n  - gap-prereq2\n---\n\nbody\n");
  assert.equal(pred("gap-blocked"), false, "dep not done ⇒ false");

  write("gap-missing-dep", "---\nid: gap-missing-dep\nstatus: ready\ndepends_on:\n  - gap-no-such\n---\n\nbody\n");
  assert.equal(pred("gap-missing-dep"), false, "dep file missing ⇒ false");

  assert.equal(pred("gap-no-such-candidate"), false, "candidate file missing ⇒ fail-closed");

  write("gap-flow", "---\nid: gap-flow\nstatus: ready\ndepends_on: [gap-prereq, gap-prereq2]\n---\n\nbody\n");
  assert.equal(pred("gap-flow"), false, "flow form: any not-done dep blocks");
});

test("depsSatisfied — a SUPERSEDED (retired) dep does not block dispatch; ready/missing still do", (t) => {
  const root = makeRoot("deps-superseded");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pred = TASK_FILTERS[1].predicate(ctx(root));
  const write = (id, fm) => fs.writeFileSync(path.join(root, "tasks", `${id}.md`), fm);

  write("gap-retired", "---\nid: gap-retired\nstatus: superseded\n---\n\nbody\n");
  write("gap-after-retired", "---\nid: gap-after-retired\nstatus: ready\ndepends_on:\n  - gap-retired\n---\n\nbody\n");
  assert.equal(pred("gap-after-retired"), true,
    "a retired prerequisite has no future event that could flip it to done ⇒ blocking here is a permanent stop");

  // ⛔ Semantics NOT widened — the live/unreadable arms keep blocking (same negative controls as above).
  write("gap-live", "---\nid: gap-live\nstatus: todo\n---\n\nbody\n");
  write("gap-after-live", "---\nid: gap-after-live\nstatus: ready\ndepends_on:\n  - gap-live\n---\n\nbody\n");
  assert.equal(pred("gap-after-live"), false, "todo dep still blocks");

  write("gap-after-missing", "---\nid: gap-after-missing\nstatus: ready\ndepends_on:\n  - gap-does-not-exist\n---\n\nbody\n");
  assert.equal(pred("gap-after-missing"), false, "unreadable dep still blocks (fail-closed)");
});

// ── touchesDisjointOrAged（GOAL-037 / AC-365：取代 touchesDisjoint 在列表中的那一格；off 下与
//    touchesDisjoint 逐候选同形 —— 本用例的判定语义一字未改，只是从列表元素读它）──────────────────

test("touchesDisjointOrAged — overlapping candidate filtered vs in-flight; disjoint kept; unreadable ⇒ conservative", (t) => {
  const root = makeRoot("touches");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (id, touchesLine) => fs.writeFileSync(
    path.join(root, "tasks", `${id}.md`),
    `---\nid: ${id}\nstatus: ready\n---\n\n## Proposal\n\nprose\n\n## Touches\n\n- ${touchesLine}\n`,
    "utf8",
  );
  write("gap-a", "plugin/scripts/foo.ts");
  write("gap-b", "plugin/scripts/foo.ts"); // overlaps gap-a
  write("gap-c", "plugin/scripts/bar.ts"); // disjoint from both

  const noInFlight = TASK_FILTERS[2].predicate(ctx(root, { inFlight: [] }));
  assert.equal(noInFlight("gap-b"), true, "no in-flight ⇒ no conflict ⇒ pass");

  const pred = TASK_FILTERS[2].predicate(ctx(root, { inFlight: ["gap-a"] }));
  assert.equal(pred("gap-b"), false, "overlapping gap-b filtered");
  assert.equal(pred("gap-c"), true, "disjoint gap-c kept");
  assert.equal(pred("gap-zzz"), false, "unreadable candidate ⇒ conservative serialize");
});

// ── retryCapNotExhausted ────────────────────────────────────────────────────────────────────────

test("retryCapNotExhausted — filters the retry-exhausted ids", () => {
  const pred = TASK_FILTERS[3].predicate(ctx("/none", { retryExhausted: new Set(["gap-a"]) }));
  assert.equal(pred("gap-a"), false);
  assert.equal(pred("gap-b"), true);
});

// ── notNeedsHuman ───────────────────────────────────────────────────────────────────────────────

test("notNeedsHuman — filters needs-human status; unreadable ⇒ fail-closed", (t) => {
  const root = makeRoot("nh");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pred = TASK_FILTERS[4].predicate(ctx(root));
  writeTask(root, "gap-ready", "---\nid: gap-ready\nstatus: ready\n---");
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: needs-human\n---");
  assert.equal(pred("gap-ready"), true, "ready status ⇒ not needs-human");
  assert.equal(pred("gap-nh"), false, "needs-human status ⇒ filtered");
  assert.equal(pred("gap-missing"), false, "unreadable ⇒ fail-closed (读不懂 ≠ 合格)");
});

// ── reconcileNeedsHumanWithDisk（gap-retrystate-needshuman-no-reconcile-with-disk-ready）──────────

test("AC1 (能取假) — reconcileNeedsHumanWithDisk：磁盘翻回 ready ⇒ 内存清除 + 计数清零，下一轮重新可派（⛔ 仍在集合 ⇒ 假）", (t) => {
  const root = makeRoot("reconcile");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: needs-human\n---");
  writeTask(root, "gap-still-nh", "---\nid: gap-still-nh\nstatus: needs-human\n---");

  // 两个 id 都已进内存 needsHuman 集合 + counts 已累计（模拟 advanceRetryCap 达上限后的状态）。
  const state = { counts: new Map([["gap-nh", 3], ["gap-still-nh", 3]]), needsHuman: new Set(["gap-nh", "gap-still-nh"]) };

  // 人把 gap-nh 翻回 ready（磁盘），gap-still-nh 仍 needs-human。
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: ready\n---");

  const cleared = reconcileNeedsHumanWithDisk(state, root);
  assert.deepEqual(cleared, ["gap-nh"], "只有翻回 ready 的 id 被清除");
  assert.equal(state.needsHuman.has("gap-nh"), false, "gap-nh 出集合 ⇒ 下一轮重新可派（⛔ 仍在 ⇒ 假）");
  assert.equal(state.needsHuman.has("gap-still-nh"), true, "仍 needs-human 的 id 不清除");
  assert.equal(state.counts.has("gap-nh"), false, "counts 清零 ⇒ 人干预后给全新重试预算（⛔ 只清 needsHuman 不清 counts ⇒ 假）");
  assert.equal(state.counts.get("gap-still-nh"), 3, "未清除的 id 计数不动");
});

test("AC1 (负控制) — reconcileNeedsHumanWithDisk：读不懂（status null）⇒ 保留（fail-closed，缺值 = 未查）", (t) => {
  const root = makeRoot("reconcile-null");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const state = { counts: new Map([["gap-missing", 3]]), needsHuman: new Set(["gap-missing"]) };
  // gap-missing 无任务文件 ⇒ readTaskStatus ⇒ null。
  const cleared = reconcileNeedsHumanWithDisk(state, root);
  assert.deepEqual(cleared, [], "读不懂不清除（⛔ 伪装成「人已翻回」⇒ 假）");
  assert.equal(state.needsHuman.has("gap-missing"), true, "fail-closed 保留（缺值 = 未查）");
});

// ── applyTaskFilters ────────────────────────────────────────────────────────────────────────────

test("applyTaskFilters — full list: a candidate failing ANY predicate is filtered; passing all is kept", (t) => {
  const root = makeRoot("apply");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // 六个候选，各命中一个谓词（唯 gap-ok 全过）：
  writeTask(root, "gap-ok", "---\nid: gap-ok\nstatus: ready\n---", "## Touches\n\n- plugin/scripts/ok.ts\n");
  writeTask(root, "gap-inflight", "---\nid: gap-inflight\nstatus: ready\n---", "## Touches\n\n- plugin/scripts/inflight.ts\n");
  writeTask(root, "gap-overlap", "---\nid: gap-overlap\nstatus: ready\n---", "## Touches\n\n- plugin/scripts/inflight.ts\n"); // touchesDisjoint fails
  writeTask(root, "gap-dep", "---\nid: gap-dep\nstatus: ready\ndepends_on:\n  - gap-blocker\n---", "## Touches\n\n- plugin/scripts/dep.ts\n"); // depsSatisfied fails
  writeTask(root, "gap-blocker", "---\nid: gap-blocker\nstatus: ready\n---", "## Touches\n\n- plugin/scripts/blocker.ts\n");
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: needs-human\n---", "## Touches\n\n- plugin/scripts/nh.ts\n"); // notNeedsHuman fails
  writeTask(root, "gap-exhausted", "---\nid: gap-exhausted\nstatus: ready\n---", "## Touches\n\n- plugin/scripts/exhausted.ts\n"); // retryCapNotExhausted fails

  const c = ctx(root, { inFlight: ["gap-inflight"], retryExhausted: new Set(["gap-exhausted"]) });
  assert.deepEqual(
    applyTaskFilters(["gap-ok", "gap-inflight", "gap-overlap", "gap-dep", "gap-nh", "gap-exhausted"], c),
    ["gap-ok"],
    "only the candidate passing all five predicates is kept",
  );
});

test("applyTaskFilters — named subset: promotion fix-pass applies only retryCap/needs-human (deps/touches NOT re-filtered)", (t) => {
  const root = makeRoot("subset");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // A dep-blocked (deps-not-ready) candidate: the promotion fix-pass must NOT drop it via depsSatisfied —
  // it stays for the AC134 skip ledger (ready-pool-check already classified depsReady=false as unfixable).
  writeTask(root, "gap-dep", "---\nid: gap-dep\nstatus: todo\ndepends_on:\n  - gap-missing\n---");
  writeTask(root, "gap-exhausted", "---\nid: gap-exhausted\nstatus: todo\n---");

  const c = ctx(root, { retryExhausted: new Set(["gap-exhausted"]) });
  const names = ["retryCapNotExhausted", "notNeedsHuman"];
  assert.deepEqual(
    applyTaskFilters(["gap-dep", "gap-exhausted"], c, names),
    ["gap-dep"],
    "deps-not-ready NOT re-filtered (kept for skip ledger); retry-exhausted filtered",
  );
});

test("applyTaskFilters — empty candidates ⇒ empty; empty list ⇒ all kept (identity on names=[])", () => {
  assert.deepEqual(applyTaskFilters([], ctx("/none")), []);
  assert.deepEqual(applyTaskFilters(["gap-a", "gap-b"], ctx("/none"), []), ["gap-a", "gap-b"]);
});

// ── readTaskStatus ──────────────────────────────────────────────────────────────────────────────

test("readTaskStatus — reads status; missing/unreadable ⇒ null", (t) => {
  const root = makeRoot("status");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-done", "---\nid: gap-done\nstatus: done\n---");
  assert.equal(readTaskStatus(root, "gap-done"), "done");
  assert.equal(readTaskStatus(root, "gap-missing"), null);
});

// ── readTaskStatus reads develop, not the stale main checkout (gap-driver-filters-readtaskstatus-stale-main-checkout) ──
// A task's status on the main checkout (author) disk lags develop (4-8 commits behind). notNeedsHuman
// read the stale disk and filtered a task that develop carries as `ready` (硬规则 4b 的陈旧代理量). The read
// must come from the develop REF, not the stale working tree. Asserted directly: readTaskStatusAtRef reads
// develop (ready) while fs.readFileSync on disk reads the stale needs-human.

test("AC2 — notNeedsHuman reads develop: disk=needs-human + develop=ready ⇒ task passes (⛔ 读陈旧 needs-human 滤掉 ⇒ 假)", (t) => {
  const root = makeGitRoot("stale");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, "branch", "-M", "develop");
  // develop: the task is ready (the canonical source of truth).
  writeTask(root, "gap-stale-ready", "---\nid: gap-stale-ready\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-stale-ready.md");
  git(root, "commit", "-q", "-m", "gap-stale-ready: ready on develop");
  // Stale manager branch: rewrite the SAME task to needs-human and STAY on it (disk=needs-human, develop=ready).
  git(root, "checkout", "-q", "-b", "manager-stale");
  writeTask(root, "gap-stale-ready", "---\nid: gap-stale-ready\nstatus: needs-human\n---");
  git(root, "add", "--", "tasks/gap-stale-ready.md");
  git(root, "commit", "-q", "-m", "gap-stale-ready: stale needs-human on disk");

  // Falsifiability: develop carries ready; the stale working tree carries needs-human (the defect's input).
  assert.equal(readTaskStatusAtRef(root, "develop", "gap-stale-ready"), "ready", "readTaskStatusAtRef reads develop → ready");
  assert.match(fs.readFileSync(path.join(root, "tasks", "gap-stale-ready.md"), "utf8"), /^status:\s*needs-human/m, "stale disk carries needs-human (negative control: the old disk read would filter)");

  // AC2: notNeedsHuman must LET the task through (develop says ready, not needs-human).
  const pred = TASK_FILTERS[4].predicate(ctx(root));
  assert.equal(pred("gap-stale-ready"), true, "notNeedsHuman passes: develop=ready");
  assert.equal(readTaskStatus(root, "gap-stale-ready"), "ready", "readTaskStatus prefers the develop ref over the stale disk");
});

// ── markNeedsHuman commit-after-write（gap-mark-needs-human-commit-after-write）────────────────────

test("AC4 — markNeedsHuman in a repo-less temp dir is a commit no-op (committed:false, no throw)", (t) => {
  const root = makeRoot("nh-norepo");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: todo\n---");
  const res = markNeedsHuman(root, "gap-nh", "test reason");
  assert.equal(res.ok, true, "status flip still lands on disk");
  assert.equal(res.committed, false, "repo-less ⇒ commit no-op (not a throw)");
  assert.ok(
    fs.readFileSync(path.join(root, "tasks", "gap-nh.md"), "utf8").includes("status: needs-human"),
    "the flip itself is written even though the commit is a no-op",
  );
});

test("AC1 — markNeedsHuman commits the flipped task file (⛔ 翻转后 git status 仍 M ⇒ 假)", (t) => {
  const root = makeGitRoot("ac1");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-nh.md");
  git(root, "commit", "-q", "-m", "baseline");

  const res = markNeedsHuman(root, "gap-nh", "reason");
  assert.equal(res.ok, true);
  assert.equal(res.committed, true, "commit landed");
  // gap-task-status-events-contract-v1: the flip now ALSO appends a structured transition event to
  // `<root>/.quay/task-status-events.jsonl` — runtime telemetry, never git-tracked (the same family
  // as `.quay/gate-events.jsonl`, which this repo gitignores). A bare fixture repo has no
  // `.gitignore`, so the carrier legitimately shows as untracked; the AC here is about TRACKED
  // residue ("did the commit land?"), so the `.quay/` telemetry is filtered out — the shape
  // ready-pool-check-s11/s12 already use for exactly this reason.
  const status = git(root, "status", "--porcelain");
  const trackedResidue = status.split("\n").filter((l) => l.trim() && !l.includes(".quay/")).join("\n");
  assert.equal(trackedResidue, "", `tree clean after flip (tracked residue only): ${JSON.stringify(status)}`);
  assert.match(git(root, "log", "--oneline", "-1"), /needs-human/, "the flip is a commit in the log");
});

// ── 首次登记判定（gap-promotion-commit-message-misleading-on-first-track）────────────────────────────

test("markNeedsHuman never-committed file → 首次登记 message, not 机械翻转 (AC3)", (t) => {
  const root = makeGitRoot("nh-firstreg");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // 文件写盘但【不提交】——本次 needs-human 提交就是它在 git 里的诞生提交，谈不上「翻转」。
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: todo\n---");

  const res = markNeedsHuman(root, "gap-nh", "worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）");
  assert.equal(res.ok, true);
  assert.equal(res.committed, true, "commit lands even though the file was never tracked");
  const subject = git(root, "log", "-1", "--format=%s").trim();
  assert.match(subject, /首次登记/, "first-registration wording for a never-committed file");
  assert.doesNotMatch(subject, /机械翻转|翻转/, "⛔ must not claim a flip that never happened");
  assert.match(subject, /status=needs-human/, "records the status it landed with");
});

test("markNeedsHuman already-committed file → keeps 重试上限机械翻转 (AC3 negative control)", (t) => {
  const root = makeGitRoot("nh-realtracked");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: todo\n---");
  git(root, "add", "--", "tasks/gap-nh.md");
  git(root, "commit", "-q", "-m", "baseline");

  const res = markNeedsHuman(root, "gap-nh", "reason");
  assert.equal(res.committed, true);
  const subject = git(root, "log", "-1", "--format=%s").trim();
  assert.match(subject, /重试上限机械翻转/, "real flip keeps the original wording (negative control)");
  assert.doesNotMatch(subject, /首次登记/, "tracked file is not labeled first-registration");
});

test("AC2 — commit is pathspec-limited: a pre-staged unrelated file stays staged (⛔ 裸 commit 扫共享索引 ⇒ 假)", (t) => {
  const root = makeGitRoot("ac2");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-nh.md");
  git(root, "commit", "-q", "-m", "baseline");
  // 模拟另一层已 stage 进共享索引的文件（git add 不 commit）。
  fs.writeFileSync(path.join(root, "other.md"), "other\n", "utf8");
  git(root, "add", "--", "other.md");

  const res = markNeedsHuman(root, "gap-nh", "reason");
  assert.equal(res.committed, true);
  const status = git(root, "status", "--porcelain");
  assert.match(status, /^A  other\.md$/m, `other.md still staged (not swept by the commit): ${JSON.stringify(status)}`);
  assert.doesNotMatch(status, /tasks\/gap-nh\.md/, "task file is committed, not left dirty");
});

// ── applyNeedsHumanTransition：needs-human 转移决策/副作用的单一拥有者（GOAL-035 AC-357）─────────────
// WHY 一个函数而不是三处各写一遍：worker-driver 的三条路径（stop-terminal / retry-cap / quick-death）
// 对「标记 needs-human」这【一个决策】原本有三份独立写法，只有 quick-death 那份丢弃了 markNeedsHuman
// 的返回值 ⇒ 该转移在 needsHumanResults / `needs-human` json 事件里结构上不可见（硬规则 9：可见性 ≠
// 执行）。这三条测试分别钉住：accept 路径确实配对（latch + 落盘）、失败态【如实传出】而非被吞/被抛
// （旧 quick-death 调用点正是丢了返回值的地方）、latch 幂等（countsOverride 不重复应用）。

test("applyNeedsHumanTransition — accept path pairs the in-memory latch with the disk commit", (t) => {
  const root = makeGitRoot("anht-accept");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-anht", "---\nid: gap-anht\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-anht.md");
  git(root, "commit", "-q", "-m", "baseline");

  const state = { counts: new Map(), needsHuman: new Set() };
  const res = applyNeedsHumanTransition(state, root, { id: "gap-anht", reason: "quick-death test", kind: "quick-death-backoff" });
  assert.equal(res.ok, true, "status flip lands");
  assert.equal(res.committed, true, "commit lands (a real git root)");
  assert.equal(res.id, "gap-anht");
  assert.equal(state.needsHuman.has("gap-anht"), true, "the in-memory latch is set in the SAME call as the disk commit");
  assert.match(fs.readFileSync(path.join(root, "tasks", "gap-anht.md"), "utf8"), /^status:\s*needs-human/m, "disk carries needs-human");
  // the transition is a real commit carrying its kind's label (⛔ not the default retry-cap wording)
  const subject = git(root, "log", "-1", "--format=%s").trim();
  assert.match(subject, /快速死亡/, `quick-death kind label reaches the commit message: ${subject}`);
});

test("applyNeedsHumanTransition — surfaced failure: repo-less temp dir returns ok:false/committed:false WITHOUT throwing", (t) => {
  const root = makeRoot("anht-norepo");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-anht-nr", "---\nid: gap-anht-nr\nstatus: todo\n---");

  const state = { counts: new Map(), needsHuman: new Set() };
  let res;
  assert.doesNotThrow(() => {
    res = applyNeedsHumanTransition(state, root, { id: "gap-anht-nr", reason: "test reason", kind: "quick-death-backoff" });
  }, "the failure must be RETURNED, not thrown (the old quick-death call site could silently lose it)");
  assert.equal(res.ok, true, "status flip still lands on disk");
  assert.equal(res.committed, false, "repo-less ⇒ commit no-op, surfaced as committed:false");
  assert.equal(res.reason, "test reason", "reason is threaded through unchanged");
  assert.equal(state.needsHuman.has("gap-anht-nr"), true, "latch still set even when the commit is a no-op");
  // A genuinely-unmarkable task (missing file) is also surfaced, not thrown.
  const missing = applyNeedsHumanTransition(state, root, { id: "gap-does-not-exist", reason: "r", kind: "retry-cap" });
  assert.equal(missing.ok, false, "missing task surfaces ok:false");
  assert.equal(missing.committed, false);
  assert.equal(missing.reason, "missing");
});

test("applyNeedsHumanTransition — idempotent: a second call does not re-apply countsOverride", () => {
  const state = { counts: new Map(), needsHuman: new Set() };
  const root = makeRoot("anht-idem");
  try {
    writeTask(root, "gap-anht-idem", "---\nid: gap-anht-idem\nstatus: todo\n---");
    const first = applyNeedsHumanTransition(state, root, { id: "gap-anht-idem", reason: "r", kind: "stop-terminal" }, { countsOverride: 3 });
    assert.equal(first.ok, true);
    assert.equal(state.counts.get("gap-anht-idem"), 3, "first call applies the override");
    // The latch is already set ⇒ the second call must NOT touch counts again (idempotent, 同 advanceRetryCap 去重).
    state.counts.set("gap-anht-idem", 0); // falsifiable probe: if the guard were missing, the override would overwrite this back to 7
    const second = applyNeedsHumanTransition(state, root, { id: "gap-anht-idem", reason: "r2", kind: "stop-terminal" }, { countsOverride: 7 });
    // The disk-commit result is still RETURNED (never dropped/throws) — and it is honest: the task already
    // carries status=needs-human from the first call, so markNeedsHuman refuses with ok:false/not-todo.
    assert.equal(second.ok, false, "second call surfaces the disk result (not-todo), it is not silently dropped");
    assert.equal(second.reason, "not-todo", "the already-flipped task is reported honestly");
    assert.equal(second.committed, false);
    assert.equal(state.counts.get("gap-anht-idem"), 0, "second call left counts untouched — the override did not re-apply");
    assert.equal(state.needsHuman.has("gap-anht-idem"), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC3 — propagateDocBranchToDevelop: a flip on the doc branch reaches develop (⛔ 只提交 doc 分支不 ff ⇒ 假)", (t) => {
  const root = makeGitRoot("ac3");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-nh.md");
  git(root, "commit", "-q", "-m", "baseline");
  // develop 停在 baseline；主检出在 doc 分支 author 上翻转。
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", "author");

  const res = markNeedsHuman(root, "gap-nh", "reason");
  assert.equal(res.committed, true);
  assert.match(
    git(root, "show", "develop:tasks/gap-nh.md"),
    /^status: needs-human$/m,
    "develop sees the flipped status (propagateDocBranchToDevelop ran)",
  );
});

// ── needs-human 注记携带实际失败步（gap-needs-human-note-carries-step-verdict）─────────────────────

test("AC2 (能取假) — needs-human 注记含 step+verdict 非纯模板（⛔ 仍只有模板句 ⇒ 假）", (t) => {
  const root = makeRoot("nh-step");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: ready\n---");
  // 最近一条 exited-not-landed 记录带 mechanical_fan_in.step + reason（= verdict.summary）。
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, WORKER_OUTCOME_REL), JSON.stringify({
    ts: new Date().toISOString(), task: "gap-nh", final_state: "exited-not-landed",
    failure_reason: "task status=ready not done",
    mechanical_fan_in: { outcome: "red", step: "suite", reason: "full-suite-runner.test.mjs:4889 ENOTEMPTY" },
  }) + "\n", "utf8");

  const res = markNeedsHuman(root, "gap-nh", "worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）");
  assert.equal(res.ok, true);
  const body = fs.readFileSync(path.join(root, "tasks", "gap-nh.md"), "utf8");
  assert.match(body, /失败步\/判词：step=suite/, "AC2: 注记带失败步名 step=suite（⛔ 仍只有模板句 ⇒ 假）");
  assert.match(body, /full-suite-runner\.test\.mjs:4889 ENOTEMPTY/, "AC2: 注记带判词/summary（改掉任一 ⇒ 红）");
});

test("AC2 (负控制) — 无 exited-not-landed 记录 ⇒ 不追加「失败步/判词」行（与旧行为同形，⛔ 不伪造成有失败步）", (t) => {
  const root = makeRoot("nh-nostep");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: ready\n---");
  const res = markNeedsHuman(root, "gap-nh", "worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）");
  assert.equal(res.ok, true);
  const body = fs.readFileSync(path.join(root, "tasks", "gap-nh.md"), "utf8");
  assert.doesNotMatch(body, /失败步\/判词/, "AC2 负控制: no step line when no outcome record");
});

// ── doc↔develop 同步（gap-doc-develop-sync-semantic-conflict-resolution）──────────────────────────

test("AC2 — resolveStatusPriority: 分叉状态取确定性优先级，live 序 todo<ready<needs-human（无 LLM）", () => {
  assert.equal(resolveStatusPriority("done", "todo"), "done", "develop done / doc todo → done");
  assert.equal(resolveStatusPriority("todo", "done"), "done", "doc done / develop todo → done（对称，取更前进）");
  assert.equal(resolveStatusPriority("ready", "needs-human"), "needs-human", "needs-human > ready");
  assert.equal(resolveStatusPriority("todo", "ready"), "ready", "ready > todo");
  assert.equal(resolveStatusPriority("done", "needs-human"), "done", "done > needs-human");
  assert.equal(resolveStatusPriority(null, "done"), "done", "一侧缺失 ⇒ 用另一侧（缺失不是冲突主张）");
  assert.equal(resolveStatusPriority(null, null), null, "两侧皆缺 ⇒ 真「未查」");
});

// ── gap-status-sync-priority-drops-superseded-resurrects-or-loses-retired-tasks ────────────────────
// 缺陷：STATUS_PRIORITY 只有 4 个词，`superseded` 不在其中 ⇒ resolveStatusPriority 用 includes 把
// 它当「读不懂」【静默丢弃】⇒ (superseded, ready) => ready：develop 已退役的任务被复活成可派发。

test("AC1 — superseded（终态）永不输给任一 live 状态；done vs superseded 取 done", () => {
  for (const live of ["todo", "ready", "needs-human"]) {
    assert.equal(resolveStatusPriority("superseded", live), "superseded", `(superseded, ${live}) → superseded`);
    assert.equal(resolveStatusPriority(live, "superseded"), "superseded", `(${live}, superseded) → superseded`);
  }
  assert.equal(resolveStatusPriority("superseded", "done"), "done", "AC1: (superseded, done) ⇒ 文档化选择 done");
  assert.equal(resolveStatusPriority("done", "superseded"), "done", "AC1: (done, superseded) ⇒ done（对称）");
  assert.equal(resolveStatusPriority("superseded", null), "superseded", "AC1: 一侧缺失不影响终态胜出");
  assert.equal(resolveStatusPriority(undefined, "superseded"), "superseded", "AC1: undefined（Map 缺失形态）同理");
});

test("AC1 — 词汇表外字面量 ⇒ unknown/not-evaluated，⛔ 不伪装成另一侧胜出（硬规则 3b）", () => {
  const bogus = resolveStatusPriority("bogus", "ready");
  assert.notEqual(bogus, "ready", "AC1: 读不懂的字面量不得让另一侧胜出（旧实现 ⇒ ready，即本缺陷）");
  assert.equal(bogus, `${UNKNOWN_STATUS_PREFIX}bogus`, "AC1: 该值可区分（unknown:<value> 前缀）");
  assert.equal(resolveStatusPriority("ready", "bogus"), `${UNKNOWN_STATUS_PREFIX}bogus`, "AC1: 对称");
  assert.equal(resolveStatusPriority("bogus", null), `${UNKNOWN_STATUS_PREFIX}bogus`, "AC1: 一侧缺失一侧读不懂 ⇒ 读不懂");
  assert.ok(
    !STATUS_PRIORITY.includes(bogus.slice(UNKNOWN_STATUS_PREFIX.length)),
    "AC1: unknown 值不是任何合法状态（与「已消解」不同形）",
  );
  assert.equal(
    resolveStatusPriority("a", "b"),
    `${UNKNOWN_STATUS_PREFIX}a,b`,
    "AC1: 两侧都读不懂时两个值都进读数（可归因，⛔ 不二选一静默）",
  );
});

test("AC1 (负控制) — 恢复旧的四元素表 ⇒ superseded 被静默丢弃 ⇒ 红", () => {
  // 复刻旧实现的判定核（STATUS_PRIORITY 不含 superseded），断言缺陷确实存在 ⇒ 证明上面的绿
  // 是由「表包含 superseded」挣来的，而不是恒真。
  const OLD = ["todo", "ready", "needs-human", "done"];
  const oldResolve = (a, b) => {
    const c = [a, b].filter((s) => typeof s === "string" && OLD.includes(s));
    if (c.length === 0) return null;
    const byP = (x, y) => OLD.indexOf(y) - OLD.indexOf(x);
    return [...c].sort(byP)[0];
  };
  assert.equal(oldResolve("superseded", "ready"), "ready", "AC1 负控制: 旧 4 元素表 ⇒ ready（复活）");
  assert.equal(oldResolve("superseded", null), null, "AC1 负控制: 旧表下 (superseded, null) ⇒ null（丢失）");
  assert.notEqual(resolveStatusPriority("superseded", "ready"), "ready", "AC1: 新表修复了负控制里的复活");
});

test("AC1/AC3 — STATUS_PRIORITY 的词取自规范表 TASK_STATUSES（⛔ 第四份字面量清单）+ 完整性自检", () => {
  assert.deepEqual(
    [...STATUS_PRIORITY].sort(),
    [...TASK_STATUSES].sort(),
    "AC3: 优先级表恰好覆盖规范词汇表（漏一词 ⇒ 该状态被静默丢弃，正是本缺陷）",
  );
  assert.equal(STATUS_PRIORITY.join(","), "todo,ready,needs-human,superseded,done", "AC1: 序固定（live 序 + 终态 superseded < done）");
  assert.deepEqual([...TERMINAL_TASK_STATUSES].sort(), ["done", "superseded"], "AC1: 终态分区 = done/superseded");
  assert.equal(isTerminalTaskStatus("done"), true);
  assert.equal(isTerminalTaskStatus("superseded"), true);
  assert.equal(isTerminalTaskStatus("ready"), false);
  assert.equal(isTerminalTaskStatus(`${UNKNOWN_STATUS_PREFIX}x`), false, "AC1: 读不懂的值不是终态（fail-closed）");
  // 自检是【可抛出的判据】而非注释：它必须在表完整时静默返回。
  assert.doesNotThrow(() => assertStatusPriorityCoversVocabulary(), "AC3: 完整表 ⇒ 自检静默通过");
});

/** 建一个「develop 有 statusD / author 有 statusA」的分叉仓库（两分支对同一 task 文件写下不同 status）。 */
function makeStatusDivergenceRoot(tag, statusDevelop, statusAuthor) {
  const root = makeGitRoot(tag);
  writeTask(root, "gap-x", "---\nid: gap-x\nstatus: todo\n---");
  git(root, "add", "--", "tasks/gap-x.md");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", DOC_BRANCH);
  git(root, "checkout", "-q", "develop");
  writeTask(root, "gap-x", `---\nid: gap-x\nstatus: ${statusDevelop}\n---`);
  git(root, "add", "--", "tasks/gap-x.md");
  git(root, "commit", "-q", "-m", `develop: gap-x ${statusDevelop}`);
  git(root, "checkout", "-q", DOC_BRANCH);
  writeTask(root, "gap-x", `---\nid: gap-x\nstatus: ${statusAuthor}\n---`);
  git(root, "add", "--", "tasks/gap-x.md");
  git(root, "commit", "-q", "-m", `doc: gap-x ${statusAuthor}`);
  return root;
}

test("AC2 — develop=superseded / author=ready ⇒ 无对齐写 ready（⛔ 不得复活已退役任务）", (t) => {
  const root = makeStatusDivergenceRoot("scan-super-win", "superseded", "ready");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const scan = collectStatusAlignments(root, DOC_BRANCH);
  assert.equal(scan.alignments.has("tasks/gap-x.md"), false, "AC2: 不得产生把 develop 的 superseded 改成 ready 的对齐");
  assert.equal(scan.alignments.get("tasks/gap-x.md"), undefined, "AC2: 无 winner=ready");
  assert.equal(scan.notEvaluated.length, 0, "AC2: superseded 是合法状态 ⇒ 非「未评估」");
});

test("AC2 — develop=ready / author=superseded ⇒ 对齐写 superseded（⛔ 不得丢失退役）", (t) => {
  const root = makeStatusDivergenceRoot("scan-super-lose", "ready", "superseded");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const scan = collectStatusAlignments(root, DOC_BRANCH);
  assert.equal(scan.alignments.get("tasks/gap-x.md"), "superseded", "AC2: doc 侧退役胜出并被回写");
});

test("AC2 — 终态 tie（done vs superseded）被记录（⛔ 不静默），且 develop=superseded/author=done 取 done", (t) => {
  const root = makeStatusDivergenceRoot("scan-tie", "superseded", "done");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const scan = collectStatusAlignments(root, DOC_BRANCH);
  assert.equal(scan.ties.length, 1, "AC2: 终态×终态 ⇒ 一条 tie 记录");
  assert.deepEqual(
    { rel: scan.ties[0].rel, develop: scan.ties[0].develop, doc: scan.ties[0].doc, resolved: scan.ties[0].resolved },
    { rel: "tasks/gap-x.md", develop: "superseded", doc: "done", resolved: "done" },
    "AC2: tie 显式取 done（携带落地证据）",
  );
  // 端到端：tie 落进 doc-develop-sync 事件载体（语义同步路径）。
  const ok = semanticSyncDocToDevelop(root, DOC_BRANCH);
  assert.equal(ok, true, "AC2: 语义同步成功");
  const events = fs.readFileSync(path.join(root, DOC_DEVELOP_SYNC_EVENT_REL), "utf8")
    .trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(
    events.some((e) => e.event === "doc-develop-sync-status-tie" && e.resolved === "done"),
    "AC2: tie 在 sync 事件里可见（⛔ 静默）",
  );
  assert.match(git(root, "show", `develop:tasks/gap-x.md`), /^status: done$/m, "AC2: 同步后 develop 看到 done");
});

test("AC2 — 读不懂的状态 ⇒ notEvaluated（跳过对齐 + 落痕），⛔ 不让另一侧胜出", (t) => {
  const root = makeStatusDivergenceRoot("scan-unknown", "bogus", "ready");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const scan = collectStatusAlignments(root, DOC_BRANCH);
  assert.equal(scan.alignments.size, 0, "AC2: 无法评估 ⇒ 不产生对齐（旧实现会写 ready）");
  assert.equal(scan.notEvaluated.length, 1, "AC2: 未评估项被枚举（零计数可区分）");
  assert.equal(scan.notEvaluated[0].resolved, `${UNKNOWN_STATUS_PREFIX}bogus`, "AC2: 未评估读数带 unknown:<value>");
  const ok = semanticSyncDocToDevelop(root, DOC_BRANCH);
  assert.equal(ok, true, "AC2: 未评估不阻塞同步本身");
  const events = fs.readFileSync(path.join(root, DOC_DEVELOP_SYNC_EVENT_REL), "utf8")
    .trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(
    events.some((e) => e.event === "doc-develop-sync-status-not-evaluated"),
    "AC2: 未评估项落痕（⛔ 与「已对齐」不同形）",
  );
  assert.doesNotMatch(git(root, "show", `develop:tasks/gap-x.md`), /^status: ready$/m, "AC2: develop 未被改成 ready");
});

test("AC1 — propagateDocBranchToDevelop 返回 boolean（ff-only 成功 ⇒ true，⛔ 非 void）", (t) => {
  const root = makeGitRoot("prop-ff");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", "author");

  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: done\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "doc flip gap-a done");

  const ok = propagateDocBranchToDevelop(root);
  assert.equal(typeof ok, "boolean", "返回 boolean（非 void）");
  assert.equal(ok, true, "ff-only 成功 ⇒ true");
  assert.match(git(root, "show", "develop:tasks/gap-a.md"), /^status: done$/m, "develop 看到翻转");
});

test("AC3/AC4 — 语义兜底：分叉（develop 前进 + doc 翻转）→ merge + ff + 事件，develop-only 提交不丢", (t) => {
  const root = makeGitRoot("semantic");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  writeTask(root, "gap-b", "---\nid: gap-b\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-a.md", "tasks/gap-b.md");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", "author");

  // develop 前进：gap-b → done（develop-only 提交）。
  git(root, "checkout", "-q", "develop");
  writeTask(root, "gap-b", "---\nid: gap-b\nstatus: done\n---");
  git(root, "add", "--", "tasks/gap-b.md");
  git(root, "commit", "-q", "-m", "develop-only: gap-b done");

  // doc 前进：gap-a → done（doc-only 翻转，ff 不成立）。
  git(root, "checkout", "-q", "author");
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: done\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "doc-only: gap-a done");

  const ok = propagateDocBranchToDevelop(root);
  assert.equal(ok, true, "语义兜底成功（clean 分叉 → merge + ff）");

  // AC4：develop-only 提交仍在 develop（⛔ doc 覆盖 develop 独有 ⇒ 假）。
  assert.match(git(root, "show", "develop:tasks/gap-b.md"), /^status: done$/m, "develop-only gap-b done 不丢");
  // doc 翻转也到达 develop。
  assert.match(git(root, "show", "develop:tasks/gap-a.md"), /^status: done$/m, "doc flip gap-a done reaches develop");

  // AC3：事件落痕（ff 失败非静默）。
  const events = fs.readFileSync(path.join(root, DOC_DEVELOP_SYNC_EVENT_REL), "utf8")
    .trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(events.some((e) => e.event === "doc-develop-sync-semantic"), "ff 失败已落痕 begin（非静默）");
  assert.ok(events.some((e) => e.event === "doc-develop-sync-semantic-resolved"), "语义兜底完成落痕 resolved");

  // 双向计数归 0（develop 与 doc 同步后无分叉）。
  assert.equal(git(root, "rev-list", "--count", "develop..author").trim(), "0", "doc 无 develop 未含提交");
  assert.equal(git(root, "rev-list", "--count", "author..develop").trim(), "0", "develop 无 doc 未含提交");
});

test("semantic-ff-failed 事件携带真实 git stderr detail（ff-push 失败不可归因 ⇒ 假）", (t) => {
  const root = makeGitRoot("semff-detail");
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "driver-filters-semff-wt-"));
  t.after(() => {
    try { git(root, "worktree", "remove", "--force", wt); } catch { /* 已清理 */ }
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(wt, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(root, "f.txt"), "a", "utf8");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "base");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", "author");
  fs.writeFileSync(path.join(root, "f.txt"), "b", "utf8");
  git(root, "commit", "-qam", "ahead");
  // develop 在另一 worktree 被检出 ⇒ `git push . author:develop` 必失败（branch is currently checked out），
  // 逼出 semantic-ff-failed 路径（此前 stdio:"ignore" 丢弃 git 原因 ⇒ 事件不带 detail）。
  git(root, "worktree", "add", "-q", wt, "develop");

  const ok = propagateDocBranchToDevelop(root);
  assert.equal(ok, false, "ff-push 被 worktree 检出拒绝 ⇒ 语义兜底同步也失败（返回 false）");

  const events = fs.readFileSync(path.join(root, DOC_DEVELOP_SYNC_EVENT_REL), "utf8")
    .trim().split("\n").map((l) => JSON.parse(l));
  const failed = events.filter((e) => e.event === "doc-develop-sync-semantic-ff-failed");
  assert.ok(failed.length >= 1, "语义兜底 ff-push 失败须落痕 semantic-ff-failed");
  const d = failed[failed.length - 1].detail;
  assert.equal(typeof d, "string", "detail 须是 string（⛔ undefined 同形不可归因 ⇒ 假）");
  assert.ok(d.trim().length > 0, "detail 须非空");
  assert.notEqual(d.trim(), "<no-stderr-captured>", "detail 须是真实 git stderr，⛔ 非占位符");
  assert.match(d, /refusing to update checked out branch/, "detail 携带真实 git 原因（refusing to update checked out branch）");
});

test("AC1 — 机械 ff 失败 + 语义合并冲突 ⇒ 返回 false + 冲突落痕（⛔ 静默 catch ⇒ 假）", (t) => {
  const root = makeGitRoot("prop-conflict");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.writeFileSync(path.join(root, "docs/note.md"), "v1\n", "utf8");
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", "author");

  // develop 删除 docs/note.md；doc 修改它 → modify/delete 冲突（-X theirs 不能自动消解 ⇒ merge 失败）。
  // ⚠️ 2026-09-11 收窄（gap-develop-sync-reset-hard-destroys-third-party-project-tree）：本夹具原用
  // `code.ts`（一个【代码】路径），断言「结构冲突 ⇒ 硬取 develop ⇒ 丢弃 doc 侧提交」。该断言编码的
  // 前提是「doc 分支的提交一律可弃」——而第三方项目里当前分支就是它自己的主线，同一个形状会把项目
  // 主线的 release 提交一起丢掉（实测 discardedCount: 50）。新裁定：终局解只在【被丢弃的提交全是
  // 任务板/文档面】时才执行（见本文件末「终局解的可弃性判定」一节；非文档面 ⇒ 拒绝）。本夹具因此
  // 改用文档面文件——它真正在钉的性质没变：**结构冲突不得卡死，且丢弃了什么必须逐条可查**。
  git(root, "checkout", "-q", "develop");
  git(root, "rm", "-q", "--", "docs/note.md");
  git(root, "commit", "-q", "-m", "develop-only: delete docs/note.md");
  git(root, "checkout", "-q", "author");
  fs.appendFileSync(path.join(root, "docs/note.md"), "v2\n", "utf8");
  git(root, "add", "--", "docs/note.md");
  git(root, "commit", "-q", "-m", "doc-only: modify docs/note.md");

  // ⊕ 人 2026-09-06 裁定「merge 冲突时可以损失 author 分支的变更」⇒ 本条断言从「返回 false」
  // 改为断言【终局解成立】。原断言编码的是被推翻的行为：结构冲突到此即 return false 且无升级
  // 接线，实测 26 次进入语义兜底 21 次卡死在这里，「必成功永不卡死」从未成立。
  const ok = propagateDocBranchToDevelop(root);
  assert.equal(ok, true, "结构冲突 ⇒ 硬取 develop ⇒ 语义同步必成功（裁定后的终局解）");

  const events = fs.readFileSync(path.join(root, DOC_DEVELOP_SYNC_EVENT_REL), "utf8")
    .trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(events.some((e) => e.event === "doc-develop-sync-semantic"), "ff 失败落痕 begin");
  // 成功不得抹掉「发生过冲突」这个事实——否则事后无从知道这次是走了丢弃路径。
  assert.ok(events.some((e) => e.event === "doc-develop-sync-semantic-conflict"), "冲突仍须落痕");

  const resolved = events.find((e) => e.event === "doc-develop-sync-semantic-resolved");
  assert.ok(resolved, "终局解须落痕 resolved");
  assert.equal(resolved.resolution, "discarded-doc-commits", "须标明这次是【丢弃 doc 提交】而非正常合并");
  // ⛔ 允许丢失 ≠ 允许静默丢失：被丢弃的提交必须逐条可查（硬规则 3 枚举不布尔）。
  assert.ok(resolved.discardedCount >= 1, "丢弃条数须记录");
  assert.ok(resolved.discarded.some((l) => l.includes("doc-only: modify docs/note.md")),
    "被丢弃的那条提交必须逐条留痕，⛔ 不能只说「同步成功」");

  // 终局态：author 与 develop 同 commit（这正是「取 develop」的含义）。
  assert.equal(git(root, "rev-parse", "author").trim(), git(root, "rev-parse", "develop").trim(),
    "取 develop 后两 ref 必须一致");
  assert.equal(git(root, "ls-files", "-u").trim(), "", "无 unmerged 路径残留");
});

test("AC2 — 同一任务状态冲突（develop=needs-human / doc=done）⇒ 确定性优先级回写 done（⛔ 交 LLM / 取 develop 侧 ⇒ 假）", (t) => {
  const root = makeGitRoot("status-conflict");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", "author");

  // develop 侧把 gap-a 标 needs-human（develop 权威但优先级更低）。
  git(root, "checkout", "-q", "develop");
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: needs-human\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "develop: gap-a needs-human");

  // doc 侧把 gap-a 标 done（更前进）；两者改同一 status 行 ⇒ merge 冲突，-X theirs 会取 develop 侧。
  git(root, "checkout", "-q", "author");
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: done\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "doc: gap-a done");

  const ok = propagateDocBranchToDevelop(root);
  assert.equal(ok, true, "语义兜底成功（状态冲突经确定性优先级消解）");
  // done > needs-human：优先级胜者 done 落地 develop（⛔ 取 develop 侧 needs-human ⇒ 假）。
  assert.match(git(root, "show", "develop:tasks/gap-a.md"), /^status: done$/m, "确定性优先级胜者 done 落地 develop");
  const events = fs.readFileSync(path.join(root, DOC_DEVELOP_SYNC_EVENT_REL), "utf8")
    .trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(events.some((e) => e.event === "doc-develop-sync-semantic-resolved"), "语义兜底完成落痕 resolved");
});

// ── develop→doc 机械同步（ff-only + 分叉 guard，gap-main-manager-doc-doc-only-ff-only-tracking）──────

test("AC1 — develop→doc 同步用 `git merge --ff-only develop`，⛔ 无裸 `git merge develop` 兜底", () => {
  const src = fs.readFileSync(path.join(__dirname, "../scripts/driver-filters.ts"), "utf8");
  assert.match(src, /"merge",\s*"--ff-only",\s*"develop"/, "develop→doc 同步走 --ff-only（非 merge-fallback）");
  // 裸 `git merge develop`（既非 --ff-only 也非 -X theirs 的静默兜底）不存在——分叉时同步函数只返回 not-ff。
  assert.doesNotMatch(src, /"merge",\s*"develop"\s*\]/, "无裸 merge develop 兜底（-X theirs 语义兜底归父任务）");
});

test("AC2 — 分叉 guard：doc 有 develop 未含提交 ⇒ 报红（forked=true）；ff-only 不 merge-fallback（not-ff）", (t) => {
  const root = makeGitRoot("doc-fork");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", DOC_BRANCH);

  // doc 有 develop 没有的提交（分叉）——develop 停在 baseline。
  writeTask(root, "gap-b", "---\nid: gap-b\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-b.md");
  git(root, "commit", "-q", "-m", "doc-only: gap-b filed");

  assert.equal(docBranchForkedFromDevelop(root), true, "分叉 guard 报红（⛔ 分叉不报 ⇒ 假）");

  const developTip = git(root, "rev-parse", "develop").trim();
  const docTip = git(root, "rev-parse", DOC_BRANCH).trim();
  const res = syncDevelopToDoc(root);
  assert.equal(res, "not-ff", "非 ff 报「无法 ff-only 同步」独立取值（⛔ 静默 merge-fallback ⇒ 假）");
  // ff-only 不 merge-fallback：develop 与 doc 都不动（无 merge commit 产生）。
  assert.equal(git(root, "rev-parse", "develop").trim(), developTip, "develop 未被静默 merge");
  assert.equal(git(root, "rev-parse", DOC_BRANCH).trim(), docTip, "doc 未被静默 merge");

  // not-ff 事件必须携带 ahead/behind ⇒ 该读数可解读。此前只记 {ts,event,phase,branch}，
  // 无法区分「只领先（良性：doc 刚提交、无物可拉）」与「既领先又落后（真分叉）」
  // ⇒ 计数再多也说明不了问题。实测该盲区一度让 183 条 not-ff 被当成「持续分叉」。
  const ev = fs.readFileSync(path.join(root, DOC_DEVELOP_SYNC_EVENT_REL), "utf8")
    .trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.event === "doc-develop-sync-not-ff");
  assert.ok(ev.length >= 1, "not-ff 须落痕");
  const last = ev[ev.length - 1];
  assert.ok(Number.isInteger(last.ahead) && last.ahead >= 1, "须记 doc 独有提交数");
  assert.ok(Number.isInteger(last.behind), "须记 develop 独有提交数");
  assert.equal(last.benign, last.behind === 0, "benign 必须由 behind 派生，⛔ 不是另一个自述");
});

// ff-error 的 detail：此前 44 条 ff-error 全是 phase=merge 而 git 原因被 stdio:"ignore" 丢弃
// ⇒ 最常见的硬失败不可归因。本条钉住「原因被记下来了」——⛔ 不是钉住某一句具体错误文案
// （那会随 git 版本/语言环境漂），而是钉住 detail 存在且不是占位符。
test("ff-error 必须携带 git 失败原因（⛔ 不可归因的硬失败 = 说不出为什么红）", (t) => {
  const root = makeGitRoot("ff-error-detail");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", DOC_BRANCH);
  // develop 前进（可 ff），但工作树脏且与 develop 的改动冲突 ⇒ --ff-only 拒绝执行。
  git(root, "checkout", "-q", "develop");
  fs.writeFileSync(path.join(root, "code.ts"), "from develop\n", "utf8");
  git(root, "add", "--", "code.ts");
  git(root, "commit", "-q", "-m", "develop advances");
  git(root, "checkout", "-q", DOC_BRANCH);
  fs.writeFileSync(path.join(root, "code.ts"), "dirty local\n", "utf8"); // 未提交的本地改动

  const res = syncDevelopToDoc(root);
  assert.equal(res, "error", "工作树脏导致 --ff-only 抛错 ⇒ error（⛔ 不与 not-ff/已同步同形）");
  const ev = fs.readFileSync(path.join(root, DOC_DEVELOP_SYNC_EVENT_REL), "utf8")
    .trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.event === "doc-develop-sync-ff-error");
  assert.ok(ev.length >= 1, "ff-error 须落痕");
  const detail = ev[ev.length - 1].detail;
  assert.ok(typeof detail === "string" && detail.length > 0, "须带 detail 字段");
  assert.notEqual(detail, "<no-stderr-captured>", "stderr 必须真的被捕获到，⛔ 不能只留占位符");
});

test("AC3 — 负控制：develop 前进（纯 ff）⇒ syncDevelopToDoc 后两 ref 相等（⛔ 仍分叉 ⇒ 假）", (t) => {
  const root = makeGitRoot("doc-ff");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", DOC_BRANCH);

  // develop 前进（纯 ff：doc 无 develop 未含的提交）。
  git(root, "checkout", "-q", "develop");
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: done\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "develop: gap-a done");
  git(root, "checkout", "-q", DOC_BRANCH);

  assert.equal(docBranchForkedFromDevelop(root), false, "纯 ff 无分叉（guard 不报红）");
  const res = syncDevelopToDoc(root);
  assert.equal(res, "synced", "ff-only 同步成功");
  assert.equal(
    git(root, "rev-parse", DOC_BRANCH).trim(),
    git(root, "rev-parse", "develop").trim(),
    "一次真实同步后 rev-parse author develop 两 ref 相等（⛔ 仍分叉 ⇒ 假）",
  );
});

test("AC3 (补) — syncDevelopToDoc 显式 docBranch ≠ 当前分支 ⇒ not-doc；无变化 ⇒ already", (t) => {
  const root = makeGitRoot("doc-already");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");

  // 当前分支（git 默认分支，非 author）≠ 显式 docBranch=author ⇒ 不适用（not-doc 契约经显式参数触发，
  // ⛔ no-arg 缺省已改为运行时派生 = 当前分支，不再触发 not-doc——gap-doc-branch-hardcoded-author-…）。
  assert.equal(syncDevelopToDoc(root, "author"), "not-doc", "显式 author 而当前分支非 author ⇒ not-doc");

  // 切到 doc 分支且与 develop 同 commit ⇒ already（no-arg 缺省派生 = 当前分支，仍走「无分歧」）。
  git(root, "checkout", "-q", "-b", DOC_BRANCH);
  assert.equal(syncDevelopToDoc(root), "already", "doc 已与 develop 同 commit ⇒ already");
});

// ── not-doc 分支落痕（gap-sync-develop-to-doc-not-doc-silent-noop）──────────────────────────────

test("AC2 (能取假) — 当前分支名 ≠ docBranch 参数 ⇒ 写 branch-mismatch 事件（⛔ 仍裸 return not-doc 静默 ⇒ 假）", (t) => {
  const root = makeGitRoot("branch-mismatch");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "baseline");
  // 当前分支 = develop（显式 checkout，确定值），传入 docBranch = "author" ⇒ cur !== docBranch。
  git(root, "checkout", "-q", "-b", "develop");

  const res = syncDevelopToDoc(root, "author");
  assert.equal(res, "not-doc", "返回值仍为 not-doc（不改变既有分支契约）");

  const events = fs.readFileSync(path.join(root, DOC_DEVELOP_SYNC_EVENT_REL), "utf8")
    .trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const mismatch = events.filter((e) => e.event === "doc-develop-sync-branch-mismatch");
  assert.equal(mismatch.length, 1, "branch-mismatch 事件恰好一条（⛔ 零条 ⇒ writeDocDevelopSyncEvent 未调用 ⇒ 假）");
  assert.equal(mismatch[0].cur, "develop", "事件携带 cur（真实当前分支名）");
  assert.equal(mismatch[0].expected, "author", "事件携带 expected（driver 内存里陈旧的预期分支名）");
  assert.ok(
    !["doc-develop-sync-ff-synced", "doc-develop-sync-not-ff", "doc-develop-sync-ff-error"].includes(mismatch[0].event),
    "事件类型可区分于 synced / not-ff / error（⛔ 同形 ⇒ 假）",
  );
});

test("AC3 (负控制) — cur===docBranch 且 behind===0（真正已同步）⇒ 仍不写事件（⛔ 把 already 也改成写事件 ⇒ 过度修复 ⇒ 假）", (t) => {
  const root = makeGitRoot("already-noevent");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", DOC_BRANCH); // cur === docBranch（author），develop 与 author 同 commit

  assert.equal(syncDevelopToDoc(root), "already", "doc 已与 develop 同 commit ⇒ already");
  assert.equal(
    fs.existsSync(path.join(root, DOC_DEVELOP_SYNC_EVENT_REL)),
    false,
    "already 路径仍不写事件（本任务只补「对不上号」的可观测性，不改变「确实无需同步」时的合理降噪）",
  );
});

test("AC4 — syncDevelopToDoc 有 ≥1 非测试调用者（promotion-driver 每轮启动前）", () => {
  const src = fs.readFileSync(path.join(__dirname, "../scripts/promotion-driver.ts"), "utf8");
  assert.match(src, /syncDevelopToDoc\s*\(\s*root\s*\)/, "promotion-driver.ts 生产路径调用 syncDevelopToDoc（⛔ 仅测试调用 ⇒ 假）");
});

test("AC4 — 成功 ff 同步写生产载体事件（doc-develop-sync-ff-synced）", (t) => {
  const root = makeGitRoot("doc-ff-event");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", DOC_BRANCH);

  // develop 前进（纯 ff），doc 落后 develop。
  git(root, "checkout", "-q", "develop");
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: done\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "develop: gap-a done");
  git(root, "checkout", "-q", DOC_BRANCH);

  assert.equal(syncDevelopToDoc(root), "synced", "ff-only 同步成功");
  const events = fs.readFileSync(path.join(root, DOC_DEVELOP_SYNC_EVENT_REL), "utf8")
    .trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.ok(
    events.some((e) => e.event === "doc-develop-sync-ff-synced"),
    "成功同步落痕生产载体（⛔ 无记录 ⇒ 生产载体恒空，硬规则 3c 假）",
  );
});

// ── 双向分歧检测同步（gap-sync-trigger-divergence-detection-bidirectional）──────────────────────

test("AC1 — 两触发点改分歧检测：markNeedsHuman 与 applyPromotions 不再 if(committed) 单触发 propagate", () => {
  const df = fs.readFileSync(path.join(__dirname, "../scripts/driver-filters.ts"), "utf8");
  const rpc = fs.readFileSync(path.join(__dirname, "../scripts/ready-pool-check.ts"), "utf8");
  // 旧单触发形态（code 语句）不得再出现——⛔ 仍只翻转触发 ⇒ 假。
  assert.doesNotMatch(df, /if\s*\(\s*committed\s*\)\s*propagateDocBranchToDevelop/, "driver-filters 不再 if(committed) 单触发 propagate");
  assert.doesNotMatch(rpc, /if\s*\(\s*committed\s*\)\s*propagateDocBranchToDevelop/, "ready-pool-check 不再 if(committed) 单触发 propagate");
  // 两触发点都改走分歧检测双向同步（读两 ref，不依赖翻转）。
  assert.match(df, /syncDocDevelopBidirectional\s*\(\s*root\s*\)/, "markNeedsHuman 触发点改 syncDocDevelopBidirectional");
  // ⚠️ 调用形态在 gap-ready-pool-apply-zero-promotion-fixed-overhead 后带上了第三个 opts 参数（C1 的
  // 短路只作用于 doc→develop 半边，develop→doc 半边仍每轮无条件跑）。断言仍是「每轮无条件调用」这一
  // 事实，⛔ 不是逐字文本——所以只钉住 `(opts.root,` 这个调用面，不钉 opts 的字面量。
  assert.match(rpc, /syncDocDevelopBidirectional\s*\(\s*opts\.root\s*,/, "applyPromotions 触发点改 syncDocDevelopBidirectional（每轮无条件；短路经 opts 只跳 doc→develop 半边）");
});

test("AC2 — 双向：syncDocDevelopBidirectional 函数体同时调用 develop→doc 与 doc→develop 两方向", () => {
  const src = fs.readFileSync(path.join(__dirname, "../scripts/driver-filters.ts"), "utf8");
  const fn = src.match(/export function syncDocDevelopBidirectional[\s\S]*?\n}/)?.[0] ?? "";
  assert.match(fn, /syncDevelopToDoc\s*\(\s*root\s*,\s*docBranch\s*\)/, "develop→doc 方向调用 syncDevelopToDoc（携带派生 docBranch）");
  assert.match(fn, /propagateDocBranchToDevelop\s*\(\s*root\s*\)/, "doc→develop 方向调用 propagateDocBranchToDevelop");
});

test("AC3 — 真实分歧（develop 前进）⇒ 双向同步后两向 rev-list 计数归 0 + 落痕事件", (t) => {
  const root = makeGitRoot("bi-dev-ahead");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", DOC_BRANCH);

  // develop 前进（纯 ff），doc 落后 develop。
  git(root, "checkout", "-q", "develop");
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: done\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "develop: gap-a done");
  git(root, "checkout", "-q", DOC_BRANCH);

  const res = syncDocDevelopBidirectional(root);
  assert.equal(res, "synced", "分歧 ⇒ 双向同步执行（synced）");
  assert.equal(git(root, "rev-list", "--count", `develop..${DOC_BRANCH}`).trim(), "0", "doc 无 develop 未含提交");
  assert.equal(git(root, "rev-list", "--count", `${DOC_BRANCH}..develop`).trim(), "0", "develop 无 doc 未含提交");
  const events = fs.readFileSync(path.join(root, DOC_DEVELOP_SYNC_EVENT_REL), "utf8")
    .trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.ok(events.some((e) => e.event === "doc-develop-sync-bidirectional"), "分歧触发落痕 bidirectional 事件");
});

test("AC3 (doc 前进 ff) — doc→develop 的 ff 成功路径亦落痕 bidirectional 事件（⛔ propagate ff 静默 ⇒ 无记录 ⇒ 假）", (t) => {
  const root = makeGitRoot("bi-doc-ahead");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", DOC_BRANCH);

  // doc 前进（翻转），develop 停在 baseline。
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: done\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "doc: gap-a done");

  const res = syncDocDevelopBidirectional(root);
  assert.equal(res, "synced");
  assert.equal(git(root, "rev-parse", "develop").trim(), git(root, "rev-parse", DOC_BRANCH).trim(), "develop 快进到 doc（ff push 成功）");
  const events = fs.readFileSync(path.join(root, DOC_DEVELOP_SYNC_EVENT_REL), "utf8")
    .trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.ok(events.some((e) => e.event === "doc-develop-sync-bidirectional"), "doc 前进 ff 亦落痕 bidirectional 事件");
});

test("负控制 — 两 ref 相同 ⇒ already（no-op，不写事件）", (t) => {
  const root = makeGitRoot("bi-already");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", DOC_BRANCH);

  assert.equal(syncDocDevelopBidirectional(root), "already", "两 ref 同 commit ⇒ 无分歧");
  assert.equal(fs.existsSync(path.join(root, DOC_DEVELOP_SYNC_EVENT_REL)), false, "无分歧 ⇒ 不写事件（no-op）");
});

test("负控制 — 双分支未建 ⇒ no-refs（可区分取值，⛔ 与「无分歧 already」同形 ⇒ 假）", (t) => {
  const root = makeGitRoot("bi-norefs");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-b", "---\nid: gap-b\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-b.md");
  git(root, "commit", "-q", "-m", "baseline");
  assert.equal(syncDocDevelopBidirectional(root), "no-refs", "读 ref 失败 ⇒ no-refs（非「无分歧」）");
});

// ── doc 分支运行时派生（gap-doc-branch-hardcoded-author-breaks-third-party-develop-sync）─────────────
// 硬编码 DOC_BRANCH="author" 使第三方项目（工作分支非 author）的 syncDocDevelopBidirectional 恒 no-refs，
// 晋升写入对派发永久不可见。修法：DOC_BRANCH 仅作 git 读失败兜底，缺省同步对象改运行时派生
// （resolveDocBranch = 当前 checked-out 分支）。

test("AC1 (位置判定) — syncDocDevelopBidirectional 不再直接引用 DOC_BRANCH 常量（改经 resolveDocBranch/docBranch）", () => {
  const src = fs.readFileSync(path.join(__dirname, "../scripts/driver-filters.ts"), "utf8");
  const fn = src.match(/export function syncDocDevelopBidirectional[\s\S]*?\n}/)?.[0] ?? "";
  assert.doesNotMatch(fn, /DOC_BRANCH/, "函数体不再直接引用模块级 DOC_BRANCH 常量（⛔ 仍硬编码 ⇒ 假）");
  assert.match(fn, /resolveDocBranch\s*\(\s*root\s*\)/, "缺省走运行时派生 resolveDocBranch");
  assert.match(fn, /revParse\s*\(\s*root\s*,\s*docBranch\s*\)/, "doc sha 读自派生 docBranch（⛔ 仍读硬编码 author ⇒ 假）");
});

test("AC2 (负控制) — 非 author 工作分支（feature-x）⇒ syncDocDevelopBidirectional 运行时派生 ⛔ 不再恒 no-refs", (t) => {
  const root = makeGitRoot("doc-non-author");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", "feature-x"); // 工作分支 ≠ author

  // feature-x 前进（翻转），develop 停在 baseline。
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: done\n---");
  git(root, "add", "--", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "feature-x: gap-a done");

  const res = syncDocDevelopBidirectional(root);
  assert.notEqual(res, "no-refs", "非 author 分支 ⇒ 不再 no-refs（运行时派生读出两个真实 sha）");
  assert.equal(res, "synced", "真实分歧 ⇒ 双向同步执行");
  assert.equal(
    git(root, "rev-parse", "develop").trim(),
    git(root, "rev-parse", "feature-x").trim(),
    "develop 快进到 feature-x（ff push 成功，⛔ 仍停在 baseline ⇒ 假）",
  );
});

// ── gap-worker-execution-history-index-not-reachable-from-task（C：Needs-Human 指针）──────────────
// C 缺口的病根：## Needs-Human 注记只写时间戳+原因+失败步，无 run_id / 日志路径 / session_id ⇒ 人无法从
// 任务体直接到达该次尝试的 transcript 与真因日志。修法：注记补 run_id / 日志路径 / session_id（复用同一
// reader 已读的 outcome，⛔ 不新增 reader）。

test("C (能取假) — needs-human 注记含 run_id ∧ .quay/fan-in- 路径 ∧ session_id（⛔ 缺任一 ⇒ 假）", (t) => {
  const root = makeRoot("nh-pointer");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: ready\n---");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, WORKER_OUTCOME_REL), JSON.stringify({
    ts: "2026-09-01T04:57:00.000Z", task: "gap-nh", final_state: "exited-not-landed",
    run_id: "wk-prod-1788218643", session_id: "sess-3",
    mechanical_fan_in: { outcome: "red", step: "suite", reason: "suite red", suiteLog: "fan-in-suite-gap-nh-run.log", fanInLog: "fan-in-gap-nh-run.log" },
  }) + "\n", "utf8");

  const res = markNeedsHuman(root, "gap-nh", "worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）");
  assert.equal(res.ok, true);
  const body = fs.readFileSync(path.join(root, "tasks", "gap-nh.md"), "utf8");
  assert.match(body, /run_id：wk-prod-1788218643/, "C: 注记含 run_id");
  assert.match(body, /session_id：sess-3/, "C: 注记含 session_id");
  assert.match(body, /suite 日志：/, "C: 注记含 suite 日志行");
  assert.match(body, /\.quay\/fan-in-suite-gap-nh-run\.log/, "C: suite 日志路径含 .quay/fan-in-（绝对路径）");
  assert.match(body, /fan-in 日志：/, "C: 注记含 fan-in 日志行");
});

test("C (负控制) — 无 exited-not-landed 记录 ⇒ 不追加 run_id/日志/session_id 行（与旧行为同形，⛔ 不伪造）", (t) => {
  const root = makeRoot("nh-nopointer");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: ready\n---");
  const res = markNeedsHuman(root, "gap-nh", "worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）");
  assert.equal(res.ok, true);
  const body = fs.readFileSync(path.join(root, "tasks", "gap-nh.md"), "utf8");
  assert.doesNotMatch(body, /run_id：/, "C 负控制: no run_id line when no outcome record");
  assert.doesNotMatch(body, /session_id：/, "C 负控制: no session_id line when no outcome record");
});

// ── needs-human 成因类枚举【已退役】的回归对照（gap-retire-needs-human-cause-enumeration，2026-09-20）──
// 此处原有 needs-human 成因类三态枚举（human-adjudication / blocked-outside-task / unclassified）、手写的
// 「人须裁决」步骤名清单 + 分类器、以及第二类的再入队证据谓词——已整套删除。删除理由（直接量）：
// 磁盘上带该字段的任务 37 个，取值 human-adjudication 29 / unclassified 8 / blocked-outside-task 【0】，
// 即这套机制存在的全部理由（区分第二类并据证据谓词再入队）在生产里一次都没发生过；再入队谓词零个
// 非测试调用者；除本文件与其实现外无任何读者。人的裁定（2026-09-20，逐字）：「needs-human 本来就不应该
// 有『可机械再入队』的路径。」「我对靠枚举 needs_human_cause 做逻辑控制也没有太大信心 —— needs-human
// 的原因应当是异常，枚举异常是靠不住的。」
// 下面【不再】断言任何成因字段——改为两条回归对照：① 翻转写出的注记事实行齐全、且【不含】成因类行与
// 成因字段（若有人把成因分类悄悄加回注记 ⇒ 红）；② 带遗留成因字段的任务仍可翻转、字段原样保留
// （惰性遗留，⛔ 不批量改任务文件，硬规则 11b）。

test("退役回归 — markNeedsHuman 注记事实行齐全（## Needs-Human / 阻碍原因 / 失败步判词 / run_id / 日志路径），且不含成因类行与成因字段（⛔ 加回 ⇒ 红）", (t) => {
  const root = makeRoot("nh-retire-regression");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: ready\n---");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, WORKER_OUTCOME_REL), JSON.stringify({
    ts: "2026-09-01T04:57:00.000Z", task: "gap-nh", final_state: "exited-not-landed",
    run_id: "wk-prod-1788218643", session_id: "sess-3",
    mechanical_fan_in: { outcome: "red", step: "suite", reason: "suite red", suiteLog: "fan-in-suite-gap-nh-run.log", fanInLog: "fan-in-gap-nh-run.log" },
  }) + "\n", "utf8");

  const res = markNeedsHuman(root, "gap-nh", "worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）");
  assert.equal(res.ok, true);
  const body = fs.readFileSync(path.join(root, "tasks", "gap-nh.md"), "utf8");
  // 事实行齐全（⛔ 缺任一 ⇒ 假）——退役删的是成因分类，⛔ 不是注记的事实面。
  assert.match(body, /^## Needs-Human$/m, "注记段存在");
  assert.match(body, /- 阻碍原因：worker-driver 连续 3 次/, "阻碍原因行");
  assert.match(body, /- 失败步\/判词：step=suite: suite red/, "失败步/判词行（判词随步一起写出，非模板句）");
  assert.match(body, /- run_id：wk-prod-1788218643/, "run_id 行");
  assert.match(body, /- suite 日志：.*\.quay\/fan-in-suite-gap-nh-run\.log/, "suite 日志路径行");
  assert.match(body, /- fan-in 日志：.*\.quay\/fan-in-gap-nh-run\.log/, "fan-in 日志路径行");
  // 退役面：⛔ 成因类行与成因字段都不得再出现（加回 ⇒ 红）。这是本任务的核心回归对照。
  assert.doesNotMatch(body, /成因类/, "⛔ 注记不得再有「成因类」行");
  assert.doesNotMatch(body, /needs_human_cause/, "⛔ 任务体不得再写成因字段");
  assert.equal("cause" in res, false, "⛔ markNeedsHuman 返回值不再带 cause");
  assert.equal(readTaskStatus(root, "gap-nh"), "needs-human", "status 仍照常翻转 ready→needs-human");
});

test("退役回归(惰性遗留) — 已带成因字段的任务仍可翻转，既有字段原样保留（⛔ 不拒写、⛔ 不批量改任务文件）", (t) => {
  const root = makeRoot("nh-legacy-field");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // 磁盘上真实存在的 37 个遗留样本之一（如 tasks/gap-ac281-*.md 带 needs_human_cause: unclassified）。
  writeTask(root, "gap-legacy", "---\nid: gap-legacy\nstatus: ready\nneeds_human_cause: human-adjudication\n---");
  const res = markNeedsHuman(root, "gap-legacy", "带遗留成因字段的任务仍应可翻转");
  assert.equal(res.ok, true, "⛔ 不因遗留字段拒写（fail-closed 只针对 missing / 无 frontmatter / 非 todo·ready）");
  const body = fs.readFileSync(path.join(root, "tasks", "gap-legacy.md"), "utf8");
  assert.match(body, /^needs_human_cause: human-adjudication$/m, "既有遗留字段原样保留（⛔ 不删不改——惰性遗留）");
  assert.match(body, /^status: needs-human$/m, "status 已翻转");
});

// ── 终局解的可弃性判定（gap-develop-sync-reset-hard-destroys-third-party-project-tree）────────────────
// 缺陷：`takeDevelopDiscardingDoc` 的 `git reset --hard develop` 丢弃【当前 checked-out 分支】的独有提交。
// 它在本仓库成立的唯一前提是「doc 工作分支是 develop 的一次性投影」——而 `resolveDocBranch` 把这个前提
// 实现成了「当前分支」，于是它在任何项目上都自动为真。第三方项目（实测：已升级的 meta-cc 副本）里当前
// 分支就是项目自己的主线 `main`（含 chore: release v3.8.4 等 release 提交），reset 把主线连同 tasks/
// 与 .quay/config.yml 一起抹掉。判据不落在分支名上（`author` 是逐项目不同的字面量），而落在【即将被丢弃
// 的东西本身】：① 只碰任务板/文档面（DOC_SURFACES）② develop 有任务板（是任务板的有效权威）。

/** 建一个"第三方项目"形态的仓库：`main` 是项目主线，`develop` 早已分叉。
 *  files = { rel: content }，`developEdits` = 在 develop 上执行的 git 命令数组（argv）。 */
function makeThirdPartyRoot(tag, files, developEdits) {
  const root = makeGitRoot(tag);
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content, "utf8");
  }
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "-M", "main"); // 项目主线 = main（⛔ 不依赖宿主的 init.defaultBranch）
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "develop");
  for (const argv of developEdits) git(root, ...argv);
  git(root, "checkout", "-q", "main");
  return root;
}

/** 读 doc-develop-sync 事件的类型序列（缺文件 ⇒ 空表）。 */
function syncEvents(root) {
  try {
    return fs
      .readFileSync(path.join(root, DOC_DEVELOP_SYNC_EVENT_REL), "utf8")
      .trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch { return []; }
}

/** 直接量：工作树里 tasks/*.md 的条数（⛔ 不经 shell/$PATH，硬规则 4b）。 */
function taskFileCount(root) {
  const dir = path.join(root, "tasks");
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".md")).length : 0;
}

test("AC2 (按位置判定) — 可弃性判定必须【先于】reset --hard 执行（⛔ 只是函数里出现过 ⇒ 假）", () => {
  const src = fs.readFileSync(path.join(__dirname, "../scripts/driver-filters.ts"), "utf8");
  const fn = src.match(/export function takeDevelopDiscardingDoc[\s\S]*?\n}/)?.[0] ?? "";
  assert.ok(fn, "takeDevelopDiscardingDoc 存在");
  const judgeAt = fn.indexOf("discardedCommitsAreDisposable(");
  const resetAt = fn.indexOf('"reset", "--hard", "develop"');
  assert.ok(judgeAt >= 0, "终局解必须调用可弃性判定（⛔ 只在文档里写一句 ⇒ 假）");
  assert.ok(resetAt >= 0, "⛔ 不是把终局解删掉——reset 仍在");
  assert.ok(judgeAt < resetAt, "判定必须【先于】reset（按位置，⛔ 任意位置出现 ⇒ 假）");
  assert.match(fn, /if\s*\(\s*!verdict\.disposable\s*\)[\s\S]{0,400}?return false/,
    "不可弃 ⇒ 在 reset 之前 return false（拒绝执行破坏性终局解）");
});

test("AC3① (旧行为逐字不变) — 本仓库形态：author 分支 + develop 有任务板 + 丢弃的提交全是文档面 ⇒ reset 照旧执行", (t) => {
  const root = makeGitRoot("ac207-shape1");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  writeTask(root, "gap-b", "---\nid: gap-b\nstatus: ready\n---");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", "author");
  // develop 侧删 gap-b（文档面），author 侧改 gap-b ⇒ modify/delete 结构冲突（-X theirs 消解不了）
  // ⇒ 走到终局解。两侧都只碰 tasks/。
  git(root, "checkout", "-q", "develop");
  git(root, "rm", "-q", "tasks/gap-b.md");
  git(root, "commit", "-q", "-m", "develop-side: board edit");
  git(root, "checkout", "-q", "author");
  writeTask(root, "gap-b", "---\nid: gap-b\nstatus: done\n---");
  git(root, "add", "tasks/gap-b.md");
  git(root, "commit", "-q", "-m", "tasks: gap-b ready→done（promotion-driver 机械晋升）");

  assert.equal(syncDocDevelopBidirectional(root), "synced");
  const resolved = syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-resolved");
  assert.ok(resolved, "本仓库形态仍走到终局解（事件存在）");
  assert.equal(resolved.resolution, "discarded-doc-commits", "⛔ 不再丢弃 ⇒ 旧行为被改坏（回归）");
  assert.equal(resolved.branch, "author", "doc 分支运行时派生 = author");
  assert.equal(
    git(root, "rev-parse", "HEAD").trim(),
    git(root, "rev-parse", "develop").trim(),
    "reset --hard develop 照旧执行（HEAD 落在 develop）",
  );
  assert.equal(syncEvents(root).filter((e) => e.event === "doc-develop-sync-semantic-take-develop-refused").length, 0,
    "本仓库形态不产生拒绝事件");
});

test("AC3② (第三方形态，非文档面) — 丢弃将丢掉项目代码 ⇒ 拒绝执行破坏性终局解，工作树原样不动", (t) => {
  // meta-cc 副本形态：main = 项目主线（含 release 提交），develop 早已分叉且删了一个产品文件。
  const root = makeThirdPartyRoot("ac207-shape2", {
    "tasks/gap-a.md": "---\nid: gap-a\nstatus: ready\n---\n",
    "src/lib.js": "module.exports = 1;\n",
    ".quay/config.yml": "providers:\n  native:\n    enabled: true\n",
  }, [["rm", "-q", "src/lib.js"], ["commit", "-q", "-m", "develop: drop legacy lib"]]);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // main 前进：产品代码改动（release 提交）+ 一次任务面翻转。
  fs.writeFileSync(path.join(root, "src/lib.js"), "module.exports = 2;\n", "utf8");
  fs.writeFileSync(path.join(root, "CHANGELOG.md"), "# 3.8.4\n", "utf8");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "chore: release v3.8.4");
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: done\n---");
  git(root, "add", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "tasks: gap-a ready→done（promotion-driver 机械晋升）");

  const before = {
    head: git(root, "rev-parse", "HEAD").trim(),
    commits: Number(git(root, "rev-list", "--count", "HEAD").trim()),
    tasks: taskFileCount(root),
  };
  syncDocDevelopBidirectional(root);
  const after = {
    head: git(root, "rev-parse", "HEAD").trim(),
    commits: Number(git(root, "rev-list", "--count", "HEAD").trim()),
    tasks: taskFileCount(root),
  };

  assert.equal(after.head, before.head, "⛔ 工作树被 reset 了 —— 破坏性终局解仍被执行");
  assert.equal(after.commits, before.commits, "⛔ 项目主线的提交数减少（release 提交被丢弃）");
  assert.ok(after.tasks >= 1, "⛔ 任务板被抹掉");
  assert.ok(fs.existsSync(path.join(root, ".quay", "config.yml")), "⛔ 项目的 provider 绑定随 HEAD 消失");

  const refused = syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-take-develop-refused");
  assert.ok(refused, "必须落一条可区分的【拒绝】事件（⛔ 与「已同步」同形则等于静默）");
  assert.equal(refused.reason, "non-doc-paths");
  assert.ok(refused.offendingPaths.includes("src/lib.js"), `越界面须枚举到 src/lib.js，实得 ${JSON.stringify(refused.offendingPaths)}`);
  assert.equal(syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-resolved"), undefined,
    "⛔ 不得同时写「已解决/已丢弃」事件");
});

test("AC3②b (第三方形态，develop 无任务板) — 丢弃会把任务板清零 ⇒ 拒绝（成因可区分）", (t) => {
  const root = makeThirdPartyRoot("ac207-shape2b", {
    "tasks/gap-a.md": "---\nid: gap-a\nstatus: ready\n---\n",
    ".quay/config.yml": "providers:\n  native:\n    enabled: true\n",
  }, [["rm", "-q", "-r", "tasks"], ["commit", "-q", "-m", "develop-side: legacy tree without a task board"]]);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // 分叉侧只碰文档面（任务翻转），但 develop 的树里根本没有任务板 ⇒ 成因必须落在 ② 而非 ①。
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: done\n---");
  git(root, "add", "tasks/gap-a.md");
  git(root, "commit", "-q", "-m", "tasks: gap-a ready→done（promotion-driver 机械晋升）");

  const headBefore = git(root, "rev-parse", "HEAD").trim();
  syncDocDevelopBidirectional(root);
  assert.equal(git(root, "rev-parse", "HEAD").trim(), headBefore, "⛔ 被 reset ⇒ 任务板清零");
  assert.equal(taskFileCount(root), 1, "任务文件计数不减少");
  const refused = syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-take-develop-refused");
  assert.ok(refused, "必须拒绝");
  assert.equal(refused.reason, "develop-missing-task-board", "成因须与 non-doc-paths 可区分（两条独立条件）");
});

test("AC6 (判定函数本身可区分三态) — 可弃 / 不可弃【带成因】/ 读不懂（⛔ 后两者不同形，硬规则 3b）", (t) => {
  const ok = makeThirdPartyRoot("ac207-verdict-ok", { "tasks/gap-a.md": "---\nid: gap-a\nstatus: ready\n---\n" },
    [["commit", "-q", "--allow-empty", "-m", "develop-side: board edit"]]);
  t.after(() => fs.rmSync(ok, { recursive: true, force: true }));
  assert.equal(discardedCommitsAreDisposable(ok).disposable, true, "无独有提交 ⇒ 可弃（无物可丢）");

  const bad = makeThirdPartyRoot("ac207-verdict-bad", { "src/lib.js": "1;\n" },
    [["rm", "-q", "src/lib.js"], ["commit", "-q", "-m", "develop: drop"]]);
  t.after(() => fs.rmSync(bad, { recursive: true, force: true }));
  fs.writeFileSync(path.join(bad, "src/lib.js"), "2;\n", "utf8");
  git(bad, "add", ".");
  git(bad, "commit", "-q", "-m", "release");
  assert.deepEqual(discardedCommitsAreDisposable(bad), { disposable: false, reason: "non-doc-paths", offendingPaths: ["src/lib.js"] });

  // 读不懂（非 git 目录）⇒ unreadable，⛔ 不与「可弃」同形。
  const nongit = fs.mkdtempSync(path.join(os.tmpdir(), "ac207-nongit-"));
  t.after(() => fs.rmSync(nongit, { recursive: true, force: true }));
  assert.equal(discardedCommitsAreDisposable(nongit).disposable, false, "读不懂 ⇒ 不放行（fail-closed）");
  assert.equal(discardedCommitsAreDisposable(nongit).reason, "unreadable", "读不懂是与「不可弃」可区分的独立取值");
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// git C-quote 击穿路径判据（gap-meta-discardedtouchedpaths）
//
// 生产读数（2026-12-06T22:48:17Z，meta-driver 机械采集）：`syncHealth.lastDocToDevelop = "refused"`，
// 成因 `reason=non-doc-paths, offendingPaths=["goals/AC-950-\346…md"]` —— develop..HEAD 里唯一一条
// 提交只碰 `goals/AC-950-<中文>.md`，但 `git log --name-only` 默认把非 ASCII 文件名输出成 C-quoted
// 形态（前导 `"` + 八进制转义），`isDiscardableSurfacePath` 的逐字节匹配遂判它**不是** doc 路径
// ⇒ take-develop 每 tick 拒绝、同步永久冻结（冻结期间不算「成功」，阻塞靠该读数升级）。
//
// 修法 = 四处输出路径的 git 调用都带 `-c core.quotepath=false`（硬规则 5b：同载体内成簇的兄弟实例
// 一起修——`git log --name-only` / `git ls-tree --name-only` / `git status --porcelain` 三件事在
// 实测里都 C-quote：见本文件顶部注释）。下面的用例各自对应一处调用点，且都【从生产入口读】，
// ⛔ 不 mock：改坏任一处 ⇒ 对应臂变红（DoD「判据能取假」）。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

/** 可弃性夹具：base 提交 → 分叉 author 上一条只碰 `rel` 的提交 → develop 上一条独立提交。
 *  （与任务 AC 里的 `fixture()` 同形；`rel` 的目录由本函数创建。） */
function makeDiscardFixture(tag, rel) {
  const root = makeGitRoot(tag);
  fs.writeFileSync(path.join(root, "tasks", "base.md"), "---\nid: base\nstatus: ready\n---\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "base");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", "author");
  const f = path.join(root, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, "x\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "author-only");
  git(root, "checkout", "-q", "develop");
  fs.writeFileSync(path.join(root, "tasks", "dev.md"), "---\nid: dev\nstatus: ready\n---\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "dev");
  git(root, "checkout", "-q", "author");
  return root;
}

test("quotepath AC1 (正臂) — 非 ASCII 文件名的 goals/ 提交被判可弃（disposable:true）", (t) => {
  const cases = ["goals/AC-950-中文目标.md", "goals/AC-951-中文.md", "docs/references/维度边界.md"];
  for (const rel of cases) {
    const root = makeDiscardFixture(`qp-doc-${Buffer.from(rel).toString("hex").slice(0, 8)}`, rel);
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    // 前置：git 默认确实会 C-quote 这条路径（否则本用例空转 —— 硬规则 4 的「判据能取假」）。
    const quoted = execFileSync("git", ["-C", root, "log", "--pretty=format:", "--name-only", "develop..HEAD"],
      { encoding: "utf8" }).split("\n").filter(Boolean);
    assert.equal(quoted.length, 1, "前置：恰一条被丢弃的提交");
    assert.match(quoted[0], /^".*"$/, "前置：非 ASCII 路径默认被引号包住");
    assert.match(quoted[0], /\\[0-7]{3}/, "前置：引号内是八进制转义形态（与生产读数同形）");
    const v = discardedCommitsAreDisposable(root);
    assert.deepEqual(v, { disposable: true, reason: "disposable", offendingPaths: [] },
      `${rel} 只碰 DOC_SURFACES ⇒ 必须可弃（C-quote 不得再把合法 doc 路径判成越界）`);
  }
});

test("quotepath AC1 (负臂) — packages/ 代码提交仍判 non-doc-paths（守卫不被放宽）", (t) => {
  const root = makeDiscardFixture("qp-code", "packages/quay/src/x.ts");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(discardedCommitsAreDisposable(root),
    { disposable: false, reason: "non-doc-paths", offendingPaths: ["packages/quay/src/x.ts"] },
    "代码路径仍必须阻断 take-develop —— quotepath=false 不得把守卫放宽成「什么都可弃」");
});

test("quotepath sibling① — lsTreeDir 的 tasks/*.md 计数认得非 ASCII 文件名（develop 无板 ⇒ 仍拒绝）", (t) => {
  // HEAD 的任务板只有【非 ASCII 文件名】的任务（⛔ 不掺任何 ASCII .md，否则 pre-fix 也会数出 1）；
  // develop 侧删掉整个 tasks/、且再无别的 .md ⇒ boardOnHead 必须是 1（pre-fix 被 `.endsWith(".md")`
  // 过滤掉成 0 ⇒ 条件② 不触发 ⇒ 允许 reset 抹掉任务板）。
  const root = makeGitRoot("qp-board");
  fs.writeFileSync(path.join(root, "tasks", "任务-中文.md"), "---\nid: 任务-中文\nstatus: ready\n---\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "board with a non-ASCII task file");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", "author");
  git(root, "checkout", "-q", "develop");
  git(root, "rm", "-q", "-r", "tasks");
  git(root, "commit", "-q", "-m", "develop-side: legacy tree without a task board");
  git(root, "checkout", "-q", "author");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const v = discardedCommitsAreDisposable(root);
  assert.equal(v.disposable, false, "⛔ 允许 reset 会把 HEAD 的任务板清零");
  assert.equal(v.reason, "develop-missing-task-board", "重命名/删除路径须被数出来 ⇒ 成因落在 ②");
});

test("quotepath sibling② — workingTreeDirtiness 的路径是原始 UTF-8（⛔ 不是 C-quoted 文本）", (t) => {
  const root = makeGitRoot("qp-status");
  fs.writeFileSync(path.join(root, ".gitignore"), ".quay/*.jsonl\n");
  git(root, "add", "-A"); git(root, "commit", "-q", "-m", "baseline");
  const rel = "goals/AC-950-中文目标.md";
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), "x\n");
  const relDirty = "goals/AC-952-中文.md";
  fs.mkdirSync(path.dirname(path.join(root, relDirty)), { recursive: true });
  fs.writeFileSync(path.join(root, relDirty), "x\n");
  git(root, "add", relDirty); git(root, "commit", "-q", "-m", "tracked");
  fs.writeFileSync(path.join(root, relDirty), "y\n"); // 已跟踪未提交改动
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const dirt = workingTreeDirtiness(root);
  assert.equal(dirt.readable, true);
  // 前置：默认 porcelain 确实 C-quote（本用例不空转）。
  assert.match(git(root, "status", "--porcelain", "--untracked-files=all"), /^ M "/m, "前置：默认输出被引号包住");
  assert.deepEqual(dirt.untracked, [rel], `未跟踪读数须是原始路径，实得 ${JSON.stringify(dirt.untracked)}`);
  assert.deepEqual(dirt.trackedDirty, [relDirty], `已跟踪脏读数须是原始路径，实得 ${JSON.stringify(dirt.trackedDirty)}`);
  assert.ok([...dirt.untracked, ...dirt.trackedDirty].every((p) => !p.includes('"') && !p.includes("\\")),
    "路径里不得残留引号/八进制转义（它们会被原样写进拒绝事件，使读数不可与真实路径比对）");
});

test("quotepath sibling③ — listTaskFiles 认得非 ASCII 任务文件名 ⇒ 状态对齐不再静默跳过它", (t) => {
  // doc 侧 done vs develop 侧 ready：优先级胜者是 doc 侧（done）⇒ 必须进 alignments 回写。
  // pre-fix：ls-tree 输出 C-quoted ⇒ `.endsWith(".md")` 不命中 ⇒ 该任务【从未被扫描】，
  // merge -X theirs 后它的状态被 develop 的 ready 静默盖掉（任务板状态损失，且无任何落痕）。
  const root = makeGitRoot("qp-aligns");
  const rel = "tasks/任务-中文.md";
  fs.writeFileSync(path.join(root, rel), "---\nid: 任务-中文\nstatus: ready\n---\n");
  git(root, "add", "-A"); git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", "author");
  fs.writeFileSync(path.join(root, rel), "---\nid: 任务-中文\nstatus: done\n---\n");
  git(root, "add", "-A"); git(root, "commit", "-q", "-m", "tasks: done");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const scan = collectStatusAlignments(root, "author");
  assert.equal(scan.alignments.get(rel), "done",
    `doc 侧更前进的任务须被对齐，实得 ${JSON.stringify([...scan.alignments])}`);
  assert.deepEqual(scan.notEvaluated, [], "非 ASCII 文件名 ⇒ 已评估，⛔ 不得落进「读不懂」");
});

test("AC4 (端到端负控制) — meta-cc 副本形态上跑一次【真实任务提交】路径：tasks/*.md 计数与提交数不减少", (t) => {
  // 走生产入口 markNeedsHuman（它 commitTaskFile 后调 syncDocDevelopBidirectional，与 promotion/worker
  // 驱动翻转同一条链），⛔ 不是直接调被测函数。
  const root = makeThirdPartyRoot("ac207-e2e", {
    "tasks/gap-nh.md": "---\nid: gap-nh\nstatus: ready\n---\n## Proposal\n\nprose\n\n## Touches\n\n- src/own.ts\n",
    "src/lib.js": "module.exports = 1;\n",
    ".quay/config.yml": "providers:\n  native:\n    enabled: true\n",
  }, [["rm", "-q", "src/lib.js"], ["commit", "-q", "-m", "develop: drop legacy lib"],
      ["rm", "-q", "-r", "tasks"], ["commit", "-q", "-m", "develop: no board"]]);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "src/lib.js"), "module.exports = 2;\n", "utf8");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "chore: release v3.8.4");

  // 直接量（⛔ 不经 shell/$PATH 辅助）：文件系统计数 + git 提交数。
  const before = {
    tasks: taskFileCount(root),
    commits: Number(git(root, "rev-list", "--count", "HEAD").trim()),
    head: git(root, "rev-parse", "HEAD").trim(),
  };
  assert.equal(before.tasks, 1, "前置：任务板此刻有 1 个任务文件");

  const r = markNeedsHuman(root, "gap-nh", "AC4 e2e 负控制");
  assert.equal(r.ok, true, "真实任务提交路径确实执行了（⛔ 未执行 ⇒ 本控制空转）");
  assert.equal(r.committed, true, "任务文件确实被提交（本条控制的前提）");

  const after = {
    tasks: taskFileCount(root),
    commits: Number(git(root, "rev-list", "--count", "HEAD").trim()),
    head: git(root, "rev-parse", "HEAD").trim(),
  };
  assert.ok(after.tasks >= before.tasks, `tasks/*.md 计数减少：${before.tasks} → ${after.tasks}`);
  assert.equal(after.tasks, before.tasks, "任务文件计数不减少");
  assert.ok(after.commits > before.commits, `提交数应【增加】（本次提交）——实得 ${before.commits} → ${after.commits}`);
  assert.equal(git(root, "rev-parse", "--abbrev-ref", "HEAD").trim(), "main", "仍在项目主线 main 上（⛔ 未被 reset 挪走）");
  assert.ok(fs.existsSync(path.join(root, ".quay", "config.yml")), "provider 绑定仍在");
  const refused = syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-take-develop-refused");
  assert.ok(refused, "破坏性终局解被拒绝（落痕）");
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// 终局解的【工作树】守卫（gap-develop-sync-take-develop-reset-hard-wipes-uncommitted-tracked-edits-
// in-shared-checkout）
//
// sibling 任务守的是 reset --hard 丢【提交】的那半边（`discardedCommitsAreDisposable`）。它不守
// 【工作树】。而 `git reset --hard develop` 同时静默丢工作树状态：
//   (1) 已跟踪文件的未提交改动（实测：reset 后内容复原为 develop 版本，exit 0）；
//   (2) develop 树里有的未跟踪文件（实测：被 develop 版本静默替换；不在 develop 树里的则保留）。
// 实测生产（ClaudeCodeUI 2026-10-14）：take-develop 的 reset 抹掉了人已授权、尚未提交的
// `.quay/config.yml` 启用块（arch_discovery / discovery_method），两个 routine 静默停用，**事件只记
// `discardedCount:0`**（它数提交，不数工作树——「reset 没丢东西」是假设而非测量）。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

const CONFIG_BASELINE = "providers:\n  native:\n    enabled: true\n";
// develop 侧也改 config.yml ⇒ author 检出上的未提交改动会阻塞 merge（「Your local changes … would be
// overwritten by merge」），与生产里「未跟踪文件阻塞 merge」同形——两者都让 merge 抛错 ⇒ 走到终局解。
const CONFIG_DEVELOP = "providers:\n  native:\n    enabled: true\n  # develop-side change\n";

/** 生产同形夹具（ClaudeCodeUI 2026-10-14 的事件序列）：author 分支 **严格落后** develop（无独有提交
 *  ⇒ `git log develop..HEAD` 为空 ⇒ 终局解事件 `discardedCount:0`），工作树上带着会阻塞 merge 的状态。
 *  `developSets`：develop 侧就地改写的已跟踪文件（⇒ 与 author 的未提交改动相撞，阻塞 merge）。
 *  `dirtyFiles`：author 检出上的**已跟踪**未提交改动（reset --hard 会静默抹掉的那一类）。
 *  `untrackedBlocking`：author 检出上的**未跟踪**文件（路径同时被 develop 提交 ⇒ `reset --hard` 会静默
 *  覆盖它们，也正是生产里阻塞 merge 的 `experiments/.../{README.md,digest.py}`）。 */
function makeBehindFixture(tag, { developSets = {}, dirtyFiles = {}, untrackedBlocking = [] } = {}) {
  const root = makeGitRoot(tag);
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), CONFIG_BASELINE, "utf8");
  fs.writeFileSync(path.join(root, "docs", "notes.md"), "# notes\n", "utf8"); // 另一个已跟踪文件（develop 不碰）
  // 生产同形：同步自身的运行时事件日志（`.quay/doc-develop-sync.jsonl`）是 gitignored 的
  // （CLAUDE.md「gitignored 运行时日志」）——否则同步在 take-develop 前写下的自己的 log 会被
  // 脏态读数当成未跟踪文件（把它自己算成「工作树脏」）。
  fs.writeFileSync(path.join(root, ".gitignore"), ".quay/*.jsonl\n", "utf8");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "branch", "author");
  git(root, "checkout", "-q", "develop");
  for (const [rel, content] of Object.entries(developSets)) fs.writeFileSync(path.join(root, rel), content, "utf8");
  for (const rel of untrackedBlocking) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), "from-develop\n", "utf8");
  }
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "develop-side: edits + new paths");
  git(root, "checkout", "-q", "author"); // author = baseline（落后 develop，⛔ 无独有提交）
  for (const rel of untrackedBlocking) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), "UNTRACKED-LOCAL\n", "utf8"); // ⛔ 未 add：author 侧的未跟踪形态
  }
  for (const [rel, content] of Object.entries(dirtyFiles)) fs.writeFileSync(path.join(root, rel), content, "utf8");
  return root;
}

/** 结构冲突夹具（clean-tree 也能触发终局解）：develop 删 `tasks/gap-b.md` / author 改它 ⇒
 *  modify/delete，`-X theirs` 消解不了。author 有 1 个独有提交（⇒ `discardedCount:1`）。 */
function makeStructuralConflictFixture(tag) {
  const root = makeGitRoot(tag);
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  writeTask(root, "gap-b", "---\nid: gap-b\nstatus: ready\n---");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), CONFIG_BASELINE, "utf8");
  fs.writeFileSync(path.join(root, ".gitignore"), ".quay/*.jsonl\n", "utf8");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", "author");
  git(root, "checkout", "-q", "develop");
  git(root, "rm", "-q", "tasks/gap-b.md");
  git(root, "commit", "-q", "-m", "develop-side: delete gap-b");
  git(root, "checkout", "-q", "author");
  writeTask(root, "gap-b", "---\nid: gap-b\nstatus: done\n---");
  git(root, "add", "tasks/gap-b.md");
  git(root, "commit", "-q", "-m", "tasks: gap-b ready→done（promotion-driver 机械晋升）");
  return root;
}

test("AC1 — author 检出上有【已跟踪文件的未提交改动】阻塞 merge ⇒ 拒绝 take-develop，改动存活（pre-fix 见 AC 证据）", (t) => {
  const root = makeBehindFixture("acws-ac1", {
    developSets: { ".quay/config.yml": CONFIG_DEVELOP },
    dirtyFiles: { ".quay/config.yml": "providers:\n  native:\n    enabled: true\n  arch_discovery:\n    enabled: true\n" },
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  // 前置：工作树确有未提交的已跟踪改动（否则本控制空转）。
  assert.match(git(root, "status", "--porcelain"), /^ M \.quay\/config\.yml$/m, "前置：.quay/config.yml 有未提交改动");

  const result = syncDocDevelopBidirectional(root);
  assert.equal(result, "synced", "同步确实跑到终局解路径（⛔ 未执行 ⇒ 本控制空转）");

  // 直接量（⛔ 不经事件、不经代理量，硬规则 4b）：文件内容本身。
  const content = fs.readFileSync(path.join(root, ".quay", "config.yml"), "utf8");
  assert.match(content, /arch_discovery/, "⛔ 未提交的已跟踪改动被 reset 抹掉 —— 编辑必须存活");
  assert.notEqual(git(root, "rev-parse", "HEAD").trim(), git(root, "rev-parse", "develop").trim(),
    "拒绝 ⇒ ⛔ 未 reset（HEAD 未落在 develop）");

  const refused = syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-take-develop-refused");
  assert.ok(refused, "必须落一条可区分的【拒绝】事件（⛔ 与「已同步」同形则等于静默）");
  assert.equal(refused.reason, "dirty-working-tree");
  assert.ok(
    refused.offendingPaths.includes(".quay/config.yml"),
    `dirty 路径须枚举，实得 ${JSON.stringify(refused.offendingPaths)}`,
  );
  assert.deepEqual(refused.workingTree.trackedDirty, [".quay/config.yml"], "事件 schema 须记工作树读数（point 3）");
  // 生产同形：作者无独有提交 ⇒ 事件里的 discardedCount 恒为 0（它只数提交，从不数工作树——这正是缺口）。
  assert.equal(refused.discardedCount, 0, "生产同形：discardedCount:0 而工作树确有东西被保住");
  assert.equal(syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-resolved"), undefined,
    "⛔ 不得同时写「已解决/已丢弃」事件（拒绝与成功不同形）");
});

test("AC2 — 干净工作树 + 同样走终局解 ⇒ 行为与 pre-fix 逐字不变：reset 照常执行、无拒绝事件", (t) => {
  const root = makeStructuralConflictFixture("acws-ac2");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.equal(git(root, "status", "--porcelain").trim(), "", "前置：工作树干净");

  const result = syncDocDevelopBidirectional(root);
  assert.equal(result, "synced");
  const resolved = syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-resolved");
  assert.ok(resolved, "干净工作树仍走到终局解（事件存在）");
  assert.equal(resolved.resolution, "discarded-doc-commits", "resolution 逐字保留（旧行为不变）");
  assert.equal(resolved.branch, "author", "doc 分支运行时派生 = author");
  assert.equal("workingTree" in resolved, false, "干净树 ⇒ 事件不带 workingTree 键（逐字不变）");
  assert.equal(syncEvents(root).filter((e) => e.event === "doc-develop-sync-semantic-take-develop-refused").length, 0,
    "干净树不产生拒绝事件");
  assert.equal(
    git(root, "rev-parse", "HEAD").trim(),
    git(root, "rev-parse", "develop").trim(),
    "reset --hard develop 照旧执行（HEAD 落在 develop）",
  );
});

test("AC3 — 生产形态：未跟踪文件阻塞 merge（develop 树里有同名路径）被记录，且无已跟踪文件损失", (t) => {
  const blocking = "experiments/voice-realtime-relay-mode-replay/README.md";
  // develop 只新增那个未跟踪同名路径（⛔ 不碰任何已跟踪文件）⇒ merge 的【唯一】阻塞者是未跟踪文件，
  // ff-error 的 stderr 就是生产里那句「untracked working tree files would be overwritten by merge」。
  const root = makeBehindFixture("acws-ac3", {
    untrackedBlocking: [blocking],
    dirtyFiles: { "docs/notes.md": "# notes\n\nlocal uncommitted edit\n" }, // 已跟踪、但不是 merge 的阻塞者
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  // 前置：production 的两个读数同时在场——未跟踪阻塞文件 + 已跟踪未提交改动。
  assert.match(git(root, "status", "--porcelain", "--untracked-files=all"),
    new RegExp(`^\\?\\? ${blocking.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"),
    "前置：阻塞 merge 的未跟踪文件在场");
  assert.match(git(root, "status", "--porcelain", "--untracked-files=all"), /^ M docs\/notes\.md$/m,
    "前置：已跟踪未提交改动在场");

  syncDocDevelopBidirectional(root);

  // ① ff-error 记录的正是生产的未跟踪阻塞形态（可归因——这正是生产 06:43:39 那条事件）。
  const ffErr = syncEvents(root).find((e) => e.event === "doc-develop-sync-ff-error" && e.phase === "merge");
  assert.ok(ffErr, "必须落 ff-error（phase=merge）事件");
  assert.match(String(ffErr.detail), /untracked working tree files would be overwritten by merge/,
    `ff-error 须是生产的未跟踪阻塞形态，实得 ${JSON.stringify(ffErr.detail)}`);
  // ② 无已跟踪文件损失（AC3 的直接量：那个未提交的已跟踪改动必须存活）。
  assert.match(
    fs.readFileSync(path.join(root, "docs", "notes.md"), "utf8"),
    /local uncommitted edit/,
    "⛔ 已跟踪文件被 reset 抹掉 —— 这正是生产里丢掉 .quay/config.yml 的形态",
  );
  // ③ 阻塞 merge 的未跟踪路径被记进事件（⛔ 不是「被 reset 悄悄解决了」）。
  const refused = syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-take-develop-refused");
  assert.ok(refused, "必须拒绝（落痕）");
  assert.ok(
    refused.workingTree.untracked.includes(blocking),
    `未跟踪阻塞路径须枚举，实得 ${JSON.stringify(refused.workingTree.untracked)}`,
  );
  // ④ 未跟踪文件本身也存活（拒绝 ⇒ 未被 reset 静默覆盖）。
  assert.equal(fs.readFileSync(path.join(root, blocking), "utf8"), "UNTRACKED-LOCAL\n", "未跟踪文件未被覆盖");
});

test("AC3② — 只有未跟踪文件（路径在 develop 树里）时也拒绝：成因可区分（untracked-would-be-overwritten）", (t) => {
  const blocking = "src/added-by-develop.js";
  const root = makeBehindFixture("acws-ac3b", { untrackedBlocking: [blocking] });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  syncDocDevelopBidirectional(root);
  const refused = syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-take-develop-refused");
  assert.ok(refused, "必须拒绝");
  assert.equal(refused.reason, "untracked-would-be-overwritten", "成因与 dirty-working-tree 可区分（两条独立条件）");
  assert.ok(refused.offendingPaths.includes(blocking), "越界路径须枚举");
  assert.equal(fs.readFileSync(path.join(root, blocking), "utf8"), "UNTRACKED-LOCAL\n", "未被 reset 覆盖");
  assert.equal(syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-resolved"), undefined, "无 resolved 事件");
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// 已跟踪脏文件的【可弃性】判别（gap-ac991-report-refresh-producer-not-on-production-surface）
//
// 生产读数（2026-12-16T20:0xZ，主检出）：`.quay/doc-develop-sync.jsonl` 里 16 条 `ff-error` 逐字点名
// `tasks/gap-meta-report-refresh-routine.md`（"Your local changes … would be overwritten by merge"），
// 首末 20:01:32Z→20:11:16Z，同期一条 `semantic-take-develop-refused`（`reason=dirty-working-tree`）。
// 冻结点不是「有待丢的信息」，而是**盘上字节已经是 develop 的字节**、只差一个提交：解冻它的那次提交
// `86484c662` 的 blob = `4afb527b8` = `develop:tasks/gap-meta-report-refresh-routine.md`
// （`git rev-parse 86484c662:tasks/…`）。⇒ 守卫必须区分「盘上 == develop 侧字节」（零信息损失）与
// 「盘上有 develop 没有的内容」（⛔ 必须拒绝，人 2026-11-06 裁定逐字保留）。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

const DONE_C = "---\nid: gap-c\nstatus: done\n---\n";
const READY_C = "---\nid: gap-c\nstatus: ready\n---\n";

/** 生产同形夹具：develop 侧把 `tasks/gap-c.md` 翻成 done（入站提交），author 检出上盘上写的
 *  **就是 develop 那份字节**却没提交（` M tasks/gap-c.md`，而 `git diff develop -- …` 为空）。
 *   · mode="structural" — author 另有独有提交（modify/delete）⇒ 语义兜底走到 take-develop 终局解；
 *   · mode="behind"     — author 是 develop 的严格祖先 ⇒ 走 develop→doc 的 ff 半。
 *  `localContent` 覆盖盘上字节（负控制：develop 没有的内容 ⇒ 必须拒绝/不许动）。
 *  `codeDirty`：再放一个**文档面之外**的 develop-equal 脏文件（钉住豁免的面边界，兄弟实例）。
 *  `unrelatedDirty`：再放一个**入站提交没碰**的独有内容脏 doc 文件（它本就不阻塞快进）。 */
function makeSupersededDirtFixture(tag, { mode = "structural", localContent = DONE_C, codeDirty = false, unrelatedDirty = false } = {}) {
  const root = makeGitRoot(tag);
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  writeTask(root, "gap-b", "---\nid: gap-b\nstatus: ready\n---");
  writeTask(root, "gap-c", READY_C);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), CONFIG_BASELINE, "utf8");
  fs.writeFileSync(path.join(root, ".gitignore"), ".quay/*.jsonl\n", "utf8");
  fs.mkdirSync(path.join(root, "src"), { recursive: true });
  fs.writeFileSync(path.join(root, "src", "lib.js"), "module.exports = 1;\n", "utf8");
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.writeFileSync(path.join(root, "docs", "notes.md"), "# notes\n", "utf8"); // 入站提交⛔不碰的另一个 doc 文件
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "branch", "author");
  git(root, "checkout", "-q", "develop");
  writeTask(root, "gap-c", DONE_C); // 入站提交：develop 侧独有的 gap-c=done
  if (mode === "structural") git(root, "rm", "-q", "tasks/gap-b.md"); // ⇒ author 改成 modify/delete
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "develop-side: gap-c done（+ structural delete）");
  if (codeDirty) {
    // 代码面的 develop-equal 脏文件需要 develop 侧先有一份不同字节（同胞：`src/lib.js` 1 → 2）。
    fs.writeFileSync(path.join(root, "src", "lib.js"), "module.exports = 2;\n", "utf8");
    git(root, "add", "src/lib.js");
    git(root, "commit", "-q", "-m", "develop-side: src/lib.js bump");
  }
  git(root, "checkout", "-q", "author");
  if (mode === "structural") {
    writeTask(root, "gap-b", "---\nid: gap-b\nstatus: done\n---");
    git(root, "add", "tasks/gap-b.md");
    git(root, "commit", "-q", "-m", "tasks: gap-b ready→done（promotion-driver 机械晋升）");
  }
  // 盘上写 develop 的字节（或负控制内容），⛔ 不 add、⛔ 不 commit：正是生产冻结点。
  writeTask(root, "gap-c", localContent);
  if (codeDirty) fs.writeFileSync(path.join(root, "src", "lib.js"), "module.exports = 2;\n", "utf8");
  if (unrelatedDirty) fs.writeFileSync(path.join(root, "docs", "notes.md"), "# notes\n\n本地独有改动\n", "utf8");
  return root;
}

test("AC2 (正控·终局解半) — 盘上字节 == develop 侧字节的脏任务文件不再阻塞 take-develop：同步收敛且零信息损失", (t) => {
  const root = makeSupersededDirtFixture("ac991-terminal-positive", { mode: "structural" });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  // 前置（⛔ 三个读数缺一则本控制空转）：已跟踪脏 + 内容 == develop 侧 + author 有独有提交。
  assert.match(git(root, "status", "--porcelain", "tasks/gap-c.md"), /^ M tasks\/gap-c\.md$/m,
    "前置：gap-c 有未提交的已跟踪改动");
  assert.equal(git(root, "diff", "develop", "--", "tasks/gap-c.md"), "", "前置：盘上字节与 develop 侧逐字节相同");
  assert.ok(Number(git(root, "rev-list", "--count", "develop..HEAD").trim()) >= 1, "前置：author 有独有提交（走终局解）");

  const result = syncDocDevelopBidirectional(root);

  // ① 直接量：HEAD 落在 develop 上（同步真的收敛，⛔ 不是「事件好看」），盘上仍是 develop 的字节。
  assert.equal(result, "synced");
  assert.equal(git(root, "rev-parse", "HEAD").trim(), git(root, "rev-parse", "develop").trim(),
    "同步必须收敛（⛔ 仍停在 HEAD≠develop ⇒ 与冻结点同形）");
  assert.equal(fs.readFileSync(path.join(root, "tasks", "gap-c.md"), "utf8"), git(root, "show", "develop:tasks/gap-c.md"),
    "reset --hard develop 写回的是 develop 的字节（零信息损失）");
  // ② 不再有 dirty-working-tree 拒绝（AC 点名的失败态）。
  assert.equal(syncEvents(root).filter((e) => e.event === "doc-develop-sync-semantic-take-develop-refused").length, 0,
    "⛔ 仍落 take-develop 拒绝 ⇒ 本臂红（这正是生产冻了 13 分钟的那条）");
  // ③ ⛔ 不是「静默放行」：被覆盖掉的已跟踪脏路径必须出现在 resolved 事件里（硬规则 3b）。
  const resolved = syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-resolved");
  assert.ok(resolved, "终局解必须落 resolved 事件");
  assert.deepEqual(resolved.supersededDirty, ["tasks/gap-c.md"],
    `被覆盖的 develop-equal 脏路径须枚举，实得 ${JSON.stringify(resolved.supersededDirty)}`);
});

test("AC2 (负控制·终局解半) — 含 develop 没有的独有内容的脏任务文件仍必须拒绝（reason=dirty-working-tree，内容存活）", (t) => {
  const UNIQUE = "---\nid: gap-c\nstatus: done\n---\n\n## 本地独有内容（develop 没有）\n";
  const root = makeSupersededDirtFixture("ac991-terminal-negative", { mode: "structural", localContent: UNIQUE });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.notEqual(git(root, "diff", "develop", "--", "tasks/gap-c.md"), "", "前置：盘上字节与 develop 侧不同");
  const onDiskBefore = fs.readFileSync(path.join(root, "tasks", "gap-c.md"), "utf8");

  syncDocDevelopBidirectional(root);

  const refused = syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-take-develop-refused");
  assert.ok(refused, "必须拒绝（人 2026-11-06 裁定：工作树不干净即有意拒绝）");
  assert.equal(refused.reason, "dirty-working-tree", "成因逐字保留");
  assert.ok(refused.offendingPaths.includes("tasks/gap-c.md"),
    `独有内容的脏路径须枚举，实得 ${JSON.stringify(refused.offendingPaths)}`);
  // 直接量：独有内容存活（⛔ 被 reset 抹掉 ⇒ 红）。
  assert.equal(fs.readFileSync(path.join(root, "tasks", "gap-c.md"), "utf8"), onDiskBefore, "独有内容必须存活");
  assert.equal(syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-resolved"), undefined,
    "拒绝与成功不同形（⛔ 同时落 resolved ⇒ 假）");
});

test("AC2 (兄弟实例·面边界) — 文档面【之外】的 develop-equal 脏文件仍拒绝：豁免只覆盖 DOC_SURFACES", (t) => {
  const root = makeSupersededDirtFixture("ac991-surface-boundary", { mode: "structural", codeDirty: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.equal(git(root, "diff", "develop", "--", "src/lib.js"), "", "前置：代码文件盘上字节 == develop 侧");
  assert.match(git(root, "status", "--porcelain", "src/lib.js"), /^ M src\/lib\.js$/m, "前置：它是已跟踪脏文件");

  syncDocDevelopBidirectional(root);

  const refused = syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-take-develop-refused");
  assert.ok(refused, "代码树的脏文件仍必须拒绝（取 develop 的授权范围是 doc 投影，⛔ 不是代码树）");
  assert.equal(refused.reason, "dirty-working-tree");
  assert.deepEqual(refused.offendingPaths, ["src/lib.js"], "offendingPaths 只含代码面那条（doc 面那条已归 superseded）");
  assert.equal(fs.readFileSync(path.join(root, "src", "lib.js"), "utf8"), "module.exports = 2;\n", "代码文件未被 reset");
});

test("AC2 (正控·ff 半) — author 严格落后 + 盘上字节 == develop 字节 ⇒ developToDoc 不再是 error（快进真的发生）", (t) => {
  const root = makeSupersededDirtFixture("ac991-ff-positive", { mode: "behind" });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.equal(git(root, "rev-list", "--count", "develop..HEAD").trim(), "0", "前置：author 是 develop 的严格祖先");
  assert.match(git(root, "status", "--porcelain", "tasks/gap-c.md"), /^ M tasks\/gap-c\.md$/m, "前置：已跟踪脏");

  const result = syncDocDevelopBidirectional(root);
  assert.equal(result, "synced");

  // ① 直接量：两 ref 相等（ff 真的执行了，⛔ 不是只写了条事件）。
  assert.equal(git(root, "rev-parse", "HEAD").trim(), git(root, "rev-parse", "develop").trim(), "快进后 doc == develop");
  assert.equal(fs.readFileSync(path.join(root, "tasks", "gap-c.md"), "utf8"), git(root, "show", "develop:tasks/gap-c.md"),
    "盘上仍是 develop 的字节");
  // ② AC 点名的读数：双向汇总里 developToDoc 不再是 error。
  const rows = syncEvents(root).filter((e) => e.event === "doc-develop-sync-bidirectional");
  assert.ok(rows.length >= 1, "双向汇总事件存在");
  assert.equal(rows[rows.length - 1].developToDoc, "synced",
    `developToDoc 须是 synced，实得 ${JSON.stringify(rows[rows.length - 1].developToDoc)}`);
  // ③ 复归动作可查（⛔ 与「本来就没有脏文件」同形）。
  const restored = syncEvents(root).find((e) => e.event === "doc-develop-sync-superseded-dirt-restored");
  assert.ok(restored, "须落 superseded-dirt-restored 事件");
  assert.deepEqual(restored.paths, ["tasks/gap-c.md"]);
});

test("AC2 (负控制·ff 半) — 含独有内容的脏文件在场时 ff 仍红（ff-error 落痕）且内容存活", (t) => {
  const UNIQUE = "---\nid: gap-c\nstatus: done\n---\n\n## 本地独有内容（develop 没有）\n";
  const root = makeSupersededDirtFixture("ac991-ff-negative", { mode: "behind", localContent: UNIQUE });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const onDiskBefore = fs.readFileSync(path.join(root, "tasks", "gap-c.md"), "utf8");

  syncDocDevelopBidirectional(root);

  const ffErr = syncEvents(root).find((e) => e.event === "doc-develop-sync-ff-error" && e.phase === "merge");
  assert.ok(ffErr, "独有内容的脏文件仍让 ff 失败并落痕（⛔ 静默快进把它抹掉 ⇒ 假）");
  assert.match(String(ffErr.detail), /tasks\/gap-c\.md/, `ff-error 须点名阻塞路径，实得 ${JSON.stringify(ffErr.detail)}`);
  assert.equal(fs.readFileSync(path.join(root, "tasks", "gap-c.md"), "utf8"), onDiskBefore, "独有内容必须存活");
  assert.equal(syncEvents(root).find((e) => e.event === "doc-develop-sync-superseded-dirt-restored"), undefined,
    "没有 superseded 路径 ⇒ 不写复归事件");
});

test("AC2 (正控·混合脏态) — 另有【入站提交没碰】的独有内容脏 doc 时，被 supersede 的那条仍不阻塞快进（收敛，且独有内容存活）", (t) => {
  const root = makeSupersededDirtFixture("ac991-ff-mixed", { mode: "behind", unrelatedDirty: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const notesBefore = fs.readFileSync(path.join(root, "docs", "notes.md"), "utf8");

  syncDocDevelopBidirectional(root);

  assert.equal(git(root, "rev-parse", "HEAD").trim(), git(root, "rev-parse", "develop").trim(),
    "入站提交没碰的脏路径本就不阻塞快进 ⇒ 复归 superseded 后必须收敛");
  const rows = syncEvents(root).filter((e) => e.event === "doc-develop-sync-bidirectional");
  assert.equal(rows[rows.length - 1].developToDoc, "synced", "developToDoc 不再是 error");
  assert.equal(fs.readFileSync(path.join(root, "docs", "notes.md"), "utf8"), notesBefore,
    "与入站提交无关的独有内容必须存活（⛔ 被顺手抹掉 ⇒ 红）");
});

test("AC2 (纯函数) — partitionTrackedDirt 三态可区分：superseded / blocking / unreadable（⛔ 读不懂与可弃同形）", (t) => {
  const root = makeSupersededDirtFixture("ac991-partition", { mode: "behind", localContent: DONE_C });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  assert.equal(worktreeMatchesRef(root, "develop", "tasks/gap-c.md"), true, "develop-equal ⇒ true");
  assert.equal(worktreeMatchesRef(root, "develop", "src/lib.js"), true, "未改动 ⇒ 与 develop 同字节 ⇒ true");
  fs.writeFileSync(path.join(root, "tasks", "gap-c.md"), "unique\n", "utf8");
  assert.equal(worktreeMatchesRef(root, "develop", "tasks/gap-c.md"), false, "有差异 ⇒ false");
  assert.equal(worktreeMatchesRef(root, "no-such-ref", "tasks/gap-c.md"), null, "ref 读不懂 ⇒ null（⛔ 不当成一致）");

  writeTask(root, "gap-c", DONE_C); // 盘上恢复成 develop 的那份字节
  fs.writeFileSync(path.join(root, "src", "lib.js"), "LOCAL-UNIQUE\n", "utf8");
  assert.deepEqual(
    partitionTrackedDirt(root, ["tasks/gap-c.md", "src/lib.js"]),
    { superseded: ["tasks/gap-c.md"], blocking: ["src/lib.js"], unreadable: [] },
    "doc 面 develop-equal ⇒ superseded；代码面 ⇒ 永远 blocking（面判定先于内容判定）",
  );
});

test("AC3③ (纯函数) — parsePorcelain 按位置区分已跟踪改动 / 未跟踪 / rename；workingTreeDirtiness 读不懂 ⇒ readable:false", (t) => {
  assert.deepEqual(
    parsePorcelain(" M a.ts\n?? b.js\nA  c.md\nR  old.ts -> new.ts\n"),
    { trackedDirty: ["a.ts", "c.md", "new.ts"], untracked: ["b.js"] },
    "非 `??` 行 = 已跟踪改动（含 staged/rename 的新路径）；`??` 行 = 未跟踪",
  );
  assert.deepEqual(parsePorcelain(""), { trackedDirty: [], untracked: [] }, "空输出 = 干净（⛔ 非「读不懂」）");

  const nongit = fs.mkdtempSync(path.join(os.tmpdir(), "acws-nongit-"));
  t.after(() => fs.rmSync(nongit, { recursive: true, force: true }));
  const d = workingTreeDirtiness(nongit);
  assert.equal(d.readable, false, "非 git 目录 ⇒ readable:false（读不懂 ≠ 干净，硬规则 6）");
  assert.deepEqual(d.trackedDirty, []);
  assert.deepEqual(d.untracked, []);
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// take-develop 拒绝的【消抖】（gap-cross-project-dogfood-quay-self-usage-c2-rk5czv）：同一成因的拒绝
// 不得逐 tick 重发——一次阻塞 = 一条事件（生产实测：一个 `.mcp.json` 脏工作树 25 分钟写出 21 条逐字
// 相同的拒绝事件，淹没 syncHealth 窗口）。成因 = reason + offendingPaths；阻塞被成功同步清除后再阻塞，
// 即便同因也必须落新事件。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

const DIRTY_CONFIG = "providers:\n  native:\n    enabled: true\n  arch_discovery:\n    enabled: true\n";

function countRefusals(root) {
  return syncEvents(root).filter((e) => e.event === "doc-develop-sync-semantic-take-develop-refused").length;
}

test("消抖 — 同一成因的拒绝不逐 tick 重发（一次阻塞 = 一条事件）", (t) => {
  const root = makeBehindFixture("debounce-same-cause", {
    developSets: { ".quay/config.yml": CONFIG_DEVELOP },
    dirtyFiles: { ".quay/config.yml": DIRTY_CONFIG },
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  syncDocDevelopBidirectional(root);
  assert.equal(countRefusals(root), 1, "首次阻塞必须落一条拒绝事件（⛔ 未拒绝 ⇒ 本控制空转）");
  const first = syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-take-develop-refused");
  assert.equal(first.reason, "dirty-working-tree");
  assert.deepEqual(first.offendingPaths, [".quay/config.yml"]);

  // 同一成因再跑一轮同步：拒绝被消抖，不再追加同一条事件。
  syncDocDevelopBidirectional(root);
  assert.equal(countRefusals(root), 1, "同因拒绝不得逐 tick 重发（消抖）");
  assert.equal(
    syncEvents(root).filter((e) => e.event === "doc-develop-sync-semantic-take-develop-refused").length,
    1,
    "拒绝事件条数仍为 1（一次阻塞 = 一条事件）",
  );
});

test("消抖 — 成因变化（offendingPaths 不同）⇒ 落新拒绝事件", (t) => {
  const root = makeBehindFixture("debounce-cause-change", {
    developSets: { ".quay/config.yml": CONFIG_DEVELOP, "docs/notes.md": "# notes\n\ndevelop-side\n" },
    dirtyFiles: { ".quay/config.yml": DIRTY_CONFIG },
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  syncDocDevelopBidirectional(root); // 成因 1：.quay/config.yml
  assert.equal(countRefusals(root), 1);

  // 换成另一个会阻塞 merge 的已跟踪文件：成因 2 = docs/notes.md（config.yml 先还原干净）。
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), CONFIG_BASELINE, "utf8");
  fs.writeFileSync(path.join(root, "docs", "notes.md"), "# notes\n\nlocal second cause\n", "utf8");
  syncDocDevelopBidirectional(root);

  const refusals = syncEvents(root).filter((e) => e.event === "doc-develop-sync-semantic-take-develop-refused");
  assert.equal(refusals.length, 2, "成因变了必须落新拒绝事件");
  assert.deepEqual(refusals.map((r) => r.offendingPaths), [[".quay/config.yml"], ["docs/notes.md"]],
    "两条事件的成因逐条可区分（⛔ 不是计数）");
});

test("消抖 — 阻塞被成功同步清除后再阻塞（同因）⇒ 落新拒绝事件", (t) => {
  const root = makeBehindFixture("debounce-cleared-then-reblocked", {
    developSets: { ".quay/config.yml": CONFIG_DEVELOP },
    dirtyFiles: { ".quay/config.yml": DIRTY_CONFIG },
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  syncDocDevelopBidirectional(root); // 阻塞 1
  assert.equal(countRefusals(root), 1);

  // 清除：工作树还原干净后同步成功（ff-synced），上一次阻塞结束。
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), CONFIG_BASELINE, "utf8");
  syncDocDevelopBidirectional(root);
  assert.equal(countRefusals(root), 1, "清除后不得追加拒绝事件");
  assert.ok(
    syncEvents(root).some((e) => e.event === "doc-develop-sync-ff-synced"),
    "前置：清除路径确实走 ff-synced（⛔ 未成功同步 ⇒ 本控制空转）",
  );

  // develop 再前进，author 重新落后 ⇒ 再次阻塞（成因同为 .quay/config.yml）。
  git(root, "checkout", "-q", "develop");
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), CONFIG_DEVELOP + "  # second develop move\n", "utf8");
  git(root, "add", ".quay/config.yml");
  git(root, "commit", "-q", "-m", "develop-side: move again");
  git(root, "checkout", "-q", "author");
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), DIRTY_CONFIG, "utf8");

  syncDocDevelopBidirectional(root);
  assert.equal(countRefusals(root), 2, "清除后再阻塞（即便同因）必须落新拒绝事件（成功事件打断消抖）");
});


// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-meta-refusetakedevelop — **每一轮**语义兜底都必须留下【自己的】终局：消抖只压「重复的阻塞记录」，
// ⛔ 不压这一轮的结局。
//
// 生产实测（2026-12-30T15:59:53Z，`syncHealth.semanticConflict=17`）：17 轮冲突里只有 4 次 resolved、
// 2 条拒绝事件 —— 其余每一轮都有 `doc-develop-sync-semantic`（phase=begin）而没有 terminal，于是
// 「刚被拒绝、已结束的一轮」与「还在飞的一轮」在载体上同形（硬规则 3b：两种处境无法区分）。
// 成因不是消抖本身错了（它是 gap-cross-project-dogfood-quay-self-usage-c2-rk5czv 的正确修复），
// 而是它把【阻塞记录】与【本轮终局】一起吞了 —— 这两件事必须分开。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

/** 语义兜底的【终局】事件名（枚举，不布尔：⛔ `…-conflict` / `…-status-tie` / `…-status-not-evaluated`
 *  是轮内相位痕迹，轮子还在往下走 —— 把它们算成终局会让「有终局」这一判据恒真、什么也验不到）。 */
const SEMANTIC_ROUND_TERMINALS = new Set([
  "doc-develop-sync-semantic-resolved",
  "doc-develop-sync-semantic-take-develop-refused",
  "doc-develop-sync-semantic-take-develop-refused-debounced",
  "doc-develop-sync-semantic-take-develop-failed",
  "doc-develop-sync-semantic-align-failed",
  "doc-develop-sync-semantic-ff-failed",
]);

/** 按**载体顺序**把每条 begin 与它之后的第一个终局配对（⛔ 不按键名归类、⛔ 不看计数 ——
 *  「begin 与 terminal 在流里相邻、且下一条 begin 之前就结束」正是本判据本身）。 */
function pairSemanticRounds(root) {
  const rounds = [];
  let cur = null;
  for (const e of syncEvents(root)) {
    if (e.event === "doc-develop-sync-semantic") {
      cur = { begin: e, terminal: null };
      rounds.push(cur);
      continue;
    }
    if (cur !== null && cur.terminal === null && SEMANTIC_ROUND_TERMINALS.has(e.event)) cur.terminal = e;
  }
  return rounds;
}

test("every semantic round records a terminal even when the refusal is debounced", (t) => {
  const root = makeBehindFixture("semantic-round-terminal", {
    developSets: { ".quay/config.yml": CONFIG_DEVELOP },
    dirtyFiles: { ".quay/config.yml": DIRTY_CONFIG },
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  // 两轮**同一成因**的 take-develop 拒绝（merge 被脏工作树挡住 ⇒ 终局解守卫拒绝）。
  assert.equal(semanticSyncDocToDevelop(root, DOC_BRANCH), false, "轮 1：工作树守卫拒绝（前置，⛔ 未拒绝 ⇒ 本判据空转）");
  assert.equal(semanticSyncDocToDevelop(root, DOC_BRANCH), false, "轮 2：同因仍被拒绝");

  const rounds = pairSemanticRounds(root);
  assert.equal(rounds.length, 2, "两轮 ⇒ 两条 begin（前置：消抖不得连 begin 一起压）");
  // AC 的核心：每一轮都在【下一条 begin 之前】拥有终局。这条断言若红，说明又回到「刚从的轮与在飞的轮同形」。
  for (const [i, r] of rounds.entries()) {
    assert.ok(r.terminal, `轮 ${i + 1} 的 begin 之后必须有终局（⛔ 「还在飞」与「刚被拒」不得同形）`);
  }
  assert.equal(rounds[0].terminal.event, "doc-develop-sync-semantic-take-develop-refused",
    "轮 1 = 阻塞记录本身（新阻塞，⛔ 不是被消抖的重复）");
  assert.equal(rounds[1].terminal.event, "doc-develop-sync-semantic-take-develop-refused-debounced",
    "轮 2 = 被消抖的那一轮仍落**自己的**终局");

  // 消抖本身必须仍然生效：修法不得退化成「每轮重发阻塞记录」（那正是消抖要消除的洪水）。
  const blockers = syncEvents(root).filter((e) => e.event === "doc-develop-sync-semantic-take-develop-refused");
  assert.equal(blockers.length, 1, "消抖仍生效：一条阻塞 = 一条阻塞记录（⛔ 每轮重发 ⇒ 洪水回归）");

  // 被消抖的终局必须逐轮自带成因，并能指认它重复的是哪一条阻塞记录（否则读者还得回扫载体去猜）。
  const debounced = rounds[1].terminal;
  assert.equal(typeof blockers[0].ts, "string", "前置：阻塞记录确实带 ts（否则下一行的比对恒真、什么也没验）");
  assert.equal(debounced.reason, blockers[0].reason, "被消抖的终局逐轮带成因");
  assert.deepEqual(debounced.offendingPaths, blockers[0].offendingPaths, "…且与被消抖的阻塞记录一致");
  assert.equal(debounced.debouncedAgainstTs, blockers[0].ts, "…并能指认它重复的是哪一条阻塞记录");
  assert.notEqual(debounced.event, "doc-develop-sync-semantic-resolved",
    "⛔ 不得用 resolved 当终局：`isSyncClearedEvent` 认它为「阻塞已清除」⇒ 消抖下一轮自毁（阻塞每 tick 重落）");
});


// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-park-reason-mislabels-ac-precheck-as-suite-red 点 3 — markNeedsHuman 的小标题与提交消息必须由
// 【停派种类】决定，⛔ 不再恒写「重试上限」。
//
// 实测（claudecodeui 2026-09-24→10-01）：stop-terminal 停派 75 条，而走 RETRY-CAP(3) 路径的 0 条；
// 73 段 ## Needs-Human 小标题与 73 条提交消息【全部】写「重试上限」——真因是 AC 未全勾短路被误判为
// 「suite 红归因不出」，与重试上限毫无关系（停派注记在对人撒谎）。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

test("AC3 — kind=stop-terminal：## Needs-Human 段与提交消息都不含「重试上限」", (t) => {
  const root = makeGitRoot("nh-kind-st");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-nh.md");
  git(root, "commit", "-q", "-m", "baseline");

  const res = markNeedsHuman(root, "gap-nh", "exited-not-landed 失败无法归因（基建/契约疑似）——停止重派", "stop-terminal");
  assert.equal(res.ok, true);
  assert.equal(res.committed, true);
  const body = fs.readFileSync(path.join(root, "tasks", "gap-nh.md"), "utf8");
  assert.match(body, /^## Needs-Human$/m, "注记段存在");
  assert.doesNotMatch(body, /重试上限/, "stop-terminal 注记不得写「重试上限」（真因与重试上限无关）");
  assert.match(body, /停派/, "注记仍写明是停派");
  const subject = git(root, "log", "-1", "--format=%s").trim();
  assert.doesNotMatch(subject, /重试上限/, "stop-terminal 提交消息不得写「重试上限」");
  assert.match(subject, /needs-human/, "提交消息仍如实标出 needs-human 翻转");
});

test("AC3（首次登记臂）— kind=stop-terminal 且文件从未提交 ⇒ 首次登记消息也不含「重试上限」", (t) => {
  const root = makeGitRoot("nh-kind-st-first");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: todo\n---"); // 写盘但【不提交】

  const res = markNeedsHuman(root, "gap-nh", "无法归因——停止重派", "stop-terminal");
  assert.equal(res.committed, true);
  const subject = git(root, "log", "-1", "--format=%s").trim();
  assert.match(subject, /首次登记/, "未提交文件走首次登记措辞");
  assert.doesNotMatch(subject, /重试上限/, "首次登记臂也不得沾「重试上限」（旧文案在此恒写「重试上限机械落盘」）");
});

test("AC3（负控制，retry-cap 臂）— kind=retry-cap：小标题与提交消息仍含「重试上限」", (t) => {
  const root = makeGitRoot("nh-kind-rc");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-nh.md");
  git(root, "commit", "-q", "-m", "baseline");

  const res = markNeedsHuman(root, "gap-nh", "worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）", "retry-cap");
  assert.equal(res.committed, true);
  const body = fs.readFileSync(path.join(root, "tasks", "gap-nh.md"), "utf8");
  assert.match(body, /连续修满重试上限仍不合格/, "retry-cap 臂的小标题含「重试上限」（负控制）");
  const subject = git(root, "log", "-1", "--format=%s").trim();
  assert.match(subject, /重试上限机械翻转/, "retry-cap 臂的提交消息含「重试上限」（负控制）");
});

// ── GOAL-036：computeDispatchExclusion = 一轮派发里 {inFlight, retryExhausted} 的唯一纯函数计算点 ──────
// WHY：worker-driver 驻留环的 ready-pool 步与 apply-filters 步原本各自独立调用 inFlightTasks()，两处
// 之间夹着一个 await（readyPoolCheck 子进程调用）——该窗口内 running/coldInflight 变动会让同轮两次
// 读数互相矛盾。收敛成一次调用即消除该窗口（同 bug 形态见 gap-worker-driver-cold-start-inflight-*）。

test("GOAL-036 AC-359：computeDispatchExclusion 基本正确性 —— inFlight = running ∪ coldInflight（保序），retryExhausted = retryState.needsHuman", () => {
  const running = [{ task: "gap-a" }, { task: "gap-b" }];
  const coldInflight = new Set(["gap-c"]);
  const retryState = { counts: new Map(), needsHuman: new Set(["gap-b"]) };

  const out = computeDispatchExclusion(running, coldInflight, retryState);

  // 与旧闭包 inFlightTasks() 逐字同形：running.map(r=>r.task).concat([...coldInflight])。
  assert.deepStrictEqual(out.inFlight, ["gap-a", "gap-b", "gap-c"], "inFlight = running 的 task（保序）后接 coldInflight");
  // 与旧调用点 { inFlight: inFlightTasks(), retryExhausted: retryState.needsHuman } 同形：同一 Set。
  assert.equal(out.retryExhausted, retryState.needsHuman, "retryExhausted 就是 retryState.needsHuman 本身（同一引用）");
  assert.deepStrictEqual([...out.retryExhausted], ["gap-b"], "retryExhausted 内容 = retryState.needsHuman 内容");
});

test("GOAL-036 AC-359/AC-360：确定性负对照 —— 相同输入两次调用 deepStrictEqual，且每次返回【新】数组（纯快照，不会像旧的双调用那样漂移）", () => {
  const running = [{ task: "t1" }, { task: "t2" }];
  const coldInflight = new Set(["t3", "t4"]);
  const retryState = { counts: new Map([["t9", 3]]), needsHuman: new Set(["t9"]) };

  const a = computeDispatchExclusion(running, coldInflight, retryState);
  const b = computeDispatchExclusion(running, coldInflight, retryState);

  assert.deepStrictEqual(a, b, "相同输入 ⇒ 深度相等输出（纯函数、无隐藏状态/无时间依赖）");
  assert.deepStrictEqual(a.inFlight, b.inFlight, "两次调用的 inFlight 内容逐字相等");
  assert.notEqual(a.inFlight, b.inFlight, "但两次调用返回【不同数组实例】——每次是独立快照，旧代码两次重算才会漂移");
  assert.equal(a.retryExhausted, b.retryExhausted, "retryExhausted 保持指向同一 needsHuman Set");
  // 纯函数：不改动任何入参（调用前后入参可观察状态不变）。
  assert.deepStrictEqual(running, [{ task: "t1" }, { task: "t2" }], "running 未被改动");
  assert.deepStrictEqual([...coldInflight], ["t3", "t4"], "coldInflight 未被改动");
  assert.deepStrictEqual([...retryState.needsHuman], ["t9"], "retryState.needsHuman 未被改动");
});

// ── v1 转移事件：本文件两个 status writer 的接线（gap-task-status-events-contract-v1-all-─────
// driver-writers AC(d)「the second driver-filters site」+ needs-human）────────────────────────────
//
// 在此之前，本文件两个 writer 的翻转【零事件】：needs-human 与确定性 status 对齐都是一次真实的
// status 变更，却没有任何记录。这里钉的不是「字段存在」，而是「evidence.commit 能在 git 上解析，
// 且它命名的那个提交真的把该任务翻成了该状态」。

/** 读工作区载体里的转移事件（不存在 ⇒ 空表）。 */
function readTransitionEvents(root) {
  const file = path.join(root, ".quay", "task-status-events.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l));
}

test("AC(d) needs-human: markNeedsHuman emits exactly ONE v1 event whose evidence.commit resolves to the flip", (t) => {
  const root = makeGitRoot("nh-event");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-nh", "---\nid: gap-nh\nstatus: ready\n---");
  git(root, "add", "--", "tasks/gap-nh.md");
  git(root, "commit", "-q", "-m", "baseline");
  const headBefore = git(root, "rev-parse", "HEAD").trim();

  const res = markNeedsHuman(root, "gap-nh", "连续 3 次未落地");
  assert.equal(res.ok, true);
  assert.equal(res.committed, true);

  const events = readTransitionEvents(root);
  assert.equal(events.length, 1, `one status change ⇒ exactly ONE event; got ${JSON.stringify(events)}`);
  const ev = events[0];
  assert.equal(ev.schema, "task-status-event/v1");
  assert.equal(ev.taskId, "gap-nh");
  assert.equal(ev.from, "ready");
  assert.equal(ev.to, "needs-human");
  assert.equal(ev.kind, "escalate", "ready→needs-human 的 kind 来自 LIFECYCLE_EDGES");
  assert.equal(ev.reason, "连续 3 次未落地", "the event carries the park reason");
  assert.deepEqual(ev.actor, { kind: "unknown", id: "driver-filters markNeedsHuman" }, "本模块读不出触发它的 driver ⇒ 如实记 unknown，⛔ 不猜");
  assert.match(ev.evidence.commit, /^[0-9a-f]{40}$/);
  assert.notEqual(ev.evidence.commit, headBefore, "names the NEW commit, not the pre-write HEAD");
  assert.equal(git(root, "show", `${ev.evidence.commit}:tasks/gap-nh.md`).match(/^status:\s*(\S+)/m)[1], "needs-human");
  assert.equal(ev.evidence.statusBlobSha, git(root, "rev-parse", `${ev.evidence.commit}:tasks/gap-nh.md`).trim());
});

test("AC(d) needs-human negative control: a REFUSED flip (non todo/ready) writes no event", (t) => {
  const root = makeGitRoot("nh-event-refused");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-done", "---\nid: gap-done\nstatus: done\n---");
  git(root, "add", "--", "tasks/gap-done.md");
  git(root, "commit", "-q", "-m", "baseline");

  const res = markNeedsHuman(root, "gap-done", "should refuse");
  assert.equal(res.ok, false, "done ⇒ 拒写（并发保护）");
  assert.equal(readTransitionEvents(root).length, 0, "a refused flip is not an event");
});

test("AC(d) second driver-filters site: the develop↔doc status ALIGNMENT emits exactly one v1 event", (t) => {
  const root = makeGitRoot("align-event");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // A REAL divergence: base = ready, the doc branch advances to `done` (higher priority), develop
  // independently advances to `todo`. The semantic merge takes develop (authoritative) on the
  // conflict, so the file left on disk is `todo`; the deterministic alignment then writes the
  // doc-side winner `done` back and commits it — that commit is what `evidence.commit` must name.
  writeTask(root, "gap-align", "---\nid: gap-align\nstatus: ready\n---");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "base: ready");
  git(root, "branch", "-M", "develop");
  git(root, "checkout", "-q", "-b", DOC_BRANCH);
  writeTask(root, "gap-align", "---\nid: gap-align\nstatus: done\n---");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "author: done");
  git(root, "checkout", "-q", "develop");
  writeTask(root, "gap-align", "---\nid: gap-align\nstatus: todo\n---");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "develop: todo");
  git(root, "checkout", "-q", DOC_BRANCH);

  assert.equal(semanticSyncDocToDevelop(root, DOC_BRANCH), true, "the semantic sync succeeds");
  assert.equal(readTaskStatusAtRef(root, "develop", "gap-align"), "done", "the doc-side winner reached develop");

  const events = readTransitionEvents(root);
  assert.equal(events.length, 1, `one aligned status change ⇒ exactly ONE event; got ${JSON.stringify(events)}`);
  const ev = events[0];
  assert.equal(ev.taskId, "gap-align");
  assert.equal(ev.from, "todo", "`from` is what the merge left on disk (= develop's side, the authoritative one)");
  assert.equal(ev.to, "done", "`to` is the deterministic-priority winner (done > todo)");
  assert.equal(ev.kind, "promote");
  assert.deepEqual(ev.actor, { kind: "unknown", id: "driver-filters applyStatusAlignments" });
  assert.equal(git(root, "show", `${ev.evidence.commit}:tasks/gap-align.md`).match(/^status:\s*(\S+)/m)[1], "done");
  assert.equal(ev.evidence.statusBlobSha, git(root, "rev-parse", `${ev.evidence.commit}:tasks/gap-align.md`).trim());
});

test("AC(d) alignment negative control: a run with NOTHING to align writes no event", (t) => {
  const root = makeGitRoot("align-noop");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-same", "---\nid: gap-same\nstatus: ready\n---");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "develop: ready");
  git(root, "branch", "-M", "develop");
  git(root, "checkout", "-q", "-b", DOC_BRANCH);
  writeTask(root, "gap-other", "---\nid: gap-other\nstatus: todo\n---"); // a NEW file, no status divergence
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "author: new task");

  assert.equal(semanticSyncDocToDevelop(root, DOC_BRANCH), true);
  assert.equal(readTransitionEvents(root).length, 0, "no aligned status change ⇒ no event (the no-op path)");
});

// ── 终局解的恢复把手（gap-doc-develop-discard-patch-recovery-handle，人 2026-12-12 裁定 = 选项 A + 把手）──
// 缺陷：`git reset --hard develop` 之后，被丢弃的 doc 侧提交只剩 reflog（90 天）+ 事件里 50 条 oneline，
// **没有任何可重建的内容**（生产读数：4 次 take-develop 中 2 次非空，2026-09-07 丢 14 条 goals: 写盘、
// 2026-09-15 丢 1 条 tasks: promotion）。裁定 = 保留「取 develop 永远有效」（⛔ 不改成拒绝），只加一个
// **条件性**恢复产物：丢弃集合含 `tasks/`/`goals/` ⇒ reset 前写 `.quay/doc-develop-sync-archive/<ts>.patch`
// 并在事件里用 `archivePatch` 引用；不含 ⇒ 不生成（常态路径零新增成本）。

/** 归档目录下的 patch 文件清单（不存在 ⇒ 空表）。直接量：读盘，⛔ 不读事件。 */
function archiveFiles(root) {
  const dir = path.join(root, DISCARD_ARCHIVE_DIR_REL);
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".patch")).sort() : [];
}

test("AC1 (正控) — 丢弃含 tasks/ 的 author 独有提交 ⇒ reset 前写出 patch，事件 archivePatch 指向它且含 diff", (t) => {
  const root = makeGitRoot("ac-patch-pos");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", DOC_BRANCH);
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: done\n---");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "tasks: gap-a ready→done（promotion-driver 机械晋升）");

  assert.equal(takeDevelopDiscardingDoc(root, DOC_BRANCH), true, "丢弃板面提交仍执行（⛔ 把终局解改成拒绝 ⇒ 假）");

  const resolved = syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-resolved");
  assert.ok(resolved, "终局解事件存在");
  // ① 事件字段：archivePatch 指向一个 .patch 文件
  const rel = resolved.archivePatch;
  assert.equal(typeof rel, "string", `事件必须引用 patch 文件，got archivePatch=${JSON.stringify(rel)} / ${JSON.stringify(resolved)}`);
  assert.ok(rel.startsWith(`${DISCARD_ARCHIVE_DIR_REL}/`), `archivePatch 落在裁定具名目录：${rel}`);
  assert.ok(rel.endsWith(".patch"), `archivePatch 是 patch 文件：${rel}`);
  assert.equal(resolved.archivePatchError, undefined, "成功归档不得带失败成因字段");
  // ② 文件真的存在，且含被丢提交对该文件的 diff（⛔ 只有文件名 ⇒ 假）
  const abs = path.join(root, rel);
  assert.ok(fs.existsSync(abs), `patch 文件存在：${rel}`);
  const patch = fs.readFileSync(abs, "utf8");
  assert.match(patch, /^diff --git a\/tasks\/gap-a\.md b\/tasks\/gap-a\.md$/m, "patch 含 tasks/gap-a.md 的 diff 头");
  assert.match(patch, /^\+\+\+ b\/tasks\/gap-a\.md$/m, "patch 含目标侧路径");
  assert.match(patch, /^\+status: done$/m, "patch 必须含可重建的【内容】（⛔ 只有路径 ⇒ 假）");
  assert.equal(resolved.archivePatchDiffLines, patch.replace(/\n$/, "").split("\n").length,
    "事件里的行数与盘上的 patch 逐行一致（读数不是自证：对着文件数）");
  assert.ok(resolved.archivePatchDiffLines > 0, "diff 行数 > 0");
  assert.deepEqual(resolved.archivePatchPaths, ["tasks/gap-a.md"], "事件点名被丢的板面路径");
  // ③ 既有不变式仍在：discardedCount / discarded 照写，reset 照执行
  assert.equal(resolved.discardedCount, 1);
  assert.ok(resolved.discarded.some((l) => l.includes("ready→done")), "oneline 清单未被替换掉");
  assert.equal(git(root, "rev-parse", "HEAD").trim(), git(root, "rev-parse", "develop").trim(), "reset 仍执行");
});

test("AC2 (负控：成本是条件性的) — 丢弃只碰非板 doc（docs/x.md）⇒ archivePatch === null 且不新增任何文件", (t) => {
  const root = makeGitRoot("ac-patch-neg");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.writeFileSync(path.join(root, "docs", "x.md"), "orig\n", "utf8");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", DOC_BRANCH);
  fs.writeFileSync(path.join(root, "docs", "x.md"), "changed on author\n", "utf8");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "docs: author-only prose");

  assert.equal(takeDevelopDiscardingDoc(root, DOC_BRANCH), true, "非板 doc 丢弃仍执行（可弃性不变）");
  const resolved = syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-resolved");
  assert.ok(resolved, "终局解事件存在");
  assert.equal(resolved.archivePatch, null, "不含 tasks/goals ⇒ archivePatch 显式为 null（⛔ 缺字段/编造路径）");
  assert.equal(resolved.archivePatchDiffLines, undefined, "未归档 ⇒ 无行数读数");
  assert.equal(resolved.archivePatchError, undefined, "「无需归档」不得带失败成因（与「归档失败」不同形）");
  assert.deepEqual(archiveFiles(root), [], "archive 目录里不新增文件（常态路径零成本）");
});

test("AC2 (硬规则 3b) — 读不出被丢弃的路径 ⇒ needed:true + 独立成因（⛔ 与「无需归档」同形 ⇒ 假）", (t) => {
  const root = makeRoot("ac-patch-unreadable"); // 非 git 仓库：`git log develop..HEAD` 必然失败
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const r = archiveDiscardedBoardCommits(root);
  assert.equal(r.needed, true, "读不懂 ≠ 无需归档");
  assert.equal(r.path, null);
  assert.equal(r.error, "discard-paths-unreadable", "未评估态有独立取值，⛔ 不伪装成 null-without-error");
  assert.deepEqual(archiveFiles(root), [], "读不懂时不写半个文件");
});

test("AC3 (回归：非 doc 路径仍拒绝) — 丢弃含 plugin/scripts/x.ts ⇒ false + refused/reason=non-doc-paths，且不归档", (t) => {
  const root = makeGitRoot("ac-patch-refuse");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-a", "---\nid: gap-a\nstatus: ready\n---");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "baseline");
  git(root, "branch", "develop");
  git(root, "checkout", "-q", "-b", DOC_BRANCH);
  fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
  fs.writeFileSync(path.join(root, "plugin", "scripts", "x.ts"), "export const x = 1;\n", "utf8");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "feat: product code");

  assert.equal(takeDevelopDiscardingDoc(root, DOC_BRANCH), false, "含产品代码的丢弃仍被拒绝（现有行为不变）");
  const refused = syncEvents(root).find((e) => e.event === "doc-develop-sync-semantic-take-develop-refused");
  assert.ok(refused, "拒绝事件存在");
  assert.equal(refused.reason, "non-doc-paths");
  assert.ok(refused.offendingPaths.includes("plugin/scripts/x.ts"), `越界路径被点名：${JSON.stringify(refused.offendingPaths)}`);
  assert.deepEqual(archiveFiles(root), [], "拒绝路径下 reset 未执行 ⇒ 没有东西被丢 ⇒ 不产生归档");
  assert.notEqual(git(root, "rev-parse", "HEAD").trim(), git(root, "rev-parse", "develop").trim(), "工作树原样不动");
});

test("AC1 (按位置判定) — 归档写入必须【先于】reset --hard，且排在两个守卫【之后】", () => {
  const src = fs.readFileSync(path.join(__dirname, "../scripts/driver-filters.ts"), "utf8");
  const fn = src.match(/export function takeDevelopDiscardingDoc[\s\S]*?\n}/)?.[0] ?? "";
  assert.ok(fn, "takeDevelopDiscardingDoc 存在");
  const verdictAt = fn.indexOf("discardedCommitsAreDisposable(");
  const archiveAt = fn.indexOf("archiveDiscardedBoardCommits(");
  const resetAt = fn.indexOf('"reset", "--hard", "develop"');
  assert.ok(archiveAt >= 0, "终局解必须调用归档写入（⛔ 只在注释里写一句 ⇒ 假）");
  assert.ok(verdictAt >= 0 && archiveAt > verdictAt, "归档排在可弃性判定【之后】（判定之前写会污染工作树守卫的读数）");
  assert.ok(resetAt >= 0, "⛔ 不是把 reset 删掉——reset 仍在");
  assert.ok(archiveAt < resetAt, "归档必须【先于】reset（之后那些提交已被丢弃，patch 内容取不回来）");
  assert.match(fn, /archivePatch:\s*archive\.needed\s*\?\s*archive\.path\s*:\s*null/,
    "事件字段 archivePatch 由归档结果派生（三态：未归档 null / 已归档路径 / 失败成因另记）");
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-suite-infra-abort-retry-budget AC4/AC5 — resolve 代际边界 + outcome 记账行的读面
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════
//
// 这两个读面是 infra 预算的**唯一**输入。它们必须能取假：一份没有 resolve 事件的载体给 genesis，
// 一份带 resolve 事件的给具名边界（eventId / carrierEpoch / seq 三键可核），一份读不懂的载体给
// evaluated:false（⛔ 不得与「从未 resolve」同形）。

/** 用 kernel 的**生产写入器**追加一条 v1 状态事件（⛔ 测试不手搓 jsonl 形状——那会让 fixture 与真实
 *  载体漂移，而本组断言正落在真实形状上：eventId / carrierEpoch / seq）。 */
function appendStatusEvent(root, { taskId, from, to, kind, at, reason }) {
  return appendTaskStatusEvent(root, {
    taskId, from, to, kind, at, reason,
    actor: { kind: "cli", id: "driver-filters-test" },
    recordedAt: at,
  });
}

/** 追加一条 exited-not-landed outcome（生产载体 `.quay/worker-outcome.jsonl` 的形状，含尝试起点）。 */
function appendOutcome(root, { taskId, startedAt, ts, runId, mfi }) {
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.appendFileSync(
    path.join(root, WORKER_OUTCOME_REL),
    JSON.stringify({
      ts, task: taskId, final_state: "exited-not-landed", run_id: runId,
      started_at: startedAt, dispatched_at: startedAt,
      ...(mfi !== undefined ? { mechanical_fan_in: mfi } : {}),
    }) + "\n",
    "utf8",
  );
}

test("AC4 (能取假) — 载体里没有 resolve ⇒ boundary:null / scanned:0（genesis 代），⛔ 不伪造成一条边界", (t) => {
  const root = makeRoot("genesis");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  appendStatusEvent(root, { taskId: "gap-x", from: "todo", to: "ready", kind: "promote", at: "2026-12-01T00:00:00.000Z" });
  const r = readResolveGenerationBoundary(root, "gap-x");
  assert.equal(r.evaluated, true, "载体可读");
  assert.equal(r.boundary, null, "todo→ready 是 promote，不是 resolve ⇒ 没有代际边界（⛔ 把「进入 ready」当 resolve）");
  assert.equal(r.scanned, 0, "被检查的 needs-human→ready 转移数 = 0");
});

test("AC4 — 最近一条 needs-human→ready 是边界，身份三键（eventId / carrierEpoch / seq）可核", (t) => {
  const root = makeRoot("resolve-boundary");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const first = appendStatusEvent(root, { taskId: "gap-x", from: "needs-human", to: "ready", kind: "resolve", at: "2026-12-01T00:00:00.000Z", reason: "first resolve" });
  appendStatusEvent(root, { taskId: "gap-y", from: "needs-human", to: "ready", kind: "resolve", at: "2026-12-02T00:00:00.000Z" }); // 别的任务
  const second = appendStatusEvent(root, { taskId: "gap-x", from: "needs-human", to: "ready", kind: "resolve", at: "2026-12-03T00:00:00.000Z", reason: "second resolve" });

  const r = readResolveGenerationBoundary(root, "gap-x");
  assert.equal(r.evaluated, true);
  assert.equal(r.scanned, 2, "该任务的两次 needs-human→ready 都参与了判定");
  assert.equal(r.boundary.at, "2026-12-03T00:00:00.000Z", "取【最近】一条（载体序最后）");
  assert.equal(r.boundary.eventId, second.record.eventId, "边界身份 = 载体的 eventId（⛔ 不是重算的时间戳）");
  assert.equal(r.boundary.carrierEpoch, second.record.carrierEpoch, "carrierEpoch 原样带出");
  assert.equal(r.boundary.seq, second.record.seq, "seq 原样带出");
  assert.notEqual(r.boundary.eventId, first.record.eventId, "确实换了一条（前置条件可核）");
});

test("AC4 — from/to 自相矛盾（needs-human→ready 但 kind≠resolve）⛔ 不当边界，且计数不静默丢弃", (t) => {
  const root = makeRoot("resolve-inconsistent");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  appendStatusEvent(root, { taskId: "gap-x", from: "needs-human", to: "ready", kind: "retreat", at: "2026-12-03T00:00:00.000Z" });
  const r = readResolveGenerationBoundary(root, "gap-x");
  assert.equal(r.boundary, null, "kind 说 retreat ⇒ 不是 resolve 边界");
  assert.equal(r.inconsistentKind, 1, "自相矛盾的记录被计数（⛔ 静默丢弃）");
});

test("AC4 — 载体读不出 ⇒ evaluated:false（⛔ 不得伪装成 genesis：那会把旧代事件算进这一代）", (t) => {
  const root = makeRoot("carrier-unreadable");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // 把载体做成一个**目录** ⇒ readFileSync 抛 EISDIR。
  fs.mkdirSync(path.join(root, ".quay", "task-status-events.jsonl"), { recursive: true });
  const r = readResolveGenerationBoundary(root, "gap-x");
  assert.equal(r.evaluated, false, "读不懂是独立取值");
  assert.match(r.reason ?? "", /could not be read/, "判词点名「载体在盘上但读不出」（⛔ 与「不存在」同形）");
  assert.equal(r.boundary, null);
});

test("AC5 — outcome 记账行取【尝试起点】：started_at 优先、dispatched_at 回退，两者都缺 ⇒ null", (t) => {
  const root = makeRoot("outcome-starts");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  appendOutcome(root, { taskId: "gap-x", startedAt: "2026-12-01T00:00:00.000Z", ts: "2026-12-01T01:00:00.000Z", runId: "r1" });
  // 只有 dispatched_at 的旧记录（computeOutcome 之前的历史形状）
  fs.appendFileSync(
    path.join(root, WORKER_OUTCOME_REL),
    JSON.stringify({ ts: "2026-12-02T01:00:00.000Z", task: "gap-x", final_state: "exited-not-landed", run_id: "r2", dispatched_at: "2026-12-02T00:00:00.000Z" }) + "\n",
    "utf8",
  );
  // 两个都缺 ⇒ startedAt null（未评估，⛔ 用 ts 冒充起点）
  fs.appendFileSync(
    path.join(root, WORKER_OUTCOME_REL),
    JSON.stringify({ ts: "2026-12-03T01:00:00.000Z", task: "gap-x", final_state: "exited-not-landed", run_id: "r3" }) + "\n",
    "utf8",
  );
  // 坏行 + 别的任务 + 非 exited-not-landed ⇒ 都不进 records
  fs.appendFileSync(path.join(root, WORKER_OUTCOME_REL), "{not json}\n", "utf8");
  fs.appendFileSync(path.join(root, WORKER_OUTCOME_REL), JSON.stringify({ ts: "2026-12-04T00:00:00.000Z", task: "gap-y", final_state: "exited-not-landed" }) + "\n", "utf8");
  fs.appendFileSync(path.join(root, WORKER_OUTCOME_REL), JSON.stringify({ ts: "2026-12-05T00:00:00.000Z", task: "gap-x", final_state: "completed" }) + "\n", "utf8");

  const r = exitedNotLandedOutcomeRecords(root, "gap-x");
  assert.equal(r.readable, true);
  assert.equal(r.corruptLines, 1, "坏行原样计数（⛔ 静默丢弃）");
  assert.equal(r.records.length, 3, "该任务的 3 条 exited-not-landed（completed 记录不算）");
  assert.equal(r.records[0].startedAt, "2026-12-01T00:00:00.000Z", "started_at 优先");
  assert.equal(r.records[1].startedAt, "2026-12-02T00:00:00.000Z", "dispatched_at 回退");
  assert.equal(r.records[2].startedAt, null, "两者都缺 ⇒ null（⛔ 拿 ts 当时刻起点）");
});

test("AC4 — 载体不存在 ⇒ readable:true + 空表（「读过、确实没有」⛔ 与「读不出」同形）", (t) => {
  const root = makeRoot("no-carrier");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const r = exitedNotLandedOutcomeRecords(root, "gap-x");
  assert.equal(r.readable, true);
  assert.deepEqual(r.records, []);
});
