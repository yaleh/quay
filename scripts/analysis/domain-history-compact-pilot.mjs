#!/usr/bin/env node
// scripts/analysis/domain-history-compact-pilot.mjs — the CRITERION of the compact answer
// contract's bounded real-model pilot (task gap-domain-history-compact-answer-pilot; GOAL-932 /
// AC-1108).
//
// ── WHAT THIS ANSWERS ───────────────────────────────────────────────────────────────────────
// 「在【当前配置的真实模型】上、按【已落地的 v5 短引用契约】、在【三个已授权项目】里各跑一小片，
//   是不是真的成功发布了可复核的报告；而且那三次是【新】调用、没有重试、没有改预算、没有换模型？」
//
// ⛔ THIS SCRIPT MAKES NO MODEL CALL AND WRITES NOTHING. It is a READ-ONLY checker over evidence
//    somebody else produced (`domain-history-compact-pilot-produce.mjs --launch`). 硬规则 4 推论三:
//    a criterion that can produce its own input proves 「能产出」, not 「已产出」.
//
// Every arm is derived from DISK, not from the evidence document's prose:
//
//   EVIDENCE-SHAPE     the document names its implementation, scope, per-workspace campaigns and
//                      limitations; an ABSENT field is not a pass (硬规则 6).
//   IMPLEMENTATION     the shipping compact contract is the SHIPPING one (prompt/codec/catalog
//                      versions), every recorded source still hashes to its recorded digest, and
//                      the recorded boundary is the commit that introduced the contract — read
//                      from git, ⛔ never from a constant.
//   SCOPE              the three declared workspaces are the three the AC names, each carries ONE
//                      declared failure shape, and the declared slice is a SMALL set (one unit).
//   <id>/PREFLIGHT     the zero-model preflight exists, launcher-free (modelCalls 0), declares the
//                      shipping budget UNWIDENED, retries 0, and DERIVES one unit + one synthesis
//                      shard per workspace (⛔ an expanded/unknown paid scope is refused here).
//   <id>/RUN           the run on disk is a REAL model transport: transport.mode=model, a per-call
//                      ledger, usage.actual non-null, a RESOLVED producer binding, and NOT ONE
//                      reused/cached shard (a cache hit is not a new producer running). A
//                      replay-only receipt is refused BY NAME.
//   <id>/POSTDATE      the run is NEWER than the contract's landing commit (a preimplementation
//                      run cannot be evidence for the implementation).
//   <id>/SHAPE         the declared failure shape is represented by the INPUT and by the RETAINED
//                      origin bytes: the slice's task ids ARE the rejected unit's own ids, and the
//                      origin reply exhibits the shape (an unfrozen heading / a mis-placed evidence
//                      array / a document that does not parse).
//   <id>/REPORT        the artifact re-hashes, the shipping contract accepts it, its `sourceHash`
//                      is the run's own frozen-input hash, and its id agrees with `report show`.
//   <id>/COMMANDS      every PUBLIC transcript is re-hashed and its SEMANTIC reading re-derived:
//                      `report query --all` totals recomputed with the shipping query module,
//                      `report validate` evaluated, `report status` succeeded.
//   <id>/REPLAY        every recorded raw reply is re-decoded through the SHIPPING compact codec
//                      under a catalog RE-DERIVED from the frozen snapshot; an accepted reply must
//                      reproduce the payload digest the run stored, a rejected one must reproduce
//                      its recorded refusal code.
//   <id>/CITATIONS     every evidence id is re-served by the shipping evidence reader against the
//                      frozen bytes (a valid JSON report is not semantic support).
//   <id>/SOURCE-STORE  the source store did not move: the before/after digests agree AND the
//                      recorded delta contains no task/goal file.
//   PRESERVED-OTHER-KIND-LATEST   the other kind's `latest.json` is byte-identical before/after.
//   REVIEW             the independent reviewer is somebody OTHER than the producer, and the record
//                      says how the samples were judged.
//   <id>/SEMANTIC-REVIEW  every sample resolves to a REAL report item and to evidence ids the
//                      shipping reader VERIFIES; an ADVERSE sample keeps the pilot unfinished and
//                      an UNRESOLVED one is a named not-evaluated (a refusal is not a success).
//   REQUIRED-ARMS      ALL THREE workspaces published. A refused/failed campaign fails this arm by
//                      name — 「the run was made」 is not 「the pilot passed」.
//   LIMITATIONS        the stated limits exist and say SMALL DIAGNOSTIC (not full Q8, not Q9).
//   FORGE-*            eight self-controls (see `--forge`): each forges ONE reading over a deep
//                      copy of the evidence and runs the SAME detector, which must catch it.
//
// ── EXIT CODES ─────────────────────────────────────────────────────────────────────────────
//   0 = every arm PASSED.  1 = at least one arm FAILED.  2 = usage error.
//   3 = NOT-EVALUATED — an input this criterion needs is absent or inconclusive (no evidence file,
//       a declared root not on this host, a run artifact deleted, an unresolved review sample).
//       Nonzero on purpose (硬规则 3b): 「读不到输入」 must never aggregate to green.
//
// ── WHAT IT REFUSES TO DO ──────────────────────────────────────────────────────────────────
//  · ⛔ No model call, no run, no CLI production step: it reads what the producer already wrote.
//  · ⛔ No write anywhere: every reading is compared in memory.
//  · ⛔ No assertion from source text: behaviour comes from executing shipping functions over the
//       artifacts on disk.
//  · ⛔ No claim of Q8/Q9 progress: a green pilot admits the separately queued FULL Q8 stage only.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const DEFAULT_EVIDENCE = path.join(ROOT, "docs", "evidence", "domain-history-compact-pilot.json");
const KIND = "domain-history";
const BOUNDARY_FILE = "packages/quay/src/semantic/domain-history/compact-answer.ts";

const ARGS = process.argv.slice(2);
const WANT_JSON = ARGS.includes("--json");
const flagValue = (name) => {
  const at = ARGS.indexOf(name);
  return at === -1 ? null : ARGS[at + 1] ?? null;
};
const EVIDENCE_FILE = path.resolve(flagValue("--evidence") ?? DEFAULT_EVIDENCE);
const FORGE = flagValue("--forge");
const FORGE_CASES = [
  "replay-only",
  "preimplementation",
  "wrong-producer",
  "swapped-ids",
  "missing-raw",
  "forged-review",
  "budget-drift",
  "hidden-retry",
];
if (!ARGS.includes("--check") && FORGE === null) {
  console.error(`usage: node scripts/analysis/domain-history-compact-pilot.mjs --check [--evidence <file>] [--json]\n       node scripts/analysis/domain-history-compact-pilot.mjs --forge <${FORGE_CASES.join("|")}> [--evidence <file>]`);
  process.exit(2);
}
if (FORGE !== null && !FORGE_CASES.includes(FORGE)) {
  console.error(`unknown-forge-case: --forge ${JSON.stringify(FORGE)} is not one of ${FORGE_CASES.join(", ")}`);
  process.exit(2);
}

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const load = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

// ── the shipping modules (imported, never re-implemented) ───────────────────────────────────
const A = await load("packages/quay/src/semantic/domain-history/analyzer.ts");
const SNAP = await load("packages/quay/src/semantic/domain-history/snapshot.ts");
const CONTRACT = await load("packages/quay/src/semantic/domain-history/contract.ts");
const TA = await load("packages/quay/src/semantic/domain-history/task-analyzer.ts");
const TP = await load("packages/quay/src/semantic/domain-history/task-prompts.ts");
const TC = await load("packages/quay/src/semantic/domain-history/task-codec.ts");
const CA = await load("packages/quay/src/semantic/domain-history/compact-answer.ts");
const Q = await load("packages/quay/src/semantic/domain-history/query.ts");
const SVC = await load("packages/quay/src/report/report-service.ts");

// ── the verdict vocabulary (three values, NEVER two) ────────────────────────────────────────
const RESULTS = [];
class NotEvaluated extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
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
const requireInput = (condition, code, reason) => {
  if (!condition) throw new NotEvaluated(code, reason);
};

// ══ THE DETECTORS ════════════════════════════════════════════════════════════════════════════
// Each detector takes exactly the reading it judges and returns `{code, reason}` or `null`. The
// FORGE-CONTROL arms run the SAME functions over forged copies, so a detector that stops detecting
// fails its own named control.

/** Is this run a REAL new model invocation — or a replay / a cache hit / an unresolved producer? */
function runRealityProblem(run, attempts) {
  const transport = run?.transport?.mode ?? null;
  if (transport !== "model") return { code: "REPLAY-ONLY", reason: `analyzer transport.mode reads ${JSON.stringify(transport)}, not "model" — a replay-only receipt cannot satisfy the pilot` };
  const calls = Number.isFinite(run?.progress?.modelCalls) ? run.progress.modelCalls : 0;
  const ledger = Array.isArray(run?.modelCallRecords) ? run.modelCallRecords.length : 0;
  if (!(calls > 0)) return { code: "ZERO-MODEL-CALLS", reason: `the run counted ${JSON.stringify(run?.progress?.modelCalls)} model call(s) — a zero-call run is not a model reading` };
  if (!(ledger > 0)) return { code: "NO-CALL-LEDGER", reason: "the run carries no per-call ledger entry" };
  const usage = run?.usage?.actual ?? null;
  if (usage === null || usage === undefined) return { code: "NO-USAGE", reason: "the run reports no actual usage — an invocation with no usage reading is not evidence that a model answered" };
  const binding = run?.modelBinding ?? null;
  if (binding === null || binding.state !== "bound") return { code: "PRODUCER-UNRESOLVED", reason: `the run's producer binding reads ${JSON.stringify(binding?.state ?? null)} — an unresolved producer is not a named configuration` };
  if (run?.cacheability?.cacheable !== true) return { code: "NOT-CACHEABLE", reason: `the run was not cacheable (${run?.cacheability?.reason ?? "no reason recorded"}), so its producer identity could not be its own` };
  if (!(run?.progress?.reusedShards === 0 || run?.progress?.reusedShards === undefined)) {
    return { code: "CACHE-HIT", reason: `the run reused ${run.progress.reusedShards} cached shard(s) — a cache hit does not prove a new producer ran` };
  }
  const calls_ = Array.isArray(run?.modelCallRecords) ? run.modelCallRecords : [];
  const cached = calls_.filter((call) => call.reused === true);
  if (cached.length > 0) return { code: "CACHE-HIT", reason: `${cached.length} ledger entr${cached.length === 1 ? "y" : "ies"} report a reused answer` };
  // Every attempt must be a MODEL attempt with exactly one invocation.
  const nonModel = (attempts ?? []).filter((attempt) => attempt.transport !== "model");
  if (nonModel.length > 0) return { code: "ATTEMPT-NOT-MODEL", reason: `${nonModel.length} attempt(s) are not model-transport (${nonModel.map((attempt) => JSON.stringify(attempt.transport)).join(", ")})` };
  const zeroInvocation = (attempts ?? []).filter((attempt) => Number.isFinite(attempt?.usage?.invocations) && attempt.usage.invocations < 1);
  if (zeroInvocation.length > 0) return { code: "NO-INVOCATION", reason: `${zeroInvocation.length} attempt(s) report fewer than one launcher invocation` };
  return null;
}

/** Was the run made AFTER the contract landed? */
function postdateProblem(run, boundary) {
  const createdAt = run?.createdAt ?? null;
  if (boundary === null) return { code: "BOUNDARY-ABSENT", reason: "the contract's landing commit could not be read from git" };
  if (typeof createdAt !== "string" || !Number.isFinite(Date.parse(createdAt))) return { code: "RUN-DATE-ABSENT", reason: `the run carries no readable createdAt (${JSON.stringify(createdAt)})` };
  const boundaryMs = Date.parse(boundary);
  if (!(Date.parse(createdAt) >= boundaryMs)) return { code: "PREIMPLEMENTATION", reason: `the run was created at ${createdAt}, BEFORE the implementation boundary ${boundary} — a preimplementation run is not evidence for this implementation` };
  return null;
}

/** Is the declared producer the one that answered? */
function producerProblem(campaign) {
  const declared = campaign?.modelConfig?.modelBinding ?? null;
  const run = campaign?.run ?? {};
  const bound = run.modelBinding ?? null;
  if (declared === null || declared.state !== "bound") return { code: "DECLARED-PRODUCER-UNRESOLVED", reason: "the campaign declares no resolved producer (launcher/model/digest)" };
  if (bound === null || bound.digest !== declared.digest) {
    return { code: "WRONG-PRODUCER", reason: `the run's producer digest ${JSON.stringify(bound?.digest ?? null)} is not the declared producer's ${JSON.stringify(declared.digest)}` };
  }
  const ledger = Array.isArray(run.modelCallRecords) ? run.modelCallRecords : [];
  const models = [...new Set(ledger.map((call) => call.servedModel).filter((model) => typeof model === "string" && model !== ""))];
  if (declared.model !== null && models.length > 0 && models.some((model) => model !== declared.model)) {
    return { code: "WRONG-PRODUCER", reason: `a call reports servedModel ${JSON.stringify(models)} while the declared producer is ${JSON.stringify(declared.model)}` };
  }
  return null;
}

/** Is the frozen corpus the DECLARED slice — and the same unit the origin reply was refused on? */
function scopeProblem(campaign) {
  const declared = Array.isArray(campaign?.declaredSlice?.roots) ? [...campaign.declaredSlice.roots].sort() : [];
  const frozenIds = Array.isArray(campaign?.declaredSlice?.resolved) ? [...campaign.declaredSlice.resolved].sort() : [];
  if (declared.length === 0) return { code: "DECLARED-SLICE-EMPTY", reason: "the campaign declares no slice" };
  if (JSON.stringify(declared) !== JSON.stringify(frozenIds)) {
    return { code: "SWAPPED-IDS", reason: `the frozen corpus ${JSON.stringify(frozenIds)} is not the declared slice ${JSON.stringify(declared)}` };
  }
  const originIds = campaign?.origin?.originTaskIds ?? null;
  const originShard = campaign?.origin?.shardId ?? null;
  const attempts = Array.isArray(campaign?.origin?.attempts) ? campaign.origin.attempts : [];
  if (originIds === null) {
    // An origin reply whose bytes do not parse cannot name its unit: the slice must then be
    // declared as such (the `unbalanced-json` shape) rather than silently accepted.
    if (!attempts.some((attempt) => attempt.refusalCode !== null && attempt.taskIds === null)) {
      return { code: "ORIGIN-UNREADABLE", reason: `the origin shard ${JSON.stringify(originShard)} was neither parsed into task ids nor recorded as an unparsable document` };
    }
    return null;
  }
  const sliced = [...originIds].sort();
  if (JSON.stringify(sliced) !== JSON.stringify(declared)) {
    return { code: "SWAPPED-IDS", reason: `the declared slice ${JSON.stringify(declared)} is not the origin unit's own task ids ${JSON.stringify(originIds)} — an easy-sample substitution is a different experiment` };
  }
  return null;
}

/** Is the accepted plan the DECLARED one unit + one synthesis under the SHIPPING budget? */
function budgetProblem(campaign) {
  const shipping = A.DOMAIN_PLANNER_BUDGET;
  const accepted = campaign?.budget?.accepted ?? null;
  if (accepted === null) return { code: "BUDGET-ABSENT", reason: "the campaign records no accepted budget" };
  for (const key of ["contextTokens", "outputReserveTokens", "callOverheadTokens", "unitOverheadTokens"]) {
    if (accepted[key] !== shipping[key]) return { code: "BUDGET-DRIFT", reason: `accepted ${key}=${JSON.stringify(accepted[key])} is not the shipping protection ${JSON.stringify(shipping[key])}` };
  }
  if (campaign?.budget?.widened === true) return { code: "BUDGET-WIDENED", reason: "the campaign widened the shipping planner budget" };
  const declaredRetries = campaign?.declaredDesign?.retries ?? campaign?.preflight?.protection?.retries ?? null;
  const runRetries = campaign?.run === undefined || campaign?.run === null ? null : (campaign.run.synthesis?.limits?.retries ?? null);
  if (declaredRetries !== 0 || (runRetries !== null && runRetries !== 0)) {
    return { code: "RETRIES-NOT-ZERO", reason: `the declared retries read ${JSON.stringify(declaredRetries)}${runRetries === null ? "" : ` / the run's limits read ${JSON.stringify(runRetries)}`} — this diagnostic is declared at retries=0` };
  }
  if (campaign?.preflight?.protection?.retries !== 0) {
    return { code: "RETRIES-NOT-ZERO", reason: `the preflight protection records retries=${JSON.stringify(campaign?.preflight?.protection?.retries)}` };
  }
  const expected = ["task:units:", "task:synthesis"];
  const shardIds = Array.isArray(campaign?.declaredDesign?.planShardIds) ? campaign.declaredDesign.planShardIds : [];
  const unitShards = shardIds.filter((id) => String(id).startsWith("task:units:"));
  const synthShards = shardIds.filter((id) => String(id) === TP.TASK_SYNTHESIS_SHARD_ID);
  if (unitShards.length !== 1 || synthShards.length !== 1 || shardIds.length !== 2) {
    return { code: "PAID-SCOPE-EXPANDED", reason: `the accepted plan carries ${shardIds.length} shard(s) (${unitShards.length} unit + ${synthShards.length} synthesis); the declared design is exactly one of each (${expected.join(" + ")})` };
  }
  return null;
}

/** Do the RETAINED raw replies still exist, byte for byte, for EVERY attempt (accepted AND rejected)? */
function rawPresenceProblem(campaign) {
  const attempts = Array.isArray(campaign?.attempts) ? campaign.attempts : [];
  if (attempts.length === 0) return { code: "NO-ATTEMPTS", reason: "the campaign retained no analyzer attempt — a pilot without its raw replies is not replayable" };
  const problems = [];
  for (const attempt of attempts) {
    if (typeof attempt.file !== "string" || !fs.existsSync(attempt.file)) {
      problems.push(`${attempt.shardId ?? "?"}#${attempt.attempt ?? "?"}: raw record ${JSON.stringify(attempt.file)} is ABSENT on disk`);
      continue;
    }
    const record = readJson(attempt.file);
    const rawText = String(record.rawText ?? "");
    if (record.rawHash !== sha256(rawText)) problems.push(`${attempt.shardId ?? "?"}#${attempt.attempt ?? "?"}: rawText does not hash to its recorded rawHash`);
    if (attempt.rawHash !== record.rawHash) problems.push(`${attempt.shardId ?? "?"}#${attempt.attempt ?? "?"}: the evidence records rawHash ${JSON.stringify(attempt.rawHash)}, the carrier holds ${JSON.stringify(record.rawHash)}`);
    if (attempt.outcome === "refused" && (record.refusal === null || record.refusal === undefined)) problems.push(`${attempt.shardId ?? "?"}#${attempt.attempt ?? "?"}: a REJECTED attempt carries no recorded refusal`);
  }
  if (problems.length > 0) return { code: "RAW-MISSING", reason: problems.slice(0, 4).join("; ") };
  return null;
}

/** Was any shard asked TWICE under a retries=0 declaration? */
function hiddenRetryProblem(campaign) {
  const attempts = Array.isArray(campaign?.attempts) ? campaign.attempts : [];
  const retries = campaign?.run?.synthesis?.limits?.retries ?? campaign?.declaredDesign?.retries ?? null;
  const perShard = new Map();
  for (const attempt of attempts) perShard.set(attempt.shardId, (perShard.get(attempt.shardId) ?? 0) + 1);
  const repeated = [...perShard.entries()].filter(([, count]) => count > 1);
  if (retries === 0 && repeated.length > 0) {
    return { code: "HIDDEN-RETRY", reason: `the run declares retries=0 yet ${repeated.map(([shard, count]) => `${shard} was attempted ${count}×`).join(", ")}` };
  }
  const executions = new Set(attempts.map((attempt) => attempt.execution ?? 0));
  if (executions.size > 1) return { code: "HIDDEN-RETRY", reason: `the attempts span ${executions.size} executions (${[...executions].join(", ")}) — a re-execution spends again under one campaign` };
  return null;
}

/** Is the review INDEPENDENT, and does every sample resolve to a real report item with verified ids? */
function reviewProblem(campaign) {
  const review = campaign?.review ?? null;
  if (review === null) return { code: "REVIEW-ABSENT", reason: "the campaign carries no independent review — no sample was judged" };
  const reviewer = review.reviewedBy ?? null;
  const producer = review.producedBy ?? null;
  if (typeof reviewer !== "string" || reviewer.trim() === "") return { code: "REVIEW-NO-REVIEWER", reason: "the review names no reviewer" };
  if (typeof producer !== "string" || producer.trim() === "") return { code: "REVIEW-NO-PRODUCER", reason: "the review does not name the producer it is independent of" };
  if (reviewer.trim() === producer.trim()) return { code: "FORGED-REVIEW", reason: `the review is signed by its own producer (${reviewer}) — an independent judgement cannot be the generating worker's` };
  if (typeof review.method !== "string" || review.method.trim().length < 20) return { code: "FORGED-REVIEW", reason: "the review does not state how the samples were judged" };
  const samples = Array.isArray(review.samples) ? review.samples : [];
  if (samples.length === 0) return { code: "FORGED-REVIEW", reason: "the review records no samples" };
  const artifact = campaign?.report === null || campaign?.report === undefined ? null : (fs.existsSync(campaign.report.file) ? readJson(campaign.report.file) : null);
  const validVerdicts = new Set(["supported", "adverse", "unresolved"]);
  for (const sample of samples) {
    if (!validVerdicts.has(sample?.verdict)) return { code: "FORGED-REVIEW", reason: `a sample's verdict reads ${JSON.stringify(sample?.verdict)} — the vocabulary is supported / adverse / unresolved` };
    if (typeof sample?.rationale !== "string" || sample.rationale.trim().length < 20) return { code: "FORGED-REVIEW", reason: "a sample carries no rationale" };
    if (artifact === null) continue;
    // The sample must resolve to a REAL item of the published report.
    const collection = artifact?.[sample?.collection];
    const items = Array.isArray(collection?.items) ? collection.items : [];
    const item = items.find((candidate) => (candidate.taskId ?? candidate.themeId ?? candidate.relationId ?? candidate.openItemId ?? candidate.developmentId ?? candidate.evidenceId) === sample.itemKey);
    if (item === undefined) return { code: "FORGED-REVIEW", reason: `the sample names ${JSON.stringify(sample.collection)}/${JSON.stringify(sample.itemKey)}, which is not an item of the published report` };
    const known = new Set((Array.isArray(item.evidence) ? item.evidence : []).map((ref) => ref.evidenceId));
    const cited = Array.isArray(sample.evidenceIds) ? sample.evidenceIds : [];
    if (cited.length === 0) return { code: "FORGED-REVIEW", reason: `the sample ${JSON.stringify(sample.itemKey)} cites no evidence id` };
    for (const id of cited) if (!known.has(id)) return { code: "FORGED-REVIEW", reason: `the sample cites ${JSON.stringify(id)}, which item ${JSON.stringify(sample.itemKey)} does not carry` };
  }
  return null;
}

// ══ helpers over the evidence document ═══════════════════════════════════════════════════════
const campaignsOf = (evidence) => (Array.isArray(evidence?.campaigns) ? evidence.campaigns : []);
const publishedOf = (evidence) => campaignsOf(evidence).filter((campaign) => campaign?.kind === "published");
const sampleCampaign = (evidence) => campaignsOf(evidence).find((campaign) => campaign?.run !== undefined) ?? null;

function implementationBoundary() {
  const r = spawnSync("git", ["-C", ROOT, "log", "-1", "--format=%cI", "--", BOUNDARY_FILE], { encoding: "utf8" });
  if (r.status !== 0) return null;
  const at = String(r.stdout).trim();
  return at === "" ? null : at;
}

/** The frozen snapshot a campaign names, re-verified by the shipping verifier. */
function readFrozen(campaign) {
  const file = campaign?.snapshot?.file ?? null;
  if (file === null || !fs.existsSync(file)) throw new NotEvaluated("SNAPSHOT-ABSENT", `the frozen snapshot ${JSON.stringify(file)} is not on this host`);
  const snapshot = readJson(file);
  const verified = SNAP.verifyDomainHistorySnapshot(snapshot, { plan: SNAP.planFromFrozenSnapshot(snapshot, { root: campaign.root }) });
  if (verified.state !== "ok") throw new NotEvaluated("SNAPSHOT-INVALID", `the frozen snapshot does not re-derive (${verified.state}: ${(verified.issues ?? []).slice(0, 3).map((issue) => `${issue.code}@${issue.path ?? ""}`).join(", ")})`);
  return verified.snapshot;
}

function corpusOf(snapshot) {
  return TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt ?? null, interval: null });
}

/** THE RE-DERIVED PLAN: one unit + one synthesis per declared slice, under the shipping budget. */
function derivePlan(snapshot) {
  const corpus = corpusOf(snapshot);
  const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId));
  return { corpus, units, shardIds: [...units.map((unit) => unit.shardId), TP.TASK_SYNTHESIS_SHARD_ID] };
}

// ══ the evidence document ════════════════════════════════════════════════════════════════════
let evidence = null;
let evidenceBytes = null;
let evidenceState = "missing";
let evidenceProblem = null;
try {
  evidenceBytes = fs.readFileSync(EVIDENCE_FILE);
  evidence = JSON.parse(evidenceBytes.toString("utf8"));
  evidenceState = "ok";
} catch (e) {
  // ── 「读不到」 and 「读得懂但坏了」 ARE DIFFERENT READINGS (硬规则 3b) ─────────────────────────
  // A MISSING file means the criterion's input does not exist (NOT-EVALUATED); a file that EXISTS
  // but cannot be parsed means the evidence is broken (a NAMED failure). Collapsing the two would
  // let a corrupted evidence document aggregate to 「not evaluated」 forever.
  if (e && e.code === "ENOENT") {
    evidenceState = "missing";
  } else {
    evidenceState = "unreadable";
    evidenceProblem = (e && e.message) || String(e);
  }
  evidence = null;
}

// ══ THE FORGE MODE (the control surface) ═════════════════════════════════════════════════════
// `--forge <case>` forges ONE reading over a deep copy of the evidence and runs the SAME detector
// the real arm runs. Exit 0 ⇔ the detector CAUGHT the forgery (a nonpass verdict). The node:test
// witness drives every case; a detector that stops detecting turns its own case green-failing.
if (FORGE !== null) {
  if (evidence === null) {
    process.stdout.write(JSON.stringify({ case: FORGE, caught: false, verdict: "not-evaluated", code: "EVIDENCE-ABSENT", reason: `no evidence document at ${EVIDENCE_FILE}` }) + "\n");
    process.exit(3);
  }
  const sample = sampleCampaign(evidence);
  if (sample === null || sample.kind === "absent") {
    process.stdout.write(JSON.stringify({ case: FORGE, caught: false, verdict: "not-evaluated", code: "NO-CAMPAIGN", reason: "no campaign reading exists to forge — the control cannot be exercised" }) + "\n");
    process.exit(3);
  }
  const forged = JSON.parse(JSON.stringify(sample));
  const boundary = evidence.implementation?.boundary?.landedAt ?? implementationBoundary();
  let problem = null;
  switch (FORGE) {
    case "replay-only":
      forged.run.transport = { mode: "replay", reason: "forged control" };
      forged.run.progress = { ...(forged.run.progress ?? {}), modelCalls: 0, reusedShards: 0 };
      forged.run.modelCallRecords = [];
      forged.run.usage = { ...(forged.run.usage ?? {}), actual: null };
      problem = runRealityProblem(forged.run, forged.attempts);
      break;
    case "preimplementation":
      forged.run.createdAt = "2020-01-01T00:00:00.000Z";
      problem = postdateProblem(forged.run, boundary);
      break;
    case "wrong-producer":
      forged.run.modelBinding = { ...(forged.run.modelBinding ?? {}), digest: "0".repeat(16), state: "bound" };
      problem = producerProblem(forged);
      break;
    case "swapped-ids": {
      const roots = Array.isArray(forged.declaredSlice?.roots) ? forged.declaredSlice.roots : ["forged-task"];
      forged.declaredSlice = { ...(forged.declaredSlice ?? {}), roots: [...roots.slice(0, -1), `${String(roots[roots.length - 1])}-forged`] };
      problem = scopeProblem(forged);
      break;
    }
    case "missing-raw":
      forged.attempts = (forged.attempts ?? []).map((attempt) => ({ ...attempt, file: `${attempt.file}.absent` }));
      problem = rawPresenceProblem(forged);
      break;
    case "forged-review":
      forged.review = { ...(forged.review ?? {}), reviewedBy: forged.review?.producedBy ?? "the-worker-that-generated-it" };
      problem = reviewProblem(forged);
      break;
    case "budget-drift":
      forged.budget = { ...(forged.budget ?? {}), accepted: { ...((forged.budget ?? {}).accepted ?? {}), contextTokens: 500_000 } };
      problem = budgetProblem(forged);
      break;
    case "hidden-retry":
      forged.run.synthesis = { ...(forged.run.synthesis ?? {}), limits: { ...((forged.run.synthesis ?? {}).limits ?? {}), retries: 0 } };
      forged.declaredDesign = { ...(forged.declaredDesign ?? {}), retries: 0 };
      forged.attempts = [...(forged.attempts ?? []), ...(forged.attempts ?? []).map((attempt) => ({ ...attempt, attempt: (attempt.attempt ?? 1) + 1 }))];
      problem = hiddenRetryProblem(forged);
      break;
    default:
      problem = { code: "UNKNOWN-FORGE", reason: FORGE };
  }
  const caught = problem !== null;
  process.stdout.write(JSON.stringify({ case: FORGE, caught, verdict: caught ? "caught" : "not-caught", code: problem?.code ?? null, reason: problem?.reason ?? null }) + "\n");
  process.exit(caught ? 0 : 1);
}

// ══ ARM: EVIDENCE-SHAPE ══════════════════════════════════════════════════════════════════════
{
  const arm = "EVIDENCE-SHAPE";
  guard(arm, () => {
    requireInput(evidenceState !== "missing", "EVIDENCE-ABSENT", `no readable evidence document at ${EVIDENCE_FILE}`);
    if (evidenceState === "unreadable") {
      fail(arm, "EVIDENCE-UNREADABLE", `the evidence document at ${EVIDENCE_FILE} EXISTS but could not be parsed (${evidenceProblem}) — a broken document is a failure, ⛔ not 「no input」`);
      return;
    }
    const problems = [];
    if (evidence.schema !== "quay-domain-history-compact-pilot/v1") problems.push(`schema reads ${JSON.stringify(evidence.schema)}`);
    if (evidence.task !== "gap-domain-history-compact-answer-pilot") problems.push(`task reads ${JSON.stringify(evidence.task)}`);
    if (evidence.goalAc !== "AC-1108") problems.push(`goalAc reads ${JSON.stringify(evidence.goalAc)}`);
    if (typeof evidence.statement !== "string" || !/small diagnostic/i.test(evidence.statement)) problems.push("the statement does not say this is a SMALL DIAGNOSTIC pilot");
    const campaigns = campaignsOf(evidence);
    if (campaigns.length !== 3) problems.push(`${campaigns.length} campaign(s) recorded — the AC declares three workspaces`);
    for (const campaign of campaigns) {
      if (typeof campaign?.id !== "string") problems.push("a campaign carries no id");
      if (typeof campaign?.root !== "string" || !path.isAbsolute(campaign.root)) problems.push(`${campaign?.id ?? "?"}: root is not an absolute path`);
      if (campaign?.kind === undefined) problems.push(`${campaign?.id ?? "?"}: kind is absent (an absent field is not a pass)`);
    }
    if (problems.length > 0) fail(arm, "EVIDENCE-INCOMPLETE", problems.slice(0, 6).join("; "), { problems });
    else pass(arm, `evidence document carries ${campaigns.length} campaign(s): ${campaigns.map((campaign) => `${campaign.id}=${campaign.kind}`).join(", ")}`);
  });
}

// ══ ARM: IMPLEMENTATION ══════════════════════════════════════════════════════════════════════
{
  const arm = "IMPLEMENTATION";
  guard(arm, () => {
    requireInput(evidence !== null, "EVIDENCE-ABSENT", `no readable evidence document at ${EVIDENCE_FILE}`);
    const impl = evidence.implementation ?? {};
    const problems = [];
    if (impl.protocol !== "compact") problems.push(`implementation.protocol reads ${JSON.stringify(impl.protocol)}`);
    if (impl.promptVersion !== CA.COMPACT_PROMPT_VERSION) problems.push(`promptVersion ${JSON.stringify(impl.promptVersion)} is not the shipping ${JSON.stringify(CA.COMPACT_PROMPT_VERSION)}`);
    if (impl.codecVersion !== CA.COMPACT_CODEC_VERSION) problems.push(`codecVersion ${JSON.stringify(impl.codecVersion)} is not the shipping ${JSON.stringify(CA.COMPACT_CODEC_VERSION)}`);
    if (impl.catalogVersion !== CA.COMPACT_CATALOG_SCHEMA_VERSION) problems.push(`catalogVersion ${JSON.stringify(impl.catalogVersion)} is not the shipping ${JSON.stringify(CA.COMPACT_CATALOG_SCHEMA_VERSION)}`);
    const sources = Array.isArray(impl.sources) ? impl.sources : [];
    if (sources.length === 0) problems.push("implementation.sources is empty — the evidence does not bind the code that produced it");
    for (const source of sources) {
      const file = path.join(ROOT, String(source.file ?? ""));
      if (!fs.existsSync(file)) problems.push(`${source.file}: recorded source is absent`);
      else {
        const now = sha256(fs.readFileSync(file));
        if (now !== source.sha256) problems.push(`${source.file}: now hashes to ${now.slice(0, 12)}…, the evidence recorded ${String(source.sha256).slice(0, 12)}…`);
      }
    }
    const computed = (() => {
      try {
        const rows = sources.map((source) => `${source.file}\u0000${sha256(fs.readFileSync(path.join(ROOT, String(source.file))))}`);
        return sha256(rows.join("\n"));
      } catch {
        return null;
      }
    })();
    if (computed !== null && impl.digest !== computed) problems.push(`implementation.digest reads ${String(impl.digest).slice(0, 12)}… but the recorded sources hash to ${computed.slice(0, 12)}…`);
    const boundary = implementationBoundary();
    if (boundary === null) problems.push("the contract's landing commit could not be read from git");
    else if (impl.boundary?.landedAt !== boundary) problems.push(`the recorded boundary ${JSON.stringify(impl.boundary?.landedAt)} is not the contract's landing commit ${JSON.stringify(boundary)} (read from git)`);
    if (problems.length > 0) fail(arm, "IMPLEMENTATION-MISMATCH", problems.slice(0, 6).join("; "), { problems });
    else pass(arm, `${sources.length} source(s) hash to the recorded digest ${String(impl.digest).slice(0, 12)}…; contract ${impl.promptVersion} + ${impl.codecVersion}; boundary ${boundary}`);
  });
}

// ══ ARM: SCOPE ═══════════════════════════════════════════════════════════════════════════════
{
  const arm = "SCOPE";
  guard(arm, () => {
    requireInput(evidence !== null, "EVIDENCE-ABSENT", `no readable evidence document at ${EVIDENCE_FILE}`);
    const problems = [];
    const workspaces = Array.isArray(evidence.scope?.workspaces) ? evidence.scope.workspaces : [];
    const ids = workspaces.map((entry) => entry?.id);
    for (const required of ["wesep-js", "plantuml-js", "quay"]) if (!ids.includes(required)) problems.push(`the declared scope does not carry ${required}`);
    const shapes = workspaces.map((entry) => entry?.failureShape?.kind);
    if (new Set(shapes).size !== shapes.length) problems.push(`two workspaces declare the SAME failure shape (${JSON.stringify(shapes)}) — the three observed failures are distinct`);
    for (const entry of workspaces) {
      if (typeof entry?.root !== "string" || !path.isAbsolute(entry.root)) problems.push(`${entry?.id ?? "?"}: root is not an absolute path`);
      if (!Array.isArray(entry?.selectedTaskIds) || entry.selectedTaskIds.length === 0) problems.push(`${entry?.id ?? "?"}: selectedTaskIds is empty`);
      if (Array.isArray(entry?.selectedTaskIds) && entry.selectedTaskIds.length > 8) problems.push(`${entry?.id ?? "?"}: ${entry.selectedTaskIds.length} task(s) — the declared slice is ONE small unit, not a corpus`);
    }
    const design = evidence.scope?.design ?? {};
    if (design.unitShardsPerWorkspace !== 1 || design.synthesisShardsPerWorkspace !== 1) problems.push(`the declared design reads ${JSON.stringify(design)} — the pilot is one unit plus one synthesis per workspace`);
    if (design.logicalShardsTotal !== workspaces.length * 2) problems.push(`the declared total ${JSON.stringify(design.logicalShardsTotal)} is not ${workspaces.length * 2} — the count is not derived from the workspaces`);
    if (evidence.scope?.retries !== 0) problems.push(`scope.retries reads ${JSON.stringify(evidence.scope?.retries)} — this diagnostic is declared at retries=0`);
    for (const key of ["contextTokens", "outputReserveTokens", "callOverheadTokens", "unitOverheadTokens"]) {
      if (evidence.scope?.budget?.[key] !== A.DOMAIN_PLANNER_BUDGET[key]) problems.push(`scope.budget.${key} is ${JSON.stringify(evidence.scope?.budget?.[key])} but the shipping protection is ${JSON.stringify(A.DOMAIN_PLANNER_BUDGET[key])}`);
    }
    if (problems.length > 0) fail(arm, "SCOPE-INVALID", problems.slice(0, 6).join("; "), { problems });
    else pass(arm, `${workspaces.length} workspaces, distinct shapes ${JSON.stringify(shapes)}, ${design.logicalShardsTotal} declared logical shard(s), retries=0, shipping budget`);
  });
}

// ══ PER-CAMPAIGN ARMS ════════════════════════════════════════════════════════════════════════
const BOUNDARY = evidence?.implementation?.boundary?.landedAt ?? null;

for (const campaign of campaignsOf(evidence ?? {})) {
  const id = campaign?.id ?? "unknown";
  if (campaign?.kind === "absent") {
    for (const arm of ["PREFLIGHT", "RUN", "POSTDATE", "SHAPE", "REPORT", "COMMANDS", "REPLAY", "CITATIONS", "SOURCE-STORE", "SEMANTIC-REVIEW"]) {
      notEvaluated(`${id}/${arm}`, "CAMPAIGN-ABSENT", `no campaign bundle exists for ${id} — the paid pilot for this workspace never ran`);
    }
    continue;
  }

  // ── PREFLIGHT ────────────────────────────────────────────────────────────────────────────
  guard(`${id}/PREFLIGHT`, () => {
    let snapshot;
    try {
      snapshot = readFrozen(campaign);
    } catch (e) {
      if (e instanceof NotEvaluated) throw e;
      throw e;
    }
    const derived = derivePlan(snapshot);
    const problems = [];
    const pre = campaign.preflight ?? null;
    if (pre === null) problems.push("the campaign records no zero-model preflight");
    else {
      if (pre.modelCalls !== 0) problems.push(`preflight.modelCalls reads ${JSON.stringify(pre.modelCalls)} — the preflight costs zero model calls`);
      // ── WHICH `launchAuthorized` IS THE HONEST ONE? ──────────────────────────────────────
      // It depends on WHAT KIND of bundle carries the record, and the two must not be judged by one
      // constant. A STANDALONE preflight writes `false` (it authorized nothing: it is a plan). The
      // preflight EMBEDDED in a campaign writes `true` — it is the same zero-model reading, taken
      // before the spend, that then AUTHORIZED that spend (`produce.mjs` writes exactly these two).
      // Requiring `false` of a launched campaign was a FALSE-ALWAYS reading: every real campaign
      // failed this arm no matter how well the pilot went (硬规则 4 推论三 / 4c — the private fixture
      // encoded the impossible `false` too, so the witness could not see it).
      const expectedLaunchAuthorized = campaign.kind !== "preflight";
      if (pre.launchAuthorized !== expectedLaunchAuthorized) {
        problems.push(
          expectedLaunchAuthorized
            ? `the campaign's preflight reads launchAuthorized=${JSON.stringify(pre.launchAuthorized)}; a campaign's own preflight is the zero-model reading that AUTHORIZED this spend, so it must read true (a false here would say no preflight preceded the run)`
            : `the standalone preflight reads launchAuthorized=${JSON.stringify(pre.launchAuthorized)}; a plan-only bundle authorized nothing and must read false`,
        );
      }
      const protection = pre.protection ?? {};
      if (protection.retries !== 0) problems.push(`preflight.protection.retries reads ${JSON.stringify(protection.retries)}`);
      for (const key of ["contextTokens", "outputReserveTokens", "callOverheadTokens", "unitOverheadTokens"]) {
        if (protection.budget?.[key] !== A.DOMAIN_PLANNER_BUDGET[key]) problems.push(`preflight.protection.budget.${key} is ${JSON.stringify(protection.budget?.[key])} but the shipping protection is ${JSON.stringify(A.DOMAIN_PLANNER_BUDGET[key])}`);
      }
      const declaredShards = Array.isArray(campaign.declaredDesign?.planShardIds) ? campaign.declaredDesign.planShardIds : [];
      if (JSON.stringify(declaredShards) !== JSON.stringify(derived.shardIds)) {
        problems.push(`the declared plan ${JSON.stringify(declaredShards)} is not the plan DERIVED from the frozen snapshot ${JSON.stringify(derived.shardIds)}`);
      }
      if (campaign.declaredDesign?.planShardCount !== derived.shardIds.length) problems.push(`the declared shard count ${JSON.stringify(campaign.declaredDesign?.planShardCount)} is not the derived ${derived.shardIds.length}`);
      if (!Array.isArray(derived.units) || derived.units.length !== 1) problems.push(`the frozen slice derives ${Array.isArray(derived.units) ? derived.units.length : "?"} unit(s); the design is ONE unit plus its synthesis`);
      const estimates = Array.isArray(campaign.declaredDesign?.estimates) ? campaign.declaredDesign.estimates : [];
      if (estimates.length !== derived.shardIds.length) problems.push(`the preflight carries ${estimates.length} estimate(s) for ${derived.shardIds.length} shard(s)`);
      for (const estimate of estimates) if (!(estimate.estimatedInputTokens > 0)) problems.push(`the estimate for ${estimate.shardId} is not a positive input estimate`);
      // ── THE PREFLIGHT MUST SPEAK THE CONTRACT THIS DOCUMENT BINDS ─────────────────────────
      // Plan 9 asks for a FRESH ZERO-MODEL preflight of the CURRENT source. A preflight recorded
      // under an OLDER contract identity is a reading of a prompt/codec the model will never see:
      // it can satisfy every other check in this arm (2 shards, shipping budget, retries=0) and
      // still describe a DIFFERENT experiment. That is 硬规则 4c — the quantity has to survive
      // every layer between its production and its reading — and its failure mode is not "wrong
      // number" but "a green reading of the wrong object" (⚠️ 2026-12-31: the two never-launched
      // slices were preflighted under prompt v5 / codec compact/v1 while this document bound
      // v6 / v2, and this arm passed them anyway).
      const impl = evidence?.implementation ?? null;
      if (impl !== null && campaign.protocol !== null && campaign.protocol !== undefined) {
        for (const [field, mismatchName] of [["promptVersion", "prompt"], ["codecVersion", "codec"], ["catalogVersion", "catalog"]]) {
          const mine = campaign.protocol[field];
          const bound = impl[field];
          if (typeof bound === "string" && typeof mine === "string" && mine !== bound) {
            problems.push(`the preflight was taken under ${mismatchName} ${JSON.stringify(mine)}, but this document binds ${JSON.stringify(bound)} — a preflight of an older contract cannot preflight this one (re-run the zero-model preflight)`);
          }
        }
      }
    }
    // the budget problem detector (forged independently by --forge budget-drift)
    const budgetIssue = budgetProblem(campaign);
    if (budgetIssue !== null) problems.push(`${budgetIssue.code}: ${budgetIssue.reason}`);
    if (problems.length > 0) fail(`${id}/PREFLIGHT`, "PREFLIGHT-INVALID", problems.slice(0, 6).join("; "), { problems });
    else pass(`${id}/PREFLIGHT`, `zero-model preflight: ${derived.shardIds.length} derived shard(s) (${derived.shardIds.join(", ")}), retries=0, shipping budget`);
  });

  // ── RUN ──────────────────────────────────────────────────────────────────────────────────
  guard(`${id}/RUN`, () => {
    if (campaign.kind === "preflight") throw new NotEvaluated("CAMPAIGN-NOT-RUN", `${id} was only PREFLIGHTED — no run exists, so there is no invocation to read`);
    const reality = runRealityProblem(campaign.run ?? {}, campaign.attempts ?? []);
    const producer = producerProblem(campaign);
    const raw = rawPresenceProblem(campaign);
    const retries = hiddenRetryProblem(campaign);
    const problems = [reality, producer, raw, retries].filter((problem) => problem !== null);
    if (problems.length > 0) {
      fail(`${id}/RUN`, problems[0].code, problems.map((problem) => `${problem.code}: ${problem.reason}`).join("; "), { problems });
      return;
    }
    const ledger = campaign.run.modelCallRecords ?? [];
    pass(`${id}/RUN`, `real model transport: ${campaign.run.progress.modelCalls} call(s), ${ledger.length} ledger entr${ledger.length === 1 ? "y" : "ies"}, usage ${campaign.run.usage.actual} token(s), producer ${campaign.run.modelBinding.identity} (${campaign.run.modelBinding.launcher}/${JSON.stringify(campaign.run.modelBinding.model)}), retries=0, no cache hit`);
  });

  // ── POSTDATE ────────────────────────────────────────────────────────────────────────────
  guard(`${id}/POSTDATE`, () => {
    if (campaign.kind === "preflight") throw new NotEvaluated("CAMPAIGN-NOT-RUN", `${id} was only PREFLIGHTED — there is no run date to compare with the implementation boundary`);
    const problem = postdateProblem(campaign.run ?? {}, BOUNDARY);
    if (problem !== null) fail(`${id}/POSTDATE`, problem.code, problem.reason);
    else pass(`${id}/POSTDATE`, `the run (${campaign.run.createdAt}) postdates the contract's landing commit (${BOUNDARY})`);
  });

  // ── SHAPE ───────────────────────────────────────────────────────────────────────────────
  guard(`${id}/SHAPE`, () => {
    const shape = campaign.failureShape ?? {};
    const problems = [];
    const scopeIssue = scopeProblem(campaign);
    if (scopeIssue !== null) problems.push(`${scopeIssue.code}: ${scopeIssue.reason}`);
    const origin = campaign.origin ?? {};
    const attempts = Array.isArray(origin.attempts) ? origin.attempts : [];
    if (attempts.length === 0) problems.push(`ORIGIN-ABSENT: the retained origin attempts for ${JSON.stringify(origin.runId)} are not on this host`);
    const codes = attempts.map((attempt) => attempt.refusalCode);
    if (!codes.includes(shape.originRefusalCode)) problems.push(`ORIGIN-CODE: the retained origin attempts report ${JSON.stringify(codes)}, not the declared ${JSON.stringify(shape.originRefusalCode)}`);
    const claimed = Array.isArray(campaign.shape?.originClaimedHeadings) ? campaign.shape.originClaimedHeadings : [];
    switch (shape.kind) {
      case "chinese-near-match-heading": {
        const nonAscii = campaign.shape?.nonAsciiHeadings ?? 0;
        if (!(nonAscii > 0)) problems.push("TRANSCRIPTION-BURDEN-ABSENT: the slice carries no non-ASCII frozen heading, so the shape the Q8 reply failed on is not represented");
        if (claimed.length === 0) problems.push("CLAIMED-HEADING-ABSENT: the origin refusal names no claimed heading, so the transcription defect cannot be read");
        for (const entry of claimed) {
          if (entry.presentInFrozenSet !== false) problems.push(`CLAIMED-HEADING-PRESENT: the origin claimed ${JSON.stringify(entry.heading)}, which IS a frozen heading — the shape is not the unfrozen-heading one`);
        }
        break;
      }
      case "evidence-placement": {
        // The origin reply must exhibit the placement defect IN ITS OWN BYTES.
        const raw = attempts.map((attempt) => {
          try {
            return JSON.parse(fs.readFileSync(attempt.file, "utf8")).rawText;
          } catch {
            return null;
          }
        }).filter((text) => typeof text === "string");
        if (raw.length === 0) problems.push("ORIGIN-RAW-ABSENT: no origin reply bytes could be read");
        let exhibited = false;
        for (const text of raw) {
          let payload = null;
          try {
            payload = JSON.parse(text);
          } catch {
            payload = null;
          }
          if (payload === null || !Array.isArray(payload.tasks)) continue;
          if (payload.tasks.some((task) => Array.isArray(task?.evidence) && (task?.development?.evidence === undefined || !Array.isArray(task?.development?.evidence)))) exhibited = true;
        }
        if (!exhibited) problems.push("PLACEMENT-SHAPE-ABSENT: no retained origin reply places an `evidence` array at task level, so this shape is not represented by the origin bytes");
        break;
      }
      case "unbalanced-json": {
        const raw = attempts.map((attempt) => {
          try {
            return JSON.parse(fs.readFileSync(attempt.file, "utf8")).rawText;
          } catch {
            return null;
          }
        }).filter((text) => typeof text === "string");
        if (raw.length === 0) problems.push("ORIGIN-RAW-ABSENT: no origin reply bytes could be read");
        const unparsable = raw.filter((text) => {
          try {
            JSON.parse(text);
            return false;
          } catch {
            return true;
          }
        });
        if (unparsable.length === 0) problems.push("UNBALANCED-SHAPE-ABSENT: every retained origin reply parses as JSON, so the unbalanced-document shape is not represented");
        break;
      }
      default:
        problems.push(`SHAPE-UNKNOWN: ${JSON.stringify(shape.kind)} is not one of the three declared shapes`);
    }
    if (problems.length > 0) fail(`${id}/SHAPE`, "SHAPE-NOT-REPRESENTED", problems.slice(0, 5).join("; "), { problems });
    else pass(`${id}/SHAPE`, `the ${shape.kind} shape is represented: the slice IS the rejected unit's own ids, and the retained origin bytes exhibit the defect (${shape.originRefusalCode})`);
  });

  // ── REPORT ──────────────────────────────────────────────────────────────────────────────
  guard(`${id}/REPORT`, () => {
    requireInput(campaign.kind === "published", "NOT-PUBLISHED", `${id} did not publish an artifact (kind=${campaign.kind}, phase=${campaign.run?.phase ?? "?"}, error=${String(campaign.run?.error ?? "").slice(0, 240)})`);
    const report = campaign.report ?? {};
    requireInput(typeof report.file === "string" && fs.existsSync(report.file), "ARTIFACT-ABSENT", `the artifact ${JSON.stringify(report.file)} is not on this host`);
    const bytes = fs.readFileSync(report.file);
    const problems = [];
    if (sha256(bytes) !== report.sha256) problems.push(`the artifact now hashes to ${sha256(bytes).slice(0, 12)}…, the evidence recorded ${String(report.sha256).slice(0, 12)}…`);
    const artifact = JSON.parse(bytes.toString("utf8"));
    const validated = CONTRACT.validateDomainReport(artifact);
    if (validated.ok !== true) problems.push(`the shipping contract refuses the artifact: ${(validated.issues ?? []).slice(0, 3).map((issue) => `${issue.code}@${issue.path ?? ""}`).join(", ")}`);
    if (artifact.identity?.sourceHash !== campaign.run?.frozenInput?.inputHash) problems.push(`the artifact's sourceHash ${JSON.stringify(artifact.identity?.sourceHash)} is not the run's frozen input hash ${JSON.stringify(campaign.run?.frozenInput?.inputHash)}`);
    if (artifact.identity?.reportId !== report.reportId) problems.push(`the artifact's reportId ${JSON.stringify(artifact.identity?.reportId)} is not the recorded ${JSON.stringify(report.reportId)}`);
    const showCommand = (campaign.commands ?? []).find((command) => command.name === "show");
    if (showCommand !== undefined && fs.existsSync(showCommand.file)) {
      const transcript = readJson(showCommand.file);
      let page = null;
      try {
        page = JSON.parse(transcript.stdout);
      } catch {
        page = null;
      }
      const shown = page?.reportId ?? page?.report?.identity?.reportId ?? page?.identity?.reportId ?? null;
      if (shown !== null && shown !== report.reportId) problems.push(`report show returns ${JSON.stringify(shown)}, the artifact names ${JSON.stringify(report.reportId)}`);
    }
    if (problems.length > 0) fail(`${id}/REPORT`, "REPORT-INVALID", problems.slice(0, 6).join("; "), { problems });
    else pass(`${id}/REPORT`, `published ${report.reportId}: the artifact re-hashes, the contract accepts it, and its sourceHash IS the run's frozen input`);
  });

  // ── COMMANDS ────────────────────────────────────────────────────────────────────────────
  guard(`${id}/COMMANDS`, () => {
    const commands = Array.isArray(campaign.commands) ? campaign.commands : [];
    requireInput(commands.length > 0, "COMMANDS-ABSENT", `${id} records no public command transcript`);
    const problems = [];
    for (const command of commands) {
      if (!fs.existsSync(command.file)) {
        problems.push(`${command.name}: transcript ${JSON.stringify(command.file)} is absent`);
        continue;
      }
      const bytes = fs.readFileSync(command.file);
      if (sha256(bytes) !== command.sha256) problems.push(`${command.name}: the transcript no longer hashes to its recorded digest`);
      const document = JSON.parse(bytes.toString("utf8"));
      if (sha256(String(document.stdout ?? "")) !== command.stdoutSha256) problems.push(`${command.name}: the recorded stdout does not hash to its recorded digest`);
      if (document.exit !== command.exit) problems.push(`${command.name}: the transcript exits ${document.exit}, the evidence recorded ${command.exit}`);
    }
    const status = commands.find((command) => command.name === "status");
    if (status === undefined) problems.push("no `report status` transcript");
    else {
      const document = readJson(status.file);
      let page = null;
      try {
        page = JSON.parse(document.stdout);
      } catch {
        page = null;
      }
      const phase = page?.run?.phase ?? page?.phase ?? null;
      if (phase !== null && phase !== "succeeded") problems.push(`report status reads phase ${JSON.stringify(phase)}, not "succeeded"`);
    }
    const validate = commands.find((command) => command.name === "validate");
    if (validate === undefined) problems.push("no `report validate` transcript");
    else {
      const document = readJson(validate.file);
      let page = null;
      try {
        page = JSON.parse(document.stdout);
      } catch {
        page = null;
      }
      if (page !== null && page.evaluated === false) problems.push("report validate reads evaluated:false — a document nobody validated is not a published reading");
      if (page !== null && page.ok === false) problems.push("report validate refuses the document");
    }
    // THE QUERY TOTALS ARE RECOMPUTED, ⛔ never trusted from the transcript.
    const report = campaign.report ?? {};
    if (report.file !== undefined && fs.existsSync(report.file)) {
      const artifact = readJson(report.file);
      const readings = campaign.queryReadings ?? {};
      for (const queryKind of Object.keys(readings)) {
        const recorded = readings[queryKind]?.total ?? null;
        const normalized = Q.normalizeQuery({ kind: queryKind, pageSize: Q.MAX_QUERY_PAGE_SIZE });
        if (normalized.ok !== true) {
          problems.push(`query ${queryKind}: the shipping normalizer refuses the kind (${normalized.code})`);
          continue;
        }
        const executed = Q.runDomainQuery({ report: artifact, query: normalized.query });
        if (executed.ok !== true) {
          problems.push(`query ${queryKind}: the shipping query module refuses the published report (${executed.code})`);
          continue;
        }
        const recomputed = executed.page.total ?? null;
        if (recorded !== null && recomputed !== null && recomputed !== recorded) {
          problems.push(`query ${queryKind}: the transcript reports total ${recorded}, the shipping query module re-derives ${recomputed}`);
        }
      }
    }
    if (problems.length > 0) fail(`${id}/COMMANDS`, "COMMANDS-INVALID", problems.slice(0, 6).join("; "), { problems });
    else pass(`${id}/COMMANDS`, `${commands.length} public transcript(s) re-hash; status succeeded, validate evaluated, and the query totals re-derive`);
  });

  // ── REPLAY ──────────────────────────────────────────────────────────────────────────────
  guard(`${id}/REPLAY`, () => {
    const attempts = Array.isArray(campaign.attempts) ? campaign.attempts : [];
    requireInput(attempts.length > 0, "NO-ATTEMPTS", `${id} retained no attempt`);
    const snapshot = readFrozen(campaign);
    const { corpus, units } = derivePlan(snapshot);
    const inputHash = campaign.protocol?.inputHash ?? campaign.run?.frozenInput?.inputHash ?? null;
    requireInput(typeof inputHash === "string", "INPUT-HASH-ABSENT", `${id} records no frozen-input hash`);
    const synthesisCatalog = CA.synthesisCatalogOf(corpus, inputHash);
    // The payload the run PUBLISHED lives in its shard cache (`payload` + `digest`); the attempt
    // carrier's own `digest` is the digest of the ATTEMPT DOCUMENT. Comparing against the wrong one
    // would report a mismatch on every healthy run — so the cache is read and indexed by shard.
    const shardsDir = path.join(campaign.root, ".quay", "reports", "analyzers", KIND, "shards");
    const cacheByShard = new Map();
    for (const name of fs.existsSync(shardsDir) ? fs.readdirSync(shardsDir).sort() : []) {
      if (!name.endsWith(".json")) continue;
      let record;
      try {
        record = readJson(path.join(shardsDir, name));
      } catch {
        continue;
      }
      if (record === null || typeof record !== "object" || typeof record.shardId !== "string") continue;
      const identity = record.identity ?? {};
      if (identity.inputHash !== undefined && identity.inputHash !== inputHash) continue;
      const planFingerprint = campaign.protocol?.planFingerprint ?? null;
      if (planFingerprint !== null && identity.planFingerprint !== undefined && identity.planFingerprint !== planFingerprint) continue;
      cacheByShard.set(record.shardId, { file: path.join(shardsDir, name), digest: record.digest ?? null });
    }
    const problems = [];
    let decoded = 0;
    let refusals = 0;
    for (const attempt of attempts) {
      if (!fs.existsSync(attempt.file)) {
        problems.push(`${attempt.shardId}#${attempt.attempt}: raw record is absent`);
        continue;
      }
      const record = readJson(attempt.file);
      const text = String(record.rawText ?? "");
      let outcome;
      if (String(attempt.shardId).startsWith(TP.TASK_UNIT_SHARD_PREFIX)) {
        const unitId = TP.unitIdOfShard(attempt.shardId);
        const unit = units.find((candidate) => candidate.unitId === unitId) ?? null;
        const catalog = unit === null ? null : CA.unitCatalogOf(corpus, unit, inputHash);
        outcome = unit === null || catalog === null
          ? { ok: false, code: "unknown-shard-unit", reason: `no planned unit ${unitId}` }
          : CA.decodeCompactUnitAnswer({ shardId: attempt.shardId, unit, corpus, catalog, text });
      } else if (attempt.shardId === TP.TASK_SYNTHESIS_SHARD_ID) {
        const answered = [];
        for (const unit of units) {
          const unitShard = `${TP.TASK_UNIT_SHARD_PREFIX}${unit.unitId}`;
          const unitAttempt = attempts.find((candidate) => candidate.shardId === unitShard && candidate.outcome === "accepted");
          if (unitAttempt === undefined || !fs.existsSync(unitAttempt.file)) continue;
          const catalog = CA.unitCatalogOf(corpus, unit, inputHash);
          const unitDecoded = CA.decodeCompactUnitAnswer({ shardId: unitShard, unit, corpus, catalog, text: String(readJson(unitAttempt.file).rawText ?? "") });
          if (unitDecoded.ok === true) answered.push({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: unitDecoded.value });
        }
        outcome = CA.decodeCompactSynthesisAnswer({ shardId: attempt.shardId, corpus, catalog: synthesisCatalog, units: answered, text });
      } else {
        outcome = { ok: false, code: "unknown-shard", reason: `unrecognized shard ${JSON.stringify(attempt.shardId)}` };
      }
      if (outcome.ok === true) {
        decoded += 1;
        const digest = TC.payloadDigest(outcome.value);
        if (attempt.outcome !== "accepted") problems.push(`${attempt.shardId}#${attempt.attempt}: the reply now decodes but the run recorded it as ${JSON.stringify(attempt.outcome)}`);
        const cached = cacheByShard.get(attempt.shardId) ?? null;
        if (cached === null) problems.push(`${attempt.shardId}#${attempt.attempt}: the run published no shard-cache record for this shard, so the replay has nothing to be compared with (named not-evaluated, ⛔ never a pass)`);
        else if (cached.digest !== digest) problems.push(`${attempt.shardId}#${attempt.attempt}: the replayed payload digest ${digest.slice(0, 12)}… is not the published ${String(cached.digest).slice(0, 12)}…`);
      } else {
        refusals += 1;
        if (attempt.outcome !== "refused") problems.push(`${attempt.shardId}#${attempt.attempt}: the reply is refused now (${outcome.code}) but the run recorded ${JSON.stringify(attempt.outcome)}`);
        const recordedCode = attempt.refusal?.code ?? record.refusal?.code ?? null;
        if (recordedCode !== null && outcome.code !== recordedCode) problems.push(`${attempt.shardId}#${attempt.attempt}: the reply now refuses as ${JSON.stringify(outcome.code)}, the run recorded ${JSON.stringify(recordedCode)}`);
      }
    }
    if (problems.length > 0) fail(`${id}/REPLAY`, "REPLAY-MISMATCH", problems.slice(0, 6).join("; "), { problems });
    else pass(`${id}/REPLAY`, `${decoded} reply(ies) re-decode to their stored payload digest and ${refusals} refusal(s) re-derive their recorded code, under a catalog REBUILT from the frozen snapshot — zero new calls`);
  });

  // ── CITATIONS ───────────────────────────────────────────────────────────────────────────
  guard(`${id}/CITATIONS`, () => {
    requireInput(campaign.kind === "published", "NOT-PUBLISHED", `${id} published no artifact, so no citation can be re-served`);
    const report = campaign.report ?? {};
    requireInput(typeof report.file === "string" && fs.existsSync(report.file), "ARTIFACT-ABSENT", "the artifact is not on this host");
    const artifact = readJson(report.file);
    const snapshot = readFrozen(campaign);
    const frozen = Q.frozenEvidenceSourceOf(snapshot);
    const { refs } = Q.evidenceRefsOf(artifact);
    const problems = [];
    let verified = 0;
    for (const ref of refs) {
      const read = Q.readDomainEvidence({ report: artifact, evidenceId: ref.evidenceId, frozen });
      if (read.state === "verified") verified += 1;
      else problems.push(`${ref.evidenceId}: ${read.state}/${read.code ?? "?"}`);
    }
    if (refs.length === 0) problems.push("the report carries no evidence reference");
    if (problems.length > 0) fail(`${id}/CITATIONS`, "CITATION-UNSUPPORTED", `${verified}/${refs.length} verified — ${problems.slice(0, 4).join(", ")}`);
    else pass(`${id}/CITATIONS`, `every one of ${refs.length} evidence ref(s) re-serves the exact frozen span (start/end/excerptHash re-derived)`);
  });

  // ── SOURCE-STORE ────────────────────────────────────────────────────────────────────────
  guard(`${id}/SOURCE-STORE`, () => {
    const store = campaign.sourceStore ?? null;
    requireInput(store !== null, "SOURCE-STORE-ABSENT", `${id} records no source-store reading`);
    const problems = [];
    const changed = Array.isArray(store.changedFiles) ? store.changedFiles : null;
    if (changed === null) problems.push("the source-store reading carries no changedFiles delta");
    else {
      const taskOrGoal = changed.filter((file) => file.startsWith("tasks/") || file.startsWith("goals/"));
      if (taskOrGoal.length > 0) problems.push(`the run WROTE source-store file(s): ${taskOrGoal.slice(0, 4).join(", ")}`);
    }
    for (const [label, before, after] of [
      ["tasks", store.tasksBefore, store.tasksAfter],
      ["goals", store.goalsBefore, store.goalsAfter],
    ]) {
      if (before === null || before === undefined || after === null || after === undefined) {
        problems.push(`${label}: a store reading is absent`);
        continue;
      }
      // 「the store does not exist here」 is a READING (a project with no goals dir); it is only a
      // problem when the two ends disagree about that.
      if (before.state === "absent" && after.state === "absent") continue;
      if (before.digest === null || after.digest === null) problems.push(`${label}: a store digest is null while the store reads ${JSON.stringify(before.state)}/${JSON.stringify(after.state)}`);
      else if (before.digest !== after.digest) problems.push(`${label}: the store digest moved ${String(before.digest).slice(0, 12)}… → ${String(after.digest).slice(0, 12)}…`);
    }
    if (problems.length > 0) fail(`${id}/SOURCE-STORE`, "SOURCE-STORE-MUTATED", problems.slice(0, 5).join("; "), { problems });
    else pass(`${id}/SOURCE-STORE`, "the tasks/goals store digests are byte-identical before and after; the write set contains no task or goal file");
  });

  // ── SEMANTIC-REVIEW ─────────────────────────────────────────────────────────────────────
  guard(`${id}/SEMANTIC-REVIEW`, () => {
    // A REFUSED campaign has no published semantics to judge. What CAN be judged is whether the
    // refusal itself was CORRECT — 「被拒了」 alone is not a finding (硬规则 4).
    if (campaign.kind !== "published") {
      if (campaign.kind === "preflight") throw new NotEvaluated("CAMPAIGN-NOT-RUN", `${id} was only PREFLIGHTED — no paid run exists, so there is neither a report to judge nor a refusal to re-derive`);
      const review = campaign.review ?? null;
      const assessment = review?.refusalAssessment ?? null;
      if (review === null) throw new NotEvaluated("REVIEW-ABSENT", `${id} carries no independent review of its refusal — the refusal is unjudged`);
      if (review.reviewedBy === review.producedBy) throw new NotEvaluated("REVIEW-NOT-INDEPENDENT", `${id}'s review is signed by its own producer`);
      if (assessment === null) throw new NotEvaluated("REFUSAL-UNASSESSED", `${id} was refused and no reviewer recorded whether the refusal was correct`);
      if (assessment.verdict === "incorrect") {
        fail(`${id}/SEMANTIC-REVIEW`, "REFUSAL-WRONG", `the reviewer judged the refusal INCORRECT: ${String(assessment.rationale ?? "").slice(0, 500)} — a validator defect, not a model error`);
        return;
      }
      if (assessment.verdict !== "correct") throw new NotEvaluated("REFUSAL-UNASSESSED", `the refusal assessment reads ${JSON.stringify(assessment.verdict)}; it must be "correct" or "incorrect"`);
      if (typeof assessment.rationale !== "string" || assessment.rationale.trim().length < 40) {
        fail(`${id}/SEMANTIC-REVIEW`, "REFUSAL-RATIONALE-MISSING", "the refusal is called correct without a re-derived rationale");
        return;
      }
      fail(`${id}/SEMANTIC-REVIEW`, "CAMPAIGN-NOT-PUBLISHED", `${id} was refused by the shipping validator (${String(campaign.run?.error ?? "").slice(0, 300)}); the reviewer re-derived the refusal as CORRECT — ${assessment.rationale.slice(0, 300)}`);
      return;
    }
    const structure = reviewProblem(campaign);
    if (structure !== null) {
      fail(`${id}/SEMANTIC-REVIEW`, structure.code, structure.reason);
      return;
    }
    const review = campaign.review;
    const samples = review.samples;
    const adverse = samples.filter((sample) => sample.verdict === "adverse");
    const unresolved = samples.filter((sample) => sample.verdict === "unresolved");
    if (adverse.length > 0) {
      const detail = adverse.map((sample) => `${sample.collection}/${sample.itemKey}: ${sample.rationale}`).join(" | ");
      fail(`${id}/SEMANTIC-REVIEW`, "ADVERSE-SAMPLE", `${adverse.length} adverse sample(s) — the pilot stays unfinished: ${detail.slice(0, 600)}`);
      return;
    }
    if (unresolved.length > 0) {
      notEvaluated(`${id}/SEMANTIC-REVIEW`, "UNRESOLVED-SAMPLE", `${unresolved.length} sample(s) could not be resolved (e.g. ${unresolved[0].collection}/${unresolved[0].itemKey}: ${unresolved[0].rationale}) — 硬规则 3b: an unresolved judgement is not a pass`);
      return;
    }
    pass(`${id}/SEMANTIC-REVIEW`, `independent review by ${review.reviewedBy} (≠ producer ${review.producedBy}): ${samples.length} sample(s), all supported, each resolving to a real report item and its own evidence ids`);
  });
}

// ══ ARM: PRESERVED-OTHER-KIND-LATEST ═════════════════════════════════════════════════════════
{
  const arm = "PRESERVED-OTHER-KIND-LATEST";
  guard(arm, () => {
    requireInput(evidence !== null, "EVIDENCE-ABSENT", "no readable evidence document");
    const problems = [];
    const readings = [];
    for (const campaign of campaignsOf(evidence)) {
      const claims = campaign?.claimsLatest ?? null;
      // A campaign that never LAUNCHED has no before/after pointer reading to compare; its absence
      // is reported by REQUIRED-ARMS, ⛔ not fabricated here as 「unchanged」.
      if (claims === null) continue;
      if (claims.before !== claims.after) problems.push(`${campaign?.id ?? "?"}: ${claims.file} moved ${String(claims.before).slice(0, 12)}… → ${String(claims.after).slice(0, 12)}…`);
      if (fs.existsSync(claims.file)) {
        const now = sha256(fs.readFileSync(claims.file));
        if (claims.after !== now) problems.push(`${campaign?.id ?? "?"}: ${claims.file} now hashes to ${now.slice(0, 12)}…, the recorded after-reading is ${String(claims.after).slice(0, 12)}…`);
      } else if (claims.after !== null) problems.push(`${campaign?.id ?? "?"}: ${claims.file} was recorded but is absent now`);
      readings.push({ id: campaign?.id ?? null, file: claims.file, before: claims.before, after: claims.after });
    }
    if (problems.length > 0) fail(arm, "OTHER-KIND-LATEST-MOVED", problems.slice(0, 5).join("; "), { problems });
    else if (readings.length === 0) notEvaluated(arm, "NO-READING", "no campaign recorded an other-kind pointer reading");
    else pass(arm, `${readings.length} other-kind pointer reading(s) are byte-identical before/after and still match on disk`);
  });
}

// ══ ARM: REVIEW (the record itself) ══════════════════════════════════════════════════════════
{
  const arm = "REVIEW";
  guard(arm, () => {
    requireInput(evidence !== null, "EVIDENCE-ABSENT", "no readable evidence document");
    const review = evidence.review ?? null;
    const problems = [];
    if (review === null) problems.push("evidence.review is absent — the independent judgement was not recorded at the document level");
    else {
      if (typeof review.reviewedBy !== "string" || review.reviewedBy.trim() === "") problems.push("review.reviewedBy is missing");
      if (typeof review.producedBy !== "string" || review.producedBy.trim() === "") problems.push("review.producedBy is missing");
      if (review.reviewedBy === review.producedBy) problems.push("the review is signed by its own producer");
      if (typeof review.reviewedAt !== "string" || !Number.isFinite(Date.parse(review.reviewedAt))) problems.push("review.reviewedAt is missing or not a timestamp");
      if (typeof review.method !== "string" || review.method.trim().length < 40) problems.push("review.method does not state how the samples were judged");
    }
    if (problems.length > 0) fail(arm, "REVIEW-INCOMPLETE", problems.slice(0, 5).join("; "), { problems });
    else pass(arm, `independent review recorded by ${review.reviewedBy} (producer ${review.producedBy}) at ${review.reviewedAt}`);
  });
}

// ══ ARM: LIMITATIONS ════════════════════════════════════════════════════════════════════════
{
  const arm = "LIMITATIONS";
  guard(arm, () => {
    requireInput(evidence !== null, "EVIDENCE-ABSENT", "no readable evidence document");
    const limitations = Array.isArray(evidence.limitations) ? evidence.limitations : [];
    const problems = [];
    if (limitations.length === 0) problems.push("evidence.limitations is empty — a bounded pilot always has stated limits");
    for (const limitation of limitations) if (typeof limitation !== "string" || limitation.trim().length < 10) problems.push(`a limitation reads ${JSON.stringify(limitation)} — an unstated limit is not a limit`);
    const statement = String(evidence.statement ?? "");
    if (!/not (the )?full Q8/i.test(statement)) problems.push("the statement does not name the full Q8 corpus as out of scope");
    if (!/Q9/i.test(statement)) problems.push("the statement does not name Q9 as out of scope");
    if (problems.length > 0) fail(arm, "LIMITATIONS-INCOMPLETE", problems.slice(0, 5).join("; "), { problems });
    else pass(arm, `${limitations.length} stated limitation(s); the statement keeps this a small diagnostic (not full Q8, not Q9)`);
  });
}

// ══ ARM: REQUIRED-ARMS (what the AC demands to be PUBLISHED) ═════════════════════════════════
// ⛔ This arm must not be softened. A paid campaign whose reply the shipping validator REFUSED is
// recorded honestly — and a refusal is NOT a published real run. The AC names three workspaces; if
// one of them did not publish, the criterion FAILS by name (硬规则 4: 「跑过了」 ≠ 「通过了」).
{
  const arm = "REQUIRED-ARMS";
  guard(arm, () => {
    requireInput(evidence !== null, "EVIDENCE-ABSENT", "no readable evidence document");
    const published = publishedOf(evidence);
    const declared = campaignsOf(evidence).map((campaign) => campaign?.id);
    const problems = [];
    if (declared.length !== 3) problems.push(`${declared.length} campaign(s) recorded; the AC declares three workspaces`);
    for (const id of declared) {
      const campaign = campaignsOf(evidence).find((entry) => entry?.id === id);
      if (campaign?.kind !== "published") {
        const why = campaign?.run?.error ?? campaign?.refusal?.reason ?? null;
        const state = campaign?.kind === "preflight" ? "only preflighted — never launched" : String(campaign?.kind ?? "absent");
        problems.push(`${id}: ${state}${campaign?.run?.phase ? ` (phase=${campaign.run.phase})` : ""}${why === null ? "" : ` — ${String(why).slice(0, 300)}`}`);
      }
    }
    const totalCalls = campaignsOf(evidence).reduce((sum, campaign) => sum + (campaign?.run?.modelCalls ?? 0), 0);
    if (problems.length > 0) fail(arm, "REQUIRED-WORKSPACE-NOT-PUBLISHED", `${published.length}/${declared.length} published; ${totalCalls} model call(s) spent — ${problems.join(" | ")}`, { problems });
    else pass(arm, `all ${declared.length} declared workspaces published a real-model report (${totalCalls} model call(s) total)`);
  });
}

// ══ ARM: FORGE-* (the criterion can fail) ════════════════════════════════════════════════════
// Each control forges ONE reading over a deep copy of the evidence and runs the SAME detector the
// real arm runs. A detector that stops detecting fails its own control BY NAME.
{
  const sample = sampleCampaign(evidence ?? {});
  const boundary = BOUNDARY ?? implementationBoundary();
  const controls = [
    {
      arm: "FORGE-REPLAY-ONLY",
      forge: () => {
        const forged = JSON.parse(JSON.stringify(sample));
        forged.run.transport = { mode: "replay", reason: "forged control" };
        forged.run.progress = { ...(forged.run.progress ?? {}), modelCalls: 0 };
        forged.run.modelCallRecords = [];
        forged.run.usage = { ...(forged.run.usage ?? {}), actual: null };
        return runRealityProblem(forged.run, forged.attempts);
      },
    },
    {
      arm: "FORGE-PREIMPLEMENTATION",
      forge: () => postdateProblem({ createdAt: "2020-01-01T00:00:00.000Z" }, boundary),
    },
    {
      arm: "FORGE-WRONG-PRODUCER",
      forge: () => {
        const forged = JSON.parse(JSON.stringify(sample));
        forged.run.modelBinding = { ...(forged.run.modelBinding ?? {}), digest: "0".repeat(16), identity: "model:elsewhere:0000000000000000" };
        return producerProblem(forged);
      },
    },
    {
      arm: "FORGE-SWAPPED-IDS",
      forge: () => {
        const forged = JSON.parse(JSON.stringify(sample));
        const roots = Array.isArray(forged.declaredSlice?.roots) ? forged.declaredSlice.roots : [];
        forged.declaredSlice = { ...(forged.declaredSlice ?? {}), roots: [...roots.slice(0, -1), `${String(roots[roots.length - 1] ?? "task")}-forged`] };
        return scopeProblem(forged);
      },
    },
    {
      arm: "FORGE-MISSING-RAW",
      forge: () => {
        const forged = JSON.parse(JSON.stringify(sample));
        forged.attempts = (forged.attempts ?? []).map((attempt) => ({ ...attempt, file: `${String(attempt.file)}.absent` }));
        return rawPresenceProblem(forged);
      },
    },
    {
      arm: "FORGE-FORGED-REVIEW",
      forge: () => {
        const forged = JSON.parse(JSON.stringify(sample));
        forged.review = { ...(forged.review ?? {}), reviewedBy: forged.review?.producedBy ?? "the-worker-that-generated-it" };
        return reviewProblem(forged);
      },
    },
    {
      arm: "FORGE-BUDGET-DRIFT",
      forge: () => {
        const forged = JSON.parse(JSON.stringify(sample));
        forged.budget = { ...(forged.budget ?? {}), accepted: { ...((forged.budget ?? {}).accepted ?? {}), contextTokens: 500_000 } };
        return budgetProblem(forged);
      },
    },
    {
      arm: "FORGE-HIDDEN-RETRY",
      forge: () => {
        const forged = JSON.parse(JSON.stringify(sample));
        forged.run.synthesis = { ...(forged.run.synthesis ?? {}), limits: { ...((forged.run.synthesis ?? {}).limits ?? {}), retries: 0 } };
        forged.declaredDesign = { ...(forged.declaredDesign ?? {}), retries: 0 };
        forged.attempts = [...(forged.attempts ?? []), ...(forged.attempts ?? []).map((attempt) => ({ ...attempt, attempt: (attempt.attempt ?? 1) + 1 }))];
        return hiddenRetryProblem(forged);
      },
    },
  ];
  for (const control of controls) {
    guard(control.arm, () => {
      if (sample === null || sample.kind === "absent") throw new NotEvaluated("NO-CAMPAIGN", "no campaign reading exists to forge — this control cannot be exercised");
      const caught = control.forge();
      if (caught === null || caught === undefined) fail(control.arm, "CONTROL-NOT-DETECTED", "the forged reading was NOT rejected — the detector is not load-bearing");
      else pass(control.arm, `the forged reading is rejected by name: ${caught.code} — ${caught.reason}`);
    });
  }
}

// ── verdict ─────────────────────────────────────────────────────────────────────────────────
const failed = RESULTS.filter((result) => result.state === "fail");
const notEvaluatedResults = RESULTS.filter((result) => result.state === "not-evaluated");
const verdict = failed.length > 0 ? "fail" : notEvaluatedResults.length > 0 ? "not-evaluated" : "pass";
const document = {
  schema: "quay-domain-history-compact-pilot-check/v1",
  command: "domain-history-compact-pilot --check",
  evidenceFile: EVIDENCE_FILE,
  evidenceSha256: evidenceBytes === null ? null : sha256(evidenceBytes),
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
