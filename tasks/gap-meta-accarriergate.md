---
id: gap-meta-accarriergate
title: AC-967 的载体清退写入被 goal-store 的 P6 激活闸硬拒：achieved→active 结构性不可达
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
goal-driver 每轮按 AC-967 载体规则把 AC-961/962/964/965/966 从 achieved 清退回 active，每轮写入都以 exit 2 `criterion-status-dependent-gate` 被拒；两道闸按构造选中同一批记录，清退永远不可能落地。

本轮读数（criteria.AC-967.verdict）= `"fail"`，采于 2026-12-11T04:07:48Z，由 meta-driver 机械采集。
⚠️ 机制词 `acCarrierGate` 命中【已完成】任务：gap-goal918-achieved-requires-done-carrier.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [x] `node --test plugin/test/goal-ac-carrier-gate.test.mjs` ⇒ 一条 achieved 且判据内嵌 `quay task check <自身非 done 载体>` 的 AC 能被清退回 active（写入 exit 0、flips ok:true）；同一判据的 draft→active 全新激活仍被拒（负控），证明 P6 闸是被区分而不是被删除。

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- `node --test plugin/test/goal-ac-carrier-gate.test.mjs` ⇒ 9/9 pass（含新增第 ⑧ 臂：achieved→active 的载体清退写 flips.ok=true、磁盘 status=active；同一判据的 draft→active 负控仍被 `criterion-status-dependent-gate` 拒，且显式误用 `--carrier-demotion` 也被 store 拒绝）。
- 可证伪（DoD①，实跑）：把 goal-driver 的 `carrierDemotion: true` 改回 false 后重跑第 ⑧ 臂 ⇒ 红（`actual: achieved` ≠ `expected: active`）；恢复后 9/9 绿。`packages/quay/test/goal-store.test.mjs` 102/102 pass（P6 reopen 等既有闸不回归）。
- 修既有机制（DoD②）：goal-store 的 P6/P6b 增加一个只在 `--carrier-demotion` 且精确为 `achieved→active` 的 CRITERION 转换上生效的旁路；create / draft→active / needs-human→active 等其余转换一律 fail-closed，⛔ 未新建并行机制。

## ADR-007 dark axis
该轴仍暗,理由:本 diff 只在既有 goal-store 写路径上新增一个受控分支与一个 CLI 开关，复用已读出的快照，不新增 import / 调用边 / 包结构；L_D/L_G 的读数不因本 diff 改变。

## Touches
- `packages/quay/src/core/goal-store.ts`
- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-ac-carrier-gate.test.mjs`
- `tasks/gap-meta-accarriergate.md`