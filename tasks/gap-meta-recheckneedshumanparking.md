---
id: gap-meta-recheckneedshumanparking
title: needs-human 复跑器缺「AC 未全勾」判据：worker 写入的这族停放理由永远落在 no-registered-judge
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
PARKING_JUDGES 只注册了 unsatisfiableUnannotatedAc 一个判据，于是 worker 路径写入的「AC 未全勾（checked N/M）」停放理由永远归入 no-registered-judge（本轮 needs-human 9 条中 5 条在该桶，still-blocked 为 0）：即使任务体 AC 已全勾也没有任何读数上报。AC-965 的载体 gap-fleet-concurrency-resource-scan 正是这种形状——它的 `## Blocker` 记的 `- 未落地原因：AC 未全勾（checked 0/5，剩余未勾 5）`，而任务体 AC 块现在已全勾——所以它停着不动的真实原因在 human 面上不可见。

本轮读数（parking.needsHuman.counts）= `{"parking-reason-stale":1,"still-blocked":0,"no-registered-judge":5,"not-evaluated":3}`，采于 2026-12-11T20:13:31Z，由 meta-driver 机械采集。
涉及机制关键词：`recheckNeedsHumanParking`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e "import('./plugin/scripts/needs-human-parking-recheck.ts').then(m=>{const reason='- 未落地原因：AC 未全勾（checked 0/5，剩余未勾 5）——续做只需验证并勾选 AC';const j=m.PARKING_JUDGES.find(x=>reason.includes(x.token));if(!j){console.error('NO JUDGE for the worker AC-checkbox park reason');process.exit(1)}const full=['## AC','- [x] a','- [x] b'].join(String.fromCharCode(10));const part=['## AC','- [x] a','- [ ] b'].join(String.fromCharCode(10));const f=j.judge(full);const p=j.judge(part);if(!f.evaluated||f.status==='hit'||(f.hits&&f.hits.length)){console.error('fully-ticked AC block not read as clean: '+JSON.stringify(f));process.exit(1)}if(!p.evaluated||(p.status!=='hit'&&!(p.hits&&p.hits.length))){console.error('unticked AC block not read as blocking: '+JSON.stringify(p));process.exit(1)}console.log(JSON.stringify({judge:j.name}))}).catch(e=>{console.error(String(e));process.exit(1)})"` ⇒ PARKING_JUDGES 里出现一个能被真实「AC 未全勾」理由行命中的判据，且它把全勾的 AC 块读作 clean、把未勾的读作命中；于是这族停放任务的失效理由会进入 stale 上报而不是 no-registered-judge。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/needs-human-parking-recheck.ts`
- `plugin/test/needs-human-parking-recheck.test.mjs`
- `tasks/gap-meta-recheckneedshumanparking.md`