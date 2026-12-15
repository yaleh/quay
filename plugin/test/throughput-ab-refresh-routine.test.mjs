// @test-group engine
// plugin/test/throughput-ab-refresh-routine.test.mjs — tasks/gap-goal918-throughput-ab-carrier-freshness-refresh
// (GOAL-918 / AC-971).
//
// What this file judges: GOAL-918's main-metric carrier (`.quay/throughput-ab.json`) has a
// WALL-CLOCK producer on a standing wheel, and a FAILED re-measure can never be laundered into
// "the carrier is fresh again".
//
//   (a) age <= T                 ⇒ Fact action `current`, ZERO spawn, carrier bytes untouched;
//   (b) age > T                  ⇒ EXACTLY ONE spawn, argv carries `--root <root>` / `--out
//                                  <root>/.quay/throughput-ab.json` / `--no-write` / `--json`; the
//                                  fresh measurement (evaluated:true, window end advanced) is
//                                  promoted onto the carrier, Fact action `refreshed`;
//   (c) evaluated:false          ⇒ carrier BYTES UNCHANGED, Fact action `failed` naming the
//       (candidate-sample-too-small) producer's own reason token;
//   (d) producer non-zero / timeout ⇒ same non-overwrite + `failed`;
//   (e) carrier missing          ⇒ `not-evaluated:no-carrier`, ZERO spawn;
//   (f) carrier unreadable / foreign schema ⇒ `not-evaluated:carrier-unreadable` /
//                                  `not-evaluated:foreign-schema`, ZERO spawn.
//   (g) producer IDENTITY (AC-977): a carrier whose `producerBinding.producerSha` is absent or names
//       a different blob than `<root>/plugin/scripts/throughput-ab.ts` FORCES one re-measure even
//       when the age is under the threshold, and the promoted carrier binds the current producer;
//       a matching binding spawns nothing; an unreadable identity is `unavailable` (never `match`,
//       never a forced re-measure); a fresh measurement that would still bind a stale/absent
//       producer is REFUSED before the rename (carrier byte-identical). The pre-existing arms above
//       keep their verdicts — re-asserted inside the same named test.
//   (h) identity BYPASS (AC-977 ⑤b): a NEW on-disk producer blob bypasses the durable interval
//       window ONCE — the spawn happens in the SAME round (`refreshed`); the SAME blob on the next
//       round is `not-due` (zero extra spawn) and stays so until the blob changes again; a matching
//       binding is `current`, zero spawn.
//
// And the two structural properties the ACs pin:
//   • the threshold is a FUNCTION: DEFAULT_MAX_AGE_HOURS + DEFAULT_INTERVAL_MINUTES/60 +
//     PRODUCER_WALLCLOCK_HOURS <= 18h (AC-971's 24h minus >= 6h of slack), and the predicate is
//     FALSIFIABLE — a mutated T or I goes red. PRODUCER_WALLCLOCK_HOURS must carry its measured
//     source value in the module (34.7s = 0.0096h).
//   • the routine is really in the quality driver's routine table — asserted by CALLING
//     `qualityGateRoutines()` (no driver spawn), with the "exactly four base routines" negative
//     control next to it.
//
// ⛔ NOT here, by design: the production carrier. Every arm runs in a throwaway temp root. The
//    production observation (a self-initiated re-measure on the live quality driver) is the task's
//    `（待外部）` AC and is not something a unit test can manufacture.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CARRIER_REL,
  CARRIER_SCHEMA,
  DEFAULT_INTERVAL_MINUTES,
  DEFAULT_MAX_AGE_HOURS,
  PRODUCER_REL,
  PRODUCER_SIBLING,
  PRODUCER_WALLCLOCK_HOURS,
  ROUTINE_NAME,
  STAGING_REL,
  THRESHOLD_BUDGET_HOURS,
  buildThroughputAbRefreshRoutine,
  classifyProducerIdentity,
  formatThroughputAbRefreshAssembly,
  parseThroughputAbRefreshSection,
  producerIdentityBypassesWindow,
  producerIdentityForcesRemeasure,
  producerIdentitySignature,
  readProducerBindingBlock,
  readProducerIdentity,
  readProducerIdentityAttempt,
  readThroughputAbCarrier,
  readThroughputAbRefreshConfig,
  refreshBudgetHours,
  resolveProducerArgv,
  runThroughputAbRefreshRound,
  throughputAbRefreshRoutineFromConfig,
  withinThresholdBudget,
} from "../scripts/throughput-ab-refresh-routine.ts";
import { qualityGateRoutines } from "../scripts/quality-gate-driver.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const MODULE_PATH = path.join(REPO_ROOT, "plugin", "scripts", "throughput-ab-refresh-routine.ts");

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

/** A producer fixture: appends its own argv (one JSON array per spawn) to `logFile`, then prints
 *  `doc` and exits `code` — or, when `sleepMs` is set, burns that long first (the timeout arm). */
function fakeProducer(dir, name, { doc = null, code = 0, sleepMs = 0, logFile = null }) {
  const file = path.join(dir, name);
  const body = [
    `const fs = require("node:fs");`,
    logFile === null ? `` : `fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(process.argv.slice(2)) + "\\n");`,
    sleepMs > 0 ? `Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${sleepMs});` : ``,
    doc === null ? `` : `process.stdout.write(${JSON.stringify(JSON.stringify(doc))}, () => process.exit(${code}));`,
    doc === null ? `process.exit(${code});` : ``,
  ].filter((l) => l !== "").join("\n");
  fs.writeFileSync(file, `${body}\n`, "utf8");
  return file;
}

const spawnLog = (logFile) => (fs.existsSync(logFile)
  ? fs.readFileSync(logFile, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l))
  : []);

/** Run one round against a throwaway root. */
function runRound(root, producer, extra = {}) {
  return runThroughputAbRefreshRound({
    root,
    producerArgv: [process.execPath, producer.script],
    timeoutMs: 30_000,
    ...extra,
  });
}

function workspace(prefix) {
  const root = tmp(prefix);
  const logFile = path.join(root, "spawn.log");
  const producer = (opts) => ({ script: fakeProducer(root, `fake-producer-${Math.random().toString(36).slice(2)}.cjs`, { logFile, ...opts }), logFile });
  return { root, producer, logFile };
}

/** A root that holds the producer source whose blob id IS the identity gate's reading. A plain temp
 *  dir is enough: `git hash-object <explicit path>` needs no repository. */
function identityRoot(prefix) {
  const root = tmp(prefix);
  const producerFile = path.join(root, PRODUCER_REL);
  fs.mkdirSync(path.dirname(producerFile), { recursive: true });
  fs.writeFileSync(producerFile, "// fixture producer source — its git blob id IS the identity\n");
  const sha = execFileSync("git", ["-C", root, "hash-object", PRODUCER_REL], { encoding: "utf8" }).trim();
  assert.match(sha, /^[0-9a-f]{40}$/, "fixture identity is a real blob id, not a constant");
  const logFile = path.join(root, "spawn.log");
  const producer = (opts) => ({ script: fakeProducer(root, `fake-producer-${Math.random().toString(36).slice(2)}.cjs`, { logFile, ...opts }), logFile });
  return { root, sha, producer, logFile };
}

/** Rewrite the fixture producer source (a simulated commit) and return its NEW blob id. */
function rewriteProducerSource(root, text) {
  fs.writeFileSync(path.join(root, PRODUCER_REL), text, "utf8");
  return execFileSync("git", ["-C", root, "hash-object", PRODUCER_REL], { encoding: "utf8" }).trim();
}

/** The production reading this task was filed on: the last attempt was 56m ago, inside the 120m
 *  interval, so the ordinary interval gate answers `not-due`. */
const ATTEMPT_56M_AGO = () => Date.now() - 56 * 60_000;

// ── (a) age <= T ⇒ current, zero spawn ───────────────────────────────────────────────────────────

test("AC(a) — age <= T: Fact action `current`, ZERO spawn, carrier bytes untouched", async () => {
  const { root, producer, logFile } = workspace("ab-refresh-current-");
  const doc = carrierDoc(iso(1 * HOUR_MS));
  writeCarrier(root, doc);
  const before = fs.readFileSync(carrierPath(root), "utf8");

  const fact = await runRound(root, producer({ doc: carrierDoc(iso(0)) }));

  assert.equal(fact.name, "throughput-ab-refresh");
  assert.equal(fact.state, "verified");
  assert.equal(fact.value.action, "current");
  assert.equal(fact.value.beforeWindowEnd, doc.candidate.windowEnd);
  assert.ok(Math.abs(fact.value.ageHours - 1) < 0.05, `ageHours ~ 1, got ${fact.value.ageHours}`);
  assert.equal(spawnLog(logFile).length, 0, "⛔ 未超阈值 ⇒ 零 spawn");
  assert.equal(fs.readFileSync(carrierPath(root), "utf8"), before, "carrier 字节不变");
  assert.equal(fs.existsSync(stagingPath(root)), false, "零 spawn ⇒ 无 staging 产物");
});

// ── (b) age > T ⇒ exactly one spawn, validated promotion ─────────────────────────────────────────

test("AC(b) — age > T: EXACTLY ONE spawn, argv carries --root/--out/--no-write/--json, carrier promoted, Fact `refreshed`", async () => {
  const { root, producer, logFile } = workspace("ab-refresh-refresh-");
  const beforeDoc = carrierDoc(iso(10 * HOUR_MS));
  writeCarrier(root, beforeDoc);
  const fresh = carrierDoc(iso(60_000), { generatedAt: iso(0) });

  const fact = await runRound(root, producer({ doc: fresh }));

  const spawns = spawnLog(logFile);
  assert.equal(spawns.length, 1, "⛔ 恰好一次 spawn");
  const argv = spawns[0];
  const flag = (name) => argv[argv.indexOf(name) + 1];
  assert.ok(argv.includes("--root"), `argv 含 --root: ${JSON.stringify(argv)}`);
  assert.equal(flag("--root"), root, "--root 是本轮工作区绝对路径");
  assert.ok(argv.includes("--out"), `argv 含 --out: ${JSON.stringify(argv)}`);
  assert.equal(flag("--out"), carrierPath(root), `--out 是载体路径（AC(b) 字面量；生产者以只读形态运行）`);
  assert.ok(argv.includes("--no-write"), "生产者以只读形态运行（--no-write）——写载体的是本例程的校验后 rename");
  assert.ok(argv.includes("--json"), "生产者以 --json 输出测量文档");

  // The fresh measurement (evaluated:true, later window end) is what the carrier now holds.
  const afterDoc = JSON.parse(fs.readFileSync(carrierPath(root), "utf8"));
  assert.equal(afterDoc.evaluated, true);
  assert.equal(afterDoc.candidate.windowEnd, fresh.candidate.windowEnd, "载体窗口终点更新为新测量时刻");
  assert.equal(fs.existsSync(stagingPath(root)), false, "成功 promote ⇒ staging 已被 rename 掉");

  assert.equal(fact.state, "verified");
  assert.equal(fact.value.action, "refreshed");
  assert.equal(fact.value.beforeWindowEnd, beforeDoc.candidate.windowEnd);
  assert.equal(fact.value.afterWindowEnd, fresh.candidate.windowEnd);
  assert.equal(fact.value.producerExit, 0);
  assert.match(fact.reason, /refreshed: carrier window advanced/);
});

// ── (c) evaluated:false ⇒ carrier bytes unchanged, failed names the producer's reason ───────────

test("AC(c) — staging evaluated:false (candidate-sample-too-small): carrier bytes UNCHANGED, Fact `failed` names the reason", async () => {
  const { root, producer, logFile } = workspace("ab-refresh-not-evaluated-");
  const beforeDoc = carrierDoc(iso(10 * HOUR_MS));
  writeCarrier(root, beforeDoc);
  const before = fs.readFileSync(carrierPath(root), "utf8");
  const notEvaluated = {
    schema: CARRIER_SCHEMA,
    evaluated: false,
    reason: "candidate-sample-too-small",
    candidate: { windowEnd: iso(60_000), landedTasks: 4, acceptedLandedTasksPerHour: null },
    baseline: { acceptedLandedTasksPerHour: 0.5 },
    bootstrap: { ciLow: null },
  };

  const fact = await runRound(root, producer({ doc: notEvaluated }));

  assert.equal(spawnLog(logFile).length, 1);
  assert.equal(fs.readFileSync(carrierPath(root), "utf8"), before, "⛔ 重测失败 ⇒ 生产载体字节不变（绝不把 failed 写成「又新了」）");
  const staged = JSON.parse(fs.readFileSync(stagingPath(root), "utf8"));
  assert.equal(staged.evaluated, false, "staging 产物保留 evaluated:false（可检视）");
  assert.equal(staged.reason, "candidate-sample-too-small");
  assert.equal(fact.state, "failed");
  assert.equal(fact.value.action, "failed");
  assert.equal(fact.value.producerReason, "candidate-sample-too-small", "Fact 点名生产者自己的 reason token");
  assert.match(fact.reason, /failed:candidate-sample-too-small/);
  assert.equal(fact.value.afterWindowEnd, null, "⛔ 没有 refreshed 读数");
});

// ── (d) producer non-zero exit / timeout ⇒ same non-overwrite + failed ──────────────────────────

test("AC(d) — producer non-zero exit: carrier bytes UNCHANGED, Fact `failed` names the exit", async () => {
  const { root, producer } = workspace("ab-refresh-exit-");
  writeCarrier(root, carrierDoc(iso(10 * HOUR_MS)));
  const before = fs.readFileSync(carrierPath(root), "utf8");

  const fact = await runRound(root, producer({ doc: null, code: 7 }));

  assert.equal(fs.readFileSync(carrierPath(root), "utf8"), before, "⛔ 非零退出 ⇒ 不覆盖载体");
  assert.equal(fact.state, "failed");
  assert.equal(fact.value.action, "failed");
  assert.equal(fact.value.producerReason, "producer-exit-7");
  assert.equal(fact.value.producerExit, 7);
});

test("AC(d) — producer timeout: carrier bytes UNCHANGED, Fact `failed:timeout`", async () => {
  const { root, producer } = workspace("ab-refresh-timeout-");
  writeCarrier(root, carrierDoc(iso(10 * HOUR_MS)));
  const before = fs.readFileSync(carrierPath(root), "utf8");

  const fact = await runRound(root, producer({ doc: null, code: 0, sleepMs: 5_000 }), { timeoutMs: 150 });

  assert.equal(fs.readFileSync(carrierPath(root), "utf8"), before, "⛔ 超时 ⇒ 不覆盖载体");
  assert.equal(fact.state, "failed");
  assert.equal(fact.value.producerReason, "timeout");
  assert.match(fact.reason, /failed:timeout/);
});

// ── (e) carrier missing ⇒ no-carrier, zero spawn ────────────────────────────────────────────────

test("AC(e) — carrier absent: `not-evaluated:no-carrier`, ZERO spawn", async () => {
  const { root, producer, logFile } = workspace("ab-refresh-missing-");
  const fact = await runRound(root, producer({ doc: carrierDoc(iso(0)) }));

  assert.equal(fact.state, "not-evaluated");
  assert.equal(fact.value.action, "no-carrier");
  assert.match(fact.reason, /not-evaluated:no-carrier/);
  assert.equal(spawnLog(logFile).length, 0, "⛔ 无载体 ⇒ 零 spawn");
  assert.equal(fs.existsSync(stagingPath(root)), false);
});

// ── (f) unreadable / foreign schema ⇒ named not-evaluated, zero spawn ───────────────────────────

test("AC(f) — carrier unreadable (not JSON): `not-evaluated:carrier-unreadable`, ZERO spawn", async () => {
  const { root, producer, logFile } = workspace("ab-refresh-unreadable-");
  fs.mkdirSync(path.dirname(carrierPath(root)), { recursive: true });
  fs.writeFileSync(carrierPath(root), "{ this is not json", "utf8");

  const fact = await runRound(root, producer({ doc: carrierDoc(iso(0)) }));

  assert.equal(fact.state, "not-evaluated");
  assert.equal(fact.value.action, "carrier-unreadable");
  assert.match(fact.reason, /not-evaluated:carrier-unreadable/);
  assert.equal(spawnLog(logFile).length, 0);
});

test("AC(f) — carrier without a parseable candidate.windowEnd is UNREADABLE (its age cannot be judged), ZERO spawn", async () => {
  const { root, producer, logFile } = workspace("ab-refresh-no-window-");
  writeCarrier(root, { schema: CARRIER_SCHEMA, evaluated: true, candidate: { landedTasks: 64 } });

  const fact = await runRound(root, producer({ doc: carrierDoc(iso(0)) }));

  assert.equal(fact.state, "not-evaluated");
  assert.equal(fact.value.action, "carrier-unreadable");
  assert.match(fact.reason, /candidate\.windowEnd/);
  assert.equal(spawnLog(logFile).length, 0);
});

test("AC(f) — foreign schema: `not-evaluated:foreign-schema`, ZERO spawn, carrier untouched", async () => {
  const { root, producer, logFile } = workspace("ab-refresh-foreign-");
  const foreign = { schema: "someone.else-artifact", evaluated: true, candidate: { windowEnd: iso(0) } };
  writeCarrier(root, foreign);
  const before = fs.readFileSync(carrierPath(root), "utf8");

  const fact = await runRound(root, producer({ doc: carrierDoc(iso(0)) }));

  assert.equal(fact.state, "not-evaluated");
  assert.equal(fact.value.action, "foreign-schema");
  assert.match(fact.reason, /not-evaluated:foreign-schema/);
  assert.equal(spawnLog(logFile).length, 0);
  assert.equal(fs.readFileSync(carrierPath(root), "utf8"), before);
});

// ── (g) producer identity change forces a re-measure (AC-977) ───────────────────────────────────

test("producer identity change forces a re-measure even under the age threshold (AC-977)", async () => {
  // `identityRoot()` (module scope) is a root whose producer source blob id is the identity binding.
  const binding = (sha) => ({ producerPath: PRODUCER_REL, producerSha: sha, reason: sha === null ? "producer-identity-unavailable" : null, rule: "fixture" });
  const freshDoc = (sha) => carrierDoc(iso(0), { producerBinding: binding(sha) });

  // (g1) binding ABSENT on an age-fresh carrier ⇒ exactly ONE spawn, promoted carrier binds current.
  const absent = identityRoot("ab-refresh-identity-absent-");
  writeCarrier(absent.root, carrierDoc(iso(1 * HOUR_MS))); // 1h < the 6h age threshold
  const beforeAbsent = fs.readFileSync(carrierPath(absent.root), "utf8");
  const fact1 = await runRound(absent.root, absent.producer({ doc: freshDoc(absent.sha) }));

  assert.equal(spawnLog(absent.logFile).length, 1, "⛔ 绑定缺失 ⇒ 即使年龄在阈值内也必须重测，且恰好一次");
  assert.equal(fact1.state, "verified");
  assert.equal(fact1.value.action, "refreshed");
  assert.equal(fact1.value.trigger, "producer-identity", "触发原因是生产者身份，而不是墙钟年龄");
  assert.equal(fact1.value.producerIdentity, "carrier-unbound");
  assert.equal(fact1.value.producerSha, absent.sha);
  assert.equal(fact1.value.carrierProducerSha, null);
  assert.equal(fact1.value.afterProducerSha, absent.sha);
  assert.match(fact1.reason, /producerBinding/);
  assert.notEqual(fs.readFileSync(carrierPath(absent.root), "utf8"), beforeAbsent);
  assert.equal(
    JSON.parse(fs.readFileSync(carrierPath(absent.root), "utf8")).producerBinding.producerSha,
    absent.sha,
    "提升后的生产载体确实绑定当前生产者 blob（不是「打算绑定」）",
  );

  // (g2) binding names a DIFFERENT 40-hex blob ⇒ same forced re-measure.
  const mismatch = identityRoot("ab-refresh-identity-mismatch-");
  const otherSha = "0".repeat(40);
  writeCarrier(mismatch.root, carrierDoc(iso(1 * HOUR_MS), { producerBinding: binding(otherSha) }));
  const fact2 = await runRound(mismatch.root, mismatch.producer({ doc: freshDoc(mismatch.sha) }));

  assert.equal(spawnLog(mismatch.logFile).length, 1);
  assert.equal(fact2.value.action, "refreshed");
  assert.equal(fact2.value.trigger, "producer-identity");
  assert.equal(fact2.value.producerIdentity, "mismatch");
  assert.equal(fact2.value.carrierProducerSha, otherSha);
  assert.equal(JSON.parse(fs.readFileSync(carrierPath(mismatch.root), "utf8")).producerBinding.producerSha, mismatch.sha);

  // (g3) binding still MATCHES ⇒ zero spawn (the age gate alone decides).
  const matching = identityRoot("ab-refresh-identity-match-");
  writeCarrier(matching.root, carrierDoc(iso(1 * HOUR_MS), { producerBinding: binding(matching.sha) }));
  const beforeMatch = fs.readFileSync(carrierPath(matching.root), "utf8");
  const fact3 = await runRound(matching.root, matching.producer({ doc: freshDoc(matching.sha) }));

  assert.equal(spawnLog(matching.logFile).length, 0, "⛔ 绑定仍匹配 ⇒ 零 spawn");
  assert.equal(fact3.state, "verified");
  assert.equal(fact3.value.action, "current");
  assert.equal(fact3.value.producerIdentity, "match");
  assert.equal(fact3.value.trigger, null, "载体是当前 ⇒ 不报触发原因");
  assert.equal(fs.readFileSync(carrierPath(matching.root), "utf8"), beforeMatch);

  // (g4) a fresh measurement that would STILL bind a stale producer is refused BEFORE the rename.
  const refusal = identityRoot("ab-refresh-identity-refusal-");
  writeCarrier(refusal.root, carrierDoc(iso(1 * HOUR_MS), { producerBinding: binding("0".repeat(40)) }));
  const beforeRefusal = fs.readFileSync(carrierPath(refusal.root), "utf8");
  const fact4 = await runRound(refusal.root, refusal.producer({ doc: freshDoc("1".repeat(40)) }));

  assert.equal(spawnLog(refusal.logFile).length, 1);
  assert.equal(fact4.state, "failed");
  assert.equal(fact4.value.action, "failed");
  assert.equal(fact4.value.producerReason, "producer-binding-stale");
  assert.equal(fs.readFileSync(carrierPath(refusal.root), "utf8"), beforeRefusal, "⛔ 拒绝提升 ⇒ 载体字节不变");

  // …and a fresh measurement carrying NO binding is refused for the same reason (the producer
  // cannot launder the very state AC-977 rejects into `refreshed`).
  const noBinding = identityRoot("ab-refresh-identity-nobinding-");
  writeCarrier(noBinding.root, carrierDoc(iso(1 * HOUR_MS)));
  const beforeNoBinding = fs.readFileSync(carrierPath(noBinding.root), "utf8");
  const fact5 = await runRound(noBinding.root, noBinding.producer({ doc: carrierDoc(iso(0)) }));

  assert.equal(fact5.value.action, "failed");
  assert.equal(fact5.value.producerReason, "producer-binding-missing");
  assert.equal(fs.readFileSync(carrierPath(noBinding.root), "utf8"), beforeNoBinding);

  // (g5) an UNREADABLE identity is `unavailable` — never `match`, and it does NOT force a spawn.
  const unknown = workspace("ab-refresh-identity-unknown-");
  writeCarrier(unknown.root, carrierDoc(iso(1 * HOUR_MS), { producerBinding: binding("0".repeat(40)) }));
  const factUnknown = await runRound(unknown.root, unknown.producer({ doc: carrierDoc(iso(0)) }));
  assert.equal(factUnknown.value.action, "current", "身份读不出的 temp 根回落到年龄闸，不伪造「需要重测」");
  assert.equal(factUnknown.value.producerIdentity, "unavailable");
  assert.equal(factUnknown.value.trigger, null);
  assert.equal(spawnLog(unknown.logFile).length, 0);
  const unreadable = readProducerIdentity(unknown.root);
  assert.equal(unreadable.state, "unreadable");
  assert.equal(classifyProducerIdentity(readProducerBindingBlock(carrierDoc(iso(0))), unreadable), "unavailable");
  assert.equal(producerIdentityForcesRemeasure("unavailable"), false);
  assert.equal(producerIdentityForcesRemeasure("match"), false);
  assert.equal(producerIdentityForcesRemeasure("mismatch"), true);
  assert.equal(producerIdentityForcesRemeasure("carrier-unbound"), true);
  assert.equal(producerIdentityForcesRemeasure("carrier-binding-malformed"), true);

  // (g6) the pre-existing arms keep their verdicts with the identity gate in place.
  //   • age > T with a CURRENT binding still re-measures — trigger `age`;
  const ageDue = identityRoot("ab-refresh-identity-agedue-");
  writeCarrier(ageDue.root, carrierDoc(iso(10 * HOUR_MS), { producerBinding: binding(ageDue.sha) }));
  const factAge = await runRound(ageDue.root, ageDue.producer({ doc: freshDoc(ageDue.sha) }));
  assert.equal(spawnLog(ageDue.logFile).length, 1);
  assert.equal(factAge.value.action, "refreshed");
  assert.equal(factAge.value.trigger, "age");

  //   • halt STILL suppresses the spawn when the identity alone makes the round due;
  const halted = identityRoot("ab-refresh-identity-halted-");
  writeCarrier(halted.root, carrierDoc(iso(1 * HOUR_MS)));
  const factHalt = await runRound(halted.root, halted.producer({ doc: freshDoc(halted.sha) }), { halted: true });
  assert.equal(factHalt.state, "not-evaluated");
  assert.equal(factHalt.value.action, "halted");
  assert.equal(factHalt.value.trigger, "producer-identity", "halted 读数仍点名为何本应重测");
  assert.equal(spawnLog(halted.logFile).length, 0);

  //   • the durable window still rate-limits a PERSISTENTLY stale identity;
  const windowed = identityRoot("ab-refresh-identity-window-");
  writeCarrier(windowed.root, carrierDoc(iso(1 * HOUR_MS)));
  const notEvaluated = { ...carrierDoc(iso(0)), evaluated: false, reason: "candidate-sample-too-small" };
  const first = await runRound(windowed.root, windowed.producer({ doc: notEvaluated }));
  assert.equal(first.value.action, "failed");
  assert.equal(spawnLog(windowed.logFile).length, 1);
  const second = await runRound(windowed.root, windowed.producer({ doc: freshDoc(windowed.sha) }));
  assert.equal(second.value.action, "not-due");
  assert.equal(second.value.trigger, "producer-identity");
  assert.equal(spawnLog(windowed.logFile).length, 1, "⛔ 身份变化也不得绕过频控（一次尝试只 spawn 一次）");

  //   • missing carrier / foreign schema keep their ZERO-spawn verdicts (identity IS readable here);
  const missing = identityRoot("ab-refresh-identity-missing-");
  const factMissing = await runRound(missing.root, missing.producer({ doc: freshDoc(missing.sha) }));
  assert.equal(factMissing.value.action, "no-carrier");
  assert.equal(spawnLog(missing.logFile).length, 0);

  const foreign = identityRoot("ab-refresh-identity-foreign-");
  writeCarrier(foreign.root, { schema: "someone.else-artifact", evaluated: true, candidate: { windowEnd: iso(1 * HOUR_MS) } });
  const factForeign = await runRound(foreign.root, foreign.producer({ doc: freshDoc(foreign.sha) }));
  assert.equal(factForeign.value.action, "foreign-schema");
  assert.equal(spawnLog(foreign.logFile).length, 0);
});

// ── (h) a NEW producer blob bypasses the durable window ONCE (AC-977 ⑤b) ───────────────────────
//
// Measured 2026-12-15T12:31:10.571Z on the production carrier: the producer source changed at
// 12:03:37Z, ⑤b answered `mismatch` (due), and ⑧ still turned the round into `action:"not-due"`
// because the last attempt was 56m inside the 120m interval — nothing spawned until 13:35Z. ⑤d
// already had the state-change bypass; ⑤b did not. These arms pin BOTH directions of the fix: a new
// blob MUST spawn in the same round, and the SAME blob MUST stay rate-limited (no duty cycle).

test("producer identity mismatch bypasses the durable attempt window once", async () => {
  const binding = (sha) => ({ producerPath: PRODUCER_REL, producerSha: sha, reason: null, rule: "fixture" });
  const staleSha = "0".repeat(40);
  /** Seed the durable window with the production reading: an attempt 56m ago (< 120m interval). */
  const seedWindow = (root) => {
    const lastRunPath = path.join(root, "routine-last-run.json");
    fs.writeFileSync(lastRunPath, JSON.stringify({ [ROUTINE_NAME]: ATTEMPT_56M_AGO() }), "utf8");
    return lastRunPath;
  };
  const failedDoc = () => ({ ...carrierDoc(iso(0)), evaluated: false, reason: "candidate-sample-too-small" });
  assert.equal(Math.round((Date.now() - ATTEMPT_56M_AGO()) / 60_000), 56, "种子就是生产读数：上次尝试 56m 前（< 120m interval）");

  // ① a NEW producer blob (the carrier binds a DIFFERENT sha) while the last attempt is still 56m
  //    inside the interval ⇒ the identity bypass fires: EXACTLY ONE spawn, `refreshed`, and the
  //    promoted carrier binds the blob on disk NOW.
  const fresh = identityRoot("ab-refresh-ident-bypass-");
  writeCarrier(fresh.root, carrierDoc(iso(1 * HOUR_MS), { producerBinding: binding(staleSha) })); // 1h < 6h threshold
  const freshLastRun = seedWindow(fresh.root);
  const fact1 = await runRound(fresh.root, fresh.producer({ doc: carrierDoc(iso(0), { producerBinding: binding(fresh.sha) }) }), { lastRunPath: freshLastRun });

  assert.equal(spawnLog(fresh.logFile).length, 1, "⛔ 新生产者 blob 即使上次尝试只在 56m 前也必须重测，且恰好一次");
  assert.equal(fact1.state, "verified");
  assert.equal(fact1.value.action, "refreshed");
  assert.equal(fact1.value.trigger, "producer-identity", "触发原因是生产者身份，而不是墙钟年龄");
  assert.equal(fact1.value.producerIdentity, "mismatch");
  assert.equal(fact1.value.producerSha, fresh.sha);
  assert.equal(fact1.value.carrierProducerSha, staleSha);
  assert.equal(
    JSON.parse(fs.readFileSync(carrierPath(fresh.root), "utf8")).producerBinding.producerSha,
    fresh.sha,
    "提升后的载体确实绑定当前生产者 blob（不是「打算绑定」）",
  );

  // ② the SAME blob on the next round ⇒ the ordinary interval applies again: `not-due`, zero extra
  //    spawn. The producer FAILS here so the stale carrier survives the attempt — the hardest case
  //    for the storm bound: a persistently mismatched carrier must never become a duty cycle.
  const capped = identityRoot("ab-refresh-ident-capped-");
  writeCarrier(capped.root, carrierDoc(iso(1 * HOUR_MS), { producerBinding: binding(staleSha) }));
  const cappedLastRun = seedWindow(capped.root);
  const first = await runRound(capped.root, capped.producer({ doc: failedDoc() }), { lastRunPath: cappedLastRun });
  assert.equal(first.value.action, "failed", "生产者失败 ⇒ 载体不变，读数如实");
  assert.equal(spawnLog(capped.logFile).length, 1);
  const second = await runRound(capped.root, capped.producer({ doc: failedDoc() }), { lastRunPath: cappedLastRun });
  assert.equal(second.value.action, "not-due", "⛔ 同一 blob 的重复失配回到 120m 限速");
  assert.equal(second.value.trigger, "producer-identity", "not-due 的读数仍点名身份闸");
  assert.match(second.reason, /within the 120m interval — nothing spawned/, "同一 blob 回到 120m 限速（生产形态：上次尝试 56m 前）");
  assert.equal(spawnLog(capped.logFile).length, 1, "⛔ 同一个 blob 只 spawn 一次");

  // ③ the on-disk producer blob changes AGAIN (the next commit) ⇒ a NEW observation ⇒ bypasses once
  //    more: cumulative spawn 2, even though the interval still has not expired.
  const nextSha = rewriteProducerSource(capped.root, "// fixture producer source v2 — a later commit\n");
  assert.notEqual(nextSha, capped.sha, "生产者 blob 确实变了（不是同一个 sha 的重放）");
  const third = await runRound(capped.root, capped.producer({ doc: failedDoc() }), { lastRunPath: cappedLastRun });
  assert.equal(third.value.producerSha, nextSha);
  assert.equal(third.value.producerIdentity, "mismatch");
  assert.equal(third.value.action, "failed", "生产者仍失败 ⇒ 载体不变");
  assert.equal(spawnLog(capped.logFile).length, 2, "新 blob ⇒ 再越过一次频控（累计 2 次 spawn）");

  // ④ the carrier binds the blob on disk NOW ⇒ `current`, zero spawn (the age gate alone: 1h < 6h).
  const matched = identityRoot("ab-refresh-ident-matched-");
  writeCarrier(matched.root, carrierDoc(iso(1 * HOUR_MS), { producerBinding: binding(matched.sha) }));
  const matchedLastRun = seedWindow(matched.root);
  const fact4 = await runRound(matched.root, matched.producer({ doc: carrierDoc(iso(0), { producerBinding: binding(matched.sha) }) }), { lastRunPath: matchedLastRun });
  assert.equal(fact4.state, "verified");
  assert.equal(fact4.value.action, "current");
  assert.equal(fact4.value.producerIdentity, "match");
  assert.equal(fact4.value.trigger, null, "载体是当前 ⇒ 不报触发原因");
  assert.equal(spawnLog(matched.logFile).length, 0, "⛔ 身份一致 ⇒ 零 spawn");

  // The bypass bookkeeping is EXACTLY two sibling keys, and the stamp is the LAST blob acted on —
  // the shared durable-window map never grows one key per blob (DoD: spawn 风暴界).
  const map = JSON.parse(fs.readFileSync(cappedLastRun, "utf8"));
  const identityKeys = Object.keys(map).filter((k) => k.includes("producer_identity"));
  assert.deepEqual(identityKeys.sort(), [`${ROUTINE_NAME}@producer_identity`, `${ROUTINE_NAME}@producer_identity@attempt`]);
  const stamped = readProducerIdentityAttempt(cappedLastRun);
  assert.equal(stamped.signature, producerIdentitySignature("mismatch", nextSha));
  assert.ok(typeof stamped.ts === "number" && stamped.ts > 0, "尝试时间戳与签名同处");
  assert.equal(producerIdentityBypassesWindow(stamped, producerIdentitySignature("mismatch", capped.sha)), true, "旧 blob 不再是「刚做过的那一个」⇒ 可再越过");
  assert.equal(producerIdentityBypassesWindow(stamped, stamped.signature), false, "刚做过的 blob ⇒ 受频控");

  // `unavailable` / `match` carry NO signature — "could not judge" and "judged current" must never
  // fabricate a due-ness (hard rule 3b).
  assert.equal(producerIdentitySignature("unavailable", null), null);
  assert.equal(producerIdentitySignature("match", matched.sha), null);
  for (const state of ["mismatch", "carrier-unbound", "carrier-binding-malformed"]) {
    assert.match(producerIdentitySignature(state, capped.sha), new RegExp(`^producerIdentity=${state} producerSha=${capped.sha}$`));
  }
});

// ── the threshold inequality (AC2) ──────────────────────────────────────────────────────────────

test("AC2 — T + I/60 + W <= 18h holds for the defaults, and the predicate is FALSIFIABLE", () => {
  assert.equal(DEFAULT_MAX_AGE_HOURS, 6);
  assert.equal(DEFAULT_INTERVAL_MINUTES, 120);
  assert.ok(Math.abs(PRODUCER_WALLCLOCK_HOURS - 34.7 / 3600) < 1e-9, "W is the MEASURED 34.7s");
  const budget = refreshBudgetHours({
    maxAgeHours: DEFAULT_MAX_AGE_HOURS,
    intervalMinutes: DEFAULT_INTERVAL_MINUTES,
    producerWallclockHours: PRODUCER_WALLCLOCK_HOURS,
  });
  assert.ok(budget <= THRESHOLD_BUDGET_HOURS, `T + I/60 + W = ${budget}h must be <= ${THRESHOLD_BUDGET_HOURS}h`);
  assert.ok(Math.abs(budget - 8.009722) < 0.001, `defaults give 6 + 2 + 0.0096 = 8.01h, got ${budget}`);

  // The falsification arm: move EITHER default past the budget and the SAME predicate must go red —
  // otherwise the inequality is a restated constant, not a check (hard rule 4).
  assert.equal(withinThresholdBudget({ maxAgeHours: 20, intervalMinutes: 120, producerWallclockHours: PRODUCER_WALLCLOCK_HOURS }), false);
  assert.equal(withinThresholdBudget({ maxAgeHours: 6, intervalMinutes: 1200, producerWallclockHours: PRODUCER_WALLCLOCK_HOURS }), false);
  assert.equal(withinThresholdBudget({ maxAgeHours: 6, intervalMinutes: 120, producerWallclockHours: 12 }), false);

  // …and PRODUCER_WALLCLOCK_HOURS must carry its measured source value in the module, not just
  // the number here: a future "34.7s" that drifts silently would re-open the 24h hole.
  const src = fs.readFileSync(MODULE_PATH, "utf8");
  assert.match(src, /34\.7s = 0\.0096h/, "PRODUCER_WALLCLOCK_HOURS comment carries the measured 34.7s ⇒ 0.0096h");
});

test("AC2 — a config that would break the budget is REFUSED (fail-closed, observable)", () => {
  const ok = parseThroughputAbRefreshSection({ enabled: true, interval: "interval:120m", max_age_hours: 6 });
  assert.equal(ok.error, null);
  assert.deepEqual(ok.config, { enabled: true, intervalMinutes: 120, maxAgeHours: 6 });

  const tooStale = parseThroughputAbRefreshSection({ enabled: true, max_age_hours: 20 });
  assert.ok(tooStale.config === null && tooStale.error, "max_age_hours=20 breaks T + I/60 + W <= 18h");
  assert.match(tooStale.error, /budget/);

  const belowFloor = parseThroughputAbRefreshSection({ enabled: true, interval: "interval:1m" });
  assert.ok(belowFloor.error && /floor/.test(belowFloor.error));

  const badEnabled = parseThroughputAbRefreshSection({ interval: "interval:120m" });
  assert.ok(badEnabled.error && /boolean 'enabled'/.test(badEnabled.error));
});

// ── the routine really is in the driver's table (AC3) ──────────────────────────────────────────

test("AC3 — qualityGateRoutines contains `throughput-ab-refresh`; without the option the table is EXACTLY the four base routines", () => {
  const root = tmp("ab-refresh-table-");
  writeCarrier(root, carrierDoc(iso(60_000)));
  const assembled = throughputAbRefreshRoutineFromConfig(root);
  assert.ok(assembled.routine, "carrier exists ⇒ DEFAULT-ON assembly");
  assert.equal(assembled.routine.name, ROUTINE_NAME);
  assert.equal(assembled.routine.schedule.kind, "interval");
  assert.equal(assembled.routine.schedule.minutes, DEFAULT_INTERVAL_MINUTES);

  const base = {
    planCmd: null, judgeArgv: null, judgmentCmd: null, resourceGateArgv: null,
    identityCmd: null, lineageCmd: null, deletionCmd: null, archJudgeArgv: null,
    poolJudgeIntervalMinutes: 10, judgmentIntervalMinutes: 30, archReviewIntervalMinutes: 60,
    packagingCheckCmd: null, packagingGapWorkerCmd: null, packagingGapWorkerTimeoutMs: 900_000,
    packagingHygieneIntervalMinutes: 60,
    archGapWorkerCmd: null, archGapWorkerTimeoutMs: 900_000,
  };
  const withRoutine = qualityGateRoutines(root, { ...base, throughputAbRefreshRoutine: assembled.routine });
  assert.ok(withRoutine.map((r) => r.name).includes("throughput-ab-refresh"), "例程真的进了 driver 的例程表");

  const without = qualityGateRoutines(root, base);
  assert.deepEqual(
    without.map((r) => r.name),
    ["pool-quality-judge", "judgment-consumer-check", "architecture-review", "packaging-hygiene"],
    "负控制：未装配 ⇒ 例程表逐条不变（AC144 的「恰好四条」仍成立）",
  );
});

test("AC3 — no carrier and no section ⇒ NO routine (off by default); declared-but-disabled ⇒ observable, zero spawn", async () => {
  const empty = tmp("ab-refresh-off-");
  assert.equal(throughputAbRefreshRoutineFromConfig(empty).routine, null, "既无载体也未声明 ⇒ 不装配");

  const root = tmp("ab-refresh-disabled-");
  writeCarrier(root, carrierDoc(iso(10 * HOUR_MS)));
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), "loop:\n  throughput_ab_refresh:\n    enabled: false\n", "utf8");
  const read = readThroughputAbRefreshConfig(root);
  assert.equal(read.present, true);
  assert.equal(read.config.enabled, false);
  const routine = buildThroughputAbRefreshRoutine(root, read);
  const logFile = path.join(root, "spawn.log");
  const facts = await routine.run({ halted: false });
  assert.equal(facts.length, 1);
  assert.equal(facts[0].state, "not-evaluated");
  assert.equal(facts[0].value.action, "disabled");
  assert.equal(facts[0].value.outcome, "disabled", "typed outcome stamped");
  assert.equal(spawnLog(logFile).length, 0);

  // The assembly line must not print the same sentence for absent / disabled / malformed / running.
  const absent = formatThroughputAbRefreshAssembly({ present: false, carrierPresent: false, error: null, enabled: false, intervalMinutes: DEFAULT_INTERVAL_MINUTES });
  const disabled = formatThroughputAbRefreshAssembly({ present: true, carrierPresent: true, error: null, enabled: false, intervalMinutes: DEFAULT_INTERVAL_MINUTES });
  const bad = formatThroughputAbRefreshAssembly({ present: true, carrierPresent: true, error: "FAIL-CLOSED: x", enabled: true, intervalMinutes: DEFAULT_INTERVAL_MINUTES });
  const running = formatThroughputAbRefreshAssembly({ present: false, carrierPresent: true, error: null, enabled: true, intervalMinutes: DEFAULT_INTERVAL_MINUTES });
  assert.equal(new Set([absent, disabled, bad, running]).size, 4, "四种装配态在启动日志里不同形（硬规则 3b/9）");
});

// ── the durable attempt window (no spawn storm) ────────────────────────────────────────────────

test("durable window — a failed attempt advances it, so the NEXT round is `not-due` (zero extra spawn)", async () => {
  const { root, producer, logFile } = workspace("ab-refresh-window-");
  writeCarrier(root, carrierDoc(iso(10 * HOUR_MS)));
  const notEvaluated = { schema: CARRIER_SCHEMA, evaluated: false, reason: "candidate-sample-too-small", candidate: { windowEnd: iso(60_000) } };

  const first = await runRound(root, producer({ doc: notEvaluated }));
  assert.equal(first.value.action, "failed");
  assert.equal(spawnLog(logFile).length, 1);

  const second = await runRound(root, producer({ doc: notEvaluated }));
  assert.equal(second.value.action, "not-due", "interval 内的第二次判定不得再 spawn（否则失败的 35s 生产者会变成 duty cycle）");
  assert.equal(spawnLog(logFile).length, 1, "⛔ 一次尝试只 spawn 一次");
  assert.equal(second.value.outcome, "not-due");
});

test("halted — the spawn is suppressed (observation keeps running)", async () => {
  const { root, producer, logFile } = workspace("ab-refresh-halted-");
  writeCarrier(root, carrierDoc(iso(10 * HOUR_MS)));
  const fact = await runRound(root, producer({ doc: carrierDoc(iso(0)) }), { halted: true });
  assert.equal(fact.state, "not-evaluated");
  assert.equal(fact.value.action, "halted");
  assert.equal(spawnLog(logFile).length, 0);
});

// ── producer resolution + the AC4 source greps ─────────────────────────────────────────────────

test("AC4 — the producer resolves through the kernel sibling (never a workspace-root path literal)", () => {
  const argv = resolveProducerArgv();
  assert.ok(Array.isArray(argv) && argv.length > 0, "kernel sibling resolvable");
  assert.ok(
    /plugin[\\/]scripts[\\/]throughput-ab\.(ts|js)$/.test(argv[argv.length - 1]),
    `sibling path ends with plugin/scripts/throughput-ab.ts|js, got ${argv[argv.length - 1]}`,
  );
  assert.ok(!argv.includes("--experimental-strip-types") || /\.ts$/.test(argv[argv.length - 1]), "installed bundle runs without the strip-types flag");

  const src = fs.readFileSync(MODULE_PATH, "utf8");
  const siblingCalls = src.split("\n").filter((l) => l.includes('kernelSiblingArgv("throughput-ab.ts"')).length;
  assert.equal(siblingCalls, 1, "exactly ONE kernelSiblingArgv(\"throughput-ab.ts\") call — the single resolution point");
  assert.equal(src.includes("<root>/plugin/scripts/throughput-ab"), false, "⛔ no workspace-root path literal");
  assert.ok(src.includes(PRODUCER_SIBLING), "the sibling name is a single named constant");
});

// ── the carrier read is five-valued, not boolean (hard rule 3) ─────────────────────────────────

test("readThroughputAbCarrier — ok / missing / unreadable / foreign-schema are DISTINCT states", () => {
  const root = tmp("ab-refresh-read-");
  assert.equal(readThroughputAbCarrier(root).state, "missing");
  assert.equal(readThroughputAbCarrier(root).reason, "no-carrier");

  writeCarrier(root, carrierDoc(iso(0)));
  const ok = readThroughputAbCarrier(root);
  assert.equal(ok.state, "ok");
  assert.equal(ok.reason, null);
  assert.equal(ok.windowEnd, JSON.parse(fs.readFileSync(carrierPath(root), "utf8")).candidate.windowEnd);

  writeCarrier(root, { schema: "x", candidate: { windowEnd: iso(0) } });
  assert.equal(readThroughputAbCarrier(root).state, "foreign-schema");

  fs.writeFileSync(carrierPath(root), "[]", "utf8");
  assert.equal(readThroughputAbCarrier(root).state, "unreadable");
});
