// domain-history/registry.ts — the NARROW registration seam for domain-history fact sources and
// analyzers (GOAL-932 / AC-1101, Plan 1).
//
// ── WHAT THIS IS, AND WHAT IT DELIBERATELY IS NOT ────────────────────────────────────────────────
// A LEAF with two tiny maps:
//   · FACT SOURCES  — one leaf per source family (`task`, `goal`, `commit`, `event`, `attempt`,
//                     `session-ref`), each able to produce ONE contract-shaped reading;
//   · ANALYZERS     — one descriptor per analysis kind (`report-claims`, `domain-history`), advertising
//                     what is actually implemented.
// Dispatch is a MAP LOOKUP. ⛔ There is no `switch (source)` anywhere in the contract module: adding
// a collector must be a REGISTRATION, not an edit to the central contract (that is the whole point
// of the seam, and the test that proves it registers a leaf from OUTSIDE this module and dispatches
// it). ⛔ This is NOT a general plugin framework: no loader, no directory scan, no manifest, no
// lifecycle. A registration is a value a caller passes in.
//
// ── WHY THE DEFAULT REGISTRY IS EMPTY-OF-COLLECTORS (and why that is the honest state) ──────────
// This task delivers the CONTRACT (AC-1101 / Q1). The collectors arrive in the later cohort tasks,
// so the shipping registry registers NO fact source and every source family is advertised as
// `unimported` — 「这一族存在，采集器尚未接入」, which is a different sentence from
// `evaluated-zero` (「采集了，一条也没有」) and from `unsupported` (「Quay 永不采集这一族」). The
// capability document is DERIVED from this registry, so the contract stage cannot advertise a
// collector it does not have: there is no second place to write such an advertisement.
//
// ── REFUSALS ARE NAMED (硬规则 3b) ──────────────────────────────────────────────────────────────
//   register:  unknown-source · duplicate-registration · malformed-registration
//   dispatch:  unregistered-source · unknown-source · reading-invalid
//   analyzer:  unknown-kind · unregistered-kind · duplicate-registration · malformed-registration
// A refusal is an OBJECT with a `code`, never a boolean and never `undefined`: 「没有登记」 and
// 「登记了的 leaf 返回了坏读数」 must never look the same to a caller.

import {
  ANALYSIS_KINDS,
  SOURCE_KINDS,
  SOURCE_STATES,
  EVALUATED_STATES,
  DEFAULT_ANALYSIS_KIND,
  DOMAIN_HISTORY_SCHEMA,
  type AnalysisKind,
  type CapabilityOperation,
  type SourceKind,
  type SourceState,
} from "./contract.ts";

// ── fact sources ────────────────────────────────────────────────────────────────────────────

/** What a collector is given. Deliberately small: a workspace scope, the analysis identity it is
 *  producing for, and the frozen selection's resolved ids. ⛔ No provider handle, no report
 *  service, no model — a collector reads its own family and returns a reading. */
export interface FactSourceInput {
  workspaceScope: string;
  analysisId: string;
  sourceHash: string | null;
  resolvedIds: string[];
}

/** ONE reading from one source family. The UNEVALUATED states (`absent`, `unsupported`,
 *  `unimported`, `read-failed`, `rotation`) carry `recordCount: null` (see
 *  `validateFactSourceReading`), so a leaf cannot return 0 for 「没采集」; `truncated` DOES carry the
 *  count of the records it read and keeps them. */
export interface FactSourceReading {
  source: SourceKind;
  state: SourceState;
  /** Retained records: `null` for UNEVALUATED states, an integer (`>= 0` when truncated) otherwise. */
  recordCount: number | null;
  /** How many records the leaf knows it did not include (⇔ `truncated`, then `> 0`). */
  omitted: number | null;
  diagnostics: string[];
  /** The items read (contract-shaped). Empty for every UNEVALUATED state; KEPT when truncated. */
  records: unknown[];
}

/** A registration. `registrationId` is the STABLE name a capability document cites. */
export interface FactSourceRegistration {
  source: SourceKind;
  registrationId: string;
  /** The state this leaf can produce. Usable as a capability advertisement BEFORE a run — a leaf
   *  that is `unimported` must say so here, not only at read time. */
  state: SourceState;
  collect: (input: FactSourceInput) => FactSourceReading;
}

export type RegistryRefusalCode =
  | "unknown-source"
  | "unknown-kind"
  | "duplicate-registration"
  | "malformed-registration"
  | "unregistered-source"
  | "unregistered-kind"
  | "reading-invalid";

/** A named refusal: `ok: false` + a closed code + the sentence a reader needs. */
export interface RegistryRefusal {
  ok: false;
  code: RegistryRefusalCode;
  subject: string;
  reason: string;
}

export interface RegistryOk {
  ok: true;
}

function refuse(code: RegistryRefusalCode, subject: string, reason: string): RegistryRefusal {
  return { ok: false, code, subject, reason };
}

/** A fact-source registry. A plain value — callers create their own and pass it in (the capability
 *  builder takes one, which is what lets a test prove the document is DERIVED, not hardcoded). */
export interface FactSourceRegistry {
  readonly kind: "quay-domain-history-fact-sources/v1";
  readonly sources: ReadonlyMap<SourceKind, FactSourceRegistration>;
}

export function createFactSourceRegistry(): FactSourceRegistry {
  return { kind: "quay-domain-history-fact-sources/v1", sources: new Map() };
}

function isKnownSource(value: unknown): value is SourceKind {
  return typeof value === "string" && (SOURCE_KINDS as readonly string[]).includes(value);
}

function isKnownSourceState(value: unknown): value is SourceState {
  return typeof value === "string" && (SOURCE_STATES as readonly string[]).includes(value);
}

/** Register a fact source. Duplicate / unknown / malformed registrations are NAMED refusals; a
 *  successful registration returns `{ok: true}` and nothing else. */
export function registerFactSource(registry: FactSourceRegistry, registration: unknown): RegistryOk | RegistryRefusal {
  if (typeof registration !== "object" || registration === null || Array.isArray(registration)) {
    return refuse("malformed-registration", "fact-source", "a fact-source registration must be an object {source, registrationId, state, collect}");
  }
  const candidate = registration as Partial<FactSourceRegistration>;
  if (typeof candidate.collect !== "function") {
    return refuse("malformed-registration", String(candidate.registrationId ?? "fact-source"), "collect must be a function — a registration without a collector advertises a capability it does not have");
  }
  if (typeof candidate.registrationId !== "string" || candidate.registrationId.trim() === "") {
    return refuse("malformed-registration", String(candidate.source ?? "fact-source"), "registrationId must be a non-empty string");
  }
  if (!isKnownSource(candidate.source)) {
    return refuse("unknown-source", String(candidate.source ?? "(missing)"), `source must be one of ${JSON.stringify(SOURCE_KINDS)} — an unlisted family has no contract vocabulary for its reading`);
  }
  if (!isKnownSourceState(candidate.state)) {
    return refuse("malformed-registration", candidate.registrationId, `state must be one of ${JSON.stringify(SOURCE_STATES)}`);
  }
  const map = registry.sources as Map<SourceKind, FactSourceRegistration>;
  if (map.has(candidate.source)) {
    return refuse("duplicate-registration", candidate.source, `a fact source for ${candidate.source} is already registered as ${JSON.stringify(map.get(candidate.source)!.registrationId)} — one family has ONE collector in a registry`);
  }
  map.set(candidate.source, candidate as FactSourceRegistration);
  return { ok: true };
}

/**
 * Validate a leaf's reading against the invariants the contract cannot afford to lose:
 *   1. the state rule — `evaluated-zero` ⇒ count 0 ∧ no records; `evaluated-nonzero` ⇒ count > 0;
 *      `truncated` ⇒ the records ARE returned, `recordCount` equals them, `omitted > 0`;
 *      every UNEVALUATED state ⇒ `recordCount === null` ∧ a named diagnostic ∧ NO records;
 *   2. the reading's `source` equals the registration's `source` (a leaf may not answer as another
 *      family — that would make the coverage table lie about where the data came from).
 */
export function validateFactSourceReading(
  registration: Pick<FactSourceRegistration, "source">,
  reading: unknown,
): { ok: true; reading: FactSourceReading } | RegistryRefusal {
  const refuseReading = (reason: string) => refuse("reading-invalid", registration.source, reason);
  if (typeof reading !== "object" || reading === null || Array.isArray(reading)) return refuseReading("a fact-source reading must be an object");
  const candidate = reading as Partial<FactSourceReading>;
  if (candidate.source !== registration.source) {
    return refuseReading(`the reading declares source ${JSON.stringify(candidate.source)} but was produced by the ${registration.source} registration`);
  }
  if (!isKnownSourceState(candidate.state)) return refuseReading(`state must be one of ${JSON.stringify(SOURCE_STATES)} (got ${JSON.stringify(candidate.state)})`);
  if (!Array.isArray(candidate.records)) return refuseReading("records must be an array");
  if (!Array.isArray(candidate.diagnostics) || candidate.diagnostics.some((d) => typeof d !== "string")) return refuseReading("diagnostics must be an array of strings");
  const state = candidate.state;
  const count = candidate.recordCount;
  const omitted = candidate.omitted;
  const records = candidate.records.length;
  if ((EVALUATED_STATES as readonly string[]).includes(state)) {
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) return refuseReading(`state=${state} requires an integer recordCount (got ${JSON.stringify(count)})`);
    if (state === "evaluated-zero" && count !== 0) return refuseReading("state=evaluated-zero requires recordCount === 0");
    if (state === "evaluated-nonzero" && count <= 0) return refuseReading("state=evaluated-nonzero requires recordCount > 0");
    if (records !== count) return refuseReading(`recordCount (${count}) disagrees with the number of records read (${records}) — the count IS the reading`);
    if (omitted !== null) return refuseReading("an EVALUATED reading omitted nothing (omitted belongs to truncated)");
  } else if (state === "truncated") {
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) return refuseReading(`state=truncated requires the integer count of RETAINED records (got ${JSON.stringify(count)})`);
    if (records !== count) return refuseReading(`recordCount (${count}) disagrees with the number of records returned (${records}) — a partial reading KEEPS what it read`);
    if (typeof omitted !== "number" || !Number.isInteger(omitted) || omitted <= 0) return refuseReading("state=truncated requires omitted > 0 — what was not read must be counted");
    if (candidate.diagnostics.length === 0) return refuseReading("state=truncated requires at least one named diagnostic (what stopped the read)");
  } else {
    if (count !== null) return refuseReading(`state=${state} requires recordCount=null (got ${JSON.stringify(count)}) — 未采集 不得携带一个计数值`);
    if (omitted !== null) return refuseReading(`state=${state} carries omitted=null (only truncated counts omissions)`);
    if (records !== 0) return refuseReading(`state=${state} requires NO records (got ${records}) — an UNEVALUATED source read nothing`);
    if (candidate.diagnostics.length === 0) return refuseReading(`state=${state} requires at least one named diagnostic`);
  }
  return { ok: true, reading: candidate as FactSourceReading };
}

/** The dispatch: a MAP LOOKUP, not a conditional chain. */
export function dispatchFactSource(
  registry: FactSourceRegistry,
  source: unknown,
  input: FactSourceInput,
): { ok: true; reading: FactSourceReading; registrationId: string } | RegistryRefusal {
  if (!isKnownSource(source)) {
    return refuse("unknown-source", String(source ?? "(missing)"), `source must be one of ${JSON.stringify(SOURCE_KINDS)}`);
  }
  const registration = registry.sources.get(source);
  if (!registration) {
    return refuse("unregistered-source", source, `no fact source is registered for ${source} in this registry — 「没有登记」 is not 「采集到零条」`);
  }
  let raw: unknown;
  try {
    raw = registration.collect(input);
  } catch (err) {
    return refuse("reading-invalid", source, `the ${registration.registrationId} collector threw: ${(err as Error)?.message ?? String(err)}`);
  }
  const checked = validateFactSourceReading(registration, raw);
  // ⚠️ The cast is load-bearing under this repo's tsconfig (`strict:false` ⇒ `strictNullChecks:false`),
  // where a boolean discriminant does NOT narrow a union. The check itself is the ordinary one.
  if (!checked.ok) return checked as RegistryRefusal;
  return { ok: true, reading: (checked as { ok: true; reading: FactSourceReading }).reading, registrationId: registration.registrationId };
}

/** What the collection surface can honestly say about one source family in this registry. */
export function describeFactSource(
  registry: FactSourceRegistry,
  source: SourceKind,
): { source: SourceKind; state: SourceState; registrationId: string | null } {
  const registration = registry.sources.get(source);
  return registration
    ? { source, state: registration.state, registrationId: registration.registrationId }
    : { source, state: "unimported", registrationId: null };
}

/** The source table the capability document projects. Order follows the contract's `SOURCE_KINDS`,
 *  so the advertisement and the vocabulary cannot disagree about the set. */
export function describeFactSources(registry: FactSourceRegistry): Array<{ source: SourceKind; state: SourceState; registrationId: string | null }> {
  return SOURCE_KINDS.map((source) => describeFactSource(registry, source));
}

// ── analyzers ───────────────────────────────────────────────────────────────────────────────

/** One analyzer descriptor. It does NOT hold the implementation (the shared report runtime owns
 *  execution — a later cohort task): it holds what a caller may honestly be told. */
export interface AnalyzerDescriptor {
  kind: AnalysisKind;
  registrationId: string;
  schema: string;
  state: "implemented" | "planned" | "unsupported";
  operations: CapabilityOperation[];
}

export interface AnalyzerRegistry {
  readonly kind: "quay-domain-history-analyzers/v1";
  readonly analyzers: ReadonlyMap<AnalysisKind, AnalyzerDescriptor>;
}

export function createAnalyzerRegistry(): AnalyzerRegistry {
  return { kind: "quay-domain-history-analyzers/v1", analyzers: new Map() };
}

function isKnownKind(value: unknown): value is AnalysisKind {
  return typeof value === "string" && (ANALYSIS_KINDS as readonly string[]).includes(value);
}

const OPERATION_STATES = ["implemented", "planned", "unsupported"] as const;

export function registerAnalyzer(registry: AnalyzerRegistry, descriptor: unknown): RegistryOk | RegistryRefusal {
  if (typeof descriptor !== "object" || descriptor === null || Array.isArray(descriptor)) {
    return refuse("malformed-registration", "analyzer", "an analyzer descriptor must be an object {kind, registrationId, schema, state, operations}");
  }
  const candidate = descriptor as Partial<AnalyzerDescriptor>;
  if (!isKnownKind(candidate.kind)) {
    return refuse("unknown-kind", String(candidate.kind ?? "(missing)"), `kind must be one of ${JSON.stringify(ANALYSIS_KINDS)} — an unlisted kind has no report contract`);
  }
  if (typeof candidate.registrationId !== "string" || candidate.registrationId.trim() === "") {
    return refuse("malformed-registration", candidate.kind, "registrationId must be a non-empty string");
  }
  if (!OPERATION_STATES.includes(candidate.state as (typeof OPERATION_STATES)[number])) {
    return refuse("malformed-registration", candidate.registrationId, `state must be one of ${JSON.stringify(OPERATION_STATES)}`);
  }
  if (!Array.isArray(candidate.operations) || candidate.operations.length === 0) {
    return refuse("malformed-registration", candidate.registrationId, "operations must be a non-empty array — a kind advertises what it can do");
  }
  for (const operation of candidate.operations) {
    if (typeof operation !== "object" || operation === null) return refuse("malformed-registration", candidate.registrationId, "every operation must be an object {operation, state, note}");
    if (typeof operation.operation !== "string" || operation.operation.trim() === "") return refuse("malformed-registration", candidate.registrationId, "every operation needs a name");
    if (!OPERATION_STATES.includes(operation.state as (typeof OPERATION_STATES)[number])) return refuse("malformed-registration", candidate.registrationId, `operation ${JSON.stringify(operation.operation)} has an unknown state ${JSON.stringify(operation.state)}`);
    if (typeof operation.note !== "string" || operation.note.trim() === "") return refuse("malformed-registration", candidate.registrationId, `operation ${JSON.stringify(operation.operation)} must state what it means`);
  }
  const map = registry.analyzers as Map<AnalysisKind, AnalyzerDescriptor>;
  if (map.has(candidate.kind)) {
    return refuse("duplicate-registration", candidate.kind, `an analyzer for ${candidate.kind} is already registered as ${JSON.stringify(map.get(candidate.kind)!.registrationId)}`);
  }
  map.set(candidate.kind, candidate as AnalyzerDescriptor);
  return { ok: true };
}

/** Address one analyzer by kind. `unknown-kind` (not a contract kind at all) and
 *  `unregistered-kind` (a contract kind nothing implements yet) are DIFFERENT refusals. */
export function dispatchAnalyzer(registry: AnalyzerRegistry, kind: unknown): { ok: true; analyzer: AnalyzerDescriptor } | RegistryRefusal {
  if (!isKnownKind(kind)) {
    return refuse("unknown-kind", String(kind ?? "(missing)"), `kind must be one of ${JSON.stringify(ANALYSIS_KINDS)}`);
  }
  const analyzer = registry.analyzers.get(kind);
  if (!analyzer) return refuse("unregistered-kind", kind, `no analyzer is registered for kind ${kind} — 「尚未实现」 is a named refusal, never an empty successful report`);
  return { ok: true, analyzer };
}

// ── the SHIPPING registries (contract stage) ────────────────────────────────────────────────

let shippingFactSources: FactSourceRegistry | null = null;
let shippingAnalyzers: AnalyzerRegistry | null = null;

/** The shipped fact-source registry: deliberately EMPTY of collectors at the contract stage. Every
 *  family therefore reads `unimported` (see `describeFactSource`), which is the honest reading —
 *  ⛔ not `evaluated-zero`, and ⛔ not a fabricated empty collector. */
export function shippingFactSourceRegistry(): FactSourceRegistry {
  if (!shippingFactSources) shippingFactSources = createFactSourceRegistry();
  return shippingFactSources;
}

/** The shipped analyzer registry: the LEGACY claims analyzer (default, already implemented by
 *  GOAL-920) plus the domain-history kind, which advertises its CONTRACT as implemented and its
 *  RUN/PUBLISH as unsupported until the shared-runtime and synthesis cohort tasks register them.
 *
 *  ⛔ The domain kind is NOT advertised as implemented: a contract-valid document is a product of
 *  validation, not of a generator, and a consumer must not be able to read 「合同可用」 as 「生成器
 *  可用」. */
export function shippingAnalyzerRegistry(): AnalyzerRegistry {
  if (shippingAnalyzers) return shippingAnalyzers;
  const registry = createAnalyzerRegistry();
  const claims: AnalyzerDescriptor = {
    kind: "report-claims",
    registrationId: "analyzer/claims-grounded-report/v1",
    schema: "quay-report/v1",
    state: "implemented",
    operations: [
      { operation: "run", state: "implemented", note: "GOAL-920's report run (deterministic claims path and the optional Claude map/reduce path) is the shipped default." },
      { operation: "validate", state: "implemented", note: "validateReport re-derives citations, versions, snapshot and freshness for a written claims report." },
      { operation: "publish", state: "implemented", note: "The write phase installs the immutable report and may move latest.json when eligibility holds." },
      { operation: "capabilities", state: "implemented", note: "This probe." },
    ],
  };
  const domain: AnalyzerDescriptor = {
    kind: "domain-history",
    registrationId: "analyzer/domain-history-contract/v1",
    schema: DOMAIN_HISTORY_SCHEMA,
    state: "planned",
    operations: [
      { operation: "contract-validate", state: "implemented", note: "validateDomainReport / validateCapabilitiesDocument / validateContractFixture ship with this contract." },
      { operation: "capabilities", state: "implemented", note: "This probe advertises the domain kind honestly (contract yes, generator no)." },
      // ── THE TASK-ONLY INTERIM GENERATOR (AC-1104) ──────────────────────────────────────────
      // A REAL capability, added as its OWN operation rather than by widening `run`: the shipped
      // generator reads ONE source family, and a consumer that read a `run:implemented` would take
      // it as 「the whole domain analysis runs」 — the capability lie `run`'s `unsupported` prevents.
      // It is reachable through the SAME `report run --kind domain-history` path (the runtime binds
      // it per run from an approved authority-aware artifact; the shards go through the configured
      // role's model transport, and a caller may inject a fake/recorded caller for zero live calls).
      { operation: "run-task-only", state: "implemented", note: "The interim domain synthesis ships: prompts/codec/global reduce behind the one report runtime, bound per run to an approved authority-aware artifact. Its SCOPE is decided by that artifact: a snapshot frozen WITHOUT a fact bundle reads `task` only (the five other families stay `unimported`), while a snapshot frozen WITH one carries `goal`/`commit`/`event`/`attempt`/`session-ref` as collected families. ⛔ Neither reading is full-goal acceptance evidence, and this registry still registers no collector — the fact collectors are bound per run (`facts.ts#collectDomainFacts`), so the capability document cannot advertise them." },
      { operation: "run", state: "unsupported", note: "No FULL domain-history generator ships — five of the six source families have no collector at this stage; a full run is refused by name, never answered with an empty report." },
      { operation: "publish", state: "unsupported", note: "A full domain report cannot be published before it can be generated; the task-only artifact is written by the shared runtime's own publication path." },
    ],
  };
  const claimsResult = registerAnalyzer(registry, claims);
  const domainResult = registerAnalyzer(registry, domain);
  // The two shipping descriptors are constants: a refusal here is a programming error, and it must
  // fail loudly at import rather than leave the capability document half-true.
  // (Cast: `strict:false` in this repo's tsconfig ⇒ a boolean discriminant does not narrow a union.)
  if (!claimsResult.ok) throw new Error(`shipping analyzer registry: ${(claimsResult as RegistryRefusal).code}: ${(claimsResult as RegistryRefusal).reason}`);
  if (!domainResult.ok) throw new Error(`shipping analyzer registry: ${(domainResult as RegistryRefusal).code}: ${(domainResult as RegistryRefusal).reason}`);
  shippingAnalyzers = registry;
  return registry;
}

/** The default kind (the legacy claims report), read from the contract — never retyped. */
export const DEFAULT_KIND: AnalysisKind = DEFAULT_ANALYSIS_KIND;
