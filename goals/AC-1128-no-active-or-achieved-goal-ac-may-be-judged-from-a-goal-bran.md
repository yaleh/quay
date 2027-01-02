---
id: AC-1128
title: No active or achieved goal AC may be judged from a goal-branch record
  that differs from the copy landed in the judging tree
status: active
kind: criterion
goal: GOAL-927
criterion: "node -e 'const cp=require(\"child_process\");const g=a=>{const
  r=cp.spawnSync(\"git\",a,{encoding:\"utf8\"});return
  r.status===0?r.stdout.trim():null};const
  refs=g([\"for-each-ref\",\"--format=%(refname)\",\"refs/heads/goal/\"]);if(re\
  fs===null){console.error(\"NOT-EVALUATED: goal refs
  unreadable\");process.exit(3)}const
  list=refs.split(\"\\n\").filter(Boolean);if(list.length===0){console.error(\"\
  NOT-EVALUATED: no goal/* branch exists so no unlanded goal record can be
  compared\");process.exit(3)}const bad=[];const seen=new Set();for(const ref of
  list){const
  files=g([\"ls-tree\",\"-r\",\"--name-only\",ref,\"goals/\"])||\"\";for(const f
  of
  files.split(\"\\n\").filter(Boolean)){if(!/^goals\\/AC-[0-9]+.*[.]md$/.test(f\
  ))continue;const b=g([\"rev-parse\",ref+\":\"+f]);const
  h=g([\"rev-parse\",\"HEAD:\"+f]);if(!b||b===h)continue;const
  body=g([\"show\",ref+\":\"+f])||\"\";const st=(body.match(/^status:[
  \\t]*([a-z-]+)/m)||[])[1]||\"\";if(st!==\"active\"&&st!==\"achieved\")continu\
  e;const
  id=(f.match(/AC-[0-9]+/)||[f])[0];if(seen.has(id))continue;seen.add(id);bad.p\
  ush(id+\"@\"+ref.replace(\"refs/heads/\",\"\")+\" branch=\"+b.slice(0,12)+\"
  landed=\"+(h?h.slice(0,12):\"absent\"))}}if(bad.length){console.error(\"UNMET:
  \"+bad.length+\" active/achieved goal AC record(s) are judged from an UNLANDED
  goal-branch copy, so no gate run at the judging root can see their real
  status: \"+bad.join(\" |
  \"));process.exit(1)}console.log(JSON.stringify({branches:list.length,drifted\
  :0}))'"
expect: Passes only when every active/achieved goal AC record on every goal/*
  branch is byte-identical to the copy at the judging tree's HEAD (or no goal
  branch exists — which is NOT-EVALUATED, exit 3, never a pass); a
  branch-carrying declaration the judging root cannot see is red.
origin: Five of this round's divergences carry recordState
  `record-behind-branch` with differing landedBlob/branchBlob (AC-1064, AC-1097,
  AC-1114, AC-1124, AC-1125) and their verdicts have held for 18/18/11/5/2
  rounds; grepping goals/ for `record-behind-branch` returns nothing, so the
  state is computed and reported to this driver but measured by no AC — and the
  two guards that come closest (AC-1114, AC-1125) are themselves
  record-behind-branch, so neither is judging this drift.
activatedAt: 2027-01-02T14:49:28.633Z
statusLog:
  - at: 2027-01-02T14:49:28.633Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2027-01-02T14:49:28.633Z
---
