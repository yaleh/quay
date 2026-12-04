---
id: gap-meta-anchorhosts
title: 收敛形态下 running 只等于「anchor 进程活着」：quality 的逐轮心跳冻结约 23 天，六个 kind 的活性读数仍报在跑
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
quality-round.jsonl 是无条件每轮写的心跳（driver-runtime.ts Layer 0 appendHeartbeatLine；quality 的 carriers[0]），但已停更 staleSecs=2014284（约 23 天）；而 aliveness() 在收敛形态下把 running 定义成 anchor 进程存活（六个 kind 共用一个 anchor pid），anchorHosts() 又把 anchor 自己声明的 kinds 列表当作「该 kind 在跑」，driver-anchor.ts 全文不读任何心跳 ⇒ 一个已声明托管却不再推进的 kind 循环，在每一层读数里都与健康同形（硬规则 4b）。同一形态此前由 gap-ac255-anchor-kind-set-silent-loss 修过一次并标 done。

本轮读数（drivers.quality.staleSecs）= `2014284`，采于 2026-12-04T04:34:16Z，由 meta-driver 机械采集。
⚠️ 机制词 `anchorHosts` 命中【已完成】任务：gap-driver-status-misreports-anchor-hosted-kind-as-down.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --test plugin/test/driver-anchor-kind-heartbeat.test.mjs` ⇒ 新测试以合成 fixture 证明两个方向：① anchor 已声明托管某 kind、但该 kind 的逐轮心跳超过其自身观测节奏未推进时，活性/监督判定给出与「在跑」可区分的停滞态并对该 kind 触发重托管或重启（⛔ 不是继续报 running:true）；② 同期心跳正常推进的 kind 不被误判为停滞；③ 心跳载体缺失/不可读时给出独立的 not-evaluated，不与停滞或健康同形。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/driver-runtime.ts`
- `plugin/scripts/driver-anchor.ts`
- `plugin/test/driver-anchor-kind-heartbeat.test.mjs`
- `tasks/gap-meta-anchorhosts.md`