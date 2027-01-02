---
id: gap-meta-goal-undecidability-sweep
title: "Give AC-1124's declared replacement an executor: a cross-checked
  undecidability sweep"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1110
---
## Finding
AC-1124 declares it supersedes the achieved AC-1110, but no task anywhere declares goal_ac AC-1124 and the named artifact scripts/analysis/goal-undecidability-sweep.mjs does not exist, so the declared replacement has no executor and AC-1110 reads achieved-but-superseder-unmet while its guard AC-1111 stays blind.

本轮读数（divergences.AC-1110.handler.state）= `"absent"`，采于 2027-01-01T18:01:21Z，由 meta-driver 机械采集。
涉及机制关键词：`goal-undecidability-sweep`（立案前已搜既有任务，无人认领）。

### 一、立案与派发之间，本 Finding 的前提被另一任务关闭（时间线实测，非转述）
- 立案 `2812b5071f` 2027-01-02 02:34:58 +0800；todo→ready `0d2d27ebd9` 02:35:39。
- 机件落地 `011868ce84` **2027-01-02 10:43:58 +0800** `feat(goal927): runnable undecidability sweep — decidability = executed exit code, not carrier existence`；落地任务 `gap-ac1124-undecidability-sweep-crosschecked`（status **done**，goal_ac: AC-1124）。
- 本轮 `git worktree add -b task/gap-meta-goal-undecidability-sweep … goal/GOAL-927` 的基线 `0f38ed646d` 已含该提交（`git log --format=%h -- scripts/analysis/goal-undecidability-sweep.mjs` ⇒ `011868ce84`；该文件 649 行、`--json` 可运行）。
⇒ 派发时刻「named artifact does not exist / no executor」**已为假**。故本轮 ⛔ 不新建任何机件（DoD 第 2 条），交付物改为「实跑判据 + 订正不可成立的判据形态 + 记录读数」。

### 二、在册消费判据 AC-1124 本轮实测为 pass（同一机件、同一判据根）
`bash <AC-1124.criterion>`（cwd = `/home/yale/work/quay-worktrees/goal-GOAL-927`，判据正文由 `goals/AC-1124*.md` 原样取出，未手抄）⇒ `{"flagged":5,"falsePositives":0}`，wall 3m42s。即：本任务为之立案的 goal 级需要，本轮已有可运行载体且判据为直。

### 三、判据实跑（goal 判据根，2027-01-02）
`node --no-warnings scripts/analysis/goal-undecidability-sweep.mjs --json` ⇒
`counts: inScope=17 checked=17 decidable=12 undecidable=5 notEvaluated=0 noRunnableCriterion=0 executionFailed=0 contradictions=0 unreadableRecords=0`；
`undecidable: ["AC-1068","AC-1070","AC-1072","AC-1114","AC-1125"]`；`undecidableDetail` 5 行、`criterionExit` 全 = 1、与 id 一一对应；`evaluated: true`。

### 四、立案稿判据的形态在「不破坏 AC-1124」的实现上不可能成立（实测对照）
立案稿要求 `undecidable` 的**元素本身**带 `criterionExit`。在册消费判据 AC-1124 对 `undecidable` 每个元素执行 `quay goal show <element>`：元素若是对象 ⇒ 收到 `[object Object]` ⇒ AC-1124 恒 exit 3（机件正文 31-35 行已记录该实测，并因此把 id 留在 `undecidable`、把观察出口放进 1:1 的 `undecidableDetail[]`）。
对**同一份真实输出**分别求值：
- 立案稿解析端 ⇒ **exit 1**（红）；
- 本任务 AC 的订正解析端 ⇒ **exit 0**，`{"checkedCount":17,"undecidable":5}`（完整命令见 AC 段，原样执行，wall 1m45s）。
⇒ 红的是判据编码，不是机件；订正方向是「同一要求换到它实际所在的载体」，并另加两条覆盖约束（见 AC 段），⛔ 不是放宽。

### 五、判据取假：改坏真实机件 ⇒ 判据变红（三层阴性臂，对照实测）
同一解析端，同一配置（`--root /data/home/yale/work/quay-worktrees/goal-GOAL-927 --goal GOAL-927 --timeout-ms 8000 --budget-ms 40000`）：
- 未改的真实机件：**exit 0**，`{"checkedCount":15,"undecidable":4}`。
- M-A 丢弃一行 `undecidableDetail`（破坏 1:1）：**exit 1**；机件自审 `SWEEP-INTERNAL … is undecidable with NO recorded exit — a verdict without an exit is not a verdict`（5 条）。
- M-B `criterionExit` 归零：**exit 1**；自审 `… criterionExit=0 — under the execution rule the exit IS the verdict`（4 条）。
- M-C 把 `checkedCount` 改成字符串：**exit 1**；自审 `checkedCount is not a non-negative integer: "15"`。

## AC
- [x] `test -f scripts/analysis/goal-undecidability-sweep.mjs && node --no-warnings scripts/analysis/goal-undecidability-sweep.mjs --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const o=JSON.parse(s);if(o.evaluated!==true)process.exit(1);if(!Array.isArray(o.undecidable))process.exit(1);if(!Number.isInteger(o.checkedCount)||o.checkedCount<o.undecidable.length)process.exit(1);const d=o.undecidableDetail;if(!Array.isArray(d)||d.length!==o.undecidable.length)process.exit(1);const m=new Map(d.map(x=>[x.id,x]));for(const u of o.undecidable){const r=m.get(u);if(!r)process.exit(1);if(!Number.isInteger(r.criterionExit)||r.criterionExit===0)process.exit(1)}console.log(JSON.stringify({checkedCount:o.checkedCount,undecidable:o.undecidable.length}))})'` ⇒ The sweep exists as a tracked script, runs at the goal-branch worktree, emits JSON reporting how many achieved ACs it actually examined (self-consistent: `evaluated:true`, integer `checkedCount` ≥ `undecidable.length`), and every AC it lists as undecidable carries the non-zero criterion exit that the cross-check execution produced — the `undecidable` ids and the `undecidableDetail` rows correspond 1:1 and every row's `criterionExit` is a non-zero integer. 一个没有观察到出口的判词不是判词。**编码订正（相对立案稿，实测依据见 Finding 四）**：立案稿要求出口写在 `undecidable` 元素内部；该形态会使在册消费判据 AC-1124（`goal show <element>`）收到 `[object Object]` 而恒 exit 3，故出口记录在与之 1:1 的 `undecidableDetail[]`，并新增 `evaluated:true` 自洽与 1:1 覆盖两条约束（比原判据更严，⛔ 不是放宽）。

## DoD
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）——实跑见 Finding 三/四（exit 0，`{"checkedCount":17,"undecidable":5}`），取假见 Finding 五（M-A/M-B/M-C 三条阴性臂均 exit 1，且机件自审同时点名缺陷）。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制——结论是「已有机制在管、且它没失败」：机件 `011868ce84` 在册且 AC-1124 本轮判直。本轮未新建机件、未改产品代码，只订正了记录本身（判据形态 + 读数）。

## 机制审计（DoD 第 2 条的依据）
- 既有机制（本任务一个都不新建）：`scripts/analysis/goal-undecidability-sweep.mjs`（可运行载体，`011868ce84`）+ 其内部自审 `reportProblems()`（`undecidable` 每 id 必带观察出口、三态桶互斥、`checkedCount` 自洽）+ 消费判据 AC-1124。
- 本轮唯一写面：本任务记录（`tasks/gap-meta-goal-undecidability-sweep.md`）。⛔ 未改 `scripts/analysis/goal-undecidability-sweep.mjs`（`git diff --stat` 为空），未新增任何并行判读/执行机制。
- 未擅自改挂 `goal_ac`：仍为立案时的 AC-1110（现 status=superseded）。理由：该字段由 meta-driver 立案时设定；AC-1124 已有 done 承载任务 `gap-ac1124-undecidability-sweep-crosschecked`，且本轮实测其判据为 pass，不存在「无执行者」缺口。此处只记录、不越权改挂。

## 暗轴记录（ADR-007）
- L_D archguard: cycles=0, maxScc=1 (scope 26b300e9 = packages/quay/src, 2658 entities, evaluated=true; snapshot 2027-01-02T09:21:02Z，比 HEAD 旧 —— 本任务在该 scope 内新增/改动文件数 = 0，故该读数即本任务所处树的读数)
- L_G 该轴仍暗,理由: 本任务不改代码、不新增/不移动任何 package，god-package 形态按构造不变且本轮未重测

## Touches
- `scripts/analysis/goal-undecidability-sweep.mjs`
- `tasks/gap-meta-goal-undecidability-sweep.md`