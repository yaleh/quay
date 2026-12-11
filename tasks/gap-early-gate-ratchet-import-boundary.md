---
id: gap-early-gate-ratchet-import-boundary
title: P0 EARLY-GATE：ratchet/import 边界前移并用 AC230 形态做真实历史双向复现
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/early-gate-boundary.test.mjs
depends_on:
  - gap-exec-profile-72h-critical-path
goal_ac: AC-960
---
## Proposal

把能在测试/构建前机械判定的 ratchet 与 import-boundary 失败前移到最早共享 gate，同时保持原完整 gate 为最终权威。用 AC-230 的方法：逐字 vendor 同一个真实历史案例的 before/after 两形态，断言前移前漏过、前移后命中，避免合成回声。

统一对照：窗口使用 UTC 且逐字记录起止；主指标只计通过完整验收并落到目标分支的任务，单位 accepted landed tasks/h。按 changed-lines（0–50 / 51–200 / >200）、Touches 数（1–3 / 4–8 / >8）和测试层级匹配复杂度。任何行为变更必须相对同复杂度基线使 tasks/h 点估计至少 +10%，bootstrap 95% CI 下界 >0；首次落地率下降不得超过 2 个百分点，worker rounds/task 的 P50/P95 不得增加 >5%，回归和人工干预每 landed task 均不得增加 >1 个百分点。未达到则结论必须为 maintain 且不得切换生产默认。

<!-- dedup-ref -->AC-230 已 achieved，测的是 criterion fidelity；本任务不改它，而复用其真实历史双向负控方法来验证 gate 时序。现有 import-graph-check 仍是判据真身，不复制第二套 import 数学。

粒度决定：runner 时序与 import 判据共同构成一个早失败机制，拆开会失去 before/after 端到端时延验收；无 open Touches peer。

## Plan

1. 从近 72h red rounds 找出 ratchet/import failure 在昂贵步骤之后才出现的真实案例，冻结 before/after 输入。
2. 让 early shared gate 调用现有 checker API，记录 begin/end/verdict；完整 static gate 仍复跑同一判据。
3. 比较失败检出 wall time、无关 LLM/tool/shell/test 工作避免量，并跑双向历史负控。

## Artifacts and controls

- plugin/test/fixtures/early-gate/real-pre.json 与 real-post.json：同一真实案例双向 fixture。
- docs/analysis/early-gate-replay.json：失败时延、避免成本、判决等价与输入指纹。

## AC

- [x] `node --test plugin/test/early-gate-boundary.test.mjs` exit 0；同一真实案例 pre 必须 late-detected、post 必须 early-detected，且最终 verdict 相同。
- [x] fixture 不运行 `git show`、不锚短生命周期 SHA；文件内记录来源 commit 内容 sha256 与逐字 payload。
- [x] import 判定只调用 `plugin/scripts/import-graph-check.ts` 的现有实现；mutation 令该调用失效时历史负控必须红。
- [x] 真实 replay 的 failure-detection P50/P95 至少下降 50%，且避免的 LLM/tool/shell/test 工作逐类给出；无足够样本则 maintain。
- [x] 全绿输入上 early+final 与旧 final 的 verdict 100% 等价，新增 wall time P95 ≤2s；否则不前移。

## DoD

一个真实历史 red 被新路径在昂贵阶段前实际拦截，且同一输入最终判决不变；完整验收未被删除或降级。

## Evidence

- 真实案例：AC-913 provider→Core gate 的 import（`packages/quay-native/src/mcp-server.ts`），2026-09-23T14:16:37Z 引入、2026-10-21T08:37:06Z 移除，实测驻留 2398829s（27.8 天）。两份 fixture 携带同一 payload（sha256 相同），只有 plan 不同：`pre`=只在 final static stage 判（late），`post`=run_early_gate 先判（early），两者 final verdict 同为 RED、同两条 named edge。
- 验收实跑：`node --test plugin/test/early-gate-boundary.test.mjs` → exit 0，13/13 pass。
- 活体拦截：在任务 worktree 里真实加一条 provider→gate import 并 `git add` 后跑 `bash scripts/test.sh --for-task … --allow-thin` → **exit 1**，第 6–18 行即 `EARLY_GATE_BEGIN` / `import-graph-check: FAIL — provider package imports Core's gate layer (1 edge(s))` / `EARLY_GATE_END … verdict=fail` / `EARLY_GATE_FAILED`，**没有任何 `ℹ tests` 行**（测试阶段从未开始）；删除探针后重跑 exit 0（48/48）。
- P50/P95（`docs/analysis/early-gate-replay.json`，读数来自 `.quay/fan-in-step-trace.jsonl` 的 4 个真实 round 与 `.quay/checker-cost.jsonl` 的 7 次活体 `early-import-graph-check` 行）：pre P50=120118ms / P95=121699ms；post P50=736ms / P95=815ms；降幅 99.39% / 99.33%。避免工作量逐类：shell 6 次/round、test 11794 次、LLM 0、tool 0（均带 measured/source）。因 n 低于任务体要求的样本下限，结论按 AC 原文记 **maintain**，不切换生产默认。
- 完整验收未降级：`run_static_checks` 的 import-graph-check 注册行逐字未改（仍 70 条、checker-count-drift 3/3 evaluated），suite 仍跑 `import-graph-check.test.mjs`；早判只前移时刻、不替换完整门。

## Dark axis (ADR-007)

- L_G import-graph-check（本 worktree 实测）: valueSccs=0, typeSccs=0, reverseEdges=0, kernelViolations=0, gateLayerViolations=0
- L_D 该轴仍暗,理由:本任务不改模块依赖结构（只动 runner 时序 + 注册面一行注释 + 测试/fixture），L_D 的依赖结构读数本刀无变化，未单独取 archguard 读数

## Touches

- plugin/scripts/runner-static-gate.ts
- plugin/scripts/import-graph-check.ts
- scripts/test.sh
- plugin/test/import-graph-check.test.mjs
- plugin/test/early-gate-boundary.test.mjs (new)
- plugin/test/fixtures/early-gate/real-pre.json (new)
- plugin/test/fixtures/early-gate/real-post.json (new)
- docs/analysis/early-gate-replay.json (new)
- tasks/gap-early-gate-ratchet-import-boundary.md
