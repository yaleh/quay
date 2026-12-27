---
id: gap-model-batch-direct-transport
title: Direct HTTP transport for semantic warmup/report batch inference (opt-in,
  Claude Code stays default)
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
goal_ac: AC-1082
---
## Proposal

semantic warmup/report batch inference is pure inference: `--tools ""`, `--max-turns 1`, no session/MCP. The current path launches one Claude Code process per call and carries a large fixed system prompt. Direct HTTP measured 16/32/64/128 concurrency on cold 1,280-section slices with 0 failed and 0 429, but production must remain on Claude Code by default. This task adds a direct HTTP transport behind an explicit seam while reusing the existing batch prompt, per-item parser/validation and single-item retry.

## Plan

1. Add a transport seam/interface for the warmup model call; default transport is `claude-code`.
2. Implement `http-anthropic` direct transport using the configured Anthropic base URL/auth, with 429/timeout named readings, exact usage capture and the same `buildBatchExtractionPrompt` / `parseBatchExtractionAnswer` / `validateExtractionPayload` / single-retry path.
3. Keep Claude Code as the fallback and the production default; no task-worker or fix-worker role/tool-permission change.
4. Add `plugin/test/model-batch-direct-transport.test.mjs` with replay/no-real-model tests for shared parser, 429, timeout, retry and default-preserved behavior.

## Acceptance Criteria

- [ ] `node --test plugin/test/model-batch-direct-transport.test.mjs` exits 0; tests prove both transports use the same batch prompt/parser/validation/single retry and that the default transport remains `claude-code`.
- [ ] Direct HTTP 429 and timeout are recorded as named readings, not silently retried forever; a failed call leaves an explicit failure.
- [ ] Exact input/output/cache token usage and `transport` are available from the call result; no real model is invoked by the test.

## DoD

- [ ] Direct transport is opt-in only; Claude Code fallback remains executable.
- [ ] No task-worker/fix-worker argv/role/tool permission changes.
- [ ] Evidence records the test command, a replay seam, and a real smoke call (not in the automated test).

## Touches

- packages/quay/src/cli/semantic-warmup.ts
- packages/quay/src/cli/help.ts
- packages/quay/src/core/profile-roles.ts
- plugin/scripts/task-semantic-routine.ts
- plugin/test/model-batch-direct-transport.test.mjs
- tasks/gap-model-batch-direct-transport.md

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只增加 batch inference 的传输 seam 与测试，不改变包依赖方向或生产任务执行路径，L_D/L_G 不适用也未被测量。