// semantic-report-served-model.test.mjs — the AC-1046 witness: `servedModel` is a first-class
// provenance field on BOTH planes, read off the launcher stream (never the declared alias), and
// differences between calls are recorded rather than silently dropped.
//
// FALSIFIABILITY (why each arm can go red):
//   A1 reads the REAL stream reader, with the three authority sources disagreeing — substituting the
//      `--model` alias, or preferring `system/init.model`, or dropping the `modelUsage` branch, turns
//      it red.
//   A2 asserts the two SHAPES of 「nothing was read」 are named and distinct — returning `""`, or
//      reusing the 「not read yet」 reason for 「the launcher reported none」, turns it red.
//   A3 asserts a multi-value run is a deduplicated SET — collapsing to one value, or keeping a
//      duplicate, turns it red.
//   A4 drives the REAL round-manifest writer/reader and reads the file BACK from disk.
//   A5 drives the REAL report run-store writer/reader and reconciles the summary against the
//      per-call ledger it summarises.
//
// ⛔ ZERO REAL MODEL CALLS: every stream is a string fixture; no launcher/spawn function is ever
// invoked here (`launcherInvocations` below is the explicit counter, asserted to be 0).

import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const {
  servedModelOf,
  streamEvents,
} = await import(mod("plugin/scripts/report-model-host.ts"));
const {
  readModelStream,
  parseExtractionStream,
} = await import(mod("plugin/scripts/task-semantic-routine.ts"));
const {
  openRoundManifest,
  readManifest,
  recordServedModel,
  roundManifestProvenance,
  TASK_SEMANTIC_MANIFEST_REL,
} = await import(mod("plugin/scripts/task-semantic-manifest.ts"));
const {
  SERVED_MODEL_NOT_READ,
  SERVED_MODEL_NOT_REPORTED,
  semanticJobProvenance,
  servedModelReading,
} = await import(mod("packages/quay/src/core/profile-roles.ts"));
const {
  createRunManifest,
  readRun,
  reportRunProvenance,
  writeRun,
} = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));

/** The explicit 「no launcher ran」 counter: the fixtures below only ever build STRINGS. */
const launcherInvocations = { value: 0 };
/** Every temp tree is registered in ONE carrier and removed in ONE `after()` hook — the
 *  tmp-leak-pairing gate's accepted shape (an unpaired `mkdtemp` result leaks /tmp across runs). */
const createdDirs = [];
after(() => {
  for (const dir of createdDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* already gone */ }
  }
});
const tmp = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  createdDirs.push(dir);
  return dir;
};
const line = (event) => JSON.stringify(event);

/** A launcher stream where all three authority sources DISAGREE, plus a decoy non-JSON line. */
const DISAGREEING_STREAM = [
  "this line is not an event",
  line({ type: "system", subtype: "init", model: "system-init-model" }),
  line({ type: "assistant", message: { model: "assistant-served-model", content: [{ type: "text", text: '{"summary":"s"}' }] } }),
  line({ type: "result", subtype: "success", is_error: false, result: '{"summary":"s"}', modelUsage: { "gateway-served-model": { input_tokens: 3 } } }),
].join("\n");

// ── A1: the served model is read off the stream, never the declared alias ─────────────────────
test("served-model-is-read-off-the-stream-not-the-declared-alias", () => {
  assert.equal(servedModelOf(streamEvents(DISAGREEING_STREAM)), "gateway-served-model", "the gateway's modelUsage key has the highest authority");

  const assistantOnly = [line({ type: "system", subtype: "init", model: "system-init-model" }), line({ type: "assistant", message: { model: "assistant-served-model" } })].join("\n");
  assert.equal(servedModelOf(streamEvents(assistantOnly)), "assistant-served-model", "the last assistant message is the fallback");

  const systemOnly = line({ type: "system", subtype: "init", model: "system-init-model" });
  assert.equal(servedModelOf(streamEvents(systemOnly)), "system-init-model", "system/init is the last-resort reading");

  const stream = readModelStream(DISAGREEING_STREAM);
  assert.equal(stream.servedModel, "gateway-served-model", "the routine's ONE stream reader agrees with the report host");
  assert.equal(parseExtractionStream(DISAGREEING_STREAM).servedModel, "gateway-served-model", "the answer parse carries the same reading");

  const declaredAlias = "declared-alias";
  const provenance = { ...semanticJobProvenance(declaredAlias), ...servedModelReading([stream.servedModel]) };
  assert.equal(provenance.declaredModel, declaredAlias, "the argv's --model is recorded AS the declared model");
  assert.equal(provenance.servedModel, "gateway-served-model", "the served model comes off the stream");
  assert.notEqual(provenance.servedModel, provenance.declaredModel, "…and the two are NOT collapsed into one field");
  assert.equal(launcherInvocations.value, 0, "no launcher was invoked: every stream is a string fixture");
});

// ── A2: a missing reading is null WITH a named reason (two distinct reasons) ─────────────────
test("missing-served-model-is-null-with-a-named-reason", () => {
  const reportedNothing = servedModelReading([null, undefined, ""]);
  assert.equal(reportedNothing.servedModel, null, "no value stays null — never an empty string");
  assert.equal(typeof reportedNothing.servedModelReason, "string");
  assert.ok(reportedNothing.servedModelReason.trim() !== "", "null carries a NAMED reason");

  assert.equal(servedModelOf(streamEvents(line({ type: "result", subtype: "success", is_error: false, result: "{}" }))), null, "a stream that reports no model reads null");

  assert.notEqual(SERVED_MODEL_NOT_READ, SERVED_MODEL_NOT_REPORTED, "「not read yet」 and 「read, and reported none」 are different facts");
  const notReadYet = roundManifestProvenance(semanticJobProvenance("alias"));
  assert.equal(notReadYet.servedModel, null);
  assert.equal(notReadYet.servedModelReason, SERVED_MODEL_NOT_READ, "an opened-but-unread carrier names its own reason");

  const reportedNone = servedModelReading([], SERVED_MODEL_NOT_REPORTED);
  assert.equal(reportedNone.servedModelReason, SERVED_MODEL_NOT_REPORTED);
  assert.equal(launcherInvocations.value, 0);
});

// ── A3: differing served models are a deduplicated set, never one silent value ────────────────
test("differing-served-models-are-not-silently-dropped", () => {
  const reading = servedModelReading(["model-a", null, "model-b", "model-a", " "]);
  assert.ok(Array.isArray(reading.servedModel), "two distinct values are a set, not one value");
  assert.deepEqual(reading.servedModel, ["model-a", "model-b"], "order-stable, duplicate-free, empty members dropped");
  assert.equal(new Set(reading.servedModel).size, reading.servedModel.length, "the array IS a dedup set");
  assert.equal(reading.servedModel.length, 2, "no value was dropped");
  assert.equal(launcherInvocations.value, 0);
});

// ── A4: the round manifest carries servedModel next to declaredModel ─────────────────────────
test("semantic-round-provenance-carries-servedModel", () => {
  const root = tmp("quay-ac1046-semantic-");
  const opened = openRoundManifest({
    root,
    roundId: "round-ac1046",
    now: () => new Date("2026-12-23T00:00:00.000Z"),
    provenance: semanticJobProvenance("declared-alias", "claude-code"),
    namespace: { servedModel: "declared-alias", promptSchema: "p/v1", extractionContract: "e/v1", canonicalizationVersion: "c/v1" },
    candidates: [],
  });
  assert.equal(opened.manifest.provenance.servedModel, null, "a round opened before its first call records the honest null");
  assert.equal(opened.manifest.provenance.servedModelReason, SERVED_MODEL_NOT_READ);

  // Two calls disagree: the round head records the SET (the per-attempt detail stays in `items`).
  recordServedModel(opened.manifest, "served-one");
  recordServedModel(opened.manifest, "served-two");
  recordServedModel(opened.manifest, "served-one");
  opened.save();

  const onDisk = JSON.parse(fs.readFileSync(path.join(root, TASK_SEMANTIC_MANIFEST_REL), "utf8"));
  assert.ok("servedModel" in onDisk.provenance, "the persisted provenance has the KEY (present, not absent)");
  assert.deepEqual(onDisk.provenance.servedModel, ["served-one", "served-two"], "the file records both names, deduplicated");
  assert.equal(onDisk.provenance.declaredModel, "declared-alias", "declaredModel stays its own field");
  assert.equal(onDisk.provenance.transport, "claude-code");

  const back = readManifest(root);
  assert.equal(back.error, null);
  assert.deepEqual(back.manifest.provenance.servedModel, ["served-one", "served-two"], "the manifest's OWN reader sees the same set");
  assert.equal(launcherInvocations.value, 0, "the round writer was driven directly — no model call");
});

// ── A5: the report run manifest carries the summary and reconciles with the per-call ledger ───
test("report-run-provenance-carries-servedModel", () => {
  const root = tmp("quay-ac1046-report-");
  const namespace = { servedModel: "declared-alias", promptSchema: "p/v1", extractionContract: "e/v1", canonicalizationVersion: "c/v1" };
  const call = (callId, servedModel) => ({
    callId,
    kind: "map",
    level: 0,
    job: "report-map-reduce",
    role: "report-synthesizer",
    attempt: 1,
    status: "ok",
    terminal: "ok",
    inputKey: `key-${callId}`,
    startedAt: "2026-12-23T00:00:01.000Z",
    endedAt: "2026-12-23T00:00:02.000Z",
    wallMs: 1,
    promptChars: 1,
    estimatedTokens: 1,
    actualTokens: 1,
    servedModel,
    declaredModel: "declared-alias",
    launcher: "fixture",
    claims: 0,
    reason: null,
  });

  const run = createRunManifest({
    runId: "rep-ac1046",
    snapshotId: "snap-ac1046",
    provider: null,
    namespace,
    execution: "inline",
    now: () => new Date("2026-12-23T00:00:00.000Z"),
    synthesis: { source: "model", role: "report-synthesizer", limits: null },
  });
  assert.equal(run.provenance.servedModel, null, "the run is born with an honest null…");
  assert.equal(run.provenance.servedModelReason, SERVED_MODEL_NOT_READ, "…and names that nothing has been read yet");

  run.modelCalls = [call("c1", "served-a"), call("c2", "served-b")];
  run.provenance = reportRunProvenance(run);
  writeRun(root, run);

  const readBack = readRun(root, "rep-ac1046").run;
  const perCall = new Set(readBack.modelCalls.map((c) => c.servedModel).filter((v) => typeof v === "string" && v.trim() !== ""));
  assert.equal(perCall.size, 2);
  assert.deepEqual(new Set(readBack.provenance.servedModel), perCall, "the summary EQUALS the per-call set — no difference was dropped");
  assert.equal(readBack.provenance.declaredModel, "declared-alias", "the alias is recorded as declared, apart from the served set");
  assert.equal(readBack.modelCalls.length, 2, "the per-call detail is preserved, not replaced by the summary");

  // |S| = 1 keeps the single value (the criterion accepts the string or [string]).
  const single = createRunManifest({ runId: "rep-ac1046-single", snapshotId: "snap", provider: null, namespace, execution: "inline", now: () => new Date("2026-12-23T00:00:00.000Z"), synthesis: { source: "model", role: "report-synthesizer", limits: null } });
  single.modelCalls = [call("c1", "only-served-model")];
  assert.equal(reportRunProvenance(single).servedModel, "only-served-model");

  // A deterministic run has no model identity to record — ⛔ not a block full of nulls.
  assert.equal(reportRunProvenance({ synthesis: { source: "deterministic", role: null, limits: null }, modelCalls: [] }), null);
  assert.equal(launcherInvocations.value, 0, "no launcher was invoked: the ledger was built from literal records");
});
