---
id: gap-meta-goal-record-timeout-coverage
title: AC-985 的期限覆盖门按字面 `node --test` 匹配 ⇒ 最贵的判据 AC-987（嵌套重跑全部 achieved 判据）无
  record timeoutMs，连续 9 轮被 60000ms 默认值杀掉而门仍绿
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-987
---
## Finding
AC-987 has been not-evaluated (cause: timeout) for 9 consecutive rounds while AC-985 — the guard that forbids handing a measurement to an undeclared deadline — reads pass, because its predicate matches only criteria containing the literal `node --test` and AC-987 spawns `node -e` + `bash -c` instead. The repair task that declared timeoutMs across the record set (gap-goal918-ac-record-timeoutms) is done, yet AC-987 was outside its scope for the same reason, so the coverage hole survived the repair.

本轮读数（divergences[5].repeatCount）= `8`，采于 2026-12-15T16:43:56Z，由 meta-driver 机械采集。
涉及机制关键词：`goal-record-timeout-coverage`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node -e "const fs=require('fs');const dir='goals';const f=fs.readdirSync(dir).filter(x=>x.indexOf('AC-987-')===0)[0];if(!f){console.error('carrier not evaluated — AC-987 record absent');process.exit(3)}const t=fs.readFileSync(dir+'/'+f,'utf8');const tm=(t.match(/^timeoutMs: ([0-9]+)$/m)||[])[1];const nests=/spawnSync\('bash'/.test(t)&&/goal show/.test(t);const ok=(tm!==undefined&&Number(tm)>60000)||!nests;if(!ok){console.error('AC-987 still exceeds the 60000ms gate default with no deadline of its own: timeoutMs='+JSON.stringify(tm)+' while its criterion still re-runs every achieved AC criterion through a nested spawn — 9 consecutive rounds unmeasured');process.exit(1)}console.log(JSON.stringify({timeoutMs:tm===undefined?null:Number(tm),stillNests:nests}))"` ⇒ AC-987 reaches a definite verdict instead of exit 3: either its record declares a timeoutMs above the 60000ms default it has been dying at, or the criterion stops re-running other ACs' criteria and reads goalOutcome.contradictedAchieved from the carrier directly.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `goals/AC-987-goal-918-的-goal-级结论必须点名被同一载体推翻的-achieved-ac-当前-ac-973-缺失-而不只.md`
- `goals/AC-985-goal-918-的判据集不得再把测量丢给未声明的期限-任何-spawn-node-test-的-ac-必须自带-rec.md`
- `tasks/gap-meta-goal-record-timeout-coverage.md`