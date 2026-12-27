---
id: GOAL-918
title: Quay Execution Throughput Optimization：以完整验收后 landed tasks/h 为主指标的分阶段实证优化
status: active
kind: goal
origin: 用户 2026-12-11 明确授权创建并激活 Quay Execution Throughput Optimization goal：近
  72h 基线优先，独立实验并行，变更依赖实证；主指标为通过完整验收后落地的 tasks/h，匹配复杂度，且首次落地率、返工、回归和人工干预不恶化。
activatedAt: 2026-12-10T23:43:45.022Z
---
## 命题

在不降低完整验收、不恶化首次落地率/返工/回归/人工干预的前提下，提高通过验收后实际落到目标分支的任务吞吐（accepted landed tasks/h）。先用 quay、claudecodeui、meta-cc 近 72h 原始载体建立分阶段基线，再让独立实验并行；任何生产行为变化都必须由匹配复杂度的 A/B 实证支持。

## 范围

P0：EXEC-PROFILE、DISPATCH-GAP、SELECTOR-FASTPATH、EARLY-GATE。P1：PROMPT-COMPACT、EVENT-DISPATCH、SHELL-BENCH、SUITE-PARALLEL、FLEET-CONCURRENCY。P2：META-INCREMENTAL。task store / Provider ABI 是任务状态权威；transcript 只作诊断。现有 promotion/worker/goal driver 继续运行，本 goal 不暂停其它 goal。

## 非目标

不以测试变快代替 landed tasks/h；不删完整 suite、不放宽 ratchet/import/Touche/gate；不全局替换 shell；不凭 CPU 数拍并发字面量；不把缺失载体补零；不自动恢复需要人裁定的旧 needs-human 任务。

## 统一指标与退出条件

主指标只计完整验收后 landed task/h，并按 changed-lines、Touches 数和 test tier 匹配复杂度。行为变更须点估计至少 +10%、bootstrap 95% CI 下界 >0；首次落地率下降不超过 2 个百分点，worker rounds/task P50/P95 不增加超过 5%，回归和人工干预每 landed task 均不增加超过 1 个百分点。AC-957..AC-966 全部由各自 runnable criterion 达成；没有证据支持的实验以 maintain 结束，不通过降低验收换绿。

## 分面调查（2026-12-20 用户裁定）

用户明确决策：不整体回退 GOAL-918；不 retire、不 re-scope、不改阈值；保持 active。先对既有证据做分面调查，调查完成后形成具体调整建议；建议须经用户后续授权才实施，不切换生产配置、不整体回退、不停其他 goals/drivers。调查任务 T1–T9（`gap-opt-exposure-audit`、`gap-fanin-longitudinal`、`gap-ready-supply-profile`、`gap-suite-resource-profile`、`gap-early-gate-net-benefit`、`gap-meta-cost-decomposition`、`gap-resource-gate-impact`、`gap-prompt-selector-realworld`、`gap-opt-synthesis-recommendations`）只做分析，不改平台生产行为；最终汇总报告由 AC-1022 读取。既有主指标与 AC-968/973/974/975 的状态和读数一律不变；负结果不得改写为成功。GOAL-922（draft）记录本裁定与仍需分面调查的事实。

## live 臂裁定（2026-12-27 用户裁定）

用户接受：九份分面 artifact 即其生成时刻（2026-12-20/21）的快照；对当前 `.quay` 载体重跑的 live 臂（fan-in / ready-supply / suite-resource / resource-gate 等）一律按 `not-evaluated` 解释，不因载体继续增长、轮转或项目缺少当前窗口而把调查判成失败，也不据此改写快照读数或总体负结果。`node scripts/analysis/goal918-synthesis.mjs --check` 仍是结构、指针与负结果保留的判据；各分面 §4 的 live 重读命令不再作为通过条件。

已知 T2 的 exposure-manifest digest 在 T1 manifest 2026-12-21 更新后过期，记录为快照一致性问题；冻结的 T2 读数与结论不变。当前脚本仍会把 live 差异打印为 FAIL；本裁定是读数口径，若要让命令本身输出 `not-evaluated`，需另立小修任务并经用户批准。