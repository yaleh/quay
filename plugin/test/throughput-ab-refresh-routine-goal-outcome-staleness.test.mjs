// @test-group engine
// plugin/test/throughput-ab-refresh-routine-goal-outcome-staleness.test.mjs —
// tasks/gap-meta-buildthroughputabrefreshtrigger (GOAL-918 / AC-981's carrier block).
//
// What this file judges — ⑤d, the FOURTH due clock of `throughput-ab-refresh-routine.ts`:
// the carrier's `goalOutcome.notMet` is derived at BUILD time, so an AC that changes status between
// two measurement windows leaves that block frozen while the age / producer-identity /
// carrier-not-evaluated gates all read `current`. Measured on the production carrier
// 2026-12-13T18:03Z: `notMet` still named AC-973 / AC-981 after both were achieved, and AC-981 —
// whose entire criterion IS that block — was red with no mechanism able to see the staleness.
//
//   (a) a carrier whose `goalOutcome.notMet` DISAGREES with `goals/*.md`'s live GOAL-918 active set
//       is NOT `current` / `not-due`: exactly ONE spawn, trigger `goal-outcome-ac-set`, and the
//       promoted carrier carries the LIVE set (the staleness is actually closed, not just noticed);
//   (b) NEGATIVE CONTROL — an EQUAL set still yields `current`, trigger null, ZERO spawn;
//   (c) the two "could not judge" states are their OWN states and never force: `goal-set-unreadable`
//       (no `goals/`) and `carrier-unreadable` (no block / `notMet:null` / a non-AC-id entry);
//   (d) the bypass is a STATE-CHANGE trigger, not an override — the SAME mismatch is rate-limited by
//       the durable window on the next round (a failing producer must not become a duty cycle), and
//       a CHANGED set bypasses again;
//   (e) the live-set derivation is the producer's OWN (same reader, same goal id): the ids this
//       module compares against equal `buildGoalOutcome(...).inputs.activeAcs` for the same root;
//   (f) the composite spelling: the fourth component is APPENDED, so every three-gate composite the
//       routine could already emit keeps its exact string.
//
// ⛔ NOT here, by design: the production carrier (every arm runs in a throwaway temp root) and the
//    producer's own derivation (asserted by CALLING it, never by restating it in prose).

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CARRIER_REL,
  CARRIER_SCHEMA,
  ROUTINE_NAME,
  buildThroughputAbRefreshTrigger,
  classifyGoalOutcomeAcSet,
  goalOutcomeAcSetBypassesWindow,
  goalOutcomeAcSetForcesRemeasure,
  goalOutcomeAcSetSignature,
  readActiveGoalAcIds,
  readCarrierGoalOutcomeAcSet,
  readGoalOutcomeAcSetAttempt,
  recordGoalOutcomeAcSetAttempt,
  runThroughputAbRefreshRound,
} from "../scripts/throughput-ab-refresh-routine.ts";
import { GOAL_ID, buildGoalOutcome, readGoalAcFactsSync } from "../scripts/throughput-ab.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const MODULE_PATH = path.join(REPO_ROOT, "plugin", "scripts", "throughput-ab-refresh-routine.ts");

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
const stagingPath = (root) => path.join(root, ".quay", "throughput-ab.staging.json");

/** A carrier as the producer writes it. `notMet` is the block ⑤d reads — `null` means "the producer
 *  could not read the AC set when it wrote this", which is NOT the same as `[]`. */
function carrierDoc(windowEnd, { notMet = [], extra = {}, goalOutcome = true } = {}) {
  const doc = {
    schema: CARRIER_SCHEMA,
    version: 1,
    evaluated: true,
    reason: null,
    candidate: { windowEnd, landedTasks: 64, acceptedLandedTasksPerHour: 1.879, windowStart: "2026-12-10T23:00:00.000Z" },
    baseline: { acceptedLandedTasksPerHour: 0.5, windowEnd: "2026-12-10T23:00:00.000Z" },
    bootstrap: { ciLow: 0.906, ciHigh: 1.4, pointEstimate: 1.2 },
    ...extra,
  };
  if (goalOutcome) {
    doc.goalOutcome = {
      evaluated: true,
      goal: GOAL_ID,
      verdict: "continue",
      notMet,
      reason: `fixture: ${notMet.length} ACs remain active`,
      detail: null,
      inputs: { goal: GOAL_ID, activeAcs: notMet, baselineRate: 0.5, ciLow: 0.906, ciHigh: 1.4, pointEstimate: 1.2, relativeImprovement: 2.4, relativeCiLow: 1.8, relativeCiHigh: 2.8, exitThreshold: 0.1, exitConditionMet: true, guardrailsEvaluated: true, guardrailBreaches: [] },
    };
  }
  return doc;
}

function writeCarrier(root, doc) {
  fs.mkdirSync(path.dirname(carrierPath(root)), { recursive: true });
  fs.writeFileSync(carrierPath(root), `${JSON.stringify(doc, null, 2)}\n`, "utf8");
}

/** One `goals/AC-*.md` — the SAME frontmatter shape the real criterion files carry. */
function writeGoalAc(root, id, status, goal = GOAL_ID) {
  const dir = path.join(root, "goals");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `${id}-fixture.md`),
    `---\nid: ${id}\ntitle: fixture criterion ${id}\nstatus: ${status}\nkind: criterion\ngoal: ${goal}\n---\n# ${id}\n`,
    "utf8",
  );
}

/** A producer fixture: appends its argv to `logFile`, then prints `doc` and exits `code`. */
function fakeProducer(dir, name, { doc = null, code = 0, logFile = null }) {
  const file = path.join(dir, name);
  const body = [
    `const fs = require("node:fs");`,
    logFile === null ? `` : `fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(process.argv.slice(2)) + "\\n");`,
    doc === null ? `` : `process.stdout.write(${JSON.stringify(JSON.stringify(doc))}, () => process.exit(${code}));`,
    doc === null ? `process.exit(${code});` : ``,
  ].filter((l) => l !== "").join("\n");
  fs.writeFileSync(file, `${body}\n`, "utf8");
  return file;
}

const spawnLog = (logFile) => (fs.existsSync(logFile)
  ? fs.readFileSync(logFile, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l))
  : []);

/** A throwaway root with a carrier, a goals/ set and a fake producer. ⛔ No `plugin/scripts/
 *  throughput-ab.ts` in it on purpose: the producer-identity gate then reads `unavailable` and stays
 *  inert, so every spawn asserted below is attributable to ⑤d alone. */
function workspace(prefix, { notMet = [], goals = [] } = {}) {
  const root = tmp(prefix);
  const logFile = path.join(root, "spawn.log");
  for (const [id, status] of goals) writeGoalAc(root, id, status);
  const producer = (opts) => ({ script: fakeProducer(root, `fake-producer-${Math.random().toString(36).slice(2)}.cjs`, { logFile, ...opts }), logFile });
  return { root, producer, logFile };
}

function runRound(root, producer, extra = {}) {
  return runThroughputAbRefreshRound({
    root,
    producerArgv: [process.execPath, producer.script],
    timeoutMs: 30_000,
    ...extra,
  });
}

// ── (a) the staleness gate: disagreement forces a re-measure and closes it ────────────────────────

test("⑤d — a carrier whose goalOutcome.notMet disagrees with goals/*.md is NOT current: ONE spawn, trigger `goal-outcome-ac-set`, promoted carrier carries the LIVE set", async () => {
  // The carrier's published block is STALE: AC-001 has since been achieved, AC-003 has been
  // activated. Neither the age (1h) nor the measurement (evaluated:true) gate can see this.
  const { root, producer, logFile } = workspace("ab-refresh-goal-stale-", {
    notMet: ["AC-001", "AC-002"],
    goals: [["AC-001", "achieved"], ["AC-002", "active"], ["AC-003", "active"]],
  });
  writeCarrier(root, carrierDoc(iso(1 * HOUR_MS), { notMet: ["AC-001", "AC-002"] }));
  const before = fs.readFileSync(carrierPath(root), "utf8");

  // The re-measure re-derives the block, so the fresh document publishes the LIVE set.
  const fact = await runRound(root, producer({ doc: carrierDoc(iso(0), { notMet: ["AC-002", "AC-003"] }) }));

  assert.equal(spawnLog(logFile).length, 1, "⛔ 恰好一次 spawn — ⑤d 是唯一 due 闸");
  assert.equal(fact.value.trigger, "goal-outcome-ac-set", `trigger 点名该闸: ${fact.value.trigger}`);
  assert.notEqual(fact.value.action, "current", "⛔ 陈旧载体不得被读成 current");
  assert.notEqual(fact.value.action, "not-due", "⛔ 陈旧载体不得被读成 not-due（这正是本闸要消灭的形态）");
  assert.equal(fact.state, "verified");
  assert.equal(fact.value.action, "refreshed");
  assert.equal(fact.value.goalOutcomeAcSet, "mismatch");
  assert.deepEqual(fact.value.carrierGoalOutcomeNotMet, ["AC-001", "AC-002"], "Fact 公布载体写出的集合");
  assert.deepEqual(fact.value.activeGoalAcs, ["AC-002", "AC-003"], "Fact 公布 goals/ 现读出的集合");
  assert.match(fact.reason, /refreshed: carrier window advanced/);
  assert.match(fact.reason, /STALE/, "reason 必须写明发布块已陈旧");

  // The staleness is CLOSED by the round, not merely observed: the carrier on disk now publishes
  // the live set (hard rule 4c — read the bytes that landed, not the intent).
  const afterDoc = JSON.parse(fs.readFileSync(carrierPath(root), "utf8"));
  assert.deepEqual(afterDoc.goalOutcome.notMet, ["AC-002", "AC-003"]);
  assert.notEqual(fs.readFileSync(carrierPath(root), "utf8"), before);
  assert.equal(fs.existsSync(stagingPath(root)), false, "成功 promote ⇒ staging 已被 rename 掉");

  // …and the NEXT round on the promoted carrier is `current` with zero spawn.
  const second = await runRound(root, producer({ doc: carrierDoc(iso(0), { notMet: ["AC-002", "AC-003"] }) }));
  assert.equal(second.value.action, "current");
  assert.equal(second.value.trigger, null);
  assert.equal(spawnLog(logFile).length, 1, "都已对齐 ⇒ 不再 spawn");
});

// ── (b) negative control: an EQUAL set is still current ──────────────────────────────────────────

test("⑤d — NEGATIVE CONTROL: an equal set still yields `current`, trigger null, ZERO spawn", async () => {
  const { root, producer, logFile } = workspace("ab-refresh-goal-equal-", {
    notMet: ["AC-002", "AC-003"],
    goals: [["AC-001", "achieved"], ["AC-002", "active"], ["AC-003", "active"]],
  });
  writeCarrier(root, carrierDoc(iso(1 * HOUR_MS), { notMet: ["AC-003", "AC-002"] })); // order ≠ content
  const before = fs.readFileSync(carrierPath(root), "utf8");

  const fact = await runRound(root, producer({ doc: carrierDoc(iso(0), { notMet: ["AC-002", "AC-003"] }) }));

  assert.equal(fact.value.action, "current");
  assert.equal(fact.state, "verified");
  assert.equal(fact.value.trigger, null, "⛔ 所有闸都不成立 ⇒ null，不是默认值");
  assert.equal(fact.value.goalOutcomeAcSet, "match");
  assert.equal(spawnLog(logFile).length, 0, "⛔ 集合相等 ⇒ 零 spawn");
  assert.equal(fs.readFileSync(carrierPath(root), "utf8"), before, "carrier 字节不变");
  assert.match(fact.reason, /goalOutcome\.notMet matches the 2 AC\(s\) active/);
});

// ── (c) the two "could not judge" states are their own states, and never force ───────────────────

test("⑤d — `goals/` absent is `goal-set-unreadable` (NOT `match`), does not force, ZERO spawn", async () => {
  const { root, producer, logFile } = workspace("ab-refresh-goal-nogoals-", { notMet: [] });
  writeCarrier(root, carrierDoc(iso(1 * HOUR_MS), { notMet: [] }));

  const fact = await runRound(root, producer({ doc: carrierDoc(iso(0)) }));

  assert.equal(fact.value.goalOutcomeAcSet, "goal-set-unreadable", "⛔ 读不出 goals/ ≠ 集合相等（硬规则 3b）");
  assert.equal(fact.value.activeGoalAcs, null, "⛔ null，绝不是 []（[] 会读成「没有未完成项」）");
  assert.equal(readActiveGoalAcIds(root), null);
  assert.equal(fact.value.action, "current");
  assert.equal(spawnLog(logFile).length, 0);
  assert.match(fact.reason, /goals\/ cannot be enumerated/);
});

test("⑤d — `carrier-unreadable` covers absent block / notMet:null / non-AC-id entry, and forces nothing", async () => {
  const { root, producer, logFile } = workspace("ab-refresh-goal-noblock-", {
    goals: [["AC-002", "active"]],
  });

  // The three shapes, read purely (each is its OWN refusal, and none of them is `notMet: []`).
  assert.deepEqual(readCarrierGoalOutcomeAcSet(carrierDoc(iso(0), { goalOutcome: false })), {
    state: "absent", notMet: null, detail: "carries no goalOutcome block",
  });
  assert.equal(readCarrierGoalOutcomeAcSet(carrierDoc(iso(0))).state, "read", "notMet:[] 是真读数（「没有未完成项」）");
  assert.equal(readCarrierGoalOutcomeAcSet({ ...carrierDoc(iso(0)), goalOutcome: { notMet: null } }).state, "absent");
  const malformed = readCarrierGoalOutcomeAcSet({ ...carrierDoc(iso(0)), goalOutcome: { notMet: ["AC-002", "not-an-id"] } });
  assert.equal(malformed.state, "malformed");
  assert.equal(malformed.notMet, null);

  // The two unreadable shapes never force: with 1 active AC and no readable published set the round
  // is still `current` (the age/identity/measurement gates are all clean).
  for (const doc of [carrierDoc(iso(1 * HOUR_MS), { goalOutcome: false }), { ...carrierDoc(iso(1 * HOUR_MS)), goalOutcome: { notMet: null } }]) {
    writeCarrier(root, doc);
    const fact = await runRound(root, producer({ doc: carrierDoc(iso(0), { notMet: ["AC-002"] }) }));
    assert.equal(fact.value.goalOutcomeAcSet, "carrier-unreadable");
    assert.equal(fact.value.carrierGoalOutcomeNotMet, null);
    assert.equal(fact.value.action, "current", "⛔ 「判不了」不得伪造一个 due");
    assert.equal(fact.value.trigger, null);
  }
  assert.equal(spawnLog(logFile).length, 0);
});

// ── (d) the bypass is a STATE-CHANGE trigger, not an override of the durable window ──────────────

test("⑤d — the mismatch bypasses the durable window ONCE, then is rate-limited; a CHANGED set bypasses again", async () => {
  const { root, producer, logFile } = workspace("ab-refresh-goal-window-", {
    notMet: ["AC-001", "AC-002"],
    goals: [["AC-001", "achieved"], ["AC-002", "active"]],
  });
  writeCarrier(root, carrierDoc(iso(1 * HOUR_MS), { notMet: ["AC-001", "AC-002"] }));
  const lastRunPath = path.join(root, "routine-last-run.json");
  // The ordinary window is NOT due (an attempt happened just now) — so ANY spawn below came from the
  // mismatch bypass, not from the interval expiring.
  fs.writeFileSync(lastRunPath, JSON.stringify({ [ROUTINE_NAME]: Date.now() }), "utf8");

  // The producer FAILS, so the stale carrier survives the attempt — the hardest case for the bound.
  const first = await runRound(root, producer({ doc: null, code: 7 }), { lastRunPath });
  assert.equal(first.value.trigger, "goal-outcome-ac-set");
  assert.equal(first.value.action, "failed");
  assert.equal(spawnLog(logFile).length, 1, "新观察到的 mismatch 越过频控，重测一次");
  assert.equal(readGoalOutcomeAcSetAttempt(lastRunPath).signature, goalOutcomeAcSetSignature(["AC-001", "AC-002"], ["AC-002"]));

  // Same mismatch ⇒ the window applies again: `not-due`, zero extra spawn, trigger still names ⑤d.
  const second = await runRound(root, producer({ doc: carrierDoc(iso(0), { notMet: ["AC-002"] }) }), { lastRunPath });
  assert.equal(second.value.action, "not-due");
  assert.equal(second.value.trigger, "goal-outcome-ac-set");
  assert.equal(spawnLog(logFile).length, 1, "⛔ 同一个 mismatch 不得把失败的 35s 生产者变成 duty cycle");

  // A CHANGED AC set is a NEW observation ⇒ it bypasses again (the staleness is visible NOW, not
  // `interval` from now). AC-004 activates.
  writeGoalAc(root, "AC-004", "active");
  const third = await runRound(root, producer({ doc: carrierDoc(iso(0), { notMet: ["AC-002", "AC-004"] }) }), { lastRunPath });
  assert.equal(third.value.trigger, "goal-outcome-ac-set", "年龄仍未超阈值 ⇒ trigger 只有 ⑤d");
  assert.equal(third.value.action, "refreshed");
  assert.equal(spawnLog(logFile).length, 2, "集合变了 ⇒ 新观察 ⇒ 再越过一次频控");
  assert.deepEqual(JSON.parse(fs.readFileSync(carrierPath(root), "utf8")).goalOutcome.notMet, ["AC-002", "AC-004"]);

  // The stamped signature is the LAST one acted on, and it is the only ⑤d bookkeeping in the map
  // (two sibling keys — no per-signature key accumulation).
  const map = JSON.parse(fs.readFileSync(lastRunPath, "utf8"));
  const acSetKeys = Object.keys(map).filter((k) => k.includes("goal_outcome_ac_set"));
  assert.deepEqual(acSetKeys.sort(), [`${ROUTINE_NAME}@goal_outcome_ac_set`, `${ROUTINE_NAME}@goal_outcome_ac_set@attempt`]);
  const stamped = readGoalOutcomeAcSetAttempt(lastRunPath);
  assert.equal(stamped.signature, goalOutcomeAcSetSignature(["AC-001", "AC-002"], ["AC-002", "AC-004"]));
  assert.equal(goalOutcomeAcSetBypassesWindow(stamped, goalOutcomeAcSetSignature(["AC-001", "AC-002"], ["AC-002"])), true, "旧签名不再是「刚做过的那一个」⇒ 可再越过");
  assert.equal(goalOutcomeAcSetBypassesWindow(stamped, stamped.signature), false, "刚做过的签名 ⇒ 受频控");
});

// ── (e) one derivation: the live set IS the producer's own ────────────────────────────────────────

test("⑤d — the live-set reading equals the producer's own derivation (same reader, same goal id, same filter)", () => {
  const root = tmp("ab-refresh-goal-derivation-");
  writeGoalAc(root, "AC-001", "achieved");
  writeGoalAc(root, "AC-002", "active");
  writeGoalAc(root, "AC-003", "active");
  writeGoalAc(root, "AC-004", "retired");
  writeGoalAc(root, "AC-005", "active", "GOAL-999"); // another goal's AC — never in this set
  fs.writeFileSync(path.join(root, "goals", "notes.md"), "not an AC file\n", "utf8");

  const mine = readActiveGoalAcIds(root);
  assert.deepEqual(mine, ["AC-002", "AC-003"]);

  // The producer's OWN derivation, called (not restated): `goalOutcome.inputs.activeAcs` is the field
  // ⑤d compares against, so the two must be the same reading by construction.
  const theirs = buildGoalOutcome({
    root,
    goalFacts: readGoalAcFactsSync(root),
    mainMetricEvaluated: false,
    baselineRate: 0.5,
    bootstrap: { evaluated: true, ciLow: 0.9, ciHigh: 1.4, pointEstimate: 1.2 },
    guardrails: { evaluated: false, reason: null, detail: null, window: { start: "", end: "" }, windowSource: "fixture", bounds: {}, satisfied: null, verdicts: {} },
  });
  assert.deepEqual(theirs.inputs.activeAcs, mine, "⑤d 的活集合读法与生产者公布 activeAcs 的读法必须是同一个");
  assert.equal(GOAL_ID, theirs.inputs.goal);

  // And the comparison is over the WHOLE set: dropping or adding one id is a mismatch (falsifiable in
  // both directions — an implementation that only checked emptiness would pass one arm and fail this).
  const published = readCarrierGoalOutcomeAcSet(carrierDoc(iso(0), { notMet: mine }));
  assert.equal(classifyGoalOutcomeAcSet(published, mine), "match");
  assert.equal(classifyGoalOutcomeAcSet(published, ["AC-002"]), "mismatch");
  assert.equal(classifyGoalOutcomeAcSet(published, [...mine, "AC-006"]), "mismatch");
  assert.equal(classifyGoalOutcomeAcSet(published, []), "mismatch");
  assert.equal(classifyGoalOutcomeAcSet(readCarrierGoalOutcomeAcSet({ ...carrierDoc(iso(0)), goalOutcome: { notMet: null } }), mine), "carrier-unreadable");
  assert.equal(classifyGoalOutcomeAcSet(published, null), "goal-set-unreadable");
  assert.equal(goalOutcomeAcSetForcesRemeasure("mismatch"), true);
  for (const state of ["match", "carrier-unreadable", "goal-set-unreadable"]) {
    assert.equal(goalOutcomeAcSetForcesRemeasure(state), false, `${state} 不得伪造 due`);
  }
});

// ── (f) the composite spelling: appended, never re-ordered ───────────────────────────────────────

test("⑤d — the fourth component is APPENDED; every three-gate composite keeps its exact spelling", () => {
  // The three-gate composites the routine could already emit — unchanged, including when the 4th
  // gate is passed explicitly as false (the round always passes it).
  assert.equal(buildThroughputAbRefreshTrigger({ ageDue: false, identityForces: false, measurementNotEvaluated: false }), null);
  assert.equal(buildThroughputAbRefreshTrigger({ ageDue: true, identityForces: false, measurementNotEvaluated: false, goalOutcomeAcSetForces: false }), "age");
  assert.equal(buildThroughputAbRefreshTrigger({ ageDue: false, identityForces: false, measurementNotEvaluated: false, goalOutcomeAcSetForces: true }), "goal-outcome-ac-set");
  assert.equal(buildThroughputAbRefreshTrigger({ ageDue: true, identityForces: false, measurementNotEvaluated: false, goalOutcomeAcSetForces: true }), "age+goal-outcome-ac-set");
  assert.equal(
    buildThroughputAbRefreshTrigger({ ageDue: true, identityForces: true, measurementNotEvaluated: true, goalOutcomeAcSetForces: true }),
    "age+producer-identity+carrier-not-evaluated+goal-outcome-ac-set",
  );

  // Positional guard (hard rule 2): the round's `current` short-circuit must actually consult ⑤d —
  // deleting the gate from the guard has to be visible HERE, not only in behaviour.
  const src = fs.readFileSync(MODULE_PATH, "utf8");
  const currentGuard = src.split("\n").find((l) => l.includes("if (!ageDue && !identityForces && !measurementNotEvaluated"));
  assert.ok(currentGuard, "找到 current 短路判据");
  assert.ok(currentGuard.includes("!goalOutcomeForces"), `current 判据必须 consult ⑤d: ${currentGuard}`);
  // And the reading itself must be the shared reader, never a second frontmatter parse in this file.
  assert.equal(src.includes('readdirSync(path.join(root, "goals"))'), false);
  assert.equal((src.match(/readGoalAcFactsSync\(/g) ?? []).length, 1, "goals/ 只经生产者的 reader 读一次");
});
