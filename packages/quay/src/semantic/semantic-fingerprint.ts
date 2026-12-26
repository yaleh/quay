// semantic-fingerprint.ts — the content-addressed identity of ONE semantic extraction input
// (task gap-quay-semantic-section-contract-cache, GOAL-920 S1).
//
// ── WHAT IT ANSWERS ──────────────────────────────────────────────────────────────────────────────
// 「is the extraction I cached the extraction FOR THIS section, under THIS contract, for THIS
// model?」 — a single stable key. A cache hit is the claim 「same semantic input」, so the key must
// contain everything that can change the ANSWER and nothing that cannot.
//
// CONTAINS (all of it, or the cache lies):
//   workspace scope · taskId · detected shape · canonical slot · occurrence · title ·
//   sourceHash (canonical section text) · canonicalization version · extraction contract ·
//   prompt/schema namespace · served model
//
// CANNOT CONTAIN (these are MECHANICAL facts — they change constantly and change no semantic):
//   status · labels · depends_on · status history
// `mechanicalFacts()` still PUBLISHES them (the plan prints them next to each row) precisely so
// their exclusion is auditable: 「this value was read and deliberately not hashed」 is a reading,
// 「this value was never read」 is not. Reading them here also means the top-level `depends_on` home
// and the legacy `extra.depends_on` home are both consumed through the ONE kernel rule (the ABI
// view-model already projects them through `frontmatterDependsOnOrNull`); neither home can be
// silently unread without the plan document showing it.
//
// ── WHY `title` IS IN THE KEY (and body-wide fail is correct) ───────────────────────────────────
// The title is semantic context for every section of the task (an AC item's meaning depends on what
// the task IS), so a title change invalidates every section of that task. That is intentionally the
// coarsest granularity in the key and the AC states it: 「改 title 时该 task 的全部语义 section miss」.
//
// ── ONE HASH, ONE ALGORITHM VERSION ─────────────────────────────────────────────────────────────
// The key is `fp1:` + sha256 over a key-SORTED JSON of the parts. The `fp1:` prefix IS the
// algorithm version: changing how the key is computed (field order, normalization, an added part)
// must bump it, and every cached key then misses by construction rather than by a remembered
// migration.
//
// The sha256 itself is the kernel leaf `kernel/sha256.ts` — this module used to declare a private
// copy (finding `sha256hex-triplication`, routine `semantic-dedup-scan`), and `semantic-store.ts`,
// which sits on top of this one, declared a THIRD. One leaf, three importers.

import fs from "node:fs";
import { sha256Hex } from "../kernel/sha256.ts";
import {
  CANONICALIZATION_VERSION,
  EXTRACTION_CONTRACT_VERSION,
  EXTRACTION_PROMPT_SCHEMA,
  scanTaskSections,
  type CanonicalSection,
  type ShapeState,
  type SectionScan,
} from "./section-contract.ts";
import type { TaskShape } from "../kernel/task-shape-artifacts.ts";

/** The fingerprint ALGORITHM version (the `fp1:` prefix). Not a data version — see the header. */
export const FINGERPRINT_ALGORITHM = "fp1";

/** `servedModel` when no extraction namespace has been chosen yet. It is a REAL value (a namespace
 *  no extraction will ever be written under by accident), never a wildcard: a plan computed under
 *  it must not hit objects produced by a real model, and vice versa. */
export const MODEL_NAMESPACE_UNASSIGNED = "unassigned";

/** Deterministic JSON: object keys sorted, no whitespace. Exported because a caller that persists a
 *  fingerprint's parts must persist them in a comparable form (the store does). */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return "[" + value.map((v) => stableStringify(v)).join(",") + "]";
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableStringify(record[k])).join(",") + "}";
}

/**
 * The workspace scope a cache lives under: a hash of the workspace root's REAL path.
 *
 * `realpathSync` is load-bearing: the same workspace reached through a symlink (`/home/...` vs
 * `/data/home/...`) is one workspace, and two scopes for it would split its cache in two.
 */
export function workspaceScopeFor(root: string): string {
  const real = fs.realpathSync(root);
  return "ws:" + sha256Hex(real).slice(0, 16);
}

/** The eleven parts of a semantic key, each a plain value (no objects) so the key is comparable
 *  across processes and languages. */
export interface SemanticKeyParts {
  workspaceScope: string;
  taskId: string;
  shape: string;
  slot: string;
  occurrence: number;
  title: string;
  sourceHash: string;
  canonicalizationVersion: string;
  extractionContract: string;
  promptSchema: string;
  servedModel: string;
}

export interface SemanticFingerprint {
  /** `fp1:<64 hex>` — the cache key and the citation's identity for an extraction. */
  key: string;
  parts: SemanticKeyParts;
}

/** Build the key for one section input. Every part is required: a missing part is a caller bug, and
 *  defaulting it (to `""`, say) would make two different inputs collide — so an absent string part is
 *  encoded as the explicit `null`-normalized marker, never as a plausible value. */
export function semanticFingerprint(parts: SemanticKeyParts): SemanticFingerprint {
  const str = (v: unknown): string => (typeof v === "string" ? v : "");
  const normalized: SemanticKeyParts = {
    workspaceScope: str(parts.workspaceScope),
    taskId: str(parts.taskId),
    shape: str(parts.shape),
    slot: str(parts.slot),
    occurrence: Number.isInteger(parts.occurrence) ? parts.occurrence : 0,
    title: str(parts.title),
    sourceHash: str(parts.sourceHash),
    canonicalizationVersion: str(parts.canonicalizationVersion),
    extractionContract: str(parts.extractionContract),
    promptSchema: str(parts.promptSchema),
    servedModel: str(parts.servedModel),
  };
  return { key: `${FINGERPRINT_ALGORITHM}:${sha256Hex(stableStringify(normalized))}`, parts: normalized };
}

/** The ABI task fields this module consumes. Nothing else is read. */
export interface TaskLike {
  id: string;
  title?: string | null;
  status?: string | null;
  labels?: string[] | null;
  depends_on?: string[] | null;
  body?: string | null;
}

/** One status-history record, as much as the mechanical reading needs. */
export interface HistoryRecord {
  ts?: string | null;
  at?: string | null;
  to?: string | null;
}

export interface MechanicalFacts {
  /** `null` = the source did not carry the field (缺值 ≠ 空, 硬规则 6). */
  status: string | null;
  labels: string[];
  /** `absent` (the edge was never declared) is DISTINCT from `declared` with `ids: []`. */
  dependsOn: { state: "absent" | "declared"; ids: string[] };
  history: { records: number; lastAt: string | null };
  /** The constant list of fields this record publishes and the fingerprint never reads. */
  excludedFromFingerprint: string[];
}

/** The fields `mechanicalFacts` publishes and the fingerprint deliberately ignores. */
export const MECHANICAL_FIELDS = ["status", "labels", "dependsOn", "history"] as const;

/**
 * The mechanical reading of a task — published beside every plan row so 「not hashed」 is a stated
 * decision rather than an omission. `depends_on` arrives already projected through the kernel's ONE
 * precedence rule (top level wins over legacy `extra.depends_on`) by the ABI view-model; this
 * function must not re-derive it.
 */
export function mechanicalFacts(task: TaskLike, history: HistoryRecord[] = []): MechanicalFacts {
  const dependsOnRaw = task.depends_on;
  const records = Array.isArray(history) ? history : [];
  const lastAtRaw = records.length > 0 ? records[records.length - 1] : null;
  const lastAt = lastAtRaw && typeof lastAtRaw === "object" ? (lastAtRaw.at ?? lastAtRaw.ts ?? null) : null;
  return {
    status: typeof task.status === "string" ? task.status : null,
    labels: Array.isArray(task.labels) ? [...task.labels] : [],
    dependsOn:
      dependsOnRaw === null || dependsOnRaw === undefined
        ? { state: "absent", ids: [] }
        : { state: "declared", ids: [...dependsOnRaw] },
    history: { records: records.length, lastAt: typeof lastAt === "string" ? lastAt : null },
    excludedFromFingerprint: [...MECHANICAL_FIELDS],
  };
}

/** One section instance plus its semantic key. */
export interface SectionKey {
  section: CanonicalSection;
  fingerprint: SemanticFingerprint;
}

export interface TaskSemanticKeys {
  taskId: string;
  title: string;
  shape: TaskShape;
  shapeState: ShapeState;
  sections: SectionKey[];
  absentSlots: string[];
  unmappedHeadings: string[];
  slotCounts: Record<string, number> | null;
}

export interface BuildTaskKeysInput {
  workspaceScope: string;
  task: TaskLike;
  servedModel?: string;
  canonicalizationVersion?: string;
  extractionContract?: string;
  promptSchema?: string;
}

/**
 * Compute the semantic keys of ONE task. Pure apart from the contract tables; no fs, no clock.
 *
 * An UNRECOGNIZED / MISSING shape yields zero keys — and the caller must publish `shapeState`, not
 * 「0 sections」 (硬规则 3b). A deferred section (content below the extraction floor) still gets a
 * key: it is a real section with a real source, and its deferred-ness is a separate verdict the plan
 * counts — collapsing it into 「miss」 would schedule an extraction with nothing to extract.
 */
export function buildTaskSemanticKeys(input: BuildTaskKeysInput): TaskSemanticKeys {
  const task = input.task;
  const title = typeof task.title === "string" ? task.title : "";
  const body = typeof task.body === "string" ? task.body : "";
  const scan: SectionScan = scanTaskSections(body);
  const servedModel = input.servedModel ?? MODEL_NAMESPACE_UNASSIGNED;
  const canonicalizationVersion = input.canonicalizationVersion ?? CANONICALIZATION_VERSION;
  const extractionContract = input.extractionContract ?? EXTRACTION_CONTRACT_VERSION;
  const promptSchema = input.promptSchema ?? EXTRACTION_PROMPT_SCHEMA;
  const sections: SectionKey[] = scan.sections.map((section) => ({
    section,
    fingerprint: semanticFingerprint({
      workspaceScope: input.workspaceScope,
      taskId: task.id,
      shape: scan.shape,
      slot: section.slot,
      occurrence: section.occurrence,
      title,
      sourceHash: section.sourceHash,
      canonicalizationVersion,
      extractionContract,
      promptSchema,
      servedModel,
    }),
  }));
  return {
    taskId: task.id,
    title,
    shape: scan.shape,
    shapeState: scan.shapeState,
    sections,
    absentSlots: scan.absentSlots.map(String),
    unmappedHeadings: scan.unmappedHeadings,
    slotCounts: scan.slotCounts,
  };
}

/** The stable identity of a section WITHIN its task — `slot#occurrence`. Two scans of the same body
 *  pair their sections by this, never by array index (an inserted `## AC` shifts every later index). */
export function sectionIdentity(section: CanonicalSection): string {
  return `${section.slot}#${section.occurrence}`;
}

export interface SectionKeyDiff {
  /** Same identity, same key — the cached extraction is still the right one. */
  hit: SectionKey[];
  /** Same identity, DIFFERENT key — the semantic input changed; re-extract. */
  miss: SectionKey[];
  /** Identity present only in `next` (a new section). */
  added: SectionKey[];
  /** Identity present only in `prev` (a deleted section). */
  removed: SectionKey[];
}

/**
 * Compare two scans of the SAME task (before/after a body edit). This is the mechanical answer to
 * 「what did that edit actually invalidate」 — the plan and the maintenance routine both use it, so
 * 「only the AC section missed」 is a computed reading, not a claim.
 */
export function diffSectionKeys(prev: SectionKey[], next: SectionKey[]): SectionKeyDiff {
  const prevById = new Map<string, SectionKey>();
  for (const entry of prev) prevById.set(sectionIdentity(entry.section), entry);
  const diff: SectionKeyDiff = { hit: [], miss: [], added: [], removed: [] };
  const seen = new Set<string>();
  for (const entry of next) {
    const id = sectionIdentity(entry.section);
    seen.add(id);
    const before = prevById.get(id);
    if (!before) diff.added.push(entry);
    else if (before.fingerprint.key === entry.fingerprint.key) diff.hit.push(entry);
    else diff.miss.push(entry);
  }
  for (const entry of prev) {
    if (!seen.has(sectionIdentity(entry.section))) diff.removed.push(entry);
  }
  return diff;
}
