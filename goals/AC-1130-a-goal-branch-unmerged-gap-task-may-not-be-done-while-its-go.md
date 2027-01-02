---
id: AC-1130
title: A `goal-branch-unmerged` gap task may not be `done` while its goal branch
  is not an ancestor of develop — task status may not outrun the landing it
  exists to force
status: active
kind: criterion
goal: GOAL-927
criterion: "node -e 'const
  fs=require(\"fs\"),cp=require(\"child_process\");const bad=[];let
  n=0;for(const f of
  fs.readdirSync(\"tasks\")){if(!f.endsWith(\".md\"))continue;const
  t=fs.readFileSync(\"tasks/\"+f,\"utf8\");const
  m=t.match(/^---\\n([\\s\\S]*?)\\n---/);if(!m)continue;const
  fm=m[1];if(!/^\\s*kind:\\s*goal-branch-unmerged\\s*$/m.test(fm))continue;if(!\
  /^status:\\s*done\\s*$/m.test(fm))continue;const
  g=(fm.match(/^\\s*goal:\\s*(GOAL-[0-9]+)\\s*$/m)||[])[1];if(!g)continue;n++;c\
  onst br=\"goal/\"+g;const
  a=cp.spawnSync(\"git\",[\"merge-base\",\"--is-ancestor\",br,\"develop\"]);if(\
  a.status!==0)bad.push(f+\" is done but \"+br+\" is not an ancestor of develop
  (merge-base exit \"+a.status+\")\")}if(n===0){console.error(\"NOT-EVALUATED:
  no done goal-branch-unmerged task in this
  store\");process.exit(3)}if(bad.length){console.error(\"UNMET: \"+bad.join(\"
  |
  \"));process.exit(1)}console.log(JSON.stringify({judged:n,unlandedDone:0}))'"
expect: Every `done` goal-branch-unmerged task has its goal branch as an
  ancestor of develop; today this fails on gap-goal-branch-unmerged-goal-927,
  whose own AC records the outcome=landed clause as unobserved.
origin: "Readings: goalAcTasks.links row {ac: AC-1052, taskId:
  gap-goal-branch-unmerged-goal-927, status: done} together with the AC-1128
  divergence ('5 active/achieved goal AC record(s) are judged from an UNLANDED
  goal-branch copy'); the task's own AC text states `outcome=landed` was not
  observed this round. This mechanizes the project rule 'merge != done' so a
  false done cannot sit silently beside five record-behind-branch ACs."
activatedAt: 2027-01-02T18:06:58.492Z
statusLog:
  - at: 2027-01-02T18:06:58.492Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2027-01-02T18:06:58.491Z
---
