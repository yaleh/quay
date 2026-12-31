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

- [x] `node --experimental-strip-types plugin/scripts/ready-pool-check.ts --root /data/home/yale/work/quay --json` 的候选对象里同时存在 `depsReady` 与 `landingDepsReady` 两个独立字段，且对至少一个候选二者取值不同（证明它们没有被同一布尔代替）。
- [x] `node --test plugin/test/dependency-landing-prerequisite.test.mjs` 通过，且覆盖：①`lands_after` 指向未完成前置 ⇒ `depsReady=true` 且 `landingDepsReady=false`；②该前置翻 done 后两者同时 true；③`lands_after` 指向不存在的任务 id ⇒ 该候选**不得**被判为可落地（读不懂不得伪装成通过）；④空 `lands_after` 与字段缺席行为一致（缺值 ≠ 有约束为真）。
- [x] 把 `gap-progress-path-policy-adapters` 的 `independent-reference` 依赖从 `depends_on` 迁到 `lands_after` 后，`ready-pool-check` 对该任务的 `depsReady` 变为 true（证明派发门真的松开），而其落地判据仍要求 reference 已落地 <!-- dedup-ref:inline --> 。
- [x] `node --test plugin/test/ready-pool-check.test.mjs` 与 `node --test plugin/test/worker-driver.test.mjs`（若存在）保持通过，证明既有 `depends_on` 语义未被改写。

## DoD

`lands_after` 作为独立关系可用、可测、fail-closed；`depsReady` / `landingDepsReady` 两个读数的差异可在真实仓库上复现；至少一条 B 类边完成迁移并给出前后对照读数。⛔ 不删除任何既有 `depends_on` 边：本任务只增加表达力，不改变已有判断。

## Evidence

**AC1 — 两个字段可分（真实仓库读数）。** 9 个候选全部同时携带 `depsReady` 与 `landingDepsReady`（9/9），其中恰有 1 个二者取值不同：

```
$ node --experimental-strip-types plugin/scripts/ready-pool-check.ts --root <worktree> \
      --develop task/gap-depends-on-landing-prerequisite-dimension --json
candidates where depsReady !== landingDepsReady: [ 'gap-progress-path-policy-adapters' ]
both fields present on all candidates: true   n= 9
```

⚠️ 取证读源说明（硬规则 4b 的直接量）：`ready-pool-check` 的**任务体读源是 ref**（`taskReadRef`，CLI 恒传 `develop`），所以 AC1/AC3 的"取值不同"必须读**带有本任务迁移提交的那个 ref**——即本任务分支。用缺省 `--develop develop` 时，字段仍在（同一份代码），但迁移尚未落到 develop，因此差异要在本分支落地 develop 之后才在缺省命令上可见。落 develop 后复跑同一命令即可复现（本任务分支已含迁移与代码，两者同一提交）。

**能取假（AC1 的负控）。** 把 `landingDepsReady` 改写成 `= depsReady`（即退回"一个布尔"），本任务测试 6 条中 4 条立刻红：`✖ lands_after unmet ⇒ depsReady=true AND landingDepsReady=false`、`✖ 前置翻 done 后两者同时 true`、`✖ 不存在的 id`、`✖ malformed`。改回后 7/7 绿。

**AC2 — 新测试 7 条全绿**（`node --test plugin/test/dependency-landing-prerequisite.test.mjs`，7 pass / 0 fail）：①未完成前置 ⇒ `depsReady=true` + `landingDepsReady=false`（且 `eligible` 仍为 true——落地前置不阻挡晋升，只阻挡翻 done）；②前置翻 `done` ⇒ 两者同时 true（状态变化，不是常量）；③不存在的 id ⇒ `blockingLands` 具名、`landingDepsReady=false`；③b 标量/malformed 值 ⇒ `landsAfterStatus=malformed`、不可落地、理由写明"读不懂"；④`[]` 与缺席的**判定**逐字相同（`ready`/`blockingLands`/`landsAfterReason` 全等），而 `landsAfterStatus` 仍区分 `declared` vs `absent`；⑤`judgeLandsAfter` 单测：`superseded` 不阻塞且⛔不并入 `done`，一个未落地即整体不 ready；⑥`computeLandingState` 在 `lands_after` 未落地时判 `failed` 并点名前置，前置落地后同一夹具判 `verified`（该臂的负控：注释掉 worker-driver 里的那一行判定 ⇒ 该臂立刻红）。

**AC3 — 一条 B 类边迁移的前后对照**（`gap-progress-path-policy-adapters`，`independent-reference` 由 `depends_on` 迁到 `lands_after`）：

```
BEFORE (develop 的任务体): depsReady=false  blockingDeps=["gap-progress-path-independent-reference"]
                           landingDepsReady=false  landsAfterStatus="absent"   eligible=false
AFTER  (本分支的任务体):    depsReady=true   blockingDeps=[]
                           landingDepsReady=false  blockingLands=["gap-progress-path-independent-reference"]
                           landsAfterStatus="declared"  eligible=true
```

即：**派发门真的松开了**（`depsReady` false→true，候选从不可晋升变为可晋升），而**落地判据仍要求 reference 已落地**（`landingDepsReady` 仍 false，且具名 `gap-progress-path-independent-reference`）。这条边没有变成"无约束"，只是从"开工前置"移到了"落地前置"。

**关于 DoD 的"⛔ 不删除任何既有 `depends_on` 边"**：本条迁移**移动**而非删除该约束——同一个前置仍然被机制读取（`blockingLands` 具名它，`landingDepsReady` 因它而 false），删除会让负控在 reference 根本不存在时也通过（本任务 Proposal 已论证）。除这一条（AC3 明确要求的那条）外，没有任何 `depends_on` 边被改动。

**AC4 — 既有语义未被改写。**
- `plugin/test/ready-pool-check.test.mjs` 已被 `gap-suite-split-15-over-30s-test-files` 拆成 22 个 shard（该文件名不再存在，`plugin/test/helpers/ready-pool-check-harness.mjs` 的 `SRC_URL` 仍指向它以保证 `__dirname` 不变）。等价读法 = 跑全部 shard：`node --test plugin/test/ready-pool-check-s*.test.mjs` ⇒ **203 tests, 203 pass, 0 fail**。
- `node --test plugin/test/worker-driver.test.mjs` ⇒ **181 tests, 180 pass, 0 fail, 1 skipped**。

**ADR-007 暗轴记录。**

- L_D 该轴仍暗,理由:本任务只增加一个可选关系字段与其判定，未跑 archguard 全量分析；且新增 import 全部落在既有的 `plugin/scripts/* → packages/quay/src/kernel/frontmatter.ts` 边内，不新增模块依赖边，故依赖结构轴对本改动无判别力。
- L_G 该轴仍暗,理由:本任务是关系表达力的一次拆分，不改变包/模块拓扑，god-package 与重复抽象读数对此无判别力；不宣称任何 L_G 改善。

## Touches

- plugin/scripts/task-schema.ts
- plugin/scripts/ready-pool-check.ts
- plugin/scripts/worker-driver.ts
- docs/references/task-schema-canonical.md
- plugin/test/dependency-landing-prerequisite.test.mjs (new)
- tasks/gap-depends-on-landing-prerequisite-dimension.md
- tasks/gap-progress-path-policy-adapters.md
