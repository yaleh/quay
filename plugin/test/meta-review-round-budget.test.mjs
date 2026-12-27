// @test-group serial
// plugin/test/meta-review-round-budget.test.mjs — tasks/gap-meta-routinewatchdogms-2
//
// 缺陷（立案读数 2026-12-27T12:12:41Z，`drivers.meta.consecutiveFailedRounds=4`、
// `lastRoundOutcome=stopped-mid-round`）：meta 例程的机械相位**串行**跑全部 active GOAL 名下的
// criterion（生产实测 `criterionCount=97`），远超扁平的 `ROUTINE_WATCHDOG_MS_DEFAULT`（30min）；
// 而 `main()` 装配常驻循环时**不传** `routineWatchdogMs` ⇒ 每一轮都在跑到一半被调用方放弃
// ⇒ 这一层每轮产出的 divergence / 提案 / 决策**全部丢失**，轮的 `watchdogs[].source` 恒为 `default`
// （这个界从来没有为 meta kind 推导过）。同族已修：goal 环用同一条原则（硬规则 5b）。
//
// 修法（被测对象）：看门狗界从「本轮声明预算 + 已完成轮的实测墙钟」派生，**函数形态**每轮重算
// （`deriveMetaRoundBudget` / `metaRoundWatchdogMs` / `metaLoopWatchdogOption`）。
//
// 判据的臂（缺一条就只是回声）：
//   ① 快载体 ⇒ 界**保持缺省**（⛔ 不因「跑得快」把 liveness 界缩到缺省以下）；
//   ② 一轮**超过 30min** 的载体 ⇒ 界**大于缺省**（今天生产那一臂恒为缺省 ⇒ 这条臂是红的那一条）；
//   ③ 声明预算随**判据条数**变化（3→6 条的增量 = 3 × 单条期限；生产形状 97 条 ⇒ 界 ≫ 30min）；
//   ④ 载体**读不懂** ⇒ `null`（回落缺省并落 `source:"default"` 的痕，⛔ 不编一个界冒充派生值）；
//   ⑤ **真实的循环选项面**：同一份 fixture 只把 `routineWatchdogMs` 传 / 不传 ⇒ 轮记录里
//      `source` 分别是 `derived` / `default`（这一臂就是「今天生产传的是 undefined」本身）；
//   ⑥ **真实生产路径**（子进程跑 `meta-driver.ts --max-rounds 1`）⇒ 轮记录里
//      `watchdogs[0] = {routine:"meta-review", source:"derived", watchdogMs:<载体实测>}`，且该轮**跑完**。
//
// 另一半（tasks/gap-meta-resolveroutinewatchdog，同一条派生式的输入侧）：**被放弃的轮也要落下它自己的
// 成本**，否则界只能拿自己当输入。新增的臂：
//   ⑦ **真实循环路径**：看门狗杀掉一轮 ⇒ 该轮 fact 带 `value.durationMs`（此前是 `null`：只有界、没有成本），
//      并被读成「撞界证据」而不是「跑完的轮的成本」；
//   ⑧ **撞界 ⇒ 升界**：撞界成本按 `BOUND_HIT_ESCALATION_FACTOR` 抬高下一轮的界（⛔ 不动点：把撞界成本
//      直接当界，下一轮会在同一个位置被再杀一次）。
//
// ⛔ 不起真 LLM（fixture 没有 `plugin/` ⇒ 语义半在 `probe spec unavailable` 处停，⛔ 不 spawn 模型）、
// ⛔ 不碰真实仓库路径 / 生产载体（fixture 全在 mkdtemp 里）。

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { runResidentQualityGateLoop, ROUTINE_WATCHDOG_MS_DEFAULT } from "../scripts/quality-gate-driver.ts";
import {
  deriveMetaRoundBudget,
  measureMetaRoundCosts,
  metaLoopWatchdogOption,
  metaRoundWatchdogMs,
} from "../scripts/meta-driver.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const META_DRIVER = path.join(REPO_ROOT, "plugin", "scripts", "meta-driver.ts");
const CARRIER_REL = path.join(".quay", "meta-driver-round.jsonl");

/** 30min —— 被测的那个扁平缺省应当**就是这个量级**（把它写成字面量是为了让「界大于缺省」这条臂
 *  在缺省值被人改动时仍说出人话；断言本身一律对 `ROUTINE_WATCHDOG_MS_DEFAULT` 取读数）。 */
const THIRTY_MIN_MS = 30 * 60_000;

/** 本条判据造过的临时工作区（`after()` 里统一回收 —— 未配对的 mkdtemp 会被
 *  `tmp-leak-pairing-check` 判红）。 */
const CREATED_ROOTS = [];
after(() => {
  for (const dir of CREATED_ROOTS) fs.rmSync(dir, { recursive: true, force: true });
});

/** 造一个临时工作区。
 *   · `.quay/`（载体目录）、`tasks/`（ABI 面）：空 ⇒ 机械半零 criterion；
 *   · `packages/quay/bin/quay.ts` → 真 CLI 的**符号链接**：`listGoalRecords(root)` 以 `root` 作为
 *     **代码根**解析 CLI 入口；裸 fixture 里解析不出会把「布局不同」伪装成「机制没跑」；
 *   · `git init`：FILE-ONLY 守卫/结算读的是 tracked 改动，读不出树时行为会与「干净树」不同形。
 *   ⛔ 不放 `plugin/`：语义半因此在 `probe spec unavailable` 处停 ⇒ 判据永不起真 LLM。 */
function makeRoot(prefix = "mrwb-") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  CREATED_ROOTS.push(root);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  const binDir = path.join(root, "packages", "quay", "bin");
  fs.mkdirSync(binDir, { recursive: true });
  fs.symlinkSync(path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts"), path.join(binDir, "quay.ts"));
  const init = spawnSync("git", ["init", "-q", root], { encoding: "utf8" });
  assert.equal(init.status, 0, `fixture git init 必须成功：${init.stderr}`);
  return root;
}

/** 往 fixture 的轮载体里写记录（`harness` 的「喂载体」那一臂）。 */
function writeCarrier(root, records) {
  const file = path.join(root, CARRIER_REL);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, records.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
  return file;
}

/** 一条「跑完的轮」记录：`durationMs` = 实测整轮墙钟，`criterionCount` = 实测判据条数。 */
function completedRound({ round = 1, criterionCount = 0, durationMs = 1000, ts = "2026-12-27T11:00:00.000Z" } = {}) {
  return {
    round, run_id: "fixture", pid: 1, ts, halted: false,
    facts: [{
      name: "meta-driver",
      value: { criterionCount, durationMs },
      state: "verified",
      reason: "fixture round",
    }],
    stopped_mid_round: false, skipped_routines: [],
  };
}

/** 一条「被调用方看门狗放弃的轮」记录。
 *
 *  两种形状都要认，⛔ 不能只认一种（生产载体里两种都会长期共存）：
 *   · **旧形状**（本任务修复前写下的每一轮）：`value` 里**没有** `durationMs` —— 那一轮烧掉的工时在任何
 *     载体上都不存在，只剩 `watchdogs[].watchdogMs` 这一项（= 把界当成本的代理量，硬规则 4b）；
 *   · **新形状**（`runRoutineWithWatchdog` 的放弃存根现在用 `startedAtMs` 计时，tasks/gap-meta-
 *     resolveroutinewatchdog）：`value.durationMs` = 被放弃时已经烧掉的墙钟（≈ 当时的界）。 */
function abandonedRound({ round = 2, ts = "2026-12-27T11:40:00.000Z", durationMs = null, watchdogMs = ROUTINE_WATCHDOG_MS_DEFAULT } = {}) {
  return {
    round, run_id: "fixture", pid: 1, ts, halted: false,
    facts: [{
      name: "meta-review",
      value: durationMs === null
        ? { stopped_mid_round: true, observed: false }
        : { observed: false, abandoned: true, durationMs },
      state: "failed",
      reason: `routine timed out after ${watchdogMs}ms (caller-side watchdog)`,
    }],
    stopped_mid_round: true, skipped_routines: [],
    watchdogs: [{ routine: "meta-review", watchdogMs, bounded: true, source: "default" }],
  };
}

// ── ①②③ 派生的三臂（纯函数，毫秒级）────────────────────────────────────────────────────────────
test("快载体 ⇒ 界保持缺省；一轮超 30min 的载体 ⇒ 界大于缺省", () => {
  // ① 快载体：实测轮成本远低于缺省，且没有判据 ⇒ 界**就是**缺省（⛔ 不缩到缺省以下）。
  const fast = deriveMetaRoundBudget({ measuredCostsMs: [5_000, 12_000], criterionCount: 0 });
  assert.equal(fast.measuredRoundCostMs, 12_000);
  assert.equal(fast.watchdogMs, ROUTINE_WATCHDOG_MS_DEFAULT, "快载体必须保持缺省");
  assert.equal(fast.watchdogMs, fast.defaultMs);

  // ② 超 30min 的载体：界必须**大于**缺省 —— 今天生产那一臂（不传 routineWatchdogMs ⇒ 恒缺省）
  // 在这条断言下是红的，这正是本任务要消灭的形状。
  const slow = deriveMetaRoundBudget({ measuredCostsMs: [THIRTY_MIN_MS + 5 * 60_000], criterionCount: 0 });
  assert.ok(slow.measuredRoundCostMs > THIRTY_MIN_MS);
  assert.ok(slow.watchdogMs > ROUTINE_WATCHDOG_MS_DEFAULT, `界(${slow.watchdogMs}) 必须大于缺省(${ROUTINE_WATCHDOG_MS_DEFAULT})`);
  assert.notEqual(slow.watchdogMs, ROUTINE_WATCHDOG_MS_DEFAULT, "两臂必须给出**不同**的界（否则判据是回声）");
});

test("声明预算随判据条数变化；生产形状（97 条）的界远大于 30min", () => {
  // ③ 判据条数变化 ⇒ 界按「单条期限」线性增量（⛔ 不是把缺省调大）。两臂都取**声明预算已高于缺省**的
  //    条数（否则界被缺省下界压住、两臂同值——那会让这条断言测不到增量那一维）。
  const perCriterion = deriveMetaRoundBudget().perCriterionMs;
  const baseCount = Math.ceil(ROUTINE_WATCHDOG_MS_DEFAULT / perCriterion) + 1;
  const three = deriveMetaRoundBudget({ measuredCostsMs: [1_000], criterionCount: baseCount });
  const six = deriveMetaRoundBudget({ measuredCostsMs: [1_000], criterionCount: baseCount + 3 });
  assert.ok(three.perCriterionMs > 0, "单条判据期限必须来自既有派生式");
  assert.ok(three.declaredCriteriaBudgetMs > three.defaultMs, "本臂要求声明预算已高于缺省（否则测不到增量）");
  assert.equal(six.declaredCriteriaBudgetMs - three.declaredCriteriaBudgetMs, 3 * three.perCriterionMs);
  assert.equal(six.watchdogMs - three.watchdogMs, 3 * three.perCriterionMs);
  // 低于缺省的那一档：界被**缺省下界**压住（⛔ 不缩到缺省以下）。
  const few = deriveMetaRoundBudget({ measuredCostsMs: [1_000], criterionCount: 3 });
  assert.equal(few.watchdogMs, ROUTINE_WATCHDOG_MS_DEFAULT);
  assert.ok(few.declaredCriteriaBudgetMs < few.defaultMs);

  // 生产形状：97 条判据 × 单条期限 ⇒ 远超 30min 的扁平界（立案读数的真实规模）。
  const prod = deriveMetaRoundBudget({ measuredCostsMs: [1_785_000], criterionCount: 97 });
  assert.equal(prod.declaredCriteriaBudgetMs, 97 * prod.perCriterionMs);
  assert.ok(prod.watchdogMs > 2 * THIRTY_MIN_MS, `97 条的界(${prod.watchdogMs}) 应远大于 30min`);
  assert.equal(prod.watchdogMs, Math.round(Math.max(prod.defaultMs, prod.declaredCriteriaBudgetMs, prod.measuredRoundCostMs)));

  // 无实测条数（载体里没有该读数）⇒ 声明预算取 0，⛔ 不拿「0 条」冒充「不知道」（criterionCount=null）。
  const unknown = deriveMetaRoundBudget({ measuredCostsMs: [1_000], criterionCount: null });
  assert.equal(unknown.criterionCount, null);
  assert.equal(unknown.declaredCriteriaBudgetMs, 0);
  assert.equal(unknown.watchdogMs, ROUTINE_WATCHDOG_MS_DEFAULT);
});

// ── ④ 载体读取的三态 + 截断性质 ──────────────────────────────────────────────────────────────────
test("载体不存在 = 没有实测（读得成、空读数）；载体读不懂 ⇒ null（⛔ 不编一个界）", () => {
  const absent = makeRoot("mrwb-absent-");
  const empty = measureMetaRoundCosts(absent);
  assert.equal(empty.state, "read", "载体不存在是「还没有实测」这一支，⛔ 不是读失败");
  assert.deepEqual(empty.measuredCostsMs, []);
  assert.equal(empty.criterionCount, null);
  // 还没有实测 ⇒ 界 = 缺省（首次运行就是这么拿到界的）。
  assert.equal(metaRoundWatchdogMs(absent), ROUTINE_WATCHDOG_MS_DEFAULT);

  // 载体路径是个目录 ⇒ 读不出 ⇒ null：调用方据此回落缺省并在轮记录里落 source:"default" 的痕。
  const unreadable = makeRoot("mrwb-unreadable-");
  fs.mkdirSync(path.join(unreadable, CARRIER_REL), { recursive: true });
  const bad = measureMetaRoundCosts(unreadable);
  assert.equal(bad.state, "unreadable");
  assert.equal(typeof bad.reason, "string");
  assert.equal(metaRoundWatchdogMs(unreadable), null, "读不懂必须与「派生出一个界」不同形");
});

test("被放弃的轮：旧形状（无 durationMs）不进实测集；新形状落下自己的成本，成为撞界证据而不是「正常成本」", () => {
  // 旧形状（修复前写下的轮）：整轮读数没落盘 ⇒ 只剩界这一项，成本无从校准。
  const legacy = makeRoot("mrwb-censor-");
  writeCarrier(legacy, [completedRound({ round: 1, criterionCount: 4, durationMs: 900_000 }), abandonedRound({ round: 2 })]);
  const m = measureMetaRoundCosts(legacy);
  assert.equal(m.state, "read");
  assert.deepEqual(m.measuredCostsMs, [900_000], "被杀的那一轮整轮读数没落盘（旧形状）⇒ 它不在实测集里");
  assert.deepEqual(m.boundHitCostsMs, []);
  assert.equal(m.criterionCount, 4, "判据条数取最新一条**带该读数**的轮记录");
  // 若界只由实测值推导，它就永远 ≤ 当时的界（自证）⇒ 声明预算这一项必须存在（见上一条用例）。
  const budget = deriveMetaRoundBudget(m);
  assert.ok(budget.declaredCriteriaBudgetMs > 0);

  // 新形状（本任务之后写下的轮）：被放弃的轮**带上自己的成本**。它 ≈ 当时的界 ⇒ 归入撞界读数，
  // ⛔ 不与「跑完的轮的成本」混为一谈（两者的含义不同：一个说「这轮要多久」，一个说「界太小」）。
  const modern = makeRoot("mrwb-censor-new-");
  writeCarrier(modern, [
    completedRound({ round: 1, criterionCount: 4, durationMs: 900_000 }),
    abandonedRound({ round: 2, durationMs: 1_800_000, watchdogMs: 1_800_000 }),
  ]);
  const n = measureMetaRoundCosts(modern);
  assert.deepEqual(n.measuredCostsMs, [900_000], "跑完的轮的成本仍单独一列");
  assert.deepEqual(n.boundHitCostsMs, [1_800_000], "被放弃的轮的成本必须被读到（这就是「记录轮自己的成本」）");
});

test("撞界的成本按倍数抬界（⛔ 不动点）：界至少翻倍，下一轮才可能跑完", () => {
  const bound = 1_800_000;
  // 只有撞界读数 ⇒ 界 = 倍数 × 撞界成本，**严格大于**撞界成本本身。
  const esc = deriveMetaRoundBudget({ measuredCostsMs: [], boundHitCostsMs: [bound], criterionCount: 0 });
  assert.equal(esc.boundHitCostMs, bound);
  assert.equal(esc.escalatedBoundHitMs, bound * 2);
  assert.equal(esc.watchdogMs, bound * 2);
  assert.ok(esc.watchdogMs > bound, "若下一轮仍取 max(…, 旧界)，界就死在不动点上（同一位置永远被杀）");

  // 与「把撞界成本直接当界」的旧读法对照：两者必须给出**不同**的数（否则这条臂是回声）。
  const old = deriveMetaRoundBudget({ measuredCostsMs: [bound], criterionCount: 0 });
  assert.equal(old.watchdogMs, bound);
  assert.notEqual(esc.watchdogMs, old.watchdogMs);

  // 跑完的轮的成本更高时，它仍然是主要输入（升界项只是其中一项，⛔ 不压低已观测到的工作量）。
  const dom = deriveMetaRoundBudget({ measuredCostsMs: [5_000_000], boundHitCostsMs: [bound], criterionCount: 0 });
  assert.equal(dom.watchdogMs, 5_000_000);
});

test("撞界证据是 streak 而不是永久棘轮：跑完一轮之后不再抬界（否则界永久 ≥ 2×那次撞界成本）", () => {
  // 撞界之后**又有轮跑完** ⇒ 撞界读数不再是升界证据（它是「当时的界太小」，而界此后由未截断的完成成本决定）。
  const healed = makeRoot("mrwb-streak-healed-");
  writeCarrier(healed, [
    completedRound({ round: 1, criterionCount: 0, durationMs: 900_000, ts: "2026-12-27T10:00:00.000Z" }),
    abandonedRound({ round: 2, durationMs: 1_800_000, watchdogMs: 1_800_000, ts: "2026-12-27T11:00:00.000Z" }),
    completedRound({ round: 3, criterionCount: 0, durationMs: 2_000_000, ts: "2026-12-27T12:00:00.000Z" }),
  ]);
  const h = measureMetaRoundCosts(healed);
  assert.deepEqual(h.boundHitCostsMs, [], "轮 2 的撞界读数在轮 3 跑完之后必须清零");
  assert.deepEqual(h.measuredCostsMs, [900_000, 2_000_000], "跑完的轮的成本仍全部保留（未截断的那一列）");
  const hb = deriveMetaRoundBudget({ ...h, defaultMs: 1_000_000, perCriterionMs: 1 });
  assert.equal(hb.escalatedBoundHitMs, 0);
  assert.equal(hb.watchdogMs, 2_000_000, "界回到由跑完的轮的成本决定（⛔ 不是 2×撞界成本 = 3.6e6）");

  // 反向臂：撞界发生在最近一次跑完之后 ⇒ 它**仍是**升界证据（否则这条清零逻辑会把真撞界也抹掉）。
  const open = makeRoot("mrwb-streak-open-");
  writeCarrier(open, [
    completedRound({ round: 1, criterionCount: 0, durationMs: 900_000, ts: "2026-12-27T10:00:00.000Z" }),
    abandonedRound({ round: 2, durationMs: 1_800_000, watchdogMs: 1_800_000, ts: "2026-12-27T11:00:00.000Z" }),
  ]);
  const o = measureMetaRoundCosts(open);
  assert.deepEqual(o.boundHitCostsMs, [1_800_000]);
  const ob = deriveMetaRoundBudget({ ...o, defaultMs: 1_000_000, perCriterionMs: 1 });
  assert.equal(ob.watchdogMs, 3_600_000, "当前 streak 里的撞界必须抬界");
});

// ── ⑤ 真实的循环选项面：传 / 不传 routineWatchdogMs ───────────────────────────────────────────────
/** 一条**立刻收尾**的例程（名字与生产那条一致）：本用例测的是**看门狗解析**那一层，
 *  ⛔ 不需要真跑一轮 meta（真路径由下一条用例的子进程臂覆盖）。 */
const stubRoutine = {
  name: "meta-review",
  schedule: { kind: "interval", minutes: 0 },
  run: async () => [{ name: "meta-driver", value: { criterionCount: 0 }, state: "verified", reason: "stub round" }],
};

async function runOneRound(root, options) {
  const roundLogFile = path.join(root, CARRIER_REL);
  const before = fs.existsSync(roundLogFile) ? fs.readFileSync(roundLogFile, "utf8").split("\n").filter(Boolean).length : 0;
  await runResidentQualityGateLoop({
    root, intervalMs: 10, once: true, maxRounds: null, roundLogFile, runId: "watchdog-fixture",
    json: false, routines: [stubRoutine], controlStateRel: path.join(".quay", "meta-control.json"),
    ...options,
  });
  const lines = fs.readFileSync(roundLogFile, "utf8").split("\n").filter(Boolean);
  assert.equal(lines.length, before + 1, "这一轮必须写下恰好一条轮记录");
  return JSON.parse(lines[lines.length - 1]);
}

test("同一 fixture：传派生函数 ⇒ source=derived；不传 ⇒ source=default（= 今天生产那一臂）", async () => {
  const withDerived = makeRoot("mrwb-loop-derived-");
  // 载体里有一轮超过 30min 的实测成本 ⇒ 派生值必须与缺省**不同**（否则两臂同形，判据是回声）。
  writeCarrier(withDerived, [completedRound({ criterionCount: 0, durationMs: THIRTY_MIN_MS + 5 * 60_000 })]);
  const derived = await runOneRound(withDerived, { routineWatchdogMs: metaLoopWatchdogOption(withDerived) });
  assert.equal(derived.watchdogs.length, 1);
  assert.equal(derived.watchdogs[0].routine, "meta-review");
  assert.equal(derived.watchdogs[0].source, "derived", "传了派生函数 ⇒ 轮记录必须落 source=derived");
  assert.equal(derived.watchdogs[0].watchdogMs, THIRTY_MIN_MS + 5 * 60_000);
  assert.equal(derived.watchdogs[0].bounded, true);
  assert.equal(derived.watchdogMs, THIRTY_MIN_MS + 5 * 60_000);

  // 不传 ⇒ 通用循环回落缺省并落 source:"default" —— 修复前 `main()` 就是这样装配 meta kind 的。
  const omitted = makeRoot("mrwb-loop-omitted-");
  writeCarrier(omitted, [completedRound({ criterionCount: 0, durationMs: THIRTY_MIN_MS + 5 * 60_000 })]);
  const fell = await runOneRound(omitted, {});
  assert.equal(fell.watchdogs[0].source, "default");
  assert.equal(fell.watchdogs[0].watchdogMs, ROUTINE_WATCHDOG_MS_DEFAULT);
  assert.notEqual(fell.watchdogs[0].watchdogMs, derived.watchdogs[0].watchdogMs, "两臂的界必须不同");
});

// ── ⑤b 被放弃的轮**落下它自己的成本**（真实循环路径，⛔ 不靠 fixture 的轮记录）─────────────────────
test("真实循环：看门狗杀掉一轮 ⇒ 该轮的 fact 带有它自己的 durationMs（⛔ 只有界、没有成本）", async () => {
  const root = makeRoot("mrwb-abandon-cost-");
  const roundLogFile = path.join(root, CARRIER_REL);
  // 永不收尾的例程：看门狗必须在 120ms 时放弃它（这正是生产「机械相位跑不完」的形状，只是把界压小）。
  const neverSettles = {
    name: "meta-review",
    schedule: { kind: "interval", minutes: 0 },
    run: async () => {
      await new Promise((r) => { const t = setTimeout(r, 60_000); t.unref(); });
      return [{ name: "meta-review", value: { criterionCount: 0, durationMs: 60_000 }, state: "verified", reason: "late" }];
    },
  };
  await runResidentQualityGateLoop({
    root, intervalMs: 10, once: true, maxRounds: null, roundLogFile, runId: "abandon-cost-fixture",
    json: false, routines: [neverSettles], controlStateRel: path.join(".quay", "meta-control.json"),
    routineWatchdogMs: 120,
  });
  const rec = JSON.parse(fs.readFileSync(roundLogFile, "utf8").split("\n").filter(Boolean).pop());
  assert.equal(rec.stopped_mid_round, true, "被放弃的轮必须与跑完的轮不同形");
  assert.equal(rec.facts.length, 1);
  const f = rec.facts[0];
  assert.equal(f.state, "failed");
  assert.match(f.reason, /routine timed out after 120ms \(caller-side watchdog\)/);
  assert.equal(f.value?.observed, false, "判别式仍是 observed:false（⛔ 不改既有语义）");
  // 这一条就是本任务的第二半：成本不再是 null —— 它约等于看门狗的界（例程跑到界才被杀）。
  const d = f.value?.durationMs;
  assert.equal(typeof d, "number", "被放弃的轮必须落下它自己的成本读数");
  assert.ok(Number.isFinite(d) && d >= 100, `durationMs=${d} 必须是真实计时（≈ 界 120ms）`);
  // 于是它进入「撞界成本」这一列，成为下一轮界的一个输入。
  const m = measureMetaRoundCosts(root);
  assert.equal(m.state, "read");
  assert.deepEqual(m.measuredCostsMs, [], "被放弃的轮不是「跑完的轮的成本」");
  assert.equal(m.boundHitCostsMs.length, 1, "但它必须作为撞界证据被读到");
  assert.ok(m.boundHitCostsMs[0] >= 100);
  assert.ok(metaRoundWatchdogMs(root) > 120, "撞界证据必须抬高下一轮的界（⛔ 不动点）");
});

// ── ⑥ 真实生产路径：子进程跑 main() 的常驻循环一轮 ─────────────────────────────────────────────────
test("真实生产路径：meta-driver 常驻跑一轮 ⇒ 轮记录落 source=derived 且界取自载体实测", () => {
  const root = makeRoot("mrwb-prod-");
  const measuredMs = THIRTY_MIN_MS + 5 * 60_000;
  writeCarrier(root, [completedRound({ criterionCount: 0, durationMs: measuredMs })]);
  const pidFile = path.join(root, ".quay", "meta.pid");
  const r = spawnSync(process.execPath, [
    "--no-warnings", "--experimental-strip-types", META_DRIVER,
    "--root", root, "--max-rounds", "1", "--interval", "10", "--pid-file", pidFile,
  ], { encoding: "utf8", timeout: 240_000 });
  assert.equal(r.status, 0, `meta-driver 常驻跑一轮必须 exit 0（stdout=${String(r.stdout).slice(-400)} stderr=${String(r.stderr).slice(-800)}）`);

  const lines = fs.readFileSync(path.join(root, CARRIER_REL), "utf8").split("\n").filter(Boolean);
  assert.ok(lines.length >= 2, "生产路径必须追加一条新的轮记录");
  const latest = JSON.parse(lines[lines.length - 1]);
  assert.equal(latest.watchdogs.length, 1);
  assert.equal(latest.watchdogs[0].routine, "meta-review");
  assert.equal(latest.watchdogs[0].source, "derived", "生产装配必须传派生函数（修复前这里是 default）");
  assert.equal(latest.watchdogs[0].watchdogMs, measuredMs, "界必须取自载体里的实测轮成本");
  assert.equal(latest.stopped_mid_round, false, "本轮必须在派生界之内跑完（⛔ 被放弃）");
  const fact = (latest.facts ?? []).find((f) => f && f.name === "meta-driver") ?? null;
  assert.ok(fact, "这一轮必须交出它自己的 meta-driver fact（被看门狗放弃的轮只有一条 observed:false 的存根）");
  assert.notEqual(fact.state, "failed", `本轮不应失败：${fact.reason}`);
});
