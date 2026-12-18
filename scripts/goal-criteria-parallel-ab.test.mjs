// scripts/goal-criteria-parallel-ab.test.mjs — AC-998 的判决面与「载体 ↔ 引用点」同源面。
//
// WHAT THIS PINS（三条，缺一条就只是回声）：
//   ① 判决三态：`adopt` 只在 N=4 的 `criteria_phase_ms` **严格小于** N=1 **且** `timeout_count`
//      不增时成立；否则 `reject`，`reason` 点名哪一条没成立（⛔ 不是一句「不采纳」）。
//      ——负控制：把 N=4 的相位时长改成不小于 N=1，`decideCriteriaAbVerdict` 必须给出
//      **非 `adopt`** 且 **`reason` 非空**（AC5 的负臂；正臂一起跑，否则负臂可能恒真）。
//   ② 载体可定位每一次运行（AC2/AC3）：`arms[]` 两条（N=1、N=4）、三处指纹相等、每臂
//      `criteria_count>0`、`criteria_phase_ms>0`、`timeout_count` 非负；`runs[]>=2` 且两臂读数
//      能在 `runs[]` 里逐字定位。
//   ③ 引用点同源（AC4）：`plugin/scripts/drivers.yml` 与 `plugin/scripts/goal-driver.ts` 里被引作
//      A/B 结果的读数行，必须与载体 `arms[]` **逐字**一致；正臂（真载体）通过，负臂（删载体 /
//      改任一侧数字 / 删 `runs[]` / 改载体一臂）必须非零退出。
//
// ⛔ 本测试**不跑**两臂（那是 `scripts/goal-criteria-parallel-ab.mjs` 的真实执行）；它钉的是
// 「跑出来的读数被如实判决、且引用点与载体只可能同源」这两件事。

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  CARRIER_REL,
  REFERENCE_FILES,
  SCRIPT_REPO_ROOT,
  checkReferenceSameSource,
  extractAbReading,
  formatAbReading,
  parseAbArgv,
} from "./goal-criteria-parallel-ab.mjs";
import { decideCriteriaAbVerdict } from "../plugin/scripts/goal-driver.ts";

const SCRIPT = path.join(SCRIPT_REPO_ROOT, "scripts", "goal-criteria-parallel-ab.mjs");
const realCarrierPath = path.join(SCRIPT_REPO_ROOT, CARRIER_REL);

/** 读**已落地的真载体**。缺失 ⇒ 直接失败（缺值 = 未查，⛔ 不与「通过」同形）。 */
function readCarrier() {
  let text;
  try {
    text = fs.readFileSync(realCarrierPath, "utf8");
  } catch (e) {
    assert.fail(`carrier missing at ${realCarrierPath}: ${e.message}`);
  }
  return JSON.parse(text);
}

/** 合成一臂（纯判定函数的输入；⛔ 不跑任何判据）。 */
function syntheticArm(overrides = {}) {
  return {
    n: 1,
    criteria_set_fingerprint: "fp",
    criteria_count: 3,
    criteria_phase_ms: 1000,
    timeout_count: 0,
    window_start: "2026-12-18T00:00:00.000Z",
    window_end: "2026-12-18T00:00:01.000Z",
    host_load: {
      evaluated: true,
      cause: null,
      samples: 3,
      loadavg_1m: { min: 10, mean: 10, max: 10 },
      cpu_psi_avg10: { min: 1, mean: 1, max: 1 },
      parallelism: 8,
    },
    criteria: [],
    ...overrides,
  };
}

/** 把真载体 + 两处引用点复制进一个 tmp 工作区，供负臂各改一处。 */
function makeWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ac998-ab-"));
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.copyFileSync(realCarrierPath, path.join(root, CARRIER_REL));
  for (const rel of REFERENCE_FILES) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.copyFileSync(path.join(SCRIPT_REPO_ROOT, rel), path.join(root, rel));
  }
  return root;
}

// ── ① 判决三态：负控制 + 正控制一起跑（AC5）──────────────────────────────────────────────────────
test("decideCriteriaAbVerdict: N=4 phase >= N=1 is NEVER adopt and always carries a reason", () => {
  // 负臂：相位相等、相位更慢、以及「更快但超时增加」——三种都不得 adopt。
  const negatives = [
    ["phase equal", [syntheticArm({ n: 1 }), syntheticArm({ n: 4, criteria_phase_ms: 1000 })]],
    ["phase slower", [syntheticArm({ n: 1 }), syntheticArm({ n: 4, criteria_phase_ms: 1500 })]],
    ["timeouts up", [syntheticArm({ n: 1, timeout_count: 0 }), syntheticArm({ n: 4, criteria_phase_ms: 400, timeout_count: 2 })]],
  ];
  for (const [label, arms] of negatives) {
    const d = decideCriteriaAbVerdict(arms, 3);
    assert.notEqual(d.verdict, "adopt", `${label}: 不得 adopt`);
    assert.equal(d.verdict, "reject", `${label}: 跑完了但结论不成立 ⇒ reject`);
    assert.ok(typeof d.reason === "string" && d.reason.trim() !== "", `${label}: 非 adopt 必须写非空 reason`);
  }
  // 正臂：严格更短 + 超时不增 ⇒ adopt，reason 为 null（否则负臂的谓词可能恒假而空转）。
  const positive = decideCriteriaAbVerdict([syntheticArm({ n: 1 }), syntheticArm({ n: 4, criteria_phase_ms: 400 })], 3);
  assert.equal(positive.verdict, "adopt");
  assert.equal(positive.reason, null, "adopt 不带 reason —— 与 reject/not-evaluated 不同形");
});

test("decideCriteriaAbVerdict: not-evaluated is its own state (never adopt-shaped)", () => {
  const cases = [
    ["host load unreadable", [syntheticArm({ n: 1, host_load: { evaluated: false, cause: "host-load-unreadable: cpu-psi", loadavg_1m: null, cpu_psi_avg10: null } }), syntheticArm({ n: 4, criteria_phase_ms: 1 })], 3],
    ["arm incomplete", [syntheticArm({ n: 1 }), syntheticArm({ n: 4, criteria_phase_ms: 1, criteria_count: 2 })], 3],
    ["empty criteria set", [syntheticArm({ n: 1 }), syntheticArm({ n: 4 })], 0],
    ["one arm", [syntheticArm({ n: 1 })], 3],
  ];
  for (const [label, arms, size] of cases) {
    const d = decideCriteriaAbVerdict(arms, size);
    assert.equal(d.verdict, "not-evaluated", label);
    assert.ok(typeof d.reason === "string" && d.reason.trim() !== "", `${label}: 必须写明缺什么`);
  }
});

// ── ② 载体自洽 + 可定位每一次运行（AC2 / AC3）────────────────────────────────────────────────────
test("carrier: arms[] is a two-level (N=1, N=4) same-fingerprint reading with positive phase/count", () => {
  const carrier = readCarrier();
  const arms = carrier.arms;
  assert.ok(Array.isArray(arms), "arms[] 必须在场");
  assert.equal(arms.length, 2, "arms[] 恒两条（N=1 与 N=4）");
  assert.equal(arms[0].n, 1, "第一臂 = N=1（串行基线）");
  assert.equal(arms[1].n, 4, "第二臂 = N=4（有序池）");
  for (const a of arms) {
    assert.equal(a.criteria_set_fingerprint, carrier.criteria_set_fingerprint, "两臂与顶层三处指纹必须相等");
    assert.ok(a.criteria_count > 0, "每臂 criteria_count > 0（⛔ 空集不是测量）");
    assert.ok(a.criteria_phase_ms > 0, "每臂 criteria_phase_ms > 0");
    assert.ok(typeof a.timeout_count === "number" && a.timeout_count >= 0, "timeout_count 是非负数字");
    assert.ok(Number.isFinite(Date.parse(a.window_start)) && Number.isFinite(Date.parse(a.window_end)));
    // ④ 归属：每条判据仍按原顺序归属它自己的 AC（并行没把 verdict 张冠李戴）。
    assert.deepEqual(a.criteria.map((c) => c.id), carrier.criteria_set, "判据顺序必须与判据集逐字一致");
  }
  assert.ok(["adopt", "reject", "not-evaluated"].includes(carrier.verdict), "结论只有三种取值");
  if (carrier.verdict === "adopt") {
    assert.ok(arms[1].criteria_phase_ms < arms[0].criteria_phase_ms, "adopt 必须有「N=4 严格更短」的读数");
    assert.ok(arms[1].timeout_count <= arms[0].timeout_count, "adopt 必须有「超时不增」的读数");
  } else {
    assert.ok(String(carrier.reason ?? "").trim() !== "", "非 adopt 必须写非空 reason");
  }
});

test("carrier: runs[] locates every arm reading verbatim (AC3)", () => {
  const carrier = readCarrier();
  const runs = carrier.runs;
  assert.ok(Array.isArray(runs), "runs[] 必须在场");
  assert.ok(runs.length >= 2, `runs.length >= 2，实测 ${runs.length}`);
  for (const r of runs) {
    for (const key of ["window_start", "window_end", "criteria_phase_ms", "criteria_count", "timeout_count"]) {
      assert.ok(Object.prototype.hasOwnProperty.call(r, key), `runs[] 每条必须含 ${key}`);
    }
    assert.ok(Number.isFinite(Date.parse(r.window_start)) && Number.isFinite(Date.parse(r.window_end)));
  }
  for (const a of carrier.arms) {
    const hit = runs.find((r) => r.criteria_phase_ms === a.criteria_phase_ms && r.timeout_count === a.timeout_count);
    assert.ok(hit, `arms[] N=${a.n} 的 (criteria_phase_ms, timeout_count) 必须能在 runs[] 里找到同值记录`);
    assert.equal(hit.criteria_count, a.criteria_count, `runs[] 与 arms[] N=${a.n} 的 criteria_count 同值`);
  }
});

// ── ③ 引用点同源（AC4）：正臂 + 四个负臂 ──────────────────────────────────────────────────────────
test("reference same-source: the real checkout's two reference points match the carrier arms[] verbatim", () => {
  const carrier = readCarrier();
  const expected = formatAbReading(carrier);
  const got = extractAbReading(expected);
  assert.notEqual(got, null, "载体必须能折成读数行");
  assert.deepEqual(got.arms, carrier.arms.map((a) => ({
    n: a.n,
    criteria_phase_ms: a.criteria_phase_ms,
    timeout_count: a.timeout_count,
    criteria_count: a.criteria_count,
  })), "读数行必须逐字复述 arms[]");

  const result = checkReferenceSameSource({ root: SCRIPT_REPO_ROOT });
  assert.equal(result.ok, true, `两处引用点必须与载体同源：\n${result.failures.join("\n")}`);
  assert.equal(result.expected, expected);
});

test("reference same-source: deleting the carrier is non-zero (and names the missing file)", () => {
  const root = makeWorkspace();
  try {
    fs.rmSync(path.join(root, CARRIER_REL));
    const result = checkReferenceSameSource({ root });
    assert.equal(result.ok, false, "载体缺失必须红（⛔ 不是「查不到就通过」）");
    assert.ok(result.failures.some((f) => /carrier unavailable/.test(f)), result.failures.join("\n"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("reference same-source: changing EITHER side's number is non-zero", () => {
  // 侧一：改引用点（drivers.yml 的 N=4 相位 +1ms）。
  {
    const root = makeWorkspace();
    try {
      const file = path.join(root, REFERENCE_FILES[0]);
      const before = fs.readFileSync(file, "utf8");
      const reading = extractAbReading(before);
      assert.notEqual(reading, null, "前置：引用点必须已经带着读数行");
      const drifted = before.replace(reading.raw, reading.raw.replace(/N=4 criteria_phase_ms=\d+/, (m) => {
        const n = Number(m.split("=")[1]) + 1;
        return `N=4 criteria_phase_ms=${n}`;
      }));
      assert.notEqual(drifted, before, "前置：替换必须真的改变了文件");
      fs.writeFileSync(file, drifted, "utf8");
      const result = checkReferenceSameSource({ root });
      assert.equal(result.ok, false, "引用点改一个数字必须红");
      assert.ok(result.failures.some((f) => f.includes(REFERENCE_FILES[0])), result.failures.join("\n"));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
  // 侧二：改载体（arms[1].criteria_phase_ms +1ms）⇒ 两处引用点都不同源。
  {
    const root = makeWorkspace();
    try {
      const carrierPath = path.join(root, CARRIER_REL);
      const carrier = JSON.parse(fs.readFileSync(carrierPath, "utf8"));
      carrier.arms[1].criteria_phase_ms += 1;
      fs.writeFileSync(carrierPath, JSON.stringify(carrier, null, 2) + "\n", "utf8");
      const result = checkReferenceSameSource({ root });
      assert.equal(result.ok, false, "载体改一个数字必须红");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test("reference same-source: deleting runs[] is non-zero (AC3 is load-bearing, not decorative)", () => {
  const root = makeWorkspace();
  try {
    const carrierPath = path.join(root, CARRIER_REL);
    const carrier = JSON.parse(fs.readFileSync(carrierPath, "utf8"));
    delete carrier.runs;
    fs.writeFileSync(carrierPath, JSON.stringify(carrier, null, 2) + "\n", "utf8");
    const result = checkReferenceSameSource({ root });
    assert.equal(result.ok, false, "删掉 runs[] 必须红");
    assert.ok(result.failures.some((f) => /runs\[\]/.test(f)), result.failures.join("\n"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("CLI --check exits non-zero on a drifted tree and zero on the real one", () => {
  const run = (root) => spawnSync(
    process.execPath,
    ["--experimental-strip-types", SCRIPT, "--check", "--root", root],
    { encoding: "utf8" },
  );
  const root = makeWorkspace();
  try {
    assert.equal(run(root).status, 0, "同源的 tmp 工作区必须 exit 0");
    const file = path.join(root, REFERENCE_FILES[1]);
    fs.appendFileSync(file, "\n// drifted\n", "utf8");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/N=1 criteria_phase_ms=\d+/, "N=1 criteria_phase_ms=1"), "utf8");
    const drifted = run(root);
    assert.notEqual(drifted.status, 0, `改任一侧数字必须非零退出（实测 ${drifted.status}）`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  assert.equal(run(SCRIPT_REPO_ROOT).status, 0, "真检出必须 exit 0");
});

// ── 参数面：未知参数是用法错（⛔ 不静默忽略）────────────────────────────────────────────────────
test("parseAbArgv: --key value and --key=value both parse; unknown args are usage errors", () => {
  assert.deepEqual(parseAbArgv(["--out", "/tmp/a.json", "--widths", "1,4"]).widths, [1, 4]);
  assert.equal(parseAbArgv(["--out=/tmp/b.json"]).out, "/tmp/b.json");
  assert.equal(parseAbArgv(["--check"]).check, true);
  assert.throws(() => parseAbArgv(["--nope"]), /unknown argument/);
  assert.throws(() => parseAbArgv(["--widths", "4"]), /two positive integers/);
  assert.throws(() => parseAbArgv(["--widths", "1,0"]), /two positive integers/);
});
