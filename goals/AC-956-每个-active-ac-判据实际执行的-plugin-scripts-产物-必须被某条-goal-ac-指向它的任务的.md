---
id: AC-956
title: "每个 active AC 判据实际执行的 plugin/scripts 产物，必须被某条 goal_ac 指向它的任务的 ## Touches 授权"
status: achieved
kind: criterion
goal: GOAL-917
criterion: |
  node -e 'const fs=require("fs"),cp=require("child_process");const run=(a)=>JSON.parse(cp.execFileSync(process.execPath,["--experimental-strip-types","packages/quay/bin/quay.ts",...a],{encoding:"utf8",stdio:["ignore","pipe","ignore"]}));const recs=run(["goal","list","--goal","GOAL-917","--json","--root","."]);const subj=recs.filter(r=>r.status!=="superseded"&&/plugin\\?\/scripts\\?\/[A-Za-z0-9._-]+\.(?:sh|ts)/.test(r.criterion||""));if(!subj.length){console.error("CAUSE=no-subject — no non-superseded GOAL-917 AC criterion names a plugin/scripts artifact");process.exit(2)}const tasks=fs.readdirSync("tasks").filter(f=>f.endsWith(".md")).map(f=>({f,t:fs.readFileSync("tasks/"+f,"utf8")}));const bad=[],paths=[];for(const r of subj){const ps=[...new Set((r.criterion||"").match(/plugin\\?\/scripts\\?\/[A-Za-z0-9._-]+\.(?:sh|ts)/g)||[])].map(p=>p.replace(/\\\//g,"/"));for(const p of ps){paths.push(p);const tou=tasks.filter(x=>((x.t.match(/^goal_ac:\s*(AC-\d+)\s*$/m)||[])[1])===r.id).map(x=>{const i=x.t.indexOf("## Touches");return i<0?"":x.t.slice(i)});if(!tou.some(s=>s.includes(p)))bad.push(r.id+" -> "+p)}}if(bad.length){console.error("CAUSE=unauthorized — AC criterion artifact not authorized in any goal_ac-linked task Touches: "+bad.join("; "));process.exit(1)}console.log(JSON.stringify({subjectCount:subj.length,subjects:subj.map(r=>r.id),artifactCount:paths.length,artifacts:paths}))'
expect: "The completion-stable subject set of GOAL-917 — every non-superseded AC
  whose criterion names a concrete plugin/scripts artifact — has each such
  artifact listed in the ## Touches of at least one task carrying goal_ac for
  that AC. The criterion self-describes the set it judged (subjectCount /
  subjects) so a pass is attributable, and it exits 1 naming every unauthorized
  artifact; unlike the pre-repair form it does NOT go red merely because
  GOAL-917 has no ACTIVE AC left."
origin: "divergences AC-955 (active-but-failing, repeatCount 6) plus timeSeries
  goal:AC-955:verdict count 13 crossed with value fail; the only task with
  goal_ac: AC-955 is tasks/gap-codebuddy-mcp-only-host-onboarding.md (status
  ready) and its ## Touches omits plugin/scripts/codebuddy-stage1-selfcheck.sh,
  the exact file goals/AC-955-*.md's criterion shells out to — so the
  goal-driver sees an in-flight task, files nothing, and the AC cannot close.
  Dry-ran this command read-only this round: exit 1 naming AC-955 and that
  path."
activatedAt: 2026-12-10T07:31:53.846Z
statusLog:
  - at: 2026-12-10T07:31:53.846Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-10T07:37:43.893Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-10T07:31:53.846Z
---
