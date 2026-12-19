// @test-group engine
// plugin/test/ac978-throughput-round-immediate-visibility.test.mjs — tasks/
// gap-ac978-throughput-round-fact-round-end-only-visibility
//
// THE DEFECT THIS FILE PINS (production reading 2026-12-19T11:32:27Z, main checkout):
// one `throughput-ab-refresh` invocation hands the driver TWO Facts —
// `[roundFact, buildGoalOutcomeDispositionFact(...)]` (`throughput-ab-refresh-routine.ts:1797`) — and the
// driver flushed only ONE of them immediately (`IMMEDIATE_CARRIER_FACTS` =
// `[goal-outcome-disposition]`), leaving the other to the ROUND record, which is appended only after the
// whole round finishes. So on the same instant the carrier already held a 11:10:59.474Z window and the
// routine had already returned at 11:11:44.536Z, while AC-978's criterion — which reads
// `facts[].name === "throughput-ab-refresh"` — still reported "1676min ago, beyond 2x its declared
// 120min interval". The mechanism produced; the criterion could not see it. And a round that dies
// mid-flight (`stopped_mid_round`) leaves that Fact missing FOREVER — which is exactly the argument
// the immediate-flush block comment already made for the disposition Fact (硬规则 5b: the fix landed on
// the reported instance only, the sibling stayed dark).
//
// ── THE ARMS ────────────────────────────────────────────────────────────────────────────────────
//   (1) 正臂 — one round of the REAL `runResidentQualityGateLoop` over a table of
//       [a routine that returns the `throughput-ab-refresh` Fact, a probe]. The probe runs AFTER the
//       producer and, at that instant, (i) reads `<root>/.quay/quality-round.jsonl` and (ii) executes
//       AC-978's criterion VERBATIM (decoded from the tracked `goals/AC-978-*.md`, ⛔ not re-typed
//       here). The round record for this round does not exist yet — and the carrier must already carry
//       `kind:"immediate-fact"` ∧ `routine:"throughput-ab-refresh"` ∧ `facts[].name` =
//       `"throughput-ab-refresh"`, and the criterion must exit 0.
//   (2) 取假臂 — the SAME fixture with `immediateCarrierFacts: [GOAL_OUTCOME_DISPOSITION_FACT]`
//       (≡ the pre-fix production set): at the same instant there is NO immediate record and the
//       criterion exits 1; once the round record is appended the same Fact IS there ⇒ exit 0. That is
//       what makes arm (1) a measurement of VISIBILITY rather than of a criterion that is always true.
//
// ⛔ NOT here, by design: the production carrier (`.quay/quality-round.jsonl` of the main checkout).
//    That reading can only be produced by the production quality driver AFTER it reloads this code, so
//    it is the task's `（待外部）` AC4 — a unit test must not manufacture it.
//
// Run: node --no-warnings --experimental-strip-types --test plugin/test/ac978-throughput-round-immediate-visibility.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { parse as parseYaml } from "yaml";
import {
  IMMEDIATE_CARRIER_FACTS,
  IMMEDIATE_FACT_RECORD_KIND,
  QUALITY_CONTROL_STATE_REL,
  runResidentQualityGateLoop,
} from "../scripts/quality-gate-driver.ts";
import {
  GOAL_OUTCOME_DISPOSITION_FACT,
  ROUTINE_NAME,
} from "../scripts/throughput-ab-refresh-routine.ts";
import { repoRoot } from "./helpers/goal-driver-harness.mjs";

// The carrier-array + after() pairing that plugin/scripts/tmp-leak-pairing-check.ts requires.
const CREATED_TEMP_DIRS = [];
after(() => {
  for (const dir of CREATED_TEMP_DIRS) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* best-effort: a leftover temp dir must not fail the arm */
    }
  }
});

function tmpRoot(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  CREATED_TEMP_DIRS.push(dir);
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  return dir;
}

const roundLogFile = (root) => path.join(root, ".quay", "quality-round.jsonl");

/** The carrier as production actually has it: a PREVIOUS round already ended and left a
 *  `throughput-ab-refresh` Fact that is now far outside the criterion's own `2 × intervalMinutes`
 *  window. ⛔ Without it the in-flight arm would be judged against a MISSING file and the criterion
 *  would CRASH (ENOENT) instead of JUDGING FALSE — a crash and a refusal are different states, and the
 *  reading this task is about is the refusal ("1676min ago, beyond 2x its declared 120min interval"). */
function seedStaleRound(root, { ageMinutes = 30 * 60 } = {}) {
  const ts = new Date(Date.now() - ageMinutes * 60_000).toISOString();
  const rec = {
    round: 0,
    run_id: "ac978-seed",
    pid: process.pid,
    ts,
    halted: false,
    facts: [
      {
        name: ROUTINE_NAME,
        value: { mode: "throughput-ab-refresh-round", action: "current", intervalMinutes: 120, producerIdentity: "seed" },
        state: "verified",
      },
    ],
    stopped_mid_round: false,
    skipped_routines: [],
    forceDueRoutines: [],
    forceDueUnevaluated: [],
    watchdogs: [],
    watchdogMs: null,
  };
  fs.writeFileSync(roundLogFile(root), `${JSON.stringify(rec)}\n`, "utf8");
  return { ts, ageMinutes };
}

function readLog(root) {
  const file = roundLogFile(root);
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l));
}

/** AC-978's criterion TEXT, decoded from the tracked `goals/AC-978-*.md` frontmatter (`yaml` resolves
 *  the double-quoted folded line). ⛔ No second copy of the criterion lives in this file: the whole
 *  point of both arms is "run THE criterion", and a copy would drift from the goal store silently. */
function ac978Criterion() {
  const dir = path.join(repoRoot, "goals");
  const file = fs.readdirSync(dir).find((n) => n.startsWith("AC-978-"));
  assert.ok(file, `tracked AC-978 goal file must exist under ${dir}`);
  const text = fs.readFileSync(path.join(dir, file), "utf8");
  const fm = text.match(/^---\n([\s\S]*?)\n---/);
  assert.ok(fm, "AC-978 goal file must carry YAML frontmatter");
  const criterion = parseYaml(fm[1]).criterion;
  assert.equal(typeof criterion, "string", "AC-978 must carry a runnable criterion string");
  assert.ok(
    criterion.includes("throughput-ab-refresh"),
    "the decoded criterion is the one this task is about",
  );
  return criterion;
}

function runCriterion(root, criterion) {
  const r = spawnSync("/bin/sh", ["-c", criterion], { cwd: root, encoding: "utf8" });
  return { status: r.status, stdout: String(r.stdout ?? ""), stderr: String(r.stderr ?? "") };
}

/** The producer side: a routine that stands in for `throughput-ab-refresh` and hands back the Fact the
 *  AC-978 criterion reads, in the SHAPE the real routine produces it (`value.mode` /
 *  `value.intervalMinutes` / `value.action` are the three fields the criterion parses). */
function producerRoutine() {
  return {
    name: ROUTINE_NAME,
    schedule: { kind: "interval", minutes: 0 }, // due every round
    run: async () => [
      {
        name: ROUTINE_NAME,
        value: {
          mode: "throughput-ab-refresh-round",
          action: "refreshed",
          intervalMinutes: 120,
          producerIdentity: "fixture-producer",
          carrierWindowEnd: new Date(Date.now() - 60_000).toISOString(),
        },
        state: "verified",
      },
    ],
  };
}

/** The probe: it sits AFTER the producer in the table, so it observes the round while the round record
 *  has not been written yet (that is the window the fix must close), and runs AC-978's criterion then. */
function probeRoutine(root, criterion) {
  const observed = { immediate: [], rounds: [], criterionExit: null, criterionStdout: "", criterionStderr: "" };
  const routine = {
    name: "ac978-in-flight-probe",
    schedule: { kind: "interval", minutes: 0 },
    run: async () => {
      const lines = readLog(root);
      observed.immediate = lines.filter((r) => r.kind === IMMEDIATE_FACT_RECORD_KIND);
      // ⛔ "not an immediate record" is not the same predicate as "a round record" in general; here the
      // loop writes nothing else into this carrier, and the complement is read off the DECLARED kind
      // (⛔ never off a missing field, which an older record could also lack).
      observed.rounds = lines.filter((r) => r.kind !== IMMEDIATE_FACT_RECORD_KIND);
      const run = runCriterion(root, criterion);
      observed.criterionExit = run.status;
      observed.criterionStdout = run.stdout;
      observed.criterionStderr = run.stderr;
      return [
        {
          name: "ac978-in-flight-probe",
          value: {
            immediateRecords: observed.immediate.length,
            roundRecords: observed.rounds.length,
            criterionExit: run.status,
          },
          state: "verified",
        },
      ];
    },
  };
  return { routine, observed };
}

/** One round of the REAL loop over [the producer, the probe]; `immediateCarrierFacts` is passed through
 *  as the seam the pre-fix arm needs (absent ⇒ the production default set). */
async function runInFlightRound(root, { immediateCarrierFacts } = {}) {
  const criterion = ac978Criterion();
  const probe = probeRoutine(root, criterion);
  const code = await runResidentQualityGateLoop({
    root,
    intervalMs: 1,
    once: true,
    maxRounds: null,
    roundLogFile: roundLogFile(root),
    runId: "ac978-in-flight-window",
    json: false,
    routines: [producerRoutine(), probe.routine],
    controlStateRel: QUALITY_CONTROL_STATE_REL,
    routineWatchdogMs: 60_000,
    ...(immediateCarrierFacts === undefined ? {} : { immediateCarrierFacts }),
  });
  assert.equal(code, 0, "常驻循环跑一轮应正常退出");
  return { probe: probe.observed, criterion };
}

// ── (1) 正臂 ────────────────────────────────────────────────────────────────────────────────────

test("正臂：在飞窗口内 throughput-ab-refresh 的 Fact 已在载体上 ⇒ AC-978 判据此刻 exit 0", async () => {
  // The production default set must carry the name, bound to the routine's OWN export (⛔ a literal
  // copy that would drift if the routine is renamed).
  assert.ok(
    IMMEDIATE_CARRIER_FACTS.includes(ROUTINE_NAME),
    "生产默认集合必须点名 throughput-ab-refresh（否则判据读的那条 Fact 又只能等轮末）",
  );

  const root = tmpRoot("quay-ac978-inflight-positive-");
  const seeded = seedStaleRound(root);
  const criterion = ac978Criterion();
  const before = runCriterion(root, criterion);
  assert.equal(before.status, 1, "预置的旧 Fact 已过 2×interval ⇒ 判据在本轮开跑前为假（这就是要消灭的读数）");

  const { probe } = await runInFlightRound(root);

  // The structural fact the arm turns on: the host round has NOT written its record yet — the only
  // round record on the carrier is the seeded one.
  assert.equal(probe.rounds.length, 1, "探针跑在宿主轮内 ⇒ 载体上仍只有预置的那条旧轮记录（本轮轮记录尚不存在）");
  assert.equal(probe.rounds[0].ts, seeded.ts, "那一条就是预置的旧记录（⛔ 不是本轮刚写的）");

  // ...and the Fact is already readable, as an immediate record.
  assert.equal(probe.immediate.length, 1, "例程一交出该 Fact ⇒ 立刻落一行（⛔ 不等整轮结束）");
  const rec = probe.immediate[0];
  assert.equal(rec.kind, "immediate-fact", "记录自带 kind（与轮记录不同形）");
  assert.equal(rec.routine, ROUTINE_NAME, "记录点名产出它的例程");
  const fact = rec.facts.find((f) => f.name === ROUTINE_NAME);
  assert.ok(fact, "载体上已有 name==='throughput-ab-refresh' 的 Fact（AC-978 判据读的就是它）");
  assert.equal(fact.value.mode, "throughput-ab-refresh-round", "mode 是判据识别的那个枚举值");

  // The criterion itself, verbatim, over this carrier, WHILE the round is still in flight.
  assert.equal(
    probe.criterionExit,
    0,
    `在飞窗口内 AC-978 判据必须 exit 0（实际 ${probe.criterionExit}：${probe.criterionStderr}）`,
  );
  const printed = JSON.parse(probe.criterionStdout.trim());
  assert.ok(Number.isFinite(printed.ageMinutes), "判据打印了 ageMinutes");
  assert.ok(
    printed.ageMinutes <= printed.intervalMinutes * 2,
    "ageMinutes 落在判据自己的容差内（容差未被本任务改动）",
  );

  // The readability of the arm lives in the log (the task body quotes these two lines).
  console.log(`AC1 immediate row: ${JSON.stringify(rec)}`);
  console.log(`AC1 criterion: ${probe.criterionStdout.trim()}`);

  // 轮末那条完整轮记录仍照写，且它同样带这条 Fact（两条路径并存，⛔ 不是替换关系）。
  const afterRound = readLog(root);
  assert.equal(
    afterRound.filter((r) => r.kind !== IMMEDIATE_FACT_RECORD_KIND).length,
    2,
    "轮末照写一条轮记录（预置那条 + 本轮这条）",
  );
  assert.equal(runCriterion(root, criterion).status, 0, "轮末再跑同一判据仍 exit 0");
});

// ── (2) 取假臂 ──────────────────────────────────────────────────────────────────────────────────

test("取假臂：修前集合不含该名字 ⇒ 同窗口不可见、判据 exit 1，轮末才有 ⇒ 证明修的是可见性", async () => {
  // The negative arm must be the PRE-FIX production set, and it must not contain the name — otherwise
  // the arm would silently measure nothing (硬规则 3b: an arm that cannot go red is not a control).
  const preFixSet = [GOAL_OUTCOME_DISPOSITION_FACT];
  assert.equal(
    preFixSet.includes(ROUTINE_NAME),
    false,
    "取假臂点名集合必须不超过修前实现（否则它测的是修后行为）",
  );

  const root = tmpRoot("quay-ac978-inflight-negative-");
  const seeded = seedStaleRound(root);
  const { probe, criterion } = await runInFlightRound(root, { immediateCarrierFacts: preFixSet });

  assert.equal(probe.rounds.length, 1, "轮同样还没写记录（载体上仍只有预置的旧轮记录，与正臂同一个窗口）");
  assert.equal(probe.rounds[0].ts, seeded.ts, "那一条就是预置的旧记录");
  assert.equal(
    probe.immediate.length,
    0,
    "集合里没有该名字 ⇒ 载体上没有任何即时记录（修前的可见性，逐字复现）",
  );
  assert.equal(
    probe.criterionExit,
    1,
    `在飞窗口内判据必须为假 —— 否则正臂测的不是「即时落盘」（实际 ${probe.criterionExit}：${probe.criterionStderr}）`,
  );
  // The refusal must be the JUDGED one (the production symptom: the stale Fact is read because the
  // fresh one is invisible), ⛔ not a crash on a missing carrier — those are different states and only
  // the former is the reading this task is about.
  assert.match(
    probe.criterionStderr,
    /beyond 2x its declared 120min interval/,
    `判据给出的拒因正是本任务要消灭的那个形态（实际：${probe.criterionStderr.trim()}）`,
  );

  // 轮记录追加后同一条 Fact 存在 ⇒ 生产者从来都在产出，缺的只是可见性。
  const afterRound = readLog(root);
  const roundRecords = afterRound.filter((r) => r.kind !== IMMEDIATE_FACT_RECORD_KIND);
  assert.equal(roundRecords.length, 2, "轮末照写一条轮记录（预置那条 + 本轮这条）");
  const freshRound = roundRecords[roundRecords.length - 1];
  assert.notEqual(freshRound.ts, seeded.ts, "最后一条是本轮刚写完的轮记录");
  assert.ok(
    freshRound.facts.some((f) => f.name === ROUTINE_NAME),
    "轮末那条轮记录里确实有这条 Fact（⛔ 不是没产出）",
  );
  const afterRun = runCriterion(root, criterion);
  console.log(`AC2 in-flight immediate records: ${probe.immediate.length}, criterion exit: ${probe.criterionExit}`);
  console.log(`AC2 in-flight rejection: ${probe.criterionStderr.trim()}`);
  console.log(`AC2 round-end criterion: exit ${afterRun.status} ${afterRun.stdout.trim()}`);
  assert.equal(afterRun.status, 0, "轮末再跑同一判据 ⇒ exit 0（读数只是晚到）");
});
