---
id: gap-ac1058-criterion-key-mismatch-and-ac-supersede-mirror-unwritten
title: AC-1058 的判据读非正本键 `supersededBy:`（盘上是 `superseded-by:`）⇒ 4 对已镜像声明被误报、恒
  exit 1；且 criterion 记录的 `supersedes` 从不镜像到目标（`goal-store.ts:1336` 的
  `isGoalRecord` 门）⇒ 另有 12 对真单向（双向都有）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1058
---
**一句话**：AC-1058 的判据现在**不可能**取到真值——它在 AC 记录 frontmatter 里找 `supersededBy:`，而 canonical goal store 写的是 `superseded-by:`（`goal-store.ts:718` 写、`goal-store-reads.ts:145` 读），所以 4 对**已经镜像**的声明被报成单向；同时 criterion 记录写 `supersedes` 时镜像从不落到目标（`goal-store.ts:1336` 的 `isGoalRecord &&` 门），盘上另有 12 对真单向，两个方向都有。前者是判据读错键（恒假），后者是写面缺臂（声明静默无效）——都不是"再跑一次"能消除的。

## Finding

### 一、本轮读数（canonical store = `/data/home/yale/work/quay/goals`，cwd = `/data/home/yale/work/quay`）

原样执行 `goal_get AC-1058` 返回的 criterion：

```
UNMET: 14 one-way supersede declaration(s): AC-1024 supersedes AC-1013 ... | AC-979 supersedes AC-978
EXIT=1
```

其中 4 条是**误报**——目标记录在盘上早已镜像，只是键名不是判据要找的那个：

| superseder | target | target 盘上实有 |
|---|---|---|
| AC-1024 | AC-1013 | `status: superseded` + `superseded-by: [AC-1024]` |
| AC-908 | AC-361 | `status: superseded` + `superseded-by: [AC-908]` |
| AC-921 | AC-918 | `superseded-by: [AC-921, AC-923]` |
| AC-923 | AC-918 | 同上 |

实跑计数：`grep -rl '^supersededBy:' goals/ | wc -l` = **0**；`grep -rl '^superseded-by:' goals/ | wc -l` = **5**（4 条 AC + GOAL-004）。判据 `listOf("supersededBy")` 一个也读不到 ⇒ 只要 `supersedes` 非空就恒 exit 1，**报告的绿红与 store 真实状态无关**（硬规则 4c 的恒假形态；它的 exit 3 分支也只覆盖"无声明"）。

### 二、只把读的键换成 canonical `superseded-by` 后的真实读数（同一 store）

```
{"declarations":20,"oneWayWithCanonicalKey":12}
AC-1044 -> AC-1042 unmirrored
AC-1050 -> AC-985 unmirrored
AC-273 <- AC-285 unmirrored
AC-273 <- AC-284 unmirrored
AC-922 -> AC-920 unmirrored
AC-926 -> AC-919 unmirrored
AC-938 -> AC-934 unmirrored
AC-939 -> AC-937 unmirrored
AC-949 -> AC-947 unmirrored
AC-950 -> AC-949 unmirrored
AC-978 -> AC-972 unmirrored
AC-979 -> AC-978 unmirrored
```

⇒ 修键只去掉 4 条误报，**剩 12 对真单向**，且两个方向都在漂：

- 10 对正向：superseder 声明了 `supersedes`，目标没有 `superseded-by`；
- 2 对反向：AC-273 盘上是 `status: superseded` + `superseded-by: [AC-285, AC-284]`，而 AC-284 / AC-285 记录里 `grep -c '^supersedes:'` = **0**。

### 三、写面为什么长不出镜像

- `packages/quay/src/core/goal-store.ts:922` 把 `supersedes` 原样写进**声明者自己**的 frontmatter；
- 镜像只发生在 `:1336` 的 `if (isGoalRecord && nextStatus === "active")` 分支里（`:1350` `flipGoal(oldId, {status:"superseded", supersededBy:[id]})`）⇒ **criterion 记录（`isGoalRecord=false`）永远走不到**；`packages/quay/src/cli/goal.ts:534` 的注释也自认 "`write()` only acts on it for GOALs"。
- `flipGoal` 在目标文件找不到时 `:711-712` 直接 `if (!file) return;` —— 连"哪个目标不存在"都不报（硬规则 3b：找不到不得与"镜像成功"同形）。

### 四、与 AC-1042 那一笔的冲突（必须点名，不能替人裁定）

12 对里 **AC-1044 → AC-1042** 这一对，其终态是**人保留的裁定**：`gap-ac1042-criterion-record-stale-and-supersession-unmirrored`（`needs-human`，`goal_ac: AC-1042`）的 AC1 二选一——retire ⇒ 写 `status: superseded` + `superseded-by: [AC-1044]`；keep ⇒ AC-1042 继续生效并重新落地 2026-12-21 未落地的修复。而 AC-1044 的 origin 逐字写着「`supersedes` declares the replacement only; retiring or re-anchoring AC-1042 remains a human decision and this writes nothing to it」。⇒ AC-1058 的镜像不变量与那条 origin 在 keep 分支上**直接冲突**：要让判据为 0，keep 就必须同时撤掉 AC-1044 的 `supersedes`，否则必须 retire AC-1042。选哪边只能由那笔裁定给出；执行者在本任务里写 AC-1042 的镜像就是替人裁定。故本文只机械修复其余 11 对，AC-1042 那一对保持原状。

<!-- dedup-ref -->
机制去重：`grep -rn '^goal_ac: AC-1058' tasks/` 零命中（本任务即唯一承接者；该 AC 此前无人承接是本 gap 本身）。相邻但机制不同：`gap-ac1042-criterion-record-stale-and-supersession-unmirrored`（needs-human，`goal_ac: AC-1042`）只裁定 AC-1042 这一条记录的终态、并在 `packages/quay/test/goal-store.test.mjs` 钉住**单条** criterion 级 supersedes 的语义；本任务是**全 store 的镜像不变量 + 判据读正本键 + 11 对既有单向的机械修复 + 目标缺席不得静默**。`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches packages/quay/src/core/goal-store.ts --touches packages/quay/test/goal-store.test.mjs --json` 返回 `peers: []`（该 needs-human 任务不在 todo/ready 派发集内），故不合并；两者在 `goal-store.ts` 有先后语义重叠，落地前先读它的裁定结果。

## AC

- [ ] **AC1（判据读正本键，三态都可取到）**：把 AC-1058 记录里的 criterion 改为读 canonical 键 `superseded-by`（块列表与内联列表都读），AC 的标题/expect 语义不变；用同一份 fixture goal store 实跑三态并贴命令 + 退出码：①全镜像 ⇒ exit 0 且 `oneWay:0`；②删掉其中**一条**镜像 ⇒ exit 1 且**只点名那一对**；③store 不存在或无任何声明 ⇒ exit 3。⛔ 不得用"往 `goals/*.md` 加 camelCase `supersededBy:` 键"来迁就旧判据——那是给同一事实造第二个键名（违反单一正源），只是把漂移换个方向。
- [ ] **AC2（写面：criterion 记录的 `supersedes` 必须产生镜像，且不可静默）**：`packages/quay/src/core/goal-store.ts` 的 `write()` 在 `supersedes` 非空时，把 `superseded-by`（追加去重）与 `status: superseded` 写进每个目标记录，与写自身同一把写锁、同一 dry-run 语义；目标文件不存在时**按名拒绝或落可归因事件**，⛔ 不是 `flipGoal` 现在的静默 `return`。`packages/quay/test/goal-store.test.mjs` 新增正臂（写 AC-B `supersedes:[AC-A]` ⇒ AC-A 盘上 `status: superseded` 且 `superseded-by` 含 AC-B）+ 负臂（同一 fixture 里未被声明的 AC-C 状态不变、无新字段；不存在的目标不静默通过）+ 取假控制（把目标补齐后同一写的行为翻转）。`node --test packages/quay/test/goal-store.test.mjs` exit 0。
- [ ] **AC3（11 对既有单向经机制修复，⛔ 不手改 goal 文件）**：用 store 自己的写面（`quay goal write <target> --status superseded --superseded-by <superseder>` / `goal_write`）修好 9 对正向（AC-985←AC-1050、AC-920←AC-922、AC-919←AC-926、AC-934←AC-938、AC-937←AC-939、AC-947←AC-949、AC-949←AC-950、AC-972←AC-978、AC-978←AC-979）与 2 对反向（AC-284、AC-285 各加 `supersedes: [AC-273]`），逐对贴写入命令与写后 frontmatter 读数。AC-920 当前是 `active` ⇒ 翻成 `superseded` 会改变 GOAL-918 的 active/achieved AC 分母：修复前后各取一次该 GOAL 的 criterion 读数并贴出，说明红绿是否因此变化（⛔ 不许静默改变语义面）。
- [ ] **AC4（AC-1044 → AC-1042 留给人的裁定）**：这一对**不在本任务写**；贴出修复后真实读数（AC1 重锚后的 criterion 在 canonical store 上 `oneWay:1`，唯一命中即这一对），并指向 `gap-ac1042-criterion-record-stale-and-supersession-unmirrored` 的 retire/keep 两分支；该裁定落笔后 `oneWay:0` / exit 0 的最终读数只能在那之后取（待外部）。
- [ ] **AC5（schema + shape）**：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac1058-criterion-key-mismatch-and-ac-supersede-mirror-unwritten.md` exit 0；`"$QUAY_CLI" task check gap-ac1058-criterion-key-mismatch-and-ac-supersede-mirror-unwritten --json` 的 `missing` 为 `[]`。

## DoD

- **AC-1058 的判据在真实 store 上不再有误报**：重锚后的 criterion 跑 canonical store，`oneWay` 从 12 降到 1，唯一剩余是 AC-1044 → AC-1042（人工保留），AC-1013 / AC-361 / AC-918 三条误报从报告里消失；命令、退出码、输出原文贴进记录。
- **镜像由 store 自己写出，不是手改文件的结果**：在临时 workspace store 里经 `goal_write` / `quay goal write` 真实写一次 `supersedes`，目标记录出现 `superseded-by` 且 `status: superseded`，同一 fixture 里另一条未被声明的记录保持原 status（取假控制）；再对 11 对真实修复中的至少一对贴出写入命令与写后读数，证明走的是机制而不是编辑。
- **判据三态都可取到**：AC1 的 ①exit 0 / ②exit 1 且只点名一对 / ③exit 3 三份实跑输出都在记录里；⛔ 不以"文件存在""测试绿""fixture 能产出"代替在 store 上的实跑（硬规则 4 推论三）。
- **没有引入第二键名**：`grep -rl '^supersededBy:' goals/ | wc -l` 仍为 0；新增/变更的键只有 canonical `superseded-by` 与 `supersedes`。
- **AC-1042 的终态没有被执行者替人裁定**：AC-1042 记录保持原状（或变化可归因于那条 needs-human 任务），且记录里写明 AC-1058 exit 0 依赖该裁定（待外部）。
- **三种"不可静默"的情形在读数上可区分**（硬规则 3b）：目标不存在、目标是人保留项、以及修完仍剩 1 对。

## Touches

- tasks/gap-ac1058-criterion-key-mismatch-and-ac-supersede-mirror-unwritten.md
- goals/AC-1058-a-supersede-declaration-between-ac-records-must-be-mirrored.md
- packages/quay/src/core/goal-store.ts
- packages/quay/test/goal-store.test.mjs
- goals/AC-985-goal-918-的判据集不得再把测量丢给未声明的期限-任何-spawn-node-test-的-ac-必须自带-rec.md
- goals/AC-920-unencapsulated-state-端到端跑通-线索器只产-candidate-判断器拒绝-memoized-误报.md
- goals/AC-919-两段契约作为一份可复用模块存在-线索词表不含-confirmed-判断词表三态齐全且互不同形.md
- goals/AC-934-立案生命周期-spawn-filed-not-filed-的可核实终态.md
- goals/AC-937-端到端-driver-自己立案的任务落地并使本-ac-机械翻-achieved.md
- goals/AC-947-goal-914-的机械环活性-goal-round-载体必须按实测节奏推进-驱动停摆不得以旧记录冒充.md
- goals/AC-949-机械环活性按-一整环的最坏工时-判定-合法慢轮不得红-真停摆仍要红.md
- goals/AC-972-goal-918-的主指标载体必须由-机制-周期产出-loop-routines-中有一条其-trigger-spec.md
- goals/AC-978-主指标载体必须由-生产轮次-证明被周期产出-refresh-例程在其自有预算内确有产出回合-而不只是探针规格指向生产者.md
- goals/AC-284-worker-任务-worktree-的分叉点被-merge-base-结构性校验-不再只查分支名.md
- goals/AC-285-github-仓库默认分支实测为-master.md

## Blocker

**2026-12-24T21:21:14.069Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: createGoalStore is 992 lines (lines 623-1614); the ratchet is 900 (measured after extraction: 872; before: 1,517). Re-inlining an extracted sub-surface trips this. [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the goal/GOAL-926 baseline red set: added=packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs,packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：0f193a98-7013-4dd9-92ec-bc09a499a136
