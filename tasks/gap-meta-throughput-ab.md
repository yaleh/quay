---
id: gap-meta-throughput-ab
title: throughput-ab 生产者输出 experiments 逐实验处置块（AC-976 的载体块当前无人产出）
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-976
---
## Finding
AC-976 读的 `experiments` 块没有任何生产者：`plugin/scripts/throughput-ab.ts` 会写 guardrails 与 complexity.matched，却完全不写 `experiments`；唯一关联任务是 done 且其任务体把该工作推给「另一条执行任务」，于是一条 active 的 goal AC 永远无法被任何刷新满足。

本轮读数（divergences.AC-976.reason）= `"acceptance failed (exit 1) — experiment dispositions not established: carrier has no experiments block, so an experiment that produced no supporting evidence has no recorded maintain outcome, while GOAL-918 requires it to end as maintain"`，采于 2026-12-12T12:59:02Z，由 meta-driver 机械采集。
⚠️ 机制词 `throughput-ab` 命中【已完成】任务：gap-ac972-throughput-routine-witness-anchor.md[done]、gap-goal918-complexity-matched-main-metric.md[done]、gap-goal918-exclusive-arm-window.md[done]、gap-goal918-guardrails-not-read-by-any-ac.md[done]、gap-goal918-maintain-disposition-not-read-by-any-ac.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --experimental-strip-types plugin/scripts/throughput-ab.ts --root . --out /tmp/ac976-experiments-probe.json --json --no-write 2>/dev/null | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{let d;try{d=JSON.parse(s)}catch(e){console.error('producer printed no JSON');process.exit(1)}const ex=d.experiments;if(!ex||typeof ex!=='object'||Array.isArray(ex)){console.error('producer emits no experiments block');process.exit(1)}if(ex.evaluated!==true){console.error('experiments.evaluated='+JSON.stringify(ex.evaluated)+' (not-evaluated must not read as a pass)');process.exit(1)}const expected=[];for(let n=957;n<=966;n++)expected.push('AC-'+n);const entries=Array.isArray(ex.entries)?ex.entries.filter(r=>r&&typeof r==='object'):null;if(!entries){console.error('experiments.entries is not an array');process.exit(1)}const seen={};const bad=[];for(const r of entries){if(typeof r.ac!=='string'){bad.push('entry carries no ac id');continue}if(seen[r.ac])bad.push('duplicate disposition for '+r.ac);seen[r.ac]=r}for(const ac of expected){const r=seen[ac];if(!r){bad.push('no disposition for '+ac);continue}if(r.disposition!=='adopted'&&r.disposition!=='maintain'){bad.push(ac+': disposition='+JSON.stringify(r.disposition));continue}if(r.disposition==='maintain'){const n=typeof r.reason==='string'?r.reason.split('').filter(c=>c.trim()!=='').length:0;if(n<8)bad.push(ac+': maintain without a substantive reason')}}for(const ac of Object.keys(seen))if(!expected.includes(ac))bad.push(ac+' is not one of AC-957..AC-966');if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({experiments:expected.length,adopted:expected.filter(a=>seen[a].disposition==='adopted').length}))})"` ⇒ 生产者输出的文档携带 `experiments.evaluated=true`，对 AC-957..AC-966 每条恰有一个 adopted|maintain 处置，且每条 maintain 都有实质理由（≥8 个非空白字符）—— AC-976 的判据随之从「缺块 fail-closed」变成可执行并给出真实判决，而不是靠改 AC 口径换绿。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab.test.mjs`
- `tasks/gap-meta-throughput-ab.md`