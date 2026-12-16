// @test-group engine
// task-semantic-routine.test.mjs — AC1 of task gap-quay-task-semantic-maintenance-routine.
//
// WHAT THIS FILE PROVES (each arm names the claim it settles):
//   A1 FULL SCAN        — a round scans EVERY task in the store and every canonical section in it
//                         (no filter, no page, no window): the counts are the store's own counts.
//   A2 ONLY DIRTY       — a round spends a call ONLY on sections whose semantic key the cache cannot
//                         answer. Unchanged sections are `hit` (0 calls); editing ONE AC item changes
//                         exactly that one section's key (1 call).
//   A3 NO TIME WINDOW   — age is never a filter, in BOTH directions: an extraction object written
//                         years ago is still a HIT (it is not 「too old to trust」), and a section
//                         whose firstDirtyAt is years old is still SELECTED (it is not 「too old to
//                         bother」).
//   A4 STARVATION       — with a per-round bound of ONE and a brand-new dirty section arriving every
//                         round, the OLDEST dirty section is still processed within a bounded number
//                         of rounds, and unprocessed identities keep their original firstDirtyAt.
//   A5 NO WRITE-BACK   — the routine never creates or touches `tasks/`: semantic maintenance is a
//                         derived cache, not a writer of the board.
//
// The replay fixture (A2/A3) uses the launcher SHAPE, not a real `claude` binary: `spawnFn` is the
// seam. A real call is development evidence (the task's AC4), never a test input.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ROUTINE_MODULE = path.join(REPO_ROOT, "plugin", "scripts", "task-semantic-routine.ts");
const SERVICE_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "task-semantic-service.ts");
const STORE_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "semantic-store.ts");
const FINGERPRINT_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "semantic-fingerprint.ts");
const CONTRACT_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "section-contract.ts");

const { runTaskSemanticRound, parseTaskSemanticConfig, taskSemanticRoutineFromRoutines } = await import(pathToFileURL(ROUTINE_MODULE).href);
const { resolveRoutineAction } = await import(pathToFileURL(path.join(REPO_ROOT, "plugin", "scripts", "routine-scheduler.ts")).href);
const { readBacklog } = await import(pathToFileURL(SERVICE_MODULE).href);
const { createSemanticStore } = await import(pathToFileURL(STORE_MODULE).href);
const { buildTaskSemanticKeys, workspaceScopeFor } = await import(pathToFileURL(FINGERPRINT_MODULE).href);
const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION } = await import(pathToFileURL(CONTRACT_MODULE).href);

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────
/** Every fixture dir is registered in ONE carrier and removed in ONE `after()` hook — the
 *  tmp-leak-pairing gate's accepted shape (an unpaired `mkdtemp` result leaks /tmp across runs). */
const createdDirs = [];
after(() => {
  for (const dir of createdDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* already gone */ }
  }
});

function makeTmpDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  createdDirs.push(dir);
  return dir;
}

/** A contract-shape body: `## Contract` is what `detectShape` anchors on, and every section is
 *  comfortably above MIN_SECTION_CHARS (40 non-whitespace chars) so nothing is deferred. */
function contractBody({ contract = "The contract text explains what must hold before this task may land.", ac = "The acceptance criterion states a runnable check that must pass.", dod = "The definition of done states the real landing that must be observed." } = {}) {
  return [
    "## Proposal",
    "The proposal explains why this task exists and what it changes in the system.",
    "",
    "## Contract",
    contract,
    "",
    "## Acceptance Criteria",
    `- [ ] ${ac}`,
    "",
    "## Definition of Done",
    dod,
    "",
  ].join("\n");
}

function makeTask(id, body = contractBody()) {
  return { id, title: `task ${id}`, status: "ready", labels: ["gap"], body };
}

/** A launcher argv in the shape `launchArgv(..., {promptViaStdin:true})` produces: the prompt is NOT
 *  in argv, and `-p` is the LAST token so `buildExtractionArgv` can insert flags before it. */
function fakeLaunch(role, prompt, root, opts) {
  assert.equal(opts?.promptViaStdin, true, "the routine must ask for stdin prompt transport");
  return ["fake-claude", "--settings", "/dev/null", "-n", role, "-p"];
}

/** The launcher's stream-json output: one `result` event carrying the extraction payload. */
function streamResult(payload, extra = {}) {
  return JSON.stringify({
    type: "result",
    subtype: "success",
    is_error: false,
    result: JSON.stringify(payload),
    num_turns: 1,
    duration_ms: 7,
    total_cost_usd: 0.0005,
    ...extra,
  }) + "\n";
}

const GOOD_PAYLOAD = { summary: "a reading", claims: ["c1"], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" };

/** A replay spawn: records every call's argv and returns a fixed stream payload. */
function replaySpawn(payload = GOOD_PAYLOAD) {
  const calls = [];
  const fn = async (argv, opts) => {
    calls.push({ argv, opts });
    return { status: 0, signal: null, stdout: streamResult(payload), stderr: "", error: null };
  };
  fn.calls = calls;
  return fn;
}

function baseOptions(root, tasks, overrides = {}) {
  const spawnFn = overrides.spawnFn ?? replaySpawn();
  return {
    root,
    config: {
      enabled: true,
      intervalMinutes: 60,
      maxSectionsPerRound: 50,
      maxConcurrency: 1,
      maxWallMs: 60_000,
      servedModel: "test-model",
    },
    snapshotFn: async () => ({ tasks, source: "fixture", error: null }),
    spawnFn,
    launchFn: fakeLaunch,
    ...overrides,
  };
}

// ── A1: FULL SCAN ──────────────────────────────────────────────────────────────────────────────
test("A1 — a round scans EVERY task and EVERY canonical section of the store", async () => {
  const root = makeTmpDir("tsr-fullscan-");
  const tasks = [makeTask("T-1"), makeTask("T-2"), makeTask("T-3")];
  const spawnFn = replaySpawn();
  const fact = await runTaskSemanticRound(root, baseOptions(root, tasks, { spawnFn }));

  assert.equal(fact.state, "verified", `round must be verified — reason: ${fact.reason}`);
  // 3 tasks × 4 canonical sections (Proposal/Contract/AC/DoD), each above the char floor.
  assert.equal(fact.value.scan.tasks, 3);
  assert.equal(fact.value.scan.sections, 12);
  assert.equal(fact.value.scan.miss, 12);
  assert.equal(fact.value.scan.fullScan, true);
  assert.equal(fact.value.scan.timeWindowFilter, null, "no time-window filter may exist in the scan");
  assert.equal(spawnFn.calls.length, 12, "one extraction call per dirty section");
  assert.equal(fact.value.modelCalls, 12);
  // The prompt carries the section's own canonical text — the scan's output IS the call's input.
  assert.ok(spawnFn.calls.every((c) => c.opts.stdinData.includes("SECTION TEXT (begin)")));
  assert.ok(spawnFn.calls.every((c) => c.argv.includes("--output-format") && c.argv.includes("stream-json")));
  assert.equal(spawnFn.calls[0].argv[spawnFn.calls[0].argv.length - 1], "-p", "the prompt must never be in argv");

  // every extraction landed as a content-addressed object
  const store = createSemanticStore({ root });
  assert.equal(store.stats().objects, 12);
});

// ── A2: ONLY DIRTY ─────────────────────────────────────────────────────────────────────────────
test("A2 — a round spends calls ONLY on dirty sections (unchanged store ⇒ 0; one edited AC ⇒ 1)", async () => {
  const root = makeTmpDir("tsr-dirty-");
  const tasks = [makeTask("T-1"), makeTask("T-2")];

  const first = replaySpawn();
  const round1 = await runTaskSemanticRound(root, baseOptions(root, tasks, { spawnFn: first }));
  assert.equal(round1.value.modelCalls, 8, "8 sections on the first round");

  // ── nothing changed: every section is a HIT, ZERO calls ─────────────────────────────────────
  const second = replaySpawn();
  const round2 = await runTaskSemanticRound(root, baseOptions(root, tasks, { spawnFn: second }));
  assert.equal(round2.value.modelCalls, 0, "a clean rerun must not call the model");
  assert.equal(round2.value.scan.hit, 8);
  assert.equal(round2.value.dirty, 0);
  assert.equal(second.calls.length, 0);
  assert.equal(round2.value.outcome, "ran-empty", "the round ran and had nothing to do — not 'did not run'");

  // ── exactly ONE AC item edited on T-2 ⇒ exactly ONE dirty section ───────────────────────────
  const edited = [
    tasks[0],
    makeTask("T-2", contractBody({ ac: "A DIFFERENT acceptance criterion, still above the extraction char floor." })),
  ];
  const third = replaySpawn();
  const round3 = await runTaskSemanticRound(root, baseOptions(root, edited, { spawnFn: third }));
  assert.equal(round3.value.modelCalls, 1, "one changed AC section ⇒ one call");
  assert.equal(third.calls.length, 1);
  const prompt = third.calls[0].opts.stdinData;
  assert.match(prompt, /SECTION SLOT: ac/, `the changed section is the AC — got prompt: ${prompt.slice(0, 200)}`);
  assert.equal(round3.value.scan.hit, 7);
  assert.equal(round3.value.completed, 1);
});

// ── A3: NO TIME WINDOW ─────────────────────────────────────────────────────────────────────────
test("A3 — age is never a filter: extractions written in 2006 are still HITS (zero calls)", async () => {
  const root = makeTmpDir("tsr-window-");
  const task = makeTask("T-OLD");
  // Produce the cache the way time would have: through the store's own API, with an ancient
  // `extractedAt`. (Backdating the file bytes instead would break the content address and prove the
  // store rejects corruption — a different claim.)
  const scope = workspaceScopeFor(root);
  const store = createSemanticStore({ root });
  const keys = buildTaskSemanticKeys({
    workspaceScope: scope,
    task,
    servedModel: "test-model",
    canonicalizationVersion: CANONICALIZATION_VERSION,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    promptSchema: "quay-task-semantic-extract-prompt/v1",
  });
  assert.equal(keys.sections.length, 4);
  for (const { section, fingerprint } of keys.sections) {
    store.writeObject({
      fingerprint: fingerprint.key,
      workspaceScope: scope,
      taskId: keys.taskId,
      shape: keys.shape,
      slot: section.slot,
      occurrence: section.occurrence,
      sourceHash: section.sourceHash,
      canonicalizationVersion: CANONICALIZATION_VERSION,
      extractionContract: EXTRACTION_CONTRACT_VERSION,
      promptSchema: "quay-task-semantic-extract-prompt/v1",
      servedModel: "test-model",
      extractedAt: "2006-01-01T00:00:00.000Z",
      payload: GOOD_PAYLOAD,
    });
  }
  store.rebuildIndex();

  const spawnFn = replaySpawn();
  const fact = await runTaskSemanticRound(root, baseOptions(root, [task], { spawnFn }));
  assert.equal(fact.value.modelCalls, 0, "an object's AGE must not make it a miss");
  assert.equal(fact.value.scan.hit, 4);
  assert.equal(spawnFn.calls.length, 0);
  assert.equal(fact.value.scan.timeWindowFilter, null);
});

test("A3b — a dirty identity whose firstDirtyAt is ancient is still SELECTED (no age cut-off)", async () => {
  const root = makeTmpDir("tsr-ancient-");
  const tasks = [makeTask("T-1")];
  const config = { enabled: true, intervalMinutes: 60, maxSectionsPerRound: 3, maxConcurrency: 1, maxWallMs: 60_000, servedModel: "test-model" };
  // Round 1 settles 3 of the 4 sections; the 4th is left in the durable backlog.
  await runTaskSemanticRound(root, { ...baseOptions(root, tasks, { spawnFn: replaySpawn() }), config });

  const backlogFile = path.join(root, ".quay", "semantic-cache", "backlog.json");
  const backlog = JSON.parse(fs.readFileSync(backlogFile, "utf8"));
  assert.equal(backlog.entries.length, 1, "exactly one identity is left dirty by the bound");
  const leftover = backlog.entries[0];
  const leftoverSlot = leftover.identity.split("|")[1].split("#")[0];
  leftover.firstDirtyAt = "2006-01-01T00:00:00.000Z";
  backlog.updatedAt = "2006-01-01T00:00:00.000Z";
  fs.writeFileSync(backlogFile, JSON.stringify(backlog, null, 2) + "\n", "utf8");

  const spawnFn = replaySpawn();
  const fact = await runTaskSemanticRound(root, baseOptions(root, tasks, { spawnFn }));
  assert.equal(fact.value.modelCalls, 1, "an ancient dirty identity is still processed");
  assert.equal(spawnFn.calls.length, 1);
  assert.ok(
    spawnFn.calls[0].opts.stdinData.includes(`SECTION SLOT: ${leftoverSlot} (`),
    `the call must be for the leftover section (${leftoverSlot}) — got: ${spawnFn.calls[0].opts.stdinData.slice(0, 200)}`,
  );
});

// ── A4: STARVATION ─────────────────────────────────────────────────────────────────────────────
test("A4 — a continuous arrival stream cannot starve the oldest dirty section", async () => {
  const root = makeTmpDir("tsr-starvation-");
  const config = {
    enabled: true,
    intervalMinutes: 60,
    maxSectionsPerRound: 1,
    maxConcurrency: 1,
    maxWallMs: 60_000,
    servedModel: "test-model",
  };

  // The backlog starts with FOUR dirty sections from one task (4 canonical slots).
  const tasks = [makeTask("T-BASE")];
  const selectedIdentities = [];

  for (let round = 1; round <= 6; round += 1) {
    if (round > 1) {
      // a BRAND-NEW dirty task arrives every round — its firstDirtyAt is strictly later, so a
      // 「newest first」 (or a 「reset to the front each round」) scheduler would never get back to
      // the old one.
      tasks.push(makeTask(`T-NEW-${round}`, contractBody({ contract: `Round ${round} brings a brand new contract text, dirty from this instant onward.` })));
    }
    const spawnFn = replaySpawn();
    const fact = await runTaskSemanticRound(root, { ...baseOptions(root, tasks, { spawnFn }), config });
    assert.equal(fact.value.selected, 1, `round ${round} is bounded to one section`);
    assert.equal(spawnFn.calls.length, 1, `round ${round} spends exactly one call`);
    assert.equal(fact.value.completedItems.length, 1, `round ${round} names the section it completed`);
    selectedIdentities.push(fact.value.completedItems[0].identity);
  }

  // THE CLAIM: the four ORIGINAL identities are the first four sections processed — the five
  // arrivals (20 dirty sections) never preempted them, even though each round may only do one.
  const baseRounds = selectedIdentities.slice(0, 4);
  assert.ok(
    baseRounds.every((id) => typeof id === "string" && id.startsWith("T-BASE|")),
    `rounds 1..4 must settle the ORIGINAL task's sections — got ${JSON.stringify(baseRounds)}`,
  );
  assert.equal(new Set(baseRounds).size, 4, "four distinct original sections, not one re-selected four times");

  // ...and they really landed as objects (the rotation moved on, it did not merely re-attempt).
  const store = createSemanticStore({ root });
  const index = store.readIndex();
  assert.ok(index.index, "the index must be readable");
  assert.equal(index.index.entries.filter((e) => e.taskId === "T-BASE").length, 4, "all four original sections were extracted");
});

test("A4b — an unprocessed identity keeps its ORIGINAL firstDirtyAt across rounds", async () => {
  const root = makeTmpDir("tsr-firstdirty-");
  const tasks = [makeTask("T-1")];
  const config = { enabled: true, intervalMinutes: 60, maxSectionsPerRound: 1, maxConcurrency: 1, maxWallMs: 60_000, servedModel: "test-model" };

  await runTaskSemanticRound(root, { ...baseOptions(root, tasks, { spawnFn: replaySpawn() }), config });
  const afterFirst = readBacklog(root).state;
  assert.equal(afterFirst.entries.length, 3, "three sections were left dirty by the bound");
  const identity = afterFirst.entries[0].identity;
  const firstDirtyAt = afterFirst.entries[0].firstDirtyAt;
  assert.ok(firstDirtyAt.startsWith("20"), "firstDirtyAt is an ISO instant");

  await new Promise((resolve) => setTimeout(resolve, 5));
  await runTaskSemanticRound(root, { ...baseOptions(root, tasks, { spawnFn: replaySpawn() }), config });
  const afterSecond = readBacklog(root).state;
  const survivor = afterSecond.entries.find((e) => e.identity === identity);
  if (survivor) {
    assert.equal(survivor.firstDirtyAt, firstDirtyAt, "a still-dirty identity must not have its firstDirtyAt reset");
  }
  assert.equal(afterSecond.entries.length, 2, "each round settles exactly one more section");
  assert.notEqual(afterSecond.cursor, null, "the cursor records where the round stopped");
});

// ── A5: NO WRITE-BACK ─────────────────────────────────────────────────────────────────────────
test("A5 — the routine never writes tasks/ (a derived cache is not a board writer)", async () => {
  const root = makeTmpDir("tsr-nowrite-");
  const tasks = [makeTask("T-1"), makeTask("T-2")];
  const before = fs.existsSync(path.join(root, "tasks"));
  const fact = await runTaskSemanticRound(root, baseOptions(root, tasks, { spawnFn: replaySpawn() }));
  assert.equal(fact.state, "verified");
  assert.equal(before, false);
  assert.equal(fs.existsSync(path.join(root, "tasks")), false, "no tasks/ directory may be created by a semantic round");
  // ...and the state it DOES write is the derived cache under .quay/semantic-cache
  assert.ok(fs.existsSync(path.join(root, ".quay", "semantic-cache", "backlog.json")));
  assert.ok(fs.existsSync(path.join(root, ".quay", "semantic-cache", "routine", "manifest.json")));
});

// ── the declaration's closed shape ─────────────────────────────────────────────────────────────
test("parseTaskSemanticConfig — closed shape, fail-closed on every malformed key", () => {
  const ok = parseTaskSemanticConfig({ trigger: "interval:60m", max_sections: 4, max_concurrency: 1, max_wall_ms: 90_000, served_model: "m1" });
  assert.equal(ok.error, null);
  assert.deepEqual(ok.config, { enabled: true, intervalMinutes: 60, maxSectionsPerRound: 4, maxConcurrency: 1, maxWallMs: 90_000, servedModel: "m1" });

  assert.match(parseTaskSemanticConfig({ trigger: "every(5)" }).error, /interval:<N>m/);
  assert.match(parseTaskSemanticConfig({ trigger: "interval:5m" }).error, /floor/);
  assert.match(parseTaskSemanticConfig({ trigger: "interval:60m", max_sections: 0 }).error, /max_sections/);
  assert.match(parseTaskSemanticConfig({ trigger: "interval:60m", max_concurrency: "2" }).error, /max_concurrency/);
  assert.match(parseTaskSemanticConfig({ trigger: "interval:60m", served_model: "" }).error, /served_model/);
  assert.equal(parseTaskSemanticConfig({ trigger: "ignored", enabled: false }).config.enabled, false);
});

// ── the REGISTRATION (AC4's structural half: the routine is driven by the existing routine track) ─
test("registration — a `routine: task-semantic` declaration mounts a Layer-1b RoutineSpec, and its run() is the same round", async () => {
  const root = makeTmpDir("tsr-register-");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    [
      "loop:",
      "  board: native",
      "  routines:",
      "    - name: semantic-dedup-scan",
      "      trigger: interval:1440m",
      "      probe: semantic-dedup-scan",
      "    - name: task-semantic",
      "      trigger: interval:60m",
      "      routine: task-semantic",
      "      max_sections: 2",
      "      max_concurrency: 1",
      "      served_model: unit-model",
      "",
    ].join("\n"),
    "utf8",
  );

  const mounted = taskSemanticRoutineFromRoutines(root, { snapshotFn: async () => ({ tasks: [makeTask("T-REG")], source: "fixture", error: null }), spawnFn: replaySpawn(), launchFn: fakeLaunch });
  assert.equal(mounted.present, true);
  assert.equal(mounted.error, null);
  assert.equal(mounted.routine.name, "task-semantic");
  assert.deepEqual(mounted.routine.schedule, { kind: "interval", minutes: 60 }, "the entry's own trigger is the schedule");
  assert.deepEqual(mounted.unknownRoutineNames, []);

  // The declaration's parameters reach the round (not the defaults): max_sections=2 with 4 dirty
  // sections ⇒ two calls, two deferred by the bound, and the served model is the declared one.
  const facts = await mounted.routine.run({ halted: false });
  assert.equal(facts.length, 1);
  assert.equal(facts[0].name, "task-semantic");
  assert.equal(facts[0].state, "verified");
  assert.equal(facts[0].value.contract.servedModel, "unit-model");
  assert.equal(facts[0].value.completed, 2);
  assert.equal(facts[0].value.overflow, 2, "the bound leaves the rest dirty for later rounds");
  assert.equal(facts[0].value.invokedBy, "resident-driver", "a routine invocation is a resident-driver run (the driver passes `invokedBy`)");

  // ── a declaration naming a routine this host does not implement is REPORTED, not swallowed ────
  const other = makeTmpDir("tsr-register-other-");
  fs.mkdirSync(path.join(other, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(other, ".quay", "config.yml"), ["loop:", "  routines:", "    - name: nope", "      trigger: interval:60m", "      routine: does-not-exist", ""].join("\n"), "utf8");
  const unmounted = taskSemanticRoutineFromRoutines(other);
  assert.equal(unmounted.routine, null);
  assert.equal(unmounted.present, false);
  assert.deepEqual(unmounted.unknownRoutineNames, ["nope→does-not-exist"]);

  // ── the scheduler's action resolver knows the third form ──────────────────────────────────────
  assert.deepEqual(resolveRoutineAction({ name: "task-semantic", trigger: "interval:60m", routine: "task-semantic" }, null), { kind: "routine", name: "task-semantic" });
});

test("registration — a status-only probe entry is still resolved as a probe (the third form did not capture it)", () => {
  assert.equal(resolveRoutineAction({ name: "x", trigger: "interval:60m", probe: "x" }, "/plugin").kind, "probe");
  assert.equal(resolveRoutineAction({ name: "x", trigger: "interval:60m", dispatch: "legacy" }, null).kind, "dispatch");
  assert.equal(resolveRoutineAction({ name: "x", trigger: "interval:60m" }, null).kind, "skip");
});

test("registration — the quality driver's routine TABLE carries the injected task-semantic routine", async () => {
  const driver = await import(pathToFileURL(path.join(REPO_ROOT, "plugin", "scripts", "quality-gate-driver.ts")).href);
  const root = makeTmpDir("tsr-table-");
  const spec = { name: "task-semantic", schedule: { kind: "interval", minutes: 60 }, run: async () => [] };
  const table = driver.qualityGateRoutines(root, {
    planCmd: null, judgeArgv: null, judgmentCmd: null, identityCmd: null, lineageCmd: null, deletionCmd: null,
    archJudgeArgv: null, resourceGateArgv: null, poolJudgeIntervalMinutes: 10, judgmentIntervalMinutes: 30,
    archReviewIntervalMinutes: 60, packagingCheckCmd: null, packagingGapWorkerCmd: null, packagingGapWorkerTimeoutMs: 1000,
    packagingHygieneIntervalMinutes: 60, archGapWorkerCmd: null, archGapWorkerTimeoutMs: 1000,
    taskSemanticRoutine: spec,
  });
  assert.equal(table.filter((r) => r.name === "task-semantic").length, 1, "exactly one task-semantic routine in the table");
  // negative control: without the injection the table does NOT grow (an undeclared workspace keeps
  // the exact routine set it had — the driver's 「恰好四条」 invariant).
  const without = driver.qualityGateRoutines(root, {
    planCmd: null, judgeArgv: null, judgmentCmd: null, identityCmd: null, lineageCmd: null, deletionCmd: null,
    archJudgeArgv: null, resourceGateArgv: null, poolJudgeIntervalMinutes: 10, judgmentIntervalMinutes: 30,
    archReviewIntervalMinutes: 60, packagingCheckCmd: null, packagingGapWorkerCmd: null, packagingGapWorkerTimeoutMs: 1000,
    packagingHygieneIntervalMinutes: 60, archGapWorkerCmd: null, archGapWorkerTimeoutMs: 1000,
  });
  assert.equal(without.some((r) => r.name === "task-semantic"), false);
});

// ── the DEFAULT spawn path (a re-export is not a local binding) ────────────────────────────────
test("default spawn — a round with NO spawnFn seam really spawns (and a missing binary is a recorded failure, not a crash)", async () => {
  const root = makeTmpDir("tsr-default-spawn-");
  // A launcher argv pointing at a path that does not exist: the REAL `spawnModelCall` runs, the child
  // cannot be created, and the failure must land as a per-section `CALL_FAILED` — ⛔ not as a thrown
  // exception and ⛔ not as a silent zero. (This arm exists because a re-export creates no local
  // binding: `?? spawnCapture` used to throw `spawnCapture is not defined` at exactly this point.)
  const missingLaunch = () => ["/nonexistent-task-semantic-binary", "-p"];
  const fact = await runTaskSemanticRound(root, {
    ...baseOptions(root, [makeTask("T-1")]),
    spawnFn: undefined,
    launchFn: missingLaunch,
    config: { enabled: true, intervalMinutes: 60, maxSectionsPerRound: 1, maxConcurrency: 1, maxWallMs: 60_000, servedModel: "test-model" },
  });
  assert.equal(fact.state, "failed", `every attempted call failed — reason: ${fact.reason}`);
  assert.equal(fact.value.modelCalls, 1, "the call was really attempted");
  assert.equal(fact.value.failed, 1);
  assert.match(String(fact.value.failedItems[0].reason), /CALL_FAILED/);
});

// ── the DEFAULT store read (resolveTaskCliEntry → the task CLI, spawned by us) ─────────────────
test("default snapshot — the production store read is wired (a fake task CLI is really spawned)", async () => {
  const root = makeTmpDir("tsr-default-snapshot-");
  // A real layout the resolver knows (source checkout), carrying a CLI that prints one task. This is
  // the PRODUCTION read path: a bare call site here (a re-export with no local binding) is exactly
  // what threw `spawnCapture is not defined` in a real driver round.
  const binDir = path.join(root, "packages", "quay-native", "bin");
  fs.mkdirSync(binDir, { recursive: true });
  const body = contractBody();
  fs.writeFileSync(
    path.join(binDir, "quay-native.ts"),
    `const tasks = [{ id: "T-FAKE", title: "fake", status: "ready", labels: ["gap"], body: ${JSON.stringify(body)} }];\nprocess.stdout.write(JSON.stringify(tasks));\n`,
    "utf8",
  );

  const spawnFn = replaySpawn();
  const fact = await runTaskSemanticRound(root, {
    root,
    config: { enabled: true, intervalMinutes: 60, maxSectionsPerRound: 4, maxConcurrency: 1, maxWallMs: 60_000, servedModel: "test-model" },
    spawnFn,
    launchFn: fakeLaunch,
  });
  assert.equal(fact.state, "verified", `reason: ${fact.reason}`);
  assert.equal(fact.value.scan.tasks, 1, "the round read the store through the task CLI");
  assert.match(String(fact.value.scan.source), /quay-native/, `scan.source must name the CLI it spawned — got ${fact.value.scan.source}`);
  assert.equal(fact.value.completed, 4);
  assert.equal(spawnFn.calls.length, 4);
});
