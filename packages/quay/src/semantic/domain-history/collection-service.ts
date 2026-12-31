// semantic/domain-history/collection-service.ts — THE FACTFUL GENERATION SERVICE
// (task gap-domain-history-q8-offline-readiness, leg 4; GOAL-932, repairs AC-1105's delivery gap).
//
// ── THE MEASURED GAP THIS CLOSES ──────────────────────────────────────────────────────────────
// `facts.ts#collectDomainFacts` reads all five non-task families and `snapshot.ts` freezes them, but
// the PUBLIC generation path never called the collector: the Q8 producer froze a snapshot with NO
// facts, so the analyzer's prompts printed `unimported` for every family it had a collector for. The
// absence of a caller is not evidence that a collector is missing — the boundary had to be closed in
// ONE place the public path can reach, ⛔ not by a consumer-specific shortcut.
//
// ── WHAT IT IS ───────────────────────────────────────────────────────────────────────────────
// A ZERO-MODEL pipeline over the shipping leaves:
//
//   selection (the freeze's own rule) → collectDomainFacts → freeze ONE snapshot carrying them
//   → derive the analyzed plan → bind the Q2 report plan
//
// The fact bundle is collected over the SAME selection the snapshot freezes (`manifest.selection.
// resolvedIds`), which is what makes `verifyDomainHistorySnapshot`'s `facts-selection-mismatch` arm
// satisfiable at all. The selection is read from a FIRST freeze of the same rows — the shipping
// selection rule is the only definition of it (⛔ the service does not re-implement roots/closure).
//
// ⛔ It launches no model, writes no run and publishes nothing. `report plan --kind domain-history`
// is the public caller; a real evaluation is a separate, explicit step.
// ⛔ It re-implements no collector, no freeze rule and no planner budget.

import {
  FACT_FAMILIES,
  collectDomainFacts,
  type DomainFactContext,
  type DomainFactsBundle,
} from "./facts.ts";
import {
  DEFAULT_SNAPSHOT_REQUEST,
  bindPlanToSnapshot,
  domainSnapshotFrozenSource,
  freezeDomainHistorySnapshot,
  planFromFrozenSnapshot,
  type DomainHistorySnapshot,
  type SnapshotInputTask,
  type SnapshotRequest,
} from "./snapshot.ts";
import {
  DOMAIN_ANALYZER_KIND,
  resolveAnalyzerAdapter,
  type AnalyzerAnswerProtocol,
  type AnalyzerAdapterRegistry,
  type AnalyzerFrozenInput,
  type AnalyzerPlan,
  type AnalyzerPlannerBudget,
} from "./analyzer.ts";
import type { AuthorityCarrier } from "../carrier-types.ts";
import { workspaceScopeFor } from "../semantic-fingerprint.ts";

/** The five non-task families a factful generation is expected to carry, and the `task` family the
 *  snapshot itself reads. Named once so a coverage reading can be compared to it by a reader. */
export const GENERATION_FACT_FAMILIES = [...FACT_FAMILIES];

export interface DomainGenerationInput {
  root: string;
  provider: string | null;
  /** The ABI rows the Provider returned — the same rows a legacy plan would be built from. */
  tasks: SnapshotInputTask[];
  malformed?: Array<{ file: string; error: string }>;
  /** The authority carrier reading (`report-snapshot.ts#readAuthorityCarrier`), or `null` for a
   *  provider with no filesystem store. */
  carrier: AuthorityCarrier | null;
  request?: SnapshotRequest;
  reading?: { pages?: number | null; total?: number | null; paged?: boolean };
  tasksDir?: string | null;
  /** ⛔ `false` is the EXPLICIT task-only mode: no collector runs at all, and the frozen document is
   *  byte-for-byte the pre-AC-1105 shape (no `facts` key). A historical artifact must stay reachable. */
  facts?: boolean;
  /** Everything the collectors need beyond (root, scope, selection) — readers, page size, goal dir,
   *  commit limit, clock. ⛔ Never merged over the scope/selection: those are the snapshot's own. */
  factContext?: Omit<Partial<DomainFactContext>, "root" | "scope" | "selectedTaskIds">;
  /** The caller's planner budget (an ACCEPTED budget), ⛔ never an invented default. */
  budget?: Partial<AnalyzerPlannerBudget>;
  /** WHICH ANSWER CONTRACT the plan is DERIVED under (task
   *  gap-domain-history-compact-protocol-unreachable-on-run-path). Omitted ⇒ `"v4"`, the contract
   *  every existing artifact re-plans under. ⛔ It is not a cosmetic label: the protocol moves every
   *  shard's `promptHash` and therefore the plan FINGERPRINT, so a plan built without it cannot be
   *  executed as compact (the run's `handoff-plan-mismatch` would refuse it — by name, at prepare). */
  answerProtocol?: AnalyzerAnswerProtocol;
  now?: () => Date;
}

export type DomainGenerationResult =
  | {
      ok: true;
      snapshot: DomainHistorySnapshot;
      facts: DomainFactsBundle | null;
      frozenInput: AnalyzerFrozenInput;
      plan: AnalyzerPlan;
      /** The family states the analyzer's prompts will print, in the frozen order. */
      factFamilies: Array<{ source: string; state: string; records: number | null }>;
      /** WHICH PRODUCER CONTRACT this plan was derived under, read off the adapter that BUILT it
       *  (⛔ never re-stated from the input): the two version axes are what a run's cache identity
       *  and every attempt record is keyed on, so a plan that cannot name them cannot be handed
       *  over honestly. `answerProtocol` moves this triple TOGETHER (v4 ⇒ /prompt/v4 + /codec/v2). */
      identity: {
        registrationId: string;
        promptVersion: string;
        codecVersion: string;
        answerProtocol: AnalyzerAnswerProtocol;
      };
    }
  | {
      ok: false;
      stage: "freeze" | "facts" | "adapter" | "input" | "plan" | "bind";
      code: string;
      reason: string;
    };

/** Build the artifact the public domain run executes on, from ONE collection and ONE freeze. */
export function prepareDomainGeneration(
  registry: AnalyzerAdapterRegistry,
  input: DomainGenerationInput,
): DomainGenerationResult {
  const now = input.now ?? (() => new Date());
  const base = {
    root: input.root,
    provider: input.provider,
    tasks: input.tasks,
    malformed: input.malformed ?? [],
    carrier: input.carrier,
    request: { ...DEFAULT_SNAPSHOT_REQUEST, ...(input.request ?? {}) },
    reading: input.reading,
    tasksDir: input.tasksDir ?? null,
    now,
  };

  // ── 1. THE SELECTION, read from the shipping rule (freeze without facts) ─────────────────────
  // The probe carries no facts, so it is the pre-AC-1105 document; it is DISCARDED once its
  // selection is read. Two freezes of the SAME rows/request cannot select differently (the rows and
  // the rule are both inputs), so the final document's selection is this reading.
  const probe = freezeDomainHistorySnapshot({ ...base, facts: null });
  if (probe.ok !== true) return { ok: false, stage: "freeze", code: probe.code, reason: probe.reason };
  const selection = probe.snapshot.manifest.selection;
  const selectedTaskIds = Array.isArray(selection?.resolvedIds) ? [...selection.resolvedIds] : probe.snapshot.tasks.map((task) => task.taskId);

  // ── 2. THE FACTS, over THAT selection (or the explicit task-only mode) ──────────────────────
  let facts: DomainFactsBundle | null = null;
  if (input.facts !== false) {
    // ── THE OBSERVATION CUTOFF IS THE SNAPSHOT'S OWN ────────────────────────────────────────
    // A family that read records MUST name the instant it read through, or the frozen coverage row
    // cannot re-derive (`coverage-observed-through-missing`). The probe freeze already took that
    // instant, so facts are read through IT rather than left null.
    const observedThrough = typeof probe.snapshot.manifest.observedThrough === "string"
      ? probe.snapshot.manifest.observedThrough
      : typeof probe.snapshot.frozenAt === "string"
        ? probe.snapshot.frozenAt
        : null;
    try {
      facts = collectDomainFacts({
        root: input.root,
        scope: workspaceScopeFor(input.root),
        selectedTaskIds,
        observedThrough,
        ...(input.factContext ?? {}),
        now,
      });
    } catch (e) {
      // A collector that throws is a READ FAILURE, ⛔ never an empty family: the caller must not
      // proceed to freeze a corpus whose facts were silently dropped.
      return { ok: false, stage: "facts", code: "facts-collection-failed", reason: (e as Error)?.message ?? String(e) };
    }
  }

  // ── 3. THE FROZEN CORPUS (facts included in its content address) ────────────────────────────
  const frozen = freezeDomainHistorySnapshot({ ...base, facts });
  if (frozen.ok !== true) return { ok: false, stage: "freeze", code: frozen.code, reason: frozen.reason };
  const snapshot = frozen.snapshot;

  // ── 4. THE ANALYZED PLAN, from the artifact's OWN rows and facts ────────────────────────────
  const source = domainSnapshotFrozenSource(snapshot);
  // The protocol travels into the PER-RUN factory: the plan's shard hashes are a function of the
  // prompt bytes, so a plan built under one contract may not be executed under the other. Absent ⇒
  // the factory's own v4 default (⛔ never `{answerProtocol: "v4"}` here: the absence is what keeps
  // the pre-change plan fingerprint byte-identical).
  const protocol = input.answerProtocol === "compact" ? "compact" : input.answerProtocol === "v4" ? "v4" : null;
  const generator = resolveAnalyzerAdapter(registry, DOMAIN_ANALYZER_KIND, source, protocol === null ? null : { answerProtocol: protocol });
  if (generator.ok !== true) return { ok: false, stage: "adapter", code: generator.code, reason: generator.reason };
  const frozenInput = generator.value.buildFrozenInput(source);
  if (frozenInput.ok !== true) return { ok: false, stage: "input", code: frozenInput.code, reason: frozenInput.reason };
  const planned = generator.value.plan(frozenInput.value, input.budget ?? {});
  if (planned.ok !== true) return { ok: false, stage: "plan", code: planned.code, reason: planned.reason };

  // ── 5. THE Q2 BINDING (the accepted plan the handoff refuses to run without) ────────────────
  const bound = bindPlanToSnapshot(snapshot, planFromFrozenSnapshot(snapshot, { root: input.root, now }));
  if (bound.ok !== true) return { ok: false, stage: "bind", code: bound.code, reason: bound.reason };

  return {
    ok: true,
    snapshot: bound.snapshot,
    facts,
    frozenInput: frozenInput.value,
    plan: planned.value,
    // READ OFF the adapter that really built the plan (its own two version axes), ⛔ not re-stated
    // from `input`: an adapter that ignored the request would otherwise be described as if it had
    // honoured it (硬规则 3b).
    identity: {
      registrationId: generator.value.registrationId,
      promptVersion: generator.value.promptVersion,
      codecVersion: generator.value.codecVersion,
      // READ OFF THE GENERATOR, ⛔ not inferred from `promptVersion`: comparing a version string
      // against the compact module's constant made this SURFACE layer import a TASK-layer file
      // (`compact-answer.ts`), which the domain layering forbids — and a version comparison is the
      // wrong axis anyway (a contract can move a prompt version without changing contracts).
      answerProtocol: generator.value.answerProtocol ?? "v4",
    },
    factFamilies: (facts?.families ?? []).map((family) => ({ source: family.source, state: family.state, records: family.recordCount })),
  };
}

/** The handoff document `report run --domain-handoff <file>` consumes: the approved artifact plus
 *  the accepted plan. ⛔ No second shape: the CLI's own loader is the reader. */
export interface DomainGenerationHandoff {
  schema: "quay-domain-generation-handoff/v1";
  snapshot: DomainHistorySnapshot;
  plan: AnalyzerPlan;
  facts: { schema: string; factsHash: string; families: Array<{ source: string; state: string; records: number | null }> } | null;
}

export function domainGenerationHandoff(result: { snapshot: DomainHistorySnapshot; plan: AnalyzerPlan; facts: DomainFactsBundle | null }): DomainGenerationHandoff {
  return {
    schema: "quay-domain-generation-handoff/v1",
    snapshot: result.snapshot,
    plan: result.plan,
    facts: result.facts === null
      ? null
      : {
          schema: result.facts.schema,
          factsHash: result.facts.factsHash,
          families: result.facts.families.map((family) => ({ source: family.source, state: family.state, records: family.recordCount })),
        },
  };
}
