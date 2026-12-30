---
id: AC-1106
title: Q6：跨运行身份及旧THSR兼容无损，PEC仅为可选派生且歧义不强合并
status: achieved
kind: criterion
goal: GOAL-932
criterion: node scripts/analysis/domain-history-identity.mjs --check
expect: workspace+analysis/run+local领域对象身份和关系端点明确；相同锚点不自动认作同语义，unresolved/谱系可追溯；旧THSR原producer/run/hash不变，原关系kind/方向/多证据、发展和openItems保留于完整领域对象；完全没有semantic-graph目录或图适配器不可用时，领域报告身份解析/旧报告读取/发布查询仍通过正负臂；PEC图适配和其证据类型漂移修复是独立可选后续，不是本AC或Q7/Q8/Q9的前置。
origin: 本会话用户2026-12-30批准Q6及不可变完整分析权威、PEC可选。历史完成PEC任务不重开、不改旧定义凑通过。
activatedAt: 2026-12-30T09:00:17.656Z
statusLog:
  - at: 2026-12-30T09:00:17.656Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-30T09:11:20.160Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-30T09:00:17.656Z
timeoutMs: 240000
---
