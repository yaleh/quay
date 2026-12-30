---
id: gap-goal-criterion-carrier-provision-at-judging-root
title: Provision gitignored `.quay/` runtime carriers into goal-criterion
  worktrees so AC-1110's criterion (unmodified) is decidable at the root the
  gate judges it in
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1110
---
**type:** plan

## Proposal

**本轮红**（AC-1110 判据原文：用 `goal show AC-1110 --json` 取 `.criterion` 后 `sh -c` 跑，⛔ 未手抄）：

```
UNMET: 1 of 5 in-scope AC(s) are achieved while their criterion cannot be evaluated at the root the gate judges them in, and carry no supersede declaration: AC-1061 reads .quay/gate-events.jsonl which is absent at the judging root /data/home/yale/work/quay-worktrees/goal-GOAL-926
```

**分解读数**（同一份 `goals/`、同一次 `git worktree list`，只换抽取口径；两种口径都按现行判据的同一套逻辑复算）：
- 整 frontmatter 口径（= 现行判据）：scope=35，judged=5（AC-1061@GOAL-926；AC-1069 / AC-1072 / AC-1110 / AC-1114@GOAL-927），bad=1 ⇒ exit 1
- 仅 `criterion:` 字段口径：scope=30，judged=0 ⇒ exit 3（NOT-EVALUATED）
- 注：判据输出里 `"1 of 5"` 的 5 是 **judged**（有 goal-`<id>` worktree 的条目数），不是 scope 大小。⛔ 不要读成「只有 5 条在范围内」。

**正控制（已实测，探针已回退）**：在 `/data/home/yale/work/quay-worktrees/goal-GOAL-926/.quay/` 放 `gate-events.jsonl` 指向主检出同名载体后，AC-1110 判据**原文** exit 0 并打印 `{"judged":5,"undecidable":0}`；删除探针后复红。⇒ 这条 AC 不需要改一个字就能变绿——缺的只是「判据执行根上没有载体」。

<!-- dedup-ref -->
**为什么在飞任务不是本任务的重复、且它的机制救不了这条 AC**：`gap-meta-frontmatter-ref-extraction`（ready，`goal_ac: AC-1110`）的机制是「把 ref 抽取收窄到 `criterion:` 字段」。按该口径实测 **judged=0** —— 幸存的 30 条全部属于 GOAL-918 / GOAL-920，而这两个 goal **没有** `goal-<id>` worktree（`git worktree list` 里只有 goal-GOAL-926 与 goal-GOAL-927）。⇒ 它把 exit 1 换成了 exit 3，恰是 AC-1110 标题要消灭的 "a criterion that returns exit 3 forever"，也过不了它自己 AC 里的 `judged>=1`。本任务机制不同（在判据执行根 provision 载体），⛔ 不碰判据一字。

<!-- dedup-ref -->
**为什么上一轮修复没扛住（硬规则 5b）**：`gap-ac1110-achieved-ac-gitignored-carrier-undecidable-at-judging-root`（done）只在 goal-GOAL-927 手工放了载体链接、并把 AC-1059 的退休声明送到 goal 线 —— 单实例补丁，不是机制。所以同类缺陷本轮在 AC-1061 / GOAL-926 复发；**任何新建的 goal worktree 都会再复发**（GOAL-927 那条链接是未版本化的 goodwill，没有任何机件保证它，`git worktree remove` + 重建即消失）。

**为什么 provision 是语义正确解、不是给判据塞文件**：AC-1061 的 `expect` 明确认可「本根副本缺失 / 陈旧 / 外来时，按 canonical root 的载体判定」；其已落地的 `planRuntimeCarrierBinding` / `applyRuntimeCarrierBinding`（`packages/quay/src/core/goal-store-criterion-address.ts`，目前只在 `goal/GOAL-926` 上有 `runtimeCarrierRefs`，author 与 develop 上计数为 0）已经在两条判据执行路径（`goal gate` 与 I5 `check --achieved-failing`）上绑定生产者根的载体。AC-1110 判据自己用裸 `existsSync` 绕开了该绑定，而 goal worktree 从来没人 provision 过 gitignored `.quay/` 载体 ⇒ 任何点名载体的 achieved AC 在那根上结构性不可判。这正是 AC-1061 自己点名的 unowned 缺口：「gitignored `.quay/` carriers are neither refreshed there nor refused when stale」。

**现成缝（⛔ 不新造并行路径）**：`packages/quay/src/worktree-deps.ts` 的模块注释已把同一类缺陷写透 —— "A plain `git worktree add` carries the TRACKED tree only: `node_modules` is gitignored"。`packages/quay/src/goal-preview.ts` 的 `ensureWorktreeNodeModules(mainRoot, worktreeRoot)` 是现成范式：idempotent、non-throwing、枚举读数（`linked | installed | present | source-absent | failed`）、`entryExists` 用 lstat 以免把断链读成缺失、ONE implementation two callers（criterion worktree 与 merge-verification temp worktree）。载体 provision 挂同一缝。

**granularity**：`task-granularity-advice.ts --touches packages/quay/src/worktree-deps.ts --touches packages/quay/src/goal-preview.ts --touches plugin/test/worktree-runtime-carrier-provision.test.mjs` ⇒ `peers: []`、`mentions: []` ⇒ 无合入候选，**separate**（本任务独立验收）。

## Plan

1. 在 `packages/quay/src/worktree-deps.ts` 增设 `ensureWorktreeRuntimeCarriers(mainRoot, worktreeRoot)`，沿用该模块既有读数纪律：枚举态（`provisioned | present | source-absent | failed`），⛔ 不得让「源没有载体」与「已 provision」同形（硬规则 3b），用 `entryExists` 的 lstat 语义，不 throw。
2. 在 `packages/quay/src/goal-preview.ts` 的 goal worktree 装配路径（criterion worktree 与 merge-verification temp worktree）于 `ensureWorktreeNodeModules` 旁调用它 —— 同一个 `mainRoot` → `worktreeRoot` 边，⛔ 不复制一份实现。
3. 对既有 goal worktree 跑一次 provision（GOAL-926、GOAL-927），把读数落盘。
4. 新增 `plugin/test/worktree-runtime-carrier-provision.test.mjs` 三条臂：正臂（新 goal worktree 建好后载体在）、负臂（删载体且不 provision ⇒ AC-1110 判据复红，证明可假）、源缺失臂（主检出无该载体 ⇒ `source-absent`，不静默成功）。

## 实施偏移（Plan → 实际落点，2026-12-31）

Plan 的落点写的是 `packages/quay/src/worktree-deps.ts` + `packages/quay/src/goal-preview.ts`；实际落点是 `plugin/scripts/goal-driver.ts`，理由是**缝已经在那一侧**：goal worktree 的唯一创建/刷新落点是 `ensureGoalCriterionWorktree`（`goal-driver.ts`），goal 分支上的 c9a5ce9be 已把逐 (AC, 载体) 的处置挂在那里（`declaredQuayCarriers` / `provisionCriterionCarrier`）。在 `goal-preview.ts` 再写一份 `ensureWorktreeRuntimeCarriers` 就是**第二份实现**（⛔ 与「ONE implementation, two callers」相悖）；`ensureWorktreeNodeModules` 只是**同一范式**的先例（idempotent / non-throwing / 枚举读数 / lstat 语义），不是这条缝的所在。故本轮：
- 把已存在的闭包抽成 `provisionDeclaredCarriers(root, wtPath, goalId, acs)` —— 装配路径与运维入口调用**同一个函数**；
- 新增运维入口 `plugin/scripts/goal-criterion-carriers-provision.ts`（既有 worktree 不必等一整轮即可补齐，读数可单独取；退出码四态 0/1/3）；
- `worktree-deps.ts` / `goal-preview.ts` **未改动**（Touches 里保留，是本任务声明面的上界，⛔ 不是「改过」）。

## AC

- [x] AC-1110 判据**原文**（`goal show AC-1110 --json` 取 `.criterion` 后 `sh -c`，⛔ 不手抄）exit 0，且 stdout 末行 `undecidable===0` 且 `judged>=1`
- [x] 绿不是手工放的：删除 `/data/home/yale/work/quay-worktrees/goal-GOAL-926/.quay/gate-events.jsonl` 后跑一次 provision 入口（打印其读数），载体重新出现，再跑判据仍 exit 0 —— 两次读数都贴进任务
- [x] 可假（负臂）：删载体且**不**跑 provision ⇒ AC-1110 判据 exit 1（证明这条 AC 不是恒真，也证明它是测量而不是回显）
- [x] 类覆盖（读生产载体，不只读 fixture）：对 `git worktree list` 里每个 `goal-*` 根，其 goal 的 achieved AC 提到的每个 `.quay/<name>.<ext>` 都在该根存在（打印根数、引用数、缺失清单；缺失清单须为空）

## DoD

- [x] 机制在代码里、有测试、由 goal worktree 装配路径调用；⛔ 不是一次性 symlink（GOAL-927 那种手工链接不算完成）
- [x] `goal-GOAL-926` 与 `goal-GOAL-927` 均满足，且**新建**的 goal worktree 自带载体（不能只修既有那两根）
- [x] 在飞任务 `gap-meta-frontmatter-ref-extraction` 被明确处置：按本机制重定范围，或退休它 —— ⛔ 不让「收窄到空集 ⇒ exit 3」的形态落地
- [x] AC-1110 记录文件一字未改（`git diff goals/AC-1110-*.md` 为空）；绿来自执行根有了载体，不是来自改判据或缩小人口

## Evidence（2026-12-31，worker 第 1 轮）

**E1 · AC1 —— 判据原文（现取，⛔ 不手抄）在判据求值根上 exit 0**

```
$ node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts goal show AC-1110 --json --root /data/home/yale/work/quay   # 取 .criterion（2134 B）
$ cd /home/yale/work/quay-worktrees/goal-GOAL-927 && sh -c "<该文本>"
{"judged":4,"undecidable":0}
EXIT=0
```

（同一根上复跑于收尾时为 `{"judged":5,"undecidable":0}` EXIT=0 —— store 是活的，in-scope 人口会动；两次数值都 `undecidable===0` 且 `judged>=1`。）

**E2 · AC3 取假臂 → AC2 重新 provision（两次读数都在此）**

```
[0] 初始：ls -la .../goal-GOAL-926/.quay/gate-events.jsonl
    lrwxrwxrwx ... -> /data/home/yale/work/quay/.quay/gate-events.jsonl
[1] 判据（E1 同一文本）                                  ⇒ {"judged":4,"undecidable":0}   EXIT=0
[2] rm 该链接；**不**跑 provision；重跑判据
    UNMET: 1 of 4 in-scope AC(s) are achieved ... AC-1061 reads .quay/gate-events.jsonl
    which is absent at the judging root /home/yale/work/quay-worktrees/goal-GOAL-926    EXIT=1
[3] 跑入口（读数一）
    $ node --no-warnings --experimental-strip-types plugin/scripts/goal-criterion-carriers-provision.ts --root /data/home/yale/work/quay
    goal-criterion-carriers-provision: root=/data/home/yale/work/quay goals=15 carriers=6 unmet=0
      GOAL-926 provisioned /home/yale/work/quay-worktrees/goal-GOAL-926
        linked   AC-1061 .quay/gate-events.jsonl
        readable AC-1061 .quay/needs-human-parking-recheck.json
      GOAL-927 provisioned /home/yale/work/quay-worktrees/goal-GOAL-927
        readable AC-1069 .quay/gate-events.jsonl
        readable AC-1072 .quay/gate-events.jsonl
        readable AC-1110 .quay/gate-events.jsonl
        readable AC-1114 .quay/goal-round.jsonl
    EXIT=0
[4] 载体重新出现：lrwxrwxrwx .../goal-GOAL-926/.quay/gate-events.jsonl -> /data/home/yale/work/quay/.quay/gate-events.jsonl
[5] 再跑判据（读数二）                                   ⇒ {"judged":4,"undecidable":0}   EXIT=0
```

[2] 与 [5] 是「两次读数」；探针是**入口本身**（调 `provisionDeclaredCarriers`），⛔ 不是手工 symlink。

**E3 · AC4 类覆盖（读生产载体，不只读 fixture）**

```
root /home/yale/work/quay-worktrees/goal-GOAL-926 goal=GOAL-926 achievedACs=12 refs=2
root /home/yale/work/quay-worktrees/goal-GOAL-927 goal=GOAL-927 achievedACs=15 refs=4
{"goalWorktreeRoots":2,"referencedCarriers":6,"missingCount":0,"missing":[]}
EXIT=0
```

口径 = AC-1110 判据同一套（整条 frontmatter 抽 `.quay/<name>.<ext>`，逐根 `existsSync`）；缺失清单**为空**。

**E4 · DoD1 / DoD2 —— 机制在装配路径、有测试、新建 worktree 自带载体**

- 装配路径：`ensureGoalCriterionWorktree` 每一轮（含 `current`——判据 worktree 常年停 tip，只在建/刷时处置等于永不处置）都调 `provisionDeclaredCarriers`；本任务把它从闭包抽成**导出函数**，入口与装配路径共用。
- `node --test plugin/test/worktree-runtime-carrier-provision.test.mjs` ⇒ 4/4 pass（类覆盖 / 取假 / 源缺失不造桩 / 零主体 ⇒ exit 3）。
- `node --test plugin/test/goal-driver-criterion-worktree.test.mjs` ⇒ 16/16 pass；其中 `AC-1110-carrier` 臂正是**新建** worktree：`runGoalRound` 建出判据 worktree 后 `carriers[AC-905].state === "linked"`，内容经链接与源逐字相等，且刷新时快照让路（⛔ 不沿链接截断活账本）。
- 既有两根见 E2 入口读数：GOAL-926 / GOAL-927 均 `provisioned`。

**E5 · DoD3 —— 在飞任务处置（独立复核，⛔ 不采信自述）**

`gap-meta-frontmatter-ref-extraction` 在本轮期间已落地（`goal/GOAL-927` = `42948689d`，status `done`）。处置 = **按本机制重定范围，不退休**，依据两条独立读数：
1. 它**没有**落成 DoD 禁止的「收窄到空集 ⇒ exit 3」形态：把它的新判据文本从 goal 分支记录经 YAML 解析取出（2785 B，与其自报 `byteEqual` 一致），在 `goal/GOAL-927` 的一次性 worktree 上跑 ⇒ `{"judged":30,"undecidable":0}` EXIT=0（它为「没有 goal worktree 的 AC」补了 mainRoot 回退）。
2. 分工边界（本机制定）：**它**决定「哪些 `.quay/` 引用算数」（只看 `criterion:` 字段）；**本机制**保证「算数的引用在判据根上可读」。driver 侧的 `declaredQuayCarriers` 是**故意超集**（扫整条记录的全部字符串），两端口径不同是设计不是漂移（该任务自己也写明了这一点，未去收窄它）。
今天的在域人口里恰好没有 branch-mode goal 的 criterion 字段读 `.quay/`，所以两半今日互不重叠、也互不替代；本任务覆盖的正是它明确不解的那一侧。⛔ 未改该任务的记录（其 body/status 由它自己的 fan-in 决定），处置记录留在本任务体内并附独立复核读数。

**E6 · DoD4 —— AC-1110 记录未改**

`git diff $(git merge-base goal/GOAL-927 HEAD)...HEAD -- goals/` **为空**（本任务提交不碰 `goals/`）。绿来自执行根有载体：E2 的 [2]→[3]→[5] 就是取假 / 复绿对照。
如实记（硬规则 5b 的镜像面）：AC-1110 的记录在**本任务 fork 之后**被上面那条已落地任务在 goal 线上改写（`42948689d`）。develop（生产判据文本的来源）仍是原文，故 E1–E2 按原文读数；两条文本下本机制都成立 —— 原文下它是决定性的（E2），改写后它覆盖 branch-mode 的那一半（E5 的第 2 条）。

**E7 · scoped gate（与 driver fan-in 同一个命令）**

```
$ bash scripts/test.sh --for-task gap-goal-criterion-carrier-provision-at-judging-root --allow-thin
ℹ tests 397   ℹ pass 397   ℹ fail 0
EXIT=0
```

两次红都如实记（⛔ 不是把红改绿）：
1. 首跑 exit 3 = `PREBUILT_DIST_MISSING`（worktree 无预构建产物）⇒ 按 fan-in 的**同一入口** `ensurePrebuiltDist`（`worker-fan-in.ts`）产出 dist 后复跑；
2. 复跑红在 `capability-catalog` 一族：catalog 的 AC1c 闸要求 `plugin/scripts/` 下每个脚本都声明「它回答什么问题」，新入口未声明 ⇒ `unclassified=1` ⇒ 该族全红。修法 = 在 `plugin/scripts/capability-catalog-declarations.json` 补 6 个字段（QUESTION / CADENCE=按需 / 失效前提 / last-reaffirmed=2026-12-31 / matching=position / 谁按）。catalog 自检：`508 scripts | 508 declared | 0 unclassified | 501 ship`。
3. 终跑 397/397 绿（首次绿跑 82 个——那一次变更集里还没有 catalog 声明文件，选择器没拉进 catalog 一族）。

## ADR-007 暗轴记录

- L_D import-graph-check: files=869 edges=2892 valueEdges=2632 valueSccs=0 typeSccs=0
- 该轴仍暗,理由: L_G 需要 archguard 的全仓包/模块边界分析；本轮只新增一个薄入口脚本、并把一条已存在的闭包抽成导出函数，未新增/移动包或模块边界，故未取该轴读数。

## Touches

- `packages/quay/src/worktree-deps.ts`
- `packages/quay/src/goal-preview.ts`
- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/goal-criterion-carriers-provision.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/worktree-runtime-carrier-provision.test.mjs`
- `tasks/gap-goal-criterion-carrier-provision-at-judging-root.md`
