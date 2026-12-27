---
id: gap-goal920-exit-condition5-shared-global-concurrency-fairness-uncovered
title: GOAL-920 充分性 insufficient：退出条件⑤的「多 workspace
  共用有界全局并发且调度公平」在域判据零读数（globalMaxConcurrency / peakGlobalInFlight /
  maxWaitAdmissions 各 0 命中）⇒ 提 option (a)：新加一条 criterion（候选 id 见 §四）
status: needs-human
labels:
  - gap
  - defect
  - goal-sufficiency
parent: null
children: []
extra:
  schema: execution
---
**type:** proposal

## Proposal

**结论｜option (a)：给 GOAL-920 新加一条 criterion（候选 id `AC-1088`，由人指定），收退出条件⑤里目前整条零读数的分句「多 workspace 共用有界全局并发且调度公平」。** 判据两条腿：

- **① 生产侧对账（criterion 自己重算，不信自报布尔）**：`.quay/report-goal-920-coldstart.json` 的 `warmup.fairness` 必须带 `runDoc` 指回它声称来源的 coordinator host 级 run 文档，并与之逐字段对账 `runId / config.globalMaxConcurrency / config.workspaceMaxConcurrency / readings.peakGlobalInFlight / readings.peakPerWorkspace / admissions / maxWaitAdmissions`；该 run 的声明预算必须是目标 S5 自己写下的 **host 级 16、per-workspace ≤8**；并且三条性质当场成立——**有界真的绑定过**（`Σceiling > 16` ∧ `maxWaitAdmissions ≥ 1`）、**共用真的同时发生**（`peakGlobalInFlight > 最忙单个 workspace 的 peak`：全局峰值不能被单个 workspace 解释，才证明两个 workspace 同时占用同一预算）、**没有整条 workspace 被饿死**（每条 `state=completed` ∧ `progress.coverageComplete` ∧ `remainingEligible=0`）。
- **② 公平规则见证**：既有 `plugin/test/semantic-warmup-global-concurrency.test.mjs` 的三个具名臂 B1（host 16 / 每 workspace 8 的硬顶、借出空闲槽、被饿 workspace 在下一个释放槽被接收）、B2（三个 workspace 的真实延迟调用下用独立计数器读同一预算）、B3（借出直到自身 ceiling）全绿且在 TAP 输出里具名可见。这条腿是必需的：运行时「谁先被接收」是顺序性质，只有该测试的顺序化见证能证明；生产侧只证「预算被共用、绑定、没有整条饿死」。

⛔ 不改退出条件文本——S5 已经把 16/8/公平轮转写成验收面，删掉这句话就等于允许「每 workspace 各自 concurrency 相乘」。⛔ 本任务不写 goal store、⛔ 不翻任何 GOAL/criterion 状态、⛔ 不建 criterion、⛔ 不实现投影。

**触发读数（本任务生成轮当场取，逐字）**

```
.quay/goal-sufficiency-followup.json  entries["GOAL-920"] =
  { key: "64c9ce4a8f99844f411c2edf2767d966b773842e93772b057dffe86eaf5575e4",
    since: "2026-12-27T13:11:50.090Z",
    filedAt: "2026-12-27T13:40:41.789Z" }

.quay/goal-round.jsonl 最后一轮 (ts=2026-12-27T13:41:08.219Z) 的 fact 逐字：
  {"name":"goal-sufficiency",
   "value":{"sufficiency":{"goal":"GOAL-920","verdict":"insufficient"}},
   "state":"verified","reason":"sufficiency=insufficient（在域 AC 22 条）"}
```

**诚实读数（不夸大跨轮时长）**：GOAL-920 的 `insufficient` 是**刚翻过来的**——`13:12:19` 与 `13:41:08` 两轮 `insufficient`，此前连续 12 轮是 `covered`（最后一轮 covered = `12:42:16`）。全量 71 轮 / 278 条 `goal-sufficiency` fact 中 GOAL-920 分布为 `covered 59 / insufficient 7 / not-evaluated 2`。所以本任务不声称「长期卡死」，只声称：**这一版判据集在当前判官眼里不足以覆盖退出条件**，而下列零读数说明了它可能缺在哪。注：`13:27:43` 生产冷启动载体刚被刷新（`producerBinding.producedAt`），两次 `insufficient` 正好把它夹在中间——但判官只落 verdict，不落理由，本任务不替它编理由。

**负控制（同一抽取谓词，证明它不是恒读 insufficient）**：同一轮里 `GOAL-918 = covered`、`GOAL-926 = covered`、`GOAL-927 = insufficient`、`GOAL-929 = insufficient`。

**在域判据集合（直接量，本任务当场取）**

```
$ grep -l '^goal: GOAL-920' goals/AC-*.md | wc -l   →  22
achieved 20 条：AC-989 990 991 993 994 1001 1002 1004 1005 1006 1007 1008 1009 1010 1011 1012 1021 1023 1049 1075
active    2 条：AC-1020、AC-1087
```

### 一、当前未被覆盖的那句话（逐字）

`goals/GOAL-920-quay-task-semantic-extraction-and-full-history-reporting.md:34`，`## 退出条件` 第 5 条逐字：

> 5. 全历史冷启动支持 continuous drain、checkpoint/resume、recent-first 与 anti-starvation；**多 workspace 共用有界全局并发且调度公平**，任务/缓存/失败相互隔离；warmup preview 显示 snapshot 与覆盖率，不能冒充正式完整报告。

**未被覆盖 = 本条第 2 分句的前半**：`多 workspace 共用有界全局并发且调度公平`。

**为什么它不是措辞问题（S5 是本目标的验收面本身）**：`GOAL-920…md:24`，`## 范围` S5 逐字：「host-wide concurrency cap 16、per-workspace 动态上限不高于 8，workspace 间公平轮转」。删掉退出条件⑤的这一分句，S5 的这条预算就退化成注释：四个 workspace 各自 concurrency 8 就可以合法地放出 32 个并发调用，而没有任何判据会红。

### 二、为什么现有 22 条在域判据不覆盖它（零计数 + 命中样本 + 负控制）

谓词在**22 条在域判据的全文**（frontmatter + criterion + expect + origin）上计数，case-insensitive：

```
'peakGlobalInFlight'   -> ZERO
'globalMaxConcurrency' -> ZERO
'maxWaitAdmissions'    -> ZERO
'admissions'           -> ZERO
'全局并发'              -> ZERO
'调度公平'              -> ZERO
'warmup-projects'      -> ZERO
'semantic-warmup-global-concurrency' -> ZERO          ← 公平见证测试零引用
'fairness'             -> AC-994:1                    ← 唯一命中：`d.warmup.fairnessVerified===true`
'concurrency'          -> AC-994:3                    ← 命中样本：`benchmark.concurrencyTested ⊇ [4,8,16]`（两次）+ expect 里的「concurrency 4/8/16 的实测数据」
负控制（同一谓词对已知为真的样本）：'peakGlobalInFlight' 在 plugin/scripts/coldstart-warmup-carrier.ts 命中 7，
                                     'maxWaitAdmissions' 在同一文件命中 6  ⇒ 谓词本身不是恒零
```

**为什么命中样本不是覆盖**：

1. **`concurrencyTested ⊇ [4,8,16]` 是「臂矩阵」，不是「host 预算」。** 那三个值是三个**各自独立**的 run 的 `--concurrency`（`coldstart-warmup-carrier.ts` 的 `runArm({concurrency})`），每个 run 单看都是 c/c；把它们并起来读，只证明「以 4/8/16 各跑过一次」，不证明「一次 run 里多 workspace 共用一个 ≤16 的预算」。
2. **`fairnessVerified` 是同一生产者内部算出的布尔，且它的 cap 来自臂参数。** 本轮生产载体逐字：`{"runId":"coldstart-production-c2-20261227132743","globalCap":2,"workspaceCap":2,"peakGlobalInFlight":2,"perWorkspacePeak":{"prod-a":2,"prod-b":2},"admissions":6,"maxWaitAdmissions":1,"reasons":[]}`——**`globalCap` 与 `workspaceCap` 都等于该臂的 `concurrency`（2）**，其代码来源是 `plugin/scripts/coldstart-warmup-carrier.ts:1657-1658`（`globalCap: fairnessRun?.concurrency ?? 0`、`workspaceCap: fairnessRun?.concurrency ?? 0`），随后的自检（`:1668,1672`）再拿这两个数去比 peak。⇒ 「共用」这件事在该读数里**结构上无法表达**：`globalCap === workspaceCap` 恰好就是 slot scheduler 存在要防的「每 workspace 私有预算」形态。
3. **该读数今天甚至不能证明两个 workspace 同时占用过预算。** 逐字：`peakGlobalInFlight = 2`，而 `perWorkspacePeak = {prod-a: 2, prod-b: 2}` ⇒ 全局峰值等于单个 workspace 的峰值，与「两个 workspace 严格轮流各跑 2」完全相容。共用/重叠在读数上不可分辨。
4. **布尔不可对账。** `warmup.fairness` 的类型（`coldstart-warmup-carrier.ts:379`）里**没有 `runDoc`**，所以读者无法把它指回产生它的 coordinator 文档；而同一载体的 `isolation` 块**有** `runDoc`（`:294` 声明、`:868-872` 生成）。同一个载体里，隔离是可对账的，预算不是。
5. **公平规则本身零引用。** `plugin/test/semantic-warmup-global-concurrency.test.mjs:135,197,237` 的 B1/B2/B3 就是这条分句的机械见证（本任务实测 `3/3 pass`，0.673s），但 22 条在域判据里**没有任何一条**叫它（上面 `'semantic-warmup-global-concurrency' -> ZERO`）。

**为什么不是 option (b)（不改退出条件）**：见 §一末尾——16/8 与「workspace 间公平轮转」是 S5 写下的验收面；而且这条分句的机制**已经存在并且被测过**（§三），缺的只是「生产载体投影 + criterion 对账」。改措辞会把一个已实现、已验证的机制从验收面上撤下来。

### 三、为什么加这一条 criterion 能收口（机制已存在，缺投影与对账）

- **预算声明真源**：`packages/quay/src/cli/semantic-warmup.ts:1325` `DEFAULT_PROJECTS_GLOBAL_MAX_CONCURRENCY = 16`、`:1327` `DEFAULT_PROJECTS_WORKSPACE_MAX_CONCURRENCY = 8`。
- **执行真源**：`plugin/scripts/semantic-warmup-global-slot.ts:9-11` 两个硬顶 + `:34` 读数定义（`peakGlobal`/`peakPerWorkspace` 在**接收那一刻**更新，`maxWaitAdmissions` 数「一次请求等过几次接收」）。
- **机制载体**：`packages/quay/src/core/semantic-warmup-carriers.ts:341-342`（`quay-semantic-warmup-projects-run/v1`，目录 `.quay/semantic-cache/warmup-projects`）、`:396-405`（`ProjectsRunReadings{peakGlobalInFlight,peakPerWorkspace,admissions,maxWaitAdmissions,globalMaxConcurrency,workspaceMaxConcurrency}`）。
- **合并语义（criterion 必须照它写，否则会恒假）**：`plugin/scripts/semantic-warmup-coordinator.ts:475-483` 对多次 invocation 取 **peaks 的 max**、但 `admissions` **覆盖为最后一次**、`maxWaitAdmissions` 取 max。⇒ 载体可以把 admissions 跨 invocation 求和（carrier `:1265-1272` 正是如此），所以判据只能用 `carrier.admissions ≥ doc.admissions`，不能要求相等。
- **盘上已有真文档**（本任务当场读）：`.quay/coldstart/production/host/.quay/semantic-cache/warmup-projects/coldstart-production-c2-20261227132743/run.json` → `state=completed`、`config={globalMaxConcurrency:2, workspaceMaxConcurrency:2}`、`readings={peakGlobalInFlight:2, peakPerWorkspace:{prod-a:2,prod-b:2}, admissions:2, maxWaitAdmissions:1}`、两个 workspace `ceiling=2, effectiveConcurrency=1, remainingEligible=0, coverageComplete=true`。⇒ **机制读数齐全，只差把文档指针与文档自报的预算投影进载体**。

所以本 criterion 不是要新能力，而是三条已经存在的东西第一次被接起来：**机制文档 ← 载体投影 ← goal 判据**。任一侧被改写，criterion 都取假。

### 四、拟加的 criterion（逐字，供人审；id 由人指定，候选 `AC-1088`）

```yaml
id: AC-1088                    # 候选；由人指定（现存最大 = AC-1087）
title: GOAL-920 的冷启动必须证明「多 workspace 共用有界全局并发且调度公平」——宿主预算 16/≤8 由 coordinator 文档对账、峰值证同时占用、无整条 workspace 饿死，且公平规则由既有 B1/B2/B3 具名见证
kind: criterion
goal: GOAL-920
status: active                # 由人激活
criterion: |-
  node -e "
  const fs=require('fs'),path=require('path'),cp=require('child_process');
  const C='.quay/report-goal-920-coldstart.json';
  let d;try{d=JSON.parse(fs.readFileSync(C,'utf8'))}catch(e){console.error('NOT-EVALUATED: cold-start carrier unavailable: '+e.message);process.exit(3)}
  const F=d&&d.warmup&&d.warmup.fairness;
  if(!F||typeof F!=='object'){console.error('NOT-EVALUATED: carrier declares no warmup.fairness block — the host-wide slot budget has no production reading');process.exit(3)}
  const docRel=typeof F.runDoc==='string'?F.runDoc.trim():'';
  if(docRel===''){console.error('NOT-EVALUATED: warmup.fairness carries no runDoc pointer — the projected budget cannot be reconciled with the coordinator run it claims to come from');process.exit(3)}
  const docPath=path.resolve(docRel);
  let doc;try{doc=JSON.parse(fs.readFileSync(docPath,'utf8'))}catch(e){console.error('NOT-EVALUATED: coordinator run document unreadable at '+docPath+': '+e.message);process.exit(3)}
  if(!doc||doc.schema!=='quay-semantic-warmup-projects-run/v1'){console.error('NOT-EVALUATED: '+docPath+' is not a warmup-projects run document (schema='+JSON.stringify(doc&&doc.schema)+')');process.exit(3)}
  const bad=[],ne=[];
  const cfg=doc.config||{},rd=doc.readings||{},W=Array.isArray(doc.workspaces)?doc.workspaces:[],pk=rd.peakPerWorkspace||{},fp=F.perWorkspacePeak||{};
  if(F.runId!==doc.runId)bad.push('carrier fairness.runId='+JSON.stringify(F.runId)+' but the run document is '+JSON.stringify(doc.runId));
  if(cfg.globalMaxConcurrency!==16)bad.push('coordinator config.globalMaxConcurrency='+JSON.stringify(cfg.globalMaxConcurrency)+' — the goal declares a host-wide cap of 16, so a run at another budget cannot stand as that reading');
  if(!(Number.isFinite(cfg.workspaceMaxConcurrency)&&cfg.workspaceMaxConcurrency>=1&&cfg.workspaceMaxConcurrency<=8))bad.push('coordinator config.workspaceMaxConcurrency='+JSON.stringify(cfg.workspaceMaxConcurrency)+' — the goal declares a per-workspace ceiling of at most 8');
  if(F.globalCap!==cfg.globalMaxConcurrency)bad.push('carrier fairness.globalCap='+JSON.stringify(F.globalCap)+' disagrees with coordinator config.globalMaxConcurrency='+JSON.stringify(cfg.globalMaxConcurrency)+' — the projection is not the mechanism budget');
  if(F.workspaceCap!==cfg.workspaceMaxConcurrency)bad.push('carrier fairness.workspaceCap='+JSON.stringify(F.workspaceCap)+' disagrees with coordinator config.workspaceMaxConcurrency='+JSON.stringify(cfg.workspaceMaxConcurrency));
  if(Number(F.peakGlobalInFlight)!==Number(rd.peakGlobalInFlight))bad.push('carrier fairness.peakGlobalInFlight='+JSON.stringify(F.peakGlobalInFlight)+' disagrees with coordinator readings.peakGlobalInFlight='+JSON.stringify(rd.peakGlobalInFlight));
  const fk=Object.keys(fp).sort(),dk=Object.keys(pk).sort();
  if(fk.join('|')!==dk.join('|'))bad.push('carrier perWorkspacePeak names ['+fk.join(',')+'] while the run document names ['+dk.join(',')+']');
  for(const k of dk)if(Number(fp[k])!==Number(pk[k]))bad.push('carrier perWorkspacePeak['+k+']='+JSON.stringify(fp[k])+' disagrees with coordinator reading '+JSON.stringify(pk[k]));
  if(!(Number(F.admissions)>=Number(rd.admissions)&&Number(rd.admissions)>=1))bad.push('admissions do not reconcile: carrier='+JSON.stringify(F.admissions)+', run document='+JSON.stringify(rd.admissions)+' (the carrier may sum per-invocation admissions, the document may hold the last invocation, but the last invocation must show at least one grant)');
  if(!(Number(F.maxWaitAdmissions)>=Number(rd.maxWaitAdmissions)&&Number(rd.maxWaitAdmissions)>=1))bad.push('the shared cap never made a request wait: carrier maxWaitAdmissions='+JSON.stringify(F.maxWaitAdmissions)+', run document='+JSON.stringify(rd.maxWaitAdmissions)+' — a run whose demand never exceeded the budget measures no sharing');
  if(!(Number(rd.peakGlobalInFlight)<=cfg.globalMaxConcurrency))bad.push('peak global in-flight '+JSON.stringify(rd.peakGlobalInFlight)+' exceeded the declared host-wide cap '+JSON.stringify(cfg.globalMaxConcurrency));
  if(!(Number(rd.peakGlobalInFlight)>=2))bad.push('peak global in-flight '+JSON.stringify(rd.peakGlobalInFlight)+' — one call at a time is not a shared budget');
  if(W.length<2)bad.push('the coordinated run holds '+W.length+' workspace row(s) — a host budget shared by one workspace is a private budget');
  const served=W.filter((w)=>Number(pk[w.name])>=1);
  if(served.length<2)bad.push('only '+served.length+' workspace(s) ever had a call in flight — the budget was not shared');
  for(const w of W){const p=Number(pk[w.name]);if(!(p<=cfg.workspaceMaxConcurrency))bad.push('workspace '+JSON.stringify(w.name)+' peak '+JSON.stringify(p)+' exceeded the per-workspace ceiling '+JSON.stringify(cfg.workspaceMaxConcurrency))}
  const busiest=W.length?Math.max.apply(null,W.map((w)=>Number(pk[w.name])||0)):0;
  if(!(Number(rd.peakGlobalInFlight)>busiest))bad.push('peak global in-flight '+JSON.stringify(rd.peakGlobalInFlight)+' does not exceed the busiest single workspace peak '+busiest+' — no instant proves two workspaces were in flight at the same time');
  const sumCeiling=W.reduce((n,w)=>n+Number(w.ceiling||0),0);
  if(!(sumCeiling>cfg.globalMaxConcurrency))bad.push('workspace ceilings sum to '+sumCeiling+', at or under the host-wide cap '+JSON.stringify(cfg.globalMaxConcurrency)+' — the cap never binds, so this run cannot measure a SHARED budget');
  for(const w of W){
   if(w.state!=='completed')bad.push('workspace '+JSON.stringify(w.name)+' state='+JSON.stringify(w.state)+' — a workspace that did not finish was starved, not scheduled');
   if(!(w.progress&&w.progress.coverageComplete===true))bad.push('workspace '+JSON.stringify(w.name)+' progress.coverageComplete is not true');
   if(w.remainingEligible!==0)bad.push('workspace '+JSON.stringify(w.name)+' remainingEligible='+JSON.stringify(w.remainingEligible)+' — its frozen set was not drained');
  }
  if(d.warmup.fairnessVerified!==true)bad.push('carrier warmup.fairnessVerified is not true — the producer itself does not claim a fairness reading');
  if(Array.isArray(F.reasons)&&F.reasons.length>0)bad.push('carrier fairness.reasons is non-empty: '+F.reasons.join('; '));
  const T='plugin/test/semantic-warmup-global-concurrency.test.mjs';
  const ARMS=['B1 — the scheduler caps at 16 host-wide and 8 per workspace','B2 — a coordinated run over three workspaces','B3 — with two coordinated workspaces idle'];
  if(!fs.existsSync(T))ne.push('witness test absent: '+T);
  if(ne.length){console.error('NOT-EVALUATED: '+ne.join(' | '));process.exit(3)}
  const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',T],{encoding:'utf8',maxBuffer:67108864});
  const out=String(r.stdout||'');
  if(r.status!==0)bad.push('the fairness witness test is red (exit '+r.status+')');
  for(const n of ARMS)if(out.indexOf('# Subtest: '+n)<0)bad.push('the witness lost its named arm: '+n);
  if(bad.length){console.error('UNMET: '+bad.join(' | '));process.exit(1)}
  console.log(JSON.stringify({runId:doc.runId,globalMaxConcurrency:cfg.globalMaxConcurrency,workspaceMaxConcurrency:cfg.workspaceMaxConcurrency,peakGlobalInFlight:rd.peakGlobalInFlight,workspaces:W.length,admissions:rd.admissions,maxWaitAdmissions:rd.maxWaitAdmissions,witnessArms:ARMS.length}));
  "
expect: 退出 0 意味着：①生产侧——`.quay/report-goal-920-coldstart.json` 的 `warmup.fairness` 带 `runDoc`，该文件是 `quay-semantic-warmup-projects-run/v1`，`runId` 两侧一致；coordinator 的 `config.globalMaxConcurrency` 恰为 16（S5 声明的 host 级上限）、`config.workspaceMaxConcurrency ∈ [1,8]`（S5 的每 workspace 上限），载体的 `globalCap`/`workspaceCap`/`peakGlobalInFlight`/`perWorkspacePeak` 与文档逐字段相等，`carrier.admissions ≥ doc.admissions ≥ 1`、`carrier.maxWaitAdmissions ≥ doc.maxWaitAdmissions ≥ 1`（载体可跨 invocation 求和/取 max，文档记最后一次，故只能取 ≥）；`peakGlobalInFlight ≤ 16`、≥2、且**严格大于最忙单个 workspace 的 peak**（否则两个 workspace 是否同时占用同一预算不可分辨）；≥2 个 workspace，≥2 个曾有过 in-flight；每个 workspace 的 peak ≤ 8；冻结 ceiling 之和 > 16（证明 cap 真的绑定）；每条 workspace `state='completed'`、`progress.coverageComplete=true`、`remainingEligible=0`（没有任何一条被饿死）；`warmup.fairnessVerified=true` 且 `fairness.reasons` 为空（布尔必须与字段一致，不能是唯一证据）。②公平规则——`plugin/test/semantic-warmup-global-concurrency.test.mjs` 全绿，且 TAP 里具名出现 B1/B2/B3 三臂。载体/`runDoc`/coordinator 文档/见证测试文件缺席或不可读 ⇒ exit 3（not-evaluated，不是 pass）；任一字段不符或任一性质不成立 ⇒ exit 1。**16 与 8 不是本判据新造的阈值**，它们是目标 `## 范围` S5 自己声明的预算（`GOAL-920…md:24`）；若人要改预算，须同步改 S5 与本判据，⛔ 不得让判据静默接受任意数字（那样「共用有界」就不可取假）。**诚实边界**：生产侧证的是「预算被共用、绑定过、没有整条 workspace 被饿死」；运行时「谁先被接收」的顺序性质由 B1/B2/B3 的顺序化见证承担，本判据不声称生产载体证明了运行时公平顺序。本判据只收退出条件⑤的这一分句，不退休 AC-994 / AC-1005 / AC-1008。
```

### 五、边界（诚实）

- 本 criterion 只收退出条件⑤的**「多 workspace 共用有界全局并发且调度公平」**这一分句。⑤ 的其余分句在域内已有判据：continuous drain / recent-first / anti-starvation → AC-1005（其 expect 自己写明「本 AC 只收退出条件⑤第 1 分句」）；isolation 与 warmup preview → AC-1008；checkpoint/resume 的 carrier 布尔 → AC-994、报告侧 recovery → AC-1009。
- **今天它会 exit 3**（载体 `warmup.fairness` 无 `runDoc`：`coldstart-warmup-carrier.ts:379` 的类型里没有这个键）。这是正确的 not-evaluated：投影不存在时不能假装测过。**投影一旦加上，今天的生产读数会 exit 1**：`globalCap=2`（≠16）、`peakGlobalInFlight=2` 不大于最忙 workspace peak 2、冻结 ceiling 之和 4 ≯ 16 ——三条都当场不成立。
- **达成它需要更重的一次生产冷启动**（≥3 个 workspace、各自 ceiling 8、需求足以让 cap 绑定）。这是这条分句的真实成本；把它压到「cap=2 的两个 workspace」就等于取消这条分句。批量/workspace 数在 carrier 参数面上可配，不是新基建。
- 本 criterion **不要求**真实 Claude 调用（那属 AC-1004/退出条件④）、**不要求** real project roots（AC-1020 管）、**不要求** batch=10 的 scale 臂（AC-994 管）。
- 载体 `warmup.fairness` 的字段形状是**提案**，不是圣旨：实现方若改形状，本 criterion 同步改，但 expect 的语义（预算必须来自 coordinator 文档、峰值必须证同时占用、无整条饿死、公平规则由 B1/B2/B3 见证）必须保持不变。
- criterion 成本实测：见证测试 3 臂 **0.673s**（本任务 `time node --test …` 读数），远低于任何 goal-gate 界。

## Needs-Human

阻碍原因：GOAL-920 的充分性判官给出 `insufficient`（在域 22 条判据），而退出条件⑤的「多 workspace 共用有界全局并发且调度公平」在域内**零读数**（§二 计数表）；另**没有任何机制消费这个 verdict**，若无人改判据集或退出条件，目标会一直停在 `active`。

要人裁定的三件事：

1. **采纳 / 驳回候选 `AC-1088`**（§四 的 `title` / `criterion` / `expect` 三处可改；`criterion` 已本任务当场 19 臂干跑，见 §E6）。
2. **若驳回**，须同时给出二选一：①「退出条件⑤这一分句改措辞」；②「该分句由哪条既有判据承接」——否则本目标会继续停在 `insufficient`。
3. **采纳后由人（或 `quay goal` CLI）创建并激活该 criterion**；本任务 ⛔ 不写 goal store、⛔ 不翻任何状态、⛔ 不建 criterion。

## AC

- [x] AC1｜**触发读数在场且带负控制。** 贴 `.quay/goal-sufficiency-followup.json` 的 `entries["GOAL-920"]`（key/since/filedAt）与最后一轮 `goal-sufficiency` fact 逐字，并**诚实标注这是刚翻转的两轮**（13:12 / 13:41 `insufficient`，此前 12 轮 `covered`），附全量分组 `GOAL-920 covered 59 / insufficient 7 / not-evaluated 2` 与同轮 `GOAL-918/926=covered`、`GOAL-927/929=insufficient` 作负控制（§E1）。
- [x] AC2｜**未覆盖原话逐字 + 零覆盖有三重证据。** §一 逐字引用 `goals/GOAL-920…md:34` 退出条件第 5 条并点名「多 workspace 共用有界全局并发且调度公平」；§二 贴 10 个谓词 × 22 条在域判据的计数（6 个 ZERO、`fairness`=1、`concurrency`=3、见证测试名 ZERO）、逐条解释为什么两个命中样本不是覆盖、并给同一谓词对机制源码的负控制（`peakGlobalInFlight`=7、`maxWaitAdmissions`=6）（§E2/E3）。
- [x] AC3｜**「机制已存在但生产载体未投影」同时成立。** 贴 `semantic-warmup.ts:1325/1327`（16/8）、`semantic-warmup-global-slot.ts:9-11,34`（硬顶与直接量）、`semantic-warmup-carriers.ts:341-342,396-405`（载体 schema 与 readings）、`semantic-warmup-coordinator.ts:475-483`（peaks 取 max / admissions 覆盖 ⇒ 判据必须用 ≥）、载体 `:379`（fairness 类型无 `runDoc`）与 `:1657-1658`（cap 来自臂 concurrency）、`isolation` 的 `runDoc` 先例 `:294,:868-872`，以及盘上真文档的逐字 config/readings（§E4）。
- [x] AC4｜**拟加 criterion 当场干跑，19 臂 + 见证腿负控制，各臂用的是同一份 criterion 文本。** A（真仓当前载体）exit 3；B（诚实合成：3 workspace、ceiling 8、host 16、peak 16 > 最忙 ws 8）exit 0；C1–C13 各 exit 1；C14–C15 exit 3；D1（见证臂改名）与 D2（见证测试红）exit 1。并贴「从任务体抽出的 criterion 与干跑用的 `criterion.js` `diff` 为空」（§E6）。
- [x] AC5｜**未改任何状态。** `git status --porcelain goals/` 为空；本任务只 `task_write` 本任务文件，未修改其它 `tasks/*.md`；未跑 `goal_write`/`task_write(record)`/`lifecycle_*`（§E7）。

## DoD

一条可被人直接采纳或驳回的 criterion 提案：含逐字 `criterion`（§四）、零覆盖计数与命中样本与负控制（§二）、机制真源代码行（§三）、19 臂干跑读数（§E6）；采纳后由人创建并激活候选 `AC-1088`，再由实现任务把 `runDoc` 与 coordinator 自报预算投影进 `plugin/scripts/coldstart-warmup-carrier.ts` 的 `warmup.fairness`（并把 cap 改为读 `readProjectsRun(...).config`，而不是臂的 `concurrency`），跑一次满足 16/≤8 且 cap 绑定的多 workspace 冷启动，载体刷新后本 criterion 转绿（⛔ 本任务不实现）。若人驳回，须同时给出「退出条件⑤这一分句改措辞」或「该分句由哪条判据承接」的裁定，否则本目标会继续停在 `insufficient`。

## Evidence

**E1 — 触发读数与负控制（AC1）**：见 §Proposal 开头两块逐字引用；`filedAt = 2026-12-27T13:40:41.789Z` 由本次 spawn 写入。同一轮负控制与全量分组见 §Proposal「诚实读数」「负控制」两段（源：`.quay/goal-round.jsonl` 71 轮 / 278 fact）。

**E2 — 在域集合（AC2 前提，直接量）**

```
$ grep -l '^goal: GOAL-920' goals/AC-*.md | wc -l   →  22
achieved 20（AC-989 990 991 993 994 1001 1002 1004 1005 1006 1007 1008 1009 1010 1011 1012 1021 1023 1049 1075）
active    2（AC-1020、AC-1087）
```

**E3 — 谓词计数 + 命中样本 + 负控制（AC2）**

```
$ files=$(grep -l '^goal: GOAL-920' goals/AC-*.md); for p in ...; do grep -oi "$p" $files | wc -l; done
peakGlobalInFlight 0 | globalMaxConcurrency 0 | maxWaitAdmissions 0 | admissions 0
全局并发 0 | 调度公平 0 | warmup-projects 0 | semantic-warmup-global-concurrency 0
fairness 1   → goals/AC-994…md:41  `…&&d.warmup.fairnessVerified===true&&…`
concurrency 3 → goals/AC-994…md:39 (×2 `d.benchmark.concurrencyTested`) :52（expect「concurrency 4/8/16 的实测数据」）
负控制（同一谓词、已知为真样本）：grep -c peakGlobalInFlight plugin/scripts/coldstart-warmup-carrier.ts → 7
                                 grep -c maxWaitAdmissions plugin/scripts/coldstart-warmup-carrier.ts → 6
```

**E4 — 机制真源 vs 载体投影（AC3）**

```
packages/quay/src/cli/semantic-warmup.ts:1325  DEFAULT_PROJECTS_GLOBAL_MAX_CONCURRENCY = 16
packages/quay/src/cli/semantic-warmup.ts:1327  DEFAULT_PROJECTS_WORKSPACE_MAX_CONCURRENCY = 8
plugin/scripts/semantic-warmup-global-slot.ts:9-11  「globalCap … (default 16)」/「workspaceCap … (default 8)」
plugin/scripts/semantic-warmup-global-slot.ts:34    「peakGlobal/peakPerWorkspace 在 ADMISSION 那一刻更新；maxWaitAdmissions 数等过几次接收」
packages/quay/src/core/semantic-warmup-carriers.ts:341-342  schema quay-semantic-warmup-projects-run/v1；目录 .quay/semantic-cache/warmup-projects
packages/quay/src/core/semantic-warmup-carriers.ts:396-405  ProjectsRunReadings
plugin/scripts/semantic-warmup-coordinator.ts:475-483      peaks=max；admissions=最后一次；maxWaitAdmissions=max
plugin/scripts/coldstart-warmup-carrier.ts:379             fairness 类型 = {runId,globalCap,workspaceCap,peakGlobalInFlight,perWorkspacePeak,admissions,maxWaitAdmissions,reasons}
                                                           ⛔ 无 runDoc
plugin/scripts/coldstart-warmup-carrier.ts:1657-1658       globalCap/workspaceCap ← fairnessRun?.concurrency（臂参数）
plugin/scripts/coldstart-warmup-carrier.ts:294,868-872     同载体的 isolation 块**有** runDoc（相对路径）——先例已在
盘上真文档 .quay/coldstart/production/host/.quay/semantic-cache/warmup-projects/coldstart-production-c2-20261227132743/run.json：
  state=completed
  config={globalMaxConcurrency:2, workspaceMaxConcurrency:2, batchSize:10}
  readings={peakGlobalInFlight:2, peakPerWorkspace:{prod-a:2,prod-b:2}, admissions:2, maxWaitAdmissions:1}
  workspaces=[prod-a:ceiling 2,effectiveConcurrency 1,remainingEligible 0,coverageComplete true, …; prod-b 同]
生产载体 .quay/report-goal-920-coldstart.json 的 warmup.fairness 逐字：
  {runId:coldstart-production-c2-20261227132743, globalCap:2, workspaceCap:2, peakGlobalInFlight:2,
   perWorkspacePeak:{prod-a:2,prod-b:2}, admissions:6, maxWaitAdmissions:1, reasons:[]}
⇒ 今天：跑判据会 exit 3（无 runDoc）；一旦补上 runDoc，globalCap=2≠16、peak 2 不大于最忙 ws peak 2、Σceiling 4≯16 三条当场 exit 1。
```

**E5 — 公平规则见证测试存在且绿，但无人引用（AC2 第 5 条）**

```
$ node --test --test-reporter=tap plugin/test/semantic-warmup-global-concurrency.test.mjs
# Subtest: B1 — the scheduler caps at 16 host-wide and 8 per workspace, lends idle slots and admits a starved workspace at the next freed slot
# Subtest: B2 — a coordinated run over three workspaces keeps at most 16 calls in flight host-wide and at most 8 per workspace, read independently inside the calls
# Subtest: B3 — with two coordinated workspaces idle, the busy workspace reaches its own ceiling of 8 instead of being pinned to its fair share of 5
# pass 3   # fail 0
real 0m0.673s
而在域判据全文 grep 'semantic-warmup-global-concurrency' → 0
```

**E6 — 19 臂干跑（AC4，全部用同一份 criterion 文本）**

```
A  真仓当前生产载体（fairness 无 runDoc）              exit 3  NOT-EVALUATED: warmup.fairness carries no runDoc pointer …
B  诚实合成（3 ws / ceiling 8 / host 16 / peak 16>8）    exit 0  {"runId":"coldstart-production-c16-synthetic","globalMaxConcurrency":16,"workspaceMaxConcurrency":8,"peakGlobalInFlight":16,"workspaces":3,"admissions":40,"maxWaitAdmissions":3,"witnessArms":3}
C1 coordinator global cap 12                            exit 1  UNMET: … the goal declares a host-wide cap of 16 …
C2 coordinator per-workspace cap 12                     exit 1  UNMET: … per-workspace ceiling of at most 8 | carrier fairness.workspaceCap=8 disagrees …
C3 carrier fairness.globalCap 2（臂参数冒充预算）        exit 1  UNMET: … the projection is not the mechanism budget
C4 carrier perWorkspacePeak 改一个                      exit 1  UNMET: carrier perWorkspacePeak[prod-a]=7 disagrees with coordinator reading 8
C5 peak 17（越界且与文档不符）                          exit 1  UNMET: … disagrees with … | peak global in-flight 17 exceeded the declared host-wide cap 16
C6 peak 8（= 最忙单个 ws，无法证同时）                   exit 1  UNMET: … does not exceed the busiest single workspace peak 8
C7 maxWaitAdmissions 0（cap 从未绑定）                  exit 1  UNMET: a run whose demand never exceeded the budget measures no sharing
C8 admissions 0                                        exit 1  UNMET: … the last invocation must show at least one grant
C9 ceiling 之和 = 16（cap 不绑定）                       exit 1  UNMET: … the cap never binds, so this run cannot measure a SHARED budget
C10 一条 workspace state=failed                         exit 1  UNMET: … a workspace that did not finish was starved, not scheduled
C11 coverageComplete=false                             exit 1  UNMET: workspace "prod-a" progress.coverageComplete is not true
C12 remainingEligible=null（未测）                      exit 1  UNMET: … its frozen set was not drained
C13 fairnessVerified=false / fairness.reasons 非空       exit 1  UNMET: … the producer itself does not claim a fairness reading / reasons is non-empty
C14 runDoc=''                                          exit 3  NOT-EVALUATED: … carries no runDoc pointer …
C15 runDoc 指向不存在的文件                             exit 3  NOT-EVALUATED: coordinator run document unreadable at …
D1 见证臂 B3 改名                                       exit 1  UNMET: the witness lost its named arm: B3 …
D2 见证测试内注入 assert.fail                          exit 1  UNMET: the fairness witness test is red (exit 1)
```

干跑用的正是任务体 §四 的那份脚本；把 §四 从任务文件抽出后与 `/tmp/g920val/criterion.js` `diff` 为空（同一份文本，逐字）。

**E7 — 未改状态（AC5）**

```
$ git status --porcelain goals/     →  （空）
本任务只经 task_write 写本任务文件；未调用 goal_write / lifecycle_* / gate_run。
```

## Touches

- tasks/gap-goal920-exit-condition5-shared-global-concurrency-fairness-uncovered.md

⛔ 无测试文件、⛔ 不新增 `plugin/scripts/*`、⛔ 不改 `goals/*.md`：本任务无代码路径（产物是提案文本与 19 臂干跑读数），其读数是 criterion 各臂当场干跑，不进套件——同族先例 `gap-goal920-exit-condition5-isolation-and-preview-coverage-uncovered`、`gap-goal920-exit-condition5-drain-recent-first-anti-starvation-uncovered`、`gap-goal920-exit-condition4-replay-mechanical-checks-uncovered` 的 Touches 同为自我单条。实现落点已在 §三 / §五 点名（`plugin/scripts/coldstart-warmup-carrier.ts` 的 fairness 投影 + `plugin/test/coldstart-warmup-carrier.test.mjs` 的字段断言），归采纳后的实现任务。

<!-- dedup-ref --> 关联但不重复：`gap-goal920-exit-condition5-isolation-and-preview-coverage-uncovered`、`gap-goal920-exit-condition5-drain-recent-first-anti-starvation-uncovered`、`gap-goal920-exit-condition5-rubric-evidence-and-recoverable-run-uncovered`、`gap-goal920-exit-condition4-replay-mechanical-checks-uncovered` 均已 `superseded`（分别收成了 AC-1008 / AC-1005 / AC-1009 / AC-1011），本提案收的是退出条件⑤里它们都没碰的第二分句前半（共用有界全局并发 + 公平），判据对象（coordinator host 级 run 文档的预算与峰值）与它们不同。另：AC-1087（`gap-ac1087-goal-ac-cost-calibration-store-wide`）与 `gap-goal928-draft-subject-goal-link-never-persisted` 是本目标/邻近目标当前唯一在飞任务，均不提案本分句。
