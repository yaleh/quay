---
id: gap-model-batch-conservative-omission-close
title: Close the conservative-prefix entity-omission gap so the frozen GOAL-929
  quality judge passes (rubric unchanged)
status: ready
labels:
  - gap
  - model-batch
parent: null
children: []
extra:
  schema: execution
  priority: P0
depends_on:
  - gap-model-batch-prompt-granularity
  - gap-model-batch-quality-judge
goal_ac: AC-1084
---
## Proposal

**AC-1084 asks for a PASS, and today the answer is a measured FAIL.** GOAL-929's AC-1084 requires the direct transport and the conservative prefix to pass a same-set quality judge against Claude Code before any rollout. The judge exists and is trustworthy; its verdict on the current candidate is fail:

- frozen set `goal929-qj-189-v1` (189 sections; identity + `sourceHash` + canonical text frozen inside the report), arms `claude-code` (reference, read-only production extraction objects), `direct-base`, and `direct-conservative` (= `conservative-granularity/v1`), 189/189 evaluated rows per arm;
- gated failure of the rollout candidate: `entityOmission.set` = 0.2012 > the 0.20 ceiling — 508 of 2,525 reference-grounded entities missed, i.e. **3 entities over the line** — plus `entityOmission.sectionCeiling`: 2/189 sections above 0.60 (`QN-033|ac#0` 0.636, `DIR-118|dod#0` 0.615);
- every non-omission measure is already non-inferior (grounding 0.953 vs 0.937, claim support 0.982 vs 0.863, open-question anchoring 0.966 vs 0.884, 0 empty extractions); `direct-base` fails the same two omission criteria at 0.322 and is recorded as a named finding — it is not the deployment candidate.

**Why the earlier work did not hold.** `gap-model-batch-quality-judge` (done, claimed AC-1084) built the instrument, and was explicit that its own ACs were about the judge rather than about AC-1084 being met: it recorded "this judge says fail" and left the rollout unselected. So the criterion was never made true — the instrument says the candidate is strictly worse at ENTITY RECALL, by a margin small enough to sit inside run-to-run noise but not explained away by it. No task claiming AC-1084 is in flight.

**The cheap "fixes" are the ones this task forbids itself.** Move `entityOmissionArmMax`; re-scope the gated population to artifacts (the candidate's artifact-only omission is 0.118, comfortably under 0.20); drop the two catastrophic sections from the set; re-roll the model until 505/2,525 lands. Each of those makes `--check` green without changing the extraction — each makes the criterion unfalsifiable, which is precisely what AC-1084 exists to prevent. The deficit is real and typed: of the 508 misses, 38 are paths, 110 symbols, 196 ids, 163 prose and 1 CJK phrase (reference population 769 / 487 / 715 / 553 / 1). Re-scoping the gate to the artifact population is a human policy decision, not an executor option.

**What this task does.** Close the omission gap in the extraction itself, inside the adopted conservative decision (short user prefix only, no long system prompt, no open-question appendix, production default prompt untouched) and as a NEW versioned variant `conservative-granularity/v2`, so the failing reading stays attributable to the exact v1 text that produced it. Then re-measure on the SAME frozen section set and turn `--check` green — with the rubric, thresholds, decision policy, gated population and section set provably unchanged.

Three judge-side additions are in scope, because each closes a way a future green could be fake and each is supplied by the retained failing baseline rather than by optimism:

- `baseline.nonLoosening` — a slim committed copy of today's failing reading, which `--check` diffs the new report against: thresholds, decision-policy fields, gated-population definition and the frozen identity set must be identical; only pre-registered TIGHTENINGS may be added.
- `stability.twoRuns` — two independent fresh candidate runs whose verdicts must agree. The justification is the reading, not a taste: the candidate is 3 entities from the ceiling, so a single run's green is inside the model's own noise and cannot be distinguished from a lucky roll.
- `inflation.guard` — all-arm entity totals recorded and gated at `candidate grounded entities <= 1.25 x reference grounded entities` on the same set. Without it the cheapest pass is "enumerate every literal token" (omission falls, literal-occurrence grounding stays high), which answers a different question than the incumbent's.

`direct-base` is not required to pass: `decision-policy-v1` treats it as the discarded comparison arm and its measured failure stays recorded. Production transport stays `claude-code`; the default prompt stays the default; v2 is available ≠ enabled.

<!-- dedup-ref --> **Dedup / granularity decision.** `gap-model-batch-quality-judge` (done, AC-1084) built the instrument and honestly judged fail; `gap-model-batch-prompt-granularity` (done, AC-1083) built the v1 variant and its cache namespace. This task changes the EXTRACTION (a v2 prefix) and makes the judge refuse three fake greens. It shares one file, `packages/quay/src/semantic/task-semantic-service.ts`, with `gap-model-batch-transport-rollout` (todo), whose scope is config/flag/default-transport: independent acceptance, therefore separate rather than merge — and the scheduler serializes on Touches anyway, so no parallelism is lost.

## Plan

1. **v2 variant.** Register `conservative-granularity/v2` in `EXTRACTION_PROMPT_VARIANTS` with namespace `${EXTRACTION_PROMPT_SCHEMA}+conservative-granularity/v2` (suffix rule, never a second base literal). Its text is v1's `CONSERVATIVE_GRANULARITY_PREFIX_LINES` plus a minimal, still-short addition aimed at the measured miss kinds: name identifiers/ids and prose-named artifacts, actors and metrics that the section itself names, not only file paths and symbols. Keep it a USER PREFIX — no system prompt, no open-question lines, and do not raise the pinned length ceiling. Leave v1's lines byte-identical so the failing reading stays attributable. Production selection stays `default`; `selectExtractionPromptVariant(true)` keeps its current meaning.
2. **Re-measure on the production path.** Reference arm = the read-only production extraction objects (unchanged). `direct-base` = replay its persisted raw rows (its prompt did not change; re-rolling it adds noise, not evidence). Candidate v2 = fresh real calls through `buildBatchExtractionPrompt(items, {promptVariant: "conservative-granularity/v2"})` → `parseBatchExtractionAnswer` → `validateExtractionPayload` → `createHttpAnthropicWarmupCallFn` (model `deepseek-v4.1-flash`, host recorded by `baseUrlHost`, thinking disabled, temperature 0), same batch size and concurrency as the v1 measurement, **twice and independently** (separate raw dirs, zero cache hits). The producer resolves `ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN`; when they are unresolvable the carrier returns named `HTTP_*_UNRESOLVED` failures — that run is NOT evidence, and rows are never fabricated.
3. **Retain the failing baseline BEFORE regenerating the report**: `docs/analysis/goal929-quality-judge.baseline-fail.v1.json` (new, slim): schema, rubric including fingerprint + thresholds + decision policy + gated-population definition, the v1 prefix text hash and variant id, the 189 frozen identities with their `sourceHash`es, per-arm summaries, decision, `instrumentRevisions`, run provenance. The full failing report stays in git history.
4. **Teach `--check` three refusals**, each fail-closed with its own outcome (missing input → exit 3, false claim → exit 1, never a value that shares a shape with green): `baseline.nonLoosening`, `stability.twoRuns`, `inflation.guard`.
5. **Extend the variant test** `plugin/test/semantic-extraction-prompt-granularity.test.mjs` for v2's shape, namespace, v1-unchanged and default-selection invariants, plus its negative controls.
6. **Regenerate and prove green**: `--check` → 0; `--self-test` → 0; `--negative-control` → 0 with the three new mutations rejected.

## Acceptance Criteria

- [x] `node scripts/analysis/goal929-quality-judge.mjs --check` exits 0 and the report's `decision.verdict === "pass"`, with `decision.basis` naming the recomputed criterion ids (`entityGrounding.nonInferiority`, `entityOmission.set`, `entityOmission.sectionCeiling`, `claimSupport.nonInferiority`, `openQuestionAnchor.nonInferiority`, `emptyExtraction.zero`) — the green is decided by the rows, not by a flag and not by a counts-only basis.
- [x] On the same 189 frozen identities (`goal929-qj-189-v1`, identical `sourceHash` set) all three arms carry 189/189 evaluated rows, and the rollout candidate (`direct-conservative`, carrying the v2 text) satisfies `entityOmission.set <= 0.20`, every section's omission `<= 0.60` — including `QN-033|ac#0` and `DIR-118|dod#0`, whose readings are printed — and all three non-inferiority measures `>= reference - declared drop bound`. Sample size, per-section `vsReference` differences and the rubric appear in the report.
- [x] No-loosening, mechanically: `docs/analysis/goal929-quality-judge.baseline-fail.v1.json` is committed and every `rubric.thresholds` key, `rubric.decisionPolicy` field and gated-population definition present in it carries an IDENTICAL value in the regenerated report (only additions recorded in `instrumentRevisions` as tightenings are allowed); `--check` exits non-zero when the baseline is missing or when any of those values is relaxed, and `--negative-control` proves both directions.
- [x] Stability: the report carries >= 2 independent fresh candidate runs (distinct `startedAt`, separate raw dirs, zero cache hits), each run's rows re-measured from its own payloads, both verdicts `pass`; `--check` exits non-zero with fewer than 2 runs or with disagreeing verdicts, proven by a mutation.
- [x] Non-inflation: the rubric declares BEFORE the fresh runs (and records in `instrumentRevisions`) the guard `candidate grounded entities <= 1.25 x reference grounded entities` on the same set; the report records all three arms' entity totals; `--check` exits non-zero when it is exceeded, proven by a mutation. Claim/entity/open-question COUNTS otherwise still gate nothing.
- [x] `node --test plugin/test/semantic-extraction-prompt-granularity.test.mjs` exits 0 and pins: `conservative-granularity/v2` registered; namespace literal `…+conservative-granularity/v2`; the v2 prefix still a short user prefix (the existing length ceiling is NOT raised); no system prompt; no open-question appendix; v1's prefix lines byte-identical to their committed text; `DEFAULT_EXTRACTION_PROMPT_VARIANT === "default"`; and four negative controls red (prefix removed / system prompt added / openQ lines added / v2 selected by default).
- [x] `node scripts/analysis/goal929-quality-judge.mjs --negative-control` exits 0 with at least three new mutations among the rejected set (relaxed threshold against the baseline, single run, inflated arm), and `--self-test` exits 0.
- [x] No production switch: `packages/quay/src/cli/semantic-warmup.ts`'s production call site still passes no prompt variant, and the diff against `develop` touches none of `packages/quay/src/cli/semantic-warmup.ts`, `plugin/scripts/task-worker*`, `plugin/scripts/fix-worker*`, or any task-worker/fix-worker role, argv or tool-permission file.

## DoD

- Green is decided by rows in three DISTINGUISHABLE outcomes, not one: `--check` on the new report exits 0; on the slim baseline (no rows) it exits 3; on a mutation carrying a genuinely failing arm it exits non-zero. Evidence quotes all three.
- Attributable: the report names the candidate variant id, its prefix text hash and its prompt namespace; the baseline names the v1 text hash that produced the failing reading; the delta between the two readings is a recorded prompt/parser change — a re-roll with no text change is not evidence.
- Production path, not a bespoke harness: the candidate is measured through the builder, parser and carrier the production loop itself uses; model and base host are recorded; the reference arm is read-only production data; production still selects no variant.
- The failing reading is preserved and auditable in-tree (baseline committed, v1 text unchanged), so a later reader can tell a real improvement from a rubric that moved.
- Adopted decision respected: v2 is a short user prefix with no system prompt and no open-question appendix; v1 stays available; nothing selects v2 by default; no rollout config lands in this task.
- If an honest mechanism change cannot clear the gates (including the 1.25x ceiling): leave `--check` red, move no threshold, population or section, write the measured readings into `## Evidence`, and park the task at `needs-human` naming the one policy question the reading raises (whether the gated population should be artifacts only) — that is a human ruling, and the executor may not substitute it for evidence.

## Evidence

Every line below is a command's output from this task's worktree, 2026-12-27. Nothing here is a plan or an intent.

**Attribution — what changed is the prompt text, and it is a content address, not a label.**
- v1 prefix text `sha256:348cb0bc49c068ed27d7020fd1f4f686c9699ae18dde9677e4fa7416233ea8e6` — frozen, never edited; the committed baseline names it and records the FAILING decision (`fail`, `entityOmission.set` 0.2011 = 508/2525 missed, sections `QN-033|ac#0` 0.636 and `DIR-118|dod#0` 0.615).
- v2 prefix text `sha256:e4b97ab1c185a23dfeacd60f89707be3182087d106f64d8af307a5929d638f06` = v1's four lines (byte-identical, asserted) + two lines naming the measured miss kinds; namespace `quay-task-semantic-extract-prompt/v1+conservative-granularity/v2`.
- Identical across the two readings: the 189 frozen identities AND their `sourceHash` multiset (`identical to baseline: true`), the model `deepseek-v4.1-flash` at `baseUrlHost 127.0.0.1:26510` (thinking disabled, temperature 0), batch size 10 / concurrency 8, the read-only reference objects.
- `--check` prints `attribution.baselineV1Hash: … === sha256:348cb0b…` and `candidate.prompt.prefixHash: … === sha256:e4b97a…`, so a re-roll with no text change cannot pass as this delta.

**Readings on the same 189 sections** (rollout candidate = `direct-conservative`; two independent fresh runs, row-for-row identical):

| measure | reference (`claude-code`) | `direct-base` (replayed) | candidate v2 |
|---|---|---|---|
| entityOmission.set | 0 by construction | 0.3220 (813/2525) | **0.0966** (244/2525) |
| entityOmission worst section | 0 | 0.7200 (`DIR-107\|ac#0`) | **0.5455** (`DIR-093\|proposal#0`) |
| `QN-033\|ac#0` omission | 0 | — | **0.1818** (2/11) |
| `DIR-118\|dod#0` omission | 0 | — | **0.3846** (5/13) |
| entityGrounding | 0.9366 | 0.9381 | **0.9509** |
| claimSupport | 0.8634 | 0.9855 | **0.9876** |
| openQuestionAnchor | 0.8838 | 0.9552 | **0.9628** |
| emptyExtractions | 0 | 0 | **0** |
| grounded entities (inflation guard 1.25x ⇒ 3156) | 2525 (1.000x) | 1712 (0.678x) | **2886 (1.143x)** |
| artifact-only omission (DIAGNOSTIC, not gated) | 0 | 0.2548 | 0.0533 |

Raw counts, verbatim: candidate `entities 3035 / grounded 2886`, `claims 1207 / supported 1192`, `openQuestions 242 / anchored 233`; the 508 → 244 miss reduction comes WITH grounding up (0.9509) and no empty extraction, i.e. not by padding — and the 1.143x reading is the guard's own answer to that question.

**The three DISTINGUISHABLE outcomes (DoD).**
1. new report: `--check` ⇒ `--check: PASS (exit 0)`, `decision.verdict "pass"`, basis `[entityGrounding.nonInferiority, entityOmission.set, entityOmission.sectionCeiling, claimSupport.nonInferiority, openQuestionAnchor.nonInferiority, emptyExtraction.zero, entityInflation.bounded]`.
2. evidence absent (the slim baseline, which carries no rows): `--check --out docs/analysis/goal929-quality-judge.baseline-fail.v1.json` ⇒ `--check: NOT-EVALUATED (exit 3)` with `sectionSet.text … (0/189)` and a different `rubric.fingerprint`.
3. a genuinely failing arm (report copy whose candidate run 1 carries the REAL measured `direct-base` rows, omission 0.3220): `--check` ⇒ `FAIL (exit 1)`, `decision: fail — CANDIDATE_ARM_FAILED: direct-conservative fails entityOmission.set, entityOmission.sectionCeiling` plus `stability.twoRuns: CANDIDATE_RUN_DID_NOT_PASS: per-run verdicts ["fail","pass"]`.

**The three guards, each declared before the run and each shown to bite.**
- `baseline.nonLoosening` — `--check` reports `baseline.thresholds.kept` (13/13 still declared), `baseline.thresholds.notRelaxed`, `baseline.thresholds.additionsPreRegistered` (`entityInflationMax`), `baseline.decisionPolicy.identical` (4 fields), `baseline.gatedPopulation.identical` (`entityOmission`, `entityInflation`), `baseline.sectionSet.identical` (189) and `baseline.sectionSet.sourceHashes`. Mutations rejected: withdrawn baseline ⇒ exit 3 (`baseline.present`); `entityOmissionArmMax` raised 0.2 → 0.5 in the report *and re-fingerprinted* ⇒ exit 1 `baseline.thresholds.notRelaxed: … (ceiling raised)`; `entityGroundingReferenceCalibrationMin` lowered 0.8 → 0.5 the same way ⇒ exit 1 `(floor lowered)`; decision-policy moved, gated population re-scoped to artifacts, frozen set shrunk ⇒ exit 1 each. A `--baseline /nonexistent` run ⇒ exit 3.
- `stability.twoRuns` — 2 runs, `startedAt` 2026-12-27T14:41:57.935Z / 14:42:37.580Z, raw paths `.quay/goal929-quality-judge-raw/direct-conservative/run-1/…` and `run-2/…`, `cache.rowsServedFromCache 0` on both, verdicts `["pass","pass"]`. ⛔ Honest limit recorded: at temperature 0 the model is deterministic on this set, so run 2 reproduces run 1 row-for-row — the guard therefore demonstrates REPRODUCIBILITY of the reading, not sampling independence. Mutations rejected: single run ⇒ exit 3; duplicated `startedAt` ⇒ exit 1; a run with `rowsServedFromCache 12` ⇒ exit 1.
- `inflation.guard` — rubric threshold `entityInflationMax = 1.25`, pre-registered in `instrumentRevisions` as `kind:"tightening"` before the fresh runs; `entityTotals` records all three arms; criterion reading `grounded entities 2886 <= 1.25 x reference 2525 (= 3156)`. Mutation rejected ⇒ exit 1 `inflation.bounded: direct-conservative: grounded entities 10131 <= …` (the fixture adds GROUNDED literal tokens only, so grounding stays high and omission falls — exactly the fake pass the guard exists for).

**The instrument's own contract.** `--negative-control` ⇒ exit 0, `PASS — every mutation rejected` (21/21: 11 pre-existing + 10 new). `--self-test` ⇒ exit 0: `identity-arms` fixture reaches exit 0 (the green branch is reachable) and the real report exits with the code its rows imply.

**Production path, not a bespoke harness.** The candidate rows are produced by `buildBatchExtractionPrompt` → `parseBatchExtractionAnswer` → `validateExtractionPayload` → `createHttpAnthropicWarmupCallFn` — the same builder/parser/carrier the production drain uses; the reference arm is the read-only production extraction objects. `packages/quay/src/cli/semantic-warmup.ts:845` still calls `buildBatchExtractionPrompt(items)` with no variant, `DEFAULT_EXTRACTION_PROMPT_VARIANT === "default"`, and `git diff develop -- packages/quay/src/cli/semantic-warmup.ts 'plugin/scripts/task-worker*' 'plugin/scripts/fix-worker*'` is empty. `direct-base` rows were replayed from the persisted raw rows recovered verbatim out of the previous (committed) failing report — its prompt did not change, so re-rolling it would add noise, not evidence.

**Pre-merge gates in this worktree.** `bash scripts/test.sh --for-task gap-model-batch-conservative-omission-close --allow-thin` ⇒ exit 0 (80/80 tests, incl. the 7 variant tests). `registry-bare-filename-scan --check` ⇒ `PASS … none in dead set`. `anti-drift-touches-check` ⇒ `ANTI-DRIFT OK … all within declared Touches`. `npx tsc --noEmit -p packages/quay` ⇒ exit 0.

## Touches

- packages/quay/src/semantic/section-contract.ts
- packages/quay/src/semantic/task-semantic-service.ts
- scripts/analysis/goal929-quality-judge.mjs
- plugin/test/semantic-extraction-prompt-granularity.test.mjs
- docs/analysis/goal929-quality-judge.json
- docs/analysis/goal929-quality-judge.baseline-fail.v1.json (new)
- tasks/gap-model-batch-conservative-omission-close.md

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只改一个 prompt 变体的文本与其缓存命名空间、并扩展现有只读 judge 的报告校验；不新增生产 import 边、不改执行路径或包结构，L_D/L_G 不适用也未被测量。