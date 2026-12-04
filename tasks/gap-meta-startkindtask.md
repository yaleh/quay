---
id: gap-meta-startkindtask
title: "anchor: 永不 settle 的 kind 循环不会被重启——quality kind 曾静默冻结 23.7 天"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
drivers.quality 报 running=true 而 quality-round.jsonl 的 lastTs 停在 2,050,717s 前；startKindTask 只在循环 throw/return 时重启，循环 await 一个永不 settle 的 promise 时既不报错也不重启，进程活着 ⇒ 任何按进程判活的读法（连同 anchor 自己的 respawn 路径）都看不见它。这与 draft GOAL-916『谁在循环外报出停摆』不是同一件事：本条修的是 anchor 既有 restart 路径的缺口，不是新增观测通道。

本轮读数（drivers.quality.staleSecs）= `2050717`，采于 2026-12-04T14:41:32Z，由 meta-driver 机械采集。
⚠️ 机制词 `startKindTask` 命中【已完成】任务：gap-driver-status-misreports-anchor-hosted-kind-as-down.md[done]、gap-driver-stop-kind-worker-message-does-not-name-drain-or-takeover-handoff.md[done]、gap-per-kind-stop-is-in-memory-and-never-crosses-dist-bundles.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --experimental-strip-types --test plugin/test/driver-anchor-kind-silence.test.mjs` ⇒ 测试用注入的 kind 循环返回一个永不 settle 的 promise，断言 anchor 在有限期限内记录一次 respawn 并再次调用该 kind 循环；该文件现在不存在 ⇒ 判据当前为红，只有补上静默/期限检测才会绿。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/driver-anchor.ts`
- `plugin/test/driver-anchor-kind-silence.test.mjs`
- `tasks/gap-meta-startkindtask.md`