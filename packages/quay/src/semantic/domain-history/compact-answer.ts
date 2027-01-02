// domain-history/compact-answer.ts — the COMPACT (short-reference) ANSWER CONTRACT of Quay's
// task/theme domain synthesis (GOAL-932 / AC-1104, task gap-domain-history-compact-answer-contract).
//
// ── THE DEFECT THIS REPLACES ───────────────────────────────────────────────────────────────────
// Under the v4 contract an evidence citation is an OBJECT the model must TRANSCRIBE:
//
//   {"taskId": "gap-domain-history-shared-report-runtime",
//    "section": "实现边界",                      ← the frozen heading, verbatim, in Chinese
//    "excerptHash": "87f68fb0cb134c3d65c567d2b7b1a8de8facf0e9d764edfc81bdc8d1c87dda76"}
//
// Q8's real runs failed on exactly that transcription: a copied heading that did not match the frozen
// one (`Rhf`), the same object placed a level too high (`development.evidence`), an unbalanced JSON
// document. The evidence was right; the STRING was wrong — and the codec was right to refuse, because
// 「a citation whose bytes nobody can re-derive」 is not a reading.
//
// ── WHAT V5 CHANGES, AND WHAT IT DELIBERATELY DOES NOT ────────────────────────────────────────
// The prompt freezes a catalog (`reference-catalog.ts`) and the reply SELECTS a token:
//
//   {"evidence": ["s7f3a12-03"]}
//
// That is the whole protocol change. ⛔ It is NOT a relaxation of the truth conditions, and the way
// this file guarantees that is STRUCTURAL, not a promise in a comment:
//
//   translate  (compact reply + catalog)  →  a LEGACY-SHAPED payload
//   judge      (legacy payload, corpus)   →  the SHIPPING `decodeUnitAnswer` / `decodeSynthesisAnswer`
//
// The compact front-end only RESOLVES tokens; every judgement — invented theme labels, a fabricated
// coverage reading, a dropped unit relation, a cross-unit relation cited from one side only, a
// dependency-edge basis the corpus does not carry — stays in the ONE decoder that already owns it.
// That is what makes 「a legitimate old answer and a legitimate new answer reassemble to equivalent
// complete DOMAIN semantics」 a property of the CODE rather than a claim this file asserts about
// itself: both front-ends converge on the same verdict, and a compact answer is accepted exactly
// when the equivalent v4 answer would have been.
//
// ── WHY THE TRANSLATION IS THE RIGHT SEAM ────────────────────────────────────────────────────
// A second decoder beside the first would be a second place for the rules to live, and the two would
// drift (「an old reply no longer decodes under the new codec」 is exactly the drift a cache axis is
// supposed to make visible, not hide). A translator cannot drift: it has no opinions. Everything it
// can refuse on its own is a REFERENCE-RESOLUTION defect — the four named readings documented in
// `reference-catalog.ts` (`answer-unknown-ref`, `answer-foreign-ref`, `answer-ref-reassigned`,
// `answer-catalog-drift`) — plus `answer-contract-mismatch` for a reply that declares the OTHER
// contract in a slot that asked for this one. Everything else it hands over unchanged.

import { refuseAnalyzer, isAnalyzerRefusal, type AnalyzerOk, type AnalyzerRefusal } from "./analyzer.ts";
import { isPlainRecord } from "../../kernel/plain-record.ts";
import { canonicalJson } from "./contract.ts";
import {
  decodeUnitAnswer,
  decodeSynthesisAnswer,
  parseReply,
  parseDependencyEdge,
  type CitationContractMode,
  type DecodedUnitAnswer,
  type DecodedSynthesisAnswer,
} from "./task-codec.ts";
import {
  QUANTITATIVE_CLAIMS_RULE,
  TASK_SECTION_EXCERPT_CHARS,
  TASK_SYNTHESIS_SHARD_ID,
  TASK_UNIT_ANSWER_SCHEMA,
  TASK_SYNTHESIS_ANSWER_SCHEMA,
  corpusDigestOf,
  promptTaskOf,
  synthesisFactMaterial,
  unitFactMaterial,
  type CorpusFact,
  type CorpusTask,
  type PromptFacts,
  type SynthesisUnitInput,
  type TaskCorpus,
  type TaskUnit,
} from "./task-prompts.ts";
import {
  REFERENCE_CATALOG_VERSION,
  buildReferenceCatalog,
  catalogEntryOf,
  catalogIndexOf,
  resolveReference,
  verifySectionEntry,
  type CatalogSectionEntry,
  type ReferenceCatalog,
} from "./reference-catalog.ts";
import { verifyFactEntry } from "./fact-evidence.ts";

// ── identity of this producer's bytes ──────────────────────────────────────────────────────

/** The prompt version this contract ships. ⛔ A cache axis: v4 bytes and v7 bytes are different
 *  requests, so a stored reply can never be served as this run's answer (and vice versa). `v6` is the
 *  fact-citation repair (task gap-domain-history-compact-fact-citations): the ASK moved because the
 *  rules now say which token KIND belongs in which slot, so the prompt bytes (and their hash) moved
 *  with them. `v7` is the multi-label basis repair (task gap-domain-history-compact-theme-basis-idiom):
 *  the ASK moved again because the contract printed NO legal spelling for a theme whose members are
 *  grouped by several labels — the paid pilot's `themes[1]` invented the hyphen-join of its own
 *  `labels` array — and the rule below now says which spelling is legal. ⛔ It does not relax any
 *  truth condition: a label basis still has to be carried by EVERY member. */
/** v8 (task gap-domain-history-synthesis-shape-teaches-unrefusable-spelling): the GLOBAL pass's
 *  ANSWER SHAPE no longer teaches two spellings the codec refuses — a relation `note` re-worded
 *  「in your reading」 (the validator compares it byte for byte: `answer-relation-drift`) and a
 *  member's `labels` assigned 「for this theme」 (the validator requires a SUBSET of the frozen row:
 *  `answer-unlabelled-member`). ⛔ No judgement changed; only the example and the rules now say what
 *  the codec already enforced. The version moves because the prompt BYTES moved: a shard cached
 *  under v7 must not be served as a reading of v8 (硬规则 3b). */
/** v9 (task gap-domain-history-synthesis-units-printed-in-v4-citation-form): the GLOBAL pass's
 *  `units[].answer` block no longer prints each unit's decoded answer VERBATIM — every citation in it
 *  is projected onto the token THIS prompt's catalog binds for that (task, heading) / fact. The old
 *  block printed v4 evidence objects (`{"locator":{…},"spans":[{"excerptHash":…}]}`) while the rules
 *  demanded the `s…`/`f…` tokens the prompt printed and the synthesis instruction demanded each unit's
 *  relations be carried unchanged INCLUDING their evidence — so 「carry it unchanged」 was
 *  UNSATISFIABLE as printed, and Q8's round-10 run copied the spelling the prompt taught and was
 *  refused `answer-unknown-ref` on a `taskId#hash` it had been shown (rep-20261231T135329Z-4e0ce0,
 *  attempts 1 and 2). ⛔ No judgement changed: the decoder still accepts only tokens and still
 *  refuses a `taskId#hash`. The version moves because the prompt BYTES moved — a shard cached under
 *  v8 must not be served as a reading of v9 (硬规则 3b). */
/** ── v9 STAYS v9 AFTER THE CATALOG-COVERAGE REPAIR (task
 *     gap-domain-history-synthesis-catalog-must-cover-unit-citations), AND THIS IS WHY ───────────
 *  That repair moves the GLOBAL prompt's FACT SELECTION for the corpora where a unit answer cites a
 *  fact past the family's `FACT_PRINT_LIMIT` prefix (measured with
 *  `plugin/scripts/domain-history-synthesis-coverage-check.ts`: the union adds 10 facts on the quay
 *  cohort, 4 on wesep-js, 0 on either plantuml-js run). So the prompt bytes DO move — and the version
 *  still does not, because the two axes that make a stale reply unservable BOTH move with the
 *  selection, while the shared `COMPACT_PROMPT_VERSION` label does not cover the synthesis prompt
 *  alone:
 *    · the shard cache is keyed on `sha256(request.prompt)` (`report-service.ts` → `analyzerShardCacheKey`),
 *      so the wider synthesis prompt is a MISS, not a hit, and
 *    · the binding the reply must echo — `corpusDigest`, which folds the printed FACT material — moves
 *      with it, so a replayed v9-prefix reply is refused `answer-corpus-drift` BY NAME.
 *  ⛔ Bumping the label instead would move the bytes of EVERY prompt — including every UNIT prompt,
 *  which this repair does not touch — and evict the whole shard cache for a change that has nothing
 *  to do with them. That is the same cost the repair refuses to pay by not raising
 *  `FACT_PRINT_LIMIT`, and the legacy (v4) contract is left on the prefix-only selection for the same
 *  reason: `taskSynthesisPrompt` prints no catalog, so it has no coverage obligation to satisfy. */
/** v10 (task gap-domain-history-bounded-view-claims; GOAL-932): the SHARED rule set now states what a
 *  BOUNDED VIEW is, because the published reports read their own window as the corpus. Two rules, both
 *  about material the prompt already prints — ⛔ neither relaxes a validator, and ⛔ no judgement moved:
 *    · a section printed with `excerptTruncated: true` is a PREFIX, so a reply may not report
 *      「the record does not state X」 on the strength of it (wesep-js `rep-20261231T161814Z-6139cd`
 *      declared a COMPLETE 1854-char Verification section 「cut at 1855 chars」 and 「missing the AC4
 *      exit code」 — char 600 lands mid-command and the report took its window for the corpus);
 *    · a fact family prints `recordCount` beside rows that can be FEWER than it, so a stated count
 *      comes from `recordCount` and ⛔ never from counting the printed rows (quay-cohort
 *      `rep-20261231T155436Z-901771` read its 24-row sample as the family total: 「five attempts」 for
 *      a frozen four-of-five, 「four landed … two failed」 for a frozen three-of-four).
 *  ⛔ The bound itself is NOT raised (`FACT_PRINT_LIMIT` / `TASK_SECTION_EXCERPT_CHARS` are unchanged):
 *  the repair is what the reply is TOLD about the window, not the window's size. The version moves
 *  because the prompt BYTES move for BOTH passes — `COMPACT_RULES` is printed by the UNIT and the
 *  GLOBAL prompt alike — so a shard cached under v9 must not be served as a reading of v10 (硬规则 3b). */
/** v11 (task gap-domain-history-mechanical-claim-checks; GOAL-932): the printed FACT line for an
 *  `attempt` now states WHY the attempt ended that way, because the `raw` bytes printed beside it do
 *  not. The frozen attempt row carries `processFinalState` / `fanInOutcome` and ⛔ no reason, so the
 *  projection stopped at the state and a reviewer reading the prompt reported 「the frozen attempt
 *  rows carry no failure reason」 about rows that DO carry one — an absence of the PROJECTION read as
 *  an absence of the FACT (quay-cohort `rep-20261231T172824Z-8b1ed5`, re-review).
 *    · `process.failureReason` and `fanIn.reason` are printed under their OWN keys, each only when
 *      the record states it (⛔ never `reason=""`), so 「the record does not say」 stays visible as an
 *      ABSENT key rather than as an empty value a reply could quote back;
 *    · the sibling scalars the same `raw` drops (`exit`, `signal`, `timedOut`, `fanInStep`,
 *      `landed`) are printed on the same rule — one scalar each, clipped; the fan-in LOG PATHS are
 *      deliberately NOT printed (a locator whose bytes the prompt never carried).
 *  ⛔ NO validator moved for this: the answer shape, the codec and every refusal are the ones v10
 *  had, and `corpusDigest` is unchanged (it folds `(factId, rawHash)`, ⛔ not the summary). The label
 *  moves because the prompt BYTES move for BOTH passes — the facts block is printed by the UNIT and
 *  the GLOBAL prompt alike — so a shard cached under v10 must not be served as a reading of v11
 *  (硬规则 3b).
 *
 *  The `depends_on` DIRECTION refusal added in the same task
 *  (`answer-relation-direction-contradicts-frozen`) is ⛔ NOT why this label moves: it touches no
 *  prompt byte. It is also deliberately NOT a `COMPACT_CODEC_VERSION` move (that axis stays
 *  `compact/v3`): the codec version labels how an ACCEPTED payload is READ, and `compact/v2`/`v3`
 *  each REINTERPRETED a field (`f…` citations; a three-way `label` basis). This rule reinterprets
 *  nothing — it cross-checks an already-read `kind`/`from`/`to` against the frozen `dependsOn` and
 *  refuses; every payload it accepts reads exactly as it did under v3. ⛔ No stale-cache hazard
 *  either way: the shard identity is (prompt, codec), and the prompt axis moved to v11 here, so no
 *  shard written under v10 can be served. */
/** v12 (task gap-domain-history-truncated-citation-must-declare-prefix; GOAL-932): a citation of a
 *  TRUNCATED section must now DECLARE it — `{"ref": "s…", "readPrefix": true}` in the `evidence` array —
 *  because the v10 RULE measurably did not work. Three published reports cited a section and asserted
 *  something only its prefix supports, with every validator green: plantuml
 *  `open:gap-compound-layout-proportion#0` (「no AC/DoD line covers the flat degradation」; the refuting
 *  clause begins at char 637 of 788), plantuml `open:gap-placement-strategy-encapsulation#0` (「render
 *  comparison output not reproduced」; in the cited section, from char 1087 of 1535) and wesep-js
 *  `dev:wesep-web-runtime` (「the Verification span is cut at 1855 chars … the record never states the
 *  AC4 exit code」 about a COMPLETE 1854-char section that states it).
 *  ⛔ The window is NOT raised (`TASK_SECTION_EXCERPT_CHARS` stays 600 — moving the wall does not fix
 *  「asserting beyond your view」). What moved is that the boundary is now a FIELD: the codec REFUSES a
 *  citation of an over-window section that omits it (`answer-truncated-citation-undeclared`) and one
 *  that declares it on a section that fits the window (`answer-prefix-declaration-unfounded`), and the
 *  report prints the qualifier beside the claim.
 *  ⛔ BOTH AXES MOVE, AND THAT IS THE Q8 DISTINCTION APPLIED RATHER THAN SUSPENDED. The ASK moved
 *  (a rule line in `COMPACT_RULES`, printed by BOTH passes) → `COMPACT_PROMPT_VERSION` v11 → v12. The
 *  READING moved too: a compact payload whose `evidence` entry is the bare token of an over-window
 *  section was ACCEPTED under `compact/v3` and is REFUSED now, and the object spelling
 *  `{ref, readPrefix}` (a shape error under v3) is accepted — so a v3-recorded acceptance replayed
 *  against this codec must not read as this codec's answer → `COMPACT_CODEC_VERSION` v3 → `compact/v4`.
 *  The retained PAID replies of the earlier campaigns are therefore decoded through the explicit
 *  `citationMode: "historical"` seam (`task-codec.ts#CitationContractMode`), ⛔ never by relaxing this
 *  contract: a replay reproduces the answer an earlier codec produced, and the run path never takes it.
 *  ⛔ The window is NOT raised (`TASK_SECTION_EXCERPT_CHARS` stays 600: moving the wall does not fix
 *  「asserting beyond your view」), and ⛔ the v4 (`TASK_PROMPT_VERSION`) prompt is untouched — its bytes
 *  are pinned GOLDEN by `plugin/test/domain-history-answer-protocol-on-run-path.test.mjs` as the
 *  PRE-CHANGE contract a compact run is measured against, so the v4 path learns the field from the
 *  refusal and its repair note (which names `readPrefix`) rather than from a moved prompt.
 *
 *  ── AND THE LABEL MOVES ONCE MORE, TO v13, BECAUSE THESE TWO CHANGES MERGED ────────────────
 *  ⛔ Two branches each set this label to v12 for DIFFERENT prompt bytes: the truncated-citation
 *  declaration (`readPrefix`) and the structured `counts`/`scope` claims. One label cannot name two
 *  prompts — that is exactly the drift this axis exists to prevent — so the merged prompt is v13.
 *  The codec keeps `compact/v4` from the readPrefix change; `counts`/`scope` are OPTIONAL fields and
 *  move no reading on their own.
 *
 *  shard written under v10 can be served.
 *
 *  ── WHY THIS LABEL MOVES AGAIN, TO v12 (task
 *     gap-domain-history-structured-quantitative-claims) ────────────────────────────────────────
 *  ⛔ Unlike the direction refusal above, THIS change touches the prompt BYTES: the answer shape now
 *  prints `counts` and `scope`, and `QUANTITATIVE_CLAIMS_RULE` is a new instruction line. A v11 shard
 *  was produced by a model that was never asked for those fields, so serving it under a v12 label
 *  would be the drift this axis exists to prevent. `COMPACT_CODEC_VERSION` stays `compact/v3` for the
 *  same reason it did before: every field `counts`/`scope` introduces is OPTIONAL, so no payload that
 *  was accepted under v3 reads differently — the codec only REFUSES more.
 *
 *  ── WHY THIS LABEL MOVED TO v14 (task gap-domain-history-structured-quantitative-claims) ───────
 *  ⛔ A PLACEHOLDER'S SPELLING IS BYTES. The v13 examples printed `"value": "<the family's recordCount>"`
 *  and `"inUnit": "<true|false>"` — QUOTED, so a reply copied the placeholder as a JSON STRING and the
 *  judge read `"42"` as an unverifiable count (rep-20270101T123252Z-f6f62e: `counts[0].value: a count
 *  value must be a non-negative INTEGER (got "42")`, 105,298 tokens). v14 prints bare JSON (`42`,
 *  `true`) and names the two refusals beside each field, so the shape can no longer teach a spelling
 *  the judge rejects. A v13 shard was asked a question that suggested the string.
 *
 *  ── WHY THIS LABEL MOVES AGAIN, TO v15 (task gap-domain-history-counts-drop-refs) ──────────────
 *  ⛔ BYTES MOVE, in BOTH compact shapes (the unit pass's and the global pass's): the `counts` example
 *  no longer prints `refs`. One field with two readings paid for a run per facet — `refs: []` counted
 *  zero (rep-20270101T121437Z-d2948b), a `refs` token was kind-checked BEFORE it was resolved to a
 *  frozen id so every refs-bearing count was unverifiable (`answer-ref-kind-mismatch` on
 *  `counts[0].refs[0]`, rep-20270101T130330Z-a00f89). A count is now a FAMILY TOTAL and nothing else.
 *  A v14 shard was produced by a model that was SHOWN `refs`, so serving it under a v15 label is the
 *  same drift this axis exists to prevent. `COMPACT_CODEC_VERSION` did ⛔ NOT move for THIS change: a
 *  payload that omits `refs` reads exactly as it did, and one that writes it is refused BY NAME
 *  (`answer-count-refs-not-in-contract`) instead of being read as a second spelling. (The codec's own
 *  `compact/v5` move answers a DIFFERENT defect — the count judge's SCOPE, not its fields; below.)
 *
 *  ── WHY THIS LABEL MOVES AGAIN, TO v16 (task gap-domain-history-counts-drop-refs) ──────────────
 *  ⛔ A RULE ABOUT A FLAG THE PROMPT DID NOT PRINT. The shared rule and the declaration repair note
 *  both say 「a section printed with `excerptTruncated: true` must be cited with `readPrefix: true`,
 *  and one that fits the window must not」 — but the GLOBAL pass's `sections` block printed neither the
 *  flag nor the length, so a reduce reply had to GUESS. Both guesses are refused, by different codes:
 *  undeclared is `answer-truncated-citation-undeclared` (85,257 tokens) and declared-on-a-365-char
 *  section is `answer-prefix-declaration-unfounded` (80,599) — both measured in ONE paid run,
 *  `rep-20270101T153814Z-d430fb`. The reduce's header now prints `chars` and `excerptTruncated` per
 *  section token, exactly as the unit prompt always has. A v15 shard answered a header that could not
 *  decide the question, so its citations were a coin flip. */
export const COMPACT_PROMPT_VERSION = "quay-domain-history-task-prompt/v17";

/** The answer schemas a v5 reply declares. Distinct from the v4 schema strings on purpose: a reply
 *  that declares v4 in a v5 slot is `answer-contract-mismatch`, not a shape error to be patched.
 *  ⛔ UNCHANGED by the fact-citation repair: the ANSWER SHAPE did not move (an `evidence` array of
 *  tokens was always the shape); what moved is the decoder's READING of a `<t|s|f>` token, which is
 *  the codec axis below. A reply recorded under v5 therefore still names the contract it answered. */
export const COMPACT_UNIT_ANSWER_SCHEMA = "quay-domain-history-task-unit-answer/compact/v1";
export const COMPACT_SYNTHESIS_ANSWER_SCHEMA = "quay-domain-history-task-synthesis/compact/v1";

/** The codec's OWN version. Separate from the prompt version because a change to how a reply is
 *  READ is not a change to what is ASKED (Q8's lesson: the two move independently). `compact/v2` is
 *  the repair that reads `f…` citations and separates a known-wrong-kind token from an unbound id.
 *  `compact/v3` is the multi-label basis repair: a `label` basis is now read as THREE readings
 *  (`answer-basis-not-a-label` / `answer-basis-partial-label` / `answer-theme-basis-mismatch`) instead
 *  of one, because 「not a label」, 「a real label that does not cover the cluster」 and 「no member
 *  carries it」 are three different repairs. A v2 reply is therefore not servable as this codec's
 *  answer: the axis below is part of every shard cache key and of every attempt's producer identity.
 *  `compact/v4` (task gap-domain-history-truncated-citation-must-declare-prefix) reads ONE new field:
 *  a section citation of an over-window section must DECLARE `readPrefix: true`, and an `evidence`
 *  entry may be the object `{ref, readPrefix}` instead of a bare token. Both directions change how an
 *  already-shaped payload is READ — v3 ACCEPTED the bare token of a long section and now refuses it,
 *  and now accepts a spelling v3 refused as a shape error — so a v3 acceptance is not servable as this
 *  codec's answer. ⛔ No frozen material moved: `corpusDigest` is unchanged, the catalog is unchanged.
 *  `compact/v5` (task gap-domain-history-counts-drop-refs) moves the SCOPE of one reading, not its
 *  fields: a `family: "task"` count is judged against the tasks the answer was ASKED about. v4 judged
 *  every task count against the WHOLE corpus, so a UNIT answer that honestly counted its own four
 *  tasks was refused for not counting ten (rep-20270101T135653Z-cab602: `the reply counts 4 task
 *  record(s), but the frozen material holds 10`) — a refusal with no repair, since the answer was
 *  right. The reading of an already-shaped payload therefore CHANGES: `value: 4` in a four-task unit
 *  was refused under v4 and is accepted here. ⛔ Still no frozen material: `corpusDigest` and the
 *  catalog are unchanged; what moved is which frozen number a claim is compared to.
 *  `compact/v6` reads a TASK SLOT leniently: the exact `taskId` string the material prints beside a
 *  token now binds that same task instead of being refused as `answer-unknown-ref`. The synthesis
 *  header prints every task as `{ref: "t…", taskId: "gap-…"}`, so writing the id it was SHOWN is not an
 *  invention — yet two paid runs (`rep-20270101T143424Z-2fe2d7` on `scope[0].subject`,
 *  `rep-20270101T145213Z-356203` on `scope[4].subject`) were refused for exactly that, ~40k tokens
 *  each. An id naming nothing the frozen material prints is still refused, code and message unchanged.
 *  This is the same reading the `<taskId>#<hash>` leniency already applies to section citations.
 *  …and it reads TWO SPELLINGS of one evidence entry as one reading: `{ref: "s…"}` with no other key
 *  is the bare token in a wrapper (it declares nothing, and the truncation judge still runs on the
 *  section it resolves to), where v5 refused it as a shape error — `rep-20270101T145213Z-356203` spent
 *  50,061 tokens on that, on `unit.tasks[0].development.evidence[2]`. ⛔ Any other key set stays a
 *  shape error: a misspelled or extra field is never silently dropped. Both moves are folded into ONE
 *  version because v6 has no accepted shard anywhere yet — a version names one set of readings.
 *
 *  `compact/v7` stops ASKING for a comparison the reply cannot make (task
 *  gap-domain-history-counts-drop-refs). The prompt prints a section as its first 600 characters; the
 *  decoder knows exactly which sections those are and the reply does not, so requiring the reply to
 *  DECLARE it made the answer depend on an invisible threshold. Measured across three paid runs
 *  (`rep-20270101T173416Z-b9bd17` u003: 48,820 then 4,529; `rep-20270101T161808Z-4a8448` u003: 57,822;
 *  `rep-20270101T173215Z-eeb1bf` u002: 25,141) a reply declared a prefix on a section that FITS and
 *  then omitted it on a 612-char one — both spellings wrong in the same shard, because 612 and 600 are
 *  indistinguishable in the printed excerpt. The boundary is now ANNOTATED from the frozen lengths for
 *  every citation of an over-window section, and a written declaration is IGNORED (its SHAPE is still
 *  checked: a malformed field is a spelling error, ⛔ never silently dropped). Two refusal codes retire
 *  with it — `answer-truncated-citation-undeclared` and `answer-prefix-declaration-unfounded` — because
 *  ⛔ a payload this codec refuses must be one the reply could have made right, and this one could not. */
export const COMPACT_CODEC_VERSION = "quay-domain-history-task-codec/compact/v7";

/** The catalog schema a v5 reply echoes. Stated here so a stored reply names the contract it answered. */
export const COMPACT_CATALOG_SCHEMA_VERSION = REFERENCE_CATALOG_VERSION;

// ── the frozen material a v5 prompt prints ────────────────────────────────────────────────

interface CompactSectionMaterial {
  ref: string;
  heading: string;
  state: string;
  chars: number;
  excerpt: string;
  excerptTruncated: boolean;
}

function sectionMaterialOf(catalog: ReferenceCatalog, taskId: string, excerptChars: number): CompactSectionMaterial[] {
  return catalog.sections
    .filter((entry) => entry.taskId === taskId)
    .map((entry) => ({
      ref: entry.ref,
      // The frozen heading is PRESERVED AS SOURCE DATA — the model reads it, and never has to write it.
      heading: entry.heading,
      state: entry.state,
      chars: entry.excerpt.length,
      excerpt: entry.excerpt.length > excerptChars ? entry.excerpt.slice(0, excerptChars) : entry.excerpt,
      excerptTruncated: entry.excerpt.length > excerptChars,
    }));
}

function compactTaskMaterial(catalog: ReferenceCatalog, task: CorpusTask, excerptChars: number): Record<string, unknown> {
  const taskRef = catalog.tasks.find((entry) => entry.taskId === task.taskId);
  return {
    ref: taskRef === undefined ? "" : taskRef.ref,
    title: task.title,
    status: task.status,
    labels: [...task.labels],
    dependsOn: [...task.dependsOn],
    goalAc: task.goalAc,
    shape: task.shape,
    recordHash: task.recordHash,
    bodyHash: task.bodyHash,
    sections: sectionMaterialOf(catalog, task.taskId, excerptChars),
  };
}

const COMPACT_RULES = [
  "Answer with ONE JSON object and nothing else (no prose, no code fence).",
  "Cite evidence ONLY by the short `ref` tokens printed in the CATALOG. Copy a token as one unit; ⛔ never write a task id, a heading or a hash in an `evidence` array.",
  "A token has the shape `<t|s|f><tag>-<nn>`: `t…` names a task, `s…` names one frozen section, `f…` names one frozen fact. A token that is not printed in this prompt is refused by name — the runtime never guesses what a mistyped token meant.",
  // ── WHERE EACH KIND MAY BE USED (stated once, consistently, because the paid pilot's reply cited
  // a `f…` token the prompt had printed and the decoder refused it as if it were invented).
  "WHICH KIND GOES WHERE: `t…` ONLY in a task slot (`taskRef`, a relation `from`/`to`, a theme member, an edge endpoint). An `evidence` array takes `s…` and `f…` alike — a frozen span and a frozen fact are both admissible evidence. `f…` is ⛔ never an endpoint and `t…` is ⛔ never evidence. A known token used in the wrong slot is refused as a KIND MISMATCH, not as an unknown id.",
  "A fact supports a statement about a task ONLY if its own frozen record names that task (a task row's `goal_ac`, a commit's message link, an event's association). ⛔ A fact printed here for another task does not become evidence about this one.",
  // ── A BOUNDED VIEW IS NOT THE CORPUS (task gap-domain-history-bounded-view-claims) ────────────
  // Both rules below are about material this prompt ALREADY marks as bounded — a truncated section
  // and a capped fact family — and the replies that broke them were green on every validator, because
  // a negative existential about a window is not a false citation. ⛔ Neither rule relaxes a check.
  "A section printed with `excerptTruncated: true` is a PREFIX of the frozen section — you are reading its first characters, not the whole of it. ⛔ Never report that the record does not say, never states, omits or leaves out something on the strength of a truncated excerpt: what sits past the window is NOT VISIBLE, and the honest reading of not-visible is `null` (or the item simply not made) — ⛔ never 「the source does not contain it」.",
  // ── THE SAME BOUNDARY, AS A FIELD THE DECODER CHECKS (task
  //    gap-domain-history-truncated-citation-must-declare-prefix) ─────────────────────────────────
  // The rule above is a PROMPT rule, and a prompt rule measurably did not work: three published
  // reports cited a section and asserted something only its prefix supports. So a citation of a
  // truncated section must now DECLARE it, and the decoder refuses one that does not. The spelling is
  // stated exactly, because it is the thing the judge parses.
  "CITING A LONG SECTION: a section printed with `excerptTruncated: true` was shown to you only as its PREFIX — its first characters. You do NOT have to DECLARE that: the report records the boundary from the frozen lengths for you, so cite such a section like any other. But ⛔ never report that the record does not say, never states, omits or leaves out something on the strength of a truncated excerpt: what sits past the window is NOT VISIBLE, and the honest reading of not-visible is `null` (or the item simply not made).",
  "A fact family prints its own `recordCount` beside the rows this prompt prints for it, and those rows can be FEWER than that count. Any count you state comes from `recordCount`: ⛔ never count the rows printed here, and ⛔ never report the printed slice as the family's size.",
  "Domain structure belongs in the named fields (theme, member, relation, development, openItem). Do NOT encode structure in a `claims` array or in a free-text claim string.",
  "A theme's members keep the ORIGINAL label sets they carry in the frozen rows: a many-label member is not reduced to one label.",
  "Theme similarity alone does NOT merge two subjects: every member must be listed under the theme the reply means, with the labels that put it there.",
  "A relation between two units needs at least TWO evidence tokens, one citing each side. Repetition is not a second side: two tokens that name the SAME object (or one fact that happens to name both tasks) are one citation.",
  "Fields that do not apply are null (never \"\"), and a reading you did not make is null — never 0.",
  "Echo `catalogDigest` and `corpusDigest` VERBATIM from the header: they bind this answer to the exact material and catalog it was produced from.",
];

// ── the MAP prompt ────────────────────────────────────────────────────────────────────────
// (`QUANTITATIVE_CLAIMS_RULE` lives in `task-prompts.ts` and is imported: the v4 and compact
// contracts must print the SAME sentence, so a reply cannot be judged against wording only one of
// them taught.)

export interface CompactUnitPromptInput {
  unit: TaskUnit;
  corpus: TaskCorpus;
  inputHash: string;
  /** How much of one frozen excerpt the prompt prints (the codec always hashes the FULL span). */
  excerptChars?: number;
  /** The observed fact instruction set, injected so this module does not re-word the smoke test's
   *  wording; defaults to the shipping unit instructions. */
  factInstructions?: readonly string[];
}

/** Build the catalog a unit shard's prompt prints. Exported so the analyzer, the checker and the
 *  tests all bind the SAME catalog for a given (corpus, shard, run) — a second derivation would make
 *  「the token the prompt printed」 and 「the token the codec resolves」 two different tables. */
/** The facts ONE prompt actually printed, resolved back to the corpus's own fact objects. ⛔ This is
 *  the ONLY place the catalog's fact selection is decided, and it decides it from the PROMPT
 *  MATERIAL (`promptFacts`) rather than from the corpus — a catalog bound from the corpus would
 *  offer tokens for facts the family's print limit kept off the page. */
function printedFacts(corpus: TaskCorpus, material: { families: ReadonlyArray<{ source: string; facts: ReadonlyArray<{ factId: string }> }> } | null): CorpusFact[] {
  if (material === null || corpus.facts === null) return [];
  const out: CorpusFact[] = [];
  for (const family of material.families) {
    for (const fact of family.facts) {
      const resolved = corpus.facts.byId.get(`${family.source}:${fact.factId}`);
      if (resolved !== undefined) out.push(resolved);
    }
  }
  return out;
}

export function unitCatalogOf(corpus: TaskCorpus, unit: TaskUnit, inputHash: string): ReferenceCatalog {
  return buildReferenceCatalog({
    corpus,
    shardId: unit.shardId,
    inputHash,
    taskIds: unit.taskIds,
    facts: printedFacts(corpus, unitFactMaterial(corpus, unit.taskIds)),
  });
}

export function synthesisCatalogOf(corpus: TaskCorpus, inputHash: string, units: ReadonlyArray<SynthesisUnitInput>): ReferenceCatalog {
  return synthesisCatalogOfMaterial(corpus, inputHash, synthesisFactMaterial(corpus, units ?? []));
}

/** The synthesis catalog built from a fact selection the CALLER already made. ⛔ This is the seam
 *  that keeps the catalog and the prompt's FACTS block from drifting: `compactSynthesisPromptResult`
 *  computes the selection ONCE (`synthesisFactMaterial`) and hands the SAME object to both. A second
 *  `synthesisFactMaterial` call would produce a second selection, and 「the material the model was
 *  shown」 and 「the tokens it may cite」 would then be two different tables while both looked right
 *  (硬规则 5b; measured cause of `answer-unit-evidence-unprintable` on
 *  `rep-20261231T145156Z-881bb1`). Exported for the same reason the zero-model coverage check
 *  (`plugin/scripts/domain-history-synthesis-coverage-check.ts`) must bind the catalog the prompt
 *  WOULD print — including when it is asked to bind one a probe deliberately leaves facts out of. */
export function synthesisCatalogOfMaterial(corpus: TaskCorpus, inputHash: string, material: PromptFacts | null): ReferenceCatalog {
  return buildReferenceCatalog({
    corpus,
    shardId: TASK_SYNTHESIS_SHARD_ID,
    inputHash,
    taskIds: corpus.tasks.map((task) => task.taskId),
    facts: printedFacts(corpus, material),
  });
}

/** The MAP prompt of the v5 contract. ⛔ Pure: same arguments ⇒ same bytes, which is what makes
 *  `sha256(prompt)` a real shard-cache axis. */
export function compactUnitPrompt(input: CompactUnitPromptInput): string {
  const catalog = unitCatalogOf(input.corpus, input.unit, input.inputHash);
  const excerptChars = input.excerptChars ?? 600;
  const tasks = input.unit.taskIds
    .map((taskId) => input.corpus.byId.get(taskId))
    .filter((task): task is CorpusTask => task !== undefined);
  const facts = unitFactMaterial(input.corpus, input.unit.taskIds);
  const header = {
    prompt: COMPACT_PROMPT_VERSION,
    pass: "task-units",
    answerSchema: COMPACT_UNIT_ANSWER_SCHEMA,
    shardId: input.unit.shardId,
    unitId: input.unit.unitId,
    inputHash: input.inputHash,
    workspaceScope: input.corpus.scope,
    // SAME derivation as v4 ⇒ the corpus binding does not move when the ANSWER FORMAT does. A reply
    // produced for this corpus under either contract carries the same `corpusDigest`.
    corpusDigest: corpusDigestOf(tasks.map(promptTaskOf), true, undefined, facts),
    catalogDigest: catalog.digest,
    catalog: catalogIndexOf(catalog),
    tasks: tasks.map((task) => compactTaskMaterial(catalog, task, excerptChars)),
    ...(facts ? { facts: printFactsForUnit(input.corpus, input.unit, catalog) } : {}),
  };
  const answer = {
    schema: COMPACT_UNIT_ANSWER_SCHEMA,
    shardId: input.unit.shardId,
    unitId: input.unit.unitId,
    corpusDigest: "<echo the header's corpusDigest verbatim>",
    catalogDigest: "<echo the header's catalogDigest verbatim>",
    tasks: [{
      taskRef: "t<tag>-<nn>",
      themeKeys: ["<stable key of a theme this task belongs to>"],
      claimedStatus: "<the status you read, or null>",
      development: {
        expectation: "<what the frozen material expects of this task>",
        interpretation: "<what the material shows about it>",
        currentBoundary: "<where the record stops>",
        evidence: ["s<tag>-<nn>", "f<tag>-<nn>"],
      },
      openItems: [{
        kind: "<the source's own kind, e.g. unfinished-task / needs-human-verification / documentation-gap>",
        question: "<the question this item raises>",
        reason: "<why it is open, or null>",
        category: "<a grouping label, or null>",
        status: "<the source's own status word, or null>",
        evidence: ["s<tag>-<nn>", "f<tag>-<nn>"],
      }],
    }],
    relations: [{
      kind: "<the ORIGINAL kind, e.g. depends_on / precedes / complements>",
      direction: "forward | reverse | bidirectional | undirected",
      from: "t<tag>-<nn>",
      to: "t<tag>-<nn>",
      labels: ["<source labels on the relation, may be empty>"],
      note: "<what this relation means in your reading>",
      evidence: ["s<tag>-<nn>", "s<tag>-<nn>"],
    }],
    // ── THE TWO STRUCTURED QUANTITATIVE FAMILIES (task
    //    gap-domain-history-structured-quantitative-claims) ──────────────────────────────────────
    // ⛔ A count is a FAMILY TOTAL: `{family, value}` and NOTHING ELSE (task
    // gap-domain-history-counts-drop-refs). `refs` is not part of this contract — a payload that writes
    // it is refused BY NAME — because one field with two readings (「the family's size」 /
    // 「these records」) cost a paid run per facet. The number is checked against the frozen family's
    // printed `recordCount`, so a wrong one is refused by name.
    // ⛔ Omit both arrays entirely when you assert neither — an empty array says 「I counted zero」.
    counts: [{ family: "<a fact family printed in FACT FAMILIES, or `task`>", value: 42 }],
    scope: [{ subject: "t<tag>-<nn>", inUnit: true }],
  };
  return [
    JSON.stringify(header, null, 2),
    "",
    "INSTRUCTIONS",
    `SCOPE: this analysis reads the source family/families printed in the FACT FAMILIES block, plus \`task\`. A family this run did not collect has NO count at all — do not report any family as evaluated, evaluated-zero, or empty.`,
    ...COMPACT_RULES.map((rule) => `- ${rule}`),
    ...(input.factInstructions ?? []).map((rule) => `- ${rule}`),
    "- One `tasks` entry per task printed above — no more, no fewer.",
    "- Every `relations` entry must name two DIFFERENT task refs from this unit.",
    QUANTITATIVE_CLAIMS_RULE,
    "",
    "ANSWER SHAPE (a description, not a schema; the codec is the authority):",
    JSON.stringify(answer, null, 2),
    "",
  ].join("\n");
}

/** The facts block a v5 unit prompt prints. ⛔ The SAME selection `unitFactMaterial` made (the
 *  catalog's own selection uses the same rule), printed with its own token beside each fact so the
 *  material the model reads and the tokens it may cite are ONE list. The catalog is passed in — a
 *  second `unitCatalogOf` call would bind a catalog under a different `inputHash` and print tokens
 *  the decoder would then read as foreign. */
function printFactsForUnit(corpus: TaskCorpus, unit: TaskUnit, catalog: ReferenceCatalog): unknown {
  const material = unitFactMaterial(corpus, unit.taskIds);
  if (material === null) return null;
  return {
    ...material,
    refs: catalog.facts.map((entry) => ({ ref: entry.ref, source: entry.source, factId: entry.factId })),
  };
}

// ── PROJECTION: a unit answer's citations are PRINTED AS TOKENS ──────────────────────────
//
// ── THE DEFECT THIS BLOCK REPLACES (task
//    gap-domain-history-synthesis-units-printed-in-v4-citation-form) ────────────────────────────
// The GLOBAL prompt prints each unit's DECODED answer so the reduce can carry the unit's readings
// unchanged. It used to print that answer VERBATIM, and a decoded answer's evidence is a v4 object:
//
//   {"evidenceId":"ev:…","locator":{"source":"task","ref":"<taskId>","selector":"<heading>"},
//    "spans":[{"excerptHash":"…"}],…}
//
// while the SAME prompt's rules demand citations be the `s…`/`f…` tokens it printed, and its
// synthesis instruction demands each unit's relations be carried unchanged INCLUDING their evidence.
// ⇒ 「carry it unchanged」 was unsatisfiable as printed: the model either re-reads the answer (and
// breaks the rule) or copies it (and is refused). Q8's round 10 (`rep-20261231T135329Z-4e0ce0`)
// measured exactly that — attempt 2 copied `gap-domain-history-shared-report-runtime#4801-f42d03385cd3`
// out of this very block and was refused `answer-unknown-ref`. The ids and hashes were REAL; the
// prompt taught a spelling the codec forbids.
//
// ── WHAT IT DOES NOW, AND WHY IT IS NOT A JUDGEMENT CHANGE ───────────────────────────────────
// Every evidence reference in `units[].answer` is resolved back to the object it names and printed as
// the token THIS catalog bound for that object — the same `taskRefFor`-style projection `taskRefs`
// one field above already performs, over the same catalog, with no second mapping table. The printed
// answer is therefore the SAME reading in the ONE spelling the decoder accepts: 「carry it unchanged」
// becomes both satisfiable and the only correct action.
// ⛔ The decoder is untouched — it still accepts only tokens and still refuses a `taskId#hash`.
// ⛔ An answer whose citation this catalog binds NO token for is a NAMED refusal
// (`answer-unit-evidence-unprintable`) at prompt-build time; a silent fallback to the v4 form would
// re-introduce the very spelling this block exists to remove.

/** Is this object the DECODED `EvidenceRef` shape the shipping codec builds (`{locator, spans}`)?
 *  Read BY POSITION (硬规则 2): the answer's evidence arrays carry exactly this shape, and nothing
 *  else in a decoded answer does — a heading or a token that merely MENTIONS `locator` is not one. */
function isDecodedEvidenceRef(value: unknown): boolean {
  return isPlainRecord(value) && isPlainRecord(value.locator) && Array.isArray(value.spans);
}

/** The catalog token THIS prompt printed for one decoded evidence reference, or a refusal that says
 *  why it cannot be printed.
 *
 *  A section reference names its occurrence by (taskId, heading, excerptHash) — the SAME triple the
 *  shipping codec re-derives (`evidenceRefOfSection`), so repeated headings stay distinguishable. A
 *  fact reference names its object by (source family, factId, rawHash). ⛔ Exactly ONE entry must
 *  match: 「two candidate tokens」 is not a token, and picking the first would print a citation of
 *  something else. */
function catalogTokenOfEvidence(
  catalog: ReferenceCatalog,
  evidence: unknown,
  subject: string,
): AnalyzerOk<string> | AnalyzerRefusal {
  const ref = evidence as { locator: Record<string, unknown>; spans: unknown[] };
  const source = typeof ref.locator.source === "string" ? ref.locator.source : "";
  const named = typeof ref.locator.ref === "string" ? ref.locator.ref : "";
  const selector = typeof ref.locator.selector === "string" ? ref.locator.selector : null;
  const span = ref.spans.length > 0 && isPlainRecord(ref.spans[0]) ? ref.spans[0] : null;
  const excerptHash = span !== null && typeof span.excerptHash === "string" ? span.excerptHash : null;
  const rawHash = span !== null && typeof span.rawHash === "string" ? span.rawHash : null;
  const matches: string[] = source === "task"
    ? catalog.sections
      .filter((entry) => entry.taskId === named && entry.heading === selector && (excerptHash === null || entry.excerptHash === excerptHash))
      .map((entry) => entry.ref)
    : catalog.facts
      .filter((entry) => entry.source === source && entry.factId === named && (rawHash === null || entry.rawHash === rawHash))
      .map((entry) => entry.ref);
  if (matches.length === 1) return { ok: true, value: matches[0] };
  const what = source === "task"
    ? `section ${JSON.stringify(selector)} of task ${JSON.stringify(named)} (excerptHash ${JSON.stringify(excerptHash)})`
    : `${JSON.stringify(source)} fact ${JSON.stringify(named)} (rawHash ${JSON.stringify(rawHash)})`;
  if (matches.length === 0) {
    return refuseAnalyzer(
      "answer-unit-evidence-unprintable",
      subject,
      `the unit answer cites ${what}, and the catalog this prompt prints binds NO token for it — projecting the citation is impossible, and printing it in the v4 form would teach the spelling the codec refuses (a fact the family's print limit kept off the page is the ordinary cause; ⛔ 「no token」 is not 「no citation」)`,
    );
  }
  return refuseAnalyzer(
    "answer-unit-evidence-unprintable",
    subject,
    `the unit answer cites ${what} and the catalog binds ${matches.length} tokens for it (${matches.join(", ")}) — a citation that resolves to several tokens names no object, so there is no honest spelling to print`,
  );
}

/** Project ONE value of a decoded unit answer: every evidence reference becomes the catalog token
 *  this prompt printed for it, everything else is carried through unchanged.
 *
 *  The walk is STRUCTURAL rather than a list of known evidence paths (`development.evidence`,
 *  `openItems[].evidence`, `relations[].evidence`): a second list of paths would go stale the moment
 *  the answer shape gained a citation slot, and the failure would be silent (the new slot printed in
 *  the v4 form the rules refuse). ⛔ Nothing is dropped or re-ordered: an array keeps its length. */
function projectUnitAnswerValue(
  catalog: ReferenceCatalog,
  value: unknown,
  subject: string,
): AnalyzerOk<unknown> | AnalyzerRefusal {
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const [index, entry] of value.entries()) {
      const projected = projectUnitAnswerValue(catalog, entry, `${subject}[${index}]`);
      if (isAnalyzerRefusal(projected)) return projected;
      out.push(projected.value);
    }
    return { ok: true, value: out };
  }
  if (!isPlainRecord(value)) return { ok: true, value };
  if (isDecodedEvidenceRef(value)) return catalogTokenOfEvidence(catalog, value, subject);
  const out: Json = {};
  for (const [key, entry] of Object.entries(value)) {
    const projected = projectUnitAnswerValue(catalog, entry, `${subject}.${key}`);
    if (isAnalyzerRefusal(projected)) return projected;
    out[key] = projected.value;
  }
  return { ok: true, value: out };
}

/** One `units[]` block entry: the SAME unit, with its answer's citations printed as tokens. `null`
 *  (a unit that has not been answered yet) stays `null` — ⛔ 「not answered」 is not 「an empty answer」. */
function projectUnitAnswer(catalog: ReferenceCatalog, unit: SynthesisUnitInput): AnalyzerOk<unknown> | AnalyzerRefusal {
  const answer = unit.answer === null || unit.answer === undefined
    ? { ok: true as const, value: null }
    : projectUnitAnswerValue(catalog, unit.answer, `units[${unit.unitId}].answer`);
  if (isAnalyzerRefusal(answer)) return answer;
  return { ok: true, value: answer.value };
}

/** The named refusal a prompt BUILD failed with, as an exception.
 *
 *  The message is `code: subject: reason` — the shape the runtime already throws at its own
 *  request-building seam (`report-service.ts`, `requestEnvelopeProblem`), so a caller that surfaces
 *  the failure as text still names the reading instead of printing an anonymous Error. The typed
 *  `refusal` is carried for a caller that can propagate a value; ⛔ this is never a silent fallback. */
export class CompactSynthesisPromptRefusal extends Error {
  readonly refusal: AnalyzerRefusal;
  constructor(refusal: AnalyzerRefusal) {
    super(`${refusal.code}: ${refusal.subject}: ${refusal.reason}`);
    this.name = "CompactSynthesisPromptRefusal";
    this.refusal = refusal;
  }
}

// ── the GLOBAL prompt ─────────────────────────────────────────────────────────────────────

export interface CompactSynthesisPromptInput {
  corpus: TaskCorpus;
  inputHash: string;
  units: ReadonlyArray<SynthesisUnitInput>;
  factInstructions?: readonly string[];
}

/** The GLOBAL prompt, or a NAMED refusal when a unit answer cites an object this prompt's catalog
 *  cannot print (see the projection block above). The value form exists so the refusal is a READING
 *  and not an exception wherever a caller can propagate it. */
export function compactSynthesisPromptResult(input: CompactSynthesisPromptInput): AnalyzerOk<string> | AnalyzerRefusal {
  // ── ONE SELECTION, TWO READERS (task gap-domain-history-synthesis-catalog-must-cover-unit-citations) ──
  // The FACTS block the model reads and the CATALOG it may cite are two views of the SAME selection:
  // the family prefix UNION every fact a unit answer cites. Computed HERE, once, and handed to both —
  // the catalog is built from this very object, ⛔ never from a second `synthesisFactMaterial` call.
  const facts = synthesisFactMaterial(input.corpus, input.units);
  const catalog = synthesisCatalogOfMaterial(input.corpus, input.inputHash, facts);
  const tasks = [...input.corpus.tasks].sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0));
  const units: unknown[] = [];
  for (const unit of [...input.units].slice().sort((a, b) => (a.unitId < b.unitId ? -1 : a.unitId > b.unitId ? 1 : 0))) {
    const projected = projectUnitAnswer(catalog, unit);
    if (isAnalyzerRefusal(projected)) return projected;
    units.push({ unitId: unit.unitId, taskRefs: unit.taskIds.map((taskId) => taskRefFor(catalog, taskId)), answer: projected.value });
  }
  const header = {
    prompt: COMPACT_PROMPT_VERSION,
    pass: "task-synthesis",
    answerSchema: COMPACT_SYNTHESIS_ANSWER_SCHEMA,
    shardId: TASK_SYNTHESIS_SHARD_ID,
    inputHash: input.inputHash,
    workspaceScope: input.corpus.scope,
    // ── THE DIGEST BINDS THE READINGS, NOT THE PRINT FORMAT ──────────────────────────────────────
    // `input.units` — the DECODED answers — even though the block below prints their projections.
    // The binding must name the material the reply is JUDGED against (`checkSynthesisPayload` /
    // `checkSynthesisReduce` re-derive it from the same decoded answers), and a token's meaning is
    // the frozen object it names: a digest over the printed spelling would bind the reply to a
    // FORMAT and would make every stored synthesis reply undecodable after a presentation change.
    corpusDigest: corpusDigestOf(tasks.map(promptTaskOf), false, input.units, facts),
    catalogDigest: catalog.digest,
    catalog: catalogIndexOf(catalog),
    units,
    tasks: tasks.map((task) => ({
      ref: taskRefFor(catalog, task.taskId),
      taskId: task.taskId,
      status: task.status,
      labels: task.labels,
      dependsOn: task.dependsOn,
      goalAc: task.goalAc,
      shape: task.shape,
      recordHash: task.recordHash,
      // ── THE WINDOW IS PRINTED, SO THE DECLARATION RULE IS DECIDABLE HERE ──────────────────────
      // (task gap-domain-history-counts-drop-refs). The shared rule and the repair note both say
      // 「a section printed with `excerptTruncated: true` must be cited with `readPrefix: true`」 —
      // and THIS header used to print neither the flag nor the length, so in the reduce the reply had
      // to GUESS. Both guesses are refused: undeclared is `answer-truncated-citation-undeclared`,
      // declared-on-a-short-section is `answer-prefix-declaration-unfounded` — measured twice in one
      // paid run (`rep-20270101T153814Z-d430fb`: 85,257 tokens, then 80,599). The unit prompt has
      // always printed the flag (`CompactSectionMaterial`); the reduce now prints it too.
      sections: catalog.sections
        .filter((entry) => entry.taskId === task.taskId)
        .map((entry) => ({
          ref: entry.ref,
          heading: entry.heading,
          state: entry.state,
          // ⛔ The FROZEN length and the SHIPPING window — the same two numbers the codec compares
          // when it refuses, ⛔ never a number the reply supplies.
          chars: entry.excerpt.length,
          excerptTruncated: entry.excerpt.length > TASK_SECTION_EXCERPT_CHARS,
        })),
    })),
    ...(facts ? { facts } : {}),
  };
  const answer = {
    schema: COMPACT_SYNTHESIS_ANSWER_SCHEMA,
    shardId: TASK_SYNTHESIS_SHARD_ID,
    corpusDigest: "<echo the header's corpusDigest verbatim>",
    catalogDigest: "<echo the header's catalogDigest verbatim>",
    themes: [{
      key: "<stable theme key>",
      title: "<the theme's name>",
      summary: "<one or two sentences>",
      labels: ["<the cluster's labels; each must appear on at least one member>"],
      members: [{ taskRef: "t<tag>-<nn>", labels: ["<a SUBSET of that task's frozen labels printed above — at least one, ⛔ never a label the row does not carry, ⛔ never the theme key>"] }],
      basis: { kind: "label | dependency-edge | none", value: "<ONE label that every member carries (⛔ never several labels joined together), or one edge written \"t…->t…\" / \"t…→t…\", or null>" },
      evidence: ["s<tag>-<nn>", "f<tag>-<nn>"],
    }],
    relations: [{
      kind: "<the ORIGINAL kind>",
      direction: "forward | reverse | bidirectional | undirected",
      from: "t<tag>-<nn> | <theme key>",
      to: "t<tag>-<nn> | <theme key>",
      labels: ["<source labels on the relation, may be empty>"],
      note: "<the unit's own `note` for this relation, copied VERBATIM — ⛔ never a new reading of your own>",
      evidence: ["s<tag>-<nn>", "s<tag>-<nn>"],
    }],
    // The SAME two structured families the map pass answers with, carried through the reduce. A count
    // or a membership stated in a `summary` is prose nothing can check (task
    // gap-domain-history-structured-quantitative-claims); in `counts`/`scope` it is refused by name
    // when it disagrees with the frozen material. ⛔ A count is a FAMILY TOTAL `{family, value}` — no
    // `refs` (task gap-domain-history-counts-drop-refs).
    counts: [{ family: "<a fact family printed in FACT FAMILIES, or `task`>", value: 42 }],
    scope: [{ subject: "t<tag>-<nn>", inUnit: true }],
  };
  const prompt = [
    JSON.stringify(header, null, 2),
    "",
    "INSTRUCTIONS",
    `SCOPE: this analysis reads the source family/families printed in the FACT FAMILIES block, plus \`task\`. A family this run did not collect has NO count at all — do not report any family as evaluated, evaluated-zero, or empty.`,
    ...COMPACT_RULES.map((rule) => `- ${rule}`),
    ...(input.factInstructions ?? []).map((rule) => `- ${rule}`),
    "- This is the GLOBAL pass over the units listed above: a relation whose two endpoints sit in DIFFERENT units is exactly what this pass exists to record.",
    "- Every relation a unit pass recorded must be carried here UNCHANGED — same kind, direction, from, to, note and evidence tokens. The global pass REDUCES the units; ⛔ it does not rewrite or drop their readings.",
    QUANTITATIVE_CLAIMS_RULE,
    "- `scope` here is read against the UNION of the units listed above: `inUnit: true` ⇔ the subject sits in one of them, `inUnit: false` ⇔ it does not.",
    // ── THE SHAPE MUST NOT TEACH A SPELLING THE VALIDATOR REFUSES ────────────────────────────────
    // (task gap-domain-history-synthesis-shape-teaches-unrefusable-spelling). Both rules below state
    // constraints the codec ALREADY enforces; they add no leniency. They exist because the shape
    // block used to invite the opposite of what the validator demands, and a reply that follows the
    // example more closely than the prose is refused for obeying the example:
    //   · `note` was 「what this relation means in your reading」 while `checkSynthesisReduce` compares
    //     the note BYTE FOR BYTE against the unit's (task-codec.ts — `answer-relation-drift`). Q8's
    //     round-9 synthesis did exactly that and was refused (rep-20261231T102225Z-52c050).
    //   · a member's `labels` read 「that member's ORIGINAL labels for this theme」 while the codec
    //     requires a SUBSET of the frozen row's own labels (`answer-unlabelled-member`). wesep-js was
    //     refused for assigning a theme label to a row that does not carry it.
    "- A relation's `note` and `evidence` are COPIED from the unit answer that recorded it — ⛔ not a new reading, ⛔ not a better citation: this pass may ADD relations of its own, but a relation it carries keeps the unit's own wording and the unit's own tokens.",
    "- A member's `labels` are a SUBSET of that task's frozen `labels` printed in the task rows above, and at least one: ⛔ never a label the row does not carry, and ⛔ never the theme key. The theme's own `labels` array is what names the grouping; a member's array is what the row reads.",
    // ── HOW A CLUSTER'S BASIS IS SPELLED (task gap-domain-history-compact-theme-basis-idiom) ──────
    // The paid pilot's `themes[1]` was grouped by THREE labels (["gap","defect","layout"]) and had no
    // legal spelling for that: a `label` basis under-stated it and `none` denied it, so the reply
    // invented the hyphen-join of its own `labels` array and the codec refused it (correctly). The
    // rule below is what makes the honest spelling expressible; ⛔ it does not weaken the check —
    // a label basis still has to be carried by EVERY member.
    "- A `label` basis names exactly ONE frozen label, and that label must be carried by EVERY member of the theme. It is ⛔ not the theme key, and ⛔ never several labels joined into one name: a theme whose `labels` are \"gap\", \"defect\" and \"layout\" does NOT have the basis \"gap-defect-layout\" — no member carries a label by that name, so that reading is refused.",
    "- When no single label is carried by EVERY member — the ordinary case of a theme grouped by several labels — say `{\"kind\":\"none\",\"value\":null}`: the theme's own `labels` array carries the grouping, and the codec has already checked each of those labels against the members. A `none` basis therefore does ⛔ not mean 「grouped by nothing」; it means 「not grouped by one label or one edge」.",
    "- A `dependency-edge` basis names ONE frozen edge, exactly two non-empty task REFS joined by ONE arrow: either ASCII `->` or the Unicode right arrow `→` (e.g. `t7f3a12-01->t7f3a12-02`). Any other spelling is a format error; an edge the frozen corpus does not carry is a false claim.",
    "",
    "ANSWER SHAPE (a description, not a schema; the codec is the authority):",
    JSON.stringify(answer, null, 2),
    "",
  ].join("\n");
  return { ok: true, value: prompt };
}

/** The GLOBAL prompt's shipping entry. Same bytes as {@link compactSynthesisPromptResult}; a refusal
 *  is THROWN as {@link CompactSynthesisPromptRefusal} because a prompt builder has no refusal-shaped
 *  return, and returning a prompt anyway would print the v4 spelling this contract removes. */
export function compactSynthesisPrompt(input: CompactSynthesisPromptInput): string {
  const built = compactSynthesisPromptResult(input);
  if (isAnalyzerRefusal(built)) throw new CompactSynthesisPromptRefusal(built);
  return built.value;
}

function taskRefFor(catalog: ReferenceCatalog, taskId: string): string | null {
  const entry = catalog.tasks.find((candidate) => candidate.taskId === taskId);
  return entry === undefined ? null : entry.ref;
}

// ── translation: compact payload → the legacy payload the SHIPPING codec judges ────────────

type Json = Record<string, unknown>;

/** The reply's declaration half, checked ONCE for both front-ends: the contract it names must be
 *  THIS one. A v4 reply replayed into a v5 slot is `answer-contract-mismatch` — a different reading
 *  from 「the shape is wrong」, because the reply is internally consistent, just for another request. */
function checkDeclaration(
  payload: Json,
  schema: string,
  expectedShardId: string,
  expectedUnitId: string | null,
  catalog: ReferenceCatalog,
  subject: string,
): AnalyzerRefusal | null {
  if (payload.schema !== schema) {
    return refuseAnalyzer(
      "answer-contract-mismatch",
      expectedShardId,
      `the reply declares schema ${JSON.stringify(payload.schema)} but shard ${JSON.stringify(expectedShardId)} was asked under ${JSON.stringify(schema)} — a reply produced for another answer contract cannot be replayed as this run's answer`,
    );
  }
  if (payload.shardId !== expectedShardId) {
    return refuseAnalyzer(
      "answer-wrong-shard",
      expectedShardId,
      `the reply answers shard ${JSON.stringify(payload.shardId)} — a recording for another shard is not this shard's answer`,
    );
  }
  if (expectedUnitId !== null && payload.unitId !== expectedUnitId) {
    return refuseAnalyzer("answer-wrong-shard", expectedShardId, `the reply names unit ${JSON.stringify(payload.unitId)} but this shard is ${JSON.stringify(expectedUnitId)}`);
  }
  if (payload.catalogDigest !== catalog.digest) {
    return refuseAnalyzer(
      "answer-catalog-drift",
      expectedShardId,
      `the reply echoes catalogDigest ${JSON.stringify(payload.catalogDigest)} but this shard's catalog is ${catalog.digest.slice(0, 12)}… — the reply answers a catalog this run does not hold`,
    );
  }
  void subject;
  return null;
}

// ── A TOKEN INSIDE PROSE IS STILL A REFERENCE (task gap-domain-history-prose-token-resolution) ──
//
// ── THE DEFECT THIS CLOSES, MEASURED ON A PUBLISHED REPORT ────────────────────────────────────
// The independent review of `rep-20270101T061738Z-852dd9` (quay-cohort, v11) sampled 32 items and
// found 27 supported, 5 adverse. One of the five was a NEW KIND: the relation `rel:15623fedbdf32181`
// said 「task tbbd11d-02 consumes … that tbbd11d-01 establishes」 — and `tbbd11d` occurs ZERO times in
// the frozen `snapshot.json` and `plan.json`, only in that one note. Two fabricated task tokens, in a
// sentence, in prose.
//
// EVERY VALIDATOR PASSED IT, and the reason is structural rather than an oversight in one of them:
// tokens are resolved in the STRUCTURED slots (`evidence[]`, `from`/`to`, `taskRef`,
// `members[].taskRef`, `basis.value`) — each of which has its own resolution check and its own named
// refusal — and prose is, by construction, the material no validator reads. A reply could therefore
// invent a token-shaped referent, say anything it liked about it, and nothing noticed.
//
// ── WHAT IS SCANNED, AND WHAT IS NOT ─────────────────────────────────────────────────────────
// `PROSE_SLOTS` is the ONE enumeration: every field of each compact answer object whose value is a
// SENTENCE the reply writes rather than a token, an enum, a label or a count. ⛔ Not a walk over
// arbitrary JSON: a scan that visits whatever it finds cannot state which slots the contract carries,
// and would start judging material the contract never asked for. And ⛔ not the structured citation
// slots — they already resolve, and re-scanning them here would make one defect report two codes.
//
// ── WHAT IS LEGAL, AND WHAT IS REFUSED ──────────────────────────────────────────────────────
// A token the shard's catalog BINDS is legal in prose: a note legitimately refers back to a ref the
// reply already cites, and refusing that would reject correct answers. A token-SHAPED substring the
// catalog does NOT bind is `answer-prose-ref-unresolved`, naming the field path, the token and the
// shard. ⛔ Text that is not token-shaped is never refused — no reading of a sentence, no language
// judgement, no `answer-...` opinion about what a note MEANS. This is a resolution check on a
// reference, in the one place references were not being resolved.
//
// ── NO VERSION AXIS MOVES FOR THIS CHECK, AND THAT IS ITS OWN ARGUMENT ───────────────────────
// ⛔ The prompt bytes do not move (no rule was added to `COMPACT_RULES` for the prose check: the
// correction reaches the model through the REPAIR NOTE, which carries the refusal's code, subject and
// reason), and the codec axis did not move for it either: it labels how an ACCEPTED payload is READ,
// and every payload this check accepts reads exactly as it did before — the check only REFUSES more
// (the same distinction `answer-relation-direction-contradicts-frozen` records). A reply refused here
// is re-asked instead of served, which is the whole intended effect. ⚠️ THE AXES NAMED IN THE PREVIOUS
// SENTENCE ARE THE ONES THIS CHECK LEFT ALONE; the shipping axes themselves sit at v12 / `compact/v4`,
// moved by task gap-domain-history-truncated-citation-must-declare-prefix for its OWN reasons (a prompt
// rule AND a new reading of the same payloads) — ⛔ that task's move is not evidence that a
// refusals-only change needs one.

/** Which answer object's prose is being scanned. Two shapes, two tables — ⛔ never one merged list,
 *  because a slot that exists in one shape and not the other would silently become dead code. */
type ProseAnswerShape = "unit" | "synthesis";

/** THE ONE ENUMERATION of the contract's prose slots, as paths over each answer object's OWN shape
 *  (`*` = one array element). Derived from the shipping answer schema, not guessed: `development` is
 *  where the unit answer states what a task EXPECTS, what the record SHOWS and where it STOPS;
 *  `openItems[]` is where it asks a QUESTION (and, when it gives one, a `reason`); a theme is named
 *  by `title` and described by `summary`; a relation states what it MEANS in `note`. Every other
 *  field in these objects is a token, an enum, a label list, a count or a digest. */
const PROSE_SLOTS: Readonly<Record<ProseAnswerShape, ReadonlyArray<readonly string[]>>> = Object.freeze({
  unit: Object.freeze([
    Object.freeze(["tasks", "*", "development", "expectation"]),
    Object.freeze(["tasks", "*", "development", "interpretation"]),
    Object.freeze(["tasks", "*", "development", "currentBoundary"]),
    Object.freeze(["tasks", "*", "openItems", "*", "question"]),
    Object.freeze(["tasks", "*", "openItems", "*", "reason"]),
    Object.freeze(["relations", "*", "note"]),
  ] as ReadonlyArray<readonly string[]>),
  synthesis: Object.freeze([
    Object.freeze(["themes", "*", "title"]),
    Object.freeze(["themes", "*", "summary"]),
    Object.freeze(["relations", "*", "note"]),
  ] as ReadonlyArray<readonly string[]>),
});

/** The token SHAPE as it can appear INSIDE a sentence — unanchored on purpose, because a note writes
 *  it mid-sentence (`… consumes what tbbd11d-01 establishes`). `\d+`, ⛔ not the printed `\d{2}`:
 *  ordinals are zero-padded to two digits but not CAPPED at two, so a 100th token is `…-100`, and a
 *  `\d{2}` scan would judge the `-10` prefix nobody wrote. Constructed per call from this source: a
 *  module-level `/g` regex carries `lastIndex` between calls and would silently skip matches. */
const PROSE_TOKEN_SOURCE = "[tsf][0-9a-f]{6}-\\d+";

/** Every `(path, text)` pair this answer shape's prose slots carry. ⛔ TOLERANT of a malformed reply:
 *  a slot that is not a string, or a branch that is not an array/record, is SKIPPED — its shape is
 *  the shipping judge's reading (`answer-shape-invalid`), ⛔ never a second opinion invented here. */
function proseOccurrencesOf(shape: ProseAnswerShape, payload: Json): Array<{ path: string; text: string }> {
  const out: Array<{ path: string; text: string }> = [];
  const visit = (value: unknown, path: readonly string[], at: string): void => {
    if (path.length === 0) {
      if (typeof value === "string") out.push({ path: at, text: value });
      return;
    }
    const [head, ...rest] = path;
    if (head === "*") {
      if (!Array.isArray(value)) return;
      for (const [index, entry] of value.entries()) visit(entry, rest, `${at}[${index}]`);
      return;
    }
    if (!isPlainRecord(value)) return;
    visit(value[head], rest, `${at}.${head}`);
  };
  for (const path of PROSE_SLOTS[shape]) visit(payload, path, shape);
  return out;
}

/** Resolve every token-shaped substring the reply wrote in PROSE against the shard's own catalog, or
 *  refuse by name. `null` ⇔ every prose reference the reply wrote names an object this prompt printed. */
function proseReferenceRefusal(
  shape: ProseAnswerShape,
  payload: Json,
  catalog: ReferenceCatalog,
  shardId: string,
): AnalyzerRefusal | null {
  for (const occurrence of proseOccurrencesOf(shape, payload)) {
    for (const token of occurrence.text.match(new RegExp(PROSE_TOKEN_SOURCE, "g")) ?? []) {
      // A token THIS catalog binds is a legal back-reference: a note may name a ref the reply cites.
      if (catalogEntryOf(catalog, token) !== null) continue;
      return refuseAnalyzer(
        "answer-prose-ref-unresolved",
        occurrence.path,
        `${JSON.stringify(token)} is written inside the prose of ${occurrence.path}, and no token of shard ${JSON.stringify(shardId)}'s catalog binds it (this catalog's tag is ${JSON.stringify(catalog.tag)}) — a token-shaped id is a REFERENCE wherever it is written, and prose may refer back only to an object this prompt printed. Cite that object by its own printed \`t…\`/\`s…\`/\`f…\` token, or say it in words with no id-shaped text in it`,
      );
    }
  }
  return null;
}

/** Resolve ONE task token — or the RAW task id the same prompt printed beside it — to the task id
 *  it binds, or refuse by name.
 *
 *  ⛔ THE RAW-ID SPELLING IS NOT AN INVENTION (task gap-domain-history-counts-drop-refs). The synthesis
 *  header prints every task TWICE — `{ref: "t…", taskId: "gap-…"}` — so a reply that writes the
 *  `taskId` into a task slot is copying what it was SHOWN, and refusing it `answer-unknown-ref`
 *  (「an invented id is not a reading」) states something false about the material. Measured on
 *  `rep-20270101T143424Z-2fe2d7` (`scope[0].subject: "gap-domain-history-authority-aware-snapshot"`)
 *  and `rep-20270101T145213Z-356203` (`scope[4].subject: "gap-domain-history-task-theme-synthesis"`) —
 *  two paid runs, ~40k tokens each, for spelling a printed task the way the header printed it.
 *  This is the same defect the `<taskId>#<hash>` leniency above already closed for sections: the
 *  ANTI-INVENTION guarantee is 「the id must name an object THIS prompt printed」, ⛔ not 「it must be
 *  written in the one spelling the shape example used」. An id that names nothing in the frozen
 *  material is still refused, by name, with both spellings stated. */
function taskIdOfRef(
  catalog: ReferenceCatalog,
  ref: unknown,
  subject: string,
  shardId: string,
): AnalyzerOk<string> | AnalyzerRefusal {
  if (typeof ref === "string") {
    const printed = catalog.tasks.find((entry) => entry.taskId === ref);
    if (printed !== undefined) return { ok: true, value: printed.taskId };
  }
  const resolved = resolveReference(catalog, ref, { shardId, echoedDigest: null, subject });
  // ⛔ The refusal `resolveReference` produced is returned UNCHANGED, code and message: `answer-foreign-ref`
  // (a token of another shard) and `answer-unknown-ref` (a token this catalog never bound) are
  // DIFFERENT repairs, and collapsing them here would trade one trap for another (硬规则 3).
  if (isAnalyzerRefusal(resolved)) return resolved;
  if (resolved.value.kind !== "task") {
    // ⛔ A KNOWN token of another kind is not 「unknown」: the catalog bound it, the prompt printed
    // it, and the reply put it in a slot that asks for a task ENDPOINT. Saying `answer-unknown-ref`
    // here would tell the model its id was invented when the runtime itself printed it.
    return refuseAnalyzer(
      "answer-ref-kind-mismatch",
      subject,
      `reference ${JSON.stringify(ref)} binds a ${resolved.value.kind} (it is this catalog's own token) but this slot takes a TASK endpoint (\`t…\`)`,
    );
  }
  return { ok: true, value: resolved.value.taskId };
}

/** The legacy-shaped evidence object ONE token names. `s…` resolves to the v4 section reference the
 *  shipping codec already verifies; `f…` resolves to the FACT reference it verifies below. ⛔ Both
 *  paths re-derive against the corpus in hand, so a mapping modified after the prompt was printed
 *  cannot smuggle a citation through whichever kind it is. */
type LegacyEvidenceEntry =
  | { taskId: string; section: string; excerptHash: string; readPrefix?: true }
  | { source: string; factId: string; rawHash: string };

/** The ONE object form an `evidence` ENTRY may take: a token plus the declaration that the prompt
 *  showed only that section's prefix (task gap-domain-history-truncated-citation-must-declare-prefix).
 *  ⛔ Read BY POSITION — exactly `{ref, readPrefix}` and nothing else. A bare token stays legal and
 *  stays UNDECLARED (which is what the judge refuses for an over-window section); this form exists so
 *  a reply has a way to SAY 「I only saw the first characters」 at all.
 *
 *  `{ref}` ALONE IS THE BARE TOKEN, in a wrapper (task gap-domain-history-counts-drop-refs). It names
 *  the same section and declares nothing, so its reading is the one a `"s…"` string already has; the
 *  truncation judge still runs on the resolved citation, so a wrapper around a truncated section is
 *  refused as `answer-truncated-citation-undeclared` exactly as the bare token is. Measured cost of
 *  refusing it as a shape error instead: one paid attempt, 50,061 tokens
 *  (`rep-20270101T145213Z-356203`, `unit.tasks[0].development.evidence[2]`). ⛔ Any OTHER key set is
 *  still a shape error — a misspelled or extra field must never be silently ignored. */
function declaredTokenOf(value: unknown, at: string): AnalyzerOk<{ ref: string; readPrefix: boolean }> | AnalyzerRefusal | null {
  if (!isPlainRecord(value)) return null;
  const keys = Object.keys(value).sort();
  if (keys.join(",") === "ref") {
    if (typeof value.ref !== "string" || value.ref.trim() === "") {
      return refuseAnalyzer("answer-shape-invalid", `${at}.ref`, "a wrapped token must carry the token itself in `ref` (a string, copied as one unit)");
    }
    return { ok: true, value: { ref: value.ref, readPrefix: false } };
  }
  if (keys.join(",") !== "readPrefix,ref") {
    return refuseAnalyzer(
      "answer-shape-invalid",
      at,
      `an evidence entry is either ONE catalog token (\`"s…"\`) or the declaration object \`{ref, readPrefix}\` — this object carries ${JSON.stringify(keys)}, which is neither; ⛔ the field names are the contract, not a suggestion`,
    );
  }
  if (typeof value.ref !== "string" || value.ref.trim() === "") {
    return refuseAnalyzer("answer-shape-invalid", `${at}.ref`, "the declaration object must carry the token it declares in `ref` (a string, copied as one unit)");
  }
  if (typeof value.readPrefix !== "boolean") {
    return refuseAnalyzer(
      "answer-shape-invalid",
      `${at}.readPrefix`,
      "`readPrefix` is a boolean declaration (`true` ⇔ 「the prompt showed me only this section's prefix」); ⛔ a string, a number or an explicit null does not declare anything",
    );
  }
  return { ok: true, value: { ref: value.ref, readPrefix: value.readPrefix } };
}

function legacyRefOfToken(
  catalog: ReferenceCatalog,
  corpus: TaskCorpus,
  ref: unknown,
  subject: string,
  shardId: string,
): AnalyzerOk<LegacyEvidenceEntry> | AnalyzerRefusal {
  // ── AN ENTRY MAY DECLARE A PREFIX-ONLY READ (task
  //    gap-domain-history-truncated-citation-must-declare-prefix) ──────────────────────────────────
  // The token is resolved exactly as before and the declaration is CARRIED, ⛔ not judged here: whether
  // the declaration is REQUIRED (the frozen section is longer than the window) or FALSE (it fits) is
  // the v4 judge's reading of the frozen section, and deciding it here too would be the second judge
  // this module exists to avoid.
  let declared = false;
  let token = ref;
  const declaration = declaredTokenOf(ref, subject);
  if (declaration !== null && isAnalyzerRefusal(declaration)) return declaration;
  if (declaration !== null && !isAnalyzerRefusal(declaration)) {
    token = declaration.value.ref;
    declared = declaration.value.readPrefix;
  }
  const resolved = resolveReference(catalog, token, { shardId, echoedDigest: null, subject });
  if (isAnalyzerRefusal(resolved)) return resolved;
  if (resolved.value.kind === "section") {
    const entry = resolved.value as CatalogSectionEntry;
    // ── THE TOKEN NAMES AN OCCURRENCE, NOT A HEADING (task
    //    gap-domain-history-duplicate-heading-addressability): a corpus may carry the SAME heading
    //    more than once, and each occurrence has its OWN token, span and excerpt hash. Verifying the
    //    occurrence the token was bound to (task + heading + span + hash) is what makes the Nth
    //    occurrence addressable; the carrier handed to the v4 judge below then names it by
    //    (taskId, heading, excerptHash), which the shipping codec resolves to the same occurrence.
    const verified = verifySectionEntry(entry, corpus, subject);
    if (isAnalyzerRefusal(verified)) return verified;
    return {
      ok: true,
      value: {
        taskId: entry.taskId,
        section: entry.heading,
        excerptHash: entry.excerptHash,
        ...(declared ? { readPrefix: true as const } : {}),
      },
    };
  }
  if (resolved.value.kind === "fact") {
    // A FACT is not a section: `readPrefix` declares a SECTION window a fact does not have, so a fact
    // entry carrying it is a NAMED shape error rather than a silently dropped field.
    if (declared) {
      return refuseAnalyzer(
        "answer-shape-invalid",
        `${subject}.readPrefix`,
        "`readPrefix` declares the first characters of a frozen SECTION — this token names a FACT, whose printed line is never truncated, so the declaration has nothing to describe",
      );
    }
    // ── THE DEFECT THIS TASK FIXES was HERE: a bound, printed `f…` token was refused as
    // `answer-unknown-ref` with 「an evidence token (`s…`) is required here」. The prompt publishes
    // both kinds as citable; the decoder now resolves both, and the fact's OWN identity
    // (source + factId + rawHash, re-derived from the frozen bytes) is carried into the shipping
    // judge rather than being turned into a section or dropped.
    const entry = resolved.value;
    const verified = verifyFactEntry(entry, corpus, subject);
    if (isAnalyzerRefusal(verified)) return verified;
    return { ok: true, value: { source: entry.source, factId: entry.factId, rawHash: entry.rawHash } };
  }
  // A `t…` token in an EVIDENCE slot: known to this catalog, wrong kind for this slot.
  return refuseAnalyzer(
    "answer-ref-kind-mismatch",
    subject,
    `reference ${JSON.stringify(ref)} binds a task endpoint (it is this catalog's own token) but an evidence slot takes a frozen span or fact (\`s…\` or \`f…\`)`,
  );
}

/** Resolve an evidence ARRAY. ⛔ No repair, no de-duplication, no filtering: the v4 judge decides how
 *  many references a slot needs, whether they cite distinct sides and whether a fact's declared task
 *  association covers the statement — this layer only says WHICH frozen objects the tokens name. */
function legacyEvidenceOfTokens(
  catalog: ReferenceCatalog,
  corpus: TaskCorpus,
  value: unknown,
  subject: string,
  shardId: string,
): AnalyzerOk<LegacyEvidenceEntry[]> | AnalyzerRefusal {
  if (!Array.isArray(value)) {
    return refuseAnalyzer("answer-shape-invalid", subject, "evidence must be an array of catalog tokens (e.g. [\"s7f3a12-03\"] or [\"f7f3a12-02\"])");
  }
  const out: LegacyEvidenceEntry[] = [];
  for (const [index, raw] of value.entries()) {
    const resolved = legacyRefOfToken(catalog, corpus, raw, `${subject}[${index}]`, shardId);
    if (isAnalyzerRefusal(resolved)) return resolved;
    out.push(resolved.value);
  }
  return { ok: true, value: out };
}

function translateDevelopment(
  catalog: ReferenceCatalog,
  corpus: TaskCorpus,
  value: unknown,
  subject: string,
  shardId: string,
): AnalyzerOk<unknown> | AnalyzerRefusal {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (!isPlainRecord(value)) return { ok: true, value };
  // ⛔ The NESTING is the legacy judge's business, not this layer's. A compact reply that put the
  // evidence one level too high is left as it is, so the SAME `answer-shape-invalid` the v4 codec
  // produces for that mistake is the verdict — not a second opinion invented here.
  if (!("evidence" in value)) return { ok: true, value };
  const evidence = legacyEvidenceOfTokens(catalog, corpus, value.evidence, `${subject}.evidence`, shardId);
  if (isAnalyzerRefusal(evidence)) return evidence;
  return { ok: true, value: { ...value, evidence: evidence.value } };
}

function translateRelation(
  catalog: ReferenceCatalog,
  corpus: TaskCorpus,
  raw: unknown,
  subject: string,
  shardId: string,
): AnalyzerOk<unknown> | AnalyzerRefusal {
  if (!isPlainRecord(raw)) return { ok: true, value: raw };
  const out: Json = { ...raw };
  for (const side of ["from", "to"] as const) {
    const value = raw[side];
    if (typeof value !== "string") continue;
    // A KNOWN token of this catalog is resolved (and refused by KIND if it is a fact or a section).
    // ⛔ Anything the catalog does NOT bind is left untouched: in the global pass an endpoint may be
    // a THEME KEY the reply itself minted, and whether that theme exists is the v4 judge's
    // `answer-unknown-endpoint`. Position decides — a `f…`/`s…` token is a catalog token, never a
    // theme key, so 「a fact used as an endpoint」 is a kind mismatch rather than an unknown endpoint.
    if (catalogEntryOf(catalog, value) !== null) {
      const resolved = taskIdOfRef(catalog, value, `${subject}.${side}`, shardId);
      if (isAnalyzerRefusal(resolved)) return resolved;
      out[side] = resolved.value;
    }
  }
  if ("evidence" in raw) {
    const evidence = legacyEvidenceOfTokens(catalog, corpus, raw.evidence, `${subject}.evidence`, shardId);
    if (isAnalyzerRefusal(evidence)) return evidence;
    out.evidence = evidence.value;
  }
  return { ok: true, value: out };
}

function relationArrayOf(
  catalog: ReferenceCatalog,
  corpus: TaskCorpus,
  value: unknown,
  subject: string,
  shardId: string,
): AnalyzerOk<unknown> | AnalyzerRefusal {
  if (value === undefined || value === null) return { ok: true, value };
  if (!Array.isArray(value)) return { ok: true, value };
  const out: unknown[] = [];
  for (const [index, raw] of value.entries()) {
    const translated = translateRelation(catalog, corpus, raw, `${subject}[${index}]`, shardId);
    if (isAnalyzerRefusal(translated)) return translated;
    out.push(translated.value);
  }
  return { ok: true, value: out };
}

/**
 * Translate ONE compact MAP payload into the v4 payload the shipping codec judges.
 *
 * ⛔ It refuses ONLY on reference resolution. Every other property of the reply — its fields, its
 * counts, its labels, its relations — passes through untouched so that the verdict is the shipping
 * decoder's, computed on the SAME material it would have computed on a v4 reply.
 */
export function translateCompactUnitPayload(
  payload: Json,
  input: { shardId: string; unit: TaskUnit; corpus: TaskCorpus; catalog: ReferenceCatalog },
): AnalyzerOk<Json> | AnalyzerRefusal {
  const declaration = checkDeclaration(
    payload,
    COMPACT_UNIT_ANSWER_SCHEMA,
    input.shardId,
    input.unit.unitId,
    input.catalog,
    input.shardId,
  );
  if (declaration !== null) return declaration;
  // ── PROSE IS RESOLVED BEFORE THE STRUCTURED WALK, AND THAT ORDER IS A DECISION ────────────────
  // The scan is a function of (this reply's prose, this catalog) alone — no translated value feeds
  // it — so it can run first, and running it first keeps the verdict independent of which structured
  // slot the walk happens to reach first. ⛔ It neither relaxes nor pre-empts anything: a reply whose
  // prose is clean proceeds into the SAME walk it always did, and every structured-slot defect still
  // carries its OWN code (a bad `evidence` token is still `answer-unknown-ref`, ⛔ never this one).
  const prose = proseReferenceRefusal("unit", payload, input.catalog, input.shardId);
  if (prose !== null) return prose;
  const out: Json = {
    schema: TASK_UNIT_ANSWER_SCHEMA,
    shardId: payload.shardId,
    unitId: payload.unitId,
    corpusDigest: payload.corpusDigest,
  };
  // ── THE QUANTITATIVE CLAIMS ARE CARRIED, NOT DROPPED (task
  //    gap-domain-history-structured-quantitative-claims) ────────────────────────────────────────
  // Same division of labour as `coverage`: whether a NUMBER is true is the shipping codec's verdict,
  // computed against the frozen corpus, so this layer must not judge one. But it must not SILENTLY
  // DROP one either — the translator rebuilds the payload from an explicit key list, so an unlisted
  // field would vanish and the judge behind it would never learn the reply made a claim at all. What
  // this layer DOES own is reference RESOLUTION (`t…` → task id, `f…` → fact record), without which
  // a correct claim reads as a subject/ref the corpus never froze. Placed BEFORE the early return so
  // a malformed `tasks` array cannot smuggle a count past the judge by taking the short path.
  const quantitative = translateQuantitativeClaims(payload, input.catalog, input.shardId);
  if (isAnalyzerRefusal(quantitative)) return quantitative;
  if ("counts" in quantitative.value) out.counts = quantitative.value.counts;
  if ("scope" in quantitative.value) out.scope = quantitative.value.scope;
  if (!Array.isArray(payload.tasks)) {
    // Left to the judge: it names `answer-shape-invalid` for a non-array `tasks` and this layer must
    // not pre-empt a verdict it does not own.
    out.tasks = payload.tasks;
    out.relations = payload.relations;
    return { ok: true, value: out };
  }
  const tasks: unknown[] = [];
  for (const [index, raw] of payload.tasks.entries()) {
    const at = `unit.tasks[${index}]`;
    if (!isPlainRecord(raw)) {
      tasks.push(raw);
      continue;
    }
    const taskId = taskIdOfRef(input.catalog, raw.taskRef, `${at}.taskRef`, input.shardId);
    if (isAnalyzerRefusal(taskId)) return taskId;
    const development = translateDevelopment(input.catalog, input.corpus, raw.development, `${at}.development`, input.shardId);
    if (isAnalyzerRefusal(development)) return development;
    let openItems: unknown = raw.openItems;
    if (Array.isArray(raw.openItems)) {
      const translatedItems: unknown[] = [];
      for (const [itemIndex, item] of raw.openItems.entries()) {
        if (!isPlainRecord(item)) {
          translatedItems.push(item);
          continue;
        }
        const evidence = "evidence" in item
          ? legacyEvidenceOfTokens(input.catalog, input.corpus, item.evidence, `${at}.openItems[${itemIndex}].evidence`, input.shardId)
          : { ok: true as const, value: undefined };
        if (isAnalyzerRefusal(evidence)) return evidence;
        translatedItems.push(evidence.value === undefined ? { ...item } : { ...item, evidence: evidence.value });
      }
      openItems = translatedItems;
    }
    tasks.push({
      taskId: taskId.value,
      themeKeys: raw.themeKeys,
      claimedStatus: raw.claimedStatus,
      development: development.value,
      openItems,
    });
  }
  const relations = relationArrayOf(input.catalog, input.corpus, payload.relations, "unit.relations", input.shardId);
  if (isAnalyzerRefusal(relations)) return relations;
  out.tasks = tasks;
  out.relations = relations.value;
  return { ok: true, value: out };
}

/** Resolve the two quantitative families' TOKENS into the ids the shipping judge compares against the
 *  frozen corpus (task gap-domain-history-structured-quantitative-claims).
 *
 *  ⛔ This is REFERENCE RESOLUTION, which is this layer's whole job — and for `scope` it cannot be
 *  skipped: a compact reply names a task as `t…`, while `unitScopeProblem` compares against frozen task
 *  ids. Passing the tokens through untouched made a CORRECT compact claim read as 「is no frozen task
 *  in this corpus」 — a right answer refused for the wrong reason. The verdict on whether the resolved
 *  membership is TRUE stays with the codec (⛔ this function never judges anything).
 *
 *  ⛔ `counts` has NOTHING to resolve since task gap-domain-history-counts-drop-refs: a count is a
 *  FAMILY TOTAL `{family, value}`, judged against the frozen family's own `recordCount`, and the
 *  `refs` list this pass used to translate (and to kind-check as `f…`) is gone from the contract. It
 *  is carried through verbatim so the codec — the ONE judge — sees exactly the bytes the reply wrote.
 */
function translateQuantitativeClaims(
  payload: Json,
  catalog: ReferenceCatalog,
  shardId: string,
): AnalyzerOk<{ counts?: unknown; scope?: unknown }> | AnalyzerRefusal {
  const out: { counts?: unknown; scope?: unknown } = {};
  if ("scope" in payload) {
    if (!Array.isArray(payload.scope)) {
      // Left to the judge: it names `answer-shape-invalid` for a non-array `scope`.
      out.scope = payload.scope;
    } else {
      const scope: unknown[] = [];
      for (const [index, entry] of payload.scope.entries()) {
        if (!isPlainRecord(entry)) {
          scope.push(entry);
          continue;
        }
        const subject = taskIdOfRef(catalog, entry.subject, `scope[${index}].subject`, shardId);
        if (isAnalyzerRefusal(subject)) return subject;
        scope.push({ ...entry, subject: subject.value });
      }
      out.scope = scope;
    }
  }
  if ("counts" in payload) {
    // ⛔ `counts` is passed through UNTOUCHED — every entry, verbatim (task
    // gap-domain-history-counts-drop-refs). A count is `{family, value}` and carries NO reference: the
    // number is judged against the frozen family's own `recordCount`, so there is nothing here to
    // resolve. The `refs` list this branch used to translate is GONE from the contract, and a payload
    // that still writes one is refused by the codec BY NAME (`answer-count-refs-not-in-contract`) —
    // ⛔ not repaired here, because a translator that silently dropped or re-spelled the field would be
    // deciding a claim instead of handing it to the judge.
    out.counts = payload.counts;
  }
  return { ok: true, value: out };
}

/** Translate ONE compact GLOBAL payload into the v4 payload the shipping reduce judges. */
export function translateCompactSynthesisPayload(
  payload: Json,
  input: { shardId: string; corpus: TaskCorpus; catalog: ReferenceCatalog },
): AnalyzerOk<Json> | AnalyzerRefusal {
  const declaration = checkDeclaration(
    payload,
    COMPACT_SYNTHESIS_ANSWER_SCHEMA,
    input.shardId,
    null,
    input.catalog,
    input.shardId,
  );
  if (declaration !== null) return declaration;
  // The SAME prose scan as the unit pass, over the GLOBAL object's own prose slots (`title`,
  // `summary`, `note`) — see `PROSE_SLOTS`. ⛔ Same rule, same code, same repair.
  const prose = proseReferenceRefusal("synthesis", payload, input.catalog, input.shardId);
  if (prose !== null) return prose;
  const out: Json = {
    schema: TASK_SYNTHESIS_ANSWER_SCHEMA,
    shardId: payload.shardId,
    corpusDigest: payload.corpusDigest,
  };
  // ⛔ `coverage` is passed through VERBATIM: whether a claimed count is fabricated is the shipping
  // `answer-fabricated-coverage` check's verdict, computed against the corpus.
  if ("coverage" in payload) out.coverage = payload.coverage;
  // ⛔ `counts` and `scope` likewise (task gap-domain-history-structured-quantitative-claims): the
  // number and the membership are judged by `answer-count-*` / `answer-scope-*` against frozen
  // material, and dropping them here would drop the ONLY structured witness the claims have. Their
  // TOKENS are resolved here; the verdict on whether the number is TRUE stays with the codec.
  const quantitative = translateQuantitativeClaims(payload, input.catalog, input.shardId);
  if (isAnalyzerRefusal(quantitative)) return quantitative;
  if ("counts" in quantitative.value) out.counts = quantitative.value.counts;
  if ("scope" in quantitative.value) out.scope = quantitative.value.scope;
  if (!Array.isArray(payload.themes)) {
    out.themes = payload.themes;
    out.relations = payload.relations;
    return { ok: true, value: out };
  }
  const themes: unknown[] = [];
  for (const [index, raw] of payload.themes.entries()) {
    const at = `synthesis.themes[${index}]`;
    if (!isPlainRecord(raw)) {
      themes.push(raw);
      continue;
    }
    let members: unknown = raw.members;
    if (Array.isArray(raw.members)) {
      const built: unknown[] = [];
      for (const member of raw.members) {
        if (!isPlainRecord(member) || !("taskRef" in member)) {
          // Left to the shipping judge: a member with no task id is ITS reading, not ours.
          built.push(member);
          continue;
        }
        const resolved = taskIdOfRef(input.catalog, member.taskRef, `${at}.members`, input.shardId);
        if (isAnalyzerRefusal(resolved)) return resolved;
        const copy: Json = { ...member };
        delete copy.taskRef;
        copy.taskId = resolved.value;
        built.push(copy);
      }
      members = built;
    }
    // A `dependency-edge` basis names one edge. The SPELLING is judged by the shipping parser (so
    // `answer-edge-syntax-invalid` stays the shipping reading); only the ENDPOINTS are translated.
    let basis: unknown = raw.basis;
    if (isPlainRecord(raw.basis) && raw.basis.kind === "dependency-edge" && typeof raw.basis.value === "string") {
      const parsed = parseDependencyEdge(raw.basis.value);
      if (isAnalyzerRefusal(parsed)) return parsed;
      const from = taskIdOfRef(input.catalog, parsed.value.from, `${at}.basis.value`, input.shardId);
      if (isAnalyzerRefusal(from)) return from;
      const to = taskIdOfRef(input.catalog, parsed.value.to, `${at}.basis.value`, input.shardId);
      if (isAnalyzerRefusal(to)) return to;
      basis = { ...raw.basis, value: `${from.value}->${to.value}` };
    }
    const evidence = "evidence" in raw
      ? legacyEvidenceOfTokens(input.catalog, input.corpus, raw.evidence, `${at}.evidence`, input.shardId)
      : { ok: true as const, value: undefined };
    if (isAnalyzerRefusal(evidence)) return evidence;
    themes.push({
      key: raw.key,
      title: raw.title,
      summary: raw.summary,
      labels: raw.labels,
      members,
      basis,
      evidence: evidence.value === undefined ? raw.evidence : evidence.value,
    });
  }
  const relations = relationArrayOf(input.catalog, input.corpus, payload.relations, "synthesis.relations", input.shardId);
  if (isAnalyzerRefusal(relations)) return relations;
  out.themes = themes;
  out.relations = relations.value;
  return { ok: true, value: out };
}

// ── the decoders: parse → translate → the SHIPPING judge ──────────────────────────────────

export interface CompactUnitDecodeInput {
  shardId: string;
  unit: TaskUnit;
  corpus: TaskCorpus;
  catalog: ReferenceCatalog | null | undefined;
  text: string | null | undefined;
  /** `historical` ⇔ these bytes were produced under an EARLIER contract and are being REPLAYED (see
   *  `task-codec.ts#CitationContractMode`): the prefix declaration is still MEASURED and recorded, but
   *  not demanded of a reply that was never asked for it. ⛔ Default `live`. */
  citationMode?: CitationContractMode;
}

export function decodeCompactUnitAnswer(input: CompactUnitDecodeInput): AnalyzerOk<DecodedUnitAnswer> | AnalyzerRefusal {
  const parsed = parseReply(input.text);
  if (isAnalyzerRefusal(parsed)) return parsed;
  if (input.catalog === null || input.catalog === undefined) {
    return refuseAnalyzer(
      "answer-catalog-absent",
      input.shardId,
      "no reference catalog was supplied — a compact answer cites tokens, so a decode without the catalog cannot be evaluated (⛔ not 「no citations」)",
    );
  }
  const translated = translateCompactUnitPayload(parsed.value, {
    shardId: input.shardId,
    unit: input.unit,
    corpus: input.corpus,
    catalog: input.catalog,
  });
  if (isAnalyzerRefusal(translated)) return translated;
  return decodeUnitAnswer({ shardId: input.shardId, unit: input.unit, corpus: input.corpus, text: JSON.stringify(translated.value), citationMode: input.citationMode ?? "live" });
}

export interface CompactSynthesisDecodeInput {
  shardId: string;
  corpus: TaskCorpus;
  catalog: ReferenceCatalog | null | undefined;
  units: ReadonlyArray<SynthesisUnitInput>;
  text: string | null | undefined;
  /** `historical` ⇔ these bytes were produced under an EARLIER contract and are being REPLAYED (see
   *  `task-codec.ts#CitationContractMode`): the prefix declaration is still MEASURED and recorded, but
   *  not demanded of a reply that was never asked for it. ⛔ Default `live`. */
  citationMode?: CitationContractMode;
}

export function decodeCompactSynthesisAnswer(input: CompactSynthesisDecodeInput): AnalyzerOk<DecodedSynthesisAnswer> | AnalyzerRefusal {
  const parsed = parseReply(input.text);
  if (isAnalyzerRefusal(parsed)) return parsed;
  if (input.catalog === null || input.catalog === undefined) {
    return refuseAnalyzer(
      "answer-catalog-absent",
      input.shardId,
      "no reference catalog was supplied — a compact answer cites tokens, so a decode without the catalog cannot be evaluated (⛔ not 「no citations」)",
    );
  }
  const translated = translateCompactSynthesisPayload(parsed.value, {
    shardId: input.shardId,
    corpus: input.corpus,
    catalog: input.catalog,
  });
  if (isAnalyzerRefusal(translated)) return translated;
  return decodeSynthesisAnswer({ shardId: input.shardId, corpus: input.corpus, units: input.units, text: JSON.stringify(translated.value), citationMode: input.citationMode ?? "live" });
}

// ── semantic equivalence of two reports (⛔ never a hash comparison) ───────────────────────

/**
 * The canonical SEMANTIC projection of a published DOMAIN report.
 *
 * `identity` and `analysis` are deliberately NOT projected: they name WHICH producer answered, and a
 * v4 producer and a v5 producer are supposed to differ there. What must NOT differ is the meaning —
 * so the projection carries the five typed collections (taskSemantics / themes / relations /
 * developments / openItems), the coverage readings, and the mechanical comparison, each with its
 * items sorted by their own stable id and each evidence span reduced to (locator, span, excerptHash).
 * A report HASH would answer a different question: two reports can share every reading and differ in
 * when they were produced.
 */
// ── THE REPORT'S QUANTITATIVE SENTENCES (task
//    gap-domain-history-structured-quantitative-claims, Plan 3) ──────────────────────────────
/** The ONE place a count or a membership sentence is WRITTEN, and it reads `counts`/`scope` only.
 *
 *  ⛔ NOT a formatting pass over prose. The defect this replaces is exactly a number that reached the
 *  report by being written in a sentence: `dev:identity-legacy-report-compat` said 「五个文件记为
 *  shipped」 and then listed six, `dev:contract-capabilities` said 「两次 attempt … step=suite」 for a
 *  record that holds one, `rel:c79eff9b93b26135` said two tasks sat outside the unit when none did.
 *  A renderer that copied such a sentence would carry the error into every downstream reading of the
 *  report, so this one has no prose input at all — pass it anything, and the only fields it reads are
 *  the two arrays the codec already refused if they disagreed with the frozen material.
 *
 *  Order is DERIVED, not inherited: the sentences are sorted, so two runs that recorded the same
 *  claims in a different order publish the same report bytes.
 */
export function renderQuantitativeClaims(answer: {
  counts?: ReadonlyArray<{ family: string; value: number }> | null;
  scope?: ReadonlyArray<{ subject: string; inUnit: boolean }> | null;
} | null | undefined): string[] {
  if (answer === null || answer === undefined || !isPlainRecord(answer)) return [];
  const counts = Array.isArray(answer.counts) ? answer.counts : [];
  const scope = Array.isArray(answer.scope) ? answer.scope : [];
  const sentences: string[] = [];
  for (const entry of counts) {
    if (!isPlainRecord(entry)) continue;
    const family = typeof entry.family === "string" ? entry.family : null;
    const value = typeof entry.value === "number" ? entry.value : null;
    if (family === null || value === null) continue;
    // ⛔ ONE sentence per count, because a count has ONE meaning: a FAMILY TOTAL. The 「over the N
    // ref(s) named」 variant went with `refs` (task gap-domain-history-counts-drop-refs) — a renderer
    // that still read that field would be the second legal spelling's last surviving surface.
    sentences.push(`${family}: ${value} record(s) in the frozen family`);
  }
  for (const entry of scope) {
    if (!isPlainRecord(entry)) continue;
    const subject = typeof entry.subject === "string" ? entry.subject : null;
    const inUnit = typeof entry.inUnit === "boolean" ? entry.inUnit : null;
    if (subject === null || inUnit === null) continue;
    sentences.push(`${subject} is ${inUnit ? "INSIDE" : "OUTSIDE"} this unit's frozen task list`);
  }
  return sentences.sort();
}

export function domainSemanticsProjection(report: unknown): unknown {
  const doc = isPlainRecord(report) ? report : {};
  const collection = (value: unknown, key: string): unknown => {
    if (!isPlainRecord(value)) return value;
    const items = Array.isArray(value.items) ? value.items.map((item) => normalizeSemanticItem(item)) : [];
    items.sort((a, b) => (canonicalJson(a) < canonicalJson(b) ? -1 : canonicalJson(a) > canonicalJson(b) ? 1 : 0));
    return {
      state: value.state,
      reason: value.reason ?? null,
      omitted: value.omitted ?? null,
      [key]: items,
    };
  };
  return {
    taskSemantics: collection(doc.taskSemantics, "items"),
    themes: collection(doc.themes, "items"),
    relations: collection(doc.relations, "items"),
    developments: collection(doc.developments, "items"),
    openItems: collection(doc.openItems, "items"),
    coverage: Array.isArray(doc.coverage) ? doc.coverage.map((entry) => normalizeSemanticItem(entry)) : doc.coverage,
    // The rendered count/membership sentences are a READING of the report's own quantitative claims,
    // so two reports that state different numbers are not the same report (task
    // gap-domain-history-structured-quantitative-claims). Sorted by the renderer, so the projection
    // compares content, ⛔ not the order the reply happened to use.
    quantitativeClaims: Array.isArray(doc.quantitativeClaims) ? [...doc.quantitativeClaims] : doc.quantitativeClaims,
    comparison: normalizeSemanticItem(doc.comparison),
  };
}

/** The fields every report item has that are PRODUCER bookkeeping, not meaning. */
const NON_SEMANTIC_KEYS = new Set(["observedAt", "provenance", "evidenceType", "extractedAt", "analysisId", "reportHash"]);

function normalizeSemanticItem(item: unknown): unknown {
  if (Array.isArray(item)) return item.map((entry) => normalizeSemanticItem(entry));
  if (!isPlainRecord(item)) return item;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(item)) {
    if (NON_SEMANTIC_KEYS.has(key)) continue;
    if (key === "locator" && isPlainRecord(value)) {
      // The workspace path a run happened in is not a reading (the v4 codec drops it for the same
      // reason when it builds a prompt digest).
      const locator: Record<string, unknown> = {};
      for (const [locatorKey, locatorValue] of Object.entries(value)) {
        if (locatorKey === "workspaceScope") continue;
        locator[locatorKey] = locatorValue;
      }
      out.locator = locator;
      continue;
    }
    out[key] = normalizeSemanticItem(value);
  }
  return out;
}

export interface SemanticComparison {
  equal: boolean;
  /** The paths whose projected values differ, most-significant first. Empty ⇔ equal. */
  differences: string[];
}

function diffPaths(left: unknown, right: unknown, at: string, out: string[]): void {
  if (out.length >= 24) return;
  if (left === right) return;
  const leftJson = canonicalJson(left);
  const rightJson = canonicalJson(right);
  if (leftJson === rightJson) return;
  if (isPlainRecord(left) && isPlainRecord(right)) {
    const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort();
    for (const key of keys) diffPaths(left[key], right[key], at === "" ? key : `${at}.${key}`, out);
    return;
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) {
      out.push(`${at || "<root>"} (length ${left.length} vs ${right.length})`);
      return;
    }
    for (let index = 0; index < left.length; index += 1) diffPaths(left[index], right[index], `${at}[${index}]`, out);
    return;
  }
  out.push(at === "" ? "<root>" : at);
}

/** Compare two reports' DOMAIN SEMANTICS. ⛔ Not their hashes, not their identity, not their times. */
export function compareDomainSemantics(left: unknown, right: unknown): SemanticComparison {
  const differences: string[] = [];
  diffPaths(domainSemanticsProjection(left), domainSemanticsProjection(right), "", differences);
  return { equal: differences.length === 0, differences };
}

export { isAnalyzerRefusal };
