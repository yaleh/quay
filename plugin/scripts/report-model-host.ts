#!/usr/bin/env node
// report-model-host.ts — ONE Claude map/reduce call for the full-history report
// (GOAL-920 S3; task gap-quay-report-claude-map-reduce-execution).
//
// ── WHY THIS SCRIPT EXISTS AT ALL (the defect it closes) ──────────────────────────────────────
// `quay report run` had a working plan, a deterministic reducer, citation verification and three
// delivery surfaces — but NO production model caller: the `ModelCall` seam was only ever supplied by
// tests, so every real run reported `modelCalls=0` and the report was the deterministic union of the
// extraction cache. A report that says 「no model was called」 is honest; a *product* whose only
// possible report is that one is not the feature GOAL-920 describes. This script is the missing
// production caller.
//
// ── WHERE IT SITS, AND WHY IT IS A SEPARATE PROCESS ───────────────────────────────────────────
// The report layer (`packages/quay/src/report/*`) must not import `plugin/**` (the reverse-edge
// ratchet, `plugin/scripts/import-graph-check.ts`, baseline `reverseEdges: 0`) and must not spawn a
// process (`plugin/test/quay-report-map-reduce-replay.test.mjs`, arm F). The launcher resolution,
// however, lives in `plugin/scripts/driver-runtime.ts` (`launchArgv` = the SINGLE construction point
// for 「which profile/model/launcher do we call」). The two constraints are reconciled the same way
// every other cross-layer call in this repo is: **a process boundary**. The report side spawns this
// script with the prompt on stdin; this script owns `launchArgv` + the launcher's `stream-json`
// parsing and answers with ONE JSON document. No second launcher implementation exists anywhere.
//
// ── THE FOUR THINGS A CALL MUST PROVE (each has an input that makes it false) ─────────────────
//   1. THE PROMPT WENT THROUGH STDIN — `-p` is the last argv element with NO value; the prompt is
//      written to the child's stdin. (A prompt in argv hits Linux `MAX_ARG_STRLEN` = 128 KiB; a
//      map batch is bounded by the planner's context budget, which is far larger.)
//   2. A RESULT WAS ACTUALLY PRODUCED — a missing `result` event is `NO_RESULT_EVENT`, never an
//      empty payload that a caller could cache as a real answer.
//   3. THE PAYLOAD MATCHES THE PROMPT'S SCHEMA — `{"claims":[{"text":…,"unitId"|"claimId":…}]}`.
//      Anything else is `SCHEMA_INVALID`, named, and never guessed at.
//   4. THE CALL IS NOT SILENTLY DEGRADED — `is_error`, `error_max_turns`, `stop_reason:"max_tokens"`,
//      an exit-less timeout and a truncated JSON object are FIVE distinct terminals (硬规则 3b: a
//      reader must be able to tell 「the model answered」 from 「the model was cut off」).
//
// ── WHAT IT DELIBERATELY DOES NOT DO ─────────────────────────────────────────────────────────
// ⛔ It does not validate citation *identity* (that a `unitId` is one of the batch's ids): that is the
// report layer's provenance authority (`executeWithModel` / `verifyClaims`). ⛔ It does not decide
// whether a report may be published, does not write any carrier, and keeps no state between calls —
// the caller owns retries, the shard cache and the run manifest.
//
// Usage (one call per process; the prompt is stdin, everything else is argv):
//   node --experimental-strip-types report-model-host.ts --root <ws> --call-id <id> --kind map|reduce
//        [--level N] [--max-turns N] [--timeout-ms N] [--role task-worker]
//        [--launch-root <dir>] [--json]
//   The JSON answer is written to stdout. Exit 0 = a well-formed reading (ok true OR false);
//   2 = usage error / unreadable argv (⛔ never conflated with a call that ran and failed).

import fs from "node:fs";
import path from "node:path";
import { launchArgv, runAsync, resolveKernelPluginRoot } from "./driver-runtime.ts";
import { isDirectEntrySafe, flagValue } from "./gate-script-base.ts";
// The `--model` probe has exactly ONE home in plugin/scripts (routine-engine-module-loader's
// `requestedModelFromArgv`, pinned by gap-routine-semantic-dedup-scan-requested-model-byte-identical).
// ⛔ A private copy here is the byte-identical-duplication defect that test exists to stop.
import { requestedModelFromArgv } from "./routine-engine-module-loader.ts";
// The bounded-stream recorder has ONE home (semantic-dedup-scan `tail-truncation-pair`): this file's
// private `tail` was byte-identical to open-semantic-discovery-routine's `boundedTail`. ⛔ A private
// copy here is exactly the duplication defect that finding named — import the pair instead.
import { boundedTail } from "./stream-text-lib.ts";
// The role name has ONE home (GOAL-923 S1/S2): the module `profiles-role-coverage-check.ts` unions
// into its REQUESTED set, so a carrier that does not declare it goes RED instead of letting the
// report silently dispatch under another job's identity. ⛔ A second string literal here is the
// drift the coverage checker cannot see. (Static literal — `coreSrcAliasPlugin` inlines it into the
// shipped bundle, the same way `task-semantic-routine.ts` acquires it.)
import { REPORT_MAP_REDUCE_JOB, REPORT_SYNTHESIZER_ROLE } from "../../packages/quay/src/core/profile-roles.ts";
// The ONE "finite number, else null" narrowing (kernel leaf, finding `number-narrower-fifteen-sites`).
import { finiteNumberOrNull as num } from "../../packages/quay/src/kernel/finite-number.ts";

export const REPORT_MODEL_CALL_SCHEMA = "quay-report-model-call/v1";
/** The profile ROLE this call resolves through: `report-synthesizer` (GOAL-923 S2), inheriting
 *  `llm-default`. The report is a batch synthesis job — one shot, no tools, no session persistence —
 *  so it has its OWN role rather than borrowing the task-execution one (`task-worker`), which made
 *  the run ledger unable to tell a report call from a dispatched worker. */
export const REPORT_MODEL_ROLE: string = REPORT_SYNTHESIZER_ROLE;
/** One turn: `--tools ""` leaves the model nothing to call. A second turn is allowed for a model that
 *  emits a thinking block first; beyond that the call is `MAX_TURNS`. */
export const REPORT_MODEL_MAX_TURNS = 2;
export const REPORT_MODEL_TIMEOUT_MS = 300_000;
/** Slack the PARENT adds on top of the child's own timeout, so the child's named terminal
 *  (`TIMEOUT`, with stderr) wins over the parent's blunter kill (硬规则 3b: name the cause). */
export const REPORT_MODEL_PARENT_MARGIN_MS = 30_000;

/** The launcher's own argv builder (`launchArgv`) — injected so the tests never need a real profile. */
export type ReportModelLaunch = (role: string, prompt: string, root: string, opts?: Record<string, unknown>) => string[];

/** The bounded spawn primitive (`runAsync`) — injected so the tests never spawn anything. */
export type ReportModelRunner = (
  argv: string[],
  opts: { timeoutMs: number; collectStderr?: boolean; stdinData?: string },
) => Promise<{ status: number | null; stdout: string; stderr: string; error: Error | null }>;

export type ReportModelTerminal =
  | "ok"
  | "NO_RESULT_EVENT"
  | "RESULT_IS_ERROR"
  | "MAX_TURNS"
  | "TRUNCATED"
  | "PAYLOAD_NOT_JSON"
  | "PAYLOAD_UNPARSEABLE"
  | "SCHEMA_INVALID"
  | "EXIT_NONZERO"
  | "TIMEOUT"
  | "SPAWN_ERROR"
  | "LAUNCHER_UNAVAILABLE"
  | "NO_ANSWER_TEXT";

/**
 * ── WHAT THE ANSWER MUST BE (two callers, two answer shapes, ONE host) ───────────────────────
 *
 * `claims` (the DEFAULT, byte-for-byte the original): the answer is
 * `{"claims":[{"text":…,"unitId"|"claimId"|"unitIndex"|"claimIndex":…}]}` — the claims report's
 * shape, judged here against that schema.
 *
 * `raw`: the answer is the MODEL'S OWN TEXT, carried through unchanged. The domain-history
 * analyzers answer ONE JSON DOCUMENT with named typed fields, and forcing that document through the
 * claims codec was a boundary defect measured on 2026-12-30: a valid recorded domain unit answer
 * reached `parseReportModelStream` and was refused `SCHEMA_INVALID` (「the payload has no claims
 * array」). The alternative — hiding the document inside `claims[].text` — is exactly the
 * string-encoding the domain contract refuses, so the answer shape is what has to change, not the
 * payload.
 *
 * ⛔ `raw` is NOT 「no validation」. The host still proves the four things a call must prove
 * (a result event, no `is_error`, no turn/token truncation, some answer text) and reports each
 * failure by its OWN terminal; the SHAPE judgment belongs to the caller's codec (the domain
 * analyzer's strict whole-reply decoder), which is the only layer that knows the domain schema.
 * ⛔ And `raw` does not touch the claims path: with no `--answer-mode`, every existing reading of
 * this host is unchanged.
 */
export type ReportModelAnswerMode = "claims" | "raw";

export interface ReportModelClaim {
  text: string;
  unitId?: string;
  claimId?: string;
  /** ── THE REPAIR SHAPE (task gap-report-map-call-output-reliability AC4) ────────────────────
   *  The 0-based POSITION of the unit/claim in the request's own list. A model that cites by
   *  position cannot FABRICATE an id: the id is resolved by the adapter against the request IT
   *  built, so an in-range index names exactly one real unit by construction, and an out-of-range
   *  index is a NAMED terminal rather than a re-pointed claim.
   *
   *  ⛔ This is not a second provenance authority. The id a claim ends up carrying is always one
   *  the request named; the index is only a way to say WHICH. Id-shaped answers (`unitId`/
   *  `claimId`) remain accepted — they are the original shape, and the shard cache replays them. */
  unitIndex?: number;
  claimIndex?: number;
}

export interface ReportModelUsage {
  /** input+output as the launcher reported them, or null when it reported no usage at all. */
  actualTokens: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadInputTokens: number | null;
  cacheCreationInputTokens: number | null;
  costUsd: number | null;
  /** `launcher` ⇔ at least one token count came off the stream; `none` ⇔ nothing was reported. */
  source: "launcher" | "none";
}

export interface ReportModelHostRequest {
  callId: string;
  kind: "map" | "reduce";
  /** Which ANSWER SHAPE this call accepts. Omitted ⇒ `claims` (the original, unchanged path). */
  answerMode?: ReportModelAnswerMode;
  level: number;
  prompt: string;
  maxOutputTokens: number;
  maxTurns: number;
  timeoutMs: number;
  role: string;
}

export interface ReportModelHostResult {
  schema: typeof REPORT_MODEL_CALL_SCHEMA;
  ok: boolean;
  callId: string;
  kind: "map" | "reduce";
  /** The mode this answer was judged under (`claims` when the caller named none). */
  answerMode: ReportModelAnswerMode;
  level: number;
  claims: ReportModelClaim[];
  /** The model's answer TEXT, byte-for-byte, in `raw` mode. `null` in `claims` mode (there the
   *  answer IS the claim array) and whenever no answer text was produced. ⛔ Never trimmed: a
   *  caller that replays these bytes must get the same bytes back. */
  rawAnswer: string | null;
  /** The model the launcher reported SERVING this call (init/assistant/modelUsage) — null when it
   *  reported none. ⛔ Never substituted with the declared `--model` alias: alias ≠ served model. */
  servedModel: string | null;
  /** The `--model` value in the argv we actually spawned (the ALIAS). Kept apart on purpose. */
  declaredModel: string | null;
  usage: ReportModelUsage;
  turns: number | null;
  stopReason: string | null;
  terminal: ReportModelTerminal;
  reason: string | null;
  launcher: string | null;
  /** The argv actually spawned. The prompt is absent BY CONSTRUCTION (it travels on stdin), so this
   *  can be recorded verbatim without elision. */
  argv: string[];
  promptChars: number;
  promptViaStdin: true;
  wallMs: number;
  stdoutBytes: number;
  stderrTail: string | null;
}

export interface ParsedStream {
  terminal: ReportModelTerminal;
  reason: string | null;
  claims: ReportModelClaim[];
  /** The model's answer text in `raw` mode (`null` in `claims` mode) — the complete returned
   *  string, not a re-serialisation of a parsed payload. */
  rawAnswer: string | null;
  servedModel: string | null;
  usage: ReportModelUsage;
  turns: number | null;
  stopReason: string | null;
  resultEventPresent: boolean;
}

/** The first balanced `{…}` slice of a text (a model that wrapped its JSON in prose still yields its
 *  own object; nothing is synthesised or repaired).
 *
 *  ⛔ ONE PLUGIN HOME (architecture-analysis finding `first-json-object-byte-identical-in-3-files`,
 *  routine `architecture-analysis`, runId `architecture-analysis-1797679467587`): this is the plugin
 *  implementation. `task-semantic-routine.ts` imports it instead of carrying its own copy — do not
 *  re-inline it there.
 *  ⛔ MIRROR: `packages/quay/src/semantic/task-semantic-service.ts::firstJsonObject` — SAME algorithm,
 *  separate home (plugin/scripts is laid into consumer workspaces where `packages/quay/src` may not
 *  exist, so the pair can never share an import). Change one and the other MUST follow;
 *  `plugin/test/first-json-object-mirror.test.mjs` pins both to one fixture set and arms a
 *  negative control, so a drift between the homes goes red. */
export function firstJsonObject(text: string): string | null {
  const s = String(text ?? "");
  const start = s.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < s.length; i += 1) {
    const ch = s[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return s.slice(start, i + 1);
    }
  }
  return null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

function emptyUsage(): ReportModelUsage {
  return { actualTokens: null, inputTokens: null, outputTokens: null, cacheReadInputTokens: null, cacheCreationInputTokens: null, costUsd: null, source: "none" };
}

/** The stream's JSON event objects, in emission order. ONE reader for both consumers (this host's
 *  own answer parse and `task-semantic-routine.ts#readModelStream`): a second line-splitting copy
 *  is a second definition of 「what the launcher emitted」 (硬规则 5b). Non-JSON lines and JSON that
 *  is not an object are not events (a torn write must not become a fabricated event). */
export function streamEvents(stdout: string): Array<Record<string, unknown>> {
  const events: Array<Record<string, unknown>> = [];
  for (const line of String(stdout ?? "").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) events.push(parsed as Record<string, unknown>);
    } catch {
      // A non-JSON line is not an event; the terminal is decided by what IS there.
    }
  }
  return events;
}

/** The served model, read off the stream in DECREASING order of authority:
 *   `result.modelUsage` keys (what the gateway actually billed) → the last `assistant.message.model`
 *   → the `system/init` `model` field. ⛔ Never the argv's `--model` alias.
 *
 *  ⛔ Exported because this is the repo's ONE implementation of 「what model really answered」:
 *  the semantic routine's stream reader calls it too, so the two planes cannot disagree. */
export function servedModelOf(events: ReadonlyArray<Record<string, unknown>>): string | null {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const evt = events[i];
    if (evt.type !== "result") continue;
    const modelUsage = evt.modelUsage;
    if (modelUsage && typeof modelUsage === "object" && !Array.isArray(modelUsage)) {
      const names = Object.keys(modelUsage as Record<string, unknown>);
      if (names.length > 0) return names[0];
    }
  }
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const evt = events[i];
    if (evt.type !== "assistant") continue;
    const message = evt.message as { model?: unknown } | undefined;
    const name = str(message?.model);
    if (name) return name;
  }
  for (const evt of events) {
    if (evt.type === "system" && evt.subtype === "init") {
      const name = str(evt.model);
      if (name) return name;
    }
  }
  return null;
}

/**
 * Read the launcher's `stream-json` output into the ONE answer this call may have.
 *
 * Every rejection below is a DIFFERENT terminal, because they need different operator action:
 * `NO_RESULT_EVENT` (the launcher never finished a turn) / `RESULT_IS_ERROR` (it reported a failure)
 * / `MAX_TURNS` (it ran out of turns) / `TRUNCATED` (the budget cut the answer) / `PAYLOAD_*` (the
 * model did not answer in the required shape).
 */
export function parseReportModelStream(
  stdout: string,
  request: Pick<ReportModelHostRequest, "kind" | "maxTurns"> & { answerMode?: ReportModelAnswerMode },
): ParsedStream {
  const events = streamEvents(stdout);
  const answerMode: ReportModelAnswerMode = request.answerMode ?? "claims";

  let turns: number | null = null;
  let stopReason: string | null = null;
  let isError = false;
  let resultSubtype: string | null = null;
  let resultText: string | null = null;
  let resultEventPresent = false;
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  let cacheRead: number | null = null;
  let cacheCreation: number | null = null;
  let costUsd: number | null = null;
  let assistantText: string | null = null;
  let assistantStop: string | null = null;

  for (const evt of events) {
    if (evt.type === "assistant") {
      const message = evt.message as { content?: Array<{ type?: string; text?: string }>; stop_reason?: unknown } | undefined;
      const texts = (message?.content ?? [])
        .filter((c) => c && c.type === "text" && typeof c.text === "string")
        .map((c) => c.text as string);
      if (texts.length > 0) assistantText = texts.join("\n");
      const s = str(message?.stop_reason);
      if (s) assistantStop = s;
      continue;
    }
    if (evt.type !== "result") continue;
    resultEventPresent = true;
    turns = num(evt.num_turns) ?? turns;
    stopReason = str(evt.stop_reason) ?? stopReason;
    resultSubtype = str(evt.subtype) ?? resultSubtype;
    isError = evt.is_error === true;
    if (typeof evt.result === "string") resultText = evt.result;
    costUsd = num(evt.total_cost_usd) ?? costUsd;
    const usage = evt.usage as Record<string, unknown> | undefined;
    if (usage && typeof usage === "object") {
      inputTokens = num(usage.input_tokens) ?? inputTokens;
      outputTokens = num(usage.output_tokens) ?? outputTokens;
      cacheRead = num(usage.cache_read_input_tokens) ?? cacheRead;
      cacheCreation = num(usage.cache_creation_input_tokens) ?? cacheCreation;
    }
  }

  const usage: ReportModelUsage =
    inputTokens === null && outputTokens === null
      ? emptyUsage()
      : {
          actualTokens: (inputTokens ?? 0) + (outputTokens ?? 0),
          inputTokens,
          outputTokens,
          cacheReadInputTokens: cacheRead,
          cacheCreationInputTokens: cacheCreation,
          costUsd,
          source: "launcher",
        };

  const base = {
    claims: [] as ReportModelClaim[],
    rawAnswer: null as string | null,
    servedModel: servedModelOf(events),
    usage,
    turns,
    stopReason,
    resultEventPresent,
  };

  if (!resultEventPresent) {
    return { ...base, terminal: "NO_RESULT_EVENT", reason: "the launcher emitted no `result` event (no turn completed)" };
  }
  if (isError) {
    const terminal: ReportModelTerminal = resultSubtype && resultSubtype.includes("max_turns") ? "MAX_TURNS" : "RESULT_IS_ERROR";
    return { ...base, terminal, reason: `the launcher reported is_error=true (subtype ${JSON.stringify(resultSubtype)})` };
  }
  if (resultSubtype && resultSubtype.startsWith("error")) {
    const terminal: ReportModelTerminal = resultSubtype.includes("max_turns") ? "MAX_TURNS" : "RESULT_IS_ERROR";
    return { ...base, terminal, reason: `the launcher reported subtype ${JSON.stringify(resultSubtype)}` };
  }
  if (turns !== null && turns > request.maxTurns) {
    return { ...base, terminal: "MAX_TURNS", reason: `the call used ${turns} turn(s) > the ${request.maxTurns} allowed` };
  }
  if (stopReason === "max_tokens" || assistantStop === "max_tokens") {
    return { ...base, terminal: "TRUNCATED", reason: 'stop_reason "max_tokens": the answer was cut off' };
  }

  // The answer text: the `result` event's own `result`, else the last assistant text. The result
  // event is REQUIRED above, so this fallback only matters when `result` is not a string.
  const body = resultText ?? assistantText;
  // ── RAW MODE STOPPING HERE IS THE POINT ──────────────────────────────────────────────────────
  // Everything above is about 「did a turn complete, and was it cut off」 — facts this host owns.
  // What the text MEANS is the caller's schema, and the domain analyzer's codec judges it strictly
  // (whole-object only, `answer-malformed-json` / `answer-truncated` / `answer-wrong-shard` …).
  // ⛔ So `raw` hands the text back UNCHANGED — no trim, no brace-slicing, no re-serialisation:
  // the bytes the model produced are the bytes the caller replays.
  if (answerMode === "raw") {
    if (body === null || body === "") {
      return {
        ...base,
        terminal: "NO_ANSWER_TEXT",
        reason: body === null ? "the launcher completed a turn with no answer text" : "the launcher completed a turn with an EMPTY answer text",
      };
    }
    return { ...base, rawAnswer: body, terminal: "ok", reason: null };
  }
  if (body === null) {
    return { ...base, terminal: "SCHEMA_INVALID", reason: "the result event carried no text and no assistant text was seen" };
  }
  const slice = firstJsonObject(body);
  if (slice === null) {
    const looksCut = body.includes("{") && !body.includes("}");
    return {
      ...base,
      terminal: looksCut ? "TRUNCATED" : "PAYLOAD_NOT_JSON",
      reason: looksCut ? "the answer text contains an unterminated JSON object (truncated)" : "no balanced JSON object in the result text",
    };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(slice);
  } catch (e) {
    return { ...base, terminal: "PAYLOAD_UNPARSEABLE", reason: `the JSON object does not parse: ${(e as Error).message}` };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ...base, terminal: "SCHEMA_INVALID", reason: "the payload is not a JSON object" };
  }
  const rawClaims = (payload as Record<string, unknown>).claims;
  if (!Array.isArray(rawClaims)) {
    return { ...base, terminal: "SCHEMA_INVALID", reason: 'the payload has no `claims` array' };
  }
  const idField = request.kind === "map" ? "unitId" : "claimId";
  const indexField = request.kind === "map" ? "unitIndex" : "claimIndex";
  const claims: ReportModelClaim[] = [];
  for (const raw of rawClaims) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { ...base, terminal: "SCHEMA_INVALID", reason: "a claim entry is not an object" };
    }
    const rec = raw as Record<string, unknown>;
    const text = typeof rec.text === "string" ? rec.text.trim() : "";
    const id = rec[idField];
    const index = rec[indexField];
    if (text === "") return { ...base, terminal: "SCHEMA_INVALID", reason: `a claim entry has no text (${idField}=${JSON.stringify(id ?? null)} ${indexField}=${JSON.stringify(index ?? null)})` };
    // ── TWO CITATION SHAPES, EACH VALIDATED BY TYPE (硬规则 3b) ─────────────────────────────
    // The POSITION shape is checked here only for TYPE (`0`, `1`, …): its RANGE is the adapter's,
    // because only the adapter holds the request's list. Handing the host a range check would mean
    // passing it a copy of the list — a second source of truth for 「which ids exist」.
    if (index !== undefined && index !== null) {
      if (typeof index !== "number" || !Number.isInteger(index) || index < 0) {
        return { ...base, terminal: "SCHEMA_INVALID", reason: `a claim entry has a ${indexField} that is not a 0-based integer (${indexField}=${JSON.stringify(index)})` };
      }
      claims.push({ text, [indexField]: index } as ReportModelClaim);
      continue;
    }
    if (typeof id !== "string" || id.trim() === "") {
      return { ...base, terminal: "SCHEMA_INVALID", reason: `a claim entry has neither an ${indexField} nor a ${idField}` };
    }
    claims.push({ text, [idField]: id.trim() } as ReportModelClaim);
  }
  return { ...base, claims, terminal: "ok", reason: null };
}

/**
 * Build the argv ONE call runs with. `-p` carries NO value (the prompt travels on stdin); every extra
 * flag is spliced BEFORE it, so `-p` is the argv's last element — the invariant `launchArgv`'s own
 * `promptViaStdin` contract states.
 */
export function buildReportModelArgv(
  launch: ReportModelLaunch,
  request: Pick<ReportModelHostRequest, "prompt" | "maxTurns" | "role">,
  launchRoot: string,
): { argv: string[]; stdin: string } {
  // ⛔ prompt "" with `promptViaStdin`: the prompt must not appear in argv at all (MAX_ARG_STRLEN).
  const argv = launch(request.role, "", launchRoot, { promptViaStdin: true });
  if (argv.length === 0 || argv[argv.length - 1] !== "-p") {
    throw new Error(`report model host: the launcher argv does not end with "-p" (got ${JSON.stringify(argv.slice(-2))}) — prompt-on-stdin is not supported by this launcher`);
  }
  const extra = [
    "--tools", "",
    "--disable-slash-commands",
    "--no-session-persistence",
    "--strict-mcp-config",
    "--max-turns", String(request.maxTurns),
    "--output-format", "stream-json",
    "--verbose",
  ];
  argv.splice(argv.length - 1, 0, ...extra);
  return { argv, stdin: request.prompt };
}

/**
 * WHY a call produced no argv — with the role-undeclared case NAMED.
 *
 * `launchArgv` fails for two different reasons that an operator must be able to tell apart:
 *   ① the carrier does not declare this role (`role not found: "report-synthesizer" — …`) — a
 *      CONFIGURATION fact, fixed by declaring the role (or by `quay init --profiles-only`);
 *   ② the launcher shape is unusable (no `-p`, empty launcher/name) — a BUG in the argv contract.
 * Both are `LAUNCHER_UNAVAILABLE`, but only ① is the GOAL-923 S2 failure the report must name
 * (`ROLE_UNDECLARED`), so a reader can never mistake it for 「the model answered nothing」.
 */
function launcherUnavailableReason(
  e: unknown,
  request: Pick<ReportModelHostRequest, "role">,
  launchRoot: string | null,
): string {
  const message = e instanceof Error ? e.message : String(e);
  if (!/role not found/i.test(message)) return message;
  return `ROLE_UNDECLARED: role "${request.role}" (job "${REPORT_MAP_REDUCE_JOB}") could not be resolved from ${launchRoot ? path.join(launchRoot, ".quay", "profiles.yml") : "the workspace's .quay/profiles.yml"} — ${message}; ⛔ no fallback role is tried`;
}

export interface RunReportModelHostOptions {
  root: string;
  request: ReportModelHostRequest;
  /** Test seam: the launcher argv builder. Defaults to the production `launchArgv`. */
  launch?: ReportModelLaunch | null;
  /** Test seam: the spawn primitive. Defaults to the production `runAsync`. */
  run?: ReportModelRunner | null;
  /** Where the launcher's profile (`profiles.yml`) and `--settings` live. Defaults to `root` when
   *  that workspace ships its own profile, else the kernel plugin root (same fallback shape as
   *  `quay-launch.sh`: a workspace that carries no launcher profile still runs the shipped one). */
  launchRoot?: string | null;
  now?: () => number;
}

export function resolveLaunchRoot(root: string): string {
  if (fs.existsSync(path.join(root, ".quay", "profiles.yml"))) return root;
  return resolveKernelPluginRoot();
}

/** Run ONE call end to end. Never throws for a call that ran and failed — the terminal carries it. */
export async function runReportModelHost(options: RunReportModelHostOptions): Promise<ReportModelHostResult> {
  const now = options.now ?? (() => Date.now());
  const request = options.request;
  const answerMode: ReportModelAnswerMode = request.answerMode ?? "claims";
  const started = now();
  const base = {
    schema: REPORT_MODEL_CALL_SCHEMA as typeof REPORT_MODEL_CALL_SCHEMA,
    callId: request.callId,
    kind: request.kind,
    answerMode,
    level: request.level,
    claims: [] as ReportModelClaim[],
    rawAnswer: null as string | null,
    servedModel: null as string | null,
    declaredModel: null as string | null,
    usage: emptyUsage(),
    turns: null as number | null,
    stopReason: null as string | null,
    launcher: null as string | null,
    argv: [] as string[],
    promptChars: request.prompt.length,
    promptViaStdin: true as const,
    stdoutBytes: 0,
    stderrTail: null as string | null,
  };
  let built: { argv: string[]; stdin: string };
  let launchRootUsed: string | null = null;
  try {
    const launch = options.launch ?? (launchArgv as unknown as ReportModelLaunch);
    const launchRoot = options.launchRoot ?? resolveLaunchRoot(options.root);
    launchRootUsed = launchRoot;
    built = buildReportModelArgv(launch, request, launchRoot);
  } catch (e) {
    // No argv ⇒ no call was made. `LAUNCHER_UNAVAILABLE` is NOT 「the model failed」 (硬规则 3b).
    // ⛔ A role the carrier does not declare is a NAMED, distinguishable failure: `launchArgv`/
    // `resolveRole` throw `role not found: "<role>"`, and without this prefix the run's error reads
    // like a generic launcher problem — the operator could not tell 「the carrier lost the role」
    // from 「the launcher is missing」. ⛔ The prefix is NOT a fallback: no other role is tried.
    return { ...base, ok: false, terminal: "LAUNCHER_UNAVAILABLE", reason: launcherUnavailableReason(e, request, launchRootUsed), wallMs: now() - started };
  }
  const run = options.run ?? (runAsync as unknown as ReportModelRunner);
  const r = await run(built.argv, { timeoutMs: request.timeoutMs, collectStderr: true, stdinData: built.stdin });
  const wallMs = now() - started;
  const stderr = boundedTail(r.stderr, 4_000);
  // The ALIAS the launcher was asked for, read through the ONE shared probe (the argv we spawned is
  // handed back to it verbatim, so the reading is of THIS call's argv, not of a re-derived one).
  const declaredModel = requestedModelFromArgv(() => built.argv, launchRootUsed ?? options.root, request.maxTurns);
  const withArgv = { ...base, argv: built.argv, launcher: built.argv[0] ?? null, declaredModel, stdoutBytes: r.stdout.length, stderrTail: stderr.tail === "" ? null : stderr.tail };
  if (r.error) {
    const timedOut = /timeout/i.test(r.error.message);
    return { ...withArgv, ok: false, terminal: timedOut ? "TIMEOUT" : "SPAWN_ERROR", reason: r.error.message, wallMs };
  }
  const parsed = parseReportModelStream(r.stdout, request);
  const ok = parsed.terminal === "ok" && (r.status === null || r.status === 0);
  return {
    ...withArgv,
    ok,
    claims: parsed.claims,
    rawAnswer: parsed.rawAnswer,
    servedModel: parsed.servedModel,
    usage: parsed.usage,
    turns: parsed.turns,
    stopReason: parsed.stopReason,
    terminal: ok ? "ok" : parsed.terminal === "ok" ? "EXIT_NONZERO" : parsed.terminal,
    reason: ok ? null : parsed.reason ?? `the launcher exited ${String(r.status)}`,
    wallMs,
  };
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────
const USAGE = `Usage: node --experimental-strip-types report-model-host.ts --root <ws> --call-id <id> --kind <map|reduce> [options]

ONE Claude map/reduce call for the quay full-history report. The PROMPT is read from stdin; every
other input is an argv flag. The answer is ONE JSON document (\`quay-report-model-call/v1\`) on stdout.

Options:
  --root <dir>          Workspace root the call is made for (child cwd + launcher profile lookup).
  --launch-root <dir>   Where profiles.yml/--settings live (default: <root> when it ships
                        .quay/profiles.yml, else the kernel plugin root).
  --call-id <id>        The plan's batch id (map) or reduce item id — echoed back.
  --kind <map|reduce>   Which prompt schema the answer must satisfy (unitId vs claimId).
  --answer-mode <claims|raw>
                        \`claims\` (default): the answer must be {"claims":[…]}.
                        \`raw\`: the answer is the model's OWN text, returned verbatim in
                        \`rawAnswer\` and judged by the CALLER's codec (the domain analyzers'
                        strict whole-reply decoder) — ⛔ no claims requirement, no trimming.
  --level <n>           Reduce level (0 for map). Default 0.
  --max-turns <n>       Turn ceiling; a call that exceeds it is MAX_TURNS. Default ${REPORT_MODEL_MAX_TURNS}.
  --timeout-ms <n>      Per-call wall bound (SIGKILL). Default ${REPORT_MODEL_TIMEOUT_MS}.
  --role <kind>         Profile kind to launch through. Default ${REPORT_MODEL_ROLE}.
  --binding-only        Resolve the ROLE's launcher argv and report it, ⛔ launching NO model.
                        Used to bind a run's shard-cache identity to the producer it will really
                        use (task gap-domain-history-production-execution-binding): the printed
                        \`argv\` is what a real call would spawn, and \`declaredModel\` is its
                        \`--model\` alias. No stdin is read, no process is started.
  --json                Accepted for symmetry (the answer is always JSON).
  --help | -h           Print this usage, exit 0.

Exit codes: 0 = a well-formed reading (ok true OR false); 2 = usage error (unreadable argv).`;

/** A usage error whose message was ALREADY written to stderr by its thrower — the entry catch must
 *  not print it a second time. It exists because `intFlag` is called from inside an argument list,
 *  where `return` would return from the arrow rather than from `main`. */
class UsageError extends Error {}

async function main(): Promise<void> {
  const argv = process.argv;
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(USAGE + "\n");
    return;
  }
  // ── THE BINDING PROBE (task gap-domain-history-production-execution-binding) ───────────────
  // Resolve WHAT WOULD RUN and print it, without running it. This is the ONE place a run's producer
  // identity can be read honestly: `launchArgv` is the single construction point for
  // 「which launcher/model do we call」, so a second parser elsewhere would be a second resolution
  // that could disagree with the process this host actually spawns. No stdin is read and no
  // launcher process is started — a plan/acceptance probe must cost zero model calls.
  if (argv.includes("--binding-only")) {
    const probeRoot = path.resolve(flagValue(argv, "--root") ?? process.cwd());
    const probeRole = flagValue(argv, "--role") ?? REPORT_MODEL_ROLE;
    const launchRoot = flagValue(argv, "--launch-root") ?? resolveLaunchRoot(probeRoot);
    const probeBase = {
      schema: REPORT_MODEL_CALL_SCHEMA,
      callId: "binding-only",
      kind: "map",
      answerMode: "binding",
      level: 0,
      role: probeRole,
      claims: [] as ReportModelClaim[],
      rawAnswer: null as string | null,
      servedModel: null as string | null,
      declaredModel: null as string | null,
      usage: emptyUsage(),
      turns: null as number | null,
      stopReason: null as string | null,
      launcher: null as string | null,
      argv: [] as string[],
      promptChars: 0,
      promptViaStdin: true as const,
      wallMs: 0,
      stdoutBytes: 0,
      stderrTail: null as string | null,
    };
    let probeArgv: string[];
    try {
      probeArgv = buildReportModelArgv(
        launchArgv as unknown as ReportModelLaunch,
        { prompt: "", maxTurns: 1, role: probeRole },
        launchRoot,
      ).argv;
    } catch (e) {
      // ⛔ A role the carrier does not declare is NAMED, and NO launcher was resolved: the caller
      // reads `unresolved`, never 「an empty argv that happens to match everyone」.
      process.stdout.write(JSON.stringify({
        ...probeBase,
        ok: false,
        terminal: "LAUNCHER_UNAVAILABLE",
        reason: launcherUnavailableReason(e, { role: probeRole }, launchRoot),
      }) + "\n");
      return;
    }
    process.stdout.write(JSON.stringify({
      ...probeBase,
      ok: true,
      terminal: "ok",
      argv: probeArgv,
      launcher: probeArgv[0] ?? null,
      declaredModel: requestedModelFromArgv(() => probeArgv, launchRoot, 1),
    }) + "\n");
    return;
  }
  const root = flagValue(argv, "--root") ?? process.cwd();
  const callId = flagValue(argv, "--call-id");
  const kind = flagValue(argv, "--kind");
  // An UNKNOWN mode is a usage error, ⛔ never a silent fall back to `claims`: a caller that asked
  // for raw text and got the claims codec would be told its domain answer had 「no claims array」,
  // which is true and useless. Same for the reverse.
  const answerModeFlag = flagValue(argv, "--answer-mode");
  const answerMode: ReportModelAnswerMode = answerModeFlag === undefined ? "claims" : (answerModeFlag as ReportModelAnswerMode);
  if (answerMode !== "claims" && answerMode !== "raw") {
    process.stderr.write(`report-model-host: --answer-mode requires "claims" or "raw" (got ${JSON.stringify(answerModeFlag)})\n` + USAGE + "\n");
    process.exitCode = 2;
    return;
  }
  if (!callId || (kind !== "map" && kind !== "reduce")) {
    process.stderr.write("report-model-host: --call-id and --kind <map|reduce> are required\n" + USAGE + "\n");
    process.exitCode = 2;
    return;
  }
  const intFlag = (name: string, dflt: number, min = 1): number => {
    const raw = flagValue(argv, name);
    if (raw === undefined) return dflt;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < min) {
      process.stderr.write(`report-model-host: ${name} requires an integer >= ${min} (got ${JSON.stringify(raw)})\n`);
      throw new UsageError(`${name} requires an integer >= ${min}`);
    }
    return n;
  };
  let prompt = "";
  try {
    prompt = fs.readFileSync(0, "utf8");
  } catch (e) {
    process.stderr.write(`report-model-host: could not read the prompt from stdin: ${(e as Error).message}\n`);
    process.exitCode = 2;
    return;
  }
  if (prompt.trim() === "") {
    process.stderr.write("report-model-host: the prompt on stdin is empty\n");
    process.exitCode = 2;
    return;
  }
  const result = await runReportModelHost({
    root: path.resolve(root),
    launchRoot: flagValue(argv, "--launch-root") ?? null,
    request: {
      callId,
      kind,
      answerMode,
      level: intFlag("--level", 0, 0),
      prompt,
      maxOutputTokens: intFlag("--max-output-tokens", 0, 0),
      maxTurns: intFlag("--max-turns", REPORT_MODEL_MAX_TURNS),
      timeoutMs: intFlag("--timeout-ms", REPORT_MODEL_TIMEOUT_MS),
      role: flagValue(argv, "--role") ?? REPORT_MODEL_ROLE,
    },
  });
  process.stdout.write(JSON.stringify(result) + "\n");
  // ⛔ NOT `process.exit(0)` here: `process.stdout` to a PIPE is written ASYNCHRONOUSLY, so exiting in
  // the same tick terminates the process before libuv flushes and the consumer (`report-model-call.ts`
  // spawns this host with piped stdio) receives a truncated answer. Leaving the exit code alone and
  // letting the loop drain is the safe form (gap-ac305-sh-census-json-pipe-exit-truncation).
}

if (isDirectEntrySafe("report-model-host")) {
  main().catch((e) => {
    if (!(e instanceof UsageError)) {
      process.stderr.write(`report-model-host: ${(e as Error)?.message ?? String(e)}\n`);
    }
    process.exitCode = 2;
  });
}
