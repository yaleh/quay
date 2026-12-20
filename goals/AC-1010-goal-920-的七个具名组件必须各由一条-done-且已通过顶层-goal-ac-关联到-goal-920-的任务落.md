---
id: AC-1010
title: GOAL-920 的七个具名组件必须各由一条 done 且已通过顶层 goal_ac 关联到 GOAL-920 的任务落地，并有非空生产产物
status: achieved
kind: criterion
goal: GOAL-920
criterion: >-
  node -e "

  const fs=require('fs');

  const NEED={
   canonicalSectionContract:{task:'gap-quay-semantic-section-contract-cache',artifact:'packages/quay/src/kernel/shape-sections.ts'},
   semanticCache:{task:'gap-quay-semantic-section-contract-cache',artifact:'packages/quay/src/semantic/semantic-store.ts'},
   dirtyMaintenance:{task:'gap-quay-task-semantic-maintenance-routine',artifact:'plugin/scripts/task-semantic-routine.ts'},
   frozenReportRun:{task:'gap-quay-full-history-report-generation',artifact:'packages/quay/src/report/report-service.ts'},
   mapReduce:{task:'gap-quay-report-claude-map-reduce-execution',artifact:'packages/quay/src/report/report-map-reduce.ts'},
   persistentRunState:{task:'gap-quay-full-history-report-generation',artifact:'packages/quay/src/report/report-run-store.ts'},
   webUi:{task:'gap-quay-report-webui-delivery',artifact:'packages/quay/src/serve/report-routes.ts'}
  };

  const fmOf=(p)=>{let t;try{t=fs.readFileSync(p,'utf8')}catch(e){return
  null}const a=t.split('---');return a.length>2?a[1]:null};

  const bad=[],ne=[];

  for(const k of Object.keys(NEED)){
   const e=NEED[k];
   const fm=fmOf('tasks/'+e.task+'.md');
   if(fm===null){bad.push(k+': task '+e.task+' is unreadable');continue}
   const sm=/^status:[ \t]*(\S+)/m.exec(fm);const st=sm?sm[1]:'';
   if(st!=='done')bad.push(k+': linked task '+e.task+' status='+JSON.stringify(st));
   const gm=/^goal_ac:[ \t]*(\S+)/m.exec(fm);
   if(!gm){bad.push(k+': linked task '+e.task+' carries no top-level goal_ac — its landing is not tied to a GOAL-920 criterion');}
   else{
    const ac=gm[1];let hit=null;
    try{for(const f of fs.readdirSync('goals')){if(f.indexOf(ac+'-')===0){hit='goals/'+f;break}}}catch(err){hit=null}
    if(!hit)bad.push(k+': goal_ac='+ac+' names no criterion file under goals/');
    else{const gfm=fmOf(hit);const rm=gfm?/^goal:[ \t]*(\S+)/m.exec(gfm):null;const g=rm?rm[1]:'';if(g!=='GOAL-920')bad.push(k+': goal_ac='+ac+' belongs to '+JSON.stringify(g)+', not GOAL-920')}
   }
   let sz=-1;try{sz=fs.statSync(e.artifact).size}catch(err){sz=-1}
   if(!(sz>0))bad.push(k+': artifact '+e.artifact+' is missing or empty');
  }

  if(ne.length){console.error('NOT-EVALUATED: '+ne.join(' | '));process.exit(3)}

  if(bad.length){console.error('UNMET: '+bad.join(' | '));process.exit(1)}

  console.log(JSON.stringify({subsystems:Object.keys(NEED)}));

  "
expect: 退出 0 意味着：GOAL-920
  退出条件①点名的七个组件（canonicalSectionContract/semanticCache/dirtyMaintenance/frozenReportRun/mapReduce/persistentRunState/webUi）各自映射到一条具名任务，该任务在
  Provider ABI 里 status='done'、带顶层 goal_ac、该 AC 属于
  GOAL-920，且其声明的生产产物文件存在且非空。映射与产物路径是 criterion 内固定写死的（不依赖报告载体自报），因此它是「任务落地 + ABI
  关联 + 可复核产物」的直接读数；任一项不符 ⇒ exit 1。本 AC 是 proposal
  `gap-goal920-exit-condition1-…` 的轻量重提：原提案的 `subsystems` 自报投影形态被用户 2026-12-20
  驳回。
origin: "用户 2026-12-20 明确授权「按你的建议处理」；按建议 #1 驳回 proposal task
  `gap-goal920-exit-condition1-task-landing-linkage-uncovered` 的当前文本（其
  `subsystems` 映射由报告服务自报，落地证据退化为字段存在性），以「固定 7 个 task id + 固定产物路径，直接读 tasks/*.md
  与 goals/*.md」的轻量 AC 重提。原提案候选 id AC-996 已被 GOAL-921 占用，按建议改 ID 为 AC-1010。实测依据：7
  个组件任务现在全部 done，但除 webui（goal_ac=AC-989）外 5 个任务无顶层 goal_ac；因此本 criterion 当前读
  exit 1，是诚实的关联缺口。"
activatedAt: 2026-12-20T03:15:34.999Z
statusLog:
  - at: 2026-12-20T04:47:31.170Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
