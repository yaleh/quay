---
id: gap-meta-validatedocument
title: AC-1007 criterion must honour report validate's three-valued exit
  contract (exit 1 = UNMET, exit 3 = NOT-EVALUATED)
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1007
---
## Finding
goals/AC-1007's criterion funnels every nonzero `report validate --json` exit into NOT-EVALUATED; exit 1 means state=ok/evaluated=false (a readable report that definitively fails validation), so a definitive negative has been reported as "unmeasurable" for 44 consecutive rounds and GOAL-920's report failure stays invisible.

本轮读数（divergences）= `[{"id":"AC-1007","status":"active","verdict":"not-evaluated","reason":"not-evaluated (declared): acceptance failed (exit 3) — NOT-EVALUATED: report validate --json exit 1","kind":"not-evaluated","handler":{"kind":"none","state":"absent"},"repeatCount":13,"lastRecommendation":"A person/author must edit goals/AC-1007-….md's criterion to emit doc.reason and map a definitively-invalid report to UNMET (exit 1), keeping exit 3 only for unreadable/absent. Not a worker task: the task that authored this criterion (gap-goal920-carrier-namespace-and-stale-reading) is done, so today nothing owns the mapping.","recurrenceEvaluated":true}]`（节选；其余同批 divergences 见任务原文存档），采于 2026-12-20T21:46:38Z，由 meta-driver 机械采集。
⚠️ 机制词 `ValidateDocument` 命中【已完成】任务：gap-report-carrier-four-states-block-and-surface-witness.md[done]——问题仍在而任务已 done ⇒ 已查：那个任务管的是退出条件③的 `states` 块（另一条子句），不是本条退出码映射 ⇒ 本任务修的是**已有机制本身**，未新造并行机制。

## AC（draft）
- [x] `node -e 'const cp=require("child_process");const run=(a)=>cp.spawnSync(process.execPath,a,{encoding:"utf8",maxBuffer:67108864});const v=run(["--experimental-strip-types","packages/quay/bin/quay.ts","report","validate","--json"]);let V=null;try{V=JSON.parse(v.stdout)}catch(e){console.error("NOT-EVALUATED: report validate --json unparseable");process.exit(3)}const g=run(["--experimental-strip-types","packages/quay/bin/quay.ts","goal","show","AC-1007","--json","--root","."]);let crit=null;try{crit=JSON.parse(g.stdout).criterion}catch(e){console.error("NOT-EVALUATED: goal show AC-1007 --json unparseable");process.exit(3)}const r=cp.spawnSync("bash",["-c",crit],{encoding:"utf8",maxBuffer:67108864});if(V.state==="ok"&&V.evaluated===false&&r.status===3){console.error("AC-1007 criterion reports NOT-EVALUATED (exit 3) for a READABLE report that validate definitively rejects (state=ok, evaluated=false) - the criterion cannot take the false value");process.exit(1)}console.log(JSON.stringify({validateExit:v.status,validateState:V.state,evaluated:V.evaluated,criterionExit:r.status}))'` ⇒ Running AC-1007's criterion while `report validate --json` returns a parseable state=ok/evaluated=false verdict exits 1 (UNMET) or 0, never 3 — so a definitively rejected report is reported as a failure instead of as unmeasurable.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
判据在**生产工作区**（`/data/home/yale/work/quay`，`report validate --json` = exit 1 / state=ok / evaluated=false /
reason「the report was built under a different contract version than this code」/ freshness=stale）上前后对照：

- BEFORE（develop 上的旧判据）：`criterionExit=3`，stderr `NOT-EVALUATED: report validate --json exit 1`
  —— 一个确定性的否定被报成「不可测量」。
- AFTER（本任务修好的判据）：`criterionExit=1`，stderr
  `UNMET: report validate --json exit 1: the report is READABLE and validate definitively rejects it (state=ok, evaluated=false) — the report was built under a different contract version than this code`
  —— 否定如实成为 UNMET，且 validate 的 `reason` 被带进 stderr。
- 判据能取假：同一环境里跑**未修改**的旧判据，任务 AC 脚本因此红（`AC_EXIT=1`，报「the criterion cannot take the
  false value」）；修好后同一脚本 `AC_EXIT=0`（`{"validateExit":1,"validateState":"ok","evaluated":false,"criterionExit":1}`）。

修的是已有机制（`goals/AC-1007-….md` 的判据本身），未新增并行机制；`packages/quay/src/cli/report.ts:647`
的三值退出契约（evaluated⇒0 / state=ok 且 evaluated=false⇒1 / state≠ok⇒3）本来就是对的，只是判据没照它映射。
被点名的 done 任务 `gap-report-carrier-four-states-block-and-surface-witness` 管的是退出条件③的 `states` 块（另一条子句），
不是这条退出码映射，故不冲突。

## ADR-007 暗轴
- L_D 该轴仍暗,理由:本次改动只重写 goals/AC-1007 判据的退出码映射（文档载体），不改变 packages/ 任何依赖边

## Touches
- `goals/AC-1007-goal-920-冻结后的旧报告必须保留并读为-stale-且一份报告只能使用单一完整-extraction-命名空间.md`
- `tasks/gap-meta-validatedocument.md`
