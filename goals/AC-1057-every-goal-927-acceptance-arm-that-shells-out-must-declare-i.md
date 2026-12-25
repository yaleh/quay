---
id: AC-1057
title: Every GOAL-927 acceptance arm that shells out must declare its own record
  timeoutMs, so no arm is silently killed at the 60000ms default and recorded as
  a verdict
status: superseded
kind: criterion
goal: GOAL-927
criterion: "node -e \"const fs=require('fs');const
  D=String.fromCharCode(45).repeat(3);const bad=[];let n=0;for(const f of
  fs.readdirSync('goals')){if(!/^AC-\\d+.*\\.md$/.test(f))continue;const
  t=fs.readFileSync('goals/'+f,'utf8');const L=t.split('\\n');let
  end=L.length;for(let
  i=1;i<L.length;i++){if(L[i].trim()===D){end=i;break}}const
  fm=L.slice(1,end).join('\\n');if(!/^goal:[
  ]*GOAL-927$/m.test(fm))continue;if(!/\\bnode\\b|spawnSync|execFileSync|execSy\
  nc|spawn\\(|execFile\\(|fork\\(/.test(fm))continue;n+=1;if(!/^timeoutMs:[
  ]*[1-9][0-9]*$/m.test(fm))bad.push((fm.match(/^id:[
  ]*(AC-\\d+)/m)||[null,f])[1])}if(n===0){console.error('NOT-EVALUATED: no
  GOAL-927 AC record declares a criterion that shells
  out');process.exit(3)}if(bad.length){console.error('GOAL-927 ACs whose
  criterion shells out but declare no record timeoutMs (the gate then resolves
  the 60000ms default, which is exactly what killed the activation arm):
  '+bad.join(','));process.exit(1)}console.log(JSON.stringify({checked:n,missin\
  g:0}))\""
expect: Exit 0 means every GOAL-927 AC whose criterion spawns a child process
  declares its own timeoutMs, so an arm needing more than the default bound is
  measured (or explicitly not-evaluated) instead of being killed and
  mis-recorded.
origin: "readings.criteria[AC-1054] verdict=not-evaluated, cause=timeout, reason
  'acceptance timed out after 60000ms (killed) — set the record's timeoutMs or
  QUAY_ACCEPTANCE_TIMEOUT_MS'; timeSeries goal:AC-1054:verdict mode=unchanged
  count=8 crossed=true value=not-evaluated (8 consecutive rounds unmeasured);
  AC-985 imposes exactly this rule but its own criterion is scoped /^goal:
  GOAL-918$/m, so GOAL-927 is the uncovered sibling instance (hard rule 5b:
  fixing the GOAL-918 instance did not cover GOAL-927)."
activatedAt: 2026-12-24T18:25:26.210Z
statusLog:
  - at: 2026-12-24T18:25:26.210Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-24T19:23:59.032Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-25T01:15:02.892Z
    from: achieved
    to: superseded
    actor: worker:gap-ac1057-supersede-never-applied
    reason: 'superseded by AC-1064 per its origin verbatim ("the corrected reading
      has to supersede it"): AC-1064 asserts the same invariant in a narrower,
      executable form — an arm that really spawns must declare its OWN record
      timeoutMs — and its AC4 synthetic-record arm proves the detector still
      bites. Mutual exclusion: this criterion cannot go green without either
      declaring a deadline on the non-spawner AC-1059 (a fabricated bound on an
      arm with zero spawns, already judged a false positive) or declaring one on
      AC-1064, which would make AC-1064 its own spawner and permanently close
      its exit-3 arm (AC-1064 AC5 forbids it) — so while AC-1064s record is
      anywhere in the tree, AC-1057 is unsatisfiable. Not re-anchored: the
      criterion / expect / origin / timeoutMs bytes are unchanged (git show of
      the write commit vs its parent diffs empty on those keys, and diff --stat
      is limited to goals/AC-1057). Coverage is not lost: AC-1064 keeps
      requiring the deadline from real spawners, and AC-1054s 240000 slow-arm
      deadline is untouched. Measured this round with the same criterion text in
      two roots: goal-worktree root names AC-1059,AC-1062 (exit 1); main root
      names AC-1059,AC-1064 (exit 1). Actor: worker
      gap-ac1057-supersede-never-applied.'
superseded-by:
  - AC-1064
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-24T18:25:26.210Z
timeoutMs: 90000
---
