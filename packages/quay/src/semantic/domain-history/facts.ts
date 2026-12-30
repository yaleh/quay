// domain-history/facts.ts — the FIVE fact families the task-only interim slice did not collect
// (GOAL-932 / AC-1105; task gap-domain-history-goal-commit-attempt-facts, Q5).
//
// ── WHAT THIS IS ────────────────────────────────────────────────────────────────────────────────
// Small collectors, ONE per source family the Q1 contract already names (`goal`, `commit`, `event`,
// `attempt`, `session-ref`), each returning ONE contract-shaped reading. They are registered through
// the Q1 seam (`registry.ts#registerFactSource`) and dispatched by it (`dispatchFactSource`), so the
// collection path is a MAP LOOKUP — adding a family is a registration, ⛔ never a `switch` here.
//
// ⛔ IT DOES NOT REIMPLEMENT STORAGE. The families are read through the readers this checkout
// ALREADY ships:
//   · goals        — `core/goal-store-reads.ts#createGoalReads` (frontmatter + `statusLog`);
//   · events       — TWO carriers, each named on its own fact: `.quay/gate-events.jsonl` (the
//                    carrier `core/gate-event-store.ts` writes) AND `.quay/task-status-events.jsonl`
//                    through `domain/task-status-events.ts#readTaskStatusTransitions` — the same
//                    reader `quay task log`/`quay task trace` publish, ⛔ not a second parser. A gate
//                    event may name a TASK or a CRITERION: a criterion event is bound to the frozen
//                    tasks whose `goal_ac` links it, and the chain that bound it is recorded;
//   · attempts     — `observation/records.ts#readFanInAttempts` (the ONE reader web/CLI/MCP share);
//   · commits      — `git log` over the selected workspace's own repository (object SHAs, parents,
//                    author/committer clocks — read, ⛔ never synthesized);
//   · session-refs — an OPAQUE, scope-qualified digest of the session id an attempt record carries.
//                    ⛔ No session content, no message text and no localStorage/UI id is ever read or
//                    emitted: the ref is a hash, and the only fact it carries is that one existed.
//
// ── THE STATES DO NOT COLLAPSE (硬规则 3) ───────────────────────────────────────────────────────
// An unreadable carrier is `read-failed`; a carrier this workspace never wrote is `absent`; a family
// a provider cannot expose is `unsupported`; a family no collector was registered for is `unimported`;
// a carrier that moved under the read is `rotation`; a read that had to stop is `truncated` WITH the
// records it did read and a counted `omitted`. ⛔ None of them is `evaluated-zero`, and `evaluated-*`
// always carries the EXACT number of selected records (`recordCount`), never a page size.
//
// ── PAGES, NOT A BOUNDED CORPUS (Plan 5) ───────────────────────────────────────────────────────
// Every family enumerates its FULL selected set into bounded PAGES: `pages[i]` carries the count, the
// cursor it started at and the cursor that continues it, and `hasMore` is true exactly when another
// page exists. The bundle's `recordCount` is the total of those pages — a page size can never be
// read as the corpus size, because the corpus size is stated beside it.
//
// ── SEMANTIC SEPARATION (Plan 2/3, AC2) ────────────────────────────────────────────────────────
// One `AttemptFact` carries FOUR INDEPENDENT readings: the PROCESS attempt (`process.finalState`),
// the MECHANICAL FAN-IN outcome (`fanIn.outcome`), and — on the report side — the task's own status
// and the goal's own state. ⛔ No field is derived from another: a task can read `done` under an
// exited-not-landed attempt, and an `achieved` goal record can sit over pending ACs.
//
// ── ATTEMPT IDENTITY IS NOT run_id (Plan 4) ───────────────────────────────────────────────────
// `wk-prod-anchor` is REUSED for every dispatched worker in this workspace, so a `run_id`-only key
// would merge distinct attempts. An attempt's identity is
//     `<task>#<carrier-position>-<content-fingerprint>`
// — the workspace scope travels on the fact's own `workspaceScope`, the carrier position and the
// fingerprint of the record's bytes make a re-read of the SAME row stable and two rows under one
// `run_id` distinct.

import fs from "node:fs";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { spawnSync } from "node:child_process";

import {
  canonicalJson,
  type ClockPrecision,
  type FieldAuthority,
  type SourceCoverage,
  type SourceKind,
  type SourceState,
  type TemporalReading,
} from "./contract.ts";
import {
  createFactSourceRegistry,
  describeFactSources,
  dispatchFactSource,
  registerFactSource,
  type FactSourceInput,
  type FactSourceReading,
  type FactSourceRegistry,
  type RegistryRefusal,
} from "./registry.ts";
import { sha256Hex } from "../../kernel/sha256.ts";
import { isPlainRecord } from "../../kernel/plain-record.ts";
import { readFanInAttempts, type FanInAttempt, type FanInAttemptsResult } from "../../observation/records.ts";
import { createGoalReads } from "../../core/goal-store-reads.ts";
import { readTaskStatusTransitions } from "../../domain/task-transition.ts";

// ── identity of the artifact ────────────────────────────────────────────────────────────────

export const DOMAIN_FACTS_SCHEMA = "quay-domain-history-facts/v1";
export const DOMAIN_FACTS_PRODUCER = "quay-domain-history-facts-collector/v1";

/** The five families THIS collector reads. `task` is the snapshot's own family (Q2), ⛔ not re-read
 *  here — two readers of one store would be two corpora. */
export const FACT_FAMILIES = ["goal", "commit", "event", "attempt", "session-ref"] as const;
export type FactFamily = (typeof FACT_FAMILIES)[number];

/** How a commit was matched to a task/goal. `explicit-path` (the commit's own message names
 *  `tasks/<id>.md`) and `structured-trailer` (`Task: <id>`) are STRUCTURED; `message-reference` is a
 *  bare id token; `inferred` is a subject-line heuristic. ⛔ A message mention is NEVER a verified
 *  implementation commit, and ⛔ no basis is proof that any acceptance passed. */
export const COMMIT_LINK_BASES = ["explicit-path", "structured-trailer", "message-reference", "inferred"] as const;
export type CommitLinkBasis = (typeof COMMIT_LINK_BASES)[number];

// ── clocks ─────────────────────────────────────────────────────────────────────────────────

function eventAt(iso: string | null): TemporalReading {
  return iso === null
    ? { basis: "event", precision: "unknown", at: null, interval: null }
    : { basis: "event", precision: "second", at: iso, interval: null };
}

function observedAt(iso: string | null, precision: ClockPrecision = "second"): TemporalReading {
  return iso === null
    ? { basis: "observed", precision: "unknown", at: null, interval: null }
    : { basis: "observed", precision, at: iso, interval: null };
}

function isoOrNull(value: unknown): string | null {
  // ⛔ A value that does not parse is NOT a clock: keeping the string would let a malformed instant
  // be compared as if it were time.
  if (typeof value !== "string" || value.trim() === "") return null;
  return Number.isFinite(Date.parse(value)) ? value : null;
}

// ── the fact items ─────────────────────────────────────────────────────────────────────────

export interface FactItemBase {
  /** A SAFE, workspace-relative handle (`contract.ts#locatorRefProblem`): the goal id, the commit
   *  sha, the gate-event id, the attempt identity, the opaque session ref. It is what an evidence
   *  locator cites — ⛔ never a path, a scheme or a URL. */
  factId: string;
  source: FactFamily;
  /** The frozen reading's bytes (canonical JSON, bounded by construction). An evidence span over
   *  `[0, raw.length)` re-derives its `rawHash`, so a citation is byte-checkable. */
  raw: string;
  rawHash: string;
  /** The clock of the OBSERVATION that produced this fact (⛔ not a claim about the fact's own time). */
  observedAt: TemporalReading;
  authority: FieldAuthority;
}

export interface GoalFact extends FactItemBase {
  source: "goal";
  /** `GOAL-*` (an outcome) or `AC-*` (a criterion under one). */
  recordKind: "goal" | "criterion";
  title: string;
  /** The record's OWN status word, verbatim (`active` / `achieved` / `draft` / …). */
  status: string | null;
  /** criterion → its goal; a goal → null. */
  parentGoal: string | null;
  /** criterion records only: sha256 of the criterion command (⛔ not the command's text, which is
   *  executable code and not a semantic reading). */
  criterionHash: string | null;
  /** TASKS that name this record (a task row's `goal_ac`), from the frozen selection. */
  taskLinks: Array<{ taskId: string; basis: "task-goal-ac-field" }>;
  /** The record's own status transitions, when the store carries them (`statusLog`). */
  statusLog: Array<{ at: string | null; from: string | null; to: string | null; actor: string | null; reason: string | null }>;
}

export interface CommitFact extends FactItemBase {
  source: "commit";
  sha: string;
  parents: string[];
  /** The AUTHOR's own clock and the COMMITTER's own clock, verbatim (two different readings). */
  authorAt: string | null;
  committedAt: string | null;
  subject: string;
  links: Array<{ targetKind: "task" | "goal"; targetId: string; basis: CommitLinkBasis; matchedText: string; verifiedImplementation: false }>;
  /** `linked` ⇔ at least one link matched; `unresolved` ⇔ none did (the honest reading — ⛔ not
   *  "no task", which would assert something the message did not say). */
  linkState: "linked" | "unresolved";
  /** Tokens that LOOK like task/goal ids but name nothing in the frozen selection. Kept so an
   *  ambiguous/unresolved match stays auditable instead of being silently dropped. */
  unmatchedTargets: string[];
}

/** An event fact. The family has TWO carrier owners, and each fact names which one it came from: a
 *  gate event (a gate's verdict on a task OR on a criterion) and a task-lifecycle transition (a
 *  status write recorded by `appendTaskStatusEvent`). ⛔ They are one family because they are read,
 *  paged, frozen and cited the same way — but a reader can always tell them apart, so 「没有 gate
 *  事件」 and 「没有生命周期事件」 can never be the same reading. */
export interface EventFact extends FactItemBase {
  source: "event";
  carrier: "gate-events" | "task-status-events";
  eventId: string;
  /** The CARRIER RECORD's own item id: a gate event's `item_id` (a task id OR a criterion id), or a
   *  transition's task id. ⛔ This is what the carrier names — not necessarily a selected task. */
  itemId: string;
  /** Gate events only; null on a lifecycle transition. */
  gate: string | null;
  /** The gate's own verdict word (`pass` / `fail` / …), verbatim; null on a lifecycle transition. */
  verdict: string | null;
  /** Lifecycle only: the transition's own words (`from` → `to`, `kind`), verbatim. */
  from: string | null;
  to: string | null;
  kind: string | null;
  actor: string | null;
  at: string | null;
  /** The event payload's own `reason`, verbatim, when it carries one. */
  reason: string | null;
  /** Whether the carrier itself says this record was DERIVED (`git` reconcile) rather than written by
   *  a live writer. ⛔ An inferred transition is never promoted to a recorded one. */
  recordSource: "task-status-events" | "git";
  inferred: boolean;
  /** HOW this event was bound to the frozen selection — AUDITABLE, and ⛔ never decided by a verdict.
   *  `direct-task` ⇔ the carrier's own item id IS a selected task; `linked-criterion` ⇔ it names an
   *  AC that a frozen task row's `goal_ac` links (`chain` names the AC and its goal); `linked-goal` ⇔
   *  it names the goal those tasks sit under. An event that matches none of these is NOT collected
   *  (the selection is a selection). */
  association: {
    basis: "direct-task" | "linked-criterion" | "linked-goal";
    targetId: string;
    taskIds: string[];
    chain: string[];
  };
}

export interface AttemptFact extends FactItemBase {
  source: "attempt";
  attemptId: string;
  workspaceScope: string;
  taskId: string | null;
  /** The launcher's run id — REUSED across attempts (`wk-prod-anchor`), ⛔ not an identity. */
  runId: string | null;
  /** The attempt's position in the carrier (0-based, oldest first) — half of the identity. */
  carrierPosition: number;
  /** sha256 of the record's own bytes, truncated to 12 hex — the other half of the identity. */
  contentFingerprint: string;
  /** Where in the carrier this row was found (a stable locator, not a clock). */
  sourceLocator: { carrier: string; position: number; fingerprint: string };
  /** THE PROCESS ATTEMPT, as the driver's record states it. */
  process: {
    finalState: string | null;
    exitCode: number | null;
    signal: string | null;
    timedOut: boolean | null;
    failureReason: string | null;
  };
  /** THE MECHANICAL FAN-IN, as its own record states it (⛔ never inferred from `process`). */
  fanIn: {
    outcome: string | null;
    step: string | null;
    reason: string | null;
    landedSha: string | null;
    suiteLog: string | null;
    fanInLog: string | null;
  };
  /** EVERY instant the record carries, each in its OWN slot. `null` ⇔ the record does not state it. */
  times: {
    dispatchedAt: string | null;
    startedAt: string | null;
    processExitedAt: string | null;
    endedAt: string | null;
    fanInEndedAt: string | null;
    suiteStartedAt: string | null;
    suiteEndedAt: string | null;
    writtenAt: string | null;
  };
  /** WHAT `times.endedAt` MEANS for this record. `process-exit` ⇔ the record states the process
   *  exit instant separately and `ended_at` agrees with it; `observation-write` ⇔ `ended_at` is when
   *  the driver WROTE the record (the process-exit instant is not stated); `unknown` ⇔ no end at all. */
  endedAtBasis: "process-exit" | "observation-write" | "unknown";
  /** The attempt's intervals. An interval whose end is NOT stated stays OPEN (`openEnded: true`,
   *  `end: null`) and is read against `observedThrough` — ⛔ never closed with an invented instant. */
  intervals: {
    process: { start: string | null; end: string | null; openStart: boolean; openEnded: boolean };
    fanIn: { start: string | null; end: string | null; openStart: boolean; openEnded: boolean };
  };
  /** The observation cutoff this attempt was read against. */
  observedThrough: string | null;
  /** OPAQUE. The id of the `session-ref` fact this attempt carries, or null when it carries none. */
  sessionRefId: string | null;
}

export interface SessionRefFact extends FactItemBase {
  source: "session-ref";
  /** A digest — ⛔ never the session id itself, never any message/UI content. */
  opaqueRef: string;
  /** The scope the opaque ref was derived under (the same opaque ref in another workspace is a
   *  different fact). */
  scope: string;
}

export type DomainFact = GoalFact | CommitFact | EventFact | AttemptFact | SessionRefFact;

// ── the readings ───────────────────────────────────────────────────────────────────────────

export interface FactPage<T> {
  /** 0-based page index. */
  page: number;
  count: number;
  /** The cursor this page STARTED at (the previous page's `nextCursor`; null for page 0). */
  cursor: string | null;
  /** The cursor that continues the enumeration, or null ⇒ this is the last page. */
  nextCursor: string | null;
  hasMore: boolean;
  items: T[];
}

export interface FactWindow {
  fromByte: number;
  toByte: number;
  /** The carrier's size at read time (null ⇔ the carrier does not exist). */
  bytes: number | null;
  /** true ⇔ this read covered the WHOLE carrier (so `recordCount` is the corpus size, not a page's). */
  complete: boolean;
  /** WHY this window is NOT a complete, stable read — NAMED (null ⇔ `complete`). ⛔ A bare
   *  `complete: false` would make 「读不全」 indistinguishable from 「读全了」 without saying why
   *  (硬规则 3b), so every incomplete window carries its own sentence here. */
  incompleteReason: string | null;
  /** ROTATION, as its own reading (Q5-I4): the carrier's identity moved under the read —
   *  `vanished` (the path no longer names a file: renamed/removed), `replaced` (a different
   *  inode/mtime now lives at the path) or `modified` (same object, size/mtime moved). ⛔ Reported
   *  INDEPENDENTLY of the family's state: the records that WERE read stay frozen and readable, and
   *  the uncertainty is this field rather than a rewritten corpus. */
  rotation: CarrierRotation | null;
}

/** The named ways a carrier can move under a read. ⛔ Enumerated, never a boolean `rotated`. */
export const CARRIER_ROTATIONS = ["vanished", "replaced", "modified"] as const;
export type CarrierRotation = (typeof CARRIER_ROTATIONS)[number];

export interface FactFamilyReading<T extends FactItemBase = DomainFact> {
  source: FactFamily;
  state: SourceState;
  authority: FieldAuthority;
  /** The EXACT number of selected records retained (null for every UNEVALUATED state). */
  recordCount: number | null;
  /** How many selected records this read KNOWS it did not include (⇔ `truncated`, then > 0). */
  omitted: number | null;
  pages: FactPage<T>[];
  hasMore: boolean;
  items: T[];
  /** Where in the carrier the read happened — so 「page」 can never be read as 「corpus」. */
  window: FactWindow;
  /** The PER-CARRIER readings of a family with more than one owner (the event family reads the gate
   *  carrier AND the task-lifecycle carrier). Empty for single-carrier families. ⛔ Each entry names
   *  its own state, because one family-level state cannot say which carrier was absent. */
  carriers?: FactCarrierReading[];
  observedThrough: string | null;
  generatedAt: string;
  clocks: { event: TemporalReading | null; observed: TemporalReading };
  diagnostics: string[];
  registrationId: string;
  /** sha256 over the ordered `[factId, rawHash]` pairs — the family's own content address. */
  familyDigest: string;
}

/** ONE carrier's own reading inside a multi-carrier family. */
export interface FactCarrierReading {
  /** The carrier's SAFE name (`gate-events` / `task-status-events` — ⛔ never a filesystem path). */
  carrier: string;
  state: "ok" | "absent" | "read-failed";
  /** Records this carrier contributed to the family (before any selection filter? NO — after it: the
   *  number the family actually carries from this carrier). */
  recordCount: number;
  /** Lines the carrier held, when the reader states it. */
  lines: number | null;
  /** Lines that carried data but could not be read (⇔ `truncated` at family level). */
  malformedLines: number | null;
  rotation: CarrierRotation | null;
  /** Why this carrier could not be read (null ⇔ it was read). */
  reason: string | null;
}

export interface DomainFactsBundle {
  schema: typeof DOMAIN_FACTS_SCHEMA;
  producer: typeof DOMAIN_FACTS_PRODUCER;
  workspaceScope: string;
  /** The frozen selection the collection was scoped to (⛔ a collection is not 「everything」). */
  selectedTaskIds: string[];
  observedThrough: string | null;
  generatedAt: string;
  families: FactFamilyReading[];
  /** sha256 over the families' own addresses + the scope/selection — the bundle's content address. */
  factsHash: string;
}

// ── readers (injectable: a test uses fixtures, production uses these defaults) ──────────────

export interface RawGoalRecord {
  id: string;
  title: string;
  status: string | null;
  kind: string | null;
  parentGoal: string | null;
  criterion: string | null;
  statusLog: Array<{ at: string | null; from: string | null; to: string | null; actor: string | null; reason: string | null }>;
}

export interface FactReaders {
  /** Every goal/criterion record under the workspace's goal store. */
  listGoals: (root: string, goalDir: string | null) => { status: "ok" | "absent" | "read-failed"; items: RawGoalRecord[]; malformed: Array<{ file: string; error: string }>; reason: string | null };
  /** The gate-event carrier, scanned in full (bounded memory, exact counts). */
  scanGateEvents: (root: string) => { status: "ok" | "absent" | "read-failed"; events: RawGateEvent[]; lines: number; malformedLines: number; bytes: number | null; reason: string | null; rotation: CarrierRotation | null };
  /** The TASK-LIFECYCLE carrier (`.quay/task-status-events.jsonl`) through the shipping reader
   *  (`domain/task-status-events.ts#readTaskStatusTransitions`, the same one `quay task log`/
   *  `quay task trace` publish). ⛔ No second carrier format and no second parser: the promise here
   *  is a PROJECTION of that reader's view, nothing more. */
  readLifecycle: (root: string) => { status: "ok" | "absent" | "read-failed"; transitions: RawLifecycleTransition[]; lines: number | null; corrupt: number; reason: string | null };
  /** The worker-attempt carrier, through the ONE reader (`readFanInAttempts`), asked for the attempt
   *  clocks the public projection does not publish. */
  readAttempts: (root: string) => FanInAttemptsResult;
  /** The repository's commit objects. */
  gitLog: (root: string, limit: number | null) => { status: "ok" | "absent" | "read-failed"; commits: RawCommit[]; reason: string | null; bounded: boolean };
}

/** ONE lifecycle transition, as the shipping reader states it. */
export interface RawLifecycleTransition {
  eventId: string | null;
  order: number;
  taskId: string;
  from: string | null;
  to: string | null;
  kind: string | null;
  at: string | null;
  actor: string | null;
  reason: string | null;
  recordSource: "task-status-events" | "git";
  inferred: boolean;
}

export interface RawGateEvent {
  id: string;
  itemId: string;
  gate: string;
  actor: string | null;
  verdict: string | null;
  timestamp: string | null;
  reason: string | null;
}

export interface RawCommit {
  sha: string;
  parents: string[];
  authorAt: string | null;
  committedAt: string | null;
  subject: string;
  body: string;
}

const GOAL_ID = /^(GOAL|AC)-[A-Za-z0-9][A-Za-z0-9._-]*$/;
const TASK_ID = /^(gap|DIR|M|Q|PEC|OPS)-[A-Za-z0-9][A-Za-z0-9._-]*/;

/** The goal store's own id gate. `createGoalReads` takes it, so an unsafe id can never become a
 *  locator (the store refuses; this collector follows the store, ⛔ no second rule). */
function assertSafeGoalId(id: string): void {
  if (!GOAL_ID.test(id)) throw new Error(`unsafe goal id ${JSON.stringify(id)}`);
}

/** Read the goal store through its own read surface. `goalDir` defaults to `<root>/goals` (the
 *  store's own default), and an absent directory is `absent` — ⛔ never `evaluated-zero`. */
function defaultListGoals(root: string, goalDir: string | null): ReturnType<FactReaders["listGoals"]> {
  const dir = goalDir ?? path.join(root, "goals");
  let stat: fs.Stats;
  try {
    stat = fs.statSync(dir);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") return { status: "absent", items: [], malformed: [], reason: null };
    return { status: "read-failed", items: [], malformed: [], reason: `${dir} could not be read: ${(err as Error)?.message ?? String(err)}` };
  }
  if (!stat.isDirectory()) {
    return { status: "read-failed", items: [], malformed: [], reason: `${dir} is not a directory` };
  }
  try {
    const reads = createGoalReads(dir, assertSafeGoalId);
    const listed = reads.listWithMalformed();
    const items: RawGoalRecord[] = [];
    for (const row of listed.items) {
      const id = typeof row.id === "string" ? row.id : null;
      if (id === null || !GOAL_ID.test(id)) continue;
      const statusLog = Array.isArray(row.statusLog)
        ? row.statusLog.map((entry) => ({
            at: isoOrNull(entry?.at),
            from: typeof entry?.from === "string" ? entry.from : null,
            to: typeof entry?.to === "string" ? entry.to : null,
            actor: typeof entry?.actor === "string" ? entry.actor : null,
            reason: typeof entry?.reason === "string" ? entry.reason : null,
          }))
        : [];
      items.push({
        id,
        title: typeof row.title === "string" ? row.title : "",
        status: typeof row.status === "string" ? row.status : null,
        kind: typeof row.kind === "string" ? row.kind : null,
        parentGoal: typeof row.goal === "string" ? row.goal : null,
        criterion: typeof row.criterion === "string" ? row.criterion : null,
        statusLog,
      });
    }
    items.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return { status: "ok", items, malformed: listed.malformed, reason: null };
  } catch (err) {
    return { status: "read-failed", items: [], malformed: [], reason: `the goal store refused the read: ${(err as Error)?.message ?? String(err)}` };
  }
}

/** The gate-event carrier location — the SAME path `gate-log.ts` resolves (`DEFAULT_GATE_LOG_RELATIVE_PATH`). */
export const GATE_EVENTS_REL = path.join(".quay", "gate-events.jsonl");
export const WORKER_OUTCOME_REL = path.join(".quay", "worker-outcome.jsonl");

/** Scan a JSONL carrier in full with bounded memory: 1 MiB chunks, one parse per complete line.
 *  ⛔ Not a second storage format — the bytes are the same lines `gate-event-store.ts` appends; only
 *  the READ is streamed, so a 300 MB carrier does not become a 700 MB allocation. `rotated` is true
 *  when the carrier's size/mtime moved between the open and the close of the read: the window the
 *  caller is told about then never existed as one file, and the reading says so instead of
 *  pretending it read a stable corpus. */
export interface JsonlScanOptions {
  /** WITNESS OBSERVATION POINT (Q5-I4). Called after each successful chunk read with the byte count
   *  consumed so far, so a witness can move the REAL carrier path under a REAL read (a real
   *  `fs.renameSync`) and then observe the PRODUCTION rotation detection — the final stat — instead
   *  of injecting a synthetic stat result. ⛔ It observes only: it cannot change what was parsed, and
   *  the production readers never pass it. */
  afterChunk?: (bytesRead: number) => void;
}

/** The collector's JSONL scanner: bounded chunks, one parse per complete line, an explicit rotation
 *  verdict. Exported because the Q5-I4 witness must drive THIS read (not a re-implementation) while
 *  a real rename happens under it. */
export function scanJsonlCarrier<T>(file: string, parse: (line: string) => T | null, options: JsonlScanOptions = {}): {
  status: "ok" | "absent" | "read-failed";
  records: T[];
  lines: number;
  malformedLines: number;
  bytes: number | null;
  reason: string | null;
  rotation: CarrierRotation | null;
} {
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    // ⛔ ABSENCE BEFORE READING is `absent`; a carrier that disappears WHILE reading is `rotation`
    // (below). Folding the two together would make 「这里从来没有这个承载」 and 「我读的时候它被换掉了」
    // the same reading — exactly the merge Q5-I4 names.
    if (code === "ENOENT") return { status: "absent", records: [], lines: 0, malformedLines: 0, bytes: null, reason: null, rotation: null };
    return { status: "read-failed", records: [], lines: 0, malformedLines: 0, bytes: null, reason: (err as Error)?.message ?? String(err), rotation: null };
  }
  const before = fs.fstatSync(fd);
  const chunk = 1 << 20;
  const buffer = Buffer.allocUnsafe(chunk);
  const records: T[] = [];
  // ⛔ `StringDecoder`, NOT `buffer.toString("utf8", 0, read)` per chunk: the latter decodes each
  // 1 MiB slice independently, so a multibyte character straddling the boundary was replaced with
  // U+FFFD and the event silently read `\uFFFD证失败` where the carrier said `验证失败` (Q5-I2).
  // The decoder carries the incomplete tail sequence into the NEXT chunk; memory stays bounded
  // (⛔ this is not a whole-carrier buffer, and ⛔ nothing is replaced or truncated by hand).
  const decoder = new StringDecoder("utf8");
  let partial = "";
  let lines = 0;
  let malformedLines = 0;
  let bytes = 0;
  try {
    for (;;) {
      const read = fs.readSync(fd, buffer, 0, chunk, bytes);
      if (read <= 0) break;
      bytes += read;
      options.afterChunk?.(bytes);
      const text = partial + decoder.write(buffer.subarray(0, read));
      const parts = text.split("\n");
      partial = parts.pop() ?? "";
      for (const line of parts) {
        if (line.trim() === "") continue;
        lines += 1;
        const parsed = parse(line);
        if (parsed === null) malformedLines += 1;
        else records.push(parsed);
      }
    }
    const tail = partial + decoder.end();
    if (tail.trim() !== "") {
      lines += 1;
      const parsed = parse(tail);
      if (parsed === null) malformedLines += 1;
      else records.push(parsed);
    }
  } catch (err) {
    return { status: "read-failed", records, lines, malformedLines, bytes, reason: (err as Error)?.message ?? String(err), rotation: null };
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      /* the read is what matters; a close failure cannot change what was read */
    }
  }
  // ── ROTATION, witnessed on the real filesystem path (Q5-I4) ─────────────────────────────────
  // The scan opened ONE object; this re-stat answers whether that object is still what the path
  // names. ⛔ A FAILED final stat is not "no rotation" — it is the strongest rotation there is
  // (the path stopped naming a file: a rename or a removal during the read), which is the case the
  // old `after !== null && …` expression silently reported as a clean read.
  let after: fs.Stats | null = null;
  try {
    after = fs.statSync(file);
  } catch {
    after = null;
  }
  let rotation: CarrierRotation | null = null;
  if (after === null) rotation = "vanished";
  else if (after.dev !== before.dev || after.ino !== before.ino) rotation = "replaced";
  else if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) rotation = "modified";
  return { status: "ok", records, lines, malformedLines, bytes: before.size, reason: null, rotation };
}

export function parseGateEventLine(line: string): RawGateEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isPlainRecord(parsed) || typeof parsed.id !== "string" || typeof parsed.item_id !== "string") return null;
  const payload = isPlainRecord(parsed.payload) ? parsed.payload : null;
  return {
    id: parsed.id,
    itemId: parsed.item_id,
    gate: typeof parsed.gate === "string" ? parsed.gate : "",
    actor: typeof parsed.actor === "string" ? parsed.actor : null,
    verdict: typeof parsed.verdict === "string" ? parsed.verdict : null,
    timestamp: isoOrNull(parsed.timestamp),
    reason: payload && typeof payload.reason === "string" ? payload.reason : null,
  };
}

/** The gate-event carrier read: ONE implementation, optionally observed (see `JsonlScanOptions`). */
export function scanGateEventsFile(root: string, options: JsonlScanOptions = {}): ReturnType<FactReaders["scanGateEvents"]> {
  const scanned = scanJsonlCarrier(path.join(root, GATE_EVENTS_REL), parseGateEventLine, options);
  return { status: scanned.status, events: scanned.records, lines: scanned.lines, malformedLines: scanned.malformedLines, bytes: scanned.bytes, reason: scanned.reason, rotation: scanned.rotation };
}

function defaultScanGateEvents(root: string): ReturnType<FactReaders["scanGateEvents"]> {
  return scanGateEventsFile(root);
}

/** The task-lifecycle carrier, PROJECTED from the shipping reader. ⛔ The reader's own three-state
 *  answer is kept: `exists:false` (the reader's honest 「not there」/「could not be opened」) is
 *  `absent`, and a corrupt-line count is `corrupt` on `ok` — never folded into one another. */
function defaultReadLifecycle(root: string): ReturnType<FactReaders["readLifecycle"]> {
  let read: ReturnType<typeof readTaskStatusTransitions>;
  try {
    read = readTaskStatusTransitions(root);
  } catch (err) {
    return { status: "read-failed", transitions: [], lines: null, corrupt: 0, reason: `the task-status-events reader refused: ${(err as Error)?.message ?? String(err)}` };
  }
  if (!read.carrier.exists) return { status: "absent", transitions: [], lines: 0, corrupt: 0, reason: null };
  return {
    status: "ok",
    lines: read.carrier.lines.length,
    corrupt: read.corrupt,
    reason: null,
    transitions: read.transitions.map((transition) => ({
      eventId: transition.eventId,
      order: transition.order,
      taskId: transition.taskId,
      from: transition.from,
      to: transition.to,
      kind: transition.kind,
      at: isoOrNull(transition.at),
      actor: typeof transition.actor === "object" && transition.actor !== null
        ? (typeof (transition.actor as { id?: unknown }).id === "string" ? String((transition.actor as { id?: unknown }).id) : null)
        : null,
      reason: typeof transition.reason === "string" ? transition.reason : null,
      recordSource: transition.source,
      inferred: transition.inferred === true,
    })),
  };
}

/** `git log` over the workspace's OWN repository. The format is one record per commit with a field
 *  separator that cannot appear in a commit message (unit/record separators), so a message holding
 *  newlines or tabs can never be mis-split into fields. */
function defaultGitLog(root: string, limit: number | null): ReturnType<FactReaders["gitLog"]> {
  const args = ["-C", root, "log", "--no-color", "--no-decorate", "--no-show-signature"];
  if (limit !== null) args.push(`-n`, String(limit));
  args.push("--format=%H%x1f%P%x1f%aI%x1f%cI%x1f%B%x1e");
  const run = spawnSync("git", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (run.error) {
    const code = (run.error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return { status: "absent", commits: [], reason: "git is not installed on this host", bounded: false };
    return { status: "read-failed", commits: [], reason: run.error.message, bounded: false };
  }
  if (run.status !== 0) {
    const stderr = String(run.stderr ?? "").trim();
    // A directory that is not a repository (or holds no commits yet) says so — `absent`, ⛔ not
    // `evaluated-zero`: 「这里没有 git 历史」 is a different reading from 「有历史但一条也没匹配」.
    if (/not a git repository|does not have any commits yet|ambiguous argument 'HEAD'/i.test(stderr)) {
      return { status: "absent", commits: [], reason: stderr, bounded: false };
    }
    return { status: "read-failed", commits: [], reason: stderr || `git log exited ${String(run.status)}`, bounded: false };
  }
  const commits: RawCommit[] = [];
  for (const record of String(run.stdout ?? "").split("\u001e")) {
    if (record.trim() === "") continue;
    const fields = record.replace(/^\n+/, "").split("\u001f");
    if (fields.length < 5) continue;
    const body = fields.slice(4).join("\u001f");
    const subject = body.split("\n")[0] ?? "";
    commits.push({
      sha: fields[0],
      parents: fields[1] === "" ? [] : fields[1].split(" ").filter((p) => p !== ""),
      authorAt: isoOrNull(fields[2]),
      committedAt: isoOrNull(fields[3]),
      subject,
      body,
    });
  }
  // `limit` is asked for ONE MORE than the caller wants, so a full answer is `bounded`.
  return { status: "ok", commits, reason: null, bounded: limit !== null && commits.length >= limit };
}

export const DEFAULT_FACT_READERS: FactReaders = {
  listGoals: defaultListGoals,
  scanGateEvents: defaultScanGateEvents,
  readLifecycle: defaultReadLifecycle,
  // ⛔ `attemptClocks: true` — the domain facts are the ONE caller that needs the attempt's own
  // dispatch/exit/fan-in instants, and the public projection deliberately does not carry them.
  readAttempts: (root: string) => readFanInAttempts(root, { attemptClocks: true }),
  gitLog: defaultGitLog,
};

// ── the collection context ─────────────────────────────────────────────────────────────────

export interface DomainFactContext {
  root: string;
  scope: string;
  /** The frozen selection. Every task-linked fact is scoped to it (⛔ a family is not 「everything
   *  in the world」): a commit that mentions no selected task is retained with `linkState:
   *  "unresolved"` only when `retainUnlinkedCommits` says so. */
  selectedTaskIds: readonly string[];
  /** `taskId → goalAc` from the frozen task rows — the task↔goal/AC link this collector freezes. */
  taskGoalLinks?: ReadonlyArray<{ taskId: string; acId: string }>;
  /** The observation cutoff (null ⇔ the caller states none). */
  observedThrough?: string | null;
  /** Wall clock of the collection (`generated` basis). Deterministic when injected. */
  now?: () => Date;
  pageSize?: number;
  goalDir?: string | null;
  /** How many commit objects to read (null = no bound). A bound that is hit is `truncated`. */
  commitLimit?: number | null;
  retainUnlinkedCommits?: boolean;
  readers?: Partial<FactReaders>;
}

const DEFAULT_PAGE_SIZE = 25;

function pageSizeOf(ctx: DomainFactContext): number {
  const size = ctx.pageSize;
  return Number.isInteger(size) && (size as number) > 0 ? (size as number) : DEFAULT_PAGE_SIZE;
}

function readersOf(ctx: DomainFactContext): FactReaders {
  const injected = ctx.readers ?? {};
  return {
    listGoals: injected.listGoals ?? DEFAULT_FACT_READERS.listGoals,
    scanGateEvents: injected.scanGateEvents ?? DEFAULT_FACT_READERS.scanGateEvents,
    readLifecycle: injected.readLifecycle ?? DEFAULT_FACT_READERS.readLifecycle,
    readAttempts: injected.readAttempts ?? DEFAULT_FACT_READERS.readAttempts,
    gitLog: injected.gitLog ?? DEFAULT_FACT_READERS.gitLog,
  };
}

/** Slice a selected set into bounded pages. The LAST page carries `hasMore: false`; every page
 *  carries the cursor it started at and the cursor that continues it, so an enumeration can be
 *  resumed and a page count can never impersonate a corpus count. */
function paginate<T>(items: readonly T[], pageSize: number, idOf: (item: T) => string): FactPage<T>[] {
  const pages: FactPage<T>[] = [];
  for (let start = 0; start < items.length || pages.length === 0; start += pageSize) {
    const slice = items.slice(start, start + pageSize);
    const nextStart = start + pageSize;
    const hasMore = nextStart < items.length;
    pages.push({
      page: pages.length,
      count: slice.length,
      // The continuation token this page was REQUESTED with ⇔ the previous page's `nextCursor`
      // (page 0 has none). One chain, so a resumed enumeration cannot silently skip a record.
      cursor: start === 0 ? null : idOf(items[start]),
      nextCursor: hasMore ? idOf(items[nextStart]) : null,
      hasMore,
      items: slice,
    });
    if (!hasMore) break;
  }
  return pages;
}

/** Build a carrier window. ⛔ `complete: false` ALWAYS carries a named reason — an incomplete window
 *  that does not say why is the 硬规则 3b shape (「读不全」 rendering as a bare false). */
function windowOf(input: {
  fromByte?: number;
  toByte?: number;
  bytes?: number | null;
  complete: boolean;
  incompleteReason?: string;
  rotation?: CarrierRotation | null;
}): FactWindow {
  return {
    fromByte: input.fromByte ?? 0,
    toByte: input.toByte ?? 0,
    bytes: input.bytes ?? null,
    complete: input.complete,
    incompleteReason: input.complete ? null : (input.incompleteReason ?? "the read did not cover the whole carrier"),
    rotation: input.rotation ?? null,
  };
}

function familyDigestOf(items: ReadonlyArray<FactItemBase>): string {
  return sha256Hex(canonicalJson(items.map((item) => [item.factId, item.rawHash])));
}

function rawOf(fields: Record<string, unknown>): { raw: string; rawHash: string } {
  const raw = canonicalJson(fields);
  return { raw, rawHash: sha256Hex(raw) };
}

function familyReading<T extends FactItemBase>(options: {
  source: FactFamily;
  state: SourceState;
  recordCount: number | null;
  omitted: number | null;
  items: T[];
  pageSize: number;
  idOf: (item: T) => string;
  window: FactWindow;
  carriers?: FactCarrierReading[];
  observedThrough: string | null;
  generatedAt: string;
  diagnostics: string[];
  registrationId?: string;
  authority?: FieldAuthority;
}): FactFamilyReading<T> {
  const pages = options.recordCount === null ? [] : paginate(options.items, options.pageSize, options.idOf);
  return {
    source: options.source,
    state: options.state,
    authority: options.authority ?? (options.recordCount === null ? "unknown" : "collector"),
    recordCount: options.recordCount,
    omitted: options.omitted,
    pages,
    // The pages are enumerated to the end, so 「is there another PAGE」 is the last page's own answer.
    // `hasMore` here answers a different question: are there records beyond what this reading CARRIED
    // (a bounded window)? ⛔ A full enumeration over a complete window says NO.
    hasMore: options.recordCount !== null && options.window.complete === false,
    items: options.items,
    window: options.window,
    ...(options.carriers === undefined ? {} : { carriers: options.carriers }),
    observedThrough: options.observedThrough,
    generatedAt: options.generatedAt,
    clocks: { event: null, observed: observedAt(options.observedThrough ?? null) },
    diagnostics: options.diagnostics,
    registrationId: options.registrationId ?? `facts/${options.source}/v1`,
    familyDigest: familyDigestOf(options.items),
  };
}

// ── goal facts (with the task↔AC↔goal link) ───────────────────────────────────────────────

export function collectGoalFacts(ctx: DomainFactContext): FactFamilyReading<GoalFact> {
  const pageSize = pageSizeOf(ctx);
  const generatedAt = (ctx.now ?? (() => new Date()))().toISOString();
  const read = readersOf(ctx).listGoals(ctx.root, ctx.goalDir ?? null);
  if (read.status !== "ok") {
    const state: SourceState = read.status === "absent" ? "absent" : "read-failed";
    return familyReading<GoalFact>({
      source: "goal",
      state,
      recordCount: null,
      omitted: null,
      items: [],
      pageSize,
      idOf: (item) => item.factId,
      window: windowOf({ complete: false, incompleteReason: "the goal store was not read (see the diagnostic)" }),
      observedThrough: ctx.observedThrough ?? null,
      generatedAt,
      diagnostics: [
        read.status === "absent"
          ? `goal: no goal store under this workspace (${ctx.goalDir ?? "<root>/goals"} does not exist) — \`absent\` is a workspace that never wrote goals, ⛔ not \`evaluated-zero\``
          : `goal: the goal store could not be read: ${read.reason ?? "unknown error"}`,
      ],
    });
  }
  const links = new Map<string, Array<{ taskId: string; basis: "task-goal-ac-field" }>>();
  for (const link of ctx.taskGoalLinks ?? []) {
    const list = links.get(link.acId) ?? [];
    list.push({ taskId: link.taskId, basis: "task-goal-ac-field" });
    links.set(link.acId, list);
  }
  const items: GoalFact[] = read.items.map((record) => {
    const recordKind: "goal" | "criterion" = record.id.startsWith("AC-") ? "criterion" : "goal";
    const taskLinks = (links.get(record.id) ?? []).slice().sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0));
    const frozen = rawOf({
      factId: record.id,
      recordKind,
      status: record.status,
      parentGoal: record.parentGoal,
      criterionHash: record.criterion === null ? null : sha256Hex(record.criterion),
      taskIds: taskLinks.map((link) => link.taskId),
      transitions: record.statusLog.map((entry) => [entry.at, entry.to]),
    });
    return {
      factId: record.id,
      source: "goal",
      raw: frozen.raw,
      rawHash: frozen.rawHash,
      observedAt: observedAt(ctx.observedThrough ?? null),
      authority: "collector",
      recordKind,
      title: record.title,
      status: record.status,
      parentGoal: record.parentGoal,
      criterionHash: record.criterion === null ? null : sha256Hex(record.criterion),
      taskLinks,
      statusLog: record.statusLog.map((entry) => ({ ...entry })),
    };
  });
  items.sort((a, b) => (a.factId < b.factId ? -1 : a.factId > b.factId ? 1 : 0));
  const diagnostics: string[] = [];
  if (read.malformed.length > 0) {
    diagnostics.push(`read-partial: ${read.malformed.length} goal record(s) could not be parsed and are NOT in this reading`);
    for (const bad of read.malformed.slice(0, 3)) diagnostics.push(`malformed:${bad.file}: ${bad.error}`);
  }
  if (items.length === 0) diagnostics.push("the goal store was read and holds no GOAL/AC record — `evaluated-zero` (a MEASURED zero)");
  const truncated = read.malformed.length > 0;
  return familyReading<GoalFact>({
    source: "goal",
    state: truncated ? "truncated" : items.length === 0 ? "evaluated-zero" : "evaluated-nonzero",
    recordCount: items.length,
    omitted: truncated ? read.malformed.length : null,
    items,
    pageSize,
    idOf: (item) => item.factId,
    window: windowOf({
      complete: !truncated,
      incompleteReason: truncated ? `${read.malformed.length} goal record(s) could not be parsed and are NOT in this reading` : undefined,
    }),
    observedThrough: ctx.observedThrough ?? null,
    generatedAt,
    diagnostics: truncated && diagnostics.length === 0 ? ["read-partial"] : diagnostics,
  });
}

// ── commit facts (real git objects + an auditable match basis) ────────────────────────────

/** Match one commit's message against the frozen selection. A token is only a LINK when it names a
 *  SELECTED task or a goal; a token that names nothing is `unmatchedTargets` (kept, not dropped). */
export function matchCommit(
  commit: { subject: string; body: string },
  selectedTaskIds: readonly string[],
  goalIds: ReadonlySet<string>,
): { links: CommitFact["links"]; unmatchedTargets: string[] } {
  const selected = new Set(selectedTaskIds);
  const links: CommitFact["links"] = [];
  const unmatched: string[] = [];
  const seen = new Set<string>();
  const body = commit.body;
  const push = (targetKind: "task" | "goal", targetId: string, basis: CommitLinkBasis, matchedText: string) => {
    const key = `${targetKind}:${targetId}`;
    if (seen.has(key)) return;
    seen.add(key);
    links.push({ targetKind, targetId, basis, matchedText, verifiedImplementation: false });
  };

  // 1. EXPLICIT PATH: the message names the task file (`tasks/<id>.md`).
  for (const match of body.matchAll(/(?:tasks\/)([A-Za-z0-9][A-Za-z0-9._-]*)\.md/g)) {
    const id = match[1];
    if (selected.has(id)) push("task", id, "explicit-path", match[0]);
    else unmatched.push(id);
  }
  // 2. STRUCTURED TRAILER: a `Task:` / `Tasks:` (or `Goal:` / `AC:`) line — a field, not prose.
  for (const match of body.matchAll(/^\s*(Task|Tasks|Goal|Goals|AC|ACs):\s*(.+)$/gm)) {
    const kind = /^(Task|Tasks)$/i.test(match[1]) ? "task" : "goal";
    for (const token of match[2].split(/[,\s]+/)) {
      const trimmed = token.replace(/[),.;]+$/, "");
      if (trimmed === "") continue;
      if (kind === "task" && selected.has(trimmed)) push("task", trimmed, "structured-trailer", match[0].trim());
      else if (kind === "goal" && goalIds.has(trimmed)) push("goal", trimmed, "structured-trailer", match[0].trim());
      else if (TASK_ID.test(trimmed) || GOAL_ID.test(trimmed)) unmatched.push(trimmed);
    }
  }
  // 3. MESSAGE REFERENCE: a bare id token anywhere in the body.
  for (const match of body.matchAll(/\b((?:gap|DIR|M|Q|PEC|OPS)-[A-Za-z0-9][A-Za-z0-9._-]*|(?:GOAL|AC)-\d+)\b/g)) {
    const token = match[1];
    if (selected.has(token)) push("task", token, "message-reference", token);
    else if (goalIds.has(token)) push("goal", token, "message-reference", token);
    else if (!unmatched.includes(token)) unmatched.push(token);
  }
  return { links, unmatchedTargets: unmatched.sort() };
}

export function collectCommitFacts(ctx: DomainFactContext): FactFamilyReading<CommitFact> {
  const pageSize = pageSizeOf(ctx);
  const generatedAt = (ctx.now ?? (() => new Date()))().toISOString();
  const goalIds = new Set<string>();
  // The goal ids a commit may link to are the goal family's own records (read from the same store),
  // so a commit cannot link to a goal that does not exist.
  const goals = readersOf(ctx).listGoals(ctx.root, ctx.goalDir ?? null);
  if (goals.status === "ok") for (const goal of goals.items) goalIds.add(goal.id);

  const limit = ctx.commitLimit === undefined ? 200 : ctx.commitLimit;
  const read = readersOf(ctx).gitLog(ctx.root, limit === null ? null : limit + 1);
  if (read.status !== "ok") {
    return familyReading<CommitFact>({
      source: "commit",
      state: read.status === "absent" ? "absent" : "read-failed",
      recordCount: null,
      omitted: null,
      items: [],
      pageSize,
      idOf: (item) => item.factId,
      window: windowOf({ complete: false, incompleteReason: "the repository history was not read (see the diagnostic)" }),
      observedThrough: ctx.observedThrough ?? null,
      generatedAt,
      diagnostics: [
        read.status === "absent"
          ? `commit: this workspace has no readable git history (${read.reason ?? "not a repository"}) — \`absent\`, ⛔ not \`evaluated-zero\``
          : `commit: git log could not be read: ${read.reason ?? "unknown error"}`,
      ],
    });
  }
  const bounded = read.bounded;
  const selected = bounded ? read.commits.slice(0, limit === null ? read.commits.length : limit) : read.commits;
  const items: CommitFact[] = [];
  for (const commit of selected) {
    const matched = matchCommit(commit, ctx.selectedTaskIds, goalIds);
    if (matched.links.length === 0 && ctx.retainUnlinkedCommits === false) continue;
    const frozen = rawOf({
      factId: commit.sha,
      parents: commit.parents,
      authorAt: commit.authorAt,
      committedAt: commit.committedAt,
      subject: commit.subject,
      links: matched.links.map((link) => [link.targetKind, link.targetId, link.basis]),
      unmatched: matched.unmatchedTargets,
    });
    items.push({
      factId: commit.sha,
      source: "commit",
      raw: frozen.raw,
      rawHash: frozen.rawHash,
      observedAt: observedAt(ctx.observedThrough ?? null),
      authority: "collector",
      sha: commit.sha,
      parents: [...commit.parents],
      authorAt: commit.authorAt,
      committedAt: commit.committedAt,
      subject: commit.subject,
      links: matched.links,
      linkState: matched.links.length > 0 ? "linked" : "unresolved",
      unmatchedTargets: matched.unmatchedTargets,
    });
  }
  items.sort((a, b) => (a.factId < b.factId ? -1 : a.factId > b.factId ? 1 : 0));
  const diagnostics: string[] = [];
  if (bounded) diagnostics.push(`read-bounded: commitLimit=${String(limit)} was reached; older commit objects were NOT read and are counted as omitted`);
  const omitted = bounded ? read.commits.length - selected.length : null;
  return familyReading<CommitFact>({
    source: "commit",
    state: bounded ? "truncated" : items.length === 0 ? "evaluated-zero" : "evaluated-nonzero",
    recordCount: items.length,
    omitted: bounded ? Math.max(1, omitted ?? 1) : null,
    items,
    pageSize,
    idOf: (item) => item.factId,
    window: windowOf({
      complete: !bounded,
      incompleteReason: bounded ? `commitLimit=${String(limit)} stopped the walk: older commit objects were NOT read` : undefined,
    }),
    observedThrough: ctx.observedThrough ?? null,
    generatedAt,
    diagnostics: bounded && diagnostics.length === 0 ? ["read-bounded"] : diagnostics,
  });
}

// ── event facts (the gate carrier AND the task-lifecycle carrier) ─────────────────────────

/** The per-task lengths of the two association maps the selection builds:
 *    `byAc[<AC id>]`   ⇐ every frozen task row whose `goal_ac` names that criterion;
 *    `byGoal[<goal id>]` ⇐ the same tasks, attributed to the goal that criterion sits under.
 *  ⛔ Nothing is inferred from an event's verdict: the association is the FROZEN SELECTION's own
 *  link, and an event that matches neither map is simply not in this corpus. */
interface EventAssociationMaps {
  selected: Set<string>;
  byAc: Map<string, string[]>;
  byGoal: Map<string, string[]>;
  criterionGoal: Map<string, string>;
}

function eventAssociationMaps(ctx: DomainFactContext): EventAssociationMaps {
  const selected = new Set(ctx.selectedTaskIds);
  const byAc = new Map<string, string[]>();
  const byGoal = new Map<string, string[]>();
  const criterionGoal = new Map<string, string>();
  const goals = readersOf(ctx).listGoals(ctx.root, ctx.goalDir ?? null);
  if (goals.status === "ok") {
    for (const record of goals.items) {
      if (record.kind === "criterion" || record.id.startsWith("AC-")) {
        if (record.parentGoal !== null) criterionGoal.set(record.id, record.parentGoal);
      }
    }
  }
  const push = (map: Map<string, string[]>, key: string, taskId: string) => {
    const list = map.get(key) ?? [];
    if (!list.includes(taskId)) list.push(taskId);
    map.set(key, list);
  };
  for (const link of ctx.taskGoalLinks ?? []) {
    if (!selected.has(link.taskId)) continue;
    push(byAc, link.acId, link.taskId);
    // A `goal_ac` that names a GOAL directly (not a criterion) is a goal link, not a criterion link.
    if (link.acId.startsWith("GOAL-")) {
      push(byGoal, link.acId, link.taskId);
      continue;
    }
    const goal = criterionGoal.get(link.acId);
    if (goal !== undefined) push(byGoal, goal, link.taskId);
  }
  for (const list of [...byAc.values(), ...byGoal.values()]) list.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return { selected, byAc, byGoal, criterionGoal };
}

/** Bind one carrier item id to the frozen selection, or null when it names nothing selected. */
function associationFor(maps: EventAssociationMaps, itemId: string): EventFact["association"] | null {
  if (maps.selected.has(itemId)) return { basis: "direct-task", targetId: itemId, taskIds: [itemId], chain: [itemId] };
  const acTasks = maps.byAc.get(itemId);
  if (acTasks !== undefined && acTasks.length > 0) {
    const goal = maps.criterionGoal.get(itemId);
    return { basis: "linked-criterion", targetId: itemId, taskIds: [...acTasks], chain: goal === undefined ? [itemId] : [itemId, goal] };
  }
  const goalTasks = maps.byGoal.get(itemId);
  if (goalTasks !== undefined && goalTasks.length > 0) {
    return { basis: "linked-goal", targetId: itemId, taskIds: [...goalTasks], chain: [itemId] };
  }
  return null;
}

export function collectEventFacts(ctx: DomainFactContext): FactFamilyReading<EventFact> {
  const pageSize = pageSizeOf(ctx);
  const generatedAt = (ctx.now ?? (() => new Date()))().toISOString();
  const readers = readersOf(ctx);
  const maps = eventAssociationMaps(ctx);
  const diagnostics: string[] = [];
  const carriers: FactCarrierReading[] = [];
  const items: EventFact[] = [];

  // ── carrier 1: gate events (`.quay/gate-events.jsonl`) ────────────────────────────────────
  const gate = readers.scanGateEvents(ctx.root);
  const gateItems: EventFact[] = [];
  if (gate.status === "ok") {
    for (const event of gate.events) {
      const association = associationFor(maps, event.itemId);
      if (association === null) continue;
      const factId = `gate-${event.id}`;
      const frozen = rawOf({
        factId,
        carrier: "gate-events",
        itemId: event.itemId,
        gate: event.gate,
        verdict: event.verdict,
        at: event.timestamp,
        reason: event.reason,
        basis: association.basis,
        taskIds: association.taskIds,
        chain: association.chain,
      });
      gateItems.push({
        factId,
        source: "event",
        raw: frozen.raw,
        rawHash: frozen.rawHash,
        observedAt: observedAt(ctx.observedThrough ?? null),
        authority: "collector",
        carrier: "gate-events",
        eventId: event.id,
        itemId: event.itemId,
        gate: event.gate,
        verdict: event.verdict,
        from: null,
        to: null,
        kind: null,
        actor: event.actor,
        at: event.timestamp,
        reason: event.reason,
        recordSource: "task-status-events",
        inferred: false,
        association,
      });
    }
    diagnostics.push(`scan: ${gate.lines} carrier line(s) read from ${GATE_EVENTS_REL}, ${gateItems.length} matched the frozen selection (${gate.events.length} parseable gate event(s)${gate.malformedLines > 0 ? `, ${gate.malformedLines} malformed line(s)` : ""}) — matching covers the selected tasks AND the AC/goal ids their frozen rows link (Q5-I5)`);
  }
  carriers.push({
    carrier: "gate-events",
    state: gate.status,
    recordCount: gateItems.length,
    lines: gate.status === "ok" ? gate.lines : null,
    malformedLines: gate.status === "ok" ? gate.malformedLines : null,
    rotation: gate.rotation,
    reason: gate.status === "ok" ? null : gate.status === "absent" ? null : gate.reason,
  });
  if (gate.status === "absent") {
    diagnostics.push(`gate-events: this workspace never wrote ${GATE_EVENTS_REL} — that carrier is \`absent\` (「没有 gate 事件」), ⛔ not \`evaluated-zero\``);
  } else if (gate.status === "read-failed") {
    diagnostics.push(`gate-events: ${GATE_EVENTS_REL} could not be read: ${gate.reason ?? "unknown error"}`);
  }
  if (gate.status === "ok" && gate.rotation !== null) diagnostics.push(`rotation: ${GATE_EVENTS_REL} moved under the read (${gate.rotation}) — the records read are kept, and this window is NOT one stable file`);
  if (gate.status === "ok" && gate.malformedLines > 0) diagnostics.push(`read-partial: ${gate.malformedLines} malformed line(s) in ${GATE_EVENTS_REL} are NOT in this reading`);

  // ── carrier 2: task-lifecycle transitions (`.quay/task-status-events.jsonl`) ───────────────
  // ⛔ THE SUPPORTED READER (`readTaskStatusTransitions`), not a private parse of the carrier: a
  // selected task's REAL todo→ready transition, written by `appendTaskStatusEvent`, is the history
  // this family was blind to (Q5-I1 — it read only the gate carrier and reported `absent`).
  const lifecycle = readers.readLifecycle(ctx.root);
  const lifecycleItems: EventFact[] = [];
  if (lifecycle.status === "ok") {
    for (const transition of lifecycle.transitions) {
      if (!maps.selected.has(transition.taskId)) continue;
      const factId = `lifecycle-${transition.eventId ?? `pos${transition.order}`}`;
      const association: EventFact["association"] = { basis: "direct-task", targetId: transition.taskId, taskIds: [transition.taskId], chain: [transition.taskId] };
      const frozen = rawOf({
        factId,
        carrier: "task-status-events",
        itemId: transition.taskId,
        from: transition.from,
        to: transition.to,
        kind: transition.kind,
        at: transition.at,
        reason: transition.reason,
        recordSource: transition.recordSource,
        inferred: transition.inferred,
        basis: association.basis,
        taskIds: association.taskIds,
      });
      lifecycleItems.push({
        factId,
        source: "event",
        raw: frozen.raw,
        rawHash: frozen.rawHash,
        observedAt: observedAt(ctx.observedThrough ?? null),
        authority: "collector",
        carrier: "task-status-events",
        eventId: transition.eventId ?? `pos${transition.order}`,
        itemId: transition.taskId,
        gate: null,
        verdict: null,
        from: transition.from,
        to: transition.to,
        kind: transition.kind,
        actor: transition.actor,
        at: transition.at,
        reason: transition.reason,
        recordSource: transition.recordSource,
        inferred: transition.inferred,
        association,
      });
    }
    diagnostics.push(`lifecycle: ${lifecycle.lines ?? 0} carrier line(s) read from task-status-events, ${lifecycleItems.length} transition(s) of a selected task kept (${lifecycle.transitions.length} transition(s) in total${lifecycle.corrupt > 0 ? `, ${lifecycle.corrupt} corrupt line(s)` : ""}) via the shipping reader readTaskStatusTransitions`);
  }
  carriers.push({
    carrier: "task-status-events",
    state: lifecycle.status,
    recordCount: lifecycleItems.length,
    lines: lifecycle.lines,
    malformedLines: lifecycle.status === "ok" ? lifecycle.corrupt : null,
    rotation: null,
    reason: lifecycle.status === "ok" ? null : lifecycle.status === "absent" ? null : lifecycle.reason,
  });
  if (lifecycle.status === "absent") {
    diagnostics.push("task-status-events: this workspace never wrote the lifecycle carrier — that carrier is `absent` (「没有生命周期记录」), ⛔ not `evaluated-zero`");
  } else if (lifecycle.status === "read-failed") {
    diagnostics.push(`task-status-events: the lifecycle carrier could not be read: ${lifecycle.reason ?? "unknown error"}`);
  }
  if (lifecycle.status === "ok" && lifecycle.corrupt > 0) diagnostics.push(`read-partial: ${lifecycle.corrupt} corrupt line(s) in task-status-events are NOT in this reading`);

  items.push(...gateItems, ...lifecycleItems);
  items.sort((a, b) => (a.factId < b.factId ? -1 : a.factId > b.factId ? 1 : 0));

  // ── the family's OWN state: 「did this reading produce records」 ────────────────────────────
  // A carrier that could not be read does NOT erase the records another carrier yielded; it is
  // named here (`carriers[]`) and in the diagnostics, and it keeps the window incomplete (⛔ a
  // read-failed/torn sibling never becomes `complete: true`).
  const failedCarriers = carriers.filter((carrier) => carrier.state === "read-failed");
  const readableCarriers = carriers.filter((carrier) => carrier.state === "ok");
  const malformedTotal = carriers.reduce((sum, carrier) => sum + (carrier.malformedLines ?? 0), 0);
  const rotation = carriers.find((carrier) => carrier.rotation !== null)?.rotation ?? null;
  let state: SourceState;
  if (readableCarriers.length === 0) state = failedCarriers.length > 0 ? "read-failed" : "absent";
  else if (malformedTotal > 0) state = "truncated";
  else state = items.length === 0 ? "evaluated-zero" : "evaluated-nonzero";

  const incompleteReasons: string[] = [];
  if (failedCarriers.length > 0) incompleteReasons.push(`${failedCarriers.map((carrier) => carrier.carrier).join("+")} could not be read`);
  if (malformedTotal > 0) incompleteReasons.push(`${malformedTotal} unreadable line(s) in the carriers`);
  if (rotation !== null) incompleteReasons.push(`the gate carrier moved under the read (${rotation})`);
  const bytes = gate.status === "ok" ? gate.bytes : null;

  return familyReading<EventFact>({
    source: "event",
    state,
    recordCount: state === "absent" || state === "read-failed" ? null : items.length,
    omitted: state === "truncated" ? malformedTotal : null,
    items: state === "absent" || state === "read-failed" ? [] : items,
    pageSize,
    idOf: (item) => item.factId,
    window: windowOf({
      toByte: bytes ?? 0,
      bytes,
      complete: incompleteReasons.length === 0,
      incompleteReason: incompleteReasons.join("; ") || undefined,
      rotation,
    }),
    carriers,
    observedThrough: ctx.observedThrough ?? null,
    generatedAt,
    diagnostics,
  });
}

// ── attempt facts (identity, clocks, and the four separated readings) ─────────────────────

/** The attempt identity. ⛔ NOT `run_id` (`wk-prod-anchor` is reused): the workspace scope is on the
 *  fact, and the CARRIER POSITION + the record's own content fingerprint make two rows under one run
 *  id distinct while a re-read of the SAME row stays stable. */
export function attemptIdentity(input: {
  taskId: string | null;
  carrierPosition: number;
  contentFingerprint: string;
}): string {
  const task = input.taskId ?? "untasked";
  return `${task}#${input.carrierPosition}-${input.contentFingerprint}`;
}

function attemptFingerprint(record: FanInAttempt, position: number): string {
  return sha256Hex(canonicalJson({
    position,
    task: record.task,
    runId: record.run_id,
    finalState: record.final_state,
    exitCode: record.exit_code,
    startedAt: record.started_at,
    endedAt: record.ended_at,
    dispatchedAt: (record as unknown as Record<string, unknown>).dispatched_at ?? null,
    workerExitedAt: (record as unknown as Record<string, unknown>).worker_exited_at ?? null,
    fanInEndedAt: (record as unknown as Record<string, unknown>).fanin_ended_at ?? null,
    fanIn: record.mechanical_fan_in,
  })).slice(0, 12);
}

function intervalOf(start: string | null, end: string | null): { start: string | null; end: string | null; openStart: boolean; openEnded: boolean } {
  return { start, end, openStart: start === null, openEnded: end === null };
}

export function collectAttemptFacts(ctx: DomainFactContext): FactFamilyReading<AttemptFact> {
  const pageSize = pageSizeOf(ctx);
  const generatedAt = (ctx.now ?? (() => new Date()))().toISOString();
  const read = readersOf(ctx).readAttempts(ctx.root);
  if (read.status !== "ok" && read.status !== "malformed-lines") {
    return familyReading<AttemptFact>({
      source: "attempt",
      state: read.status === "carrier-absent" ? "absent" : "read-failed",
      recordCount: null,
      omitted: null,
      items: [],
      pageSize,
      idOf: (item) => item.factId,
      window: windowOf({ complete: false, incompleteReason: "the attempt carrier was not read (see the diagnostic)" }),
      observedThrough: ctx.observedThrough ?? null,
      generatedAt,
      diagnostics: [
        read.status === "carrier-absent"
          ? `attempt: this workspace never wrote ${WORKER_OUTCOME_REL} — \`absent\` (no worker ever ran here), ⛔ not \`evaluated-zero\``
          : `attempt: ${WORKER_OUTCOME_REL} could not be read: ${read.reason ?? "unknown error"}`,
      ],
    });
  }
  const selected = new Set(ctx.selectedTaskIds);
  const items: AttemptFact[] = [];
  const seen = new Map<string, number>();
  let duplicates = 0;
  for (const [position, record] of read.attempts.entries()) {
    if (record.task === null || !selected.has(record.task)) continue;
    const fingerprint = attemptFingerprint(record, position);
    const attemptId = attemptIdentity({ taskId: record.task, carrierPosition: position, contentFingerprint: fingerprint });
    const count = (seen.get(attemptId) ?? 0) + 1;
    seen.set(attemptId, count);
    if (count > 1) duplicates += 1;
    const loose = record as unknown as Record<string, unknown>;
    const dispatchedAt = isoOrNull(loose.dispatched_at);
    const processExitedAt = isoOrNull(loose.worker_exited_at);
    const endedAt = isoOrNull(record.ended_at);
    const fanInEndedAt = isoOrNull(loose.fanin_ended_at);
    const suiteStartedAt = isoOrNull(loose.suite_started_at);
    const suiteEndedAt = isoOrNull(loose.suite_ended_at);
    const endedAtBasis: AttemptFact["endedAtBasis"] = endedAt === null
      ? "unknown"
      : processExitedAt !== null && endedAt === processExitedAt ? "process-exit" : "observation-write";
    const sessionId = typeof record.session_id === "string" && record.session_id !== "" ? record.session_id : null;
    const sessionRefId = sessionId === null ? null : sessionRefOf(ctx.scope, sessionId).factId;
    const frozen = rawOf({
      factId: attemptId,
      task: record.task,
      runId: record.run_id,
      position,
      fingerprint,
      processFinalState: record.final_state,
      fanInOutcome: record.mechanical_fan_in?.outcome ?? null,
      dispatchedAt,
      startedAt: isoOrNull(record.started_at),
      processExitedAt,
      endedAt,
      endedAtBasis,
      fanInEndedAt,
      writtenAt: isoOrNull(record.ts),
      sessionRefId,
    });
    items.push({
      factId: attemptId,
      source: "attempt",
      raw: frozen.raw,
      rawHash: frozen.rawHash,
      observedAt: observedAt(isoOrNull(record.ts)),
      authority: "collector",
      attemptId,
      workspaceScope: ctx.scope,
      taskId: record.task,
      runId: record.run_id,
      carrierPosition: position,
      contentFingerprint: fingerprint,
      sourceLocator: { carrier: WORKER_OUTCOME_REL, position, fingerprint },
      process: {
        finalState: record.final_state,
        exitCode: record.exit_code,
        signal: record.signal,
        timedOut: record.timed_out,
        failureReason: record.failure_reason,
      },
      fanIn: {
        outcome: record.mechanical_fan_in?.outcome ?? null,
        step: record.step ?? null,
        reason: record.reason ?? null,
        landedSha: record.mechanical_fan_in?.landedSha ?? null,
        suiteLog: record.suiteLog ?? null,
        fanInLog: record.fanInLog ?? null,
      },
      times: {
        dispatchedAt,
        startedAt: isoOrNull(record.started_at),
        processExitedAt,
        endedAt,
        fanInEndedAt,
        suiteStartedAt,
        suiteEndedAt,
        writtenAt: isoOrNull(record.ts),
      },
      endedAtBasis,
      intervals: {
        process: intervalOf(isoOrNull(record.started_at) ?? dispatchedAt, processExitedAt ?? (endedAtBasis === "observation-write" ? null : endedAt)),
        fanIn: intervalOf(isoOrNull(loose.lock_acquired_at) ?? suiteStartedAt, fanInEndedAt),
      },
      observedThrough: ctx.observedThrough ?? null,
      sessionRefId,
    });
  }
  items.sort((a, b) => {
    if (a.carrierPosition !== b.carrierPosition) return a.carrierPosition - b.carrierPosition;
    return a.factId < b.factId ? -1 : a.factId > b.factId ? 1 : 0;
  });
  const diagnostics: string[] = [
    `attempt identity is workspace+task+carrier-position+fingerprint, ⛔ never run_id (${items.length} attempt(s) read; run id \`wk-prod-anchor\` is reused by design)`,
  ];
  if (read.status === "malformed-lines") diagnostics.push(`read-partial: ${read.malformedLines} malformed line(s) in ${WORKER_OUTCOME_REL} are NOT in this reading`);
  if (duplicates > 0) diagnostics.push(`duplicate-identity: ${duplicates} attempt record(s) share an identity — the carrier is inconsistent and this reading names it rather than merging them`);
  // ⛔ `duplicates` does NOT become the family's state: the records WERE read and are kept, so the
  // state stays an evaluated one and the inconsistency is a NAMED incompleteness of the window
  // (a `rotation` state would carry no items at all, and would hide the very records that prove it).
  const malformed = read.status === "malformed-lines";
  const boundedWindow = read.window?.truncated === true;
  const incompleteReasons: string[] = [];
  if (malformed) incompleteReasons.push(`${read.malformedLines} unreadable line(s) in ${WORKER_OUTCOME_REL}`);
  if (boundedWindow) incompleteReasons.push(`the read covered bytes ${read.window.fromByte}..${read.window.toByte} only (a TAIL WINDOW, not the whole carrier)`);
  if (duplicates > 0) incompleteReasons.push(`${duplicates} duplicate attempt identity(ies)`);
  const state: SourceState = malformed ? "truncated" : items.length === 0 ? "evaluated-zero" : "evaluated-nonzero";
  return familyReading<AttemptFact>({
    source: "attempt",
    state,
    recordCount: items.length,
    omitted: state === "truncated" ? read.malformedLines : null,
    items,
    pageSize,
    idOf: (item) => item.factId,
    window: windowOf({
      toByte: read.window?.toByte ?? 0,
      bytes: read.window?.toByte ?? null,
      complete: incompleteReasons.length === 0,
      incompleteReason: incompleteReasons.join("; ") || undefined,
    }),
    observedThrough: ctx.observedThrough ?? null,
    generatedAt,
    diagnostics,
  });
}

// ── session refs (opaque, scope-qualified, content-free) ─────────────────────────────────

/** The ONE derivation of an opaque session ref: a digest of `<scope>\u0000<id>`. ⛔ The raw id is
 *  never stored on the fact — a session pointer is a handle to content this analysis must not read. */
export function sessionRefOf(scope: string, sessionId: string): { factId: string; opaqueRef: string } {
  const opaqueRef = sha256Hex(`${scope}\u0000${sessionId}`).slice(0, 32);
  return { factId: `session-ref-${opaqueRef}`, opaqueRef };
}

export function collectSessionRefFacts(ctx: DomainFactContext, attempts: FactFamilyReading<AttemptFact>): FactFamilyReading<SessionRefFact> {
  const pageSize = pageSizeOf(ctx);
  const generatedAt = (ctx.now ?? (() => new Date()))().toISOString();
  const byRef = new Map<string, SessionRefFact>();
  for (const attempt of attempts.items) {
    if (attempt.sessionRefId === null) continue;
    if (byRef.has(attempt.sessionRefId)) continue;
    const opaqueRef = attempt.sessionRefId.replace(/^session-ref-/, "");
    const frozen = rawOf({ factId: attempt.sessionRefId, opaqueRef, scope: ctx.scope });
    byRef.set(attempt.sessionRefId, {
      factId: attempt.sessionRefId,
      source: "session-ref",
      raw: frozen.raw,
      rawHash: frozen.rawHash,
      observedAt: observedAt(ctx.observedThrough ?? null),
      authority: "collector",
      opaqueRef,
      scope: ctx.scope,
    });
  }
  const items = [...byRef.values()].sort((a, b) => (a.factId < b.factId ? -1 : a.factId > b.factId ? 1 : 0));
  const unresolved = attempts.recordCount === null;
  if (unresolved) {
    return familyReading<SessionRefFact>({
      source: "session-ref",
      state: attempts.state === "absent" ? "absent" : "read-failed",
      recordCount: null,
      omitted: null,
      items: [],
      pageSize,
      idOf: (item) => item.factId,
      window: windowOf({ complete: false, incompleteReason: `the attempt family reads ${attempts.state}, so no session reference can be derived at all` }),
      observedThrough: ctx.observedThrough ?? null,
      generatedAt,
      diagnostics: [`session-ref: the attempt family reads ${attempts.state}, so no session reference can be derived from it`],
    });
  }
  // ── UPSTREAM INCOMPLETENESS IS INHERITED (Q5-I3) ─────────────────────────────────────────────
  // A derived family can never be MORE complete than the family it is derived from. The old reading
  // said `complete: true` over a parsed attempt set whose carrier had torn lines, so a session
  // reference that really exists could be hidden behind a claimed-complete coverage (one valid
  // attempt + one torn row read as 「1 session, complete」).
  // `omitted` counts the UPSTREAM ROWS that could not be read — ⛔ NOT a count of distinct sessions
  // missed (a torn row may carry no session at all): the diagnostic says which quantity this is.
  const upstreamOmitted = typeof attempts.omitted === "number" && attempts.omitted > 0 ? attempts.omitted : null;
  const upstreamIncomplete = attempts.window?.complete === false || attempts.state === "truncated";
  const upstreamTruncated = attempts.state === "truncated" && upstreamOmitted !== null;
  const state: SourceState = upstreamTruncated ? "truncated" : items.length === 0 ? "evaluated-zero" : "evaluated-nonzero";
  const diagnostics = [
    `opaque: ${items.length} known scope-qualified session reference(s) derived as sha256(scope NUL id)[0..32); ⛔ no session content, message text or UI id is read or emitted`,
  ];
  if (upstreamIncomplete) {
    diagnostics.push(`derived-incomplete: the attempt family reads ${attempts.state} with window.complete=${String(attempts.window?.complete)}${upstreamOmitted !== null ? ` and omitted=${upstreamOmitted} unreadable upstream row(s)` : ""} — this reading is a LOWER BOUND on the session references that exist${upstreamOmitted !== null ? `, and its omitted count names upstream ROWS, ⛔ not distinct sessions` : ", and no distinct-session omission count can be known"}`);
  }
  return familyReading<SessionRefFact>({
    source: "session-ref",
    state,
    recordCount: items.length,
    omitted: upstreamTruncated ? upstreamOmitted : null,
    items,
    pageSize,
    idOf: (item) => item.factId,
    window: windowOf({
      complete: !upstreamIncomplete,
      incompleteReason: upstreamIncomplete ? "the attempt set this family is derived from is itself incomplete" : undefined,
    }),
    observedThrough: ctx.observedThrough ?? null,
    generatedAt,
    diagnostics,
  });
}

// ── the registered registry + the bundle ──────────────────────────────────────────────────

/** The reading a registered leaf produces for the Q1 seam. The seam's `FactSourceReading` is the
 *  DISPATCH shape; the family reading above is the richer one the report consumes. One collector
 *  feeds both (⛔ no second read), so the dispatched reading and the bundled family can never
 *  disagree. */
function toFactSourceReading(family: FactFamilyReading): FactSourceReading {
  return {
    source: family.source,
    state: family.state,
    recordCount: family.recordCount,
    omitted: family.omitted,
    diagnostics: [...family.diagnostics],
    records: family.items.map((item) => ({ factId: item.factId, rawHash: item.rawHash })),
  };
}

/** Build the registry the five collectors are registered into. Registration goes through the Q1
 *  seam (`registerFactSource`) — a family without a collector stays `unimported` HERE (the caller
 *  chose not to collect it) and ⛔ never becomes `evaluated-zero`. */
export function createDomainFactRegistry(ctx: DomainFactContext, collected?: Map<FactFamily, FactFamilyReading>): { registry: FactSourceRegistry; readings: Map<FactFamily, FactFamilyReading> } {
  const registry = createFactSourceRegistry();
  const readings = collected ?? new Map<FactFamily, FactFamilyReading>();
  const compute = (family: FactFamily): FactFamilyReading => {
    const cached = readings.get(family);
    if (cached !== undefined) return cached;
    let reading: FactFamilyReading;
    switch (family) {
      case "goal":
        reading = collectGoalFacts(ctx);
        break;
      case "commit":
        reading = collectCommitFacts(ctx);
        break;
      case "event":
        reading = collectEventFacts(ctx);
        break;
      case "attempt": {
        const attempts = collectAttemptFacts(ctx);
        readings.set("attempt", attempts);
        reading = attempts;
        break;
      }
      case "session-ref":
        reading = collectSessionRefFacts(ctx, (readings.get("attempt") as FactFamilyReading<AttemptFact> | undefined) ?? collectAttemptFacts(ctx));
        break;
    }
    readings.set(family, reading);
    return reading;
  };
  for (const family of FACT_FAMILIES) {
    const registration = registerFactSource(registry, {
      source: family,
      registrationId: `facts/${family}/v1`,
      // The DECLARED state a capability probe may read before a run: a collector exists, so the
      // family is at worst `absent` — ⛔ never `unimported` (that is 「没有采集器」).
      state: "evaluated-nonzero",
      collect: (_input: FactSourceInput) => toFactSourceReading(compute(family)),
    });
    // A registration this module builds and the seam refuses is a programming error: surface it at
    // import/call time rather than shipping a collector nobody registered.
    if (!registration.ok) {
      throw new Error(`domain facts: ${(registration as RegistryRefusal).code}: ${(registration as RegistryRefusal).reason}`);
    }
  }
  return { registry, readings };
}

/** Collect the whole bundle, DISPATCHING every family through the seam so the dispatched reading and
 *  the bundled one are the same read. */
export function collectDomainFacts(ctx: DomainFactContext): DomainFactsBundle {
  const { registry, readings } = createDomainFactRegistry(ctx);
  const families: FactFamilyReading[] = [];
  for (const family of FACT_FAMILIES) {
    const dispatched = dispatchFactSource(registry, family, {
      workspaceScope: ctx.scope,
      analysisId: `facts:${ctx.scope}`,
      sourceHash: null,
      resolvedIds: [...ctx.selectedTaskIds],
    });
    const reading = readings.get(family);
    if (reading === undefined) {
      // The dispatch itself must have produced it; a family the seam refused is recorded as a
      // NAMED read-failed row rather than being silently dropped.
      families.push({
        source: family,
        state: dispatched.ok ? "read-failed" : "read-failed",
        authority: "unknown",
        recordCount: null,
        omitted: null,
        pages: [],
        hasMore: false,
        items: [],
        window: windowOf({ complete: false, incompleteReason: "the collector produced no reading for this family" }),
        observedThrough: ctx.observedThrough ?? null,
        generatedAt: (ctx.now ?? (() => new Date()))().toISOString(),
        clocks: { event: null, observed: observedAt(ctx.observedThrough ?? null) },
        diagnostics: [dispatched.ok ? "the collector produced no reading" : `dispatch refused: ${(dispatched as RegistryRefusal).code}: ${(dispatched as RegistryRefusal).reason}`],
        registrationId: `facts/${family}/v1`,
        familyDigest: familyDigestOf([]),
      });
      continue;
    }
    families.push(reading);
  }
  const generatedAt = (ctx.now ?? (() => new Date()))().toISOString();
  const bundle: DomainFactsBundle = {
    schema: DOMAIN_FACTS_SCHEMA,
    producer: DOMAIN_FACTS_PRODUCER,
    workspaceScope: ctx.scope,
    selectedTaskIds: [...ctx.selectedTaskIds].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    observedThrough: ctx.observedThrough ?? null,
    generatedAt,
    families,
    factsHash: "",
  };
  bundle.factsHash = computeFactsHash(bundle);
  return bundle;
}

/** The bundle's content address. `generatedAt` is DELIBERATELY outside it: re-reading unchanged
 *  carriers at a later instant is the same facts (the same discipline the snapshot's own address
 *  uses for `observedThrough`). `observedThrough` IS inside it — a different cutoff is a different
 *  reading of a moving source. */
export function computeFactsHash(bundle: Pick<DomainFactsBundle, "workspaceScope" | "selectedTaskIds" | "observedThrough" | "families">): string {
  return sha256Hex(canonicalJson({
    schema: DOMAIN_FACTS_SCHEMA,
    scope: bundle.workspaceScope,
    selected: [...bundle.selectedTaskIds].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    observedThrough: bundle.observedThrough,
    families: bundle.families.map((family) => ({
      source: family.source,
      state: family.state,
      recordCount: family.recordCount,
      omitted: family.omitted,
      digest: family.familyDigest,
      registration: family.registrationId,
    })),
  }));
}

// ── verification ──────────────────────────────────────────────────────────────────────────

export interface FactVerificationIssue {
  code: string;
  path: string;
  message: string;
}

export interface FactVerification {
  state: "ok" | "invalid" | "not-evaluated";
  issues: FactVerificationIssue[];
}

/** Re-derive the bundle instead of trusting its labels: the families' own digests, the bundle hash,
 *  the state/count rules,每个 fact 的 rawHash, and the attempt identity's uniqueness. A tampered
 *  family, a re-labelled count, a duplicated attempt identity or a changed raw span is a NAMED
 *  issue (⛔ not a boolean). */
export function verifyDomainFacts(input: unknown): FactVerification {
  if (input === null || input === undefined || !isPlainRecord(input)) {
    return { state: "not-evaluated", issues: [] };
  }
  const issues: FactVerificationIssue[] = [];
  const bundle = input as unknown as DomainFactsBundle;
  if (bundle.schema !== DOMAIN_FACTS_SCHEMA) {
    return { state: "invalid", issues: [{ code: "facts-schema-mismatch", path: "schema", message: `expected ${JSON.stringify(DOMAIN_FACTS_SCHEMA)}` }] };
  }
  if (!Array.isArray(bundle.families)) {
    return { state: "invalid", issues: [{ code: "facts-shape-invalid", path: "families", message: "families must be an array" }] };
  }
  const seenSources = new Set<string>();
  for (const [index, family] of bundle.families.entries()) {
    const at = `families[${index}]`;
    if (!(FACT_FAMILIES as readonly string[]).includes(family.source)) {
      issues.push({ code: "facts-unknown-family", path: `${at}.source`, message: `${JSON.stringify(family.source)} is not one of ${JSON.stringify(FACT_FAMILIES)}` });
      continue;
    }
    if (seenSources.has(family.source)) issues.push({ code: "facts-duplicate-family", path: `${at}.source`, message: `the ${family.source} family appears twice` });
    seenSources.add(family.source);
    const evaluated = family.state === "evaluated-zero" || family.state === "evaluated-nonzero";
    const truncated = family.state === "truncated";
    if (evaluated || truncated) {
      if (family.recordCount !== family.items.length) {
        issues.push({ code: "facts-count-mismatch", path: `${at}.recordCount`, message: `recordCount=${JSON.stringify(family.recordCount)} but ${family.items.length} item(s) are retained — the count IS the reading` });
      }
      const pageTotal = family.pages.reduce((sum, page) => sum + page.count, 0);
      if (pageTotal !== family.items.length) {
        issues.push({ code: "facts-page-mismatch", path: `${at}.pages`, message: `the pages total ${pageTotal} but ${family.items.length} item(s) are retained` });
      }
      // An INCOMPLETE window must SAY WHY. `truncated` is one such reason (a counted stop); the other
      // is a named `incompleteReason` — a rotated carrier, an unreadable sibling carrier, a duplicate
      // identity. ⛔ A bare `complete: false` would render 「读不全」 exactly like a missing field.
      if (family.window && family.window.complete !== true && family.state !== "truncated") {
        const named = typeof family.window.incompleteReason === "string" && family.window.incompleteReason.trim() !== "";
        if (!named) {
          issues.push({ code: "facts-window-not-truncated", path: `${at}.window`, message: "a read that did not cover the whole carrier may not report an evaluated state WITHOUT naming why — a bounded page is not a bounded corpus" });
        }
      }
    } else {
      if (family.recordCount !== null) issues.push({ code: "facts-unevaluated-with-count", path: `${at}.recordCount`, message: `state=${family.state} must carry recordCount=null` });
      if (family.items.length > 0) issues.push({ code: "facts-unevaluated-with-items", path: `${at}.items`, message: `state=${family.state} retains NO record` });
      if (!Array.isArray(family.diagnostics) || family.diagnostics.length === 0) issues.push({ code: "facts-state-unnamed", path: `${at}.diagnostics`, message: `state=${family.state} must name WHY (a named diagnostic)` });
    }
    if (truncated && !(typeof family.omitted === "number" && family.omitted > 0)) {
      issues.push({ code: "facts-truncated-without-omitted", path: `${at}.omitted`, message: "state=truncated requires omitted > 0 — what was not read must be counted" });
    }
    // ── ROTATION IS ITS OWN READING (Q5-I4) ───────────────────────────────────────────────────
    // A carrier that moved under the read keeps its readable records, so the rotation cannot live in
    // the family's state (an unevaluated state carries no items). It must instead be DISCLOSED: an
    // incomplete window AND a diagnostic that names the rotation. A bundle that read a renamed
    // carrier and reported a clean, complete success is refused by name.
    const windowRotation = family.window?.rotation ?? null;
    if (windowRotation !== null) {
      if (!(CARRIER_ROTATIONS as readonly string[]).includes(windowRotation)) {
        issues.push({ code: "facts-rotation-unknown", path: `${at}.window.rotation`, message: `${JSON.stringify(windowRotation)} is not one of ${JSON.stringify(CARRIER_ROTATIONS)}` });
      }
      if (family.window?.complete !== false) {
        issues.push({ code: "facts-rotation-complete", path: `${at}.window.complete`, message: "a carrier that rotated under the read cannot be a COMPLETE window — the records are kept, the completeness is not claimed" });
      }
      if (!Array.isArray(family.diagnostics) || !family.diagnostics.some((line) => line.startsWith("rotation:"))) {
        issues.push({ code: "facts-rotation-unnamed", path: `${at}.diagnostics`, message: "a rotated carrier must be named in a `rotation:` diagnostic — an undisclosed rotation reads exactly like a stable corpus" });
      }
    }
    // ── A DERIVED FAMILY IS NEVER MORE COMPLETE THAN ITS SOURCE (Q5-I3) ───────────────────────
    const attemptsFamily = Array.isArray(bundle.families) ? bundle.families.find((entry) => entry.source === "attempt") : undefined;
    if (family.source === "session-ref" && family.recordCount !== null && attemptsFamily !== undefined) {
      if (attemptsFamily.window?.complete !== true && family.window?.complete === true) {
        issues.push({ code: "facts-derived-coverage-complete", path: `${at}.window.complete`, message: "the session-reference family claims a COMPLETE window while the attempt family it is derived from did not — a derived reading can only inherit LESS completeness, never manufacture it" });
      }
    }
    // ── THE CLOCKS AND THE LINKS ARE RE-DERIVED, NOT TRUSTED ────────────────────────────────
    // An interval end that is not the instant the record states is an INVENTED end; an attempt that
    // states an exit but whose basis says `unknown` contradicts itself; and a link to a task outside
    // the frozen selection would cite a subject this corpus does not carry.
    const selected = new Set(bundle.selectedTaskIds ?? []);
    for (const [itemIndex, item] of family.items.entries()) {
      const itemAt = `${at}.items[${itemIndex}]`;
      if (family.source === "attempt") {
        const attempt = item as AttemptFact;
        const processEnd = attempt.intervals.process.end;
        if (processEnd !== null && processEnd !== attempt.times.processExitedAt) {
          issues.push({ code: "facts-invented-end", path: `${itemAt}.intervals.process.end`, message: `the process interval ends at ${JSON.stringify(processEnd)} but the record states its exit at ${JSON.stringify(attempt.times.processExitedAt)} — an end the record does not state is an invented completion` });
        }
        if (attempt.intervals.process.openEnded !== (processEnd === null)) {
          issues.push({ code: "facts-interval-inconsistent", path: `${itemAt}.intervals.process.openEnded`, message: `openEnded=${String(attempt.intervals.process.openEnded)} with end=${JSON.stringify(processEnd)} — an open interval has no end, a closed one has one` });
        }
        if (attempt.times.processExitedAt !== null && attempt.endedAtBasis === "unknown") {
          issues.push({ code: "facts-ended-at-basis-unstated", path: `${itemAt}.endedAtBasis`, message: "the record states a process exit, so its ended_at basis cannot be `unknown`" });
        }
        if (attempt.process.finalState === null && attempt.times.processExitedAt !== null) {
          issues.push({ code: "facts-exit-without-state", path: `${itemAt}.process.finalState`, message: "an attempt that exited carries a final_state — a missing state is not a terminal one" });
        }
      }
      if (family.source === "commit") {
        for (const link of (item as CommitFact).links) {
          if (link.targetKind === "task" && !selected.has(link.targetId)) {
            issues.push({ code: "facts-link-target-unmatched", path: `${itemAt}.links`, message: `the commit links task ${JSON.stringify(link.targetId)}, which is NOT in the frozen selection — a link may only name a subject this corpus carries` });
          }
        }
      }
      if (family.source === "goal") {
        for (const link of (item as GoalFact).taskLinks) {
          if (!selected.has(link.taskId)) {
            issues.push({ code: "facts-link-target-unmatched", path: `${itemAt}.taskLinks`, message: `the goal record links task ${JSON.stringify(link.taskId)}, which is NOT in the frozen selection` });
          }
        }
      }
      if (family.source === "event") {
        // An event's ASSOCIATION is re-derived against the frozen selection: every task it claims
        // must be a selected row, the direct-task basis must name that task itself, and a
        // criterion/goal association must carry the chain that produced it. ⛔ A verdict plays no
        // part in any of this — an association is the selection's link, never an inference.
        const event = item as EventFact;
        if (event.carrier !== "gate-events" && event.carrier !== "task-status-events") {
          issues.push({ code: "facts-event-carrier-unknown", path: `${itemAt}.carrier`, message: `${JSON.stringify(event.carrier)} is neither a gate-event nor a lifecycle carrier` });
        }
        if (!Array.isArray(event.association?.taskIds) || event.association.taskIds.length === 0) {
          issues.push({ code: "facts-event-unassociated", path: `${itemAt}.association`, message: "an event fact must name at least one selected task — an unbound event is not in this corpus" });
        } else {
          for (const taskId of event.association.taskIds) {
            if (!selected.has(taskId)) {
              issues.push({ code: "facts-link-target-unmatched", path: `${itemAt}.association.taskIds`, message: `the event is associated with task ${JSON.stringify(taskId)}, which is NOT in the frozen selection` });
            }
          }
          if (event.association.basis === "direct-task" && !(event.association.taskIds.length === 1 && event.association.taskIds[0] === event.association.targetId)) {
            issues.push({ code: "facts-event-association-inconsistent", path: `${itemAt}.association`, message: `a direct-task association must name the carrier's own item id ${JSON.stringify(event.association.targetId)} and nothing else` });
          }
          if ((event.association.basis === "linked-criterion" || event.association.basis === "linked-goal") && !(Array.isArray(event.association.chain) && event.association.chain.length > 0)) {
            issues.push({ code: "facts-event-association-inconsistent", path: `${itemAt}.association.chain`, message: `a ${event.association.basis} association must carry the id chain that produced it (${JSON.stringify(event.association.chain)})` });
          }
        }
      }
      if (family.source === "session-ref") {
        const ref = item as SessionRefFact;
        if (ref.scope !== bundle.workspaceScope) {
          issues.push({ code: "facts-session-ref-scope", path: `${itemAt}.scope`, message: `the session reference was derived under ${JSON.stringify(ref.scope)}, not this bundle's scope ${JSON.stringify(bundle.workspaceScope)}` });
        }
        if (sha256Hex(ref.opaqueRef) === ref.opaqueRef) {
          issues.push({ code: "facts-session-ref-content", path: `${itemAt}.opaqueRef`, message: "the opaque reference is already a hash of itself — it does not carry the id it claims to digest" });
        }
      }
    }
    const expectedDigest = familyDigestOf(family.items);
    if (family.familyDigest !== expectedDigest) {
      issues.push({ code: "facts-family-digest-mismatch", path: `${at}.familyDigest`, message: `the family hashes to ${expectedDigest}, the bundle names ${JSON.stringify(family.familyDigest)} — an item or its bytes changed after the freeze` });
    }
    const seenIds = new Set<string>();
    for (const [itemIndex, item] of family.items.entries()) {
      const itemAt = `${at}.items[${itemIndex}]`;
      if (seenIds.has(item.factId)) {
        issues.push({ code: "facts-duplicate-identity", path: `${itemAt}.factId`, message: `${JSON.stringify(item.factId)} appears twice in the ${family.source} family — two records may not share one identity` });
      }
      seenIds.add(item.factId);
      if (item.source !== family.source) {
        issues.push({ code: "facts-item-family-mismatch", path: `${itemAt}.source`, message: `the item declares ${JSON.stringify(item.source)} inside the ${family.source} family` });
      }
      if (sha256Hex(item.raw) !== item.rawHash) {
        issues.push({ code: "facts-raw-hash-mismatch", path: `${itemAt}.rawHash`, message: "rawHash does not hash the item's own raw bytes — a citation could not be re-derived" });
      }
    }
  }
  const expectedHash = computeFactsHash(bundle);
  if (bundle.factsHash !== expectedHash) {
    issues.push({ code: "facts-hash-mismatch", path: "factsHash", message: `the bundle hashes to ${expectedHash}, the document names ${JSON.stringify(bundle.factsHash)} — a family's state, count or bytes changed after the freeze` });
  }
  return { state: issues.length === 0 ? "ok" : "invalid", issues };
}

// ── projections ──────────────────────────────────────────────────────────────────────────

/** The coverage ROW for one family — the shape `DomainSnapshotManifest.sources` carries. */
export function factCoverageRow(family: FactFamilyReading): SourceCoverage {
  return {
    source: family.source,
    state: family.state,
    authority: family.authority,
    authorityByField: [],
    recordCount: family.recordCount,
    omitted: family.omitted,
    observedThrough: family.state === "absent" || family.state === "unsupported" || family.state === "unimported" || family.state === "read-failed" ? null : family.observedThrough,
    diagnostics: family.diagnostics.length > 0 ? [...family.diagnostics] : [`${family.source}: ${family.state}`],
  };
}

/** Every family's coverage row, in the CONTRACT's own source order (the five families here; the
 *  `task` row belongs to the snapshot's own collector). */
export function factCoverageRows(bundle: DomainFactsBundle): SourceCoverage[] {
  const order: SourceKind[] = ["goal", "commit", "event", "attempt", "session-ref"];
  const bySource = new Map(bundle.families.map((family) => [family.source, family]));
  return order.map((source) => {
    const family = bySource.get(source as FactFamily);
    if (family) return factCoverageRow(family);
    // A family the bundle does not carry was NOT collected — `unimported` with a named diagnostic,
    // ⛔ never `evaluated-zero` (hard rule 3b).
    return {
      source,
      state: "unimported" as SourceState,
      authority: "unknown" as FieldAuthority,
      authorityByField: [],
      recordCount: null,
      omitted: null,
      observedThrough: null,
      diagnostics: [`${source}: the bundle carries no reading for this family — \`unimported\` (「存在但未接入」), ⛔ not \`evaluated-zero\``],
    };
  });
}

export function familyOf(bundle: DomainFactsBundle | null | undefined, source: FactFamily): FactFamilyReading | null {
  if (!bundle || !Array.isArray(bundle.families)) return null;
  return bundle.families.find((family) => family.source === source) ?? null;
}

/** The families whose state is an EVALUATED one — the set a report may honestly cite. */
export function evaluatedFactFamilies(bundle: DomainFactsBundle | null | undefined): FactFamily[] {
  if (!bundle) return [];
  return bundle.families
    .filter((family) => family.state === "evaluated-zero" || family.state === "evaluated-nonzero" || family.state === "truncated")
    .map((family) => family.source);
}

/** A named statement of what the fact collectors in THIS workspace actually read — derived by
 *  DISPATCHING each family (⛔ never by re-printing the registered declaration: an advertisement
 *  must not be able to say `evaluated` about a carrier the collector reads as `absent`). */
export function describeDomainFactSources(ctx: DomainFactContext): Array<{ source: SourceKind; state: SourceState; registrationId: string | null }> {
  const { registry } = createDomainFactRegistry(ctx);
  return describeFactSources(registry).map((row) => {
    const dispatched = dispatchFactSource(registry, row.source, {
      workspaceScope: ctx.scope,
      analysisId: `facts:${ctx.scope}`,
      sourceHash: null,
      resolvedIds: [...ctx.selectedTaskIds],
    });
    return dispatched.ok ? { source: row.source, state: dispatched.reading.state, registrationId: row.registrationId } : row;
  });
}
