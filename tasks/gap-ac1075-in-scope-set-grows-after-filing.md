---
id: gap-ac1075-in-scope-set-grows-after-filing
title: AC-1075 在域集合在立案之后才长大：AC-1097 draft→active 使既有 needs-human 载体落红（写入面只判创建）⇒
  放宽派生输入 + 补齐该载体
status: ready
labels:
  - gap
  - defect
  - mechanism
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1075
---
## Proposal

### 本轮 red 读数（实跑，cwd=`/data/home/yale/work/quay`，2026-12-28T23:01Z）

```
$ node packages/quay/bin/quay.js goal gate AC-1075 --json
"verdict": "fail"
"reason": "acceptance failed (exit 1) — UNMET: 1 of 2 task(s) name an active/achieved AC of an active
 goal without declaring goal_ac: gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md
 [needs-human] names AC-1097"
```

`judged=2` ⇒ 不是 `measured-empty`；criterion 真的点名一条载体。

### 为什么红：在域集合在【立案之后】才长大，而写入面只判【创建】

| 时刻（+08） | 事件 | 证据 |
|---|---|---|
| 2026-12-29 03:08:15 | `goals/AC-1097-….md` 由 `quay goal write` 创建，`status: draft` | `git show ad09237ff:goals/AC-1097-*.md \| grep -m1 '^status:'` ⇒ `status: draft` |
| 2026-12-29 04:48:32 | `tasks/gap-meta-call-ac-1097-…md`（`needs-human`）由 `task_write` 立案，标题点名 AC-1097，**无** `goal_ac` | `git log -- tasks/gap-meta-call-ac-1097-…md` ⇒ `task_write by cli:4017890` |
| 2026-12-29 06:34:50 | AC-1097 `draft→active` | `git log -- goals/AC-1097-*.md` ⇒ `goals: AC-1097 status draft→active by cli:34176` |

立案那一刻 AC-1097 不在写入面的集合里（`AC1075_AC_STATUSES = {active, achieved}`，`packages/quay/src/goal-ac-write-face.ts:354`）⇒ `judgeGoalAcOnCreate` 给 `allow`（`why: "the title names no in-scope goal AC"`）。06:34 的激活是一次 **goal store 写入**，不经过任何任务写入面 ⇒ 没有第二次判定，载体此后一直缺字段。**不是某条载体漏了字段，是「判定所在的面」与「集合生长的面」不是同一个面。**

### 已有邻居任务认领了这次命中的那条，本任务只认领它没覆盖的那半边

<!-- dedup-ref --> `tasks/gap-ac1099-draft-superseder-out-of-scope-reading.md`（`status: ready`，`goal_ac: AC-1099`）已经认领**今天这条载体**，Touches 与本任务的三份源文件 + 同一载体重叠；它的加宽臂是 AC-1099 criterion 原文的那一支：**`status: draft` 的 AC，其 `supersedes` 里有一个 `achieved` 目标**（`goals/AC-1099-*.md` 的 `draftSuperseders`）。AC-1097 恰是这样一条（`supersedes: [AC-1074]`，AC-1074 已 achieved）⇒ **那一支落地并把该载体补上 `goal_ac: AC-1097` 之后，AC-1075 的 criterion 会自己转绿。** 该任务体自己也写明「两条判据共用这一条修复」。

⇒ 粒度决策：**separate（不合并）**，理由三条：① 验收相互独立（AC-1099 的 criterion 判 draft-superseder 这一支，AC-1075 的 criterion 判 active/achieved 那一支），本任务的 AC 不能在邻居任务的体里被正确表达；② 本任务**不重复**邻居的两件事——补那条载体、加 superseder 臂（下面第 4/5 条是「先读、已存在就不写」，⛔ 不抢同一行）；③ 本任务认领的是**同一机制的普遍半边**：**任何** `status: draft` 的 AC（⛔ 不要求它 `supersedes` 过 achieved 记录）在立案之后被激活，都会重演同一条红。今天 `goals/` 里有 **8 条 draft AC**（`grep -l '^status: draft' goals/AC-*.md | wc -l` ⇒ 8），邻居的臂对其中 7 条不生效。

**重叠面与串行**：两任务的 Touches 共有 `packages/quay/src/goal-ac-write-face.ts` 与 `packages/quay-native/test/goal-ac-write-face.test.mjs`（同一读数、各自加臂）。调度器按 Touches 串行 ⇒ 后落地者必须**在先落地者已有的读数/测试上叠加**，⛔ 不另写一份读数；若邻居已加完 superseder 臂，本任务只加 draft 臂并保留它那一支。

### 实测总体（不只看被点名那一条）

与 criterion 同一谓词、但把「有无 `goal_ac`」拆开数一遍（2026-12-28T23:00Z）：

```
judged (queued/human-held task whose title names an AC): 7
current violations: 1  -> gap-meta-call-ac-1097-…  [needs-human]  AC-1097
latent (names an AC of a non-active GOAL, no goal_ac): 2
  gap-goal929-exit-worker-role-permission-invariance-uncovered.md [needs-human] AC-1088,AC-1089 (achieved, GOAL-929 achieved)
  gap-goal931-pec013-exit-clause-in-scope-carrier.md              [needs-human] AC-1095        (achieved, GOAL-931 achieved)
其余 4 条已声明 goal_ac。
```

⇒ 活的红 1 条（邻居认领）；另 2 条「今天不在域、GOAL 一旦重新 `active` 就落红」的载体。`goals/GOAL-*.md` 的 `statusLog` 里 `to: active` 且 `from` 非 `draft` 的转换实测 **6 次**（如 `GOAL-009: achieved→active`）⇒ GOAL 重新激活不是假想形状。

### 提案（扩同一个读数，⛔ 不新造读数、不新造判官）

1. **`acInScopeIds` 加「非终态」臂**（`packages/quay/src/goal-ac-write-face.ts`）：在现有 `status ∈ {active, achieved} ∧ goal status = active` 之外，再加 `status === "draft"`（⛔ 不读该 draft 的 `goal:` / GOAL status —— 一条 draft 的 AC 正是「将来会进在域集合」的那一类，读 GOAL status 会给这条轴加一个会变的输入）。
   - `superseded` / `retired` / `needs-human` **不进**：那是「这条 AC 不再需要 owner」的界定。
   - 三态照旧（硬规则 3b）：目录读不出 ⇒ `evaluated:false`；单文件读不出 / 无 `id` 行 ⇒ 进 `unreadable[]`，其余仍是真读数。
   - ⛔ **不动判官**（`judgeGoalAcOnCreate` 的 derive/allow/reject 语义零改动）：加宽的是**读数**，与邻居任务同形（它也是在读数的集合里加臂）。写一句注释说明**写入面允许比 criterion 严**（它写的是链接，criterion 只读人口），⛔ 反过来不行。
   - ⛔ **不动 criterion**：AC-1075 的 criterion 文本零改动（那是重锚，禁）。
2. **为什么这是同一个读数的第三个臂，而不是新读数**：`acInScopeIds` 的非测试消费者全库只有 `packages/quay-native/src/store.ts:2081`（+ write-face 的测试文件）⇒ 5b 的同源扫点只有一个落点；再加一个 `*DerivableIds` 读数就是两份 title→AC 人口读数，正是 `AC_ID_TOKEN_RE` 那条「⛔ 没有第二份读数」纪律要防的形态。
3. **接线**：`store.ts` 的创建分支（现 :2075-2098）零改动（它已经把 `acInScopeIds` 传进判官）。⛔ 不加新 gate/preflight/checker/进程。
4. **存量载体：先读，已存在就不写**（⛔ 不与邻居抢同一行）：dispatch 时先
   `grep -c '^goal_ac: AC-1097$' tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md`
   - 已是 1 ⇒ **本任务不改该文件**，Evidence 记下它是哪个 commit 补的（`git log -1 --format='%h %s' -- tasks/gap-meta-call-ac-1097-…md`）；
   - 仍是 0 ⇒ 用 `task_write` 补顶层 `goal_ac: AC-1097`（值来自载体正文 `## Finding` 首句 "AC-1097 (draft, GOAL-927) declares supersedes AC-1074…"，⛔ 不按「标题里第一个 id」盲取），只加一行，⛔ 不改 `status`、⛔ 不动 `**PARKED**` 与任何裁定正文。

### 既有期望：一条都不翻（本臂只收 `draft`，既有 fixture 一条都不是 draft）

逐条核对 `packages/quay-native/test/goal-ac-write-face.test.mjs` 的既有派生臂：

- `AC-1075-2`（:595，AC `achieved` + GOAL `achieved` ⇒ 不派生）：AC 不是 draft，第一臂仍要求 GOAL `active` ⇒ **结果不变**。
- `AC-1075-3`（:603，AC `superseded` ⇒ 不派生）：终态 ⇒ **不变**。
- `AC-1001-5` 的「id count 0」臂（`AC-998 old debt`，记录不存在）：读数里没有这个 id ⇒ **仍不派生**。

⇒ ⛔ 一条既有期望都不需要改；本任务**只新增**臂。要新增的取假臂见 ## AC 第 2 条（`superseded`/`retired`、不存在的 id、多 id reject），它们保证加宽不是恒真。

**代价（如实记录，⛔ 不为它改 reject 语义）**：标题点名 ≥2 条在域 AC 仍 `reject`（不猜）。加了 draft 臂之后，一条「标题同时提到两条 draft AC」的立案会被拒 —— 既有的 reject 提示已经给出可恢复路径（显式声明 `goal_ac` 或改标题）。今天实测 **0 条**（queued/human-held 任务里点名 ≥2 条 draft AC 的：0）。

### 残余（如实写，⛔ 不夹带）

- 立案时 AC 记录**尚不存在**（先立案、后建 AC 记录）：读数里没有这个 id ⇒ 仍会漏。今天实测 **0 条**（7 条点名 AC 的载体里 0 条点的是不存在的记录）。处置沿用上一轮任务记录的方式：criterion 转红 ⇒ 补字段。
- criterion 只读标题**首行**（它的 `f(fm,"title")` 逐行取首条），写入面判官读 YAML 解析后的完整 title ⇒ 只出现在折叠续行里的 AC id 会被派生但 criterion 不要求。今天实测 **0 条**（本轮命中的 `AC-1097` 在首行）。⛔ 本任务不修它（改 criterion 的读法 = 重锚）。
- 派生出的 `goal_ac` 可能指向一条此后被 supersede 的 AC（历史指针）。读侧只对在域 AC 使用它 ⇒ 接受。

## AC

- [ ] **加宽在真实存储面生效（不是纯函数回声）**：`node --no-warnings --experimental-strip-types --test packages/quay-native/test/goal-ac-write-face.test.mjs` ⇒ `# fail 0`，且新臂断言的是**盘上写出的 frontmatter 字节**（读回 `tasks/<id>.md`）与 `HEAD` blob，⛔ 不拿判官返回值当证据。
- [ ] **正臂 + 取假臂各一条，且都能取假**：① fixture 一条 `status: draft` AC（GOAL 随意，含 GOAL `draft` 与 GOAL `active` 两种）⇒ `acInScopeIds().ids` 含它，创建一条标题点它、无 `goal_ac` 的 `needs-human` 任务 ⇒ 盘上字节带 `goal_ac: <该 AC>`；② 同 fixture 把 AC 改成 `superseded`（或 `retired`）⇒ 不在 `ids`、不派生；③ 标题只点一条**不存在**的 AC id ⇒ 不派生（这一臂必须存在，⛔ 不许把「不派生」的取假能力删掉）。把新臂回退（从 `acInScopeIds` 去掉 draft 分支）后 ① 必须红、②③ 必须仍绿；两次读数都贴进 Evidence。
- [ ] **不重复邻居的工作**：dispatch 时先读 `grep -c '^goal_ac: AC-1097$' tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md`；若已是 1，`git show --numstat` 本任务落地提交对该文件 ⇒ 无该文件（本任务零改动），并在 Evidence 记下补字段的 commit；若仍是 0，本任务补一行后 `git show --numstat --format=''` 对该文件 ⇒ `1 0`，且 `grep -c '^status: needs-human$'` ⇒ 1、`grep -c '^\*\*PARKED\*\*'` ⇒ 1。两种情况下 Evidence 都要引载体 `## Finding` 的原句作为 AC-1097 的依据。
- [ ] **criterion 转绿 + 不是 measured-empty**：从 `goals/AC-1075-*.md` 取 `criterion:` 逐字执行 ⇒ exit 0 且 stdout `{"judged":2,"unlinked":0,"population":"measured",...}`（`judged ≥ 2`、`scan.goalFiles`/`scan.taskFiles` > 0）；`node packages/quay/bin/quay.js goal gate AC-1075 --json` ⇒ `"verdict": "pass"`。Evidence 写清这次转绿是**哪一条 commit 补的那一行**带来的（⛔ 不把邻居的或自己的功劳混着写）。
- [ ] **单一读数 + 不动 criterion 谓词**：`grep -c 'AC_ID_TOKEN_RE' packages/quay-native/src/store.ts` ⇒ 0；`grep -c 'function acInScopeIds\|export function acDerivableIds' packages/quay/src/goal-ac-write-face.ts` ⇒ 1（⛔ 无第二份人口读数）；`git diff --name-only <merge-base>..HEAD | grep -c '^goals/'` ⇒ 0。
- [ ] **残余带读数**：Proposal「残余」两条各带一条可复跑命令与今天的值（AC 记录尚不存在 = 0；只出现在折叠续行 = 0）。

## DoD

- [ ] 上面 6 条 AC 全部实跑，每条把 command + exit code + 关键 stdout/stderr 摘录贴进 Evidence（⛔ 不写「测过了」「已实现」）。
- [ ] **判据能取假（回退臂）**：把 `acInScopeIds` 的 draft 分支去掉后，①「draft AC ⇒ 派生」e2e 臂必须红；② **criterion 仍然 pass**（那次的绿来自载体补字段，不是来自加宽）。两次读数都贴，⛔ 只贴绿的那次。
- [ ] **不替人作裁定、不抢行**：若载体由本任务补，diff 只有新增的一行 `goal_ac`，`status` / `**PARKED**` / `## Finding` / `## 人的裁定` 零改动；若载体已由邻居补过，本任务对该文件零改动并记录 commit。
- [ ] **只新增、不改既有断言**：`git diff <merge-base>..HEAD -- packages/quay-native/test/goal-ac-write-face.test.mjs | grep -c '^-'` 里**没有**删除既有断言行（只允许 `-` 出现在本任务新臂的上下文行/或完全无 `-`）；新增的每条取假臂在 Evidence 里有「去掉 draft 分支 ⇒ 红」与「保留 ⇒ 绿」两次读数。
- [ ] **ADR-007 暗轴**：写清该 diff 是否进入 `L_D`/`L_G` 的边集；不进入就写「不进入该图」，⛔ 不写成 0。

## Touches

- `packages/quay/src/goal-ac-write-face.ts`
- `packages/quay-native/test/goal-ac-write-face.test.mjs`
- `tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md`
- `tasks/gap-ac1075-in-scope-set-grows-after-filing.md`

## Evidence

（执行者填写。每条 = command + exit code + 读数摘录。⛔ 不写「测过了」「已实现」。）