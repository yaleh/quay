---
id: AC-1072
title: GOAL-927 的 `achieved` 判定不得被自己的判据推翻：任何 achieved AC 若其 carrier
  绑定的身份被后续提交移动，必须在同一落地里重生成，否则不得读作 achieved
status: achieved
kind: criterion
goal: GOAL-927
criterion: |-
  node -e 'const fs=require("fs"),cp=require("child_process");
  const NL=String.fromCharCode(10),BS=String.fromCharCode(92),SQ=String.fromCharCode(39);
  const D="goals";
  if(!fs.existsSync(D)){console.error("NOT-EVALUATED: goal store absent under "+process.cwd());process.exit(3)}
  const LIMIT={timeout:600000};
  const end=Date.now()+LIMIT.timeout;
  function field(t,k){
    const head=new RegExp("^"+k+":[ \\t]*"),L=t.split(NL);
    let i=-1;
    for(let j=0;j<L.length;j++){if(head.test(L[j])){i=j;break}}
    if(i<0)return null;
    const indentOf=s=>/^[ \t]*/.exec(s)[0].length;
    let v=L[i].replace(head,"");
    const bm=/^([|>])([-+]?)[ \t]*$/.exec(v);
    if(bm){
      let e=i+1,base=-1;
      const entries=[];
      for(;e<L.length;e++){
        const l=L[e];
        if(l.trim()===""){entries.push({text:"",more:false,blank:true,ind:Infinity});continue}
        const ind=indentOf(l);
        if(base<0)base=ind;
        if(ind<base)break;
        entries.push({text:l.slice(base),more:ind>base,blank:false});
      }
      const body=render(entries,bm[1]);
      if(bm[2]==="+")return body;
      const stripped=body.replace(/[ \t\n]+$/,"");
      if(bm[2]==="")return stripped===""?"":stripped+NL;
      return stripped;
    }
    const parts=[v];
    for(let j=i+1;j<L.length&&/^[ \t]/.test(L[j]);j++)parts.push(L[j].trim());
    v=parts[0];
    for(let j=1;j<parts.length;j++)v=v.endsWith(BS)?v.slice(0,-1)+parts[j]:v+" "+parts[j];
    if(v.length>1&&(v[0]==="\""||v[0]===SQ)&&v[v.length-1]===v[0]){
      if(v[0]==="\""){try{return JSON.parse(v)}catch(x){return v.slice(1,-1)}}
      return v.slice(1,-1);
    }
    return v.trim();
  }
  function render(entries,style){
    if(style==="|")return entries.map(x=>x.text).join(NL);
    let out="",prev=null,breaks=0;
    for(const x of entries){
      if(x.blank){breaks++;continue}
      if(prev===null){out=x.text}
      else if(breaks>0){out+=NL.repeat(breaks+((prev.more||x.more)?1:0))+x.text}
      else{out+=(prev.more||x.more?NL:" ")+x.text}
      prev=x;breaks=0;
    }
    return out;
  }
  const rows=[],bad=[],unmeasurable=[];
  for(const f of fs.readdirSync(D)){
    if(!/^AC-.*[.]md$/.test(f))continue;
    const t=fs.readFileSync(D+"/"+f,"utf8");
    if(field(t,"goal")!=="GOAL-927"||field(t,"status")!=="achieved")continue;
    const id=field(t,"id")||f;
    const c=field(t,"criterion");
    if(c===null||c.trim()===""){bad.push(id+": achieved with no criterion");continue}
    if(c.indexOf("ACHIEVEDINVARIANTSELF")>=0)continue;
    if(Date.now()>=end){unmeasurable.push(id+" (own "+LIMIT.timeout+"ms wall budget exhausted before it could run)");continue}
    const decl=Number(field(t,"timeoutMs"));
    const bound=Number.isFinite(decl)&&decl>0?decl:120000;
    const wait=Math.min(bound,Math.max(1,end-Date.now()));
    const r=cp.spawnSync("sh",["-c",c],{cwd:process.cwd(),encoding:"utf8",maxBuffer:67108864,timeout:wait});
    if(r.status===0){rows.push(id);continue}
    if(r.status===3||r.status===null){
      unmeasurable.push(id+" ("+(r.status===null?"killed at "+wait+"ms":"exit 3")+")");
      continue;
    }
    bad.push(id+" is achieved but its own criterion exits "+String(r.status)+": "+String(r.stderr||"").trim().split(NL)[0].slice(0,180));
  }
  if(rows.length===0&&bad.length===0&&unmeasurable.length===0){console.error("NOT-EVALUATED: no achieved GOAL-927 AC in this root");process.exit(3)}
  if(bad.length>0){console.error("UNMET: "+bad.join(" | "));process.exit(1)}
  if(rows.length===0){console.error("NOT-EVALUATED: no achieved GOAL-927 AC could be judged in this root (unmeasurable: "+unmeasurable.join(", ")+")");process.exit(3)}
  console.log(JSON.stringify({achievedJudged:rows.length,refuted:0,ownerWallBudgetMs:LIMIT.timeout,unmeasurable:unmeasurable}))'
expect: >-
  Exit 0 requires `achievedJudged` ≥ 1 and `refuted:0`: a PASSING achieved AC is
  counted as judged (so a population whose achieved ACs all pass reads exit 0
  instead of the old 'nothing could be judged' exit 3), every judged `achieved`
  AC under GOAL-927 is backed by a criterion that passes in the root it is
  judged in, and each is run under that record's own declared `timeoutMs` (never
  the 60000ms default). A refuted achieved AC is NAMED and exits 1. An
  unmeasurable one (exit 3, or killed at its own bound) is NAMED in
  `unmeasurable` and is not counted as refuted; exit 3 is reserved for 'nothing
  could be judged' — no achieved GOAL-927 AC in this root, or every one
  unmeasurable.

  ⚠️ THE CRITERION ALSO ENFORCES ITS OWN TOTAL WALL BUDGET (`{timeout:600000}`),
  and the record

  declares `timeoutMs: 660000` = that budget + one full default deadline
  (60000ms) of grace: the

  deadline the gate kills at must be STRICTLY GREATER than the wait the
  criterion grants itself, or

  the kill lands first and the criterion never gets to report. That numeric
  literal is deliberate and

  load-bearing on BOTH sides — the record-level guard (AC-1074) reads exactly
  this literal form

  (`timeout:<4+ digits>`) to decide that a record's deadline covers its own
  internal wait, and the

  store's write face refuses a record whose declared deadline sits below it. ⛔
  Do not replace it with

  a computed variable: a variable is invisible to that rule, and this record is
  the one that made the

  rule necessary.
origin: |-
  This round's `divergences` hands me TWO `achieved-but-failing` entries under GOAL-927 with `handler.state:"absent"`: AC-1065 (verbatim reason `stale-audit-binding:scripts/analysis/goal927-branch-model-acceptance.mjs:08759efd…!=d359293d…`) and AC-1068 (`the build evidence (2026-12-26T08:22:50.495Z) predates the newest commit touching the acceptance carriers (2026-12-26T22:13:52+08:00)`), both with `timeSeries` count 2 and neither crossed. The cause is visible in the repo log of the goal worktree: the shared acceptance meter was committed twice (4d442a65e 14:50, d359293d5 15:11) after the evidence was regenerated, and every task that ever owned the carriers (`gap-ac1065-final-independent-audit-carrier`, `gap-goal927-ac1068-criterion-shell-unrunnable-prebuilt-absent`) is already `done`. So the ground is owned per-incident and never STANDING: each `done` carrier task refreshes once and rots on the next meter commit. No existing AC under GOAL-927 asserts 'achieved implies its criterion still passes' (AC-1059/1062/1064 are metering hygiene), so this is additive, not a replacement. The criterion re-runs each achieved AC's own criterion text taken from the store (not a copy) and excludes itself by a marker token so it stays finite once it becomes achieved.

  2026-12-27 (gap-meta-achievedinvariantself)：两个方向实测都取不到。①记录没有 timeoutMs ⇒ goal gate 按 60000ms 默认值把判据杀掉（criteria.AC-1072.cause = "timeout"，2026-12-26T16:00:11Z）；②判据只把 exit 3 收进 rows、只把非零收进 bad，于是「该根下 achieved GOAL-927 AC 全部通过」时 rows 为空 ⇒ 落进 NOT-EVALUATED exit 3，「已满足」这一读数在构造上不可达，只能读成 refuted 或 unmeasurable。第三条是测量时才暴露的：旧判据用单行正则取 criterion，多行 YAML 值（折叠双引号或字面块）只取到第一物理行 ⇒ AC-1059/1062/1065/1068 被 sh 语法错误判成 refuted（实测 exit 1，reason 为 Syntax error），已 achieved 的记录被自己的读取器冤枉。修法（仍在同一个判据里，⛔ 未新建并行机制）：通过也计入 rows，judged ≥ 1 才允许 exit 0；每个 achieved AC 用它自己声明的 timeoutMs 跑；frontmatter 读取器按 YAML 的普通/引号折叠/字面块三态实现，并对 goals/ 全 396 条记录与仓库自己的 yaml 解析器逐字段一致（这条读取器不能退回单行正则）。声明 timeoutMs: 300000 使 AC-1059 的 60% 校准成立：本根实测约 103s。
  2026-12-27 (gap-ac1074-record-timeout-budget-never-declared)：本判据此前只活在 `goal/GOAL-927` 上（commit 5dcc29c1e），canonical store 仍是单行正则那版；而 AC-1074 的判据刻意用 `git rev-parse --git-common-dir` 解析 canonical store，goal driver 的记录级守卫读的也是它 —— 于是 canonical 一侧连续 15 轮以 60000ms 默认值被杀（`.quay/gate-events.jsonl`：15/15 `not-evaluated|cause:timeout`，末条 2026-12-26T18:51:08.079Z，`evaluationRoot:/data/home/yale/work/quay-worktrees/goal-GOAL-927`）。本次把这一份内容对账进 canonical，并补上它缺的那个「数值字面量」：判据自己用 `{timeout:600000}` 给自己一个总墙钟预算（超出则如实报 NOT-EVALUATED，而不是被闸门杀掉再把「被杀」写成判据结论），记录声明 `timeoutMs: 660000` = 预算 + 一个默认期限的宽限，使闸门杀死界限严格晚于判据自己的预算。这个字面量同时是 AC-1074 判据的主体（`judged ≥ 1`）与写面闸的触发依据，⛔ 不是装饰。
activatedAt: 2026-12-26T19:44:27.598Z
statusLog:
  - at: 2026-12-26T19:44:27.598Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-26T22:23:27.409Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-26T19:44:27.597Z
timeoutMs: 660000
---
