---
id: gap-claim-task-check-touches-assert-unknown
title: "`AC2: --check-touches` 断言红，但失败信息不含被比较的读数"
status: needs-human
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Finding

`plugin/test/claim-task.test.mjs` 的臂 `AC2: --check-touches refuses a candidate whose ## Touches overlap an in-flight peer; disjoint passes` 在 8 次 CI 样本中出现 2 次失败，信息逐字：

```
AssertionError: Expected values to be strictly equal
actual: 1, expected: 0
```

观测读数：

- 该文件内**没有**任何 `setTimeout` / 固定 sleep 构造（命中 0）⇒ 这不是靠调 sleep 就能解释的形态，但也**不等于**它是真缺陷。
- 断言是裸 `assert.equal(<量>, 0)` 形式，失败消息**不携带被比较对象的 identity**：从这段输出无法判断「哪一路 check 判成了 1」、也无法判断被比较的是什么（硬规则 3b 的形态——读不出与判定为假在输出上同形）。

**成因待判定**：可能是该臂真实的偶发缺陷（例如 in-flight peer 集合的读写之间存在真实竞态、或临时目录/锁残留），也可能是与时间无关但与运行环境相关的窗口。本任务不预先认定其中一种，先取读数再判定。

粒度判定：separate —— 与其他各条红各自独立的测试文件与独立验收。

## Evidence

### 判定（结论先行）：**真缺陷**

触发条件确实是**宿主层**的窗口（下面 CI 逐字有 node 启动即 abort）——但窗口**撞上一个真缺陷**才变成红：
`claim-task.ts` 的 `publishMarker` 把**每一个**非零 push 状态都折叠成 `"rejected"`，`admitMain` 随即打印并返回 exit 1
`already-claimed: … (another machine claimed the marker first)` —— 而世界里的「另一个机器」并不存在。
⇒ 宿主无法建线程 ⇒ 被报成「另一台机器赢了竞争」。这是硬规则 3b（读不出与判定为假同形），且不只是测试问题：
**生产上，一台建不了线程的机器会认为任务已被别人认领，从而跳过它。**

### 判别所用的 CI 读数（不是本机猜测）

命令：`gh run view <id> --repo yaleh/quay --log-failed | grep claim-task`

- develop 最近 **20** 条 `conclusion=failure` 的 CI run 中，**6 条**带
  `__PERFILE__ … /plugin/test/claim-task.test.mjs passed=false`：
  `52433854286` / `52449847314` / `52448811501` / `52473543215` / `52497261874` / `52502849621`。
- **同一臂**的失败点却落在四个不同断言上，臂耗时只有 61–384 ms：

  | run | 断言位置 | 读数 |
  |---|---|---|
  | `52497261874` | `claim-task.test.mjs:173:12` | `1 !== 0`（**与本任务 Finding 逐字一致**） |
  | `52433854286` | `:173:12` | `2 !== 0` |
  | `52448811501` | `:122:10`（`seedAndCloneB` 里的 `git clone`） | `128 !== 0` |
  | `52449847314` | `:178:12`（`assert.match(c.stdout, /touches-overlap/)`） | `actual: ''`、`expected: /touches-overlap/` |
  | `52473543215` | `:178:12` | 同上 |
  | `52502849621` | `:183:12` | `2 !== 0`，stderr 逐字含下面的 abort |

- `52502849621` 的失败段逐字（宿主层直接量）：

```
✖ AC2: --check-touches refuses a candidate whose ## Touches overlap an in-flight peer; disjoint passes (384.345187ms)
  AssertionError [ERR_ASSERTION]: disjoint claim failed: 
    #  node[684267]: std::unique_ptr<long unsigned int> node::WorkerThreadsTaskRunner::DelayedTaskScheduler::Start() at ../src/node_platform.cc:109
    #  Assertion failed: (0) == (uv_thread_create(t.get(), start_thread, this))
  /_work/quay/quay/plugin/scripts/claim-task.sh: line 94: 684267 Aborted                 (core dumped) node --no-warnings --experimental-strip-types "$SCRIPT_DIR/claim-task.ts" "$@"
  claim-task: claim-state operation failed (exit 134) — refusing (could not evaluate)
  2 !== 0
      at TestContext.<anonymous> (file:///_work/quay/quay/plugin/test/claim-task.test.mjs:183:12)
```

⇒ 一次 `git clone` 返 `128`、一次 node 起线程就 abort（`claim-task.sh` 把 134 归成 exit 2）、两次 exit 1。
**exit 1 在全新世界里只有一个可产出者**：`publishMarker` 的「rejected」分支（ledger 侧不可能说 alpha 在飞）。
⇒ 本任务的判定不是靠本机等偶发，而是靠上面这些产物 + 下面的注入复现。

### AC1 改前 / 改后（同一次注入，原文）

注入 seam = `PATH` 前置一个只拦两个动作的 git shim（放 `/tmp/ac2-repro/bin/git`，不进仓库）：
task marker 的 **push**（`*:refs/heads/task/*`）与**单 marker ref 的 ls-remote**（`ls-remote refs/heads/task/<id>`，
即 reconcile 的读）都返 `fatal: unable to create thread: Resource temporarily unavailable` exit 1 / 128；
`git init|clone|add|commit|push origin <非 marker ref>` 与 inventory 的 `refs/heads/task/*` glob 调用**一律透传**，
所以夹具保持真实（shim 全文见本节末）。

复跑命令（只跑该臂）：
`PATH=/tmp/ac2-repro/bin:$PATH node --test --test-name-pattern "AC2: --check-touches refuses" plugin/test/claim-task.test.mjs`

**改前（交付码）逐字**：

```
✖ AC2: --check-touches refuses a candidate whose ## Touches overlap an in-flight peer; disjoint passes (225.358995ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  
  1 !== 0
  
      at TestContext.<anonymous> (file:///data/home/yale/work/quay-worktrees/gap-claim-task-check-touches-assert-unknown/plugin/test/claim-task.test.mjs:173:12)
    generatedMessage: true,
```

**改后（同一注入）逐字**：

```
✖ AC2: --check-touches refuses a candidate whose ## Touches overlap an in-flight peer; disjoint passes (228.846063ms)
  AssertionError [ERR_ASSERTION]: claim alpha (machine A, no --check-touches): exit=2
    stdout: ""
    stderr: "remote-failure: marker publication for task/alpha could not be evaluated: the marker push was ambiguous and refs/heads/task/alpha could not be re-read (fatal: unable to create thread: Resource temporarily unavailable)\n"
  
  2 !== 0
  
      at assertExit0 (file:///data/home/yale/work/quay-worktrees/gap-claim-task-check-touches-assert-unknown/plugin/test/claim-task.test.mjs:93:10)
      at TestContext.<anonymous> (file:///data/home/yale/work/quay-worktrees/gap-claim-task-check-touches-assert-unknown/plugin/test/claim-task.test.mjs:189:5)
    generatedMessage: false,
```

⇒ 改后消息里有 **check 名**（`claim alpha`）、**它的输入**（machine A、无 `--check-touches`）、**退出码**、
以及**两侧对象原文**（stdout / stderr，stderr 里就是具体成因）。改前那一行只有两个整数。
注入的那一次红运行的完整失败行 = 上面「改前」整块（它与 CI 样本 `52497261874` 的 `1 !== 0` @ `:173:12` 逐字相同）。

### AC2 复跑读数

改后 `node --test plugin/test/claim-task.test.mjs` 连跑 **6** 次：

| run | 该臂 | pass | fail |
|---|---|---|---|
| 1 | green | 11 | 0 |
| 2 | green | 11 | 0 |
| 3 | green | 11 | 0 |
| 4 | green | 11 | 0 |
| 5 | green | 11 | 0 |
| 6 | green | 11 | 0 |

改**前**同一命令在**本机**连跑 10 次也全绿（`pass 11 / fail 0` ×10）—— 本机是 128 核用户态宿主，
**不复现** CI 的进程/线程耗尽。所以定位靠 ①CI 日志（上表）②注入复现（下表），不靠本机等偶发。
判定：**真缺陷**（根因 = `publishMarker` 把 ambiguous 折叠成拒绝；修法 = 读回 canonical ref）。

### AC3 处置 = 修根因（未动预算 / 超时 / 断言语义 / 检出力）

同一 shim、同一 world 构造、同一条命令，交付码 vs 修复码：

| 臂 | 改前（交付码） | 改后（修复码） |
|---|---|---|
| 无注入（正控制） | exit 0 `claimed: task/alpha → … (generation 1)` | exit 0 同上（**不变**） |
| push 从未发出，远端无 marker | exit 1 `already-claimed: … (another machine claimed the marker first)` | exit 0 `claimed: … (generation 1; reconciled: the marker was absent, the republish landed)` |
| push 落地、响应丢失 | exit 1 `already-claimed: …`（否认**自己**的认领） | exit 0 `claimed: … (reconciled: the marker push landed, its response was lost)` |
| push 失败且 ref 读不回 | exit 1 `already-claimed: …`（没人观测到任何东西） | exit 2 `remote-failure: marker publication for task/alpha could not be evaluated: …` |
| 真竞争（alpha 已被认领） | exit 1 `already-claimed: task/alpha is already in-flight on the shared repo (claim branch exists)` | 同左（**未降检**） |

改的代码 = `plugin/scripts/claim-task.ts`：`publishMarker` 返回四态 `{outcome, oid}`；新增
`readRemoteMarkerOid` / `reconcileMarkerPublication`（ref=我的 oid ⇒ applied；缺席 ⇒ 有界重发一次再读；
别的 oid ⇒ contended；读不回 ⇒ not-evaluated，exit 2，永不当作拒绝）；`admitMain` 与 `reclaimMain` 消费之。
JSON 报告的 `marker` 保留既有词表（`pushed`/`skipped`/`rejected`），另加 `markerOutcome` + `markerDetail`，
让「未评估」不再与「另一台机器赢了」共用一个取值。⛔ 没有改 `--max-attempts`、没有 sleep、没有改断言判据、没有删检。

### 回归与同簇（硬规则 5b）

- 同协议其它载体（未改，只跑）：`claim-protocol-concurrency` 9/9、`claim-overlap-race` 5/5、
  `claim-protocol-owner-fencing` 9/9、`claim-settlement-recovery` 7/7、`claim-lease-liveness` 6/6、
  `claim-protocol-shadow` 2/2 —— 全绿。
- 同文件同形状（裸 `assert.equal(<exit>, 0)`）**改前 17 处** ⇒ 全部改为 `assertExit0(...)`
  （label + exit + stdout + stderr）；改后 `grep -c 'assert\.equal(.*\.status, 0'` = **1**，即 helper 自身。
  预期非零的 3 处（exit 1 / exit 2）保留原有标签，未改语义。

### 注入 shim 全文（可复现；不进仓库）

```bash
#!/bin/bash
# 只拦「task marker 的 push」与「单个 marker ref 的 ls-remote」，其余全部透传。
REAL_GIT="${REAL_GIT:-/usr/bin/git}"
is_push=0; is_marker_push=0; is_lsremote=0; reads_one_marker=0
for a in "$@"; do
  [ "$a" = "push" ] && is_push=1
  [ "$a" = "ls-remote" ] && is_lsremote=1
  case "$a" in *:refs/heads/task/*) is_marker_push=1 ;; esac
  case "$a" in refs/heads/task/*) case "$a" in *'*'*) ;; *) reads_one_marker=1 ;; esac ;; esac
done
if [ "$is_push" = 1 ] && [ "$is_marker_push" = 1 ]; then
  echo "fatal: unable to create thread: Resource temporarily unavailable" >&2; exit 1
fi
if [ "$is_lsremote" = 1 ] && [ "$reads_one_marker" = 1 ]; then
  echo "fatal: unable to create thread: Resource temporarily unavailable" >&2; exit 128
fi
exec "$REAL_GIT" "$@"
```

### ADR-007 暗轴

- L_G archguard: cycles=0 maxScc=1 scope=plugin/scripts@d31c68678（`archguard_analyze` on `plugin/scripts`
  → `archguard_detect_cycles --outputScope package --scope 931e9cc6`，返回 `evaluated:true`、`staleness: fresh`、
  `cycles: []`）

## AC

- [x] AC1 **取假读数**：把该臂的裸比较改为携带两侧完整对象（实际值、期望值，以及产出该值的 check 名与其输入）的断言消息；随后用一次最小注入把该 check 强制返回 1，失败消息必须能读出被比较对象的 identity。改前读数：消息里除 `actual/expected` 外无对象内容 ⇒ 改后必须出现（例如 `check=<name>`、`in-flight peers=[…]` 这类可读字段）。改前/改后两条消息原文都贴出。
- [x] AC2 **复跑定位**：`node --test plugin/test/claim-task.test.mjs` 至少连跑 5 次，逐次贴读数（该臂 green/red、总 `# fail`），据此写出判定：真缺陷（给出根因与修法）或窗口（给出窗口的判别证据）。
- [x] AC3 **判定与处置一致**：判定为窗口时**只**调整预算/超时并贴改前改后读数（⛔ 不改断言语义、⛔ 不降检、⛔ 不加 sleep 掩盖）；判定为真缺陷时修根因并贴同一条命令修前/修后的读数。

## DoD

- [x] AC1 的改前/改后消息原文贴入任务体（并贴出注入的那一次红运行的完整失败行）
- [x] AC2 的 5 次读数与判定结论（含判别所用命令与读数）贴入任务体
- [x] `node --test plugin/test/claim-task.test.mjs` 全绿（`# fail 0`）
- [x] 本任务的 diff 与 AC2 的判定一致（改的是预算，还是根因，二者可核）

## Touches

- `tasks/gap-claim-task-check-touches-assert-unknown.md`
- `plugin/test/claim-task.test.mjs`
- `plugin/scripts/claim-task.sh`
- `plugin/scripts/claim-task.ts`

## Blocker

**2026-12-29T12:06:11.228Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=merge-develop: fatal: update_ref failed for ref 'ORIG_HEAD': cannot lock ref 'ORIG_HEAD': Unable to create '/data/home/yale/work/quay/.git/worktrees/gap-claim-task-check-touches-assert-unknown/ORIG_HEAD.lock': Disk quota exceeded
- run_id：wk-prod-anchor

## Needs-Human

**执行 2026-12-29T12:06:18.975Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：step=merge-develop: fatal: update_ref failed for ref 'ORIG_HEAD': cannot lock ref 'ORIG_HEAD': Unable to create '/data/home/yale/work/quay/.git/worktrees/gap-claim-task-check-touches-assert-unknown/ORIG_HEAD.lock': Disk quota exceeded
- run_id：wk-prod-anchor
- fan-in 日志：/data/home/yale/work/quay/.quay/fan-in-gap-claim-task-check-touches-assert-unknown-wk-prod-anchor.log
