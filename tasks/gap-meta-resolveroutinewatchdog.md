---
id: gap-meta-resolveroutinewatchdog
title: "The meta-review round is killed at its flat 30-minute watchdog every
  round: wire the per-round derived bound for the meta kind and record the
  round's own cost, so the bound is calibrated against measured cost instead of
  being a literal"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`drivers.meta` has 5 consecutive non-verified rounds whose latest outcome is `stopped-mid-round`: the meta kind never passes `routineWatchdogMs` to `runResidentQualityGateLoop`, so `resolveRoutineWatchdog` falls back to `ROUTINE_WATCHDOG_MS_DEFAULT` (1800000ms, `source:"default"`); and on timeout the caller substitutes `{value:null,state:"failed",reason:"routine timed out after 1800000ms"}`, so the round records the BOUND and discards its own COST — the flat bound can never be recalibrated from its own carrier. The goal kind already wires the derived form (`goalLoopWatchdogOption`); meta has zero callers of it.

本轮读数（drivers.meta.consecutiveFailedRounds）= `5`，采于 2026-12-27T12:44:13Z，由 meta-driver 机械采集。
涉及机制关键词：`resolveRoutineWatchdog`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node -e 'const fs=require("fs");const P=".quay/meta-driver-round.jsonl";let recs=[];try{recs=fs.readFileSync(P,"utf8").trim().split("\n").filter(Boolean).map(l=>{try{return JSON.parse(l)}catch(e){return null}}).filter(r=>r&&Array.isArray(r.facts)&&r.kind===undefined)}catch(e){console.error("NOT-EVALUATED: meta round carrier unreadable: "+e.message);process.exit(3)}if(recs.length===0){console.error("NOT-EVALUATED: no meta round record in the carrier");process.exit(3)}const last=recs[recs.length-1];const w=(last.watchdogs||[])[0]||null;const bad=[];if(!w)bad.push("the round record carries no watchdogs[] reading, so the bound in force is unobservable");else{if(w.source==="default")bad.push("the meta kind still resolves its bound from the flat default (source=default, watchdogMs="+w.watchdogMs+")");if(!(typeof w.watchdogMs==="number"&&Number.isFinite(w.watchdogMs)&&w.watchdogMs>0))bad.push("watchdogMs="+JSON.stringify(w.watchdogMs)+" is not a finite positive bound")}if((last.facts||[]).some(f=>f&&f.state==="failed"&&typeof f.reason==="string"&&/routine timed out/.test(f.reason)))bad.push("the latest round was still killed at its bound");const cost=(last.facts||[]).map(f=>f&&f.value&&f.value.durationMs).filter(v=>typeof v==="number"&&Number.isFinite(v));if(cost.length===0)bad.push("the latest round records no measured cost (durationMs), so its bound cannot be calibrated against the cost it bounds");if(bad.length){console.error("UNMET: "+bad.join(" | "));process.exit(1)}const cm=Math.max.apply(null,cost);if(!(cm<=w.watchdogMs*0.6&&w.watchdogMs<=cm*4)){console.error("UNMET: measured cost "+cm+"ms is not bracketed by the bound "+w.watchdogMs+"ms (need cost <= 0.6*bound and bound <= 4*cost)");process.exit(1)}console.log(JSON.stringify({watchdog:w,costMs:cm}))'` ⇒ Green on the first meta round after the driver reloads the changed module: the bound in force is finite, no longer `source:"default"`, bracketed to 1.67x-4x the round's own measured `durationMs`, and no fact records "routine timed out". Verified red today on all three arms (default source, killed at bound, no cost recorded) against the live carrier; not fixture-satisfiable — it reads the gitignored production round carrier, so a passing run means the round really is completing under a calibrated bound rather than the bound having been widened into meaninglessness.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/meta-review-round-budget.test.mjs`
- `tasks/gap-meta-resolveroutinewatchdog.md`

## Blocker

**2026-12-27T14:34:23.429Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/3，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
