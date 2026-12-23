---
id: gap-goal923-transport-provenance-enforceable-ac
title: GOAL-923 的 report/round 载体必须带 provenance 与 transport，并让错 role
  fail-closed（替代已 supersede 的 AC-1022 提案）
status: ready
labels:
  - gap
  - delivery
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-923
  actorKind: mcp
goal_ac: AC-1045
---
**type:** proposal

## Proposal

GOAL-923 的退出条件②（transport）与⑥（自动化测试不调用真实模型 / 错 role）仍无在域 AC 覆盖。今天复读：8 条在域 AC（AC-1013..AC-1019、AC-1024，均 achieved）中 `真实模型` / `错 role` / `servedModel` 命中 0，`transport` 只在 AC-1019（warmup）；生产 role 已修为 `report-synthesizer` / `semantic-extractor`（run `rep-20261221T150526Z-9937f0`），但 `run.json` 无顶层 `provenance` 块、`ModelCallRecord` 无 `transport`。本任务把这条缺口落成一条可判 AC 并实现单一写入点。旧提案 `gap-goal923-exit-conditions-2-6-transport-and-containment-uncovered` 已 supersede：其候选 id AC-1022 已被 GOAL-918 占用，且在域 AC 数与 role 常量已过期；其 §四 criterion 仍可作底稿。

## AC

- [ ] AC1｜**新 AC 已在 goal store 且可执行**：id = AC-1045（写入前复核仍空闲；若已被占用，停在 needs-human 并报告，不得静默改号），criterion 以旧提案 §四 为底稿、把 role 期望改为 `report-synthesizer` / `semantic-extractor`；`quay goal show AC-1045 --json` 读回 criterion 并在当前树执行 ⇒ exit 0；`expect` 逐字覆盖 transport / 真实模型 / 错 role。
- [ ] AC2｜**provenance 单一写入点**：round manifest 与 report run manifest 顶层都有 `provenance{job,role,declaredModel,transport}`；四字段齐全，`transport ∈ {claude-code,injected,replay,unknown}`，`unknown` 带具名 reason；贴两份真实载体的字段原文与写入点 `file:line`。
- [ ] AC3｜**负臂可打红**：把 role 改成 `task-worker`（或 job/role 错配）⇒ criterion exit 1，stderr 含具名 `错 role` 读数；注入 seam 下真实 launcher 调用数 = 0，故意 spawn 的负控制 = 1。
- [ ] AC4｜**生产读数**：一次真实 Claude Code report run 的 `run.json` 出现 `transport:"claude-code"` 且 `phase=succeeded`；贴 runId 与字段原文。⛔ 不以 deterministic 报告凑绿。
- [ ] AC5｜**未越界**：未改 GOAL-923 退出条件文本、未改其它 AC 的 criterion/expect/status；`git diff --name-only develop...HEAD` 只含本任务 `## Touches` 列出的路径。

## DoD

真实落地 = goal store 里存在 AC-1045，且生产 JSON 载体真的带 `provenance{job,role,declaredModel,transport}`、错 role 可被打红、一次真实调用的 `transport=claude-code` 可复核。文件存在 / 测试绿 / 任务体里写了一段建议都不算。

## Touches

- tasks/gap-goal923-transport-provenance-enforceable-ac.md
- goals/AC-1045-goal-923-的-run-载体必须如实记录-provenance-transport-使真实-claude-code.md (new)
- packages/quay/src/report/report-run-store.ts
- packages/quay/src/report/report-model-call.ts
- plugin/scripts/task-semantic-manifest.ts
- plugin/scripts/task-semantic-routine.ts
- plugin/scripts/report-model-host.ts
- packages/quay/src/core/profile-roles.ts
- packages/quay/src/report/report-service.ts
- plugin/test/semantic-report-plane-containment.test.mjs (new)

## Blocker

**2026-12-23T01:17:56.458Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/5，剩余未勾 5）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
