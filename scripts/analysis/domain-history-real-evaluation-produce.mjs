#!/usr/bin/env node
// scripts/analysis/domain-history-real-evaluation-produce.mjs — the PRODUCER half of the
// real-project domain-history evaluation (GOAL-932 / AC-1108, task
// gap-domain-history-real-project-evaluation).
//
// ── WHAT THIS IS, AND WHAT IT IS NOT ─────────────────────────────────────────────────────────
// This script PERFORMS the paid evaluation: it reads declared real project stores through the
// shipping Provider connection, freezes an authority-aware snapshot, plans it (zero model calls),
// and then drives the PUBLIC CLI (`report run --kind domain-history …`) so the SHIPPING analyzer
// makes REAL model calls. Everything it records is a reading it obtained by running code.
//
// ⛔ It is NOT the criterion. `domain-history-real-evaluation.mjs --check` is the read-only
//    checker: it never calls a model, never writes evidence and never re-runs a production step.
//    Keeping the two files apart is what makes 「the checker was run」 distinguishable from
//    「the checker produced its own input」 (硬规则 4 推论三).
//
// ── WHAT IT WRITES, AND WHERE ────────────────────────────────────────────────────────────────
// Only into each project's AUTHORIZED RUNTIME LOCATION (`<root>/.quay/…`):
//   · the shipping runtime's own carriers — `.quay/reports/runs/<runId>/**`, the analyzer shard
//     cache `.quay/reports/analyzers/domain-history/shards/*.json` (each shard keeps the COMPLETE
//     raw reply text), the kind-isolated pointer and the frozen snapshot;
//   · one producer bundle per evaluation: `<root>/.quay/domain-history-evaluation/<id>-<stamp>/`
//     with `handoff.json`, `public-commands/*.json` (argv + exit + stdout/stderr verbatim) and
//     `producer.json` (the readings this script took).
// ⛔ It never edits a task or goal file, never moves `status`, and never touches another kind's
//    `latest.json` (the claims pointer digest is recorded BEFORE and AFTER every evaluation).
//
// ── WHY THE OUTPUT IS SHAPED THIS WAY ───────────────────────────────────────────────────────
// `producer.json` carries only readings that a THIRD PARTY can recompute: content addresses, the
// manifest, the artifact hash, the command transcripts' digests, per-shard replay results and the
// source-store digest. The checker re-derives every one of them from disk instead of trusting this
// file (see the checker's own header). Judgement calls (which sample is supported / adverse /
// unresolved) are NOT written here — they are the reviewer's, recorded in
// `docs/evidence/domain-history-real-evaluation.json`.
//
// Usage:
//   node scripts/analysis/domain-history-real-evaluation-produce.mjs --only <id>[,<id>]
//        [--dry-plan]        # freeze + plan only, ⛔ no model call, no run
//        [--out <file>]      # where the combined bundle index is written
//   Evaluation ids: wesep-js, plantuml-js, quay-cohort, quay-larger-plan
//
// Exit codes: 0 = every named evaluation produced its bundle; 1 = a named step failed; 2 = usage.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const CLI = path.join(ROOT, "packages", "quay", "bin", "quay.ts");
const PLUGIN_ROOT = path.join(ROOT, "plugin");
const KIND = "domain-history";
// ── THE ANSWER CONTRACT THIS PRODUCER ASKS FOR (task
//    gap-domain-history-compact-protocol-unreachable-on-run-path) ─────────────────────────────
// The compact contract (frozen reference catalog + token selection) shipped across six tasks and NO
// run could reach it: the plan was derived from the factory's v4 default and `report run` carried no
// protocol axis, so the recorded producer identity stayed `…-task-prompt/v4` + `…-task-codec/v2`.
// Declared ONCE here and passed to BOTH halves — the plan build and the `report run` argv — because
// the plan's shard hashes are built under it and a run that executed the other contract would be
// refused at prepare (`handoff-plan-mismatch`), ⛔ never silently re-planned.
const ANSWER_PROTOCOL = "compact";

const load = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);
const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");

// ── the DECLARED scope ───────────────────────────────────────────────────────────────────────
// Every field here is an ANALYSIS INPUT and is copied verbatim into the evidence, so a reader can
// tell 「which corpus did we actually select」 from 「which corpus was originally asked for」.
//
// The wesep request originally described a 32-task corpus. `all-tasks` over the CURRENT store is
// declared as such: if the store holds a different number today, that difference is DISCLOSED in
// the evidence as a scope change rather than forced back to 32 (Plan 1).
const EVALUATIONS = [
  {
    id: "wesep-js",
    role: "principal-requested-corpus",
    root: "/home/yale/work/wesep-js",
    selection: { mode: "all-tasks", roots: [], exclude: [], includeDependencies: false, depth: null },
    displayWindow: null,
    namespace: "v4.1flash",
    note: "the corpus the original west-of-seam request named (declared 32 tasks); selected as the CURRENT all-tasks set so a changed store is disclosed, never truncated to a remembered count",
  },
  {
    id: "plantuml-js",
    role: "real-small-project",
    root: "/home/yale/work/plantuml-js",
    selection: { mode: "all-tasks", roots: [], exclude: [], includeDependencies: false, depth: null },
    displayWindow: null,
    namespace: "v4.1flash-anthropic",
    note: "a second real project, small enough to evaluate whole under the configured budgets",
  },
  {
    id: "quay-cohort",
    role: "larger-quay-representative-evaluation",
    root: "/data/home/yale/work/quay",
    // A BOUNDED, DECLARED root set — not a hidden truncation and not a fabricated limit: the
    // GOAL-932 domain-history cohort is the subject this whole program is about. The rest of the
    // 3959-task store is planned separately (quay-larger-plan) and is ⛔ not run by default.
    selection: {
      mode: "roots",
      roots: [
        "gap-domain-history-contract-capabilities",
        "gap-domain-history-authority-aware-snapshot",
        "gap-domain-history-shared-report-runtime",
        "gap-domain-history-task-theme-synthesis",
        "gap-domain-history-goal-commit-attempt-facts",
        "gap-domain-history-identity-legacy-report-compat",
        "gap-domain-history-public-query-evidence",
        "gap-domain-history-real-project-evaluation",
        "gap-domain-history-production-execution-binding",
        "gap-domain-history-release-standalone-verification",
      ],
      exclude: [],
      includeDependencies: false,
      depth: null,
    },
    displayWindow: null,
    namespace: "v4.1flash",
    note: "the GOAL-932 cohort evaluated for real; the whole store (3959 tasks) is NOT launched — it is planned in quay-larger-plan",
  },
  {
    id: "quay-larger-plan",
    role: "larger-quay-representative-plan",
    root: "/data/home/yale/work/quay",
    // A LARGER, BOUNDED corpus with a DECLARED mechanical rule: every task id in the GOAL-9xx
    // program cohort (the lineage this domain-history program belongs to). The rule is expanded
    // against the store at production time and the EXPANDED id list is recorded, so the selection
    // is reproducible rather than remembered. The plan is the reading — ⛔ no paid run.
    selection: { mode: "roots", roots: [], rootRule: { prefix: "gap-goal9" }, exclude: [], includeDependencies: false, depth: null },
    displayWindow: null,
    namespace: "v4.1flash",
    dryPlanOnly: true,
    alsoAttemptWholeStore: true,
    note: "PLAN ONLY over the GOAL-9xx program cohort (all ids with the declared prefix); the WHOLE store (3959 tasks) is attempted separately and its refusal is recorded rather than worked around",
  },
];

/** THE ACCEPTED PLANNER BUDGET this evaluation declares. ⛔ NOT a blanket resource limit: it is an
 *  ANALYSIS INPUT (the budget an analysis is accepted under), and the planner still REFUSES any
 *  shard that does not fit it. The shipping DEFAULT (60k) is recorded separately in the evidence as
 *  the configured protection; on a real corpus the late-bound reduce can exceed it and is refused
 *  by name (`request-envelope-exceeded`) — which is exactly why this evaluation names its own
 *  accepted budget, well inside the configured role's 917k context window. */
const ACCEPTED_BUDGET = { contextTokens: 500_000, outputReserveTokens: 32_000, callOverheadTokens: 900, unitOverheadTokens: 0 };

const ARGS = process.argv.slice(2);
const flagValue = (name) => {
  const at = ARGS.indexOf(name);
  return at === -1 ? null : ARGS[at + 1] ?? null;
};
const onlyFlag = flagValue("--only");
const ONLY = onlyFlag === null ? null : new Set(onlyFlag.split(",").map((v) => v.trim()).filter(Boolean));
const DRY_PLAN = ARGS.includes("--dry-plan");
// ── PREFLIGHT / LAUNCH ARE SEPARATE ACTS (task gap-domain-history-q8-offline-readiness, leg 4) ─
// A PREFLIGHT is the zero-model reading (collect → freeze → plan). A LAUNCH spends money. A paid
// launch requires `--launch`; ⛔ the DEFAULT is the zero-model preflight, never a spend, and
// `--preflight --launch` is a contradiction refused by name.
const PREFLIGHT = ARGS.includes("--preflight");
const LAUNCH = ARGS.includes("--launch");
const ROOT_OVERRIDE = flagValue("--root");
const SELECTION_OVERRIDE = flagValue("--selection");
const OFFLINE_LAUNCHER = flagValue("--offline-launcher");
if (ARGS.includes("--help") || ARGS.includes("-h")) {
  process.stderr.write("usage: node scripts/analysis/domain-history-real-evaluation-produce.mjs [--only <id>[,<id>]] [--preflight | --launch] [--root <dir>] [--selection <all-tasks|roots>] [--offline-launcher <file>] [--dry-plan] [--out <file>]\n");
  process.exit(0);
}
if (PREFLIGHT && LAUNCH) {
  process.stderr.write("preflight-cannot-launch: --preflight records the zero-model plan; --launch spends model calls. They are different acts and cannot be one invocation.\n");
  process.exit(2);
}

// ── helpers ─────────────────────────────────────────────────────────────────────────────────

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, file);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

/** A content address over a directory's *.md files: `sha256` of sorted `<relpath>\0<sha256>` lines.
 *  This is the reading that proves the SOURCE STORE did not move — it is taken from the files
 *  themselves, ⛔ never from a marker the run wrote. A directory that does not exist reads `null`
 *  (「not evaluated」, never 「empty therefore unchanged」, 硬规则 6). */
function storeDigest(dir) {
  if (!fs.existsSync(dir)) return { state: "absent", dir, count: null, digest: null };
  const files = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else if (entry.isFile() && entry.name.endsWith(".md")) files.push(absolute);
    }
  };
  walk(dir);
  const rows = files.map((file) => `${path.relative(dir, file)}\u0000${sha256(fs.readFileSync(file))}`).sort();
  return { state: "evaluated", dir, count: files.length, digest: sha256(rows.join("\n")) };
}

/** The before/after reading of the SOURCE STORE. `changedFiles` is DERIVED from the two per-file
 *  maps (⛔ never asserted): the evaluation's write set is the diff, so 「nothing was modified」 is a
 *  reading a third party can re-check against the maps rather than a claim. */
function sourceStoreReading(before, after) {
  const changedFiles = [];
  for (const [label, b, a] of [
    ["tasks", before.tasks, after.tasks],
    ["goals", before.goals, after.goals],
  ]) {
    const beforeFiles = b.files ?? {};
    const afterFiles = a.files ?? {};
    for (const rel of new Set([...Object.keys(beforeFiles), ...Object.keys(afterFiles)])) {
      if (beforeFiles[rel] !== afterFiles[rel]) changedFiles.push(`${label}/${rel}`);
    }
  }
  return { tasksBefore: before.tasks, tasksAfter: after.tasks, goalsBefore: before.goals, goalsAfter: after.goals, changedFiles };
}

/** Run one PUBLIC CLI command and keep its verbatim stdout/stderr. */
function runCli(cwd, argv, { timeout = 1_800_000, env = {} } = {}) {
  const result = spawnSync(process.execPath, ["--no-warnings", CLI, ...argv], {
    cwd,
    encoding: "utf8",
    timeout,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, QUAY_PLUGIN_ROOT: PLUGIN_ROOT, ...env },
  });
  const stdout = String(result.stdout ?? "");
  const stderr = String(result.stderr ?? "");
  let json = null;
  try {
    json = JSON.parse(stdout);
  } catch {
    json = null;
  }
  return { argv, exit: result.status, signal: result.signal ?? null, stdout, stderr, json, stdoutSha256: sha256(stdout), stderrSha256: sha256(stderr) };
}

function recordCommand(bundleDir, name, executed) {
  const file = path.join(bundleDir, "public-commands", `${name}.json`);
  writeJson(file, {
    argv: [process.execPath, "--no-warnings", CLI, ...executed.argv],
    exit: executed.exit,
    signal: executed.signal,
    stdoutSha256: executed.stdoutSha256,
    stderrSha256: executed.stderrSha256,
    stdout: executed.stdout,
    stderr: executed.stderr,
  });
  return {
    name,
    file,
    sha256: sha256(fs.readFileSync(file)),
    argv: executed.argv,
    exit: executed.exit,
    stdoutSha256: executed.stdoutSha256,
  };
}

// ── the shipping modules (imported, never re-implemented) ────────────────────────────────────

const SNAP = await load("packages/quay/src/semantic/domain-history/snapshot.ts");
const CONTRACT = await load("packages/quay/src/semantic/domain-history/contract.ts");
const A = await load("packages/quay/src/semantic/domain-history/analyzer.ts");
const TA = await load("packages/quay/src/semantic/domain-history/task-analyzer.ts");
const TP = await load("packages/quay/src/semantic/domain-history/task-prompts.ts");
const TC = await load("packages/quay/src/semantic/domain-history/task-codec.ts");
const Q = await load("packages/quay/src/semantic/domain-history/query.ts");
const SVC = await load("packages/quay/src/report/report-service.ts");
const CS = await load("packages/quay/src/semantic/domain-history/collection-service.ts");
const RRS = await load("packages/quay/src/report/run-store/run-manifest.ts");
const { readAuthorityCarrier } = await load("packages/quay/src/report/report-snapshot.ts");
const { loadConfig } = await load("packages/quay/src/core/config.ts");
const { connectResolvedProvider } = await load("packages/quay/src/provider-connect.ts");

/** The source files whose bytes DEFINE this producer. Recorded so the checker can prove the
 *  evidence was produced by THIS implementation and not by an earlier one. */
const IMPLEMENTATION_SOURCES = [
  "packages/quay/src/semantic/domain-history/task-prompts.ts",
  "packages/quay/src/semantic/domain-history/task-codec.ts",
  "packages/quay/src/semantic/domain-history/task-analyzer.ts",
  "packages/quay/src/semantic/domain-history/analyzer.ts",
  "packages/quay/src/semantic/domain-history/snapshot.ts",
  "packages/quay/src/semantic/domain-history/contract.ts",
  "packages/quay/src/report/report-service.ts",
  "packages/quay/src/report/report-model-call.ts",
  "scripts/analysis/domain-history-real-evaluation.mjs",
];
function implementationDigest() {
  const rows = IMPLEMENTATION_SOURCES.map((rel) => `${rel}\u0000${sha256(fs.readFileSync(path.join(ROOT, rel)))}`);
  return { digest: sha256(rows.join("\n")), files: rows.map((row) => row.split("\u0000")[0]) };
}

// ── one evaluation ──────────────────────────────────────────────────────────────────────────

async function produce(spec) {
  const t0 = Date.now();
  const root = spec.root;
  const tasksDir = path.join(root, "tasks");
  const goalsDir = path.join(root, "goals");
  const runtimeRoot = path.join(root, ".quay");
  const claimsLatestFile = path.join(runtimeRoot, "reports", "latest.json");
  const claimsLatestBefore = fs.existsSync(claimsLatestFile) ? sha256(fs.readFileSync(claimsLatestFile)) : null;
  const sourceBefore = { tasks: storeDigest(tasksDir), goals: storeDigest(goalsDir) };

  // ── 1. read the REAL store through the shipping Provider connection ──────────────────────
  const cfg = loadConfig(root);
  const connected = await connectResolvedProvider(cfg, undefined);
  let rows;
  try {
    rows = await connected.client.taskList({ includeBody: true });
  } finally {
    await connected.client.close?.();
  }
  const ids = rows.tasks.map((task) => String(task.id));
  const carrier = readAuthorityCarrier(tasksDir, ids);

  // ── 2. freeze + plan (ZERO model calls) ─────────────────────────────────────────────────
  // A declared ROOT RULE is expanded against THIS store, and the expanded list is recorded: the
  // selection is a mechanical reading of the corpus, not a list copied from a previous session.
  const rule = spec.selection.rootRule ?? null;
  const declaredRoots = rule === null
    ? spec.selection.roots
    : ids.filter((taskId) => taskId.startsWith(String(rule.prefix))).sort();
  const request = {
    ...SNAP.DEFAULT_SNAPSHOT_REQUEST,
    mode: spec.selection.mode,
    roots: declaredRoots,
    exclude: spec.selection.exclude,
    includeDependencies: spec.selection.includeDependencies,
    depth: spec.selection.depth,
    displayWindow: spec.displayWindow,
  };
  // ── THE FACTFUL GENERATION (Q8 leg 4) ───────────────────────────────────────────────────
  // The producer froze the rows ALONE, so every family the analyzer's prompt prints read
  // `unimported` although `collectDomainFacts` existed. It now runs the SAME service the public
  // `report plan --kind domain-history` uses, so the producer and the public path cannot carry two
  // different corpora (⛔ no consumer-specific shortcut).
  const generated = CS.prepareDomainGeneration(SVC.defaultAnalyzerAdapters(), {
    root,
    provider: cfg.providers && cfg.providers.native ? "native" : null,
    tasks: rows.tasks,
    malformed: rows.malformed ?? [],
    carrier,
    request,
    reading: { pages: rows.paged ? rows.totalPages ?? null : 1, total: rows.total ?? rows.tasks.length, paged: rows.paged === true },
    tasksDir,
    ...(spec.facts === false ? { facts: false } : {}),
    budget: { ...ACCEPTED_BUDGET },
    answerProtocol: ANSWER_PROTOCOL,
  });
  if (!generated.ok) throw new Error(`${generated.stage} refused: ${generated.code}: ${generated.reason}`);
  const frozen = { ok: true, snapshot: generated.snapshot };
  // ── the Q2 plan BINDING, before anything can be handed over ─────────────────────────────
  // The handoff contract refuses an UNBOUND snapshot by name (`handoff-plan-unbound`): the
  // artifact must carry the accepted plan it was reviewed under. The binding is metadata — it
  // does not move the content address — and the SAME shipping binder produces it, so the
  // evidence's snapshot id and the runtime's expectation cannot be two different derivations.
  const claimsPlan = SNAP.planFromFrozenSnapshot(frozen.snapshot, { root });
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, claimsPlan);
  if (!bound.ok) throw new Error(`the Q2 plan did not bind: ${bound.code}: ${bound.reason} ${(bound.mismatches ?? []).slice(0, 3).join("; ")}`);
  let snapshot = bound.snapshot;
  // ── AN ALREADY-INSTALLED APPROVED INPUT IS AUTHORITATIVE ────────────────────────────────
  // The snapshot's content address excludes its clocks, so a second freeze of UNCHANGED content
  // addresses the SAME file with a DIFFERENT document — and the runtime refuses to overwrite an
  // approved input ("a DIFFERENT document is already installed under this address"). That refusal
  // is correct: the installed artifact is the approved input for this content. So the freeze is
  // REUSED rather than re-installed, and the reuse is DISCLOSED (⛔ never a silent re-freeze).
  const installPath = path.join(runtimeRoot, "reports", "snapshots", "domain", `${snapshot.snapshotId.replace(/[^A-Za-z0-9._-]/g, "_")}.json`);
  let approvedInput = { source: "fresh", frozenAt: snapshot.frozenAt ?? null, installedFile: installPath, installedExists: fs.existsSync(installPath) };
  if (fs.existsSync(installPath)) {
    const installed = readJson(installPath);
    if (installed?.snapshotId !== snapshot.snapshotId || installed?.manifestHash !== snapshot.manifestHash) {
      throw new Error(`the installed approved input at ${installPath} names ${JSON.stringify(installed?.snapshotId)}/${JSON.stringify(installed?.manifestHash)} — refusing to overwrite it with ${snapshot.snapshotId}`);
    }
    const verified = SNAP.verifyDomainHistorySnapshot(installed, { plan: SNAP.planFromFrozenSnapshot(installed, { root }) });
    if (verified.state !== "ok") throw new Error(`the installed approved input does not re-derive (${verified.state}: ${verified.issues.slice(0, 3).map((issue) => `${issue.code}@${issue.path}`).join(", ")}) — it cannot be the corpus of this evaluation`);
    snapshot = installed;
    approvedInput = { ...approvedInput, source: "reused-installed", frozenAt: installed.frozenAt ?? null };
  }

  // ── the ACCEPTED analyzer plan the service produced (under ACCEPTED_BUDGET) ──────────────
  // Its estimate is the evidence's "zero-model cost reading"; ⛔ no plan is re-derived here.
  const input = { ok: true, value: generated.frozenInput };
  const planned = { ok: true, value: generated.plan };

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const bundleDir = path.join(runtimeRoot, "domain-history-evaluation", `${spec.id}-${stamp}`);
  fs.mkdirSync(path.join(bundleDir, "public-commands"), { recursive: true });
  const handoffFile = path.join(bundleDir, "handoff.json");
  writeJson(handoffFile, { snapshot, plan: planned.value });
  // The frozen artifact is ALSO stored beside the handoff so a reader can address it on its own
  // (the handoff document is the runtime's input shape, not an evidence file).
  const snapshotFile = path.join(bundleDir, "snapshot.json");
  writeJson(snapshotFile, snapshot);
  const planFile = path.join(bundleDir, "plan.json");
  writeJson(planFile, planned.value);

  const selection = {
    declared: {
      mode: spec.selection.mode,
      roots: declaredRoots,
      rootRule: rule,
      exclude: spec.selection.exclude,
      includeDependencies: spec.selection.includeDependencies,
      depth: spec.selection.depth,
      displayWindow: spec.displayWindow,
    },
    resolved: {
      taskCount: snapshot.tasks.length,
      taskIds: snapshot.tasks.map((task) => task.taskId),
      corpusHash: sha256(snapshot.tasks.map((task) => task.taskId).sort().join("\n")),
      selection: snapshot.manifest.selection,
      excluded: snapshot.manifest.exclusion ?? null,
    },
  };

  const plan = {
    fingerprint: planned.value.fingerprint,
    shardCount: planned.value.shards.length,
    shardIds: planned.value.shards.map((shard) => shard.shardId),
    estimatedTokens: planned.value.estimatedTokens,
    budget: planned.value.budget,
    shippingDefaultBudget: { ...A.DOMAIN_PLANNER_BUDGET },
    budgetDecision: `the evaluation declares ONE accepted budget (${ACCEPTED_BUDGET.contextTokens} context / ${ACCEPTED_BUDGET.outputReserveTokens} reserve) because the shipping DEFAULT (${A.DOMAIN_PLANNER_BUDGET.contextTokens} context) refuses a real corpus's late-bound reduce by name; the accepted budget is inside the configured role's context window and the planner still refuses any shard that does not fit`,
    inputHash: input.value.inputHash,
    frozenInputDigest: sha256(JSON.stringify(input.value)),
    q2PlanFingerprint: bound.fingerprint,
  };

  const base = {
    id: spec.id,
    role: spec.role,
    note: spec.note,
    root,
    override: spec.override ?? null,
    // ── WHICH ANSWER CONTRACT BOTH HALVES ASKED FOR ─────────────────────────────────────────
    // `identity` is read OFF the adapter that really built this plan (⛔ not re-stated from the
    // request): it is what the run's cache identity and every attempt record will be keyed on, so
    // a reader can tell a compact plan from a v4 one WITHOUT launching anything. `runArgv` is the
    // exact argv the run half will use, recorded so the flag cannot be dropped silently.
    producer: {
      requested: ANSWER_PROTOCOL,
      answerProtocol: generated.identity.answerProtocol,
      registrationId: generated.identity.registrationId,
      promptVersion: generated.identity.promptVersion,
      codecVersion: generated.identity.codecVersion,
      runArgv: ["report", "run", "--kind", KIND, "--domain-handoff", "<handoff.json>", "--model", spec.namespace, "--answer-protocol", ANSWER_PROTOCOL, "--root", "<root>", "--json"],
      note: "the plan above was derived under this contract, so `report run` MUST be given the same one: a different protocol re-derives every shard's promptHash, and prepare refuses the mismatch by name (handoff-plan-mismatch) instead of executing a plan nobody reviewed",
    },
    // The five non-task families the collectors actually read (⛔ never 「all families exist」).
    facts: {
      mode: generated.facts === null ? "task-only" : "factful",
      factsHash: generated.facts?.factsHash ?? null,
      families: generated.factFamilies,
    },
    bundleDir,
    selection,
    snapshot: {
      snapshotId: snapshot.snapshotId,
      manifestHash: snapshot.manifestHash,
      frozenAt: snapshot.frozenAt ?? null,
      schema: snapshot.schema,
      tasks: snapshot.tasks.length,
      authority: snapshot.manifest.authority ?? null,
      file: snapshotFile,
      planFile,
      handoffFile,
    },
    plan,
    approvedInput,
    sourceBefore,
    claimsLatestBefore,
    implementation: implementationDigest(),
    gitHead: (() => {
      const r = spawnSync("git", ["-C", ROOT, "rev-parse", "HEAD"], { encoding: "utf8" });
      return r.status === 0 ? String(r.stdout).trim() : null;
    })(),
    startedAt: new Date().toISOString(),
  };

  // ── an OPTIONAL second attempt, recorded rather than worked around ───────────────────────
  // The AC says the whole expensive Quay store must not be launched by default. This attempt is
  // the READING that shows WHY the selections are bounded: the shipping planner either plans the
  // whole store or refuses it BY NAME. Either outcome is recorded verbatim (zero model calls).
  let wholeStoreAttempt = null;
  if (spec.alsoAttemptWholeStore) {
    const whole = SNAP.freezeDomainHistorySnapshot({
      root,
      provider: cfg.providers && cfg.providers.native ? "native" : null,
      tasks: rows.tasks,
      malformed: rows.malformed ?? [],
      carrier,
      request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST, mode: "all-tasks" },
      reading: { pages: rows.paged ? rows.totalPages ?? null : 1, total: rows.total ?? rows.tasks.length, paged: rows.paged === true },
      tasksDir,
    });
    if (!whole.ok) {
      wholeStoreAttempt = { requested: true, modelCalls: 0, outcome: "refused-at-freeze", code: whole.code, reason: whole.reason, tasks: null, shards: null };
    } else {
      const wholeBound = SNAP.bindPlanToSnapshot(whole.snapshot, SNAP.planFromFrozenSnapshot(whole.snapshot, { root }));
      if (!wholeBound.ok) {
        wholeStoreAttempt = { requested: true, modelCalls: 0, outcome: "refused-at-bind", code: wholeBound.code, reason: wholeBound.reason, tasks: whole.snapshot.tasks.length, shards: null };
      } else {
      const wholeSource = SVC.domainSnapshotFrozenSource(wholeBound.snapshot);
      const wholeGenerator = A.resolveAnalyzerAdapter(SVC.defaultAnalyzerAdapters(), KIND, wholeSource);
      if (!wholeGenerator.ok) {
        wholeStoreAttempt = { requested: true, modelCalls: 0, outcome: "refused-at-adapter", code: wholeGenerator.code, reason: wholeGenerator.reason, tasks: whole.snapshot.tasks.length, shards: null };
      } else {
        const wholeInput = wholeGenerator.value.buildFrozenInput(wholeSource);
        if (!wholeInput.ok) {
          wholeStoreAttempt = { requested: true, modelCalls: 0, outcome: "refused-at-input", code: wholeInput.code, reason: wholeInput.reason, tasks: whole.snapshot.tasks.length, shards: null };
        } else {
          const wholePlan = wholeGenerator.value.plan(wholeInput.value, { ...A.DOMAIN_PLANNER_BUDGET });
          wholeStoreAttempt = wholePlan.ok
            ? { requested: true, modelCalls: 0, outcome: "planned", code: null, reason: null, tasks: whole.snapshot.tasks.length, shards: wholePlan.value.shards.length, estimatedTokens: wholePlan.value.estimatedTokens, snapshotId: whole.snapshot.snapshotId }
            : { requested: true, modelCalls: 0, outcome: "refused-at-plan", code: wholePlan.code, reason: wholePlan.reason, subject: wholePlan.subject ?? null, tasks: whole.snapshot.tasks.length, shards: null };
        }
      }
      }
    }
  }

  // ── THE ZERO-MODEL BOUNDARY (⛔ the default) ─────────────────────────────────────────────
  // `--dry-plan`, a spec declared `dryPlanOnly`, an explicit `--preflight`, and an invocation with
  // NEITHER flag all stop HERE: no run is minted and no model is launched. Only `--launch` reaches
  // the paid path below.
  const launchAuthorized = LAUNCH === true && !DRY_PLAN && spec.dryPlanOnly !== true;
  if (!launchAuthorized) {
    const after = { tasks: storeDigest(tasksDir), goals: storeDigest(goalsDir) };
    const launcher = OFFLINE_LAUNCHER === null
      ? null
      : { file: path.resolve(OFFLINE_LAUNCHER), sha256: sha256(fs.readFileSync(OFFLINE_LAUNCHER)), executed: false, mode: "offline" };
    const bundle = {
      ...base,
      kind: "plan-only",
      preflight: {
        modelCalls: 0,
        evaluated: true,
        launchAuthorized,
        reason: launchAuthorized ? null : (LAUNCH ? "dry-plan-or-spec-dry-plan-only" : "launch-requires-explicit---launch"),
        launcher,
        note: "THE ZERO-MODEL PREFLIGHT: collect → freeze → plan over the SAME factful handoff the public path uses. No paid model call, no run minted, no pointer touched.",
      },
      dryPlan: { modelCalls: 0, evaluated: true, note: "PLAN ONLY — no paid model call, no run minted, no pointer touched" },
      sourceAfter: after,
      sourceStore: sourceStoreReading(sourceBefore, after),
      sourceUnchanged: sourceBefore.tasks.digest === after.tasks.digest && sourceBefore.goals.digest === after.goals.digest,
      claimsLatestAfter: fs.existsSync(claimsLatestFile) ? sha256(fs.readFileSync(claimsLatestFile)) : null,
      ...(wholeStoreAttempt === null ? {} : { wholeStoreAttempt }),
      elapsedMs: Date.now() - t0,
    };
    writeJson(path.join(bundleDir, "producer.json"), bundle);
    process.stdout.write(JSON.stringify({
      id: spec.id,
      state: "plan-only",
      bundle: path.join(bundleDir, "producer.json"),
      tasks: snapshot.tasks.length,
      shards: plan.shardCount,
      estimate: plan.estimatedTokens,
      // The contract this plan was derived under, on the ONE line a reader sees first — the
      // measured defect was that every run recorded /v4 + /v2 while the compact protocol shipped.
      producer: {
        answerProtocol: base.producer.answerProtocol,
        promptVersion: base.producer.promptVersion,
        codecVersion: base.producer.codecVersion,
        runArgv: base.producer.runArgv,
      },
    }) + "\n");
    return bundle;
  }

  // ── 3. the PUBLIC CLI run, with REAL model calls ────────────────────────────────────────
  const runsDir = path.join(runtimeRoot, "reports", "runs");
  const runsBefore = new Set(fs.existsSync(runsDir) ? fs.readdirSync(runsDir) : []);
  const runExecuted = runCli(root, ["report", "run", "--kind", KIND, "--domain-handoff", handoffFile, "--model", spec.namespace, "--answer-protocol", ANSWER_PROTOCOL, "--root", root, "--json"], {
    env: { QUAY_REPORT_ANALYZER_REPLAY: "" },
  });
  const runsAfter = fs.existsSync(runsDir) ? fs.readdirSync(runsDir) : [];
  const createdRuns = runsAfter.filter((name) => !runsBefore.has(name));
  const runId = createdRuns.length === 1 ? createdRuns[0] : null;
  const commands = [recordCommand(bundleDir, "run", runExecuted)];

  if (runExecuted.exit !== 0 || runId === null) {
    const bundle = {
      ...base,
      kind: "run-failed",
      failure: {
        exit: runExecuted.exit,
        stderrTail: runExecuted.stderr.slice(-4000),
        createdRuns,
        reading: runExecuted.json,
      },
      elapsedMs: Date.now() - t0,
    };
    writeJson(path.join(bundleDir, "producer.json"), bundle);
    return bundle;
  }

  // ── 4. read the run BACK FROM DISK (never from the objects the CLI returned) ─────────────
  const runDir = path.join(runsDir, runId);
  const manifestFile = path.join(runDir, "run.json");
  const artifactFile = path.join(runDir, "analyzer-report.json");
  const manifest = readJson(manifestFile);
  const artifactBytes = fs.readFileSync(artifactFile);
  const artifact = JSON.parse(artifactBytes.toString("utf8"));
  const pointerFile = path.join(runtimeRoot, "reports", "analyzers", KIND, "latest.json");
  const pointer = fs.existsSync(pointerFile) ? readJson(pointerFile) : null;

  // ── 5. the PUBLIC read commands (each recorded verbatim) ────────────────────────────────
  const readCommands = [];
  const record = (name, executed) => {
    const entry = recordCommand(bundleDir, name, executed);
    readCommands.push(entry);
    commands.push(entry);
  };
  record("status", runCli(root, ["report", "status", "--run", runId, "--root", root, "--json"]));
  const show = runCli(root, ["report", "show", "--kind", KIND, "--run", runId, "--root", root, "--json"]);
  record("show", show);
  record("validate", runCli(root, ["report", "validate", "--run", runId, "--root", root, "--json"]));
  record("capabilities-surface", runCli(root, ["report", "capabilities", "--surface", "--json"]));
  const QUERY_KINDS = ["task", "theme", "member", "relation", "development", "open-item", "fact", "evidence"];
  const queryReadings = {};
  for (const queryKind of QUERY_KINDS) {
    const executed = runCli(root, ["report", "query", "--kind", KIND, "--query", queryKind, "--all", "--run", runId, "--root", root, "--json"]);
    record(`query-${queryKind}`, executed);
    queryReadings[queryKind] = {
      exit: executed.exit,
      state: executed.json?.state ?? null,
      total: executed.json?.total ?? null,
      returned: executed.json?.returned ?? null,
      totalBasis: executed.json?.totalBasis ?? null,
    };
  }

  // ── 6. REPLAY every recorded raw reply through the SHIPPING codec (zero new calls) ──────
  // The shard cache keeps the COMPLETE answer bytes (`rawText`). Re-decoding them here proves the
  // recorded reply still reads to the payload the run published — a decoder change is then a real
  // diff instead of an invisible one.
  const observedAt = snapshot.frozenAt
    ? { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null }
    : { basis: "observed", precision: "unknown", at: null, interval: null };
  const corpus = TP.buildTaskCorpus(snapshot, observedAt);
  const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId));
  const shardsDir = path.join(runtimeRoot, "reports", "analyzers", KIND, "shards");
  const planFingerprint = manifest.analyzer?.plan?.fingerprint ?? null;
  const inputHash = manifest.analyzer?.frozenInput?.inputHash ?? null;
  const shardRecords = [];
  const replay = { shardsOnDisk: 0, matching: 0, replayed: 0, mismatches: [], notEvaluated: [], modelCalls: 0 };
  if (fs.existsSync(shardsDir)) {
    for (const name of fs.readdirSync(shardsDir).sort()) {
      if (!name.endsWith(".json")) continue;
      let record_;
      try {
        record_ = readJson(path.join(shardsDir, name));
      } catch {
        replay.mismatches.push({ file: name, code: "shard-unreadable" });
        continue;
      }
      if (record_?.identity?.kind !== KIND) continue;
      if (planFingerprint !== null && record_.identity.planFingerprint !== planFingerprint) continue;
      if (inputHash !== null && record_.identity.inputHash !== inputHash) continue;
      replay.shardsOnDisk += 1;
      shardRecords.push({ file: name, shardId: record_.shardId, digest: record_.digest, model: record_.identity.model, recordedAt: record_.recordedAt, rawTextSha256: sha256(String(record_.rawText ?? "")), rawTextBytes: String(record_.rawText ?? "").length });
      const text = String(record_.rawText ?? "");
      let decoded;
      if (typeof record_.shardId === "string" && record_.shardId.startsWith(TP.TASK_UNIT_SHARD_PREFIX)) {
        const unitId = TP.unitIdOfShard(record_.shardId);
        const unit = units.find((candidate) => candidate.unitId === unitId) ?? null;
        decoded = unit === null
          ? { ok: false, code: "unknown-shard-unit", reason: `no planned unit ${unitId}` }
          : TC.decodeUnitAnswer({ shardId: record_.shardId, unit, corpus, text });
      } else if (record_.shardId === TP.TASK_SYNTHESIS_SHARD_ID) {
        // The reduce's input is the decoded MAP answers — the SAME payloads the run stored.
        const answered = units.map((unit) => {
          const shardId = `${TP.TASK_UNIT_SHARD_PREFIX}${unit.unitId}`;
          const found = shardRecords.find((candidate) => candidate.shardId === shardId);
          let answer = null;
          for (const file of fs.existsSync(shardsDir) ? fs.readdirSync(shardsDir) : []) {
            if (!file.endsWith(".json")) continue;
            try {
              const candidate = readJson(path.join(shardsDir, file));
              if (candidate?.shardId === shardId) {
                answer = candidate.payload ?? null;
                break;
              }
            } catch {
              /* an unreadable shard is reported by its own arm */
            }
          }
          if (found === undefined || answer === null) return { unitId: unit.unitId, taskIds: [...unit.taskIds], answer: null };
          return { unitId: unit.unitId, taskIds: [...unit.taskIds], answer };
        });
        decoded = TC.decodeSynthesisAnswer({ shardId: record_.shardId, corpus, units: answered, text });
      } else {
        decoded = { ok: false, code: "unknown-shard", reason: `unrecognized shard id ${JSON.stringify(record_.shardId)}` };
      }
      if (!decoded.ok) {
        replay.mismatches.push({ file: name, shardId: record_.shardId, code: decoded.code, reason: decoded.reason });
        continue;
      }
      const digest = TC.payloadDigest(decoded.value);
      replay.replayed += 1;
      if (digest === record_.digest) replay.matching += 1;
      else replay.mismatches.push({ file: name, shardId: record_.shardId, code: "replay-digest-mismatch", stored: record_.digest, replayed: digest });
    }
  } else {
    replay.notEvaluated.push({ code: "shard-cache-absent", dir: shardsDir });
  }

  // ── 7. source store + other-kind pointer, read AGAIN after the run ─────────────────────
  const sourceAfter = { tasks: storeDigest(tasksDir), goals: storeDigest(goalsDir) };
  const claimsLatestAfter = fs.existsSync(claimsLatestFile) ? sha256(fs.readFileSync(claimsLatestFile)) : null;

  const bundle = {
    ...base,
    kind: "real-run",
    run: {
      runId,
      dir: runDir,
      manifestFile,
      phase: manifest.phase,
      createdAt: manifest.createdAt,
      updatedAt: manifest.updatedAt,
      durationMs: manifest.durationMs ?? null,
      provider: manifest.provider ?? null,
      namespace: manifest.namespace ?? null,
      synthesis: manifest.synthesis ?? null,
      transport: manifest.analyzer?.transport ?? null,
      modelBinding: manifest.analyzer?.modelBinding ?? null,
      cacheIdentity: manifest.analyzer?.cacheIdentity ?? null,
      cacheability: manifest.analyzer?.cacheability ?? null,
      shardsReading: manifest.analyzer?.shards ?? null,
      planFingerprint,
      inputHash,
      progress: manifest.progress ?? null,
      usage: manifest.usage ?? null,
      modelCalls: Array.isArray(manifest.modelCalls) ? manifest.modelCalls.length : 0,
      modelCallRecords: (manifest.modelCalls ?? []).map((call) => ({
        callId: call.callId ?? null,
        ok: call.ok ?? null,
        terminal: call.terminal ?? null,
        servedModel: call.servedModel ?? null,
        declaredModel: call.declaredModel ?? null,
        role: call.role ?? null,
        attempts: call.attempts ?? null,
        wallMs: call.wallMs ?? null,
        usage: call.usage ?? null,
      })),
      provenance: manifest.provenance ?? null,
      publication: manifest.analyzer?.publication ?? null,
      latest: manifest.analyzer?.latest ?? null,
      refusal: manifest.analyzer?.refusal ?? null,
    },
    report: {
      file: artifactFile,
      sha256: sha256(artifactBytes),
      reportId: artifact.identity?.reportId ?? null,
      reportHash: artifact.identity?.reportHash ?? null,
      sourceHash: artifact.identity?.sourceHash ?? null,
      analysis: artifact.analysis ?? null,
      counts: Object.fromEntries(
        ["taskSemantics", "themes", "relations", "developments", "openItems", "evidenceRefs"].map((key) => [key, Array.isArray(artifact[key]?.items) ? artifact[key].items.length : null]),
      ),
      validated: CONTRACT.validateDomainReport(artifact).ok === true,
      contractIssues: CONTRACT.validateDomainReport(artifact).ok === true ? [] : CONTRACT.validateDomainReport(artifact).issues.slice(0, 10),
    },
    pointer: pointer === null ? null : { file: pointerFile, sha256: sha256(fs.readFileSync(pointerFile)), runId: pointer.runId ?? null, reportId: pointer.reportId ?? null },
    commands,
    queryReadings,
    replay: { ...replay, shardRecords },
    coverage: (artifact.coverage ?? []).map((row) => ({ family: row.source, state: row.state, recordCount: row.recordCount })),
    citations: (() => {
      const frozen = Q.frozenEvidenceSourceOf(snapshot);
      const { refs } = Q.evidenceRefsOf(artifact);
      let verified = 0;
      for (const ref of refs) {
        if (Q.readDomainEvidence({ report: artifact, evidenceId: ref.evidenceId, frozen }).state === "verified") verified += 1;
      }
      return { refs: refs.length, verified };
    })(),
    sourceAfter,
    sourceStore: sourceStoreReading(sourceBefore, sourceAfter),
    sourceUnchanged: sourceBefore.tasks.digest === sourceAfter.tasks.digest && sourceBefore.goals.digest === sourceAfter.goals.digest,
    claimsLatestAfter,
    claimsLatestUnchanged: claimsLatestBefore === claimsLatestAfter,
    elapsedMs: Date.now() - t0,
  };
  writeJson(path.join(bundleDir, "producer.json"), bundle);
  process.stdout.write(JSON.stringify({
    id: spec.id,
    state: "real-run",
    bundle: path.join(bundleDir, "producer.json"),
    runId,
    phase: manifest.phase,
    modelCalls: bundle.run.modelCalls,
    tasks: snapshot.tasks.length,
    shards: plan.shardCount,
    replayed: `${replay.matching}/${replay.shardsOnDisk}`,
    sourceUnchanged: bundle.sourceUnchanged,
    claimsLatestUnchanged: bundle.claimsLatestUnchanged,
    reportValidated: bundle.report.validated,
  }) + "\n");
  return bundle;
}

// ── entry ───────────────────────────────────────────────────────────────────────────────────
if (ROOT_OVERRIDE !== null && (ONLY === null || ONLY.size !== 1)) {
  process.stderr.write("--root overrides ONE evaluation's store root; name exactly one --only <id> with it\n");
  process.exit(2);
}
if (OFFLINE_LAUNCHER !== null && !fs.existsSync(OFFLINE_LAUNCHER)) {
  process.stderr.write(`--offline-launcher ${OFFLINE_LAUNCHER} does not exist — a launcher identity that cannot be read is not a launcher\n`);
  process.exit(2);
}
/** Apply the CLI overrides to the DECLARED spec; the override is RECORDED in the bundle, so
 *  「which corpus did we actually select」 stays answerable (⛔ never a silent substitution). */
function withOverrides(spec) {
  const selection = SELECTION_OVERRIDE === null
    ? spec.selection
    : { ...spec.selection, ...(SELECTION_OVERRIDE === "all-tasks" ? { mode: "all-tasks", roots: [], rootRule: null } : { mode: "roots" }) };
  return {
    ...spec,
    ...(ROOT_OVERRIDE === null ? {} : { root: ROOT_OVERRIDE, override: { root: ROOT_OVERRIDE, selection: SELECTION_OVERRIDE } }),
    selection,
  };
}
const selected = EVALUATIONS.filter((spec) => ONLY === null || ONLY.has(spec.id)).map(withOverrides);
if (selected.length === 0) {
  process.stderr.write(`no evaluation matched --only ${onlyFlag}\n`);
  process.exit(2);
}
if (!fs.existsSync(PLUGIN_ROOT)) {
  process.stderr.write(`plugin root ${PLUGIN_ROOT} is absent — the provider connection would resolve nothing\n`);
  process.exit(2);
}
const bundles = [];
let failed = null;
for (const spec of selected) {
  if (!fs.existsSync(spec.root)) {
    failed = failed ?? { id: spec.id, code: "root-absent", root: spec.root };
    bundles.push({ id: spec.id, state: "root-absent", root: spec.root });
    continue;
  }
  try {
    bundles.push(await produce(spec));
  } catch (e) {
    failed = failed ?? { id: spec.id, code: "produce-failed", message: (e && e.message) || String(e) };
    bundles.push({ id: spec.id, state: "produce-failed", message: (e && e.stack) || String(e) });
  }
}
const outFlag = flagValue("--out");
if (outFlag !== null) writeJson(path.resolve(outFlag), { producedAt: new Date().toISOString(), host: os.hostname(), bundles });
process.stdout.write(JSON.stringify({ producedAt: new Date().toISOString(), failed, bundles: bundles.map((bundle) => ({ id: bundle.id, state: bundle.kind ?? bundle.state ?? "unknown", bundle: bundle.bundleDir ?? null, message: bundle.message ?? null })) }) + "\n");
process.exit(failed === null ? 0 : 1);
