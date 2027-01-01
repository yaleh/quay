// semantic/domain-history/identity.ts — TWO identity layers for a DOMAIN report
// (GOAL-932 / AC-1106; task gap-domain-history-identity-legacy-report-compat, Plan 2).
//
// ── THE TWO LAYERS, AND WHY THEY MUST NOT BE ONE ────────────────────────────────────────────
//   1. REPORT-LOCAL NODE IDENTITY — `localNodeIdentity(scope, localId)`.
//      A local id (`tsk-alpha`, `theme-1a2b`) is only unique INSIDE one report run. The same
//      string in another workspace, another analysis or another run is a DIFFERENT node. So the
//      identity is (workspaceScope, analysisId, runId, localId) and `nodeId` is the content
//      address of all four. This is the layer every edge, anchor and evidence reference in the
//      DOMAIN document is remapped through, EXPLICITLY, by `IdentityRemapTable` — an id that has
//      no remap entry is a NAMED refusal, never a silent pass-through (硬规则 3b).
//
//   2. STABLE SEMANTIC SUBJECT IDENTITY — `resolveStableSubjects(...)`.
//      "The same subject across runs" is a CLAIM, not an observation. Two declarations that share
//      an anchor (a task id, an evidence section), or that carry the same label / `same-theme`
//      relation, are NOT thereby the same subject: a model can name two different subjects over
//      one task, and a rerun can re-partition one subject into two. So:
//        · a declaration with no resolution decision is `unresolved` — it keeps its local identity
//          and names every other declaration it MIGHT be (its `possibleMatches`), and it does NOT
//          get a stable id (contract.ts's invariant: `subjectId === null` ⇔ unresolved);
//        · a stable id is minted ONLY by an explicit, EVIDENCE-BEARING decision
//          (`merge` / `split`), which records the anchors + refs + reason it was taken on;
//        · the lineage (merged_from / split_from) is part of the ledger, and replaying the ledger
//          reproduces the same subject ids — or the replay REFUSES by name (`lineage-mismatch`).
//
// ── WHY ANCHOR EQUALITY DOES NOT COLLAPSE ──────────────────────────────────────────────────
// The subject id is a digest over the DECLARED MEMBERSHIP plus the anchor set — never over the
// anchor set alone. Two declarations with identical anchors therefore get two different ids while
// unresolved, and only a decision folds them into one. If the id were `hash(anchors)`, "same
// anchors ⇒ same subject" would be true by construction and the task's requirement (ambiguity is
// not auto-resolved) would be untestable — a structural impossibility masquerading as a check
// (硬规则 4).
//
// ── WHAT THIS MODULE IMPORTS, AND WHAT IT MUST NEVER IMPORT ─────────────────────────────────
// Kernel leaves (`sha256.ts`, `plain-record.ts`), the semantic JSON primitive
// (`semantic-fingerprint.ts`) and the contract's TYPES. ⛔ It imports NOTHING from
// `semantic/graph/**` and takes no store/directory parameter: identity over DOMAIN data is a pure
// function, so it keeps working when there is no graph, when the graph is corrupt, and when a
// graph importer refuses. That is the property AC3 measures (see the header of legacy-import.ts).
//
// ── EXISTING IDENTITY LIBRARY: EXAMINED, NOT REUSED (Plan 2's "pure-function reuse" clause) ──
// `semantic/graph/theme-identity.ts` already owns a stable-id + merge/split ledger — but it opens
// against `graph-store.ts` (`themeAnchorProjections` reads the graph file) and its ids are
// `hash(anchor set)`, which is exactly the auto-collapse this task forbids. Reusing it would wire
// a graph read into DOMAIN identity and would make anchor equality decisive. So the properties
// are re-implemented here as PURE functions over DOMAIN data; ⛔ no graph-store integration.

import { sha256Hex } from "../../kernel/sha256.ts";
import { isPlainRecord as isRecord } from "../../kernel/plain-record.ts";
import { stableStringify } from "../semantic-fingerprint.ts";
import type { SubjectRef } from "./contract.ts";

// ── versions + prefixes ─────────────────────────────────────────────────────────────────────

/** The identity LAYER's schema (the shapes below; bump on any breaking change). */
export const DOMAIN_IDENTITY_SCHEMA = "quay-domain-history-identity/v1";
/** The remap table's schema. */
export const DOMAIN_IDENTITY_REMAP_SCHEMA = "quay-domain-history-identity-remap/v1";
/** The subject-ledger replay's schema. */
export const DOMAIN_SUBJECT_LEDGER_SCHEMA = "quay-domain-history-subject-ledger/v1";

export const LOCAL_NODE_PREFIX = "dhnode:";
export const LOCAL_EDGE_PREFIX = "dhedge:";
export const LOCAL_ANCHOR_PREFIX = "dhanchor:";
export const LOCAL_EVIDENCE_PREFIX = "dhevidence:";
export const STABLE_SUBJECT_PREFIX = "dhsub:";

// ── result vocabulary (named refusals, never booleans — 硬规则 3b) ───────────────────────────

export type IdentityRefusalCode =
  | "not-an-object"
  | "scope-incomplete"
  | "local-id-empty"
  | "duplicate-remap"
  | "unmapped-node"
  | "unmapped-edge"
  | "unmapped-anchor"
  | "unmapped-evidence"
  | "collision"
  | "declaration-incomplete"
  | "duplicate-candidate"
  | "scope-mismatch"
  | "unknown-candidate"
  | "unknown-subject"
  | "decision-incomplete"
  | "merge-without-evidence"
  | "merge-without-reason"
  | "split-without-parts"
  | "conflicting-resolution"
  | "applied-twice"
  | "lineage-mismatch";

export interface IdentityRefusal {
  ok: false;
  code: IdentityRefusalCode;
  subject: string;
  reason: string;
}

export interface IdentityOk<T> {
  ok: true;
  value: T;
}

export function refuseIdentity(code: IdentityRefusalCode, subject: string, reason: string): IdentityRefusal {
  return { ok: false, code, subject, reason };
}

export function isIdentityRefusal(result: { ok: boolean } | null | undefined): result is IdentityRefusal {
  return !!result && result.ok === false;
}

const ok = <T>(value: T): IdentityOk<T> => ({ ok: true, value });
const canonical = (value: unknown): string => stableStringify(value);
const digest = (value: unknown, prefix: string): string => prefix + sha256Hex(canonical(value)).slice(0, 24);

const nonEmptyString = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

function uniqueSorted(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

// ── layer 1: report-local node identity ─────────────────────────────────────────────────────

/** The identity of ONE report run: the scope an id is local to. `runId: null` ⇔ no durable run
 *  underlies the document (a legacy import, a fixture-stage report) — ⛔ never an invented id. */
export interface ReportLocalScope {
  workspaceScope: string;
  analysisId: string;
  runId: string | null;
}

/** The readable scope key: two documents share it iff every identity component matches. */
export function identityScopeKey(scope: ReportLocalScope): string {
  return canonical({ workspaceScope: scope.workspaceScope, analysisId: scope.analysisId, runId: scope.runId });
}

export interface LocalNodeIdentity {
  /** The id as written in the source document (`tsk-alpha`, `theme-1a2b`). */
  localId: string;
  /** `dhnode:<24 hex>` — content address of (workspaceScope, analysisId, runId, localId). */
  nodeId: string;
  workspaceScope: string;
  analysisId: string;
  runId: string | null;
}

function scopeProblem(scope: unknown): IdentityRefusal | null {
  if (!isRecord(scope)) return refuseIdentity("not-an-object", "scope", "a report-local scope must be an object {workspaceScope, analysisId, runId}");
  if (!nonEmptyString(scope.workspaceScope)) return refuseIdentity("scope-incomplete", "scope.workspaceScope", "workspaceScope must be a non-empty string (an unscoped local id is not an identity)");
  if (!nonEmptyString(scope.analysisId)) return refuseIdentity("scope-incomplete", "scope.analysisId", "analysisId must be a non-empty string");
  if (!("runId" in scope)) return refuseIdentity("scope-incomplete", "scope.runId", "runId is REQUIRED and must be `null` when the document has no durable run (missing ≠ null, 硬规则 6)");
  if (scope.runId !== null && !nonEmptyString(scope.runId)) return refuseIdentity("scope-incomplete", "scope.runId", `runId must be a non-empty string or null (got ${JSON.stringify(scope.runId)})`);
  return null;
}

/** The report-local identity of `localId` inside `scope`. */
export function localNodeIdentity(scope: ReportLocalScope, localId: unknown): IdentityOk<LocalNodeIdentity> | IdentityRefusal {
  const problem = scopeProblem(scope);
  if (problem) return problem;
  if (!nonEmptyString(localId)) return refuseIdentity("local-id-empty", "localId", `a local id must be a non-empty string (got ${JSON.stringify(localId)})`);
  return ok({
    localId,
    nodeId: digest({ workspaceScope: scope.workspaceScope, analysisId: scope.analysisId, runId: scope.runId, localId }, LOCAL_NODE_PREFIX),
    workspaceScope: scope.workspaceScope,
    analysisId: scope.analysisId,
    runId: scope.runId,
  });
}

/** Re-derive a node's id from its own recorded parts — the check that a stored id is not forged. */
export function verifyLocalNodeIdentity(node: unknown): IdentityOk<LocalNodeIdentity> | IdentityRefusal {
  if (!isRecord(node)) return refuseIdentity("not-an-object", "node", "a local node identity must be an object");
  const rebuilt = localNodeIdentity(
    { workspaceScope: node.workspaceScope as string, analysisId: node.analysisId as string, runId: (node.runId ?? null) as string | null },
    node.localId,
  );
  if (isIdentityRefusal(rebuilt)) return rebuilt;
  if (rebuilt.value.nodeId !== node.nodeId) {
    return refuseIdentity("collision", String(node.localId), `stored nodeId ${JSON.stringify(node.nodeId)} does not re-derive (expected ${JSON.stringify(rebuilt.value.nodeId)})`);
  }
  return rebuilt;
}

/** Are these two references the same node? ⛔ Compares the full identity, never the bare local id:
 *  `localId` equality across runs/workspaces is exactly the collision this layer prevents. */
export function sameLocalNode(a: Pick<LocalNodeIdentity, "nodeId">, b: Pick<LocalNodeIdentity, "nodeId">): boolean {
  return a.nodeId === b.nodeId;
}

/** A `SubjectRef` for a report-local node that has NO stable subject: `state: "unresolved"` and
 *  `subjectId: null` (contract.ts's invariant), keeping the local identity so two unresolved
 *  subjects stay distinguishable. */
export function localSubjectRef(node: LocalNodeIdentity, label: string | null = null): SubjectRef {
  return { localId: node.localId, state: "unresolved", subjectId: null, label };
}

// ── explicit remap table: every edge / anchor / evidence reference ───────────────────────────

/** The source side of a remap: the scope the source's local ids are local TO. */
export type RemapSource = ReportLocalScope;

/** A reference key inside a source scope: `<scopeKey>#<ref>`. The scope key is part of the key on
 *  purpose — the same `tsk-alpha` in two sources produces two keys and two target ids. */
export function refKey(scope: ReportLocalScope, ref: string): string {
  return `${identityScopeKey(scope)}#${ref}`;
}

export interface IdentityRemapTable {
  schema: typeof DOMAIN_IDENTITY_REMAP_SCHEMA;
  source: RemapSource;
  target: ReportLocalScope;
  /** `<scopeKey>#<localId>` → `dhnode:…` */
  node: Record<string, string>;
  /** `<scopeKey>#<edgeId>` → `dhedge:…` */
  edge: Record<string, string>;
  /** `<scopeKey>#<anchorKey>` → `dhanchor:…` */
  anchor: Record<string, string>;
  /** `<scopeKey>#<ownerId>#<index>` → `dhevidence:…` */
  evidence: Record<string, string>;
}

export interface RemapSpec {
  source: RemapSource;
  target: ReportLocalScope;
  nodes: readonly string[];
  edges: readonly string[];
  anchors: readonly string[];
  evidence: readonly string[];
}

/** Build the explicit remap. Every reference the caller will later ask for must be declared HERE;
 *  an undeclared one is refused at use time (`unmapped-*`). A repeated declaration is refused
 *  (`duplicate-remap`) rather than silently de-duplicated — a duplicate means the caller thinks
 *  two refs are distinct when they are the same one. */
export function buildIdentityRemapTable(spec: RemapSpec): IdentityOk<IdentityRemapTable> | IdentityRefusal {
  const sourceProblem = scopeProblem(spec.source);
  if (sourceProblem) return sourceProblem;
  const targetProblem = scopeProblem(spec.target);
  if (targetProblem) return targetProblem;

  // A NODE is remapped to its own report-local identity — the SAME value `localNodeIdentity`
  // produces for that ref in the target scope. Deriving it a second way here would make a node's
  // id depend on WHICH door it was reached through (identity vs remap), and an edge endpoint would
  // then disagree with the node it points at.
  const nodes = ((): IdentityOk<Record<string, string>> | IdentityRefusal => {
    const out: Record<string, string> = {};
    for (const ref of spec.nodes) {
      if (!nonEmptyString(ref)) return refuseIdentity("unmapped-node", "node", `a node ref must be a non-empty string (got ${JSON.stringify(ref)})`);
      const key = refKey(spec.source, ref);
      if (key in out) return refuseIdentity("duplicate-remap", key, `the node ref ${JSON.stringify(ref)} is declared twice in one remap spec`);
      const identity = localNodeIdentity(spec.target, ref);
      if (isIdentityRefusal(identity)) return identity;
      out[key] = identity.value.nodeId;
    }
    return ok(out);
  })();
  if (isIdentityRefusal(nodes)) return nodes;

  const fill = (
    refs: readonly string[],
    kind: "edge" | "anchor",
    prefix: string,
  ): IdentityOk<Record<string, string>> | IdentityRefusal => {
    const out: Record<string, string> = {};
    for (const ref of refs) {
      if (!nonEmptyString(ref)) return refuseIdentity(kind === "edge" ? "unmapped-edge" : "unmapped-anchor", kind, `${kind} ref must be a non-empty string (got ${JSON.stringify(ref)})`);
      const key = refKey(spec.source, ref);
      if (key in out) return refuseIdentity("duplicate-remap", key, `the ${kind} ref ${JSON.stringify(ref)} is declared twice in one remap spec`);
      out[key] = digest({ target: identityScopeKey(spec.target), kind, ref }, prefix);
    }
    return ok(out);
  };

  const edges = fill(spec.edges, "edge", LOCAL_EDGE_PREFIX);
  if (isIdentityRefusal(edges)) return edges;
  const anchors = fill(spec.anchors, "anchor", LOCAL_ANCHOR_PREFIX);
  if (isIdentityRefusal(anchors)) return anchors;

  const evidence: Record<string, string> = {};
  for (const ref of spec.evidence) {
    if (!nonEmptyString(ref)) return refuseIdentity("unmapped-evidence", "evidence", `an evidence ref must be a non-empty string (got ${JSON.stringify(ref)})`);
    const key = refKey(spec.source, ref);
    if (key in evidence) return refuseIdentity("duplicate-remap", key, `the evidence ref ${JSON.stringify(ref)} is declared twice in one remap spec`);
    evidence[key] = digest({ target: identityScopeKey(spec.target), kind: "evidence", ref }, LOCAL_EVIDENCE_PREFIX);
  }

  // Distinct source keys must not land on one target id (that WOULD be a collision: two different
  // references silently merged into one). This cannot happen for a well-formed target scope, which
  // is exactly why it is checked: a forged/edited table has to be caught, not trusted.
  const seen = new Map<string, string>();
  for (const bucket of [nodes.value, edges.value, anchors.value, evidence]) {
    for (const [key, value] of Object.entries(bucket)) {
      const previous = seen.get(value);
      if (previous !== undefined && previous !== key) {
        return refuseIdentity("collision", value, `target id ${JSON.stringify(value)} is produced by two source refs (${JSON.stringify(previous)} and ${JSON.stringify(key)})`);
      }
      seen.set(value, key);
    }
  }

  return ok({
    schema: DOMAIN_IDENTITY_REMAP_SCHEMA,
    source: { ...spec.source },
    target: { ...spec.target },
    node: nodes.value,
    edge: edges.value,
    anchor: anchors.value,
    evidence,
  });
}

function lookupRemap(
  table: unknown,
  bucket: "node" | "edge" | "anchor" | "evidence",
  ref: string,
): IdentityOk<string> | IdentityRefusal {
  const code =
    bucket === "node" ? "unmapped-node" : bucket === "edge" ? "unmapped-edge" : bucket === "anchor" ? "unmapped-anchor" : "unmapped-evidence";
  if (!isRecord(table) || !isRecord(table[bucket])) {
    return refuseIdentity("not-an-object", bucket, `remap table carries no ${bucket} bucket — a reference cannot be remapped through an absent table`);
  }
  const key = refKey(table.source as RemapSource, ref);
  const value = (table[bucket] as Record<string, unknown>)[key];
  if (typeof value !== "string" || value.length === 0) {
    return refuseIdentity(code, ref, `the ${bucket} ref ${JSON.stringify(ref)} has NO entry in the remap table (key ${JSON.stringify(key)}) — an unmapped reference is refused, never passed through`);
  }
  return ok(value);
}

/** Remap one node reference; an undeclared node is `unmapped-node`. */
export function remapNode(table: IdentityRemapTable, localId: string): IdentityOk<{ localId: string; nodeId: string }> | IdentityRefusal {
  const mapped = lookupRemap(table, "node", localId);
  if (isIdentityRefusal(mapped)) return mapped;
  return ok({ localId, nodeId: mapped.value });
}

/** Remap one edge AND both of its endpoints. An edge whose id is mapped but whose endpoint is not
 *  is refused (`unmapped-node`, naming the endpoint) — a half-remapped edge is a dangling edge. */
export function remapEdge(
  table: IdentityRemapTable,
  edge: { edgeId: string; from: string; to: string },
): IdentityOk<{ edgeId: string; fromNodeId: string; toNodeId: string }> | IdentityRefusal {
  if (!isRecord(edge)) return refuseIdentity("not-an-object", "edge", "an edge must be an object {edgeId, from, to}");
  const edgeId = lookupRemap(table, "edge", edge.edgeId);
  if (isIdentityRefusal(edgeId)) return edgeId;
  const from = lookupRemap(table, "node", edge.from);
  if (isIdentityRefusal(from)) return refuseIdentity("unmapped-node", edge.from, `edge ${JSON.stringify(edge.edgeId)} has an unmapped endpoint: ${from.reason}`);
  const to = lookupRemap(table, "node", edge.to);
  if (isIdentityRefusal(to)) return refuseIdentity("unmapped-node", edge.to, `edge ${JSON.stringify(edge.edgeId)} has an unmapped endpoint: ${to.reason}`);
  return ok({ edgeId: edgeId.value, fromNodeId: from.value, toNodeId: to.value });
}

/** Remap one evidence anchor. */
export function remapAnchor(table: IdentityRemapTable, anchorKey: string): IdentityOk<string> | IdentityRefusal {
  return lookupRemap(table, "anchor", anchorKey);
}

/** Remap one evidence reference (`<ownerId>#<index>`). */
export function remapEvidence(table: IdentityRemapTable, evidenceKey: string): IdentityOk<string> | IdentityRefusal {
  return lookupRemap(table, "evidence", evidenceKey);
}

export interface RemapVerification {
  ok: boolean;
  missing: Array<{ bucket: string; key: string }>;
  extra: Array<{ bucket: string; key: string }>;
  evaluated: boolean;
  reason: string | null;
}

/** Is the table EXACTLY the declared set — no reference missing, none extra? Enumeration, not a
 *  boolean: every missing/extra key is named (硬规则 3). */
export function verifyRemapTable(table: unknown, expected: RemapSpec): RemapVerification {
  if (!isRecord(table) || !isRecord(table.node) || !isRecord(table.edge) || !isRecord(table.anchor) || !isRecord(table.evidence)) {
    return { ok: false, missing: [], extra: [], evaluated: false, reason: "remap-not-an-object" };
  }
  const sourceProblem = scopeProblem(table.source);
  if (sourceProblem) return { ok: false, missing: [], extra: [], evaluated: false, reason: `remap-source-${sourceProblem.code}` };

  const wanted: Array<[string, readonly string[]]> = [
    ["node", expected.nodes],
    ["edge", expected.edges],
    ["anchor", expected.anchors],
    ["evidence", expected.evidence],
  ];
  const missing: Array<{ bucket: string; key: string }> = [];
  const extra: Array<{ bucket: string; key: string }> = [];
  for (const [bucket, refs] of wanted) {
    const declared = new Set(refs.map((ref) => refKey(table.source as RemapSource, ref)));
    const carried = new Set(Object.keys(table[bucket] as Record<string, string>));
    for (const key of declared) if (!carried.has(key)) missing.push({ bucket, key });
    for (const key of carried) if (!declared.has(key)) extra.push({ bucket, key });
  }
  return { ok: missing.length === 0 && extra.length === 0, missing, extra, evaluated: true, reason: null };
}

// ── layer 2: stable semantic subjects (evidence-bearing resolution + lineage) ───────────────

/** One DECLARATION: "this source named this subject, over these local nodes, with these anchors".
 *  `labels`/`declaredKey` are DISPLAY inputs only — ⛔ they never enter a subject id. */
export interface SubjectDeclaration {
  /** Stable handle for the declaration itself (e.g. `theme-1a2b` in the legacy report). */
  candidateId: string;
  scope: ReportLocalScope;
  declaredKey: string | null;
  localIds: string[];
  anchorIds: string[];
  labels: string[];
}

/** What a resolution decision was taken ON. An empty evidence set is not a decision, it is a
 *  guess — refused by name. */
export interface ResolutionEvidence {
  anchorIds: string[];
  refs: string[];
  reason: string;
}

export type SubjectLineageKind = "merged" | "split";

export interface SubjectLineageEvent {
  eventId: string;
  kind: SubjectLineageKind;
  /** The subject id the event produced (the merged subject, or the split parent). */
  subjectId: string;
  /** `merged`: the declaration ids folded in. `split`: the parent subject id. */
  from: string[];
  /** `merged`: `[subjectId]`. `split`: the successor subject ids (two or more). */
  to: string[];
  evidence: ResolutionEvidence;
}

export interface MergeDecision {
  kind: "merge";
  candidates: string[];
  evidence: ResolutionEvidence;
}

export interface SplitPart {
  candidateId: string;
  anchorIds: string[];
  labels?: string[];
}

export interface SplitDecision {
  kind: "split";
  /** A declaration id (re-partitioning one declared subject) or a minted subject id. */
  parent: string;
  parts: SplitPart[];
  evidence: ResolutionEvidence;
}

export type ResolutionDecision = MergeDecision | SplitDecision;

export interface StableSubject {
  /** `null` ⇔ `state === "unresolved"` (contract.ts's invariant). */
  subjectId: string | null;
  state: "resolved" | "unresolved";
  declaredKey: string | null;
  labels: string[];
  localIds: string[];
  anchorIds: string[];
  /** The declaration ids folded into this subject. */
  candidates: string[];
  /** Unresolved only: the other candidates that share at least one anchor with this one. Their
   *  existence is REPORTED, never acted on — an anchor overlap is a question, not an answer. */
  possibleMatches: string[];
  lineage: SubjectLineageEvent[];
}

export interface SubjectResolution {
  schema: typeof DOMAIN_SUBJECT_LEDGER_SCHEMA;
  scope: ReportLocalScope;
  subjects: StableSubject[];
  events: SubjectLineageEvent[];
}

export interface SubjectResolutionInput {
  scope: ReportLocalScope;
  declarations: SubjectDeclaration[];
  decisions?: ResolutionDecision[];
}

function evidenceProblem(evidence: unknown, label: string): IdentityRefusal | null {
  if (!isRecord(evidence)) return refuseIdentity("decision-incomplete", label, "an evidence block is required on every resolution decision");
  const anchors = Array.isArray(evidence.anchorIds) ? evidence.anchorIds.filter(nonEmptyString) : [];
  const refs = Array.isArray(evidence.refs) ? evidence.refs.filter(nonEmptyString) : [];
  if (anchors.length === 0 && refs.length === 0) {
    return refuseIdentity("merge-without-evidence", label, "a resolution decision with NO anchor and NO ref is a guess: equal anchors/labels are not evidence of identity");
  }
  if (!nonEmptyString(evidence.reason)) {
    return refuseIdentity("merge-without-reason", label, "a resolution decision must state the reason it was taken (an unexplained identity merge is unappealable)");
  }
  return null;
}

function normalizeEvidence(evidence: ResolutionEvidence): ResolutionEvidence {
  return {
    anchorIds: uniqueSorted(evidence.anchorIds ?? []),
    refs: uniqueSorted(evidence.refs ?? []),
    reason: String(evidence.reason),
  };
}

function subjectIdFor(scope: ReportLocalScope, candidates: readonly string[], anchorIds: readonly string[]): string {
  return digest({ scope: identityScopeKey(scope), candidates: uniqueSorted(candidates), anchorIds: uniqueSorted(anchorIds) }, STABLE_SUBJECT_PREFIX);
}

/** Resolve every declaration into a `StableSubject`, applying the caller's EXPLICIT decisions.
 *  Pure: same declarations + same decisions ⇒ byte-identical subjects. */
export function resolveStableSubjects(input: SubjectResolutionInput): IdentityOk<SubjectResolution> | IdentityRefusal {
  if (!isRecord(input)) return refuseIdentity("not-an-object", "resolution", "resolveStableSubjects expects {scope, declarations, decisions}");
  const scopeProblemResult = scopeProblem(input.scope);
  if (scopeProblemResult) return scopeProblemResult;
  if (!Array.isArray(input.declarations)) return refuseIdentity("declaration-incomplete", "declarations", "declarations must be an array");

  const byId = new Map<string, SubjectDeclaration>();
  for (const declaration of input.declarations) {
    if (!isRecord(declaration)) return refuseIdentity("declaration-incomplete", "declarations[]", "a declaration must be an object");
    if (!nonEmptyString(declaration.candidateId)) return refuseIdentity("declaration-incomplete", "declaration.candidateId", "every declaration needs a candidateId");
    if (byId.has(declaration.candidateId)) return refuseIdentity("duplicate-candidate", declaration.candidateId, "two declarations carry the same candidateId — the ledger cannot tell them apart");
    const declScope = scopeProblem(declaration.scope);
    if (declScope) return declScope;
    if (identityScopeKey(declaration.scope as ReportLocalScope) !== identityScopeKey(input.scope)) {
      return refuseIdentity("scope-mismatch", declaration.candidateId, `declaration scope ${identityScopeKey(declaration.scope as ReportLocalScope)} differs from the ledger scope ${identityScopeKey(input.scope)} — a subject cannot span two scopes`);
    }
    if (!Array.isArray(declaration.localIds) || !Array.isArray(declaration.anchorIds)) {
      return refuseIdentity("declaration-incomplete", declaration.candidateId, "a declaration must carry localIds[] and anchorIds[]");
    }
    byId.set(declaration.candidateId, {
      candidateId: declaration.candidateId,
      scope: declaration.scope as ReportLocalScope,
      declaredKey: typeof declaration.declaredKey === "string" ? declaration.declaredKey : null,
      localIds: uniqueSorted(declaration.localIds.filter(nonEmptyString)),
      anchorIds: uniqueSorted(declaration.anchorIds.filter(nonEmptyString)),
      labels: (Array.isArray(declaration.labels) ? declaration.labels.filter(nonEmptyString) : []).slice(),
    });
  }

  const foldedInto = new Map<string, string>(); // candidateId -> resolved subjectId
  const events: SubjectLineageEvent[] = [];
  const resolved: StableSubject[] = [];
  const decisions = Array.isArray(input.decisions) ? input.decisions : [];

  for (const decision of decisions) {
    if (!isRecord(decision)) return refuseIdentity("decision-incomplete", "decisions[]", "a decision must be an object");
    const label = String((decision as { kind?: unknown }).kind ?? "unknown");
    const evidenceFailure = evidenceProblem(decision.evidence, label);
    if (evidenceFailure) return evidenceFailure;
    const evidence = normalizeEvidence(decision.evidence as ResolutionEvidence);

    if (decision.kind === "merge") {
      const candidates = Array.isArray(decision.candidates) ? decision.candidates.filter(nonEmptyString) : [];
      if (candidates.length < 2) return refuseIdentity("decision-incomplete", "merge", `a merge needs at least two candidates (got ${JSON.stringify(decision.candidates)})`);
      for (const candidateId of candidates) {
        if (!byId.has(candidateId)) return refuseIdentity("unknown-candidate", candidateId, "a merge names a declaration that does not exist");
        if (foldedInto.has(candidateId)) return refuseIdentity("applied-twice", candidateId, "a declaration is already folded into another subject — a second merge would silently re-parent it");
      }
      const subjectId = subjectIdFor(input.scope, candidates, evidence.anchorIds);
      foldedInto.set(candidates[0], subjectId);
      for (const candidateId of candidates) foldedInto.set(candidateId, subjectId);
      const anchors = uniqueSorted(candidates.flatMap((id) => byId.get(id)!.anchorIds).concat(evidence.anchorIds));
      const localIds = uniqueSorted(candidates.flatMap((id) => byId.get(id)!.localIds));
      const event: SubjectLineageEvent = {
        eventId: digest({ kind: "merged", subjectId, from: uniqueSorted(candidates) }, "dh-event:"),
        kind: "merged",
        subjectId,
        from: uniqueSorted(candidates),
        to: [subjectId],
        evidence,
      };
      events.push(event);
      resolved.push({
        subjectId,
        state: "resolved",
        declaredKey: null,
        labels: uniqueSorted(candidates.flatMap((id) => byId.get(id)!.labels)),
        localIds,
        anchorIds: anchors,
        candidates: uniqueSorted(candidates),
        possibleMatches: [],
        lineage: [event],
      });
      continue;
    }

    if (decision.kind === "split") {
      const parts = Array.isArray(decision.parts) ? decision.parts : [];
      if (parts.length < 2) return refuseIdentity("split-without-parts", "split", "a split must produce at least two parts");
      const parentId = String(decision.parent ?? "");
      const parentDeclaration = byId.get(parentId);
      const parentSubject = resolved.find((subject) => subject.subjectId === parentId);
      if (!parentDeclaration && !parentSubject) {
        return refuseIdentity("unknown-subject", parentId, "a split names a declaration or subject that this ledger does not carry");
      }
      const parentAnchors = parentDeclaration ? parentDeclaration.anchorIds : parentSubject!.anchorIds;
      const childIds: string[] = [];
      const children: StableSubject[] = [];
      for (const part of parts) {
        if (!isRecord(part) || !nonEmptyString(part.candidateId)) {
          return refuseIdentity("decision-incomplete", "split.parts", "every split part needs a candidateId");
        }
        const partAnchors = uniqueSorted((Array.isArray(part.anchorIds) ? part.anchorIds : []).filter(nonEmptyString).concat(evidence.anchorIds));
        const unknownAnchor = partAnchors.find((anchor) => !parentAnchors.includes(anchor));
        if (unknownAnchor !== undefined) {
          return refuseIdentity("decision-incomplete", part.candidateId, `split part anchors on ${JSON.stringify(unknownAnchor)}, which the parent does not carry — a split may partition evidence, never invent it`);
        }
      }
      for (const part of parts as SplitPart[]) {
        const childId = subjectIdFor(input.scope, [part.candidateId], uniqueSorted(part.anchorIds.concat(evidence.anchorIds)));
        childIds.push(childId);
        const parentLineage = parentSubject ? parentSubject.lineage : [];
        const event: SubjectLineageEvent = {
          eventId: digest({ kind: "split", parent: parentId, child: childId }, "dh-event:"),
          kind: "split",
          subjectId: childId,
          from: [parentId],
          to: [childId],
          evidence,
        };
        events.push(event);
        children.push({
          subjectId: childId,
          state: "resolved",
          declaredKey: part.candidateId,
          labels: (part.labels ?? []).slice(),
          localIds: parentDeclaration ? parentDeclaration.localIds : [],
          anchorIds: uniqueSorted(part.anchorIds.concat(evidence.anchorIds)),
          candidates: [part.candidateId],
          possibleMatches: [],
          lineage: [...parentLineage, event],
        });
      }
      resolved.push({
        subjectId: parentId,
        state: "resolved",
        declaredKey: parentDeclaration ? parentDeclaration.declaredKey : null,
        labels: parentDeclaration ? parentDeclaration.labels : [],
        localIds: parentDeclaration ? parentDeclaration.localIds : [],
        anchorIds: parentAnchors,
        candidates: parentDeclaration ? [parentId] : [parentId],
        possibleMatches: [],
        lineage: [
          {
            eventId: digest({ kind: "split", parent: parentId, into: childIds }, "dh-event:"),
            kind: "split",
            subjectId: parentId,
            from: [parentId],
            to: uniqueSorted(childIds),
            evidence,
          },
        ],
      });
      resolved.push(...children);
      continue;
    }

    return refuseIdentity("decision-incomplete", label, `unknown decision kind ${JSON.stringify(decision.kind)} — expected "merge" or "split"`);
  }

  // Unresolved declarations: NO stable id, and every anchor-overlapping sibling is NAMED.
  const unresolved: StableSubject[] = [];
  for (const declaration of byId.values()) {
    if (foldedInto.has(declaration.candidateId)) continue;
    const overlaps = [...byId.values()]
      .filter((other) => other.candidateId !== declaration.candidateId && other.anchorIds.some((anchor) => declaration.anchorIds.includes(anchor)))
      .map((other) => other.candidateId)
      .sort();
    unresolved.push({
      subjectId: null,
      state: "unresolved",
      declaredKey: declaration.declaredKey,
      labels: declaration.labels.slice(),
      localIds: declaration.localIds.slice(),
      anchorIds: declaration.anchorIds.slice(),
      candidates: [declaration.candidateId],
      possibleMatches: overlaps,
      lineage: [],
    });
  }

  const subjects = [...resolved, ...unresolved].sort((a, b) => {
    const left = a.subjectId ?? `~${a.candidates.join(",")}`;
    const right = b.subjectId ?? `~${b.candidates.join(",")}`;
    return left < right ? -1 : left > right ? 1 : 0;
  });

  return ok({ schema: DOMAIN_SUBJECT_LEDGER_SCHEMA, scope: { ...input.scope }, subjects, events });
}

/** ⛔ NOT the same contract as `semantic/graph/theme-identity.ts`'s `GraphLineageReplay` (that one
 *  replays the theme-identity journal and carries `identities`/`edges`/`issues`; this one is the
 *  subject-ledger replay). The `Graph` prefix there names the owner. */
export interface LineageReplay {
  ok: boolean;
  evaluated: boolean;
  code: IdentityRefusalCode | null;
  subjectIds: string[];
  reason: string | null;
}

/** Replay a ledger from its OWN declarations + decisions and compare the resulting subject ids
 *  with the stored ones. ⛔ The replay never trusts the stored ids: it re-derives them. */
export function replaySubjectLineage(input: SubjectResolutionInput, storedSubjectIds: readonly string[]): LineageReplay {
  const rebuilt = resolveStableSubjects(input);
  if (isIdentityRefusal(rebuilt)) {
    return { ok: false, evaluated: false, code: rebuilt.code, subjectIds: [], reason: rebuilt.reason };
  }
  const derived = rebuilt.value.subjects.map((subject) => subject.subjectId ?? `unresolved:${subject.candidates.join(",")}`).sort();
  const stored = storedSubjectIds.map(String).sort();
  const same = derived.length === stored.length && derived.every((id, index) => id === stored[index]);
  return {
    ok: same,
    evaluated: true,
    code: same ? null : "lineage-mismatch",
    subjectIds: derived,
    reason: same ? null : `replayed subject ids ${JSON.stringify(derived)} differ from the stored ${JSON.stringify(stored)}`,
  };
}

// ── the reason an existing identity library was not reused (stated, not implied) ────────────

/** Why `semantic/graph/theme-identity.ts` is NOT reused here, recorded as data so a checker (and a
 *  reader) can read the determination instead of inferring it from an empty import list. */
export const IDENTITY_REUSE_DETERMINATION = {
  examined: "packages/quay/src/semantic/graph/theme-identity.ts",
  decision: "not-reused",
  reasons: [
    "it opens the PEC graph store (`themeAnchorProjections` reads `.quay/semantic-graph`), which would make a graph store a precondition of DOMAIN identity",
    "its id is a digest of the ANCHOR SET alone, so equal anchors collapse by construction — the property this task forbids",
  ],
  reusePermitted: "pure-function reuse only; this module implements the two layers itself over DOMAIN data",
} as const;
