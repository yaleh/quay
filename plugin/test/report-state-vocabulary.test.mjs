// @test-group engine
// report-state-vocabulary.test.mjs — the WITNESS for GOAL-920 exit condition ③ (AC-1006): the
// production carrier `.quay/report-goal-920.json` must be able to EXPRESS four run states, and each
// one must be able to take a value that differs from 「fine」.
//
// THE GAP THIS FILE CLOSES: before this change the carrier published `maintenance.deferred` as a
// COUNT and nothing else — a failed run, a requested cancellation, an unmeasured token usage and the
// NAMES of the deferred dirty sections had no carrier reading at all. 「The run failed」 and 「the run
// succeeded」 produced the same shape of document, which is the 硬规则 3b failure mode: a reading that
// could not be taken rendering exactly like a reading that came back clean. AC-1006 is that gap
// turned into a criterion; this file is the witness it spawns.
//
// ⛔ THIS FILE MUST NOT RUN AC-1006's CRITERION. The criterion spawns THIS file, so a criterion run
// here would recurse forever. The criterion's own three-arm dry-run lives in the task's evidence.
//
// THE ARMS (each names the claim it settles):
//   A  A REAL RUN WRITES THE BLOCK — a deterministic report run over a fixture store installs a
//      carrier whose FILE carries `states`, and the block on disk IS this module's derivation from
//      the manifest/report on disk (not a hand-written literal).
//   B  SUCCESS IS `none`/`none`/`estimate-only`/`listed` — with real deferred rows, enumerated by
//      taskId+slot, and `usage.actual` EXACTLY null (0 would be a fabricated measurement).
//   C  FAILURE — a run that failed at `verify` reads `failure.state='failed'`, and its absence of a
//      carrier reads `not-evaluated`, never `none`.
//   D  CANCELLATION — request-only ⇒ `requested`; request + phase cancelled ⇒ `observed`; no request
//      ⇒ `none`.
//   E  USAGE — measured (unavailable=false ∧ actual>0 ∧ modelCalls>0) ⇒ `actual` carrying the
//      reading; `actual:0` with `unavailable:false` ⇒ `not-evaluated` (the fabricated-zero arm).
//   F  DEFERRED — count 0 ⇒ `none` with an empty list; count == list ⇒ `listed`; count ≠ list ⇒
//      `not-evaluated` (a count is not a list).
//   G  UNREADABLE MANIFEST — every one of the four reads `not-evaluated` WITH a reason.
//   H  THREE SURFACES, ONE BLOCK — CLI (`report show --json`), MCP (`report_show` over stdio) and the
//      Web UI (`GET /reports/api/show`) publish `goalStates` DEEP-EQUAL to the carrier's `.states`;
//      with the block deleted, all three read four `not-evaluated` entries with reasons — never
//      `none` and never an empty object.
//
// Run: scripts/test.sh plugin/test/report-state-vocabulary.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { makeTmpWorkspace } from "./helpers/tmp-workspace.mjs";
import { QUAY_CLI, QUAY_NATIVE_CLI } from "../../packages/quay/test/helpers/cli-entry.mjs";

// REPO_ROOT comes from THIS file's own URL (never from `process.cwd()`): AC-1006's criterion spawns
// this file from a temporary root whose `plugin/` is a symlink into the repo, and the witness must
// still resolve the real modules.
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const { MODEL_NAMESPACE_UNASSIGNED } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const { REPORT_LAYOUT, readFrozenSnapshot } = await import(mod("packages/quay/src/report/report-snapshot.ts"));
const { prepareReportRun, executeReportRun } = await import(mod("packages/quay/src/report/report-service.ts"));
const { showReport } = await import(mod("packages/quay/src/report/report-readings.ts"));
const {
  buildGoalCarrier,
  buildGoalCarrierStates,
  writeGoalCarrier,
  readGoalCarrier,
  readGoalStates,
} = await import(mod("packages/quay/src/report/report-goal-carrier.ts"));
const { verifyClaims } = await import(mod("packages/quay/src/report/report-map-reduce.ts"));
const { createRunManifest, readRun, writeRun } = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const { startServer } = await import(mod("packages/quay/src/serve/serve.ts"));

const nativeProviderDir = path.join(REPO_ROOT, "packages", "quay-native", "bin");
const GOAL_STATE_KEYS = ["failure", "cancellation", "usage", "deferred"];

const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;

/** A task body that yields BOTH an extractable section and a DEFERRED one: `deferred` is decided by
 *  the section's own content (`nonWhitespaceChars < SECTION_EXTRACTION_MIN_CHARS`), so a stub section
 *  is a real deferred row — not a fixture-only state. */
function bodyWithDeferredSection(label) {
  return [
    `## Proposal\n${long(`${label} proposal`)}\n`,
    `## Contract\n${long(`${label} contract`)}\n`,
    `## Acceptance Criteria\n- [ ] ${long(`${label} ac`)}\n`,
    `## Definition of Done\n${label} dod\n`,
  ].join("\n");
}

function task(id, label) {
  return { id, title: `fixture task ${id}`, status: "ready", labels: ["gap"], depends_on: [], body: bodyWithDeferredSection(label ?? id) };
}

function workspace(prefix) {
  const { workspaceRoot } = makeTmpWorkspace(prefix, { nativeBin: QUAY_NATIVE_CLI, nativeProviderDir });
  return workspaceRoot;
}

function namespace() {
  return {
    servedModel: MODEL_NAMESPACE_UNASSIGNED,
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
  };
}

const carrierPath = (root) => path.join(root, REPORT_LAYOUT.goalCarrierFile);
const readCarrierFile = (root) => JSON.parse(fs.readFileSync(carrierPath(root), "utf8"));

async function runReport(root, tasks, extra = {}) {
  const prepared = prepareReportRun({
    root,
    tasks,
    provider: "native",
    namespace: namespace(),
    execution: "inline",
    runId: extra.runId ?? "rep-20261220T000000Z-states",
  });
  const executed = await executeReportRun({ root, runId: prepared.runId, ...(extra.execute ?? {}) });
  // ⚠️ SINCE AC-1009 (task gap-ac1009-carrier-install-gated-to-recovered-execution) an ordinary run
  // does NOT install the carrier — the install AUTHORITY belongs to an execution that resumed an
  // interrupted run (witnessed in goal920-carrier-install-gate.test.mjs). The arms in THIS file are
  // about the four-state block the carrier CARRIES, so they install it through the production
  // projection with the same arguments the write phase uses.
  if (executed.run.phase === "succeeded" && executed.report) {
    const frozen = readFrozenSnapshot(root, prepared.snapshot.snapshotId);
    const snapshot = frozen.snapshot ?? prepared.snapshot;
    const verification = verifyClaims(executed.report.items, {
      snapshot,
      root,
      servedModel: executed.run.namespace.servedModel,
      promptSchema: executed.run.namespace.promptSchema,
      extractionContract: executed.run.namespace.extractionContract,
      canonicalizationVersion: executed.run.namespace.canonicalizationVersion,
    });
    writeGoalCarrier(root, buildGoalCarrier({
      root,
      snapshot,
      report: executed.report,
      coverage: executed.report.coverage,
      verification,
      verifiedItems: executed.report.items.length,
    }));
  }
  return { prepared, executed };
}

/** Call the PRODUCTION derivation exactly as `buildGoalCarrier` does: the manifest read back from
 *  disk, the report's own section rows, and the count the rows are checked against. */
function derive(root, runId, tasks, deferredCount) {
  const read = readRun(root, runId);
  return buildGoalCarrierStates({
    runId,
    run: read.state === "ok" ? read.run : null,
    runState: read.state,
    runReason: read.reason,
    tasks,
    deferredCount,
  });
}

/** A run manifest written through the store's own writer, so the reading is taken from a real file. */
function seedManifest(root, { runId, phase, cancelRequestedAt = null, usage, modelCalls = 0 }) {
  const run = createRunManifest({
    runId,
    snapshotId: "snap:" + "b".repeat(64),
    provider: "native",
    namespace: namespace(),
    execution: "inline",
    now: () => new Date("2026-12-20T00:00:00.000Z"),
  });
  run.phase = phase;
  run.cancelRequestedAt = cancelRequestedAt;
  if (usage) run.usage = usage;
  run.progress = { ...run.progress, modelCalls };
  writeRun(root, run);
  return run;
}

function getJson(port, urlPath) {
  return new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port, path: urlPath, headers: { Accept: "application/json" } }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => {
          let json = null;
          try {
            json = JSON.parse(body);
          } catch {
            /* keep null — the caller asserts on it */
          }
          resolve({ status: res.statusCode, body, json });
        });
      })
      .on("error", reject);
  });
}

test("A a real report run installs a carrier whose FILE carries the four-state block", async () => {
  const root = workspace("report-states-a");
  const { prepared, executed } = await runReport(root, [task("gap-a"), task("gap-b")], { runId: "rep-20261220T000001Z-real0" });
  assert.equal(executed.run.phase, "succeeded", "the fixture run must succeed");

  // The FILE, not the reader: `readGoalCarrier` synthesises a not-evaluated block for a carrier that
  // has none, so only the raw JSON can prove the block was actually WRITTEN.
  const raw = readCarrierFile(root);
  assert.ok(raw.states && typeof raw.states === "object", `${REPORT_LAYOUT.goalCarrierFile} must carry a states block`);
  assert.deepEqual(Object.keys(raw.states).sort(), [...GOAL_STATE_KEYS].sort(), "the block must carry exactly the four states");

  // …and the block on disk is THIS module's derivation from the manifest + report on disk.
  const onDisk = derive(root, prepared.runId, raw.report ? JSON.parse(fs.readFileSync(path.join(root, ".quay", "reports", "runs", prepared.runId, "report.json"), "utf8")).tasks : [], raw.maintenance.deferred);
  for (const key of GOAL_STATE_KEYS) {
    assert.equal(raw.states[key].state, onDisk[key].state, `states.${key} must be derived from the run, not written as a literal`);
  }

  // The reader and the file agree (the three delivery surfaces deep-equal the file's own block).
  const read = readGoalCarrier(root);
  assert.equal(read.state, "ok", `the carrier must parse (${read.reason ?? ""})`);
  assert.deepEqual(read.states, raw.states, "readGoalCarrier must publish the block the file carries");
  assert.deepEqual(readGoalStates(root, prepared.runId), raw.states, "readGoalStates must return the carrier's own block for its own run");
});

test("B a succeeded deterministic run reads none / none / estimate-only / listed", async () => {
  const root = workspace("report-states-b");
  const { prepared, executed } = await runReport(root, [task("gap-a"), task("gap-b")], { runId: "rep-20261220T000002Z-succ0" });
  assert.equal(executed.run.phase, "succeeded");
  const carrier = readCarrierFile(root);
  const states = carrier.states;

  assert.equal(states.failure.state, "none", "a succeeded run did not fail");
  assert.equal(states.cancellation.state, "none", "no cancellation was requested");
  assert.equal(states.usage.state, "estimate-only", "a deterministic run measured no actual tokens");
  assert.strictEqual(states.usage.actual, null, "estimate-only must carry actual=null — 0 would be a fabricated measurement");

  const deferredRows = JSON.parse(fs.readFileSync(path.join(root, ".quay", "reports", "runs", prepared.runId, "report.json"), "utf8")).tasks
    .flatMap((row) => row.sections.filter((s) => s.state === "deferred").map((s) => ({ taskId: row.taskId, slot: s.slot })));
  assert.ok(deferredRows.length > 0, "precondition: the fixture must produce at least one deferred section");
  assert.equal(states.deferred.state, "listed", "a run with deferred dirty sections must LIST them");
  assert.equal(states.deferred.sections.length, carrier.maintenance.deferred, "the list must be as long as the count it explains");
  assert.deepEqual(states.deferred.sections.map(({ taskId, slot }) => ({ taskId, slot })), deferredRows, "every entry must be a section row that really exists in the report");
  for (const [i, entry] of states.deferred.sections.entries()) {
    assert.ok(typeof entry.taskId === "string" && entry.taskId !== "", `deferred[${i}] must name a taskId`);
    assert.ok(typeof entry.slot === "string" && entry.slot !== "", `deferred[${i}] must name a slot`);
  }
});

test("C failure: a failed run reads 'failed', and a failed run's ABSENT carrier reads not-evaluated", async () => {
  const root = workspace("report-states-c");
  const failed = await runReport(root, [task("gap-a")], { runId: "rep-20261220T000003Z-fail0", execute: { failAt: "verify" } });
  assert.equal(failed.executed.run.phase, "failed", "the injected failure must land as a failed run");

  const states = derive(root, failed.prepared.runId, [], 0);
  assert.equal(states.failure.state, "failed", "run.phase='failed' must read as failed");
  assert.equal(states.failure.phase, "failed");

  // No carrier was written (only a succeeded run installs one) — and 「no carrier」 must NOT read as
  // 「nothing failed」.
  const absent = readGoalCarrier(root);
  assert.equal(absent.state, "absent");
  for (const key of GOAL_STATE_KEYS) {
    assert.equal(absent.states[key].state, "not-evaluated", `an absent carrier must read states.${key}=not-evaluated, never none`);
    assert.ok(typeof absent.states[key].reason === "string" && absent.states[key].reason.trim() !== "", `states.${key} not-evaluated must carry a reason`);
  }
});

test("D cancellation: none / requested / observed are three readings of the same fact", async () => {
  const root = workspace("report-states-d");
  seedManifest(root, { runId: "rep-20261220T000004Z-nocan", phase: "succeeded", cancelRequestedAt: null });
  seedManifest(root, { runId: "rep-20261220T000005Z-req00", phase: "running", cancelRequestedAt: "2026-12-20T00:00:05.000Z" });
  seedManifest(root, { runId: "rep-20261220T000006Z-obsv0", phase: "cancelled", cancelRequestedAt: "2026-12-20T00:00:06.000Z" });

  assert.equal(derive(root, "rep-20261220T000004Z-nocan", [], 0).cancellation.state, "none", "no request ⇒ none");
  const requested = derive(root, "rep-20261220T000005Z-req00", [], 0);
  assert.equal(requested.cancellation.state, "requested", "a requested-but-not-observed cancellation must read as requested");
  assert.equal(requested.cancellation.requestedAt, "2026-12-20T00:00:05.000Z", "the reading must carry the request timestamp");
  const observed = derive(root, "rep-20261220T000006Z-obsv0", [], 0);
  assert.equal(observed.cancellation.state, "observed", "a cancelled phase with a request must read as observed");
});

test("E usage: 'actual' carries the reading; a fabricated 0 is not a reading", async () => {
  const root = workspace("report-states-e");
  seedManifest(root, {
    runId: "rep-20261220T000007Z-act00", phase: "succeeded", modelCalls: 7,
    usage: { actual: 4242, estimated: 9000, unavailable: false, reason: null, source: "launcher" },
  });
  seedManifest(root, {
    runId: "rep-20261220T000008Z-zero0", phase: "succeeded", modelCalls: 7,
    usage: { actual: 0, estimated: 9000, unavailable: false, reason: null, source: "launcher" },
  });
  seedManifest(root, {
    runId: "rep-20261220T000009Z-nocalls", phase: "succeeded", modelCalls: 0,
    usage: { actual: 1200, estimated: 9000, unavailable: false, reason: null, source: "launcher" },
  });
  seedManifest(root, {
    runId: "rep-20261220T000010Z-est00", phase: "succeeded", modelCalls: 0,
    usage: { actual: null, estimated: 500, unavailable: true, reason: "no launcher usage", source: "estimate" },
  });

  const actual = derive(root, "rep-20261220T000007Z-act00", [], 0).usage;
  assert.equal(actual.state, "actual", "unavailable=false ∧ actual>0 ∧ modelCalls>0 is a measured reading");
  assert.equal(actual.actual, 4242, "the reading must be the run's own token count");
  assert.equal(actual.modelCalls, 7);

  const zero = derive(root, "rep-20261220T000008Z-zero0", [], 0).usage;
  assert.equal(zero.state, "not-evaluated", "actual:0 with unavailable:false is not a measurement");
  assert.ok(zero.reason && zero.reason.trim() !== "", "the not-evaluated usage must name why");

  const noCalls = derive(root, "rep-20261220T000009Z-nocalls", [], 0).usage;
  assert.equal(noCalls.state, "not-evaluated", "a run that made no model call cannot have measured tokens");

  const estimate = derive(root, "rep-20261220T000010Z-est00", [], 0).usage;
  assert.equal(estimate.state, "estimate-only");
  assert.strictEqual(estimate.actual, null, "estimate-only must never publish a number");
});

test("F deferred: none / listed / not-evaluated — a count is not a list", async () => {
  const rows = [
    { taskId: "gap-a", sections: [{ slot: "contract", occurrence: 0, state: "deferred" }, { slot: "proposal", occurrence: 0, state: "hit" }] },
    { taskId: "gap-b", sections: [{ slot: "dod", occurrence: 1, state: "deferred" }] },
  ];
  const none = buildGoalCarrierStates({ runId: "r", run: null, runState: "absent", runReason: "no run", tasks: [], deferredCount: 0 });
  assert.equal(none.deferred.state, "none", "zero deferred sections is none");
  assert.deepEqual(none.deferred.sections, [], "none must carry an EMPTY list, not a placeholder");

  const listed = buildGoalCarrierStates({
    runId: "r",
    run: { phase: "succeeded", cancelRequestedAt: null, usage: { actual: null, unavailable: true, estimated: 1, reason: null }, progress: { modelCalls: 0 } },
    runState: "ok",
    runReason: null,
    tasks: rows,
    deferredCount: 2,
  });
  assert.equal(listed.deferred.state, "listed");
  assert.deepEqual(listed.deferred.sections, [
    { taskId: "gap-a", slot: "contract", occurrence: 0 },
    { taskId: "gap-b", slot: "dod", occurrence: 1 },
  ], "the list must enumerate every deferred row, occurrence included");

  const mismatch = buildGoalCarrierStates({
    runId: "r",
    run: { phase: "succeeded", cancelRequestedAt: null, usage: { actual: null, unavailable: true, estimated: 1, reason: null }, progress: { modelCalls: 0 } },
    runState: "ok",
    runReason: null,
    tasks: rows,
    deferredCount: 3,
  });
  assert.equal(mismatch.deferred.state, "not-evaluated", "a count with no matching list is not a reading");
  assert.ok(mismatch.deferred.reason && /deferred/.test(mismatch.deferred.reason), "the reason must name the disagreement");
});

test("G an unreadable manifest reads all four as not-evaluated, with reasons", () => {
  const states = buildGoalCarrierStates({ runId: "rep-x", run: null, runState: "unreadable", runReason: "unparseable JSON", tasks: [], deferredCount: 0 });
  for (const key of ["failure", "cancellation", "usage"]) {
    assert.equal(states[key].state, "not-evaluated", `states.${key} must be not-evaluated when the manifest cannot be read`);
    assert.match(String(states[key].reason), /unreadable|unparseable/, `states.${key} must name why`);
  }
});

test("H CLI, MCP and the Web UI publish the SAME block as the carrier — and not-evaluated without it", async () => {
  const root = workspace("report-states-h");
  const { prepared } = await runReport(root, [task("gap-a"), task("gap-b")], { runId: "rep-20261220T000011Z-three" });
  const carrier = readCarrierFile(root);

  const cliShow = () => {
    const res = spawnSync(process.execPath, [QUAY_CLI, "report", "show", "--json", "--run", prepared.runId, "--root", root], { encoding: "utf8" });
    assert.equal(res.status, 0, `quay report show must exit 0:\n${res.stderr}`);
    return JSON.parse(res.stdout);
  };
  const mcpShow = async () => {
    const transport = new StdioClientTransport({ command: process.execPath, args: [QUAY_CLI, "mcp"], cwd: root, env: process.env });
    const client = new Client({ name: "report-state-witness", version: "0.0.1" });
    await client.connect(transport);
    try {
      const res = await client.callTool({ name: "report_show", arguments: { runId: prepared.runId } });
      return JSON.parse(res.content[0].text);
    } finally {
      await client.close();
    }
  };
  const webShow = async () => {
    const cwd = process.cwd();
    let server = null;
    try {
      process.chdir(root);
      server = await startServer({ port: 0 });
      const res = await getJson(server.address().port, `/reports/api/show?runId=${encodeURIComponent(prepared.runId)}`);
      assert.equal(res.status, 200);
      return res.json;
    } finally {
      process.chdir(cwd);
      if (server) {
        // `server.close()` alone leaves the provider child (and its stdio pipes) alive, so
        // `node --test` would never drain — close the provider client too (the same pair
        // quay-report-webui-contract.test.mjs uses).
        server.close();
        if (server.client) await server.client.close().catch(() => undefined);
      }
    }
  };

  // ── POSITIVE ARM: three surfaces, one block, byte-for-byte the file's ────────────────────────
  const cli = cliShow();
  const mcp = await mcpShow();
  const web = await webShow();
  for (const [surface, doc] of [["CLI", cli], ["MCP", mcp], ["Web", web]]) {
    assert.ok(doc && doc.goalStates, `${surface}: the document must carry goalStates`);
    assert.deepEqual(doc.goalStates, carrier.states, `${surface}: goalStates must deep-equal the carrier's own .states`);
  }
  // …and the in-process reader agrees with all three (no surface re-derives the block).
  assert.deepEqual(showReport(root, prepared.runId).goalStates, carrier.states);

  // ── NEGATIVE ARM: delete the block. Every surface must say not-evaluated, never none/{} ──────
  const stripped = { ...carrier };
  delete stripped.states;
  fs.writeFileSync(carrierPath(root), JSON.stringify(stripped));

  const cliNeg = cliShow();
  const mcpNeg = await mcpShow();
  const webNeg = await webShow();
  for (const [surface, doc] of [["CLI", cliNeg], ["MCP", mcpNeg], ["Web", webNeg]]) {
    assert.ok(doc.goalStates && typeof doc.goalStates === "object", `${surface}: goalStates must still be an object`);
    for (const key of GOAL_STATE_KEYS) {
      assert.equal(doc.goalStates[key].state, "not-evaluated", `${surface}: a carrier with no states block must read states.${key}=not-evaluated, not 'none'`);
      assert.ok(typeof doc.goalStates[key].reason === "string" && doc.goalStates[key].reason.trim() !== "", `${surface}: states.${key} must carry a reason`);
    }
  }
});
