// report-preview.ts — PROVISIONAL previews over a warmup snapshot.
//
// Split out of `report-service.ts` (routine finding `god-package-report-entity-dense-god-file`,
// 2026-12-21). A preview is a different document with a different boundary (it can NEVER move
// `latest`); separating the module makes that boundary a file-level fact instead of a paragraph.

import { buildTaskSemanticKeys, stableStringify } from "../semantic/semantic-fingerprint.ts";
import { semanticIdentity } from "../semantic/task-semantic-service.ts";
import { createSemanticStore } from "../semantic/semantic-store.ts";
import type { TaskLike } from "../semantic/semantic-fingerprint.ts";
// The warmup carriers live in the shared leaf BELOW both `cli/` and `report/`
// (`core/semantic-warmup-carriers.ts`); this service only READS them. Importing the readers (rather
// than re-implementing the snapshot/journal shapes here) is what keeps 「which sections did the
// warmup freeze」 a single definition (硬规则 5b). ⛔ Never import `../cli/semantic-warmup.ts` from
// here — that edge closed an 11-directory module cycle (routine `architecture-analysis` finding
// `directory-cycle-src-root-report-cli-11-dirs`).
import { foldWarmupJournal, listProjectsRunIds, listWarmupRunIds, readProjectsRun, readWarmupRun, readWarmupSnapshot } from "../core/semantic-warmup-carriers.ts";
import path from "node:path";
import { sha256Hex, REPORT_LAYOUT } from "./report-snapshot.ts";
import { planMapReduce } from "./report-planner.ts";
import { buildPreviewUnits, deterministicExecute, verifyClaims, type PreviewCause, type PreviewCoverage, type ReportItem } from "./report-map-reduce.ts";
import { computePreviewRevisionId, latestPreview, listPreviewRevisionIds, readPreview, REPORT_PREVIEW_SCHEMA, writePreview, writeReport, type PreviewCitationReading, type PreviewState, type ReportPreviewDocument } from "./report-run-store.ts";
import { readLatest, writeLatest } from "./run-store/latest-pointer.ts";

// ── PROVISIONAL PREVIEWS OVER A WARMUP SNAPSHOT ──────────────────────────────────────────────
//
// (task gap-quay-partial-report-during-warmup, GOAL-920)
//
// ── WHAT THIS ANSWERS ────────────────────────────────────────────────────────────────────────
// On a multi-project cold start the extraction cache is filled section-by-section over hours. Until
// every section has an extraction the formal full-history report cannot be produced (its map phase
// requires complete coverage). An operator still needs a useful, citeable reading NOW — so a preview
// covers exactly what the warmup has already extracted, names everything it does NOT cover and why,
// and carries `provisional:true` so it can never be read as the formal report.
//
// ── THE ONE BOUNDARY THIS FILE ENFORCES (mechanism, not discipline) ───────────────────────────
// `buildReportPreview` never calls `writeLatest` / `writeReport`, and the preview document has NO
// latest field. The formal pointer can only move in `executeReportRun`'s write phase — after the
// real map/reduce (model synthesis when `--model`) AND `verifyClaims` succeeded. A preview that
// covers 100% of its snapshot therefore reads `complete:true` and STILL leaves latest untouched: the
// two readings (`coverageComplete`, `formalPublication.requiredBeforeLatest`) are separate fields.
//
// ── WHY A PREVIEW MAKES ZERO MODEL CALLS ────────────────────────────────────────────────────
// A preview is produced WHILE a warmup drain is calling a launcher; adding launcher calls per preview
// revision would contend with the drain and make 「provisional」 cost as much as the formal report.
// The map/reduce over the already-extracted objects is deterministic (the cache's own claims plus
// cited section text), and `synthesis.modelCalls:0` states that reading on every preview. The MODEL
// half of the formal report is untouched: `formalPublication` names it as a missing precondition.

export const PREVIEW_COMMAND = "report preview";

export interface PreviewBuildOptions {
  root: string;
  warmupRunId: string;
  now?: () => Date;
  /** Test seam: an already-open cache store. */
  store?: ReturnType<typeof createSemanticStore>;
  /** Persist the revision (default true). A read-only build still returns the document. */
  write?: boolean;
}

export interface PreviewLatestReading {
  state: "ok" | "absent" | "unreadable";
  runId: string | null;
  /** true ⇔ this build moved the formal pointer. Structurally always false — it is RETURNED (not
   *  asserted in prose) so a regression that moved it would show up in every caller's output. */
  movedByPreview: false;
}

export interface PreviewBuildResult {
  command: typeof PREVIEW_COMMAND;
  schema: "quay-report-preview-result/v1";
  evaluated: boolean;
  /** Why the build could not produce a document: `absent` (no such warmup run) ≠ `unreadable`. */
  state: "ok" | "absent" | "unreadable";
  warmupRunId: string;
  revisionId: string | null;
  predecessorRevisionId: string | null;
  /** true ⇔ this call CREATED the revision (false ⇔ the same coverage was already on disk). */
  written: boolean;
  preview: ReportPreviewDocument | null;
  latest: PreviewLatestReading;
  reason: string | null;
}

function previewLatestReading(root: string): PreviewLatestReading {
  const latest = readLatest(root);
  return { state: latest.state, runId: latest.pointer?.runId ?? null, movedByPreview: false };
}

/** The preview's state, DERIVED from the warmup run + its journal + its coverage. ⛔ Never passed
 *  in: a caller that could set 「complete」 could publish a partial reading as a whole one. */
function previewStateOf(warmupState: string, coverage: PreviewCoverage, attempted: number): PreviewState {
  const complete = coverage.covered === coverage.eligible;
  switch (warmupState) {
    case "running":
      // `queued` is not a guess: it is 「the drain has not started an attempt yet」, read from the
      // journal's attempt-start ledger (zero attempts ⇒ nothing is in flight).
      if (attempted === 0 && coverage.covered === 0) return "queued";
      return complete ? "complete" : "running";
    case "paused":
      return complete ? "complete" : "partial";
    case "completed":
      return complete ? "complete" : "partial";
    case "failed":
      return "failed";
    case "cancelled":
      return "cancelled";
    default:
      return "partial";
  }
}

/**
 * The revision this one grew out of — computed so a REBUILD lands on the same answer (an immutable
 * carrier whose id moved on every rebuild would make 「immutable revision」 unobservable):
 *
 *   1. the newest revision of the SAME warmup snapshot with STRICTLY SMALLER coverage — the
 *      「extraction kept arriving」 chain. (Strictly smaller, not 「different」: a later rebuild of an
 *      older revision must not suddenly point FORWARD at a bigger one.)
 *   2. otherwise the newest revision of the PREVIOUS warmup run (greatest `createdAt` below this
 *      run's) — the 「a later snapshot supersedes the earlier preview」 link. Both halves are read
 *      from immutable carriers, so re-running a build reproduces the same predecessor.
 */
function previewPredecessor(
  root: string,
  warmupSnapshotId: string,
  coverage: PreviewCoverage,
  warmupRunId: string,
  warmupRunCreatedAt: string,
): string | null {
  let bestWithinSnapshot: ReportPreviewDocument | null = null;
  for (const id of listPreviewRevisionIds(root)) {
    const read = readPreview(root, id);
    if (read.state !== "ok" || !read.preview) continue;
    if (read.preview.warmupSnapshotId !== warmupSnapshotId) continue;
    if (read.preview.coverage.covered >= coverage.covered) continue;
    if (bestWithinSnapshot === null || read.preview.generatedAt > bestWithinSnapshot.generatedAt) bestWithinSnapshot = read.preview;
  }
  if (bestWithinSnapshot) return bestWithinSnapshot.revisionId;

  const priorRuns = listWarmupRunIds(root)
    .map((id) => readWarmupRun(root, id))
    .filter((r) => r.run !== null && r.run.runId !== warmupRunId && r.run.createdAt < warmupRunCreatedAt)
    .map((r) => r.run!)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  for (const prior of priorRuns) {
    let newest: ReportPreviewDocument | null = null;
    for (const id of listPreviewRevisionIds(root)) {
      const read = readPreview(root, id);
      if (read.state !== "ok" || !read.preview || read.preview.warmupRunId !== prior.runId) continue;
      if (newest === null || read.preview.generatedAt > newest.generatedAt) newest = read.preview;
    }
    if (newest) return newest.revisionId;
  }
  return null;
}

/** Re-derive every citation of a preview from the FROZEN warmup targets + the cache. A citation is
 *  valid ⇔ (a) its identity is one of the snapshot's frozen targets, (b) the target's `sourceHash`
 *  and fingerprint are the ones the citation carries, and (c) the cache still resolves that
 *  fingerprint to the SAME object id, whose object exists on disk. */
function verifyPreviewCitations(
  items: readonly ReportItem[],
  targetsByIdentity: ReadonlyMap<string, { taskId: string; slot: string; occurrence: number; sourceHash: string; fingerprint: string }>,
  resolve: (fingerprint: string) => { state: string; objectId?: string },
  readObject: (objectId: string) => { objectId: string } | null,
): PreviewCitationReading {
  const invalid: Array<{ itemId: string; reason: string }> = [];
  let checked = 0;
  for (const item of items) {
    checked += 1;
    const c = item.citation;
    const key = [...targetsByIdentity.entries()].find(
      ([, t]) => t.taskId === c.taskId && t.slot === c.slot && t.occurrence === c.occurrence,
    )?.[1];
    if (!key) {
      invalid.push({ itemId: item.itemId, reason: `no frozen warmup target for ${c.taskId} ${c.slot}#${c.occurrence}` });
      continue;
    }
    if (key.fingerprint !== c.sectionKey) {
      invalid.push({ itemId: item.itemId, reason: `sectionKey ${c.sectionKey} is not the frozen fingerprint ${key.fingerprint}` });
      continue;
    }
    if (key.sourceHash !== c.sourceHash) {
      invalid.push({ itemId: item.itemId, reason: `sourceHash ${c.sourceHash} is not the frozen sourceHash ${key.sourceHash}` });
      continue;
    }
    if (!c.objectId) {
      invalid.push({ itemId: item.itemId, reason: "the citation names no extraction object" });
      continue;
    }
    const resolved = resolve(c.sectionKey);
    if (resolved.state !== "hit" || resolved.objectId !== c.objectId) {
      invalid.push({ itemId: item.itemId, reason: `the cache resolves ${c.sectionKey} to ${resolved.state}${resolved.objectId ? ` (${resolved.objectId})` : ""}, not to ${c.objectId}` });
      continue;
    }
    if (!readObject(c.objectId)) {
      invalid.push({ itemId: item.itemId, reason: `object ${c.objectId} is not readable from the cache` });
    }
  }
  return { evaluated: true, checked, valid: checked - invalid.length, invalid, reason: null };
}

/**
 * Build (and, by default, persist) ONE provisional preview revision over a warmup run's FROZEN
 * snapshot. The only input that decides coverage is the warmup snapshot + the extraction cache —
 * never the live store (a preview built from a live re-read would mix instants; AC3).
 */
export function buildReportPreview(options: PreviewBuildOptions): PreviewBuildResult {
  const root = options.root;
  const now = options.now ?? (() => new Date());
  const latest = previewLatestReading(root);
  const runRead = readWarmupRun(root, options.warmupRunId);
  if (!runRead.present) {
    return {
      command: PREVIEW_COMMAND,
      schema: "quay-report-preview-result/v1",
      evaluated: false,
      state: "absent",
      warmupRunId: options.warmupRunId,
      revisionId: null,
      predecessorRevisionId: null,
      written: false,
      preview: null,
      latest,
      reason: `no warmup run '${options.warmupRunId}' exists in this workspace`,
    };
  }
  if (runRead.error || !runRead.run) {
    return {
      command: PREVIEW_COMMAND,
      schema: "quay-report-preview-result/v1",
      evaluated: false,
      state: "unreadable",
      warmupRunId: options.warmupRunId,
      revisionId: null,
      predecessorRevisionId: null,
      written: false,
      preview: null,
      latest,
      reason: `warmup run '${options.warmupRunId}' is unreadable: ${runRead.error ?? "unknown"}`,
    };
  }
  const warmupRun = runRead.run;
  const snapRead = readWarmupSnapshot(root, options.warmupRunId);
  if (!snapRead.snapshot) {
    return {
      command: PREVIEW_COMMAND,
      schema: "quay-report-preview-result/v1",
      evaluated: false,
      state: "unreadable",
      warmupRunId: options.warmupRunId,
      revisionId: null,
      predecessorRevisionId: null,
      written: false,
      preview: null,
      latest,
      reason: `warmup run '${options.warmupRunId}' has no readable frozen snapshot (${snapRead.error ?? "absent"})`,
    };
  }
  const snapshot = snapRead.snapshot;
  const store = options.store ?? createSemanticStore({ root });
  const resolver = store.createResolver();
  const journal = foldWarmupJournal(root, options.warmupRunId);

  // Settlement facts the DRAIN recorded, by identity. A section whose attempts are EXHAUSTED is
  // `failed`, not `pending`: the operator's next action differs (inspect/fix vs. wait). A section
  // with a retryable failure still owed an attempt stays `pending` — but its last reason is carried
  // in `detail` (⛔ folding the two into one bucket would hide 「this keeps failing」).
  const settled = new Map<string, { cause: PreviewCause; detail: string | null }>();
  for (const target of snapshot.targets) {
    const attempts = journal.attemptsByIdentity.get(target.identity) ?? 0;
    const lastFailure = journal.lastFailure.get(target.identity) ?? null;
    const exhaustedFinal = journal.failedFinal.get(target.identity) ?? null;
    if (exhaustedFinal !== null) {
      settled.set(target.identity, { cause: "failed", detail: exhaustedFinal });
    } else if (lastFailure !== null && attempts >= warmupRun.config.maxAttempts) {
      settled.set(target.identity, { cause: "failed", detail: `${lastFailure} (attempt ${attempts}/${warmupRun.config.maxAttempts} — exhausted)` });
    } else if (journal.deferred.has(target.identity)) {
      settled.set(target.identity, { cause: "deferred", detail: journal.deferred.get(target.identity) ?? null });
    } else if (lastFailure !== null) {
      settled.set(target.identity, { cause: "pending", detail: `${lastFailure} (attempt ${attempts}/${warmupRun.config.maxAttempts} — a retry is still owed)` });
    }
  }

  const built = buildPreviewUnits({
    targets: snapshot.targets,
    resolve: (fingerprint) => {
      const resolved = resolver(fingerprint);
      if (resolved.state === "hit" && resolved.objectId) {
        return { state: "hit", objectId: resolved.objectId, payload: resolved.object?.payload ?? null };
      }
      return { state: resolved.state === "tombstoned" ? "tombstoned" : resolved.state === "dangling" ? "dangling" : "miss" };
    },
    settled,
  });

  // The map/reduce over the INCLUDED units only. A plan that cannot fit FAILS the preview by name
  // (it is never silently truncated) — the same rule the formal run applies.
  const plan = planMapReduce(built.units);
  if (!plan.evaluated) {
    return {
      command: PREVIEW_COMMAND,
      schema: "quay-report-preview-result/v1",
      evaluated: false,
      state: "unreadable",
      warmupRunId: options.warmupRunId,
      revisionId: null,
      predecessorRevisionId: null,
      written: false,
      preview: null,
      latest,
      reason: `the preview's map/reduce plan does not fit: ${plan.reason ?? "unknown"}`,
    };
  }
  const unitById = new Map(built.units.map((u) => [u.unitId, u]));
  const executed = deterministicExecute(plan, unitById);
  const items: ReportItem[] = [
    ...executed.claims,
    ...executed.sections.map((s) => ({
      schema: "quay-report-item/v1" as const,
      itemId: s.itemId,
      kind: "section" as const,
      text: s.text,
      citation: s.citation,
      state: s.state,
      level: 0,
      source: "section" as const,
    })),
  ].sort((a, b) => (a.itemId < b.itemId ? -1 : 1));

  const targetsByIdentity = new Map(
    snapshot.targets.map((t) => [t.identity, { taskId: t.taskId, slot: t.slot, occurrence: t.occurrence, sourceHash: t.sourceHash, fingerprint: t.fingerprint }]),
  );
  const citations = verifyPreviewCitations(items, targetsByIdentity, resolver, (objectId) => store.readObject(objectId));

  const coverageComplete = built.coverage.covered === built.coverage.eligible;
  const warmupSnapshotId = `warmup-snap:${sha256Hex(stableStringify(snapshot))}`;
  const state = previewStateOf(warmupRun.state, built.coverage, journal.attemptsByIdentity.size);
  const predecessorRevisionId = previewPredecessor(root, warmupSnapshotId, built.coverage, warmupRun.runId, warmupRun.createdAt);
  const contract = {
    servedModel: snapshot.contract.servedModel,
    extractionContract: snapshot.contract.extractionContract,
    promptSchema: snapshot.contract.promptSchema,
    canonicalizationVersion: snapshot.contract.canonicalizationVersion,
  };
  const requiredBeforeLatest: string[] = [];
  if (!coverageComplete) {
    requiredBeforeLatest.push(
      `coverage is ${built.coverage.covered}/${built.coverage.eligible} of the frozen snapshot — the formal report needs every eligible section extracted`,
    );
  }
  requiredBeforeLatest.push(
    "a full `quay report run --model` over a COMPLETE snapshot (Claude map/reduce), whose citation validation must pass — a preview never calls a model and never publishes `latest`",
  );

  const draft: Omit<ReportPreviewDocument, "revisionId"> = {
    schema: REPORT_PREVIEW_SCHEMA,
    predecessorRevisionId,
    warmupRunId: options.warmupRunId,
    warmupSnapshotId,
    warmupState: warmupRun.state,
    workspaceScope: snapshot.workspaceScope,
    frozenAt: snapshot.frozenAt,
    generatedAt: now().toISOString(),
    state,
    provisional: true,
    complete: coverageComplete,
    contract,
    coverage: built.coverage,
    omissions: built.omissions,
    included: built.included,
    includedObjectIds: built.included.map((i) => i.objectId),
    items,
    citations,
    mapReduce: { units: built.units.length, mapBatches: plan.batches.length, reduceLevels: plan.reduce.levels.length, truncated: false },
    synthesis: {
      source: "deterministic",
      modelCalls: 0,
      reason: "a preview covers already-extracted objects without a model call; the formal report is the Claude synthesis",
    },
    formalPublication: {
      coverageComplete,
      requiresModelSynthesis: true,
      requiresCitationValidation: true,
      requiredBeforeLatest,
      reason: coverageComplete
        ? "the frozen snapshot is fully extracted; the FORMAL report still requires a Claude map/reduce run over it plus citation validation — publishing `latest` is that run's write phase, never a preview's"
        : `provisional: ${built.coverage.covered}/${built.coverage.eligible} eligible section(s) extracted`,
    },
  };
  const preview: ReportPreviewDocument = { ...draft, revisionId: computePreviewRevisionId(draft) };
  let written = false;
  if (options.write !== false) {
    written = writePreview(root, preview).created;
  }
  return {
    command: PREVIEW_COMMAND,
    schema: "quay-report-preview-result/v1",
    evaluated: true,
    state: "ok",
    warmupRunId: options.warmupRunId,
    revisionId: preview.revisionId,
    predecessorRevisionId,
    written,
    preview,
    latest: previewLatestReading(root),
    reason: null,
  };
}

// ── reading a preview: revision / latest / staleness ─────────────────────────────────────────

export interface PreviewShowDocument {
  command: typeof PREVIEW_COMMAND;
  schema: "quay-report-preview-show/v1";
  state: "ok" | "absent" | "unreadable";
  evaluated: boolean;
  revisionId: string | null;
  warmupRunId: string | null;
  preview: ReportPreviewDocument | null;
  latest: PreviewLatestReading;
  reason: string | null;
}

/** Read ONE preview revision (`revisionId`), or the newest revision for a warmup run. */
export function showReportPreview(root: string, options: { revisionId?: string | null; warmupRunId?: string | null } = {}): PreviewShowDocument {
  const read = options.revisionId
    ? readPreview(root, options.revisionId)
    : latestPreview(root, { warmupRunId: options.warmupRunId ?? null });
  if (read.state !== "ok" || !read.preview) {
    return {
      command: PREVIEW_COMMAND,
      schema: "quay-report-preview-show/v1",
      state: read.state === "unreadable" ? "unreadable" : "absent",
      evaluated: false,
      revisionId: options.revisionId ?? null,
      warmupRunId: options.warmupRunId ?? null,
      preview: null,
      latest: previewLatestReading(root),
      reason: read.reason,
    };
  }
  return {
    command: PREVIEW_COMMAND,
    schema: "quay-report-preview-show/v1",
    state: "ok",
    evaluated: true,
    revisionId: read.preview.revisionId,
    warmupRunId: read.preview.warmupRunId,
    preview: read.preview,
    latest: previewLatestReading(root),
    reason: null,
  };
}

export interface PreviewStalenessReading {
  state: "current" | "stale" | "unknown";
  evaluated: boolean;
  /** Identities frozen in the preview whose live semantic input no longer matches. */
  changed: string[];
  /** Sections the live store has that the frozen snapshot did not. */
  added: number;
  /** Snapshot tasks that no longer exist in the live store (or lost every section). */
  removed: string[];
  reason: string | null;
}

/**
 * Is a preview still a reading of the LIVE store? A task edit after the warmup snapshot makes the
 * preview STALE — it is never rewritten (the revision is immutable); a later warmup snapshot is the
 * thing that produces a new revision. `currentTasks === null` means the live store could not be
 * read: that is `unknown`, ⛔ never `current` (硬规则 3b).
 */
export function previewStaleness(preview: ReportPreviewDocument, currentTasks: readonly TaskLike[] | null): PreviewStalenessReading {
  if (currentTasks === null) {
    return { state: "unknown", evaluated: false, changed: [], added: 0, removed: [], reason: "the live task store could not be read" };
  }
  const liveByIdentity = new Set<string>();
  const liveTasks = new Set<string>();
  for (const task of currentTasks) {
    liveTasks.add(String(task.id));
    const keys = buildTaskSemanticKeys({
      workspaceScope: preview.workspaceScope,
      task,
      servedModel: preview.contract.servedModel,
      canonicalizationVersion: preview.contract.canonicalizationVersion,
      extractionContract: preview.contract.extractionContract,
      promptSchema: preview.contract.promptSchema,
    });
    for (const { section, fingerprint } of keys.sections) {
      liveByIdentity.add(semanticIdentity(keys.taskId, section.slot, section.occurrence, fingerprint.key));
    }
  }
  const frozen = [
    ...preview.included.map((i) => ({ identity: i.identity, taskId: i.taskId })),
    ...preview.omissions.map((o) => ({ identity: o.identity, taskId: o.taskId })),
  ];
  const frozenIdentities = new Set(frozen.map((f) => f.identity));
  const changed = frozen.filter((f) => !liveByIdentity.has(f.identity)).map((f) => f.identity);
  const frozenTasks = new Set(frozen.map((f) => f.taskId));
  const removed = [...frozenTasks].filter((id) => !liveTasks.has(id));
  const added = [...liveByIdentity].filter((identity) => !frozenIdentities.has(identity) && identity.split("|")[0] !== undefined && frozenTasks.has(identity.split("|")[0])).length;
  const stale = changed.length > 0 || removed.length > 0 || added > 0;
  return {
    state: stale ? "stale" : "current",
    evaluated: true,
    changed,
    added,
    removed,
    reason: stale
      ? `the live store has moved since the warmup snapshot (${changed.length} changed, ${added} added, ${removed.length} removed) — the preview is a retained reading, not a current one`
      : null,
  };
}

// ── selecting WHICH workspace of a multi-workspace warmup a preview covers ──────────────────

export interface PreviewWorkspaceResolution {
  ok: boolean;
  name: string | null;
  root: string | null;
  warmupRunId: string | null;
  projectsRunId: string | null;
  reason: string | null;
}

/**
 * Resolve `--workspace <name|path>` against the newest multi-workspace warmup run under `hostRoot`.
 * A preview is per-workspace (its cache, its snapshot, its formal latest), so a multi-project
 * operator must say WHICH project; a bare path is accepted when it resolves to a listed workspace.
 */
export function resolvePreviewWorkspace(hostRoot: string, selector: string): PreviewWorkspaceResolution {
  const trimmed = String(selector ?? "").trim();
  if (trimmed === "") return { ok: false, name: null, root: null, warmupRunId: null, projectsRunId: null, reason: "--workspace requires a workspace name or path" };
  const runIds = listProjectsRunIds(hostRoot).slice().sort().reverse();
  let seenAny = false;
  const known: string[] = [];
  for (const runId of runIds) {
    const read = readProjectsRun(hostRoot, runId);
    if (read.error || !read.run) continue;
    seenAny = true;
    for (const ws of read.run.workspaces) {
      known.push(ws.name);
      const matches = ws.name === trimmed || ws.realRoot === trimmed || ws.root === trimmed || ws.rootGiven === trimmed;
      if (matches) return { ok: true, name: ws.name, root: ws.realRoot, warmupRunId: ws.warmupRunId, projectsRunId: runId, reason: null };
    }
  }
  return {
    ok: false,
    name: null,
    root: null,
    warmupRunId: null,
    projectsRunId: null,
    reason: seenAny
      ? `no workspace '${trimmed}' in this host's multi-workspace warmup runs (known: ${[...new Set(known)].join(", ") || "none"})`
      : `no readable multi-workspace warmup run exists under ${hostRoot}`,
  };
}

/** The warmup runs a preview can be built over, with the reading each one would produce. */
export interface PreviewRunRow {
  warmupRunId: string;
  state: string;
  frozenAt: string | null;
  eligible: number;
  covered: number;
  revisions: number;
}

export function listPreviewRuns(root: string): { command: typeof PREVIEW_COMMAND; schema: "quay-report-preview-runs/v1"; evaluated: boolean; runs: PreviewRunRow[] } {
  const runs: PreviewRunRow[] = [];
  const store = createSemanticStore({ root });
  const resolver = store.createResolver();
  for (const runId of listWarmupRunIds(root)) {
    const read = readWarmupRun(root, runId);
    if (read.error || !read.run) {
      runs.push({ warmupRunId: runId, state: "unreadable", frozenAt: null, eligible: 0, covered: 0, revisions: 0 });
      continue;
    }
    const snap = readWarmupSnapshot(root, runId).snapshot;
    let covered = 0;
    for (const target of snap?.targets ?? []) if (resolver(target.fingerprint).state === "hit") covered += 1;
    const revisions = listPreviewRevisionIds(root).filter((id) => {
      const p = readPreview(root, id);
      return p.state === "ok" && p.preview?.warmupRunId === runId;
    }).length;
    runs.push({ warmupRunId: runId, state: read.run.state, frozenAt: snap?.frozenAt ?? null, eligible: snap?.targets.length ?? 0, covered, revisions });
  }
  return { command: PREVIEW_COMMAND, schema: "quay-report-preview-runs/v1", evaluated: true, runs };
}

/** Exported for tests and consumers that need the cache layout without reaching into the store. */
export { REPORT_LAYOUT };
