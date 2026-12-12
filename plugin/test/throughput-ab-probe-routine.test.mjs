// @test-group engine
// plugin/test/throughput-ab-probe-routine.test.mjs — tasks/gap-ac972-throughput-routine-witness-anchor
// (GOAL-918 / AC-972).
//
// What this file judges: GOAL-918's main-metric producer has a TRACKED witness face AND the
// quality driver's routine table really carries the routine that runs it. The two faces must name
// the SAME producer:
//
//   (1) `plugin/probes/throughput-ab.md` is a tracked spec that `readProbeSpec('throughput-ab',
//       <pluginRoot>)` parses (so it declares `instrument`), and whose objective names
//       `plugin/scripts/throughput-ab.ts` — the file behind the witness.
//   (2) `qualityGateRoutines(root, …)` carries `throughput-ab-refresh` once the assembly input is
//       present (a carrier at `<root>/.quay/throughput-ab.json`), and that routine's DEFAULT
//       producer resolution (`resolveProducerArgv({})`, the same call the round makes at ⑨) is the
//       very script the spec names.
//   (3) NEGATIVE CONTROL — with the assembly input removed (no carrier, no
//       `loop.throughput_ab_refresh:` section) the SAME predicate goes red and names what is
//       missing. Without this arm (2) would be a constant: "the table has four routines and the
//       producer resolves" is true even if nothing assembles the routine.
//
// WHY the anchor moved here (2026-12-12, human ruling option ① — see
// tasks/gap-meta-call-ac-972-gitignored-quay-config-yml.md): the original criterion parsed
// `.quay/config.yml` `loop.routines:`, which is gitignored and therefore cannot be carried by any
// task branch. The witness face is now a tracked probe spec + this assembly assertion.
//
// ⛔ NOT here, by design: spawning the producer (a measured 34.7s git read) and the production
//    carrier. A self-initiated refresh on the live quality driver is the task's `（待外部）` AC.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readProbeSpec } from "../scripts/read-probe-spec.ts";
import { qualityGateRoutines } from "../scripts/quality-gate-driver.ts";
import {
  CARRIER_REL,
  CARRIER_SCHEMA,
  PRODUCER_SIBLING,
  ROUTINE_NAME,
  resolveProducerArgv,
  throughputAbRefreshRoutineFromConfig,
} from "../scripts/throughput-ab-refresh-routine.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(PLUGIN_ROOT, "..");

/** The tracked witness face under test. */
const SPEC_NAME = "throughput-ab";
/** The producer, written as the spec writes it — the two faces are compared through this literal. */
const PRODUCER_REPO_REL = "plugin/scripts/throughput-ab.ts";

// Every temp root is recorded and removed once, after the last test — the carrier-array +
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

/** The quality driver's non-injected options. Only the interval fields are read while the routine
 *  TABLE is built (the rest are read inside `run()`, which this file never calls). */
function baseOpts() {
  return {
    planCmd: null, judgeArgv: null, judgmentCmd: null, resourceGateArgv: null,
    identityCmd: null, lineageCmd: null, deletionCmd: null, archJudgeArgv: null,
    poolJudgeIntervalMinutes: 10, judgmentIntervalMinutes: 30, archReviewIntervalMinutes: 60,
    packagingCheckCmd: null, packagingGapWorkerCmd: null, packagingGapWorkerTimeoutMs: 900_000,
    packagingHygieneIntervalMinutes: 60,
    archGapWorkerCmd: null, archGapWorkerTimeoutMs: 900_000,
  };
}

/** Write a carrier as the producer does, so the assembly path under test is the PRODUCTION one
 *  (`.quay/throughput-ab.json` existing is itself the declaration that this workspace's main
 *  metric depends on it). */
function writeCarrier(root) {
  fs.mkdirSync(path.join(root, path.dirname(CARRIER_REL)), { recursive: true });
  fs.writeFileSync(
    path.join(root, CARRIER_REL),
    `${JSON.stringify({
      schema: CARRIER_SCHEMA,
      version: 1,
      evaluated: true,
      reason: null,
      candidate: { windowEnd: new Date().toISOString(), landedTasks: 64, acceptedLandedTasksPerHour: 1.879 },
      baseline: { acceptedLandedTasksPerHour: 0.5 },
    }, null, 2)}\n`,
    "utf8",
  );
}

/**
 * THE predicate. Both arms call this exact function — the positive arm must be green and the
 * negative arm must be red with a NAMED reason (硬规则 3: a boolean would let "the routine is
 * absent" and "the routine resolves elsewhere" share one shape).
 */
function judgeRoutineTableCarriesProducer(root) {
  const assembled = throughputAbRefreshRoutineFromConfig(root);
  const table = qualityGateRoutines(root, assembled.routine
    ? { ...baseOpts(), throughputAbRefreshRoutine: assembled.routine }
    : baseOpts());
  const routine = table.find((r) => r.name === ROUTINE_NAME);
  if (!routine) {
    return {
      ok: false,
      reason: `routine table has no "${ROUTINE_NAME}" (assembled=${assembled.routine ? "yes" : "no"}, carrierPresent=${assembled.carrierPresent})`,
      routineName: ROUTINE_NAME,
      producerRepoRel: null,
    };
  }
  const argv = resolveProducerArgv({});
  if (!argv || argv.length === 0) {
    return {
      ok: false,
      reason: `default producer resolution is null (PRODUCER_SIBLING=${PRODUCER_SIBLING}) — the routine would record failed:producer-unresolvable`,
      routineName: ROUTINE_NAME,
      producerRepoRel: null,
    };
  }
  const scriptPath = argv[argv.length - 1];
  const producerRepoRel = path.relative(REPO_ROOT, scriptPath).split(path.sep).join("/");
  if (producerRepoRel !== PRODUCER_REPO_REL) {
    return {
      ok: false,
      reason: `routine resolves producer ${producerRepoRel}, expected ${PRODUCER_REPO_REL}`,
      routineName: ROUTINE_NAME,
      producerRepoRel,
    };
  }
  return { ok: true, reason: null, routineName: ROUTINE_NAME, producerRepoRel };
}

// ── (1) the tracked witness face parses and names the producer ────────────────────────────────

test("AC2 — the tracked probe spec parses (instrument declared) and its objective names plugin/scripts/throughput-ab.ts", () => {
  const specPath = path.join(PLUGIN_ROOT, "probes", `${SPEC_NAME}.md`);
  assert.ok(fs.existsSync(specPath), `the witness face must be a TRACKED file on disk: ${specPath}`);

  // The criterion's own reading, called the same way (`readProbeSpec('throughput-ab', './plugin')`).
  const spec = readProbeSpec(SPEC_NAME, PLUGIN_ROOT);
  assert.equal(typeof spec.instrument, "string");
  assert.ok(spec.instrument.length > 0, "instrument must be declared — readProbeSpec fails closed without it");
  assert.match(spec.objective, /plugin\/scripts\/throughput-ab\.ts/,
    "the spec must name the producer it is the witness for (AC-972's criterion greps exactly this)");
  assert.match(spec.objective, /throughput-ab-refresh/,
    "the spec must name the ONE path that refreshes the carrier — otherwise «declared» and «driven» are unrelated facts");

  // A name is not a file: the producer the spec names has to be tracked too.
  assert.ok(fs.existsSync(path.join(REPO_ROOT, PRODUCER_REPO_REL)),
    `the named producer must exist: ${PRODUCER_REPO_REL}`);
});

test("AC2 — the same spec is not merely prose about a missing file: the carrier it witnesses is the routine's carrier", () => {
  const spec = readProbeSpec(SPEC_NAME, PLUGIN_ROOT);
  assert.match(spec.objective, /\.quay\/throughput-ab\.json/,
    "the spec must name the carrier it reads (the routine writes this same path)");
  assert.equal(CARRIER_REL, ".quay/throughput-ab.json",
    "the routine's carrier constant must be the path the spec names");
});

// ── (2) the driver's routine table carries the routine that runs that producer ─────────────────

test("AC2 — qualityGateRoutines carries throughput-ab-refresh, and it resolves to the SAME producer the spec names", () => {
  const root = tmp("ab-probe-table-");
  writeCarrier(root);

  const reading = judgeRoutineTableCarriesProducer(root);
  assert.equal(reading.reason, null, `positive arm must be green, got: ${reading.reason}`);
  assert.equal(reading.ok, true);
  assert.equal(reading.producerRepoRel, PRODUCER_REPO_REL,
    "the mechanism face and the tracked witness face must point at ONE producer");

  // The injection this test performs is the production assembly call's shape: main() calls
  // `throughputAbRefreshRoutineFromConfig(rootDir)` and passes `.routine` in (see
  // quality-gate-driver.ts) — asserted here so a silently-different fixture cannot pass.
  const assembled = throughputAbRefreshRoutineFromConfig(root);
  assert.ok(assembled.routine, "a carrier present ⇒ the routine is default-assembled");
  assert.equal(assembled.carrierPresent, true);
  assert.equal(assembled.routine.name, ROUTINE_NAME);
});

// ── (3) NEGATIVE CONTROL — remove the assembly input; the same assertion must go red ────────────

test("AC4 — negative control: with the assembly input removed the SAME predicate is red and names what is missing", () => {
  const root = tmp("ab-probe-no-assembly-");
  // No `.quay/throughput-ab.json`, no `loop.throughput_ab_refresh:` section: the assembly input is
  // genuinely absent (this is the "off by default" state, not a stub).
  const reading = judgeRoutineTableCarriesProducer(root);

  assert.equal(reading.ok, false, "removing the assembly input must turn the predicate red");
  assert.match(reading.reason, new RegExp(`no "${ROUTINE_NAME}"`),
    `the red reading must NAME the missing routine, got: ${reading.reason}`);
  assert.match(reading.reason, /carrierPresent=false/, "the red reading must name the absent carrier");
  assert.equal(reading.producerRepoRel, null, "no producer is reached when the routine is absent");
});
