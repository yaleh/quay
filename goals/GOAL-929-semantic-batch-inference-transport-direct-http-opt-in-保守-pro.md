---
id: GOAL-929
title: "Semantic batch inference transport: direct HTTP opt-in、保守 prompt 粒度、精确
  token 与质量门"
status: achieved
kind: goal
origin: 用户 2026-12-27 在 direct/Claude Code 对照实验后确认拆分：先建 1 Goal + 5 AC + 6
  任务的方案，实际创建 AC-1082..AC-1086、GOAL-929 与 T1/T2/T4/T5/T3/T6；默认 transport 保持
  claude-code，不改 task-worker/fix-worker。
activatedAt: 2026-12-27T10:14:57.562Z
statusLog:
  - at: 2026-12-27T18:24:06.917Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: all ACs achieved + sufficiency covered"
---
## 命题

Quay 的 semantic warmup/report batch inference 目前以 Claude Code 作为每个 call 的推理 launcher；该路径不含工具调用（`--tools ""`、`--max-turns 1`、无 session/MCP），但携带约 15.5k input tokens/call 的固定 system prompt，并把一个纯推理 job 绑定到每 call 一个 Claude Code 进程。direct HTTP 在冷启动 16/32/64/128 并发下已完成 1,280-section 验证（0 failed、0 429；128 并发 23s，p95 17.7s），但质量尚未证明等价。本 Goal 把 direct transport 作为 **显式 opt-in** 的 batch 传输实现，并用版本化保守 prompt、质量 judge、精确 token 与并发证据决定是否可进入 rollout；不改变默认 transport，不改变需要工具的执行角色。

## 范围

1. **AC-1082**：direct HTTP batch transport 适配器，复用现有 batch prompt、逐项 parser/validation、单条重试；429/timeout 有命名读数；Claude Code 为默认 fallback。
2. **AC-1083**：保守抽取粒度版本化——短 user prefix、无长 system prompt、openQ 默认不追加；prompt schema/fingerprint 变化使旧缓存不可误命中。
3. **AC-1084**：Claude Code vs direct base vs direct 保守 prompt 的同集质量 judge；未通过不得 rollout。
4. **AC-1085**：warmup/report 记录 transport、input/output/cache tokens 与 priceSource；不把 Claude Code 的 fallback `total_cost_usd` 当实际成本。
5. **AC-1086**：cold 16/32/64/128 并发证据（429/failed/retried/p95/宿主），opt-in 配置默认 `claude-code`，direct 显式启用。

范围只覆盖 semantic warmup / report 的 batch inference；task-worker、fix-worker、selector、prompt 任务执行语义不在范围内。

## 非目标

不默认切换 direct transport；不改 task-worker/fix-worker 或任何工具权限；不在质量 judge 通过前改生产 prompt；不把 Claude Code 的 `total_cost_usd` 当归宿成本；不新增 driver kind；不合并 semantic-extractor 与 report-synthesizer；不绕过完整验收或降低质量门槛。

## 退出条件

AC-1082..AC-1086 全部由各自 runnable criterion 达成；AC-1084 的质量 judge 必须给出 pass，且 AC-1086 的 opt-in 配置默认仍为 `claude-code`、fallback 可执行；task-worker/fix-worker 的 role/argv/tool 许可不变。任务 done、代码合并与 Goal achieved 独立判断；质量 judge 未通过或 token/并发证据缺失时不得以代码已合并替代。

## 已采纳的 prompt 决策（2026-12-27）

采用保守方案：**只用短 user prefix，不加长 system prompt；openQ 先不追加，保持默认。** 证据：mild-prefix 在 189 section 上 claims +1.1%、entities +16.7%（literal grounding 99.0%）；长 system prompt 在差异样本上 claims +123%、entities +101%，过度拆分；openQuestions 措辞高度敏感，暂不校准。