---
id: gap-develop-baseline-fix-20261211t1307z
title: develop 基线连续 3 次非 clean（28 分钟，reds）—— 修基线，别让 baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: b70bb45813f3e5e59f0d9478c84bb7ab724f76c8
  nonCleanSince: 2026-12-11T13:07:15.873Z
  consecutiveNonClean: 3
  ageMinutes: 28
  state: reds
---
## Finding
develop 基线已经连续 **3** 次求值非 clean（起点 `2026-12-11T13:07:15.873Z`，年龄 28 分钟；state=reds）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：consecutiveNonClean）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=b70bb45813f3e5e59f0d9478c84bb7ab724f76c8，evaluatedAt=2026-12-11T13:36:09.052Z）：
- `plugin/test/full-suite-runner-s10.test.mjs::AC2 negative control — a WORKTREE-scope caller is NOT let through the WAIT even when the runner passes the flag (worktree full-suite is deferrable)` (files: plugin/test/full-suite-runner-s10.test.mjs; firstSeen 2026-12-11T13:07:15.873Z)
- `plugin/test/full-suite-runner-s12.test.mjs::AC1 — 资源闸 WAIT 同样留标记（第二条「未跑就返回」分支），且标记行有界（⛔ 不是 4KB 单行）` (files: plugin/test/full-suite-runner-s12.test.mjs; firstSeen 2026-12-11T13:07:15.873Z)
- `plugin/test/stdout-pipe-exit-guard.test.mjs::axis A: `console.log(JSON.stringify)` + `process.exit(` sites never exceed the baseline` (files: plugin/test/stdout-pipe-exit-guard.test.mjs; firstSeen 2026-12-11T13:07:15.873Z)
- `plugin/test/stdout-pipe-exit-guard.test.mjs::axis B: the same class via `process.stdout.write(JSON.stringify)` never exceeds the baseline` (files: plugin/test/stdout-pipe-exit-guard.test.mjs; firstSeen 2026-12-11T13:07:15.873Z)
- `plugin/test/suite-state-trigger.test.mjs::AC4 — the retrigger reuses the runner's resource gate: WAIT blocks the retrigger (state untouched, suite never spawns)` (files: plugin/test/suite-state-trigger.test.mjs; firstSeen 2026-12-11T13:07:15.873Z)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## Touches
- tasks/gap-develop-baseline-fix-20261211t1307z.md
- plugin/scripts/full-suite-runner.ts
- plugin/test/full-suite-runner-s10.test.mjs
- plugin/test/full-suite-runner-s12.test.mjs
- plugin/test/stdout-pipe-exit-guard.test.mjs
- plugin/test/suite-state-trigger.test.mjs

## 根因（2026-12-11，worker）

三条红各自独立，但两条资源闸红同源：

1. **两条资源闸红 = `032e9611c`（gap-meta-host-psi-high-capacity-available）退休了「仅 CPU 拒绝」之后的夹具未迁移。**
   该提交把 verdict 改成「高 host cpu PSI + mem/load 在带内 ⇒ 观测量（classification=host-psi-high-capacity-available）⇒ GO」，
   于是 `RESOURCE_GATE_TEST_CPU_AVG10=84.77/70` 的旧 recipe 让 runner **真的跑起来并 exit 0**，
   `assert.notEqual(code, 0)` 恒红。同一轮 `4dbb69ef6` 已按此迁移过 s12，s10 AC2 与 suite-state-trigger AC4 被漏掉。
   **修法是迁移，不是删用例**：WAIT 仍然存在，只是改由**硬 load 闸**驱动（`load >= nproc × LOAD_OVER_FACTOR`，
   即 s02 AC3-WAIT / s12 AC1 同一套 recipe），并用 `caller_scope=worktree` 让 main-repo priority override 不能触发。
   高 `CPU_AVG10` 值保留为**负控制的另一半**（高 PSI 本身不再拒绝）；退役的 `RESOURCE_GATE_OWN_IDLE` kill-switch 删除（own_idle 已不是 verdict 输入）。
   ⚠️ 顺带发现：s10 AC2 **正**控制此前是**空过**的（CPU 单独已 GO，priority override 根本没被考察）——
   现在正负两臂只差 `caller_scope` 一个值，负控制才可归因到 override 那一半。

2. **stdout-pipe-exit-guard 两条轴 = `032e9611c` 引入的唯一一处 code-position `JSON.stringify(`。**
   `buildNonCodeMask` 会把模板字面量的 `${…}` 替换一起屏蔽，所以该文件 11 处 `JSON.stringify` 里只有
   `const gateJson = … JSON.stringify(gate.report) …`（`checkResourceGate` 的 WAIT 分支）落在代码位 ⇒ 66 → 67。
   该载荷写进**日志文件**（`appendSuiteLogMarker`），从不进 stdout ⇒ 是 presence-based 谓词的一处**假阳性**；
   而基线「只可降不可升」，所以代码位那个 `JSON.stringify` 必须消失。
   **修法**：闸本来就用 `--json` 调用，它的 stdout 已经是序列化好的 report —— 直接持久化那段文本，不再二次序列化；
   同时 flatten 成有界单行（同族标记都不允许 4KB 单行）。

## AC（draft）
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿 `（待本任务）`
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0` `（待外部）`

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线 `（待外部）`

## ADR-007 暗轴
该轴仍暗,理由:本任务只迁移资源闸夹具的 WAIT 驱动 seam 并去掉一处 code-position JSON.stringify，未改变模块依赖结构，无新增 L_D/L_G 读数。

## 本轮验证记录（2026-12-11T14:0xZ，worker）

读数全部取自 **worktree = develop + 本修复提交（合并 develop 之后）**：

- `node --test plugin/test/full-suite-runner-s10.test.mjs plugin/test/full-suite-runner-s12.test.mjs plugin/test/stdout-pipe-exit-guard.test.mjs plugin/test/suite-state-trigger.test.mjs`
  ⇒ **tests 82 / pass 82 / fail 0**（exit 0）
- s10 AC2 正/负两臂的**直接量**（闸本体，非代理量）：
  - 负控制（caller_scope=worktree）⇒ `verdict=WAIT, priority_override=0`，exit 1
  - 正控制（caller_scope=main + worktree_node_tests=6）⇒ `verdict=GO, priority_override=1, classification=main-repo-priority`，exit 0
  - 修复前同一 recipe（CPU_AVG10 单独）⇒ 两臂都 `verdict=GO, classification=host-psi-high-capacity-available`（负控制恒红、正控制空过）
- stdout 守卫两轴 ⇒ `67 → 66` / `109 → 108`（回到基线，**未**上调基线）
- `bash scripts/test.sh --for-task gap-develop-baseline-fix-20261211t1307z --allow-thin` ⇒ **exit 0**（tests 82 / pass 82 / fail 0）
- `anti-drift-touches-check --merge-target develop` ⇒ 见下（先报 `plugin/scripts/full-suite-runner.ts` 未声明，已按 ABI 补进 Touches 后通过）