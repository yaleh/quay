---
id: gap-task-check-self-touch-single-verdict-landing
title: 落地并独立验收 fix/task-check-self-touch-single-verdict：self-touch 谓词收敛到单一
  domain 叶子，task_check 与 ready-pool 同判（分支落后 develop 65，worktree 缺 4 个预构建 dist）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**问题（2026-12-12 只读核实）**：另一会话已完成 self-touch 单一判决修复但**未 fan-in**：
- 分支 `fix/task-check-self-touch-single-verdict`，worktree `/home/yale/work/quay-worktrees/manual-task-check-self-touch`（clean，head `97f3bd0ac`）；实现提交 `0cf5aebc4`（11 文件：2 A + 9 M）。
- 未落地原因不是代码红：worktree 缺 4 个预构建产物（`packages/quay/dist/quay.js`、`packages/quay-native/dist/quay-native.js`、`plugin/vendor/quay/dist/quay.js`、`plugin/vendor/quay-native/dist/quay-native.js`）⇒ `scripts/test.sh` 在 `PREBUILT_DIST_MISSING` 退出（exit 3），测试未开始。
- 分支落后 develop（develop `640bfe3f4`，落后 65）。
⇒ 本条不重实现，只做**落地与独立验收**。

## Contract

measure self-touch-verdict = `node --test packages/quay-native/test/gate-self-touch.test.mjs` 等的 tests/pass/fail，以及 `task_check` / `ready-pool-check --json` 的 verdict
band self-touch-verdict = 缺 self-touch 的 body ⇒ 两处都非绿；含 `tasks/<id>.md` 的 body ⇒ 两处都绿
invariant single-verdict = self-touch 谓词只在 `packages/quay/src/domain/task-self-touch.ts` 定义一次，`store.check()` 与 `ready-pool-check` 都经它
invoke `node --test packages/quay-native/test/gate-self-touch.test.mjs`
control 去掉 body 里的 `tasks/<id>.md` self-touch ⇒ `task_check` 与 `ready-pool-check` 同时转红；恢复后同时转绿
resume n/a: 本任务不改 driver 生命周期或轮次续跑状态；失败按 fan-in 常规路径重派

## AC

- [x] AC1（构建前置）在任务 worktree 依次跑 `node packages/quay/scripts/build-dist.mjs`、`bash packages/quay-native/scripts/build-dist.sh`、`bash plugin/scripts/sync-vendor.sh --sync-dist`；四个产物逐个 `test -e` 通过并贴路径。
  - 证据（2026-12-12 本轮重跑）：三条命令 exit 0；`test -e` 全 PASS：`packages/quay/dist/quay.js`(2954696B, 23:18:25)、`packages/quay-native/dist/quay-native.js`(1659942B, 23:18:28)、`plugin/vendor/quay/dist/quay.js`(2954696B, 23:18:33)、`plugin/vendor/quay-native/dist/quay-native.js`(1659942B, 23:18:33)。
- [x] AC2（重放实现）任务分支从 develop 建出后 `cherry-pick 0cf5aebc4`（或等价重放），再 `git merge develop`；解决冲突后贴 `git rev-list --count develop..HEAD` 与 `HEAD..develop`（后者应为 0）。⛔ 不复用对方的 manual worktree。
  - 证据：worktree `/data/home/yale/work/quay-worktrees/gap-task-check-self-touch-single-verdict-landing`（branch `task/gap-task-check-self-touch-single-verdict-landing`，从 develop 建出）；实现等价重放为 `32411db89`（同 subject/author，11 文件，无冲突）。本轮 `git merge --no-edit develop` 无冲突完成（仅 `tasks/<id>.md`）。读数：`git rev-list --count develop..HEAD` = 7，`HEAD..develop` = 0。
- [x] AC3（独立复跑）贴出 quay-native / plugin / domain-kernel-arch 三组测试的 tests/pass/fail；`tsc -p packages/quay-native` 与 `-p packages/quay` 的 exit；`import-graph-check` 的 verdict.ok。
  - 证据（2026-12-12 本轮重跑，本 worktree 真实运行）：`node --test packages/quay-native/test/*.test.mjs` → tests 136 / pass 136 / fail 0；`node --test plugin/test/touches-*.test.mjs plugin/test/{anti-drift-touches-check,bare-dir-touches-check,self-touch-convention}.test.mjs` → tests 230 / pass 230 / fail 0；`node --test packages/quay/test/domain-layer.test.mjs packages/quay/test/kernel-*.test.mjs packages/quay/test/architecture-boundaries.test.mjs` → tests 66 / pass 66 / fail 0。`tsc -p packages/quay-native --noEmit` exit 0；`tsc -p packages/quay --noEmit` exit 0。`plugin/scripts/import-graph-check.ts` → `PASS — valueSccs=0 ≤ 0, typeSccs=0 ≤ 0, reverseEdges=0 ≤ 0 (headBaseline {"valueSccs":0,"typeSccs":0,"reverseEdges":0})`，exit 0（verdict.ok=true）。
- [x] AC4（正/负控制）同一份 body：缺 self-touch ⇒ `task_check` 红 + `ready-pool-check` 红；含 `tasks/<id>.md` ⇒ 两者绿。贴命令与读数。
  - 证据（2026-12-12 本轮，临时 workspace `/tmp/ac4-self-touch-ws-M2R2LN`，同一份 body 三臂）：**负臂**（body 无 `## Touches`）`quay-native task check AC4-MISSING --json` → `ok:false`, `reason:"self-touch-missing-c8: ## Touches section is missing; declare tasks/AC4-MISSING.md"`, exit 1；`ready-pool-check --root <ws> --targeted AC4-MISSING --json` → `selfTouchOk:false`, `eligible:false`, reason `self-touch: AC4-MISSING lacks its own tasks/AC4-MISSING.md in ## Touches (C8) — not promotable`。**正臂**（body 追加 `## Touches\n- tasks/AC4-OK.md`）`task check AC4-OK --json` → `ok:true`, reason `all required artifacts present; eligible to move to ready`, exit 0；`--targeted AC4-OK` → `selfTouchOk:true`, `eligible:true`。**恢复臂**（同一份 AC4-MISSING body 追加 `## Touches\n- tasks/AC4-MISSING.md`）→ `task check` `ok:true` exit 0；`--targeted AC4-MISSING` → `selfTouchOk:true`, `eligible:true`。⇒ 两处判决在三个臂上逐臂一致（缺 ⇒ 双红，含 ⇒ 双绿）。
- [x] AC5（门）`bash scripts/test.sh --for-task gap-task-check-self-touch-single-verdict-landing --allow-thin` exit 0；全量 suite 由机械 fan-in 验证。
  - 证据（2026-12-12 本轮，本 worktree 真实运行）：`bash scripts/test.sh --for-task gap-task-check-self-touch-single-verdict-landing --allow-thin` → exit 0，`ℹ tests 266 / pass 266 / fail 0`（`early-import-graph-check` PASS + 全部 scoped static checks 通过）；scoped-gate-cache 已写入（developSha `d996773905e3cda721ab28ca1f125a23535cc979`）。四个被补 fixture 的兄弟文件单独复跑亦全绿：`packages/quay/test/gate.test.mjs` 25/25、`acceptance.test.mjs` 36/36、`task-check.test.mjs` 1/1、`install-config-driven-e2e.test.mjs` 7/7。

## DoD

- AC1–AC5 全绿；机械 fan-in 把分支 ff 到 develop；改动只在 Touches。
- 读数来自本任务 worktree 的真实运行，⛔ 不复述对方会话的转述读数。

## Touches

- packages/quay/src/domain/task-self-touch.ts (new)
- packages/quay-native/test/gate-self-touch.test.mjs (new)
- packages/quay-native/src/store.ts
- packages/quay-native/src/mcp-server.ts
- plugin/scripts/touches-parser.ts
- plugin/scripts/touches-orthogonality-check.ts
- packages/quay-native/test/gate-checked-state.test.mjs
- packages/quay-native/test/gate-correctness.test.mjs
- packages/quay-native/test/gate-gameability.test.mjs
- packages/quay-native/test/gate-shape-dispatch.test.mjs
- packages/quay-native/test/live-a-longform-headings.test.mjs
- packages/quay/test/mcp-server.test.mjs
- plugin/test-isolation-violations.txt
- packages/quay/test/gate.test.mjs
- packages/quay/test/acceptance.test.mjs
- packages/quay/test/task-check.test.mjs
- packages/quay/test/install-config-driven-e2e.test.mjs
- tasks/gap-task-check-self-touch-single-verdict-landing.md

## Dark Axis

该轴仍暗,理由:本次只重放既有提交（谓词收敛到 domain 叶子），不新增反向依赖边，无独立 L_G 读数可采。

## Blocker

**2026-12-12T14:46:38.143Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: expected dod PASS exit 0; got 1, stdout=FAIL — self-touch-missing-c8: ## Touches section is missing; declare tasks/COMPLIANT.md [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=packages/quay/test/acceptance.test.mjs,packages/quay/test/gate.test.mjs,packages/quay/test/gate.test.mjs,packages/quay/test/gate.test.mjs,packages/quay/test/gate.test.mjs,packages/quay/test/task-check.test.mjs,packages/quay/test/install-config-driven-e2e.test.mjs changed=-]
- run_id：wk-prod-anchor
- 诊断（2026-12-12 本轮）：重放提交只更新了 5 个 fixture 文件，**同一缺陷的兄弟实例漏了 4 个**（硬规则 5b）。`store.check()` 收敛自 self-touch 谓词后，任何"必须 PASS dod 门"的 fixture body 都必须声明 `tasks/<id>.md`；上述 4 个文件的 COMPLIANT / PASS-1 / A4-* fixture 未补 ⇒ 门以 `self-touch-missing-c8` 红。本轮逐一补 `## Touches`（并用 `withSelfTouch(body, id)` 使失败归因仍落在各自的被测判据上），4 个文件重跑全绿。