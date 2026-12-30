// report/domain-validation.ts — VALIDATE A DOMAIN (task/theme) ARTIFACT AGAINST ITS FROZEN INPUT
// (task gap-domain-history-q8-offline-readiness, leg 3; GOAL-932 / AC-1107).
//
// ── THE MEASURED GAP THIS CLOSES ──────────────────────────────────────────────────────────────
// `quay report validate --kind domain-history` fell through to the CLAIMS validator: a run holding a
// perfectly good domain artifact was reported `absent` with 「the frozen snapshot … is absent」 —
// because `validateReport` reads `report.json`, and a domain run writes `analyzer-report.json`. The
// reader was not wrong about the claims store; it was answering a different question than the one
// the caller asked (「问错了 kind」 and 「claims 报告不存在」 were the SAME reading, 硬规则 3b).
//
// ── WHAT A DOMAIN VALIDATION IS ───────────────────────────────────────────────────────────────
// THREE independent re-derivations, never one folded boolean:
//
//   1. the ARTIFACT is intact  — the domain contract's own validator re-derives reportHash/reportId;
//   2. the BINDING holds       — the run's manifest frozen-input address equals the artifact's own
//                                 source address, and the APPROVED snapshot on disk RE-DERIVES that
//                                 same address (so a substituted snapshot cannot pass);
//   3. the EVIDENCE re-derives — every evidence id the report addressable carries is re-read from
//                                 the frozen source and its span hashes are recomputed.
//
// Each failure is NAMED. `legacy claims` validation stays where it was (`report-readings.ts`): this
// module is reached only when the caller names the domain kind, so `report validate` without
// `--kind` is byte-for-byte the document it always was.
//
// ⛔ No second generator, role host or report manager: it reads the SAME artifact, manifest and
// frozen artifact the public `show`/`query`/`evidence` readers use.

import {
  DOMAIN_ANALYZER_KIND,
} from "../semantic/domain-history/analyzer.ts";
import { evidenceRefsOf, readDomainEvidence, type FrozenFault } from "../semantic/domain-history/query.ts";
import { readRun } from "./run-store/run-manifest.ts";
import { readBoundDomainReport, type BoundDomainReportDocument, type DomainReportBinding } from "./report-readings.ts";

export const DOMAIN_VALIDATE_SCHEMA = "quay-report-domain-validate/v1";

/** The NAMED nonpass a domain validation can return. Enumeration, not a boolean: a caller must be
 *  able to tell 「没有这个 kind」 from 「kind 对了但 run 是另一个 kind」 from 「artifact 被换了」 from
 *  「引用是编造的」 (硬规则 3). */
export const DOMAIN_VALIDATE_NONPASS = [
  "unknown-kind",
  "run-kind-mismatch",
  "run-absent",
  "artifact-absent",
  "artifact-unreadable",
  "artifact-binding-mismatch",
  "frozen-snapshot-absent",
  "frozen-bytes-corrupt",
  "frozen-source-unverifiable",
  "evidence-unevaluated",
  "forged-evidence",
] as const;
export type DomainValidateNonpass = (typeof DOMAIN_VALIDATE_NONPASS)[number];

export interface DomainEvidenceSweep {
  /** Raw evidence ids the report addresses. */
  checked: number;
  verified: number;
  /** Ids that could not be re-derived, each with the reader's OWN refusal code. */
  invalid: Array<{ evidenceId: string; code: string; reason: string }>;
  evaluated: boolean;
  reason: string | null;
}

export interface DomainValidateDocument {
  command: "report validate";
  schema: typeof DOMAIN_VALIDATE_SCHEMA;
  kind: string;
  runId: string;
  state: "ok" | "absent" | "unreadable" | "not-ready" | "mismatch" | "wrong-kind";
  evaluated: boolean;
  /** The named nonpass, or `null` when every re-derivation held. */
  nonpass: DomainValidateNonpass | null;
  artifact: { state: "ok" | "absent" | "unreadable"; reportId: string | null; reportHash: string | null };
  binding: DomainReportBinding;
  evidence: DomainEvidenceSweep;
  frozen: { snapshotId: string | null; tasks: number | null; facts: Array<{ source: string; state: string; records: number | null }> | null };
  reason: string | null;
}

/** The frozen fault a binding that did not bind contributes to every evidence read — the SAME
 *  mapping `report evidence` uses, so the two readers cannot disagree about WHY no bytes were read. */
function frozenFaultOf(bound: BoundDomainReportDocument): FrozenFault | null {
  if (bound.binding.state === "bound" || bound.binding.state === "absent") return null;
  const code = bound.binding.state === "mismatch"
    ? "frozen-source-mismatch"
    : bound.binding.state === "unreadable"
      ? "corrupt-frozen-bytes"
      : "frozen-source-unverifiable";
  return { code, state: "refused", reason: bound.binding.reason ?? `the frozen source of run ${bound.runId} is ${bound.binding.state}` };
}

function emptyEvidence(reason: string): DomainEvidenceSweep {
  return { checked: 0, verified: 0, invalid: [], evaluated: false, reason };
}

function nonpassForState(state: BoundDomainReportDocument["state"]): DomainValidateNonpass {
  switch (state) {
    case "absent": return "artifact-absent";
    case "unreadable": return "artifact-unreadable";
    case "not-ready": return "frozen-snapshot-absent";
    case "mismatch": return "artifact-binding-mismatch";
    default: return "frozen-source-unverifiable";
  }
}

/**
 * Validate ONE published domain artifact by explicit (kind, runId) identity.
 *
 * `runId === null` uses the kind-isolated latest pointer — the same resolution `report show --kind`
 * uses, so 「validate」 and 「show」 can never address two different runs.
 */
export function validateDomainRun(root: string, options: { runId?: string | null; kind?: string } = {}): DomainValidateDocument {
  const kind = options.kind ?? DOMAIN_ANALYZER_KIND;
  const base: Pick<DomainValidateDocument, "command" | "schema" | "kind" | "frozen"> = {
    command: "report validate",
    schema: DOMAIN_VALIDATE_SCHEMA,
    kind,
    frozen: { snapshotId: null, tasks: null, facts: null },
  };
  // ── AN UNKNOWN KIND IS ITS OWN READING ────────────────────────────────────────────────────
  // ⛔ Never defaulted to the domain kind and ⛔ never to claims: 「这个 kind 不支持」 must not look
  // like 「这个 run 没有报告」.
  if (kind !== DOMAIN_ANALYZER_KIND) {
    return {
      ...base,
      runId: options.runId ?? "",
      state: "wrong-kind",
      evaluated: false,
      nonpass: "unknown-kind",
      artifact: { state: "absent", reportId: null, reportHash: null },
      binding: { state: "unverifiable", snapshotId: null, reportSourceHash: null, manifestInputHash: null, recomputedInputHash: null, factsFolded: null, reason: null },
      evidence: emptyEvidence(`no domain validator is registered for analysis kind ${JSON.stringify(kind)}`),
      reason: `no domain validator is registered for analysis kind ${JSON.stringify(kind)}`,
    };
  }

  const bound = readBoundDomainReport(root, { runId: options.runId ?? null, kind });
  const runId = bound.runId;
  // ── KIND, READ FROM THE RUN'S OWN MANIFEST ───────────────────────────────────────────────
  // The requested kind and the run's analyzer kind must agree. A claims run named as a domain run
  // (or a domain run named under another kind) is a NAMED mismatch BEFORE any artifact is read: the
  // artifact of the other kind is not evidence about this one.
  const run = runId === "" ? null : readRun(root, runId);
  if (run !== null && run.state === "ok" && run.run) {
    const runKind = run.run.analyzer?.kind ?? null;
    if (runKind !== null && runKind !== kind) {
      return {
        ...base,
        runId,
        state: "wrong-kind",
        evaluated: false,
        nonpass: "run-kind-mismatch",
        artifact: { state: "absent", reportId: null, reportHash: null },
        binding: bound.binding,
        evidence: emptyEvidence(`run ${runId} is a ${JSON.stringify(runKind)} run, so a ${JSON.stringify(kind)} validation cannot read its artifact as this kind's product`),
        reason: `run ${runId} was prepared as ${JSON.stringify(runKind)}, not ${JSON.stringify(kind)}`,
      };
    }
  }

  if (bound.state !== "ok" || bound.report === null) {
    // ── WHICH THING IS MISSING ⛔ never one generic 「unreadable」 ────────────────────────────
    // `readBoundDomainReport` folds THREE different failures into its `unreadable` state: an artifact
    // the contract refuses, and a FROZEN SNAPSHOT that is corrupt. They are different evidence
    // questions, so the nonpass is decided from the BINDING (which names the frozen side) rather
    // than from the document-level state alone (硬规则 3b).
    const frozenSideBroken = bound.binding.snapshotId !== null && (bound.binding.state === "unreadable" || bound.binding.state === "mismatch");
    const nonpass: DomainValidateNonpass = run !== null && run.state === "absent"
      ? "run-absent"
      : bound.state === "not-ready"
        ? "frozen-snapshot-absent"
        : bound.state === "mismatch"
          ? "artifact-binding-mismatch"
          : frozenSideBroken
            ? "frozen-bytes-corrupt"
            : bound.state === "absent"
              ? "artifact-absent"
              : nonpassForState(bound.state);
    return {
      ...base,
      runId,
      state: bound.state === "ok" ? "mismatch" : bound.state === "absent" ? "absent" : bound.state === "not-ready" ? "not-ready" : "unreadable",
      evaluated: false,
      nonpass,
      artifact: { state: bound.state === "absent" || frozenSideBroken ? (frozenSideBroken ? "ok" : "absent") : "unreadable", reportId: frozenSideBroken ? bound.report?.identity?.reportId ?? null : null, reportHash: frozenSideBroken ? bound.report?.identity?.reportHash ?? null : null },
      binding: bound.binding,
      evidence: emptyEvidence(bound.reason ?? `the ${kind} artifact is not readable`),
      reason: bound.reason ?? `the ${kind} artifact of run ${runId || "(latest)"} is not readable`,
    };
  }

  const report = bound.report;
  const frozenFault = frozenFaultOf(bound);
  // ── 3. THE EVIDENCE SWEEP, over the artifact's OWN addressable ids ───────────────────────
  // Every id the report addresses is re-read against the frozen source (the same reader
  // `report evidence` exposes). A citation that was rewritten between generation and now — even
  // when the document was re-sealed so its own reportHash matches — cannot verify here, because
  // the FROZEN BYTES are the judge, not the document.
  const refs = evidenceRefsOf(report).refs;
  const sweep: DomainEvidenceSweep = { checked: 0, verified: 0, invalid: [], evaluated: false, reason: null };
  if (bound.frozen === null) {
    sweep.reason = frozenFault?.reason ?? `no frozen source is bound to run ${runId}`;
  } else {
    for (const ref of refs) {
      sweep.checked += 1;
      const read = readDomainEvidence({ report, evidenceId: ref.evidenceId, frozen: bound.frozen, frozenFault });
      if (read.state === "verified") sweep.verified += 1;
      else sweep.invalid.push({ evidenceId: ref.evidenceId, code: read.code ?? read.state, reason: read.reason ?? `evidence ${ref.evidenceId} is ${read.state}` });
    }
    sweep.evaluated = true;
    sweep.reason = sweep.invalid.length === 0 ? null : `${sweep.invalid.length} of ${sweep.checked} evidence id(s) do not re-derive against the frozen source`;
  }

  const factsBlock = Array.isArray(report.coverage)
    ? report.coverage
        .filter((row) => row.source !== "task")
        .map((row) => ({ source: String(row.source), state: String(row.state), records: typeof row.recordCount === "number" ? row.recordCount : null }))
    : null;
  const frozenFresh = frozenFault === null && bound.binding.state === "bound";
  const evaluated = bound.state === "ok" && frozenFresh && sweep.evaluated && sweep.invalid.length === 0;

  const nonpass: DomainValidateNonpass | null =
    bound.state !== "ok"
      ? nonpassForState(bound.state)
      : !frozenFresh
        ? (frozenFault?.code === "corrupt-frozen-bytes" ? "frozen-bytes-corrupt" : frozenFault?.code === "frozen-source-mismatch" ? "artifact-binding-mismatch" : "frozen-source-unverifiable")
        : !sweep.evaluated
          ? "evidence-unevaluated"
          : sweep.invalid.length > 0
            ? "forged-evidence"
            : null;

  const reason = nonpass === null
    ? null
    : nonpass === "forged-evidence"
      ? sweep.reason
      : nonpass === "artifact-binding-mismatch"
        ? bound.binding.reason ?? "the artifact is not bound to the frozen input its run accepted"
        : frozenFault?.reason ?? bound.reason ?? sweep.reason ?? `the ${kind} artifact is ${bound.state}`;

  return {
    ...base,
    runId,
    state: "ok",
    evaluated,
    nonpass,
    artifact: { state: "ok", reportId: bound.report.identity.reportId, reportHash: bound.report.identity.reportHash },
    binding: bound.binding,
    evidence: sweep,
    frozen: {
      snapshotId: bound.binding.snapshotId,
      tasks: Array.isArray(report.taskSemantics?.items) ? report.taskSemantics.items.length : null,
      facts: factsBlock,
    },
    reason,
  };
}
