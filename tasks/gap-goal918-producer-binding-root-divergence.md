---
id: gap-goal918-producer-binding-root-divergence
title: AC-982 的 matched 臂翻红：四条主指标判据按「载体自述 root」解析盘上生产者，任务 worktree 产出的载体被读成
  not-evaluated（守卫仍在，红在根分叉）
status: ready
labels:
  - gap
  - defect
  - throughput
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-982
---
## Proposal

**本轮读数（2026-12-29，主检出 `/data/home/yale/work/quay`；AC-982 的 harness 逐字复刻，四条判据逐一）**

AC-982 这一轮红在**另一条臂**上：不是「stale 臂不返回 3」（那正是上一次修复立起来的行为），而是「**matched 臂也返回 3**」。

```
carrierRoot  = /home/yale/work/quay-worktrees/gap-goal-outcome-not-achieved-disposition-budget
decl         = c09d75f0480a59da54d721a6daf3ff216dbbb105     （载体自述）
realEvalRoot = 0b9d0143580343b52aed358a8519b751f78bfc1d     （cwd=主检出的 git hash-object）
diskAtCarrierRoot = c09d75f0…        diskAtEvalRoot = 0b9d0143…
AC-968 matched: exit 3 — "carrier not evaluated — produced by plugin/scripts/throughput-ab.ts@0b9d01435803
                          but the producer on disk is c09d75f0480a -> re-measure before judging this carrier"
        stale  : exit 3
（AC-973 / AC-974 / AC-975 三行逐字相同）
```

gate 事件同证：`2026-12-29T01:29:20Z` 与 `01:41:53Z` 两次 fail，reason 四条全为 `not-evaluated even with a MATCHING producer => the gate would be vacuous`；两次之前的 `01:17:30Z` 还是 pass。

**根因：「盘上的生产者」被钉在两个不同的根上**

1. canonical 路径上的 `.quay/throughput-ab.json` 自述 `root=/home/yale/work/quay-worktrees/gap-goal-outcome-not-achieved-disposition-budget`、`producerBinding.producerSha=c09d75f0…`、`generatedAt=2026-12-29T01:26:57.388Z`。它与那个任务 worktree 自己的 `.quay/throughput-ab.json` 字节相同、mtime 同到纳秒、inode 不同 ⇒ 它是**从任务 worktree 拷进 canonical 路径**的。
2. 那个 worktree 的 `git hash-object plugin/scripts/throughput-ab.ts` 确实是 `c09d75f0…`（该文件在那边工作树干净 ⇒ 是分支内容差异，不是脏文件）；主检出同一文件是 `0b9d0143…`（`author` 与 `develop` 同值）。
3. 四条消费判据里 `gap-meta-producerbindingguard` 加的守卫，用 `d.root`（载体自述的**产出根**）解析「盘上的生产者」；AC-982 的 harness 声明「MATCHING」用的是**它自己的 cwd = eval root**。两个根一旦分叉，matched 臂必然 3，判据只能在 vacuous 臂上红。

⇒ 判据要的比「有个守卫」更强：**判定「匹配」的那个根必须是声明出来的、唯一的**，不能靠「载体恰好躺在 canonical 路径上」这一偶然。

**为什么上一次的修法没守住（`gap-meta-producerbindingguard`，done，`goal_ac: AC-982`）**

它修对了半边（不匹配 ⇒ exit 3），但只在「carrier.root == eval root」的重合条件下验过：在它自己的 worktree 里，`--root …/gap-meta-producerbindingguard` 同时是载体产出根与判据求值根，两边哈希天然相等，matched 臂不可能红；它自己的 AC 也把 `--root /data/home/yale/work/quay` 那一次标成（待外部），从未在主检出跑过。载体在 01:26:57Z 被换成 worktree 版本后两个根分叉，四条判据同时翻到 vacuous 臂。硬规则 4 推论三的形状：判据在「两根重合」的夹具里绿过 ≠ 它在生产载体上能绿。

**同根因的另一处红（不在本 AC 范围）**：AC-977 本轮同为红（`produced by …@c09d75f0480a but the producer on disk is 0b9d01435803`，01:29:09Z / 01:41:00Z）——同一个「两个根」缺陷的**写侧**半边。

<!-- dedup-ref -->
去重与粒度（`task-granularity-advice.ts --touches plugin/scripts/throughput-ab.ts --touches plugin/test/throughput-ab.test.mjs --json`）：

- `peers` = `gap-goal918-canonical-carrier-install-guard`（`ready`，`goal_ac: AC-977`）与 `gap-goal-outcome-not-achieved-disposition-budget`（`ready`，`goal_ac: AC-1100`），两者共享 `plugin/scripts/throughput-ab.ts`。与前一条**相关但只交叠一半**：它认领**写侧**（`judgeCarrierWrite` 拒绝 `root≠目的地`）外加一次性 canonical 重测；本任务认领**读侧**（「匹配」按哪个根算）。⛔ 执行者不得重做它的写侧判据、不得改它的判据文本；若它已经让载体自述 canonical root，本任务的恢复步骤只做验证并记录该事实。与后一条保持独立：它判 `goalOutcome.dispositionBudget` 字段，与生产者身份不相干。
- `grep -l '^goal_ac: AC-982' tasks/*.md` 仅命中 `gap-meta-producerbindingguard`（done）⇒ 按 skill 步骤 2a，done 是「上次修法没守住」的证据而非重复，故立新条。

### 修法（实现者可改，判据不可改）

1. **恢复面（最便宜的一步，可能一次就够）**：在主检出用**盘上的生产者**对 canonical root 重测一次 —— `node --experimental-strip-types plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay --out /data/home/yale/work/quay/.quay/throughput-ab.json` —— 使载体自述 `root=/data/home/yale/work/quay` 且 `producerSha` == 主检出 `git hash-object`。⛔ 不得用 worktree 的 `--root` 写 canonical 路径（那正是本缺陷）。若载体此刻已 canonical，跳过写入、只记录读数。
2. **把「匹配」的根变成声明的**：`producerBinding` 增记 `producerRoot`（该 sha 被 `git hash-object` 读取时的绝对根），四条消费判据解析生产者时用 `producerBinding.producerRoot ?? d.root`。旧载体无该字段 ⇒ 行为不变（向后兼容）。
3. **worktree 产出的载体不再读成工作区测量**（硬规则 3b）：载体自述 `root` 若是一个 **linked worktree**（`git -C <root> rev-parse --git-dir` ≠ `--git-common-dir`），四条判据以**具名取值** exit 3，理由词表与「producer 变旧」那一支**互不相同** —— 它说的是「这份载体是分支作用域下的读数，不是工作区测量」，既不与「合格」同形，也不与「stale producer」同形。
4. ⛔ 禁止的绿法：删守卫；把「任一臂返回 3 也算过」；把 sha 比较挪到 pass 之后；把 `producerSha` 写死成常量；改 AC-982 的判据文本。

## Acceptance Criteria

- [x] AC1 恢复面读数：在 `/data/home/yale/work/quay` 先记 `git hash-object plugin/scripts/throughput-ab.ts` 与 `jq -c '{root,sha:.producerBinding.producerSha,generatedAt}' .quay/throughput-ab.json`；载体 `root` 不是 `/data/home/yale/work/quay` 时用盘上生产者重测一次 `node --experimental-strip-types plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay --out /data/home/yale/work/quay/.quay/throughput-ab.json` 并记退出码；然后 `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-982 --root /data/home/yale/work/quay` ⇒ **exit 0**。命令、四条判据的两臂 exit code、`generatedAt` 逐字贴进 Evidence。
- [x] AC2 负控（这个绿不是拆守卫换来的）：把 canonical 载体拷进 `mkdtemp`、把 `producerBinding.producerSha` 换成 40 个 `0`，逐条 `bash -c "<AC-968/973/974/975 的 criterion 原文>"` ⇒ 四条**各 exit 3**，stderr 含 `produced by plugin/scripts/throughput-ab.ts@000000000000`。四条 exit code 与首行 stderr 贴进 Evidence。
- [x] AC3 复发臂（本次事故形态）：同一 harness，只把载体的 `root` 改成一个 linked worktree 路径、`producerSha` 保持主检出的真实 sha ⇒ 四条**各 exit 3**，且 stderr 的理由**不是** stale-producer 那一句（新词表须与它可区分；硬规则 3b）。四条 exit code 与首行 stderr 贴进 Evidence；若这一臂返回 0/1，即 worktree 产出的载体仍被当工作区测量，AC3 未达成。
- [x] AC4 声明的根：重测后 `jq -r '.producerBinding.producerRoot' /data/home/yale/work/quay/.quay/throughput-ab.json` 为绝对路径且等于重测用的 `--root`；`node --test --test-reporter=tap --test-name-pattern 'producerRoot' plugin/test/throughput-ab.test.mjs` ⇒ `# fail 0` 且 `# pass ≥ 1`。两条读数贴进 Evidence。
- [x] AC5 不回归：`node --test plugin/test/throughput-ab.test.mjs` ⇒ `# fail 0`（现有 producer 契约：`judgeCarrierWrite` 两支、`producerBinding` 存在性与 40-hex 规则、carrier schema 不变）。

## Definition of Done

- [x] AC1 的读数是**在 eval root（`/data/home/yale/work/quay`）上**取的，不只是任务 worktree 的夹具；四条判据 per-arm exit code 逐条贴出。上一次修法正是只在 worktree 里验过，这是它没守住的原因，本轮不得重犯。
- [x] AC-982 的绿**不依赖「载体恰好躺在 canonical 路径」**：AC3 的具名拒绝有实跑读数，且它与 stale-producer 的理由词表可分（硬规则 3b：读不懂 / 不属于本工作区的载体不得与「合格」同形）。
- [x] ⛔ 未改 AC-982 判据文本、未删四条守卫、未写死任何 sha；四条判据的改动同源内联（AC-982 动态读这四条并两臂判，任一条丢守卫或丢新臂即红）。
- [x] 与 `gap-goal918-canonical-carrier-install-guard`（`ready`，`goal_ac: AC-977`，认领写侧）不重复：未改 `judgeCarrierWrite`、未重做其 `root≠目的地` 判据；若它已完成 canonical 重测，本任务记录该事实并跳过写入。
- [x] 任务体记录一条「恢复 ≠ 修复」的读数：重测只让载体当下自洽，下一次从 worktree 产出并装到 canonical 的载体仍会出事 —— 那一条由步骤 3 / AC3 的机制承担，不是靠这次重测。

## Touches

- plugin/scripts/throughput-ab.ts
- plugin/test/throughput-ab.test.mjs
- plugin/test/goal-outcome-contradicted-achieved.test.mjs
- goals/AC-968-goal-918-的主指标必须在生产载体上被测量-完整验收后-landed-tasks-h-的-a-b-读数-boots.md
- goals/AC-973-goal-918-的护栏必须在与主指标同一生产载体上被读出-首次落地率-worker-rounds-per-task-p.md
- goals/AC-974-goal-918-的退出条件-点估计至少-10-必须由两臂重算-相对提升-10-且与载体自带-claim-对账-而不只判.md
- goals/AC-975-goal-918-的主指标必须按复杂度匹配-a-b-改进须在-changed-lines-touches-test-ti.md
- tasks/gap-goal918-producer-binding-root-divergence.md

## Evidence

全部读数在 **eval root `/data/home/yale/work/quay`** 上取（不是任务 worktree 的夹具）。harness 与 AC-982 的判据同形：把载体拷进 `mkdtemp/.quay/throughput-ab.json`，用 `bash -c "<criterion 原文>"` 在 mktemp 里跑。

### AC1 恢复面（before → 事故复现 → 重测 → 绿）

before（主检出，改变之前）：

- `git hash-object plugin/scripts/throughput-ab.ts` ⇒ `0b9d0143580343b52aed358a8519b751f78bfc1d`
- 载体 `{"root":"/home/yale/work/quay-worktrees/gap-goal-outcome-not-achieved-disposition-budget","sha":"c09d75f0480a59da54d721a6daf3ff216dbbb105","generatedAt":"2026-12-29T01:26:57.388Z"}`（无 `producerRoot`；sha256 `cacecbd226aa4885b90dc5b7f0e142912af3a97f47bf4a31bf84a9d4ac617c6a`，mtime `2026-12-29 09:26:57.479552580 +0800`）—— 与事故读数逐字相同，事故**当场复现**。
- 事故复现：`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-982 --root /data/home/yale/work/quay` ⇒ **exit 1**，reason = `acceptance failed (exit 1) — AC-968: not-evaluated even with a MATCHING producer => the gate would be vacuous | AC-973: … | AC-974: … | AC-975: …`（timestamp `2026-12-29T01:55:32.787Z`，payload.durationMs `7740.18`，evaluationRoot `/data/home/yale/work/quay`）。

重测 M1（主检出**自己的**生产者 = AC1 的字面命令）：

- `cd /data/home/yale/work/quay && node --experimental-strip-types plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay --out /data/home/yale/work/quay/.quay/throughput-ab.json` ⇒ **exit 0**，stdout `throughput-ab: evaluated baseline=1.611111 candidateLanded=450 candidate=1.1452503695245755 ciLow=-0.7821084914446788 …`
- 结果载体：`{root:"/data/home/yale/work/quay", producerSha:"0b9d0143580343b52aed358a8519b751f78bfc1d", generatedAt:"2026-12-29T01:56:10.959Z", evaluated:true}`（该版无 `producerRoot` —— 主检出此刻仍是旧代码，符合预期）
- M1 之后 `goal gate AC-982 --root /data/home/yale/work/quay` ⇒ **exit 0 / verdict=pass / reason `acceptance passed (exit 0)`**（timestamp `2026-12-29T01:56:24.781Z`）⇒ **恢复面单独就足以让 AC-982 转绿**。

重测 M2（分支生产者，为 AC4 记下 `producerRoot`；`--root` 仍是 eval root，⛔ 不是 worktree）：

- `cd <任务 worktree> && node --experimental-strip-types plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay --out /data/home/yale/work/quay/.quay/throughput-ab.json` ⇒ **exit 0**，`throughput-ab: evaluated baseline=1.611111 candidateLanded=450 candidate=1.1452094240196842 ciLow=-0.7821525306099395 …`
- 最终载体：`generatedAt="2026-12-29T01:57:02.003Z"`、`readAt="2026-12-29T01:56:28.429Z"`、`root="/data/home/yale/work/quay"`、`producerBinding={producerSha:"0b9d0143…", producerRoot:"/data/home/yale/work/quay", reason:null}`、`evaluated=true`。

最终（AC1 判据）：`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-982 --root /data/home/yale/work/quay` ⇒ **exit 0**，verdict `pass`，reason `acceptance passed (exit 0)`，timestamp `2026-12-29T01:59:57.921Z`，payload.evaluationRoot `/data/home/yale/work/quay`，payload.durationMs `7971.07`。

四条判据 per-arm exit code，**matched 臂**在 eval root（`cwd=/data/home/yale/work/quay`，载体 = canonical）：

| 判据 | matched 臂 exit | 首行 stderr |
|---|---|---|
| AC-968 | **1** | `improvement CI lower bound not > 0: {"evaluated":true,…}` |
| AC-973 | **1** | `guardrails not satisfied: firstLandingRate: dropped 3.55pp > 2pp` |
| AC-974 | **1** | `point estimate below the exit condition: -28.92% < +10% (bootstrap ciLow>0 alone is not the exit condition)` |
| AC-975 | **1** | `complexity matching not established: matched changedLines/0-50: candidate 0.1171 landed/h vs baseline 0.2778 landed/h => ratio 0.421 < 1 …` |

四条全为 exit 1（**判了、不达标**），不是 exit 3（**没判**）—— 这正是 AC-982 matched 臂要的形态；stale 臂见 AC2。同一 carrier 的 stale 臂在 AC-982 harness 下四条各 exit 3，gate 因此 exit 0。

### AC2 负控（stale 臂，sha=40 个 0）

载体 = canonical 拷进 `mkdtemp`，`producerBinding.producerSha="000…0"`（40 位），root/producerRoot 不变。逐条 `bash -c "<criterion 原文>"`：

| 判据 | exit | 首行 stderr |
|---|---|---|
| AC-968 | **3** | `carrier not evaluated — produced by plugin/scripts/throughput-ab.ts@000000000000 but the producer on disk is 0b9d01435803 -> re-measure before judging this carrier` |
| AC-973 | **3** | 同上（逐字） |
| AC-974 | **3** | 同上（逐字） |
| AC-975 | **3** | 同上（逐字） |

⇒ 守卫仍在：sha 一旦不匹配，四条都以同一个具名理由拒绝评判（exit 3），不是 pass、也不是 fail。

### AC3 复发臂（本次事故形态）

载体 = canonical，只把 `root` 改成 linked worktree 路径、`producerSha` 保持主检出真实 sha `0b9d0143…`；`producerRoot` 仍为 `/data/home/yale/work/quay`。

| 判据 | exit | 首行 stderr |
|---|---|---|
| AC-968 | **3** | `carrier not evaluated — branch-scoped carrier root: this carrier declares root="/home/yale/work/quay-worktrees/gap-goal918-producer-binding-root-divergence" which is a LINKED WORKTREE (git-dir "/data/home/yale/work/quay/.git/worktrees/gap-goal918-producer-binding-root-divergence" != git-common-dir "/data/home/yale/work/quay/.git"), i.e. a branch-scoped reading, not a workspace measurement -> re-measure at the workspace root before judging this carrier` |
| AC-973 | **3** | 同上（逐字，root 同值） |
| AC-974 | **3** | 同上 |
| AC-975 | **3** | 同上 |

- 理由可区分性：新词表**不含** `produced by plugin/scripts/throughput-ab.ts@`（stale 支的句子），也不含 `carrier not evaluated — producer binding unreadable`（不可读支）；它是第三条具名取值 `branch-scoped carrier root`（硬规则 3b：既不与「合格」同形，也不与「stale producer」同形）。
- 同一形态换成事故 worktree（`root=/home/yale/work/quay-worktrees/gap-goal-outcome-not-achieved-disposition-budget`、`producerSha=c09d75f0480a…` = 该 worktree 自己的真实 blob，`git-dir …/.git/worktrees/gap-goal-outcome-…` ≠ `git-common-dir /data/home/yale/work/quay/.git`）：
  - **修复前**的四条判据（eval root 现存的旧文本）⇒ AC-968/973/974/975 各 **exit 1** —— 一份分支作用域读数被当成了工作区测量（这就是洞）。
  - **修复后**的四条判据 ⇒ 各 **exit 3**，首行 stderr 为上面那句 `branch-scoped carrier root: …`。同一夹具、同一载体，红色臂在修复前后由 1 变成 3 —— 这条臂确实在判，不是摆设。

### AC4 声明的根

- `jq -r '.producerBinding.producerRoot' /data/home/yale/work/quay/.quay/throughput-ab.json` ⇒ `/data/home/yale/work/quay`（绝对路径，逐字等于 M2 用的 `--root`）。
- `node --test --test-reporter=tap --test-name-pattern 'producerRoot' plugin/test/throughput-ab.test.mjs` ⇒ `1..2 / # pass 2 / # fail 0`（两条：`producerRoot records the ABSOLUTE root producerSha was read at`（含「传相对 root，必须记绝对树」的控制臂）+ `the four measurement criteria carry the identical declared-producerRoot guard`）。

### AC5 不回归

- `node --test plugin/test/throughput-ab.test.mjs` ⇒ `1..73 / # pass 73 / # fail 0`（原有 71 条含 `judgeCarrierWrite` 两支、`producerBinding` 存在性/40-hex/`rule` 非空、fixture 与真 artifact 的各臂；新增 2 条）。
- `git diff develop -- plugin/scripts/throughput-ab.ts | grep judgeCarrierWrite` ⇒ 空（写侧未动，未重做 `root≠目的地` 判据）。
- `git diff develop --stat -- 'goals/AC-982*'` ⇒ 空（AC-982 判据文本未改）。

### 落地前复验（2026-12-29T03:4xZ，merge develop 14 提交之后）

第一次 fan-in 的 suite 红，**不是**本任务判据的失败，而是同一守卫在一条 develop 夹具上的正确行为：

- 红：`plugin/test/goal-outcome-contradicted-achieved.test.mjs` 的 `(d)`/`(d2)`/`(e)` 三条 ⇒ `premise: the reading was measured (AC-973: not-evaluated (declared): acceptance failed (exit 3) — carrier not evaluated — branch-scoped carrier root: this carrier declares root="/home/yale/work/quay-worktrees/gap-goal918-producer-binding-root-divergence" …)`。
- 成因：该文件的 `carrierDoc()` 把载体自述 `root` 写成 `REPO_ROOT`（= **本次运行所在的检出**）。在任务 worktree 里跑，那就是一个 linked worktree ⇒ 步骤 3 的新臂按 `branch-scoped carrier root` 拒绝。**即夹具自己制造了本次事故的载体形状**，而它此前只因 suite 恰好在主检出跑才绿 —— 与「恢复面靠载体恰好躺在 canonical 路径」是同一个依赖。
- 修法（同源，不是放宽守卫）：`carrierDoc()` 改为 `root: WORKSPACE_ROOT`（`git -C REPO_ROOT rev-parse --path-format=absolute --git-common-dir` 的父目录 = 该检出所属的工作区；主检出下等于 `REPO_ROOT`），并用本任务新增的声明字段把身份读根独立出来：`producerBinding.producerRoot: REPO_ROOT`。判据文本、断言、两臂语义**一字未改**；改的是「载体自述哪个根」这件事实。
- 读数（同一 worktree，修复后）：`node --test plugin/test/goal-outcome-contradicted-achieved.test.mjs` ⇒ `# pass 8 / # fail 0`。

复验读数（eval root 已随 develop 前进；sha 因此与上文 0b9d0143 不同，非矛盾）：

- eval root 生产者：`git -C /data/home/yale/work/quay hash-object plugin/scripts/throughput-ab.ts` ⇒ `1fbfe799f0db7de7180dca7386342ef33dd86b0f`（主检出头 `03ee4575e`）。
- 复验前载体：`{"root":"/data/home/yale/work/quay","producerRoot":null（键缺失）, "sha":"1fbfe799f0db7de7180dca7386342ef33dd86b0f","generatedAt":"2026-12-29T03:35:45.962Z"}`。
- 重测 M3（分支代码 / eval root 作 `--root`）⇒ exit 0，stdout `throughput-ab: evaluated baseline=1.611111 candidateLanded=452 candidate=1.1452282003832612 ciLow=-0.7831649445401219 guardrails=violated capacity=comparable (slotHoursRatio=5.130243055555556) …`；载体 `generatedAt="2026-12-29T03:41:27.765Z"`、`readAt="2026-12-29T03:40:52.193Z"`、`root="/data/home/yale/work/quay"`、`producerBinding={producerSha:"1fbfe799f0db…", producerRoot:"/data/home/yale/work/quay", reason:null}`、`evaluated=true`。
- AC1 复验：`goal gate AC-982 --root /data/home/yale/work/quay` ⇒ **exit 0 / verdict=pass / reason `acceptance passed (exit 0)`**（timestamp `2026-12-29T03:41:44.045Z`，evaluationRoot `/data/home/yale/work/quay`，durationMs `7619.74`）。
- AC2 复验（sha=40 个 0）：四条各 **exit 3**，首行 stderr 逐字 `carrier not evaluated — produced by plugin/scripts/throughput-ab.ts@000000000000 but the producer on disk is 1fbfe799f0db -> re-measure before judging this carrier`。
- AC3 复验（`root=<本任务 worktree>`，`producerSha=1fbfe799f0db…` 真值）：四条各 **exit 3**，首行 stderr 逐字 `carrier not evaluated — branch-scoped carrier root: this carrier declares root="/data/home/yale/work/quay-worktrees/gap-goal918-producer-binding-root-divergence" which is a LINKED WORKTREE (git-dir "/data/home/yale/work/quay/.git/worktrees/gap-goal918-producer-binding-root-divergence" != git-common-dir "/data/home/yale/work/quay/.git"), i.e. a branch-scoped reading, not a workspace measurement -> re-measure at the workspace root before judging this carrier`。
- AC4 复验：`jq -r '.producerBinding.producerRoot'` ⇒ `/data/home/yale/work/quay`；`--test-name-pattern 'producerRoot'` 的那两条测试 ⇒ `# pass 2 / # fail 0`。
- AC5 复验：`node --test plugin/test/throughput-ab.test.mjs` ⇒ `# pass 76 / # fail 0`（merge develop 后 test 数由 73 增至 76）。

### DoD 补充读数

- **同源内联**：四条 criterion 的守卫块逐字相同；新测试 `the four measurement criteria carry the identical declared-producerRoot guard` 用 `yaml` 解析四条记录（与 goal store 同一个序列化器）抽出守卫块并两两比对，同时要求块内含 `pb.producerRoot` / `branch-scoped carrier root` / `LINKED WORKTREE` / `produced by plugin/scripts/throughput-ab.ts@` —— 任一条丢新臂、丢守卫或只改三条，这条测试就红。
- **与写侧邻任务不重复**：`gap-goal918-canonical-carrier-install-guard` 已按 develop 落地（`b7f5adb8e throughput-ab: refuse a carrier whose root does not own its destination`），本任务 merge develop 后**未改** `judgeCarrierWrite`、未改 AC-977 判据文本（`git diff develop -- plugin/scripts/throughput-ab.ts | grep judgeCarrierWrite` 空）；M1/M2/M3 是该任务之外的一次性 canonical 重测记录。
- **恢复 ≠ 修复**：M1/M2/M3 只让载体**当下**自洽（`root == producerRoot == eval root`，`producerSha` == 主检出 blob）。下一次「在 worktree 里产出 → 装进 canonical 路径」仍会产生同一形状的载体；承担它的是步骤 3 的具名拒绝（AC3 的实跑读数：同样一份 carrier 在修前 exit 1、修后 exit 3），**不是**这次重测。另：本任务一落到 develop，主检出的 producer blob 就会变（`1fbfe799f` → 落地点），canonical 载体的 `producerSha` 随之变旧 —— 这是「恢复」的一次性本质，refresh routine 会按 `producerIdentityForcesRemeasure` 重测；而 AC-982 的 matched 臂那时仍绿，因为它按 `producerRoot`（= eval root）解析，不再看载体躺在哪。
- **ADR-007 暗轴（一条声明，不是读数）**：
  - L_D 该轴仍暗,理由: 本任务只改四条判据的内联守卫文本与 `producerBinding` 的一个声明字段（无新增模块依赖、无拆分/合并任何 god-package），本轮未运行 archguard 的 L_D/L_G 探针，故没有本任务的 L_D 读数。

## Blocker

**2026-12-29T02:57:01.910Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: premise: the reading was measured (AC-973: not-evaluated (declared): acceptance failed (exit 3) — carrier not evaluated — branch-scoped carrier root: this carrier declares root="/data/home/yale/work/quay-worktrees/gap-goal918-producer-binding-root-divergence" which is a LINKED WORKTREE (git-dir "/data/home/yale/work/quay/.git/worktrees/gap-goal918-producer-binding-root-divergence" != git-common-dir "/data/home/yale/work/quay/.git"), i.e. a branch-scoped reading, not a workspace measurement -> re-measure at the workspace root before judgi) [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/goal-outcome-contradicted-achieved.test.mjs,plugin/test/goal-outcome-contradicted-achieved.test.mjs,plugin/test/goal-outcome-contradicted-achieved.test.mjs,plugin/test/goal-outcome-contradicted-achieved.test.mjs changed=-]
- 处理：该红是 develop 夹具 `carrierDoc()` 把载体 `root` 写成「当前检出」造成的（在 linked worktree 里即触发本任务的具名拒绝）；已在同一会话内改为声明工作区根 + `producerRoot`，`.quay` 之外无其它改动。见 Evidence「落地前复验」。
- run_id：wk-prod-anchor
- session_id：ef5334b0-3c42-413c-87e3-9365d60a0fce
