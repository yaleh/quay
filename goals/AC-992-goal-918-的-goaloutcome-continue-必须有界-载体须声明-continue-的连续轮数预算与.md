---
id: AC-992
title: GOAL-918 的 goalOutcome `continue` 必须有界：载体须声明 continue 的连续轮数预算与上限，到限仍
  continue 即视为持有态失效，而不是与「仍在测量」同形
status: achieved
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs');let
  d;try{d=JSON.parse(fs.readFileSync('.quay/throughput-ab.json','utf8'))}catch(\
  e){console.error('carrier not evaluated — unreadable throughput carrier:
  '+e.message);process.exit(3)}const
  o=d.goalOutcome;if(!o||o.evaluated!==true||typeof
  o.verdict!=='string'){console.error('carrier not evaluated — the carrier
  carries no evaluated goalOutcome
  verdict');process.exit(3)}if(o.verdict!=='continue'){console.log(JSON.stringi\
  fy({verdict:o.verdict,continueBudget:'not-required'}));process.exit(0)}const
  b=o.continueBudget;const bad=[];if(!b||typeof
  b!=='object'){bad.push('goalOutcome.verdict=continue carries no
  continueBudget: an unbounded holding verdict is indistinguishable from an
  ongoing
  measurement')}else{if(!Number.isInteger(b.maxConsecutiveRounds)||b.maxConsecu\
  tiveRounds<1)bad.push('continueBudget.maxConsecutiveRounds='+JSON.stringify(b\
  .maxConsecutiveRounds));if(!Number.isInteger(b.consecutiveRounds)||b.consecut\
  iveRounds<0)bad.push('continueBudget.consecutiveRounds='+JSON.stringify(b.con\
  secutiveRounds));if(Number.isInteger(b.consecutiveRounds)&&Number.isInteger(b\
  .maxConsecutiveRounds)&&b.consecutiveRounds>b.maxConsecutiveRounds)bad.push('\
  continue budget exhausted: '+b.consecutiveRounds+' >
  '+b.maxConsecutiveRounds+' with notMet='+JSON.stringify(o.notMet)+' — the
  carrier must record the required adjudication instead of repeating
  continue')}if(bad.length){console.error(bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({verdict:'continue',continueBu\
  dget:b}))\""
expect: 通过 ⇒ 长期 continue 不再与「仍在测量」同形：载体自带到期读数，持有态一过期就必须落处置，不能无声地一轮轮重复同一条结论。
origin: "divergences:
  AC-974.repeatCount=26、AC-975.repeatCount=26、AC-973.repeatCount=26、AC-968.repe\
  atCount=12，四者 handler.state 均为 absent；而 timeSeries 显示 goal:AC-974:verdict 仅连续
  3 轮 'fail'（阈值 8，未 crossed）——即推荐已连发 26 轮、判定条件刚转为可测负值。载体只有
  {achieved,continue,not-achieved} 三值，而 AC-981 只要求 verdict 取值在其中、AC-988 只要求该
  verdict 有消费者，没有任何 AC 给 continue 设到期或上限；draftGoals 里 GOAL-919(ageDays 3.87)
  的问法仍以裁定前的「窗口填不满」为前提。该判据今天必然失败（载体无 continueBudget），通过后持有态才有可读的到期面。"
activatedAt: 2026-12-16T22:12:31.142Z
statusLog:
  - at: 2026-12-16T22:12:31.142Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-16T22:55:51.103Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-16T22:12:31.142Z
---
