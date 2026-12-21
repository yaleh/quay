---
id: AC-1009
title: GOAL-920 的可恢复运行：生产载体所指 run 必须带 recovery 记录并证明一次中断运行被真实续跑
status: achieved
kind: criterion
goal: GOAL-920
criterion: |-
  node -e "
  const fs=require('fs'),path=require('path');
  const C='.quay/report-goal-920.json';
  let d;try{d=JSON.parse(fs.readFileSync(C,'utf8'))}catch(e){console.error('NOT-EVALUATED: carrier unreadable: '+e.message);process.exit(3)}
  if(typeof d.runId!=='string'||d.runId===''){console.error('NOT-EVALUATED: carrier declares no runId');process.exit(3)}
  const p=path.join('.quay','reports','runs',d.runId,'run.json');
  let r;try{r=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('NOT-EVALUATED: run manifest unreadable: '+e.message);process.exit(3)}
  const bad=[];
  if(r.phase!=='succeeded')bad.push('recovered run final phase='+JSON.stringify(r.phase));
  const rc=r.recovery;
  if(!rc||typeof rc!=='object'||Array.isArray(rc))bad.push('run '+r.runId+' has no recovery record — a plain succeeded run does not show a run can be recovered');
  else{
   if(rc.state!=='recovered')bad.push('recovery.state='+JSON.stringify(rc.state));
   if(!(Number.isInteger(rc.attempts)&&rc.attempts>=2))bad.push('recovery.attempts='+JSON.stringify(rc.attempts)+' (must be an integer >=2)');
   if(typeof rc.resumedFromPhase!=='string'||rc.resumedFromPhase.trim()==='')bad.push('recovery.resumedFromPhase missing/empty');
   if(!Number.isFinite(Date.parse(rc.recoveredAt)))bad.push('recovery.recoveredAt='+JSON.stringify(rc.recoveredAt)+' is not parseable');
   const ph=Array.isArray(r.phases)?r.phases.filter(x=>x&&Number.isInteger(x.attempt)&&x.attempt>=2):[];
   if(ph.length===0)bad.push('no phase carries attempt>=2 — the resumed work is not visible in the persisted manifest');
  }
  if(bad.length){console.error('UNMET: '+bad.join(' | '));process.exit(1)}
  console.log(JSON.stringify({runId:r.runId,recovery:rc}));
  "
expect: 退出 0 意味着：GOAL-920 的生产载体 `.quay/report-goal-920.json` 所指 `runId` 的
  run.json 终态 phase='succeeded'，且带有 recovery 记录：state='recovered'、attempts 是 ≥2
  的整数、resumedFromPhase 非空、recoveredAt 可解析，并且 run.phases 中至少一个 phase 的 attempt
  ≥2（续跑在持久 manifest 里可见）。普通 succeeded run（无 recovery 记录）或只有 prose 声称的恢复 ⇒ exit
  1；载体或 run manifest 缺席/不可读 ⇒ exit 3（not-evaluated，不是 pass）。本 AC
  只收退出条件⑦的「可恢复运行」；「独立语义 rubric」一半按用户裁定暂缓，不在本 AC 内。
origin: "用户 2026-12-20 明确授权「按你的建议处理」；按建议 #6 拆分 proposal task
  `gap-goal920-exit-condition5-rubric-evidence-and-recoverable-run-uncovered`：只\
  采纳「可恢复运行」一半，独立 rubric 一半暂缓另议。原提案候选 id AC-995 已被 GOAL-921 占用，按建议改 ID 为
  AC-1009。实测依据：`packages/quay/src/report/*.ts` 中 recovery/recover/resume 全
  0；`executeReportRun` 对终态 run 直接早退（report-service.ts:266-269）；run.json 无
  recovery 字段。本 AC 的 criterion 因此当前读 exit 1（UNMET），是诚实的缺口读数。"
activatedAt: 2026-12-20T03:15:20.876Z
statusLog:
  - at: 2026-12-20T10:59:32.536Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
