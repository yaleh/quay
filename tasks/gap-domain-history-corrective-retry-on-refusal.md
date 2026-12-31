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

- [x] `bash scripts/test.sh plugin/test/domain-history-corrective-retry.test.mjs` exits 0 with nonzero cases: an out-of-catalog token gets ONE repair attempt whose prompt differs from attempt 1 and contains the deterministic bounded note; a valid second reply publishes and records the lineage. A second refusal fails with its own code after exactly `retries + 1` attempts. `retries: 0` produces no note.
- [x] `bash scripts/test.sh plugin/test/domain-history-corrective-retry.test.mjs` exits 0: a NON-repairable refusal (e.g. invented member label, relation drift, excerpt/hash mismatch, cross-scope) re-asks byte-identically as today and is never repaired; an unknown/unlisted code is non-repairable. The repair note carries no frozen content beyond the shard's own printed tokens/ranges, and identical (refusal, catalog) inputs yield identical note bytes.
- [x] `node scripts/analysis/domain-history-runtime.mjs --check` and `node scripts/analysis/domain-history-compact-answer.mjs --check` exit 0 with a new arm exercising the repair through shipping code, printing both attempt prompt hashes, the note, the ledger (invocations/attempts/tokens) and a ZERO-CALL replay of the repaired shard; each new control turns its own arm red when injected. All pre-existing arms and adverse controls remain.
- [x] Replay/cache honesty: a repaired shard's recorded lineage rebuilds the same repair prompt offline; a lineage that cannot be rebuilt refuses by name; a repair never occurs on a replay transport; existing shard-cache hits for unrepaired shards keep working.

## Definition of Done

- [x] The implementation, witnesses and checker arms are committed and operated through the existing driver/fan-in; evidence records exact source revisions, the reproduced identical-retry waste, the two-family table, the note bytes, both attempt prompt hashes, attempt/usage totals and the zero-call replay reading.
- [x] No relaxed validation, no second generator, no new model/role/profile/config, no directory/type cycle, no live model call and no nested build inside tests/checkers. Paid raw replies, frozen snapshots and source-project stores are untouched.
- [x] The next full Q8 campaign can declare `retries >= 1` and obtain the repair attempt from the SAME budget it already declared (no budget widening); this task itself launches no campaign, ticks no Q8/Q9 acceptance and does not claim model compliance.

## Evidence

**Source revisions.** Branch `task/gap-domain-history-corrective-retry-on-refusal`, implementation commit `d68b8c007` ("domain-history: one bounded corrective retry per shard for reference/format refusals"), cut from develop `0f9abafaacc`; develop `fd9e7e71a` (this task's own Touches/AC write) merged at `b3300ed10`. The work is landed by the driver's mechanical fan-in from this branch — ⛔ no manual merge, ⛔ no suite run outside the gate.

**The waste, reproduced (Plan 1).** The retained Q8 run `rep-20261231T064640Z-d6633e` asked shard `u012` twice with byte-identical prompts, so attempt 2 could not differ; the refusal named the exact defect (`answer-unknown-ref`, token `sf41e72-32` — an ordinal the printed catalog never bound). The witness reproduces the same shape with an injected offline caller: attempt 1 sends prompt `e1e014c2d797…`, and attempt 2 of the PRE-TASK loop (injected control `blind-decode-retry`) hashes to the SAME bytes and is refused identically — the measured no-new-information retry. Paid bytes, frozen snapshots and refusal records were never edited.

**The two-family table (Plan 2, ONE table).** `packages/quay/src/semantic/domain-history/refusal-repair.ts#REFUSAL_REPAIR_TABLE`.
- REPAIRABLE (6): `answer-unknown-ref`, `answer-foreign-ref`, `answer-ref-kind-mismatch`, `answer-fact-unbound-task`, `answer-malformed-json`, `answer-not-an-object`.
- NOT REPAIRABLE (17, enumerated): `answer-missing-ref`, `answer-unlabelled-member`, `answer-theme-basis-mismatch`, `answer-basis-partial-label`, `answer-basis-not-a-label`, `answer-relation-drift`, `answer-omitted-relation`, `answer-multi-evidence-missing`, `answer-fabricated-coverage`, `answer-excerpt-mismatch`, `answer-fact-hash-mismatch`, `answer-ref-reassigned`, `answer-cross-scope-ref`, `answer-catalog-drift`, `answer-contract-mismatch`, `answer-truncated`, `answer-absent`.
- Fail-closed: an UNLISTED code (and `null`/`undefined`/`""`/`THREW`/`TIMEOUT`) answers `not-repairable` — pinned by witness 5, which also pins the repairable set to EXACTLY those six.

**The note (Plan 4).** Deterministic for one `(refusal, catalog)`: witness 6 calls `repairNoteFor` twice and compares BYTES; a different code produces a different note. The reason is capped at 400 chars with a `…` marker (a 5000-char reason stays bounded). The note carries the refusal code, the subject path, the capped reason and the printed token ranges (`t<tag>-01 .. t<tag>-0N`, `s<tag>-01 …`, and the explicit `(none printed …)` line for a kind the prompt never printed). It carries NO frozen content: witness 6 asserts the note contains no frozen heading, no frozen excerpt prefix (≥24 chars), no record hash, and neither the catalog digest nor its binding digest.

**Both attempt prompt hashes + the ledger + the zero-call replay (Plan 5/7).**
- `node scripts/analysis/domain-history-runtime.mjs --check` → `domain-history runtime: 24 pass · 0 fail · 0 not-evaluated (exit 0)`. New arm `REPAIR`: `one bounded repair on "task:units:u000-f63cd42d867f": attempt-1 prompt e1e014c2d797… → attempt-2 prompt a5f7757d8ee5… (note ead35286362e…, 1080 chars) · ledger attempts=3 invocations=3 tokens=123 · lineage refusal=answer-unknown-ref@unit.tasks[0].development.evidence[0] base=e1e014c2d797… repaired=a5f7757d8ee5… · ZERO-CALL replay: 2/2 shard(s) reused, 0 invocation(s)` plus the first four note lines. The arm also asserts the repaired prompt KEEPS the shard's own bytes verbatim (appends only).
- `node scripts/analysis/domain-history-compact-answer.mjs --check` → `15/15 arm(s) passed, 0 failed, 0 not-evaluated` (exit 0). New arm `CORRECTIVE-RETRY`: `attempt-1 prompt aaec9d47b398… → attempt-2 prompt 68c343e17f04… (note a10869011dd2…, 1081 chars); ledger attempts=3 invocations=3 tokens=123; lineage refusal=answer-unknown-ref@unit.tasks[0].development.evidence[0]; ZERO-CALL replay 2/2 shard(s) reused / 0 invocation(s)`.
- Every pre-existing arm and adverse control remains in both checkers (runtime 23 → 24; compact 14 → 15).

**Each new control turns its OWN arm red.** `--inject-control-failure blind-decode-retry` (an adapter with NO repair capability = the pre-task loop):
- runtime: `FAIL REPAIR … the IDENTICAL prompt was re-sent … attempt 2 carries no repair note … no lineage` → `23 pass · 1 fail (exit 1)`.
- compact: `FAIL CORRECTIVE-RETRY: BLIND-DECODE-RETRY` + `PASS CONTROL the injected control blind-decode-retry turned CORRECTIVE-RETRY red as required` → `15/16 arm(s) passed, 1 failed (exit 1)`.

**The witness file (`plugin/test/domain-history-corrective-retry.test.mjs`, 7/7 pass).** Every arm drives the SHIPPING runtime (`executeReportRun`) over the SHIPPING compact adapter with an injected offline caller, and the reply is RENDERED FROM THE PROMPT IT WAS GIVEN (its own header digests, catalog refs and task rows) — ⛔ no recorded fixture.
1. ONE repair: exactly 2 asks for the refused shard, attempt 2 differs, carries the note marker + the code + the task/section token ranges, and the shard's own bytes stay a prefix; the ledger's second record carries the lineage (`noteHash`, `basePromptHash`, `promptHash`, `refusedAttempt=1`) and the shard cache carries the SAME lineage; the artifact publishes.
2. Second refusal (prose instead of one answer object → `answer-malformed-json`) fails with ITS OWN code after exactly `retries + 1 = 2` attempts; both attempts are ledgered as `["answer-unknown-ref", "answer-malformed-json"]`.
3. `retries: 0`: ONE ask, NO note anywhere, one failed ledger record, no lineage.
4. Non-repairable (`answer-unlabelled-member`, a member claiming a label its frozen row does not carry): re-asked BYTE-IDENTICALLY (`assert.equal(here[1].prompt, here[0].prompt)`), both records carry NO lineage.
5. The table (see above), including fail-closed unlisted/absent codes.
6. Note determinism/boundedness/no-frozen-content (see above).
7. Replay honesty: a second run over the SAME corpus with a caller that THROWS is never reached — `reused=planned`, `invocations=0`; then ONE byte of the stored lineage's `promptHash` is tampered and the next run FAILS with `repair-lineage-unrebuildable` (⛔ not a silent hit), still with zero invocations.

**Replay/recorded transports never repair.** The repair is attempted only when `adapter.transport.mode === "model"` AND the adapter carries `repairRequest`; the legacy v4 adapter and every replay adapter carry none, so their behaviour is today's byte-for-byte (the pre-existing runtime tests 9a–9d, including the malformed-answer retry `9b`, still pass unchanged). Unrepaired shards keep their cache hits: the runtime's `CACHE-ISOLATION` arm (unchanged) still reads `reused=planned` with untouched shard files.

**Ledger/carrier shape.** `ModelCallRecord.repair` (`packages/quay/src/report/run-store/types.ts`) and `AnalyzerShardCacheRecord.repair` (`…/run-store/model-shards.ts`) carry `AnalyzerShardRepairLineage` (`refusal`, `noteHash`, `noteChars`, `promptHash`, `basePromptHash`, `refusedAttempt`); absent ⇔ the attempt/answer came from the shard's own first ask (硬规则 6 — absence is a reading, not a default). A stored lineage that cannot be READ is `unreadable` (never a hit); one that cannot be REBUILT is `repair-lineage-unrebuildable`. The repaired acceptance is stored under the shard's own FIRST-ASK key, which is why it remains a cache hit.

**Scope discipline.** The repair covered the analyzer shard loop (`report-service.ts#answerAnalyzerShard`) only; the claims path's pre-existing `buildRepairPrompt` retry was not modified. Four declared surfaces were not needed and were NOT touched: `task-codec.ts`, `compact-answer.ts`, `task-prompts.ts`, and the two domain test files (`plugin/test/domain-history-runtime.test.mjs`, `plugin/test/domain-history-compact-answer.test.mjs`) — both still pass unchanged (29 tests and 27 tests respectively). Two ADAPTER files had to be declared and edited because the repair's CONTENT lives behind the adapter seam: `semantic/domain-history/analyzer.ts` (the optional `repairRequest` method + lineage vocabulary) and `semantic/domain-history/task-analyzer.ts` (the compact adapter builds the note from ITS catalog; the legacy contract carries none). `docs/references/domain-history-answer-contract.md` gained §6b (the two families, the note, the lineage, the budget, the replay rule) and its "no repair" bullet was corrected.

**ADR-007 dark axes — direct readings, not a disclaimer:**
- L_G archguard: cycles=0 (`archguard_detect_cycles`, package granularity, `evaluated=true`, `cycles=[]`, `maxScc=1`, `bridges=[]`, 9164 entities / 73 package nodes, scope `fresh` at `d68b8c007c91`).
- L_D import-graph: valueSccs=0 typeSccs=0 reverseEdges=0 (`node --experimental-strip-types plugin/scripts/import-graph-check.ts --root <worktree>` → exit 0; files=872, edges=2913 (value 2646 / type 267), headBaseline `{"valueSccs":0,"typeSccs":0,"reverseEdges":0}`), gateLayerViolations=0, retiredShimHits=0, kernelViolations=0. The two NEW edges (`report/run-store → semantic/domain-history/{analyzer,refusal-repair}.ts`) point report → semantic, the allowed direction; the domain slice gained no edge into report (the runtime checker's `DIRECTION` arm: `12 import edge(s), NONE reaching report/ or plugin/`).
- Layering: the new module is declared in `packages/quay/test/domain-history-layering.test.mjs#LAYERS.task` with its measured rank, so L1/L2/L3 (assignment, downward edges, acyclicity) still pass.

**Scoped gate and drift guards.** `bash scripts/test.sh --for-task gap-domain-history-corrective-retry-on-refusal --allow-thin` → exit 0 (`tests 141, pass 141, fail 0`, every static arm PASS; re-run on the merged tree `b3300ed10` with the same reading). `worker-driver.ts --verify-run` → `classification: "green"`, scoped gate exit 0 (67.1 s). Scoped-gate cache written against develop `fd9e7e71a02a3c036b62dedbb508c3b3aae6879e`. `registry-bare-filename-scan.ts --check` → PASS (exit 0; 11 referenced script(s) + 1101 extra-kind ref(s), none in the dead set, `after=15`). `anti-drift-touches-check.ts --task … --merge-target develop` → `ANTI-DRIFT OK … 11 actual file(s), all within declared Touches (17 glob(s))`. The prebuilt `dist` was produced once by a REAL build step (`packages/quay/scripts/build-dist.mjs` + `packages/quay-native/scripts/build-dist.mjs` + `sync-vendor.sh --sync-dist`) so the scoped gate could consume it — ⛔ no build runs inside any test or checker.

**Budget and boundary honoured.** Total attempts stay `retries + 1`; the repair spends an attempt the run already declared, and `retries: 0` gets no repair (witness 3). Max ONE repair per shard; a failed repair reverts the loop to the blind re-ask; a repaired prompt is re-checked against the ACCEPTED `contextTokens` envelope (`request-envelope-exceeded`, ⛔ never truncated). Zero live model calls, zero profile/model/role/config change, no new generator, no second catalog, no directory/type cycle, no nested build inside tests/checkers; paid raw replies, frozen snapshots and source-project stores are untouched. This task launches no campaign, ticks no Q8/Q9 acceptance and claims no model compliance.

## Touches

- packages/quay/src/report/report-service.ts
- packages/quay/src/report/run-store/types.ts
- packages/quay/src/report/run-store/model-shards.ts
- packages/quay/src/semantic/domain-history/refusal-repair.ts (new)
- packages/quay/src/semantic/domain-history/analyzer.ts
- packages/quay/src/semantic/domain-history/task-analyzer.ts
- packages/quay/src/semantic/domain-history/task-codec.ts
- packages/quay/src/semantic/domain-history/compact-answer.ts
- packages/quay/src/semantic/domain-history/task-prompts.ts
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
