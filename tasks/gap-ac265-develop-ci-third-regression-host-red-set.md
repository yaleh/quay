---
id: gap-ac265-develop-ci-third-regression-host-red-set
title: AC-265 第三次回归：develop CI 自 2026-11-06 起零 decisive 绿，最新 run 的 6
  个红文件全部只在本机绿（CI 宿主就是本机容器，可本地复现）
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
**type:** execution

## Finding

**AC-265（GOAL-020 退出条件①，`long-term: true`）本轮重新求值 exit 1；这是本 AC 的第三次回归，与上一次读数相互独立。**

- 本轮直接重跑 criterion（2026-12-16）：`CAUSE=still-red — 575 decisive develop CI runs after 2026-12-07T04:59:50Z, none with conclusion=success`，exit 1。
- 上一轮读数（`goal_get AC-265` 的 evidence，2026-12-14T02:39:18.496Z）：452 条 decisive、零 success。两轮之间 develop 又跑了 123 条 decisive run，仍然零绿。
- 载体自算（`.quay/ci-runs.jsonl`，4544 行；develop decisive 3706 条；带整数 `testFiles` 2885 条，值域 56–1052）：**develop 最后一次 CI decisive 绿仍是 run `42191994822`（2026-11-06T09:02:20Z，testFiles=965）**，此后 40 天全红。
- 窗口起点 `2026-12-07T04:59:50Z` = `git log -1 --format=%ct -- plugin/scripts/ci-runs-collect.ts`（`8ab3034ce`）。窗口不是原因：把窗口放宽到 11-06 之后仍零绿。

### 当前红集：最新一条已完成的 develop run `49812455801`（2026-12-16T13:51:56Z，headSha `90c9cfcd7`，`__GROUP__ … files=1052`）

`gh run view 49812455801 --log-failed` 里 `__PERFILE__ … passed=false` 共 **6** 个文件：

| 文件 | CI 断言（逐字） | 本机同一树实测（`author == develop`，0 分歧） |
|---|---|---|
| `plugin/test/build-memory-scope-contract.test.mjs` | `AC3: inherited mode records the measured job ceiling…` → `:265` 期望 `'number'`，实得 `'object'` | 8/8 pass |
| `plugin/test/suite-two-slot-canary.test.mjs` | `AC3 — two independent worktrees …` → `ENOENT: no such file or directory, lstat '/_work/quay/quay/.git/full-suite.lock'` | 2/2 pass |
| `plugin/test/agy-stage1-adapter.test.mjs` | `E7 the self-check … after a real install` → `=== RESULT: NOT-EVALUATED (1 unread item(s)) ===`，`3 !== 0` | 46/46 pass |
| `plugin/test/codebuddy-stage1-adapter.test.mjs` | `B3 a client that reports ✓ for EVERYTHING ⇒ failed` → `a server that cannot spawn was reported healthy`，actual `'not-evaluated'` / expected `'failed'` | 28 pass / 1 skip / 0 fail |
| `plugin/test/direct-to-develop-bypass-check.test.mjs` | `AC3 回放·CLI … NOT-EVALUATED 必须 exit 3` → 实得 `{evaluated:true, ok:true, reason:"no-direct-commits-in-range", baseline:"b11ce720"}` | 81/81 pass |
| `plugin/test/checker-mutation-check.test.mjs` | `AC3: mutations_that_stayed_green is 0` → `checkers that stayed red after restore: ["test-group-downgrade-check"]` | 23/23 pass |

⇒ **六条都在本机绿、都在 CI 红。在这件事上 `local green` 没有信息量**（硬规则 4b：本机读数不是 CI 宿主的直接量）。

### 为什么前两次修复都没保住（同一个 AC 的第三次）

<!-- dedup-ref -->
三条独立机制，逐条带读数：

1. **`done` 来自 merge，不来自证据。** `gap-ci-suite-host-parity-root-container`（2026-12-14 翻 done）与 `gap-ac265-develop-ci-second-regression-red-set`（2026-12-16T09:20Z 由 `06a362fe8`「翻 … done（driver 机械 fan-in）」翻 done）两条任务的「真交付」AC 都逐字带着 `（待外部）` 且未勾；后者的任务体自己写着「⛔ 因此本任务**不得**被翻成 done：绿 run 与宿主臂两读数都还缺」。⇒ 该 AC 的真值从未被任何一轮建立过，每轮只是换一个红集。
2. **上一次修法自己引入了一条新红。** `7a2f51e25`（2026-12-16T08:52Z「… make the @test-group guard's unreadable reads NOT-EVALUATED」）让 `test-group-downgrade-check.ts` 在快照读不到时返回 **exit 3**。时间线：run `49752241711`（08:20Z）的红集里**没有** `checker-mutation-check`；之后的 `49808679110`（13:32Z）与 `49812455801`（13:51Z）**都有**，断言逐字是「restore 之后仍红」。⇒ 判据本身是对的（硬规则 3b），但**它的消费方把 exit 3 与 exit 1 当成同一个「红」**——3b 在 harness 边界上的镜像。
3. **「本机复现不了 CI」这个前提从未被检验过。** 事实上 CI 宿主就是本机上的一个容器：`docker inspect gh-runner-quay` → `Memory=68719476736`（64 GiB）、`NanoCpus=32e9`、`CpusetCpus=0-31`、镜像 `quay-ci-runner:sysd`；容器内 `uid=0(root)`、`nproc=32`，`/_work` 挂在 `/data/scratch/yale/actions-runner-quay/_work`，容器内已有一份 `/_work/quay/quay`（`ref: refs/heads/develop`）。⇒ **宿主差异可以在本机直接测量**；三轮靠读日志猜归因是可避免的。

<!-- dedup-ref -->
去重与粒度：`goal_ac: AC-265` 的既有任务 5 条（`gap-develop-ci-first-decisive-green` / `gap-ci-runs-collect-gh-fallback-defeats-unavailable-test` / `gap-dashboard-driver-status-card-ci-red` / `gap-ci-suite-host-parity-root-container` / `gap-ac265-develop-ci-second-regression-red-set`）**全部 done，无一条在飞**；按 `quay-file-task` 2a，这是**回归重立案**而非重复。`task-granularity-advice.ts` 对本任务草稿 Touches 返回 `peers: []` / `mentions: []` ⇒ 判定 `separate`。

## Requested action

1. **先在 CI 等价宿主里复现，再动手**：用同镜像、同限制的一次性容器（`docker run --rm --cpus=32 --memory=64g --cpuset-cpus=0-31 --entrypoint /bin/bash quay-ci-runner:sysd`，把一份干净检出挂进 `/_work/quay/quay`，`TMPDIR` 放磁盘不放 tmpfs，`npm install` 后逐条跑），先取六个文件的**修前**读数。⛔ 不要在 `Runner.Worker` 存活时 `docker exec` 进 `gh-runner-quay`（会扰动在飞的 job）；用独立一次性容器。
2. **逐条按「前提缺席 ⇒ 具名 not-evaluated；前提在场 ⇒ 对人为回归仍能取假」两臂修**，⛔ 不删测试文件、不缩 `scripts/test.sh` 的 glob、不把断言删空。
3. **落到 develop 后触发并核实一条真实 run**，用载体读数收尾（见 DoD）。

## Acceptance Criteria

- [ ] **AC1（真交付：develop 有一条 decisive 绿，且 AC-265 exit 0）**：`git log -1 --format=%ct -- plugin/scripts/ci-runs-collect.ts` 之后，`.quay/ci-runs.jsonl` 存在 `branch=develop`、`workflow∈{CI,ci.yml}`、`conclusion=success` 的 run；逐字重跑 AC-265 的 criterion 得 **exit 0**；贴该 run 的 `runId` / `ts` / `testFiles`。（这条只能由本任务落地后的真实 develop run 承载）（待外部）
- [ ] **AC2（⛔ 绿不是靠少跑测试换的）**：贴 green run 与紧邻前一次 decisive run 的两个 `__GROUP__ … files=N` 整数（green ≥ 前一次）；`git diff --diff-filter=DR --name-only <base>...HEAD -- '*.test.mjs'` 与 `git diff <base>...HEAD -- scripts/test.sh` 均为空。（两个 diff 臂现在可查；`files=N` 两臂要等 AC1 的那条 run）（待外部）
- [x] **AC3（宿主可复现：修前红、修后绿，且该仪器本身能取假）**：六个文件在 CI 等价宿主的修前/修后读数、容器命令、`docker inspect` 三读数见 §E3；正控制：`build-memory-scope-contract`（`'object' !== 'number'`）、`suite-two-slot-canary`（ENOENT）、`agy E7`（3 !== 0）、`direct-to-develop AC3`（0 !== 3）四条在修前容器里 `fail>0`。
- [x] **AC4（`build-memory-scope-contract` + `suite-two-slot-canary`：宿主状态读取）**：`memory.max=max` 现落 `evaluated:false` + `reason:"memory.max=max"`（⛔ 不再是 `readingsEvaluated:true`+`null`）；`suite-two-slot-canary` 的 `.git/full-suite.lock` 前提改为对**目录**取 realpath（不再依赖残留锁文件）。两臂读数见 §E4。
- [x] **AC5（`direct-to-develop-bypass-check`：把前提造出来，别读宿主）**：全量扫描臂改为退出码/`evaluated` **耦合**断言，另加隔离仓库里只改 reflog 的两臂（可读 ⇒ exit 1 真 RED；`reflog expire` ⇒ exit 3 + `unclassifiable-commits-in-range`）；该文件原有的 `git fetch ⇒ exit 0` 臂仍绿。读数见 §E5。
- [x] **AC6（`agy-stage1-adapter` E7 + `codebuddy-stage1-adapter` B3：把 not-evaluated 与 failed 分开）**：agy 的 `no-call` 根因不是 `init` 工具名，而是**探针按 PATH 找 `agy` 失败**（`AGY_BIN` 没转发）⇒ 自检改传 `--agy "$AGY"`，探针在 `--call-status` 下不再因客户端缺席早退，且改从 `tools/list` 里真实存在的工具发起一次 call；两条的三取值读数见 §E6。
- [x] **AC7（`checker-mutation-check`：harness 不得把 exit 3 当红）**：直接原因 = case 脚本把 checker 的**任意非零**当「红」，于是 restore 步骤拿到 exit 3（快照读不到）就报 `ALWAYS-RED`；现 harness 增加独立取值（case exit 5 ⇒ `checker-not-evaluated`，`mutations_with_unreadable_checker`，`evaluated:false`，overall=3），downgrade case 按 checker 的 0/1/3 分类。修前/修后读数见 §E7。
- [x] **AC8（门与登记）**：`task-schema-check` exit 0；`scripts/test.sh --for-task … --allow-thin` exit 0；`## Touches` 已覆盖实际改动（新增 3 条，见 §E8）。

## Evidence（2026-12-16 本 worker 轮）

### E0 容器与命令（CI 等价宿主）

- `docker inspect gh-runner-quay` → `Memory=68719476736` / `NanoCpus=32000000000` / `CpusetCpus=0-31` / 镜像 `quay-ci-runner:sysd`。
- 一次性容器（**不** exec 进在飞的 runner）：
  `docker run --rm --cpus=32 --memory=64g --memory-swap=64g --cpuset-cpus=0-31 --pids-limit=4096 --tmpfs /run --tmpfs /tmp -v <node24>:/opt/node24:ro -v <fresh-checkout>:/_work/quay/quay -v <disk-temp>:/_work/_temp -e TMPDIR=/_work/_temp -e LC_ALL=C.UTF-8 -e LANG=C.UTF-8 -e TZ=UTC -w /_work/quay/quay --entrypoint /bin/bash quay-ci-runner:sysd -lc 'bash /runall.sh'`
  容器内 `uid=0(root) nproc=32 node=v24.21.0 tmpdir=/_work/_temp`；`/tmp` 与 runner 一致用 tmpfs。
- **两个 envelope**：① `--memory=64g`（`memory.max=68719476736`，容器形）；② **不给 `--memory`**（`memory.max=max`）——后者正是套件在 CI 里看到的 cgroup 形：ci.yml 的 `Run tests` 用 `systemd-run --user --scope` 只开 `MemoryAccounting`、**不设 MemoryMax**。
- 干净检出：`git clone` 该任务分支 + `npm` workspace 依赖 + `cp .quay/config.yml` + **真实 build 步骤**（`build-dist.mjs` ×2 + `sync-vendor --sync-dist`），与 ci.yml 的步骤一一对应。

### E3 修前 / 修后（`node --test <file>` 的 tests/pass/fail 行原样）

| 文件 | 修前（CI 等价宿主） | 修后（同一容器，两个 envelope 都跑） |
|---|---|---|
| `build-memory-scope-contract` | `tests 8 / pass 5 / fail 1 / skipped 2`；`'object' !== 'number'` at `:265`（envelope ②；envelope ① 为 6 pass/2 skip/0 fail） | `tests 8 / pass 6 / fail 0 / skipped 2`（①②同） |
| `suite-two-slot-canary` | `tests 2 / pass 1 / fail 1`：`Error: ENOENT … lstat '/_work/quay/quay/.git/full-suite.lock'` | `tests 2 / pass 2 / fail 0`（①②同） |
| `agy-stage1-adapter` | `tests 46 / pass 44 / fail 1 / skipped 1`：E7 `=== RESULT: NOT-EVALUATED (1 unread item(s)) ===`，`3 !== 0` | `tests 47 / pass 46 / fail 1 skipped`（E7 PASS + 新增 E16 三取值） |
| `codebuddy-stage1-adapter` | 带 dist 的容器里 **28 pass / 1 skip / 0 fail（B3 未复现）**——CI 的 B3 红只能由日志逐字确认：`actual 'not-evaluated' / expected 'failed'`；无 dist 时的红是 install 臂，与本条无关 | `tests 30 / pass 29 / fail 0 / skipped 1`（含新增 B3b） |
| `direct-to-develop-bypass-check` | `tests 81 / pass 80 / fail 1`（AC3 回放臂 `0 !== 3`） | `tests 81 / pass 81 / fail 0`（①②同） |
| `checker-mutation-check` | `tests 23 / pass 23`（CI 红未在容器复现；见 §E7 的构造复现） | `tests 23 / pass 23 / fail 0`（①②同） |

⇒ **修前正控制成立**（≥1 条 `fail>0`，实际 4 条），所以「CI 宿主差异」这个归因是**测出来的**，不是猜的；未能复现的两条（codebuddy B3、checker-mutation）按硬规则 3b 如实记作「容器里未复现」，它们的判据改成**构造前提**后不再依赖能否复现。

### E4 `memory.max` 不可读与锁文件前提

- 同一个探针在两个 envelope 里的 `readCgroupMemory()`：
  - ① `{"cgroup":"/","evaluated":true,"reason":null,"memoryMaxBytes":68719476736}`
  - ② `{"cgroup":"/","evaluated":false,"reason":"memory.max=max","memoryMaxBytes":null}`
- 契约测试每条臂各自断言**不同形状**：前提在场 ⇒ `readingsEvaluated:true` + `typeof memoryMaxBytes === "number"` + 与刚测得的 ceiling 相等；前提缺席 ⇒ `readingsEvaluated:false` + `memoryMaxBytes === null` + `readingsReason` 点名 `memory.max=max`。⛔ 两条都不再共用一个形状。
- `suite-two-slot-canary`：`suite_slot_base` 回的是**文件**路径（`<git-common-dir>/full-suite.lock`），首次跑套件前它不存在 ⇒ 旧写法的 `fs.realpathSync(<该文件>)` 依赖残留锁。改为 `path.join(realpathSync(dirname(base)), basename(base))`：比较的仍是「两个 worktree 是否解析到同一个 base」，但前提由测试自己构造（目录恒存在）。修前 ENOENT / 修后 `2 pass`。

### E5 `direct-to-develop-bypass-check` 的构造臂

- 隔离仓库、只改 reflog 一个量：
  - A 臂（reflog 可读）：`exit 1`，`reason="direct-commit-bypasses-fan-in"`，`candidates>0` ⇒ **前提在场时检查器仍能取假**。
  - B 臂（`git reflog expire --expire=now --all`）：`exit 3`，`evaluated:false`，`ok:true`，`reason="unclassifiable-commits-in-range"`，`unclassifiableCommits>0`。
- 全量扫描（生产基线 `b11ce720`）臂：改为**耦合**断言——`evaluated:false ⇒ exit 3`、`evaluated:true ⇒ exit 0 且 reason="no-direct-commits-in-range"`；本机取第三取值、CI 取可评估侧，两者都不再是「断言宿主状态」。该文件原有的 `git fetch -q . author:develop` ⇒ `exit 0` 臂在容器里仍绿（可达/可分类的负臂）。

### E6 三取值：agy 与 codebuddy

- **agy 根因**（不是 `init` 工具名）：自检 block 6b 调探针时没传 `--agy`，探针按 PATH 找 `agy`；CI 容器里没有 `agy`（`AGY_BIN` 才是被测客户端）⇒ 探针在握手前早退 ⇒ token 退化成 `no-call` ⇒ 自检报「the server exposes no init tool」（一句关于**服务器**的话，由**客户端缺席**产生）。修：① 自检转发 `--agy "$AGY"`；② 探针在 `--call-status` 模式下不因客户端缺席早退（该读数测的是服务器）；③ 调用目标改为 `tools/list` 里**真实存在**的工具（`init` 优先，否则第一只只读工具），并保证调用失败是**读数**（`call-failed:<why>`）而不是异常。
- 三取值（容器里 `agy-stage1-adapter` E16 逐条构造）：`ok:task_list`（合格）/ `impure:n`（failed：stdout 非 JSON ⇒ 严格客户端会丢弃）/ `no-call`（具名 not-evaluated，报告里带 `listed no callable tool`）。E7 本体：修前 `NOT-EVALUATED(1 unread)` exit 3，修后 PASS。
- **codebuddy**：B3（`always-connected` 假客户端 ⇒ `spawnFailure.state='failed'`）与新增 **B3b**（同一个说谎客户端，但两个负臂 server 从未出现在 `mcp list` 里 ⇒ `state='not-evaluated'`，带具名 detail，且 ⛔ 不是 `failed` 也不是 `passed`）。合格臂由同文件的 B2 / C1（真实 Quay MCP server：initialize + 真实工具计数）承载。

### E7 `checker-mutation-check`：直接原因与修前/修后

- **直接原因（可复现，不是猜测）**：`checker-mutation-cases/test-group-downgrade-check.sh` 用 `if checker_cmd; then GREEN else RED` 判定，**任意非零**都算红。`test-group-downgrade-check.ts` 自 `7a2f51e25` 起在「rev 快照读不到」时返回 **exit 3**（正确的 3b）；于是 restore 步骤拿到 3 就走到 `ALWAYS-RED` 分支（case exit 4），harness 报 `always_red`。
- **修前复现**（develop 树的旧 case + 构造前提「删掉 baseline 的 root tree loose object」）：harness 输出
  `{"mutations_that_stayed_green":0,"stayed_green":[],"mutations_that_always_red":1,"always_red":["test-group-downgrade-check"],"results":{"test-group-downgrade-check":"always-red"},"evaluated":true}`，exit 1 —— 与 CI 的 `checkers that stayed red after restore: ["test-group-downgrade-check"]` 同形（CI 那条的触发读数是同一 exit 3；其具体失败的 git 读在保留日志里不可重建，因为 case 把 checker 输出重定向掉了 —— 记为「复现的是判决形态，不是同一次 git 失败」）。
- **修后**（同一构造前提，`--meta-inject checker-not-evaluated`）：
  `{"mutations_that_always_red":0,"always_red":[],"results":{"test-group-downgrade-check":"checker-not-evaluated"},"evaluated":false,"mutations_with_unreadable_checker":1,"checker_not_evaluated":["test-group-downgrade-check"],"not_evaluated_reasons":{"…":"… git ls-tree -r HEAD exited 128: fatal: not a tree object …"}}`，exit **3**。
- 修后 case 的正常跑法仍以 `exit 0`（true positive/negative 全绿）报告，第三取值只在「该有判决却拿到 3」时出现；characterization 测试新增一条把 exit 5 钉成独立取值（`results=checker-not-evaluated`、`stayed_green=[]`、`always_red=[]`、`evaluated:false`、exit 3、plain 模式同词表）。

### E8 门与 Touches

- `node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac265-develop-ci-third-regression-host-red-set.md` → exit 0。
- `bash scripts/test.sh --for-task gap-ac265-develop-ci-third-regression-host-red-set --allow-thin` → **exit 0**（191 tests / 190 pass / 1 skip / 0 fail；`worker-driver --verify-run` 的同一 argv 复跑也 `classification=green`、exit 0、wallMs≈206251）。
- `registry-bare-filename-scan --check` → exit 0（PASS，dead set 0）。
- `anti-drift-touches-check --merge-target develop` → 0 violation（新增的 3 条 Touches 已登记：`plugin/scripts/agy-mcp-path-probe.ts`、`plugin/scripts/checker-mutation-check.ts`、`plugin/test/checker-mutation-check-characterization.test.mjs`）。
- **硬规则 5b 扫描**：`plugin/scripts/checker-mutation-cases/*.sh` 共 **94** 条，其中 **68** 条仍是「checker 任意非零 ⇒ 红」的形状（前 3 例：`ac61-staleness-disposition-check.sh` / `adr016-screen-use-check.sh` / `allowed-tools-plugin-prefix-check.sh`）。本任务只改 CI 实际红的那一条（Touches 只含它），但 harness 这一层已给出**可采纳的独立取值**（case exit 5）；未修的 67 条若遇到 checker 的 exit 3，仍会被各自的词表读成「红」——这是已知残留，不是本轮隐去的事实。

### 待外部（本条决定本轮的终态）

**代码面已完成**：六个文件在 CI 等价宿主（两个 envelope）修后全绿，门全绿。缺的**只有**两条只能由「落地后的真实 develop run」承载的读数：

- **AC1**：`.quay/ci-runs.jsonl` 里出现 `branch=develop` / `conclusion=success` 的 run + AC-265 criterion exit 0（要贴 `runId` / `ts` / `testFiles`）。
- **AC2**：该 green run 与紧邻前一次 decisive run 的 `__GROUP__ … files=N` 对比（green ≥ 前一次）。

⇒ 按本任务 DoD 的明写裁定，**正确终态是 `needs-human`（写明缺 AC1/AC2 两条载体读数），不是 done**。前两次（2026-12-14 / 2026-12-16）都是在 `（待外部）` 未勾的情况下被机械 fan-in 翻 done 的，而那两轮的代码面红集各自不同——本轮的六条已消除，但同一句「绿」仍只能由落地后的 CI run 说出。

## Definition of Done

**REAL LANDING（DIR-026 Reading A）**：交付物不是「本机套件绿了」，也不是「容器里绿了」，而是生产载体 `.quay/ci-runs.jsonl` 里有一条 **develop CI `success`**，且 AC-265 的 criterion 在该载体上 **exit 0**；必须点名该 run 的 `runId` 与 `ts`，并给出它与紧邻前一次 decisive run 的 `testFiles` 对比（green ≥ 前一次）。fixture / 手工 append / 注入数据不算（硬规则 4 推论三）。同时 `git diff --diff-filter=DR --name-only <base>...HEAD -- '*.test.mjs'` 为空——没有靠删/改名测试换绿。

**一次 done 翻转本身不算本保证成立**：前两次（2026-12-14、2026-12-16）都是机械 fan-in 在 `（待外部）` AC 未勾的情况下翻 done 的，而 AC 今天仍取假。若本条无法用载体读数满足，正确终态是 `needs-human` 并写明缺的是什么，不是 `done`。

## Touches

- `plugin/test/build-memory-scope-contract.test.mjs`
- `plugin/test/suite-two-slot-canary.test.mjs`
- `plugin/test/agy-stage1-adapter.test.mjs`
- `plugin/test/codebuddy-stage1-adapter.test.mjs`
- `plugin/test/direct-to-develop-bypass-check.test.mjs`
- `plugin/test/checker-mutation-check.test.mjs`
- `plugin/test/checker-mutation-check-characterization.test.mjs`
- `plugin/scripts/agy-stage1-selfcheck.sh`
- `plugin/scripts/agy-mcp-path-probe.ts`
- `plugin/scripts/codebuddy-stage1-selfcheck.sh`
- `plugin/scripts/checker-mutation-check.ts`
- `plugin/scripts/test-group-downgrade-check.ts`
- `plugin/scripts/checker-mutation-cases/test-group-downgrade-check.sh`
- `packages/quay/scripts/build-memory-scope.mjs`
- `tasks/gap-ac265-develop-ci-third-regression-host-red-set.md`

## ADR-007 暗轴

该轴仍暗,理由:本轮只改测试与 checker 边界的取值词汇，packages 依赖结构未变，archguard 未跑
