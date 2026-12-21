// @test-group engine
// goal920-report-stale-namespace.test.mjs — AC-1007's WITNESS
// (task gap-goal920-carrier-namespace-and-stale-reading).
//
// THE GAP THIS FILE CLOSES: the production carrier `.quay/report-goal-920.json` published the
// report's contract block but NOT its `namespace`, so `goals/AC-1007-*.md` read the carrier as
// `NOT-EVALUATED: carrier report.namespace absent` (exit 3) even though the referenced `report.json`
// already carried a single complete namespace. The data was there; the carrier did not record it.
// `buildGoalCarrier` now PROJECTS the four fields from the report document's own `namespace` (⛔ not
// from today's `current` constants), and this file makes that projection falsifiable.
//
// THE ARMS (each names the claim it settles):
//   A  PROJECTED, NOT HARDCODED — two REAL runs in two workspaces, with servedModel `unassigned`
//      and `v4.1flash` (the other three fields identical), each write a carrier whose
//      `report.namespace` equals its own `report.json`'s namespace field-by-field AND agrees with
//      `report.contract` on the three shared fields. The negative arm re-projects a report document
//      whose `namespace.servedModel` was changed and the carrier FOLLOWS it.
//   B  SINGLE NAMESPACE, SELF-EVIDENT — every extraction object referenced by the run is opened
//      (⛔ no sampling); all four fields equal the carrier namespace and the deduped namespace set
//      has size 1. The negative arm mutates ONE referenced object's `servedModel` and the inspector
//      reds while NAMING that `objectId`; restoring the bytes returns it green.
//   C  FROZEN OLD REPORT READS `stale` — after a store change `validateReport` reads `stale` with a
//      non-empty diff while the report bytes/content hash are UNCHANGED and `intact`/`present`/
//      `runId` still hold; an unchanged store reads `current` with empty diff arrays; no
//      `currentTasks` reads `unknown` and `evaluated=false`.
//   D  THE PRODUCTION CRITERION, THREE ARMS — AC-1007's criterion text is READ FROM THE GOAL RECORD
//      (⛔ never retyped) and run in a production-shaped root (packages/ + plugin/ symlinked, a real
//      `.quay/config.yml`, a real run's report + a carrier rebuilt by `buildGoalCarrier`):
//      present ⇒ exit 0 with `"refObjects"` on stdout; `report.namespace` deleted ⇒ exit 3 naming
//      `report.namespace absent`; `servedModel` altered ⇒ exit 1 naming `namespace.servedModel`.
//
// RECURSION GUARD: the criterion itself spawns THIS witness as one of its readings. Arm D therefore
// sets `QUAY_GOAL920_WITNESS_NESTED=1` for the criterion it runs; the nested invocation skips arm D
// (arms A-C still run there) so the chain terminates at depth 2 instead of recursing.
//
// Run: node --test --test-reporter=tap plugin/test/goal920-report-stale-namespace.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse as parseYaml } from "yaml";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const { MODEL_NAMESPACE_UNASSIGNED, buildTaskSemanticKeys, workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const { createSemanticStore } = await import(mod("packages/quay/src/semantic/semantic-store.ts"));
const { prepareReportRun, executeReportRun } = await import(mod("packages/quay/src/report/report-service.ts"));
const { validateReport } = await import(mod("packages/quay/src/report/report-readings.ts"));
const { buildGoalCarrier, writeGoalCarrier, readGoalCarrier } = await import(mod("packages/quay/src/report/report-goal-carrier.ts"));
const { readReport } = await import(mod("packages/quay/src/report/report-run-store.ts"));
const { readFrozenSnapshot } = await import(mod("packages/quay/src/report/report-snapshot.ts"));
const { verifyClaims } = await import(mod("packages/quay/src/report/report-map-reduce.ts"));

const NESTED = process.env.QUAY_GOAL920_WITNESS_NESTED === "1";
const NS_FIELDS = ["servedModel", "promptSchema", "extractionContract", "canonicalizationVersion"];

// ── fixture: tasks that really yield canonical sections ────────────────────────────────────────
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
const task = (id, body) => ({ id, title: `task ${id}`, status: "ready", labels: ["gap"], depends_on: [], body });

function namespaceOf(servedModel) {
  return {
    servedModel,
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
  };
}

function workspace(tag) {
  const root = makeTmpDir(`goal920-stale-${tag}-`);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  return root;
}

/** Seed the extraction cache the way the production warmup writes it (`store.writeObject`), so the
 *  run really cites objects and a carrier namespace can be compared against them. */
function seed(root, tasks, namespace) {
  const scope = workspaceScopeFor(root);
  const store = createSemanticStore({ root, scope });
  for (const t of tasks) {
    const keys = buildTaskSemanticKeys({ workspaceScope: scope, task: t, ...namespace });
    for (const { section, fingerprint } of keys.sections) {
      store.writeObject({
        fingerprint: fingerprint.key,
        workspaceScope: scope,
        taskId: keys.taskId,
        shape: keys.shape,
        slot: section.slot,
        occurrence: section.occurrence,
        sourceHash: section.sourceHash,
        canonicalizationVersion: namespace.canonicalizationVersion,
        extractionContract: namespace.extractionContract,
        promptSchema: namespace.promptSchema,
        servedModel: namespace.servedModel,
        extractedAt: "2026-12-20T00:00:00.000Z",
        payload: {
          summary: `summary ${keys.taskId} ${section.slot}`,
          claims: [`claim ${keys.taskId} ${section.slot}`],
          entities: [],
          openQuestions: [],
          version: "quay-task-semantic-extract/v1",
        },
      });
    }
  }
  store.rebuildIndex();
}

async function runReport(root, tasks, namespace, runId) {
  const prepared = prepareReportRun({ root, tasks, provider: "native", namespace, runId });
  const executed = await executeReportRun({ root, runId: prepared.runId });
  // ⚠️ SINCE AC-1009 (task gap-ac1009-carrier-install-gated-to-recovered-execution) an ordinary run
  // does NOT install the carrier — the install AUTHORITY belongs to an execution that resumed an
  // interrupted run (witnessed in goal920-carrier-install-gate.test.mjs). The arms in THIS file are
  // about the CONTENT of the projection (the namespace it publishes, the objects it agrees with), so
  // they install it through the production projection below, with the run's own report document.
  if (executed.run.phase === "succeeded" && executed.report) {
    writeGoalCarrier(root, reprojectCarrier(root, executed.report));
  }
  return { prepared, executed };
}

const carrierPath = (root) => path.join(root, ".quay", "report-goal-920.json");
const reportPathOf = (root, runId) => path.join(root, ".quay", "reports", "runs", runId, "report.json");
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Rebuild a carrier from a (possibly mutated) report DOCUMENT through the production projection. */
function reprojectCarrier(root, report) {
  const frozen = readFrozenSnapshot(root, report.snapshotId);
  assert.equal(frozen.state, "ok", "the fixture report's frozen snapshot must be readable");
  const snapshot = frozen.snapshot;
  const verification = verifyClaims(report.items, {
    snapshot,
    root,
    servedModel: report.namespace.servedModel,
    promptSchema: report.namespace.promptSchema,
    extractionContract: report.namespace.extractionContract,
    canonicalizationVersion: report.namespace.canonicalizationVersion,
  });
  return buildGoalCarrier({
    root,
    snapshot,
    report,
    coverage: report.coverage,
    verification,
    verifiedItems: report.items.length,
    now: () => new Date("2026-12-20T00:00:00.000Z"),
  });
}

// ── A: the namespace is PROJECTED from the report document, field by field ────────────────────
test("A two real runs with different servedModel each project their own report.namespace", async () => {
  const cases = [
    { tag: "a-unassigned", servedModel: MODEL_NAMESPACE_UNASSIGNED, runId: "rep-20261220T000001Z-ns0000" },
    { tag: "a-flash", servedModel: "v4.1flash", runId: "rep-20261220T000002Z-ns0001" },
  ];
  const carriers = [];
  for (const c of cases) {
    const root = workspace(c.tag);
    const tasks = [task("gap-a", CONTRACT_BODY), task("gap-b", FINDING_BODY)];
    const namespace = namespaceOf(c.servedModel);
    seed(root, tasks, namespace);
    const { prepared, executed } = await runReport(root, tasks, namespace, c.runId);
    assert.equal(executed.run.phase, "succeeded", `${c.tag}: the fixture run must succeed (${executed.run.error ?? ""})`);

    const carrier = readJson(carrierPath(root));
    const report = readJson(reportPathOf(root, prepared.runId));
    assert.ok(carrier.report && carrier.report.namespace, `${c.tag}: the carrier must carry report.namespace`);
    for (const key of NS_FIELDS) {
      assert.equal(carrier.report.namespace[key], report.namespace[key], `${c.tag}: report.namespace.${key} must equal the referenced report.json's own value`);
    }
    for (const key of ["promptSchema", "extractionContract", "canonicalizationVersion"]) {
      assert.equal(carrier.report.namespace[key], carrier.report.contract[key], `${c.tag}: namespace.${key} must agree with contract.${key}`);
    }
    assert.equal(carrier.report.namespace.servedModel, c.servedModel, `${c.tag}: servedModel must be the run's own, not a default`);
    assert.equal(carrier.evaluated, true, `${c.tag}: every carrier reading must hold: ${carrier.reason ?? ""}`);
    carriers.push(carrier);
  }
  assert.equal(carriers[0].report.namespace.servedModel, MODEL_NAMESPACE_UNASSIGNED);
  assert.equal(carriers[1].report.namespace.servedModel, "v4.1flash");
  assert.notEqual(
    carriers[0].report.namespace.servedModel,
    carriers[1].report.namespace.servedModel,
    "two different runs must not collapse to one hardcoded servedModel",
  );

  // NEGATIVE ARM: mutate the report DOCUMENT's servedModel and re-project — the carrier must follow.
  const root = workspace("a-reproject");
  const tasks = [task("gap-a", CONTRACT_BODY)];
  const namespace = namespaceOf(MODEL_NAMESPACE_UNASSIGNED);
  seed(root, tasks, namespace);
  const { prepared } = await runReport(root, tasks, namespace, "rep-20261220T000003Z-ns0002");
  const original = readJson(reportPathOf(root, prepared.runId));
  const mutated = { ...original, namespace: { ...original.namespace, servedModel: "v4.1flash" } };
  const reprojected = reprojectCarrier(root, mutated);
  assert.equal(reprojected.report.namespace.servedModel, "v4.1flash", "the carrier must project the document's value, proving it is not the `unassigned` constant");
  assert.equal(reprojected.report.namespace.promptSchema, original.namespace.promptSchema);
  assert.equal(reprojected.report.namespace.canonicalizationVersion, original.namespace.canonicalizationVersion);
});

// ── B: one complete namespace, proven against EVERY referenced object ─────────────────────────
/** Open EVERY extraction object the run cites and compare its four fields with the carrier's
 *  namespace. Returns the referenced ids, the deduped namespace set, and every mismatch — a reader
 *  can therefore name the failing object instead of a bare false. */
function inspectCarrierNamespace(root) {
  const carrier = readJson(carrierPath(root));
  const ns = carrier.report?.namespace ?? {};
  const report = readJson(reportPathOf(root, carrier.runId));
  const referenced = [];
  const objects = [];
  const problems = [];
  for (const item of report.items ?? []) {
    const oid = item && item.citation && item.citation.objectId;
    if (typeof oid !== "string" || oid === "") continue;
    const m = /^sha256:([0-9a-f]{64})/.exec(oid);
    if (!m) {
      problems.push(`item ${item?.itemId} cites malformed objectId ${JSON.stringify(oid)}`);
      continue;
    }
    referenced.push(oid);
    const file = path.join(root, ".quay", "semantic-cache", "objects", `${m[1]}.json`);
    let object;
    try {
      object = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (err) {
      problems.push(`object ${oid} unreadable: ${err.message}`);
      continue;
    }
    objects.push(object);
    for (const key of NS_FIELDS) {
      if (String(object[key]) !== String(ns[key])) {
        problems.push(`object ${oid} ${key}=${JSON.stringify(object[key])} != carrier report.namespace.${key}=${JSON.stringify(ns[key])}`);
      }
    }
  }
  const distinct = [...new Set(objects.map((o) => NS_FIELDS.map((k) => String(o[k])).join("\u0000")))];
  return { carrier, report, referenced, objects, distinct, problems };
}

test("B one complete namespace: every referenced object agrees and the deduped set has size 1", async () => {
  const root = workspace("b-single");
  const tasks = [task("gap-a", CONTRACT_BODY), task("gap-b", FINDING_BODY)];
  const namespace = namespaceOf(MODEL_NAMESPACE_UNASSIGNED);
  seed(root, tasks, namespace);
  const { prepared } = await runReport(root, tasks, namespace, "rep-20261220T000004Z-one000");

  const pristine = inspectCarrierNamespace(root);
  assert.ok(pristine.referenced.length > 0, "the fixture run must cite at least one extraction object (otherwise this arm proves nothing)");
  const citedInReport = (pristine.report.items ?? []).filter((i) => typeof i?.citation?.objectId === "string" && i.citation.objectId !== "").length;
  assert.equal(pristine.referenced.length, citedInReport, "EVERY cited object must be opened — ⛔ no sampling");
  assert.deepEqual(pristine.problems, [], `pristine objects must all agree with the carrier namespace:\n${pristine.problems.join("\n")}`);
  assert.equal(pristine.distinct.length, 1, `a report must use ONE complete extraction namespace, saw ${JSON.stringify(pristine.distinct)}`);
  for (const key of NS_FIELDS) {
    assert.equal(pristine.carrier.report.namespace[key], namespace[key], `carrier namespace.${key} must equal the run's namespace`);
  }

  // NEGATIVE ARM: change ONE referenced object's servedModel — the inspector must red AND name it.
  const oid = pristine.referenced[0];
  const m = /^sha256:([0-9a-f]{64})/.exec(oid);
  const objectFile = path.join(root, ".quay", "semantic-cache", "objects", `${m[1]}.json`);
  const originalBytes = fs.readFileSync(objectFile);
  const tampered = JSON.parse(originalBytes.toString("utf8"));
  tampered.servedModel = "v4.1flash";
  fs.writeFileSync(objectFile, JSON.stringify(tampered));
  const red = inspectCarrierNamespace(root);
  assert.ok(red.problems.length >= 1, "a mixed namespace must make the inspector red");
  assert.ok(
    red.problems.some((p) => p.includes(oid) && p.includes("servedModel")),
    `the red must NAME the object (${oid}) and the field (servedModel):\n${red.problems.join("\n")}`,
  );
  assert.ok(red.distinct.length >= 2, "the deduped namespace set must expose the second namespace");

  fs.writeFileSync(objectFile, originalBytes);
  const restored = inspectCarrierNamespace(root);
  assert.deepEqual(restored.problems, [], "restoring the object bytes returns the witness green");
  assert.equal(restored.distinct.length, 1);
  assert.equal(restored.referenced.length, pristine.referenced.length);
});

// ── C: the frozen old report is retained and read as `stale` ──────────────────────────────────
test("C a store change reads stale with a non-empty diff while the old report bytes stay frozen", async () => {
  const root = workspace("c-stale");
  const tasks = [task("gap-a", CONTRACT_BODY)];
  seed(root, tasks, namespaceOf(MODEL_NAMESPACE_UNASSIGNED));
  const { prepared } = await runReport(root, tasks, namespaceOf(MODEL_NAMESPACE_UNASSIGNED), "rep-20261220T000005Z-stale0");
  const reportFile = reportPathOf(root, prepared.runId);
  const beforeBytes = fs.readFileSync(reportFile);
  const beforeHash = sha256(beforeBytes);

  // SELF-CONSISTENT ARM: the store did not change ⇒ `current`, diff arrays empty.
  const current = validateReport(root, { runId: prepared.runId, currentTasks: tasks });
  assert.equal(current.state, "ok");
  assert.equal(current.present, true);
  assert.equal(current.intact, true);
  assert.equal(current.runId, prepared.runId);
  assert.equal(current.freshness.state, "current");
  assert.deepEqual(current.freshness.diff.changed, []);
  assert.deepEqual(current.freshness.diff.addedTaskIds, []);
  assert.deepEqual(current.freshness.diff.removedTaskIds, []);

  // STORE CHANGE: one task added (the live snapshot the caller just read).
  const added = task("gap-new", FINDING_BODY);
  fs.writeFileSync(path.join(root, "tasks", "gap-new.md"), `---\nid: gap-new\nstatus: ready\ntitle: task gap-new\n---\n${FINDING_BODY}\n`, "utf8");
  const changedTasks = [...tasks, added];
  const stale = validateReport(root, { runId: prepared.runId, currentTasks: changedTasks });
  assert.equal(stale.state, "ok");
  assert.equal(stale.freshness.state, "stale", "a changed store must read stale, not silently current");
  const moved = stale.freshness.diff.changed.length + stale.freshness.diff.addedTaskIds.length + stale.freshness.diff.removedTaskIds.length;
  assert.ok(moved >= 1, `stale must name at least one changed/added/removed task, got ${moved}`);
  assert.ok(stale.freshness.diff.addedTaskIds.includes("gap-new"), "the added task must be named");
  // THE REPORT IS FROZEN: byte-identical, still intact, still the same run.
  const afterBytes = fs.readFileSync(reportFile);
  assert.deepEqual(afterBytes, beforeBytes, "validating an old report must never rewrite it");
  assert.equal(sha256(afterBytes), beforeHash, "the report content hash must be unchanged");
  assert.equal(stale.intact, true, "the retained report still hashes to its reportId");
  assert.equal(stale.present, true);
  assert.equal(stale.runId, prepared.runId);

  // NO LIVE READING ⇒ `unknown`, and that is NOT a pass.
  const unknown = validateReport(root, { runId: prepared.runId, currentTasks: null });
  assert.equal(unknown.freshness.state, "unknown");
  assert.equal(unknown.freshness.diff, null);
  assert.equal(unknown.evaluated, false);
});

// ── D: the production criterion on a production-shaped root, three arms ───────────────────────
const CONFIG_YML = [
  "providers:",
  "  native:",
  "    enabled: true",
  '    path: "./packages/quay-native"',
  '    tasks_dir: "./tasks"',
  '    mcp_entry: ["node", "--experimental-strip-types", "./bin/quay-native.ts", "mcp"]',
  "    env:",
  '      QUAY_NATIVE_TASKS_DIR: "./tasks"',
  "",
].join("\n");

/** AC-1007's criterion text, READ FROM THE GOAL RECORD — ⛔ never retyped here (a second copy would
 *  drift and this witness would then test a command the driver never runs). */
function ac1007Criterion() {
  const files = fs.readdirSync(path.join(REPO_ROOT, "goals")).filter((f) => f.startsWith("AC-1007-") && f.endsWith(".md"));
  assert.equal(files.length, 1, `exactly one AC-1007 goal record must exist, saw ${JSON.stringify(files)}`);
  const src = fs.readFileSync(path.join(REPO_ROOT, "goals", files[0]), "utf8");
  assert.ok(src.startsWith("---"), "the AC-1007 goal record must carry frontmatter");
  const fm = src.slice(3, src.indexOf("\n---", 3));
  const raw = parseYaml(fm);
  assert.equal(raw.id, "AC-1007");
  assert.equal(typeof raw.criterion, "string");
  assert.ok(raw.criterion.trim() !== "", "AC-1007 must carry a runnable criterion");
  return raw.criterion;
}

/** Run the criterion the way the goal store does: a shell command in the fixture root. The env
 *  guard stops the criterion's own witness invocation from recursing back into this arm. */
function runCriterion(cwd) {
  const res = spawnSync(ac1007Criterion(), {
    cwd,
    shell: true,
    encoding: "utf8",
    timeout: 300_000,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, QUAY_GOAL920_WITNESS_NESTED: "1" },
  });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

function criterionWorkspace(tag) {
  const root = makeTmpDir(`goal920-stale-${tag}-`);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  // Production shape: the criterion spawns `packages/quay/bin/quay.ts` and inspects
  // `plugin/test/…` — both must resolve inside this root.
  fs.symlinkSync(path.join(REPO_ROOT, "packages"), path.join(root, "packages"), "dir");
  fs.symlinkSync(path.join(REPO_ROOT, "plugin"), path.join(root, "plugin"), "dir");
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), CONFIG_YML, "utf8");
  return root;
}

test("D AC-1007's own criterion: pass with a namespace, exit 3 without it, exit 1 on a mismatch", async () => {
  const root = criterionWorkspace("d-criterion");
  const tasks = [task("gap-a", CONTRACT_BODY)];
  const namespace = namespaceOf(MODEL_NAMESPACE_UNASSIGNED);
  seed(root, tasks, namespace);
  const { prepared, executed } = await runReport(root, tasks, namespace, "rep-20261220T000006Z-crit00");
  assert.equal(executed.run.phase, "succeeded");

  // Rebuild the carrier through the production projection (`buildGoalCarrier`) — the same source
  // the write phase uses. The report + latest pointer are the run's real ones.
  const report = readJson(reportPathOf(root, prepared.runId));
  const carrier = reprojectCarrier(root, report);
  writeGoalCarrier(root, carrier);
  assert.ok(carrier.report.namespace.servedModel === namespace.servedModel);

  const pass = runCriterion(root);
  assert.equal(pass.status, 0, `AC-1007 must evaluate on a carrier that declares its namespace:\n${pass.stderr}\n${pass.stdout}`);
  assert.match(pass.stdout, /"refObjects"/, "the criterion's stdout must carry its refObjects reading");

  const pristineCarrier = readJson(carrierPath(root));

  // NEGATIVE ARM 1: no `report.namespace` ⇒ not-evaluated (exit 3), never a pass.
  const missing = { ...pristineCarrier, report: { ...pristineCarrier.report } };
  delete missing.report.namespace;
  fs.writeFileSync(carrierPath(root), JSON.stringify(missing), "utf8");
  const notEvaluated = runCriterion(root);
  assert.equal(notEvaluated.status, 3, `a carrier without report.namespace must be exit 3, got ${notEvaluated.status}:\n${notEvaluated.stderr}`);
  assert.match(notEvaluated.stderr, /report\.namespace absent/);

  // NEGATIVE ARM 2: a namespace that disagrees with the referenced report ⇒ unmet (exit 1).
  const mismatched = {
    ...pristineCarrier,
    report: { ...pristineCarrier.report, namespace: { ...pristineCarrier.report.namespace, servedModel: "v4.1flash" } },
  };
  fs.writeFileSync(carrierPath(root), JSON.stringify(mismatched), "utf8");
  const unmet = runCriterion(root);
  assert.equal(unmet.status, 1, `a namespace that disagrees with report.json must fail with exit 1, got ${unmet.status}:\n${unmet.stderr}`);
  assert.match(unmet.stderr, /namespace\.servedModel/);

  // Restoring the pristine carrier restores the pass.
  fs.writeFileSync(carrierPath(root), JSON.stringify(pristineCarrier), "utf8");
  const again = runCriterion(root);
  assert.equal(again.status, 0, `restoring the projected carrier must restore exit 0:\n${again.stderr}`);
}, NESTED ? { skip: "nested invocation from AC-1007's own criterion: arm D is the outer dry-run; arms A-C already ran here" } : {});
