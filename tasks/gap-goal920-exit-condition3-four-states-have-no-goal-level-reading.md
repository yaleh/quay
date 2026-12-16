---
id: gap-goal920-exit-condition3-four-states-have-no-goal-level-reading
title: GOAL-920 充分性 insufficient 连续 24 条轮记录未变：退出条件③要求失败/取消/未评估 usage/deferred
  dirty sections 各有独立可读状态且不得用空值伪装成功，而在域三条 AC（989/990/991）对这四项零读数——AC-989 在「其所指
  run 已 failed」的 fixture 上仍 exit 0 ⇒ 提 option (a)：新加一条 AC（候选 AC-992）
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

**结论｜本任务提的是 option (a)：给 GOAL-920 加**一条**新 AC（候选 AC-992），把「退出条件③」分号之后那半句——失败 / 取消 / 未评估 usage / deferred dirty sections 四个状态各有独立可读读数、不得用空值伪装成功——变成每轮可跑、且每条都能取假的读数。⛔ 不改退出条件文本（这句话没有要求超出本目标的东西）。⛔ 本任务不写 goal store、⛔ 不翻任何 GOAL/AC 状态。**

**触发读数（本任务生成轮当场取，逐字）**

```
.quay/goal-sufficiency-followup.json  entries["GOAL-920"] =
  { key: "8431a007f5c5b0e78ba42e2da434114e68a4a0c7a5e27cec968a442b3f577a8b",
    since: "2026-12-16T21:13:14.544Z",
    filedAt: "2026-12-16T21:33:09.011Z" }   ← filedAt 由本次 spawn 写入（此前无任务承接本实例）

.quay/goal-round.jsonl  最后一轮 (round 2, ts=2026-12-16T21:33:35.733Z) 的 fact 逐字：
  {"name":"goal-sufficiency","value":{"sufficiency":{"goal":"GOAL-920","verdict":"insufficient"}},
   "state":"verified","reason":"sufficiency=insufficient（在域 AC 3 条）"}
```

负控制（同一抽取谓词，证明它不是恒读 insufficient）：全量 `goal-sufficiency` fact 按 verdict 分组 = `covered` **192** 条（全部 GOAL-918）/ `insufficient` **24** 条（全部 GOAL-920）。

**在域 AC 集合（直接量，不是轮首快照）**

```
$ grep -l '^goal: GOAL-920' goals/AC-*.md
goals/AC-989-quay-task-extraction-and-full-history-report-production-carr.md   status: achieved
goals/AC-990-goal-920-…-report-refresh-…md                                     status: active
goals/AC-991-goal-920-…-refreshintervalminutes-…md                             status: achieved
```
⇒ 在域 = {AC-989, AC-990, AC-991}，3 条，与上一轮 fact 的「在域 AC 3 条」一致。

### 一、当前未被覆盖的那句话（逐字）

`goals/GOAL-920-quay-task-semantic-extraction-and-full-history-reporting.md:30`，`## 退出条件` 第 3 条逐字：

> 3. Quay CLI、MCP 和 Web UI 读取同一 run/report 载体；失败、取消、未评估 usage 和 deferred dirty sections 都有独立可读状态，不能用空值伪装成功。

**未被覆盖 = 分号之后那半句（整句）**：`失败`、`取消`、`未评估 usage`、`deferred dirty sections` 四个具名状态，没有任何一条在域 AC 的 title/expect 是它们的读数对象；「不能用空值伪装成功」这条禁令也没有任何判据在执行。分号之前那半（三面读同一载体）由 AC-989 的 `delivery.{cli,mcp,webUi}` 承接，本提案不重复收——但见 §二，那三个布尔本身也只把**一个**量印了三遍。

为什么不是 option (b)：这半句是 `## 命题`「提供持久状态、报告产物、引用校验」与 `## 范围` S3「report plan/run/status/cancel/show/latest/validate 的 CLI/MCP 面交付」、S4「展示运行进度」的验收面本身。删掉它，目标就退化成「生成了一个 JSON」：一次失败的 run、一次取消、一个未评估的 usage 读数、15 个 deferred section 全都无处可读。

### 二、为什么现有 AC 集合不覆盖它（零计数 + 负控制 + 为什么布尔/静态表不是读数）

逐谓词计数（`grep -Eic`，三条在域 AC 全文；后两列是负控制——同一谓词打在已知含这些词的载重文件上）：

```
predicate             AC-989 AC-990 AC-991 | nc: report-run-store.ts  nc: gap-quay-full-history-report-generation.md
取消                        0      0      0 |            0                   3
cancel                      0      0      0 |           34                   5
usage                       0      0      0 |            7                   2
unavailable                 1      0      0 |            5                   4
deferred                    0      0      0 |            1                   1
failed|失败                 2      0      0 |            3                   2
not-evaluated               1      0      1 |            0                   1
```

负控制逐条非零（`取消` 在 `report-run-store.ts` 为 0 是**样本本身没有中文**，中文负控制取 `gap-quay-full-history-report-generation.md` = 3）；AC-989 那唯一的 `unavailable` 命中是**错误字符串**，不是 usage 读数：

```
goals/AC-989-…md:10  carrier unavailable: '+e.message);process.exit(3)}const
```

**这不是「关键词没出现」级别的问题，是三条 AC 的判据里根本没有这四个状态的形状。** AC-989 的两条 `failed|失败` 命中逐字如下：

```
:20  …dirty section 增量维护与覆盖/失败读数，其 report 必须证明冻结全历史 snapshot、citation…
:22  not-evaluated/失败，不能把空值当成功。
```

`:22` 的禁令**有作用域**——`缺文件或任一字段缺失必须分别读为 not-evaluated/失败`。它管的是**载体自身的完整性**（文件不存在 / 字段缺失 ⇒ exit 3），不管这四个**运行时状态**；criterion 里对应的唯一实现是 `.quay/report-goal-920.json` 读不动时 `exit 3`。

**决定性的读数：AC-989 可以在一个「它所指的 run 已经 failed、且取消已被请求」的 fixture 上 exit 0。**

```
$ (armD) 真实 carrier 原样 + .quay/reports/runs/rep-20261216T192944Z-40b112/run.json 把 phase 改成 failed
         error="map phase blew up"  cancelRequestedAt="2026-12-16T19:30:10.000Z"
$ sh ac989.sh ; echo EXIT=$?
EXIT=0
$ node -e 'console.log(carrier.evaluated, carrier.reason)'
true null
```

⇒ 退出条件③的「不能用空值伪装成功」在**失败**这一态上是**零执行**的：AC-989 的 criterion 压根不读 `run.json`。`deferred` 同理——今天 carrier 里 `maintenance.deferred = 15`、`maintenance.deferredSections = undefined`，15 个 deferred dirty section 只有计数、没有身份，而 AC-989 exit 0。

再看「三面读同一载体」那半：carrier 的三面读数在 `packages/quay/src/report/report-service.ts:721-728` 是

```
721  const declared = (surface) => { … return Boolean(entry) && … entry.readers.includes("showReport") }
726    cli:   declared("cli")   && reportReadable && latestPointer,
727    mcp:   declared("mcp")   && reportReadable && latestPointer,
728    webUi: declared("webUi") && reportReadable && latestPointer,
```

`reportReadable` 与 `latestPointer` **与 surface 无关**，`declared()` 只查一张静态表的字符串——所以 `delivery.{cli,mcp,webUi}` 是**一个量印了三遍**（结构上不可能取不同的值），不是三次读数。而三面的 `readers` 三元组一模一样地只列 `showReport/latestReport/validateReport`，`status`/`cancel` 一个都没有——尽管 `cli/report.ts` 有 `status`、`mcp-handlers.ts` 有 `report_status`、`serve/report-routes.ts` 有 `/reports/api/status`。这四个状态的**读取面存在、但该载体不自证它们被读过**。

### 三、为什么加这一条 AC 能收口

- **把四个状态变成可读且可取的假**：`states.{failure,cancellation,usage,deferred}` 各自有枚举词表（含独立的 `not-evaluated` 取值，⛔ 不与 `none` 同形——硬规则 3b），并且**每一条都要与它所指 run 的 manifest 交叉读一次**：`failure.state` ↔ `run.phase`、`cancellation.state` ↔ `run.cancelRequestedAt`、`usage.state` ↔ `run.usage.unavailable` ∧ `run.progress.modelCalls`、`deferred.sections` 的条数 ↔ `maintenance.deferred`。交叉读是本 AC 的关键：单一载体自报的 `true` 是结构上取不到假的量（硬规则 4），两侧分别读出再比才不是。
- **「空值伪装成功」有了可执行形状**：`estimate-only` 态里 `actual` 必须是 `null`（⛔ 不是 0）、`actual` 态里 `modelCalls` 必须 > 0；`deferred>0` 必须给出与计数等长的具名清单（taskId + slot）。arm C 就是这三个形态各一个。
- **三面读数从「一个布尔印三遍」变成一次真实见证**：见证测试对同一份 carrier 分别在 CLI / MCP handler / Web 路由上读出四个状态并要求三面相同，还要求一条 succeed 的 run **不得**读成 failed/cancelled（两臂对照，同时钉死「恒 none」与「恒 not-evaluated」两种空转实现）。
- **与 AC-989 分工而不重复**（硬规则 4 推论三的两个半边）：AC-989 = 载体的存在性与 maintenance/report/delivery 读数；本 AC = 该载体**必须能表达**这四个状态且与 run manifest 一致。⊢ 反例判据：把本 AC 要的 `states` 块关掉，AC-989 仍须能通过（arm A 实测 exit 0）⇒ 两者互不替代。
- **零语义判定、每轮可跑**：一次 node 读数 + 一次 `node --test`，无模型、无网络、无人工。

### 四、拟加的 AC（逐字，供人审；id 由人指定，候选 AC-992）

```yaml
id: AC-992                     # 候选；由人指定
title: GOAL-920 的四个运行状态（失败/取消/未评估 usage/deferred）必须有独立可读且可取的假的读数，不得用空值伪装成功
kind: criterion
goal: GOAL-920
status: active                 # 由人激活
criterion: |
  set -u
  C=.quay/report-goal-920.json
  if [ ! -f "$C" ]; then
    echo "NOT-EVALUATED: $C absent — GOAL-920 exit condition 3's four states have no production carrier to read" >&2
    exit 3
  fi
  node -e '
  const fs=require("fs"),path=require("path");
  const bad=[];
  const fail=(m)=>bad.push(m);
  let d;
  try{ d=JSON.parse(fs.readFileSync(process.argv[1],"utf8")) }catch(e){ console.error("NOT-EVALUATED: carrier unparseable — "+e.message); process.exit(3) }
  if(!d||typeof d!=="object"||Array.isArray(d)){ console.error("NOT-EVALUATED: carrier is not a JSON object"); process.exit(3) }
  const s=(d.states&&typeof d.states==="object")?d.states:null;
  if(!s) fail("states block absent — the carrier cannot express failed / cancelled / not-evaluated usage / deferred dirty sections; a reader has to infer them from counts, which is exactly the null-as-success shape exit condition 3 forbids");
  const VOCAB={
    failure:["none","failed","not-evaluated"],
    cancellation:["none","requested","observed","not-evaluated"],
    usage:["actual","estimate-only","not-evaluated"],
    deferred:["none","listed","not-evaluated"],
  };
  const st={};
  for(const k of Object.keys(VOCAB)){
    const arm=s&&s[k];
    if(!arm||typeof arm!=="object"){ fail("states."+k+" absent"); continue }
    const v=arm.state;
    if(!VOCAB[k].includes(v)){ fail("states."+k+".state="+JSON.stringify(v)+" not in {"+VOCAB[k].join("|")+"}"); continue }
    st[k]=arm;
    if(v==="not-evaluated" && !(typeof arm.reason==="string" && arm.reason.trim())) fail("states."+k+" is not-evaluated with no reason — an unexplained gap is indistinguishable from a quiet success");
  }
  let run=null;
  if(typeof d.runId==="string" && d.runId!==""){
    const p=path.join(".quay","reports","runs",d.runId,"run.json");
    try{ run=JSON.parse(fs.readFileSync(p,"utf8")) }catch(e){ fail("runId "+d.runId+" names a run manifest that is not readable ("+p+") — the four states would have no second, independent reading") }
  }
  if(run){
    if(st.failure){
      const want=run.phase==="failed"?"failed":"none";
      if(st.failure.state!==want) fail("states.failure.state="+st.failure.state+" but run.phase="+run.phase+" (must be "+want+")");
    }
    if(st.cancellation){
      const want=(run.cancelRequestedAt==null)?"none":"requested";
      if(st.cancellation.state!==want) fail("states.cancellation.state="+st.cancellation.state+" but run.cancelRequestedAt="+JSON.stringify(run.cancelRequestedAt)+" (must be "+want+")");
    }
    const u=run.usage||{}, calls=(run.progress||{}).modelCalls;
    if(st.usage){
      if(st.usage.state==="actual"){
        if(!(Number.isFinite(st.usage.actual)&&st.usage.actual>0)) fail("states.usage.state=actual but states.usage.actual="+JSON.stringify(st.usage.actual)+" (a fabricated 0 is not a reading)");
        if(u.unavailable!==false) fail("states.usage.state=actual but run.usage.unavailable="+JSON.stringify(u.unavailable));
        if(!(calls>0)) fail("states.usage.state=actual but run.progress.modelCalls="+JSON.stringify(calls)+" (a zero-model run cannot have an actual token reading)");
      }
      if(st.usage.state==="estimate-only"){
        if(st.usage.actual!==null) fail("states.usage.state=estimate-only but states.usage.actual="+JSON.stringify(st.usage.actual)+" (must be null, never 0)");
        if(u.unavailable!==true) fail("states.usage.state=estimate-only but run.usage.unavailable="+JSON.stringify(u.unavailable));
      }
    }
    if(st.deferred && d.maintenance && typeof d.maintenance.deferred==="number"){
      const n=d.maintenance.deferred, list=st.deferred.sections;
      if(!Array.isArray(list)){ fail("states.deferred.sections absent — "+n+" deferred dirty section(s) are invisible behind a count") }
      else {
        if(list.length!==n) fail("states.deferred.sections lists "+list.length+" entr(ies) but maintenance.deferred="+n);
        if(n===0 && st.deferred.state!=="none") fail("states.deferred.state="+st.deferred.state+" but maintenance.deferred=0");
        if(n>0 && st.deferred.state!=="listed") fail("states.deferred.state="+st.deferred.state+" but maintenance.deferred="+n);
        list.forEach((e,i)=>{ if(!e||typeof e.taskId!=="string"||e.taskId===""||typeof e.slot!=="string"||e.slot==="") fail("states.deferred.sections["+i+"] does not name taskId+slot") });
      }
    }
  }
  if(bad.length){ console.error("UNMET: "+bad.join(" | ")); process.exit(1) }
  console.log(JSON.stringify({runId:d.runId,states:Object.fromEntries(Object.entries(st).map(([k,v])=>[k,v.state]))}));
  ' "$C"
  rc=$?
  if [ "$rc" -ne 0 ]; then exit "$rc"; fi
  W=plugin/test/report-state-vocabulary.test.mjs
  if [ ! -f "$W" ]; then
    echo "NOT-EVALUATED: $W absent — CLI/MCP/Web-UI agreement on the four states is unproven; a static surface table saying each one declares showReport is one measurement printed three times, not three readings" >&2
    exit 3
  fi
  node --test "$W" || exit 1
  exit 0
expect: |
  退出 0 意味着：AC-989 的生产载体 `.quay/report-goal-920.json` 能**表达**退出条件③点名的四个状态，并且每个状态都与它所指 run 的 manifest 交叉读出一致：
    failure       —— `states.failure.state ∈ {none, failed, not-evaluated}`，且 `phase==="failed"` ⇔ `state==="failed"`；
    cancellation  —— `states.cancellation.state ∈ {none, requested, observed, not-evaluated}`，且 `run.cancelRequestedAt==null` ⇔ `state==="none"`；
    usage         —— `actual` 态要求 actual>0 ∧ `run.usage.unavailable===false` ∧ `modelCalls>0`；`estimate-only` 态要求 actual 恰为 `null`（⛔ 不是 0）∧ `unavailable===true`；`not-evaluated` 态必须带 reason；
    deferred      —— `maintenance.deferred>0` 时 `states.deferred.sections` 是与计数等长的具名清单（每项 taskId+slot），计数为 0 时 state 必须是 `none` 且清单存在且为空。
  并且 `plugin/test/report-state-vocabulary.test.mjs` 见证 CLI / MCP handler / Web 路由从同一份载体读出相同的四个状态（一面 succeed 的 run 不得被读成 failed/cancelled；不存在的 run 必须读成独立于成功与失败的第五个取值，⛔ 不是空值）。
  载体不存在/读不动 ⇒ exit 3（not-evaluated，⛔ 不是 pass，也不是 fail）。本 AC 只收退出条件③分号之后那半句，不改退出条件文本，也不退休 AC-989。
```

### 五、边界（诚实）

- 本 AC 只收退出条件③的**后半句**。**仍然没有 goal 级判据的**：②的后半（task 变化后旧报告保留并标 stale、不同 contract/canonicalization/model namespace 不得混用）、⑤的「独立语义 rubric 证据」。若人要求一并覆盖，那是**另外**的 AC——本任务按「只提一条」的纪律不越界。
- 分号之前那半（三面读同一载体）本 AC 只在「四状态的三面一致」这个切面上见证，**不**重做 AC-989 的 delivery 判据；但 §二 已指出那三个布尔是 `:721-728` 的一个量印三遍，是否连带修它由人裁。
- 四状态块的**字段形状**（`states.failure.state` 等）是提案，不是圣旨；实现方若改形状，本 AC 的 criterion 同步改，`expect` 的四条枚举语义必须保持不变。
- 实现落点（供后续实现任务参考，本任务 ⛔ 不实现）：`packages/quay/src/report/report-service.ts:buildGoalCarrier`（carrier 的唯一写入者，`writeGoalCarrier`）新增 `states` 投影 + 新的见证测试。

## Needs-Human

阻碍原因：GOAL-920 充分性 `insufficient`（在域 AC 3 条，退出条件③后半句零覆盖）。

要人裁定的三件事：① 采纳 / 驳回候选 AC-992（`id`、`criterion`、`expect` 三处可改）；② 若驳回，须同时给出「退出条件③后半句改措辞」或「该条款由哪条 AC 承接」的裁定——否则本目标会继续停在 `insufficient`；③ 采纳后由人（或 `quay goal` CLI）创建并激活该 AC：本任务 ⛔ 不写 goal store、⛔ 不翻任何状态。

## AC

- [x] AC1｜**触发读数在场且带负控制。** 贴 `.quay/goal-sufficiency-followup.json` 的 `entries["GOAL-920"]`（key / since / filedAt 三值）与 `.quay/goal-round.jsonl` 最后一轮 `goal-sufficiency` fact 的逐字内容（含 `reason=sufficiency=insufficient（在域 AC 3 条）`）；并贴「同一谓词在 GOAL-918 上 192 条 covered」作为负控制（见 §Proposal 与 E1/E2）。
- [x] AC2｜**未覆盖的那句话逐字在场；零覆盖有计数、有前 3 条命中样本、负控制逐列非零。** §一 逐字引用 `goals/GOAL-920-…md:30` 的退出条件第 3 条；§二 贴八谓词 × 三条在域 AC 的计数表 + 两列负控制；贴 AC-989 唯一 `unavailable` 命中是错误字符串（`:10`）与两条 `failed|失败` 命中（`:20` `:22`）的逐字内容，并写出 `:22` 的作用域只到「缺文件/缺字段」（E3/E4）。
- [x] AC3｜**「AC-989 绿 ∧ 同一载体读不出四个状态」同时成立，且失败态零执行有 fixture 复现。** 贴 AC-989 criterion 在真实 carrier 上的 exit 0；贴 carrier 顶层键（无 `states`/`usage`/`cancel`/`failure`）与 `maintenance.deferred=15` / `deferredSections=undefined`；贴 armD（carrier 原样 + run.json phase 改 failed + cancel 已请求）上 AC-989 仍 exit 0 的读数（E5/E6）。
- [x] AC4｜**拟加 criterion 六臂当场干跑，且各臂 criterion 逐字同一份。** A（今天真仓根）exit 1；B（诚实合成载体 + 桩见证）exit 0；C（failed 谎报 none + usage actual=0 + deferred 无清单）exit 1 并逐条报红；D（今天 carrier + failed run）exit 1；E（carrier 不可解析）exit 3；F（carrier 缺席）exit 3。六份 criterion 的 md5 相同（E7）。
- [x] AC5｜**不改任何状态。** `git status --porcelain goals/` 为空；本任务未写 goal store；除本任务文件外未新增/修改 `tasks/*.md`（E8）。

## DoD

一条可被人直接采纳或驳回的 AC 提案：含逐字 criterion（§四）、零覆盖计数与负控制（§二）、六臂干跑读数（Evidence）；采纳后由人创建并激活 AC-992，再由实现方把 `states` 投影加进 `report-service.ts:buildGoalCarrier` 并落地三面见证测试（⛔ 本任务不实现）。若人驳回，须同时给出「退出条件③后半句改措辞」或「该条款由哪条 AC 承接」的裁定，否则本目标会继续停在 `insufficient`。

## Evidence

**E1 — 触发读数**：见 §Proposal 开头两块逐字引用。follow-up ledger 的 `filedAt` 由本次 spawn 写入；在此之前该实例（key `8431a007…`）无任何任务承接。

**E2 — 负控制（同一谓词在别的 goal 上命中）**

```
$ node -e '<遍历 .quay/goal-round.jsonl，统计 name==="goal-sufficiency" 的 fact 的 value.sufficiency.{goal,verdict}>'
all goal-sufficiency verdicts: {"covered":192,"insufficient":24}
GOAL-920: {"insufficient":24}
GOAL-918: {"covered":192}
```

**E3 — 在域集合（直接量）**

```
$ grep -l '^goal: GOAL-920' goals/AC-*.md
goals/AC-989-…md  status: achieved
goals/AC-990-…md  status: active
goals/AC-991-…md  status: achieved
```

**E4 — 八谓词计数 + 两列负控制**

```
$ printf '%-26s %6s %6s %6s | %6s %6s\n' predicate AC989 AC990 AC991 nc-run-store nc-report-task; \
  for p in 取消 cancel usage unavailable deferred 'failed|失败' not-evaluated '独立可读状态'; do …; done
predicate                   AC989  AC990  AC991 | nc-run-store nc-report-task
取消                          0      0      0 |      0      3
cancel                        0      0      0 |     34      5
usage                         0      0      0 |      7      2
unavailable                   1      0      0 |      5      4
deferred                      0      0      0 |      1      1
failed|失败                   2      0      0 |      3      2
not-evaluated                 1      0      1 |      0      1
独立可读状态                  0      0      0 |      0      0
```

零计数的配套动作（硬规则 2 另一半）：`取消` 在 `report-run-store.ts` 上是 0，**不是**「机器空闲」而是该文件无中文——所以中文谓词的负控制取 `tasks/gap-quay-full-history-report-generation.md`（=3）。AC-989 的 `unavailable=1` 是错误字符串：

```
goals/AC-989-…md:10  carrier unavailable: '+e.message);process.exit(3)}const
goals/AC-989-…md:20  …dirty section 增量维护与覆盖/失败读数，其 report 必须证明冻结全历史 snapshot、citation
goals/AC-989-…md:22  not-evaluated/失败，不能把空值当成功。
```

**E5 — 真实 carrier 的四个状态读数**

```
$ node -e "const d=require('./.quay/report-goal-920.json');console.log(Object.keys(d).join(', '))"
schema, goal, generatedAt, runId, reportId, evaluated, reason, refreshIntervalMinutes, maintenance, report, delivery
$ node -e "for(const k of ['states','cancel','cancellation','failure','usage','deferred'])console.log(k+': '+(k in d?'present':'ABSENT'))"
states: ABSENT
cancel: ABSENT
cancellation: ABSENT
failure: ABSENT
usage: ABSENT
deferred: ABSENT
$ node -e "console.log(d.maintenance.deferred, d.maintenance.deferredSections)"
15 undefined
$ node -e "console.log(JSON.stringify(d.delivery.surfaces))"
{"cli":{"module":"packages/quay/src/cli/report.ts","readers":["showReport","latestReport","validateReport"]},
 "mcp":{"module":"packages/quay/src/mcp-handlers.ts","readers":["showReport","latestReport","validateReport"]},
 "webUi":{"module":"packages/quay/src/serve/report-routes.ts","readers":["showReport","latestReport","validateReport"]}}
```

**E6 — AC-989 在真实 carrier 上 exit 0；在「run 已 failed」的 fixture 上仍 exit 0**

```
$ sh /tmp/goal920-ac992/ac989-criterion.sh   # 真实仓根，criterion 取自 `quay goal show AC-989 --json`
{"goal":"GOAL-920","maintenance":{"allTasks":true,…,"deferred":15,"tombstoned":0,"dangling":0,"semanticCoverage":0},…}
AC-989 EXIT=0

$ (armD) 真实 carrier 原样拷入临时目录 + .quay/reports/runs/rep-20261216T192944Z-40b112/run.json 的
         phase 改为 "failed"、error="map phase blew up"、cancelRequestedAt="2026-12-16T19:30:10.000Z"
$ sh ac989.sh ; echo EXIT=$?
EXIT=0
$ node -e 'console.log("carrier.evaluated="+d.evaluated, "reason="+JSON.stringify(d.reason))'
carrier.evaluated=true reason=null
```

⇒ 「不能用空值伪装成功」在失败态上没有被任何判据执行：AC-989 的 criterion 不读 `run.json`。

**E7 — 拟加 criterion 六臂干跑（AC4；六份文件 md5 = `82acf34936973141b21a8db44f1960d4`）**

```
$ md5sum criterion.sh armA.sh armB/criterion.sh armC/criterion.sh armD…/ac992.sh armE…/criterion.sh armF…/criterion.sh
（七行同值 82acf34936973141b21a8db44f1960d4）

--- A（今天，真仓根）：文档里的 carrier 没有 states 块
UNMET: states block absent — … | states.failure absent | states.cancellation absent | states.usage absent | states.deferred absent
EXIT=1

--- B（诚实合成载体 + 桩见证）：四个状态与 run manifest 一致
{"runId":"rep-armB","states":{"failure":"none","cancellation":"none","usage":"estimate-only","deferred":"listed"}}
✔ stub witness (0.50ms)   ℹ pass 1  ℹ fail 0
EXIT=0

--- C（空转载体：failed 谎报 none、usage actual=0、deferred 只有计数）
UNMET: states.failure.state=none but run.phase=failed (must be failed) |
       states.usage.state=actual but states.usage.actual=0 (a fabricated 0 is not a reading) |
       states.usage.state=actual but run.usage.unavailable=true |
       states.usage.state=actual but run.progress.modelCalls=0 (a zero-model run cannot have an actual token reading) |
       states.deferred.sections absent — 15 deferred dirty section(s) are invisible behind a count
EXIT=1

--- D（今天 carrier + failed/cancelled run）：AC-989 exit 0，本 criterion
UNMET: states block absent — …
EXIT=1

--- E（carrier 不可解析）  NOT-EVALUATED: carrier unparseable — …    EXIT=3
--- F（carrier 缺席）        NOT-EVALUATED: .quay/report-goal-920.json absent — …   EXIT=3
```

B 是正臂（可满足），C 是负臂（每条禁令各触一次），E/F 证明 not-evaluated 独立于 pass/fail（硬规则 3b：读不懂不伪装成合格）。

**E8 — 状态未动（AC5）**

```
$ git status --porcelain goals/
(空)
```

## Touches

- tasks/gap-goal920-exit-condition3-four-states-have-no-goal-level-reading.md

⛔ 无测试文件、⛔ 不新增 `plugin/scripts/*`：本任务无代码路径（产物是提案文本与六臂干跑读数），其读数是 criterion 各臂当场干跑，不进套件（同族先例 `gap-goal920-exit-condition4-replay-mechanical-checks-uncovered`，同为 `goal-sufficiency` 提案任务，其 Touches 同为自我单条）。⛔ 不改 `goals/*.md`：本任务不写 goal store，采纳与否是人。实现落点已在 §五 点名，归后续实现任务。