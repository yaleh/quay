---
id: gap-meta-call-worker-12-ac-255
title: Worker 执行器已停约 12 小时：恢复派发，还是书面裁定保持停止并改判 AC-255？
status: ready
labels:
  - meta-human-call
  - meta-driver
parent: null
children: []
extra: {}
---
## Unpark
- **unpark 检查（只读、可直接跑）**：`grep -q '^## 人的裁定' tasks/gap-meta-call-worker-12-ac-255.md && echo ruled` —— 输出 `ruled` 即表示裁定已写进本任务体的 `## 人的裁定` 段；届时删掉上面的 PARKED 行并按 ## AC 处置。

## Finding
The worker kind was explicitly drained and stopped at 2026-12-04T19:04Z for a diagnostic (a human instruction from a session that no longer exists) and has never been resumed, so production dispatch has been off for ~12h and the ready pool — including GOAL-914's AC-948 work — starves. Should the operator/manager resume it now (restoring the six-fresh-heartbeat production state AC-255 measures), or is the stop intended to continue, in which case AC-255's standing criterion must be re-scoped/re-marked so a deliberate operator stop is not re-reported red every round?

**要人裁决的是什么**：Worker 执行器已停约 12 小时：恢复派发，还是书面裁定保持停止并改判 AC-255？
**选项与代价**：(A) Resume now: `quay driver resume --kind worker` then `quay driver start --kind worker`; AC-255 returns to fresh heartbeats and ready work resumes. Cost: re-arms the full suite/dispatch load the diagnostic was investigating, and nothing in the system records that the diagnostic ended — though the stop can be re-applied cheaply, the ~12h gap is not recoverable. (B) Rule keep-stopped in writing and re-scope AC-255 (`superseded` with a reason, or `long-term`), so the standing criterion stops reporting a permanent red. Cost: the execution layer stays off and every ready task's dependency chain keeps starving; the ruling must be explicit or the next round re-asks. (C) Add an expiry/owner to explicit stops in the driver control plane. Cost: code change plus a new semantic that must not auto-resume against AC5's deliberate-stop invariant.
**为什么机器不能自决**：drivers.worker: running=false, supervisorAlive=false, driverAlive=false, carrierLastTs=2026-12-04T19:04:48.399Z, staleSecs=43684, while promotion (staleSecs 20), outer (27), quality (1), meta (154) and goal (323) are all running. The halt is on disk in .quay/worker-control.json (`halted:true`, `halted_by:quay-driver-drain`, `halted_at:2026-12-04T19:04:02.138Z`) and documented by the ready task gap-ac255-worker-kind-explicit-stop-never-resumed, whose Plan defers to a human when 'the diagnostic is over' cannot be established. Two written positions now conflict: the standing AC-255 criterion requires a fresh round heartbeat from every kind, while AC5 of gap-ac255-anchor-kind-set-silent-loss requires an explicitly stopped kind to stay stopped and never be auto-reconciled — so a machine cannot take (A) or (B) without overriding one of them, and (C) changes mechanism semantics.
**若机器自行选错，什么难以撤销**：(A) reverses a standing human stop instruction on the project's only executor — a machine must not silently undo an operator's explicit stop, and if that stop was shielding an in-progress diagnostic the fault it was isolating returns. (B) keeps production dispatch off, so every ready task keeps starving, and the ruling (or lack of one) becomes what later rounds read as intent. Either outcome is written into the control state and the goal record and is thereafter treated as authoritative.
**实测依据**：`drivers.worker.running` = false（meta-driver 机械采集于 2026-12-05T07:11:22Z）

**互相矛盾的既有立场（逐字引用，已机械核对确实存在于对应文件）**：
- `goals/AC-255-进程收敛且能力不丢-driver-pid-文件-2-且六个-kind-的-round-心跳都新鲜-spec-阶段-c-6.md`：「AC-255: converged but these kinds have no fresh round heartbeat within 60min」
- `tasks/gap-ac255-anchor-kind-set-silent-loss.md`：「`quay driver stop --kind X` 后 X **保持停止**，读数明确显示「显式停过」且**不**被 reconcile 自动拉起」

## AC（draft）
- [x] 人在上述选项中作出选择，并把选择写进本任务体的 `## 人的裁定` 段（若以 DIR 记录该裁定，同时在该段写一行指向该 DIR）—— 上面 unpark 检查读的就是这一段
- [x] 依该选择产生的后续工作已立案或已落地（⛔ 不以「已回答」本身充当完成）

## DoD（draft）
- [x] 裁定已记录在可被后续读到的正本里，⛔ 不只存在于本任务的对话中
- [x] 上面两条互相矛盾的立场中，落败的一方已被就地更正或标注，⛔ 不留着继续制造同一次冲突

## Touches
- `goals/AC-255-进程收敛且能力不丢-driver-pid-文件-2-且六个-kind-的-round-心跳都新鲜-spec-阶段-c-6.md`
- `plugin/scripts/driver-runtime.ts`
- `tasks/gap-meta-call-worker-12-ac-255.md`

## 人的裁定

**2026-12-12 — 人（本会话）裁定：条件已消失，按「不需要」关闭。**

- 实测（本会话只读）：`quay driver status --kind worker --json` → `running=1 alive=1 halted=false`；worker round 在推进。⇒ 12h 停摆已结束，本任务所问的「恢复还是保持停止」不再成立。
- 后续工作（AC2）：无需恢复动作（已恢复）；AC-255 的心跳面由在跑的 kind 提供。
- 落败立场（DoD 2）：「worker 已停约 12 小时、派发关闭」这一前提已被上述读数推翻。

## Dark Axis

该轴仍暗,理由:本任务只记录人的裁定并勾选既有判据，不改变任何生产代码、依赖边或并发行为，无 L_D / L_G 读数可采。