// @test-group engine
// plugin/test/quality-gate-driver-force-due.test.mjs — tasks/
// gap-goal918-carrier-remeasure-invocation-interval-gate (GOAL-918 / AC-977).
//
// WHAT THIS FILE JUDGES: the carrier re-measure is not merely "fast enough" — it is INVOKED at the
// right moment. The routine's only production caller is the quality driver's routine loop, whose
// schedule gate is a PURE 120m interval, so until this mechanism a producer source change (⑤b), a
// carrier that is not a measurement (⑤c) and a drifted goal-AC set (⑤d) were all unreachable until
// the interval boundary: the round body was never entered, so those gates never executed. Measured
// 2026-12-16T08:10Z: the carrier bound `bf5238f…` while the producer on disk was `a070d64…` for
// 8.5h with ZERO re-measures, and `throughput-ab-refresh` is 17/18 in the table (worst case ≈ 17 ×
// the 30min routine watchdog of latency, decided by unrelated routines).
//
//   A  positive arm: the carrier binds a DIFFERENT producer blob and the durable 120m window is 60s
//      old (interval NOT due) ⇒ ONE round of the REAL `runResidentQualityGateLoop` invokes the REAL
//      routine, exactly ONE spawn, and the carrier bytes are re-bound to the producer on disk.
//   B  negative arm: the same fixture with a MATCHING binding ⇒ ZERO spawn and NO
//      `throughput-ab-refresh` Fact in that round (interval not due ⇒ nothing may be invoked).
//   C  TIMING (not "runs fast"): a `sleep 2000ms` sibling placed BEFORE the routine in the table ⇒
//      the re-measure completes more than 1s BEFORE the sibling finishes — forced routines run at
//      the HEAD of the round, never queued behind an unrelated sibling.
//   D  no spawn storm: after the refresh, three consecutive rounds with the interval still not due
//      spawn nothing; a THIRD producer blob spawns exactly once more (cumulative 2), and the same
//      blob's next round does not fire again.
//   E  observability (hard rule 3b): `forceDueRoutines` is PRESENT and `[]` on a round with nothing
//      forced, `["throughput-ab-refresh"]` on the mismatch round — absence is only legal for records
//      written before this mechanism existed. A predicate that cannot read its input is its OWN
//      reading (`forceDueUnevaluated`), never the empty list.
//
// ⛔ NOT here, by design: the production carrier. Every arm runs in a throwaway temp root; the
//    production observation is AC-977's own criterion re-read by the goal driver (the task's
//    `（待外部）` DoD item), not something a unit test can manufacture.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildGoalOutcomeDispositionFact,
  buildThroughputAbRefreshRoutine,
  CARRIER_DISPOSITION_RECONCILE_PRODUCER,
  CARRIER_REL,
  CARRIER_SCHEMA,
  evaluateThroughputAbForceDue,
  GOAL_OUTCOME_DISPOSITION_FACT,
  PRODUCER_REL,
  ROUTINE_NAME,
  readThroughputAbCarrier,
  readThroughputAbRefreshConfig,
} from "../scripts/throughput-ab-refresh-routine.ts";
import { QUALITY_CONTROL_STATE_REL, runResidentQualityGateLoop } from "../scripts/quality-gate-driver.ts";
import { ROUTINE_LAST_RUN_REL } from "../scripts/probe-routine.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const MODULE_PATH = path.join(REPO_ROOT, "plugin", "scripts", "quality-gate-driver.ts");

// Every temp root is recorded here and removed once, after the last test — the carrier-array +
// after() pairing that plugin/scripts/tmp-leak-pairing-check.ts requires.
const CREATED_TEMP_DIRS = [];
function tmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  CREATED_TEMP_DIRS.push(dir);
  return dir;
}
after(() => {
  for (const dir of CREATED_TEMP_DIRS) fs.rmSync(dir, { recursive: true, force: true });
});

const HOUR_MS = 3_600_000;
const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();
const carrierPath = (root) => path.join(root, CARRIER_REL);
const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };

/** A carrier as the producer writes it — only the fields this mechanism reads need to be real. */
function carrierDoc(windowEnd, extra = {}) {
  return {
    schema: CARRIER_SCHEMA,
    version: 1,
    evaluated: true,
    reason: null,
    candidate: { windowEnd, landedTasks: 64, acceptedLandedTasksPerHour: 1.879 },
    baseline: { acceptedLandedTasksPerHour: 0.5 },
    ...extra,
  };
}

function writeCarrier(root, doc) {
  fs.mkdirSync(path.dirname(carrierPath(root)), { recursive: true });
  fs.writeFileSync(carrierPath(root), `${JSON.stringify(doc, null, 2)}\n`, "utf8");
}

const binding = (sha) => ({ producerPath: PRODUCER_REL, producerSha: sha, reason: null, rule: "fixture" });
const readCarrierSha = (root) => JSON.parse(fs.readFileSync(carrierPath(root), "utf8")).producerBinding?.producerSha ?? null;

/** A temp workspace with a REAL `.quay/config.yml`, a `goals/` dir and a git repo whose
 *  `plugin/scripts/throughput-ab.ts` blob id IS the producer identity the routine reads. */
function identityWorkspace(prefix) {
  const root = tmp(prefix);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  fs.mkdirSync(path.dirname(path.join(root, PRODUCER_REL)), { recursive: true });
  spawnSync("git", ["-C", root, "init", "-q"], { encoding: "utf8", env: GIT_ENV });
  fs.writeFileSync(path.join(root, PRODUCER_REL), "// fixture producer source — its git blob id IS the identity\n", "utf8");
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    "loop:\n  throughput_ab_refresh:\n    enabled: true\n    interval: interval:120m\n    max_age_hours: 6\n",
    "utf8",
  );
  const identitySha = execFileSync("git", ["-C", root, "hash-object", PRODUCER_REL], { encoding: "utf8" }).trim();
  assert.match(identitySha, /^[0-9a-f]{40}$/, "fixture identity is a real blob id, not a constant");
  return { root, identitySha };
}

/** Rewrite the fixture producer source (a simulated commit) and return its NEW blob id. */
function rewriteProducerSource(root, text) {
  fs.writeFileSync(path.join(root, PRODUCER_REL), text, "utf8");
  return execFileSync("git", ["-C", root, "hash-object", PRODUCER_REL], { encoding: "utf8" }).trim();
}

/** The durable 120m window (`.quay/routine-last-run.json`) — the SAME map the routine's ⑧ window
 *  and the driver's schedule gate read. */
function writeDurableWindow(root, map) {
  fs.mkdirSync(path.dirname(path.join(root, ROUTINE_LAST_RUN_REL)), { recursive: true });
  fs.writeFileSync(path.join(root, ROUTINE_LAST_RUN_REL), JSON.stringify(map, null, 1), "utf8");
}
const readDurableWindow = (root) => JSON.parse(fs.readFileSync(path.join(root, ROUTINE_LAST_RUN_REL), "utf8"));

/** A producer fixture: logs every spawn, then prints a document that BINDS the producer blob on
 *  disk and advances `candidate.windowEnd` monotonically (one minute per spawn, so a re-measure is
 *  always "strictly later" than the incumbent without depending on wall-clock granularity). */
function makeProducer(root) {
  const logFile = path.join(root, "spawn.log");
  const counterFile = path.join(root, "spawn-count.txt");
  const script = path.join(root, "producer-fixture.cjs");
  fs.writeFileSync(
    script,
    [
      `const fs = require("node:fs");`,
      `const { execFileSync } = require("node:child_process");`,
      `fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(process.argv.slice(2)) + "\\n");`,
      `const n = fs.existsSync(${JSON.stringify(counterFile)}) ? Number(fs.readFileSync(${JSON.stringify(counterFile)}, "utf8")) : 0;`,
      `fs.writeFileSync(${JSON.stringify(counterFile)}, String(n + 1));`,
      `const producerSha = execFileSync("git", ["-C", ${JSON.stringify(root)}, "hash-object", ${JSON.stringify(PRODUCER_REL)}], { encoding: "utf8" }).trim();`,
      `process.stdout.write(JSON.stringify({`,
      `  schema: ${JSON.stringify(CARRIER_SCHEMA)},`,
      `  version: 1,`,
      `  evaluated: true,`,
      `  reason: null,`,
      `  candidate: { windowEnd: new Date(Date.now() + n * 60_000).toISOString(), landedTasks: 12, acceptedLandedTasksPerHour: 1.5 },`,
      `  producerBinding: { producerPath: ${JSON.stringify(PRODUCER_REL)}, producerSha, reason: null, rule: "fixture" },`,
      `}));`,
      ``,
    ].join("\n"),
    "utf8",
  );
  return { script, logFile, argv: [process.execPath, script] };
}

const spawnLog = (logFile) => (fs.existsSync(logFile)
  ? fs.readFileSync(logFile, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l))
  : []);

/** The REAL routine the driver assembles, with the producer injected through the ABI seam. */
function refreshRoutine(root, producer) {
  const read = readThroughputAbRefreshConfig(root);
  assert.equal(read.error, null, `fixture config must parse: ${read.error}`);
  return buildThroughputAbRefreshRoutine(root, read, { producerArgv: producer.argv, timeoutMs: 60_000 });
}

/** Drive the REAL resident loop for N rounds and return its round records (in order).
 *
 *  ⛔ The carrier also holds IMMEDIATE-fact records (`kind:"immediate-fact"`, written the moment a
 *  named Fact is produced — AC-988's visibility half, task
 *  gap-goal-outcome-disposition-lags-carrier-promotion). They are NOT rounds: they carry only that
 *  one Fact and none of the round envelope's keys (`halted` / `skipped_routines` / `watchdogs` / …).
 *  Counting them as rounds would make "four rounds ran" unreadable, so they are filtered HERE by
 *  their declared `kind` — ⛔ not by the absence of a field, which an older round record could also
 *  lack. */
async function runRounds(root, routines, { maxRounds = 1, roundLogFile, reconcileCarrierDisposition } = {}) {
  const log = roundLogFile ?? path.join(root, "quality-round.jsonl");
  const code = await runResidentQualityGateLoop({
    root,
    intervalMs: 1,
    once: maxRounds === 1,
    maxRounds: maxRounds === 1 ? null : maxRounds,
    roundLogFile: log,
    runId: "force-due-test",
    json: false,
    routines,
    controlStateRel: QUALITY_CONTROL_STATE_REL,
    routineWatchdogMs: 60_000,
    ...(reconcileCarrierDisposition === undefined ? {} : { reconcileCarrierDisposition }),
  });
  assert.equal(code, 0, "the loop must exit 0");
  return fs.readFileSync(log, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l))
    .filter((rec) => rec.kind !== "immediate-fact");
}

const factOf = (rec, name = ROUTINE_NAME) => rec.facts.find((f) => f.name === name);

// ── AC1 正臂 ────────────────────────────────────────────────────────────────────────────────────

test("AC1 正臂 — 生产者 blob 失配 ⇒ 120m 间隔未到也调用例程并重测（恰好 1 次 spawn）", async () => {
  const ws = identityWorkspace("qg-force-due-a-");
  const producer = makeProducer(ws.root);
  // The carrier binds a DIFFERENT 40-hex blob — the superseded producer (production reading
  // 2026-12-15T19:53Z: carrier `bf5238f…`, on-disk producer `a070d64…`).
  writeCarrier(ws.root, carrierDoc(iso(1 * HOUR_MS), { producerBinding: binding("0".repeat(40)) }));
  // The durable 120m window: the last attempt was 60s ago ⇒ the interval alone is NOT due.
  writeDurableWindow(ws.root, { [ROUTINE_NAME]: Date.now() - 60_000 });

  const recs = await runRounds(ws.root, [refreshRoutine(ws.root, producer)]);

  assert.equal(recs.length, 1, "once ⇒ exactly one round record");
  const fact = factOf(recs[0]);
  assert.ok(fact, "⛔ 间隔未到 ≠ 可以静默不调用：强制的例程必须留下 Fact");
  assert.equal(fact.state, "verified");
  assert.equal(fact.value.action, "refreshed");
  assert.equal(fact.value.trigger, "producer-identity", "触发原因是生产者身份，而不是墙钟年龄");
  assert.equal(fact.value.producerIdentity, "mismatch");
  assert.equal(spawnLog(producer.logFile).length, 1, "⛔ 恰好一次 spawn（不是每轮一次）");
  assert.equal(readCarrierSha(ws.root), ws.identitySha, "载体字节已绑定磁盘上的生产者 blob（不是「打算绑定」）");
  assert.deepEqual(recs[0].forceDueRoutines, [ROUTINE_NAME], "轮记录点名强制项");
});

// ── AC1 负臂 ────────────────────────────────────────────────────────────────────────────────────

test("AC1 负臂 — 绑定与磁盘一致 ⇒ 该轮零 spawn 且没有 throughput-ab-refresh 的 Fact", async () => {
  const ws = identityWorkspace("qg-force-due-b-");
  const producer = makeProducer(ws.root);
  writeCarrier(ws.root, carrierDoc(iso(1 * HOUR_MS), { producerBinding: binding(ws.identitySha) }));
  writeDurableWindow(ws.root, { [ROUTINE_NAME]: Date.now() - 60_000 });

  const recs = await runRounds(ws.root, [refreshRoutine(ws.root, producer)]);

  assert.equal(spawnLog(producer.logFile).length, 0, "⛔ 无强制项 + 间隔未到 ⇒ 零 spawn");
  assert.equal(factOf(recs[0]), undefined, "⛔ 间隔未到就不得无端调用（没有 Fact 才是「没跑」）");
  assert.deepEqual(recs[0].forceDueRoutines, [], "判过、无强制项 ⇒ 在场且为空");
});

// ── AC2 时机（不是「跑得快」）───────────────────────────────────────────────────────────────────

test("AC2 时机 — 强制例程在轮的**头部**跑：载体重测完成早于兄弟例程结束 1s 以上", async () => {
  const ws = identityWorkspace("qg-force-due-c-");
  const producer = makeProducer(ws.root);
  writeCarrier(ws.root, carrierDoc(iso(1 * HOUR_MS), { producerBinding: binding("0".repeat(40)) }));
  writeDurableWindow(ws.root, { [ROUTINE_NAME]: Date.now() - 60_000 });

  // A sibling declared BEFORE the refresh routine in the table. Its only job is to burn wall clock:
  // if forced routines ran at their TABLE POSITION, the re-measure would be queued behind it.
  let siblingEndedAt = 0;
  const sibling = {
    name: "sleep-sibling",
    schedule: { kind: "interval", minutes: 0 }, // due every round
    run: async () => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      siblingEndedAt = Date.now();
      return [{ name: "sleep-sibling", value: { sleptMs: 2000 }, state: "verified" }];
    },
  };

  const recs = await runRounds(ws.root, [sibling, refreshRoutine(ws.root, producer)]);

  const fact = factOf(recs[0]);
  assert.ok(fact && fact.value.action === "refreshed", "强制例程真的跑了并重测（⛔ 没跑 ⇒ 下面的时间断言空转）");
  assert.ok(siblingEndedAt > 0, "兄弟例程真的跑完了（⛔ 被跳过 ⇒ 时间断言空转）");
  const carrierMtime = fs.statSync(carrierPath(ws.root)).mtimeMs;
  assert.ok(
    carrierMtime < siblingEndedAt - 1000,
    `载体重测完成于 ${carrierMtime}，必须早于兄弟结束时刻 ${siblingEndedAt} 至少 1s（差值 ${siblingEndedAt - carrierMtime}ms）`,
  );
  assert.equal(spawnLog(producer.logFile).length, 1);
});

// ── AC3 无风暴（每 blob 一次）──────────────────────────────────────────────────────────────────

test("AC3 无风暴 — 每个 blob 只 spawn 一次；第三个 blob 再 spawn 恰好一次（累计 2）", async () => {
  const ws = identityWorkspace("qg-force-due-d-");
  const producer = makeProducer(ws.root);
  writeCarrier(ws.root, carrierDoc(iso(1 * HOUR_MS), { producerBinding: binding("0".repeat(40)) }));
  writeDurableWindow(ws.root, { [ROUTINE_NAME]: Date.now() - 60_000 });

  // Round 1 refreshes; rounds 2-4 have the interval still not due and the binding now matching.
  const first = await runRounds(ws.root, [refreshRoutine(ws.root, producer)], { maxRounds: 4 });
  assert.equal(first.length, 4, "four rounds really ran");
  assert.equal(spawnLog(producer.logFile).length, 1, "⛔ 重测成功后、间隔仍未到的连续 3 轮 ⇒ 零新增 spawn");
  assert.deepEqual(first[0].forceDueRoutines, [ROUTINE_NAME], "第 1 轮由身份失配强制");
  for (const rec of first.slice(1)) {
    assert.deepEqual(rec.forceDueRoutines, [], `round ${rec.round}: 绑定已一致 ⇒ 无强制项`);
    assert.equal(factOf(rec), undefined, `round ${rec.round}: 间隔未到 ⇒ 不调用例程`);
  }

  // A THIRD producer blob (the next commit) is a NEW observation ⇒ exactly one more spawn.
  const thirdSha = rewriteProducerSource(ws.root, "// fixture producer source v3 — a later commit\n");
  assert.notEqual(thirdSha, ws.identitySha, "生产者 blob 确实变了（不是同一个 sha 的重放）");
  const second = await runRounds(ws.root, [refreshRoutine(ws.root, producer)], {
    maxRounds: 2,
    roundLogFile: path.join(ws.root, "quality-round-2.jsonl"),
  });
  assert.equal(spawnLog(producer.logFile).length, 2, "新 blob ⇒ 再 spawn 恰好一次（累计 2）");
  assert.deepEqual(second[0].forceDueRoutines, [ROUTINE_NAME], "新 blob 的第 1 轮被强制");
  assert.equal(factOf(second[0]).value.action, "refreshed");
  assert.equal(readCarrierSha(ws.root), thirdSha, "载体已绑定第三个 blob");
  assert.deepEqual(second[1].forceDueRoutines, [], "同一 blob 的第 2 轮不再触发");
  assert.equal(factOf(second[1]), undefined, "同一 blob 的第 2 轮不调用例程");
  assert.equal(spawnLog(producer.logFile).length, 2, "⛔ 同一个 blob 只 spawn 一次");
});

// ── AC4 可观测（硬规则 3b）─────────────────────────────────────────────────────────────────────

test("AC4 可观测 — forceDueRoutines 在场：无强制项 [] / 有失配 [throughput-ab-refresh]", async () => {
  // ① mismatch round ⇒ the forced name is listed.
  const a = identityWorkspace("qg-force-due-e1-");
  const producerA = makeProducer(a.root);
  writeCarrier(a.root, carrierDoc(iso(1 * HOUR_MS), { producerBinding: binding("0".repeat(40)) }));
  writeDurableWindow(a.root, { [ROUTINE_NAME]: Date.now() - 60_000 });
  const [recA] = await runRounds(a.root, [refreshRoutine(a.root, producerA)]);
  assert.ok(Object.prototype.hasOwnProperty.call(recA, "forceDueRoutines"), "⛔ 字段缺席只可能是本实现之前写下的旧记录");
  assert.deepEqual(recA.forceDueRoutines, [ROUTINE_NAME]);
  assert.deepEqual(recA.forceDueUnevaluated, [], "身份读得到 ⇒ 没有未评估项");

  // ② matching round ⇒ the field is PRESENT and EMPTY (⛔ not absent).
  const b = identityWorkspace("qg-force-due-e2-");
  const producerB = makeProducer(b.root);
  writeCarrier(b.root, carrierDoc(iso(1 * HOUR_MS), { producerBinding: binding(b.identitySha) }));
  writeDurableWindow(b.root, { [ROUTINE_NAME]: Date.now() - 60_000 });
  const [recB] = await runRounds(b.root, [refreshRoutine(b.root, producerB)]);
  assert.ok(Object.prototype.hasOwnProperty.call(recB, "forceDueRoutines"), "无强制项的轮也必须带该字段");
  assert.deepEqual(recB.forceDueRoutines, []);
  assert.deepEqual(recB.forceDueUnevaluated, []);

  // ③ a predicate that CANNOT read its input is its OWN state — never the empty list (硬规则 3b).
  const c = identityWorkspace("qg-force-due-e3-");
  writeDurableWindow(c.root, { "blind-force-due": Date.now() - 60_000 }); // interval not due
  const blind = {
    name: "blind-force-due",
    schedule: { kind: "interval", minutes: 120 },
    run: async () => { throw new Error("must not be invoked: the predicate could not judge"); },
    forceDue: () => ({ forced: false, evaluated: false, reason: "carrier unreadable" }),
  };
  const [recC] = await runRounds(c.root, [blind]);
  assert.deepEqual(recC.forceDueRoutines, [], "判不了 ⛔ 不得读作「需要重测」");
  assert.deepEqual(recC.forceDueUnevaluated, ["blind-force-due"], "「判不了」是独立读数，与「无强制项」不同形");
  assert.equal(factOf(recC, "blind-force-due"), undefined, "⛔ 判不了 ⇒ 回落到间隔（不调用）");

  // ④ the predicate is not a restated constant: a missing carrier is `evaluated:false`, a mismatching
  //    one forces — same reader, same comparison as the round body (⛔ no second implementation).
  const empty = tmp("qg-force-due-e4-");
  const noCarrier = evaluateThroughputAbForceDue(empty);
  assert.equal(noCarrier.evaluated, false);
  assert.equal(noCarrier.trigger, null, "没有载体 ⇒ 没有可强制的状态变更（⛔ 不是「判过、无强制项」同形）");
  const forced = evaluateThroughputAbForceDue(a.root);
  assert.equal(forced.evaluated, true);
  assert.equal(forced.trigger, null, "提升后的载体绑定当前生产者 ⇒ 状态变更消失（判据能取假）");

  // …and the round record's field is emitted by `computeRoundRecord` unconditionally, so a record
  // written by the loop can never be missing it (source pin, 硬规则 2: the field is in the record
  // builder, not in a comment).
  const src = fs.readFileSync(MODULE_PATH, "utf8");
  assert.match(src, /forceDueRoutines: \[\.\.\.forceDueRoutines\]/, "record builder emits the field");
  assert.match(src, /forceDueUnevaluated: \[\.\.\.forceDueUnevaluated\]/, "record builder emits the un-evaluated state");
});
// ── AC(2) 逐轮对账：便宜、且不新增写者 ──────────────────────────────────────────────────────────
//
// tasks/gap-goal-outcome-disposition-tied-to-routine-cadence AC2：处置记录从「例程的返回值」改成
// 「轮装配处的一次对账」之后，**对账本身**不许让机制变贵或变宽：⛔ 不 spawn producer、⛔ 不写载体。
// 本臂把这两条做成读数，而不是靠读代码相信：
//   • 生产者 fixture 记录每一次 spawn ⇒ 对账那一轮必须是 **0 次**（例程本身也因间隔未到没被调用，
//     所以任何 spawn 都只可能来自对账）；
//   • 载体的**字节**与 **mtimeNs** 在对账前后逐字相同 ⇒ 对账是纯读；
//   • 同时它真的产出了处置（否则「零 spawn、零写入」在一个空转的臂上也成立 —— 硬规则 2 的另一半）。

test("AC(2) 逐轮对账：零 producer spawn、载体字节与 mtimeNs 不变，产物与例程同一个 builder", async () => {
  const ws = identityWorkspace("qg-reconcile-cheap-");
  const producer = makeProducer(ws.root);
  const windowEnd = iso(10 * 60_000);
  // 已评估的 goal 级结论；`notMet: []` 与 fixture 里空的 goal 集合匹配 ⇒ ⑤d 不强制调用例程
  // （否则例程会自己发出这条处置，「对账零 spawn」就不再是被测对象）。
  writeCarrier(ws.root, carrierDoc(windowEnd, {
    producerBinding: binding(ws.identitySha),
    goalOutcome: { evaluated: true, goal: "GOAL-918", verdict: "not-achieved", notMet: [], guardrailViolations: [], contradictedAchieved: [] },
  }));
  writeDurableWindow(ws.root, { [ROUTINE_NAME]: Date.now() - 60_000 });

  // 对账前的载体读数：字节 + 纳秒 mtime（毫秒级在快机器上可能相同 ⇒ 用 mtimeNs 才能取假）。
  const beforeBytes = fs.readFileSync(carrierPath(ws.root));
  const beforeMtimeNs = fs.statSync(carrierPath(ws.root), { bigint: true }).mtimeNs;

  const recs = await runRounds(ws.root, [refreshRoutine(ws.root, producer)], { reconcileCarrierDisposition: true });
  assert.equal(recs.length, 1, "once ⇒ 恰好一条轮记录");

  // ① 便宜：零 spawn（这一轮例程没被调用，所以任何 spawn 都来自对账）。
  assert.equal(spawnLog(producer.logFile).length, 0, "对账 ⛔ 不 spawn producer");
  assert.equal(factOf(recs[0]), undefined, "例程这一轮也没被调用（间隔未到）—— 上面那条因此只可能归因于对账");

  // ② 不写载体：字节与 mtimeNs 逐字不变（例程仍是载体的唯一写者）。
  assert.deepEqual(fs.readFileSync(carrierPath(ws.root)), beforeBytes, "载体字节对账前后必须逐字相同");
  assert.equal(
    fs.statSync(carrierPath(ws.root), { bigint: true }).mtimeNs,
    beforeMtimeNs,
    "载体 mtimeNs 对账前后必须相同（⛔ 连一次 rewrite 都没有）",
  );

  // ③ 它真的干了活：轮记录点名本次对账，且处置是一条 `recorded`、逐字取自这份载体。
  assert.deepEqual(recs[0].carrierDispositionReconcile, {
    evaluated: true,
    emitted: true,
    reason: "carrier-newer",
    carrierWindowEnd: windowEnd,
    lastDispositionWindowEnd: null,
    lastDispositionTs: null,
  }, "末条 disposition 不存在（这份 fixture 没有历史行）⇒ 现在就要处置，且读数点名这一点");
  const emitted = (recs[0].facts ?? []).find((f) => f.name === GOAL_OUTCOME_DISPOSITION_FACT);
  assert.ok(emitted, "轮记录带对账产出的处置");
  assert.equal(emitted.value.disposition, "recorded");
  assert.equal(emitted.value.goal, "GOAL-918");
  assert.equal(emitted.value.verdict, "not-achieved", "verdict 逐字取自载体");
  assert.equal(emitted.value.carrierWindowEnd, windowEnd);

  // ④ 同一个 builder（⛔ 第二份处置词表）：对同一份载体、同一个 reader 造出来的就是同一个 value。
  assert.deepEqual(
    emitted.value,
    buildGoalOutcomeDispositionFact(ws.root, readThroughputAbCarrier(ws.root)).value,
    "对账复用例程的 readThroughputAbCarrier + buildGoalOutcomeDispositionFact",
  );

  // ⑤ 两条载体路径并存：轮到末仍写一条完整轮记录，且即时记录点名的是**对账器**（⛔ 不冒称例程跑过）。
  const rows = fs.readFileSync(path.join(ws.root, "quality-round.jsonl"), "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
  const immediate = rows.filter((r) => r.kind === "immediate-fact");
  assert.equal(immediate.length, 1, "恰好一条即时记录");
  assert.equal(immediate[0].routine, CARRIER_DISPOSITION_RECONCILE_PRODUCER, "即时记录点名对账器，⛔ 不冒称 throughput-ab-refresh");
  assert.deepEqual(immediate[0].facts.map((f) => f.name), [GOAL_OUTCOME_DISPOSITION_FACT], "只落点名的 Fact");
});
