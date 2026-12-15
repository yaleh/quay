---
id: gap-prompt-compact-real-retry-observation
title: compact packet 的真实 retry 观测窗口：artifact 记录 realRetryDriven 后试点才能完成（拆分自
  pilot 的 AC4）
status: todo
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
**PARKED**（2026-12-15 拆分自 gap-prompt-compact-pilot；等真实 retry 事件）：行首标记是机械停放信号。本任务只承载「一次真实 retry 由 compact packet 驱动到完整验收」的观测与判定，不承载试点启用。

## Finding

`gap-prompt-compact-pilot` 的原 AC4 是**外部观测窗口**，与试点启用（AC1–AC3）不是同一件事：试点可以先落地并写出 artifact，而「一次真实 retry 由 packet 驱动到完整验收」只能等它发生。把它留在试点任务里，会让试点被一个它自己产不出的条件阻塞——旧的 Unpark 谓词（artifact 里 `realRetryDriven===true`）因此退化成循环：要完工产物才准开工。2026-12-15 拆分：试点只保留 AC1–AC3，观测与完成判定归本条。

观测对象与载体：`docs/analysis/prompt-compact-pilot.json` 的 `realRetryDriven` 字段（由试点任务 AC2 写入）。本任务的完成判据就是该字段为 `true`——在那之前保持 PARKED，⛔ 不以「试点已启用」冒充「观测到真实 retry」。

## Unpark / 完成检查

- 只读命令（可直接跑）：`node -e "const fs=require('fs');const p='docs/analysis/prompt-compact-pilot.json';if(!fs.existsSync(p))process.exit(1);const d=JSON.parse(fs.readFileSync(p,'utf8'));process.exit(d.realRetryDriven===true?0:1)" && echo observed`
- exit 0（输出 `observed`）⇒ 观测窗口已满足，可勾 AC1 并完成本任务；exit 1 ⇒ 保持 PARKED 并逐字记录缺的是「一次真实 retry」，⛔ 不伪造事件。

## AC

- [ ] AC1（外部观测）：artifact 记录 `realRetryDriven === true`，且能指到那一次 retry 的 run/task id；贴上 artifact 片段与上面那条命令的输出。（待外部）
- [ ] AC2（互链）：完成后在 `gap-prompt-compact-pilot` 记录解除 PARKED 的依据（task id 或 artifact 字段），贴出该行。

## DoD

- AC1 与 AC2 全绿；artifact 记录的是**真实 retry**（⛔ 不伪造事件、⛔ 不以试点启用冒充）；若观测窗口内未发生，保持 PARKED 并逐字写明缺的是「一次真实 retry 事件」。

## Touches

- docs/analysis/prompt-compact-pilot.json
- tasks/gap-prompt-compact-real-retry-observation.md