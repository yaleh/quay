---
id: AC-1113
title: GOAL-932 的每条退出条件 AC 必须可判定：判据点名的仓库载体须在本求值根解析，且 AC 不得停留在 draft——否则五条退出条件可以永久为暗
status: active
kind: criterion
goal: GOAL-932
criterion: "node -e 'const fs=require(\"fs\"),path=require(\"path\");const
  D=\"goals\";const files=fs.readdirSync(D);const
  gf=files.filter(f=>f.indexOf(\"GOAL-932\")===0&&f.slice(-3)===\".md\")[0];if(\
  !gf){console.error(\"NOT-EVALUATED: GOAL-932 record absent under
  \"+process.cwd());process.exit(3)}const
  L=fs.readFileSync(path.join(D,gf),\"utf8\").split(\"\\n\");let s=-1;for(let
  i=0;i<L.length;i++){if(/^##[ \\t]*.*(退出条件|Exit
  conditions)/.test(L[i])){s=i;break}}if(s<0){console.error(\"NOT-EVALUATED:
  GOAL-932 carries no exit-conditions section\");process.exit(3)}let
  e=L.length;for(let i=s+1;i<L.length;i++){if(/^##[
  \\t]/.test(L[i])){e=i;break}}const named=[...new
  Set(L.slice(s+1,e).join(\"\\n\").match(/AC-[0-9]+/g)||[])];if(named.length===\
  0){console.error(\"NOT-EVALUATED: GOAL-932 exit conditions name no AC
  id\");process.exit(3)}const bad=[];for(const id of named){const
  f=files.filter(x=>x.indexOf(id+\"-\")===0&&x.slice(-3)===\".md\")[0];if(!f){b\
  ad.push(id+\": no AC record\");continue}const
  t=fs.readFileSync(path.join(D,f),\"utf8\");const st=(t.match(/^status:[
  \\t]*([A-Za-z-]+)/m)||[])[1]||\"(none)\";const c=(t.match(/^criterion:[
  \\t]*(.*)$/m)||[])[1]||\"\";const carriers=[...new
  Set(c.match(/[A-Za-z0-9_.@/-]+\\.(?:mjs|cjs|js|ts)/g)||[])].filter(p=>p.index\
  Of(\"/\")>=0);if(st===\"draft\"){bad.push(id+\" still
  draft\");continue}for(const p of carriers)if(!fs.existsSync(p))bad.push(id+\"
  names absent carrier \"+p)}if(bad.length){console.error(\"UNMET:
  \"+bad.length+\" GOAL-932 exit-condition AC(s) are not judgeable:
  \"+bad.join(\" |
  \"));process.exit(1)}console.log(JSON.stringify({named:named.length,judgeable\
  :named.length}))'"
expect: Every AC named in GOAL-932's exit conditions has left draft and each
  repo-path carrier its criterion names resolves at the evaluation root — a
  passing run means the goal's exit conditions are judgeable, not merely
  declared.
origin: "readings `criteria` rows AC-1101..AC-1109 (all goal:GOAL-932, titled
  Q1..Q9): AC-1101..AC-1104 return verdict pass, while AC-1105..AC-1109 each
  return verdict `not-evaluated` with cause `capability` and reason
  'uncertifiable-executed-artifact:
  scripts/analysis/domain-history-{facts,identity,query,real-evaluation,release\
  }.mjs does not resolve under the criterion's cwd' — five of the goal's nine
  meters are dark in this tree, `timeSeries` shows that state unchanged for 4
  rounds, and `goalAcTasks.links` contains no task declaring goal_ac for any of
  AC-1105..AC-1109. No existing AC judges GOAL-932's exit closure (AC-1069 does
  this only for GOAL-927; AC-1066/AC-1067 are hard-scoped to GOAL-927/GOAL-926),
  so nothing currently distinguishes 'unbuilt' from 'unmeasurable' for this
  goal."
activatedAt: 2026-12-30T05:45:22.318Z
statusLog:
  - at: 2026-12-30T05:45:22.318Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-30T05:45:22.318Z
---
