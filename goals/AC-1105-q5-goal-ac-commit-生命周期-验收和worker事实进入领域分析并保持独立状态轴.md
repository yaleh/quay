---
id: AC-1105
title: Q5：Goal/AC、Commit、生命周期、验收和worker事实进入领域分析并保持独立状态轴
status: achieved
kind: criterion
goal: GOAL-932
criterion: node scripts/analysis/domain-history-facts.mjs --check
expect: 复用task/goal log和worker
  reader采集具名sources，来源事实真正进入模型输入与证据；attempt身份不以重复run_id唯一化；start/worker-exit/fanin与事件/观察时间依据分开；执行终态、fan-in、Task
  done、Goal achieved不互推；输出scope与不透明会话引用，不解析Cloudpit会话内容；缺源独立coverage。
origin: 本会话用户2026-12-30批准Q5；不将task-only冒充完整Goal/Task/Commit/执行分析，不重建已有raw reader。
activatedAt: 2026-12-30T05:44:46.688Z
statusLog:
  - at: 2026-12-30T05:44:46.688Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-30T05:56:17.868Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-30T05:44:46.688Z
timeoutMs: 240000
---
