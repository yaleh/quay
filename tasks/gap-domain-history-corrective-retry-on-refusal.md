---
id: gap-domain-history-corrective-retry-on-refusal
title: One bounded corrective retry per shard for reference/format refusals
status: ready
labels:
  - gap
  - defect
  - domain-history
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh
    plugin/test/domain-history-corrective-retry.test.mjs && node
    scripts/analysis/domain-history-runtime.mjs --check && node
    scripts/analysis/domain-history-compact-answer.mjs --check
depends_on:
  - gap-domain-history-duplicate-heading-addressability
goal_ac: AC-1104
---
## Proposal

Add ONE bounded corrective retry to the domain analyzer's shard answer loop: when a reply is refused for a REFERENCE/FORMAT defect that the model could correct from the material it was already given, the retry carries the validator's own refusal back into that shard's next request instead of re-asking the identical prompt. Today's retry re-sends identical bytes, so the observed failure repeats verbatim. This is a product change under GOAL-932 / existing AC-1104 with its own acceptance; it changes no truth condition, no model, no budget and no Q8/Q9 acceptance. It also does NOT enable itself inside the evaluation task.

<!-- dedup-ref --> Mechanism search across all 23 open tasks found no owner for a repair/corrective retry (the evaluation task records the identical-retry observation but may not implement it). The shipped granularity instrument reports one peer, gap-domain-history-duplicate-heading-addressability, sharing task-codec.ts/compact-answer.ts; that peer is `ready` and is a declared dependency here, so the two serialize instead of racing the same files. Disjoint from the completed fact-citations and theme-basis repairs.

## Plan

1. Reproduce the waste offline first. In the retained Q8 run `rep-20261231T064640Z-d6633e` the failing shard `u012` was asked twice and the second reply was byte-identical, so attempt 2 could never differ; the refusal named the exact defect (`answer-unknown-ref`: token `sf41e72-32`, an ordinal the printed catalog never bound). Reproduce with a fake caller (zero model calls): identical prompt ⇒ identical reply ⇒ same refusal, and show that the retry spent an attempt and tokens for no new information. Never edit the paid bytes.
2. Classify refusals into exactly two families with ONE table in the code, not scattered conditionals. **REPAIRABLE (reference/format)**: the reply named a token/object that does not exist in the catalog it was printed (`answer-unknown-ref`, `answer-foreign-ref`, `answer-ref-kind-mismatch`, `answer-fact-unbound-task`), or the reply was not one well-formed answer object (`answer-malformed-json`, `answer-not-an-object`). **NOT REPAIRABLE**: every semantic/factual claim (`answer-missing-ref`, `answer-unlabelled-member`, `answer-theme-basis-mismatch`, `answer-basis-partial-label`, `answer-basis-not-a-label`, `answer-relation-drift`, `answer-omitted-relation`, `answer-multi-evidence-missing`, `answer-fabricated-coverage`, `answer-excerpt-mismatch`, `answer-fact-hash-mismatch`, `answer-ref-reassigned`, `answer-cross-scope-ref`, `answer-catalog-drift`, `answer-contract-mismatch`, `answer-truncated`, `answer-absent`, and any terminal/transport code). The dividing principle, stated in the code: a repair note may only help the reply find an object it was ALREADY shown or repair its own syntax — it must never tell the model what the corpus says, and a factual disagreement must never be re-rolled until it passes. Any code not in the table stays non-repairable (fail-closed).
3. Implement the repair attempt INSIDE the existing retry budget. It replaces the blind decode retry for repairable codes; for non-repairable codes today's behaviour (a retry re-sending the same request, if the declared `retries` allow it) is unchanged. Total attempts for a shard remain `retries + 1`; with `retries: 0` a repairable refusal gets NO repair attempt and fails exactly as today. Max ONE repair attempt per shard; never a loop, never a retry across shards, never an extra invocation beyond the declared budget.
4. The repair note is DETERMINISTIC and bounded: the refusal code, the subject path, the validator's own reason string (length-capped), and the exact token ranges this shard actually printed (`t…-01..NN`, `s…-01..NN`, `f…-01..NN`) so an out-of-range ordinal is answerable without guessing. It carries no frozen content beyond what the shard's own prompt/catalog already printed, no expected answer, no hint at which token the grader wants. The same (refusal, catalog) always yields the same note bytes.
5. Make the repair visible and replayable, never silent. The attempt ledger and the shard record carry the repair lineage (refusal code, subject, note hash, prompt hash, attempt ordinal, this attempt's own usage). A repaired acceptance is stored under the shard's key WITH that lineage; a replay of a repaired shard rebuilds the identical repair prompt and reproduces the accepted payload with ZERO model calls. A cache entry whose lineage cannot be rebuilt is a named refusal, not a silent hit. Replay/recorded transports never synthesize a repair.
6. Prove the honest limits: (a) a second invalid reply fails with the SECOND refusal and exactly `retries + 1` attempts; (b) a non-repairable refusal produces a byte-identical re-ask (no note) as today; (c) `retries: 0` yields one attempt and no note; (d) attempt/usage ledger counts both attempts and their tokens; (e) the artifact records repair lineage and unchanged semantic meaning; (f) all existing adverse controls (malformed, fabricated refs, cross-scope, hash tampering, relation drift) still refuse. No relaxation of any check, no answer repaired into acceptance, no change to model/config/profile/envelope.
7. Evidence and acceptance surface: node:test witnesses in the shipping test files plus an executable checker arm on the existing domain-history runtime/compact checkers (extend, do not add a parallel readiness framework). The checker must execute the shipping loop over an offline caller, print both attempt prompts' hashes (differing), the note bytes, the second reply's fate, the ledger totals and the zero-call replay. Every new control must be able to go red by injection.

## Acceptance Criteria

- [ ] `bash scripts/test.sh plugin/test/domain-history-corrective-retry.test.mjs` exits 0 with nonzero cases: an out-of-catalog token gets ONE repair attempt whose prompt differs from attempt 1 and contains the deterministic bounded note; a valid second reply publishes and records the lineage. A second refusal fails with its own code after exactly `retries + 1` attempts. `retries: 0` produces no note.
- [ ] `bash scripts/test.sh plugin/test/domain-history-corrective-retry.test.mjs` exits 0: a NON-repairable refusal (e.g. invented member label, relation drift, excerpt/hash mismatch, cross-scope) re-asks byte-identically as today and is never repaired; an unknown/unlisted code is non-repairable. The repair note carries no frozen content beyond the shard's own printed tokens/ranges, and identical (refusal, catalog) inputs yield identical note bytes.
- [ ] `node scripts/analysis/domain-history-runtime.mjs --check` and `node scripts/analysis/domain-history-compact-answer.mjs --check` exit 0 with a new arm exercising the repair through shipping code, printing both attempt prompt hashes, the note, the ledger (invocations/attempts/tokens) and a ZERO-CALL replay of the repaired shard; each new control turns its own arm red when injected. All pre-existing arms and adverse controls remain.
- [ ] Replay/cache honesty: a repaired shard's recorded lineage rebuilds the same repair prompt offline; a lineage that cannot be rebuilt refuses by name; a repair never occurs on a replay transport; existing shard-cache hits for unrepaired shards keep working.

## Definition of Done

- [ ] The implementation, witnesses and checker arms are committed and operated through the existing driver/fan-in; evidence records exact source revisions, the reproduced identical-retry waste, the two-family table, the note bytes, both attempt prompt hashes, attempt/usage totals and the zero-call replay reading.
- [ ] No relaxed validation, no second generator, no new model/role/profile/config, no directory/type cycle, no live model call and no nested build inside tests/checkers. Paid raw replies, frozen snapshots and source-project stores are untouched.
- [ ] The next full Q8 campaign can declare `retries >= 1` and obtain the repair attempt from the SAME budget it already declared (no budget widening); this task itself launches no campaign, ticks no Q8/Q9 acceptance and does not claim model compliance.

## Touches

- packages/quay/src/report/report-service.ts
- packages/quay/src/semantic/domain-history/refusal-repair.ts (new)
- packages/quay/src/semantic/domain-history/task-codec.ts
- packages/quay/src/semantic/domain-history/compact-answer.ts
- packages/quay/src/semantic/domain-history/task-prompts.ts
- packages/quay/src/report/run-store/types.ts
- packages/quay/src/report/run-store/model-shards.ts
- packages/quay/test/domain-history-layering.test.mjs
- plugin/test/domain-history-corrective-retry.test.mjs (new)
- plugin/test/domain-history-runtime.test.mjs
- plugin/test/domain-history-compact-answer.test.mjs
- scripts/analysis/domain-history-runtime.mjs
- scripts/analysis/domain-history-compact-answer.mjs
- docs/references/domain-history-answer-contract.md
- tasks/gap-domain-history-corrective-retry-on-refusal.md

## Filing boundary

Create todo, parent null, goal_ac AC-1104 (GOAL-932), depends_on gap-domain-history-duplicate-heading-addressability (the in-flight peer sharing these files) so the two serialize. All checkboxes unchecked. The human approved this bounded design (one repair attempt per shard, reference/format refusals only, inside the existing retry budget) as a product change with its own acceptance — not as a hidden retry inside the evaluation task, and not as permission to change model, budget, provider or any Q8/Q9 criterion.
