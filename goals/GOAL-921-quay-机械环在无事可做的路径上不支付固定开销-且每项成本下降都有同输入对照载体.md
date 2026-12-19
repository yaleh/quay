---
id: GOAL-921
title: Quay 机械环在无事可做的路径上不支付固定开销，且每项成本下降都有同输入对照载体
status: achieved
kind: goal
origin: 用户 2026-12-18 裁定：(a) 复核后细化方案中的第 1–3 条合并为一个任务；(b) `tasks/-h.md`
  先出落点映射再退役；(c) goal 判据并行的对照实验可在 quay 自己的 goal 环上跑，算受控测量。命题与退出条件由同日实测支撑：--apply
  2.55s/零晋升、50,485 execve、7,169 git show、同一路径重复 1,085 次、git show 栈定位到
  buildCandidate→depsReadyFor→depsReadinessFor→judgeDeps→readTaskStatusAtRef 与
  propagateDocBranchToDevelop→semanticSyncDocToDevelop→collectStatusAlignments→statusAtRef。
activatedAt: 2026-12-18T04:54:39.436Z
statusLog:
  - at: 2026-12-19T19:04:30.539Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: all ACs achieved + sufficiency covered"
---
## 命题

Quay 的常驻机械环在「无事可做」的路径上，不得支付与工作量无关的固定开销；每一次成本下降都必须以**同一输入的前后对照载体**为证，并且在读数取不到时以独立的「未评估」态记录，不以 0、不以「看起来更快」冒充。

本 goal 由 2026-12-18 的跨项目审计导出。审计的原始结论是「轮询太频繁 / 版本落后」，复核后两条都被证伪（成本与池深度无关；0.38.0 与 0.36.0 在同一任务根上均 0.15s）。真正成立的是：`ready-pool-check --apply` 在 `applied_promotions=0` 时仍固定花 2.55s，单次调用 spawn 50,485 次 `git`，其中 7,169 次是 `git show <ref>:tasks/<id>.md`，同一路径最多重复 1,085 次，且 doc→develop 同步在零晋升时仍全量执行。这条路径每 30s 跑一次，是机械环里最大的一笔固定开销。

## 范围

S1：消除零晋升路径的固定开销——`--apply` 在无晋升可落地且 `develop..author` 无待同步提交时短路同步；`readTaskStatusAtRef` 以 `(root, refOid, rel)` 内容寻址记忆化（⛔ 不以 ref 名作键）；依赖集读取改走既有的 `git cat-file --batch` 读者。判定面（pool / floor / dispatchable_disjoint / landing_blocked / excluded）必须逐字不变。

S2：退役 `tasks/-h.md` 这个由 CLI `-h` 帮助标志实体化出来的伪任务对象，且**先产出落点映射再删除**（硬规则 5）。

S3：在 quay 自己的 goal 环上做判据并行的受控对照（N=1 vs N=4，同一判据集），以相位时长与超时条数两读数决定采纳或拒绝；不预设更快。

不在范围内：其它项目的配置与测试入口、goal 环的空环退避（实测每轮仅约 0.35s，收益不足）、证据载体加锁（另案）、任何以「改小超时」换时长的手段。

## 退出条件

1. `--apply` 在同一输入、零晋升时的 git spawn 数与 wall 时钟均下降，且判定面与改动前逐字一致（mismatch=0）；速度若来自删掉判定而非减少等待，本 goal 不算达成。
2. 重复读取被折叠到「同一路径 ≤1 次」，且 batch 读者确实被依赖集使用；只变快而没有这两条机制读数不算达成。
3. `tasks/-h.md` 退役前，其每个独有词条都有指向正本的非空落点；退役后该 id 在工作树、索引与代码/文档/测试里都不再出现。
4. goal 判据并行只在「同判据集、相位时长下降、超时条数不增加」三条同时成立时采纳；拒绝也必须留载体与理由，而不是静默放弃。
5. 每条结论的载体都能被独立重跑；读不到载体时记未评估，不得记通过。