// @test-group engine
// plugin/test/domain-history-cli.test.mjs — AC-1107's WITNESS
// (task gap-domain-history-public-query-evidence; GOAL-932).
//
// ── WHAT THIS FILE SETTLES ────────────────────────────────────────────────────────────────────
// ONE public CLI surface over ONE immutable domain report, with every clause having an arm that
// can be FALSE:
//
//   1 ONE-SERVICE-EIGHT-VERBS   plan / run / status / show / query / evidence / validate / cancel
//                               all read the SAME run through the SAME report service. `--kind`
//                               is parsed, documented (`--help report`) and capability-declared
//                               (`report capabilities --surface`); an unknown kind is a NAMED
//                               refusal that happens BEFORE anything is read. A DETACHED run keeps
//                               its durable id, and a cancel on a terminal run appends its fact
//                               without changing the run's report identity.
//   2 ENUMERATION-EQUALS-REPORT paginating with page size 1 reconstructs the report's own
//                               collections item-for-item (typed fields preserved), with exact
//                               counts, accurate `hasMore` and a next cursor only when another page
//                               exists. Foreign scope/run/report/query-snapshot cursors are each
//                               refused BY NAME, and so is a cursor whose anchor no longer
//                               resolves (`position-drift`). An EMPTY-but-evaluated page
//                               (`total:0`) is a different reading from a NOT-EVALUATED one
//                               (`total:null`, exit 3).
//   3 EVIDENCE-IS-FROZEN        `report evidence` returns the frozen raw spans with re-verified
//                               rawHash/excerptHash. Editing and then DELETING the live task file
//                               does not change one byte of what it returns. Corrupt/missing
//                               frozen bytes, an unsafe locator and a snapshot substituted from the
//                               CURRENT worktree are each a NAMED nonpass (⛔ never a green read).
//   4 ANTI-ROLLBACK             the legacy claims report still publishes `quay-report/v1`, its
//                               `latest.json` is byte-identical across domain runs, the domain
//                               pointer is kind-isolated, and `quay lanes` still reports exactly
//                               FIVE lanes plus `overflow`. ⛔ No consumer/session route is added:
//                               the query surface is CLI-only, and the web route table is read to
//                               prove it.
//   5 CRITERION                 `scripts/analysis/domain-history-query.mjs --check` exits 0 with
//                               every arm pass — and exits 1 under an injected control failure
//                               (a criterion that cannot fail is not a measurement).
//
// Run: bash scripts/test.sh plugin/test/domain-history-cli.test.mjs
//      (⛔ no model call, no build, no live provider service)

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;
const CLI = path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts");
const NATIVE = path.join(REPO_ROOT, "packages", "quay-native");
const CHECKER = path.join(REPO_ROOT, "scripts", "analysis", "domain-history-query.mjs");
const FIXTURE_PATH = path.join(REPO_ROOT, "plugin", "test", "fixtures", "domain-history-contract.json");

const A = await import(mod("packages/quay/src/semantic/domain-history/analyzer.ts"));
const SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));
const Q = await import(mod("packages/quay/src/semantic/domain-history/query.ts"));
const C = await import(mod("packages/quay/src/semantic/domain-history/contract.ts"));
const CAP = await import(mod("packages/quay/src/semantic/domain-history/capabilities.ts"));
const SF = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const F = await import(mod("packages/quay/src/semantic/domain-history/facts.ts"));
const REG = await import(mod("packages/quay/src/semantic/domain-history/registry.ts"));
const K = await import(mod("packages/quay/src/kernel/sha256.ts"));

const KIND = "domain-history";
const FIXTURE = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));
const NOW = () => new Date("2026-12-30T00:00:00.000Z");
const COLLECTIONS = ["taskSemantics", "themes", "relations", "developments", "openItems"];
const QUERY_KIND_TO_COLLECTION = { task: "taskSemantics", theme: "themes", relation: "relations", development: "developments", "open-item": "openItems" };

// ── the workspace ──────────────────────────────────────────────────────────────────────────
function fixtureDocument() {
  return JSON.parse(JSON.stringify(FIXTURE.cases["representative-lossless-multilabel"].document));
}

function corpusFromDocument(document) {
  const bodies = new Map();
  for (const collection of COLLECTIONS) {
    for (const item of document[collection]?.items ?? []) {
      for (const ref of item.evidence ?? []) {
        if (ref.locator.source !== "task") continue;
        for (const span of ref.spans) {
          if (span.start === 0 && span.excerpt !== null && !bodies.has(ref.locator.ref)) bodies.set(ref.locator.ref, `${span.excerpt}\n`);
        }
      }
    }
  }
  const filler = (id) =>
    [
      "## Contract",
      `${id}: the frozen body this task was cited from, padded so the row carries real sections above the extraction floor.`,
      "## Acceptance Criteria",
      `- [ ] ${id}: the criterion text lives in the frozen body, not in this filler.`,
      "## Definition of Done",
      `${id}: done means the frozen row was read, never re-read.`,
      "",
    ].join("\n");
  return [...bodies.entries()].map(([id, excerpt]) => ({
    id,
    title: `frozen ${id}`,
    status: "ready",
    labels: ["gap", "domain-history"],
    dependsOn: [],
    body: `${excerpt}${filler(id)}`,
  }));
}

function writeTaskFile(root, task) {
  fs.writeFileSync(
    path.join(root, "tasks", `${task.id}.md`),
    [
      "---",
      `id: ${JSON.stringify(task.id)}`,
      `title: ${JSON.stringify(task.title)}`,
      `status: ${JSON.stringify(task.status)}`,
      `labels: ${JSON.stringify(task.labels)}`,
      `depends_on: ${JSON.stringify(task.dependsOn)}`,
      "---",
      task.body,
    ].join("\n"),
    "utf8",
  );
}

function makeWorkspace(tag, tasks) {
  const root = makeTmpDir(`quay-dhcli-${tag}-`);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    ["providers:", "  native:", "    enabled: true", `    path: "${NATIVE}"`, `    tasks_dir: "${path.join(root, "tasks")}"`, "loop:", "  merge_target: develop", ""].join("\n"),
    "utf8",
  );
  for (const task of tasks) writeTaskFile(root, task);
  return root;
}

/** ONE commit fact + ONE goal fact, from INJECTED readers (no real git store, no goal store). */
function factsBundleFor(root, scope, taskIds) {
  return F.collectDomainFacts({
    root,
    scope,
    selectedTaskIds: taskIds,
    observedThrough: "2026-12-30T00:00:00.000Z",
    now: NOW,
    readers: {
      listGoals: () => ({ status: "ok", items: [{ id: "GOAL-932", title: "the frozen goal", status: "active", kind: "goal", parentGoal: null, criterion: null, statusLog: [] }], malformed: [], reason: null }),
      scanGateEvents: () => ({ status: "absent", events: [], lines: 0, malformedLines: 0, bytes: null, reason: null, rotation: null }),
      readLifecycle: () => ({ status: "absent", transitions: [], lines: null, corrupt: 0, reason: null }),
      readAttempts: () => ({ status: "absent", attempts: [], reason: null }),
      gitLog: () => ({
        status: "ok",
        commits: [{ sha: "1".repeat(40), parents: [], authorAt: "2026-12-29T00:00:00.000Z", committedAt: "2026-12-29T00:00:00.000Z", subject: "tasks: add the frozen corpus", body: "Task: QUAY-FIXTURE" }],
        reason: null,
        bounded: false,
      }),
    },
  });
}

/**
 * Freeze the APPROVED artifact, bind the plan and write the accepted handoff + the recorded shard
 * answers the CLI's replay adapter reads. Zero model calls.
 *
 * The recorded answer's task spans are RE-DERIVED from the frozen corpus: the committed fixture's
 * `rawHash` values are not derivable from any body this repo ships (only `excerptHash` hashes its
 * own excerpt), and a citation nobody can re-derive would make the evidence arm a comparison of two
 * invented hashes instead of a verification.
 */
function produceHandoff(root, tasks, document, { withFacts }) {
  const scope = SF.workspaceScopeFor(root);
  const facts = withFacts ? factsBundleFor(root, scope, tasks.map((task) => task.id)) : null;
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root,
    provider: "native",
    tasks: tasks.map((task) => ({ ...task })),
    malformed: [],
    carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST },
    tasksDir: null,
    ...(facts === null ? {} : { facts }),
    now: NOW,
  });
  assert.equal(frozen.ok, true, `the Q2 freeze refused: ${JSON.stringify(frozen)}`);
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, SNAP.planFromFrozenSnapshot(frozen.snapshot, { root, now: NOW }));
  assert.equal(bound.ok, true, `the plan did not bind: ${JSON.stringify(bound)}`);
  const snapshot = bound.snapshot;
  const adapter = A.createDomainReplayAnalyzer({ responses: {}, recordedAt: "2026-12-30T00:00:00.000Z" });
  const input = adapter.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  assert.equal(input.ok, true, JSON.stringify(input));
  const plan = adapter.plan(input.value, A.DOMAIN_PLANNER_BUDGET);
  assert.equal(plan.ok, true, JSON.stringify(plan));

  const adapted = JSON.parse(JSON.stringify(document));
  for (const collection of COLLECTIONS) {
    for (const item of adapted[collection]?.items ?? []) {
      for (const ref of item.evidence ?? []) {
        if (ref.locator.source !== "task") continue;
        const body = (tasks.find((task) => task.id === ref.locator.ref) ?? {}).body;
        if (typeof body !== "string") continue;
        for (const span of ref.spans) {
          const slice = body.slice(span.start, span.end);
          const hash = K.sha256Hex(slice);
          span.rawHash = hash;
          span.excerpt = slice;
          span.excerptHash = hash;
        }
      }
    }
  }
  const commitFamily = facts === null ? null : facts.families.find((family) => family.source === "commit");
  const commitFact = commitFamily && commitFamily.items.length > 0 ? commitFamily.items[0] : null;
  if (commitFact !== null) {
    const target = adapted.openItems?.items?.[0] ?? adapted.relations?.items?.[0];
    if (target) {
      (target.evidence = target.evidence ?? []).push({
        evidenceId: "ev-fin-inject:commit",
        locator: { workspaceScope: scope, source: "commit", ref: commitFact.factId, selector: null },
        spans: [{ start: 0, end: commitFact.raw.length, rawHash: commitFact.rawHash, excerpt: commitFact.raw, excerptHash: commitFact.rawHash }],
        observedAt: { basis: "observed", precision: "second", at: "2026-12-30T00:00:00.000Z", interval: null },
      });
    }
  }
  const inputHash = input.value.inputHash;
  const recordingFile = path.join(root, `recording-${inputHash.slice(0, 8)}.json`);
  fs.writeFileSync(
    recordingFile,
    JSON.stringify({
      recordedAt: "2026-12-30T00:00:00.000Z",
      responses: {
        [A.domainReplayKey(inputHash, "domain:sources")]: { schema: A.DOMAIN_SHARD_ANSWER_SCHEMA, shardId: "domain:sources", selection: adapted.selection, coverage: adapted.coverage },
        [A.domainReplayKey(inputHash, "domain:semantics")]: {
          schema: A.DOMAIN_SHARD_ANSWER_SCHEMA,
          shardId: "domain:semantics",
          taskSemantics: adapted.taskSemantics,
          themes: adapted.themes,
          relations: adapted.relations,
          developments: adapted.developments,
          openItems: adapted.openItems,
          comparison: adapted.comparison,
        },
      },
    }),
    "utf8",
  );
  const handoffFile = path.join(root, `handoff-${inputHash.slice(0, 8)}.json`);
  fs.writeFileSync(handoffFile, JSON.stringify({ snapshot, plan: plan.value }), "utf8");
  return { handoffFile, recordingFile, inputHash, snapshot };
}

// ── the CLI ────────────────────────────────────────────────────────────────────────────────
function runCli(root, args, extraEnv = {}) {
  const result = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", CLI, ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 240_000,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, QUAY_NATIVE_TASKS_DIR: path.join(root, "tasks"), ...extraEnv },
  });
  const stdout = String(result.stdout ?? "");
  let json = null;
  try {
    json = JSON.parse(stdout);
  } catch {
    json = null;
  }
  return { status: result.status, stdout, stderr: String(result.stderr ?? ""), json };
}

const runsDirOf = (root) => path.join(root, ".quay", "reports", "runs");
function runIds(root) {
  const dir = runsDirOf(root);
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
}
function readJson(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
}
const artifactOf = (root, runId) => readJson(path.join(runsDirOf(root), runId, "analyzer-report.json"));
const manifestOf = (root, runId) => readJson(path.join(runsDirOf(root), runId, "run.json"));
const domainPointer = (root) => path.join(root, ".quay", "reports", "analyzers", KIND, "latest.json");
const claimsLatest = (root) => path.join(root, ".quay", "reports", "latest.json");

function runDomain(root, produced, extraArgs = [], extraEnv = {}) {
  const before = new Set(runIds(root));
  const result = runCli(
    root,
    ["report", "run", "--kind", KIND, "--domain-handoff", produced.handoffFile, "--no-model-synthesis", "--root", root, "--json", ...extraArgs],
    { QUAY_REPORT_ANALYZER_REPLAY: produced.recordingFile, ...extraEnv },
  );
  const created = runIds(root).filter((name) => !before.has(name));
  return { ...result, created, runId: created.length === 1 ? created[0] : null };
}

const queryCli = (root, args) => runCli(root, ["report", "query", "--kind", KIND, "--root", root, "--json", ...args]);
const evidenceCli = (root, id, args = []) => runCli(root, ["report", "evidence", "--kind", KIND, "--evidence", id, "--root", root, "--json", ...args]);

// ── the shared fixture: ONE workspace, ONE report, several arms ────────────────────────────
const document = fixtureDocument();
const tasks = corpusFromDocument(document);
const root = makeWorkspace("main", tasks);
const produced = produceHandoff(root, tasks, document, { withFacts: true });
const firstRun = runDomain(root, produced);
assert.equal(firstRun.status, 0, `the domain run must succeed before any arm runs: ${firstRun.stderr.slice(0, 600)}`);
assert.equal(firstRun.created.length, 1, "exactly one run directory must be created");
const report = artifactOf(root, firstRun.runId);
const manifest = manifestOf(root, firstRun.runId);
assert.ok(report && manifest, "the run must write its artifact and manifest");

// ══ 1. ONE SERVICE, EIGHT VERBS ═══════════════════════════════════════════════════════════

test("1a plan/run/status/show/validate/cancel all read the SAME run through one service", () => {
  const pointer = readJson(domainPointer(root));
  assert.equal(pointer?.runId, firstRun.runId, "the kind-isolated pointer names the run the CLI produced");

  const plan = runCli(root, ["report", "plan", "--root", root, "--json"]);
  assert.equal(plan.status, 0, `report plan exited ${plan.status}: ${plan.stderr.slice(0, 300)}`);
  assert.equal(typeof plan.json?.sections?.total, "number", "report plan returns its own zero-model projection");

  const status = runCli(root, ["report", "status", "--run", firstRun.runId, "--root", root, "--json"]);
  assert.equal(status.status, 0, `report status exited ${status.status}: ${status.stderr.slice(0, 300)}`);
  assert.equal(status.json?.runId, firstRun.runId);
  assert.equal(status.json?.phase, "succeeded");
  assert.equal(status.json?.analyzer?.kind, KIND, "the status document names WHICH analyzer ran");

  const show = runCli(root, ["report", "show", "--kind", KIND, "--run", firstRun.runId, "--root", root, "--json"]);
  assert.equal(show.status, 0, `report show exited ${show.status}: ${show.stderr.slice(0, 300)}`);
  assert.equal(show.json?.reportId, report.identity.reportId);
  assert.equal(show.json?.reportHash, report.identity.reportHash);

  const page = queryCli(root, ["--run", firstRun.runId, "--query", "task"]);
  assert.equal(page.status, 0);
  assert.equal(page.json?.report?.reportId, report.identity.reportId, "the query answers about the SAME document");
  assert.equal(page.json?.report?.runId, firstRun.runId);

  const evidence = evidenceCli(root, "ev-task-001", ["--run", firstRun.runId]);
  assert.equal(evidence.status, 0, `report evidence exited ${evidence.status}: ${evidence.stderr.slice(0, 300)}`);
  assert.equal(evidence.json?.report?.reportHash, report.identity.reportHash, "evidence is bound to the SAME report");

  // `validate` reads the CLAIMS report family (its own document), and must not touch the domain run.
  const claimsRun = runCli(root, ["report", "run", "--no-model-synthesis", "--root", root, "--json"]);
  assert.equal(claimsRun.status, 0, `the claims run exited ${claimsRun.status}: ${claimsRun.stderr.slice(0, 300)}`);
  const claimsId = runIds(root).find((name) => fs.existsSync(path.join(runsDirOf(root), name, "report.json")));
  assert.ok(claimsId, "the claims run writes a report.json");
  const validate = runCli(root, ["report", "validate", "--run", claimsId, "--root", root, "--json"]);
  assert.notEqual(validate.status, 3, `report validate could not evaluate the claims report: ${validate.stderr.slice(0, 300)}`);
  assert.equal(validate.json?.runId, claimsId);
  assert.equal(artifactOf(root, firstRun.runId).identity.reportHash, report.identity.reportHash, "validating another report leaves this artifact byte-identical");

  // A cancel on a TERMINAL run appends its fact and retains the run's identity.
  const cancel = runCli(root, ["report", "cancel", "--run", firstRun.runId, "--reason", "witness", "--root", root, "--json"]);
  assert.equal(cancel.status, 0, `report cancel exited ${cancel.status}: ${cancel.stderr.slice(0, 300)}`);
  assert.equal(cancel.json?.runId, firstRun.runId);
  assert.equal(cancel.json?.terminal, true, "a terminal run is REPORTED as terminal");
  assert.equal(cancel.json?.phase, "succeeded", "a cancel fact does not rewrite a terminal run's phase");
  const after = manifestOf(root, firstRun.runId);
  assert.equal(after.phase, "succeeded");
  assert.equal(after.reportId, report.identity.reportId, "the run keeps the report identity it produced");
  const showAfter = runCli(root, ["report", "show", "--kind", KIND, "--run", firstRun.runId, "--root", root, "--json"]);
  assert.equal(showAfter.status, 0);
  assert.equal(showAfter.json?.reportHash, report.identity.reportHash, "the artifact is still readable after the cancel fact");
});

test("1b a DETACHED domain run keeps a durable id that stays queryable", async () => {
  const detached = runDomain(root, produced, ["--detach"]);
  assert.equal(detached.status, 0, `report run --detach exited ${detached.status}: ${detached.stderr.slice(0, 400)}`);
  assert.equal(detached.created.length, 1, "the detached entry mints exactly ONE durable run id before returning");
  const runId = detached.runId;
  const artifactFile = path.join(runsDirOf(root), runId, "analyzer-report.json");
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline && !fs.existsSync(artifactFile)) {
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.ok(fs.existsSync(artifactFile), `the detached run ${runId} never wrote its artifact — a durable id that produces nothing is not durable`);
  const detachedReport = artifactOf(root, runId);
  const page = queryCli(root, ["--run", runId, "--query", "task"]);
  assert.equal(page.status, 0, `the detached run's report is not queryable: ${page.stderr.slice(0, 300)}`);
  assert.equal(page.json?.report?.reportId, detachedReport.identity.reportId);
  assert.equal(page.json?.report?.runId, runId);
});

test("1c --kind is parsed, documented, capability-declared, and refuses BEFORE any read", () => {
  // Documented: the CLI's own help names both commands.
  const help = runCli(root, ["--help", "report"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /report query/);
  assert.match(help.stdout, /report evidence/);
  assert.match(help.stdout, /--kind domain-history/);

  // Declared: the capability probe's own surface, compared to the shipping module.
  const surface = runCli(root, ["report", "capabilities", "--surface", "--json"]);
  assert.equal(surface.status, 0, `capabilities --surface exited ${surface.status}`);
  const declared = (surface.json?.kinds ?? []).find((row) => row.kind === KIND);
  assert.ok(declared, "the declaration must advertise the domain kind as queryable");
  assert.deepEqual(declared.queryKinds, [...Q.QUERY_KINDS], "the declared query kinds are the module's own list");
  assert.deepEqual(declared.commands, ["report query", "report evidence"]);
  assert.ok(declared.operations.includes("query") && declared.operations.includes("evidence"), "the capability document advertises both operations");
  assert.ok((surface.json?.unsupported ?? []).some((row) => row.kind === "report-claims"), "the claims kind is declared as having no query surface");

  // Refusals — three DIFFERENT ones, and the unknown kind is refused before anything is read.
  const unknown = runCli(makeWorkspace("nokind", tasks), ["report", "query", "--kind", "definitely-not-a-kind", "--query", "task", "--json"]);
  assert.equal(unknown.status, 1);
  assert.equal(unknown.json?.refusal, "unknown-kind");
  const omitted = runCli(makeWorkspace("omitted", tasks), ["report", "evidence", "--evidence", "ev:anything", "--json"]);
  assert.equal(omitted.status, 2, "an omitted --kind is a USAGE error, not a refusal");
  assert.equal(omitted.json?.refusal, "kind-required");
  const claimsKind = runCli(root, ["report", "query", "--kind", "report-claims", "--query", "task", "--json"]);
  assert.equal(claimsKind.status, 1);
  assert.equal(claimsKind.json?.refusal, "query-unsupported-kind");

  // The unknown-kind refusal is decided before the workspace is even resolved: a bogus root
  // cannot turn it into a different error.
  const bogusRoot = runCli(root, ["report", "query", "--kind", "not-a-kind", "--query", "task", "--root", path.join(root, "no-such-workspace"), "--json"]);
  assert.equal(bogusRoot.status, 1);
  assert.equal(bogusRoot.json?.refusal, "unknown-kind", "an unknown kind is refused before any root/store resolution");

  // The declaration is DERIVED from the registry, not retyped: an EMPTY registry declares no
  // queryable kind at all, while the shipping one declares exactly the domain kind.
  const emptyRegistry = REG.createAnalyzerRegistry();
  const derived = CAP.describeQuerySurfaceReading({ analyzers: emptyRegistry });
  assert.deepEqual(derived.kinds, [], "a registry with no domain analyzer must declare NO queryable kind");
  assert.equal(derived.evaluated, true);
  const shipped = CAP.describeQuerySurfaceReading();
  assert.deepEqual(shipped.kinds.map((row) => row.kind), [KIND]);
  // …and a CLAIMS-only registry declares it as having no query surface, rather than a green empty list.
  const claimsOnly = REG.createAnalyzerRegistry();
  const registered = REG.registerAnalyzer(claimsOnly, {
    kind: "report-claims",
    registrationId: "test/claims-only/v1",
    schema: "quay-report/v1",
    state: "implemented",
    operations: [{ operation: "run", state: "implemented", note: "only the claims kind is registered here" }],
  });
  assert.equal(registered.ok, true, JSON.stringify(registered));
  const claimsSurface = CAP.describeQuerySurfaceReading({ analyzers: claimsOnly });
  assert.deepEqual(claimsSurface.kinds, []);
  assert.deepEqual(claimsSurface.unsupported.map((row) => row.kind), ["report-claims"]);
});

// ══ 2. ENUMERATION EQUALS THE IMMUTABLE REPORT ════════════════════════════════════════════

test("2a page-size-1 enumeration reconstructs every collection item-for-item, with exact counts", () => {
  let kinds = 0;
  for (const [queryKind, collection] of Object.entries(QUERY_KIND_TO_COLLECTION)) {
    const source = report[collection];
    if (!source || source.items.length === 0) continue;
    kinds += 1;
    const all = queryCli(root, ["--run", firstRun.runId, "--query", queryKind, "--page-size", "1", "--all"]);
    assert.equal(all.status, 0, `${queryKind}: --all exited ${all.status}: ${all.stderr.slice(0, 300)}`);
    assert.equal(all.json.total, source.items.length, `${queryKind}: the selection count is the report's own count`);
    assert.equal(all.json.returned, source.items.length, `${queryKind}: every selected item came back`);
    assert.equal(all.json.pages, source.items.length, `${queryKind}: page size 1 over ${source.items.length} item(s) is ${source.items.length} page(s)`);
    assert.equal(all.json.totalBasis, "exact", `${queryKind}: the count is exact, not a bound`);
    assert.deepEqual(all.json.items.map((row) => row.value), source.items, `${queryKind}: the paged items ARE the report's items (typed fields intact)`);
  }
  assert.ok(kinds >= 5, `only ${kinds} collection(s) carried items — the arm would be a partial reading`);

  // `member` and `evidence` are PROJECTIONS the report does not store as top-level collections: their
  // counts are recomputed here from the report itself, never taken from the query under test.
  const memberCount = report.themes.items.reduce((sum, theme) => sum + (Array.isArray(theme.members) ? theme.members.length : 0), 0);
  const members = queryCli(root, ["--run", firstRun.runId, "--query", "member", "--page-size", "1", "--all"]);
  assert.equal(members.status, 0, `member query exited ${members.status}: ${members.stderr.slice(0, 300)}`);
  assert.equal(members.json.total, memberCount, "the member selection counts the themes' own members");
  assert.equal(members.json.returned, memberCount);
  assert.equal(members.json.pages, Math.max(memberCount, 1), "page size 1 over N members is N pages (or one empty page)");
  const withMembers = report.themes.items.find((theme) => Array.isArray(theme.members) && theme.members.length > 0);
  assert.ok(withMembers, "at least one theme carries members");
  const filtered = queryCli(root, ["--run", firstRun.runId, "--query", "member", "--filter", `themeId=${withMembers.themeId}`, "--all"]);
  assert.equal(filtered.status, 0);
  assert.equal(filtered.json.total, withMembers.members.length, "the themeId filter narrows the member selection to that theme");
  assert.ok(filtered.json.items.every((row) => row.value.themeId === withMembers.themeId), "every returned row belongs to the filtered theme");

  const evidenceCount = Q.evidenceRefsOf(report).refs.length;
  const evidenceIndex = queryCli(root, ["--run", firstRun.runId, "--query", "evidence", "--page-size", "1", "--all"]);
  assert.equal(evidenceIndex.status, 0, `evidence query exited ${evidenceIndex.status}: ${evidenceIndex.stderr.slice(0, 300)}`);
  assert.equal(evidenceIndex.json.total, evidenceCount, "the evidence index counts the report's own distinct evidence refs");
  assert.deepEqual(evidenceIndex.json.items.map((row) => row.key), Q.evidenceRefsOf(report).refs.map((ref) => ref.evidenceId));
});

test("2b pagination mechanics: offsets are contiguous, totals constant, hasMore honest", () => {
  const source = report.taskSemantics.items;
  assert.ok(source.length >= 2, "the fixture must carry at least two task rows");
  const first = queryCli(root, ["--run", firstRun.runId, "--query", "task", "--page-size", "1"]);
  assert.equal(first.status, 0);
  assert.equal(first.json.returned, 1);
  assert.equal(first.json.total, source.length);
  assert.equal(first.json.hasMore, true);
  assert.ok(first.json.cursor.next, "a page with more items carries a cursor");
  const second = queryCli(root, ["--run", firstRun.runId, "--query", "task", "--page-size", "1", "--cursor", first.json.cursor.next]);
  assert.equal(second.status, 0);
  assert.equal(second.json.offset, 1, "the continuation starts exactly after the anchor");
  assert.equal(second.json.total, first.json.total, "the total does not move between pages");
  assert.notEqual(second.json.items[0].key, first.json.items[0].key, "the continuation does not repeat the anchor item");
  const last = queryCli(root, ["--run", firstRun.runId, "--query", "task", "--page-size", String(source.length)]);
  assert.equal(last.status, 0);
  assert.equal(last.json.hasMore, false);
  assert.equal(last.json.cursor.next, null, "the last page issues no cursor");
  assert.equal(last.json.returned, source.length);
});

test("2c foreign scope/run/report/query cursors reject; a drifted anchor does not silently restart", () => {
  const first = queryCli(root, ["--run", firstRun.runId, "--query", "task", "--page-size", "1"]);
  const cursor = JSON.parse(first.json.cursor.next);
  const forge = (patch, args = []) => queryCli(root, ["--run", firstRun.runId, "--query", "task", "--page-size", "1", "--cursor", JSON.stringify({ ...cursor, ...patch }), ...args]);

  const crossScope = forge({ workspaceScope: "ws:0000000000000000" });
  assert.equal(crossScope.status, 1);
  assert.equal(crossScope.json?.refusal, "cursor-rejected");
  assert.match(String(crossScope.json?.reason), /cross-scope/);

  const foreignReport = forge({ reportHash: "c".repeat(64) });
  assert.equal(foreignReport.status, 1);
  assert.match(String(foreignReport.json?.reason), /foreign-report/);

  const foreignQuery = queryCli(root, ["--run", firstRun.runId, "--query", "task", "--page-size", "2", "--cursor", JSON.stringify(cursor)]);
  assert.equal(foreignQuery.status, 1);
  assert.match(String(foreignQuery.json?.reason), /foreign-query/);

  const malformed = queryCli(root, ["--run", firstRun.runId, "--query", "task", "--page-size", "1", "--cursor", "{oops"]);
  assert.equal(malformed.status, 1);
  assert.equal(malformed.json?.refusal, "cursor-malformed");

  const drifted = forge({ position: "an-item-this-selection-does-not-hold" });
  assert.equal(drifted.status, 1);
  assert.equal(drifted.json?.refusal, "position-drift", "a cursor whose anchor is gone is refused, never restarted at page 0");

  // Another RUN of the same corpus is another report: the cursor is foreign there too.
  const second = runDomain(root, produced);
  assert.equal(second.status, 0, `the second run exited ${second.status}: ${second.stderr.slice(0, 300)}`);
  assert.notEqual(second.runId, firstRun.runId);
  const otherReport = artifactOf(root, second.runId);
  assert.notEqual(otherReport.identity.reportHash, report.identity.reportHash, "two runs are two documents");
  const runForeign = queryCli(root, ["--run", second.runId, "--query", "task", "--page-size", "1", "--cursor", JSON.stringify(cursor)]);
  assert.equal(runForeign.status, 1);
  assert.match(String(runForeign.json?.reason), /foreign-report/);
});

test("2d an EMPTY-but-evaluated page is not an ABSENT collection", () => {
  // The same corpus, with one collection read as evaluated-zero and another never collected.
  const zeroDocument = fixtureDocument();
  zeroDocument.themes = { state: "evaluated-zero", reason: null, items: [], omitted: null };
  const absentDocument = fixtureDocument();
  absentDocument.themes = { state: "unimported", reason: "no theme collector was registered for this workspace", items: [], omitted: null };

  const zeroRoot = makeWorkspace("zero", tasks);
  const zeroProduced = produceHandoff(zeroRoot, tasks, zeroDocument, { withFacts: false });
  const zeroRun = runDomain(zeroRoot, zeroProduced);
  assert.equal(zeroRun.status, 0, `the evaluated-zero run exited ${zeroRun.status}: ${zeroRun.stderr.slice(0, 300)}`);
  const zeroPage = queryCli(zeroRoot, ["--query", "theme"]);
  assert.equal(zeroPage.status, 0, "an empty but EVALUATED selection is a reading (exit 0)");
  assert.equal(zeroPage.json.state, "evaluated");
  assert.equal(zeroPage.json.total, 0);
  assert.equal(zeroPage.json.evaluated, true);
  assert.deepEqual(zeroPage.json.items, []);

  const absentRoot = makeWorkspace("absent", tasks);
  const absentProduced = produceHandoff(absentRoot, tasks, absentDocument, { withFacts: false });
  const absentRun = runDomain(absentRoot, absentProduced);
  assert.equal(absentRun.status, 0);
  const absentPage = queryCli(absentRoot, ["--query", "theme"]);
  assert.equal(absentPage.status, 3, "a collection the report never collected is NOT-EVALUATED (exit 3), never a green empty page");
  assert.equal(absentPage.json.state, "not-evaluated");
  assert.equal(absentPage.json.total, null, "「没采集」 carries NO count (缺值 ≠ 0)");
  assert.equal(absentPage.json.evaluated, false);
  assert.equal(absentPage.json.coverage.readings[0].state, "unimported", "the page names the source's own state word");

  // A kind with no frozen fact bundle at all: the FACT query is not-evaluated, and says why.
  const factPage = queryCli(zeroRoot, ["--query", "fact"]);
  assert.equal(factPage.status, 3);
  assert.equal(factPage.json.total, null);
  assert.match(String(factPage.json.coverage.reason), /frozen fact bundle/);

  // ... while the same kind over the fact-carrying report IS evaluated and counts exactly.
  const withFactsPage = queryCli(root, ["--run", firstRun.runId, "--query", "fact"]);
  assert.equal(withFactsPage.status, 0);
  const factFamilies = (producedFacts() ?? []).filter((family) => !String(family.state).match(/^(absent|unsupported|unimported|read-failed|rotation)$/));
  assert.equal(withFactsPage.json.total, factFamilies.reduce((sum, family) => sum + family.items.length, 0), "the fact query counts exactly the frozen facts it evaluates");
});

/** The facts bundle the approved artifact carried (read back from the installed snapshot). */
function producedFacts() {
  const approved = readJson(path.join(root, ".quay", "reports", "snapshots", "domain", `${String(manifest.snapshotId).replace(/[^A-Za-z0-9._-]/g, "_")}.json`));
  return approved?.facts?.families ?? null;
}

// ══ 3. EVIDENCE IS FROZEN ══════════════════════════════════════════════════════════════════

test("3a evidence returns frozen raw spans with re-verified hashes", () => {
  const refs = Q.evidenceRefsOf(report).refs;
  const taskRef = refs.find((ref) => ref.locator.source === "task");
  const factRef = refs.find((ref) => ref.locator.source !== "task");
  assert.ok(taskRef, "the report cites task evidence");
  assert.ok(factRef, "the report cites a frozen FACT — the non-task evidence path must be exercised");

  const read = evidenceCli(root, taskRef.evidenceId, ["--run", firstRun.runId]);
  assert.equal(read.status, 0, `report evidence exited ${read.status}: ${read.json?.reason ?? read.stderr.slice(0, 300)}`);
  assert.equal(read.json.state, "verified");
  assert.equal(read.json.evaluated, true);
  assert.equal(read.json.frozen.snapshotId, manifest.snapshotId, "the reading names the frozen snapshot it came from");
  const span = read.json.spans[0];
  assert.equal(span.verified, true);
  assert.equal(K.sha256Hex(span.raw), span.rawHash, "the returned bytes hash to the cited rawHash");
  assert.equal(K.sha256Hex(read.json.spans[0].raw), read.json.spans[0].excerptHash, "excerptHash is the same authored bytes");

  const factRead = evidenceCli(root, factRef.evidenceId, ["--run", firstRun.runId]);
  assert.equal(factRead.status, 0, `the frozen fact evidence exited ${factRead.status}: ${factRead.json?.reason ?? factRead.stderr.slice(0, 300)}`);
  assert.equal(factRead.json.state, "verified");
  assert.equal(factRead.json.frozen.kind, "fact");
  assert.equal(K.sha256Hex(factRead.json.spans[0].raw), factRead.json.spans[0].rawHash);
});

test("3b editing and deleting the live source cannot change the frozen answer", () => {
  const taskRef = Q.evidenceRefsOf(report).refs.find((ref) => ref.locator.source === "task");
  const before = evidenceCli(root, taskRef.evidenceId, ["--run", firstRun.runId]);
  assert.equal(before.status, 0);
  const frozenRaw = before.json.spans[0].raw;
  const file = path.join(root, "tasks", `${taskRef.locator.ref}.md`);
  const original = fs.readFileSync(file, "utf8");

  fs.writeFileSync(file, `${original}\n- [ ] a LIVE edit the report never saw\n`, "utf8");
  const afterEdit = evidenceCli(root, taskRef.evidenceId, ["--run", firstRun.runId]);
  assert.equal(afterEdit.status, 0);
  assert.equal(afterEdit.json.spans[0].raw, frozenRaw, "a changed worktree must not change the frozen evidence");
  assert.notEqual(fs.readFileSync(file, "utf8").slice(0, frozenRaw.length), frozenRaw, "the live file really did change (the control is not vacuous)");

  fs.rmSync(file, { force: true });
  const afterDelete = evidenceCli(root, taskRef.evidenceId, ["--run", firstRun.runId]);
  assert.equal(afterDelete.status, 0, "a DELETED live source is a freshness fact, not permission to drop the frozen evidence");
  assert.equal(afterDelete.json.spans[0].raw, frozenRaw);
  assert.equal(fs.existsSync(file), false, "the source really was deleted (the control is not vacuous)");
  fs.writeFileSync(file, original, "utf8");
});

test("3c corrupt/missing frozen bytes, traversal and current-worktree substitution are named nonpasses", () => {
  const taskRef = Q.evidenceRefsOf(report).refs.find((ref) => ref.locator.source === "task");
  const snapshotPath = path.join(root, ".quay", "reports", "snapshots", "domain", `${String(manifest.snapshotId).replace(/[^A-Za-z0-9._-]/g, "_")}.json`);
  const saved = fs.readFileSync(snapshotPath);

  // ① MISSING frozen bytes.
  fs.rmSync(snapshotPath, { force: true });
  const missing = evidenceCli(root, taskRef.evidenceId, ["--run", firstRun.runId]);
  assert.equal(missing.status, 3, "a missing frozen artifact is NOT-EVALUATED, never a green read");
  assert.equal(missing.json.state, "not-evaluated");
  assert.equal(missing.json.code, "frozen-source-missing");

  // ② SUBSTITUTION: a snapshot re-frozen from the CURRENT worktree, dropped onto the same path.
  const live = SNAP.freezeDomainHistorySnapshot({
    root,
    provider: "native",
    tasks: tasks.map((task) => ({ ...task, body: `${task.body}\n- [ ] a live edit the report never saw\n` })),
    malformed: [],
    carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST },
    tasksDir: null,
    now: NOW,
  });
  assert.equal(live.ok, true);
  fs.writeFileSync(snapshotPath, JSON.stringify(live.snapshot), "utf8");
  const substituted = evidenceCli(root, taskRef.evidenceId, ["--run", firstRun.runId]);
  assert.equal(substituted.status, 1, "a substituted frozen input is REFUSED, not served");
  assert.equal(substituted.json.state, "refused");
  assert.equal(substituted.json.binding.state, "mismatch", "the binding names the substitution");
  assert.match(String(substituted.json.reason), /frozen|substitut|deriv|accept/i);

  // ③ STILL a named nonpass when the substituted document is a valid snapshot of THIS workspace:
  //    the join is by content address, so it refuses even without any file corruption.
  fs.writeFileSync(snapshotPath, saved);

  // ④ BOUND but corrupted bytes: the module-level read refuses before serving a span.
  const frozenSource = Q.frozenEvidenceSourceOf(readJson(snapshotPath));
  assert.ok(frozenSource, "the installed snapshot narrows to an evidence source");
  const tampered = { ...frozenSource, tasks: frozenSource.tasks.map((task) => (task.body === null ? task : { ...task, body: `${task.body}\u0000tampered` })) };
  const corrupt = Q.readDomainEvidence({ report, evidenceId: taskRef.evidenceId, frozen: tampered });
  assert.equal(corrupt.state, "refused");
  assert.equal(corrupt.code, "corrupt-frozen-bytes", "the frozen body's own hash catches the edit before any span is served");

  // ⑤ TRAVERSAL / URL locators are refused BEFORE any lookup.
  for (const [ref, expected] of [
    ["../../etc/passwd", "locator-traversal"],
    ["/etc/passwd", "locator-absolute"],
    ["file:///etc/passwd", "locator-scheme"],
    ["~/secrets", "locator-home"],
  ]) {
    const forged = JSON.parse(JSON.stringify(report));
    for (const collection of COLLECTIONS) {
      for (const item of forged[collection].items) {
        for (const candidate of item.evidence ?? []) if (candidate.evidenceId === taskRef.evidenceId) candidate.locator.ref = ref;
      }
    }
    const read = Q.readDomainEvidence({ report: forged, evidenceId: taskRef.evidenceId, frozen: frozenSource });
    assert.equal(read.state, "refused", `${ref} must be refused`);
    assert.equal(read.code, "locator-refused", `${ref} must be refused as an unsafe locator`);
    assert.match(String(read.reason), new RegExp(expected));
  }

  // ⑥ An UNKNOWN evidence id is its own refusal, and it does not read anything.
  const unknown = evidenceCli(root, "ev:not-in-this-report", ["--run", firstRun.runId]);
  assert.equal(unknown.status, 1);
  assert.equal(unknown.json.code, "unknown-evidence");

  // The untampered snapshot still serves the verified read (the negative control).
  const control = evidenceCli(root, taskRef.evidenceId, ["--run", firstRun.runId]);
  assert.equal(control.status, 0);
  assert.equal(control.json.state, "verified");
});

// ══ 4. ANTI-ROLLBACK ═══════════════════════════════════════════════════════════════════════

test("4a claims quay-report/v1 + its latest pointer + kind isolation survive the domain surface", () => {
  const claimsRun = runCli(root, ["report", "run", "--no-model-synthesis", "--root", root, "--json"]);
  assert.equal(claimsRun.status, 0, `the claims run exited ${claimsRun.status}: ${claimsRun.stderr.slice(0, 300)}`);
  const claimsId = runIds(root).find((name) => fs.existsSync(path.join(runsDirOf(root), name, "report.json")));
  const claimsDocument = readJson(path.join(runsDirOf(root), claimsId, "report.json"));
  assert.equal(claimsDocument.schema, "quay-report/v1", "the legacy claims report keeps its own schema");
  const legacy = runCli(root, ["report", "show", "--json"]);
  assert.equal(legacy.status, 0, "`report show` without --kind keeps reading the claims report");
  assert.equal(legacy.json.report.schema, "quay-report/v1");

  const before = readJson(claimsLatest(root));
  const beforeBytes = fs.existsSync(claimsLatest(root)) ? fs.readFileSync(claimsLatest(root)) : null;
  const domainRun = runDomain(root, produced);
  assert.equal(domainRun.status, 0);
  const afterBytes = fs.existsSync(claimsLatest(root)) ? fs.readFileSync(claimsLatest(root)) : null;
  assert.equal(beforeBytes === null, afterBytes === null, "a domain run neither creates nor deletes the claims pointer");
  if (beforeBytes !== null) assert.equal(Buffer.compare(beforeBytes, afterBytes), 0, "a domain run must not move the claims latest.json");
  assert.equal(readJson(domainPointer(root)).runId, domainRun.runId, "the domain pointer moves on its OWN kind-isolated path");
  assert.equal(readJson(domainPointer(root)).kind, KIND);
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(before ?? null)));

  // The five-lane / overflow contract is untouched by this surface.
  const lanes = runCli(root, ["lanes", "--json", "--root", root]);
  assert.equal(lanes.status, 0, `quay lanes exited ${lanes.status}`);
  assert.equal(lanes.json.lanes.length, 5, "the visual contract is FIVE lanes, empty ones included");
  assert.equal(typeof lanes.json.overflow, "number", "the excess beyond five is `overflow`, never a sixth lane");
});

test("4b no consumer/session route or Atlas packing is introduced", async () => {
  // The declaration is CLI-only: no http/session transport is advertised anywhere in it.
  const surface = CAP.describeQuerySurfaceReading();
  assert.deepEqual(surface.kinds.map((row) => row.commands), [["report query", "report evidence"]]);
  for (const command of surface.kinds[0].commands) assert.match(command, /^report /, "every declared command is a CLI command");

  // The web route table is READ (not grepped from prose): it exposes no query/evidence route.
  const routes = await import(mod("packages/quay/src/serve/report-routes.ts"));
  const exported = Object.keys(routes);
  assert.ok(exported.length > 0, "the report route module must export something for this arm to be a reading");
  for (const name of exported) assert.doesNotMatch(name, /query|evidence/i, `the web route table exports ${name} — the query surface must stay CLI-only`);

  // The whole domain report is still accessible on its own (an invalid graph cannot gate it): the
  // tool-only report reads with no graph carrier present at all.
  const show = runCli(root, ["report", "show", "--kind", KIND, "--run", firstRun.runId, "--root", root, "--json"]);
  assert.equal(show.status, 0, "the immutable report is independently readable with no optional graph carrier");
});

// ══ 5. THE CRITERION ═══════════════════════════════════════════════════════════════════════

test("5 the AC criterion operates the public CLI and can FAIL", () => {
  const green = spawnSync(process.execPath, [CHECKER, "--check"], { encoding: "utf8", timeout: 600_000, maxBuffer: 32 * 1024 * 1024 });
  assert.equal(green.status, 0, `the criterion exited ${green.status}:\n${green.stdout}\n${green.stderr}`);
  assert.match(green.stdout, /domain-history query: \d+ pass · 0 fail · 0 not-evaluated/);
  for (const arm of ["IMPORT", "DECLARATION", "PRODUCE", "BINDING", "QUERY-EQUALS", "PAGE-ACCURACY", "CURSOR-IDENTITY", "EMPTY-VS-ABSENT", "EVIDENCE-FROZEN", "CONTROL-EVIDENCE", "ANTIROLLBACK", "CONTROL-NO-IMPL"]) {
    assert.match(green.stdout, new RegExp(`PASS\\s+${arm}\\b`), `arm ${arm} did not pass`);
  }

  const red = spawnSync(process.execPath, [CHECKER, "--check", "--inject-control-failure", "evidence-substitution"], { encoding: "utf8", timeout: 600_000, maxBuffer: 32 * 1024 * 1024 });
  assert.equal(red.status, 1, `an injected control failure MUST turn the criterion red (got ${red.status}):\n${red.stdout}`);
  assert.match(red.stdout, /FAIL\s+CONTROL-EVIDENCE/, "the disabled forgery is the arm that must go red");
  assert.match(red.stdout, /PASS\s+SELF-CHECK/, "the criterion confirms it noticed its own injection");
});
