---
id: AC-1066
title: GOAL-927 退出条件点名的每条 AC 必须已离开 draft，且判据须并排读出「它在自己的判据求值根上可判定」与「载体在激活闸读的主检出上缺席」
status: active
kind: criterion
goal: GOAL-927
criterion: "node -e 'const
  fs=require(\"fs\"),path=require(\"path\"),cp=require(\"child_process\");const
  NL=String.fromCharCode(10);function ne(m){console.error(\"NOT-EVALUATED:
  \"+m);process.exit(3)}let works=[];try{const
  o=cp.execFileSync(\"git\",[\"worktree\",\"list\",\"--porcelain\"],{encoding:\
  \"utf8\",timeout:20000});works=o.split(NL).filter(x=>x.startsWith(\"worktree
  \")).map(x=>x.slice(9))}catch(err){works=[]}if(works.length===0)ne(\"git
  worktree list unreadable, so the authoritative store and the AC criterion root
  cannot be resolved\");const mainRoot=works[0];const
  store=path.join(mainRoot,\"goals\");let
  gf;try{gf=fs.readdirSync(store).filter(f=>/^GOAL-927[-.].*[.]md$/.test(f))[0]\
  }catch(e){ne(\"authoritative goals/ unreadable under \"+mainRoot+\":
  \"+e.message)}if(!gf)ne(\"GOAL-927 record absent under \"+store);const
  L=fs.readFileSync(path.join(store,gf),\"utf8\").split(NL);let s=-1;for(let
  i=0;i<L.length;i++){if(/^##[ \\t]*.*(退出条件|Exit
  conditions)/.test(L[i])){s=i;break}}if(s<0)ne(\"GOAL-927 record has no
  exit-conditions section\");let e=L.length;for(let
  i=s+1;i<L.length;i++){if(/^##[ \\t]/.test(L[i])){e=i;break}}const
  named=[...new
  Set((L.slice(s+1,e).join(NL).match(/AC-[0-9]+/g)||[]))].sort();if(named.lengt\
  h===0)ne(\"GOAL-927 exit conditions name no AC id\");const
  goalId=(gf.match(/^GOAL-[0-9]+/)||[\"GOAL-927\"])[0];const
  hits=works.filter(p=>path.basename(p)===\"goal-\"+goalId);const
  evalRoot=hits.length===1?hits[0]:mainRoot;const
  CARRIER=/(?:^|[\\s\"`])((?:[A-Za-z0-9_.-]+\\/)+[A-Za-z0-9_.-]+[.](?:mjs|cjs|j\
  s|ts|sh|py))(?=$|[\\s\"`])/g;const rows=[];for(const id of named){const
  f=fs.readdirSync(store).filter(x=>x.startsWith(id+\"-\")&&x.endsWith(\".md\")\
  )[0];if(!f){rows.push({id:id,status:\"missing-record\",carriers:[]});continue\
  }const t=fs.readFileSync(path.join(store,f),\"utf8\");const
  status=((t.match(/^status:[ \\t]*([A-Za-z-]+)/m)||[])[1])||\"(none)\";const
  crit=((t.match(/^criterion:[ \\t]*([^\\n]*)/m)||[])[1])||\"\";const
  carriers=[...new
  Set(Array.from(crit.matchAll(CARRIER),m=>m[1]))];rows.push({id:id,status:stat\
  us,carriers:carriers.map(c=>({path:c,inMain:fs.existsSync(path.join(mainRoot,\
  c)),inCriterionRoot:fs.existsSync(path.join(evalRoot,c))}))})}if(rows.every(r\
  =>r.carriers.length===0))ne(\"no AC named in GOAL-927 exit conditions executes
  a path carrier, so this criterion would measure nothing\");const
  draft=rows.filter(r=>r.status===\"draft\");const
  missing=rows.filter(r=>r.status===\"missing-record\");const
  out={named:rows.length,store:store,criterionRoot:evalRoot,draftCount:draft.le\
  ngth,draft:draft.map(r=>({id:r.id,decidableWhereItRuns:r.carriers.length>0&&r\
  .carriers.every(c=>c.inCriterionRoot),absentFromActivationRoot:r.carriers.len\
  gth>0&&r.carriers.every(c=>!c.inMain),carriers:r.carriers})),missing:missing.\
  map(r=>r.id)};if(missing.length){console.error(\"UNMET: named AC record(s)
  absent from the authoritative store: \"+missing.map(r=>r.id).join(\",\")+\" |
  \"+JSON.stringify(out));process.exit(1)}if(draft.length){console.error(\"UNME\
  T: \"+draft.length+\" of \"+rows.length+\" AC(s) named in GOAL-927 exit
  conditions are still draft, so the sufficiency judge cannot see them (in-scope
  = active/achieved/needs-human); the reading shows each is decidable in its own
  criterion root yet absent from the root the activation gate reads:
  \"+JSON.stringify(out));process.exit(1)}console.log(JSON.stringify(out));'"
expect: Exit 0 only when every AC id named in GOAL-927's own `## 退出条件` section
  has left draft (status ∈ {active, achieved, needs-human} — the set the
  sufficiency judge actually reads) and each named AC's executed carrier
  resolves in that AC's own criterion root; exit 1 enumerates every named AC
  still draft together with, per carrier, whether it resolves in the main
  checkout (the tree the activation gate reads) versus the AC's criterion root,
  and names any named record absent from the authoritative store; exit 3 when
  the record, its exit-conditions section, the named ids, the worktree list, or
  every named criterion's carrier cannot be read — so an unreadable input is
  never recorded as a satisfied closure set. Today all five are draft while
  their single carrier resolves only on the criterion worktree, so this is red.
origin: 'GOAL-927 退出条件第一句（本任务 §二 逐字引用）今天不是「没有被 AC 覆盖」，而是「结构上不可能被覆盖」：在域集合只有
  AC-1059/AC-1062/AC-1064 三条计量 AC，五条具名 AC 全 draft（goal_list 读数）；而驱动每轮都判它们
  activate、每轮都激活失败（goal-round.jsonl round 12 的 flips 五条 ok:false +
  activationBlocked 的
  missingCarriers=["scripts/analysis/goal927-branch-model-acceptance.mjs"]、carrierReading="judged"）。同一个
  Core `judgeCriterionCapability` 在主检出上返回
  not-evaluated/uncertifiable-executed-artifact、在 goal-GOAL-927 判据 worktree 上返回
  read-only（本轮两臂实测）⇒ 拒绝是误判。落点：goal-store.ts:1154
  `gateRoot=resolveGitRoot(goalDir)` 与 :1177 `runAcceptance({cwd: gateRoot})`
  是激活闸与激活跑判据的根，而 :2066 `gateCwd=criterionCwdFor(…)`
  才是求值根；`gap-goal-branch-criteria-evaluated-on-goal-worktree`（done）只接了三个求值点（SPEC
  §5 B1 逐字），激活那一处未覆盖（硬规则 5b）。本次由 goal-sufficiency follow-up 立案；AC 先 draft（与
  AC-1052..AC-1056 同形），⛔ 不造恒红/恒绿 stub。'
activatedAt: 2026-12-26T07:20:07.793Z
statusLog:
  - at: 2026-12-26T07:20:07.793Z
    from: draft
    to: active
    actor: claude-code:worker
    reason: "GOAL-927 activation carrier: the five-arm meter (--arm
      invariant|init|activation|admission|shipped) + --bind now resolve in the
      criterion root, so this criterion is evaluable and its capability is no
      longer 'uncertifiable-executed-artifact'"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-26T07:20:07.792Z
timeoutMs: 60000
---
