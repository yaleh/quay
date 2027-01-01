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
//                  answer-fact-unbound-task / answer-prose-ref-unresolved — a token the reply named
//                  does not address an object of the catalog its prompt printed (invented ordinal,
//                  another shard's tag, a known token in the wrong slot, a fact whose declared task
//                  association does not cover the statement, an id-shaped string written INSIDE a
//                  prose field — measured on `rep-20270101T061738Z-852dd9`, whose relation note named
//                  two `tbbd11d-…` tasks the frozen snapshot has never carried). All five are
//                  answered by re-READING the prompt.
//                  answer-malformed-json / answer-not-an-object / answer-shape-invalid — the bytes
//                  were not one well-formed answer object, or a field was not the shape the contract
//                  declares (task gap-domain-history-form-refusals-get-the-repair-note: on wesep's
//                  `u009` the reply carried PROSE where `development.evidence` must be an array of
//                  references, and a naked blind re-ask reproduced it byte for byte — 28,542 tokens
//                  twice, refused twice). The next attempt's job is exactly to emit the declared
//                  shape, so the note states the shape instead of re-asking the same question.
//                  answer-relation-drift / answer-omitted-relation — FIDELITY to the reply's OWN
//                  input (task gap-domain-history-refusal-retry-classification). These two judge
//                  whether the reduce carried the unit answers it was GIVEN unchanged; they do not
//                  judge whether a reading is true. The correct value is not a corpus fact the
//                  model must discover — it is a relation already printed in this prompt's own
//                  `units[].answer`, so 「carry it unchanged」 is answerable by re-reading the input
//                  and discloses nothing the prompt did not already print.
//                  answer-theme-basis-mismatch — INTERNAL CONSISTENCY of the reply itself: the code
//                  compares a theme's `labels` against its OWN `members` (and a `basis` label against
//                  every member), so the correction names no corpus fact and needs none. It was
//                  re-applied here after a merge silently dropped the original commit (9b016c494)
//                  from the landed tree while the task read `done` — verified by CONTENT, not by
//                  `git merge-base --is-ancestor`.
//   NOT REPAIRABLE every semantic/factual claim (`answer-missing-ref`, `answer-unlabelled-member`,
//                  `answer-basis-partial-label`,
//                  `answer-basis-not-a-label`, `answer-multi-evidence-missing`,
//                  `answer-fabricated-coverage`, `answer-excerpt-mismatch`, `answer-fact-hash-mismatch`,
//                  `answer-ref-reassigned`, `answer-cross-scope-ref`, `answer-catalog-drift`,
//                  `answer-contract-mismatch`, `answer-truncated`, `answer-absent`) and every
//                  terminal/transport code. These are readings ABOUT the material: re-asking would
//                  be re-rolling a factual disagreement, and a repaired acceptance would be a
//                  relaxed truth condition.
//
// ── AND A NON-REPAIRABLE REFUSAL IS NOT RE-ASKED AT ALL ────────────────────────────────────────
// The retry loop used to blind-re-ask EVERY decode refusal on a model transport — resending byte-
// identical bytes at a claim the corpus contradicts, which is the same re-roll Plan 6f forbids one
// layer up. In the Q8 run `rep-20261231T102225Z-52c050` that cost 159,288 tokens on a second attempt
// whose request hash was IDENTICAL to the first (`9394d952…`), so it could not have differed.
// `isBlindRetryableRefusal` is the allow-list of FORM defects whose re-emission genuinely can
// differ; anything else terminates on its first named refusal.
//
// ── FAIL-CLOSED, BY CONSTRUCTION ───────────────────────────────────────────────────────────────
// An UNLISTED code stays non-repairable (`refusalFamily` answers `not-repairable` for anything the
// table does not name). A new refusal added anywhere in the codec therefore cannot silently become
// repairable — the table is an allow-list, and `plugin/test/domain-history-corrective-retry.test.mjs`
// pins that the repairable set is EXACTLY the eleven codes listed below.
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

/** The ELEVEN codes whose defect a second attempt could correct from material the prompt already
 *  printed. Enumerated once, here; every consumer reads `refusalFamily`. */
export const REPAIRABLE_REFUSAL_CODES = [
  "answer-unknown-ref",
  "answer-foreign-ref",
  "answer-ref-kind-mismatch",
  "answer-fact-unbound-task",
  "answer-prose-ref-unresolved",
  "answer-malformed-json",
  "answer-not-an-object",
  "answer-shape-invalid",
  "answer-relation-drift",
  "answer-omitted-relation",
  "answer-theme-basis-mismatch",
  // ── A CITATION OF A SECTION THE PROMPT ONLY SHOWED AS A PREFIX (task
  //    gap-domain-history-truncated-citation-must-declare-prefix) ──────────────────────────────────
  // REPAIRABLE, and the repair is a SPELLING one: the reply cited a section the prompt printed as a
  // prefix without saying so. The validator's own reason NAMES the field (`…evidence[i].readPrefix`),
  // the heading, the task and both lengths, so the note carries the whole correction — ⛔ it discloses
  // no frozen content and chooses no reading. Its mirror (`…-unfounded`, a declaration on a section
  // that fits the window) is repairable for the same reason: the fix is to drop a field, not to
  // re-judge the material.
  "answer-truncated-citation-undeclared",
  "answer-prefix-declaration-unfounded",
] as const;

/** Every code the codec can emit that is deliberately NOT repairable. Listed rather than left to the
 *  allow-list's default so the boundary is READABLE, and so a code that moves between the families
 *  is a diff on this table instead of a mystery. ⛔ A code absent from BOTH lists is still
 *  non-repairable (see {@link refusalFamily}) — this list is an explanation, not the mechanism. */
export const NON_REPAIRABLE_REFUSAL_CODES = [
  "answer-missing-ref",
  "answer-unlabelled-member",
  "answer-basis-partial-label",
  "answer-basis-not-a-label",
  "answer-multi-evidence-missing",
  "answer-fabricated-coverage",
  // The quantitative readings sit beside `answer-fabricated-coverage` for the SAME reason: each
  // is a claim the codec compares against FROZEN material, so a second attempt that did not re-read
  // that material would reproduce the same verdict. ⛔ Not repairable, and listed (rather than left to
  // the allow-list's default) so the boundary stays readable.
  "answer-count-contradicts-frozen",
  "answer-count-unverifiable",
  "answer-scope-contradicts-frozen",
  "answer-scope-subject-unfrozen",
  // `refs` on a count is a spelling the contract does not have (task
  // gap-domain-history-counts-drop-refs): the correction is 「drop the field, state the family total」.
  // ⛔ NOT repairable, and that is a deliberate boundary rather than an oversight: every existing note
  // body would MIS-describe this defect (a `reference` note prints token RANGES, which is exactly the
  // wrong instruction for a field that must simply go), and the refusal's own reason already names the
  // whole correction. Promoting it means inventing a note kind for it — not smuggling it into the
  // reference family in the same change that removes the field.
  "answer-count-refs-not-in-contract",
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

/** WHICH CORRECTION a repairable refusal's note states. A closed vocabulary, because each correction
 *  needs different WORDS: a `reference` note may only help the reply find an object it was shown, a
 *  `fidelity` note may only tell the reply to copy its OWN prior reading, an `internal` note may only
 *  tell it to agree with itself, a `declaration` note may only name the SPELLING of one citation
 *  (a bare token versus `{ref, readPrefix}`), and an `association` note may only name which TASK a
 *  fact declares. One shared body would have to describe several, and a note that describes two
 *  endorses neither — the `declaration` kind exists because the `reference` body's closing instruction
 *  is the bare-token spelling the truncation rule refuses, and the `association` kind exists because
 *  the `reference` body only says 「cite a token in range」, which is exactly what a reply already did
 *  when it was refused for citing a fact that does not declare the task in question. */
export type RepairNoteKind = "reference" | "fidelity" | "internal" | "declaration" | "association";

/** One entry per REPAIRABLE code — ⛔ never a default. `plugin/test/domain-history-corrective-retry`
 *  pins that this map's key set is EXACTLY {@link REPAIRABLE_REFUSAL_CODES}, so a code promoted into
 *  the repairable family without deciding which correction it gets is a RED test, not a silent
 *  `reference` note carrying the wrong instructions. */
export const REPAIR_NOTE_KIND: Readonly<Record<string, RepairNoteKind>> = Object.freeze({
  "answer-unknown-ref": "reference",
  "answer-foreign-ref": "reference",
  "answer-ref-kind-mismatch": "reference",
  "answer-fact-unbound-task": "association",
  "answer-prose-ref-unresolved": "reference",
  "answer-malformed-json": "reference",
  "answer-not-an-object": "reference",
  "answer-shape-invalid": "reference",
  "answer-relation-drift": "fidelity",
  "answer-omitted-relation": "fidelity",
  "answer-theme-basis-mismatch": "internal",
  "answer-truncated-citation-undeclared": "declaration",
  "answer-prefix-declaration-unfounded": "declaration",
});

/** The note kind for a code, or `null` when the code is not repairable at all. ⛔ `null` (not
 *  `"reference"`) is the answer for an unclassified code: 硬规则 3b — 「not classified」 must not
 *  share a shape with 「classified as reference」. */
export function repairNoteKind(code: string | null | undefined): RepairNoteKind | null {
  if (typeof code !== "string" || !isRepairableRefusal(code)) return null;
  return REPAIR_NOTE_KIND[code] ?? null;
}

/** The FORM defects whose re-emission genuinely can differ: the bytes were not one well-formed
 *  answer object (or were cut off), so asking the SAME question again can yield different bytes.
 *  ⛔ Deliberately NOT every repairable code — a `reference` refusal whose repair was already spent
 *  is not re-asked blindly either, because the blind ask carries no new information by construction.
 *  Everything outside this list terminates on its first named refusal (see the header's
 *  「A NON-REPAIRABLE REFUSAL IS NOT RE-ASKED AT ALL」).
 *
 *  `answer-invalid` is here and in NEITHER repair family, on purpose: it is the V4 adapter's own
 *  form verdict (「not JSON」 / 「shape problem」 / 「body not an object」), and the V4 contract
 *  carries no `repairRequest` capability — so a blind re-ask is the ONLY mechanism that layer has.
 *  Leaving it out (as the first cut did) turned a form defect into a one-shot failure
 *  (`plugin/test/domain-history-runtime` 9b/12d, 硬规则 5b: the sibling of `answer-malformed-json`
 *  at the other adapter's seam). */
export const BLIND_RETRY_REFUSAL_CODES = [
  "answer-invalid",
  "answer-malformed-json",
  "answer-not-an-object",
  "answer-shape-invalid",
  "answer-truncated",
] as const;

/** `true` ⇔ a blind (byte-identical) re-ask of this refusal is worth its cost. An UNLISTED code is
 *  `false`: the allow-list means a semantic refusal cannot silently acquire a re-roll. */
export function isBlindRetryableRefusal(code: string | null | undefined): boolean {
  if (typeof code !== "string") return false;
  return (BLIND_RETRY_REFUSAL_CODES as readonly string[]).includes(code);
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
 * only: the refusal code, the validator's subject path, its own (capped) reason string, and — for a
 * `reference` refusal only — the exact token ranges this shard's prompt printed. ⛔ No frozen
 * content, no expected answer, no hint at which token a grader wants.
 *
 * TWO BODIES, ONE ENVELOPE. The opening (marker + `REFUSAL:` line) is shared because it is the
 * lineage the cache rebuilds; the body differs by {@link repairNoteKind}. A `fidelity` refusal names
 * NO token range on purpose: its correction is 「copy your own prior reading」, so printing ranges
 * would only enlarge the note without addressing the defect.
 */
export function repairNoteFor(refusal: RefusalReading, catalog: ReferenceCatalog): string {
  const reason = typeof refusal.reason === "string" ? refusal.reason : "";
  const capped = reason.length > REPAIR_REASON_CAP ? `${reason.slice(0, REPAIR_REASON_CAP - 1)}…` : reason;
  const subject = typeof refusal.subject === "string" && refusal.subject !== "" ? refusal.subject : "(no subject recorded)";
  const code = typeof refusal.code === "string" && refusal.code !== "" ? refusal.code : "(no code recorded)";
  const opening = [REPAIR_NOTE_MARKER, `REFUSAL: ${code} at ${subject}: ${capped}`];
  const kind = repairNoteKind(code);
  const body =
    kind === "fidelity" ? fidelityNoteBody()
    : kind === "internal" ? internalNoteBody()
    : kind === "declaration" ? declarationNoteBody(catalog)
    : kind === "association" ? associationNoteBody()
    : referenceNoteBody(catalog);
  return [...opening, ...body].join("\n");
}

/** The ASSOCIATION body (task gap-domain-history-counts-drop-refs). ⛔ The `reference` body is wrong
 *  for this refusal in a specific way: it says 「cite a token this prompt printed」, and a reply that
 *  was refused here DID cite a printed token — the defect is that the FACT's own declared `taskIds`
 *  do not name the task the claim is about. Measured: `rep-20270101T161729Z-8d0558` (unit
 *  `u006-…`, 38,152 tokens on the first attempt, 6,315 on the repair that then died here).
 *  It names no token range and no fact: every fact row this prompt printed states its OWN `taskIds`,
 *  so the correction is decidable from the material ALREADY ABOVE — the note only has to say where to
 *  look and what to do. */
function associationNoteBody(): string[] {
  return [
    "This refusal is about WHICH TASK a fact declares — ⛔ not about what the corpus says, and nothing in the material above changed.",
    "Every fact row printed above states its own `taskIds`: those are the tasks that record is associated with, and a citation of a fact may support a claim about ONLY those tasks. A token being printed in this prompt is ⛔ not an association.",
    "Do ONE of two things for that evidence entry: cite a fact whose own `taskIds` include the task the claim is about (its row is printed above if such a fact exists), or move the claim to the task the fact does declare. ⛔ Do not cite a fact whose `taskIds` omit the task and call it support, and do not invent a task association the row does not carry.",
    "Return ONE complete answer object for the SAME shard — no prose, no commentary, no second document — with each citation's subject covered by the cited fact's own `taskIds`.",
  ];
}

/** The REFERENCE/FORM body — byte-identical to the note this module emitted before the fidelity
 *  family existed, so a stored `reference` note still rebuilds to the same hash. */
function referenceNoteBody(catalog: ReferenceCatalog): string[] {
  const ranges = printedTokenRanges(catalog);
  return [
    "This refusal is about a REFERENCE or about the FORM of the answer object — ⛔ not about what the corpus says. Nothing in the material above changed, so re-read it and answer again.",
    "Only the tokens printed by THIS prompt may be cited. The complete ranges it printed are:",
    rangeLine("task tokens (t…)", ranges.tasks),
    rangeLine("section tokens (s…)", ranges.sections),
    rangeLine("fact tokens (f…)", ranges.facts),
    `A token outside those ranges was never printed here (the catalog tag for this shard is ${JSON.stringify(ranges.tag)}). Copy each token exactly as one unit; ⛔ do not write a task id, a heading, a hash or an ordinal of your own.`,
    "Return ONE complete answer object for the SAME shard — no prose, no commentary, no second document — with every citation replaced by exactly one of the tokens above.",
  ];
}

/** The FIDELITY body. It states a copying rule over material the prompt ALREADY printed (the
 *  `units[].answer` block), so it discloses nothing and chooses no reading. ⛔ It may never say which
 *  relation is right — only that a relation the units recorded is carried, not re-written. */
/** The INTERNAL-CONSISTENCY body. The refusal compares the reply against ITSELF (a theme's `labels`
 *  versus its own `members`, or a `basis` label versus every member), so the correction names no
 *  corpus fact and needs none: ⛔ it may only say 「make your own answer agree with itself」. */
function internalNoteBody(): string[] {
  return [
    "This refusal compares YOUR OWN answer against ITSELF — ⛔ not against the corpus, and nothing in the material above changed.",
    "A theme's `labels` must each be carried by at least ONE of its own `members`, and a `basis` that names a label must be carried by EVERY member. The label sets that make both true are the ones your own members already list.",
    "⛔ Do not invent a label to satisfy the theme, and ⛔ do not delete a member to satisfy the labels: make the two parts of the SAME answer agree, using only labels your frozen rows were shown to carry.",
    "Return ONE complete answer object for the SAME shard — no prose, no commentary — with every theme internally consistent in that sense.",
  ];
}

/** The DECLARATION body (task gap-domain-history-counts-drop-refs). ⛔ Its whole point is that the
 *  `reference` body is WRONG for this refusal: that body ends 「replace every citation with exactly one
 *  of the tokens above」, which is the bare-token spelling the truncation rule refuses. Measured:
 *  `rep-20270101T143424Z-2fe2d7` spent a repair on `answer-unknown-ref`, the reply came back citing a
 *  truncated section as a bare token, and the note it was given had told it to do exactly that. This
 *  body states the two spellings and which one applies, and ⛔ discloses nothing about the corpus —
 *  `excerptTruncated` is a property of the WINDOW the prompt printed, not a reading of the content. */
function declarationNoteBody(catalog: ReferenceCatalog): string[] {
  const ranges = printedTokenRanges(catalog);
  return [
    "This refusal is about HOW ONE citation is SPELLED — ⛔ not about what the corpus says, and nothing in the material above changed.",
    "A section the material printed with `excerptTruncated: true` was shown to you only as its first characters, so a citation of it must SAY SO: write it as the object {\"ref\": \"s…\", \"readPrefix\": true} instead of the bare token. A section printed with `excerptTruncated: false` fits the window: cite it as the bare token and ⛔ never attach `readPrefix` to it.",
    "Only the tokens printed by THIS prompt exist. The complete ranges it printed are:",
    rangeLine("task tokens (t…)", ranges.tasks),
    rangeLine("section tokens (s…)", ranges.sections),
    rangeLine("fact tokens (f…)", ranges.facts),
    `A token outside those ranges was never printed here (the catalog tag for this shard is ${JSON.stringify(ranges.tag)}). ⛔ A fact token never takes the declaration: the window belongs to sections.`,
    "Return ONE complete answer object for the SAME shard — no prose, no commentary, no second document — with every citation spelled by the rule above.",
  ];
}

function fidelityNoteBody(): string[] {
  return [
    "This refusal is about FIDELITY to the unit readings ALREADY PRINTED ABOVE in this prompt — ⛔ not about what the corpus says, and nothing in the material above changed.",
    "The unit answers above are the readings this global pass REDUCES. A relation a unit recorded is carried here UNCHANGED: the same kind, direction, from, to, note and evidence references. That content is printed above — copy the note and the evidence references out of the unit's own answer.",
    "⛔ Do not re-word the note, do not re-choose which excerpts it cites, and do not drop a relation a unit recorded. If you think a unit's reading is wrong, carry it unchanged anyway: this pass reduces the units, it does not re-judge them.",
    "You may still ADD the cross-unit relations this pass exists to record — the rule constrains only what you carry, never what you newly find.",
    "Return ONE complete answer object for the SAME shard — no prose, no commentary, no second document — carrying every unit relation unchanged.",
  ];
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
