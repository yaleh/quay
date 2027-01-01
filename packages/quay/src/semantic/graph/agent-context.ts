// agent-context.ts — PEC-011: the CONTEXT PACK a coding agent receives when it takes over a subject.
//
// ── WHAT AN AGENT ACTUALLY NEEDS (and what prose alone cannot deliver) ────────────────────────
// Taking over a topic needs more than the current task: the subject itself, the nodes/edges already
// known about it, the evidence each claim rests on, the residuals still open, and — the part every
// hand-written briefing omits — what is UNKNOWN. A briefing written as prose is un-falsifiable: a
// missing citation, an unverified assertion and a settled fact all read the same. So the pack is
// STABLE JSON with three properties this module enforces instead of promising:
//
//   1. EVERY CLAIM IS TRACEABLE OR MARKED PROPOSED. A claim with no `evidenceRefs` is `proposed`
//      (the AC's rule); a claim whose refs exist but could not be re-read is `unverified` — a THIRD
//      value, because rendering "I could not re-read the citation" as "there is no evidence" would
//      invent an absence and rendering it as `evidenced` would launder an unchecked claim into a
//      fact (硬规则 3b). `validateAgentContext()` re-derives the basis from the checks, so a caller
//      cannot declare `evidenced` over unreachable refs.
//   2. UNKNOWN IS A LEDGER, NOT A GAP. Missing store, unresolved scope, nodes with no event time,
//      refs with no re-readable carrier, `proposed` claims, residuals whose closure word is not in
//      the vocabulary — each is an item with a reason. A non-`full` coverage REQUIRES a non-empty
//      ledger; "we covered everything" and "we covered part of it" never share an output.
//   3. THE PACK IS READ-ONLY AND REPRODUCIBLE. It writes nothing, calls no task/goal API, injects
//      nothing into an external session, and reads no clock: `generatedAt` is supplied by the caller,
//      every array is id-sorted, and two runs over equal inputs are byte-identical.
//
// ── THE FOUR-VALUED RELATION READING, KEPT ────────────────────────────────────────────────────
// `relations` is not `edges.length`. An absent store has no relation layer (`missing`), an unreadable
// one could not be judged (`unknown`), an unresolved scope was excluded from the question
// (`out-of-coverage`), and only `evaluated` may carry a count — including an explicit 0. That is the
// PEC-002 contract's reading, not a new one: `relations.state` is the contract's closed word list and
// `count` must equal `edges.length` when, and only when, the state is `evaluated`.
//
// ── WHERE THIS FILE LIVES (a dependency-direction fact, not a preference) ─────────────────────
// Beside the store/projection/claim modules it composes, NOT one directory up. It READS
// `graph-store`, `history-query` (theme scope) and `claim-residual`; those files already import
// `../semantic-fingerprint.ts`, so a `semantic/agent-context.ts` would close a `semantic ↔
// semantic/graph` directory SCC — the exact arm-1 failure recorded by
// `packages/quay/test/directory-cycle.test.mjs` (same reasoning as PEC-010's cockpit contract).
//
// ── WHAT THIS MODULE DELIBERATELY DOES NOT DO (PEC-011 Proposal) ─────────────────────────────
// · No session UI and no external product code (that is ClaudeCodeUI's repo — see
//   AGENT_CONTEXT_CONSUMER).
// · No pushing into another agent's conversation: the pack is a value a caller reads.
// · No writes of any kind — not the store, not task files, not residuals.
//
// ── ENTRY ────────────────────────────────────────────────────────────────────────────────────
//   API:      buildAgentContext(input) · validateAgentContext(value) · verifyEvidenceRef(ref, opts)
//             describeAgentContext() · parseAgentContext(json)
//   CLI:      node --experimental-strip-types packages/quay/src/semantic/graph/agent-context.ts \
//               --root <workspaceRoot> [--scope project|theme|task] [--theme <id>] [--task <id>] \
//               --generated-at <ms ISO-8601 Z> [--json]
//   Checker:  node scripts/analysis/pec-011-012-agent-decision.mjs --check --segment pec-011
//   Test:     scripts/test.sh plugin/test/pec-agent-context.test.mjs

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import * as G from "./contract/graph-contract.ts";
import * as S from "./graph-store.ts";
import * as HQ from "./history-query.ts";
import * as C from "./claim-residual.ts";
import { isPlainRecord } from "../../kernel/plain-record.ts";
// The null-returning string-array narrowing is the `semantic/graph/` leaf's ONE implementation (this
// module's private copy was byte-identical to cockpit-contract.ts's; routine `architecture-analysis`
// finding `duplication-asstringarray-in-semantic-graph`). ⛔ Not `kernel/frontmatter.ts`'s namesake —
// that one returns `[]` where this one returns `null`; see the leaf's header.
import { asStringArray } from "./string-array.ts";
import { workspaceScopeFor } from "../semantic-fingerprint.ts";

// ── VERSION ─────────────────────────────────────────────────────────────────────────────────

/** The pack's own version. Its POINTEE versions are read from the modules below, never re-typed:
 *  a consumer that records `context` + `contractVersion` + `storeSchema` can attribute a change to
 *  the right layer. Adding an unknown-ledger aspect / an error code does not bump (closed lists
 *  refuse unknown members loudly); changing what an existing field MEANS does. */
export const AGENT_CONTEXT_SCHEMA_VERSION = "quay-pec-agent-context/v1";

export const AGENT_CONTEXT_VERSION_POINTERS = Object.freeze({
  context: AGENT_CONTEXT_SCHEMA_VERSION,
  contract: G.GRAPH_CONTRACT_VERSION,
  store: S.GRAPH_STORE_SCHEMA_VERSION,
  claimLayer: C.CLAIM_LAYER_VERSION,
});

// ── CLOSED VOCABULARIES ─────────────────────────────────────────────────────────────────────

/** Which subject the pack answers about. `project` is the whole store; `theme`/`task` narrow it. */
export const CONTEXT_SCOPES = ["project", "theme", "task"] as const;
export type ContextScope = (typeof CONTEXT_SCOPES)[number];

/** Whether the pack could point at its subject. `unresolved` is a real answer (the theme/task is
 *  not in the store), distinct from "the subject is empty" and from "we did not look". */
export const CONTEXT_SUBJECT_STATES = ["resolved", "unresolved", "not-evaluated"] as const;
export type ContextSubjectState = (typeof CONTEXT_SUBJECT_STATES)[number];

/**
 * THE AC'S THREE-VALUED CLAIM BASIS (see the file header, point 1).
 *   `evidenced`  — at least one cited ref was RE-READ successfully.
 *   `unverified` — refs exist but none could be re-read in this workspace (the citation is not a
 *                  fact until someone re-reads it, and it is not "no evidence" either).
 *   `proposed`   — no refs at all: a model statement, rendered as a hypothesis.
 */
export const CONTEXT_CLAIM_BASES = ["evidenced", "unverified", "proposed"] as const;
export type ContextClaimBasis = (typeof CONTEXT_CLAIM_BASES)[number];

/** The re-read verdict for one evidence pointer. `not-evaluated` = we could not look (the carrier
 *  family is outside a workspace root, e.g. a session transcript), never a pass and never a fail. */
export const EVIDENCE_REF_STATES = ["reachable", "unreachable", "not-evaluated"] as const;
export type EvidenceRefState = (typeof EVIDENCE_REF_STATES)[number];

/** Theme identity state, as this pack reports it (PEC-004's words). */
export const CONTEXT_THEME_STATES = ["anchored", "proposed", "unresolved"] as const;

/** The unknown-ledger aspects this module can record. Closed: an unlisted aspect cannot be added
 *  without editing this list, and the doc/checker compare against it. */
export const CONTEXT_UNKNOWN_ASPECTS = [
  "store",
  "scope",
  "source:excluded",
  "source:pending",
  "node:event-time",
  "evidence:missing",
  "evidence:unreachable",
  "claim:proposed",
  "residual:state-unknown",
  "theme:anchors",
] as const;
export type ContextUnknownAspect = (typeof CONTEXT_UNKNOWN_ASPECTS)[number];

export const AGENT_CONTEXT_ERROR_CODES = [
  "CONTEXT_GENERATED_AT_REQUIRED",
  "CONTEXT_GENERATED_AT_INVALID",
  "CONTEXT_SCOPE_UNKNOWN",
  "CONTEXT_SCOPE_SUBJECT_MISSING",
  "CONTEXT_NOT_OBJECT",
  "CONTEXT_SCHEMA_UNSUPPORTED",
  "CONTEXT_MISSING_FIELD",
  "CONTEXT_FIELD_WRONG_TYPE",
  "CONTEXT_STATE_UNKNOWN",
  "CONTEXT_BOOLEAN_STATE_NOT_ALLOWED",
  "CONTEXT_CLAIM_BASIS_MISDECLARED",
  "CONTEXT_CLAIM_INCOMPLETE",
  "CONTEXT_EVIDENCE_CHECK_MISSING",
  "CONTEXT_EVIDENCE_STATE_UNKNOWN",
  "CONTEXT_REF_LOCATOR_MISSING",
  "CONTEXT_RELATION_READING_INVALID",
  "CONTEXT_COVERAGE_INCOMPLETE",
  "CONTEXT_UNKNOWN_LEDGER_MISSING",
  "CONTEXT_UNKNOWN_ITEM_INCOMPLETE",
  "CONTEXT_REFERENCE_SUMMARY_INCONSISTENT",
  "CONTEXT_AUTHORITY_NOT_READ_ONLY",
] as const;
export type AgentContextErrorCode = (typeof AGENT_CONTEXT_ERROR_CODES)[number];

// ── THE PACK SHAPE ──────────────────────────────────────────────────────────────────────────

export interface ContextEvidenceCheck {
  kind: G.EvidenceKind;
  /** The ref's own derived locator; the citation a reader can re-open. */
  locator: string;
  excerptHash: string;
  state: EvidenceRefState;
  /** WHY this state — required in every state, including `reachable` (a bare `true` would be an
   *  unfalsifiable reading: 硬规则 4). */
  detail: string;
}

export interface ContextTemporal {
  at: string | null;
  datePrecision: G.DatePrecision;
  timeSource: G.TimeSource;
  reason: string | null;
}

export interface ContextNode {
  id: string;
  kind: G.NodeKind;
  label: string;
  /** Only the allow-listed, human-useful attrs (never the whole `attrs` blob: a pack that mirrors
   *  the store is a second store). Carrier values are strings or string arrays. */
  attributes: Record<string, string | string[]>;
  evidenceRefs: G.GraphEvidenceRef[];
  temporal: ContextTemporal;
}

/**
 * An edge as the pack shows it. The graph-facing fields are `Pick`ed off the contract's own
 * `GraphRelation` instead of being re-typed here: a second copy of `evidenceRefs`/`evidenceType`
 * is exactly the drift PEC-002's no-redeclaration rule (and its `findFieldRedefinitions` arm)
 * refuses, and a `Pick` cannot drift because the contract remains the only definition.
 */
export type ContextEdge = Pick<
  G.GraphRelation,
  "id" | "kind" | "from" | "to" | "evidenceType" | "evidenceRefs"
>;

/** A claim as the pack shows it: the store node's `id`/`evidenceRefs` come from the contract's
 *  `GraphNode` by `Pick` (same reason as `ContextEdge`); everything else is pack-specific. */
export interface ContextClaim extends Pick<G.GraphNode, "id" | "evidenceRefs"> {
  text: string;
  /** The strongest EVIDENCE_TYPE declared by the claim's incident claim-graph edges; `proposed`
   *  when there are none. A declaration, not a judgement — `basis` is the judgement. */
  evidenceType: G.EvidenceType;
  basis: ContextClaimBasis;
  /** Ids of the claim-graph edges whose evidence this claim inherits (readability, not truth). */
  supportingEdgeIds: string[];
  /** Human-readable reason for the basis, always present. */
  note: string;
}

export interface ContextResidual {
  id: string;
  description: string;
  /** The residual's own closure word; `unknown` when its `attrs.status` is not in the vocabulary. */
  state: C.ResidualState | "unknown";
  closure: "open" | "closed" | "unknown";
  evidenceRefs: G.GraphEvidenceRef[];
}

export interface ContextTheme {
  themeId: string;
  nodeId: string;
  title: string | null;
  taskIds: string[];
  state: (typeof CONTEXT_THEME_STATES)[number];
  sectionKeys: string[];
  evidenceRefs: G.GraphEvidenceRef[];
}

export interface ContextUnknownItem {
  aspect: ContextUnknownAspect;
  item: string;
  reason: string;
}

/**
 * The relation reading, KEPT FOUR-VALUED. `count` is only a measurement when `state` is `evaluated`
 * (PEC-002's rule); the other three states carry `count: null` because a number there would be
 * indistinguishable from an explicit zero.
 */
export interface ContextRelationReading {
  state: G.RelationState;
  count: number | null;
  reason: string | null;
}

export interface ContextCoverage {
  state: G.CoverageState;
  scope: string;
  includedSources: string[];
  excludedSources: string[];
  counts: {
    nodes: number;
    edges: number;
    claims: number;
    residuals: number;
    themes: number;
    evidenceRefs: number;
    reachableRefs: number;
  };
  note: string | null;
}

export interface ContextSubject {
  kind: ContextScope;
  id: string;
  title: string | null;
  state: ContextSubjectState;
  reason: string | null;
}

export interface AgentContextPack {
  schema: typeof AGENT_CONTEXT_SCHEMA_VERSION;
  /** Verbatim caller-supplied instant (ms ISO-8601 UTC). This module never reads a clock. */
  generatedAt: string;
  generator: { name: "quay-agent-context"; versions: typeof AGENT_CONTEXT_VERSION_POINTERS };
  scope: { kind: ContextScope; query: Record<string, string | null> };
  subject: ContextSubject;
  themes: ContextTheme[];
  nodes: ContextNode[];
  edges: ContextEdge[];
  claims: ContextClaim[];
  residuals: ContextResidual[];
  evidence: ContextEvidenceCheck[];
  relations: ContextRelationReading;
  coverage: ContextCoverage;
  unknown: ContextUnknownItem[];
  /** True when the ledger hit its cap (mirrors the projection's unknown cap: a truncated ledger is
   *  a recorded fact, not a silent one). */
  unknownTruncated: boolean;
  referenceSummary: { total: number; reachable: number; unreachable: number; notEvaluated: number };
  authority: {
    writes: string[];
    mutatesTasks: false;
    mutatesResiduals: false;
    injectsIntoExternalSessions: false;
    runsExternalServices: false;
  };
}

// ── NODE ATTRIBUTES THE PACK MAY CARRY (one allow-list, no mirroring) ───────────────────────

const CONTEXT_NODE_ATTRIBUTES = [
  "title",
  "status",
  "sha",
  "commit",
  "branch",
  "subject",
  "section",
  "key",
  "text",
  "description",
  "verdict",
  "category",
  "owner",
  "labels",
  "taskIds",
  "reportRunId",
  "sessionId",
] as const;

const MAX_UNKNOWN_ITEMS = 200;

const MS_ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export class AgentContextError extends Error {
  code: AgentContextErrorCode;
  constructor(code: AgentContextErrorCode, message: string) {
    super(message);
    this.name = "AgentContextError";
    this.code = code;
  }
}

// ── SMALL HELPERS ───────────────────────────────────────────────────────────────────────────

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right));
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function sortById<T extends { id: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((left, right) => left.id.localeCompare(right.id));
}

// ── EVIDENCE RE-READ (the only part of this module that touches carriers) ────────────────────

export interface VerifyEvidenceOptions {
  /** Workspace whose carriers the refs point into. Defaults to the store root at the call site. */
  root: string;
}

function readTaskLines(root: string, taskId: string): { text: string } | null {
  const file = path.join(root, "tasks", `${taskId}.md`);
  try {
    return { text: fs.readFileSync(file, "utf8") };
  } catch {
    return null;
  }
}

/**
 * Re-read ONE evidence pointer and report what happened. This is deliberately the strictest thing
 * in the module: a `reachable` verdict means the cited text was READ BACK and (for a task section)
 * its excerpt hash still matches. Everything else — a carrier family that a workspace root cannot
 * address, a missing .git, a report that is not here — is `not-evaluated` with the reason named,
 * because "we could not look" must never share an output with "it is not there" (硬规则 3b).
 */
export function verifyEvidenceRef(ref: G.GraphEvidenceRef, options: VerifyEvidenceOptions): ContextEvidenceCheck {
  const root = options.root;
  const base = {
    kind: (isPlainRecord(ref) && typeof ref.kind === "string" ? ref.kind : "file") as G.EvidenceKind,
    locator: isPlainRecord(ref) && nonEmpty(ref.locator) ? ref.locator : "",
    excerptHash: isPlainRecord(ref) && nonEmpty(ref.excerptHash) ? ref.excerptHash : "",
  };
  const verdict = (state: EvidenceRefState, detail: string): ContextEvidenceCheck => ({ ...base, state, detail });

  if (!G.EVIDENCE_KINDS.includes(base.kind)) return verdict("unreachable", `unknown evidence kind ${JSON.stringify(base.kind)}`);
  if (base.locator === "") return verdict("unreachable", "the ref carries no locator — it points nowhere");
  if (base.excerptHash === "") return verdict("unreachable", "the ref carries no excerptHash — it is an assertion about evidence, not evidence");

  switch (base.kind) {
    case "task-section": {
      if (!nonEmpty(ref.taskId) || !nonEmpty(ref.section)) return verdict("unreachable", "a task-section ref must name taskId and section");
      const carrier = readTaskLines(root, ref.taskId);
      if (carrier === null) {
        return verdict("not-evaluated", `tasks/${ref.taskId}.md is not in this workspace root (${root}) — the citation was not re-read`);
      }
      const parsed = S.parseTaskFileText(carrier.text);
      const span = S.sectionSpan(parsed.body, ref.section);
      const lines = carrier.text.split(/\r?\n/);
      // Several legitimate excerpt forms exist in this repo and all are re-derived, not assumed:
      //   · cited-line-span — the ref names startLine/endLine and hashes those lines (PEC-006's
      //                       claim layer cites one AC line; the plantuml-js report cites a named
      //                       section-key span that is NOT a markdown heading);
      //   · section-body    — `sliceFromTaskFile` hashes the section BODY (heading excluded);
      //   · section-inclusive — the hash covers the heading line too.
      // A verifier that only knew one form would report the others as drift, and one that required
      // a markdown heading first would declare a perfectly re-readable line-span citation dead.
      const candidates: Array<{ form: string; text: string }> = [];
      const hasSpan = typeof ref.startLine === "number" && typeof ref.endLine === "number" && ref.startLine >= 1 && ref.endLine >= ref.startLine;
      if (hasSpan) {
        candidates.push({ form: "cited-line-span", text: lines.slice(ref.startLine - 1, ref.endLine).join("\n") });
        if (ref.startLine !== ref.endLine) candidates.push({ form: "cited-body", text: lines.slice(ref.startLine, ref.endLine).join("\n") });
      }
      if (span !== null) {
        // `span` is body-relative; `sliceFromTaskFile` adds `bodyStartLine` to get file lines.
        candidates.push({ form: "section-body", text: span.body });
      }
      const matched = candidates.find((candidate) => S.fingerprintOfText(candidate.text) === ref.excerptHash);
      if (matched !== undefined) {
        return verdict("reachable", `re-read tasks/${ref.taskId}.md "${ref.section}" (${matched.form}); excerpt hash matches`);
      }
      if (!hasSpan && span === null) {
        return verdict("unreachable", `task ${ref.taskId} has no "## ${ref.section}" heading and the ref declares no line span — nothing to re-read`);
      }
      const where = span === null ? "no such heading; the declared line span hashes differently" : "the cited text hashes differently";
      const actual = span === null ? S.fingerprintOfText(hasSpan ? lines.slice(ref.startLine - 1, ref.endLine).join("\n") : "") : S.fingerprintOfText(span.body);
      return verdict("unreachable", `the cited ${ref.taskId}#${ref.section} no longer matches: ${where} (re-read hashes to ${actual}, the ref recorded ${ref.excerptHash})`);
    }
    case "git-commit": {
      const commit = nonEmpty(ref.commit) ? ref.commit : "";
      if (!/^[0-9a-f]{4,64}$/i.test(commit)) return verdict("unreachable", `git-commit ref carries no usable commit id (${JSON.stringify(commit)})`);
      if (!fs.existsSync(path.join(root, ".git"))) return verdict("not-evaluated", `no .git in ${root} — the commit was not looked for`);
      const probe = spawnSync("git", ["-C", root, "cat-file", "-e", `${commit}^{commit}`], { encoding: "utf8" });
      if (probe.status === 0) return verdict("reachable", `git cat-file resolved ${commit}^{commit}`);
      return verdict("unreachable", `git cat-file -e ${commit}^{commit} exited ${probe.status}`);
    }
    case "file": {
      if (!nonEmpty(ref.path)) return verdict("unreachable", "a file ref must name path");
      if (path.isAbsolute(ref.path)) return verdict("unreachable", `file ref ${ref.path} is absolute — a citation must be workspace-relative`);
      let text: string;
      try {
        text = fs.readFileSync(path.join(root, ref.path), "utf8");
      } catch {
        return verdict("unreachable", `file ${ref.path} does not exist under the workspace root`);
      }
      // A file ref points at a WHOLE carrier, so its excerpt hash is the hash of that file's text
      // (`sliceFromTaskClaimLayer` writes it that way). A hash that no longer matches means the
      // pointed-at file changed under the citation — drift, not reachability.
      const hash = S.fingerprintOfText(text);
      return hash === ref.excerptHash
        ? verdict("reachable", `re-read file ${ref.path}; excerpt hash matches`)
        : verdict("unreachable", `file ${ref.path} changed: it hashes to ${hash}, the ref recorded ${ref.excerptHash}`);
    }
    case "report-section": {
      if (!nonEmpty(ref.reportRunId) || !nonEmpty(ref.section)) return verdict("unreachable", "a report-section ref must name reportRunId and section");
      const file = path.join(root, ".quay", "task-history-reports", ref.reportRunId, "report.json");
      let raw: string;
      try {
        raw = fs.readFileSync(file, "utf8");
      } catch {
        return verdict("not-evaluated", `report ${ref.reportRunId} is not in this workspace root — the section was not re-read`);
      }
      let report: unknown;
      try {
        report = JSON.parse(raw);
      } catch {
        return verdict("unreachable", `report ${ref.reportRunId} is not parseable JSON`);
      }
      if (!isPlainRecord(report)) return verdict("unreachable", `report ${ref.reportRunId} is not a JSON object`);
      return Object.prototype.hasOwnProperty.call(report, ref.section)
        ? verdict("reachable", `report ${ref.reportRunId} carries a "${ref.section}" key`)
        : verdict("unreachable", `report ${ref.reportRunId} has no "${ref.section}" key`);
    }
    case "session-message":
      return verdict(
        "not-evaluated",
        "session transcripts live outside a workspace root (~/.claude/projects/<hash>/…) — re-read them through meta-cc, not from this pack",
      );
    case "gate-event": {
      if (!nonEmpty(ref.eventId)) return verdict("unreachable", "a gate-event ref must name eventId");
      const file = path.join(root, ".quay", "gate-events.jsonl");
      let text: string;
      try {
        text = fs.readFileSync(file, "utf8");
      } catch {
        return verdict("not-evaluated", ".quay/gate-events.jsonl is not in this workspace root — the event was not re-read");
      }
      const wantedTask = nonEmpty(ref.taskId) ? ref.taskId : null;
      for (const line of text.split(/\r?\n/)) {
        if (line.trim() === "") continue;
        let event: unknown;
        try {
          event = JSON.parse(line);
        } catch {
          continue;
        }
        if (!isPlainRecord(event) || event.id !== ref.eventId) continue;
        if (wantedTask !== null && typeof event.item_id === "string" && event.item_id !== wantedTask) continue;
        return verdict("reachable", `gate event ${ref.eventId} is recorded in .quay/gate-events.jsonl`);
      }
      return verdict("unreachable", `gate event ${ref.eventId} is not recorded in .quay/gate-events.jsonl`);
    }
    default:
      return verdict("unreachable", `evidence kind ${base.kind} has no re-read rule`);
  }
}

// ── BUILDER ─────────────────────────────────────────────────────────────────────────────────

export interface BuildAgentContextInput {
  /** Workspace whose semantic graph store is read. */
  root: string;
  /** Where evidence pointers are re-read. Defaults to `root`; a shared store can be read from one
   *  checkout while the citations point into another (the live-sample arm does exactly that). */
  evidenceRoot?: string;
  scope?: { kind?: ContextScope; themeId?: string; taskId?: string };
  /** Verbatim; required. This module never reads a clock (two runs over equal inputs are equal). */
  generatedAt: string;
}

function normalizeScope(input: BuildAgentContextInput): { kind: ContextScope; themeId: string | null; taskId: string | null } {
  const raw = input.scope ?? {};
  const kind = raw.kind ?? (nonEmpty(raw.themeId) ? "theme" : nonEmpty(raw.taskId) ? "task" : "project");
  if (!(CONTEXT_SCOPES as readonly string[]).includes(kind)) {
    throw new AgentContextError("CONTEXT_SCOPE_UNKNOWN", `unknown context scope ${JSON.stringify(kind)}; expected one of ${CONTEXT_SCOPES.join("/")}`);
  }
  const themeId = nonEmpty(raw.themeId) ? raw.themeId : null;
  const taskId = nonEmpty(raw.taskId) ? raw.taskId : null;
  if (kind === "theme" && themeId === null) throw new AgentContextError("CONTEXT_SCOPE_SUBJECT_MISSING", "scope theme requires themeId");
  if (kind === "task" && taskId === null) throw new AgentContextError("CONTEXT_SCOPE_SUBJECT_MISSING", "scope task requires taskId");
  return { kind, themeId, taskId };
}

function attributesOf(node: G.GraphNode): Record<string, string | string[]> {
  const attrs = isPlainRecord(node.attrs) ? node.attrs : {};
  const picked: Record<string, string | string[]> = {};
  for (const key of CONTEXT_NODE_ATTRIBUTES) {
    const value = attrs[key];
    if (typeof value === "string" && value !== "") picked[key] = value;
    else if (Array.isArray(value)) {
      const strings = asStringArray(value);
      if (strings !== null) picked[key] = strings;
    }
  }
  return picked;
}

function temporalOf(node: G.GraphNode): ContextTemporal {
  const temporal = node.temporal ?? null;
  if (temporal === null) return { at: null, datePrecision: "unknown", timeSource: "unknown", reason: "the node carries no temporal block" };
  return { at: temporal.at ?? null, datePrecision: temporal.datePrecision, timeSource: temporal.timeSource, reason: temporal.reason ?? null };
}

/** strongest-first order; `mechanical` wins because a re-derivable fact does not become an inference
 *  by sitting next to one. */
const EVIDENCE_TYPE_STRENGTH: Readonly<Record<G.EvidenceType, number>> = { mechanical: 3, model: 2, proposed: 1 };

function strongestEvidenceType(types: readonly G.EvidenceType[]): G.EvidenceType {
  let best: G.EvidenceType = "proposed";
  for (const type of types) if (EVIDENCE_TYPE_STRENGTH[type] > EVIDENCE_TYPE_STRENGTH[best]) best = type;
  return best;
}

/** The closed reason for a claim basis — one derivation, used by the builder AND the validator, so a
 *  pack cannot carry a basis the refs do not support. */
export function deriveClaimBasis(refs: readonly G.GraphEvidenceRef[], checks: readonly ContextEvidenceCheck[]): ContextClaimBasis {
  if (refs.length === 0) return "proposed";
  const reachable = reachableLocators(checks);
  return refs.some((ref) => reachable.has(ref.locator)) ? "evidenced" : "unverified";
}

function reachableLocators(checks: readonly ContextEvidenceCheck[]): Set<string> {
  return new Set(checks.filter((check) => check.state === "reachable").map((check) => check.locator));
}

/**
 * Build the pack. Pure with respect to the workspace: it reads the store and the cited carriers,
 * and writes nothing at all. When the store is absent/unreadable the pack is still VALID and says so
 * through `coverage` + `relations` + `unknown` — a missing store is not an empty graph.
 */
export function buildAgentContext(input: BuildAgentContextInput): AgentContextPack {
  if (!nonEmpty(input?.generatedAt)) throw new AgentContextError("CONTEXT_GENERATED_AT_REQUIRED", "generatedAt is required (this module never reads a clock)");
  if (!MS_ISO_UTC.test(input.generatedAt)) {
    throw new AgentContextError("CONTEXT_GENERATED_AT_INVALID", `generatedAt must be a millisecond ISO-8601 UTC literal, got ${JSON.stringify(input.generatedAt)}`);
  }
  const root = path.resolve(input.root);
  const evidenceRoot = path.resolve(input.evidenceRoot ?? input.root);
  const scope = normalizeScope(input);

  const reading = S.readGraphStore(root);
  const unknown: ContextUnknownItem[] = [];
  const pushUnknown = (aspect: ContextUnknownAspect, item: string, reason: string): void => {
    unknown.push({ aspect, item, reason });
  };

  let scopeLabel: string;
  if (scope.kind === "project") {
    let workspace = `unrealpath:${root}`;
    try {
      workspace = workspaceScopeFor(root);
    } catch {
      /* a missing directory is still a real (unscopeable) project root */
    }
    scopeLabel = workspace;
  } else if (scope.kind === "theme") {
    scopeLabel = `theme:${scope.themeId}`;
  } else {
    scopeLabel = `task:${scope.taskId}`;
  }

  // ── the store could not be read: a VALID pack that says exactly that ──
  if (reading.state !== "ok" || reading.store === null) {
    const coverageState: G.CoverageState = reading.state === "absent" ? "none" : "unknown";
    pushUnknown("store", reading.state, reading.reason ?? `the store read answered ${reading.state}`);
    const relations: ContextRelationReading =
      reading.state === "absent"
        ? { state: "missing", count: null, reason: "no semantic graph store in this workspace root — there is no relation layer to read" }
        : { state: "unknown", count: null, reason: `the store could not be read (${reading.state}); relations were not judged` };
    return {
      schema: AGENT_CONTEXT_SCHEMA_VERSION,
      generatedAt: input.generatedAt,
      generator: { name: "quay-agent-context", versions: AGENT_CONTEXT_VERSION_POINTERS },
      scope: { kind: scope.kind, query: { themeId: scope.themeId, taskId: scope.taskId } },
      subject: { kind: scope.kind, id: scopeLabel, title: null, state: "not-evaluated", reason: reading.reason ?? `store ${reading.state}` },
      themes: [],
      nodes: [],
      edges: [],
      claims: [],
      residuals: [],
      evidence: [],
      relations,
      coverage: {
        state: coverageState,
        scope: scopeLabel,
        includedSources: [],
        excludedSources: [],
        counts: { nodes: 0, edges: 0, claims: 0, residuals: 0, themes: 0, evidenceRefs: 0, reachableRefs: 0 },
        note: `the pack carries no reading: ${reading.reason ?? reading.state}`,
      },
      unknown: unknown.slice(0, MAX_UNKNOWN_ITEMS),
      unknownTruncated: unknown.length > MAX_UNKNOWN_ITEMS,
      referenceSummary: { total: 0, reachable: 0, unreachable: 0, notEvaluated: 0 },
      authority: { writes: [], mutatesTasks: false, mutatesResiduals: false, injectsIntoExternalSessions: false, runsExternalServices: false },
    };
  }

  const store = reading.store;
  const allNodeIds = Object.keys(store.nodes).sort();
  const allRelationIds = Object.keys(store.relations).sort();

  // ── scope → the node/relation sets. Never widened, never invented. ──
  let subjectState: ContextSubjectState = "resolved";
  let subjectReason: string | null = null;
  let subjectTitle: string | null = null;
  let nodeIds: string[];
  let relationIds: string[];
  let scopeResolved = true;

  if (scope.kind === "project") {
    nodeIds = allNodeIds;
    relationIds = allRelationIds;
  } else if (scope.kind === "theme") {
    const themeId = scope.themeId as string;
    const themeNode = store.nodes[`theme:${themeId}`];
    subjectTitle = themeNode?.label ?? null;
    const scoped = HQ.themeScope(store, themeId);
    if (scoped === null) {
      scopeResolved = false;
      subjectState = "unresolved";
      subjectReason = `theme:${themeId} is not in the store — nothing was derived for it (an absent subject is not an empty one)`;
      nodeIds = [];
      relationIds = [];
      pushUnknown("scope", `theme:${themeId}`, subjectReason);
    } else {
      nodeIds = scoped.nodeIds;
      relationIds = scoped.relationIds;
    }
  } else {
    const taskId = scope.taskId as string;
    const taskNode = store.nodes[`task:${taskId}`];
    if (taskNode === undefined) {
      scopeResolved = false;
      subjectState = "unresolved";
      subjectReason = `task:${taskId} is not in the store — the pack reports that, rather than a plausible-looking empty topic`;
      nodeIds = [];
      relationIds = [];
      pushUnknown("scope", `task:${taskId}`, subjectReason);
    } else {
      subjectTitle = taskNode.label ?? null;
      // The task's own node PLUS the claims this task file asserted (`claim:<taskId>#acN`, the ids
      // PEC-006's claim-layer adapter mints), then one hop along every touching relation so the
      // claims' goals and evidence endpoints travel with them. Claims are seeded by ID because a
      // task file's claims hang off the GOAL, not off the task node — a pure one-hop walk from
      // `task:<id>` would hand an agent the task and none of its acceptance claims.
      const seed = new Set<string>([`task:${taskId}`]);
      for (const id of allNodeIds) if (id.startsWith(`claim:${taskId}#`)) seed.add(id);
      const relationIdsTouched = new Set<string>();
      for (const id of allRelationIds) {
        const relation = store.relations[id];
        if (seed.has(relation.from) || seed.has(relation.to)) relationIdsTouched.add(id);
      }
      for (const id of relationIdsTouched) {
        seed.add(store.relations[id].from);
        seed.add(store.relations[id].to);
      }
      nodeIds = [...seed].sort();
      relationIds = [...relationIdsTouched].sort();
    }
  }

  const inScopeNodes = nodeIds.map((id) => store.nodes[id]).filter((node): node is G.GraphNode => node !== undefined);
  const inScopeEdges = relationIds.map((id) => store.relations[id]).filter((relation): relation is G.GraphRelation => relation !== undefined);
  const nodeIdSet = new Set(nodeIds);
  const relationIdSet = new Set(relationIds);

  // ── themes (the store's own membership authority, PEC-004's projection) ──
  const themeProjections = S.themeAnchorProjections(store);
  const themes: ContextTheme[] = [];
  for (const projection of themeProjections) {
    const inScope =
      scope.kind === "project"
        ? true
        : scope.kind === "theme"
          ? projection.themeNodeId === `theme:${scope.themeId}`
          : nodeIdSet.has(projection.themeNodeId) ||
            projection.taskIds.includes(scope.taskId as string) ||
            inScopeNodes.some((node) => node.kind === "task" && projection.taskIds.includes(node.id.slice("task:".length)));
    if (!inScope) continue;
    const state: (typeof CONTEXT_THEME_STATES)[number] = projection.taskIds.length > 0 || projection.sectionKeys.length > 0 ? "anchored" : "unresolved";
    themes.push({
      themeId: projection.themeId,
      nodeId: projection.themeNodeId,
      title: projection.title,
      taskIds: projection.taskIds,
      state,
      sectionKeys: projection.sectionKeys,
      evidenceRefs: projection.evidenceRefs,
    });
    for (const item of projection.unknown) pushUnknown("theme:anchors", item.aspect, item.reason);
  }
  themes.sort((left, right) => left.nodeId.localeCompare(right.nodeId));

  // ── claims: the pack's traceability unit ──
  const claimNodes = inScopeNodes.filter((node) => node.kind === "claim");
  const claimEdges = inScopeEdges.filter(
    (edge) => (C.CLAIM_EDGE_KINDS as readonly string[]).includes(edge.kind) && (claimNodes.some((node) => node.id === edge.from) || claimNodes.some((node) => node.id === edge.to)),
  );
  // An evidence NODE contributes its own carrier refs to the claims it is attached to.
  const evidenceNodeRefsByEdge = new Map<string, G.GraphEvidenceRef[]>();
  for (const edge of claimEdges) {
    const other = claimNodes.some((node) => node.id === edge.from) ? edge.to : edge.from;
    const otherNode = store.nodes[other];
    if (otherNode !== undefined && otherNode.kind === "evidence") {
      evidenceNodeRefsByEdge.set(edge.id, Array.isArray(otherNode.evidenceRefs) ? otherNode.evidenceRefs : []);
    }
  }

  const rawClaims = claimNodes.map((node) => {
    const incident = claimEdges.filter((edge) => edge.from === node.id || edge.to === node.id).sort((left, right) => left.id.localeCompare(right.id));
    const refs: G.GraphEvidenceRef[] = [];
    const seen = new Set<string>();
    const addRefs = (list: readonly G.GraphEvidenceRef[]): void => {
      for (const ref of list) {
        if (ref.kind === "file" && !nonEmpty(ref.locator)) continue;
        const key = ref.locator;
        if (seen.has(key)) continue;
        seen.add(key);
        refs.push(ref);
      }
    };
    addRefs(Array.isArray(node.evidenceRefs) ? node.evidenceRefs : []);
    for (const edge of incident) {
      addRefs(Array.isArray(edge.evidenceRefs) ? edge.evidenceRefs : []);
      addRefs(evidenceNodeRefsByEdge.get(edge.id) ?? []);
    }
    const attrs = isPlainRecord(node.attrs) ? node.attrs : {};
    const text = nonEmpty(attrs.text) ? attrs.text : node.label;
    return {
      id: node.id,
      text,
      evidenceType: strongestEvidenceType(incident.map((edge) => edge.evidenceType)),
      evidenceRefs: refs,
      supportingEdgeIds: incident.map((edge) => edge.id),
    };
  });

  // ── residuals ──
  const residualReadings = C.residualReadings(store).filter((residual) => scope.kind === "project" || nodeIdSet.has(residual.residualId));

  // ── evidence checks: every ref the pack shows, deduped by locator, sorted ──
  const allRefs: G.GraphEvidenceRef[] = [];
  for (const node of inScopeNodes) allRefs.push(...(Array.isArray(node.evidenceRefs) ? node.evidenceRefs : []));
  for (const edge of inScopeEdges) allRefs.push(...(Array.isArray(edge.evidenceRefs) ? edge.evidenceRefs : []));
  for (const claim of rawClaims) allRefs.push(...claim.evidenceRefs);
  for (const residual of residualReadings) allRefs.push(...(Array.isArray(residual.evidenceRefs) ? residual.evidenceRefs : []));

  const checksByLocator = new Map<string, ContextEvidenceCheck>();
  for (const ref of allRefs) {
    const check = verifyEvidenceRef(ref, { root: evidenceRoot });
    const key = check.locator === "" ? `${check.kind}:<no-locator>:${check.excerptHash}` : check.locator;
    if (!checksByLocator.has(key)) checksByLocator.set(key, check);
  }
  const evidence = [...checksByLocator.values()].sort((left, right) => left.locator.localeCompare(right.locator));
  const reachable = reachableLocators(evidence);

  // ── claims, judged against the checks (the AC's line) ──
  const claims: ContextClaim[] = rawClaims
    .map((claim) => {
      const basis = deriveClaimBasis(claim.evidenceRefs, evidence);
      let note: string;
      if (basis === "proposed") {
        note = "no evidence refs: a model statement with no carrier — rendered as a hypothesis, never as a fact";
      } else if (basis === "evidenced") {
        const hit = claim.evidenceRefs.filter((ref) => reachable.has(ref.locator)).length;
        note = `${hit} of ${claim.evidenceRefs.length} cited ref(s) re-read successfully`;
      } else {
        note = `${claim.evidenceRefs.length} cited ref(s), none re-readable in this workspace — the citation is recorded but unverified, which is not the same as absent`;
      }
      return {
        id: claim.id,
        text: claim.text,
        evidenceType: claim.evidenceType,
        basis,
        evidenceRefs: claim.evidenceRefs,
        supportingEdgeIds: claim.supportingEdgeIds,
        note,
      };
    })
    .sort((left, right) => left.id.localeCompare(right.id));

  // ── unknown ledger ──
  for (const node of inScopeNodes) {
    if (node.temporal === undefined || node.temporal === null || node.temporal.datePrecision === "unknown") {
      pushUnknown("node:event-time", node.id, node.temporal?.reason ?? "the node records no event instant (an unknown date is not the epoch)");
    }
  }
  for (const node of inScopeNodes) {
    if (Array.isArray(node.evidenceRefs) && node.evidenceRefs.length === 0 && (node.kind === "claim" || node.kind === "evidence" || node.kind === "goal")) {
      pushUnknown("evidence:missing", node.id, `a ${node.kind} node with no evidence ref — it cannot be traced back to a carrier on its own`);
    }
  }
  for (const edge of inScopeEdges) {
    if (!Array.isArray(edge.evidenceRefs) || edge.evidenceRefs.length === 0) {
      pushUnknown("evidence:missing", edge.id, "a relation with no evidence ref — an assertion with nothing behind it");
    }
  }
  for (const check of evidence) {
    if (check.state === "reachable") continue;
    pushUnknown("evidence:unreachable", check.locator, `state=${check.state}: ${check.detail}`);
  }
  for (const claim of claims) {
    if (claim.basis === "proposed") pushUnknown("claim:proposed", claim.id, claim.note);
  }
  for (const residual of residualReadings) {
    if (residual.state !== "unknown") continue;
    const node = store.nodes[residual.residualId];
    const raw = isPlainRecord(node?.attrs) ? node.attrs.status : undefined;
    pushUnknown("residual:state-unknown", residual.residualId, `attrs.status ${JSON.stringify(raw)} is not one of ${C.RESIDUAL_STATES.join("/")} — the residual is neither open nor closed`);
  }

  // ── sources: ownership from the store's own watermarks, never guessed ──
  const includedSources: string[] = [];
  const excludedSources: string[] = [];
  const pendingSources: string[] = [];
  const pending = new Set<string>(store.dirty.map((key) => key.sourceKey));
  for (const watermark of Object.values(store.watermarks)) {
    if (watermark.lastOutcome === "failed") pending.add(watermark.sourceKey);
    const ownsInScope =
      watermark.nodeIds.some((id) => nodeIdSet.has(id)) || watermark.relationIds.some((id) => relationIdSet.has(id));
    const ownsAnything = watermark.nodeIds.length > 0 || watermark.relationIds.length > 0;
    if (ownsInScope) includedSources.push(watermark.sourceKey);
    else if (ownsAnything) excludedSources.push(watermark.sourceKey);
    if (ownsInScope && pending.has(watermark.sourceKey)) pendingSources.push(watermark.sourceKey);
  }
  for (const sourceKey of excludedSources) {
    pushUnknown("source:excluded", sourceKey, "this source owns rows outside the requested scope — the pack is a slice, not the whole store");
  }
  for (const sourceKey of pendingSources) {
    pushUnknown("source:pending", sourceKey, "the source is dirty or its last ingest failed: its rows in this pack may be stale");
  }

  // ── the relation reading (four-valued; count only when evaluated) ──
  let relations: ContextRelationReading;
  if (!scopeResolved) {
    relations = { state: "out-of-coverage", count: null, reason: `the requested ${scope.kind} is not in the store, so relations were not judged` };
  } else if (allRelationIds.length === 0) {
    relations = { state: "evaluated", count: 0, reason: null };
  } else {
    relations = { state: "evaluated", count: inScopeEdges.length, reason: null };
  }

  // ── coverage ──
  const unreachableCount = evidence.filter((check) => check.state !== "reachable").length;
  const excludedRowCount = allNodeIds.length - nodeIds.length + (allRelationIds.length - relationIds.length);
  let coverageState: G.CoverageState;
  if (!scopeResolved) coverageState = "none";
  else if (unreachableCount > 0 || pendingSources.length > 0 || (scope.kind !== "project" && excludedRowCount > 0)) coverageState = "partial";
  else coverageState = "full";
  const coverageNoteParts: string[] = [];
  if (scope.kind !== "project") coverageNoteParts.push(`${excludedRowCount} row(s) outside the ${scope.kind} scope`);
  if (unreachableCount > 0) coverageNoteParts.push(`${unreachableCount} cited ref(s) could not be re-read as reachable`);
  if (pendingSources.length > 0) coverageNoteParts.push(`${pendingSources.length} contributing source(s) are pending`);
  if (!scopeResolved) coverageNoteParts.unshift("the subject is not in the store");
  const coverage: ContextCoverage = {
    state: coverageState,
    scope: scopeLabel,
    includedSources: sortedUnique(includedSources),
    excludedSources: sortedUnique(excludedSources),
    counts: {
      nodes: inScopeNodes.length,
      edges: inScopeEdges.length,
      claims: claims.length,
      residuals: residualReadings.length,
      themes: themes.length,
      evidenceRefs: evidence.length,
      reachableRefs: evidence.length - unreachableCount,
    },
    note: coverageNoteParts.length === 0 ? null : coverageNoteParts.join("; "),
  };

  // A non-`full` coverage MUST be explained in the ledger (the validator enforces this too).
  if (coverage.state !== "full" && unknown.length === 0) {
    pushUnknown("source:excluded", scopeLabel, `coverage is ${coverage.state} but nothing in the ledger explains it`);
  }

  unknown.sort((left, right) => left.aspect.localeCompare(right.aspect) || left.item.localeCompare(right.item) || left.reason.localeCompare(right.reason));

  const pack: AgentContextPack = {
    schema: AGENT_CONTEXT_SCHEMA_VERSION,
    generatedAt: input.generatedAt,
    generator: { name: "quay-agent-context", versions: AGENT_CONTEXT_VERSION_POINTERS },
    scope: { kind: scope.kind, query: { themeId: scope.themeId, taskId: scope.taskId } },
    subject: { kind: scope.kind, id: scopeLabel, title: subjectTitle, state: subjectState, reason: subjectReason },
    themes,
    nodes: sortById(
      inScopeNodes.map((node) => ({
        id: node.id,
        kind: node.kind,
        label: node.label,
        attributes: attributesOf(node),
        evidenceRefs: Array.isArray(node.evidenceRefs) ? node.evidenceRefs : [],
        temporal: temporalOf(node),
      })),
    ),
    edges: sortById(
      inScopeEdges.map((edge) => ({
        id: edge.id,
        kind: edge.kind,
        from: edge.from,
        to: edge.to,
        evidenceType: edge.evidenceType,
        evidenceRefs: Array.isArray(edge.evidenceRefs) ? edge.evidenceRefs : [],
      })),
    ),
    claims,
    residuals: residualReadings
      .map((residual) => ({
        id: residual.residualId,
        description: residual.description,
        state: residual.state,
        closure: C.residualClosureOf(residual.state),
        evidenceRefs: residual.evidenceRefs,
      }))
      .sort((left, right) => left.id.localeCompare(right.id)),
    evidence,
    relations,
    coverage,
    unknown: unknown.slice(0, MAX_UNKNOWN_ITEMS),
    unknownTruncated: unknown.length > MAX_UNKNOWN_ITEMS,
    referenceSummary: {
      total: evidence.length,
      reachable: evidence.length - unreachableCount,
      unreachable: evidence.filter((check) => check.state === "unreachable").length,
      notEvaluated: evidence.filter((check) => check.state === "not-evaluated").length,
    },
    authority: { writes: [], mutatesTasks: false, mutatesResiduals: false, injectsIntoExternalSessions: false, runsExternalServices: false },
  };
  return pack;
}

// ── VALIDATION (the judge, not a formality: it re-derives the claim basis) ───────────────────

export interface AgentContextIssue {
  code: AgentContextErrorCode;
  path: string;
  detail: string;
}

export interface AgentContextValidation {
  ok: boolean;
  issues: AgentContextIssue[];
}

const REQUIRED_PACK_KEYS = [
  "schema",
  "generatedAt",
  "generator",
  "scope",
  "subject",
  "themes",
  "nodes",
  "edges",
  "claims",
  "residuals",
  "evidence",
  "relations",
  "coverage",
  "unknown",
  "unknownTruncated",
  "referenceSummary",
  "authority",
] as const;

export function validateAgentContext(value: unknown): AgentContextValidation {
  const issues: AgentContextIssue[] = [];
  const fail = (code: AgentContextErrorCode, at: string, detail: string): void => {
    issues.push({ code, path: at, detail });
  };
  if (!isPlainRecord(value)) {
    fail("CONTEXT_NOT_OBJECT", "$", "a context pack must be a JSON object");
    return { ok: false, issues };
  }
  const pack = value;

  for (const key of REQUIRED_PACK_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(pack, key)) fail("CONTEXT_MISSING_FIELD", `$.${key}`, `required pack key "${key}" is absent (absence is not a value)`);
  }

  if (pack.schema !== AGENT_CONTEXT_SCHEMA_VERSION) {
    fail("CONTEXT_SCHEMA_UNSUPPORTED", "$.schema", `expected "${AGENT_CONTEXT_SCHEMA_VERSION}", got ${JSON.stringify(pack.schema)}`);
  }
  if (!nonEmpty(pack.generatedAt) || !MS_ISO_UTC.test(String(pack.generatedAt))) {
    fail("CONTEXT_GENERATED_AT_INVALID", "$.generatedAt", `generatedAt must be a millisecond ISO-8601 UTC literal, got ${JSON.stringify(pack.generatedAt)}`);
  }

  const scope = pack.scope;
  if (!isPlainRecord(scope) || !(CONTEXT_SCOPES as readonly string[]).includes(String(scope.kind))) {
    fail("CONTEXT_SCOPE_UNKNOWN", "$.scope.kind", `scope.kind must be one of ${CONTEXT_SCOPES.join("/")}`);
  }

  const subject = pack.subject;
  if (!isPlainRecord(subject)) {
    fail("CONTEXT_MISSING_FIELD", "$.subject", "the subject block is absent");
  } else {
    if (!(CONTEXT_SUBJECT_STATES as readonly string[]).includes(String(subject.state))) {
      fail("CONTEXT_STATE_UNKNOWN", "$.subject.state", `subject.state must be one of ${CONTEXT_SUBJECT_STATES.join("/")}`);
    }
    if (!nonEmpty(subject.id)) fail("CONTEXT_MISSING_FIELD", "$.subject.id", "the subject must be identified");
  }

  for (const key of ["themes", "nodes", "edges", "claims", "residuals", "evidence", "unknown"] as const) {
    if (!Array.isArray(pack[key])) fail("CONTEXT_FIELD_WRONG_TYPE", `$.${key}`, `${key} must be an array (an empty topic is [], an unlooked topic is a coverage state)`);
  }
  if (!Array.isArray(pack.themes) || !Array.isArray(pack.nodes) || !Array.isArray(pack.edges) || !Array.isArray(pack.claims) || !Array.isArray(pack.residuals) || !Array.isArray(pack.evidence)) {
    return { ok: false, issues };
  }

  const evidenceByLocator = new Map<string, ContextEvidenceCheck>();
  pack.evidence.forEach((raw, index) => {
    const at = `$.evidence[${index}]`;
    if (!isPlainRecord(raw)) {
      fail("CONTEXT_FIELD_WRONG_TYPE", at, "each evidence check must be an object");
      return;
    }
    if (!(G.EVIDENCE_KINDS as readonly string[]).includes(String(raw.kind))) {
      fail("CONTEXT_STATE_UNKNOWN", `${at}.kind`, `unknown evidence kind ${JSON.stringify(raw.kind)}`);
    }
    if (!nonEmpty(raw.locator)) fail("CONTEXT_REF_LOCATOR_MISSING", `${at}.locator`, "every check must carry the ref's locator");
    if (!(EVIDENCE_REF_STATES as readonly string[]).includes(String(raw.state))) {
      fail("CONTEXT_EVIDENCE_STATE_UNKNOWN", `${at}.state`, `state must be one of ${EVIDENCE_REF_STATES.join("/")} (a boolean cannot express 'not re-read')`);
    }
    if (!nonEmpty(raw.detail)) {
      fail("CONTEXT_EVIDENCE_STATE_UNKNOWN", `${at}.detail`, "every evidence state must say WHY — a bare state is not a reading");
    }
    if (nonEmpty(raw.locator) && !evidenceByLocator.has(raw.locator)) evidenceByLocator.set(raw.locator, raw as unknown as ContextEvidenceCheck);
  });

  const reachableChecks = reachableLocators([...evidenceByLocator.values()]);

  // Claims: basis is RE-DERIVED from the pack's own evidence checks. This is the AC's guard.
  pack.claims.forEach((raw, index) => {
    const at = `$.claims[${index}]`;
    if (!isPlainRecord(raw)) {
      fail("CONTEXT_CLAIM_INCOMPLETE", at, "each claim must be an object");
      return;
    }
    if (!nonEmpty(raw.id) || !nonEmpty(raw.text)) {
      fail("CONTEXT_CLAIM_INCOMPLETE", at, "a claim needs a non-empty id and text");
    }
    if (!(G.EVIDENCE_TYPES as readonly string[]).includes(String(raw.evidenceType))) {
      fail("CONTEXT_STATE_UNKNOWN", `${at}.evidenceType`, `evidenceType must be one of ${G.EVIDENCE_TYPES.join("/")}`);
    }
    if (!(CONTEXT_CLAIM_BASES as readonly string[]).includes(String(raw.basis))) {
      fail("CONTEXT_STATE_UNKNOWN", `${at}.basis`, `basis must be one of ${CONTEXT_CLAIM_BASES.join("/")}`);
    }
    const refs = raw.evidenceRefs;
    if (!Array.isArray(refs)) {
      fail("CONTEXT_FIELD_WRONG_TYPE", `${at}.evidenceRefs`, "a claim's evidenceRefs must be an array (no refs is [] and reads as proposed)");
      return;
    }
    for (const ref of refs) {
      if (!isPlainRecord(ref) || !nonEmpty(ref.locator)) {
        fail("CONTEXT_REF_LOCATOR_MISSING", `${at}.evidenceRefs`, "every claim ref must carry a locator");
        continue;
      }
      if (!evidenceByLocator.has(ref.locator)) {
        fail("CONTEXT_EVIDENCE_CHECK_MISSING", `${at}.evidenceRefs`, `ref ${ref.locator} has no evidence check in this pack — an unchecked citation is not traceable`);
      }
    }
    if (!nonEmpty(raw.note)) fail("CONTEXT_CLAIM_INCOMPLETE", `${at}.note`, "every claim states why it reads the way it does");

    const declared = String(raw.basis);
    const derived = deriveClaimBasis(refs as G.GraphEvidenceRef[], [...evidenceByLocator.values()]);
    if ((CONTEXT_CLAIM_BASES as readonly string[]).includes(declared) && declared !== derived) {
      fail(
        "CONTEXT_CLAIM_BASIS_MISDECLARED",
        `${at}.basis`,
        `declared ${JSON.stringify(declared)} but the pack's own evidence derives ${JSON.stringify(derived)} (${refs.length} ref(s), ${refs.filter((ref) => isPlainRecord(ref) && reachableChecks.has(String(ref.locator))).length} reachable)`,
      );
    }
  });

  // No state position in this pack accepts a boolean (硬规则 3b).
  const statePositions: Array<[string, unknown]> = [
    ["$.subject.state", isPlainRecord(pack.subject) ? pack.subject.state : undefined],
    ["$.relations.state", isPlainRecord(pack.relations) ? pack.relations.state : undefined],
    ["$.coverage.state", isPlainRecord(pack.coverage) ? pack.coverage.state : undefined],
  ];
  for (const [at, state] of statePositions) {
    if (typeof state === "boolean") fail("CONTEXT_BOOLEAN_STATE_NOT_ALLOWED", at, "a state is a word from a closed list, never a boolean");
  }

  // The relation reading.
  if (!isPlainRecord(pack.relations)) {
    fail("CONTEXT_RELATION_READING_INVALID", "$.relations", "the four-valued relation reading is required");
  } else {
    const { state, count, reason } = pack.relations;
    if (!(G.RELATION_STATES as readonly string[]).includes(String(state))) {
      fail("CONTEXT_RELATION_READING_INVALID", "$.relations.state", `state must be one of ${G.RELATION_STATES.join("/")}`);
    } else if (state === "evaluated") {
      if (count !== pack.edges.length) {
        fail("CONTEXT_RELATION_READING_INVALID", "$.relations.count", `evaluated count ${JSON.stringify(count)} != edges.length ${pack.edges.length}`);
      }
      if (reason !== null) fail("CONTEXT_RELATION_READING_INVALID", "$.relations.reason", "an evaluated reading carries reason:null");
    } else {
      if (count !== null) fail("CONTEXT_RELATION_READING_INVALID", "$.relations.count", `a ${String(state)} reading must carry count:null — a number there would read as an explicit zero`);
      if (!nonEmpty(reason)) fail("CONTEXT_RELATION_READING_INVALID", "$.relations.reason", `a ${String(state)} reading must say WHY`);
      if (pack.edges.length > 0) fail("CONTEXT_RELATION_READING_INVALID", "$.relations", `a ${String(state)} reading cannot carry ${pack.edges.length} edge(s)`);
    }
  }

  // Coverage.
  if (!isPlainRecord(pack.coverage)) {
    fail("CONTEXT_COVERAGE_INCOMPLETE", "$.coverage", "coverage is required even when nothing could be read");
  } else {
    const coverage = pack.coverage;
    if (!(G.COVERAGE_STATES as readonly string[]).includes(String(coverage.state))) {
      fail("CONTEXT_COVERAGE_INCOMPLETE", "$.coverage.state", `state must be one of ${G.COVERAGE_STATES.join("/")}`);
    }
    if (!Array.isArray(coverage.includedSources) || asStringArray(coverage.includedSources) === null) {
      fail("CONTEXT_COVERAGE_INCOMPLETE", "$.coverage.includedSources", "includedSources must be an array of source keys");
    }
    if (!Array.isArray(coverage.excludedSources) || asStringArray(coverage.excludedSources) === null) {
      fail("CONTEXT_COVERAGE_INCOMPLETE", "$.coverage.excludedSources", "excludedSources must be an array of source keys");
    }
    if (!isPlainRecord(coverage.counts)) {
      fail("CONTEXT_COVERAGE_INCOMPLETE", "$.coverage.counts", "counts must be an object of numbers");
    } else {
      for (const key of ["nodes", "edges", "claims", "residuals", "themes", "evidenceRefs", "reachableRefs"] as const) {
        if (typeof coverage.counts[key] !== "number") fail("CONTEXT_COVERAGE_INCOMPLETE", `$.coverage.counts.${key}`, `${key} must be a number`);
      }
    }
  }

  // The unknown ledger: present, complete, and required whenever coverage is not full.
  const unknown = Array.isArray(pack.unknown) ? pack.unknown : null;
  if (unknown === null) {
    fail("CONTEXT_UNKNOWN_LEDGER_MISSING", "$.unknown", "the unknown ledger must be an array (an empty ledger is [] and is a claim that nothing was unknown)");
  } else {
    unknown.forEach((raw, index) => {
      const at = `$.unknown[${index}]`;
      if (!isPlainRecord(raw)) {
        fail("CONTEXT_UNKNOWN_ITEM_INCOMPLETE", at, "each ledger item must be an object");
        return;
      }
      if (!(CONTEXT_UNKNOWN_ASPECTS as readonly string[]).includes(String(raw.aspect))) {
        fail("CONTEXT_STATE_UNKNOWN", `${at}.aspect`, `unknown aspect ${JSON.stringify(raw.aspect)} is not one of the closed list`);
      }
      if (!nonEmpty(raw.item) || !nonEmpty(raw.reason)) {
        fail("CONTEXT_UNKNOWN_ITEM_INCOMPLETE", at, "a ledger item needs a non-empty item and reason");
      }
    });
    const coverageState = isPlainRecord(pack.coverage) ? String(pack.coverage.state) : null;
    if (coverageState !== null && coverageState !== "full" && unknown.length === 0) {
      fail("CONTEXT_UNKNOWN_LEDGER_MISSING", "$.unknown", `coverage is ${coverageState} but the ledger is empty — a partial reading must name what it could not cover`);
    }
  }
  if (typeof pack.unknownTruncated !== "boolean") {
    fail("CONTEXT_FIELD_WRONG_TYPE", "$.unknownTruncated", "unknownTruncated must be a boolean (three-valued state lives in the ledger, not here)");
  }

  // Reference summary consistency (an internally contradictory summary is a bug in the producer).
  if (!isPlainRecord(pack.referenceSummary)) {
    fail("CONTEXT_FIELD_WRONG_TYPE", "$.referenceSummary", "referenceSummary must be an object");
  } else {
    const summary = pack.referenceSummary;
    const expected = {
      total: pack.evidence.length,
      reachable: pack.evidence.filter((check) => isPlainRecord(check) && check.state === "reachable").length,
      unreachable: pack.evidence.filter((check) => isPlainRecord(check) && check.state === "unreachable").length,
      notEvaluated: pack.evidence.filter((check) => isPlainRecord(check) && check.state === "not-evaluated").length,
    };
    for (const key of ["total", "reachable", "unreachable", "notEvaluated"] as const) {
      if (summary[key] !== expected[key]) {
        fail("CONTEXT_REFERENCE_SUMMARY_INCONSISTENT", `$.referenceSummary.${key}`, `readings say ${JSON.stringify(expected[key])}, summary says ${JSON.stringify(summary[key])}`);
      }
    }
  }

  // Read-only authority: a pack that claims write powers is refused.
  if (!isPlainRecord(pack.authority)) {
    fail("CONTEXT_AUTHORITY_NOT_READ_ONLY", "$.authority", "the authority block is required");
  } else {
    if (!Array.isArray(pack.authority.writes) || pack.authority.writes.length !== 0) {
      fail("CONTEXT_AUTHORITY_NOT_READ_ONLY", "$.authority.writes", "a context pack writes nothing");
    }
    for (const key of ["mutatesTasks", "mutatesResiduals", "injectsIntoExternalSessions", "runsExternalServices"] as const) {
      if (pack.authority[key] !== false) fail("CONTEXT_AUTHORITY_NOT_READ_ONLY", `$.authority.${key}`, `${key} must be false`);
    }
  }

  return { ok: issues.length === 0, issues };
}

export function parseAgentContext(text: unknown): AgentContextValidation & { pack: AgentContextPack | null } {
  if (typeof text !== "string") {
    return { ok: false, issues: [{ code: "CONTEXT_NOT_OBJECT", path: "$", detail: "expected a JSON string" }], pack: null };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return {
      ok: false,
      issues: [{ code: "CONTEXT_NOT_OBJECT", path: "$", detail: `input is not parseable JSON: ${(err as Error)?.message ?? "unknown"}` }],
      pack: null,
    };
  }
  const validation = validateAgentContext(parsed);
  return { ...validation, pack: validation.ok ? (parsed as AgentContextPack) : null };
}

// ── EXTERNAL CONSUMER (Plan step 4 / AC3: metadata, never a dependency edge) ────────────────

export const AGENT_CONTEXT_CONSUMER = Object.freeze({
  consumerRepo: "claudecodeui",
  taskCreation:
    "ClaudeCodeUI creates its own context-pack integration task(s) in its own repository; Quay never creates, edits, projects or blocks them",
  trigger:
    "ClaudeCodeUI's own choice, any time this pack version plus the PEC-010 cockpit contract version are available from Quay; no Quay task status gates it and no ClaudeCodeUI status gates Quay",
  acceptanceResponsibility:
    "ClaudeCodeUI owns acceptance of how a pack is rendered into a coding session; Quay verifies only the pack's structure, its evidence re-reads and its unknown ledger",
  blockingEdge: "none",
});

// ── VOCABULARY AS DATA (the doc's facts block is compared against this) ─────────────────────

export const AGENT_CONTEXT_DOC_FACTS = Object.freeze({
  context: AGENT_CONTEXT_SCHEMA_VERSION,
  contract: G.GRAPH_CONTRACT_VERSION,
  store: S.GRAPH_STORE_SCHEMA_VERSION,
  claimLayer: C.CLAIM_LAYER_VERSION,
  scopes: CONTEXT_SCOPES.join("|"),
  subjectStates: CONTEXT_SUBJECT_STATES.join("|"),
  claimBases: CONTEXT_CLAIM_BASES.join("|"),
  refStates: EVIDENCE_REF_STATES.join("|"),
  relationStates: G.RELATION_STATES.join("|"),
  coverageStates: G.COVERAGE_STATES.join("|"),
  evidenceKinds: G.EVIDENCE_KINDS.join("|"),
  unknownAspects: CONTEXT_UNKNOWN_ASPECTS.join("|"),
  unknownAspectCount: String(CONTEXT_UNKNOWN_ASPECTS.length),
  errorCodes: String(AGENT_CONTEXT_ERROR_CODES.length),
  consumerRepo: AGENT_CONTEXT_CONSUMER.consumerRepo,
  blockingEdge: AGENT_CONTEXT_CONSUMER.blockingEdge,
  maxUnknownItems: String(MAX_UNKNOWN_ITEMS),
});

export function describeAgentContext(): {
  version: string;
  versions: typeof AGENT_CONTEXT_VERSION_POINTERS;
  scopes: readonly ContextScope[];
  claimBases: readonly ContextClaimBasis[];
  refStates: readonly EvidenceRefState[];
  unknownAspects: readonly ContextUnknownAspect[];
  evidenceKinds: readonly G.EvidenceKind[];
  relationStates: readonly G.RelationState[];
  coverageStates: readonly G.CoverageState[];
  errorCodes: readonly AgentContextErrorCode[];
  consumer: typeof AGENT_CONTEXT_CONSUMER;
  authority: AgentContextPack["authority"];
} {
  return {
    version: AGENT_CONTEXT_SCHEMA_VERSION,
    versions: AGENT_CONTEXT_VERSION_POINTERS,
    scopes: CONTEXT_SCOPES,
    claimBases: CONTEXT_CLAIM_BASES,
    refStates: EVIDENCE_REF_STATES,
    unknownAspects: CONTEXT_UNKNOWN_ASPECTS,
    evidenceKinds: G.EVIDENCE_KINDS,
    relationStates: G.RELATION_STATES,
    coverageStates: G.COVERAGE_STATES,
    errorCodes: AGENT_CONTEXT_ERROR_CODES,
    consumer: AGENT_CONTEXT_CONSUMER,
    authority: { writes: [], mutatesTasks: false, mutatesResiduals: false, injectsIntoExternalSessions: false, runsExternalServices: false },
  };
}

// ── THIN CLI (read-only entry for out-of-process consumers) ─────────────────────────────────

const USAGE =
  "usage: agent-context.ts --root <workspaceRoot> [--scope project|theme|task] [--theme <id>] [--task <id>] --generated-at <ms-ISO-8601-Z> [--json]";

export function main(argv: string[] = process.argv.slice(2)): number {
  const options: { root?: string; scope?: ContextScope; themeId?: string; taskId?: string; generatedAt?: string; json: boolean } = { json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--root") options.root = argv[++i];
    else if (arg === "--scope") options.scope = argv[++i] as ContextScope;
    else if (arg === "--theme") options.themeId = argv[++i];
    else if (arg === "--task") options.taskId = argv[++i];
    else if (arg === "--generated-at") options.generatedAt = argv[++i];
    else if (arg === "--json") options.json = true;
    else if (arg === "--help" || arg === "-h") {
      process.stdout.write(`${USAGE}\n`);
      return 0;
    } else {
      process.stderr.write(`agent-context: unknown argument ${JSON.stringify(arg)}\n${USAGE}\n`);
      return 2;
    }
  }
  if (!nonEmpty(options.root)) {
    process.stderr.write(`agent-context: --root is required\n${USAGE}\n`);
    return 2;
  }
  try {
    const pack = buildAgentContext({
      root: options.root,
      scope: { kind: options.scope, themeId: options.themeId, taskId: options.taskId },
      generatedAt: options.generatedAt ?? "",
    });
    const validation = validateAgentContext(pack);
    if (options.json) process.stdout.write(`${JSON.stringify({ pack, validation }, null, 2)}\n`);
    else {
      const state = validation.ok ? pack.coverage.state : "invalid";
      process.stdout.write(
        [
          `agent-context ${pack.schema} · scope=${pack.scope.kind}:${pack.subject.id} · coverage=${state}`,
          `  nodes=${pack.coverage.counts.nodes} edges=${pack.coverage.counts.edges} claims=${pack.coverage.counts.claims} residuals=${pack.coverage.counts.residuals} themes=${pack.coverage.counts.themes}`,
          `  evidence=${pack.referenceSummary.total} reachable=${pack.referenceSummary.reachable} unreachable=${pack.referenceSummary.unreachable} not-evaluated=${pack.referenceSummary.notEvaluated}`,
          `  relations=${pack.relations.state}${pack.relations.count === null ? "" : ` count=${pack.relations.count}`} unknownItems=${pack.unknown.length}${pack.unknownTruncated ? " (truncated)" : ""}`,
          `  validation=${validation.ok ? "ok" : validation.issues.map((issue) => `${issue.code}@${issue.path}`).join(",")}`,
        ].join("\n") + "\n",
      );
    }
    if (!validation.ok) return 1;
    // 3 is NOT a pass: the pack was built but the subject could not be looked at.
    return pack.coverage.state === "full" || pack.coverage.state === "partial" ? 0 : 3;
  } catch (err) {
    if (err instanceof AgentContextError) {
      process.stderr.write(`agent-context: ${err.code}: ${err.message}\n`);
      return 2;
    }
    throw err;
  }
}

const invokedDirectly =
  typeof process.argv[1] === "string" && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (invokedDirectly) process.exit(main());
