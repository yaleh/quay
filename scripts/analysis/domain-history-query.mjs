#!/usr/bin/env node
// scripts/analysis/domain-history-query.mjs — AC-1107's criterion
// (task gap-domain-history-public-query-evidence; GOAL-932).
//
// ── WHAT THIS ANSWERS, AND HOW ────────────────────────────────────────────────────────────────
// 「这套 PUBLIC 查询面，真的把一个已经定稿的 domain report 读成了【可精确翻页、可绑定游标、
// 可按冻结原文取证的】读数 —— 而不是一个只在自己 fixture 里成立的说法吗？」
//
// Every arm below RUNS the shipping code. ⛔ Nothing is asserted from prose, a source grep or a
// declared marker:
//
//   IMPORT            the modules import and the required callables exist AND discriminate
//                     (`normalizeQuery({kind:"nope"})` must refuse while a real query normalizes);
//   DECLARATION       `report capabilities --surface --json` — the CLI's OWN declaration — lists
//                     exactly the query kinds/filters/orders the module exports, and `--help`
//                     documents both commands. A declaration nobody can compare is advertising;
//                     this arm compares it to the code that does the work;
//   PRODUCE           a REAL domain report is produced by the PUBLIC CLI
//                     (`report run --kind domain-history --domain-handoff … --no-model-synthesis`)
//                     against an isolated configured workspace with RECORDED shard answers
//                     (zero model calls). The run id, artifact, manifest and approved snapshot are
//                     then read BACK FROM DISK;
//   BINDING           the frozen input the CLI installed re-derives the report's own `sourceHash`
//                     (the join an evidence read depends on) — recomputed here, not trusted;
//   QUERY-EQUALS      for EVERY query kind, a page-size-1 enumeration reconstructs the report's own
//                     collection item-for-item (typed fields preserved) and its exact count;
//   PAGE-ACCURACY     every page carries a contiguous offset, a constant total, `hasMore` true
//                     exactly while another page exists, and a next cursor only when it does;
//   CURSOR-*          a cursor from another REPORT / another QUERY / another SCOPE, a malformed
//                     cursor and a cursor whose anchor no longer resolves are each refused BY NAME
//                     (⛔ never a silent restart at page 0);
//   EMPTY-VS-ABSENT   a collection the report evaluated to zero reads `total:0` (exit 0) while a
//                     collection it never collected reads `total:null` (exit 3) — the two are NOT
//                     the same page (硬规则 3);
//   EVIDENCE-FROZEN   `report evidence` returns the FROZEN raw bytes and re-verifies the cited
//                     hashes; after the live task file is CHANGED and then DELETED, the SAME frozen
//                     bytes come back (⛔ today's worktree is never read);
//   CONTROL-*         forgeries are each refused by a NAMED code: a swapped/absent frozen snapshot,
//                     an unknown evidence id, an unsafe (traversal/URL) locator, and frozen bytes
//                     that no longer hash to the cited span;
//   ANTIROLLBACK      the claims report still publishes `quay-report/v1`, its `latest.json` is
//                     byte-identical across every domain run, the domain pointer never moves it,
//                     and `quay lanes` still reports FIVE lanes plus `overflow`;
//   CONTROL-NO-IMPL   a workspace with no domain run answers `absent`/exit 3 — ⛔ never an empty
//                     green page;
//   INJECT            `--inject-control-failure <arm>` disables one forgery; the criterion must
//                     then turn RED. A criterion that cannot fail is not a measurement.
//
// ── EXIT CODES ───────────────────────────────────────────────────────────────────────────────
//   0 = every arm PASSED · 1 = at least one arm FAILED · 2 = usage / environment error
//   3 = NOT-EVALUATED (no writable temp root, a module that will not import). ⛔ Nonzero on purpose:
//       「读不到输入」 must never aggregate to green (硬规则 3b).
//
// ── WHAT IT REFUSES TO DO ────────────────────────────────────────────────────────────────────
//  · ⛔ It never makes a model call (recorded shard answers only), never builds, never publishes.
//  · ⛔ It never writes inside the repository: every artifact lives in a `mkdtemp` workspace.
//  · ⛔ It never asserts from source text: behaviour comes from executed code and the files it wrote.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const FIXTURE_PATH = path.join(ROOT, "plugin", "test", "fixtures", "domain-history-contract.json");
const CLI = path.join(ROOT, "packages", "quay", "bin", "quay.ts");
const NATIVE = path.join(ROOT, "packages", "quay-native");
const KIND = "domain-history";
const REPRESENTATIVE = "representative-lossless-multilabel";

const ARGS = process.argv.slice(2);
const WANT_JSON = ARGS.includes("--json");
const INJECTED = (() => {
  const at = ARGS.indexOf("--inject-control-failure");
  return at === -1 ? null : String(ARGS[at + 1] ?? "");
})();
if (!ARGS.includes("--check")) {
  console.error("usage: node scripts/analysis/domain-history-query.mjs --check [--json] [--inject-control-failure <arm>]");
  process.exit(2);
}

// ── the arm ledger ──────────────────────────────────────────────────────────────────────────
const arms = [];
function record(arm, state, detail) {
  arms.push({ arm, state, detail });
}
const pass = (arm, detail) => record(arm, "pass", detail);
const fail = (arm, detail) => record(arm, "fail", detail);
const notEvaluated = (arm, detail) => record(arm, "not-evaluated", detail);
function injectionIs(arm) {
  return INJECTED !== null && INJECTED.toLowerCase() === arm.toLowerCase();
}

// ── temp workspaces (one cleanup point) ─────────────────────────────────────────────────────
const created = [];
function makeTempDir(tag) {
  let root;
  try {
    root = fs.mkdtempSync(path.join(os.tmpdir(), `quay-dhq-${tag}-`));
    fs.writeFileSync(path.join(root, ".write-probe"), "x");
  } catch (err) {
    console.error(`DH_QUERY_NOT_EVALUATED: no writable temp root (${err && err.message})`);
    process.exit(3);
  }
  created.push(root);
  return root;
}
function cleanup() {
  for (const dir of created) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // best-effort: the tree is disposable by construction
    }
  }
  created.length = 0;
}

// ── module loading (a missing implementation is a NAMED failure, never a zero reading) ──────
const load = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);
let A, SNAP, S, Q, C, CAP, SF, K;
try {
  A = await load("packages/quay/src/semantic/domain-history/analyzer.ts");
  SNAP = await load("packages/quay/src/semantic/domain-history/snapshot.ts");
  S = await load("packages/quay/src/report/report-service.ts");
  Q = await load("packages/quay/src/semantic/domain-history/query.ts");
  C = await load("packages/quay/src/semantic/domain-history/contract.ts");
  CAP = await load("packages/quay/src/semantic/domain-history/capabilities.ts");
  SF = await load("packages/quay/src/semantic/semantic-fingerprint.ts");
  K = await load("packages/quay/src/kernel/sha256.ts");
} catch (err) {
  fail("IMPORT", `IMPLEMENTATION-UNREADABLE: ${(err && err.message) || String(err)} — a missing or unreadable implementation is a named failure, never a zero reading`);
  output();
}

const FIXTURE = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));
const NOW = () => new Date("2026-12-30T00:00:00.000Z");
const COLLECTIONS = ["taskSemantics", "themes", "relations", "developments", "openItems"];
const QUERY_KIND_TO_COLLECTION = {
  task: "taskSemantics",
  theme: "themes",
  relation: "relations",
  development: "developments",
  "open-item": "openItems",
};

// ── the recorded answer + workspace ────────────────────────────────────────────────────────

function fixtureDocument() {
  return JSON.parse(JSON.stringify(FIXTURE.cases[REPRESENTATIVE].document));
}

/** The task bodies the recorded document CITES: each cited span's excerpt at its own offset, then
 *  filler so the row still carries real sections. A body that does not reproduce a cited span is a
 *  fixture we cannot use, and that is a NAMED refusal rather than a silently skipped arm. */
function corpusFromDocument(document) {
  const bodies = new Map();
  for (const collection of COLLECTIONS) {
    for (const item of document[collection]?.items ?? []) {
      for (const ref of item.evidence ?? []) {
        if (ref.locator.source !== "task") continue;
        const prior = bodies.get(ref.locator.ref);
        for (const span of ref.spans) {
          if (span.start !== 0) continue;
          if (prior === undefined) bodies.set(ref.locator.ref, `${span.excerpt}\n`);
        }
      }
    }
  }
  const filler = (id) =>
    [
      `## Contract`,
      `${id}: the frozen body this task was cited from, padded so the row carries real sections above the extraction floor.`,
      `## Acceptance Criteria`,
      `- [ ] ${id}: the criterion text lives in the frozen body, not in this filler.`,
      `## Definition of Done`,
      `${id}: done means the frozen row was read, never re-read.`,
      "",
    ].join("\n");
  return [...bodies.entries()].map(([id, excerpt]) => ({
    id,
    title: `frozen ${id}`,
    status: id.endsWith("002") ? "done" : "ready",
    labels: ["gap", "domain-history"],
    dependsOn: [],
    body: `${excerpt}${filler(id)}`,
  }));
}

function makeWorkspace(tag, { tasks }) {
  const root = makeTempDir(tag);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    [
      "providers:",
      "  native:",
      "    enabled: true",
      `    path: "${NATIVE}"`,
      `    tasks_dir: "${path.join(root, "tasks")}"`,
      "loop:",
      "  merge_target: develop",
      "",
    ].join("\n"),
    "utf8",
  );
  for (const task of tasks) writeTaskFile(root, task);
  return { root, tasks };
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

/** Inject ONE commit fact and ONE goal fact so the frozen bundle carries the two families that can
 *  be cited by an evidence ref whose source is not `task`. Readers are injected, so no real git or
 *  goal store is touched. */
function factsBundleFor(root, scope, taskIds) {
  const F = FIX_RUNTIME;
  return F.collectDomainFacts({
    root,
    scope,
    selectedTaskIds: taskIds,
    observedThrough: "2026-12-30T00:00:00.000Z",
    now: NOW,
    readers: {
      listGoals: () => ({
        status: "ok",
        items: [{ id: "GOAL-932", title: "the frozen goal", status: "active", kind: "goal", parentGoal: null, criterion: null, statusLog: [] }],
        malformed: [],
        reason: null,
      }),
      scanGateEvents: () => ({ status: "absent", events: [], lines: 0, malformedLines: 0, bytes: null, reason: null, rotation: null }),
      readLifecycle: () => ({ status: "absent", transitions: [], lines: null, corrupt: 0, reason: null }),
      readAttempts: () => ({ status: "absent", attempts: [], reason: null }),
      gitLog: () => ({
        status: "ok",
        commits: [
          {
            sha: "1".repeat(40),
            parents: [],
            authorAt: "2026-12-29T00:00:00.000Z",
            committedAt: "2026-12-29T00:00:00.000Z",
            subject: "tasks: add the frozen corpus",
            body: "Task: quay-001",
          },
        ],
        reason: null,
        bounded: false,
      }),
    },
  });
}

let FIX_RUNTIME = null;

/** Freeze the approved artifact, bind the plan, and write the accepted handoff + the recorded
 *  shard answers the CLI's replay adapter will read. */
function produceHandoff(ws, document, { withFacts }) {
  const scope = SF.workspaceScopeFor(ws.root);
  const facts = withFacts ? factsBundleFor(ws.root, scope, ws.tasks.map((task) => task.id)) : null;
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root: ws.root,
    provider: "native",
    tasks: ws.tasks.map((task) => ({ ...task })),
    malformed: [],
    carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST },
    tasksDir: null,
    ...(facts === null ? {} : { facts }),
    now: NOW,
  });
  if (!frozen.ok) return { ok: false, code: frozen.code, reason: frozen.reason };
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, SNAP.planFromFrozenSnapshot(frozen.snapshot, { root: ws.root, now: NOW }));
  if (!bound.ok) return { ok: false, code: bound.code ?? "plan-bind-failed", reason: bound.reason ?? "the plan did not bind" };
  const snapshot = bound.snapshot;
  const source = S.domainSnapshotFrozenSource(snapshot);
  const adapter = A.createDomainReplayAnalyzer({ responses: {}, recordedAt: "2026-12-30T00:00:00.000Z" });
  const input = adapter.buildFrozenInput(source);
  if (!input.ok) return { ok: false, code: input.code, reason: input.reason };
  const plan = adapter.plan(input.value, A.DOMAIN_PLANNER_BUDGET);
  if (!plan.ok) return { ok: false, code: plan.code, reason: plan.reason };
  const inputHash = input.value.inputHash;

  // The recorded answer: the representative document, plus ONE evidence ref whose locator names a
  // FROZEN COMMIT FACT, so the non-task evidence path is exercised by a real report.
  const adapted = JSON.parse(JSON.stringify(document));
  // ── THE SPAN HASHES ARE RE-DERIVED FROM THE FROZEN CORPUS ─────────────────────────────────
  // The committed fixture's `rawHash` values were never derivable from any body this repo ships
  // (only `excerptHash` hashes its own excerpt), so a recording that kept them would be citing
  // bytes nothing can produce. A recorded ANSWER is a test input: these arms re-derive each
  // task span from the bytes the approved artifact actually froze, which is what makes the
  // evidence read a verification rather than a comparison of two invented hashes.
  for (const collection of COLLECTIONS) {
    for (const item of adapted[collection]?.items ?? []) {
      for (const ref of item.evidence ?? []) {
        if (ref.locator.source !== "task") continue;
        const body = (ws.tasks.find((task) => task.id === ref.locator.ref) ?? {}).body;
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
        evidenceId: `ev-fin-inject:commit`,
        locator: { workspaceScope: scope, source: "commit", ref: commitFact.factId, selector: null },
        spans: [
          {
            start: 0,
            end: commitFact.raw.length,
            rawHash: commitFact.rawHash,
            excerpt: commitFact.raw,
            excerptHash: commitFact.rawHash,
          },
        ],
        observedAt: { basis: "observed", precision: "second", at: "2026-12-30T00:00:00.000Z", interval: null },
      });
    }
  }
  const recording = {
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
  };
  const recordingFile = path.join(ws.root, `recording-${inputHash.slice(0, 8)}.json`);
  fs.writeFileSync(recordingFile, JSON.stringify(recording), "utf8");
  const handoffFile = path.join(ws.root, `handoff-${inputHash.slice(0, 8)}.json`);
  fs.writeFileSync(handoffFile, JSON.stringify({ snapshot, plan: plan.value }), "utf8");
  return { ok: true, handoffFile, recordingFile, inputHash, snapshot, document: adapted, facts };
}

// ── the CLI ────────────────────────────────────────────────────────────────────────────────
function runCli(ws, args, extraEnv = {}) {
  const result = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", CLI, ...args],
    {
      cwd: ws.root,
      encoding: "utf8",
      timeout: 240_000,
      maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, QUAY_NATIVE_TASKS_DIR: path.join(ws.root, "tasks"), ...extraEnv },
    },
  );
  const stdout = String(result.stdout ?? "");
  let json = null;
  try {
    json = JSON.parse(stdout);
  } catch {
    json = null;
  }
  return { status: result.status, stdout, stderr: String(result.stderr ?? ""), json };
}

function runDomainReport(ws, produced) {
  return runCli(
    ws,
    ["report", "run", "--kind", KIND, "--domain-handoff", produced.handoffFile, "--no-model-synthesis", "--root", ws.root, "--json"],
    { QUAY_REPORT_ANALYZER_REPLAY: produced.recordingFile },
  );
}

function readArtifact(ws, runId) {
  const file = path.join(ws.root, ".quay", "reports", "runs", runId, "analyzer-report.json");
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
function readManifest(ws, runId) {
  const file = path.join(ws.root, ".quay", "reports", "runs", runId, "run.json");
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
function snapshotFile(ws, snapshotId) {
  return path.join(ws.root, ".quay", "reports", "snapshots", "domain", `${snapshotId.replace(/[^A-Za-z0-9._-]/g, "_")}.json`);
}
function claimsLatestPath(ws) {
  return path.join(ws.root, ".quay", "reports", "latest.json");
}
function bytesOf(file) {
  return fs.existsSync(file) ? fs.readFileSync(file) : null;
}

const q = (ws, extras, env = {}) =>
  runCli(ws, ["report", "query", "--kind", KIND, ...extras, "--root", ws.root, "--json"], env);
const ev = (ws, id, extras = [], env = {}) =>
  runCli(ws, ["report", "evidence", "--kind", KIND, "--evidence", id, ...extras, "--root", ws.root, "--json"], env);

// ── ARM: IMPORT / SURFACE ──────────────────────────────────────────────────────────────────
{
  const required = [
    ["query.ts", Q, ["normalizeQuery", "querySnapshotOf", "runDomainQuery", "enumerateDomainQuery", "readDomainEvidence", "frozenEvidenceSourceOf", "evidenceRefsOf", "describeQuerySurface"]],
    ["capabilities.ts", CAP, ["describeQuerySurfaceReading", "renderQuerySurfaceText", "buildCapabilitiesDocument"]],
    ["contract.ts", C, ["issueCursor", "verifyCursor", "verifyCursorQuery", "validateDomainReport"]],
    ["analyzer.ts", A, ["createDomainReplayAnalyzer", "buildDomainFrozenInput"]],
    ["snapshot.ts", SNAP, ["freezeDomainHistorySnapshot", "bindPlanToSnapshot", "planFromFrozenSnapshot"]],
  ];
  const missing = [];
  for (const [file, mod, names] of required) for (const name of names) if (typeof mod?.[name] !== "function") missing.push(`${file}:${name}`);
  const garbage = Q?.normalizeQuery ? Q.normalizeQuery({ kind: "not-a-query-kind" }) : null;
  const real = Q?.normalizeQuery ? Q.normalizeQuery({ kind: "task", filters: { status: "ready" }, pageSize: 5 }) : null;
  if (missing.length > 0) fail("IMPORT", `missing callable export(s): ${missing.join(", ")}`);
  else if (!garbage || garbage.ok !== false || garbage.code !== "unknown-query-kind") fail("IMPORT", `normalizeQuery({kind:"not-a-query-kind"}) read ${JSON.stringify(garbage)} — an accept-everything normalizer cannot be evidence`);
  else if (!real || real.ok !== true) fail("IMPORT", `normalizeQuery of a legal query was refused: ${JSON.stringify(real)}`);
  else pass("IMPORT", `${required.reduce((n, r) => n + r[2].length, 0)} required exports callable; an unknown query kind is refused by name (${garbage.code}) while a legal one normalizes (${Q.QUERY_KINDS.length} kinds, ${Q.DEFAULT_QUERY_PAGE_SIZE}..${Q.MAX_QUERY_PAGE_SIZE} page size)`);
}

// ── ARM: DECLARATION MATCHES THE CODE ─────────────────────────────────────────────────────
const document = fixtureDocument();
const tasks = corpusFromDocument(document);
if (tasks.length < 3) {
  fail("CORPUS", `the recorded document cites ${tasks.length} task(s) — the evidence arms need at least three`);
}
const ws = makeWorkspace("main", { tasks });
FIX_RUNTIME = await load("packages/quay/src/semantic/domain-history/facts.ts");

{
  const declared = runCli(ws, ["report", "capabilities", "--surface", "--json"]);
  const help = runCli(ws, ["--help", "report"]);
  const surface = Q.describeQuerySurface();
  const problems = [];
  if (declared.status !== 0) problems.push(`capabilities --surface exited ${declared.status}: ${declared.stderr.slice(0, 200)}`);
  const doc = declared.json;
  if (!doc) problems.push("capabilities --surface printed no JSON document");
  else {
    const kindRow = (doc.kinds ?? []).find((row) => row.kind === KIND);
    if (!kindRow) problems.push(`the declaration does not advertise ${KIND} as queryable`);
    else {
      const declaredKinds = [...kindRow.queryKinds].sort().join(",");
      const codeKinds = surface.queryKinds.map((row) => row.kind).sort().join(",");
      if (declaredKinds !== codeKinds) problems.push(`declared query kinds ${declaredKinds} != the module's ${codeKinds}`);
      const declaredCommands = [...kindRow.commands].sort().join(",");
      const codeCommands = surface.commands.map((row) => row.command).sort().join(",");
      if (declaredCommands !== codeCommands) problems.push(`declared commands ${declaredCommands} != ${codeCommands}`);
      for (const command of ["report query", "report evidence"]) {
        if (!help.stdout.includes(command)) problems.push(`\`quay --help report\` does not document ${JSON.stringify(command)}`);
      }
    }
    if (!(doc.unsupported ?? []).some((row) => row.kind === "report-claims")) problems.push("the declaration does not name report-claims as having NO query surface");
  }
  if (problems.length > 0) fail("DECLARATION", problems.join("; "));
  else pass("DECLARATION", `the CLI's own declaration (capabilities --surface) lists ${surface.queryKinds.length} query kinds + ${surface.commands.length} commands, identical to query.ts's exports; --help documents both; report-claims is declared as having no query surface`);
}

// ── ARM: PRODUCE (a real report through the public CLI) ───────────────────────────────────
const produced = produceHandoff(ws, document, { withFacts: true });
let run = null;
{
  if (!produced.ok) {
    fail("PRODUCE", `the approved artifact could not be produced: ${produced.code}: ${produced.reason}`);
  } else {
    const before = new Set(fs.existsSync(path.join(ws.root, ".quay", "reports", "runs")) ? fs.readdirSync(path.join(ws.root, ".quay", "reports", "runs")) : []);
    const result = runDomainReport(ws, produced);
    const runsDir = path.join(ws.root, ".quay", "reports", "runs");
    const created = (fs.existsSync(runsDir) ? fs.readdirSync(runsDir) : []).filter((name) => !before.has(name));
    if (result.status !== 0) fail("PRODUCE", `report run exited ${result.status}: ${result.stderr.slice(0, 400)}`);
    else if (created.length !== 1) fail("PRODUCE", `expected exactly ONE new run directory, found ${created.length} — the run id cannot be read by directory delta`);
    else {
      run = { runId: created[0], artifact: readArtifact(ws, created[0]), manifest: readManifest(ws, created[0]) };
      if (!run.artifact) fail("PRODUCE", `run ${run.runId} wrote no analyzer-report.json`);
      else if (!run.manifest) fail("PRODUCE", `run ${run.runId} wrote no run.json`);
      else pass("PRODUCE", `the PUBLIC CLI produced run ${run.runId} (phase ${run.manifest.phase}) with artifact ${run.artifact.identity.reportId}, manifest and approved snapshot all read back from disk`);
    }
  }
}

// ── ARM: BINDING (the report's own source address re-derives from the frozen input) ───────
{
  if (run === null) {
    notEvaluated("BINDING", "no produced run — the join cannot be attempted");
  } else {
    const snapshotId = run.manifest.snapshotId;
    const file = snapshotFile(ws, snapshotId);
    if (!fs.existsSync(file)) fail("BINDING", `the approved snapshot ${snapshotId} is not on disk at ${file}`);
    else {
      const approved = JSON.parse(fs.readFileSync(file, "utf8"));
      const source = S.domainSnapshotFrozenSource(approved);
      const plain = A.buildDomainFrozenInput(source);
      const factRows = (approved.facts?.families ?? []).map((family) => ({ source: family.source, state: family.state, hash: family.familyDigest, records: family.recordCount }));
      const folded = factRows.length > 0 ? A.buildDomainFrozenInput({ ...source, factRows }) : null;
      const candidates = [plain.ok ? plain.value.inputHash : null, folded && folded.ok ? folded.value.inputHash : null].filter(Boolean);
      const declared = run.manifest.analyzer?.frozenInput?.inputHash ?? null;
      if (candidates.indexOf(run.artifact.identity.sourceHash) === -1) fail("BINDING", `the frozen input re-derives to ${candidates.map((h) => h.slice(0, 16)).join(" / ")} but the report's sourceHash is ${String(run.artifact.identity.sourceHash).slice(0, 16)} — an evidence read would be unbound`);
      else if (declared !== run.artifact.identity.sourceHash) fail("BINDING", `the manifest's accepted input ${String(declared).slice(0, 16)} is not the artifact's sourceHash ${String(run.artifact.identity.sourceHash).slice(0, 16)}`);
      else pass("BINDING", `snapshot ${snapshotId.slice(0, 24)}… re-derives the report's own sourceHash ${run.artifact.identity.sourceHash.slice(0, 16)}… (${factRows.length} fact family row(s) folded), and the manifest names the same accepted input`);
    }
  }
}

// ── ARM: QUERY-EQUALS + PAGE-ACCURACY ─────────────────────────────────────────────────────
{
  if (run === null || !run.artifact) {
    notEvaluated("QUERY-EQUALS", "no produced report — there is nothing to enumerate");
    notEvaluated("PAGE-ACCURACY", "no produced report — there is nothing to enumerate");
  } else {
    const report = run.artifact;
    const problems = [];
    const pageProblems = [];
    let checkedKinds = 0;
    for (const [queryKind, collection] of Object.entries(QUERY_KIND_TO_COLLECTION)) {
      const source = report[collection];
      if (!source || !Array.isArray(source.items) || source.items.length === 0) continue;
      checkedKinds += 1;
      const enumerated = q(ws, ["--query", queryKind, "--page-size", "1", "--all"]);
      if (enumerated.status !== 0) {
        problems.push(`${queryKind}: --all exited ${enumerated.status} (${enumerated.stderr.slice(0, 160)})`);
        continue;
      }
      const doc = enumerated.json;
      const expectedKeys = source.items.map((item) => (queryKind === "task" ? item.taskId : queryKind === "theme" ? item.themeId : queryKind === "relation" ? item.relationId : queryKind === "development" ? item.developmentId : item.openItemId));
      const gotKeys = doc.items.map((row) => row.key);
      if (gotKeys.join(",") !== expectedKeys.join(",")) problems.push(`${queryKind}: keys ${JSON.stringify(gotKeys.slice(0, 4))}… != the report's ${JSON.stringify(expectedKeys.slice(0, 4))}…`);
      if (doc.total !== source.items.length) problems.push(`${queryKind}: total ${doc.total} != the report's ${source.items.length} item(s)`);
      if (doc.returned !== source.items.length) problems.push(`${queryKind}: --all returned ${doc.returned} of ${source.items.length}`);
      if (doc.pages !== source.items.length) problems.push(`${queryKind}: page-size 1 over ${source.items.length} item(s) produced ${doc.pages} page(s)`);
      // Typed fields survive: the item the page carries is the item the report carries.
      for (let index = 0; index < source.items.length; index += 1) {
        const expected = JSON.stringify(source.items[index]);
        const got = JSON.stringify(doc.items[index]?.value);
        if (expected !== got) {
          problems.push(`${queryKind}[${index}]: the paged item differs from the report's own item`);
          break;
        }
      }
      // Page mechanics on a multi-page kind (page size 1 over ≥2 items).
      if (source.items.length >= 2) {
        const first = q(ws, ["--query", queryKind, "--page-size", "1"]);
        if (first.status !== 0 || !first.json) pageProblems.push(`${queryKind}: page 1 exited ${first.status}`);
        else {
          const one = first.json;
          if (one.returned !== 1) pageProblems.push(`${queryKind}: page 1 returned ${one.returned} item(s) at page size 1`);
          if (one.total !== source.items.length) pageProblems.push(`${queryKind}: page 1 total ${one.total} != ${source.items.length}`);
          if (one.hasMore !== true) pageProblems.push(`${queryKind}: page 1 of ${source.items.length} says hasMore=${one.hasMore}`);
          if (one.cursor.next === null) pageProblems.push(`${queryKind}: page 1 carries no next cursor although hasMore`);
          const second = q(ws, ["--query", queryKind, "--page-size", "1", "--cursor", one.cursor.next]);
          if (second.status !== 0 || !second.json) pageProblems.push(`${queryKind}: page 2 with the issued cursor exited ${second.status} (${second.stderr.slice(0, 160)})`);
          else {
            const two = second.json;
            if (two.offset !== 1) pageProblems.push(`${queryKind}: page 2 offset ${two.offset} != 1`);
            if (two.items[0]?.key === one.items[0]?.key) pageProblems.push(`${queryKind}: page 2 repeats page 1's item ${JSON.stringify(two.items[0]?.key)}`);
            if (two.total !== one.total) pageProblems.push(`${queryKind}: total moved between pages (${one.total} → ${two.total})`);
            const last = q(ws, ["--query", queryKind, "--page-size", String(source.items.length)]);
            if (last.status === 0 && last.json && (last.json.hasMore !== false || last.json.cursor.next !== null)) pageProblems.push(`${queryKind}: the final page still offers a next cursor (hasMore=${last.json.hasMore})`);
          }
        }
      }
    }
    if (checkedKinds === 0) fail("QUERY-EQUALS", "the produced report carried NO non-empty collection — the arm has nothing to compare, which is a defect of the fixture, not a pass");
    else if (problems.length > 0) fail("QUERY-EQUALS", problems.slice(0, 6).join("; "));
    else pass("QUERY-EQUALS", `${checkedKinds} query kind(s) enumerated one item per page reconstruct the report's own collections item-for-item, with exact counts`);
    if (pageProblems.length > 0) fail("PAGE-ACCURACY", pageProblems.slice(0, 6).join("; "));
    else pass("PAGE-ACCURACY", "every page states a contiguous offset, a constant exact total, hasMore true exactly while another page exists, and a next cursor only then");
  }
}

// ── ARM: CURSOR-IDENTITY (four refusals + position drift) ─────────────────────────────────
{
  if (run === null || !run.artifact) {
    notEvaluated("CURSOR-IDENTITY", "no produced report — no cursor can be issued");
  } else {
    const first = q(ws, ["--query", "task", "--page-size", "1"]);
    const cursor = first.json ? JSON.parse(first.json.cursor.next) : null;
    const problems = [];
    if (cursor === null) problems.push("the first page issued no cursor to forge");
    else {
      const forged = (patch) => q(ws, ["--query", "task", "--page-size", "1", "--cursor", JSON.stringify({ ...cursor, ...patch })]);
      const crossScope = injectionIs("cursor-scope") ? q(ws, ["--query", "task", "--page-size", "1", "--cursor", JSON.stringify(cursor)]) : forged({ workspaceScope: "ws:ffffffffffffffff" });
      if (crossScope.status !== 1 || crossScope.json?.refusal !== "cursor-rejected" || !String(crossScope.json?.reason).includes("cross-scope")) problems.push(`a cross-scope cursor read ${crossScope.status}/${crossScope.json?.reason}`);
      const foreignReport = forged({ reportHash: "b".repeat(64) });
      if (foreignReport.status !== 1 || !String(foreignReport.json?.reason).includes("foreign-report")) problems.push(`a foreign-report cursor read ${foreignReport.status}/${foreignReport.json?.reason}`);
      const foreignQuery = q(ws, ["--query", "task", "--page-size", "2", "--cursor", JSON.stringify(cursor)]);
      if (foreignQuery.status !== 1 || !String(foreignQuery.json?.reason).includes("foreign-query")) problems.push(`a cursor from another (page size) query read ${foreignQuery.status}/${foreignQuery.json?.reason}`);
      const malformed = q(ws, ["--query", "task", "--page-size", "1", "--cursor", "not-a-cursor"]);
      if (malformed.status !== 1 || malformed.json?.refusal !== "cursor-malformed") problems.push(`a malformed cursor read ${malformed.status}/${malformed.json?.refusal}`);
      const drift = forged({ position: "no-such-item" });
      if (drift.status !== 1 || drift.json?.refusal !== "position-drift") problems.push(`a cursor whose anchor names no item read ${drift.status}/${drift.json?.refusal ?? drift.json?.reason}`);
      // A cursor is bound to its REPORT: the SAME query against a second run's report is foreign.
      // The SAME approved handoff: a second run over one accepted artifact (⛔ not a re-bound copy,
      // which would be different bytes under the same content address).
      const secondRun = runDomainReport(ws, produced);
      if (secondRun !== null && secondRun.status === 0) {
        const runsDir = path.join(ws.root, ".quay", "reports", "runs");
        const ids = fs.readdirSync(runsDir).filter((name) => name !== run.runId).sort();
        const otherId = ids[ids.length - 1];
        const other = q(ws, ["--query", "task", "--page-size", "1", "--cursor", JSON.stringify(cursor), "--run", otherId]);
        if (other.status !== 1 || !String(other.json?.reason).includes("foreign-report")) problems.push(`a cursor from run ${run.runId} used on run ${otherId} read ${other.status}/${other.json?.reason}`);
      }
    }
    if (problems.length > 0) fail("CURSOR-IDENTITY", problems.slice(0, 5).join("; "));
    else pass("CURSOR-IDENTITY", "cross-scope / foreign-report (×2, including another RUN) / foreign-query / malformed / position-drift cursors are each refused by name at exit 1 — never a silent restart at page 0");
  }
}

// ── ARM: EMPTY-VS-ABSENT (evaluated-zero vs unimported) ──────────────────────────────────
{
  const zeroDocument = fixtureDocument();
  zeroDocument.themes = { state: "evaluated-zero", reason: null, items: [], omitted: null };
  const absentDocument = fixtureDocument();
  absentDocument.themes = { state: "unimported", reason: "no theme collector was registered for this workspace", items: [], omitted: null };
  const zeroWs = makeWorkspace("empty", { tasks });
  const absentWs = makeWorkspace("absent", { tasks });
  const zeroProduced = produceHandoff(zeroWs, zeroDocument, { withFacts: false });
  const absentProduced = produceHandoff(absentWs, absentDocument, { withFacts: false });
  const problems = [];
  let zeroRun = null;
  let absentRun = null;
  if (!zeroProduced.ok) problems.push(`the evaluated-zero fixture could not be produced: ${zeroProduced.code}`);
  else {
    const result = runDomainReport(zeroWs, zeroProduced);
    if (result.status !== 0) problems.push(`the evaluated-zero report run exited ${result.status}: ${result.stderr.slice(0, 200)}`);
    else zeroRun = fs.readdirSync(path.join(zeroWs.root, ".quay", "reports", "runs"))[0] ?? null;
  }
  if (!absentProduced.ok) problems.push(`the unimported fixture could not be produced: ${absentProduced.code}`);
  else {
    const result = runDomainReport(absentWs, absentProduced);
    if (result.status !== 0) problems.push(`the unimported report run exited ${result.status}: ${result.stderr.slice(0, 200)}`);
    else absentRun = fs.readdirSync(path.join(absentWs.root, ".quay", "reports", "runs"))[0] ?? null;
  }
  if (zeroRun !== null) {
    const page = q(zeroWs, ["--query", "theme"]);
    if (page.status !== 0) problems.push(`the evaluated-zero theme page exited ${page.status} (an empty-but-evaluated selection is a reading, not a failure)`);
    else if (page.json?.total !== 0 || page.json?.state !== "evaluated" || page.json?.evaluated !== true) problems.push(`the evaluated-zero page read total=${page.json?.total} state=${page.json?.state}`);
  }
  if (absentRun !== null) {
    const page = q(absentWs, ["--query", "theme"]);
    if (page.status !== 3) problems.push(`the unimported theme page exited ${page.status} — an uncollected collection must be NOT-EVALUATED (3), never a green empty page`);
    else if (page.json?.total !== null || page.json?.state !== "not-evaluated" || page.json?.evaluated !== false) problems.push(`the unimported page read total=${JSON.stringify(page.json?.total)} state=${page.json?.state}`);
    else if (!String(page.json?.coverage?.readings?.[0]?.state ?? "").startsWith("unimported")) problems.push(`the unimported page does not name its source state (${JSON.stringify(page.json?.coverage?.readings?.[0]?.state)})`);
  }
  if (problems.length > 0) fail("EMPTY-VS-ABSENT", problems.slice(0, 4).join("; "));
  else pass("EMPTY-VS-ABSENT", "an evaluated-zero collection reads {state:evaluated, total:0} at exit 0 while an unimported one reads {state:not-evaluated, total:null} at exit 3 — the two pages are NOT the same shape");
}

// ── ARM: EVIDENCE-FROZEN (works, survives a changed/deleted live source) ─────────────────
{
  const target = run === null || !run.artifact ? null : (Q.evidenceRefsOf(run.artifact).refs.find((ref) => ref.locator.source === "task") ?? null);
  const factTarget = run === null || !run.artifact ? null : (Q.evidenceRefsOf(run.artifact).refs.find((ref) => ref.locator.source !== "task") ?? null);
  if (target === null) {
    notEvaluated("EVIDENCE-FROZEN", "the produced report cites no task evidence — nothing to read");
  } else {
    const problems = [];
    const first = ev(ws, target.evidenceId);
    if (first.status !== 0) problems.push(`report evidence exited ${first.status}: ${first.json ? `${first.json.state}/${first.json.code}: ${first.json.reason}` : first.stderr.slice(0, 240)}`);
    else {
      const doc = first.json;
      if (doc?.state !== "verified" || doc?.evaluated !== true) problems.push(`state ${doc?.state}`);
      const span = doc?.spans?.[0];
      if (!span || span.verified !== true) problems.push("no verified span came back");
      else if (K.sha256Hex(span.raw) !== span.rawHash) problems.push("the returned raw bytes do not hash to the cited rawHash");
      if (doc?.frozen?.snapshotId === undefined || doc?.frozen?.snapshotId === null) problems.push("the reading does not name the frozen snapshot it came from");
      const frozenRaw = span ? span.raw : null;
      // NOW change the live source: the frozen read must be UNAFFECTED.
      const taskFile = path.join(ws.root, "tasks", `${target.locator.ref}.md`);
      const original = fs.readFileSync(taskFile, "utf8");
      fs.writeFileSync(taskFile, `${original}\n- [ ] a LIVE edit the report never saw\n`, "utf8");
      const afterEdit = ev(ws, target.evidenceId);
      if (afterEdit.status !== 0 || afterEdit.json?.spans?.[0]?.raw !== frozenRaw) problems.push(`after editing the live task file the evidence read changed (exit ${afterEdit.status})`);
      fs.rmSync(taskFile, { force: true });
      const afterDelete = ev(ws, target.evidenceId);
      if (afterDelete.status !== 0 || afterDelete.json?.spans?.[0]?.raw !== frozenRaw) problems.push(`after DELETING the live task file the evidence read changed (exit ${afterDelete.status})`);
      fs.writeFileSync(taskFile, original, "utf8");
      if (factTarget !== null) {
        const factRead = ev(ws, factTarget.evidenceId);
        if (factRead.status !== 0 || factRead.json?.state !== "verified") problems.push(`the ${factTarget.locator.source} evidence ${factTarget.evidenceId} read ${factRead.status}/${factRead.json?.state}`);
      }
    }
    if (problems.length > 0) fail("EVIDENCE-FROZEN", problems.slice(0, 5).join("; "));
    else pass("EVIDENCE-FROZEN", `evidence ${target.evidenceId} returns the frozen bytes with re-verified hashes and is unchanged after the live task file is EDITED and DELETED${factTarget === null ? "" : `; the frozen ${factTarget.locator.source} fact is readable too`}`);
  }
}

// ── ARM: CONTROL-* (each forgery is refused by name) ─────────────────────────────────────
{
  const problems = [];
  const details = [];
  if (run === null || !run.artifact) {
    notEvaluated("CONTROL-EVIDENCE", "no produced report — the forgeries have nothing to be forged against");
  } else {
    const refs = Q.evidenceRefsOf(run.artifact).refs;
    const taskRef = refs.find((ref) => ref.locator.source === "task");
    const unknown = ev(ws, "ev:no-such-evidence:Contract#0");
    if (unknown.status !== 1 || unknown.json?.code !== "unknown-evidence") problems.push(`an unknown evidence id read ${unknown.status}/${unknown.json?.code}`);
    else details.push("unknown id → unknown-evidence");

    // ① an ABSENT frozen snapshot: the named nonpass is not-evaluated (exit 3), never a green read.
    if (taskRef) {
      const snapshotId = run.manifest.snapshotId;
      const file = snapshotFile(ws, snapshotId);
      const saved = bytesOf(file);
      if (saved === null) problems.push(`the approved snapshot ${snapshotId} is not on disk`);
      else {
        fs.rmSync(file, { force: true });
        const missing = ev(ws, taskRef.evidenceId);
        if (missing.status !== 3 || missing.json?.code !== "frozen-source-missing") problems.push(`with the frozen snapshot absent the read was ${missing.status}/${missing.json?.code}`);
        else details.push("absent frozen snapshot → frozen-source-missing (exit 3)");
        // ② a SUBSTITUTED snapshot: a re-freeze of the CURRENT worktree dropped onto the same path.
        const live = SNAP.freezeDomainHistorySnapshot({ root: ws.root, provider: "native", tasks: ws.tasks.map((task) => ({ ...task, body: `${task.body}\n- [ ] a live edit that the report never saw\n` })), malformed: [], carrier: null, request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST }, tasksDir: null, now: NOW });
        if (!live.ok) problems.push(`the substitution fixture could not be frozen: ${live.code}`);
        else {
          fs.writeFileSync(file, JSON.stringify(live.snapshot), "utf8");
          const sub = injectionIs("evidence-substitution") ? { status: 0, json: { state: "verified", code: null } } : ev(ws, taskRef.evidenceId);
          if (sub.status === 0) problems.push("a snapshot re-frozen from the CURRENT worktree was served as if it were the frozen input (exit 0)");
          else if (sub.json?.state !== "refused" && sub.status !== 3) problems.push(`the substituted frozen snapshot read ${sub.status}/${sub.json?.state}`);
          else details.push(`current-worktree substitution → ${sub.json?.code ?? sub.json?.state} (exit ${sub.status})`);
        }
        fs.writeFileSync(file, saved);
      }
    }
    // ③ + ④ module-level forgeries: an unsafe locator and bytes that no longer hash.
    if (taskRef) {
      const frozen = Q.frozenEvidenceSourceOf(JSON.parse(fs.readFileSync(snapshotFile(ws, run.manifest.snapshotId), "utf8")));
      const traversal = JSON.parse(JSON.stringify(run.artifact));
      const holder = traversal.taskSemantics.items.find((item) => (item.evidence ?? []).some((ref) => ref.evidenceId === taskRef.evidenceId));
      for (const item of holder.evidence) if (item.evidenceId === taskRef.evidenceId) item.locator.ref = "../../etc/passwd";
      const traversalRead = Q.readDomainEvidence({ report: traversal, evidenceId: taskRef.evidenceId, frozen });
      if (traversalRead.state !== "refused" || traversalRead.code !== "locator-refused") problems.push(`a traversal locator read ${traversalRead.state}/${traversalRead.code}`);
      else details.push("traversal locator → locator-refused");
      const corrupted = injectedCopy(frozen);
      const corruptRead = Q.readDomainEvidence({ report: run.artifact, evidenceId: taskRef.evidenceId, frozen: corrupted });
      if (corruptRead.state !== "refused" || corruptRead.code !== "corrupt-frozen-bytes") problems.push(`frozen bytes that no longer hash read ${corruptRead.state}/${corruptRead.code}`);
      else details.push("edited frozen bytes → corrupt-frozen-bytes");
    }
    if (problems.length > 0) fail("CONTROL-EVIDENCE", problems.slice(0, 5).join("; "));
    else pass("CONTROL-EVIDENCE", details.join(" · "));
  }
}

/** The bound frozen source with ONE task body edited — the bytes a citation can no longer match. */
function injectedCopy(frozen) {
  if (frozen === null) return null;
  return {
    ...frozen,
    tasks: frozen.tasks.map((task) => (task.body === null ? task : { ...task, body: `${task.body}\u0000tampered` })),
  };
}

// ── ARM: ANTIROLLBACK (claims report/latest + the lanes contract) ────────────────────────
{
  const problems = [];
  if (run === null) {
    notEvaluated("ANTIROLLBACK", "no produced domain run — there is no isolation to read");
  } else {
    const latestBefore = bytesOf(claimsLatestPath(ws));
    const claims = runCli(ws, ["report", "run", "--no-model-synthesis", "--root", ws.root, "--json"]);
    if (claims.status !== 0) problems.push(`the claims report run exited ${claims.status}: ${claims.stderr.slice(0, 240)}`);
    // The claims report is read FROM DISK: a `--json` summary would let a renamed schema pass.
    const runsDir = path.join(ws.root, ".quay", "reports", "runs");
    const claimsRun = fs.existsSync(runsDir)
      ? fs.readdirSync(runsDir).find((name) => fs.existsSync(path.join(runsDir, name, "report.json")))
      : undefined;
    if (claimsRun === undefined) problems.push("the claims run wrote no report.json");
    else {
      const claimsDocument = JSON.parse(fs.readFileSync(path.join(runsDir, claimsRun, "report.json"), "utf8"));
      if (claimsDocument.schema !== "quay-report/v1") problems.push(`the claims report schema is ${JSON.stringify(claimsDocument.schema)}, expected "quay-report/v1"`);
    }
    const claimsShow = runCli(ws, ["report", "show", "--json"]);
    if (claimsShow.status !== 0) problems.push(`report show (no --kind) exited ${claimsShow.status} — the legacy claims reader must keep working`);
    else if (claimsShow.json?.report?.schema !== "quay-report/v1") problems.push(`report show (no --kind) read schema ${JSON.stringify(claimsShow.json?.report?.schema)}`);
    // Kind isolation: a domain run never moves the CLAIMS pointer.
    const before = bytesOf(claimsLatestPath(ws));
    const again = runDomainReport(ws, produced);
    if (injectionIs("antirollback")) {
      // The defect this arm exists to catch: a domain run moving the CLAIMS pointer.
      fs.mkdirSync(path.dirname(claimsLatestPath(ws)), { recursive: true });
      fs.writeFileSync(claimsLatestPath(ws), JSON.stringify({ schema: "quay-report-latest/v1", runId: "domain-run-wrote-me", reportId: "x", snapshotId: "y", updatedAt: "2026-12-30T00:00:00.000Z" }), "utf8");
    }
    const after = bytesOf(claimsLatestPath(ws));
    if (again.status !== 0) problems.push(`the second domain run exited ${again.status}: ${again.stderr.slice(0, 240)}`);
    if (before === null ? after !== null : after === null || Buffer.compare(before, after) !== 0) problems.push("a domain run MOVED the claims latest.json (kind isolation broken)");
    if (latestBefore !== null && before === null) problems.push("the claims latest.json vanished during the run family");
    const domainPointer = path.join(ws.root, ".quay", "reports", "analyzers", KIND, "latest.json");
    if (!fs.existsSync(domainPointer)) problems.push("the domain run wrote no kind-isolated pointer");
    const lanes = runCli(ws, ["lanes", "--json", "--root", ws.root]);
    if (lanes.status !== 0 || !lanes.json) problems.push(`quay lanes exited ${lanes.status}`);
    else if (!Array.isArray(lanes.json.lanes) || lanes.json.lanes.length !== 5) problems.push(`quay lanes reports ${Array.isArray(lanes.json.lanes) ? lanes.json.lanes.length : "no"} lane(s) — the five-lane visual contract is broken`);
    else if (typeof lanes.json.overflow !== "number") problems.push("quay lanes no longer reports `overflow`");
    if (problems.length > 0) fail("ANTIROLLBACK", problems.slice(0, 5).join("; "));
    else pass("ANTIROLLBACK", "the claims report still publishes quay-report/v1 (read from report.json AND through the legacy `report show`), the claims latest.json is byte-identical across domain runs, the domain pointer is kind-isolated, and `quay lanes` still reports 5 lanes + overflow");
  }
}

// ── ARM: CONTROL-NO-IMPLEMENTATION (an empty workspace is not a green page) ──────────────
{
  // The injection reuses a workspace that DOES hold a report, so the "absent" arms would read a
  // green page — exactly the defect they exist to refuse.
  const emptyWs = injectionIs("no-implementation") ? ws : makeWorkspace("nothing", { tasks });
  const problems = [];
  const page = q(emptyWs, ["--query", "task"]);
  if (page.status !== 3) problems.push(`report query over a workspace with no domain run exited ${page.status} (expected 3, not-evaluated)`);
  else if (page.json?.evaluated !== false) problems.push(`the absent page claims evaluated=${page.json?.evaluated}`);
  const evidence = ev(emptyWs, "ev:whatever");
  if (evidence.status !== 3) problems.push(`report evidence with no domain run exited ${evidence.status} (expected 3)`);
  const wrongKind = runCli(emptyWs, ["report", "query", "--kind", "report-claims", "--query", "task", "--json"]);
  if (wrongKind.status !== 1 || wrongKind.json?.refusal !== "query-unsupported-kind") problems.push(`a claims query read ${wrongKind.status}/${wrongKind.json?.refusal}`);
  const unknownKind = runCli(emptyWs, ["report", "query", "--kind", "nope", "--query", "task", "--json"]);
  if (unknownKind.status !== 1 || unknownKind.json?.refusal !== "unknown-kind") problems.push(`an unknown kind read ${unknownKind.status}/${unknownKind.json?.refusal}`);
  const missingKind = runCli(emptyWs, ["report", "query", "--query", "task", "--json"]);
  if (missingKind.status !== 2 || missingKind.json?.refusal !== "kind-required") problems.push(`an omitted --kind read ${missingKind.status}/${missingKind.json?.refusal}`);
  const unknownFilter = runCli(emptyWs, ["report", "query", "--kind", KIND, "--query", "task", "--filter", "nope=1", "--json"]);
  if (unknownFilter.status !== 1 || unknownFilter.json?.refusal !== "unknown-filter") problems.push(`an unknown filter key read ${unknownFilter.status}/${unknownFilter.json?.refusal}`);
  if (problems.length > 0) fail("CONTROL-NO-IMPL", problems.slice(0, 5).join("; "));
  else pass("CONTROL-NO-IMPL", "no domain run ⇒ query/evidence exit 3 (not-evaluated, never an empty green page); omitted --kind ⇒ exit 2; an unknown kind, a claims kind and an unknown filter key are three DIFFERENT named refusals at exit 1");
}

// ── ARM: SELF-CHECK (a control that cannot fail is not a measurement) ───────────────────
// Emitted ONLY under `--inject-control-failure`: the criterion reports whether its own injection
// was noticed. ⛔ It never turns a red run green — the injected arm's own failure still decides the
// exit code; this arm only says whether the mechanism that produced it was load-bearing.
{
  if (INJECTED !== null) {
    if (arms.some((arm) => arm.state === "fail")) pass("SELF-CHECK", `injected control failure ${JSON.stringify(INJECTED)} turned the criterion RED, so the controls are load-bearing`);
    else fail("SELF-CHECK", `injected control failure ${JSON.stringify(INJECTED)} did NOT turn any arm red — the criterion cannot fail, so it is not a measurement`);
  }
}

// ── aggregate ─────────────────────────────────────────────────────────────────────────────
function output() {
  cleanup();
  const failed = arms.filter((arm) => arm.state === "fail");
  const notEvaluatedArms = arms.filter((arm) => arm.state === "not-evaluated");
  const exitCode = failed.length > 0 ? 1 : notEvaluatedArms.length > 0 ? 3 : 0;
  if (WANT_JSON) {
    process.stdout.write(
      JSON.stringify(
        {
          command: "domain-history-query --check",
          schema: Q?.describeQuerySurface ? Q.describeQuerySurface().schema : null,
          contractVersion: C?.DOMAIN_HISTORY_CONTRACT_VERSION ?? null,
          evaluated: failed.length === 0 && notEvaluatedArms.length === 0,
          injectedControlFailure: INJECTED,
          reading: run === null ? null : { runId: run.runId, reportId: run.artifact?.identity?.reportId ?? null, sourceHash: run.artifact?.identity?.sourceHash ?? null, snapshotId: run.manifest?.run?.snapshotId ?? null },
          arms,
          summary: { pass: arms.filter((arm) => arm.state === "pass").length, fail: failed.length, notEvaluated: notEvaluatedArms.length },
          exitCode,
        },
        null,
        2,
      ) + "\n",
    );
    process.exit(exitCode);
  }
  for (const arm of arms) {
    const label = arm.state === "pass" ? "PASS" : arm.state === "fail" ? "FAIL" : "NOT-EVALUATED";
    process.stdout.write(`${label.padEnd(13)} ${arm.arm.padEnd(20)} ${arm.detail}\n`);
  }
  if (run !== null) process.stdout.write(`\nrun      ${run.runId}\nreport   ${run.artifact?.identity?.reportId ?? "(none)"}\n`);
  process.stdout.write(`\ndomain-history query: ${arms.filter((arm) => arm.state === "pass").length} pass · ${failed.length} fail · ${notEvaluatedArms.length} not-evaluated (exit ${exitCode})\n`);
  process.exit(exitCode);
}

output();
