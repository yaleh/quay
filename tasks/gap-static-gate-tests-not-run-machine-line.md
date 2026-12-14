---
id: gap-static-gate-tests-not-run-machine-line
title: "静态门失败时测试相位根本不跑 ⇒「没有测试失败」与「测试通过」同形——需要一条 tests: not-run 机器行"
status: needs-human
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**现象（直接量，2026-12-14）**：run 49288369795 的 `test` job 在 `13:03:49` 进入 `Run tests`，`13:04:10` 打出 `STATIC_CHECK_FAILED: checker-mutation-check exit=2`，`13:04:11` 以 `##[error]Process completed with exit code 2` 结束——**整个测试相位一次都没跑**（日志里没有任何 `✔`/`__PERFILE__`/`__GROUP__` 行）。对照 run 49249896342：静态相位通过时，测试相位跑了约 6 分钟并留下 904 条 `__PERFILE__`。

**为什么这是硬规则 3b 的形态**：读 `gh run view` 的人看到的失败是「静态门红」。**同一次 run 里没有测试读数**这件事没有任何一行说出来。⇒ 「测试没跑」与「测试跑了且全绿」在记录上同形；下游任何按「该 run 没有测试失败」推断「测试通过」的判据都会读到一个恒真的量（硬规则 4：结构上不可能取假的量不是测量）。

**机制**：`plugin/scripts/runner-static-gate.ts:1216` 与 `:1413` 的 `run_checker_parallel_wait` 在 `set -e` 下把非零退出直接升级为整个 `Run tests` 步骤的退出；`scripts/test.sh` 的测试相位排在其后，从未开始。⛔ 本条**不改** fail-closed 语义（静态门该红还是红）。

<!-- dedup-ref -->
**去重核对**：`tasks/gap-develop-ci-red-node20-floor-and-static-not-evaluated.md`（done）AC1 钉死的是「三条 NOT_EVALUATED 不是退出 1 的来源」，并确立了第三态非致命；本条处理的是**静态门真的红**时测试证据的缺席，与之互补不重复。`tasks/gap-full-suite-state-red-no-failure-detail-static-check-invisible.md`（done）修的是静态检查红在 `full-suite-state.json` 里**不可见**；本条修的是「测试相位**未执行**」这一事实不可见。`tasks/gap-fan-in-static-check-failure-names-not-propagated.md`（done）传播的是失败 checker 的名字，不是「测试没跑」这一状态。

## Plan

1. **发一条机器行**：静态门失败导致测试相位未执行时，向 stderr 发 `TESTS_NOT_RUN: <reason>`（一行，可 grep），并在 `full-suite-state.json` 里带一个可区分的字段（例如 `testsRan:false` + `reason:"static-check"`），⛔ 不要复用既有的 `reason` 值把它与「测试跑了」混在一起。
2. **不要用「测试失败」表达它**：该状态既不是 pass 也不是 fail，按第三态处理（硬规则 3b）。
3. **消费方**：`plugin/scripts/full-suite-runner.ts` 已在 `:346`/`:4002` 处理 `STATIC_CHECK_NOT_EVALUATED`；本条新增的行必须有同一个（且只有一个）解析点（硬规则 5b）。

## AC

- [x] AC1（能取假）：一个让静态门红的 fixture（例如注入一个必然 exit 2 的 checker）跑 `scripts/test.sh`，断言 stderr 出现 `TESTS_NOT_RUN:` 且**一句**说明成因；把静态门改成绿时该行**不出现**（负控制）。贴两次读数。
  - 红臂（真实静态门的真实红，非 mock）：worktree 内放一个无 `// @test-group` 声明的 untracked 测试文件 `plugin/test/zz-tests-not-run-probe.test.mjs`，跑 `bash scripts/test.sh --static-checks` → **exit=1**，stderr 末段逐字：
    `STATIC_CHECK_FAILED: test-framework-policy-check exit=1`
    `checker-cost-lib: run_checker_parallel_wait — static checks FAILED (fail-closed): test-framework-policy-check(exit=1) test-file-snapshot-check(exit=1) checker-mutation-check(exit=1)`
    `TESTS_NOT_RUN: static-check — the static gate exited 1, so scripts/test.sh aborted before the node --test phase; this run has NO test result`
    成因写在同行一句里（哪个门、退出码、测试相位没开始、本轮没有测试结果）；静态门仍 fail-closed（exit=1 不变）。
  - 负控制（同一条命令，fixture 删除后）：`bash scripts/test.sh --static-checks` → **exit=0**，`grep -c 'TESTS_NOT_RUN'` = **0**（该行能取假）。两臂各 1m29s，日志 /tmp/tnr-red.out（红）/ /tmp/tnr-green.out（绿）。
- [x] AC2（状态可区分）：`full-suite-state.json` 的该 run 记录里 `testsRan` 为 `false` 且带具名 `reason`；测试真的跑了并红时 `testsRan` 为 `true`。贴两份 JSON 片段。
  - 静态门红（fake suite 复现生产流：`STATIC_CHECK_FAILED: fake-boom exit=2` + `TESTS_NOT_RUN:`，exit 2）→
    `{"state":"red","reason":"static-check","testsRan":false,…,"failures":[{"line":"STATIC_CHECK_FAILED: fake-boom exit=2","staticCheck":true}]}`
  - 测试真的跑了并红（TAP：`not ok 1` + `# tests 5`/`# fail 1`，exit 1）→
    `{"state":"red","reason":"failed","testsRan":true,…}`
  - `testsRan` 是直接量（test.sh 的 `selected N files` 相位起跑标记 / TAP 测试计数），只在 RED 落键（绿轮 key set 仍逐字节不变，被 full-suite-runner-s01 钉死）。
- [x] AC3（消费方）：`full-suite-runner` 的归因把 `TESTS_NOT_RUN` 归到独立一类，而不是「无失败 ⇒ 绿」。用一个单元用例证明：只有该行、没有任何测试失败时，结论**不是** pass。
  - 单元用例 `AC3 — a stream carrying ONLY TESTS_NOT_RUN (zero test failures, exit 0) is NOT a pass`（plugin/test/full-suite-runner-phases.test.mjs）：fake suite **只输出该行且 exit 0** ⇒ `state=red`、`reason=static-check`、`testsRan=false`（`testsGreen` 加 `testsNotRun === null` 守卫；⛔ 不是 green，也不落到 failed catch-all）。
  - 同一用例钉住唯一解析点 `extractTestsNotRun()`（full-suite-runner.ts，硬规则 5b）与两个负向：`isFailureLine(该行)=false`、`isStaticCheckFailureLine(该行)=false`（第三态不与「测试失败」「静态检查失败」同形）。
  - 实测：`node --test --test-name-pattern='AC2 — testsRan|AC3 — a stream carrying ONLY'` → `# tests 2 # pass 2 # fail 0`（AC2/AC3 两条同时绿）。
- [x] AC4（回归）：`node --test plugin/test/full-suite-runner-s12.test.mjs` 与 `plugin/test/full-suite-runner-phases.test.mjs` 全绿。
  - `node --test --test-reporter=tap plugin/test/full-suite-runner-s12.test.mjs` → `# tests 9 # pass 9 # fail 0`（27.5s，exit 0）。
  - `node --test --test-reporter=tap plugin/test/full-suite-runner-phases.test.mjs` → `# tests 73 # pass 73 # fail 0`（78.0s，exit 0）。
  - 旁证（改到 run_early_gate 故补跑）：`plugin/test/early-gate-boundary.test.mjs` → `# tests 13 # pass 13 # fail 0`。

## DoD

「静态门红 ⇒ 测试未执行」在日志与状态载体里各有一条可 grep 的、与该状态同形的机器行；消费方不会把它读成 pass；AC1–AC4 全勾且各附实测读数。

## Touches

- tasks/gap-static-gate-tests-not-run-machine-line.md
- plugin/scripts/runner-static-gate.ts
- plugin/scripts/full-suite-runner.ts
- plugin/scripts/full-suite-runner-types.ts
- plugin/test/full-suite-runner-s12.test.mjs
- plugin/test/full-suite-runner-phases.test.mjs

## Dark axis (ADR-007)

该轴仍暗,理由:本条只新增一条 stderr 机器行、一个 red-only 的 state 字段与一个解析函数（无新模块、无新 import 边、无包边界移动），L_D/L_G 结构读数与 develop 相同，故未重测。

## Blocker

**2026-12-14T14:30:53.211Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite hung: silence watchdog killed the suite (no output ≥ silence timeout)
- run_id：wk-prod-anchor
- session_id：c333bbe3-5ddd-4d88-bd6a-fb809ecfb46e

## Needs-Human

**执行 2026-12-14T15:05:42.727Z — 停派终止（失败无法归因，⛔ 不再重派）**

- 阻碍原因：exited-not-landed 失败无法归因（基建/契约疑似，非实现缺陷）——停止重派，⛔ 不再拿新会话撞同一堵墙：suite log content is byte-identical to a prior unattributable round for this task (sha256 e3b0c44298fc…) — a retry provably cannot change the result
- 失败步/判词：step=suite: suite hung: silence watchdog killed the suite (no output ≥ silence timeout)
- run_id：wk-prod-anchor
- session_id：f90f0ba5-644f-483b-bce1-3b35726d3985
- suite 日志：/data/home/yale/work/quay/.quay/fan-in-suite-gap-static-gate-tests-not-run-machine-line~wk-prod-anchor~1797259659179-355833.log
- fan-in 日志：/data/home/yale/work/quay/.quay/fan-in-gap-static-gate-tests-not-run-machine-line-wk-prod-anchor.log
