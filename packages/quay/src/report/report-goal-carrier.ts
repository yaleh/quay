// report-goal-carrier.ts — the GOAL-920 production carrier: build / write / read.
//
// Split out of `report-service.ts` (routine finding
// `god-package-report-entity-dense-god-file`, 2026-12-21): the carrier is a PROJECTION of a real
// report run with its own schema, its own producer-binding block and its own reader states — one
// responsibility, not part of run orchestration. `report-service.ts` still CALLS `buildGoalCarrier`
// + `writeGoalCarrier` from its write phase; the delivery readers live in `report-readings.ts`.

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { writeJsonAtomic } from "../kernel/write-json-atomic.ts";
import { readFrozenSnapshot, REPORT_LAYOUT, type FrozenSnapshot, type SnapshotReadState } from "./report-snapshot.ts";
import { type CitationVerification, type ReportCoverage, type ReportTaskRow } from "./report-map-reduce.ts";
import { readReport, type ReportDocument } from "./report-run-store.ts";
import { readRun } from "./run-store/run-manifest.ts";
import { readLatest } from "./run-store/latest-pointer.ts";
import { tokenReading, type RunManifest } from "./run-store/types.ts";

// ── THE GOAL-920 PRODUCTION CARRIER (AC-989) ─────────────────────────────────────────────────
// AC-989 (`goals/AC-989-quay-task-extraction-and-full-history-report-production-carr.md`) evaluates
// `.quay/report-goal-920.json` every round. Until this block existed NOTHING in the repo wrote that
// path — grep found it only in the goal record and one task body — so the criterion exited 3
// (not-evaluated) forever no matter how much of GOAL-920 landed (task gap-meta-report-layout).
// The carrier is therefore a PROJECTION of a real report run, installed by the SAME write phase that
// publishes the immutable report and moves `latest`. It is NOT a second generator and NOT a claim
// sheet: every boolean below is derived, and each derivation has an input that makes it false.
//
//   allTasks                  complete frozen snapshot ∧ its task ids ≡ the report's task ids ∧ the
//                             snapshot re-read FROM DISK still hashes to its own id
//   incrementalDirtySections  the coverage block's `miss` equals an INDEPENDENT recount over the
//                             report's own task rows, and every canonical section carries a cache
//                             state (hit/miss/deferred/tombstoned/dangling sums to the section count)
//   fullHistory               the report names THIS snapshot id and frozenAt, covers every frozen
//                             task, and the frozen store is non-empty
//   snapshotHash              the frozen snapshot id, after the read-back above (never a copy alone)
//   citationsValidated        verification was EVALUATED, checked EXACTLY the items handed to it, and
//                             reported zero invalid citations
// A run over an empty store therefore writes a carrier whose `fullHistory` and `citationsValidated`
// are FALSE — the criterion reads that as a failure, never as a pass (硬规则 3b).
//
// DELIVERY is the one block that is a DECLARATION, not a live measurement: the three surfaces are a
// CLI process, an MCP server and the Web UI, and the write phase cannot observe them from inside.
// The declaration is pinned to reality by `plugin/test/goal920-report-carrier.test.mjs`, which
// asserts each declared surface module actually calls the shared readers and that all three resolve
// the same reportId for the same workspace; its runtime half (`reportReadable`, `latestPointer`) is
// measured here. A surface that stops reading the shared carrier reds that test instead of silently
// flipping a boolean (硬规则 4 — a value that cannot fail is not a measurement).
//
// ⚠️ `delivery.{cli,mcp,webUi}` and `delivery.latestPointer` are TWO readings and must stay apart
// (AC-1004). The first three say 「the three surfaces resolve this run's report carrier」 (by runId);
// `latestPointer` says 「this report is the FORMAL latest」. They used to be folded together, which
// worked only while every succeeded run moved the pointer. Once the promotion gate stopped
// deterministic runs from moving it, that fold would have made every refresh-run carrier read
// `delivery.*=false` — i.e. the standing `report-refresh-routine` would have reported `failed`
// forever for doing exactly the right thing. The delivery criterion was never 「it holds the
// pointer」; it was 「CLI, MCP and Web UI read the same carrier」.

export const REPORT_GOAL_CARRIER_SCHEMA = "quay-report-goal-carrier/v1";
export const REPORT_GOAL_CARRIER_GOAL = "GOAL-920";

/** The delivery contract: WHICH surface module reads the shared report carriers, and through which
 *  readers. One declaration; the carrier carries it verbatim so a consumer can see what 「delivery」
 *  means, and the test checks each module against it. */
export interface ReportDeliverySurface {
  module: string;
  readers: readonly string[];
}

export const REPORT_DELIVERY_SURFACES: Record<"cli" | "mcp" | "webUi", ReportDeliverySurface> = {
  cli: { module: "packages/quay/src/cli/report.ts", readers: ["showReport", "latestReport", "validateReport"] },
  mcp: { module: "packages/quay/src/mcp-handlers.ts", readers: ["showReport", "latestReport", "validateReport"] },
  webUi: { module: "packages/quay/src/serve/report-routes.ts", readers: ["showReport", "latestReport", "validateReport"] },
};

export const DELIVERY_SURFACE_NAMES = ["cli", "mcp", "webUi"] as const;

export interface GoalCarrierMaintenance {
  allTasks: boolean;
  tasksScanned: number;
  tasksMalformed: number;
  tasksWithoutShape: number;
  incrementalDirtySections: boolean;
  sections: number;
  /** The DIRTY sections: a cache miss is the only state a model call would be needed for. */
  miss: number;
  hit: number;
  deferred: number;
  tombstoned: number;
  dangling: number;
  semanticCoverage: number;
}

export interface GoalCarrierReport {
  fullHistory: boolean;
  /** The frozen snapshot id — verified by a read-back, never merely copied. */
  snapshotHash: string;
  snapshotRead: SnapshotReadState;
  frozenAt: string;
  citationsValidated: boolean;
  citationsEvaluated: boolean;
  citationsChecked: number;
  citationsInvalid: number;
  reportSchema: string;
  contract: { canonicalizationVersion: string; extractionContract: string; promptSchema: string };
  /** AC-1007: the SINGLE extraction namespace this report was produced under, PROJECTED from the
   *  referenced `report.json`'s own `namespace` (⛔ never re-derived from today's constants). A
   *  reader can therefore bind the carrier to one complete namespace — and the four-field
   *  consistency with `contract` below is a FAILED reading, not an assumption. */
  namespace: { servedModel: string; promptSchema: string; extractionContract: string; canonicalizationVersion: string };
}

export interface GoalCarrierDelivery {
  cli: boolean;
  mcp: boolean;
  webUi: boolean;
  /** Workspace-relative path of the carrier all three surfaces resolve. */
  carrier: string;
  readPath: string;
  reportReadable: boolean;
  latestPointer: boolean;
  surfaces: typeof REPORT_DELIVERY_SURFACES;
}

// ── THE FOUR RUN STATES (GOAL-920 exit condition ③, AC-1006) ────────────────────────────────
// A carrier that publishes ONLY counts cannot express four facts a reader must be able to check:
// the run FAILED, a cancellation was REQUESTED, the token usage was never actually measured, and
// WHICH sections are dirty-but-deferred. Each is a separate ENUMERATED reading here (硬规则 3), and
// every one of them has a `not-evaluated` value DISTINCT from its 「fine」 value (硬规则 3b): a
// reading that could not be taken must never render as `none`.
export type GoalFailureState = "none" | "failed" | "not-evaluated";
export type GoalCancellationState = "none" | "requested" | "observed" | "not-evaluated";
export type GoalUsageState = "actual" | "estimate-only" | "not-evaluated";
export type GoalDeferredState = "none" | "listed" | "not-evaluated";

/** The closed vocabulary of each state (the criterion re-states it; this is the producer's copy). */
export const GOAL_STATE_VOCABULARY: Readonly<Record<keyof GoalCarrierStates, readonly string[]>> = {
  failure: ["none", "failed", "not-evaluated"],
  cancellation: ["none", "requested", "observed", "not-evaluated"],
  usage: ["actual", "estimate-only", "not-evaluated"],
  deferred: ["none", "listed", "not-evaluated"],
};

export interface GoalFailureReading {
  state: GoalFailureState;
  /** The manifest phase this reading was taken from (`null` ⇔ the manifest could not be read). */
  phase: string | null;
  reason: string | null;
}

export interface GoalCancellationReading {
  state: GoalCancellationState;
  requestedAt: string | null;
  phase: string | null;
  reason: string | null;
}

export interface GoalUsageReading {
  state: GoalUsageState;
  /** The measured token count, or `null`. NEVER 0 as a stand-in for 「not measured」. */
  actual: number | null;
  estimated: number | null;
  modelCalls: number | null;
  reason: string | null;
}

/** One dirty-but-deferred section: the report row it came from, named — not a placeholder. */
export interface GoalDeferredSection {
  taskId: string;
  slot: string;
  occurrence: number;
}

export interface GoalDeferredReading {
  state: GoalDeferredState;
  count: number | null;
  sections: GoalDeferredSection[];
  reason: string | null;
}

export interface GoalCarrierStates {
  failure: GoalFailureReading;
  cancellation: GoalCancellationReading;
  usage: GoalUsageReading;
  deferred: GoalDeferredReading;
}

/** A four-state block that asserts NOTHING: every entry is `not-evaluated` and names why. This is
 *  what an absent/mismatched/states-less carrier reads as — ⛔ never four `none`s. */
export function notEvaluatedGoalStates(reason: string): GoalCarrierStates {
  return {
    failure: { state: "not-evaluated", phase: null, reason },
    cancellation: { state: "not-evaluated", requestedAt: null, phase: null, reason },
    usage: { state: "not-evaluated", actual: null, estimated: null, modelCalls: null, reason },
    deferred: { state: "not-evaluated", count: null, sections: [], reason },
  };
}

export interface GoalCarrierStatesOptions {
  runId: string;
  /** The run manifest as READ BACK from disk, or null when it could not be read. */
  run: RunManifest | null;
  runState: "ok" | "absent" | "unreadable";
  runReason: string | null;
  /** The report's own task rows — the deferred list is enumerated from these, never from a count. */
  tasks: readonly ReportTaskRow[];
  /** `maintenance.deferred` — the count the enumerated list is checked AGAINST. `null` ⇔ no count
   *  could be read (the reader then publishes not-evaluated, ⛔ never the list alone as a pass). */
  deferredCount: number | null;
  /** What `deferredCount` IS, for the not-evaluated reason: this block is fed both from the
   *  carrier's own `maintenance.deferred` and from a foreign run's `report.coverage.deferred`
   *  (`goalStatesForRun`), and naming the wrong one would be a false reading of where it came from. */
  deferredCountLabel?: string;
}

/**
 * Derive the four run states from the run manifest + the report's own section rows.
 *
 * Every branch that cannot take its reading returns `not-evaluated` WITH a reason; none of them
 * falls back to the 「fine」 value. The one cross-check that can invalidate an otherwise complete
 * reading is the deferred list: a count with no matching enumeration is EXACTLY the defect this
 * block exists to expose (「15 dirty sections」 with no names), so a mismatch reads not-evaluated.
 */
export function buildGoalCarrierStates(options: GoalCarrierStatesOptions): GoalCarrierStates {
  const run = options.run;
  const unavailable = (why: string): string => `run ${options.runId}: ${why}`;

  let failure: GoalFailureReading;
  let cancellation: GoalCancellationReading;
  let usage: GoalUsageReading;
  if (!run) {
    const why = unavailable(`the run manifest is ${options.runState}${options.runReason ? ` (${options.runReason})` : ""}; its phase, cancellation and usage could not be read`);
    failure = { state: "not-evaluated", phase: null, reason: why };
    cancellation = { state: "not-evaluated", requestedAt: null, phase: null, reason: why };
    usage = { state: "not-evaluated", actual: null, estimated: null, modelCalls: null, reason: why };
  } else {
    const phase = typeof run.phase === "string" ? run.phase : null;
    if (phase === "failed") failure = { state: "failed", phase, reason: null };
    else if (phase === "succeeded" || phase === "cancelled") failure = { state: "none", phase, reason: null };
    else failure = { state: "not-evaluated", phase, reason: unavailable(`the run has not reached a terminal phase (phase=${String(phase)}), so 「did it fail」 has no reading yet`) };

    const requestedAt = run.cancelRequestedAt ?? null;
    if (requestedAt === null) cancellation = { state: "none", requestedAt: null, phase, reason: null };
    else if (phase === "cancelled") cancellation = { state: "observed", requestedAt, phase, reason: null };
    else cancellation = { state: "requested", requestedAt, phase, reason: null };

    const tokenReading = run.usage ?? null;
    const modelCalls = typeof run.progress?.modelCalls === "number" ? run.progress.modelCalls : null;
    const estimated = typeof tokenReading?.estimated === "number" && Number.isFinite(tokenReading.estimated) ? tokenReading.estimated : null;
    if (tokenReading && tokenReading.unavailable === true) {
      // A run that made no model call (or whose launcher reported nothing) has NO actual reading.
      // `actual` is null — 0 would be a fabricated measurement.
      usage = { state: "estimate-only", actual: null, estimated, modelCalls, reason: tokenReading.reason ?? null };
    } else if (tokenReading && tokenReading.unavailable === false && typeof tokenReading.actual === "number" && Number.isFinite(tokenReading.actual) && tokenReading.actual > 0 && modelCalls !== null && modelCalls > 0) {
      usage = { state: "actual", actual: tokenReading.actual, estimated, modelCalls, reason: null };
    } else {
      usage = {
        state: "not-evaluated",
        actual: null,
        estimated,
        modelCalls,
        reason: unavailable(`usage.actual=${JSON.stringify(tokenReading?.actual ?? null)} with usage.unavailable=${JSON.stringify(tokenReading?.unavailable ?? null)} and progress.modelCalls=${JSON.stringify(modelCalls)} is neither a measured count nor a declared estimate-only run`),
      };
    }
  }

  const listed: GoalDeferredSection[] = [];
  for (const row of options.tasks) {
    for (const section of row.sections) {
      if (section.state !== "deferred") continue;
      listed.push({ taskId: row.taskId, slot: section.slot, occurrence: section.occurrence });
    }
  }
  const count = typeof options.deferredCount === "number" && Number.isFinite(options.deferredCount) ? options.deferredCount : null;
  let deferred: GoalDeferredReading;
  if (count === null) {
    deferred = { state: "not-evaluated", count: null, sections: listed, reason: `${options.deferredCountLabel ?? "maintenance.deferred"} is ${JSON.stringify(options.deferredCount)}, so the deferred list cannot be checked against it` };
  } else if (count === 0 && listed.length === 0) {
    deferred = { state: "none", count: 0, sections: [], reason: null };
  } else if (listed.length === count) {
    deferred = { state: "listed", count, sections: listed, reason: null };
  } else {
    deferred = {
      state: "not-evaluated",
      count,
      sections: listed,
      reason: `maintenance.deferred=${count} but the report's own rows name ${listed.length} deferred section(s) — a count with no matching list is not a reading`,
    };
  }

  return { failure, cancellation, usage, deferred };
}

/** AC-1012: the ONE source that writes the GOAL-920 carrier. Named here (not re-derived by a
 *  reader) so 「who produced this carrier」 has a single definition.
 *  ⚠️ RE-ANCHORED 2026-12-21 when this module was split out of `report-service.ts` (routine finding
 *  `god-package-report-entity-dense-god-file`): `writeGoalCarrier` — the function that actually
 *  writes `.quay/report-goal-920.json` — now lives HERE, so the producer identity must name THIS
 *  file. AC-1012's criterion literal was re-anchored in the same landing; leaving it on
 *  `report-service.ts` would have silently stopped the binding from noticing a carrier-schema
 *  change, which is the exact failure AC-1012 exists to prevent. */
export const GOAL_CARRIER_PRODUCER_REL = "packages/quay/src/report/report-goal-carrier.ts";

/** AC-1012: WHICH source blob wrote this carrier. Same shape as the sibling invariant on
 *  `.quay/throughput-ab.json` (AC-977/AC-982, `plugin/scripts/throughput-ab.ts`): the block is
 *  NEVER omitted, and `producerSha` is READ at each build (⛔ never a constant). Two states, and only
 *  two, on the write side:
 *    bound    ⇒ `producerSha` is a 40-hex blob id read from `<root>/report-goal-carrier.ts`
 *    unbound  ⇒ `producerSha: null` + `reason: "producer-identity-unavailable"`
 *  ⛔ `null` never becomes 40 zeros: an unreadable identity stays unreadable, and the READER
 *  (`readGoalCarrier`) distinguishes it from a legacy carrier that carries no block at all
 *  (`absent` — 硬规则 3b). */
export interface ProducerBinding {
  producerPath: string;
  producerSha: string | null;
  /** `null` when bound; the named token when the identity could not be read. */
  reason: string | null;
  rule: string;
  /** GOAL-920 **AC-1049**: the cadence the WRITER declared, mirrored into the binding so a
   *  producer-stale carrier carries its own bounded re-measure budget. `null` ⇔ the write declared
   *  no cadence (a one-shot run) — ⛔ never a fabricated default (硬规则 4: a value that cannot
   *  fail is not a measurement). A reader of AC-1049 (`goals/AC-1049-*`) reads THIS key, not the
   *  top-level `refreshIntervalMinutes`: the top-level field records the cadence of the run that
   *  wrote the document, while the deadline measures how long the STANDING producer has been
   *  stale. */
  intervalMinutes: number | null;
  /** AC-1049: when a reader FIRST observed this carrier as producer-stale (ISO-8601), `null` ⇔ the
   *  bytes were written by the producer on disk. Written by `stampGoalCarrierProducerStale` — the
   *  ONE writer of this key — and never overwritten once it anchors a usable timestamp, so the
   *  re-measure deadline is `producerStaleSince + 2×intervalMinutes` from the FIRST observation
   *  rather than sliding forward with every round. */
  producerStaleSince: string | null;
}

/** Read the carrier producer's identity from the carrier's own `root`. Never throws: an absent file
 *  or an unusable reading becomes `null` + the named reason, with the block intact
 *  （「读不到」 ≠ 「没有这个块」—— the omission is exactly the legacy shape AC-1012 forbids).
 *
 *  `intervalMinutes` is the cadence the CALLER is about to record as the carrier's own
 *  `refreshIntervalMinutes`, passed through so the binding's AC-1049 budget is the SAME declaration
 *  (one source of truth; ⛔ never a second, defaulted cadence). Omitted ⇒ `null`, the honest
 *  「this write declared no cadence」 — the AC-1049 reading then says so by name instead of
 *  inventing a default. A freshly built binding is `producerStaleSince: null` BY CONSTRUCTION: these
 *  bytes were just read from this root, so the carrier about to be written is bound. */
export function buildGoalCarrierProducerBinding(root: string, intervalMinutes: number | null = null): ProducerBinding {
  let producerSha: string | null = null;
  let reason: string | null = null;
  try {
    // ⛔ NOT `execFileSync("git", ["hash-object", …])`. The report layer is SPAWN-FREE by standing
    // invariant: `plugin/test/quay-report-map-reduce-replay.test.mjs` arm F and
    // `plugin/test/quay-report-claude-map-reduce-replay.test.mjs` arm C assert that these five
    // modules (this one included) import no `node:child_process` and make no process-launch call —
    // `report/` has exactly ONE gated process site, `report-model-call.ts`, and it launches the
    // MODEL, not git.
    // The side suite caught the earlier `execFileSync` here as a task-introduced red, and it was
    // right: a producer identity that only a spawn can read makes the report layer depend on a
    // process it promised not to own. But the identity does not NEED a process — a git blob id is a
    // pure function of the bytes: `sha1("blob <len>" NUL + content)`, bit-for-bit what
    // `git hash-object <file>` prints for an unfiltered path. So it is still READ at each build from
    // the carrier's own root (⛔ never a constant), and the test's ORACLE stays real `git
    // hash-object`: the arms assert strict equality against it, also after the producer's bytes
    // change. A filter-converted checkout (CRLF) would diverge — and on such a host the honest
    // answer is this same named `null`+reason, not a silently different id.
    const bytes = fs.readFileSync(path.join(root, GOAL_CARRIER_PRODUCER_REL));
    producerSha = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
  } catch {
    reason = "producer-identity-unavailable";
  }
  return {
    producerPath: GOAL_CARRIER_PRODUCER_REL,
    producerSha,
    reason,
    rule:
      `producerSha is the git blob id of <root>/` + GOAL_CARRIER_PRODUCER_REL + ` (sha1 of the on-disk bytes, the same id ` +
      "`git hash-object` answers) read at each build; " +
      "it is the blob identity of the source that wrote this carrier, not a constant — a carrier " +
      "whose producer changed since it was written must not read as current",
    // AC-1049: the SAME declaration the carrier records as `refreshIntervalMinutes` (⛔ not a
    // second cadence). Normalized here exactly as `buildGoalCarrier` normalizes the top-level field,
    // so the two keys cannot disagree about what the writer declared.
    intervalMinutes: normalizeIntervalMinutes(intervalMinutes),
    // A build reads the producer at THIS root and writes the bytes in the same breath, so the
    // carrier it produces is bound by construction; the deadline is anchored only by a later
    // observation (`stampGoalCarrierProducerStale`), never invented at write time.
    producerStaleSince: null,
  };
}

/** A declared cadence is usable only as a finite positive number of minutes; anything else reads as
 *  `null` (「this write declared no cadence」), ⛔ never a default (硬规则 4). */
function normalizeIntervalMinutes(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

export interface GoalReportCarrier {
  schema: typeof REPORT_GOAL_CARRIER_SCHEMA;
  goal: typeof REPORT_GOAL_CARRIER_GOAL;
  generatedAt: string;
  /** ⚠️ LEGACY single identity, retained verbatim so every reader that predates the split keeps
   *  working. It is the run the carrier DESCRIBES (`= refreshRunId`). A consumer that needs to know
   *  「which run is this carrier ABOUT」 vs 「which run did `latest` name」 must read the two fields
   *  below, never this one alone (see `readGoalStates`). */
  runId: string;
  /** The run that WROTE this carrier — the run whose report/manifest its `states` block was derived
   *  from. Written unconditionally from here on; a deterministic refresh run is the common case
   *  (task gap-report-latest-carrier-run-identity). */
  refreshRunId: string;
  /** The run the `latest.json` pointer named WHEN THIS CARRIER WAS WRITTEN. The two identities are
   *  DIFFERENT facts: a deterministic refresh run writes a carrier without moving the pointer, so
   *  its own `refreshRunId` is NOT the run `report latest` resolves. Recording both lets a reader
   *  tell 「this carrier is about the refresh run, and it knew latest was run R」 from 「the carrier
   *  and the pointer disagree」. `null` ⇔ no pointer existed at write time (⚠️ not "same run"). */
  latestRunId: string | null;
  reportId: string;
  /** true ⇔ every boolean AC-989 requires is true. The criterion does not read this field — it is
   *  the honest single verdict beside the enumerated readings (硬规则 3). */
  evaluated: boolean;
  /** Named false readings, or null. NEVER a bare 「failed」. */
  reason: string | null;
  /** The CADENCE of the producer that wrote this carrier, in minutes, or `null` when the run was
   *  not scheduled by anything. AC-991 (`goals/AC-991-*`) reads it: a carrier with no usable
   *  interval, or one older than 2× its own declared cadence, is NOT live evidence. The service
   *  records what its caller declares — it never invents a cadence (硬规则 4: a value that cannot
   *  fail is not a measurement; a self-declared default would be exactly that). */
  refreshIntervalMinutes: number | null;
  /** AC-1012: the identity of the source that WROTE this carrier (`report-goal-carrier.ts`). Always
   *  present in documents written from here on — a reader can therefore tell a current carrier from
   *  one written before the writer changed (`producerSha` differs) and from a legacy carrier that
   *  predates the block entirely (`producerBindingState: "absent"`). */
  producerBinding: ProducerBinding;
  maintenance: GoalCarrierMaintenance;
  report: GoalCarrierReport;
  delivery: GoalCarrierDelivery;
  /** GOAL-920 exit condition ③ (AC-1006): failure / cancellation / usage / deferred, each with its
   *  own closed vocabulary and its own `not-evaluated` value. A carrier written before this block
   *  existed is read as `not-evaluated` (see `readGoalCarrier`) — the block's ABSENCE must never
   *  render as 「all four are fine」. It is deliberately NOT a required key of
   *  `isGoalCarrierDocument`: a legacy carrier that is otherwise intact stays readable, and the
   *  missing block is stated by the four-state reading instead of by condemning the document. */
  states: GoalCarrierStates;
}

export interface GoalCarrierOptions {
  root: string;
  snapshot: FrozenSnapshot;
  report: ReportDocument;
  coverage: ReportCoverage;
  verification: CitationVerification;
  /** How many items were handed to verification — the independent denominator for `citationsChecked`. */
  verifiedItems: number;
  /** The caller's declared cadence (see `GoalReportCarrier.refreshIntervalMinutes`). Omitted ⇒ null. */
  refreshIntervalMinutes?: number | null;
  now?: () => Date;
}

function sameIdList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const left = [...a].sort();
  const right = [...b].sort();
  return left.every((id, index) => id === right[index]);
}

/** Read ONE namespace field as text; an absent/non-string value becomes `""`, which the caller then
 *  NAMES as a missing reading. ⛔ Never a `current` default — that would make the carrier's
 *  「one complete namespace」 claim unfalsifiable (硬规则 4: a value that cannot fail is not a
 *  measurement). */
function namespaceText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Project a succeeded run's own readings onto the AC-989 carrier. Pure w.r.t. the clock (`now` is
 *  injected); it re-reads the frozen snapshot, the report and the `latest` pointer from disk because
 *  the values it publishes are claims about what is CARRIED, not about what was in memory. */
export function buildGoalCarrier(options: GoalCarrierOptions): GoalReportCarrier {
  const now = options.now ?? (() => new Date());
  const { root, snapshot, report, coverage, verification } = options;

  const snapshotRead = readFrozenSnapshot(root, snapshot.snapshotId);
  const snapshotVerified = snapshotRead.state === "ok" && snapshotRead.snapshot?.snapshotId === snapshot.snapshotId;

  const frozenIds = snapshot.tasks.map((t) => t.taskId);
  const reportIds = report.tasks.map((t) => t.taskId);
  const sameTaskSet = sameIdList(frozenIds, reportIds);

  const allTasks =
    snapshot.complete &&
    snapshotVerified &&
    sameTaskSet &&
    coverage.tasks === snapshot.tasks.length &&
    snapshot.taskCount === report.snapshot.taskCount;

  // An INDEPENDENT recount: the report's task rows carry their own per-section cache state, so a
  // coverage block that stopped counting misses is caught here rather than trusted.
  let rowSections = 0;
  let rowDirty = 0;
  for (const row of report.tasks) {
    for (const section of row.sections) {
      rowSections += 1;
      if (section.state === "miss") rowDirty += 1;
    }
  }
  const classified = coverage.hit + coverage.miss + coverage.deferred + coverage.tombstoned + coverage.dangling;
  const incrementalDirtySections =
    coverage.sections > 0 &&
    rowSections === coverage.sections &&
    rowDirty === coverage.miss &&
    classified === coverage.sections;

  const fullHistory =
    snapshotVerified &&
    snapshot.complete &&
    snapshot.taskCount > 0 &&
    sameTaskSet &&
    report.snapshotId === snapshot.snapshotId &&
    report.frozenAt === snapshot.frozenAt &&
    report.snapshot.taskCount === snapshot.taskCount;

  const citationsValidated =
    verification.evaluated &&
    verification.checked > 0 &&
    verification.checked === options.verifiedItems &&
    verification.invalid.length === 0;

  const reportRead = readReport(root, report.runId);
  const latest = readLatest(root);
  const reportReadable = reportRead.state === "ok" && reportRead.report?.reportId === report.reportId;
  const latestPointer = latest.pointer?.reportId === report.reportId && latest.pointer?.runId === report.runId;
  const declared = (surface: (typeof DELIVERY_SURFACE_NAMES)[number]): boolean => {
    const entry = REPORT_DELIVERY_SURFACES[surface];
    return Boolean(entry) && typeof entry.module === "string" && entry.module !== "" && entry.readers.includes("showReport");
  };
  const delivery: GoalCarrierDelivery = {
    // ── TWO INDEPENDENT READINGS, DELIBERATELY NOT FOLDED INTO ONE (AC-1004 decoupling) ────────
    // `delivery.{cli,mcp,webUi}` answers AC-989's question: do the three surfaces read the SAME
    // report carrier (by runId, through the shared readers)? That is true for ANY readable report —
    // including a deterministic refresh run, whose carrier must stay `evaluated:true` so the
    // standing `report-refresh-routine` keeps reporting a live carrier.
    // `delivery.latestPointer` answers a DIFFERENT question: does this report hold the FORMAL
    // pointer? Since the promotion gate (AC-1004) a deterministic run writes its report WITHOUT
    // moving `latest`, so this reading is genuinely `false` on such a run — folding it back into the
    // three surfaces would make the refresh chain read `failed` forever. Neither reading is loosened:
    // `reportReadable` still fails on a missing/hash-mismatched report.
    cli: declared("cli") && reportReadable,
    mcp: declared("mcp") && reportReadable,
    webUi: declared("webUi") && reportReadable,
    carrier: reportReadable ? `${REPORT_LAYOUT.runsDir.split(path.sep).join("/")}/${report.runId}/report.json` : "",
    readPath: "report-readings.showReport",
    reportReadable,
    latestPointer,
    surfaces: REPORT_DELIVERY_SURFACES,
  };

  const maintenance: GoalCarrierMaintenance = {
    allTasks,
    tasksScanned: coverage.tasks,
    tasksMalformed: snapshot.malformed.length,
    tasksWithoutShape: coverage.tasksWithoutShape,
    incrementalDirtySections,
    sections: coverage.sections,
    miss: coverage.miss,
    hit: coverage.hit,
    deferred: coverage.deferred,
    tombstoned: coverage.tombstoned,
    dangling: coverage.dangling,
    semanticCoverage: coverage.semanticCoverage,
  };

  const reportBlock: GoalCarrierReport = {
    fullHistory,
    snapshotHash: snapshot.snapshotId,
    snapshotRead: snapshotRead.state,
    frozenAt: snapshot.frozenAt,
    citationsValidated,
    citationsEvaluated: verification.evaluated,
    citationsChecked: verification.checked,
    citationsInvalid: verification.invalid.length,
    reportSchema: report.schema,
    contract: {
      canonicalizationVersion: report.contract.canonicalizationVersion,
      extractionContract: report.contract.extractionContract,
      promptSchema: report.contract.promptSchema,
    },
    // AC-1007: FIELD-BY-FIELD from the referenced report document's OWN namespace. ⛔ Not `current`
    // constants and not defaults — a projection that silently substituted today's versions would
    // make 「this carrier declares its single namespace」 unfalsifiable (硬规则 4). An absent key is
    // projected as the empty string and NAMED as a failed reading below, never filled in.
    namespace: {
      servedModel: namespaceText(report.namespace?.servedModel),
      promptSchema: namespaceText(report.namespace?.promptSchema),
      extractionContract: namespaceText(report.namespace?.extractionContract),
      canonicalizationVersion: namespaceText(report.namespace?.canonicalizationVersion),
    },
  };
  const namespaceMissing = (Object.keys(reportBlock.namespace) as Array<keyof GoalCarrierReport["namespace"]>)
    .filter((key) => reportBlock.namespace[key] === "");
  // The three contract fields are the SAME SOURCE read twice (report.namespace vs report.contract):
  // a disagreement here means the report itself was written under a mixed namespace and must not
  // read as evaluated.
  const namespaceContractMismatch = (["promptSchema", "extractionContract", "canonicalizationVersion"] as const)
    .filter((key) => reportBlock.namespace[key] !== reportBlock.contract[key]);

  const failures: string[] = [];
  if (!allTasks) failures.push(`allTasks=false (scanned ${coverage.tasks}/${snapshot.taskCount} task(s), malformed ${snapshot.malformed.length}, sameTaskSet ${sameTaskSet})`);
  if (!incrementalDirtySections) failures.push(`incrementalDirtySections=false (sections ${coverage.sections}, classified ${classified}, rowSections ${rowSections}, dirty ${rowDirty}/${coverage.miss})`);
  if (!fullHistory) failures.push(`fullHistory=false (frozen tasks ${snapshot.taskCount}, complete ${snapshot.complete}, snapshot ${snapshotRead.state})`);
  if (!reportBlock.snapshotHash) failures.push("snapshotHash is empty");
  if (namespaceMissing.length > 0) failures.push(`report.namespace.${namespaceMissing.join("/")} missing/empty (projected from report.json, not filled in)`);
  if (namespaceContractMismatch.length > 0) failures.push(`report.namespace disagrees with report.contract on ${namespaceContractMismatch.map((k) => `${k} (${JSON.stringify(reportBlock.namespace[k])} != ${JSON.stringify(reportBlock.contract[k])})`).join(", ")}`);
  if (!citationsValidated) failures.push(`citationsValidated=false (evaluated ${verification.evaluated}, checked ${verification.checked}/${options.verifiedItems}, invalid ${verification.invalid.length})`);
  for (const surface of DELIVERY_SURFACE_NAMES) {
    if (!delivery[surface]) failures.push(`delivery.${surface}=false (reportReadable ${reportReadable}, declared ${declared(surface)}) — the surface cannot resolve this run's report carrier`);
  }

  // ── THE FOUR RUN STATES, READ BACK FROM THE TERMINAL MANIFEST ────────────────────────────────
  // `readRun` (not the in-memory `run`) is the source: the carrier's claim is about what is CARRIED,
  // and the criterion cross-reads `phase`/`cancelRequestedAt`/`usage` from that same file. When the
  // manifest cannot be read, every entry reads `not-evaluated` with the reason — never `none`.
  const runRead = readRun(root, report.runId);
  const states = buildGoalCarrierStates({
    runId: report.runId,
    run: runRead.state === "ok" ? runRead.run : null,
    runState: runRead.state,
    runReason: runRead.reason,
    tasks: report.tasks,
    deferredCount: maintenance.deferred,
  });
  // A state that could not be read is a FAILED READING of this carrier, exactly like a false
  // boolean above: without this, 「四态缺席」 and 「四态合格」 would be the same document (硬规则 3b).
  for (const key of Object.keys(GOAL_STATE_VOCABULARY) as Array<keyof GoalCarrierStates>) {
    const entry = states[key];
    if (entry.state === "not-evaluated") failures.push(`states.${key}=not-evaluated (${entry.reason ?? "no reason recorded"})`);
  }

  // AC-991 / AC-1049: ONE normalized declaration feeds BOTH the top-level cadence and the binding's
  // re-measure budget, so the two keys cannot disagree about what this write declared.
  const declaredIntervalMinutes = normalizeIntervalMinutes(options.refreshIntervalMinutes);

  return {
    schema: REPORT_GOAL_CARRIER_SCHEMA,
    goal: REPORT_GOAL_CARRIER_GOAL,
    generatedAt: now().toISOString(),
    runId: report.runId,
    // The two identities (task gap-report-latest-carrier-run-identity). `latest` was read back from
    // disk AFTER the promotion verdict was applied, so `latestRunId` is the pointer that will be
    // observed by a consumer — on a deterministic refresh run this is a DIFFERENT run from
    // `refreshRunId`, and saying so is the whole point. `null` ⇔ no pointer (no run has ever moved
    // it) — never coerced to this run's id, which would re-create the identity confusion this field
    // exists to end.
    refreshRunId: report.runId,
    latestRunId: latest.pointer?.runId ?? null,
    reportId: report.reportId,
    evaluated: failures.length === 0,
    reason: failures.length === 0 ? null : `not evaluated: ${failures.join("; ")}`,
    // Recorded as DECLARED, never normalized: a non-positive/number-less declaration is a bad
    // declaration and stays visible as `null` (AC-991 then refuses it as a cadence).
    refreshIntervalMinutes: declaredIntervalMinutes,
    // AC-1012: read (not declared, not constant) from the producer in THIS carrier's root — the
    // block is written unconditionally, so its absence always means 「an older writer」.
    // AC-1049: the SAME declaration mirrored into the binding, so a producer-stale carrier carries
    // the cadence its bounded re-measure deadline is measured against.
    producerBinding: buildGoalCarrierProducerBinding(root, declaredIntervalMinutes),
    maintenance,
    report: reportBlock,
    delivery,
    states,
  };
}

/** Install the carrier atomically. ONE writer: the report service's write phase — and SINCE AC-1009
 *  only for a run that resumed an interrupted one (see the install gate in `executeReportRun`). This
 *  function itself is gate-free on purpose: it is the primitive, and callers that are not an
 *  execution (tests, a projection drill) must be able to install a carrier without pretending to be
 *  a recovered run. */
export function writeGoalCarrier(root: string, carrier: GoalReportCarrier): { path: string; written: boolean } {
  if (carrier.schema !== REPORT_GOAL_CARRIER_SCHEMA || carrier.goal !== REPORT_GOAL_CARRIER_GOAL) {
    throw new Error(`report goal carrier: refusing to write a ${String(carrier.schema)} document for goal ${String(carrier.goal)}`);
  }
  const file = path.join(root, REPORT_LAYOUT.goalCarrierFile);
  writeJsonAtomic(file, carrier);
  return { path: file, written: true };
}

export function isGoalCarrierDocument(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    rec.schema === REPORT_GOAL_CARRIER_SCHEMA &&
    rec.goal === REPORT_GOAL_CARRIER_GOAL &&
    Boolean(rec.maintenance) && typeof rec.maintenance === "object" &&
    Boolean(rec.report) && typeof rec.report === "object" &&
    Boolean(rec.delivery) && typeof rec.delivery === "object"
  );
}

/** What one `stampGoalCarrierProducerStale` call did. `written:false` is a real value, not a silent
 *  no-op: the caller records it (硬规则 3b — a refusal must not look like a settled anchor). */
export interface ProducerStaleStamp {
  /** true ⇔ this call changed the bytes on disk. */
  written: boolean;
  /** The anchored first-observation timestamp (ISO) — `null` when nothing is anchored. */
  producerStaleSince: string | null;
  /** The cadence the binding declares after this call — `null` when nothing usable is recorded. */
  intervalMinutes: number | null;
  /** A named reason when the stamp was refused/skipped; `null` when it was written or already
   *  settled. */
  reason: string | null;
}

/** AC-1049: anchor a BOUNDED re-measure deadline in the EXISTING carrier — the ONE writer of
 *  `producerBinding.producerStaleSince` / `.intervalMinutes`.
 *
 *  WHY this exists: the standing producer (`report-refresh-routine.ts`) already RE-MEASURES a
 *  producer-stale carrier (the `producerForces` state change), but before this function it only said
 *  so in that round's ephemeral Fact — the carrier the criterion reads never carried the deadline, so
 *  a producer edit parked AC-1049 in `UNMET (no usable intervalMinutes / no producerStaleSince)`
 *  with no due date until some later successful run happened to rewrite the carrier.
 *
 *  CONTRACT:
 *    • FIRST OBSERVATION WINS. A usable existing `producerStaleSince` is never moved; a later round
 *      that observes the same staleness only fills a missing `intervalMinutes`. The deadline is
 *      `producerStaleSince + 2×intervalMinutes` from the FIRST sighting, so it cannot be made to
 *      slide forward by re-running the routine.
 *    • ONLY the BOUND-BUT-MISMATCHED arm. An `absent`/legacy or `unbound` carrier is AC-1049's own
 *      not-evaluated arm; pasting half a binding onto it would disguise 「legacy」 as 「a dated
 *      mismatch」 (硬规则 3b). The caller must have compared the binding's sha to the on-disk
 *      producer BEFORE calling; this function cannot know the on-disk identity and therefore does not
 *      claim to.
 *    • The carrier must still be a carrier document (`isGoalCarrierDocument`), and only the two
 *      deadline keys are touched — ⛔ never `generatedAt`, `runId`, or any reading. Writing through
 *      `writeJsonAtomic` is the same atomic replace the service uses (no hand-rolled JSON here, no
 *      second carrier writer).
 *  Never throws: an absent/unparseable carrier is a named refusal, because a failure to stamp must be
 *  a value the round can report, not an exception that aborts the re-measure it was trying to date. */
export function stampGoalCarrierProducerStale(
  root: string,
  options: { now?: () => Date; intervalMinutes?: number | null } = {},
): ProducerStaleStamp {
  const file = path.join(root, REPORT_LAYOUT.goalCarrierFile);
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    return { written: false, producerStaleSince: null, intervalMinutes: null, reason: `no readable carrier at ${REPORT_LAYOUT.goalCarrierFile} — ${(e as Error).message}` };
  }
  if (!isGoalCarrierDocument(parsed)) {
    return { written: false, producerStaleSince: null, intervalMinutes: null, reason: `${REPORT_LAYOUT.goalCarrierFile} is not a ${REPORT_GOAL_CARRIER_SCHEMA} document for ${REPORT_GOAL_CARRIER_GOAL} — refusing to patch an unknown shape` };
  }
  const carrier = parsed as Record<string, unknown>;
  const binding = carrier.producerBinding;
  if (!binding || typeof binding !== "object" || Array.isArray(binding)) {
    return { written: false, producerStaleSince: null, intervalMinutes: null, reason: `${REPORT_LAYOUT.goalCarrierFile} carries no producerBinding — an absent/legacy binding is AC-1049's not-evaluated arm, not a deadline to anchor` };
  }
  const rec = binding as Record<string, unknown>;
  if (!(typeof rec.producerSha === "string" && /^[0-9a-f]{40}$/.test(rec.producerSha))) {
    return { written: false, producerStaleSince: null, intervalMinutes: null, reason: `${REPORT_LAYOUT.goalCarrierFile} producerBinding is unbound — only the bound-but-mismatched arm gets a deadline (⛔ no half binding pasted onto a legacy carrier)` };
  }
  const now = options.now ?? (() => new Date());
  const existingAnchor =
    typeof rec.producerStaleSince === "string" && Number.isFinite(Date.parse(rec.producerStaleSince))
      ? rec.producerStaleSince
      : null;
  const anchored = existingAnchor ?? now().toISOString();
  const storedInterval = normalizeIntervalMinutes(rec.intervalMinutes);
  const intervalMinutes = storedInterval ?? normalizeIntervalMinutes(options.intervalMinutes);
  const anchorNeedsWrite = anchored !== rec.producerStaleSince;
  // A stored key that is present but unusable (e.g. a string, 0, a negative) IS rewritten when a
  // usable declaration is available — otherwise the criterion would keep reading a value nobody meant.
  const intervalNeedsWrite = intervalMinutes !== null && storedInterval !== intervalMinutes;
  if (!anchorNeedsWrite && !intervalNeedsWrite) {
    return { written: false, producerStaleSince: anchored, intervalMinutes, reason: null };
  }
  writeJsonAtomic(file, { ...carrier, producerBinding: { ...rec, intervalMinutes, producerStaleSince: anchored } });
  return { written: true, producerStaleSince: anchored, intervalMinutes, reason: null };
}

export type GoalCarrierReadState = "ok" | "absent" | "unreadable";

/** AC-1012: the producer-binding reading. THREE values, ⛔ never a boolean (硬规则 3b):
 *    bound    ⇒ the carrier names a 40-hex producer blob
 *    unbound  ⇒ the carrier HAS the block but its `producerSha` is not a readable blob id
 *    absent   ⇒ the carrier carries no block at all (written before AC-1012, or no carrier)
 * 「block absent」 and 「identity unreadable」 are different facts about different writers, and
 * neither is 「current」: only `bound` + a sha equal to the on-disk producer is. */
export type ProducerBindingState = "bound" | "unbound" | "absent";

/** AC-1049: the two deadline keys, read AS STORED and never inferred. A legacy carrier whose block
 *  predates them (or a `not-evaluated` one) reads `null` for both — ⛔ never a fabricated interval
 *  or a synthetic anchor (硬规则 3b: 「no deadline recorded」 must not look like 「a deadline」). */
interface ProducerBindingReading {
  producerSha: string | null;
  producerBindingState: ProducerBindingState;
  producerBindingReason: string | null;
  /** AC-1049: the cadence declared in the binding, or `null` when absent/unusable. */
  producerIntervalMinutes: number | null;
  /** AC-1049: the anchored first-observation timestamp (ISO), or `null`. */
  producerStaleSince: string | null;
}

/** A carrier that is absent / unreadable / not a carrier document has no producer block to read:
 *  `absent` with the file-level reason (⛔ never silently 「bound」). */
function absentProducerBinding(reason: string): ProducerBindingReading {
  return {
    producerSha: null,
    producerBindingState: "absent",
    producerBindingReason: reason,
    producerIntervalMinutes: null,
    producerStaleSince: null,
  };
}

/** Read a carrier's `producerBinding` block without trusting it blindly: a missing block is
 *  `absent` (legacy writer), a block whose `producerSha` is not 40-hex is `unbound`, and only a
 *  40-hex sha is `bound`. Every non-`bound` state carries a NAMED reason — a reader must be able to
 *  say WHY the identity is unusable without re-parsing the document. */
function readProducerBinding(
  value: unknown,
  where: string,
): ProducerBindingReading {
  if (value === undefined || value === null) {
    return absentProducerBinding(
      `${where} carries no producerBinding — a carrier written by an older ${GOAL_CARRIER_PRODUCER_REL} is indistinguishable from a current one`,
    );
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    return {
      producerSha: null,
      producerBindingState: "unbound",
      producerBindingReason: `${where} has producerBinding=${JSON.stringify(value)}, which is not an object`,
      producerIntervalMinutes: null,
      producerStaleSince: null,
    };
  }
  const rec = value as Record<string, unknown>;
  const producerIntervalMinutes = normalizeIntervalMinutes(rec.intervalMinutes);
  const producerStaleSince =
    typeof rec.producerStaleSince === "string" && Number.isFinite(Date.parse(rec.producerStaleSince))
      ? rec.producerStaleSince
      : null;
  if (typeof rec.producerSha === "string" && /^[0-9a-f]{40}$/.test(rec.producerSha)) {
    return { producerSha: rec.producerSha, producerBindingState: "bound", producerBindingReason: null, producerIntervalMinutes, producerStaleSince };
  }
  const named = typeof rec.reason === "string" && rec.reason.trim() !== "" ? rec.reason : null;
  return {
    producerSha: null,
    producerBindingState: "unbound",
    producerBindingReason:
      named ?? `${where} has producerBinding.producerSha=${JSON.stringify(rec.producerSha ?? null)} — the producer identity is unreadable`,
    producerIntervalMinutes,
    producerStaleSince,
  };
}

/** The carrier read, WITH its four-state block. `states` is never null: a carrier that is absent,
 *  unreadable, or written before the block existed reads as four `not-evaluated` entries with the
 *  reason — ⛔ never as four `none`s (「块缺席」 and 「四态皆正常」 must not be the same value). */
export interface GoalCarrierRead {
  state: GoalCarrierReadState;
  carrier: GoalReportCarrier | null;
  reason: string | null;
  states: GoalCarrierStates;
  /** AC-1012: the carrier's own `producerBinding.producerSha` when it is a readable blob id. */
  producerSha: string | null;
  producerBindingState: ProducerBindingState;
  /** Why the binding is absent/unbound (null ⇔ bound). */
  producerBindingReason: string | null;
  /** AC-1049: the binding's declared re-measure cadence (minutes), or `null`. */
  producerIntervalMinutes: number | null;
  /** AC-1049: the anchored first-observation stale timestamp (ISO), or `null`. */
  producerStaleSince: string | null;
}

/** Read a carrier's `states` block WITHOUT trusting it blindly: a malformed/missing block reads as
 *  four `not-evaluated`. A well-formed block is returned AS STORED (so a reader and the file agree
 *  byte-for-byte — the three delivery surfaces deep-equal this object against the carrier's own). */
function readStatesBlock(value: unknown, where: string): GoalCarrierStates {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return notEvaluatedGoalStates(`${where} carries no states block — failed / cancelled / not-evaluated usage / deferred sections cannot be read from it`);
  }
  const rec = value as Record<string, unknown>;
  for (const [key, vocabulary] of Object.entries(GOAL_STATE_VOCABULARY)) {
    const entry = rec[key];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return notEvaluatedGoalStates(`${where} has no states.${key}`);
    }
    const state = (entry as Record<string, unknown>).state;
    if (typeof state !== "string" || !vocabulary.includes(state)) {
      return notEvaluatedGoalStates(`${where} has states.${key}.state=${JSON.stringify(state ?? null)}, which is not one of ${vocabulary.join("|")}`);
    }
    if (state === "not-evaluated") {
      const reason = (entry as Record<string, unknown>).reason;
      if (typeof reason !== "string" || reason.trim() === "") {
        return notEvaluatedGoalStates(`${where} has states.${key}=not-evaluated with no reason`);
      }
    }
  }
  return value as GoalCarrierStates;
}

/** Read the carrier. Three states, never conflated (硬规则 3b): a malformed document is
 *  `unreadable`, NOT `absent` — 「no carrier yet」 and 「a carrier nothing can parse」 are different
 *  facts, and only the first one is the honest not-evaluated state. */
export function readGoalCarrier(root: string): GoalCarrierRead {
  const file = path.join(root, REPORT_LAYOUT.goalCarrierFile);
  if (!fs.existsSync(file)) {
    const reason = `no report goal carrier at ${REPORT_LAYOUT.goalCarrierFile}`;
    return { state: "absent", carrier: null, reason, states: notEvaluatedGoalStates(reason), ...absentProducerBinding(reason) };
  }
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    const reason = `unreadable: ${(e as Error).message}`;
    return { state: "unreadable", carrier: null, reason, states: notEvaluatedGoalStates(reason), ...absentProducerBinding(reason) };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    const reason = `unparseable JSON: ${(e as Error).message}`;
    return { state: "unreadable", carrier: null, reason, states: notEvaluatedGoalStates(reason), ...absentProducerBinding(reason) };
  }
  if (!isGoalCarrierDocument(parsed)) {
    const reason = `not a ${REPORT_GOAL_CARRIER_SCHEMA} document for ${REPORT_GOAL_CARRIER_GOAL}`;
    return { state: "unreadable", carrier: null, reason, states: notEvaluatedGoalStates(reason), ...absentProducerBinding(reason) };
  }
  const carrier = parsed as GoalReportCarrier;
  return {
    state: "ok",
    carrier,
    reason: null,
    states: readStatesBlock(carrier.states, REPORT_LAYOUT.goalCarrierFile),
    ...readProducerBinding(carrier.producerBinding, REPORT_LAYOUT.goalCarrierFile),
  };
}

/**
 * The four states of ONE run, derived from THAT RUN's own persisted artifacts — the direct
 * measurement, used when the carrier does not describe the run a consumer asked about. The deferred
 * count is the run's OWN report coverage (the same independent cross-check `buildGoalCarrier` does
 * against `maintenance.deferred`), so a count with no matching list still reads not-evaluated.
 *
 * `reportDoc` lets a caller hand over a report it has ALREADY read (a 37 MB document — re-parsing it
 * per reader would be a silent cost, and `report latest` reads it anyway).
 */
function goalStatesForRun(
  root: string,
  runId: string,
  reportDoc?: ReportDocument | null,
): { states: GoalCarrierStates; resolved: boolean } {
  const runRead = readRun(root, runId);
  // ⛔ A handed-over document is used ONLY when it is the requested run's: a caller's report for a
  // different run would otherwise silently answer a question nobody asked.
  let report = reportDoc && reportDoc.runId === runId ? reportDoc : null;
  if (!report) {
    const reportRead = readReport(root, runId);
    report = reportRead.state === "ok" ? reportRead.report : null;
  }
  const states = buildGoalCarrierStates({
    runId,
    run: runRead.state === "ok" ? runRead.run : null,
    runState: runRead.state,
    runReason: runRead.reason,
    // An unreadable report contributes NO rows and NO count: `deferred` then reads not-evaluated
    // with its own reason while failure/cancellation/usage stay real readings of the manifest.
    tasks: report?.tasks ?? [],
    deferredCount: report ? (report.coverage?.deferred ?? null) : null,
    deferredCountLabel: `run ${runId}'s own report.coverage.deferred`,
  });
  // 「did ANY artifact for this run answer」 — the reading is resolved when either carrier exists;
  // ⛔ NOT inferred from a state VALUE (a run that is `running` legitimately has failure=not-evaluated
  // while its cancellation IS a real reading).
  return { states, resolved: runRead.state === "ok" || report !== null };
}

/**
 * The four states a delivery surface publishes for ONE report run.
 *
 * THE RULE (task gap-report-latest-carrier-run-identity): the carrier's own `states` block answers
 * ONLY for the run the carrier DESCRIBES. Asking about any other run used to collapse into one
 * generic 「not-evaluated」 — which is the same shape as 「nothing was evaluated」 and hid the real
 * fact that the carrier and the `latest` pointer name DIFFERENT runs. Three outcomes now, and each
 * one is named:
 *
 *   carrier describes the run      ⇒ its own block, verbatim (the carrier is authoritative for it)
 *   the carrier names it as latest ⇒ derive that run's states from ITS OWN manifest + report
 *                                    (`goalStatesForRun`) — a real reading, not a fallback guess
 *   neither                        ⇒ `run-identity-mismatch`, naming both ids the carrier holds
 *
 * A LEGACY carrier (written before `latestRunId` existed) has no second identity to compare, so it
 * takes the derivation path: the run the caller asked about still has its own manifest/report on
 * disk, and reading them is strictly better than publishing 「not evaluated」 over a fact that is
 * right there. That path degrades to `run-identity-mismatch` naturally when those artifacts are
 * absent — `goalStatesForRun` then names the run and the missing carrier it is not described by.
 */
export function readGoalStates(root: string, docRunId: string, reportDoc?: ReportDocument | null): GoalCarrierStates {
  const read = readGoalCarrier(root);
  if (read.state !== "ok" || !read.carrier) return read.states;
  const carrier = read.carrier;
  const describes = typeof carrier.runId === "string" ? carrier.runId : "";
  if (describes === docRunId) return read.states;
  const latestRunId = typeof carrier.latestRunId === "string" ? carrier.latestRunId : null;
  if (latestRunId !== null) {
    if (latestRunId === docRunId) return goalStatesForRun(root, docRunId, reportDoc).states;
    return notEvaluatedGoalStates(
      `run-identity-mismatch: the carrier at ${REPORT_LAYOUT.goalCarrierFile} describes run ${describes || "(none)"} ` +
        `and records latestRunId=${latestRunId}, so it says nothing about ${docRunId || "(no run)"}`,
    );
  }
  // Legacy carrier: no `latestRunId` to check against. Derive the requested run from its own
  // artifacts; if they are absent too, name BOTH facts so the reader can tell a stale carrier from
  // a missing run.
  const derived = goalStatesForRun(root, docRunId, reportDoc);
  if (derived.resolved) return derived.states;
  return notEvaluatedGoalStates(
    `run-identity-mismatch: the legacy carrier at ${REPORT_LAYOUT.goalCarrierFile} describes run ${describes || "(none)"} ` +
      `and records no latestRunId, and run ${docRunId || "(no run)"} has no readable manifest/report of its own ` +
      `(${derived.states.failure.reason ?? "no reason recorded"})`,
  );
}
