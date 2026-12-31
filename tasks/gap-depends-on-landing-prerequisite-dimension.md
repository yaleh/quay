---
id: gap-depends-on-landing-prerequisite-dimension
title: depends_on 是二值字段却要表达两件事（能否开工 / 能否落地）——串行链因此被压成宽度 1
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

`depends_on` 现在同时承担两个语义不同的职责：**派发前置**（这个任务现在可以开工吗）与**落地前置**（这个任务的结果可以合并吗）。二者被压进一个关系，派发门只能取更严的那个，于是任何"落地才需要前置"的情况都被迫串行。

实测证据（2026-12-31 对 `gap-progress-path-*` 9 节点 24 条依赖边的逐条审计）：24 条边中 **A 真依赖 17 条**（其中 3 条 R0 前置已满足）、**B 落地前置 4 条**、**C 冗余边 3 条**。4 条 B 类边是 `policy-adapters←independent-reference`、`isolated-harness←temporal-corpus`、`counterfactual-experiment←independent-reference`、`counterfactual-experiment←replay-experiment`——它们的约束真实存在，但只在**验收阶段**成立：适配器代码不读语料，只需在落地时证明候选拿不到 reference。

因为 `depends_on` 无此区分，这 4 条边把本可并行的 `temporal-corpus ∥ policy-adapters` 压成串行；该链 DAG 宽度本就是 2，实际派发宽度被压到 1。

**为什么不能直接删这 4 条边**：删掉后，"候选拿不到 reference" 的负控会在 reference 不存在时也通过——「不存在」与「已隔离」不可区分（硬规则 3b）。这是把判据换成同形的空判据，不是优化。

## Plan

1. `plugin/scripts/task-schema.ts`：新增可选顶层关系 `lands_after: [task-id, ...]`，解析失败/未知 id 时**不得**降级为「无约束」。
2. `plugin/scripts/ready-pool-check.ts`：候选输出新增两个**可分**字段——`depsReady`（只读 `depends_on`，决定能否进入 ready 池）与 `landingDepsReady`（同时要求 `depends_on` 与 `lands_after` 全部 done，决定能否翻 done）。`eligible` 只依赖 `depsReady`。
3. `plugin/scripts/worker-driver.ts`：`computeLandingState` 的 was-status-based 分支增加 `lands_after` 未满足 ⇒ 判 `exited-not-landed` 并写明哪个前置未落地。
4. `docs/references/task-schema-canonical.md`：记录两字段的分工与「不许用一个布尔表达两者」。
5. 测试 `plugin/test/dependency-landing-prerequisite.test.mjs`：三态判据 + 未知 id 的 fail-closed 负控。

## AC

- [ ] `node --experimental-strip-types plugin/scripts/ready-pool-check.ts --root /data/home/yale/work/quay --json` 的候选对象里同时存在 `depsReady` 与 `landingDepsReady` 两个独立字段，且对至少一个候选二者取值不同（证明它们没有被同一布尔代替）。
- [ ] `node --test plugin/test/dependency-landing-prerequisite.test.mjs` 通过，且覆盖：①`lands_after` 指向未完成前置 ⇒ `depsReady=true` 且 `landingDepsReady=false`；②该前置翻 done 后两者同时 true；③`lands_after` 指向不存在的任务 id ⇒ 该候选**不得**被判为可落地（读不懂不得伪装成通过）；④空 `lands_after` 与字段缺席行为一致（缺值 ≠ 有约束为真）。
- [ ] 把 `gap-progress-path-policy-adapters` 的 `independent-reference` 依赖从 `depends_on` 迁到 `lands_after` 后，`ready-pool-check` 对该任务的 `depsReady` 变为 true（证明派发门真的松开），而其落地判据仍要求 reference 已落地 <!-- dedup-ref:inline --> 。
- [ ] `node --test plugin/test/ready-pool-check.test.mjs` 与 `node --test plugin/test/worker-driver.test.mjs`（若存在）保持通过，证明既有 `depends_on` 语义未被改写。

## DoD

`lands_after` 作为独立关系可用、可测、fail-closed；`depsReady` / `landingDepsReady` 两个读数的差异可在真实仓库上复现；至少一条 B 类边完成迁移并给出前后对照读数。⛔ 不删除任何既有 `depends_on` 边：本任务只增加表达力，不改变已有判断。

## Touches

- plugin/scripts/task-schema.ts
- plugin/scripts/ready-pool-check.ts
- plugin/scripts/worker-driver.ts
- docs/references/task-schema-canonical.md
- plugin/test/dependency-landing-prerequisite.test.mjs (new)
- tasks/gap-depends-on-landing-prerequisite-dimension.md
- tasks/gap-progress-path-policy-adapters.md