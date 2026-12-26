// report-plan.ts — the ZERO-MODEL-CALL plan of a workspace's whole task store against the canonical
// section contract (task gap-quay-semantic-section-contract-cache, GOAL-920 S1).
//
// ── WHAT IT IS ─────────────────────────────────────────────────────────────────────────────────
// The projection every later step reads: for every task in the store, its shape state and every
// canonical section instance with its semantic key; for the cache, how many instances are already
// answered (`hit`), unanswered (`miss`), not-extractable (`deferred`), deleted (`tombstoned`) or
// broken (`dangling`); and the cache scope a report run would reuse.
//
// It GENERATES nothing. There is no model-call site in this file, in the three `semantic/` modules
// it drives, or in the CLI handler that calls it — `report plan` is a reading, and the model work
// belongs to the maintenance routine / report run tasks.
//
// ── WHY IT LIVES HERE, NOT IN `cli/report.ts` ─────────────────────────────────────────────────
// Two surfaces print this document (the CLI verb and the MCP tool). Putting the builder in the CLI
// handler would make the MCP handler import the CLI's provider plumbing (`cli/shared.ts` →
// `withProvider`) purely to reuse a pure function, and would make the document's shape a property of
// ONE surface. The builder takes an already-connected ABI client, so both surfaces share it and
// neither can drift from the other's schema.
//
// ── THE READINGS THAT MUST NOT COLLAPSE (硬规则 3b) ─────────────────────────────────────────────
//   · a body with `##` headings but no registered shape carrier is `unrecognized-shape`; a body with
//     no `##` heading at all is `missing-shape`. Neither is 「recognized shape, 0 sections」, and
//     neither is counted in `sections`.
//   · a Provider that returns tasks but NO bodies would make every task read `missing-shape`: that
//     is a READ FAILURE, so the document is `evaluated:false` and the exit path is non-zero.
//   · `deferred` is not `miss` (nothing to extract) and `tombstoned` is not `hit` (a deleted fact is
//     never silently resurrected). `total === hit+miss+deferred+tombstoned+dangling` is ASSERTED.

import {
  CANONICALIZATION_VERSION,
  EXTRACTION_CONTRACT_VERSION,
  EXTRACTION_PROMPT_SCHEMA,
  describeContract,
  type ShapeState,
} from "./section-contract.ts";
import {
  buildTaskSemanticKeys,
  mechanicalFacts,
  workspaceScopeFor,
  type MechanicalFacts,
  type TaskLike,
} from "./semantic-fingerprint.ts";
import { DEFAULT_CANONICAL_SERVED_MODEL } from "./canonical-namespace.ts";
import { createSemanticStore, SEMANTIC_CACHE_LAYOUT, type SemanticIndex } from "./semantic-store.ts";

/** The published document's schema id — bump on a breaking shape change. */
export const REPORT_PLAN_SCHEMA = "quay-report-plan/v1";

/** How many tasks one Provider page carries WHEN paging is needed. The Provider clamps to its own
 *  maximum (the native store's is 200), and the plan re-pages from `totalPages`, so this is a
 *  request, not a guarantee. */
export const REPORT_PLAN_PAGE_SIZE = 200;

/** A runaway guard: this workspace has ~3.5k tasks. 10000 pages means the Provider is reporting a
 *  page count it cannot honour, and the plan must fail loudly instead of looping. */
export const REPORT_PLAN_MAX_PAGES = 10000;

/** One section's published state. `hit`/`miss`/`deferred` are the verdicts an extraction round acts
 *  on; `tombstoned` and `dangling` are refusals and are counted separately. */
export type PlanSectionState = "hit" | "miss" | "deferred" | "tombstoned" | "dangling";

export interface PlanSectionRow {
  slot: string;
  occurrence: number;
  sourceHash: string;
  key: string;
  state: PlanSectionState;
  nonWhitespaceChars: number;
}

export interface PlanTaskRow {
  taskId: string;
  title: string;
  shape: string;
  shapeState: ShapeState;
  sectionCount: number;
  hit: number;
  miss: number;
  deferred: number;
  tombstoned: number;
  dangling: number;
  absentSlots: string[];
  unmappedHeadings: string[];
  mechanical: MechanicalFacts;
  /** Omitted in `summary` mode — the COUNTS above are always kept. */
  sections?: PlanSectionRow[];
}

export interface ReportPlanDocument {
  command: "report plan";
  schema: typeof REPORT_PLAN_SCHEMA;
  generatedAt: string;
  root: string;
  workspaceScope: string;
  model: string;
  contract: ReturnType<typeof describeContract>;
  snapshot: {
    provider: string | null;
    tasks: number;
    pages: number;
    malformed: Array<{ file: string; error: string }>;
    /** false ⇔ at least one task file could not be parsed: the snapshot is INCOMPLETE (stated). */
    complete: boolean;
  };
  shapeStates: Record<ShapeState, number> & { tasksWithoutShape: Array<{ taskId: string; shapeState: ShapeState }> };
  sections: {
    total: number;
    hit: number;
    miss: number;
    deferred: number;
    tombstoned: number;
    dangling: number;
    /** `total === hit + miss + deferred + tombstoned + dangling` — asserted, not assumed. */
    partition: boolean;
    bySlot: Record<string, { total: number; hit: number; miss: number; deferred: number }>;
    /** The sections an extraction round must produce — NAMED, not merely counted. */
    deferredSections: Array<{ taskId: string; slot: string; occurrence: number; sourceHash: string }>;
  };
  cache: {
    scope: string;
    layout: { dir: string; objectsDir: string; tombstonesDir: string; indexFile: string };
    objects: number;
    tombstones: number;
    index: { state: "ok" | "absent" | "unreadable"; reason: string | null };
    rebuildable: boolean;
    /** What a rebuild WOULD derive — computed by a dry rebuild, not asserted. */
    rebuild: { entries: number; tombstones: number; ignoredTemporary: number; rejectedCorrupt: number } | null;
  };
  tasks: PlanTaskRow[];
  /** Rows held back by `taskRowLimit` (0 = none). ⛔ Truncation is STATE, never silence: the counts
   *  above are computed over EVERY task, only the per-task rows list is bounded. */
  tasksOmitted: number;
  /** false ⇔ the reading could not be taken. `reason` names why, and a consumer must not read
   *  `sections.total` as a coverage claim in that state. */
  evaluated: boolean;
  reason: string | null;
}

export interface ReportPlanOptions {
  root: string;
  servedModel?: string;
  summary?: boolean;
  /** Bound the per-task ROWS (the counts stay whole-store). Used by the MCP surface, whose single
   *  response must stay small; omitted ⇒ every row is published. */
  taskRowLimit?: number;
  /** WRITE the derived index while probing rebuildability. Default false — a plan is read-only. */
  writeRebuiltIndex?: boolean;
  now?: () => Date;
}

/** The slice of the Provider ABI the plan needs (structurally typed so a test can pass a fake). */
export interface PlanTaskListClient {
  taskList(filter?: Record<string, unknown>): Promise<{
    tasks: TaskLike[];
    malformed?: Array<{ file: string; error: string }>;
    paged?: boolean;
    totalPages?: number;
    total?: number;
  }>;
}

export interface ReadSnapshotResult {
  tasks: TaskLike[];
  malformed: Array<{ file: string; error: string }>;
  pages: number;
  total: number | null;
}

/**
 * Read the WHOLE task store through the ABI.
 *
 * ⛔ NO `pageSize` ON THE FIRST CALL — measured, not stylistic. The native Provider's paged read
 * walks the store to compute `total` on EVERY page, so paging a 3.5k-task store into 18 calls costs
 * ~6× the single unpaged read (62s vs 11s, 2026-12-16) and buys nothing: a semantic plan needs
 * every body anyway, so the transport carries the same bytes either way. The one unpaged call is the
 * ABI's documented "whole filtered set" contract.
 *
 * A Provider that pages BY DEFAULT (or clamps its own page size) reports `paged:true`; then — and
 * only then — the remaining pages are fetched. A Provider that cannot page answers everything in
 * one response, which is the pre-existing ABI fallback, not an error.
 */
export async function readTaskSnapshot(
  client: PlanTaskListClient,
  pageSize: number = REPORT_PLAN_PAGE_SIZE,
): Promise<ReadSnapshotResult> {
  const tasks: TaskLike[] = [];
  const malformed: Array<{ file: string; error: string }> = [];
  const first = await client.taskList({ includeBody: true });
  const collect = (res: typeof first): void => {
    if (Array.isArray(res.tasks)) tasks.push(...res.tasks);
    if (Array.isArray(res.malformed)) malformed.push(...res.malformed);
  };
  collect(first);
  const totalPages =
    typeof first.totalPages === "number" && Number.isFinite(first.totalPages) ? Math.trunc(first.totalPages) : 1;
  if (first.paged !== true || totalPages <= 1) {
    return { tasks, malformed, pages: 1, total: typeof first.total === "number" ? first.total : null };
  }
  if (totalPages > REPORT_PLAN_MAX_PAGES) {
    throw new Error(
      `report plan: Provider reported totalPages=${totalPages} (> ${REPORT_PLAN_MAX_PAGES}); refusing to page (a Provider that reports a page count it cannot honour must fail loudly, not loop)`,
    );
  }
  for (let page = 2; page <= totalPages; page += 1) {
    collect(await client.taskList({ includeBody: true, page, pageSize }));
  }
  return { tasks, malformed, pages: totalPages, total: typeof first.total === "number" ? first.total : null };
}

/**
 * Build the plan document from an ALREADY-READ snapshot. Pure w.r.t. the Provider and the clock
 * (`now` is injected), so a test drives the exact document the CLI prints.
 */
export function buildReportPlanDocument(
  snapshot: ReadSnapshotResult & { provider: string | null },
  options: ReportPlanOptions,
): ReportPlanDocument {
  const now = options.now ?? (() => new Date());
  const scope = workspaceScopeFor(options.root);
  const model = options.servedModel ?? DEFAULT_CANONICAL_SERVED_MODEL;
  const store = createSemanticStore({ root: options.root, scope, now });
  const indexReading = store.readIndex();
  // A DRY rebuild: it parses and integrity-checks every fact file (real work — that is what proves
  // 「可重建」) but writes nothing, so `report plan` stays read-only.
  const rebuild = store.rebuildIndex({ dryRun: options.writeRebuiltIndex !== true });
  const indexForResolve: SemanticIndex | null = indexReading.index ?? rebuild.index;
  // ONE resolver (two Maps) for the whole store: a `find()` per section would make the plan
  // quadratic in the cache's size, which is the same defect this store exists to avoid.
  const resolveSection = store.createResolver(indexForResolve);

  const shapeStates: Record<ShapeState, number> = { recognized: 0, "unrecognized-shape": 0, "missing-shape": 0 };
  const tasksWithoutShape: Array<{ taskId: string; shapeState: ShapeState }> = [];
  const rows: PlanTaskRow[] = [];
  const bySlot: Record<string, { total: number; hit: number; miss: number; deferred: number }> = {};
  const deferredSections: Array<{ taskId: string; slot: string; occurrence: number; sourceHash: string }> = [];
  const totals = { total: 0, hit: 0, miss: 0, deferred: 0, tombstoned: 0, dangling: 0 };

  for (const task of snapshot.tasks) {
    const keys = buildTaskSemanticKeys({
      workspaceScope: scope,
      task,
      servedModel: model,
      canonicalizationVersion: CANONICALIZATION_VERSION,
      extractionContract: EXTRACTION_CONTRACT_VERSION,
      promptSchema: EXTRACTION_PROMPT_SCHEMA,
    });
    shapeStates[keys.shapeState] += 1;
    if (keys.shapeState !== "recognized") tasksWithoutShape.push({ taskId: keys.taskId, shapeState: keys.shapeState });
    const row: PlanTaskRow = {
      taskId: keys.taskId,
      title: keys.title,
      shape: keys.shape,
      shapeState: keys.shapeState,
      sectionCount: keys.sections.length,
      hit: 0,
      miss: 0,
      deferred: 0,
      tombstoned: 0,
      dangling: 0,
      absentSlots: keys.absentSlots,
      unmappedHeadings: keys.unmappedHeadings,
      mechanical: mechanicalFacts(task),
    };
    const sectionRows: PlanSectionRow[] = [];
    for (const { section, fingerprint } of keys.sections) {
      // A DEFERRED section is settled without asking the cache: there is too little content for an
      // extraction to be meaningful, so 「miss」 would schedule work with nothing to extract and
      // 「hit」 would claim a reading that cannot exist.
      const resolved = section.deferred ? null : resolveSection(fingerprint.key);
      const state: PlanSectionState = section.deferred
        ? "deferred"
        : resolved!.state === "hit"
          ? "hit"
          : resolved!.state === "tombstoned"
            ? "tombstoned"
            : resolved!.state === "dangling"
              ? "dangling"
              : "miss";
      row[state] += 1;
      totals[state] += 1;
      totals.total += 1;
      const slotBucket = (bySlot[section.slot] ??= { total: 0, hit: 0, miss: 0, deferred: 0 });
      slotBucket.total += 1;
      if (state === "hit") slotBucket.hit += 1;
      else if (state === "miss") slotBucket.miss += 1;
      else if (state === "deferred") slotBucket.deferred += 1;
      if (state === "deferred") {
        deferredSections.push({
          taskId: keys.taskId,
          slot: section.slot,
          occurrence: section.occurrence,
          sourceHash: section.sourceHash,
        });
      }
      if (!options.summary) {
        sectionRows.push({
          slot: section.slot,
          occurrence: section.occurrence,
          sourceHash: section.sourceHash,
          key: fingerprint.key,
          state,
          nonWhitespaceChars: section.nonWhitespaceChars,
        });
      }
    }
    if (!options.summary) row.sections = sectionRows;
    rows.push(row);
  }

  // ── the read-failure arms: these are NOT readings and must not look like one ──────────────────
  const tasksWithBodies = snapshot.tasks.filter((t) => typeof t.body === "string" && t.body.trim() !== "").length;
  const bodiesMissing = snapshot.tasks.length > 0 && tasksWithBodies === 0;
  const indexUnrecoverable = indexReading.state === "unreadable" && rebuild.rejectedCorrupt > 0;

  const partition = totals.total === totals.hit + totals.miss + totals.deferred + totals.tombstoned + totals.dangling;

  const readFailure = bodiesMissing
    ? `the Provider returned ${snapshot.tasks.length} task(s) with no body text — every task would read as missing-shape, which is a READ FAILURE, not a shape reading`
    : indexUnrecoverable
      ? "the semantic index is unreadable AND the fact dirs cannot rebuild it (corrupt object/tombstone files)"
      : null;

  const rowLimit =
    typeof options.taskRowLimit === "number" && Number.isFinite(options.taskRowLimit) && options.taskRowLimit >= 0
      ? Math.trunc(options.taskRowLimit)
      : null;
  const publishedRows = rowLimit === null ? rows : rows.slice(0, rowLimit);

  return {
    command: "report plan",
    schema: REPORT_PLAN_SCHEMA,
    generatedAt: now().toISOString(),
    root: options.root,
    workspaceScope: scope,
    model,
    contract: describeContract(),
    snapshot: {
      provider: snapshot.provider,
      tasks: snapshot.tasks.length,
      pages: snapshot.pages,
      malformed: snapshot.malformed,
      complete: snapshot.malformed.length === 0,
    },
    shapeStates: { ...shapeStates, tasksWithoutShape },
    sections: {
      total: totals.total,
      hit: totals.hit,
      miss: totals.miss,
      deferred: totals.deferred,
      tombstoned: totals.tombstoned,
      dangling: totals.dangling,
      partition,
      bySlot,
      deferredSections,
    },
    cache: {
      scope,
      layout: { ...SEMANTIC_CACHE_LAYOUT },
      objects: rebuild.objectCount,
      tombstones: rebuild.tombstoneCount,
      index: { state: indexReading.state, reason: indexReading.reason },
      rebuildable: true,
      rebuild: {
        entries: rebuild.objectCount,
        tombstones: rebuild.tombstoneCount,
        ignoredTemporary: rebuild.ignoredTemporary,
        rejectedCorrupt: rebuild.rejectedCorrupt,
      },
    },
    tasks: publishedRows,
    tasksOmitted: rows.length - publishedRows.length,
    evaluated: readFailure === null,
    reason: readFailure,
  };
}

/** The MCP binding: same builder, same document, no second implementation. */
export async function buildReportPlanViaProvider(
  client: PlanTaskListClient,
  providerId: string | null,
  options: ReportPlanOptions,
): Promise<ReportPlanDocument> {
  const snapshot = await readTaskSnapshot(client);
  return buildReportPlanDocument({ ...snapshot, provider: providerId }, options);
}
