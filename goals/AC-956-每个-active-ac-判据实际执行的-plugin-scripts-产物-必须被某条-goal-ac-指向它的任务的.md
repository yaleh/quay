---
id: AC-956
title: "每个 active AC 判据实际执行的 plugin/scripts 产物，必须被某条 goal_ac 指向它的任务的 ## Touches 授权"
status: achieved
kind: criterion
goal: GOAL-917
criterion: "node -e 'const
  cp=require(\"child_process\"),fs=require(\"fs\");const
  run=(a)=>JSON.parse(cp.execFileSync(process.execPath,[\"--experimental-strip-\
  types\",\"packages/quay/bin/quay.ts\",...a],{encoding:\"utf8\",stdio:[\"ignore\
  \",\"pipe\",\"ignore\"]}));const
  acs=run([\"goal\",\"list\",\"--status\",\"active\",\"--goal\",\"GOAL-917\",\"\
  --no-body\",\"--json\",\"--root\",\".\"]).map(r=>r.id);if(!acs.length){consol\
  e.error(\"no active GOAL-917 AC\");process.exit(2)}const
  tasks=fs.readdirSync(\"tasks\").filter(f=>f.endsWith(\".md\")).map(f=>({f,t:f\
  s.readFileSync(\"tasks/\"+f,\"utf8\")}));const bad=[];for(const id of
  acs){const rec=run([\"goal\",\"show\",id,\"--json\",\"--root\",\".\"]);const
  paths=[...new
  Set((rec.criterion||\"\").match(/plugin\\/scripts\\/[A-Za-z0-9._-]+\\.(?:sh|t\
  s)/g)||[])];const tou=[];for(const x of tasks){const
  ga=(x.t.match(/^goal_ac:\\s*(AC-\\d+)\\s*$/m)||[])[1];if(ga!==id)continue;con\
  st i=x.t.indexOf(\"## Touches\");if(i>=0)tou.push(x.t.slice(i))}const
  miss=paths.filter(p=>!tou.some(s=>s.includes(p)));if(miss.length)bad.push(id+\
  \" -> \"+miss.join(\"|\"))}if(bad.length){console.error(\"AC criterion
  artifact not authorized in any linked task Touches: \"+bad.join(\";
  \"));process.exit(1)}console.log(JSON.stringify({acs}))'"
expect: "Every repo path under plugin/scripts that an active GOAL-917 AC's
  criterion executes is listed in the ## Touches of at least one task carrying
  goal_ac for that AC, so a ready task can actually land the artifact its AC
  reads; it fails today for AC-955."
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
