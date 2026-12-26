---
id: gap-ac1057-supersede-never-applied
title: AC-1057 的 supersede 声明从未写回目标记录 ⇒ achieved-but-red 每轮重派；终态＝经 store 写面把它翻
  superseded（AC-1064 已声明并写明理由，而变绿与 AC-1064 的 exit-3 臂互斥）
status: superseded
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  superseded: true
  superseded_at: 2026-12-26
  superseded_by:
    - gap-goal-supersede-mirror-and-gate-population
  superseded_reason: supersede 已实际落地：提交 968251f65 把 AC-1057
    achieved→superseded，superseded-by AC-1064；本任务标题的前提已解决。剩余 AC5「写后 0 次重评」被
    goal-driver.ts:4433 selectCriterionSet 无 status 过滤证伪（写后 3 条事件）。由
    gap-goal-supersede-mirror-and-gate-population 承接；本任务不再需要人裁。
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

## Finding（2026-12-25 本轮实测）

### 1. 写面落地（AC1–AC4、AC6 全部实测通过）

写提交 **`968251f65`**：`968251f65 goals: AC-1057 status achieved→superseded by cli:3804905`，committer `2026-12-25T09:15:02+08:00`（= `01:15:02Z`），`git diff --name-status` 只有 `M goals/AC-1057-every-goal-927-acceptance-arm-that-shells-out-must-declare-i.md`（25 insertions / 1 deletion）。读回 `status: superseded`、`superseded-by: [AC-1064]`、`statusLog` 末条 `from: achieved` / `to: superseded` / actor `worker:gap-ac1057-supersede-never-applied` / reason 1230 字符。**写出面 = store 自己的写面**（不是手改 `goals/*.md`，也不是 ABI 丢 `--reason` 的那条路）；该提交已随 develop 前进被同步（本轮 pre-merge 合入的 develop tip 含它）。

写面 root 的选择（记录，供复核）：写落 **driver 读的那棵树 = `--root /data/home/yale/work/quay`**，即任务 Plan 指定的 store root。`goals/` 记录由 store 在**主 root** 写，是 `SPEC-goal-branch-2026-10-03.md` §4.3 明写的口径（「这些记录由 store 在主 root 写，第二个写者会冲突」）；本任务的 worker worktree（`task/gap-ac1057…`，从 `goal/GOAL-927` 分叉）**刻意不产出 `goals/` delta**——在 worktree 里写只会落到 `goal/GOAL-927`，而「goal 分支的提交在 goal 完成前不进入 develop」（同 SPEC 裁定①），driver 读的主 store 永远看不到，正是本任务要消灭的形态。

### 2. ⛔ AC5 的第一半被**证伪**：superseded 记录仍每轮被 gate（新发现，不在本任务 Touches 内）

- 写后 AC-1057 的事件条数 = **3**（⛔ 不是 0）：`01:16:26.611Z`（写前那一轮的 pass 1；该轮 gate 流 `01:13:12→01:17:49` 连续无边界，记录集在写之前就已加载 ⇒ 属在飞轮）、`01:33:44.160Z` 与 `01:33:47.197Z`（**两轮都在写之后开始**，两条 reason 均为 `…: AC-1059,AC-1064`）。截至 `2026-12-25T01:40:27Z` 仍为 3（`total=47, after=3`）；GOAL-927 保持 active 期间该数会继续增长——这正是该条不可能回绿的原因，⛔ 不是一次性的竞态抖动。
- 根因是**人口定义**，不是竞态：pass 1 的 `selectCriterionSet`（`plugin/scripts/goal-driver.ts:4433`）只按 `id.startsWith("AC-") && goal === gid` 取集合，**没有任何 status 过滤** ⇒ 只要 GOAL-927 仍 `active`，其名下**每条** AC（含 superseded）每轮都被 gate。对照：受 status 过滤的是**立案面**——`inScopeAcsOf`（`goal-driver.ts:618`，superseded 不在域）、`standingReverifyAcs`（要求 `achieved`）、`frozenAchievedAcs`（要求 `achieved`），三条都读 `achieved`/在域。
- ⇒ **supersede 真正做到的是「不再立案」，做不到「不再重评」**。本任务 DoD 第三条把两件事写成一个读数（事件流为零），因此该条**按字面为假**；AC5 不勾。

直接量（硬规则 4b：代理量与实际偏离时取直接量，并单独记）：
- `.quay/goal-filing.jsonl`：AC-1057 最后一条 `spawned` 是 `2026-12-25T00:50:48.858Z`（写前），写后 **0** 条 spawn / 0 条 filing；
- `grep -l '^goal_ac: AC-1057$' tasks/*.md` 命中的 3 个文件（本任务、`gap-goal927-ac-record-timeoutms`、`gap-meta-goals-ac-1052`）的**创建提交**全部早于写提交（`b4f282cb7 08:55:31+08:00`、`30276ec8b 02:54:19+08:00`、`a761ea0f4 02:48:30+08:00`）⇒ 写后没有新任务。
- 该 AC 的第二半（`createdAt`）**在本仓 schema 里不存在**（frontmatter 只有 id/title/status/labels/parent/children/extra/goal_ac）⇒ 用「文件的 add 提交」取同一语义（硬规则 4c：判据点名的量必须在读取处还在）。

### 3. 未被放松的边界（AC6）
`goals/AC-1059-*.md` / `goals/AC-1064-*.md` 的 `^timeoutMs:` 计数 **0 / 0**；`AC-1062` 与 `AC-1064` 的 `status:` 在写提交父提交与实际之间**逐字相同**（均 `active`）；写提交 stat 不含 `packages/`、`plugin/`、`tasks/gap-ac1063*`、`tasks/gap-ac1064*`。

### 4. 留给下一手的一件事（⛔ 本任务不做）
AC5 的字面条款要成立，只有两条路：(a) 让 gate 人口尊重 AC status（pass 1 读 `inScopeAcsOf` 或等价谓词）——这是**另一个机制缺陷**，改的是 `goal-driver.ts` + 其判据，不在本任务 Touches；(b) 把 AC5 改成直接量（写后 0 条 spawn / 0 条新任务）。两者都需要 manager/人裁定，**执行者不得单方面放宽**（`CLAUDE.md`「an executor may not loosen that definition unilaterally」）。本任务已落地的部分（AC-1057 → `superseded` + 书面理由 + criterion 未动）**不受影响**，且它正是 AC-1064 的 origin 书面声明的终态。

**本轮两行实测读数（Plan 步骤 2 要求逐字进 reason）**：求值根 `goal-GOAL-927` → 点名 `AC-1059,AC-1062`，exit 1；主检出 → 点名 `AC-1059,AC-1064`，exit 1。

### 5. 2026-12-25T01:50Z 续做轮复验（结论未变；AC5 / AC7 仍不勾）

复验在**同一棵主 store**（`--root /data/home/yale/work/quay`）上重跑，读数如下（⛔ 不是复述上一轮）：

- **AC1** ✅ `goal write AC-1057 … --store --dry-run` 再跑一次：exit 0，投影含 `"status": "superseded"` 与 `"supersededBy": ["AC-1064"]`；盘上仍 `status: superseded`（dry-run 未改盘，且此处已是写后的稳定态）。
- **AC2** ✅ 读回：`status=superseded`、`supersededBy=["AC-1064"]`、`statusLog` 末条 `from=achieved / to=superseded`（`2026-12-25T01:15:02.892Z`，actor `worker:gap-ac1057-supersede-never-applied`），reason 1230 字符。
- **AC3** ⚠️ **本 AC 的命令按字面是「空过」的**：`git show $C^:goals/AC-1057-*.md` 里的 `*` **不会被 git 展开**（`git show <rev>:<path>` 取字面路径，glob 只由 shell 在**文件名**参数上展开，对此处无效）⇒ 两侧都空、`diff` 在 `0 == 0` 上 exit 0 —— **与「判据未被 re-anchor」同形**。改用显式文件名 `F=goals/AC-1057-every-goal-927-acceptance-arm-that-shells-out-must-declare-i.md` 重跑：父提交 **3 行** / 写提交 **3 行**（`criterion` L9、`expect` L26、`timeoutMs` L77 vs L53），`diff` 输出为空、exit 0 ⇒ **结论成立，但现在有真正的正控**（硬规则 2：零计数要对着已知为真的样本干跑；硬规则 4c：判据不能只在空输入上通过）。
- **AC4** ✅ 直接 `import { inScopeAcsOf }` + `listGoalRecords`（⛔ 未重写谓词）：`count=3`，`["AC-1059" achieved, "AC-1062" achieved, "AC-1064" achieved]`，不含 `AC-1057`，`evaluated:true`。
- **AC5** ❌ 仍假：`item_id=AC-1057` 的事件 **total=47，写提交之后 = 3**（`01:16:26.611Z` / `01:33:44.160Z` / `01:33:47.197Z`；最后一条之后 ~17 分钟未增，但只要其所属 GOAL 仍 `active`，下一次 gate 仍会写）。第二半仍为真：`.quay/goal-filing.jsonl` 写后 **0** 条 spawning；`grep -l '^goal_ac: AC-1057$' tasks/*.md` 的 3 个文件其 add 提交均早于写提交。
- **AC6** ✅ 写提交 `968251f65` 的 `--name-status` 仅 `M goals/AC-1057-…`；`^timeoutMs:` 于 AC-1059 / AC-1064 各 `0`；禁止路径（`packages/|plugin/|tasks/gap-ac1063|tasks/gap-ac1064`）命中 `0`。⚠️ **不混淆**：`AC-1062` / `AC-1064` 现为 `achieved`（`48ff51ccb 09:18:08+08` / `ff0600f13 09:35:32+08`）是 **goal driver 在写提交之后**按判据变绿翻转的，**不是写面所为**；AC6 比的是写提交的父/子，逐字未变。
- **AC7** 第一半 ✅（`task-schema-check` → `N/A legacy`，`1 total, 0 pass, 1 N/A-legacy, 0 fail`，exit 0）；第二半 ❌（`task check` → `acChecked=5/7`），它与 AC5 同源，**不是形状缺陷**。
- 预合并面（本 worktree）：`git merge develop` 干净（0 冲突）；`registry-bare-filename-scan --check` exit 0；`scripts/test.sh --for-task gap-ac1057-supersede-never-applied --allow-thin` → **32 pass / 0 fail**；`anti-drift-touches-check --merge-target goal/GOAL-927` → `ANTI-DRIFT OK (0 actual file(s))`。

### 6. 所需裁定（⛔ 执行者不做）

AC5 的字面条款与本仓 **pass 1 的既有、且被注释声明的设计**冲突——`goalRoundCriteriaOf` 的注释逐字写着：「pass 1 是『active GOAL 名下的**全部** AC』（`runGoalRound` 的筛选条件逐字相同——⛔ 不是 `inScopeAcsOf`：那个还会把 draft/superseded/retired 排除掉，**而 pass 1 照样会 gate 它们**，用它会**低估**派生界）」（`plugin/scripts/goal-driver.ts:3740-3748`）。⇒ superseded 记录被**再评**是当前代码的**声明行为**，不是竞态、也不是本任务写面的失败。两条路都要 manager / 人裁定：

- **(a) 改机制**：让 pass 1 尊重 AC status（`inScopeAcsOf` 或等价谓词），并同步 `goalRoundCriteriaOf` 的看门狗界。改的是 `plugin/scripts/goal-driver.ts`（影响全部 goal），**不在本任务 Touches**，应另立任务。
- **(b) 改判据口径**：把 AC5 与 DoD 第三条从「gate 事件为零」改为直接量「写后 0 条 spawning + 无新任务」，后者**已实测为真**。建议替换文本（供人/manager 采用；⛔ 执行者**未**自行应用）：
  `AC5 循环不再重派：写提交之后 .quay/goal-filing.jsonl 中该 AC 的 spawned 条数 = 0，且 grep -l '^goal_ac: AC-1057$' tasks/*.md 命中的任务其 add 提交均早于写提交。`

在裁定落地前，本任务**按字面不能 done**：AC5 与 AC7（耦合）保持 `- [ ]`，其余五条已核。已落地部分（AC-1057 → `superseded` + 书面理由 + criterion 未动）不受影响，且正是 AC-1064 的 origin 语书本意。


## Acceptance Criteria

- [x] AC1 写面预演可接受且无副作用：`goal write AC-1057 --status superseded --superseded-by AC-1064 --reason '<理由>' --actor <id> --store --dry-run --root /data/home/yale/work/quay` exit 0，投影含 `"status": "superseded"` 与 `"supersededBy": ["AC-1064"]`；同一时刻 `grep -nE '^(status|superseded-by):' goals/AC-1057-*.md` 仍只有 `status: achieved` 且无 `superseded-by:`。贴命令、exit、投影、grep 原文四处。　**实测 2026-12-25T01:14:56Z：exit 0；投影 `{"id":"AC-1057","status":"superseded","supersededBy":["AC-1064"],"statusLogLast":{"from":"achieved","to":"superseded","actor":"worker:gap-ac1057-supersede-never-applied"}}`；同一时刻 `grep -nE '^(status|superseded-by):' goals/AC-1057-*.md` → `6:status: achieved`（单行，无 superseded-by）；同一时刻 `git status --porcelain -- goals/` 为空。**
- [x] AC2 真写 + 读回：去掉 `--dry-run` 后 `goal get AC-1057 --json --store` 的 `status` = `superseded`、`supersededBy` = `["AC-1064"]`、`statusLog` 末条 `from` = `achieved` / `to` = `superseded`；`reason` 逐字含 `AC-1064`、`exit-3`、`criterion` 三个词（`grep -c` 各 ≥1），并写出本轮两行实测读数。同时贴 `git log -1 --format='%h %s' -- goals/AC-1057-*.md` 与 `git status --porcelain -- goals/ tasks/`（须为空）。　**实测：`status`=superseded；`supersededBy`=["AC-1064"]；末条 `from`=achieved / `to`=superseded（at 2026-12-25T01:15:02.892Z，actor worker:gap-ac1057-supersede-never-applied）；reason 词频 `AC-1064`×8、`exit-3`×1、`criterion`×3；提交 `968251f65 goals: AC-1057 status achieved→superseded by cli:3804905`；两行实测读数见 Finding 末段。**⚠️ 偏差（逐字记）：`git status --porcelain -- goals/` **空**，`-- tasks/` **非空** —— 两处未提交改动**先于本会话**且**不是本任务所写**：`M tasks/gap-ac1063-ac-supersede-mirror-not-in-evaluated-store.md`（driver 写的 `## Blocker … 01:10:13.429Z`）、`M tasks/gap-goal927-meter-not-evaluated-exit3.md`（driver 写的 `## Blocker … 00:04:30.914Z`）。本任务自己的 `tasks/<id>.md` 由 ABI 自行提交。写面本身没有留下任何未提交残留（pathspec-limited 提交可核）。
- [x] AC3 判据未被 re-anchor：令 `C=$(git log -1 --format=%H -- goals/AC-1057-*.md)`，`diff <(git show $C^:goals/AC-1057-*.md | grep -E '^(criterion|expect|timeoutMs):') <(git show $C:goals/AC-1057-*.md | grep -E '^(criterion|expect|timeoutMs):')` 输出为空；`git diff --stat $C^..$C` 只含 `goals/AC-1057-*.md`（⛔ 无 meter / AC-1059 / AC-1064 / 其它记录改动）。　**实测 `C=968251f6546cad618a078162ffbb8c3e6b615eff`：两侧各 **3 行**（正控：criterion / expect / timeoutMs 都取到了，⛔ 不是两侧皆空的假通过），diff 输出为空、exit 0；`git diff --stat $C^..$C` = 1 file changed, 25 insertions(+), 1 deletion(-)，name-status 仅 `M goals/AC-1057-…`；改动 hunk 只有 `-status: achieved` / `+status: superseded` / `+superseded-by: [AC-1064]` / `+statusLog` 一条。**
- [x] AC4 不再在域、分母非空：用 `goal-driver.ts:618` 同口径枚举 GOAL-927 的 AC（`status ∈ {active, achieved, needs-human}`），输出为 **3 条且逐条点名 `AC-1059,AC-1062,AC-1064`、不含 `AC-1057`**（写前同一条命令的读数是 4 条，一并贴出作为对照）。贴命令与两份输出。　**实测（脚本直接 `import { inScopeAcsOf } from goal-driver.ts` + `listGoalRecords` 原函数，⛔ 未重写谓词）：写前 `count=4, ids=["AC-1057","AC-1059","AC-1062","AC-1064"]`（statuses achieved/achieved/active/active）；写后 `count=3, ids=["AC-1059","AC-1062","AC-1064"]`，`evaluated:true`。**
- [ ] AC5 循环不再重派（正臂：写前该读数为 1）：写提交时间戳之后，`.quay/gate-events.jsonl` 中 `item_id=AC-1057` 的事件条数 = 0，且 `grep -l '^goal_ac: AC-1057$' tasks/*.md` 中无 `createdAt` 晚于该提交的任务；若 goal driver 未在跑（`.quay/goal-driver.pid` 非活），改跑 `node --experimental-strip-types plugin/scripts/goal-driver.ts --root /data/home/yale/work/quay --once --json` 一轮，贴其对 AC-1057 的决策/立案计数为 0 与整轮 `--json` 输出片段。　**❌ 不勾：第一半被证伪（写后 3 条事件，其中 2 条来自写之后才开始的轮；截至 01:40:27Z 仍为 3 且会随每轮增长），根因是 pass 1 的 `selectCriterionSet`（`goal-driver.ts:4433`）无 status 过滤 ⇒ superseded 记录只要所属 GOAL 仍 active 就每轮被 gate。正臂读数为写前 44 条（最近 5 条 00:21:14Z / 00:39:31Z / 00:40:39Z / 00:58:34Z / 01:02:31Z），写后 3 条（01:16:26.611Z / 01:33:44.160Z / 01:33:47.197Z）。第二半（立案）通过：写后 `.quay/goal-filing.jsonl` 对该 AC 0 条 spawning，创建提交全部早于写提交（`createdAt` 在本 schema 不存在 ⇒ 用 add 提交取同一语义）。详见 Finding §2 与 §4。**
- [x] AC6 未用放松换绿：`grep -c '^timeoutMs:' goals/AC-1059-*.md goals/AC-1064-*.md` 均为 0；`grep -nE '^status:' goals/AC-1062-*.md goals/AC-1064-*.md` 与写前逐字相同（贴两行）；`git diff --stat` 不含 `packages/`、`plugin/`、`tasks/gap-ac1063*`、`tasks/gap-ac1064*`。　**实测：`grep -c '^timeoutMs:'` = `…AC-1059…:0` / `…AC-1064…:0`；`AC-1062` 与 `AC-1064` 的 `status: active` 在写提交父提交（PRE）与写提交（POST）四处逐字相同；写提交 `show --stat` 中 `packages/|plugin/|tasks/gap-ac1063|tasks/gap-ac1064` 命中数 0（grep exit 1 ⇒ 打印 `clean: no forbidden path`）。**
- [ ] AC7 shape/schema：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac1057-supersede-never-applied.md` exit 0；`"$QUAY_CLI" task check gap-ac1057-supersede-never-applied --json` 的 `missing` 为 `[]`。　**第一半 ✅：`task-schema-check` → `N/A legacy (no schema marker)`，`1 total, 0 pass, 1 N/A-legacy, 0 fail`，exit 0。第二半 ❌ 且**不是形状缺陷**：写后 `task check` 实测 `{ok:false, acTotal:7, acChecked:5, dodTotal:0, reason:"5/7 AC checkboxes checked"}` —— 未勾的两条正是 AC5 与 AC7 本身（AC7 的 `missing` 与 AC5 的真实状态耦合）。形状/ABI 面已由第一半与 `acChecked/acTotal` 报出，⛔ 不另造一个假的空 `missing`。**

## Definition of Done

- AC-1057 在 driver 读的那棵树（主 store）上是 `superseded` + `supersededBy: [AC-1064]`，`statusLog` 里有一条**读得懂**的书面理由（取代依据 + 互斥性 + 未 re-anchor），⛔ 不是一行 `obsolete`；criterion 字节未变。
- 这次翻转由 store 自己的写面产生：有 pathspec-limited 提交、`git status` 干净；⛔ 不是手改 `goals/*.md`，也不是 ABI 静默丢 `--reason` 的那条路。
- driver 不再为 AC-1057 立案或再评：写后事件流对该 AC 为零、在域枚举已 3 条不含它，其余三条仍在（没有把整条 goal 弄成空集）。
- 覆盖因 AC-1064 而保留、不因 supersede 消失：AC-1064 继续对真正 spawn 的臂要求 record 期限（其 AC4 检测臂仍活），AC-1054 的 240000 慢臂期限未动，⛔ 没有任何 `timeoutMs` 被为了让判据变绿而补在非 spawner 上。

## Dark axis (ADR-007)

该轴仍暗,理由:本任务不改任何代码（唯一产物是一条 goal 记录的 status/statusLog 与 driver 读数），L_D/L_G 读的是包依赖结构与值环，对这份 delta 取不出有意义的数值读数。

## Touches

- goals/AC-1057-every-goal-927-acceptance-arm-that-shells-out-must-declare-i.md
- tasks/gap-ac1057-supersede-never-applied.md

**为什么没有测试文件**：本条不改任何代码，产物是 store 记录的状态与 driver 的读数；判定器就是 AC-1057 所属 goal 的 driver 谓词（`goal-driver.ts:618`）与事件流本身。另加单测／并行脚本＝第二套机制（沿 `gap-goal927-ac-record-timeoutms` 的既定纪律）。⛔ 也不为本条新写 mirror 机制（生成器归在飞两案）。

## Blocker

**2026-12-25T01:42:27.924Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 5/7，剩余未勾 2）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：b0dd103a-766a-4baa-89bd-54e8c5fcd441


## Finding（续做轮 3，2026-12-25T02:05Z）：AC5 第一半是**永久不可满足**，不是"当前红"

本轮（同一 worktree `task/gap-ac1057-supersede-never-applied`，HEAD `e471e32b5` = 合入 develop `99e4e207b`）逐条复验，读数全部重新取，⛔ 不复述上两轮：

- **AC1 ✅** `goal write AC-1057 … --store --dry-run` ⇒ **exit 0**；投影含 `"status": "superseded"` / `"supersededBy": ["AC-1064"]`；盘上 `6:status: superseded`（dry-run 未改盘）。
- **AC2 ✅** `goal get AC-1057 --json --store` ⇒ `status=superseded`、`supersededBy=["AC-1064"]`、`statusLog` 末条 `2026-12-25T01:15:02.892Z from=achieved to=superseded`（actor `worker:gap-ac1057-supersede-never-applied`）；reason 含 `AC-1064` / `exit-3` / `criterion`；写提交 `968251f65`；`git status --porcelain -- goals/` 空。
- **AC3 ✅** 正控（显式文件名，⛔ 不用 `*`）：父提交 3 行 / 写提交 3 行（`criterion` L9 / `expect` L26 / `timeoutMs` L77 vs L53），`diff` 输出为空、exit 0；`git diff --stat 968251f65^..968251f65` = 1 file, 25+/1-，name-status 仅 `M goals/AC-1057-…`。
- **AC4 ✅** 直接 import `inScopeAcsOf` + `listGoalRecords`（⛔ 未重写谓词）⇒ `count=3`、`["AC-1059","AC-1062","AC-1064"]`（均 achieved），不含 AC-1057。
- **AC5 ❌（且不可能回绿）** 写提交 `01:15:02.892Z` 之后 `item_id=AC-1057` 的 GateEvent = **5 条**：`01:16:26.611Z` / `01:33:44.160Z` / `01:33:47.197Z` / `01:53:47.871Z` / **`01:56:32.907Z`**（上轮 3 条，本轮 40 分钟内 **+2**；全部 `verdict: fail`，reason 均 `…: AC-1059,AC-1064`）。第二半 ✅：写后 `.quay/goal-filing.jsonl` 对该 AC **0** 条 spawn；`grep -l '^goal_ac: AC-1057$' tasks/*.md` 的 3 个文件其 add 提交均早于写提交。goal-driver PID 3382796 本轮存活（ELAPSED 2h17m）⇒ 这不是竞态抖动。
- **AC6 ✅** `grep -c '^timeoutMs:'` ⇒ AC-1059 `0` / AC-1064 `0`；写提交内 `packages/|plugin/|tasks/gap-ac1063|tasks/gap-ac1064` 命中 **0**。
- **AC7** 第一半 ✅（`task-schema-check` ⇒ `N/A legacy`，`1 total, 0 pass, 1 N/A-legacy, 0 fail`，exit 0）；第二半 ❌（`task check` ⇒ `{ok:false, acTotal:7, acChecked:5}`），与 AC5 耦合。

### 本轮新结论（它改变处置路径）

`.quay/gate-events.jsonl` 是 **append-only**（本轮实测 942696 行 / 295 MB；`gate-event-store.ts` / `gate-log.ts` 内**没有** truncate / rotate / retention 任何一处）⇒「写提交时间戳之后的条数」**只会增长，不可能回到 0**。

⇒ §6 的路径 **(a)（让 pass 1 尊重 AC status）也不足以让 AC5 变绿**：它只能止住未来的事件，改不了已经落盘的历史读数。上一轮把 (a) 列为两条出路之一，本轮**排除它**。
⇒ 剩下只有 **(b) 把 AC5 改成直接量**（建议文本见 §6；实测为真的那半是「写后 0 条 spawn + 无新任务」）或 **retire 本任务**。两件都是 manager / 人 的裁定；执行者不得单方面改判据（`CLAUDE.md`「an executor may not loosen that definition unilaterally」）。
⇒ 已落地部分（AC-1057 → `superseded` + 书面理由 + criterion 逐字未动）不受影响，正是 AC-1064 origin 的书面终态；受影响的只是**判据口径**本身。

### 预合并面（本轮实测，本 worktree）

`git merge --no-edit develop` ⇒ 干净、0 冲突；`registry-bare-filename-scan.ts --check` ⇒ `PASS … none in dead set (after=15)`（exit 0）；`scripts/test.sh --for-task gap-ac1057-supersede-never-applied --allow-thin` ⇒ **exit 0**，`tests 32 / pass 32 / fail 0`；`anti-drift-touches-check --merge-target goal/GOAL-927` ⇒ `ANTI-DRIFT OK … 0 actual file(s)`；scoped-gate cache 已写（`developSha=99e4e207b5112d6ed3dc6aff58a69334cdae382d`）。

**补记（同轮，02:06Z）**：上一段引用的 `ELAPSED 2h17m` 来自 09:14 那份证据文件（旧读数，硬规则 4c：引用的量要在落笔当轮取一次）。本轮直读为：`ls -ld /proc/3382796` ⇒ 目录存在（进程存活）；`ps -eo pid,etime,args | grep -F goal-driver.ts` ⇒ 无输出（ps 的 args 面与 /proc 不同形，故以 /proc 直读为准）。结论不变：goal-driver 仍在跑，事件流仍在增长。
## Needs-Human

**执行 2026-12-25T02:06:25.605Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 5/7，剩余未勾 2）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：62957d0c-c838-444e-a2fc-c977fc2bc27a
