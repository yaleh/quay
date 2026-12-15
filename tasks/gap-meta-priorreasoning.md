---
id: gap-meta-priorreasoning
title: architecture-review judge prompt carries U+0000 from prior-round
  reasoning, so every due round dies at spawn
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
archReviewJudgePrompt interpolates prior-round judge text (priorReasoning) and cluster labels verbatim into argv[14]; the last judged record's reasoning contains a U+0000 character, so child_process.spawn throws 'The argument args[14] must be a string without null bytes', which the driver classifies as the retryable 'no-stdout' (empty capture, one futile retry) — the last 8 architecture-review facts in .quay/quality-round.jsonl (16:28-21:52Z on 2026-12-15) are all this same failure, while drivers.quality.consecutiveFailedRounds stays at 1 because non-due rounds read verified, so the quality guard is dark and the counter cannot see it.

本轮读数（drivers.quality.lastRoundOutcome）= `"failed"`，采于 2026-12-15T21:55:08Z，由 meta-driver 机械采集。
涉及机制关键词：`priorReasoning`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e "import {archReviewJudgePrompt} from './plugin/scripts/quality-gate-driver.ts';const N=String.fromCharCode(0);const p=archReviewJudgePrompt([{clusterId:'c1',primitive:'p',files:['a.ts'],rawCount:2,label:'x'+N+'y'}],'.',[{clusterId:'p1',primitive:'p',priorVerdict:'abstract',priorRound:1,label:'l',files:['a.ts'],priorReasoning:'r'+N+'s'}]);if(p.indexOf(N)>=0){console.error('judge prompt still carries U+0000 -> spawn throws and the round fails');process.exit(1)}if(p.indexOf('c1')<0||p.indexOf('p1')<0){console.error('sanitization dropped the cluster/prior block instead of replacing the NUL');process.exit(1)}console.log('no-nul')"` ⇒ The judge prompt carries no U+0000 for NUL-bearing cluster labels or priorReasoning while still carrying both blocks, so argv[14] is spawnable and the next due round records a judge outcome instead of the spawn TypeError.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/quality-gate-driver.test.mjs`
- `tasks/gap-meta-priorreasoning.md`