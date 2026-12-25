---
id: AC-972
title: GOAL-918 的主指标载体必须由【机制】周期产出：tracked 的 throughput-ab 探针规格与 quality driver
  的例程表真正指向 plugin/scripts/throughput-ab.ts，而不是靠人手动跑「按需」脚本
status: superseded
kind: criterion
goal: GOAL-918
criterion: "node --experimental-strip-types --input-type=module -e \"import fs
  from 'node:fs';import { readProbeSpec } from
  './plugin/scripts/read-probe-spec.ts';const
  specPath='plugin/probes/throughput-ab.md';if(!fs.existsSync(specPath)){consol\
  e.error('probe spec absent: '+specPath+' (AC-972 is anchored on the tracked
  probe/code face, not .quay/config.yml)');process.exit(1)}let
  s;try{s=readProbeSpec('throughput-ab','./plugin')}catch(e){console.error('pro\
  be spec unreadable:
  '+e.message);process.exit(1)}if(!/plugin\\/scripts\\/throughput-ab\\.ts/.test\
  (s.objective)){console.error('probe spec does not name the producer
  plugin/scripts/throughput-ab.ts');process.exit(1)}console.log(JSON.stringify(\
  {probe:'throughput-ab',instrument:s.instrument,producer:'plugin/scripts/throu\
  ghput-ab.ts'}))\" && node --test
  plugin/test/throughput-ab-probe-routine.test.mjs"
expect: 生产主指标的产出者必须挂在 tracked 见证面上：plugin/probes/throughput-ab.md
  存在，readProbeSpec('throughput-ab','./plugin') 成功（instrument 已声明），正文指名
  plugin/scripts/throughput-ab.ts；并且
  plugin/test/throughput-ab-probe-routine.test.mjs 绿（该用例 import
  qualityGateRoutines(...) 断言例程表含解析到该生产者的例程，并带负控制：移开装配输入后同一断言必须红）。⛔ 不再读
  gitignored 的 .quay/config.yml；⛔ 不接受只在配置里声明而代码例程不存在。
origin: "criteria: AC-971's criterion voids the main-metric reading when
  .quay/throughput-ab.json's candidate.windowEnd is >24h old — a 24h time bomb
  with no refresher. ORIGINAL anchor (2026-12-11): the criterion read
  .quay/config.yml loop.routines, which is gitignored and therefore cannot be
  carried by any task branch. RE-ANCHORED 2026-12-12 by human ruling (option ①,
  tasks/gap-meta-call-ac-972-gitignored-quay-config-yml): the producer now
  exists in tracked code — plugin/scripts/throughput-ab-refresh-routine.ts wired
  into quality-gate-driver's routine table — and has been observed firing on the
  production carrier (.quay/quality-round.jsonl 2026-12-12T09:48:10.959Z
  action=refreshed, beforeWindowEnd 2026-12-11T19:49:17.509Z -> afterWindowEnd
  2026-12-12T09:47:32.097Z, producerExit 0; then 10:18/10:29/10:58
  action=current). The re-anchored criterion reads the tracked probe spec
  plugin/probes/throughput-ab.md and runs the assembly unit test instead of
  parsing the gitignored config. NOT a duplicate of AC-971: AC-971 detects
  staleness; this AC requires the PRODUCER and its tracked witness face."
activatedAt: 2026-12-12T09:01:48.083Z
statusLog:
  - at: 2026-12-12T09:01:48.083Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-12T12:34:00.608Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-25T03:03:12.091Z
    from: achieved
    to: superseded
    actor: goal-cli
    reason: ""
superseded-by:
  - AC-978
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-12T09:01:48.082Z
timeoutMs: 90000
---
