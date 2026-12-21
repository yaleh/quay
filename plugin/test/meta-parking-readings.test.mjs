// @test-group engine
//
// meta-parking-readings — 停放臂的【投影】必须带出 terminal_markers（PARKED 残留在 done/superseded
// 任务上的人群），否则 handed reading 自己都对不上账。
//
// 被钉住的缺陷（tasks/gap-meta-meta-parking-readings，实测 parking.parked.parkedTotal=9）：
// 生产方 `scanParkedUnpark` 把残留**计入** `parked_total` 并点名在 `terminal_markers` 里，但本层的
// 投影只搬 counts/entries，把这一维**丢掉**了 ⇒ 9 = 四态和 2 + 7 条残留，而 7 条不可见；
// `counts["not-evaluated"] === 0` 于是读作「9 条全判过了」，实际有 7 条从未被判定。
// 这个缺口是 hard rule 5b 的实例：生产方（commit 8cf29bc13）新增一个人群，消费侧的逐字段投影没跟上。
//
// 本文件钉四件事：
//   (a) 正臂（与任务 AC 逐字同形）：`parked_total = sum(counts) + terminal_markers.length` 的载体
//       ⇒ `parkedTotal` 原样带出、两个残留 id 都在投影里——读数可对账。
//   (b) 缺 `terminal_markers` 这一维 ⇒ 整臂**未评估**（硬规则 3b/6）：⛔ 不默认成 `[]`，那会把
//       「载体没带这一维」伪装成「没有残留」。
//   (c) 残留条目点不出名字（缺 id / status）⇒ 整臂未评估（枚举，不布尔）。
//   (d) 不对账（`parked_total` ≠ 四态和 + 残留条数）⇒ 整臂未评估，⛔ 不让一个对不上账的读数冒充合格。
//   (e) 回退路径（live-scan）是**兄弟实例**（硬规则 5b）：现扫出来的残留同样要带出。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { collectParkingReadings } from '../scripts/meta-parking-readings.ts';
import { PARKING_READING_REL } from '../scripts/needs-human-parking-recheck.ts';

const PARKING_AT = '2026-12-21T13:01:46.000Z';

/** 一个隔离的 workspace 根（realpath：消费侧按 realpath 比较载体描述的根）。 */
function makeRoot(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'meta-parking-readings-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

/** 生产载体的形状（逐字对齐 `scanParkingBoard` 的落盘）。缺省即任务 AC 的载体：
 *  parked_total 4、四态和 2、2 条 terminal marker。 */
function carrier(root, parkedOverrides = {}) {
  const zero = {};
  for (const k of ['parking-reason-stale', 'still-blocked', 'no-registered-judge', 'not-evaluated']) zero[k] = 0;
  return {
    at: PARKING_AT, root, evaluated: true, reason: null,
    needs_human_total: 0, reported_stale: 0, counts: zero, stale: [], tasks: [],
    parked: {
      at: PARKING_AT, root, evaluated: true, reason: null,
      parked_total: 4, reported_passed: 0, timeout_ms: 1,
      counts: { 'unpark-passed': 0, 'unpark-still-blocked': 0, 'no-unpark-check': 2, 'not-evaluated': 0 },
      entries: [], tasks: [],
      terminal_markers: [
        { id: 'residue-done-a', status: 'done' },
        { id: 'residue-superseded-b', status: 'superseded' },
      ],
      ...parkedOverrides,
    },
  };
}

function writeCarrier(root, obj) {
  fs.mkdirSync(path.join(root, '.quay'), { recursive: true });
  fs.writeFileSync(path.join(root, PARKING_READING_REL), JSON.stringify(obj));
}

/** 一个 body-PARKED 的任务体（与 ready-pool-check.isParked / readUnparkDeclaration 的真实形状一致）。 */
function writeParkedTask(root, id, status, command = 'echo landed') {
  const body =
    `---\nid: ${id}\ntitle: "fixture ${id}"\nstatus: ${status}\nlabels:\n  - gap\nparent: null\nchildren: []\nextra: {}\n---\n` +
    `**PARKED**（fixture, 2026-12-21 — execution suspended pending the check below）\n\n` +
    `## Proposal\n\nFixture task for the meta-driver parking reading (well over forty non-whitespace characters).\n\n` +
    `## Unpark\n\n- **unpark 检查（只读、可直接跑）**：\`${command}\` —— 输出 \`landed\` 即解除 park。\n`;
  fs.mkdirSync(path.join(root, 'tasks'), { recursive: true });
  fs.writeFileSync(path.join(root, 'tasks', `${id}.md`), body);
}

test('parking 正臂（与任务 AC 同形）：parkedTotal 与四态计数 + 残留条数对账，两个残留 id 都点名', (t) => {
  const root = makeRoot(t);
  writeCarrier(root, carrier(root));

  const r = collectParkingReadings(root, { allowScan: false });
  const p = r.parked;
  assert.equal(p.evaluated, true, `载体可读 ⇒ 必须出判定：${JSON.stringify(p)}`);
  assert.equal(p.source, 'carrier');
  assert.deepEqual(p.counts, { 'unpark-passed': 0, 'unpark-still-blocked': 0, 'no-unpark-check': 2, 'not-evaluated': 0 });
  assert.deepEqual(p.terminalMarkers, [
    { id: 'residue-done-a', status: 'done' },
    { id: 'residue-superseded-b', status: 'superseded' },
  ]);
  const sum = Object.values(p.counts).reduce((a, b) => a + b, 0);
  assert.equal(p.parkedTotal, sum + p.terminalMarkers.length, 'parkedTotal 必须 = 四态和 + 残留条数');
  assert.equal(p.parkedTotal, 4, '载体里的 parked_total 原样带出（⛔ 不重算、不抹掉残留）');
  // 投影本身（JSON 文本级）必须点名两条残留——handed reading 里看不见它们，这个缺口就还在。
  const blob = JSON.stringify(p);
  for (const id of ['residue-done-a', 'residue-superseded-b']) assert.ok(blob.includes(id), `投影里缺残留 id：${id}`);
});

test('parking 负臂：载体缺 terminal_markers ⇒ 整臂未评估（⛔ 不默认成「没有残留」）', (t) => {
  const root = makeRoot(t);
  const c = carrier(root);
  delete c.parked.terminal_markers;
  writeCarrier(root, c);

  const r = collectParkingReadings(root, { allowScan: false });
  assert.equal(r.parked.evaluated, false, '缺残留人群的载体无法对账 ⇒ 不得冒充合格读数');
  assert.equal(r.parked.counts, null, '未评估时 counts 必须是 null（⛔ 全 0 与「查过了」同形）');
  assert.match(String(r.parked.carrierProblem), /terminal_markers/);
});

test('parking 负臂：残留条目点不出名字（缺 id / status）⇒ 整臂未评估', (t) => {
  for (const bad of [{ status: 'done' }, { id: 'residue-x' }, { id: '   ', status: 'done' }, { id: 'residue-x', status: '  ' }]) {
    const root = makeRoot(t);
    writeCarrier(root, carrier(root, {
      parked_total: 3,
      terminal_markers: [{ id: 'residue-done-a', status: 'done' }, bad],
    }));
    const r = collectParkingReadings(root, { allowScan: false });
    assert.equal(r.parked.evaluated, false, `点不出名字的残留必须判未评估：${JSON.stringify(bad)}`);
    assert.match(String(r.parked.carrierProblem), /unreadable terminal marker/);
  }
});

test('parking 负臂：parked_total 与四态和 + 残留条数不等 ⇒ 整臂未评估（对账是判据，不是注释）', (t) => {
  const root = makeRoot(t);
  writeCarrier(root, carrier(root, { parked_total: 5 })); // 四态和 2 + 残留 2 = 4 ≠ 5

  const r = collectParkingReadings(root, { allowScan: false });
  assert.equal(r.parked.evaluated, false);
  assert.equal(r.parked.counts, null);
  assert.match(String(r.parked.carrierProblem), /not reconcilable/);
});

test('parking 回退臂（live-scan）：现扫出的残留同样带出（硬规则 5b 兄弟实例）', (t) => {
  const root = makeRoot(t);
  // 没有载体 ⇒ 回退现扫。一个 ready 任务的 unpark 检查通过（被上报），一个 done 任务的标记是残留。
  writeParkedTask(root, 'gap-fixture-live-passed', 'ready', 'echo landed');
  writeParkedTask(root, 'gap-fixture-terminal-residue', 'done', 'echo landed');
  assert.equal(fs.existsSync(path.join(root, PARKING_READING_REL)), false, '前提：夹具里没有生产载体');

  const r = collectParkingReadings(root);
  const p = r.parked;
  assert.equal(p.source, 'live-scan');
  assert.equal(p.evaluated, true, `任务目录可读 ⇒ 必须出判定：${JSON.stringify(p)}`);
  assert.deepEqual(p.terminalMarkers, [{ id: 'gap-fixture-terminal-residue', status: 'done' }], '残留必须被点名，⛔ 只计数');
  assert.deepEqual(p.entries.map((e) => e.id), ['gap-fixture-live-passed'], '残留 ⛔ 不得混进要人处置的清单');
  const sum = Object.values(p.counts).reduce((a, b) => a + b, 0);
  assert.equal(p.parkedTotal, sum + p.terminalMarkers.length, '回退读数同样必须对账');
  assert.equal(p.parkedTotal, 2);
});
