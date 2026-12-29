// cockpit-contract.ts — PEC-010: the VERSIONED HANDOFF CONTRACT between Quay's semantic projection
// API (PEC-008/PEC-009) and an external consumer (ClaudeCodeUI's Cockpit V1), plus the RECEIPT the
// consumer hands back.
//
// ── WHAT THIS MODULE IS, AND WHAT IT IS NOT ───────────────────────────────────────────────────
// Quay delivers: a version, the endpoints/commands that answer, the meaning of every response
// field, the closed error/unknown vocabulary, the compatibility policy, the receipt schema and a
// MINIMAL CLIENT that proves the contract can actually be read from this side. Quay does NOT
// deliver a cockpit, does not create the consumer's task, and does not judge the consumer's
// integration (that task is created and accepted in the consumer's own repository; see
// HANDOFF_EXTERNAL_OWNERSHIP). There is no cross-project dependency edge — metadata, not an edge.
//
// ── THE ONE THING THIS CONTRACT EXISTS TO PREVENT (AC5 / PEC-010 peer review 2026-12-28) ────────
// The consumer's Fast Track was all-green (GOAL-078 / CPV1-01..10 achieved/done, six gates green)
// while `evolutionRoute()` had NO call site in App/Cockpit and production submit threw
// `draft submit port is not wired in this deployment`; CPV1-10 was a fixture/mock harness, not the
// deployed app. So "tasks done + gates green + a passing fixture test" is COMPATIBLE WITH AN
// UNWIRED SYSTEM. This module therefore refuses to derive wiring from any of those: `wired` is
// true ONLY for an admissible evidence kind (a real call site or a runtime probe) carrying a
// locator, and every other kind forces `state: "not-evaluated"` + `wired: false`. A receipt can
// only reach `pass` when BOTH wiring surfaces are `wired` this way — never from task status.
//
// ── WHY A RECEIPT AND NOT A BOOLEAN ────────────────────────────────────────────────────────────
// `passed: false` cannot distinguish "the consumer looked and the deployment is unwired" from
// "the consumer never looked". RECEIPT_STATUSES has three members for that reason (`pass` /
// `not-evaluated` / `failed`), and the status is DERIVED by `deriveReceiptStatus()`, never taken
// from the producer's declaration — a receipt that declares `pass` while its own wiring readings
// say otherwise is REFUSED (`RECEIPT_STATUS_MISDECLARED`), not silently trusted.
//
// ── VERSIONING ───────────────────────────────────────────────────────────────────────────────
// `COCKPIT_HANDOFF_CONTRACT_VERSION` is the handoff's own version; it is NOT a copy of the
// projection's (`GRAPH_PROJECTION_SCHEMA_VERSION`) but a pointer to it, and every receipt carries
// BOTH (`contractVersion` + `projectionSchema`) so a mismatch is attributable to the right layer.
// Adding a field / response key / endpoint / refusal code / evidence kind does not bump (closed
// enums refuse unknown members loudly — same rule as PEC-002 §2); changing or removing a MEANING
// does.
//
// ── ENTRY (DoD: documented here — the artifact the checker's `doc-consistency` arm re-reads) ──
//   API:      describeCockpitHandoff() · validateHandoffContract(doc) · parseHandoffContract(json)
//             createCockpitReceipt(input) · validateCockpitReceipt(receipt) · deriveReceiptStatus()
//             wiringReading(evidence) · runMinimalCockpitClient(input)
//   Checker:  node scripts/analysis/pec-010-handoff.mjs --check
//   Test:     scripts/test.sh plugin/test/pec-cockpit-handoff.test.mjs

// Lives beside the projection module (not one directory up) because the dependency is one-way:
// this contract READS the projection's closed vocabularies + `projectView()`, and nothing in
// `semantic/graph/` reads this file back. Placing it in `semantic/` closed a `semantic ↔
// semantic/graph` directory SCC (a shared pointer would have re-created it) — see
// `packages/quay/test/directory-cycle.test.mjs` arm 1.
import * as P from "./graph-projection.ts";
// The plain-record narrowing is the kernel leaf's ONE implementation. It is imported under the local
// name this module's call sites already read (`isPlainObject`) — an alias is a reading label, never a
// second implementation; `packages/quay/test/kernel-record-narrow.test.mjs` ①b reds if a copy returns.
import { isPlainRecord as isPlainObject } from "../../kernel/plain-record.ts";
// The null-returning string-array narrowing is the `semantic/graph/` leaf's ONE implementation (this
// module's private copy was byte-identical to agent-context.ts's; routine `architecture-analysis`
// finding `duplication-asstringarray-in-semantic-graph`). ⛔ Not `kernel/frontmatter.ts`'s namesake —
// that one returns `[]` for a non-array, which would turn this module's refusal
// (`RECEIPT_VIEW_UNKNOWN` / `RECEIPT_TIMESTAMP_INVALID`-style `fail(...)`) into an empty acceptance.
import { asStringArray } from "./string-array.ts";

// ── VERSIONS ────────────────────────────────────────────────────────────────────────────────

export const COCKPIT_HANDOFF_CONTRACT_VERSION = "quay-pec-cockpit-handoff/v1";
export const COCKPIT_RECEIPT_SCHEMA_VERSION = "quay-pec-cockpit-receipt/v1";

/** The projection version this handoff version points at. NEVER re-typed: read from the module. */
export const HANDOFF_PROJECTION_SCHEMA = P.GRAPH_PROJECTION_SCHEMA_VERSION;
export const HANDOFF_INCREMENTAL_SCHEMA = P.PROJECTION_INCREMENTAL_SCHEMA_VERSION;

// ── CLOSED VOCABULARIES (unlisted members are refused, never coerced) ───────────────────────

export const HANDOFF_ENDPOINT_KINDS = ["api-function", "cli-command", "http-route"] as const;
export type HandoffEndpointKind = (typeof HANDOFF_ENDPOINT_KINDS)[number];

/** `pass` is the ONLY approving value and it is unreachable without both wiring surfaces wired
 *  (see WIRING_RULES). `not-evaluated` is a real answer, not a polite `false`. */
export const RECEIPT_STATUSES = ["pass", "not-evaluated", "failed"] as const;
export type ReceiptStatus = (typeof RECEIPT_STATUSES)[number];

export const WIRING_STATES = ["wired", "unwired", "not-evaluated"] as const;
export type WiringState = (typeof WIRING_STATES)[number];

/**
 * The evidence kinds a wiring reading may cite.
 *
 * The first two are ADMISSIBLE: a locatable call site, or a runtime probe that executed. The other
 * four are deliberately listed so they can be REPORTED — and deliberately inadmissible, because
 * the 2026-12-28 peer review showed each of them co-existing with an unwired deployment.
 */
export const WIRING_EVIDENCE_KINDS = [
  "call-site",
  "runtime-probe",
  "fast-track-task-status",
  "gate-green",
  "fixture-mock",
  "none",
] as const;
export type WiringEvidenceKind = (typeof WIRING_EVIDENCE_KINDS)[number];

export const ADMISSIBLE_WIRING_EVIDENCE_KINDS = ["call-site", "runtime-probe"] as const;

/** The two surfaces the handoff must report on SEPARATELY. They fail independently: an entrypoint
 *  can be wired while the submit port still throws (`draft submit port is not wired`). */
export const WIRING_SURFACES = ["deployedEntrypoint", "submitPort"] as const;
export type WiringSurface = (typeof WIRING_SURFACES)[number];

export const FIELD_COVERAGE_STATES = ["covered", "missing", "not-evaluated"] as const;
export type FieldCoverageState = (typeof FIELD_COVERAGE_STATES)[number];

export const COMPATIBILITY_POLICIES = [
  "additive-no-bump",
  "meaning-change-bump",
  "unknown-value-loud-refusal",
  "receipt-carries-consumed-version",
  "wiring-evidence-additive",
] as const;

export const HANDOFF_ERROR_CODES = [
  "HANDOFF_NOT_JSON",
  "HANDOFF_NOT_OBJECT",
  "HANDOFF_VERSION_UNSUPPORTED",
  "HANDOFF_MISSING_SECTION",
  "HANDOFF_SECTION_WRONG_TYPE",
  "HANDOFF_PRODUCER_INVALID",
  "HANDOFF_CONSUMER_OWNERSHIP_DRIFT",
  "HANDOFF_ENDPOINT_UNKNOWN_KIND",
  "HANDOFF_ENDPOINT_INCOMPLETE",
  "HANDOFF_ENDPOINT_DUPLICATE_ID",
  "HANDOFF_FIELD_SEMANTICS_DRIFT",
  "HANDOFF_FIELD_UNKNOWN",
  "HANDOFF_STATE_VOCABULARY_DRIFT",
  "HANDOFF_REFUSAL_VOCABULARY_DRIFT",
  "HANDOFF_COMPATIBILITY_INCOMPLETE",
  "HANDOFF_RECEIPT_SCHEMA_UNKNOWN",
  "HANDOFF_WIRING_RULES_INCOMPLETE",
  "RECEIPT_NOT_OBJECT",
  "RECEIPT_SCHEMA_UNSUPPORTED",
  "RECEIPT_CONTRACT_VERSION_UNSUPPORTED",
  "RECEIPT_PROJECTION_VERSION_UNSUPPORTED",
  "RECEIPT_TIMESTAMP_INVALID",
  "RECEIPT_CONSUMER_INVALID",
  "RECEIPT_VIEW_UNKNOWN",
  "RECEIPT_VIEWS_EMPTY",
  "RECEIPT_FIELD_UNKNOWN",
  "RECEIPT_FIELD_STATE_UNKNOWN",
  "RECEIPT_WIRING_STATE_UNKNOWN",
  "RECEIPT_WIRING_EVIDENCE_UNKNOWN",
  "RECEIPT_WIRING_EVIDENCE_NOT_ADMISSIBLE",
  "RECEIPT_WIRING_CONTRADICTION",
  "RECEIPT_STATUS_UNKNOWN",
  "RECEIPT_STATUS_MISDECLARED",
] as const;
export type HandoffErrorCode = (typeof HANDOFF_ERROR_CODES)[number];

// ── THE PROJECTION RESPONSE KEYS THIS CONTRACT DOCUMENTS ────────────────────────────────────
// The field table is keyed by the projection's OWN exported key list; `fieldSemanticsDrift()`
// reports both directions (documented-but-not-produced, produced-but-not-documented) and the
// checker turns any drift red. A field is never silently dropped from the handoff.

/** Envelope keys exist on EVERY answer, including a refusal: they describe the answer itself. */
const ENVELOPE_KEYS: readonly string[] = Object.freeze([
  "schema",
  "contractVersion",
  "state",
  "code",
  "reason",
  "view",
  "query",
  "store",
  "timeBasis",
  "page",
  "authority",
]);

export interface HandoffFieldSemantics {
  key: string;
  /** `envelope` = the field describes the answer (always a real reading of the answer itself);
   *  `reading` = the field is a READING of the graph, so on a non-`ok` answer it holds scaffold
   *  values and MUST NOT be consumed as a reading (it reads `not-evaluated` in a receipt). */
  role: "envelope" | "reading";
  meaning: string;
  consumerRule: string;
}

export const HANDOFF_FIELD_SEMANTICS: readonly HandoffFieldSemantics[] = Object.freeze([
  { key: "schema", role: "envelope", meaning: "the projection schema version (quay-pec-graph-projection/v1 today)", consumerRule: "refuse to render on a value this consumer was not built for" },
  { key: "contractVersion", role: "envelope", meaning: "the PEC-002 graph contract version the rows were projected from", consumerRule: "record it; it identifies the upstream vocabulary, not the handoff version" },
  { key: "state", role: "envelope", meaning: "ok / refused / not-evaluated — whether the question was answered, refused, or could not be looked at", consumerRule: "never coerce refused or not-evaluated into an empty result" },
  { key: "code", role: "envelope", meaning: "the refusal / not-evaluated code, or null when state is ok", consumerRule: "display it; an unlisted code is a loud refusal" },
  { key: "reason", role: "envelope", meaning: "human-readable cause paired with code", consumerRule: "display verbatim; never parse it for control flow" },
  { key: "view", role: "envelope", meaning: "which of the four views answered", consumerRule: "one projection answer = one view" },
  { key: "query", role: "envelope", meaning: "the normalized query that was answered (null when the query itself was invalid)", consumerRule: "compare with what you asked; echo it in the receipt" },
  { key: "store", role: "envelope", meaning: "which workspace/store was read, its state, counts and fingerprint", consumerRule: "a non-ok store state is why a reading is absent — never read it as zero" },
  { key: "timeBasis", role: "envelope", meaning: "which clock the rows were sorted on (event or observed) and that per-item timestamps exist", consumerRule: "do not substitute the GOAL-920 report display window (reportDisplayWindow is false by contract)" },
  { key: "page", role: "envelope", meaning: "limit / returned / total / hasMore / nextCursor for this view", consumerRule: "follow nextCursor; a stale cursor is a refusal, never a resumed page" },
  { key: "authority", role: "envelope", meaning: "what the projection may read and that it writes nothing", consumerRule: "do not treat a projection as an event source" },
  { key: "coverage", role: "reading", meaning: "what the answer covered and what it excluded", consumerRule: "partial coverage must be shown; it is not a full answer" },
  { key: "unknown", role: "reading", meaning: "the unknown ledger: what was looked at and could not be determined", consumerRule: "render unknown items; never fold them into a zero" },
  { key: "relationCount", role: "reading", meaning: "how many relations the answer carries (0 included)", consumerRule: "0 is a count only when relations reads evaluated; otherwise it is not a measurement" },
  { key: "relationScope", role: "reading", meaning: "the scope the relation count refers to (store)", consumerRule: "do not compare counts across scopes" },
  { key: "relations", role: "reading", meaning: "the four-valued relation reading (evaluated / missing / unknown / out-of-coverage)", consumerRule: "evaluated+[] is 'judged zero'; missing is 'the source has no relation layer' — different answers" },
  { key: "datePrecision", role: "reading", meaning: "the per-precision histogram and the undated row count", consumerRule: "the histogram must add up to the returned rows; undated rows are not excluded silently" },
  { key: "rows", role: "reading", meaning: "the view's rows, ordered by (sortMs, id)", consumerRule: "row.id is the store's natural key; the same record carries the same id in every view" },
  { key: "readings", role: "reading", meaning: "view-specific extra readings the four base fields do not cover", consumerRule: "read the keys you know; unknown keys are additive and must not fail the render" },
]);

export function fieldSemanticsDrift(): { missing: string[]; extra: string[] } {
  const documented = new Set(HANDOFF_FIELD_SEMANTICS.map((field) => field.key));
  const produced = new Set<string>(P.PROJECTION_RESPONSE_KEYS);
  return {
    missing: [...produced].filter((key) => !documented.has(key)),
    extra: [...documented].filter((key) => !produced.has(key)),
  };
}

export function fieldRoleOf(key: string): "envelope" | "reading" | null {
  const found = HANDOFF_FIELD_SEMANTICS.find((field) => field.key === key);
  if (found) return found.role;
  return ENVELOPE_KEYS.includes(key) ? "envelope" : null;
}

// ── ENDPOINTS / COMMANDS THE CONSUMER MAY CALL ──────────────────────────────────────────────

export interface HandoffEndpoint {
  id: string;
  kind: HandoffEndpointKind;
  /** The exact callable: an exported symbol name, a route literal, or a CLI target string. */
  target: string;
  /** Where it lives, repo-relative. The checker re-reads this file. */
  module: string;
  /** Which schema version the answer is stamped with. */
  version: string;
  returns: string;
  note: string;
}

export const HANDOFF_ENDPOINTS: readonly HandoffEndpoint[] = Object.freeze([
  {
    id: "api.projectView",
    kind: "api-function",
    target: "projectView",
    module: "packages/quay/src/semantic/graph/graph-projection.ts",
    version: HANDOFF_PROJECTION_SCHEMA,
    returns: "one ProjectionResult (schema, state, code, coverage, unknown, relations, datePrecision, rows, page, readings, authority)",
    note: "one view per call; the answer is the authority for a single cockpit panel",
  },
  {
    id: "api.projectAll",
    kind: "api-function",
    target: "projectAll",
    module: "packages/quay/src/semantic/graph/graph-projection.ts",
    version: HANDOFF_PROJECTION_SCHEMA,
    returns: "Record<view, ProjectionResult> for the four views over one store reading",
    note: "four answers, four states — one view being refused does not make the others not-evaluated",
  },
  {
    id: "api.projectIncremental",
    kind: "api-function",
    target: "projectIncremental",
    module: "packages/quay/src/semantic/graph/graph-projection.ts",
    version: HANDOFF_INCREMENTAL_SCHEMA,
    returns: "per-source diff (new/changed/unchanged/absent/unfingerprinted) + the ids to recompute",
    note: "the dirty-query entry; it never re-derives an unchanged source",
  },
  {
    id: "http.projection-json",
    kind: "http-route",
    target: "GET /reports/api/projection",
    module: "packages/quay/src/serve/report-routes.ts",
    version: HANDOFF_PROJECTION_SCHEMA,
    returns: "the same ProjectionResult as a JSON body (state refused => HTTP 400)",
    note: "available only while `quay serve` runs in THIS workspace; not a hosted service",
  },
  {
    id: "http.projection-page",
    kind: "http-route",
    target: "GET /reports/graph-projection",
    module: "packages/quay/src/serve/report-routes.ts",
    version: HANDOFF_PROJECTION_SCHEMA,
    returns: "an HTML page over one view (human-readable; the API answer is authoritative)",
    note: "a page is a rendering of the projection, never a second data source",
  },
  {
    id: "cli.projection",
    kind: "cli-command",
    target: "node --experimental-strip-types packages/quay/src/semantic/graph/graph-projection.ts --root <workspaceRoot> --view <view> [--json]",
    module: "packages/quay/src/semantic/graph/graph-projection.ts",
    version: HANDOFF_PROJECTION_SCHEMA,
    returns: "the ProjectionResult on stdout; exit 0 ok / 2 refused / 3 not-evaluated",
    note: "for out-of-process consumers and for evidence capture; exit 3 is not a pass",
  },
]);

// ── COMPATIBILITY STRATEGY ──────────────────────────────────────────────────────────────────

export interface CompatibilityPolicyRule {
  id: (typeof COMPATIBILITY_POLICIES)[number];
  rule: string;
}

export const HANDOFF_COMPATIBILITY_POLICIES: readonly CompatibilityPolicyRule[] = Object.freeze([
  {
    id: "additive-no-bump",
    rule: "adding a response field, an endpoint, a refusal code or a wiring evidence kind does NOT bump contractVersion; a consumer MUST ignore unknown object keys and MUST NOT treat an unknown member of a CLOSED array/state as absence",
  },
  {
    id: "meaning-change-bump",
    rule: "changing what an existing field or state means, or removing one, bumps contractVersion; an old receipt is then judged against the version it named, never re-read as current",
  },
  {
    id: "unknown-value-loud-refusal",
    rule: "a consumer that receives an unknown projection state/code, or a contractVersion it was not built for, refuses to render and records failed/not-evaluated; coercing an unknown value into a known one is the defect this contract prevents",
  },
  {
    id: "receipt-carries-consumed-version",
    rule: "every receipt names the contractVersion AND projectionSchema it consumed; this module refuses to judge a receipt pass under any other pair",
  },
  {
    id: "wiring-evidence-additive",
    rule: "a new wiring evidence kind starts INADMISSIBLE: adding it to ADMISSIBLE_WIRING_EVIDENCE_KINDS is a deliberate claim that the new kind actually reads a deployment, not a new spelling of 'green'",
  },
]);

// ── EXTERNAL OWNERSHIP (AC2: the consumer's task is the consumer's) ──────────────────────────
// This block is prose-bearing ON PURPOSE: it is the contract's statement of who does what, and the
// doc reproduces it verbatim in a `cockpit-handoff-facts` block that the checker compares. It is
// METADATA — no dependency edge exists in either direction (AC3/DoD3).

export const HANDOFF_EXTERNAL_OWNERSHIP = Object.freeze({
  consumerRepo: "claudecodeui",
  taskCreation:
    "ClaudeCodeUI creates its own integration task(s) in its own repository from this contract version; Quay never creates, edits, projects or blocks them",
  trigger:
    "ClaudeCodeUI's own choice, any time after this contract version is available from Quay; no Quay task status gates it and no ClaudeCodeUI status gates Quay",
  acceptanceResponsibility:
    "ClaudeCodeUI owns acceptance of its cockpit integration (its own AC/DoD, its own gates, its own deployed-app evidence); Quay verifies only the contract, the receipt SCHEMA and its own minimal client",
  blockingEdge: "none",
});

// ── RECEIPT SCHEMA ──────────────────────────────────────────────────────────────────────────

export const RECEIPT_REQUIRED_KEYS = [
  "receiptSchema",
  "contractVersion",
  "projectionSchema",
  "consumer",
  "emittedAt",
  "consumedViews",
  "fieldCoverage",
  "deployedEntrypoint",
  "submitPort",
  "failures",
  "notEvaluated",
  "status",
] as const;

export interface ReceiptConsumer {
  repo: string;
  /** Free-text entrypoint identity (a route, a component, a deployment name). Never a Quay path. */
  entrypoint: string;
}

export interface ReceiptFieldCoverage {
  field: string;
  state: FieldCoverageState;
  note: string | null;
}

export interface WiringReading {
  /** true ONLY when state === "wired" AND the evidence kind is admissible AND a locator exists. */
  wired: boolean;
  state: WiringState;
  evidenceKind: WiringEvidenceKind;
  /** A re-readable locator (repo path#symbol:line, probe argv, deployment URL). Required for
   *  `wired: true`; null when nothing was looked at. */
  evidenceLocator: string | null;
  reason: string;
}

export interface CockpitReceipt {
  receiptSchema: typeof COCKPIT_RECEIPT_SCHEMA_VERSION;
  contractVersion: string;
  projectionSchema: string;
  consumer: ReceiptConsumer;
  /** Verbatim timestamp (millisecond ISO-8601 UTC). NEVER read from a clock in this module. */
  emittedAt: string;
  consumedViews: string[];
  fieldCoverage: ReceiptFieldCoverage[];
  deployedEntrypoint: WiringReading;
  submitPort: WiringReading;
  failures: string[];
  notEvaluated: string[];
  status: ReceiptStatus;
}

export const RECEIPT_SCHEMA = Object.freeze({
  receiptSchema: COCKPIT_RECEIPT_SCHEMA_VERSION,
  requiredKeys: RECEIPT_REQUIRED_KEYS,
  fieldCoverageStates: FIELD_COVERAGE_STATES,
  statuses: RECEIPT_STATUSES,
  wiringSurfaces: WIRING_SURFACES,
  statusDerivation:
    "status is DERIVED (deriveReceiptStatus) from: failures>0 => failed; any notEvaluated entry, an unreadable projection field, an empty consumedViews, a version mismatch, or ANY wiring surface not `wired` => not-evaluated; otherwise pass",
});

// ── WIRING RULES (the AC5 mechanism) ────────────────────────────────────────────────────────

export const WIRING_RULES = Object.freeze({
  surfaces: WIRING_SURFACES,
  admissibleEvidenceKinds: ADMISSIBLE_WIRING_EVIDENCE_KINDS,
  nonEvidenceKinds: ["fast-track-task-status", "gate-green", "fixture-mock", "none"] as const,
  rule:
    "`wired` is true only for an admissible evidence kind carrying a non-empty locator; every other kind forces state=not-evaluated and wired=false, because task status, green gates and fixture/mock probes were all observed alongside an unwired deployment",
  separateness:
    "deployedEntrypoint and submitPort are judged independently; one being wired says nothing about the other",
});

// ── SMALL HELPERS ──────────────────────────────────────────────────────────────────────────

const MS_ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function sameMembers(actual: readonly string[] | null, expected: readonly string[]): boolean {
  if (!actual) return false;
  const a = new Set(actual);
  const b = new Set(expected);
  if (a.size !== b.size) return false;
  for (const item of b) if (!a.has(item)) return false;
  return true;
}

function isAdmissibleEvidenceKind(kind: unknown): boolean {
  return (ADMISSIBLE_WIRING_EVIDENCE_KINDS as readonly string[]).includes(kind as string);
}

// ── WIRING READING CONSTRUCTOR ─────────────────────────────────────────────────────────────

export interface WiringEvidenceInput {
  kind: WiringEvidenceKind;
  /** Required for admissible kinds (a call site / a probe must be re-readable). */
  locator?: string | null;
  /** The probe's OWN boolean reading. Required for admissible kinds; ignored (forced false) for
   *  every other kind — that forcing is the AC5 mechanism, not a convenience. */
  observedWired?: boolean;
  reason?: string | null;
}

export function wiringReading(input: WiringEvidenceInput): WiringReading {
  const kind = input.kind;
  const locator = isNonEmptyString(input.locator) ? input.locator : null;
  if (!isAdmissibleEvidenceKind(kind)) {
    return {
      wired: false,
      state: "not-evaluated",
      evidenceKind: kind,
      evidenceLocator: locator,
      reason:
        isNonEmptyString(input.reason)
          ? input.reason
          : `evidence kind "${kind}" cannot establish wiring: task status, green gates and fixture/mock probes are all compatible with an unwired deployment`,
    };
  }
  if (locator === null) {
    return {
      wired: false,
      state: "not-evaluated",
      evidenceKind: kind,
      evidenceLocator: null,
      reason: `an admissible evidence kind (${kind}) without a re-readable locator is not a reading`,
    };
  }
  if (typeof input.observedWired !== "boolean") {
    return {
      wired: false,
      state: "not-evaluated",
      evidenceKind: kind,
      evidenceLocator: locator,
      reason: `the ${kind} at ${locator} produced no boolean reading`,
    };
  }
  return {
    wired: input.observedWired,
    state: input.observedWired ? "wired" : "unwired",
    evidenceKind: kind,
    evidenceLocator: locator,
    reason: isNonEmptyString(input.reason)
      ? input.reason
      : `${kind} at ${locator} read ${input.observedWired ? "wired" : "unwired"}`,
  };
}

// ── RECEIPT STATUS (derived, never declared) ───────────────────────────────────────────────

export function deriveReceiptStatus(receipt: Pick<CockpitReceipt, "contractVersion" | "projectionSchema" | "consumedViews" | "fieldCoverage" | "deployedEntrypoint" | "submitPort" | "failures" | "notEvaluated">): ReceiptStatus {
  if (Array.isArray(receipt.failures) && receipt.failures.length > 0) return "failed";
  if (Array.isArray(receipt.notEvaluated) && receipt.notEvaluated.length > 0) return "not-evaluated";
  if (receipt.contractVersion !== COCKPIT_HANDOFF_CONTRACT_VERSION) return "not-evaluated";
  if (receipt.projectionSchema !== HANDOFF_PROJECTION_SCHEMA) return "not-evaluated";
  if (!Array.isArray(receipt.consumedViews) || receipt.consumedViews.length === 0) return "not-evaluated";
  const coverage = Array.isArray(receipt.fieldCoverage) ? receipt.fieldCoverage : [];
  if (coverage.length === 0) return "not-evaluated";
  for (const entry of coverage) {
    if (!isPlainObject(entry) || entry.state !== "covered") return "not-evaluated";
  }
  for (const surface of WIRING_SURFACES) {
    const reading = (receipt as Record<string, unknown>)[surface];
    if (!isPlainObject(reading)) return "not-evaluated";
    if (reading.state !== "wired" || reading.wired !== true) return "not-evaluated";
  }
  return "pass";
}

// ── RECEIPT CONSTRUCTOR ───────────────────────────────────────────────────────────────────

export interface CreateCockpitReceiptInput {
  consumer?: Partial<ReceiptConsumer>;
  /** Defaults to the current contract version. An EXPLICIT other value is allowed (a receipt must
   *  be able to record that it consumed an older version); such a receipt can never derive `pass`. */
  contractVersion?: string | null;
  projectionSchema?: string | null;
  emittedAt: string;
  consumedViews: string[];
  fieldCoverage: ReceiptFieldCoverage[];
  deployedEntrypoint: WiringReading;
  submitPort: WiringReading;
  failures?: string[];
  notEvaluated?: string[];
}

export function createCockpitReceipt(input: CreateCockpitReceiptInput): CockpitReceipt {
  const contractVersion = isNonEmptyString(input.contractVersion) ? input.contractVersion : COCKPIT_HANDOFF_CONTRACT_VERSION;
  const projectionSchema = isNonEmptyString(input.projectionSchema) ? input.projectionSchema : HANDOFF_PROJECTION_SCHEMA;
  const consumedViews = Array.isArray(input.consumedViews) ? [...input.consumedViews] : [];
  const fieldCoverage = Array.isArray(input.fieldCoverage) ? input.fieldCoverage.map((entry) => ({ ...entry })) : [];
  const failures = Array.isArray(input.failures) ? [...input.failures] : [];
  const notEvaluated = Array.isArray(input.notEvaluated) ? [...input.notEvaluated] : [];
  const draft = {
    receiptSchema: COCKPIT_RECEIPT_SCHEMA_VERSION,
    contractVersion,
    projectionSchema,
    consumer: {
      repo: isNonEmptyString(input.consumer?.repo) ? input.consumer.repo : HANDOFF_EXTERNAL_OWNERSHIP.consumerRepo,
      entrypoint: isNonEmptyString(input.consumer?.entrypoint) ? input.consumer.entrypoint : "not-reported",
    },
    emittedAt: input.emittedAt,
    consumedViews,
    fieldCoverage,
    deployedEntrypoint: input.deployedEntrypoint,
    submitPort: input.submitPort,
    failures,
    notEvaluated,
  };
  // status is DERIVED from the readings above — a caller cannot pass `status: "pass"` in.
  return { ...draft, status: deriveReceiptStatus(draft) } as CockpitReceipt;
}

// ── RECEIPT VALIDATION ────────────────────────────────────────────────────────────────────

export interface HandoffIssue {
  code: HandoffErrorCode;
  path: string;
  detail: string;
}

export interface CockpitReceiptValidation {
  ok: boolean;
  issues: HandoffIssue[];
  /** The status the receipt's OWN readings imply. null when the shape is too broken to derive. */
  derivedStatus: ReceiptStatus | null;
}

export function validateCockpitReceipt(value: unknown): CockpitReceiptValidation {
  const issues: HandoffIssue[] = [];
  const fail = (code: HandoffErrorCode, path: string, detail: string): void => {
    issues.push({ code, path, detail });
  };
  if (!isPlainObject(value)) {
    fail("RECEIPT_NOT_OBJECT", "$", "a receipt must be a JSON object");
    return { ok: false, issues, derivedStatus: null };
  }
  const receipt = value as Record<string, unknown>;

  for (const key of RECEIPT_REQUIRED_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(receipt, key)) {
      fail("RECEIPT_NOT_OBJECT", `$.${key}`, `required receipt key "${key}" is absent (absence is not a value)`);
    }
  }

  if (receipt.receiptSchema !== COCKPIT_RECEIPT_SCHEMA_VERSION) {
    fail("RECEIPT_SCHEMA_UNSUPPORTED", "$.receiptSchema", `expected "${COCKPIT_RECEIPT_SCHEMA_VERSION}", got ${JSON.stringify(receipt.receiptSchema)}`);
  }
  if (receipt.contractVersion !== COCKPIT_HANDOFF_CONTRACT_VERSION) {
    fail("RECEIPT_CONTRACT_VERSION_UNSUPPORTED", "$.contractVersion", `expected "${COCKPIT_HANDOFF_CONTRACT_VERSION}", got ${JSON.stringify(receipt.contractVersion)}`);
  }
  if (receipt.projectionSchema !== HANDOFF_PROJECTION_SCHEMA) {
    fail("RECEIPT_PROJECTION_VERSION_UNSUPPORTED", "$.projectionSchema", `expected "${HANDOFF_PROJECTION_SCHEMA}", got ${JSON.stringify(receipt.projectionSchema)}`);
  }
  if (typeof receipt.emittedAt !== "string" || !MS_ISO_UTC.test(receipt.emittedAt)) {
    fail("RECEIPT_TIMESTAMP_INVALID", "$.emittedAt", `emittedAt must be a millisecond ISO-8601 UTC literal, got ${JSON.stringify(receipt.emittedAt)}`);
  }
  if (!isPlainObject(receipt.consumer) || !isNonEmptyString((receipt.consumer as Record<string, unknown>).repo)) {
    fail("RECEIPT_CONSUMER_INVALID", "$.consumer", "consumer.repo must name the consuming repository");
  }

  const views = asStringArray(receipt.consumedViews);
  if (!views) {
    fail("RECEIPT_VIEW_UNKNOWN", "$.consumedViews", "consumedViews must be an array of projection view names");
  } else {
    if (views.length === 0) fail("RECEIPT_VIEWS_EMPTY", "$.consumedViews", "a receipt that consumed nothing cannot be judged");
    for (const view of views) {
      if (!(P.PROJECTION_VIEWS as readonly string[]).includes(view)) {
        fail("RECEIPT_VIEW_UNKNOWN", "$.consumedViews", `unknown projection view ${JSON.stringify(view)}`);
      }
    }
  }

  if (!Array.isArray(receipt.fieldCoverage)) {
    fail("RECEIPT_FIELD_UNKNOWN", "$.fieldCoverage", "fieldCoverage must be an array");
  } else {
    receipt.fieldCoverage.forEach((entry, index) => {
      const at = `$.fieldCoverage[${index}]`;
      if (!isPlainObject(entry)) {
        fail("RECEIPT_FIELD_UNKNOWN", at, "each fieldCoverage entry must be an object");
        return;
      }
      const field = (entry as Record<string, unknown>).field;
      if (typeof field !== "string" || !(P.PROJECTION_RESPONSE_KEYS as readonly string[]).includes(field)) {
        fail("RECEIPT_FIELD_UNKNOWN", `${at}.field`, `unknown projection response key ${JSON.stringify(field)}`);
      }
      const state = (entry as Record<string, unknown>).state;
      if (!(FIELD_COVERAGE_STATES as readonly string[]).includes(state as string)) {
        fail("RECEIPT_FIELD_STATE_UNKNOWN", `${at}.state`, `unknown coverage state ${JSON.stringify(state)}`);
      }
    });
  }

  for (const surface of WIRING_SURFACES) {
    validateWiringReading(receipt[surface], `$.${surface}`, fail);
  }

  if (!Array.isArray(receipt.failures) || !asStringArray(receipt.failures)) {
    fail("RECEIPT_NOT_OBJECT", "$.failures", "failures must be an array of strings");
  }
  if (!Array.isArray(receipt.notEvaluated) || !asStringArray(receipt.notEvaluated)) {
    fail("RECEIPT_NOT_OBJECT", "$.notEvaluated", "notEvaluated must be an array of strings");
  }

  const status = receipt.status;
  if (!(RECEIPT_STATUSES as readonly string[]).includes(status as string)) {
    fail("RECEIPT_STATUS_UNKNOWN", "$.status", `unknown receipt status ${JSON.stringify(status)}; expected one of ${RECEIPT_STATUSES.join("/")}`);
  }

  let derivedStatus: ReceiptStatus | null = null;
  try {
    derivedStatus = deriveReceiptStatus(receipt as unknown as CockpitReceipt);
  } catch {
    derivedStatus = null;
  }
  if (
    (RECEIPT_STATUSES as readonly string[]).includes(status as string) &&
    derivedStatus !== null &&
    status !== derivedStatus
  ) {
    // THE AC5 GUARD IN ONE LINE: a receipt may not DECLARE an approval its own readings do not
    // imply — and `pass` is unreachable while either wiring surface is not `wired`.
    fail("RECEIPT_STATUS_MISDECLARED", "$.status", `declared ${JSON.stringify(status)} but the receipt's own readings derive ${JSON.stringify(derivedStatus)}`);
  }

  return { ok: issues.length === 0, issues, derivedStatus };
}

function validateWiringReading(
  value: unknown,
  at: string,
  fail: (code: HandoffErrorCode, path: string, detail: string) => void,
): void {
  if (!isPlainObject(value)) {
    fail("RECEIPT_WIRING_STATE_UNKNOWN", at, "a wiring surface must be a reading object");
    return;
  }
  const reading = value as Record<string, unknown>;
  const state = reading.state;
  if (!(WIRING_STATES as readonly string[]).includes(state as string)) {
    fail("RECEIPT_WIRING_STATE_UNKNOWN", `${at}.state`, `unknown wiring state ${JSON.stringify(state)}; expected one of ${WIRING_STATES.join("/")}`);
  }
  const kind = reading.evidenceKind;
  if (!(WIRING_EVIDENCE_KINDS as readonly string[]).includes(kind as string)) {
    fail("RECEIPT_WIRING_EVIDENCE_UNKNOWN", `${at}.evidenceKind`, `unknown wiring evidence kind ${JSON.stringify(kind)}`);
  }
  if (reading.wired === true) {
    if (state !== "wired") {
      fail("RECEIPT_WIRING_CONTRADICTION", `${at}.wired`, "wired:true requires state:\"wired\"");
    }
    if (!isAdmissibleEvidenceKind(kind)) {
      fail(
        "RECEIPT_WIRING_EVIDENCE_NOT_ADMISSIBLE",
        `${at}.evidenceKind`,
        `wired:true cannot cite ${JSON.stringify(kind)} — admissible kinds are ${ADMISSIBLE_WIRING_EVIDENCE_KINDS.join("/")}`,
      );
    }
    if (!isNonEmptyString(reading.evidenceLocator)) {
      fail("RECEIPT_WIRING_EVIDENCE_NOT_ADMISSIBLE", `${at}.evidenceLocator`, "wired:true requires a re-readable locator");
    }
  }
  if (reading.wired !== true && reading.wired !== false) {
    fail("RECEIPT_WIRING_CONTRADICTION", `${at}.wired`, "wired must be a boolean (three-valued state lives in `state`)");
  }
  if (!isNonEmptyString(reading.reason)) {
    fail("RECEIPT_WIRING_STATE_UNKNOWN", `${at}.reason`, "every wiring reading must state why it reads what it reads");
  }
}

// ── FIELD COVERAGE FROM A REAL PROJECTION ANSWER ───────────────────────────────────────────

/** The reading keys: present on every answer, but on a non-`ok` answer they hold SCAFFOLD values.
 *  Reporting them as `covered` is the "0 relations" defect in receipt form, so they read
 *  `not-evaluated` there. */
const READING_KEYS: readonly string[] = Object.freeze(
  P.PROJECTION_RESPONSE_KEYS.filter((key) => fieldRoleOf(key) === "reading"),
);

export function fieldCoverageFromProjection(result: P.ProjectionResult): ReceiptFieldCoverage[] {
  const ok = result.state === "ok";
  return P.PROJECTION_RESPONSE_KEYS.map((key) => {
    if (ok) return { field: key, state: "covered" as FieldCoverageState, note: null };
    if (READING_KEYS.includes(key)) {
      return {
        field: key,
        state: "not-evaluated" as FieldCoverageState,
        note: `projection state is ${result.state}; this key holds scaffold values, not a reading`,
      };
    }
    return { field: key, state: "covered" as FieldCoverageState, note: null };
  });
}

// ── THE CONTRACT DOCUMENT ─────────────────────────────────────────────────────────────────

export interface CockpitHandoffContract {
  contractVersion: string;
  producer: { repo: "quay"; module: string; authority: string };
  consumer: typeof HANDOFF_EXTERNAL_OWNERSHIP;
  endpoints: readonly HandoffEndpoint[];
  fields: readonly HandoffFieldSemantics[];
  states: { projection: readonly string[]; receipt: readonly string[]; wiring: readonly string[] };
  refusals: readonly string[];
  compatibility: { contractVersion: string; projectionSchema: string; policies: readonly CompatibilityPolicyRule[] };
  receiptSchema: typeof RECEIPT_SCHEMA;
  wiringRules: typeof WIRING_RULES;
  independence: { crossProjectDependencyEdges: readonly string[]; statement: string };
  authority: { writes: readonly string[]; createsExternalTasks: false; runsExternalServices: false };
}

export function describeCockpitHandoff(): CockpitHandoffContract {
  return {
    contractVersion: COCKPIT_HANDOFF_CONTRACT_VERSION,
    producer: {
      repo: "quay",
      module: "packages/quay/src/semantic/graph/cockpit-contract.ts",
      authority: "packages/quay/src/semantic/graph/graph-projection.ts (the projection this contract hands off)",
    },
    consumer: HANDOFF_EXTERNAL_OWNERSHIP,
    endpoints: HANDOFF_ENDPOINTS,
    fields: HANDOFF_FIELD_SEMANTICS,
    states: {
      projection: P.PROJECTION_STATES,
      receipt: RECEIPT_STATUSES,
      wiring: WIRING_STATES,
    },
    refusals: P.PROJECTION_REFUSAL_CODES,
    compatibility: {
      contractVersion: COCKPIT_HANDOFF_CONTRACT_VERSION,
      projectionSchema: HANDOFF_PROJECTION_SCHEMA,
      policies: HANDOFF_COMPATIBILITY_POLICIES,
    },
    receiptSchema: RECEIPT_SCHEMA,
    wiringRules: WIRING_RULES,
    independence: {
      crossProjectDependencyEdges: [],
      statement:
        "there is no Quay -> ClaudeCodeUI blocking edge and no ClaudeCodeUI -> Quay blocking edge; HANDOFF_EXTERNAL_OWNERSHIP is metadata, and a Fast Track may proceed or stall without changing any Quay task's readiness",
    },
    authority: {
      writes: [],
      createsExternalTasks: false,
      runsExternalServices: false,
    },
  };
}

// ── CONTRACT VALIDATION ───────────────────────────────────────────────────────────────────

export interface HandoffContractValidation {
  ok: boolean;
  issues: HandoffIssue[];
}

export function validateHandoffContract(value: unknown): HandoffContractValidation {
  const issues: HandoffIssue[] = [];
  const fail = (code: HandoffErrorCode, path: string, detail: string): void => {
    issues.push({ code, path, detail });
  };
  if (!isPlainObject(value)) {
    fail("HANDOFF_NOT_OBJECT", "$", "a handoff contract must be a JSON object");
    return { ok: false, issues };
  }
  const doc = value as Record<string, unknown>;

  for (const section of [
    "contractVersion",
    "producer",
    "consumer",
    "endpoints",
    "fields",
    "states",
    "refusals",
    "compatibility",
    "receiptSchema",
    "wiringRules",
    "independence",
    "authority",
  ]) {
    if (!Object.prototype.hasOwnProperty.call(doc, section)) {
      fail("HANDOFF_MISSING_SECTION", `$.${section}`, `required section "${section}" is absent`);
    }
  }

  if (doc.contractVersion !== COCKPIT_HANDOFF_CONTRACT_VERSION) {
    fail("HANDOFF_VERSION_UNSUPPORTED", "$.contractVersion", `expected "${COCKPIT_HANDOFF_CONTRACT_VERSION}", got ${JSON.stringify(doc.contractVersion)}`);
  }

  if (!isPlainObject(doc.producer) || doc.producer.repo !== "quay") {
    fail("HANDOFF_PRODUCER_INVALID", "$.producer", "producer.repo must be \"quay\"");
  }

  // AC2: ownership prose is part of the contract, not decoration — drift is refused.
  const consumer = doc.consumer;
  if (!isPlainObject(consumer)) {
    fail("HANDOFF_CONSUMER_OWNERSHIP_DRIFT", "$.consumer", "consumer ownership block is absent");
  } else {
    for (const key of ["consumerRepo", "taskCreation", "trigger", "acceptanceResponsibility", "blockingEdge"] as const) {
      if (consumer[key] !== HANDOFF_EXTERNAL_OWNERSHIP[key]) {
        fail("HANDOFF_CONSUMER_OWNERSHIP_DRIFT", `$.consumer.${key}`, `ownership statement drifted from HANDOFF_EXTERNAL_OWNERSHIP.${key}`);
      }
    }
  }

  if (!Array.isArray(doc.endpoints)) {
    fail("HANDOFF_SECTION_WRONG_TYPE", "$.endpoints", "endpoints must be an array");
  } else {
    const seen = new Set<string>();
    doc.endpoints.forEach((raw, index) => {
      const at = `$.endpoints[${index}]`;
      if (!isPlainObject(raw)) {
        fail("HANDOFF_ENDPOINT_INCOMPLETE", at, "an endpoint must be an object");
        return;
      }
      const endpoint = raw as Record<string, unknown>;
      if (!(HANDOFF_ENDPOINT_KINDS as readonly string[]).includes(endpoint.kind as string)) {
        fail("HANDOFF_ENDPOINT_UNKNOWN_KIND", `${at}.kind`, `unknown endpoint kind ${JSON.stringify(endpoint.kind)}`);
      }
      for (const field of ["id", "target", "module", "version", "returns", "note"] as const) {
        if (!isNonEmptyString(endpoint[field])) {
          fail("HANDOFF_ENDPOINT_INCOMPLETE", `${at}.${field}`, `endpoint ${field} must be a non-empty string`);
        }
      }
      if (isNonEmptyString(endpoint.id)) {
        if (seen.has(endpoint.id)) fail("HANDOFF_ENDPOINT_DUPLICATE_ID", `${at}.id`, `duplicate endpoint id ${endpoint.id}`);
        seen.add(endpoint.id);
      }
    });
  }

  if (!Array.isArray(doc.fields)) {
    fail("HANDOFF_SECTION_WRONG_TYPE", "$.fields", "fields must be an array");
  } else {
    const documented = new Set<string>();
    doc.fields.forEach((raw, index) => {
      const at = `$.fields[${index}]`;
      if (!isPlainObject(raw) || !isNonEmptyString(raw.key)) {
        fail("HANDOFF_FIELD_UNKNOWN", at, "each field entry must carry a key");
        return;
      }
      if (!(P.PROJECTION_RESPONSE_KEYS as readonly string[]).includes(raw.key)) {
        fail("HANDOFF_FIELD_UNKNOWN", `${at}.key`, `unknown projection response key ${JSON.stringify(raw.key)}`);
      }
      if (!isNonEmptyString(raw.meaning) || !isNonEmptyString(raw.consumerRule)) {
        fail("HANDOFF_FIELD_SEMANTICS_DRIFT", at, `field ${raw.key} must document both meaning and consumerRule`);
      }
      documented.add(raw.key);
    });
    for (const key of P.PROJECTION_RESPONSE_KEYS) {
      if (!documented.has(key)) {
        fail("HANDOFF_FIELD_SEMANTICS_DRIFT", "$.fields", `projection response key "${key}" is not documented by the handoff`);
      }
    }
  }

  if (!isPlainObject(doc.states)) {
    fail("HANDOFF_SECTION_WRONG_TYPE", "$.states", "states must be an object");
  } else {
    const states = doc.states as Record<string, unknown>;
    if (!sameMembers(asStringArray(states.projection), P.PROJECTION_STATES)) {
      fail("HANDOFF_STATE_VOCABULARY_DRIFT", "$.states.projection", `must equal PROJECTION_STATES (${P.PROJECTION_STATES.join("/")})`);
    }
    if (!sameMembers(asStringArray(states.receipt), RECEIPT_STATUSES)) {
      fail("HANDOFF_STATE_VOCABULARY_DRIFT", "$.states.receipt", `must equal RECEIPT_STATUSES (${RECEIPT_STATUSES.join("/")})`);
    }
    if (!sameMembers(asStringArray(states.wiring), WIRING_STATES)) {
      fail("HANDOFF_STATE_VOCABULARY_DRIFT", "$.states.wiring", `must equal WIRING_STATES (${WIRING_STATES.join("/")})`);
    }
  }

  if (!sameMembers(asStringArray(doc.refusals), P.PROJECTION_REFUSAL_CODES)) {
    fail("HANDOFF_REFUSAL_VOCABULARY_DRIFT", "$.refusals", "refusals must equal PROJECTION_REFUSAL_CODES (bidirectional)");
  }

  if (!isPlainObject(doc.compatibility)) {
    fail("HANDOFF_SECTION_WRONG_TYPE", "$.compatibility", "compatibility must be an object");
  } else {
    const compatibility = doc.compatibility as Record<string, unknown>;
    const policies = Array.isArray(compatibility.policies) ? compatibility.policies : null;
    const ids = policies
      ? policies.filter((rule) => isPlainObject(rule) && isNonEmptyString(rule.id)).map((rule) => (rule as Record<string, unknown>).id as string)
      : null;
    if (!sameMembers(ids, COMPATIBILITY_POLICIES)) {
      fail("HANDOFF_COMPATIBILITY_INCOMPLETE", "$.compatibility.policies", `policies must name exactly ${COMPATIBILITY_POLICIES.join("/")}`);
    }
    if (policies) {
      policies.forEach((rule, index) => {
        if (!isPlainObject(rule) || !isNonEmptyString(rule.rule)) {
          fail("HANDOFF_COMPATIBILITY_INCOMPLETE", `$.compatibility.policies[${index}]`, "each policy must carry a non-empty rule");
        }
      });
    }
  }

  const receiptSchema = doc.receiptSchema;
  if (!isPlainObject(receiptSchema)) {
    fail("HANDOFF_RECEIPT_SCHEMA_UNKNOWN", "$.receiptSchema", "receiptSchema block is absent");
  } else {
    if (receiptSchema.receiptSchema !== COCKPIT_RECEIPT_SCHEMA_VERSION) {
      fail("HANDOFF_RECEIPT_SCHEMA_UNKNOWN", "$.receiptSchema.receiptSchema", `expected "${COCKPIT_RECEIPT_SCHEMA_VERSION}"`);
    }
    if (!sameMembers(asStringArray(receiptSchema.requiredKeys), RECEIPT_REQUIRED_KEYS)) {
      fail("HANDOFF_RECEIPT_SCHEMA_UNKNOWN", "$.receiptSchema.requiredKeys", "requiredKeys must equal RECEIPT_REQUIRED_KEYS");
    }
  }

  const wiringRules = doc.wiringRules;
  if (!isPlainObject(wiringRules)) {
    fail("HANDOFF_WIRING_RULES_INCOMPLETE", "$.wiringRules", "wiringRules block is absent");
  } else {
    if (!sameMembers(asStringArray(wiringRules.surfaces), WIRING_SURFACES)) {
      fail("HANDOFF_WIRING_RULES_INCOMPLETE", "$.wiringRules.surfaces", "surfaces must equal WIRING_SURFACES");
    }
    if (!sameMembers(asStringArray(wiringRules.admissibleEvidenceKinds), ADMISSIBLE_WIRING_EVIDENCE_KINDS)) {
      fail("HANDOFF_WIRING_RULES_INCOMPLETE", "$.wiringRules.admissibleEvidenceKinds", "admissibleEvidenceKinds must equal ADMISSIBLE_WIRING_EVIDENCE_KINDS");
    }
  }

  return { ok: issues.length === 0, issues };
}

export function parseHandoffContract(text: unknown): HandoffContractValidation & { document: CockpitHandoffContract | null } {
  if (typeof text !== "string") {
    return { ok: false, issues: [{ code: "HANDOFF_NOT_OBJECT", path: "$", detail: "expected a JSON string" }], document: null };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return {
      ok: false,
      issues: [{ code: "HANDOFF_NOT_JSON", path: "$", detail: `input is not parseable JSON: ${(err as Error)?.message ?? "unknown"}` }],
      document: null,
    };
  }
  const validation = validateHandoffContract(parsed);
  return { ...validation, document: validation.ok ? (parsed as CockpitHandoffContract) : null };
}

// ── THE QUAY-SIDE MINIMAL CLIENT (AC4) ──────────────────────────────────────────────────────
// A client that reads a projection through the contract's documented entry and emits a receipt.
// It starts NO service, writes NOTHING outside its own receipt value, and never contacts the
// consumer. With no external deployment present it reports both wiring surfaces `not-evaluated`
// (evidence kind `none`), so its receipt CANNOT be `pass` — which is the honest answer here.

export const NO_DEPLOYMENT_REASON =
  "no ClaudeCodeUI deployment is present in this workspace: nothing was probed, so wiring is not-evaluated (a passing Fast Track or a green gate is not a probe)";

export interface MinimalCockpitClientInput {
  root: string;
  view?: P.ProjectionView;
  query?: Omit<P.ProjectionQuery, "view">;
  /** Verbatim; this module never reads a clock (two runs over equal inputs are byte-identical). */
  emittedAt: string;
  wiring?: { deployedEntrypoint?: WiringReading; submitPort?: WiringReading };
  consumer?: Partial<ReceiptConsumer>;
}

export interface MinimalCockpitClientResult {
  projection: P.ProjectionResult;
  receipt: CockpitReceipt;
  validation: CockpitReceiptValidation;
}

export function runMinimalCockpitClient(input: MinimalCockpitClientInput): MinimalCockpitClientResult {
  const view: P.ProjectionView = input.view ?? "timeline";
  const projection = P.projectView({ root: input.root, query: { ...(input.query ?? {}), view } });
  const notEvaluated: string[] = [];
  const failures: string[] = [];
  if (projection.state === "not-evaluated") {
    notEvaluated.push(`projection:not-evaluated:${projection.code ?? "no-code"}`);
  } else if (projection.state === "refused") {
    failures.push(`projection:refused:${projection.code ?? "no-code"}`);
  }
  const evidenceNone = { kind: "none" as WiringEvidenceKind, reason: NO_DEPLOYMENT_REASON };
  const deployedEntrypoint = input.wiring?.deployedEntrypoint ?? wiringReading(evidenceNone);
  const submitPort = input.wiring?.submitPort ?? wiringReading(evidenceNone);
  if (deployedEntrypoint.state !== "wired") notEvaluated.push("deployedEntrypoint:not-wired");
  if (submitPort.state !== "wired") notEvaluated.push("submitPort:not-wired");
  const receipt = createCockpitReceipt({
    consumer: input.consumer,
    emittedAt: input.emittedAt,
    consumedViews: [view],
    fieldCoverage: fieldCoverageFromProjection(projection),
    deployedEntrypoint,
    submitPort,
    failures,
    notEvaluated,
  });
  return { projection, receipt, validation: validateCockpitReceipt(receipt) };
}

// ── VOCABULARY AS DATA (the doc's `cockpit-handoff-facts` block is compared against this) ───

export const HANDOFF_DOC_FACTS = Object.freeze({
  contractVersion: COCKPIT_HANDOFF_CONTRACT_VERSION,
  receiptSchema: COCKPIT_RECEIPT_SCHEMA_VERSION,
  projectionSchema: HANDOFF_PROJECTION_SCHEMA,
  incrementalSchema: HANDOFF_INCREMENTAL_SCHEMA,
  consumerRepo: HANDOFF_EXTERNAL_OWNERSHIP.consumerRepo,
  blockingEdge: HANDOFF_EXTERNAL_OWNERSHIP.blockingEdge,
  endpointCount: String(HANDOFF_ENDPOINTS.length),
  fieldCount: String(HANDOFF_FIELD_SEMANTICS.length),
  refusalCount: String(P.PROJECTION_REFUSAL_CODES.length),
  receiptStatuses: RECEIPT_STATUSES.join("|"),
  wiringStates: WIRING_STATES.join("|"),
  admissibleEvidenceKinds: ADMISSIBLE_WIRING_EVIDENCE_KINDS.join("|"),
  nonEvidenceKinds: WIRING_RULES.nonEvidenceKinds.join("|"),
});
