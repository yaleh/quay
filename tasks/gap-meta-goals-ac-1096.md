---
id: gap-meta-goals-ac-1096
title: AC-1096's criterion judges the `achieved` population that contains
  itself, so it recurses and can never return a verdict
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1096
---
## Finding
AC-1096 enumerates every GOAL-931 AC whose status is `achieved` and runs each one's criterion; the moment AC-1096 itself flipped to `achieved` it entered its own population, so the round's gate call spawns itself unboundedly and is SIGKILLed at 75000ms (= its 60000ms default inner bound + 15000ms driver grace) — an `achieved` record that is permanently unmeasurable, and one that is an instance of the very invariant it asserts.

本轮读数（divergences）= `[{"id":"AC-1020","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: only 0 of 2 warmup workspaces is a REAL project root (declared kinds: generated-fixture,generated-fixture) — the multi-workspace reading is carried by generated fixtures, which proves the protocol CAN run, not that it ran across real workspaces","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-928","subjectGoal":"GOAL-920"}},"repeatCount":2,"lastRecommendation":"No task and no re-measurement: the ruling on GOAL-928 is the whole of it — either accept fixture-protocol evidence and re-scope AC-1020, or keep the real-root clause and dispatch a carrier that runs the warmup against ≥2 real project checkouts. Until that ruling lands, AC-1020 will keep reading fail by construction.","recurrenceEvaluated":true},{"id":"AC-1068","status":"achieved","verdict":"not-evaluated","reason":"gate spawn error: spawn timeout after 30000ms (SIGKILL): /data/home/yale/.nvm/versions/node/v24.21.0/bin/node","kind":"not-evaluated","handler":{"kind":"none","state":"absent"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1096","status":"achieved","verdict":"not-evaluated","reason":"gate spawn error: spawn timeout after 75000ms (SIGKILL): /data/home/yale/.nvm/versions/node/v24.21.0/bin/node","kind":"not-evaluated","handler":{"kind":"none","state":"absent"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-968","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — improvement CI lower bound not > 0: {\"evaluated\":true,\"reason\":null,\"detail\":null,\"method\":\"seeded-poisson-count-bootstrap-difference-of-rates\",\"resample\":\"uniform-with-replacement-from-each-arms-landed-set\",\"assu … [truncated, 608 chars of stderr omitted] … line end 2026-12-12T17:00:00.000Z), so the interval is exclusive-arm evidence\",\"iterations\":10000,\"seed\":91820261211,\"ciLow\":-0.7797964004827433,\"ciHigh\":-0.16250025738623486,\"pointEstimate\":-0.46726242658830475}","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":2,"lastRecommendation":"No pipeline action and no per-AC repetition: AC-968/973/974/975 are one pending ruling, GOAL-922, and nothing in this round's readings (drivers all running, sync `ok`, no unparking, no meta records) changes what that ruling has to decide — accept not-achieved and retire/re-scope GOAL-918, or rule the measurement invalid. The only queue housekeeping worth a human's minute is closing GOAL-919 as overtaken by GOAL-922 rather than adjudicating it separately.","recurrenceEvaluated":true},{"id":"AC-973","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — guardrails not satisfied: firstLandingRate: dropped 3.69pp > 2pp","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-974","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — point estimate below the exit condition: -29.00% < +10% (bootstrap ciLow>0 alone is not the exit condition)","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-975","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — complexity matching not established: matched changedLines/0-50: candidate 0.1120 landed/h vs baseline 0.2778 landed/h => ratio 0.403 < 1 (the headline improvement does not hold inside this complexity stratum) | m … [truncated, 1818 chars of stderr omitted] …  1 (the headline improvement does not hold inside this complexity stratum) | matched testTier: baseline-weighted stratum ratio 0.712 is not > 1 => the improvement does not survive complexity matching on this axis","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true}]`，采于 2026-12-28T18:08:28Z，由 meta-driver 机械采集。
涉及机制关键词：`goals/AC-1096`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node -e "const cp=require('child_process');const g=cp.spawnSync(process.execPath,['--no-warnings','--experimental-strip-types','packages/quay/bin/quay.ts','goal','show','AC-1096','--json','--root',process.cwd()],{encoding:'utf8',maxBuffer:67108864});let c=null;try{c=JSON.parse(g.stdout).criterion}catch(e){}if(typeof c!=='string'||c.trim()===''){console.error('NOT-EVALUATED: AC-1096 criterion unreadable from the store (exit '+g.status+')');process.exit(3)}const r=cp.spawnSync('sh',['-c',c],{encoding:'utf8',maxBuffer:67108864,timeout:45000});if(r.status===null){console.error('UNMET: AC-1096 criterion still does not terminate within 45000ms — it selects its own record and recurses');process.exit(1)}console.log(JSON.stringify({terminated:true,exit:r.status}))"` ⇒ The store's AC-1096 criterion terminates under a 45s bound instead of being killed; only a kill (spawnSync status null) is the unresolved defect, so any of exit 0/1/3 counts — the fix may make the criterion stricter/looser about the other ACs, but it must stop judging its own record.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence（2026-12-29，本 worktree 逐条实跑；逐字输出见 `.quay/ac1096-probe/EVIDENCE.md`）

- 真实入口（不是手搓 harness）：`quay goal gate AC-1096 --root <worktree>` → `verdict: pass`、`durationMs: 20361.1`、exit 0、wall 20.8s。同一条 gate 调用在修前正是被 75000ms SIGKILL 的那条。
- 本任务 AC 的逐字命令（从本文件抽出的 `node -e "…"`，未改写）→ `{"terminated":true,"exit":0}`，wall 21.1s，在 45s 界内返回**真实裁决**（不是被杀）。
- 判据自身读数：`{"population":9,"judged":8,"refuted":0,"notEvaluated":0,"excluded":1,"selfExcluded":"AC-1096","goal":"GOAL-931","wallBudgetMs":38000}` —— 9 条 achieved GOAL-931 记录里它判了 8 条、把**自己**记进 excluded。（早先同根测得 population 8 / judged 7 / 11.3s；AC-1095 翻 achieved 后 population 增长，据此把墙钟预算 30000→38000ms 并**重跑了下述每条臂**。）
- 负控制（每条只改坏一处；根目录由 `.quay/ac1096-probe/controls/build.mjs` 生成，都是隔离的假 goal store）：
  ① 一条 achieved 但 `exit 1` 的 meter ⇒ exit 1，点名 `AC-9001 exits 1`；同时 `active` 的 AC 与属于别的 GOAL 的 AC 都没进 population（population=2）。
  ② 自记录臂：id 恰为 `AC-1096`、判据为 `exit 7` 的记录 ⇒ 被 SELF 排除，`exit 7` 从未执行（若排除失效即为 exit 1）。
  ③ marker 臂：拿判据文本本身当另一条记录的判据 ⇒ 被 `ACHIEVEDINVARIANTSELF` 排除（copy 到别的记录也自排除；id 硬编码做不到这点）。
  ④ 预算臂（正）：一个 `sleep 60` 子 meter ⇒ exit 3 @15.3s，点名「killed at the 15000ms per-child bound」——报告，不是被杀。
  ⑤ 预算臂（负）：同一根把两个界用正则抬到 200000（`build.mjs` 若抬不动就拒绝产出，避免空转控制）⇒ `status:null` @45046ms，被界杀死且无裁决 = 修前的形态。预算这一条不是装饰。
- 结论：在管的是**这一条记录自己的判据**（goal store 单一正本），就地修它；⛔ 未新建脚本、检查器或并行机制，marker token 复用 AC-1072 已经立过的那个。

## 暗轴（ADR-007）

- L_G：该轴仍暗,理由:本任务只改 `goals/AC-1096` 这一条判据记录（重写其 `node -e` 判据文本、`expect`、`origin` 并声明 `timeoutMs`）与任务体，不新增、移动或删除任何模块或 import 边，L_D/L_G 没有可测对象，故两轴仍暗而不是读数为零（同形前例：`tasks/gap-meta-achievedinvariantself.md`）

## Touches
- `goals/AC-1096-no-goal-931-ac-recorded-achieved-may-be-refuted-by-its-own-c.md`
- `tasks/gap-meta-goals-ac-1096.md`