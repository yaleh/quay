// observation/records.ts — the RUNTIME-RECORD PARSING seam (split out of observation.ts, task
// gap-routine-architecture-analysis-observation-ts-multi-responsibility-god-module).
//
// Responsibility: turn the worker-driver's append-only `.quay/*.jsonl` carriers into typed records —
// worker outcomes, the mechanical fan-in sub-record, fan-in attempts, and the round heartbeat's
// in-flight list — keeping the line accounting that makes "read it all" distinguishable from "read
// some of it" (硬规则 ③: enumerate, never a boolean).
//
// ⛔ Pure parsers + carrier reads. Liveness decisions over these records (driver online instant,
// in-flight derivation) live in ./liveness.ts; the task store is never touched here.
import fs from "node:fs";
import path from "node:path";
import { WORKER_OUTCOME_REL, WORKER_ROUND_REL } from "./model.ts";
import type { InFlightTask } from "./model.ts";
// `num` is the kernel leaf `../kernel/finite-number.ts` — the ONE "finite number, else null" body
// (routine finding `number-narrower-fifteen-sites`). Both record parsers below used to declare their
// own copy; the body now exists once, in the leaf.
import { finiteNumberOrNull as num } from "../kernel/finite-number.ts";

// ── Worker-driver carrier (gap-live-page-worker-driver-inflight-invisible) ─────────────────────
// The worker-driver (the production executor since AC138) does NOT write `.workflow-events/*.jsonl`
// (the old inner fast-mode-telemetry store). It writes its own runtime carriers — `.quay/worker-
// outcome.jsonl` (one record per FINISHED worker run) and `.quay/worker-round.jsonl` (an unconditional
// heartbeat carrying only the in-flight COUNT, no task list). readLive previously read ONLY the
// workflow-events store, so the driver's real in-flight work was invisible on the Live page (AC136's
// other half — AC136 wired the promotion-driver into the POOL metric; nobody wired the worker-driver
// into the IN-FLIGHT table).
//
// Carrier fact (why "in-flight" is DERIVED, not read): the outcome record is written at worker END —
// the driver has no persisted per-task "started" record. So a task whose worker is STILL RUNNING has
// no outcome record yet and surfaces on its first outcome write. "Worker-driver in-flight" below is
// therefore the carrier-derivable open set: a task whose LATEST outcome is not `completed` (dispatched
// but not landed — the driver keeps re-dispatching it until it lands). This is the same "open run"
// notion the workflow-events pairing gives (start without end).

/** The worker-driver's mechanical-fan-in result (gap-mech-fan-in-log-webui-visible-clickable A3):
 *  the per-task mechanical fan-in terminal state the driver writes into worker-outcome.jsonl. Unknown/
 *  missing fields degrade to null rather than a fabricated reading (hard rule ③b) — same best-effort
 *  carrier contract as WorkerOutcomeRecord. */
export interface MechanicalFanInRecord {
  /** Terminal mechanical fan-in state: "landed" | "red". */
  outcome: string | null;
  /** First failing step name (outcome=red); null when landed. */
  step: string | null;
  /** Failure reason (outcome=red); null when landed. */
  reason: string | null;
  /** fan-in workflow lock hold duration (sec), read from lock-events. */
  lockHoldSecs: number | null;
  lockAcquireEpoch: number | null;
  lockReleaseEpoch: number | null;
  /** suite end epoch (sec), only when the suite actually ran. */
  suiteFinishedEpoch: number | null;
  /** suite three-state outcome ("done" | "red" | "hung"), only when it ran. */
  suiteOutcome: string | null;
  /** suite child pid (AC3 ppid probe input), only when it ran. */
  suitePid: number | null;
  /** landed sha (develop tip after ff); null when red. */
  landedSha: string | null;
  /** suite process log file name (`.quay/fan-in-suite-<task>~<runId>~<ts>-<hash>.log` basename) —
   *  the step="suite" failure's full output carrier. On disk since the mechanical fan-in landed, but
   *  NOT parsed until gap-needs-human-raw-fan-in-reason-observation-surface: the field was written
   *  (driver-filters.test.mjs's own fixture carries it) and read by nobody, so the one artifact that
   *  says WHAT the suite failed on was invisible to every observation surface. null when absent. */
  suiteLog: string | null;
  /** fan-in process log file name (`.quay/fan-in-<task>-<runId>.log` basename) — the Runs block's
   *  view/download link key. null when absent. */
  fanInLog: string | null;
}

/** The full outcome record the worker-driver writes (computeOutcome's 14 fields + the
 *  gap-worker-task-transcript-access-webui `session_id` that lands later). Unknown/missing fields
 *  degrade to null rather than a fabricated reading (hard rule ③b) — the carrier is a best-effort
 *  runtime log, so a missing `worker_pid`/`exit_code` must read as null, never as a fake 0. */
export interface WorkerOutcomeRecord {
  /** ISO-8601 UTC write time (the carrier's `ts`). */
  ts: string | null;
  task: string | null;
  selector_reason: string | null;
  /** Process exit code (null on signal / spawn-failed / timed-out). */
  exit_code: number | null;
  /** Termination signal (null unless killed). */
  signal: string | null;
  /** Wall-clock duration of the worker run, ms. */
  wall_clock_ms: number | null;
  /** Terminal state: completed | exited-not-landed | failed | killed | timed-out | spawn-failed | not-dispatched. */
  final_state: string | null;
  failure_reason: string | null;
  /** ISO-8601 UTC worker-run start (the carrier's `started_at`). */
  started_at: string | null;
  /** ISO-8601 UTC worker-run end (the carrier's `ended_at`). ⚠️ WHAT THIS INSTANT MEANS IS NOT
   *  IMPLIED BY THE FIELD NAME: on a record that also carries `worker_exited_at` it is the driver's
   *  WRITE time (the run ended, then fan-in ran), while the process really stopped at
   *  `worker_exited_at`; on a record without it, this is the only end the record states. A consumer
   *  that must distinguish the two reads `endedAtBasis` on `semantic/domain-history/facts.ts`'s
   *  attempt fact (gap-domain-history-goal-commit-attempt-facts AC2). */
  ended_at: string | null;
  /** ISO-8601 UTC dispatch instant (`dispatched_at`) — when the worker was launched. `null` ⇔ the
   *  record does not state it (older rows), never "equal to started_at". */
  dispatched_at?: string | null;
  /** ISO-8601 UTC PROCESS-EXIT instant (`worker_exited_at`) — the attempt's own termination, kept
   *  apart from the WRITE instant above. */
  worker_exited_at?: string | null;
  /** ISO-8601 UTC mechanical fan-in end (`fanin_ended_at`). */
  fanin_ended_at?: string | null;
  /** ISO-8601 UTC fan-in lock acquisition (`lock_acquired_at`). */
  lock_acquired_at?: string | null;
  /** ISO-8601 UTC suite start/end (`suite_started_at` / `suite_ended_at`). */
  suite_started_at?: string | null;
  suite_ended_at?: string | null;
  worker_pid: number | null;
  run_id: string | null;
  in_flight_count: number | null;
  timed_out: boolean | null;
  /** Transcript session id — written by gap-worker-task-transcript-access-webui (not yet on disk).
   *  Parses to null until that lands, so a Runs block can link the transcript with zero
   *  re-implementation (this task reuses that task's read+validation, hard rule ③b / AC3). */
  session_id: string | null;
  /** Mechanical fan-in terminal state (gap-mech-fan-in-log-webui-visible-clickable B1); null when the
   *  record predates mechanical fan-in or the driver didn't run it. */
  mechanical_fan_in: MechanicalFanInRecord | null;
}

/** Parse the driver's `mechanical_fan_in` sub-object into a MechanicalFanInRecord. Pure — a non-object
 *  / malformed value degrades to null (best-effort runtime log, never a fabricated reading — hard rule ③b). */
export function parseMechanicalFanIn(v: unknown): MechanicalFanInRecord | null {
  if (v == null || typeof v !== "object" || Array.isArray(v)) return null;
  const j = v as Record<string, unknown>;
  const str = (x: unknown): string | null => (typeof x === "string" && x.length > 0 ? x : null);
  return {
    outcome: str(j.outcome),
    step: str(j.step),
    reason: str(j.reason),
    lockHoldSecs: num(j.lockHoldSecs),
    lockAcquireEpoch: num(j.lockAcquireEpoch),
    lockReleaseEpoch: num(j.lockReleaseEpoch),
    suiteFinishedEpoch: num(j.suiteFinishedEpoch),
    suiteOutcome: str(j.suiteOutcome),
    suitePid: num(j.suitePid),
    landedSha: str(j.landedSha),
    suiteLog: str(j.suiteLog),
    fanInLog: str(j.fanInLog),
  };
}

/** A parsed carrier + the line accounting that makes "read it all" distinguishable from "read some
 *  of it". `malformedLines` is ENUMERATED rather than folded into a boolean — hard rule ③ (枚举，不布尔):
 *  a boolean `ok` would make "every line parsed" and "3 of 400 lines were unreadable" the same value. */
export interface ParsedWorkerOutcomes {
  records: WorkerOutcomeRecord[];
  /** Non-blank lines seen (the parse input size). */
  totalLines: number;
  /** Lines that carried data but could not be read as a JSON object. */
  malformedLines: number;
}

/** Parse ONE carrier line into an outcome record, or null when the line carries no readable record
 *  (malformed JSON, or JSON that is not an object).
 *
 *  ⛔ THE per-line parser: `parseWorkerOutcomeRecordsDetailed` (whole-text accounting) and
 *  `readFanInAttempts`' bounded tail scan (gap-driver-log-since-and-tail-read AC2) both call THIS —
 *  a second field-mapping for the same carrier is exactly the drift this repo forbids (硬规则 5b).
 *
 *  ⚠️ A line that parses to a NON-OBJECT (a bare `5` / `"x"` / `[]` straight into JSON.parse) is null
 *  rather than an all-null record: the old shape fabricated a record with 16 null fields out of a
 *  line that carried no record at all, which is exactly the 硬规则 3b form
 *  (「读不懂」伪装成「读到了一个空记录」). */
export function parseWorkerOutcomeRecordLine(line: string): WorkerOutcomeRecord | null {
  const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
  const bool = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);
  let j: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(line);
    if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    j = parsed as Record<string, unknown>;
  } catch { return null; }
  return {
    ts: str(j.ts),
    task: str(j.task),
    selector_reason: str(j.selector_reason),
    exit_code: num(j.exit_code),
    signal: str(j.signal),
    wall_clock_ms: num(j.wall_clock_ms),
    final_state: str(j.final_state),
    failure_reason: str(j.failure_reason),
    started_at: str(j.started_at),
    ended_at: str(j.ended_at),
    worker_pid: num(j.worker_pid),
    run_id: str(j.run_id),
    in_flight_count: num(j.in_flight_count),
    timed_out: bool(j.timed_out),
    session_id: str(j.session_id),
    mechanical_fan_in: parseMechanicalFanIn(j.mechanical_fan_in),
    // ── the attempt's OWN clocks (AC2 of gap-domain-history-goal-commit-attempt-facts) ──────────
    // ADDED, never re-interpreted: every pre-existing key above keeps its exact meaning, so a
    // legacy row parses to the same values it always did and these six read `null` (缺值 = 未查).
    // ⛔ THEY ARE PARSED, NOT PUBLISHED: `fanInAttemptFromRecord` keeps the public projection pinned
    // to `ATTEMPT_PROJECTION_KEYS` and releases these only to an `attemptClocks: true` caller.
    dispatched_at: str(j.dispatched_at),
    worker_exited_at: str(j.worker_exited_at),
    fanin_ended_at: str(j.fanin_ended_at),
    lock_acquired_at: str(j.lock_acquired_at),
    suite_started_at: str(j.suite_started_at),
    suite_ended_at: str(j.suite_ended_at),
  };
}

/** Parse `.quay/worker-outcome.jsonl` (one JSON object per line) into outcome records, WITH the line
 *  accounting. Pure — never throws; a malformed line is skipped (best-effort runtime log, not a store).
 *  Reads every field the driver writes (computeOutcome's 14) rather than a hand-picked subset —
 *  `worker_pid` was on disk but dropped by the old 4-field parse (gap-webui-task-runs-block AC2).
 *  The per-line work is `parseWorkerOutcomeRecordLine`'s (⛔ one parser — see its doc). */
export function parseWorkerOutcomeRecordsDetailed(text: string): ParsedWorkerOutcomes {
  const out: WorkerOutcomeRecord[] = [];
  let totalLines = 0;
  let malformedLines = 0;
  for (const line of String(text).split("\n")) {
    const s = line.trim();
    if (!s) continue;
    totalLines++;
    const rec = parseWorkerOutcomeRecordLine(s);
    if (rec === null) { malformedLines++; continue; }
    out.push(rec);
  }
  return { records: out, totalLines, malformedLines };
}

/** Parse `.quay/worker-outcome.jsonl` into outcome records (no line accounting). Pure — see
 *  `parseWorkerOutcomeRecordsDetailed`, which this delegates to (⛔ one parser, two views — hard rule 5b). */
export function parseWorkerOutcomeRecords(text: string): WorkerOutcomeRecord[] {
  return parseWorkerOutcomeRecordsDetailed(text).records;
}

/**
 * A task's latest worker outcome is "open" (still in play). For the worker-driver this is NEVER true
 * from the outcome carrier alone: the carrier is written only at worker END, so every `final_state`
 * is terminal — completed | exited-not-landed | failed | killed | timed-out | spawn-failed |
 * not-dispatched. A worker whose process is STILL RUNNING has no outcome record yet (方向二 surfaces
 * those via the /proc process signal instead). gap-live-page-worker-inflight-bidirectional-error
 * 方向一: the old list excluded only completed/spawn-failed/not-dispatched, leaving exited-not-landed
 * / failed / killed / timed-out misjudged as in-flight (a destroyed worker shown as 实现中 forever).
 * Whitelist, fail-closed (hard rule ③b): no terminal state is open, and a null / unknown state is
 * NOT open either — never a fabricated "open" from an unreadable field.
 */
function workerOutcomeOpen(_finalState: string | null): boolean {
  return false;
}

/**
 * Derive the worker-driver's in-flight set from its outcome carrier: for each task, keep its LATEST
 * record (most-recent `started_at`) and surface it as in-flight iff that record is open. After
 * gap-live-page-worker-inflight-bidirectional-error 方向一 every `final_state` is terminal, so this
 * set is now ALWAYS empty — the outcome carrier is written only at worker END and cannot signal a
 * still-running worker. The live in-flight set comes from the /proc process signal
 * (readLiveWorkerProcesses) instead; this function stays as the pure outcome-carrier reader (and its
 * shape stays pairInFlight-compatible). Pure and /proc-free.
 */
export function workerInFlightTasks(records: WorkerOutcomeRecord[], nowMs: number): InFlightTask[] {
  const latest = new Map<string, WorkerOutcomeRecord & { startedMs: number }>();
  for (const r of records) {
    if (!r.task) continue;
    const startedMs = r.started_at != null ? Date.parse(r.started_at) : NaN;
    if (!Number.isFinite(startedMs)) continue;
    const prev = latest.get(r.task);
    if (!prev || startedMs >= prev.startedMs) latest.set(r.task, { ...r, startedMs });
  }
  const out: InFlightTask[] = [];
  for (const [task, r] of latest) {
    if (!workerOutcomeOpen(r.final_state)) continue;
    out.push({
      taskId: task,
      runId: r.run_id ?? `worker-${task}`,
      pid: null, // outcome-carrier task: no live process known (written only at worker END)
      sessionId: null, // outcome-carrier task: no live process ⇒ no live session join (readLive annotates)
      startedAtMs: r.startedMs,
      implCompletedAtMs: null,
      status: null,
      phase: "implementing",
      suite: null,
      minutes: Math.max(0, (nowMs - r.startedMs) / 60_000),
      liveness: "unknown",
      blocks: [],
      blockedBy: [],
    });
  }
  return out;
}

/** The three-state result of reading a `.quay/` carrier's TEXT: `absent` (no such file — a real
 *  "nothing was ever written here") is a DIFFERENT value from `unreadable` (the file is there but
 *  could not be read), and neither may be shaped like a successful empty read (硬规则 3b — a
 *  boolean "could I read it" would collapse both into the same false). */
export type CarrierTextStatus = "ok" | "absent" | "unreadable";

export interface CarrierText {
  status: CarrierTextStatus;
  text: string | null;
  /** Why the read failed (null for ok/absent) — carried so the caller can say WHAT was wrong. */
  reason: string | null;
}

/** Read a `<root>/<rel>` carrier as text, KEEPING the absent-vs-unreadable distinction. */
export function readCarrierText(root: string, rel: string): CarrierText {
  try {
    return { status: "ok", text: fs.readFileSync(path.join(root, rel), "utf8"), reason: null };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === "ENOENT" || code === "ENOTDIR") return { status: "absent", text: null, reason: null };
    return { status: "unreadable", text: null, reason: (err as Error)?.message ?? String(err) };
  }
}

/** Read `.quay/worker-outcome.jsonl` as text. Absent/unreadable ⇒ null (degrade, never throw). The
 *  distinction is dropped HERE on purpose (this is the pre-existing lossy view); callers that must
 *  tell the two apart use `readCarrierText`/`readFanInAttempts`. */
function readWorkerOutcomeText(root: string): string | null {
  return readCarrierText(root, WORKER_OUTCOME_REL).text;
}

/** Read + parse all worker-outcome records for a workspace root (the /task/<id> Runs block's data
 *  source — gap-webui-task-runs-block). Absent/unreadable ⇒ [] (degrade, never throw). */
export function readWorkerOutcomeRecords(root: string): WorkerOutcomeRecord[] {
  const text = readWorkerOutcomeText(root);
  return text != null ? parseWorkerOutcomeRecords(text) : [];
}

// ── the fan-in attempt reader (gap-needs-human-raw-fan-in-reason-observation-surface) ───────────
//
// THE GAP THIS CLOSES (人 2026-09-20 逐字): 「driver 当然应当记录相应的日志，人类观测面（如 quay
// cli/mcp/web）也应提供这些日志的访问。」 The driver already writes one record per attempt into
// `.quay/worker-outcome.jsonl` (2295 records on the live store, 978 carrying `mechanical_fan_in`),
// but only ONE observation surface read it (web `/task/<id>`'s Runs block); CLI and MCP had no entry
// point at all, and `/needs-human` showed only the 阻碍原因 prose the promotion-driver pasted into
// the task body. An operator looking at a needs-human task could not see WHICH STEP each attempt died
// on, or the raw failure text.
//
// ⛔ NO CLASSIFICATION, NO INTERPRETATION (same ruling): the enum of "causes" is unreliable for an
// exception, so this reader surfaces the RAW text and nothing else. `step`/`reason`/`suiteLog`/
// `fanInLog` are lifted verbatim from the record; `reason` is NEVER truncated here — truncation is a
// rendering decision and belongs to whoever renders (a reader that cut the text would make the CLI/MCP
// surfaces permanently lossy for a caller that wants the whole line).

/** One worker attempt, as the human observation surface needs it. A SUPERSET of the 8 fields the
 *  proposal names: `extends WorkerOutcomeRecord` so an existing consumer that wants the full record
 *  (the /task/<id> Runs block's fan-in cell) can take the same object rather than re-reading the
 *  carrier — ⛔ one reader, not two (硬规则 5b). The lifted `outcome`/`step`/`reason`/`suiteLog`/
 *  `fanInLog` are the `mechanical_fan_in` sub-object's own values, promoted so a caller that only
 *  wants the failure原文 does not have to know the nesting. All of them are null when the record
 *  predates mechanical fan-in — the honest "not recorded", never a fabricated value. */
export interface FanInAttempt extends WorkerOutcomeRecord {
  /** `mechanical_fan_in.outcome` — "landed" | "red" (null when the attempt never reached fan-in). */
  outcome: string | null;
  /** `mechanical_fan_in.step` — the first FAILING step name; null when landed / never reached. */
  step: string | null;
  /** `mechanical_fan_in.reason` — the failure原文, verbatim and untruncated. */
  reason: string | null;
  /** `mechanical_fan_in.suiteLog` — the suite step's full-output log file basename (step="suite"). */
  suiteLog: string | null;
  /** `mechanical_fan_in.fanInLog` — the fan-in process log file basename. */
  fanInLog: string | null;
}

/** The three-state outcome of reading the attempt carrier — NOT a boolean and NOT an array length.
 *  `carrier-absent` (this workspace never ran a worker → a real "no attempts") is a different value
 *  from `carrier-unreadable` (attempts exist but cannot be read right now) and from
 *  `malformed-lines` (read, but not all of it parsed). Hard rule 3b: 「读不出」 must be readable as
 *  itself, never as 「这里没有」. */
export type FanInAttemptsStatus = "ok" | "carrier-absent" | "carrier-unreadable" | "malformed-lines";

/** WHICH BYTES of the carrier the published `totalLines`/`malformedLines`/`attempts` describe.
 *
 *  ⛔ THIS IS THE FIELD THAT KEEPS `totalLines` HONEST (gap-driver-log-since-and-tail-read AC3). A
 *  bounded read cannot know the carrier's line count, and publishing a window count under a name that
 *  has always meant "the whole file" would be exactly the 硬规则 3b failure (「只读了尾部」rendering
 *  as 「读完了，共 N 行」). So the window is APPENDED to the result (AC4: existing keys unchanged):
 *  `truncated: true` ⇔ the counts describe the tail window only. */
export interface FanInAttemptsWindow {
  /** Byte offset the reader's tail window was pread FROM. 0 ⇔ the read covered the carrier from byte
   *  0, so the counts below ARE the carrier's. */
  fromByte: number;
  /** The carrier's size in bytes at read time (the window's exclusive end). */
  toByte: number;
  /** The `--since` bound this read applied, normalized to an ISO 8601 UTC instant (null = unbounded).
   *  ⛔ Echoed as the NORMALIZED instant rather than the caller's raw string, so a consumer comparing
   *  it against record `ts` values is comparing like with like. */
  since: string | null;
  /** true ⇔ the window did NOT start at byte 0: `totalLines` / `malformedLines` count THE WINDOW. A
   *  malformed line older than the window is therefore UNKNOWN, not "zero" (硬规则 6). */
  truncated: boolean;
  /** Cumulative bytes the reader actually pread across all growth rounds — the DIRECT quantity behind
   *  the bounded-read claim (硬规则 4b: expose it, never let the consumer infer it). */
  bytesRead: number;
}

export interface FanInAttemptsResult {
  status: FanInAttemptsStatus;
  /** Why the carrier could not be read in full (null for `ok`/`carrier-absent`) — a sentence the
   *  caller can render, never a bare flag. */
  reason: string | null;
  /** The carrier path this result is ABOUT, repo-relative (data, so a caller need not hardcode it). */
  carrier: string;
  /** Non-blank lines SEEN BY THIS READ (0 when the carrier was absent/unreadable). ⛔ Read `window`
   *  with it: on a truncated read this is the WINDOW's line count, not the carrier's. */
  totalLines: number;
  /** Lines that carried data but could not be read as a JSON object (enumerated — hard rule ③).
   *  ⛔ Window-scoped exactly like `totalLines`. */
  malformedLines: number;
  /** The attempts, in carrier order (oldest → newest). */
  attempts: FanInAttempt[];
  /** Which bytes of the carrier the three counts above describe (AC3/AC4 — appended, never a
   *  re-interpretation of an existing key). */
  window: FanInAttemptsWindow;
}

/** The attempt's PUBLIC JSON projection — the exact key sequence `quay driver log --json` has always
 *  published for `attempts[]`, pinned by `packages/quay/test/cli.test.mjs` (the
 *  `[driver-log-since] AC4 the attempt projection is unchanged` assertion).
 *
 *  ⛔ A NEW carrier field does NOT join this list by being parsed: it joins by a deliberate edit
 *  HERE. The list is a contract, not a dump of whatever the parser happened to read — which is
 *  exactly how the six attempt clocks below leaked into `driver log`'s attempt JSON and turned the
 *  pinned legacy assertion red (gap-domain-history-goal-commit-attempt-facts, Q5 legacy repair). */
export const ATTEMPT_PROJECTION_KEYS = [
  "ts", "task", "selector_reason", "exit_code", "signal", "wall_clock_ms", "final_state", "failure_reason",
  "started_at", "ended_at", "worker_pid", "run_id", "in_flight_count", "timed_out", "session_id",
  "mechanical_fan_in",
  // the LIFTED fan-in readings (derived from `mechanical_fan_in`, published flat)
  "outcome", "step", "reason", "suiteLog", "fanInLog",
] as const;

/** The attempt's OWN clocks — ADDED by gap-domain-history-goal-commit-attempt-facts (AC2). ⛔ NOT part
 *  of the public projection: a caller that wants them opts in (`readFanInAttempts(root, {
 *  attemptClocks: true })` — the domain-fact collector), and even then only the clocks the ROW ITSELF
 *  states are published. A legacy row therefore keeps the legacy attempt shape on every surface. */
export const ATTEMPT_CLOCK_KEYS = [
  "dispatched_at", "worker_exited_at", "fanin_ended_at", "lock_acquired_at", "suite_started_at", "suite_ended_at",
] as const;

/** Project a parsed outcome record onto the attempt view. Pure.
 *
 *  The projection is BOUNDED by `ATTEMPT_PROJECTION_KEYS`: a parser field outside that list is dropped
 *  unless the caller opts into the attempt clocks, so a future carrier field cannot silently change a
 *  public JSON shape. */
export function fanInAttemptFromRecord(r: WorkerOutcomeRecord, options: { attemptClocks?: boolean } = {}): FanInAttempt {
  const mfi = r.mechanical_fan_in;
  const attempt: FanInAttempt = {
    ...r,
    outcome: mfi?.outcome ?? null,
    step: mfi?.step ?? null,
    reason: mfi?.reason ?? null,
    suiteLog: mfi?.suiteLog ?? null,
    fanInLog: mfi?.fanInLog ?? null,
  };
  const projected = attempt as unknown as Record<string, unknown>;
  if (options.attemptClocks === true) {
    // The clocks ride along ONLY when the row states them: a clock the record does not carry stays
    // ABSENT rather than `null` (缺值 = 未查 — an absent key says 「这一行没写」, a null would say the
    // same thing in a shape that reads like a value).
    for (const key of ATTEMPT_CLOCK_KEYS) {
      if (r[key] == null) delete projected[key];
    }
    return attempt;
  }
  for (const key of Object.keys(projected)) {
    if (!(ATTEMPT_PROJECTION_KEYS as readonly string[]).includes(key)) delete projected[key];
  }
  return attempt;
}

/** One record's `ts` as epoch ms, or null when it carries no parseable instant. Hard rule 6: a
 *  missing `ts` is UNKNOWN, never "at/after the cutoff" — a `--since` read must not count it. */
function recordTsMs(r: WorkerOutcomeRecord): number | null {
  if (typeof r.ts !== "string" || r.ts.length === 0) return null;
  const ms = Date.parse(r.ts);
  return Number.isFinite(ms) ? ms : null;
}

/** The carrier's on-disk size, for the `window.toByte` reading of the WHOLE-FILE arm (`readCarrierText`
 *  does not report it). A stat failure after a successful read falls back to the text's UTF-8 length —
 *  the same bytes for any well-formed carrier — rather than publishing a fabricated 0. */
function carrierSizeBytes(root: string, rel: string, text: string): number {
  try {
    return fs.statSync(path.join(root, rel)).size;
  } catch {
    return Buffer.byteLength(text, "utf8");
  }
}

/**
 * The ONE reader behind web / CLI / MCP (⛔ the three surfaces must not each write their own parse).
 *
 * `taskId` filters to one task's attempts (null = every task); `limit` keeps the most recent N of the
 * selected set (null = all); `sinceMs` keeps only attempts whose `ts` is at or after that instant
 * (null = unbounded), and COMBINES with `limit` by filtering first, then keeping the newest N. The
 * returned `attempts` are in carrier order (oldest → newest) — a `limit` therefore trims the OLD end,
 * the natural "tail" reading of a runtime log.
 *
 * ⛔ BOUNDED READ (gap-driver-log-since-and-tail-read AC2): when `limit` or `sinceMs` is given, the
 * carrier is read TAIL-FIRST in growing windows through the SHARED `scanJsonlTail` (the same helper
 * `.quay/worker-round.jsonl` and `.quay/verification-round.jsonl` use — ⛔ no second window loop) and
 * the scan stops as soon as the window can answer the question. It is never "read 50 MB, then slice".
 * With NEITHER bound the read is the whole carrier, unchanged (`readCarrierText` + one parse pass) —
 * that arm's cost is the caller's own request. Either way `window` says which bytes the published
 * counts describe, so a truncated read can never impersonate a whole-file one (AC3).
 *
 * Degradation is explicit, never silent: an absent carrier answers `carrier-absent` (this workspace
 * ran no worker — correct and distinguishable), an existing-but-unreadable one answers
 * `carrier-unreadable` WITH the underlying error, and a partially-parsed one answers
 * `malformed-lines` with the count. Only `ok` means "every line the read covered was parsed".
 */
export function readFanInAttempts(
  root: string,
  { taskId = null, limit = null, sinceMs = null, attemptClocks = false }: {
    taskId?: string | null;
    limit?: number | null;
    sinceMs?: number | null;
    /** Publish each attempt's OWN clocks (`dispatched_at` / `worker_exited_at` / `fanin_ended_at` /
     *  `lock_acquired_at` / `suite_started_at` / `suite_ended_at`) when the row states them. Default
     *  FALSE: the public projection's key sequence is a pinned contract (see
     *  `ATTEMPT_PROJECTION_KEYS`), and the domain-fact collector is the one caller that needs them. */
    attemptClocks?: boolean;
  } = {},
): FanInAttemptsResult {
  const base = { carrier: WORKER_OUTCOME_REL, totalLines: 0, malformedLines: 0, attempts: [] as FanInAttempt[] };
  const bounded = limit != null || sinceMs != null;
  const sinceIso = sinceMs != null && Number.isFinite(sinceMs) ? new Date(sinceMs).toISOString() : null;
  const emptyWindow = (w: Partial<FanInAttemptsWindow> = {}): FanInAttemptsWindow => ({
    fromByte: 0, toByte: 0, since: sinceIso, truncated: false, bytesRead: 0, ...w,
  });

  /** Apply the caller's SELECTION (task + cutoff). Newest-first in, newest-first out. */
  const select = (records: WorkerOutcomeRecord[]): WorkerOutcomeRecord[] =>
    records.filter((r) => {
      if (taskId != null && r.task !== taskId) return false;
      if (sinceMs == null) return true;
      const ms = recordTsMs(r);
      // An unparseable/missing ts cannot be shown to be at/after the cutoff ⇒ excluded, never
      // silently counted (hard rule 6).
      return ms !== null && ms >= sinceMs;
    });

  let totalLines: number;
  let malformedLines: number;
  let selected: WorkerOutcomeRecord[];
  let window: FanInAttemptsWindow;

  if (!bounded) {
    // ── WHOLE-FILE arm (the pre-`--since` behavior, byte for byte) ────────────────────────────────
    const carrier = readCarrierText(root, WORKER_OUTCOME_REL);
    if (carrier.status !== "ok") {
      return {
        ...base,
        status: carrier.status === "absent" ? "carrier-absent" : "carrier-unreadable",
        reason: carrier.status === "absent"
          ? null
          : `${WORKER_OUTCOME_REL} could not be read: ${carrier.reason ?? "unknown error"}`,
        window: emptyWindow(),
      };
    }
    const parsed = parseWorkerOutcomeRecordsDetailed(carrier.text as string);
    const size = carrierSizeBytes(root, WORKER_OUTCOME_REL, carrier.text as string);
    totalLines = parsed.totalLines;
    malformedLines = parsed.malformedLines;
    // `parsed.records` is carrier order (oldest→newest); `selected` is normalized NEWEST-FIRST (the
    // scan's own order) so `limit` trims the OLD end in both arms with one expression.
    selected = select(parsed.records).reverse();
    window = { fromByte: 0, toByte: size, since: null, truncated: false, bytesRead: size };
  } else {
    // ── BOUNDED arm: tail-first, grow only while the window cannot answer yet ─────────────────────
    const scan = scanJsonlTail<WorkerOutcomeRecord>(path.join(root, WORKER_OUTCOME_REL), {
      parse: parseWorkerOutcomeRecordLine,
      enough: (records) => {
        if (records.length === 0) return false; // an empty window is never an answer — keep growing
        // Append-ordered carrier ⇒ once the OLDEST record in the window is before the cutoff,
        // nothing beyond it can be at/after the cutoff. (Unparseable `ts` never proves that — it
        // cannot be shown to be older, so it keeps the window growing.)
        if (sinceMs != null) {
          const oldestMs = recordTsMs(records[records.length - 1]);
          if (oldestMs !== null && oldestMs < sinceMs) return true;
        }
        return limit != null && select(records).length >= limit;
      },
    });
    if (scan.status !== "ok") {
      return {
        ...base,
        status: scan.status === "absent" ? "carrier-absent" : "carrier-unreadable",
        reason: scan.status === "absent"
          ? null
          : `${WORKER_OUTCOME_REL} could not be read: ${scan.reason ?? "unknown error"}`,
        window: emptyWindow({ bytesRead: scan.bytesRead }),
      };
    }
    totalLines = scan.totalLines;
    malformedLines = scan.unparseableLines;
    selected = select(scan.records);
    window = {
      fromByte: scan.fromByte,
      toByte: scan.toByte,
      since: sinceIso,
      truncated: scan.fromByte > 0,
      bytesRead: scan.bytesRead,
    };
  }

  // `selected` is NEWEST-FIRST (both arms normalize to that), so the newest N are the first N — then
  // flip back to the published oldest→newest order.
  let attempts = (limit != null && Number.isFinite(limit) && limit >= 0 && selected.length > limit
    ? selected.slice(0, limit)
    : selected).map((record) => fanInAttemptFromRecord(record, { attemptClocks }));
  attempts = attempts.reverse();

  return {
    ...base,
    status: malformedLines > 0 ? "malformed-lines" : "ok",
    reason: malformedLines > 0
      ? window.truncated
        ? `${malformedLines} of ${totalLines} line(s) in the last ${window.toByte - window.fromByte} byte(s)`
          + ` (window ${window.fromByte}..${window.toByte}) of ${WORKER_OUTCOME_REL} could not be parsed as a JSON record`
          + ` — ⚠️ these counts cover the WINDOW ONLY, not the whole carrier`
        : `${malformedLines} of ${totalLines} line(s) in ${WORKER_OUTCOME_REL} could not be parsed as a JSON record`
      : null,
    totalLines,
    malformedLines,
    attempts,
    window,
  };
}

/** A task the worker-driver's round carrier names in-flight, with its dispatch start (when known). */
interface RoundInFlightTask {
  taskId: string;
  /** Dispatch wall-clock ms, read from `in_flight_task_starts`. null when the round carries no start
   *  for this task (unknown ⇒ the caller falls back to the observation instant — never a fabricated
   *  long elapsed). */
  startedAtMs: number | null;
}

/**
 * The tasks the worker-driver's LATEST round record considers in-flight (`in_flight_tasks`:
 * implementing + mechanical-fan-in + cold-start-inflight), each with its dispatch start when the
 * round carries one (`in_flight_task_starts` — gap-live-fan-in-window-elapsed-zero: the round carrier
 * previously named only the task id, no per-task start, so readLive fell back to nowMs and the
 * fan-in window read as elapsed 0). This is the ONLY carrier that names the specific task during the
 * mechanical fan-in window — the worker process has exited (no /proc), no outcome record yet (written
 * at `finish()`, AFTER `runMechanicalFanIn`), and the driver never writes workflow-events task-start.
 * gap-live-mechanical-fan-in-inflight-invisible. Absent/unreadable round file, or a round record
 * predating the field, ⇒ [] (degrade, never throw — a real "none", not a fabricated empty). Keeps the
 * LAST `in_flight_tasks` array (append-order ⇒ newest wins, so a stale earlier snapshot is superseded).
 * A missing/ill-formed start for a task ⇒ startedAtMs null (honest unknown, not a fabricated value).
 *
 * gap-live-read-cost-linear-in-round-carrier: "the LAST key-bearing line" is a TAIL property, so this
 * now scans the carrier BACKWARDS from EOF in growing windows instead of reading + JSON-parsing every
 * line (the live carrier is 94 MB / 61k lines: ~700 ms of a ~1.4 s `quay lanes` call, and the cost
 * grew with the carrier, not with the in-flight count). Enumerated outcomes, never a boolean:
 *   - a key-bearing line found in the tail window  ⇒ that record's tasks (identical to the old
 *     "iterate all, keep the last" result — reverse order makes the first hit the last line);
 *   - window grew to cover the whole file, no key  ⇒ [] (a real "none": every line was still
 *     considered, so this is NOT "we did not look");
 *   - absent/unreadable carrier                     ⇒ [] (unchanged degrade).
 * `preReadRoundText` (a caller that already holds the text) keeps working, and is itself scanned in
 * reverse — no production caller passes it any more (readLive no longer reads the file whole).
 */
export function readWorkerRoundInFlightTasks(root: string, preReadRoundText?: string | null): RoundInFlightTask[] {
  try {
    if (preReadRoundText !== undefined) return lastRoundInFlightTasks(preReadRoundText) ?? [];
    return lastRoundInFlightTasksInFile(path.join(root, WORKER_ROUND_REL)) ?? [];
  } catch {
    return [];
  }
}

/** One round record's `in_flight_tasks` (+ per-task starts), or null when the record carries no
 *  array at all (null is "not found", [] is "the record names zero in-flight tasks" — different). */
function inFlightTasksFromRecord(j: Record<string, unknown>): RoundInFlightTask[] | null {
  const arr = j.in_flight_tasks;
  if (!Array.isArray(arr)) return null;
  const starts = j.in_flight_task_starts;
  return arr
    .filter((v): v is string => typeof v === "string" && v.length > 0)
    .map((taskId) => {
      let startedAtMs: number | null = null;
      if (starts != null && typeof starts === "object" && !Array.isArray(starts)) {
        const raw = (starts as Record<string, unknown>)[taskId];
        if (typeof raw === "number" && Number.isFinite(raw)) {
          startedAtMs = raw;
        } else if (typeof raw === "string") {
          const parsed = Date.parse(raw);
          if (Number.isFinite(parsed)) startedAtMs = parsed;
        }
      }
      return { taskId, startedAtMs };
    });
}

/** The last record's `in_flight_tasks` in a text blob, or null when NO line carries an array (null is
 *  "not found", [] is "the last record names zero in-flight tasks" — those are different states). */
function lastRoundInFlightTasks(text: string | null): RoundInFlightTask[] | null {
  if (text == null) return null;
  const lines = String(text).split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const s = lines[i].trim();
    if (!s) continue;
    let j: unknown;
    try { j = JSON.parse(s); } catch { continue; }
    if (!j || typeof j !== "object" || Array.isArray(j)) continue;
    const found = inFlightTasksFromRecord(j as Record<string, unknown>);
    if (found != null) return found;
  }
  return null;
}

// ── Shared bounded tail scan (ONE implementation for every append-only carrier) ────────────────────
//
// WHY THIS IS EXPORTED (gap-suite-read-verb-current-and-recent-rounds): `.quay/worker-round.jsonl`
// (94 MB) and `.quay/verification-round.jsonl` (250 MB on this store) are both append-only ledgers
// whose only useful recent slice is at the END. Two independent reverse-window loops would be the
// "one entity, N implementations" drift this repo forbids, so the scan lives HERE and every caller
// passes its own line parser + stop condition.

/** Outcome of `scanJsonlTail`. `records` is NEWEST-FIRST (reverse file order). `exhausted` says
 *  whether the scan reached byte 0 — i.e. whether "no more matches" means "we looked at the whole
 *  file" vs "the bounded window had none". `bytesRead` is the cumulative positional-pread byte count
 *  across all windows (the direct quantity behind the bounded-read claim — hard rule 4b).
 *
 *  `fromByte`/`toByte`/`totalLines`/`unparseableLines` describe the window the RETURNED records came
 *  from: a caller that publishes a line count MUST be able to say whether that count is the carrier's
 *  or only the window's (硬规则 3b — a truncated read must not render as a whole-file count). They are
 *  generic (parse-agnostic): `unparseableLines` just means "`parse` returned null". */
export interface JsonlTailScan<T> {
  status: "ok" | "absent" | "unreadable";
  reason: string | null;
  records: T[];
  bytesRead: number;
  exhausted: boolean;
  /** Byte offset the returned window was pread FROM. 0 ⇔ the window covered the carrier from byte 0
   *  (the whole file was seen). When > 0 the window may begin mid-line; that partial line is dropped
   *  and is counted in neither `totalLines` nor `unparseableLines`. */
  fromByte: number;
  /** The carrier's size in bytes at read time (the window's exclusive end). */
  toByte: number;
  /** Non-blank lines in the RETURNED WINDOW's usable text — ⛔ not the carrier's, when truncated. */
  totalLines: number;
  /** Lines in the returned window for which `parse` returned null (malformed, as far as this
   *  carrier's parser can tell). */
  unparseableLines: number;
}

export interface JsonlTailScanOptions<T> {
  /** Parse ONE line; malformed ⇒ null (never throw — a torn tail line is not a carrier failure). */
  parse: (line: string) => T | null;
  /** Stop growing the window once this returns true. Default: one parsed record. */
  enough?: (records: T[]) => boolean;
  /** First window size. Default `JSONL_TAIL_WINDOW_BYTES` (one pread in the normal case). */
  initialWindowBytes?: number;
}

/** First tail window. Large enough for hundreds of ~1 KB heartbeat lines, so the normal case is ONE
 *  pread of the last 256 KiB; more rounds are only paid when the tail genuinely does not satisfy the
 *  caller's stop condition. */
export const JSONL_TAIL_WINDOW_BYTES = 256 * 1024;

/**
 * Read the TAIL of a JSONL carrier in growing windows, newest lines first, WITHOUT reading the whole
 * file unless the caller's stop condition forces it (window doubles-exponentially: ×4 per round,
 * capped at the file size).
 *
 * A window that starts at `start > 0` begins mid-line: its first (partial) line is DROPPED rather
 * than parsed, so a torn prefix can never be mistaken for a record. Every round re-reads from its
 * own `start` to EOF, so the records list never mixes stale windows.
 */
export function scanJsonlTail<T>(filePath: string, opts: JsonlTailScanOptions<T>): JsonlTailScan<T> {
  const enough = opts.enough ?? ((records: T[]) => records.length > 0);
  let fd: number;
  try {
    fd = fs.openSync(filePath, "r");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return {
      status: code === "ENOENT" ? "absent" : "unreadable",
      reason: err instanceof Error ? err.message : String(err),
      records: [],
      bytesRead: 0,
      exhausted: false,
      fromByte: 0,
      toByte: 0,
      totalLines: 0,
      unparseableLines: 0,
    };
  }
  try {
    const size = fs.fstatSync(fd).size;
    // `|| 1` keeps an empty carrier out of the zero-byte read branch — it returns an honest empty
    // result (exhausted) instead of looping.
    let window = Math.min(size, Math.max(1, opts.initialWindowBytes ?? JSONL_TAIL_WINDOW_BYTES)) || 1;
    let bytesRead = 0;
    for (;;) {
      const start = Math.max(0, size - window);
      const { text, bytes } = readRange(fd, start, size - start);
      bytesRead += bytes;
      // `start > 0` ⇒ the window's FIRST line is a suffix of a line that begins before it: drop it
      // rather than parse a truncated record (a no-newline window is entirely such a suffix).
      const nl = text.indexOf("\n");
      const usable = start > 0 ? (nl === -1 ? "" : text.slice(nl + 1)) : text;
      const records: T[] = [];
      let totalLines = 0;
      let unparseableLines = 0;
      const lines = usable.split("\n");
      for (let i = lines.length - 1; i >= 0; i--) {
        if (!lines[i].trim()) continue;
        totalLines++;
        const rec = opts.parse(lines[i]);
        if (rec !== null) records.push(rec);
        else unparseableLines++;
      }
      if (enough(records) || start === 0) {
        return {
          status: "ok",
          reason: null,
          records,
          bytesRead,
          exhausted: start === 0,
          fromByte: start,
          toByte: size,
          totalLines,
          unparseableLines,
        };
      }
      window = Math.min(size, window * 4);
    }
  } catch (err) {
    return {
      status: "unreadable",
      reason: err instanceof Error ? err.message : String(err),
      records: [],
      bytesRead: 0,
      exhausted: false,
      fromByte: 0,
      toByte: 0,
      totalLines: 0,
      unparseableLines: 0,
    };
  } finally {
    try { fs.closeSync(fd); } catch { /* close is best-effort; the read already succeeded or threw */ }
  }
}

/** Reverse-scan a round carrier file for its last key-bearing record without reading the whole file.
 *  Returns null when even the full file carries no `in_flight_tasks` array. */
function lastRoundInFlightTasksInFile(filePath: string): RoundInFlightTask[] | null {
  const scan = scanJsonlTail<Record<string, unknown>>(filePath, {
    parse: (line) => {
      try {
        const j = JSON.parse(line);
        return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    },
    enough: (records) => records.some((r) => Array.isArray(r.in_flight_tasks)),
  });
  for (const rec of scan.records) {
    const found = inFlightTasksFromRecord(rec);
    if (found != null) return found;
  }
  return null; // absent/unreadable/whole-file-without-key ⇒ the caller's [] degrade
}

/** Read `len` bytes at `start` (positional pread; never advances the fd's shared offset). Also
 *  returns the byte count actually read, so callers that must REPORT how much of a carrier they
 *  touched (the bounded-read contract) are not guessing from a decoded string's length. */
function readRange(fd: number, start: number, len: number): { text: string; bytes: number } {
  if (len <= 0) return { text: "", bytes: 0 };
  const buf = Buffer.allocUnsafe(len);
  let off = 0;
  while (off < len) {
    const n = fs.readSync(fd, buf, off, len - off, start + off);
    if (n <= 0) break; // EOF/truncated — parse what we got
    off += n;
  }
  return { text: buf.subarray(0, off).toString("utf8"), bytes: off };
}

/** Read `len` bytes at `start` (positional pread; never advances the fd's shared offset). */
function readRangeText(fd: number, start: number, len: number): string {
  return readRange(fd, start, len).text;
}

/** The default HEAD window: enough round-heartbeat lines to find the carrier's first `ts` with room
 *  to spare, while staying independent of the carrier's total size. */
const CARRIER_HEAD_BYTES = 64 * 1024;

/**
 * Read at most `maxBytes` from the HEAD of a carrier, without reading the rest of it (gap-live-read-
 * cost-linear-in-round-carrier: `workerDriverOnlineMs` needs the driver's ONLINE instant — the
 * carrier's earliest `ts`, which append-order puts in the first record — but used to be handed the
 * whole 94 MB text and JSON-parse every line for it).
 *
 * A head slice may end mid-line (and mid-UTF-8-code-point); the last line is therefore possibly a
 * truncated fragment. That is safe for the ONE consumer, `workerDriverOnlineMs`, which skips lines
 * that do not parse as JSON — never here (this function returns text, it does not interpret it).
 * Absent/unreadable ⇒ null (the same lossy degrade as `readCarrierText(root, rel).text`).
 */
export function readCarrierHeadText(root: string, rel: string, maxBytes = CARRIER_HEAD_BYTES): string | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(path.join(root, rel), "r");
    const size = fs.fstatSync(fd).size;
    return readRangeText(fd, 0, Math.min(size, Math.max(0, maxBytes)));
  } catch {
    return null;
  } finally {
    if (fd != null) { try { fs.closeSync(fd); } catch { /* best-effort */ } }
  }
}
