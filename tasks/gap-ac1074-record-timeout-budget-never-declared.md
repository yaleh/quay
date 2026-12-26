---
id: gap-ac1074-record-timeout-budget-never-declared
title: AC-1074：criterion 内部等待超过门默认值的 AC 记录必须声明覆盖它的 record `timeoutMs` ——
  canonical 的 AC-1072 至今零声明（13/13 次 60000ms 被杀，修法只活在
  goal/GOAL-927），落地声明＋双载体对账＋写面 fail-closed，使判据逐字 exit 0 且主体非空
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  goal: GOAL-927
  schema: execution
goal_ac: AC-1074
---
**type:** execution

## Proposal

**红点只有一个，而且它已经重复了 13 次：canonical store 里的 AC-1072 记录让自己的判据等 600000ms，却从不声明 record `timeoutMs`，于是 goal gate 按 60000ms 默认把它杀掉，并把「被杀」记成 verdict。** 全部读数本轮实测（2026-12-27，主检出 `/data/home/yale/work/quay`，分支 `author`；`git rev-list --count develop..author` = 0、反向 = 0 ⇒ 主检出 = develop = `cc45a79f5`）。

### 一、AC-1074 判据逐字跑：exit 1，点名 AC-1072，且主体非空

从 store 取 AC-1074 的 criterion 逐字写盘（**2339 字节**，`sha256` 见交付段），在主检出 `sh`：

```
UNMET: 1 of 1 self-bounded AC(s) are mis-budgeted: AC-1072 waits up to 600000ms inside its
own criterion but declares no record timeoutMs, so the gate kills it at the 60000ms default
and records that as the AC verdict
EXIT=1    （实测 0.04s）
```

`judged=1` ⇒ **主体集合非空**（不是硬规则 3b 那种「量具不存在却绿」）。全 store 枚举（`goals/AC-*.md` 逐条取 criterion + `timeout:[ \t]*[0-9]{4,}` 字面量）：内部字面量 >60000 的记录**只有 AC-1072 一条**；`AC-1066`（内部最大 20000，已声明 `timeoutMs: 60000`）与 `AC-1073`（内部最大 30000，未声明，但默认 60000 已覆盖）都合法 ⇒ 修好 AC-1072 后 `judged` 仍是 1，**不会因为「集合变空」而 exit 3**。

### 二、直接量：13 条 goal 事件，13/13 都是 60000ms 被杀

`.quay/gate-events.jsonl` 里 `item_id:"AC-1072"` 且 `gate:"goal"` 的事件：

```
count = 13      histogram = {"not-evaluated|timeout": 13}     （没有任何 pass/fail 判决）
durationMs = 60041,60054,60041,60062,60054,60048,60060,60061,60062,60056,60062,60046,60045,60058
first = 2026-12-26T16:11:47.461Z      last = 2026-12-26T18:25:00.125Z
last.payload.reason   = "not-evaluated (timeout): acceptance timed out after 60000ms (killed) —
                         set the record's `timeoutMs` or QUAY_ACCEPTANCE_TIMEOUT_MS"
last.payload.evaluationRoot = /data/home/yale/work/quay-worktrees/goal-GOAL-927
```

⇒ **一条运行中永远等不到自己答案的判据，在台账里只留下「被杀」**，13 次全是这个形态。AC-1074 要堵的就是这一格：记录自己的时限必须盖得住自己判据的内部等待。

### 三、修法已经写过一次，但它只活在 goal 分支上

| 载体 | `goals/AC-1072-*.md` | `grep -c '^timeoutMs:'` | criterion 形态 |
|---|---|---|---|
| canonical（author = develop） | 1461B folded 一行式 | **0** | 含**数值字面量** `timeout:600000`（`spawnSync(..., timeout:600000)`） |
| `goal/GOAL-927`（tip `59938edcc`） | 块标量 `criterion: \|-` | **1**（`timeoutMs: 300000`） | `const decl=Number(field(t,"timeoutMs")); const bound=…` — **没有任何数值字面量** |

后者由 commit `5dcc29c1e`（`goals: AC-1072 判据可读出「已满足」并声明 timeoutMs`）写入。`git log -1` 只在该分支上。⇒ 与 `gap-ac1073-parse-before-execute-fix-never-reached-develop` 同型的第二例：**修法存在、被判据的树从未收到**。

### 四、为什么必须改 canonical，而不是只改 goal 树

- AC-1074 的 criterion 用 `git rev-parse --path-format=absolute --git-common-dir` **自己解析 canonical store**（`<base>/goals`），⛔ 不读 criterion 求值根。所以它判的是主检出的 `goals/`。
- 生产 goal driver 的代码根同样是主检出：`.quay/{goal,promotion,worker}-driver.pid` 三份都是 **2009979**，`readlink /proc/2009979/cwd` = `/data/home/yale/work/quay`。
- 反过来，**AC-1072 的 criterion 求值根是 goal worktree**（上表 `evaluationRoot`），所以「量它到底要跑多久」必须在 `/data/home/yale/work/quay-worktrees/goal-GOAL-927`（`59938edcc`，该根下有 10 条 achieved GOAL-927 AC，正是它逐个重跑的数量）里测，⛔ 不能拿主检出的 `goals/` 冒充。

**⚠️ 硬规则 4c：这个量要穿过三层还取得到。** ①判据**被执行**的文本来自 canonical 记录；②判据**扫描的 haystack** 是求值根（goal worktree）的 `goals/`；③`timeoutMs` **被解析进 gate** 的值只来自 canonical 记录（`resolveAcceptanceTimeout(record.timeoutMs)`，`goal-store.ts:1138`，在 env/default 之前）。⇒ 只改其中一层都会留下一个恒红/空转的形态（这正是 `gap-ac1064-timeoutms-reading-self-match` 的教训，本任务复用它的结论，不重新发现）。

### 五、陷阱一：goal 分支那份 criterion 会把这条判据变成「空转」

AC-1074 的判据只认 **`timeout:[ \t]*([0-9]{4,})` 形式的数值字面量**。goal 分支那版的 bound 是变量 ⇒ 若把整份搬到 canonical：`want.length===0` ⇒ `judged===0` ⇒ 判据 **exit 3 `NOT-EVALUATED`（"no AC record declares an internal timeout above the gate default, so this rule has no subject"）**，⛔ 这不是绿，也不是「已达成」。⇒ 对账后的**那一份** criterion 必须保留至少一个 >60000 的**数值字面量**（同时声明 ≥ 它的 `timeoutMs`）。若执行时认定该字面量已无法保留，则本任务必须如实报「主体集合将变空、AC-1074 只能落在 exit 3」，⛔ 不得把 exit 3 写成通过。

### 六、陷阱二：读回字段的投影会骗人

- `quay goal get AC-1072 --json --store --root <ws>` 的输出**不含 `timeoutMs`**（本轮实测：`grep -o '"timeoutMs":[^,]*'` 零命中）——它是记录投影，不是文件。
- `quay goal show AC-1072 --json --root <ws>`（ABI 路由）**含** `timeoutMs`（本轮 `--dry-run` 写入回显 `"timeoutMs": 600000`）。
⇒ 验收一律读 **canonical 文件 frontmatter** 或 ABI `show --json`；⛔ 不得用 store `get` 的缺席判「没写进去」（硬规则 3b 的同形误判）。

### 七、写面事实（决定了为什么还差一个生产者闸）

- `--timeout-ms` 是 **store-only flag**（`packages/quay/src/cli/goal.ts` 的 `STORE_ONLY_WRITE_FLAGS`）：ABI `goal_write` 的 view-model 没有这个字段，走 ABI 会**静默丢弃**——这正是「声明了却等于没声明」的成因而非巧合。
- 写入链：`assertValidTimeoutMs`（`core/goal-store.ts:440`）只校验「正整数」；字段落盘在 `:1354`；deadline-only 写入在提交主题里可区分（`:1397` 把 `timeoutMs` 记入 `touched`，`:1402` 调 `commitKindFile(goalDir, fileName, id, action, "goals")`）。
- **没有任何机件从 criterion 的内部字面量派生「声明下界」**：`grep -rln 'self-bounded|mis-budgeted|misbudgeted' plugin packages scripts` = **0 命中**。⇒ 下一条带 `timeout:<N>`（N>默认）的记录仍然可以被无声明写入，再被 60000ms 杀 13 次。
- 发生率（硬规则 12，不是凭空设前置）：AC-1050（GOAL-918）、AC-1059、AC-1064（GOAL-927）三条 per-goal 守卫在台账里**都读 pass**，而记录仍被无声明写入；本条记录已产生 13 次 `not-evaluated(timeout)`。⇒ 生产者闸已有 3 次「没拦住」的实测，不是观察项。
- 写 goal 记录的代码点只有两处（`grep -rn 'writeFileSync' packages/quay/src/core/goal-store*.ts`）：`goal-store.ts:1354`（**唯一设置 criterion 的写面**）与 `goal-store-supersede.ts:116,152`（只翻 `superseded-by`/status，不改 criterion）。⇒ 闸落在 `write()` 内即单点覆盖（执行时须**重新枚举**，⛔ 不假定仍等于立案值）。

### 八、范围与边界（⛔ 不要越界，也不要缩水）

- **GOAL-927 章程是硬约束**（`goals/GOAL-927-*.md`）：`branch: true`、**「产品实现和验收机件先集成到 goal/GOAL-927，不自动合回 develop」**。⇒ 本任务带 `goal_ac: AC-1074` 时 `resolveTaskMergeTarget` 会把代码落地判到 `goal/GOAL-927`，**闸的生产暴露取决于人后续的 goal 分支 fan-in**——这是章程决定的，⛔ 不是本任务可以自行改落点的理由，也⛔ 不能写成「闸已在生产生效」。
- **生产侧此刻的记录级守卫就是 AC-1074 自己**（status `active`，每轮由主检出的 goal driver 跑它的 criterion）。所以「记录修复」这一半是**立刻生效**的；「写面拒绝」那一半是**更早一步的拦截**，两者都要，且证据要分开贴。
- **canonical 写入是 out-of-band 的 store 写入**（与 goal driver 写记录同一路径），它落的是 canonical 分支上的 `goals/` 提交，⛔ 不是本任务 task 分支的一部分；task 分支（→ `goal/GOAL-927`）带的是：写面闸 + 测试 + **对账后的同一份记录**。fan-in 时若该记录与 goal 分支那份冲突，按 §五 的内容解，并把冲突解析写进交付。
- ⛔ 禁用手法（逐条都要在交付里确认没走）：① 改 AC-1074 自己的 criterion（那是以改量具的方式让量具变绿）；② 重锚 AC-1072 的 criterion 把数值字面量抹掉（`judged→0` ⇒ exit 3，硬规则 3b）；③ 手改 `goals/*.md`（绕过 `commitKindFile` 的记录不再有 deadline-only 主题，也无 patch 校验）；④ 不测量就把 N 写大（硬规则 4：声明必须 ≥ 它所包住的那个量，而不是「写个大数就安全」）；⑤ 只改 goal 树不改 canonical（第四节）。

<!-- dedup-ref --> 机制去重（⛔ 不按症状关键词）：`grep -rn '^goal_ac: *AC-1074' tasks/ goals/` = **0**；`grep -rln 'AC-1074' tasks/` 只命中 `gap-ac1073-parse-before-execute-fix-never-reached-develop`（它是立案轮的 12 条 active 枚举里提到本 AC 的 id，不是声明）。相邻但不重复三条：`gap-ac1064-timeoutms-reading-self-match`（**done**，`goal_ac: AC-1064`）处理「同一个 timeoutMs 字段的**三层载体**取不到」的机制——本任务**复用**它的三层结论，判据与载体不动；`gap-goal-ac-timeout-calibration-derived-from-measured-cost`（**done**，`goal_ac: AC-1059`）处理「声明的**数值下限**由实测成本派生」，其 `plugin/scripts/goal-ac-timeout-calibration.ts` 在本轮 `find` 里**已不存在**（⛔ 本任务不得引用一个不在树上的机件，Plan 用直接测量替代）；`gap-ac1073-parse-before-execute-fix-never-reached-develop`（**ready**，`goal_ac: AC-1073`）是该仓库同一形态的另一条记录，落地路径不同（它要 develop，本任务 canonical 即可见效）。以上四条与本案**机制不同、验收独立**，故 **separate**。

<!-- dedup-ref --> 粒度决定（`plugin/scripts/task-granularity-advice.ts`，本轮实跑，Touches 见下）：`peers` = `gap-ac1073-parse-before-execute-fix-never-reached-develop`（ready）、`gap-goal927-activation-gate-criterion-root`（todo，goal_ac AC-1066），两者共享 `packages/quay/src/core/goal-store.ts`；决策 **separate**：验收互不相干（AC-1074 vs AC-1073 vs AC-1066），机制不同（记录时限自洽 vs 判据解析 vs 根推导），共享文件由调度器按 Touches 串行即可；合并会把三条 AC 的验收混成一个。`goals/` 记录路径被该工具判为非 substantive（不参与重叠判定），但本任务仍把它写进 Touches 以便 `git diff` 归因。

## Plan

1. **红基线重新测量（⛔ 不假定等于本文）**：`quay goal show AC-1074 --json --root /data/home/yale/work/quay` 取 criterion 原文写盘（`sha256` 与字节数一起贴），主检出错 `sh` ⇒ 贴 exit 与逐字 stderr；再枚举 `goals/AC-*.md` 的「内部数值字面量 >60000」集合与各自 `timeoutMs`（贴条数与清单），并重算 AC-1072 的 13 条事件直方图与末条时间戳。任何一项与本文不同 ⇒ 照记并说明差在哪，⛔ 不改判据迁就。
2. **先量后写**：在 AC-1072 的**求值根** `/data/home/yale/work/quay-worktrees/goal-GOAL-927`（`59938edcc`）里，用 canonical 那条 criterion 的**逐字文本**跑 `timeout 1800 sh -c <criterion>`，用 `time` 记墙钟 T（该根 10 条 achieved GOAL-927 AC，会被逐个重跑）。已知下界：13 次都在 60000ms 未完成。`N = max(600000, ceil(T))`——**声明不得低于它所包住的量**（硬规则 4 推论二）；若 T 因探针窗口取不出，则如实报「T 未测出」，并以实测下界 + 已测分项说明 N 的来源，⛔ 不空口放大。
3. **canonical 写入（走 store 写面，⛔ 不手改）**：`quay goal write AC-1072 --timeout-ms <N> --store --root /data/home/yale/work/quay`（立案已实测 `--dry-run` 回显 `"timeoutMs": 600000` 且文件 `cmp` 零变化）。随后：`grep -c '^timeoutMs:' goals/AC-1072-*.md` = 1、值为 N、`git log -1 --format='%s' -- goals/AC-1072-*.md` 是 deadline 写入（主题含 `timeoutMs`）、`git show --stat <该提交>` 只动这一个文件。若提交被 `precommit-guard` 挡住（轮在跑）⇒ 按硬规则 11 `git reset` 后重试，⛔ 不用手写文件替代；把拒绝原文贴进交付。
4. **证明声明是负载（不是装饰）**：scratch store 双臂，判据逐字相同、只差 `timeoutMs` 一个字段——① 声明 `timeoutMs: 600000` ⇒ `quay goal gate <fixture> --root <scratch> --store` **活过 60000ms**（新事件 `durationMs > 60000`，reason **不**点名 60000ms；跑完或按声明值被杀都可，关键是**被杀界限不是默认值**）；② 删掉该字段 ⇒ 同一判据 `verdict:"not-evaluated"`、`payload.cause:"timeout"`、reason 点名 `60000ms`、`durationMs≈60000`。再补一条静态读数：`goalDriverChildTimeoutMs(N,"gate")` = `N + 15000`（`goal-store.ts` 的 outer-bound 派生），证明 driver 的 spawn 看门狗**不会**抢占记录自己的时限。
5. **生产者闸（单点、fail-closed）**：在 `packages/quay/src/core/goal-store.ts` 的 `write()` 内、**取锁前/任何变更前**（与 `assertValidTimeoutMs`/`assertValidSubjectGoal` 同一纪律：拒绝时什么都不写），用与 AC-1074 判据**同一字面量规则**（`timeout:[ \t]*[0-9]{4,}`）从**生效的** frontmatter（patch ∪ 已存记录）算出内部最大等待，若 > 生效期限（`timeoutMs` ?? env ?? `DEFAULT_ACCEPTANCE_TIMEOUT_MS`）⇒ 抛错，**点名**记录 id、内部数值、生效期限，并指出解除方式（`--timeout-ms ≥ 内部值`）。检测器与错误文本落 `goal-store-types.ts`（与 `assertValidSubjectGoal` 同侧）。补 `packages/quay/test/goal-store-timeout-budget-guard.test.mjs`。
6. **双载体对账**：把本任务 branch 里的 `goals/AC-1072-*.md` 与 canonical 对齐成**同一份内容**（criterion 保留 >60000 的数值字面量，见 Proposal §五；若保留 goal 分支那份更强的块标量解析能力，就必须在其中带上数值字面量）。用 `git clone --shared -b <本任务分支> /data/home/yale/work/quay <tmp>` 造独立 git 仓（其 `--git-common-dir` 是自己的 `.git` ⇒ 判据读的是副本的 `goals/`），在 replica 里跑 AC-1074 的 criterion。
7. **判据本体零改动**：交付前对 AC-1074 的 criterion 原文再取一次 `sha256`，与第 1 步相同；`git diff --name-only` 出 Touches 之外为空。
8. **回归与交付形态**：`bash scripts/test.sh --for-task <id>`（worktree 内 dist 不在时先跑**真实 build 步骤**，⛔ 不在 `scripts/test.sh`/fan-in 内 build）；scoped 静态检查全 PASS；最后逐条确认 Proposal §八 的五条禁用手法都没走。

## AC

- [ ] **AC1（canonical 记录声明了覆盖自己内部等待的时限，且判据逐字转绿）**：`grep -c '^timeoutMs:' goals/AC-1072-*.md` = **1** 且值为 N；N ≥ 该记录 criterion 里最大的数值字面量 `timeout:<N'>`（贴 N 与 N' 两个数）；写入来自 store CLI（`git log -1 --format='%s' -- goals/AC-1072-*.md` 是 deadline 提交，`git show --stat` 只动该文件）；AC-1074 的 criterion 逐字写盘在主检出 `sh` ⇒ **exit 0** 且 stdout 含 `"misbudgeted":0` 与 `"judged":1`（贴 stdout 原文）。记录 status 不动（仍 `draft`）。
- [ ] **AC2（声明的界限就是 gate/driver 真正执行的那个值——双臂并排，去掉任一臂结论就塌）**：scratch store 上同一判据（内含 `timeout:600000`、墙钟 >60000ms）两臂：① 记录声明 `timeoutMs: 600000` ⇒ 新 goal 事件 `durationMs > 60000` 且 reason **不含** `after 60000ms`；② 同一记录删掉 `timeoutMs` ⇒ 新事件 `verdict:"not-evaluated"`、`payload.cause:"timeout"`、reason 逐字含 `timed out after 60000ms`、`durationMs` ≈ 60000。两段事件整行并排贴。外加 `goalDriverChildTimeoutMs(N,"gate")` 的返回值 = N + 15000（贴数），证明 driver 不抢占。
- [ ] **AC3（生产者闸：无声明/声明不足的记录**写不进去**，单点覆盖全部写面）**：先重新枚举写 goal 记录的代码点（立案值：`goal-store.ts:1354` 唯一设置 criterion、`goal-store-supersede.ts:116,152` 只翻 supersede 字段）并逐条判定；然后 scratch 三臂真 CLI 调用：① `quay goal write AC-9002 --criterion <含 timeout:600000>` 无 `--timeout-ms` ⇒ **exit ≠ 0**、stderr 点名 `AC-9002` + `600000` + 生效期限、目标文件**不存在**（对已存在记录则字节不变，贴 `cmp`）；② 同一条带 `--timeout-ms 60000`（低于内部值）⇒ 同样拒绝；③ 带 `--timeout-ms 600000` ⇒ exit 0、文件里两个字段都在，且**patch 臂**（该记录再写一次 status、省略 `--timeout-ms`）**允许**（沿用已存值）。再加边界负控：criterion 含 `timeout:30000` 且无声明 ⇒ **写入成功**（闸的界限是生效期限，不是「有字面量就拒」）。`node --test packages/quay/test/goal-store-timeout-budget-guard.test.mjs` 绿（贴 tests/pass/fail 三数）。
- [ ] **AC4（对账后的那一份自己读得出主体，且这支分支带的就是它）**：`git show <本任务分支 HEAD>:goals/AC-1072-*.md` 的 frontmatter `timeoutMs` ≥ 其 criterion 里最大的数值字面量，且该 criterion 仍含 >60000 的数值字面量（贴两数）；用 `git clone --shared -b <本任务分支> /data/home/yale/work/quay <tmp>` 造独立 git 仓（其 `--git-common-dir` 是自己的 `.git` ⇒ 判据读的是这份副本的 `goals/`，⛔ 不是主检出），在 replica 里跑 AC-1074 的 criterion ⇒ **exit 0** 且 stdout 的 `judged ≥ 1`（`judged:0` / exit 3 一律记为**未达成**并如实说明，硬规则 3b）。
- [ ] **AC5（交付形态 + 判据本体零改动）**：`bash scripts/test.sh --for-task <id>` exit 0（贴尾部与 exit）；`git diff --name-only <分叉点>..HEAD` ⊆ Touches（贴清单）；AC-1074 的 criterion `sha256` 与第 1 步相同（贴两行）；`git show --stat` 证明 `goals/` 只动 AC-1072 这一条。

## DoD

**REAL LANDING（DIR-026 Reading A）：不是「单测绿了」，而是 canonical store（生产 goal driver 真正读的那份）里这条判据的判据逐字 exit 0、它自己的 goal gate 落一条 `pass`，并且下一条同类记录**写不进去**。**

1. **生产面真实读数**：主检出（`/proc/2009979/cwd` = `/data/home/yale/work/quay`）上 `quay goal gate AC-1074 --root /data/home/yale/work/quay` 产生**新的** `gate:"goal"` 事件，`verdict:"pass"`，`timestamp` 晚于本任务的起点时刻（贴整行）；同一 criterion 在主检出 `sh` 逐字 exit 0。⛔ 只贴一次 shell 运行不算落地。
2. **声明是负载，不是装饰**：AC2 的两臂事件（60000ms 被杀 vs 活过 60000ms）与 driver 派生上界读数并排；去掉任一臂，结论就塌。
3. **复发在生产侧有主**：记录级守卫（AC-1074 自己的 active criterion，每轮由主检出 driver 跑）在修复后保持 `judged ≥ 1`；写面闸（AC3）在**锁前/变更前**拒绝下一条无声明记录，三臂是 scratch 上的真 CLI 调用，⛔ 单测绿不算。闸的生产暴露受 GOAL-927 章程约束（先集成 `goal/GOAL-927`），**如实写进交付**，⛔ 不写成「已在 develop 生效」。
4. **双载体取假**：AC4 的 branch 副本读数（`judged ≥ 1`）与 canonical 文件读数并排；fan-in 时若 `goals/AC-1072-*.md` 与 goal 分支那份冲突，把解析后的内容与 `git show goal/GOAL-927:<path>` 的 `cmp` 结果一并贴出；若执行时出现「集合会变空」的分叉，按 Proposal §五 如实报，⛔ 不把 exit 3 写成通过。
5. **交付形态**：AC5。若生产入口解析出的是 bundle，则由**真实 build 步骤**重建 + `plugin/scripts/sync-vendor.sh --sync-dist`（⛔ 不在 `scripts/test.sh` / fan-in 内 build）；若入口是源码（立案时 goal driver 走的是源码入口），如实记录后不重建。
6. **⛔ 禁用路线逐条确认**：AC-1074 criterion 字节未改；AC-1072 criterion 的数值字面量仍在（⛔ 未被「重锚」抹掉）；`goals/*.md` 无手改（提交均由 store 写面产生）；N 有实测来源；canonical 与 goal 树两侧都改了。

## Touches

- `goals/AC-1072-goal-927-的-achieved-判定不得被自己的判据推翻-任何-achieved-ac-若其-carrier-绑.md`
- `packages/quay/src/core/goal-store.ts`
- `packages/quay/src/core/goal-store-types.ts`
- `packages/quay/test/goal-store-timeout-budget-guard.test.mjs`
- `packages/quay/src/cli/help.ts`
- `tasks/gap-ac1074-record-timeout-budget-never-declared.md`
