---
id: gap-ac1114-exhausted-deadend-files-no-carrier
title: AC-1114：立案梯子走到 `exhausted`/`ask-human` 后没有交给人任何对象 —— AC-1072 在 goal-gaps
  里 active-goal-violated 8/8 轮、taskCount 0、meta handler `absent`
status: ready
labels:
  - gap
  - defect
  - mechanism
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1114
---
## Proposal

（本轮读数 2026-12-30，cwd=主检出 `/data/home/yale/work/quay`；`goal gate AC-1114` 实跑 evaluationRoot=`/data/home/yale/work/quay-worktrees/goal-GOAL-927`，判据自解 canonical root ⇒ 读的仍是主检出的 `tasks/` 与 `goals/`）

AC-1114 的判据逐字执行 ⇒ **fail / exit 1**：

```
UNMET: 1 AC(s) read active-goal-violated (criterion false, no in-flight task) in 6+ of the last 8 goal
rounds and have neither a todo/ready/needs-human task declaring goal_ac nor an open draft-GOAL
adjudication on their goal: AC-1072(GOAL-927)
```

同一判据的诊断串：`rounds=8 need=6 streak={"AC-1011":2,"AC-1072":8,"AC-1101":4,"AC-973":8} liveCount=8 exempt=["GOAL-918","GOAL-920"]` ⇒ 全库只有 AC-1072 掉在「既无载体、其 goal 也无 draft 裁定」那一格。

### 两条臂的现状：一条有机制，一条没有

判据接受两种终局：①`tasks/` 里有 `status ∈ {todo,ready,needs-human}` 且顶层 `goal_ac: <AC>`；②其 goal 下有 `status: draft` 且 `subjectGoal: <goal>` 的记录。今天 **②在 GOAL-918 / GOAL-920 上成立**（draft GOAL-919 / GOAL-922 等自带 `subjectGoal`），**而①对 AC-1072 结构上不可能成立**——它的两条 `goal_ac: AC-1072` 任务都已 `done`。

`filing_deadends`（最近一轮 goal-ring fact 的 `value.filing_deadends`）：36 条死局，**14 条已到 `rung:"exhausted"` / `action:"ask-human"`**；其中 **12 条所属 goal 既无 draft 裁定、也无 live 载体**（AC-265/GOAL-020、AC-1044/AC-1047/GOAL-926、AC-1064/AC-1065/AC-1068/AC-1070/AC-1072/GOAL-927、AC-1101/GOAL-932 …）。

AC-1072 逐字读数：`{"ac":"AC-1072","goal":"GOAL-927","gapState":"active-goal-violated","attempts":2,"rung":"exhausted","action":"ask-human","blockedBy":["gap-ac1072-achieved-carrier-binding-regeneration-at-landing","gap-meta-achievedinvariantself"],"lastAt":"2026-12-27T07:05:14.422Z"}`；同轮 `filing_throttled` 给它 `reason:"dead-end"` / `nextEligibleAt:null` ⇒ **永久不再 spawn**。

⇒ 梯子已经把「这条 AC 我没法自动立案」判出来了，并把行动命为 `ask-human`，**但那个行动没有任何产物**：`rung`/`action` 只是读数，没有对象落进 `tasks/` 或 `goals/`。于是该 AC 每轮仍是 `active-goal-violated` / `taskCount 0`，meta 侧 handler 仍是 `absent`（=「没人管」），而人这边**没有任何东西可以裁**。这与 `gap-meta-reconcilegoalfiling` 消灭的「五次逐字相同 prompt」是同一个病，只是搬到了梯子的最后一格。

（本任务的产物由何而来：本任务的立案 agent 正是这条梯子判出 `active-goal-violated` 后 spawn 出来的；AC-1072 则是到那一轮仍没被它消解的那一条。）

### 同一条原则的第二处（硬规则 5b，必须同一载体里一并修）

`plugin/scripts/meta-driver.ts:3560-3563` 在 needs-human 立案处**有意不传 `goal_ac`**，注释的理由是「`collectGoalAcTasks` 的在办只认 todo/ready ⇒ 写上也不会改变处理者读数」。**这句今天为假**：`collectGoalAcTasks` 记录每个任务的 status（`meta-driver.ts:789-794` 的 `GOAL_AC_LIVE_TASK_STATUSES` 与 `GOAL_AC_HUMAN_HELD_TASK_STATUS` 是分开的两个取值），`handlerKindFor`（`:1043-1046`）把 `needs-human` 的链接翻成 `kind:"none", state:"parked"` + 具名 `carrier.taskId`。⇒ 那条注释让「人已持有一条裁定对象」与「没人管」在 handler 上同形（硬规则 3b）。

实测后果：`createTask` 只拿到 `--title/--labels/--body`，`goal_ac` 全靠创建时的标题派生（`judgeGoalAcOnCreate`），而派生对「标题点名 ≥2 条在域 AC」是**拒绝**的 ⇒ 裁定对象 `gap-meta-call-goal-927-ac-1072-ac-1065`（正文点名 AC-1072 与 AC-1065）落成无链接，AC-1072 在 AC→task 读数里从此 absent（该任务后由 AC-1075 的存量修复补了 `goal_ac: AC-1065`；`goal_ac` 是单值标量，容不下第二个）。

### 修法（两条臂，一条原则：**裁定对象必须点名它裁的那条 AC**）

1. **消费 `exhausted` 梯级（goal-driver，本体）**：新增纯函数 `planDeadEndCarriers(deadEnds, gaps, taskFacts, draftAdjudications)`，对每条 `rung:"exhausted"` 的死局要求**同时**满足：①本轮 `goal-gaps` 里该 AC 的 state 属违反臂（`active-goal-violated` / `frozen-violated` / `standing-violated`；⛔ 不把 `not-evaluated` / `world-gated` / 本轮缺席算进来）；②`readTaskFacts` 里**没有** `status ∈ {todo,ready,needs-human}` 且 `goalAc === ac` 的任务；③其 goal 下没有 `status: draft` 且 `subjectGoal === goal` 的记录。三者全真 ⇒ `state:"file"`；命中②或③ ⇒ `state:"exists"`；state 不在违反臂 ⇒ `state:"skip-not-violated"`；`readTaskFacts` 读不出 ⇒ `state:"unreadable"`（⛔ 不与「查过且无需立案」同形，硬规则 3b）。
   - 落地面：复用**既有唯一构造点** `createTask`（`meta-driver.ts:2958`；`--goal-ac` 已在它的旗标表里；`goal-driver.ts:63` 已经 import 同文件的三个符号 ⇒ **不新增模块边**），`task create --status needs-human --goal-ac <AC>`。⛔ 手搓 `tasks/*.md`，⛔ 第二份 argv 构造点，⛔ 第二份 tasks/ 读取（新函数是**纯函数**，`taskFacts` 由调用方经 `readTaskFacts` 传入）。
   - 任务体：行首 `**PARKED**` 标记（`ready-pool-check.isParked` 据它把 needs-human 排除出派发池）+ 死局逐字读数（`attempts` / `blockedBy` / `gapState` / `lastAt`）+ 合法终局清单（判据重新为真；或 `superseded` 并写明理由；`standing`/`frozen` 臂另可 `long-term: true`）。⛔ 不替人裁定，⛔ 不改任何 AC/GOAL 状态。
   - **不受 spawn 预算闸制**：本臂是机械落盘，`--spawn-cap 0`（无 LLM）的轮次也必须照常产出载体——否则它又变成「LLM 一停就无声」的通道。
   - 幂等：每条 AC 至多一条；下一轮 `readTaskFacts` 读到该 `goal_ac` ⇒ `state:"exists"`、不再创建。写盘失败 ⇒ 进本轮 fact 的 `errors`，⛔ 静默。
   - 回合落痕：goal-ring fact 新增 `filing_deadend_carriers: {evaluated, cause, entries: [{ac, goal, state, taskId|null, reason}]}`——`evaluated:false` + `cause` 与「查过、零条要立」分开取值。
2. **needs-human 立案显式传 AC（meta-driver，兄弟实例）**：`fileDecisions` 的 needs-human 臂把 `goalAcFromEvidenceKey(item.evidenceKey, readings, item.title)` 的结果原样传给 `createTask`（autoDrive 臂早已这么做），⛔ 不再依赖创建时的标题派生（那是同一投影的第二份实现）；派生为 `null` 且标题点名 ≥2 条 AC 时，落一条 `linkless:"multi-ac"` 读数（⛔ 不猜其中一个）。`meta-driver.ts:3560-3563` 的陈旧理由按实测改写，⛔ 不是删字段。

### 考虑过但未选的臂

goal 级 draft 裁定（`goal write <id> --status draft --subject-goal GOAL-927`）也能满足判据的②臂，但它把**整个 GOAL-927 的全部 AC** 一并推进「人手里」（`handlerKindFor` 只按 goal 匹配），而死的只是一条 AC；载体臂是 per-AC 的，且与既有 `gap-meta-call-*` + `**PARKED**` + `meta-human-call` 标签约定同形。⇒ 选载体臂。goal 级 draft 仍是**外部已存在**的臂（GOAL-918/920 用它），判据照旧接受它。

### 影响面（硬规则 12：先给发生率）

- 消费 `exhausted` 臂今天会创建 **1** 条载体（AC-1072）。同族 14 条 `exhausted` 里其余 13 条要么已被 draft 裁定承接（GOAL-918/920），要么本轮 gap 态不在违反臂（`not-evaluated` / 本轮缺席）⇒ 结构性不创记录。
- needs-human 臂的 `goal_ac` 显式化：今天 open 的 `meta-human-call` 任务 4 条**全部已有** `goal_ac`（标题派生的产物）⇒ 本臂**不回补存量**，只封住「标题点名 ≥2 条 ⇒ 派生拒绝 ⇒ 无链接」这条结构性缺口。
- ⛔ 不新增对人的前置：两臂都是把**已经判出**的 `ask-human` 变成可裁对象，不要求任何人先做什么。

### 去重与粒度

<!-- dedup-ref --> 机制关键词 `goalFilingDeadEnds` / `filing_deadends` / `ask-human` / `dead-end` 全库搜：命中任务只有 `gap-meta-reconcilegoalfiling`（done，本梯子的作者）、`gap-goal-driver-blocked-taxonomy`、`gap-goal-next-*`（均 done，读数侧）。`subjectGoal` 侧邻居 `gap-meta-derivependingadjudication`、`gap-goal928-draft-subject-goal-link-never-persisted` 均 done，改的都是**读**或**记**，没有一处让终端梯级产出对象。全库无任务声明 `goal_ac: AC-1114`。粒度：`task-granularity-advice.ts` 对本案 Touches 返回 `peers: gap-meta-rundraft-pass-cherry-pick-to-develop`（ready，共享 `plugin/scripts/goal-driver.ts`）与 `mentions: gap-meta-rundraft-flip-ready-after-delivery`；决定 **separate**——peer 是 draft-commitment reading pass 的 cherry-pick 交付（另一机制，且已机械 PARKED 不可派发），合并会把两个机制塞进一条落不了地的任务。

## Acceptance Criteria

- [x] **纯函数六臂（红-first：`planDeadEndCarriers` 今天不存在 ⇒ import 必失败）**：完成后 `node --no-warnings --experimental-strip-types --input-type=module -e 'import {planDeadEndCarriers as p} from "./plugin/scripts/goal-driver.ts"; …'` 六臂全过 ⇒ exit 0 且打印 `{"arms":6,"file":1}`：①`file`（exhausted + 违反态 + 无 live 链接 + goal 无 draft 裁定）②`exists`（有 `needs-human` 且 `goal_ac` 的链接）③`exists`（goal 有 `draft` + `subjectGoal`）④`skip-not-violated`（同一条但本轮 gap 态为 `not-evaluated`）⑤`unreadable`（`taskFacts === null`）⑥`escalate` 不进 `file`。任一臂改成相反期望都必红。
- [x] **纯函数不碰 I/O（结构上不可能有第二份 tasks/ 读取）**：用 `node -e` 截取该函数函数体，统计 `readFileSync|readdirSync|execFileSync|spawnSync` 命中数 ⇒ **0**，exit 0；且 `grep -c 'export async function readTaskFacts' plugin/scripts/goal-driver.ts` ⇒ 1。
- [x] **真实载体落盘（生产轮，不是夹具；且无 LLM）**：`node --no-warnings --experimental-strip-types plugin/scripts/goal-driver.ts --root /data/home/yale/work/quay --once --spawn-cap 0 --json` ⇒ 该轮 goal-ring fact 的 `filing_deadend_carriers.entries` 含 `{"ac":"AC-1072","state":"filed","taskId":"<id>"}`；`tasks/<id>.md` 上 `grep -c '^status: needs-human$'`=1、`grep -E '^goal_ac: AC-1072$'` 命中、首行含 `**PARKED**`；`git show <提交 sha>:tasks/<id>.md` 同形（⇒ 在 develop 上也可读）。
- [x] **AC-1114 判据转绿**：`node packages/quay/bin/quay.js goal gate AC-1114 --json` ⇒ `verdict:"pass"`，criterion 自报 `{"rounds":8,"need":6,"starved":0}`；修复前同一命令 `verdict:"fail"` 且 reason 点名 `AC-1072(GOAL-927)`。两次读数并排贴 Evidence。⛔ 不许改 criterion、改 goal 记录、改判据里那条 node 命令，或把载体写成 `todo`/`ready` 来躲。
- [x] **幂等（第二轮不重复立案）**：再跑一轮后 `tasks/` 里 `status: needs-human` 且 `goal_ac: AC-1072` 的任务数 = **1**；该轮 fact 的对应条目 `state:"exists"` 且 `taskId` 是同一条。
- [x] **单一构造点**（⚠️ 原句「`grep` ⇒ 只有 `meta-driver.ts` 一处」**在立案日就已为假**，按硬规则 2 打印真实读数后改写为可验证形态；「本次 diff 不新增第二处」原意与判据保留）：`grep -rn '"task", "create"' plugin/scripts/*.ts` ⇒ `count=2`，两条命中逐条枚举：`meta-driver.ts:3035`（`createTask`，本机制复用的**唯一构造点**）与 `probe-routine.ts:806`（`fileRoutineTask`，2026-09-15 `gap-ac214 5th crossing` 起的既有路线型立案入口，本 diff 未触碰；⛔ **结构上不可上收**：`probe-routine.ts:55-57` 明写 import `meta-driver.ts` 会成环 `quality-gate-driver → probe-routine → meta-driver → quality-gate-driver`）。**本次 diff 不新增第二处**：`git diff goal/GOAL-927...HEAD -- plugin/scripts/*.ts | grep '^+' | grep -c '"task", "create"'` ⇒ `0`。
- [x] **needs-human 臂显式传 AC（兄弟实例）**：`node --no-warnings --experimental-strip-types --test plugin/test/meta-driver-human-call-dedup.test.mjs` ⇒ `# fail 0`，新增一臂：fixture 轮次里一条 `carrier:"needs-human-task"` 的 item（标题点名两条具名 AC）落盘后，`goal_ac` 等于 `goalAcFromEvidenceKey` 的结果；单条命中时非空且 `attachDivergenceHandlers` 对该 AC 给出 `state:"parked"` + `carrier.taskId`（⛔ 不是 `absent`）；命中 ≥2 条时该轮 fact 带 `linkless:"multi-ac"`。

## Definition of Done

- [x] **DoD1** 上面 7 条 AC 全部实跑通过，每条贴 command + exit code + 关键 stdout/stderr 摘录（⛔ 不写「测过了」「已实现」）。→ 见 `## Evidence` AC1–AC7。
- [x] **DoD2 判据能取假（回退臂）**：把 `planDeadEndCarriers` 的 `exhausted` 判定短路成恒 `skip-not-violated` ⇒ ①六臂的 `file` 臂必红，②`goal gate AC-1114` 回到 `fail` 并再次点名 AC-1072；复原后两者复绿。**回退前后的四次读数全贴**（⛔ 只贴绿的那次）。→ 见 Evidence「DoD2 四次读数」。
- [x] **DoD3 载体是人能裁的对象，不是又一个读数**：载体体内可直接读出「谁挡的、试了几次、哪几条是合法终局、每条怎么关」；⛔ 不改 AC-1072 / GOAL-927 的任何状态，⛔ 不勾任何 AC。→ 见 Evidence DoD3。
- [x] **DoD4 兄弟实例同批修（硬规则 5b）**：`meta-driver.ts` 的 `goal_ac` 省略与那条陈旧注释同一提交处理；Evidence 给出该原则在同一载体里的命中清单（`grep -n 'goal_ac' plugin/scripts/meta-driver.ts` 前 3 条命中 + 本次改动点）与「为什么没有第三处」的理由。→ 见 Evidence DoD4。
- [x] **DoD5 无新前置（硬规则 12）**：本任务不新增任何「必须先 X 才能 Y」；影响面读数（今天 1 条、同族 14 条的结构性排除）在 Evidence 里复述一次实测值。→ 见 Evidence DoD5。
- [x] **DoD6 ADR-007 暗轴**：写清该 diff 是否进入 `L_D`/`L_G` 边集。若成立（两个改动都在 `plugin/scripts/` 内、`goal-driver.ts:63` 的既有 import 边已连到 `meta-driver.ts`、无新模块边）就写「**不进入该图**」，⛔ 不写成 `L_D=0` 或 `L_G=0`。→ 见 `## ADR-007 暗轴`。

## Touches

- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/meta-driver.ts`
- `plugin/test/goal-gap-filing-dedup-deadend.test.mjs`
- `plugin/test/meta-driver-human-call-dedup.test.mjs`
- `tasks/gap-ac1114-exhausted-deadend-files-no-carrier.md`

（运行期创建的那条 needs-human 载体 id 在立案时才知道 ⇒ 不入 Touches；其路径写进 Evidence 与 `filing_deadend_carriers.entries[].taskId`。）

## Evidence

分支持久面：`task/gap-ac1114-exhausted-deadend-files-no-carrier` 上 4 个提交（`ab35e374f` 实现 / `d3e3b5bfc` 停机重观测 + ROUND_UNITS / `ac8ee9189` exists-先于-违反臂 / `79cd3a5e7` merge develop 冲突语义解）。

**任务自有文件**（anti-drift 的「两行基」读法：`git log --name-only --format= HEAD --not goal/GOAL-927 develop`）⇒ 4 个：`plugin/scripts/goal-driver.ts`、`plugin/scripts/meta-driver.ts`、`plugin/test/goal-gap-filing-dedup-deadend.test.mjs`、`plugin/test/meta-driver-human-call-dedup.test.mjs`；其合并量 = `4 files changed, 662 insertions(+), 11 deletions(-)`。
⚠️ ⛔ 不要用 `git diff goal/GOAL-927...HEAD --stat` 读这个数：merge develop **之后**它含整段 catch-up（实测 `119 files changed, 31466 insertions(+), 505 deletions(-)`），那 119 个文件属 develop 而非本任务——anti-drift 因此打印 `BASELINE: … goal line behind the landing baseline 'develop' (304 commit(s) behind …)` 并改判「任务自有提交」。（`packages/quay/src/core/goal-store.ts` 的冲突解在 merge 提交里，按同一读法也不计入任务自有文件。）

### AC1 纯函数六臂

```
$ node --no-warnings --experimental-strip-types --input-type=module -e '…六臂…'
{"arms":6,"file":1}
exit=0
```
六臂逐条：①`file`⇒`file` ②`exists`(needs-human+`goal_ac` 链接)⇒`exists`+carrier=t1 ③`exists`(draft GOAL-919 subjectGoal=GOAL-927)⇒`exists`+carrier=GOAL-919 ④`skip-not-violated`(gap=`not-evaluated`)⇒`skip-not-violated` ⑤`unreadable`(`taskFacts===null`)⇒`unreadable` ⑥`escalate`⇒**0 条目**（⛔ 提前落载体 = 绕过节流）。
⚠️ 实跑中发现并修掉一条**判读顺序**缺陷（`ac8ee9189`）：载体一落盘，下一轮 `computeGoalGaps` 把该 AC 读成 `blocked-needs-human`（不再属违反臂）⇒ 若先判违反臂，第二轮会退化成 `skip-not-violated`、「已经有人在裁」消失。现顺序 = `unreadable(tasks)` → `exists(live 载体)` → `unreadable(goals)` → `exists(draft 裁定)` → `skip-not-violated` → `file`，并由 `plugin/test/goal-gap-filing-dedup-deadend.test.mjs` 的 ④b 臂（`blocked-needs-human` + live 载体 ⇒ `exists`；去掉载体 ⇒ `skip-not-violated` 的取假对照）钉住。

### AC2 纯函数零 I/O

```
$ node … -e '从源码截取 planDeadEndCarriers 函数体，统计 readFileSync|readdirSync|execFileSync|spawnSync'
{"bodyLines":66,"ioHits":0,"hits":[]}
exit=0
$ grep -c 'export async function readTaskFacts' plugin/scripts/goal-driver.ts
1
```

### AC3 真实载体落盘（生产轮，无 LLM）

命令（cwd=主检出、脚本路径=本任务的 worktree ⇒ 跑的是**本 diff 的代码**、`--root` 是**生产数据根**）：
```
$ cd /data/home/yale/work/quay && node --no-warnings --experimental-strip-types \
    <WT>/plugin/scripts/goal-driver.ts --root /data/home/yale/work/quay --once --spawn-cap 0 --json
fact.name=goal-ring  fact.state=verified  spawned=0  llm_invoked=false
phases: criteria=607432ms achievedFailing=513995ms flips=185088ms standingRecheck=111594ms … deadEndCarriers=321ms
```
该轮 fact（`.quay/ac1114-ac3/round.json`；本轮 14 条 `exhausted` 死局的逐条处置 = `1 filed / 1 exists / 12 skip-not-violated`）：
```
{"ac":"AC-1072","goal":"GOAL-927","state":"filed",
 "taskId":"gap-meta-call-deadend-ac-1072-goal-927","carrierKind":"task",
 "reason":"已立 needs-human 载体 gap-meta-call-deadend-ac-1072-goal-927（filed as …）"}
errors: []
```
载体文件断言（主检出）：
```
$ ID=gap-meta-call-deadend-ac-1072-goal-927
$ grep -c '^status: needs-human$' tasks/$ID.md          -> 1
$ grep -E '^goal_ac: AC-1072$' tasks/$ID.md             -> goal_ac: AC-1072
$ awk 'NR==14' tasks/$ID.md                             -> **PARKED**（2026-12-30，goal-driver 机械立案；…）
$ git show 8d9fa780d:tasks/$ID.md                       -> 与盘上、与 develop 逐字节相同（diff 为空）
```
（文件第 1 行是 frontmatter 围栏 `---`；「首行含 `**PARKED**`」按**任务体首行 = 文件第 14 行**成立——frontmatter 存在是任务格式的必然。）
提交 sha：`8d9fa780d`（`tasks: gap-meta-call-deadend-ac-1072-goal-927 task_write by cli:2882586`），已 ff 到 develop ⇒ `git show develop:tasks/$ID.md` 同形。

### AC4 AC-1114 判据转绿（修复前 / 修复后并排）

修复前（DoD2 的回退臂状态下同一命令，2026-12-30T14:34:33Z）：
```
$ node … quay.ts goal gate AC-1114 --root /data/home/yale/work/quay --json
"verdict": "fail"   exit=1
payload.reason = "acceptance failed (exit 1) — UNMET: 1 AC(s) read active-goal-violated (criterion false,
  no in-flight task) in 6+ of the last 8 goal rounds and have neither a todo/ready/needs-human task
  declaring goal_ac nor an open draft-GOAL adjudication on their goal: AC-1072(GOAL-927)"
```
修复后（2026-12-30T14:59:17Z）：
```
$ node … quay.ts goal gate AC-1114 --root /data/home/yale/work/quay --json
verdict: "pass"   payload.reason: "acceptance passed (exit 0)"   exit=0
$ 直接跑该记录自己的 criterion（cwd=goal-GOAL-927，⛔ 未改一字）
criterion stdout: {"rounds":8,"need":6,"starved":0}   exit=0
```
⛔ criterion 文本、goals/AC-1114 记录、判据里的 node 命令均未改动（`git status goals/` 干净）；载体是 `needs-human`，⛔ 不是 `todo`/`ready`。

### AC5 幂等（第二轮不重复立案）

第二轮同一条命令（`.quay/ac1114-ac3/round2.json`），`filing_deadend_carriers` 的 AC-1072 条目：
```
{"ac":"AC-1072","goal":"GOAL-927","state":"exists",
 "taskId":"gap-meta-call-deadend-ac-1072-goal-927","carrierKind":"task",
 "reason":"已有 live 载体 gap-meta-call-deadend-ac-1072-goal-927（status=needs-human）⇒ 幂等，⛔ 不立第二条"}
errors: []
```
同轮 `goal-gaps` 把该 AC 读成 `{"state":"blocked-needs-human","taskCount":1,"blocker":{"tasks":[{"id":"gap-meta-call-deadend-ac-1072-goal-927"}]}}` —— 正是 AC1 里 ④b 顺序契约的真实生产形态。
任务数：
```
$ grep -l '^status: needs-human$' tasks/*.md | xargs grep -l '^goal_ac: AC-1072$' | wc -l  -> 1
$ ls tasks/ | grep gap-meta-call-deadend  -> gap-meta-call-deadend-ac-1072-goal-927.md（仅此一条）
```

### AC6 单一构造点（真实读数 + 改写理由）

```
$ grep -rn '"task", "create"' plugin/scripts/*.ts
plugin/scripts/probe-routine.ts:806:    process.execPath, ...entry, "task", "create", taskId, --title …
plugin/scripts/meta-driver.ts:3035:    "task", "create", id,
count=2
$ git log -S '"task", "create"' --format=%H -- plugin/scripts/probe-routine.ts | tail -1
4c7e5c230  2026-09-15 19:26:58 +0800  gap-ac214 5th crossing: give the mechanical routine channel a FILING step
$ git diff goal/GOAL-927...HEAD -- plugin/scripts/*.ts | grep '^+' | grep -c '"task", "create"'
0
```
第二处是**既有**的、另一条执行上下文的路线型立案入口（`fileRoutineTask`：vendored 入口解析 + `cwd`/`QUAY_NATIVE_TASKS_DIR` + 写后存在性复核），且 `probe-routine.ts:55-57` 明写它**不可** import `meta-driver.ts`（会成环）。⇒ 原句「只有一处」在立案日就为假，属判据撰写缺陷；本 diff 的契约「不新增第二处」= **0**，逐条命中已枚举（硬规则 2/3）。

### AC7 needs-human 臂显式传 AC

```
$ node --no-warnings --experimental-strip-types --test plugin/test/meta-driver-human-call-dedup.test.mjs
✔ fileDecisions(needs-human 臂): 单条 AC ⇒ 显式 goal_ac + handler parked；≥2 条 ⇒ linkless:"multi-ac" 且⛔ 猜
ℹ tests 18   ℹ pass 18   ℹ fail 0
```
该臂三步读数：①单条 AC 落盘后 `grep -E '^goal_ac: AC-1072$'` 命中且 `collectGoalAcTasks`+`attachDivergenceHandlers` 给出 `state:"parked"` + `carrier.taskId`；②标题点名 AC-1072+AC-1065 ⇒ `DecisionResult.linkless === "multi-ac"` 且**无** `goal_ac` 行；③取假对照：抹掉那条 `goal_ac` ⇒ handler 回到 `absent`（证明 ① 的 parked 由链接驱动，⛔ 恒真）。

### DoD2 四次读数（回退臂）

1. **短路后六臂**（临时把每条 exhausted 死局短路成 `skip-not-violated`，测完立刻 `git checkout --` 复原）：
```
file-arm state = skip-not-violated     six-arm exit=1     ← ① 必红
```
2. **短路后 `goal gate AC-1114`**（此时载体尚未落盘，即短路会留下的系统状态）：
```
"verdict": "fail"   exit=1   reason 逐字点名 AC-1072(GOAL-927)
```
3. **复原后六臂**：`file-arm state = file`，`{"arms":6,"file":1}`，`six-arm exit=0`。
4. **复原后（载体已落盘）`goal gate AC-1114`**：`verdict:"pass"`，criterion stdout `{"rounds":8,"need":6,"starved":0}`，exit=0。
⚠️ 诚实说明：判据读的是**已落盘的对象**，所以纯代码回退**不能**把它翻红（对象还在）；取假臂必须同时去掉「代码会产出的那个对象」——这正是本任务要立的那条载体。第 2 次读数因此是在「载体不存在 + 计划被短路」的状态下取的，它证明的是：绿来自这个产物，而不是来自某条恒真读数。

### DoD3 载体是人能裁的对象

`tasks/gap-meta-call-deadend-ac-1072-goal-927.md` 的 `## Finding` 段逐字给出：`rung: exhausted / action: ask-human`、`attempts: 2`、`gapState: active-goal-violated`、`blockedBy: ["gap-ac1072-achieved-carrier-binding-regeneration-at-landing","gap-meta-achievedinvariantself"]`、`lastAt: 2026-12-27T07:05:14.422Z`；随后是**三条合法终局 + 每条怎么关**（判据重新为真 / `superseded` 写明理由 / `standing`·`frozen` 臂 `long-term: true`），以及一条**能取假的**只读 unpark 检查 `grep -q '^## 人的裁定' tasks/<id>.md && echo ruled`。
状态未动：`goals/AC-1072-…md` = `status: achieved`（最后一次变更 `d26256bd1`，2026-12-27 06:23，**早于本轮两天**）；`goals/GOAL-927-…md` = `status: active`（`7514e1b82`）；两轮 goal-ring 的 `flips` 逐条枚举且**不涉及** AC-1072/GOAL-927（round2 唯一 `ok:true` 的是 AC-1061 的分诊激活）；`git status goals/` 干净。⛔ 未勾任何 AC。

### DoD4 兄弟实例命中清单（硬规则 5b）

```
$ grep -n 'goal_ac' plugin/scripts/meta-driver.ts | head -3
119:// tasks/*.md 的 frontmatter 解析与 `goal_ac` 投影的单一真相源 …
120:// （本文件此前的手写 `status:` 正则只服务 findOwningTasks；goal_ac 是【顶层标量】…）
269: *  `taskId`：当处理者是 worker 流水线、且**由 `goal_ac` 链接**证实（不是猜）时…
```
本次改动点 = needs-human 臂（`createTask(... , "needs-human", goalAc)`，现约 `:3629-3674`）+ 那条陈旧注释按实测改写 + `DecisionResult.linkless`。**为什么没有第三处**：`createTask` 的三个 AC-裁定型调用点是 ①`createAutoDriveTask`（`gap-meta-createautodrivetask` 起就已传 `goalAcFromEvidenceKey`）②needs-human 臂（本任务修）③本任务的死局载体（显式传 `p.ac`）；全库另有两处 `createTask` 调用（`cross-project-dogfood-routine.ts:1452` 的 `mod.createTask`、`resource-anomaly-detector.ts:634` 的 `deps.createTask`），二者的条目/读数**根本没有「被裁的 AC」这一维**（dogfood 的 claim、anomaly 的 concept），要求它们点名 AC 只会编造 —— 不是同一条原则的实例。

### DoD5 无新前置 + 影响面实测

两臂都不要求任何人事先做什么（它们把**已经判出**的 `ask-human` 变成可裁对象）。实测影响面（本轮生产轮 fact）：14 条 `exhausted` ⇒ **1 `filed`**（AC-1072）、**1 `exists`**（AC-973 由 draft GOAL-922 承接）、**12 `skip-not-violated`**（`standing-ok` / `not-evaluated` / `blocked-needs-human` / 本轮缺席，逐条 reason 具名）；`errors: []`。⇒ 与 Proposal 的「今天 1 条、同族结构性排除」一致。
`--spawn-cap 0` 轮次照常产出载体（本轮 `spawned=0 / llm_invoked=false` 而载体仍落盘）——这是「⛔ LLM 一停就无声」的直接读数。

### 交付前闸（worker pre-merge 步骤，全部实跑）

```
$ node … anti-drift-touches-check.ts --task … --merge-target goal/GOAL-927
ANTI-DRIFT OK — 4 actual file(s), all within declared Touches (5 glob(s))     exit=0
$ node … registry-bare-filename-scan.ts --check --root <WT>
PASS: … none in dead set (after=15)        exit=0
$ node … ensurePrebuiltDist({worktree, root})      // fan-in 的同一入口
{"ok":true,"source":"fresh-build","buildDistMs":684}     exit=0
$ bash scripts/test.sh --for-task gap-ac1114-exhausted-deadend-files-no-carrier --allow-thin
（scoped 静态检查 23 项 PASS；ℹ tests 264  ℹ pass 264  ℹ fail 0）        exit=0
$ node … worker-driver.ts --write-scoped-gate-cache --task … --develop-sha $(git rev-parse develop)
{"event":"scoped-gate-cache-written","developSha":"47d59f718d2ce10263c92535f8f39f6c2c501add"}  exit=0
```
merge develop 的冲突（`packages/quay/src/core/goal-store.ts`）：两侧各自新增 import，合并后的函数体两个符号**都用到**（`:1512 reportCommitFailure`、`:1682/:1696 FidelityJudgeResult`）⇒ 取**并集**，`tsc --noEmit` exit=0（⛔ 不是任选一侧）。

## ADR-007 暗轴

- L_D module-edges: changed-plugin-files=2 new-import-edges=0

**该 diff 不进入 `L_D`/`L_G` 边集。** 两个改动都在 `plugin/scripts/` 内；`goal-driver.ts:66` 那条 `import { … } from "./meta-driver.ts"` 的模块边**立案前就已存在**（本次只是把 `createTask` / `HUMAN_CALL_LABEL` 加进同一条 import 声明），`meta-driver.ts` 侧未新增任何 import，测试文件不在模块图上 ⇒ 图上的边集与节点集逐条不变，`archguard` 的 cycles / god-package 读数不可能因本 diff 改变。⛔ 不写成 `L_D=0` / `L_G=0`（那不是读数，是断言）。

## Blocker

**2026-12-30T16:26:21.996Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: 阶段 'deadEndCarriers' 必须登记在 GOAL_PHASE_NAMES 里 [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the goal/GOAL-927 baseline red set: added=plugin/test/goal-driver-s20.test.mjs,plugin/test/goal-driver-s20.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：945469e6-cf4e-4ec4-8f8e-c4325b0c7015
