---
id: AC-952
title: 立案 ≠ 可派发：环立案的修复任务必须在有界窗口内离开 todo，滞留要被点名
status: achieved
kind: criterion
goal: GOAL-914
criterion: "node -e \"const fs=require('fs');const
  L=fs.readFileSync('.quay/goal-filing.jsonl','utf8').split('\\n').filter(Boole\
  an).map(s=>{try{return JSON.parse(s)}catch(e){return
  null}}).filter(Boolean);const filed=L.filter(r=>r.state==='filed'&&typeof
  r.taskId==='string'&&r.taskId);if(filed.length<1){console.error('no filed rows
  to judge');process.exit(2)}const now=Date.now();const
  bounded=filed.filter(r=>{const t=Date.parse(r.at);return
  Number.isFinite(t)&&(now-t)>48*3600*1000});if(bounded.length<1){console.error\
  ('no filed row older than 48h: dispatchability not yet
  judgeable');process.exit(2)}const stranded=bounded.filter(r=>{const
  f='tasks/'+r.taskId+'.md';if(!fs.existsSync(f))return true;const
  t=fs.readFileSync(f,'utf8');if(/^\\*\\*PARKED\\*\\*/m.test(t))return
  false;if(/^status:\\s*(done|ready|needs-human|superseded|active)\\s*$/m.test(\
  t))return false;return true});if(stranded.length>0){console.error('goal-filed
  work never became dispatchable:
  '+JSON.stringify(stranded.map(r=>r.taskId)));process.exit(1)}console.log(JSON\
  .stringify({filed:filed.length,judged:bounded.length,stranded:0}))\""
expect: 每条存在超过 48h 的 goal-filing `filed` 行，其 taskId 对应任务必须已不在
  todo（done/ready/needs-human/superseded/active，或带人行首 PARKED 标记）；否则打印滞留清单 exit
  1；不足一条 48h 以上的 filed 行时 exit 2（未评估），⛔ 不落成「零滞留」。
origin: '`.quay/goal-filing.jsonl` 的 21 条 `filed` 行里，有 5 条在 1–3 天后仍是
  todo：gap-ac271-dist-publish-scratch-branch-outlives-its-build、gap-ac349-forwarding-clause-survived-shim-deletion、gap-ac911-loaded-version-third-src-root-shim、gap-ac350-criterion-stale-serve-split-paths、gap-ac255-worker-kind-explicit-stop-never-resumed；同窗读数
  syncHealth.lastDocToDevelop="refused"、notFfBehind=79、semanticResolved=0。AC-934
  只判「filed 终态存在」，GOAL-914 没有任何 AC 判「filed
  之后能不能被派发」，于是环立了修复却什么都没发生这件事在读数面上完全不可见。'
activatedAt: 2026-12-07T03:08:43.607Z
statusLog:
  - at: 2026-12-07T03:08:43.607Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-07T03:14:46.976Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-07T03:08:43.607Z
---
