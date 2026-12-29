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
  DEFAULT_ANALYSIS_KIND,
  describeDomainContract,
  validateCapabilitiesDocument,
  type AnalysisKind,
  type CapabilityDocument,
  type CapabilityKind,
  type CapabilitySource,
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
      operations: analyzer.operations.map((operation) => ({ ...operation })),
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
