---
id: gap-meta-isbareassignmentcommand
title: An unpark verdict must survive the PARKED marker being removed before it
  may read `unpark-passed`
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`checkParkedOne` reports `unpark-passed` on any exit-0 declared check, so a task whose declaration merely CONFIRMS it is still parked (`grep -q '^**PARKED**' … && echo still-parked`) is published as an actionable un-park; measured this round in `.quay/needs-human-parking-recheck.json` (`reportedPassed:1`, the entry's own output is `still-parked`).

本轮读数（parking.parked.entries）= `[{"id":"gap-meta-rundraftcommitmentreadingpass","status":"needs-human","state":"unpark-passed","command":"grep -q '^\\*\\*PARKED\\*\\*' tasks/gap-meta-rundraftcommitmentreadingpass.md && echo still-parked","expectedOutput":null,"exitCode":0,"output":"still-parked\\n\\n","note":"unpark check PASSES today (exit 0) but the task is still PARKED"}]`，采于 2026-12-24T21:28:04Z，由 meta-driver 机械采集。
涉及机制关键词：`isBareAssignmentCommand`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import {checkParkedOne,readUnparkDeclaration} from './plugin/scripts/needs-human-parking-recheck.ts';const F='tasks/gap-meta-rundraftcommitmentreadingpass.md';let body=null;try{body=fs.readFileSync(F,'utf8')}catch(e){}if(body===null){console.error('NOT-EVALUATED: the subject task body is unreadable: '+F);process.exit(3)}const d=readUnparkDeclaration(body);if(!d.found||typeof d.command!=='string'||d.command.trim()===''){console.error('NOT-EVALUATED: that body declares no runnable unpark command, so this criterion has no subject — an empty subject must not read as a pass');process.exit(3)}const e=checkParkedOne('gap-meta-rundraftcommitmentreadingpass','needs-human',body,{capability:()=>({capability:'read-only',code:'injected',reasons:[]}),run:()=>({code:0,timedOut:false,output:'still-parked',error:null})});if(e.state==='unpark-passed'){console.error('UNMET: the declared check still exits 0 when the marker has been stripped (run seam pinned to exit 0 + still-parked), so the verdict cannot tell blocked from unblocked, yet checkParkedOne reports unpark-passed: '+JSON.stringify(e.note));process.exit(1)}console.log(JSON.stringify({state:e.state}))"` ⇒ A declaration that still exits 0 on a marker-stripped copy is recorded as `not-evaluated` (a check that cannot take false is not a measurement), so `entries` only ever holds un-parks that would actually clear.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/needs-human-parking-recheck.ts`
- `plugin/test/needs-human-parking-recheck.test.mjs`
- `plugin/scripts/task-file-bypass-check.ts`
- `tasks/gap-meta-isbareassignmentcommand.md`

## Evidence
- 判据（反引号内的命令由脚本从本任务体抽取后 `bash` 执行，非手抄）在任务 worktree（分支 `task/gap-meta-isbareassignmentcommand`，实现提交 `9108eb50a`，cwd = 该 worktree）实跑 ⇒ `{"state":"not-evaluated"}`、exit 0。
- 负控制（判据能取假）：把同一 worktree 的 `plugin/scripts/needs-human-parking-recheck.ts` 换回 develop 版本（其余不动）再跑同一条判据 ⇒ exit 1、`UNMET: the declared check still exits 0 when the marker has been stripped (run seam pinned to exit 0 + still-parked), so the verdict cannot tell blocked from unblocked, yet checkParkedOne reports unpark-passed: "unpark check PASSES today (exit 0) but the task is still PARKED"` ⇒ 红绿成对，不是回声。
- 修法（在既有读取器里加前置，⛔ 未新建机制、⛔ 未新增第五态）：`checkParkedOne` 铸 `unpark-passed` 之前，把任务体按「去掉每个线首 `**PARKED**` 行」写进 `fs.mkdtempSync` 临时根的 `tasks/<id>.md`，以该临时根为 cwd 用同一条命令再跑一次（同一 `runAcceptanceCapture`、同一 `timeoutMs`，声明点名 token 时 token 同样参与判定）；两次都通过才允许 pass。否则 `not-evaluated` 并在 note 里点名方向（⛔ 不记成 `unpark-still-blocked`：那是我们没有的判定，硬规则 3b）。副本仍读作 body-PARKED（剥除谓词没盖住的标记形态）⇒ `not-evaluated`，失败安全。
- ⛔ 第二次执行**不**走 `opts.run` 注入缝：若一条被 pin 成「恒 exit 0」的 seam 也能为「它扛住了标记移除」背书，宿主/测试就能铸出生产永不产生的 pass——那正是本判据钉的伪造面。注入缝仍只驱动第一半（声明的命令）。
- 生产载体（同一 worktree 实跑 `node --experimental-strip-types plugin/scripts/needs-human-parking-recheck.ts --root . --json`）⇒ `reported_passed: 0`、`counts: {"unpark-passed":0,"unpark-still-blocked":1,"no-unpark-check":2,"not-evaluated":1}`、`parked_total: 11`（一条未丢）。`gap-meta-rundraftcommitmentreadingpass` 由 `unpark-passed` 变 `not-evaluated`，note 逐字：`unpark check PASSES today but its exit 0 is not falsifiable: on a copy with every line-start **PARKED** line removed (temp root, grep -q '^\*\*PARKED\*\*' …) it exited 1 — so its exit 0 IS the still-parked state and cannot tell blocked from unblocked`。同一次读数里 `gap-meta-call-which-record-of-a-goal-ac-is-in-force-fo` 仍是 `unpark-still-blocked` ⇒ 臂没有被「永不报 pass」蒙住。
- 测试：`node --no-warnings --experimental-strip-types --test plugin/test/needs-human-parking-recheck.test.mjs` ⇒ 35/35 pass；新增 AC2(n) 同一 run 钉四臂（反转声明 ⇒ `not-evaluated` 且不进 `entries`；生产方裁定形状 ⇒ 裁定写入前 `unpark-still-blocked`、写入后 `unpark-passed`；`run` seam pinned「exit 0 + still-parked」⇒ 不得报 pass；剥除谓词只剥线首、不剥引用）。
- 旁路棘轮：临时根副本写点已在 `plugin/scripts/task-file-bypass-check.ts` 的 allowlist 具名登记（expected 1），`--gate` ⇒ `PASS: no new task-file bypass — 46 hit(s), all within the allowlist`（该文件因此并入本任务 Touches）。
- 口径说明（不改契约，只如实记录）：原 `## AC（draft）`/`## DoD（draft）` 标题在本仓库 execute→done 判据下读作 `0/0 AC checkboxes checked`（`gap-meta-rundraftcommitmentreadingpass` 已记同一缺口），故本次把标题归一为 `## Acceptance Criteria`/`## Definition of Done`——条目文本逐字未改，只换标签形式（CLAUDE.md：`（draft）` 后缀是标题标签约定，不是段落缺席）。判据 ⇒ 之后那一句描述的是「seam 被 pin 成恒 exit 0」这一具体形态（本判据实跑正是此形态，确实落 `not-evaluated`）；机制的**一般**规则是「pass 必须扛住标记移除」，所以真实命令在移除标记的副本上**失败**时同样落 `not-evaluated`。

## ADR-007 dark axis
- L_D import-graph-check: files=797 edges=2583 valueEdges=2349 valueSccs=0 typeSccs=0 reverseEdges=0（`node --experimental-strip-types plugin/scripts/import-graph-check.ts --json` 在本任务 worktree 实跑，同一仪器；本 diff 只加 `node:os` 内建与一处 temp-root 写，不新增包间依赖边，SCC 与反向边与基线同为 0）
- L_G 该轴仍暗,理由:本条只给既有读取器的 `checkParkedOne` 加一条 pass 前置（复用既有 runner / 四态 / 读数载体），不新增或迁移抽象、不合并重复实现、不改包依赖方向，archguard 的 god-package 与重复抽象读数对本 diff 无增量；worktree 内无 archguard 图快照，故不重建快照、不编造数值。
