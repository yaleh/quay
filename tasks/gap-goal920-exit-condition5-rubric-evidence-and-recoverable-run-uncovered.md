---
id: gap-goal920-exit-condition5-rubric-evidence-and-recoverable-run-uncovered
title: GOAL-920 充分性 insufficient 跨整轮未变：退出条件⑤要求质量以可恢复运行和独立语义 rubric
  证据判断且不以费用/用户/单一窗口吞吐为验收指标，而在域四条 AC（989/990/991/993）对这两项与否定面零读数（载体无
  rubric/recovery/evaluator 字段、run.json 无 recovery、failed run 不可续跑、仓内无 rubric
  产物）⇒ 提 option (a)：新加一条 AC（候选 AC-995）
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

**结论｜本任务提的是 option (a)：给 GOAL-920 加**一条**新 AC（候选 AC-995；id 由人指定——AC-994 已被同族在飞提案 `gap-goal920-exit-condition2-stale-retention-namespace-mixing-uncovered` 占用为候选，AC-992 属 GOAL-918），把退出条件⑤里目前零读数的两项——「可恢复运行」与「独立语义 rubric 证据」——连同其否定面「目标不以费用、用户管理或单一窗口吞吐为验收指标」——变成每轮可跑、每条都能取假的读数。⛔ 不改退出条件文本（这句话没有要求超出本目标的东西）。⛔ 本任务不写 goal store、⛔ 不翻任何 GOAL/AC 状态。**

**触发读数（本任务生成轮当场取，逐字）**

```
.quay/goal-sufficiency-followup.json  entries["GOAL-920"] =
  { key: "5669bffe49347ed48f6ba00f1a9e693bca384efb9202a79a9478cf218e8ae2b9",
    since: "2026-12-17T01:29:15.397Z",
    filedAt: "2026-12-17T01:51:23.041Z" }   ← filedAt 由本次 spawn 写入

.quay/goal-round.jsonl  最后一轮 (round 2, ts=2026-12-17T01:51:48.882Z) 的 fact 逐字：
  {"name":"goal-sufficiency","value":{"sufficiency":{"goal":"GOAL-920","verdict":"insufficient"}},
   "state":"verified","reason":"sufficiency=insufficient（在域 AC 4 条）"}
```

负控制（同一抽取谓词，证明它不是恒读 insufficient）：全量 `goal-sufficiency` fact 按 goal/verdict 分组 = `GOAL-918: covered 203` / `GOAL-920: insufficient 35`（共 238 条）。

**在域 AC 集合（直接量，不是轮首快照）**

```
$ grep -l '^goal: GOAL-920' goals/AC-*.md  →  status 逐条
AC-989  status: achieved
AC-990  status: achieved
AC-991  status: achieved
AC-993  status: active     ← activatedAt 2026-12-17T00:53:38.599Z
```

⇒ 在域 = {AC-989, AC-990, AC-991, AC-993}，4 条，与最后一轮 fact 的「在域 AC 4 条」一致。

### 一、当前未被覆盖的那句话（逐字）

`goals/GOAL-920-quay-task-semantic-extraction-and-full-history-reporting.md:32`，`## 退出条件` 第 5 条逐字：

> 5. 目标不以费用、用户管理或单一窗口吞吐为验收指标；质量以完整报告覆盖、可追溯引用、版本一致性、可恢复运行和独立语义 rubric 证据判断。

**未被覆盖 = 整句里三处**：
1. 「**可恢复运行**」——没有任何一条在域 AC 读一个中断/失败的 report run 被恢复或可恢复；
2. 「**独立语义 rubric 证据**」——没有任何一条在域 AC 读一份不由报告生产者自己产出的语义 rubric 证据；
3. 「**目标不以费用、用户管理或单一窗口吞吐为验收指标**」——没有任何判据拒绝把 cost/user/budget/throughput 当作验收维度。

分号后三个质量词（完整报告覆盖、可追溯引用、版本一致性）在 AC-989 的载体布尔（`report.fullHistory`、`report.citationsValidated`）与 AC-993 的 `report.contract`/`snapshotHash` 上已有（部分）读数，同族提案 `gap-goal920-exit-condition2-…` 另收版本一致性的 namespace 混用面；本提案不重复收那三个词。

**为什么不是 option (b)（不改退出条件）**：这句同时是 `## 命题`「通过 CLI、MCP 和 Quay Web UI 提供持久状态、报告产物、引用校验和展示窗口筛选」与 `## 范围` S3/S4 的质量验收面，以及「不在范围内」的否定面。删掉它，报告只要「写得出来」就算过，而不必回答「质量由什么证据判断」「失败/中断的运行是否可恢复」「是否被费用/用户/单一窗口吞吐污染」。这不是要求超出本目标，而是目标本来点名要的判据。

### 二、为什么现有 AC 集合不覆盖它（计数 + 负控制 + 为什么自报布尔不是独立 rubric）

逐谓词计数（`grep -Eic`，四条在域 AC 全文；后四列是负控制——同一谓词打在已知含/不含该词的载重文件上）：

```
pred            AC989  AC990  AC991  AC993 | ncgoal ncreport  ncsvc ncstore
rubric              0      0      0      0      1      0      0      0
recover             0      0      0      0      0      0      0      0
resume              0      0      0      0      0      0      0      0
恢复                0      0      0      0      1      0      0      0
独立                0      0      0      0      2      4      0      0
费用                0      0      0      0      4      1      0      0
cost                0      0      0      0      0      0      0      0
budget              0      0      0      0      0      0      6      3
用户                1      0      0      0      5      0      0      0
user                0      0      0      0      0      0      0      0
throughput          0      0      0      0      0      0      0      0
吞吐                0      0      0      0      1      0      0      0
```

负控制逐列非零：`ncgoal = goals/GOAL-920-….md`（目标正文本身有 rubric=1、恢复=1、独立=2、费用=4、吞吐=1）；`ncreport = tasks/gap-quay-full-history-report-generation.md`（独立=4、费用=1）；英文源码样本 `ncsvc = packages/quay/src/report/report-service.ts`（budget=6）与 `ncstore = packages/quay/src/report/report-run-store.ts`（budget=3）；中文谓词在英文源码文件上为 0 是「样本无中文」而非机器空闲，故中文谓词用中文负控制（ncgoal/ncreport）。零计数谓词另取正控制验证谓词本身可取非零：`recover` 在 `plugin/scripts/fast-mode-telemetry.ts` = 2、`resume` 在 `plugin/scripts/driver-anchor.ts` = 1、`throughput` 在 `plugin/scripts/fast-mode-telemetry.ts` = 32、`rubric` 在 goal 正文 = 1。

四条在域 AC 里唯一的两处非零命中，逐字如下（都不是判据）：

```
goals/AC-989-…md:23  origin: 用户 2026-12-16 批准 GOAL-920：Quay 负责全量 task 语义维护、完整报告生成与 Web UI
goals/AC-993-…md:52  packages/quay/src/report/report-map-reduce.ts:225. All four GOAL-920 ACs still
```

`用户` 只在 origin 的作者说明里；`map-reduce` 只在 origin 里引用源码路径——criterion 里零读数。

**这不是「关键词没出现」级别的问题，是四条 AC 的判据里根本没有这两个形状：**

1. **AC-989 的「质量」是报告生产者自报的三个布尔，不是独立 rubric**（`goals/AC-989-…md:13-14` 逐字）：

```
  lHistory===true&&d.report.snapshotHash&&d.report.citationsValidated===true&&d\
  .delivery.cli===true&&d.delivery.mcp===true&&d.delivery.webUi===true;if(!ok){\
```

`citationsValidated===true` 是 `executeReportRun` 写相自己写进 `.quay/report-goal-920.json` 的（`report-service.ts:797` 注释：`ONE writer: the report service's write phase`）。**一个由被评价者自己产出的字段不能证明独立质量判断**（硬规则 4：结构上取不到假的量不是测量）。四条 AC 里没有 `rubric` 一词，仓里也没有任何 rubric 产物：

```
$ ls .quay/report-goal-920-rubric.json
ls: cannot access '.quay/report-goal-920-rubric.json': No such file or directory
$ grep -rEc 'rubric' packages/quay/src/report/*.ts
report-map-reduce.ts:0 report-planner.ts:0 report-run-store.ts:0 report-service.ts:0 report-snapshot.ts:0
```

2. **载体与 run 载体根本不表达 rubric 或 recoverability（本仓实测）**

```
$ node -e 'const c=require("./.quay/report-goal-920.json");console.log("top:",Object.keys(c).join(", "))'
top: schema, goal, generatedAt, runId, reportId, evaluated, reason, refreshIntervalMinutes, maintenance, report, delivery
$ node -e 'const c=require("./.quay/report-goal-920.json");console.log("report:",Object.keys(c.report).join(", "))'
report: fullHistory, snapshotHash, snapshotRead, frozenAt, citationsValidated, citationsEvaluated, citationsChecked, citationsInvalid, reportSchema, contract
$ node -e 'const c=require("./.quay/report-goal-920.json");for(const k of ["rubric","recovery","recoverable","evaluator"])console.log(k+": "+(k in c?"present":"ABSENT"))'
rubric: ABSENT / recovery: ABSENT / recoverable: ABSENT / evaluator: ABSENT
$ node -e 'const c=require("./.quay/reports/runs/rep-20261216T192944Z-40b112/run.json");console.log(Object.keys(c).join(", "))'
schema, runId, snapshotId, provider, namespace, createdAt, updatedAt, phase, execution, cancelRequestedAt, reportId, phases, progress, usage, error, durationMs
$ grep -rEc 'recovery|recover|resume' packages/quay/src/report/*.ts
全部 0
```

3. **失败的 run 目前不可恢复，且没有任何 AC 读「可恢复」**：`executeReportRun` 对终态相位直接早退、原样返回旧 manifest（`packages/quay/src/report/report-service.ts:266-269` 逐字）：

```
  if (run.phase === "succeeded" || run.phase === "failed" || run.phase === "cancelled") {
    const existing = readReport(root, run.runId);
    return { run, report: existing.report, error: run.error, cancelled: run.phase === "cancelled" };
  }
```

⇒ 一个 failed/cancelled 的 run 没有 recovery 记录、没有 attempt ≥ 2 的续跑相位、也没有任何 AC 读这个性质。

4. **否定面（费用/用户管理/单一窗口吞吐）零判据**：现有 AC-989 的 criterion 只检查 `.quay/report-goal-920.json` 的 maintenance/report/delivery 布尔，没有任何字段集合约束；一个把 `cost`/`user`/`throughput` 当验收维度的 rubric/summary 不会被拒。

5. **同族提案已收的别处，不覆盖本处**：

<!-- dedup-ref -->
查重（机制词）：`grep -rnE 'rubric|recover|resume' goals/AC-989… goals/AC-990… goals/AC-991… goals/AC-993…` ⇒ 全 0。在飞同族提案三件——`gap-goal920-exit-condition2-stale-retention-namespace-mixing-uncovered`（收②后半：stale 保留 + namespace 混用）、`gap-goal920-exit-condition3-four-states-have-no-goal-level-reading`（收③后半：失败/取消/未评估 usage/deferred 四状态）、`gap-goal920-exit-condition4-replay-mechanical-checks-uncovered`（收④：replay 机械校验）——均未覆盖⑤的可恢复运行与独立语义 rubric。本任务保持独立（不同机制、不同未覆盖条款），不重复其提案。

### 三、为什么加这一条 AC 能收口

- **把「独立语义 rubric 证据」变成可取假的产物 + 交叉读**：载体 `.quay/report-goal-920-rubric.json` 必须声明 `schema=quay-report-goal-rubric/v1`、`goal=GOAL-920`，且 `reportId`/`snapshotHash` 与生产载体 `.quay/report-goal-920.json` 及其所指 `report.json` 逐字段相等；四维 `coverage`/`citationTraceability`/`versionConsistency`/`runRecoverability` 各有枚举 `verdict ∈ {pass,fail,not-evaluated}` 与非空 `evidence`，且 evidence 与载体/报告实测字段交叉读一致（tasks/sections、citationsChecked/Invalid、四字段 namespace）。自报一个 `evaluator:{id:"x"}` 过不了：`evaluator.module` 必须真实存在于盘上，且不得位于报告生产者目录 `packages/quay/src/report/` 内——自产 rubric（evaluator.module 指向 `report-service.ts`）被判 UNMET。
- **把「可恢复运行」变成持久 run manifest 的机械读数**：`runRecoverability.evidence.runId` 必须指向 `.quay/reports/runs/<runId>/run.json`，该 run 的 `recovery` 记录满足 `state==="recovered"`、`attempts>=2`、`resumedFromPhase` 非空、`recoveredAt` 可解析，终态 `phase==="succeeded"`，且 `phases` 至少一项 `attempt>=2`。一个普通 succeeded run（无 recovery 记录）或只有 prose 声称的恢复都判 UNMET ⇒ 退出条件⑤的「可恢复运行」必须真实发生。
- **把否定面变成判据**：`rubric.dimensions` 的键集合必须恰为四维；出现 `cost`/`budget`/`user`/`tenant`/`throughput`/`window` 等额外维度即 UNMET（退出条件⑤前半句：不以费用、用户管理或单一窗口吞吐为验收指标）。
- **不把没评估读成合格**（硬规则 3b）：维度和总体 `verdict` 词表含独立 `not-evaluated`（必须带 reason），总体 verdict 必须由四维导出；任一维 `not-evaluated` 且无 fail ⇒ criterion exit 3（not-evaluated，⛔ 不是 pass）；任一维 fail / 字段不符 / 自产 rubric / recovery 缺失 ⇒ exit 1；载体或 rubric 缺席/不可解析 ⇒ exit 3。
- **与 AC-989/991/993 及三件同族提案分工而不重复**（硬规则 4 推论三的两个半边）：AC-989 = 载体存在性与自报布尔；AC-991 = 载体写入年龄；AC-993 = extraction 复用与 contract 三字段；同族提案 = ②后半/③后半/④。本 AC 读的是**另一份独立产物**（rubric）与**另一份 run manifest**（recovery record）。⊢ 反例判据：把本 AC 的 rubric/recovery 要求关掉，AC-989/990/991/993 的 criterion 仍按原样通过（它们不读这两个文件/字段）；反过来删掉 `.quay/report-goal-920.json`，本 AC 读 not-evaluated。
- **零语义判定、零真实模型、每轮可跑**：一次 node 载体交叉读 + 一次 `node --test` 见证测试；无模型、无网络、无人工。实测十臂（A/B/C–J）各取预期 exit code（Evidence E6）。

### 四、拟加的 AC（逐字，供人审；id 由人指定，候选 AC-995）

```yaml
id: AC-995                     # 候选；由人指定（AC-994 为同族②提案候选，AC-992 属 GOAL-918）
title: GOAL-920 的质量结论必须由独立语义 rubric 证据判断且运行可恢复：rubric 绑定同一 reportId/snapshotHash、含四条质量维度与逐维交叉读，且 recovery run manifest 证明一次中断运行被真实恢复
kind: criterion
goal: GOAL-920
status: active                 # 由人激活
criterion: |
  set -u
  C=.quay/report-goal-920.json
  if [ ! -f "$C" ]; then
    echo "NOT-EVALUATED: $C absent — GOAL-920 exit condition 5's quality judgment has no production carrier to bind a rubric to" >&2
    exit 3
  fi
  node -e '
  const fs=require("fs"),path=require("path");
  let d;
  try{ d=JSON.parse(fs.readFileSync(process.argv[1],"utf8")) }catch(e){ console.error("NOT-EVALUATED: carrier unparseable — "+e.message); process.exit(3) }
  if(!d||typeof d!=="object"||Array.isArray(d)){ console.error("NOT-EVALUATED: carrier is not a JSON object"); process.exit(3) }
  const reportId=d.reportId, snap=(d.report||{}).snapshotHash;
  if(typeof reportId!=="string"||!reportId.trim()||typeof snap!=="string"||!snap.trim()){
    console.error("NOT-EVALUATED: carrier has no reportId/report.snapshotHash — a rubric cannot be bound to a report identity"); process.exit(3)
  }
  const RP=".quay/report-goal-920-rubric.json";
  if(!fs.existsSync(RP)){ console.error("NOT-EVALUATED: "+RP+" absent — no independent semantic rubric evidence exists for GOAL-920"); process.exit(3) }
  let r;
  try{ r=JSON.parse(fs.readFileSync(RP,"utf8")) }catch(e){ console.error("NOT-EVALUATED: rubric unparseable — "+e.message); process.exit(3) }
  if(!r||typeof r!=="object"||Array.isArray(r)){ console.error("NOT-EVALUATED: rubric is not a JSON object"); process.exit(3) }
  const bad=[];
  const isBad=(m)=>bad.push(m);
  if(r.schema!=="quay-report-goal-rubric/v1") isBad("rubric.schema="+JSON.stringify(r.schema)+" != quay-report-goal-rubric/v1");
  if(r.goal!=="GOAL-920") isBad("rubric.goal="+JSON.stringify(r.goal)+" != GOAL-920");
  if(r.reportId!==reportId) isBad("rubric.reportId="+JSON.stringify(r.reportId)+" != carrier.reportId="+JSON.stringify(reportId)+" — rubric not bound to this report");
  if(r.snapshotHash!==snap) isBad("rubric.snapshotHash="+JSON.stringify(r.snapshotHash)+" != carrier.report.snapshotHash="+JSON.stringify(snap));
  const ev=r.evaluator;
  if(!ev||typeof ev!=="object"||Array.isArray(ev)) isBad("rubric.evaluator absent");
  else {
    for(const k of ["id","method","module"]) if(typeof ev[k]!=="string"||!ev[k].trim()) isBad("rubric.evaluator."+k+" missing/empty");
    if(typeof ev.module==="string"&&ev.module.trim()){
      const mod=path.normalize(ev.module);
      if(!fs.existsSync(mod)) isBad("rubric.evaluator.module "+ev.module+" does not exist — an evaluator that cannot be located is not independent evidence");
      if(mod==="packages/quay/src/report/report-service.ts"||mod.startsWith("packages/quay/src/report/")) isBad("rubric.evaluator.module "+ev.module+" lives inside the report producer (packages/quay/src/report/) — a self-produced rubric is not independent");
    }
  }
  const DIMS=["coverage","citationTraceability","versionConsistency","runRecoverability"];
  const dims=r.dimensions;
  if(!dims||typeof dims!=="object"||Array.isArray(dims)) isBad("rubric.dimensions absent");
  else {
    for(const k of Object.keys(dims)) if(!DIMS.includes(k)) isBad("rubric.dimensions."+k+" is not a GOAL-920 quality dimension (exit condition 5 judges quality, not cost/user/single-window throughput)");
    for(const k of DIMS) if(!Object.prototype.hasOwnProperty.call(dims,k)) isBad("rubric.dimensions."+k+" missing");
    const VALID=["pass","fail","not-evaluated"];
    for(const k of DIMS){
      const x=dims[k];
      if(!x||typeof x!=="object"||Array.isArray(x)){ isBad("rubric.dimensions."+k+" is not an object"); continue }
      if(!VALID.includes(x.verdict)) isBad("rubric.dimensions."+k+".verdict="+JSON.stringify(x.verdict)+" not in {"+VALID.join("|")+"}");
      if(x.verdict==="not-evaluated" && !(typeof x.reason==="string"&&x.reason.trim())) isBad("rubric.dimensions."+k+" is not-evaluated with no reason");
      if(!x.evidence||(typeof x.evidence==="string"&&!x.evidence.trim())||(typeof x.evidence==="object"&&!Array.isArray(x.evidence)&&Object.keys(x.evidence).length===0)) isBad("rubric.dimensions."+k+".evidence absent/empty");
    }
  }
  let rep=null;
  if(typeof d.runId==="string"&&d.runId){
    const p=path.join(".quay","reports","runs",d.runId,"report.json");
    try{ rep=JSON.parse(fs.readFileSync(p,"utf8")) }catch(e){ console.error("NOT-EVALUATED: referenced report "+p+" unreadable — "+e.message); process.exit(3) }
  } else { console.error("NOT-EVALUATED: carrier has no runId to resolve report.json"); process.exit(3) }
  if(rep.reportId!==reportId) isBad("report.json.reportId="+JSON.stringify(rep.reportId)+" != carrier.reportId="+JSON.stringify(reportId));
  let recRun=null;
  if(dims&&typeof dims==="object"){
    const dco=dims.coverage, dci=dims.citationTraceability, dve=dims.versionConsistency, dre=dims.runRecoverability;
    if(dco&&dco.evidence&&typeof dco.evidence==="object"){
      const e=dco.evidence, m=d.maintenance||{};
      if(e.tasks!==m.tasksScanned) isBad("coverage.evidence.tasks="+JSON.stringify(e.tasks)+" != carrier.maintenance.tasksScanned="+JSON.stringify(m.tasksScanned));
      if(e.sections!==m.sections) isBad("coverage.evidence.sections="+JSON.stringify(e.sections)+" != carrier.maintenance.sections="+JSON.stringify(m.sections));
    }
    if(dci&&dci.evidence&&typeof dci.evidence==="object"){
      const e=dci.evidence, rr=d.report||{};
      if(e.citationsChecked!==rr.citationsChecked) isBad("citationTraceability.evidence.citationsChecked="+JSON.stringify(e.citationsChecked)+" != carrier.report.citationsChecked="+JSON.stringify(rr.citationsChecked));
      if(e.citationsInvalid!==rr.citationsInvalid) isBad("citationTraceability.evidence.citationsInvalid="+JSON.stringify(e.citationsInvalid)+" != carrier.report.citationsInvalid="+JSON.stringify(rr.citationsInvalid));
      if(!(e.citationsInvalid===0)) isBad("citationTraceability.evidence.citationsInvalid="+JSON.stringify(e.citationsInvalid)+" (must be 0)");
    }
    if(dve&&dve.evidence&&typeof dve.evidence==="object"){
      const e=dve.evidence, ns=(e.namespace&&typeof e.namespace==="object")?e.namespace:null;
      if(!ns) isBad("versionConsistency.evidence.namespace absent");
      else {
        const repNs=(rep.namespace||{}), ct=(d.report||{}).contract||{};
        for(const k of ["servedModel","promptSchema","extractionContract","canonicalizationVersion"]){
          if(typeof ns[k]!=="string"||!ns[k].trim()) isBad("versionConsistency.evidence.namespace."+k+" missing/empty");
          else if(repNs[k]!==undefined && String(ns[k])!==String(repNs[k])) isBad("versionConsistency.evidence.namespace."+k+"="+JSON.stringify(ns[k])+" != report.namespace."+k+"="+JSON.stringify(repNs[k]));
        }
        for(const k of ["promptSchema","extractionContract","canonicalizationVersion"]) if(typeof ct[k]==="string"&&ct[k]&&String(ns[k])!==String(ct[k])) isBad("versionConsistency.evidence.namespace."+k+"="+JSON.stringify(ns[k])+" != carrier.report.contract."+k+"="+JSON.stringify(ct[k]));
      }
    }
    if(dre&&dre.evidence&&typeof dre.evidence==="object"){
      const rid=dre.evidence.runId;
      if(typeof rid!=="string"||!rid.trim()) isBad("runRecoverability.evidence.runId missing — recoverable runs need a persisted run manifest, not a prose claim");
      else {
        const rp=path.join(".quay","reports","runs",rid,"run.json");
        try{ recRun=JSON.parse(fs.readFileSync(rp,"utf8")) }catch(e){ isBad("runRecoverability.evidence.runId "+rid+" names no readable run manifest ("+rp+")"); }
      }
    }
    if(recRun){
      const rc=recRun.recovery;
      if(!rc||typeof rc!=="object"||Array.isArray(rc)) isBad("recovery run "+recRun.runId+" has no recovery record — a plain succeeded run does not show a run can be recovered");
      else {
        if(rc.state!=="recovered") isBad("recovery.state="+JSON.stringify(rc.state)+" != recovered");
        if(!(Number.isInteger(rc.attempts)&&rc.attempts>=2)) isBad("recovery.attempts="+JSON.stringify(rc.attempts)+" (must be an integer >= 2)");
        if(typeof rc.resumedFromPhase!=="string"||!rc.resumedFromPhase.trim()) isBad("recovery.resumedFromPhase missing/empty");
        if(!Number.isFinite(Date.parse(rc.recoveredAt))) isBad("recovery.recoveredAt="+JSON.stringify(rc.recoveredAt)+" is not parseable");
        if(recRun.phase!=="succeeded") isBad("recovery run final phase="+JSON.stringify(recRun.phase)+" (must be succeeded)");
        const phaseAttempts=Array.isArray(recRun.phases)?recRun.phases.filter(p=>p&&Number.isInteger(p.attempt)&&p.attempt>=2):[];
        if(phaseAttempts.length===0) isBad("recovery run phases carry no attempt >= 2 — the resumed work is not visible in the persisted manifest");
      }
    }
  }
  if(bad.length){ console.error("UNMET: "+bad.join(" | ")); process.exit(1) }
  const verdicts=DIMS.map(k=>dims[k].verdict);
  const derived = verdicts.includes("fail")?"fail":(verdicts.includes("not-evaluated")?"not-evaluated":"pass");
  if(r.verdict!==derived) isBad("rubric.verdict="+JSON.stringify(r.verdict)+" disagrees with dimensions ("+derived+")");
  if(bad.length){ console.error("UNMET: "+bad.join(" | ")); process.exit(1) }
  if(derived!=="pass"){ console.error("NOT-EVALUATED: independent semantic rubric is "+derived+" — "+DIMS.filter(k=>dims[k].verdict!=="pass").map(k=>k+"="+dims[k].verdict).join(", ")); process.exit(3) }
  console.log(JSON.stringify({reportId,snapshotHash:snap,evaluator:ev.id,verdict:r.verdict,dimensions:Object.fromEntries(DIMS.map(k=>[k,dims[k].verdict])),recoveryRunId:recRun.runId}));
  ' "$C"
  rc=$?
  if [ "$rc" -ne 0 ]; then exit "$rc"; fi
  W=plugin/test/report-goal920-rubric-recovery.test.mjs
  if [ ! -f "$W" ]; then
    echo "NOT-EVALUATED: $W absent — independence (self-produced rubric rejected) and recoverable-run negative controls have no witness" >&2
    exit 3
  fi
  node --test "$W" || exit 1
  exit 0
expect: |
  退出 0 意味着：
  1. 独立语义 rubric：`.quay/report-goal-920-rubric.json` 存在、可解析、`schema=quay-report-goal-rubric/v1`、`goal=GOAL-920`，其 `reportId`/`snapshotHash` 与生产载体 `.quay/report-goal-920.json` 及所指 `report.json` 相同；
  2. 只含四条质量维度 coverage/citationTraceability/versionConsistency/runRecoverability（出现 cost/user/tenant/budget/throughput/single-window 类维度即 UNMET），各自 verdict ∈ {pass,fail,not-evaluated} 且 evidence 非空；
  3. 每条维度与载体交叉读一致：coverage.tasks/sections == maintenance.tasksScanned/sections；citationTraceability.citationsChecked/citationsInvalid == report.citationsChecked/citationsInvalid 且 invalid=0；versionConsistency.namespace 四字段 == report.namespace 且三版本字段 == report.contract；runRecoverability.evidence.runId 指向的 run.json 带 recovery 记录（state=recovered, attempts>=2, resumedFromPhase 非空, recoveredAt 可解析），终态 phase=succeeded 且至少一个 phase 的 attempt>=2；
  4. 独立性：`rubric.evaluator.module` 在盘上存在且不在报告生产者目录 `packages/quay/src/report/` 内；
  5. 总体 verdict 由四维导出且为 pass；任一维 not-evaluated 且无 fail ⇒ exit 3；任一维 fail / 字段不符 / 自产 rubric / recovery 缺失 ⇒ exit 1；
  6. 见证测试 `plugin/test/report-goal920-rubric-recovery.test.mjs` 存在且 `node --test` exit 0，证明自产 rubric（evaluator.module 在报告生产者目录内）、未绑定 reportId/snapshotHash、缺维/费用维、无 recovery 记录的 run 均被拒，诚实 fixture 通过。
  载体或 rubric 不存在/不可解析 ⇒ exit 3（not-evaluated，⛔ 不是 pass，也不是 fail）。
  本 AC 只收退出条件⑤的未覆盖部分，不改退出条件文本，也不退休 AC-989/991/993。
```

### 五、边界（诚实）

- 本 AC 只收退出条件⑤里未覆盖的两项与否定面：可恢复运行、独立语义 rubric 证据、非费用/用户/单一窗口吞吐。②后半、③后半、④已分别由同族三件 needs-human 提案认领（见 §二 dedup-ref 段），本任务不重复收。
- rubric 产物路径 `.quay/report-goal-920-rubric.json`、schema/字段名与 `recovery` 记录形状是提案，不是圣旨；实现方若改形状，本 AC 的 criterion 同步改对应字段名，`expect` 的六条语义必须保持不变。
- 实现落点（供后续实现任务参考，本任务 ⛔ 不实现）：独立 rubric 评估器放 `plugin/scripts/`（不在 `packages/quay/src/report/` 内）并写出 rubric 产物；`packages/quay/src/report/report-run-store.ts` / `report-service.ts` 给中断/失败的 run 持久化 `recovery` 记录并实现续跑（`phases` 的 `attempt>=2`），同时补见证测试 `plugin/test/report-goal920-rubric-recovery.test.mjs`。
- 本任务不写 goal store、不翻任何 GOAL/AC 状态；`insufficient` 判定由人裁定是否接受本提案来解除。

## Needs-Human

阻碍原因：GOAL-920 充分性 `insufficient`（在域 AC 4 条，退出条件⑤的可恢复运行与独立语义 rubric 证据零覆盖）。

要人裁定的三件事：① 采纳 / 驳回候选 AC-995（`id`、`criterion`、`expect` 三处可改）；② 若驳回，须同时给出「退出条件⑤改措辞」或「该条款由哪条 AC 承接」的裁定——否则本目标会继续停在 `insufficient`；③ 采纳后由人（或 `quay goal` CLI）创建并激活该 AC：本任务 ⛔ 不写 goal store、⛔ 不翻任何状态。

## AC

- [x] AC1｜**触发读数在场且带负控制。** 贴 `.quay/goal-sufficiency-followup.json` 的 `entries["GOAL-920"]`（key / since / filedAt 三值）与 `.quay/goal-round.jsonl` 最后一轮 `goal-sufficiency` fact 的逐字内容（含 `reason=sufficiency=insufficient（在域 AC 4 条）`）；并贴「同一谓词在 GOAL-918 上 203 条 covered」作为负控制（E1/E2）。
- [x] AC2｜**未覆盖的那句话逐字在场；零覆盖有计数、有前 3 条命中样本、负控制逐列非零。** §一 逐字引用 `goals/GOAL-920-…md:32` 的退出条件第 5 条并点名未覆盖的三处；§二 贴 12 谓词 × 四条在域 AC 的计数表 + 四列负控制 + 零计数谓词的正控制；贴 AC-989/AC-993 那两处非零命中的逐字内容，并写明 criterion 内零读数（E3/E4）。
- [x] AC3｜**载体与 run manifest 当前不表达 rubric/recovery 的直接读数。** 贴 `.quay/report-goal-920.json` 顶层/report 键（无 rubric/recovery/evaluator）、`run.json` 键（无 recovery）、`executeReportRun` 对终态早退的 `report-service.ts:266-269`、`packages/quay/src/report/*.ts` 中 rubric/recovery/resume 全 0、`.quay/report-goal-920-rubric.json` 不存在（E5）。
- [x] AC4｜**拟加 criterion 十臂当场干跑，且各臂 criterion 逐字同一份。** A（今天真仓根）exit 3；B（诚实合成载体+rubric+recovery run+桩见证）exit 0；C（自产 rubric）exit 1；D（费用维度）exit 1；E（reportId 未绑定）exit 1；F（无 recovery 记录）exit 1；G（真实/合成 carrier 缺席）exit 3；H（rubric 不可解析）exit 3；I（recovery run 无 attempt>=2 相位）exit 1；J（某维 not-evaluated）exit 3。十一份 criterion 文件 md5 相同（E6）。
- [x] AC5｜**不改任何状态。** `git status --porcelain goals/` 为空；本任务未写 goal store；除本任务文件外未新增/修改 `tasks/*.md`（E7）。

## DoD

一条可被人直接采纳或驳回的 AC 提案：含逐字 criterion（§四）、零覆盖计数与负控制（§二）、十臂干跑读数（Evidence E6）；采纳后由人创建并激活 AC-995，再由实现方落地独立 rubric 评估器/产物与可恢复 run 记录（⛔ 本任务不实现）。若人驳回，须同时给出「退出条件⑤改措辞」或「该条款由哪条 AC 承接」的裁定，否则本目标会继续停在 `insufficient`。

## Evidence

**E1 — 触发读数**：见 §Proposal 开头两块逐字引用。follow-up ledger 的 `filedAt` 由本次 spawn 写入；该实例 key `5669bffe…` 此前无任何任务承接。

**E2 — 负控制（同一谓词在别的 goal 上命中）**

```
$ node -e '<遍历 .quay/goal-round.jsonl，统计 name==="goal-sufficiency" 的 fact 的 value.sufficiency.{goal,verdict}>'
all goal-sufficiency verdicts: {"GOAL-918": {"covered": 203}, "GOAL-920": {"insufficient": 35}}
GOAL-920: {"insufficient": 35}
```

**E3 — 在域集合（直接量）**

```
$ grep -l '^goal: GOAL-920' goals/AC-*.md
goals/AC-989-quay-task-extraction-and-full-history-report-production-carr.md   status: achieved
goals/AC-990-goal-920-…-report-refresh-…md                                     status: achieved
goals/AC-991-goal-920-…-refreshintervalminutes-…md                             status: achieved
goals/AC-993-goal-920-…-section-level-语义抽取-…md                              status: active
```

**E4 — 12 谓词计数 + 四列负控制 + 正控制**

```
$ printf '%-14s %6s %6s %6s %6s | %6s %6s %6s %6s\n' pred AC989 AC990 AC991 AC993 ncgoal ncreport ncsvc ncstore; …
pred            AC989  AC990  AC991  AC993 | ncgoal ncreport  ncsvc ncstore
rubric              0      0      0      0      1      0      0      0
recover             0      0      0      0      0      0      0      0
resume              0      0      0      0      0      0      0      0
恢复                0      0      0      0      1      0      0      0
独立                0      0      0      0      2      4      0      0
费用                0      0      0      0      4      1      0      0
cost                0      0      0      0      0      0      0      0
budget              0      0      0      0      0      0      6      3
用户                1      0      0      0      5      0      0      0
user                0      0      0      0      0      0      0      0
throughput          0      0      0      0      0      0      0      0
吞吐                0      0      0      0      1      0      0      0
```

零计数谓词的正控制（谓词本身能取非零）：`recover` in `plugin/scripts/fast-mode-telemetry.ts` = 2；`resume` in `plugin/scripts/driver-anchor.ts` = 1；`throughput` in `plugin/scripts/fast-mode-telemetry.ts` = 32；`rubric` in `goals/GOAL-920-….md` = 1。两处唯一非零命中：

```
goals/AC-989-…md:23  origin: 用户 2026-12-16 批准 GOAL-920：Quay 负责全量 task 语义维护、完整报告生成与 Web UI
goals/AC-993-…md:52  packages/quay/src/report/report-map-reduce.ts:225. All four GOAL-920 ACs still
```

**E5 — 载体/run manifest/rubric 缺席的直接读数**

```
$ node -e 'const c=require("./.quay/report-goal-920.json");console.log(Object.keys(c).join(", "))'
schema, goal, generatedAt, runId, reportId, evaluated, reason, refreshIntervalMinutes, maintenance, report, delivery
$ node -e '…console.log(Object.keys(c.report).join(", "))'
fullHistory, snapshotHash, snapshotRead, frozenAt, citationsValidated, citationsEvaluated, citationsChecked, citationsInvalid, reportSchema, contract
rubric: ABSENT / recovery: ABSENT / recoverable: ABSENT / evaluator: ABSENT
$ node -e '…Object.keys(run)'
schema, runId, snapshotId, provider, namespace, createdAt, updatedAt, phase, execution, cancelRequestedAt, reportId, phases, progress, usage, error, durationMs
$ ls .quay/report-goal-920-rubric.json
ls: cannot access '.quay/report-goal-920-rubric.json': No such file or directory
$ grep -rEc 'recovery|recover|resume' packages/quay/src/report/*.ts
report-run-store.ts:0 report-planner.ts:0 report-snapshot.ts:0 report-map-reduce.ts:0 report-service.ts:0
$ grep -rEc 'rubric' packages/quay/src/report/*.ts
report-map-reduce.ts:0 report-planner.ts:0 report-run-store.ts:0 report-service.ts:0 report-snapshot.ts:0
```

`packages/quay/src/report/report-service.ts:266-269` 的终态早退（逐字见 §二.3）。

**E6 — 拟加 criterion 十臂干跑（AC4；十一份 criterion md5 = `2952d80801a47fcf9f6a9a048927f2bb`）**

```
$ md5sum criterion.sh arm*/criterion.sh | awk '{print $1}' | sort | uniq -c
     11 2952d80801a47fcf9f6a9a048927f2bb

--- A（真实仓根：carrier 在、rubric 缺）
NOT-EVALUATED: .quay/report-goal-920-rubric.json absent — no independent semantic rubric evidence exists for GOAL-920
EXIT=3

--- B（诚实合成 carrier+report+rubric+recovery run+桩见证）
{"reportId":"report:fixture","snapshotHash":"snap:fixture","evaluator":"rubric-eval-fixture","verdict":"pass","dimensions":{"coverage":"pass","citationTraceability":"pass","versionConsistency":"pass","runRecoverability":"pass"},"recoveryRunId":"rep-recovery-1"}
✔ stub witness ℹ pass 1 ℹ fail 0
EXIT=0

--- C（自产 rubric：evaluator.module=packages/quay/src/report/report-service.ts）
UNMET: rubric.evaluator.module packages/quay/src/report/report-service.ts lives inside the report producer (packages/quay/src/report/) — a self-produced rubric is not independent
EXIT=1

--- D（费用维度 rubric.dimensions.cost）
UNMET: rubric.dimensions.cost is not a GOAL-920 quality dimension (exit condition 5 judges quality, not cost/user/single-window throughput)
EXIT=1

--- E（rubric.reportId 未绑定 carrier.reportId）
UNMET: rubric.reportId="report:other" != carrier.reportId="report:fixture" — rubric not bound to this report
EXIT=1

--- F（recovery run 缺 recovery 记录）
UNMET: recovery run rep-recovery-1 has no recovery record — a plain succeeded run does not show a run can be recovered
EXIT=1

--- G（carrier 缺席）
NOT-EVALUATED: .quay/report-goal-920.json absent — GOAL-920 exit condition 5's quality judgment has no production carrier to bind a rubric to
EXIT=3

--- H（rubric 不可解析）
NOT-EVALUATED: rubric unparseable — Expected property name or '}' in JSON at position 1 (line 1 column 2)
EXIT=3

--- I（recovery run phases 无 attempt>=2）
UNMET: recovery run phases carry no attempt >= 2 — the resumed work is not visible in the persisted manifest
EXIT=1

--- J（runRecoverability 维 not-evaluated）
NOT-EVALUATED: independent semantic rubric is not-evaluated — runRecoverability=not-evaluated
EXIT=3
```

B 是正臂（可满足）；C–F/I 是负臂（每条禁令各触一次）；G/H/J 证明 not-evaluated 独立于 pass/fail（硬规则 3b：读不懂不伪装成合格）。

**E7 — 状态未动（AC5）**

```
$ git status --porcelain goals/
(空)
```

## Touches

- tasks/gap-goal920-exit-condition5-rubric-evidence-and-recoverable-run-uncovered.md

⛔ 无测试文件、⛔ 不新增 `plugin/scripts/*`：本任务无代码路径（产物是提案文本与十臂干跑读数），其读数是 criterion 各臂当场干跑，不进套件（同族先例 `gap-goal920-exit-condition2-stale-retention-namespace-mixing-uncovered` / `-exit-condition3-…` / `-exit-condition4-…`，均为 `goal-sufficiency` 提案任务，Touches 同为自我单条）。⛔ 不改 `goals/*.md`：本任务不写 goal store，采纳与否是人。实现落点已在 §五 点名，归后续实现任务。