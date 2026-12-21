---
id: GOAL-924
title: 跨机器 Claim 的 Touches 原子准入与 owner generation fencing
status: achieved
kind: goal
origin: User 2026-12-21 explicitly authorized creating and activating a new
  goal, plus tasks, for correctness of the existing shared-remote cross-machine
  claim protocol. This goal does not modify GOAL-918 or its related tasks.
activatedAt: 2026-12-20T16:08:16.912Z
statusLog:
  - at: 2026-12-20T23:57:11.166Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: all ACs achieved + sufficiency covered"
---
## 命题

在已配置 shared claim remote 的跨机器路径中，把 task identity 与 Touches mutual exclusion 作为同一个可竞争的 claim-admission 不变量；对 reclaim/release 使用可核验的 owner identity/generation，使旧 owner 的晚到操作不能覆盖新 owner。保持既有 develop/GitHub authority 和 sync direction，不把跨机器 claim 改造成中心调度器。

## 范围

只覆盖 `claim-task.sh` / `claim-task.ts` / `release-task.sh` 及实际消费 shared claim identity 的 landing boundary、隔离远端 conformance tests 和本 Goal 的 claim-protocol shadow experiment。必须区分：同 task 互斥、不同 task 的 Touches overlap 互斥、disjoint task 并行、stale reclaim/release fencing、remote/CAS failure。

单机路径（未配置 claim remote）必须保持原样。现有双向同步、develop/GitHub authority、integration/landing 语义保持不变。Shadow experiment 只在冻结输入或 disposable remote 上计算/写实验报告，不得对生产 remote 写、删、reclaim 或 release refs。

## 非目标

不修改 GOAL-918、GOAL-918 的 AC/任务/阈值/生产配置；不重开已经 done 的双机 claim、双向 sync 或 remote-cutover 任务；不增加通用 Reconciliation Controller、Agent Runtime ABI 或 Provider-wide lease API；不宣称历史生产冲突率，除非有可复核 carrier；不把 shadow 结果当作 concurrency proof 或生产收益。

## 退出条件

- AC-1025：共享 remote 的并发 admission 保证同 task 至多一个 owner、Touching-overlap task 至多一个同时获准，而 disjoint task 可同时获准；以受控 multi-process conformance test 证明。
- AC-1026：reclaim 改变 owner identity/generation；旧 owner 的晚到 release 被 CAS 拒绝且不能删除新 claim。若最终 landing path 接受 claim-backed work，旧 generation 结果必须在该边界被拒绝；若该 path 实际不消费 claim identity，报告必须明确写出该范围边界，不能宣称已经 fencing work results。
- AC-1027：单一、可重放的 shadow experiment 对比当前 snapshot decision 与候选 atomic protocol 的候选 verdict/拒绝原因/成本；证明实验不写生产 remote；并明确 shadow 不能替代并发隔离测试。

既有 completed tasks `gap-two-machine-collaboration-git-branch-claiming`, `gap-two-peer-quay-developers-continuous-bidirectional-merge`, `gap-claim-task-and-backup-push-still-point-at-retired-local-bare-repo-not-github` 是已完成的前置背景，不是本 Goal 的待办或被重开的对象。AC-1025..AC-1027 在专用 red-first carrier/test artifact 落地前保持 draft；用户已授权 Goal active，不等于授权任何生产 remote 的实验性写入。