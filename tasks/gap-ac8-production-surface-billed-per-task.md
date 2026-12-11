---
id: gap-ac8-production-surface-billed-per-task
title: goal-store AC8(生产面) 是全局生产读数，却按任务红计入红集：6 小时 4 轮与 delta 无关的红，且失败文件的归因还会指错兄弟文件
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-resource-gate-test-surface-env-hermeticity
  - gap-fan-in-s10-race-poll-host-independent-bound
---
## Finding
`packages/quay/test/goal-store.test.mjs:2300` 的 `能力闸 AC8(生产面) — 本仓库真 goals 树零误报` 读的是**仓库真实 `goals/` 树**（全局生产读数），不是任务的 delta。它在本窗口红了 4 轮（round 68/71/84/85），承载任务分别是 `gap-early-gate-ratchet-import-boundary` / `gap-meta-criterion-capability-2` / `gap-routine-semantic-dedup-scan-history-append-byte-identical` / `gap-suite-parallel-shard-binding`——没有一条与 `goals/` 或其判据输入相关。4 次都被 baseline A/B 豁免并落地，所以没有造成错关任务；但它污染了每条任务的红集，并在该轮同时存在任务级红时把红集顶到 4 条（round 84）。

附带实测：`.quay/verification-round.jsonl` 的失败归约把这条失败的 `file` 记成 `plugin/test/dispatch-gap-profile.test.mjs` / `plugin/test/shell-exec-bench.test.mjs` / `plugin/test/quay-init-loop.test.mjs` 等兄弟文件，而 `__PERFILE__ ... passed=false` 行写的是 `packages/quay/test/goal-store.test.mjs`。归因器（`plugin/scripts/runner-red-parse.ts` + `full-suite-runner.ts`）把「✖ 测试名」行挂到了相邻文件。

判据取假：本轮修好 AC5 后我在当前检出实跑 `node --test --test-name-pattern="能力闸 AC8" packages/quay/test/goal-store.test.mjs` ⇒ `pass 2 / fail 0`，说明这 4 轮红是时点性的全局读数，不是任务缺陷。

## AC
- [ ] AC1（归类正臂）：一个不碰 `goals/` 的任务，其 per-task suite / fan-in 红集把该测试的失败归类为 global（不计入 task 可归因红集，不判 task-introduced）。用真实任务 + 人为让 goals 读数变红的一次运行取证。
- [ ] AC2（能取假）：一个真的改坏判据输入的任务（例如新增一条会误拒的 goal criterion，或改 `goals/` 下文件）仍必须产生**任务可归因**的红——归类不能吞掉真实任务缺陷。
- [ ] AC3（归因校正）：真实捕获的失败记录中，该失败的 `file` 字段等于 `packages/quay/test/goal-store.test.mjs`，而不是任一兄弟文件；用本轮已经存在的错误记录作为负控制。
- [ ] AC4（不弱化闸）：该测试仍在全局 lane 以同一谓词运行，文件内测试数不减少，且对故意破坏的输入仍会红（fixture/负控制实测）。

## DoD
- [ ] 真实落地：一次真实的、与 goals 无关的任务轮次在**生产载体**里把该红记录为 global（或不再按 per-task 运行它）；`baseline-red-rounds.jsonl` / 红集签名里不再把它写成任务签名。
- [ ] 反例判据：故意破坏判据输入的真实/受控运行仍然红并归到任务 ⇒ 证明分类不是无差别放行（硬规则 3b）。

## Touches
- packages/quay/test/goal-store.test.mjs
- plugin/scripts/worker-fan-in.ts
- plugin/scripts/runner-red-parse.ts
- plugin/scripts/full-suite-runner.ts
- tasks/gap-ac8-production-surface-billed-per-task.md