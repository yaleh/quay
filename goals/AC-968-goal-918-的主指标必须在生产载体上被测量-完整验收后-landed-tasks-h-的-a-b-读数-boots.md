---
id: AC-968
title: GOAL-918 的主指标必须在生产载体上被测量：完整验收后 landed tasks/h 的 A/B 读数（bootstrap CI 下界 > 0）
status: active
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs');const
  p='.quay/throughput-ab.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('carrier
  not evaluated — unreadable throughput carrier:
  '+e.message);process.exit(3)}const
  cp=require('child_process'),pa=require('path');const absRoot=x=>typeof
  x==='string'&&x!==''?pa.resolve(x):null;const
  claimRoot=absRoot(d&&d.root);const linkOf=q=>{if(!q)return null;try{const
  gd=cp.execFileSync('git',['-C',q,'rev-parse','--path-format=absolute','--git-\
  dir'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();const
  gc=cp.execFileSync('git',['-C',q,'rev-parse','--path-format=absolute','--git-\
  common-dir'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();if(!g\
  d||!gc)return null;return
  {linked:gd!==gc,gitDir:gd,commonDir:gc}}catch(e){return null}};const
  link=linkOf(claimRoot);if(link&&link.linked){console.error('carrier not
  evaluated — branch-scoped carrier root: this carrier declares
  root='+JSON.stringify(claimRoot)+' which is a LINKED WORKTREE (git-dir
  '+JSON.stringify(link.gitDir)+' != git-common-dir
  '+JSON.stringify(link.commonDir)+'), i.e. a branch-scoped reading, not a
  workspace measurement -> re-measure at the workspace root before judging this
  carrier');process.exit(3)}const
  pb=d&&d.producerBinding,decl=pb&&pb.producerSha;const
  prodRoot=absRoot(pb&&pb.producerRoot)||claimRoot;let
  disk=null;if(prodRoot){try{const
  h=cp.execFileSync('git',['-C',prodRoot,'hash-object','plugin/scripts/throughp\
  ut-ab.ts'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();if(/^[0\
  -9a-f]{40}$/.test(h)){disk=h}}catch(e){}}if(typeof
  decl!=='string'||!/^[0-9a-f]{40}$/.test(decl)||disk===null){console.error('ca\
  rrier not evaluated — producer binding unreadable:
  producerBinding.producerSha='+JSON.stringify(decl)+', on-disk
  producer='+JSON.stringify(disk)+' at producerRoot='+JSON.stringify(prodRoot)+'
  — a carrier whose producer identity cannot be read must not be
  judged');process.exit(3)}if(decl!==disk){console.error('carrier not evaluated
  — produced by plugin/scripts/throughput-ab.ts@'+decl.slice(0,12)+' but the
  producer on disk is '+disk.slice(0,12)+' -> re-measure before judging this
  carrier');process.exit(3)}const
  b=d&&d.baseline,c=d&&d.candidate,s=d&&d.bootstrap;const ne=[];const
  bad=[];if(!b||!c||!s)ne.push('carrier lacks
  baseline/candidate/bootstrap');const num=v=>typeof
  v==='number'&&Number.isFinite(v);if(b&&!num(b.acceptedLandedTasksPerHour))ne.\
  push('baseline.acceptedLandedTasksPerHour='+JSON.stringify(b.acceptedLandedTa\
  sksPerHour)+' (a not-evaluated arm must not read as a
  pass)');if(c&&!num(c.acceptedLandedTasksPerHour))ne.push('candidate.acceptedL\
  andedTasksPerHour='+JSON.stringify(c.acceptedLandedTasksPerHour)+' (a
  not-evaluated arm must not read as a
  pass)');if(c&&(!Number.isInteger(c.landedTasks)||c.landedTasks<10))ne.push('c\
  andidate sample too small: '+c.landedTasks+' < floor 10 (the carrier declares
  candidate.evaluated='+JSON.stringify(c.evaluated)+')');if(s&&!num(s.ciLow))ne\
  .push('bootstrap.ciLow='+JSON.stringify(s.ciLow)+' (a not-evaluated bootstrap
  must not read as a pass)');if(ne.length){console.error('carrier not evaluated
  — '+ne.join(' | '));process.exit(3)}if(!(s.ciLow>0))bad.push('improvement CI
  lower bound not > 0:
  '+JSON.stringify(s));if(bad.length){console.error(bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({baseline:b.acceptedLandedTask\
  sPerHour,candidate:c.acceptedLandedTasksPerHour,ciLow:s.ciLow,landedTasks:c.l\
  andedTasks}))\""
expect: A production-carrier artifact holds both arms (frozen baseline from the
  AC-957 window and a post-change candidate window of >=10 accepted landings)
  and the bootstrap CI lower bound on the accepted-landed-tasks-per-hour
  improvement is > 0 — i.e. the goal's own main metric actually moved, not
  merely that a mechanism's unit tests are green.
origin: "Readings: GOAL-918's nine criteria (AC-957..AC-967) are all of the form
  `node --test <file>.test.mjs && quay task check <task>` — they certify a
  mechanism's tests and a carrier task's status, and none reads
  acceptedLandedTasksPerHour from a production carrier, even though the
  instrument exists (plugin/scripts/execution-throughput-profile.ts,
  `acceptedLandedTasksPerHour = distinctIds / windowHours`) and GOAL-918's title
  defines that rate as the goal's main indicator; this is hard-rule-4-推论三 (a
  task/goal whose objective is to produce a reading must carry at least one AC
  reading the production carrier, with N counted only after the implementation
  landed)."
activatedAt: 2026-12-11T02:09:32.615Z
statusLog:
  - at: 2026-12-11T02:09:32.615Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-11T02:53:22.212Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-11T03:03:03.193Z
    from: achieved
    to: active
    actor: goal-driver
    reason: "AC-967: achieved without a done goal_ac carrier
      (gap-goal918-throughput-ab-production-carrier:ready)"
  - at: 2026-12-11T03:53:16.985Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-13T01:56:17.352Z
    from: achieved
    to: active
    actor: goal-cli
    reason: phase-2 baseline refreeze (2026-12-09T17:00Z→2026-12-12T17:00Z) starts a
      fresh candidate arm (currently 2 landings, candidate.evaluated=false); the
      phase-1 achieved reading is not a phase-2 verdict.
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-13T01:56:17.352Z
timeoutMs: 90000
---
