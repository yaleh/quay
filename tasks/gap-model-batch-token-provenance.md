---
id: gap-model-batch-token-provenance
title: Expose transport and exact token/cache provenance in warmup/report carriers
status: ready
labels:
  - gap
  - model-batch
parent: null
children: []
extra:
  schema: execution
  priority: P1
depends_on: []
goal_ac: AC-1085
---
## Proposal

warmup/report currently persist turns/duration/cost but not exact token usage; Claude Code's `total_cost_usd` for the unrecognized `v4.1flash-anthropic` alias is not DeepSeek pricing. This task makes transport and exact usage visible and separates provider price source from client fallback cost.

## Plan

1. Extend the batch call/run status/manifest with `transport`, `input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`, `priceSource`, `priceUnit`.
2. Direct HTTP reads usage from its response; Claude Code keeps its own stream usage; unreadable fields are null with a reason, never zero.
3. Ensure `total_cost_usd` is never labeled as actual DeepSeek cost.
4. Add `plugin/test/model-batch-token-provenance.test.mjs` using replay/no-real-model fixtures.

## Acceptance Criteria

- [x] `node --test plugin/test/model-batch-token-provenance.test.mjs` exits 0; status/run manifest expose the five token/cache fields and transport.
- [x] A missing token field is null with a reason, not 0; `total_cost_usd` is not used as the provider price.
- [x] Direct and Claude Code readings remain distinct.

## DoD

- [x] Token/provenance is readable from the same carrier the operator uses (`semantic warmup status` / report status).
- [x] No real model in tests; no task-worker/fix-worker change.

## Touches

- packages/quay/src/cli/semantic-warmup.ts
- packages/quay/src/core/semantic-warmup-carriers.ts
- plugin/scripts/task-semantic-manifest.ts
- plugin/scripts/task-semantic-routine.ts
- plugin/test/model-batch-token-provenance.test.mjs
- tasks/gap-model-batch-token-provenance.md

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只扩展只读 carrier 字段与测试，不改变生产依赖/执行路径，L_D/L_G 不适用也未被测量。
