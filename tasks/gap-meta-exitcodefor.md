---
id: gap-meta-exitcodefor
title: check.mjs must map NOT-EVALUATED to exit 3 so the goal gate reads an
  unmeasured claim as not-evaluated, not as a violated requirement
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1123
---
## Finding
experiments/progress-path-repair/check.mjs declares EXIT.NOT_EVALUATED = 2 (line 64, exitCodeFor at 2461), but the goal gate resolves only exit 3 as not-evaluated, so AC-1118/1119/1120/1121 are recorded as violated ACs at (exit 2) with 'RESULT NOT-EVALUATED' in their own output; AC-1123 (active) has no carrier task at all.

本轮读数（divergences.AC-1123.reason）= `"acceptance failed (exit 1) — replay reports NOT-EVALUATED but exits 2 — the goal gate resolves only exit 3 as not-evaluated, so an unmeasured claim is recorded as a violated requirement | counterfactual reports NOT-EVALUATED but exits 2 — the … [truncated, 649 chars of stderr omitted] … sured claim is recorded as a violated requirement | conclusion reports NOT-EVALUATED but exits 2 — the goal gate resolves only exit 3 as not-evaluated, so an unmeasured claim is recorded as a violated requirement"`，采于 2026-12-31T19:38:31Z，由 meta-driver 机械采集。
⚠️ 机制词 `exitCodeFor` 命中【已完成】任务：gap-goal927-branch-model-acceptance-carrier.md[done]、gap-goal927-meter-not-evaluated-exit3.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node -e "const cp=require('child_process');const claims=['corpus','replay','counterfactual','evaluation','conclusion'];const bad=[];for(const c of claims){const r=cp.spawnSync(process.execPath,['experiments/progress-path-repair/check.mjs','--claim',c],{encoding:'utf8',maxBuffer:67108864,timeout:300000});const out=String(r.stdout||'')+String(r.stderr||'');if(r.status===null){bad.push(c+': no exit status (killed or not started)');continue}if(out.indexOf('NOT-EVALUATED')>=0&&r.status!==3){bad.push(c+' prints NOT-EVALUATED but exits '+r.status+' — the goal gate reads only exit 3 as not-evaluated, so an unmeasured claim is recorded as a violated requirement');continue}if([0,1,2,3].indexOf(r.status)<0){bad.push(c+': exit '+r.status+' is outside the exit vocabulary {0,1,2,3}')}}if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({claims:claims.length,notEvaluatedMapsTo3:true}))"` ⇒ Every claim exits 3 when its own state is NOT-EVALUATED (0 = evidence PASS, 1 = RED, 2 = usage only), so the gate and the meter share one vocabulary and AC-1118..1121 stop reading as violated while unmeasured.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `experiments/progress-path-repair/check.mjs`
- `tasks/gap-meta-exitcodefor.md`