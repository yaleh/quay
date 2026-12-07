---
id: gap-host-doctor-agy-canonical-skill-names
title: host-doctor 的 agy 技能名判据改用规范名（packageName 保持 Codex-only）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-host-contract-doctor-parity-p0
---
## Proposal

T6 实测：agy 1.5.25 的 plugin validate --strict 要求技能目录名等于 SKILL.md frontmatter name，所以 agy 包必须使用规范目录名 init，不能使用 Codex 的 packageName 改名 quay-init。host-parity-check 与 agy-compat-probe 已按规范名判定，但 host-doctor 的 agy 分支仍用 portableNames().map(packageName)，期望 quay-init；其测试 fixture 也把 PACKAGE_NAMES 建进 agy 目录，因此套件绿在 agy 不可能产生的布局上。T9 安装真实 agy 包后，doctor 会报 agy.skillsAvailable 缺 quay-init，即使 12 个规范技能都在。

## Plan

1. host-doctor.ts 的 agy 分支改用 portableNames()（规范 name）；packageName 保持 Codex-only，并加注释说明 agy strict validator 的约束。
2. host-doctor.test.mjs 的 agy fixture 改用 PORTABLE（规范名）；Codex fixture 继续用 PACKAGE_NAMES。
3. 加负臂：agy 安装目录只有 quay-init（Codex 改名）而没有 init 时，agy.skillsAvailable 必须红；规范名 fixture 必须绿，且红臂 detail 点名 init。
4. 运行 node --test plugin/test/host-doctor.test.mjs，并跑 host-parity-check 确认未回归。
5. 提交改动；更新任务 Evidence。

## AC

- [x] host-doctor.ts agy 分支用规范 name 判定；packageName 只出现在 Codex 分支。
- [x] host-doctor.test.mjs 的 agy fixture 安装规范名；新增负臂：只有 quay-init 的 agy 包判红，规范名包判绿，红臂 detail 点名 init。
- [x] node --test plugin/test/host-doctor.test.mjs 全绿（含新臂）。
- [x] node --experimental-strip-types plugin/scripts/host-parity-check.ts 仍 exit 0。
- [x] 合成 agy 安装（12 个规范技能）下 host-doctor --host agy 的 agy.skillsAvailable passed；missing 不再含 quay-init。

该轴仍暗，理由：本任务改动范围仅为 host-doctor 的 agy 技能名判据与其测试 fixture（host-doctor.ts / host-doctor.test.mjs），不触及 `packages/` 代码、模块依赖结构或目标闭包读数，L_D/L_G 轴对这类局部判据修正不提供信号。

## DoD

agy 的技能名判据在 doctor 与 parity checker 中一致为规范名；测试用 agy 真实布局（init）并钉住 quay-init 的负臂；doctor 在 T9 安装后能全绿。

## Evidence

- Commit d68f0ef10：host-doctor.ts 的 agy 分支改为 portableNames().sort()；packageName 只保留在 Codex 分支。host-doctor.test.mjs 的 agy fixture 改为规范 PORTABLE 名。
- node --test plugin/test/host-doctor.test.mjs → 11/11 pass，含新增负臂 "host-doctor: agy skills are judged by CANONICAL names — a quay-init-only package is red"（规范名 fixture 绿；PACKAGE_NAMES fixture 红且 detail 为 missing=["init"]）。
- node --experimental-strip-types plugin/scripts/host-parity-check.ts → COMPATIBLE, exit 0（16/16）。
- 当前机器 host-doctor --host agy --json 的 agy.skillsAvailable detail：quay skills visible=2 vs declared 12; missing=["drivers","execute","extension-point-refactor","init","loop-driver","quay-file-task","quay-native-methodology","quay-recover-dispatch","quay-task-to-plan","quay-webui-bootstrap-methodology"] —— 未安装插件导致的缺项（T9 处理）；错误的 quay-init 已不再出现，init 按规范名计入。
- 红臂 detail 断言：missing=["init"]（测试用 PACKAGE_NAMES 安装一个只有 quay-init、无 init 的 agy 包，doctor 判红并点名规范名 init）。

## Touches

- tasks/gap-host-doctor-agy-canonical-skill-names.md
- plugin/scripts/host-doctor.ts
- plugin/test/host-doctor.test.mjs