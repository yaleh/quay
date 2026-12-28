---
id: AC-1095
title: PEC 真实多项目浏览器验收必须使用 plantuml-js、ClaudeCodeUI 与 Quay 大项目
status: achieved
kind: criterion
goal: GOAL-931
criterion: node scripts/analysis/pec-013-multiproject-acceptance.mjs --check
expect: "Acceptance runs against real project data, not only SVG existence:
  plantuml-js must reconcile 8 report tasks, 2 themes, 11 model open items and 0
  relations; ClaudeCodeUI must show original requirement → AC omission → fix
  done → user still dissatisfied with links to evidence; Quay large-project view
  must exercise project selection, timeline/theme/residual shared selection,
  time rewind, evidence jumps and a draft requiring confirmation. Screenshots
  and interaction traces are retained, and done is not treated as accepted."
origin: 用户 2026-12-28：真实验收用 plantuml-js（8 report tasks / 2 themes / 11 open
  items / 0 relations）、ClaudeCodeUI（原始需求→AC 遗漏→修复 done→用户仍不满）、Quay
  大项目；检查真实浏览器截图与交互，不只看 SVG 是否存在。
activatedAt: 2026-12-28T18:38:30.579Z
statusLog:
  - at: 2026-12-28T18:38:30.579Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-28T18:49:28.636Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-28T18:38:30.579Z
timeoutMs: 600000
---
