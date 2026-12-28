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

`judged=2` ⇒ 不是 `measured-empty`（criterion 的 `population` 分支不会走到）；criterion 真的点名一条载体。

### 为什么红：在域集合在【立案之后】才长大，而写入面只判【创建】

| 时刻（+08） | 事件 | 证据 |
|---|---|---|
| 2026-12-29 03:08:15 | `goals/AC-1097-….md` 由 `quay goal write` 创建，`status: draft` | `git show ad09237ff:goals/AC-1097-*.md \| grep -m1 '^status:'` ⇒ `status: draft`；`git log` ⇒ `goals: AC-1097 create by cli:987172` |
| 2026-12-29 04:48:32 | `tasks/gap-meta-call-ac-1097-…md`（`needs-human`）由 `task_write` 立案，标题点名 AC-1097，**无** `goal_ac` | `git log -- tasks/gap-meta-call-ac-1097-…md` ⇒ `task_write by cli:4017890` |
| 2026-12-29 06:34:50 | AC-1097 `draft→active` | `git log -- goals/AC-1097-*.md` ⇒ `goals: AC-1097 status draft→active by cli:34176` |

立案那一刻 AC-1097 不在判官的集合里（`AC1075_AC_STATUSES = {active, achieved}`，`packages/quay/src/goal-ac-write-face.ts:354`），`judgeGoalAcOnCreate` 于是 `allow`（`why: "the title names no in-scope goal AC"`）。06:34 的激活是一次 **goal store 写入**，不经过任何任务写入面 ⇒ 没有第二次判定，载体此后一直缺字段。**不是某条载体漏了字段，是判定所在的面与「在域集合」生长的面不是同一个面。**

### 上一轮修复自己写下的残余，今天发生了（本任务的立案理由）

<!-- dedup-ref --> `tasks/gap-ac1075-goal-ac-write-face-scope-achieved-needs-human.md`（done）的「残余形态」逐字写着：

> 写入面只防**创建**。两类漂移不被它拦住：① 创建时 AC 还是 `draft`/不存在、之后才 `active`/`achieved`；② 任务创建后才翻成 `needs-human`。这两类今天实测 **0 条** … ⛔ 不为它新建 checker、不加新前置条件（硬规则 12）。

残余 ① 今天的实测值 = **1 条**（就是本轮 red 点名的那条），所以「实测 0 条」这个前提已失效，硬规则 12 的读数已具备。但「不新建 checker / 不加前置」仍然成立：本任务**不加新判官、不加新 gate、不加新脚本、不加新进程**，只把**同一个判官的同一次调用**的**派生输入**从「criterion 在域集合」放宽到「非终态 AC 记录」。上一轮记录的处置（criterion 转红 ⇒ 补字段）**仍然有效并且本任务照样执行**（下面第 4 条），放宽只是让同一条红不必每次重演。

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

⇒ 活的红只有 1 条；另有 2 条「今天不在域、GOAL 一旦重新 `active` 就立刻落红」的载体。`goals/GOAL-*.md` 的 `statusLog` 里 `to: active` 且 `from` 非 `draft` 的转换实测 **6 次**（如 `GOAL-009: achieved→active`）⇒ GOAL 重新激活不是假想形状。

派生输入因此取「**AC 非终态**」而**不**读 `goal:` / GOAL status：读 GOAL status 会给这条轴再加一个会变的输入，并要为「GOAL 文件缺失/不可读」再造一组三态分支；而 AC 终态（`superseded`/`retired`）本身就是「这条 AC 不再需要 owner」的界定。

### 提案（最小、单源、同一判官）

1. **派生输入读数**（`packages/quay/src/goal-ac-write-face.ts`）：新增一个与 `acInScopeIds` 同形三态的读数（执行者定名，下文写作 `acDerivableIds`），谓词 = **AC 记录存在 ∧ `status ∉ {superseded, retired}`**（不读 `goal:`，不读 GOAL status）。
   - ⛔ **不动 `acInScopeIds`**：它是 criterion 的谓词，放宽它等于放宽判定（= 重锚 criterion，禁）。
   - 三态照旧：目录不可读 ⇒ `evaluated:false`；单文件读不出 `id` ⇒ 进 `unreadable`（⛔ 不得与「零派生 AC」同形，硬规则 3b）。
2. **判官加一个可选输入**：`judgeGoalAcOnCreate(candidate, scope)` 的 scope 增 `deriveIds?: string[] | null`（默认 `null` = 本放宽关闭，既有调用面语义零改动）。语义按此顺序（⛔ 与 criterion 判定严格分离，顺序不可换）：
   1. 在域集合（`acIds`）点名 **≥2** ⇒ 仍 `reject`（不猜；语义与今天完全一致）；
   2. 在域集合点名 **1** ⇒ `derive`（今天的语义，不变）；
   3. 在域集合点名 **0** ∧ `deriveIds` 恰好点 **1** ⇒ `derive`，`why` 必须写明「criterion 尚未要求（该 AC 不在在域集合），这是派生输入的主动声明」，caller 仍 `stderr` 留痕；
   4. `deriveIds` 点名 **≥2** ⇒ `allow`（⛔ 不猜，也⛔ 不 `reject`：标题同时提到两条 draft AC 是常见形态，`reject` 会挡掉合法立案）；
   5. `deriveIds` 未评估（`null`，或读数 `evaluated:false`）⇒ `allow` + 可区分 `why`（⛔ 不得写成 "no AC"）。
3. **接线**：`packages/quay-native/src/store.ts` 的创建分支（现 :2075-2095）把两个读数都用**同一个** `goalDir` 传进**同一次** `judgeGoalAcOnCreate` 调用。⛔ 不加新 gate/preflight/checker；⛔ 不在状态翻转路径上加判定（创建作用域不变，grandfather 语义不变）。
4. **存量 1 条载体补字段**：用 `task_write` 给 `tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md` 补顶层 `goal_ac: AC-1097`。
   - 值必须来自载体正文（它整篇处置 AC-1097 的 premise：`## Finding` 首句 "AC-1097 (draft, GOAL-927) declares supersedes AC-1074…"），⛔ 不许按「标题里第一个 id」盲取；
   - ⛔ 不改 `status`、⛔ 不动 `**PARKED**` 行与任何裁定正文、⛔ 不替人作裁定。

### 会翻的既有期望（必须显式记账，⛔ 不静默放宽）

`packages/quay-native/test/goal-ac-write-face.test.mjs:595` 的 **`AC-1075-2 — the SAME fixture with the GOAL not active does NOT derive`** 断言：AC `achieved` + GOAL `achieved` ⇒ 不派生。本提案的派生输入只读 AC status ⇒ 该 fixture **会派生**，此臂的期望必须改，并按上一轮 PARKED 臂（:499 起的 `AC-1001-5`）的同一格式在测试里写明「被 AC-1075 的派生输入取代」，且**同时**断言「criterion 的在域判定仍是 out-of-scope」（两条读数一起断言，⛔ 不删臂）。
`AC-1075-3 — the SAME fixture with the AC superseded does NOT derive`（:603）保持不变（`superseded` 是终态）。

### 残余（如实写，⛔ 不夹带）

- 立案时 AC 记录**尚不存在**（先立案、后建 AC 记录）：派生读不出任何 id ⇒ 仍会漏。今天实测 **0 条**（7 条点名 AC 的载体里 0 条点的是不存在的记录）。处置沿用上一轮：criterion 转红暴露 ⇒ 补字段。
- criterion 只读标题**首行**（它的 `f(fm,"title")` 逐行取首条），而写入面的判官读 YAML 解析后的完整 title ⇒ 一个只出现在折叠续行里的 AC id，判官会派生、criterion 不会要求。今天实测 **0 条**（本轮唯一命中的 `AC-1097` 在首行）。⛔ 本任务不修它（改 criterion 的读法 = 重锚 criterion）。
- 派生出的 `goal_ac` 可能指向一条此后被 supersede 的 AC（历史指针）。读侧只对在域 AC 使用它 ⇒ 接受。

### 去重与粒度

<!-- dedup-ref --> 机制关键词 `goal-ac-write-face` / `judgeGoalAcOnCreate` / `acInScopeIds` 全库 grep：命中的任务全部 `done`（含上一轮的 `gap-ac1075-goal-ac-write-face-scope-achieved-needs-human` 与 `gap-meta-a-task-that-names-an-ac-of-an-active-goal-must-d`；两者都声明 `goal_ac: AC-1075`），按 regressed-criterion 规则它们不是重复，而是「上一轮修复没兜住这条轴」的证据；全库无任何 `todo`/`ready`/`needs-human` 任务声明 `goal_ac: AC-1075`。`task-granularity-advice.ts --touches …` 返回 `peers: []` / `mentions: []` ⇒ 粒度 **none found**，单独立案。

## AC

- [ ] **criterion 转绿**：`node packages/quay/bin/quay.js goal gate AC-1075 --json` ⇒ `"verdict": "pass"`（修复前同一条命令 `"verdict": "fail"`，本轮 red 已贴在 Proposal 首段）；⛔ 不许改 criterion、改 goal 记录、改载体标题、改 criterion 里那条 node 命令来躲。
- [ ] **criterion 不是 measured-empty**：从 `goals/AC-1075-*.md` 取 `criterion:` 逐字执行，stdout ⇒ `{"judged":2,"unlinked":0,"population":"measured",...}`（`judged ≥ 2`），且 `scan.goalFiles`/`scan.taskFiles` 均 > 0。
- [ ] **载体补字段（最小 diff）**：`grep -c '^goal_ac: AC-1097$' tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md` ⇒ 1；`grep -c '^status: needs-human$' …` ⇒ 1；`grep -c '^\*\*PARKED\*\*' …` ⇒ 1；`git show --numstat --format='' <本任务落地提交>` 对该文件 ⇒ `1 0`。Evidence 引该载体 `## Finding` 的原句作为 AC-1097 的依据。
- [ ] **派生输入存在、可关、且不猜（红-first 纯函数臂）**：调用判官 `{deriveIds:["AC-9001"], acIds:[]}` ⇒ `derive`/`AC-9001`；`{deriveIds:["AC-9001","AC-9002"], acIds:[]}` ⇒ `allow` 且无 `goal_ac`；`{deriveIds:null, acIds:[]}` ⇒ `allow` 且 `why` 可区分（⛔ 不是 "no AC"）；`{acIds:["AC-9003","AC-9004"], deriveIds:[…]}` ⇒ 仍 `reject`。把新代码回退成 `deriveIds: null` 后前两条臂必须红；回退前后两次读数都贴进 Evidence。
- [ ] **存储面 e2e（真写路径，不是纯函数回声）**：`node --no-warnings --experimental-strip-types --test packages/quay-native/test/goal-ac-write-face.test.mjs` ⇒ `# fail 0`，该文件新增臂至少覆盖：① `needs-human` 任务标题点名一条 **draft** AC（GOAL `active`）且无 `goal_ac` ⇒ 磁盘字节与 `HEAD` blob 都带 `goal_ac: <该 AC>`；② 同 fixture 把 GOAL 改 `draft` ⇒ 仍派生；③ AC `superseded` / `retired` ⇒ 不派生；④ 标题点名两条 draft AC ⇒ 允许创建且磁盘无 `goal_ac`（不猜）；⑤ `AC-1075-2` 的新期望（GOAL `achieved` ⇒ 派生）与 `AC-1075-3` 的旧期望同时成立；⑥ `acDerivableIds` 三态（目录缺失 ⇒ `evaluated:false`；坏文件 ⇒ 进 `unreadable`；`superseded`/`retired` 不在 `ids`）。
- [ ] **单一来源 + 不动 criterion 谓词**：`grep -c 'AC_ID_TOKEN_RE' packages/quay-native/src/store.ts` ⇒ 0（⛔ 第二份 title→AC 读数）；`git diff --name-only <merge-base>..HEAD | grep -c '^goals/'` ⇒ 0；`git diff <merge-base>..HEAD -- packages/quay/src/goal-ac-write-face.ts | grep -c '^-.*AC1075_AC_STATUSES'` ⇒ 0（在域集合的定义未被改动）。
- [ ] **残余带读数**：Proposal「残余」两条各带一条可复跑的测量命令与今天的值（AC 记录尚不存在 = 0；只出现在折叠续行 = 0）；`git diff --name-only <merge-base>..HEAD | grep -cE '^plugin/scripts/.*(reconcil|backfill)'` ⇒ 0（⛔ 未夹带新 checker 脚本）。

## DoD

- [ ] 上面 7 条 AC 全部实跑，每条把 command + exit code + 关键 stdout/stderr 摘录贴进 Evidence（⛔ 不写「测过了」「已实现」）。
- [ ] **判据能取假（回退臂）**：把派生输入关掉（`deriveIds: null`）后，①「draft AC ⇒ 派生」的 e2e 臂必须红；② **criterion 仍然 pass**（今天的绿来自补字段，不是来自派生改动）。两次读数都贴，⛔ 只贴绿的那次。
- [ ] **补的字段不是替人作裁定**：载体 diff 只有新增的一行 `goal_ac`；`status`、`**PARKED**`、`## Finding` / `## 人的裁定` 正文零改动；Evidence 引正文依据句说明为什么是 AC-1097。
- [ ] **被取代的旧期望显式记账**：`AC-1075-2` 的期望改动处有指名 AC-1075 的注释，说明「criterion 的在域判定未变（该 AC 仍 out-of-scope），改的只是派生输入」，并同时断言两条读数；⛔ 不许删臂或改成恒真。
- [ ] **ADR-007 暗轴**：写清该 diff 是否进入 `L_D`/`L_G` 的边集；不进入就写「不进入该图」，⛔ 不写成 0。

## Touches

- `packages/quay/src/goal-ac-write-face.ts`
- `packages/quay-native/src/store.ts`
- `packages/quay-native/test/goal-ac-write-face.test.mjs`
- `tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md`
- `tasks/gap-ac1075-in-scope-set-grows-after-filing.md`

## Evidence

（执行者填写。每条 = command + exit code + 读数摘录。⛔ 不写「测过了」「已实现」。）