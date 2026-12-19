---
id: AC-998
title: Goal-ring criteria parallelism is adopted only by a same-criteria-set
  controlled A/B
status: achieved
kind: criterion
goal: GOAL-921
criterion: "node -e \"const fs=require('fs');const
  p='.quay/goal-criteria-parallel-ab.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('control\
  -experiment carrier unavailable: '+e.message);process.exit(3)}const
  bad=[];const
  arms=Array.isArray(d.arms)?d.arms:[];if(arms.length!==2)bad.push('arms');const
  s1=arms[0]||{},s4=arms[1]||{};if(s1.n!==1)bad.push('arm_n1');if(s4.n!==4)bad.\
  push('arm_n4');if(!d.criteria_set_fingerprint||s1.criteria_set_fingerprint!==\
  d.criteria_set_fingerprint||s4.criteria_set_fingerprint!==d.criteria_set_fing\
  erprint)bad.push('fingerprint');for(const a of
  arms){if(!(a.criteria_count>0))bad.push('criteria_count');if(!(a.criteria_pha\
  se_ms>0))bad.push('phase_ms');if(!(typeof
  a.timeout_count==='number'&&a.timeout_count>=0))bad.push('timeout_count')}if(\
  !['adopt','reject','not-evaluated'].includes(d.verdict))bad.push('verdict');i\
  f(d.verdict!=='adopt'&&!(d.reason&&String(d.reason).trim()))bad.push('reason'\
  );if(d.verdict==='adopt'&&(!(s4.criteria_phase_ms<s1.criteria_phase_ms)||!(s4\
  .timeout_count<=s1.timeout_count)))bad.push('adopt_unsupported');if(bad.lengt\
  h){console.error('parallel A/B not proven:
  '+bad.join(','));process.exit(1)}console.log(JSON.stringify({verdict:d.verdic\
  t,arms:arms.map(a=>({n:a.n,ms:a.criteria_phase_ms,timeouts:a.timeout_count}))\
  }))\""
expect: 受控对照必须同判据集：两臂的 criteria_set_fingerprint 与载体顶层一致；N=1 与 N=4 各自记录
  criteria_count>0、criteria_phase_ms>0、timeout_count≥0。结论只有三种取值
  adopt/reject/not-evaluated，非 adopt 必须写非空 reason；adopt 只有在 N=4 的相位时长严格小于 N=1
  且超时条数不增加时才成立。不得用「看起来更快」代替这两条读数。
origin: 2026-12-18 复核实测：goal 判据在 goal-driver.ts:4460 的循环内逐条 `await
  gateCriterion(...)`，即串行；quay 近 196 轮 criteria 相位均 842s、最长 5,497s，均 61
  条判据（≈13.8s/条）。并行化会改变超时分布与主机负载画像，因此只能以同判据集 A/B 决定采纳或拒绝。
activatedAt: 2026-12-18T04:54:26.679Z
statusLog:
  - at: 2026-12-19T11:15:10.079Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
