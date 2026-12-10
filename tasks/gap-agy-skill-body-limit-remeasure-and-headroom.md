---
id: gap-agy-skill-body-limit-remeasure-and-headroom
title: agy 24KB 上限按当前版本重测，并给 init/quay-file-task 留出可读余量（测不到即 not-evaluated）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

`plugin/hosts.json:178` 把 agy 的技能正文上限写成 `24000`，其 `skillBodyLimitWhy` 注明实测于 agy 1.5.22；当前安装的 agy 是 `1.5.27`（2026-12-10 `agy --version`）。同日 `wc -c` 读数：`plugin/skills/init/SKILL.md` = `23999` B，`plugin/skills/quay-file-task/SKILL.md` = `22363` B——`init` 只剩 1 B 余量，任何正文增补都会让 agy 静默截断。`plugin/scripts/agy-compat-probe.ts:65` 仍把 24000 当常量。

本任务把上限从“某版本的一次测量”变成“当前版本的读数 + 每技能余量”，并在不引入新的任意阈值的前提下，把 `init` 与 `quay-file-task` 的正文压到有余量的位置。

**人裁定约束（2026-12-10，逐字执行）**：drivers 仅使用 Claude Code 执行任务；agy / codex 只调用 MCP 进行任务管理。本任务只改技能正文/探针/安装校验，不新增执行面。

**交付关键性说明**：本任务不带 `delivery-critical` 标签、不写 `goal_ac`；当前没有覆盖该保证的活动 goal，不伪造 `goal_ac` 指向 achieved/retired AC。

## Plan

1. 扩展 `plugin/scripts/agy-compat-probe.ts`：输出 `checks.skillBodyLimit = {limitBytes, measuredOn, perSkill:[{name, bytes, headroomBytes}]}`。用受控 24000/24001 B fixture 读 agy 自己的 loader/validator 记录；若当前版本无法测出上限，必须显式 `not-evaluated`，**不得**把 `hosts.json` 的旧常量当成新测量结果。
2. 若 1.5.27 的实测值与 24000 不同，更新 `plugin/hosts.json` 的 `skillBodyLimitBytes` 与 `skillBodyLimitWhy`（带版本与日期）。
3. 把 `plugin/skills/init/SKILL.md` 中仍在正文的一次性说明继续迁到 `plugin/skills/init/references/`（优先并入现有 `host-install.md` / `spec-declaration.md` / `loop-fan-in-keys.md`，不新建重复文件）；正文只留指针。对 `plugin/skills/quay-file-task/SKILL.md` 同样处理，必要时新建一个 references 文件并在 Touches 里点名。
4. `plugin/scripts/agy-plugin-install.sh --verify` 增加断言：每个被正文引用的 reference 文件在安装包内存在；缺失时点名该文件并非零。
5. 测试：`agy-compat-probe` 的输出形状；24001 B 负臂仍红；上限不可测时 `not-evaluated`。
6. 不把“90%”之类的新阈值写成门；余量只作为读数输出。

## AC

- [ ] `agy-compat-probe --json` 报告 `limitBytes` / `measuredOn` / 每技能 `bytes` 与 `headroomBytes`；上限不可测时该 check 为 `not-evaluated` 且 reason 非空，不得沿用旧常量报 passed。
- [ ] 改前/改后 `wc -c` 读数贴进任务证据；所有 portable 正文 ≤ 当前实测上限；`init` 的余量 > 0（余量本身是读数，不是新门）。
- [ ] `agy-plugin-install.sh --verify` 对已安装包逐项确认 references 存在；删掉一个 reference ⇒ 非零并点名。
- [ ] `node --experimental-strip-types plugin/scripts/host-parity-check.ts --json` 的 `agy.skillBodyLimit` 仍 passed。
- [ ] 没有新增 agy/Codex 执行面；MCP-only 不变。

## DoD

对当前安装的 agy 真机跑过 probe（不是只读 fixture），得到带版本/日期的上限或明确的 `not-evaluated`；`init` 与 `quay-file-task` 的正文读数低于上限且有余量；安装包 references 校验可复现。

## Touches

- tasks/gap-agy-skill-body-limit-remeasure-and-headroom.md
- plugin/scripts/agy-compat-probe.ts
- plugin/scripts/agy-plugin-install.sh
- plugin/scripts/host-parity-check.ts
- plugin/hosts.json
- plugin/skills/init/SKILL.md
- plugin/skills/init/references/host-install.md
- plugin/skills/init/references/spec-declaration.md
- plugin/skills/init/references/loop-fan-in-keys.md
- plugin/skills/quay-file-task/SKILL.md
- plugin/test/agy-stage1-adapter.test.mjs
- plugin/test/host-parity-check.test.mjs

## Dark axis (ADR-007)

- L_D: 不新增 `packages/` 模块依赖边；import-graph 读数在实施轮取。
- L_G: 不新增 package 边界/循环；archguard 读数在实施轮取。

## Rule compliance (delivery-critical / goal_ac)

不带 `delivery-critical`，不写 `goal_ac`：当前没有覆盖该保证的活动 goal AC；若 owner 升级为 delivery-critical，先立案/指向活动 goal AC。