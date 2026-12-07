---
id: gap-meta-routinewatchdogms
title: Caller-side watchdog abandonment must be recorded as
  stopped_mid_round=true (an abandoned round must not share the shape of a
  completed one)
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-951
---
## Finding
In runResidentQualityGateLoop the round's stoppedMidRound is set ONLY when a routine returns a STOPPED_MID_ROUND fact; a routine abandoned by the caller-side watchdog returns a `failed` fact instead, so the round record is written with stopped_mid_round=false and is indistinguishable from a completed round (this is why AC-945 reads an abandoned round as the newest completed one and AC-950 sees it as a FAILED completed round).

本轮读数（criteria.AC-951.verdict）= `"fail"`，采于 2026-12-06T23:08:55Z，由 meta-driver 机械采集。
涉及机制关键词：`routineWatchdogMs`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [x] `node --no-warnings --experimental-strip-types --input-type=module -e 'import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { runResidentQualityGateLoop } from "./plugin/scripts/quality-gate-driver.ts"; const run = async (routine) => { const root = fs.mkdtempSync(path.join(os.tmpdir(), "gw-")); const log = path.join(root, "goal-round.jsonl"); await runResidentQualityGateLoop({ root, intervalMs: 1, once: true, maxRounds: null, roundLogFile: log, runId: "probe", json: false, routines: [routine], routineWatchdogMs: 100, stopGraceMs: 0, controlStateRel: "goal-control.jsonl", kind: "goal" }); return JSON.parse(fs.readFileSync(log, "utf8").split("\n").filter(Boolean)[0]); }; const hang = { name: "goal-ring", schedule: { kind: "interval", minutes: 0 }, run: () => new Promise(() => {}) }; const fast = { name: "goal-ring", schedule: { kind: "interval", minutes: 0 }, run: async () => [{ name: "goal-ring", value: { criteria: [] }, state: "verified" }] }; const a = await run(hang); const b = await run(fast); if (a.stopped_mid_round !== true) { console.error("watchdog-abandoned round recorded as completed: " + JSON.stringify(a)); process.exit(1); } if (b.stopped_mid_round !== false) { console.error("completed round mis-marked as abandoned: " + JSON.stringify(b)); process.exit(1); } console.log(JSON.stringify({ abandoned: a.stopped_mid_round, completed: b.stopped_mid_round }));'` ⇒ Both arms hold: a routine abandoned by the caller-side watchdog yields stopped_mid_round=true, and a normally completed round still yields false — so abandoned rounds stop masquerading as liveness.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/quality-gate-driver-loop-watchdog.test.mjs`
- `tasks/gap-meta-routinewatchdogms.md`

## Signal readings（ADR-007 暗轴）

- L_D archguard: cycles=0, maxScc=1（package scope，`archguard_analyze` + `archguard_detect_cycles`，HEAD `b2c9fd808f60`，`evaluated=true`，采于 2026-12-07T01:55:03Z；读数 `[]` = 无包级环）。⚠️ 该仪器的 package scope 只覆盖 `packages/`；本任务改动在 `plugin/scripts/` 与 `plugin/test/`（不在依赖图内），且未新增任何跨层 import —— 依赖结构轴本任务不移动边。
- L_G 未复算（本任务不新增抽象/不移动职责，god-package 轴不适用；这不是「查过且干净」，是「未测量」）。

## Evidence

### AC 实跑（worktree `565086b00`，cwd = worktree 根）
```
$ node --no-warnings --experimental-strip-types --input-type=module -e '…（任务 AC 原文）…'
{"abandoned":true,"completed":false}
EXIT=0
```

### 判据能取假（负控制）
把实现 `git stash` 掉（= 修复前的 develop 版本）后跑**同一条**命令：
```
watchdog-abandoned round recorded as completed: {"round":1,"run_id":"probe","pid":1064751,"ts":"2026-12-07T01:52:28.552Z","halted":false,"facts":[{"name":"goal-ring","value":null,"state":"failed","reason":"routine timed out after 100ms (caller-side watchdog)"}],"stopped_mid_round":false,"skipped_routines":[]}
EXIT=1
```
⇒ 判据测的是修复本身，不是回声（硬规则 4 推论三）。

### 回归测试
`plugin/test/quality-gate-driver-loop-watchdog.test.mjs` 新增 `AC gap-meta-routinewatchdogms` 用例（正臂：看门狗放弃 ⇒ `stopped_mid_round:true`；负控制：同一条例程正常收尾 ⇒ `false`），6/6 通过；`plugin/test/quality-gate-driver.test.mjs` 120/120 通过（既有 stopped-mid-round 语义未回退）。

### 修法（⛔ 不新建并行机制）
- `runRoutineWithWatchdog` 的返回值从裸 `Fact[]` 改为结构化 `{ facts, abandonedMidRound }`：看门狗 wall-clock 超界与停机宽限到期**两条调用方放弃通道**都交 `abandonedMidRound:true`（⛔ 不嗅 reason 文本，硬规则 2）。
- 轮循环据 `outcome.abandonedMidRound` 置 `computeRoundRecord` 的 `stopped_mid_round`；例程**自己**交出的 `not-evaluated: stopped-mid-round` Fact 仍走共享取词 `STOPPED_MID_ROUND`（例程侧契约不变，`driver-runtime.ts` 的 `RoutineRunContext.signal`）。
- 下游消费方无需改动：`meta-driver.goalRingRoundAborted` ② 与 `discovery-closed-loop-report.classifyRoundFact` ① 都已按**记录级** `stopped_mid_round` 判「被打断」。
