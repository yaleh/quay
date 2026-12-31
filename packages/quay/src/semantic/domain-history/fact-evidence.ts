// domain-history/fact-evidence.ts — THE ONE HOME FOR FACT CITATIONS (task
// gap-domain-history-compact-fact-citations; GOAL-932 / AC-1104).
//
// ── THE DEFECT THIS FILE EXISTS FOR ────────────────────────────────────────────────────────────
// The compact (v5) prompt freezes TWO admissible kinds of evidence token in ONE catalog: `s…` names a
// frozen SECTION of a task, `f…` names a frozen mechanical FACT. The prompt printed both, the model
// was told both were citable, and the paid pilot's reply cited `f497486-19` — which the decoder then
// refused as `answer-unknown-ref` with 「an evidence token (`s…`) is required here」. The token was
// KNOWN: the catalog bound it, the prompt printed it, and the corpus carried its bytes. The refusal
// said 「unknown」 about a reference the runtime itself had handed the model, i.e. it folded two
// different defects (「this id was never bound」 and 「this id is the wrong KIND for this slot」) into
// one reading — exactly the 硬规则 3/3b shape.
//
// ── WHY A SHARED LEAF RATHER THAN A SECOND BUILDER ────────────────────────────────────────────
// Recommendation `evidenceRefOfFact` is the SAME builder the mechanical fact items already use
// (`task-analyzer.ts` published `ev:goal:GOAL-x` refs long before a model could select one). A model
// that cites a frozen fact must produce the BYTE-IDENTICAL `EvidenceRef` the mechanical path produces
// for that fact — otherwise 「the model cited the fact」 and 「the report published the fact」 would be
// two different citations of one object, and `report evidence <id>` would have to pick one. So the
// builder, its re-derivation check and the declared task-association reader live HERE, and both the
// mechanical projection and the answer codecs call them.
//
// ── WHAT A FACT REFERENCE IS (and what it is NOT) ─────────────────────────────────────────────
// A section citation is `{taskId, section, excerptHash}` — it names a task and a heading. A fact
// citation is `{source, factId, rawHash}` — it names a source FAMILY and a fact id. The two shapes
// are discriminated BY POSITION (which keys are present), never by guessing:
//
//   · `factId` or `source` present AND no `section`/`taskId`   ⇒ a fact reference;
//   · `section`/`taskId` present                                ⇒ the legacy section reference;
//   · BOTH sides present                                        ⇒ `answer-shape-invalid` (a reference
//     that carries two citations is not one citation, and silently preferring one side would let a
//     reply cite bytes nobody checked);
//   · neither                                                   ⇒ `answer-shape-invalid` (as before).
//
// ⛔ A fact is NEVER disguised as a task section. Its locator's `ref` is the FACT id and its `source`
// is the fact's own family, so a reader can tell what the bytes are without trusting this module, and
// `query.frozenBytesFor` (which already reads non-`task` locators out of the frozen bundle) can
// re-derive the span through the PUBLIC evidence surface.
//
// ── THE FIVE READING RULES A CITATION'S IDENTITY IMPLIES ──────────────────────────────────────
//   1. identity is `source` + `factId` (two families may legitimately use one id space);
//   2. the scope is the corpus's — a fact from another workspace is `answer-cross-scope-ref`;
//   3. `rawHash` must equal the frozen fact's own hash AND re-derive from its frozen bytes
//      (`sha256(raw)`), so a citation of altered bytes is `answer-fact-hash-mismatch`;
//   4. a fact the corpus does not carry is `answer-unknown-fact` — a DIFFERENT reading from 「the
//      corpus collected no facts at all」, which says so in its own words;
//   5. the fact's OWN declared task association (`taskIds`, from the frozen record: a task row's
//      `goal_ac`, a commit's message links, an event's association) is the only thing that may bind a
//      fact to a task-specific claim — being printed in the catalog is not an association.

import { isPlainRecord } from "../../kernel/plain-record.ts";
import { sha256Hex } from "../../kernel/sha256.ts";
import { refuseAnalyzer, type AnalyzerOk, type AnalyzerRefusal } from "./analyzer.ts";
import { locatorRefProblem, type EvidenceRef, type TemporalReading } from "./contract.ts";
import type { CorpusFact, TaskCorpus } from "./task-prompts.ts";

/** The keys a fact reference may carry. `workspaceScope` is optional exactly as it is on a section
 *  reference: an omitted scope means 「the scope this analysis froze」, never 「any scope」. */
export const FACT_REFERENCE_KEYS = ["source", "factId", "rawHash", "workspaceScope"] as const;

export interface FactReferenceInput {
  source: string;
  factId: string;
  rawHash: string | null;
  workspaceScope: string | null;
}

/** The minimal frozen-fact shape an `EvidenceRef` is built from. ⛔ Structural on purpose: the
 *  mechanical projection holds a `DomainFact` and the answer codec holds a `CorpusFact`, and these
 *  two views of ONE frozen fact must produce ONE citation. */
export interface FrozenFactLike {
  source: string;
  factId: string;
  raw: string;
  rawHash: string;
}

/** Does this evidence object name a FACT (rather than a task section)? Read BY POSITION. */
export function isFactReferenceObject(value: unknown): boolean {
  if (!isPlainRecord(value)) return false;
  const factSide = "factId" in value || "source" in value;
  const sectionSide = "section" in value || "taskId" in value;
  return factSide && !sectionSide;
}

/** A reference carrying BOTH a fact citation and a section citation — refused, never resolved by
 *  picking a side (which one would the reader have checked?). */
export function hasMixedReferenceKinds(value: unknown): boolean {
  if (!isPlainRecord(value)) return false;
  return ("factId" in value || "source" in value) && ("section" in value || "taskId" in value);
}

/** Read the SHAPE of a fact reference. ⛔ Identity is (source, factId): a `factId` without a `source`
 *  is not a fact this corpus can look up, and guessing the family would be exactly the collapse this
 *  module exists to prevent. */
export function readFactReference(value: unknown, at: string): AnalyzerOk<FactReferenceInput> | AnalyzerRefusal {
  if (!isPlainRecord(value)) {
    return refuseAnalyzer("answer-shape-invalid", at, "a fact reference must be an object {source, factId, rawHash}");
  }
  const source = value.source;
  const factId = value.factId;
  if (typeof source !== "string" || source.trim() === "") {
    return refuseAnalyzer("answer-shape-invalid", `${at}.source`, "a fact reference must name the source FAMILY it reads (`goal` / `commit` / `event` / `attempt` / `session-ref`) — a fact id alone does not identify a fact");
  }
  if (typeof factId !== "string" || factId.trim() === "") {
    return refuseAnalyzer("answer-shape-invalid", `${at}.factId`, "a fact reference must name the frozen fact id it cites");
  }
  const scope = value.workspaceScope;
  if (scope !== undefined && scope !== null && typeof scope !== "string") {
    return refuseAnalyzer("answer-cross-scope-ref", at, "workspaceScope must be a string or null");
  }
  return {
    ok: true,
    value: {
      source: source.trim(),
      factId: factId.trim(),
      rawHash: typeof value.rawHash === "string" ? value.rawHash : null,
      workspaceScope: typeof scope === "string" ? scope : null,
    },
  };
}

/** The frozen fact a (source, factId) pair names, or `null`. ⛔ A map lookup — no prefix search, no
 *  case folding, no 「probably this one」. */
export function factOfReference(corpus: TaskCorpus, source: string, factId: string): CorpusFact | null {
  const facts = corpus?.facts ?? null;
  if (facts === null) return null;
  const found = facts.byId.get(`${source}:${factId}`);
  return found === undefined ? null : found;
}

/** Does this corpus carry a fact bundle at all? ⛔ `false` is 「no facts were frozen」, which is a
 *  DIFFERENT reading from 「this fact is not among them」 and must never render as the latter. */
export function corpusCarriesFacts(corpus: TaskCorpus): boolean {
  return corpus?.facts !== null && corpus?.facts !== undefined;
}

/**
 * Resolve ONE fact reference against the corpus ACTUALLY in hand.
 *
 * The five rules of this module's header are applied in the order that keeps the readings apart: an
 * un-collected corpus is named as such, a foreign scope is a scope refusal, an unbound id is
 * `answer-unknown-fact`, and a hash that is absent or does not re-derive is its own code. Only a
 * citation that survives all of them yields the frozen fact — and every later reader gets its bytes
 * from HERE rather than from the reply.
 */
export function resolveFactReference(
  corpus: TaskCorpus,
  ref: FactReferenceInput,
  at: string,
): AnalyzerOk<CorpusFact> | AnalyzerRefusal {
  if (!corpusCarriesFacts(corpus)) {
    return refuseAnalyzer(
      "answer-unknown-fact",
      at,
      `the reference cites ${JSON.stringify(`${ref.source}:${ref.factId}`)} but this corpus was frozen WITHOUT a fact bundle — ⛔ 「no facts were collected」 is not 「this fact exists」, and it is not 「no citations」 either`,
    );
  }
  if (ref.workspaceScope !== null && ref.workspaceScope !== corpus.scope) {
    return refuseAnalyzer(
      "answer-cross-scope-ref",
      at,
      `the reference names workspace ${JSON.stringify(ref.workspaceScope)} but this analysis froze ${JSON.stringify(corpus.scope)} — a reply may not cite another workspace's bytes`,
    );
  }
  const unsafe = locatorRefProblem(ref.factId);
  if (unsafe !== null) {
    return refuseAnalyzer("answer-unsafe-locator", at, `factId ${JSON.stringify(ref.factId)} is not a workspace-relative handle (${unsafe})`);
  }
  const fact = factOfReference(corpus, ref.source, ref.factId);
  if (fact === null) {
    return refuseAnalyzer(
      "answer-unknown-fact",
      at,
      `the frozen fact bundle holds no ${JSON.stringify(ref.source)} fact ${JSON.stringify(ref.factId)} — a citation must name a fact the corpus collected (⛔ a fact printed for another shard or another task selection is still not one this corpus carries)`,
    );
  }
  if (ref.rawHash === null) {
    return refuseAnalyzer(
      "answer-fact-hash-mismatch",
      at,
      `the reference does not carry the rawHash of ${JSON.stringify(`${ref.source}:${ref.factId}`)} — a citation without a hash cannot be byte-checked`,
    );
  }
  const reDerived = sha256Hex(fact.raw);
  if (ref.rawHash !== fact.rawHash || reDerived !== fact.rawHash) {
    return refuseAnalyzer(
      "answer-fact-hash-mismatch",
      at,
      `rawHash ${JSON.stringify(ref.rawHash)} is not the frozen hash of ${JSON.stringify(`${ref.source}:${ref.factId}`)} (frozen ${fact.rawHash.slice(0, 12)}…, its bytes re-hash to ${reDerived.slice(0, 12)}…) — a cited fact must hash the bytes it points at`,
    );
  }
  return { ok: true, value: fact };
}

/** Re-derive a CATALOG fact entry against the corpus in hand. A catalog is a mapping and a mapping
 *  can be modified: after the token resolves, the fact it names must still be the fact the corpus
 *  froze — same family, same bytes. If not, the citation would point at bytes the reply was never
 *  shown (`answer-ref-reassigned`, the same reading the section path produces). */
export function verifyFactEntry(
  entry: { ref?: string; source: string; factId: string; rawHash: string },
  corpus: TaskCorpus,
  subject: string,
): AnalyzerOk<CorpusFact> | AnalyzerRefusal {
  // 「this corpus collected no facts」 is a DIFFERENT reading from 「the mapping moved」: a citation
  // cannot be re-derived at all here, so it is named as an uncollected fact (with the reason), never
  // blamed on a mapping change that did not happen.
  if (!corpusCarriesFacts(corpus)) {
    return refuseAnalyzer(
      "answer-unknown-fact",
      subject,
      `catalog token ${JSON.stringify(entry.ref ?? "")} names ${entry.source}:${entry.factId}, but the corpus in hand was frozen WITHOUT a fact bundle — ⛔ 「no facts were collected」 is not 「the mapping moved」`,
    );
  }
  const fact = factOfReference(corpus, entry.source, entry.factId);
  if (fact === null) {
    return refuseAnalyzer(
      "answer-ref-reassigned",
      subject,
      `catalog token ${JSON.stringify(entry.ref ?? "")} names ${entry.source}:${entry.factId}, which the corpus in hand does not carry`,
    );
  }
  // TWO DIFFERENT DISAGREEMENTS, TWO NAMES. The catalog and the corpus can disagree because the
  // MAPPING moved (`answer-ref-reassigned`) or because the FROZEN BYTES no longer hash to their own
  // recorded hash (`answer-fact-hash-mismatch`). Folding them would tell an operator to re-check the
  // catalog when the artifact was tampered with — or the reverse.
  if (fact.rawHash !== entry.rawHash) {
    return refuseAnalyzer(
      "answer-ref-reassigned",
      subject,
      `catalog token ${JSON.stringify(entry.ref ?? "")} no longer re-derives: the corpus fact hashes to ${fact.rawHash.slice(0, 12)}… and the mapping says ${String(entry.rawHash).slice(0, 12)}… — the mapping was changed after the prompt was printed`,
    );
  }
  const reDerived = sha256Hex(fact.raw);
  if (reDerived !== fact.rawHash) {
    return refuseAnalyzer(
      "answer-fact-hash-mismatch",
      subject,
      `the frozen fact ${entry.source}:${entry.factId} hashes to ${reDerived.slice(0, 12)}… but its own reading says ${fact.rawHash.slice(0, 12)}… — the frozen bytes were altered after they were collected`,
    );
  }
  return { ok: true, value: fact };
}

/**
 * The typed `EvidenceRef` of ONE frozen fact.
 *
 * ⛔ ONE builder for the mechanical projection and every answer codec. It is byte-identical to the
 * reference this repository already published for a mechanical fact item (`ev:<source>:<factId>`,
 * locator `ref = factId`, span `[0, raw.length)`), so a model that selects a fact and the report that
 * projects the same fact cannot disagree about its citation — and `report evidence` resolves both to
 * the same frozen bytes.
 */
export function evidenceRefOfFact(
  fact: FrozenFactLike,
  context: { scope: string; observedAt: TemporalReading },
): EvidenceRef {
  return {
    evidenceId: `ev:${fact.source}:${fact.factId}`,
    locator: { workspaceScope: context.scope, source: fact.source as EvidenceRef["locator"]["source"], ref: fact.factId, selector: null },
    spans: [{ start: 0, end: fact.raw.length, rawHash: fact.rawHash, excerpt: fact.raw, excerptHash: fact.rawHash }],
    observedAt: context.observedAt,
  };
}

/**
 * The TASK IDS an evidence reference is DECLARED to associate with.
 *
 * A section reference names its task directly. A fact reference names none: its association comes from
 * the frozen record itself (`taskIds` — a task row's `goal_ac`, a commit's message links, an event's
 * association, an attempt's task). ⛔ That declared association is the ONLY thing that can bind a fact
 * to a task-specific claim or to a relation's endpoint side; «its token was printed in the catalog» is
 * not an association, and a fact that names no task associates with none (an empty set, never 「all」).
 */
export function evidenceRefTaskIds(ref: EvidenceRef, corpus: TaskCorpus): ReadonlySet<string> {
  if (ref.locator.source === "task") return new Set([ref.locator.ref]);
  const fact = factOfReference(corpus, ref.locator.source, ref.locator.ref);
  return new Set(fact === null ? [] : fact.taskIds);
}

/** A fact citation's declared association, read from a raw (source, factId) pair. */
export function declaredTaskIdsOfFact(corpus: TaskCorpus, source: string, factId: string): ReadonlySet<string> {
  const fact = factOfReference(corpus, source, factId);
  return new Set(fact === null ? [] : fact.taskIds);
}
