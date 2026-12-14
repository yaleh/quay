---
id: gap-task-store-read-face-diverges-when-checkout-off-merge-target
title: 主检出停在 author 时 task_get/task_list 返回过期状态（develop 上已 done）——store 权威载体未裁定
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Finding

本机实测（claudecodeui，2026-12-15）：
- `git branch --show-current` → `author`
- `git rev-list --count develop..author` → `6`
- `git rev-list --count author..develop` → `18`
- `grep -m1 '^status:' tasks/THSR-005.md` → `status: ready`
- `git show develop:tasks/THSR-005.md | grep -m1 '^status:'` → `status: done`

读面后果：MCP `task_get` / `task_list` 绑定主检出的 `tasks_dir`（`.quay/config.yml` → `providers.native.tasks_dir`），返回 `ready`；goal 缺口计算（`goal-driver.ts` 的 `count(task where goal_ac == AC and status ∈ {todo, ready})`）与 cockpit 读的也是同一份盘上文件 ⇒ 同一任务在不同读面上一半说 done、一半说 ready，且两边都不带「这是哪个 ref 的读数」。

为什么当时没出事：派发侧有 `plugin/scripts/slot-refill.ts:613` 的 `hasLandedImplementation` 兜底（deferral 在 `:1136` 的 landed-implementation），所以没有重派已落地任务——但这是**下游补丁**，不修复读面。

设计张力（需要人裁定，⛔ 本任务不直接改读面）：CLAUDE.md 已裁定写面保留 author（状态翻转落在主检出）、develop 靠 `propagateDocBranchToDevelop` 收敛 ⇒ 只要主检出不在 merge target 上，盘与 develop ref **必然**分叉。缺的是「task store 的权威载体是哪一个」这一条：
- (a) merge-target ref（`develop`）；
- (b) 主检出工作树（现状）；
- (c) provider 后端（GitHub issue 等，native 之外）。
三者只能选一个作为 `task_get` / goal 的读取面；否则「已 done」与「仍 ready」长期并存，且两个读面都自称权威（硬规则 3b：缺一个「这是哪个载体」的取值）。

## Dispatch review

reviewer: human
at: 2026-12-15
changed: 人 2026-12-15 选定本次立案范围（T1/T2/T3/T4，T5 并入 T1）；本条为 finding，触及 CLAUDE.md 写面既定方向，执行者不得自行改读面，先由人裁定权威载体。

## AC

- [ ] AC1（读数）：贴出四条命令的逐字输出（`git branch --show-current` / 两向 `git rev-list --count` / 盘上 `status:` / `git show develop:tasks/<id>.md` 的 `status:`）。判据：命令与输出就地贴出。
- [ ] AC2（读面消费者枚举，按位置计数）：`grep -rn "readTaskStatusAtRef\|readTaskStatus(\|task_get" plugin/scripts packages/quay/src packages/quay-native/src` 的命中总数与前 3 条内容，分「读 ref」/「读盘」两栏。判据：命令输出 + 两栏计数。
- [ ] AC3（是否已有分叉读数）：`grep -rn "store-diverged\|storeDiverged" plugin/scripts tasks` 的命中数（0 ⇒ 逐字写「当前零产物」）。判据：命令输出 + 计数。
- [ ] AC4（裁定与后续）：由人选定 (a)/(b)/(c)，开出实现 contract 任务并在本任务互链；本任务不实现（待外部）

## DoD

- AC1–AC3 的读数写入本任务 Evidence 段。
- 若人已裁定：实现任务 id 已开出并互链；若未裁定：任务停 `needs-human`，逐字写明缺的是「权威载体 (a)/(b)/(c)」这一裁定。

## Touches

- plugin/scripts/slot-refill.ts
- plugin/scripts/task-schema.ts
- packages/quay-native/src/store.ts
- tasks/gap-task-store-read-face-diverges-when-checkout-off-merge-target.md

---
_2026-12-14T16:42:25.601Z_: 人 2026-12-15 裁定：C 取 (a) merge-target ref（develop）为 task store 的权威载体。实现任务已开出并互链：gap-task-store-read-authority-develop-ref。本 finding 只记录裁定，不实现。
