// @test-group engine
// plugin/test/report-refresh-routine.test.mjs — tasks/gap-meta-report-refresh-routine (GOAL-920 /
// AC-990). The AC it settles: "in a fixture workspace where nobody has run `quay report run`, ONE
// round of the quality driver's routine table writes `.quay/report-goal-920.json`, and the TRACKED
// probe spec names the producer".
//
// THE GAP THIS FILE EXISTS FOR: AC-989 evaluates `.quay/report-goal-920.json` every round, and
// before this change every writer of that path was an on-demand surface (cli / mcp / webui).
// Measured `.quay/quality-round.jsonl`-independent evidence: `divergences[4].repeatCount = 16`,
// i.e. sixteen consecutive rounds read the carrier as ABSENT (exit 3). This file judges the fix at
// the two faces the AC names, plus the round itself:
//
//   A  THE TRACKED WITNESS — `plugin/probes/report-refresh.md` is a git-TRACKED file (a task branch
//      can carry it; the gitignored `.quay/config.yml` cannot), `readProbeSpec` parses it, and its
//      objective names the standing producer `plugin/scripts/report-refresh-routine.ts` AND the
//      carrier path. The named producer is a real tracked file.
//   B  THE MECHANISM FACE — the production assembly (`reportRefreshRoutineFromConfig`) puts the
//      routine into the driver's table (`qualityGateRoutines`) for a workspace whose TRACKED goal
//      criterion reads the carrier, and the two faces name the SAME module.
//   C  ONE ROUND PRODUCES THE CARRIER — in a fixture workspace that has never run a report, the
//      table entry's `run()` installs `.quay/report-goal-920.json` with `evaluated:true`, and
//      AC-989's OWN criterion (read from the goal record, never retyped) EXITS 0 there.
//   D  NEGATIVE CONTROL for B — the same fixture without the tracked demand assembles NOTHING
//      (routine null, no table entry) and the carrier stays absent. Without this arm, B would be
//      true even if assembly were unconditional.
//   E  KILL SWITCH — `enabled:false` records `disabled` and runs nothing (the carrier stays absent).
//   F  "WRITTEN" IS NOT "SATISFIED" — over an EMPTY task store the report run still installs a
//      carrier, but its readings are false; the round must record `failed` (with the carrier's own
//      reason) while the ATTEMPT is stamped in the durable window. The window is a rate limiter, not
//      a success ledger: advancing it only on success would turn a persistent failure into a duty
//      cycle (a ~7s whole-store scan on every driver round).
//   G  NO SECOND SCAN — a round that finds a fresh `evaluated:true` carrier reports `current` and
//      leaves the carrier's bytes untouched (the wall-clock gate is real, not decorative).
//   J  A FAILED ATTEMPT DOES NOT CONSUME THE STATE-CHANGE BYPASS (gap-meta-producer-attempt-key) —
//      against a legacy carrier (no `producerBinding`), a refresh that FAILS leaves the
//      producer-change bypass ARMED, so the next round attempts again instead of answering `not-due`
//      for a whole interval … and once a bound carrier lands, the bypass is still once-per-observation.
//   K  THE SECOND DUE CLOCK (gap-meta-buildreportrefreshroutine) — `RoutineSpec.forceDue` answers a
//      carrier UNBOUND to the producer on disk (or declaring another cadence) with `forced:true`
//      BEFORE the driver's interval gate, a bound/correctly-declared carrier with `evaluated:true,
//      forced:false`, and an unreadable state with `evaluated:false` (⛔ never shaped like a force).
//      Without it the ⑤ bypasses are unreachable until the interval boundary.
//
// Run: scripts/test.sh plugin/test/report-refresh-routine.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse as parseYaml } from "yaml";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";
import { readProbeSpec } from "../scripts/read-probe-spec.ts";
import { qualityGateRoutines } from "../scripts/quality-gate-driver.ts";
import {
  CARRIER_REL,
  DEFAULT_INTERVAL_MINUTES,
  PRODUCER_REPO_REL,
  PROBE_SPEC_NAME,
  ROUTINE_NAME,
  RUN_CHECKPOINT_PHASE,
  RUN_CHECKPOINT_PHASE_ENV,
  reportRefreshRoutineFromConfig,
  runReportPipeline,
  // GOAL-923 / AC-1048 — the MODEL window
  LATEST_POINTER_REL,
  MODEL_WINDOW_RUN_KEY,
  MODEL_WINDOW_PID_KEY,
  MODEL_WINDOW_LAST_KEY,
  MODEL_WINDOW_ROLE,
  MODEL_WINDOW_SYNTHESIS_POLICY,
  DRILL_CLAIM_MOVED_ENV,
  DRILL_DETERMINISTIC_PLAN_ENV,
  DRILL_NO_TRANSPORT_ENV,
  resolveReportModelWindow,
  parseModelWindowDeclaration,
  assertModelWindowSynthesisPlan,
  resolveModelWindowServedModel,
  prepareModelWindowRun,
  assessModelTerminalRun,
  modelWindowThresholdMinutes,
} from "../scripts/report-refresh-routine.ts";
// The demand judgement is the SHARED reader (goal-carrier-demand.ts), bound here to this routine's
// carrier exactly as the routine itself binds it — semantic-dedup-scan finding
// `carrier-demand-reader-triplicate` (⛔ no per-module copy of the three-state judgement).
import { readGoalCarrierDemand } from "../scripts/goal-carrier-demand.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;
const { REPORT_LAYOUT } = await import(mod("packages/quay/src/report/report-snapshot.ts"));
const { GOAL_CARRIER_PRODUCER_REL, readGoalCarrier } = await import(mod("packages/quay/src/report/report-goal-carrier.ts"));

/** The AC-989 goal record — a SPECIFIC tracked path (⛔ no directory scan: the criterion text is
 *  READ from the store, never retyped here, or this file would pass against a command the driver
 *  does not run). */
const AC989_REL = "goals/AC-989-quay-task-extraction-and-full-history-report-production-carr.md";

const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;

function writeTask(root, id, body) {
  fs.writeFileSync(
    path.join(root, "tasks", `${id}.md`),
    `---\nid: ${id}\ntitle: fixture task ${id}\nstatus: ready\nlabels:\n  - gap\n---\n\n${body}\n`,
    "utf8",
  );
}

function taskBody() {
  return [
    `## Proposal\n${long("proposal")}\n`,
    `## Acceptance Criteria\n- [ ] ${long("ac")}\n`,
    `## Definition of Done\n- [ ] ${long("dod")}\n`,
  ].join("\n");
}

/** A fixture workspace: a task store (or an empty one) + a TRACKED-shaped goal criterion that reads
 *  the carrier (the routine's assembly input — see the module header). */
function makeWorkspace({ tasks = true, demand = true, config = null } = {}) {
  const root = makeTmpDir("report-refresh-");
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  // AC-1012: the carrier is bound to the source that writes it, read from THIS workspace's
  // `<GOAL_CARRIER_PRODUCER_REL>`. A fixture workspace therefore has to carry one — the sha is
  // never fabricated, it is `git hash-object` of these bytes.
  fs.mkdirSync(path.dirname(path.join(root, GOAL_CARRIER_PRODUCER_REL)), { recursive: true });
  fs.writeFileSync(path.join(root, GOAL_CARRIER_PRODUCER_REL), `// fixture producer for ${path.basename(root)}\n`, "utf8");
  if (tasks) {
    writeTask(root, "fix-one", taskBody());
    writeTask(root, "fix-two", taskBody());
  }
  if (demand) {
    fs.writeFileSync(
      path.join(root, "goals", "AC-900-fixture.md"),
      [
        "---",
        "id: AC-900",
        "title: fixture criterion that reads the GOAL-920 carrier",
        "status: active",
        "kind: criterion",
        "goal: GOAL-920",
        `criterion: "node -e \\"require('fs').statSync('${CARRIER_REL}')\\""`,
        "---",
        "",
        "fixture body",
        "",
      ].join("\n"),
      "utf8",
    );
  }
  if (config !== null) fs.writeFileSync(path.join(root, ".quay", "config.yml"), config, "utf8");
  return root;
}

/** The quality driver's non-injected options. Only the interval fields are read while the TABLE is
 *  built (the rest are read inside `run()` of the routines this file never runs). */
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

/** Build the driver's routine table the way `main()` does: assemble from the workspace, then inject
 *  (see quality-gate-driver.ts's `reportRefreshRoutine: reportRefresh.routine`). */
function table(root, opts = {}) {
  const assembled = reportRefreshRoutineFromConfig(root, opts);
  const routines = qualityGateRoutines(root, assembled.routine
    ? { ...baseOpts(), reportRefreshRoutine: assembled.routine }
    : baseOpts());
  return { assembled, routines, entry: routines.find((r) => r.name === ROUTINE_NAME) ?? null };
}

/** The workspace's own producer identity, read the way the service reads it (a real `git
 *  hash-object`, never a constant). */
function onDiskProducerSha(root) {
  const res = spawnSync("git", ["-C", root, "hash-object", GOAL_CARRIER_PRODUCER_REL], { encoding: "utf8" });
  assert.equal(res.status, 0, `git hash-object must answer for the fixture producer: ${res.stderr ?? ""}`);
  return res.stdout.trim();
}

/** AC-989's criterion, READ from its goal record, run the way the goal store runs it (a shell
 *  command in the workspace). */
function ac989Criterion() {
  const src = fs.readFileSync(path.join(REPO_ROOT, AC989_REL), "utf8");
  assert.ok(src.startsWith("---"), "the AC-989 goal record must carry frontmatter");
  const fm = src.slice(3, src.indexOf("\n---", 3));
  const raw = parseYaml(fm);
  assert.equal(raw.id, "AC-989");
  assert.equal(typeof raw.criterion, "string");
  assert.ok(raw.criterion.trim() !== "", "AC-989 must carry a runnable criterion");
  return raw.criterion;
}

function runCriterion(cwd) {
  const res = spawnSync(ac989Criterion(), { cwd, shell: true, encoding: "utf8", timeout: 120_000 });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

/** AC-991's criterion (the carrier's own cadence + 2× freshness clause), READ from its goal record.
 *  `null` when that record does not exist in this tree — the arm is then skipped, never faked. */
function ac991Criterion() {
  const rel = fs
    .readdirSync(path.join(REPO_ROOT, "goals"))
    .filter((n) => /^AC-991-.*\.md$/.test(n))
    .sort()[0];
  if (!rel) return null;
  const src = fs.readFileSync(path.join(REPO_ROOT, "goals", rel), "utf8");
  const raw = parseYaml(src.slice(3, src.indexOf("\n---", 3)));
  return typeof raw.criterion === "string" && raw.criterion.trim() !== "" ? raw.criterion : null;
}

function lastRunKeys(root) {
  const file = path.join(root, ".quay", "routine-last-run.json");
  if (!fs.existsSync(file)) return [];
  return Object.keys(JSON.parse(fs.readFileSync(file, "utf8")));
}

// ── A: the TRACKED witness face ────────────────────────────────────────────────────────────────
test("A — plugin/probes/report-refresh.md is TRACKED, parses, and names the standing producer + carrier", () => {
  const specRel = `plugin/probes/${PROBE_SPEC_NAME}.md`;
  const specPath = path.join(REPO_ROOT, specRel);
  assert.ok(fs.existsSync(specPath), `the witness face must exist: ${specRel}`);

  // A tracked file, not merely a file on disk: the AC's whole point is that a task branch can carry
  // it. `git ls-files --error-unmatch` exits 1 for an untracked path.
  const tracked = spawnSync("git", ["-C", REPO_ROOT, "ls-files", "--error-unmatch", specRel], { encoding: "utf8" });
  assert.equal(tracked.status, 0, `the witness face must be TRACKED in git: ${specRel} (stderr ${tracked.stderr ?? ""})`);

  const spec = readProbeSpec(PROBE_SPEC_NAME, path.join(REPO_ROOT, "plugin"));
  assert.equal(typeof spec.instrument, "string");
  assert.ok(spec.instrument.length > 0, "instrument must be declared — readProbeSpec fails closed without it");
  assert.match(spec.objective, new RegExp(PRODUCER_REPO_REL.replace(/[.]/g, "\\.")),
    `the spec must name the producer it witnesses (AC-990 greps exactly this): ${PRODUCER_REPO_REL}`);
  assert.match(spec.objective, new RegExp(ROUTINE_NAME),
    "the spec must name the ONE path that produces the carrier — otherwise «declared» and «driven» are unrelated facts");
  assert.match(spec.objective, new RegExp(CARRIER_REL.replace(/[.]/g, "\\.")),
    "the spec must name the carrier it reads (the routine writes this same path)");

  // A name is not a file, and the routine's constant must be the service's own layout value.
  assert.ok(fs.existsSync(path.join(REPO_ROOT, PRODUCER_REPO_REL)), `the named producer must exist: ${PRODUCER_REPO_REL}`);
  assert.equal(CARRIER_REL, REPORT_LAYOUT.goalCarrierFile.split(path.sep).join("/"),
    "the routine's carrier constant must be the report service's own layout value (one carrier, one path)");
});

// ── B: the mechanism face ─────────────────────────────────────────────────────────────────────
test("B — the production assembly puts report-refresh into the driver's table, resolving the SAME producer", () => {
  const root = makeWorkspace();
  const { assembled, entry } = table(root);

  const demand = readGoalCarrierDemand(root, CARRIER_REL);
  assert.equal(demand.state, "present", `the fixture's tracked criterion must be the assembly input, got ${JSON.stringify(demand)}`);
  assert.deepEqual(demand.files, ["AC-900-fixture.md"]);

  assert.ok(assembled.routine, "a tracked demand ⇒ the routine is default-assembled (no config section needed)");
  assert.equal(assembled.routine.name, ROUTINE_NAME);
  assert.equal(assembled.enabled, true);
  assert.ok(entry, `the driver's routine table must carry "${ROUTINE_NAME}"`);
  assert.equal(typeof entry.run, "function");
  assert.equal(entry.schedule.kind, "interval");
  assert.equal(entry.schedule.minutes, DEFAULT_INTERVAL_MINUTES);
});

// ── C: ONE round produces the carrier, and AC-989's own criterion passes ──────────────────────
test("C — one round of the table's entry installs the carrier in a workspace that never ran a report", async () => {
  const root = makeWorkspace();
  assert.equal(fs.existsSync(path.join(root, CARRIER_REL)), false, "precondition: nobody has run a report here");

  const { entry } = table(root);
  assert.ok(entry, "precondition: the table carries the routine");
  const facts = await entry.run();
  assert.equal(facts.length, 1);
  const fact = facts[0];

  assert.equal(fact.name, ROUTINE_NAME);
  assert.equal(fact.state, "verified", `the round must verify, got ${fact.state}: ${fact.reason}`);
  assert.equal(fact.value.action, "refreshed");
  assert.equal(fact.value.outcome, "ran-with-clusters");
  assert.equal(fact.value.evaluated, true);

  // The carrier is a real document written by the REPORT SERVICE's write phase, not a stub.
  const carrier = readGoalCarrier(root);
  assert.equal(carrier.state, "ok", `the carrier must be readable, got ${carrier.state}: ${carrier.reason ?? ""}`);
  assert.equal(carrier.carrier.goal, "GOAL-920");
  assert.equal(carrier.carrier.evaluated, true, `every AC-989 reading must hold: ${carrier.carrier.reason ?? ""}`);
  assert.equal(carrier.carrier.maintenance.tasksScanned, 2);
  assert.ok(carrier.carrier.report.snapshotHash, "the carrier must name the frozen snapshot");

  // THE criterion, read from the goal record and executed here: exit 0 means the standing producer
  // actually closed AC-989's not-evaluated state in this workspace.
  const criterion = runCriterion(root);
  assert.equal(criterion.status, 0, `AC-989's own criterion must pass on the produced carrier; stderr=${criterion.stderr}`);
  assert.match(criterion.stdout, /GOAL-920/);

  // The carrier also declares ITS OWN cadence (AC-991): a mechanism-produced carrier must be able to
  // say how often it is refreshed. AC-991's criterion, read from its goal record when that record
  // exists, is run against the same fixture — a carrier with no cadence reads as 「one-shot」 there.
  assert.equal(carrier.carrier.refreshIntervalMinutes, DEFAULT_INTERVAL_MINUTES,
    "the routine must hand its own interval to the write phase, and the carrier must record it");
  const ac991 = ac991Criterion();
  if (ac991 !== null) {
    const res = spawnSync(ac991, { cwd: root, shell: true, encoding: "utf8", timeout: 120_000 });
    assert.equal(res.status, 0, `AC-991's own criterion must pass on a mechanism-produced carrier; stderr=${res.stderr}`);
  }
});

// ── C2: a MANUAL run is not a cadence — the same field stays null ─────────────────────────────
test("C2 — a manual report run (no schedule behind it) installs a carrier that declares NO cadence", async () => {
  const root = makeWorkspace();
  // The CLI/MCP/Web-UI path: the run is triggered by a person, so nothing declares an interval.
  // ⚠️ SINCE AC-1009 (task gap-ac1009-carrier-install-gated-to-recovered-execution) a PLAIN run does
  // NOT install the carrier at all — the install authority belongs to an execution that resumed an
  // interrupted run (witnessed in goal920-carrier-install-gate.test.mjs). The manual shape that
  // installs one is the recovery entry (`--execute-run` + `--resume`) with no cadence declared, so
  // this arm now exercises THAT path — and still asserts the interval is null, not fabricated.
  const shot = await installOneShotCarrier(root);
  const carrier = readGoalCarrier(root);
  assert.equal(carrier.state, "ok");
  assert.equal(carrier.carrier.runId, shot.runId, "the manual run installs its OWN carrier");
  assert.equal(carrier.carrier.refreshIntervalMinutes, null,
    "an on-demand run must not fabricate a cadence — AC-991 reads null as 「no usable interval」");
  const manifest = (await import(mod("packages/quay/src/report/run-store/run-manifest.ts"))).readRun(root, shot.runId).run;
  assert.equal(manifest.recovery?.state, "recovered", "AC-1009: the install authority is a resumed execution, read from the persisted manifest");
  assert.equal(manifest.goalCarrier?.state, "installed", `the run must record the install — got ${JSON.stringify(manifest.goalCarrier)}`);
});

// ── D: NEGATIVE CONTROL — remove the assembly input, the same assertions go red ────────────────
test("D — negative control: with no tracked demand the routine is absent from the table and no carrier appears", async () => {
  const root = makeWorkspace({ demand: false });
  const { assembled, entry } = table(root);

  assert.equal(assembled.routine, null, "no demand and no section ⇒ nothing is assembled (off by default)");
  assert.equal(entry, null, `the table must not carry "${ROUTINE_NAME}" — got ${JSON.stringify(entry && entry.name)}`);
  assert.equal(assembled.demand, "absent");
  assert.equal(readGoalCarrierDemand(root, CARRIER_REL).state, "absent");
  assert.equal(fs.existsSync(path.join(root, CARRIER_REL)), false,
    "with nothing assembled, the carrier stays absent — so arm C's write is attributable to the routine");

  // A criterion that merely MENTIONS the path in prose (origin/expect) is not a reader (硬规则 2).
  fs.writeFileSync(
    path.join(root, "goals", "AC-901-prose.md"),
    ["---", "id: AC-901", "title: prose mention", "status: draft", "kind: criterion", "goal: GOAL-920",
      `criterion: "node -e \\"process.exit(0)\\""`, "---", "", `origin: someone once read ${CARRIER_REL} by hand`, ""].join("\n"),
    "utf8",
  );
  assert.equal(readGoalCarrierDemand(root, CARRIER_REL).state, "absent",
    "a path in the origin paragraph is not a criterion that reads it — position, not keyword");
});

// ── E: the kill switch is observable and runs nothing ─────────────────────────────────────────
test("E — enabled:false records not-evaluated:disabled and writes no carrier", async () => {
  const root = makeWorkspace({ config: "loop:\n  report_refresh:\n    enabled: false\n" });
  const { assembled, entry } = table(root);
  assert.ok(assembled.routine, "a declared (disabled) section must still assemble — the kill switch is observable");
  assert.equal(assembled.enabled, false);

  const facts = await entry.run();
  assert.equal(facts[0].state, "not-evaluated");
  assert.equal(facts[0].value.outcome, "disabled");
  assert.match(facts[0].reason, /disabled/);
  assert.equal(fs.existsSync(path.join(root, CARRIER_REL)), false, "a disabled round runs nothing");
});

// ── F: "written" is not "satisfied", and a failed round must not consume the interval ─────────
test("F — an empty task store yields a carrier with FALSE readings ⇒ the round is failed (the attempt is recorded)", async () => {
  const root = makeWorkspace({ tasks: false });
  const { entry } = table(root);
  const facts = await entry.run();
  const fact = facts[0];

  // The report DID run and DID install a carrier — and that carrier says the readings do not hold.
  assert.equal(fs.existsSync(path.join(root, CARRIER_REL)), true, "an empty store still gets a carrier (the run succeeded)");
  const carrier = readGoalCarrier(root);
  assert.equal(carrier.state, "ok");
  assert.equal(carrier.carrier.evaluated, false, "the service writes evaluated:false for an empty store");

  assert.equal(fact.state, "failed", `「written」 must not be read as 「satisfied」; got ${fact.state}: ${fact.reason}`);
  assert.equal(fact.value.action, "failed");
  assert.equal(fact.value.evaluated, false);
  assert.match(fact.reason, /FALSE readings/);
  assert.deepEqual(lastRunKeys(root), [ROUTINE_NAME],
    "the ATTEMPT must be recorded (a rate limiter, not a success ledger) — and the Fact is what keeps it from reading as success");
});

// ── G: a fresh measurement is not re-scanned ─────────────────────────────────────────────────
test("G — a fresh evaluated:true carrier reports current and leaves its bytes untouched", async () => {
  const root = makeWorkspace();
  const { entry } = table(root);
  await entry.run();

  const file = path.join(root, CARRIER_REL);
  const before = fs.readFileSync(file, "utf8");
  const facts = await entry.run();
  const fact = facts[0];

  assert.equal(fact.state, "verified");
  assert.equal(fact.value.action, "current", `a carrier younger than the interval must not be regenerated; got ${fact.value.action}: ${fact.reason}`);
  assert.equal(fs.readFileSync(file, "utf8"), before, "the carrier bytes must be untouched (no second report run)");
});

// ── H: a carrier that does not declare THIS cadence is a STATE CHANGE, not an interval ───────
test("H — a fresh carrier that declares no cadence is refreshed in the SAME round (≠ read as current)", async () => {  const root = makeWorkspace();
  const { entry } = table(root);

  // A carrier produced by something that is NOT this standing producer: fresh, evaluated:true, and
  // declaring no cadence (exactly what a MANUAL recovered run — `--execute-run` + `--resume` —
  // leaves behind; since AC-1009 a plain run installs nothing at all). Its own durable
  // window is deliberately already stamped, so the interval alone would answer `not-due`.
  await installOneShotCarrier(root);
  assert.equal(readGoalCarrier(root).carrier.refreshIntervalMinutes, null, "precondition: a one-shot carrier");
  fs.writeFileSync(
    path.join(root, ".quay", "routine-last-run.json"),
    `${JSON.stringify({ [ROUTINE_NAME]: Date.now() }, null, 1)}\n`,
    "utf8",
  );

  const facts = await entry.run();
  const fact = facts[0];
  assert.equal(fact.state, "verified", `the cadence state change must bypass the window; got ${fact.state}: ${fact.reason}`);
  assert.equal(fact.value.action, "refreshed");
  assert.equal(readGoalCarrier(root).carrier.refreshIntervalMinutes, DEFAULT_INTERVAL_MINUTES,
    "the re-run is what makes the carrier declare the mechanism's cadence");

  // …and the SAME observation does not bypass twice: the next round is `current` (the signature is
  // now matching), so a repeatedly-failing fix can never become a per-round duty cycle.
  const next = (await entry.run())[0];
  assert.equal(next.value.action, "current", `the bypass must be once per observation; got ${next.value.action}: ${next.reason}`);
});

// ── H2/H3: the bypass signature is an EVENT, not a VALUE (gap-ac991-cadence-bypass-consumed-by-value)
//
// THE DEFECT these arms exist for (measured 2026-12-21): `cadenceSignature`/`producerSignature` were
// `String(<value>)`, so the signature could not tell 「this carrier declares no cadence」 from 「the
// Nth one-shot run just rewrote it the same way」. The FIRST one-shot overwrite consumed the bypass
// (`.quay/routine-last-run.json` held `"report-refresh@cadence@attempt": "null"` since
// 2026-12-20T09:36:59Z), every later one-shot was invisible to the reader, and the producer kept
// evaluating — `forceDueRoutines:["report-refresh"]` in its own Fact — while the undeclared carrier
// stayed published for the whole 720m window. ⇒ the signature must include WHICH WRITE was observed
// (the carrier's own `runId`), so each distinct overwrite arms the bypass exactly once.

/** Install a ONE-SHOT carrier through a REAL execution — the shape a manual `quay report run`
 *  leaves behind: `evaluated:true`, a real `runId`, and NO declared cadence
 *  (`refreshIntervalMinutes:null`, AC-991's 「not a standing producer」 reading).
 *
 *  ⚠️ SINCE AC-1009 (task gap-ac1009-carrier-install-gated-to-recovered-execution) a PLAIN run does
 *  NOT install the carrier: the install authority belongs to an execution that RESUMED an
 *  interrupted run, read from the persisted manifest (witnessed arm-by-arm in
 *  goal920-carrier-install-gate.test.mjs). So the manual shape used here is the real two-segment
 *  one — `--execute-run` to the production checkpoint in a CHILD process, then the recovery entry in
 *  this process with NO cadence declared. Returns the bytes it wrote, so a test can re-materialise
 *  the SAME event and prove it does not re-arm. */
async function installOneShotCarrier(root) {
  const service = await import(mod("packages/quay/src/report/report-service.ts"));
  const { readRun } = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
  // `resolveExtractionNamespace` lives in its own sibling since `report-service.ts` was split
  // (routine finding `god-package-report-entity-dense-god-file`) — the orchestration module only
  // re-imports it for its own use, so read it from the namespace module directly.
  const { resolveExtractionNamespace } = await import(mod("packages/quay/src/report/report-namespace.ts"));
  const ns = resolveExtractionNamespace(root);
  const prepared = service.prepareReportRun({
    root,
    tasks: fixtureTasks(root),
    provider: "native",
    namespace: ns.namespace,
    execution: "inline",
  });
  const child = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts"), "report", "run", "--execute-run", prepared.runId, "--root", root, "--json"],
    { cwd: root, env: { ...process.env, [RUN_CHECKPOINT_PHASE_ENV]: RUN_CHECKPOINT_PHASE }, encoding: "utf8", timeout: 120_000, maxBuffer: 32 * 1024 * 1024 },
  );
  const interrupted = readRun(root, prepared.runId).run;
  assert.equal(interrupted?.phase, "running", `checkpoint-observed: segment 1 must leave the run running (exit ${child.status}): ${child.stderr ?? ""}`);
  const resumed = await service.resumeReportRun({ root, runId: prepared.runId });
  assert.equal(resumed.outcome, "resumed", `${resumed.outcome}: ${resumed.result.error}`);
  assert.equal(resumed.result.run.phase, "succeeded", resumed.result.error);
  const read = readGoalCarrier(root);
  assert.equal(read.state, "ok", `precondition: the one-shot carrier must be readable; got ${read.state}: ${read.reason ?? ""}`);
  assert.equal(read.carrier.refreshIntervalMinutes, null, "precondition: a one-shot run declares no cadence");
  assert.equal(read.carrier.runId, prepared.runId, "precondition: the carrier names the one-shot run that wrote it");
  return { runId: prepared.runId, bytes: fs.readFileSync(path.join(root, CARRIER_REL), "utf8") };
}

test("H2 — each DIFFERENT one-shot overwrite re-arms the cadence bypass; the SAME write does not", async () => {
  const root = makeWorkspace();
  const { entry } = table(root);

  // Round 1 — the routine installs its OWN carrier (declares 720). Read the run it names: that is
  // the event identity the next observations must be told apart from.
  const first = (await entry.run())[0];
  assert.equal(first.state, "verified", `precondition: ${first.reason}`);
  assert.equal(first.value.action, "refreshed", `precondition: ${first.reason}`);
  const routineRunId = readGoalCarrier(root).carrier.runId;
  assert.equal(readGoalCarrier(root).carrier.refreshIntervalMinutes, DEFAULT_INTERVAL_MINUTES);

  // …then a one-shot run overwrites it with the production defect's exact shape (null cadence).
  const shot1 = await installOneShotCarrier(root);
  assert.notEqual(shot1.runId, routineRunId, "a one-shot run must be a DIFFERENT event from the routine's own run");

  const second = (await entry.run())[0];
  assert.equal(second.value.action, "refreshed",
    `a one-shot overwrite (runId ${shot1.runId}) must arm the cadence bypass; got ${second.value.action}: ${second.reason}`);
  assert.equal(readGoalCarrier(root).carrier.refreshIntervalMinutes, DEFAULT_INTERVAL_MINUTES,
    "the round that ran is what writes the mechanism's cadence back");

  // A SECOND one-shot overwrite — a different event, the SAME value (`null`). Pre-fix the signature
  // was `"null"` for both, the first overwrite consumed it, and this round answered `not-due` for
  // the rest of the 720m window (the measured production symptom).
  const shot2 = await installOneShotCarrier(root);
  assert.notEqual(shot2.runId, shot1.runId, "precondition: two distinct one-shot runs");
  const third = (await entry.run())[0];
  assert.equal(third.value.action, "refreshed",
    `a SECOND distinct one-shot overwrite (runId ${shot2.runId}) must re-arm the bypass — a value-only signature lets the first write consume the whole window; got ${third.value.action}: ${third.reason}`);

  // …and the SAME write does not re-arm it: re-materialise the exact bytes shot2 left (same runId,
  // same null cadence) and the round is `not-due` (the durable window is fresh) — no self-excited
  // per-round duty cycle, which is the bound the once-per-observation signature exists for.
  fs.writeFileSync(path.join(root, CARRIER_REL), shot2.bytes, "utf8");
  const repeat = (await entry.run())[0];
  assert.equal(repeat.value.action, "not-due",
    `the SAME write (runId ${shot2.runId}) must not re-arm the bypass; got ${repeat.value.action}: ${repeat.reason}`);
});

test("H3 — the producer-identity bypass is per WRITE too: a repeatedly-declared stale sha re-arms on a new run", async () => {
  const root = makeWorkspace();
  const { entry } = table(root);
  const first = (await entry.run())[0];
  assert.equal(first.state, "verified", `precondition: ${first.reason}`);
  const file = path.join(root, CARRIER_REL);
  const pristine = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(pristine.refreshIntervalMinutes, DEFAULT_INTERVAL_MINUTES, "precondition: the routine's own cadence, so ONLY the producer bypass can make a round due");

  // An OLDER producer wrote this carrier: the same stale sha, but WHICH write it is differs.
  const staleSha = "c".repeat(40);
  assert.notEqual(staleSha, onDiskProducerSha(root));
  const writeStale = (runId) => {
    fs.writeFileSync(
      file,
      JSON.stringify({ ...pristine, runId, producerBinding: { ...pristine.producerBinding, producerSha: staleSha } }, null, 1),
      "utf8",
    );
    return { runId, bytes: fs.readFileSync(file, "utf8") };
  };

  const event1 = writeStale("rep-stale-event-1");
  const roundAfter1 = (await entry.run())[0];
  assert.equal(roundAfter1.value.action, "refreshed",
    `the stale producer (runId ${event1.runId}) must bypass the window; got ${roundAfter1.value.action}: ${roundAfter1.reason}`);
  assert.equal(readGoalCarrier(root).producerBindingState, "bound");

  // The SAME stale sha, written again by a DIFFERENT run: pre-fix `producerSignature` was the sha
  // alone, so the first observation consumed the bypass for a whole interval.
  const event2 = writeStale("rep-stale-event-2");
  const roundAfter2 = (await entry.run())[0];
  assert.equal(roundAfter2.value.action, "refreshed",
    `a SECOND write declaring the same stale sha (runId ${event2.runId}) must re-arm the producer bypass; got ${roundAfter2.value.action}: ${roundAfter2.reason}`);

  // …and re-materialising the SAME write a third time does not re-arm it (the once-per-observation
  // bound survives): the interval gate answers `not-due`.
  fs.writeFileSync(file, event2.bytes, "utf8");
  const repeat = (await entry.run())[0];
  assert.equal(repeat.value.action, "not-due",
    `the SAME producer observation (runId ${event2.runId}) must not re-arm the bypass; got ${repeat.value.action}: ${repeat.reason}`);
});

// ── K: the SECOND due clock (gap-meta-buildreportrefreshroutine) ────────────────────────────────
// The two state-change bypasses above live INSIDE the round; the driver only calls `run()` when the
// pure interval says due. So a legacy/unbound carrier was observable on disk in the very next round
// and still waited out the whole 720m interval (AC-1007 / AC-1012 red on it). `RoutineSpec.forceDue`
// moves the SAME reading to the round's head: a state change ⇒ invoked regardless of the interval.
test("report-refresh forceDue forces a round when the carrier is unbound", async () => {
  const root = makeWorkspace();
  const first = (await table(root).entry.run())[0];
  assert.equal(first.state, "verified", `precondition: the first round must install a bound carrier; got ${first.state}: ${first.reason}`);

  // A LEGACY carrier: the real document with its `producerBinding` block stripped — the shape a
  // writer from before AC-1012 leaves behind (fresh, evaluated:true, declarable cadence, but nothing
  // binds it to the producer on disk).
  const file = path.join(root, CARRIER_REL);
  const bound = JSON.parse(fs.readFileSync(file, "utf8"));
  delete bound.producerBinding;
  fs.writeFileSync(file, JSON.stringify(bound, null, 1), "utf8");
  // The durable window was advanced by the first round, so `scheduleIsDue()` alone answers 「not
  // due」 for the whole interval — exactly the blind spot this clock exists to close.
  fs.writeFileSync(
    path.join(root, ".quay", "routine-last-run.json"),
    `${JSON.stringify({ [ROUTINE_NAME]: Date.now() }, null, 1)}\n`,
    "utf8",
  );

  const { entry } = table(root);
  assert.equal(typeof entry.forceDue, "function", "an ENABLED routine must carry the second due clock");
  const reading = await entry.forceDue();
  assert.equal(reading.evaluated, true, "a readable carrier + producer identity is a judged state, never an unevaluated one");
  assert.equal(reading.forced, true, `an unbound carrier is a state change the next round must act on; got ${JSON.stringify(reading)}`);
  assert.match(String(reading.reason), /producer identity absent/, "the force names WHY (the unbound identity), not just a boolean");

  // …the forced round really writes a bound carrier (the clock and the round's own bypass agree).
  const landed = (await entry.run())[0];
  assert.equal(landed.value.action, "refreshed", `the forced round must refresh; got ${landed.value.action}: ${landed.reason}`);
  assert.equal(readGoalCarrier(root).producerBindingState, "bound");

  // NEGATIVE CONTROL: a bound carrier declaring this routine's cadence is 「judged, no force」 —
  // a clock that always forced would prove nothing.
  const settled = await entry.forceDue();
  assert.equal(settled.evaluated, true);
  assert.equal(settled.forced, false, `a bound carrier must not force; got ${JSON.stringify(settled)}`);
  assert.equal(settled.reason, null);

  // …and a cadence change under a bound carrier forces too (the OTHER state-change bypass).
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), refreshIntervalMinutes: DEFAULT_INTERVAL_MINUTES + 1 }, null, 1), "utf8");
  const cadence = await entry.forceDue();
  assert.equal(cadence.forced, true, `a carrier declaring another cadence must force; got ${JSON.stringify(cadence)}`);
  assert.match(String(cadence.reason), /cadence .*m/, "the force names the cadence mismatch");

  // HARD RULE 3b: an unreadable carrier is `evaluated:false`, NOT 「judged, no force」 — and it
  // must never be shaped like a force either.
  const blind = await table(root, {
    readCarrier: async () => {
      throw new Error("carrier unreadable");
    },
  }).entry.forceDue();
  assert.equal(blind.evaluated, false, `an unreadable carrier must be its own state; got ${JSON.stringify(blind)}`);
  assert.equal(blind.forced, false, "「判不了」 must not fabricate a state change");
});

// ── J: a FAILED attempt must not consume the state-change bypass (gap-meta-producer-attempt-key) ─
test("J — a failed refresh does not consume the producer-change bypass", async () => {
  const root = makeWorkspace();
  // A LEGACY carrier: produced by the real pipeline, then stripped of its `producerBinding` block —
  // exactly the document a writer from before AC-1012 leaves behind (fresh, evaluated:true, declares
  // this routine's cadence, and distinguishable from a current one only by its ABSENT binding).
  const first = (await table(root).entry.run())[0];
  assert.equal(first.state, "verified", `precondition: the first run must install a carrier; got ${first.state}: ${first.reason}`);
  const file = path.join(root, CARRIER_REL);
  const bound = JSON.parse(fs.readFileSync(file, "utf8"));
  delete bound.producerBinding;
  fs.writeFileSync(file, JSON.stringify(bound, null, 1), "utf8");
  assert.equal(readGoalCarrier(root).producerBindingState, "absent", "precondition: a pre-binding carrier");
  // The durable window is stamped by that first run, so ONLY the producer bypass can make a round due.

  let fail = true;
  const calls = [];
  const { entry } = table(root, {
    runReport: async (...args) => {
      calls.push(fail ? "fail" : "run");
      return fail
        ? { runId: "rep-failed", reportId: null, phase: "failed", error: "injected failure" }
        : runReportPipeline(...args);
    },
  });

  // Round 1: the bypass makes the round due; the refresh FAILS and installs nothing.
  const round1 = (await entry.run())[0];
  assert.equal(round1.state, "failed", `precondition: the round must attempt and fail; got ${round1.state}: ${round1.reason}`);
  assert.equal(calls.length, 1);

  // Round 2 — the observed state is UNCHANGED (still no binding). If the failed attempt had consumed
  // the bypass, this round would answer `not-due` and the legacy carrier would remain published as
  // current for the whole 720m interval (the AC-1012 / AC-1007 readings waiting it out).
  const round2 = (await entry.run())[0];
  assert.equal(calls.length, 2, `a failed refresh must leave the producer-change bypass ARMED; got ${calls.length} run(s) — ${round2.reason}`);
  assert.notEqual(round2.value.action, "not-due", `the round after a FAILED refresh must attempt again, got action=${round2.value.action}: ${round2.reason}`);
  assert.equal(round2.state, "failed");

  // …and the bypass is still once-per-OBSERVATION: once a BOUND carrier actually lands, the reading
  // is addressed and the next round is `current` with zero runs (⛔ no per-round duty cycle).
  fail = false;
  const round3 = (await entry.run())[0];
  assert.equal(round3.state, "verified", `the run that lands a bound carrier must verify; got ${round3.state}: ${round3.reason}`);
  assert.equal(round3.value.action, "refreshed");
  assert.equal(calls.length, 3);
  assert.equal(readGoalCarrier(root).producerBindingState, "bound", "the landed carrier is bound to the producer on disk");

  const round4 = (await entry.run())[0];
  assert.equal(round4.value.action, "current", `a bound carrier must end the bypass (once per observation); got ${round4.value.action}: ${round4.reason}`);
  assert.equal(calls.length, 3, "the settled observation must not run the pipeline again");
});

// ── AC-1012: the carrier is bound to its PRODUCER; a stale binding is not `current` ───────────
test("stale-producer-carrier-is-not-current", async () => {
  const root = makeWorkspace();
  const first = (await table(root).entry.run())[0];
  assert.equal(first.state, "verified", `precondition: the first round must write a bound carrier; got ${first.state}: ${first.reason}`);
  const file = path.join(root, CARRIER_REL);
  const pristine = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(pristine.producerBinding.producerSha, onDiskProducerSha(root), "precondition: the carrier is bound to the on-disk producer");

  // A carrier written by an OLDER report-service.ts: same document, different producer sha. The
  // durable window was stamped by the first round, so the interval alone answers `not-due` — only
  // the producer state change can make this round run.
  const staleSha = "b".repeat(40);
  assert.notEqual(staleSha, pristine.producerBinding.producerSha);
  fs.writeFileSync(
    file,
    JSON.stringify({ ...pristine, producerBinding: { ...pristine.producerBinding, producerSha: staleSha } }, null, 1),
    "utf8",
  );

  const calls = [];
  const { entry } = table(root, {
    runReport: async (...args) => {
      calls.push(args);
      return runReportPipeline(...args);
    },
  });
  const fact = (await entry.run())[0];

  assert.equal(calls.length, 1, `a stale producer must make THIS round run the pipeline; got ${calls.length} run(s) — ${fact.reason}`);
  assert.equal(fact.value.action, "refreshed", `the round must re-write the carrier, not report current/not-due; got ${fact.value.action}: ${fact.reason}`);
  // Both sides of the identity comparison are READINGS in the Fact — no need to infer them.
  assert.equal(fact.value.carrierProducerSha, staleSha.slice(0, 12));
  assert.equal(fact.value.onDiskProducerSha, onDiskProducerSha(root).slice(0, 12));
  assert.notEqual(fact.value.carrierProducerSha, fact.value.onDiskProducerSha);
  // …and the bytes on disk are bound to the on-disk producer again.
  assert.equal(readGoalCarrier(root).carrier.producerBinding.producerSha, onDiskProducerSha(root));
});

test("matching-producer-carrier-stays-current", async () => {
  const root = makeWorkspace();
  await table(root).entry.run();
  const file = path.join(root, CARRIER_REL);
  const before = fs.readFileSync(file, "utf8");

  // NEGATIVE CONTROL: a matching producer must still take the zero-run `current` path — otherwise
  // `producerForces` would be 「always re-run」 and the new condition would prove nothing.
  const calls = [];
  const { entry } = table(root, {
    runReport: async () => {
      calls.push("run");
      throw new Error("runReport must not be called for a matching producer");
    },
  });
  const fact = (await entry.run())[0];

  assert.equal(fact.state, "verified");
  assert.equal(fact.value.action, "current", `a matching producer must stay current; got ${fact.value.action}: ${fact.reason}`);
  assert.equal(calls.length, 0, "runReport must NOT be called when the producer matches");
  assert.equal(fs.readFileSync(file, "utf8"), before, "the carrier bytes must be untouched (no second report run)");
  assert.equal(fact.value.carrierProducerSha, onDiskProducerSha(root).slice(0, 12));
  assert.equal(fact.value.onDiskProducerSha, fact.value.carrierProducerSha);
});
// ── I: AC-1009 — the producer makes EVERY round an 「interrupt → resume」 pair ─────────────────
test("two-consecutive-refreshes-both-recovered", async () => {
  const service = await import(mod("packages/quay/src/report/report-service.ts"));
  const manifestStore = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));

  // The checkpoint is ONE named constant shared with the service (⛔ no second spelling that could
  // stop the child somewhere the producer does not expect).
  assert.equal(RUN_CHECKPOINT_PHASE, service.DEFAULT_REPORT_CHECKPOINT_PHASE,
    "the producer's checkpoint phase must be the service's own constant");
  assert.equal(RUN_CHECKPOINT_PHASE_ENV, service.REPORT_CHECKPOINT_PHASE_ENV,
    "the producer's checkpoint env name must be the service's own constant");

  const root = makeWorkspace();
  const first = await runReportPipeline(root, Date.now, DEFAULT_INTERVAL_MINUTES);
  assert.equal(first.phase, "succeeded", first.error);
  const firstCarrier = readGoalCarrier(root);
  assert.equal(firstCarrier.state, "ok", `${firstCarrier.state}: ${firstCarrier.reason ?? ""}`);
  assert.equal(firstCarrier.carrier.runId, first.runId, "the carrier must name the run the producer just produced");
  assert.equal(firstCarrier.carrier.refreshIntervalMinutes, DEFAULT_INTERVAL_MINUTES,
    "the resumed run's write phase must still project the producer's cadence (AC-991)");
  const firstRun = manifestStore.readRun(root, first.runId).run;
  assert.equal(firstRun.phase, "succeeded");
  assert.equal(firstRun.recovery?.state, "recovered",
    `round 1's run must carry a recovery record — got ${JSON.stringify(firstRun.recovery)}`);
  assert.equal(firstRun.phases.some((p) => Number.isInteger(p.attempt) && p.attempt >= 2), true,
    "round 1 must show the resumed phase as attempt ≥ 2");

  // A SECOND round: a brand-new run, again interrupted at the checkpoint and resumed.
  const second = await runReportPipeline(root, Date.now, DEFAULT_INTERVAL_MINUTES);
  assert.equal(second.phase, "succeeded", second.error);
  assert.notEqual(second.runId, first.runId, "each round is a NEW run (the carrier moves)");
  const secondCarrier = readGoalCarrier(root);
  assert.equal(secondCarrier.carrier.runId, second.runId);
  assert.equal(secondCarrier.carrier.refreshIntervalMinutes, DEFAULT_INTERVAL_MINUTES,
    "AC-991 does not regress in the second round");
  const secondRun = manifestStore.readRun(root, second.runId).run;
  assert.equal(secondRun.recovery?.state, "recovered",
    `round 2's carrier names a run with NO recovery record — got ${JSON.stringify(secondRun.recovery)}`);
  assert.equal(secondRun.phases.some((p) => Number.isInteger(p.attempt) && p.attempt >= 2), true);
  // The interrupted first attempt of the checkpoint phase is on the manifest: its started record was
  // written by the (dead) segment-1 process, and the resumed execution wrote attempt ≥ 2.
  assert.equal(secondRun.phases.some((p) => p.phase === RUN_CHECKPOINT_PHASE && p.status === "started"), true,
    "the interrupted attempt's started record must survive on the resumed manifest");
});

// ── AC1/AC2/AC3: the ① recovery is BOUNDED — an un-resumable orphan cannot wedge the producer ──
//
// Task gap-ac1012-unresumable-interrupted-run-wedges-report-refresh. The pre-fix shape: ① resumed
// every interrupted run and THREW on the first one that did not reach `succeeded`, so ONE
// permanently un-resumable orphan aborted every round before the write phase — the AC-989/AC-1012
// carrier was never rewritten again while the round Facts kept saying `report run failed —
// interrupted run … could not be resumed`. The fix is a bounded abandonment: the orphan is
// QUARANTINED by name (write-once record + terminal manifest) and the SAME call still prepares and
// executes a new run.

const storeUrl = mod("packages/quay/src/report/run-store/run-recovery.ts");
const manifestUrl = mod("packages/quay/src/report/run-store/run-manifest.ts");
const serviceUrl = mod("packages/quay/src/report/report-service.ts");
const namespaceUrl = mod("packages/quay/src/report/report-namespace.ts");

/** The workspace's two fixture tasks, read the way the pipeline's own prepare step reads them. */
function fixtureTasks(root) {
  return ["fix-one", "fix-two"].map((id) => ({
    id,
    title: `fixture ${id}`,
    status: "ready",
    labels: ["gap"],
    body: fs.readFileSync(path.join(root, "tasks", `${id}.md`), "utf8"),
  }));
}

/** Produce a GENUINELY interrupted run through the production checkpoint seam
 *  (`QUAY_REPORT_CHECKPOINT_PHASE`): the manifest on disk is `phase:"running"` with a dangling
 *  `started` record and an executor pid whose cmdline does not name the run (this process). */
async function interruptedRun(root) {
  const service = await import(serviceUrl);
  const namespace = await import(namespaceUrl);
  const prepared = service.prepareReportRun({
    root,
    tasks: fixtureTasks(root),
    provider: "native",
    namespace: namespace.resolveExtractionNamespace(root).namespace,
    execution: "inline",
  });
  const previous = process.env[service.REPORT_CHECKPOINT_PHASE_ENV];
  process.env[service.REPORT_CHECKPOINT_PHASE_ENV] = service.DEFAULT_REPORT_CHECKPOINT_PHASE;
  try {
    const stopped = await service.executeReportRun({ root, runId: prepared.runId });
    assert.equal(stopped.run.phase, "running", `precondition: the checkpoint must leave the run running — ${stopped.error}`);
  } finally {
    if (previous === undefined) delete process.env[service.REPORT_CHECKPOINT_PHASE_ENV];
    else process.env[service.REPORT_CHECKPOINT_PHASE_ENV] = previous;
  }
  const store = { ...(await import(storeUrl)), ...(await import(manifestUrl)) };
  assert.equal(store.findInterruptedRuns(root).some((r) => r.runId === prepared.runId), true,
    "precondition: the checkpoint run is returned as interrupted");
  return prepared.runId;
}

/** Make every resume in this workspace fail for a REAL, named reason: the frozen snapshot the run
 *  would continue from is gone (`frozen snapshot … is absent`). ⛔ Not a mocked failure. */
function dropFrozenSnapshots(root) {
  fs.rmSync(path.join(root, REPORT_LAYOUT.snapshotsDir), { recursive: true, force: true });
}

test("AC1 — an un-resumable orphan is quarantined by name and the SAME call still writes a run", async () => {
  const root = makeWorkspace();
  const store = { ...(await import(storeUrl)), ...(await import(manifestUrl)) };
  const orphanId = await interruptedRun(root);
  dropFrozenSnapshots(root);

  const summary = await runReportPipeline(root, Date.now, DEFAULT_INTERVAL_MINUTES);

  // ① The round reached `prepareReportRun` and executed a NEW run (the pre-fix throw never got here).
  assert.notEqual(summary.runId, orphanId, "the round must prepare a NEW run, not reuse the orphan");
  assert.equal(summary.phase, "succeeded", summary.error ?? "");
  // ② …and it NAMES the orphan it abandoned, with the resume's own reason.
  assert.equal(summary.interruptedRuns.length, 1, JSON.stringify(summary.interruptedRuns));
  const [abandoned] = summary.interruptedRuns;
  assert.equal(abandoned.runId, orphanId);
  assert.equal(abandoned.disposition, "quarantined");
  assert.match(String(abandoned.reason), /could not be resumed \(resumed\)/);
  assert.match(String(abandoned.reason), /frozen snapshot .* is absent/);

  // ③ The abandonment is PERSISTED (硬规则 3b: a return value is not a record).
  const quarantine = store.readQuarantine(root, orphanId);
  assert.equal(quarantine.state, "ok", `the quarantine record must be readable: ${quarantine.reason ?? ""}`);
  assert.equal(quarantine.record.schema, "quay-report-quarantine/v1");
  assert.equal(quarantine.record.runId, orphanId);
  assert.equal(quarantine.record.side, "orphan-resume");
  assert.equal(quarantine.record.resumedFromPhase, RUN_CHECKPOINT_PHASE);
  assert.ok(quarantine.record.reason.trim().length > 0, "the record must carry a NAMED reason, never a boolean");
  assert.match(quarantine.record.reason, /frozen snapshot .* is absent/);
  assert.equal(Number.isFinite(Date.parse(quarantine.record.quarantinedAt)), true,
    `quarantinedAt=${JSON.stringify(quarantine.record.quarantinedAt)}`);
  assert.equal(quarantine.record.terminalPhase, "failed");

  // ④ …the manifest is TERMINAL, so the run cannot come back as a fresh duty.
  assert.equal(store.readRun(root, orphanId).run.phase, "failed");
  assert.equal(store.readRun(root, orphanId).run.executorPid, null);
  assert.deepEqual(store.findInterruptedRuns(root).map((r) => r.runId), []);

  // ⑤ The carrier the producer exists for DID land, and it names the new run.
  assert.equal(readGoalCarrier(root).carrier.runId, summary.runId);
});

test("AC1-negative — when the NEW run also fails, the Fact names BOTH failures", async () => {
  const root = makeWorkspace();
  const store = { ...(await import(storeUrl)), ...(await import(manifestUrl)) };
  const orphanId = await interruptedRun(root);
  dropFrozenSnapshots(root);
  // The new run's FIRST step is the store read; a malformed task file makes it a NAMED failure.
  fs.writeFileSync(path.join(root, "tasks", "broken.md"), "---\nid: broken\ntitle: [unclosed\n---\n\nbody\n", "utf8");

  const fact = (await table(root).entry.run())[0];

  assert.equal(fact.state, "failed", `the round must be failed, got ${fact.state}: ${fact.reason}`);
  assert.match(fact.reason, /report run failed/, "the NEW run's failure must be named");
  assert.match(fact.reason, new RegExp(orphanId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    "the abandoned orphan must be named too — ⛔ never silently dropped behind the new run's failure");
  assert.match(fact.reason, /could not be resumed/);
  // The orphan was abandoned EXACTLY once: the record is on disk and it is no longer interrupted.
  assert.equal(store.readQuarantine(root, orphanId).state, "ok");
  assert.deepEqual(store.findInterruptedRuns(root).map((r) => r.runId), []);
  // The Fact's structured reading agrees with the record (⛔ not just a sentence in `reason`).
  assert.equal(Array.isArray(fact.value.interruptedRuns), true, JSON.stringify(fact.value));
});

test("AC2 — three rounds, three un-resumable orphans: the interrupted set does NOT grow", async () => {
  const root = makeWorkspace();
  const store = { ...(await import(storeUrl)), ...(await import(manifestUrl)) };
  const rounds = [];
  for (let round = 1; round <= 3; round += 1) {
    const orphanId = await interruptedRun(root);
    dropFrozenSnapshots(root);
    const before = store.findInterruptedRuns(root).map((r) => r.runId);
    assert.deepEqual(before, [orphanId], `round ${round}: the new orphan is the only interrupted run before the round`);

    const summary = await runReportPipeline(root, Date.now, DEFAULT_INTERVAL_MINUTES);
    assert.equal(summary.phase, "succeeded", `round ${round}: ${summary.error ?? ""}`);
    assert.equal(summary.interruptedRuns.some((r) => r.runId === orphanId && r.disposition === "quarantined"), true,
      `round ${round} must quarantine ${orphanId}: ${JSON.stringify(summary.interruptedRuns)}`);

    const after = store.findInterruptedRuns(root).map((r) => r.runId);
    const quarantine = store.readQuarantine(root, orphanId);
    rounds.push({ round, orphanId, newRunId: summary.runId, before, after, reason: quarantine.record?.reason ?? null });
    assert.deepEqual(after, [], `round ${round}: a quarantined run must not be returned again (count=${after.length})`);
    assert.equal(quarantine.state, "ok", `round ${round}: the abandoned run must have a record`);
    assert.ok(quarantine.record.reason.trim().length > 0, `round ${round}: every abandoned run names WHY`);
  }
  // The COUNT never grows, and every abandoned run has its own named record.
  assert.deepEqual(rounds.map((r) => r.after.length), [0, 0, 0]);
  assert.equal(new Set(rounds.map((r) => r.orphanId)).size, 3);
  console.log(`AC2 readings: ${JSON.stringify(rounds)}`);
});

test("AC2-throwing-resume — a resume that THROWS is still terminalised (no permanent orphan)", async () => {
  const root = makeWorkspace();
  const store = { ...(await import(storeUrl)), ...(await import(manifestUrl)) };
  const orphanId = await interruptedRun(root);
  assert.deepEqual(store.findInterruptedRuns(root).map((r) => r.runId), [orphanId]);

  // A resume that dies before it can finalise leaves the run `running` — the accumulation shape.
  const summary = await runReportPipeline(root, Date.now, DEFAULT_INTERVAL_MINUTES, {
    resumeRun: async () => {
      throw new Error("injected: the recovery entry died mid-resume");
    },
  });

  assert.equal(summary.phase, "succeeded", summary.error ?? "");
  const [abandoned] = summary.interruptedRuns;
  assert.equal(abandoned.runId, orphanId);
  assert.equal(abandoned.disposition, "quarantined");
  assert.match(String(abandoned.reason), /the recovery entry threw: injected/);

  // The manifest was LEFT `running` by the throwing resume ⇒ the quarantine must terminalise it,
  // otherwise the next round finds the same orphan and the set grows without bound.
  const run = store.readRun(root, orphanId).run;
  assert.equal(run.phase, "failed", "a quarantined run must be terminalised, not left running");
  assert.equal(run.executorPid, null, "a terminal run has no executor");
  assert.match(String(run.error), /^quarantined: /);
  assert.equal(store.readQuarantine(root, orphanId).state, "ok");
  assert.deepEqual(store.findInterruptedRuns(root).map((r) => r.runId), []);
});

test("AC3 — a round abandoned by the caller-side stop grace leaves NO permanent orphan", async () => {
  const root = makeWorkspace();
  const service = await import(serviceUrl);
  const store = { ...(await import(storeUrl)), ...(await import(manifestUrl)) };

  // CALL 1 — the pipeline runs in a CHILD process and is ABANDONED mid-round: the caller gives up
  // after the stop grace (STOP_GRACE_MS_DEFAULT) and kills the round, and the segment-1 executor
  // (held open at the checkpoint by QUAY_REPORT_CHECKPOINT_PAUSE_MS) dies with it. That is the
  // 2026-12-21T13:26:48Z shape: `stopped-mid-round`, a `running` manifest, a dead executor.
  const script = [
    `const m = await import(${JSON.stringify(pathToFileURL(path.join(REPO_ROOT, "plugin/scripts/report-refresh-routine.ts")).href)});`,
    `await m.runReportPipeline(${JSON.stringify(root)}, Date.now, ${DEFAULT_INTERVAL_MINUTES});`,
  ].join("\n");
  const child = spawn(process.execPath, ["--no-warnings", "--experimental-strip-types", "--input-type=module", "-e", script], {
    cwd: REPO_ROOT,
    env: { ...process.env, [service.REPORT_CHECKPOINT_PAUSE_ENV]: "60000" },
    stdio: "ignore",
  });
  const runsDir = path.join(root, REPORT_LAYOUT.runsDir);
  let abandonedRun = null;
  const deadline = Date.now() + 180_000;
  while (abandonedRun === null && Date.now() < deadline) {
    for (const name of fs.existsSync(runsDir) ? fs.readdirSync(runsDir) : []) {
      const read = store.readRun(root, name);
      if (read.state === "ok" && read.run && read.run.phase === "running" && store.danglingStartedPhase(read.run)) {
        abandonedRun = read.run;
        break;
      }
    }
    if (abandonedRun === null) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(abandonedRun, "the abandoned round must leave a running manifest with a dangling started phase");
  try { if (typeof abandonedRun.executorPid === "number") process.kill(abandonedRun.executorPid, "SIGKILL"); } catch { /* already gone */ }
  child.kill("SIGKILL");
  await new Promise((resolve) => child.once("exit", resolve));
  // Wait until the executor pid is really gone (`/proc` miss), so the liveness reading is a fact.
  const executorGone = () => {
    try { process.kill(abandonedRun.executorPid, 0); return false; } catch { return true; }
  };
  while (!executorGone() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50));

  const before = store.findInterruptedRuns(root);
  const phaseAfterAbandon = store.readRun(root, abandonedRun.runId).run.phase;
  assert.equal(phaseAfterAbandon, "running", "precondition: the abandoned round left the run non-terminal");
  assert.deepEqual(before.map((r) => r.runId), [abandonedRun.runId], `precondition: ${JSON.stringify(before.map((r) => r.runId))}`);

  // CALL 2 — the next round must make progress: resume it, or quarantine it and continue.
  const summary = await runReportPipeline(root, Date.now, DEFAULT_INTERVAL_MINUTES);
  assert.equal(summary.phase, "succeeded", summary.error ?? "");
  const disposition = summary.interruptedRuns.find((r) => r.runId === abandonedRun.runId);
  assert.ok(disposition, `the next round must report the orphan: ${JSON.stringify(summary.interruptedRuns)}`);
  assert.ok(["resumed", "quarantined"].includes(disposition.disposition), JSON.stringify(disposition));
  if (disposition.disposition === "resumed") {
    assert.equal(store.readRun(root, abandonedRun.runId).run.phase, "succeeded",
      "a resumed orphan must be TERMINAL at succeeded, not left running");
  }
  const afterCount = store.findInterruptedRuns(root).length;
  assert.equal(afterCount, 0, `one stop must not buy a permanently wedged run; got ${afterCount}`);
  console.log(`AC3 readings: ${JSON.stringify({
    call1: { runId: abandonedRun.runId, phase: phaseAfterAbandon, interrupted: before.length },
    call2: { disposition, phase: store.readRun(root, abandonedRun.runId).run.phase, interrupted: afterCount, newRunId: summary.runId },
  })}`);
});


// ════════════════════════════════════════════════════════════════════════════════════════════════
// GOAL-923 / AC-1048 — THE MODEL WINDOW (one producer, two windows)
//
// The deterministic window above keeps the AC-989 carrier live and, by the promotion gate's own
// judgement, can never hold the FORMAL `.quay/reports/latest.json` pointer. These arms judge the
// SECOND window: it must PREPARE a real model plan (asserted at the prepare seam — 「a spawn
// happened」 is not the assertion), never double-start while a run is in flight, never disturb the
// deterministic window, and never read a frozen/claimed promotion as fresh.
//
// ⛔ No test spawns a model. The terminal runs here go through the PRODUCTION adapter with its host
// REPLAYED (`replaySpawn`) — the same discipline as report-promotion-single-rule.test.mjs.
// ════════════════════════════════════════════════════════════════════════════════════════════════

const { REPORT_MODEL_CALL_SCHEMA } = await import(mod("packages/quay/src/report/report-model-call.ts"));
// The run carriers live in `report/run-store/` siblings since the god-package split
// (`report-run-store.ts` is the report DOCUMENT, not a run carrier) — read them from their owners.
const { writeRun: writeRunManifest, readRun: readRunManifest } = await import(
  mod("packages/quay/src/report/run-store/run-manifest.ts")
);
const { readLatest: readLatestPointer } = await import(mod("packages/quay/src/report/run-store/latest-pointer.ts"));
const { resolveExtractionNamespace } = await import(mod("packages/quay/src/report/report-namespace.ts"));

/** A `report-refresh:` section + (optionally) the canonical served-model declaration. The section's
 *  own keys are read by the routine; `served_model` is the workspace's ONE canonical declaration the
 *  model window refuses to guess. */
function writeModelConfig(root, { servedModel = "v4.1flash", modelWindow = null, modelInterval = null, interval = "interval:720m", reportRefresh = true } = {}) {
  const lines = ["loop:"];
  if (reportRefresh) {
    lines.push("  report_refresh:", "    enabled: true", `    interval: ${interval}`);
    if (modelWindow !== null) lines.push(`    model_window: ${modelWindow}`);
    if (modelInterval !== null) lines.push(`    model_interval: ${modelInterval}`);
  }
  if (servedModel !== null) lines.push("  semantic_warmup:", `    served_model: ${servedModel}`);
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), `${lines.join("\n")}\n`, "utf8");
}

/** A fixture with BOTH demands: the AC-989 carrier criterion (deterministic window) AND a tracked
 *  criterion that reads the FORMAL latest pointer (the model window's `auto` demand). */
function makeModelWorkspace(opts = {}) {
  const root = makeWorkspace({ tasks: opts.tasks !== false, demand: true, config: opts.config ?? null });
  writeModelConfig(root, opts);
  fs.writeFileSync(
    path.join(root, "goals", "AC-1048-fixture.md"),
    [
      "---",
      "id: AC-1048-fixture",
      "title: fixture criterion that reads the FORMAL latest pointer",
      "status: active",
      "kind: criterion",
      "goal: GOAL-923",
      `criterion: "node -e \\"require('fs').statSync('${LATEST_POINTER_REL}')\\""`,
      "---",
      "",
      "fixture body",
      "",
    ].join("\n"),
    "utf8",
  );
  return root;
}

/** Run the routine's OWN CLI entry (the exact command AC3 uses), from the repo root. */
function runRoutineCli(root, env = {}, extraArgs = []) {
  const res = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", path.join(REPO_ROOT, "plugin", "scripts", "report-refresh-routine.ts"), "--root", root, "--json", ...extraArgs],
    { cwd: REPO_ROOT, env: { ...process.env, ...env }, encoding: "utf8", timeout: 360_000, maxBuffer: 64 * 1024 * 1024 },
  );
  let fact = null;
  try { fact = JSON.parse(String(res.stdout ?? "").trim()); } catch { fact = null; }
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "", fact };
}

/** The production adapter's host REPLAYED: answers every shard in the request's own schema. ⛔ No
 *  model process is ever spawned; `servedModel` is a parameter so the promotion gate's refusal arm
 *  can be produced honestly (a host that reports NO served model ⇒ a report that cannot be latest). */
function replaySpawn(servedModel) {
  const seen = [];
  const spawn = async (argv, opts) => {
    const callId = argv[argv.indexOf("--call-id") + 1];
    const kind = argv[argv.indexOf("--kind") + 1];
    const prompt = opts.stdinData;
    seen.push({ callId, kind });
    const ids = [...String(prompt).matchAll(/^\[([^\]]+)\]/gm)].map((m) => m[1]);
    const claims = ids.map((id, i) =>
      kind === "map" ? { text: `model claim ${i} of ${callId}`, unitId: id } : { text: `model merge ${i} of ${callId}`, claimId: id },
    );
    const answer = {
      schema: REPORT_MODEL_CALL_SCHEMA, ok: true, callId, kind, level: kind === "map" ? 0 : 1, claims,
      servedModel, declaredModel: servedModel,
      usage: { actualTokens: 11, inputTokens: 10, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUsd: 0.01, source: "launcher" },
      turns: 1, stopReason: "end_turn", terminal: "ok", reason: null, launcher: "replay", argv,
      promptChars: String(prompt).length, promptViaStdin: true, wallMs: 1, stdoutBytes: 1, stderrTail: null,
    };
    return { status: 0, stdout: JSON.stringify(answer), stderr: "", error: null };
  };
  return { spawn, seen };
}

/** Prepare + execute ONE replayed model run through the PRODUCTION adapter (no model spawned). */
async function makeTerminalModelRun(root, { servedModel = "v4.1flash" } = {}) {
  const service = await import(mod("packages/quay/src/report/report-service.ts"));
  const ns = resolveExtractionNamespace(root, { servedModel: "v4.1flash" });
  const prepared = service.prepareReportRun({
    root,
    tasks: fixtureTasks(root),
    provider: "native",
    namespace: ns.namespace,
    execution: "inline",
    synthesis: { source: "model", role: MODEL_WINDOW_ROLE, limits: { timeoutMs: 5_000, maxTurns: 2, concurrency: 1, retries: 0, maxWallMs: 60_000, retryBackoffMs: 1 } },
  });
  const { spawn: replay } = replaySpawn(servedModel);
  const result = await service.executeReportRun({ root, runId: prepared.runId, spawn: replay, hostArgv: ["/replay/node", "/replay/report-model-host.ts"], sleep: async () => {} });
  return { runId: prepared.runId, result };
}

/** Write the durable map so a round sees exactly the given model run and the deterministic window is
 *  rate-limited (a fast round: the model window's reading is the one under test). */
function stampDurable(root, updates) {
  const file = path.join(root, ".quay", "routine-last-run.json");
  const map = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  Object.assign(map, updates);
  fs.writeFileSync(file, JSON.stringify(map, null, 1), "utf8");
}

/** A model run left `phase:"running"` with a GENUINELY live executor: a child whose argv names the
 *  run id (that is exactly the reading `executorAlive` takes — ⛔ not a fabricated boolean). */
function startLiveExecutor(runId) {
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 120000)", runId], { stdio: "ignore", detached: false });
  return child;
}

function writeRunningManifest(root, runId, executorPid) {
  const read = readRunManifest(root, runId);
  assert.equal(read.state, "ok", `fixture run manifest: ${read.state} ${read.reason ?? ""}`);
  const run = read.run;
  run.phase = "running";
  run.executorPid = executorPid;
  run.updatedAt = new Date().toISOString();
  writeRunManifest(root, run);
}

// ── AC1-①: the ACTUAL synthesis argument is a model plan (asserted at the prepare seam) ───────
test("AC1-① — the model window prepares a MODEL plan: source=model, role=report-synthesizer, limits non-empty", async () => {
  const root = makeModelWorkspace();
  const seen = [];
  let spawns = 0;
  const { entry } = table(root, {
    modelWindow: {
      prepare: (args) => {
        seen.push(args);
        return { runId: "rep-fixture-model-ac1", snapshotId: "snap:fixture", servedModel: args.servedModel };
      },
      spawnExecutor: () => {
        spawns += 1;
        return { pid: null, logPath: "/fixture/execute.log", error: null };
      },
    },
  });

  const fact = (await entry.run())[0];
  const model = fact.value.modelWindow;
  assert.ok(model, `the model window must be assembled and its reading a FIELD — got ${JSON.stringify(fact.value)}`);
  assert.equal(seen.length, 1, `exactly ONE prepare call this round, got ${seen.length}: ${model.reason}`);
  assert.equal(spawns, 1, "the prepared run must be handed to the detached spawner");
  const synthesis = seen[0].synthesis;
  assert.equal(synthesis.source, "model", `AC1-①: the prepare path must receive source:"model", got ${JSON.stringify(synthesis)}`);
  assert.equal(synthesis.role, "report-synthesizer", `AC1-①: role must be report-synthesizer, got ${JSON.stringify(synthesis.role)}`);
  assert.ok(synthesis.limits && Object.keys(synthesis.limits).length > 0, `AC1-①: limits must be non-empty, got ${JSON.stringify(synthesis.limits)}`);
  assert.equal(seen[0].servedModel, "v4.1flash", "the run is prepared under the DECLARED namespace, never a default");
  assert.equal(model.action, "started");
  assert.equal(model.runId, "rep-fixture-model-ac1");
  console.log(`AC1-① readings: ${JSON.stringify({ synthesis, servedModel: seen[0].servedModel, action: model.action })}`);
});

// ── AC1-②: an in-flight model run with a LIVE executor ⇒ ZERO new runs ───────────────────────
test("AC1-② — an in-flight model run with a live executor prepares ZERO new runs and records not-evaluated:running", async () => {
  const root = makeModelWorkspace();
  const service = await import(mod("packages/quay/src/report/report-service.ts"));
  const ns = resolveExtractionNamespace(root, { servedModel: "v4.1flash" });
  const prepared = service.prepareReportRun({
    root, tasks: fixtureTasks(root), provider: "native", namespace: ns.namespace, execution: "detached",
    synthesis: { source: "model", role: MODEL_WINDOW_ROLE, limits: { timeoutMs: 5_000, maxTurns: 2, concurrency: 1, retries: 0, maxWallMs: 60_000, retryBackoffMs: 1 } },
  });
  const child = startLiveExecutor(prepared.runId);
  try {
    writeRunningManifest(root, prepared.runId, child.pid);
    stampDurable(root, { [MODEL_WINDOW_RUN_KEY]: prepared.runId, [MODEL_WINDOW_PID_KEY]: child.pid, [MODEL_WINDOW_LAST_KEY]: Date.now() });
    // The liveness reading is a REAL /proc + cmdline read of the child above.
    const live = (await import(mod("packages/quay/src/report/run-store/run-recovery.ts"))).executorAlive(child.pid, prepared.runId);
    assert.equal(live.alive, true, `precondition: the fixture executor must be live — ${live.reason}`);

    let prepares = 0;
    const { entry } = table(root, {
      modelWindow: {
        prepare: (args) => { prepares += 1; return { runId: "rep-must-not-happen", snapshotId: "snap:x", servedModel: args.servedModel }; },
        spawnExecutor: () => ({ pid: null, logPath: null, error: "the test forbids a spawn here" }),
      },
    });
    const fact = (await entry.run())[0];
    const model = fact.value.modelWindow;
    assert.equal(prepares, 0, `AC1-②: an in-flight run must prepare ZERO new runs, got ${prepares}: ${model.reason}`);
    assert.equal(model.action, "running", `AC1-②: got ${model.action}: ${model.reason}`);
    assert.match(model.reason, /not-evaluated:running/, "AC1-②: the reason must NAME the running state");
    assert.equal(model.runId, prepared.runId);
    console.log(`AC1-② readings: ${JSON.stringify({ prepares, action: model.action, reason: model.reason, pid: child.pid })}`);
  } finally {
    child.kill("SIGKILL");
  }
});

// ── AC1-③: the deterministic window is unaffected in the SAME round ─────────────────────────
test("AC1-③ — in the same round the deterministic window still lands the AC-989 carrier (evaluated:true)", async () => {
  const root = makeModelWorkspace();
  const { entry } = table(root, {
    modelWindow: {
      prepare: (args) => ({ runId: "rep-fixture-model-ac1c", snapshotId: "snap:fixture", servedModel: args.servedModel }),
      spawnExecutor: () => ({ pid: null, logPath: "/fixture/execute.log", error: null }),
    },
  });
  const fact = (await entry.run())[0];
  // Top-level state/value.action are the DETERMINISTIC window's, unchanged (AC1-③ quotes these).
  assert.equal(fact.state, "verified", `AC1-③: deterministic window must verify; got ${fact.state}: ${fact.reason}`);
  assert.equal(fact.value.action, "refreshed", `AC1-③: deterministic window must refresh; got ${fact.value.action}: ${fact.reason}`);
  assert.equal(fact.value.evaluated, true, "AC1-③: the AC-989 carrier is a real measurement");
  const carrier = readGoalCarrier(root);
  assert.equal(carrier.state, "ok");
  assert.equal(carrier.carrier.evaluated, true, `AC1-③: carrier reason ${carrier.carrier.reason ?? ""}`);
  // …and the model window is a SEPARATE field, not folded into that action.
  assert.equal(fact.value.modelWindow.action, "started");
  console.log(`AC1-③ readings: ${JSON.stringify({ state: fact.state, action: fact.value.action, evaluated: fact.value.evaluated, modelWindow: fact.value.modelWindow.action })}`);
});

// ── AC2-①: a promotion claim the pointer does not carry ⇒ exit 1 (drill) ─────────────────────
test("AC2-① — a model round that claims the promotion while latest.json names another run exits 1", async () => {
  const root = makeModelWorkspace();
  const { runId } = await makeTerminalModelRun(root);
  // Healthy first: default path exits 0 (the pointer NAMES the run).
  stampDurable(root, { [ROUTINE_NAME]: Date.now(), [MODEL_WINDOW_RUN_KEY]: runId, [MODEL_WINDOW_LAST_KEY]: Date.now() });
  const healthy = runRoutineCli(root);
  assert.equal(healthy.status, 0, `default path must exit 0 on a healthy promotion; got ${healthy.status}: ${healthy.stderr}`);
  assert.equal(healthy.fact.value.modelWindow.action, "fresh");

  // The DRILL: the producer now ASSERTS the promotion while the pointer names another run. The
  // permanent cross-check must catch it — exit 1, first sentence quotes the latest.json readback.
  const latest = readLatestPointer(root);
  fs.writeFileSync(
    path.join(root, LATEST_POINTER_REL),
    JSON.stringify({ schema: "quay-report-latest/v1", runId: "rep-other-run", reportId: "report:other", snapshotId: "snap:other", updatedAt: new Date().toISOString() }, null, 1),
    "utf8",
  );
  assert.notEqual(latest.pointer.runId, "rep-other-run", "precondition: the pointer was healthy before the tamper");
  const drilled = runRoutineCli(root, { [DRILL_CLAIM_MOVED_ENV]: "1" });
  assert.equal(drilled.status, 1, `the claim must be refused with exit 1; got ${drilled.status}: ${drilled.stderr}`);
  const firstStderr = String(drilled.stderr ?? "").trim().split("\n")[0] ?? "";
  assert.match(firstStderr, /latest\.json readback/, `the first stderr line must name the pointer readback, got ${JSON.stringify(firstStderr)}`);
  assert.equal(drilled.fact.value.modelWindow.state, "failed");
  console.log(`AC2-① readings: ${JSON.stringify({ env: DRILL_CLAIM_MOVED_ENV, defaultExit: healthy.status, drillExit: drilled.status, stderrFirst: firstStderr })}`);
});

// ── AC2-②: the model window refuses a deterministic plan ⇒ exit 1 (drill) ────────────────────
test("AC2-② — a model window handed a deterministic plan exits 1 and names it", async () => {
  const root = makeModelWorkspace();
  stampDurable(root, { [ROUTINE_NAME]: Date.now() });
  const drilled = runRoutineCli(root, { [DRILL_DETERMINISTIC_PLAN_ENV]: "1" });
  assert.equal(drilled.status, 1, `a deterministic plan must be refused with exit 1; got ${drilled.status}: ${drilled.stderr}`);
  const firstStderr = String(drilled.stderr ?? "").trim().split("\n")[0] ?? "";
  assert.match(firstStderr, /model window prepared a deterministic plan/, `got ${JSON.stringify(firstStderr)}`);
  assert.equal(drilled.fact.value.modelWindow.state, "failed");
  // The GUARD itself is a pure function, exercised with no env seam at all: a real plan passes.
  const real = await import(mod("plugin/scripts/report-refresh-routine.ts"));
  const plan = await real.modelWindowSynthesisPlan();
  assert.equal(assertModelWindowSynthesisPlan(plan).ok, true, `a real plan must pass the guard: ${JSON.stringify(plan)}`);
  assert.equal(assertModelWindowSynthesisPlan({ source: "deterministic", role: null, limits: null }).ok, false);
  console.log(`AC2-② readings: ${JSON.stringify({ env: DRILL_DETERMINISTIC_PLAN_ENV, exit: drilled.status, stderrFirst: firstStderr })}`);
});

// ── AC2-③: a run without provenance.transport is NOT fresh (named reason in the Fact) ────────
test("AC2-③ — a model run whose provenance.transport is missing is not counted as a fresh latest", async () => {
  const root = makeModelWorkspace();
  const { runId } = await makeTerminalModelRun(root);
  stampDurable(root, { [ROUTINE_NAME]: Date.now(), [MODEL_WINDOW_RUN_KEY]: runId, [MODEL_WINDOW_LAST_KEY]: Date.now() });
  const drilled = runRoutineCli(root, { [DRILL_NO_TRANSPORT_ENV]: "1" });
  const model = drilled.fact.value.modelWindow;
  assert.equal(model.fresh, false, `a run with no transport must not be fresh: ${JSON.stringify(model)}`);
  assert.equal(model.action, "stale");
  assert.match(model.reason, /provenance\.transport/, `the reason must name provenance.transport, got ${model.reason}`);
  assert.notEqual(drilled.status, 0, "a stale/unevaluable model window is not exit 0");
  console.log(`AC2-③ readings: ${JSON.stringify({ env: DRILL_NO_TRANSPORT_ENV, exit: drilled.status, action: model.action, reason: model.reason })}`);
});

// ── AC4-①: frozen and fresh are DIFFERENT shapes; 「frozen」 is decided by `fresh` ────────────
test("AC4-① — fresh (moved:true+age) and frozen (moved:false+reasons+age/threshold) are distinguishable", async () => {
  // FRESH — a promotable replayed model run, pointed at by the formal pointer.
  const freshRoot = makeModelWorkspace();
  const freshRun = await makeTerminalModelRun(freshRoot);
  stampDurable(freshRoot, { [ROUTINE_NAME]: Date.now(), [MODEL_WINDOW_RUN_KEY]: freshRun.runId, [MODEL_WINDOW_LAST_KEY]: Date.now() });
  const freshFact = runRoutineCli(freshRoot).fact;
  const fresh = freshFact.value.modelWindow;
  assert.equal(fresh.fresh, true, `fresh arm: ${JSON.stringify(fresh)}`);
  assert.equal(fresh.moved, true);
  assert.equal(fresh.latestRunId, freshRun.runId);
  assert.equal(typeof fresh.ageMinutes, "number");
  assert.equal(fresh.thresholdMinutes, modelWindowThresholdMinutes(DEFAULT_INTERVAL_MINUTES));

  // FROZEN — a model run the promotion gate refuses BY NAME (a host that reports no served model
  // ⇒ `modelSynthesis.servedModel:null`): `moved:false` + named reasons, never fresh.
  const staleRoot = makeModelWorkspace();
  const staleRun = await makeTerminalModelRun(staleRoot, { servedModel: null });
  const staleRead = readRunManifest(staleRoot, staleRun.runId).run;
  assert.equal(staleRead.phase, "succeeded", `precondition: the run is terminal/succeeded — ${staleRead.error ?? ""}`);
  assert.equal(staleRead.latestPromotion?.moved, false, `precondition: the gate refused the pointer — ${JSON.stringify(staleRead.latestPromotion)}`);
  assert.ok((staleRead.latestPromotion?.reasons ?? []).length > 0, "precondition: the refusal carries NAMED reasons");
  stampDurable(staleRoot, { [ROUTINE_NAME]: Date.now(), [MODEL_WINDOW_RUN_KEY]: staleRun.runId, [MODEL_WINDOW_LAST_KEY]: Date.now() });
  const staleFact = runRoutineCli(staleRoot).fact;
  const stale = staleFact.value.modelWindow;
  assert.equal(stale.fresh, false, `frozen arm: ${JSON.stringify(stale)}`);
  assert.equal(stale.moved, false);
  assert.ok(stale.reasons.length > 0, "the frozen reading must carry the gate's named reasons");
  assert.equal(typeof stale.ageMinutes, "number");
  assert.equal(stale.thresholdMinutes, modelWindowThresholdMinutes(DEFAULT_INTERVAL_MINUTES));
  assert.match(stale.reason, /frozen:/, "the frozen verdict names itself (⛔ never the fresh shape)");
  console.log(`AC4-① readings: ${JSON.stringify({
    fresh: { action: fresh.action, moved: fresh.moved, latestRunId: fresh.latestRunId, ageMinutes: fresh.ageMinutes, thresholdMinutes: fresh.thresholdMinutes, fresh: fresh.fresh },
    frozen: { action: stale.action, moved: stale.moved, reasons: stale.reasons, ageMinutes: stale.ageMinutes, thresholdMinutes: stale.thresholdMinutes, fresh: stale.fresh, reason: stale.reason },
  })}`);
});

// ── AC4-②: still ONE producer — the assembly call-site count did not grow ────────────────────
test("AC4-② — the routine has exactly the same assembly call-site count as before (no second producer)", () => {
  // BEFORE = the last committed tree (this task does not touch the driver at all); AFTER = the tree
  // under test. The AC's sentence is 「count before/count after are the SAME」 — ⛔ not 「the count is
  // 1」, which would encode an incidental number instead of a non-growth invariant.
  const head = spawnSync("git", ["-C", REPO_ROOT, "show", "HEAD:plugin/scripts/quality-gate-driver.ts"], { encoding: "utf8" });
  assert.equal(head.status, 0, `git show HEAD must answer: ${head.stderr ?? ""}`);
  const countIn = (text) => (String(text).match(/reportRefreshRoutineFromConfig/g) ?? []).length;
  const before = countIn(head.stdout);
  const after = countIn(fs.readFileSync(path.join(REPO_ROOT, "plugin/scripts/quality-gate-driver.ts"), "utf8"));
  assert.equal(after, before, `the model window must not add an assembly call site: before=${before} after=${after}`);
  const routine = fs.readFileSync(path.join(REPO_ROOT, "plugin/scripts/report-refresh-routine.ts"), "utf8");
  assert.equal((routine.match(/export function buildReportRefreshRoutine\(/g) ?? []).length, 1, "ONE routine builder, never a second routine");
  // The model window lives INSIDE the routine's own `run` — it must not register a second entry in
  // the driver's routine table (no new routine / driver kind).
  const driver = fs.readFileSync(path.join(REPO_ROOT, "plugin/scripts/quality-gate-driver.ts"), "utf8");
  assert.equal((driver.match(/report-refresh-model/g) ?? []).length, 0, "no second routine name was registered");
  console.log(`AC4-② readings: ${JSON.stringify({ assemblyCallSitesBefore: before, assemblyCallSitesAfter: after, routineBuilders: 1 })}`);
});

// ── the served-model guard: an UNDECLARED namespace is refused BY NAME (⛔ no default) ───────
test("model-window refuses an undeclared served model instead of running under the default", async () => {
  const root = makeModelWorkspace({ servedModel: null });
  const resolution = resolveReportModelWindow(root, null);
  assert.equal(resolution.enabled, true, "the tracked latest demand still assembles the window (its refusal is a READING, not silence)");
  const served = await resolveModelWindowServedModel(root);
  assert.equal(served.ok, false);
  assert.match(served.reason, /served-model-undeclared/, `got ${served.reason}`);
  let prepares = 0;
  const { entry } = table(root, {
    modelWindow: {
      prepare: (args) => { prepares += 1; return { runId: "rep-must-not-happen", snapshotId: "snap:x", servedModel: args.servedModel }; },
      spawnExecutor: () => ({ pid: null, logPath: null, error: "must not spawn" }),
    },
  });
  const fact = (await entry.run())[0];
  assert.equal(prepares, 0, `an undeclared namespace must prepare NOTHING, got ${prepares}`);
  assert.equal(fact.value.modelWindow.action, "refused");
  assert.match(fact.value.modelWindow.reason, /served-model-undeclared/);
  console.log(`served-model readings: ${JSON.stringify({ action: fact.value.modelWindow.action, prepares, reason: served.reason })}`);
});

// ── the model window's cadence/limit DECLARATION (measured overrides, refused by name) ─────────
test("model window declaration: interval must be <= the section's, limit overrides are validated", () => {
  const ok = parseModelWindowDeclaration(
    { model_window: "enabled", model_interval: "interval:360m", model_timeout_ms: 900000, model_max_turns: 4, model_retries: 2 },
    720,
  );
  assert.equal(ok.error, null, ok.error ?? "");
  assert.equal(ok.value.modelWindow, "enabled");
  assert.equal(ok.value.modelIntervalMinutes, 360);
  assert.deepEqual(ok.value.modelLimits, { timeoutMs: 900000, maxTurns: 4, retries: 2 });

  // Absent keys ⇒ NO override table (⛔ never an invented number).
  const auto = parseModelWindowDeclaration({}, 720);
  assert.equal(auto.error, null);
  assert.equal(auto.value.modelWindow, "auto");
  assert.equal(auto.value.modelIntervalMinutes, 720);
  assert.equal(auto.value.modelLimits, null);

  // A model window SLOWER than the declaration it lives in would make the 2× promise unkeepable.
  const tooSlow = parseModelWindowDeclaration({ model_interval: "interval:1440m" }, 720);
  assert.match(tooSlow.error, /LARGER than the section's own interval/);
  const belowFloor = parseModelWindowDeclaration({ model_interval: "interval:10m" }, 720);
  assert.match(belowFloor.error, /below the 60m floor/);
  const badLimit = parseModelWindowDeclaration({ model_retries: -1 }, 720);
  assert.match(badLimit.error, /model_retries/);
  console.log(`declaration readings: ${JSON.stringify({ ok: ok.value, auto: { interval: auto.value.modelIntervalMinutes, limits: auto.value.modelLimits }, tooSlow: tooSlow.error, belowFloor: belowFloor.error, badLimit: badLimit.error })}`);
});

// ── AC-1049: a BOUND-but-STALE carrier is DATED on disk by the round that observes it ────────
// THE DEFECT these arms exist for (reproduced on Quay's own tree 2026-12-24): `producerForces`
// re-measured a producer edit, but the mismatch was recorded only in that round's ephemeral Fact —
// the carrier AC-1049 reads never carried `producerStaleSince` / `intervalMinutes`, so the criterion
// read `UNMET (no usable intervalMinutes / no producerStaleSince)` with no due date from the edit
// until some later successful run happened to rewrite the carrier. The round now stamps the EXISTING
// carrier before any early return (stampGoalCarrierProducerStale; first observation wins).
test("AC-1049 — a bound-but-stale carrier is dated in the observing round (first observation wins)", async () => {
  const root = makeWorkspace();
  const first = (await table(root).entry.run())[0];
  assert.equal(first.state, "verified", `precondition: the first round must write a bound carrier; got ${first.state}: ${first.reason}`);
  const file = path.join(root, CARRIER_REL);
  const pristine = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(pristine.producerBinding.producerSha, onDiskProducerSha(root), "precondition: bound to the on-disk producer");
  assert.equal(pristine.producerBinding.intervalMinutes, DEFAULT_INTERVAL_MINUTES,
    "a standing-producer write mirrors its own declared cadence into the binding");
  assert.equal(pristine.producerBinding.producerStaleSince, null, "a fresh carrier is not stale");

  // A producer edit leaves the same document naming an OLDER sha and no anchor (the pre-fix shape).
  const staleSha = "d".repeat(40);
  assert.notEqual(staleSha, pristine.producerBinding.producerSha);
  fs.writeFileSync(
    file,
    JSON.stringify({ ...pristine, producerBinding: { ...pristine.producerBinding, producerSha: staleSha, producerStaleSince: null } }, null, 1),
    "utf8",
  );

  // Round 1: a readable clock and a FAILING re-measure. The point is the deadline a failed attempt
  // leaves behind (the carrier is not rewritten, so nothing else could have supplied it).
  const firstStart = Date.parse("2026-12-24T01:00:00.000Z");
  const calls = [];
  const failedRun = async () => {
    calls.push("fail");
    return { runId: "rep-failed-1049", reportId: null, phase: "failed", error: "injected failure" };
  };
  const round1 = (await table(root, { now: () => firstStart, runReport: failedRun }).entry.run())[0];
  assert.equal(round1.state, "failed", `precondition: the injected run fails; got ${round1.state}: ${round1.reason}`);
  assert.equal(calls.length, 1, "the stale producer must make THIS round attempt the re-measure");

  let doc = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(doc.producerBinding.producerStaleSince, new Date(firstStart).toISOString(),
    "the deadline must be ON THE CARRIER (hard rule 4c: AC-1049 reads this file, not the Fact)");
  assert.equal(doc.producerBinding.intervalMinutes, DEFAULT_INTERVAL_MINUTES,
    "the binding carries the routine's declared cadence");
  assert.equal(doc.producerBinding.producerSha, staleSha, "the stamp dates the mismatch; it does not rewrite the identity");
  assert.equal(doc.generatedAt, pristine.generatedAt, "⛔ the stamp never refreshes `generatedAt` — nothing was re-measured");
  assert.equal(round1.value.producerStaleStamp && round1.value.producerStaleStamp.written, true,
    "the anchor is also a field on the round's Fact (a refused write would be visible here)");

  // Round 2 — SAME observation, a LATER clock, still failing: the FIRST anchor must be preserved.
  // A deadline that slid forward with every round would never expire.
  const secondStart = Date.parse("2026-12-24T07:00:00.000Z");
  const round2 = (await table(root, { now: () => secondStart, runReport: failedRun }).entry.run())[0];
  assert.equal(round2.state, "failed");
  doc = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(doc.producerBinding.producerStaleSince, new Date(firstStart).toISOString(),
    `the FIRST observation anchors the budget; got ${doc.producerBinding.producerStaleSince}`);
  assert.ok(round2.value.producerStaleStamp, "the second round still reports the (unchanged) anchor");

  // A successful re-measure lands a FRESH bound carrier: `producerStaleSince` returns to null.
  const round3 = (await table(root).entry.run())[0];
  assert.equal(round3.value.action, "refreshed", `the stale bypass must re-run the pipeline; got ${round3.value.action}: ${round3.reason}`);
  const after = readGoalCarrier(root).carrier;
  assert.equal(after.producerBinding.producerSha, onDiskProducerSha(root));
  assert.equal(after.producerBinding.producerStaleSince, null, "a re-measured carrier is bound, not stale");
  assert.equal(after.producerBinding.intervalMinutes, DEFAULT_INTERVAL_MINUTES);
});

// ── THE NAMESPACE THE MECHANICAL REFRESH READS IS THE WORKSPACE'S ONE DECLARATION ──────────────
//
// THE DEFECT these arms exist for (measured 2026-12-24 on this repo): `runReportPipeline` called
// `resolveExtractionNamespace(root)` with NO argument, so it never read the workspace's single
// declaration (`loop.semantic_warmup.served_model`). Once the model window had written extraction
// objects under the DECLARED namespace, the cache held TWO namespaces and every round threw
// `ambiguous` BEFORE `prepareReportRun` — the AC-1012 carrier was never rewritten again while the
// producer-change bypass re-tried the same throw each round (`ambiguous` ⇔ the two windows' caches
// coexisting). An undeclared workspace must still get the resolver's OWN detection, and a genuinely
// ambiguous cache must still FAIL BY NAME (⛔ 「pick the majority pair」 is 「read it and it is
// ambiguous」 wearing the shape of 「resolved」 — hard rule 3b).
const { createSemanticStore } = await import(mod("packages/quay/src/semantic/semantic-store.ts"));
const { buildTaskSemanticKeys, workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const sectionContract = await import(mod("packages/quay/src/semantic/section-contract.ts"));

/** One REAL extraction object under `servedModel`, written the way the production warmup writes it
 *  (the same helper the report arms use) — so the namespace is a real reading of the cache bytes,
 *  never a fabricated answer. */
function seedExtractionNamespace(root, servedModel) {
  const scope = workspaceScopeFor(root);
  const store = createSemanticStore({ root, scope });
  const namespace = {
    servedModel,
    promptSchema: sectionContract.EXTRACTION_PROMPT_SCHEMA,
    extractionContract: sectionContract.EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: sectionContract.CANONICALIZATION_VERSION,
  };
  const keys = buildTaskSemanticKeys({
    workspaceScope: scope,
    task: { id: "fix-ns", title: "fixture task fix-ns", status: "ready", labels: ["gap"], body: taskBody() },
    ...namespace,
  });
  const first = keys.sections[0];
  assert.ok(first, "the fixture task must yield at least one canonical section");
  store.writeObject({
    fingerprint: first.fingerprint.key,
    workspaceScope: scope,
    taskId: keys.taskId,
    shape: keys.shape,
    slot: first.section.slot,
    occurrence: first.section.occurrence,
    sourceHash: first.section.sourceHash,
    ...namespace,
    extractedAt: "2026-12-24T00:00:00.000Z",
    payload: {
      summary: `summary ${keys.taskId} ${first.section.slot}`,
      claims: [`claim ${keys.taskId} ${first.section.slot}`],
      entities: [],
      openQuestions: [],
      version: "quay-task-semantic-extract/v1",
    },
  });
  store.rebuildIndex();
}

/** A workspace whose cache holds the SAME two real namespaces as Quay's own `.quay/semantic-cache`
 *  (the pre-fix write under `unassigned` + the model window's write under the declared model), with
 *  the declaration present or absent. Identical pre-state in both arms: the ONLY difference is the
 *  `served_model` declaration. */
function makeNamespaceWorkspace(declaredServedModel) {
  const config = declaredServedModel === null ? null : `loop:\n  semantic_warmup:\n    served_model: ${declaredServedModel}\n`;
  const root = makeWorkspace({ config });
  seedExtractionNamespace(root, "unassigned");
  seedExtractionNamespace(root, "v4.1flash");
  return root;
}

test("the refresh reads the DECLARED served model; an undeclared+ambiguous cache still fails by name", async () => {
  // (a) THE DECLARATION IS READ — the round gets PAST the namespace gate and reaches the write phase.
  const declaredRoot = makeNamespaceWorkspace("v4.1flash");
  assert.equal(resolveExtractionNamespace(declaredRoot).state, "ambiguous",
    "precondition: the cache really holds two namespaces and no argument ⇒ ambiguous");
  const declaredCalls = [];
  const declaredRun = (await table(declaredRoot, {
    runReport: async (...args) => {
      declaredCalls.push(args);
      return runReportPipeline(...args);
    },
  }).entry.run())[0];
  assert.equal(declaredCalls.length, 1, `the injected runReport seam must be called (a) — got ${declaredCalls.length}: ${declaredRun.reason}`);
  assert.doesNotMatch(String(declaredRun.reason), /ambiguous/, `(a) reason must carry no ambiguity after the declaration is read: ${declaredRun.reason}`);
  assert.equal(declaredRun.state, "verified", `(a) the declared round must land a carrier; got ${declaredRun.state}: ${declaredRun.reason}`);
  const landed = readGoalCarrier(declaredRoot);
  assert.equal(landed.carrier.report.namespace.servedModel, "v4.1flash",
    "(a) the report really read the DECLARED namespace, not the resolver's default");
  console.log(`(a) declared readings: ${JSON.stringify({ runCalls: declaredCalls.length, state: declaredRun.state, reason: declaredRun.reason, reportNamespace: landed.carrier.report.namespace })}`);

  // (b) NEGATIVE CONTROL — the SAME cache without the declaration: still a NAMED failure, ⛔ not a
  // silent pick of the larger pair.
  const undeclaredRoot = makeNamespaceWorkspace(null);
  const undeclaredCalls = [];
  const undeclaredRun = (await table(undeclaredRoot, {
    runReport: async (...args) => {
      undeclaredCalls.push(args);
      return runReportPipeline(...args);
    },
  }).entry.run())[0];
  assert.equal(undeclaredCalls.length, 1, `(b) the pipeline must be attempted exactly once — got ${undeclaredCalls.length}`);
  assert.equal(undeclaredRun.state, "failed", `(b) an ambiguous, undeclared cache must FAIL; got ${undeclaredRun.state}: ${undeclaredRun.reason}`);
  assert.match(String(undeclaredRun.reason), /ambiguous/, `(b) the failure must name ambiguity: ${undeclaredRun.reason}`);
  assert.equal(fs.existsSync(path.join(undeclaredRoot, CARRIER_REL)), false,
    "(b) a round that refuses the namespace installs NO carrier");
  console.log(`(b) undeclared readings: ${JSON.stringify({ runCalls: undeclaredCalls.length, state: undeclaredRun.state, reason: undeclaredRun.reason, carrierExists: false })}`);
});
