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

## Evidence（本轮读数，replay-only，零真实模型调用）

- `node --test plugin/test/model-batch-token-provenance.test.mjs` → tests 5 / pass 5 / fail 0（A1–A5）。
- AC1：`warmupStatus().document` 与 `run.json` 均带 `tokens{inputTokens,outputTokens,cacheReadInputTokens,cacheCreationInputTokens}` + `transports` + `priceSource`/`priceUnit`/`tokensReason`；`batch` journal 行带 `transport`+四读数。
- AC2：静默 carrier（launcher 无 `usage` 事件）⇒ 四字段 `null` 且 `tokensReason="no call reported a token usage object"`（⛔ 非 0）；只报部分组件 ⇒ 逐字段命名（`cacheCreationInputTokens: no call reported it (⛔ null, not 0)`）；只被部分调用报告 ⇒ `reported by N of M call(s) — the sum is a LOWER BOUND`。`total_cost_usd` 标为 `claude-code-total-cost-usd`，`priceReason` 含 `CLIENT-side fallback estimate` + `not the served provider's price`；direct 侧 `priceSource="unreported"`、`costUsd=null`、`priceUnit=null`。
- AC3：同一 fixture 下 claude-code 侧 `11/22/33/44`、direct 侧 `16564/2530/1536/null`，`notDeepEqual` + `transport` 不同 ⇒ 两 carrier 读数互不等同。
- DoD1 实跑（本 worktree，probe run 后已清理）：`quay semantic warmup status <runId> --root <worktree>` 打印 `tokens in=11 out=22 cache_read=33 cache_write=44` 与 `transport claude-code · price 0.0003 usd (claude-code-total-cost-usd) — …CLIENT-side fallback estimate, ⛔ not the served provider's price`。
- 负控制：把 journal 的 `tokens:` 写成常量 `null` 后重跑 → A1/A2/A3 变红（A4/A5 为独立臂，不受影响）⇒ 断言可失败，非空转回声。
- 门：`scripts/test.sh --for-task gap-model-batch-token-provenance --allow-thin` exit 0；`anti-drift-touches-check` 5 actual / 6 declared；`registry-bare-filename-scan --check` PASS。
- DoD2：改动文件仅 5 个（本任务 Touches 内），无 task-worker / fix-worker 变更；测试全程注入 `spawnFn`/`fetchFn` 回放。
