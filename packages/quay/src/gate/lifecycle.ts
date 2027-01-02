// Lifecycle — the thin status-WRITING layer over the QENG-1/2 gate engine
// (QENG-3). quay's status model {todo, ready, done, needs-human, superseded}
// ARE the phases (proposal §Non-goals — no epicd Pipeline port); this module
// writes those statuses behind gate + legal-transition guards, plus an
// independent adjudication pass. No new gate logic, no Provider ABI change:
// it reuses `runGate` (engine.js) and `client.taskGet/taskWrite/taskCheck` only.
//
// The four verbs:
//   runComplete   — precondition status==="ready"; acceptance gate; on pass write done.
//   runAdjudicate — read-only independent audit; logs an `audit` GateEvent; never writes.
//   runPromote    — one legal forward step over TRANSITIONS (ready→done delegates to complete).
//   runRetreat    — one legal backward step; --reason required, recorded in the payload.
//
// Every status write passes `expectedStatus` = the pre-read status, making it a
// compare-and-swap (store.js ConflictError, QN-015) rather than last-writer-wins.
//
// `TRANSITIONS` below is the promote/retreat adjacency these verbs walk — DERIVED from
// `LIFECYCLE_EDGES`, the full declared 5×5 edge table in `../domain/task-transition.ts`. One
// source of truth: a declared `current` promote edge IS the forward step, a declared `current`
// retreat edge IS the back step (gap-transitions-table-not-derived-from-lifecycle-edges).

import { randomUUID } from "node:crypto";
import { runGate } from "./engine.ts";
import { verdictFromGateCheck } from "./shared/acceptance-runner.ts";
import { readGatesConfig } from "./registry.ts";
import { appendGateEvent, type GateEvent } from "../core/gate-event-store.ts";
import { TASK_STATUS, TASK_STATUSES, type Task, type TaskStatus } from "../core/types.ts";
// The DECLARED lifecycle edge table and its types now live in the kernel (see the pointer further
// down, where the table used to sit); imported here for `lifecycleEdge()`'s lookup and re-exported
// so every existing `from "../gate/lifecycle.ts"` specifier keeps resolving.
import { LIFECYCLE_EDGES, type LifecycleEdge, type LifecycleEdgeKind, type LifecycleActor } from "../domain/task-transition.ts";
// WHO walked the edge the caller expected to walk — read off the workspace's own transition carrier
// (`.quay/task-status-events.jsonl`) by the ONE shipping reader, never re-parsed here.
import { readTaskStatusTransitions } from "../domain/task-status-events.ts";

interface ProviderClient {
  taskGet: (id: string) => Promise<Task | null>;
  // `actorKind`/`correlationId` (gap-task-status-events-abi-writes-and-creation) are PROVENANCE, not
  // task fields: the Provider forwards them to its status-event record (`actor.kind` / `cause.
  // correlationId`) and persists neither. They ride this call because the event is written by the
  // Provider's store, which cannot see the Core front door that decided the flip.
  taskWrite: (args: { id: string; status: string; expectedStatus: string; body?: string; actorKind?: string; correlationId?: string }) => Promise<unknown>;
  taskCheck: (id: string) => Promise<{ ok: boolean; reason: string }>;
}

/** The provenance terms to stamp on a lifecycle write — computed from the caller's args, so every
 *  `taskWrite` below carries the same pair and a `undefined` term is OMITTED rather than sent as an
 *  empty string (hard rule 6: an absent value must stay absent, not become a blank one). */
function provenanceOf(args: { actorKind?: string; correlationId?: string }): { actorKind?: string; correlationId?: string } {
  return {
    ...(args.actorKind !== undefined ? { actorKind: args.actorKind } : {}),
    ...(args.correlationId !== undefined ? { correlationId: args.correlationId } : {}),
  };
}

/** The direction each edge `kind` maps onto in the promote/retreat adjacency. `escalate`,
 *  `resolve` and `supersede` are real lifecycle edges but are NOT steps these two verbs walk. */
const ADJACENCY_DIRECTION: Partial<Record<LifecycleEdgeKind, "forward" | "back">> = {
  promote: "forward",
  retreat: "back",
};

/**
 * Derive the promote/retreat adjacency from the DECLARED edge table. `forward` = the target of a
 * declared `current` `promote` edge, `back` = the target of a declared `current` `retreat` edge.
 * `legacy` edges are excluded: they have no live writer today, so a CLI verb must not walk them.
 *
 * Fail-closed on an inconsistent declaration (hard rule 3b: an input this function cannot read must
 * never come out looking like a checked-and-empty adjacency):
 *   · an edge whose `from` is not a known status would otherwise be silently dropped;
 *   · a status declaring two current edges in the same direction cannot be represented by this
 *     one-target-per-direction shape — the conflict must surface, not be resolved by first-wins.
 * Both throw at module load, so a malformed declaration cannot ship as a silently shrunk table.
 */
function deriveTransitions(
  edges: readonly LifecycleEdge[]
): Record<string, { forward: string | null; back: string | null }> {
  const adjacency: Record<string, { forward: string | null; back: string | null }> = {};
  for (const status of TASK_STATUSES) adjacency[status] = { forward: null, back: null };

  for (const edge of edges) {
    if (edge.status !== "current") continue;
    const dir = ADJACENCY_DIRECTION[edge.kind];
    if (dir === undefined) continue;
    const row = adjacency[edge.from];
    if (row === undefined) {
      throw new Error(
        `lifecycle declaration error: edge ${edge.from}→${edge.to} starts at an unknown status "${edge.from}"`
      );
    }
    if (row[dir] !== null) {
      throw new Error(
        `lifecycle declaration error: ${edge.from} declares more than one current ${edge.kind} edge ` +
          `(${row[dir]} and ${edge.to}); the promote/retreat adjacency can hold only one`
      );
    }
    row[dir] = edge.to;
  }
  return adjacency;
}

/**
 * The legal-transition adjacency map — DERIVED, never hand-written.
 * `forward` = promote target, `back` = retreat target. Each forward edge is a gate `check()`
 * already models; back edges are single-step rework rollbacks. `needs-human` has no forward edge
 * (clearing it forward requires a human `quay task edit --status`), but retreat to `todo` is
 * allowed — a human-resolved task can be rolled back for a fresh attempt. `superseded` is a HARD
 * terminal (outer ruling 2026-08-12): no forward edge, no back edge.
 *
 * Those sentences describe the CURRENT `LIFECYCLE_EDGES` declaration; this adjacency carries no
 * independent copy of the graph. Changing a `current` promote/retreat edge in the table changes
 * the verbs here in the same commit.
 */
export const TRANSITIONS: Record<string, { forward: string | null; back: string | null }> =
  deriveTransitions(LIFECYCLE_EDGES);

/** next status, or null if terminal/unknown */
export function legalForward(status: string): string | null {
  return TRANSITIONS[status]?.forward ?? null;
}

/** previous status, or null if none/unknown */
export function legalBack(status: string): string | null {
  return TRANSITIONS[status]?.back ?? null;
}

/**
 * Throw on an illegal transition (a null edge). `dir` is "forward" | "back".
 * The message is exactly `illegal transition: <status> cannot <dir>` so the
 * CLI's top-level catch surfaces it verbatim (AC3).
 */
export function assertTransition(status: string, dir: "forward" | "back"): void {
  const target = dir === "forward" ? legalForward(status) : legalBack(status);
  if (target === null) {
    throw new Error(`illegal transition: ${status} cannot ${dir}`);
  }
}

// ── The DECLARED lifecycle edge table LIVES IN THE KERNEL ───────────────────────────────────────
//    (gap-transitions-table-lacks-needs-human-and-superseded-edges) ──────────────────────────────
//
// `LIFECYCLE_EDGES` and its types (`LifecycleEdge` / `LifecycleEdgeKind` / `LifecycleActor`) are
// defined ONCE in `../domain/task-transition.ts` and re-exported here so every existing
// `from "../gate/lifecycle.ts"` specifier keeps resolving. WHY THE KERNEL: the promotion path is
// exactly where the product judge (this module) and the driver layer (`plugin/scripts/task-ops.ts`,
// which owns `patchStatusField`) meet, and `kernel/` is the only placement both reach without a
// `packages/**` → `plugin/**` reverse edge (`import-graph-check.ts` ratchets that at 0) — the same
// argument that moved `regex-escape.ts` and `shape-sections.ts` there. The table's own WHY (the 5×5
// declaration, `current` vs `legacy`, the verified actor vocabulary) moved WITH it.
//
// ⛔ SINGLE SOURCE OF TRUTH — `TRANSITIONS` / `legalForward` / `legalBack` / `assertTransition`
// ARE derived from this table (above). There is no second hand-written adjacency: this table is
// the only place a promote/retreat edge is declared. The 25-pair golden comparison in
// `lifecycle-edge-table.test.mjs` pins the derived outputs to exactly what the pre-derivation
// module returned, so deriving could not quietly change behaviour.
export { LIFECYCLE_EDGES };
export type { LifecycleEdge, LifecycleEdgeKind, LifecycleActor };

/** A status pair the lifecycle explicitly declares ILLEGAL (8 of the 25) — the other half of the
 *  coverage partition. `why` is the adjudication, not a restatement of `from`/`to`. */
export interface IllegalLifecyclePair {
  from: TaskStatus;
  to: TaskStatus;
  why: string;
}

export const LIFECYCLE_ILLEGAL_PAIRS: readonly IllegalLifecyclePair[] = [
  { from: TASK_STATUS.TODO, to: TASK_STATUS.TODO, why: "no-op self-loop; a status write must move the task" },
  { from: TASK_STATUS.READY, to: TASK_STATUS.READY, why: "no-op self-loop; a re-promotion writes nothing" },
  { from: TASK_STATUS.DONE, to: TASK_STATUS.DONE, why: "no-op self-loop; completion is recorded by a GateEvent, not a status rewrite" },
  { from: TASK_STATUS.NEEDS_HUMAN, to: TASK_STATUS.NEEDS_HUMAN, why: "no-op self-loop; a second escalation appends a Needs-Human record, it does not rewrite status" },
  { from: TASK_STATUS.SUPERSEDED, to: TASK_STATUS.SUPERSEDED, why: "no-op self-loop" },
  { from: TASK_STATUS.SUPERSEDED, to: TASK_STATUS.TODO, why: "superseded is a HARD terminal (outer ruling 2026-08-12) — no path back to the pool" },
  { from: TASK_STATUS.SUPERSEDED, to: TASK_STATUS.DONE, why: "superseded is a HARD terminal — a voided task cannot be completed" },
  { from: TASK_STATUS.SUPERSEDED, to: TASK_STATUS.NEEDS_HUMAN, why: "superseded is a HARD terminal — a voided task cannot be escalated" },
];

/** Look up a declared edge, or null when the pair is (declared) illegal. Use
 *  `isDeclaredIllegalPair` to distinguish "illegal" from "undeclared" (hard rule 3b). */
export function lifecycleEdge(from: string, to: string): LifecycleEdge | null {
  return LIFECYCLE_EDGES.find((e) => e.from === from && e.to === to) ?? null;
}

/** Is this pair explicitly declared illegal? (Distinct from "undeclared" — a pair that is neither
 *  declared nor illegal fails the coverage test; it is never silently treated as illegal.) */
export function isDeclaredIllegalPair(from: string, to: string): boolean {
  return LIFECYCLE_ILLEGAL_PAIRS.some((p) => p.from === from && p.to === to);
}

/** Every status pair TASK_STATUSES×TASK_STATUSES, as `from→to` keys — the coverage universe the
 *  edge table partitions. Exported so the coverage test enumerates the SAME set the declaration is
 *  checked against (one definition, hard rule: single source of truth). */
export function lifecyclePairUniverse(): string[] {
  const keys: string[] = [];
  for (const from of TASK_STATUSES) for (const to of TASK_STATUSES) keys.push(`${from}→${to}`);
  return keys;
}

interface LifecycleEventArgs {
  id: string;
  gate: string;
  actor: string;
  verdict: string;
  payload: unknown;
}

/** Assemble a QENG-1-shaped GateEvent (item_id == pipeline_id == task id). */
function mkLifecycleEvent({ id, gate, actor, verdict, payload }: LifecycleEventArgs): GateEvent {
  return {
    id: randomUUID(),
    item_id: id,
    pipeline_id: id,
    gate,
    actor,
    verdict,
    timestamp: new Date().toISOString(),
    payload,
  };
}

export interface LifecycleArgs {
  client: ProviderClient;
  id: string;
  logPath: string;
  actor?: string;
  /** criterion-cost meter (gap-no-criterion-records-its-own-cost-checker-cost-jsonl): the workspace
   *  root, threaded to runGate so lifecycle-driven gate executions also record their cost. Omitted
   *  for in-process/test callers → the gate recorder skips (no synthetic rows). */
  workspaceRoot?: string;
  /** gap-task-status-events-abi-writes-and-creation: WHO is running this verb (`cli` / `mcp`) and the
   *  caller's own id for the operation. Both are stamped on the Provider's status-event record for
   *  the flip this verb performs — the lifecycle verbs are one of the four ABI surfaces a human or an
   *  agent session acts through, so their flips must be attributable like any other. Omitted ⇒ the
   *  record says `unknown` / carries no correlation id; neither is guessed. */
  actorKind?: string;
  correlationId?: string;
  /** Human-facing progress sink. Defaults to `stdoutLog` (the CLI's behaviour — `quay complete`
   *  prints `PASS — status=done` on the terminal).
   *
   *  ⛔ The MCP server MUST pass a stderr sink: this process's `process.stdout` IS the JSON-RPC
   *  channel (`StdioServerTransport` writes its frames there), so one progress line on stdout makes
   *  a STRICT client (agy's Go `mcp_manager.go:2233`) drop the whole server and fail every later
   *  tool call in that session. Same defect class, same fix shape as `runInit`'s own `log` argument
   *  (gap-mcp-stdout-pollution-drops-strict-client). */
  log?: (line: string) => void;
}

/** The default progress sink: stdout, i.e. what the CLI has always printed. Kept as a named
 *  constant so every verb defaults identically and a reader can see the ONE place stdout is chosen. */
const stdoutLog = (line: string): void => console.log(line);

export interface RetreatArgs extends LifecycleArgs {
  reason: string;
}

/**
 * Does THIS workspace require the ADR-007 per-milestone dark-axis record on its ready→done path?
 * (gap-adr007-per-milestone-dark-axis-enforcement-gate)
 *
 * The switch is the workspace's own gate config: the same `adr:` list that already wires ADR-007's
 * INSTRUMENT-INTEGRITY gate (`adr-007` → git-lens-selfcheck.sh). Declaring an ADR in that list means
 * accepting that ADR's enforcement, and ADR-007's enforcement has two halves; `dark-axis` is the
 * second. There is deliberately no second config surface to keep in sync — one declaration, both
 * halves.
 *
 * Who this turns on for, concretely: this repo's own `.quay/config.yml` declares `ADR-007`, so the
 * predicate is LIVE here, which is the point (the ADR has been unenforced since 2026-07-20). The
 * disposable workspaces the test suite builds (~`makeTmpWorkspace`, a providers-only config with no
 * `gates:` section) declare no ADR at all, so the suite's lifecycle cases are unaffected.
 *
 * KNOWN LIMITATION (stated rather than papered over): `readGatesConfig` reports a malformed
 * `gates:` YAML as "no config" (loader.ts's documented fail-quiet contract), so a *syntax error*
 * inside a config that DID declare ADR-007 reads as "not declared" — enforcement silently off. The
 * distinction is not recoverable through that reader; fixing it belongs to the loader, not here.
 */
export function workspaceEnforcesDarkAxis(workspaceRoot?: string): boolean {
  if (!workspaceRoot) return false;
  try {
    const adrIds = readGatesConfig(workspaceRoot)?.adr ?? [];
    return adrIds.some((a) => /^ADR-007$/i.test(String(a).trim()));
  } catch {
    return false;
  }
}

/**
 * Run the `dark-axis` gate when the workspace requires it, as a FAIL-CLOSED precondition of the
 * ready→done landing (AC2/AC3). Returns the verdict to return, or null when the workspace does not
 * declare ADR-007 (or the gate passed — a pass still appends its own GateEvent via runGate, so the
 * "was this task judged on the dark axes?" question has a ledger answer, not just a status).
 */
async function enforceDarkAxis({ client, id, logPath, actor, workspaceRoot, log = stdoutLog }: LifecycleArgs): Promise<LifecycleResult | null> {
  if (!workspaceEnforcesDarkAxis(workspaceRoot)) return null;
  const { ok, reason } = await runGate({ client, id, gate: "dark-axis", logPath, actor, workspaceRoot });
  if (ok) return null;
  log(`FAIL — ${reason}`);
  // @deprecated — process.exitCode set for CLI backward-compat; MCP callers should
  // read the returned exitCode field and reset process.exitCode after the call.
  process.exitCode = 1;
  return { ok: false, reason, exitCode: 1 };
}

export interface LifecycleResult {
  ok: boolean;
  reason: string;
  /** exitCode mirrors what process.exitCode is/was set to (1 on error, 0 on success).
   *  Callers in long-running processes (MCP server) should reset process.exitCode
   *  after a lifecycle call and rely on this field for the logical result. */
  exitCode: number;
}

export interface PromoteResult extends LifecycleResult {
  to: string | null;
  /** Present ONLY on the caller-intent guard's answer — `ok:false` in the shape a GATE failure uses,
   *  so the two must not be distinguishable by prose alone (hard rule 3). Absent on every other path,
   *  including every path a caller that omits `expectStatus` can reach (the default invariant). */
  outcome?: "already-advanced";
}

export interface PromoteArgs extends LifecycleArgs {
  /** The status the CALLER believes the task is in — i.e. WHICH forward edge it means to walk.
   *
   *  Omitted ⇒ the historical behaviour, byte-for-byte: the edge is chosen from the status read at
   *  call time. That is the defect this option exists to let a caller close
   *  (gap-lifecycle-promote-silently-walks-next-edge-after-concurrent-advance): if another actor
   *  advanced the task between the caller's read and this call, `todo→ready` intent silently becomes
   *  `ready→done` — a different edge (acceptance, not dod) that may complete the task outright.
   *
   *  Supplied ⇒ a mismatch returns `already-advanced` with `to:null`, BEFORE any gate runs and
   *  before `assertTransition` (so a task already at `done` answers "already-advanced", not "illegal
   *  transition" — the caller's premise, not the task's state, is what was wrong). */
  expectStatus?: string;
}

/** Does this task carry a runnable acceptance meter? The SAME predicate `runCompleteLoop` uses
 *  (`extra.acceptance`, non-blank), kept in one place so "has a meter" cannot drift between the two
 *  completion paths. */
function hasAcceptanceMeter(task: Task): boolean {
  const meter = (task.extra as Record<string, unknown> | undefined)?.acceptance;
  return typeof meter === "string" && meter.trim() !== "";
}

/**
 * WHO put the task in `actualStatus`, and WHEN — read off the workspace's own transition carrier
 * (`.quay/task-status-events.jsonl`, the shipping reader; never re-parsed here).
 *
 * Deliberately narrow: only a record whose `to` IS the status we observed counts, so the answer is
 * always "the write that landed the task where it is", never "the last thing that touched the file"
 * (a creation record for a task that is now ready would be a MISATTRIBUTION — the caller would be
 * told the wrong actor advanced it, which is worse than saying nothing).
 *
 * Returns null when the question cannot be answered from the carrier (no `workspaceRoot`, no
 * carrier, no matching record, an unreadable file). ⛔ Never a guessed actor or a fabricated
 * timestamp (hard rule 6): the reason then carries no parenthetical at all rather than a plausible
 * looking invention.
 */
function describeAdvancer(workspaceRoot: string | undefined, taskId: string, actualStatus: string): string | null {
  if (!workspaceRoot) return null;
  let transitions;
  try {
    transitions = readTaskStatusTransitions(workspaceRoot).transitions;
  } catch {
    return null;
  }
  let landing = null;
  for (const t of transitions) {
    if (t.taskId === taskId && t.to === actualStatus) landing = t;
  }
  if (landing === null) return null;
  const who = landing.actor?.id ?? landing.actor?.kind ?? null;
  const when = landing.at;
  if (who !== null && when !== null) return `by ${who}, ${when}`;
  if (who !== null) return `by ${who}`;
  if (when !== null) return `at ${when}`;
  return null;
}

export interface RetreatResult {
  ok: boolean;
  to: string | null;
  /** exitCode mirrors what process.exitCode is/was set to (1 on error, 0 on success). */
  exitCode: number;
}

/**
 * `quay complete <task>` — precondition status==="ready"; run the acceptance
 * gate; on pass write status=done + log a `complete` pass event; on fail exit 1,
 * status UNCHANGED. Not-`ready` → exit 1, no gate, no write (store.write does not
 * enforce edges and acceptance is status-independent — the guard is load-bearing).
 */
export async function runComplete({ client, id, logPath, actor = "quay-cli", workspaceRoot, actorKind, correlationId, log = stdoutLog }: LifecycleArgs): Promise<LifecycleResult> {
  const task = await client.taskGet(id);
  if (!task) throw new Error(`no such task: ${id}`);
  if (task.status !== TASK_STATUS.READY) {
    const reason = `illegal transition: ${task.status} cannot complete (must be ready)`;
    log(reason);
    // @deprecated — process.exitCode set for CLI backward-compat; MCP callers should
    // read the returned exitCode field and reset process.exitCode after the call.
    process.exitCode = 1;
    return { ok: false, reason, exitCode: 1 };
  }

  // ADR-007 per-milestone predicate — the dark-axis record is a PRECONDITION of landing, checked
  // before the acceptance meter: a task that has not consulted the dark axes must not reach the
  // point of being judged on L_T alone (the ADR's own forbidden outcome). No-op unless the
  // workspace declares ADR-007 — see workspaceEnforcesDarkAxis.
  const darkAxisFail = await enforceDarkAxis({ client, id, logPath, actor, workspaceRoot, log });
  if (darkAxisFail) return darkAxisFail;

  const { ok, reason } = await runGate({ client, id, gate: "acceptance", logPath, actor, workspaceRoot });
  if (!ok) {
    log(`FAIL — ${reason}`);
    // @deprecated — process.exitCode set for CLI backward-compat; MCP callers should
    // read the returned exitCode field and reset process.exitCode after the call.
    process.exitCode = 1;
    return { ok: false, reason, exitCode: 1 };
  }
  await client.taskWrite({ id, status: TASK_STATUS.DONE, expectedStatus: TASK_STATUS.READY, ...provenanceOf({ actorKind, correlationId }) });
  appendGateEvent(
    logPath,
    mkLifecycleEvent({ id, gate: "complete", actor, verdict: "pass", payload: { from: TASK_STATUS.READY, to: TASK_STATUS.DONE } })
  );
  log("PASS — status=done");
  return { ok: true, reason, exitCode: 0 };
}

export interface LoopCompleteArgs extends LifecycleArgs {
  /** loop verification evidence (verification-round-N full-suite green + AC/DoD
   *  checked by outer 1b). Recorded in the `complete` event payload. */
  verifiedBy?: string;
}

/**
 * `quay-loop complete <task>` — the loop's completion path AS the gate engine
 * (gap-loop-completion-path-produces-zero-gateevents). The outer async closure
 * pass (orchestrator-loop-tick.md step 1b "翻 done") routes its ready→done flip
 * through THIS instead of writing `status: done` directly, so a loop-completed
 * task records a `complete` pass GateEvent exactly like the CLI's `quay complete`
 * does — the loop's meter is runnable, not silently unasserted.
 *
 * CLI-consistency with `runComplete`:
 *   - precondition status === "ready"; not-ready → exit 1, NO gate, NO write.
 *   - when the task carries an acceptance meter it is RUN through the same
 *     `runGate` engine the CLI uses ("meter is runnable"); a fail keeps status
 *     unchanged (exit 1), exactly like `quay complete`.
 *   - a loop task with NO meter (the loop's acceptance is the verification-round,
 *     which the outer already confirmed) has `verifiedBy` recorded as the
 *     acceptance evidence instead.
 * On pass: write status=done (CAS `expectedStatus:"ready"`) + append a `complete`
 * pass event to `logPath` (`.quay/gate-events.jsonl`), readable via gate-log.
 */
export async function runCompleteLoop({ client, id, logPath, actor = "quay-loop", workspaceRoot, verifiedBy, actorKind, correlationId, log = stdoutLog }: LoopCompleteArgs): Promise<LifecycleResult> {
  const task = await client.taskGet(id);
  if (!task) throw new Error(`no such task: ${id}`);
  if (task.status !== TASK_STATUS.READY) {
    const reason = `illegal transition: ${task.status} cannot complete (must be ready)`;
    log(reason);
    // @deprecated — process.exitCode set for CLI backward-compat; MCP callers should
    // read the returned exitCode field and reset process.exitCode after the call.
    process.exitCode = 1;
    return { ok: false, reason, exitCode: 1 };
  }

  // ADR-007 per-milestone predicate — same precondition as runComplete: the loop's completion path
  // must not be a way AROUND the dark-axis requirement (it exists so the loop's ready→done flip
  // records a GateEvent instead of writing status directly; a flip that skipped this check would be
  // exactly the L_T-only judgment ADR-007 forbids). No-op unless the workspace declares ADR-007.
  const darkAxisFail = await enforceDarkAxis({ client, id, logPath, actor, workspaceRoot, log });
  if (darkAxisFail) return darkAxisFail;

  const meter = (task.extra as Record<string, unknown>)?.acceptance;
  const hasMeter = typeof meter === "string" && meter.trim() !== "";
  let acceptanceReason = verifiedBy ?? "loop verification";
  if (hasMeter) {
    const gate = await runGate({ client, id, gate: "acceptance", logPath, actor, workspaceRoot });
    acceptanceReason = gate.reason;
    if (!gate.ok) {
      log(`FAIL — ${gate.reason}`);
      // @deprecated — process.exitCode set for CLI backward-compat; MCP callers should
      // read the returned exitCode field and reset process.exitCode after the call.
      process.exitCode = 1;
      return { ok: false, reason: gate.reason, exitCode: 1 };
    }
  }

  await client.taskWrite({ id, status: TASK_STATUS.DONE, expectedStatus: TASK_STATUS.READY, ...provenanceOf({ actorKind, correlationId }) });
  appendGateEvent(
    logPath,
    mkLifecycleEvent({
      id,
      gate: "complete",
      actor,
      verdict: "pass",
      payload: { from: TASK_STATUS.READY, to: TASK_STATUS.DONE, ...(verifiedBy ? { verifiedBy } : {}) },
    })
  );
  log("PASS — status=done (loop)");
  return { ok: true, reason: acceptanceReason, exitCode: 0 };
}

/** Minimum non-whitespace length for a forced-completion reason (`runCompleteOutOfBand`). The reason
 *  IS the deliverable of the out-of-band channel — a blank/one-word justification must not be
 *  enough to force a task to `done` with no gate verdict behind it. Kept here (not in the MCP
 *  handler) so every caller of the channel — MCP `task_write` today, any future surface — validates
 *  the same way, one definition. */
export const MIN_COMPLETE_REASON_CHARS = 8;

export interface OutOfBandCompleteArgs extends LifecycleArgs {
  /** REQUIRED: why this task is being forced to `done` without a gate verdict. Recorded in the
   *  `complete` event payload as `verifiedBy`, so the forced completion is auditable after the
   *  fact — the ledger entry is the point of the channel, not a side effect. */
  reason: string;
  /** Optional CAS guard. Omitted ⇒ the status READ from the task is used, which is the same
   *  compare-and-swap every other lifecycle write performs. Supplied ⇒ the caller's expectation
   *  wins, so a stale `expectedStatus` still fails closed (ConflictError) instead of being silently
   *  re-based on the current read. */
  expectedStatus?: string;
}

/**
 * The explicit OUT-OF-BAND completion channel
 * (gap-silent-completion-path-writes-no-gate-event).
 *
 * WHY THIS EXISTS: the invariant "reaching `done` implies a `complete` GateEvent" is asserted after
 * the fact by `gate-event-coverage-check`, but a bare Provider-ABI status write produces a `done`
 * task with ZERO events — measured 2026-09-30 (`gap-ac292-…`, a `task_write` that flipped
 * `needs-human → done`): the coverage judge is fail-closed and sits BEFORE the suite in the static
 * gate chain, so one unrecorded landing stalled every code delta's fan-in for a full day. A
 * detection that costs a day of throughput is not a "harmless red reading"; the invariant has to
 * hold on the WRITE side too.
 *
 * WHAT IT IS: the ONE sanctioned way to reach `done` without a gate verdict. It writes
 * `status=done` AND appends the `complete` pass GateEvent ITSELF, so a caller cannot separate the
 * status write from its ledger entry — that inseparability IS the mechanism. `reason` is REQUIRED
 * (see MIN_COMPLETE_REASON_CHARS); too short ⇒ refuse with NO write and NO event.
 *
 * DELIBERATELY NOT `runComplete`: that path (and `runCompleteLoop`) requires `ready` and runs the
 * acceptance meter. The whole point of this channel is to reach `done` from a state the normal
 * promote path refuses — `needs-human` (where a task legitimately ends up after its block is
 * resolved) or a meterless task whose completion evidence is the verification round. Forcing those
 * through retreat→promote→complete is a three-step, memory-dependent path; this is the one call.
 *
 * It still honours the ADR-007 dark-axis precondition that both sibling completion paths enforce —
 * "forced" must not mean "a way around the dark axes".
 */
export async function runCompleteOutOfBand({ client, id, logPath, actor = "quay-cli", workspaceRoot, reason, expectedStatus, actorKind, correlationId, log = stdoutLog }: OutOfBandCompleteArgs): Promise<LifecycleResult> {
  const reasonChars = typeof reason === "string" ? reason.replace(/\s+/g, "").length : 0;
  if (reasonChars < MIN_COMPLETE_REASON_CHARS) {
    const r = `out-of-band completion refused: reason must carry ≥${MIN_COMPLETE_REASON_CHARS} non-whitespace chars (got ${reasonChars}) — a forced completion must record WHY it bypassed the gate`;
    log(r);
    // @deprecated — process.exitCode set for CLI backward-compat; MCP callers should
    // read the returned exitCode field and reset process.exitCode after the call.
    process.exitCode = 1;
    return { ok: false, reason: r, exitCode: 1 };
  }
  const task = await client.taskGet(id);
  if (!task) throw new Error(`no such task: ${id}`);

  // Same ADR-007 precondition as runComplete / runCompleteLoop: forcing done is not a way AROUND the
  // dark-axis requirement. No-op unless the workspace declares ADR-007.
  const darkAxisFail = await enforceDarkAxis({ client, id, logPath, actor, workspaceRoot, log });
  if (darkAxisFail) return darkAxisFail;

  const from = task.status;
  await client.taskWrite({ id, status: TASK_STATUS.DONE, expectedStatus: expectedStatus ?? from, ...provenanceOf({ actorKind, correlationId }) });
  appendGateEvent(
    logPath,
    mkLifecycleEvent({
      id,
      gate: "complete",
      actor,
      verdict: "pass",
      payload: { from, to: TASK_STATUS.DONE, verifiedBy: reason, via: "out-of-band" },
    })
  );
  log(`PASS — status=done (out-of-band, ${from} → done)`);
  return { ok: true, reason, exitCode: 0 };
}

/**
 * `quay adjudicate <task>` — independent, read-only audit pass. Records the
 * mechanical state it can observe (`client.taskCheck`) as an `audit` GateEvent,
 * WITHOUT delegating verdict authority to it. Never writes status; exit 0 always
 * (proposal §"record-only in v0").
 */
export async function runAdjudicate({ client, id, logPath, actor = "quay-cli", log = stdoutLog }: LifecycleArgs): Promise<LifecycleResult> {
  const task = await client.taskGet(id);
  if (!task) throw new Error(`no such task: ${id}`);
  const r = await client.taskCheck(id);
  // ⛔ Through the one mapping (gap-goal-gate-verdict-single-mapping-not-evaluated). `taskCheck`
  // is boolean-only BY CONTRACT ("are all ACs ticked") — it has no not-evaluated answer to
  // give, so `verdictFromGateCheck`'s fallback IS its complete mapping; passing it explicitly
  // keeps this write point from hand-rolling a binary ternary the next reader would have to
  // re-audit. If taskCheck ever grows a third state, this call site needs no change.
  const auditVerdict = verdictFromGateCheck({ ok: r.ok });
  appendGateEvent(
    logPath,
    mkLifecycleEvent({
      id,
      gate: "audit",
      actor,
      verdict: auditVerdict,
      payload: { reason: r.reason, observed_status: task.status },
    })
  );
  log(`AUDIT ${auditVerdict} — ${r.reason}`);
  return { ok: r.ok, reason: r.reason, exitCode: 0 };
}

/**
 * `quay promote <task>` — one legal forward step over TRANSITIONS. `ready→done`
 * delegates to runComplete (the single gate-guarded path to done); `todo→ready`
 * runs the `dod` author gate then writes. Illegal forward edge → throws.
 */
export async function runPromote({ client, id, logPath, actor = "quay-cli", workspaceRoot, actorKind, correlationId, expectStatus, log = stdoutLog }: PromoteArgs): Promise<PromoteResult> {
  const task = await client.taskGet(id);
  if (!task) throw new Error(`no such task: ${id}`);

  // ── THE CALLER-INTENT GUARD (gap-lifecycle-promote-silently-walks-next-edge-after-concurrent-advance)
  // Without it this verb answers a question the caller did not ask: the edge it walks is chosen from
  // the status it just READ, so a caller that meant todo→ready and lost a race (the promotion-driver
  // flipped the task 1.277s earlier, measured 2027-01-01) silently gets ready→done instead — a
  // different edge, a different gate (acceptance, not dod), and possibly a completed task.
  //
  // ⛔ NOT A GATE VERDICT: this returns BEFORE `assertTransition` and before any `runGate`/`runComplete`
  // call, so it appends ZERO GateEvents. A "the call could not be honoured" answer must not be
  // spelled like "a gate failed" (hard rule 3b) — hence its own `outcome` discriminator, not just prose.
  if (typeof expectStatus === "string" && task.status !== expectStatus) {
    const advancedBy = describeAdvancer(workspaceRoot, id, task.status);
    const reason =
      `already-advanced: expected ${expectStatus} but actual ${task.status}` +
      (advancedBy === null ? "" : ` (${advancedBy})`);
    log(reason);
    // @deprecated — process.exitCode set for CLI backward-compat; MCP callers should
    // read the returned exitCode field and reset process.exitCode after the call.
    process.exitCode = 1;
    return { ok: false, reason, to: null, exitCode: 1, outcome: "already-advanced" };
  }

  assertTransition(task.status, "forward");
  const next = legalForward(task.status);

  if (task.status === TASK_STATUS.READY) {
    // `log` is forwarded: without it the delegated completion would print its PASS/FAIL line to
    // stdout, i.e. exactly the MCP channel this sink exists to leave alone.
    const r = await runComplete({ client, id, logPath, actor, workspaceRoot, actorKind, correlationId, log });
    // NAME THE EDGE THAT WAS ACTUALLY WALKED — but ONLY for a caller that DECLARED its intent.
    //
    // WHY CONDITIONED ON `expectStatus`: this task's AC2 and its DoD both pin the DEFAULT path to
    // "逐字一致 / 行为差异为 0", and the default path is precisely this delegate — so enriching its
    // failure text unconditionally would break the invariant it must preserve. AC3 asks for the note
    // on the "no meter, status=ready, delegated to runComplete" failure; the coherent scope for it is
    // the caller that named the edge it meant (`expectedStatus=ready`), because THAT is the caller for
    // whom "which edge ran" is a question at all. A caller that declares nothing keeps the old
    // sentence, verbatim, including the acceptance gate's own wording.
    //
    // The gate's own sentence is APPENDED to, never replaced — the meter's reason is evidence, and a
    // rewritten one would stop matching what the gate actually decided.
    if (!r.ok && expectStatus !== undefined && !hasAcceptanceMeter(task)) {
      const reason = `promote walked ready→done, not todo→ready (you declared expectedStatus=${expectStatus}; the task had already left todo); completing requires an acceptance meter — ${r.reason}`;
      log(reason);
      return { ...r, reason, to: null };
    }
    return { ...r, to: r.ok ? TASK_STATUS.DONE : null };
  }

  // todo→ready: the author gate.
  const { ok, reason } = await runGate({ client, id, gate: "dod", logPath, actor, workspaceRoot });
  if (!ok) {
    log(`FAIL — ${reason}`);
    // @deprecated — process.exitCode set for CLI backward-compat; MCP callers should
    // read the returned exitCode field and reset process.exitCode after the call.
    process.exitCode = 1;
    return { ok: false, reason, to: null, exitCode: 1 };
  }
  await client.taskWrite({ id, status: next!, expectedStatus: task.status, ...provenanceOf({ actorKind, correlationId }) });
  appendGateEvent(
    logPath,
    mkLifecycleEvent({ id, gate: "promote", actor, verdict: "pass", payload: { from: task.status, to: next } })
  );
  log(`PROMOTE ${task.status} → ${next}`);
  return { ok: true, reason, to: next, exitCode: 0 };
}

/**
 * The `**RETREATED` / 搁置 marker (tasks/gap-retreated-state-not-mechanized) — the mechanical
 * "retreated / shelved" state a task carries after a retreat (load-induced red rollback that must
 * NOT be re-dispatched until the fix-scope gate lands and the marker is removed — 解除搁置).
 *
 * The DETECTION side lives in the plugin: plugin/scripts/ready-pool-check.ts defines the canonical
 * `RETREATED_MARKER_RE` (which slot-refill.ts reuses — single source, no parallel copy within the
 * plugin). THIS module is the WRITE side. Core stays dependency-free (engine.ts:23 — the Core
 * package must not import the plugin), so the detection anchor is reproduced here, NOT imported —
 * the writer's output must satisfy exactly the same line-start bold `**RETREATED` (optional
 * blockquote) anchor the reader tests. Position-based (hard-rule ②): only the bold line-start
 * MARKER matches — a prose mention of "retreated" is not a marker.
 */
export const RETREATED_MARKER_RE = /^\s*(?:>\s*)?\*\*RETREATED\b/im;

/** Prepend the `**RETREATED` / 搁置 marker to a task body (every retreat is a shelve — the reason
 *  is the retreat's deliverable, carried inline for traceability). Fail-open on non-string: a
 *  retreat still flips status; marking is best-effort over a present body, exactly like
 *  uncheckAcBoxes. Idempotent: a body already carrying the marker is returned unchanged (a
 *  re-retreat must not stack duplicate marker lines). */
function addRetreatedMarker(body: string, reason: string): string {
  if (typeof body !== "string") return body;
  if (RETREATED_MARKER_RE.test(body)) return body;
  // Collapse the reason to a single line — a retreat reason is user prose; newlines would break the
  // line-start marker anchor (the reader's `^` is per-line).
  const oneLine = reason.replace(/\s+/g, " ").trim();
  const marker = `> **RETREATED / 搁置（${oneLine}）**`;
  return `${marker}\n\n${body.replace(/^\s+/, "")}`;
}

/**
 * Uncheck every checked box in the task's `## Acceptance Criteria` section
 * (`- [x]` / `- [X]` → `- [ ]`) — the retreat done→ready semantic
 * (gap-not-yet-flipped-blocks-retreated-ac83-class). A retreat rolls a task
 * back from done; its ACs must reflect that its completion claim is void, so
 * slot-refill's not-yet-flipped guard (merged + AC>50% ⇒ landed ⇒ don't
 * re-dispatch) doesn't keep re-judging a retreated task as landed on stale
 * completion checkboxes.
 *
 * Recognizes the shape-aware AC heading family (the same forms the author→ready
 * gate accepts): `## AC`, `## AC（draft）`, `## AC (draft)`,
 * `## Acceptance Criteria`. A body with an unrecognized AC heading is returned
 * UNCHANGED (fails open — retreat still flips status; unchecking is best-effort
 * over recognized shapes, exactly like the gate's own shape dispatch).
 */
function uncheckAcBoxes(body: string): string {
  // Guard: task bodies are always strings on real Tasks, but stub/test clients
  // may construct a task without a `body` field — fail open (return as-is).
  if (typeof body !== "string") return body;
  const lines = body.split("\n");
  let inAc = false;
  const out: string[] = new Array(lines.length);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^##\s/.test(line)) {
      inAc = /^##\s+(?:AC(?:（[^）]*）| \([^)]*\))?|Acceptance Criteria)\s*$/.test(line);
      out[i] = line;
      continue;
    }
    if (inAc && /^\s*-\s+\[[xX]\]/.test(line)) {
      out[i] = line.replace(/^(\s*-\s+)\[[xX]\]/, "$1[ ]");
      continue;
    }
    out[i] = line;
  }
  return out.join("\n");
}

/**
 * `quay retreat <task> --reason <r>` — one legal backward step over TRANSITIONS.
 * `--reason` is REQUIRED (it IS the deliverable of a retreat): missing/empty →
 * exit 1, no write. Illegal back edge → throws. No gate runs — retreat rolls
 * back regardless; the reason is recorded in the payload.
 *
 * AC83 (gap-not-yet-flipped-blocks-retreated-ac83-class): a done→ready retreat
 * ALSO unchecks the task's AC checkboxes — the retreat must not leave the body
 * "claiming" completion (e.g. AC 89% from fixture-injected evidence) when the
 * task is rolled back for re-verification. Only the done→ready edge touches
 * ACs; ready→todo / needs-human→todo roll back before completion, so their
 * (normally unchecked) ACs are left alone.
 */
export async function runRetreat({ client, id, reason, logPath, actor = "quay-cli", actorKind, correlationId, log = stdoutLog }: RetreatArgs): Promise<RetreatResult> {
  if (typeof reason !== "string" || reason.trim() === "") {
    console.error("quay retreat: --reason <r> is required (the reason is the deliverable of a retreat)");
    // @deprecated — process.exitCode set for CLI backward-compat; MCP callers should
    // read the returned exitCode field and reset process.exitCode after the call.
    process.exitCode = 1;
    return { ok: false, to: null, exitCode: 1 };
  }
  const task = await client.taskGet(id);
  if (!task) throw new Error(`no such task: ${id}`);
  assertTransition(task.status, "back");
  const prev = legalBack(task.status);

  const baseBody = task.status === TASK_STATUS.DONE ? uncheckAcBoxes(task.body) : task.body;
  // RETREATED WRITE SIDE (tasks/gap-wiring-C-retreat-write-side): the done→ready retreat writes the
  // `**RETREATED` / 搁置 marker (gap-retreated-state-not-mechanized) — the mechanical signal the
  // detection side (ready-pool-check `isRetreated` / slot-refill step-4 defer "retreated") reads.
  // A done→ready retreat leaves the task READY (a dispatch candidate) but SHELVED; the marker is
  // what keeps it out of dispatch until 解除搁置 (removing the marker line). Before this wiring the
  // write side was missing: 0 task files carried the marker and the detection side never saw a real
  // retreat. done→ready ALSO unchecks AC boxes (AC83). ready→todo / needs-human→todo roll back to
  // todo (NOT a dispatch candidate) so they write NO marker and NO body patch — retreat body
  // mutations stay edge-scoped (retreat-ac-uncheck.test.mjs pins ready→todo as a no-body-patch
  // edge; a non-shelved re-triage must be dispatchable again once re-promoted to ready).
  const body = task.status === TASK_STATUS.DONE ? addRetreatedMarker(baseBody, reason) : baseBody;
  await client.taskWrite({
    id,
    status: prev!,
    expectedStatus: task.status,
    ...(body !== task.body ? { body } : {}),
    ...provenanceOf({ actorKind, correlationId }),
  });
  appendGateEvent(
    logPath,
    mkLifecycleEvent({ id, gate: "retreat", actor, verdict: "pass", payload: { from: task.status, to: prev, reason } })
  );
  log(`RETREAT ${task.status} → ${prev} (${reason})`);
  return { ok: true, to: prev, exitCode: 0 };
}
