---
id: AC-1094
title: PEC 语义上下文注入与 residual 决策提案必须显式确认且保留执行反馈
status: draft
kind: criterion
goal: GOAL-931
criterion: node scripts/analysis/pec-011-012-agent-decision.mjs --check
expect: A coding-agent context pack carries graph node/edge/evidence references
  plus explicit unknown/coverage fields; residual-based Goal/Task proposals are
  drafts only, require an explicit human confirmation record before any
  create/activate, and record execution feedback back onto the originating
  residual; no proposal auto-creates or auto-activates a goal or task.
origin: 用户 2026-12-28 Foundation Track 授权：带语义上下文的编码 agent 会话集成、基于 residual 的
  Goal/Task 决策提案与显式确认/执行反馈（PEC-011/012）；不得未经确认自动创建或激活 Goal。
timeoutMs: 180000
---
