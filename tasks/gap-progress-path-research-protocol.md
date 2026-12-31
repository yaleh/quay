---
id: gap-progress-path-research-protocol
title: R0 协议与判据入口：推进路径研究可冻结、可 red-first 且零模型预检
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on: []
goal_ac: AC-1117
---
## Proposal
建立可冻结的推进路径研究协议与唯一 red-first 判据入口，固定预算、授权、事件单位、泄漏控制、负向对照和 claim 清单。所有 claim 均从真实证据载体读取；缺失时明确报告 red 或 not-evaluated，不允许 fixture 或自报状态自我满足。协议限定为离线研究，不发起模型调用、不创建 Goal S、不接触生产权限。

## Plan
新增 `experiments/progress-path-repair/protocol.json` 声明政策、预算上限、授权边界、事件/案例单位、时间截断、开发与封存留出集、参考隔离、负向控制及每个 claim 的证据依赖。新增 `check.mjs` 支持 corpus、replay、counterfactual、evaluation、conclusion 五个 claim；逐项检查实际载体与来源绑定，缺失字段输出具名 RED 或 NOT-EVALUATED 并返回非零。测试只验证 checker 的可达红绿形态和不可自满足性。

## AC
- [x] `node experiments/progress-path-repair/check.mjs --claim corpus` 在语料真实证据未交付时以非零退出，并点名缺少的证据或返回 NOT-EVALUATED；测试不得通过 fixture 代替生产载体。
- [x] `node experiments/progress-path-repair/check.mjs --claim replay` 在回放记录缺失时以非零退出，且输出能区分 RED 与 NOT-EVALUATED。
- [x] `node experiments/progress-path-repair/check.mjs --claim counterfactual` 在反事实配对记录缺失时以非零退出，且不调用模型或生产 driver。
- [x] `node experiments/progress-path-repair/check.mjs --claim evaluation` 在独立评价载体缺失时以非零退出，并指出缺失的评价证据。
- [x] `node experiments/progress-path-repair/check.mjs --claim conclusion` 在真实前置实验结果缺失时以非零退出；只读已有研究证据，不允许测试夹具令该 claim 通过。
- [x] `node --test plugin/test/progress-path-repair.test.mjs` 通过协议解析、五种缺失证据红/未评估输出、fixture 自满足负控和零模型调用边界断言。

## DoD
协议和判据入口已写入声明的研究目录并由真实载体驱动；每种 claim 的缺失、损坏和未评估状态均可区分，负向控制确实使 checker 返回非零。最终验收只依赖已交付的实际证据及可复核命令，不把计划、fixture 结果或待外部授权描述成完成。

- 该轴仍暗,理由: 本任务只新增 experiments/progress-path-repair 的协议与 judge 入口（无 packages/ 改动、无新增跨包导入边），L_D/L_G 图不因本改动移动，archguard 读数本轮未取，故不冒充读数。

## Touches
- experiments/progress-path-repair/protocol.json (new)
- experiments/progress-path-repair/check.mjs (new)
- plugin/test/progress-path-repair.test.mjs (new)
- .quay/suite-bucket-reattribution.jsonl
- tasks/gap-progress-path-research-protocol.md