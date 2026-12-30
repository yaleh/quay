---
id: gap-meta-routineroundinflightrecord
title: Give the in-flight routine record its own bound so the anchor's refresh
  deferral can outlast one routine round
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
The routine in-flight record carries no declared bound, so decideRefreshDefer's routine axis can only release at the flat anchor.refresh_defer_max_ms (600000ms) — shorter than a meta round — and the round is cut at during-criteria before the filing/decisions phases run (reading: drivers.meta.consecutiveFailedRounds=4, lastRoundOutcome=not-evaluated; the round record behind it carries value.stop.by=anchor-kind-stop:self-refresh). Fix by carrying the routine's resolved watchdog bound into the record and taking min(cap, bound), exactly as the dispatch axis already does with timeoutDeadlineMs — not by raising the literal.

本轮读数（drivers.meta.consecutiveFailedRounds）= `4`，采于 2026-12-30T02:48:53Z，由 meta-driver 机械采集。
涉及机制关键词：`RoutineRoundInflightRecord`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `out=$(node --test --test-reporter=tap plugin/test/anchor-refresh-routine-inflight.test.mjs 2>&1) || { printf '%s\n' "$out"; exit 1; }; printf '%s' "$out" | grep -q '# Subtest: routine-declared-bound-defers-past-cap' && printf '%s' "$out" | grep -q '# Subtest: no-declared-bound-releases-at-cap'` ⇒ plugin/test/anchor-refresh-routine-inflight.test.mjs gains two subtests named exactly `routine-declared-bound-defers-past-cap` (a routine round declaring a bound longer than the flat cap stays deferred past that cap) and `no-declared-bound-releases-at-cap` (a routine round declaring none still releases at the flat cap — today's behaviour preserved, so the judge can still take a false value); both pass.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/driver-shared.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/scripts/driver-anchor.ts`
- `plugin/test/anchor-refresh-routine-inflight.test.mjs`
- `tasks/gap-meta-routineroundinflightrecord.md`

## Evidence

实现（worktree `/home/yale/work/quay-worktrees/gap-meta-routineroundinflightrecord`，分支 `task/gap-meta-routineroundinflightrecord`，提交 `例程在飞声明自带看门狗界…`）：

- `driver-shared.ts`：`RoutineRoundInflightRecord` 增 `watchdogDeadlineMs`（绝对 epoch ms；`0` = **未声明界**，⛔ 不补一个「看起来像界」的值）。**两条**读路径都保留它——`readRoutineInflightClassified`（判定入口）与 `readRoutineInflightRaw`（`mark`/`clear` 改写载体时的读回；漏这一条，别人再 mark 一条就会静默抹掉我的界，而「被抹掉」与「本来没声明」同形）。
- `quality-gate-driver.ts#runRoutineWithWatchdog`：把上游刚按「本轮判据集合」**派生出来的** `watchdogMs` 写成 `watchdogDeadlineMs = startedAtMs + watchdogMs`（本轮实测界 `watchdogMs=7575000` ≈ 126 分钟）。`Infinity` / `≤0`（显式不设限）⇒ `0` = 未声明 ⇒ 读侧回落 cap（⛔ 不把 `Infinity` 写进 JSON：它序列化成 `null`，与「没有这个字段」同形）。
- `driver-anchor.ts#decideRefreshDefer`：每个在飞项的上界 = **它自己**声明的截止，只有没声明的项才回落 `capMs`；总体取各在飞项上界的最小值。派发轴逐字保留既有 `min(cap, 记录截止)` 口径（drivers.yml 写明的策略，本任务不授权改它）。读数增 `routineBoundUntil`（在飞例程里最早的声明截止）并在日志里点名——推迟**越过** cap 的那一趟必须自证「是谁的界撑长了它」。
- ⛔ 没有抬高 `anchor.refresh_defer_max_ms`，也没有第二套推迟：判定仍是这一个纯函数、窗口起点仍是同一个。

判据实跑（本 worktree）：AC 那条命令逐字 `exit 0`，TAP 输出里 `# Subtest: routine-declared-bound-defers-past-cap` / `# Subtest: no-declared-bound-releases-at-cap` 逐字出现；整文件 `# tests 9 / # pass 9 / # fail 0`。既有 `plugin/test/driver-anchor.test.mjs` ⇒ 13/13 绿（dispatch 单轴语义逐字未变）。

判据能取假（三条负控制，都实跑成红后再复原）：
1. 例程轴忽略声明的界（回到修前行为）⇒ `not ok 7 - routine-declared-bound-defers-past-cap`。
2. 未声明界的项不再回落到窗口剩余（改成永远等满 cap）⇒ `not ok 8 - no-declared-bound-releases-at-cap`（且既有 AC1① 的「共用窗口」断言一起红）。
3. 生产者不写 `watchdogDeadlineMs` ⇒ `not ok 9 - routine-inflight-record-carries-resolved-watchdog-bound`。

ADR-007 暗轴记录：
该轴仍暗,理由: 本改动只在一个既有 record 上加一个标量字段、在一个既有纯函数里换一个上界的算法（无新增模块 / 无新增 import 边）⇒ 依赖结构与 god-package 读数不随它变化，本轮没有可取的 L_D/L_G 新读数，也不会拿旧读数当读数。
