// @test-group engine
// semantic-extractor-role.test.mjs — GOAL-923 S2 / task gap-semantic-extractor-role.
//
// WHAT THIS FILE PROVES (each arm names the claim it settles):
//   A1 ROLE        — extraction resolves to the `semantic-extractor` role (inheriting
//                    `llm-default`), and the hardened argv is UNCHANGED: `-n quay-semantic-extractor`,
//                    `--tools ""`, `--max-turns 1`, prompt over stdin. ⛔ `meta-driver` appears nowhere.
//   A2 ROUND CARRIER — a real round writes `job`/`role`/`declaredModel`/`transport` into the round
//                    manifest, and the declared model is read off the SAME argv the call really ran
//                    with (an injected launcher records `transport:"replay"`, ⛔ never `claude-code`).
//   A3 WARMUP CARRIER — a batched warmup drain writes the same quadruple into `run.json`, into every
//                    `batch` journal record and into `status`, while still validating a batch
//                    item-by-item (two sections per call, every one ends with its own verdict).
//   A4 FAIL-CLOSED — deleting the role declaration makes the round FAIL by name
//                    (`ROLE_UNDECLARED` + the launcher's own `role not found`) with ZERO model
//                    calls and ZERO carriers written — ⛔ never a silent fall back to worker-default.
//   A5 CONTROL     — the A4 fixture is not the reason A4 fails: putting the role back into the SAME
//                    file makes the round resolve and spend its call. (硬规则 2: a zero reading has
//                    to be shown to be able to be non-zero.)
//
// Zero real model calls: every arm drives the launcher through a replay `spawnFn`/`callFn`, except
// A1 which only CONSTRUCTS an argv (no spawn at all).

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ROUTINE_MODULE = path.join(REPO_ROOT, "plugin", "scripts", "task-semantic-routine.ts");
const PROFILE_POLICY_MODULE = path.join(REPO_ROOT, "plugin", "scripts", "profile-policy.ts");
const PROFILE_ROLES_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "core", "profile-roles.ts");
const MANIFEST_MODULE = path.join(REPO_ROOT, "plugin", "scripts", "task-semantic-manifest.ts");
const WARMUP_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "cli", "semantic-warmup.ts");
const STORE_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "semantic-store.ts");

const { buildExtractionArgv, extractionProvenance, runTaskSemanticRound, EXTRACTION_ROLE } = await import(pathToFileURL(ROUTINE_MODULE).href);
const { launchArgv } = await import(pathToFileURL(path.join(REPO_ROOT, "plugin", "scripts", "driver-runtime.ts")).href);
const { loadProfiles, readRoleProvenance } = await import(pathToFileURL(PROFILE_POLICY_MODULE).href);
const { SEMANTIC_EXTRACTION_JOB, SEMANTIC_EXTRACTOR_ROLE, SERVED_MODEL_NOT_REPORTED } = await import(pathToFileURL(PROFILE_ROLES_MODULE).href);
const { TASK_SEMANTIC_MANIFEST_REL } = await import(pathToFileURL(MANIFEST_MODULE).href);
const { createWarmupRun, runWarmupDrain, warmupStatus, readWarmupRun, foldWarmupJournal, warmupJournalFile } = await import(pathToFileURL(WARMUP_MODULE).href);
const { createSemanticStore } = await import(pathToFileURL(STORE_MODULE).href);

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────
/** Every fixture dir is registered in ONE carrier and removed in ONE `after()` hook — the
 *  tmp-leak-pairing gate's accepted shape (an unpaired `mkdtemp` result leaks /tmp across runs). */
const createdDirs = [];
after(() => {
  for (const dir of createdDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* already gone */ }
  }
});
function makeRoot(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  createdDirs.push(dir);
  return dir;
}

/** A contract-shape body: `## Contract` is the shape carrier and every section is above the
 *  extraction floor (40 non-whitespace chars), so all four slots are ELIGIBLE on a cold cache. */
function contractBody() {
  return [
    "## Proposal",
    "The proposal explains why this task exists and what it changes in the system.",
    "",
    "## Contract",
    "The contract text explains what must hold before this task may land.",
    "",
    "## Acceptance Criteria",
    "- [ ] The acceptance criterion states a runnable check that must pass.",
    "",
    "## Definition of Done",
    "The definition of done states the real landing that must be observed.",
    "",
  ].join("\n");
}
function makeTask(id) {
  return { id, title: `task ${id}`, status: "ready", labels: ["gap"], body: contractBody(), updatedAt: 1000 };
}
function roundConfig(overrides = {}) {
  return { enabled: true, intervalMinutes: 60, maxSectionsPerRound: 50, maxConcurrency: 1, maxWallMs: 600_000, servedModel: "test-model", ...overrides };
}

/** A launcher argv in the shape `launchArgv(..., {promptViaStdin:true})` produces: the prompt is
 *  NOT in argv, `-p` is the LAST token, and the model is a value this test can recognise. */
const FAKE_MODEL = "fake-model-9";
function fakeLaunch(role, prompt, root, opts) {
  assert.equal(opts?.promptViaStdin, true, "extraction must ask for stdin prompt transport");
  return ["fake-claude", "--settings", "/dev/null", "-n", role, "--model", FAKE_MODEL, "-p"];
}

/** A replay spawn: records every argv, answers with ONE stream-json result event. */
function replaySpawn(payloadFor) {
  const calls = [];
  const fn = async (argv, opts) => {
    calls.push({ argv, opts });
    const payload = payloadFor(String(opts?.stdinData ?? ""));
    return {
      status: 0,
      signal: null,
      stdout: JSON.stringify({ type: "result", subtype: "success", is_error: false, result: JSON.stringify(payload), num_turns: 1, duration_ms: 3, total_cost_usd: 0.0002 }) + "\n",
      stderr: "",
      error: null,
    };
  };
  fn.calls = calls;
  return fn;
}

/** The section ids a batch prompt asks for, in request order. */
function idsInPrompt(prompt) {
  return [...String(prompt).matchAll(/=== SECTION id=(\S+) task=/g)].map((m) => m[1]);
}

/** A minimal, VALID profiles.yml. `roles` is a parameter so one fixture can be the positive arm and
 *  the next the negative one (the role deleted) — the ONLY difference between them. */
function profilesYaml({ withExtractor }) {
  const lines = [
    "version: 1",
    "profiles:",
    "  worker-default:",
    "    launcher: claude",
    "    model: null",
    "    bare: false",
    "    auth: key",
    "  llm-default:",
    "    launcher: claude",
    "    model: fixture-model-1",
    "    bare: false",
    "    auth: key",
    "roles:",
    "  task-worker:",
    "    profile: worker-default",
    "    name: quay-task-worker",
  ];
  if (withExtractor) {
    lines.push("  semantic-extractor:", "    profile: llm-default", "    name: quay-semantic-extractor");
  }
  return lines.join("\n") + "\n";
}

/** A temp workspace carrying its OWN profiles.yml + launch settings — the two files the real
 *  `launchArgv` reads. Nothing else is needed: the task snapshot is a seam. */
function makeWorkspace(prefix, { withExtractor }) {
  const root = makeRoot(prefix);
  const quayDir = path.join(root, ".quay");
  const claudeDir = path.join(root, ".claude");
  fs.mkdirSync(quayDir, { recursive: true });
  fs.mkdirSync(claudeDir, { recursive: true });
  fs.writeFileSync(path.join(quayDir, "profiles.yml"), profilesYaml({ withExtractor }), "utf8");
  // `pickSettingsFile` fails closed when neither settings file exists; the profile resolution runs
  // first, so a fixture without this file would still fail — but for the WRONG reason. Keep the
  // failure attributable to the role alone.
  fs.writeFileSync(path.join(claudeDir, "launch.settings.json"), JSON.stringify({ env: {} }), "utf8");
  return root;
}

// ── A1: the role, and the argv it produces (real launcher, real profiles.yml) ────────────────────
test("A1 — extraction resolves to `semantic-extractor` and its argv is the hardened one, with no meta-driver", () => {
  assert.equal(EXTRACTION_ROLE, "semantic-extractor", "the role constant is the extractor role");
  assert.equal(EXTRACTION_ROLE, SEMANTIC_EXTRACTOR_ROLE, "the routine and the profile-roles module agree");

  // The REAL launcher against the REAL dev-tree carrier — no spawn, no model call.
  const { argv, stdin } = buildExtractionArgv(launchArgv, "PROMPT-BODY", REPO_ROOT);

  const nameIndex = argv.indexOf("-n");
  assert.ok(nameIndex >= 0, `argv must carry -n <name>: ${JSON.stringify(argv)}`);
  assert.equal(argv[nameIndex + 1], "quay-semantic-extractor", "the launched role NAME is the extractor's");
  assert.equal(argv.includes("meta-driver"), false, "⛔ meta-driver is gone from the extraction argv");
  assert.equal(argv.includes("quay-meta-driver"), false, "⛔ …and so is its session name");

  // The hardened shape the task must NOT change.
  assert.equal(argv[argv.indexOf("--tools") + 1], "", "--tools \"\" (the child has no tools)");
  assert.equal(argv[argv.indexOf("--max-turns") + 1], "1", "one turn per extraction");
  assert.equal(argv.includes("--disable-slash-commands"), true);
  assert.equal(argv.includes("--no-session-persistence"), true);
  assert.equal(argv[argv.length - 1], "-p", "the prompt stays out of argv (stdin transport)");
  assert.equal(stdin, "PROMPT-BODY");

  // The DECLARED MODEL recorded by the carrier is the profile's own declaration — one reading, not
  // a second resolution that could disagree with the argv.
  const declared = readRoleProvenance(loadProfiles(REPO_ROOT), EXTRACTION_ROLE).fields.model.value;
  assert.notEqual(declared, null, "the dev-tree llm-default declares a model (otherwise this arm proves nothing)");
  assert.deepEqual(extractionProvenance(argv), { job: SEMANTIC_EXTRACTION_JOB, role: SEMANTIC_EXTRACTOR_ROLE, declaredModel: declared, transport: "claude-code" });
  assert.equal(SEMANTIC_EXTRACTION_JOB, "semantic-extraction", "the job name is the batch job plane's");
});

// ── A2: the round manifest carries job/role/declaredModel ────────────────────────────────────────
test("A2 — a single-section round records job/role/declaredModel in its manifest", async () => {
  const root = makeRoot("ser-round-");
  const spawnFn = replaySpawn(() => ({ summary: "a reading", claims: ["c1"], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" }));

  const fact = await runTaskSemanticRound(root, {
    root,
    config: roundConfig(),
    snapshotFn: async () => ({ tasks: [makeTask("T-1")], source: "fixture", error: null }),
    spawnFn,
    launchFn: fakeLaunch,
    maxSections: 1,
  });
  assert.equal(fact.state, "verified", `round must be verified — reason: ${fact.reason}`);
  assert.equal(spawnFn.calls.length, 1, "exactly one section was attempted");

  // The call really ran as the extractor, with the model the launcher argv carried.
  const callArgv = spawnFn.calls[0].argv;
  assert.equal(callArgv[callArgv.indexOf("-n") + 1], "semantic-extractor");
  assert.equal(callArgv[callArgv.indexOf("--model") + 1], FAKE_MODEL);

  const manifest = JSON.parse(fs.readFileSync(path.join(root, TASK_SEMANTIC_MANIFEST_REL), "utf8"));
  assert.deepEqual(
    manifest.provenance,
    {
      job: "semantic-extraction",
      role: "semantic-extractor",
      declaredModel: FAKE_MODEL,
      transport: "replay",
      // AC-1046: the round head also carries the served-model reading. This replay stream reports
      // no model at all, so the honest value is null + the NAMED 「read, none reported」 reason.
      servedModel: null,
      servedModelReason: SERVED_MODEL_NOT_REPORTED,
    },
    "the round manifest names the job, the role, the declared model, the transport AND the served-model reading (an injected launcher is a replay, ⛔ not claude-code)",
  );
  // The round's own reading is unchanged (it is a provenance addition, not a shape change).
  assert.equal(manifest.state, "completed");
  assert.equal(manifest.counts.completed, 1);
});

// ── A3: the warmup carriers carry the same triple ────────────────────────────────────────────────
test("A3 — a batched warmup records job/role/declaredModel in run.json, the journal and status", async () => {
  const root = makeRoot("ser-warmup-");
  const tasks = [makeTask("T-1")];
  // Two sections per call: the per-item validation must still run for EVERY item.
  const spawnFn = replaySpawn((prompt) => ({
    items: idsInPrompt(prompt).map((id) => ({ id, summary: `a reading of ${id}`, claims: ["c1"], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" })),
  }));

  const created = createWarmupRun({ root, tasks, batchSize: 2, maxConcurrency: 1, servedModel: "test-model" });
  assert.equal(created.run.provenance, null, "a run that has spent no call records NO provenance (⛔ not a default triple)");

  const outcome = await runWarmupDrain(root, created.runId, {
    callFn: (await import(pathToFileURL(ROUTINE_MODULE).href)).makeWarmupDrainCallFn(root, { launchFn: fakeLaunch, spawnFn }),
    store: createSemanticStore({ root }),
  });
  assert.equal(outcome.state, "completed");
  assert.equal(outcome.terminalReason, "snapshot-drained");
  assert.ok(spawnFn.calls.length >= 2, `the 4 frozen sections were drained in batches — got ${spawnFn.calls.length} call(s)`);
  assert.equal(spawnFn.calls.every((c) => c.argv[c.argv.indexOf("-n") + 1] === "semantic-extractor"), true, "every call ran as the extractor");

  const expected = { job: "semantic-extraction", role: "semantic-extractor", declaredModel: FAKE_MODEL, transport: "replay" };

  // (a) run.json — the run head.
  const run = readWarmupRun(root, created.runId).run;
  assert.deepEqual(run.provenance, expected, "run.json names the job/role/model the run spent calls as");

  // (b) the append-only journal — every `batch` record carries it.
  const journalLines = fs.readFileSync(warmupJournalFile(root, created.runId), "utf8").split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l));
  const batchRecords = journalLines.filter((r) => r.t === "batch");
  assert.ok(batchRecords.length > 0);
  for (const record of batchRecords) assert.deepEqual(record.provenance, expected, `batch record ${record.callId} carries the triple`);
  assert.deepEqual(foldWarmupJournal(root, created.runId).provenance, expected, "the fold reads it back off the ledger");

  // (c) the operator surface.
  assert.deepEqual(warmupStatus(root, created.runId).document.provenance, expected);

  // …and the per-item validation the drain already owned is still working: 4 sections, 4 completed.
  assert.equal(warmupStatus(root, created.runId).document.completed, 4);
  assert.equal(batchRecords.every((r) => r.items.length <= 2), true, "a batch never exceeded the batch bound");
});

// ── A4: fail-closed when the role is not declared ────────────────────────────────────────────────
test("A4 — deleting the role declaration FAILS the round by name, with zero model calls and no carrier", async () => {
  const root = makeWorkspace("ser-norole-", { withExtractor: false });
  const spawnFn = replaySpawn(() => ({ summary: "never reached", claims: [], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" }));

  // ⛔ NO launchFn seam: the REAL launcher reads the fixture's own profiles.yml, exactly as production
  // would read a workspace whose carrier lost the role.
  const fact = await runTaskSemanticRound(root, {
    root,
    config: roundConfig(),
    snapshotFn: async () => ({ tasks: [makeTask("T-1")], source: "fixture", error: null }),
    spawnFn,
  });

  assert.equal(fact.state, "failed", "an undeclared role is a FAILED round, not a quiet one");
  assert.match(String(fact.reason), /ROLE_UNDECLARED/, `the reason is named — got: ${fact.reason}`);
  assert.match(String(fact.reason), /semantic-extractor/, "…and it names the role that is missing");
  assert.match(String(fact.reason), /role not found/, "…and carries the launcher's own diagnosis (⛔ not a generic error)");
  assert.doesNotMatch(String(fact.reason), /worker-default/, "⛔ no silent fall back to a shared default profile");

  assert.equal(spawnFn.calls.length, 0, "zero model calls were spent");
  assert.equal(fs.existsSync(path.join(root, TASK_SEMANTIC_MANIFEST_REL)), false, "no round manifest was written");
});

// ── A5: the A4 fixture is not the reason A4 fails ────────────────────────────────────────────────
test("A5 — the SAME workspace, with the role put back, resolves and spends its call (A4's zero is a real reading)", async () => {
  const root = makeWorkspace("ser-withrole-", { withExtractor: true });
  const spawnFn = replaySpawn(() => ({ summary: "a reading", claims: [], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" }));

  const fact = await runTaskSemanticRound(root, {
    root,
    config: roundConfig(),
    snapshotFn: async () => ({ tasks: [makeTask("T-1")], source: "fixture", error: null }),
    spawnFn,
    maxSections: 1,
  });

  assert.equal(fact.state, "verified", `the role resolves when declared — reason: ${fact.reason}`);
  assert.equal(spawnFn.calls.length, 1, "…and the round really spent its call");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, TASK_SEMANTIC_MANIFEST_REL), "utf8"));
  assert.deepEqual(manifest.provenance, {
    job: "semantic-extraction",
    role: "semantic-extractor",
    declaredModel: "fixture-model-1",
    transport: "claude-code",
    servedModel: null,
    servedModelReason: SERVED_MODEL_NOT_REPORTED,
  });
});
