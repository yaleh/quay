---
id: gap-meta-routinewatchdogms-2
title: meta-review 轮必须跑得完：扁平 30min caller 看门狗连续 4 轮把整轮 fact 丢掉
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
meta-review 例程的机械相位串行跑全部 active-goal AC 的 criterion（criterionCount 97），远超扁平的 ROUTINE_WATCHDOG_MS_DEFAULT=30min；drivers.meta.consecutiveFailedRounds=4 且 lastRoundOutcome=stopped-mid-round，被杀的轮不落 fact ⇒ 这一层每轮产出的 divergence/提案/决策全部丢失，轮的 watchdogs[] 里 source 仍是 default（即 routineWatchdogMs 从没为 meta kind 推导过）。同族的 goal 环已由 AC-950 用「实测轮成本 + AC 数」推导界修好，meta 环是同一条原则的兄弟实例（硬规则 5b）；同族 done 任务只补了停机协作与中止记录，没人把界按成本推导。

本轮读数（drivers.meta.consecutiveFailedRounds）= `4`，采于 2026-12-27T12:12:41Z，由 meta-driver 机械采集。
⚠️ 机制词 `routineWatchdogMs` 命中【已完成】任务：gap-goal-ring-round-never-completes-under-flat-watchdog.md[done]、gap-goal918-exclusive-arm-window.md[done]、gap-goal918-throughput-ab-production-carrier.md[done]、gap-meta-call-author-develop-tasks-goals-author-doc.md[done]、gap-meta-computeworkerroundaction.md[done]、gap-meta-routinewatchdogms.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --test plugin/test/meta-review-round-budget.test.mjs` ⇒ 新测试通过真实的循环选项面证明：meta kind 拿到的是按实测轮成本推导出的 routineWatchdogMs（喂入一轮超 30min 的载体 ⇒ 界大于默认；喂入快载体 ⇒ 保持默认），且推导对红臂确实给出不同的界——今天生产传的是 undefined、恒用默认。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/meta-review-round-budget.test.mjs`
- `tasks/gap-meta-routinewatchdogms-2.md`