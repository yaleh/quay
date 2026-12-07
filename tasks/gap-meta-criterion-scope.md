---
id: gap-meta-criterion-scope
title: AC-942 的判据把「任意 goal_ac 的 PARKED 任务」当红灯，应收窄为 GOAL-914 自己的 AC 链
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
AC-942 (status achieved) has been red for 11 consecutive rounds because its criterion matches `goal_ac: AC-…` on ANY parked task; the sole reddening task is `gap-ac255-worker-kind-explicit-stop-never-resumed` (`goal_ac: AC-255`, another goal's stale PARKED marker whose unpark check already exits 0), which GOAL-914 cannot move.

本轮读数（divergences）= `[{"id":"AC-936","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — no goal-requests ledger","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":23,"lastRecommendation":"No machine action and no re-filing — a goal-request submitter inside the loop would settle GOAL-915 by machine. The executor is the human adjudicating draft GOAL-915 (activate it, optionally exercising its one human-run request, or supersede it together with AC-936); GOAL-916 should be retired rather than activated because its stopped-driver premise is no longer live.","recurrenceEvaluated":true},{"id":"AC-942","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — (node:3504924) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///data/home/yale/work/quay/plugin/scripts/needs-human-parking-recheck.ts is not specified and it doesn't parse as CommonJS. Reparsing as ES module because module syntax was detected. This incurs a performance overhead. To eliminate this warning, add \"type\": \"module\" to /data/home/yale/work/quay/package.json. (Use `node --trace-warnings ...` to show w … [truncated, 561 chars of stderr omitted]","kind":"achieved-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":4,"lastRecommendation":"A human/manager should remove the now-stale PARKED marker from `gap-ac255-worker-kind-explicit-stop-never-resumed` (that is a person's declaration, not an autoDrive); separately, AC-942's criterion should be re-scoped to GOAL-914's own AC ids so an out-of-goal parked task cannot red a GOAL-914 AC — until then its red should be read as out-of-scope noise, not as GOAL-914 regressing.","recurrenceEvaluated":true}]`，采于 2026-12-07T09:27:35Z，由 meta-driver 机械采集。
涉及机制关键词：`criterion-scope`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node -e "const fs=require('fs'),os=require('os'),path=require('path'),cp=require('child_process');const ws=process.cwd();const BT=String.fromCharCode(96);const gate=(root)=>{const r=cp.spawnSync('node',['--experimental-strip-types',path.join(ws,'packages/quay/src/core/goal-store.ts'),'gate','AC-942','--root',root,'--dry-run'],{cwd:root,encoding:'utf8'});return r.status};const mk=(ac)=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'ac942-'));fs.cpSync(path.join(ws,'goals'),path.join(d,'goals'),{recursive:true});fs.symlinkSync(path.join(ws,'plugin'),path.join(d,'plugin'));fs.symlinkSync(path.join(ws,'packages'),path.join(d,'packages'));fs.mkdirSync(path.join(d,'tasks'));const body=['---','id: __probe-ac942','title: AC-942 scope probe','status: ready','goal_ac: '+ac,'---','','**PARKED**（probe）','','- **unpark 检查（只读、可直接跑）**：'+BT+'echo unparked'+BT+' —— 输出 '+BT+'unparked'+BT,''].join('\n');fs.writeFileSync(path.join(d,'tasks','__probe-ac942.md'),body);return d};const own=mk('AC-936');const other=mk('AC-255');let code=0;try{if(gate('.')!==0){console.error('production arm: AC-942 is red in this workspace');code=1}else if(gate(other)!==0){console.error('foreign-goal arm: AC-942 reds on a parked task tied to another goal');code=1}else if(gate(own)===0){console.error('own-goal arm: AC-942 no longer reds on a parked task tied to GOAL-914');code=1}else{console.log(JSON.stringify({production:'pass',foreignGoal:'pass',ownGoal:'caught'}))}}finally{fs.rmSync(own,{recursive:true,force:true});fs.rmSync(other,{recursive:true,force:true})}process.exit(code)"` ⇒ AC-942 passes in the real workspace, no longer reds on a parked task tied to another goal's AC, and still reds on a parked task whose `goal_ac` is one of GOAL-914's own AC ids.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Execution
- 收窄的是**既有机制**：`goals/AC-942-goal-914-的立案任务链不得停在一条-unpark-检查已通过却仍是-parked-的任务后面.md` 的 `criterion`，由「任意带 `goal_ac` 的 parked 任务」改为「`goal_ac` 属于 AC-942 自身 owner goal 的 AC 链」。owner 从 `goals/AC-942-*.md` 的 `goal:` 读出（当前 GOAL-914，18 条 AC），⛔ 不硬编码。只读 `goals/` frontmatter，未新建机制。
- AC 判据实跑（worktree `gap-meta-criterion-scope`，2026-12-07）：`{"production":"pass","foreignGoal":"pass","ownGoal":"caught"}`（exit 0）。
- 取假负控制：临时 root 中把 `&&own.has(m[1])` 去掉（恢复旧口径）后重跑同一 foreign-goal 探针 ⇒ gate exit 1 / verdict fail；未改动时 exit 0 / verdict pass。

该轴仍暗,理由:本次仅收窄一条 goal AC 判据的匹配范围，未新增或移动模块、未改 packages/ 与 plugin/ 结构，无新的依赖/包结构读数。

## Touches
- `goals/AC-942-goal-914-的立案任务链不得停在一条-unpark-检查已通过却仍是-parked-的任务后面.md`
- `tasks/gap-meta-criterion-scope.md`