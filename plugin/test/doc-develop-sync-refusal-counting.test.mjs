// @test-group engine
// doc-develop-sync-refusal-counting.test.mjs — gap-meta-writedebouncedrefusalroundterminal
//
// 缺陷（生产读数 2026-12-30T19:47:30Z，同一个 readings 对象、同一个 200 行窗口）：
//   syncHealth.docToDevelopFailed = 33 ∧ semanticConflict = 33 ∧ semanticTakeDevelopRefused = 0
// 后一个 0 不是「没被拒过」，而是【没人数】：写侧对同因拒绝消抖（`refuseTakeDevelop`：一次阻塞 =
// 一条 `…-take-develop-refused`），被消抖的那一轮落的是**另一个事件名**
// `…-take-develop-refused-debounced`（`writeDebouncedRefusalRoundTerminal`），而读侧
// `collectSyncHealth` 只认第一个名字 ⇒ 一条连续拒绝了 33 轮的阻塞与一次从未发生的拒绝在聚合读数里
// **同形**（硬规则 3b：「读不懂/没数」不得与「一切正常」共用取值）。
//
// 本文件的判据直接落在【真实事件行】上——把写侧产出的两种终局原样写进 `.quay/doc-develop-sync.jsonl`
// 再读 `collectSyncHealth` 的输出，⛔ 不 grep 源码文本（硬规则 2：散文里提到不算数）。
//
// 两条断言互为对照，缺一条就变成「怎么写都绿」：
//   ① 一 canonical + 一 debounced ⇒ refused === 2，且与独立的 docToDevelopFailed 逐轮对上（2/2）；
//   ② 同一份载体**去掉**那一行 debounced ⇒ refused === 1（这就是修复前对 ① 的读数 ⇒ ① 能取假；
//      反过来 ② 也钉住「多出来的一不是硬编码的常数，而是那一行事件带来的」）。
//
// Run: scripts/test.sh plugin/test/doc-develop-sync-refusal-counting.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { collectSyncHealth } from "../scripts/meta-mechanism-eco-readings.ts";

// 写侧的两个终局事件名（driver-filters.ts 导出的是唯一正本；这里逐字写出，是为了让本文件在**读侧**
// 名字被改坏时仍然红——若从生产常量导入，写侧+读侧一起改名就会两处同时"合规"，判据失明）。
const REFUSED = "doc-develop-sync-semantic-take-develop-refused";
const REFUSED_DEBOUNCED = "doc-develop-sync-semantic-take-develop-refused-debounced";

/** 把事件行写成生产载体（真实 jsonl 行，不是对象直传）。返回临时根目录，调用方负责清理。 */
function writeCarrier(rows) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sync-refusal-counting-"));
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "doc-develop-sync.jsonl"),
    rows.map((r) => JSON.stringify(r)).join("\n") + "\n",
  );
  return root;
}

// ── 写侧真实产出的行（字段取自 driver-filters.ts 的两个写入点）──────────────────────────────────
// 新阻塞的起点：成因 + 工作树读数 + 被丢弃提交都在这一条上。
const canonicalRound = (ts) => ({
  ts, event: REFUSED, phase: "take-develop", branch: "author",
  reason: "dirty-working-tree", offendingPaths: ["tasks/x.md"],
  workingTree: { trackedDirty: ["tasks/x.md"], untracked: [] },
  discardedCount: 1, discarded: ["abc1234 tasks: x"], resolution: "refused-dirty-working-tree",
});
// 重复轮：同一成因 ⇒ 消抖不重发阻塞记录，但【本轮终局】仍落这一条（debouncedAgainstTs 指回起点）。
const debouncedRound = (ts, againstTs) => ({
  ts, event: REFUSED_DEBOUNCED, phase: "take-develop", branch: "author",
  reason: "dirty-working-tree", offendingPaths: ["tasks/x.md"],
  discardedCount: 1, resolution: "refused-dirty-working-tree", debouncedAgainstTs: againstTs,
});
// 每轮 doc→develop 的结局另落在双向汇总上（docToDevelop:"false"）——生产里这两条成对出现。
const bidirectionalFailed = (ts) => ({
  ts, event: "doc-develop-sync-bidirectional", phase: "done",
  developToDoc: "already", docToDevelop: "false",
});

test("AC — 一 canonical + 一 debounced 两轮拒绝 ⇒ semanticTakeDevelopRefused === 2（修复前是 1）", (t) => {
  const rows = [
    canonicalRound("2026-12-30T19:40:00Z"),
    bidirectionalFailed("2026-12-30T19:40:01Z"),
    debouncedRound("2026-12-30T19:42:00Z", "2026-12-30T19:40:00Z"),
    bidirectionalFailed("2026-12-30T19:42:01Z"),
  ];
  const root = writeCarrier(rows);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const h = collectSyncHealth(root);

  // ① 两轮拒绝都可见（本缺陷的判据）。修复前这里读到 1：消抖轮在聚合面里不存在。
  assert.equal(h.semanticTakeDevelopRefused, 2,
    "消抖轮也是【一轮拒绝的终局】，必须与 canonical 轮一起进桶（⛔ 否则「持续被拒」与「从未被拒」同形）");
  // 与独立的逐轮结局计数逐轮对上 —— 这正是生产里 33/33/0 那个矛盾的来源。
  assert.equal(h.docToDevelopFailed, 2, "同一窗口里两轮 doc→develop 结局都是失败（对照量）");

  // ② 对照（可取出「修复前读数」）：同一份载体去掉那条 debounced 行 ⇒ 1。
  //    这条同时钉住「多出来的一来自那一行事件」，⛔ 不是把常数改成 2。
  const rootWithout = writeCarrier(rows.filter((r) => r.event !== REFUSED_DEBOUNCED));
  t.after(() => fs.rmSync(rootWithout, { recursive: true, force: true }));
  const control = collectSyncHealth(rootWithout);
  assert.equal(control.semanticTakeDevelopRefused, 1,
    "只有 canonical 一轮 ⇒ 1（这就是修复前对上面那份载体的读数 ⇒ 上面的 2 能取假）");
  assert.equal(control.docToDevelopFailed, 2, "对照：逐轮结局计数与修不修读侧无关（它一直在数）");
});

test("消抖终局进入子计数：refused - refusedDebounced = 窗口内【新开始】的阻塞数", (t) => {
  const rows = [
    // 第一个阻塞：1 canonical + 2 次重复轮
    canonicalRound("2026-12-30T19:40:00Z"),
    debouncedRound("2026-12-30T19:41:00Z", "2026-12-30T19:40:00Z"),
    debouncedRound("2026-12-30T19:42:00Z", "2026-12-30T19:40:00Z"),
    // 阻塞被清除（成功同步）后再拒一次 ⇒ 新阻塞，写侧重新落 canonical
    { ts: "2026-12-30T19:43:00Z", event: "doc-develop-sync-semantic-resolved", phase: "done" },
    canonicalRound("2026-12-30T19:50:00Z"),
    debouncedRound("2026-12-30T19:51:00Z", "2026-12-30T19:50:00Z"),
  ];
  const root = writeCarrier(rows);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const h = collectSyncHealth(root);
  assert.equal(h.semanticTakeDevelopRefused, 5, "5 轮被拒（2 次开盘 + 4 次重复轮）");
  assert.equal(h.semanticTakeDevelopRefusedDebounced, 3, "其中 3 轮是重复轮");
  assert.equal(h.semanticTakeDevelopRefused - h.semanticTakeDevelopRefusedDebounced, 2,
    "差值 = 2 次【新开始】的阻塞（⛔ 只给总和会让「一次长阻塞」与「N 次独立阻塞」同形）");
});

test("消抖终局不是清除事件：它后面 ongoingTakeDevelopRefusal 仍是 ongoing，成因仍取 canonical 那条", (t) => {
  const root = writeCarrier([
    canonicalRound("2026-12-30T19:40:00Z"),
    { ts: "2026-12-30T19:41:00Z", event: "doc-develop-sync-semantic", phase: "begin" },
    { ts: "2026-12-30T19:41:30Z", event: "doc-develop-sync-semantic-conflict", phase: "merge" },
    debouncedRound("2026-12-30T19:42:00Z", "2026-12-30T19:40:00Z"),
    bidirectionalFailed("2026-12-30T19:42:01Z"),
  ]);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const h = collectSyncHealth(root);
  assert.equal(h.ongoingTakeDevelopRefusal.state, "ongoing",
    "重复轮不结束阻塞：若把它当清除标记，写侧下一轮就会把同一条阻塞重新落一条 canonical（逐 tick 洪水回来）");
  assert.equal(h.ongoingTakeDevelopRefusal.cause?.reason, "dirty-working-tree",
    "成因取 canonical 那条记录（重复轮不携带新成因）");
  assert.equal(h.ongoingTakeDevelopRefusal.withinWindow, true, "起点仍在窗口内");
});

test("计数仍是【窗口内】的：窗口外的终局不进 refused（持续态由 ongoingTakeDevelopRefusal 承载）", (t) => {
  const rows = [
    canonicalRound("2026-12-30T19:40:00Z"),
    debouncedRound("2026-12-30T19:41:00Z", "2026-12-30T19:40:00Z"),
    // 之后又跑了 4 轮语义同步（每轮 2 行）⇒ 两条拒绝终局都被挤出 window=4
    { ts: "2026-12-30T19:42:00Z", event: "doc-develop-sync-semantic", phase: "begin" },
    { ts: "2026-12-30T19:42:30Z", event: "doc-develop-sync-semantic-conflict", phase: "merge" },
    { ts: "2026-12-30T19:43:00Z", event: "doc-develop-sync-semantic", phase: "begin" },
    { ts: "2026-12-30T19:43:30Z", event: "doc-develop-sync-semantic-conflict", phase: "merge" },
  ];
  const root = writeCarrier(rows);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const h = collectSyncHealth(root, 4);
  assert.equal(h.semanticTakeDevelopRefused, 0,
    "窗口内没有拒绝终局 ⇒ 0（⛔ 别把「窗口内计数」偷偷改成「全载体计数」——那是另一个量）");
  assert.equal(h.semanticTakeDevelopRefusedDebounced, 0, "子计数同为窗口内量");
  assert.equal(h.ongoingTakeDevelopRefusal.state, "ongoing", "窗口外仍在持续 ⇒ 由这一维暴露，⛔ 与 0 同形");
  assert.equal(h.ongoingTakeDevelopRefusal.withinWindow, false, "起点在窗口外：正是「读数看不见但阻塞仍在」");
});

test("lastEvent 落在消抖终局上时，lastEvent 一栏仍然说不出「这一轮被拒」——故必须计数", (t) => {
  const root = writeCarrier([
    canonicalRound("2026-12-30T19:40:00Z"),
    debouncedRound("2026-12-30T19:42:00Z", "2026-12-30T19:40:00Z"),
  ]);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const h = collectSyncHealth(root);
  assert.equal(h.lastEvent, REFUSED_DEBOUNCED, "最后一条事件就是消抖终局");
  assert.equal(h.semanticTakeDevelopRefused, 2, "计数不依赖 lastEvent 停在哪种事件上");
});

test("载体缺失 ⇒ 两种拒绝计数都是 0 且不抛（⛔ 未测量不得与「有拒绝」同形，也不得抛）", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sync-refusal-counting-empty-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const h = collectSyncHealth(root);
  assert.equal(h.semanticTakeDevelopRefused, 0);
  assert.equal(h.semanticTakeDevelopRefusedDebounced, 0);
  assert.equal(h.ongoingTakeDevelopRefusal.state, "unknown", "载体读不出 = 未评估（⛔ 不是 none）");
});
