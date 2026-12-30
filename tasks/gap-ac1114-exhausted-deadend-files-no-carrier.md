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

- [ ] **纯函数六臂（红-first：`planDeadEndCarriers` 今天不存在 ⇒ import 必失败）**：完成后 `node --no-warnings --experimental-strip-types --input-type=module -e 'import {planDeadEndCarriers as p} from "./plugin/scripts/goal-driver.ts"; …'` 六臂全过 ⇒ exit 0 且打印 `{"arms":6,"file":1}`：①`file`（exhausted + 违反态 + 无 live 链接 + goal 无 draft 裁定）②`exists`（有 `needs-human` 且 `goal_ac` 的链接）③`exists`（goal 有 `draft` + `subjectGoal`）④`skip-not-violated`（同一条但本轮 gap 态为 `not-evaluated`）⑤`unreadable`（`taskFacts === null`）⑥`escalate` 不进 `file`。任一臂改成相反期望都必红。
- [ ] **纯函数不碰 I/O（结构上不可能有第二份 tasks/ 读取）**：用 `node -e` 截取该函数函数体，统计 `readFileSync|readdirSync|execFileSync|spawnSync` 命中数 ⇒ **0**，exit 0；且 `grep -c 'export async function readTaskFacts' plugin/scripts/goal-driver.ts` ⇒ 1。
- [ ] **真实载体落盘（生产轮，不是夹具；且无 LLM）**：`node --no-warnings --experimental-strip-types plugin/scripts/goal-driver.ts --root /data/home/yale/work/quay --once --spawn-cap 0 --json` ⇒ 该轮 goal-ring fact 的 `filing_deadend_carriers.entries` 含 `{"ac":"AC-1072","state":"filed","taskId":"<id>"}`；`tasks/<id>.md` 上 `grep -c '^status: needs-human$'`=1、`grep -E '^goal_ac: AC-1072$'` 命中、首行含 `**PARKED**`；`git show <提交 sha>:tasks/<id>.md` 同形（⇒ 在 develop 上也可读）。
- [ ] **AC-1114 判据转绿**：`node packages/quay/bin/quay.js goal gate AC-1114 --json` ⇒ `verdict:"pass"`，criterion 自报 `{"rounds":8,"need":6,"starved":0}`；修复前同一命令 `verdict:"fail"` 且 reason 点名 `AC-1072(GOAL-927)`。两次读数并排贴 Evidence。⛔ 不许改 criterion、改 goal 记录、改判据里那条 node 命令，或把载体写成 `todo`/`ready` 来躲。
- [ ] **幂等（第二轮不重复立案）**：再跑一轮后 `tasks/` 里 `status: needs-human` 且 `goal_ac: AC-1072` 的任务数 = **1**；该轮 fact 的对应条目 `state:"exists"` 且 `taskId` 是同一条。
- [ ] **单一构造点**：`grep -rn '"task", "create"' plugin/scripts/*.ts` ⇒ 只有 `meta-driver.ts` 一处（`createTask`）；本次 diff 不新增第二处。
- [ ] **needs-human 臂显式传 AC（兄弟实例）**：`node --no-warnings --experimental-strip-types --test plugin/test/meta-driver-human-call-dedup.test.mjs` ⇒ `# fail 0`，新增一臂：fixture 轮次里一条 `carrier:"needs-human-task"` 的 item（标题点名两条具名 AC）落盘后，`goal_ac` 等于 `goalAcFromEvidenceKey` 的结果；单条命中时非空且 `attachDivergenceHandlers` 对该 AC 给出 `state:"parked"` + `carrier.taskId`（⛔ 不是 `absent`）；命中 ≥2 条时该轮 fact 带 `linkless:"multi-ac"`。

## Definition of Done

- [ ] **DoD1** 上面 7 条 AC 全部实跑通过，每条贴 command + exit code + 关键 stdout/stderr 摘录（⛔ 不写「测过了」「已实现」）。
- [ ] **DoD2 判据能取假（回退臂）**：把 `planDeadEndCarriers` 的 `exhausted` 判定短路成恒 `skip-not-violated` ⇒ ①六臂的 `file` 臂必红，②`goal gate AC-1114` 回到 `fail` 并再次点名 AC-1072；复原后两者复绿。**回退前后的四次读数全贴**（⛔ 只贴绿的那次）。
- [ ] **DoD3 载体是人能裁的对象，不是又一个读数**：载体体内可直接读出「谁挡的、试了几次、哪几条是合法终局、每条怎么关」；⛔ 不改 AC-1072 / GOAL-927 的任何状态，⛔ 不勾任何 AC。
- [ ] **DoD4 兄弟实例同批修（硬规则 5b）**：`meta-driver.ts` 的 `goal_ac` 省略与那条陈旧注释同一提交处理；Evidence 给出该原则在同一载体里的命中清单（`grep -n 'goal_ac' plugin/scripts/meta-driver.ts` 前 3 条命中 + 本次改动点）与「为什么没有第三处」的理由。
- [ ] **DoD5 无新前置（硬规则 12）**：本任务不新增任何「必须先 X 才能 Y」；影响面读数（今天 1 条、同族 14 条的结构性排除）在 Evidence 里复述一次实测值。
- [ ] **DoD6 ADR-007 暗轴**：写清该 diff 是否进入 `L_D`/`L_G` 边集。若成立（两个改动都在 `plugin/scripts/` 内、`goal-driver.ts:63` 的既有 import 边已连到 `meta-driver.ts`、无新模块边）就写「**不进入该图**」，⛔ 不写成 `L_D=0` 或 `L_G=0`。

## Touches

- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/meta-driver.ts`
- `plugin/test/goal-gap-filing-dedup-deadend.test.mjs`
- `plugin/test/meta-driver-human-call-dedup.test.mjs`
- `tasks/gap-ac1114-exhausted-deadend-files-no-carrier.md`

（运行期创建的那条 needs-human 载体 id 在立案时才知道 ⇒ 不入 Touches；其路径写进 Evidence 与 `filing_deadend_carriers.entries[].taskId`。）

## Evidence

（执行者填写。每条 = command + exit code + 读数摘录。⛔ 无「测过了」「已实现」。）

## ADR-007 暗轴

（执行者填写：见 DoD6。）
