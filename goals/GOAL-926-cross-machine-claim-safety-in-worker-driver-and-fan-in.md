---
id: GOAL-926
title: Cross-machine Claim safety in Worker Driver and fan-in
status: needs-human
kind: goal
origin: User-approved follow-up to the achieved Claim protocol in GOAL-924;
  independent scope for Worker Driver admission, generation-safe landing,
  lifecycle recovery, and pre-merge multi-checkout validation.
activatedAt: 2026-12-21T04:26:40.826Z
statusLog:
  - at: 2026-12-21T04:26:40.827Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-31T13:02:58.985Z
    from: active
    to: needs-human
    actor: goal-cli
    reason: ""
branch: true
---
## 范围
把已经存在的跨机器 Claim 协议真正接入 Worker Driver 和 fan-in，并在本 Goal 独立分支上验证端到端安全。覆盖共享 remote 兼容性审计、每次 task attempt 的唯一 identity、Worker Driver spawn 前 admission、generation-fenced landing、续租与 owner 活性、终态释放/崩溃恢复，以及只读 shadow 对照。`off` 必须保持单机旧行为；`shadow` 只读、不做第二次 Claim、不影响选择或阻塞 spawn；`enforce` 必须强制 Touches 互斥，并在不确定/remote 不可用时 fail closed。不能把“检查 owner 后本地 FF”当成无竞态的 landing fence；需明确并测试真实线性化边界。

**AC 集合（本 Goal 的交付由哪些判据构成）**
本 Goal 的 AC 集合 = AC-1033..AC-1041 + AC-1067。
以下 8 条通用机制记录不计入本 Goal 的在域集合，改挂到「goal 机制」Goal（GOAL-930）：
AC-1043 / AC-1044 / AC-1047 / AC-1051 / AC-1060 / AC-1063 / AC-1073 / AC-1077。

## 独立验证与边界
Goal 使用 `branch: true`，所有实现和 checker 先落到 `goal/GOAL-926`，不得自动合并回 `develop`。不得修改 GOAL-918、其相关任务或 GOAL-925 / AC-1030..1032。不得对真实共享 remote 做 Claim、release、reclaim 或 push 验证。最终必须在合并 Goal 分支之前，以本分支代码对同一个真实项目的两个以上 disposable checkout/实例完成实际开发流验证；优先从 `/home/yale/work/pitlane`（当前工作树干净但未配置 origin）或 `/home/yale/work/plantuml-js`（有 origin 但当前工作树有未提交改动）中选择一个，只读审计后选定。验证从所选项目的已提交快照建立隔离副本与临时共享 bare remote，绝不改动原目录或写入生产 remote。若要观测真正线上/生产 remote，需另行取得明确授权，不能以本 Goal 的本地隔离证据冒充生产证据。

## 退出条件
AC-1033..AC-1041 全部 achieved；其中 AC-1041 必须有来自上述同一项目多 checkout 实际开发流的可复核报告，且包括并发 admission、重叠 Touches 拒绝、disjoint control、续租/过期回收、旧 generation 的 release/result/landing 负控、fan-in 成功路径，以及 shadow 与实际决定对照且无第二次 Claim。Goal branch merge 由用户在独立验证完成后决定；本 Goal 不自动 merge。

## 用户安排暂缓 — 2026-12-31

用户安排暂缓，等待恢复/验证与整合决定。

本次仅按本会话用户明确指令将本 Goal 从 active 记为 needs-human，并追加本说明。不改 GOAL-926 的 AC 和历史证据，不合并或删除 Goal 分支，不停止任何 driver；不将暂缓解释为已完成、退役或验收豁免。原范围、退出条件、隔离验证、真实报告与用户决定整合的义务全部保留。恢复本 Goal、执行验证及整合 Goal 分支分别依照届时明确的用户决定处理；本次不自动恢复、不做验证或分支整合。