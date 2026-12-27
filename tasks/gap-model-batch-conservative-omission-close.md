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

- [ ] `node scripts/analysis/goal929-quality-judge.mjs --check` exits 0 and the report's `decision.verdict === "pass"`, with `decision.basis` naming the recomputed criterion ids (`entityGrounding.nonInferiority`, `entityOmission.set`, `entityOmission.sectionCeiling`, `claimSupport.nonInferiority`, `openQuestionAnchor.nonInferiority`, `emptyExtraction.zero`) — the green is decided by the rows, not by a flag and not by a counts-only basis.
- [ ] On the same 189 frozen identities (`goal929-qj-189-v1`, identical `sourceHash` set) all three arms carry 189/189 evaluated rows, and the rollout candidate (`direct-conservative`, carrying the v2 text) satisfies `entityOmission.set <= 0.20`, every section's omission `<= 0.60` — including `QN-033|ac#0` and `DIR-118|dod#0`, whose readings are printed — and all three non-inferiority measures `>= reference - declared drop bound`. Sample size, per-section `vsReference` differences and the rubric appear in the report.
- [ ] No-loosening, mechanically: `docs/analysis/goal929-quality-judge.baseline-fail.v1.json` is committed and every `rubric.thresholds` key, `rubric.decisionPolicy` field and gated-population definition present in it carries an IDENTICAL value in the regenerated report (only additions recorded in `instrumentRevisions` as tightenings are allowed); `--check` exits non-zero when the baseline is missing or when any of those values is relaxed, and `--negative-control` proves both directions.
- [ ] Stability: the report carries >= 2 independent fresh candidate runs (distinct `startedAt`, separate raw dirs, zero cache hits), each run's rows re-measured from its own payloads, both verdicts `pass`; `--check` exits non-zero with fewer than 2 runs or with disagreeing verdicts, proven by a mutation.
- [ ] Non-inflation: the rubric declares BEFORE the fresh runs (and records in `instrumentRevisions`) the guard `candidate grounded entities <= 1.25 x reference grounded entities` on the same set; the report records all three arms' entity totals; `--check` exits non-zero when it is exceeded, proven by a mutation. Claim/entity/open-question COUNTS otherwise still gate nothing.
- [ ] `node --test plugin/test/semantic-extraction-prompt-granularity.test.mjs` exits 0 and pins: `conservative-granularity/v2` registered; namespace literal `…+conservative-granularity/v2`; the v2 prefix still a short user prefix (the existing length ceiling is NOT raised); no system prompt; no open-question appendix; v1's prefix lines byte-identical to their committed text; `DEFAULT_EXTRACTION_PROMPT_VARIANT === "default"`; and four negative controls red (prefix removed / system prompt added / openQ lines added / v2 selected by default).
- [ ] `node scripts/analysis/goal929-quality-judge.mjs --negative-control` exits 0 with at least three new mutations among the rejected set (relaxed threshold against the baseline, single run, inflated arm), and `--self-test` exits 0.
- [ ] No production switch: `packages/quay/src/cli/semantic-warmup.ts`'s production call site still passes no prompt variant, and the diff against `develop` touches none of `packages/quay/src/cli/semantic-warmup.ts`, `plugin/scripts/task-worker*`, `plugin/scripts/fix-worker*`, or any task-worker/fix-worker role, argv or tool-permission file.

## DoD

- Green is decided by rows in three DISTINGUISHABLE outcomes, not one: `--check` on the new report exits 0; on the slim baseline (no rows) it exits 3; on a mutation carrying a genuinely failing arm it exits non-zero. Evidence quotes all three.
- Attributable: the report names the candidate variant id, its prefix text hash and its prompt namespace; the baseline names the v1 text hash that produced the failing reading; the delta between the two readings is a recorded prompt/parser change — a re-roll with no text change is not evidence.
- Production path, not a bespoke harness: the candidate is measured through the builder, parser and carrier the production loop itself uses; model and base host are recorded; the reference arm is read-only production data; production still selects no variant.
- The failing reading is preserved and auditable in-tree (baseline committed, v1 text unchanged), so a later reader can tell a real improvement from a rubric that moved.
- Adopted decision respected: v2 is a short user prefix with no system prompt and no open-question appendix; v1 stays available; nothing selects v2 by default; no rollout config lands in this task.
- If an honest mechanism change cannot clear the gates (including the 1.25x ceiling): leave `--check` red, move no threshold, population or section, write the measured readings into `## Evidence`, and park the task at `needs-human` naming the one policy question the reading raises (whether the gated population should be artifacts only) — that is a human ruling, and the executor may not substitute it for evidence.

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