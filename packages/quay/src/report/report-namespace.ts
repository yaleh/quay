// report-namespace.ts — WHICH extraction namespace a report run reads the cache under.
//
// ── WHY THE NAMESPACE IS RESOLVED, NOT ASSUMED ────────────────────────────────────────────────
// An extraction object is keyed by (canonicalization, extraction contract, prompt schema, served
// model). Reading the cache under a different namespace yields 100% misses while LOOKING like a
// working cache — the exact 「读不懂 ⇒ 伪装成空」 shape. The namespace is therefore detected from
// the objects themselves when unambiguous, accepted explicitly when overridden, and REFUSED as
// `ambiguous` when the cache holds more than one namespace and the caller did not choose one.

import { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } from "../semantic/section-contract.ts";
import { DEFAULT_CANONICAL_SERVED_MODEL } from "../semantic/canonical-namespace.ts";
import { workspaceScopeFor } from "../semantic/semantic-fingerprint.ts";
import { createSemanticStore } from "../semantic/semantic-store.ts";

/** The extraction namespace a report run reads the cache under. */
export interface ExtractionNamespace {
  servedModel: string;
  promptSchema: string;
  extractionContract: string;
  canonicalizationVersion: string;
}

export interface NamespacePairReading extends ExtractionNamespace {
  objects: number;
}

export interface NamespaceResolution {
  /** `explicit` (the caller chose) / `detected` (exactly one in the cache) / `empty` (no objects;
   *  the S1 defaults are used) / `ambiguous` (more than one; a caller must choose) / `unreadable`. */
  state: "explicit" | "detected" | "empty" | "ambiguous" | "unreadable";
  namespace: ExtractionNamespace;
  pairs: NamespacePairReading[];
  reason: string | null;
}

/**
 * Resolve which extraction namespace this workspace's cache was written under.
 *
 * `requested` fields override the detected ones one by one (so a caller can pin only served model).
 * More than one namespace and no matching explicit choice ⇒ `ambiguous` — the run refuses rather
 * than silently mixing objects from two contracts in one report.
 */
export function resolveExtractionNamespace(
  root: string,
  requested?: Partial<Pick<ExtractionNamespace, "servedModel" | "promptSchema" | "extractionContract" | "canonicalizationVersion">>,
): NamespaceResolution {
  const scope = workspaceScopeFor(root);
  const defaults: ExtractionNamespace = {
    servedModel: DEFAULT_CANONICAL_SERVED_MODEL,
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
  };
  const store = createSemanticStore({ root, scope });
  const rebuilt = store.rebuildIndex({ dryRun: true });
  if (rebuilt.rejectedCorrupt > 0 && rebuilt.objectCount === 0) {
    return { state: "unreadable", namespace: { ...defaults, ...clean(requested) }, pairs: [], reason: "every extraction object in the cache is corrupt; the namespace cannot be read" };
  }
  const byPair = new Map<string, NamespacePairReading>();
  for (const entry of rebuilt.index.entries) {
    const object = store.readObject(entry.objectId);
    if (!object) continue;
    const pair: NamespacePairReading = {
      servedModel: object.servedModel,
      promptSchema: object.promptSchema,
      extractionContract: object.extractionContract,
      canonicalizationVersion: object.canonicalizationVersion,
      objects: 0,
    };
    const key = `${pair.servedModel}\u0000${pair.promptSchema}\u0000${pair.extractionContract}\u0000${pair.canonicalizationVersion}`;
    const prev = byPair.get(key);
    if (prev) prev.objects += 1;
    else byPair.set(key, { ...pair, objects: 1 });
  }
  const pairs = [...byPair.values()].sort((a, b) => b.objects - a.objects);
  const chosen = clean(requested);
  if (Object.keys(chosen).length > 0) {
    const base = pairs.length === 1 ? stripCount(pairs[0]) : defaults;
    return { state: "explicit", namespace: { ...base, ...chosen }, pairs, reason: null };
  }
  if (pairs.length === 0) return { state: "empty", namespace: defaults, pairs, reason: null };
  if (pairs.length === 1) return { state: "detected", namespace: stripCount(pairs[0]), pairs, reason: null };
  return {
    state: "ambiguous",
    namespace: defaults,
    pairs,
    reason: `the cache holds ${pairs.length} extraction namespaces (${pairs.map((p) => `${p.servedModel}/${p.promptSchema}`).join(", ")}) — pass --model and --prompt-schema to choose one; a report never mixes namespaces`,
  };
}

function clean(requested?: Partial<ExtractionNamespace>): Partial<ExtractionNamespace> {
  const out: Partial<ExtractionNamespace> = {};
  if (!requested) return out;
  for (const key of ["servedModel", "promptSchema", "extractionContract", "canonicalizationVersion"] as const) {
    const value = requested[key];
    if (typeof value === "string" && value.trim() !== "") out[key] = value.trim();
  }
  return out;
}

function stripCount(pair: NamespacePairReading): ExtractionNamespace {
  const { objects: _objects, ...rest } = pair;
  return rest;
}
