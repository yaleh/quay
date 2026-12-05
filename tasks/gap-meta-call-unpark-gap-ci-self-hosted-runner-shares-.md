---
id: gap-meta-call-unpark-gap-ci-self-hosted-runner-shares-
title: Unpark gap-ci-self-hosted-runner-shares-fleet-host — or tighten its
  unpark check, which now passes on runner liveness alone
status: needs-human
labels:
  - meta-human-call
  - meta-driver
parent: null
children: []
extra: {}
---
**PARKED**（2026-12-05，meta-driver 机械立案；等人工裁定，见 ## Finding）：行首标记是机械停放信号——ready-pool-check.isParked 据此把本任务排除出待派池。本任务的 AC 只能由人勾（worker 结构上做不到），放进派发池只会每轮空烧一个 worker 会话。⛔ 本标记不表示任何人已作出裁定。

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
- [ ] 人在上述选项中作出选择，并把选择写进本任务体的 `## 人的裁定` 段（若以 DIR 记录该裁定，同时在该段写一行指向该 DIR）—— 上面 unpark 检查读的就是这一段
- [ ] 依该选择产生的后续工作已立案或已落地（⛔ 不以「已回答」本身充当完成）

## DoD（draft）
- [ ] 裁定已记录在可被后续读到的正本里，⛔ 不只存在于本任务的对话中
- [ ] 上面两条互相矛盾的立场中，落败的一方已被就地更正或标注，⛔ 不留着继续制造同一次冲突

## Touches
- `tasks/gap-ci-self-hosted-runner-shares-fleet-host.md`
- `tasks/gap-meta-call-unpark-gap-ci-self-hosted-runner-shares-.md`