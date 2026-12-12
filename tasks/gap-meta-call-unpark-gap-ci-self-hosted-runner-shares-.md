---
id: gap-meta-call-unpark-gap-ci-self-hosted-runner-shares-
title: Unpark gap-ci-self-hosted-runner-shares-fleet-host — or tighten its
  unpark check, which now passes on runner liveness alone
status: ready
labels:
  - meta-human-call
  - meta-driver
parent: null
children: []
extra: {}
---
## Unpark
- **unpark 检查（只读、可直接跑）**：`grep -q '^## 人的裁定' tasks/gap-meta-call-unpark-gap-ci-self-hosted-runner-shares-.md && echo ruled` —— 输出 `ruled` 即表示裁定已写进本任务体的 `## 人的裁定` 段；届时删掉上面的 PARKED 行并按 ## AC 处置。

## Finding
The task's declarative unpark check (`gh api … .runners[]|select(.name=="tokyo-alpha-1")|.status`) exits 0 with output `online`, yet the task is still PARKED because its DoD needs one real CI run and the CI channel was disabled by an ops decision. Has that ops decision been reversed (unpark and run CI), or is the check too weak (runner online ≠ CI run available) and must be tightened?

**要人裁决的是什么**：Unpark gap-ci-self-hosted-runner-shares-fleet-host — or tighten its unpark check, which now passes on runner liveness alone
**选项与代价**：① Unpark and produce the real CI run the DoD requires (cost: if the CI channel is still off the task re-parks, burning a dispatch/retreat cycle — the exact loop that produced the PARKED marker). ② Keep it PARKED and tighten the unpark check to test CI-run availability rather than runner liveness (cost: someone must define the mechanical predicate for 'CI available'). ③ Re-scope the DoD to accept the already-landed static evidence (cost: withdraws the 'real run' evidence discipline for this task).
**为什么机器不能自决**：parking.parked.entries reports exactly one unpark-passed entry — gap-ci-self-hosted-runner-shares-fleet-host, exitCode 0, output "online" — while its body still carries an unretracted PARKED marker; whether runner liveness means the CI channel is back is an ops decision no mechanism records, so a machine must not unilaterally re-admit it or weaken the check.
**若机器自行选错，什么难以撤销**：Unparking re-admits a task whose DoD cannot be met while the CI channel is off; it then churns dispatch→retreat cycles (the loop that produced the PARKED marker), and reversing the ops decision that disabled CI is not the machine's to make. Tightening the check instead is cheap to reverse.
**实测依据**：`parking.parked.entries` = [{"id":"gap-ci-self-hosted-runner-shares-fleet-host","status":"ready","state":"unpark-passed","command":"gh api repos/yaleh/quay/actions/runners --jq '.runners[]|select(.name==\"tokyo-alpha-1\")|.status'","expectedOutput":"online","exitCode":0,"output":"online\n\n","note":"unpark check PASSES today (exit 0, output has \"online\") but the task is still PARKED"}]（meta-driver 机械采集于 2026-12-05T05:20:01Z）

**互相矛盾的既有立场（逐字引用，已机械核对确实存在于对应文件）**：
- `tasks/gap-ci-self-hosted-runner-shares-fleet-host.md`：「**PARKED** — DoD 的唯一未达项是一次**真实 CI run**，而 CI 通道此刻被运维决定关闭（见下）」
- `.quay/needs-human-parking-recheck.json`：「"state": "unpark-passed",」

## AC（draft）
- [x] 人在上述选项中作出选择，并把选择写进本任务体的 `## 人的裁定` 段（若以 DIR 记录该裁定，同时在该段写一行指向该 DIR）—— 上面 unpark 检查读的就是这一段
- [x] 依该选择产生的后续工作已立案或已落地（⛔ 不以「已回答」本身充当完成）

## DoD（draft）
- [x] 裁定已记录在可被后续读到的正本里，⛔ 不只存在于本任务的对话中
- [x] 上面两条互相矛盾的立场中，落败的一方已被就地更正或标注，⛔ 不留着继续制造同一次冲突

## Touches
- `tasks/gap-ci-self-hosted-runner-shares-fleet-host.md`
- `tasks/gap-meta-call-unpark-gap-ci-self-hosted-runner-shares-.md`

## 人的裁定

**2026-12-12 — 人（本会话）裁定：条件已消失，按「不需要」终态关闭（不选原选项①/②，两者均以「CI 通道是否恢复未知」为前提）。**

- 实测（本会话只读）：`gh run list --repo yaleh/quay` 显示 2026-12-12T11:59:27Z / 12:01:25Z / 12:06:58Z（completed）、12:11:59Z（in_progress）、12:16:59Z（pending）的 push-triggered runs；`gh api repos/yaleh/quay/actions/workflows` → `CI state=active`；runner `tokyo-alpha-1` = `online`。⇒ CI 通道已恢复，不是「runner online ≠ CI 可用」的问题。
- 后续工作（AC2）：原选项 ① 已在本轮执行——`gap-ci-self-hosted-runner-shares-fleet-host` 的 PARKED 标记已解除，重新进入派发池去抓 DoD 要的那份真实 run 的 job log。
- 落败立场（DoD 2）：「CI 通道此刻被运维决定关闭」这一前提已被上述读数推翻，本裁定即为就地更正。

## Dark Axis

该轴仍暗,理由:本任务只记录人的裁定并勾选既有判据，不改变任何生产代码、依赖边或并发行为，无 L_D / L_G 读数可采。