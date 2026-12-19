---
id: gap-goal920-exit-condition5-drain-recent-first-anti-starvation-uncovered
title: GOAL-920 充分性 insufficient 跨轮未变：退出条件⑤第 1 分句的 continuous drain /
  recent-first / anti-starvation 在域 7 条 AC 零 criterion 读数（AC-994 expect
  有、criterion 0）⇒ 提 option (a)：新加一条 AC（候选 AC-1004）要求载体投影调度三块并与机制载体逐字段对账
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

**结论｜本任务提的是 option (a)：给 GOAL-920 加一条新 AC（候选 AC-1004；当前空号，但同族 `gap-goal920-exit-condition6-latest-promotion-gate-uncovered` 亦以其为候选，编号由人裁定）**，把退出条件⑤第 1 分句里目前**零读数**的三件事——「continuous drain」「recent-first」「anti-starvation」——变成每轮可跑、且每条都能取假的读数：生产载体 `.quay/report-goal-920-coldstart.json` 必须声明 `scheduling.workspaces[]`（≥2 个 workspace），每个 workspace 声明 `{drain, recentFirst, antiStarvation}` 三个读数块；criterion **打开被点名的机制载体**（该 workspace 自己的 `.quay/semantic-cache/warmup/<warmupRunId>/{run.json,snapshot.json,journal.jsonl}`）**重算**这三块，逐字段对账，并从 `snapshot.order` 与 journal 的 attempt 记录重算「newest-first 排序」「是否有 target 从未被尝试」「冻结顺序末位是否被尝试」。⛔ 不改退出条件文本（这句话没有要求超出本目标的东西）；⛔ 本任务不写 goal store、⛔ 不翻任何 GOAL/AC 状态、⛔ 不建 AC。**

**触发读数（本任务生成轮当场取，逐字）**

```
.quay/goal-sufficiency-followup.json  entries["GOAL-920"] =
  { key: "326354bb14450d0b6b1a2d4db020033de4a33a4f51b8db25be106d3331b8972c",
    since: "2026-12-19T22:05:53.462Z",
    filedAt: "2026-12-19T22:17:37.393Z" }   ← filedAt 由本次 spawn 写入

.quay/goal-round.jsonl 最后一轮 (ts=2026-12-19T22:18:00.879Z) 的两条 fact 逐字：
  {"name":"goal-sufficiency","value":{"sufficiency":{"goal":"GOAL-918","verdict":"covered"}},
   "state":"verified","reason":"sufficiency=covered（在域 AC 31 条）"}
  {"name":"goal-sufficiency","value":{"sufficiency":{"goal":"GOAL-920","verdict":"insufficient"}},
   "state":"verified","reason":"sufficiency=insufficient（在域 AC 7 条）"}
```

负控制（同一抽取谓词，证明它不是恒读 `insufficient`）：全量 `goal-sufficiency` fact 按 goal/verdict 分组 =
`GOAL-918/covered` **140** / `GOAL-920/insufficient` **140** / `GOAL-921/covered` **25** + `GOAL-921/not-evaluated` **1**（共 306 条）。

**在域 AC 集合（直接量，不是轮首快照）**

```
$ for f in $(grep -l '^goal: GOAL-920' goals/AC-*.md | sort); do echo "$(basename $f|cut -c1-7) $(awk '/^status:/{print $2;exit}' $f)"; done
AC-1001 achieved
AC-1002 achieved
AC-989  achieved
AC-990  achieved
AC-991  achieved
AC-993  achieved
AC-994  achieved
⇒ 7 条，与末轮 `reason=在域 AC 7 条` 一致。
```

### 一、未被覆盖的那句话（逐字）

`goals/GOAL-920-quay-task-semantic-extraction-and-full-history-reporting.md:34`，`## 退出条件` 第 5 条逐字：

> 5. 全历史冷启动支持 **continuous drain、checkpoint/resume、recent-first 与 anti-starvation**；多 workspace 共用有界全局并发且调度公平，任务/缓存/失败相互隔离；warmup preview 显示 snapshot 与覆盖率，不能冒充正式完整报告。

**未被覆盖 = 第 1 分句里加粗那四个能力中除 checkpoint/resume 外的三个**：`continuous drain`、`recent-first`、`anti-starvation`。逐条：

- `checkpoint/resume`：AC-994 的 criterion 读 `warmup.restartVerified`（有读数，本提案不重复收）；
- `continuous drain`：**在域 7 条 AC 全文命中 0 次**（下表）；
- `recent-first` / `anti-starvation`：只在 AC-994 的 **`expect`** 里各出现 1 次，**criterion 里 0 次**（分块计数见下）——也就是「要求写了，但没有任何判据读它」。

`## 范围` S5 也逐字点名同一件事：「workspace 内 recent-first + aging/cursor」「提供可暂停、可恢复的连续 workspace warmup」——所以这不是超出目标的条款，而是目标自己的验收面。

### 二、零覆盖计数（谓词 × 7 条在域 AC）+ 正控制 + criterion/expect 分块

```
predicate                      AC-1001 AC-1002 AC-989 AC-990 AC-991 AC-993 AC-994 | total
drain                               0       0      0      0      0      0      0   |   0
recent[- _]?first|recentFirst       0       0      0      0      0      0      1   |   1   ← 只在 expect
starv                               0       0      0      0      0      0      1   |   1   ← 只在 expect
fairnessVerified                    0       0      0      0      0      0      1   |   1   ← 有读数（对照）
restartVerified                     0       0      0      0      0      0      1   |   1   ← 有读数（对照）
```

**criterion 块 vs expect 块（同三词，AC-994 单文件分块计数）**：

```
$ awk '/^criterion:/{f=1} /^expect:/{f=2} f==1&&/recent[- _]?first|starv|drain/{c++} f==2&&/.../{e++} END{...}' goals/AC-994-*.md
criterion_hits=0  expect_hits=2
```

**正控制（同一谓词对已知为真的样本非零，证明谓词没写坏，硬规则 2 的另一半）**：

```
$ grep -ric 'drain' packages/quay/src/cli/semantic-warmup.ts packages/quay/src/core/semantic-warmup-carriers.ts
packages/quay/src/cli/semantic-warmup.ts:36
packages/quay/src/core/semantic-warmup-carriers.ts:1
$ grep -rn 'recent-first|recentFirst' goals/*.md | head
goals/AC-994-...md:53:  …报告必须有 checkpoint/resume 证据、recent-first 与        ← 命中在 expect
goals/GOAL-920-...md:20: …recent-first 且防饥饿的 dirty-section 处理…
```

⇒ **零是真实缺席，不是谓词故障**：`drain` 在实现文件里 36/1 次、在 7 条 AC 里 0 次；`recent-first` 能在 AC-994 的 `expect` 与目标正文里命中，却在它的 `criterion` 里 0 次。

### 三、为什么现有 7 条 AC 都不覆盖它

1. **AC-994 的 criterion 只读 10 个字段，没有一个与这三个能力相关**（逐字提取的读点）：

```
benchmark.batchSize  benchmark.concurrencyTested  warmup.allWorkspaces  warmup.complete
warmup.fairnessVerified  warmup.restartVerified  partialAccess.availableDuringWarmup
partialAccess.promotedToLatestOnlyWhenComplete  report.actualClaudeMapReduce  report.citationsValidated
```

   `fairnessVerified` 是**多 workspace 之间**的公平（EC5 第 2 分句），`restartVerified` 是 checkpoint/resume；**drain 的连续性、order 的 newest-first、饥饿**三者都没有对应的读点。AC-994 的 `expect` 里写了「recent-first 与 anti-starvation 读数」，但 criterion 从不读它们——这是「expect 未测量」，与硬规则 4 推论三同形。

2. **生产载体今天根本不表达这三个读数**（本任务当场取）：

```
$ node -e 'const d=require("./.quay/report-goal-920-coldstart.json");console.log(Object.keys(d).join(","))'
schema,goal,generatedAt,producerBinding,benchmark,warmup,partialAccess,report,runs,evaluated,reason
$ node -e '…console.log(Object.keys(d.warmup))…'
allWorkspaces,complete,fairnessVerified,restartVerified,reasons,workspaces,fairness,restart
$ node -e '…("scheduling" in d)…'
scheduling: ABSENT
```

   `warmup.fairness` 有 `globalCap/workspaceCap/peakGlobalInFlight/admissions/maxWaitAdmissions`（公平与有界并发），`warmup.restart` 有 `completedBeforeResume/attemptsAfterResume/reattemptedAfterResume`（checkpoint/resume）——**两块都在，唯独没有 drain 轮次、order 顺序、饥饿读数**。`maxWaitAdmissions` 是「等待了多少次准入」，不是「某 target 是否从未被服务」。

3. **机制侧其实已经产出这三样，缺的是投影与对账**（所以本 AC 不要求新能力）：

```
packages/quay/src/core/semantic-warmup-carriers.ts:66   /** The run's priority order: task `updatedAt` newest-first, then aging, then identity. */
packages/quay/src/core/semantic-warmup-carriers.ts:122  /** The identity the last started batch stopped after (the frozen order's cursor). */
packages/quay/src/core/semantic-warmup-carriers.ts:123  cursor: string | null;
```

   实测（`.quay/coldstart/scale-c4/ws-a` + `ws-b`，真实机制载体）：

```
snapshot.order        160 项；与「taskUpdatedAt desc, identity asc」重排逐位相等 ⇒ inversions=0
snapshot.targets      160 项；每个 target 都有 ≥1 条 attempt-start ⇒ unattempted=0
run.rounds            4 轮，每轮 completed=40 ⇒ idleRounds=0；totals.completed=160 = counts.eligible
run.state             "completed"；terminalReason "snapshot-drained"
冻结顺序末位 target  被尝试过 ⇒ 尾部未饥饿
```

   ⇒ 判据在**今天这份真实机制载体上本来就能全绿**（见第五节 J 臂），它红只因为载体没有投影这三块。

### 四、候选 AC-1004（逐字，逐字干跑过的同一份文本）

`criterion`（md5 `160d130f121d523a1206811f67139a8e`，本任务 16 臂干跑用的就是这一份文件）：

```bash
set -u
C=".quay/report-goal-920-coldstart.json"
if [ ! -f "$C" ]; then
  echo "NOT-EVALUATED: $C absent — GOAL-920 exit condition 5's continuous-drain / recent-first / anti-starvation reading has no production carrier" >&2
  exit 3
fi
node -e '
const fs=require("fs"),path=require("path");
const C=".quay/report-goal-920-coldstart.json";
let d;try{d=JSON.parse(fs.readFileSync(C,"utf8"))}catch(e){console.error("NOT-EVALUATED: carrier unparseable — "+e.message);process.exit(3)}
if(!d||typeof d!=="object"||Array.isArray(d)){console.error("NOT-EVALUATED: carrier is not a JSON object");process.exit(3)}
const S=d.scheduling;
if(!S||typeof S!=="object"||Array.isArray(S)){console.error("NOT-EVALUATED: carrier declares no scheduling block — drain/order/starvation readings for GOAL-920 exit condition 5 are unmeasured");process.exit(3)}
const W=Array.isArray(S.workspaces)?S.workspaces:[];
if(W.length<2){console.error("NOT-EVALUATED: scheduling.workspaces has "+W.length+" entries — a multi-workspace scheduling reading needs at least 2");process.exit(3)}
const ne=[],bad=[];
for(const w of W){
  const name=String((w&&w.name)||"<unnamed>");
  const root=w&&typeof w.root==="string"?w.root:"";
  const rid=w&&typeof w.warmupRunId==="string"?w.warmupRunId:"";
  if(root===""||rid===""){ne.push(name+": root or warmupRunId absent — the projection names no mechanism run to reconcile against");continue}
  const dir=path.join(root,".quay","semantic-cache","warmup",rid);
  let snap,run,jour;
  try{snap=JSON.parse(fs.readFileSync(path.join(dir,"snapshot.json"),"utf8"))}catch(e){ne.push(name+": "+path.join(dir,"snapshot.json")+" unreadable — "+e.message);continue}
  try{run=JSON.parse(fs.readFileSync(path.join(dir,"run.json"),"utf8"))}catch(e){ne.push(name+": "+path.join(dir,"run.json")+" unreadable — "+e.message);continue}
  try{jour=fs.readFileSync(path.join(dir,"journal.jsonl"),"utf8").trim().split("\n").filter(Boolean).map(JSON.parse)}catch(e){ne.push(name+": "+path.join(dir,"journal.jsonl")+" unreadable — "+e.message);continue}
  const targets=Array.isArray(snap.targets)?snap.targets:[];
  const order=Array.isArray(snap.order)?snap.order:[];
  const rounds=Array.isArray(run.rounds)?run.rounds:[];
  const cnt=snap.counts||{};
  const rr={
    rounds:rounds.length,
    idleRounds:rounds.filter(x=>Number(x.completed)===0).length,
    eligible:Number(cnt.eligible),
    completed:Number((run.totals||{}).completed)+Number(cnt.completedFromManifest||0),
    state:String(run.state||""),
    terminalReason:String(run.terminalReason||""),
    orderLength:order.length,
    inversions:(()=>{const exp=[...targets].sort((x,y)=>(Number(y.taskUpdatedAt)-Number(x.taskUpdatedAt))||(x.identity<y.identity?-1:x.identity>y.identity?1:0)).map(t=>t.identity);if(exp.length!==order.length)return -1;let n=0;for(let i=0;i<exp.length;i++)if(exp[i]!==order[i])n++;return n})(),
    distinctUpdatedAt:new Set(targets.map(t=>String(t.taskUpdatedAt))).size,
    targets:targets.length,
    attempted:0,unattempted:0,maxFirstAttemptRound:-1,lastOrderAttempted:false,deferredTotal:Number((run.totals||{}).deferred)
  };
  const win=rounds.map(x=>[Date.parse(x.startedAt),Date.parse(x.endedAt)]);
  const ids=new Set(order);
  const first={};
  for(const r of jour){
    if(r.t!=="attempt-start"||!ids.has(r.identity))continue;
    const t=Date.parse(r.at);let ri=win.findIndex(p=>t>=p[0]&&t<=p[1]);
    if(ri<0)continue;
    if(!(r.identity in first)||ri<first[r.identity])first[r.identity]=ri;
  }
  rr.attempted=Object.keys(first).length;
  rr.unattempted=rr.targets-rr.attempted;
  rr.maxFirstAttemptRound=rr.attempted?Math.max(...Object.values(first)):-1;
  rr.lastOrderAttempted=order.length>0&&(order[order.length-1] in first);
  const declaredD=w.drain||{},declaredR=w.recentFirst||{},declaredA=w.antiStarvation||{};
  const pairs=[["drain.rounds",declaredD.rounds,rr.rounds],["drain.idleRounds",declaredD.idleRounds,rr.idleRounds],["drain.eligible",declaredD.eligible,rr.eligible],["drain.completed",declaredD.completed,rr.completed],["drain.state",declaredD.state,rr.state],["drain.terminalReason",declaredD.terminalReason,rr.terminalReason],["recentFirst.orderLength",declaredR.orderLength,rr.orderLength],["recentFirst.inversions",declaredR.inversions,rr.inversions],["recentFirst.distinctUpdatedAt",declaredR.distinctUpdatedAt,rr.distinctUpdatedAt],["antiStarvation.targets",declaredA.targets,rr.targets],["antiStarvation.attempted",declaredA.attempted,rr.attempted],["antiStarvation.unattempted",declaredA.unattempted,rr.unattempted],["antiStarvation.maxFirstAttemptRound",declaredA.maxFirstAttemptRound,rr.maxFirstAttemptRound],["antiStarvation.lastOrderAttempted",declaredA.lastOrderAttempted,rr.lastOrderAttempted],["antiStarvation.deferredTotal",declaredA.deferredTotal,rr.deferredTotal]];
  for(const [k,decl,act] of pairs) if(String(decl)!==String(act)) bad.push(name+": carrier "+k+"="+JSON.stringify(decl)+" disagrees with the mechanism carriers ("+JSON.stringify(act)+")");
  if(!(rr.rounds>=2)) bad.push(name+": the run recorded "+rr.rounds+" round(s) — a continuous drain is at least two rounds, one round is a single pass");
  if(rr.idleRounds!==0) bad.push(name+": "+rr.idleRounds+" round(s) completed 0 section(s) while the drain was still running — that is a stall, not a continuous drain");
  if(!(rr.completed>=rr.eligible)) bad.push(name+": completed "+rr.completed+" < eligible "+rr.eligible+" — the drain stopped before the backlog was emptied");
  if(rr.state!=="completed") bad.push(name+": run state="+JSON.stringify(rr.state)+" — a drain that did not complete cannot stand as evidence");
  if(!/drained/.test(rr.terminalReason)) bad.push(name+": terminalReason="+JSON.stringify(rr.terminalReason)+" does not name a drained terminal");
  if(rr.inversions!==0) bad.push(name+": "+rr.inversions+" position(s) of the frozen order disagree with newest-first (taskUpdatedAt desc, identity asc) — recent-first is violated");
  if(!(rr.distinctUpdatedAt>=2)) bad.push(name+": taskUpdatedAt takes "+rr.distinctUpdatedAt+" distinct value(s) — an ordering check over a constant timestamp cannot fail, so it is not a recent-first reading");
  if(rr.unattempted!==0) bad.push(name+": "+rr.unattempted+" target(s) were never attempted — starved");
  if(rr.maxFirstAttemptRound>rr.rounds-1) bad.push(name+": a target first received an attempt in round "+rr.maxFirstAttemptRound+" outside the run window");
  if(!rr.lastOrderAttempted) bad.push(name+": the tail of the frozen order was never attempted — anti-starvation is not proven (the oldest-ranked item is exactly what starvation hides)");
  if(rr.deferredTotal!==0) bad.push(name+": "+rr.deferredTotal+" section(s) deferred — a deferred section is a named exclusion, not a served one");
}
if(ne.length){console.error("NOT-EVALUATED: "+ne.join(" | "));process.exit(3)}
if(bad.length){console.error("scheduling readings do not satisfy GOAL-920 exit condition 5 — "+bad.join(" | "));process.exit(1)}
console.log(JSON.stringify({workspaces:W.map(w=>({name:w.name,rounds:w.drain.rounds,order:w.recentFirst.orderLength,inversions:w.recentFirst.inversions,attempted:w.antiStarvation.attempted}))}))
'
```

`expect`（逐字，中文）：生产载体 `.quay/report-goal-920-coldstart.json` 必须声明 `scheduling.workspaces[]`，至少 2 个 workspace，每个声明 `root` + `warmupRunId` 与三个读数块；criterion 打开该 workspace 自己的 `.quay/semantic-cache/warmup/<warmupRunId>/{run.json,snapshot.json,journal.jsonl}` **重算**并以逐字段相等对账。退出 0 意味着：①`drain` 至少 2 轮、无空转轮、完成数 ≥ eligible、`state="completed"`、`terminalReason` 具名 drained；②`recentFirst` 的冻结 order 与 `taskUpdatedAt desc, identity asc` 逐位相等、且 `taskUpdatedAt` 至少 2 个不同取值（否则排序检查恒真，不算读数）；③`antiStarvation` 无 target 从未被尝试、冻结顺序末位被尝试、`deferred` 为 0。退出 3 = 载体/`scheduling`/机制载体缺席或不可读（**未评估，⛔ 不是 pass**）；退出 1 = 声明与机制载体不符或某条调度性质不成立（逐条具名写 stderr）。

**为什么三态而不是布尔**（硬规则 3b）：`exit 3` 与 `exit 0` 不同形；今日真仓根实跑 = **exit 3**（载体无 `scheduling` 键），不被读成 pass。

### 五、十六臂干跑（同一份 criterion 文件，md5 `160d130f…`）

fixture 全部由**真实机制载体**构造（`.quay/coldstart/scale-c4/ws-a` 与 `ws-b` 的 `run.json/snapshot.json/journal.jsonl` 原样复制到 `/tmp/goal920-sched/arms/<arm>/`），投影按实现该做的方式重算，再按臂名变异：

```
A 载体缺失                                   → exit 3 (not-evaluated)
B 载体在但无 scheduling 块                    → exit 3 (not-evaluated)
C scheduling.workspaces 只 1 个               → exit 3 (not-evaluated)
C2 某 workspace 缺 warmupRunId                → exit 3 (not-evaluated)
D 某 workspace 的 run.json 不存在             → exit 3 (not-evaluated)
E 注入一个空转轮 (round.completed=0)          → exit 1 (drain 不连续)
F totals.completed=100 < eligible=160         → exit 1 (drain 未抽干)
F2 run.state="failed"                        → exit 1
F3 terminalReason="cancelled"                → exit 1
G snapshot.order 两位置互换                   → exit 1 (recent-first 被违反, inversions=2)
G2 所有 taskUpdatedAt 取同一值                → exit 1 (排序检查恒真 ⇒ 不是读数)
H 抹掉一个中间 target 的 attempt-start        → exit 1 (starved)
H2 抹掉冻结顺序末位 target 的 attempt-start   → exit 1 (尾部饥饿)
I 机制载体改了、载体声明没跟上                → exit 1 (对账不符)
K 只保留 1 轮                                → exit 1 (单轮 = 单次 pass)
J 诚实投影真实机制载体 (ws-a + ws-b)          → exit 0 (green)
```

⇒ **5 个 not-evaluated、10 个 red、1 个 green**。`E` 同时是 **green 变异臂**（J 的载体 + 一个空转轮 ⇒ 立刻 exit 1），证明绿不是空转。

**live 读数（真仓根，今天）**：

```
$ bash criterion.txt
NOT-EVALUATED: carrier declares no scheduling block — drain/order/starvation readings for GOAL-920 exit condition 5 are unmeasured
EXIT=3
```

⇒ 判据今天读 **not-evaluated**，且**在真实机制载体上本来就绿**（J 臂：`rounds=4, inversions=0, attempted=160` × 2 workspace）——即这条 AC 不是「等新能力」，而是要求把已有的调度读数投影到生产载体并两侧对账。**它今天不红**，所以它不假装当前实现有问题；它红的是「没有任何判据在读那三个能力」。

### 六、为什么不是 option (b)（不改退出条件文本）

这三个词是 `## 范围` S5 的验收面本身（「workspace 内 recent-first + aging/cursor」「连续 workspace warmup」）。删掉它们，「冷启动把 backlog 连续抽干、按新到旧处理、且没有任何 section 被永久跳过」就退化为注释：一个只跑一轮就停、或永远跳过末位 section 的 warmup，仍然能拿 AC-994 的 `warmup.complete===true` 判绿。⇒ 该补的是**覆盖**，不是措辞。

### 七、边界（诚实）

- 本 AC 只读**机制自己的调度载体**（`snapshot.order/targets`、`run.rounds/totals/state/terminalReason`、`journal.jsonl` 的 attempt 记录）与载体投影的**逐字段相等**，不判断抽取质量、不判断 report 内容，也不重复收 checkpoint/resume（`warmup.restartVerified`，AC-994）与多 workspace 公平（`fairnessVerified`，AC-994）。
- `recent-first` 的判据是「冻结 order == newest-first 重排」。它**不证明**运行时真的按这个顺序取件（那要看 attempt 时间戳的分布）；要更强就必须读 journal 的 `at` 排序，本提案不做——并在判据失败信息里说明它证的是**顺序契约**而非**执行序**。
- `anti-starvation` 的判据是「无 target 从未被尝试 + 冻结顺序末位被尝试 + deferred=0」。它**不证明**每个 target 在有限轮内被服务（那需要跨轮 aging 历史），只证明「没有整条被永久跳过」。
- 今日 corpus 的 `distinctUpdatedAt=2`（160 个 target 只有 2 个不同时间戳）——判据因此额外要求 `distinctUpdatedAt>=2`，否则 G2 臂那种恒真检查会被当成绿。这是本提案对「自证量不是测量」的自我约束。

<!-- dedup-ref --> 关联但不重复：同族 7 条在飞 `needs-human` 提案分别收退出条件① / ②后半 / ③后半 / ④ / ⑤的「隔离 + preview coverage」 / ⑤的「可恢复运行 + 独立语义 rubric + 否定面」 / ⑥；本提案只收**退出条件⑤第 1 分句的 continuous drain、recent-first、anti-starvation**——`gap-goal920-exit-condition5-isolation-and-preview-coverage-uncovered` 的 §五「边界」逐字把其余部分判给 AC-994，并在 `:208` 写「它不退休 AC-994（后者读 batch=10、并发 4/8/16、fairness/restart、partialAccess 与 report 的真实性）」；本提案给出的实测是：AC-994 的 criterion 对这三点 **0 命中**（`criterion_hits=0` vs `expect_hits=2`），所以那部分**并没有被 AC-994 收**。机制（读 workspace 机制载体 `warmup/<runId>/` 三件套并重算）与判据对象（调度连续性/顺序/饥饿）均与同族不同，不构成重复立案。

## Needs-Human

阻碍原因：GOAL-920 充分性 `insufficient` 跨轮未变（在域 AC 7 条全 `achieved`，末轮 `ts=2026-12-19T22:18:00.879Z` 仍 `insufficient`，退出条件⑤的 `continuous drain` / `recent-first` / `anti-starvation` 在 7 条 AC 的 criterion 里零读数）。

要人裁定的三件事：① 采纳 / 驳回候选 AC（`id`、`criterion`、`expect` 三处可改；编号 AC-1004 与同族 EC6 提案可能撞号，需人指定）；② 若驳回，须同时给出「退出条件⑤这三分句改措辞」或「该条款由哪条 AC 承接」的裁定——否则本目标会继续停在 `insufficient`；③ 采纳后由人（或 `quay goal` CLI）创建并激活该 AC：本任务 ⛔ 不写 goal store、⛔ 不翻任何状态、⛔ 不建 AC。**另需人知晓**：采纳后实现方的落点是 `plugin/scripts/coldstart-warmup-carrier.ts` 的 projection（把每个 workspace 的 `drain/recentFirst/antiStarvation` 写进载体）与 `packages/quay/src/core/semantic-warmup-carriers.ts` 的读取（`order`/`cursor` 已在，无需新机制），⛔ 本任务不实现。

## AC

- [x] AC1｜**触发读数在场且带负控制。** §「触发读数」逐字贴 `.quay/goal-sufficiency-followup.json` 的三值（key / since / filedAt）与 `.quay/goal-round.jsonl` 末轮（`ts=2026-12-19T22:18:00.879Z`）的两条 `goal-sufficiency` fact；负控制贴全量分组 `GOAL-918/covered 140` vs `GOAL-920/insufficient 140`（+ `GOAL-921` 26 条）。
- [x] AC2｜**未覆盖的那句话逐字在场；零覆盖有计数、有正控制、有 criterion/expect 分块。** §一 逐字引用 `goals/GOAL-920-…md:34` 的退出条件⑤并点名 `continuous drain` / `recent-first` / `anti-starvation`；§二 贴 5 谓词 × 7 条在域 AC 的计数表（`drain`=0、`recent-first`=1、`starv`=1、对照 `fairnessVerified`/`restartVerified`=1）、`drain` 在实现文件的正控制（36/1 次）与 AC-994 的 `criterion_hits=0 / expect_hits=2`。
- [x] AC3｜**候选 criterion 十六臂当场干跑，且干跑用的就是提案里那一份文本。** §四 criterion md5 `160d130f121d523a1206811f67139a8e`；§五 列出 16 臂（5×exit 3、10×exit 1、1×exit 0），并给出 `E` 作为 green 变异臂（J 的载体 + 一个空转轮 ⇒ exit 1），证明绿非空转。
- [x] AC4｜**live 读数在场且不被读成 pass。** §五 贴真仓根实跑 `EXIT=3`（载体无 `scheduling` 块）；同一判据在真实机制载体上（J 臂）`exits 0`，说明它是「投影 + 对账」而不是等新能力。
- [x] AC5｜**不改任何状态。** 本任务未写 goal store、未新增/修改 `goals/*.md`、未翻任何 GOAL/AC 状态；除本任务文件外未改 `tasks/*.md`。

## DoD

一条可被人直接采纳或驳回的 AC 提案：含逐字 criterion（§四）、零覆盖计数与正控制（§二）、AC-994「expect 有、criterion 无」的分块读数（§三）、机制载体实测（§三第 3 点）与 16 臂 + live 干跑读数（§五）。采纳后由人创建并激活该 AC，再由实现方把 `scheduling` 投影加进 `plugin/scripts/coldstart-warmup-carrier.ts`（⛔ 本任务不实现）。若人驳回，须同时给出「退出条件⑤第 1 分句改措辞」或「该条款由哪条 AC 承接」的裁定，否则本目标会继续停在 `insufficient`。

## Evidence

- **E1 触发读数**：`{key: 326354bb…, since: 2026-12-19T22:05:53.462Z, filedAt: 2026-12-19T22:17:37.393Z}`；末轮 `ts=2026-12-19T22:18:00.879Z`，GOAL-920 `insufficient（在域 AC 7 条）`。
- **E2 负控制**：`goal-sufficiency` fact 全量分组 = `GOAL-918/covered 140`、`GOAL-920/insufficient 140`、`GOAL-921/covered 25`、`GOAL-921/not-evaluated 1`（共 306）。
- **E3 在域 AC 集合**：`grep -l '^goal: GOAL-920' goals/AC-*.md` → 7 个文件，status 全 `achieved`。
- **E4 计数 + 正控制 + 分块**：§二 表；`grep -ric drain` 在 `semantic-warmup.ts`=36、`semantic-warmup-carriers.ts`=1；AC-994 `criterion_hits=0 / expect_hits=2`。
- **E5 机制载体实测**：`.quay/coldstart/scale-c4/ws-a`（`wsw-1797705392689-p9o7s6`）+ `ws-b`（`wsw-1797705393026-zxbsmr`）：`order` 160 项 / `inversions=0`；`targets` 160 / `unattempted=0`；`rounds=4` / `idleRounds=0` / `totals.completed=160=counts.eligible` / `state=completed` / `terminalReason=snapshot-drained`。
- **E6 criterion 干跑**：criterion 文件 `/tmp/goal920-sched/criterion.txt`，md5 `160d130f121d523a1206811f67139a8e`；fixture 生成器 `/tmp/goal920-sched/build.mjs`、变异器 `/tmp/goal920-sched/mutate.mjs`，16 臂结果见 §五。
- **E7 live 读数**：真仓根 `bash criterion.txt` → `NOT-EVALUATED: carrier declares no scheduling block …`，`EXIT=3`；载体顶层键无 `scheduling`。
- **E8 不改状态**：本任务只新增 `tasks/gap-goal920-exit-condition5-drain-recent-first-anti-starvation-uncovered.md` 一个文件；`goals/` 零改动。

## Touches

- tasks/gap-goal920-exit-condition5-drain-recent-first-anti-starvation-uncovered.md

⛔ 无测试文件、⛔ 不新增 `plugin/scripts/*`：本任务无代码路径（产物是提案文本与 16 臂干跑读数），其读数是 criterion 各臂当场干跑，不进套件（同族先例 `gap-goal920-exit-condition1-…` / `-exit-condition2-…` / `-exit-condition3-…` / `-exit-condition4-…` / `-exit-condition5-…` 五条提案任务的 Touches 同为自我单条）。⛔ 不改 `goals/*.md`：本任务不写 goal store，采纳与否是人。实现落点已在 Needs-Human 与 DoD 点名（`plugin/scripts/coldstart-warmup-carrier.ts` 的 projection），归后续实现任务。