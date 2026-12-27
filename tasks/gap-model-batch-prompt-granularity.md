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

The direct-vs-Claude quality gap is primarily prompt granularity: base direct merges independent claims and omits named entities. The adopted conservative fix is a short user prefix only — no long system prompt and no open-question appendix. The prompt must be versioned so old cache objects cannot be reused as hits under the new behavior.

## Plan

1. Add a versioned short user prefix constant for batch extraction: preserve separate bullets/requirements as claims, do not split one assertion's examples/qualifiers, and enumerate named file paths/symbols/fields/methods/metrics/test filenames.
2. Apply it to the batch prompt; do NOT add a system prompt and do NOT add open-question instructions.
3. Bump prompt schema/fingerprint/version so old extraction objects are misses, not silent hits.
4. Add `plugin/test/semantic-extraction-prompt-granularity.test.mjs` with positive prompt-shape and cache-key negative-control assertions.

## Acceptance Criteria

- [ ] `node --test plugin/test/semantic-extraction-prompt-granularity.test.mjs` exits 0; the generated prompt contains the conservative prefix and no long system prompt/open-question appendix.
- [ ] The prompt schema/fingerprint changes; a pre-change object cannot be resolved as a hit for the new prompt.
- [ ] The test fails if the prefix is removed, if the prompt adds a long system instruction, or if openQ is appended.

## DoD

- [ ] Prompt change is isolated from production rollout until the quality judge task passes.
- [ ] Cache invalidation/migration impact is stated; no claim that existing cache is still valid.
- [ ] No task-worker/fix-worker change.

## Touches

- packages/quay/src/semantic/task-semantic-service.ts
- packages/quay/src/semantic/section-contract.ts
- packages/quay/src/semantic/semantic-fingerprint.ts
- plugin/test/semantic-extraction-prompt-granularity.test.mjs
- tasks/gap-model-batch-prompt-granularity.md

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只修改 prompt 文本/版本常量与测试，不新增生产 import 边或包结构变化，L_D/L_G 不适用也未被测量。