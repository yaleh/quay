---
id: gap-goal920-exit-condition1-task-landing-linkage-uncovered
title: GOAL-920 充分性 insufficient 跨整轮未变：退出条件①的「均由对应任务落地，并由 Provider ABI
  任务状态与可复核产物关联」在域五条 AC 零读数——无一条读 tasks/*.md 或 goal_ac，AC-989 已 achieved 而
  map-reduce 组件仍 ready ⇒ 提 option (a)：新加一条 AC（候选 AC-996）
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

**结论｜本任务提的是 option (a)：给 GOAL-920 加**一条**新 AC（候选 AC-996），把退出条件①的后半句——「均由对应任务落地，并由 Provider ABI 任务状态与可复核产物关联」——变成每轮可跑、且每条都能取假的读数：生产载体须为【退出条件①逐字点名的七个组件】各声明一条 `{taskId, artifacts[]}`；判据拿这份自报表去跟两个**独立**来源交叉读——`tasks/*.md` 的 Provider ABI frontmatter（`status`、顶层 `goal_ac`）与 `goals/` 里该 AC 的 `goal:` 字段——并要求声明的可复核产物在盘上非空。⛔ 不改退出条件文本（这句话没有要求超出本目标的东西）；⛔ 本任务不写 goal store、⛔ 不翻任何 GOAL/AC 状态、⛔ 不建 AC。**

**触发读数（本任务生成轮当场取，逐字）**

```
.quay/goal-sufficiency-followup.json  entries["GOAL-920"] =
  { key: "1b706a54e6cef267ed2519e754c9447b9eefc8a6ad7f1fbb1c36b4638d3606ce",
    since: "2026-12-18T01:08:15.753Z",
    filedAt: "2026-12-18T01:29:01.051Z" }   ← filedAt 由本次 spawn 写入

.quay/goal-round.jsonl 最后一轮 (ts=2026-12-18T01:29:36.639Z) 的 fact 逐字：
  {"name":"goal-sufficiency","value":{"sufficiency":{"goal":"GOAL-920","verdict":"insufficient"}},
   "state":"verified","reason":"sufficiency=insufficient（在域 AC 5 条）"}
```

负控制（同一抽取谓词，证明它不是恒读 `insufficient`）：全量 `goal-sufficiency` fact 按 goal/verdict 分组 =
`GOAL-918/covered` **167** / `GOAL-920/insufficient` **101**（共 268 条）。

**在域 AC 集合（直接量，不是轮首快照）**

```
$ grep -l '^goal: GOAL-920' goals/AC-*.md
goals/AC-989-quay-task-extraction-and-full-history-report-production-carr.md
goals/AC-990-goal-920-的报告载体必须由-机制-周期产出-tracked-probe-规格与质量驱动例程表真正指向-repor.md
goals/AC-991-goal-920-的报告载体必须由周期机制刷新-载体须声明-refreshintervalminutes-且-gener.md
goals/AC-993-goal-920-的报告载体必须证明-可复用的-section-level-语义抽取-真实发生-hit-0-且分节口径闭.md
goals/AC-994-goal-920-cold-start-warmup-carrier-multi-workspace-resumable.md
⇒ 5 条 {AC-989, AC-990, AC-991, AC-993, AC-994}，与末轮 `reason=在域 AC 5 条` 一致。
```

### 一、未被覆盖的那句话（逐字）

`goals/GOAL-920-quay-task-semantic-extraction-and-full-history-reporting.md:30`，`## 退出条件` 第 1 条逐字：

> 1. Quay 的 canonical section contract、section-level semantic cache、全量 dirty maintenance、冻结全历史 report run、递归 map-reduce、持久 run 状态和 Web UI **均由对应任务落地，并由 Provider ABI 任务状态与可复核产物关联**。

未覆盖的是加粗那半句，它有两个并列要求，**在域五条 AC 对两者都是零读数**：
- **（i）落地面**：七个具名组件各自「由对应任务落地」——即该组件有一个自己的任务，且该任务已达 `done`；
- **（ii）关联面**：落地与本目标之间「由 Provider ABI 任务状态与可复核产物关联」——即那条任务带顶层 `goal_ac`（goal-driver 唯一的关联读取路径）、该 AC 属于 GOAL-920，且组件有可复核产物。

### 二、零覆盖计数（谓词 × 五条在域 AC）+ 负控制

```
谓词                       AC-989 AC-990 AC-991 AC-993 AC-994 | 负控制 AC-178 / AC-207 / AC-190
tasks/                        0      0      0      0      0   |   3 / 4 / 1
goal_ac                       0      0      0      0      0   |   5 / 1 / 6
status: done                  0      0      0      0      0   |   0 / 0 / 0
均由对应任务落地               0      0      0      0      0   |   0 / 0 / 0
Provider ABI                  0      0      0      0      0   |   0 / 0 / 0
subsystems                    0      0      0      0      0   |   0 / 0 / 0
taskId                        0      0      0      0      0   |   0 / 0 / 0
artifacts                     0      0      0      0      0   |   0 / 0 / 0
canonicalSectionContract      0      0      0      0      0   |   0 / 0 / 0
semanticCache                 0      0      0      0      0   |   0 / 0 / 0
mapReduce                     0      0      0      0      0   |   0 / 0 / 0
```

**负控制不是空话**：`tasks/` 在 AC-178 命中 3 行、AC-207 命中 4 行、AC-190 命中 1 行；`goal_ac` 在三条
分别命中 5/1/6 行。逐字样本（`goals/AC-178-task-goal-linkage.md`）：

```
8:  n="$(grep -l '^goal_ac:' tasks/*.md | wc -l)"
9:  test "$n" -ge 3 || { echo "CAUSE=too-few-goal-linked-tasks — tasks/*.md 顶层声明 goal_ac: 的文件数 n=$n < 3" >&2; exit 1; }
19:**判据（能取假）**：至少 3 个 `tasks/*.md` 在 frontmatter 顶层声明 `goal_ac:`。
```

⇒ **同一谓词在别处非零、在五条在域 AC 上全零**，所以「零」是真实缺席，不是谓词写坏（硬规则 2 两半都做了）。

### 三、为什么现有五条 AC 都不覆盖它

1. **五条判据只读两类自产面**：`.quay/report-goal-920.json` / `.quay/report-goal-920-coldstart.json`（报告管线自己写的运行载体）与 `plugin/probes/report-refresh.md`（产物规格）。**没有一条读 `tasks/*.md`**（上表 `tasks/` 列全 0）⇒ 「均由对应任务落地」这一维**从未被任何判据触碰**；`goal_ac` 列全 0 ⇒ 关联面同样零执行。
2. **反证不是推断，是同一天的状态事实**：`AC-989` 的 statusLog 有 `2026-12-16T19:30:01.573Z active → achieved（I2: criterion pass）`，而退出条件①点名的「递归 map-reduce」组件任务 `gap-quay-report-claude-map-reduce-execution` **今天仍 `status: ready`**。⇒ 本目标的 AC 集合能在一个具名组件**尚未落地**时把「完整报告」判绿；退出条件①的落地面在判据层是零执行。
3. **七个槽位的 live 读数（本任务当场取）**：

```
$ for id in …; do awk '/^status:/{s=$2} /^goal_ac:/{g=$2} END{…}' tasks/$id.md; done
gap-quay-semantic-section-contract-cache      status=done   goal_ac=(none)     ← canonical section contract + semantic cache
gap-quay-task-semantic-maintenance-routine    status=done   goal_ac=(none)     ← 全量 dirty maintenance
gap-quay-full-history-report-generation       status=done   goal_ac=(none)     ← 冻结全历史 report run + 持久 run 状态
gap-quay-report-claude-map-reduce-execution   status=ready  goal_ac=(none)     ← 递归 map-reduce（未落地）
gap-quay-semantic-warmup-continuous-drain     status=ready  goal_ac=(none)
gap-quay-multi-workspace-warmup-coordinator   status=todo   goal_ac=(none)
gap-quay-report-webui-delivery                status=done   goal_ac=AC-989    ← Web UI
```

七个组件槽里**只有 Web UI 一条**同时满足「done + 有顶层 `goal_ac`」；三条 done 但 `goal_ac=(none)`（在 driver 眼里不存在），一条 ready（未落地）。
4. **`extra.goal: GOAL-920` 不是关联**：`gap-quay-report-claude-map-reduce-execution` 的 frontmatter 有 `extra.goal: GOAL-920`，但 goal-driver 的唯一关联读取路径是**顶层 `goal_ac`**（`plugin/scripts/goal-driver.ts:66` 的 G7 头注释；`:1399` `const allAssociated = taskFacts.filter((t) => t.goalAc === id)`，`:1400` 注释「关联任务 = 所有 goal_ac==id 的任务」）⇒ 嵌套字段对缺口计算不可见。这正说明「关联」是**有且只有一种写法**的可机械判定量，值得单独立判据。
5. **载体今天没有任何落地面**：`.quay/report-goal-920.json` 顶层键实测 =
   `schema,goal,generatedAt,runId,reportId,evaluated,reason,refreshIntervalMinutes,maintenance,report,delivery`（`d.subsystems === undefined`）。`maintenance` 只讲 section 计数，`report`/`delivery` 只讲报告与三面读取，**没有一处把组件绑到任务或产物**。

### 四、候选 AC-996（逐字，逐字干跑过的同一份文本）

`id: AC-996`（AC-995 已被同族在飞提案 `gap-goal920-exit-condition5-rubric-evidence-and-recoverable-run-uncovered` 占用为候选；仓内现最高为 AC-994）

`criterion`（md5 `1c3a055896f75b88d73ed637d97a4242`，本任务 13 臂干跑用的就是这一份文件）：

```bash
node -e "
const fs=require('fs');
const CARRIER='.quay/report-goal-920.json';
let d;try{d=JSON.parse(fs.readFileSync(CARRIER,'utf8'))}catch(e){console.error('carrier not evaluated — unreadable report carrier '+CARRIER+': '+e.message);process.exit(3)}
const S=d&&d.subsystems;
if(!S||typeof S!=='object'||Array.isArray(S)){console.error('carrier not evaluated — '+CARRIER+' declares no subsystems block, so GOAL-920 exit condition 1 (each named subsystem landed by its corresponding task and tied through Provider ABI task status plus a reviewable artifact) has no reading to evaluate');process.exit(3)}
const NEED=['canonicalSectionContract','semanticCache','dirtyMaintenance','frozenReportRun','mapReduce','persistentRunState','webUi'];
const ne=[],bad=[];
const fmOf=(p)=>{let t;try{t=fs.readFileSync(p,'utf8')}catch(e){return null}const parts=t.split('---');return parts.length>2?parts[1]:''};
for(const k of NEED){
  const e=S[k];
  if(!e||typeof e!=='object'||Array.isArray(e)){ne.push('subsystems.'+k+' absent => that named subsystem carries no ABI linkage');continue}
  const id=typeof e.taskId==='string'?e.taskId.trim():'';
  if(id===''){ne.push('subsystems.'+k+'.taskId absent => no Provider ABI task is named for that subsystem');continue}
  const fm=fmOf('tasks/'+id+'.md');
  if(fm===null){bad.push('subsystems.'+k+' names task '+id+' but tasks/'+id+'.md is unreadable => that is not a Provider ABI task');continue}
  const sm=/^status:[ ]*(\S+)/m.exec(fm);
  const st=sm?sm[1]:'';
  if(st!=='done')bad.push('subsystems.'+k+' linked task '+id+' is status='+JSON.stringify(st)+' in the Provider ABI; exit condition 1 requires each named subsystem be landed by its corresponding task');
  const gm=/^goal_ac:[ ]*(\S+)/m.exec(fm);
  if(!gm){bad.push('subsystems.'+k+' linked task '+id+' carries no top-level goal_ac => its landing is not tied to any GOAL-920 criterion (goal-driver reads goal_ac only)')}
  else{
    const ac=gm[1];
    let hit=null;
    try{for(const f of fs.readdirSync('goals')){if(f.indexOf(ac+'-')===0){hit='goals/'+f;break}}}catch(e){hit=null}
    if(!hit)bad.push('subsystems.'+k+'.goal_ac='+ac+' names no criterion file under goals/');
    else{const rm=/^goal:[ ]*(\S+)/m.exec(fmOf(hit)||'');const g=rm?rm[1]:'';if(g!=='GOAL-920')bad.push('subsystems.'+k+'.goal_ac='+ac+' belongs to goal '+JSON.stringify(g)+', not GOAL-920')}
  }
  const arts=Array.isArray(e.artifacts)?e.artifacts:[];
  if(arts.length===0)bad.push('subsystems.'+k+' declares no reviewable artifact');
  for(const a of arts){
    let sz=-1;try{sz=fs.statSync(a).size}catch(err){sz=-1}
    if(!(sz>0))bad.push('subsystems.'+k+' artifact '+JSON.stringify(a)+' is missing or empty => not a reviewable artifact');
  }
}
if(ne.length){console.error('carrier not evaluated — '+ne.join(' | '));process.exit(3)}
if(bad.length){console.error('linked subsystems do not satisfy GOAL-920 exit condition 1 — '+bad.join(' | '));process.exit(1)}
console.log(JSON.stringify({subsystems:NEED,linked:NEED.map(function(k){return k+'='+S[k].taskId})}))
"
```

`expect`（逐字，中文）：载体 `.quay/report-goal-920.json` 的 `subsystems` 必须为退出条件①逐字点名的七个组件（`canonicalSectionContract` / `semanticCache` / `dirtyMaintenance` / `frozenReportRun` / `mapReduce` / `persistentRunState` / `webUi`）各声明 `taskId` 与 `artifacts[]`；每一个 `taskId` 必须在 Provider ABI 里存在且 `status: done`，必须带顶层 `goal_ac`、该 AC 必须属于 GOAL-920，且声明的产物必须在盘上存在且非空。退出 0 意味着这七条落地面与关联面都从**两个独立来源**（载体自报 × 任务 frontmatter/goals/ 文件系统）逐条对上；退出 3 意味着载体或 `subsystems` 声明缺席（not-evaluated，⛔ 不是 pass），退出 1 意味着声明在场但与其所指对象不符（逐条具名成因写 stderr）。

**判据用三态而不是布尔**（硬规则 3b）：`exit 3` = 载体没有 `subsystems` 块 / 某槽位缺 `taskId`（**未评估**，与「合格」不同形）；`exit 1` = 声明完整但交叉读不符（**失败**）；`exit 0` = 全七条对上。今日真仓根实跑 ⇒ **exit 3**（载体无 `subsystems` 键），⛔ 不被读成 pass。

### 五、为什么这个提案覆盖它（覆盖面与可假性）

- **（i）落地面对上了**：每条 `taskId` 的 frontmatter `status` 必须 `done` ⇒ 「均由对应任务落地」有了逐槽读数；`mapReduce` 槽今天指向的 `gap-quay-report-claude-map-reduce-execution` 是 `ready` ⇒ 判据今天即红（下节 live 读数）。
- **（ii）关联面对上了**：`goal_ac` 必须存在、必须解析到 `goals/` 下一个真实判据文件、该文件的 `goal:` 必须等于 `GOAL-920`。三者缺一即红，正是「由 Provider ABI 任务状态与可复核产物关联」的机械形态；用的是 driver 自己的读取路径（顶层 `goal_ac`），不发明第二种关联写法。
- **（iii）可复核产物对上了**：`artifacts[]` 非空且每个路径在盘上 `size>0`。⇒ 「可复核产物」不是自报字符串。
- **可假性不是声明，是十三个臂当场跑出来的**（同一份 criterion 文件，md5 `1c3a0558…`）：

```
A 载体缺失                                → exit 3  (not-evaluated)
B 载体在但无 subsystems 块                → exit 3  (not-evaluated)
C 七槽缺其一（mapReduce 键缺席）           → exit 3  (not-evaluated)
C2 某槽 taskId 为空串                     → exit 3  (not-evaluated)
D 指向任务 status=ready                   → exit 1  (未落地)
D2 taskId 指向不存在的任务文件             → exit 1
E done 任务但无顶层 goal_ac               → exit 1  (关联面缺席)
F goal_ac 指向 goals/ 下不存在的判据       → exit 1
G goal_ac 指向 GOAL-918 的判据             → exit 1
H 声明的产物路径不存在                     → exit 1
H2 产物存在但 0 字节                       → exit 1
H3 artifacts 列表为空                      → exit 1
I 七槽全部 done+linked+产物非空            → exit 0  (green)
J green 变异：把 t-frozen 改回 todo        → exit 1  (green 非空转，反证不 vacuous)
```

⇒ 4 个 not-evaluated 臂、8 个 red 臂、1 个 green 臂 + 1 个 green 变异臂，**没有一个臂与预期不符**。

**live 读数（把七槽按今天真实映射投影后实跑，不是假想）**：

```
$ cd <live-projection with real tasks/goals/packages/plugin symlinked> && bash criterion.txt
linked subsystems do not satisfy GOAL-920 exit condition 1 —
  subsystems.canonicalSectionContract linked task gap-quay-semantic-section-contract-cache carries no top-level goal_ac … |
  subsystems.semanticCache ... carries no top-level goal_ac … |
  subsystems.dirtyMaintenance ... carries no top-level goal_ac … |
  subsystems.frozenReportRun ... carries no top-level goal_ac … |
  subsystems.mapReduce linked task gap-quay-report-claude-map-reduce-execution is status="ready" … |
  subsystems.mapReduce ... carries no top-level goal_ac … |
  subsystems.persistentRunState ... carries no top-level goal_ac …
EXIT=1
```

⇒ 判据在**今天的生产读面上**就是红的，且成因逐条具名（5 个组件未关联 + 1 个组件未落地）。这不是「等实现才变红」的占位判据。

**它不证明什么**（诚实边界）：它证明「七槽各有 done 且关联的任务 + 一个非空产物」，**不证明**该产物就是该组件的实现本体（自报表 + 存在性检查的固有上限）。这条边界写在判据的失败信息里，不假装更强。

### 六、为什么不是 option (b)（不改退出条件文本）

退出条件①这半句不是「要求超出本目标」的条款，它恰恰是**关闭本目标的必要条件**：删掉它，「Quay 的 canonical section contract / semantic cache / dirty maintenance / frozen report run / map-reduce / run 状态 / Web UI 都由任务落地并关联」就退化为注释，本目标可以在一个具名组件（今天的 map-reduce）**尚未落地**时被判达成——第三节第 2 点就是这个反证的同日事实。⇒ 该补的是**覆盖**，不是措辞。

### 七、本任务不越界：仍未覆盖的（按「只提一条」纪律不重复提）

- 退出条件②后半（旧报告保留并标 stale、不得混用 contract/canonicalization/model namespace）→ 在飞 `gap-goal920-exit-condition2-stale-retention-namespace-mixing-uncovered`（needs-human，候选 AC）。
- 退出条件③后半（失败/取消/未评估 usage/deferred 四态独立可读）→ 在飞 `gap-goal920-exit-condition3-four-states-have-no-goal-level-reading`（needs-human，候选 AC-992）。
- 退出条件④（replay fixtures 覆盖 citation/sourceHash/snapshot/tombstone/锁回收/增量命中）→ 在飞 `gap-goal920-exit-condition4-replay-mechanical-checks-uncovered`（needs-human，候选用 id 已被占用）。
- 退出条件⑤的「可恢复运行」与「独立语义 rubric 证据」及其否定面 → 在飞 `gap-goal920-exit-condition5-rubric-evidence-and-recoverable-run-uncovered`（needs-human，候选 AC-995）。
- 退出条件⑥（latest 只由完整覆盖且 verified 的报告更新）目前由 AC-994 的 `expect` 覆盖在 cold-start 语境；退出条件⑦的否定面同属第五条在飞提案。**本提案只收退出条件①这半句。**

<!-- dedup-ref --> 关联但不重复：上述四条同族提案各自收的是退出条件②/③/④/⑤，本条收的是①；机制不同（本条读 Provider ABI 的 `tasks/*.md` frontmatter + `goals/` 文件系统，那四条读的是 `.quay/report-goal-920*.json` 与 run manifest），判据对象不同（任务落地/关联 vs 报告属性），不构成重复立案。⛔ 本条也不与 `gap-ac991-report-refresh-producer-not-on-production-surface`（done）重复：那条修的是产出者未到达生产面，本条读的是七个组件与任务的关联面。

## Needs-Human

阻碍原因：GOAL-920 充分性 `insufficient`（在域 AC 5 条，退出条件①的「均由对应任务落地，并由 Provider ABI 任务状态与可复核产物关联」零覆盖）。

要人裁定的三件事：① 采纳 / 驳回候选 AC-996（`id`、`criterion`、`expect` 三处可改）；② 若驳回，须同时给出「退出条件①这半句改措辞」或「该条款由哪条 AC 承接」的裁定——否则本目标会继续停在 `insufficient`；③ 采纳后由人（或 `quay goal` CLI）创建并激活该 AC：本任务 ⛔ 不写 goal store、⛔ 不翻任何状态。**另需人知晓**：判据一旦生效，会把七槽的 `goal_ac` 关联变成达成条件，现存的 3 条 done 组件任务（`gap-quay-semantic-section-contract-cache` / `gap-quay-task-semantic-maintenance-routine` / `gap-quay-full-history-report-generation`）需要补顶层 `goal_ac`——这是纯记账面改动，归后续实现任务，⛔ 本任务不动它们。

## AC

- [x] AC1｜**触发读数在场且带负控制。** §「触发读数」逐字贴 `.quay/goal-sufficiency-followup.json` 的三值（key / since / filedAt）与 `.quay/goal-round.jsonl` 末轮（`ts=2026-12-18T01:29:36.639Z`）的 `goal-sufficiency` fact；负控制贴全量分组 `GOAL-918/covered 167` vs `GOAL-920/insufficient 101`。
- [x] AC2｜**未覆盖的那句话逐字在场；零覆盖有计数、有负控制非零。** 第一节逐字引用 `goals/GOAL-920-…md:30` 的退出条件①并点名未覆盖的「均由对应任务落地，并由 Provider ABI 任务状态与可复核产物关联」；第二节贴 11 谓词 × 5 条在域 AC 的计数表 + AC-178/AC-207/AC-190 三列负控制（`tasks/`=3/4/1、`goal_ac`=5/1/6）与逐字命中样本。
- [x] AC3｜**反证是同日的状态事实，不是叙述。** 第三节第 2 点给出 AC-989 的 `2026-12-16T19:30:01.573Z active→achieved` 与 `gap-quay-report-claude-map-reduce-execution` 今天 `status: ready` 的并存；第 3 点给出七槽 live 表；第 4 点给出 `goal-driver.ts:66/:1399/:1400` 只读顶层 `goal_ac`；第 5 点给出载体顶层键实测（`d.subsystems === undefined`）。
- [x] AC4｜**候选 criterion 十三臂当场干跑，且干跑用的就是提案里那一份文本。** 第四节 criterion 文件 md5 `1c3a055896f75b88d73ed637d97a4242`；第五节的 13 臂（A/B/C/C2 not-evaluated，D/D2/E/F/G/H/H2/H3 red，I green，J green 变异）全部与预期一致；live 投影实跑 exit 1 且成因逐条具名。
- [x] AC5｜**不改任何状态。** 本任务未写 goal store、未新增/修改 `goals/*.md`、未翻任何 GOAL/AC 状态；除本任务文件外未改 `tasks/*.md`。

## DoD

一条可被人直接采纳或驳回的 AC 提案：含逐字 criterion（第四节）、零覆盖计数与负控制（第二节）、同日反证与七槽 live 读数（第三节）、13 臂 + live 投影干跑读数（第五节）。采纳后由人创建并激活 AC-996，再由实现方把 `subsystems` 投影加进 `packages/quay/src/report/report-service.ts` 的 `buildGoalCarrier`（`:667`）并为三个 done 组件任务补顶层 `goal_ac`（⛔ 本任务不实现）。若人驳回，须同时给出「退出条件①这半句改措辞」或「该条款由哪条 AC 承接」的裁定，否则本目标会继续停在 `insufficient`。

## Evidence

- **E1 触发读数**：见「触发读数」块（key/since/filedAt 三值逐字；末轮 fact 逐字）。
- **E2 负控制**：`goal-sufficiency` fact 分组 = `GOAL-918/covered 167`、`GOAL-920/insufficient 101`（脚本：解析 `.quay/goal-round.jsonl` 全部行 → 取 facts 中 `name==='goal-sufficiency'` → 按 `value.sufficiency.goal/verdict` 计数）。
- **E3 在域 AC 集合**：`grep -l '^goal: GOAL-920' goals/AC-*.md` → 5 个文件（逐字列于上文）。
- **E4 零覆盖计数 + 负控制**：11 谓词 × 5 在域 AC 全 0；同谓词对 AC-178/AC-207/AC-190 = `tasks/`3/4/1、`goal_ac`5/1/6、`status: done`0/0/0。逐字命中样本已贴。
- **E5 七槽 live 表 + 载体键**：`awk` 读 7 个组件任务 frontmatter（上文表）；`.quay/report-goal-920.json` 顶层键 11 个，`d.subsystems === undefined`；`generatedAt=2026-12-17T19:30:23.955Z`、`refreshIntervalMinutes=720`。
- **E6 criterion 干跑**：criterion 文件 `/tmp/goal920-ac/criterion.txt`，md5 `1c3a055896f75b88d73ed637d97a4242`；harness `/tmp/goal920-ac/run-arms.sh` 逐臂建 fixture 目录并跑同一份文件；13 臂结果见第五节（4×exit 3、8×exit 1、1×exit 0、1×green 变异 exit 1）。
- **E7 live 投影**：`/tmp/goal920-ac/live-projection`（真仓 `tasks/`、`goals/`、`packages/`、`plugin/` 软链 + 载体注入今天真实七槽映射）实跑 ⇒ `EXIT=1`，stderr 逐条点名 5 个未关联 + 1 个未落地。
- **E8 不改状态**：本任务只新增 `tasks/gap-goal920-exit-condition1-task-landing-linkage-uncovered.md` 一个文件；`goals/` 零改动。

## Touches

- tasks/gap-goal920-exit-condition1-task-landing-linkage-uncovered.md

⛔ 无测试文件、⛔ 不新增 `plugin/scripts/*`：本任务无代码路径（产物是提案文本与 13 臂干跑读数），其读数是 criterion 各臂当场干跑，不进套件（同族先例 `gap-goal920-exit-condition2-…` / `-exit-condition3-…` / `-exit-condition4-…` / `-exit-condition5-…` 四条 `goal-sufficiency` 提案任务，其 Touches 同为自我单条）。⛔ 不改 `goals/*.md`：本任务不写 goal store，采纳与否是人。实现落点已在第四节与 DoD 点名（`packages/quay/src/report/report-service.ts:667` 的 `buildGoalCarrier` + 三条 done 组件任务的 frontmatter `goal_ac`），归后续实现任务。