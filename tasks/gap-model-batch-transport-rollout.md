---
id: gap-model-batch-transport-rollout
title: Opt-in transport config for semantic warmup (production default stays
  claude-code)
status: todo
labels:
  - gap
  - model-batch
parent: null
children: []
extra:
  schema: execution
  priority: P1
depends_on:
  - gap-model-batch-quality-judge
  - gap-model-batch-token-provenance
  - gap-model-batch-concurrency-pilot
goal_ac: AC-1086
---
## Proposal

After the quality judge, token/provenance and concurrency evidence pass, expose direct transport as an explicit opt-in while keeping `claude-code` as the production default. This is a configuration/rollout task, not a switch.

## Plan

1. Add `loop.semantic_warmup.transport` (default `claude-code`; allowed `claude-code|http-anthropic|http-openai`), validated fail-closed on malformed values.
2. Wire the transport to the existing batch call seam; direct is explicit only.
3. Add docs/help and a test proving default remains claude-code and fallback works.
4. Do not modify task-worker/fix-worker roles, argv or tool permissions.

## Acceptance Criteria

- [ ] `node --test plugin/test/model-batch-transport-optin.test.mjs` exits 0; default is claude-code, direct requires explicit config, malformed config fails closed and fallback is exercised.
- [ ] The concurrency-pilot/checker can read the opt-in surface; no silent default switch.
- [ ] No task-worker/fix-worker change.

## DoD

- [ ] Config, help/docs and tests agree; production default remains claude-code.
- [ ] T3 quality judge and T4 token evidence passed before this task is promoted.
- [ ] Rollback is one config change; no new driver kind.

## Touches

- packages/quay/src/cli/semantic-warmup.ts
- packages/quay/src/cli/help.ts
- plugin/test/model-batch-transport-optin.test.mjs
- tasks/gap-model-batch-transport-rollout.md

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只增加配置读取/文档与测试，不改变生产 import 边或执行路径，L_D/L_G 不适用也未被测量。