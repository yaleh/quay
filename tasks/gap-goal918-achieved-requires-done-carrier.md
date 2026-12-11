---
id: gap-goal918-achieved-requires-done-carrier
title: GOAL-918 实验 AC 的 achieved 必须由 done 载体任务背书：goal-driver I2 载体闸 + 确定性清退
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/goal-ac-carrier-gate.test.mjs
goal_ac: AC-967
---
## Proposal

AC-967（GOAL-918）声明「实验 AC 只能在其载体任务 done 之后才可 achieved」。它的 runnable 判据今天在真实 workspace 上 fail（2026-12-11T01:54:18Z 读数）：AC-961 / AC-962 / AC-964 / AC-965 已是 `achieved`，而各自载体任务 `gap-prompt-compact-driver-retry-packet` / `gap-event-dispatch-wakeup-fallback` / `gap-suite-parallel-shard-binding` / `gap-fleet-concurrency-resource-scan` 仍是 `ready`；AC-966 的载体 `gap-meta-incremental-finding-fingerprint` 仍是 `todo`。

根因在 goal-driver 的 I2（AC 层）机械翻转：`verdict === "pass" && ac.status === "active"` 就直接 `writeGoalStatus(..., "achieved")`（`plugin/scripts/goal-driver.ts` pass 1），从不看 `goal_ac` 关联任务的 `status`——尽管 `readTaskFacts(dataRoot)` 的快照在该 pass 之前就已就位。⇒ 「任务体写好、判据可跑」即可让 GOAL-918 的实验 AC 达标，goal 能在没有任何实验落地的情况下关闭。

<!-- dedup-ref -->
机制去重：`grep -l '^goal_ac: AC-967' tasks/*.md` = 0；粒度候选 `gap-meta-call-ac-936-goal-914` / `gap-meta-call-ac-936-needs-a-human-run-goal-request-in`（均 todo，Touches 共享 `goal-driver.ts`）属 GOAL-914 meta-call 请求队列机制，与「achieved 的载体前置」不是同一机制 ⇒ 保持 separate。

范围与爆炸半径（实测，不是估计）：全仓 260 条 achieved AC 中 32 条没有 done 载体；其中 27 条**没有任何 `goal_ac` 关联任务**（历史 goal 从不使用该字段，例：AC-143 属 GOAL-002），只有 5 条有 link 且 link 未 done——正是上面 5 条。⇒ 闸门与清退只作用于「至少有一条 `goal_ac` 关联任务」的 AC；27 条无 link 的历史 achieved 记录必须原样不动（测试要有负控钉住）。若按「无 done 任务即清退」实现，会一次清退 32 条历史记录，那是错误实现。

必须自愈，不能靠人工竞速：goal driver 每 30s 一轮（`drivers.yml` `kinds.goal.interval_ms`），所以「人工把 5 条写回 active」会在下一轮被 I2 立刻翻回 achieved（旧代码和新代码都翻，因为判据仍 pass）。⇒ 清退必须由 driver 自己确定性执行，且与获准进入 achieved 的是同一条规则：判据 pass 但无 done 载体 ⇒ 不翻；已是 achieved 但无 done 载体 ⇒ 退回 active。各自载体任务 done 之后，同一 I2 会把它自然翻回 achieved。

## Plan

1. `plugin/scripts/goal-driver.ts`：新增纯函数 `acCarrierGate(taskFacts, acId)`，四态：`backed`（有 done 载体）/ `not-done`（有 link、无 done，附 `{id,status}` 列表）/ `unlinked`（零 link，不受本闸约束）/ `not-evaluated`（`taskFacts === null`，独立取值，硬规则 3b）。link 判定沿用 `TaskFact.goalAc`，⛔ 不新开第二条 `tasks/` 读取路径。
2. I2（AC 层）改为：
   - `pass ∧ active ∧ (backed ∨ unlinked)` ⇒ 翻 achieved（`unlinked` 保持既有行为）；
   - `pass ∧ active ∧ not-done` ⇒ 不翻，落具名读数；
   - `pass ∧ active ∧ not-evaluated` ⇒ 不翻（tasks/ 读不到时不放行），落独立取值；
   - `achieved ∧ not-done` ⇒ 经 `writeGoalStatus(..., "active", {actor:"goal-driver", reason:"AC-967: achieved without a done goal_ac carrier (<id:status,...>)"})` 退回 `active`；
   - `achieved ∧ (backed ∨ unlinked ∨ not-evaluated)` ⇒ 不动（读不到输入绝不回退）。
3. 轮记录里把每条被判据 pass 的 AC 的载体态写成枚举读数（`goal-ac-carrier: backed|not-done|unlinked|not-evaluated`，`not-done` 带任务列表），使「被闸挡住」「没有关联任务」「读不到 tasks」三者与「判据没跑」在生产载体 `.quay/goal-round.jsonl` 上互相可区分。
4. 更新 `writeGoalStatus` 上方「无反向翻转」注释：写明唯一受控例外——本条清退基于载体证据的确定性判定，不是「判据暂时红」的回退，且只在 `not-done` 时发生。
5. 新增 `plugin/test/goal-ac-carrier-gate.test.mjs`（沿用 `goal-driver-s14.test.mjs` 的 `runGoalRound` + `writeTask` 形态，跑真的 goal-store CLI，非纯 fixture 回声）：
   ① 正控 done 载体 ⇒ 翻 achieved；
   ② 负控 ready/todo 载体 ⇒ 不翻 + `not-done` 读数；
   ③ 跨 AC 的 `goal_ac` 不计入；
   ④ `tasks/` 不可读 ⇒ `not-evaluated`，既不翻也不退；
   ⑤ 已 achieved + 载体 todo ⇒ 退回 active；
   ⑥ 历史负控：achieved + 零 link ⇒ 保持 achieved；
   ⑦ 对照：同一 fixture 只把载体 `status` 从 ready 改成 done，翻转才发生（证明翻转由载体状态驱动，不是别的输入）。

## AC

- [x] `node --test plugin/test/goal-ac-carrier-gate.test.mjs` exit 0，且 Plan 步骤 5 的 ①–⑦ 七臂各自有独立断言（含「零 link 的 achieved 不回退」这条历史负控）。
- [ ] `node packages/quay/bin/quay.js goal gate AC-967` 输出 `"verdict": "pass"`：5 条 AC 不再以未 done 载体停在 achieved（待外部）
- [ ] 真实 store 上 AC-961/AC-962/AC-964/AC-965/AC-966 的 status 为 `active`，`.quay/goal-round.jsonl` 最近一轮对这 5 条各有一条 `not-done` 载体读数，且零 link 的历史 achieved AC（例：AC-143）仍为 `achieved`（待外部）

## DoD

真实的落地后激活与观测——测试绿不够，必须看到生产驱动器自己执行了清退：

1. 代码经 fan-in 落 develop 后，由 manager 重启 goal driver（`quay driver restart --kind goal`；driver 常驻，不重启则仍跑旧代码）。
2. 重启后一个有界窗口（≤ 1 个轮间隔 = 30s）内：5 条 AC 被 driver 自己退回 `active`（不是人工写入），轮记录出现对应 `not-done` 读数；27 条零 link 的历史 achieved AC 不受影响。
3. `node packages/quay/bin/quay.js goal gate AC-967` 输出 `"verdict": "pass"`，把该读数作为 AC-967 的 evidence。
4. 5 条载体任务状态保持 ready/ready/ready/ready/todo——⛔ 不得为了达标把它们翻成 done。
5. 未完成上述观测前，本任务的 `（待外部）` AC 记为未满足，任务不算 done；unpark/复核命令：
   `node packages/quay/bin/quay.js goal gate AC-967 | grep -q '"verdict": "pass"' && echo CLOSED`

## ADR-007 dark axis

该轴仍暗,理由:本 diff 只在 goal-driver.ts 已读出的 taskFacts 快照上新增一个纯判定分支（不新增 import / 调用边 / 包结构），并把 s11 夹具补成可读输入；L_D/L_G 的读数不因本 diff 改变，故不另造一份读数。

## Touches

- plugin/scripts/goal-driver.ts
- plugin/test/goal-ac-carrier-gate.test.mjs (new)
- plugin/test/goal-driver-s11.test.mjs
- tasks/gap-goal918-achieved-requires-done-carrier.md
