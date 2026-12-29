// report/run-store/run-manifest.ts — the RUN MANIFEST carrier
// (`runs/<runId>/run.json`, task gap-routine-architecture-analysis-god-package-report-run-store-
// 1559-lines-87-expor, extracted from report-run-store.ts, GOAL-920 S3).
//
// The manifest is the run's single mutable carrier: the executor is its ONLY writer (atomic
// rewrite), and cancellation is a SEPARATE write-once fact (`cancel-fact.ts`) so the two writers
// cannot race and erase each other.
//
// ── THE TWO-WRITER HAZARD THIS FILE'S SHAPE AVOIDS ───────────────────────────────────────────
// The executor rewrites `run.json` at every phase boundary; `report cancel` may run in another
// process at any moment. If cancellation were a field in `run.json`, the two writers would race and
// one would erase the other's write. As its own write-once file, `cancel.json` is a FACT the
// executor CHECKS between phases: no lock, no lost update, and the request is visible to `status`
// immediately. A cancelled run keeps `phase:"cancelled"` and writes no report — it never degrades
// into a silent success.
//
// ⛔ `report-service.ts` is NOT in this module's import surface (nor in any sibling's): the
// carriers are leaves that the service reads, never the reverse.

import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { writeJsonAtomic } from "../../kernel/write-json-atomic.ts";
import { REPORT_LAYOUT, runFilePath } from "./layout.ts";
import {
  DETERMINISTIC_SYNTHESIS,
  emptyProgress,
  REPORT_RUN_SCHEMA,
  tokenReading,
  type AnalyzerRunState,
  type ModelCallRecord,
  type RunManifest,
  type RunRead,
  type SynthesisPlan,
} from "./types.ts";
import {
  REPORT_MAP_REDUCE_JOB,
  REPORT_SYNTHESIZER_ROLE,
  servedModelReading,
  SERVED_MODEL_NOT_READ,
  SERVED_MODEL_NOT_REPORTED,
  type ReportJobProvenance,
  type ReportRunProvenance,
  type ReportTransport,
} from "../../core/profile-roles.ts";

/** A run id that is unique per invocation and readable: `rep-<ISO compact>-<6 hex>`. */
export function makeRunId(now: () => Date = () => new Date(), rand: () => string = () => randomBytes(3).toString("hex")): string {
  const iso = now().toISOString().replace(/[-:]/g, "").replace(/\..*$/, "Z");
  return `rep-${iso}-${rand()}`;
}

export function createRunManifest(input: {
  runId: string;
  snapshotId: string;
  provider: string | null;
  namespace: RunManifest["namespace"];
  execution: "inline" | "detached";
  now: () => Date;
  /** Defaults to DETERMINISTIC: a run nobody asked to synthesise makes zero model calls. */
  synthesis?: SynthesisPlan;
  /** The run's provenance block when it will carry batch calls; `null`/omitted ⇔ deterministic. */
  provenance?: ReportJobProvenance | null;
  /** WHICH ANALYZER this run executes (GOAL-932 / AC-1103). Omitted ⇒ a legacy claims run and the
   *  field stays ABSENT (硬规则 6 — the service only writes it when an adapter was resolved). */
  analyzer?: AnalyzerRunState | null;
}): RunManifest {
  const at = input.now().toISOString();
  const run: RunManifest = {
    schema: REPORT_RUN_SCHEMA,
    runId: input.runId,
    snapshotId: input.snapshotId,
    provider: input.provider,
    namespace: input.namespace,
    createdAt: at,
    updatedAt: at,
    phase: "queued",
    execution: input.execution,
    cancelRequestedAt: null,
    reportId: null,
    phases: [],
    progress: emptyProgress(),
    usage: tokenReading({ estimated: null, reason: "the run has not reached a phase that estimates tokens yet" }),
    error: null,
    durationMs: null,
    synthesis: input.synthesis ?? DETERMINISTIC_SYNTHESIS,
    provenance: null,
    modelCalls: [],
    executionAttempts: 1,
    executorPid: null,
    recovery: null,
    refreshIntervalMinutes: null,
  };
  // Only a run that an adapter was resolved for carries the block; an omitted one stays ABSENT so a
  // legacy claims row and an explicit claims run are not forced into the same file shape.
  if (input.analyzer !== undefined && input.analyzer !== null) run.analyzer = input.analyzer;
  // A `source:"model"` run carries its provenance block from the FIRST write — with the served
  // reading honestly `null` + 「not read yet」 until a call's stream has been read, and the
  // transport the executor declared (a caller that injected nothing gets the production seam).
  // A deterministic run makes no call, so it carries no block at all (⛔ not a block full of nulls).
  // A caller-supplied seam block is projected through the SAME function, so the two writers cannot
  // disagree about `declaredModel`/`servedModel`.
  const provenance = reportRunProvenance({ ...run, provenance: input.provenance ?? null }, SERVED_MODEL_NOT_READ);
  if (provenance !== null) run.provenance = provenance;
  return run;
}

/**
 * The report run manifest's TOP-LEVEL provenance block, DERIVED FROM ITS OWN LEDGER
 * (GOAL-923 S2: AC-1046 for `servedModel`, AC-1045 for `declaredModel`/`transport`).
 *
 * ⛔ Derived from `run.modelCalls`, not from a second accumulator: the criteria (and any reader)
 * reconcile this block against `modelCalls[]`, so reading the SAME array makes the summary and its
 * detail structurally consistent — a separate tally is a second definition that can disagree
 * (硬规则 5b). This is the ONE projection — `writeRun` and every executor path call it, never a
 * second copy.
 *
 * `declaredModel` is the one field the manifest cannot know when the run is created: it is read by
 * the per-shard host out of the launcher argv, so it only exists once an attempt has run.
 *   · exactly one distinct `--model` value ⇒ that value;
 *   · none (no call yet, or every attempt was a cache hit whose shard recorded none) ⇒ `null` + a
 *     named reason, ⛔ never a substituted default;
 *   · several ⇒ `null` + a reason that NAMES them (the run's attempts really did differ).
 *
 * `transport` is the one field the ledger does not record: the executor states it when it CHOOSES
 * the seam (`report-service.ts`), and this projection preserves it. A block that carries none (a
 * run created before the field existed, or a foreign writer) reads as the production seam the
 * caller would take unless it says otherwise — never as a fabricated `injected`/`replay`.
 *
 * `servedModel` is the deduplicated set of what the launcher reported per call:
 *   · no call reported one → `null` + `servedModelReason`, whose reason keeps apart 「nothing has
 *     been read yet」 from 「a call was read and reported none」 (硬规则 3b);
 *   · exactly one distinct value → that string;
 *   · several distinct values → the deduplicated ARRAY (⛔ never one value silently: the difference
 *     is the reading, and the per-call detail is kept on `modelCalls`).
 *
 * Returns `null` for a deterministic run (no model identity exists to record).
 */
export function reportRunProvenance(
  run: Pick<RunManifest, "synthesis" | "modelCalls"> & { provenance?: ReportJobProvenance | ReportRunProvenance | null },
  emptyReason?: string,
): ReportRunProvenance | null {
  if (!run.synthesis || run.synthesis.source !== "model") return null;
  const carried = run.provenance ?? null;
  const calls = Array.isArray(run.modelCalls) ? run.modelCalls : [];
  const models = declaredModelsOf(calls);
  const declaredModel = models.length === 1 ? models[0] : null;
  const transport: ReportTransport = carried?.transport ?? "claude-code";
  const projectedReason =
    transport === "unknown"
      ? typeof carried?.reason === "string" && carried.reason.trim() !== ""
        ? carried.reason
        : null
      : declaredModel !== null
        ? null
        : models.length === 0
          ? "no attempt of this run has recorded a --model value (a --model-less launcher argv leaves the launcher's own default in force)"
          : `this run's attempts ran with ${models.length} distinct --model values (${models.join(", ")}); no single value is recorded at the top level`;
  const servedReason = emptyReason ?? (calls.length === 0 ? SERVED_MODEL_NOT_READ : SERVED_MODEL_NOT_REPORTED);
  return {
    job: REPORT_MAP_REDUCE_JOB,
    role: carried?.role ?? run.synthesis.role ?? REPORT_SYNTHESIZER_ROLE,
    declaredModel,
    transport,
    reason: projectedReason,
    ...servedModelReading(
      calls.map((call) => call.servedModel),
      servedReason,
    ),
  };
}

/**
 * The `--model` values this run's attempts REALLY ran with, de-duplicated and sorted.
 *
 * ⛔ Read from the attempt ledger, never from the synthesis plan: the plan says what the caller
 * asked for, the ledger says what the launcher argv carried (the host reads it off its own argv —
 * `report-model-host.ts#servedModelOf`'s sibling). A `null`/empty reading is not a model name and
 * is dropped rather than recorded as one (硬规则 3b).
 */
export function declaredModelsOf(records: ReadonlyArray<Pick<ModelCallRecord, "declaredModel">>): string[] {
  const seen = new Set<string>();
  for (const record of records) {
    const value = record?.declaredModel;
    if (typeof value === "string" && value.trim() !== "") seen.add(value);
  }
  return [...seen].sort();
}

/** Write the manifest (atomic). The executor is its ONLY writer; cancellation is a separate fact. */
export function writeRun(root: string, run: RunManifest): { path: string } {
  const file = runFilePath(root, run.runId);
  // A manifest that never had the field keeps not having it (硬规则 6: absence ≠ recorded value) —
  // a run that CARRIES a provenance block re-projects it onto its OWN ledger before every write, so
  // 「what the carrier says」 cannot drift from 「what the argv was / who answered」.
  if (run.provenance !== undefined) run.provenance = reportRunProvenance(run);
  writeJsonAtomic(file, { ...run, updatedAt: new Date().toISOString() });
  return { path: file };
}

function isRunManifest(value: unknown): value is RunManifest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    rec.schema === REPORT_RUN_SCHEMA &&
    typeof rec.runId === "string" &&
    typeof rec.snapshotId === "string" &&
    typeof rec.phase === "string" &&
    ["queued", "running", "succeeded", "failed", "cancelled"].includes(rec.phase as string) &&
    Array.isArray(rec.phases)
  );
}

export function readRun(root: string, runId: string): RunRead {
  const file = runFilePath(root, runId);
  if (!fs.existsSync(file)) return { state: "absent", run: null, reason: `no run ${runId}` };
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: "unreadable", run: null, reason: `unreadable: ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { state: "unreadable", run: null, reason: `unparseable JSON: ${(e as Error).message}` };
  }
  if (!isRunManifest(parsed)) return { state: "unreadable", run: null, reason: `not a ${REPORT_RUN_SCHEMA} document` };
  if (parsed.runId !== runId) return { state: "unreadable", run: null, reason: `file names run ${parsed.runId}, not ${runId}` };
  // LEGACY NORMALISATION (not a rewrite): a manifest written before `synthesis`/`modelCalls` existed
  // is read as a deterministic run with an empty ledger. The file on disk is NOT touched.
  if (!parsed.synthesis || typeof parsed.synthesis !== "object") parsed.synthesis = { ...DETERMINISTIC_SYNTHESIS };
  if (!Array.isArray(parsed.modelCalls)) parsed.modelCalls = [];
  if (!parsed.progress || typeof parsed.progress !== "object") parsed.progress = emptyProgress();
  if (typeof parsed.progress.reusedShards !== "number") parsed.progress.reusedShards = 0;
  // Same discipline for the execution/recovery fields (硬规则 3b): a manifest written before they
  // existed is a run nobody resumed — `executionAttempts:1`, `executorPid:null`, `recovery:null`.
  // A phase record with no `status` was a COMPLETED phase (the pre-pair writer only appended on
  // completion), never a pending one.
  if (!Number.isInteger(parsed.executionAttempts) || parsed.executionAttempts < 1) parsed.executionAttempts = 1;
  parsed.executorPid = Number.isInteger(parsed.executorPid) ? parsed.executorPid : null;
  if (!parsed.recovery || typeof parsed.recovery !== "object" || Array.isArray(parsed.recovery)) parsed.recovery = null;
  parsed.refreshIntervalMinutes = typeof parsed.refreshIntervalMinutes === "number" && Number.isFinite(parsed.refreshIntervalMinutes) ? parsed.refreshIntervalMinutes : null;
  for (const phase of parsed.phases) {
    if (phase && typeof phase === "object" && phase.status !== "started") phase.status = "completed";
  }
  return { state: "ok", run: parsed, reason: null };
}

/** Run ids under the workspace, newest first (by manifest createdAt when readable, else name). */
export function listRunIds(root: string): string[] {
  const dir = path.join(root, REPORT_LAYOUT.runsDir);
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .filter((name) => name.startsWith("rep-"))
    .map((name) => {
      const read = readRun(root, name);
      return { name, at: read.state === "ok" && read.run ? read.run.createdAt : name };
    })
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.name < b.name ? 1 : -1))
    .map((x) => x.name);
}

export function latestRunId(root: string): string | null {
  return listRunIds(root)[0] ?? null;
}
