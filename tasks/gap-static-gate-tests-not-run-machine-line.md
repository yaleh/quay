---
id: gap-static-gate-tests-not-run-machine-line
title: "静态门失败时测试相位根本不跑 ⇒「没有测试失败」与「测试通过」同形——需要一条 tests: not-run 机器行"
status: ready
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

- [ ] AC1（能取假）：一个让静态门红的 fixture（例如注入一个必然 exit 2 的 checker）跑 `scripts/test.sh`，断言 stderr 出现 `TESTS_NOT_RUN:` 且**一句**说明成因；把静态门改成绿时该行**不出现**（负控制）。贴两次读数。
- [ ] AC2（状态可区分）：`full-suite-state.json` 的该 run 记录里 `testsRan` 为 `false` 且带具名 `reason`；测试真的跑了并红时 `testsRan` 为 `true`。贴两份 JSON 片段。
- [ ] AC3（消费方）：`full-suite-runner` 的归因把 `TESTS_NOT_RUN` 归到独立一类，而不是「无失败 ⇒ 绿」。用一个单元用例证明：只有该行、没有任何测试失败时，结论**不是** pass。
- [ ] AC4（回归）：`node --test plugin/test/full-suite-runner-s12.test.mjs` 与 `plugin/test/full-suite-runner-phases.test.mjs` 全绿。

## DoD

「静态门红 ⇒ 测试未执行」在日志与状态载体里各有一条可 grep 的、与该状态同形的机器行；消费方不会把它读成 pass；AC1–AC4 全勾且各附实测读数。

## Touches

- tasks/gap-static-gate-tests-not-run-machine-line.md
- plugin/scripts/runner-static-gate.ts
- plugin/scripts/full-suite-runner.ts
- plugin/scripts/full-suite-runner-types.ts
- plugin/test/full-suite-runner-s12.test.mjs
- plugin/test/full-suite-runner-phases.test.mjs