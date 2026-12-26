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

- [x] **AC1（canonical 记录声明了覆盖自己内部等待的时限，且判据逐字转绿）**：`grep -c '^timeoutMs:' goals/AC-1072-*.md` = **1** 且值为 N；N ≥ 该记录 criterion 里最大的数值字面量 `timeout:<N'>`（贴 N 与 N' 两个数）；写入来自 store CLI（`git log -1 --format='%s' -- goals/AC-1072-*.md` 是 deadline 提交，`git show --stat` 只动该文件）；AC-1074 的 criterion 逐字写盘在主检出 `sh` ⇒ **exit 0** 且 stdout 含 `"misbudgeted":0` 与 `"judged":1`（贴 stdout 原文）。记录 status 不动（仍 `draft`）。
- [x] **AC2（声明的界限就是 gate/driver 真正执行的那个值——双臂并排，去掉任一臂结论就塌）**：scratch store 上同一判据（内含 `timeout:600000`、墙钟 >60000ms）两臂：① 记录声明 `timeoutMs: 600000` ⇒ 新 goal 事件 `durationMs > 60000` 且 reason **不含** `after 60000ms`；② 同一记录删掉 `timeoutMs` ⇒ 新事件 `verdict:"not-evaluated"`、`payload.cause:"timeout"`、reason 逐字含 `timed out after 60000ms`、`durationMs` ≈ 60000。两段事件整行并排贴。外加 `goalDriverChildTimeoutMs(N,"gate")` 的返回值 = N + 15000（贴数），证明 driver 不抢占。
- [x] **AC3（生产者闸：无声明/声明不足的记录**写不进去**，单点覆盖全部写面）**：先重新枚举写 goal 记录的代码点（立案值：`goal-store.ts:1354` 唯一设置 criterion、`goal-store-supersede.ts:116,152` 只翻 supersede 字段）并逐条判定；然后 scratch 三臂真 CLI 调用：① `quay goal write AC-9002 --criterion <含 timeout:600000>` 无 `--timeout-ms` ⇒ **exit ≠ 0**、stderr 点名 `AC-9002` + `600000` + 生效期限、目标文件**不存在**（对已存在记录则字节不变，贴 `cmp`）；② 同一条带 `--timeout-ms 60000`（低于内部值）⇒ 同样拒绝；③ 带 `--timeout-ms 600000` ⇒ exit 0、文件里两个字段都在，且**patch 臂**（该记录再写一次 status、省略 `--timeout-ms`）**允许**（沿用已存值）。再加边界负控：criterion 含 `timeout:30000` 且无声明 ⇒ **写入成功**（闸的界限是生效期限，不是「有字面量就拒」）。`node --test packages/quay/test/goal-store-timeout-budget-guard.test.mjs` 绿（贴 tests/pass/fail 三数）。
- [x] **AC4（对账后的那一份自己读得出主体，且这支分支带的就是它）**：`git show <本任务分支 HEAD>:goals/AC-1072-*.md` 的 frontmatter `timeoutMs` ≥ 其 criterion 里最大的数值字面量，且该 criterion 仍含 >60000 的数值字面量（贴两数）；用 `git clone --shared -b <本任务分支> /data/home/yale/work/quay <tmp>` 造独立 git 仓（其 `--git-common-dir` 是自己的 `.git` ⇒ 判据读的是这份副本的 `goals/`，⛔ 不是主检出），在 replica 里跑 AC-1074 的 criterion ⇒ **exit 0** 且 stdout 的 `judged ≥ 1`（`judged:0` / exit 3 一律记为**未达成**并如实说明，硬规则 3b）。
- [x] **AC5（交付形态 + 判据本体零改动）**：`bash scripts/test.sh --for-task <id>` exit 0（贴尾部与 exit）；`git diff --name-only <分叉点>..HEAD` ⊆ Touches（贴清单）；AC-1074 的 criterion `sha256` 与第 1 步相同（贴两行）；`git show --stat` 证明 `goals/` 只动 AC-1072 这一条。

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

## Delivery（2026-12-27，分支 `task/gap-ac1074-record-timeout-budget-never-declared` → `goal/GOAL-927`）

### 一、红基线在执行时**重测**（⛔ 未假定等于立案值）

```
$ quay goal show AC-1074 --json --root /data/home/yale/work/quay   # criterion 逐字写盘
bytes=2339   sha256=1f975fd95d8f212ffecfba8e798f69a19d14fe8df1747ffe4ad6cc0ac34264dc
$ sh <该文件>            （主检出 /data/home/yale/work/quay）
UNMET: 1 of 1 self-bounded AC(s) are mis-budgeted: AC-1072 waits up to 600000ms inside its own
criterion but declares no record timeoutMs, so the gate kills it at the 60000ms default and
records that as the AC verdict
EXIT=1    real 0m0.037s
```

自界集合枚举（`goals/AC-*.md` 共 **398** 条；内部数值字面量 `>60000` 的）：

```
self-bounded = 1 条 → [{ id: "AC-1072", need: 600000, own: null, all: [600000] }]
```

⇒ 修好 AC-1072 后 `judged` 仍 = 1（集合**不会变空**，⛔ 不是 exit 3）。

AC-1072 的 goal 事件（执行时重测）：

```
count = 15      histogram = {"not-evaluated|timeout": 15}      （0 条 pass / 0 条 fail）
first = 2026-12-26T16:11:47.461Z      last = 2026-12-26T18:51:08.079Z
last.payload.durationMs = 60040.05727   last.payload.evaluationRoot = /data/home/yale/work/quay-worktrees/goal-GOAL-927
```

⚠️ **与立案值的差异（照记，⛔ 不改判据迁就）**：立案记 **13** 条，执行时重测 **15** 条 —— 差的 2 条是立案（18:25Z）之后、本任务执行前又被同一个 60000ms 默认值杀掉的轮次，形态完全相同（`not-evaluated|timeout`）。这反而加强了立案结论：**缺陷在立案与执行之间又复发 2 次**。

### 二、先量后写（T 与 N 的来源）

`AC-1072` 的求值根是 goal worktree（`last.payload.evaluationRoot`），所以 T 在那里测，⛔ 不拿主检出的 `goals/` 冒充：

| 被测文本 | 根 | 墙钟 T | exit |
|---|---|---|---|
| canonical 逐字 criterion（单行正则读取器那版） | `/data/home/yale/work/quay-worktrees/goal-GOAL-927` | **1m38.337s** | 1（4 条 achieved AC 被自己的读取器判成 `Syntax error`：AC-1059/1062/1065/1068） |
| 对账后 criterion（块标量读取器 + 自有总预算） | 同上 | **1m42.023s** | 1（**只剩一条真 refutation**：AC-1065 `stale-audit-binding:…08759efd…!=d359293d…`） |

⇒ 两个读数合起来说明：canonical 那版不只是「贵」，它连 achieved AC 的 criterion 都读错（多行 YAML 只取第一物理行）。**这就是必须把 goal 分支那份读取器对账进 canonical 的实测理由**，不是偏好。

数值：

```
N' (criterion 自己声明并强制执行的内部总墙钟预算) = 600000   = max(600000, ceil(T=102.0s))  ← Plan 步骤 2 的下限
N  (记录自己声明的 timeoutMs)                   = 660000   = N' + DEFAULT_ACCEPTANCE_TIMEOUT_MS(60000)
```

**为什么 N ≠ N'**：闸门杀死判据的界限（N）必须**严格晚于**判据给自己的预算（N'），否则「判据自己如实报 NOT-EVALUATED」与「被闸门杀掉」会在同一毫秒上竞争，最坏情形退回立案那种「被杀记成结论」。这与 `goalDriverChildTimeoutMs` 的 `inner + GOAL_DRIVER_SPAWN_GRACE_MS` 是**同一个构造**（外层界限 = 内层 + 宽限），宽限取一个完整默认期限而不是 15000ms，因为判据收尾要跨 N 个子进程的 spawn。N=660000 ≥ N'=600000 ≥ 5.8×T ⇒ 声明盖得住它包住的量（硬规则 4 推论二），⛔ 不是「写个大数就安全」。

### 三、AC 逐条证据

**AC1 —— canonical 记录声明了覆盖自己内部等待的时限，且 AC-1074 的判据逐字转绿**

```
$ grep -c '^timeoutMs:' goals/AC-1072-*.md              → 1
$ grep -n  '^timeoutMs:' …                              → 129:timeoutMs: 660000
$ grep -o  'timeout:[ \t]*[0-9]\{4,\}' … | sort -u       → timeout:600000
N=660000 ≥ N'=600000 ✔
$ git log -1 --format='%s' -- goals/AC-1072-*.md
goals: AC-1072 field:criterion,expect,origin,timeoutMs by cli:125743     ← deadline 出现在 field 列表里
$ git show --stat 32ef87258
 1 file changed, 122 insertions(+), 47 deletions(-)                      ← 只动 AC-1072 这一个文件
$ sh <AC-1074 criterion 逐字>   （主检出）
{"judged":1,"misbudgeted":0}
EXIT=0
```

记录 status **未动**：写入前后均 `status: draft`。

**AC2 —— 声明的界限就是 gate 真正执行的那个值（双臂并排）**

scratch store 两臂，criterion **同一个字节**（`…spawnSync("sleep",["75"],{timeout:600000})`，墙钟 75s > 60s），只差 `timeoutMs` 一个字段：

```json
{"id":"e1c64a91…","item_id":"AC-9101","gate":"goal","verdict":"pass",         "timestamp":"2026-12-26T19:01:37.567Z","payload":{"reason":"acceptance passed (exit 0)","durationMs":75031.096389,"evaluationRoot":"…/arm1",…}}   ← 声明 timeoutMs: 600000
{"id":"4547ae49…","item_id":"AC-9101","gate":"goal","verdict":"not-evaluated","timestamp":"2026-12-26T19:01:22.594Z","payload":{"reason":"not-evaluated (timeout): acceptance timed out after 60000ms (killed) — set the record's `timeoutMs` or QUAY_ACCEPTANCE_TIMEOUT_MS","cause":"timeout","durationMs":60062.471583000006,"evaluationRoot":"…/arm2",…}}   ← 无 timeoutMs
```

- ① `durationMs=75031.1 > 60000`，`reason` **不含** `after 60000ms`（`acceptance passed (exit 0)`），`timeoutMs: 600000`；
- ② `verdict:"not-evaluated"`、`payload.cause:"timeout"`、reason 逐字含 `timed out after 60000ms`、`durationMs=60062.5 ≈ 60000`、`timeoutMs: 60000`；
- 去掉任一臂结论就塌：单看 ① 说不出「界限不是默认值之外的别的数」，单看 ② 说不出「换成记录声明就活过 60000ms」。

driver 派生上界（`goal-store.ts` 的 outer bound，证明 spawn 看门狗**不抢占**记录自己的时限）：

```
goalDriverChildTimeoutMs(660000,"gate") = 675000   (= 660000 + GOAL_DRIVER_SPAWN_GRACE_MS 15000)
goalDriverChildTimeoutMs(600000,"gate") = 615000
```

**生产记录侧的直接读数（补充，不在 AC 文本内）**：canonical 修好后对 AC-1072 自己跑一次 goal gate，它现在按**记录自己的** 660000ms 跑完并给出真判决，而不再是被 60000ms 杀掉：

```
$ quay goal gate AC-1072 --root /data/home/yale/work/quay
verdict: fail | timeoutMs: 660000 | timestamp: 2026-12-26T19:04:23.094Z
payload.durationMs: 100376.44128   payload.evaluationRoot: /data/home/yale/work/quay-worktrees/goal-GOAL-927
reason: acceptance failed (exit 1) — UNMET: AC-1065 is achieved but its own criterion exits 1:
        UNMET: 1 final-audit requirement(s) not met: stale-audit-binding:scripts/analysis/goal927-branch-model-acceptance.mjs:08759efd…!=d359293d…
```

⛔ **如实记**：这是 `fail`，不是 `pass`。它**不是本任务引入的缺陷**，也不是本任务要修的：`AC-1065` 在 goal worktree 里确实 achieved-but-failing（正是 AC-1072 这条不变量存在的理由）。修前它读 `not-evaluated|timeout`（「测不了」），修后它读「AC-1065 被推翻」——**从不可测量变成可行动**，这才是本 AC 要的方向；把 `fail` 写成通过才是禁用手法。

**AC3 —— 生产者闸：无声明/声明不足的记录写不进去（单点覆盖）**

执行时**重新枚举**写 goal 记录的代码点（`grep -rn 'writeFileSync' packages/quay/src/core/goal-store*.ts`，3 处，与立案同形，行号因新增代码位移）：

```
packages/quay/src/core/goal-store.ts:1385              ← 唯一设置 criterion 的写面（write()，被 writeBatch 复用）
packages/quay/src/core/goal-store-supersede.ts:116     ← 只翻 status/superseded-by（flipRecord）
packages/quay/src/core/goal-store-supersede.ts:152     ← 只并 supersedes（declareSupersedesOn），⛔ 两处都不改 criterion
```

⇒ 闸落在 `write()` 内即单点覆盖全部 criterion 写面；两处 side-write 保持可通过（**退役一条历史违规记录仍然办得到**，这是刻意的：`flipRecord` 不动 criterion，故闸不在那里）。

真 CLI 三臂（scratch store，`quay goal write … --store`，⛔ 不是单测）：

```
ARM 1  无 --timeout-ms，criterion 含 timeout:600000
  goal-store: write failed: AC-9002: its criterion waits up to 600000ms INSIDE ITSELF but the
  deadline in force is 60000ms — the 60000ms default is in force for this write (no record
  timeoutMs declared, no QUAY_ACCEPTANCE_TIMEOUT_MS set). … Declare a record deadline at least as
  long as the wait: AC-9002 --timeout-ms 600000 (or more), …
  EXIT=2      carriers on disk after arm 1: 0        ← 目标文件不存在
ARM 2  --timeout-ms 60000（低于内部值）
  … the deadline in force is 60000ms — this record's timeoutMs=60000. … REFUSED …
  EXIT=2      carriers on disk after arm 2: 0
ARM 3  --timeout-ms 600000（覆盖）
  EXIT=0      carrier 中：7:criterion: …{timeout:600000})   10:timeoutMs: 600000
ARM 3b PATCH 臂：同一记录再写一次（--title，省略 --timeout-ms）
  EXIT=0      carrier 中：3:title: AC-9002 retitled   10:timeoutMs: 600000   ← 沿用已存值
BOUNDARY（负控）: criterion 含 timeout:30000 且无声明
  EXIT=0      timeoutMs 行数 = 0      ← 闸的界限是【生效期限】，不是「有字面量就拒」
```

单测：`node --test packages/quay/test/goal-store-timeout-budget-guard.test.mjs` ⇒ **tests 8 / pass 8 / fail 0**。

闸的**位置**（AC3 要求「锁前/变更前」）：`write()` 内、`withFileLock` 里、`intent` CAS 之后、**任何字段赋值/落盘之前**——与 `assertValidTimeoutMs`/`assertValidSubjectGoal` 同一纪律（拒绝时什么都不写，三臂的「carriers on disk: 0」就是这条的读数）。它读的是**生效值**：criterion = 本次 patch ∪ 已存记录，期限 = `resolveAcceptanceTimeout(record.timeoutMs)`（record > env > default，**与 `goal gate` 同一个解析器**，所以写面与闸门不可能对「会被杀在哪个数」有分歧）。

**AC4 —— 对账后的那一份自己读得出主体，且这支分支带的就是它**

```
$ git show task/gap-ac1074-…:goals/AC-1072-*.md   frontmatter timeoutMs = 660000
  criterion 里最大的数值字面量 N' = 600000     ⇒ 660000 ≥ 600000 ✔（且 N' > 60000 ✔ 主体非空）
$ diff -u /tmp/canon1072.md <本任务分支的 goals/AC-1072-*.md>   → （无输出，exit 0）  ← 双载体**逐字节同一份**
$ git clone --shared -b task/gap-ac1074-… /data/home/yale/work/quay <replica>
$ git -C <replica> rev-parse --path-format=absolute --git-common-dir
  …/.quay/ac1074-evidence/replica/.git            ← 副本自己的 .git（判据读的是这份的 goals/）
$ cd <replica> && sh <AC-1074 criterion 逐字>
{"judged":1,"misbudgeted":0}
EXIT=0     judged=1 ≥ 1 ✔（⛔ 不是 judged:0 / exit 3）
```

**fan-in 冲突解析（DoD4 要求贴 cmp）**：`git merge develop` 时 `goals/AC-1072-*.md` **未产生文本冲突**——develop 自分叉点以来没动过该文件，goal 分支动过，故 ort 直接取本分支侧。与 `git show goal/GOAL-927:<path>` 的 `cmp` 结果：**不同**（预期且必要）。差异恰好是本次对账的内容：goal 分支那份 `timeoutMs: 300000` 且**没有任何数值字面量**（⇒ 若原样搬到 canonical，AC-1074 会 `judged=0` ⇒ exit 3，硬规则 3b），本分支那份 `timeoutMs: 660000` 且 criterion 保留 `{timeout:600000}` 字面量并**自己强制执行**它。即：本分支 = goal 分支那份读取器 + 缺失的字面量 + 由实测得出的记录期限。

**AC5 —— 交付形态 + 判据本体零改动**

```
AC-1074 criterion: 执行前 sha256 1f975fd9…4264dc (2339B) ；交付前再次逐字取 1f975fd9…4264dc (2339B)
cmp ← 逐字节相同（AC-1074 自己的 criterion 一个字节都没改）
git show --stat 32ef87258  → goals/ 下只有 AC-1072 一个文件（122+/47-）
```

scoped 门 `bash scripts/test.sh --for-task gap-ac1074-record-timeout-budget-never-declared --allow-thin` ⇒ **exit 0**（`tests 225 / pass 225 / fail 0`，尾部见「三点五」）。
`anti-drift-touches-check.ts --merge-target goal/GOAL-927` ⇒ `ANTI-DRIFT OK … 5 actual file(s), all within declared Touches (6 glob(s))`，exit 0。
`registry-bare-filename-scan.ts --check` ⇒ `PASS: … none in dead set (after=15)`，exit 0。
`node --test packages/quay/test/goal-store-timeout-budget-guard.test.mjs` ⇒ `tests 8 / pass 8 / fail 0`。

本任务**自己两个提交**改的文件（`git diff --name-only 59938edcc..361f8b2a9` 与 `git diff --name-only 361f8b2a9..4712e996a`）：

```
goals/AC-1072-…-carrier-绑.md
packages/quay/src/cli/help.ts
packages/quay/src/core/goal-store-types.ts
packages/quay/src/core/goal-store.ts
packages/quay/test/goal-store-timeout-budget-guard.test.mjs      （+ 本 task 文件本身）⇒ ⊆ Touches ✔
```

`anti-drift-touches-check.ts --merge-target goal/GOAL-927` 自己的判定（它按「两条基线」把 develop 合并带进来的内容与我的提交分开）：

```
BASELINE: merge target 'goal/GOAL-927' is a goal line behind the landing baseline 'develop'
          (21 commit(s) behind, 158 landed commit(s) of its own) — a valid catch-up landing;
          judging task gap-ac1074-record-timeout-budget-never-declared's own commits (two-line base).
ANTI-DRIFT OK: … — 5 actual file(s), all within declared Touches (6 glob(s))
```

⚠️ 如实记：`git diff --name-only 59938edcc..HEAD` 是 13 条 —— 多出的 8 条来自**必做的 `git merge develop`**（develop 上已提交的 `goals/AC-1071/1073/1074` 记录与若干 tasks/ 文件），**不是本任务写的**；逐提交看 `git show --stat` 每个都只动自己那几个文件。`scripts/test.sh --for-task` 的告警也印证这一点（`resolved tests for 2/6 Touches entries (0.33) < 0.5 ⇒ --allow-thin`：两条 Touches 目录项解析出了测试，其余是文档/记录路径）。

### 三点五、scoped 门（`scripts/test.sh --for-task … --allow-thin`）

执行记录（⛔ 如实记，包括失败的两次）：

1. **第一次**：把 stdout 重定向到 worktree 内的 `.quay/ac1074-evidence/scoped-gate.log` ⇒ 该文件被 `refresh-worktree-quay.sh` 的 stale-prune 步骤删掉（它同时报 `SNAPSHOT OVER BOUND — 4356745149 bytes > 536870912`，exit 3）。**该次运行的读数因此丢失**，⛔ 不拿它当证据。
2. **第二次**：同一命令、日志改写到 worktree 之外（`/tmp/ac1074-scoped-gate.log`），读到的结果是 `PREBUILT_DIST_MISSING`（exit 3）—— worktree 里没有 `packages/*/dist`（`refresh-worktree-quay.sh` 只带 `plugin/vendor` 的 dist，不带源码包的）。这正是 `scripts/test.sh` 头注释里那条「只消费预构建 dist」的契约，不是测试红。
3. **然后按契约先跑【真实 build 步骤】**（⛔ 不在 `scripts/test.sh`/fan-in 内 build）：
   `node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs`
   （build exit 0；随后 `plugin/scripts/sync-vendor.sh --sync-dist` 镜像到 `plugin/vendor/` —— 两处 `dist/` 都被 `.gitignore:4 dist/` 忽略，`git ls-files` 零命中 ⇒ 不进本分支。）
4. **第三次**：同一 scoped 门，日志在 `/tmp/ac1074-scoped-gate.log`（副本 `…/ac1074-evidence/scoped-gate.log`）：**`SCOPED GATE EXIT=0`**，尾部：
   ```
   ℹ tests 225
   ℹ suites 0
   ℹ pass 225
   ℹ fail 0
   ℹ cancelled 0
   ℹ skipped 0
   ℹ todo 0
   ℹ duration_ms 27677.480954
   tmp-root-telemetry: root=/tmp/quay-suite-989530-1PCWMT created=12 reaped=12 leaked=0 evaluated=true
   SCOPED GATE EXIT=0
   ```
   ⚠️ 该次运行的 `.quay` 刷新仍然失败（`refresh-worktree-quay.sh` exit 3，snapshot over bound）并打印「the suite may be environmentally red in this worktree」——它是**主检出 `.quay` 体积 4.3GB / 超过 512MB snapshot 上限**这条环境条件，与本任务改动无关，且该次仍 exit 0。

   静态检查层（早于测试层）逐条 PASS，含 `early-import-graph-check`、`scoped static checks`（30+ 条）、`checked-in-write-check`（`8761 write-verb call(s) … 0 inside the tree`）。

### 四、DoD 逐条

1. **生产面真实读数**：见上「生产记录侧的直接读数」——主检出（`/proc/2009979/cwd` = `/data/home/yale/work/quay`，执行时核实）上 `quay goal gate AC-1074 --root /data/home/yale/work/quay` 落**新**事件：
   ```
   {"id":"d336a330-…","item_id":"AC-1074","gate":"goal","verdict":"pass","timestamp":"2026-12-26T19:02:23.122Z","payload":{"reason":"acceptance passed (exit 0)","durationMs":42.38223900000003,"evaluationRoot":"/data/home/yale/work/quay-worktrees/goal-GOAL-927","treeSha":"a26058924a152a99f56fda72bdd3bc95d9c82bfc"}}
   ```
   `timestamp` 晚于任务起点（worktree 创建 `2026-12-26T18:51:07Z`）。同一 criterion 在主检出 `sh` 逐字 exit 0。
2. **声明是负载**：AC2 两臂 + `goalDriverChildTimeoutMs(660000,"gate")=675000`，见上。
3. **复发在生产侧有主**：记录级守卫（AC-1074，`status: active`）修后 `judged≥1`；写面闸在**变更前**拒绝（三臂真 CLI，`carriers on disk: 0`）。⚠️ **闸的生产暴露边界（章程约束，如实记）**：GOAL-927 `branch: true` 且章程要求先集成到 `goal/GOAL-927`、不自动合回 develop ⇒ 本任务的代码落地目标是 `goal/GOAL-927`，闸在**该分支 fan-in 之后**才对生产 driver 生效；⛔ **不写成「已在 develop 生效」**。立即可生效的那一半（记录声明）已经在 canonical 上生效，且正是上面那条 660000ms 的直接读数。
4. **双载体取假**：replica 读数（`judged:1`）与 canonical 文件读数并排（见 AC4）；fan-in 解析与 `cmp` 结果见 AC4 括号段。
5. **交付形态**：生产入口是**源码**（`plugin/scripts/goal-driver.ts` 的 `goalCliResolvable` 先解析 `<codeRoot>/packages/quay/bin/quay.ts`，出厂布局才落 `vendor/quay/dist/quay.js`；本仓库是源检出）⇒ 按 DoD5 如实记录，生产入口**不依赖**重建 bundle。（worktree 内为满足 `scripts/test.sh` 的 prebuilt-dist 契约构建过一次 `packages/*/dist` + 镜像 `plugin/vendor`，两者均 gitignored、`git ls-files` 零命中，故不构成交付物。）
6. **⛔ 禁用路线逐条确认**：① AC-1074 criterion 字节未改（`cmp` 逐字节相同）；② AC-1072 criterion 的数值字面量**仍在**（`{timeout:600000}`，且是判据自己强制执行的那个预算，⛔ 未被「重锚」抹掉）；③ `goals/*.md` **无手改**——两处写入都走 store 写面（`commitKindFile`，提交主题 `goals: AC-1072 field:criterion,expect,origin,timeoutMs by cli:…`），主检出侧（`32ef8725`，后由 driver 的 `propagateDocBranchToDevelop` 带进 develop）与 task 分支侧（`361f8b2a`，fan-in 后落到 `goal/GOAL-927`）各一次；④ N 有实测来源（T=102.0s 实测 + N'=600000 下限 + N=N'+60000 的构造）；⑤ **两侧都改了**。

### 五、暗轴（ADR-007）

- L_G：该轴仍暗,理由:本机无 archguard CLI（`command -v archguard` 空），本会话的 archguard MCP 工具取不到 schema（ToolSearch 零结果），因此拿不到真实的 cycles / god-package 读数；而本改动只给**既有**边（`goal-store.ts` → `goal-store-types.ts`，该 import 早已存在，本次只是多用一个符号）增加一个调用点，不新建模块、不新建依赖边 —— 但「无增量」是论证不是读数，故按暗轴声明，⛔ 不冒充读数。

## Blocker

**2026-12-26T20:05:27.623Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: every rejection must be the attribution gate refusing a criterion that carries bare failure exits; misfires: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the goal/GOAL-927 baseline red set: added=packages/quay/test/gap-goal-record-completeness-undefined.test.mjs,packages/quay/test/gap-goal-record-completeness-undefined.test.mjs changed=-]
- run_id：wk-prod-anchor
