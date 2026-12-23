---
id: gap-meta-metaroundoptions
title: "meta-review routine must observe the stop signal: a mid-round stop must
  yield a completed meta round, never an abandoned one"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`metaDriverRoutines` declares `run: async () => …` with no `RoutineRunContext`, and `MetaRoundOptions` carries no `signal` field, so a stop arriving mid-meta-round can only be abandoned by the caller-side stop grace — the immediately preceding meta round recorded exactly that (`stopped_mid_round:true`, `value.observed:false`) and the meta carrier is the stalest driver in the reading.

本轮读数（drivers.meta.lastRoundOutcome）= `"stopped-mid-round"`，采于 2026-12-23T21:24:42Z，由 meta-driver 机械采集。
涉及机制关键词：`MetaRoundOptions`（立案前已搜既有任务，无人认领）。

## 修法（实做）
- `metaDriverRoutines` 的 `run` 收下 `ctx` 并把 `ctx.signal` 转交 `runMetaRound`（`MetaRoundOptions.signal`）——与 goal-driver 的同一处修复同形（`runResidentQualityGateLoop` 早已把 `RoutineRunContext.signal` 交给例程，缺的只是例程收不收）。
- `runMetaRoundInner` 在四个**可中断边界**观察停机：`before-readings` / `before-probe` / `during-probe` / `before-filing`。观测到 ⇒ ⛔ 不再发起新工作，交出一条**自己的** `not-evaluated` fact（reason 含共享取词 `stopped-mid-round:`、`value.stop` 点名截断面与被推迟的阶段，机械半已付出的读数照留）。
- 在飞的语义探针必须能被取消：`runAsync`（kernel 唯一的异步 spawn 原语）新增可选 `signal`（缺省 `undefined` ⇒ 行为与从前逐字相同），`abort()` ⇒ 立刻 SIGKILL 并立刻 settle，错误带结构化 `name=RunAsyncAbortedBySignal`（判定入口 `isRunAsyncAborted`）。子进程 pid 只有该原语拿得到 ⇒ 调用方结构上无法自己取消一个在飞的 spawn。
- ⛔ 未新建并行机制（DoD ②）：改的是**既有**的例程循环契约（`quality-gate-driver.ts` 的 `runRoutineWithWatchdog` 早已把 signal 放进 `RoutineRunContext`）、**既有**的 meta 例程、**既有**的 spawn 原语。
- 措辞注意（防「顺手规整」改坏）：停机 fact 的 reason **含** `stopped-mid-round:` 但不以它**开头**——轮循环以 `reason.startsWith(...)` 认定「例程自己交出的半轮」并置**记录级** `stopped_mid_round:true`，而本轮的语义是「自己收尾、读数没丢」⇒ 记录必须是完成的轮（截断面由 `value.stop` 逐项点名，同 goal-driver 的 `value.stop` 口径）。

## 实测（本任务 worktree）
- `node --experimental-strip-types --test plugin/test/meta-review-stop-cooperation.test.mjs` ⇒ **exit 0，3/3 pass**：正臂（真 `metaDriverRoutines` + 真常驻循环 + 在飞慢探针 + 轮中途停机）落一条完成的轮（`stopped_mid_round:false`、fact `not-evaluated`、`phase:"during-probe"`、`probeAborted:true`、机械半 digest 仍在）；探针子进程 pid 实测被 SIGKILL（`kill(pid,0)=ESRCH` 轮询确认）。
- 落盘时延：**实测 1 次采样 = 1ms**（`settledAfterStopMs`，临时插桩测完即还原）。该量受轮询相位影响（上界 ≈ `stopPollMs=10ms` + settle），故测试断言写的是 `< GRACE_MS/2 = 2500ms`，而探针本身要 60s。
- 判据能取假（本会话实跑）：把 `signal` 从探针的 `runAsync` 调用里去掉（唯一改动）⇒ 正臂**红**（`stopped_mid_round:true`）；那次 `node --test` 总耗时 62.5s（探针 60s 未被取消 ⇒ 进程要等它自己跑完）——正是缺陷形态。第二条 falsifier = 负臂（`run` 丢掉 `ctx` ⇒ abandoned 存根 `observed:false`，同一断言函数抛错）。
- 兄弟回归：`goal-ring-stop-cooperation.test.mjs` + `quality-gate-driver-loop-watchdog.test.mjs` 9/9 绿；`meta-driver.test.mjs` + `meta-driver-probe-write-guard-import.test.mjs` 237/237 绿。
- 无停机路径未变：`meta-driver.ts --once --no-llm --root <空 workspace>` 正常出轮记录（`facts[0].name=meta-driver`）。

- L_D archguard: cycles=0 maxScc=1

读数口径：archguard package-graph，scope `4747cc54`（`plugin/scripts`，经 `archguard_detect_cycles` 实测，generatedAt 2026-12-23T15:44:15Z）。本任务**不新增/删除任何模块边**（`meta-driver.ts` 早已 import `driver-runtime.ts`，本次只增加命名导出与一个可选字段），故该读数不受本改动影响；快照早于 HEAD `051cb7906` 这一陈旧性如实记在上面（⛔ 不以一句「架构没变」代替读数）。

## Acceptance Criteria
- [x] `node --experimental-strip-types --test plugin/test/meta-review-stop-cooperation.test.mjs` ⇒ Exit 0: driving the real `metaDriverRoutines` through the resident routine loop with a slow round seam and a stop fired mid-round lands a COMPLETED meta round record (`stopped_mid_round:false`) carrying a `meta-driver` fact that is `not-evaluated` with a `stopped-mid-round:` reason, and the test's negative arm proves the pre-fix shape (a `run` that drops `ctx`) still yields the abandoned stub.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）—— 实跑 exit 0 / 3 pass；取假性由两条独立 falsifier 证明：①负臂（`run` 丢 `ctx` ⇒ 存根）；②把 `signal` 从探针 `runAsync` 调用里去掉 ⇒ 正臂红（本会话实跑）。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制 —— 结论正是「已有机制在管」：循环侧的 signal 传播（`RoutineRunContext` + `runRoutineWithWatchdog`）早已存在，缺的是 meta 例程收下它并转交；修的是 `metaDriverRoutines` / `runMetaRound` / `runAsync` 三个既有件，未新造停机机制。

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/driver-runtime.ts`
- `plugin/test/meta-review-stop-cooperation.test.mjs`
- `tasks/gap-meta-metaroundoptions.md`
