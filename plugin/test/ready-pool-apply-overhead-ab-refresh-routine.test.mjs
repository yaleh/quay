// @test-group engine
// plugin/test/ready-pool-apply-overhead-ab-refresh-routine.test.mjs — task
// gap-meta-ready-pool-apply-overhead-ab-refresh-routine (GOAL-921 / AC-1000).
//
// THE GAP THIS FILE EXISTS FOR: AC-995 / AC-996 / AC-1000 evaluate
// `.quay/ready-pool-apply-overhead-ab.json` every round. The re-runnable generator exists
// (`scripts/ready-pool-apply-overhead-ab.mjs`), but until this change NOTHING invoked it on a
// cadence: both producer tasks were already `done`, so no future dispatch would re-run them, and the
// carrier is gitignored runtime state. The criteria therefore read `not-evaluated` (exit 3) forever
// — two `done` tasks standing where a mechanism should be.
//
// The arms, each able to take a FALSE value (a test that cannot fail is not a test):
//   A  TRACKED WITNESS — `plugin/probes/ready-pool-apply-overhead-ab.md` is git-TRACKED, parses via
//      `readProbeSpec`, names the standing producer module AND the carrier, and the producer constant
//      (`PRODUCED_BY`) is exactly the spec's basename (AC-1000 resolves `plugin/probes/<producedBy>.md`).
//   B  THE CARRIER DECLARES ITS PRODUCER — the generator's own binding builder emits
//      `producerBinding {producedBy, producedAt, intervalMinutes}` with the identity/cadence/schema the
//      routine reads, and the two producers' constants are PINNED to each other (the mjs/ts mirror).
//   C  ASSEMBLY — a workspace whose TRACKED goal criterion reads the carrier assembles the routine and
//      the driver's table carries it.
//   D  NEGATIVE CONTROL for C — the same fixture WITHOUT the demand assembles nothing (routine null,
//      no table entry). Without this arm, C would be true even if assembly were unconditional.
//   E  ONE ROUND PRODUCES THE CARRIER — a fixture with no carrier: the table entry's `run()` invokes
//      the generator (seam), validates the staging document, promotes it, and the carrier AC-1000
//      reads is now present with a valid binding. The staging file is gone.
//   F  "CURRENT" IS A READING — a fresh, correctly-bound carrier ⇒ `verified`/`current` and ZERO spawns.
//      The same carrier is then aged past its cadence ⇒ the round spawns. (One arm without the other
//      would let a routine that never runs pass, or a routine that always runs pass.)
//   G  A FAILED PRODUCER DOES NOT TOUCH THE CARRIER — non-zero exit ⇒ `failed`, the incumbent bytes
//      are BIT-IDENTICAL, and the staging file is removed.
//   H  A MEASUREMENT THAT WOULD NOT SATISFY AC-1000 IS NOT PROMOTED — the producer exits 0 but its
//      document declares no binding (or another producer) ⇒ `failed`, carrier untouched.
//   I  HALF A MECHANISM IS NOT A MECHANISM — the witness spec is absent ⇒ `failed:probe-spec-absent`
//      with ZERO spawns (re-measuring what the criterion would refuse is not an observation).
//   J  GATES THAT DO NOT SHARE A SHAPE — disabled / halted / stopped-at-head / spent-floor are four
//      DIFFERENT answers, none of them `verified`, none of them a spawn.
//   K  A STOPPED ROUND WRITES NOTHING — the signal fires after the producer settled ⇒
//      `not-evaluated` (`stopped-mid-round`), the carrier is untouched, no staging is left behind.
//
// Run: scripts/test.sh plugin/test/ready-pool-apply-overhead-ab-refresh-routine.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";
import { readProbeSpec } from "../scripts/read-probe-spec.ts";
import { qualityGateRoutines } from "../scripts/quality-gate-driver.ts";
import {
  CARRIER_REL,
  CARRIER_SCHEMA,
  CHECK_INTERVAL_MINUTES,
  DEFAULT_BEFORE_REV,
  DEFAULT_INTERVAL_MINUTES,
  PRODUCED_BY,
  PRODUCER_REPO_REL,
  PROBE_SPEC_REL,
  ROUTINE_NAME,
  STAGING_REL,
  judgeCarrier,
  readCarrier,
  readProducerBinding,
  readyPoolApplyOverheadAbRefreshRoutineFromConfig,
  parseReadyPoolApplyOverheadAbRefreshSection,
  runReadyPoolApplyOverheadAbRefresh,
} from "../scripts/ready-pool-apply-overhead-ab-refresh-routine.ts";
// The demand judgement is the SHARED reader (goal-carrier-demand.ts), bound here to this routine's
// carrier exactly as the routine itself binds it — semantic-dedup-scan finding
// `carrier-demand-reader-triplicate` (⛔ no per-module copy of the three-state judgement).
import { readGoalCarrierDemand } from "../scripts/goal-carrier-demand.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const GENERATOR_REL = "scripts/ready-pool-apply-overhead-ab.mjs";
const producerMod = await import(pathToFileURL(path.join(REPO_ROOT, GENERATOR_REL)).href);

const MINUTE = 60_000;
const NOW = Date.parse("2026-12-19T15:00:00.000Z");
const iso = (ms) => new Date(ms).toISOString();

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────

/** A fixture workspace with `.quay/`, an optional tracked demand in `goals/`, an optional config
 *  section, and an optional witness spec (the routine requires it before spawning). */
function makeWorkspace({ demand = true, config = null, spec = true, carrier = null } = {}) {
  const root = makeTmpDir("ready-pool-ab-refresh-");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  if (demand) {
    fs.writeFileSync(
      path.join(root, "goals", "AC-900-fixture.md"),
      [
        "---",
        "id: AC-900",
        "title: fixture criterion that reads the ready-pool A/B carrier",
        "status: active",
        "kind: criterion",
        "goal: GOAL-921",
        `criterion: "node -e \\"require('fs').statSync('${CARRIER_REL}')\\""`,
        "---",
        "",
        "fixture body",
        "",
      ].join("\n"),
      "utf8",
    );
  }
  if (spec) {
    fs.mkdirSync(path.join(root, "plugin", "probes"), { recursive: true });
    fs.writeFileSync(path.join(root, PROBE_SPEC_REL), "---\ninstrument: none\nfallback: none\n---\nfixture witness\n", "utf8");
  }
  if (config !== null) fs.writeFileSync(path.join(root, ".quay", "config.yml"), config, "utf8");
  if (carrier !== null) fs.writeFileSync(path.join(root, CARRIER_REL), JSON.stringify(carrier, null, 2), "utf8");
  return root;
}

/** A carrier document as the generator writes it (`producerBinding` bound to this producer). */
function carrierDoc({ producedAtMs = NOW - 60 * MINUTE, intervalMinutes = DEFAULT_INTERVAL_MINUTES, producedBy = PRODUCED_BY } = {}) {
  return {
    schema: CARRIER_SCHEMA,
    task: "gap-ready-pool-apply-overhead-ab-rerunnable-carrier",
    at: iso(producedAtMs),
    producerBinding: {
      producedBy,
      producedAt: iso(producedAtMs),
      intervalMinutes,
      producerScript: GENERATOR_REL,
      probeSpec: PROBE_SPEC_REL,
    },
    before: { rev: "6984e4a5e", git_spawns: 7239, wall_ms: 31179 },
    after: { rev: "4f36b8ea3", git_spawns: 27, wall_ms: 969 },
    parity: { keys_compared: 8, mismatches: 0 },
  };
}

/** The already-parsed config read the round consumes (the injection discipline: the round never
 *  reads `.quay/config.yml` itself). */
const configRead = (over = {}) => ({
  present: true,
  config: { enabled: true, intervalMinutes: DEFAULT_INTERVAL_MINUTES, beforeRev: DEFAULT_BEFORE_REV, ...over },
  error: null,
});

/** A producer seam that writes a VALID staging document and records every invocation. */
function fakeProducer({ doc = carrierDoc({ producedAtMs: NOW }), exitCode = 0, stderr = "", afterSettle = null } = {}) {
  const calls = [];
  const run = (request) => {
    calls.push(request);
    if (doc !== null) fs.writeFileSync(request.outPath, JSON.stringify(doc, null, 2), "utf8");
    if (typeof afterSettle === "function") afterSettle();
    return { exitCode, signal: null, error: null, stdout: "{}", stderr, elapsedMs: 1234 };
  };
  return { calls, run };
}

const baseOpts = (root, over = {}) => ({
  root,
  read: configRead(),
  now: () => NOW,
  lastRunPath: path.join(root, ".quay", "routine-last-run.json"),
  resolveRev: () => "6984e4a5e2357513835377c3203590f9a3c8eeb1",
  // The REAL witness check, scoped to the fixture root (⛔ not `() => true`: arm I would pass by
  // construction, and a witness face that is never actually consulted is the defect this file tests).
  probeSpecExists: (r) => fs.existsSync(path.join(r, PROBE_SPEC_REL)),
  ...over,
});

const readJson = (root, rel) => JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));
const exists = (root, rel) => fs.existsSync(path.join(root, rel));

// ── A: the TRACKED witness face ─────────────────────────────────────────────────────────────────
test("A — plugin/probes/<PRODUCED_BY>.md is TRACKED, parses, and names the standing producer + carrier", () => {
  const specPath = path.join(REPO_ROOT, PROBE_SPEC_REL);
  assert.ok(fs.existsSync(specPath), `the witness face must exist: ${PROBE_SPEC_REL}`);
  assert.equal(PROBE_SPEC_REL, `plugin/probes/${PRODUCED_BY}.md`, "AC-1000 resolves plugin/probes/<producerBinding.producedBy>.md — the two must be the same name");

  // A tracked file, not merely a file on disk: a task branch can carry it; .quay/config.yml cannot.
  const tracked = spawnSync("git", ["-C", REPO_ROOT, "ls-files", "--error-unmatch", PROBE_SPEC_REL], { encoding: "utf8" });
  assert.equal(tracked.status, 0, `the witness face must be TRACKED in git: ${PROBE_SPEC_REL} (stderr ${tracked.stderr ?? ""})`);

  const spec = readProbeSpec(PRODUCED_BY, path.join(REPO_ROOT, "plugin"));
  assert.equal(typeof spec.instrument, "string");
  assert.ok(spec.instrument.length > 0, "instrument must be declared — readProbeSpec fails closed without it");
  assert.match(spec.objective, new RegExp(ROUTINE_NAME), "the spec must name the routine that produces the carrier");
  assert.match(spec.objective, new RegExp(GENERATOR_REL.replace(/[.]/g, "\\.")), "the spec must name the generator the routine spawns");
  assert.match(spec.objective, new RegExp(CARRIER_REL.replace(/[.]/g, "\\.")), "the spec must name the carrier it witnesses");
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts")), "the named routine module must exist");
  assert.ok(fs.existsSync(path.join(REPO_ROOT, PRODUCER_REPO_REL)), `the named generator must exist: ${PRODUCER_REPO_REL}`);
});

// ── B: the carrier declares its producer (the mjs ⇄ ts mirror is PINNED) ────────────────────────
test("B — the generator's producerBinding carries the identity/cadence/schema the routine reads", () => {
  const binding = producerMod.buildProducerBinding(240, "2026-12-19T00:00:00.000Z");
  assert.deepEqual(
    { producedBy: binding.producedBy, producedAt: binding.producedAt, intervalMinutes: binding.intervalMinutes },
    { producedBy: PRODUCED_BY, producedAt: "2026-12-19T00:00:00.000Z", intervalMinutes: 240 },
  );
  assert.equal(binding.probeSpec, PROBE_SPEC_REL);

  // The pinned mirror: the generator and the routine must agree on identity, spec path, schema and
  // the DEFAULT cadence (AC-1000 ages the carrier against the routine's own number, so a drifted
  // generator default would publish a budget the mechanism never keeps).
  assert.equal(producerMod.PRODUCED_BY, PRODUCED_BY);
  assert.equal(producerMod.PROBE_SPEC_REL, PROBE_SPEC_REL);
  assert.equal(producerMod.SCHEMA, CARRIER_SCHEMA);
  assert.equal(producerMod.DEFAULT_PRODUCER_INTERVAL_MINUTES, DEFAULT_INTERVAL_MINUTES);

  // A binding that cannot declare a cadence must THROW, not be written as a document that looks bound.
  assert.throws(() => producerMod.buildProducerBinding(0), /positive/);
  assert.throws(() => producerMod.buildProducerBinding(60, "not-a-date"), /parseable/);
});

// ── C / D: assembly, and its negative control ───────────────────────────────────────────────────
test("C — a tracked demand assembles the routine and the driver's table carries it", () => {
  const root = makeWorkspace();
  const demand = readGoalCarrierDemand(root, CARRIER_REL);
  assert.equal(demand.state, "present", `the fixture's tracked criterion must be the assembly input, got ${JSON.stringify(demand)}`);
  assert.deepEqual(demand.files, ["AC-900-fixture.md"]);

  const assembled = readyPoolApplyOverheadAbRefreshRoutineFromConfig(root);
  assert.ok(assembled.routine, "a tracked demand ⇒ default-assembled (no config section needed)");
  assert.equal(assembled.routine.name, ROUTINE_NAME);
  assert.equal(assembled.enabled, true);
  assert.equal(assembled.intervalMinutes, DEFAULT_INTERVAL_MINUTES);

  const routines = qualityGateRoutines(root, {
    planCmd: null, judgeArgv: null, judgmentCmd: null, resourceGateArgv: null,
    identityCmd: null, lineageCmd: null, deletionCmd: null, archJudgeArgv: null,
    poolJudgeIntervalMinutes: 10, judgmentIntervalMinutes: 30, archReviewIntervalMinutes: 60,
    packagingCheckCmd: null, packagingGapWorkerCmd: null, packagingGapWorkerTimeoutMs: 900_000,
    packagingHygieneIntervalMinutes: 60,
    archGapWorkerCmd: null, archGapWorkerTimeoutMs: 900_000,
    readyPoolApplyOverheadAbRefreshRoutine: assembled.routine,
  });
  const entry = routines.find((r) => r.name === ROUTINE_NAME);
  assert.ok(entry, `the driver's routine table must carry "${ROUTINE_NAME}"`);
  assert.equal(typeof entry.run, "function");
  assert.equal(entry.schedule.kind, "interval");
  // TWO CLOCKS, pinned: the round runs on the cheap check clock; the carrier declares the freshness
  // cadence. Asserting `minutes === DEFAULT_INTERVAL_MINUTES` here would silently merge them.
  assert.equal(entry.schedule.minutes, CHECK_INTERVAL_MINUTES);
  assert.notEqual(CHECK_INTERVAL_MINUTES, DEFAULT_INTERVAL_MINUTES, "the check clock and the freshness cadence must be separate quantities");
});

test("D — NEGATIVE CONTROL: without a tracked demand nothing is assembled (C is not unconditional)", () => {
  const root = makeWorkspace({ demand: false });
  const demand = readGoalCarrierDemand(root, CARRIER_REL);
  assert.equal(demand.state, "absent");
  const assembled = readyPoolApplyOverheadAbRefreshRoutineFromConfig(root);
  assert.equal(assembled.routine, null);
  assert.equal(assembled.present, false);
  const routines = qualityGateRoutines(root, {
    planCmd: null, judgeArgv: null, judgmentCmd: null, resourceGateArgv: null,
    identityCmd: null, lineageCmd: null, deletionCmd: null, archJudgeArgv: null,
    poolJudgeIntervalMinutes: 10, judgmentIntervalMinutes: 30, archReviewIntervalMinutes: 60,
    packagingCheckCmd: null, packagingGapWorkerCmd: null, packagingGapWorkerTimeoutMs: 900_000,
    packagingHygieneIntervalMinutes: 60,
    archGapWorkerCmd: null, archGapWorkerTimeoutMs: 900_000,
  });
  assert.equal(routines.find((r) => r.name === ROUTINE_NAME), undefined);
});

test("D2 — a prose mention of the carrier is NOT a reader; a disabled section is OBSERVABLE", () => {
  const proseOnly = makeWorkspace({ demand: false });
  fs.writeFileSync(
    path.join(proseOnly, "goals", "AC-901-prose.md"),
    ["---", "id: AC-901", "status: active", "kind: criterion", "goal: GOAL-921", 'criterion: "true"', "---", "", `See ${CARRIER_REL} for context.`, ""].join("\n"),
    "utf8",
  );
  assert.equal(readGoalCarrierDemand(proseOnly, CARRIER_REL).state, "absent", "a mention outside the criterion is not a reader (硬规则 2)");

  const disabled = makeWorkspace({ demand: false, config: "loop:\n  ready_pool_apply_overhead_ab_refresh:\n    enabled: false\n" });
  const assembled = readyPoolApplyOverheadAbRefreshRoutineFromConfig(disabled);
  assert.ok(assembled.routine, "a declared section is ALWAYS assembled — 「不跑」 must be observable");
  assert.equal(assembled.enabled, false);
});

test("C3 — the section grammar: default cadence, explicit cadence, floor, before_rev, bad types", () => {
  const enabledDefault = parseReadyPoolApplyOverheadAbRefreshSection({ enabled: true });
  assert.equal(enabledDefault.error, null);
  assert.equal(enabledDefault.config.intervalMinutes, DEFAULT_INTERVAL_MINUTES);
  assert.equal(enabledDefault.config.beforeRev, DEFAULT_BEFORE_REV);

  const explicit = parseReadyPoolApplyOverheadAbRefreshSection({ enabled: true, interval: "interval:120m", before_rev: "abc123" });
  assert.deepEqual(explicit.config, { enabled: true, intervalMinutes: 120, beforeRev: "abc123" });

  assert.match(parseReadyPoolApplyOverheadAbRefreshSection({ enabled: true, interval: "interval:5m" }).error, /below the 60m floor/);
  assert.match(parseReadyPoolApplyOverheadAbRefreshSection({ enabled: true, before_rev: "" }).error, /before_rev/);
  assert.match(parseReadyPoolApplyOverheadAbRefreshSection({ interval: "interval:120m" }).error, /boolean 'enabled'/);
  assert.equal(parseReadyPoolApplyOverheadAbRefreshSection({ enabled: false }).config.enabled, false);
});

// ── the carrier reading: three states + the binding as its own state ────────────────────────────
test("R — readCarrier distinguishes absent / unreadable / ok, and unbound / malformed / bound", () => {
  const root = makeWorkspace({ demand: false });
  assert.equal(readCarrier(root).state, "absent");

  fs.writeFileSync(path.join(root, CARRIER_REL), "{ not json", "utf8");
  assert.equal(readCarrier(root).state, "unreadable");

  fs.writeFileSync(path.join(root, CARRIER_REL), JSON.stringify({ schema: CARRIER_SCHEMA }), "utf8");
  assert.equal(readCarrier(root).binding.state, "unbound");

  fs.writeFileSync(path.join(root, CARRIER_REL), JSON.stringify({ schema: CARRIER_SCHEMA, producerBinding: { producedBy: "", producedAt: iso(NOW), intervalMinutes: 12 } }), "utf8");
  assert.equal(readCarrier(root).binding.state, "malformed");

  fs.writeFileSync(path.join(root, CARRIER_REL), JSON.stringify({ schema: CARRIER_SCHEMA, producerBinding: { producedBy: PRODUCED_BY, producedAt: "nope", intervalMinutes: 12 } }), "utf8");
  assert.equal(readCarrier(root).binding.state, "malformed");

  fs.writeFileSync(path.join(root, CARRIER_REL), JSON.stringify(carrierDoc()), "utf8");
  const ok = readCarrier(root);
  assert.equal(ok.state, "ok");
  assert.equal(ok.binding.state, "bound");
  assert.equal(ok.binding.intervalMinutes, DEFAULT_INTERVAL_MINUTES);
  assert.equal(readProducerBinding({}).state, "unbound");
});

test("R2 — judgeCarrier: current requires a POSITIVE reading of every field (an unreadable timestamp is not fresh)", () => {
  const ok = readCarrier(makeWorkspace({ demand: false, carrier: carrierDoc() }));
  const fresh = judgeCarrier(ok, NOW, DEFAULT_INTERVAL_MINUTES);
  assert.equal(fresh.current, true);
  assert.equal(fresh.trigger, null);

  const stale = judgeCarrier(ok, NOW + DEFAULT_INTERVAL_MINUTES * MINUTE + 1, DEFAULT_INTERVAL_MINUTES);
  assert.equal(stale.current, false);
  assert.equal(stale.trigger, "stale");

  const wrongProducer = judgeCarrier(readCarrier(makeWorkspace({ demand: false, carrier: carrierDoc({ producedBy: "someone-else" }) })), NOW, DEFAULT_INTERVAL_MINUTES);
  assert.equal(wrongProducer.trigger, "producer-mismatch");

  const wrongCadence = judgeCarrier(readCarrier(makeWorkspace({ demand: false, carrier: carrierDoc({ intervalMinutes: 90 }) })), NOW, DEFAULT_INTERVAL_MINUTES);
  assert.equal(wrongCadence.trigger, "cadence-mismatch");

  const absent = judgeCarrier(readCarrier(makeWorkspace({ demand: false })), NOW, DEFAULT_INTERVAL_MINUTES);
  assert.equal(absent.trigger, "carrier-absent");
  assert.equal(absent.ageMs, null, "absent ⇒ no age — ⛔ never 0 (an age of 0 would read as 「just produced」)");
});

// ── E: one round produces the carrier ──────────────────────────────────────────────────────────
test("E — a round with no carrier spawns the producer ONCE, validates, promotes, and re-reads the bytes", async () => {
  const root = makeWorkspace();
  const producer = fakeProducer({ doc: carrierDoc({ producedAtMs: NOW }) });
  const fact = await runReadyPoolApplyOverheadAbRefresh(baseOpts(root, { runProducer: producer.run }));

  assert.equal(fact.state, "verified", `${fact.state}: ${fact.reason}`);
  assert.equal(fact.value.action, "refreshed");
  assert.equal(fact.value.outcome, "ran-with-clusters");
  assert.equal(fact.value.trigger, "carrier-absent");
  assert.equal(fact.value.producer, PRODUCED_BY);
  assert.equal(producer.calls.length, 1, "exactly one spawn per due round");
  assert.equal(producer.calls[0].intervalMinutes, DEFAULT_INTERVAL_MINUTES, "the routine hands the generator the cadence it declares");
  assert.equal(producer.calls[0].beforeRev, DEFAULT_BEFORE_REV);
  assert.equal(producer.calls[0].outPath, path.join(root, STAGING_REL), "the producer writes to STAGING, never the carrier path");

  const carrier = readJson(root, CARRIER_REL);
  assert.equal(carrier.producerBinding.producedBy, PRODUCED_BY);
  assert.equal(carrier.producerBinding.intervalMinutes, DEFAULT_INTERVAL_MINUTES);
  assert.equal(exists(root, STAGING_REL), false, "the staging document is consumed by the rename, not left behind");
  const attempt = readJson(root, ".quay/routine-last-run.json");
  assert.ok(Number.isFinite(attempt[`${ROUTINE_NAME}@attempt`]), "the attempt must be stamped durably (a restart may not re-spend)");
});

// ── F: "current" is a real reading, not a default ──────────────────────────────────────────────
test("F — a fresh, correctly-bound carrier ⇒ current with ZERO spawns; the SAME carrier aged past its cadence ⇒ spawns", async () => {
  const fresh = makeWorkspace({ carrier: carrierDoc() });
  const noSpawn = fakeProducer();
  const current = await runReadyPoolApplyOverheadAbRefresh(baseOpts(fresh, { runProducer: noSpawn.run }));
  assert.equal(current.state, "verified", `${current.state}: ${current.reason}`);
  assert.equal(current.value.action, "current");
  assert.equal(current.value.outcome, "ran-empty");
  assert.equal(noSpawn.calls.length, 0, "a current carrier must not be re-measured");

  // The SAME document, read at a moment past its cadence: the round must now spawn. Without this arm
  // a routine that unconditionally answers `current` would pass F's first half. The fresh document is
  // stamped at the LATER clock (a real producer stamps at write time), so the post-promotion re-read
  // can judge it current.
  const later = NOW + DEFAULT_INTERVAL_MINUTES * MINUTE + 1;
  const stale = makeWorkspace({ carrier: carrierDoc() });
  const spawn = fakeProducer({ doc: carrierDoc({ producedAtMs: later }) });
  const refreshed = await runReadyPoolApplyOverheadAbRefresh(baseOpts(stale, {
    now: () => later,
    runProducer: spawn.run,
  }));
  assert.equal(refreshed.state, "verified", `${refreshed.state}: ${refreshed.reason}`);
  assert.equal(refreshed.value.action, "refreshed");
  assert.equal(refreshed.value.trigger, "stale");
  assert.equal(spawn.calls.length, 1);
});

// ── G / H: refusals never touch the incumbent carrier ─────────────────────────────────────────
test("G — a non-zero producer exit ⇒ failed, the carrier bytes are BIT-IDENTICAL, no staging left", async () => {
  const incumbent = carrierDoc({ producedAtMs: NOW - 5 * DEFAULT_INTERVAL_MINUTES * MINUTE });
  const root = makeWorkspace({ carrier: incumbent });
  const before = fs.readFileSync(path.join(root, CARRIER_REL), "utf8");
  const producer = fakeProducer({ doc: null, exitCode: 1, stderr: "instrument fault: 仪器故障" });

  const fact = await runReadyPoolApplyOverheadAbRefresh(baseOpts(root, { runProducer: producer.run }));
  assert.equal(fact.state, "failed", `${fact.state}: ${fact.reason}`);
  assert.equal(fact.value.outcome, "failed");
  assert.match(fact.reason, /producer-exit-1/);
  assert.match(fact.reason, /仪器故障/, "the producer's own diagnostic must survive into the Fact (no swallowing)");
  assert.equal(fs.readFileSync(path.join(root, CARRIER_REL), "utf8"), before, "a failed round must not touch the carrier");
  assert.equal(exists(root, STAGING_REL), false);
});

test("H — a producer that exits 0 but writes an UNBOUND / FOREIGN document is not promoted", async () => {
  // One fresh root per case: a failed round stamps the durable spend floor, so reusing a root would
  // make the second case answer `not-due` instead of exercising its own refusal.
  const cases = [
    { label: "unbound", doc: { schema: CARRIER_SCHEMA, before: {}, after: {}, parity: {} }, expect: /staging-binding-unbound/ },
    { label: "foreign-schema", doc: { ...carrierDoc(), schema: "someone.else" }, expect: /staging-foreign-schema/ },
    { label: "foreign-cadence", doc: carrierDoc({ intervalMinutes: 5 }), expect: /staging-binding-cadence/ },
  ];
  for (const c of cases) {
    const incumbent = carrierDoc({ producedAtMs: NOW - 5 * DEFAULT_INTERVAL_MINUTES * MINUTE });
    const root = makeWorkspace({ carrier: incumbent });
    const before = fs.readFileSync(path.join(root, CARRIER_REL), "utf8");
    const fact = await runReadyPoolApplyOverheadAbRefresh(baseOpts(root, { runProducer: fakeProducer({ doc: c.doc }).run }));
    assert.equal(fact.state, "failed", `${c.label}: ${fact.state}: ${fact.reason}`);
    assert.match(fact.reason, c.expect, c.label);
    assert.equal(fs.readFileSync(path.join(root, CARRIER_REL), "utf8"), before, `${c.label}: no refused document may be promoted`);
    assert.equal(exists(root, STAGING_REL), false, `${c.label}: staging must be removed`);
  }
});

// ── I / J / K: the gates that are not a run ───────────────────────────────────────────────────
test("I — a missing tracked witness ⇒ failed:probe-spec-absent with ZERO spawns", async () => {
  const root = makeWorkspace({ spec: false });
  const producer = fakeProducer();
  const fact = await runReadyPoolApplyOverheadAbRefresh(baseOpts(root, { runProducer: producer.run }));
  assert.equal(fact.state, "failed", `${fact.state}: ${fact.reason}`);
  assert.match(fact.reason, /probe-spec-absent/);
  assert.equal(fact.value.probeSpecPresent, false);
  assert.equal(producer.calls.length, 0, "re-measuring a carrier the criterion would refuse is not an observation");
});

test("J — disabled / halted / stopped-at-head / spent-floor are FOUR different answers, none a run", async () => {
  const root = makeWorkspace();

  const disabled = await runReadyPoolApplyOverheadAbRefresh(baseOpts(root, {
    read: { present: true, config: { enabled: false, intervalMinutes: DEFAULT_INTERVAL_MINUTES, beforeRev: DEFAULT_BEFORE_REV }, error: null },
    runProducer: fakeProducer().run,
  }));
  assert.equal(disabled.state, "not-evaluated");
  assert.equal(disabled.value.action, "disabled");
  assert.equal(disabled.value.outcome, "disabled");
  assert.equal(disabled.value.enabled, false);

  const badConfig = await runReadyPoolApplyOverheadAbRefresh(baseOpts(root, {
    read: { present: true, config: null, error: "FAIL-CLOSED: loop.ready_pool_apply_overhead_ab_refresh needs a boolean 'enabled'" },
    runProducer: fakeProducer().run,
  }));
  assert.equal(badConfig.state, "failed", "a bad declaration is fail-closed, ⛔ never a silent default");

  const halted = await runReadyPoolApplyOverheadAbRefresh(baseOpts(root, { halted: true, runProducer: fakeProducer().run }));
  assert.equal(halted.state, "not-evaluated");
  assert.equal(halted.value.action, "halted");

  const controller = new AbortController();
  controller.abort();
  const stopped = await runReadyPoolApplyOverheadAbRefresh(baseOpts(root, { signal: controller.signal, runProducer: fakeProducer().run }));
  assert.equal(stopped.state, "not-evaluated");
  assert.equal(stopped.value.action, "stopped");
  assert.match(stopped.reason, /stopped-mid-round/);

  const spentRoot = makeWorkspace();
  fs.writeFileSync(
    path.join(spentRoot, ".quay", "routine-last-run.json"),
    JSON.stringify({ [`${ROUTINE_NAME}@attempt`]: NOW - 10 * MINUTE }),
    "utf8",
  );
  const notDue = await runReadyPoolApplyOverheadAbRefresh(baseOpts(spentRoot, { runProducer: fakeProducer().run }));
  assert.equal(notDue.state, "not-evaluated");
  assert.equal(notDue.value.action, "not-due");
  assert.equal(notDue.value.outcome, "not-due");
  assert.match(notDue.reason, /spend floor/);

  // An unresolvable before-rev is its OWN named failure (a rewritten history must not measure another tree).
  const unresolvable = await runReadyPoolApplyOverheadAbRefresh(baseOpts(root, { resolveRev: () => null, runProducer: fakeProducer().run }));
  assert.equal(unresolvable.state, "failed");
  assert.match(unresolvable.reason, /before-rev-unresolvable/);

  // Every early return names a different action — the five states never share a shape.
  const actions = new Set([disabled.value.action, halted.value.action, stopped.value.action, notDue.value.action]);
  assert.equal(actions.size, 4, `the gates collapsed: ${JSON.stringify([...actions])}`);
});

test("K — a stop observed AFTER the producer settled writes NOTHING (no promotion, no staging)", async () => {
  const root = makeWorkspace();
  const controller = new AbortController();
  const producer = fakeProducer({ doc: carrierDoc({ producedAtMs: NOW }), afterSettle: () => controller.abort() });
  const fact = await runReadyPoolApplyOverheadAbRefresh(baseOpts(root, { signal: controller.signal, runProducer: producer.run }));

  assert.notEqual(fact.state, "verified", "a half round and a completed round must not share a shape (3b)");
  assert.equal(fact.value.action, "stopped");
  assert.match(fact.reason, /stopped-mid-round/);
  assert.equal(exists(root, CARRIER_REL), false, "the carrier must not appear from a stopped round");
  assert.equal(exists(root, STAGING_REL), false, "the staging document must be removed");
  // The spend stands: a stopped round is not a refunded round.
  assert.ok(Number.isFinite(readJson(root, ".quay/routine-last-run.json")[`${ROUTINE_NAME}@attempt`]));
});
