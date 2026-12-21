---
id: gap-meta-parkedunparkstate
title: body-PARKED arm must not report a status=done task as an actionable
  unpark-passed entry
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
scanParkedUnpark selects the body-PARKED population by the line-start `**PARKED**` marker and never reads status, so a `done` task carrying a stale marker is re-reported as an actionable unpark-passed entry every round; the meta-driver has been forwarding 'a person should delete that marker' as the remedy. The fix is in the READER (which tasks the arm's actionable population covers) — ⛔ not deletion of the marker, not a status write, not re-admission to dispatch.

本轮读数（parking.parked.entries）= `[{"id":"gap-ac255-worker-kind-explicit-stop-never-resumed","status":"done","state":"unpark-passed","command":"awk '/^criterion: \\|-/{f=1;next} /^expect:/{f=0} f{sub(/^  /,\"\");print}' goals/AC-255-*.md | bash && echo unparked","expectedOutput":"unparked","exitCode":0,"output":"unparked\n\n","note":"unpark check PASSES today (exit 0, output has \"unparked\") but the task is still PARKED"}]`，采于 2026-12-21T04:44:07Z，由 meta-driver 机械采集。
涉及机制关键词：`ParkedUnparkState`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [x] `node --experimental-strip-types --input-type=module -e 'import fs from "node:fs";import os from "node:os";import path from "node:path";import {scanParkedUnpark} from "./plugin/scripts/needs-human-parking-recheck.ts";const dir=fs.mkdtempSync(path.join(os.tmpdir(),"parked-done-"));const mk=(id,status)=>["---","id: "+id,"title: probe","status: "+status,"---","","**PARKED** (2026-12-01, probe)","","## Ruled","","- **unpark 检查（只读、可直接跑）**：`grep -q Ruled tasks/"+id+".md && echo ruled` 输出 `ruled`",""].join("\n");try{fs.mkdirSync(path.join(dir,"tasks"));fs.writeFileSync(path.join(dir,"tasks/probe-done-parked.md"),mk("probe-done-parked","done"));fs.writeFileSync(path.join(dir,"tasks/probe-live-parked.md"),mk("probe-live-parked","todo"));const r=scanParkedUnpark(dir,{timeoutMs:10000});const ids=(r.entries||[]).map(e=>e.id);const bad=[];if(r.parked_total!==2)bad.push("parked_total="+r.parked_total+" — every PARKED task must stay counted, not be silently dropped");if(!ids.includes("probe-live-parked"))bad.push("the live PARKED task whose declared check passes is NOT reported — the fix must not be blanket suppression");if(ids.includes("probe-done-parked"))bad.push("a status=done task is still reported as an actionable unpark-passed entry — a terminal task can never be dispatched, so asking a person to act on it is a false signal");if(bad.length){console.error("UNMET: "+bad.join(" | "));process.exit(1)}console.log(JSON.stringify({parkedTotal:r.parked_total,entries:ids}))}finally{fs.rmSync(dir,{recursive:true,force:true})}'` ⇒ exit 0: for two PARKED tasks whose declared check passes, one at status=done and one at status=todo, parked_total is still 2 (nothing silently dropped) and entries names only the todo task — with the pre-fix reader the done task appears in entries, so the criterion can go red.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/needs-human-parking-recheck.ts`
- `plugin/test/needs-human-parking-recheck.test.mjs`
- `tasks/gap-meta-parkedunparkstate.md`

## Evidence
- 判据逐字取自本任务体（脚本抽取反引号内的命令后 `bash` 执行，非手抄），2026-12-21 在任务 worktree（`8cf29bc1`）上 ⇒ `{"parkedTotal":2,"entries":["probe-live-parked"]}`，exit 0。
- 负臂：同一条命令跑在**修前**基线（主检出 `d3f676e9` 的 `plugin/scripts/needs-human-parking-recheck.ts`）⇒ `UNMET: a status=done task is still reported as an actionable unpark-passed entry — a terminal task can never be dispatched, so asking a person to act on it is a false signal`，exit 1 ⇒ 判据能取假，不是回声。
- 真板读数（同一 worktree 实跑）：`body-PARKED — 9 task(s); unpark-passed=0; still-blocked=0; no-unpark-check=2; not-evaluated=0; terminal-marker(residue)=7`，7 条终态标记逐条具名（含本轮读数的 `gap-ac255-worker-kind-explicit-stop-never-resumed status=done`）⇒ `parked_total = tasks + terminal_markers`，没有一条被静默丢弃，也没有一条再被报成可处置项。
- 修法：仍是**同一个** `scanParkedUnpark` 读取器（⛔ 未新建并行机制、⛔ 未新建第五态）；终态由 `driver-filters.isTerminalTaskStatus`（`done`/`superseded`）判定，⛔ 不在这里再抄一份词表；`status` 读不出 ⇒ **不算终态**（硬规则 6：缺值 = 未查），仍照常评估。
- 测试：`plugin/test/needs-human-parking-recheck.test.mjs` 新增 AC2(m)（done/superseded 计数但无判定、无 entries；同一 run 里 status=todo、同一条通过判据仍被上报的负控制），并把 AC2(j) 的真板分区收紧为 `sum(counts) + terminal_markers === parked_total`。

## ADR-007 dark axis
- L_D import-graph-check: files=759 edges=2395 valueEdges=2180 valueSccs=0 typeSccs=0 reverseEdges=0（同仪器在同一棵基线上 edges=2394 valueEdges=2179 ⇒ 本 diff 恰 +1 条直接 import 边，SCC 与反向边均 0）
- L_G 该轴仍暗,理由:本任务不新增/迁移抽象、不合并重复实现，god-module 与重复抽象的存量读数对本 diff 无增量；worktree 内无 archguard 图快照，故不重建快照、不编造数值。