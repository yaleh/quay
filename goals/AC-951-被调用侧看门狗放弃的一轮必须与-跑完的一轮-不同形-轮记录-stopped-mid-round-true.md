---
id: AC-951
title: 被调用侧看门狗放弃的一轮必须与「跑完的一轮」不同形：轮记录 stopped_mid_round=true
status: achieved
kind: criterion
goal: GOAL-914
criterion: "node --no-warnings --experimental-strip-types --input-type=module -e
  \"import fs from 'node:fs'; import os from 'node:os'; import path from
  'node:path'; import { runResidentQualityGateLoop } from
  './plugin/scripts/quality-gate-driver.ts'; const run = async (routine) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-')); const log =
  path.join(root, 'goal-round.jsonl'); await runResidentQualityGateLoop({ root,
  intervalMs: 1, once: true, maxRounds: null, roundLogFile: log, runId: 'probe',
  json: false, routines: [routine], routineWatchdogMs: 100, stopGraceMs: 0,
  controlStateRel: 'goal-control.json', kind: 'goal' }); return
  JSON.parse(fs.readFileSync(log, 'utf8').split('\\n').filter(Boolean)[0]); };
  const hang = { name: 'goal-ring', schedule: { kind: 'interval', minutes: 0 },
  run: () => new Promise(() => {}) }; const fast = { name: 'goal-ring',
  schedule: { kind: 'interval', minutes: 0 }, run: async () => [{ name:
  'goal-ring', value: { criteria: [] }, state: 'verified' }] }; const a = await
  run(hang); const b = await run(fast); if (a.stopped_mid_round !== true) {
  console.error('watchdog-abandoned round not marked stopped_mid_round: ' +
  JSON.stringify(a)); process.exit(1); } if (b.stopped_mid_round !== false) {
  console.error('completed round mis-marked as aborted: ' + JSON.stringify(b));
  process.exit(1); } console.log(JSON.stringify({ abandoned:
  a.stopped_mid_round, completed: b.stopped_mid_round }));\""
expect: 被 100ms 看门狗放弃的例程所在轮记录 stopped_mid_round=true；同一循环里正常结束的例程所在轮记录
  stopped_mid_round=false（负控制）——「没跑完」与「跑完」不再同形。
origin: "AC-945 本轮 reason=「no request-consumer reading in the last completed
  round (round 34)」与 AC-950 本轮 reason=「newest completed round FAILED: round 34 -
  routine timed out after 1800000ms (caller-side watchdog)」是同一件事的两面：round 34
  被调用侧看门狗放弃，但轮记录仍是
  stopped_mid_round:false——plugin/scripts/quality-gate-driver.ts 只对
  STOPPED_MID_ROUND 的 not-evaluated fact 置 stoppedMidRound，看门狗分支只写
  {state:'failed', reason:'routine timed out …'}；drivers.goal.staleSecs=1932 而
  running=true。⚠️ AC-950 管读侧（活性只认完成的轮），本 AC 管写侧（被放弃的轮必须在记录上与跑完的轮不同形），⛔ 不是同一条。"
activatedAt: 2026-12-07T00:33:43.897Z
statusLog:
  - at: 2026-12-07T00:33:43.897Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-07T02:50:58.872Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-07T00:33:43.897Z
---
