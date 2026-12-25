---
id: gap-ac1057-supersede-never-applied
title: AC-1057 的 supersede 声明从未写回目标记录 ⇒ achieved-but-red 每轮重派；终态＝经 store 写面把它翻
  superseded（AC-1064 已声明并写明理由，而变绿与 AC-1064 的 exit-3 臂互斥）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1057
---
**type:** plan

## Proposal

**一句话**：AC-1057 的判据在两条树上都红，而**让它变绿与 AC-1064 互斥**——绿只能靠给非 spawner（AC-1059）声明一条假期限，或给 AC-1064 声明期限，后者会永久关闭 AC-1064 自己的 exit-3 臂（其任务的 AC5 明令 ⛔）。AC-1064（`status: active`）早已在记录里写 `supersedes: [AC-1057]`，其 origin 逐字写着「the corrected reading has to supersede it」——但**那份声明从未写回 AC-1057 的记录**：store 的 supersede 应用挂在 `if (isGoalRecord && nextStatus === "active")`（`packages/quay/src/core/goal-store.ts:1332`），而 `isGoalRecord = isGoalId(id)`（同文件 `:824`）⇒ criterion 记录永不走这条路；经 git 合并到达的声明也不经过 `write()`，同样不镜像（`gap-ac1063` 的 Finding §3）。结果：AC-1057 停在 `achieved` 且判据恒红，goal-driver 每轮按 achieved-but-failing 重派（AC-1064 的 origin 记录创建时已 11 连轮，本轮又被派来）。

**本轮实测（2026-12-25，同一段 criterion 原文，两处各跑一次）**

| 取值位置 | 读数 | EXIT |
|---|---|---|
| 求值根 `/data/home/yale/work/quay-worktrees/goal-GOAL-927`（`GOAL-927.branch: true` ⇒ `resolveCriterionRoot` 取 goal-worktree） | 点名 `AC-1059,AC-1062` | 1 |
| 主检出 `/data/home/yale/work/quay`（`goals/AC-1064-*.md` 在场） | 点名 `AC-1059,AC-1064` | 1 |

driver 自己的读数（⛔ 不是推测）：`.quay/gate-events.jsonl` 里 AC-1057 最近三条均为 `verdict: fail`，`reason` 原文 `…GOAL-927 ACs whose criterion shells out but declare no record timeoutMs…: AC-1059,AC-1062`，`evaluationRoot: /home/yale/work/quay-worktrees/goal-GOAL-927`，`durationMs` `36.76 / 37.48 / 40.01`。

**被点名的三个对象，没有一个是「忘了写期限」**

- `AC-1059`（achieved，`timeoutMs` 缺）：criterion 内只有 `node -e` 里的 `fs` 读，**自身 spawn 数为 0**——AC-1064 的 origin 已逐字判定它是 false positive。给它声明期限＝为了让一条已被取代的判据变绿而伪造一个界。
- `AC-1064`（active，`timeoutMs` 缺，且**必须**缺）：它的 exit-3 臂要求「无 spawner ⇒ `checked === 0`」可达；声明期限会把它自己算成 spawner，exit-3 永久不可达（`gap-ac1064-timeoutms-reading-self-match` AC5 明令 ⛔）。⇒ **AC-1064 的记录在树里的每一刻，AC-1057 都不可能绿**。
- `AC-1062`（active，主 store 已 `timeoutMs: 90000`）：真缺口，但期限还没进 goal 树——归在飞的 `gap-ac1064…`（AC6 待外部）与 `gap-ac1063…`，⛔ 不是本任务。

**为什么上一笔「修好了」没守住**：`gap-goal927-ac-record-timeoutms`（done，`goal_ac: AC-1057`）给当时存在的六条记录逐条声明了期限——那是**数据**，不是机制。此后新建的 AC-1059 / AC-1062 / AC-1064 每来一条就重新点红，而它的判据按 `\bnode\b` 数**任何**提到 node 的记录（含自己），所以缺陷在判据的 **population 定义**上：逐条补数据只会每轮重来一次。

**终态选择：法定 (b) supersede**。判据断言的不再是本仓意图——AC-1064 用更窄、可执行的写法断言同一条不变式（"对真正 spawn 的臂要求自己的 record 期限"，且其 AC4 用合成记录证明检测臂没被改死）。⚠️ 覆盖不因此消失：AC-1057 想防的「臂被 60000 默认档静默杀掉」由 AC-1064 对 spawner 继续要求，慢臂 AC-1054 已有 240000。⛔ 不改写 AC-1057 的 criterion（不 re-anchor、不 re-tick、不删记录）。

<!-- dedup-ref --> 机制去重：`grep -l '^goal_ac: AC-1057$' tasks/*.md` 在飞命中 0（`gap-goal927-ac-record-timeoutms`、`gap-meta-goals-ac-1052` 均已 done ⇒ 按 regressed 臂立新案）。相关但范围不同、各自保留：`gap-ac1063-ac-supersede-mirror-not-in-evaluated-store`（ready；机制是「声明经合并到达从不镜像 + 求值根自洽」，其 AC3 顺带点过 AC-1057，但它在 `goal-GOAL-926` 的根上做且被 AC6 人裁定卡住，写不到本轮 driver 读的 store）；`gap-ac1064-timeoutms-reading-self-match`（ready；管 AC-1062 的期限落地与 AC-1064 判据自指）；`gap-ac1042-criterion-record-stale-and-supersession-unmirrored`（needs-human；那一对的 retire/keep 需人裁定，本任务**不需要**——裁定已由 AC-1064 的 origin 书面给出）。本任务**不建第二个机制**，只做「把已写下的声明经 store 写面落到 driver 读的那棵树」。`task-granularity-advice.ts --touches`（上两文件）返回 `peers: []`、`mentions: []`、`roots` 仅主检出 ⇒ 独立立案。

## Plan

1. **先证明写面接受、且只改状态**：`goal write AC-1057 --status superseded --superseded-by AC-1064 --reason '<书面理由>' --actor <worker id> --store --root /data/home/yale/work/quay` 先跑一次 `--dry-run`（只读；投影即应显示 `superseded` / `["AC-1064"]`）。本轮预演已实测 **exit 0**、投影 `"status": "superseded"`、`"supersededBy": ["AC-1064"]`，且盘上仍 `status: achieved`。⚠️ `--json` 不是 store 写标志（会 `unknown write flag: --json`）。⛔ 不走 ABI `goal_write`：`--reason`/`--actor` 在 `STORE_ONLY_WRITE_FLAGS`（`packages/quay/src/cli/goal.ts:519-538`）里，ABI 会**静默丢弃**，而「书面理由」正是法定终态 (b) 的定义。
2. **书面理由（逐字进 `statusLog[].reason`）**：必须含三件事——①取代者与依据（AC-1064 与其 origin 原文「the corrected reading has to supersede it」）；②互斥性（给 AC-1064 声明期限会关闭其 exit-3 臂 ⇒ 判据无法在不放松的前提下变绿）；③不 re-anchor（criterion 文本逐字未改）。并附本轮两行实测读数。⛔ 不得只写 `obsolete` / `no longer needed`。
3. **落地后读回**：`goal get AC-1057 --json --store` ⇒ `status: superseded`、`supersededBy: ["AC-1064"]`、`statusLog` 末条 `from: achieved` / `to: superseded`；`git log -1 --format=%H -- goals/AC-1057-*.md` 给出 store 写面自己产生的提交；`git status --porcelain -- goals/ tasks/` 为空（⛔ 无手改残留，硬规则 11b）。
4. **「不再在域」用 driver 自己的谓词**：照 `plugin/scripts/goal-driver.ts:618` 的口径（`status ∈ {active, achieved, needs-human}`）枚举 GOAL-927 的 AC——写前实测 4 条 `['AC-1057','AC-1059','AC-1062','AC-1064']`，写后应为 **3 条且不含 AC-1057**（⛔ 不是「空列表」式的自证）。
5. **证明循环不再重派**：贴写提交时间戳；`.quay/gate-events.jsonl` 里该时间戳之后 AC-1057 的事件数 = 0，且没有 `createdAt` 晚于该提交、`goal_ac: AC-1057` 的新任务。driver 未在跑时改跑 `node --experimental-strip-types plugin/scripts/goal-driver.ts --root /data/home/yale/work/quay --once --json` 一轮取同一读数。
6. **边界**：⛔ 不给 AC-1059 / AC-1064 声明 `timeoutMs`；⛔ 不改 AC-1057 的 criterion / expect / origin / timeoutMs；⛔ 不动 AC-1062 的期限与其 goal 树同步（归在飞两案）；⛔ 不写第二个 mirror 机制；⛔ 不动 AC-1042 / AC-1044 那一对（人保留）。

## Acceptance Criteria

- [ ] AC1 写面预演可接受且无副作用：`goal write AC-1057 --status superseded --superseded-by AC-1064 --reason '<理由>' --actor <id> --store --dry-run --root /data/home/yale/work/quay` exit 0，投影含 `"status": "superseded"` 与 `"supersededBy": ["AC-1064"]`；同一时刻 `grep -nE '^(status|superseded-by):' goals/AC-1057-*.md` 仍只有 `status: achieved` 且无 `superseded-by:`。贴命令、exit、投影、grep 原文四处。
- [ ] AC2 真写 + 读回：去掉 `--dry-run` 后 `goal get AC-1057 --json --store` 的 `status` = `superseded`、`supersededBy` = `["AC-1064"]`、`statusLog` 末条 `from` = `achieved` / `to` = `superseded`；`reason` 逐字含 `AC-1064`、`exit-3`、`criterion` 三个词（`grep -c` 各 ≥1），并写出本轮两行实测读数。同时贴 `git log -1 --format='%h %s' -- goals/AC-1057-*.md` 与 `git status --porcelain -- goals/ tasks/`（须为空）。
- [ ] AC3 判据未被 re-anchor：令 `C=$(git log -1 --format=%H -- goals/AC-1057-*.md)`，`diff <(git show $C^:goals/AC-1057-*.md | grep -E '^(criterion|expect|timeoutMs):') <(git show $C:goals/AC-1057-*.md | grep -E '^(criterion|expect|timeoutMs):')` 输出为空；`git diff --stat $C^..$C` 只含 `goals/AC-1057-*.md`（⛔ 无 meter / AC-1059 / AC-1064 / 其它记录改动）。
- [ ] AC4 不再在域、分母非空：用 `goal-driver.ts:618` 同口径枚举 GOAL-927 的 AC（`status ∈ {active, achieved, needs-human}`），输出为 **3 条且逐条点名 `AC-1059,AC-1062,AC-1064`、不含 `AC-1057`**（写前同一条命令的读数是 4 条，一并贴出作为对照）。贴命令与两份输出。
- [ ] AC5 循环不再重派（正臂：写前该读数为 1）：写提交时间戳之后，`.quay/gate-events.jsonl` 中 `item_id=AC-1057` 的事件条数 = 0，且 `grep -l '^goal_ac: AC-1057$' tasks/*.md` 中无 `createdAt` 晚于该提交的任务；若 goal driver 未在跑（`.quay/goal-driver.pid` 非活），改跑 `node --experimental-strip-types plugin/scripts/goal-driver.ts --root /data/home/yale/work/quay --once --json` 一轮，贴其对 AC-1057 的决策/立案计数为 0 与整轮 `--json` 输出片段。
- [ ] AC6 未用放松换绿：`grep -c '^timeoutMs:' goals/AC-1059-*.md goals/AC-1064-*.md` 均为 0；`grep -nE '^status:' goals/AC-1062-*.md goals/AC-1064-*.md` 与写前逐字相同（贴两行）；`git diff --stat` 不含 `packages/`、`plugin/`、`tasks/gap-ac1063*`、`tasks/gap-ac1064*`。
- [ ] AC7 shape/schema：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac1057-supersede-never-applied.md` exit 0；`"$QUAY_CLI" task check gap-ac1057-supersede-never-applied --json` 的 `missing` 为 `[]`。

## Definition of Done

- AC-1057 在 driver 读的那棵树（主 store）上是 `superseded` + `supersededBy: [AC-1064]`，`statusLog` 里有一条**读得懂**的书面理由（取代依据 + 互斥性 + 未 re-anchor），⛔ 不是一行 `obsolete`；criterion 字节未变。
- 这次翻转由 store 自己的写面产生：有 pathspec-limited 提交、`git status` 干净；⛔ 不是手改 `goals/*.md`，也不是 ABI 静默丢 `--reason` 的那条路。
- driver 不再为 AC-1057 立案或再评：写后事件流对该 AC 为零、在域枚举已 3 条不含它，其余三条仍在（没有把整条 goal 弄成空集）。
- 覆盖因 AC-1064 而保留、不因 supersede 消失：AC-1064 继续对真正 spawn 的臂要求 record 期限（其 AC4 检测臂仍活），AC-1054 的 240000 慢臂期限未动，⛔ 没有任何 `timeoutMs` 被为了让判据变绿而补在非 spawner 上。

## Touches

- goals/AC-1057-every-goal-927-acceptance-arm-that-shells-out-must-declare-i.md
- tasks/gap-ac1057-supersede-never-applied.md

**为什么没有测试文件**：本条不改任何代码，产物是 store 记录的状态与 driver 的读数；判定器就是 AC-1057 所属 goal 的 driver 谓词（`goal-driver.ts:618`）与事件流本身。另加单测／并行脚本＝第二套机制（沿 `gap-goal927-ac-record-timeoutms` 的既定纪律）。⛔ 也不为本条新写 mirror 机制（生成器归在飞两案）。
