---
id: gap-meta-lastroundoutcome
title: drivers 读数必须带轮的终态：被看门狗放弃的轮与完成的轮在读数上同形（running:true 掩盖每轮被杀）
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`.quay/meta-driver-round.jsonl` 里 meta-review 的最近若干轮都是 `failed` + `routine timed out after 1800000ms (caller-side watchdog)`（其后一轮是 `readings failed: goal-store list failed`），而 `drivers` 读数只有 running/supervisorAlive/driverAlive/carrierRecords/carrierLastTs/staleSecs 七个量：被放弃的轮【自己也会写一条记录】⇒ 载体新鲜度在「轮跑完」与「轮被杀」两种世界里都很好，meta driver 每轮被杀这件事在这条读数上结构上不可见（硬规则 4b 代理量 / 3b 未评估与合格同形）。这也是为什么前几轮的复核结论从未到达任何消费者。

本轮读数（drivers.meta.running）= `true`，采于 2026-12-15T02:09:39Z，由 meta-driver 机械采集。
涉及机制关键词：`lastRoundOutcome`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e "import { collectDriverReadings } from './plugin/scripts/meta-driver.ts'; const rows = collectDriverReadings(process.cwd()); const bad = []; for (const k of ['meta','goal','worker','quality','promotion','outer']) { const r = rows.find((x) => x.kind === k); if (!r) { bad.push(k + ': missing'); continue; } if (!Object.prototype.hasOwnProperty.call(r, 'lastRoundOutcome')) bad.push(k + ': no lastRoundOutcome'); else if (![null, 'verified', 'failed', 'aborted', 'stopped-mid-round'].includes(r.lastRoundOutcome)) bad.push(k + ': unrecognized ' + JSON.stringify(r.lastRoundOutcome)); if (!Number.isInteger(r.consecutiveFailedRounds) && r.consecutiveFailedRounds !== null) bad.push(k + ': consecutiveFailedRounds is neither an integer nor null'); } if (bad.length) { console.error('drivers reading still cannot report a round terminal outcome: ' + bad.join(' | ')); process.exit(1); } console.log(JSON.stringify(rows.map((r) => ({ kind: r.kind, outcome: r.lastRoundOutcome, consecutiveFailed: r.consecutiveFailedRounds }))));"` ⇒ 每条 driver 读数都带一个三态可区分的轮终态（verified / failed / aborted / stopped-mid-round / null=未评估）与连续失败轮数；对生产载体跑出 `meta` 的终态与失败轮数，而不是只有 running:true。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/driver-carrier-readings.ts`
- `tasks/gap-meta-lastroundoutcome.md`