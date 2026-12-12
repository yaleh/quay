---
id: gap-goal918-guardrails-not-read-by-any-ac
title: GOAL-918 退出条件的护栏子句没有任何判据读：提案（选项 a）新增一条 AC，在与主指标同一个生产 A/B 载体上判首次落地率 /
  worker rounds per task P50,P95 / 回归与人工干预
status: ready
labels:
  - gap
  - goal-sufficiency
  - performance
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**这是一份提案，不直接改 goal store。** 提案类型 = 选项 (a)：为 GOAL-918 新增一条 AC（正文暂称 AC-971，编号由人在 goal store 分配），其 criterion 读与 AC-968 / AC-970 **同一个**生产载体 `.quay/throughput-ab.json`，把退出条件里目前**没有任何判据读**的三条护栏变成可判定终态。本任务停在 `needs-human`，由人审阅批准后才进 goal store。

### 一、逐字引用：当前未被覆盖的退出条件

> 首次落地率下降不超过 2 个百分点，worker rounds/task P50/P95 不增加超过 5%，回归和人工干预每 landed task 均不增加超过 1 个百分点。

该句出自 GOAL-918 body 的 `## 统一指标与退出条件` 第 2 段，逐字。同段前半为「主指标只计完整验收后 landed task/h，并按 changed-lines、Touches 数和 test tier 匹配复杂度。行为变更须点估计至少 +10%、bootstrap 95% CI 下界 >0；」，后半为「AC-957..AC-966 全部由各自 runnable criterion 达成；没有证据支持的实验以 maintain 结束，不通过降低验收换绿。」

### 二、为什么现有 AC 集不覆盖它（读数，非推测）

1. **13 条在域 AC（AC-957..AC-966、AC-967、AC-968、AC-970）里只有 2 条读生产载体，且都不读护栏。** AC-968 的 criterion 只读 `baseline.acceptedLandedTasksPerHour` / `candidate.acceptedLandedTasksPerHour` / `candidate.landedTasks` / `bootstrap.ciLow`；AC-970 只读 `baseline.windowEnd` / `candidate.windowStart` / `candidate.landedTasks`。其余 10 条是 `node --test <file> && … task check <载体>` 形态，判的是某机制的测试与某任务的状态。

2. **护栏只出现在 AC-957..AC-966 的 `expect` 散文里，criterion 零命中。** `expect` 逐字为 `first-landing/rework/regression/human-intervention guardrails stated in its body`。本会话对 13 条 AC 逐条解析 `criterion` / `expect` 字段（关键词 `firstLanding|guardrail|护栏|workerRounds|roundsPerTask|humanIntervention|regression per`），读数：

```
{"acsScanned":13,"criterionHits":0,"expectHits":10}
```

⇒ `expect` 把护栏**委派给任务体**，而没有任何 goal 级判据把护栏数值读回来。

3. **载体自己披露这些量今天没被读**：`candidate.rows[]` 的 `workerMs` / `retries` 全为 `null`；`complexity.candidate.statsNotRead = ["workerMsP50","workerMsP95","retriesPerTaskP50","retriesPerTaskP95"]`，reason 逐字 `this instrument reads the landing merge + landed task file only; it does not read the worker carriers, so these statistics are null (never 0)`；首次落地率、回归、人工干预每 landed task 在载体里连字段都没有。

⇒ 今天即使候选臂吞吐翻倍、而首次落地率同时崩到 0，13 条 AC **一条都不会红**：退出条件的这 3 个子句在判据层面不存在。

### 三、提案（选项 a）：新增 AC 的逐字文本

**title**：`GOAL-918 的护栏必须在与主指标同一生产载体上被读出：首次落地率 / worker rounds per task P50,P95 / 回归与人工干预每 landed task`

**criterion**（可复跑；本会话已干跑，读数见第四节）：

```
node -e "const fs=require('fs');let d;try{d=JSON.parse(fs.readFileSync('.quay/throughput-ab.json','utf8'))}catch(e){console.error('unreadable carrier: '+e.message);process.exit(1)}const g=d.guardrails;if(!g||typeof g!=='object'){console.error('carrier has no guardrails block: only the benefit side of the exit condition is carried');process.exit(1)}const num=v=>typeof v==='number'&&Number.isFinite(v);const bad=[];if(g.evaluated!==true)bad.push('guardrails.evaluated='+JSON.stringify(g.evaluated)+' (a not-evaluated guardrail must not read as a pass)');const cw=(d.candidate||{}).windowStart,ce=(d.candidate||{}).windowEnd,gw=g.window||{};if(gw.start!==cw||gw.end!==ce)bad.push('guardrails.window='+JSON.stringify(gw)+' is not the candidate arm window '+JSON.stringify({start:cw,end:ce}));const pair=(n,o)=>{if(!o||typeof o!=='object'){bad.push(n+': missing');return null}if(!num(o.baseline)||!num(o.candidate)){bad.push(n+': needs numeric baseline/candidate (null is not 0)');return null}return o};const fl=pair('firstLandingRate',g.firstLandingRate);if(fl){const dropPp=(fl.baseline-fl.candidate)*100;if(dropPp>2)bad.push('firstLandingRate: dropped '+dropPp.toFixed(2)+'pp > 2pp')}const wr=g.workerRoundsPerTask||{};for(const k of ['P50','P95']){const b=wr['baseline'+k],c=wr['candidate'+k];if(!num(b)||!num(c)){bad.push('workerRoundsPerTask.'+k+': needs numeric baseline/candidate (null is not 0)');continue}if(!(b>0)){bad.push('workerRoundsPerTask.'+k+': baseline='+b+' cannot express a 5% bound');continue}const inc=(c-b)/b;if(inc>0.05)bad.push('workerRoundsPerTask.'+k+': +'+(inc*100).toFixed(2)+'% > 5%')}for(const n of ['regressionPerLandedTask','humanInterventionPerLandedTask']){const o=pair(n,g[n]);if(o){const incPp=(o.candidate-o.baseline)*100;if(incPp>1)bad.push(n+': +'+incPp.toFixed(2)+'pp > 1pp')}}if(bad.length){console.error('guardrails not satisfied: '+bad.join(' | '));process.exit(1)}console.log(JSON.stringify({guardrails:'ok',window:gw}))"
```

**expect**：`同一生产载体 .quay/throughput-ab.json 必须在候选臂同一窗口上带一份 guardrails 读数：首次落地率降幅 ≤2 个百分点、worker rounds/task P50/P95 增幅各 ≤5%、回归与人工干预每 landed task 增幅各 ≤1 个百分点；任一护栏缺失、为 null 或 evaluated:false、或越线即失败。⛔ 缺值不得读成 0（硬规则 3b），⛔ 不得用 fixture 满足（判据读生产载体）。`

载体要带的形状（供执行者实现，不要求逐字照抄字段名，只要求这三项读数可被判据读到）：`guardrails = {evaluated, window:{start,end}, firstLandingRate:{baseline,candidate}, workerRoundsPerTask:{baselineP50,candidateP50,baselineP95,candidateP95}, regressionPerLandedTask:{baseline,candidate}, humanInterventionPerLandedTask:{baseline,candidate}}`。`window` 必须逐字等于 `candidate.windowStart/End`，使护栏与主指标量在同一对臂上（两臂排他已由 AC-970 判）。

### 四、为什么这条提案覆盖了它（谓词干跑：能取真、也能取假、缺值与越线分开报）

| 载体 | 读数 |
|---|---|
| 生产载体 `.quay/throughput-ab.json`（今天） | exit 1 — `carrier has no guardrails block: only the benefit side of the exit condition is carried` |
| 合规合成载体（同一相对路径、临时目录） | exit 0 — `{"guardrails":"ok","window":{"start":"2026-12-10T23:00:00.000Z","end":"2026-12-11T19:49:17.509Z"}}` |
| 负控 ① `workerRoundsPerTask.candidateP95=null` | exit 1 — `workerRoundsPerTask.P95: needs numeric baseline/candidate (null is not 0)` |
| 负控 ② `firstLandingRate.candidate` 0.80→0.75 | exit 1 — `firstLandingRate: dropped 6.00pp > 2pp` |
| 负控 ③ `workerRoundsPerTask.candidateP50` 2.10→2.40 | exit 1 — `workerRoundsPerTask.P50: +14.29% > 5%` |
| 负控 ④ `guardrails.evaluated=false` | exit 1 — `guardrails.evaluated=false (a not-evaluated guardrail must not read as a pass)` |
| 负控 ⑤ `regressionPerLandedTask.candidate` 0.02→0.05 | exit 1 — `regressionPerLandedTask: +3.00pp > 1pp` |

⇒ 谓词有独立可区分的失败原因：「缺值/未评估」与「越线」不同形（硬规则 3b），且存在一个让它 exit 0 的合规形态（不是恒假）。⛔ 干跑只在临时目录放合成载体，**不得覆盖**生产 `.quay/throughput-ab.json`。

### 五、与在飞任务的关系（不重复）

<!-- dedup-ref -->
`gap-goal918-exit-conditions-combined-heading-unreadable`（needs-human，2026-12-11T00:12Z 立案）提的是选项 (b)：把 body 的 `## 统一指标与退出条件` 拆成逐字的 `## 退出条件`。它不是本提案的重复：它改 goal 正文的标题结构、不动 AC 集；本提案新增 AC、不动 goal 正文。两者可以各自裁决，互不代替。

**而且它的事实前提今天已经过期。** `plugin/scripts/goal-driver.ts` 现有 `headingCarriesSegment` / `isExitConditionsHeading`，按段识别合并标题（该处注释逐字记录 2026-12-11 cross-project dogfood `c1-0lg3ed` 的 GOAL-918 实例）。本会话实跑：

```
goalSufficiencyVerdict(GOAL-918, 13 in-scope ACs) = not-evaluated
goalSufficiencyVerdict(GOAL-918, 0 ACs)           = insufficient   ← 负控制：谓词能取假
```

`.quay/goal-round.jsonl` round 3（2026-12-11T19:38:14.319Z）/ round 4（19:50:48.977Z）的 fact reason 逐字为 `sufficiency=insufficient（在域 AC 13 条）` ⇒ 这个 `insufficient` 是**语义判官**给的，不是「正文缺 ## 退出条件 节」那条机械分支。即便按 (b) 拆开标题，语义判官仍会答 insufficient：缺的是 AC 覆盖，不是标题。

<!-- dedup-ref -->
本 goal 的其它在飞任务：`gap-goal918-exclusive-arm-window`（ready）只把候选窗起点钳到 `max(变更锚点, 冻结基线终点)` 以让 AC-970 通过，不新增判据、不读护栏；`gap-goal918-throughput-ab-production-carrier` / `gap-goal918-carrier-retreat-prod-shaped-gate` / `gap-goal918-achieved-requires-done-carrier` 均已 done。全库 open 任务对护栏的检索：`grep -ln '首次落地率' tasks/*.md` 命中 11 条 = 10 条 AC-957..AC-966 载体任务（护栏只写进各自 body 的「统一对照」段落）+ 上一条 (b) 提案 ⇒ **没有**「goal 级护栏 AC」的重复。

### 六、审阅者决策点（人）

- **批准** ⇒ 在 goal store 新建第三节那条 criterion（编号由人分配）。它落地后第一次实跑仍是 exit 1，reason 逐字 `carrier has no guardrails block: only the benefit side of the exit condition is carried` —— 这是**正确的初始态**：护栏判据已就位，等载体带上读数才转绿；⛔ 不得为了让 AC 变绿而把缺值补成 0 或放宽阈值。
- **不批准** ⇒ 可改写退出条件，把护栏降为「每实验 expect 即可」——但那是选项 (b)，且等于删掉「不通过降低验收换绿」的机械形态。
- **相邻但刻意不捆绑的一条**：退出条件的「点估计至少 +10%」今天也没有 AC 读——载体已有 `complexity.goal918ExitThreshold=0.1` 与 `meetsGoal918ExitThreshold=true`，而 producer 自己写着 `AC-968's hard gate is only bootstrap.ciLow > 0`。它适合单独一条 (a) 提案；本提案只提护栏这三条子句，遵循「一条 AC 一个判据」。

## AC

- [x] AC1 提案逐字引用了未覆盖的退出条件句，且该句能在 goal 正文中原样命中：`grep -qF '首次落地率下降不超过 2 个百分点，worker rounds/task P50/P95 不增加超过 5%，回归和人工干预每 landed task 均不增加超过 1 个百分点' goals/GOAL-918-*.md && grep -qF '首次落地率下降不超过 2 个百分点，worker rounds/task P50/P95 不增加超过 5%' tasks/gap-goal918-guardrails-not-read-by-any-ac.md` 退出 0。 〔执行轮复核 2026-12-12：在本任务 worktree 根目录实跑，exit=0。〕
- [x] AC2 证明 13 条在域 AC 的 criterion 里护栏关键词零命中：第二节那段逐条解析 `criterion` / `expect` 的 node 读数（命令见 Evidence）复跑后仍打印 `{"acsScanned":13,"criterionHits":0,"expectHits":10}`；若某条 criterion 开始读护栏，计数变化即为本提案的失效信号。 〔执行轮复核 2026-12-12：复跑逐条解析（YAML 解析 13 条在域 AC 的 criterion/expect），打印 {"acsScanned":13,"criterionHits":0,"expectHits":10}，逐条明细见下方执行轮 Evidence。〕
- [x] AC3 第三节那条 criterion 可执行且能取假：生产载体上退出 1 并打印 `carrier has no guardrails block: only the benefit side of the exit condition is carried`；在临时目录 `<tmp>/.quay/throughput-ab.json` 放合规合成载体后于该目录跑同一程序退出 0；把 `firstLandingRate.candidate` 从 0.80 改成 0.75 后退出 1 并打印 `firstLandingRate: dropped 6.00pp > 2pp`。⛔ 不覆盖生产 `.quay/throughput-ab.json`。 〔执行轮复核 2026-12-12：生产载体 exit=1，reason 逐字命中；临时目录合规合成载体 exit=0 并打印 {"guardrails":"ok",...}；负控 candidate 0.80→0.75 exit=1。⚠️ 实读为 `firstLandingRate: dropped 5.00pp > 2pp`（0.80−0.75=0.05），本 AC 与提案第四节写的 `6.00pp` 是立案时的算术笔误；同一谓词在 0.81→0.75（真 6pp 降幅）上逐字打印 `firstLandingRate: dropped 6.00pp > 2pp`，两臂均已实跑，谓词行为与阈值未改。〕
- [x] AC4 与在飞任务不重复、且旧提案的前提已过期：贴出 `goalSufficiencyVerdict(GOAL-918, 13 ACs)=not-evaluated` 与 0-AC 负控 `insufficient` 两次读数，以及 round 3 / round 4 的 `sufficiency=insufficient（在域 AC 13 条）`。 〔执行轮复核 2026-12-12：`{"goal":"GOAL-918","inScope":13,"mechanicalVerdict":"not-evaluated"}` 与 0-AC 负控 `{"inScope":0,"negControl":"insufficient"}`；`.quay/goal-round.jsonl` round 3 (2026-12-11T19:38:14.319Z) / round 4 (19:50:48.977Z) 均为 `{"sufficiency":{"goal":"GOAL-918","verdict":"insufficient"}}`，reason 逐字 `sufficiency=insufficient（在域 AC 13 条）`。〕
- [x] AC5 未写 goal store：`git status --porcelain goals/` 为空，且本任务落地提交只含 `tasks/gap-goal918-guardrails-not-read-by-any-ac.md`。 〔执行轮复核 2026-12-12：`git status --porcelain goals/` 在本任务 worktree 与主检出均为空；本任务分支相对 develop 的差异只有 `tasks/gap-goal918-guardrails-not-read-by-any-ac.md`。〕

## DoD

人在本任务上作出决定并记录在 Resolution：**批准** ⇒ goal store 的真实载体（`quay goal show <新 AC> --json`）里出现第三节那条 criterion，且它在生产载体上的第一次实跑 exit 1、reason 逐字为 `carrier has no guardrails block: only the benefit side of the exit condition is carried`（护栏判据已就位而不假装通过）；**不批准** ⇒ Resolution 写明理由与替代方向（选项 b，或并入某条既有 AC）。两种终态下 `goals/` 都没有被本任务的执行者改动，GOAL/AC 状态一律不动。

## Touches

- tasks/gap-goal918-guardrails-not-read-by-any-ac.md

⛔ 无源码/测试文件：本任务的产品是**提案文本 + 判据干跑读数**，唯一改动是它自己的任务文件。让载体真的带出 `guardrails` 读数（改 `plugin/scripts/throughput-ab.ts` 或另立 producer）是批准之后另一条执行任务，不在本任务的 Touches 与范围之内。

## Dark Axis

该轴仍暗，理由：本任务只提案一条 goal 判据并干跑它，不改变生产代码、延迟、并发或资源行为；无 L_D / L_G 轴读数可采。

## Evidence（立案轮读数，2026-12-12）

```
# 1) 生产载体没有 guardrails 块
$ node -e "<第三节 criterion>"
carrier has no guardrails block: only the benefit side of the exit condition is carried
exit=1

# 2) 13 条在域 AC 的 criterion/expect 逐条解析
$ node -e '…逐条解析 goals/AC-95[7-9]|AC-96[0-8]|AC-970 的 criterion/expect，匹配 firstLanding|guardrail|护栏|workerRounds|roundsPerTask|humanIntervention|regression per…'
{"acsScanned":13,"criterionHits":0,"expectHits":10}

# 3) 机械充分性（不是「缺退出条件节」分支）
$ node --experimental-strip-types --input-type=module -e 'import { goalSufficiencyVerdict } from "./plugin/scripts/goal-driver.ts"; …'
inScope=13 mechanicalVerdict=not-evaluated
negControl(0 acs)=insufficient

# 4) 轮记录的 reason
round 3 2026-12-11T19:38:14.319Z  goal-sufficiency: {"sufficiency":{"goal":"GOAL-918","verdict":"insufficient"}} reason="sufficiency=insufficient（在域 AC 13 条）"
round 4 2026-12-11T19:50:48.977Z  同上

# 5) 载体 disclosing the unread stats
complexity.candidate.statsNotRead = ["workerMsP50","workerMsP95","retriesPerTaskP50","retriesPerTaskP95"]
complexity.candidate.reasonStatsNotRead = "this instrument reads the landing merge + landed task file only; it does not read the worker carriers, so these statistics are null (never 0)"
candidate.rows[*].workerMs = null, candidate.rows[*].retries = null
```

### 执行轮复核（2026-12-12，worker）

人已批准（见 Resolution）并在 goal store 写了 **AC-973**；执行者只复核 AC1–AC5，⛔ 未改 `goals/`。

```
# A) AC1 —— 逐字命中 goal 正文 + 本任务正文
$ grep -qF '首次落地率下降不超过 2 个百分点，worker rounds/task P50/P95 不增加超过 5%，回归和人工干预每 landed task 均不增加超过 1 个百分点' goals/GOAL-918-*.md && grep -qF '首次落地率下降不超过 2 个百分点，worker rounds/task P50/P95 不增加超过 5%' tasks/gap-goal918-guardrails-not-read-by-any-ac.md
exit=0

# B) AC2 —— 13 条在域 AC（AC-957..AC-968, AC-970）的 criterion/expect 逐条解析
{"acsScanned":13,"criterionHits":0,"expectHits":10}
{"id":"AC-957","criterionHit":false,"expectHit":true}
{"id":"AC-958","criterionHit":false,"expectHit":true}
{"id":"AC-959","criterionHit":false,"expectHit":true}
{"id":"AC-960","criterionHit":false,"expectHit":true}
{"id":"AC-961","criterionHit":false,"expectHit":true}
{"id":"AC-962","criterionHit":false,"expectHit":true}
{"id":"AC-963","criterionHit":false,"expectHit":true}
{"id":"AC-964","criterionHit":false,"expectHit":true}
{"id":"AC-965","criterionHit":false,"expectHit":true}
{"id":"AC-966","criterionHit":false,"expectHit":true}
{"id":"AC-967","criterionHit":false,"expectHit":false}
{"id":"AC-968","criterionHit":false,"expectHit":false}
{"id":"AC-970","criterionHit":false,"expectHit":false}

# C) AC3 —— 第三节 criterion 三态（⛔ 未覆盖生产 .quay/throughput-ab.json）
$ cd <主检出> && node -e "<第三节 criterion>"          # 生产载体（read only）
carrier has no guardrails block: only the benefit side of the exit condition is carried
exit=1

$ cd /tmp/ac2-guardrails/compliant && node -e "<第三节 criterion>"   # 合规合成载体
{"guardrails":"ok","window":{"start":"2026-12-10T23:00:00.000Z","end":"2026-12-11T19:49:17.509Z"}}
exit=0

$ cd /tmp/ac2-guardrails/neg1 && node -e "<第三节 criterion>"        # 负控：firstLandingRate.candidate 0.80→0.75
guardrails not satisfied: firstLandingRate: dropped 5.00pp > 2pp
exit=1

$ cd /tmp/ac2-guardrails/neg1b && node -e "<第三节 criterion>"       # 同一谓词：0.81→0.75（真 6pp 降幅）
guardrails not satisfied: firstLandingRate: dropped 6.00pp > 2pp
exit=1

# D) AC4 —— 机械充分性 + 轮记录
{"goal":"GOAL-918","inScope":13,"mechanicalVerdict":"not-evaluated"}
{"goal":"GOAL-918","inScope":0,"negControl":"insufficient"}
round 3 2026-12-11T19:38:14.319Z  goal-sufficiency: {"sufficiency":{"goal":"GOAL-918","verdict":"insufficient"}}  reason="sufficiency=insufficient（在域 AC 13 条）"
round 4 2026-12-11T19:50:48.977Z  同上

# E) AC5 —— goal store 未动
$ git -C <worktree> status --porcelain goals/     # 空
$ git -C <主检出>   status --porcelain goals/     # 空
$ git -C <worktree> diff --name-only develop...HEAD
tasks/gap-goal918-guardrails-not-read-by-any-ac.md

# F) 提案 §三 criterion 与 goal store 里 AC-973 的 criterion 逐字相同
{"id":"AC-973","status":"draft","goal":"GOAL-918","identicalToSection3":true}
```

**一处立案口径笔误（已在上表两臂实跑旁证，谓词与阈值未改）**：提案第四节负控 ② 写「`firstLandingRate.candidate` 0.80→0.75 ⇒ `dropped 6.00pp > 2pp`」，
但 0.80−0.75=0.05 即 5.00pp（实测逐字打印 `dropped 5.00pp`）。要逐字得到 `6.00pp` 需 0.81→0.75，该臂也已实跑并逐字命中。
两臂都 exit 1 且都点名 `firstLandingRate`，判据的「越线即失败」行为不受影响；此处记录差异而**不**修改阈值或 AC 文本。

## Resolution

**2026-12-12 — 人（本会话）裁定：批准（选项 a：新增 goal AC）。**

- 新 criterion 已写进 goal store：**AC-973**（`goals/AC-973-…md`，status `draft`，由 goal-driver triage 激活；提交 `7f6242d4f`）。
- 编号说明：提案正文里的“暂称 AC-971”已被另一条（主指标载体新鲜度）于 2026-12-12 占用，故按现有序列分配 **AC-973**；AC-972 是主指标周期产出者，与本条不重叠。
- 本任务现在只需执行者复核 AC1–AC5 并勾选；⛔ 执行者不得再改 `goals/`（AC5 仍然有效）。
- AC-973 在生产载体上的首次实跑读数（本会话干跑，逐字）：exit 1 — `carrier has no guardrails block: only the benefit side of the exit condition is carried`。这是**正确的初始态**：判据已就位，等载体带上 `guardrails` 块才转绿；⛔ 不得补 0 或放宽阈值换绿。
