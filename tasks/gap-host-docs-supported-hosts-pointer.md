---
id: gap-host-docs-supported-hosts-pointer
title: README/plugin README/init 安装参考补齐 supported-hosts 指针（不复制 recipe）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

`AGENTS.md:45-71` 覆盖 agy/Codex，但对外文档没有：实测 2026-12-10 `grep -i 'agy' README.md plugin/README.md` 为 0 命中；`plugin/skills/init/references/host-install.md` 130 行中 agy/codex 命中 0。新指南已落在 `docs/references/host-onboarding-new-coding-agent.md` 并由 `docs/README.md` 索引，但 README 与 init 安装参考没有指针，读者找不到它。

本任务只加**指针**，不复制安装 recipe：唯一声明仍是 `plugin/hosts.json`，安装命令的正本仍是 `printInstallSteps` 与各宿主 selfcheck。指针检查必须三值：目标文件不可读时 `not-evaluated`，目标存在但指针缺失时 failed，三者齐全时 passed。

**人裁定约束（2026-12-10，逐字执行）**：drivers 仅使用 Claude Code 执行任务；agy / codex 只调用 MCP 进行任务管理。本任务不改宿主角色。

**交付关键性说明**：本任务不带 `delivery-critical` 标签、不写 `goal_ac`；当前没有覆盖该保证的活动 goal，不伪造 `goal_ac`。

## Plan

1. `README.md` 与 `plugin/README.md` 各加一个简短的 “Supported hosts” 指针段：指向 `plugin/hosts.json`、`AGENTS.md`、`docs/references/host-onboarding-new-coding-agent.md`；不写安装命令。
2. `plugin/skills/init/references/host-install.md` 顶部加一行指针到新指南，并说明安装命令的正本仍是 `printInstallSteps` 与各宿主 selfcheck。
3. 在 `plugin/scripts/host-parity-check.ts` 增加 `docs.supportedHostPointers`：读取四个文档（README、plugin/README、init 参考、指南）；三个指针齐全且目标可读 ⇒ passed；目标存在但指针缺失 ⇒ failed 并点名缺哪一处；任一目标不可读 ⇒ `not-evaluated`（detail 点名文件）。
4. `plugin/test/host-parity-check.test.mjs` 加三臂：指针齐全绿、删一处指针红、删/改名目标文件 ⇒ `not-evaluated`；恢复 ⇒ 绿。
5. 不把 recipe 复制进 README；不新增第二个 supported-host 清单。

## AC

- [x] `README.md`、`plugin/README.md`、`plugin/skills/init/references/host-install.md` 均含指向新指南的指针；三处都不复制宿主安装命令。
- [x] `host-parity-check --json` 新增 `docs.supportedHostPointers`：齐全 ⇒ passed；缺指针 ⇒ failed 且点名文件；目标不可读 ⇒ `not-evaluated` 且点名文件。
- [x] 负臂：删一处指针 ⇒ failed；删除/改名指南或 README ⇒ `not-evaluated`；恢复后回到 passed。三态不得合并成布尔。
- [x] `node --test plugin/test/host-parity-check.test.mjs` 全绿；`host-parity-check` 仍 `@static-tier always`。
- [x] 不改 `packages/`，不新增宿主执行面；Claude Code 仍是唯一 driver/执行宿主。

## DoD

三处指针在真实文件里可读；`host-parity-check` 的三态在真实树与负臂上都能复现；没有复制 recipe。只加一个永远绿的字符串断言不算完成。

## Evidence

实施轮实测（worktree `/home/yale/work/quay-worktrees/gap-host-docs-supported-hosts-pointer`）：

- AC1（指针存在且无 recipe）：`grep -c 'docs/references/host-onboarding-new-coding-agent.md'` ⇒ `README.md`=1、`plugin/README.md`=1、`plugin/skills/init/references/host-install.md`=1。新增行内的命令/代码围栏行数 = 0（对这三个文档跑 `git show HEAD --unified=0 | grep '^+' | grep -cE` 谓词匹配 `` ``` `` 或 `claude|agy|codex|npm` 的 `plugin|mcp|install|add` 命令位置）。
- AC2（三态读数在真实树）：`node --no-warnings --experimental-strip-types plugin/scripts/host-parity-check.ts` ⇒ `PASS docs.supportedHostPointers: 3/3 docs point at docs/references/host-onboarding-new-coding-agent.md, which is readable`，exit 0。
- AC3（负臂，`node --test plugin/test/host-parity-check.test.mjs` 15/15 pass）：删 `plugin/README.md` 的指针 ⇒ `failed`，detail `1/3 docs carry no pointer to …: plugin/README.md`，exit 1，恢复 ⇒ passed；删指南 ⇒ `not-evaluated`，detail `cannot read 4/4 doc(s): docs/references/…`，exit 3；改名 README ⇒ `not-evaluated` 且点名 README.md；两处恢复 ⇒ passed。同一机件的 mutation case `bash plugin/scripts/checker-mutation-cases/host-parity-check.sh <tmpdir>` ⇒ exit 0（新增 arm 5：指针缺失 ⇒ exit 1 且 `docs.supportedHostPointers` FAIL 并点名 carrier；arm 6：指南缺失 ⇒ exit 3 且 NOT-EVALUATED；两者 RESTORE 后回绿）。
- AC4（门与层级）：上述测试全绿；`parseStaticCheckRegistry(runner-static-gate.ts)` 读得 `host-parity-check` ⇒ `tier=always`（该文件自身的 "the static gate runs host-parity-check every round" 一条亦绿）。
- AC5（不动产品面）：`git diff --name-only develop...HEAD` 只含 7 个文件，无 `packages/`；无新增宿主执行面或角色。
- 连带改动（同一机件的 fixture）：`plugin/scripts/checker-mutation-cases/host-parity-check.sh` 的 fixture 必须补四个文档与两个负臂，否则该 mutation case 的 baseline 会因新检查 `not-evaluated` 而恒红（ALWAYS-RED）——fixture 的可移植集因此补了 `init`（真实 `hosts.json` 亦声明 init 为 portable），计数断言随之为 2/3。

## Touches

- tasks/gap-host-docs-supported-hosts-pointer.md
- README.md
- plugin/README.md
- plugin/skills/init/references/host-install.md
- docs/README.md
- docs/references/host-onboarding-new-coding-agent.md
- plugin/scripts/host-parity-check.ts
- plugin/test/host-parity-check.test.mjs
- plugin/scripts/checker-mutation-cases/host-parity-check.sh

## Dark axis (ADR-007)

- L_D import-graph（worktree 实测，`plugin/scripts/import-graph-check.ts --json`）: valueSccs=0, typeSccs=0, reverseEdges=0, kernelViolations=0, gateLayerViolations=0, verdict.ok=true。
- 该轴仍暗,理由:L_G 未在本树取得 archguard 读数——本 worktree 无 `.archguard` 索引，且 `packages/` 在本分支零改动（`git diff --name-only develop...HEAD` 不含 packages/），改动只在既有脚本内新增一个文档指针读取分支、不新增 import 或 package 边界。

## Rule compliance (delivery-critical / goal_ac)

不带 `delivery-critical`，不写 `goal_ac`：当前没有覆盖该保证的活动 goal AC；若 owner 升级为 delivery-critical，先立案/指向活动 goal AC。

## Blocker

**2026-12-10T05:41:45.143Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=ff: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-host-docs-supported-hosts-pointer.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: FF FAILED — ! [rejected]            task/gap-host-docs-supported-hosts-pointer -> develop (non-fast-forward); not a fast-forward. Retry record written (attempt 1). Return to 无锁段 step 1 (merge develop again — 必须 merge 不得 rebase, AC75), re-judge the delta (step 2) and re-run.
fan-in-ff-merge: measure ff_only_locked=false
- run_id：wk-prod-anchor
- session_id：7a5b51af-2d74-4336-aa89-29a6c232757c
