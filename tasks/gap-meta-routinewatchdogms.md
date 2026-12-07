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
- [ ] `node --no-warnings --experimental-strip-types --input-type=module -e 'import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { runResidentQualityGateLoop } from "./plugin/scripts/quality-gate-driver.ts"; const run = async (routine) => { const root = fs.mkdtempSync(path.join(os.tmpdir(), "gw-")); const log = path.join(root, "goal-round.jsonl"); await runResidentQualityGateLoop({ root, intervalMs: 1, once: true, maxRounds: null, roundLogFile: log, runId: "probe", json: false, routines: [routine], routineWatchdogMs: 100, stopGraceMs: 0, controlStateRel: "goal-control.jsonl", kind: "goal" }); return JSON.parse(fs.readFileSync(log, "utf8").split("\n").filter(Boolean)[0]); }; const hang = { name: "goal-ring", schedule: { kind: "interval", minutes: 0 }, run: () => new Promise(() => {}) }; const fast = { name: "goal-ring", schedule: { kind: "interval", minutes: 0 }, run: async () => [{ name: "goal-ring", value: { criteria: [] }, state: "verified" }] }; const a = await run(hang); const b = await run(fast); if (a.stopped_mid_round !== true) { console.error("watchdog-abandoned round recorded as completed: " + JSON.stringify(a)); process.exit(1); } if (b.stopped_mid_round !== false) { console.error("completed round mis-marked as abandoned: " + JSON.stringify(b)); process.exit(1); } console.log(JSON.stringify({ abandoned: a.stopped_mid_round, completed: b.stopped_mid_round }));'` ⇒ Both arms hold: a routine abandoned by the caller-side watchdog yields stopped_mid_round=true, and a normally completed round still yields false — so abandoned rounds stop masquerading as liveness.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/quality-gate-driver-loop-watchdog.test.mjs`
- `tasks/gap-meta-routinewatchdogms.md`