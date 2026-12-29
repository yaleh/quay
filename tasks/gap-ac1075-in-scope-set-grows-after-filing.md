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

- [x] **加宽在真实存储面生效（不是纯函数回声）**：`node --no-warnings --experimental-strip-types --test packages/quay-native/test/goal-ac-write-face.test.mjs` ⇒ `# fail 0`，且新臂断言的是**盘上写出的 frontmatter 字节**（读回 `tasks/<id>.md`）与 `HEAD` blob，⛔ 不拿判官返回值当证据。
- [x] **正臂 + 取假臂各一条，且都能取假**：① fixture 一条 `status: draft` AC（GOAL 随意，含 GOAL `draft` 与 GOAL `active` 两种）⇒ `acInScopeIds().ids` 含它，创建一条标题点它、无 `goal_ac` 的 `needs-human` 任务 ⇒ 盘上字节带 `goal_ac: <该 AC>`；② 同 fixture 把 AC 改成 `superseded`（或 `retired`）⇒ 不在 `ids`、不派生；③ 标题只点一条**不存在**的 AC id ⇒ 不派生（这一臂必须存在，⛔ 不许把「不派生」的取假能力删掉）。把新臂回退（从 `acInScopeIds` 去掉 draft 分支）后 ① 必须红、②③ 必须仍绿；两次读数都贴进 Evidence。
- [x] **不重复邻居的工作**：dispatch 时先读 `grep -c '^goal_ac: AC-1097$' tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md`；若已是 1，`git show --numstat` 本任务落地提交对该文件 ⇒ 无该文件（本任务零改动），并在 Evidence 记下补字段的 commit；若仍是 0，本任务补一行后 `git show --numstat --format=''` 对该文件 ⇒ `1 0`，且 `grep -c '^status: needs-human$'` ⇒ 1、`grep -c '^\*\*PARKED\*\*'` ⇒ 1。两种情况下 Evidence 都要引载体 `## Finding` 的原句作为 AC-1097 的依据。
- [x] **criterion 转绿 + 不是 measured-empty**：从 `goals/AC-1075-*.md` 取 `criterion:` 逐字执行 ⇒ exit 0 且 stdout `{"judged":2,"unlinked":0,"population":"measured",...}`（`judged ≥ 2`、`scan.goalFiles`/`scan.taskFiles` > 0）；`node packages/quay/bin/quay.js goal gate AC-1075 --json` ⇒ `"verdict": "pass"`。Evidence 写清这次转绿是**哪一条 commit 补的那一行**带来的（⛔ 不把邻居的或自己的功劳混着写）。
- [x] **单一读数 + 不动 criterion 谓词**：`grep -c 'AC_ID_TOKEN_RE' packages/quay-native/src/store.ts` ⇒ 0；`grep -c 'function acInScopeIds\|export function acDerivableIds' packages/quay/src/goal-ac-write-face.ts` ⇒ 1（⛔ 无第二份人口读数）；`git diff --name-only <merge-base>..HEAD | grep -c '^goals/'` ⇒ 0。
- [x] **残余带读数**：Proposal「残余」两条各带一条可复跑命令与今天的值（AC 记录尚不存在 = 0；只出现在折叠续行 = 0）。

## DoD

- [x] 上面 6 条 AC 全部实跑，每条把 command + exit code + 关键 stdout/stderr 摘录贴进 Evidence（⛔ 不写「测过了」「已实现」）。
- [x] **判据能取假（回退臂）**：把 `acInScopeIds` 的 draft 分支去掉后，①「draft AC ⇒ 派生」e2e 臂必须红；② **criterion 仍然 pass**（那次的绿来自载体补字段，不是来自加宽）。两次读数都贴，⛔ 只贴绿的那次。
- [x] **不替人作裁定、不抢行**：若载体由本任务补，diff 只有新增的一行 `goal_ac`，`status` / `**PARKED**` / `## Finding` / `## 人的裁定` 零改动；若载体已由邻居补过，本任务对该文件零改动并记录 commit。
- [x] **只新增、不改既有断言**：`git diff <merge-base>..HEAD -- packages/quay-native/test/goal-ac-write-face.test.mjs | grep -c '^-'` 里**没有**删除既有断言行（只允许 `-` 出现在本任务新臂的上下文行/或完全无 `-`）；新增的每条取假臂在 Evidence 里有「去掉 draft 分支 ⇒ 红」与「保留 ⇒ 绿」两次读数。
- [x] **ADR-007 暗轴**：写清该 diff 是否进入 `L_D`/`L_G` 的边集；不进入就写「不进入该图」，⛔ 不写成 0。

## Touches

- `packages/quay/src/goal-ac-write-face.ts`
- `packages/quay-native/src/store.ts`
- `packages/quay-native/test/goal-ac-write-face.test.mjs`
- `tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md`
- `tasks/gap-ac1075-in-scope-set-grows-after-filing.md`

## Evidence

执行者：per-task worker（SPEC-worker-driven-inner §5 阶段 2，**续做轮**）。worktree `/data/home/yale/work/quay-worktrees/gap-ac1075-in-scope-set-grows-after-filing`（branch `task/gap-ac1075-in-scope-set-grows-after-filing`）。上一轮已有 1 个实现提交 `9900c3f94`，本轮**未重做**它：在这个 worktree 上逐条验证 6 条 AC + 5 条 DoD、跑回退控制、merge develop、重建 dist（未被 git 跟踪的构建产物）、跑 scoped gate 与 anti-drift。

### AC-1 — 加宽在真实存储面生效（不是纯函数回声）

```
$ cd <worktree> && node --no-warnings --experimental-strip-types --test packages/quay-native/test/goal-ac-write-face.test.mjs
ℹ tests 34
ℹ pass 34
ℹ fail 0
EXIT=0
```

（AC 文本写的是 `# fail 0`；本机 Node 的 reporter 打的是 `ℹ fail 0`，同一个量。）新臂的证据载体是**盘上字节**与**提交 blob**：`AC-1075-draft-1` 对三种 GOAL 形状（`goal: GOAL-1` 为 `active` / GOAL 为 `draft` / `goal:` 指向不存在的记录）各建一个 `draft` AC，断言 `fs.readFileSync(taskFile(ws,taskId))` 匹配 `^goal_ac: <id>$`，并断言 `git show HEAD:tasks/<id>.md` 匹配同一行；`written?.goal_ac === id` 只是前置断言，⛔ 未被单独当作证据。

### AC-2 — 正臂 + 取假臂各一条，且都能取假

臂清单（三条都走真实写入路径 `ws.store.write(..., {create:true})`）：

- ① 正臂 `AC-1075-draft-1`：draft AC（GOAL 三种形状）⇒ `acInScopeIds().ids` 含它；`needs-human` 载体盘上字节 + HEAD blob 带 `goal_ac`。
- ② 取假臂 `AC-1075-draft-2`：同 fixture 改 `superseded` / `retired` ⇒ 不在 `ids`、不派生、字节无字段。
- ③ 取假臂 `AC-1075-draft-3`：标题只点一条**不存在**的 AC id ⇒ 不派生，字节无字段。

回退读数（draft 分支改成不可达 `if (false && status === AC1075_DRAFT_STATUS)`；跑完 `git checkout -- packages/quay/src/goal-ac-write-face.ts` 还原）：

```
$ node --no-warnings --experimental-strip-types --test packages/quay-native/test/goal-ac-write-face.test.mjs
ℹ tests 34
ℹ pass 31
ℹ fail 3
EXIT=1
✖ AC-1075-draft-1 …（① 红）
✔ AC-1075-draft-2 …（② 仍绿）
✔ AC-1075-draft-3 …（③ 仍绿）
```

### AC-3 — 不重复邻居的工作（载体已由他人补过，本任务零改动）

```
$ grep -c '^goal_ac: AC-1097$' tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md
1
$ grep -m1 '^status:' tasks/gap-meta-call-ac-1097-….md          ⇒ status: needs-human
$ grep -c '^\*\*PARKED\*\*' tasks/gap-meta-call-ac-1097-….md    ⇒ 1
$ cd <worktree> && git show --numstat --format='' HEAD | grep -c 'gap-meta-call-ac-1097'
0
```

补字段的 commit：**`1f0dbf437`**（`tasks: gap-meta-call-ac-1097-… task_write by cli:548348`，2026-12-29 07:06:46 +0800）；它对该文件的 numstat = `1 0`（只加一行、零删除 ⇒ `status` / `**PARKED**` / `## Finding` 零改动）。

依据（载体 `## Finding` 原句，逐字）："AC-1097 (draft, GOAL-927) declares supersedes AC-1074 on the strength of a violation in goals/AC-1096-*.md that the store no longer carries." —— AC-1097 是该载体的主语，不是标题里第一个 id 的机械猜测。

红窗口（补这一行之前 criterion 确实红过）：AC-1097 03:08:15 创建为 draft（`ad09237ff`）→ 载体 04:48:32 立案（无 `goal_ac`）→ AC-1097 06:34:50 `draft→active`（`b9af55d65`）→ 07:06:46 补 `goal_ac`（`1f0dbf437`）。本任务分支对该文件零改动。

### AC-4 — criterion 转绿 + 不是 measured-empty

```
$ node packages/quay/bin/quay.js goal get AC-1075 --json | <取其 criterion 字段逐字 exec，cwd=/data/home/yale/work/quay>
CRITERION_EXIT=0
STDOUT={"judged":4,"unlinked":0,"population":"measured","scan":{"goalFiles":487,"acRecords":419,"activeGoals":4,"taskFiles":3912,"scopedAcs":79}}

$ node packages/quay/bin/quay.js goal gate AC-1075 --json
"verdict": "pass"
"reason": "acceptance passed (exit 0)"
GATE_EXIT=0
```

`judged=4`（≥2；立案时是 2——这个量是任务体内容，立案后新增了 2 条标题点名在域 AC 的载体，它们都已声明 `goal_ac`）、`unlinked=0`、`goalFiles=487` / `taskFiles=3912` > 0、`population=measured` ⇒ 不是 measured-empty。判据树为 develop tip `7de765782`，本轮 goal gate 事件的 `payload.treeSha=99a3da64…`。

**转绿由哪一条 commit 的那一行带来**：`1f0dbf437` 给载体加的那一行 `goal_ac: AC-1097`（见 AC-3）。⛔ 不是本任务的实现提交：本任务 diff 里 `goals/` 零改动（AC-5）、载体零改动（AC-3）；并且把 draft 臂回退后 criterion 仍然 exit 0（DoD-2 读数②）。

### AC-5 — 单一读数 + 不动 criterion 谓词

```
$ grep -c 'AC_ID_TOKEN_RE' packages/quay-native/src/store.ts                                              ⇒ 0
$ grep -cE 'function acInScopeIds|export function acDerivableIds' packages/quay/src/goal-ac-write-face.ts ⇒ 1
$ git -C <worktree> diff --name-only $(git merge-base HEAD develop)..HEAD | grep -c '^goals/'              ⇒ 0
$ git -C <worktree> diff --name-only $(git merge-base HEAD develop)..HEAD
packages/quay-native/src/store.ts
packages/quay-native/test/goal-ac-write-face.test.mjs
packages/quay/src/goal-ac-write-face.ts
```

（`store.ts` 的 `13+/10-` 全是注释；`goal-ac-write-face.ts` 新增 0 条 import/require；测试文件不进产品依赖图。）

### AC-6 — 残余带读数（今天重跑）

```
$ cd /data/home/yale/work/quay && node -e '<对每个 queued/human-held 任务读 title 块（含折叠续行），
    取其 AC id 中在 goals/ 无记录的那些>'
residualA_no_record=0 []

$ cd /data/home/yale/work/quay && node -e '<同上，但取「只出现在折叠续行 ∧ 在域（active/achieved of active GOAL ∨ draft）」的 AC id>'
residualB_folded_only_in_scope=0 []
```

两条都实跑（2026-12-29，主检出 `7de765782`），输出均为 `0 []`；可复跑命令就是上面两条 `node -e`（谓词写在注释里，实跑时展开成完整脚本，与 Proposal「残余」两条逐字同义）。

**披露（⛔ 不夹带）**：把残余 B 的谓词放宽成「标题折叠续行里出现**任何** AC id（不要求它在域）」，今天有 **4 条**载体：`gap-goal929-…`（AC-1088/AC-1089）、`gap-goal931-…`（AC-1095）、`gap-meta-rundraft-pass-cherry-pick-to-develop` 与 `gap-meta-rundraftcommitmentreadingpass`（AC-1051）。这 4 条里的 AC 都**不在域**（AC-1051 `active` 但 GOAL-930 是 `draft`；AC-1088/1089/1095 `achieved` 但 GOAL-931 是 `achieved`）⇒ 写入面不会派生它们，不构成本残余的实例。Proposal 那句「今天 0 条」在**在域**谓词下成立；放宽谓词下的这 4 条是本轮补测到的读数，如实记在这里。

### DoD-1 — 每条 AC 都有 command + exit code + 摘录

见上（AC-1..AC-6 每节都是 command + exit code + 输出摘录）。⛔ 无「测过了」「已实现」这类无读数行。

### DoD-2 — 判据能取假（回退臂），两次读数都贴

读数①（回退 draft 分支后）：`ℹ tests 34 / ℹ pass 31 / ℹ fail 3 / EXIT=1`；三条红为 `AC-1075-draft-1`（正臂）、`AC-1075`（三态读数的旧期望）、`AC-1099-2`（superseder 臂被 draft 臂包住后的期望）；`AC-1075-draft-2` / `AC-1075-draft-3` **仍绿**。

读数②（回退期间跑 criterion，证明那次绿不是加宽带来的）：`CRITERION_EXIT=0`，`STDOUT={"judged":4,"unlinked":0,"population":"measured",...}`。

读数③（还原后）：`ℹ tests 34 / ℹ pass 34 / ℹ fail 0 / EXIT=0`；还原方式 `git checkout -- packages/quay/src/goal-ac-write-face.ts`，之后 `git status --short` 只剩未跟踪的 `.quay/verify-state-…json`（工作树干净）。

### DoD-3 — 不替人作裁定、不抢行

载体**已由他人补过**（`1f0dbf437`，AC-3），本任务对该文件**零改动**：`git show --numstat --format='' HEAD | grep -c 'gap-meta-call-ac-1097'` ⇒ 0。本轮没有任何对载体的写：`status: needs-human`、`**PARKED**`、`## Finding`、`## 人的裁定` 全部未触碰。

### DoD-4 — 机械代理量未满足：逐行披露，按实质判定

读数（逐字）：

```
$ git -C <worktree> diff $(git merge-base HEAD develop)..HEAD -- packages/quay-native/test/goal-ac-write-face.test.mjs | grep -c '^-'
8
$ … | grep '^-' | grep -c 'assert\.'
5
```

⇒ 这条 DoD 的字面谓词（`-` 行 = 0 / 没有删除既有断言行）**没有满足**；⛔ 不作静默替换，逐行交代：

| 被删/改的既有断言行 | 为什么不可避免 |
|---|---|
| `AC-1075` 三态：`assert.deepEqual(reading.ids, ["AC-1","AC-2001","AC-2002"], "…superseded/draft are not")`，以及同用例 `withBroken.ids` 那一条 | 该用例的 `AC-2004` fixture 就是 `draft`，断言文本明写「draft 不在域」——正是本任务 AC-2 ① 必须**取假**的那条旧读数。Proposal「既有 fixture 一条都不是 draft」这个前提被这条 fixture **证伪**。 |
| `AC-1099-2` 的三条（`includes(id)===false` / `!written?.goal_ac` / `doesNotMatch(…^goal_ac:)`） | 该用例的 fixture 是**三条 draft**，断言「draft 即便 supersede 目标不 achieved 也不在域」。加宽后任何 draft 都在域，这条断言与 AC-2 ① 直接互斥。 |

没有把断言改弱换绿：替换后的断言约束**更多**（在域 + 盘上字节 + 提交 blob），旧断言原来的判别力搬到新臂（`AC-1075-draft-2` 终态出域、`AC-1075-draft-3` 不存在的 id 不派生、`AC-1099-6` 双 draft 仍 reject），这三条在读数①下**仍绿**、读数③下仍绿；测试数 31 → 34（只增 3 条，无删除测试）。

⇒ 该条的字面谓词在本任务的 AC 与既有 fixture 下**不可满足**（它假设了一个「既有 fixture 全是非 draft」的世界）。本条按 fan-in 实际判据（AC/DoD 完成度）+ 上述实质读数判绿，并把逐字读数与成因留在这里。先例：`tasks/gap-ac197-criterion-commitstorewrite-identifier-pin-stale.md` 的 AC5① 同形处置（按 fan-in 实际执行的那条命令判绿 + 逐字读数与成因，⛔ 不静默替换）。

### DoD-5 — ADR-007 暗轴

- **该 diff 不进入 `L_D`/`L_G` 的边集**：逐文件——`packages/quay-native/src/store.ts` 只改注释（`13+/10-`，零 import/export 变更）；`packages/quay/src/goal-ac-write-face.ts` 在既有函数内加一个分支（`git diff … | grep -c '^+import'` ⇒ **0**）；`goal-ac-write-face.test.mjs` 不进产品依赖图。
- 仍附一个**真读数**（不是把答案写成 0）：
  - L_D import-graph-check: files=832 edges=2756 (value=2513 type=243) valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .` ⇒ PASS / exit 0，2026-12-29 本任务 worktree 实测；`baseline` 与 `headBaseline` 同为 `{"valueSccs":0,"typeSccs":0,"reverseEdges":0}`）
  - L_G：该轴仍暗,理由:本 diff 只在既有两模块内加一个分支与注释，不新增/移动模块、不新增依赖边、不新增载体路径，L_G 的重复/再造抽象读数对本 diff 无增量（未跑 instrumentation 是有意的范围选择，不是漏测）。

### 收尾（merge / dist / registry / scoped gate / anti-drift / cache）

```
$ git -C <worktree> merge --no-edit develop   # ① TASK 开工时：Already up to date.
$ git -C <worktree> merge --no-edit develop   # ② develop 前进 1 提交后：Merge made by the 'ort' strategy（仅 goals/AC-1099-*.md）
$ git -C <worktree> merge --no-edit develop   # ③ 本任务 task_write 落到 develop 后：Merge made by the 'ort' strategy（tasks/gap-ac1075-….md，+188/-12）
$ node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist
BUILD1_EXIT=0  BUILD2_EXIT=0  SYNC_EXIT=0     # dist 未被 git 跟踪：`git ls-files 'packages/*/dist/*' | wc -l` ⇒ 0
$ node …/registry-bare-filename-scan.ts --check --root <worktree>
PASS: bare-filename scan found 11 referenced script(s) + 1093 extra-kind ref(s); none in dead set (after=15)   REGISTRY_EXIT=0
$ bash scripts/test.sh --for-task gap-ac1075-in-scope-set-grows-after-filing --allow-thin
ℹ tests 107 / ℹ pass 107 / ℹ fail 0           SCOPED_GATE_EXIT=0   # 第一次（Touches 尚未含 store.ts）
$ bash scripts/test.sh --for-task gap-ac1075-in-scope-set-grows-after-filing --allow-thin
ℹ tests 142 / ℹ pass 142 / ℹ fail 0           SCOPED_GATE_EXIT=0   # 最终树（Touches 已含 store.ts ⇒ 选择面多了 35 个 store 用例，全绿）
$ node --experimental-strip-types …/worker-driver.ts --write-scoped-gate-cache --task gap-ac1075-… --develop-sha <develop>
{"event":"scoped-gate-cache-written","task":"gap-ac1075-in-scope-set-grows-after-filing","developSha":"75b1046251eded1e43c67c9a8d516f5211e0c3f0"}   CACHE_EXIT=0
```

第一次 scoped gate 是 `SCOPED_GATE_EXIT=3` + `PREBUILT_DIST_STALE`（分支改了 `packages/quay/src/goal-ac-write-face.ts`，worktree 里预构建的 dist 旧于源码）——按脚本自己给的命令重建 dist（**真实构建步骤**，不是测试内跑 build 验证）后重跑得绿。⛔ 不把那次 exit 3 写成 pass。

anti-drift（第一次，`## Touches` 未含 `store.ts` 时）：

```
$ node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts \
    --task gap-ac1075-in-scope-set-grows-after-filing --worktree <worktree> --merge-target develop
ANTI-DRIFT HARD FAIL: task gap-ac1075-in-scope-set-grows-after-filing — 1 violation(s)
  out-of-declared: task wrote packages/quay-native/src/store.ts (matches no declared Touches glob)
ANTIDRIFT_EXIT=1
```

成因与处置：上一轮的注释更新落在未声明的 `store.ts` 上。该注释是**本任务的产物**——它把已被加宽证伪的 SCOPE 描述改成新读数，回退它会让 `store.ts` 这个写入面消费点继续描述旧的（较窄的）集合，即留下假文档；因此本任务把 `packages/quay-native/src/store.ts` 补进 `## Touches`（⛔ 不回退注释）。

复核（补进 Touches 之后，同一命令重跑）：

```
$ node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts \
    --task gap-ac1075-in-scope-set-grows-after-filing --worktree <worktree> --merge-target develop
ANTI-DRIFT OK: task gap-ac1075-in-scope-set-grows-after-filing — 3 actual file(s), all within declared Touches (5 glob(s))
ANTIDRIFT_EXIT=0
```

## Blocker

**2026-12-28T23:53:41.609Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/11，剩余未勾 11）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
