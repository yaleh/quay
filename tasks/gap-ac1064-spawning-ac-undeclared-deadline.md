---
id: gap-ac1064-spawning-ac-undeclared-deadline
title: AC-1064 的判据被 AC-1074 打红：criterion 真的 spawn 却零 record timeoutMs ⇒ 补声明（同
  d3baf5c9a 的值）并让写面对这类记录 fail-closed
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
goal_ac: AC-1064
---
**type:** execution

## Proposal

**红点只有一条，两个载体一致：AC-1064 的判据本轮逐字 exit 1，点名 AC-1074。**

实测（2026-12-27，主检出 `/data/home/yale/work/quay`）：

- 台账：`.quay/gate-events.jsonl` 里 AC-1064 的 goal 事件共 272 条，尾部两条是 `fail`（`2026-12-26T20:48:34.013Z`、`2026-12-26T20:56:21.229Z`），reason 逐字
  `acceptance failed (exit 1) — GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1074`；
  再往前是 **10 条连续 pass**（`18:48:18.436Z` … `20:36:19.843Z`）⇒ 这不是长期红，是**一条新记录**把它打红的。
- 判据在**求值根**（事件里的 `evaluationRoot` = `/data/home/yale/work/quay-worktrees/goal-GOAL-927`）逐字跑：`checked=6`，已声明 `AC-1062:90000 / AC-1065:30000 / AC-1066:60000 / AC-1068:15000 / AC-1072:660000`，`MISSING: AC-1074` ⇒ exit 1。
- 判据在 **canonical**（主检出 `goals/`）逐字跑：**同一读数、同一缺失集合** ⇒ exit 1。两载体一致 ⇒ **不是**「求值根陈旧」那型假红（那一型已由 `gap-meta-goal-store-criterion-address`(done) 处理）。

### 一、判据的判决是对的：AC-1074 的 criterion 真的 spawn，而记录零声明

- AC-1074 的 criterion 里 `cp.execFileSync("git",["rev-parse",...])`，命中 AC-1064 的调用点谓词 `(?:spawnSync|spawn|execFileSync|execFile|execSync|exec|fork)\s*\(`。
- `grep -c '^timeoutMs:' goals/AC-1074-*.md` 在**两棵树**都是 **0**；`quay goal show AC-1074 --json` 的 `timeoutMs` = `undefined`（canonical 记录）。
- ⇒ 这条 AC 每轮都被 gate 按 60000ms 默认值判，而它从不声明时限。判据报的是真缺陷。
- 对照（判据自身没有被自匹配打红）：AC-1064 自己的 criterion 只做 `fs` 读取，调用点谓词**不**命中它 —— 正是 `gap-ac1064-timeoutms-reading-self-match`(done) 那次修法给出的性质。本任务 **⛔ 不改判据一个字节**。

### 二、记录那一半已经写好并量过，但停在一条 ready 任务的分支上，从未进入求值根

`d3baf5c9a`（2026-12-27 05:03:55 +08，分支 `task/gap-ac1072-achieved-carrier-binding-regeneration-at-landing`，该任务 `ready`、`goal_ac: AC-1072`）已在 `goals/AC-1074-…md` 追加 `timeoutMs: 120000`，提交信息里贴着用 AC-1064 判据量出的 before（点名 AC-1074）/ after（`{"checked":6,"missing":0}`）。

`git merge-base --is-ancestor d3baf5c9a goal/GOAL-927` = **NO** ⇒ **修法存在、被判据的树从未收到**（与 `gap-ac1073-parse-before-execute-fix-never-reached-develop` 同型）。所以「上一次修法为什么没兜住」有两个答案，本任务两半都要处理：① 记录声明未落地；② **写面从来没有要求过这类记录声明**（见 §三）。

### 三、真正没有主的一半：写面不要求「会 spawn 的 criterion」声明时限

- 现有写面闸 `assertCriterionWithinTimeoutBudget`（`packages/quay/src/core/goal-store-types.ts`，由 `goal-store.ts` 的 `write()` 在锁内、变更前调用）只覆盖「criterion **内部数值等待** `timeout:<N>` > 生效期限」这一类。AC-1074 的 criterion **没有**内部 `timeout:` 字面量（其中的 60000 只是它自己论证的 gate 默认值，不是它给自己的等待）⇒ **「会 spawn 但自己不等待」整类可以无声明写入**，AC-1074 就是这么进来的。
- 该闸只在 `goal/GOAL-927` 上（`git grep -c assertCriterionWithinTimeoutBudget develop -- packages/quay/src/core/goal-store.ts` = **0**）⇒ 写面那一半的**生产暴露**取决于后续人做的 goal 分支 fan-in，⛔ 不得写成「已在 develop 生效」。
- 发生率（硬规则 12，量过再写）：criterion-only 扫描全 store = **96** 条 criterion 真的 spawn，其中 **26** 条已声明、**70** 条未声明（绝大多数是别的 goal 的旧 achieved 记录）；GOAL-927 内是 6 条缺 1 条。
  ⇒ 闸必须**只对「本次写入提供了 criterion」的写生效**，⛔ 不得对只翻 status 的 patch 生效 —— 否则那 70 条旧记录的 status 翻转会被全部 brick。

### 四、范围与边界

- 两半都要，证据分开贴：**记录声明**（立刻让判据逐字 exit 0）＋**写面拒绝**（让下一条同类记录写不进去）。
- 值的来源：AC-1074 的 criterion 在求值根实测 **40ms**（2339 字节判据；398 个 `goals/*.md` + 一次 `git rev-parse`），其唯一数值字面量 60000 是它论证的**默认值**、不是它给自己的等待 ⇒ `timeoutMs: 120000` 是 2× 默认、≈3000× 观测值：**覆盖它所包的，不是随手写大**（硬规则 4）。本任务**复用** `d3baf5c9a` 已量过的这个数，⛔ 不另发明第二个值。
- 与 `d3baf5c9a` 的关系：**同一行、同一个值**。若它已落地 ⇒ 只复核；未落地 ⇒ 由 store 写面写入同一行；⛔ 不手改 `goals/*.md`，⛔ 不引入第二个值。
- ⛔ 禁用手法：① 改 AC-1064 的 criterion（以改量具的方式让量具变绿）；② 改 AC-1074 的 criterion（它的语义是记录级规则，属另一条 AC）；③ 手改 `goals/*.md`（绕过 store 写面就没有 deadline 提交主题与校验）；④ 把闸做成「所有 patch 写入都要声明」（会 brick 70 条旧记录）。

<!-- dedup-ref --> 机制去重（⛔ 不按症状关键词）：`grep -rn '^goal_ac: AC-1064' tasks/*.md` 只命中两条**已完成**任务 —— `gap-ac1064-timeoutms-reading-self-match`（done）修「判据自匹配 / 三层载体」，本轮判据逐字不改；`gap-meta-goal-store-criterion-address`（done）修「求值根落后」，本轮两载体读数一致、正是它已修好的形态。在飞任务里**没有**任何任务以 `goal_ac: AC-1064` 声明本 AC ⇒ 不是重复。而 `gap-ac1072-…`（ready）只拥有**记录声明那一次写入**，不拥有写面这一半；两任务验收对象不同（AC-1072 判据的绿 vs AC-1064 判据的绿 + 类别不可再写入），故 separate。

<!-- dedup-ref --> 粒度决定（`plugin/scripts/task-granularity-advice.ts --root /data/home/yale/work/quay`，本轮实跑）：`peers` = `gap-ac1073-parse-before-execute-fix-never-reached-develop`（ready）、`gap-goal927-activation-gate-criterion-root`（todo），两者共享 `packages/quay/src/core/goal-store.ts`；决策 **separate** —— 验收互不相干（AC-1064 vs AC-1073 vs AC-1066）、机制不同（spawn ⇒ 必须声明 vs 判据解析 vs 根推导），共享文件由调度器按 Touches 串行；合并只能保留一个 `goal_ac`，会把两条 AC 的验收混在一起。

## Plan

1. **红基线重测（⛔ 不假定等于本文）**：`node --experimental-strip-types packages/quay/bin/quay.ts goal show AC-1064 --json` 取 criterion 原文写盘（贴字节数 + `sha256`），在求值根 `/data/home/yale/work/quay-worktrees/goal-GOAL-927` 与主检出 `/data/home/yale/work/quay` 各跑一次 `sh <该文件>`，贴逐字 stderr 与 exit；再重取 AC-1064 尾部 3 条 goal 事件整行、`grep -c '^timeoutMs:' goals/AC-1074-*.md` 两棵树各一次。任一读数与本文不同 ⇒ 照记并说明差在哪，⛔ 不改判据迁就。
2. **记录声明落到两处（同值，可复核）**：先 `git merge-base --is-ancestor d3baf5c9a goal/GOAL-927` 判一次。① 已落地 ⇒ 只复核（`grep -c` = 1、值 120000）；② 未落地 ⇒ 走 store 写面 `quay goal write AC-1074 --timeout-ms 120000 --store --root /data/home/yale/work/quay`（⛔ 不手改文件），要求 `git log -1 --format='%s' -- goals/AC-1074-*.md` 是 deadline 写入（主题含 `timeoutMs`）、`git show --stat` 只动这一个文件；任务分支上保留**同一份内容**，fan-in 后与主检出 `cmp` 一致。若提交被 `precommit-guard` 挡住（轮在跑）⇒ 按硬规则 11 `git reset` 重试，贴拒绝原文。
3. **写面闸（fail-closed，单点，谓词只有一份）**：在 `packages/quay/src/core/goal-store.ts` 的 `write()` 内、**取锁前或锁内变更前**（与 `assertValidTimeoutMs` / `assertValidSubjectGoal` 同一纪律：拒绝时什么都不写）加一道检查：**本次写入提供了 `criterion`** 且其文本命中「真的 spawn」谓词、而生效 frontmatter（patch ∪ 已存）**没有** `timeoutMs` ⇒ 抛错，**点名**记录 id、命中的调用点 token、解除方式（`<id> --timeout-ms <N>`）。检测器与谓词落 `packages/quay/src/core/goal-store-types.ts`（与 `maxInternalWaitMs` 同侧，单一实现；⛔ 不在 `goal-store.ts` 写第二份正则）。只翻 status 的 patch 写入**不判**（见 Proposal §三的 70 条旧记录）。
4. **检测器与判据同口径（硬规则 5b / 2）**：把新谓词对着**已知为真**的样本干跑（`goals/AC-1074-*.md` 的 criterion ⇒ 命中）与**已知为假**的样本干跑（`goals/AC-1064-*.md` 的 criterion，只做 `fs` 读取 ⇒ 不命中），两条读数并排贴；再 `grep -rn` 该谓词在 `packages/` 的其它适用点，贴命中数与前 3 条路径，并逐条判定本任务是否需同改。
5. **双臂证伪（闸要能取假，也不是空转）**：scratch store 上**真 CLI** 调用（⛔ 单测绿不算）—— ① 用 AC-1074 的 criterion 原文、不带 `--timeout-ms` ⇒ exit ≠ 0、stderr 点名、目标文件 `ls` 不存在（对既存记录用 `cmp` 证明字节不变）；② 同一写法带 `--timeout-ms 120000` ⇒ exit 0、frontmatter 两字段俱在；③ 边界负控：只含 `fs` 读取的 criterion 无声明 ⇒ **写入成功**；④ 向后兼容臂：一条既存的「会 spawn 且无声明」旧记录只写 `--status` ⇒ **允许**。四臂逐行贴。
6. **回归**：`node --test packages/quay/test/goal-store-timeout-budget-guard.test.mjs`（两个族同文件覆盖，贴 tests/pass/fail 三数）；`bash scripts/test.sh --for-task <id>`（worktree 内缺 dist 时先跑**真实 build 步骤**，⛔ 不在 `scripts/test.sh`/fan-in 内 build），贴尾部与 exit。
7. **判据本体零改动 + 交付形态**：交付前再取 AC-1064 criterion 的 `sha256`（与第 1 步相同）与 AC-1074 criterion 的 `sha256`（与工具取值时相同）；`git diff --name-only <分叉点>..HEAD` ⊆ Touches。

## AC

- [ ] **AC1（记录声明在两侧都可复核，且判据在被判的树上转绿）**：`grep -c '^timeoutMs:' goals/AC-1074-*.md` 在 task 分支副本与主检出**都 = 1**、值 **120000**，两份 `cmp` 一致；`git log -1 --format='%s' -- goals/AC-1074-*.md` 是 deadline 提交且 `git show --stat` 只动该文件；用 `git clone --shared -b <本任务分支> /data/home/yale/work/quay <tmp>` 造独立 git 仓，在该副本里跑 AC-1064 的 criterion（原文 `sha256` 贴出）⇒ **exit 0**、stdout 逐字 `{"checked":6,"missing":0}`（`checked:0` / exit 3 一律记为未达成）。若求值根此刻 `grep -c` 仍 = 0，另贴该读数与 `git merge-base --is-ancestor d3baf5c9a goal/GOAL-927` 的 exit，如实说明根的翻转由 fan-in 提供（⛔ 不冒充根的 gate pass）。
- [ ] **AC2（写面对「会 spawn 且无声明」的新写入 fail-closed，且拒绝时零落盘）**：scratch store 真 CLI：用 AC-1074 的 criterion 原文、不带 `--timeout-ms` 写一条新 AC ⇒ exit ≠ 0、stderr 逐字含该记录 id 与 `--timeout-ms`、目标文件 `ls` 不存在；同一写入带 `--timeout-ms 120000` ⇒ exit 0 且 frontmatter 的 `criterion` / `timeoutMs` 俱在。两段 stderr/stdout 整行并排贴。
- [ ] **AC3（闸的界限是「真的 spawn」，四条臂缺一条结论就塌）**：① 只含 `fs` 读取的 criterion 无声明 ⇒ 写入成功（exit 0 + 文件头贴出）；② 含 `spawnSync(` 调用点的新记录无声明 ⇒ 拒绝（点名）；③ 既存「会 spawn 且无声明」旧记录**只写 `--status`** ⇒ 允许（exit 0 且 status 已变，证明 70 条旧记录未被 brick）；④ 同一条旧记录**改判据**且无声明 ⇒ 拒绝。四段逐行贴。
- [ ] **AC4（谓词与 AC-1064 同一字面量集，且不是只修一处）**：真样本（`goals/AC-1074-*.md` 的 criterion）⇒ 命中；假样本（`goals/AC-1064-*.md` 的 criterion）⇒ 不命中（两条读数并排贴）；`grep -rn` 该谓词在 `packages/` 的适用点：命中数 + 前 3 条路径贴出，并逐条判定「本任务是否同改」。
- [ ] **AC5（回归与交付形态）**：`node --test packages/quay/test/goal-store-timeout-budget-guard.test.mjs` 绿（贴 tests/pass/fail）；`bash scripts/test.sh --for-task <id>` exit 0（贴尾部与 exit）；`git diff --name-only <分叉点>..HEAD` ⊆ Touches（贴清单）；AC-1064 与 AC-1074 的 criterion `sha256` 与第 1 步 / 工具取值相同（贴两行）。

## DoD

**REAL LANDING（DIR-026 Reading A）：不是「单测绿了」，而是判据在被它求值的那棵树里逐字 exit 0，并且下一条同类记录**写不进去**。**

1. **判据真实转绿**：`git clone --shared` 的独立仓里 AC-1064 的 criterion 逐字 exit 0 且 `{"checked":6,"missing":0}`（贴原文）。若本次交付前该声明已进入求值根 `/data/home/yale/work/quay-worktrees/goal-GOAL-927`，则**另**贴该根上的读数与一条**新的** `gate:"goal"` `verdict:"pass"` 事件整行；若未进入，如实写「根的翻转由 fan-in 提供，本任务不冒充」，⛔ 不以 shell 一次运行冒充 gate 事件。
2. **类别不可再写入**：AC2 / AC3 的四臂是 scratch 上的**真 CLI 调用**（⛔ 单测绿不算），逐条贴 exit / stderr / 文件是否存在。
3. **声明不是装饰**：贴 AC-1074 criterion 在求值根的墙钟读数（本机复测 **40ms**，2339 字节）与 120000 的关系；贴 `git show d3baf5c9a -- goals/AC-1074-*.md | grep '^+timeoutMs'` 证明与既有修法同值（同一行、同一个数）。
4. **生产暴露如实**：写面闸的代码落点是本任务分支 → 按 GOAL-927 章程合入 `goal/GOAL-927`；`git grep -c assertCriterionWithinTimeoutBudget develop -- packages/quay/src/core/goal-store.ts` = 0 ⇒ 逐字写「闸的生产暴露取决于人后续的 goal 分支 fan-in，此刻未在 develop 生效」，⛔ 不写成已生效。
5. **判据零改动**：AC-1064 与 AC-1074 的 criterion 字节未改（贴两个 `sha256`）；`goals/` 的改动只来自 store 写面（贴 `git show --stat`）。

## Touches

- `goals/AC-1074-an-ac-whose-criterion-waits-internally-longer-than-the-gate.md`
- `packages/quay/src/core/goal-store.ts`
- `packages/quay/src/core/goal-store-types.ts`
- `packages/quay/test/goal-store-timeout-budget-guard.test.mjs`
- `tasks/gap-ac1064-spawning-ac-undeclared-deadline.md`
