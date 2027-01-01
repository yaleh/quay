---
id: AC-1110
title: An achieved AC whose criterion reads a gitignored `.quay/` carrier must
  be decidable at the root the goal gate judges it in, or declare superseded-by
  — a permanently un-evaluable criterion is not a passing one
status: superseded
kind: criterion
goal: GOAL-927
criterion: "node -e 'const
  fs=require(\"fs\"),cp=require(\"child_process\"),path=require(\"path\");const
  NL=String.fromCharCode(10);let
  wt=[];try{wt=cp.execFileSync(\"git\",[\"worktree\",\"list\",\"--porcelain\"],\
  {encoding:\"utf8\"}).split(NL).filter(l=>l.startsWith(\"worktree
  \")).map(l=>l.slice(9))}catch(e){console.error(\"NOT-EVALUATED: git worktree
  list unreadable: \"+e.message);process.exit(3)}const
  fmOf=t=>{if(!t.startsWith(\"---\"))return null;const
  e=t.indexOf(NL+\"---\",3);return e<0?null:t.slice(3,e)};const
  fld=(fm,k)=>{const m=new RegExp(\"^\"+k+\":(.*)$\",\"m\").exec(fm);return
  m?m[1].trim():null};const active=new Set(),acs=[];for(const n of
  fs.readdirSync(\"goals\")){if(!n.endsWith(\".md\"))continue;const
  fm=fmOf(fs.readFileSync(path.join(\"goals\",n),\"utf8\"));if(!fm)continue;con\
  st
  id=fld(fm,\"id\"),st=fld(fm,\"status\");if(!id)continue;if(id.startsWith(\"GO\
  AL-\")&&st===\"active\")active.add(id);if(id.startsWith(\"AC-\"))acs.push({id\
  :id,goal:fld(fm,\"goal\"),status:st,sup:fld(fm,\"superseded-by\"),refs:[...new
  Set(fm.match(/\\.quay\\/[A-Za-z0-9_.-]+\\.[A-Za-z0-9]+/g)||[])]})}const
  scope=acs.filter(a=>a.status===\"achieved\"&&active.has(a.goal)&&a.refs.lengt\
  h>0);if(scope.length===0){console.error(\"NOT-EVALUATED: no achieved AC of an
  active goal reads a .quay/ carrier, so this rule has no
  subject\");process.exit(3)}let judged=0;const bad=[];for(const a of
  scope){const
  roots=wt.filter(p=>path.basename(p)===\"goal-\"+a.goal);if(roots.length!==1)c\
  ontinue;judged++;const cut=roots[0];const
  missing=a.refs.filter(r=>!fs.existsSync(path.join(cut,r)));if(missing.length=\
  ==0)continue;if(a.sup&&a.sup.trim()!==\"\")continue;bad.push(a.id+\" reads
  \"+missing.join(\",\")+\" which is absent at the judging root
  \"+cut)}if(judged===0){console.error(\"NOT-EVALUATED: no goal-branch worktree
  exists for any in-scope AC, so decidability at the judging root cannot be
  read\");process.exit(3)}if(bad.length){console.error(\"UNMET: \"+bad.length+\"
  of \"+judged+\" in-scope AC(s) are achieved while their criterion cannot be
  evaluated at the root the gate judges them in, and carry no supersede
  declaration: \"+bad.join(\" |
  \"));process.exit(1)}console.log(JSON.stringify({judged:judged,undecidable:0}\
  ))'"
expect: Every achieved AC that reads a gitignored `.quay/` carrier is either
  decidable at the `goal-<id>` root the gate judges it in, or explicitly retired
  — so an achieved AC can no longer hold a criterion that returns exit 3
  forever.
origin: "`readings.criteria` AC-1059: status=achieved, verdict=not-evaluated,
  cause=declared, reason `NOT-EVALUATED: gate-event carrier unreadable: ENOENT
  ... open '.quay/gate-events.jsonl'` — verified against the tree: that carrier
  is present (318 MB) at the main checkout and ABSENT at
  `/home/yale/work/quay-worktrees/goal-GOAL-927`, and AC-1059's record carries
  no `supersedes`/`superseded-by`. AC-1087 (achieved, verdict pass) already
  judges the same rule on a self-derived carrier, so the replacement exists but
  is undeclared."
activatedAt: 2026-12-29T18:54:03.154Z
statusLog:
  - at: 2026-12-29T18:54:03.154Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-29T21:07:39.861Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2027-01-01T18:44:14.142Z
    from: achieved
    to: superseded
    actor: goal-driver
    reason: "supersede mirror: AC-1124 is in force (active) and declares supersedes:
      [AC-1110]"
supersedes:
  - AC-1059
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-29T18:54:03.153Z
superseded-by:
  - AC-1124
---
