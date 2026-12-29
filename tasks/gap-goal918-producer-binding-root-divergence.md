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

- [ ] AC1 恢复面读数：在 `/data/home/yale/work/quay` 先记 `git hash-object plugin/scripts/throughput-ab.ts` 与 `jq -c '{root,sha:.producerBinding.producerSha,generatedAt}' .quay/throughput-ab.json`；载体 `root` 不是 `/data/home/yale/work/quay` 时用盘上生产者重测一次 `node --experimental-strip-types plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay --out /data/home/yale/work/quay/.quay/throughput-ab.json` 并记退出码；然后 `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-982 --root /data/home/yale/work/quay` ⇒ **exit 0**。命令、四条判据的两臂 exit code、`generatedAt` 逐字贴进 Evidence。
- [ ] AC2 负控（这个绿不是拆守卫换来的）：把 canonical 载体拷进 `mkdtemp`、把 `producerBinding.producerSha` 换成 40 个 `0`，逐条 `bash -c "<AC-968/973/974/975 的 criterion 原文>"` ⇒ 四条**各 exit 3**，stderr 含 `produced by plugin/scripts/throughput-ab.ts@000000000000`。四条 exit code 与首行 stderr 贴进 Evidence。
- [ ] AC3 复发臂（本次事故形态）：同一 harness，只把载体的 `root` 改成一个 linked worktree 路径、`producerSha` 保持主检出的真实 sha ⇒ 四条**各 exit 3**，且 stderr 的理由**不是** stale-producer 那一句（新词表须与它可区分；硬规则 3b）。四条 exit code 与首行 stderr 贴进 Evidence；若这一臂返回 0/1，即 worktree 产出的载体仍被当工作区测量，AC3 未达成。
- [ ] AC4 声明的根：重测后 `jq -r '.producerBinding.producerRoot' /data/home/yale/work/quay/.quay/throughput-ab.json` 为绝对路径且等于重测用的 `--root`；`node --test --test-reporter=tap --test-name-pattern 'producerRoot' plugin/test/throughput-ab.test.mjs` ⇒ `# fail 0` 且 `# pass ≥ 1`。两条读数贴进 Evidence。
- [ ] AC5 不回归：`node --test plugin/test/throughput-ab.test.mjs` ⇒ `# fail 0`（现有 producer 契约：`judgeCarrierWrite` 两支、`producerBinding` 存在性与 40-hex 规则、carrier schema 不变）。

## Definition of Done

- [ ] AC1 的读数是**在 eval root（`/data/home/yale/work/quay`）上**取的，不只是任务 worktree 的夹具；四条判据 per-arm exit code 逐条贴出。上一次修法正是只在 worktree 里验过，这是它没守住的原因，本轮不得重犯。
- [ ] AC-982 的绿**不依赖「载体恰好躺在 canonical 路径」**：AC3 的具名拒绝有实跑读数，且它与 stale-producer 的理由词表可分（硬规则 3b：读不懂 / 不属于本工作区的载体不得与「合格」同形）。
- [ ] ⛔ 未改 AC-982 判据文本、未删四条守卫、未写死任何 sha；四条判据的改动同源内联（AC-982 动态读这四条并两臂判，任一条丢守卫或丢新臂即红）。
- [ ] 与 `gap-goal918-canonical-carrier-install-guard`（`ready`，`goal_ac: AC-977`，认领写侧）不重复：未改 `judgeCarrierWrite`、未重做其 `root≠目的地` 判据；若它已完成 canonical 重测，本任务记录该事实并跳过写入。
- [ ] 任务体记录一条「恢复 ≠ 修复」的读数：重测只让载体当下自洽，下一次从 worktree 产出并装到 canonical 的载体仍会出事 —— 那一条由步骤 3 / AC3 的机制承担，不是靠这次重测。

## Touches

- plugin/scripts/throughput-ab.ts
- plugin/test/throughput-ab.test.mjs
- goals/AC-968-goal-918-的主指标必须在生产载体上被测量-完整验收后-landed-tasks-h-的-a-b-读数-boots.md
- goals/AC-973-goal-918-的护栏必须在与主指标同一生产载体上被读出-首次落地率-worker-rounds-per-task-p.md
- goals/AC-974-goal-918-的退出条件-点估计至少-10-必须由两臂重算-相对提升-10-且与载体自带-claim-对账-而不只判.md
- goals/AC-975-goal-918-的主指标必须按复杂度匹配-a-b-改进须在-changed-lines-touches-test-ti.md
- tasks/gap-goal918-producer-binding-root-divergence.md
