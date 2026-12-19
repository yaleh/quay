---
id: gap-goal920-exit-condition6-latest-promotion-gate-uncovered
title: GOAL-920 充分性 insufficient 跨整轮未变：退出条件⑥要求「正式 latest 只由完整覆盖 ∧ 实际 Claude
  map/reduce ∧ citations 验证通过的 report 更新，partial/失败/未评估项不得移动它」，而在域 7 条 AC
  对整句零读数（生产 latest 今天指向一份 deterministic、modelCalls=0 的 report，AC-989 同时为绿）⇒ 提
  option (a)：新加一条 AC（候选 AC-1004）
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

**结论｜本任务提的是 option (a)：给 GOAL-920 加**一条**新 AC（候选 AC-1004），把退出条件⑥**整句**变成每轮可跑、且每条都能取假的读数：正式 latest 指针只能由「冻结 snapshot 完整覆盖 ∧ 实际 Claude map/reduce ∧ citations 逐条绑定分节」的 report 持有；deterministic（零模型调用）与空/未校验 report 两种 run 不得移动它。⛔ 不改退出条件文本（这句话没有要求超出本目标的东西）；⛔ 本任务不写 goal store、⛔ 不翻任何 GOAL/AC 状态、⛔ 不建 AC。**

**触发读数（本任务生成轮当场取，逐字）**

```
.quay/goal-sufficiency-followup.json  entries["GOAL-920"] =
  { key: "326354bb14450d0b6b1a2d4db020033de4a33a4f51b8db25be106d3331b8972c",
    since: "2026-12-19T21:03:49.414Z", filedAt: "2026-12-19T21:16:08.571Z" }

.quay/goal-round.jsonl 最后一轮 ts=2026-12-19T21:16:27.504Z 的两条 fact 逐字：
  {"name":"goal-sufficiency","value":{"sufficiency":{"goal":"GOAL-918","verdict":"covered"}},
   "state":"verified","reason":"sufficiency=covered（在域 AC 31 条）"}
  {"name":"goal-sufficiency","value":{"sufficiency":{"goal":"GOAL-920","verdict":"insufficient"}},
   "state":"verified","reason":"sufficiency=insufficient（在域 AC 7 条）"}
```

负控制（同一抽取谓词，证明它不是恒读 insufficient）：`.quay/goal-round.jsonl` 全量 `goal-sufficiency` fact 按 goal/verdict 分组 = `GOAL-918/covered` **135** / `GOAL-920/insufficient` **135** / `GOAL-921/covered` **25** + `GOAL-921/not-evaluated` **1**（共 296 条）。

**在域 AC 集合（直接量，不是轮首快照）**：`grep -l '^goal: GOAL-920' goals/AC-*.md` → 7 条，status 全为 `achieved`：

```
AC-989 achieved | AC-990 achieved | AC-991 achieved | AC-993 achieved
AC-994 achieved | AC-1001 achieved | AC-1002 achieved
```

### 一、当前未被覆盖的那句话（逐字）

`goals/GOAL-920-quay-task-semantic-extraction-and-full-history-reporting.md:35`，`## 退出条件` 第 6 条逐字：

> 6. 正式 latest 只由 eligible section 完整覆盖且实际 Claude map/reduce 与 citations 均验证通过的 report 更新；partial report、失败 run、未评估项均不能提升 latest。

**未被覆盖 = 整句**，它有两个半边，在域 7 条 AC 对两半边都没有读数：
- **正臂**（谁可以持有正式 latest）：eligible section 完整覆盖 ∧ **实际** Claude map/reduce ∧ citations 均验证通过；
- **负臂**（谁不能移动它）：partial report、失败 run、未评估项。

**为什么不是 option (b)（不改退出条件）**：这一句是 `## 命题`「按冻结的全量 task 快照增量补齐并生成完整报告」与 `## 范围` S3「报告不可变、引用可校验、版本不混用」、S5 逐字「完整、真实 Claude map/reduce 的报告通过验证后才发布为 latest」的验收面本身。删掉它，「latest 可以被任何一次最便宜的 run 覆盖」就退化成注释——指针指向哪份报告不再有任何判据，而 GOAL-920 的全部交付都挂在那条指针上。

### 二、为什么现有 AC 集合不覆盖它（零计数 + 命中样本 + 活读数 + 代码读数）

**谓词 × 7 条在域 AC 全文**（frontmatter + criterion + expect + origin），`grep -o "<词>" goals/AC-*.md | wc -l`：

| 谓词 | 命中 | 说明 |
|---|---|---|
| `.quay/reports` | 0 | 没有任何在域 AC 读正式 latest 指针的载体目录 |
| `latest.json` | 0 | 同上：正式指针本身零读数 |
| `modelSynthesis` | 0 | 没有任何 AC 读「是否真的走了 Claude map/reduce」 |
| `servedModel` | 0 | 没有 AC 读服务模型名 |
| `modelCalls` | 0 | 没有 AC 读模型调用数 |
| `phase` | 0 | 没有 AC 读候选 run 的 phase（成功/失败/取消） |
| `deferred` | 8（全在 AC-993） | 命中样本：AC-993 只把 `deferred` 当整数做分节口径闭合（`hit+miss+deferred+tombstoned+dangling===sections`），从不要求它取某个值；而 `deferred` 在 report 口径里是「太薄、不可抽取」的**合法具名排除**（`section-contract.ts:279`），不是 partial |
| `citationsValidated` | 3（AC-989:1 / AC-993:1 / AC-994:1） | 命中样本：三条都只读一个**自报布尔**，不把 citation 与 report 自己的分节行逐条对账 |

负控制（同一谓词对已知含该词的样本命中，证明它不是在数空串）：`goal` 在 `goals/AC-989-*.md` 命中 8 次、`criterion` 命中 3 次、`title` 命中 1 次。

**活读数（本任务当场取；证明这不是措辞差异，生产上两条都在跑）**

1. 正式指针今天指向一份 **deterministic** report：

```
$ cat .quay/reports/latest.json
{"schema":"quay-report-latest/v1","runId":"rep-20261219T120111Z-3c7216",
 "reportId":"report:d5ceb75e10962d7161bbce93d5d7e454b5606e89828e8eb9f9049d0012df01e4",
 "snapshotId":"snap:156b853efb121fc1ce0d787344583b18f3c0a30fedf5db384433d08d27ab4f2d",
 "updatedAt":"2026-12-19T12:01:13.937Z"}
$ .quay/reports/runs/rep-20261219T120111Z-3c7216/run.json  →  {"phase":"succeeded", "reportId":"report:d5ceb75e…"}
$ report.json  →  modelSynthesis={"source":"deterministic","modelCalls":0,"reusedShards":0,"planCalls":35,
                   "servedModel":null,"servedModels":[],"actualTokens":null,"limits":null}
              →  usage={"actual":null,"estimated":6182074,"unavailable":true,
                        "reason":"deterministic map/reduce (no model was called); no actual token reading exists","source":"estimate"}
              →  coverage={"tasks":3609,"sections":12404,"hit":358,"miss":12031,"deferred":15,
                            "tombstoned":0,"dangling":0,…}; snapshot={"taskCount":3609,"complete":true,"malformed":[]}
              →  tasks.length=3609, items.length=21126（分节口径闭合；citations 逐条能绑定，本任务已复核）
```

2. **AC-989 同时为绿**（同一份 run 写出的载体）：

```
$ cat .quay/report-goal-920.json  →
{goal:"GOAL-920", evaluated:true, generatedAt:"2026-12-19T12:01:14.819Z",
 runId:"rep-20261219T120111Z-3c7216", refreshIntervalMinutes:720,
 maintenance:{deferred:15, sections:12404},
 report:{citationsValidated:true, citationsChecked:21126},
 delivery:{cli:true, mcp:true, webUi:true, latestPointer:true}}
```

⇒ 退出条件⑥的正臂在**生产上不成立**（latest 是一份 `modelCalls:0` 的 deterministic report），而在域 7 条 AC 全绿。

3. **AC-994 的 `promotedToLatestOnlyWhenComplete` 不是生产读数**：它由 `plugin/scripts/coldstart-warmup-carrier.ts:863` 在**fixture workspace** 里算出（`latestDuringAbsent && preview?.movedLatest === false && latestPointsAtReport && formal?.coverage?.miss === 0`），不读本 workspace 的 `.quay/reports/latest.json`。它证明「机制在合成 workspace 里会拒绝」，不证明「生产的正式指针只能被合格 report 持有」。

4. **「未评估项」不是空的**：本任务当场跑了一次空 task store 的正式 run（`prepareReportRun({root, tasks:[], malformed:[]})` + `executeReportRun({root, runId})`），逐字输出：

```
{"phase":"succeeded","error":null,"reportId":"report:379fc17eb5a93b7afc5bafae7f4f20260f6f535b87b6f872a4baf868d5d3d0fb",
 "coverage":{"tasks":0,"sections":0,"hit":0,"miss":0,"deferred":0,"tombstoned":0,"dangling":0,"semanticCoverage":1,"bySlot":{}},
 "items":0,
 "latest":{"state":"ok","pointer":{"runId":"rep-empty","reportId":"report:379fc17e…","snapshotId":"snap:01950e93…"}}}
```

⇒ **一份零分节、零引用、citations `checked:0` 的空报告今天可以移动正式 latest**（`verifyClaims` 只在该 snapshot 的 `tasks` 不是数组时 `evaluated:false`；空数组 ⇒ `evaluated:true, checked:0`，而写入前的门只查 `!evaluated` 与 `invalid.length>0`）。

**代码读数（机制现状，逐行）**
- `packages/quay/src/report/report-service.ts:581`：`writeLatest(root, {...})` 在 write 相位**无条件**执行——它前面没有 `source==="model"`、`coverage.sections>0`、`items.length>0` 或 `verification.checked>0` 任何一条判断。
- 同文件 `:520-521`：只在 `!verification.evaluated` 或 `invalid.length>0` 时抛错；`checked===0` 不抛。`:840-847` 的 `citationsValidated` 要求 `checked>0`，但它只投影到 AC-989 的载体，**不参与晋升**。
- 同文件 `:854-857`：`delivery.{cli,mcp,webUi} = declared(surface) && reportReadable && latestPointer`——「三面能读同一 report」与「这份 report 持有 latest」被压成一个量，所以 AC-989 的绿并不区分这两件事。
- `plugin/scripts/report-refresh-routine.ts:307-323`：常驻刷新链 `prepareReportRun(...)`+`executeReportRun({root, runId, refreshIntervalMinutes, now})` 不传 `call`、不传 `synthesis` ⇒ 每次刷新都是 deterministic，且**每次刷新都移动正式 latest**（生产指针的 `refreshIntervalMinutes:720` 正是这条链写的）。

### 三、为什么加这一条 AC 能收口（机制已存在，缺的是「门」与两条负臂）

- **读数的三态语义已存在**：`report-run-store.ts:572-600` 的 `readLatest` 给 `ok|absent|unreadable`；`:560-570` 的 `readReport` 给同样三态 + `intact`；`report-service.ts:1249-1257` 逐字写着 preview 从不写 latest、正式指针只在 write 相位移动。
- **负臂的可执行见证已存在**：`plugin/test/quay-report-latest-complete-only.test.mjs` 今天就用 replay seam（不 spawn 模型）覆盖 queued/running/partial/complete/failed/cancelled 六态 preview + 一次 verify 失败的正式 run + 一次合格正式 run 的晋升；本任务实跑 0.66s 两测全绿。
- **缺的两件**：①`writeLatest` 之前的**晋升门**；②负臂里今天确实会红的两条——deterministic run 与空/未校验 report——各占一个具名 subtest。本 AC 要求这两条具名出现（缺一条 ⇒ UNMET，防止「断言而非测量」），并要求生产指针由同一组条件逐字段复核。
- **实现落点（供后续实现任务参考，⛔ 本任务不实现）**：`packages/quay/src/report/report-service.ts` 的 write 相位加门（`modelSynthesis.source==="model"` ∧ `modelCalls>0` ∧ `coverage.sections>0` ∧ `coverage.dangling===0` ∧ `items.length>0` ∧ `verification.checked>0` ∧ 冻结 snapshot 的 `complete===true`），并让 `delivery.{cli,mcp,webUi}` 与 `latestPointer` **解耦**（`delivery` 表达「三面读同一载体」，`latestPointer` 单独表达「它是否持有正式指针」——这正是 AC-989 `expect` 的原意「CLI、MCP 和 Web UI 读取同一报告载体」，不是「它必须是 latest」）；`plugin/test/quay-report-latest-complete-only.test.mjs` 增加两个具名 subtest。
- ⚠️ **这个解耦必须同时做**：今天 `delivery.*` 由 `&& latestPointer` 组成（`:855-857`），一旦 deterministic run 不再移动指针，同一次 run 的载体就会读成 `delivery.cli=false`，**AC-989 会跟着变红**。这不是改判据，是把两个被压在一起的读数分开；人若认为该保持绑定，就必须同时裁定 AC-989 的 delivery 语义（见 Needs-Human 第 ② 项）。
- **现实代价（诚实）**：本 AC 转绿要求生产 workspace 里真的跑过一次 `--model` 的完整报告并持有 latest（退出条件④明确真实 claude 调用只作开发期证据，不在自动化测试里调用）。在门落地 + 一次真实 model run 之前，它读 exit 1/3 —— 这是正确的 UNMET / not-evaluated，不是缺陷。

### 四、拟加的 AC（逐字，供人审；候选 id AC-1004 —— 现最大是 AC-1003）

⛔ 同族提案点名的候选 id（AC-990 / AC-992 / AC-994 / AC-995 / AC-996 / AC-1002）现在**都已被别的 AC 占用**（AC-990/994/1002 属 GOAL-920，AC-992 属 GOAL-918，AC-995/996 是别的判据），本提案因此用 **AC-1004**。

下面 `criterion:` 是**完整、可直接跑的逐字文本**（88 行，md5 `6c821756320744504bd596f79bddf660`；本任务当场干跑的也就是这份字节，见 E4/E5/E6）：

```yaml
id: AC-1004                    # 候选；由人指定/改
title: GOAL-920 的正式 latest 只由「冻结 snapshot 完整覆盖 + 实际 Claude map/reduce + citations 逐条绑定」的 report 持有，且 deterministic / 空 report 两种 run 不得移动它
kind: criterion
goal: GOAL-920
status: active                 # 由人激活
criterion: |
  set -u
  T=plugin/test/quay-report-latest-complete-only.test.mjs
  if [ ! -f "$T" ]; then
    echo "NOT-EVALUATED: the promotion replay witness $T is absent — the non-promotion arms are unmeasured" >&2
    exit 3
  fi
  verdict=0
  OUT=$(node --test --test-reporter=tap "$T" 2>&1)
  if [ $? -ne 0 ]; then
    echo "UNMET: the promotion replay is red — a run that must not move the formal latest moved it, or the qualifying run did not" >&2
    printf '%s\n' "$OUT" | grep -E '^not ok' >&2
    verdict=1
  fi
  for arm in deterministic-zero-model-cannot-move-latest unvalidated-empty-report-cannot-move-latest; do
    printf '%s\n' "$OUT" | grep -q -- "# Subtest: $arm" || {
      echo "UNMET: the replay never exercises the '$arm' arm — that non-promotion clause is asserted, not measured" >&2
      verdict=1
    }
  done
  node <<'JS'
  const fs=require("fs");
  const ne=[],bad=[];
  const S="./.quay/reports";
  const rd=(p)=>{try{return {ok:true,v:JSON.parse(fs.readFileSync(p,"utf8"))}}catch(e){return {ok:false,e:e.message}}};
  if(!fs.existsSync(S+"/latest.json")){console.error("NOT-EVALUATED: no formal latest pointer (.quay/reports/latest.json) — nothing has been promoted, so nothing is measured");process.exit(3)}
  const L=rd(S+"/latest.json");
  if(!L.ok){console.error("NOT-EVALUATED: latest pointer unreadable — "+L.e);process.exit(3)}
  const lp=L.v||{};
  if(lp.schema!=="quay-report-latest/v1"){console.error("NOT-EVALUATED: latest pointer is not a quay-report-latest/v1 document: schema="+JSON.stringify(lp.schema));process.exit(3)}
  for(const k of ["runId","reportId","snapshotId"])if(typeof lp[k]!=="string"||lp[k].trim()===""){console.error("NOT-EVALUATED: latest pointer declares no "+k);process.exit(3)}
  const R=rd(S+"/runs/"+lp.runId+"/run.json");
  if(!R.ok){console.error("NOT-EVALUATED: the run latest names ("+lp.runId+") has no readable run.json — "+R.e);process.exit(3)}
  const D=rd(S+"/runs/"+lp.runId+"/report.json");
  if(!D.ok){console.error("NOT-EVALUATED: the run latest names ("+lp.runId+") has no readable report.json — "+D.e);process.exit(3)}
  const run=R.v,rep=D.v||{};
  if(run.phase!=="succeeded")bad.push("latest names run "+lp.runId+" whose phase="+JSON.stringify(run.phase)+" — only a succeeded run may hold the formal pointer");
  if(run.reportId!==lp.reportId)bad.push("run.reportId="+JSON.stringify(run.reportId)+" != latest.reportId="+JSON.stringify(lp.reportId));
  if(rep.reportId!==lp.reportId)bad.push("report.reportId="+JSON.stringify(rep.reportId)+" != latest.reportId="+JSON.stringify(lp.reportId));
  if(rep.snapshotId!==lp.snapshotId)bad.push("report.snapshotId="+JSON.stringify(rep.snapshotId)+" != latest.snapshotId="+JSON.stringify(lp.snapshotId));
  const snap=rep.snapshot||{},cov=rep.coverage||{};
  if(snap.complete!==true)bad.push("report.snapshot.complete="+JSON.stringify(snap.complete)+" — the formal latest was built over an INCOMPLETE frozen snapshot");
  if(!Number.isInteger(snap.taskCount))ne.push("report.snapshot.taskCount="+JSON.stringify(snap.taskCount)+" is not an integer");
  const tasks=Array.isArray(rep.tasks)?rep.tasks:null;
  if(!tasks)ne.push("report.tasks[] is absent — the report's own rows cannot be recounted");
  else if(tasks.length===0)bad.push("report.tasks[] is empty — an empty report cannot be the formal latest");
  for(const k of ["sections","hit","miss","deferred","tombstoned","dangling"])if(!Number.isInteger(cov[k]))ne.push("report.coverage."+k+"="+JSON.stringify(cov[k])+" is not an integer");
  if(ne.length===0){
    if(cov.sections<=0)bad.push("report covers 0 sections — an empty report cannot be the formal latest");
    const sum=cov.hit+cov.miss+cov.deferred+cov.tombstoned+cov.dangling;
    if(sum!==cov.sections)bad.push("coverage does not close: hit+miss+deferred+tombstoned+dangling="+sum+" != sections="+cov.sections);
    if(tasks.length!==snap.taskCount)bad.push("report.tasks[] has "+tasks.length+" task(s) but the frozen snapshot declares "+snap.taskCount+" — the report does not cover the whole snapshot");
    const recount={hit:0,miss:0,deferred:0,tombstoned:0,dangling:0};let rows=0;
    for(const t of tasks)for(const s of (Array.isArray(t.sections)?t.sections:[])){rows++;if(recount[s.state]!==undefined)recount[s.state]++;else bad.push("section row state="+JSON.stringify(s.state)+" is outside the five verdicts")}
    if(rows!==cov.sections)bad.push("the report's own rows recount to "+rows+" section(s) but coverage.sections="+cov.sections+" — the coverage block does not describe the report it ships with");
    for(const k of Object.keys(recount))if(recount[k]!==cov[k])bad.push("coverage."+k+"="+cov[k]+" disagrees with the row recount ("+recount[k]+")");
    if(cov.dangling>0)bad.push(cov.dangling+" section(s) are dangling (an index entry whose object is missing) — the formal latest carries unbound sections");
  }
  const ms=rep.modelSynthesis||{};
  if(ms.source!=="model")bad.push("report.modelSynthesis.source="+JSON.stringify(ms.source)+" — the formal latest was NOT produced by actual Claude map/reduce");
  if(!Number.isInteger(ms.modelCalls)||ms.modelCalls<=0)bad.push("report.modelSynthesis.modelCalls="+JSON.stringify(ms.modelCalls)+" — zero model calls cannot be actual map/reduce");
  if(typeof ms.servedModel!=="string"||ms.servedModel.trim()==="")bad.push("report.modelSynthesis.servedModel="+JSON.stringify(ms.servedModel)+" — the served model is unrecorded");
  const usage=rep.usage||{};
  if(usage.unavailable===true||typeof usage.actual!=="number"||!Number.isFinite(usage.actual))bad.push("report.usage.actual="+JSON.stringify(usage.actual)+" (unavailable="+JSON.stringify(usage.unavailable)+") — no actual model-usage reading exists");
  const mr=rep.mapReduce||{};
  if(!Number.isInteger(mr.chunks)||mr.chunks<=0)bad.push("report.mapReduce.chunks="+JSON.stringify(mr.chunks)+" — no map/reduce was planned and executed");
  const byKey=new Map();
  for(const t of (tasks||[]))for(const s of (Array.isArray(t.sections)?t.sections:[]))byKey.set(t.taskId+"|"+s.slot+"|"+s.occurrence,{sourceHash:s.sourceHash,sectionKey:s.sectionKey,objectId:s.objectId});
  const items=Array.isArray(rep.items)?rep.items:null;
  if(!items)ne.push("report.items[] is absent — the cited items cannot be read");
  else if(items.length===0)bad.push("report.items[] is empty — a report that cites nothing proves nothing, and it must not hold the formal pointer");
  if(byKey.size===0&&items&&items.length>0)bad.push("report rows are empty while items are claimed — citations resolve against nothing");
  let invalid=0,first=null;
  for(const it of (items||[])){
    const c=it&&it.citation;
    if(!c){invalid++;first=first||"an item carries no citation";continue}
    const row=byKey.get(c.taskId+"|"+c.slot+"|"+c.occurrence);
    if(!row){invalid++;first=first||("citation "+(c.taskId+"/"+c.slot+"/"+c.occurrence)+" resolves to no section row");continue}
    for(const k of ["sourceHash","sectionKey","objectId"])if(row[k]!==c[k]){invalid++;first=first||("citation "+(c.taskId+"/"+c.slot+"/"+c.occurrence)+" "+k+"="+JSON.stringify(c[k])+" != the section row's "+JSON.stringify(row[k]));break}
  }
  if(invalid>0)bad.push(invalid+"/"+(items||[]).length+" citation(s) do not bind to their section row (first: "+first+") — the formal latest's citations are NOT validated");
  if(ne.length){console.error("NOT-EVALUATED: "+ne.join(" | "));process.exit(3)}
  if(bad.length){console.error("UNMET: "+bad.join(" | "));process.exit(1)}
  console.log(JSON.stringify({latest:{runId:lp.runId,reportId:lp.reportId,snapshotId:lp.snapshotId},snapshot:{taskCount:snap.taskCount,complete:snap.complete},coverage:{tasks:tasks.length,sections:cov.sections,deferred:cov.deferred,dangling:cov.dangling},modelSynthesis:{source:ms.source,modelCalls:ms.modelCalls,servedModel:ms.servedModel},citations:{items:(items||[]).length,invalid:0}}));
  JS
  g=$?
  if [ "$g" -eq 1 ]; then verdict=1; fi
  if [ "$g" -eq 3 ] && [ "$verdict" -eq 0 ]; then verdict=3; fi
  exit "$verdict"
expect: |
  退出 0 意味着 GOAL-920 退出条件⑥的两半边都被**读数**（不是断言）证明，且每条都能取假：

    1. 正臂 · 正式 latest 的持有者必须合格。`.quay/reports/latest.json` 声明 `runId/reportId/snapshotId`，
       它点名的 `runs/<runId>/run.json` 必须 `phase==="succeeded"`；`report.json` 的 `reportId/snapshotId`
       与指针一致，`snapshot.complete===true`，`tasks.length===snapshot.taskCount`，
       `coverage` 五态（hit/miss/deferred/tombstoned/dangling）各自与 report 自己「逐行重算」的计数一致、
       与 `coverage.sections` 闭合，`dangling===0`（`deferred` 是「太薄不可抽取」的合法排除，⛔ 不作为 partial 判红）；
       `modelSynthesis.source==="model"`、`modelCalls>0`、`servedModel` 非空、`usage.actual` 是有限数
       （deterministic / 零模型调用 / 无实际 usage 的 report 都不能持有正式指针）；
       `mapReduce.chunks>0`；`items[]` 非空且**每一条** citation 的 `sourceHash/sectionKey/objectId`
       与其 `tasks[].sections[]` 行逐字段相等（citations 的「验证通过」是被复核的绑定，不是自报布尔）。

    2. 负臂 · 两条今天会红的不合格 run 各占一个具名 replay subtest，且 replay 必须全绿：
       `deterministic-zero-model-cannot-move-latest`（不注入 model seam 的正式 run 不移动指针）与
       `unvalidated-empty-report-cannot-move-latest`（空 task store / `verification.checked===0` 的 run 不移动指针）；
       连同该文件既有的六态 preview + verify 失败正式 run 臂。任一臂缺失 ⇒ 判 UNMET（不是 pass）：
       「没有这一臂」与「这一臂通过了」不得同形。

    3. 三态：指针/run/report 缺文件或不可解析、`latest.json` 不存在、report 的 `tasks[]`/`items[]` 不是数组 ⇒
       exit 3（not-evaluated，⛔ 不是 pass，也不是 fail）；指针指向非 succeeded run、字段不一致、模型侧不合格、
       citation 绑不上、分节口径不闭合、空报告被晋升 ⇒ exit 1。
       本 AC 只收退出条件⑥；不退休 AC-989/994，也不改动任何现有 AC 的判据。
```

### 五、边界（诚实）

- 本 AC 只收退出条件⑥。**收口后七个退出条件各自都有承接提案**（同族在飞，均 needs-human）：①→`gap-goal920-exit-condition1-task-landing-linkage-uncovered`；②→`gap-goal920-exit-condition2-stale-retention-namespace-mixing-uncovered`；③→`gap-goal920-exit-condition3-four-states-have-no-goal-level-reading`；④→`gap-goal920-exit-condition4-replay-mechanical-checks-uncovered`；⑤隔离/preview→`gap-goal920-exit-condition5-isolation-and-preview-coverage-uncovered`；⑤/⑦ rubric/可恢复→`gap-goal920-exit-condition5-rubric-evidence-and-recoverable-run-uncovered`；⑥→本任务。在本任务被采纳并建成 AC 之前，充分性仍会每轮读 `insufficient`。
- 字段形状（哪些键叫 `modelSynthesis`/`coverage`）是**提案**，不是圣旨：实现方若改载体形状，本 AC 的 criterion 同步改，`expect` 的语义（正臂三条件 + 两条负臂 + 三态）必须保持不变。
- 本 AC 不实现、不新增 `plugin/scripts/*`：门与两条 subtest 归后续实现任务；本任务的产品是**一份可被人直接采纳或驳回的提案**。

## AC

- [ ] AC1｜**触发读数与负控制在场。** 贴 `.quay/goal-sufficiency-followup.json` 的 `entries["GOAL-920"]`（key/since/filedAt）、最后一轮（ts=2026-12-19T21:16:27.504Z）两条 `goal-sufficiency` fact 逐字，并贴同一谓词的分组负控制（GOAL-918/covered 135 / GOAL-920/insufficient 135 / GOAL-921/covered 25 + not-evaluated 1）（E1）。
- [ ] AC2｜**未覆盖的那句话逐字在场，零覆盖有计数、有命中样本、有负控制。** §一 逐字引用 `goals/GOAL-920-…md:35` 退出条件第 6 条；§二 贴 8 个谓词 × 7 条在域 AC 的计数表与 `goal`/`criterion`/`title` 的负控制命中数，并给出 `deferred`/`citationsValidated` 的命中样本及其「不是该判据」的理由（E2）。
- [ ] AC3｜**活读数证明差距在生产上成立。** 贴 `.quay/reports/latest.json` 全文、被指 report 的 `phase/modelSynthesis/usage/coverage/snapshot/tasks.length/items.length`、`.quay/report-goal-920.json` 的 `evaluated/citationsValidated/latestPointer`，贴空 task store 正式 run 的逐字输出（`phase:"succeeded"`, `sections:0`, `items:0`, `latest.pointer.runId="rep-empty"`），并贴 `report-service.ts:581/:520-521/:840-847/:854-857`、`report-refresh-routine.ts:307-323`、`coldstart-warmup-carrier.ts:863` 的代码读数（E3）。
- [ ] AC4｜**拟加 criterion 当场干跑：红臂、绿臂、19 个变异臂逐字。** 真仓根 exit 1（两条具名臂缺失 + 生产 latest 是 deterministic）＋ 诚实 fixture exit 0（含 `deferred>0` 仍为绿的反过度严格臂）＋ 各变异臂 exit 1/3，命令与输出同 E4/E5/E6，且 §四 的 criterion 字节 md5 与 E6 一致（E4/E5/E6）。
- [ ] AC5｜**不改任何状态。** `git status --porcelain goals/` 为空；本任务未写 goal store、未创建/激活任何 AC；生成轮只新增本任务文件，未修改任何其它 `tasks/*.md`（E7）。

## DoD

一条可被人直接采纳或驳回的 AC 提案：逐字包含未覆盖的退出条件⑥、7 条在域 AC 的零覆盖计数与命中样本、生产上的活读数与代码读数、可直接跑的完整 criterion 与 expect，以及当场干跑的红/绿/变异臂读数。采纳后由人（或 `quay goal` CLI）创建并激活 AC-1004；后续实现任务把晋升门加进 `packages/quay/src/report/report-service.ts` 的 write 相位、把 `delivery.*` 与 `latestPointer` 解耦、并给 `plugin/test/quay-report-latest-complete-only.test.mjs` 增加两个具名 subtest，然后跑一次真实的 `--model` 完整报告让合格 report 持有 latest（⛔ 本任务不实现）。若人驳回，须同时给出「退出条件⑥改措辞」或「该条由哪条 AC 承接」的裁定，否则本目标会继续停在 `insufficient`。

## Evidence

**E1 — 触发读数与负控制（AC1）**：见 §Proposal 开头三块逐字引用。`filedAt=2026-12-19T21:16:08.571Z` 由本次 spawn 写入；本轮 `date -Is` = `2026-12-20T05:19:24+08:00`，`.quay/goal-round.jsonl` 末行 ts=`2026-12-19T21:16:27.504Z`（同一时刻，读数新鲜）。

**E2 — 谓词计数与负控制（AC2）**

```
$ for w in 'latest\.json' 'reports/latest' 'modelSynthesis' 'servedModel' 'modelCalls' 'phase' 'deferred' 'citationsValidated'; do
    grep -oE "$w" goals/AC-989* goals/AC-990* goals/AC-991* goals/AC-993* goals/AC-994* goals/AC-1001* goals/AC-1002* | wc -l
  done
  0 / 0 / 0 / 0 / 0 / 0 / 8(全 AC-993) / 3(AC-989:1,AC-993:1,AC-994:1)

$ grep -o 'goal' goals/AC-989-*.md | wc -l            → 8      (负控制：谓词不是空串)
$ grep -o 'criterion' goals/AC-989-*.md | wc -l       → 3
$ grep -o 'title' goals/AC-989-*.md | wc -l           → 1
$ grep -l '^goal: GOAL-920' goals/AC-*.md | wc -l     → 7      (status 全 achieved)
```

**E3 — 生产活读数与代码读数（AC3）**：见 §二 的四个读数块（latest 指针 + 被指 report + AC-989 载体 + 空 run 逐字输出）与 `report-service.ts:581/:520-521/:840-847/:854-857`、`report-refresh-routine.ts:307-323`、`coldstart-warmup-carrier.ts:863` 的逐行引用。

**E4 — 拟加 criterion 在真仓根当场干跑（AC4，红臂）**

```
$ bash criterion.sh
UNMET: the replay never exercises the 'deterministic-zero-model-cannot-move-latest' arm — that non-promotion clause is asserted, not measured
UNMET: the replay never exercises the 'unvalidated-empty-report-cannot-move-latest' arm — that non-promotion clause is asserted, not measured
UNMET: report.modelSynthesis.source="deterministic" — the formal latest was NOT produced by actual Claude map/reduce |
       report.modelSynthesis.modelCalls=0 — zero model calls cannot be actual map/reduce |
       report.modelSynthesis.servedModel=null — the served model is unrecorded |
       report.usage.actual=null (unavailable=true) — no actual model-usage reading exists
EXIT=1
```

**E5 — 绿臂可达（AC4）**：把诚实 fixture（1 task / 2 sections / 2 items，`source:"model"`, `modelCalls:7`, `servedModel:"claude-opus-5-5"`, `usage.actual:4242`, `coverage.deferred:0`）与三个具名 subtest 放到一个临时根里跑**同一份** criterion：

```
$ bash criterion.sh
{"latest":{"runId":"rep-ok","reportId":"report:dddd…","snapshotId":"snap:cccc…"},
 "snapshot":{"taskCount":1,"complete":true},
 "coverage":{"tasks":1,"sections":2,"deferred":0,"dangling":0},
 "modelSynthesis":{"source":"model","modelCalls":7,"servedModel":"claude-opus-5-5"},
 "citations":{"items":2,"invalid":0}}
EXIT=0
```

⇒ criterion 不是恒红：同一个字符串在合格世界读绿、在真仓读红。

**E6 — 19 个变异臂与 criterion 身份（AC4；同一份 gate 程序，逐臂独立 tmp 副本）**

```
A  honest model+complete+validated ................... expect=0 got=0
B1 deferred>0（太薄，合法排除）仍为绿 ............... expect=0 got=0
C1 latest.json absent .............................. expect=3 got=3
C2 latest.json unparseable ......................... expect=3 got=3
C3 latest names a failed run ....................... expect=1 got=1
C5 modelSynthesis.source=deterministic ............. expect=1 got=1
C6 servedModel=null ................................ expect=1 got=1
C7 usage unavailable ............................... expect=1 got=1
C8 coverage.dangling>0 ............................. expect=1 got=1
C8b one citation sourceHash wrong .................. expect=1 got=1
C9 items[] empty but promoted ...................... expect=1 got=1
C10 coverage counter lies vs rows .................. expect=1 got=1
C11 pointer reportId disagrees ..................... expect=1 got=1
C12 mapReduce.chunks=0 ............................. expect=1 got=1
C13 snapshot.complete=false ........................ expect=1 got=1
C14 report.json absent ............................. expect=3 got=3
C15 tasks[] shorter than snapshot .................. expect=1 got=1
C16 empty report promoted .......................... expect=1 got=1
C17 rows empty while items claimed ................. expect=1 got=1
C18 items[] absent ................................. expect=3 got=3
（19/19 与预期一致；C9 的预期在把「空 items 被晋升」由 not-evaluated 改判为 UNMET 后由 3 改为 1）

$ md5sum criterion.sh
6c821756320744504bd596f79bddf660  criterion.sh     (88 行；§四 的 criterion 与 E4/E5/E6 干跑的是同一份字节)
```

**E7 — 状态未动（AC5）**

```
$ git status --porcelain goals/
(空)
```

## Needs-Human

阻碍原因：GOAL-920 充分性 `insufficient` 跨整轮未变（在域 AC 7 条，全部 achieved），退出条件⑥整句零覆盖；生产上的正式 latest 今天由一份 deterministic（`modelCalls:0`）report 持有，而 AC-989 同时为绿。

要人裁定的三件事：
① **采纳 / 驳回候选 AC-1004**（`id`、`criterion`、`expect` 三处可改；§四 是逐字可跑文本）。
② **若采纳**，必须同时裁定 `delivery.{cli,mcp,webUi}` 与 `latestPointer` 是否解耦——不解耦则「不合格 run 不再晋升」会让同一次 run 的 AC-989 载体读成 `delivery.*=false`，AC-989 会变红（§三 的最后一条 ⚠️）。
③ **若驳回**，须同时给出「退出条件⑥改措辞」或「该条由哪条 AC 承接」的裁定——否则本目标会继续停在 `insufficient`，且正式 latest 可以继续被任何一次便宜的 deterministic run 覆盖。

另附一条读数供人参考：同族六条退出条件提案点名的候选 id（AC-990/992/994/995/996/1002）如今都已被别的 AC 占用，采纳时需要重新分配 id。

## Touches

- tasks/gap-goal920-exit-condition6-latest-promotion-gate-uncovered.md

⛔ 无测试文件、⛔ 不新增 `plugin/scripts/*`：本任务无代码路径（产物是提案文本与 19 臂干跑读数），其读数是 criterion 各臂当场干跑，不进套件（同族先例 `gap-goal920-exit-condition1-…` / `-2-…` / `-3-…` / `-4-…` / `-5-isolation-…` / `-5-rubric-…` 六条 `goal-sufficiency` 提案任务，其 Touches 同为自我单条）。⛔ 不改 `goals/*.md`：本任务不写 goal store，采纳与否是人。实现落点已在 §三 点名（`packages/quay/src/report/report-service.ts` 的 write 相位 + `plugin/test/quay-report-latest-complete-only.test.mjs` 的两个具名 subtest），归后续实现任务。
