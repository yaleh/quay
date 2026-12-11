---
id: gap-exec-profile-72h-critical-path
title: P0 EXEC-PROFILE：近 72h 三项目原始日志分阶段 P50/P95、landed tasks/h、retry/slot 与
  LLM/tool/shell 关键路径基线
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/execution-throughput-profile.test.mjs
goal_ac: AC-957
---
## Proposal

从 quay、claudecodeui、meta-cc 三个真实项目的 Provider/task 状态、driver JSONL 与 git 落地记录构建同一口径的 72h 执行画像。只读原始载体，不把 transcript/session 叙述当权威状态；缺载体必须显示 not-evaluated 和原因，不能补零。

统一对照：窗口使用 UTC 且逐字记录起止；主指标只计通过完整验收并落到目标分支的任务，单位 accepted landed tasks/h。按 changed-lines（0–50 / 51–200 / >200）、Touches 数（1–3 / 4–8 / >8）和测试层级匹配复杂度。任何行为变更必须相对同复杂度基线使 tasks/h 点估计至少 +10%，bootstrap 95% CI 下界 >0；首次落地率下降不得超过 2 个百分点，worker rounds/task 的 P50/P95 不得增加 >5%，回归和人工干预每 landed task 均不得增加 >1 个百分点。未达到则结论必须为 maintain 且不得切换生产默认。

<!-- dedup-ref -->按机制检索旧 AC69 与 docs/analysis/suite-got-5x-faster-and-throughput-did-not-follow.md：它们分别量 suite 槽差与 2026-08/09 的历史吞吐，不覆盖本任务的三项目近 72h 分阶段画像；无 open task 拥有同一机制。

粒度决定：无 open Touches peer；这是所有实验共享的一份基线，不与任何优化实现合并。

## Plan

1. 冻结三项目各自最近完整 72h 的原始输入清单、sha256、行数和缺口；保留项目、时区、branch 与 provider 身份。
2. 按 queue / selector / worker-LLM / tool / shell / scoped-test / fan-in / land 阶段计算 P50/P95，并计算 accepted landed tasks/h、retry 分布、slot 利用率与关键路径贡献。
3. 输出复杂度匹配表与可重放命令；同一输入重跑必须逐字段一致（generatedAt 除外）。

## Artifacts and controls

- docs/analysis/execution-throughput-profile-72h.json：机器可读基线、输入指纹和 not-evaluated 面。
- docs/analysis/execution-throughput-profile-72h.md：阶段分解、复杂度分层与关键路径判读。
- 对照为项目内同复杂度 bucket 与跨项目分层，不用总平均掩盖 workload mix。

## Result

窗口 = 2026-12-07T23:00:00Z → 2026-12-10T23:00:00Z（UTC，72h）。完整读数、每阶段 n/分母与输入指纹见 docs/analysis/execution-throughput-profile-72h.json。

- quay：36 accepted landed = 0.500 tasks/h；最大 P95 关键路径 = queue，component P95=8828.970s，share=0.460（worker=3139.078s，fan-in=7217.158s；逐任务路径总 P95=18763.621s，n=30）。
- claudecodeui：92 accepted landed = 1.278 tasks/h；最大 P95 关键路径 = queue，component P95=6585.335s，share=0.554（worker=2543.406s，fan-in=2766.963s）。
- meta-cc：5 accepted landed = 0.069 tasks/h；最大 P95 关键路径 = worker-llm，component P95=1169.797s，share=0.763（queue=222.020s，fan-in=140.959s）。
- not-evaluated 面（不补零）：selector 三项目均无载体；scoped-test 在 claudecodeui/meta-cc 全部是 skip/cache（0 executed，131/6 条记录已逐条记账）；quay 有 12 条 worker-outcome 记录无法把 worker 会话从 fan-in 中分离（fanin_ended_at 缺写），已排除并计数。
- artifact replay：canonical JSON sha256 = 0076e67afaae9b576cc2247c54bba90be902f140535d17e82ede9aa8d71a28f9；同一 frozen snapshot 连续重放两次相同（除 generatedAt）。

## AC

- [x] `node --test plugin/test/execution-throughput-profile.test.mjs` exit 0；夹具覆盖完整、缺失、损坏三种载体，缺失/损坏不得读成 0。
- [x] 真实运行记录三个项目各 72h UTC 窗口；每项目 raw source ≥2 类且写出 path、sha256、lineCount，任一项目不可读时 artifact 明示 not-evaluated。
- [x] artifact 对每项目给出 ≥8 个阶段的 P50/P95、accepted landed tasks/h、retry/task P50/P95、slot busy/idle 比例；样本数 n 与分母逐项存在。
- [x] 复杂度控制至少包含 changed-lines、Touches 数、test tier 三轴；每个可比较 bucket n≥5，否则标 insufficient-sample，不跨 bucket 外推。
- [x] 同一 frozen input 连续重放 2 次，除 generatedAt 外 canonical JSON sha256 相同。

## Dark axis (ADR-007)

- L_G archguard: cycles=0
  provenance: main-checkout scope quay (b4f87b21), snapshot generated 2026-12-10, older than HEAD.
  本分支只新增一个只读叶子脚本与其单测：import 既有 dist-stats / rework-predictors /
  touches-parser / gate-script-base，无任何既有模块反向 import 它，因此不新增依赖边、不改变环数读数。

## DoD

三项目真实载体被工具实际读取并产生可复跑基线；不是只提交解析器/fixture。基线明确指出每项目最大的 P95 关键路径及其占总延迟比例，后续任务只以该 artifact 的输入指纹作为对照。

## Touches

- plugin/scripts/execution-throughput-profile.ts (new)
- plugin/test/execution-throughput-profile.test.mjs (new)
- docs/analysis/execution-throughput-profile-72h.json (new)
- docs/analysis/execution-throughput-profile-72h.md (new)
- plugin/scripts/capability-catalog-declarations.json
- docs/proposals/quay-product-outline.md
- tasks/gap-exec-profile-72h-critical-path.md
