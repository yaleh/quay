#!/usr/bin/env node
// scripts/analysis/domain-history-real-evaluation.mjs — AC-1108's criterion
// (task gap-domain-history-real-project-evaluation; GOAL-932).
//
// ── WHAT THIS ANSWERS, AND HOW ────────────────────────────────────────────────────────────────
// 「这套 domain-history 分析，真的在【真实项目的存储】上，用【真实模型】跑出过一份可复核的报告吗
// —— 而且报告里的每一条引用都能对着【冻结原文】重新验证，模型判断与机械事实分得开吗？」
//
// ⛔ THIS SCRIPT MAKES NO MODEL CALL AND WRITES NOTHING. It is a READ-ONLY checker over evidence
//    somebody else produced (`domain-history-real-evaluation-produce.mjs`). 硬规则 4 推论三: a
//    criterion that can produce its own input proves 「能产出」, not 「已产出」.
//
// Every arm below is derived from DISK, not from the evidence document's prose:
//
//   IMPORT            the shipping domain-history modules import and DISCRIMINATE (a validator that
//                     accepts `{}` cannot be evidence for anything);
//   EVIDENCE-SHAPE    the evidence names its implementation, scope and evaluations, and every
//                     required reading is present (⛔ an absent field is not a pass);
//   IMPLEMENTATION    the shipping analyzer sources still hash to the digest the evidence recorded,
//                     and the recorded codec/prompt/producer identity is the SHIPPING identity —
//                     a run produced by a different implementation cannot be carried by this one;
//   SCOPE             the declared roots are exactly the declared real projects; the original
//                     request (the 32-task wesep corpus) is disclosed together with the CURRENT
//                     selection; a display window is carried and reads `affectsCorpus:false`;
//                     the zero-model preflight estimate and the configured budget are recorded;
//   <ev>/SELECTION    the live store is re-read through the shipping Provider connection and the
//                     corpus re-freezes to the SAME content address (snapshotId + manifestHash) and
//                     the SAME per-row record hashes — the selection is not a remembered claim;
//   <ev>/RUN          the run manifest ON DISK reads a model transport with REAL invocations
//                     (transport.mode=model, modelCalls>0, non-null usage, a bound producer
//                     identity), and a replay-only / unresolved-producer / preimplementation
//                     receipt is rejected BY NAME;
//   <ev>/REFUSAL-ATTRIBUTION  when the validator refused a reply, the assertion the refusal names
//                     is RE-DERIVED from the frozen rows: a claim the corpus contradicts is the
//                     MODEL's error, a claim the corpus carries is the VALIDATOR's defect. The
//                     evidence must RECORD that verdict and it is compared with the derivation —
//                     「被拒了」 alone is not a finding, and 「each refusal was correct」 is not a
//                     reading (硬规则 4: an explanation is not a checked conclusion);
//   <ev>/REPORT       the artifact re-hashes to the recorded digest, the shipping contract accepts
//                     it, its `sourceHash` IS the run's frozen input hash, and its report id/hash
//                     agree with what the PUBLIC `report show` transcript returned;
//   <ev>/COMMANDS     every recorded PUBLIC command transcript is re-hashed and re-read, and its
//                     SEMANTIC reading is re-derived: `report query --all` totals are recomputed
//                     with the SHIPPING query module from the artifact (not trusted), `report
//                     validate` must say evaluated, `report status` succeeded, and the capability
//                     surface still declares the eight query kinds;
//   <ev>/REPLAY       EVERY recorded raw reply is re-decoded through the SHIPPING codec with zero
//                     new calls, and must yield the payload digest the run stored;
//   <ev>/CITATIONS    every evidence id in the report is re-served by the shipping evidence reader
//                     against the FROZEN snapshot bytes (rawHash/excerptHash re-derived) — literal
//                     hash consistency alone is not semantic truth, but a broken citation is a
//                     named nonpass;
//   <ev>/COVERAGE     the `task` family reads evaluated with the selected count while every
//                     uncollected family carries NO count (⛔ `evaluated-zero` for 「never read」);
//   <ev>/AUTHORITY    model judgments stay DISTINCT from mechanical facts: `analysis.synthesis` is
//                     `model`, model calls > 0, the mechanical comparison block exists, and every
//                     model-derived item cites frozen evidence;
//   <ev>/SAMPLES      the independent review carries supported / adverse / unresolved samples, each
//                     resolving to a REAL report item and to evidence ids the shipping reader
//                     VERIFIES; an adverse sample must keep a non-pass disposition (a defect that
//                     was seen may not be recorded as a pass);
//   <ev>/SOURCE-STORE the source store readings are frozen and re-derivable, and the evaluation's
//                     write set contains NO task/goal file (the run writes only under `.quay/`);
//   PRESERVED-OTHER-KIND-LATEST  the claims `latest.json` digest is unchanged — a domain run may
//                     never move another kind's published pointer;
//   CONTROL-*         three self-controls (replay-only, preimplementation, citation mismatch) run
//                     the SAME detectors over deliberately forged in-memory copies and must turn
//                     RED; `--inject-control-failure <arm>` disables one so the criterion can be
//                     shown to fail.
//
// ── EXIT CODES ───────────────────────────────────────────────────────────────────────────────
//   0 = every arm PASSED.   1 = at least one arm FAILED.   2 = usage error.
//   3 = NOT-EVALUATED — an input this criterion needs is absent (evidence file missing, a declared
//       source root not on this host, a run artifact deleted). Nonzero on purpose (硬规则 3b):
//       「读不到输入」 must never aggregate to green.
//
// ── WHAT IT REFUSES TO DO ────────────────────────────────────────────────────────────────────
//  · ⛔ No model call, no run, no CLI production step: it reads what the public CLI already wrote.
//  · ⛔ No write anywhere: every reading is compared in memory; there is no tmp workspace.
//  · ⛔ No assertion from source text: behaviour comes from executing shipping functions over the
//       artifacts on disk.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const DEFAULT_EVIDENCE = path.join(ROOT, "docs", "evidence", "domain-history-real-evaluation.json");
const KIND = "domain-history";

const ARGS = process.argv.slice(2);
const WANT_JSON = ARGS.includes("--json");
const flagValue = (name) => {
  const at = ARGS.indexOf(name);
  return at === -1 ? null : ARGS[at + 1] ?? null;
};
const EVIDENCE_FILE = path.resolve(flagValue("--evidence") ?? DEFAULT_EVIDENCE);
const INJECTED = flagValue("--inject-control-failure");
if (!ARGS.includes("--check")) {
  console.error("usage: node scripts/analysis/domain-history-real-evaluation.mjs --check [--evidence <file>] [--json] [--inject-control-failure <arm>]");
  process.exit(2);
}

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const load = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);

// The refusal-attribution detector lives in its own module so the node:test witness can exercise
// every branch against synthetic frozen rows (⛔ no live model call, no evidence generator).
const { deriveRefusalAttribution, attributionProblems } = await import(pathToFileURL(path.join(HERE, "domain-history-refusal-attribution.mjs")).href);

// ── the verdict vocabulary (three values, NEVER two) ─────────────────────────────────────────
const RESULTS = [];
class NotEvaluated extends Error {}
const pass = (arm, detail, extra = null) => RESULTS.push({ arm, state: "pass", detail, ...(extra ? { extra } : {}) });
const fail = (arm, code, reason, extra = null) => RESULTS.push({ arm, state: "fail", code, detail: reason, ...(extra ? { extra } : {}) });
const notEvaluated = (arm, code, reason) => RESULTS.push({ arm, state: "not-evaluated", code, detail: reason });

function guard(arm, fn) {
  try {
    fn();
  } catch (e) {
    if (e instanceof NotEvaluated) notEvaluated(arm, e.code ?? "not-evaluated", e.message);
    else fail(arm, "ARM-CRASHED", `${(e && e.stack) || String(e)}`);
  }
}

function requireInput(condition, code, reason) {
  if (!condition) throw new NotEvaluated(code, reason);
}

// ── the shipping modules ────────────────────────────────────────────────────────────────────
const CONTRACT = await load("packages/quay/src/semantic/domain-history/contract.ts");
const A = await load("packages/quay/src/semantic/domain-history/analyzer.ts");
const SNAP = await load("packages/quay/src/semantic/domain-history/snapshot.ts");
const TA = await load("packages/quay/src/semantic/domain-history/task-analyzer.ts");
const TP = await load("packages/quay/src/semantic/domain-history/task-prompts.ts");
const TC = await load("packages/quay/src/semantic/domain-history/task-codec.ts");
const Q = await load("packages/quay/src/semantic/domain-history/query.ts");
const SVC = await load("packages/quay/src/report/report-service.ts");
const { readAuthorityCarrier } = await load("packages/quay/src/report/report-snapshot.ts");
const { loadConfig } = await load("packages/quay/src/core/config.ts");
const { connectResolvedProvider } = await load("packages/quay/src/provider-connect.ts");

/** The shipping producer's own identity — the evidence may not name another. */
function shippingIdentity() {
  return {
    kind: TA.TASK_DOMAIN_ANALYZER.kind,
    producerId: TA.TASK_DOMAIN_ANALYZER.producerId,
    registrationId: TA.TASK_DOMAIN_ANALYZER.registrationId,
    codecVersion: TA.TASK_DOMAIN_ANALYZER.codecVersion,
    promptVersion: TA.TASK_DOMAIN_ANALYZER.promptVersion,
    snapshotSchema: TA.TASK_DOMAIN_ANALYZER.snapshotSchema,
    analyzerCodecVersion: A.DOMAIN_ANALYZER_CODEC_VERSION,
    analyzerPromptVersion: A.DOMAIN_ANALYZER_PROMPT_VERSION,
    planBudget: { ...A.DOMAIN_PLANNER_BUDGET },
  };
}

const IMPLEMENTATION_SOURCES = [
  "packages/quay/src/semantic/domain-history/task-prompts.ts",
  "packages/quay/src/semantic/domain-history/task-codec.ts",
  "packages/quay/src/semantic/domain-history/task-analyzer.ts",
  "packages/quay/src/semantic/domain-history/analyzer.ts",
  "packages/quay/src/semantic/domain-history/snapshot.ts",
  "packages/quay/src/semantic/domain-history/contract.ts",
  "packages/quay/src/report/report-service.ts",
  "packages/quay/src/report/report-model-call.ts",
];
function implementationDigest() {
  return sha256(IMPLEMENTATION_SOURCES.map((rel) => `${rel}\u0000${sha256(fs.readFileSync(path.join(ROOT, rel)))}`).join("\n"));
}

// ── ARM: IMPORT ────────────────────────────────────────────────────────────────────────────
{
  const arm = "IMPORT";
  guard(arm, () => {
    const missing = [];
    const needed = [
      [CONTRACT, ["validateDomainReport"]],
      [A, ["DOMAIN_PLANNER_BUDGET"]],
      [SNAP, ["freezeDomainHistorySnapshot", "verifyDomainHistorySnapshot", "bindPlanToSnapshot", "computeManifestHash", "computeTaskRecordHash"]],
      [TA, ["TASK_DOMAIN_ANALYZER", "createTaskDomainAnalyzer"]],
      [TP, ["buildTaskCorpus", "planTaskUnits", "unitIdOfShard", "TASK_SYNTHESIS_SHARD_ID", "TASK_UNIT_SHARD_PREFIX"]],
      [TC, ["decodeUnitAnswer", "decodeSynthesisAnswer", "payloadDigest"]],
      [Q, ["normalizeQuery", "runDomainQuery", "readDomainEvidence", "frozenEvidenceSourceOf", "QUERY_KINDS", "evidenceRefsOf"]],
      [SVC, ["defaultAnalyzerAdapters", "domainSnapshotFrozenSource"]],
    ];
    for (const [mod, names] of needed) for (const name of names) if (mod?.[name] === undefined) missing.push(name);
    const garbage = CONTRACT.validateDomainReport({});
    if (missing.length > 0) fail(arm, "IMPLEMENTATION-SURFACE-MISSING", `missing shipping export(s): ${missing.join(", ")}`);
    else if (garbage.ok !== false || !Array.isArray(garbage.issues) || garbage.issues.length === 0) {
      fail(arm, "VALIDATOR-NOT-DISCRIMINATING", "validateDomainReport({}) accepted an empty document — an accept-everything validator cannot be evidence");
    } else pass(arm, `${IMPLEMENTATION_SOURCES.length} shipping source file(s) + ${needed.reduce((n, [, names]) => n + names.length, 0)} export(s) present; the validator refuses an empty document (${garbage.issues.length} issue(s))`);
  });
}

// ── the evidence document ──────────────────────────────────────────────────────────────────
let evidence = null;
{
  const arm = "EVIDENCE-SHAPE";
  guard(arm, () => {
    requireInput(fs.existsSync(EVIDENCE_FILE), "EVIDENCE-ABSENT", `${EVIDENCE_FILE} does not exist — no evidence is not a pass`);
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(EVIDENCE_FILE, "utf8"));
    } catch (e) {
      fail(arm, "EVIDENCE-MALFORMED", `${EVIDENCE_FILE} is not JSON: ${e.message}`);
      return;
    }
    evidence = parsed;
    const problems = [];
    if (parsed?.schema !== "quay-domain-history-real-evaluation/v1") problems.push(`schema reads ${JSON.stringify(parsed?.schema)}`);
    if (parsed?.task !== "gap-domain-history-real-project-evaluation") problems.push(`task reads ${JSON.stringify(parsed?.task)}`);
    if (parsed?.goalAc !== "AC-1108") problems.push(`goalAc reads ${JSON.stringify(parsed?.goalAc)}`);
    if (parsed?.origin !== "real-project") problems.push(`origin reads ${JSON.stringify(parsed?.origin)} — this criterion carries REAL-project evidence, ⛔ not a replay/test receipt`);
    for (const key of ["implementation", "scope", "evaluations", "preservedOtherKindLatest", "review", "limitations"]) {
      if (parsed?.[key] === undefined || parsed[key] === null) problems.push(`missing ${key}`);
    }
    if (!Array.isArray(parsed?.evaluations) || parsed.evaluations.length === 0) problems.push("evaluations[] is empty");
    for (const [index, evaluation] of (parsed?.evaluations ?? []).entries()) {
      const required = ["id", "role", "root", "bundle", "selection", "sourceStore", "snapshot", "plan"];
      const runRequired = ["run", "report", "commands", "replay", "coverage", "samples"];
      // THREE kinds, three key sets: a PUBLISHED run, a PLAN-ONLY reading, and a REFUSED run (a
      // real-model invocation whose answer the shipping validator rejected BY NAME — recorded as
      // what it is, ⛔ never as a published evaluation and ⛔ never as a missing artifact).
      const keys = evaluation?.kind === "plan-only" ? required
        : evaluation?.kind === "refused-real-run" ? [...required, "run", "refusal"]
        : [...required, ...runRequired];
      for (const key of keys) {
        if (evaluation?.[key] === undefined || evaluation[key] === null) problems.push(`evaluations[${index}] (${evaluation?.id ?? "?"}) is missing ${key}`);
      }
      if (evaluation?.kind !== undefined && !["plan-only", "real-run", "refused-real-run"].includes(evaluation.kind)) problems.push(`evaluations[${index}] carries kind ${JSON.stringify(evaluation.kind)}`);
    }
    if (problems.length > 0) fail(arm, "EVIDENCE-INCOMPLETE", problems.slice(0, 8).join("; "), { problems });
    else pass(arm, `${parsed.evaluations.length} evaluation(s) carry the required readings (${parsed.evaluations.map((e) => e.id).join(", ")})`);
  });
}

// ── ARM: IMPLEMENTATION ───────────────────────────────────────────────────────────────────
{
  const arm = "IMPLEMENTATION";
  guard(arm, () => {
    requireInput(evidence !== null, "EVIDENCE-ABSENT", "no evidence document was readable");
    const problems = [];
    const recorded = evidence.implementation ?? {};
    const observedDigest = implementationDigest();
    if (recorded.sourceDigest !== observedDigest) {
      problems.push(`the shipping analyzer sources hash to ${observedDigest.slice(0, 16)}…, the evidence records ${String(recorded.sourceDigest).slice(0, 16)}… (implementation drift — the runs were produced by different code)`);
    }
    for (const [label, file] of [
      ["checker", "scripts/analysis/domain-history-real-evaluation.mjs"],
      ["producer", "scripts/analysis/domain-history-real-evaluation-produce.mjs"],
      // The refusal-attribution detector is part of what JUDGES this evidence, so it is pinned
      // like the checker itself: a verdict derived by a different detector is not this reading.
      ["refusalAttribution", "scripts/analysis/domain-history-refusal-attribution.mjs"],
    ]) {
      const expected = recorded[`${label}Sha256`];
      const actual = fs.existsSync(path.join(ROOT, file)) ? sha256(fs.readFileSync(path.join(ROOT, file))) : null;
      if (actual === null) problems.push(`${file} is absent`);
      else if (expected !== actual) problems.push(`the ${label} (${file}) hashes to ${actual.slice(0, 16)}…, the evidence records ${String(expected).slice(0, 16)}…`);
    }
    const identity = shippingIdentity();
    for (const key of ["producerId", "registrationId", "codecVersion", "promptVersion", "snapshotSchema"]) {
      if (recorded[key] !== identity[key]) problems.push(`recorded ${key}=${JSON.stringify(recorded[key])} but this build ships ${JSON.stringify(identity[key])}`);
    }
    if (problems.length > 0) fail(arm, "IMPLEMENTATION-DRIFT", problems.slice(0, 6).join("; "), { problems });
    else pass(arm, `the shipping sources re-hash to ${observedDigest.slice(0, 16)}…, the checker, producer and refusal-attribution harness files match, and the recorded producer identity IS the shipping identity (${identity.producerId} / ${identity.codecVersion})`);
  });
}

// ── small helpers over the artifacts on disk ────────────────────────────────────────────────
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

function storeDigest(dir) {
  if (!fs.existsSync(dir)) return { state: "absent", dir, count: null, digest: null, files: {} };
  const files = {};
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else if (entry.isFile() && entry.name.endsWith(".md")) files[path.relative(dir, absolute)] = sha256(fs.readFileSync(absolute));
    }
  };
  walk(dir);
  const rows = Object.entries(files).map(([rel, digest]) => `${rel}\u0000${digest}`).sort();
  return { state: "evaluated", dir, count: Object.keys(files).length, digest: sha256(rows.join("\n")), files };
}

async function readLiveStore(root, tasksDir) {
  const cfg = loadConfig(root);
  const connected = await connectResolvedProvider(cfg, undefined);
  try {
    const rows = await connected.client.taskList({ includeBody: true });
    const ids = rows.tasks.map((task) => String(task.id));
    const carrier = readAuthorityCarrier(tasksDir, ids);
    return { rows, carrier };
  } finally {
    await connected.client.close?.();
  }
}

/** The IMPLEMENTATION BOUNDARY a run must postdate, read from the evidence.
 *
 *  ⚠️ Why this is a DECLARED instant and not a git commit time: this harness was produced and
 *  exercised inside ONE private worktree session, so its first commit lands AFTER the runs it
 *  produced. A git-commit anchor would therefore reject the very runs the harness made (恒假,
 *  硬规则 4c). The boundary is corroborated by two HARD readings instead of a clock: the shipping
 *  analyzer sources must still hash to `implementation.sourceDigest`, and the producing script
 *  must still hash to `implementation.producerSha256` — so a run that predates this harness cannot
 *  carry a bundle that matches (it has no bundle at all), and a preimplementation receipt (the
 *  prior actor's 10:01 run) fails the manifest/plan/input/transcript arms by name.
 */
function preimplementationProblem(manifest, boundaryIso) {
  const boundary = Date.parse(String(boundaryIso ?? ""));
  if (!Number.isFinite(boundary)) return `the evidence declares no readable evaluation boundary (got ${JSON.stringify(boundaryIso)})`;
  const created = Date.parse(String(manifest?.createdAt ?? ""));
  if (!Number.isFinite(created)) return `the run's createdAt reads ${JSON.stringify(manifest?.createdAt)} — an undated run cannot postdate anything`;
  if (created < boundary) return `the run was created at ${manifest.createdAt}, BEFORE the declared implementation boundary ${boundaryIso} — a preimplementation receipt cannot satisfy the real-run arm`;
  return null;
}

/** The detector a sample/run arm uses to decide a run is a REPLAY-ONLY receipt. Kept as a
 *  function so the CONTROL-REPLAY-ONLY arm can run the SAME code over a forged copy. */
function replayOnlyProblem(manifest) {
  const transport = manifest?.analyzer?.transport?.mode ?? null;
  const modelCalls = manifest?.progress?.modelCalls ?? 0;
  const ledger = Array.isArray(manifest?.modelCalls) ? manifest.modelCalls.length : 0;
  const usage = manifest?.usage?.actual ?? null;
  if (transport !== "model") return `transport.mode reads ${JSON.stringify(transport)}, not "model" — a replay-only receipt cannot satisfy the real-run arm`;
  if (!(modelCalls > 0)) return `the run counted ${JSON.stringify(modelCalls)} model call(s) — a zero-call run is a replay, not a real-model evaluation`;
  if (!(ledger > 0)) return "the run carries no per-call ledger entry";
  if (usage === null || usage === undefined) return "the run reports no actual usage — an invocation with no usage reading is not evidence that a model answered";
  return null;
}

// ── ARM: SCOPE ─────────────────────────────────────────────────────────────────────────────
{
  const arm = "SCOPE";
  guard(arm, () => {
    requireInput(evidence !== null, "EVIDENCE-ABSENT", "no evidence document was readable");
    const scope = evidence.scope ?? {};
    const problems = [];
    const declaredRoots = Array.isArray(scope.declaredRoots) ? scope.declaredRoots : [];
    if (declaredRoots.length === 0) problems.push("scope.declaredRoots is empty");
    for (const root of declaredRoots) if (!path.isAbsolute(root)) problems.push(`declared root ${JSON.stringify(root)} is not absolute`);
    const evaluationRoots = new Set((evidence.evaluations ?? []).map((evaluation) => evaluation.root));
    for (const root of evaluationRoots) if (!declaredRoots.includes(root)) problems.push(`evaluation root ${root} is not among the declared roots`);
    const request = scope.originalRequest ?? null;
    if (request === null) problems.push("scope.originalRequest is missing — the scope change from the original corpus cannot be read");
    else {
      if (typeof request.taskCount !== "number") problems.push("scope.originalRequest.taskCount is not a number");
      if (typeof request.corpus !== "string") problems.push("scope.originalRequest.corpus is not named");
      const principalId = request.evaluationId ?? "wesep-js";
      const principal = (evidence.evaluations ?? []).find((evaluation) => evaluation.id === principalId);
      if (!principal) problems.push(`the principal evaluation ${JSON.stringify(principalId)} is absent`);
      else {
        const current = principal.selection?.resolved?.taskCount ?? null;
        const disclosed = principal.scopeChange ?? scope.scopeChange ?? null;
        if (current === null) problems.push(`the principal evaluation ${principalId} carries no resolved task count`);
        else if (current !== request.taskCount && disclosed === null) {
          problems.push(`the principal corpus now holds ${current} task(s) while the original request named ${request.taskCount} — the change must be DISCLOSED (scopeChange), not silently forced`);
        }
      }
    }
    const display = scope.displayWindow ?? null;
    if (display !== null) {
      if (display.affectsCorpus !== false) problems.push(`scope.displayWindow.affectsCorpus reads ${JSON.stringify(display.affectsCorpus)} — a display window may never filter the corpus`);
    }
    const preflight = scope.preflight ?? null;
    if (preflight === null) problems.push("scope.preflight is missing — the zero-model estimate/configured protection was not recorded");
    else {
      if (preflight.modelCalls !== 0) problems.push(`scope.preflight.modelCalls reads ${JSON.stringify(preflight.modelCalls)} — the estimate must cost zero model calls`);
      const budget = preflight.budget ?? null;
      if (budget === null || typeof budget !== "object") problems.push("scope.preflight.budget is missing");
      else {
        for (const key of ["contextTokens", "outputReserveTokens", "callOverheadTokens"]) {
          if (typeof budget[key] !== "number") problems.push(`scope.preflight.budget.${key} is not a number`);
        }
        const shipping = shippingIdentity().planBudget;
        for (const key of ["contextTokens", "outputReserveTokens", "callOverheadTokens", "unitOverheadTokens"]) {
          if (budget[key] !== shipping[key]) problems.push(`scope.preflight.budget.${key} is ${JSON.stringify(budget[key])} but the shipping planner budget is ${JSON.stringify(shipping[key])} — an invented limit is not the configured protection`);
        }
      }
    }
    // every evaluation must name why its corpus is the size it is (bounded / whole), so a bounded
    // selection can never be read as the whole store.
    for (const evaluation of evidence.evaluations ?? []) {
      if (typeof evaluation.selection?.resolved?.taskCount !== "number") problems.push(`${evaluation.id}: selection.resolved.taskCount is not a number`);
      if (typeof evaluation.note !== "string" || evaluation.note.trim().length < 8) problems.push(`${evaluation.id}: the selection rationale (note) is absent or empty`);
    }
    if (problems.length > 0) fail(arm, "SCOPE-UNDISCLOSED", problems.slice(0, 8).join("; "), { problems });
    else pass(arm, `${declaredRoots.length} declared root(s), original request (${request.corpus}, ${request.taskCount} task(s)) disclosed against the current selection, display window ${display === null ? "absent" : "display-only"}, preflight estimate at the shipping planner budget`);
  });
}

// ── per-evaluation arms ────────────────────────────────────────────────────────────────────
const EVALUATIONS = Array.isArray(evidence?.evaluations) ? evidence.evaluations : [];
const BOUNDARY_ISO = evidence?.implementation?.evaluationBoundary?.at ?? null;
/** A plan-only evaluation is a DECLARED reading, not a run: it is judged by the plan/scope arms
 *  and ⛔ never by the run/report/replay arms (there is no run to judge). */
const isPlanOnly = (evaluation) => evaluation?.kind === "plan-only";
const isRefused = (evaluation) => evaluation?.kind === "refused-real-run";

// ── the LIVE store, read ONCE through the shipping Provider connection ─────────────────────
// Read-only: this is the 「did the declared corpus still mean what it meant」 half. A store that
// moved SINCE the freeze is a FRESHNESS reading (the frozen evidence stays valid); a store that
// does not re-derive the FROZEN address is a defect. The two are never collapsed (硬规则 3b).
const LIVE = new Map();
for (const evaluation of EVALUATIONS) {
  const root = evaluation?.root;
  if (typeof root !== "string" || !fs.existsSync(root)) continue;
  try {
    const tasksDir = path.join(root, "tasks");
    const { rows, carrier } = await readLiveStore(root, tasksDir);
    LIVE.set(root, {
      state: "evaluated",
      tasksDir,
      carrier,
      tasks: rows.tasks,
      malformed: rows.malformed ?? [],
      reading: { pages: rows.paged ? rows.totalPages ?? null : 1, total: rows.total ?? rows.tasks.length, paged: rows.paged === true },
    });
  } catch (e) {
    LIVE.set(root, { state: "unreadable", reason: (e && e.message) || String(e) });
  }
}

/** The run-artifact view every arm reads. Missing files raise NOT-EVALUATED, never a fail. */
function loadEvaluation(evaluation) {
  const root = evaluation.root;
  const bundleDir = evaluation.bundle?.dir ?? null;
  const producerFile = evaluation.bundle?.producerFile ?? null;
  requireInput(typeof root === "string" && fs.existsSync(root), "SOURCE-ROOT-ABSENT", `${evaluation.id}: declared source root ${JSON.stringify(root)} is not on this host — this arm cannot be evaluated (⛔ not a pass)`);
  requireInput(bundleDir !== null && fs.existsSync(bundleDir), "BUNDLE-ABSENT", `${evaluation.id}: the runtime bundle ${JSON.stringify(bundleDir)} is absent`);
  requireInput(producerFile !== null && fs.existsSync(producerFile), "BUNDLE-ABSENT", `${evaluation.id}: the producer record ${JSON.stringify(producerFile)} is absent`);
  const producer = readJson(producerFile);
  const runDir = producer.run?.dir ?? evaluation.run?.dir ?? null;
  if (isPlanOnly(evaluation)) {
    const handoffFile = path.join(bundleDir, "handoff.json");
    requireInput(fs.existsSync(handoffFile), "HANDOFF-ABSENT", `${evaluation.id}: the plan-only handoff ${handoffFile} is absent`);
    const handoff = readJson(handoffFile);
    return { evaluation, producer, producerFile, bundleDir, root, runDir: null, manifest: null, artifact: null, artifactBytes: null, artifactFile: null, snapshot: handoff.snapshot ?? null, plan: handoff.plan ?? null, snapshotFile: null, handoffFile };
  }
  requireInput(runDir !== null && fs.existsSync(runDir), "RUN-ABSENT", `${evaluation.id}: the run directory ${JSON.stringify(runDir)} is absent`);
  const manifestFile = path.join(runDir, "run.json");
  const artifactFile = path.join(runDir, "analyzer-report.json");
  requireInput(fs.existsSync(manifestFile), "RUN-MANIFEST-ABSENT", `${evaluation.id}: ${manifestFile} is absent`);
  const manifest = readJson(manifestFile);
  if (isRefused(evaluation)) {
    const handoffFile = path.join(bundleDir, "handoff.json");
    requireInput(fs.existsSync(handoffFile), "HANDOFF-ABSENT", `${evaluation.id}: the refused run's handoff ${handoffFile} is absent`);
    const handoff = readJson(handoffFile);
    return { evaluation, producer, producerFile, bundleDir, root, runDir, manifest, artifact: null, artifactBytes: null, artifactFile, snapshot: handoff.snapshot ?? null, plan: handoff.plan ?? null, snapshotFile: producer.snapshot?.file ?? null, handoffFile };
  }
  requireInput(fs.existsSync(artifactFile), "REPORT-ABSENT", `${evaluation.id}: ${artifactFile} is absent`);
  const artifactBytes = fs.readFileSync(artifactFile);
  const artifact = JSON.parse(artifactBytes.toString("utf8"));
  const snapshotFile = producer.snapshot?.file ?? evaluation.snapshot?.file ?? null;
  const handoffFile = path.join(bundleDir, "handoff.json");
  const snapshot = snapshotFile !== null && fs.existsSync(snapshotFile) ? readJson(snapshotFile) : fs.existsSync(handoffFile) ? readJson(handoffFile).snapshot : null;
  requireInput(snapshot !== null && typeof snapshot === "object", "SNAPSHOT-ABSENT", `${evaluation.id}: the frozen snapshot cannot be found (${JSON.stringify(snapshotFile)})`);
  const plan = fs.existsSync(handoffFile) ? readJson(handoffFile).plan : null;
  return { evaluation, producer, producerFile, bundleDir, root, runDir, manifest, artifact, artifactBytes, artifactFile, snapshot, plan, snapshotFile, handoffFile };
}

/** Re-derive a query page with the SHIPPING module and compare it to the recorded CLI reading. */
function expectedQueryTotals(artifact, frozen) {
  const totals = {};
  for (const kind of Q.QUERY_KINDS) {
    const normalized = Q.normalizeQuery({ kind, order: "source", pageSize: Q.DEFAULT_QUERY_PAGE_SIZE });
    if (normalized.ok !== true) {
      totals[kind] = { state: "normalize-refused", code: normalized.code ?? null };
      continue;
    }
    const page = Q.runDomainQuery({ report: artifact, query: normalized.query, frozen });
    totals[kind] = page.ok === true
      ? { state: page.page.state, total: page.page.total, totalBasis: page.page.totalBasis }
      : { state: "refused", code: page.code ?? null };
  }
  return totals;
}

for (const evaluation of EVALUATIONS) {
  const id = String(evaluation.id ?? "?");
  let view = null;

  // ── SELECTION ────────────────────────────────────────────────────────────────────────────
  guard(`${id}/SELECTION`, () => {
    if (view === null) view = loadEvaluation(evaluation);
    const recorded = evaluation.selection?.resolved ?? {};
    const problems = [];
    // The live store is read synchronously here through a pre-warmed cache if one exists;
    // otherwise the arm schedules an async read and this iteration reports what it already has.
    if (view.producer.selection?.resolved === undefined) problems.push("the producer record carries no resolved selection");
    else {
      const expectedIds = [...(view.producer.selection.resolved.taskIds ?? [])].sort();
      const recordedIds = [...(recorded.taskIds ?? [])].sort();
      if (expectedIds.join("\n") !== recordedIds.join("\n")) problems.push(`the evidence names ${recordedIds.length} id(s) but the frozen selection holds ${expectedIds.length} — the declared corpus is not the evaluated corpus`);
      if (view.snapshot?.tasks?.length !== recorded.taskCount) problems.push(`the frozen snapshot holds ${view.snapshot?.tasks?.length} row(s) but the evidence claims ${recorded.taskCount}`);
      const resolvedFromSnapshot = [...(view.snapshot?.tasks ?? []).map((task) => task.taskId)].sort();
      if (resolvedFromSnapshot.join("\n") !== recordedIds.join("\n")) problems.push("the frozen rows are not the ids the evidence declares");
      if (recorded.corpusHash !== sha256(recordedIds.join("\n"))) problems.push("the recorded corpusHash does not re-derive from the recorded ids");
      const manifestHash = SNAP.computeManifestHash(view.snapshot.manifest);
      if (manifestHash !== view.snapshot.manifestHash) problems.push(`the frozen manifest hashes to ${manifestHash.slice(0, 12)}…, the artifact records ${String(view.snapshot.manifestHash).slice(0, 12)}…`);
      const snapshotId = SNAP.computeSnapshotId({ manifestHash: view.snapshot.manifestHash, tasks: view.snapshot.tasks });
      if (snapshotId !== view.snapshot.snapshotId) problems.push(`the frozen rows re-derive snapshot ${snapshotId.slice(0, 20)}…, the artifact names ${String(view.snapshot.snapshotId).slice(0, 20)}…`);
      if (recorded.snapshotId !== view.snapshot.snapshotId) problems.push("the evidence's snapshot id is not the frozen artifact's");
      if (recorded.manifestHash !== view.snapshot.manifestHash) problems.push("the evidence's manifest hash is not the frozen artifact's");
      // the selection the MANIFEST declares must be the one the evidence declares
      const selection = view.snapshot.manifest.selection ?? {};
      const declaredBlock = evaluation.selection?.declared ?? {};
      if (selection.mode !== declaredBlock.mode) problems.push(`the frozen selection mode reads ${JSON.stringify(selection.mode)}, the evidence declares ${JSON.stringify(declaredBlock.mode)}`);
      if ((selection.displayWindow ?? null) !== null && selection.displayWindow?.affectsCorpus !== false) problems.push("the frozen selection carries a display window that is not display-only");
    }
    // every row's record hash must re-derive from the frozen row bytes
    const rowProblems = [];
    for (const task of view.snapshot.tasks ?? []) {
      const recomputed = SNAP.computeTaskRecordHash(task);
      if (recomputed !== task.recordHash) rowProblems.push(`${task.taskId}: records ${String(task.recordHash).slice(0, 12)}… but hashes to ${recomputed.slice(0, 12)}…`);
    }
    if (rowProblems.length > 0) problems.push(`${rowProblems.length} frozen row(s) do not re-derive: ${rowProblems.slice(0, 3).join("; ")}`);
    // ── the LIVE store: re-freeze the DECLARED selection and read the DELTA ─────────────────
    // A moved corpus is a FRESHNESS reading (the frozen evidence stays valid); it is ⛔ never
    // folded into 「the selection is wrong」 and never silently dropped.
    const live = LIVE.get(view.root) ?? null;
    const declared = evaluation.selection?.declared ?? {};
    let freshness = { state: "unavailable", code: null, reason: live?.reason ?? "the live store was not read", snapshotId: null, sameAddress: null, movedIds: [], absentIds: [], addedIds: [] };
    if (live !== null && live.state === "evaluated") {
      try {
        const refrozen = SNAP.freezeDomainHistorySnapshot({
          root: view.root,
          provider: view.snapshot.manifest.provider ?? null,
          tasks: live.tasks,
          malformed: live.malformed,
          carrier: live.carrier,
          request: {
            ...SNAP.DEFAULT_SNAPSHOT_REQUEST,
            mode: declared.mode ?? view.snapshot.manifest.selection?.mode ?? "all-tasks",
            roots: Array.isArray(declared.roots) ? declared.roots : [],
            exclude: Array.isArray(declared.exclude) ? declared.exclude : [],
            includeDependencies: declared.includeDependencies === true,
            depth: declared.depth ?? null,
            displayWindow: declared.displayWindow ?? null,
          },
          reading: live.reading,
          tasksDir: live.tasksDir,
        });
        if (!refrozen.ok) {
          freshness = { ...freshness, state: "refused", code: refrozen.code, reason: refrozen.reason };
        } else {
          const frozenById = new Map((view.snapshot.tasks ?? []).map((task) => [task.taskId, task.recordHash]));
          const liveById = new Map((refrozen.snapshot.tasks ?? []).map((task) => [task.taskId, task.recordHash]));
          for (const [taskId, hash] of frozenById) {
            if (!liveById.has(taskId)) freshness.absentIds.push(taskId);
            else if (liveById.get(taskId) !== hash) freshness.movedIds.push(taskId);
          }
          for (const taskId of liveById.keys()) if (!frozenById.has(taskId)) freshness.addedIds.push(taskId);
          freshness = {
            ...freshness,
            state: "evaluated",
            snapshotId: refrozen.snapshot.snapshotId,
            sameAddress: refrozen.snapshot.snapshotId === view.snapshot.snapshotId,
          };
        }
      } catch (e) {
        freshness = { ...freshness, state: "crash", reason: (e && e.message) || String(e) };
      }
    }
    const declaredIds = new Set(recorded.taskIds ?? []);
    const frozenIds = new Set((view.snapshot.tasks ?? []).map((task) => task.taskId));
    const undeclared = [...frozenIds].filter((taskId) => !declaredIds.has(taskId));
    if (undeclared.length > 0) problems.push(`${undeclared.length} frozen row(s) are not declared in the evidence (${undeclared.slice(0, 3).join(", ")}) — an undeclared part of the corpus is a hidden extension`);
    if (problems.length > 0) fail(`${id}/SELECTION`, "SELECTION-MISMATCH", problems.slice(0, 6).join("; "), { problems, freshness });
    else pass(`${id}/SELECTION`, `${(view.snapshot.tasks ?? []).length} frozen row(s) re-derive (snapshot ${view.snapshot.snapshotId.slice(0, 20)}…, manifest ${view.snapshot.manifestHash.slice(0, 12)}…), selection mode ${JSON.stringify(view.snapshot.manifest.selection?.mode)}, live re-freeze ${freshness.state === "evaluated" ? (freshness.sameAddress ? "reproduces the SAME content address" : `moved since freeze: ${freshness.movedIds.length} changed / ${freshness.absentIds.length} absent / ${freshness.addedIds.length} added`) : `${freshness.state}${freshness.code ? `/${freshness.code}` : ""}`}`, { freshness });
  });

  // ── RUN ──────────────────────────────────────────────────────────────────────────────────
  guard(`${id}/RUN-REFUSED`, () => {
    if (!isRefused(evaluation)) {
      pass(`${id}/RUN-REFUSED`, "not a refused evaluation — no refusal is claimed");
      return;
    }
    if (view === null) view = loadEvaluation(evaluation);
    const problems = [];
    const manifest = view.manifest;
    const recorded = evaluation.refusal ?? {};
    if (manifest.phase !== "failed") problems.push(`the run phase reads ${JSON.stringify(manifest.phase)}, not "failed"`);
    if (manifest.analyzer?.transport?.mode !== "model") problems.push(`the transport reads ${JSON.stringify(manifest.analyzer?.transport?.mode)}, not "model"`);
    const invocations = manifest.progress?.modelCalls ?? 0;
    if (!(invocations > 0)) problems.push(`the refused run counted ${JSON.stringify(invocations)} invocation(s) — a refusal nobody paid for is not a real-model evaluation`);
    if (manifest.usage?.actual === null || manifest.usage?.actual === undefined) problems.push("the refused run reports no actual usage");
    const errorText = String(manifest.error ?? "");
    const code = (errorText.match(/^([a-z][a-z0-9-]+):/) ?? [])[1] ?? null;
    if (code === null) problems.push(`the run error carries no leading refusal code (${JSON.stringify(errorText.slice(0, 120))})`);
    if (recorded.code !== code) problems.push(`the evidence records refusal.code=${JSON.stringify(recorded.code)}, the manifest says ${JSON.stringify(code)}`);
    if (typeof recorded.reason !== "string" || recorded.reason.trim().length < 20) problems.push("the evidence records no refusal reason");
    else if (!errorText.includes(recorded.reason.trim())) problems.push("the recorded refusal reason does not appear in the manifest's own error text");
    if (!(recorded.invocations > 0)) problems.push(`the evidence records invocations=${JSON.stringify(recorded.invocations)}`);
    if (fs.existsSync(path.join(view.runDir, "analyzer-report.json"))) problems.push("a refused run left an analyzer report behind — a refused answer must not publish");
    const pointerFile = path.join(view.root, ".quay", "reports", "analyzers", KIND, "latest.json");
    if (fs.existsSync(pointerFile)) {
      const pointer = readJson(pointerFile);
      if (pointer.runId === manifest.runId) problems.push("the kind pointer names the REFUSED run — a refusal must never be published");
    }
    const shardsDir = path.join(view.root, ".quay", "reports", "analyzers", KIND, "shards");
    if (fs.existsSync(shardsDir)) {
      const planFingerprint = manifest.analyzer?.plan?.fingerprint ?? null;
      const inputHash = manifest.analyzer?.frozenInput?.inputHash ?? null;
      const records = fs.readdirSync(shardsDir).filter((name) => name.endsWith(".json")).map((name) => readJson(path.join(shardsDir, name))).filter((record) => record?.identity?.kind === KIND && record.identity.planFingerprint === planFingerprint && record.identity.inputHash === inputHash);
      if (recorded.answeredShards !== undefined && recorded.answeredShards !== records.length) problems.push(`the evidence records ${JSON.stringify(recorded.answeredShards)} answered shard(s), the cache holds ${records.length}`);
      if (!(records.length > 0)) problems.push("the refused run left no answered shard in the cache — there is no frozen raw reply to replay");
    } else problems.push(`the shard cache ${shardsDir} is absent`);
    const sourceStore = evaluation.sourceStore ?? {};
    if (sourceStore.tasksBefore?.digest === null || sourceStore.tasksBefore?.digest === undefined) problems.push("the refused evaluation carries no before-reading of the task store");
    if (problems.length > 0) fail(`${id}/RUN-REFUSED`, "REFUSAL-NOT-VERIFIED", problems.slice(0, 6).join("; "), { problems });
    else pass(`${id}/RUN-REFUSED`, `run ${manifest.runId} really invoked the model (${invocations} call(s), ${JSON.stringify(manifest.usage.actual)} tokens) and was refused by name [${code}]; nothing was published and the answered shards stayed in the cache`);
  });

  // ── REFUSAL-ATTRIBUTION — WHO was wrong ─────────────────────────────────────────────────
  // 「被拒了」 is not itself a finding. The refusal names the assertion the validator refused
  // (its own message quotes it); this arm re-checks that assertion against the FROZEN rows:
  //   claim the corpus CONTRADICTS ⇒ model-error      (the product did its job, 硬规则 3b)
  //   claim the corpus CARRIES     ⇒ validator-defect (the refusal is a named product defect)
  // The evidence must RECORD the attribution, and the record is compared with the derivation —
  // an explanation is only a conclusion once something can make it false.
  guard(`${id}/REFUSAL-ATTRIBUTION`, () => {
    if (!isRefused(evaluation)) {
      pass(`${id}/REFUSAL-ATTRIBUTION`, "not a refused evaluation — no refusal is claimed, so there is no assertion to attribute");
      return;
    }
    if (view === null) view = loadEvaluation(evaluation);
    requireInput(view.snapshot !== null && typeof view.snapshot === "object", "SNAPSHOT-ABSENT", `${id}: the frozen snapshot the refusal was made against is absent`);
    const derived = deriveRefusalAttribution({ reason: String(view.manifest.error ?? ""), frozenRows: view.snapshot.tasks ?? [] });
    requireInput(derived.evaluated, derived.code ?? "ATTRIBUTION-NOT-DERIVABLE", `${id}: ${derived.reason ?? "the refused assertion could not be re-derived from the frozen rows — ⛔ not a pass"}`);
    const problems = attributionProblems(evaluation.refusal?.attribution ?? null, derived);
    if (problems.length > 0) fail(`${id}/REFUSAL-ATTRIBUTION`, "ATTRIBUTION-DISAGREES", problems.slice(0, 5).join("; "), { problems, derived });
    else {
      const verdictText = derived.verdict === "validator-defect"
        ? "VALIDATOR-DEFECT — the frozen material carries what the refusal says it does not"
        : "model-error — the frozen material contradicts what the reply asserted";
      pass(
        `${id}/REFUSAL-ATTRIBUTION`,
        `the refused ${derived.assertion.kind} ${JSON.stringify(derived.assertion)} was re-derived against the frozen rows: ${verdictText}${derived.cause ? `; ${derived.cause}` : ""}`,
        { derived },
      );
    }
  });

  guard(`${id}/RUN`, () => {
    if (isRefused(evaluation)) {
      pass(`${id}/RUN`, "refused evaluation: no succeeded run is claimed (the refusal is judged by RUN-REFUSED)");
      return;
    }
    if (isPlanOnly(evaluation)) {
      pass(`${id}/RUN`, `plan-only evaluation: ⛔ no run is claimed, so no real-run arm is judged here (the plan reading is judged by ${id}/SELECTION and SCOPE)`);
      return;
    }
    if (view === null) view = loadEvaluation(evaluation);
    const problems = [];
    const manifest = view.manifest;
    const replayOnly = replayOnlyProblem(manifest);
    if (replayOnly !== null) problems.push(replayOnly);
    const preimplementation = preimplementationProblem(manifest, BOUNDARY_ISO);
    if (preimplementation !== null) problems.push(preimplementation);
    if (manifest.phase !== "succeeded") problems.push(`the run phase reads ${JSON.stringify(manifest.phase)}`);
    const runRoot = path.resolve(view.runDir);
    if (!runRoot.startsWith(path.join(path.resolve(view.root), ".quay", "reports", "runs") + path.sep)) {
      problems.push(`the run directory ${runRoot} is not under the declared root's .quay/reports/runs — a receipt from another location is not this project's run`);
    }
    const binding = manifest.analyzer?.modelBinding ?? null;
    if (binding === null) problems.push("the manifest carries no model binding — the producer of these answers is unknown");
    else {
      if (binding.state !== "bound") problems.push(`the model binding reads ${JSON.stringify(binding.state)} (${JSON.stringify(binding.code ?? null)}) — an unresolved producer cannot be evidence of a real invocation`);
      if (typeof binding.digest !== "string" || !/^[0-9a-f]{16,}$/.test(binding.digest)) problems.push("the model binding carries no argv digest");
      if (typeof binding.role !== "string" || binding.role === "") problems.push("the model binding names no role");
    }
    const cacheIdentity = manifest.analyzer?.cacheIdentity?.model ?? null;
    if (typeof cacheIdentity !== "string" || cacheIdentity.startsWith("model:unresolved:")) problems.push(`the shard-cache model axis reads ${JSON.stringify(cacheIdentity)} — an unresolved identity means the answers may belong to another producer`);
    if (manifest.analyzer?.transport?.mode === "model" && manifest.analyzer?.cacheability?.cacheable === false) problems.push("the run is marked NON-CACHEABLE despite a model transport");
    const recordedRun = evaluation.run ?? {};
    for (const key of ["runId", "phase"]) {
      if (recordedRun[key] !== manifest[key]) problems.push(`the evidence records run.${key}=${JSON.stringify(recordedRun[key])}, the manifest says ${JSON.stringify(manifest[key])}`);
    }
    if (recordedRun.transport !== "model") problems.push(`the evidence records transport ${JSON.stringify(recordedRun.transport)}, not "model"`);
    if (!(recordedRun.modelCalls > 0)) problems.push(`the evidence records ${JSON.stringify(recordedRun.modelCalls)} model call(s)`);
    if (view.producer.run?.runId !== manifest.runId) problems.push("the producer record names another run than the manifest on disk");
    // the plan the run executed is the plan the evidence accepted
    const planFingerprint = manifest.analyzer?.plan?.fingerprint ?? null;
    if (planFingerprint === null) problems.push("the manifest carries no accepted plan fingerprint");
    else if (evaluation.plan?.fingerprint !== planFingerprint) problems.push(`the evidence records plan ${String(evaluation.plan?.fingerprint).slice(0, 16)}…, the manifest executed ${planFingerprint.slice(0, 16)}…`);
    if (view.plan !== null && view.plan.fingerprint !== planFingerprint) problems.push("the handoff plan on disk is not the executed plan");
    const inputHash = manifest.analyzer?.frozenInput?.inputHash ?? null;
    if (inputHash === null) problems.push("the manifest carries no frozen input hash");
    else if (evaluation.plan?.inputHash !== inputHash) problems.push("the evidence's frozen input hash is not the run's");
    // ── the ACCEPTED budget the run really executed under ──────────────────────────────────
    const acceptedBudget = manifest.analyzer?.accepted?.budget ?? null;
    if (acceptedBudget === null) problems.push("the manifest records no accepted budget");
    else if (JSON.stringify(evaluation.plan?.budget) !== JSON.stringify(acceptedBudget)) {
      problems.push(`the evidence records plan.budget ${JSON.stringify(evaluation.plan?.budget)}, the run executed under ${JSON.stringify(acceptedBudget)}`);
    } else {
      const shippingBudget = shippingIdentity().planBudget;
      if (JSON.stringify(acceptedBudget) !== JSON.stringify(shippingBudget)) {
        const decision = evaluation.plan?.budgetDecision ?? null;
        if (typeof decision !== "string" || decision.trim().length < 40) {
          problems.push(`the run executed under a budget that is NOT the shipping default (${JSON.stringify(acceptedBudget)} vs ${JSON.stringify(shippingBudget)}) and the evidence records no budgetDecision — a widened budget must be declared, never implied`);
        }
      }
    }

    if (problems.length > 0) fail(`${id}/RUN`, "RUN-NOT-A-REAL-MODEL-RUN", problems.slice(0, 8).join("; "), { problems });
    else pass(`${id}/RUN`, `run ${manifest.runId} succeeded with transport=model, ${manifest.progress.modelCalls} invocation(s), actual usage ${JSON.stringify(manifest.usage.actual)}, producer ${binding.role}/${binding.launcher ?? "?"} digest ${String(binding.digest).slice(0, 12)}…, created ${manifest.createdAt} (after the implementation boundary ${BOUNDARY_ISO})`);
  });

  // ── REPORT ───────────────────────────────────────────────────────────────────────────────
  guard(`${id}/REPORT`, () => {
    if (isRefused(evaluation)) {
      pass(`${id}/REPORT`, "refused evaluation: no report was published, so this arm does not apply (the refusal itself is judged by REPORT/RUN-REFUSED)");
      return;
    }
    if (isPlanOnly(evaluation)) {
      pass(`${id}/REPORT`, "plan-only evaluation: no report is claimed");
      return;
    }
    if (view === null) view = loadEvaluation(evaluation);
    const problems = [];
    const recorded = evaluation.report ?? {};
    const digest = sha256(view.artifactBytes);
    if (recorded.sha256 !== digest) problems.push(`the artifact hashes to ${digest.slice(0, 12)}…, the evidence records ${String(recorded.sha256).slice(0, 12)}…`);
    const validated = CONTRACT.validateDomainReport(view.artifact);
    if (validated.ok !== true) problems.push(`the shipping contract refuses the artifact: ${(validated.issues ?? []).slice(0, 3).map((issue) => `${issue.code}@${issue.path}`).join(", ")}`);
    const identity = view.artifact.identity ?? {};
    for (const key of ["reportId", "reportHash", "runId"]) {
      if (recorded[key] !== identity[key]) problems.push(`the evidence records report.${key}=${JSON.stringify(recorded[key])}, the artifact says ${JSON.stringify(identity[key])}`);
    }
    if (identity.runId !== view.manifest.runId) problems.push(`the artifact names run ${JSON.stringify(identity.runId)}, the manifest is ${JSON.stringify(view.manifest.runId)}`);
    const frozenInputHash = view.manifest.analyzer?.frozenInput?.inputHash ?? null;
    if (identity.sourceHash !== frozenInputHash) problems.push(`the artifact's sourceHash ${String(identity.sourceHash).slice(0, 12)}… is not the run's frozen input hash ${String(frozenInputHash).slice(0, 12)}… — the report cites a corpus this run did not freeze`);
    const counts = {
      taskSemantics: view.artifact.taskSemantics?.items?.length ?? null,
      themes: view.artifact.themes?.items?.length ?? null,
      relations: view.artifact.relations?.items?.length ?? null,
      developments: view.artifact.developments?.items?.length ?? null,
      openItems: view.artifact.openItems?.items?.length ?? null,
    };
    for (const [key, value] of Object.entries(counts)) {
      if (recorded.counts?.[key] !== value) problems.push(`the evidence records ${key}=${JSON.stringify(recorded.counts?.[key])}, the artifact holds ${JSON.stringify(value)}`);
    }
    if (counts.taskSemantics !== (view.snapshot.tasks ?? []).length) problems.push(`the report carries ${counts.taskSemantics} task semantic(s) for a corpus of ${(view.snapshot.tasks ?? []).length} — a silently dropped row is not a reading`);
    // the kind-isolated pointer must name this run
    const pointerFile = path.join(view.root, ".quay", "reports", "analyzers", KIND, "latest.json");
    if (!fs.existsSync(pointerFile)) problems.push(`the kind pointer ${pointerFile} is absent — the published report is not addressable`);
    else {
      const pointer = readJson(pointerFile);
      if (pointer.runId !== view.manifest.runId) problems.push(`the kind pointer names run ${JSON.stringify(pointer.runId)}, not this run`);
      const recordedPointer = evaluation.pointer ?? null;
      if (recordedPointer !== null) {
        if (recordedPointer.sha256 !== sha256(fs.readFileSync(pointerFile))) problems.push("the recorded kind-pointer digest is not the one on disk");
      }
    }
    if (problems.length > 0) fail(`${id}/REPORT`, "REPORT-MISMATCH", problems.slice(0, 6).join("; "), { problems });
    else pass(`${id}/REPORT`, `artifact ${digest.slice(0, 12)}… validates, names run ${identity.runId}, sourceHash == the frozen input hash, and carries ${Object.entries(counts).map(([key, value]) => `${key}=${value}`).join(" ")}`);
  });

  // ── COMMANDS ─────────────────────────────────────────────────────────────────────────────
  guard(`${id}/COMMANDS`, () => {
    if (isRefused(evaluation)) {
      pass(`${id}/COMMANDS`, "refused evaluation: no report was published, so this arm does not apply (the refusal itself is judged by COMMANDS/RUN-REFUSED)");
      return;
    }
    if (isPlanOnly(evaluation)) {
      pass(`${id}/COMMANDS`, "plan-only evaluation: no public run/read command is claimed");
      return;
    }
    if (view === null) view = loadEvaluation(evaluation);
    const problems = [];
    const recorded = Array.isArray(evaluation.commands) ? evaluation.commands : [];
    const byName = new Map(recorded.map((command) => [command.name, command]));
    // A `run` transcript is required when the evidence says the run came from the PUBLIC CLI. An
    // evaluation whose run was executed through the runtime API must say so (`commandSource`), so
    // a missing transcript can never be mistaken for a public run (硬规则 3b).
    const needsRunTranscript = evaluation.run?.commandSource !== "runtime-api";
    const needed = [...(needsRunTranscript ? ["run"] : []), "status", "show", "validate", "capabilities-surface", ...Q.QUERY_KINDS.map((kind) => `query-${kind}`)];
    for (const name of needed) if (!byName.has(name)) problems.push(`no recorded transcript for ${name}`);
    const read = (name) => {
      const command = byName.get(name);
      if (!command) return null;
      if (!fs.existsSync(command.file)) {
        problems.push(`${name}: the transcript ${command.file} is absent`);
        return null;
      }
      const bytes = fs.readFileSync(command.file);
      if (command.sha256 !== sha256(bytes)) problems.push(`${name}: the transcript does not hash to the recorded digest`);
      let document;
      try {
        document = JSON.parse(bytes.toString("utf8"));
      } catch (e) {
        problems.push(`${name}: the transcript is not JSON (${e.message})`);
        return null;
      }
      // `query-*` and `validate` carry their OWN exit-code rules below (not-evaluated ⇒ exit 3).
      if (document.exit !== 0 && !name.startsWith("query-") && name !== "validate") problems.push(`${name}: the public command exited ${JSON.stringify(document.exit)}`);
      const verb = name === "capabilities-surface" ? "capabilities" : name.startsWith("query-") ? "query" : name;
      if (!Array.isArray(document.argv) || !document.argv.includes(verb)) problems.push(`${name}: the recorded argv does not carry the ${verb} verb`);
      return document;
    };
    if (needsRunTranscript && !byName.has("run")) problems.push("the evidence claims a PUBLIC CLI run but records no `report run` transcript");
    const runDoc = byName.has("run") ? read("run") : null;
    if (runDoc !== null && runDoc.exit === 0 && view.manifest.phase !== "succeeded") problems.push("the `report run` transcript exited 0 but the manifest is not succeeded");
    const statusDoc = read("status");
    if (statusDoc !== null) {
      let status = null;
      try {
        status = JSON.parse(statusDoc.stdout ?? "");
      } catch {
        problems.push("status: the transcript's stdout is not JSON");
      }
      if (status !== null) {
        const phase = status?.phase ?? status?.status?.phase ?? status?.run?.phase ?? null;
        if (phase !== "succeeded") problems.push(`status: the public command reads phase ${JSON.stringify(phase)}`);
      }
    }
    const showDoc = read("show");
    if (showDoc !== null) {
      let shown = null;
      try {
        shown = JSON.parse(showDoc.stdout ?? "");
      } catch {
        problems.push("show: the transcript's stdout is not JSON");
      }
      if (shown !== null) {
        const shownReport = shown?.report ?? shown;
        if (shownReport?.identity?.reportId !== view.artifact.identity.reportId) problems.push("show: the public command returns a different report id than the artifact on disk");
        if (shownReport?.identity?.reportHash !== view.artifact.identity.reportHash) problems.push("show: the public command returns a different report hash than the artifact on disk");
      }
    }
    const validateDoc = read("validate");
    if (validateDoc !== null) {
      let validated = null;
      try {
        validated = JSON.parse(validateDoc.stdout ?? "");
      } catch {
        problems.push("validate: the transcript's stdout is not JSON");
      }
      if (validated !== null) {
        // `report validate` validates the CLAIMS report of a run. A domain run has none, so the
        // HONEST public reading is `state:"absent"` + `evaluated:false` + exit 3 — checking that
        // the command says so is the point (a silent 「ok」 over no report would be the defect).
        const claimsAbsent = validated.state === "absent" && validated.evaluated === false;
        const claimsEvaluated = (validated.ok === true || validated.valid === true) && validated.evaluated === true;
        if (claimsAbsent) {
          if (validateDoc.exit !== 3) problems.push(`validate: an absent claims report must exit 3 (got ${JSON.stringify(validateDoc.exit)})`);
        } else if (claimsEvaluated) {
          if (validateDoc.exit !== 0) problems.push(`validate: an evaluated claims report must exit 0 (got ${JSON.stringify(validateDoc.exit)})`);
        } else {
          problems.push(`validate: the command neither reports an absent claims report nor an evaluated one (state ${JSON.stringify(validated.state)}, evaluated ${JSON.stringify(validated.evaluated)})`);
        }
      }
    }
    const surfaceDoc = read("capabilities-surface");
    if (surfaceDoc !== null) {
      let surface = null;
      try {
        surface = JSON.parse(surfaceDoc.stdout ?? "");
      } catch {
        problems.push("capabilities-surface: the transcript's stdout is not JSON");
      }
      if (surface !== null) {
        const text = JSON.stringify(surface);
        for (const kind of Q.QUERY_KINDS) if (!text.includes(`"${kind}"`)) problems.push(`capabilities-surface: the declaration does not list the ${kind} query kind`);
        if (!text.includes(KIND)) problems.push("capabilities-surface: the declaration does not name the domain-history kind");
      }
    }
    // the query pages are re-derived with the SHIPPING query module from the artifact
    const frozen = Q.frozenEvidenceSourceOf(view.snapshot);
    const expected = expectedQueryTotals(view.artifact, frozen);
    const queryReadings = evaluation.queryReadings ?? {};
    for (const kind of Q.QUERY_KINDS) {
      const command = read(`query-${kind}`);
      const want = expected[kind] ?? null;
      const claim = queryReadings[kind] ?? null;
      if (command === null) continue;
      let page = null;
      try {
        page = JSON.parse(command.stdout ?? "");
      } catch {
        problems.push(`query-${kind}: the transcript's stdout is not JSON`);
        continue;
      }
      if (want === null) continue;
      if (want.state === "normalize-refused") {
        problems.push(`query-${kind}: the shipping normalizer refuses this kind (${want.code})`);
        continue;
      }
      if (page?.state !== want.state) problems.push(`query-${kind}: the public page reads ${JSON.stringify(page?.state)}, the shipping reader re-derives ${JSON.stringify(want.state)}`);
      if (page?.total !== want.total) problems.push(`query-${kind}: the public page reports total ${JSON.stringify(page?.total)}, the shipping reader re-derives ${JSON.stringify(want.total)}`);
      // the exit code is part of the reading: `not-evaluated` is exit 3, an evaluated page is exit 0
      const wantExit = want.state === "not-evaluated" ? 3 : 0;
      if (command.exit !== wantExit) problems.push(`query-${kind}: the public command exited ${JSON.stringify(command.exit)} for a ${JSON.stringify(want.state)} page (the shipping rule is exit ${wantExit})`);
      if (claim !== null && (claim.state !== page?.state || claim.total !== page?.total)) problems.push(`query-${kind}: the evidence records ${JSON.stringify(claim)}, the transcript says ${JSON.stringify({ state: page?.state, total: page?.total })}`);
    }
    if (problems.length > 0) fail(`${id}/COMMANDS`, "PUBLIC-COMMAND-MISMATCH", problems.slice(0, 8).join("; "), { problems });
    else pass(`${id}/COMMANDS`, `${recorded.length} public transcript(s) re-hash and re-read; ${Q.QUERY_KINDS.length} query page(s) agree with the shipping reader's own re-derivation`);
  });

  // ── REPLAY ───────────────────────────────────────────────────────────────────────────────
  guard(`${id}/REPLAY`, () => {
    if (isRefused(evaluation)) {
      pass(`${id}/REPLAY`, "refused evaluation: no report was published, so this arm does not apply (the refusal itself is judged by REPLAY/RUN-REFUSED)");
      return;
    }
    if (isPlanOnly(evaluation)) {
      pass(`${id}/REPLAY`, "plan-only evaluation: no raw reply exists to replay");
      return;
    }
    if (view === null) view = loadEvaluation(evaluation);
    const problems = [];
    const shardsDir = path.join(view.root, ".quay", "reports", "analyzers", KIND, "shards");
    requireInput(fs.existsSync(shardsDir), "SHARD-CACHE-ABSENT", `${id}: ${shardsDir} is absent — the raw replies were deleted, so no replay is possible`);
    const planFingerprint = view.manifest.analyzer?.plan?.fingerprint ?? null;
    const inputHash = view.manifest.analyzer?.frozenInput?.inputHash ?? null;
    requireInput(planFingerprint !== null && inputHash !== null, "PLAN-BINDING-ABSENT", `${id}: the manifest carries no plan/input binding to match shards against`);
    const files = fs.readdirSync(shardsDir).filter((name) => name.endsWith(".json")).sort();
    const mine = [];
    for (const name of files) {
      let record;
      try {
        record = readJson(path.join(shardsDir, name));
      } catch (e) {
        problems.push(`${name}: unreadable (${e.message})`);
        continue;
      }
      if (record?.identity?.kind !== KIND) continue;
      if (record.identity.planFingerprint !== planFingerprint || record.identity.inputHash !== inputHash) continue;
      mine.push({ name, record });
    }
    const plannedShards = view.manifest.analyzer?.plan?.shards ?? [];
    if (mine.length !== plannedShards.length) problems.push(`the cache holds ${mine.length} shard(s) for this plan, the accepted plan names ${plannedShards.length}`);
    const corpus = TP.buildTaskCorpus(view.snapshot, view.snapshot.frozenAt
      ? { basis: "observed", precision: "second", at: view.snapshot.frozenAt, interval: null }
      : { basis: "observed", precision: "unknown", at: null, interval: null });
    const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId));
    const payloadByShard = new Map();
    for (const { record } of mine) payloadByShard.set(record.shardId, record.payload ?? null);
    let matching = 0;
    for (const { name, record } of mine) {
      if (typeof record.identity.model !== "string" || record.identity.model.startsWith("model:unresolved:")) problems.push(`${name}: the shard identity's model axis reads ${JSON.stringify(record.identity.model)}`);
      const text = String(record.rawText ?? "");
      if (text.trim() === "") {
        problems.push(`${name}: the shard carries no raw reply text — a replay with nothing to replay is not complete`);
        continue;
      }
      let decoded;
      if (record.shardId.startsWith(TP.TASK_UNIT_SHARD_PREFIX)) {
        const unitId = TP.unitIdOfShard(record.shardId);
        const unit = units.find((candidate) => candidate.unitId === unitId) ?? null;
        decoded = unit === null ? { ok: false, code: "unknown-unit", reason: `no planned unit ${unitId}` } : TC.decodeUnitAnswer({ shardId: record.shardId, unit, corpus, text });
      } else if (record.shardId === TP.TASK_SYNTHESIS_SHARD_ID) {
        const answered = units.map((unit) => ({
          unitId: unit.unitId,
          taskIds: [...unit.taskIds],
          answer: payloadByShard.get(`${TP.TASK_UNIT_SHARD_PREFIX}${unit.unitId}`) ?? null,
        }));
        decoded = TC.decodeSynthesisAnswer({ shardId: record.shardId, corpus, units: answered, text });
      } else {
        decoded = { ok: false, code: "unknown-shard", reason: `unrecognized shard id ${JSON.stringify(record.shardId)}` };
      }
      if (!decoded.ok) {
        problems.push(`${name} (${record.shardId}): the shipping codec refuses the recorded reply [${decoded.code}] ${decoded.reason}`);
        continue;
      }
      const digest = TC.payloadDigest(decoded.value);
      if (digest !== record.digest) problems.push(`${name} (${record.shardId}): the recorded reply re-decodes to ${digest.slice(0, 12)}…, the run stored ${String(record.digest).slice(0, 12)}…`);
      else matching += 1;
    }
    const recordedReplay = evaluation.replay ?? {};
    if (recordedReplay.shards !== mine.length) problems.push(`the evidence records replay.shards=${JSON.stringify(recordedReplay.shards)}, the cache holds ${mine.length}`);
    if (recordedReplay.matching !== matching) problems.push(`the evidence records replay.matching=${JSON.stringify(recordedReplay.matching)}, this replay matched ${matching}`);
    if (recordedReplay.modelCalls !== 0) problems.push(`the evidence records replay.modelCalls=${JSON.stringify(recordedReplay.modelCalls)} — a replay costs zero`);
    if (problems.length > 0) fail(`${id}/REPLAY`, "REPLAY-MISMATCH", problems.slice(0, 6).join("; "), { problems });
    else pass(`${id}/REPLAY`, `${mine.length} recorded raw repl(y/ies) re-decode through the shipping codec to the stored payload digest (0 model calls): ${matching}/${mine.length} match`);
  });

  // ── CITATIONS ────────────────────────────────────────────────────────────────────────────
  guard(`${id}/CITATIONS`, () => {
    if (isRefused(evaluation)) {
      pass(`${id}/CITATIONS`, "refused evaluation: no report was published, so this arm does not apply (the refusal itself is judged by CITATIONS/RUN-REFUSED)");
      return;
    }
    if (isPlanOnly(evaluation)) {
      pass(`${id}/CITATIONS`, "plan-only evaluation: no report citation exists to verify");
      return;
    }
    if (view === null) view = loadEvaluation(evaluation);
    const problems = [];
    const frozen = Q.frozenEvidenceSourceOf(view.snapshot);
    if (frozen === null) {
      fail(`${id}/CITATIONS`, "FROZEN-SOURCE-ABSENT", "the frozen snapshot does not narrow to an evidence source");
      return;
    }
    const { refs } = Q.evidenceRefsOf(view.artifact);
    if (refs.length === 0) problems.push("the report carries no evidence reference at all");
    let verified = 0;
    const refused = [];
    for (const ref of refs) {
      const read = Q.readDomainEvidence({ report: view.artifact, evidenceId: ref.evidenceId, frozen });
      if (read.state === "verified") verified += 1;
      else refused.push({ evidenceId: ref.evidenceId, state: read.state, code: read.code, reason: read.reason });
    }
    if (refused.length > 0) problems.push(`${refused.length} of ${refs.length} evidence id(s) do not verify against the frozen bytes: ${refused.slice(0, 3).map((entry) => `${entry.evidenceId}[${entry.state}/${entry.code}]`).join(", ")}`);
    const recorded = evaluation.citations ?? null;
    if (recorded !== null) {
      if (recorded.refs !== refs.length) problems.push(`the evidence records ${JSON.stringify(recorded.refs)} ref(s), the report carries ${refs.length}`);
      if (recorded.verified !== verified) problems.push(`the evidence records ${JSON.stringify(recorded.verified)} verified ref(s), this check verified ${verified}`);
    }
    // Every MODEL-DERIVED item must cite frozen evidence (a judgement with no material is an
    // assertion). A MECHANICAL item is the opposite case: it IS the frozen reading, so it carries
    // `evidenceType: "mechanical"` and no citation — the two are kept apart, ⛔ never folded.
    let modelItems = 0;
    let modelCited = 0;
    for (const collection of ["themes", "relations", "developments", "openItems"]) {
      for (const item of view.artifact[collection]?.items ?? []) {
        const evidenceType = String(item?.evidenceType ?? item?.provenance?.evidenceType ?? "");
        const mechanical = evidenceType === "mechanical";
        const cited = Array.isArray(item.evidence) ? item.evidence.length : 0;
        const members = collection === "themes" && Array.isArray(item.members) ? item.members.length : 0;
        if (!mechanical) {
          modelItems += 1;
          if (cited > 0) modelCited += 1;
        }
        if (!mechanical && cited === 0 && members === 0) problems.push(`${collection} item ${JSON.stringify(item.themeId ?? item.relationId ?? item.developmentId ?? item.openItemId)} is a model judgement that carries neither evidence nor members`);
      }
    }
    if (!(modelCited > 0)) problems.push("not one model-derived item cites frozen evidence — the report's judgements are unfalsifiable");
    if (problems.length > 0) fail(`${id}/CITATIONS`, "CITATION-NOT-VERIFIED", problems.slice(0, 6).join("; "), { problems, refused: refused.slice(0, 10) });
    else pass(`${id}/CITATIONS`, `all ${refs.length} evidence id(s) re-serve their frozen bytes with re-derived rawHash/excerptHash, and every model-derived item cites frozen material`);
  });

  // ── COVERAGE ─────────────────────────────────────────────────────────────────────────────
  guard(`${id}/COVERAGE`, () => {
    if (isRefused(evaluation)) {
      pass(`${id}/COVERAGE`, "refused evaluation: no report was published, so this arm does not apply (the refusal itself is judged by COVERAGE/RUN-REFUSED)");
      return;
    }
    if (isPlanOnly(evaluation)) {
      pass(`${id}/COVERAGE`, "plan-only evaluation: coverage is a property of a report, and no report is claimed");
      return;
    }
    if (view === null) view = loadEvaluation(evaluation);
    const problems = [];
    const coverage = Array.isArray(view.artifact.coverage) ? view.artifact.coverage : [];
    if (coverage.length === 0) problems.push("the report carries no coverage reading");
    const taskCoverage = coverage.find((entry) => entry.source === "task") ?? null;
    const selected = (view.snapshot.tasks ?? []).length;
    const isEvaluated = (state) => typeof state === "string" && state.startsWith("evaluated");
    if (taskCoverage === null) problems.push("the report carries no `task` coverage row");
    else {
      if (!isEvaluated(taskCoverage.state)) problems.push(`the task family reads ${JSON.stringify(taskCoverage.state)}`);
      if (taskCoverage.recordCount !== selected) problems.push(`the task family retains ${JSON.stringify(taskCoverage.recordCount)} record(s) for a corpus of ${selected}`);
    }
    const uncollected = TA.TASK_ONLY_UNCOLLECTED_FAMILIES;
    for (const family of uncollected) {
      const row = coverage.find((entry) => entry.source === family) ?? null;
      if (row === null) {
        problems.push(`no coverage row for ${family} — 「not collected」 must be stated, not omitted`);
        continue;
      }
      if (isEvaluated(row.state)) problems.push(`${family} reads ${JSON.stringify(row.state)} — an uncollected family may never be reported as evaluated (let alone evaluated-zero)`);
      if (row.recordCount !== null) problems.push(`${family} carries recordCount ${JSON.stringify(row.recordCount)} while unevaluated (硬规则 6: 未采集 不得携带计数值)`);
    }
    const recorded = Array.isArray(evaluation.coverage) ? evaluation.coverage : [];
    for (const row of recorded) {
      const actual = coverage.find((entry) => entry.source === row.family) ?? null;
      if (actual === null) {
        problems.push(`the evidence records a coverage row for ${row.family} the report does not carry`);
        continue;
      }
      if (actual.state !== row.state || actual.recordCount !== row.recordCount) {
        problems.push(`coverage ${row.family}: the evidence records ${JSON.stringify({ state: row.state, recordCount: row.recordCount })}, the report says ${JSON.stringify({ state: actual.state, recordCount: actual.recordCount })}`);
      }
    }
    if (problems.length > 0) fail(`${id}/COVERAGE`, "COVERAGE-FABRICATED", problems.slice(0, 6).join("; "), { problems });
    else pass(`${id}/COVERAGE`, `task family evaluated with ${selected} record(s); ${uncollected.length} uncollected famil(y/ies) carry no count (${uncollected.join(", ")})`);
  });

  // ── AUTHORITY (model judgments vs mechanical facts) ──────────────────────────────────────
  guard(`${id}/AUTHORITY`, () => {
    if (isRefused(evaluation)) {
      pass(`${id}/AUTHORITY`, "refused evaluation: no report was published, so this arm does not apply (the refusal itself is judged by AUTHORITY/RUN-REFUSED)");
      return;
    }
    if (isPlanOnly(evaluation)) {
      pass(`${id}/AUTHORITY`, "plan-only evaluation: authority attribution is a property of a report");
      return;
    }
    if (view === null) view = loadEvaluation(evaluation);
    const problems = [];
    const analysis = view.artifact.analysis ?? {};
    if (analysis.synthesis !== "model") problems.push(`analysis.synthesis reads ${JSON.stringify(analysis.synthesis)}`);
    if (!(analysis.modelCalls > 0)) problems.push(`analysis.modelCalls reads ${JSON.stringify(analysis.modelCalls)}`);
    if (view.manifest.analyzer?.transport?.mode !== "model") problems.push("the manifest transport is not model");
    const comparison = view.artifact.comparison ?? null;
    if (comparison === null) problems.push("the report carries no mechanical comparison block — model judgment and mechanical fact are not separated");
    else {
      const mechanical = (comparison.fields ?? []).filter((field) => String(field.left?.authority ?? "") !== "model" && String(field.right?.authority ?? "") !== "model");
      if (mechanical.length === 0) problems.push("the comparison block carries no mechanically-authoritative field");
      if (typeof comparison.basis !== "string" || comparison.basis.trim() === "") problems.push("the comparison block names no basis");
    }
    const mechanicalFields = (view.artifact.taskSemantics?.items ?? []).flatMap((task) => [task?.status, task?.labels, task?.bodyHash]);
    const withAuthority = mechanicalFields.filter((field) => field && typeof field.authority === "string");
    if (withAuthority.length === 0) problems.push("no task-level field carries a field authority reading");
    const modelAttributed = withAuthority.filter((field) => field.authority === "model");
    if (modelAttributed.length === withAuthority.length && withAuthority.length > 0) problems.push("every task-level field is attributed to the model — mechanical facts are no longer distinguishable");
    if (problems.length > 0) fail(`${id}/AUTHORITY`, "AUTHORITY-NOT-SEPARATED", problems.slice(0, 5).join("; "), { problems });
    else pass(`${id}/AUTHORITY`, `synthesis=model with ${analysis.modelCalls} call(s); the mechanical comparison carries ${(comparison.fields ?? []).length} field(s) and ${withAuthority.length - modelAttributed.length}/${withAuthority.length} task-level field authority reading(s) are mechanical`);
  });

  // ── SAMPLES (the independent review) ────────────────────────────────────────────────────
  guard(`${id}/SAMPLES`, () => {
    if (isRefused(evaluation)) {
      pass(`${id}/SAMPLES`, "refused evaluation: no report was published, so this arm does not apply (the refusal itself is judged by SAMPLES/RUN-REFUSED)");
      return;
    }
    if (isPlanOnly(evaluation)) {
      pass(`${id}/SAMPLES`, "plan-only evaluation: the semantic sample review applies to a published report");
      return;
    }
    if (view === null) view = loadEvaluation(evaluation);
    const problems = [];
    const samples = Array.isArray(evaluation.samples) ? evaluation.samples : [];
    const verdicts = new Set(["supported", "adverse", "unresolved"]);
    if (samples.length === 0) problems.push("no reviewed sample is recorded");
    for (const [index, sample] of samples.entries()) {
      const at = `samples[${index}]`;
      if (!verdicts.has(sample?.verdict)) problems.push(`${at}: verdict ${JSON.stringify(sample?.verdict)} is not one of ${[...verdicts].join("/")}`);
      if (typeof sample?.rationale !== "string" || sample.rationale.trim().length < 20) problems.push(`${at}: no rationale (a verdict with no stated reason is not a review)`);
      if (typeof sample?.collection !== "string" || typeof sample?.itemKey !== "string") problems.push(`${at}: the sample names no report item`);
      else {
        const items = view.artifact[sample.collection]?.items ?? [];
        const item = items.find((candidate) => Object.values(candidate).includes(sample.itemKey) || String(candidate?.key ?? "") === sample.itemKey);
        if (item === undefined) problems.push(`${at}: ${sample.collection} carries no item ${JSON.stringify(sample.itemKey)}`);
      }
      const ids = Array.isArray(sample?.evidenceIds) ? sample.evidenceIds : [];
      if (ids.length === 0) problems.push(`${at}: the sample cites no frozen evidence id`);
      const frozen = Q.frozenEvidenceSourceOf(view.snapshot);
      for (const evidenceId of ids) {
        const read = Q.readDomainEvidence({ report: view.artifact, evidenceId, frozen });
        if (read.state !== "verified") problems.push(`${at}: evidence ${JSON.stringify(evidenceId)} does not verify (${read.state}/${read.code})`);
      }
      if (sample?.verdict === "adverse") {
        if (typeof sample?.disposition !== "string" || sample.disposition.trim() === "") problems.push(`${at}: an adverse sample carries no disposition — a defect that was seen may not be recorded as a pass`);
        else if (/^(pass|done|accepted)$/i.test(sample.disposition.trim())) problems.push(`${at}: an adverse sample's disposition reads ${JSON.stringify(sample.disposition)} — 「adverse」 may never be recorded as a pass`);
      }
      if (sample?.verdict === "unresolved") {
        if (typeof sample?.openQuestion !== "string" || sample.openQuestion.trim().length < 10) problems.push(`${at}: an unresolved sample must name the open question`);
      }
    }
    const seen = new Set(samples.map((sample) => sample?.verdict));
    for (const verdict of ["supported", "adverse", "unresolved"]) {
      if (!seen.has(verdict)) problems.push(`no ${verdict} sample was reviewed — the review must cover all three readings, not only the favourable one`);
    }
    if (problems.length > 0) fail(`${id}/SAMPLES`, "SAMPLES-UNSUPPORTED", problems.slice(0, 8).join("; "), { problems });
    else pass(`${id}/SAMPLES`, `${samples.length} reviewed sample(s) covering supported/adverse/unresolved; every cited evidence id re-verifies against the frozen bytes`);
  });

  // ── SOURCE-STORE ────────────────────────────────────────────────────────────────────────
  guard(`${id}/SOURCE-STORE`, () => {
    if (view === null) view = loadEvaluation(evaluation);
    const problems = [];
    const sourceStore = evaluation.sourceStore ?? {};
    for (const side of ["tasksBefore", "tasksAfter", "goalsBefore", "goalsAfter"]) {
      if (sourceStore[side] === undefined || sourceStore[side] === null) problems.push(`sourceStore.${side} is missing`);
    }
    const changed = Array.isArray(sourceStore.changedFiles) ? sourceStore.changedFiles : null;
    if (changed === null) problems.push("sourceStore.changedFiles is missing — the evaluation's write set was not recorded");
    else if (changed.length > 0 && !isRefused(evaluation)) problems.push(`the evaluation changed ${changed.length} source file(s): ${changed.slice(0, 5).join(", ")}`);
    if (!isRefused(evaluation)) {
      if (sourceStore.tasksBefore?.digest !== sourceStore.tasksAfter?.digest) problems.push("the task-store digest moved across the evaluation");
      if (sourceStore.goalsBefore?.digest !== sourceStore.goalsAfter?.digest) problems.push("the goal-store digest moved across the evaluation");
    } else if (sourceStore.tasksBefore?.digest === null || sourceStore.tasksBefore?.digest === undefined) {
      problems.push("the refused evaluation carries no before-reading of the task store");
    }
    // the write set is RE-DERIVED from the bundle's own per-file maps, not taken from a claim
    const producer = view.producer.sourceBefore && view.producer.sourceAfter
      ? { tasksBefore: view.producer.sourceBefore.tasks, tasksAfter: view.producer.sourceAfter.tasks, goalsBefore: view.producer.sourceBefore.goals, goalsAfter: view.producer.sourceAfter.goals }
      : null;
    let derivedChanged = null;
    if (producer === null) {
      // A refused run's bundle stops at the failure: there is no post-run store reading to compare
      // against, and the arm says so instead of inventing one.
      if (!isRefused(evaluation)) problems.push("the producer bundle carries no before/after store readings");
    } else {
      derivedChanged = [];
      for (const [label, before, after] of [
        ["tasks", producer.tasksBefore, producer.tasksAfter],
        ["goals", producer.goalsBefore, producer.goalsAfter],
      ]) {
        const beforeFiles = before?.files ?? {};
        const afterFiles = after?.files ?? {};
        for (const rel of new Set([...Object.keys(beforeFiles), ...Object.keys(afterFiles)])) {
          if (beforeFiles[rel] !== afterFiles[rel]) derivedChanged.push(`${label}/${rel}`);
        }
        if (sourceStore[`${label}Before`]?.digest !== before?.digest) problems.push(`the evidence records the ${label} before-digest ${String(sourceStore[`${label}Before`]?.digest).slice(0, 12)}…, the bundle holds ${String(before?.digest).slice(0, 12)}…`);
        if (sourceStore[`${label}After`]?.digest !== after?.digest) problems.push(`the evidence records the ${label} after-digest ${String(sourceStore[`${label}After`]?.digest).slice(0, 12)}…, the bundle holds ${String(after?.digest).slice(0, 12)}…`);
        if (sourceStore[`${label}Before`]?.count !== before?.count) problems.push(`the evidence records ${label}Before.count=${JSON.stringify(sourceStore[`${label}Before`]?.count)}, the bundle holds ${JSON.stringify(before?.count)}`);
      }
      if (derivedChanged.length > 0) problems.push(`the bundle's own before/after maps show ${derivedChanged.length} changed source file(s): ${derivedChanged.slice(0, 5).join(", ")}`);
      if (changed !== null && changed.length !== derivedChanged.length) problems.push(`the evidence records ${changed.length} changed file(s) but the bundle's maps derive ${derivedChanged.length}`);
    }
    // the frozen rows must re-derive their own body hashes (the frozen half of the proof)
    const frozenRows = view.snapshot.tasks ?? [];
    const badBody = frozenRows.filter((task) => {
      if (task.body?.value === null || task.body?.value === undefined) return false;
      return sha256(String(task.body.value)) !== task.body.hash;
    });
    if (badBody.length > 0) problems.push(`${badBody.length} frozen row body hash(es) do not re-derive (${badBody.slice(0, 3).map((task) => task.taskId).join(", ")})`);
    // freshness: the live store is read again. A source that moved since the freeze is a FRESHNESS
    // fact — the frozen evidence stays valid and is ⛔ never rewritten to match today's bytes.
    const live = LIVE.get(view.root) ?? null;
    const freshness = { state: "unavailable", fresh: 0, moved: [], absent: [] };
    if (live !== null && live.state === "evaluated") {
      const liveById = new Map(live.tasks.map((task) => [String(task.id), task]));
      freshness.state = "evaluated";
      for (const task of frozenRows) {
        const entry = liveById.get(task.taskId) ?? null;
        if (entry === null) {
          freshness.absent.push(task.taskId);
          continue;
        }
        if (task.body?.value === null || task.body?.value === undefined) continue;
        if (sha256(String(entry.body ?? "")) === task.body.hash) freshness.fresh += 1;
        else freshness.moved.push(task.taskId);
      }
    } else if (live !== null) {
      freshness.reason = live.reason ?? null;
    }
    if (problems.length > 0) fail(`${id}/SOURCE-STORE`, "SOURCE-STORE-MOVED", problems.slice(0, 6).join("; "), { problems, freshness });
    else {
      const write = derivedChanged === null ? "not derived" : `${derivedChanged.length} changed file(s)`;
      pass(`${id}/SOURCE-STORE`, `the evaluation's write set is ${write} (tasks+goals only), both store digests are equal before/after, every frozen body re-derives, and the live store reads ${freshness.state === "evaluated" ? `${freshness.fresh} fresh / ${freshness.moved.length} moved / ${freshness.absent.length} absent since the freeze` : `${freshness.state}${freshness.reason ? ` (${freshness.reason})` : ""}`}`, { freshness });
    }
  });
}

// ── ARM: PRESERVED-OTHER-KIND-LATEST ───────────────────────────────────────────────────────
{
  const arm = "PRESERVED-OTHER-KIND-LATEST";
  guard(arm, () => {
    requireInput(evidence !== null, "EVIDENCE-ABSENT", "no evidence document was readable");
    const preserved = evidence.preservedOtherKindLatest ?? {};
    const problems = [];
    if (typeof preserved.file !== "string") problems.push("preservedOtherKindLatest.file is missing");
    if (preserved.unchanged !== true) problems.push(`preservedOtherKindLatest.unchanged reads ${JSON.stringify(preserved.unchanged)}`);
    if (Array.isArray(preserved.readings) && preserved.readings.length > 0) {
      for (const reading of preserved.readings) {
        if (reading.before !== reading.after) problems.push(`${reading.file}: the digest moved across the evaluation (${String(reading.before).slice(0, 12)}… → ${String(reading.after).slice(0, 12)}…)`);
        if (fs.existsSync(reading.file)) {
          const now = sha256(fs.readFileSync(reading.file));
          if (reading.after !== now) problems.push(`${reading.file}: the pointer now hashes to ${now.slice(0, 12)}…, the recorded after-reading is ${String(reading.after).slice(0, 12)}…`);
        } else if (reading.after !== null) problems.push(`${reading.file}: the pointer was recorded but is absent on disk now`);
      }
    } else problems.push("preservedOtherKindLatest.readings is empty");
    if (problems.length > 0) fail(arm, "OTHER-KIND-LATEST-MOVED", problems.slice(0, 5).join("; "), { problems });
    else pass(arm, `${preserved.readings.length} other-kind pointer(s) are byte-identical before/after and still match on disk (${preserved.file})`);
  });
}

// ── ARM: REVIEW (the verdict summary across evaluations) ───────────────────────────────────
{
  const arm = "REVIEW";
  guard(arm, () => {
    requireInput(evidence !== null, "EVIDENCE-ABSENT", "no evidence document was readable");
    const problems = [];
    const review = evidence.review ?? {};
    if (typeof review.reviewedBy !== "string" || review.reviewedBy.trim() === "") problems.push("review.reviewedBy is missing");
    if (typeof review.reviewedAt !== "string" || !Number.isFinite(Date.parse(review.reviewedAt))) problems.push("review.reviewedAt is missing or not a timestamp");
    if (typeof review.method !== "string" || review.method.trim().length < 20) problems.push("review.method does not state how the samples were reviewed");
    if (!Array.isArray(evidence.limitations) || evidence.limitations.length === 0) problems.push("evidence.limitations is empty — a real evaluation always has stated limits");
    else for (const limitation of evidence.limitations) {
      if (typeof limitation !== "string" || limitation.trim().length < 10) problems.push(`a limitation reads ${JSON.stringify(limitation)} — an unstated limit is not a limit`);
    }
    const roleRequired = Array.isArray(evidence.scope?.requiredRoles) ? evidence.scope.requiredRoles : [];
    if (roleRequired.length === 0) problems.push("scope.requiredRoles is empty — the evidence does not say which AC arms it is carrying");
    for (const role of roleRequired) {
      if (!(evidence.evaluations ?? []).some((evaluation) => evaluation.role === role)) problems.push(`no evaluation carries the ${role} role — the AC names that arm`);
    }
    if (problems.length > 0) fail(arm, "REVIEW-INCOMPLETE", problems.slice(0, 6).join("; "), { problems });
    else pass(arm, `review recorded by ${review.reviewedBy} at ${review.reviewedAt}; ${evidence.limitations.length} stated limitation(s); all four declared roles are present`);
  });
}

// ── ARM: REQUIRED-ARMS (what the AC demands to be PUBLISHED) ───────────────────────────────
// ⛔ This is the arm that must not be softened. A real-model invocation whose answer the shipping
// validator REJECTED is recorded honestly as a refusal — and a refusal is NOT a published real
// evaluation. The AC names arms that must be published (`scope.publishedRoles`); if one of them
// only produced a refusal, the criterion FAILS by name, no matter how well the refusal itself was
// verified (硬规则: 「跑过了、被拒了」 ≠ 「评估通过了」).
{
  const arm = "REQUIRED-ARMS";
  guard(arm, () => {
    requireInput(evidence !== null, "EVIDENCE-ABSENT", "no evidence document was readable");
    const published = Array.isArray(evidence.scope?.publishedRoles) ? evidence.scope.publishedRoles : [];
    const problems = [];
    if (published.length === 0) problems.push("scope.publishedRoles is empty — the evidence does not say which arms must be PUBLISHED");
    for (const role of published) {
      const matching = (evidence.evaluations ?? []).filter((evaluation) => evaluation.role === role);
      if (matching.length === 0) {
        problems.push(`no evaluation carries the ${role} role`);
        continue;
      }
      const runnable = matching.filter((evaluation) => evaluation.kind === "real-run");
      if (runnable.length === 0) {
        const refused = matching.map((evaluation) => `${evaluation.id}:${evaluation.kind}${evaluation.refusal?.code ? `[${evaluation.refusal.code}]` : ""}`).join(", ");
        problems.push(`the ${role} arm is not PUBLISHED (${refused}) — a refused or plan-only reading cannot satisfy an AC arm that requires a real evaluation`);
      }
    }
    if (problems.length > 0) fail(arm, "REQUIRED-ARM-NOT-PUBLISHED", problems.slice(0, 6).join("; "), { problems });
    else pass(arm, `${published.length} required arm(s) are published real-model evaluations (${published.join(", ")})`);
  });
}

// ── ARM: CONTROL-* (the criterion can fail) ────────────────────────────────────────────────
{
  // Each control forges ONE reading over a copy and runs the SAME detector the real arm uses.
  const controls = [
    {
      arm: "CONTROL-REPLAY-ONLY",
      forge: () => {
        const sample = EVALUATIONS.find((evaluation) => evaluation.kind === "real-run" || evaluation.kind === "refused-real-run") ?? null;
        if (sample === null) throw new NotEvaluated("NO-EVALUATION", "no evaluation is present, so there is no run receipt to forge — this control cannot be exercised");
        const view = loadEvaluation(sample);
        const forged = JSON.parse(JSON.stringify(view.manifest));
        forged.analyzer.transport = { mode: "replay", reason: "forged control" };
        forged.progress.modelCalls = 0;
        forged.modelCalls = [];
        forged.usage = { ...(forged.usage ?? {}), actual: null };
        return replayOnlyProblem(forged);
      },
    },
    {
      arm: "CONTROL-PREIMPLEMENTATION",
      forge: () => preimplementationProblem({ createdAt: "2020-01-01T00:00:00.000Z" }, BOUNDARY_ISO ?? new Date().toISOString()),
    },
    {
      arm: "CONTROL-CITATION-MISMATCH",
      forge: () => {
        const sample = EVALUATIONS.find((evaluation) => evaluation.kind === "real-run") ?? null;
        if (sample === null) throw new NotEvaluated("NO-PUBLISHED-REPORT", "no evaluation published a report, so there is no citation to forge — this control cannot be exercised");
        const view = loadEvaluation(sample);
        const frozen = Q.frozenEvidenceSourceOf(view.snapshot);
        const { refs } = Q.evidenceRefsOf(view.artifact);
        const target = refs.find((ref) => ref.locator?.source === "task");
        if (target === undefined) return null;
        const forgedSnapshot = JSON.parse(JSON.stringify(view.snapshot));
        // flip ONE frozen body byte: the span that cites it must stop verifying
        const row = forgedSnapshot.tasks.find((task) => task.taskId === target.locator.ref);
        if (row?.body && typeof row.body.value === "string" && row.body.value.length > 0) row.body.value = `${row.body.value.slice(0, -1)}${row.body.value.endsWith("x") ? "y" : "x"}`;
        const forgedFrozen = Q.frozenEvidenceSourceOf(forgedSnapshot);
        const read = Q.readDomainEvidence({ report: view.artifact, evidenceId: target.evidenceId, frozen: forgedFrozen });
        return read.state === "verified" ? null : `${target.evidenceId} stopped verifying (${read.state}/${read.code}) after one frozen body byte moved`;
      },
    },
  ];
  for (const control of controls) {
    guard(control.arm, () => {
      if (INJECTED === control.arm.replace(/^CONTROL-/, "").toLowerCase() || INJECTED === control.arm.toLowerCase()) {
        fail(control.arm, "CONTROL-DISABLED", `--inject-control-failure disabled the ${control.arm} forgery, so the detector had nothing to catch — a criterion that cannot be made to fail is not a measurement`);
        return;
      }
      let detected = null;
      try {
        detected = control.forge();
      } catch (e) {
        if (e instanceof NotEvaluated) throw e;
        detected = `the forged control itself failed: ${(e && e.message) || String(e)}`;
      }
      if (detected === null) fail(control.arm, "CONTROL-NOT-DETECTED", "the forged reading was NOT rejected — the detector is not load-bearing");
      else pass(control.arm, `the forged reading is rejected by name: ${detected}`);
    });
  }
}

// ── verdict ─────────────────────────────────────────────────────────────────────────────────
const failed = RESULTS.filter((result) => result.state === "fail");
const notEvaluatedResults = RESULTS.filter((result) => result.state === "not-evaluated");
const verdict = failed.length > 0 ? "fail" : notEvaluatedResults.length > 0 ? "not-evaluated" : "pass";
const document = {
  schema: "quay-domain-history-real-evaluation-check/v1",
  command: "domain-history-real-evaluation --check",
  evidenceFile: EVIDENCE_FILE,
  verdict,
  evaluated: notEvaluatedResults.length === 0,
  counts: { pass: RESULTS.filter((result) => result.state === "pass").length, fail: failed.length, notEvaluated: notEvaluatedResults.length },
  results: RESULTS,
};

if (WANT_JSON) {
  process.stdout.write(JSON.stringify(document, null, 2) + "\n");
} else {
  for (const result of RESULTS) {
    const tag = result.state === "pass" ? "PASS" : result.state === "fail" ? "FAIL" : "NOT-EVALUATED";
    process.stdout.write(`${tag}  ${result.arm}  ${result.detail ?? ""}\n`);
  }
  process.stdout.write(`\n${verdict.toUpperCase()}  ${document.counts.pass} pass / ${document.counts.fail} fail / ${document.counts.notEvaluated} not-evaluated\n`);
}
process.exit(verdict === "pass" ? 0 : verdict === "fail" ? 1 : 3);
