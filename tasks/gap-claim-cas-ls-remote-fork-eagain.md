---
id: gap-claim-cas-ls-remote-fork-eagain
title: "claim CAS 臂在宿主 fork 争用下红：`ls-remote of the test remote must succeed:
  cannot fork()`"
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Finding

`plugin/test/claim-protocol-concurrency.test.mjs` 的臂 `AC2 ambiguous CAS: an applied-but-unacknowledged write is reconciled from the canonical ref — one admission, one push, one marker` 在该轮 CI 红样本中失败（约 49% 的失败样本里出现该臂），失败信息逐字：

```
AssertionError [ERR_ASSERTION]: ls-remote of the test remote must succeed: error: cannot fork() for git-upload-pack '…/shared.git': Resource temporarily unavailable
```

失败点在该测试**自己的 fixture git 调用路径**上（`ls-remote` 的 helper），不在被测的 claim 判定逻辑里。

同一时期容器侧实测读数：

- `pids.current` 峰值 ≈ 205 / `pids.max` 4096；`pids.events: max 0`（该窗口内从未因上限拒绝 fork）
- 容器 `Max processes = unlimited`；宿主 `ulimit -u = 1011265`
- `memory.current` 1–4 GiB / 64 GiB；`cpu.pressure` `avg300` ≤ 0.22%

⇒ 以上读数只**排除**「容器 pids 上限」这一条解释。**成因待判定**（硬规则 4 推论四）：「宿主与其它租户共用、瞬时 fork 争用导致 EAGAIN」目前只是假说，本任务不把它当结论；判别它需要 AC2/AC3 的负控制与 20 次复跑的零计数共同支撑。

粒度判定：separate —— 与其他各条红各自独立的测试文件与独立验收。

## AC

- [x] AC1 **取假读数**：在该 fixture 的 git 调用路径上对 EAGAIN（stderr 含 `cannot fork` 或 `Resource temporarily unavailable`）做**有界**重试（明确的次数上限；耗尽后仍原样 fail）之后，`node --test plugin/test/claim-protocol-concurrency.test.mjs` 连跑 20 次，`ls-remote ... must succeed` 这条断言触发 **0** 次。改前读数：本任务立案的这次命中即为改前的非零读数 ⇒ 改后必须变成 0/20。→ 读数 Evidence ①：20/20 `exit=0 pass=9 fail=0`，`must-succeed=0`；改前读数见 Finding 引文。
- [x] AC2 **负控制（不能把真错误重试成通过）**：把同一重试路径指向一个**不存在的 remote**，重试耗尽后该臂仍然报红并给出 `ls-remote ... must succeed`；贴出该次运行的 exit 与 stderr 原文。→ 读数 Evidence ②（`exit=1` + `ls-remote of the test remote must succeed: fatal: '/nonexistent/definitely-not-a-remote.git' does not appear to be a git repository`）；另有常驻不变式臂（不走 seam）每次运行都断言「确定性错误 `attempts=1`、必须 surface」。
- [x] AC3 **谓词范围控制**：把重试谓词刻意放宽为「重试一切错误」⇒ AC2 的负控制必须转为**通过**（证明负控制能区分两种谓词）；还原后负控制重新 fail。三段读数贴进 DoD。→ 读数 Evidence ③：`exit=1`（红）→ `exit=0`（绿，`✔` 且耗时 173ms = 4 次尝试）→ `exit=1`（红），同一命令、只翻 `QUAY_CC_RETRY_PREDICATE`。
- [x] AC4 重试次数上限、被重试的错误判别（哪些 stderr 才算 EAGAIN）在代码里可读，且 20 次运行里没有一次把非 EAGAIN 的错误吞掉（以 AC3 的三段读数为证）。→ Evidence ④：`FORK_RETRY_MAX_ATTEMPTS = 4`（`plugin/test/claim-protocol-concurrency.test.mjs:143`）、`isForkExhaustion`（`:152`，判别式逐条可读）、`FORK_ONLY_POLICY.onExhausted`（`:161`，耗尽返回**最后一次真实失败**）；20 次运行 `fail=0` 每一次都经过不变式臂的 `attempts=1` 断言，且 AC3 三段读数证明非 EAGAIN 不被重试。

## DoD

- [x] AC1 的 20 次 `node --test` 摘要逐次贴入任务体（每次的 `# pass` / `# fail`，以及是否出现 `must succeed`）→ Evidence ① 逐次 20 行。
- [x] AC2 与 AC3 的负控制读数（含「放宽谓词」的三段读数：改前 fail → 放宽后 pass → 还原后 fail）逐字贴入任务体 → Evidence ②③。
- [x] `node --test plugin/test/claim-protocol-concurrency.test.mjs` 全绿（`# fail 0`），且 20 次复跑中该断言零命中 → Evidence ①：20 次每次 `pass=9 fail=0 skipped=1 exit=0`。

## Evidence

所有读数取自任务 worktree `/data/home/yale/work/quay-worktrees/gap-claim-cas-ls-remote-fork-eagain`，被测字节 = 提交 `11f893a80`，`git hash-object plugin/test/claim-protocol-concurrency.test.mjs` = `git rev-parse HEAD:plugin/test/claim-protocol-concurrency.test.mjs` = `5d8f68d554110ff919b875f1687362541fdf1bb1`（读数不是对着未提交的工作树取的）。

### ① AC1：20 次连跑（每次 `node --test plugin/test/claim-protocol-concurrency.test.mjs`，未设任何 seam）

`exit` / `pass` / `fail` / `skipped` / `ls-remote of the test remote must succeed` 命中数：

```
01 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
02 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
03 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
04 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
05 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
06 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
07 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
08 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
09 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
10 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
11 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
12 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
13 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
14 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
15 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
16 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
17 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
18 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
19 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
20 exit=0 pass=9 fail=0 skipped=1 must-succeed=0
```

每次的 REPORT 行（同一文件、同一读数来源）：

```
REPORT fork-retry: policy=fork-only attempts-max=4 retried=0 attempts-run=115
```

**这条日志的诚实读法**：本机（宿主 pids 宽裕）20 次里 `retried=0` ⇒ 重试**一次都没触发**，所以 0/20 本身**不能**证明重试有效，只能证明「该断言不再红」。证明重试不是死代码的是正控制（Evidence ⑤）：把 CI 的逐字 stderr 喂进**出厂判别式**，第 3 次尝试成功、耗尽则原样返回 128。

### ② AC2：负控制（改前 / 出厂谓词）

命令（seam 只让 carrier 臂跑，正常运行该臂 skip）：

```
QUAY_CC_NEGCTL_REMOTE=/nonexistent/definitely-not-a-remote.git \
  node --test --test-name-pattern 'negative control \(carrier\)' plugin/test/claim-protocol-concurrency.test.mjs
```

```
exit=1
✖ AC2 negative control (carrier): the fixture's ls-remote assertion on a genuine error (8.071452ms)
  AssertionError [ERR_ASSERTION]: ls-remote of the test remote must succeed: fatal: '/nonexistent/definitely-not-a-remote.git' does not appear to be a git repository
  fatal: Could not read from remote repository.
ℹ pass 0 / ℹ fail 1
```

⇒ 不存在的 remote 是**确定性**错误：第 1 次尝试就 surface（`attempts=1`），重试预算没被消耗，臂照原样报红并给出 fixture 自己的那句断言。

### ③ AC3：谓词范围控制（三段，同一命令只翻一个环境变量）

| 段 | 谓词 | exit | 臂 |
|---|---|---|---|
| 改前 | 出厂 `fork-only` | **1** | `✖ … ls-remote of the test remote must succeed: fatal: … does not appear to be a git repository` |
| 放宽 | `QUAY_CC_RETRY_PREDICATE=all` | **0** | `✔ AC2 negative control (carrier): … (173.260529ms)` —— 173ms = 4 次尝试（25+50+75ms 退避）后放行 |
| 还原 | 出厂 `fork-only` | **1** | `✖ … ls-remote of the test remote must succeed: fatal: … does not appear to be a git repository` |

⇒ 负控制**能区分两种谓词**。而且「放宽」这一段的 173ms 同时证明放宽确实让重试真的跑了 4 次，不是把断言删掉。

**同一变异体的另一半读数（说明变异体不是只在 carrier 里存在）**：放宽谓词下，**常驻**不变式臂（不设 seam、每次运行都跑）转红：

```
QUAY_CC_RETRY_PREDICATE=all node --test --test-name-pattern 'deterministic git error' plugin/test/claim-protocol-concurrency.test.mjs
exit=1
✖ AC2 negative control: a deterministic git error is never retried into a pass (172.853198ms)
  AssertionError [ERR_ASSERTION]: a missing remote must SURFACE as a failure (got status 0, stdout "")
```

⇒ 变异体被常驻守卫当场抓住，而 AC3 所指的 carrier 臂按 AC 的字面要求转绿——两个读数是同一变异的两个面，一并贴出。

### ④ AC4：上限与判别式在代码里可读

- `plugin/test/claim-protocol-concurrency.test.mjs:143` `FORK_RETRY_MAX_ATTEMPTS = 4`（= 1 次 + 3 次重试；退避 `:145` 为 25/50/75ms，整段 ≤150ms）
- `:152` `isForkExhaustion(r)`：`status===0` 永不重试；`spawnSync` 自身 `error.code ∈ {EAGAIN,ENOMEM,EMFILE,ENFILE}`（启动器没起来）；或 stderr 命中 `cannot fork()`；或 `Resource temporarily unavailable` **且**点名了 git 的 transport 子进程（`git-upload-pack|git-receive-pack|upload-pack|receive-pack`，`:149`）
- `:161` `FORK_ONLY_POLICY.onExhausted = (last) => last` ⇒ 预算耗尽返回**最后一次真实失败**，绝不造一个空 remote（硬规则 3b / 4 推论三）
- `:172` `RETRY_EVERYTHING_POLICY` 是 **AC3 的变异体**，只能由 `QUAY_CC_RETRY_PREDICATE=all` 到达，默认路径不可达；未知取值回落出厂谓词（打错字不会放宽判别式）
- `:200` `gitSyncRetrying` 是**唯一**的 fixture git 调用路径（`gitAt`/`lsRemoteRefs`/`ledgerEntries`/decoy 臂全部经它；文件内不再有裸 `spawnSync("git", …)`）
- `:492` `lsRemoteRefs` 把「那句会红的断言」抽出来 ⇒ AC2 的 carrier 能对不存在的路径**原样复现**同一句文本

「20 次里没有一次把非 EAGAIN 错误吞掉」的证据：每次运行 `fail=0`，而不变式臂（`:933`）在**每一次**运行里都断言「不存在的 remote ⇒ `attempts=1` 且必须 surface」；AC3 三段读数则是同一性质的显式读数。

### ⑤ 正控制：重试不是死代码（硬规则 4 推论三）

`plugin/test/claim-protocol-concurrency.test.mjs:892` 把 CI 的**逐字 stderr** 通过 `opts.attempt` 注入出厂判别式：

```
error: cannot fork() for git-upload-pack '/…/shared.git': Resource temporarily unavailable
fatal: Could not read from remote repository.
```

- 该签名连续 2 次 + 第 3 次成功 ⇒ `calls=3`、`status=0`、`attempts=3`（重试确实发生且会收敛）
- 该签名始终出现 ⇒ 恰好 `FORK_RETRY_MAX_ATTEMPTS=4` 次尝试后返回 `status=128`、stderr 原样含 `cannot fork()`（**耗尽 ≠ 成功**）
- `error.code:"EAGAIN"`（启动器没起来）被判为同类；`does not appear to be a git repository`、shim 的 exit 97、`status=0` 均**不**被判为可重试

### ⑥ ADR-007 暗轴

- 该轴仍暗,理由:本 delta 只改 `plugin/test/claim-protocol-concurrency.test.mjs` 一个测试文件（新增本地 helper，零新模块、零新 import、零生产文件），archguard 的 `plugin` 作用域索引止于 2026-12-05 且不覆盖 `.mjs` 测试文件 ⇒ 该 delta 没有可读的 L_D/L_G 数值。

## Touches

- `tasks/gap-claim-cas-ls-remote-fork-eagain.md`
- `plugin/test/claim-protocol-concurrency.test.mjs`
