// @test-group engine
// plugin/test/ac979-carrier-measurement-witness.test.mjs — tasks/gap-ac979-carrier-measurement-witness
// (GOAL-918 / AC-979).
//
// What this file judges: "the carrier is YOUNG" is not "the carrier is a MEASUREMENT".
//
// The refresh routine's incumbent gates read only the carrier's `candidate.windowEnd` (age) and its
// `producerBinding` block (who wrote it). Neither can see the top-level `evaluated`, which the
// producer writes as `false` + `reason:"candidate-sample-too-small"` whenever its window is
// unusable — while still stamping a fresh `candidate.windowEnd`. So a `evaluated:false` carrier
// minutes old read as `current`/`verified`, zero spawn, and AC-979's "≥1 of the last two rounds
// refreshed OR verified the carrier" went green on a document that measured nothing.
//
//   (1) evaluated:false + fresh windowEnd + identity MATCH ⇒ NOT current / NOT verified; the round
//       is due with trigger `carrier-not-evaluated` and records carrierMeasurement `not-evaluated`;
//       under the SAME producer fixture the next round (a fresh evaluated:true document) refreshes
//       and promotes it.
//   (2) evaluated:true + identity MATCH ⇒ current / verified / trigger null / carrierMeasurement
//       `evaluated` / ZERO spawn. The `evaluated` field MISSING ⇒ `unknown`, and `unknown` is NOT
//       current (missing ≠ true, hard rule 6).
//   (3) AC-979's OWN criterion is falsifiable: run it verbatim over constructed
//       `.quay/quality-round.jsonl` fixtures and prove every exit path, then mutate a copy of the
//       criterion twice and watch the verdict flip in the expected direction. A criterion that
//       cannot be made red proves nothing (hard rule 4 推论三).
//
// ⛔ NOT here, by design: the production carrier / the live quality driver. Every arm runs in a
//    throwaway temp root.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import {
  CARRIER_REL,
  CARRIER_SCHEMA,
  GOAL_OUTCOME_DISPOSITION_FACT,
  PRODUCER_REL,
  buildGoalOutcomeDispositionFact,
  buildThroughputAbRefreshRoutine,
  buildThroughputAbRefreshTrigger,
  readCarrierMeasurement,
  readThroughputAbCarrier,
  runThroughputAbRefreshRound,
} from "../scripts/throughput-ab-refresh-routine.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

// Every temp root is recorded here and removed once, after the last test — the carrier-array +
// after() pairing plugin/scripts/tmp-leak-pairing-check.ts requires.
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

/** A carrier shaped as the producer writes it. `evaluated` is passed explicitly so an arm can OMIT
 *  it (JSON.stringify drops `undefined`) — the `unknown` state must be reachable by a fixture, not
 *  only by a comment. */
function carrierDoc({ windowEnd, evaluated, reason = null, extra = {} }) {
  return {
    schema: CARRIER_SCHEMA,
    version: 1,
    evaluated,
    reason,
    candidate: { windowEnd, landedTasks: evaluated === false ? 2 : 64, windowStart: "2026-12-10T23:00:00.000Z" },
    baseline: { acceptedLandedTasksPerHour: 0.5, windowEnd: "2026-12-10T23:00:00.000Z" },
    bootstrap: { ciLow: 0.906 },
    ...extra,
  };
}

function writeCarrier(root, doc) {
  fs.mkdirSync(path.dirname(carrierPath(root)), { recursive: true });
  fs.writeFileSync(carrierPath(root), `${JSON.stringify(doc, null, 2)}\n`, "utf8");
}

/** A producer fixture that appends its argv (one JSON array per spawn) to `logFile`, then prints
 *  `doc` and exits 0. */
function fakeProducer(dir, name, { doc, logFile }) {
  const file = path.join(dir, name);
  const body = [
    `const fs = require("node:fs");`,
    `fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(process.argv.slice(2)) + "\\n");`,
    `process.stdout.write(${JSON.stringify(JSON.stringify(doc))}, () => process.exit(0));`,
  ].join("\n");
  fs.writeFileSync(file, `${body}\n`, "utf8");
  return file;
}

const spawnLog = (logFile) => (fs.existsSync(logFile)
  ? fs.readFileSync(logFile, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l))
  : []);

/** A temp root that HOLDS the producer source, so `git hash-object` can bind an identity (a plain
 *  temp dir is enough — the read needs no repository). Returns that blob id, which the carrier can
 *  bind to produce an identity MATCH. */
function identityRoot(prefix) {
  const root = tmp(prefix);
  const producerFile = path.join(root, PRODUCER_REL);
  fs.mkdirSync(path.dirname(producerFile), { recursive: true });
  fs.writeFileSync(producerFile, "// ac979 fixture producer — its git blob id IS the identity\n");
  const out = spawnSync("git", ["-C", root, "hash-object", PRODUCER_REL], { encoding: "utf8" });
  assert.equal(out.status, 0, `git hash-object must answer in the fixture root: ${out.stderr}`);
  const sha = out.stdout.trim();
  assert.match(sha, /^[0-9a-f]{40}$/, "fixture identity is a real blob id, not a constant");
  const logFile = path.join(root, "spawn.log");
  return { root, sha, logFile, producerFor: (doc) => fakeProducer(root, `producer-${Math.random().toString(36).slice(2)}.cjs`, { doc, logFile }) };
}

const binding = (sha) => ({ producerPath: PRODUCER_REL, producerSha: sha, reason: null, rule: "ac979 fixture" });

/** Run one round. A distinct `lastRunPath` per round keeps the durable interval window out of the
 *  way of a test that needs two REAL rounds back to back. */
function runRound(root, script, extra = {}) {
  return runThroughputAbRefreshRound({ root, producerArgv: [process.execPath, script], timeoutMs: 30_000, ...extra });
}

// ── (1) a young NON-measurement must not read as current ────────────────────────────────────────

test("evaluated:false carrier is NOT current — young document, identity MATCH, zero measurement", async () => {
  const { root, sha, logFile, producerFor } = identityRoot("ac979-not-evaluated-");
  // The live production shape (2026-12-13): evaluated:false, reason=candidate-sample-too-small,
  // windowEnd written at the moment of the attempt — 60s old, i.e. FAR under the 6h age gate.
  const incumbent = carrierDoc({
    windowEnd: iso(60_000),
    evaluated: false,
    reason: "candidate-sample-too-small",
    extra: { producerBinding: binding(sha) },
  });
  writeCarrier(root, incumbent);
  const beforeBytes = fs.readFileSync(carrierPath(root), "utf8");

  // Round 1: the producer answers evaluated:false as well — the round must be DUE (not `current`),
  // spawn ONCE, and end `failed` with the producer's own reason.
  const producerNotEvaluated = producerFor({
    schema: CARRIER_SCHEMA,
    evaluated: false,
    reason: "candidate-sample-too-small",
    candidate: { windowEnd: iso(0), landedTasks: 2 },
    producerBinding: binding(sha),
  });
  const fact1 = await runRound(root, producerNotEvaluated, { lastRunPath: path.join(root, "attempts-1.json") });

  assert.notEqual(fact1.value.action, "current", "⛔ evaluated:false 的载体不得读成 current（假绿面）");
  assert.notEqual(fact1.state, "verified", "⛔ 非测量不可能 verified");
  assert.equal(fact1.value.trigger, "carrier-not-evaluated", "触发原因是「载体不是一个测量」");
  assert.equal(fact1.value.carrierMeasurement, "not-evaluated", "Fact 点名当时载体不是测量");
  assert.equal(fact1.value.producerIdentity, "match", "本臂的身份闸是 MATCH —— 假绿不是身份闸造成的");
  assert.equal(spawnLog(logFile).length, 1, "⛔ 非测量 ⇒ 本轮必须 DUE（恰好一次 spawn）");
  assert.equal(fact1.state, "failed");
  assert.equal(fact1.value.action, "failed");
  assert.equal(fact1.value.producerReason, "candidate-sample-too-small");
  assert.equal(fs.readFileSync(carrierPath(root), "utf8"), beforeBytes, "失败的重测不覆盖载体");

  // Round 2 under the SAME producer fixture, now answering a fresh evaluated:true document: the
  // routine refreshes and PROMOTES it. The incumbent read at round start was still the
  // non-measurement, and the Fact says so.
  const fresh = carrierDoc({ windowEnd: iso(0), evaluated: true, extra: { producerBinding: binding(sha) } });
  const fact2 = await runRound(root, producerFor(fresh), { lastRunPath: path.join(root, "attempts-2.json") });

  assert.equal(fact2.state, "verified");
  assert.equal(fact2.value.action, "refreshed", "同一个生产者交出真测量 ⇒ 提升，而不是永远卡在 failed");
  assert.equal(fact2.value.carrierMeasurement, "not-evaluated", "回合开始时 incumbent 仍是非测量");
  assert.equal(fact2.value.beforeWindowEnd, incumbent.candidate.windowEnd);
  assert.equal(fact2.value.afterWindowEnd, fresh.candidate.windowEnd);
  const promoted = JSON.parse(fs.readFileSync(carrierPath(root), "utf8"));
  assert.equal(promoted.evaluated, true, "提升后的载体确实是测量");
  assert.equal(promoted.candidate.windowEnd, fresh.candidate.windowEnd);
  assert.equal(spawnLog(logFile).length, 2);
});

test("evaluated:false carrier is due even when the producer identity is UNREADABLE (arm B of the filing)", async () => {
  // The filing's arm B: a plain temp root (no producer file) used to answer
  // `{"action":"current","state":"verified","producerIdentity":"unavailable"}`.
  const root = tmp("ac979-arm-b-");
  const logFile = path.join(root, "spawn.log");
  writeCarrier(root, carrierDoc({ windowEnd: iso(60_000), evaluated: false, reason: "candidate-sample-too-small" }));
  const producer = fakeProducer(root, "producer.cjs", {
    logFile,
    doc: carrierDoc({ windowEnd: iso(0), evaluated: true }),
  });

  const fact = await runRound(root, producer, { lastRunPath: path.join(root, "attempts.json") });

  assert.equal(fact.value.producerIdentity, "unavailable", "身份读不出 —— 与 MATCH 不是同一个答案");
  assert.equal(fact.value.carrierMeasurement, "not-evaluated");
  assert.equal(fact.value.trigger, "carrier-not-evaluated", "身份回落年龄闸时，测量闸仍然独立生效");
  assert.notEqual(fact.value.action, "current", "⛔ arm B 曾经假绿，现在不得 current");
  assert.equal(spawnLog(logFile).length, 1);
  assert.equal(fact.value.action, "refreshed", "真测量被提升");
});

// ── (2) the positive arm is NOT over-tightened ──────────────────────────────────────────────────

test("evaluated:true carrier is current — a real measurement stays verified with zero spawn", async () => {
  const { root, sha, logFile, producerFor } = identityRoot("ac979-current-");
  const doc = carrierDoc({ windowEnd: iso(1 * HOUR_MS), evaluated: true, extra: { producerBinding: binding(sha) } });
  writeCarrier(root, doc);
  const beforeBytes = fs.readFileSync(carrierPath(root), "utf8");

  const fact = await runRound(root, producerFor(carrierDoc({ windowEnd: iso(0), evaluated: true })));

  assert.equal(fact.state, "verified");
  assert.equal(fact.value.action, "current");
  assert.equal(fact.value.trigger, null, "载体就是当前 ⇒ 无触发原因");
  assert.equal(fact.value.carrierMeasurement, "evaluated");
  assert.equal(fact.value.producerIdentity, "match");
  assert.ok(Math.abs(fact.value.ageHours - 1) < 0.05, `ageHours ~ 1, got ${fact.value.ageHours}`);
  assert.equal(spawnLog(logFile).length, 0, "⛔ 真测量 + 年龄内 + 身份匹配 ⇒ 零 spawn");
  assert.equal(fs.readFileSync(carrierPath(root), "utf8"), beforeBytes, "载体字节不变");
  assert.match(fact.reason, /carrier evaluated:true \(a measurement\)/);
});

test("evaluated absent is unknown — a missing field is never a `true`", async () => {
  const { root, sha, logFile, producerFor } = identityRoot("ac979-unknown-");
  // `evaluated` OMITTED entirely — the shape a foreign/older writer could leave behind.
  const doc = carrierDoc({ windowEnd: iso(60_000), evaluated: undefined, extra: { producerBinding: binding(sha) } });
  delete doc.evaluated; // the helper always declares the key; this arm needs it ABSENT
  assert.equal("evaluated" in doc, false, "fixture really omits the field");
  writeCarrier(root, doc);

  const fresh = carrierDoc({ windowEnd: iso(0), evaluated: true, extra: { producerBinding: binding(sha) } });
  const fact = await runRound(root, producerFor(fresh), { lastRunPath: path.join(root, "attempts.json") });

  assert.equal(fact.value.carrierMeasurement, "unknown", "缺失 ⇒ 独立态 unknown（硬规则 3/3b/6）");
  assert.notEqual(fact.value.action, "current", "⛔ unknown 不是 evaluated：不得读成 current");
  assert.equal(fact.value.trigger, "carrier-not-evaluated");
  assert.equal(spawnLog(logFile).length, 1, "unknown 也必须 DUE");
  assert.equal(fact.value.action, "refreshed");
});

test("readThroughputAbCarrier enumerates measurement — three states, never a boolean", () => {
  const root = tmp("ac979-read-");
  assert.equal(readThroughputAbCarrier(root).measurement, "unknown", "missing carrier ⇒ unknown");

  writeCarrier(root, carrierDoc({ windowEnd: iso(0), evaluated: true }));
  assert.equal(readThroughputAbCarrier(root).measurement, "evaluated");

  writeCarrier(root, carrierDoc({ windowEnd: iso(0), evaluated: false }));
  assert.equal(readThroughputAbCarrier(root).measurement, "not-evaluated");

  writeCarrier(root, carrierDoc({ windowEnd: iso(0), evaluated: "true" })); // a STRING, not a boolean
  assert.equal(readThroughputAbCarrier(root).measurement, "unknown", "非布尔 ⇒ unknown");

  writeCarrier(root, { schema: "someone.else-artifact", evaluated: true, candidate: { windowEnd: iso(0) } });
  assert.equal(readThroughputAbCarrier(root).measurement, "unknown", "foreign schema ⇒ unknown");

  fs.writeFileSync(carrierPath(root), "{ not json", "utf8");
  assert.equal(readThroughputAbCarrier(root).measurement, "unknown", "unreadable ⇒ unknown");

  assert.equal(readCarrierMeasurement(null), "unknown");
  assert.equal(readCarrierMeasurement(undefined), "unknown");
  assert.equal(readCarrierMeasurement({ evaluated: true }), "evaluated");
  assert.equal(readCarrierMeasurement({ evaluated: false }), "not-evaluated");
});

test("trigger composes every gate — and all-false is null, not a default", () => {
  assert.equal(buildThroughputAbRefreshTrigger({ ageDue: false, identityForces: false, measurementNotEvaluated: false }), null);
  assert.equal(buildThroughputAbRefreshTrigger({ ageDue: true, identityForces: false, measurementNotEvaluated: false }), "age");
  assert.equal(buildThroughputAbRefreshTrigger({ ageDue: false, identityForces: true, measurementNotEvaluated: false }), "producer-identity");
  assert.equal(buildThroughputAbRefreshTrigger({ ageDue: false, identityForces: false, measurementNotEvaluated: true }), "carrier-not-evaluated");
  assert.equal(buildThroughputAbRefreshTrigger({ ageDue: true, identityForces: true, measurementNotEvaluated: false }), "age+producer-identity");
  assert.equal(buildThroughputAbRefreshTrigger({ ageDue: true, identityForces: true, measurementNotEvaluated: true }), "age+producer-identity+carrier-not-evaluated");
});

test("halted and not-due still carry the incumbent carrierMeasurement", async () => {
  const { root, sha, logFile, producerFor } = identityRoot("ac979-halted-");
  writeCarrier(root, carrierDoc({ windowEnd: iso(60_000), evaluated: false, extra: { producerBinding: binding(sha) } }));
  const halted = await runRound(root, producerFor(carrierDoc({ windowEnd: iso(0), evaluated: true })), {
    halted: true,
    lastRunPath: path.join(root, "attempts.json"),
  });
  assert.equal(halted.state, "not-evaluated");
  assert.equal(halted.value.action, "halted");
  assert.equal(halted.value.trigger, "carrier-not-evaluated");
  assert.equal(halted.value.carrierMeasurement, "not-evaluated");
  assert.equal(spawnLog(logFile).length, 0, "halt 抑制 spawn");

  // A first attempt consumes the durable window ⇒ the next round is `not-due`, and it must still
  // say the incumbent is not a measurement (otherwise the reading silently loses the reason).
  const first = await runRound(root, producerFor({ schema: CARRIER_SCHEMA, evaluated: false, reason: "candidate-sample-too-small", candidate: { windowEnd: iso(0) }, producerBinding: binding(sha) }));
  assert.equal(first.value.action, "failed");
  const second = await runRound(root, producerFor(carrierDoc({ windowEnd: iso(0), evaluated: true })));
  assert.equal(second.state, "not-evaluated");
  assert.equal(second.value.action, "not-due");
  assert.equal(second.value.trigger, "carrier-not-evaluated");
  assert.equal(second.value.carrierMeasurement, "not-evaluated");
  assert.equal(spawnLog(logFile).length, 1, "频控未被新闸绕过");
});

// ── (3) AC-979's own criterion: five exits + two negative controls ──────────────────────────────

const GOALS_DIR = path.join(REPO_ROOT, "goals");

/** Load AC-979's criterion from its goal record. Unparseable ⇒ THROW (the test goes red), never a
 *  skip: a criterion this file cannot read is exactly the state AC3 forbids. */
function loadAc979Criterion() {
  const files = fs.readdirSync(GOALS_DIR).filter((n) => /^AC-979-.*\.md$/.test(n));
  assert.equal(files.length, 1, `exactly one goals/AC-979-*.md record (found ${JSON.stringify(files)})`);
  const text = fs.readFileSync(path.join(GOALS_DIR, files[0]), "utf8");
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  assert.ok(front, "AC-979 record has YAML frontmatter");
  const doc = parseYaml(front[1]);
  const criterion = doc && doc.criterion;
  assert.equal(typeof criterion, "string", "AC-979.criterion parses out as a string");
  assert.ok(criterion.length > 1000, `folded criterion is > 1000 chars, got ${criterion.length}`);
  assert.ok(criterion.startsWith('node -e "'), `criterion starts with node -e ", got ${criterion.slice(0, 20)}`);
  assert.ok(criterion.endsWith('"'), "criterion ends with a closing quote");
  return criterion;
}

/** A measurement round exactly as the quality driver appends it to `.quay/quality-round.jsonl`. */
function roundRecord({ ts, action, mode = "throughput-ab-refresh-round", reason = null, afterWindowEnd = null }) {
  return { ts, facts: [{ name: "throughput-ab-refresh", state: "not-evaluated", value: { mode, action, producerReason: reason, afterWindowEnd } }] };
}

/** Run a criterion verbatim (`bash -c`) in a throwaway cwd holding the constructed round log. */
function runCriterion(criterion, records) {
  const dir = tmp("ac979-criterion-");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, ".quay", "quality-round.jsonl"),
    records.map((r) => JSON.stringify(r)).join("\n") + "\n",
    "utf8",
  );
  const out = spawnSync("bash", ["-c", criterion], { cwd: dir, encoding: "utf8", timeout: 60_000 });
  return { status: out.status, stdout: String(out.stdout ?? ""), stderr: String(out.stderr ?? "") };
}

const TS1 = "2026-12-13T01:00:00.000Z";
const TS2 = "2026-12-13T02:00:00.000Z";
const TS3 = "2026-12-13T03:00:00.000Z";
const THE_REASON = "candidate-sample-too-small";

test("criterion distinguishes failed from produced — five exits, and the discriminator is `action`", () => {
  const criterion = loadAc979Criterion();

  // (a) two failed rounds ⇒ exit 1 naming BOTH timestamps, the reason and afterWindowEnd=null.
  const both = runCriterion(criterion, [
    roundRecord({ ts: TS1, action: "failed", reason: THE_REASON }),
    roundRecord({ ts: TS2, action: "failed", reason: THE_REASON }),
  ]);
  assert.equal(both.status, 1, "failed+failed ⇒ 1");
  assert.ok(both.stderr.includes(TS1) && both.stderr.includes(TS2), `stderr 点名两条 ts: ${both.stderr}`);
  assert.ok(both.stderr.includes(`reason=${THE_REASON}`), "stderr 点名生产者 reason");
  assert.ok(both.stderr.includes("afterWindowEnd=null"), "stderr 点名 afterWindowEnd");

  // (b) any produced/verified round among the last two ⇒ exit 0.
  for (const [label, first, second] of [
    ["failed,current", "failed", "current"],
    ["refreshed,failed", "refreshed", "failed"],
    ["current,current", "current", "current"],
  ]) {
    const out = runCriterion(criterion, [
      roundRecord({ ts: TS1, action: first, reason: first === "failed" ? THE_REASON : null }),
      roundRecord({ ts: TS2, action: second, reason: second === "failed" ? THE_REASON : null }),
    ]);
    assert.equal(out.status, 0, `${label} ⇒ exit 0 (got ${out.status}: ${out.stderr})`);
    assert.ok(out.stdout.includes("last2"), `${label} 打印 last2`);
  }

  // (c) the discriminator is `action`, NOT the presence of a window end: two failed rounds whose
  //     afterWindowEnd is NON-EMPTY still exit 1.
  const withWindow = runCriterion(criterion, [
    roundRecord({ ts: TS1, action: "failed", reason: THE_REASON, afterWindowEnd: TS2 }),
    roundRecord({ ts: TS2, action: "failed", reason: THE_REASON, afterWindowEnd: TS3 }),
  ]);
  assert.equal(withWindow.status, 1, "⛔ 判别子是 action，不是 afterWindowEnd 是否存在");
  assert.ok(withWindow.stderr.includes(`afterWindowEnd=${TS3}`) || withWindow.stderr.includes("afterWindowEnd="), "stderr 照实打印窗口终点");

  // (d) only non-measurement rounds (disabled / halted / not-due / a foreign mode) ⇒ exit 3,
  //     because what is missing is the READING, not the carrier.
  const none = runCriterion(criterion, [
    roundRecord({ ts: TS1, action: "disabled" }),
    roundRecord({ ts: TS2, action: "halted" }),
    roundRecord({ ts: TS3, action: "not-due" }),
    roundRecord({ ts: TS3, action: "current", mode: "some-other-round" }),
  ]);
  assert.equal(none.status, 3, "没有测量回合 ⇒ exit 3（not-evaluated）");
  assert.match(none.stderr, /not evaluated/);
});

test("criterion negative controls flip — mutated copies go red in the expected direction", () => {
  const criterion = loadAc979Criterion();

  // Control 0: the un-mutated criterion on the SAME fixture the mutants use.
  const baseCase = [
    roundRecord({ ts: TS1, action: "failed", reason: THE_REASON }),
    roundRecord({ ts: TS2, action: "current" }),
  ];
  assert.equal(runCriterion(criterion, baseCase).status, 0, "原判据：failed,current ⇒ 0");

  // Control 1: `every(...)` → `some(...)`. The "failed,current" fixture must now be RED — if it is
  // not, the every/some clause is not what makes the criterion judge.
  const everyNeedle = ".every(r=>r.action==='failed')";
  assert.equal(criterion.split(everyNeedle).length - 1, 1, "criterion carries exactly one every(...) clause");
  const mutatedSome = criterion.replace(everyNeedle, ".some(r=>r.action==='failed')");
  assert.notEqual(mutatedSome, criterion, "mutation actually applied");
  assert.equal(runCriterion(mutatedSome, baseCase).status, 1, "⛔ 变异 every→some ⇒ failed,current 必须翻成 1");

  // Control 2: delete the exit-1 clause. The original red fixture must go GREEN — if it is still
  // red, something OTHER than that clause is enforcing exit 1.
  const both = [
    roundRecord({ ts: TS1, action: "failed", reason: THE_REASON }),
    roundRecord({ ts: TS2, action: "failed", reason: THE_REASON }),
  ];
  assert.equal(runCriterion(criterion, both).status, 1, "原判据：failed,failed ⇒ 1");
  const exitNeedle = "process.exit(1)}";
  assert.equal(criterion.split(exitNeedle).length - 1, 1, "criterion carries exactly one process.exit(1)}");
  const mutatedNoExit = criterion.replace(exitNeedle, "}");
  assert.notEqual(mutatedNoExit, criterion, "exit-1 clause removed");
  assert.equal(runCriterion(mutatedNoExit, both).status, 0, "⛔ 删掉 exit-1 子句 ⇒ failed,failed 必须翻成 0");
});

// ── (4) the goal-level verdict gets a DISPOSITION record (AC-988) ───────────────────────────────
//
// tasks/gap-meta-goal-outcome-disposition. The carrier's `goalOutcome.verdict` had exactly one reader
// (⑤d) and that reader asks only "is a re-measure due" — so a carrier concluding `not-achieved` left
// no record saying a goal-level disposition had been taken, and the mechanism's reply to a negative
// verdict was to measure again. Every ENABLED round now also emits a `goal-outcome-disposition` Fact.
//
// What these arms judge:
//   (1) the verdict is COPIED from the carrier — three different verdicts, so a hardcoded
//       `not-achieved` cannot pass (hard rule 4: a structurally-true reading is not a measurement),
//       and the kill switch still emits nothing but its own marker;
//   (2) six NAMED refusals (the carrier's own unreadable states mirrored one-for-one, plus the two
//       block-level ones and the unreadable verdict), none of which may share a shape with a
//       recorded disposition (硬规则 3b);
//   (3) AC-988's own criterion — the record THIS mechanism emits satisfies the goal-level consumer,
//       and the criterion goes red when the record is moved before the window end, renamed, or
//       carries another verdict (a judge that cannot be made red proves nothing).
//
// ⛔ Every arm runs in a throwaway temp root; the live carrier is never read here.
const DISPOSITION_WINDOW_END = "2026-12-15T16:26:00.000Z";

/** The production carrier's goal-level block (2026-12-15T18:04Z reading), parameterized by verdict. */
function goalOutcomeBlock(verdict, over = {}) {
  return {
    evaluated: true,
    goal: "GOAL-918",
    verdict,
    notMet: ["AC-968", "AC-974", "AC-975", "AC-988"],
    guardrailViolations: ["firstLandingRate", "humanInterventionPerLandedTask", "regressionPerLandedTask", "workerRoundsPerTaskP95"],
    contradictedAchieved: ["AC-973"],
    reason: `relative improvement -19.29%, bootstrap 95% CI [-44.03%, 5.51%] ... (${verdict})`,
    detail: null,
    ...over,
  };
}

const enabledRead = () => ({ present: false, config: { enabled: true, intervalMinutes: 120, maxAgeHours: 6 }, error: null });

test("goal-outcome-disposition — the verdict is COPIED from the carrier, never re-derived", async () => {
  const root = tmp("ac988-disposition-");
  writeCarrier(root, carrierDoc({
    windowEnd: DISPOSITION_WINDOW_END,
    evaluated: true,
    extra: { goalOutcome: goalOutcomeBlock("not-achieved") },
  }));

  // The WIRING arm: one enabled round hands back BOTH the round reading and the disposition.
  const routine = buildThroughputAbRefreshRoutine(root, enabledRead());
  const facts = await routine.run({ halted: false });
  assert.equal(facts.length, 2, "一轮交出两条 Fact：轮读数 + goal 级处置");
  assert.equal(facts[0].name, "throughput-ab-refresh", "第一条仍是轮读数（消费者按名字取，顺序不变）");
  const disposition = facts.find((f) => f.name === GOAL_OUTCOME_DISPOSITION_FACT);
  assert.ok(disposition, `every ENABLED round must hand over ${GOAL_OUTCOME_DISPOSITION_FACT}`);
  assert.equal(disposition.value.disposition, "recorded");
  assert.equal(disposition.state, "verified", "读到了 ⇒ verified —— ⛔ 不是因为 verdict 是好消息");
  assert.equal(disposition.value.goal, "GOAL-918");
  assert.equal(disposition.value.verdict, "not-achieved", "verdict 逐字来自载体");
  assert.deepEqual(disposition.value.notMet, goalOutcomeBlock("not-achieved").notMet, "notMet 逐字");
  assert.deepEqual(disposition.value.guardrailViolations, goalOutcomeBlock("not-achieved").guardrailViolations, "guardrailViolations 逐字");
  assert.deepEqual(disposition.value.contradictedAchieved, ["AC-973"], "contradictedAchieved 逐字");
  assert.equal(disposition.value.carrierWindowEnd, DISPOSITION_WINDOW_END, "记录点名它所描述的那个窗口");
  assert.equal(disposition.value.outcome, "ran-with-clusters", "typed outcome stamped");

  // ⛔ A builder that hardcoded `not-achieved` would pass the arm above. Two more verdicts prove the
  // record TRACKS the carrier: `continue` and `achieved` must come back verbatim too.
  for (const verdict of ["continue", "achieved"]) {
    writeCarrier(root, carrierDoc({
      windowEnd: DISPOSITION_WINDOW_END,
      evaluated: true,
      extra: { goalOutcome: goalOutcomeBlock(verdict) },
    }));
    const fact = buildGoalOutcomeDispositionFact(root, readThroughputAbCarrier(root));
    assert.equal(fact.value.disposition, "recorded");
    assert.equal(fact.value.verdict, verdict, `verdict 必须随载体改变（got ${fact.value.verdict}）`);
  }

  // The kill switch is the ONE path that emits no disposition: a disabled routine must not keep
  // producing a live reading (「关掉」必须是关掉整条例程).
  const disabled = buildThroughputAbRefreshRoutine(root, { present: true, config: { enabled: false, intervalMinutes: null, maxAgeHours: 6 }, error: null });
  const disabledFacts = await disabled.run({ halted: false });
  assert.deepEqual(disabledFacts.map((f) => f.name), ["throughput-ab-refresh"], "enabled:false ⇒ 零处置读数");
  assert.equal(disabledFacts[0].value.action, "disabled");
});

test("goal-outcome-disposition — six NAMED refusals, never a recorded disposition", () => {
  const root = tmp("ac988-refusals-");

  // (a) no carrier at all: there is no conclusion to dispose of — and that is its own word.
  let fact = buildGoalOutcomeDispositionFact(root, readThroughputAbCarrier(root));
  assert.equal(fact.state, "not-evaluated");
  assert.equal(fact.value.disposition, "no-carrier");
  assert.equal(fact.value.verdict, null, "未读到结论 ⇒ verdict 是 null，⛔ 不是空串");
  assert.match(fact.reason, /no-carrier/);

  // (a2) the carrier EXISTS but is not JSON — "there is none" and "it is unreadable" are different
  //      facts, and ⛔ neither may borrow the other's word.
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(carrierPath(root), "{ not json", "utf8");
  fact = buildGoalOutcomeDispositionFact(root, readThroughputAbCarrier(root));
  assert.equal(fact.state, "not-evaluated");
  assert.equal(fact.value.disposition, "carrier-unreadable");
  assert.equal(fact.value.verdict, null);

  // (a3) …and an artifact belonging to someone ELSE is a third fact.
  writeCarrier(root, { schema: "someone.else-artifact", evaluated: true, candidate: { windowEnd: DISPOSITION_WINDOW_END } });
  fact = buildGoalOutcomeDispositionFact(root, readThroughputAbCarrier(root));
  assert.equal(fact.state, "not-evaluated");
  assert.equal(fact.value.disposition, "foreign-schema");
  assert.equal(fact.value.verdict, null);

  // (b) a carrier written before goalOutcome existed (the block is absent, not empty).
  writeCarrier(root, carrierDoc({ windowEnd: DISPOSITION_WINDOW_END, evaluated: true }));
  fact = buildGoalOutcomeDispositionFact(root, readThroughputAbCarrier(root));
  assert.equal(fact.state, "not-evaluated");
  assert.equal(fact.value.disposition, "no-goal-outcome");
  assert.equal(fact.value.verdict, null);

  // (c) the producer's OWN refusal (`evaluated:false` + its named reason) is published verbatim —
  //     a refused conclusion must never borrow the recorded shape.
  writeCarrier(root, carrierDoc({
    windowEnd: DISPOSITION_WINDOW_END,
    evaluated: false,
    extra: { goalOutcome: goalOutcomeBlock(null, { evaluated: false, verdict: null, reason: "goal-outcome-main-metric-not-evaluated", notMet: [] }) },
  }));
  fact = buildGoalOutcomeDispositionFact(root, readThroughputAbCarrier(root));
  assert.equal(fact.state, "not-evaluated");
  assert.equal(fact.value.disposition, "not-evaluated");
  assert.equal(fact.value.verdict, null);
  assert.equal(fact.value.reason, "goal-outcome-main-metric-not-evaluated", "生产者自己的具名原因逐字发布");
  assert.match(fact.reason, /goal-outcome-main-metric-not-evaluated/);

  // (d) `evaluated:true` with a NULL verdict — the producer never writes it, a foreign writer could.
  //     ⛔ Never folds into "recorded with no verdict".
  writeCarrier(root, carrierDoc({ windowEnd: DISPOSITION_WINDOW_END, evaluated: true, extra: { goalOutcome: goalOutcomeBlock(null, { verdict: null }) } }));
  fact = buildGoalOutcomeDispositionFact(root, readThroughputAbCarrier(root));
  assert.equal(fact.state, "not-evaluated");
  assert.equal(fact.value.disposition, "unreadable-verdict");
  assert.equal(fact.value.verdict, null);

  // (e) a verdict word the producer cannot emit (`GOAL_OUTCOME_VERDICTS` is imported, not copied).
  writeCarrier(root, carrierDoc({ windowEnd: DISPOSITION_WINDOW_END, evaluated: true, extra: { goalOutcome: goalOutcomeBlock("probably-fine") } }));
  fact = buildGoalOutcomeDispositionFact(root, readThroughputAbCarrier(root));
  assert.equal(fact.state, "not-evaluated");
  assert.equal(fact.value.disposition, "unreadable-verdict");
  assert.match(fact.reason, /achieved\|continue\|not-achieved/, "拒绝原因点名生产者的闭集");

  // (f) `evaluated:true` with no goal id — the record would have no addressee.
  writeCarrier(root, carrierDoc({ windowEnd: DISPOSITION_WINDOW_END, evaluated: true, extra: { goalOutcome: goalOutcomeBlock("not-achieved", { goal: null }) } }));
  fact = buildGoalOutcomeDispositionFact(root, readThroughputAbCarrier(root));
  assert.equal(fact.state, "not-evaluated");
  assert.equal(fact.value.disposition, "unreadable-verdict");
  assert.equal(fact.value.goal, null);
});

const GOALS_DIR_AC988 = path.join(REPO_ROOT, "goals");

/** Load AC-988's criterion from its goal record. Unparseable ⇒ THROW (the test goes red), never a
 *  skip: a criterion this file cannot read is exactly the state AC-988 forbids. */
function loadAc988Criterion() {
  const files = fs.readdirSync(GOALS_DIR_AC988).filter((n) => /^AC-988-.*\.md$/.test(n));
  assert.equal(files.length, 1, `exactly one goals/AC-988-*.md record (found ${JSON.stringify(files)})`);
  const text = fs.readFileSync(path.join(GOALS_DIR_AC988, files[0]), "utf8");
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  assert.ok(front, "AC-988 record has YAML frontmatter");
  const doc = parseYaml(front[1]);
  const criterion = doc && doc.criterion;
  assert.equal(typeof criterion, "string", "AC-988.criterion parses out as a string");
  assert.ok(criterion.length > 1000, `folded criterion is > 1000 chars, got ${criterion.length}`);
  assert.ok(criterion.startsWith('node -e "'), `criterion starts with node -e ", got ${criterion.slice(0, 20)}`);
  assert.ok(criterion.includes("goal-outcome-disposition"), "the criterion really looks for this Fact name");
  return criterion;
}

/** Append `records` as `.quay/quality-round.jsonl` under `dir` (the shape the quality loop writes). */
function writeRoundLog(dir, records) {
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".quay", "quality-round.jsonl"), records.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
}

/** Run a criterion verbatim (`bash -c`) with `dir` as cwd. */
function runCriterionIn(dir, criterion) {
  const out = spawnSync("bash", ["-c", criterion], { cwd: dir, encoding: "utf8", timeout: 60_000 });
  return { status: out.status, stdout: String(out.stdout ?? ""), stderr: String(out.stderr ?? "") };
}

test("AC-988's own criterion — the emitted record satisfies it, and the criterion can go red", () => {
  const criterion = loadAc988Criterion();
  const dir = tmp("ac988-criterion-");
  writeCarrier(dir, carrierDoc({
    windowEnd: DISPOSITION_WINDOW_END,
    evaluated: true,
    extra: { goalOutcome: goalOutcomeBlock("not-achieved") },
  }));
  // The record under judgement is the one the PRODUCER builds from that carrier — ⛔ not a hand-typed
  // fact, so a shape drift between mechanism and judge reds here instead of in production.
  const emitted = buildGoalOutcomeDispositionFact(dir, readThroughputAbCarrier(dir));
  assert.equal(emitted.value.disposition, "recorded", "the fixture carrier really yields a disposition");
  const roundAt = (ts, fact = emitted) => ({ ts, facts: [fact] });
  const AFTER_WINDOW = "2026-12-15T17:30:00.000Z";
  const BEFORE_WINDOW = "2026-12-15T16:00:00.000Z";

  // Positive arm: a round that emitted this record at/after the carrier's window end.
  writeRoundLog(dir, [roundAt(AFTER_WINDOW)]);
  const ok = runCriterionIn(dir, criterion);
  assert.equal(ok.status, 0, `判据必须在这个记录上 exit 0 (got ${ok.status}: ${ok.stderr})`);
  assert.ok(ok.stdout.includes("not-achieved"), `stdout 照实打印 verdict: ${ok.stdout}`);

  // ⛔ Falsifiability 1 — the same record BEFORE the carrier's window end is not a disposition of it.
  writeRoundLog(dir, [roundAt(BEFORE_WINDOW)]);
  assert.equal(runCriterionIn(dir, criterion).status, 1, "窗口终点之前的记录不得读成处置");

  // ⛔ Falsifiability 2 — a record carrying ANOTHER verdict does not dispose of this one.
  writeRoundLog(dir, [roundAt(AFTER_WINDOW, { ...emitted, value: { ...emitted.value, verdict: "continue" } })]);
  assert.equal(runCriterionIn(dir, criterion).status, 1, "记录的 verdict 必须与载体一致");

  // ⛔ Falsifiability 3 — the judgment is by NAME, not by a substring of prose.
  writeRoundLog(dir, [roundAt(AFTER_WINDOW, { ...emitted, name: `${GOAL_OUTCOME_DISPOSITION_FACT}-copy` })]);
  assert.equal(runCriterionIn(dir, criterion).status, 1, "改名后的 fact 不算处置记录");

  // ⛔ Falsifiability 4 — a carrier whose conclusion is NOT evaluated is a not-evaluated state for
  // the judge (exit 3): an unmeasured state must never read as a pass.
  writeCarrier(dir, carrierDoc({
    windowEnd: DISPOSITION_WINDOW_END,
    evaluated: true,
    extra: { goalOutcome: goalOutcomeBlock(null, { evaluated: false, verdict: null, reason: "goal-outcome-main-metric-not-evaluated" }) },
  }));
  writeRoundLog(dir, [roundAt(AFTER_WINDOW)]);
  assert.equal(runCriterionIn(dir, criterion).status, 3, "未评估的结论 ⇒ exit 3");
});
