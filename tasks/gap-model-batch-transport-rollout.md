---
id: gap-model-batch-transport-rollout
title: Opt-in transport config for semantic warmup (production default stays
  claude-code)
status: ready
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

After the quality judge, token/provenance and concurrency evidence pass, expose direct transport as an explicit opt-in while keeping `claude-code` as the production default; if the judge passes, also select the conservative prompt variant. This is a configuration/rollout task, not a switch.

## Plan

1. Add `loop.semantic_warmup.transport` (default `claude-code`; allowed `claude-code|http-anthropic|http-openai`), validated fail-closed on malformed values.
2. Wire the transport to the existing batch call seam; direct is explicit only.
3. Add a prompt-variant selection flag/config for the conservative prefix; default remains the current prompt until T3 judge passes, then the flag may select the variant. A failed judge keeps the current prompt.
4. Add docs/help and tests proving default transport is claude-code, direct requires explicit config, malformed config fails closed, fallback works, and prompt default is unchanged when the judge is absent/failing.
5. Do not modify task-worker/fix-worker roles, argv or tool permissions.

## Acceptance Criteria

- [ ] `node --test plugin/test/model-batch-transport-optin.test.mjs` exits 0; default transport is claude-code, direct requires explicit config, malformed config fails closed and fallback is exercised.
- [ ] Prompt-variant selection remains off by default; a failing/absent quality-judge reading cannot enable it.
- [ ] No task-worker/fix-worker change.

## DoD

- [ ] Config, help/docs and tests agree; production default transport remains claude-code.
- [ ] T3 quality judge and T4 token evidence passed before this task is promoted; T5 concurrency evidence is present.
- [ ] Rollback is one config change; no new driver kind.

## Touches

- packages/quay/src/cli/semantic-warmup.ts
- packages/quay/src/cli/help.ts
- packages/quay/src/semantic/task-semantic-service.ts
- plugin/test/model-batch-transport-optin.test.mjs
- tasks/gap-model-batch-transport-rollout.md

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只增加配置读取/文档与测试，不改变生产 import 边或执行路径，L_D/L_G 不适用也未被测量。