---
id: AC-1089
title: PEC typed semantic graph 与证据契约必须可校验且不伪造缺失关系
status: achieved
kind: criterion
goal: GOAL-931
criterion: node scripts/analysis/pec-002-graph-contract.mjs --check
expect: A versioned contract defines typed nodes, typed relations, evidence
  references and an explicit evidenceType of mechanical/model/proposed; absent
  relations and unknown/out-of-coverage states have their own values and are
  never synthesized; date precision and coverage are carried per item; contract
  fixtures fail closed on unknown kinds and on a relation lacking evidence.
origin: 用户 2026-12-28 Foundation Track 授权：类型化语义图/证据与 API
  契约（PEC-002）；缺失关系不得编造，机械事实与语义判断分离。源会话
  5be162ba-2cf3-46c6-86fa-5b27abbb13cf、7aa124f4-eed0-4a5d-b194-f955d3e062da。
activatedAt: 2026-12-28T08:15:19.807Z
statusLog:
  - at: 2026-12-28T08:15:19.808Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-28T08:28:31.909Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-28T08:15:19.807Z
timeoutMs: 180000
---
