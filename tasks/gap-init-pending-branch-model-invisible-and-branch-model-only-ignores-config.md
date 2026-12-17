---
id: gap-init-pending-branch-model-invisible-and-branch-model-only-ignores-config
title: init 的 PENDING 分支模型对自动化消费者不可见（exit 0 + 摘要只说 Workspace ready），且
  --branch-model-only 不读 loop.doc_branch
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: plan
---
## Proposal

**可见性缺口（实测 2026-12-17，pitlane）**：onboarding 会话用 `quay init --root . --test-command 'npm test' > /tmp/pitlane-init.out 2>&1; tail -30 /tmp/pitlane-init.out` 消费输出。PENDING 与 remedy 位于输出第 8-12 行，`tail -30` 只看到结尾的 `Next steps` 与 `Workspace ready at: …`（`packages/quay/src/init.ts:2784 printNextSteps`），退出码为 0。于是「分支模型未建立」在自动化消费者眼里与成功同形；08:08:34 的首个外部提交把 PENDING 变成 VIOLATED，无人重判。

**修复入口缺口（0.38.0 差分实测）**：在 config 写入 `loop:` 下 `doc_branch: author` 的同一仓库上，`quay init --branch-model-only` 仍输出 `doc-branch-invariant: NOT-EVALUATED (reason: no-doc-branch-name)` 且分支不动；同一仓库跑完整 `quay init` 则 `[CREATED] doc-branch -> author` + `main checkout: develop -> author`。代码位置：`packages/quay/src/cli/init.ts:480,484` 传 `docBranchName ?? ""`，而完整路径使用唯一解析点 `resolveDocBranchName`（`packages/quay/src/init.ts:1964-1977`，flag > `loop.doc_branch` > 约定）。`plugin/scripts/quay-init.sh` 现在只是 exec `quay init` 的 38 行 shim，不再解析名字，所以 help 里「the shipped entry resolves … then its own default」对这条路径已不成立。

**非目标**：不改变 `--check-doc-branch` 的只读退出语义（pending/not-evaluated 继续 exit 0）；不在 init 时默认 auto-commit。

## Plan

1. 让 init 的结尾摘要报告分支模型状态：在 `printNextSteps` 的最终块（`Workspace ready at:` 附近）追加 `branch model: <STATE> — <remedy>`，仅在非 satisfied 时出现；satisfied 保持安静。状态与 token 复用 `checkDocBranchInvariant` / `formatDocBranchInvariantReport`，不新造判据。
2. 新增 `--require-branch-model`：`satisfied` exit 0；`pending`/`violated` exit 1；`not-evaluated` exit 2（无法判定不得与成功同形）；帮助与 `--check-doc-branch` 的说明分开写。
3. `--branch-model-only` 改用 `resolveDocBranchName(targetRoot, docBranchName)`，与完整 init 同一优先级；更新 `packages/quay/src/cli/help.ts` 与 `cli/init.ts` 的共享 prose，使「shipped entry resolves the name」对这条入口成立。
4. 测试覆盖两个 fixture（config 声明 `author`；config 声明自定义名）+ 撞名负控制 + 幂等 + `--check-doc-branch` 回归。

## Acceptance Criteria

- [ ] AC1 0 提交仓库、非交互 init：输出的结尾摘要块（`tail -30` 可见范围内）包含 `doc-branch-invariant: PENDING` 与可执行的 remedy 命令；`--require-branch-model` 在此状态 exit 1。
- [ ] AC2 已提交且主检出已在 doc 分支的仓库：结尾摘要不含 pending/violated remedy；`--require-branch-model` exit 0。
- [ ] AC3 负对照：`--check-doc-branch` 行为逐字不变——pending exit 0、violated exit 1、`--json` 字段不变。
- [ ] AC4 `--branch-model-only` 在不带 `--doc-branch-name` 时读取 `loop.doc_branch`：config 声明 `author` ⇒ 创建并切换到 author；config 声明另一个名字 ⇒ 创建并切换到那个名字。
- [ ] AC5 撞名：与 develop 无共同祖先的同名分支在不带 `--adopt-branch-model` 时仍被拒绝；带 adopt 时保留 backup ref 并重指（既有行为不回退）。
- [ ] AC6 幂等：同一仓库连续两次 `--branch-model-only`，第二次 no-op，分支与 HEAD SHA 不变。
- [ ] AC7 `node --test packages/quay/test/init.test.mjs` 与 `node --test packages/quay/test/branch-model.test.mjs` exit 0。
- [ ] AC8 全量 `scripts/test.sh` 绿——由 fan-in 自己那一次全量运行判定（待外部）

## Definition of Done

- 真实 before/after 读数：同一 0 提交 fixture 的 `tail -30` 两态（PENDING 可见 / satisfied 安静），以及 config 声明 `loop.doc_branch` 时两种入口（`--branch-model-only` 与完整 init）都创建并切换到同一分支。
- help 文案与代码一致；判定层仍不出现 `author` 字面量（`target-identity-literal-check` 通过）。
- `--check-doc-branch` 的只读语义有回归读数，不是「看起来没改」。
- worker 不跑全量 suite；由 fan-in 的那一次运行判定。

## Touches

- packages/quay/src/init.ts
- packages/quay/src/cli/init.ts
- packages/quay/src/cli/help.ts
- packages/quay/test/init.test.mjs
- packages/quay/test/branch-model.test.mjs
- plugin/test/quay-init.test.mjs
- plugin/test/init-upgrade-matrix.test.mjs
- tasks/gap-init-pending-branch-model-invisible-and-branch-model-only-ignores-config.md