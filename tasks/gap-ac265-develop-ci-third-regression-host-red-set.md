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
- [ ] **AC3（宿主可复现：修前红、修后绿，且该仪器本身能取假）**：对上表六个文件逐条给出在 CI 等价宿主（root / 32 cpus / 64 GiB cgroup / fresh checkout）里跑出的**修前**与**修后**读数（`node --test <file>` 的 tests/pass/fail 行原样），并贴所用容器命令与 `docker inspect` 的 Memory / NanoCpus / CpusetCpus 三个读数。其中**至少一条**必须在修前复现为 `fail>0`（这是该仪器的正控制——若六条在容器里全绿，则「CI 宿主差异」这个归因是错的，必须当场更正并贴对应 run 的 `__PERFILE__` 日志行）。
- [ ] **AC4（`build-memory-scope-contract` + `suite-two-slot-canary`：宿主状态读取）**：`build-memory-scope-contract` 在 cgroup `memory.max` 不可读时必须落**具名 not-evaluated**，⛔ 不是 `readingsEvaluated:true` + `memoryMaxBytes:null`（那是硬规则 3b 的「读不懂伪装成合格」）；`suite-two-slot-canary` 的 `.git/full-suite.lock` 前提由测试自己构造（或前提缺席落具名 skip）。两文件的「前提缺席 / 前提在场」两臂读数都贴。
- [ ] **AC5（`direct-to-develop-bypass-check`：把前提造出来，别读宿主）**：该测试的 `NOT-EVALUATED` 臂不得依赖「本机 reflog 已被 gc」这一宿主状态；改为在隔离仓库里**构造** reflog/可达性缺失的真实场景——正臂断言 exit 3 且带具名 reason，负臂（可达）断言 exit 0，两臂读数都贴（CI 上实得 `evaluated:true` + exit 0 是**前提不成立**，不是被测代码错）。
- [ ] **AC6（`agy-stage1-adapter` E7 + `codebuddy-stage1-adapter` B3：把 not-evaluated 与 failed 分开）**：两条都要给出**三取值**读数——合格 / 具名 not-evaluated（exit 3 或 `'not-evaluated'`）/ failed——并在 CI 等价宿主上分别取到；⛔ 不许把断言从 `exit 0` 直接放宽成「非 1 即可」。`agy` 的 `no real tools/call` 若源于对 `init` 工具名的假定，须改成用 `tools/list` 里真实存在的工具发起一次 call（让前提可构造），而不是接受「读不到就 NOT-EVALUATED」。
- [ ] **AC7（`checker-mutation-check`：harness 不得把 exit 3 当红）**：给出「restore 后仍红」那条的直接原因（⛔ 不照抄猜测）；harness 对 checker 的退出必须区分 **0 绿 / 1 真违规 / 3 未评估**，其中 3 既不算 stayed-red 也不算绿（独立取值）；修前（含 CI 上 `["test-group-downgrade-check"]` 的复现）与修后的三取值读数都贴。
- [ ] **AC8（门与登记）**：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac265-develop-ci-third-regression-host-red-set.md` exit 0；`bash scripts/test.sh --for-task gap-ac265-develop-ci-third-regression-host-red-set` exit 0（若红于 `PREBUILT_DIST_STALE` / `PREBUILT_DIST_MISSING`，先按 `scripts/test.sh` 头注释重建 dist 再跑并注明）；`## Touches` 覆盖实际改动。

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
- `plugin/scripts/agy-stage1-selfcheck.sh`
- `plugin/scripts/codebuddy-stage1-selfcheck.sh`
- `plugin/scripts/test-group-downgrade-check.ts`
- `plugin/scripts/checker-mutation-cases/test-group-downgrade-check.sh`
- `packages/quay/scripts/build-memory-scope.mjs`
- `tasks/gap-ac265-develop-ci-third-regression-host-red-set.md`