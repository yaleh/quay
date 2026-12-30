// domain-history/snapshot.ts — the AUTHORITY-AWARE, content-addressed CORPUS SNAPSHOT of one
// domain-history analysis (GOAL-932 / AC-1102; task gap-domain-history-authority-aware-snapshot).
//
// ── WHAT A SNAPSHOT IS (and why it is a separate FACT from the live store) ──────────────────────
// A domain-history analysis must be re-derivable: 「这一份报告，说的究竟是哪些输入？」. The live
// store cannot answer that — it moves while the analysis runs (`status` on the merge-target ref,
// bodies in a working tree, worker check-offs landing between two reads). So this module freezes ONE
// reading of the CORPUS — the selected ids, every field's value AND the carrier that value was read
// from, every canonical section instance with its raw source span — into a content-addressed
// manifest + row set. Everything downstream (plan, extraction, synthesis, publication) reads the
// frozen document, never the store.
//
// ── THE FOUR THINGS THE CONTRACT'S HEADER LEAVES TO THIS MODULE ────────────────────────────────
//  1. SPLIT AUTHORITY, PER FIELD. The native store's read face serves `status` from the merge-target
//     ref and `title`/`labels`/`goal_ac`/`depends_on`/`body` from the working tree
//     (`packages/quay-native/src/store.ts`, the 2026-12-15 ruling). `readFrom`/`readFromRef` describe
//     ONE FIELD, so a row carrying `readFrom: "merge-target:develop"` is NOT a develop-consistent
//     row. Every field therefore freezes its own `authority` + `carrier` + `state` + `hash`, and
//     `refVsWorktree` states whether the two carriers AGREED for that field (the contract's
//     three-valued `agree|disagree|not-evaluated`, so 缺值 is never 「不一致」).
//     `authorityMode: "split"` is that per-field reading; `authorityMode: "ref"` is the explicit
//     consistent-ref mode (everything from the ref), and it REFUSES to run when no readable ref
//     exists rather than silently degrading to the working tree.
//  2. NO HIDDEN CORPUS CUT. `all-tasks` has no date window, no first-N slice, no section-length
//     floor: every task the Provider hands back is selected, every `##` block is frozen — including
//     sub-floor sections (the extraction contract's `deferred` flag is a DECISION about extraction,
//     not permission to drop the source), repeated headings (distinct `occurrence` identities) and
//     headings no shape registers (`unmappedHeadings` + a span, never dropped).
//  3. RAW SPANS, NOT CANONICALIZED STAND-INS. Each section carries offsets into the FROZEN body plus
//     `rawHash` (sha256 of the authored slice) and an `excerpt` with its own `excerptHash`. The
//     canonical content is kept BESIDE those (as `canonicalContent`/`contentHash`, which is what the
//     extraction cache keys on) — it is never presented as the raw citation: a CRLF body, a `中文`
//     body and a re-indented body must produce the same `contentHash` and DIFFERENT `rawHash`.
//  4. THE PLAN IS BOUND, NOT RE-DERIVED. `bindPlanToSnapshot` attaches the zero-model plan
//     fingerprint (`semantic/report-plan.ts`) to the SAME manifest, and `resolveExecution` re-reads
//     the store and either executes EXACTLY the frozen rows or refuses with a named
//     `source-changed`/must-replan verdict. ⛔ It never refreezes in place, expands or trims the
//     corpus while executing.
//
// ── WHAT IS *NOT* PART OF THE CONTENT ADDRESS (硬规则 4 推论) ──────────────────────────────────
// The clocks (`frozenAt`, `observedThrough`), the display window and the plan binding are metadata:
// they are carried so a reader can SEE them, and excluded from `computeManifestHash` /
// `computeSnapshotId` so that re-reading an UNCHANGED store at a later instant is the SAME input.
// A hash that moved with the wall clock would make 「输入变了」 and 「又读了一次」 indistinguishable.
//
// ── DEPENDENCY DIRECTION ───────────────────────────────────────────────────────────────────────
// This module is the domain COLLECTOR (a sibling of `contract.ts`, and the first of the cohort's
// collectors). It imports: the contract (types + validators), the narrow registry (source-family
// advertisement), the section scanner (the ONE heading parser), the plan builder, and the report
// layer's carrier reader (`report/report-snapshot.ts` — the ONE place that may read git + the
// working tree with the ONE frontmatter parser). ⛔ It imports no report service, no model host, no
// `plugin/**`, and it does NOT register itself in the shipping fact-source registry: the capability
// document must keep saying that the RUN/PUBLISH path has no generator until the Q3/Q4 cohort
// registers one. 「这一族采集器已随本模块落地」 is a fact of THIS artifact, not an advertisement the
// capability probe is allowed to retract on its own.

import fs from "node:fs";
import path from "node:path";
import {
  COMPARISON_STATES,
  DOMAIN_HISTORY_CONTRACT_VERSION,
  DOMAIN_HISTORY_PRODUCER_VERSION,
  canonicalJson,
  locatorRefProblem,
  validateCorpusSelection,
  validateSourceCoverage,
  validateTaskSemanticsItem,
  type ComparisonState,
  type CorpusSelection,
  type DomainField,
  type DomainTaskSection,
  type DomainTaskSemantics,
  type EvidenceRef,
  type EvidenceSpan,
  type FieldAuthority,
  type SectionState,
  type SelectionMode,
  type SourceCoverage,
  type SourceKind,
  type SourceState,
  type SubjectRef,
  type TemporalReading,
  type ValidationIssue,
} from "./contract.ts";
import { describeFactSources, shippingFactSourceRegistry } from "./registry.ts";
import {
  canonicalizeSectionContent,
  contractForShape,
  scanTaskSections,
  sectionBlocks,
  sectionSourceHash,
  type CanonicalSlot,
  type ShapeState,
  type SourceSpan,
} from "../section-contract.ts";
import {
  buildReportPlanDocument,
  reportPlanFingerprint,
  type ReportPlanDocument,
} from "../report-plan.ts";
import { stableStringify, workspaceScopeFor, type TaskLike } from "../semantic-fingerprint.ts";
import { sha256Hex } from "../../kernel/sha256.ts";
// The carrier SHAPE is a semantic-layer leaf (`semantic/carrier-types.ts`), NOT `report/`: the
// report layer imports THIS slice (report → semantic/domain-history), so a type edge back into
// `report/` closes a directory cycle (guard: `packages/quay/test/directory-cycle.test.mjs`).
import type { AuthorityCarrier, CarrierTaskFields } from "../carrier-types.ts";
// The FIVE fact families (AC-1105). The snapshot carries the frozen bundle and folds its content
// address into the manifest hash — ⛔ the collectors are NOT imported here: `facts.ts` imports
// nothing from this module, so the two artifacts stay one-directional (a cycle would let the freeze
// depend on a re-read of the live carriers it is supposed to freeze).
import { factCoverageRows, verifyDomainFacts, type DomainFactsBundle } from "./facts.ts";
// The frozen-source SEAM shape, TYPE-ONLY. The edge is downward (derive → primitives), legal under
// the layering guard; `analyzer.ts` imports nothing from here, so no cycle exists either way.
// This function lives HERE, not in `analyzer.ts` (which would turn it into a primitives→derive UPWARD
// edge, `packages/quay/test/domain-history-layering.test.mjs` L2) and not in `report-service.ts`
// (which the factful generation service must not import — that would close a
// `semantic/domain-history` ⇄ `report` DIRECTORY cycle). The report service re-exports this binding,
// so every existing caller path is unchanged.
import type { AnalyzerFrozenSource } from "./analyzer.ts";

/** The frozen source an APPROVED domain snapshot contributes. `manifestHash` is folded into the
 *  input address, so this input can never collide with a legacy projection of the same rows.
 *  `domainSnapshot` carries the ARTIFACT ITSELF (not its hash): a generator whose prompts print the
 *  frozen rows/themes binds its corpus from here, per run — ⛔ never from a module-global holder and
 *  ⛔ never by re-reading the moving store. */
export function domainSnapshotFrozenSource(snapshot: DomainHistorySnapshot): AnalyzerFrozenSource {
  return {
    snapshotId: snapshot.snapshotId,
    frozenAt: snapshot.frozenAt,
    workspaceScope: snapshot.manifest.workspaceScope,
    complete: snapshot.manifest.complete === true,
    tasks: snapshot.tasks.map((task) => ({
      taskId: task.taskId,
      recordHash: task.recordHash,
      bodyHash: task.body && typeof task.body.hash === "string" ? task.body.hash : "",
    })),
    malformed: Array.isArray(snapshot.manifest?.malformed) ? snapshot.manifest.malformed : [],
    manifestHash: snapshot.manifestHash,
    domainSnapshot: snapshot,
  };
}

// ── identity of the artifacts ────────────────────────────────────────────────────────────────

/** The snapshot DOCUMENT schema. Bump on any breaking shape change. */
export const DOMAIN_HISTORY_SNAPSHOT_SCHEMA = "quay-domain-history-snapshot/v1";

/** The frozen-selection MANIFEST schema (carried inside the snapshot, addressed on its own). */
export const DOMAIN_HISTORY_MANIFEST_SCHEMA = "quay-domain-history-manifest/v1";

/** The producer that wrote the snapshot — named in the document so a replay can say who froze it. */
export const DOMAIN_HISTORY_SNAPSHOT_PRODUCER = "quay-domain-history-snapshot-producer/v1";

/** The content-address prefix of a snapshot id (`dh-snap:<64 hex>`). */
export const SNAPSHOT_ID_PREFIX = "dh-snap:";

/** The plan-binding schema id (the plan's own document schema stays `quay-report-plan/v1`). */
export const DOMAIN_HISTORY_PLAN_BINDING_SCHEMA = "quay-domain-history-plan-binding/v1";

// ── the request (analysis inputs, never display preferences) ─────────────────────────────────

/** How a field's carrier was chosen. `split` = the shipping per-field policy; `ref` = everything
 *  from the merge-target ref (the explicit consistent-ref mode). */
export type SnapshotAuthorityMode = "split" | "ref";

export interface DisplayWindowRequest {
  from: string | null;
  to: string | null;
  /** What the window is applied to on the DISPLAY side. It never filters the corpus. */
  basis: string;
}

/** Everything the caller declares about WHICH tasks are analyzed. A display window is carried so a
 *  reader can SEE it exists — and see that it does not filter (`affectsCorpus` is hard-false). */
export interface SnapshotRequest {
  mode: SelectionMode;
  roots: string[];
  /** closure mode only: follow `depends_on` edges out of the roots. */
  includeDependencies: boolean;
  /** closure mode only: hop limit (`null` = unbounded, `0` = roots only). */
  depth: number | null;
  /** Ids the caller explicitly EXCLUDES. Each must name a real id; each is recorded with a reason. */
  exclude: string[];
  displayWindow: DisplayWindowRequest | null;
  authorityMode: SnapshotAuthorityMode;
}

export const DEFAULT_SNAPSHOT_REQUEST: SnapshotRequest = {
  mode: "all-tasks",
  roots: [],
  includeDependencies: false,
  depth: null,
  exclude: [],
  displayWindow: null,
  authorityMode: "split",
};

// ── per-field readings ───────────────────────────────────────────────────────────────────────

/** Which carrier a frozen value was read from. `none` ⇔ no value was read (never a fabricated one).
 *  `provider-abi` is the Provider's own view-model on a provider that exposes NO filesystem store:
 *  it is a DERIVED reading (`authority: collector`), ⛔ never 「the working tree」 — calling it that
 *  invents a local file whose contents this snapshot never saw (the Q2 counterexample
 *  `provider-view-mislabeled-as-worktree-and-ref`). */
export type FieldCarrier = "merge-target-ref" | "worktree" | "provider-abi" | "none";

/** Why a field reads the way it does. The ref states are the read-face ruling's four states, carried
 *  per FIELD instead of being collapsed into one row-level `readFrom` marker. The `missing-in-*`
 *  states name WHICH surface failed to carry the field — 「provider 没给」 and 「文件里没有」 are
 *  different absences (缺值 ≠ 为空, 硬规则 6). */
export type SnapshotFieldState =
  | "ref"
  | "worktree"
  | "provider"
  | "absent-on-merge-target"
  | "ref-inactive"
  | "ref-not-evaluated"
  | "ref-unreadable"
  | "absent-in-ref"
  | "missing-in-worktree"
  | "missing-in-provider";

export interface FieldReading<T> {
  /** The frozen value. `null` ⇔ nothing was read — ⛔ never a default (no `todo`, no `[]`). */
  value: T | null;
  authority: FieldAuthority;
  carrier: FieldCarrier;
  state: SnapshotFieldState;
  /** sha256 of the value as frozen (`sha256Hex` for the body, canonical JSON otherwise). */
  hash: string | null;
  /** Whether the ref and the working tree AGREED for this field (contract's three values). */
  refVsWorktree: ComparisonState;
}

// ── sections ────────────────────────────────────────────────────────────────────────────────

/** One frozen section instance. Mapped instances carry the contract slot; unregistered `##`
 *  headings are `state:"unrecognized"` with `slot:null` and are KEPT (they are evidence, not
 *  noise). A slot the body does not carry is emitted once as `state:"absent"`. */
export interface DomainSnapshotSection {
  slot: CanonicalSlot | null;
  occurrence: number | null;
  heading: string;
  canonicalHeading: string | null;
  state: SectionState;
  /** Document order over the frozen body's `##` blocks. */
  order: number;
  /** The extraction contract's canonical section hash (present rows only; what the cache keys on). */
  contentHash: string | null;
  nonWhitespaceChars: number;
  canonicalContent: string | null;
  /** Raw offsets/hashes of the heading line and the content inside the FROZEN body. */
  headingSpan: EvidenceSpan | null;
  contentSpan: EvidenceSpan | null;
}

/** One frozen task row. Clock-free by construction: the observation instant lives on the manifest,
 *  so re-freezing an unchanged store at a later instant yields the SAME content address. */
export interface DomainSnapshotTask {
  taskId: string;
  title: FieldReading<string>;
  status: FieldReading<string>;
  labels: FieldReading<string[]>;
  dependsOn: FieldReading<string[]>;
  goalAc: FieldReading<string>;
  body: FieldReading<string>;
  shape: string;
  shapeState: ShapeState;
  absentSlots: string[];
  unmappedHeadings: string[];
  sections: DomainSnapshotSection[];
  diagnostics: string[];
  /** sha256 over this row (the hash field itself excluded) — the cheap per-task change probe. */
  recordHash: string;
}

// ── the manifest ────────────────────────────────────────────────────────────────────────────

export interface SnapshotManifestTaskRow {
  taskId: string;
  status: string | null;
  statusAuthority: FieldAuthority;
  bodyHash: string | null;
  bodyAuthority: FieldAuthority;
  sectionCount: number;
  presentSectionCount: number;
  /** sha256 over the task's ordered `[slot, occurrence, state, contentHash]` identities. */
  sectionHash: string;
  recordHash: string;
}

/** One field's authority, as MEASURED by this freeze or as DECLARED by the authority policy. */
export interface FieldAuthorityEntry {
  field: string;
  authority: FieldAuthority;
  carrier: FieldCarrier;
}

export interface SnapshotAuthorityBlock {
  mode: SnapshotAuthorityMode;
  /** The read-face state this snapshot froze under. */
  carrierState: "ref-authoritative" | "ref-inactive" | "ref-not-evaluated";
  ref: string | null;
  /** The ref commit the ref carrier was read at. Provenance, not a clock. */
  refSha: string | null;
  reason: string | null;
  /** The DECLARED policy: which carrier each field prefers under `mode`, independent of whether
   *  that carrier's surface exists. This is the ruling, not a reading. */
  policy: { mode: SnapshotAuthorityMode; byField: FieldAuthorityEntry[] };
  /** What this freeze ACTUALLY read each field from. A provider with no filesystem surface reports
   *  `collector`/`provider-abi`, never `worktree`/`merge-target-ref` — a policy that could not be
   *  exercised must not be published as if it had been (Q2 counterexample
   *  `provider-view-mislabeled-as-worktree-and-ref`). */
  byField: FieldAuthorityEntry[];
  /** Whether the file-surface locator predicates actually RAN for this snapshot. `not-applicable`
   *  is a stated fact about the provider, never a silent pass. */
  locatorSurface: "evaluated" | "not-applicable";
}

/** The facts block of a manifest — the ADDRESS of the frozen fact bundle this snapshot carries.
 *  Absent ⇔ the freeze was given no facts bundle (the pre-AC-1105 shape, byte-identical: its
 *  manifest hash input does not gain a key, so every historical snapshot id still re-derives). */
export interface SnapshotFactsBlock {
  schema: string;
  factsHash: string;
  families: Array<{ source: SourceKind; state: SourceState; recordCount: number | null; omitted: number | null; digest: string }>;
}

export interface DomainSnapshotManifest {
  schema: typeof DOMAIN_HISTORY_MANIFEST_SCHEMA;
  workspaceScope: string;
  provider: string | null;
  selection: CorpusSelection;
  authority: SnapshotAuthorityBlock;
  /** HOW the store was read. A Provider that cannot page answers in one response — that is the
   *  ABI's documented fallback, and it is a NAMED coverage fact here, never a silent claim to have
   *  paginated. ⛔ Transport, outside the content address (see `manifestHashInput`). */
  providerRead: {
    state: "paged" | "single-response" | "unknown";
    pages: number | null;
    total: number | null;
    /** The rows the caller actually HANDED OVER. `total` is what the transport SAYS the store holds;
     *  the pair is what makes 「数了 250 条」 and 「据说有 251 条」 a detectable contradiction rather
     *  than two unrelated numbers (Q2 counterexample `all-tasks-provider-total-mismatch-complete`). */
    received: number;
    /** `consistent` ⇔ the transport's own count equals what was received; `incomplete` ⇔ they
     *  contradict (rows are missing OR the count is not of this read); `not-reported` ⇔ no count was
     *  given, so NOTHING is claimed. An `incomplete` enumeration can never be `complete: true`. */
    enumeration: "consistent" | "incomplete" | "not-reported";
    diagnostics: string[];
  };
  /** Every source family's coverage; only `task` is evaluated by this collector. */
  sources: SourceCoverage[];
  /** The frozen fact bundle's address (absent ⇔ no facts were collected). */
  facts?: SnapshotFactsBlock;
  /** The DISPLAY block: a presentation preference and the facts about it. ⛔ Outside the content
   *  address (`manifestHashInput` excludes it) — a display preference that moved the address would
   *  make 「窗口换了」 and 「输入变了」 the same reading. */
  display: { window: CorpusSelection["displayWindow"]; diagnostics: string[] };
  tasks: SnapshotManifestTaskRow[];
  /** Dependency edges the selection could not follow (the id is not in the store). */
  danglingDependencies: Array<{ taskId: string; dependency: string }>;
  malformed: Array<{ file: string; error: string }>;
  diagnostics: string[];
  /** false ⇔ a task file could not be parsed, a body was absent, or the declared ref could not be
   *  read: the reading is INCOMPLETE and must not be advertised as a complete analysis. */
  complete: boolean;
  /** The observation cutoff. ⛔ NOT part of the content address (a clock is not a source). */
  observedThrough: string | null;
}

export interface PlanBinding {
  schema: typeof DOMAIN_HISTORY_PLAN_BINDING_SCHEMA;
  state: "bound" | "unbound" | "mismatch";
  planFingerprint: string | null;
  /** The manifest the plan was verified against (always this snapshot's `manifestHash`). */
  manifestHash: string;
  reason: string | null;
  /** When the binding was last (re)verified. Metadata, ⛔ outside the content address. */
  at: string | null;
}

export interface DomainHistorySnapshot {
  schema: typeof DOMAIN_HISTORY_SNAPSHOT_SCHEMA;
  contractVersion: string;
  producerVersion: string;
  snapshotId: string;
  manifestHash: string;
  manifest: DomainSnapshotManifest;
  /** The FROZEN fact bundle this snapshot was frozen with (AC-1105). Absent ⇔ no facts were
   *  collected — the task-only interim shape, unchanged. A consumer reads facts from HERE, ⛔ never
   *  from a live carrier: a bundle that could be re-read is not frozen. */
  facts?: DomainFactsBundle;
  tasks: DomainSnapshotTask[];
  /** When the freeze ran. Metadata, ⛔ outside the content address. */
  frozenAt: string;
  planFingerprint: string | null;
  planBinding: PlanBinding;
  evaluated: boolean;
  reason: string | null;
}

// ── refusals (named, closed) ────────────────────────────────────────────────────────────────

export type SnapshotRefusalCode =
  | "request-invalid"
  | "provider-read-failed"
  | "selection-root-absent"
  | "selection-exclusion-unknown"
  | "selection-root-excluded"
  | "closure-unprovable"
  | "ref-mode-without-ref"
  | "locator-refused"
  // A supplied FACT bundle that does not re-derive (AC-1105): a tampered/duplicated family, a
  // count that disagrees with its items, or a raw span whose hash moved.
  | "facts-invalid";

export interface SnapshotRefusal {
  ok: false;
  code: SnapshotRefusalCode;
  reason: string;
  details: Record<string, unknown>;
}

export type FreezeResult = { ok: true; snapshot: DomainHistorySnapshot } | SnapshotRefusal;

function refuse(code: SnapshotRefusalCode, reason: string, details: Record<string, unknown> = {}): SnapshotRefusal {
  return { ok: false, code, reason, details };
}

// ── locators (validated BEFORE any read) ────────────────────────────────────────────────────

export type LocatorState = "ok" | "refused" | "not-evaluated";

export interface LocatorReading {
  id: string;
  state: LocatorState;
  code: string | null;
  reason: string | null;
}

/** Id-level locator rules — the SAME rules the contract applies to `EvidenceLocator.ref`, plus the
 *  handle-shape rules a task id must satisfy to be usable as a workspace-relative ref. */
export function inspectTaskLocator(id: unknown): LocatorReading {
  if (typeof id !== "string" || id.trim() === "") {
    return { id: String(id ?? ""), state: "refused", code: "locator-ref-empty", reason: "a task id locator must be a non-empty string" };
  }
  const contractProblem = locatorRefProblem(id);
  if (contractProblem) {
    return {
      id,
      state: "refused",
      code: contractProblem,
      reason: `unsafe task id ${JSON.stringify(id)} — a locator is a workspace-relative handle (no scheme, no absolute path, no "..", no "~")`,
    };
  }
  if (/[\\/]/.test(id)) {
    return { id, state: "refused", code: "locator-separator", reason: `task id ${JSON.stringify(id)} carries a path separator — an id is a handle, not a path` };
  }
  if (id === "." || id === ".." || id.includes("*") || id.includes("?")) {
    return { id, state: "refused", code: "locator-pattern", reason: `task id ${JSON.stringify(id)} is a path pattern, not an id` };
  }
  return { id, state: "ok", code: null, reason: null };
}

/** File-surface locator rules: the handle must resolve INSIDE the store, and neither the path nor a
 *  symlink may leave it. `not-evaluated` is used when the store has no file surface to inspect —
 *  a stated fact about the provider, never a silent pass. */
export function inspectTaskFileLocator(id: string, tasksDir: string | null): LocatorReading {
  if (tasksDir === null) {
    return {
      id,
      state: "not-evaluated",
      code: "locator-file-surface-absent",
      reason: "the provider exposes no filesystem store, so the path/symlink predicates were not evaluated",
    };
  }
  let rootReal: string;
  try {
    rootReal = fs.realpathSync.native(path.resolve(tasksDir));
  } catch (err) {
    return { id, state: "not-evaluated", code: "locator-store-unreadable", reason: `the task store could not be resolved: ${(err as Error)?.message ?? String(err)}` };
  }
  const file = path.resolve(rootReal, `${id}.md`);
  if (file !== rootReal && !file.startsWith(rootReal + path.sep)) {
    return { id, state: "refused", code: "locator-escapes-store", reason: `${JSON.stringify(id)} resolves outside the task store ${rootReal}` };
  }
  let real: string;
  try {
    real = fs.realpathSync.native(file);
  } catch {
    return { id, state: "refused", code: "locator-file-absent", reason: `the provider named ${JSON.stringify(id)} but ${id}.md does not exist under the task store` };
  }
  if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
    return { id, state: "refused", code: "locator-symlink-escape", reason: `${id}.md resolves to ${real}, outside the task store ${rootReal} — a symlinked task file must not read another tree` };
  }
  return { id, state: "ok", code: null, reason: null };
}

// ── selection resolution (pure; no I/O) ─────────────────────────────────────────────────────

export interface StoreNode {
  id: string;
  /** `null` ⇔ the source declares no edge (NOT an empty list — 缺值 ≠ 空). */
  dependsOn: string[] | null;
  /** Whether the store's `dependsOn` is a READING or merely the absence of one.
   *  `known` ⇔ some carrier actually read this task's dependency list (an absent/`[]` field in a
   *  real task file is a KNOWN empty list: the frontmatter simply declares no edges).
   *  `unknown` ⇔ no carrier could establish it (a Provider ABI row that omits `depends_on` on a
   *  provider with no filesystem store) — then 「没有依赖」 is NOT readable from the row, and a
   *  closure that expands through it cannot be proven closed (Q2 counterexample
   *  `unknown-dependencies-treated-as-empty-closure`). Omitted ⇒ derived from `dependsOn`: an
   *  explicit array is a reading, `null` is not. */
  dependsOnState?: "known" | "unknown";
}

export type SelectionResult =
  | {
      ok: true;
      selection: CorpusSelection;
      selectedIds: string[];
      closureEdges: Array<{ from: string; to: string }>;
      danglingDependencies: Array<{ taskId: string; dependency: string }>;
      diagnostics: string[];
    }
  | SnapshotRefusal;

function sortIds(ids: readonly string[]): string[] {
  return [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function requestShapeProblem(request: SnapshotRequest | null | undefined): string | null {
  if (!request || typeof request !== "object") return "the request must be an object";
  if (request.mode !== "all-tasks" && request.mode !== "roots" && request.mode !== "closure") {
    return `mode must be all-tasks | roots | closure (got ${JSON.stringify(request.mode)})`;
  }
  if (!Array.isArray(request.roots) || request.roots.some((r) => typeof r !== "string")) return "roots must be an array of strings";
  if (!Array.isArray(request.exclude) || request.exclude.some((r) => typeof r !== "string")) return "exclude must be an array of strings";
  if (request.mode === "all-tasks" && request.roots.length > 0) return "mode=all-tasks carries NO roots (roots would narrow the corpus the mode just declared complete)";
  if (request.mode !== "all-tasks" && request.roots.length === 0) return `mode=${request.mode} requires at least one declared root`;
  if (typeof request.includeDependencies !== "boolean") return "includeDependencies must be a boolean";
  if (request.depth !== null && (!Number.isInteger(request.depth) || (request.depth as number) < 0)) return "depth must be a non-negative integer or null";
  if (request.authorityMode !== "split" && request.authorityMode !== "ref") return `authorityMode must be split | ref (got ${JSON.stringify(request.authorityMode)})`;
  if (request.displayWindow !== null) {
    const w = request.displayWindow;
    if (typeof w !== "object" || w === null) return "displayWindow must be an object or null";
    if (w.from !== null && typeof w.from !== "string") return "displayWindow.from must be an ISO instant or null";
    if (w.to !== null && typeof w.to !== "string") return "displayWindow.to must be an ISO instant or null";
    if (typeof w.basis !== "string" || w.basis.trim() === "") return "displayWindow.basis is required";
  }
  return null;
}

/**
 * Resolve the corpus selection over the store's dependency graph.
 *
 * ⛔ NO date window, NO first-N, NO section floor: `all-tasks` resolves EVERY node. The only cuts
 * are the ones the caller DECLARED (`roots` + `closure` + `exclude`), and every one of them is
 * recorded — a cut that cuts nothing, a root that was also excluded, and a closure pruned by an
 * exclusion are each a named diagnostic (an invisible cut is the defect this reading exists for).
 */
export function resolveCorpusSelection(input: { request: SnapshotRequest; nodes: readonly StoreNode[] }): SelectionResult {
  const { request } = input;
  const shapeProblem = requestShapeProblem(request);
  if (shapeProblem !== null) return refuse("request-invalid", shapeProblem);

  // Declared ids are LOCATORS before they are anything else: a traversal/absolute/scheme-shaped
  // "root" is refused by the locator rules even when the store happens not to contain it, so the
  // refusal names the real defect instead of reporting 「这种任务不存在」.
  for (const declared of [...request.roots, ...request.exclude]) {
    const reading = inspectTaskLocator(declared);
    if (reading.state !== "ok") {
      return refuse("locator-refused", `${JSON.stringify(declared)}: ${reading.code} — ${reading.reason}`, { id: declared, code: reading.code });
    }
  }

  const byId = new Map<string, StoreNode>();
  for (const node of input.nodes) byId.set(String(node.id), node);
  const storeIds = sortIds([...byId.keys()]);
  const diagnostics: string[] = [];

  const excludedIds = sortIds([...new Set(request.exclude)]);
  const unknownExclusions = excludedIds.filter((id) => !byId.has(id));
  if (unknownExclusions.length > 0) {
    return refuse(
      "selection-exclusion-unknown",
      `excluded id(s) not in the store: ${unknownExclusions.slice(0, 5).join(",")} — an exclusion that names nothing is not a cut, it is a typo or a stale declaration`,
      { unknownExclusions },
    );
  }
  const excluded = new Set(excludedIds);

  let candidateIds: string[] = [];
  const closureEdges: Array<{ from: string; to: string }> = [];
  const cutEdges: Array<{ from: string; to: string }> = [];
  const danglingDependencies: Array<{ taskId: string; dependency: string }> = [];
  let closure: CorpusSelection["closure"] = null;

  if (request.mode === "all-tasks") {
    candidateIds = storeIds.filter((id) => !excluded.has(id));
    if (excludedIds.length > 0) {
      diagnostics.push(`excluded-from-all-tasks=${excludedIds.length} (${excludedIds.slice(0, 3).join(",")}) — the caller cut these ids out of an otherwise complete corpus`);
    }
  } else {
    const roots = [...new Set(request.roots)];
    const absentRoots = roots.filter((id) => !byId.has(id));
    if (absentRoots.length > 0) {
      return refuse("selection-root-absent", `declared root(s) not in the store: ${absentRoots.slice(0, 5).join(",")} — a root that does not exist cannot anchor a corpus`, { absentRoots });
    }
    const excludedRoots = roots.filter((id) => excluded.has(id));
    if (excludedRoots.length > 0) {
      return refuse("selection-root-excluded", `root(s) ${excludedRoots.slice(0, 5).join(",")} are BOTH declared and excluded — the selection must say one thing per id`, { excludedRoots });
    }
    closure = request.mode === "closure" ? { includeDependencies: request.includeDependencies, depth: request.depth } : null;
    if (request.mode === "closure" && request.includeDependencies) {
      const maxDepth = request.depth;
      const seen = new Set<string>(roots);
      const queue: Array<{ id: string; depth: number }> = roots.map((id) => ({ id, depth: 0 }));
      // Nodes the traversal had to expand but whose dependency list is NOT a reading. Expanding
      // through them would turn 「没读到」 into 「没有依赖」 — the closure would be silently truncated
      // and still certified complete
      const unknownEdgeDepthLimited: string[] = [];
      const unprovable: Array<{ taskId: string; depth: number }> = [];
      while (queue.length > 0) {
        const { id, depth } = queue.shift()!;
        const node = byId.get(id);
        if (maxDepth !== null && depth >= maxDepth) {
          // The declared depth already cuts here, so an unread edge list is NOT a proof obligation…
          if (node !== undefined && (node.dependsOnState ?? (node.dependsOn === null ? "unknown" : "known")) === "unknown") {
            unknownEdgeDepthLimited.push(id);
          }
          continue;
        }
        if (!node) continue;
        const dependsOnState = node.dependsOnState ?? (node.dependsOn === null ? "unknown" : "known");
        if (dependsOnState === "unknown") {
          // …but inside the declared depth the edges are REQUIRED for the answer, and this node has
          // no readable list: closure cannot be established, and a shorter corpus would be a lie.
          unprovable.push({ taskId: id, depth });
          continue;
        }
        for (const dep of node.dependsOn ?? []) {
          if (!byId.has(dep)) {
            danglingDependencies.push({ taskId: id, dependency: dep });
            continue;
          }
          closureEdges.push({ from: id, to: dep });
          if (excluded.has(dep)) {
            // An excluded id is NOT part of the corpus, so the graph is not traversed THROUGH it:
            // treating it as a pass-through would put the ids behind it in an analysis that
            // declared the node out of scope. The cut is recorded, never silent.
            cutEdges.push({ from: id, to: dep });
            continue;
          }
          if (seen.has(dep)) continue;
          seen.add(dep);
          queue.push({ id: dep, depth: depth + 1 });
        }
      }
      if (unprovable.length > 0) {
        return refuse(
          "closure-unprovable",
          `closure needs the dependency list of ${unprovable.length} node(s) inside the declared depth, and no carrier read one: ${unprovable
            .slice(0, 5)
            .map((n) => `${n.taskId}@depth=${n.depth}`)
            .join(",")} — an unread edge list is NOT an empty one; declare a depth that stops above these nodes, exclude them, or supply a carrier that can read them`,
          { unprovable },
        );
      }
      if (unknownEdgeDepthLimited.length > 0) {
        diagnostics.push(
          `closure-edge-unknown-at-depth-limit=${unknownEdgeDepthLimited.length} (${unknownEdgeDepthLimited.slice(0, 3).join(",")}) — the declared depth stops at these nodes, so their unread depends_on is OUTSIDE the requested closure; ⛔ it is not reported as an empty edge set`,
        );
      }
      candidateIds = [...seen];
    } else {
      candidateIds = [...roots];
    }
  }

  if (cutEdges.length > 0) {
    const cutIds = sortIds([...new Set(cutEdges.map((edge) => edge.to))]);
    diagnostics.push(`closure-cut-by-exclusion=${cutIds.length} (${cutIds.slice(0, 3).join(",")}) — the selected graph is NOT closed over these ids; the cut is declared, not silent`);
  }
  const reachedIds = new Set(candidateIds);
  const cutNothing = excludedIds.filter((id) => !reachedIds.has(id) && !cutEdges.some((edge) => edge.to === id));
  if (cutNothing.length > 0) diagnostics.push(`exclusion-cut-nothing=${cutNothing.length} (${cutNothing.slice(0, 3).join(",")})`);
  const resolvedIds = sortIds(candidateIds);
  const exclusions = excludedIds.map((id) => ({
    id,
    reason:
      cutEdges.some((edge) => edge.to === id)
        ? "declared-exclusion (the id WAS reachable from the declared roots; the traversal stopped at it)"
        : reachedIds.has(id)
          ? "declared-exclusion (the id WAS in the resolved corpus)"
          : "declared-exclusion (the id was not in the resolved corpus — the cut removed nothing)",
  }));
  if (request.displayWindow !== null) {
    diagnostics.push(`display-window:basis=${request.displayWindow.basis} affectsCorpus=false — a display preference never filters the corpus`);
  }

  const selection: CorpusSelection = {
    mode: request.mode,
    roots: request.mode === "all-tasks" ? [] : [...request.roots],
    closure,
    resolvedIds,
    exclusions,
    displayWindow:
      request.displayWindow === null
        ? null
        : { affectsCorpus: false, from: request.displayWindow.from, to: request.displayWindow.to, basis: request.displayWindow.basis },
  };
  // Self-check against the contract: a selection this module emits but the contract refuses is a
  // bug, and it must be visible as a named refusal rather than frozen into an artifact.
  const issues: ValidationIssue[] = [];
  validateCorpusSelection(selection, "selection", issues);
  if (issues.length > 0) {
    return refuse("request-invalid", issues.map((i) => `${i.code}@${i.path}: ${i.message}`).join("; "), { issues });
  }
  return { ok: true, selection, selectedIds: resolvedIds, closureEdges, danglingDependencies, diagnostics };
}

// ── spans ──────────────────────────────────────────────────────────────────────────────────

/** Slice a span out of the FROZEN body and hash the ACTUAL slice. `rawHash` is sha256 of the authored
 *  bytes (utf-8) and `excerptHash` sha256 of the excerpt text — the pair the contract can re-check,
 *  which is what stops a canonicalized stand-in from being cited as raw source. */
export function rawSpan(body: string, span: SourceSpan): EvidenceSpan {
  const excerpt = body.slice(span.start, span.end);
  const hash = sha256Hex(excerpt);
  return { start: span.start, end: span.end, rawHash: hash, excerpt, excerptHash: hash };
}

// ── freeze ─────────────────────────────────────────────────────────────────────────────────

/** A Provider row, plus the read-face marker the native store attaches to `status`. */
export interface SnapshotInputTask extends TaskLike {
  readFrom?: string | null;
  readFromRef?: { ref?: string | null; sha?: string | null; reason?: string | null } | null;
  goal_ac?: string | null;
}

export interface FreezeInput {
  root: string;
  provider: string | null;
  tasks: SnapshotInputTask[];
  malformed?: Array<{ file: string; error: string }>;
  /** The carrier reading (`report/report-snapshot.ts#readAuthorityCarrier`), or `null` when the
   *  provider exposes no filesystem store. */
  carrier: AuthorityCarrier | null;
  request?: SnapshotRequest;
  /** What the Provider transport did (`readTaskSnapshot`'s own result). Omitted ⇒ `unknown`. */
  reading?: { pages?: number | null; total?: number | null; paged?: boolean };
  /** The native store's task directory, when this provider has one (enables the file-surface
   *  locator predicates). */
  tasksDir?: string | null;
  /** The FROZEN fact bundle (`facts.ts#collectDomainFacts`) this snapshot carries. Omitted ⇒ the
   *  five non-task families read exactly as they did before AC-1105 (`unimported`, no count). */
  facts?: DomainFactsBundle | null;
  now?: () => Date;
}

interface NormalizedRow {
  id: string;
  abi: SnapshotInputTask;
}

function fieldHashOf(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}

function comparisonOf(left: unknown, right: unknown, leftReadable: boolean, rightReadable: boolean): ComparisonState {
  if (!leftReadable || !rightReadable) return "not-evaluated";
  if (left === null || right === null) return "not-evaluated";
  return canonicalJson(left) === canonicalJson(right) ? "agree" : "disagree";
}

/** Freeze ONE corpus reading. Pure w.r.t. the clock (`now` is injected) and w.r.t. every external
 *  reader (the store rows and the carrier are supplied), so a test drives the EXACT document a real
 *  workspace produces. */
export function freezeDomainHistorySnapshot(input: FreezeInput): FreezeResult {
  const now = input.now ?? (() => new Date());
  const request: SnapshotRequest = { ...DEFAULT_SNAPSHOT_REQUEST, ...(input.request ?? {}) };
  const shapeProblem = requestShapeProblem(request);
  if (shapeProblem !== null) return refuse("request-invalid", shapeProblem);

  const carrier = input.carrier ?? null;
  const tasksDir = input.tasksDir ?? null;
  const observedThrough = now().toISOString();
  const scope = workspaceScopeFor(input.root);

  // ── the store reading ────────────────────────────────────────────────────────────────────
  const rows: NormalizedRow[] = [];
  const seen = new Set<string>();
  for (const task of Array.isArray(input.tasks) ? input.tasks : []) {
    const id = String((task as { id?: unknown })?.id ?? "");
    if (seen.has(id)) {
      return refuse("request-invalid", `the store reading carries the id ${JSON.stringify(id)} twice — one id has ONE row`, { id });
    }
    seen.add(id);
    rows.push({ id, abi: task });
  }
  const bodiesPresent = rows.filter((r) => typeof r.abi.body === "string" && r.abi.body.trim() !== "").length;
  if (rows.length > 0 && bodiesPresent === 0) {
    return refuse(
      "provider-read-failed",
      `the Provider returned ${rows.length} task(s) with NO body text — every section reading would be missing-shape, which is a READ FAILURE, not an empty corpus`,
      { tasks: rows.length },
    );
  }
  if (request.authorityMode === "ref" && (carrier === null || carrier.state !== "ok")) {
    return refuse(
      "ref-mode-without-ref",
      `authorityMode=ref requires a readable merge-target carrier (saw ${carrier === null ? "no carrier surface" : carrier.state}${carrier?.reason ? `: ${carrier.reason}` : ""}) — the explicit consistent-ref mode never degrades to the working tree`,
      { carrierState: carrier?.state ?? "absent" },
    );
  }

  // ── locators BEFORE any read of the corpus ──────────────────────────────────────────────
  const locatorReadings = new Map<string, LocatorReading>();
  for (const row of rows) {
    const idLevel = inspectTaskLocator(row.id);
    locatorReadings.set(row.id, idLevel.state === "ok" ? inspectTaskFileLocator(row.id, tasksDir) : idLevel);
  }

  // ── selection (edges read under the SAME authority the values are frozen under) ─────────
  const nodes: StoreNode[] = rows.map((row) => {
    const edges = chosenDependsOn(row, carrier, request.authorityMode);
    return { id: row.id, dependsOn: edges.value, dependsOnState: edges.state };
  });
  const resolved = resolveCorpusSelection({ request, nodes });
  if (resolved.ok !== true) return resolved;

  const refusedSelected = resolved.selectedIds.map((id) => locatorReadings.get(id)).filter((r): r is LocatorReading => Boolean(r) && r.state === "refused");
  if (refusedSelected.length > 0) {
    return refuse(
      "locator-refused",
      refusedSelected.slice(0, 5).map((r) => `${r.id}: ${r.code} — ${r.reason}`).join("; "),
      { refusals: refusedSelected },
    );
  }
  const diagnostics: string[] = [...resolved.diagnostics];
  diagnostics.push(
    tasksDir === null
      ? `locator-file-surface:not-evaluated (${resolved.selectedIds.length} id(s)) — this provider exposes no filesystem store, so the path/symlink predicates did not run; the id-level predicates DID run`
      : `locator-file-surface:evaluated (${resolved.selectedIds.length} id(s) checked for traversal, absolute paths, schemes and symlink escapes)`,
  );
  if (carrier !== null) diagnostics.push(...carrier.diagnostics);
  else diagnostics.push("authority:no-carrier-surface — fields freeze the Provider view-model only; absent-vs-empty distinctions beyond depends_on/goal_ac are not available from this provider");

  // ── rows ────────────────────────────────────────────────────────────────────────────────
  const byId = new Map(rows.map((row) => [row.id, row]));
  const frozenTasks: DomainSnapshotTask[] = [];
  for (const id of resolved.selectedIds) {
    frozenTasks.push(freezeTaskRow({ row: byId.get(id)!, carrier, request }));
  }

  // ── coverage + manifest ─────────────────────────────────────────────────────────────────
  const malformed = Array.isArray(input.malformed) ? [...input.malformed] : [];
  // ── the frozen FACTS (AC-1105) ──────────────────────────────────────────────────────────────
  // Verified, not trusted: a tampered/duplicated family is a NAMED refusal (⛔ never a snapshot
  // that carries facts no one re-derived).
  const facts = input.facts ?? null;
  if (facts !== null) {
    const factsVerdict = verifyDomainFacts(facts);
    if (factsVerdict.state !== "ok") {
      return refuse("facts-invalid", `the supplied fact bundle does not re-derive (${factsVerdict.issues.slice(0, 3).map((issue) => `${issue.code}@${issue.path}`).join(", ")}) — a bundle whose families, counts or bytes changed is not a frozen source`, {
        issues: factsVerdict.issues.slice(0, 10),
      });
    }
  }
  const sources = buildSnapshotSources({ tasks: frozenTasks, malformed, request, observedThrough, facts });
  const providerRead = providerReadBlock(input.reading, rows.length);
  if (providerRead.enumeration === "incomplete") diagnostics.push(...providerRead.diagnostics.filter((d) => d.startsWith("provider-read:enumeration")));
  const carrierIncomplete = carrier !== null && carrier.state === "not-evaluated";
  const complete =
    malformed.length === 0 &&
    !carrierIncomplete &&
    // An enumeration that contradicts the transport's OWN count is not a complete corpus: the rows
    // it claims exist were never handed over, so NOTHING downstream can be certified over them.
    providerRead.enumeration !== "incomplete" &&
    frozenTasks.every(
      (task) =>
        task.body.value !== null &&
        task.status.state !== "ref-unreadable" &&
        task.status.state !== "ref-not-evaluated" &&
        task.status.state !== "missing-in-worktree" &&
        task.status.state !== "missing-in-provider",
    );

  const authorityBlock: SnapshotAuthorityBlock = {
    mode: request.authorityMode,
    carrierState: carrier === null || carrier.state === "inactive" ? "ref-inactive" : carrier.state === "ok" ? "ref-authoritative" : "ref-not-evaluated",
    ref: carrier?.ref ?? null,
    refSha: carrier?.refSha ?? null,
    reason: carrier?.reason ?? (carrier === null ? "no-carrier-surface" : null),
    // POLICY (what `mode` declares) and MEASUREMENT (what this freeze actually read) are two
    // different facts and are published as two blocks. When the filesystem surface is absent the
    // measurement is `collector`/`provider-abi`, so no consumer can read "ref"/"worktree" out of a
    // snapshot that never opened a file.
    policy: { mode: request.authorityMode, byField: policyAuthorityByField(request.authorityMode) },
    byField: measuredAuthorityByField(frozenTasks),
    locatorSurface: tasksDir === null ? "not-applicable" : "evaluated",
  };

  const manifestTasks: SnapshotManifestTaskRow[] = frozenTasks.map((task) => ({
    taskId: task.taskId,
    status: task.status.value,
    statusAuthority: task.status.authority,
    bodyHash: task.body.hash,
    bodyAuthority: task.body.authority,
    sectionCount: task.sections.length,
    presentSectionCount: task.sections.filter((s) => s.state === "present").length,
    sectionHash: sectionHashOf(task.sections),
    recordHash: task.recordHash,
  }));

  const manifest: DomainSnapshotManifest = {
    schema: DOMAIN_HISTORY_MANIFEST_SCHEMA,
    workspaceScope: scope,
    provider: input.provider,
    selection: resolved.selection,
    authority: authorityBlock,
    providerRead,
    sources,
    ...(facts
      ? {
          facts: {
            schema: facts.schema,
            factsHash: facts.factsHash,
            families: facts.families.map((family) => ({
              source: family.source,
              state: family.state,
              recordCount: family.recordCount,
              omitted: family.omitted,
              digest: family.familyDigest,
            })),
          },
        }
      : {}),
    tasks: manifestTasks,
    danglingDependencies: resolved.danglingDependencies,
    malformed,
    // The display block is split OUT of `diagnostics` because only it is allowably non-hashed: a
    // window the caller showed differently must not move the content address.
    display: {
      window: resolved.selection.displayWindow,
      diagnostics: [...new Set(diagnostics.filter((d) => d.startsWith("display-window:")))].sort(),
    },
    diagnostics: [...new Set(diagnostics.filter((d) => !d.startsWith("display-window:")))].sort(),
    complete,
    observedThrough,
  };

  const manifestHash = computeManifestHash(manifest);
  const snapshot: DomainHistorySnapshot = {
    schema: DOMAIN_HISTORY_SNAPSHOT_SCHEMA,
    contractVersion: DOMAIN_HISTORY_CONTRACT_VERSION,
    producerVersion: DOMAIN_HISTORY_PRODUCER_VERSION,
    snapshotId: computeSnapshotId({ manifestHash, tasks: frozenTasks }),
    manifestHash,
    manifest,
    ...(facts ? { facts } : {}),
    tasks: frozenTasks,
    frozenAt: observedThrough,
    planFingerprint: null,
    planBinding: { schema: DOMAIN_HISTORY_PLAN_BINDING_SCHEMA, state: "unbound", planFingerprint: null, manifestHash, reason: "no plan has been bound to this snapshot yet", at: null },
    evaluated: true,
    reason: null,
  };
  return { ok: true, snapshot };
}

function chosenDependsOn(
  row: NormalizedRow,
  carrier: AuthorityCarrier | null,
  mode: SnapshotAuthorityMode,
): { value: string[] | null; state: "known" | "unknown" } {
  // A FILE surface READS the field even when the file does not declare it: `depends_on: []` and an
  // absent key are both readings of a real task file, and both mean "no edges here" (the canonical
  // schema documents the key as optional). ⛔ That is NOT the same as a Provider row that OMITS the
  // field with no file behind it — there the absence is 「没读到」, and the closure must not invent
  // an empty edge list from it.
  if (mode === "ref" && carrier !== null && carrier.state === "ok") {
    const fromRef = carrier.refFiles?.[row.id];
    if (!fromRef || fromRef.parseError !== null) return { value: null, state: "unknown" };
    return { value: fromRef.dependsOn, state: "known" };
  }
  const worktree = carrier?.worktreeFiles?.[row.id];
  if (worktree) {
    if (worktree.parseError !== null) return { value: null, state: "unknown" };
    return { value: worktree.dependsOn, state: "known" };
  }
  if (Array.isArray(row.abi.depends_on)) return { value: row.abi.depends_on.map(String), state: "known" };
  return { value: null, state: "unknown" };
}

/** The DECLARED authority policy of one `mode` — what the ruling says each field prefers, whether or
 *  not that carrier's surface exists for this provider. ⛔ This is NOT a reading. */
function policyAuthorityByField(mode: SnapshotAuthorityMode): FieldAuthorityEntry[] {
  if (mode === "ref") {
    return (["status", "title", "labels", "depends_on", "goal_ac", "body"] as const).map((field) => ({
      field,
      authority: "ref" as FieldAuthority,
      carrier: "merge-target-ref" as FieldCarrier,
    }));
  }
  return [
    { field: "status", authority: "ref" as FieldAuthority, carrier: "merge-target-ref" as FieldCarrier },
    { field: "title", authority: "worktree" as FieldAuthority, carrier: "worktree" as FieldCarrier },
    { field: "labels", authority: "worktree" as FieldAuthority, carrier: "worktree" as FieldCarrier },
    { field: "depends_on", authority: "worktree" as FieldAuthority, carrier: "worktree" as FieldCarrier },
    { field: "goal_ac", authority: "worktree" as FieldAuthority, carrier: "worktree" as FieldCarrier },
    { field: "body", authority: "worktree" as FieldAuthority, carrier: "worktree" as FieldCarrier },
  ];
}

const AUTHORITY_FIELDS = ["status", "title", "labels", "depends_on", "goal_ac", "body"] as const;

/**
 * What THIS freeze actually read each field from — derived from the frozen rows, not from the mode.
 *
 * Rows in one snapshot share one surface, so agreement is the normal case; the two non-collapsing
 * answers are named: nothing carried the field (`unknown`/`none`) and the rows DISAGREE (`mixed`).
 * A source block that reported the policy here would describe a read that never happened.
 */
function measuredAuthorityByField(tasks: readonly DomainSnapshotTask[]): FieldAuthorityEntry[] {
  const getters: Record<(typeof AUTHORITY_FIELDS)[number], (task: DomainSnapshotTask) => FieldReading<unknown>> = {
    status: (task) => task.status,
    title: (task) => task.title,
    labels: (task) => task.labels,
    depends_on: (task) => task.dependsOn,
    goal_ac: (task) => task.goalAc,
    body: (task) => task.body,
  };
  return AUTHORITY_FIELDS.map((field) => {
    const seen = new Map<string, FieldAuthorityEntry>();
    for (const task of tasks) {
      const reading = getters[field](task);
      if (reading.value === null) continue;
      seen.set(`${reading.authority}\u0000${reading.carrier}`, { field, authority: reading.authority, carrier: reading.carrier });
    }
    if (seen.size === 1) return [...seen.values()][0];
    if (seen.size === 0) return { field, authority: "unknown" as FieldAuthority, carrier: "none" as FieldCarrier };
    return { field, authority: "mixed" as FieldAuthority, carrier: "none" as FieldCarrier };
  });
}

function abiWorktreeFields(row: NormalizedRow): CarrierTaskFields {
  const abi = row.abi;
  const body = typeof abi.body === "string" ? abi.body : null;
  return {
    status: typeof abi.status === "string" ? abi.status : null,
    title: typeof abi.title === "string" ? abi.title : null,
    labels: Array.isArray(abi.labels) ? abi.labels.map(String) : null,
    dependsOn: Array.isArray(abi.depends_on) ? abi.depends_on.map(String) : null,
    goalAc: typeof abi.goal_ac === "string" ? abi.goal_ac : null,
    body,
    bodyHash: body === null ? null : sha256Hex(body),
    parseError: null,
  };
}

function sectionHashOf(sections: readonly DomainSnapshotSection[]): string {
  return sha256Hex(canonicalJson(sections.map((s) => [s.slot, s.occurrence, s.state, s.contentHash])));
}

/** What the Provider transport actually did. Three states, because 「paged」 与 「一次返回全部」 are
 *  DIFFERENT coverage facts and a caller must not read the second as the first.
 *
 *  `received` is the number of rows the caller handed over; `total` is the number the transport
 *  CLAIMS the read holds. They are compared HERE, on the RAW read set — ⛔ never on the post-selection
 *  ids, because a declared exclusion legitimately shrinks the selection and would then read as a
 *  lost row. A contradiction is `enumeration: "incomplete"` and it makes the manifest `complete:false`
 *  (Q2 counterexample `all-tasks-provider-total-mismatch-complete`: one row frozen while the transport
 *  said two, yet the manifest self-certified the whole filtered set). */
function providerReadBlock(reading: FreezeInput["reading"], received: number): DomainSnapshotManifest["providerRead"] {
  if (!reading || typeof reading !== "object") {
    return {
      state: "unknown",
      pages: null,
      total: null,
      received,
      enumeration: "not-reported",
      diagnostics: ["provider-read:not-reported — the caller did not say how the store was read"],
    };
  }
  const pages = typeof reading.pages === "number" && Number.isFinite(reading.pages) ? Math.trunc(reading.pages) : null;
  const total = typeof reading.total === "number" && Number.isFinite(reading.total) ? Math.trunc(reading.total) : null;
  const enumeration: DomainSnapshotManifest["providerRead"]["enumeration"] = total === null ? "not-reported" : total === received ? "consistent" : "incomplete";
  const enumerationDiagnostics = [
    ...(enumeration === "incomplete"
      ? [
          `provider-read:enumeration-incomplete received=${received} total=${total} — the transport's own count and the rows it handed over DISAGREE; the missing/extra rows were never frozen, so this reading cannot be certified complete (a root/exclusion cut happens AFTER this comparison)`,
        ]
      : []),
    ...(enumeration === "not-reported"
      ? ["provider-read:total-not-reported — the transport gave no count, so none is claimed here (⛔ never treated as 0 and ⛔ never as equal)"]
      : []),
  ];
  if (reading.paged === true) {
    return {
      state: "paged",
      pages,
      total,
      received,
      enumeration,
      diagnostics: [`provider-read:paged pages=${pages ?? "unreported"}${total === null ? "" : ` total=${total}`}`, ...enumerationDiagnostics],
    };
  }
  return {
    state: reading.paged === false ? "single-response" : "unknown",
    pages,
    total,
    received,
    enumeration,
    diagnostics: [
      reading.paged === false
        ? "provider-read:single-response — this Provider answered the whole filtered set in ONE response (the ABI's documented fallback); nothing was cut, but nothing was paginated either"
        : "provider-read:unclassified — the transport did not say whether it paged",
      ...enumerationDiagnostics,
    ],
  };
}

interface FreezeTaskContext {
  row: NormalizedRow;
  carrier: AuthorityCarrier | null;
  request: SnapshotRequest;
}

function freezeTaskRow(context: FreezeTaskContext): DomainSnapshotTask {
  const { row, carrier, request } = context;
  const taskDiagnostics: string[] = [];
  const abiFields = abiWorktreeFields(row);
  const fileFields = carrier?.worktreeFiles?.[row.id] ?? null;
  // The FILE parse is preferred where available: the ABI view-model flattens `labels` absent→[] and
  // `status` absent/unreadable→`todo`, and neither flattening may reach a frozen source snapshot
  // (缺值 ≠ 空; a default is not a reading).
  const nonRefFields: CarrierTaskFields = fileFields ?? abiFields;
  if (fileFields && fileFields.parseError === null) {
    // ⛔ `status` is NOT in this comparison: the store's read face REPLACES it with the ref's value,
    // so comparing it to the file would report the authority split itself as a projection defect.
    // The status cross-check is against the REF carrier, below.
    for (const field of ["title", "labels", "dependsOn", "goalAc", "body"] as const) {
      if (canonicalJson(abiFields[field]) !== canonicalJson(fileFields[field])) {
        taskDiagnostics.push(`provider-projection-disagrees-with-file:${field}`);
      }
    }
  }
  if (nonRefFields.parseError) taskDiagnostics.push(`worktree-parse:${nonRefFields.parseError}`);
  if (fileFields === null) {
    taskDiagnostics.push(
      "provider:<abi-view-model> — no file carrier was supplied, so this row's values are the Provider view-model (authority=collector, carrier=provider-abi); absent-vs-empty beyond an EXPLICIT depends_on/goal_ac value is NOT readable here",
    );
  }

  const refFields = carrier !== null && carrier.state === "ok" ? carrier.refFiles?.[row.id] ?? null : null;
  const refState: SnapshotFieldState =
    carrier === null || carrier.state === "inactive"
      ? "ref-inactive"
      : carrier.state === "not-evaluated"
        ? "ref-not-evaluated"
        : refFields === null
          ? "absent-on-merge-target"
          : refFields.parseError
            ? "ref-unreadable"
            : "ref";
  const refReadable = refState === "ref" && refFields !== null && refFields.parseError === null;
  const fromRef = request.authorityMode === "ref";
  // The Provider's ref-derived status must be the SAME reading this snapshot freezes; a disagreement
  // means two ref readers (or a race) — a named diagnostic, never a silent pick.
  if (refReadable && canonicalJson(abiFields.status) !== canonicalJson(refFields!.status)) {
    taskDiagnostics.push("provider-read-face-disagrees-with-carrier:status");
  }

  // Which surface the non-ref values came from. ⛔ This is the Q2 provenance fix: a provider with no
  // filesystem store gives us a DERIVED view-model, and labeling that `worktree`/「the working tree」
  // would name a local file this snapshot never opened.
  const surface: "worktree" | "provider" = fileFields === null ? "provider" : "worktree";

  const read = <T>(field: string, worktreeValue: T | null, refValue: T | null): FieldReading<T> => {
    // `status` PREFERS the ref even in split mode — that is the read-face ruling, and the whole
    // point of the split: a ref-authoritative field that fell back to the working tree whenever the
    // ref happened to be unreadable would resurrect the defect the ruling removed.
    const preferRef = fromRef || (field === "status" && refState !== "ref-inactive");
    const value = preferRef ? (refReadable ? refValue : null) : worktreeValue;
    const authority: FieldAuthority = value === null ? "unknown" : preferRef ? "ref" : surface === "provider" ? "collector" : "worktree";
    const state: SnapshotFieldState = value !== null
      ? authority === "ref" ? "ref" : surface === "provider" ? "provider" : "worktree"
      : preferRef
        ? refState === "ref" ? "absent-in-ref" : refState
        : surface === "provider" ? "missing-in-provider" : "missing-in-worktree";
    return {
      value,
      authority,
      carrier: value === null ? "none" : authority === "ref" ? "merge-target-ref" : surface === "provider" ? "provider-abi" : "worktree",
      state,
      hash: value === null ? null : field === "body" ? sha256Hex(String(value)) : fieldHashOf(value),
      // With no file carrier there is no SECOND side to compare against: `not-evaluated` (缺值 ≠ 不一致).
      refVsWorktree: comparisonOf(refValue, worktreeValue, refReadable, nonRefFields.parseError === null),
    };
  };

  const status = read<string>("status", nonRefFields.status, refFields?.status ?? null);
  const title = read<string>("title", nonRefFields.title, refFields?.title ?? null);
  const labels = read<string[]>("labels", nonRefFields.labels, refFields?.labels ?? null);
  const dependsOn = read<string[]>("dependsOn", nonRefFields.dependsOn, refFields?.dependsOn ?? null);
  const goalAc = read<string>("goalAc", nonRefFields.goalAc, refFields?.goalAc ?? null);
  const body = read<string>("body", nonRefFields.body, refFields?.body ?? null);

  if (status.value === null) taskDiagnostics.push(`status:${status.state} — no status was read from its carrier; ⛔ no default (todo) is substituted`);
  if (body.value === null) taskDiagnostics.push("body:absent — the row carries no body text, so its shape is UNKNOWN rather than empty");

  const frozenBody = body.value ?? "";
  const scan = scanSections(frozenBody);
  const record: DomainSnapshotTask = {
    taskId: row.id,
    title,
    status,
    labels,
    dependsOn,
    goalAc,
    body,
    shape: scan.shape,
    shapeState: scan.shapeState,
    absentSlots: scan.absentSlots,
    unmappedHeadings: scan.unmappedHeadings,
    sections: scan.sections,
    diagnostics: taskDiagnostics,
    recordHash: "",
  };
  record.recordHash = computeTaskRecordHash(record);
  return record;
}

interface SectionScanBundle {
  shape: string;
  shapeState: ShapeState;
  absentSlots: string[];
  unmappedHeadings: string[];
  sections: DomainSnapshotSection[];
}

/** Freeze every `##` block of the body (mapped, repeated and unregistered alike) plus one `absent`
 *  row per slot the shape declares and the body does not carry. ONE scan of the body feeds all of
 *  it — the shipping scanner is the only heading judge (⛔ no second parser). */
export function scanSections(body: string): SectionScanBundle {
  const scan = scanTaskSections(body);
  const blocks = sectionBlocks(body).filter((block) => block.depth === 2);
  const mapped = [...scan.sections];
  const rows: DomainSnapshotSection[] = [];
  let next = 0;
  for (const block of blocks) {
    const mappedRow = mapped[next] && mapped[next].heading === block.heading ? mapped[next] : null;
    if (mappedRow) {
      next += 1;
      rows.push({
        slot: mappedRow.slot,
        occurrence: mappedRow.occurrence,
        heading: block.heading,
        canonicalHeading: mappedRow.canonicalHeading,
        state: "present",
        order: rows.length,
        contentHash: mappedRow.sourceHash,
        nonWhitespaceChars: mappedRow.nonWhitespaceChars,
        canonicalContent: mappedRow.canonicalContent,
        headingSpan: rawSpan(body, block.headingSpan),
        contentSpan: rawSpan(body, block.contentSpan),
      });
      continue;
    }
    const canonicalContent = canonicalizeSectionContent(block.content);
    rows.push({
      slot: null,
      occurrence: null,
      heading: block.heading,
      canonicalHeading: null,
      // An H2 heading no registered variant matches: EVIDENCE of a section the contract does not
      // name — frozen with its span, and never counted as a mapped section.
      state: "unrecognized",
      order: rows.length,
      contentHash: null,
      nonWhitespaceChars: canonicalContent.replace(/\s/g, "").length,
      canonicalContent,
      headingSpan: rawSpan(body, block.headingSpan),
      contentSpan: rawSpan(body, block.contentSpan),
    });
  }
  if (scan.shapeState === "recognized") {
    const contract = contractForShape(scan.shape);
    for (const slot of scan.absentSlots) {
      const canonicalHeading = contract?.slots.find((s) => s.slot === slot)?.canonicalHeading ?? null;
      rows.push({
        slot,
        occurrence: null,
        heading: canonicalHeading ?? slot,
        canonicalHeading,
        state: "absent",
        order: rows.length,
        contentHash: null,
        nonWhitespaceChars: 0,
        canonicalContent: null,
        headingSpan: null,
        contentSpan: null,
      });
    }
  }
  return {
    shape: scan.shape,
    shapeState: scan.shapeState,
    absentSlots: scan.absentSlots,
    unmappedHeadings: rows.filter((s) => s.state === "unrecognized").map((s) => s.heading),
    sections: rows,
  };
}

// ── content addressing ──────────────────────────────────────────────────────────────────────

/** The task row's record hash: every field, section and diagnostic EXCEPT the hash itself. */
export function computeTaskRecordHash(task: DomainSnapshotTask): string {
  const rest: Record<string, unknown> = { ...(task as unknown as Record<string, unknown>) };
  delete rest.recordHash;
  return sha256Hex(canonicalJson(rest));
}

/** What the manifest hash COVERS. ⛔ Excludes `selection.displayWindow` (a display preference) and
 *  every observation instant (`observedThrough`), so re-reading an unchanged store at a later time
 *  is the SAME input — while a changed authority, body, selection or coverage state is a different
 *  one. */
export function manifestHashInput(manifest: DomainSnapshotManifest): Record<string, unknown> {
  const sortedTasks = [...manifest.tasks].sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0));
  const selection = manifest.selection;
  return {
    schema: manifest.schema,
    workspaceScope: manifest.workspaceScope,
    provider: manifest.provider,
    selection: {
      mode: selection.mode,
      // Roots keep their DECLARED order (it is an input); the resolved set is sorted because a set
      // has no order.
      roots: [...selection.roots],
      closure: selection.closure,
      resolvedIds: sortIds(selection.resolvedIds),
      exclusions: [...selection.exclusions]
        .map((x) => ({ id: x.id, reason: x.reason }))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    },
    authority: manifest.authority,
    // The fact bundle's address is part of the content address ⇔ a bundle was frozen. ⛔ Absent is
    // OMITTED (not `null`): a legacy snapshot's manifest hash input stays byte-identical, so its
    // snapshot id still re-derives.
    ...(manifest.facts
      ? {
          facts: {
            schema: manifest.facts.schema,
            factsHash: manifest.facts.factsHash,
            families: [...manifest.facts.families]
              .sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0))
              .map((family) => ({ ...family })),
          },
        }
      : {}),
    sources: manifest.sources.map((cov) => ({
      source: cov.source,
      state: cov.state,
      authority: cov.authority,
      authorityByField: cov.authorityByField,
      recordCount: cov.recordCount,
      omitted: cov.omitted,
      diagnostics: [...cov.diagnostics].sort(),
    })),
    tasks: sortedTasks,
    danglingDependencies: [...manifest.danglingDependencies].sort((a, b) =>
      a.taskId !== b.taskId ? (a.taskId < b.taskId ? -1 : 1) : a.dependency < b.dependency ? -1 : a.dependency > b.dependency ? 1 : 0,
    ),
    malformed: [...manifest.malformed].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0)),
    diagnostics: [...manifest.diagnostics].sort(),
    complete: manifest.complete,
  };
}

export function computeManifestHash(manifest: DomainSnapshotManifest): string {
  return sha256Hex(stableStringify(manifestHashInput(manifest)));
}

/** The snapshot's content address: the manifest hash + every row's record hash. ⛔ The document's
 *  clocks (`frozenAt`, `observedThrough`) and the plan binding are OUTSIDE it — they are metadata,
 *  not source. */
export function computeSnapshotId(input: { manifestHash: string; tasks: readonly DomainSnapshotTask[] }): string {
  const rows = [...input.tasks]
    .sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0))
    .map((task) => ({ taskId: task.taskId, recordHash: task.recordHash }));
  return SNAPSHOT_ID_PREFIX + sha256Hex(stableStringify({ manifestHash: input.manifestHash, tasks: rows }));
}

// ── coverage ───────────────────────────────────────────────────────────────────────────────

function buildSnapshotSources(input: {
  tasks: readonly DomainSnapshotTask[];
  malformed: readonly { file: string; error: string }[];
  request: SnapshotRequest;
  observedThrough: string;
  facts?: DomainFactsBundle | null;
}): SourceCoverage[] {
  // MEASURED, not declared: the coverage table describes what this read produced. A provider with
  // no filesystem surface reports `collector`, not `worktree`/`ref`.
  const measured = measuredAuthorityByField(input.tasks);
  const authorityByFieldMap = measured.map((entry) => ({ field: entry.field, authority: entry.authority }));
  // The SOURCE-level authority summarises the fields that WERE read: a field nobody carried is
  // `unknown` per field, but it does not make the whole source 「mixed」 — 「没读到」 and 「两个来源」
  // are different facts and the per-field table above already names which is which.
  const measuredAuthorities = new Set(measured.filter((entry) => entry.authority !== "unknown").map((entry) => entry.authority));
  const sourceAuthority: FieldAuthority = measuredAuthorities.size === 0 ? "unknown" : measuredAuthorities.size === 1 ? [...measuredAuthorities][0] : "mixed";
  const taskCoverage: SourceCoverage =
    input.malformed.length > 0
      ? {
          source: "task",
          state: "truncated",
          authority: input.tasks.length === 0 ? "unknown" : sourceAuthority,
          authorityByField: authorityByFieldMap,
          recordCount: input.tasks.length,
          omitted: input.malformed.length,
          observedThrough: input.observedThrough,
          diagnostics: [
            `read-partial: ${input.malformed.length} task file(s) could not be parsed and are NOT in this snapshot`,
            ...input.malformed.slice(0, 3).map((m) => `malformed:${m.file}: ${m.error}`),
          ],
        }
      : {
          source: "task",
          state: input.tasks.length === 0 ? "evaluated-zero" : "evaluated-nonzero",
          authority: input.tasks.length === 0 ? "unknown" : sourceAuthority,
          authorityByField: authorityByFieldMap,
          recordCount: input.tasks.length,
          omitted: null,
          observedThrough: input.observedThrough,
          diagnostics: [],
        };
  if (input.facts) {
    const coverage = [taskCoverage, ...factCoverageRows(input.facts)];
    const familyIssues: ValidationIssue[] = [];
    coverage.forEach((entry, index) => validateSourceCoverage(entry, `coverage[${index}]`, familyIssues));
    if (familyIssues.length > 0) {
      taskCoverage.diagnostics.push(`coverage-self-check-failed: ${familyIssues.map((i) => `${i.code}@${i.path}`).join(",")}`);
    }
    return coverage;
  }
  const familyCoverage: SourceCoverage[] = describeFactSources(shippingFactSourceRegistry())
    .filter((row) => row.source !== "task")
    .map((row) => ({
      source: row.source,
      state: row.state,
      authority: "unknown" as FieldAuthority,
      authorityByField: [],
      recordCount: null,
      omitted: null,
      observedThrough: null,
      diagnostics: [
        row.registrationId === null
          ? `${row.source}: no collector is registered for this family — \`unimported\` (「这一族存在，采集器未接入」), which is NOT \`evaluated-zero\``
          : `${row.source}: registered as ${row.registrationId}`,
      ],
    }));
  const coverage = [taskCoverage, ...familyCoverage];
  const issues: ValidationIssue[] = [];
  coverage.forEach((entry, index) => validateSourceCoverage(entry, `coverage[${index}]`, issues));
  if (issues.length > 0) {
    // A coverage entry this module emits but the contract refuses is a programming error; surface it
    // on the entry rather than letting an invalid coverage table be published as evaluated.
    taskCoverage.diagnostics.push(`coverage-self-check-failed: ${issues.map((i) => `${i.code}@${i.path}`).join(",")}`);
  }
  return coverage;
}

// ── projections ────────────────────────────────────────────────────────────────────────────

function subjectOf(taskId: string): SubjectRef {
  return { localId: taskId, state: "resolved", subjectId: taskId, label: null };
}

function domainField<T>(reading: FieldReading<T>): DomainField<T> {
  return { value: reading.value, authority: reading.authority };
}

/** The task's raw spans as contract evidence references — one per frozen section that carries a
 *  span (repeated headings stay distinct by `evidenceId`). Used by the contract projection so the
 *  SHIPPING validator re-checks every span. */
export function snapshotTaskEvidence(task: DomainSnapshotTask, options: { workspaceScope: string; observedAt: TemporalReading }): EvidenceRef[] {
  const refs: EvidenceRef[] = [];
  for (const section of task.sections) {
    const spansIn = [section.headingSpan, section.contentSpan].filter((span): span is EvidenceSpan => span !== null);
    if (spansIn.length === 0) continue;
    refs.push({
      evidenceId: `ev:${task.taskId}:${section.slot ?? "unmapped"}#${section.occurrence ?? `block-${section.order}`}`,
      locator: {
        workspaceScope: options.workspaceScope,
        source: "task",
        ref: task.taskId,
        selector: section.canonicalHeading ?? section.heading,
      },
      spans: spansIn,
      observedAt: options.observedAt,
    });
  }
  return refs;
}

/** The contract-shaped task semantics a later report stage consumes. A PROJECTION of the snapshot
 *  row (the snapshot is the one frozen view; this adds no reading of its own).
 *
 *  Two expressiveness limits of the contract's `DomainTaskSection` are handled HERE, explicitly:
 *   · it has no `occurrence`, so its identity is `slot+heading` — repeated instances of one heading
 *     collapse to ONE row here while every instance stays in `task.sections`/evidence. The snapshot
 *     (this task's artifact) is lossless; the contract view is the canonical SECTION KIND set.
 *   · an unregistered heading has no slot, so it cannot be projected at all; it remains in
 *     `task.sections` and `task.unmappedHeadings`. */
export function snapshotTaskSemantics(task: DomainSnapshotTask, options: { workspaceScope: string; observedAt: TemporalReading }): DomainTaskSemantics {
  const sections: DomainTaskSection[] = [];
  const seen = new Set<string>();
  for (const section of task.sections) {
    if (section.slot === null) continue;
    const identity = `${String(section.slot)}#${section.heading}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    sections.push({
      slot: String(section.slot),
      heading: section.heading,
      state: section.state,
      // The snapshot keeps the scanner's namespace-qualified `sha256:<hex>` (the SAME spelling the
      // plan reports as `sourceHash`, so the two can be compared field-by-field); the contract's
      // `DomainTaskSection.contentHash` is bare 64-hex, so the projection strips the prefix and
      // nothing else.
      contentHash: section.contentHash === null ? null : section.contentHash.replace(/^sha256:/, ""),
    });
  }
  return {
    taskId: task.taskId,
    subject: subjectOf(task.taskId),
    status: domainField(task.status),
    labels: domainField(task.labels),
    bodyHash: { value: task.body.hash, authority: task.body.authority },
    sections,
    evidence: snapshotTaskEvidence(task, options),
  };
}

/** The Provider view-model a plan builder consumes — built from the FROZEN row, never from disk. */
export function snapshotTaskLike(task: DomainSnapshotTask): TaskLike {
  return {
    id: task.taskId,
    title: task.title.value ?? "",
    status: task.status.value,
    labels: task.labels.value ?? [],
    depends_on: task.dependsOn.value,
    body: task.body.value ?? "",
  };
}

/** Build the zero-model plan from the frozen rows only: it re-reads nothing, so the plan and the
 *  snapshot cannot describe different corpora. */
export function planFromFrozenSnapshot(
  snapshot: DomainHistorySnapshot,
  options: { root: string; servedModel?: string; now?: () => Date },
): ReportPlanDocument {
  return buildReportPlanDocument(
    {
      tasks: snapshot.tasks.map(snapshotTaskLike),
      malformed: snapshot.manifest.malformed,
      pages: 1,
      total: snapshot.tasks.length,
      provider: snapshot.manifest.provider,
    },
    { root: options.root, servedModel: options.servedModel, now: options.now },
  );
}

export type PlanBindResult =
  | { ok: true; snapshot: DomainHistorySnapshot; fingerprint: string }
  | {
      ok: false;
      code: "plan-not-evaluated" | "plan-rows-truncated" | "plan-scope-mismatch" | "plan-source-mismatch" | "plan-task-set-mismatch";
      reason: string;
      mismatches: string[];
    };

/** Verify that a plan was built from EXACTLY this snapshot, then bind its fingerprint to it. The
 *  binding is metadata (it does not move the content address) — the SOURCE identity comes from the
 *  manifest, the PLAN identity from its own fingerprint. */
export function bindPlanToSnapshot(snapshot: DomainHistorySnapshot, plan: ReportPlanDocument): PlanBindResult {
  const fingerprint = reportPlanFingerprint(plan);
  if (fingerprint.ok !== true) return { ok: false, code: fingerprint.code, reason: fingerprint.reason, mismatches: [] };
  if (plan.workspaceScope !== snapshot.manifest.workspaceScope) {
    return {
      ok: false,
      code: "plan-scope-mismatch",
      reason: `the plan was computed for ${JSON.stringify(plan.workspaceScope)}, the snapshot for ${JSON.stringify(snapshot.manifest.workspaceScope)}`,
      mismatches: [],
    };
  }
  const plannedIds = plan.tasks.map((row) => row.taskId).sort();
  const frozenIds = snapshot.tasks.map((task) => task.taskId).sort();
  if (canonicalJson(plannedIds) !== canonicalJson(frozenIds)) {
    const onlyPlan = plannedIds.filter((id) => !frozenIds.includes(id));
    const onlyFrozen = frozenIds.filter((id) => !plannedIds.includes(id));
    return {
      ok: false,
      code: "plan-task-set-mismatch",
      reason: `the plan and the snapshot select different ids (plan-only: ${onlyPlan.slice(0, 3).join(",") || "none"}; snapshot-only: ${onlyFrozen.slice(0, 3).join(",") || "none"})`,
      mismatches: [...onlyPlan.map((id) => `plan-only:${id}`), ...onlyFrozen.map((id) => `snapshot-only:${id}`)],
    };
  }
  const mismatches: string[] = [];
  const byId = new Map(plan.tasks.map((row) => [row.taskId, row]));
  for (const task of snapshot.tasks) {
    const row = byId.get(task.taskId)!;
    const planned = (row.sections ?? []).map((section) => `${section.slot}#${section.occurrence}:${section.sourceHash}`).sort();
    const frozen = task.sections
      .filter((section) => section.slot !== null && section.contentHash !== null)
      .map((section) => `${section.slot}#${section.occurrence}:${section.contentHash}`)
      .sort();
    if (canonicalJson(planned) !== canonicalJson(frozen)) {
      mismatches.push(`task:${task.taskId}: sections differ (plan ${planned.length}, frozen ${frozen.length})`);
    }
    const plannedUnmapped = [...(row.unmappedHeadings ?? [])].sort();
    const frozenUnmapped = [...task.unmappedHeadings].sort();
    if (canonicalJson(plannedUnmapped) !== canonicalJson(frozenUnmapped)) {
      mismatches.push(`task:${task.taskId}: unmapped headings differ`);
    }
  }
  if (mismatches.length > 0) {
    return {
      ok: false,
      code: "plan-source-mismatch",
      reason: `${mismatches.length} task row(s) do not match the frozen source — the plan was NOT computed from this snapshot`,
      mismatches,
    };
  }
  const bound: DomainHistorySnapshot = {
    ...snapshot,
    planFingerprint: fingerprint.fingerprint,
    planBinding: {
      schema: DOMAIN_HISTORY_PLAN_BINDING_SCHEMA,
      state: "bound",
      planFingerprint: fingerprint.fingerprint,
      manifestHash: snapshot.manifestHash,
      reason: null,
      at: new Date().toISOString(),
    },
  };
  return { ok: true, snapshot: bound, fingerprint: fingerprint.fingerprint };
}

// ── verification ───────────────────────────────────────────────────────────────────────────

export interface SnapshotVerificationIssue {
  code: string;
  path: string;
  message: string;
}

export interface SnapshotVerification {
  /** `ok` — every invariant held. `invalid` — the artifact is readable and WRONG. `not-evaluated` —
   *  the input is not a snapshot at all, so nothing could be judged (⛔ not a pass). */
  state: "ok" | "invalid" | "not-evaluated";
  issues: SnapshotVerificationIssue[];
  snapshot: DomainHistorySnapshot | null;
}

const SNAPSHOT_KEYS = ["schema", "contractVersion", "producerVersion", "snapshotId", "manifestHash", "manifest", "tasks", "frozenAt", "planFingerprint", "planBinding", "evaluated", "reason", "facts"] as const;
const MANIFEST_KEYS = ["schema", "workspaceScope", "provider", "selection", "authority", "providerRead", "sources", "facts", "tasks", "danglingDependencies", "malformed", "display", "diagnostics", "complete", "observedThrough"] as const;
const TASK_KEYS = ["taskId", "title", "status", "labels", "dependsOn", "goalAc", "body", "shape", "shapeState", "absentSlots", "unmappedHeadings", "sections", "diagnostics", "recordHash"] as const;
const FIELD_KEYS = ["value", "authority", "carrier", "state", "hash", "refVsWorktree"] as const;
const SECTION_KEYS = ["slot", "occurrence", "heading", "canonicalHeading", "state", "order", "contentHash", "nonWhitespaceChars", "canonicalContent", "headingSpan", "contentSpan"] as const;
const SPAN_KEYS = ["start", "end", "rawHash", "excerpt", "excerptHash"] as const;

function verifyKey(value: unknown, allowed: readonly string[], at: string, issues: SnapshotVerificationIssue[]): void {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    issues.push({ code: "shape-invalid", path: at, message: "expected an object" });
    return;
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (!allowed.includes(key)) issues.push({ code: "unknown-field", path: `${at}.${key}`, message: `unknown field ${JSON.stringify(key)} — the snapshot's field set is CLOSED` });
  }
}

/**
 * Re-derive every invariant a consumer relies on, from the artifact ITSELF.
 *
 * ⛔ This never trusts a stored hash: the manifest hash, the snapshot id and every row's record hash
 * are RECOMPUTED from the content beside them, every span is re-sliced out of the frozen body, and
 * the mapped-section set is re-scanned by the shipping scanner. A tampered body, a swapped root, a
 * relabelled authority or a stale plan fingerprint therefore cannot pass as 「the frozen input」.
 */
export function verifyDomainHistorySnapshot(input: unknown, options: { plan?: ReportPlanDocument } = {}): SnapshotVerification {
  const issues: SnapshotVerificationIssue[] = [];
  if (input === null || input === undefined || typeof input !== "object" || Array.isArray(input)) {
    return { state: "not-evaluated", issues: [], snapshot: null };
  }
  const doc = input as Record<string, unknown>;
  verifyKey(doc, SNAPSHOT_KEYS, "", issues);
  if (doc.schema !== DOMAIN_HISTORY_SNAPSHOT_SCHEMA) {
    issues.push({ code: "schema-mismatch", path: "schema", message: `expected ${JSON.stringify(DOMAIN_HISTORY_SNAPSHOT_SCHEMA)} (got ${JSON.stringify(doc.schema)})` });
    return { state: "invalid", issues, snapshot: null };
  }
  if (doc.contractVersion !== DOMAIN_HISTORY_CONTRACT_VERSION) {
    issues.push({ code: "contract-version-mismatch", path: "contractVersion", message: `the snapshot was frozen under ${JSON.stringify(doc.contractVersion)}, this code validates ${JSON.stringify(DOMAIN_HISTORY_CONTRACT_VERSION)}` });
  }
  const manifest = doc.manifest as Record<string, unknown> | undefined;
  verifyKey(manifest, MANIFEST_KEYS, "manifest", issues);
  const tasksIn = Array.isArray(doc.tasks) ? (doc.tasks as Array<Record<string, unknown>>) : null;
  if (tasksIn === null) issues.push({ code: "shape-invalid", path: "tasks", message: "tasks must be an array" });
  if (!manifest || tasksIn === null) return { state: "invalid", issues, snapshot: null };

  // ── the CONTRACT judges its own sub-documents ──────────────────────────────────────────
  const contractIssues: ValidationIssue[] = [];
  validateCorpusSelection(manifest.selection, "manifest.selection", contractIssues);
  if (Array.isArray(manifest.sources)) {
    (manifest.sources as unknown[]).forEach((entry, index) => validateSourceCoverage(entry, `manifest.sources[${index}]`, contractIssues));
  }
  for (const issue of contractIssues) issues.push({ code: issue.code, path: issue.path, message: issue.message });

  const typedManifest = manifest as unknown as DomainSnapshotManifest;
  const recomputedManifestHash = computeManifestHash(typedManifest);
  if (recomputedManifestHash !== doc.manifestHash) {
    issues.push({
      code: "manifest-hash-mismatch",
      path: "manifestHash",
      message: `the manifest hashes to ${recomputedManifestHash}, the document names ${JSON.stringify(doc.manifestHash)} — the selection, an authority or a frozen field was changed after the freeze`,
    });
  }
  // ── the frozen FACTS, re-derived ─────────────────────────────────────────────────────────
  // The bundle is re-verified through the collector's OWN verifier, its address is compared with
  // the manifest's block, its scope/selection with the manifest's, and every family's state/count
  // with the coverage row that claims to describe it. A carried bundle nobody re-derived would be
  // exactly the 「facts in an unused manifest」 this cohort exists to prevent.
  const factsBlock = typedManifest.facts;
  const carriedFacts = doc.facts;
  if (factsBlock !== undefined) {
    if (carriedFacts === undefined || carriedFacts === null) {
      issues.push({ code: "facts-block-without-bundle", path: "facts", message: "manifest.facts names a frozen bundle but the document carries none — the coverage rows would cite facts no reader can re-derive" });
    } else {
      const factsVerdict = verifyDomainFacts(carriedFacts);
      for (const issue of factsVerdict.issues) issues.push({ code: issue.code, path: `facts.${issue.path}`, message: issue.message });
      const bundle = carriedFacts as DomainFactsBundle;
      if (bundle.factsHash !== factsBlock.factsHash) {
        issues.push({ code: "facts-hash-mismatch", path: "manifest.facts.factsHash", message: `the carried bundle hashes to ${String(bundle.factsHash)}, the manifest names ${JSON.stringify(factsBlock.factsHash)}` });
      }
      if (bundle.workspaceScope !== typedManifest.workspaceScope) {
        issues.push({ code: "facts-scope-mismatch", path: "facts.workspaceScope", message: `the bundle was collected under ${JSON.stringify(bundle.workspaceScope)}, this snapshot's scope is ${JSON.stringify(typedManifest.workspaceScope)}` });
      }
      const selected = canonicalJson([...bundle.selectedTaskIds].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
      const resolved = canonicalJson(sortIds(Array.isArray(typedManifest.selection?.resolvedIds) ? typedManifest.selection.resolvedIds : []));
      if (selected !== resolved) {
        issues.push({ code: "facts-selection-mismatch", path: "facts.selectedTaskIds", message: "the fact bundle was collected over a DIFFERENT task selection than this snapshot froze — its task links would cite rows this corpus does not carry" });
      }
      const sourceRows = Array.isArray(typedManifest.sources) ? (typedManifest.sources as unknown as Array<Record<string, unknown>>) : [];
      for (const family of bundle.families) {
        const row = sourceRows.find((candidate) => candidate.source === family.source);
        if (!row) {
          issues.push({ code: "facts-coverage-missing", path: "manifest.sources", message: `the manifest carries no coverage row for the ${family.source} family the bundle collected` });
          continue;
        }
        if (row.state !== family.state) {
          issues.push({ code: "facts-coverage-mismatch", path: `manifest.sources.${family.source}.state`, message: `the bundle reads ${family.state}, the coverage row reads ${JSON.stringify(row.state)}` });
        }
        if (row.recordCount !== family.recordCount) {
          issues.push({ code: "facts-coverage-mismatch", path: `manifest.sources.${family.source}.recordCount`, message: `the bundle read ${JSON.stringify(family.recordCount)} record(s), the coverage row publishes ${JSON.stringify(row.recordCount)}` });
        }
      }
    }
  } else if (carriedFacts !== undefined) {
    issues.push({ code: "facts-bundle-without-block", path: "facts", message: "the document carries a fact bundle but the manifest's content address does not cover it — a bundle outside the address could be swapped without changing the snapshot" });
  }

  const display = manifest.display as Record<string, unknown> | undefined;
  const displayWindow = display && typeof display === "object" ? (display.window as Record<string, unknown> | null) : undefined;
  if (display === undefined || typeof display !== "object") {
    issues.push({ code: "display-block-missing", path: "manifest.display", message: "the display block is part of the manifest shape (its window must be visible, and visibly non-filtering)" });
  } else if (displayWindow !== null && displayWindow !== undefined) {
    if (displayWindow.affectsCorpus !== false) {
      issues.push({ code: "display-window-affects-corpus", path: "manifest.display.window.affectsCorpus", message: "a display window must declare affectsCorpus=false — a window that filters the corpus is a SELECTION" });
    }
    if (!Array.isArray(display.diagnostics) || display.diagnostics.length === 0) {
      issues.push({ code: "display-block-incomplete", path: "manifest.display.diagnostics", message: "a carried display window must state what it does (and does not) do" });
    }
  }
  const providerRead = manifest.providerRead as Record<string, unknown> | undefined;
  const PROVIDER_READ_STATES = ["paged", "single-response", "unknown"] as const;
  if (!providerRead || typeof providerRead !== "object" || !(PROVIDER_READ_STATES as readonly string[]).includes(String(providerRead.state))) {
    issues.push({ code: "provider-read-unstated", path: "manifest.providerRead", message: `providerRead.state must be one of ${JSON.stringify(PROVIDER_READ_STATES)} — how the store was read is a coverage fact, not an implicit one` });
  } else {
    // RE-DERIVE the enumeration from the artifact's own two numbers. ⛔ The stored label is not
    // trusted: a transport whose count contradicted what it handed over must not be able to call
    // itself complete by writing `enumeration: "consistent"`.
    const received = providerRead.received;
    const total = providerRead.total;
    const expectedEnumeration = total === null ? "not-reported" : total === received ? "consistent" : "incomplete";
    if (!Number.isInteger(received)) {
      issues.push({ code: "provider-read-received-unstated", path: "manifest.providerRead.received", message: "providerRead.received must be the integer number of rows actually handed over" });
    } else if (providerRead.enumeration !== expectedEnumeration) {
      issues.push({
        code: "provider-read-enumeration-mismatch",
        path: "manifest.providerRead.enumeration",
        message: `the transport reports total=${JSON.stringify(total)} against received=${String(received)}, which is ${JSON.stringify(expectedEnumeration)}, but the artifact names ${JSON.stringify(providerRead.enumeration)}`,
      });
    }
    if (expectedEnumeration === "incomplete" && typedManifest.complete !== false) {
      issues.push({
        code: "provider-read-incomplete-certified-complete",
        path: "manifest.complete",
        message: `manifest.complete=true while the transport's count (total=${String(total)}) contradicts the ${String(received)} row(s) it handed over — a corpus with rows missing may not be certified complete`,
      });
    }
  }

  // ── selection ↔ rows ──────────────────────────────────────────────────────────────────
  const resolvedIds = Array.isArray(typedManifest.selection?.resolvedIds) ? [...typedManifest.selection.resolvedIds] : [];
  const rowIds = tasksIn.map((row) => String(row.taskId));
  if (canonicalJson(sortIds(resolvedIds)) !== canonicalJson(sortIds(rowIds))) {
    issues.push({
      code: "selection-freeze-mismatch",
      path: "manifest.selection.resolvedIds",
      message: `the selection names ${resolvedIds.length} id(s) and the row set carries ${rowIds.length} — a snapshot may not freeze ids it did not select, nor claim ids it did not freeze`,
    });
  }
  const manifestRows = Array.isArray(typedManifest.tasks) ? typedManifest.tasks : [];
  if (canonicalJson(sortIds(manifestRows.map((row) => row.taskId))) !== canonicalJson(sortIds(rowIds))) {
    issues.push({ code: "manifest-rows-mismatch", path: "manifest.tasks", message: "manifest.tasks and the frozen rows name different ids" });
  }

  // ── per-row invariants ────────────────────────────────────────────────────────────────
  const typedTasks = tasksIn as unknown as DomainSnapshotTask[];
  for (const [index, row] of tasksIn.entries()) {
    const at = `tasks[${index}]`;
    const task = typedTasks[index];
    verifyKey(row, TASK_KEYS, at, issues);
    if (typeof row.taskId !== "string" || row.taskId === "") {
      issues.push({ code: "shape-invalid", path: `${at}.taskId`, message: "taskId is required" });
      continue;
    }
    for (const field of ["title", "status", "labels", "dependsOn", "goalAc", "body"] as const) {
      const reading = row[field] as Record<string, unknown> | undefined;
      verifyKey(reading, FIELD_KEYS, `${at}.${field}`, issues);
      if (!reading || typeof reading !== "object") continue;
      if (reading.value === null && reading.authority !== "unknown") {
        issues.push({ code: "missing-value-with-authority", path: `${at}.${field}.authority`, message: "value=null requires authority=unknown (缺值 是 未查, 不是一个 ref 权威的空值)" });
      }
      if (reading.value !== null && reading.authority === "unknown") {
        issues.push({ code: "missing-value-with-authority", path: `${at}.${field}.authority`, message: "authority=unknown requires value=null" });
      }
      if (reading.value !== null && typeof reading.hash === "string") {
        const expected = field === "body" ? sha256Hex(String(reading.value)) : fieldHashOf(reading.value);
        if (reading.hash !== expected) {
          issues.push({ code: "field-hash-mismatch", path: `${at}.${field}.hash`, message: "the field hash does not hash the frozen value" });
        }
      }
      if (typeof reading.state !== "string" || !FIELD_STATES.includes(reading.state as SnapshotFieldState)) {
        issues.push({ code: "field-state-unknown", path: `${at}.${field}.state`, message: `state must be one of ${JSON.stringify(FIELD_STATES)} (got ${JSON.stringify(reading.state)})` });
      }
      if (typeof reading.refVsWorktree !== "string" || !(COMPARISON_STATES as readonly string[]).includes(reading.refVsWorktree)) {
        issues.push({ code: "comparison-state-unknown", path: `${at}.${field}.refVsWorktree`, message: `refVsWorktree must be one of ${JSON.stringify(COMPARISON_STATES)}` });
      }
    }
    const frozenBody = typeof (row.body as FieldReading<string>)?.value === "string" ? ((row.body as FieldReading<string>).value as string) : "";
    const bodyHash = (row.body as FieldReading<string>)?.hash ?? null;
    if (bodyHash !== null && bodyHash !== sha256Hex(frozenBody)) {
      issues.push({ code: "body-hash-mismatch", path: `${at}.body.hash`, message: "the body hash does not hash the frozen body text" });
    }
    const sections = Array.isArray(row.sections) ? (row.sections as Array<Record<string, unknown>>) : [];
    const seenIdentities = new Set<string>();
    for (const [sectionIndex, section] of sections.entries()) {
      const sectionPath = `${at}.sections[${sectionIndex}]`;
      verifyKey(section, SECTION_KEYS, sectionPath, issues);
      verifySpan(section.headingSpan, `${sectionPath}.headingSpan`, frozenBody, issues);
      verifySpan(section.contentSpan, `${sectionPath}.contentSpan`, frozenBody, issues);
      if (section.state === "present") {
        if (typeof section.slot !== "string" || section.slot === "") {
          issues.push({ code: "shape-invalid", path: `${sectionPath}.slot`, message: "a PRESENT section names its canonical slot" });
        }
        if (!Number.isInteger(section.occurrence)) {
          issues.push({ code: "shape-invalid", path: `${sectionPath}.occurrence`, message: "a PRESENT section names its occurrence index" });
        }
        const identity = `${String(section.slot)}#${String(section.occurrence)}`;
        if (seenIdentities.has(identity)) {
          issues.push({ code: "section-duplicate-occurrence", path: sectionPath, message: `duplicate slot+occurrence ${JSON.stringify(identity)} — repeated headings must have distinct identities` });
        }
        seenIdentities.add(identity);
        const span = section.contentSpan as EvidenceSpan | null;
        if (span === null) {
          issues.push({ code: "span-missing", path: `${sectionPath}.contentSpan`, message: "a PRESENT section must cite the bytes it was read from" });
        } else {
          const canonical = canonicalizeSectionContent(span.excerpt ?? "");
          if (canonical !== section.canonicalContent) {
            issues.push({ code: "section-canonical-content-mismatch", path: `${sectionPath}.canonicalContent`, message: "canonicalContent is not the canonicalization of the cited raw slice" });
          }
          const expectedHash = sectionSourceHash(String(section.canonicalHeading ?? ""), canonical);
          if (expectedHash !== section.contentHash) {
            issues.push({ code: "section-hash-mismatch", path: `${sectionPath}.contentHash`, message: "contentHash is not the section hash of the cited raw slice" });
          }
        }
      } else if (section.contentHash !== null) {
        issues.push({ code: "section-state-mismatch", path: `${sectionPath}.contentHash`, message: `state=${JSON.stringify(section.state)} requires contentHash=null` });
      }
      if (section.state === "absent" && (section.headingSpan !== null || section.contentSpan !== null)) {
        issues.push({ code: "section-state-mismatch", path: sectionPath, message: "an ABSENT slot cites no bytes" });
      }
    }

    // The scanner is the ONE judge of which headings are mapped: re-scan the frozen body and
    // compare the whole projection (a dropped or invented row is a named failure).
    const rescan = scanTaskSections(frozenBody);
    const rescannedPresent = rescan.sections.map((s) => `${s.slot}#${s.occurrence}:${s.sourceHash}`).sort();
    const frozenPresent = sections
      .filter((s) => s.state === "present")
      .map((s) => `${String(s.slot)}#${String(s.occurrence)}:${String(s.contentHash)}`)
      .sort();
    if (canonicalJson(rescannedPresent) !== canonicalJson(frozenPresent)) {
      issues.push({
        code: "section-scan-mismatch",
        path: `${at}.sections`,
        message: `the frozen mapped sections (${frozenPresent.length}) are not what the shipping scanner reads from the frozen body (${rescannedPresent.length})`,
      });
    }
    const rescannedUnmapped = rescan.unmappedHeadings.slice().sort();
    const frozenUnmapped = sections.filter((s) => s.state === "unrecognized").map((s) => String(s.heading)).sort();
    if (canonicalJson(rescannedUnmapped) !== canonicalJson(frozenUnmapped)) {
      issues.push({ code: "section-scan-mismatch", path: `${at}.sections`, message: `the frozen unregistered headings (${frozenUnmapped.length}) are not what the shipping scanner reads (${rescannedUnmapped.length})` });
    }
    if (task.shapeState !== rescan.shapeState) {
      issues.push({ code: "shape-state-mismatch", path: `${at}.shapeState`, message: `frozen ${JSON.stringify(task.shapeState)}, scanner reads ${JSON.stringify(rescan.shapeState)}` });
    }

    const recomputedRecordHash = computeTaskRecordHash(task);
    if (recomputedRecordHash !== row.recordHash) {
      issues.push({ code: "record-hash-mismatch", path: `${at}.recordHash`, message: `the row hashes to ${recomputedRecordHash}, the document names ${JSON.stringify(row.recordHash)}` });
    }
  }

  // ── snapshot id ───────────────────────────────────────────────────────────────────────
  const recomputedId = computeSnapshotId({ manifestHash: recomputedManifestHash, tasks: typedTasks });
  if (recomputedId !== doc.snapshotId) {
    issues.push({ code: "snapshot-id-mismatch", path: "snapshotId", message: `the frozen rows hash to ${recomputedId}, the document names ${JSON.stringify(doc.snapshotId)}` });
  }

  // ── the contract's own per-task judge (spans, locators, authority pairing) ────────────
  const observedClock: TemporalReading = {
    basis: "observed",
    precision: "second",
    at: typeof typedManifest.observedThrough === "string" ? typedManifest.observedThrough : "1970-01-01T00:00:00Z",
    interval: null,
  };
  const projectionIssues: ValidationIssue[] = [];
  typedTasks.forEach((task, index) => {
    validateTaskSemanticsItem(
      snapshotTaskSemantics(task, { workspaceScope: typedManifest.workspaceScope, observedAt: observedClock }),
      `projection.tasks[${index}]`,
      typedManifest.workspaceScope,
      projectionIssues,
    );
  });
  for (const issue of projectionIssues) issues.push({ code: issue.code, path: issue.path, message: issue.message });

  // ── the authority SUMMARY must BE the rows it summarizes ────────────────────────────────
  // A summary block that names a carrier the rows did not use is the invented-provenance defect
  // (Q2 counterexample `provider-view-mislabeled-as-worktree-and-ref`): the per-field rows are the
  // reading, so the manifest's `byField` is RE-DERIVED here and compared.
  {
    const storedByField = (typedManifest.authority as unknown as Record<string, unknown> | undefined)?.byField;
    const derived = measuredAuthorityByField(typedTasks);
    if (canonicalJson(storedByField) !== canonicalJson(derived)) {
      issues.push({
        code: "authority-summary-disagrees-with-rows",
        path: "manifest.authority.byField",
        message: `the authority summary (${JSON.stringify(storedByField)}) is not what the frozen rows were read from (${JSON.stringify(derived)}) — a summary may not name a carrier no field used`,
      });
    }
    const carrierState = (typedManifest.authority as unknown as Record<string, unknown> | undefined)?.carrierState;
    if (carrierState === "ref-inactive") {
      const claimsRef = derived.filter((entry) => entry.authority === "ref");
      if (claimsRef.length > 0) {
        issues.push({
          code: "authority-summary-claims-inactive-ref",
          path: "manifest.authority.byField",
          message: `carrierState=ref-inactive (no merge-target reading) while ${claimsRef.length} field(s) are attributed to the ref: ${claimsRef.map((e) => e.field).join(",")}`,
        });
      }
    }
  }

  // ── the plan binding ─────────────────────────────────────────────────────────────────
  const binding = doc.planBinding as Record<string, unknown> | undefined;
  if (binding && typeof binding === "object") {
    const state = binding.state;
    const fingerprint = binding.planFingerprint;
    if (state === "bound") {
      if (typeof fingerprint !== "string" || !/^fp:[0-9a-f]{64}$/.test(fingerprint)) {
        issues.push({ code: "plan-binding-invalid", path: "planBinding.planFingerprint", message: "state=bound requires an fp:<64 hex> fingerprint" });
      }
      if (fingerprint !== doc.planFingerprint) {
        issues.push({ code: "plan-binding-invalid", path: "planBinding.planFingerprint", message: "the binding and the document name different plan fingerprints" });
      }
      if (binding.manifestHash !== doc.manifestHash) {
        issues.push({ code: "plan-binding-invalid", path: "planBinding.manifestHash", message: "the bound plan was verified against a DIFFERENT manifest — the plan was not bound to these frozen inputs" });
      }
      // When the caller supplies the PLAN ARTIFACT, the binding is checked against the plan's own
      // bytes: a fingerprint the plan does not produce is a foreign binding, and a stored
      // fingerprint alone could not tell the two apart (硬规则 4c — the quantity must survive to
      // the reading).
      if (options.plan !== undefined) {
        const replayed = reportPlanFingerprint(options.plan);
        if (replayed.ok !== true) {
          issues.push({ code: "plan-fingerprint-unreplayable", path: "planBinding.planFingerprint", message: `the supplied plan has no fingerprint: ${replayed.code}: ${replayed.reason}` });
        } else if (replayed.fingerprint !== fingerprint) {
          issues.push({
            code: "plan-fingerprint-mismatch",
            path: "planBinding.planFingerprint",
            message: `the binding names ${JSON.stringify(fingerprint)} but the supplied plan hashes to ${replayed.fingerprint} — the bound plan is not this plan`,
          });
        }
      }
    } else if (state !== "unbound" && state !== "mismatch") {
      issues.push({ code: "plan-binding-invalid", path: "planBinding.state", message: `planBinding.state must be bound | unbound | mismatch (got ${JSON.stringify(state)})` });
    }
  }
  if (doc.planFingerprint !== null && (typeof doc.planFingerprint !== "string" || !/^fp:[0-9a-f]{64}$/.test(doc.planFingerprint))) {
    issues.push({ code: "plan-binding-invalid", path: "planFingerprint", message: "planFingerprint must be an fp:<64 hex> string or null" });
  }

  return { state: issues.length === 0 ? "ok" : "invalid", issues, snapshot: issues.length === 0 ? (doc as unknown as DomainHistorySnapshot) : null };
}

const FIELD_STATES: readonly SnapshotFieldState[] = [
  "ref",
  "worktree",
  "provider",
  "absent-on-merge-target",
  "ref-inactive",
  "ref-not-evaluated",
  "ref-unreadable",
  "absent-in-ref",
  "missing-in-worktree",
  "missing-in-provider",
];

function verifySpan(value: unknown, at: string, body: string, issues: SnapshotVerificationIssue[]): void {
  if (value === null) return;
  verifyKey(value, SPAN_KEYS, at, issues);
  if (!value || typeof value !== "object") return;
  const span = value as Record<string, unknown>;
  if (!Number.isInteger(span.start) || !Number.isInteger(span.end) || (span.start as number) < 0 || (span.end as number) < (span.start as number)) {
    issues.push({ code: "span-invalid", path: at, message: "start/end must be non-negative integers with end >= start" });
    return;
  }
  if ((span.end as number) > body.length) {
    issues.push({ code: "span-out-of-bounds", path: at, message: `end ${String(span.end)} exceeds the frozen body (${body.length} chars)` });
    return;
  }
  const excerpt = body.slice(span.start as number, span.end as number);
  if (span.excerpt !== excerpt) {
    issues.push({ code: "span-excerpt-mismatch", path: `${at}.excerpt`, message: "the cited excerpt is NOT the frozen body's slice at [start,end) — a canonicalized stand-in may not be cited as raw source" });
  }
  if (span.excerptHash !== sha256Hex(excerpt)) {
    issues.push({ code: "span-hash-mismatch", path: `${at}.excerptHash`, message: "excerptHash does not hash the cited slice" });
  }
  if (span.rawHash !== sha256Hex(excerpt)) {
    issues.push({ code: "span-hash-mismatch", path: `${at}.rawHash`, message: "rawHash does not hash the raw bytes of the cited slice" });
  }
}

// ── execution: the frozen input, or a named refusal ───────────────────────────────────────

export interface SourceChange {
  taskId: string;
  kind: "added" | "removed" | "field-changed" | "section-changed";
  field: string | null;
  before: string | null;
  after: string | null;
}

export interface ExecutionInput {
  /** The workspace root the accepted scope was derived from (used to re-derive the SAME scope). */
  root: string;
  accepted: DomainHistorySnapshot;
  /** The plan fingerprint the caller accepted. */
  planFingerprint: string;
  /** The LIVE store reading (a fresh Provider read) and its carrier. */
  current: {
    tasks: SnapshotInputTask[];
    malformed?: Array<{ file: string; error: string }>;
    carrier: AuthorityCarrier | null;
  };
  tasksDir?: string | null;
  /** `reject` (default) refuses a changed source and demands an explicit replan; `replan` returns
   *  the NEW snapshot and leaves the accepted one untouched. ⛔ Never in-place refreezing. */
  onSourceChange?: "reject" | "replan";
  now?: () => Date;
}

export type ExecutionDecision =
  | { state: "execute-frozen"; snapshotId: string; planFingerprint: string; tasks: DomainSnapshotTask[]; reason: string }
  | {
      state: "rejected";
      code: "scope-mismatch" | "plan-not-bound" | "plan-fingerprint-mismatch" | "source-changed" | "source-not-evaluated";
      reason: string;
      changes: SourceChange[];
      required: "explicit-replan" | null;
    }
  | { state: "replanned"; snapshot: DomainHistorySnapshot; changes: SourceChange[]; previous: { snapshotId: string; planFingerprint: string | null }; reason: string };

function requestFromManifest(manifest: DomainSnapshotManifest): SnapshotRequest {
  const selection = manifest.selection;
  return {
    mode: selection.mode,
    roots: [...selection.roots],
    includeDependencies: selection.closure?.includeDependencies ?? false,
    depth: selection.closure?.depth ?? null,
    exclude: selection.exclusions.map((x) => x.id),
    displayWindow:
      selection.displayWindow === null ? null : { from: selection.displayWindow.from, to: selection.displayWindow.to, basis: selection.displayWindow.basis },
    authorityMode: manifest.authority.mode,
  };
}

function diffFrozenSnapshots(before: DomainHistorySnapshot, after: DomainHistorySnapshot): SourceChange[] {
  const changes: SourceChange[] = [];
  const beforeById = new Map(before.tasks.map((t) => [t.taskId, t]));
  const afterById = new Map(after.tasks.map((t) => [t.taskId, t]));
  for (const id of sortIds([...beforeById.keys()])) {
    if (!afterById.has(id)) changes.push({ taskId: id, kind: "removed", field: null, before: beforeById.get(id)!.recordHash, after: null });
  }
  for (const id of sortIds([...afterById.keys()])) {
    if (!beforeById.has(id)) changes.push({ taskId: id, kind: "added", field: null, before: null, after: afterById.get(id)!.recordHash });
  }
  for (const id of sortIds([...beforeById.keys()].filter((key) => afterById.has(key)))) {
    const a = beforeById.get(id)!;
    const b = afterById.get(id)!;
    for (const field of ["title", "status", "labels", "dependsOn", "goalAc", "body"] as const) {
      const left = (a[field] as FieldReading<unknown>).hash;
      const right = (b[field] as FieldReading<unknown>).hash;
      if (left !== right) changes.push({ taskId: id, kind: "field-changed", field, before: left, after: right });
    }
    const leftSections = sectionHashOf(a.sections);
    const rightSections = sectionHashOf(b.sections);
    if (leftSections !== rightSections) changes.push({ taskId: id, kind: "section-changed", field: "sections", before: leftSections, after: rightSections });
  }
  return changes;
}

/**
 * Decide what to execute — and prove it is the ACCEPTED input.
 *
 * Order matters: the plan binding is checked FIRST (an unbound or mismatched plan is refused before
 * any source comparison, so a caller cannot get a "source unchanged" verdict for a plan nobody
 * accepted), then the store is re-read under the SAME selection and authority, and only an identical
 * content address yields `execute-frozen` — carrying the FROZEN rows, not the live ones.
 */
export function resolveExecution(input: ExecutionInput): ExecutionDecision {
  const accepted = input.accepted;
  if (workspaceScopeFor(input.root) !== accepted.manifest.workspaceScope) {
    return {
      state: "rejected",
      code: "scope-mismatch",
      reason: `the given root scopes to ${JSON.stringify(workspaceScopeFor(input.root))}, the accepted snapshot to ${JSON.stringify(accepted.manifest.workspaceScope)}`,
      changes: [],
      required: null,
    };
  }
  const binding = accepted.planBinding;
  if (!binding || binding.state !== "bound") {
    return {
      state: "rejected",
      code: "plan-not-bound",
      reason: `the accepted snapshot has no bound plan (${binding?.state ?? "no binding"}${binding?.reason ? `: ${binding.reason}` : ""}) — bind a plan before executing`,
      changes: [],
      required: null,
    };
  }
  if (accepted.planFingerprint !== input.planFingerprint) {
    return {
      state: "rejected",
      code: "plan-fingerprint-mismatch",
      reason: `the accepted plan fingerprint is ${JSON.stringify(accepted.planFingerprint)}, the caller asks to execute ${JSON.stringify(input.planFingerprint)} — a different plan is a different execution`,
      changes: [],
      required: null,
    };
  }
  const refrozen = freezeDomainHistorySnapshot({
    root: input.root,
    provider: accepted.manifest.provider,
    tasks: input.current.tasks,
    malformed: input.current.malformed ?? [],
    carrier: input.current.carrier,
    request: requestFromManifest(accepted.manifest),
    tasksDir: input.tasksDir ?? null,
    now: input.now,
  });
  if (refrozen.ok !== true) {
    return {
      state: "rejected",
      code: "source-not-evaluated",
      reason: `the live store could not be re-read under the accepted selection: ${refrozen.code}: ${refrozen.reason}`,
      changes: [],
      required: null,
    };
  }
  const changes = diffFrozenSnapshots(accepted, refrozen.snapshot);
  if (refrozen.snapshot.snapshotId === accepted.snapshotId) {
    return {
      state: "execute-frozen",
      snapshotId: accepted.snapshotId,
      planFingerprint: accepted.planFingerprint,
      // ⛔ The FROZEN rows: even an identical re-read must not swap the bytes the plan was verified
      // against, so the execution reads exactly the rows a reader can re-derive from the artifact.
      tasks: accepted.tasks,
      reason: "the live source re-read to the SAME content address — executing the accepted frozen plan",
    };
  }
  if (input.onSourceChange === "replan") {
    return {
      state: "replanned",
      snapshot: refrozen.snapshot,
      changes,
      previous: { snapshotId: accepted.snapshotId, planFingerprint: accepted.planFingerprint },
      reason: `the source changed after the freeze (${changes.length} change(s)); a NEW snapshot ${refrozen.snapshot.snapshotId} was frozen — the accepted plan must be rebuilt and rebound, ⛔ the old fingerprint does not carry over`,
    };
  }
  return {
    state: "rejected",
    code: "source-changed",
    reason: `the live source no longer re-reads to the accepted content address (${changes.length} change(s)) — an explicit replan is required; the frozen corpus is never refrozen, expanded or trimmed in place`,
    changes,
    required: "explicit-replan",
  };
}
