---
id: gap-fan-in-cleanup-locked-worktree-falsifies-landed-round
title: fan-in cleanup 对 harness 锁定的 worktree 单 --force 必然 exit 128：已 ff 落地且已
  flip done 的轮次被记成 exited-not-landed（2027-01-01 实测 5/5，worktree 位置 × cleanup 结果
  2×2 零例外）
status: ready
labels:
  - gap
  - defect
  - driver
  - worker
  - fan-in
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**一句话**：worker 若用 Claude Code 自己的 worktree 隔离（`EnterWorktree`，落在 `<root>/.claude/worktrees/<task>`），该 worktree **带 session 锁**；quay 的 disposal 只有单个 `--force`，git 对 locked worktree 一律拒绝（exit 128）⇒ cleanup 必失败；而 landing 判定把「残留 worktree」当**落地证伪项** ⇒ 一个 ff 已落地、flip-done 已成功的轮次，被写进唯一的落地载体 `worker-outcome.jsonl` 为 `exited-not-landed`。

### 读数 1（求值根 `/data/home/yale/work/wesep-js`，2027-01-01，run_id `wk-prod-anchor`）

当天 38 份 `.quay/fan-in-*.log` 按「worktree 位置 × cleanup exit」分组，**零例外**：

```
plain-wt | cleanup=0: 33    (worktree 在 /data/home/yale/work/wesep-js-worktrees/<task>)
claude-wt | cleanup=1:  5   (worktree 在 /data/home/yale/work/wesep-js/.claude/worktrees/<task>)
```

5 个失败样本，逐个核过 `worker-outcome.jsonl`：

| task | fan-in cleanup | mechanical_fan_in.outcome | landedSha 是 develop 祖先 | 磁盘 status | worker-outcome.final_state |
|---|---|---|---|---|---|
| gap-cascade-v2-e2e | exit 1（wall_ms 6） | landed | 是 | done | exited-not-landed |
| gap-decision-checker-report-only-default | exit 1 | landed | 是 | done | exited-not-landed |
| gap-decision-stage-scoring | exit 1 | landed | 是 | done | exited-not-landed |
| gap-decision-stage-states | exit 1 | landed | 是 | done | exited-not-landed |
| gap-pit-separation-selection-probe | exit 1 | landed | 是 | done | exited-not-landed |

五条的 `failure_reason` 逐字都是 `leftover worktree task/<id> still present`；而同一条记录的 `mechanical_fan_in.outcome` 是 `landed` 且带 `landedSha`。两个字段互相矛盾，且在同一个 JSON 对象里。

### 读数 2（git 行为，临时仓库实测）

```
$ git worktree lock --reason "claude session x (pid 1)" ../wt
$ git worktree remove --force ../wt
fatal: cannot remove a locked working tree, lock reason: claude session x (pid 1)
use 'remove -f -f' to override or unlock first
exit=128

$ git worktree unlock ../wt && git worktree remove --force ../wt   ⇒ exit=0
$ git worktree remove --force --force ../wt                        ⇒ exit=0
```

`cleanup` 步的 `wall_ms: 6` 与 exit 128 一致：git 立刻拒绝，不是超时、不是竞争。

### 机制链（文件:行）

1. worker 用 harness 的 worktree 隔离建出 `.claude/worktrees/<task>`，该 worktree 被 **lock**，lock reason 里带 `claude session <task> (pid …)`。
2. `plugin/scripts/worker-fan-in.ts:6210`：`git -C <root> worktree remove --force <wt>` —— 单 `--force` ⇒ 128。同一步的 `git branch -D task/<id>` 也失败（分支仍被这个 worktree 占用）⇒ 分支一起残留。
3. `plugin/scripts/worker-driver.ts:2512` 的 `computeLandingState`：即使已经拿到 ff 结果的 `landedSha`，分支里仍然 `if (worktreePresent === true) failedParts.push("leftover worktree …")`（:2528）⇒ `failed`。
4. `computeOutcome`（`plugin/scripts/worker-driver.ts:1103`）把 `landed !== true` 映射成 `final_state = "exited-not-landed"`。

### 为什么这是缺陷，而不是「诚实的 fail-closed」

`landedSha` 是 **ff 之后**读到的合并目标提交，它的祖先关系就是「落地」这件事本身；「残留 worktree」是**清理**这件事的读数。把清理读数当落地证伪项，等于让一个下游动作的成败去改写一个已经发生的事实。:2527 的 `verifiedBy` 字符串自己写着判据是「landedSha is <branch> tip/ancestor ∧ no leftover worktree」——两个本来不同的量在这里被合成了一个。

### 影响面

- 唯一落地载体说谎：`exited-not-landed` 被 `plugin/scripts/rework-predictors.ts:94`/`:105` 的 `NON_LANDED_STATES` 计入 non-landed ⇒ 返工/未落地率被这 5 条抬高，且会进 dashboard / observation 的同一族读数。
- 工作树卫生：worktree 目录 + `task/<id>` 分支双双残留（核过：`gap-cascade-v2-e2e`、`gap-decision-stage-scoring` 的分支当时仍在，后者 worktree 目录也还在）。
- **不**触发重复派发：blocker 投影 `statusSource:"merge-target"`、`statusPreserved:true` 保住了 status=done。所以这是**读数缺陷**，不是派发缺陷。
- 覆盖面是 9 个调用点（见 Plan），不是一处。

### 已有相关任务与差别

`gap-fan-in-lock-recheck-worktree-absent-already-landed`、`gap-orphan-already-landed-third-state-and-outcome-timestamps`、`gap-goal918-blockernote-replays-stale-status-unlands-landed-task`、`gap-fan-in-flip-done-already-done-not-landed` 都处理过「已落地被记成未落地」的**别的成因**（持锁复核缺失、主检出旧快照回写 status、flip 早于 ff）。本条是**disposal 本身在 locked worktree 上必失败**这一新成因，且本仓没有任何一处写过 `worktree unlock`（grep 零命中）。

## Plan

1. **disposal 收口，一处实现**：新增共享叶子 `plugin/scripts/worktree-disposal.ts`，导出 `disposeWorktree({root, path, branch?, timeoutMs?})`：先 `git worktree unlock <path>`（best-effort：非 locked 时 exit≠0 可忽略，但 stderr 必须留进结果），再 `git worktree remove --force --force <path>`，再可选 `git branch -D <branch>`。返回三态可区分：`removed:true` / `removed:false`+具名 stderr / 读不懂（git 不可用）。⛔ 读不懂不得与 `true` 同形（硬规则 3b）。
2. **改 9 个调用点**（⛔ 不是改一处）：`worker-fan-in.ts:6210`、`worker-fan-in.ts:6966`、`worker-fan-in.ts:6982`、`worker-driver.ts:1982`、`worker-driver.ts:2204`、`integration-batch-merge.ts:1053`、`slice-readings.ts:498`、`goal-driver.ts:3512`、`goal-driver.ts:3608`。每处贴「改前 / 改后」同一命令的读数。
3. **落地判定去耦**：`computeLandingState` 的 `landedSha != null` 分支**不再**用 `worktreePresent` 证伪；把 cleanup 变成并列的**独立读数**（新增字段，如 `cleanup:{worktreePresent, removed}`）随结果带出，`computeOutcome` 据此仍写 `completed`，cleanup 失败只写进该记录自己的字段。⛔ 不新增 `final_state` 词表取值，`assertFinalState` 不动。
   **⛔ 不得顺手放宽的另一半**：`landedSha == null` 的 status-based 分支判据逐字不变（status=done ∧ 无残留），并用负臂测试证明它没被放宽。
4. **测试用真实 git，不用 seam 回显**：tmp 里 `git init` + `worktree add` + **真** `git worktree lock`，跑产物 helper：
   - 正臂：`removed:true`；
   - 负臂：把 unlock 步骤关掉 ⇒ 回到 128（证明正臂测的是 unlock 这一步）；
   - 判定臂：`computeLandingState(…, landedSha=祖先)` 且 worktree 在 ⇒ 不再 `failed`；`computeLandingState(root, task, null)` 且 status=ready ⇒ 仍 `failed`。
5. **5b 清扫**：把本仓**全部** `worktree remove` 调用点（grep 计数，不止上面 9 处）逐个判「该不该走 helper」，不该的写明理由；贴命中数与前 3 条实际内容。
6. **发布边界（本任务不改实现，但必须写进任务体）**：别的项目跑的是安装版（wesep-js 是 `quay 0.39.0` 的 `plugin/scripts/dist/*`），本修复要经过 release 才会影响它们；wesep-js 那 5 条历史 `exited-not-landed` 记录**不回写**（记录是历史的，改读取侧即可）。

## Evidence

> 判据口径：每条都是**命令 + 输出**。durable 载体是新增的 `plugin/test/worktree-disposal.test.mjs` 与 `plugin/test/worker-driver.test.mjs` 里的 AC3/AC4 两条；下面的 probe 是同一批调用的独立跑批，用来给「命令 + 输出」这一形态提供逐字读数。

### 0. 改动面

- 新增唯一出口 `plugin/scripts/worktree-disposal.ts`：`disposeWorktree`（同步）+ `disposeWorktreeAsync`（异步），**两个 invoker、一个 judge**（`judgeDisposal`）——同步/异步只是阻塞姿态不同，分类逻辑不可能漂移。
- 9 个生产调用点全部改走它；`plugin/scripts/*.ts` 里 `"worktree", "remove"` 的字面量从 9 → 1（只剩 helper 内那一个 argv 构造）。
- `computeLandingState` 的 `landedSha` 分支去耦；status 分支**逐字不变**。

### 0b. 新脚本的注册面（本轮一次真实红 → 绿，留作读数）

新加一个 `plugin/scripts/*.ts` 会立刻让 **17 个 capability-catalog 测试变红**（`1 script(s) entered the artifact without a declared question`）：

```
$ bash plugin/scripts/capability-catalog.sh    # 改前（未声明）
summary: 509 scripts | 508 declared | 1 unclassified | 502 ship
FAIL (AC1c): 1 script(s) entered the artifact without a declared question.
$ bash plugin/scripts/capability-catalog.sh    # 改后（已声明）
summary: 509 scripts | 509 declared | 0 unclassified | 502 ship
```

处置：在 `plugin/scripts/capability-catalog-declarations.json` 的 **5 张强制表**（QUESTION / CADENCE / INVALIDATION / LAST_REAFFIRMED / MATCHING）+ CONSUMER 里各加一条，`INVALIDATION` 写明**什么条件下这条退休**。注意该文件的命令替换守卫：值里带 backtick 会被拒（`FAIL (AC5 no-command-substitution)`），所以问答一律写成纯文本。

### AC1 正臂（真实 git、真实 lock）

```
$ node --no-warnings --experimental-strip-types /tmp/wtdisp-ev/probe.mjs
lock exit = 0 | stderr = ""
AC1 disposeWorktree = {"removed":true,"unlock":"unlocked","unlockStderr":null,"removeExit":0,"removeStderr":null,"absentAfterFailure":false,"stillRegistered":null}
AC1 registry still names wt = false
probe exit=0
```

可复现的裸工具行：

```
git -C <tmp>/repo worktree lock --reason "claude session probe (pid 1)" <tmp>/wt      # exit 0
git -C <tmp>/repo worktree remove --force <tmp>/wt                                    # exit 128 ← 前置：单 --force 做不到
disposeWorktree({root, path})  ⇒ removed:true, unlock:"unlocked", removeExit:0
git -C <tmp>/repo worktree list --porcelain | grep -c <tmp>/wt                        # 0
```

对应单测（同一断言，durable）：`plugin/test/worktree-disposal.test.mjs` → `✔ AC1 正臂 — a HARNESS-LOCKED worktree is disposed of (removed:true), and it leaves the registry`

### AC2 负臂（关掉 unlock ⇒ 仍 128，返回 removed:false + 逐字 stderr）

```
AC2 disposeWorktree(unlock:false,force:1) = {"removed":false,"unlock":"skipped","removeExit":128,"removeStderr":"fatal: cannot remove a locked working tree, lock reason: claude session probe (pid 1)\nuse 'remove -f -f' to override or unlock first","stillRegistered":true}
AC2附 disposeWorktree(unlock:false,force:2) = {"removed":true,"removeExit":0}
```

**为什么负臂要同时关掉 `-f -f`（如实说明，⛔ 不掩盖）**：`--force --force` 本身就是 git 对同一把锁的**另一条覆盖路径**（附读那行：`unlock:false` + `force:2` ⇒ exit 0）。所以「只关 unlock」在 `-f -f` 仍在时**不可能**回到 128；负臂因此把 `force` 也降到 1（= 修前的单 `--force`），这样它测的才是 **unlock 这一步**，而不是 flag 个数。附读把这条事实也留成读数，读者不必信我的话。

其它臂（同文件，全绿）：`✔ AC2 附读 — -f -f alone also overrides the lock`、`✔ the common case does not regress — an UNLOCKED worktree reads not-locked …`、`✔ branch step …`、`✔ hard rule 3b — a root that is not a git repository yields removed:null, ⛔ never true`、`✔ an already-absent path is removed:true with absentAfterFailure`、`✔ async twin — same steps, same judge`。

```
$ node --no-warnings --experimental-strip-types --test plugin/test/worktree-disposal.test.mjs
ℹ tests 8   ℹ pass 8   ℹ fail 0
```

### AC3 判定正臂（已落地 + 残留锁定 worktree ⇒ 不再 failed；cleanup 作独立读数；computeOutcome 写 completed）

生产形态（ff 已落地、worktree 被 harness 锁住没删）：

```
lock exit = 0
worktreePresentForTask = true
old single --force exit = 128
AC3 landing.state = verified
AC3 landing.value.cleanup = {"worktreePresent":true,"falsifiesLanding":false,"judgedBy":"ff-result-ancestry"}
AC3 landing.verifiedBy = landedSha is develop tip/ancestor (ff-result-derived, ⛔ not stale main-checkout status); cleanup is a separate reading
AC3 computeOutcome = {"ts":"1970-01-01T00:00:02.000Z","task":"gap-locked","selector_reason":"AC3 判定正臂","exit_code":0,"signal":null,"wall_clock_ms":1000,"final_state":"completed","failure_reason":null,…,"timed_out":false,…}
```

修前这里会是 `failed` + `reason="leftover worktree task/gap-locked still present"` ⇒ `final_state="exited-not-landed"`，正是那 5 条生产记录的形状。

对应单测：`✔ AC3 判定正臂 — landedSha 已落地 + HARNESS 锁定的残留 worktree ⇒ verified（⛔ not failed），cleanup 作独立读数带出，computeOutcome 写 completed`（内含前置断言「单 --force ⇒ 128」，所以该臂测得到「残留」这一态）。

### AC4 判定负臂（防放宽）

```
AC4 status branch (done+leftover): state = failed | reason = "leftover worktree task/gap-locked still present"
```

单测 `✔ AC4 判定负臂（防放宽）— status 分支的判据逐字不变：status=ready + 残留 worktree ⇒ 仍 failed` 两半都断言：
- `computeLandingState(root, id, null)` + `status=ready` + worktree 在 ⇒ `failed`，reason 同时含 `status=ready` 与 `leftover worktree`；
- `status=done` + worktree 在 ⇒ 本分支仍 `failed`（去耦没有波及 status 分支的残留判据）。

### AC5 9 个调用点全部走 helper

改前（`git grep -n '"worktree", "remove"' develop -- 'plugin/scripts/*.ts'`，9 行，逐字）：

```
develop:plugin/scripts/goal-driver.ts:3512:  gitIn(root, ["worktree", "remove", "--force", wtPath]);
develop:plugin/scripts/goal-driver.ts:3608:        const rm = gitIn(root, ["worktree", "remove", "--force", wtPath]);
develop:plugin/scripts/integration-batch-merge.ts:1053:  git("worktree", "remove", "--force", tmpWt);
develop:plugin/scripts/slice-readings.ts:498:        const rm = gitRead(opts.root, ["worktree", "remove", "--force", tmp]);
develop:plugin/scripts/worker-driver.ts:1982:    const rm = spawnSync("git", ["-C", root, "worktree", "remove", "--force", p], { encoding: "utf8" });
develop:plugin/scripts/worker-driver.ts:2204:    const rm = await runAsync(["git", "-C", root, "worktree", "remove", "--force", p], { timeoutMs: 30_000, collectStderr: true });
develop:plugin/scripts/worker-fan-in.ts:6210:    const wr = await mechSh(["git", "-C", root, "worktree", "remove", "--force", worktree], 60_000);
develop:plugin/scripts/worker-fan-in.ts:6966:    await mechSh(["git", "-C", root, "worktree", "remove", "--force", criterionWt], 60_000);
develop:plugin/scripts/worker-fan-in.ts:6982:      await mechSh(["git", "-C", root, "worktree", "remove", "--force", tmpWorktree], 60_000);
```

改后（工作树 `plugin/scripts/*.ts`）：

```
$ grep -rn '"worktree", "remove"' plugin/scripts/*.ts
plugin/scripts/worktree-disposal.ts:245:  return ["worktree", "remove", ...Array.from({ length: force }, () => "--force"), path];
$ grep -c '"worktree", "remove"' plugin/scripts/*.ts   ⇒ 1
```

每处一行说明（改前 → 改后）：

| 调用点 | 为什么必须走 helper |
|---|---|
| `worker-fan-in.ts:6210`（fan-in 主体 cleanup） | **本次事故的正点**：这里删的是 worker 用 harness 隔离建的 worktree，锁一定在。改走 `disposeWorktreeAsync({…, branch})`；`cleanupOk` 改读 `removed===true && branchDeleted===true`，失败原因按 `removeStderr ?? branchStderr ?? reason` 逐字落进 `step:"cleanup"` 的 trace（读数不再被吞）。 |
| `worker-fan-in.ts:6966`（goal 并入的判据 worktree） | 判据 worktree 可能是 harness 命名空间下的同类残留；且该路径常常**根本不存在**，helper 的 `absentAfterFailure` 把「本来就没有」与「git 拒绝」分开。 |
| `worker-fan-in.ts:6982`（goal 并入的 tmpWorktree，`finally`） | 失败路径的临时树同样可能被锁；`finally` 里失败不得掩盖原错误 ⇒ 走同一条 best-effort 出口。 |
| `worker-driver.ts:1982`（`cleanupOrphanWorktree`，同步） | 孤儿 worker 的 worktree 正是 harness 建的那一类（异常死亡时锁还在）。`removed !== true` 保留 fail-closed（`null` 当没删掉 ⇒ 分支保留）。 |
| `worker-driver.ts:2204`（superseded 回收，异步） | 同上，但跑在常驻协调环里 ⇒ 用**异步版**（`spawnSync` git 会冻住所有任务的回合，同 `worktreePresentForTaskAsync` 的理由）。 |
| `integration-batch-merge.ts:1053`（`process.on("exit")` 里的 cleanup） | 挂在 exit 事件上 ⇒ 必须同步，helper 同步版正是同一序列。 |
| `slice-readings.ts:498`（读数的临时树 cleanup） | 自己 `worktree add --detach` 的树「不会被锁」是期望不是读数；走同一出口后 `removed !== true` 才回落到 `fs.rmSync`。 |
| `goal-driver.ts:3512`（判据 worktree 刷新重建） | 紧接着无条件 `worktree add` 重建，结果不进判定，但读数仍是三态的。 |
| `goal-driver.ts:3608`（分支已删后的孤儿判据 worktree） | `state:removed/failed` 由 `removed===true` 决定，`reason` 改取 `removeStderr ?? reason`（`null` 当「没删掉」= fail-closed，⛔ 不与 removed 同形）。 |

### AC6 5b 读数（同一原则在本仓其它适用点）

**命中数（`plugin/`，排除 `node_modules` / `dist`）**：`"worktree", "remove"` 共 83 处：
- `plugin/scripts/*.ts`：**1**（helper 内，唯一 argv 构造点）—— 改前 9。
- `plugin/scripts/release-cut.mjs`：**2**，**不迁**，理由见下。
- `plugin/test/**`：**80 处 / 22 文件**，**不迁**，理由见下。

**前 3 条实际内容（按位置判定，不是关键词搜）**：

```
plugin/scripts/release-cut.mjs:761:    git(rootDir, "worktree", "remove", "--force", worktree);
plugin/scripts/release-cut.mjs:1196:if (git(root, "worktree", "remove", worktree).status !== 0) {
plugin/test/repo-root.test.mjs:75:    git(main, ["worktree", "remove", "--force", wt], { stdio: "ignore" });
```

**为什么 `release-cut.mjs` 那 2 处不迁（逐条理由，⛔ 不是漏）**：
1. `:1196` 是**故意不带 `--force`** 的：它的失败就是判据——「cut 完成了但这个 worktree 删不掉（那里还有脏东西吗？）」⇒ 让用户手删。helper 缺省 `-f -f` 会**静默丢弃**未提交内容，等于把这个判断删掉。
2. `release-cut.mjs` 是由 node 直跑的 `.mjs`，无法 import `.ts` 叶子（`--experimental-strip-types` 是调用方的事，不是这个脚本的前提）。它删的是**自己刚 `worktree add` 出来**的探针树（`:649` / `:1056`），从不被 harness 锁定。
3. `:761` 是 `finally` 里的 best-effort 收尾，后面紧跟 `branch -D` ×2 + `worktree prune` + `rmSync`，残留会被 `prune` 收掉。

**为什么 `plugin/test/**` 那 80 处不迁**：每个用例都在自己的临时仓库里 `worktree add` 出自建树、**从不 lock**（全仓 `git worktree lock` 在测试里的命中只有本次新增的两处：`worktree-disposal.test.mjs:46`、`worker-driver.test.mjs:476`），且这些 `remove` 是 fixture teardown（多数已在 `try/catch` 里）。让 teardown 依赖被测模块本身，等于把「被测对象」塞进「测试脚手架」。

**谁在锁（5b 的另一半，解释了为什么 `worktree unlock` 此前全仓零命中）**：

```
$ grep -rn 'worktree", "lock"' plugin/scripts packages     ⇒ 生产代码 0 命中
$ grep -rn 'worktree", "unlock"' plugin/scripts packages   ⇒ 改前 0；改后 helper 内 1 处 argv（:251）+ 1 处文档（:65）
```

锁来自 **harness（`EnterWorktree`）**，不是本仓——所以本仓从来没有「解开自己上的锁」这一动作，也就从没发现单 `--force` 在这里必败。另有 `plugin/scripts/assert-clean-tree.sh:38/:40` 把 `git worktree lock` 记为「未来单写入者机制」的 RE-ENABLE CONDITION（纯注释，未生效），不适用本条。

### AC7 scoped 门

```
$ bash scripts/test.sh --for-task gap-fan-in-cleanup-locked-worktree-falsifies-landed-round --allow-thin
…（末 20 行）
✔ AC3 — 收尾只删本函数 mkdtemp 出来的父目录：不属于并入的目录（keep-me）与安全判据取假的路径都原样保留 (0.675464ms)
✔ AC2b — `.quay/` 快照跳过【活的】goal-merge worktree 目录（否则把进行中的并入拷进快照/自身） (1.048675ms)
✔ AC1 正臂 — a HARNESS-LOCKED worktree is disposed of (removed:true), and it leaves the registry (45.013155ms)
✔ AC2 负臂 — with the unlock step OFF the same input still exits 128 ⇒ removed:false + git's verbatim refusal (36.791007ms)
✔ AC2 附读 — `-f -f` alone also overrides the lock (why the negative arm had to disable it too) (30.205473ms)
✔ the common case does not regress — an UNLOCKED worktree reads `not-locked` and is still removed (27.73771ms)
✔ branch step — `branch` drops the task branch after a successful removal, and stays quiet when omitted (70.347142ms)
✔ hard rule 3b — a root that is not a git repository yields removed:null, ⛔ never `true` (6.964057ms)
✔ an already-absent path is `removed:true` with absentAfterFailure — no false negative for a no-op (39.26904ms)
✔ async twin — same steps, same judge (the resident loop must not block on spawnSync git) (80.173011ms)
ℹ tests 601
ℹ suites 0
ℹ pass 600
ℹ fail 0
ℹ cancelled 0
ℹ skipped 1
ℹ todo 0
ℹ duration_ms 83283.85899
tmp-root-telemetry: root=/tmp/quay-suite-24867-ugAPNn created=14 reaped=14 leaked=0 evaluated=true
scoped_gate_exit=0
```

（`skipped 1` = `shipped 自包含 — bundle worker-driver.js …`，该臂在无预构建 bundle 的树下 SKIP，与本改动无关。）

### 发布边界（Plan 第 6 条，写进任务体）

- **安装版要等下一次 release**：别的项目（wesep-js 跑的是 `quay 0.39.0` 的 `plugin/scripts/dist/*`）拿到本修复要经过一次 release；它们的 `plugin/scripts/dist` 直到那时仍是旧行为。
- **wesep-js 侧 5 条历史 `exited-not-landed` 记录保持原样、不回写**：那是历史读数，修的是**读取侧**（`computeLandingState`）。任何「回写历史」都会让载体变成可编辑的，比读错更糟。
- **不改 `assertFinalState` 词表、不新增 `final_state` 取值**：cleanup 的读数落在 `LandingEvidence.value.cleanup` 与 fan-in 的 `step:"cleanup"` trace 上，⛔ 不进 `final_state` 词表。

## AC

- [x] **正臂**（真实 git，非 fixture）：临时仓库里 `git worktree lock` 后，`disposeWorktree` 返回 `removed:true`；贴命令与 exit code。→ Evidence §AC1
- [x] **负臂**：同一输入下关掉 unlock（或 `unlock:false`）⇒ `remove` exit 128，返回 `removed:false` + 逐字 stderr。证明 1 号臂测的是 unlock 这一步。→ Evidence §AC2（含「为什么还必须同时关掉 `-f -f`」的附读）
- [x] **判定正臂**：`computeLandingState(root, task, <develop 祖先 sha>)` 在 worktree 仍存在时**不返回 failed**，且结果里带独立的 cleanup 读数；`computeOutcome` 写成 `completed`（贴 JSON 片段）。→ Evidence §AC3
- [x] **判定负臂（防放宽）**：`computeLandingState(root, task, null)` + status=ready + worktree 在 ⇒ 仍 `failed`。→ Evidence §AC4
- [x] **9 个调用点全部走 helper**：贴改后 `grep -rn '"worktree", "remove"' plugin/` 的计数（应为 1，只在 helper 内）与改前计数 9，并给每处一行说明。→ Evidence §AC5（`plugin/scripts/*.ts` 改后 **1**、改前 **9**；另 2 处在 `release-cut.mjs` + 80 处测试，逐条给了不迁的理由）
- [x] **5b 读数**：同一原则（删 worktree 前先 unlock / 用 `-f -f`）在本仓其它适用点的命中数 + 前 3 条实际内容。→ Evidence §AC6
- [x] `node scripts/test.sh --for-task <本任务 id>` 通过，贴末 20 行。→ Evidence §AC7（`tests 601 / pass 600 / fail 0`，exit 0）

## DoD

- [ ] 代码经 fan-in ff 落到 develop（不是只推分支）（待外部）。
- [x] 上面 7 条 AC 的读数都在任务体里（文件路径 + 命令 + 输出），不是「已实现」。
- [x] 任务体明确写着：**安装版（0.39.0 等）要等下一次 release 才带上本修复**；wesep-js 侧 5 条历史 `exited-not-landed` 记录保持原样、不回写。→ 见 Evidence「发布边界」
- [x] 不改 `assertFinalState` 词表；不新增 `final_state` 取值。→ 同「发布边界」；cleanup 读数落在 `LandingEvidence.value.cleanup` + fan-in `step:"cleanup"` trace
- [x] 新建的测试文件若不在 Touches 内，经 `task_write` 补进 Touches（⛔ 不靠手改任务文件）。→ 已补 `plugin/test/worktree-disposal.test.mjs`；新脚本的注册面（`plugin/scripts/capability-catalog-declarations.json`）同样补进 Touches，见 Evidence §0b

## ADR-007 暗轴

- L_D import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0, gateLayerViolations=0, files=883, edges=2943, evaluated=true

## Touches

- plugin/scripts/worktree-disposal.ts
- plugin/scripts/worker-fan-in.ts
- plugin/scripts/worker-driver.ts
- plugin/scripts/integration-batch-merge.ts
- plugin/scripts/slice-readings.ts
- plugin/scripts/goal-driver.ts
- plugin/scripts/capability-catalog-declarations.json
- plugin/test/worktree-disposal.test.mjs
- plugin/test/worker-driver.test.mjs
- plugin/test/fan-in-driver-mechanical-orchestration.test.mjs
- tasks/gap-fan-in-cleanup-locked-worktree-falsifies-landed-round.md
