// domain-history/refusal-repair.ts — ONE bounded CORRECTIVE RETRY per shard, for the refusals a
// model can actually correct from the material it was already given
// (task gap-domain-history-corrective-retry-on-refusal; GOAL-932 / AC-1104).
//
// ── THE WASTE THIS REPLACES, MEASURED ───────────────────────────────────────────────────────────
// The analyzer shard loop already had a bounded retry, but it re-sent the SAME BYTES. In the
// retained Q8 run `rep-20261231T064640Z-d6633e` the failing shard `u012` was asked twice and the two
// replies were byte-identical, so attempt 2 could not differ from attempt 1 by construction — and
// the refusal named the exact defect (`answer-unknown-ref`: token `sf41e72-32`, an ordinal the
// printed catalog never bound). The retry spent an attempt and tokens for zero new information.
//
// ── THE ONE IDEA ───────────────────────────────────────────────────────────────────────────────
// A second attempt is only worth its cost if the FIRST attempt's verdict reaches the model. So for a
// refusal whose defect is a REFERENCE (a token that is not in the catalog this prompt printed) or a
// FORMAT (the reply was not one well-formed answer object), the retry carries that verdict back into
// the shard's next request as a bounded, deterministic REPAIR NOTE. The note names what was refused
// and repeats the exact TOKEN RANGES the shard's own prompt printed, so an out-of-range ordinal is
// answerable without guessing.
//
// ── WHAT THE NOTE MAY NEVER DO ─────────────────────────────────────────────────────────────────
// ⛔ It may not tell the model what the corpus says. A repair note may only help the reply find an
// object it was ALREADY shown, or repair its own syntax — never supply a reading, never hint which
// token the grader wants, never carry frozen content beyond what the shard's own prompt/catalog
// already printed. That is also why a FACTUAL refusal is never repaired: a claim the corpus
// contradicts must not be re-rolled until it passes (Plan 6f — 「no answer repaired into
// acceptance」). The two families below are therefore a TRUTH-CONDITION boundary, not a heuristic:
//
//   REPAIRABLE     answer-unknown-ref / answer-foreign-ref / answer-ref-kind-mismatch /
//                  answer-fact-unbound-task  — a token the reply named does not address an object
//                  of the catalog its prompt printed (invented ordinal, another shard's tag, a
//                  known token in the wrong slot, a fact whose declared task association does not
//                  cover the statement). All four are answered by re-READING the prompt.
//                  answer-malformed-json / answer-not-an-object — the bytes were not one
//                  well-formed answer object. The next attempt's job is exactly to emit one.
//   NOT REPAIRABLE every semantic/factual claim (`answer-missing-ref`, `answer-unlabelled-member`,
//                  `answer-theme-basis-mismatch`, `answer-basis-partial-label`,
//                  `answer-basis-not-a-label`, `answer-relation-drift`, `answer-omitted-relation`,
//                  `answer-multi-evidence-missing`, `answer-fabricated-coverage`,
//                  `answer-excerpt-mismatch`, `answer-fact-hash-mismatch`, `answer-ref-reassigned`,
//                  `answer-cross-scope-ref`, `answer-catalog-drift`, `answer-contract-mismatch`,
//                  `answer-truncated`, `answer-absent`) and every terminal/transport code. These
//                  are readings ABOUT the material: re-asking would be re-rolling a factual
//                  disagreement, and a repaired acceptance would be a relaxed truth condition.
//
// ── FAIL-CLOSED, BY CONSTRUCTION ───────────────────────────────────────────────────────────────
// An UNLISTED code stays non-repairable (`refusalFamily` answers `not-repairable` for anything the
// table does not name). A new refusal added anywhere in the codec therefore cannot silently become
// repairable — the table is an allow-list, and `plugin/test/domain-history-corrective-retry.test.mjs`
// pins that the repairable set is EXACTLY the six codes above.
//
// ── DETERMINISM IS A PROPERTY OF THE BYTES ─────────────────────────────────────────────────────
// The note is a pure function of (refusal, catalog): no clock, no attempt ordinal, no iteration over
// an unordered map. The same (refusal, catalog) always yields the same note bytes, which is what
// makes `noteHash` a real lineage axis and lets a stored repaired shard be REBUILT offline instead
// of being trusted.

import { sha256Hex } from "../../kernel/sha256.ts";
import type { AnalyzerRefusalReading, AnalyzerShardRepairLineage } from "./analyzer.ts";
import type { ReferenceCatalog } from "./reference-catalog.ts";

/** The two families a domain refusal can belong to. A closed vocabulary, ⛔ never a boolean: the
 *  table below has to be able to say 「not repair」 for a code nobody has classified yet. */
export type RefusalFamily = "repairable" | "not-repairable";

/** The SIX codes whose defect a second attempt could correct from material the prompt already
 *  printed. Enumerated once, here; every consumer reads `refusalFamily`. */
export const REPAIRABLE_REFUSAL_CODES = [
  "answer-unknown-ref",
  "answer-foreign-ref",
  "answer-ref-kind-mismatch",
  "answer-fact-unbound-task",
  "answer-malformed-json",
  "answer-not-an-object",
] as const;

/** Every code the codec can emit that is deliberately NOT repairable. Listed rather than left to the
 *  allow-list's default so the boundary is READABLE, and so a code that moves between the families
 *  is a diff on this table instead of a mystery. ⛔ A code absent from BOTH lists is still
 *  non-repairable (see {@link refusalFamily}) — this list is an explanation, not the mechanism. */
export const NON_REPAIRABLE_REFUSAL_CODES = [
  "answer-missing-ref",
  "answer-unlabelled-member",
  "answer-theme-basis-mismatch",
  "answer-basis-partial-label",
  "answer-basis-not-a-label",
  "answer-relation-drift",
  "answer-omitted-relation",
  "answer-multi-evidence-missing",
  "answer-fabricated-coverage",
  "answer-excerpt-mismatch",
  "answer-fact-hash-mismatch",
  "answer-ref-reassigned",
  "answer-cross-scope-ref",
  "answer-catalog-drift",
  "answer-contract-mismatch",
  "answer-truncated",
  "answer-absent",
] as const;

/** THE ONE TABLE. Both families live in this object together, so 「is this code repairable」 is one
 *  lookup instead of a conditional scattered through the shard loop. */
export const REFUSAL_REPAIR_TABLE: Readonly<Record<string, RefusalFamily>> = Object.freeze(
  Object.fromEntries([
    ...REPAIRABLE_REFUSAL_CODES.map((code) => [code, "repairable"] as const),
    ...NON_REPAIRABLE_REFUSAL_CODES.map((code) => [code, "not-repairable"] as const),
  ]),
);

/** Which family a refusal belongs to. ⛔ An UNLISTED code answers `not-repairable`: the table is an
 *  allow-list, so a code added to the codec later cannot silently acquire a repair attempt. */
export function refusalFamily(code: string | null | undefined): RefusalFamily {
  if (typeof code !== "string") return "not-repairable";
  return REFUSAL_REPAIR_TABLE[code] === "repairable" ? "repairable" : "not-repairable";
}

/** `true` ⇔ this refusal's defect is a reference/format one a repair note could help with. */
export function isRepairableRefusal(code: string | null | undefined): boolean {
  return refusalFamily(code) === "repairable";
}

/** How much of the validator's own reason the note carries. Bounded on purpose: the note is appended
 *  to a prompt whose size the ACCEPTED plan already bounds, and an unbounded reason would make the
 *  repair attempt's cost a function of the refusal's verbosity. */
export const REPAIR_REASON_CAP = 400;

/** The line that opens the note. A reader (and a model) can find it by this marker; the repaired
 *  prompt is `base + "\n\n---\n" + note`, so the note never rewrites the material above it. */
export const REPAIR_NOTE_MARKER = "REPAIR NOTE — the previous reply to this shard was refused";

/** The validator's own verdict (the seam's shape, re-exported under this module's name). */
export type RefusalReading = AnalyzerRefusalReading;

/** The lineage ONE repaired attempt (and a repaired acceptance) carries. The SHAPE lives on the
 *  adapter seam (`analyzer.ts#AnalyzerShardRepairLineage`) because the runtime records it on the
 *  ledger and in the shard cache; this module is where it is BUILT. */
export type RepairLineage = AnalyzerShardRepairLineage;

/** The token range ONE kind of catalog object occupies in a shard's prompt. `null` ⇔ the prompt
 *  printed no token of that kind — ⛔ never `…-01..00`, which would read as a range that exists. */
export type TokenRange = { from: string; to: string; count: number } | null;

/** The exact token ranges a shard's prompt printed, by kind. Derived from the SAME catalog the
 *  prompt printed (`catalogIndexOf`), so 「the tokens the note names」 and 「the tokens the decoder
 *  resolves」 cannot drift apart. */
export interface PrintedTokenRanges {
  tag: string;
  tasks: TokenRange;
  sections: TokenRange;
  facts: TokenRange;
}

function rangeOf(refs: readonly string[]): TokenRange {
  if (refs.length === 0) return null;
  return { from: refs[0], to: refs[refs.length - 1], count: refs.length };
}

export function printedTokenRanges(catalog: ReferenceCatalog): PrintedTokenRanges {
  return {
    tag: catalog.tag,
    tasks: rangeOf(catalog.tasks.map((entry) => entry.ref)),
    sections: rangeOf(catalog.sections.map((entry) => entry.ref)),
    facts: rangeOf(catalog.facts.map((entry) => entry.ref)),
  };
}

function rangeLine(label: string, range: TokenRange): string {
  if (range === null) return `  ${label}: (none printed — no token of this kind exists in this prompt)`;
  return range.count === 1
    ? `  ${label}: ${range.from} (exactly ONE token of this kind was printed)`
    : `  ${label}: ${range.from} .. ${range.to} (${range.count} tokens)`;
}

/**
 * THE REPAIR NOTE. Deterministic (same refusal + same catalog ⇒ same bytes), bounded, and carrying
 * only: the refusal code, the validator's subject path, its own (capped) reason string, and the
 * exact token ranges this shard's prompt printed. ⛔ No frozen content, no expected answer, no hint
 * at which token a grader wants.
 */
export function repairNoteFor(refusal: RefusalReading, catalog: ReferenceCatalog): string {
  const reason = typeof refusal.reason === "string" ? refusal.reason : "";
  const capped = reason.length > REPAIR_REASON_CAP ? `${reason.slice(0, REPAIR_REASON_CAP - 1)}…` : reason;
  const subject = typeof refusal.subject === "string" && refusal.subject !== "" ? refusal.subject : "(no subject recorded)";
  const code = typeof refusal.code === "string" && refusal.code !== "" ? refusal.code : "(no code recorded)";
  const ranges = printedTokenRanges(catalog);
  return [
    REPAIR_NOTE_MARKER,
    `REFUSAL: ${code} at ${subject}: ${capped}`,
    "This refusal is about a REFERENCE or about the FORM of the answer object — ⛔ not about what the corpus says. Nothing in the material above changed, so re-read it and answer again.",
    "Only the tokens printed by THIS prompt may be cited. The complete ranges it printed are:",
    rangeLine("task tokens (t…)", ranges.tasks),
    rangeLine("section tokens (s…)", ranges.sections),
    rangeLine("fact tokens (f…)", ranges.facts),
    `A token outside those ranges was never printed here (the catalog tag for this shard is ${JSON.stringify(ranges.tag)}). Copy each token exactly as one unit; ⛔ do not write a task id, a heading, a hash or an ordinal of your own.`,
    "Return ONE complete answer object for the SAME shard — no prose, no commentary, no second document — with every citation replaced by exactly one of the tokens above.",
  ].join("\n");
}

/** The repaired prompt: the shard's own bytes, UNCHANGED, followed by the note behind a rule. The
 *  material the model was already given therefore stays byte-identical — a repair adds a correction,
 *  it never rewrites the question. */
export function repairedPromptOf(prompt: string, note: string): string {
  return `${prompt}\n\n---\n${note}\n`;
}

/** Build the lineage for one (base prompt, refusal, catalog). Pure: the same three inputs always
 *  produce the same lineage, which is what lets a stored repaired shard be rebuilt offline. */
export function repairLineageOf(args: {
  basePrompt: string;
  refusal: RefusalReading;
  catalog: ReferenceCatalog;
  refusedAttempt: number;
}): { note: string; prompt: string; lineage: RepairLineage } {
  const note = repairNoteFor(args.refusal, args.catalog);
  const prompt = repairedPromptOf(args.basePrompt, note);
  return {
    note,
    prompt,
    lineage: {
      refusal: {
        code: args.refusal.code,
        subject: args.refusal.subject,
        reason: args.refusal.reason,
      },
      noteHash: sha256Hex(note),
      noteChars: note.length,
      promptHash: sha256Hex(prompt),
      basePromptHash: sha256Hex(args.basePrompt),
      refusedAttempt: args.refusedAttempt,
    },
  };
}

/** The refusal code a stored lineage names, or `null` when the lineage is not a repairable one.
 *  Used by the cache reader: a stored repair that no longer reads as a repairable refusal is NOT a
 *  hit (硬规则 3b — 「读不懂」 must not share a shape with 「合格」). */
export function lineageRepairable(lineage: Pick<RepairLineage, "refusal"> | null | undefined): boolean {
  return isRepairableRefusal(lineage?.refusal?.code ?? null);
}
