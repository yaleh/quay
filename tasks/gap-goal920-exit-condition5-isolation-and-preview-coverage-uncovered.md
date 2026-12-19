---
id: gap-goal920-exit-condition5-isolation-and-preview-coverage-uncovered
title: GOAL-920 充分性 insufficient 跨整轮未变：退出条件⑤的「任务/缓存/失败相互隔离」与「warmup preview 显示
  snapshot 与覆盖率」在域六条 AC 零读数（隔离 0/6、覆盖率 0/6，AC-994 的 criterion 只读 11 个总布尔、不读
  warmup.workspaces 也不读 partialAccess.preview）⇒ 提 option (a)：新加一条 AC（候选 AC-1002）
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

**结论｜本任务提的是 option (a)：给 GOAL-920 加一条新 AC（候选 AC-1002）**，把退出条件⑤里目前零读数的两处——「任务/缓存/失败相互隔离」与「warmup preview 显示 snapshot 与覆盖率」——变成每轮可跑、每条都能取假的读数：生产载体 `.quay/report-goal-920-coldstart.json` 必须声明 `isolation`（≥2 个 workspace、身份/scope/root 各自唯一、至少一个被真实打断的 workspace 且其失败具名、健康 workspace 仍 `state="completed"` 且 `coverageComplete:true`、跨 workspace 的载体路径 0 条，并与 coordinator 自己的 run 文档逐条对账）与 `preview`（`revisionId` 是内容地址、绑定唯一 `warmup-snap:<64hex>`、coverage 六态闭合且 `ratio` 自洽、`provisional:true`、`requiredBeforeLatest` 非空、`movedLatest:false`），且 criterion **打开被点名的 preview revision 文件复核覆盖分节**，而不是信一个自报布尔。⛔ 不改退出条件文本（这句话没有要求超出本目标的东西）；⛔ 本任务不写 goal store、⛔ 不翻任何 GOAL/AC 状态、⛔ 不建 AC。**

**触发读数（本任务生成轮当场取，逐字）**

```
.quay/goal-sufficiency-followup.json  entries["GOAL-920"] =
  { key: "fea21254a556082336a7f8e3cf7515448b2497c1bfa4beb71ea7797ff5d5dac8",
    since: "2026-12-19T16:33:30.075Z",
    filedAt: "2026-12-19T16:48:04.713Z" }

.quay/goal-round.jsonl 最后一轮 (ts=2026-12-19T16:48:31.402Z) 的 fact 逐字：
  {"name":"goal-sufficiency","value":{"sufficiency":{"goal":"GOAL-920","verdict":"insufficient"}}}
```

负控制（同一抽取谓词，证明它不是恒读 `insufficient`）：全量 `goal-sufficiency` fact 按 goal/verdict 分组 =
`GOAL-918/covered` **115** / `GOAL-920/insufficient` **115** / `GOAL-921/covered` **16** + `GOAL-921/not-evaluated` **1**（共 247 条）。

**在域 AC 集合（直接量，不是轮首快照）**

```
$ grep -l '^goal: GOAL-920' goals/AC-*.md  →  6 条
AC-989   achieved
AC-990   achieved
AC-991   achieved
AC-993   achieved
AC-994   active
AC-1001  active
```

### 一、当前未被覆盖的那句话（逐字）

`goals/GOAL-920-quay-task-semantic-extraction-and-full-history-reporting.md:34`，`## 退出条件` 第 5 条逐字：

> 5. 全历史冷启动支持 continuous drain、checkpoint/resume、recent-first 与 anti-starvation；多 workspace 共用有界全局并发且调度公平，**任务/缓存/失败相互隔离**；**warmup preview 显示 snapshot 与覆盖率**，不能冒充正式完整报告。

**未被覆盖 = 本条第 2、3 分句里加粗的两处**：①「任务/缓存/失败相互隔离」——一个 workspace 的任务/缓存/失败载体不得出现在另一个 workspace 的读数里，且一个 workspace 坏掉时其它 workspace 仍完成；②「warmup preview 显示 snapshot 与覆盖率」——preview 自己必须显示它覆盖的是哪个 frozen snapshot、覆盖到什么程度（六态覆盖分节闭合），并且不得被读成正式完整报告。

### 二、为什么现有 AC 集合不覆盖它（零计数 + 命中样本 + 负控制 + 为什么自报布尔不是读数）

谓词在**六条在域 AC 的全文**（frontmatter + criterion + expect + origin）上计数，case-insensitive：

```
'隔离'              -> ZERO
'isolat'           -> ZERO
'覆盖率'             -> ZERO
'workspaceScope'   -> ZERO
'warmup.workspaces'-> ZERO
'coverage'         -> AC-993:11      ← 命中样本：semanticCoverage = hit/sections（抽取缓存命中率），不是 warmup preview 覆盖率
'preview'          -> AC-994:1       ← 唯一样本逐字：「warmup 过程中能读到明确 complete=false 的 provisional preview」——只要求 preview 可读且 complete=false
负控制（同一谓词对已知为真的样本）：'criterion' 在本域第一条 AC 上命中 2
```

`AC-994` 是冷启动唯一在域 AC，但它的 **criterion 只读 11 个总布尔/数组**：`benchmark.batchSize===10`、`concurrencyTested ⊇ [4,8,16]`、`warmup.{allWorkspaces,complete,fairnessVerified,restartVerified}`、`partialAccess.{availableDuringWarmup,promotedToLatestOnlyWhenComplete}`、`report.{actualClaudeMapReduce,citationsValidated}`。它**不读** `warmup.workspaces[]`（每个 workspace 的 root/state/覆盖率），**不读** `partialAccess.preview`（`revisionId`/`state`/`eligible`/`covered`/`omitted`），全文也没有任何一处要求「泄露=0」或「失败不外溢」。`expect` 里出现「provisional preview」，但落到的判据是 `partialAccess.promotedToLatestOnlyWhenComplete===true` 这一个**自报总布尔**——preview 是否显示 snapshot、覆盖率是否闭合，在 criterion 的读数集合里**根本不存在**（硬规则 4 推论三：只有 fixture 能写、criterion 从不复核的字段，不是测量）。

**为什么不是 option (b)（不改退出条件）**：这两处是 `## 范围` S5 的验收面本身——S5 逐字「多 workspace 全局并发协调」「workspace 间公平轮转 … 缓存和运行载体保持 workspace-local」「warmup 可读 provisional/partial report」，以及 `## 命题`「通过 CLI、MCP 和 Quay Web UI 提供持久状态、报告产物」。删掉它，「隔离」与「preview 的 snapshot/覆盖率」就退化成注释：四个 workspace 共用一个缓存目录、或者一个坏掉的 workspace 让整轮停在 `incomplete`，都没有任何判据会红。

### 三、为什么加这一条 AC 能收口（机制已存在，缺的是投影与对账）

- **隔离的真源**：`plugin/scripts/semantic-warmup-coordinator.ts:29`「ISOLATION (a broken workspace must not take the run down)」；其 run 文档 `packages/quay/src/core/semantic-warmup-carriers.ts:351-372` 已逐 workspace 记录 `root/realRoot/state{completed|incomplete|failed|cancelled|not-evaluated|root-retargeted}/reason/snapshot.workspaceScope/warmupRunId/remainingEligible`。
- **preview 的真源**：`packages/quay/src/report/report-run-store.ts:717-757` 的 `quay-report-preview/v1` 已逐 revision 记录 `revisionId`（`prev:<64hex>` 内容地址）/`warmupSnapshotId`（`warmup-snap:<64hex>`）/`workspaceScope`/`provisional:true`/`coverage{eligible,covered,pending,deferred,failed,tombstoned,dangling,ratio}`/`formalPublication.requiredBeforeLatest`。
- **但生产载体的投影里没有它们**（本任务当场取）：`grep -c '"isolation"' plugin/scripts/coldstart-warmup-carrier.ts` = **0**；carrier 的 `warmup.workspaces[]`（`coldstart-warmup-carrier.ts:193-202`）没有 `workspaceScope`/`reason`/`broken`/`carrierRoots`；`partialAccess.preview`（`:220`）没有 `warmupSnapshotId`/`coverage`/`formalPublication`。

所以本 AC 不是要新能力，而是要求**把已有机制读数投影到生产载体并两侧对账**：isolation 与 coordinator 的 run 文档逐条比 `state`/`reason`；preview 与磁盘上被点名的 revision 文件逐字段比 snapshot/coverage。任一侧被改写，criterion 都取假——这正是「可复核产物」而非「自报成功」。

### 四、拟加的 AC（逐字，供人审；id 由人指定，候选 AC-1002）

```yaml
id: AC-1002                     # 候选；由人指定（AC-989…AC-1001 已用）
title: GOAL-920 的多 workspace 冷启动必须证明「任务/缓存/失败相互隔离」与 warmup preview 绑定唯一 snapshot 且覆盖率闭合
kind: criterion
goal: GOAL-920
status: active                 # 由人激活
criterion: |
  set -u
  C=.quay/report-goal-920-coldstart.json
  if [ ! -f "$C" ]; then
    echo "NOT-EVALUATED: $C absent" >&2
    exit 3
  fi
  node -e '
  const fs=require("fs"), path=require("path");
  const p=process.argv[1];
  let d; try{ d=JSON.parse(fs.readFileSync(p,"utf8")) }catch(e){ console.error("NOT-EVALUATED: carrier unparseable — "+e.message); process.exit(3) }
  if(!d||typeof d!=="object"||Array.isArray(d)){ console.error("NOT-EVALUATED: carrier is not a JSON object"); process.exit(3) }
  const bad=[], ne=[];
  const isStr=v=>typeof v==="string"&&v.trim()!=="";
  const isInt=v=>typeof v==="number"&&Number.isFinite(v)&&Number.isInteger(v);
  const COV=["eligible","covered","pending","deferred","failed","tombstoned","dangling"];
  const iso=d.isolation;
  if(!iso||typeof iso!=="object"||Array.isArray(iso)) ne.push("carrier isolation block absent - 「任务/缓存/失败相互隔离」 has no production reading");
  else {
    if(!isStr(iso.runDoc)) ne.push("isolation.runDoc absent - the isolation reading must point at the coordinator own run document");
    const ws=Array.isArray(iso.workspaces)?iso.workspaces:null;
    if(!ws||ws.length<2) ne.push("isolation.workspaces="+(ws?ws.length:JSON.stringify(iso.workspaces))+" (need >=2 workspaces)");
    else {
      for(const [i,w] of ws.entries()) if(!w||!isStr(w.name)||!isStr(w.root)||!isStr(w.workspaceScope)) ne.push("isolation.workspaces["+i+"] lacks name/root/workspaceScope");
      if(ne.length===0){
        const scopes=ws.map(w=>w.workspaceScope);
        if(new Set(scopes).size!==scopes.length) bad.push("two workspaces share one workspaceScope "+JSON.stringify(scopes)+" - per-workspace isolation is not readable");
        const roots=ws.map(w=>path.resolve(w.root));
        if(new Set(roots).size!==roots.length) bad.push("two workspaces share one root");
        const broken=ws.filter(w=>w.broken===true);
        if(broken.length<1) bad.push("no workspace was exercised as broken - the failure-isolation arm is assumed, not measured");
        for(const b of broken) if(!isStr(b.reason)) bad.push("broken workspace "+JSON.stringify(b.name)+" names no reason - an unnamed failure reads as success");
        for(const w of ws.filter(x=>x.broken!==true)){
          if(w.state!=="completed") bad.push("healthy workspace "+JSON.stringify(w.name)+" state="+JSON.stringify(w.state)+" (need completed) - one broken workspace took the run down");
          if(w.coverageComplete!==true) bad.push("healthy workspace "+JSON.stringify(w.name)+" coverageComplete="+JSON.stringify(w.coverageComplete));
        }
        for(const w of ws){
          const others=ws.filter(x=>x!==w).map(x=>path.resolve(x.root));
          for(const q of (Array.isArray(w.carrierRoots)?w.carrierRoots:[]))
            for(const r of others) if(typeof q==="string"&&(path.resolve(q)===r||path.resolve(q).startsWith(r+path.sep))) bad.push("workspace "+JSON.stringify(w.name)+" records a carrier under ANOTHER workspace root: "+q);
        }
        for(const b of broken) for(const w of ws.filter(x=>x.broken!==true)){
          let raw=""; try{ raw=JSON.stringify(w) }catch(e){}
          if(isStr(b.reason)&&raw.includes(b.reason)) bad.push("broken workspace reason of "+JSON.stringify(b.name)+" appears inside healthy workspace "+JSON.stringify(w.name)+" - failures are not isolated");
        }
        if(isStr(iso.runDoc)){
          let run=null;
          try{ run=JSON.parse(fs.readFileSync(iso.runDoc,"utf8")) }catch(e){ ne.push("isolation.runDoc "+iso.runDoc+" unreadable - "+e.message) }
          if(run&&ne.length===0){
            const rows=Array.isArray(run.workspaces)?run.workspaces:null;
            if(!rows) ne.push("isolation.runDoc has no workspaces[] - the coordinator document cannot corroborate the carrier");
            else for(const w of ws){
              const row=rows.find(r=>r&&r.name===w.name);
              if(!row){ ne.push("isolation.runDoc names no workspace "+JSON.stringify(w.name)+" - the carrier row has no production source"); continue }
              if(row.state!==w.state) bad.push("carrier state of "+JSON.stringify(w.name)+"="+JSON.stringify(w.state)+" disagrees with the coordinator run document state="+JSON.stringify(row.state));
              if((row.reason===undefined?null:row.reason)!==(w.reason===undefined?null:w.reason)) bad.push("carrier reason of "+JSON.stringify(w.name)+" disagrees with the coordinator run document");
            }
          }
        }
        if(!isInt(iso.leakedCarriers)) ne.push("isolation.leakedCarriers="+JSON.stringify(iso.leakedCarriers)+" is not an integer - a not-evaluated leak count must not read as 0");
        else if(iso.leakedCarriers!==0) bad.push("isolation.leakedCarriers="+iso.leakedCarriers+" - carriers leaked across workspace roots");
      }
    }
  }
  const pv=d.preview;
  if(!pv||typeof pv!=="object"||Array.isArray(pv)) ne.push("carrier preview block absent - 「warmup preview 显示 snapshot 与覆盖率」 has no production reading");
  else {
    if(!/^prev:[0-9a-f]{64}$/.test(String(pv.revisionId))) ne.push("preview.revisionId="+JSON.stringify(pv.revisionId)+" is not a content address");
    if(!/^warmup-snap:[0-9a-f]{64}$/.test(String(pv.warmupSnapshotId))) ne.push("preview.warmupSnapshotId="+JSON.stringify(pv.warmupSnapshotId)+" - the preview does not display WHICH frozen snapshot it covers");
    if(pv.provisional!==true) bad.push("preview.provisional="+JSON.stringify(pv.provisional)+" - a preview claims to be the formal report");
    if(pv.movedLatest!==false) bad.push("preview.movedLatest="+JSON.stringify(pv.movedLatest)+" - a provisional preview moved the formal latest pointer");
    const fp=pv.formalPublication||{};
    if(!Array.isArray(fp.requiredBeforeLatest)||fp.requiredBeforeLatest.length===0) bad.push("preview.formalPublication.requiredBeforeLatest is empty - the preview reads as ready-to-publish");
    const c=pv.coverage||{};
    for(const k of COV) if(!isInt(c[k])) ne.push("preview.coverage."+k+"="+JSON.stringify(c[k])+" is not an integer");
    if(ne.length===0&&isStr(pv.workspaceScope)){
      const list=(d.isolation&&Array.isArray(d.isolation.workspaces))?d.isolation.workspaces:[];
      const owner=list.find(w=>w&&w.workspaceScope===pv.workspaceScope);
      if(!owner) bad.push("preview.workspaceScope="+JSON.stringify(pv.workspaceScope)+" matches no workspace in isolation.workspaces - the preview cannot be attributed to one workspace");
      else {
        const f=path.join(owner.root,".quay","reports","previews",String(pv.revisionId)+".json");
        let rev=null;
        try{ rev=JSON.parse(fs.readFileSync(f,"utf8")) }catch(e){ ne.push("preview revision "+f+" unreadable - "+e.message) }
        if(rev){
          if(rev.schema!=="quay-report-preview/v1") bad.push("preview revision schema="+JSON.stringify(rev.schema)+" (need quay-report-preview/v1)");
          if(rev.revisionId!==pv.revisionId) bad.push("preview revision file id="+JSON.stringify(rev.revisionId)+" != carrier revisionId");
          if(rev.warmupSnapshotId!==pv.warmupSnapshotId) bad.push("preview revision warmupSnapshotId="+JSON.stringify(rev.warmupSnapshotId)+" != carrier "+JSON.stringify(pv.warmupSnapshotId));
          if(rev.provisional!==true) bad.push("preview revision provisional="+JSON.stringify(rev.provisional));
          const rc=rev.coverage||{};
          for(const k of COV) if(!isInt(rc[k])) ne.push("preview revision coverage."+k+"="+JSON.stringify(rc[k])+" is not an integer");
          if(ne.length===0){
            const sum=rc.covered+rc.pending+rc.deferred+rc.failed+rc.tombstoned+rc.dangling;
            if(sum!==rc.eligible) bad.push("preview coverage does not close: covered+pending+deferred+failed+tombstoned+dangling="+sum+" != eligible="+rc.eligible);
            const ratio=rc.eligible===0?1:rc.covered/rc.eligible;
            if(typeof rc.ratio!=="number"||Math.abs(rc.ratio-ratio)>1e-9) bad.push("preview.coverage.ratio="+rc.ratio+" disagrees with covered/eligible="+ratio);
          }
          for(const k of COV) if(rc[k]!==c[k]) bad.push("carrier preview.coverage."+k+"="+JSON.stringify(c[k])+" disagrees with the revision file "+JSON.stringify(rc[k]));
        }
      }
    }
  }
  if(ne.length){ console.error("NOT-EVALUATED: "+ne.join(" | ")); process.exit(3) }
  if(bad.length){ console.error("UNMET: "+bad.join(" | ")); process.exit(1) }
  console.log(JSON.stringify({isolation:{workspaces:d.isolation.workspaces.length,broken:d.isolation.workspaces.filter(w=>w.broken===true).map(w=>w.name)},preview:{revisionId:pv.revisionId,warmupSnapshotId:pv.warmupSnapshotId,coverage:pv.coverage}}));
  ' "$C"
expect: |
  退出 0 意味着 GOAL-920 退出条件⑤的隔离与 preview 两处在**生产载体**上被读出，且每条都能取假：

    1. 隔离（「任务/缓存/失败相互隔离」）：
       `.quay/report-goal-920-coldstart.json` 声明 `isolation{runDoc, leakedCarriers, workspaces[]}`；
       ≥2 个 workspace，每条的 `name/root/workspaceScope` 非空且 `workspaceScope`、`root` 各自唯一
       （共用 scope/root ⇒ 无法按 workspace 归属）；至少一个 workspace `broken:true` 且 `reason` 非空
       （隔离臂被真实演练，而不是假设）；所有非 broken workspace `state==="completed"` 且
       `coverageComplete===true`（一个坏掉的 workspace 不能把整轮拖停）；每个 workspace 的 `carrierRoots[]`
       不得落在另一个 workspace 的 root 下；broken workspace 的 `reason` 不得出现在任何健康 workspace 的记录里；
       `leakedCarriers` 必须是整数且等于 0（缺值/non-integer ⇒ not-evaluated，⛔ 不许把空值读成 0）；
       且 criterion **打开** `isolation.runDoc` 这份 coordinator 自己的 run 文档，逐 workspace 比
       `state` 与 `reason`——与载体不一致 ⇒ UNMET。

    2. preview（「warmup preview 显示 snapshot 与覆盖率，不能冒充正式完整报告」）：
       `preview.revisionId` 匹配 `^prev:[0-9a-f]{64}$`，`warmupSnapshotId` 匹配 `^warmup-snap:[0-9a-f]{64}$`
       （preview 必须显示它覆盖哪个 frozen snapshot）；`workspaceScope` 必须恰好属于 `isolation.workspaces` 中的一个；
       `provisional===true`、`movedLatest===false`、`formalPublication.requiredBeforeLatest` 非空
       （preview 不得被读成可发布/正式报告）；coverage 七键（eligible/covered/pending/deferred/failed/tombstoned/dangling）
       全为整数且闭合 `covered+pending+deferred+failed+tombstoned+dangling === eligible`，
       `ratio === covered/eligible`（eligible=0 时 ratio=1）；
       且 criterion **打开** 该 workspace 根下 `.quay/reports/previews/<revisionId>.json` 复核
       schema/revisionId/warmupSnapshotId/provisional 与七键分节——载体与 revision 文件不一致 ⇒ UNMET。

    3. 本条只收退出条件⑤的「隔离」与「preview snapshot/覆盖率」两处；run 不存在/不可解析/缺 isolation 或
       preview 块/criterion 读不到被点名的 run 文档或 revision 文件 ⇒ exit 3（not-evaluated，⛔ 不是 pass，
       也不是 fail）。它不退休 AC-994（后者读 batch=10、并发 4/8/16、fairness/restart、partialAccess 与
       report 的真实性），也不改动任何现有 AC。
```

### 五、边界（诚实）

- 本 AC 只收退出条件⑤的**隔离**与**preview snapshot/覆盖率**两处。**仍然没有 goal 级判据的**：①「均由对应任务落地，并由 Provider ABI 任务状态与可复核产物关联」→ 同族在飞 `gap-goal920-exit-condition1-task-landing-linkage-uncovered`（needs-human，候选 AC-996；AC-1001 只收了 goal_ac 归属）；②②后半 → `gap-goal920-exit-condition2-stale-retention-namespace-mixing-uncovered`（needs-human）；③后半 → `gap-goal920-exit-condition3-four-states-have-no-goal-level-reading`（needs-human）；④ → `gap-goal920-exit-condition4-replay-mechanical-checks-uncovered`（needs-human）；⑦ rubric/可恢复 → `gap-goal920-exit-condition5-rubric-evidence-and-recoverable-run-uncovered`（needs-human）。本任务按「只提一条」的纪律不越界。
- ⛔ 本任务不实现 `isolation`/`preview` 投影、不改 `coldstart-warmup-carrier.ts`。实现落点（供后续实现任务参考）：`plugin/scripts/coldstart-warmup-carrier.ts` 的 carrier 组装处新增 `isolation`（从 `readProjectsRun(hostRoot, runId)` 的 `workspaces[]` 投影：`name/root/state/reason` + `snapshot.workspaceScope`，并加一条「故意打断一个 fixture workspace」的臂与 `leakedCarriers` 计数）与 `preview`（从 `readPreview` 的最新 revision 投影 `revisionId/warmupSnapshotId/workspaceScope/provisional/movedLatest/formalPublication/coverage`）；既有 `plugin/test/coldstart-warmup-carrier.test.mjs` 需同步字段断言。
- 字段形状 `isolation`/`preview` 是提案，不是圣旨；实现方若改形状，本 AC 的 criterion 同步改，`expect` 的语义（隔离两侧对账；preview 绑定唯一 snapshot 且覆盖率闭合、不得冒充正式报告）必须保持不变。
- 本 AC 读的是 `.quay/report-goal-920-coldstart.json` 这条**生产载体**；其 fixture workspace 的输入是合成的（退出条件④要求自动化机械校验用合成 fixtures），所以它证明的是**机制读数**，不是语义质量（质量属退出条件⑦）。
- 载体今天在盘上**不存在**（`.quay/report-goal-920-coldstart.json`、`.quay/reports/previews/`、`.quay/semantic-cache/warmup-projects/` 均 absent），且同族 `gap-meta-coldstart-warmup-carrier-2`（ready）才会跑一次生产者、`gap-meta-coldstart-carrier-standby-routine-missing`（ready）才会把它登记进例程——在它们落地前本 AC 读 exit 3，这是正确的 not-evaluated，不是失败。

## Needs-Human

阻碍原因：GOAL-920 充分性 `insufficient` 跨整轮未变（在域 AC 6 条），退出条件⑤的「任务/缓存/失败相互隔离」与「warmup preview 显示 snapshot 与覆盖率」零覆盖。

要人裁定的三件事：① 采纳 / 驳回候选 AC-1002（`id`、`criterion`、`expect` 三处可改）；② 若驳回，须同时给出「退出条件⑤这两处改措辞」或「该条款由哪条 AC 承接」的裁定——否则本目标会继续停在 `insufficient`；③ 采纳后由人（或 `quay goal` CLI）创建并激活该 AC：本任务 ⛔ 不写 goal store、⛔ 不翻任何状态。

## AC

- [x] AC1｜**触发读数在场且带负控制。** 贴 `.quay/goal-sufficiency-followup.json` 的 `entries["GOAL-920"]`（key/since/filedAt）与 `.quay/goal-round.jsonl` 最后一轮 `goal-sufficiency` fact 逐字，并贴「同一谓词 GOAL-918=covered 115 / GOAL-920=insufficient 115 / GOAL-921=covered 16 + not-evaluated 1」作为负控制（§Proposal 开头，E1/E2）。
- [x] AC2｜**未覆盖的那句话逐字在场；零覆盖有计数、有命中样本、有负控制。** §一 逐字引用 `goals/GOAL-920-…md:34` 的退出条件第 5 条；§二 贴七谓词 × 六条在域 AC 的计数表、`'criterion'` 负控制（=2），并逐字引用 AC-994 唯一的 `preview` 命中与 AC-993 的 `coverage` 命中样本（E3/E4）。
- [x] AC3｜**「机制已存在但生产载体未投影」同时成立。** 贴 `grep -c '"isolation"' plugin/scripts/coldstart-warmup-carrier.ts` = 0，以及 carrier `warmup.workspaces[]`（:193-202）与 `partialAccess.preview`（:220）的字段清单，对照 coordinator run 文档（`semantic-warmup-carriers.ts:363-366`）与 preview 文档（`report-run-store.ts:723-733`）的字段（E5）。
- [x] AC4｜**拟加 criterion 十六臂当场干跑，各臂 criterion 逐字同一份。** A（真仓根，载体 absent）exit 3；B（诚实合成载体 + run 文档 + preview revision）exit 0；C1 共用 scope / C2 无 broken 臂 / C3 健康 workspace incomplete / C4 跨 root 载体 / C5 失败原因外溢 / C6 carrier 与 run 文档不一致 / C7 leakedCarriers=1 / C8 provisional=false / C9 movedLatest=true / C10 覆盖率不闭合 / C11 ratio 不自洽 ⇒ exit 1；C12 revision 文件缺失 / C13 缺 isolation 块 / C14 缺 preview 块 ⇒ exit 3（E6）。
- [x] AC5｜**不改任何状态。** `git status --porcelain goals/` 为空；本任务未写 goal store；本任务生成轮只新增本任务文件，未修改任何其它 `tasks/*.md`（工作树里 `tasks/gap-meta-ready-pool-apply-overhead-ab-refresh-routine.md` 的改动在本任务开始前就存在，不是本任务产生）（E7）。

## DoD

一条可被人直接采纳或驳回的 AC 提案：含逐字 criterion（§四）、零覆盖计数与负控制（§二）、机制真源与缺失投影的代码读数（§三）、十六臂干跑读数（E6）；采纳后由人创建并激活 AC-1002，再由实现方把 `isolation`/`preview` 投影加进 `plugin/scripts/coldstart-warmup-carrier.ts` 的 carrier 组装处并补 `plugin/test/coldstart-warmup-carrier.test.mjs` 的字段断言（⛔ 本任务不实现）。若人驳回，须同时给出「退出条件⑤这两处改措辞」或「该条款由哪条 AC 承接」的裁定，否则本目标会继续停在 `insufficient`。

## Evidence

**E1 — 触发读数（AC1）**：见 §Proposal 开头两块逐字引用；`filedAt = 2026-12-19T16:48:04.713Z` 由本次 spawn 写入。

**E2 — 负控制（AC1）**

```
$ python3 -c '<遍历 .quay/goal-round.jsonl，统计 name=="goal-sufficiency" 的 fact>'
counts {('GOAL-918','covered'):115, ('GOAL-920','insufficient'):115,
        ('GOAL-921','covered'):16,  ('GOAL-921','not-evaluated'):1}
last   {'GOAL-918':('2026-12-19T16:48:31.402Z','covered'),
        'GOAL-920':('2026-12-19T16:48:31.402Z','insufficient'),
        'GOAL-921':('2026-12-19T16:48:31.402Z','covered')}
```

**E3 — 在域集合（AC2 前提，直接量）**

```
$ grep -l '^goal: GOAL-920' goals/AC-*.md | wc -l   →  6
AC-989 achieved / AC-990 achieved / AC-991 achieved / AC-993 achieved / AC-994 active / AC-1001 active
```

**E4 — 谓词计数 + 命中样本 + 负控制（AC2）**

```
'隔离' ZERO | 'isolat' ZERO | '覆盖率' ZERO | 'workspaceScope' ZERO | 'warmup.workspaces' ZERO
'coverage' -> ['AC-993:11']   样本：semanticCoverage = hit/sections（抽取缓存命中率）
'preview'  -> ['AC-994:1']    样本逐字：warmup 过程中能读到明确 complete=false 的 provisional preview
control 'criterion' -> 2（同一谓词对已知为真样本命中）
```

**E5 — 机制真源 vs 载体投影（AC3）**

```
$ grep -c '"isolation"' plugin/scripts/coldstart-warmup-carrier.ts
0
coldstart-warmup-carrier.ts:193-202  warmup.workspaces[] = {name,root,kind,frozen,covered,remainingEligible,calls,coverageComplete}
                                     ⛔ 无 workspaceScope / reason / broken / carrierRoots
coldstart-warmup-carrier.ts:220      partialAccess.preview = {warmupRunId,revisionId,state,complete,eligible,covered,omitted,movedLatest}
                                     ⛔ 无 warmupSnapshotId / coverage / formalPublication
semantic-warmup-carriers.ts:363-366  ProjectsRunWorkspace.state ∈ {pending,running,completed,incomplete,failed,cancelled,not-evaluated,root-retargeted} + reason + snapshot.workspaceScope
report-run-store.ts:723-733          preview: warmupSnapshotId('warmup-snap:<64hex>') + workspaceScope + provisional + coverage{eligible,covered,pending,deferred,failed,tombstoned,dangling,ratio}
```

**E6 — 十六臂干跑（AC4）**

```
A  real-repo (carrier absent)              exit 3  NOT-EVALUATED: .quay/report-goal-920-coldstart.json absent
B  honest                                  exit 0  {"isolation":{"workspaces":3,"broken":["ws-c"]},"preview":{...}}
C1 two workspaces share one scope          exit 1  UNMET: two workspaces share one workspaceScope [...]
C2 no broken arm                           exit 1  UNMET: no workspace was exercised as broken ...
C3 healthy workspace state=incomplete      exit 1  UNMET: healthy workspace "ws-b" state="incomplete" (need completed) ...
C4 carrier under another workspace root    exit 1  UNMET: workspace "ws-a" records a carrier under ANOTHER workspace root: .../ws-b
C5 broken reason inside healthy workspace  exit 1  UNMET: broken workspace reason of "ws-c" appears inside healthy workspace "ws-a" ...
C6 carrier vs run document disagree        exit 1  UNMET: carrier state of "ws-a"="completed" disagrees with the coordinator run document state="incomplete"
C7 leakedCarriers=1                        exit 1  UNMET: isolation.leakedCarriers=1 - carriers leaked across workspace roots
C8 provisional=false                       exit 1  UNMET: preview.provisional=false - a preview claims to be the formal report
C9 movedLatest=true                        exit 1  UNMET: preview.movedLatest=true - a provisional preview moved the formal latest pointer
C10 coverage does not close                exit 1  UNMET: preview coverage does not close: ...=11 != eligible=10
C11 ratio lie                              exit 1  UNMET: preview.coverage.ratio=0.5 disagrees with covered/eligible=0.7
C12 preview revision file missing          exit 3  NOT-EVALUATED: preview revision ... unreadable
C13 isolation block absent                 exit 3  NOT-EVALUATED: carrier isolation block absent ...
C14 preview block absent                   exit 3  NOT-EVALUATED: carrier preview block absent ...
```

**E7 — 未改状态（AC5）**

```
$ git status --porcelain goals/     →  (empty)
$ git status --porcelain tasks/     →  M tasks/gap-meta-ready-pool-apply-overhead-ab-refresh-routine.md   （本任务开始前已存在，不是本次产生）
```

## Touches

- tasks/gap-goal920-exit-condition5-isolation-and-preview-coverage-uncovered.md

⛔ 无测试文件、⛔ 不新增 `plugin/scripts/*`：本任务无代码路径（产物是提案文本与十六臂干跑读数），其读数是 criterion 各臂当场干跑，不进套件（同族先例 `gap-goal920-exit-condition2-stale-retention-namespace-mixing-uncovered`、`gap-goal920-exit-condition3-four-states-have-no-goal-level-reading`、`gap-goal920-exit-condition4-replay-mechanical-checks-uncovered`、`gap-goal920-exit-condition5-rubric-evidence-and-recoverable-run-uncovered`，其 Touches 同为自我单条）。⛔ 不改 `goals/*.md`：本任务不写 goal store，采纳与否是人。实现落点已在 §五 点名，归后续实现任务。

<!-- dedup-ref --> 关联但不重复：`gap-goal920-exit-condition1-task-landing-linkage-uncovered`、`gap-goal920-exit-condition2-stale-retention-namespace-mixing-uncovered`、`gap-goal920-exit-condition3-four-states-have-no-goal-level-reading`、`gap-goal920-exit-condition4-replay-mechanical-checks-uncovered`、`gap-goal920-exit-condition5-rubric-evidence-and-recoverable-run-uncovered` 五条在飞 needs-human 提案分别收退出条件①、②后半、③后半、④、⑦；本提案只收退出条件⑤的「隔离」与「preview snapshot/覆盖率」两处，机制（coordinator run 文档 + preview revision 文件对账）与判据对象均不同，不构成重复立案。