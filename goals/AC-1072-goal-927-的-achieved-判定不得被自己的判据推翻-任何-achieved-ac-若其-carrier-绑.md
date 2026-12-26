---
id: AC-1072
title: GOAL-927 的 `achieved` 判定不得被自己的判据推翻：任何 achieved AC 若其 carrier
  绑定的身份被后续提交移动，必须在同一落地里重生成，否则不得读作 achieved
status: draft
kind: criterion
goal: GOAL-927
criterion: "node -e 'const
  fs=require(\"fs\"),cp=require(\"child_process\");const
  D=\"goals\";if(!fs.existsSync(D)){console.error(\"NOT-EVALUATED: goal store
  absent under \"+process.cwd());process.exit(3)}const field=(t,k)=>{const m=new
  RegExp(\"^\"+k+\":[ \\\\t]*(.*)$\",\"m\").exec(t);return
  m?m[1].trim():null};const rows=[],bad=[];for(const f of
  fs.readdirSync(D)){if(!/^AC-.*[.]md$/.test(f))continue;const
  t=fs.readFileSync(D+\"/\"+f,\"utf8\");if(field(t,\"goal\")!==\"GOAL-927\"||fi\
  eld(t,\"status\")!==\"achieved\")continue;const id=field(t,\"id\")||f;const
  c=field(t,\"criterion\");if(c===null||c.trim()===\"\"){bad.push(id+\":
  achieved with no
  criterion\");continue}if(c.indexOf(\"ACHIEVEDINVARIANTSELF\")>=0)continue;con\
  st
  r=cp.spawnSync(\"sh\",[\"-c\",c],{cwd:process.cwd(),encoding:\"utf8\",maxBuff\
  er:67108864,timeout:600000});if(r.status===3){rows.push({id:id,notEvaluated:t\
  rue});continue}if(r.status!==0)bad.push(id+\" is achieved but its own
  criterion exits \"+String(r.status)+\":
  \"+String(r.stderr||\"\").trim().split(String.fromCharCode(10))[0].slice(0,18\
  0))}const
  judged=rows.filter(r=>!r.notEvaluated).length;if(rows.length===0&&bad.length=\
  ==0){console.error(\"NOT-EVALUATED: no achieved GOAL-927 AC could be judged in
  this root\");process.exit(3)}if(bad.length){console.error(\"UNMET:
  \"+bad.join(\" |
  \"));process.exit(1)}console.log(JSON.stringify({achievedJudged:judged,refute\
  d:0}))'"
expect: exit 0 and `refuted:0` with `achievedJudged` ≥ 1 means every `achieved`
  AC under GOAL-927 is still backed by a criterion that passes in the root it is
  judged in; any refuted achieved AC is NAMED and exits 1, so 'achieved' can
  never again be a stale label.
origin: "This round's `divergences` hands me TWO `achieved-but-failing` entries
  under GOAL-927 with `handler.state:\"absent\"`: AC-1065 (verbatim reason
  `stale-audit-binding:scripts/analysis/goal927-branch-model-acceptance.mjs:087\
  59efd…!=d359293d…`) and AC-1068 (`the build evidence
  (2026-12-26T08:22:50.495Z) predates the newest commit touching the acceptance
  carriers (2026-12-26T22:13:52+08:00)`), both with `timeSeries` count 2 and
  neither crossed. The cause is visible in the repo log of the goal worktree:
  the shared acceptance meter was committed twice (4d442a65e 14:50, d359293d5
  15:11) after the evidence was regenerated, and every task that ever owned the
  carriers (`gap-ac1065-final-independent-audit-carrier`,
  `gap-goal927-ac1068-criterion-shell-unrunnable-prebuilt-absent`) is already
  `done`. So the ground is owned per-incident and never STANDING: each `done`
  carrier task refreshes once and rots on the next meter commit. No existing AC
  under GOAL-927 asserts 'achieved implies its criterion still passes'
  (AC-1059/1062/1064 are metering hygiene), so this is additive, not a
  replacement. The criterion re-runs each achieved AC's own criterion text taken
  from the store (not a copy) and excludes itself by a marker token so it stays
  finite once it becomes achieved."
---
