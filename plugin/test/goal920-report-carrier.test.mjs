// @test-group engine
// goal920-report-carrier.test.mjs — the GOAL-920 PRODUCTION carrier AC-989 reads
// (task gap-meta-report-layout).
//
// THE GAP THIS FILE CLOSES: AC-989's criterion reads `.quay/report-goal-920.json`, and before this
// change NOTHING in the repo wrote that path (grep found it only in the goal record and one task
// body) while the report service wrote `.quay/reports/…` — so the criterion exited 3
// (not-evaluated) every round no matter what landed. The carrier is now a projection of a real
// report run's own readings, written by the SAME write phase that publishes the report.
//
// ⚠️ SINCE AC-1009 (task gap-ac1009-carrier-install-gated-to-recovered-execution) that write phase
// installs it ONLY for a run that resumed an interrupted one — the install AUTHORITY is a reading of
// the persisted manifest, and `goal920-carrier-install-gate.test.mjs` witnesses it. The arms below
// are about the carrier's CONTENT, so they install it through the service's exported projection
// primitives (`buildGoalCarrier` + `writeGoalCarrier`) with the same arguments the write phase uses;
// ⛔ no arm here is evidence that an ordinary run installs the carrier.
//
// THE ARMS (each names the claim it settles):
//   A  PRODUCTION WRITE + CRITERION PASS — a real report run over a two-task workspace projects
//      `.quay/report-goal-920.json` (via the service's own primitives, see the AC-1009 note above);
//      its `report.snapshotHash` IS the frozen snapshot's id (verified
//      against the snapshot file on disk), and the AC-989 criterion EXTRACTED FROM THE GOAL RECORD
//      (not retyped here) exits 0 in that workspace.
//   B  EMPTY WORKSPACE ⇒ NOT-EVALUATED — with no report run there is no carrier, and the same
//      criterion exits 3 (not evaluated), never 0. 「no reading yet」 is not 「pass」.
//   C  DERIVED, NOT HARDCODED — a report run over an EMPTY task store does install a carrier, but
//      its `fullHistory`/`citationsValidated` readings are FALSE and the criterion exits 1. So the
//      booleans in arm A are measured from the run, not written as literals.
//   D  THE CRITERION CAN FAIL — mutating one reading in the installed carrier (dirty-section count,
//      snapshot hash) reds the criterion. Arm A's pass is therefore not vacuous.
//   E  ONLY A SUCCEEDED RUN WRITES IT — a run that fails at `verify` leaves the carrier absent and
//      never overwrites a previous one.
//   F  DELIVERY IS PINNED TO REALITY — each surface declared in `REPORT_DELIVERY_SURFACES` really
//      calls the shared readers (comment-masked source, position not keyword), all three readers
//      resolve the SAME reportId from the same workspace, and the predicate is falsifiable (a
//      module that does not call them fails it).
//
// Run: scripts/test.sh plugin/test/goal920-report-carrier.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse as parseYaml } from "yaml";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";
import { stripComments } from "../scripts/source-text-lib.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const { MODEL_NAMESPACE_UNASSIGNED } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const { readFrozenSnapshot, REPORT_LAYOUT } = await import(mod("packages/quay/src/report/report-snapshot.ts"));
const { prepareReportRun, executeReportRun } = await import(mod("packages/quay/src/report/report-service.ts"));
const { showReport, latestReport, validateReport } = await import(mod("packages/quay/src/report/report-readings.ts"));
const { MODEL_SYNTHESIS, replayExecuteOptions } = await import("./helpers/report-model-replay.mjs");
const {
  readGoalCarrier,
  isGoalCarrierDocument,
  buildGoalCarrier,
  writeGoalCarrier,
  stampGoalCarrierProducerStale,
  GOAL_CARRIER_PRODUCER_REL,
  REPORT_DELIVERY_SURFACES,
  REPORT_GOAL_CARRIER_GOAL,
} = await import(mod("packages/quay/src/report/report-goal-carrier.ts"));
const { verifyClaims } = await import(mod("packages/quay/src/report/report-map-reduce.ts"));

const AC989_REL = "goals/AC-989-quay-task-extraction-and-full-history-report-production-carr.md";

/** The AC-989 criterion, READ FROM THE GOAL RECORD — never retyped (a second copy would drift and
 *  this test would then pass against a command the driver never runs). */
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

/** Run the criterion the way the goal store does: a SHELL command in the given cwd. */
function runCriterion(cwd) {
  const res = spawnSync(ac989Criterion(), { cwd, shell: true, encoding: "utf8", timeout: 120000 });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;
const bodyOf = (sections) => sections.map(([heading, text]) => `## ${heading}\n${text}\n`).join("\n");
const CONTRACT_BODY = bodyOf([
  ["Contract", long("contract")],
  ["Acceptance Criteria", `- [ ] ${long("ac")}`],
  ["Definition of Done", long("dod")],
]);
const FINDING_BODY = bodyOf([
  ["Finding", long("finding")],
  ["AC", `- [ ] ${long("finding ac")}`],
  ["DoD", long("finding dod")],
]);

function task(id, body) {
  return { id, title: `task ${id}`, status: "ready", labels: ["gap"], depends_on: [], body };
}

function namespace() {
  return {
    servedModel: MODEL_NAMESPACE_UNASSIGNED,
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
  };
}

function workspace(tag) {
  const root = makeTmpDir(`${tag}-ws-`);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  return root;
}

/** A workspace whose PRODUCER SOURCE exists at the bound relative path. `git hash-object` needs the
 *  FILE, not a repository: it answers outside a repo and fails (128) only when the path is missing —
 *  so this fixture is exactly 「the producer on disk」, with no fabricated sha. */
function producerWorkspace(tag, content = "// fixture producer v1\n") {
  const root = workspace(tag);
  fs.mkdirSync(path.dirname(path.join(root, GOAL_CARRIER_PRODUCER_REL)), { recursive: true });
  fs.writeFileSync(path.join(root, GOAL_CARRIER_PRODUCER_REL), content, "utf8");
  return root;
}

/** The workspace's producer identity, read the way the service reads it. */
function onDiskProducerSha(root) {
  const res = spawnSync("git", ["-C", root, "hash-object", GOAL_CARRIER_PRODUCER_REL], { encoding: "utf8" });
  assert.equal(res.status, 0, `git hash-object must answer for the fixture producer: ${res.stderr ?? ""}`);
  return res.stdout.trim();
}

/** Project a finished run onto the GOAL-920 carrier through the SERVICE'S EXPORTED PRIMITIVES —
 *  exactly the arguments its write phase uses — because SINCE AC-1009 an ordinary run does NOT
 *  install the carrier: the install AUTHORITY belongs to an execution that resumed an interrupted
 *  run (task gap-ac1009-carrier-install-gated-to-recovered-execution, witnessed arm-by-arm in
 *  `goal920-carrier-install-gate.test.mjs`). The arms in THIS file are about the carrier's CONTENT
 *  (AC-989's readings, AC-1004's pointer decoupling, AC-1012's producer binding), so they must be
 *  able to install one without pretending to be a recovered execution. */
function installCarrier(root, prepared, executed, refreshIntervalMinutes = null) {
  assert.ok(executed.report, "installCarrier needs a succeeded run's report");
  // The frozen snapshot is read BACK FROM DISK, exactly as the write phase does: frozen snapshots
  // are immutable and keyed by id, so a second `prepareReportRun` over the SAME tasks yields the
  // same id while its in-memory copy carries a NEWER `frozenAt` than the file the run read.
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
    refreshIntervalMinutes,
  });
  writeGoalCarrier(root, carrier);
  return carrier;
}

async function runReport(root, tasks, extra = {}) {
  const prepared = prepareReportRun({
    root,
    tasks,
    provider: "native",
    namespace: namespace(),
    execution: "inline",
    runId: extra.runId ?? "rep-20261217T000000Z-goal92",
    ...(extra.synthesis ? { synthesis: extra.synthesis } : {}),
  });
  const executed = await executeReportRun({ root, runId: prepared.runId, ...(extra.execute ?? {}) });
  // A succeeded run's readings are what the carrier projects; the install itself is done by the
  // primitive above (see its comment — AC-1009 moved the AUTHORITY, not the projection).
  if (executed.run.phase === "succeeded" && executed.report) {
    installCarrier(root, prepared, executed, extra.refreshIntervalMinutes ?? null);
  }
  return { prepared, executed };
}

const carrierPath = (root) => path.join(root, REPORT_LAYOUT.goalCarrierFile);

test("A a real report run installs the carrier, and AC-989's own criterion passes on it", async () => {
  const root = workspace("goal920-carrier-a");
  const tasks = [task("gap-a", CONTRACT_BODY), task("gap-b", FINDING_BODY)];
  const { prepared, executed } = await runReport(root, tasks);
  assert.equal(executed.run.phase, "succeeded", "the fixture report run must succeed");
  assert.ok(executed.report, "a succeeded run must carry its report");

  assert.ok(fs.existsSync(carrierPath(root)), `${REPORT_LAYOUT.goalCarrierFile} must exist after a succeeded run`);
  const read = readGoalCarrier(root);
  assert.equal(read.state, "ok", `carrier must parse (${read.reason ?? ""})`);
  const carrier = read.carrier;

  assert.equal(carrier.goal, REPORT_GOAL_CARRIER_GOAL);
  assert.equal(carrier.runId, prepared.runId);
  assert.equal(carrier.reportId, executed.report.reportId);
  assert.equal(carrier.evaluated, true, `every reading must hold: ${carrier.reason ?? ""}`);

  // snapshotHash is the FROZEN SNAPSHOT's id, and that file is still on disk and intact.
  assert.equal(carrier.report.snapshotHash, prepared.snapshot.snapshotId, "snapshotHash must BE the frozen snapshot id, not a fresh hash");
  assert.equal(carrier.report.snapshotRead, "ok");
  const frozen = readFrozenSnapshot(root, carrier.report.snapshotHash);
  assert.equal(frozen.state, "ok", "the hash the carrier publishes must resolve to a readable frozen snapshot");
  assert.equal(frozen.snapshot.snapshotId, carrier.report.snapshotHash);

  // The maintenance/report/delivery booleans AC-989 requires.
  assert.equal(carrier.maintenance.allTasks, true);
  assert.equal(carrier.maintenance.tasksScanned, tasks.length);
  assert.equal(carrier.maintenance.tasksMalformed, 0);
  assert.equal(carrier.maintenance.incrementalDirtySections, true);
  assert.ok(carrier.maintenance.sections > 0, "a two-task contract fixture must yield canonical sections");
  assert.equal(carrier.report.fullHistory, true);
  assert.equal(carrier.report.citationsValidated, true);
  assert.ok(carrier.report.citationsChecked > 0);
  assert.equal(carrier.report.citationsInvalid, 0);
  assert.equal(carrier.delivery.cli, true);
  assert.equal(carrier.delivery.mcp, true);
  assert.equal(carrier.delivery.webUi, true);
  assert.equal(carrier.delivery.reportReadable, true);
  // ── TWO READINGS, NOT ONE (AC-1004 decoupling) ─────────────────────────────────────────────
  // This fixture is a DETERMINISTIC run: it installs the carrier (the three surfaces resolve it by
  // runId) but it does NOT hold the formal pointer — since the promotion gate only a report with
  // real map/reduce calls may move `latest`. Folding that back into `delivery.{cli,mcp,webUi}`
  // would make the standing refresh routine read `failed` for doing exactly the right thing.
  assert.equal(carrier.delivery.latestPointer, false, "a deterministic run writes the carrier but does not hold the formal pointer");
  assert.equal(carrier.evaluated, true, "…and that is NOT a failed carrier: AC-989's delivery claim is 「three surfaces read the same carrier」");

  // The criterion itself, read from the goal record, run as a shell command in this workspace.
  const verdict = runCriterion(root);
  assert.equal(verdict.status, 0, `AC-989 must evaluate in a workspace with the carrier:\n${verdict.stderr}\n${verdict.stdout}`);
  const printed = JSON.parse(verdict.stdout.trim().split("\n").pop());
  assert.equal(printed.goal, REPORT_GOAL_CARRIER_GOAL);
  assert.equal(printed.report.snapshotHash, prepared.snapshot.snapshotId);

  // ── the POSITIVE arm for `latestPointer`: a MODEL run's carrier reads true ──────────────────
  // Without this, `latestPointer:false` above would be a reading that cannot fail (硬规则 4).
  const model = await runReport(root, tasks, {
    runId: "rep-20261217T000100Z-model0",
    synthesis: MODEL_SYNTHESIS,
    execute: replayExecuteOptions(),
  });
  assert.equal(model.executed.run.phase, "succeeded", `the model run must succeed: ${model.executed.error ?? ""}`);
  assert.equal(model.executed.run.latestPromotion?.moved, true, `the model run holds the pointer: ${JSON.stringify(model.executed.run.latestPromotion?.reasons)}`);
  const modelCarrier = readGoalCarrier(root).carrier;
  assert.equal(modelCarrier.runId, model.prepared.runId, "the carrier was re-projected from the model run");
  assert.equal(modelCarrier.delivery.latestPointer, true, "a model run's carrier reads latestPointer:true");
  assert.equal(modelCarrier.delivery.cli && modelCarrier.delivery.mcp && modelCarrier.delivery.webUi, true, "and all three surfaces still resolve it");
  assert.equal(modelCarrier.evaluated, true, `the model carrier is fully evaluated: ${modelCarrier.reason ?? ""}`);
});

test("B a workspace with no report run reads NOT-EVALUATED (exit 3), never pass", () => {
  const root = workspace("goal920-carrier-b");
  assert.equal(readGoalCarrier(root).state, "absent");
  assert.ok(!fs.existsSync(carrierPath(root)));

  const verdict = runCriterion(root);
  assert.equal(verdict.status, 3, `no carrier must be exit 3 (not-evaluated), got ${verdict.status}:\n${verdict.stderr}`);
  assert.match(verdict.stderr, /report carrier unavailable/);
});

test("C the booleans are DERIVED: a report run over an empty store writes a failing carrier", async () => {
  const root = workspace("goal920-carrier-c");
  const { executed } = await runReport(root, [], { runId: "rep-20261217T000001Z-empty0" });
  assert.equal(executed.run.phase, "succeeded", "an empty store is still a legal (empty) report run");

  const read = readGoalCarrier(root);
  assert.equal(read.state, "ok", "the run still installs a carrier — the absence of data is stated, not hidden");
  const carrier = read.carrier;
  assert.equal(carrier.report.fullHistory, false, "an empty store has no full history to report");
  assert.equal(carrier.maintenance.incrementalDirtySections, false, "zero sections cannot read as incremental maintenance");
  assert.equal(carrier.report.citationsValidated, false, "zero checked citations is not 「validated」");
  assert.equal(carrier.evaluated, false);
  assert.match(String(carrier.reason), /not evaluated:/, "a false reading is NAMED, not a bare boolean");

  const verdict = runCriterion(root);
  assert.equal(verdict.status, 1, `a carrier with false readings must FAIL the criterion (exit 1), got ${verdict.status}`);
  assert.notEqual(verdict.status, 0, "an empty store must never read as a pass");
});

test("D the criterion can fail: mutating a carrier reading reds it", async () => {
  const root = workspace("goal920-carrier-d");
  await runReport(root, [task("gap-a", CONTRACT_BODY)], { runId: "rep-20261217T000002Z-mutate" });
  assert.equal(runCriterion(root).status, 0, "baseline: the pristine carrier passes");

  const pristine = JSON.parse(fs.readFileSync(carrierPath(root), "utf8"));

  const noIncremental = { ...pristine, maintenance: { ...pristine.maintenance, incrementalDirtySections: false } };
  fs.writeFileSync(carrierPath(root), JSON.stringify(noIncremental));
  assert.equal(runCriterion(root).status, 1, "a carrier that stops claiming incremental dirty maintenance must red");

  const noCitations = { ...pristine, report: { ...pristine.report, citationsValidated: false } };
  fs.writeFileSync(carrierPath(root), JSON.stringify(noCitations));
  assert.equal(runCriterion(root).status, 1, "a carrier that stops claiming citation validation must red");

  const noDelivery = { ...pristine, delivery: { ...pristine.delivery, webUi: false } };
  fs.writeFileSync(carrierPath(root), JSON.stringify(noDelivery));
  assert.equal(runCriterion(root).status, 1, "a carrier that stops claiming the Web UI surface must red");

  fs.writeFileSync(carrierPath(root), JSON.stringify(pristine));
  assert.equal(runCriterion(root).status, 0, "restoring the pristine carrier restores the pass");
});

test("E only a SUCCEEDED run writes the carrier (a failed run neither creates nor overwrites it)", async () => {
  const root = workspace("goal920-carrier-e");
  assert.ok(!fs.existsSync(carrierPath(root)));

  const failed = await runReport(root, [task("gap-a", CONTRACT_BODY)], {
    runId: "rep-20261217T000003Z-fail00",
    execute: { failAt: "verify" },
  });
  assert.equal(failed.executed.run.phase, "failed", "the injected failure must land as a failed run");
  assert.ok(!fs.existsSync(carrierPath(root)), "a failed run must not install a carrier");

  // A later success installs it; a later failure must not overwrite that success.
  await runReport(root, [task("gap-a", CONTRACT_BODY)], { runId: "rep-20261217T000004Z-succ00" });
  const good = fs.readFileSync(carrierPath(root), "utf8");
  assert.equal(readGoalCarrier(root).state, "ok");

  await runReport(root, [task("gap-b", FINDING_BODY)], {
    runId: "rep-20261217T000005Z-fail01",
    execute: { failAt: "map" },
  });
  assert.equal(fs.readFileSync(carrierPath(root), "utf8"), good, "a failed run must not overwrite the last succeeded carrier");
});

test("F delivery is pinned to reality: each declared surface calls the shared readers, and they agree", async () => {
  /** Position, not keyword (硬规则 2): comments are masked before the call-site check, so a comment
   *  that merely MENTIONS `showReport(` cannot keep a broken surface declared. */
  const callsReader = (moduleRel, reader) => {
    let src;
    try {
      src = fs.readFileSync(path.join(REPO_ROOT, moduleRel), "utf8");
    } catch {
      return false;
    }
    const masked = stripComments(src);
    return new RegExp(`\\b${reader}\\s*\\(`).test(masked);
  };

  assert.deepEqual(Object.keys(REPORT_DELIVERY_SURFACES).sort(), ["cli", "mcp", "webUi"]);
  for (const [surface, entry] of Object.entries(REPORT_DELIVERY_SURFACES)) {
    assert.ok(fs.existsSync(path.join(REPO_ROOT, entry.module)), `${surface}: declared module ${entry.module} must exist`);
    assert.ok(entry.readers.length > 0, `${surface}: a surface with no declared reader proves nothing`);
    for (const reader of entry.readers) {
      assert.ok(callsReader(entry.module, reader), `${surface}: ${entry.module} must CALL ${reader}( (a comment does not count)`);
    }
  }

  // The predicate is falsifiable: a module that does not call the reader must fail it (otherwise
  // the loop above would pass vacuously).
  assert.equal(callsReader("packages/quay/src/report/report-run-store.ts", "showReport"), false, "negative control: report-run-store.ts does not call showReport(");
  assert.equal(callsReader("packages/quay/src/report/does-not-exist.ts", "showReport"), false, "negative control: an absent module fails");

  // All three surfaces read through the same three readers; they must resolve the SAME reportId.
  // The fixture run is a MODEL run (production adapter, replayed host): `latestReport` resolves the
  // FORMAL pointer, and since AC-1004 only an eligible (model) report holds it.
  const root = workspace("goal920-carrier-f");
  const tasks = [task("gap-a", CONTRACT_BODY)];
  const { prepared, executed } = await runReport(root, tasks, {
    runId: "rep-20261217T000006Z-same00",
    synthesis: MODEL_SYNTHESIS,
    execute: replayExecuteOptions(),
  });
  assert.equal(executed.run.latestPromotion?.moved, true, `the fixture run must hold the pointer: ${JSON.stringify(executed.run.latestPromotion?.reasons)}`);
  const reportId = executed.report.reportId;
  assert.equal(showReport(root, prepared.runId).state, "ok");
  assert.equal(showReport(root, prepared.runId).report.reportId, reportId);
  assert.equal(latestReport(root, tasks).summary.reportId, reportId, "report latest (CLI + Web UI) must resolve the same report id");
  const validated = validateReport(root, { runId: prepared.runId, currentTasks: tasks });
  assert.equal(validated.evaluated, true, `validate must evaluate the same carrier (${validated.reason ?? ""})`);
  assert.equal(validated.present, true);
  assert.equal(validated.intact, true);

  // And the carrier says which carrier that is.
  const carrier = readGoalCarrier(root).carrier;
  assert.equal(carrier.delivery.carrier, path.posix.join(".quay/reports/runs", prepared.runId, "report.json"));
  assert.equal(carrier.delivery.readPath, "report-readings.showReport", "the delivery readPath names the module the readers now live in");
});

// ── AC-1012: the carrier is BOUND to the source that writes it ────────────────────────────────
test("carrier-binds-the-producer-source-identity", async () => {
  const root = producerWorkspace("goal920-carrier-producer");
  const tasks = [task("gap-a", CONTRACT_BODY)];
  await runReport(root, tasks, { runId: "rep-20261220T000001Z-producer" });

  const first = readGoalCarrier(root).carrier;
  assert.ok(first.producerBinding && typeof first.producerBinding === "object", "every carrier carries the binding block");
  assert.equal(first.producerBinding.producerPath, GOAL_CARRIER_PRODUCER_REL, "the binding names the producer by its repo-relative path");
  assert.equal(first.producerBinding.producerSha, onDiskProducerSha(root), "producerSha is the on-disk blob id, read at write time");
  assert.equal(first.producerBinding.reason, null, "a readable identity is bound, so there is no reason token");
  assert.equal(typeof first.producerBinding.rule, "string");
  assert.ok(first.producerBinding.rule.trim() !== "", "the binding states its own rule");

  // NOT A CONSTANT: different producer bytes ⇒ a different sha (⛔ no 40-hex literal is asserted).
  fs.writeFileSync(path.join(root, GOAL_CARRIER_PRODUCER_REL), "// fixture producer v2 — different bytes\n", "utf8");
  await runReport(root, tasks, { runId: "rep-20261220T000002Z-producer" });
  const second = readGoalCarrier(root).carrier;
  assert.equal(second.producerBinding.producerSha, onDiskProducerSha(root));
  assert.notEqual(second.producerBinding.producerSha, first.producerBinding.producerSha, "the sha must follow the source, not a constant");
});

test("unreadable-producer-identity-is-named-not-omitted", async () => {
  // ⛔ No producer source in this workspace ⇒ `git hash-object` cannot read it.
  const root = workspace("goal920-carrier-unreadable");
  await runReport(root, [task("gap-a", CONTRACT_BODY)], { runId: "rep-20261220T000003Z-nosrc" });

  const read = readGoalCarrier(root);
  assert.equal(read.state, "ok");
  const carrier = read.carrier;
  assert.ok(Object.prototype.hasOwnProperty.call(carrier, "producerBinding"), "the block is NEVER omitted — omission is the legacy shape");
  assert.equal(carrier.producerBinding.producerSha, null, "an unreadable identity is null, ⛔ never 40 zeros");
  assert.notEqual(carrier.producerBinding.producerSha, "0".repeat(40), "null must not be fabricated into a legal-looking sha");
  assert.equal(typeof carrier.producerBinding.reason, "string");
  assert.ok(carrier.producerBinding.reason.trim().length > 0, "the unreadable state is NAMED");
  assert.equal(read.producerBindingState, "unbound", "a present-but-unreadable binding is `unbound`, not `absent`");

  // …and the document is still a legal carrier (the block is not a required key of the shape).
  assert.equal(isGoalCarrierDocument(JSON.parse(fs.readFileSync(carrierPath(root), "utf8"))), true);
});

test("legacy-carrier-reads-as-absent-binding", async () => {
  const root = workspace("goal920-carrier-legacy");
  await runReport(root, [task("gap-a", CONTRACT_BODY)], { runId: "rep-20261220T000004Z-legacy" });
  const pristine = JSON.parse(fs.readFileSync(carrierPath(root), "utf8"));

  // A carrier written BEFORE the block existed: otherwise intact, no producerBinding.
  const legacy = { ...pristine };
  delete legacy.producerBinding;
  fs.writeFileSync(carrierPath(root), JSON.stringify(legacy), "utf8");
  const absent = readGoalCarrier(root);
  assert.equal(absent.state, "ok", "a legacy carrier stays readable — the missing block is stated, not condemned");
  assert.equal(absent.producerBindingState, "absent");
  assert.equal(absent.producerSha, null);
  assert.equal(typeof absent.producerBindingReason, "string");
  assert.ok(absent.producerBindingReason.trim().length > 0, "「block absent」 is a NAMED reading");

  // A 40-hex sha is bound.
  fs.writeFileSync(
    carrierPath(root),
    JSON.stringify({ ...pristine, producerBinding: { ...pristine.producerBinding, producerSha: "a".repeat(40), reason: null } }),
    "utf8",
  );
  const bound = readGoalCarrier(root);
  assert.equal(bound.state, "ok");
  assert.equal(bound.producerBindingState, "bound");
  assert.equal(bound.producerSha, "a".repeat(40));
  assert.equal(bound.producerBindingReason, null);

  // A non-string producerSha is unbound (present but not a readable identity).
  fs.writeFileSync(
    carrierPath(root),
    JSON.stringify({ ...pristine, producerBinding: { ...pristine.producerBinding, producerSha: 12345 } }),
    "utf8",
  );
  const unbound = readGoalCarrier(root);
  assert.equal(unbound.state, "ok");
  assert.equal(unbound.producerBindingState, "unbound");
  assert.equal(unbound.producerSha, null);
  assert.equal(typeof unbound.producerBindingReason, "string");

  // The three states are three DISTINCT values, not a boolean in disguise (硬规则 3b).
  assert.equal(new Set([absent.producerBindingState, bound.producerBindingState, unbound.producerBindingState]).size, 3);
});

// ── AC-1049: the carrier carries a BOUNDED re-measure deadline ────────────────────────────────
// THE DEFECT these arms exist for (reproduced 2026-12-24 on Quay's own tree): `ProducerBinding` was
// four keys `{producerPath, producerSha, reason, rule}` and NOTHING wrote an `intervalMinutes` /
// `producerStaleSince` pair, so AC-1049 (`goals/AC-1049-*`) read `UNMET (no usable intervalMinutes /
// no producerStaleSince)` after ANY producer edit — the re-measure was in flight, but the carrier the
// criterion reads had no due date. The keys now exist and are anchored by the ONE writer below.

test("AC-1049 — the binding mirrors the declared cadence and a fresh carrier is not stale", async () => {
  const root = producerWorkspace("goal920-carrier-1049-b");
  const tasks = [task("gap-a", CONTRACT_BODY)];

  // A scheduled write (the standing routine's shape) declares its cadence: BOTH keys come from the
  // SAME declaration (⛔ never a second, defaulted cadence).
  await runReport(root, tasks, { runId: "rep-20261224T000101Z-1049b", refreshIntervalMinutes: 720 });
  const read = readGoalCarrier(root);
  const binding = read.carrier.producerBinding;
  assert.equal(read.carrier.refreshIntervalMinutes, 720);
  assert.equal(binding.intervalMinutes, 720, "the binding's budget IS the carrier's declared cadence");
  assert.equal(binding.producerStaleSince, null, "these bytes were just read from this root — bound by construction");
  assert.equal(read.producerIntervalMinutes, 720, "the reader exposes the binding's cadence");
  assert.equal(read.producerStaleSince, null, "the reader exposes `null`, not a fabricated anchor");

  // A ONE-SHOT write declares no cadence: both keys are `null`, ⛔ never an invented default.
  await runReport(root, tasks, { runId: "rep-20261224T000102Z-1049b", refreshIntervalMinutes: null });
  const oneShot = readGoalCarrier(root).carrier;
  assert.equal(oneShot.refreshIntervalMinutes, null);
  assert.equal(oneShot.producerBinding.intervalMinutes, null);
  assert.equal(oneShot.producerBinding.producerStaleSince, null);
});

test("AC-1049 — the stamp anchors the FIRST observation and refuses a non-bound carrier", async () => {
  const root = producerWorkspace("goal920-carrier-1049-stamp");
  const tasks = [task("gap-a", CONTRACT_BODY)];
  await runReport(root, tasks, { runId: "rep-20261224T000103Z-1049s", refreshIntervalMinutes: 720 });
  const pristine = JSON.parse(fs.readFileSync(carrierPath(root), "utf8"));

  // The shape a producer edit leaves behind: the same document, an OLDER producer sha, and — before
  // this fix — no deadline keys at all.
  const staleSha = "c".repeat(40);
  assert.notEqual(staleSha, pristine.producerBinding.producerSha);
  fs.writeFileSync(
    carrierPath(root),
    JSON.stringify({ ...pristine, producerBinding: { ...pristine.producerBinding, producerSha: staleSha, intervalMinutes: null, producerStaleSince: null } }, null, 1),
    "utf8",
  );

  const firstNow = new Date("2026-12-24T00:00:00.000Z");
  const first = stampGoalCarrierProducerStale(root, { now: () => firstNow, intervalMinutes: 720 });
  assert.equal(first.written, true, `the first observation must anchor: ${JSON.stringify(first)}`);
  assert.equal(first.producerStaleSince, firstNow.toISOString());
  assert.equal(first.intervalMinutes, 720);
  assert.equal(first.reason, null);

  const onDisk = JSON.parse(fs.readFileSync(carrierPath(root), "utf8"));
  assert.equal(onDisk.producerBinding.producerStaleSince, firstNow.toISOString(), "the anchored deadline is ON THE CARRIER, not only in a return value");
  assert.equal(onDisk.producerBinding.intervalMinutes, 720);
  assert.equal(onDisk.producerBinding.producerSha, staleSha, "the stamp does not rewrite the identity it is dating");
  assert.equal(onDisk.generatedAt, pristine.generatedAt, "⛔ never refresh `generatedAt` — the bytes were not re-measured");
  assert.equal(onDisk.runId, pristine.runId);
  const reread = readGoalCarrier(root);
  assert.equal(reread.producerBindingState, "bound");
  assert.equal(reread.producerStaleSince, firstNow.toISOString());
  assert.equal(reread.producerIntervalMinutes, 720);

  // SECOND observation: the FIRST anchor is never moved; a later declaration cannot stretch the budget.
  const second = stampGoalCarrierProducerStale(root, { now: () => new Date("2026-12-24T06:00:00.000Z"), intervalMinutes: 999 });
  assert.equal(second.written, false, "an already-anchored carrier is not rewritten on every round");
  assert.equal(second.producerStaleSince, firstNow.toISOString(), "first observation wins");
  assert.equal(second.intervalMinutes, 720, "an existing cadence is not overwritten");
  assert.equal(JSON.parse(fs.readFileSync(carrierPath(root), "utf8")).producerBinding.producerStaleSince, firstNow.toISOString());

  // A successful re-measure writes a FRESH bound carrier: `producerStaleSince` is null again.
  await runReport(root, tasks, { runId: "rep-20261224T000104Z-1049s", refreshIntervalMinutes: 720 });
  const rebound = readGoalCarrier(root).carrier.producerBinding;
  assert.equal(rebound.producerSha, onDiskProducerSha(root));
  assert.equal(rebound.producerStaleSince, null, "a re-measured carrier is bound, not stale");
  assert.equal(rebound.intervalMinutes, 720);

  // REFUSALS (硬规则 3b): a legacy carrier and an unbound one are AC-1049's own not-evaluated arm.
  const legacy = { ...JSON.parse(fs.readFileSync(carrierPath(root), "utf8")) };
  delete legacy.producerBinding;
  fs.writeFileSync(carrierPath(root), JSON.stringify(legacy), "utf8");
  const legacyStamp = stampGoalCarrierProducerStale(root, { now: () => firstNow, intervalMinutes: 720 });
  assert.equal(legacyStamp.written, false);
  assert.match(String(legacyStamp.reason), /no producerBinding/);
  assert.equal(JSON.parse(fs.readFileSync(carrierPath(root), "utf8")).producerBinding, undefined,
    "a refusal must not paste half a binding onto a legacy carrier");

  const unboundDoc = { ...legacy, producerBinding: { producerPath: GOAL_CARRIER_PRODUCER_REL, producerSha: null, reason: "producer-identity-unavailable", rule: "unreadable" } };
  fs.writeFileSync(carrierPath(root), JSON.stringify(unboundDoc), "utf8");
  const unboundStamp = stampGoalCarrierProducerStale(root, { now: () => firstNow, intervalMinutes: 720 });
  assert.equal(unboundStamp.written, false);
  assert.match(String(unboundStamp.reason), /unbound/);
  assert.equal(JSON.parse(fs.readFileSync(carrierPath(root), "utf8")).producerBinding.producerStaleSince, undefined,
    "an unbound carrier is not given a deadline it cannot honour");
});
