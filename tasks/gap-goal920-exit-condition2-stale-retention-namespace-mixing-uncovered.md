---
id: gap-goal920-exit-condition2-stale-retention-namespace-mixing-uncovered
title: GOAL-920 充分性 insufficient 跨整轮未变：退出条件②后半要求 task 变化后保留旧报告并标为 stale、且不混用不同
  contract/canonicalization/model namespace 的 extraction，而在域四条
  AC（989/990/991/993）对这半句零读数（AC-991 的 stale 是时间年龄、AC-993 只查 contract 三字段非空、载体不声明
  servedModel 也无 freshness）⇒ 提 option (a)：新加一条 AC（候选 AC-994）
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

**结论｜本任务提的是 option (a)：给 GOAL-920 加**一条**新 AC（候选 AC-994），把「退出条件②」分号之后那半句——「能在 task 变化后保留旧报告并将其标为 stale；不能混用不同 contract/canonicalization/model namespace 的 extraction 生成一份报告」——变成每轮可跑、且每条都能取假的读数：载体须声明完整 extraction namespace（含 `servedModel`）并与被引用的 report / extraction 对象逐字段一致；旧报告在 task 变化后仍保留（intact）并由 CLI `report validate` 读为 `stale`（带具名 diff）。⛔ 不改退出条件文本（这句话没有要求超出本目标的东西）。⛔ 本任务不写 goal store、⛔ 不翻任何 GOAL/AC 状态。**

**触发读数（本任务生成轮当场取，逐字）**

```
.quay/goal-sufficiency-followup.json  entries["GOAL-920"] =
  { key: "8431a007f5c5b0e78ba42e2da434114e68a4a0c7a5e27cec968a442b3f577a8b",
    since: "2026-12-17T00:32:37.566Z",
    filedAt: "2026-12-17T00:53:58.902Z" }   ← filedAt 由本次 spawn 写入

.quay/goal-round.jsonl 最后一轮 (round 3, ts=2026-12-17T00:54:24.469Z) 的 fact 逐字：
  {"name":"goal-sufficiency","value":{"sufficiency":{"goal":"GOAL-920","verdict":"insufficient"}},
   "state":"verified","reason":"sufficiency=insufficient（在域 AC 3 条）"}
```

负控制（同一抽取谓词，证明它不是恒读 insufficient）：全量 `goal-sufficiency` fact 按 verdict 分组 = `covered` **200** 条（全部 GOAL-918）/ `insufficient` **32** 条（全部 GOAL-920）。

**在域 AC 集合（直接量，不是轮首快照）**

```
$ grep -l '^goal: GOAL-920' goals/AC-*.md  →  status 逐条
AC-989  status: achieved
AC-990  status: achieved
AC-991  status: achieved
AC-993  status: active     ← activatedAt 2026-12-17T00:53:38.599Z（本轮 spawn 前约 20s）
```

round 3 的 reason 仍写「在域 AC 3 条」，那是轮首快照（criteria 相位 827,770ms ⇒ 轮首早于 AC-993 激活）。**今天的直接量是 4 条 {AC-989, AC-990, AC-991, AC-993}**；本提案按这 4 条判差距（⛔ 不按「3 条」立论）。AC-993 收的是退出条件②的**前半**（可复用 extraction 真实发生：`hit>0`、分节口径闭合、命中绑定 snapshotHash 与其 `report.contract` 三字段非空）；**后半句仍未覆盖**（见 §二）。

### 一、当前未被覆盖的那句话（逐字）

`goals/GOAL-920-quay-task-semantic-extraction-and-full-history-reporting.md:29`，`## 退出条件` 第 2 条逐字：

> 2. report generation 对当前全量 snapshot 只重算 semantic miss，能在 task 变化后保留旧报告并将其标为 stale；不能混用不同 contract/canonicalization/model namespace 的 extraction 生成一份报告。

**未被覆盖 = 分号之后那半句（整句）**：①「能在 task 变化后保留旧报告并将其标为 stale」；②「不能混用不同 contract/canonicalization/model namespace 的 extraction 生成一份报告」。四条在域 AC 没有任何一条的 criterion 读这两个性质。

**为什么不是 option (b)（不改退出条件）**：这半句是 `## 命题`「按冻结的全量 task 快照增量补齐并生成完整报告」与 `## 范围` S3「报告不可变、引用可校验、版本不混用」的验收面本身。删掉它，「旧报告保留并标 stale」与「版本不混用」就退化成注释，报告是否可信无判据。

### 二、为什么现有 AC 集合不覆盖它

逐谓词计数（`grep -Eic`，四条在域 AC 全文；后两列是负控制——同一谓词打在已知含该词/机制的载重文件上）：

```
pred              AC989  AC990  AC991  AC993 |   NC-svc   NC-inc
stale                 0      0      1      0 |        6        6
陈旧                0      0      0      0 |    (见下注)
保留                0      0      0      0 |    (见下注)
retain                0      0      0      0 |        0        1
namespace             0      0      0      2 |       53       14
servedModel           0      0      0      0 |       10       11
混用                0      0      0      0 |    (见下注)
mix                   0      0      0      0 |        3        4
freshness             0      0      2      0 |       15        3
```

`NC-svc = packages/quay/src/report/report-service.ts`，`NC-inc = plugin/test/quay-report-incremental.test.mjs`。中文谓词 `陈旧`/`保留`/`混用` 在英文文件上的零计数是**样本无中文**，不是机器空闲：中文负控制 `tasks/gap-quay-full-history-report-generation.md` 上 `保留`=2、`混用`=2（`陈旧` 在该样本也为 0——该词在仓内中文文档未使用，故不作判据）。

**这不是「关键词没出现」级别的问题，是四条 AC 的判据里根本没有这两个形状。** 零/非零命中的逐字内容：

1. **AC-991 唯一的 `stale` 命中是时间年龄，不是 task 变化后的 stale**（`goals/AC-991-*.md:23` 逐字）：

```
expect: "A one-shot or stale report carrier can no longer stand as GOAL-920's
```

AC-991 的 criterion 只读 `generatedAt` 与 `refreshIntervalMinutes`（`ageMin <= iv*2`），判的是「载体写入是否够新」，它**不读** `run.json` 的 snapshot 与当前 task store 的 diff——task 刚变、载体 1 分钟前写的，AC-991 仍绿。退出条件②要的是**另一件事**：报告冻结后 task 变了，旧报告保留且被标为 `stale`。

2. **AC-993 的 `namespace` 命中是「三字段非空」的声明检查，不含 model namespace、不读 extraction 对象**（`goals/AC-993-*.md:23-24` 逐字）：

```
  ct[k]!=='string'||ct[k].trim()==='')ne.push('report.contract.'+k+' missing =>
  a hit cannot be attributed to one extraction namespace');if(typeof
```

AC-993 的 `k` 列表是 `['canonicalizationVersion','extractionContract','promptSchema']`——**`servedModel` 零次出现**（上表 `servedModel` 在 AC-993 为 0）。它只要求这三个字段是**非空字符串**；不检查被引用的 extraction 对象（`.quay/semantic-cache/objects/*.json`）或 report 文档的 `namespace` 是否真的一致，也不检查同一份报告是否混了另一 namespace 的对象。

3. **生产载体根本不能表达这两个读数。**（本仓实测）

```
$ node -e 'const c=require("./.quay/report-goal-920.json");console.log(Object.keys(c.report).join(","))'
fullHistory,snapshotHash,snapshotRead,frozenAt,citationsValidated,citationsEvaluated,citationsChecked,citationsInvalid,reportSchema,contract
$ node -e 'console.log(JSON.stringify(c.report.contract))'
{"canonicalizationVersion":"quay-section-canonicalization/v1","extractionContract":"quay-section-extraction/v1","promptSchema":"quay-section-extract-prompt/v1"}
$ node -e '……检查 carrier 顶层与 report 块是否含 namespace/servedModel/freshness/stale'
namespace: ABSENT   servedModel: ABSENT   freshness: ABSENT   stale: ABSENT
```

而它自称指向的那份 report 文档**有** `namespace.servedModel`：

```
$ node -e '…… .quay/reports/runs/rep-20261216T192944Z-40b112/report.json'
{"servedModel":"unassigned","promptSchema":"quay-section-extract-prompt/v1","extractionContract":"quay-section-extraction/v1","canonicalizationVersion":"quay-section-canonicalization/v1"}
```

⇒ 载体 `report.contract` 丢掉了 model 轴（`servedModel`）：一份用 model-A 与一份用 model-B 产出的报告在 AC 载体上**不可区分**。这正是退出条件②点名禁止的「混用不同 … model namespace」。

4. **机制今天已经会读 stale，但没有任何 goal 级判据读它**（本仓实测，live 生产载体）：

```
$ node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts report validate --json
{"state":"ok","intact":true,"runId":"rep-20261216T192944Z-40b112",
 "freshness":{"state":"stale","diff":{"changed":[{"taskId":"gap-meta-report-refresh-routine",…}],
 "addedTaskIds":[8 个 id],"removedTaskIds":[]}}}
EXIT=0
```

即：旧报告此刻正保留着（`intact:true`，内容仍与 `reportId` 同址）并被 `validate` 读为 `stale`（changed 1 / added 8 / removed 0）。但四条在域 AC 读的是载体自报的布尔（AC-989）、例程装配（AC-990）、写入年龄（AC-991）、hit 口径与 contract 三字段（AC-993）——**没有一条把 `stale` 这个读数或 namespace 混用禁令变成判据**。

### 三、为什么加这一条 AC 能收口

- **把「保留 + stale」变成可取假的读数**：载体 `runId` 指向的 report 必须在 `report validate --json` 里读为 `state:"ok" ∧ present:true ∧ intact:true`（旧报告保留、未被改写、内容仍哈希到 `reportId`），且 `freshness.state ∈ {current,stale,unknown}` 显式在场，并与 diff 自洽：`stale ⇒ diff 具名 ≥1 个 changed/added/removed task`；`current ⇒ diff 为空`。⛔ 缺 `freshness` 或空值不得读成 `current`（硬规则 3b）。
- **把「不混用 namespace」变成可取假的逐字段交叉读**：载体必须声明 `report.namespace` 四字段（**含 `servedModel`**），并与 report 文档的 `namespace`、`report.contract` 三字段、以及**每个被 report item 引用的 extraction 对象**（`.quay/semantic-cache/objects/<sha256>.json`）四字段逐一相等；任一不一致即 `UNMET`（exit 1）。今日载体缺 `report.namespace` ⇒ 具名 `NOT-EVALUATED`（exit 3），⛔ 不是 pass。
- **与 AC-989/991/993 分工而不重复**（硬规则 4 推论三的两个半边）：AC-989 = 载体存在性与 maintenance/report/delivery 布尔；AC-991 = 载体**写入年龄**（时间）；AC-993 = 可复用 extraction 真实发生（hit>0、口径闭合、contract 三字段非空）；本 AC = **冻结后的行为**（task 变化 ⇒ 旧报告保留且读为 stale）与**跨对象 namespace 一致性（含 model 轴）**。⊢ 反例判据：把本 AC 要的 `report.namespace` / freshness 交叉读关掉，AC-989/991/993 仍能按原判据通过（它们不读这两个性质）；反之删掉 `.quay/report-goal-920.json` 本 AC 读 not-evaluated。
- **零语义判定、每轮可跑**：一次 node 载体交叉读 + 一次 CLI validate（实测 ~12s）+ 一次 `node --test`，无模型、无网络、无人工。实测 8 臂（A/B/C1–C6/C7）各取到预期 exit code（见 Evidence E5）。

### 四、拟加的 AC（逐字，供人审；id 由人指定，候选 AC-994）

```yaml
id: AC-994                     # 候选；由人指定（AC-989/990/991/993 已用；AC-992 属 GOAL-918）
title: GOAL-920 冻结后的旧报告必须保留并读为 stale，且一份报告只使用单一完整 extraction 命名空间（含 servedModel）
kind: criterion
goal: GOAL-920
status: active                 # 由人激活
criterion: |
  set -u
  C=.quay/report-goal-920.json
  if [ ! -f "$C" ]; then
    echo "NOT-EVALUATED: $C absent — GOAL-920 exit condition 2's stale-retention/namespace reading has no production carrier" >&2
    exit 3
  fi
  node -e '
  const fs=require("fs"),path=require("path");
  const NKEYS=["servedModel","promptSchema","extractionContract","canonicalizationVersion"];
  let d;
  try{ d=JSON.parse(fs.readFileSync(process.argv[1],"utf8")) }catch(e){ console.error("NOT-EVALUATED: carrier unparseable — "+e.message); process.exit(3) }
  if(!d||typeof d!=="object"||Array.isArray(d)){ console.error("NOT-EVALUATED: carrier is not a JSON object"); process.exit(3) }
  const bad=[],ne=[];
  const ns=(d.report||{}).namespace;
  if(!ns||typeof ns!=="object"||Array.isArray(ns)) ne.push("carrier report.namespace absent — without servedModel+promptSchema+extractionContract+canonicalizationVersion the carrier cannot bind the report to ONE extraction namespace");
  else for(const k of NKEYS) if(typeof ns[k]!=="string"||ns[k].trim()==="") ne.push("carrier report.namespace."+k+" missing/empty");
  if(ne.length){ console.error("NOT-EVALUATED: "+ne.join(" | ")); process.exit(3) }
  const rp=path.join(".quay","reports","runs",String(d.runId||""),"report.json");
  let r;
  try{ r=JSON.parse(fs.readFileSync(rp,"utf8")) }catch(e){ console.error("NOT-EVALUATED: referenced report "+rp+" unreadable — "+e.message); process.exit(3) }
  const rns=r.namespace||{}, rct=r.contract||{};
  for(const k of NKEYS) if(String(rns[k])!==String(ns[k])) bad.push("carrier report.namespace."+k+"="+JSON.stringify(ns[k])+" disagrees with report namespace."+k+"="+JSON.stringify(rns[k]));
  for(const k of ["promptSchema","extractionContract","canonicalizationVersion"]) if(String(rct[k])!==String(ns[k])) bad.push("report.contract."+k+"="+JSON.stringify(rct[k])+" disagrees with report namespace."+k+"="+JSON.stringify(ns[k]));
  let hitItems=0, refObjects=0;
  for(const item of (r.items||[])){
    const st=item&&item.state;
    const oid=item&&item.citation&&item.citation.objectId;
    if(st==="hit"&&(typeof oid!=="string"||oid==="")){ bad.push("hit item "+JSON.stringify(item.itemId)+" cites no extraction object — a cache hit must resolve to a namespaced object"); continue }
    if(typeof oid!=="string"||oid==="") continue;
    if(st==="hit") hitItems++;
    const m=/^sha256:([a-f0-9]{64})$/.exec(oid);
    if(!m){ bad.push("item "+JSON.stringify(item.itemId)+" cites malformed objectId "+JSON.stringify(oid)); continue }
    refObjects++;
    const op=path.join(".quay","semantic-cache","objects",m[1]+".json");
    let obj;
    try{ obj=JSON.parse(fs.readFileSync(op,"utf8")) }catch(e){ bad.push("cited extraction object "+oid+" is unreadable ("+op+")"); continue }
    for(const k of NKEYS) if(String(obj[k])!==String(ns[k])) bad.push("cited extraction object "+oid+" has "+k+"="+JSON.stringify(obj[k])+" != report namespace."+k+"="+JSON.stringify(ns[k])+" — namespaces were mixed into one report");
  }
  if(bad.length){ console.error("UNMET: "+bad.join(" | ")); process.exit(1) }
  console.log(JSON.stringify({namespace:ns,hitItems,refObjects}));
  ' "$C"
  rc=$?
  if [ "$rc" -ne 0 ]; then exit "$rc"; fi
  W=plugin/test/goal920-report-stale-namespace.test.mjs
  if [ ! -f "$W" ]; then
    echo "NOT-EVALUATED: $W absent — stale retention and namespace non-mixing have no witness test" >&2
    exit 3
  fi
  V="$(node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts report validate --json 2>/dev/null)"
  vrc=$?
  if [ "$vrc" -ne 0 ]; then
    echo "NOT-EVALUATED: report validate --json exited $vrc — the CLI surface cannot read freshness/retention" >&2
    exit 3
  fi
  printf '%s' "$V" | node -e '
  let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
    const fs=require("fs");
    let d; try{ d=JSON.parse(s) }catch(e){ console.error("NOT-EVALUATED: report validate --json unparseable — "+e.message); process.exit(3) }
    let c; try{ c=JSON.parse(fs.readFileSync(".quay/report-goal-920.json","utf8")) }catch(e){ console.error("NOT-EVALUATED: carrier unreadable — "+e.message); process.exit(3) }
    const bad=[];
    if(d.state!=="ok"||d.present!==true) bad.push("validate state="+JSON.stringify(d.state)+" present="+JSON.stringify(d.present)+" — the old report was not retained as a readable product");
    if(d.intact!==true) bad.push("validate intact="+JSON.stringify(d.intact)+" — the retained report no longer hashes to its reportId");
    if(d.runId!==c.runId) bad.push("validate runId="+JSON.stringify(d.runId)+" disagrees with carrier.runId="+JSON.stringify(c.runId));
    const f=d.freshness||{};
    if(!["current","stale","unknown"].includes(f.state)) bad.push("freshness.state="+JSON.stringify(f.state)+" is not an explicit state — a missing freshness must not read as success");
    const x=f.diff||{};
    const n=((x.changed||[]).length)+((x.addedTaskIds||[]).length)+((x.removedTaskIds||[]).length);
    if(f.state==="stale"&&!(n>0)) bad.push("freshness.state=stale but diff names zero changed/added/removed tasks");
    if(f.state==="current"&&n>0) bad.push("freshness.state=current but diff names "+n+" task(s)");
    if(f.state==="unknown"){ if(bad.length){ console.error("UNMET: "+bad.join(" | ")); process.exit(1) } console.error("NOT-EVALUATED: freshness unknown — "+String(d.reason||"live store was not read")); process.exit(3) }
    if(bad.length){ console.error("UNMET: "+bad.join(" | ")); process.exit(1) }
    console.log(JSON.stringify({freshness:f.state,diffTasks:n,runId:d.runId,intact:d.intact}));
  });'
  prc=$?
  if [ "$prc" -ne 0 ]; then exit "$prc"; fi
  node --test "$W" || exit 1
  exit 0
expect: |
  退出 0 意味着 GOAL-920 退出条件②后半句在**生产载体**上被读出，且每条都能取假：
    1. 保留 + stale：`.quay/report-goal-920.json` 指向的 run 仍可读、`present===true`、`intact===true`（旧报告
       未被改写，内容仍哈希到其 reportId），且共享读数面 `quay report validate --json` 的
       `freshness.state ∈ {current,stale,unknown}` 显式在场并与其 diff 自洽——
       `stale ⇔ diff 具名 ≥1 个 changed/added/removed task`；缺 `freshness` 或空值不得伪装为 `current`；
       `unknown` 读 not-evaluated（exit 3）。
    2. 不混用 namespace：载体 `report.namespace` 声明四字段
       `{servedModel,promptSchema,extractionContract,canonicalizationVersion}`（⛔ 缺 servedModel 即
       not-evaluated），并与 report 文档 `namespace`、`report.contract` 三字段、以及每个被 report item
       引用的 extraction 对象（`.quay/semantic-cache/objects/<sha256>.json`）四字段逐一相等；
       任一字段不一致 ⇒ UNMET（exit 1），且每个 `state:"hit"` item 必须引用一个可读的 extraction 对象。
    3. 见证测试 `plugin/test/goal920-report-stale-namespace.test.mjs` 通过，并证明机制可翻转：
       (a) 新鲜度臂——隔离 workspace 里报告生成后 `current`；改一个 task 后旧 report 文件字节与
           reportId 不变（保留、不重写）且 `latest`/`validate` 读为 `stale` 并在 diff 里点名该 task；
           再对同一 store 生成新报告后回 `current`（两向对照，钉死「恒 stale」与「恒 current」）；
       (b) 命名空间臂——extraction cache 含两个 namespace（至少一次 servedModel 不同、一次
           promptSchema/canonicalizationVersion 不同）时，未指定即 `ambiguous` 拒绝，指定后只有所选
           namespace 的对象命中（另一 namespace 0 命中），且注入一个引用异 namespace 对象的 item
           会被校验拒绝；
       (c) 变异臂——把 stale 谎报为 current 或放行异 namespace 命中时测试必须判红（证明它自己也能取假）。
    载体不存在/不可解析/缺 namespace 或 freshness 读数为 unknown ⇒ exit 3（not-evaluated，⛔ 不是 pass，
    也不是 fail）。本 AC 只收退出条件②分号之后那半句，不改退出条件文本，也不退休 AC-989/990/991/993。
```

### 五、边界（诚实）

- 本 AC 只收退出条件②的**后半句**。**仍然没有 goal 级判据的**：⑤的「独立语义 rubric 证据」与「可恢复运行」；③的后半（失败/取消/未评估 usage/deferred）已由同族 needs-human 任务 `gap-goal920-exit-condition3-four-states-have-no-goal-level-reading` 提案（候选 AC-992），④已由 `gap-goal920-exit-condition4-replay-mechanical-checks-uncovered` 提案（其候选 id AC-990 已被后建 AC-990 占用，人审时需重指定 id）。本任务按「只提一条」的纪律不越界。
- ⛔ 本任务不实现 `report.namespace` 投影与见证测试。实现落点（供后续实现任务参考）：`packages/quay/src/report/report-service.ts` 的 `buildGoalCarrier`（carrier 唯一写入者 `writeGoalCarrier`）新增 `report.namespace`（含 `servedModel`）；新增 `plugin/test/goal920-report-stale-namespace.test.mjs`；既有 `plugin/test/goal920-report-carrier.test.mjs` 可能需同步字段断言。
- 字段形状 `report.namespace` 是提案，不是圣旨；实现方若改形状，本 AC 的 criterion 同步改，`expect` 的两条语义（保留+stale 自洽；四字段含 servedModel 且不混用）必须保持不变。
- 本 AC 覆盖的是**跨对象/跨载体一致性**（carrier ↔ report ↔ extraction 对象）与**冻结后 stale 读数**；它不证明语义质量（那属于退出条件⑤）。

## Needs-Human

阻碍原因：GOAL-920 充分性 `insufficient` 跨整轮未变（在域 AC 4 条，退出条件②后半句零覆盖）。

要人裁定的三件事：① 采纳 / 驳回候选 AC-994（`id`、`criterion`、`expect` 三处可改）；② 若驳回，须同时给出「退出条件②后半句改措辞」或「该条款由哪条 AC 承接」的裁定——否则本目标会继续停在 `insufficient`；③ 采纳后由人（或 `quay goal` CLI）创建并激活该 AC：本任务 ⛔ 不写 goal store、⛔ 不翻任何状态。

## AC

- [x] AC1｜**触发读数在场且带负控制。** 贴 `.quay/goal-sufficiency-followup.json` 的 `entries["GOAL-920"]`（key / since / filedAt）与 `.quay/goal-round.jsonl` 最后一轮 `goal-sufficiency` fact 的逐字内容（含 `reason=sufficiency=insufficient（在域 AC 3 条）`），并贴「同一谓词在 GOAL-918 上 200 条 covered / GOAL-920 32 条 insufficient」作为负控制（§Proposal 开头，E1/E2）。
- [x] AC2｜**未覆盖的那句话逐字在场；零覆盖有计数、有命中样本、负控制逐列非零。** §一 逐字引用 `goals/GOAL-920-…md:29` 的退出条件第 2 条；§二 贴九谓词 × 四条在域 AC 的计数表 + 两列负控制；逐字引用 AC-991 的 `stale` 命中（`:23`，时间年龄）与 AC-993 的 `namespace` 命中（`:23-24`，三字段非空、无 servedModel），并写出 `report.namespace`/`servedModel` 在 carrier 上 ABSENT（E3/E4）。
- [x] AC3｜**「机制已读 stale、载体不能表达 namespace」同时成立。** 贴 live `quay report validate --json` 的 `state/intact/freshness` 读数（stale、changed 1、added 8、removed 0），以及 carrier `report` 键清单与 `report.json` 的 `namespace`（含 `servedModel:"unassigned"`）对照（E5/E6）。
- [x] AC4｜**拟加 criterion 八臂当场干跑，各臂 criterion 逐字同一份。** A（今天真仓根）exit 3；B（诚实合成载体+桩 CLI+桩见证）exit 0；C1（载体缺 servedModel）exit 3；C2（report namespace 异 model）exit 1；C3（被引 extraction 对象异 model）exit 1；C4（freshness 谎报 current 而 diff 非空）exit 1；C5（stale 但 diff 为空）exit 1；C6（见证测试红）exit 1；C7（freshness unknown）exit 3（E7）。
- [x] AC5｜**不改任何状态。** `git status --porcelain goals/` 为空；本任务未写 goal store；除本任务文件外未新增/修改 `tasks/*.md`（E8）。

## DoD

一条可被人直接采纳或驳回的 AC 提案：含逐字 criterion（§四）、零覆盖计数与负控制（§二）、live 生产读数与八臂干跑读数（Evidence）；采纳后由人创建并激活 AC-994，再由实现方把 `report.namespace`（含 `servedModel`）投影加进 `report-service.ts:buildGoalCarrier` 并落地 `plugin/test/goal920-report-stale-namespace.test.mjs`（⛔ 本任务不实现）。若人驳回，须同时给出「退出条件②后半句改措辞」或「该条款由哪条 AC 承接」的裁定，否则本目标会继续停在 `insufficient`。

## Evidence

**E1 — 触发读数（AC1）**：见 §Proposal 开头两块逐字引用；ledger `filedAt = 2026-12-17T00:53:58.902Z` 由本次 spawn 写入。

**E2 — 负控制（AC1）**

```
$ node -e '<遍历 .quay/goal-round.jsonl 统计 name==="goal-sufficiency" 的 fact>'
verdicts {"covered":200,"insufficient":32}
goals {"GOAL-918:covered":200,"GOAL-920:insufficient":32}
last920 {"round":3,"ts":"2026-12-17T00:54:24.469Z","reason":"sufficiency=insufficient（在域 AC 3 条）"}
```

**E3 — 今天的在域集合（AC2 的前提，直接量）**

```
AC-989  status: achieved
AC-990  status: achieved
AC-991  status: achieved
AC-993  status: active   (activatedAt 2026-12-17T00:53:38.599Z)
```

**E4 — 谓词计数 + 命中样本（AC2）**

```
pred              AC989  AC990  AC991  AC993 |   NC-svc   NC-inc
stale                 0      0      1      0 |        6        6
retain                0      0      0      0 |        0        1
namespace             0      0      0      2 |       53       14
servedModel           0      0      0      0 |       10       11
mix                   0      0      0      0 |        3        4
freshness             0      0      2      0 |       15        3
```
命中逐字：
```
goals/AC-991-…md:23  expect: "A one-shot or stale report carrier can no longer stand as GOAL-920's
goals/AC-993-…md:23-24  ct[k]!=='string'||ct[k].trim()==='')ne.push('report.contract.'+k+' missing =>
                        a hit cannot be attributed to one extraction namespace');if(typeof
goals/AC-993-…md:12     m=d.maintenance,c=d.report||{},ct=c.contract||{};if(!m||typeof
```
中文谓词零计数的负控制：`tasks/gap-quay-full-history-report-generation.md` 上 `保留`=2、`混用`=2。

**E5 — live 生产读数（AC3）**

```
$ node -e 'const c=require("./.quay/report-goal-920.json");console.log(Object.keys(c.report).join(","));
            console.log(JSON.stringify(c.report.contract))'
fullHistory,snapshotHash,snapshotRead,frozenAt,citationsValidated,citationsEvaluated,citationsChecked,citationsInvalid,reportSchema,contract
{"canonicalizationVersion":"quay-section-canonicalization/v1","extractionContract":"quay-section-extraction/v1","promptSchema":"quay-section-extract-prompt/v1"}
$ node -e '……检查 carrier 顶层与 report 块'
namespace: ABSENT   servedModel: ABSENT   freshness: ABSENT   stale: ABSENT
$ node -e '……report.json'
{"servedModel":"unassigned","promptSchema":"quay-section-extract-prompt/v1","extractionContract":"quay-section-extraction/v1","canonicalizationVersion":"quay-section-canonicalization/v1"}
```

**E6 — live `report validate --json`（AC3）**

```
$ time node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts report validate --json
real 0m11.8s
{"command":"report validate","runId":"rep-20261216T192944Z-40b112","state":"ok","evaluated":true,
 "present":true,"intact":true,
 "freshness":{"state":"stale","diff":{"changed":[{"taskId":"gap-meta-report-refresh-routine",…}],
 "addedTaskIds":[8 个],"removedTaskIds":[]}}}
EXIT=0
```

**E7 — 拟加 criterion 八臂干跑（AC4；canonical criterion md5 = `35c0f2dade7ed5124c448ab4f9d03e30`）**

```
A  今天真仓根                       NOT-EVALUATED: carrier report.namespace absent — …
                                    EXIT=3
B  诚实合成（模型/报告/对象四字段一致 + 桩 CLI stale+diff + 桩见证）
                                    {"namespace":{…"servedModel":"model-a"…},"hitItems":1,"refObjects":1}
                                    {"freshness":"stale","diffTasks":1,"runId":"rep-armB","intact":true}
                                    stub witness pass 1 fail 0     EXIT=0
C1 载体 namespace 缺 servedModel    NOT-EVALUATED: carrier report.namespace.servedModel missing/empty   EXIT=3
C2 report namespace 异 model        UNMET: carrier report.namespace.servedModel="model-a" disagrees with report namespace.servedModel="model-b"   EXIT=1
C3 被引对象异 model                 UNMET: cited extraction object sha256:aaa… has servedModel="model-b" != report namespace.servedModel="model-a" — namespaces were mixed into one report   EXIT=1
C4 freshness=current 但 diff 1 项   UNMET: freshness.state=current but diff names 1 task(s)   EXIT=1
C5 freshness=stale 但 diff 空       UNMET: freshness.state=stale but diff names zero changed/added/removed tasks   EXIT=1
C6 见证测试红                       node --test fail 1                                EXIT=1
C7 freshness=unknown                NOT-EVALUATED: freshness unknown — live store not read   EXIT=3
```

B 是正臂（可满足），C1–C7 是负/变异臂（每条禁令各触一次），A/C1/C7 证明 not-evaluated 独立于 pass/fail（硬规则 3b：读不懂不伪装成合格）。

**E8 — 状态未动（AC5）**：本轮只通过 `task_write` 写本任务文件，未触碰 `goals/*.md`。

## Touches

- tasks/gap-goal920-exit-condition2-stale-retention-namespace-mixing-uncovered.md

⛔ 无测试文件、⛔ 不新增 `plugin/scripts/*`：本任务无代码路径（产物是提案文本与八臂干跑读数），其读数是 criterion 各臂当场干跑，不进套件（同族先例 `gap-goal920-exit-condition3-four-states-have-no-goal-level-reading`、`gap-goal920-exit-condition4-replay-mechanical-checks-uncovered`，同为 `goal-sufficiency` 提案任务，其 Touches 同为自我单条）。⛔ 不改 `goals/*.md`：本任务不写 goal store，采纳与否是人。实现落点已在 §五 点名，归后续实现任务。

<!-- dedup-ref --> 关联但不重复：`gap-goal920-exit-condition3-four-states-have-no-goal-level-reading`（needs-human，退出条件③后半，候选 AC-992）与 `gap-goal920-exit-condition4-replay-mechanical-checks-uncovered`（needs-human，退出条件④，候选 id AC-990 已被占用），两者都明确把退出条件②后半列为未覆盖；本提案只收退出条件②后半句，机制与判据对象不同，不构成重复立案。
