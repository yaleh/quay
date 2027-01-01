// cli/report.ts — the `quay report` verb family (GOAL-920).
//   plan      ZERO-model-call projection of the whole task store onto the canonical section contract
//   run       freeze the whole store ONCE and generate an immutable full-history report
//   status    read one run's persisted phase/progress/usage
//   cancel    append a cancellation FACT (write-once; the executor honours it between phases)
//   show      read one run's immutable report
//   latest    the most recent SUCCEEDED report + its freshness (current/stale) against the store
//   validate  re-derive citations/version/snapshot/freshness for a written report
//   capabilities  ZERO-model probe: which analysis kind can do what (contract vs implemented)
//
// ── WHAT THIS FILE IS, AND IS NOT ──────────────────────────────────────────────────────────────
// A THIN surface. The plan document is built by `semantic/report-plan.ts`; the run/report carriers
// and the execution live in `report/*` (which the MCP tools call too). This file adds only what a
// CLI verb owns: flag parsing, provider connection through the ONE `withProvider` path, the
// optional detached child, stream writes and the exit code. ⛔ No second implementation of any
// document exists here — a drift between the CLI and the MCP tool would be two answers to one
// question.
//
// ── MODEL CALLS ───────────────────────────────────────────────────────────────────────────────
// `report run --model <ns>` SYNTHESISES through the workspace's Quay Claude launcher (map/reduce via
// `report-model-host.ts`), and `report run` without `--model` stays the zero-model deterministic
// path (extraction-cache claims + cited sections). `--no-model-synthesis` pins the deterministic path
// while still choosing a namespace. The two are carried APART on the report (`modelSynthesis.source`
// + `modelCalls`), so a deterministic report can never be read as Claude synthesis.
//
// ⛔ A model run whose launcher host cannot be resolved FAILS by name — it never silently degrades
// into the deterministic path (that would be 「asked for Claude, got a cache union」 with a green run).
//
// ── EXIT CODES (the family) ───────────────────────────────────────────────────────────────────
//   0 = an evaluated reading (a succeeded report; a readable status; a validated report — `stale`
//       is a real reading, not a failure)
//   1 = a failed run / an unreadable carrier / a refused namespace (fail closed)
//   3 = NOT-EVALUATED (no such run/report yet, a run still queued, a cancelled run: nothing to read)
//   2 = usage error (a malformed numeric flag, an unknown sub-verb)

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { CliCtx } from "./context.ts";
import { emitRunResult, withProvider } from "./shared.ts";
import { loadConfig } from "../config.ts";
import { resolveWorkspaceRootOrThrow } from "../gate/config/loader.ts";
import { readCanonicalServedModel } from "../semantic/canonical-namespace.ts";
import { readTaskSnapshot, buildReportPlanDocument, type ReportPlanDocument } from "../semantic/report-plan.ts";
import {
  REPORT_LAYOUT,
  readAuthorityCarrier,
  readFrozenSnapshot,
  type FrozenSnapshot,
} from "../report/report-snapshot.ts";
import type { PlannerBudget } from "../report/report-planner.ts";
import { DEFAULT_MODEL_LIMITS, REPORT_MODEL_ROLE, type ReportModelLimits } from "../report/report-model-call.ts";
import type { SynthesisPlan } from "../report/run-store/types.ts";
import { executeReportRun, defaultAnalyzerAdapters, domainSnapshotProtection, parseAnswerProtocol, prepareReportRun, resumeReportRun, type ExecuteRunResult } from "../report/report-service.ts";
import type { AnalyzerAnswerProtocol } from "../semantic/domain-history/analyzer.ts";
import {
  createAnalyzerAdapterRegistry,
  createDomainReplayAnalyzer,
  isAnalyzerRefusal,
  registerAnalyzerAdapter,
  validateDomainArtifact,
  LEGACY_CLAIMS_KIND,
  DOMAIN_ANALYZER_KIND as DOMAIN_HISTORY_KIND,
  type AnalyzerAdapterRegistry,
  type AnalyzerPlan,
} from "../semantic/domain-history/analyzer.ts";
import { resolveExtractionNamespace, type NamespaceResolution } from "../report/report-namespace.ts";
import {
  latestReport,
  showReport,
  validateReport,
  readBoundDomainReport,
  type BoundDomainReportDocument,
  type LatestDocument,
  type ShowDocument,
  type ValidateDocument,
} from "../report/report-readings.ts";
import {
  buildReportPreview,
  listPreviewRuns,
  previewStaleness,
  resolvePreviewWorkspace,
  showReportPreview,
  type PreviewBuildResult,
  type PreviewShowDocument,
} from "../report/report-preview.ts";
import { listWarmupRunIds } from "./semantic-warmup.ts";
import { buildRunStatus, readAnalyzerArtifact, type RunStatusDocument } from "../report/report-run-store.ts";
import { latestRunId, listRunIds, readRun } from "../report/run-store/run-manifest.ts";
import * as LP from "../report/run-store/latest-pointer.ts";
import { readCancel, requestCancel } from "../report/run-store/cancel-fact.ts";
import { buildCapabilitiesDocument, describeQuerySurfaceReading, renderCapabilitiesText, renderQuerySurfaceText, type CapabilityRefusal } from "../semantic/domain-history/capabilities.ts";
import { ANALYSIS_KINDS, DOMAIN_HISTORY_CAPABILITIES_SCHEMA, type CapabilityDocument } from "../semantic/domain-history/contract.ts";
import {
  QUERY_KINDS,
  enumerateDomainQuery,
  normalizeQuery,
  readDomainEvidence,
  renderClaimBoundaryLines,
  runDomainQuery,
  type DomainQueryPage,
  type FrozenFault,
  type QueryItem,
  type QueryRefusal,
} from "../semantic/domain-history/query.ts";
import { prepareDomainGeneration, domainGenerationHandoff, type DomainGenerationResult } from "../semantic/domain-history/collection-service.ts";
import { DEFAULT_SNAPSHOT_REQUEST } from "../semantic/domain-history/snapshot.ts";
import { validateDomainRun, type DomainValidateDocument } from "../report/domain-validation.ts";

export type {
  ReportPlanDocument,
  PlanTaskRow,
  PlanSectionRow,
  PlanSectionState,
} from "../semantic/report-plan.ts";
export { REPORT_PLAN_SCHEMA, buildReportPlanDocument, readTaskSnapshot } from "../semantic/report-plan.ts";
export type { RunStatusDocument, LatestDocument, ShowDocument, ValidateDocument };

/** The native store's task directory for the resolved provider — the file surface an authority
 *  carrier is read from. A provider with no filesystem store has no carrier (`null`), and the freeze
 *  then records the file-surface predicates as not-applicable instead of pretending they passed. */
function nativeTasksDir(root: string, cfg: any, providerId: string | null): string | null {
  const id = providerId ?? "native";
  if (id !== "native") return null;
  const entry = cfg && typeof cfg === "object" && cfg.providers && typeof cfg.providers === "object" ? cfg.providers[id] ?? cfg.providers.native ?? null : null;
  const declared = entry && typeof entry.tasks_dir === "string" && entry.tasks_dir.trim() !== "" ? entry.tasks_dir.trim() : "tasks";
  return path.isAbsolute(declared) ? declared : path.join(root, declared);
}

/**
 * `quay report plan --kind domain-history --out <file>` — THE FACTFUL, ZERO-MODEL GENERATION PLAN.
 *
 * It is the public half of `semantic/domain-history/collection-service.ts`: the collectors run, the
 * snapshot freezes WITH their bundle, and the accepted analyzer plan is derived from that artifact.
 * The output is the runtime's OWN handoff document `{snapshot, plan}`, which
 * `quay report run --kind domain-history --domain-handoff <file>` consumes — ⛔ not a second shape.
 *
 * ⛔ It launches no model and mints no run: 「计划」 and 「已评估」 stay different readings, which is
 * what makes a paid evaluation an explicit, separately-authorized step.
 */
export async function runDomainReportPlan(
  flags: Record<string, any>,
): Promise<{ document: Record<string, unknown> | null; stdout: string; reason: string | null; exitCode: number }> {
  const out = str(flags, "out");
  if (out === null) {
    return {
      document: null,
      stdout: "",
      reason: "report plan --kind domain-history: --out <file> is required (the handoff document is the input `report run --kind domain-history --domain-handoff <file>` consumes)",
      exitCode: 2,
    };
  }
  const budgetParsed = parseBudgetFlags(flags);
  if (budgetParsed.error) return { document: null, stdout: "", reason: budgetParsed.error, exitCode: 2 };
  // ── WHICH ANSWER CONTRACT THE PLAN IS DERIVED UNDER ─────────────────────────────────────────
  // The PLAN is where the protocol is decided: its shard hashes move with it, so `report run` can
  // only execute the contract this plan was built by (a compact decode over a v4-shaped plan is
  // refused by name at prepare). An unreadable value is usage, ⛔ never a silent v4.
  let planProtocol: AnalyzerAnswerProtocol | null;
  try {
    planProtocol = parseAnswerProtocol(str(flags, "answer-protocol"), "--answer-protocol");
  } catch (e) {
    return { document: null, stdout: "", reason: `report plan --kind domain-history: ${(e as Error).message}`, exitCode: 2 };
  }
  const rootArg = typeof flags.root === "string" ? flags.root : undefined;
  const taskOnly = flags["no-facts"] === true;
  let document: Record<string, unknown> | null = null;
  let failure: string | null = null;
  await withProvider(
    async (client, cfg, provider) => {
      const root = cfg.workspaceRoot;
      if (!root) {
        failure = "report plan: the resolved workspace has no root path";
        return;
      }
      const snapshot = await readTaskSnapshot(client);
      const tasksDir = nativeTasksDir(root, cfg, provider?.id ?? null);
      const carrier = tasksDir === null ? null : readAuthorityCarrier(tasksDir, snapshot.tasks.map((task) => String(task.id)));
      const prepared: DomainGenerationResult = prepareDomainGeneration(defaultAnalyzerAdapters(), {
        root,
        provider: provider?.id ?? null,
        tasks: snapshot.tasks as never,
        malformed: snapshot.malformed ?? [],
        carrier,
        request: { ...DEFAULT_SNAPSHOT_REQUEST },
        reading: { pages: snapshot.pages, total: snapshot.total ?? snapshot.tasks.length, paged: snapshot.pages > 1 },
        tasksDir,
        ...(taskOnly ? { facts: false } : {}),
        budget: budgetParsed.budget,
        ...(planProtocol === null ? {} : { answerProtocol: planProtocol }),
      });
      if (!prepared.ok) {
        // `strict:false` tsconfig: a boolean discriminant does not narrow the union (the same cast
        // every other seam in this repo uses), so the refusal is read through an explicit cast.
        const refused = prepared as Extract<DomainGenerationResult, { ok: false }>;
        failure = `report plan: ${refused.stage}: ${refused.code}: ${refused.reason}`;
        return;
      }
      const accepted = prepared as Extract<DomainGenerationResult, { ok: true }>;
      const handoff = domainGenerationHandoff(accepted);
      const file = path.resolve(out);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, `${JSON.stringify(handoff, null, 2)}\n`, "utf8");
      fs.renameSync(tmp, file);
      document = {
        command: "report plan",
        schema: "quay-report-domain-plan/v1",
        evaluated: true,
        kind: DOMAIN_HISTORY_KIND,
        modelCalls: 0,
        handoff: file,
        snapshotId: prepared.snapshot.snapshotId,
        manifestHash: prepared.snapshot.manifestHash,
        tasks: prepared.snapshot.tasks.length,
        selection: prepared.snapshot.manifest.selection,
        // The five non-task families the collectors actually read, with their OWN states/counts.
        // ⛔ An `unimported`/`absent` state is reported as such, never as 「0 records」.
        factFamilies: prepared.factFamilies,
        factsMode: prepared.facts === null ? "task-only" : "factful",
        factsHash: prepared.facts?.factsHash ?? null,
        // WHICH CONTRACT this plan was derived under, read off the adapter that built it — the
        // reader must be able to tell a compact plan from a v4 one WITHOUT re-deriving it.
        producer: accepted.identity,
        plan: {
          fingerprint: prepared.plan.fingerprint,
          shards: prepared.plan.shards.length,
          shardIds: prepared.plan.shards.map((shard) => shard.shardId),
          estimatedTokens: prepared.plan.estimatedTokens,
          budget: prepared.plan.budget,
        },
        inputHash: prepared.frozenInput.inputHash,
        reason: null,
      };
    },
    { providerId: flags.provider, root: rootArg },
  );
  if (!document) {
    return { document: null, stdout: "", reason: failure ?? "report plan: could not read the task store from this workspace", exitCode: 1 };
  }
  const doc = document as Record<string, unknown>;
  return { document: doc, stdout: `${JSON.stringify(doc, null, 2)}\n`, reason: null, exitCode: 0 };
}

/** `quay report plan` body — the capture-callable form (returns instead of writing to streams). */
export async function runReportPlan(
  flags: Record<string, any>,
): Promise<{ document: ReportPlanDocument | null; stdout: string; reason: string | null; exitCode: number }> {
  const summary = flags.summary === true;
  // `--model <ns>` is a PROBE: it may name any namespace (the negative control for 「another
  // namespace is 0 hits」). Absent ⇒ the workspace's ONE canonical declaration, never a private
  // literal (task gap-semantic-report-namespace-alignment).
  const requestedServedModel = str(flags, "model");
  const root = typeof flags.root === "string" ? flags.root : undefined;
  let document: ReportPlanDocument | null = null;
  let failure: string | null = null;
  await withProvider(
    async (client, cfg, provider) => {
      const snapshot = await readTaskSnapshot(client);
      const workspaceRoot = cfg.workspaceRoot;
      if (!workspaceRoot) {
        failure = "report plan: the resolved workspace has no root path";
        return;
      }
      const canonical = readCanonicalServedModel(workspaceRoot);
      if (canonical.error !== null) {
        failure = `report plan: ${canonical.error}`;
        return;
      }
      const servedModel = requestedServedModel ?? canonical.servedModel;
      document = buildReportPlanDocument(
        { ...snapshot, provider: provider?.id ?? null },
        { root: workspaceRoot, servedModel, summary, writeRebuiltIndex: flags.rebuild === true },
      );
    },
    { providerId: flags.provider, root },
  );
  if (!document) {
    return {
      document: null,
      stdout: "",
      reason: failure ?? "report plan: could not read the task store from this workspace",
      exitCode: 1,
    };
  }
  const doc: ReportPlanDocument = document;
  return {
    document: doc,
    stdout: JSON.stringify(doc, null, 2) + "\n",
    reason: doc.evaluated ? null : `report plan: ${doc.reason ?? "the reading could not be taken"}`,
    exitCode: doc.evaluated ? 0 : 1,
  };
}

function str(flags: Record<string, any>, key: string): string | null {
  const value = flags[key];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function intFlag(flags: Record<string, any>, key: string): { value: number | null; error: string | null } {
  const raw = flags[key];
  if (raw === undefined) return { value: null, error: null };
  const n = typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isInteger(n) || n <= 0) return { value: null, error: `--${key} requires a positive integer (got ${JSON.stringify(raw)})` };
  return { value: n, error: null };
}

/** The planner budget a run may override. A malformed value is a usage error, never silently the
 *  default (「我设了 4k 输出预算」 and 「没设」 must not look the same). */
export function parseBudgetFlags(flags: Record<string, any>): { budget: Partial<PlannerBudget>; error: string | null } {
  const budget: Partial<PlannerBudget> = {};
  const keys: Array<[string, keyof PlannerBudget]> = [
    ["context-tokens", "contextTokens"],
    ["output-reserve-tokens", "outputReserveTokens"],
    ["call-overhead-tokens", "callOverheadTokens"],
    ["unit-overhead-tokens", "unitOverheadTokens"],
  ];
  for (const [flag, field] of keys) {
    const parsed = intFlag(flags, flag);
    if (parsed.error) return { budget, error: parsed.error };
    if (parsed.value !== null) budget[field] = parsed.value;
  }
  return { budget, error: null };
}

function resolvedRoot(flags: Record<string, any>): string {
  const rootArg = typeof flags.root === "string" ? flags.root : undefined;
  if (rootArg !== undefined) return loadConfig(resolveWorkspaceRootOrThrow(rootArg)).workspaceRoot;
  return loadConfig().workspaceRoot;
}

/** The root an EXECUTION entry (`--execute-run` / `--resume`) writes its run under.
 *
 *  Execution needs only the workspace root path (the frozen snapshot and the run directory are both
 *  rooted there) — it resolves NO provider and reads NO store. A fixture workspace (a bare
 *  `.quay/reports/` tree) therefore executes without a `.quay/config.yml`, which is what lets the
 *  producer's two segments be real child processes in tests. When a config DOES exist, its declared
 *  workspace root still wins (⛔ not the subdirectory a caller happened to pass). */
function executionRoot(flags: Record<string, any>): string {
  const rootArg = str(flags, "root");
  if (rootArg !== null) {
    const absolute = path.resolve(rootArg);
    if (!fs.existsSync(path.join(absolute, ".quay", "config.yml"))) return absolute;
  }
  return resolvedRoot(flags);
}

/**
 * The synthesis plan a `report run` is queued with.
 *
 * `--model <ns>` is the switch: it names the extraction namespace the report is computed under AND
 * asks for Claude map/reduce, because a report's namespace is the model that produced its readings.
 * `--no-model-synthesis` pins the deterministic path (`modelCalls=0`) while still choosing the
 * namespace — the two readings stay separable on every carrier.
 */
export function parseSynthesisFlags(flags: Record<string, any>): { synthesis: SynthesisPlan; error: string | null } {
  const limits: ReportModelLimits = { ...DEFAULT_MODEL_LIMITS };
  const numeric: Array<[string, keyof ReportModelLimits, number]> = [
    ["model-timeout-ms", "timeoutMs", 1],
    ["model-max-wall-ms", "maxWallMs", 0],
    ["model-concurrency", "concurrency", 1],
    ["model-retries", "retries", 0],
    ["model-max-turns", "maxTurns", 1],
  ];
  for (const [flag, field, min] of numeric) {
    const raw = flags[flag];
    if (raw === undefined) continue;
    const n = typeof raw === "string" ? Number(raw) : NaN;
    if (!Number.isInteger(n) || n < min) {
      return { synthesis: { source: "deterministic", role: null, limits: null }, error: `--${flag} requires an integer >= ${min} (got ${JSON.stringify(raw)})` };
    }
    limits[field] = n;
  }
  const asked = str(flags, "model") !== null;
  const suppressed = flags["no-model-synthesis"] === true;
  if (!asked || suppressed) return { synthesis: { source: "deterministic", role: null, limits: null }, error: null };
  return { synthesis: { source: "model", role: REPORT_MODEL_ROLE, limits }, error: null };
}

function writeJson(value: unknown): void {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}

// ── run ──────────────────────────────────────────────────────────────────────────────────────

export interface ReportRunOutcome {
  runId: string;
  phase: string;
  reportId: string | null;
  error: string | null;
  cancelled: boolean;
  stdout: string;
  exitCode: number;
}

/**
 * ── THE ANALYZER ADAPTERS A PROCESS MAY EXECUTE (GOAL-932 / AC-1103) ────────────────────────
 *
 * The SHIPPING registry carries the legacy claims analyzer and nothing else, so a domain run is
 * never reachable by accident. A caller that HAS recorded answers (a drill, the runtime checker, a
 * detached child the drill itself forked) points this variable at a JSON file
 * `{ recordedAt?, responses: { "<inputHash>:<shardId>": <answer> } }`, and the runtime registers a
 * recorded-answer adapter for THIS process only.
 *
 * ⛔ This is not a generator and not a capability: the file must carry the exact frozen-input hashes
 * the run was accepted against, so an answer cannot be replayed onto a different corpus. A missing
 * file is a NAMED failure (the run fails closed), never 「no adapter ⇒ run as claims」.
 */
export const REPORT_ANALYZER_REPLAY_ENV = "QUAY_REPORT_ANALYZER_REPLAY";

export function analyzerAdaptersFromEnv(env: NodeJS.ProcessEnv = process.env): AnalyzerAdapterRegistry | undefined {
  const file = env[REPORT_ANALYZER_REPLAY_ENV];
  if (!file || file.trim() === "") return undefined;
  let parsed: { recordedAt?: string; responses?: Record<string, unknown> };
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { recordedAt?: string; responses?: Record<string, unknown> };
  } catch (e) {
    throw new Error(`${REPORT_ANALYZER_REPLAY_ENV}=${file}: the recorded-answer file is unreadable (${(e as Error).message}) — an analyzer run may not fall back to another analyzer`);
  }
  const responses = parsed?.responses && typeof parsed.responses === "object" ? parsed.responses : parsed;
  const registry = createAnalyzerAdapterRegistry();
  const registered = registerAnalyzerAdapter(registry, createDomainReplayAnalyzer({ responses: responses as Record<string, unknown>, ...(parsed.recordedAt ? { recordedAt: parsed.recordedAt } : {}) }));
  if (isAnalyzerRefusal(registered)) throw new Error(`${REPORT_ANALYZER_REPLAY_ENV}=${file}: ${registered.code}: ${registered.reason}`);
  return registry;
}

/** `report run --execute-run <id>`: the detached child (and a useful capture form). No store read —
 *  the FROZEN snapshot is the only input. `answerProtocol` is the caller's EXPECTATION (the detached
 *  child is spawned with the same flag the parent persisted): the manifest's own record stays
 *  authoritative, and a disagreement is a named refusal rather than a silent reshuffle. */
export async function executeDetachedRun(
  root: string,
  runId: string,
  budget: Partial<PlannerBudget>,
  answerProtocol: AnalyzerAnswerProtocol | null = null,
): Promise<ExecuteRunResult> {
  const read = readRun(root, runId);
  if (read.state !== "ok" || !read.run) {
    return {
      run: { runId } as unknown as ExecuteRunResult["run"],
      report: null,
      error: `run ${runId} could not be read (${read.reason ?? read.state})`,
      cancelled: false,
    };
  }
  const adapters = analyzerAdaptersFromEnv();
  return executeReportRun({
    root,
    runId,
    budget,
    ...(adapters ? { analyzerAdapters: adapters } : {}),
    ...(answerProtocol === null ? {} : { answerProtocol }),
  });
}

/** `report run --kind domain-history --domain-handoff <file>`: the APPROVED authority-aware artifact
 *  this run's corpus is. A domain generator binds to it PER RUN (⛔ never to a re-read of the moving
 *  store), so the CLI has to be able to hand one over — without this flag `report run --kind
 *  domain-history` can only refuse `source-required`, which is honest but not reachable.
 *
 *  The document is `{ snapshot, plan }`: the Q2 artifact plus the plan the caller ACCEPTED. Prepare
 *  re-derives that plan and refuses a mismatch by name, so an edited artifact cannot ride in under a
 *  stale acceptance. A browser of the file never becomes a second verifier: `prepareReportRun`
 *  validates the artifact, the binding, the reference and the protection counts itself. */
function loadDomainHandoffFile(file: string): {
  snapshot: Parameters<typeof domainSnapshotProtection>[0];
  plan: AnalyzerPlan;
  reference: { ref: string | null; refSha: string | null };
  protection: ReturnType<typeof domainSnapshotProtection>;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(`--domain-handoff ${file}: the approved artifact is unreadable (${(e as Error).message})`);
  }
  const document = parsed as { snapshot?: unknown; plan?: unknown } | null;
  if (!document || typeof document !== "object" || !document.snapshot || typeof document.snapshot !== "object") {
    throw new Error(`--domain-handoff ${file}: the document must be {"snapshot": <approved authority-aware artifact>, "plan": <the accepted plan>}`);
  }
  if (!document.plan || typeof document.plan !== "object") {
    throw new Error(`--domain-handoff ${file}: the document carries no accepted plan — the runtime executes the plan the caller accepted, ⛔ it never re-plans an approved corpus`);
  }
  const snapshot = document.snapshot as Parameters<typeof domainSnapshotProtection>[0];
  const authority = (snapshot as unknown as { manifest?: { authority?: { ref?: string | null; refSha?: string | null } } }).manifest?.authority ?? null;
  return {
    snapshot,
    plan: document.plan as AnalyzerPlan,
    reference: { ref: authority?.ref ?? null, refSha: authority?.refSha ?? null },
    protection: domainSnapshotProtection(snapshot),
  };
}

async function runReportCommand(flags: Record<string, any>): Promise<ReportRunOutcome> {
  const executeRun = str(flags, "execute-run");
  const resumeRun = str(flags, "resume");
  const budgetParsed = parseBudgetFlags(flags);
  if (budgetParsed.error) {
    return { runId: executeRun ?? resumeRun ?? "", phase: "usage", reportId: null, error: budgetParsed.error, cancelled: false, stdout: "", exitCode: 2 };
  }
  const synthesisParsed = parseSynthesisFlags(flags);
  if (synthesisParsed.error) {
    return { runId: executeRun ?? resumeRun ?? "", phase: "usage", reportId: null, error: synthesisParsed.error, cancelled: false, stdout: "", exitCode: 2 };
  }
  if (executeRun !== null && resumeRun !== null) {
    return { runId: resumeRun, phase: "usage", reportId: null, error: "--resume and --execute-run are two execution entries; pass ONE", cancelled: false, stdout: "", exitCode: 2 };
  }
  const refreshParsed = intFlag(flags, "refresh-interval-minutes");
  if (refreshParsed.error) {
    return { runId: resumeRun ?? executeRun ?? "", phase: "usage", reportId: null, error: refreshParsed.error, cancelled: false, stdout: "", exitCode: 2 };
  }
  const wantJson = flags.json === true || flags.format === "json";
  // ── WHICH ANSWER CONTRACT THE CALLER EXPECTS (`--answer-protocol v4|compact`) ───────────────
  // A CHECK on every entry, never an override: `prepare` BUILDS the plan under it, and an
  // `--execute-run`/`--resume` that names a different contract than the accepted run recorded is a
  // NAMED refusal. An unreadable value is usage (exit 2), ⛔ never a silent v4 — that would spend a
  // paid run on a typo.
  let answerProtocol: AnalyzerAnswerProtocol | null;
  try {
    answerProtocol = parseAnswerProtocol(str(flags, "answer-protocol"), "--answer-protocol");
  } catch (e) {
    return { runId: resumeRun ?? executeRun ?? "", phase: "usage", reportId: null, error: `report run: ${(e as Error).message}`, cancelled: false, stdout: "", exitCode: 2 };
  }
  // ── THE RECOVERY ENTRY (`report run --resume <runId>`) ────────────────────────────────────
  // Its success semantics: THIS call resumed the run and terminalised it. ⛔ 「already succeeded」
  // is NOT exit 0 — a terminal run is never resumed, and a green reading there would make the
  // entry untestable (the arm that must be able to fail would always pass).
  if (resumeRun !== null) {
    const root = executionRoot(flags);
    let resumed: Awaited<ReturnType<typeof resumeReportRun>>;
    const resumeAdapters = analyzerAdaptersFromEnv();
    try {
      resumed = await resumeReportRun({
        root,
        runId: resumeRun,
        budget: budgetParsed.budget,
        ...(refreshParsed.value !== null ? { refreshIntervalMinutes: refreshParsed.value } : {}),
        ...(resumeAdapters ? { analyzerAdapters: resumeAdapters } : {}),
        ...(answerProtocol === null ? {} : { answerProtocol }),
      });
    } catch (e) {
      return { runId: resumeRun, phase: "failed", reportId: null, error: `report run --resume: ${(e as Error).message}`, cancelled: false, stdout: "", exitCode: 1 };
    }
    const status = buildRunStatus(root, resumeRun);
    const phase = resumed.result.run?.phase ?? "unknown";
    const stdout = wantJson
      ? JSON.stringify({ command: "report run", schema: "quay-report-run-resume/v1", runId: resumeRun, outcome: resumed.outcome, resumed: resumed.outcome === "resumed", status }, null, 2) + "\n"
      : `report run --resume ${resumeRun}: ${phase} (${resumed.outcome})${resumed.result.error ? ` — ${resumed.result.error}` : ""}\n`;
    const exitCode =
      resumed.outcome === "absent" || resumed.outcome === "unreadable" ? 3
        : resumed.outcome !== "resumed" ? 1
          : phase === "succeeded" ? 0
            : phase === "cancelled" ? 3
              : 1;
    return { runId: resumeRun, phase, reportId: resumed.result.report?.reportId ?? null, error: resumed.result.error, cancelled: resumed.result.cancelled, stdout, exitCode };
  }
  if (executeRun) {
    const root = executionRoot(flags);
    const result = await executeDetachedRun(root, executeRun, budgetParsed.budget, answerProtocol);
    const status = buildRunStatus(root, executeRun);
    const stdout = wantJson ? JSON.stringify({ command: "report run", executed: true, status }, null, 2) + "\n" : `report run ${executeRun}: ${result.run?.phase ?? "unknown"}\n`;
    return {
      runId: executeRun,
      phase: result.run?.phase ?? "unknown",
      reportId: result.report?.reportId ?? null,
      error: result.error,
      cancelled: result.cancelled,
      stdout,
      exitCode: result.run?.phase === "succeeded" ? 0 : result.run?.phase === "cancelled" ? 3 : 1,
    };
  }

  const detach = flags.detach === true;
  // ── THE ANALYZER KIND FLAG (`report run --kind <analysis-kind>`) ──────────────────────────
  // ⛔ An unreadable value is NOT defaulted to claims: 「问错了 kind」 and 「按 claims 跑」 must never
  // be the same outcome.
  const kindFlag = str(flags, "kind");
  const handoffFlag = str(flags, "domain-handoff");
  let handoff: ReturnType<typeof loadDomainHandoffFile> | null = null;
  if (handoffFlag !== null) {
    try {
      handoff = loadDomainHandoffFile(handoffFlag);
    } catch (e) {
      return { runId: "", phase: "failed", reportId: null, error: `report run: ${(e as Error).message}`, cancelled: false, stdout: "", exitCode: 1 };
    }
  }
  let adaptersFromEnv: AnalyzerAdapterRegistry | undefined;
  try {
    adaptersFromEnv = analyzerAdaptersFromEnv();
  } catch (e) {
    return { runId: "", phase: "failed", reportId: null, error: `report run: ${(e as Error).message}`, cancelled: false, stdout: "", exitCode: 1 };
  }
  const rootArg = typeof flags.root === "string" ? flags.root : undefined;
  const explicitNamespace = {
    ...(str(flags, "model") ? { servedModel: str(flags, "model")! } : {}),
    ...(str(flags, "prompt-schema") ? { promptSchema: str(flags, "prompt-schema")! } : {}),
    ...(str(flags, "extraction-contract") ? { extractionContract: str(flags, "extraction-contract")! } : {}),
    ...(str(flags, "canonicalization-version") ? { canonicalizationVersion: str(flags, "canonicalization-version")! } : {}),
  };
  let prepared: Awaited<ReturnType<typeof prepareReportRun>> | null = null;
  let resolution: NamespaceResolution | null = null;
  let failure: string | null = null;
  await withProvider(
    async (client, cfg, provider) => {
      const root = cfg.workspaceRoot;
      if (!root) {
        failure = "report run: the resolved workspace has no root path";
        return;
      }
      // The served model is the workspace's ONE canonical declaration unless the caller names one
      // explicitly (task gap-semantic-report-namespace-alignment). A declared-but-invalid value is
      // a named failure, never defaulted past.
      const canonical = readCanonicalServedModel(root);
      if (canonical.error !== null && explicitNamespace.servedModel === undefined) {
        failure = `report run: ${canonical.error}`;
        return;
      }
      const namespaceRequested = explicitNamespace.servedModel === undefined && canonical.source === "declared"
        ? { ...explicitNamespace, servedModel: canonical.servedModel }
        : explicitNamespace;
      resolution = resolveExtractionNamespace(root, namespaceRequested);
      if (resolution.state === "ambiguous" || resolution.state === "unreadable") {
        failure = `report run: ${resolution.reason ?? resolution.state}`;
        return;
      }
      const snapshot = await readTaskSnapshot(client);
      try {
        prepared = prepareReportRun({
        root,
        tasks: snapshot.tasks,
        malformed: snapshot.malformed,
        provider: provider?.id ?? null,
        namespace: resolution.namespace,
        execution: detach ? "detached" : "inline",
        // The synthesis plan is FROZEN into the manifest: the detached child re-reads it from there,
        // so a run launched with `--detach` executes what the caller asked for, not a default.
        synthesis: synthesisParsed.synthesis,
        // WHICH ANALYZER (GOAL-932 / AC-1103). An omitted kind is the legacy claims analyzer; a kind
        // this process has no executable adapter for is refused BY NAME (below), never downgraded.
        ...(kindFlag !== null ? { analyzerKind: kindFlag } : {}),
        ...(kindFlag !== null && adaptersFromEnv ? { analyzerAdapters: adaptersFromEnv } : {}),
        // ── THE APPROVED ARTIFACT (GOAL-932 / AC-1104) ─────────────────────────────────────
        // A domain generator is bound to this run's approved snapshot; the runtime resolves it from
        // the artifact carried here (`source-required` when a domain run names none). ⛔ The claims
        // analyzer never receives one (`handoff-kind-mismatch`), so this flag cannot silently change
        // what a default run reads.
        ...(handoff !== null ? { domainHandoff: handoff } : {}),
        // ── WHICH ANSWER CONTRACT THE PLAN IS BUILT UNDER ─────────────────────────────────────
        // Recorded on the manifest, which is what every execution reads back. ⛔ Not defaulted here:
        // an absent flag must leave the field absent so a default run's carrier is unchanged.
        ...(answerProtocol === null ? {} : { answerProtocol }),
        });
      } catch (e) {
        // A NAMED analyzer refusal at prepare time: no run is minted, so nothing downstream can read
        // it as 「queued」. The code travels in the message (the CLI's one-line failure surface).
        failure = `report run: ${(e as Error).message}`;
      }
    },
    { providerId: flags.provider, root: rootArg },
  );
  if (!prepared) {
    return { runId: "", phase: "failed", reportId: null, error: failure ?? "report run: could not prepare the run", cancelled: false, stdout: "", exitCode: 1 };
  }
  const ready = prepared as { run: any; snapshot: FrozenSnapshot; runId: string };

  if (detach) {
    const root = resolvedRoot(flags);
    const logFile = path.join(root, REPORT_LAYOUT.runsDir, ready.runId, "execute.log");
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    const fd = fs.openSync(logFile, "a");
    const bin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "bin", "quay.ts");
    const argv = [
      "--no-warnings",
      "--experimental-strip-types",
      bin,
      "report",
      "run",
      "--execute-run",
      ready.runId,
      "--root",
      root,
      "--json",
    ];
    for (const [key, field] of [
      ["context-tokens", "contextTokens"],
      ["output-reserve-tokens", "outputReserveTokens"],
      ["call-overhead-tokens", "callOverheadTokens"],
      ["unit-overhead-tokens", "unitOverheadTokens"],
    ] as Array<[string, keyof PlannerBudget]>) {
      if (typeof budgetParsed.budget[field] === "number") argv.push(`--${key}`, String(budgetParsed.budget[field]));
    }
    // The child is handed the SAME contract the parent just recorded, so the flag is a statement of
    // what was accepted (and not a second decision): the manifest stays authoritative either way.
    if (answerProtocol !== null) argv.push("--answer-protocol", answerProtocol);
    const child = spawn(process.execPath, argv, { detached: true, stdio: ["ignore", fd, fd], cwd: root });
    child.unref();
    fs.closeSync(fd);
    const status = buildRunStatus(root, ready.runId);
    const stdout = wantJson
      ? JSON.stringify({ command: "report run", schema: "quay-report-run-start/v1", runId: ready.runId, snapshotId: ready.snapshot.snapshotId, execution: "detached", log: path.relative(root, logFile), status }, null, 2) + "\n"
      : `report run ${ready.runId}: queued (detached); snapshot ${ready.snapshot.snapshotId}\n  log: ${logFile}\n`;
    return { runId: ready.runId, phase: "queued", reportId: null, error: null, cancelled: false, stdout, exitCode: 0 };
  }

  const root = resolvedRoot(flags);
  let result: ExecuteRunResult;
  try {
    result = await executeReportRun({
      root,
      runId: ready.runId,
      budget: budgetParsed.budget,
      ...(adaptersFromEnv ? { analyzerAdapters: adaptersFromEnv } : {}),
      // The caller's expectation, CHECKED against the accepted run (⛔ never an override).
      ...(answerProtocol === null ? {} : { answerProtocol }),
    });
  } catch (e) {
    return { runId: ready.runId, phase: "failed", reportId: null, error: `report run: ${(e as Error).message}`, cancelled: false, stdout: "", exitCode: 1 };
  }
  const status = buildRunStatus(root, ready.runId);
  const stdout = wantJson
    ? JSON.stringify({ command: "report run", schema: "quay-report-run-result/v1", runId: ready.runId, snapshotId: ready.snapshot.snapshotId, execution: "inline", status }, null, 2) + "\n"
    : `report run ${ready.runId}: ${result.run?.phase ?? "unknown"}\n` +
      (result.report ? `  report ${result.report.reportId} — ${result.report.coverage.sections} section(s), ${result.report.claims.length} claim(s)\n` : "") +
      (result.error ? `  error: ${result.error}\n` : "");
  return {
    runId: ready.runId,
    phase: result.run?.phase ?? "unknown",
    reportId: result.report?.reportId ?? null,
    error: result.error,
    cancelled: result.cancelled,
    stdout,
    exitCode: result.run?.phase === "succeeded" ? 0 : result.run?.phase === "cancelled" ? 3 : 1,
  };
}

// ── status / cancel / show / latest / validate ──────────────────────────────────────────────

export function reportStatusDocument(root: string, runId: string | null): RunStatusDocument | null {
  const id = runId ?? latestRunId(root);
  return id ? buildRunStatus(root, id) : null;
}

export function reportStatusList(root: string): { command: "report status"; runs: string[] } {
  return { command: "report status", runs: listRunIds(root) };
}

// ── preview (task gap-quay-partial-report-during-warmup) ─────────────────────────────────────
// `quay report preview` — a PROVISIONAL preview of a warmup run's frozen snapshot. Three readings,
// never folded: a build (`--warmup-run` / `--workspace` / the newest run), a list (`--list`) and a
// stored revision (`--show` / `--revision`). The build is the only one that WRITES (an immutable
// revision under `.quay/reports/previews/`); ⛔ none of them can move `latest.json` — the formal
// report's write phase is the only writer of that pointer.
export interface ReportPreviewOutcome {
  command: "report preview";
  document: unknown;
  stdout: string;
  error: string | null;
  exitCode: number;
}

async function liveTasksForPreview(root: string, providerId: string | undefined): Promise<{ tasks: Awaited<ReturnType<typeof readTaskSnapshot>>["tasks"] | null; reason: string | null }> {
  let tasks: Awaited<ReturnType<typeof readTaskSnapshot>>["tasks"] | null = null;
  let failure: string | null = null;
  await withProvider(
    async (client) => {
      tasks = (await readTaskSnapshot(client)).tasks;
    },
    { providerId, root },
  ).catch((err) => {
    failure = (err as Error)?.message ?? String(err);
  });
  return { tasks, reason: failure };
}

export async function runReportPreview(flags: Record<string, any>): Promise<ReportPreviewOutcome> {
  const root = resolvedRoot(flags);
  const wantJson = flags.json === true || flags.format === "json";
  const warmupRunFlag = str(flags, "warmup-run") ?? str(flags, "warmupRun");
  const revisionFlag = str(flags, "revision");
  const providerId = str(flags, "provider") ?? undefined;

  if (flags.list === true) {
    const doc = listPreviewRuns(root);
    return { command: "report preview", document: doc, stdout: JSON.stringify(doc, null, 2) + "\n", error: null, exitCode: 0 };
  }

  if (revisionFlag !== null || flags.show === true) {
    const doc = showReportPreview(root, { revisionId: revisionFlag, warmupRunId: warmupRunFlag });
    const live = doc.preview ? await liveTasksForPreview(root, providerId) : { tasks: null, reason: null };
    const staled = doc.preview ? previewStaleness(doc.preview, live.tasks) : null;
    const out = { ...doc, staleness: staled, storeRead: live.reason ? { evaluated: false, reason: live.reason } : { evaluated: true, reason: null } };
    if (wantJson) return { command: "report preview", document: out, stdout: JSON.stringify(out, null, 2) + "\n", error: null, exitCode: doc.evaluated ? 0 : doc.state === "unreadable" ? 1 : 3 };
    if (!doc.preview) return { command: "report preview", document: out, stdout: "", error: `${doc.state}: ${doc.reason ?? ""}`, exitCode: doc.state === "unreadable" ? 1 : 3 };
    const p = doc.preview;
    const text =
      `preview ${p.revisionId} (warmup ${p.warmupRunId}, state ${p.state}, ${p.provisional ? "provisional" : "formal"})\n` +
      `  coverage ${p.coverage.covered}/${p.coverage.eligible} = ${(p.coverage.ratio * 100).toFixed(1)}% · complete=${p.complete}\n` +
      `  omissions: pending=${p.coverage.pending} deferred=${p.coverage.deferred} failed=${p.coverage.failed} tombstoned=${p.coverage.tombstoned} dangling=${p.coverage.dangling}\n` +
      `  citations ${p.citations.valid}/${p.citations.checked} valid · staleness ${staled?.state ?? "unknown"}\n` +
      `  formal latest: ${doc.latest.state === "absent" ? "(none)" : doc.latest.runId} (a preview never moves it)\n`;
    return { command: "report preview", document: out, stdout: text, error: null, exitCode: 0 };
  }

  // Which warmup run? explicit › --workspace resolution › the newest run in this workspace.
  let effectiveRoot = root;
  let warmupRunId = warmupRunFlag;
  const workspaceFlag = str(flags, "workspace");
  if (warmupRunId === null && workspaceFlag !== null) {
    const resolution = resolvePreviewWorkspace(root, workspaceFlag);
    if (!resolution.ok) {
      const doc = { command: "report preview", schema: "quay-report-preview-result/v1", evaluated: false, state: "absent", warmupRunId: null, workspace: workspaceFlag, reason: resolution.reason };
      return { command: "report preview", document: doc, stdout: wantJson ? JSON.stringify(doc, null, 2) + "\n" : "", error: resolution.reason, exitCode: 3 };
    }
    if (resolution.root) effectiveRoot = resolution.root;
    warmupRunId = resolution.warmupRunId;
  }
  if (warmupRunId === null) {
    const runs = listWarmupRunIds(effectiveRoot).slice().sort();
    warmupRunId = runs.length > 0 ? runs[runs.length - 1] : null;
  }
  if (warmupRunId === null) {
    const doc = { command: "report preview", schema: "quay-report-preview-result/v1", evaluated: false, state: "absent", warmupRunId: null, reason: `no semantic warmup run exists under ${effectiveRoot} — start one with \`quay semantic warmup start\`` };
    return { command: "report preview", document: doc, stdout: wantJson ? JSON.stringify(doc, null, 2) + "\n" : "", error: wantJson ? null : (doc.reason as string), exitCode: 3 };
  }

  const result = buildReportPreview({ root: effectiveRoot, warmupRunId, write: flags["no-write"] !== true });
  const live = result.preview ? await liveTasksForPreview(effectiveRoot, providerId) : { tasks: null, reason: null };
  const staled = result.preview ? previewStaleness(result.preview, live.tasks) : null;
  const out = { ...result, staleness: staled, storeRead: live.reason ? { evaluated: false, reason: live.reason } : { evaluated: true, reason: null } };
  const exitCode = result.evaluated ? 0 : result.state === "absent" ? 3 : 1;
  if (wantJson) return { command: "report preview", document: out, stdout: JSON.stringify(out, null, 2) + "\n", error: result.evaluated ? null : result.reason, exitCode };
  if (!result.preview) {
    return { command: "report preview", document: out, stdout: "", error: result.reason, exitCode };
  }
  const p = result.preview;
  const text =
    `preview ${p.revisionId}${result.written ? " (new revision)" : " (unchanged revision)"}\n` +
    `  warmup ${p.warmupRunId} · state ${p.state} · provisional=${p.provisional} complete=${p.complete}\n` +
    `  coverage ${p.coverage.covered}/${p.coverage.eligible} = ${(p.coverage.ratio * 100).toFixed(1)}%\n` +
    `  omissions: pending=${p.coverage.pending} deferred=${p.coverage.deferred} failed=${p.coverage.failed} tombstoned=${p.coverage.tombstoned} dangling=${p.coverage.dangling}\n` +
    `  items=${p.items.length} citations=${p.citations.valid}/${p.citations.checked} valid · staleness ${staled?.state ?? "unknown"}\n` +
    `  formal latest: ${result.latest.state === "absent" ? "(none)" : result.latest.runId} (a preview never moves it)\n`;
  return { command: "report preview", document: out, stdout: text, error: null, exitCode };
}

// ── THE PUBLIC QUERY / EVIDENCE SURFACE (GOAL-932 / AC-1107) ───────────────────────────────
//
// `report query` and `report evidence` are READ commands over ONE published domain report. The
// work — selection, paging, cursor identity, frozen-span verification — lives in
// `semantic/domain-history/query.ts`; the join that binds a report to the frozen input it cites
// lives in `report-readings.ts#readBoundDomainReport`. This file owns ONLY what a CLI verb owns:
// flag parsing, the kind selector, exit codes and rendering.
//
// ── THE KIND SELECTOR IS CHECKED FIRST, AND NAMED (Plan 1) ──────────────────────────────────
// Three DIFFERENT refusals, never one:
//   · `--kind` omitted              → usage (exit 2): the surface has no default to fall back to.
//   · `--kind <not an analysis kind>` → refusal (exit 1): 「问错了 kind」.
//   · `--kind report-claims`        → refusal (exit 1): a REAL kind that publishes no domain
//                                     collections, so there is nothing to query (⛔ not silently
//                                     re-routed to domain-history, ⛔ not an empty page).
// All three are decided BEFORE the workspace root is resolved and before any artifact is read.

type KindSelector = { ok: true; kind: string } | { ok: false; exitCode: number; code: string; reason: string };

function domainKindSelector(flags: Record<string, any>, command: string): KindSelector {
  const raw = str(flags, "kind");
  if (raw === null) {
    return { ok: false, exitCode: 2, code: "kind-required", reason: `${command} reads ONE analysis kind; pass --kind ${DOMAIN_HISTORY_KIND} (the default claims report carries no domain collections)` };
  }
  if (!(ANALYSIS_KINDS as readonly string[]).includes(raw)) {
    return { ok: false, exitCode: 1, code: "unknown-kind", reason: `${JSON.stringify(raw)} is not an analysis kind — this surface accepts ${JSON.stringify(ANALYSIS_KINDS)}` };
  }
  if (raw !== DOMAIN_HISTORY_KIND) {
    return { ok: false, exitCode: 1, code: "query-unsupported-kind", reason: `analysis kind ${JSON.stringify(raw)} publishes no domain collections, so it exposes no query/evidence surface; only ${JSON.stringify(DOMAIN_HISTORY_KIND)} does` };
  }
  return { ok: true, kind: raw };
}

type FilterParse = { ok: true; filters: Record<string, string> } | { ok: false; reason: string };

function filtersFromFlags(raw: unknown): FilterParse {
  if (raw === undefined || raw === null) return { ok: true, filters: {} };
  const list = Array.isArray(raw) ? raw : [raw];
  const filters: Record<string, string> = {};
  for (const entry of list) {
    if (typeof entry !== "string") return { ok: false, reason: `--filter must be key=value (got ${JSON.stringify(entry)})` };
    const at = entry.indexOf("=");
    if (at <= 0) return { ok: false, reason: `--filter must be key=value (got ${JSON.stringify(entry)})` };
    const key = entry.slice(0, at);
    const value = entry.slice(at + 1);
    if (Object.prototype.hasOwnProperty.call(filters, key) && filters[key] !== value) {
      return { ok: false, reason: `--filter ${key} was given twice with different values — one selection needs one value per key` };
    }
    filters[key] = value;
  }
  return { ok: true, filters };
}

/** The frozen-input fault a binding state implies. `null` ⇔ the binding is usable OR the frozen
 *  artifact is simply not there (`absent`), which is `not-evaluated`, not a contradiction. */
function frozenFaultOf(bound: BoundDomainReportDocument): FrozenFault | null {
  if (bound.binding.state === "bound" || bound.binding.state === "absent") return null;
  const code = bound.binding.state === "mismatch"
    ? "frozen-source-mismatch"
    : bound.binding.state === "unreadable"
      ? "corrupt-frozen-bytes"
      : "frozen-source-unverifiable";
  return { code, state: "refused", reason: bound.binding.reason ?? `the frozen source of run ${bound.runId} is ${bound.binding.state}` };
}

/** The binding block a query/evidence document carries beside its own reading: a reader can always
 *  tell 「this page was served against the frozen input」 from 「it was served without one」. */
function bindingBlock(bound: BoundDomainReportDocument): Record<string, unknown> {
  return {
    runId: bound.runId || null,
    state: bound.binding.state,
    snapshotId: bound.binding.snapshotId,
    reportSourceHash: bound.binding.reportSourceHash,
    recomputedInputHash: bound.binding.recomputedInputHash,
    factsFolded: bound.binding.factsFolded,
    reason: bound.binding.reason,
  };
}

export interface ReportReadOutcome {
  command: string;
  document: unknown;
  stdout: string;
  error: string | null;
  exitCode: number;
}

const QUERY_REFUSAL_EXIT: Record<string, number> = { "page-size-invalid": 2 };

function queryRefusalOutcome(refusal: QueryRefusal, extras: Record<string, unknown>): ReportReadOutcome {
  const document = { command: "report query", evaluated: false, refusal: refusal.code, reason: refusal.reason, supported: refusal.supported, ...extras };
  return { command: "report query", document, stdout: "", error: `${refusal.code}: ${refusal.reason}`, exitCode: QUERY_REFUSAL_EXIT[refusal.code] ?? 1 };
}

/** `quay report query --kind domain-history --query <kind> [...]` — one page (or `--all`). */
export function reportQueryCommand(flags: Record<string, any>): ReportReadOutcome {
  const selector = domainKindSelector(flags, "report query");
  if (!selector.ok) {
    const failed = selector as { ok: false; exitCode: number; code: string; reason: string };
    const document = { command: "report query", evaluated: false, refusal: failed.code, kind: str(flags, "kind"), reason: failed.reason };
    return { command: "report query", document, stdout: "", error: `${failed.code}: ${failed.reason}`, exitCode: failed.exitCode };
  }
  const queryKind = str(flags, "query");
  if (queryKind === null) {
    const document = { command: "report query", evaluated: false, refusal: "unknown-query-kind", kind: selector.kind, reason: `--query is required; this surface queries ${JSON.stringify(QUERY_KINDS)}`, supported: QUERY_KINDS };
    return { command: "report query", document, stdout: "", error: `--query is required (${QUERY_KINDS.join("|")})`, exitCode: 2 };
  }
  const parsedFilters = filtersFromFlags(flags.filter);
  if (!parsedFilters.ok) {
    const failed = parsedFilters as { ok: false; reason: string };
    const document = { command: "report query", evaluated: false, refusal: "filter-value-invalid", reason: failed.reason };
    return { command: "report query", document, stdout: "", error: failed.reason, exitCode: 2 };
  }
  const normalized = normalizeQuery({
    kind: queryKind,
    filters: parsedFilters.filters,
    order: str(flags, "order"),
    pageSize: flags["page-size"] === undefined ? undefined : Number(flags["page-size"]),
  });
  if (!normalized.ok) {
    // Cast: this repo's tsconfig is `strict:false`, where a boolean discriminant does not narrow.
    return queryRefusalOutcome(normalized as QueryRefusal, { kind: selector.kind });
  }
  const query = normalized.query;
  const root = resolvedRoot(flags);
  const bound = readBoundDomainReport(root, { runId: str(flags, "run"), kind: selector.kind });
  if (bound.report === null) {
    const document = {
      command: "report query",
      kind: selector.kind,
      state: bound.state,
      evaluated: false,
      runId: bound.runId || null,
      reason: bound.reason,
      binding: bindingBlock(bound),
    };
    return { command: "report query", document, stdout: "", error: bound.reason, exitCode: bound.state === "absent" ? 3 : 1 };
  }
  const frozen = bound.frozen;
  const all = flags.all === true;
  if (all) {
    const enumerated = enumerateDomainQuery({ report: bound.report, query, frozen });
    if (!enumerated.ok) return queryRefusalOutcome(enumerated as QueryRefusal, { kind: selector.kind, runId: bound.runId });
    const last = enumerated.pages[enumerated.pages.length - 1];
    const document = {
      command: "report query",
      all: true,
      kind: query.kind,
      state: last.state,
      evaluated: last.evaluated,
      pages: enumerated.pages.length,
      total: last.total,
      returned: enumerated.items.length,
      totalBasis: last.totalBasis,
      querySnapshot: last.querySnapshot,
      report: last.report,
      coverage: last.coverage,
      binding: bindingBlock(bound),
      items: enumerated.items,
    };
    const text = `query ${query.kind}: ${enumerated.items.length}/${String(last.total)} item(s) over ${enumerated.pages.length} page(s) (${last.state})\n` + renderClaimBoundaryLines(enumerated.items);
    return { command: "report query", document, stdout: text, error: null, exitCode: last.evaluated ? 0 : 3 };
  }
  const result = runDomainQuery({ report: bound.report, query, cursor: str(flags, "cursor"), frozen });
  if (!result.ok) return queryRefusalOutcome(result as QueryRefusal, { kind: selector.kind, runId: bound.runId });
  const page: DomainQueryPage = result.page;
  const document = { ...page, binding: bindingBlock(bound) };
  const text =
    `query ${page.kind}: ${page.returned} of ${String(page.total)} selected item(s) from offset ${page.offset} (state ${page.state}, basis ${page.totalBasis})\n` +
    (page.coverage.reason ? `  coverage: ${page.coverage.reason}\n` : "") +
    renderClaimBoundaryLines(page.items) +
    (page.hasMore ? `  next cursor: ${page.cursor.next}\n` : "  last page\n");
  return { command: "report query", document, stdout: text, error: null, exitCode: page.evaluated ? 0 : 3 };
}

/** `quay report evidence --kind domain-history --evidence <id>` — the frozen raw span read. */
export function reportEvidenceCommand(flags: Record<string, any>): ReportReadOutcome {
  const selector = domainKindSelector(flags, "report evidence");
  if (!selector.ok) {
    const failed = selector as { ok: false; exitCode: number; code: string; reason: string };
    const document = { command: "report evidence", evaluated: false, refusal: failed.code, kind: str(flags, "kind"), reason: failed.reason };
    return { command: "report evidence", document, stdout: "", error: `${failed.code}: ${failed.reason}`, exitCode: failed.exitCode };
  }
  const evidenceId = str(flags, "evidence");
  if (evidenceId === null) {
    const document = { command: "report evidence", evaluated: false, refusal: "evidence-required", reason: "--evidence <id> is required (the ids are listed by `report query --query evidence`)", kind: selector.kind };
    return { command: "report evidence", document, stdout: "", error: "--evidence <id> is required", exitCode: 2 };
  }
  const root = resolvedRoot(flags);
  const bound = readBoundDomainReport(root, { runId: str(flags, "run"), kind: selector.kind });
  if (bound.report === null) {
    const document = { command: "report evidence", kind: selector.kind, state: bound.state, evaluated: false, evidenceId, runId: bound.runId || null, reason: bound.reason, binding: bindingBlock(bound) };
    return { command: "report evidence", document, stdout: "", error: bound.reason, exitCode: bound.state === "absent" ? 3 : 1 };
  }
  const read = readDomainEvidence({ report: bound.report, evidenceId, frozen: bound.frozen, frozenFault: frozenFaultOf(bound) });
  const document = { ...read, binding: bindingBlock(bound) };
  const text =
    read.state === "verified"
      ? `evidence ${evidenceId}: verified against frozen ${read.frozen ? read.frozen.ref : "?"} (${read.frozen ? read.frozen.bytes : 0} byte(s), snapshot ${read.frozen ? read.frozen.snapshotId : "?"})\n` +
        read.spans.map((span) => `  span [${span.start}, ${span.end}) ${span.verified ? "verified" : "UNVERIFIED"}${span.raw !== null ? `\n    raw: ${JSON.stringify(span.raw)}` : ""}\n`).join("")
      : `${read.state}: ${read.code ?? ""}${read.code ? " — " : ""}${read.reason ?? ""}\n`;
  return { command: "report evidence", document, stdout: text, error: read.state === "verified" ? null : read.reason, exitCode: read.state === "verified" ? 0 : read.state === "not-evaluated" ? 3 : 1 };
}

export async function handleReport({ sub, flags }: CliCtx) {
  const wantJson = flags.json === true || flags.format === "json";
  const runFlag = str(flags, "run");

  // `quay report capabilities [--kind <k>] [--json]` — the ZERO-MODEL capability probe
  // (GOAL-932 / AC-1101). It resolves NO provider, reads NO store, initialises NO run and writes
  // NOTHING: the document is built from the shipping analyzer/fact-source registries, so
  // 「合同已定义」, 「已实现」 and 「尚未接入」 can never be conflated by this surface. A kind the
  // caller names is ADDRESSED, not filtered (a probe that hid the other kinds could not answer
  // 「这个 kind 可用吗」); an unknown or unregistered kind is a NAMED refusal with a nonzero exit.
  if (sub === "capabilities") {
    const result = buildCapabilitiesDocument({ kind: str(flags, "kind") });
    if (!result.ok) {
      // Cast: this repo's tsconfig is `strict:false` (`strictNullChecks:false`), where a boolean
      // discriminant does not narrow a union; the runtime check is the ordinary one.
      const refusalResult = result as CapabilityRefusal;
      const refusal = {
        command: "report capabilities",
        schema: DOMAIN_HISTORY_CAPABILITIES_SCHEMA,
        evaluated: false,
        refusal: refusalResult.code,
        kind: refusalResult.kind,
        supportedKinds: refusalResult.supportedKinds,
        reason: refusalResult.reason,
      };
      if (wantJson) writeJson(refusal);
      else process.stderr.write(`report capabilities: ${refusalResult.code}: ${refusalResult.reason}\n`);
      process.exitCode = 1;
      return;
    }
    const document = (result as { ok: true; document: CapabilityDocument }).document;
    // `--surface` prints the PUBLIC QUERY SURFACE declaration (AC-1107). It is derived from the
    // SAME shipping registries this probe just read, so a kind that cannot be queried cannot be
    // advertised as queryable — and it is a SEPARATE document because `CapabilityDocument` is a
    // closed-key schema that a query feature must not be able to widen.
    if (flags.surface === true) {
      const surface = describeQuerySurfaceReading({ analyzers: undefined });
      if (wantJson) writeJson(surface);
      else process.stdout.write(renderQuerySurfaceText(surface));
      process.exitCode = 0;
      return;
    }
    if (wantJson) writeJson(document);
    else process.stdout.write(renderCapabilitiesText(document) + renderQuerySurfaceText(describeQuerySurfaceReading()));
    process.exitCode = 0;
    return;
  }

  if (sub === "plan") {
    // ── THE KIND FLAG ON `plan` (leg 4) ──────────────────────────────────────────────────────
    // An omitted `--kind` is the legacy zero-model claims plan (unchanged). A NAMED kind this
    // process has no planner for is a NAMED refusal — ⛔ never silently the claims plan, because
    // 「问错了 kind」 and 「按 claims 规划」 would otherwise be the same document.
    const planKind = str(flags, "kind");
    if (planKind !== null && planKind !== LEGACY_CLAIMS_KIND && planKind !== DOMAIN_HISTORY_KIND) {
      emitRunResult({
        document: null,
        stdout: "",
        reason: `report plan: no plan surface is registered for analysis kind ${JSON.stringify(planKind)}`,
        exitCode: 2,
      });
      return;
    }
    if (planKind === DOMAIN_HISTORY_KIND) {
      emitRunResult(await runDomainReportPlan(flags));
      return;
    }
    emitRunResult(await runReportPlan(flags));
    return;
  }

  if (sub === "run") {
    emitRunResult(await runReportCommand(flags), { errors: ["error"] });
    return;
  }

  if (sub === "preview") {
    emitRunResult(await runReportPreview(flags), { errors: ["error"] });
    return;
  }

  if (sub === "status") {
    const root = resolvedRoot(flags);
    const doc = reportStatusDocument(root, runFlag);
    if (!doc) {
      const list = reportStatusList(root);
      if (wantJson) writeJson({ ...list, runId: null, evaluated: false, reason: "no report run exists in this workspace", runs: list.runs });
      else process.stdout.write("no report run exists in this workspace\n");
      process.exitCode = 3;
      return;
    }
    if (wantJson) writeJson(doc);
    else {
      process.stdout.write(`run ${doc.runId}: ${doc.phase}${doc.error ? ` (${doc.error})` : ""}\n`);
      process.stdout.write(`  snapshot ${doc.snapshotId}\n  report ${doc.reportId ?? "(none)"}\n  tokens: actual=${doc.usage.actual ?? "unavailable"} estimated=${doc.usage.estimated ?? "none"}\n`);
      if (doc.analyzer) {
        // WHICH ANALYZER (GOAL-932 / AC-1103): a status reader must not have to infer it from files.
        const seam = doc.analyzer;
        process.stdout.write(
          `  analyzer: ${seam.kind} (${seam.schema}, ${seam.implementation}, transport=${seam.transport.mode})${seam.plan ? ` plan=${seam.plan.fingerprint.slice(0, 12)}… shards=${seam.plan.shards.length}` : ""}${seam.shards ? ` replayed=${seam.shards.replayed} reused=${seam.shards.reused}` : ""}${seam.latest ? ` latest=${seam.latest.moved ? "moved" : `not moved (${seam.latest.reasons.join("; ")})`}` : ""}${seam.refusal ? ` refusal=${seam.refusal.code}` : ""} artifact=${doc.analyzerArtifact}\n`,
        );
      }
      // The execution/recovery ledger is its own line: a phase that only STARTED is not printed as
      // finished, and a resumed run is visible as resumed (⛔ never folded into `phase`).
      process.stdout.write(
        `  execution: attempts=${doc.executionAttempts} pid=${doc.executorPid ?? "(none)"} recovery=${doc.recovery ? `${doc.recovery.state} from ${doc.recovery.resumedFromPhase} attempt ${doc.recovery.attempts}` : "(none)"}\n`,
      );
      const pending = doc.pendingPhases.map((p) => `${p.phase}#${p.attempt}`).join(", ") || "(none)";
      const completed = doc.completedPhases.map((p) => `${p.phase}#${p.attempt}`).join(", ") || "(none)";
      process.stdout.write(`  phases: started-not-completed=${pending} · completed=${completed}\n`);
      if (doc.reportReady) process.stdout.write("  report ready: run `quay report show --run " + doc.runId + "`\n");
    }
    process.exitCode = 0;
    return;
  }

  if (sub === "cancel") {
    const root = resolvedRoot(flags);
    const id = runFlag ?? latestRunId(root);
    if (!id) {
      if (wantJson) writeJson({ command: "report cancel", runId: null, evaluated: false, reason: "no report run exists in this workspace" });
      else process.stdout.write("no report run exists in this workspace\n");
      process.exitCode = 3;
      return;
    }
    const run = readRun(root, id);
    if (run.state !== "ok" || !run.run) {
      const reason = `run ${id} is ${run.state}: ${run.reason ?? ""}`;
      if (wantJson) writeJson({ command: "report cancel", runId: id, evaluated: false, reason });
      else process.stderr.write(reason + "\n");
      process.exitCode = 1;
      return;
    }
    const result = requestCancel(root, id, str(flags, "reason") ?? "cancelled by `quay report cancel`");
    const cancel = readCancel(root, id);
    const doc = {
      command: "report cancel",
      schema: "quay-report-cancel-result/v1",
      runId: id,
      phase: run.run.phase,
      written: result.written,
      alreadyRequestedAt: result.written ? null : result.record.requestedAt,
      cancel: cancel.record,
      terminal: ["succeeded", "failed", "cancelled"].includes(run.run.phase),
      evaluated: true,
    };
    if (wantJson) writeJson(doc);
    else process.stdout.write(`run ${id}: cancel ${result.written ? "requested" : `already requested at ${result.record.requestedAt}`} (phase ${run.run.phase})\n`);
    process.exitCode = 0;
    return;
  }

  if (sub === "show") {
    const root = resolvedRoot(flags);
    // ── `report show --kind <analysis-kind> [--run <id>]` — THE KIND-ISOLATED READER (AC-1103) ──
    // An analyzer artifact is a different document under a different pointer; the CLAIMS reader above
    // stays byte-identical when `--kind` is omitted. The artifact is judged by the analyzer's OWN
    // validator, so a tampered document reads `unreadable`, never 「ok」 with a wrong reportId.
    const showKind = str(flags, "kind");
    if (showKind !== null && showKind !== LEGACY_CLAIMS_KIND) {
      if (showKind !== DOMAIN_HISTORY_KIND) {
        process.stderr.write(`report show: no reader is registered for analysis kind ${JSON.stringify(showKind)}\n`);
        process.exitCode = 1;
        return;
      }
      const pointer = LP.readAnalyzerLatest(root, showKind);
      const id = runFlag ?? (pointer.state === "ok" ? pointer.pointer.runId : null);
      if (id === null) {
        if (wantJson) writeJson({ command: "report show", kind: showKind, state: "absent", evaluated: false, reason: pointer.reason ?? `no ${showKind} analysis has been published` });
        else process.stderr.write(`absent: ${pointer.reason ?? `no ${showKind} analysis has been published`}\n`);
        process.exitCode = 3;
        return;
      }
      const artifact = readAnalyzerArtifact(root, id, validateDomainArtifact);
      const status = buildRunStatus(root, id);
      const doc = {
        command: "report show",
        kind: showKind,
        runId: id,
        artifactSchema: status?.analyzer?.schema ?? null,
        state: artifact.state,
        reportId: artifact.reportId,
        reportHash: artifact.reportHash,
        identity: artifact.state === "ok" ? (artifact.document as { identity?: unknown }).identity ?? null : null,
        pointer: pointer.state === "ok" ? pointer.pointer : null,
        evaluated: artifact.state === "ok",
        reason: artifact.reason,
      };
      if (wantJson) writeJson(doc);
      else if (artifact.state === "ok") {
        process.stdout.write(`${showKind} artifact ${artifact.reportId} (run ${id})\n  reportHash ${artifact.reportHash}\n`);
      } else process.stderr.write(`${artifact.state}: ${artifact.reason ?? ""}\n`);
      process.exitCode = artifact.state === "ok" ? 0 : artifact.state === "unreadable" ? 1 : 3;
      return;
    }
    const doc: ShowDocument = showReport(root, runFlag);
    if (wantJson) writeJson(doc);
    else if (doc.state === "ok" && doc.report) {
      const r = doc.report;
      process.stdout.write(`report ${r.reportId} (run ${r.runId}, snapshot ${r.snapshotId})\n`);
      process.stdout.write(`  tasks=${r.coverage.tasks} sections=${r.coverage.sections} claims=${r.claims.length} hit=${r.coverage.hit} miss=${r.coverage.miss} deferred=${r.coverage.deferred}\n`);
    } else process.stderr.write(`${doc.state}: ${doc.reason ?? ""}\n`);
    process.exitCode = doc.state === "ok" ? 0 : doc.state === "unreadable" ? 1 : 3;
    return;
  }

  // ── `report query` / `report evidence` — THE PUBLIC READ SURFACE (GOAL-932 / AC-1107) ──────
  // Both answer from ONE immutable domain report joined to the frozen input it cites. Neither
  // resolves a provider, reads the task store or generates anything.
  if (sub === "query" || sub === "evidence") {
    const outcome = sub === "query" ? reportQueryCommand(flags) : reportEvidenceCommand(flags);
    if (wantJson) writeJson(outcome.document);
    else if (outcome.stdout !== "") process.stdout.write(outcome.stdout);
    if (outcome.error !== null && !wantJson) process.stderr.write(`${outcome.command}: ${outcome.error}\n`);
    process.exitCode = outcome.exitCode;
    return;
  }

  if (sub === "latest" || sub === "validate") {
    // ── `report validate --kind <analysis-kind>` (leg 3) ─────────────────────────────────────
    // A NAMED kind routes to the KIND'S OWN validator. The legacy branch below (omitted kind, or
    // the claims kind) is byte-for-byte unchanged — that is the compatibility arm.
    // ⛔ It does NOT read the live task store: a domain artifact is judged against the FROZEN input
    //    it was generated from, never against what the worktree says today (freshness of the live
    //    store is a different question with a different reader).
    const validateKind = str(flags, "kind");
    if (sub === "validate" && validateKind !== null && validateKind !== LEGACY_CLAIMS_KIND) {
      const root = resolvedRoot(flags);
      const doc: DomainValidateDocument = validateDomainRun(root, { runId: runFlag, kind: validateKind });
      if (wantJson) writeJson(doc);
      else {
        process.stdout.write(`validate ${doc.kind} ${doc.runId || "(latest)"}: ${doc.evaluated ? "evaluated" : "not-evaluated"}${doc.nonpass ? ` nonpass=${doc.nonpass}` : ""}\n`);
        process.stdout.write(`  artifact=${doc.artifact.state} binding=${doc.binding.state} evidence=${doc.evidence.verified}/${doc.evidence.checked}\n`);
        if (doc.reason) process.stdout.write(`  reason: ${doc.reason}\n`);
      }
      // 0 evaluated · 1 named nonpass · 2 unknown kind (usage) · 3 nothing published to validate.
      process.exitCode = doc.evaluated
        ? 0
        : doc.nonpass === "unknown-kind"
          ? 2
          : doc.state === "absent" || doc.state === "not-ready"
            ? 3
            : 1;
      return;
    }
    let currentTasks: Awaited<ReturnType<typeof readTaskSnapshot>>["tasks"] | null = null;
    let failure: string | null = null;
    const rootArg = typeof flags.root === "string" ? flags.root : undefined;
    await withProvider(
      async (client) => {
        currentTasks = (await readTaskSnapshot(client)).tasks;
      },
      { providerId: flags.provider, root: rootArg },
    ).catch((err) => {
      failure = (err as Error)?.message ?? String(err);
    });
    // A live-store read failure is NOT silently 「current」: the document says `unknown`.
    const root = resolvedRoot(flags);
    if (sub === "latest") {
      const doc: LatestDocument = latestReport(root, currentTasks ?? null);
      if (wantJson) writeJson(failure ? { ...doc, storeRead: { evaluated: false, reason: failure } } : doc);
      else if (doc.state === "ok" && doc.summary) {
        const s = doc.summary;
        process.stdout.write(`latest report ${s.reportId} (run ${s.runId})\n  freshness: ${s.freshness} (changed=${s.changed} added=${s.added} removed=${s.removed})\n  sections=${s.sections} claims=${s.claims}\n`);
      } else process.stderr.write(`${doc.state}: ${doc.reason ?? ""}\n`);
      process.exitCode = doc.state === "ok" ? 0 : 3;
      return;
    }
    const doc: ValidateDocument = validateReport(root, { runId: runFlag, currentTasks: currentTasks ?? null });
    if (wantJson) writeJson(failure ? { ...doc, storeRead: { evaluated: false, reason: failure } } : doc);
    else {
      process.stdout.write(`validate ${doc.runId}: ${doc.evaluated ? "evaluated" : "not-evaluated"} freshness=${doc.freshness.state}\n`);
      process.stdout.write(`  intact=${doc.intact} snapshot=${doc.snapshot.state} citations=${doc.citations.valid}/${doc.citations.checked} versions=${doc.versions.consistent}\n`);
      if (doc.reason) process.stdout.write(`  reason: ${doc.reason}\n`);
    }
    process.exitCode = doc.evaluated ? 0 : doc.state === "ok" ? 1 : 3;
    return;
  }

  process.stderr.write(
    // The bracketed verb group keeps its ORIGINAL members: consumers (and
    // plugin/test/quay-semantic-store-replay.test.mjs) match this exact prefix to prove an unknown
    // sub-verb is named. `capabilities` is documented on its own line below, so adding a verb never
    // rewrites the legacy guarantee.
    "usage: quay report <plan|run|status|cancel|show|latest|validate|query|evidence|preview> [...]\n" +
      "  capabilities [--kind <analysis-kind>] [--json] [--surface]\n" +
      "            zero-model probe of what this quay can do for each analysis kind\n" +
      "            (contract vs implemented); writes nothing, initialises no run\n" +
      "            --surface prints the PUBLIC QUERY SURFACE document instead (which kind is\n" +
      "            queryable, which query kinds/filters/orders it accepts)\n" +
      "  query     --kind domain-history --query <query-kind> [--run <id>] [--filter <key>=<value>]\n" +
      "            [--order source|key] [--page-size N] [--cursor <token>] [--all] [--json]\n" +
      "            ONE page of a typed selection out of ONE immutable domain report (or every\n" +
      "            page with --all). --kind is mandatory: an unknown kind, and a known kind with\n" +
      "            no domain collections (report-claims), are DIFFERENT named refusals.\n" +
      "            query kinds: task|theme|member|relation|development|open-item|fact|evidence\n" +
      "  evidence  --kind domain-history --evidence <id> [--run <id>] [--json]\n" +
      "            the FROZEN raw span(s) an evidence id cites, re-verified against the approved\n" +
      "            snapshot bound to the run (rawHash/excerptHash). A missing/corrupt frozen byte,\n" +
      "            an unsafe locator or a substituted snapshot is a NAMED nonpass (exit 1);\n" +
      "            nothing bound is not-evaluated (exit 3). ⛔ today's worktree is never read.\n" +
      "  preview   [--warmup-run <id>] [--workspace <name|path>] [--list] [--show] [--revision <id>]\n" +
      "            [--no-write] [--root <ws>] [--provider <id>] [--json]\n" +
      "  plan      [--root <ws>] [--provider <id>] [--model <namespace>] [--summary] [--rebuild] [--json]\n" +
      "            [--kind <analysis-kind>] [--out <file>] [--no-facts] [--answer-protocol v4|compact]\n" +
      "            (--kind domain-history: the ZERO-MODEL factful generation plan written as the\n" +
      "            handoff `run` consumes; --no-facts is the explicit task-only mode; --answer-protocol\n" +
      "            decides WHICH answer contract the plan's shard hashes are built under)\n" +
      "  run       [--root <ws>] [--provider <id>] [--model <ns>] [--prompt-schema <id>] [--kind <analysis-kind>]\n" +
      "            [--context-tokens N] [--output-reserve-tokens N] [--detach] [--json]\n" +
      "            [--no-model-synthesis] [--model-timeout-ms N] [--model-max-wall-ms N]\n" +
      "            [--model-concurrency N] [--model-retries N] [--model-max-turns N]\n" +
      "            [--answer-protocol v4|compact]\n" +
      "            [--resume <runId>] [--refresh-interval-minutes N]   (resume a non-terminal run)\n" +
      "  --answer-protocol v4|compact  WHICH ANSWER CONTRACT the run speaks (default v4). Absent keeps\n" +
      "         today's bytes exactly; `compact` moves the prompt, the codec and the recorded identity\n" +
      "         TOGETHER. The PLAN must be built under the same contract as the run it feeds\n" +
      "         (`report plan --answer-protocol compact` => `report run --answer-protocol compact`), and\n" +
      "         an execution that names a contract other than the accepted run's is refused by name\n" +
      "         (answer-protocol-mismatch).\n" +
      "  namespace: --model names the EXTRACTION namespace (the cache key), not the synthesis model.\n" +
      "  --kind names the ANALYSIS kind (default report-claims). A kind this runtime ships no executable\n" +
      "         adapter for is refused by name: it is never downgraded to the claims analyzer.\n" +
      "  --domain-handoff <file> the APPROVED authority-aware artifact this run's corpus is\n" +
      "         ({\"snapshot\": <Q2 artifact>, \"plan\": <the plan the caller accepted>}). A domain generator\n" +
      "         is bound per run to that artifact; `--kind domain-history` without it is refused by name\n" +
      "         (source-required), never answered with an empty domain report.\n" +
      "            Omitted => loop.semantic_warmup.served_model in .quay/config.yml (canonical),\n" +
      "            else the single namespace the extraction cache holds, else 'unassigned'.\n" +
      "  status    [--root <ws>] [--run <runId>] [--json]\n" +
      "  cancel    [--root <ws>] [--run <runId>] [--reason <text>] [--json]\n" +
      "  show      [--root <ws>] [--run <runId>] [--kind <analysis-kind>] [--json]\n" +
      "            --kind reads a KIND-ISOLATED analyzer artifact (default: the claims report)\n" +
      "  latest    [--root <ws>] [--provider <id>] [--json]\n" +
      "  validate  [--root <ws>] [--run <runId>] [--provider <id>] [--json] [--kind <analysis-kind>]\n" +
      "            (--kind domain-history validates the DOMAIN artifact against its FROZEN input and\n" +
      "            names its nonpasses; an omitted --kind keeps the legacy claims reading unchanged)\n",
  );
  process.exitCode = 2;
}

/** Re-exported so a test can assert the one layout definition both surfaces use. */
export { REPORT_LAYOUT };
