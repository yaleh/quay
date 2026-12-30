// report-model-call.ts — THE production `ModelCall` for the full-history report: one planned
// map/reduce shard per launcher process, with bounded retries, a persisted shard cache and an
// attempt record for every invocation (GOAL-920 S3; task gap-quay-report-claude-map-reduce-execution).
//
// ── THE HOLE THIS FILLS ────────────────────────────────────────────────────────────────────────
// `report-map-reduce.ts` defines the ONE model seam (`ModelCall`) and deliberately never spawns:
// that is what lets a replay test drive the whole plan with synthetic answers. But NOTHING in
// production ever passed a seam, so every `quay report run` reported `modelCalls=0` and the report
// was only the deterministic union of the extraction cache. This module is the caller: it spawns
// `plugin/scripts/report-model-host.ts` (the layer boundary is a PROCESS, so `packages/**` still
// imports no `plugin/**` — the import-graph reverse-edge ratchet stays at 0), which owns `launchArgv`
// and the launcher's stream-json parsing.
//
// ── FOUR READINGS THIS FILE MUST KEEP APART (硬规则 3b) ─────────────────────────────────────────
//   · SHARD ANSWERED BY THE LAUNCHER  — a real invocation; `invocations` counts it.
//   · SHARD ANSWERED BY THE CACHE     — `reused:true`, `invocations:0`. A retry run after a failure
//                                       reuses every completed shard and re-calls only what failed
//                                       (the resume contract), and none of the reused ones are
//                                       misreported as model calls.
//   · SHARD FAILED                    — a NAMED terminal (`TIMEOUT`, `MAX_TURNS`, `SCHEMA_INVALID`, …)
//                                       plus the attempt records. Never an empty answer.
//   · NO ANSWER AT ALL                — the host could not even be resolved/spawned
//                                       (`LAUNCHER_UNAVAILABLE` / `SPAWN_ERROR`). That is a
//                                       configuration fact, not 「the model said nothing」.
//
// ── THE RESUME KEY IS THE INPUT, NOT THE ROUND ────────────────────────────────────────────────
// A shard's cache key is `sha256(snapshotId ␀ kind ␀ callId ␀ prompt)`. The snapshot id makes
// 「the inputs still match the snapshot」 STRUCTURAL: a task edit changes the snapshot id, so no
// shard from the old snapshot can ever be reused for the new one. The prompt is included because it
// is the shard's whole input (plan chunking, budget and prompt schema all fold into it).

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { estimateTokens } from "./report-planner.ts";
import { REPORT_CANCELLED_MESSAGE, type ModelAnswer, type ModelCall, type ModelMapRequest, type ModelReduceRequest } from "./report-map-reduce.ts";
// The ONE "finite number, else null" narrowing (kernel leaf, routine finding
// `number-narrower-fifteen-sites`): a `NaN` token count is NOT a reading — the leaf is what keeps it
// out, so this module reads them through it instead of re-writing the guard twice.
import { finiteNumberOrNull } from "../kernel/finite-number.ts";
import { readModelShard, writeModelShard } from "./run-store/model-shards.ts";
import type { ModelCallRecord, ModelShardRecord, TokenReading } from "./run-store/types.ts";
import type { AnalyzerCall, AnalyzerShardAnswer, AnalyzerShardRequest } from "../semantic/domain-history/analyzer.ts";
import { resolvePluginScriptExec } from "../core/plugin-root.ts";
import { answerProducerProblem, type AnalyzerModelBinding } from "./analyzer-execution-binding.ts";
import { REPORT_MAP_REDUCE_JOB, REPORT_SYNTHESIZER_ROLE } from "../core/profile-roles.ts";

/** The host script (plugin layer) this adapter spawns — plugin-root-relative, the form
 *  `resolvePluginScriptExec` takes. */
export const REPORT_MODEL_HOST_SCRIPT = "scripts/report-model-host.ts";
export const REPORT_MODEL_CALL_SCHEMA = "quay-report-model-call/v1";
/** The profile ROLE a report call resolves through: `report-synthesizer` (GOAL-923 S2), which
 *  inherits the `llm-default` profile — one shot, no tools, no session persistence.
 *
 *  ⛔ It is NOT the task-execution role any more: borrowing `task-worker` made the run manifest
 *  unable to say 「a report synthesis call ran」 vs 「a dispatched worker ran」. The name itself is
 *  owned by `packages/quay/src/core/profile-roles.ts` (the module the coverage checker reads, so
 *  the carrier and this call site cannot drift). Kept under this old export name because the three
 *  synthesis-plan builders (`cli/report.ts`, `mcp-handlers.ts`, `coldstart-warmup-carrier.ts`)
 *  import it; they now resolve the report-synthesizer role through the same single definition. */
export const REPORT_MODEL_ROLE: string = REPORT_SYNTHESIZER_ROLE;
/** The parent's timeout is the child's own bound plus this slack, so the child's NAMED terminal
 *  (`TIMEOUT`, with the launcher's stderr) wins over the parent's blunter SIGKILL. */
export const HOST_PARENT_MARGIN_MS = 30_000;

export const DEFAULT_MODEL_TIMEOUT_MS = 300_000;
export const DEFAULT_MODEL_MAX_TURNS = 2;
export const DEFAULT_MODEL_CONCURRENCY = 4;
export const DEFAULT_MODEL_RETRIES = 1;
export const DEFAULT_MODEL_MAX_WALL_MS = 1_800_000;
export const DEFAULT_MODEL_RETRY_BACKOFF_MS = 1_500;

// ── THREE FAILURE FAMILIES, THREE INDEPENDENT CODE PATHS (硬规则 3b; AC5) ────────────────────
// A failed attempt is one of three DIFFERENT things, and the difference decides what a retry may do:
//
//   PARSE       the launcher produced a `result` event, but its payload is not a usable answer
//               (`PAYLOAD_NOT_JSON` / `PAYLOAD_UNPARSEABLE` / `SCHEMA_INVALID`). The model obeyed
//               neither the schema nor the JSON grammar, so a byte-identical re-ask reproduces the
//               SAME defect (measured on production run `rep-20261220T053015Z-4184f5`: `map:23`
//               failed three times at the SAME payload offset 41243, the last two in ~2.5s). A
//               repair retry therefore changes the INPUT: `buildRepairPrompt` names the failure and
//               demands the POSITION citation shape.
//   PROVENANCE  the payload parsed, but a citation does not resolve to anything the request named
//               (`CITATION_UNKNOWN`). Repaired the same way — the position shape cannot name an id
//               the request did not list.
//   TRANSPORT   no answer document at all (`TIMEOUT` / `SPAWN_ERROR` / `HOST_UNREADABLE`), or the
//               launcher itself refused the job (`EXIT_NONZERO` / `NO_RESULT_EVENT` /
//               `RESULT_IS_ERROR`). ⛔ These are NOT repaired: the same prompt is retried, because
//               the defect is not in the prompt. A wall-clock timeout is a LOAD fact, and pretending
//               a repair prompt fixes it would hide it. (Measured separation, AC5: the three
//               production timeouts all read `wallMs ≈ 300_000` with `actualTokens: null`, while
//               every parse failure read `wallMs < 300_000` with a real token count.)
const PARSE_TERMINALS = new Set(["PAYLOAD_NOT_JSON", "PAYLOAD_UNPARSEABLE", "SCHEMA_INVALID"]);
const PROVENANCE_TERMINALS = new Set(["CITATION_UNKNOWN"]);
const TRANSPORT_TERMINALS = new Set([
  "TIMEOUT",
  "SPAWN_ERROR",
  "HOST_UNREADABLE",
  "EXIT_NONZERO",
  "NO_RESULT_EVENT",
  "RESULT_IS_ERROR",
]);
/** Terminals worth a second attempt. `MAX_TURNS`/`TRUNCATED` are absent on purpose: a budget cut
 *  is a real reading about the ANSWER SIZE, and re-asking the same prompt only multiplies cost for
 *  the same cut (a caller that wants more room raises `--model-max-turns`/the reserve). */
const RETRYABLE_TERMINALS = new Set([...PARSE_TERMINALS, ...PROVENANCE_TERMINALS, ...TRANSPORT_TERMINALS]);

/** true ⇔ the next attempt must re-ask in the POSITION citation shape (AC3/AC4). Transport
 *  terminals retry the SAME prompt: their defect is not in the prompt. */
export function needsRepairPrompt(terminal: string): boolean {
  return PARSE_TERMINALS.has(terminal) || PROVENANCE_TERMINALS.has(terminal);
}

/** The spawn seam. Its shape is deliberately the kernel's `runAsync` shape (status/stdout/stderr/
 *  error) so production passes the real spawn and a test passes a canned one — ⛔ no test spawns. */
export type SpawnFn = (
  argv: string[],
  opts: { cwd: string; timeoutMs: number; stdinData?: string },
) => Promise<{ status: number | null; stdout: string; stderr: string; error: Error | null }>;

export interface ReportModelLimits {
  timeoutMs: number;
  maxTurns: number;
  concurrency: number;
  retries: number;
  maxWallMs: number;
  retryBackoffMs: number;
}

export const DEFAULT_MODEL_LIMITS: ReportModelLimits = {
  timeoutMs: DEFAULT_MODEL_TIMEOUT_MS,
  maxTurns: DEFAULT_MODEL_MAX_TURNS,
  concurrency: DEFAULT_MODEL_CONCURRENCY,
  retries: DEFAULT_MODEL_RETRIES,
  maxWallMs: DEFAULT_MODEL_MAX_WALL_MS,
  retryBackoffMs: DEFAULT_MODEL_RETRY_BACKOFF_MS,
};

/** Resolve the host argv (`node [--experimental-strip-types] <plugin>/scripts/report-model-host.ts`).
 *  `argv: null` ⇒ the host could not be located; the caller must surface that by NAME rather than
 *  silently running without a model. */
export function resolveReportModelHostArgv(): { argv: string[] | null; path: string | null; reason: string | null } {
  const resolved = resolvePluginScriptExec(REPORT_MODEL_HOST_SCRIPT);
  if (!resolved) {
    return { argv: null, path: null, reason: `the plugin's ${REPORT_MODEL_HOST_SCRIPT} was not found (QUAY_PLUGIN_ROOT / plugin checkout missing)` };
  }
  const argv = [process.execPath, "--no-warnings", ...(resolved.stripTypes ? ["--experimental-strip-types"] : []), resolved.path];
  return { argv, path: resolved.path, reason: null };
}

/** The host's answer document (the shape `report-model-host.ts` prints on stdout). */
export interface ReportModelHostAnswer {
  schema: string;
  ok: boolean;
  callId: string;
  kind: "map" | "reduce";
  level: number;
  /** The answer shape the host judged under (`claims` when the caller named none — legacy docs may
   *  omit it, and an omitted mode is read as the claims mode the host has always used). */
  answerMode?: "claims" | "raw";
  /** In `raw` mode: the model's answer text, byte-for-byte. `null`/absent otherwise. */
  rawAnswer?: string | null;
  /** A claim cites the thing it read by ID (the original shape) or by 0-based POSITION (the repair
   *  shape — see `canonicalizeClaims`). */
  claims: Array<{ text: string; unitId?: string; claimId?: string; unitIndex?: number; claimIndex?: number }>;
  servedModel: string | null;
  declaredModel: string | null;
  usage: {
    actualTokens: number | null;
    inputTokens: number | null;
    outputTokens: number | null;
    cacheReadInputTokens: number | null;
    cacheCreationInputTokens: number | null;
    costUsd: number | null;
    source: "launcher" | "none";
  };
  turns: number | null;
  stopReason: string | null;
  terminal: string;
  reason: string | null;
  launcher: string | null;
  argv: string[];
  promptChars: number;
  promptViaStdin: true;
  wallMs: number;
  stdoutBytes: number;
  stderrTail: string | null;
}

/** The last JSON object on the host's stdout. A host that crashed mid-write leaves unparseable bytes;
 *  that is `HOST_UNREADABLE`, never an empty answer. */
export function parseHostAnswer(stdout: string): ReportModelHostAnswer | null {
  const lines = String(stdout ?? "").split("\n");
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i].trim();
    if (!line.startsWith("{") || !line.endsWith("}")) continue;
    try {
      const parsed = JSON.parse(line) as ReportModelHostAnswer;
      if (parsed && parsed.schema === REPORT_MODEL_CALL_SCHEMA) return parsed;
    } catch {
      // keep looking further up: a launcher/plugin notice may have printed a `{…}` fragment
    }
  }
  return null;
}

export function modelShardInputKey(snapshotId: string, request: ModelMapRequest | ModelReduceRequest): string {
  return createHash("sha256")
    .update(`${snapshotId}\u0000${request.kind}\u0000${request.id}\u0000${request.prompt}`)
    .digest("hex");
}

/** The citation vocabulary of one request: the ids it named, IN THE ORDER the prompt listed them
 *  (the repair shape cites a position in this list), and the field names both shapes travel under. */
function citableIds(request: ModelMapRequest | ModelReduceRequest): {
  ids: Set<string>;
  /** Same ids, index-aligned with the prompt's `[ … ]` blocks. */
  ordered: string[];
  idField: "unitId" | "claimId";
  indexField: "unitIndex" | "claimIndex";
  prefix: string;
} {
  if (request.kind === "map") {
    const ordered = request.units.map((u) => u.unitId);
    return { ids: new Set(ordered), ordered, idField: "unitId", indexField: "unitIndex", prefix: "" };
  }
  const ordered = request.claims.map((c) => c.claimId);
  return { ids: new Set(ordered), ordered, idField: "claimId", indexField: "claimIndex", prefix: "item:" };
}

/**
 * Validate (and canonicalise) an answer's citations against the request it answered.
 *
 * WHY THIS EXISTS AT ALL, given `executeWithModel` is the provenance authority: an answer whose
 * citations do not resolve must NEVER be written to the shard cache. Measured on a real run
 * (2026-12-18): the model answered reduce ids with the `item:` prefix STRIPPED, the run correctly
 * refused to publish — but the unusable answer was already cached, so the next run would have
 * replayed it forever. The acceptance here is EXACT identity only: the id as written, or the same
 * id with the prompt's own prefix missing (a formatting truncation the model makes routinely, and
 * which maps back to exactly one id). ⛔ Never a prefix match, never a nearest neighbour — that
 * would fabricate provenance, which is the one thing this layer must not do.
 *
 * ── THE SECOND SHAPE: POSITION, NOT ID (task gap-report-map-call-output-reliability AC4) ──────
 * Measured on production (2026-12-20, three real Claude runs): 65 map attempts, 14 failed, and two
 * of them were `unitId "<id>" is not an id this request named` — the model FABRICATED a citation.
 * Rejecting it is correct but not sufficient: the run still failed. So an answer may now cite a
 * claim by its 0-BASED POSITION in the request's own list (`unitIndex`/`claimIndex`), and this
 * function resolves it. That makes fabrication STRUCTURALLY impossible on the repair path — the
 * model never names an id, so there is no id to invent; an in-range index denotes exactly one
 * unit the request named, and an out-of-range index is a NAMED rejection, never a clamped or
 * nearest-neighbour guess (which would be the very provenance fabrication `verifyClaims` exists to
 * refuse).
 *
 * `executeWithModel` still performs its own check (a synthetic seam bypasses this one entirely).
 */
export function canonicalizeClaims(
  claims: ReadonlyArray<{ text: string; unitId?: string; claimId?: string; unitIndex?: number; claimIndex?: number }>,
  request: ModelMapRequest | ModelReduceRequest,
): { claims: Array<{ text: string; unitId?: string; claimId?: string }>; reason: string | null } {
  const { ids, ordered, idField, indexField, prefix } = citableIds(request);
  const out: Array<{ text: string; unitId?: string; claimId?: string }> = [];
  for (const claim of claims) {
    const rawId = idField === "unitId" ? claim.unitId : claim.claimId;
    const rawIndex = indexField === "unitIndex" ? claim.unitIndex : claim.claimIndex;
    if (typeof rawIndex === "number") {
      // POSITION shape. Range is checked HERE (the host cannot — it never receives the list), and
      // an out-of-range position is named rather than repaired into a nearby unit.
      if (!Number.isInteger(rawIndex) || rawIndex < 0 || rawIndex >= ordered.length) {
        return {
          claims: [],
          reason: `${indexField} ${rawIndex} is outside 0..${Math.max(0, ordered.length - 1)} (the ${ordered.length} ${idField === "unitId" ? "unit" : "claim"}(s) this request named)`,
        };
      }
      out.push({ text: claim.text, [idField]: ordered[rawIndex] } as { text: string; unitId?: string; claimId?: string });
      continue;
    }
    if (typeof rawId !== "string" || rawId.trim() === "") return { claims: [], reason: `a claim has no ${idField} and no ${indexField}` };
    const value = rawId.trim();
    const resolved = ids.has(value) ? value : prefix !== "" && !value.startsWith(prefix) && ids.has(prefix + value) ? prefix + value : null;
    if (resolved === null) return { claims: [], reason: `${idField} ${JSON.stringify(value)} is not an id this request named` };
    out.push({ text: claim.text, [idField]: resolved } as { text: string; unitId?: string; claimId?: string });
  }
  return { claims: out, reason: null };
}

/**
 * The REPAIR prompt: the original prompt, the named failure, and the POSITION citation shape.
 *
 * ⛔ The original prompt is carried VERBATIM (not summarised): the repair must answer the same
 * units. Only the citation contract changes — the model is asked for `unitIndex`/`claimIndex`
 * instead of an id, which is what makes a fabricated citation impossible to express.
 */
export function buildRepairPrompt(
  request: ModelMapRequest | ModelReduceRequest,
  failure: { attempt: number; terminal: string; reason: string | null },
): string {
  const { ordered, idField, indexField } = citableIds(request);
  const noun = idField === "unitId" ? "unit" : "claim";
  const last = Math.max(0, ordered.length - 1);
  return [
    request.prompt,
    "",
    "---",
    `REPAIR REQUEST (attempt ${failure.attempt}). Your previous answer to the ${noun}s above was REJECTED: ${failure.terminal}: ${failure.reason ?? "no reason reported"}.`,
    `Answer the SAME ${noun}s again. Do not repeat the rejected answer.`,
    `This time cite each ${noun} by its ZERO-BASED POSITION in the list above — the number N of the Nth [ ... ] block, counting from 0 — instead of by its id:`,
    `{"claims":[{"text":string,"${indexField}":number}]}`,
    `- ${indexField} MUST be an integer in 0..${last}; a value outside that range is rejected.`,
    `- Every claim must restate one of the ${noun}s above; do not invent content.`,
  ].join("\n");
}

/** The production spawn: one host process, prompt on stdin, bounded wall, stderr captured. */
export function spawnReportModelHost(argv: string[], opts: { cwd: string; timeoutMs: number; stdinData?: string }) {
  return new Promise<{ status: number | null; stdout: string; stderr: string; error: Error | null }>((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(argv[0], argv.slice(1), {
        cwd: opts.cwd,
        stdio: [opts.stdinData === undefined ? "ignore" : "pipe", "pipe", "pipe"],
      });
    } catch (e) {
      resolve({ status: null, stdout: "", stderr: "", error: e as Error });
      return;
    }
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (status: number | null, error: Error | null): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({ status, stdout, stderr, error });
    };
    if (Number.isFinite(opts.timeoutMs)) {
      timer = setTimeout(() => {
        try { child.kill("SIGKILL"); } catch { /* already gone */ }
        finish(null, new Error(`the report model host exceeded ${opts.timeoutMs}ms (SIGKILL)`));
      }, opts.timeoutMs);
    }
    if (opts.stdinData !== undefined && child.stdin) {
      child.stdin.on("error", () => { /* the child's own exit decides the outcome */ });
      child.stdin.end(opts.stdinData);
    }
    child.stdout?.on("data", (d) => { stdout += d; });
    child.stderr?.on("data", (d) => { stderr += d; });
    child.on("error", (e) => finish(null, e));
    child.on("close", (code) => finish(code, null));
  });
}

/**
 * ── TRANSPORT PATH (AC5) ──────────────────────────────────────────────────────────────────────
 * The spawn produced no answer document at all: the child never finished (the parent's SIGKILL
 * after `timeoutMs + HOST_PARENT_MARGIN_MS`) or could not be started. This is a fact about the
 * LAUNCHER and the MACHINE, not about the model's payload — which is why a timed-out attempt reads
 * `wallMs ≈ timeoutMs` with `actualTokens: null` (production, 2026-12-20: 300_319 / 300_365 /
 * 300_362 ms, all null), while every parse failure read a real token count.
 *
 * `null` ⇔ the transport succeeded (an answer document was produced) — the caller then reads the
 * PARSE path. Keeping the two as separate functions is deliberate: one `catch` that decides
 * 「timeout or payload」 by regex cannot tell a load fact from a model fact.
 */
export function classifyTransportFailure(error: Error | null): { terminal: "TIMEOUT" | "SPAWN_ERROR"; reason: string } | null {
  if (!error) return null;
  // Both wall bounds name themselves: `runAsync`'s child-side "spawn timeout after Nms (SIGKILL)"
  // and this adapter's own parent-side "exceeded Nms (SIGKILL)". ⛔ A timeout is never folded into
  // a generic spawn error — that would hide a load fact behind a launcher-bug reading.
  return { terminal: /timeout|SIGKILL/i.test(error.message) ? "TIMEOUT" : "SPAWN_ERROR", reason: error.message };
}

/**
 * ── PARSE PATH (AC5) ─────────────────────────────────────────────────────────────────────────
 * An answer document exists, so the call RAN: the terminal is what its payload is worth. A silent
 * host is `HOST_UNREADABLE` — never an empty answer (a caller could cache an empty answer as a
 * real one; it cannot cache a named terminal).
 */
export function classifyAnswerDocument(
  answer: ReportModelHostAnswer | null,
  stdoutBytes: number,
  stderrBytes: number,
): { terminal: string; reason: string | null } {
  if (!answer) {
    return { terminal: "HOST_UNREADABLE", reason: `the host printed no ${REPORT_MODEL_CALL_SCHEMA} document (stdout ${stdoutBytes} bytes, stderr ${stderrBytes} bytes)` };
  }
  if (answer.terminal !== "ok") return { terminal: answer.terminal, reason: answer.reason };
  return { terminal: "ok", reason: null };
}

export interface ReportModelCallOptions {
  root: string;
  /** The frozen snapshot this run reads — part of every shard's resume key. */
  snapshotId: string;
  /** The host argv prefix (see `resolveReportModelHostArgv`). `null` ⇒ the model path is unavailable. */
  hostArgv: string[] | null;
  /** Why `hostArgv` is null, when it is. */
  hostUnavailableReason?: string | null;
  /** The profile ROLE to launch through. `null`/omitted ⇒ this job's OWN role
   *  (`REPORT_MODEL_ROLE` = `report-synthesizer`). A caller that means 「no role at all」 must
   *  fail closed BEFORE calling (see `executeReportRun`'s `ROLE_UNDECLARED` guard) — this seam has
   *  no third state between 「a declared role」 and 「the report's own role」. */
  role?: string | null;
  limits?: Partial<ReportModelLimits>;
  /** Test seam: defaults to `spawnReportModelHost`. */
  spawn?: SpawnFn | null;
  /** Test seam: the retry backoff. Defaults to a real `setTimeout`. */
  sleep?: ((ms: number) => Promise<void>) | null;
  /** Observed at every attempt boundary; throwing is how a run reports cancellation. */
  cancelCheck?: (() => boolean) | null;
  /** Every attempt (ok / failed / reused) is handed here — the run manifest's per-call ledger. */
  onRecord?: ((record: ModelCallRecord) => void) | null;
  /** Persisted shard answers for resume. `null`/omitted ⇒ no cache (every shard is called). */
  shardCache?: boolean;
  now?: () => Date;
}

function sleepReal(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ReportModelCallLedger {
  /** Launcher processes actually started (retries counted individually). */
  invocations: number;
  /** Shards answered from the persisted cache (⛔ not invocations). */
  reusedShards: number;
  attempts: number;
  prompted: number;
  wallMs: number;
}

/**
 * Build the production model call. The returned function's answer carries the metadata the service
 * needs to tell a real call from a replayed one (`invocations`, `reused`, `servedModel`, `terminal`).
 */
export function createReportModelCall(
  options: ReportModelCallOptions,
): { call: ModelCall; ledger: ReportModelCallLedger } {
  const limits: ReportModelLimits = { ...DEFAULT_MODEL_LIMITS, ...(options.limits ?? {}) };
  const spawnFn: SpawnFn = options.spawn ?? spawnReportModelHost;
  const sleep = options.sleep ?? sleepReal;
  const now = options.now ?? (() => new Date());
  const startedAt = Date.now();
  const ledger: ReportModelCallLedger = { invocations: 0, reusedShards: 0, attempts: 0, prompted: 0, wallMs: 0 };
  const useCache = options.shardCache !== false;
  // The role EVERY attempt of this call runs as. Resolved ONCE, here, so the argv and the manifest
  // record cannot disagree; `options.role` is the synthesis plan's own declaration, and the fallback
  // is this job's OWN role — ⛔ never another job's (that silent substitution is what the report
  // borrowed `task-worker` for until GOAL-923 S2).
  const role: string = options.role ?? REPORT_MODEL_ROLE;

  // ⛔ `job`/`role` are injected HERE, not at each call site: a per-attempt ledger written by five
  // different `record({…})` calls is five chances to forget the provenance the manifest exists to
  // carry (硬规则 9 — a rule enforced by remembering is not enforced).
  const record = (
    input: Omit<ModelCallRecord, "startedAt" | "endedAt" | "wallMs" | "job" | "role"> & { startedAt: string; endedAt: string; wallMs: number },
  ): void => {
    options.onRecord?.({ job: REPORT_MAP_REDUCE_JOB, role, ...input });
  };

  const call: ModelCall = async (request) => {
    if (options.cancelCheck?.() === true) throw new Error(REPORT_CANCELLED_MESSAGE);
    if (!options.hostArgv || options.hostArgv.length === 0) {
      // Fail closed by NAME: 「asked for Claude synthesis, no launcher host」 must never be
      // represented as a deterministic report (AC3).
      throw new Error(`report model call ${request.id}: ${options.hostUnavailableReason ?? "the report model host is not available"}`);
    }
    const inputKey = modelShardInputKey(options.snapshotId, request);
    const estimated = estimateTokens(request.prompt);

    if (useCache) {
      const shard = readModelShard(options.root, options.snapshotId, inputKey);
      if (shard.state === "ok" && shard.record) {
        // A cached answer is only a HIT when its citations still resolve against THIS request: a
        // shard written by an older/broken answer must be re-called, never replayed.
        const canonical = canonicalizeClaims(shard.record.claims, request);
        if (canonical.reason === null) {
          ledger.reusedShards += 1;
          const at = now().toISOString();
          record({
            callId: request.id,
            kind: request.kind,
            level: request.kind === "map" ? 0 : (request as ModelReduceRequest).level,
            attempt: 0,
            status: "reused",
            terminal: "REUSED",
            inputKey,
            startedAt: at,
            endedAt: at,
            wallMs: 0,
            promptChars: request.prompt.length,
            estimatedTokens: estimated,
            actualTokens: shard.record.actualTokens ?? null,
            servedModel: shard.record.servedModel ?? null,
            declaredModel: shard.record.declaredModel ?? null,
            launcher: null,
            claims: canonical.claims.length,
            reason: null,
          });
          return {
            claims: canonical.claims,
            // The cached call's own usage reading travels with it: a resumed run that reports
            // `actual:0/unavailable` would be a different fact about the same paid call.
            usage: { actualTokens: shard.record.actualTokens ?? null },
            servedModel: shard.record.servedModel ?? null,
            reused: true,
            invocations: 0,
            terminal: "ok",
            wallMs: 0,
            promptChars: request.prompt.length,
          } satisfies ModelAnswer;
        }
        record({
          callId: request.id,
          kind: request.kind,
          level: request.kind === "map" ? 0 : (request as ModelReduceRequest).level,
          attempt: 0,
          status: "failed",
          terminal: "SHARD_UNUSABLE",
          inputKey,
          startedAt: now().toISOString(),
          endedAt: now().toISOString(),
          wallMs: 0,
          promptChars: request.prompt.length,
          estimatedTokens: estimated,
          actualTokens: shard.record.actualTokens ?? null,
          servedModel: shard.record.servedModel ?? null,
          declaredModel: shard.record.declaredModel ?? null,
          launcher: null,
          claims: shard.record.claims.length,
          reason: `the cached shard's citations do not resolve (${canonical.reason}) — re-calling`,
        });
      }
      if (shard.state === "unreadable") {
        // An unreadable shard is NOT a miss: it is a corrupt cache entry, named. Calling again is
        // the only way forward, but the corruption stays visible in the ledger.
        record({
          callId: request.id,
          kind: request.kind,
          level: request.kind === "map" ? 0 : (request as ModelReduceRequest).level,
          attempt: 0,
          status: "failed",
          terminal: "SHARD_UNREADABLE",
          inputKey,
          startedAt: now().toISOString(),
          endedAt: now().toISOString(),
          wallMs: 0,
          promptChars: request.prompt.length,
          estimatedTokens: estimated,
          actualTokens: null,
          servedModel: null,
          declaredModel: null,
          launcher: null,
          claims: 0,
          reason: shard.reason,
        });
      }
    }

    const maxAttempts = Math.max(1, Math.floor(limits.retries) + 1);
    let lastTerminal = "UNKNOWN";
    let lastReason: string | null = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (options.cancelCheck?.() === true) throw new Error(REPORT_CANCELLED_MESSAGE);
      const wallUsed = Date.now() - startedAt;
      if (limits.maxWallMs > 0 && wallUsed > limits.maxWallMs) {
        const reason = `WALL_BUDGET_EXCEEDED: ${wallUsed}ms used of ${limits.maxWallMs}ms before ${request.id} (attempt ${attempt})`;
        record({
          callId: request.id,
          kind: request.kind,
          level: request.kind === "map" ? 0 : (request as ModelReduceRequest).level,
          attempt,
          status: "failed",
          terminal: "WALL_BUDGET_EXCEEDED",
          inputKey,
          startedAt: now().toISOString(),
          endedAt: now().toISOString(),
          wallMs: 0,
          promptChars: request.prompt.length,
          estimatedTokens: estimated,
          actualTokens: null,
          servedModel: null,
          declaredModel: null,
          launcher: null,
          claims: 0,
          reason,
        });
        throw new Error(`report model call ${request.id}: ${reason}`);
      }
      // ── WHICH PROMPT THIS ATTEMPT SENDS IS THE FAMILY'S DECISION (AC3/AC5) ──────────────────
      // A PARSE/PROVENANCE failure retries with `buildRepairPrompt` (the input changes, because a
      // byte-identical re-ask reproduces the same payload — measured three times at the same
      // offset). A TRANSPORT failure retries the SAME prompt (the defect is the machine, not the
      // text), and a terminal that is not retryable never reaches this line twice.
      const attemptPrompt =
        attempt === 1 || !needsRepairPrompt(lastTerminal)
          ? request.prompt
          : buildRepairPrompt(request, { attempt, terminal: lastTerminal, reason: lastReason });
      const argv = [
        ...options.hostArgv,
        "--root", options.root,
        "--call-id", request.id,
        "--kind", request.kind,
        "--level", String(request.kind === "reduce" ? (request as ModelReduceRequest).level : 0),
        "--role", role,
        "--max-turns", String(limits.maxTurns),
        "--timeout-ms", String(limits.timeoutMs),
        "--max-output-tokens", String(request.maxOutputTokens),
      ];
      const attemptStart = now();
      ledger.invocations += 1;
      ledger.attempts += 1;
      // The ACTUAL prompt sent (a repair attempt is longer by the repair block): recording the
      // original length here would make attempt 2's reading indistinguishable from attempt 1's.
      ledger.prompted += attemptPrompt.length;
      const r = await spawnFn(argv, {
        cwd: options.root,
        timeoutMs: limits.timeoutMs + HOST_PARENT_MARGIN_MS,
        stdinData: attemptPrompt,
      });
      const attemptEnd = now();
      const wallMs = Math.max(0, attemptEnd.getTime() - attemptStart.getTime());
      ledger.wallMs += wallMs;
      // ── TWO INDEPENDENT PATHS, ONE PER FAMILY (AC5) ────────────────────────────────────────
      // ⛔ NOT one `catch` that decides 「timeout or parse」 by regex: a transport failure never
      // produced a document to parse, and a parse failure always did. Each classifier reads only
      // its own input, so a change to one cannot silently reclassify the other's readings.
      const transport = classifyTransportFailure(r.error);
      const answer = transport ? null : parseHostAnswer(r.stdout);
      const answerReading = transport ?? classifyAnswerDocument(answer, r.stdout.length, r.stderr.length);
      // A schema-valid answer whose citations do not resolve is STILL a failed shard: it must not
      // be cached and must not be handed to the report (see `canonicalizeClaims`).
      const canonical = !transport && answer !== null && answer.ok === true && answerReading.terminal === "ok"
        ? canonicalizeClaims(answer.claims, request)
        : { claims: [] as Array<{ text: string; unitId?: string; claimId?: string }>, reason: null as string | null };
      const citationOk = canonical.reason === null;
      const terminal = citationOk ? answerReading.terminal : "CITATION_UNKNOWN";
      const reason = citationOk ? answerReading.reason : canonical.reason;
      const okShard = !transport && answer !== null && answer.ok === true && answerReading.terminal === "ok" && citationOk;
      lastTerminal = terminal;
      lastReason = reason;
      record({
        callId: request.id,
        kind: request.kind,
        level: request.kind === "map" ? 0 : (request as ModelReduceRequest).level,
        attempt,
        status: okShard ? "ok" : "failed",
        terminal,
        inputKey,
        startedAt: attemptStart.toISOString(),
        endedAt: attemptEnd.toISOString(),
        wallMs,
        promptChars: attemptPrompt.length,
        estimatedTokens: estimated,
        actualTokens: answer?.usage?.actualTokens ?? null,
        servedModel: answer?.servedModel ?? null,
        declaredModel: answer?.declaredModel ?? null,
        launcher: answer?.launcher ?? null,
        claims: answer?.claims?.length ?? 0,
        reason,
      });
      if (okShard && answer) {
        // The CANONICALISED claims are what the report gets and what the cache stores — the same
        // ids the next run will read back, so a replay cannot drift from the original call.
        const claims = canonical.claims;
        if (useCache) {
          const shardRecord: ModelShardRecord = {
            schema: "quay-report-model-shard/v1",
            snapshotId: options.snapshotId,
            inputKey,
            callId: request.id,
            kind: request.kind,
            level: request.kind === "map" ? 0 : (request as ModelReduceRequest).level,
            claims,
            servedModel: answer.servedModel ?? null,
            declaredModel: answer.declaredModel ?? null,
            actualTokens: answer.usage?.actualTokens ?? null,
            recordedAt: now().toISOString(),
          };
          writeModelShard(options.root, shardRecord);
        }
        return {
          claims,
          usage: { actualTokens: answer.usage?.actualTokens ?? null },
          servedModel: answer.servedModel ?? null,
          terminal: "ok",
          reused: false,
          invocations: 1,
          attempts: attempt,
          wallMs,
          promptChars: request.prompt.length,
          launcher: answer.launcher ?? null,
        } satisfies ModelAnswer;
      }
      if (!RETRYABLE_TERMINALS.has(terminal)) break;
      if (attempt < maxAttempts) await sleep(limits.retryBackoffMs);
    }
    throw new Error(`report model call ${request.id} failed after ${maxAttempts} attempt(s): ${lastTerminal}: ${lastReason ?? "no reason reported"}`);
  };

  return { call, ledger };
}

// ── THE RAW-TEXT CALLER (analyzer shards) ────────────────────────────────────────────────────
//
// `createReportModelCall` above decodes the launcher's answer as a CLAIM LIST — that is the claims
// report's reply shape, and forcing a domain answer through it would be exactly the 「把结构塞进
// claims 字符串」 encoding the domain contract refuses. An analyzer shard answers ONE JSON document
// with named fields, so this caller asks the SAME host for the model's TEXT (`--answer-mode raw`)
// and hands it to the analyzer's codec unchanged.
//
// ⛔ This is NOT a second transport and NOT a bypass of the host: it reuses the SAME host script,
// the SAME launcher/role resolution (the host resolves `launchArgv` from the workspace profile), the
// SAME configured role, limits, timeout margin and spawn. What changes is the ANSWER SHAPE the host
// judges — and that is the one thing the hosts's two callers legitimately disagree about.
//
// ── THE THREE READINGS A FAILED ATTEMPT MUST KEEP APART (硬规则 3b, 2026-12-30 refutation) ────
//   1. `HOST_UNAVAILABLE` — the host script was not found: NO process was started (`attempts: 0`).
//   2. `HOST_REJECTED`    — the host exited 2 (a usage error): it refused the ARGV before it built a
//                           launcher argv, so NO model was ever launched (`invocations: 0`).
//   3. `HOST_UNREADABLE`  — the host printed no answer document and exited for another reason: an
//                           invocation cannot be READ from that, so ⛔ neither 「a model ran」 nor
//                           「it did not」 is claimed (`invocations: 0`, and the reason names the
//                           exit status and the stderr tail).
// A document whose terminal is `LAUNCHER_UNAVAILABLE` is the same fact as (2) one layer later (the
// role/profile could not be resolved), while `RESULT_IS_ERROR`/`MAX_TURNS`/`TRUNCATED` mean a model
// DID run and its answer was bad — those keep `invocations: 1`. ⛔ And the process's EXIT STATUS is
// honoured: a document that says `ok` from a host that exited non-zero is `EXIT_NONZERO`.
export interface AnalyzerModelCallOptions {
  root: string;
  /** The launcher argv prefix (`resolveReportModelHostArgv`). `null` ⇒ the model path is unavailable. */
  hostArgv: string[] | null;
  hostUnavailableReason?: string | null;
  /** The configured ROLE the launcher runs as. Omitted ⇒ this job's own role. */
  role?: string | null;
  /** The RUN's own `synthesis.limits` (the claims path's identical seam) — omitted ⇒ the defaults,
   *  ⛔ never a private analyzer-only ceiling. */
  limits?: Partial<ReportModelLimits>;
  /** Test seam: defaults to `spawnReportModelHost`. */
  spawn?: SpawnFn | null;
  cancelCheck?: (() => boolean) | null;
  now?: () => Date;
  /** THE PRODUCER THIS RUN WAS ACCEPTED UNDER (task
   *  gap-domain-history-production-execution-binding). The host reports the launcher it built and the
   *  `--model` it asked for; an answer that came from a DIFFERENT producer is refused by name
   *  (`PRODUCER_DRIFT`) instead of being carried back as this run's reading — ⛔ B's answer is never
   *  stored under A's key. Omitted ⇔ no acceptance to compare against (never read as agreement). */
  expectedBinding?: AnalyzerModelBinding | null;
}

/** So a host that crashed mid-write still tells the operator WHAT it said on stderr. */
function stderrTail(stderr: string, max = 400): string | null {
  const text = String(stderr ?? "").trim();
  if (text === "") return null;
  return text.length <= max ? text : `…${text.slice(-max)}`;
}

/** The host terminals that name a failure BEFORE any launcher process existed: an unresolvable
 *  role/argv (`LAUNCHER_UNAVAILABLE`) or a launcher that could not be started (`SPAWN_ERROR`).
 *  ⛔ `TIMEOUT` is NOT here: it names a process that ran to its bound. */
const PRE_LAUNCH_HOST_TERMINALS = new Set(["LAUNCHER_UNAVAILABLE", "SPAWN_ERROR"]);

export function createAnalyzerModelCall(options: AnalyzerModelCallOptions): AnalyzerCall {
  const limits: ReportModelLimits = { ...DEFAULT_MODEL_LIMITS, ...(options.limits ?? {}) };
  const spawnFn: SpawnFn = options.spawn ?? spawnReportModelHost;
  const now = options.now ?? (() => new Date());
  const role: string = options.role ?? REPORT_MODEL_ROLE;
  // The host's own `--kind` vocabulary. An analyzer shard's `kind` is `"analyzer-shard"` (its shape
  // in the analyzer contract); the HOST selects its prompt/citation schema with map|reduce, so the
  // request carries which of the two this shard is. ⛔ Passing the analyzer's own kind token to the
  // host made it exit 2 before any launcher was built (measured 2026-12-30).
  const hostKind = (request: AnalyzerShardRequest): "map" | "reduce" => request.shardKind;
  return async (request: AnalyzerShardRequest): Promise<AnalyzerShardAnswer> => {
    if (options.cancelCheck?.() === true) throw new Error(REPORT_CANCELLED_MESSAGE);
    if (!options.hostArgv || options.hostArgv.length === 0) {
      // Fail closed BY NAME and ⛔ NOT as an invocation: no process was started, so the run may not
      // read this shard as a paid call — and may not read its absence as an empty answer either.
      return {
        text: null,
        attempts: 0,
        invocations: 0,
        reused: false,
        servedModel: null,
        terminal: "HOST_UNAVAILABLE",
        reason: options.hostUnavailableReason ?? "the report model host is not available",
      };
    }
    const argv = [
      ...options.hostArgv,
      "--root", options.root,
      "--call-id", request.id,
      "--kind", hostKind(request),
      // ⛔ The domain answer is the model's OWN text; the claims codec is not applied to it here or there.
      "--answer-mode", "raw",
      "--level", String(request.shardLevel),
      "--role", role,
      "--max-turns", String(limits.maxTurns),
      "--timeout-ms", String(limits.timeoutMs),
      "--max-output-tokens", String(request.maxOutputTokens),
    ];
    const r = await spawnFn(argv, { cwd: options.root, timeoutMs: limits.timeoutMs + HOST_PARENT_MARGIN_MS, stdinData: request.prompt });
    const transport = classifyTransportFailure(r.error);
    if (transport) {
      // A TIMEOUT names a process that ran to the bound; a SPAWN_ERROR names one that never started.
      return {
        text: null,
        attempts: 1,
        invocations: transport.terminal === "TIMEOUT" ? 1 : 0,
        reused: false,
        servedModel: null,
        terminal: transport.terminal,
        reason: transport.reason,
      };
    }
    const answer = parseHostAnswer(r.stdout);
    if (answer === null) {
      const rejected = r.status === 2;
      return {
        text: null,
        attempts: 1,
        invocations: 0,
        reused: false,
        servedModel: null,
        terminal: rejected ? "HOST_REJECTED" : "HOST_UNREADABLE",
        reason: rejected
          ? `the host refused its argv (exit 2) before building a launcher argv: ${stderrTail(r.stderr) ?? "no stderr"} — no model was launched`
          : `the host printed no ${REPORT_MODEL_CALL_SCHEMA} document (exit ${String(r.status)}): ${stderrTail(r.stderr) ?? "no stderr"} — an invocation cannot be read from this`,
      };
    }
    if (answer.terminal !== "ok") {
      // The host's own PRE-LAUNCH refusals: no role/argv could be built, or the launcher process
      // itself could not be started. Neither launched a model, so neither may read as an invocation.
      const launched = !PRE_LAUNCH_HOST_TERMINALS.has(answer.terminal);
      return {
        text: null,
        attempts: 1,
        invocations: launched ? 1 : 0,
        reused: false,
        servedModel: answer.servedModel ?? null,
        terminal: answer.terminal,
        reason: answer.reason ?? null,
      };
    }
    if (r.status !== null && r.status !== 0) {
      // The document says 「ok」 but the process did not: ⛔ the exit status is not decoration.
      return {
        text: null,
        attempts: 1,
        invocations: 1,
        reused: false,
        servedModel: answer.servedModel ?? null,
        terminal: "EXIT_NONZERO",
        reason: `the host reported ok but exited ${String(r.status)}: ${stderrTail(r.stderr) ?? "no stderr"}`,
      };
    }
    if (answer.answerMode !== "raw") {
      // A CLAIMS answer is not a domain answer. Joining its `claims[].text` would be the string
      // encoding the contract refuses, so this is a NAMED refusal, ⛔ never a reinterpretation.
      return {
        text: null,
        attempts: 1,
        invocations: 1,
        reused: false,
        servedModel: answer.servedModel ?? null,
        terminal: "SCHEMA_INVALID",
        reason: `the host judged this answer in ${JSON.stringify(answer.answerMode ?? "claims")} mode; an analyzer shard requires --answer-mode raw`,
      };
    }
    const text = typeof answer.rawAnswer === "string" ? answer.rawAnswer : null;
    if (text === null) {
      return {
        text: null,
        attempts: 1,
        invocations: 1,
        reused: false,
        servedModel: answer.servedModel ?? null,
        terminal: "NO_ANSWER_TEXT",
        reason: "the host reported ok without an answer text",
      };
    }
    // ── WHO ACTUALLY ANSWERED (task gap-domain-history-production-execution-binding) ─────────
    // The host reports the launcher it built and the `--model` alias it asked for. If those disagree
    // with the producer this run was ACCEPTED under, the bytes belong to another producer: the
    // attempt is a NAMED failure (so nothing is decoded, cached or published under the accepted
    // identity). ⛔ A host that reports neither is 「not evaluated」 — never read as agreement.
    const producerProblem = answerProducerProblem(options.expectedBinding ?? null, {
      launcher: typeof answer.launcher === "string" ? answer.launcher : null,
      declaredModel: typeof answer.declaredModel === "string" ? answer.declaredModel : null,
    });
    if (producerProblem !== null) {
      return {
        text: null,
        attempts: 1,
        invocations: 1,
        reused: false,
        servedModel: answer.servedModel ?? null,
        terminal: producerProblem.code,
        reason: producerProblem.reason,
      };
    }
    return {
      // ⛔ The COMPLETE returned bytes, unchanged (no trim, no re-serialisation): the runtime stores
      // them as the shard's `rawText`, which is what makes a replay a replay OF THE REPLY.
      text,
      attempts: 1,
      invocations: 1,
      reused: false,
      servedModel: answer.servedModel ?? null,
      usage: answer.usage && answer.usage.source === "launcher" ? { actualTokens: finiteNumberOrNull(answer.usage.actualTokens) } : null,
      terminal: "ok",
      reason: null,
    };
  };
}

/** The token reading a model-backed run publishes. Kept here so the service and the adapter cannot
 *  disagree about 「the launcher reported no usage」 (it is `unavailable`, never a fabricated 0). */
export function modelUsageReading(actualTokens: number | null, estimatedTokens: number | null): TokenReading {
  const actual = finiteNumberOrNull(actualTokens);
  return {
    actual,
    estimated: finiteNumberOrNull(estimatedTokens),
    unavailable: actual === null,
    reason: actual === null ? "the launcher reported no actual token usage for at least one call" : null,
    source: actual !== null ? "launcher" : estimatedTokens !== null ? "estimate" : "none",
  };
}
