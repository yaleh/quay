---
id: gap-meta-metaroundstop
title: A meta round that ends with phases deferred must record WHAT requested
  the stop, so consecutive deferrals are attributable instead of anonymous
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`drivers.meta` is the only kind whose last 3 rounds are non-verified (lastRoundOutcome not-evaluated, consecutiveFailedRounds 3) while every other kind's last round is verified; each such round records the phase it stopped at and what it deferred, but not what requested the stop, so neither a human nor a driver can tell an anchor request from a CLI stop from a watchdog — the streak is unreadable by construction.

本轮读数（drivers.meta.consecutiveFailedRounds）= `3`，采于 2026-12-26T13:38:05Z，由 meta-driver 机械采集。
涉及机制关键词：`MetaRoundStop`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/quality-gate-driver-loop-watchdog.test.mjs && node --experimental-strip-types --input-type=module -e "import {runMetaRound} from './plugin/scripts/meta-driver.ts';
const base={root:process.cwd(),focus:null,noLlm:true,k:0,dryRun:true};
const sig=(r)=>{const c=new AbortController(); if(r===undefined)c.abort(); else c.abort(r); return c.signal};
const named=await runMetaRound({...base,signal:sig('anchor-kind-stop')});
const anon=await runMetaRound({...base,signal:sig(undefined)});
const bad=[];const f1=named&&named.fact,f2=anon&&anon.fact;
if(!f1){bad.push('the named-stop round returned no fact')}else{
 const s1=f1.value&&f1.value.stop;
 if(f1.state!=='not-evaluated')bad.push('named-stop fact state='+JSON.stringify(f1.state));
 if(String(f1.reason||'').indexOf('stopped-mid-round')<0)bad.push('named-stop reason lost the shared stopped-mid-round token');
 if(String(f1.reason||'').indexOf('stopped-mid-round')===0)bad.push('named-stop reason STARTS with the token, which flips the record-level stopped_mid_round flag that means the round did not finish');
 if(!s1)bad.push('named-stop fact carries no value.stop');
 else if(s1.by!=='anchor-kind-stop')bad.push('stop.by='+JSON.stringify(s1.by)+' instead of the reason the caller aborted with, so a deferred round does not name what stopped it')}
if(!f2){bad.push('the anonymous-stop round returned no fact')}else{
 const s2=f2.value&&f2.value.stop;
 if(!s2)bad.push('the anonymous-stop round carries no value.stop');
 else if(s2.by!==undefined&&s2.by!==null)bad.push('the anonymous-stop round fabricated stop.by='+JSON.stringify(s2.by)+' from a signal that carried no reason')}
if(bad.length){console.error('UNMET: '+bad.join(' | '));process.exit(1)}
console.log(JSON.stringify({named:f1.value.stop.by,anonymous:String((f2.value.stop||{}).by)}))"` ⇒ Exit 0 means: an abort carrying a reason lands verbatim as `value.stop.by` on the deferred round; an abort with no reason leaves `by` absent rather than inventing a source; and the shared STOPPED_MID_ROUND contract (present in the reason, not leading it) plus the existing stop-cooperation tests are intact.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/quality-gate-driver-loop-watchdog.test.mjs`
- `tasks/gap-meta-metaroundstop.md`