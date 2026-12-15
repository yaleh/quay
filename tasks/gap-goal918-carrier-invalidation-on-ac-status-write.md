---
id: gap-goal918-carrier-invalidation-on-ac-status-write
title: GOAL-918 载体的 goalOutcome 必须在 AC 状态变更写路径即失效，而不是等 routine 轮询：实测每次 AC 激活都让
  AC-981 红 2–10 轮（5 次激活、26 条 fail 事件）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-981
---
## Finding

AC-981 的判据读 `.quay/throughput-ab.json` 的 `goalOutcome.notMet`。该列表是 `goals/AC-*.md` 的**派生读数**：`buildGoalOutcome`（`plugin/scripts/throughput-ab.ts`）在**构建时**把当时 `status: active` 的 AC 集合写进载体。载体的唯一写入者是一个**轮询** routine（`plugin/scripts/throughput-ab-refresh-routine.ts`，⑤d due clock `goalOutcomeAcSetForcesRemeasure`，2026-12-13T21:09Z 由 commit `3cd254314` 落地）。

因此存在一个结构性窗口：**AC 状态一变更，载体立刻过期，但没有任何东西在那一刻重写它**。窗口内 AC-981 如实报红（判据没错，载体确实缺项），而这个红没有任何任务/机制承接——meta-driver 每轮重新立案，直到轮询某一轮成功重建载体。

实测读数（`.quay/gate-events.jsonl`，`item_id=AC-981`，按 reason 里 miss 的 AC 归并；一条 episode = 一次 GOAL-918 AC 激活）：

```
AC-982  10 fails  2026-12-13T17:20:35Z → 18:27:38Z  span 67 min
AC-983   8 fails  2026-12-13T22:08:58Z → 23:02:53Z  span 54 min
AC-984   2 fails  2026-12-15T03:26:23Z → 03:39:40Z  span 13 min
AC-985   4 fails  2026-12-15T07:59:47Z → 08:22:02Z  span 22 min
AC-987   2 fails  2026-12-15T11:35:34Z → 11:35:34Z  span <1s（载体 11:35:49Z 重建）
```

AC-981 全部 49 条 fail 事件里有 **26 条**由「激活 → 载体尚未重建」这一窗口产生（其余 23 条是早期「载体根本没有 goalOutcome 块」，已由 done 任务 `gap-goal918-goal-outcome-block` 修好）。

**为什么已有修复没兜住。** `gap-meta-buildthroughputabrefreshtrigger`（done）加的是一只**轮询**时钟：它把失效**变得可见**，但可见性仍被轮询周期界定。该时钟落地后的四次激活（AC-983/984/985/987）**全部**仍报红，AC-983 窗口 54 分钟、AC-985 22 分钟，远大于 `.quay/quality-round.jsonl` 尾部实测的 ~60–90s 轮次间隔——所以「等一轮」不是真实上界，轮询之外还有抑制（durable attempt window / 该轮未评估 routine / 重建失败后的静默）。⛔ 这一段是**假说**，不是结论：任务内必须用实跑读数把它坐实或推翻（见 DoD 第三条）。

**方向（建议，非强制实现细节）**：把失效**同步到状态变更写路径**——AC 状态被写入（激活/达成/撤回）时在返回前留下「载体已失效」的可核标记（时间戳 + 当时 active 集合签名），并让 routine 的 due 判定尊重它：标记比载体新 ⇒ 即使 age / interval / durable attempt window 都还不到期，这一轮也判 due 并重建，重建后消费标记（⛔ 不得退化成每轮无脑重建的 duty cycle）。这样 routine 仍是载体的**唯一写入者**（保持其头部声明的不变量），改动只落在「何时算到期」这一件事上。

⛔ 不改 AC-981 判据、不放宽 `notMet` 语义（它必须仍是「现在 active 的集合」）。

<!-- dedup-ref --> 关联（仅溯源，非前置）：`gap-meta-buildgoaloutcome`（ready）与本任务共享 `plugin/scripts/throughput-ab.ts` 和 `plugin/scripts/throughput-ab-refresh-routine.ts` 两个 Touches；调度器按 Touches 串行即可，语义正交——那条线给「achieved 但被同一载体推翻的 AC」加**新字段**，本任务只改**失效时机**。

## AC

- [ ] `node --test plugin/test/throughput-ab-carrier-invalidation-on-ac-status.test.mjs` ⇒ 新增测试在临时 workspace（真 `.quay/config.yml` + 真 provider）里建好载体后，**只**经 AC 状态写入路径把某条 GOAL-918 AC 置 `active`（不推进 routine 时钟、不改 `.quay/routine-last-run.json`），断言写路径在返回前留下失效标记且标记携带当时的 active 集合签名；同文件负臂：无状态变更的写入不产生标记。
- [ ] `node --test plugin/test/throughput-ab-carrier-invalidation-on-ac-status.test.mjs` ⇒ 同一测试文件的第二组：标记比载体新时该轮判 `due` 并重建（age / interval / durable attempt window 都未到期），重建出的 `goalOutcome.notMet` 点名新激活的 AC，且标记被消费（下一轮不再因同一标记判 due）。
- [ ] `node --test plugin/test/throughput-ab-refresh-routine-goal-outcome-staleness.test.mjs && node --test plugin/test/throughput-ab-refresh-routine.test.mjs` ⇒ 既有 ⑤d 轮询门与 routine 全部行为保持绿：新标记是**补充**入口，durable attempt window 的「失败重测不得变成 duty cycle」语义不变。
- [ ] 负控制可红：把实现里的「标记新鲜 ⇒ 判 due」判据删掉后，上面第二条必须红，贴实跑输出（判据能取假，不是恒真）。

## DoD

- [ ] 上述四条判据实跑通过，贴命令与输出（含负控制的红）。
- [ ] 真实载体 A/B 演练：备份 `.quay/throughput-ab.json` → 从 `goalOutcome.notMet` 手工删掉一条仍 active 的 AC → 记 AC-981 判据此时 fail → 触发状态写入失效路径 → 一轮内判据恢复 pass → 回填或等下一轮重建。贴命令与判据前后的 stderr。
- [ ] 归因实跑取代假说：读 `.quay/routine-last-run.json`（`throughput-ab-refresh@goal_outcome_ac_set@attempt`）与 `.quay/quality-round.jsonl`，给出 AC-983 那条 54 分钟窗口「到底是哪一只门没放行」的实测结论；若结论指向的不是本任务建议的标记机制，按实测结论实现，并把偏离写回本任务体。

## Touches

- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/scripts/throughput-ab.ts`
- `packages/quay-native/src/goal-store.ts`
- `plugin/test/throughput-ab-carrier-invalidation-on-ac-status.test.mjs`
- `tasks/gap-goal918-carrier-invalidation-on-ac-status-write.md`