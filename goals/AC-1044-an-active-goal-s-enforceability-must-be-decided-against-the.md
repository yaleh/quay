---
id: AC-1044
title: An ACTIVE goal's enforceability must be decided against the canonical
  goal store, not against whichever checkout the criterion happens to run in
status: achieved
kind: criterion
goal: GOAL-926
criterion: "node --experimental-strip-types --input-type=module -e 'import fs
  from \"node:fs\";import path from \"node:path\";import cp from
  \"node:child_process\";const NL=String.fromCharCode(10);const
  root=path.dirname(cp.execFileSync(\"git\",[\"rev-parse\",\"--path-format=abso\
  lute\",\"--git-common-dir\"],{encoding:\"utf8\"}).trim());const
  dir=path.join(root,\"goals\");if(!fs.existsSync(dir)){console.error(\"NOT-EVA\
  LUATED: canonical goal store absent at \"+dir);process.exit(3)}const
  field=(t,k)=>{for(const l of t.split(NL)){if(l.indexOf(k+\": \")===0)return
  l.slice(k.length+2).trim()}return null};const
  files=fs.readdirSync(dir).filter(n=>n.slice(-3)===\".md\");const
  read=n=>fs.readFileSync(path.join(dir,n),\"utf8\");const
  goals=files.filter(n=>n.indexOf(\"GOAL-\")===0).map(read).filter(t=>field(t,\
  \"status\")===\"active\").map(t=>field(t,\"id\")).filter(Boolean);const
  acs=files.filter(n=>n.indexOf(\"AC-\")===0).map(read);const bad=[];for(const g
  of goals){const mine=acs.filter(t=>field(t,\"goal\")===g);const
  enf=mine.filter(t=>{const s=field(t,\"status\");return
  s===\"active\"||s===\"achieved\"});if(mine.length===0)bad.push(g+\": no AC
  record\");else if(enf.length===0)bad.push(g+\": 0 of \"+mine.length+\" AC(s)
  are active/achieved - the goal has no enforceable exit
  condition\")}if(goals.length===0){console.error(\"NOT-EVALUATED: canonical
  goal store holds no active
  goal\");process.exit(3)}if(bad.length){console.error(bad.join(\" |
  \"));process.exit(1)}console.log(JSON.stringify({source:root,activeGoals:goal\
  s.length,unenforceable:0}))'"
expect: Exit 0 only when every ACTIVE goal in the canonical goal store carries
  at least one active/achieved AC; exit 1 today, naming GOAL-926, and exit 3
  rather than pass when the canonical store cannot be located — a green must
  never come from a tree that is not the store being audited.
origin: "Same round, same store read: `goals` has GOAL-926 status=active while
  every one of its 11 ACs (criteria[23..33]: AC-1033..AC-1043) is status=draft —
  i.e. the exact condition AC-1042 forbids is currently TRUE. Yet criteria[32]
  (AC-1042) verdict=pass. The reason is visible in criteria[33] (AC-1043), which
  is not-evaluated with cause=declared and stderr naming `--root
  /data/home/yale/work/quay-worktrees/goal-GOAL-926`: goal criteria are
  evaluated with cwd set to the goal's detached criterion worktree, so AC-1042's
  relative `goals/` read audits that snapshot — one in which AC-1042's own
  record is not even present (that is why AC-1043 could not read it). Its pass
  is therefore a reading of a different store, which is hard-rule 4b in its
  purest form: a guard whose green is produced by the same mechanism it is
  supposed to measure. `supersedes` declares the replacement only; retiring or
  re-anchoring AC-1042 remains a human decision and this writes nothing to it."
activatedAt: 2026-12-21T16:36:18.373Z
statusLog:
  - at: 2026-12-21T16:36:18.373Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-21T18:43:57.630Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
supersedes:
  - AC-1042
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-21T16:36:18.373Z
---
