// @test-group engine
// plugin/test/task-semantic-demand-assembly.test.mjs — task gap-meta-tasksemanticroutinefromroutines.
//
// THE DEFECT THIS FILE PINS: the report carrier `.quay/report-goal-920.json` served 0 of 12219
// sections from the extraction cache (hit=0, miss=12204) and `.quay/semantic-cache/` had never been
// created, because the ONLY writer (the task-semantic routine) was mounted solely from an untracked
// `loop.routines: routine: task-semantic` declaration this workspace's `.quay/config.yml` did not
// carry. The routine was therefore never assembled, and GOAL-920's 「regenerate only semantic
// misses, from reusable extraction」 never ran in production.
//
// THE RULE THIS FILE SETTLES: the same TRACKED-DEMAND default-on rule `report-refresh` already uses
// (`plugin/scripts/report-refresh-routine.ts#reportRefreshRoutineFromConfig`): a workspace whose
// `goals/*.md` criterion reads `.quay/report-goal-920.json` mounts the task-semantic routine with NO
// `loop.routines` declaration; a workspace with no such demand still mounts nothing.
//
// ARMS (each names the claim it settles):
//   A  DEMAND → ASSEMBLED (no config at all) — tracked goal criterion reading the carrier mounts
//      the routine with default cadence/bounds; `source === "default-assembly"`.
//   B  DEMAND → ASSEMBLED (config without `loop.routines`) — a `loop:` block that simply has no
//      routines entry is still mounted (the declaration is not required).
//   C  THE DRIVER'S TABLE CARRIES IT — `qualityGateRoutines(..., { taskSemanticRoutine })` yields
//      exactly one `task-semantic` entry with the assembled schedule; without the injection the
//      table has none (negative control for the round table, too).
//   D  THE MOUNTED ROUTINE IS THE ROUND — `routine.run()` executes the real extraction round
//      (fixture seams), writes extraction objects under `.quay/semantic-cache/objects/` and returns
//      a `verified` `task-semantic` Fact. Before this change that directory was never created.
//   E  NEGATIVE CONTROL — no demand (missing `goals/`, empty `goals/`, criterion that does not read
//      the carrier, or a prose mention in `origin:` instead of the criterion) ⇒ routine is null,
//      `present:false`, `source:null`. Position, not keyword (硬规则 2).
//   F  UNREADABLE DEMAND IS OBSERVABLE — a goal record that names the carrier but whose frontmatter
//      cannot be parsed mounts the routine with an error (every round records `failed`), never an
//      absent routine that looks like 「nobody asked」 (硬规则 3b).
//   G  A DECLARATION STILL WINS — when both a `loop.routines` entry and a demand exist, the
//      declared cadence/bounds are used (`source: "loop.routines"`); existing assembly behaviour is
//      unchanged.
//   H  THE ASSEMBLY LINE DISTINGUISHES THE THREE STATES — absent vs declared vs default-assembled
//      produce different startup strings (硬规则 3b/9).
//   I  THE DEFECT CLOSES — after one demand-assembled round, a report run over the same store
//      resolves the namespace from the cache and serves every section from it (hit=4, miss=0,
//      semanticCoverage=1 — the hit=0/12219 reading is gone).
//
// ⚠️ SINCE AC-1009 (task gap-ac1009-carrier-install-gated-to-recovered-execution) a run's write phase
// installs `.quay/report-goal-920.json` ONLY if it RESUMED an interrupted run; the install AUTHORITY
// is a reading of the persisted manifest, witnessed arm-by-arm in
// `goal920-carrier-install-gate.test.mjs`. Arm I is about the SERVING readings the carrier carries,
// not about who may write it, so it projects them through the service's exported, gate-free
// primitives (`buildGoalCarrier` + `writeGoalCarrier`) with the same arguments the write phase uses.
// ⛔ Arm I is NOT evidence that an ordinary run installs the carrier (its negative is pinned there).

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";
import { qualityGateRoutines } from "../scripts/quality-gate-driver.ts";
import {
  DEFAULT_INTERVAL_MINUTES,
  TASK_SEMANTIC_PROMPT_SCHEMA,
  TASK_SEMANTIC_ROUTINE_NAME,
  formatTaskSemanticAssembly,
  taskSemanticRoutineFromRoutines,
} from "../scripts/task-semantic-routine.ts";
import { CARRIER_REL } from "../scripts/report-refresh-routine.ts";
// The demand judgement is the SHARED reader (goal-carrier-demand.ts) — this routine is assembled
// FROM the report carrier, so it passes that carrier exactly as report-refresh does
// (semantic-dedup-scan finding `carrier-demand-reader-triplicate`).
import { readGoalCarrierDemand } from "../scripts/goal-carrier-demand.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const { prepareReportRun, executeReportRun } =
  await import(pathToFileURL(path.join(REPO_ROOT, "packages", "quay", "src", "report", "report-service.ts")).href);
const { resolveExtractionNamespace } =
  await import(pathToFileURL(path.join(REPO_ROOT, "packages", "quay", "src", "report", "report-namespace.ts")).href);
const { readGoalCarrier, buildGoalCarrier, writeGoalCarrier } =
  await import(pathToFileURL(path.join(REPO_ROOT, "packages", "quay", "src", "report", "report-goal-carrier.ts")).href);
const { readFrozenSnapshot } = await import(pathToFileURL(path.join(REPO_ROOT, "packages", "quay", "src", "report", "report-snapshot.ts")).href);
const { verifyClaims } = await import(pathToFileURL(path.join(REPO_ROOT, "packages", "quay", "src", "report", "report-map-reduce.ts")).href);

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────
const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;

function contractBody() {
  return [
    "## Proposal",
    long("proposal"),
    "",
    "## Contract",
    long("contract"),
    "",
    "## Acceptance Criteria",
    `- [ ] ${long("ac")}`,
    "",
    "## Definition of Done",
    long("dod"),
    "",
  ].join("\n");
}

/** A fixture workspace: a task store + a `goals/` criterion that reads the carrier (or whatever
 *  `goals` says), and an optional `.quay/config.yml`. */
function makeWorkspace({ config = "__absent__", goals = "demand" } = {}) {
  const root = makeTmpDir("task-semantic-demand-");
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "tasks", "T-ONE.md"),
    `---\nid: T-ONE\ntitle: fixture task\nstatus: ready\nlabels:\n  - gap\n---\n\n${contractBody()}\n`,
    "utf8",
  );
  if (config !== "__absent__") {
    fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
    fs.writeFileSync(path.join(root, ".quay", "config.yml"), config, "utf8");
  }
  if (goals === "demand") {
    fs.mkdirSync(path.join(root, "goals"), { recursive: true });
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
  } else if (goals === "empty-dir") {
    fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  } else if (goals === "unrelated") {
    fs.mkdirSync(path.join(root, "goals"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "goals", "AC-901-other.md"),
      [
        "---",
        "id: AC-901",
        "title: unrelated criterion",
        "status: active",
        "kind: criterion",
        "goal: GOAL-920",
        'criterion: "node -e \\"process.exit(0)\\""',
        "---",
        "",
        "fixture body",
        "",
      ].join("\n"),
      "utf8",
    );
  } else if (goals === "prose") {
    fs.mkdirSync(path.join(root, "goals"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "goals", "AC-902-prose.md"),
      [
        "---",
        "id: AC-902",
        "title: prose mention only",
        "status: draft",
        "kind: criterion",
        "goal: GOAL-920",
        'criterion: "node -e \\"process.exit(0)\\""',
        "---",
        "",
        `origin: someone once read ${CARRIER_REL} by hand`,
        "",
      ].join("\n"),
      "utf8",
    );
  } else if (goals === "broken") {
    fs.mkdirSync(path.join(root, "goals"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "goals", "AC-903-broken.md"),
      [
        "---",
        "id: AC-903",
        `criterion: "stat ${CARRIER_REL} but this yaml is broken: [unclosed`,
        "---",
        "",
        "fixture body",
        "",
      ].join("\n"),
      "utf8",
    );
  }
  return root;
}

/** Project a finished run onto the GOAL-920 carrier through the SERVICE'S EXPORTED PRIMITIVES —
 *  the same arguments its write phase uses. SINCE AC-1009 an ordinary (non-resumed) run does not
 *  install the carrier itself (see the note at the top of this file); the arms here read the
 *  carrier's CONTENT, so they must be able to install one without pretending to be a recovered
 *  execution. The gate itself is witnessed in `goal920-carrier-install-gate.test.mjs`. */
function installCarrier(root, prepared, executed) {
  assert.ok(executed.report, "installCarrier needs a succeeded run's report");
  // The frozen snapshot is read BACK FROM DISK, exactly as the write phase does: frozen snapshots
  // are immutable and keyed by id, so a second prepare over the same tasks yields the same id while
  // its in-memory copy carries a newer `frozenAt` than the file the run read.
  const snapshot = readFrozenSnapshot(root, prepared.snapshot.snapshotId).snapshot ?? prepared.snapshot;
  const verification = verifyClaims(executed.report.items, {
    snapshot,
    root,
    servedModel: executed.run.namespace.servedModel,
    promptSchema: executed.run.namespace.promptSchema,
    extractionContract: executed.run.namespace.extractionContract,
    canonicalizationVersion: executed.run.namespace.canonicalizationVersion,
  });
  const carrier = buildGoalCarrier({
    root,
    snapshot,
    report: executed.report,
    coverage: executed.report.coverage,
    verification,
    verifiedItems: executed.report.items.length,
  });
  writeGoalCarrier(root, carrier);
  return carrier;
}

/** Minimal seams for the extraction round: a fake launcher argv + a replay spawn returning one
 *  stream-json result carrying a valid extraction payload. */
function fakeLaunch(role, prompt, root, opts) {
  assert.equal(opts?.promptViaStdin, true, "the routine must ask for stdin prompt transport");
  return ["fake-claude", "--settings", "/dev/null", "-n", role, "-p"];
}

const GOOD_PAYLOAD = { summary: "a reading", claims: ["c1"], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" };

function replaySpawn(payload = GOOD_PAYLOAD) {
  const calls = [];
  const fn = async (argv, opts) => {
    calls.push({ argv, opts });
    return {
      status: 0,
      signal: null,
      stdout: JSON.stringify({
        type: "result",
        subtype: "success",
        is_error: false,
        result: JSON.stringify(payload),
        num_turns: 1,
        duration_ms: 7,
        total_cost_usd: 0.0005,
      }) + "\n",
      stderr: "",
      error: null,
    };
  };
  fn.calls = calls;
  return fn;
}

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

// ── A: demand → assembled (no config at all) ─────────────────────────────────────────────────────
test("A — a goals criterion reading the carrier mounts task-semantic with NO config file at all", () => {
  assert.equal(CARRIER_REL, ".quay/report-goal-920.json", "the demand is the GOAL-920 report carrier");
  const root = makeWorkspace({ config: "__absent__" });
  assert.equal(fs.existsSync(path.join(root, ".quay", "config.yml")), false, "precondition: no config declared the routine");

  const demand = readGoalCarrierDemand(root, CARRIER_REL);
  assert.equal(demand.state, "present", `the fixture's tracked criterion must be the assembly input: ${JSON.stringify(demand)}`);
  assert.deepEqual(demand.files, ["AC-900-fixture.md"]);

  const assembled = taskSemanticRoutineFromRoutines(root);
  assert.ok(assembled.routine, "a tracked demand ⇒ the routine is default-assembled (no loop.routines needed)");
  assert.equal(assembled.present, true);
  assert.equal(assembled.error, null);
  assert.equal(assembled.source, "default-assembly");
  assert.equal(assembled.declaration, null);
  assert.equal(assembled.demand, "present");
  assert.deepEqual(assembled.demandFiles, ["AC-900-fixture.md"]);
  assert.equal(assembled.routine.name, TASK_SEMANTIC_ROUTINE_NAME);
  assert.deepEqual(assembled.routine.schedule, { kind: "interval", minutes: DEFAULT_INTERVAL_MINUTES });
  assert.equal(assembled.config.enabled, true);
  assert.equal(assembled.config.intervalMinutes, DEFAULT_INTERVAL_MINUTES);
  assert.equal(typeof assembled.routine.run, "function");
});

// ── B: demand → assembled (config with a loop block but no routines) ─────────────────────────────
test("B — a `loop:` config without `loop.routines` is still demand-assembled", () => {
  const root = makeWorkspace({ config: "loop:\n  board: native\n" });
  const assembled = taskSemanticRoutineFromRoutines(root);
  assert.ok(assembled.routine, "absence of a loop.routines entry must not suppress the tracked-demand default");
  assert.equal(assembled.present, true);
  assert.equal(assembled.source, "default-assembly");
  assert.equal(assembled.error, null);
  assert.deepEqual(assembled.routine.schedule, { kind: "interval", minutes: DEFAULT_INTERVAL_MINUTES });
});

// ── C: the driver's routine TABLE carries it via the same injection point ────────────────────────
test("C — qualityGateRoutines carries the demand-assembled routine; without injection it does not", () => {
  const root = makeWorkspace();
  const assembled = taskSemanticRoutineFromRoutines(root);
  assert.ok(assembled.routine);

  const withInjection = qualityGateRoutines(root, { ...baseOpts(), taskSemanticRoutine: assembled.routine });
  const entries = withInjection.filter((r) => r.name === TASK_SEMANTIC_ROUTINE_NAME);
  assert.equal(entries.length, 1, "exactly one task-semantic routine in the driver's table");
  assert.deepEqual(entries[0].schedule, { kind: "interval", minutes: DEFAULT_INTERVAL_MINUTES });

  const without = qualityGateRoutines(root, baseOpts());
  assert.equal(without.some((r) => r.name === TASK_SEMANTIC_ROUTINE_NAME), false,
    "negative control: the table must not grow without the injection");
});

// ── D: the mounted routine IS the extraction round ───────────────────────────────────────────────
test("D — the demand-assembled routine's run() executes the real round and creates .quay/semantic-cache/", async () => {
  const root = makeWorkspace();
  const cacheDir = path.join(root, ".quay", "semantic-cache");
  assert.equal(fs.existsSync(cacheDir), false, "precondition: the extraction cache has never been created here");

  const spawnFn = replaySpawn();
  const assembled = taskSemanticRoutineFromRoutines(root, {
    snapshotFn: async () => ({
      tasks: [{ id: "T-ONE", title: "fixture task", status: "ready", labels: ["gap"], body: contractBody() }],
      source: "fixture",
      error: null,
    }),
    spawnFn,
    launchFn: fakeLaunch,
  });
  assert.ok(assembled.routine);

  const facts = await assembled.routine.run({ halted: false });
  assert.equal(facts.length, 1);
  const fact = facts[0];
  assert.equal(fact.name, TASK_SEMANTIC_ROUTINE_NAME);
  assert.equal(fact.state, "verified", `the round must verify — reason: ${fact.reason}`);
  assert.equal(fact.value.invokedBy, "resident-driver", "a routine invocation is a resident-driver run");
  assert.equal(fact.value.contract.promptSchema, TASK_SEMANTIC_PROMPT_SCHEMA);
  assert.equal(fact.value.contract.servedModel, "unassigned", "the default assembly keys objects under the unassigned namespace");
  assert.equal(fact.value.completed, 4, "one contract-shape task = 4 canonical sections extracted");
  assert.equal(fact.value.modelCalls, 4);
  assert.equal(spawnFn.calls.length, 4);

  // The carrier the defect named: the cache directory now exists and holds one object per section.
  assert.equal(fs.existsSync(cacheDir), true, "the extraction cache directory must now exist");
  const objects = fs.readdirSync(path.join(cacheDir, "objects")).filter((n) => n.endsWith(".json"));
  assert.equal(objects.length, 4, "each extracted section landed as a content-addressed object");
});

// ── I: the defect itself closes — one demand-assembled round turns hit=0 into hit>0 ─────────────
test("I — after one demand-assembled round, a report run serves every section from the extraction cache", async () => {
  const root = makeWorkspace();
  const spawnFn = replaySpawn();
  const assembled = taskSemanticRoutineFromRoutines(root, {
    snapshotFn: async () => ({
      tasks: [{ id: "T-ONE", title: "fixture task", status: "ready", labels: ["gap"], body: contractBody() }],
      source: "fixture",
      error: null,
    }),
    spawnFn,
    launchFn: fakeLaunch,
  });
  assert.ok(assembled.routine);
  const facts = await assembled.routine.run({ halted: false });
  assert.equal(facts[0].state, "verified", `routine round must verify — reason: ${facts[0].reason}`);

  // The report service resolves the namespace from the cache this round just wrote (no manual pins).
  const namespace = resolveExtractionNamespace(root);
  assert.equal(namespace.state, "detected", `the cache must hold exactly one extraction namespace — got ${JSON.stringify(namespace)}`);
  assert.equal(namespace.namespace.servedModel, "unassigned");

  const prepared = prepareReportRun({
    root,
    tasks: [{ id: "T-ONE", title: "fixture task", status: "ready", labels: ["gap"], body: contractBody() }],
    provider: "native",
    namespace: namespace.namespace,
    execution: "inline",
  });
  const executed = await executeReportRun({ root, runId: prepared.runId });
  assert.equal(executed.run?.phase, "succeeded", `report run must succeed — ${executed.error ?? "no error"}`);
  // AC-1009: this is a PLAIN run, so its write phase deliberately does NOT install the carrier.
  // Arm I reads the serving readings the carrier carries — project this run onto it with the
  // service's own primitives (see `installCarrier`).
  installCarrier(root, prepared, executed);

  const carrier = readGoalCarrier(root);
  assert.equal(carrier.state, "ok", `carrier must be readable — ${carrier.reason ?? "no reason"}`);
  const m = carrier.carrier.maintenance;
  assert.equal(m.sections, 4);
  assert.equal(m.hit, 4, "every section must be served from the extraction cache the routine wrote");
  assert.equal(m.miss, 0);
  assert.equal(m.semanticCoverage, 1);
  assert.ok(m.hit > 0, "the defect reading (hit=0) must be gone");
});

// ── E: negative control — no demand mounts nothing ───────────────────────────────────────────────
test("E — with no tracked demand (missing/empty/unrelated/prose-only goals) nothing is mounted", () => {
  for (const goals of ["__absent__", "empty-dir", "unrelated", "prose"]) {
    const root = makeWorkspace({ goals });
    const demand = readGoalCarrierDemand(root, CARRIER_REL);
    assert.equal(demand.state, "absent", `goals=${goals} must read as absent demand — got ${JSON.stringify(demand)}`);
    const assembled = taskSemanticRoutineFromRoutines(root);
    assert.equal(assembled.routine, null, `goals=${goals} ⇒ nothing assembled (off by default)`);
    assert.equal(assembled.present, false);
    assert.equal(assembled.error, null);
    assert.equal(assembled.source, null);
    assert.equal(assembled.demand, "absent");
    assert.deepEqual(assembled.demandFiles, []);
    // and the driver table does not carry it
    const table = qualityGateRoutines(root, assembled.routine ? { ...baseOpts(), taskSemanticRoutine: assembled.routine } : baseOpts());
    assert.equal(table.some((r) => r.name === TASK_SEMANTIC_ROUTINE_NAME), false);
  }
});

// ── F: unreadable demand is observable (never「absent」) ──────────────────────────────────────────
test("F — an unreadable demand assembles the routine with an error (every round records failed)", async () => {
  const root = makeWorkspace({ goals: "broken" });
  const demand = readGoalCarrierDemand(root, CARRIER_REL);
  assert.equal(demand.state, "unreadable", `a broken goal record naming the carrier is unreadable — got ${JSON.stringify(demand)}`);

  const assembled = taskSemanticRoutineFromRoutines(root);
  assert.ok(assembled.routine, "an unreadable demand still assembles (the outage must be visible, 硬规则 3b)");
  assert.equal(assembled.present, true);
  assert.equal(assembled.source, "default-assembly");
  assert.match(String(assembled.error), /demand could not be read/);
  assert.equal(assembled.config, null);

  const facts = await assembled.routine.run({ halted: false });
  assert.equal(facts.length, 1);
  assert.equal(facts[0].name, TASK_SEMANTIC_ROUTINE_NAME);
  assert.equal(facts[0].state, "failed", "a bad default assembly must fail closed, not run on defaults");
});

// ── G: a loop.routines declaration still wins over the demand ─────────────────────────────────────
test("G — an explicit loop.routines declaration wins over the tracked demand (existing behaviour unchanged)", () => {
  const config = [
    "loop:",
    "  routines:",
    "    - name: task-semantic",
    "      trigger: interval:90m",
    "      routine: task-semantic",
    "      max_sections: 2",
    "      served_model: declared-model",
    "",
  ].join("\n");
  const root = makeWorkspace({ config });
  const assembled = taskSemanticRoutineFromRoutines(root);
  assert.equal(assembled.demand, "present", "precondition: the demand exists alongside the declaration");
  assert.ok(assembled.routine);
  assert.equal(assembled.source, "loop.routines");
  assert.equal(assembled.error, null);
  assert.deepEqual(assembled.routine.schedule, { kind: "interval", minutes: 90 }, "the declaration's own trigger is the schedule");
  assert.equal(assembled.config.maxSectionsPerRound, 2);
  assert.equal(assembled.config.servedModel, "declared-model");
  assert.deepEqual(assembled.declaration, { name: "task-semantic", trigger: "interval:90m" });
});

// ── H: the assembly line distinguishes absent / declared / default-assembled ────────────────────
test("H — formatTaskSemanticAssembly distinguishes absent, declared and demand-default assembly", () => {
  const absent = taskSemanticRoutineFromRoutines(makeWorkspace({ goals: "__absent__" }));
  const absentLine = formatTaskSemanticAssembly({ present: absent.present, error: absent.error, config: absent.config, demand: absent.demand, demandFiles: absent.demandFiles, source: absent.source });
  assert.match(absentLine, /未声明/);
  assert.match(absentLine, new RegExp(CARRIER_REL.replace(/[.]/g, "\\.")));
  assert.doesNotMatch(absentLine, /default-on/);

  const defaulted = taskSemanticRoutineFromRoutines(makeWorkspace());
  const defaultLine = formatTaskSemanticAssembly({ present: defaulted.present, error: defaulted.error, config: defaulted.config, demand: defaulted.demand, demandFiles: defaulted.demandFiles, source: defaulted.source });
  assert.match(defaultLine, /已装配（enabled/);
  assert.match(defaultLine, /default-on/);
  assert.match(defaultLine, /AC-900-fixture\.md/);

  const declaredConfig = [
    "loop:",
    "  routines:",
    "    - name: task-semantic",
    "      trigger: interval:60m",
    "      routine: task-semantic",
    "",
  ].join("\n");
  const declared = taskSemanticRoutineFromRoutines(makeWorkspace({ config: declaredConfig }));
  const declaredLine = formatTaskSemanticAssembly({ present: declared.present, error: declared.error, config: declared.config, demand: declared.demand, demandFiles: declared.demandFiles, source: declared.source });
  assert.match(declaredLine, /已装配（enabled/);
  assert.doesNotMatch(declaredLine, /default-on/);
});
