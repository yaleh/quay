---
id: gap-meta-collectreadings
title: meta-driver 的读数看不见它自己写下的 draft 升级记录：collectReadings 只投影
  status==='active'，22 轮重复推荐因此无法变成可测的停摆
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`collectReadings` (plugin/scripts/meta-driver.ts:1570) filters goals to `status === "active"`, so the draft GOAL that the decisions carrier writes as its escalation target is invisible to every subsequent round: the loop can only re-emit the same per-AC recommendation (22 consecutive identical ones) and can never measure how long its own escalation has been unadjudicated, nor tell 'escalated, pending' from 'never escalated'.

本轮读数（divergences.AC-936.repeatCount）= `22`，采于 2026-12-04T18:24:52Z，由 meta-driver 机械采集。
⚠️ 机制词 `collectReadings` 命中【已完成】任务：gap-ac940-exit-condition-contradiction.md[done]、gap-goal-gate-timestamp-commit-flood.md[done]、gap-meta-driver-no-steering-channel-focus-unreachable.md[done]、gap-meta-readings-no-timeseries-derivation.md[done]、gap-meta-readingsdigestpartsforparking.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e "import { collectReadings, listGoalRecords } from './plugin/scripts/meta-driver.ts'; const all = await listGoalRecords(process.cwd()); const expected = all.filter((r) => String(r.id ?? '').startsWith('GOAL-') && String(r.status ?? '') === 'draft').map((r) => String(r.id)).sort(); if (expected.length === 0) { console.error('no draft goal in the production workspace — the reading would be vacuous, not passed'); process.exit(2); } const r = await collectReadings(process.cwd(), null); const d = r.draftGoals; if (!Array.isArray(d)) { console.error('readings carry no draftGoals dimension (absent is not empty)'); process.exit(1); } const got = d.map((g) => String(g?.id ?? '')).sort(); if (JSON.stringify(got) !== JSON.stringify(expected)) { console.error('draftGoals disagrees with the production goal store: ' + JSON.stringify({ expected, got })); process.exit(1); } const bad = d.filter((g) => typeof g.ageDays !== 'number' || !(g.ageDays >= 0) || g.status !== 'draft'); if (bad.length) { console.error('malformed draft-goal rows: ' + JSON.stringify(bad)); process.exit(1); } console.log(JSON.stringify({ drafts: d.length, sample: d[0] }));"` ⇒ The round readings carry a `draftGoals` dimension whose id set equals, one-for-one, the goal store's `status: draft` GOAL records, each row carrying a numeric `ageDays`; dropping, fabricating or age-less rows turn it red, and an empty production draft set reports not-evaluated (exit 2) instead of passing vacuously. The per-round age must NOT enter `readingsDigest` (only the draft id set may), or the change-detection gate goes permanently unequal.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/probes/meta-driver.md`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-collectreadings.md`