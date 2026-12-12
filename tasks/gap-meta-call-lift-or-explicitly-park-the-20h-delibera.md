---
id: gap-meta-call-lift-or-explicitly-park-the-20h-delibera
title: Lift — or explicitly park — the 20h deliberate worker-driver halt that is
  silently freezing every goal
status: ready
labels:
  - meta-human-call
  - meta-driver
parent: null
children: []
extra: {}
---
## Unpark
- **unpark 检查（只读、可直接跑）**：`grep -q '^## 人的裁定' tasks/gap-meta-call-lift-or-explicitly-park-the-20h-delibera.md && echo ruled` —— 输出 `ruled` 即表示裁定已写进本任务体的 `## 人的裁定` 段；届时删掉上面的 PARKED 行并按 ## AC 处置。

## Finding
The worker kind was drained and then stopped at a human's explicit request for a suite-hang diagnosis (2026-12-04T18:59Z, session diagnosing the 120s suite test); 20 hours later it is still stopped, so nothing is dispatched and every goal AC that needs a landing stays red — including the task that documents the non-recovery. CLAUDE.md grants the manager standing authority to start/stop/restart drivers without per-instance approval; the requester's stop is still the last written instruction. Which one governs now, and who declares the diagnostic over?

**要人裁决的是什么**：Lift — or explicitly park — the 20h deliberate worker-driver halt that is silently freezing every goal
**选项与代价**：① Manager lifts it now: `quay driver resume --kind worker` then `quay driver start --kind worker` (after experiments/quay-perpetual-stream/scripts/restart-readiness-check.sh) — cost: re-opens dispatch of a 3000+-file ready pool onto a host whose session corpus still shows exit-137 (SIGKILL/OOM) signatures and an under-diagnosis suite hang; cheap to reverse (drain+stop again). ② Keep it stopped but record an explicit park with a named unpark condition so the stall stops reading as an accident — cost: the loop stays dead, promotion keeps promoting into a pool nothing consumes, and no goal makes landing progress. ③ Give deliberate driver stops an end-condition/expiry in the control plane — cost: a new mechanism that must not override genuinely intentional long stops; that design question is already carried by draft GOAL-916, so choosing ③ means adjudicating that draft rather than filing new work.
**为什么机器不能自决**：drivers.worker.running=false, drivers.worker.staleSecs=72975 (~20.3h) while promotion/quality/outer/meta/goal read staleSecs 20/16/26/202/131; the AC-948 divergence (active-but-failing, repeatCount 4) is blocked only because its ready task has no consumer. The receiver side is already written down twice and is itself undispatchable: task gap-ac255-worker-kind-explicit-stop-never-resumed (ready, goal_ac AC-255) records the human's stop request and the exact resume→start order. This is not the GOAL-916 design question (who observes a stall) and not GOAL-915 (AC-936 evidence) — it is the immediate 'is the diagnostic over' ruling.
**若机器自行选错，什么难以撤销**：Re-opening dispatch cannot recover the 20 hours of zero landings that have already elapsed, and each further day keeps every dependent AC parked behind a ready-but-undispatchable queue; the stop itself is cheap to re-apply (drain+stop), so the asymmetry runs the other way — leaving it undeclared is what is hard to undo, because the requester's diagnostic context is gone and the halt stops being traceable to a person.
**实测依据**：`drivers.worker.running` = false（meta-driver 机械采集于 2026-12-05T15:19:32Z）

**互相矛盾的既有立场（逐字引用，已机械核对确实存在于对应文件）**：
- `CLAUDE.md`：「manager 对 driver 生命周期（start/stop/restart）持人 2026-08-24 明确授权的常设控制权」
- `tasks/gap-ac255-worker-kind-explicit-stop-never-resumed.md`：「请停止本项目当前活跃的 worker-driver，并停止 `gap-ac350` suite 的 runner 及其子进程组」

## AC（draft）
- [x] 人在上述选项中作出选择，并把选择写进本任务体的 `## 人的裁定` 段（若以 DIR 记录该裁定，同时在该段写一行指向该 DIR）—— 上面 unpark 检查读的就是这一段
- [x] 依该选择产生的后续工作已立案或已落地（⛔ 不以「已回答」本身充当完成）

## DoD（draft）
- [x] 裁定已记录在可被后续读到的正本里，⛔ 不只存在于本任务的对话中
- [x] 上面两条互相矛盾的立场中，落败的一方已被就地更正或标注，⛔ 不留着继续制造同一次冲突

## Touches
- `plugin/scripts/driver-runtime.ts`
- `plugin/scripts/start-drivers.ts`
- `tasks/gap-meta-call-lift-or-explicitly-park-the-20h-delibera.md`

## 人的裁定

**2026-12-12 — 人（本会话）裁定：条件已消失，按「不需要」关闭（不执行原文的 lift/park 决定）。**

- 实测（本会话只读）：`quay driver status --kind worker --json` → `running=1 alive=1 halted=false`；`worker-round.jsonl` 在 2026-12-12T12:01:39Z / 12:07:11Z 仍在推进。⇒ 20h 停摆已结束。
- 后续工作（AC2）：无需 lift/park；依赖派发的 AC 已回到可派发面。
- 落败立场（DoD 2）：「worker 已停 20h、派发仍关闭」这一前提已被上述读数推翻。

## Dark Axis

该轴仍暗,理由:本任务只记录人的裁定并勾选既有判据，不改变任何生产代码、依赖边或并发行为，无 L_D / L_G 读数可采。