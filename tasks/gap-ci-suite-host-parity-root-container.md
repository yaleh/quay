---
id: gap-ci-suite-host-parity-root-container
title: develop CI 自 2026-11-06 起零 decisive 绿：套件在 CI 宿主（root 容器 + 64GiB/cpuset
  32）上红，AC-265 回归
status: ready
labels:
  - gap
  - defect
  - delivery-critical
  - priority:p1
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-265
---
## Finding

**AC-265（GOAL-020 退出条件①，standing / long-term）本轮重新求值 exit 1；载体自身独立复算得同一结论，所以这不是单点误读。**

- `goal_get AC-265` 的 evidence：`2026-12-14T02:39:18.496Z`，`verdict:"fail"`，逐字 `CAUSE=still-red — 452 decisive develop CI runs after 2026-12-07T04:59:50Z, none with conclusion=success`。
- 我按判据同一口径独立复算 `.quay/ci-runs.jsonl`（4256 行；develop CI 行 4050）：窗口后的 **decisive（success|failure；cancelled 按设计不计）= 452 条，success = 0**；其中 **421 条**带整数 `testFiles`，范围 **985–1031**，31 条缺该整数。
- 窗口起点 = `8ab3034ce`，`git log -1 --format=%ct -- plugin/scripts/ci-runs-collect.ts` = 1796619590（`2026-12-07T04:59:50Z`）。
- **develop 最后一次 CI 绿是 `42191994822`（2026-11-06T09:02:20Z，testFiles=965）**。12 月仅有的两条 develop `success` 属于 `Driver restart integration`（`47643469098`）与 `Publish plugin dist`（`48804508926`），**不是 CI**。
- ⇒ 采集器 12-07 的提交把判据窗口锚点前移，只是把窗口变窄，**不是失败原因**：即便窗口放宽到 11-06 之后，develop CI 仍零绿。要修的是 CI 红，不是判据锚点。

### 不是「本机也红」的真缺陷，而是 CI 宿主与套件假定的宿主不一致

最近一次 decisive run **`49153307216`（2026-12-13T19:27:26Z）** 的 `Run tests` 步有 **10 个真实** `__PERFILE__ … passed=false` 文件。我把其中 6 个在**当前 develop 树（`7ec0d980f`）、本机用户 yale** 上直接 `node --test` 实跑：

| 文件 | 本机读数 | CI 读数（`gh run view --log-failed`） |
|---|---|---|
| `packages/quay/test/goal-request.test.mjs` | tests 19 / pass 19 / fail 0 | AC4：`chmod(root,0o555)` 后仍能写 ⇒ `r.ok=true`（期望 `false`） |
| `plugin/test/workspace-driver-reconciliation.test.mjs` | tests 5 / pass 5 / fail 0 | AC3(c)：`chmod(pid,0o000)` 后仍能读 ⇒ `anchor.state='not-evaluated'`（期望 `'unreadable'`） |
| `plugin/test/claim-task.test.mjs` | tests 11 / pass 11 / fail 0 | AC4：两台“机器”认领不相交任务 ⇒ `A claim failed: already-claimed: task/task_a push rejected` |
| `plugin/test/effective-capacity-probe.test.mjs` | tests 27 / pass 27 / fail 0 / skipped 0 | AC4④：quota scope 内 `availableParallelism` = **32**，期望 3 |
| `plugin/test/full-suite-runner-cgroup.test.mjs` | tests 73 / pass 73 / fail 0 / skipped 0 | REAL 负控制：`effective=68719476736`（**64 GiB**），`totalmem=265182744576`（≈247 GiB） |
| `plugin/test/build-memory-scope-contract.test.mjs` | tests 8 / pass 8 / fail 0 | AC3：`typeof memoryMaxBytes` = `'object'`，期望 `'number'` |

同一 run 的另外 3 个文件在判定之后已有修复提交（执行时**必须重新取证，不要照抄此表**）：`select-tests-for-touches`（scan-scope 未声明 `ac979` ⇒ `0e9d2b2bc` 已声明）、`agy-stage1-adapter`（`b7c98b9f3` / `4971ef83a` 改成 home-independent）、`goal918-carrier-criteria-three-state`（`4fe4d5622` 已 hermetic）。`checker-mutation-check` 的 3 个 checker 恢复后仍红，须与下面的 root/cgroup 条件一起归因。

### CI 宿主的直接量（为什么只在 CI 红）

- `.github/runner/gh-runner-quay.service` 的 ExecStart 给容器 `--cpus=32 --cpuset-cpus=0-31 --memory=64g --memory-swap=64g --pids-limit=4096` ⇒ **容器围住的外部 capacity 是 64 GiB / 32 核 cpuset**，不是宿主 `os.totalmem()` 的 247 GiB / nproc 128。
- CI 日志自己的行：`Copying '/root/.gitconfig'`、`Temporarily overriding HOME='…'`、`/root/.local/share/quay/quay.js`；`docs/operations/host-budget.md:101` 记录的套件 scope 是 `0::/user.slice/user-0.slice/user@0.service/…/quay-ci-suite-<run>-<attempt>.scope` ⇒ **test 进程在 root 的 user manager 下**。
- 本机对照：用户 yale、cgroup `quay-anchor-quay-*.scope`、128 核、无内存上限 ⇒ 上面的 `chmod 0o555/0o000` 真能拒绝 yale，`totalmem` 等于宿主总量；这两条在 CI 都不成立。
- 仓库已有 root-aware 先例，复用它而不是另造：`plugin/test/long-term-guarantee-goal-store-coverage-check.test.mjs:136-151`、`plugin/test/quay-init-install-fixture-wipe.test.mjs:103-104`、`plugin/test/tmp-workspace-writable-root.test.mjs:54`、`plugin/test/release-branch-janitor.test.mjs:325`。

### 为什么上一次修法没有保住（这是 AC-265 的第二次失败）

`gap-develop-ci-first-decisive-green`（done，`goal_ac: AC-265`）只交付了采集器 + 历史回填，并把 2026-09-15 那 11 条「裸检出环境差」在**非 root 的本地 clone** 上验证。它的 AC5/DoD「develop 首次 decisive 绿」逐字留着 `（待外部）` 且**未勾**，任务却仍带 `status: done` ⇒ 那次 done 从未意味着本保证成立。当前红集是**另一个机制**（root / 容器 cgroup），既不在它的 11 条表里，也不是它验证过的宿主形态。

### 附带观测（不同机制，不在本任务范围）

452 条窗口后 failure 中 **450 条**被归因为 `defect:tests-ran-and-failed`；但 11-06 的第一条红 `42193682465` 的日志显示资源闸 `WAIT`（`loadavg=317.57 ≥ nproc×2≈256`，同屏 `budget_in_use=0 budget_available=128`）之后**一个测试都没跑就 exit 1**，另有 31 条 failure 没有整数 `testFiles`。归因词表本身（AC-269）只要求三分类，故这条只作为本任务 AC4 的约束「WAIT 不得记成 suite red」，不扩成归因器重写。

## Requested action

1. **先重新取证当前失败集**：在修复树触发/观察一次真实 develop run，`gh run view <id> --log-failed`，列出每个真实 `__PERFILE__ … passed=false` 文件与 ✕ 断言。⛔ 不照抄上表（3 条已被后续提交修掉）。
2. **逐条让套件可移植到 CI 宿主**（⛔ 不删测试文件、不改 `scripts/test.sh` 的 glob、不把断言删空）：
   - **root 臂**（goal-request / workspace-driver-reconciliation / claim-task / 可能的 checker-mutation）：改成 root-aware 两臂夹具（复用上面的先例），或把「不可写 / 不可读」换成 root 下也成立的构造。若该臂在 root 下确实无法评估，写成**具名 not-evaluated 的 skip**，守卫以「precondition 缺席」为条件；必须给出两臂读数：precondition 缺席 ⇒ skip/not-evaluated；precondition 在场 ⇒ 原断言仍能对一个人为回归取假。
   - **容器 cgroup 臂**（effective-capacity-probe / full-suite-runner-cgroup / build-memory-scope-contract）：期望上限从**实际围住进程的 cgroup** 派生（容器 `memory.max` / `cpu.max` / `cpuset.cpus.effective`），⛔ 不用 `os.totalmem()` / `nproc` 冒充宿主总量。`full-suite-runner-cgroup` 必须把容器 64 GiB 当作 external capacity；`effective-capacity-probe` 不得在 cpuset 已把 affinity 限到 32 时断言 affinity == quota。kernel 真的没提供该 seam ⇒ 报 `not-evaluated`，⛔ 不 fail。
   - **claim-task 的「两台机器」**：让两臂的 HOME / git 配置真的隔离（复用已有 isolated-HOME 机制），否则 root 的共享 HOME 会把两臂并成一台。
3. **资源闸 WAIT 不得伪装成 suite red**：WAIT（没跑测试）必须走一个与「跑了且失败」**不同值**的出口/记录；优先按自身 budget 直接量（`budget_in_use` / `budget_available` 已在同屏）判，而不是用共享宿主的 `loadavg` 代理量否决 CI。⛔ 不允许把 WAIT 变成绿。
4. **触发并核实一次真实 develop run**：`gh run watch <id>`。被后续 push 取消的 run 不算（cancelled 按设计不计），重触发直到有一条完成。
5. **不许靠少跑测试换绿**：green run 的 `__GROUP__ … files=N` ≥ 紧邻前一次 decisive run 的同读数；`git diff --stat` 证明没有删除/改名 `*.test.mjs`、没有缩小 `scripts/test.sh` 的 glob。
6. **两臂控制 + scoped 门**：`bash scripts/test.sh --for-task gap-ci-suite-host-parity-root-container` 绿；每个 skip 臂给出「precondition 在场/缺席」两臂；新改动的文件补进 `## Touches`（新增脚本同时登记 capability-catalog / outline / laydown）。
7. **收尾**：任务体只经 ABI 写入；落地提交只含本任务文件与本任务代码。

## Acceptance Criteria

- [ ] **AC1（真交付：develop 有一次 decisive 绿且判据 exit 0）**：在 `git log -1 --format=%ct -- plugin/scripts/ci-runs-collect.ts` 之后，`.quay/ci-runs.jsonl` 中存在 `branch=develop`、`workflow∈{CI,ci.yml}`、`conclusion=success` 的 run，且该 run 的 `testFiles ≥` **紧邻前一次** decisive run 的 `testFiles`；逐字重跑 AC-265 的 criterion（`goals/AC-265-goal.md` 的 `criterion:` 块）得 **exit 0**，贴出全文与该 runId。
- [ ] **AC2（⛔ 绿不是少跑测试换的）**：贴 green run 与紧邻前一次 decisive run 的两个 `__GROUP__ … files=N` 整数（green ≥ 前一次）；`git diff --diff-filter=DR --name-only <base>...HEAD -- '*.test.mjs'` 与 `git diff <base>...HEAD -- scripts/test.sh` 均为空（无删除/改名/glob 缩小）。
- [ ] **AC3（宿主可移植，两臂可归因）**：对 Finding 表里仍红的每条（含执行时新增的）给出 ①真实 CI 日志里该文件 `passed=true` 的行；②本机两臂控制——precondition 缺席臂为 `skip/not-evaluated`，precondition 在场臂对一个人为回归仍 `fail`（⛔ 只报 0 fail 不算）。skip 守卫必须证明「依赖在场时不触发」。
- [ ] **AC4（WAIT ≠ red）**：构造或实跑一次资源闸 WAIT，证明其出口/记录与「Run tests 跑了且失败」**取值不同**（列出两者的判词、exit、字段），且 CI 在自身 budget 空闲时不会再因共享宿主的 loadavg 代理量被判红。
- [ ] **AC5（门与登记）**：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ci-suite-host-parity-root-container.md` exit 0；`bash scripts/test.sh --for-task gap-ci-suite-host-parity-root-container` exit 0；新增/改动的脚本已按 `plugin/scripts/capability-catalog-declarations.json` + outline + laydown 登记；`## Touches` 覆盖实际改动。

## Definition of Done

- **REAL LANDING（DIR-026 Reading A）**：交付物不是「本地套件绿了」，而是**生产载体 `.quay/ci-runs.jsonl` 里有一条真实 develop CI `success`，且 AC-265 的判据在该载体上 exit 0**；必须点名该 run 的 `runId`。fixture / 手工 append / 注入数据不算（硬规则 4 推论三）。
- **反例判据**：若判据的 exit 0 由 fixture 或手工写入的载体记录达成，本任务未达成；若 green run 的 `testFiles` 少于紧邻前一次 decisive run，或通过删除/改名测试、缩小 glob 得到绿，本任务未达成。
- Finding 表里的每一条（含执行时新增的）都有处置与两臂读数；skip 只能报 not-evaluated 并点名缺什么，⛔ 不得计入 done。
- 上一次 `gap-develop-ci-first-decisive-green` 遗留的未达成 AC5 由本任务明确承接（在 Evidence 里逐字引用其未勾状态与 `（待外部）` 标注），不重复声称它已完成。

## Touches

- tasks/gap-ci-suite-host-parity-root-container.md
- packages/quay/test/goal-request.test.mjs
- plugin/test/workspace-driver-reconciliation.test.mjs
- plugin/test/claim-task.test.mjs
- plugin/test/effective-capacity-probe.test.mjs
- plugin/test/full-suite-runner-cgroup.test.mjs
- plugin/test/build-memory-scope-contract.test.mjs
- plugin/test/checker-mutation-check.test.mjs
- plugin/scripts/effective-capacity-probe.ts
- plugin/scripts/full-suite-runner.ts
- .github/workflows/ci.yml
- .github/runner/gh-runner-quay.service

## Blocker

**2026-12-14T03:43:20.766Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：d183a6a6-85e3-4afc-b7bd-8379515c30e4
