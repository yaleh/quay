// domain-history/capabilities.ts — the ZERO-MODEL capability probe for the report service
// (GOAL-932 / AC-1101, Plan 4; task gap-domain-history-contract-capabilities).
//
// ── WHAT IT ANSWERS ──────────────────────────────────────────────────────────────────────────────
// 「这个 quay 到底能对领域历史做什么，而哪些还只是合同？」 — as ONE machine-readable document, built
// from the SHIPPING registries, with no model call, no run initialisation and no latest-pointer
// write. `quay report capabilities --json` is a thin CLI projection of `buildCapabilitiesDocument`.
//
// ── THE THREE PROPERTIES THAT MAKE IT A READING RATHER THAN ADVERTISING ─────────────────────────
//  1. DERIVED, NEVER RETYPED. `kinds` comes from the analyzer registry and every source row from
//     the fact-source registry (`describeFactSources`), and the `contract` block is
//     `describeDomainContract()`. There is no second list of 「what we support」 in this file, so the
//     contract stage CANNOT advertise a collector it does not have — it would have to register one.
//  2. HONEST BY DEFAULT. The shipped fact-source registry holds no collectors, so every family
//     reads `unimported`; the shipped domain-history analyzer advertises `contract-validate` /
//     `capabilities` as implemented and `run` / `publish` as `unsupported`. A consumer therefore
//     cannot read 「合同可用」 as 「生成器可用」 (the failure Q1 exists to prevent).
//  3. ZERO SIDE EFFECTS. This module imports the contract and the registry leaves only. It does not
//     import the report service, the run store, the model host or the provider layer — so there is
//     no code path from here to a model call or a `.quay/reports/` write. ⛔ The declaration below
//     (`sideEffects`) is NOT the evidence for that claim (硬规则 4: a value that structurally cannot
//     be false proves nothing); the evidence is the probe's own subprocess arm, which runs the CLI
//     with an empty PATH and sentinel binaries that never fire, and diffs the workspace tree.
//
// ── UNKNOWN KIND IS REFUSED BY NAME (Plan 1/4) ─────────────────────────────────────────────────
// `--kind <k>` ADDRESSES one kind. A kind outside the contract vocabulary is `unknown-kind`; a
// contract kind nothing registered is `unregistered-kind`. Both are nonzero, named refusals with a
// machine-readable `code` — ⛔ never a document with an empty `kinds` array (which is exactly the
// shape a consumer would read as 「没有能力」 instead of 「问错了」).

import {
  DOMAIN_HISTORY_CAPABILITIES_SCHEMA,
  DOMAIN_HISTORY_CONTRACT_VERSION,
  DOMAIN_HISTORY_PRODUCER_VERSION,
  DOMAIN_HISTORY_SCHEMA,
  DEFAULT_ANALYSIS_KIND,
  SOURCE_KINDS,
  describeDomainContract,
  validateCapabilitiesDocument,
  type AnalysisKind,
  type CapabilityDocument,
  type CapabilityKind,
  type CapabilityOperation,
  type CapabilitySource,
  type SourceKind,
  type SourceState,
} from "./contract.ts";
import {
  describeFactSources,
  dispatchAnalyzer,
  shippingAnalyzerRegistry,
  shippingFactSourceRegistry,
  type AnalyzerRegistry,
  type FactSourceRegistry,
  type RegistryRefusal,
} from "./registry.ts";
import { describeQuerySurface } from "./query.ts";

/** Why the probe could not answer. Both codes are refusals, not readings. */
export interface CapabilityRefusal {
  ok: false;
  code: "unknown-kind" | "unregistered-kind" | "capability-document-invalid";
  /** The kind the caller named (echoed verbatim so a typo is visible). */
  kind: string | null;
  reason: string;
  supportedKinds: string[];
}

export type CapabilityProbeResult =
  | { ok: true; document: CapabilityDocument }
  | CapabilityRefusal;

/** The note attached to a source row whose family ships WITHOUT a collector. The wording names the
 *  cohort boundary explicitly: 「合同已定义，采集器未接入」. */
function unregisteredSourceNote(source: string): string {
  return `${source}: the contract defines this family, but NO collector ships in the contract stage — the reading is \`unimported\` (「存在但未接入」), which is not \`evaluated-zero\` (「采集了，零条」) and not \`unsupported\` (「永不采集」).`;
}

function sourceRows(factSources: FactSourceRegistry): CapabilitySource[] {
  return describeFactSources(factSources).map((row) => ({
    source: row.source,
    state: row.state as SourceState,
    registrationId: row.registrationId,
    note: row.registrationId === null
      ? unregisteredSourceNote(row.source)
      : `registered as ${row.registrationId} with declared state ${row.state}`,
  }));
}

/** The read-surface operations a kind exposes, derived from the schema it publishes. A kind that
 *  does not publish the domain report carries NONE of them (⛔ never a green empty advertisement). */
function querySurfaceOperations(schema: unknown): CapabilityOperation[] {
  if (schema !== DOMAIN_HISTORY_SCHEMA) return [];
  return [
    {
      operation: "query",
      state: "implemented",
      note: "`report query --kind domain-history` pages typed task/theme/member/relation/development/open-item/fact/evidence selections out of ONE immutable report, with a cursor bound to the report's bytes and the caller's normalized query (`semantic/domain-history/query.ts`). ⛔ It reads no store and generates nothing.",
    },
    {
      operation: "evidence",
      state: "implemented",
      note: "`report evidence --kind domain-history --evidence <id>` returns the FROZEN raw source spans a report cites, re-verifying rawHash/excerptHash against the approved snapshot bound to the run. A missing/corrupt frozen byte, an unsafe locator or a substituted snapshot is a NAMED nonpass — ⛔ never today's worktree standing in for the frozen source.",
    },
  ];
}

/**
 * Build the capability document.
 *
 * Pure: no I/O, no clock, no environment. `factSources` / `analyzers` are injectable so a test can
 * prove the document is DERIVED (register a leaf into a fresh registry and the advertisement
 * follows) instead of trusting a hardcoded table.
 */
export function buildCapabilitiesDocument(
  options: { kind?: string | null; factSources?: FactSourceRegistry; analyzers?: AnalyzerRegistry } = {},
): CapabilityProbeResult {
  const factSources = options.factSources ?? shippingFactSourceRegistry();
  const analyzers = options.analyzers ?? shippingAnalyzerRegistry();
  const requested = options.kind ?? null;

  if (requested !== null) {
    const dispatched = dispatchAnalyzer(analyzers, requested);
    if (!dispatched.ok) {
      // Cast: this repo's tsconfig is `strict:false` (`strictNullChecks:false`), where a boolean
      // discriminant does not narrow a union; the runtime check is the ordinary one.
      const refusal = dispatched as RegistryRefusal;
      return {
        ok: false,
        code: refusal.code === "unknown-kind" ? "unknown-kind" : "unregistered-kind",
        kind: requested,
        reason: refusal.reason,
        supportedKinds: [...analyzers.analyzers.keys()],
      };
    }
  }

  const rows = sourceRows(factSources);
  const kinds: CapabilityKind[] = [];
  // The DEFAULT kind leads the list (the validator pins kinds[0] === defaultKind): the legacy
  // claims report is what an unaddressed caller gets, and the domain kind must never displace it.
  const ordered = [...analyzers.analyzers.keys()].sort((a, b) =>
    a === DEFAULT_ANALYSIS_KIND ? -1 : b === DEFAULT_ANALYSIS_KIND ? 1 : a.localeCompare(b),
  );
  for (const kind of ordered) {
    const dispatched = dispatchAnalyzer(analyzers, kind);
    if (!dispatched.ok) continue;
    const analyzer = dispatched.analyzer;
    kinds.push({
      kind,
      schema: analyzer.schema,
      isDefault: kind === DEFAULT_ANALYSIS_KIND,
      state: analyzer.state,
      registrationId: analyzer.registrationId,
      // ── THE READ SURFACE'S OPERATIONS (AC-1107) ────────────────────────────────────────────
      // A kind that publishes the DOMAIN REPORT schema is queryable by contract: the reader in
      // `query.ts` reads exactly that document. The two operations are therefore DERIVED from the
      // registered schema (⛔ never a per-kind retyped list), and they are added HERE — the module
      // that owns the capability document — rather than into the analyzer registration, because
      // they are operations of the READ surface, not of the analyzer that writes the artifact.
      operations: [...analyzer.operations, ...querySurfaceOperations(analyzer.schema)].map((operation) => ({ ...operation })),
      sources: rows.map((row) => ({ ...row })),
    });
  }

  const document: CapabilityDocument = {
    schema: DOMAIN_HISTORY_CAPABILITIES_SCHEMA,
    command: "report capabilities",
    contractVersion: DOMAIN_HISTORY_CONTRACT_VERSION,
    producerVersion: DOMAIN_HISTORY_PRODUCER_VERSION,
    evaluated: true,
    defaultKind: DEFAULT_ANALYSIS_KIND,
    requestedKind: requested !== null && kinds.some((k) => k.kind === requested) ? (requested as AnalysisKind) : null,
    kinds,
    contract: describeDomainContract(),
    sideEffects: { modelCalls: "none", runWrites: "none", latestWrites: "none" },
  };

  // Self-check: a producer that emits a document its own validator refuses is a bug, and it must
  // be visible as a NAMED invalid document rather than published as a green probe.
  const validated = validateCapabilitiesDocument(document);
  if (!validated.ok) {
    return {
      ok: false,
      code: "capability-document-invalid",
      kind: requested,
      reason: validated.issues.map((i) => `${i.code} at ${i.path || "<root>"}: ${i.message}`).join("; "),
      supportedKinds: [...analyzers.analyzers.keys()],
    };
  }
  return { ok: true, document: validated.value };
}

/** ONE source family's state in the task-only interim slice. */
export interface TaskOnlyFamilyReading {
  source: SourceKind;
  /** `evaluated` for the family actually read; `not-collected` for the ones that are not. */
  reading: "evaluated" | "not-collected";
  /** The state a report may carry for it. `not-collected` ⇔ `unimported` (⛔ never `evaluated-zero`). */
  state: SourceState;
  note: string;
}

export interface TaskOnlyScopeReading {
  schema: "quay-task-only-scope/v1";
  scope: "task-only-interim";
  /** The ONE family this slice collects. */
  evaluatedFamilies: SourceKind[];
  families: TaskOnlyFamilyReading[];
  /** ⛔ A task-only slice is NOT evidence that the whole goal is met. */
  fullGoalEstablished: false;
  reason: string;
}

export type TaskOnlyScopeResult =
  | { ok: true; reading: TaskOnlyScopeReading }
  | { ok: false; code: "unknown-source" | "not-collected-family-claimed"; reason: string };

/**
 * THE TASK-ONLY DECLARATION, derived from the CONTRACT's own source vocabulary.
 *
 * This is the surface a consumer (or a CLI) reads instead of inferring the boundary from an absence:
 * the analysis reads `task`, and every other family is `not-collected` with the state `unimported`.
 * 硬规则 3: 「未采集」 is a different reading from 「采集了零条」 (`evaluated-zero`), so a caller must not
 * be able to turn this document into full-goal evidence.
 *
 * ⛔ It deliberately does NOT widen `buildCapabilitiesDocument`: the SHIPPING analyzer registry still
 * carries no domain generator (`run: unsupported`), because a task-only adapter needs an approved
 * artifact + recorded replies and is registered BY ITS CALLER. This function advertises the SCOPE of
 * that slice, never a shipped capability.
 */
export function taskOnlyScopeReading(options: {
  evaluatedFamilies?: readonly string[];
  reason?: string;
} = {}): TaskOnlyScopeResult {
  const evaluated = Array.isArray(options.evaluatedFamilies) ? options.evaluatedFamilies : ["task"];
  for (const family of evaluated) {
    if (!(SOURCE_KINDS as readonly string[]).includes(family)) {
      return { ok: false, code: "unknown-source", reason: `${JSON.stringify(family)} is not a contract source family (${JSON.stringify(SOURCE_KINDS)})` };
    }
    if (family !== "task") {
      return {
        ok: false,
        code: "not-collected-family-claimed",
        reason: `${JSON.stringify(family)} is NOT collected by the task-only interim slice — advertising it as evaluated would turn 「未采集」 into a capability`,
      };
    }
  }
  const families: TaskOnlyFamilyReading[] = SOURCE_KINDS.map((source) =>
    source === "task"
      ? { source, reading: "evaluated", state: "evaluated-nonzero" as SourceState, note: "the frozen task store is the ONE family this slice reads" }
      : {
          source,
          reading: "not-collected",
          state: "unimported" as SourceState,
          note: `${source}: no collector ships in the task-only interim slice — \`unimported\` (「存在但未接入」), never \`evaluated-zero\``,
        },
  );
  return {
    ok: true,
    reading: {
      schema: "quay-task-only-scope/v1",
      scope: "task-only-interim",
      evaluatedFamilies: ["task"],
      families,
      fullGoalEstablished: false,
      reason:
        options.reason ??
        "the task-only slice reads the frozen task store; goal/commit/event/attempt/session-ref are uncollected, so a task-only success cannot establish full-goal completion",
    },
  };
}

/** The human-readable projection (⛔ never a second source of truth: it renders the SAME document,
 *  so a `--json` reader and a text reader cannot be told different stories). */
export function renderCapabilitiesText(document: CapabilityDocument): string {
  const lines: string[] = [];
  lines.push(`quay report capabilities — contract ${document.contractVersion} (producer ${document.producerVersion})`);
  lines.push(`  default kind: ${document.defaultKind}${document.requestedKind ? ` · addressed: ${document.requestedKind}` : ""}`);
  lines.push(`  side effects: model=${document.sideEffects.modelCalls} run-writes=${document.sideEffects.runWrites} latest-writes=${document.sideEffects.latestWrites}`);
  for (const kind of document.kinds) {
    lines.push("");
    lines.push(`${kind.kind}${kind.isDefault ? " (default)" : ""} — ${kind.state}, schema ${kind.schema}`);
    for (const operation of kind.operations) {
      lines.push(`  ${operation.state.padEnd(11)} ${operation.operation.padEnd(17)} ${operation.note}`);
    }
    const sourceSummary = kind.sources.map((s) => `${s.source}=${s.state}`).join(" ");
    lines.push(`  sources: ${sourceSummary}`);
  }
  return lines.join("\n") + "\n";
}

// ── THE PUBLIC QUERY / EVIDENCE SURFACE (GOAL-932 / AC-1107) ───────────────────────────────
//
// `report query` and `report evidence` are READ surfaces over ONE immutable domain report. They are
// declared HERE, beside the capability probe, for the same reason every other capability is declared
// from a registry: a consumer must be able to ask 「这个 kind 有查询面吗」 WITHOUT parsing --help.
//
// ⛔ DERIVED, NOT RETYPED. A kind exposes the query surface iff the SHIPPING analyzer registry
// registers it with the domain report schema — the same schema `validateDomainReport` accepts. The
// query kinds/filters/commands come from `query.ts#describeQuerySurface`. So a kind that ships no
// domain artifact cannot be advertised as queryable, and adding a query kind cannot leave this
// declaration behind (it reads the constant).
//
// ⛔ It is NOT folded into `CapabilityDocument`: that document is a CLOSED-verb-key schema
// (`validateCapabilitiesDocument`), and widening it to carry a second surface would put a
// capability probe's shape at the mercy of a query feature. The `query`/`evidence` OPERATIONS still
// appear in `kinds[].operations`, where an operation belongs.

export const QUERY_SURFACE_SCHEMA = "quay-domain-history-query-surface-reading/v1";

export interface QuerySurfaceKind {
  kind: AnalysisKind;
  schema: string;
  /** Query kinds this analysis kind exposes (from `query.ts`, ⛔ never a copy). */
  queryKinds: string[];
  commands: string[];
  operations: string[];
}

export interface QuerySurfaceReading {
  schema: typeof QUERY_SURFACE_SCHEMA;
  /** Always true: this reading is built from registries, with no I/O, so it cannot be 「unknown」. */
  evaluated: true;
  kinds: QuerySurfaceKind[];
  /** Contract kinds that DO NOT expose a query surface, with the reason (a named absence, 硬规则 3). */
  unsupported: Array<{ kind: AnalysisKind; reason: string }>;
  orders: readonly string[];
  defaultPageSize: number;
  maxPageSize: number;
  evidenceRefusalCodes: readonly string[];
  queryRefusalCodes: readonly string[];
}

/**
 * Declare the public query/evidence surface, derived from the shipping registries.
 *
 * Pure: no I/O, no clock. `analyzers` is injectable so a test can prove the declaration FOLLOWS a
 * registration instead of trusting a hardcoded table.
 */
export function describeQuerySurfaceReading(options: { analyzers?: AnalyzerRegistry; surface?: ReturnType<typeof describeQuerySurface> } = {}): QuerySurfaceReading {
  const analyzers = options.analyzers ?? shippingAnalyzerRegistry();
  const surface = options.surface ?? describeQuerySurface();
  const kinds: QuerySurfaceKind[] = [];
  const unsupported: Array<{ kind: AnalysisKind; reason: string }> = [];
  for (const [kind, descriptor] of analyzers.analyzers) {
    if (descriptor.schema !== DOMAIN_HISTORY_SCHEMA) {
      unsupported.push({
        kind,
        reason: `kind ${JSON.stringify(kind)} publishes ${JSON.stringify(descriptor.schema)}; the public query surface reads a ${JSON.stringify(DOMAIN_HISTORY_SCHEMA)} document and nothing else`,
      });
      continue;
    }
    kinds.push({
      kind,
      schema: descriptor.schema,
      queryKinds: surface.queryKinds.map((row) => row.kind),
      commands: surface.commands.map((row) => row.command),
      // The operations this READ surface contributes to the kind's capability row — read from the
      // SAME derivation `buildCapabilitiesDocument` uses, so the two documents cannot disagree.
      operations: querySurfaceOperations(descriptor.schema).map((operation) => operation.operation),
    });
  }
  return {
    schema: QUERY_SURFACE_SCHEMA,
    evaluated: true,
    kinds,
    unsupported,
    orders: surface.orders,
    defaultPageSize: surface.defaultPageSize,
    maxPageSize: surface.maxPageSize,
    evidenceRefusalCodes: surface.evidenceRefusalCodes,
    queryRefusalCodes: surface.queryRefusalCodes,
  };
}

/** The text projection of the query surface — rendered from the SAME reading (⛔ no second list). */
export function renderQuerySurfaceText(reading: QuerySurfaceReading): string {
  const lines: string[] = [];
  lines.push(`  public query surface (${reading.schema})`);
  for (const kind of reading.kinds) {
    lines.push(`    ${kind.kind}: commands ${kind.commands.join(", ")} · query kinds ${kind.queryKinds.join(", ")}`);
    lines.push(`      operations ${kind.operations.join(", ")} · orders ${reading.orders.join("|")} · page size ${reading.defaultPageSize}..${reading.maxPageSize}`);
  }
  for (const row of reading.unsupported) lines.push(`    ${row.kind}: no query surface — ${row.reason}`);
  return lines.join("\n") + "\n";
}
