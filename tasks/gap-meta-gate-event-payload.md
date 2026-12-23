---
id: gap-meta-gate-event-payload
title: Goal gate events must carry the measured criterion duration
  (payload.durationMs) so AC-1050's timeoutMs calibration can read the cost it
  bounds
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1050
---
## Finding
AC-1050's criterion reads `payload.durationMs` off `.quay/gate-events.jsonl` goal events and finds it on 0 of the last 400; the duration is already measured — `goal-store-sweep.ts` computes `ms: Date.now() - t0` per AC and `acceptance-runner.ts` times the child for the cost ledger — but both goal-gate writers drop it when they build `payload`, so the AC is unsatisfiable however long it stays active.

本轮读数（divergences.AC-1050.handler）= `{"kind":"none","state":"absent"}`，采于 2026-12-23T17:01:35Z，由 meta-driver 机械采集。
涉及机制关键词：`gate-event-payload`（立案前已搜既有任务，无人认领）。

## AC
- [x] `node --experimental-strip-types --input-type=module -e 'import fs from "node:fs";import os from "node:os";import path from "node:path";import cp from "node:child_process";import {createGoalSweep} from "./packages/quay/src/core/goal-store-sweep.ts";const NL=String.fromCharCode(10);delete process.env.QUAY_GOAL_ACCEPTANCE_ACTIVE;const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gate-dur-"));const goalDir=path.join(dir,"goals");fs.mkdirSync(goalDir,{recursive:true});fs.mkdirSync(path.join(dir,".quay"),{recursive:true});const ac={id:"AC-9001",status:"active",goal:"GOAL-9000",criterion:"exit 0"};const r=await createGoalSweep({goalDir,list:()=>[ac],frozenAchievedAcs:()=>[ac]}).sweepFrozen({budget:1,minAgeMs:0,wallMs:120000});fs.writeFileSync(path.join(goalDir,"AC-9002.md"),["---","id: AC-9002","status: active","goal: GOAL-9000","criterion: exit 0","---",""].join(NL));fs.writeFileSync(path.join(goalDir,"GOAL-9000.md"),["---","id: GOAL-9000","status: active","---",""].join(NL));const g=cp.spawnSync(process.execPath,["--experimental-strip-types","packages/quay/bin/quay.ts","goal","gate","AC-9002","--root",dir,"--json"],{encoding:"utf8"});let rows=[];try{rows=fs.readFileSync(path.join(dir,".quay","gate-events.jsonl"),"utf8").trim().split(NL).filter(Boolean).map(JSON.parse).filter(x=>x.gate==="goal")}catch(e){rows=[]}const sweepRows=rows.filter(x=>x.item_id==="AC-9001");const cliRows=rows.filter(x=>x.item_id==="AC-9002");const isDur=x=>!!x&&!!x.payload&&typeof x.payload.durationMs==="number"&&x.payload.durationMs>=0;const bad=[];if(sweepRows.length!==1)bad.push("the frozen rotation recorded "+sweepRows.length+" goal event(s) for AC-9001 (ran="+JSON.stringify(r.ran)+", stoppedBy="+r.stoppedBy+")");else if(!isDur(sweepRows[0]))bad.push("the rotation event carries no numeric payload.durationMs");if(g.status!==0)bad.push("quay goal gate exited "+g.status+": "+String(g.stderr||"").slice(0,200));else if(cliRows.length!==1)bad.push("quay goal gate recorded "+cliRows.length+" goal event(s) for AC-9002");else if(!isDur(cliRows[0]))bad.push("the goal-gate event carries no numeric payload.durationMs");fs.rmSync(dir,{recursive:true,force:true});if(bad.length){console.error("UNMET: "+bad.join(" | "));process.exit(1)}console.log(JSON.stringify({sweepMs:sweepRows[0].payload.durationMs,gateMs:cliRows[0].payload.durationMs}))'` ⇒ Both goal-gate writers (the CLI `goal gate` path and the frozen rotation) append an event whose `payload.durationMs` is a non-negative number, so a declared `timeoutMs` can be calibrated against the cost it actually bounds.
  - 实跑（本任务 worktree `gap-meta-gate-event-payload`，2026-12-24）：`{"sweepMs":4.083224999999999,"gateMs":3.5985959999999864}` — exit 0（冻结轮转事件与 `quay goal gate` 事件各 1 条、均带正数 `payload.durationMs`）。
  - 取假臂：把两处 `payload.durationMs` 写入临时撤回后同命令重跑 ⇒ `UNMET: the rotation event carries no numeric payload.durationMs | the goal-gate event carries no numeric payload.durationMs`（exit 1）⇒ 判据能取假，不是恒真回声。

## DoD
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
  - 读数见 AC 条两条证据：绿时带 ms 值，撤回写入后 UNMET exit 1。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制
  - 修的是既有写者，未新建机制：`goal-store.ts`（CLI `goal gate`）、`goal-store-sweep.ts`（冻结轮转，含 capability 拒绝分支）与同族第三处 `packages/quay-native/src/mcp-server.ts` 的 MCP `goal_gate`（actor `goal-mcp`，本工作区台账已有 34 条记录）在**既有** `payload` 上补同一字段；⛔ 未新增台账/事件类型/并行判定。

## Touches
- `packages/quay/src/core/acceptance-runner.ts`
- `packages/quay/src/core/goal-store.ts`
- `packages/quay/src/core/goal-store-sweep.ts`
- `packages/quay-native/src/mcp-server.ts`
- `tasks/gap-meta-gate-event-payload.md`

## ADR-007 暗轴记录
- 该轴仍暗,理由:本 diff 只在既有三个 goal-gate 写者的 payload 上补一个已测量字段（零新模块、零新依赖边、零新文件），包/依赖图与改前相同 ⇒ 无可采的 L_D/L_G 增量读数；L_T 由 AC 条的实跑与取假臂两条读数覆盖。