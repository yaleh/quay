// report-map-reduce.ts — turns a FROZEN snapshot into the report's covered section rows, runs the
// planned map/reduce (deterministically, or through an injected model-call seam) and verifies that
// every claim that survives carries a resolvable citation
// (task gap-quay-full-history-report-generation, GOAL-920 S3).
//
// ── THE DECISION THIS FILE MAKES EXPLICIT: CONTENT WITHOUT A SEMANTIC READING IS STILL COVERED ──
// The extraction cache is an OPTIMISATION, not the report's input. A section whose extraction is
// absent (`miss`), too thin to extract (`deferred`), a deletion fact (`tombstoned`) or an
// unreadable index entry (`dangling`) is still part of the snapshot, so it is still part of the
// report — carried as a SECTION ITEM whose text is the canonical section source and whose citation
// is the section itself. What it never gets is a fabricated claim: claims exist only where an
// extraction object exists. This is the difference between 「the full history is covered」 and
// 「the cache happens to cover it」 — collapsing those two is the silent-partial-report defect.
//
// ── WHY DETERMINISTIC REDUCE IS A REAL REDUCE, NOT A CONCATENATION ─────────────────────────────
// A reduce level consumes the PREVIOUS level's outputs (never the original store), dedupes claims by
// (citation identity, text), and records, per level, how many claims entered and left. The final
// claim set is the fixpoint of that union, so 「what did this task commit to」 can be traced to the
// extraction object it came from. A model-backed reduce is the same shape with a call seam: it must
// cite an input claim id, and a claim citing anything else is REJECTED (named), never kept.
//
// ── THE ONE MODEL SEAM ─────────────────────────────────────────────────────────────────────────
// `ModelCall` is an injected function. This package (`packages/**`) never imports `plugin/**` (the
// reverse-edge ratchet) and never spawns a process, so the launcher adapter lives in the caller.
// Tests replay the seam with a synthetic payload — ⛔ no real model is called by any test.

import { createHash } from "node:crypto";
import { scanTaskSections } from "../semantic/section-contract.ts";
import { buildTaskSemanticKeys, workspaceScopeFor, type TaskLike } from "../semantic/semantic-fingerprint.ts";
import { createSemanticStore, type SemanticStore } from "../semantic/semantic-store.ts";
import type { FrozenSnapshot, SnapshotTask } from "./report-snapshot.ts";
import { snapshotTaskLike } from "./report-snapshot.ts";
import type { CitationRef, MapReducePlan, PlanUnit } from "./report-planner.ts";

export const REPORT_ITEM_SCHEMA = "quay-report-item/v1";

/** The five cache verdicts a section can carry into the report. `deferred` is not `miss` and
 *  `tombstoned` is not `hit` — the store's own rule, restated here only as a type. */
export type SectionState = "hit" | "miss" | "deferred" | "tombstoned" | "dangling";

export interface ReportSectionRow {
  slot: string;
  occurrence: number;
  sourceHash: string;
  sectionKey: string;
  state: SectionState;
  nonWhitespaceChars: number;
  citation: CitationRef;
  /** The extraction object id when the cache answered (`state:"hit"`), else null. */
  objectId: string | null;
}

export interface ReportTaskRow {
  taskId: string;
  title: string;
  status: string | null;
  shape: string;
  shapeState: string;
  sectionCount: number;
  sections: ReportSectionRow[];
}

export interface ReportCoverage {
  tasks: number;
  tasksWithoutShape: number;
  sections: number;
  hit: number;
  miss: number;
  deferred: number;
  tombstoned: number;
  dangling: number;
  /** sections covered by an extraction object / sections — a fraction, stated instead of implied. */
  semanticCoverage: number;
  bySlot: Record<string, { total: number; hit: number; miss: number; deferred: number; tombstoned: number; dangling: number }>;
}

export interface ReportUnit extends PlanUnit {
  state: SectionState;
  /** Present ⇔ the cache answered this section. */
  payload: unknown | null;
  nonWhitespaceChars: number;
}

export interface BuiltUnits {
  units: ReportUnit[];
  tasks: ReportTaskRow[];
  coverage: ReportCoverage;
  namespace: { workspaceScope: string; servedModel: string; promptSchema: string; extractionContract: string; canonicalizationVersion: string };
}

export interface BuildUnitsOptions {
  root: string;
  snapshot: FrozenSnapshot;
  servedModel: string;
  promptSchema: string;
  extractionContract: string;
  canonicalizationVersion: string;
  /** Test seam; defaults to the workspace's own cache store. */
  store?: SemanticStore;
}

/** Payload shapes this file can turn into claims. Anything else is carried as a section item (the
 *  text is still covered) — it is never guessed at. */
function extractionPayload(payload: unknown): { summary: string | null; claims: string[]; entities: string[]; openQuestions: string[] } | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const rec = payload as Record<string, unknown>;
  const strings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
  const summary = typeof rec.summary === "string" && rec.summary.trim() !== "" ? rec.summary : null;
  const claims = strings(rec.claims);
  const entities = strings(rec.entities);
  const openQuestions = strings(rec.openQuestions);
  if (summary === null && claims.length === 0 && entities.length === 0 && openQuestions.length === 0) return null;
  return { summary, claims, entities, openQuestions };
}

/** The text a MAP call receives for a HIT: the extraction's own content, not the raw section. */
export function renderExtractionText(payload: unknown): string | null {
  const p = extractionPayload(payload);
  if (!p) return null;
  const lines: string[] = [];
  if (p.summary) lines.push(`summary: ${p.summary}`);
  if (p.claims.length > 0) lines.push("claims:", ...p.claims.map((c) => `- ${c}`));
  if (p.entities.length > 0) lines.push("entities:", ...p.entities.map((e) => `- ${e}`));
  if (p.openQuestions.length > 0) lines.push("openQuestions:", ...p.openQuestions.map((q) => `- ${q}`));
  return lines.join("\n");
}

/**
 * Build the report's section rows and the units a planner maps over. Reads the extraction cache
 * through the SAME canonical contract the maintenance routine writes with — the caller must pass the
 * namespace (served model + prompt schema + contract versions) its objects were produced under,
 * because a key computed under another namespace can never hit them (and must not pretend to).
 */
export function buildReportUnits(options: BuildUnitsOptions): BuiltUnits {
  const scope = workspaceScopeFor(options.root);
  const store = options.store ?? createSemanticStore({ root: options.root, scope });
  const resolver = store.createResolver();
  const units: ReportUnit[] = [];
  const tasks: ReportTaskRow[] = [];
  const bySlot: ReportCoverage["bySlot"] = {};
  const coverage: ReportCoverage = {
    tasks: 0,
    tasksWithoutShape: 0,
    sections: 0,
    hit: 0,
    miss: 0,
    deferred: 0,
    tombstoned: 0,
    dangling: 0,
    semanticCoverage: 0,
    bySlot,
  };

  for (const task of options.snapshot.tasks) {
    coverage.tasks += 1;
    const like: TaskLike = snapshotTaskLike(task);
    const keys = buildTaskSemanticKeys({
      workspaceScope: scope,
      task: like,
      servedModel: options.servedModel,
      canonicalizationVersion: options.canonicalizationVersion,
      extractionContract: options.extractionContract,
      promptSchema: options.promptSchema,
    });
    if (keys.shapeState !== "recognized") coverage.tasksWithoutShape += 1;
    const row: ReportTaskRow = {
      taskId: keys.taskId,
      title: keys.title,
      status: task.status,
      shape: keys.shape,
      shapeState: keys.shapeState,
      sectionCount: keys.sections.length,
      sections: [],
    };
    for (const { section, fingerprint } of keys.sections) {
      coverage.sections += 1;
      const resolved = section.deferred ? null : resolver(fingerprint.key);
      const state: SectionState = section.deferred
        ? "deferred"
        : resolved!.state === "hit"
          ? "hit"
          : resolved!.state === "tombstoned"
            ? "tombstoned"
            : resolved!.state === "dangling"
              ? "dangling"
              : "miss";
      coverage[state] += 1;
      const bucket = (bySlot[section.slot] ??= { total: 0, hit: 0, miss: 0, deferred: 0, tombstoned: 0, dangling: 0 });
      bucket.total += 1;
      bucket[state] += 1;
      const citation: CitationRef = {
        taskId: keys.taskId,
        slot: section.slot,
        occurrence: section.occurrence,
        sourceHash: section.sourceHash,
        sectionKey: fingerprint.key,
        objectId: resolved && resolved.state === "hit" ? resolved.objectId : null,
      };
      row.sections.push({
        slot: section.slot,
        occurrence: section.occurrence,
        sourceHash: section.sourceHash,
        sectionKey: fingerprint.key,
        state,
        nonWhitespaceChars: section.nonWhitespaceChars,
        citation,
        objectId: citation.objectId ?? null,
      });
      const payload = state === "hit" ? resolved?.object?.payload ?? null : null;
      const extractionText = state === "hit" ? renderExtractionText(payload) : null;
      // A HIT whose payload this file cannot render is NOT dropped: it falls back to the section
      // text (still cited) and is counted as a hit — the cache answered, the rendering did not.
      units.push({
        unitId: `${keys.taskId}|${section.slot}#${section.occurrence}`,
        citation,
        text: extractionText ?? section.canonicalContent,
        state,
        payload: payload ?? null,
        nonWhitespaceChars: section.nonWhitespaceChars,
      });
    }
    tasks.push(row);
  }
  coverage.semanticCoverage = coverage.sections === 0 ? 1 : coverage.hit / coverage.sections;
  return {
    units,
    tasks,
    coverage,
    namespace: {
      workspaceScope: scope,
      servedModel: options.servedModel,
      promptSchema: options.promptSchema,
      extractionContract: options.extractionContract,
      canonicalizationVersion: options.canonicalizationVersion,
    },
  };
}

// ── PROVISIONAL PREVIEWS: the units a preview maps over (task gap-quay-partial-report-during-warmup) ──
//
// A preview covers exactly ONE frozen warmup snapshot. Its input is the warmup's `targets` (the
// frozen eligible sections — task/slot/occurrence/fingerprint/sourceHash/canonical text), NOT a
// `FrozenSnapshot`: the warmup already froze the sections, and re-freezing the live store here would
// make a preview silently mix two instants (exactly what AC3 of this task forbids).
//
// The three-way difference from `buildReportUnits`:
//   · only a section whose extraction RESOLVES (state `hit`) becomes an included unit; a miss is an
//     OMISSION with a cause, never a unit carrying raw section text (a provisional preview over
//     「the cache plus raw bodies」 would look complete while synthesising nothing);
//   · the omitted identity keeps WHY it is missing (pending / deferred / failed / tombstoned /
//     dangling), because 「not attempted yet」 and 「attempts exhausted」 are different operator
//     readings;
//   · an object id is carried on every included unit so the preview names its INPUTS (the set of
//     cached extractions it was built from), which is what makes a later revision comparable.
export type PreviewCause = "pending" | "deferred" | "failed" | "tombstoned" | "dangling";

export interface PreviewOmission {
  identity: string;
  taskId: string;
  slot: string;
  occurrence: number;
  sourceHash: string;
  cause: PreviewCause;
  /** The failure/deferral reason the drain recorded, when it recorded one; null ⇔ none. */
  detail: string | null;
}

export interface PreviewCoverage {
  /** Sections the warmup FROZE for this snapshot — the denominator. */
  eligible: number;
  /** Sections this preview covers (a verified extraction resolved AND was cited) — the numerator. */
  covered: number;
  /** covered / eligible; 1 when eligible is 0 (an empty snapshot is fully covered, not 0%). */
  ratio: number;
  pending: number;
  deferred: number;
  failed: number;
  tombstoned: number;
  dangling: number;
}

export interface PreviewIncludedSection {
  identity: string;
  taskId: string;
  slot: string;
  occurrence: number;
  sourceHash: string;
  objectId: string;
}

/** One frozen warmup target, structurally (the caller passes `WarmupTarget[]`). Deliberately NOT
 *  imported from the warmup module: `report/` must not depend on the CLI's warmup implementation
 *  for its types (the values are passed in by the caller). */
export interface PreviewTarget {
  identity: string;
  taskId: string;
  slot: string;
  occurrence: number;
  sourceHash: string;
  fingerprint: string;
  canonicalContent: string;
}

/** The store verdict a target's fingerprint resolved to (the semantic store's own four values). */
export type PreviewResolve = { state: "hit"; objectId: string; payload: unknown } | { state: "miss" | "tombstoned" | "dangling" };

export interface BuildPreviewUnitsOptions {
  targets: readonly PreviewTarget[];
  resolve: (fingerprint: string) => PreviewResolve;
  /** Per-identity settlement facts from the drain's journal (failed / deferred / retry-pending),
   *  by identity. */
  settled?: ReadonlyMap<string, { cause: PreviewCause; detail: string | null }>;
}

export interface BuiltPreviewUnits {
  units: ReportUnit[];
  included: PreviewIncludedSection[];
  omissions: PreviewOmission[];
  coverage: PreviewCoverage;
}

function nonWhitespaceCount(text: string): number {
  return text.replace(/\s+/g, "").length;
}

/**
 * Build a preview's included units and its named omissions from ONE frozen warmup snapshot.
 *
 * A section is included ⇔ the store RESOLVES its fingerprint to a `hit` with an object id. The
 * object's payload is carried as the unit's payload and the resolution is recorded in `included`;
 * every other section lands in `omissions` with the most specific cause available:
 *   journal `failed` > journal `deferred` > store `tombstoned` > store `dangling` > `pending`.
 * (`pending` = 「the drain has not produced this extraction yet」 — the normal mid-warmup reading.)
 */
export function buildPreviewUnits(options: BuildPreviewUnitsOptions): BuiltPreviewUnits {
  const units: ReportUnit[] = [];
  const included: PreviewIncludedSection[] = [];
  const omissions: PreviewOmission[] = [];
  const coverage: PreviewCoverage = { eligible: 0, covered: 0, ratio: 0, pending: 0, deferred: 0, failed: 0, tombstoned: 0, dangling: 0 };
  for (const target of options.targets) {
    coverage.eligible += 1;
    const resolved = options.resolve(target.fingerprint);
    if (resolved.state === "hit") {
      coverage.covered += 1;
      included.push({
        identity: target.identity,
        taskId: target.taskId,
        slot: target.slot,
        occurrence: target.occurrence,
        sourceHash: target.sourceHash,
        objectId: resolved.objectId,
      });
      const citation: CitationRef = {
        taskId: target.taskId,
        slot: target.slot,
        occurrence: target.occurrence,
        sourceHash: target.sourceHash,
        sectionKey: target.fingerprint,
        objectId: resolved.objectId,
      };
      units.push({
        unitId: target.identity,
        citation,
        text: renderExtractionText(resolved.payload) ?? target.canonicalContent,
        state: "hit",
        payload: resolved.payload,
        nonWhitespaceChars: nonWhitespaceCount(target.canonicalContent),
      });
      continue;
    }
    const settled = options.settled?.get(target.identity) ?? null;
    const cause: PreviewCause = settled ? settled.cause : resolved.state === "miss" ? "pending" : resolved.state;
    coverage[cause] += 1;
    omissions.push({
      identity: target.identity,
      taskId: target.taskId,
      slot: target.slot,
      occurrence: target.occurrence,
      sourceHash: target.sourceHash,
      cause,
      detail: settled?.detail ?? null,
    });
  }
  coverage.ratio = coverage.eligible === 0 ? 1 : coverage.covered / coverage.eligible;
  return { units, included, omissions, coverage };
}

/** One covered item in the report: a claim (from an extraction) or a section (content without one). */
export interface ReportItem {
  schema: typeof REPORT_ITEM_SCHEMA;
  itemId: string;
  kind: "summary" | "claim" | "entity" | "open-question" | "section";
  text: string;
  citation: CitationRef;
  state: SectionState;
  level: number;
  source: "cache" | "section" | "model";
}

export interface SectionItem {
  itemId: string;
  text: string;
  citation: CitationRef;
  state: SectionState;
}

function itemIdOf(kind: string, citation: CitationRef, text: string): string {
  const chunk = citation.chunk ? `#c${citation.chunk.index}/${citation.chunk.total}` : "";
  return `item:${createHash("sha256").update(`${kind}\u0000${citation.taskId}\u0000${citation.slot}\u0000${citation.occurrence}\u0000${citation.sourceHash}${chunk}\u0000${text}`).digest("hex").slice(0, 24)}`;
}

/** Deterministic MAP: one extraction → its summary/claims/entities/open-questions; no extraction →
 *  one section item carrying the section text. */
export function deterministicMapOutputs(plan: MapReducePlan, unitById: ReadonlyMap<string, ReportUnit>): {
  batches: Array<{ batchId: string; claims: ReportItem[]; sections: SectionItem[] }>;
} {
  return {
    batches: plan.batches.map((batch) => {
      const claims: ReportItem[] = [];
      const sections: SectionItem[] = [];
      for (const chunk of batch.units) {
        const unit = unitById.get(chunk.sourceUnitId);
        if (!unit) throw new Error(`report map-reduce: plan chunk ${chunk.planUnitId} names an unknown unit`);
        const payload = unit.state === "hit" ? extractionPayload(unit.payload) : null;
        if (payload) {
          const before = claims.length;
          const push = (kind: ReportItem["kind"], text: string): void => {
            claims.push({
              schema: REPORT_ITEM_SCHEMA,
              itemId: itemIdOf(kind, chunk.citation, text),
              kind,
              text,
              citation: chunk.citation,
              state: unit.state,
              level: 1,
              source: "cache",
            });
          };
          if (payload.summary) push("summary", payload.summary);
          for (const c of payload.claims) push("claim", c);
          for (const e of payload.entities) push("entity", e);
          for (const q of payload.openQuestions) push("open-question", q);
          if (claims.length === before) {
            // A payload that rendered to nothing usable still gets a section item below.
            sections.push({ itemId: itemIdOf("section", chunk.citation, chunk.text), text: chunk.text, citation: chunk.citation, state: unit.state });
          }
        } else {
          sections.push({ itemId: itemIdOf("section", chunk.citation, chunk.text), text: chunk.text, citation: chunk.citation, state: unit.state });
        }
      }
      return { batchId: batch.batchId, claims, sections };
    }),
  };
}

export interface ReduceLevelResult {
  level: number;
  itemId: string;
  inputs: string[];
  inputClaims: number;
  outputClaims: number;
}

export interface DeterministicResult {
  claims: ReportItem[];
  sections: SectionItem[];
  mapBatches: number;
  reduceLevels: ReduceLevelResult[];
  finalItemId: string | null;
  stats: { claims: number; sections: number; dedupedClaims: number };
}

/** Deterministic REDUCE: a provenance-preserving union per planned level. Every claim keeps (or
 *  inherits) the citation of the extraction it came from — the reduce never invents provenance. */
export function deterministicExecute(plan: MapReducePlan, unitById: ReadonlyMap<string, ReportUnit>): DeterministicResult {
  const map = deterministicMapOutputs(plan, unitById);
  const nodeClaims = new Map<string, ReportItem[]>();
  const nodeSections = new Map<string, SectionItem[]>();
  for (const batch of map.batches) {
    nodeClaims.set(batch.batchId, batch.claims);
    nodeSections.set(batch.batchId, batch.sections);
  }
  const reduceLevels: ReduceLevelResult[] = [];
  let finalItemId: string | null = plan.batches.length === 1 ? plan.batches[0].batchId : null;
  for (const level of plan.reduce.levels) {
    for (const item of level.items) {
      const seen = new Set<string>();
      const claims: ReportItem[] = [];
      const sections: SectionItem[] = [];
      const sectionSeen = new Set<string>();
      let inputClaims = 0;
      for (const sourceId of item.sourceIds) {
        const sourceClaims = nodeClaims.get(sourceId) ?? [];
        inputClaims += sourceClaims.length;
        for (const claim of sourceClaims) {
          if (seen.has(claim.itemId)) continue;
          seen.add(claim.itemId);
          claims.push({ ...claim, level: level.level + 1 });
        }
        for (const section of nodeSections.get(sourceId) ?? []) {
          if (sectionSeen.has(section.itemId)) continue;
          sectionSeen.add(section.itemId);
          sections.push(section);
        }
      }
      nodeClaims.set(item.itemId, claims);
      nodeSections.set(item.itemId, sections);
      reduceLevels.push({ level: level.level, itemId: item.itemId, inputs: [...item.sourceIds], inputClaims, outputClaims: claims.length });
      if (plan.reduce.levels[plan.reduce.levels.length - 1] === level && level.items.length === 1) finalItemId = item.itemId;
    }
  }
  const allClaims = finalItemId ? nodeClaims.get(finalItemId) ?? [] : [...nodeClaims.values()].flat();
  const allSections = [...nodeSections.values()].flat();
  const deduped = new Map<string, ReportItem>();
  for (const claim of allClaims) deduped.set(claim.itemId, claim);
  const sectionDedup = new Map<string, SectionItem>();
  for (const section of allSections) sectionDedup.set(section.itemId, section);
  return {
    claims: [...deduped.values()].sort((a, b) => (a.itemId < b.itemId ? -1 : 1)),
    sections: [...sectionDedup.values()].sort((a, b) => (a.itemId < b.itemId ? -1 : 1)),
    mapBatches: map.batches.length,
    reduceLevels,
    finalItemId,
    stats: { claims: allClaims.length, sections: allSections.length, dedupedClaims: deduped.size },
  };
}

// ── the model-call seam (injected; this package never spawns) ──────────────────────────────────

export interface ModelMapRequest {
  kind: "map";
  id: string;
  prompt: string;
  maxOutputTokens: number;
  units: Array<{ unitId: string; citation: CitationRef; state: SectionState; text: string }>;
}

export interface ModelReduceRequest {
  kind: "reduce";
  id: string;
  level: number;
  prompt: string;
  maxOutputTokens: number;
  claims: Array<{ claimId: string; text: string; citation: CitationRef }>;
}

export interface ModelAnswer {
  /** Map: each claim must cite a unitId from the request. Reduce: each claim must cite a claimId. */
  claims: Array<{ text: string; unitId?: string; claimId?: string }>;
  /** The contract-shaped answer TEXT of a NON-claims analyzer shard (GOAL-932 / AC-1103). ONE caller
   *  port carries both jobs: the claims map/reduce path never sets or reads this field, and an
   *  analyzer shard reads ONLY it (its payload is decoded by its own codec, not canonicalized into
   *  claims). Absent/null ⇔ the caller produced no answer — a NAMED refusal downstream. */
  text?: string | null;
  usage?: { actualTokens?: number | null };
  /** The model the launcher reported SERVING this call (null/absent = it reported none). This is a
   *  reading of the stream, ⛔ never the requested alias — 「请求的模型」 and 「实际服务的模型」 are
   *  two different facts (GOAL-920 S3). */
  servedModel?: string | null;
  /** Terminal the call reached. Absent ⇒ `"ok"` (a plain seam that threw has already failed). */
  terminal?: string;
  /** true ⇔ this answer came from the persisted shard cache, not a launcher invocation. */
  reused?: boolean;
  /** Launcher processes this answer cost (retries included). Absent ⇒ 0 (a synthetic seam). */
  invocations?: number;
  /** Attempts this shard took (1 = no retry). */
  attempts?: number;
  wallMs?: number;
  promptChars?: number;
  launcher?: string | null;
}

export type ModelCall = (request: ModelMapRequest | ModelReduceRequest) => Promise<ModelAnswer>;

export const MAP_PROMPT_SCHEMA = "quay-report-map-prompt/v1";
export const REDUCE_PROMPT_SCHEMA = "quay-report-reduce-prompt/v1";

export function buildMapPrompt(batch: MapReducePlan["batches"][number]): string {
  return [
    `You are the MAP step of a full-history report. Prompt schema: ${MAP_PROMPT_SCHEMA}.`,
    "Read the units below and reply with STRICT JSON only:",
    '{"claims":[{"text":string,"unitId":string}]}',
    "Rules:",
    "- One entry per falsifiable statement the unit makes. Do not merge units; do not invent content.",
    "- unitId MUST be one of the ids shown in square brackets.",
    "- Copy each id EXACTLY as printed, character for character (no prefix added or removed).",
    `- At most ${batch.outputReserveTokens} output tokens.`,
    "",
    ...batch.units.map(
      (chunk, index) =>
        `[${chunk.planUnitId}] task=${chunk.citation.taskId} slot=${chunk.citation.slot} occurrence=${chunk.citation.occurrence}\n${chunk.text}${index === batch.units.length - 1 ? "" : "\n---"}`,
    ),
  ].join("\n");
}

export function buildReducePrompt(level: number, claims: Array<{ claimId: string; text: string }>, maxOutputTokens: number): string {
  return [
    `You are REDUCE level ${level} of a full-history report. Prompt schema: ${REDUCE_PROMPT_SCHEMA}.`,
    "Merge the claims below into the minimal set of distinct statements. Strict JSON only:",
    '{"claims":[{"text":string,"claimId":string}]}',
    "Rules:",
    "- claimId MUST be one of the ids shown in square brackets.",
    "- Copy each id EXACTLY as printed, character for character (no prefix added or removed).",
    "- Do not add a statement that is not a rewording of an input claim.",
    `- At most ${maxOutputTokens} output tokens.`,
    "",
    ...claims.map((c) => `[${c.claimId}] ${c.text}`),
  ].join("\n");
}

export interface RejectedClaim {
  text: string;
  reason: string;
  at: string;
}

export interface ModelExecuteResult {
  claims: ReportItem[];
  sections: SectionItem[];
  mapBatches: number;
  reduceLevels: ReduceLevelResult[];
  rejected: RejectedClaim[];
  usage: { calls: number; actualTokens: number | null; unavailable: boolean };
  /** The EXECUTION reading, kept apart from `usage` on purpose: how many shards were answered, how
   *  many of those cost a launcher process, how many came from the resume cache, which model served
   *  them. A run that answered everything from the cache has `launcherCalls:0` — it must not be
   *  reported as `planCalls` model calls (硬规则 3b/4b). */
  execution: ModelExecutionReading;
}

export interface ModelExecutionReading {
  /** The planner's planned call count (`plan.totals.modelCalls`). */
  planCalls: number;
  /** Shard answers obtained (map batches + reduce items executed). */
  seamCalls: number;
  /** Launcher processes actually started (retries included). */
  launcherCalls: number;
  /** Shard answers read from the persisted cache (⛔ not launcher calls). */
  reusedShards: number;
  attempts: number;
  servedModel: string | null;
  servedModels: string[];
  promptChars: number;
  wallMs: number;
}

/**
 * Run the plan through the injected model seam. Every returned claim is validated against the
 * request it answered; an invalid citation is DROPPED and NAMED — never kept, never re-pointed at
 * a nearby unit (which would fabricate provenance).
 */
/** The sentinel a cancellation-aware model seam throws; the orchestrator maps it to `cancelled`
 *  (a cancelled run is a terminal STATE, never a failure with a stack trace). */
export const REPORT_CANCELLED_MESSAGE = "REPORT_CANCELLED";

/**
 * Run `worker` over `items` with at most `limit` in flight, preserving plan order in the result.
 * After the FIRST failure no new work starts (the in-flight ones settle) and that error is rethrown
 * — a failing shard must stop the run, not be raced by the rest of the plan (AC4).
 */
export async function runConcurrentOrdered<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  if (items.length === 0) return results;
  let next = 0;
  let firstError: unknown = null;
  const width = Math.max(1, Math.min(Number.isFinite(limit) && limit >= 1 ? Math.floor(limit) : 1, items.length));
  const runner = async (): Promise<void> => {
    for (;;) {
      if (firstError !== null) return;
      const index = next;
      next += 1;
      if (index >= items.length) return;
      try {
        results[index] = await worker(items[index], index);
      } catch (err) {
        if (firstError === null) firstError = err;
        return;
      }
    }
  };
  await Promise.all(Array.from({ length: width }, () => runner()));
  if (firstError !== null) throw firstError;
  return results;
}

export async function executeWithModel(
  plan: MapReducePlan,
  unitById: ReadonlyMap<string, ReportUnit>,
  call: ModelCall,
  options: { cancelCheck?: () => boolean; concurrency?: number } = {},
): Promise<ModelExecuteResult> {
  const cancelled = (): void => {
    if (options.cancelCheck?.() === true) throw new Error(REPORT_CANCELLED_MESSAGE);
  };
  const concurrency = options.concurrency && options.concurrency > 0 ? options.concurrency : 1;
  const rejected: RejectedClaim[] = [];
  const usage = { calls: 0, actualTokens: null as number | null, unavailable: false };
  const execution: ModelExecutionReading = {
    planCalls: plan.totals.modelCalls,
    seamCalls: 0,
    launcherCalls: 0,
    reusedShards: 0,
    attempts: 0,
    servedModel: null,
    servedModels: [],
    promptChars: 0,
    wallMs: 0,
  };
  const addActual = (value: number | null | undefined): void => {
    if (typeof value === "number" && Number.isFinite(value)) usage.actualTokens = (usage.actualTokens ?? 0) + value;
    else usage.unavailable = true;
  };
  /** Fold one answered shard's self-report into the run-level execution reading. */
  const observe = (answer: ModelAnswer, promptFallback: number): void => {
    execution.seamCalls += 1;
    execution.launcherCalls += typeof answer?.invocations === "number" && Number.isFinite(answer.invocations) ? answer.invocations : 0;
    if (answer?.reused === true) execution.reusedShards += 1;
    execution.attempts += typeof answer?.attempts === "number" && Number.isFinite(answer.attempts) ? answer.attempts : 1;
    execution.promptChars += typeof answer?.promptChars === "number" && Number.isFinite(answer.promptChars) ? answer.promptChars : promptFallback;
    execution.wallMs += typeof answer?.wallMs === "number" && Number.isFinite(answer.wallMs) ? answer.wallMs : 0;
    const served = typeof answer?.servedModel === "string" && answer.servedModel.trim() !== "" ? answer.servedModel.trim() : null;
    if (served) {
      if (execution.servedModel === null) execution.servedModel = served;
      if (!execution.servedModels.includes(served)) execution.servedModels.push(served);
    }
  };

  // ── MAP (batches are independent ⇒ they run `concurrency`-wide, plan order preserved) ──────
  const mapRequests: ModelMapRequest[] = plan.batches.map((batch) => ({
    kind: "map" as const,
    id: batch.batchId,
    prompt: buildMapPrompt(batch),
    maxOutputTokens: batch.outputReserveTokens,
    units: batch.units.map((chunk) => {
      const unit = unitById.get(chunk.sourceUnitId);
      if (!unit) throw new Error(`report map-reduce: plan chunk ${chunk.planUnitId} names an unknown unit`);
      return { unitId: chunk.planUnitId, citation: chunk.citation, state: unit.state, text: chunk.text };
    }),
  }));
  const mapAnswers = await runConcurrentOrdered(mapRequests, concurrency, async (request) => {
    cancelled();
    usage.calls += 1;
    const answer = await call(request);
    addActual(answer?.usage?.actualTokens);
    observe(answer, request.prompt.length);
    return answer;
  });

  const nodeClaims = new Map<string, ReportItem[]>();
  const sections: SectionItem[] = [];
  for (let batchIndex = 0; batchIndex < plan.batches.length; batchIndex += 1) {
    const batch = plan.batches[batchIndex];
    const request = mapRequests[batchIndex];
    const answer = mapAnswers[batchIndex];
    if (!answer || !Array.isArray(answer.claims)) throw new Error(`report map-reduce: map call ${batch.batchId} returned no claims[]`);
    const byId = new Map(request.units.map((u) => [u.unitId, u]));
    const claims: ReportItem[] = [];
    for (const raw of answer.claims) {
      const text = typeof raw?.text === "string" ? raw.text.trim() : "";
      if (text === "") {
        rejected.push({ text: String(raw?.text ?? ""), reason: "EMPTY_CLAIM_TEXT", at: batch.batchId });
        continue;
      }
      const unit = typeof raw.unitId === "string" ? byId.get(raw.unitId) : undefined;
      if (!unit) {
        rejected.push({ text, reason: `UNKNOWN_UNIT ${JSON.stringify(raw.unitId ?? null)}`, at: batch.batchId });
        continue;
      }
      claims.push({
        schema: REPORT_ITEM_SCHEMA,
        itemId: itemIdOf("claim", unit.citation, text),
        kind: "claim",
        text,
        citation: unit.citation,
        state: unit.state,
        level: 1,
        source: "model",
      });
    }
    nodeClaims.set(batch.batchId, claims);
    // Section items exist only where the cache had no extraction — a model claim never replaces
    // coverage of a section whose content the model did not read.
    for (const chunk of batch.units) {
      const unit = unitById.get(chunk.sourceUnitId)!;
      if (unit.state !== "hit" || renderExtractionText(unit.payload) === null) {
        sections.push({ itemId: itemIdOf("section", chunk.citation, chunk.text), text: chunk.text, citation: chunk.citation, state: unit.state });
      }
    }
  }

  // ── REDUCE (recursive, consuming the previous level's claims only) ─────────────────────────
  const reduceLevels: ReduceLevelResult[] = [];
  let finalItemId: string | null = plan.batches.length === 1 ? plan.batches[0].batchId : null;
  for (const level of plan.reduce.levels) {
    cancelled();
    const jobs = level.items.map((item) => {
      const inputClaims: ReportItem[] = [];
      const seen = new Set<string>();
      for (const sourceId of item.sourceIds) {
        for (const claim of nodeClaims.get(sourceId) ?? []) {
          if (seen.has(claim.itemId)) continue;
          seen.add(claim.itemId);
          inputClaims.push(claim);
        }
      }
      const request: ModelReduceRequest = {
        kind: "reduce",
        id: item.itemId,
        level: level.level,
        prompt: buildReducePrompt(level.level, inputClaims.map((c) => ({ claimId: c.itemId, text: c.text })), budgetOf(plan)),
        maxOutputTokens: budgetOf(plan),
        claims: inputClaims.map((c) => ({ claimId: c.itemId, text: c.text, citation: c.citation })),
      };
      return { item, inputClaims, request };
    });
    const levelAnswers = await runConcurrentOrdered(jobs, concurrency, async (job) => {
      cancelled();
      usage.calls += 1;
      const answer = await call(job.request);
      addActual(answer?.usage?.actualTokens);
      observe(answer, job.request.prompt.length);
      return answer;
    });
    for (let jobIndex = 0; jobIndex < jobs.length; jobIndex += 1) {
      const job = jobs[jobIndex];
      const answer = levelAnswers[jobIndex];
      if (!answer || !Array.isArray(answer.claims)) throw new Error(`report map-reduce: reduce call ${job.item.itemId} returned no claims[]`);
      const byId = new Map(job.inputClaims.map((c) => [c.itemId, c]));
      const output: ReportItem[] = [];
      const outSeen = new Set<string>();
      for (const raw of answer.claims) {
        const text = typeof raw?.text === "string" ? raw.text.trim() : "";
        if (text === "") {
          rejected.push({ text: String(raw?.text ?? ""), reason: "EMPTY_CLAIM_TEXT", at: job.item.itemId });
          continue;
        }
        const source = typeof raw.claimId === "string" ? byId.get(raw.claimId) : undefined;
        if (!source) {
          rejected.push({ text, reason: `UNKNOWN_CLAIM ${JSON.stringify(raw.claimId ?? null)}`, at: job.item.itemId });
          continue;
        }
        const merged: ReportItem = {
          schema: REPORT_ITEM_SCHEMA,
          itemId: itemIdOf("claim", source.citation, text),
          kind: source.kind,
          text,
          citation: source.citation,
          state: source.state,
          level: level.level + 1,
          source: "model",
        };
        if (outSeen.has(merged.itemId)) continue;
        outSeen.add(merged.itemId);
        output.push(merged);
      }
      nodeClaims.set(job.item.itemId, output);
      reduceLevels.push({ level: level.level, itemId: job.item.itemId, inputs: [...job.item.sourceIds], inputClaims: job.inputClaims.length, outputClaims: output.length });
      if (level.items.length === 1) finalItemId = job.item.itemId;
    }
  }
  const claims = finalItemId ? nodeClaims.get(finalItemId) ?? [] : [...nodeClaims.values()].flat();
  return { claims, sections, mapBatches: plan.batches.length, reduceLevels, rejected, usage, execution };
}

function budgetOf(plan: MapReducePlan): number {
  return plan.budget.outputReserveTokens;
}

// ── citation verification ──────────────────────────────────────────────────────────────────────

export interface CitationCheck {
  claimId: string;
  valid: boolean;
  reason: string | null;
}

export interface VerifyOptions {
  snapshot: FrozenSnapshot;
  root: string;
  servedModel: string;
  promptSchema: string;
  extractionContract: string;
  canonicalizationVersion: string;
  store?: SemanticStore;
}

export interface CitationVerification {
  checked: number;
  valid: number;
  invalid: CitationCheck[];
  /** false ⇔ the snapshot could not be scanned for citations at all (never 「0 invalid」 then). */
  evaluated: boolean;
  reason: string | null;
}

/**
 * Independently rebuild every section's identity from the FROZEN snapshot and check each claim's
 * citation against it: task exists, slot/occurrence exists, sourceHash and semantic key match, the
 * chunk index is in range, and a cited object id actually resolves in the store.
 */
export function verifyClaims(claims: ReadonlyArray<{ itemId: string; citation: CitationRef }>, options: VerifyOptions): CitationVerification {
  if (!options.snapshot || !Array.isArray(options.snapshot.tasks)) {
    return { checked: 0, valid: 0, invalid: [], evaluated: false, reason: "the snapshot has no task rows" };
  }
  const scope = workspaceScopeFor(options.root);
  const store = options.store ?? createSemanticStore({ root: options.root, scope });
  const expected = new Map<string, Map<string, { sourceHash: string; sectionKey: string }>>();
  for (const task of options.snapshot.tasks) {
    const keys = buildTaskSemanticKeys({
      workspaceScope: scope,
      task: snapshotTaskLike(task),
      servedModel: options.servedModel,
      canonicalizationVersion: options.canonicalizationVersion,
      extractionContract: options.extractionContract,
      promptSchema: options.promptSchema,
    });
    const byIdentity = new Map<string, { sourceHash: string; sectionKey: string }>();
    for (const { section, fingerprint } of keys.sections) {
      byIdentity.set(`${section.slot}#${section.occurrence}`, { sourceHash: section.sourceHash, sectionKey: fingerprint.key });
    }
    expected.set(keys.taskId, byIdentity);
  }
  const invalid: CitationCheck[] = [];
  let valid = 0;
  for (const claim of claims) {
    const c = claim.citation;
    const taskSections = c && typeof c.taskId === "string" ? expected.get(c.taskId) : undefined;
    if (!taskSections) {
      invalid.push({ claimId: claim.itemId, valid: false, reason: `unknown taskId ${JSON.stringify(c?.taskId ?? null)}` });
      continue;
    }
    const section = taskSections.get(`${c.slot}#${c.occurrence}`);
    if (!section) {
      invalid.push({ claimId: claim.itemId, valid: false, reason: `task ${c.taskId} has no ${c.slot}#${c.occurrence}` });
      continue;
    }
    if (section.sourceHash !== c.sourceHash) {
      invalid.push({ claimId: claim.itemId, valid: false, reason: `sourceHash mismatch for ${c.taskId} ${c.slot}#${c.occurrence}` });
      continue;
    }
    if (section.sectionKey !== c.sectionKey) {
      invalid.push({ claimId: claim.itemId, valid: false, reason: `sectionKey mismatch for ${c.taskId} ${c.slot}#${c.occurrence}` });
      continue;
    }
    if (c.chunk && (!Number.isInteger(c.chunk.index) || !Number.isInteger(c.chunk.total) || c.chunk.index < 0 || c.chunk.index >= c.chunk.total)) {
      invalid.push({ claimId: claim.itemId, valid: false, reason: `bad chunk ${JSON.stringify(c.chunk)}` });
      continue;
    }
    if (typeof c.objectId === "string" && c.objectId !== "") {
      const object = store.readCitation(c.objectId);
      if (!object) {
        invalid.push({ claimId: claim.itemId, valid: false, reason: `cited object ${c.objectId} does not resolve` });
        continue;
      }
      if (object.fingerprint !== c.sectionKey) {
        invalid.push({ claimId: claim.itemId, valid: false, reason: `cited object ${c.objectId} answers a different section` });
        continue;
      }
    }
    valid += 1;
  }
  return { checked: claims.length, valid, invalid, evaluated: true, reason: null };
}

/** Re-exported so a caller can scan a task body without importing the semantic layer directly. */
export { scanTaskSections };
