// cli/report.ts — the `quay report` verb family (GOAL-920).
//   plan      ZERO-model-call projection of the whole task store onto the canonical section contract
//   run       freeze the whole store ONCE and generate an immutable full-history report
//   status    read one run's persisted phase/progress/usage
//   cancel    append a cancellation FACT (write-once; the executor honours it between phases)
//   show      read one run's immutable report
//   latest    the most recent SUCCEEDED report + its freshness (current/stale) against the store
//   validate  re-derive citations/version/snapshot/freshness for a written report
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
import { withProvider } from "./shared.ts";
import { loadConfig } from "../config.ts";
import { resolveWorkspaceRootOrThrow } from "../gate/config/loader.ts";
import { MODEL_NAMESPACE_UNASSIGNED } from "../semantic/semantic-fingerprint.ts";
import { readTaskSnapshot, buildReportPlanDocument, type ReportPlanDocument } from "../semantic/report-plan.ts";
import {
  REPORT_LAYOUT,
  readFrozenSnapshot,
  type FrozenSnapshot,
} from "../report/report-snapshot.ts";
import type { PlannerBudget } from "../report/report-planner.ts";
import { DEFAULT_MODEL_LIMITS, REPORT_MODEL_ROLE, type ReportModelLimits } from "../report/report-model-call.ts";
import type { SynthesisPlan } from "../report/report-run-store.ts";
import {
  executeReportRun,
  latestReport,
  prepareReportRun,
  resolveExtractionNamespace,
  showReport,
  validateReport,
  type ExecuteRunResult,
  type LatestDocument,
  type NamespaceResolution,
  type ShowDocument,
  type ValidateDocument,
} from "../report/report-service.ts";
import {
  buildRunStatus,
  latestRunId,
  listRunIds,
  readCancel,
  readRun,
  requestCancel,
  type RunStatusDocument,
} from "../report/report-run-store.ts";

export type {
  ReportPlanDocument,
  PlanTaskRow,
  PlanSectionRow,
  PlanSectionState,
} from "../semantic/report-plan.ts";
export { REPORT_PLAN_SCHEMA, buildReportPlanDocument, readTaskSnapshot } from "../semantic/report-plan.ts";
export type { RunStatusDocument, LatestDocument, ShowDocument, ValidateDocument };

/** `quay report plan` body — the capture-callable form (returns instead of writing to streams). */
export async function runReportPlan(
  flags: Record<string, any>,
): Promise<{ document: ReportPlanDocument | null; stdout: string; reason: string | null; exitCode: number }> {
  const summary = flags.summary === true;
  const servedModel =
    typeof flags.model === "string" && flags.model.trim() !== "" ? flags.model : MODEL_NAMESPACE_UNASSIGNED;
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

/** `report run --execute-run <id>`: the detached child (and a useful capture form). No store read —
 *  the FROZEN snapshot is the only input. */
export async function executeDetachedRun(root: string, runId: string, budget: Partial<PlannerBudget>): Promise<ExecuteRunResult> {
  const read = readRun(root, runId);
  if (read.state !== "ok" || !read.run) {
    return {
      run: { runId } as unknown as ExecuteRunResult["run"],
      report: null,
      error: `run ${runId} could not be read (${read.reason ?? read.state})`,
      cancelled: false,
    };
  }
  return executeReportRun({ root, runId, budget });
}

async function runReportCommand(flags: Record<string, any>): Promise<ReportRunOutcome> {
  const executeRun = str(flags, "execute-run");
  const budgetParsed = parseBudgetFlags(flags);
  if (budgetParsed.error) {
    return { runId: executeRun ?? "", phase: "usage", reportId: null, error: budgetParsed.error, cancelled: false, stdout: "", exitCode: 2 };
  }
  const synthesisParsed = parseSynthesisFlags(flags);
  if (synthesisParsed.error) {
    return { runId: executeRun ?? "", phase: "usage", reportId: null, error: synthesisParsed.error, cancelled: false, stdout: "", exitCode: 2 };
  }
  const wantJson = flags.json === true || flags.format === "json";
  if (executeRun) {
    const root = resolvedRoot(flags);
    const result = await executeDetachedRun(root, executeRun, budgetParsed.budget);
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
  const rootArg = typeof flags.root === "string" ? flags.root : undefined;
  const namespaceRequested = {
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
      resolution = resolveExtractionNamespace(root, namespaceRequested);
      if (resolution.state === "ambiguous" || resolution.state === "unreadable") {
        failure = `report run: ${resolution.reason ?? resolution.state}`;
        return;
      }
      const snapshot = await readTaskSnapshot(client);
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
      });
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
  const result = await executeReportRun({ root, runId: ready.runId, budget: budgetParsed.budget });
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

export async function handleReport({ sub, flags }: CliCtx) {
  const wantJson = flags.json === true || flags.format === "json";
  const runFlag = str(flags, "run");

  if (sub === "plan") {
    const r = await runReportPlan(flags);
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.reason) process.stderr.write(r.reason + "\n");
    process.exitCode = r.exitCode;
    return;
  }

  if (sub === "run") {
    const outcome = await runReportCommand(flags);
    if (outcome.stdout) process.stdout.write(outcome.stdout);
    if (outcome.error) process.stderr.write(outcome.error + "\n");
    process.exitCode = outcome.exitCode;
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

  if (sub === "latest" || sub === "validate") {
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
    "usage: quay report <plan|run|status|cancel|show|latest|validate> [...]\n" +
      "  plan      [--root <ws>] [--provider <id>] [--model <namespace>] [--summary] [--rebuild] [--json]\n" +
      "  run       [--root <ws>] [--provider <id>] [--model <ns>] [--prompt-schema <id>]\n" +
      "            [--context-tokens N] [--output-reserve-tokens N] [--detach] [--json]\n" +
      "            [--no-model-synthesis] [--model-timeout-ms N] [--model-max-wall-ms N]\n" +
      "            [--model-concurrency N] [--model-retries N] [--model-max-turns N]\n" +
      "  status    [--root <ws>] [--run <runId>] [--json]\n" +
      "  cancel    [--root <ws>] [--run <runId>] [--reason <text>] [--json]\n" +
      "  show      [--root <ws>] [--run <runId>] [--json]\n" +
      "  latest    [--root <ws>] [--provider <id>] [--json]\n" +
      "  validate  [--root <ws>] [--run <runId>] [--provider <id>] [--json]\n",
  );
  process.exitCode = 2;
}

/** Re-exported so a test can assert the one layout definition both surfaces use. */
export { REPORT_LAYOUT };
