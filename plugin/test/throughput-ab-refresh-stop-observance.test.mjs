// @test-group engine
// plugin/test/throughput-ab-refresh-stop-observance.test.mjs
//   — tasks/gap-meta-buildthroughputabrefreshroutine
//
// What this file judges: the quality driver's stop grace ABANDONS a round that does not settle within
// `graceMs` and records that "any write it still performs after this point may land on disk". The
// throughput-ab-refresh round used to ignore `ctx.signal` entirely, so a round abandoned while the
// ~35s producer was in flight could still `rename(2)` a fresh measurement onto `.quay/throughput-ab.json`
// — publishing a carrier whose `goal-outcome-disposition` Fact is never recorded (the round that would
// have carried it was already closed) ⇒ a live carrier no completed round describes (AC-988).
//
// The arms:
//   (S1) the signal aborts WHILE the producer is in flight ⇒ the round answers
//        `not-evaluated: stopped-mid-round` (shared token, `reason` STARTS with it so the driver's
//        mechanical `startsWith` detection sees it), `.quay/throughput-ab.json` is BYTE-IDENTICAL,
//        no staging artifact is written, and nothing reads as `refreshed`;
//   (S2) the stop arrived BEFORE the round began ⇒ zero spawn, carrier untouched, and a following
//        round on the same root still refreshes (the head stop spent NOTHING of the attempt window);
//   (S3) a stop AFTER the producer ran is not a refunded round — the durable attempt window was
//        advanced, so the next round is `not-due` with zero extra spawn;
//   (S4) NEGATIVE CONTROL: the same fixture with a signal that is never aborted refreshes normally —
//        the check fires on `aborted`, ⛔ not on "a signal object was handed over";
//   (S5) the production wiring: `throughputAbRefreshRoutineFromConfig(...).run({ signal })` passes the
//        loop's `ctx.signal` into the round (the defect lives in that wiring too — a round-level fix
//        alone leaves the resident driver blind) and still emits the disposition Fact;
//   (S6) the same routine invocation with NO signal refreshes — `undefined` ⇒ behaviour byte-identical
//        to before this mechanism (the driver only hands a signal over when stop cooperation is on).
//
// ⛔ NOT here: the production carrier. Every arm runs in a throwaway temp root.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  CARRIER_REL,
  CARRIER_SCHEMA,
  ROUTINE_NAME,
  STAGING_REL,
  runThroughputAbRefreshRound,
  throughputAbRefreshRoutineFromConfig,
} from "../scripts/throughput-ab-refresh-routine.ts";
import { STOPPED_MID_ROUND } from "../scripts/driver-runtime.ts";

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
const stagingPath = (root) => path.join(root, STAGING_REL);

/** A carrier as the producer writes it — only the fields this routine reads need to be real. */
function carrierDoc(windowEnd, extra = {}) {
  return {
    schema: CARRIER_SCHEMA,
    version: 1,
    evaluated: true,
    reason: null,
    candidate: { windowEnd, landedTasks: 64, acceptedLandedTasksPerHour: 1.879, windowStart: "2026-12-10T23:00:00.000Z" },
    baseline: { acceptedLandedTasksPerHour: 0.5, windowEnd: "2026-12-10T23:00:00.000Z" },
    bootstrap: { ciLow: 0.906 },
    ...extra,
  };
}

function writeCarrier(root, doc) {
  fs.mkdirSync(path.dirname(carrierPath(root)), { recursive: true });
  fs.writeFileSync(carrierPath(root), `${JSON.stringify(doc, null, 2)}\n`, "utf8");
}

/** A producer fixture: logs its argv to `logFile`, burns `sleepMs`, then prints `doc` and exits 0.
 *  `sleepMs` is what makes "the stop arrives while it is in flight" deterministic — the producer
 *  cannot finish before the abort timer fires, however slow the machine is. */
function fakeProducer(dir, { doc, sleepMs = 0, logFile }) {
  const file = path.join(dir, `fake-producer-${Math.random().toString(36).slice(2)}.cjs`);
  const body = [
    `const fs = require("node:fs");`,
    `fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(process.argv.slice(2)) + "\\n");`,
    sleepMs > 0 ? `Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${sleepMs});` : ``,
    `process.stdout.write(${JSON.stringify(JSON.stringify(doc))}, () => process.exit(0));`,
  ].filter((l) => l !== "").join("\n");
  fs.writeFileSync(file, `${body}\n`, "utf8");
  return file;
}

const spawnLog = (logFile) => (fs.existsSync(logFile)
  ? fs.readFileSync(logFile, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l))
  : []);

/** A throwaway workspace: a 10h-old carrier (⇒ age > the 6h default threshold ⇒ a spawn is due) and
 *  a producer that sleeps before answering with a strictly later measurement. */
function dueWorkspace(prefix, { sleepMs = 1_200 } = {}) {
  const root = tmp(prefix);
  const logFile = path.join(root, "spawn.log");
  const before = carrierDoc(iso(10 * HOUR_MS));
  writeCarrier(root, before);
  const script = fakeProducer(root, { doc: carrierDoc(iso(60_000)), sleepMs, logFile });
  return { root, logFile, script, before };
}

/** Abort `signal` `ms` after this call — used to stop the round WHILE the producer is in flight. */
function abortAfter(ac, ms) {
  const t = setTimeout(() => ac.abort(), ms);
  return () => clearTimeout(t);
}

function assertStoppedFact(fact) {
  assert.equal(fact.name, ROUTINE_NAME);
  assert.equal(fact.state, "not-evaluated", "⛔ 半轮绝不记 verified");
  assert.equal(fact.value.action, "stopped-mid-round", "action 与 refreshed/failed 不同形");
  assert.equal(fact.value.outcome, "unknown", "typed Fact outcome: the outcome could not be determined");
  assert.ok(
    fact.reason.startsWith(STOPPED_MID_ROUND),
    `driver 按共享取词 startsWith 识别（reason 以 ${STOPPED_MID_ROUND} 开头），实得：${fact.reason}`,
  );
  assert.match(fact.reason, /stopped-mid-round/);
  assert.equal(fact.value.afterWindowEnd, null, "⛔ 没有 refreshed 读数");
}

// ── S1: abort mid-flight ⇒ stopped, carrier byte-identical, no staging, no promotion ─────────────
test("S1 — stop while the producer is in flight: `not-evaluated: stopped-mid-round`, carrier BYTE-IDENTICAL, no staging", async () => {
  const { root, logFile, script, before } = dueWorkspace("ab-stop-inflight-");
  const beforeBytes = fs.readFileSync(carrierPath(root), "utf8");
  const ac = new AbortController();
  const cancel = abortAfter(ac, 100);

  let fact;
  try {
    fact = await runThroughputAbRefreshRound({
      root,
      producerArgv: [process.execPath, script],
      timeoutMs: 30_000,
      signal: ac.signal,
    });
  } finally {
    cancel();
  }

  assertStoppedFact(fact);
  assert.equal(spawnLog(logFile).length, 1, "生产者确实跑了（停机到达时它在飞）");
  assert.equal(fs.readFileSync(carrierPath(root), "utf8"), beforeBytes, "⛔ 被停机打断的轮绝不 rename 到载体上");
  assert.equal(fs.existsSync(stagingPath(root)), false, "⛔ 停机后连 staging 产物都不写");
  const onDisk = JSON.parse(fs.readFileSync(carrierPath(root), "utf8"));
  assert.equal(onDisk.candidate.windowEnd, before.candidate.windowEnd, "载体仍是旧测量");
});

// ── S2: stop before the round ⇒ zero spawn, nothing spent, next round still refreshes ───────────
test("S2 — stop before the round: ZERO spawn, carrier untouched, and the attempt window is NOT spent", async () => {
  const { root, logFile, script, before } = dueWorkspace("ab-stop-head-");
  const beforeBytes = fs.readFileSync(carrierPath(root), "utf8");
  const ac = new AbortController();
  ac.abort();

  const stoppedFact = await runThroughputAbRefreshRound({
    root,
    producerArgv: [process.execPath, script],
    timeoutMs: 30_000,
    signal: ac.signal,
  });

  assertStoppedFact(stoppedFact);
  assert.equal(spawnLog(logFile).length, 0, "⛔ 停机已在 ⇒ 零 spawn");
  assert.equal(fs.readFileSync(carrierPath(root), "utf8"), beforeBytes);
  assert.equal(fs.existsSync(stagingPath(root)), false);

  // The stopped round attempted nothing ⇒ it must NOT have advanced the durable window: a fresh
  // round (no stop) still re-measures in the SAME interval.
  const second = await runThroughputAbRefreshRound({
    root,
    producerArgv: [process.execPath, script],
    timeoutMs: 30_000,
  });
  assert.equal(second.value.action, "refreshed", "停机没花掉尝试窗口 ⇒ 下一轮照常重测");
  assert.equal(spawnLog(logFile).length, 1);
  assert.notEqual(JSON.parse(fs.readFileSync(carrierPath(root), "utf8")).candidate.windowEnd, before.candidate.windowEnd);
});

// ── S3: a stop after the producer ran is NOT a refunded round ──────────────────────────────────
test("S3 — stop after the producer ran: the durable attempt window IS advanced (next round `not-due`, zero extra spawn)", async () => {
  const { root, logFile, script } = dueWorkspace("ab-stop-spent-");
  const ac = new AbortController();
  const cancel = abortAfter(ac, 100);

  let stoppedFact;
  try {
    stoppedFact = await runThroughputAbRefreshRound({
      root,
      producerArgv: [process.execPath, script],
      timeoutMs: 30_000,
      signal: ac.signal,
    });
  } finally {
    cancel();
  }
  assertStoppedFact(stoppedFact);
  assert.equal(spawnLog(logFile).length, 1);

  const second = await runThroughputAbRefreshRound({
    root,
    producerArgv: [process.execPath, script],
    timeoutMs: 30_000,
  });
  assert.equal(second.value.action, "not-due", "一次真实发生的尝试仍然花掉了窗口（停机不是退款）");
  assert.equal(second.value.outcome, "not-due");
  assert.equal(spawnLog(logFile).length, 1, "⛔ 间隔内不再 spawn");
});

// ── S4: NEGATIVE CONTROL — a signal that never aborts changes nothing ──────────────────────────
test("S4 — negative control: a signal that is never aborted refreshes normally (the check is on `aborted`, not on `signal`)", async () => {
  const { root, logFile, script } = dueWorkspace("ab-stop-control-", { sleepMs: 0 });
  const ac = new AbortController();

  const fact = await runThroughputAbRefreshRound({
    root,
    producerArgv: [process.execPath, script],
    timeoutMs: 30_000,
    signal: ac.signal,
  });

  assert.equal(fact.state, "verified");
  assert.equal(fact.value.action, "refreshed", "未停机的轮逐字与从前相同");
  assert.equal(spawnLog(logFile).length, 1);
  assert.equal(fs.existsSync(stagingPath(root)), false, "成功 promote ⇒ staging 已被 rename 掉");
});

// ── S5: the production wiring — ctx.signal reaches the round ───────────────────────────────────
test("S5 — the assembled routine observes `ctx.signal`: stopped mid-flight, carrier byte-identical, disposition Fact still present", async () => {
  const { root, script, before } = dueWorkspace("ab-stop-ctx-");
  const beforeBytes = fs.readFileSync(carrierPath(root), "utf8");
  const assembled = throughputAbRefreshRoutineFromConfig(root, {
    producerArgv: [process.execPath, script],
    timeoutMs: 30_000,
  });
  assert.ok(assembled.routine, "载体存在 ⇒ DEFAULT-ON 装配");
  assert.equal(assembled.routine.name, ROUTINE_NAME);

  const ac = new AbortController();
  const cancel = abortAfter(ac, 100);
  let facts;
  try {
    facts = await assembled.routine.run({ halted: false, signal: ac.signal });
  } finally {
    cancel();
  }

  assertStoppedFact(facts[0]);
  assert.equal(facts.length, 2, "停机的轮仍然交出 disposition 读数（AC-988 记录的载体读数）");
  assert.equal(facts[1].name, "goal-outcome-disposition");
  assert.equal(fs.readFileSync(carrierPath(root), "utf8"), beforeBytes, "⛔ 生产接线路径同样不 promote");
  assert.equal(JSON.parse(fs.readFileSync(carrierPath(root), "utf8")).candidate.windowEnd, before.candidate.windowEnd);
});

// ── S6: no signal ⇒ byte-identical to the pre-mechanism behaviour ──────────────────────────────
test("S6 — the assembled routine with NO signal refreshes (undefined ⇒ behaviour byte-identical to before)", async () => {
  const { root, logFile, script } = dueWorkspace("ab-stop-nosig-", { sleepMs: 0 });
  const assembled = throughputAbRefreshRoutineFromConfig(root, {
    producerArgv: [process.execPath, script],
    timeoutMs: 30_000,
  });
  assert.ok(assembled.routine);

  const facts = await assembled.routine.run({ halted: false });

  assert.equal(facts.length, 2);
  assert.equal(facts[0].state, "verified");
  assert.equal(facts[0].value.action, "refreshed");
  assert.equal(spawnLog(logFile).length, 1);
});
