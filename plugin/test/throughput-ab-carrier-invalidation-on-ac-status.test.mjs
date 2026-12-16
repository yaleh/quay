// @test-group engine
// plugin/test/throughput-ab-carrier-invalidation-on-ac-status.test.mjs —
// tasks/gap-goal918-carrier-invalidation-on-ac-status-write (GOAL-918 / AC-981's carrier block).
//
// What this file judges — ⑤e, the WRITE-PATH invalidation marker of the throughput carrier:
//
//   (a) the AC STATUS WRITE is where "the carrier is now stale" becomes knowable, so the write path
//       must leave a marker (timestamp + the ACTIVE-SET SIGNATURE at that instant) BEFORE it returns,
//       and a write that moves no active-set membership must leave NO marker (the negative arm);
//   (b) a PENDING marker NEWER than the carrier makes the round DUE even when `age`, the durable
//       interval and ⑤d's set comparison all say `current`; the rebuild publishes the live set and
//       CONSUMES the marker, so the same marker never forces twice;
//   (c) the marker is a STATE-CHANGE trigger, not an override of ⑧: a producer that keeps FAILING
//       costs at most one spawn per observed marker (⛔ never a duty cycle);
//   (d) both "could not judge" shapes (`unreadable` marker carrier) and `consumed`/`none` never
//       fabricate a due-ness, and the trigger composite keeps every pre-⑤e spelling verbatim.
//
// ⛔ NOT here, by design: the production carrier and the production goals/ set (every arm runs in a
//    throwaway temp workspace with a REAL `.quay/config.yml` and the REAL provider-backed store —
//    the write is driven through `createGoalStore(...).write()`, never by hand-editing `goals/*.md`).

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  // the REAL provider surface (re-export shim) — the same entry `packages/quay-native` exposes
  createGoalStore,
  GOAL_OUTCOME_INVALIDATION_REL,
  goalOutcomeActiveSetSignature,
  goalOutcomeInvalidationForcesRemeasure,
  readGoalOutcomeInvalidation,
} from "../../packages/quay-native/src/goal-store.ts";
import {
  CARRIER_REL,
  CARRIER_SCHEMA,
  ROUTINE_NAME,
  buildThroughputAbRefreshTrigger,
  runThroughputAbRefreshRound,
} from "../scripts/throughput-ab-refresh-routine.ts";
import { GOAL_ID } from "../scripts/throughput-ab.ts";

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
const invalidationPath = (root) => path.join(root, GOAL_OUTCOME_INVALIDATION_REL);

/** A REAL workspace shape: `.quay/config.yml` is the provider map (⛔ a bare `goals/` is not a legal
 *  workspace), `tasks/` exists, `goals/` is where the provider-backed store writes. */
const WORKSPACE_CONFIG = `providers:
  native:
    enabled: true
    path: "./packages/quay-native"
    tasks_dir: "./tasks"
    mcp_entry: ["node", "./bin/quay-native.ts", "mcp"]
    env:
      QUAY_NATIVE_TASKS_DIR: "./tasks"
      QUAY_NATIVE_GOAL_DIR: "./goals"
`;

function makeWorkspace(prefix) {
  const root = tmp(prefix);
  for (const d of ["goals", "tasks", ".quay"]) fs.mkdirSync(path.join(root, d), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), WORKSPACE_CONFIG, "utf8");
  fs.writeFileSync(path.join(root, "tasks", "README.md"), "# fixture workspace tasks/\n", "utf8");
  return root;
}

/** The provider-backed store over the fixture's `goals/` — the SAME object `goal write` drives. */
function storeFor(root) {
  return createGoalStore(path.join(root, "goals"), { cap: 99 });
}

/** A criterion record filed `status` under GOAL-918. `criterion`/`expect` are required by the
 *  store's completeness contract; `true` carries no bare failure exit, so the attribution gate is
 *  satisfied rather than fought. */
function fileAc(store, id, status) {
  store.write(id, {
    goal: GOAL_ID,
    status,
    criterion: "true",
    expect: "exit 0",
    origin: `fixture criterion ${id} (${path.basename("throughput-ab-carrier-invalidation-on-ac-status")})`,
  });
}

/** Parse the append-only marker carrier into its events (the file IS the evidence). */
function markerEvents(root) {
  if (!fs.existsSync(invalidationPath(root))) return [];
  return fs
    .readFileSync(invalidationPath(root), "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l));
}

/** A carrier as the producer writes it (same shape as the ⑤d fixture). */
function carrierDoc(windowEnd, { notMet = [] } = {}) {
  return {
    schema: CARRIER_SCHEMA,
    version: 1,
    evaluated: true,
    reason: null,
    candidate: { windowEnd, landedTasks: 64, acceptedLandedTasksPerHour: 1.879, windowStart: "2026-12-10T23:00:00.000Z" },
    baseline: { acceptedLandedTasksPerHour: 0.5, windowEnd: "2026-12-10T23:00:00.000Z" },
    bootstrap: { ciLow: 0.906, ciHigh: 1.4, pointEstimate: 1.2 },
    goalOutcome: {
      evaluated: true,
      goal: GOAL_ID,
      verdict: notMet.length === 0 ? "achieved" : "continue",
      notMet,
      guardrailViolations: [],
      contradictedAchieved: [],
      reason: `fixture: ${notMet.length} ACs remain active`,
      detail: null,
      inputs: {
        goal: GOAL_ID,
        activeAcs: notMet,
        baselineRate: 0.5,
        ciLow: 0.906,
        ciHigh: 1.4,
        pointEstimate: 1.2,
        relativeImprovement: 2.4,
        relativeCiLow: 1.8,
        relativeCiHigh: 2.8,
        exitThreshold: 0.1,
        exitConditionMet: notMet.length === 0,
        guardrailsEvaluated: true,
        guardrailBreaches: [],
      },
    },
  };
}

function writeCarrier(root, doc) {
  fs.mkdirSync(path.dirname(carrierPath(root)), { recursive: true });
  fs.writeFileSync(carrierPath(root), `${JSON.stringify(doc, null, 2)}\n`, "utf8");
}

/** A producer fixture that DERIVES `goalOutcome.notMet` from `goals/*.md` — the real producer's own
 *  rule, so the rebuilt carrier is a genuine re-derivation rather than a restatement of the fixture.
 *  Appends its argv to `logFile` (the spawn counter) and exits `code`. */
function fakeProducer(root, { code = 0, logFile = null } = {}) {
  const file = path.join(root, `fake-producer-${Math.random().toString(36).slice(2)}.cjs`);
  const body = `
const fs = require("node:fs");
const path = require("node:path");
${logFile === null ? "" : `fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(process.argv.slice(2)) + "\\n");`}
const root = process.argv[process.argv.indexOf("--root") + 1];
const dir = path.join(root, "goals");
const field = (t, k) => {
  const m = t.match(new RegExp("^" + k + ": (.*)$", "m"));
  return m === null ? null : m[1].trim();
};
const active = [];
for (const f of fs.readdirSync(dir)) {
  if (!f.startsWith("AC-") || !f.endsWith(".md")) continue;
  const t = fs.readFileSync(path.join(dir, f), "utf8");
  if (field(t, "goal") !== ${JSON.stringify(GOAL_ID)} || field(t, "status") !== "active") continue;
  active.push(field(t, "id"));
}
active.sort();
const doc = {
  schema: ${JSON.stringify(CARRIER_SCHEMA)},
  version: 1,
  evaluated: true,
  reason: null,
  candidate: { windowEnd: new Date().toISOString(), landedTasks: 64, acceptedLandedTasksPerHour: 1.879, windowStart: "2026-12-10T23:00:00.000Z" },
  baseline: { acceptedLandedTasksPerHour: 0.5, windowEnd: "2026-12-10T23:00:00.000Z" },
  bootstrap: { ciLow: 0.906, ciHigh: 1.4, pointEstimate: 1.2 },
  goalOutcome: {
    evaluated: true, goal: ${JSON.stringify(GOAL_ID)}, verdict: active.length === 0 ? "achieved" : "continue",
    notMet: active, guardrailViolations: [], contradictedAchieved: [],
    reason: "fixture: " + active.length + " ACs remain active", detail: null,
    inputs: { goal: ${JSON.stringify(GOAL_ID)}, activeAcs: active, baselineRate: 0.5, ciLow: 0.906, ciHigh: 1.4,
      pointEstimate: 1.2, relativeImprovement: 2.4, relativeCiLow: 1.8, relativeCiHigh: 2.8, exitThreshold: 0.1,
      exitConditionMet: active.length === 0, guardrailsEvaluated: true, guardrailBreaches: [] },
  },
};
if (${code} !== 0) { process.stderr.write("fixture producer failure\\n"); process.exit(${code}); }
process.stdout.write(JSON.stringify(doc), () => process.exit(0));
`;
  fs.writeFileSync(file, `${body}\n`, "utf8");
  return file;
}

const spawnCount = (logFile) =>
  fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8").split("\n").filter((l) => l.trim()).length : 0;

function runRound(root, producerFile, extra = {}) {
  return runThroughputAbRefreshRound({
    root,
    producerArgv: [process.execPath, producerFile],
    timeoutMs: 30_000,
    ...extra,
  });
}

// ── (a) the WRITE PATH leaves the marker, before it returns ──────────────────────────────────────

test("① — an AC status write appends an invalidation marker carrying the active-set signature, BEFORE the store returns", () => {
  const root = makeWorkspace("ac-inval-write-");
  const store = storeFor(root);

  // Two criteria filed DRAFT: filing as draft moves no active-set membership ⇒ ⛔ no marker at all
  // (this is the negative arm's first half — a marker per record write would be a duty cycle).
  fileAc(store, "AC-980", "draft");
  fileAc(store, "AC-981", "draft");
  assert.equal(fs.existsSync(invalidationPath(root)), false, "⛔ 无成员变更的写入不得产生标记");
  assert.equal(readGoalOutcomeInvalidation(root).state, "none");

  // The ACTIVATION — the one write AC-981's whole reading depends on. It must leave the marker by
  // the time `write()` returns (⛔ no routine is running here, and none is advanced).
  store.write("AC-981", { status: "active", actor: "ac-inval-fixture", reason: "fixture activate" });
  assert.equal(fs.existsSync(invalidationPath(root)), true, "写路径必须在返回前留下标记");
  assert.equal(fs.existsSync(path.join(root, ".quay", "routine-last-run.json")), false, "⛔ 不得推进 routine 时钟");

  let events = markerEvents(root);
  assert.equal(events.length, 1, "一条激活 ⇒ 恰好一个标记");
  assert.equal(events[0].event, "invalidated");
  assert.equal(events[0].goalId, GOAL_ID);
  assert.equal(events[0].acId, "AC-981");
  assert.equal(events[0].from, "draft");
  assert.equal(events[0].to, "active");
  assert.deepEqual(events[0].activeAcs, ["AC-981"], "标记记录当时的 active 集合");
  assert.equal(events[0].signature, goalOutcomeActiveSetSignature(["AC-981"]));
  assert.equal(events[0].signature, "goals.active=[AC-981]", "签名逐字可读（与 ⑤d 的 goals.active= 同词汇）");
  assert.ok(Date.parse(events[0].ts) > 0, "ts 是可解析的时刻");

  // Negative arm, second half: a write that moves NO active-set membership appends nothing — even
  // though it is a real status-touching write on an ACTIVE record.
  store.write("AC-981", { title: "AC-981 fixture retitled" });
  store.write("AC-982", { goal: GOAL_ID, status: "draft", criterion: "true", expect: "exit 0", origin: "fixture AC-982" });
  assert.equal(markerEvents(root).length, 1, "⛔ 无成员变更的写入不得产生标记");

  // A second membership change (ACHIEVING it) does leave one, with the NEW set — so the marker is
  // not merely "the first activation ever".
  store.write("AC-981", { status: "achieved", actor: "ac-inval-fixture", reason: "fixture achieve" });
  events = markerEvents(root);
  assert.equal(events.length, 2);
  assert.equal(events[1].from, "active");
  assert.equal(events[1].to, "achieved");
  assert.deepEqual(events[1].activeAcs, []);

  const reading = readGoalOutcomeInvalidation(root);
  assert.equal(reading.state, "pending", "最新标记未被消费 ⇒ pending");
  assert.equal(reading.pendingCount, 2, "枚举，不布尔（两条都未消费）");
  assert.equal(reading.invalidatedCount, 2);
});

// ── (b) a fresh marker makes the round due, the rebuild closes it, the marker is consumed ────────

test("② — a marker NEWER than the carrier makes the round DUE with age/interval/⑤d all clean, and the rebuild CONSUMES it", async () => {
  const root = makeWorkspace("ac-inval-force-");
  const store = storeFor(root);
  fileAc(store, "AC-981", "draft");
  // Activate through the write path (this is the ONLY thing that makes the carrier stale).
  store.write("AC-981", { status: "active", actor: "ac-inval-fixture", reason: "fixture activate" });
  const markerTs = markerEvents(root)[0].ts;

  // A carrier written with an OLDER window end that ALREADY publishes the live set — the isolating
  // shape: ⑤d reads `match`, so anything that makes this round due can only be ⑤e.
  const windowEnd = iso(1 * HOUR_MS);
  writeCarrier(root, carrierDoc(windowEnd, { notMet: ["AC-981"] }));
  assert.ok(Date.parse(markerTs) > Date.parse(windowEnd), "fixture: 标记必须比载体新");

  // The durable window is NOT expired (the routine attempted 1 minute ago) and `age` (1h) is far
  // below the 6h threshold — both would answer `not-due` on their own.
  const lastRunPath = path.join(root, ".quay", "routine-last-run.json");
  fs.writeFileSync(lastRunPath, JSON.stringify({ [ROUTINE_NAME]: Date.now() - 60_000 }), "utf8");
  const producer = fakeProducer(root, { logFile: path.join(root, "spawn.log") });
  const spawnLog = path.join(root, "spawn.log");

  const fact = await runRound(root, producer, { lastRunPath, config: { enabled: true, intervalMinutes: 60, maxAgeHours: 6 } });
  assert.equal(fact.value.trigger, "goal-outcome-invalidated", `trigger 点名该闸: ${fact.value.trigger}`);
  assert.equal(fact.value.goalOutcomeAcSet, "match", "fixture 前提：⑤d 读到的集合是一致的");
  assert.equal(fact.value.goalOutcomeInvalidationTs, markerTs, "Fact 点名它是为哪一个标记而 due");
  assert.equal(fact.value.action, "refreshed", "⛔ 不得读成 not-due（那正是本任务要消灭的形态）");
  assert.equal(fact.state, "verified");
  assert.equal(spawnCount(spawnLog), 1, "恰好一次 spawn");
  assert.match(fact.reason, /invalidation marker .* was written at .*AFTER the carrier's window ended/);

  // The rebuild is by DERIVATION: the promoted carrier publishes the live set (read the bytes).
  const afterDoc = JSON.parse(fs.readFileSync(carrierPath(root), "utf8"));
  assert.deepEqual(afterDoc.goalOutcome.notMet, ["AC-981"], "重建出的 notMet 点名新激活的 AC");
  assert.equal(fact.value.goalOutcomeInvalidation, "consumed", "成功重建 ⇒ 标记被消费");

  // …and the SAME marker no longer forces anything (the direct predicate, not just a round outcome).
  const reading = readGoalOutcomeInvalidation(root);
  assert.equal(reading.state, "consumed");
  assert.equal(reading.pendingCount, 0);
  assert.equal(goalOutcomeInvalidationForcesRemeasure(reading, Date.parse(afterDoc.candidate.windowEnd)), false);

  const second = await runRound(root, producer, { lastRunPath, config: { enabled: true, intervalMinutes: 60, maxAgeHours: 6 } });
  // The rebuilt carrier is young, so the round never even reaches the durable window — `current` is
  // the stronger statement, and what matters is that the marker contributed NO due-ness.
  assert.equal(second.value.action, "current", "下一轮不再因同一标记判 due");
  assert.equal(second.value.goalOutcomeInvalidation, "consumed");
  assert.equal(second.value.trigger, null, "⛔ 已消费 ⇒ 不再有 due 闸");
  assert.equal(spawnCount(spawnLog), 1, "⛔ 不再 spawn");
});

test("②b — the literal episode: carrier built BEFORE the activation ⇒ BOTH goal-cycle components force, and the rebuild names the new AC", async () => {
  const root = makeWorkspace("ac-inval-episode-");
  const store = storeFor(root);
  fileAc(store, "AC-980", "active");
  writeCarrier(root, carrierDoc(iso(1 * HOUR_MS), { notMet: ["AC-980"] }));

  // The activation that AC-981's judge is about to read — through the write path, nothing else.
  store.write("AC-981", { goal: GOAL_ID, status: "draft", criterion: "true", expect: "exit 0", origin: "fixture AC-981" });
  store.write("AC-981", { status: "active", actor: "ac-inval-fixture", reason: "fixture activate" });
  // Two markers: AC-980 was filed straight as `active` (a create-as-active IS an activation), and the
  // AC-981 draft filing moved no membership so it wrote none — only the activation did.
  assert.equal(markerEvents(root).length, 2);
  assert.equal(markerEvents(root)[1].acId, "AC-981");

  const producer = fakeProducer(root, { logFile: path.join(root, "spawn.log") });
  const fact = await runRound(root, producer, {
    lastRunPath: path.join(root, ".quay", "routine-last-run.json"),
    config: { enabled: true, intervalMinutes: 60, maxAgeHours: 6 },
  });
  assert.equal(fact.value.trigger, "goal-outcome-ac-set+goal-outcome-invalidated", `both components, in order: ${fact.value.trigger}`);
  assert.equal(fact.value.goalOutcomeAcSet, "mismatch");
  assert.equal(spawnCount(path.join(root, "spawn.log")), 1);
  const afterDoc = JSON.parse(fs.readFileSync(carrierPath(root), "utf8"));
  assert.deepEqual(afterDoc.goalOutcome.notMet, ["AC-980", "AC-981"], "重建后的 notMet 点名两条 active AC");
  assert.equal(readGoalOutcomeInvalidation(root).state, "consumed");
});

// ── (c) state-change trigger, never a duty cycle ────────────────────────────────────────────────

test("③ — a FAILING producer costs ONE spawn per observed marker: the same pending marker does not force twice", async () => {
  const root = makeWorkspace("ac-inval-fail-");
  const store = storeFor(root);
  fileAc(store, "AC-981", "draft");
  store.write("AC-981", { status: "active", actor: "ac-inval-fixture", reason: "fixture activate" });
  writeCarrier(root, carrierDoc(iso(1 * HOUR_MS), { notMet: ["AC-981"] }));
  const lastRunPath = path.join(root, ".quay", "routine-last-run.json");
  const spawnLog = path.join(root, "spawn.log");
  const producer = fakeProducer(root, { code: 2, logFile: spawnLog });

  const first = await runRound(root, producer, { lastRunPath, config: { enabled: true, intervalMinutes: 60, maxAgeHours: 6 } });
  assert.equal(first.value.action, "failed", `producer exit 2 ⇒ failed: ${first.value.producerReason}`);
  assert.equal(first.value.trigger, "goal-outcome-invalidated");
  assert.equal(spawnCount(spawnLog), 1);
  assert.equal(readGoalOutcomeInvalidation(root).state, "pending", "失败 ⇒ 标记不得被消费");

  const second = await runRound(root, producer, { lastRunPath, config: { enabled: true, intervalMinutes: 60, maxAgeHours: 6 } });
  assert.equal(second.value.action, "not-due", "⛔ 同一标记不得变成 duty cycle");
  assert.equal(spawnCount(spawnLog), 1, "⛔ 仍然只有一次 spawn");
  assert.match(second.reason, /within the 60m interval/);
});

// ── (d) the states that must never fabricate a due-ness, and the composite spellings ────────────

test("④ — `unreadable` marker carrier is its OWN state and forces nothing; `none` reads clean", async () => {
  const root = makeWorkspace("ac-inval-unreadable-");
  const store = storeFor(root);
  // Filed DRAFT: a filing that moves no active-set membership writes no marker, so the carrier here
  // is genuinely `none` (⛔ not `none` because the fixture forgot to look).
  fileAc(store, "AC-981", "draft");
  writeCarrier(root, carrierDoc(iso(1 * HOUR_MS), { notMet: [] }));

  assert.deepEqual(readGoalOutcomeInvalidation(root), {
    state: "none", last: null, invalidatedCount: 0, pendingCount: 0, detail: null,
  });
  assert.equal(goalOutcomeInvalidationForcesRemeasure(readGoalOutcomeInvalidation(root), Date.now()), false);

  fs.writeFileSync(invalidationPath(root), "{not json\n", "utf8");
  const reading = readGoalOutcomeInvalidation(root);
  assert.equal(reading.state, "unreadable", "⛔ 读不懂 ≠ none（硬规则 3b）");
  assert.equal(reading.last, null);
  assert.match(reading.detail, /line 1 is not JSON/);
  assert.equal(goalOutcomeInvalidationForcesRemeasure(reading, Date.now()), false, "⛔ 「判不了」不得伪造 due");

  const producer = fakeProducer(root, { logFile: path.join(root, "spawn.log") });
  const fact = await runRound(root, producer, {
    lastRunPath: path.join(root, ".quay", "routine-last-run.json"),
    config: { enabled: true, intervalMinutes: 60, maxAgeHours: 6 },
  });
  assert.equal(fact.value.goalOutcomeInvalidation, "unreadable");
  assert.equal(fact.value.action, "current");
  assert.equal(fact.value.trigger, null);
  assert.equal(spawnCount(path.join(root, "spawn.log")), 0);
  assert.match(fact.reason, /invalidation carrier is unreadable/);
});

test("④b — a 0-line / unknown-event marker carrier is `unreadable`, never `none` (a truncated carrier is an instrument failure)", () => {
  const root = makeWorkspace("ac-inval-empty-");
  fs.writeFileSync(invalidationPath(root), "", "utf8");
  assert.equal(readGoalOutcomeInvalidation(root).state, "unreadable");
  fs.writeFileSync(invalidationPath(root), "", "utf8");
  const empty = readGoalOutcomeInvalidation(root);
  assert.match(empty.detail, /carries zero events/);

  // An `invalidated` line missing its discriminating fields is NOT promoted into a real marker.
  fs.writeFileSync(invalidationPath(root), `${JSON.stringify({ ts: new Date().toISOString(), event: "invalidated" })}\n`, "utf8");
  const half = readGoalOutcomeInvalidation(root);
  assert.equal(half.state, "unreadable");
  assert.match(half.detail, /without goalId\/acId\/ts/);

  // An unknown event is its own refusal, not a silent skip.
  fs.writeFileSync(invalidationPath(root), `${JSON.stringify({ ts: new Date().toISOString(), event: "something-else" })}\n`, "utf8");
  assert.match(readGoalOutcomeInvalidation(root).detail, /unknown event/);
});

test("④c — the trigger composite APPENDS the new component: every pre-⑤e spelling is byte-identical", () => {
  const compose = (g) => buildThroughputAbRefreshTrigger({ ageDue: false, identityForces: false, measurementNotEvaluated: false, ...g });
  assert.equal(compose({}), null, "⛔ 全假 ⇒ null，不是默认值");
  assert.equal(compose({ goalOutcomeInvalidationForces: true }), "goal-outcome-invalidated");
  assert.equal(compose({ ageDue: true, goalOutcomeInvalidationForces: true }), "age+goal-outcome-invalidated");
  assert.equal(
    compose({ ageDue: true, goalOutcomeAcSetForces: true, goalOutcomeInvalidationForces: true }),
    "age+goal-outcome-ac-set+goal-outcome-invalidated",
  );
  // The three-gate composites the pre-⑤e routine could already emit keep their exact spelling.
  assert.equal(compose({ ageDue: true, identityForces: true, measurementNotEvaluated: true }), "age+producer-identity+carrier-not-evaluated");
  assert.equal(compose({ ageDue: true, identityForces: true, measurementNotEvaluated: true, goalOutcomeAcSetForces: true }), "age+producer-identity+carrier-not-evaluated+goal-outcome-ac-set");
});

test("④d — the marker's signature is the SET (order/duplicates are not content), like ⑤d's own", () => {
  assert.equal(goalOutcomeActiveSetSignature([" AC-982 ", "AC-981", "AC-982"]), "goals.active=[AC-981,AC-982]");
  assert.equal(goalOutcomeActiveSetSignature([]), "goals.active=[]");
  assert.equal(REPO_ROOT.length > 0, true, "sanity: the fixture module path resolved");
});
