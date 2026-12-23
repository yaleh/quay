---
id: gap-meta-anti-drift-touches-check
title: AC-1045's carrier cannot create the containment witness its own criterion
  requires — authorize plugin/test/semantic-report-plane-containment.test.mjs in
  its Touches
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1045
---
## Finding
gap-goal923-transport-provenance-enforceable-ac (ready, goal_ac: AC-1045) is the task meant to make AC-1045 exit 0, but its ## Touches lists only the task file, the AC record and five code paths — no test file — while AC-1045's criterion requires plugin/test/semantic-report-plane-containment.test.mjs with four named TAP subtests and the carrier's own AC3 requires that witness's negative arms; loop.touches_relax is absent (default off), so anti-drift-touches-check hard-fails an out-of-Touches write and the AC can only stay `not-evaluated`: the authorization list omits the deliverable (the same class as the 2026-09-06 wrong-Touches impossible task). This must land before that carrier is dispatched; if it is dispatched first, the same edit is still required to re-admit it.

本轮读数（divergences）= `[{"id":"AC-1020","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: only 0 of 2 warmup workspaces is a REAL project root (declared kinds: generated-fixture,generated-fixture) — the multi-workspace reading is carried by generated fixtures, which proves the protocol CAN run, not that it ran across real workspaces","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-ac1020-coldstart-real-project-roots","status":"needs-human"}},"repeatCount":1,"lastRecommendation":"A person must rule on gap-ac1020-coldstart-real-project-roots: either declare a fixture-carried multi-workspace reading sufficient (and rescope AC-1020) or name the two real project roots to run warmup against; do not file or re-file anything and do not flip the AC.","recurrenceEvaluated":true},{"id":"AC-1045","status":"active","verdict":"not-evaluated","reason":"not-evaluated (declared): acceptance failed (exit 3) — NOT-EVALUATED: plugin/test/semantic-report-plane-containment.test.mjs absent — neither the zero-real-model arm nor the wrong-role arm is measured","kind":"not-evaluated","handler":{"kind":"none","state":"absent"},"repeatCount":7,"lastRecommendation":"Leave it not-evaluated and file nothing: the carrier already exists, is unparked and merely un-dispatched; the 6-round repeat of 'promote it' has no executor to act on it, so a 7th statement adds no information.","recurrenceEvaluated":true},{"id":"AC-1046","status":"active","verdict":"not-evaluated","reason":"not-evaluated (declared): acceptance failed (exit 3) — NOT-EVALUATED: the served-model witness ./plugin/test/semantic-report-served-model.test.mjs is absent — declared≠served and the no-silent-drop rule are asserted nowhere","kind":"not-evaluated","handler":{"kind":"none","state":"absent"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-968","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — improvement CI lower bound not > 0: {\"evaluated\":true,\"reason\":null,\"detail\":null,\"method\":\"seeded-poisson-count-bootstrap-difference-of-rates\",\"resample\":\"uniform-with-replacement-from-each-arms-landed-set\",\"assu … [truncated, 608 chars of stderr omitted] … line end 2026-12-12T17:00:00.000Z), so the interval is exclusive-arm evidence\",\"iterations\":10000,\"seed\":91820261211,\"ciLow\":-0.7859466699449769,\"ciHigh\":-0.13786960457463193,\"pointEstimate\":-0.46053730573301466}","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":81,"lastRecommendation":"File no decision (GOAL-922 is already in front of the human) and take no driver action: the human must adjudicate GOAL-922 — accept GOAL-918 not-achieved and retire/rescope it, or rule the measurement invalid naming why a recomputed -0.76 ciLow does not stand.","recurrenceEvaluated":true},{"id":"AC-973","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — guardrails not satisfied: firstLandingRate: dropped 2.36pp > 2pp","kind":"achieved-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":9,"lastRecommendation":"No filing and no driver action; the status edit (retreat AC-973 to active, or a person re-scoping the 2pp band) is a human write on the goal record and must ride the same GOAL-922 adjudication.","recurrenceEvaluated":true},{"id":"AC-974","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — point estimate below the exit condition: -28.59% < +10% (bootstrap ciLow>0 alone is not the exit condition)","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":9,"lastRecommendation":"Await GOAL-922; if the human voids the measurement instead of accepting non-achievement, that ruling has to name what makes the recomputed -26.78% invalid, otherwise AC-974 stays a true failure — no re-run, no filing.","recurrenceEvaluated":true},{"id":"AC-975","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — complexity matching not established: matched changedLines/0-50: candidate 0.1090 landed/h vs baseline 0.2778 landed/h => ratio 0.392 < 1 (the headline improvement does not hold inside this complexity stratum) | m … [truncated, 1818 chars of stderr omitted] …  1 (the headline improvement does not hold inside this complexity stratum) | matched testTier: baseline-weighted stratum ratio 0.700 is not > 1 => the improvement does not survive complexity matching on this axis","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":9,"lastRecommendation":"Await GOAL-922; do not re-run the criterion (deterministic on this carrier) and do not file — only a human ruling that re-specifies the declared strata changes what it measures.","recurrenceEvaluated":true}]`，采于 2026-12-23T00:44:54Z，由 meta-driver 机械采集。
⚠️ 机制词 `anti-drift-touches-check` 命中【已完成】任务：DIR-044-LIVE.md[done]、DIR-044.md[done]、DIR-049.md[done]、DIR-057.md[done]、DIR-070-A.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node -e 'const NL=String.fromCharCode(10);const cp=require("child_process"),fs=require("fs");const j=JSON.parse(cp.execFileSync(process.execPath,["--no-warnings","--experimental-strip-types","packages/quay/bin/quay.ts","goal","show","AC-1045","--json"],{encoding:"utf8",stdio:["ignore","pipe","ignore"]}));const crit=String(j.criterion||"");const paths=[...new Set(crit.match(new RegExp("plugin/test/[A-Za-z0-9._-]+[.]test[.]mjs","g"))||[])];if(paths.length===0){console.error("NOT-EVALUATED: AC-1045 criterion names no witness path");process.exit(3)}const body=fs.readFileSync("tasks/gap-goal923-transport-provenance-enforceable-ac.md","utf8");const i=body.indexOf(NL+"## Touches");const tail=i<0?"":body.slice(i+1);const touches=new Set(tail.split(NL).filter(l=>l.startsWith("- ")).map(l=>{const s=l.slice(2).trim();return s.endsWith(" (new)")?s.slice(0,-6).trim():s}));const missing=paths.filter(p=>!touches.has(p));if(missing.length>0){console.error("UNMET: carrier Touches does not authorize the witness its AC requires: "+missing.join(", "));process.exit(1)}console.log(JSON.stringify({witnesses:paths,authorized:true}));'` ⇒ Exit 0 only once tasks/gap-goal923-transport-provenance-enforceable-ac.md's ## Touches lists every plugin/test/*.test.mjs path that AC-1045's live criterion in the goal store names (today exactly plugin/test/semantic-report-plane-containment.test.mjs, where it exits 1); exit 3 if the AC names no witness path at all.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence

- AC（判据）实跑：改动前在同一 worktree 执行本任务 AC 段的 node -e ⇒ exit 1，stderr 逐字：`UNMET: carrier Touches does not authorize the witness its AC requires: plugin/test/semantic-report-plane-containment.test.mjs`；把该路径写入 carrier 的 ## Touches 后重跑 ⇒ exit 0，stdout `{"witnesses":["plugin/test/semantic-report-plane-containment.test.mjs"],"authorized":true}`。判据能取假（改坏即红），非恒真。
- 实现落点：`tasks/gap-goal923-transport-provenance-enforceable-ac.md` 的 ## Touches 末行新增 `- plugin/test/semantic-report-plane-containment.test.mjs (new)`，经由 Provider ABI 写入（`quay task edit --body-file ... --root <worktree>`，commit 60daaec2d，task 分支）。
- 机制核对：anti-drift-touches-check 本身工作正常（它硬失败未授权的越界写是本任务 Finding 的成因），本任务未新建并行机制，只补全 carrier 的授权清单。
- ADR-007 暗轴：本轮只改任务体的 Touches 声明，无 packages/plugin 代码变更，结构轴未重新测量。
- 该轴仍暗,理由:本轮是任务体授权清单的补全（无代码改动），L_D/L_G 结构量不变且未在本任务内测量。


## Touches
- `tasks/gap-goal923-transport-provenance-enforceable-ac.md`
- `tasks/gap-meta-anti-drift-touches-check.md`

## Blocker

**2026-12-23T01:24:36.540Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=merge-develop: Auto-merging tasks/gap-goal923-transport-provenance-enforceable-ac.md
CONFLICT (content): Merge conflict in tasks/gap-goal923-transport-provenance-enforceable-ac.md
Automatic merge failed; fix conflicts and then commit the result.
- run_id：wk-prod-anchor
- session_id：113863c3-0f9c-47d1-a02a-ca2e163b7552
