---
id: gap-meta-meta-parking-readings
title: "meta parking reading: parkedTotal must reconcile with the four-state
  counts (terminal-marker residue is invisible)"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
The meta driver's parking reading projects parkedTotal (9) and the four-state counts (unpark-passed 0 / unpark-still-blocked 0 / no-unpark-check 2 / not-evaluated 0) but drops the carrier's terminal_markers population (7 PARKED residues on done/superseded tasks), so the handed reading cannot reconcile its own total and 'not-evaluated: 0' reads as 'all 9 were judged'.

本轮读数（parking.parked.parkedTotal）= `9`，采于 2026-12-21T13:01:46Z，由 meta-driver 机械采集。
⚠️ 机制词 `meta-parking-readings` 命中【已完成】任务：gap-meta-cost-decomposition.md[done]、gap-routine-architecture-analysis-god-module-meta-driver-6071-lines.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node --experimental-strip-types --no-warnings --input-type=module -e 'import fs from "node:fs";import os from "node:os";import path from "node:path";import {collectParkingReadings} from "./plugin/scripts/meta-parking-readings.ts";const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"park-proj-")));const at=new Date().toISOString();const zero={};for(const k of ["parking-reason-stale","still-blocked","no-registered-judge","not-evaluated"]){zero[k]=0}const carrier={at,root:dir,evaluated:true,reason:null,needs_human_total:0,reported_stale:0,counts:zero,stale:[],tasks:[],parked:{at,root:dir,evaluated:true,reason:null,parked_total:4,reported_passed:0,timeout_ms:1,counts:{"unpark-passed":0,"unpark-still-blocked":0,"no-unpark-check":2,"not-evaluated":0},entries:[],tasks:[],terminal_markers:[{id:"residue-done-a",status:"done"},{id:"residue-superseded-b",status:"superseded"}]}};fs.mkdirSync(path.join(dir,".quay"));fs.writeFileSync(path.join(dir,".quay","needs-human-parking-recheck.json"),JSON.stringify(carrier));let r;try{r=collectParkingReadings(dir,{allowScan:false})}catch(e){console.error("NOT-EVALUATED: reading failed: "+e.message);process.exit(3)}finally{fs.rmSync(dir,{recursive:true,force:true})}const p=r.parked;if(!p||p.evaluated!==true){console.error("NOT-EVALUATED: parked arm not evaluated: "+JSON.stringify(p&&p.reason));process.exit(3)}if(!p.counts||!Number.isInteger(p.parkedTotal)){console.error("NOT-EVALUATED: projection carries no counts/parkedTotal");process.exit(3)}const sum=Object.values(p.counts).reduce((a,b)=>a+b,0);const blob=JSON.stringify(p);const missing=["residue-done-a","residue-superseded-b"].filter(id=>blob.indexOf(id)<0);const bad=[];if(missing.length===0){if(p.parkedTotal!==sum+2)bad.push("the projection names the terminal population but parkedTotal="+p.parkedTotal+" != four-state sum "+sum+" + 2 terminal markers")}else{if(p.parkedTotal!==sum)bad.push("parkedTotal="+p.parkedTotal+" is neither the four-state sum "+sum+" plus the 2 terminal markers NOR the sum alone: the "+missing.length+" unnamed task(s) are invisible while not-evaluated="+p.counts["not-evaluated"]+" reads as nothing left unjudged")}if(p.counts["not-evaluated"]!==0)bad.push("the fix folded residue into not-evaluated="+p.counts["not-evaluated"]+" instead of naming it");if(bad.length){console.error("UNMET: "+bad.join(" | "));process.exit(1)}console.log(JSON.stringify({parkedTotal:p.parkedTotal,counts:p.counts,terminalNamed:missing.length===0}))'` ⇒ Exit 0 = for a carrier whose parked arm reports parked_total 4, four-state counts summing to 2, and 2 terminal markers, the projected parked reading either names both residue task ids while keeping parkedTotal = sum(counts) + 2, or excludes them from parkedTotal (parkedTotal = 2). Exit 1 with the unaccounted tasks named; exit 3 only if the reading cannot be taken at all.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## ADR-007 dark axis
- 该轴仍暗,理由:本次改动只给停放读数补一个投影字段（terminalMarkers）及其读取/对账，类型取自本文件早已 import 的同一模块——新增 0 条模块 import 边、0 个新运行期依赖、未改变包依赖结构或重复抽象分布，L_D/L_G 的依赖结构读数对这次改动没有判别力，本任务未取这两个轴的测量。

## Verification
- AC（生产实现，命令逐字取自本任务 AC 行）：exit 0，输出 `{"parkedTotal":4,"counts":{"unpark-passed":0,"unpark-still-blocked":0,"no-unpark-check":2,"not-evaluated":0},"terminalNamed":true}`。
- 负控（把 `git show develop:plugin/scripts/meta-parking-readings.ts` 覆盖回工作树后重跑同一条命令）：exit 1，`UNMET: parkedTotal=4 is neither the four-state sum 2 plus the 2 terminal markers NOR the sum alone: the 2 unnamed task(s) are invisible while not-evaluated=0 reads as nothing left unjudged` ⇒ 判据能取假。恢复后重跑 exit 0。
- `node --test plugin/test/meta-parking-readings.test.mjs` ⇒ 5/5 pass（正臂 + 缺维/不可读/不对账三条负控 + live-scan 兄弟实例）。
- `node --test plugin/test/meta-driver.test.mjs` ⇒ 231/231 pass（载体夹具补齐 terminal_markers 后不回归）。
## Touches
- `plugin/scripts/meta-parking-readings.ts`
- `plugin/test/meta-parking-readings.test.mjs`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-meta-parking-readings.md`
