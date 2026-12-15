---
id: gap-routine-semantic-dedup-scan-main-checkout-root-two-algorithms
title: "semantic-dedup-scan: One concept, two algorithms: repo-root derives it
  from --git-common-dir and its header states worktree-list order is NOT
  guaranteed; plugin-root trusts worktre"
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
One concept, two algorithms: repo-root derives it from --git-common-dir and its header states worktree-list order is NOT guaranteed; plugin-root trusts worktrees[0]. The unsafe assumption is live in the product package.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797348992009` · ts `2026-12-15T15:36:32.009Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|main-checkout-root-two-algorithms`
- 观测符号：`mainCheckoutRoot`
- 涉及文件：
- `packages/quay/src/core/plugin-root.ts:91`
- `plugin/scripts/repo-root.ts:122`
- kind：`same-symbol-multi-file`
- verdict：`divergent-implementation`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|main-checkout-root-two-algorithms` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-15T15:36:32.009Z

## Disposition
**修掉（merge），不是「已注意到」。** 复核结论：finding 描述属实，且它点名的「unsafe assumption 活在产品包里」
不止一处 —— 提交 `74a1261e9`。

- `packages/quay/src/core/plugin-root.ts`：`mainCheckoutRoot` 改为「主检出 = 共享 `.git` 目录
  (`git rev-parse --git-common-dir`) 的父目录」，「我在不在 linked worktree 里」由 `--git-dir ≠
  --git-common-dir` 判定（linked worktree 的管理目录在 `<common>/worktrees/<name>`；主检出与 bare repo
  两个旗标指向同一个目录 ⇒ null）。语义保持不变：worktree → main 的重定位、主检出 → null、git 答不出 → null。
  新增导出 `isLinkedWorktreeRoot(dir)`，把「是不是 linked worktree 的顶层」做成序无关的判定。
- `packages/quay/src/driver-control.ts`：`isWorktreeRoot` 的 git 分支是**同一个**假设
  （`worktrees.slice(1)` 把第 0 条当主检出；顺序一翻，linked worktree 顶层就掉出 slice，
  `quay driver start` 会接受一个 worktree）。这是硬规则 5b 的清扫面 —— scan 点名 2 个文件、该假设实有 3 处。
  现改调 `isLinkedWorktreeRoot`，随之删掉不再使用的 `execFileSync` import。
- `plugin/scripts/repo-root.ts`：实现不动（它本来就是序无关的那一半）；文档补 ⛔ MIRROR 注记 ——
  同一推导、两侧**不能共享实现**（该文件会被 lay 进 CONSUMER 工作区
  `packages/quay/src/init/provider-maintenance.ts`，那里没有 `packages/quay/src` 树，必须保持 standalone），
  故「改一处必须改两处」写进两侧文档。
- `plugin/test/repo-root.test.mjs`：把这对镜像**钉死** —— 同一组夹具、两个实现、同一答案；并把**已退役**的
  `worktrees[0]` 臂放进同一条测试，在翻转 `worktree list` 顺序的 git shim 下跑，作为**负控**
  （它在翻转下返回 null / 指错根）⇒ 新断言可以真的变红，而不是复述实现。

## Evidence
- 载体（finding 原文，逐字）：`.quay/routine-findings.jsonl:4749` ——
  `"findingId":"main-checkout-root-two-algorithms"`,`"dupKind":"same-symbol-multi-file"`,
  `"verdict":"divergent-implementation"`,`"suggestedAction":"merge"`。
- 可假判据（位置判定，非关键词）：`grep -c '"worktree"' <file>`（git argv 字面量）——
  `packages/quay/src/core/plugin-root.ts` HEAD~1 blob **1** → HEAD blob **0**；
  `packages/quay/src/driver-control.ts` HEAD~1 **1** → HEAD **0**。同一谓词对已知为真的样本（旧 blob）命中 ⇒ 零不是仪器坏。
- 清扫（硬规则 5b）：`grep -rn "worktrees\[0\]\|worktrees\.slice(1)" packages plugin scripts experiments`
  ⇒ 9 命中，**生产推导 0 处**（2 条描述已退役形态的文档注释、3 条测试负控、4 个叫 `worktrees` 的无关局部变量）。
- 镜像钉死：`node --experimental-strip-types --test plugin/test/repo-root.test.mjs` ⇒ tests 6 / pass 6，
  其中 `MIRROR — Core's mainCheckoutRoot and this file's agree on ONE set of fixtures` 与
  `MIRROR — Core's derivation is order-independent; the RETIRED first-entry arm fails under a flipped list`。
- 回归面：`packages/quay/test/plugin-root.test.mjs` 22/22 通过（含 `mainCheckoutRoot() detects inside a
  linked worktree, null for the main checkout` 与 AC4 path ② worktree→主检出重定位）；
  `packages/quay/test/driver-control.test.mjs` 3/3；`npx tsc -p packages/quay/tsconfig.json --noEmit` rc=0。
- 复发面：两侧现在是**同一推导**，且由镜像测试机械钉住；`concept_recurs_after_merge` 的终判归下一轮 routine 读数。

## Dark axis
- 该轴仍暗,理由:本刀只换 git 调用形态（`worktree list` → `rev-parse --git-common-dir/--git-dir`），不改任何包/模块依赖边（Core 未新增 import，删掉的是已存在的 node 内置 import），本轮未重建 archguard 图，无可支付的 L_D/L_G 读数。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `main-checkout-root-two-algorithms`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797348992009`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/core/plugin-root.ts`
- `packages/quay/src/driver-control.ts`
- `plugin/scripts/repo-root.ts`
- `plugin/test/repo-root.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-main-checkout-root-two-algorithms.md`
