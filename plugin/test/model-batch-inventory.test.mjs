// @test-group engine
// model-batch-inventory.test.mjs — task gap-model-batch-inventory (GOAL-923 S3):
// `quay driver status --all` gains a READ-ONLY projection of the two model-batch planes
// (semantic warmup + report runs), so ONE read answers 「what is this workspace running?」.
//
// THE ARMS (each names the claim it settles):
//   A  FIVE STATES ARE DISTINGUISHABLE — `absent` / `not-evaluated` / `active` / `completed` /
//      `failed` are five separate readings of the SAME field, and each carries its evidence
//      (`evaluated`, the carrier's own `carrierState` word, `reasons`). Falsifiable: two states
//      colliding on one value, or `not-evaluated` shaped like a reading ⇒ false.
//   B  ⛔ 空值 ≠ IDLE — on a workspace with no carrier at all, BOTH families appear as
//      `state:"absent"` with `evaluated:true`, ⛔ never omitted, ⛔ never `{}`/`null`, and the
//      coverage pair is `null` (not `0`) so 「nothing selected」 and 「0 of N done」 cannot be confused.
//   C  THE CLI PROJECTS BOTH FAMILIES — the real `quay driver status --all --json` process emits
//      `semantic` and `report` rows with the full field set next to `kinds`/`serve`; the human text
//      arm names both. Falsifiable: the projection exists only when imported in-process ⇒ false.
//   D  IT RECONCILES WITH EACH FAMILY'S OWN STATUS COMMAND — for the SAME root, the row's
//      runId / carrier word / job / role / model / completed / total / pid / alive are the numbers
//      `semantic warmup status` and `report status` print. Falsifiable: the projection re-deriving
//      any of them in its own way ⇒ false (that is the drift this arm exists to catch).
//   E  IT IS READ-ONLY — every file under the workspace (bytes + size + mtime) is unchanged after
//      the aggregate runs, and no new path appeared. Falsifiable: any write ⇒ false. (This is the
//      AC's 「不写 .quay/ 任何文件」, and it is the reason the rows can sit in `driver status`.)
//   F  AN UNKNOWN CARRIER WORD IS NOT A VERDICT — a run head declaring a state this reader does not
//      know reports `not-evaluated` + the verbatim word, ⛔ never the nearest known state (硬规则 3b).
//
// Run: node --test plugin/test/model-batch-inventory.test.mjs
//      scripts/test.sh --for-task gap-model-batch-inventory

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;
const { readModelBatchInventory, MODEL_BATCH_INVENTORY_SCHEMA } = await import(mod("packages/quay/src/model-batch-inventory.ts"));
const { RUN_STEPS } = await import(mod("packages/quay/src/report/run-store/types.ts"));
const { createRunManifest, writeRun } = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const { writeLatest } = await import(mod("packages/quay/src/report/run-store/latest-pointer.ts"));
const { runFilePath } = await import(mod("packages/quay/src/report/run-store/layout.ts"));
const { SEMANTIC_WARMUP_DIR_REL, SEMANTIC_WARMUP_RUN_SCHEMA, SEMANTIC_WARMUP_SNAPSHOT_SCHEMA } =
  await import(mod("packages/quay/src/core/semantic-warmup-carriers.ts"));

// ── fixtures ────────────────────────────────────────────────────────────────────────────────
// A workspace root with a provider map: the CLI's root resolution and the kernel children both
// need `.quay/config.yml` (a bare tasks dir is not a workspace).
function makeRoot(tag) {
  const root = makeTmpDir(`mbi-${tag}-`);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), "providers: {}\n", "utf8");
  return root;
}

const CONTRACT = { servedModel: "fixture-model", extractionContract: "c1", promptSchema: "p1", canonicalizationVersion: "v1" };
const PROVENANCE = { job: "semantic-extraction", role: "semantic-extractor", declaredModel: "fixture-model", transport: "claude-code" };

/** Write ONE warmup run carrier by hand (run head + frozen snapshot + journal).
 *
 *  Hand-written on purpose: this module's contract is over the CARRIER SHAPE, and the states under
 *  test (`paused` / `cancelled` / a corrupt head) are exactly the ones a happy-path producer never
 *  creates. The reader is the production one; only the bytes on disk are staged. */
function writeWarmupRun(root, { runId, createdAt, state, order = [], journal = [], provenance = PROVENANCE, runnerPid = null }) {
  const dir = path.join(root, SEMANTIC_WARMUP_DIR_REL, runId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "run.json"),
    JSON.stringify({
      schema: SEMANTIC_WARMUP_RUN_SCHEMA,
      runId,
      root,
      createdAt,
      updatedAt: createdAt,
      state,
      terminalReason: null,
      config: { batchSize: 2, maxConcurrency: 2, callTimeoutMs: 1000, roundWallMs: 1000, maxAttempts: 3 },
      contract: CONTRACT,
      provenance,
      cursor: null,
      rounds: [],
      totals: { calls: 0, completed: 0, failed: 0, deferred: 0 },
      usage: { turns: null, durationMs: null, costUsd: null, notes: [] },
      runner: { pid: runnerPid, argv: null, startedAt: createdAt, error: null },
      journalRecords: journal.length,
    }) + "\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(dir, "snapshot.json"),
    JSON.stringify({
      schema: SEMANTIC_WARMUP_SNAPSHOT_SCHEMA,
      runId,
      root,
      workspaceScope: "fixture",
      frozenAt: createdAt,
      contract: CONTRACT,
      order,
      targets: [],
      counts: { tasks: order.length, tasksWithoutShape: 0, sections: order.length, eligible: order.length, hit: 0, miss: order.length, dangling: 0, deferred: 0, tombstoned: 0, completedFromManifest: 0 },
      snapshotSource: "plan",
    }) + "\n",
    "utf8",
  );
  fs.writeFileSync(path.join(dir, "journal.jsonl"), journal.map((r) => JSON.stringify(r)).join("\n") + (journal.length ? "\n" : ""), "utf8");
  return dir;
}

/** The journal records a completed batch attempt — the same records the drain writes, so
 *  `foldWarmupJournal` (the production fold) is what decides 「completed」. */
function completedAttempt(identity, callId) {
  return [
    { t: "attempt-start", identity, kind: "batch", callId, at: "2026-12-20T00:00:10.000Z" },
    { t: "batch", callId, kind: "batch", items: [identity], ok: true, reason: null, at: "2026-12-20T00:00:20.000Z", provenance: PROVENANCE },
    { t: "attempt-end", identity, callId, outcome: "completed", reason: null, objectId: `obj-${identity}`, at: "2026-12-20T00:00:20.000Z" },
  ];
}

/** Write ONE report run manifest through the store's OWN writer (⛔ not a hand-copied shape), then
 *  mutate it to the state under test — the same fields the executor writes. */
function writeReportRun(root, { runId, createdAt, phase, calls = [], executorPid = null, synthesis }) {
  const run = createRunManifest({
    runId,
    snapshotId: "snap-fixture",
    provider: null,
    namespace: CONTRACT,
    execution: "inline",
    now: () => new Date(createdAt),
    synthesis,
  });
  run.phase = phase;
  run.executorPid = executorPid;
  run.modelCalls = calls;
  // A terminal phase has completed records; a running one has the phases before it and a `started`
  // record for the phase in flight (the pair shape the store itself normalises).
  run.phases = RUN_STEPS.slice(0, phase === "queued" ? 0 : phase === "running" ? 2 : RUN_STEPS.length).map((step) => ({
    phase: step,
    attempt: 0,
    status: "completed",
    startedAt: createdAt,
    endedAt: createdAt,
  }));
  if (phase === "running") run.phases.push({ phase: RUN_STEPS[2], attempt: 0, status: "started", startedAt: createdAt, endedAt: null });
  writeRun(root, run);
}

function modelCall(runId) {
  return {
    callId: `call-${runId}`,
    kind: "map",
    level: 0,
    job: "report-map-reduce",
    role: "report-synthesizer",
    attempt: 0,
    status: "ok",
    terminal: "ok",
    inputKey: "k1",
    startedAt: "2026-12-20T00:00:01.000Z",
    endedAt: "2026-12-20T00:00:02.000Z",
    wallMs: 1,
    promptChars: 1,
    estimatedTokens: 1,
    actualTokens: 1,
    servedModel: "fixture-model",
    declaredModel: "fixture-model",
    launcher: "fixture",
    claims: 0,
    reason: null,
  };
}

// ── the real CLI ────────────────────────────────────────────────────────────────────────────
/** Spawn the REAL CLI (a subprocess: the aggregate awaits six concurrent kernel children, which
 *  would race an in-process stdout capture). QUAY_PLUGIN_ROOT is pinned to THIS checkout's plugin
 *  root, so the children are the kernel this tree builds — ⛔ never an older installed one. */
function cli(root, args) {
  const r = spawnSync(process.execPath, ["--experimental-strip-types", path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts"), ...args], {
    encoding: "utf8",
    timeout: 180_000,
    env: { ...process.env, QUAY_PLUGIN_ROOT: path.join(REPO_ROOT, "plugin") },
  });
  assert.equal(r.status, 0, `quay ${args.join(" ")} exited ${r.status}\nstdout: ${r.stdout}\nstderr: ${r.stderr}`);
  return r.stdout;
}

function statusAllJson(root) {
  const raw = cli(root, ["driver", "status", "--all", "--json", "--root", root]);
  const doc = JSON.parse(raw);
  assert.equal(doc.schemaVersion, 1, "the aggregate still carries schemaVersion 1 (the projection is additive)");
  assert.equal(doc.root, root);
  return { doc, raw };
}

/** Every path under `root` with its bytes' digest AND its stat identity. ⛔ A read that rewrote a file
 *  with identical bytes would still change its mtime, so bytes alone are not the read-only proof. */
function treeState(root) {
  const rows = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const p = path.join(dir, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p);
      else {
        const bytes = fs.readFileSync(p);
        rows.push({
          rel: path.relative(root, p),
          size: st.size,
          mtimeMs: st.mtimeMs,
          sha: crypto.createHash("sha256").update(bytes).digest("hex"),
        });
      }
    }
  };
  walk(root);
  return rows;
}

const ROW_FIELDS = ["family", "state", "evaluated", "carrierState", "runId", "latestRunId", "job", "role", "model", "completed", "total", "pid", "alive", "carrier", "reasons"];

// ── A: the five states are five readings ─────────────────────────────────────────────────────
test("model-batch-inventory A — the five states are five DISTINCT readings, each with its evidence", () => {
  const cases = [];

  // absent: an empty workspace (both families).
  {
    const root = makeRoot("a-absent");
    const inv = readModelBatchInventory(root);
    cases.push({ label: "absent", row: inv.semantic, expect: { state: "absent", evaluated: true, carrierState: null } });
  }
  // not-evaluated: a carrier IS there and cannot be read (a torn run head).
  {
    const root = makeRoot("a-noteval");
    const dir = path.join(root, SEMANTIC_WARMUP_DIR_REL, "wsw-1700000000001-broken");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "run.json"), "{ this is not json", "utf8");
    const inv = readModelBatchInventory(root);
    cases.push({ label: "not-evaluated", row: inv.semantic, expect: { state: "not-evaluated", evaluated: false, carrierState: null } });
    assert.ok(inv.semantic.reasons.some((r) => /not a readable run document|unparseable|unreadable/.test(r)), `the reason names WHY: ${JSON.stringify(inv.semantic.reasons)}`);
  }
  // active: a running drain with 1 of 2 frozen targets completed.
  {
    const root = makeRoot("a-active");
    writeWarmupRun(root, {
      runId: "wsw-1700000000010-active",
      createdAt: "2026-12-20T00:00:00.000Z",
      state: "running",
      order: ["a#1", "b#1"],
      journal: completedAttempt("a#1", "c1"),
      runnerPid: process.pid,
    });
    const inv = readModelBatchInventory(root);
    cases.push({ label: "active", row: inv.semantic, expect: { state: "active", evaluated: true, carrierState: "running" } });
    assert.equal(inv.semantic.completed, 1, `completed targets: ${JSON.stringify(inv.semantic)}`);
    assert.equal(inv.semantic.total, 2, "frozen targets are the total");
    assert.equal(inv.semantic.alive, true, `the recorded runner pid is this live process: ${JSON.stringify(inv.semantic)}`);
  }
  // completed: every frozen target cached, journal agrees.
  {
    const root = makeRoot("a-completed");
    writeWarmupRun(root, {
      runId: "wsw-1700000000020-done",
      createdAt: "2026-12-20T00:00:00.000Z",
      state: "completed",
      order: ["a#1"],
      journal: completedAttempt("a#1", "c1"),
    });
    const inv = readModelBatchInventory(root);
    cases.push({ label: "completed", row: inv.semantic, expect: { state: "completed", evaluated: true, carrierState: "completed" } });
    assert.equal(inv.semantic.completed, inv.semantic.total, "a completed run has no gap left");
  }
  // failed: the run head's own terminal-without-success word. BOTH words map to the one verdict and
  // the verbatim word survives in `carrierState` (⛔ folding them would make `cancelled` unreadable).
  {
    const root = makeRoot("a-failed");
    writeWarmupRun(root, { runId: "wsw-1700000000030-bad", createdAt: "2026-12-20T00:00:00.000Z", state: "failed", order: ["a#1"] });
    const inv = readModelBatchInventory(root);
    cases.push({ label: "failed", row: inv.semantic, expect: { state: "failed", evaluated: true, carrierState: "failed" } });
  }
  {
    const root = makeRoot("a-cancelled");
    writeWarmupRun(root, { runId: "wsw-1700000000040-stop", createdAt: "2026-12-20T00:00:00.000Z", state: "cancelled", order: ["a#1"] });
    const inv = readModelBatchInventory(root);
    assert.equal(inv.semantic.state, "failed", "a cancelled run is terminal without success");
    assert.equal(inv.semantic.carrierState, "cancelled", "⛔ the carrier's own word is not rewritten");
    assert.ok(inv.semantic.reasons.some((r) => /cancelled/.test(r)), `the collision is NAMED, never silent: ${JSON.stringify(inv.semantic.reasons)}`);
  }

  const states = cases.map((c) => c.row.state);
  assert.deepEqual([...new Set(states)].sort(), ["absent", "active", "completed", "failed", "not-evaluated"], `all five states appear and are distinct: ${JSON.stringify(states)}`);
  for (const { label, row, expect } of cases) {
    for (const [key, value] of Object.entries(expect)) {
      assert.equal(row[key], value, `${label}: ${key} must be ${JSON.stringify(value)} — got ${JSON.stringify(row)}`);
    }
    for (const field of ROW_FIELDS) assert.ok(field in row, `${label}: the row carries ${field} (no per-state omission)`);
  }
});

// ── B: absent ≠ idle ────────────────────────────────────────────────────────────────────────
test("model-batch-inventory B — an empty workspace reads `absent` (evaluated), ⛔ never {} / null / 0", () => {
  const root = makeRoot("b-empty");
  const inv = readModelBatchInventory(root);
  assert.equal(inv.schema, MODEL_BATCH_INVENTORY_SCHEMA);
  for (const family of ["semantic", "report"]) {
    const row = inv[family];
    assert.equal(row.family, family);
    assert.equal(row.state, "absent", `${family}: nothing exists ⇒ absent (a READING, not an omission)`);
    assert.equal(row.evaluated, true, `${family}: absence was measured — evaluated stays true`);
    assert.equal(row.runId, null);
    assert.equal(row.completed, null, `${family}: coverage is null, ⛔ NOT 0 (0 would read as 「measured 0」)`);
    assert.equal(row.total, null);
    assert.equal(row.alive, null);
    assert.ok(row.reasons.length > 0, `${family}: the absence says what was looked for`);
    assert.ok(row.carrier.endsWith(family === "semantic" ? path.join("semantic-cache", "warmup") : path.join("reports", "runs")), `carrier names the family's dir: ${row.carrier}`);
  }
  // And the same fact through the CLI: the KEYS exist with the absent verdict (⛔ not `{}`).
  const { doc, raw } = statusAllJson(root);
  assert.ok("semantic" in doc && "report" in doc, `the aggregate carries both keys: ${raw.slice(0, 400)}`);
  assert.equal(doc.semantic.state, "absent");
  assert.equal(doc.report.state, "absent");
  assert.notDeepEqual(doc.semantic, {}, "absent is a shaped row, not an empty object");
});

// ── C + D + E: the CLI surface, reconciliation with the family status commands, read-only ───
test("model-batch-inventory C/D/E — the aggregate matches each family's status command and writes nothing", async (t) => {
  const root = makeRoot("cde");
  const runId = "wsw-1700000000700-live";
  writeWarmupRun(root, {
    runId,
    createdAt: "2026-12-20T00:00:00.000Z",
    state: "running",
    order: ["a#1", "b#1", "c#1"],
    journal: [...completedAttempt("a#1", "c1"), ...completedAttempt("b#1", "c2")],
    runnerPid: process.pid,
  });
  // The report side runs DETACHED under a live executor whose cmdline names THIS run — the store's
  // liveness probe reads that fact (/proc/<pid>/cmdline), so it must be a real process.
  const reportRunId = "rep-20261220T000000Z-abcdef";
  const executor = spawn(process.execPath, ["-e", "setTimeout(() => {}, 120000)", reportRunId], { stdio: "ignore" });
  t.after(() => { try { executor.kill("SIGKILL"); } catch { /* already gone */ } });
  writeReportRun(root, {
    runId: reportRunId,
    createdAt: "2026-12-20T00:00:00.000Z",
    phase: "running",
    calls: [modelCall(reportRunId)],
    executorPid: executor.pid,
    synthesis: { source: "model", role: "report-synthesizer", limits: null },
  });
  writeLatest(root, { runId: reportRunId, reportId: `report:${"b".repeat(64)}`, snapshotId: "snap-fixture" });

  // E: snapshot the whole workspace, run the aggregate, compare.
  const before = treeState(root);
  const { doc, raw } = statusAllJson(root);

  // C: both families present in the machine surface with the FULL field set.
  for (const family of ["semantic", "report"]) {
    const row = doc[family];
    assert.ok(row, `${family} row present: ${raw.slice(0, 300)}`);
    for (const field of ROW_FIELDS) assert.ok(field in row, `${family} row carries ${field}`);
  }
  // ... and in the human text arm.
  const text = cli(root, ["driver", "status", "--all", "--root", root]);
  assert.match(text, /^semantic: state=/m, `the text arm names the semantic plane: ${text}`);
  assert.match(text, /^report: state=/m, `the text arm names the report plane: ${text}`);

  // D: reconcile with `semantic warmup status`.
  const semantic = JSON.parse(cli(root, ["semantic", "warmup", "status", runId, "--root", root, "--json"]));
  assert.equal(doc.semantic.runId, semantic.runId, "same run");
  assert.equal(doc.semantic.carrierState, semantic.state, "same carrier word");
  assert.equal(doc.semantic.job, semantic.provenance?.job ?? null, "same JOB (from the same provenance)");
  assert.equal(doc.semantic.role, semantic.provenance?.role ?? null, "same ROLE");
  assert.equal(doc.semantic.model, semantic.provenance?.declaredModel ?? null, "same declared MODEL");
  assert.equal(doc.semantic.completed, semantic.completed, "same completed count");
  assert.equal(doc.semantic.total, semantic.total, "same total");
  assert.equal(doc.semantic.pid, semantic.runner.pid, "same runner pid");
  assert.equal(doc.semantic.alive, semantic.runner.alive, "same liveness reading");

  // D: reconcile with `report status` (no run id ⇒ the newest run, the one the row describes).
  const report = JSON.parse(cli(root, ["report", "status", "--json", "--root", root]));
  assert.equal(doc.report.runId, report.runId, "same run");
  assert.equal(doc.report.carrierState, report.phase, "same carrier word (the manifest's phase)");
  assert.equal(doc.report.pid, report.executorPid, "same executor pid");
  const completedPhases = new Set(report.completedPhases.map((p) => p.phase));
  assert.equal(doc.report.completed, completedPhases.size, "the completed count is the status command's own completed-phase set");
  assert.equal(doc.report.total, RUN_STEPS.length, "the total is the pipeline's ONE definition");
  assert.equal(doc.report.job, "report-map-reduce", "the JOB comes from the call ledger");
  assert.equal(doc.report.role, "report-synthesizer");
  assert.equal(doc.report.model, "fixture-model");
  assert.equal(doc.report.alive, true, `the executor names this run in its cmdline: ${JSON.stringify(doc.report)}`);
  assert.equal(doc.report.latestRunId, reportRunId, "latest.json names the published run");

  // E: read-only — bytes, sizes and mtimes unchanged, and NO path appeared.
  const after = treeState(root);
  assert.deepEqual(after, before, `the aggregate wrote nothing: ${JSON.stringify({ before, after })}`);
});

// ── F: an unknown carrier word is not a verdict ─────────────────────────────────────────────
test("model-batch-inventory F — a carrier this reader cannot interpret reports not-evaluated, never a guess", () => {
  const root = makeRoot("f-unknown");
  writeWarmupRun(root, { runId: "wsw-1700000000900-weird", createdAt: "2026-12-20T00:00:00.000Z", state: "draining-ish", order: ["a#1"] });
  writeReportRun(root, { runId: "rep-20261220T000100Z-weird", createdAt: "2026-12-20T00:01:00.000Z", phase: "succeeded" });
  // The store's own reader validates the phase against its vocabulary, so a foreign phase never
  // reaches the projection as a manifest — write the foreign word over the one the writer produced.
  const file = runFilePath(root, "rep-20261220T000100Z-weird");
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  manifest.phase = "reducing-ish";
  fs.writeFileSync(file, JSON.stringify(manifest) + "\n", "utf8");

  const inv = readModelBatchInventory(root);

  // Semantic: the carrier parses as a run document but its STATE WORD is unknown to this reader ⇒
  // the verdict is `not-evaluated` and the verbatim word survives (⛔ never the nearest known state).
  const semantic = inv.semantic;
  assert.equal(semantic.state, "not-evaluated", `semantic: an unreadable state is not a verdict — got ${JSON.stringify(semantic)}`);
  assert.equal(semantic.evaluated, false, "semantic: evaluated is false (⛔ the same shape as a reading)");
  assert.equal(semantic.carrierState, "draining-ish", "semantic: the verbatim word survives");
  assert.ok(semantic.reasons.some((r) => r.includes("draining-ish")), `semantic: the reason names the word: ${JSON.stringify(semantic.reasons)}`);

  // Report: the manifest's phase is guarded ONE layer earlier (report-run-store's isRunManifest), so
  // the reader never sees the word — it sees an unreadable manifest. Still `not-evaluated` with a
  // reason that names the carrier (硬规则 3b): ⛔ it must not read as `absent` or as a failed run.
  const report = inv.report;
  assert.equal(report.state, "not-evaluated", `report: ${JSON.stringify(report)}`);
  assert.equal(report.evaluated, false);
  assert.equal(report.runId, "rep-20261220T000100Z-weird", "the row still names WHICH carrier could not be read");
  assert.ok(report.reasons.some((r) => /not a readable run manifest/.test(r)), `report: ${JSON.stringify(report.reasons)}`);
});
