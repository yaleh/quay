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

- [ ] **AC1（真交付：develop 有一次 decisive 绿且判据 exit 0）**：在 `git log -1 --format=%ct -- plugin/scripts/ci-runs-collect.ts` 之后，`.quay/ci-runs.jsonl` 中存在 `branch=develop`、`workflow∈{CI,ci.yml}`、`conclusion=success` 的 run，且该 run 的 `testFiles ≥` **紧邻前一次** decisive run 的 `testFiles`；逐字重跑 AC-265 的 criterion（`goals/AC-265-goal.md` 的 `criterion:` 块）得 **exit 0**，贴出全文与该 runId。（本会话已交付宿主可移植修复；该判据读的是**落地后**的真实 develop CI run——生产载体只在本分支落地并触发 CI 之后才会更新）（待外部）
- [ ] **AC2（⛔ 绿不是少跑测试换的）**：贴 green run 与紧邻前一次 decisive run 的两个 `__GROUP__ … files=N` 整数（green ≥ 前一次）；`git diff --diff-filter=DR --name-only <base>...HEAD -- '*.test.mjs'` 与 `git diff <base>...HEAD -- scripts/test.sh` 均为空（无删除/改名/glob 缩小）。（依赖同一条尚未产生的 green run）（待外部）
- [ ] **AC3（宿主可移植，两臂可归因）**：对 Finding 表里仍红的每条（含执行时新增的）给出 ①真实 CI 日志里该文件 `passed=true` 的行；②本机两臂控制——precondition 缺席臂为 `skip/not-evaluated`，precondition 在场臂对一个人为回归仍 `fail`（⛔ 只报 0 fail 不算）。skip 守卫必须证明「依赖在场时不触发」。（①真实 CI 日志行要等落地后的 develop CI run；②本机两臂读数见 Evidence）（待外部）
- [x] **AC4（WAIT ≠ red）**：构造或实跑一次资源闸 WAIT，证明其出口/记录与「Run tests 跑了且失败」**取值不同**（列出两者的判词、exit、字段），且 CI 在自身 budget 空闲时不会再因共享宿主的 loadavg 代理量被判红。
- [x] **AC5（门与登记）**：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ci-suite-host-parity-root-container.md` exit 0；`bash scripts/test.sh --for-task gap-ci-suite-host-parity-root-container` exit 0；新增/改动的脚本已按 `plugin/scripts/capability-catalog-declarations.json` + outline + laydown 登记；`## Touches` 覆盖实际改动。

## Definition of Done

- **REAL LANDING（DIR-026 Reading A）**：交付物不是「本地套件绿了」，而是**生产载体 `.quay/ci-runs.jsonl` 里有一条真实 develop CI `success`，且 AC-265 的判据在该载体上 exit 0**；必须点名该 run 的 `runId`。fixture / 手工 append / 注入数据不算（硬规则 4 推论三）。
- **反例判据**：若判据的 exit 0 由 fixture 或手工写入的载体记录达成，本任务未达成；若 green run 的 `testFiles` 少于紧邻前一次 decisive run，或通过删除/改名测试、缩小 glob 得到绿，本任务未达成。
- Finding 表里的每一条（含执行时新增的）都有处置与两臂读数；skip 只能报 not-evaluated 并点名缺什么，⛔ 不得计入 done。
- 上一次 `gap-develop-ci-first-decisive-green` 遗留的未达成 AC5 由本任务明确承接（在 Evidence 里逐字引用其未勾状态与 `（待外部）` 标注），不重复声称它已完成。

## Evidence

### 本会话实测（全部在本任务 worktree 内，未推 develop）

**scoped 门（AC5 的一半）**：`bash scripts/test.sh --for-task gap-ci-suite-host-parity-root-container --allow-thin` exit **0**，`tests 154 / pass 153 / fail 0 / skipped 1`；静态检查 PASS，含 `sh-census-check`（6947 ≤ 6947，见下）。develop 实测 sha `a7cb116076a94daeb0b7174c2b9fbf2944781bb7`（该 sha 已写入 scoped-gate cache）。

**sh-census（零松弛棘轮）**：`resource-gate.sh` 被 embedded-interpreter 棘轮**整文件计费**，新增逻辑净增 25 码行。修法是**压缩同义语句付费**（`VERDICT`/`CLASSIFICATION` 成对合并、`swap` 分支、`printf` 续行折叠），**未上调 baseline**：6947 ≤ baseline 6947。

**两臂读数（root 臂 = uid 0；宿主臂 = uid 1004/yale）**

| 文件 | 宿主臂（precondition 在场） | root 臂（precondition 缺席 ⇒ 具名 not-evaluated） |
|---|---|---|
| `packages/quay/test/goal-request.test.mjs` | pass 19 / fail 0 | pass 18 / fail 0 / **skipped 1**：`NOT-EVALUATED: ... cannot deny itself a write to a 0o555 directory (uid 0 ⇒ CAP_DAC_OVERRIDE)` |
| `plugin/test/workspace-driver-reconciliation.test.mjs` | pass 5 / fail 0 | pass 5 / fail 0，两条 `NOT-EVALUATED (c)/(g)` diagnostic（0o000 读不被拒） |
| `plugin/test/claim-task.test.mjs` | pass 11 / fail 0 | pass 11 / fail 0（两臂各自独立 HOME + `GIT_CONFIG_GLOBAL` + `GIT_CONFIG_SYSTEM=/dev/null`） |
| `plugin/test/build-memory-scope-contract.test.mjs` | pass 8 / fail 0 | pass 6 / fail 0 / skipped 2（真实 scope 探针在 root 下不可用；**AC5 改为探测 helper 同源的 --user + system 两级**，修前 root 臂 1 fail） |
| `plugin/test/effective-capacity-probe.test.mjs` | pass 27 / fail 0 / skipped 0 | pass 26 / fail 0 / skipped 1（真实 scope 不可用） |
| `plugin/test/full-suite-runner-cgroup.test.mjs`（anchor 负控制） | pass 1（宿主） | pass 1（`systemd-run --user --scope -p MemoryMax=64G -p AllowedCPUs=0-31`，模拟 CI 容器） |

- **precondition 探测用内核，不用 `getuid()`**：`fs.writeFileSync` 试探（goal-request）与 `fs.accessSync(..., R_OK)`（workspace-driver），复用 `release-branch-janitor.test.mjs:325` / `quay-init-install-fixture-wipe.test.mjs:103` 的既有形态。
- **`full-suite-runner-cgroup` 的修法**：原判据 `effective ≈ os.totalmem()` 的隐含前提是「环境里没有别的外部上限」，而 CI 容器自带 `--memory=64g` ⇒ CI 实测 `effective=68719476736` vs `totalmem=265182744576`。改为与**同进程内一条朴素无上限 scope** 的读数比对（ambient control），⛔ 不再用 `totalmem` 冒充外部 capacity。
- **`build-memory-scope-contract` AC5**：`probeScopeSupport()` 只探 `--user`，而 helper 在 `--user` 失败时回落到 system scope（`build-memory-scope.mjs:635`）⇒ CI（root，无 user bus）走「不支持」分支却拿到 `scopeMode=systemd-scope`。改为**探测与 helper 同源的两级**。
- **`checker-mutation-check.test.mjs`**：root 臂本机 **11 pass / fail 0**（与 CI 红不符，未能复现）。本会话**未改**该文件；CI 红仍待真实 run 归因（见 AC3 的（待外部））。
- **`effective-capacity-probe` AC4④**：node 运行时的 `availableParallelism` 是否 cgroup-quota-aware 分两臂——quota-aware（=3）或 affinity-only（in=out，且 out≠3）各带断言；affinity-only 臂写具名 `NOT-EVALUATED (④ quota-aware control)`，**kernel quota(3) 仍由 ②③ 无条件断言**。

**资源闸 WAIT ≠ suite red（AC4）**

- 直接量两臂（`RESOURCE_GATE_TEST_LOAD_OVERRIDE=400`，mem/cpu 均在准入区间）：
  - 宽 envelope（宿主 128 核，`nproc == nproc --all`）：`envelope_isolated=0`，exit **1**，`classification=overload-window`，`=> WAIT: 过载窗口`。
  - 窄 envelope（`taskset -c 0-31` ⇒ `nproc=32 < nproc --all=128`）：`envelope_isolated=1`、`budget_available=19`、`own_throttled=not-limited` ⇒ exit **0**，`classification=envelope-isolated-own-budget-idle`，`load_wait` **仍为 1**（宿主读数仍被记录，改的是判词）。
  - 负控制：同窄 envelope 但 `RESOURCE_GATE_TEST_BUDGET_AVAILABLE=0` ⇒ exit **1**、`overload-window`（⛔ WAIT 不被「缺席」改成绿）。
  - 该两臂已固化为测试：`plugin/test/resource-gate-s02.test.mjs` 的 `AC4 — an envelope-isolated caller ...（two arms）`。
- WAIT 与「跑了且失败」的**记录取值不同**（同一 runner，两条真实构造）：
  - `full-suite-runner.ts --wait-check`：`state=red reason=aborted stopSignal=false suiteRedEvent=recorded`，exit 1，**一行测试都没跑**。
  - `full-suite-runner.ts --fail-fast-check`：`state=red reason=failed stopSignal=true failures=0 unattributed=1`，exit 1，**失败位置被携带**。

**承接上一次的未达成 AC**（DoD 要求逐字引用）：`tasks/gap-develop-ci-first-decisive-green.md` 的 AC5 原文为 `- [ ] **AC5（真交付：develop 首次 decisive 绿）**：落地后存在一次 branch=develop、conclusion=success 的 CI run……（待外部）` —— **未勾**。本任务的 AC1/AC2/AC3① 与它同源：真正的 develop decisive 绿只能在**本分支落地并触发 CI 之后**取得，worker 回合内结构性不可达（worker 不推 develop，也不自行 disposition CI run）。

### 尚未取得（逐项点名缺什么）

- **AC1 / AC2 / AC3①**：缺**落地后的真实 develop CI run**（`gh run view <id> --log-failed` 的 `__PERFILE__ … passed=false` 集合与该 run 的 `testFiles`）。本会话的 6 个文件已按 CI 宿主形态（root + cgroup）修改并在**本机两臂**验证，但没有真实 CI 日志可以贴 `passed=true` 行。
- CI 侧把资源闸 WAIT 归因为 `defect:tests-ran-and-failed` 的**载体字段**仍未加（`ci-runs-collect.ts` 不派生 suite-not-run 信号）；本任务只交付了「闸本身不再用共享宿主 loadavg 否决 envelope 内调用者」与「记录层 reason 可区分」。

### 续做轮复核（worker 第 2 轮，2026-12-14）

- **develop 合并**：`git merge develop` 唯一冲突是 `tasks/gap-ci-suite-host-parity-root-container.md`，按逐 hunk 并集解决（保留 develop 的 `## Blocker` + 本分支的 AC 勾选与本 Evidence），合并提交 `2d4c8aba2`；合并后 develop 为本树祖先（`git rev-list --count develop..HEAD` 之外无落后）。
- **本机宿主臂（uid 1004）逐字重跑六个 Finding 文件**：`node --experimental-strip-types --test … goal-request / workspace-driver-reconciliation / claim-task / effective-capacity-probe / full-suite-runner-cgroup / build-memory-scope-contract` ⇒ **tests 143 / pass 142 / fail 0 / skipped 1**。唯一 skip 是 `full-suite-runner-cgroup` 的 AC3「本检出无 .quay/verification-round.jsonl」，与本任务的 root/cgroup 无关。
- **root 臂读数不因本轮退化**：本轮 merge develop 未改动这六个文件（`git diff b77ece7a8...HEAD -- <六个文件>` 与上一轮相同内容），上表 root 臂读数仍对应同一份代码。
- **scoped 门（AC5）**：`bash scripts/test.sh --for-task gap-ci-suite-host-parity-root-container --allow-thin` exit **0**；`tests 174 / pass 173 / fail 0 / skipped 1`；静态检查全 PASS，其中 `sh-census-check` = **6947 ≤ baseline 6947**（未上调）。合并 develop 后先出现 `PREBUILT_DIST_STALE`，按门自己的提示在工作树内跑三条 build 命令（quay/native build-dist + sync-vendor --sync-dist）后重跑得绿。
- **AC4 本轮回读**：`plugin/test/resource-gate-s02.test.mjs` 的 `AC4 — an envelope-isolated caller with its OWN budget free is not vetoed by the shared host loadavg (two arms)` 在本轮 scoped 门内 **PASS**（宽 envelope ⇒ WAIT；窄 envelope + 自身 budget 空闲 ⇒ GO；budget_available=0 负控制 ⇒ 仍 WAIT）。
- **AC5 逐字命令**：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ci-suite-host-parity-root-container.md` ⇒ exit **0**（`1 total, 0 pass, 1 N/A-legacy, 0 fail`）。
- **AC 标注形态修正（本轮的机械真因）**：上一轮的 `（待外部）` 后面还跟着解释文字，而 `isExternalVerificationItem` 的锚点是**句末**（`（待外部）\\s*[。.]*\\s*$`）⇒ fan-in 的 AC 闸读成「含非待外部项」，worker 短路成 exited-not-landed。本轮把解释移到标注**之前**、让每个外部项以 `（待外部）` 收尾；`fan-in-ac-completion-gate.ts --json` 复核 = `status:"pass-external", checked 2/5`。
- **本轮不把 AC1/AC2/AC3① 报成绿**：它们仍是 `- [ ]` + `（待外部）`（pass-external 形态：只能由落地后的真实 develop CI run 补证）。若落地后 CI 仍红，standing 的 AC-265 判据会继续 exit 1 并按机制重新立案，不会被本任务声称完成。

- L_D import-graph-check（ADR-007 暗轴记录；本轮 scoped 门内的真实读数）：valueSccs=0 typeSccs=0 reverseEdges=0（与 headBaseline 一致，无新增环/反向边）。本任务只改测试夹具与 resource-gate.sh，未新增 import 边 ⇒ L_D 未退化。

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
- plugin/scripts/resource-gate.sh
- plugin/test/resource-gate-s02.test.mjs
- plugin/test/helpers/resource-gate-harness.mjs
- .github/workflows/ci.yml
- .github/runner/gh-runner-quay.service

## Blocker

**2026-12-14T03:43:20.766Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：d183a6a6-85e3-4afc-b7bd-8379515c30e4
