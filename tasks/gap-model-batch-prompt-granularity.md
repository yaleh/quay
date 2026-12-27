---
id: gap-model-batch-prompt-granularity
title: Versioned conservative prompt prefix for batch extraction granularity
status: ready
labels:
  - gap
  - model-batch
parent: null
children: []
extra:
  schema: execution
  priority: P0
depends_on: []
goal_ac: AC-1083
---
## Proposal

The direct-vs-Claude quality gap is primarily prompt granularity: base direct merges independent claims and omits named entities. The adopted conservative fix is a short user prefix only — no long system prompt and no open-question appendix. It must be a versioned **variant** first: the production default prompt stays unchanged until the quality judge and the opt-in rollout.

## Plan

1. Add a versioned conservative prompt variant/selector with the short user prefix: preserve separate bullets/requirements as claims, do not split one assertion's examples/qualifiers, and enumerate named file paths/symbols/fields/methods/metrics/test filenames.
2. The variant must NOT add a system prompt or open-question instructions; the default prompt selection remains the current prompt.
3. Selecting the variant changes the prompt schema/fingerprint so pre-change objects cannot be reused as hits; the default prompt keeps its existing key.
4. Add `plugin/test/semantic-extraction-prompt-granularity.test.mjs` with positive variant-shape, unchanged-default, and cache-key/version negative controls.

## Acceptance Criteria

- [x] `node --test plugin/test/semantic-extraction-prompt-granularity.test.mjs` exits 0; the conservative variant contains the short prefix and contains no long system prompt/open-question appendix.
- [x] The default prompt selection is unchanged until the rollout flag is enabled; selecting the conservative variant changes the prompt schema/fingerprint and a pre-change object is not a hit under the variant.
- [x] The test fails if the prefix is removed, if a long system instruction/openQ appendix is added, or if default selection is silently switched.

## DoD

- [x] The variant is available but not the production default; the default prompt selection remains current.
- [x] Cache invalidation applies only when the variant is selected; migration impact is stated.
- [x] No task-worker/fix-worker change.

## Migration impact

The variant id is a SUFFIX of the base prompt schema
(`quay-task-semantic-extract-prompt/v1+conservative-granularity/v1`), so:

- **Variant OFF (production default, and what every caller does today):** the namespace is
  `EXTRACTION_PROMPT_SCHEMA` unchanged and the prompt text is byte-identical to the pre-change
  prompt — zero cached objects are invalidated, no re-extraction.
- **Variant ON:** every extraction cached under the default namespace misses by construction, so
  the variant path re-extracts (the intended cost of asking a different question). The batched
  path's answers also stop being valid hits for the single-section routine, which is deliberate:
  after the prefix is added the two paths no longer ask the same question.

Nothing in this repo selects the variant: `buildBatchExtractionPrompt(items)` is called without
`opts` at its one production call site (`semantic-warmup.ts`), and the rollout flag
(`loop.semantic_warmup.prompt_variant`) belongs to `gap-model-batch-transport-rollout`.

## Touches

- packages/quay/src/semantic/task-semantic-service.ts
- packages/quay/src/semantic/section-contract.ts
- packages/quay/src/semantic/semantic-fingerprint.ts
- plugin/test/semantic-extraction-prompt-granularity.test.mjs
- tasks/gap-model-batch-prompt-granularity.md

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只增加 prompt 变体选择与测试，不新增生产 import 边或包结构变化，L_D/L_G 不适用也未被测量。