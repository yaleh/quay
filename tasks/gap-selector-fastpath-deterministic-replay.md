---
id: gap-selector-fastpath-deterministic-replay
title: P0 SELECTOR-FASTPATH：单候选/确定性 override 快路、正确 repo root 与 replay
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/driver-runtime-s12.test.mjs
depends_on:
  - gap-exec-profile-72h-critical-path
goal_ac: AC-959
---
## Proposal

在不改变多候选语义选择的前提下，为单候选和确定性 override 建立零 LLM 快路；selector 的读写根必须是 provider 解析出的真实 repo root，并用 72h 候选集做 before/after replay。

统一对照：窗口使用 UTC 且逐字记录起止；主指标只计通过完整验收并落到目标分支的任务，单位 accepted landed tasks/h。按 changed-lines（0–50 / 51–200 / >200）、Touches 数（1–3 / 4–8 / >8）和测试层级匹配复杂度。任何行为变更必须相对同复杂度基线使 tasks/h 点估计至少 +10%，bootstrap 95% CI 下界 >0；首次落地率下降不得超过 2 个百分点，worker rounds/task 的 P50/P95 不得增加 >5%，回归和人工干预每 landed task 均不得增加 >1 个百分点。未达到则结论必须为 maintain 且不得切换生产默认。

<!-- dedup-ref -->历史 gap-ac129-driver-resident-autonomous-selection 已完成 resident selector 基础能力；本任务只处理可机械决定的 fast path、root 身份和 replay，无相同 open task。两个 meta-call task 虽声明 driver-runtime.ts，但它们是人工裁定载体，不是实现 peer。

粒度决定：保持独立，因为它有自己的确定性判据与 LLM-call 负控；与 EVENT-DISPATCH 共享中心文件时由 Touches 调度串行。

## Plan

1. 定义 fast-path eligibility：过滤后恰一候选，或 override 在候选集中唯一且全部结构判据通过。
2. 从 provider/root 解析面传递 canonical root，禁止 selector 在 nested cwd 上回退到 process.cwd。
3. 对 frozen 72h 候选/override 序列 replay，比较选中任务、LLM 调用数、延迟与后续落地结果。

## Artifacts and controls

- docs/analysis/selector-fastpath-replay.json：输入指纹、逐决策 before/after、节省调用与错选数。
- 负控：多候选无确定性 override 必须继续走原 selector；错误 root 注入必须失败关闭。

## AC

- [ ] `node --test plugin/test/driver-runtime-s12.test.mjs` exit 0，并含 single-candidate、deterministic-override、ambiguous、wrong-root 四臂。
- [ ] frozen 72h replay 对所有 fast-path eligible 决策 selectedTask 与旧 selector 成功结果一致率 100%；不一致任一例则不启用。
- [ ] eligible 决策的 selector LLM calls 降为 0；非 eligible 的调用路径、超时和 fail-closed 语义逐字保持。
- [ ] root 断言同时覆盖主检出、nested cwd、task worktree；三者均解析到任务 provider 所属根，错误根 fixture exit 非 0。
- [ ] 若行为变更启用，匹配复杂度 tasks/h 达统一 +10%/95% CI 门槛且四项 guardrail 不恶化；否则落 maintain artifact。

## DoD

快路在真实 frozen decision stream 上实际选择任务并生成 dispatch 等价读数；不是只新增分支单测。生产默认只在 replay 与统一吞吐门槛都通过时切换。

## Touches

- plugin/scripts/driver-runtime.ts
- plugin/test/driver-runtime-s12.test.mjs
- docs/analysis/selector-fastpath-replay.json (new)
- tasks/gap-selector-fastpath-deterministic-replay.md
