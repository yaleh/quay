---
id: AC-1106
title: Q6：跨运行身份及旧THSR兼容无损，PEC仅为可选派生且歧义不强合并
status: draft
kind: criterion
goal: GOAL-932
criterion: node scripts/analysis/domain-history-identity.mjs --check
expect: workspace+analysis/run+local身份和edge端点重映射；相同锚点不自动同语义；unresolved/谱系可追溯；旧THSR原producer/run/hash不变，原kind/方向/证据和openItems不丢；修正belongs_to证据类型漂移并由真实adapter输出回归；PEC缺席/失败不阻塞权威完整领域报告发布。
origin: 本会话用户2026-12-30批准Q6及不可变完整分析权威、PEC可选。历史完成PEC任务不重开、不改旧定义凑通过。
timeoutMs: 240000
---
