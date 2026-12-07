---
id: gap-host-skills-single-source
title: Codex 技能清单迁入 hosts.json 单一来源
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

Codex 的技能交付清单写在 plugin/codex-skills.json（include 12 + exclude 3 + 理由），agy 没有对应清单，Claude 也没有；三处各自演化。P0 已用 hosts.json 声明可移植集，但 codex-skills.json 仍是第二来源。本任务把它迁入 hosts.json，并让 builder/checker/测试只读单一来源。

## Plan

1. 把 codex-skills.json 的 include/exclude（含理由）并入 hosts.json 的 portableSkills/hostOnlySkills。
2. 更新 plugin/scripts/codex-plugin-package.ts 与 plugin/scripts/host-parity-check.ts 读 hosts.json。
3. 删除 plugin/codex-skills.json，更新所有读者与测试；不保留第二份清单。
4. 验证 builder 仍 fail-closed：include 源技能缺失、SKILL.md 无 description、exclude 与 include 同名、输出目录落在 artifact 内。

## AC

- [x] 仓内不存在第二份 include/exclude 清单（grep 判据 + 条数）；codex-skills.json 已删除或只剩非清单性注释。
  - 读数：`plugin/codex-skills.json` ABSENT；`grep -rln '"quay-init"' --include='*.json' .`（排除 tasks/ 历史、node_modules）⇒ 1 个文件 = `plugin/hosts.json`；顶层 `^  "include":` / `^  "exclude":` 声明键 0 命中；hosts.json = 12 portableSkills + 3 hostOnlySkills（各带理由）。
- [x] codex-plugin-package.ts build 产出 12 个包根技能；verify 对上述四类坏输入仍非零。
  - 读数：`build --artifact <synthetic artifact> --out <dir>` ⇒ `skills (12): quay-init quay-file-task quay-directive quay-task-operator execute loop-driver drivers quay-recover-dispatch extension-point-refactor quay-task-to-plan quay-native-methodology quay-webui-bootstrap-methodology`、`excluded (absent): cold-start manager routines`、EXIT=0；四类坏输入各有测例且 build/verify exit 1（include 源技能缺失 / SKILL.md 无 description / hostOnly 与 portable 同名 / `--out` 落在 artifact 内）。
- [x] host-parity-check 的 codex.skillsDeclaration 绿。
  - 读数：`node --experimental-strip-types plugin/scripts/host-parity-check.ts --json` ⇒ `codex.skillsDeclaration` state=passed（`hosts.codex.skills set="portable" packageRoot="skills"; include=12 portable package names; canonical plugin/skills partition 15/15`）。整份报告另有 3 条既有红（agy 交付/host mapping/24KB），归后续任务，不在本 AC。
- [x] 相关测试改为读 hosts.json，且断言 include 数等于 hosts.json 可移植数。
  - 读数：`codex-plugin-package.test.mjs` 11 tests / 10 pass / 1 named skip（QUAY_E2E_CODEX_ARTIFACT_DIR 未提供）；`host-parity-check.test.mjs` 8/8；`quay-recover-dispatch-contract.test.mjs` 7/7。断言 `INCLUDE.length === hosts.portableSkills.length` 位于 codex-plugin-package.test.mjs 的 AC1/AC4 测例。

## DoD

Codex 技能交付由 hosts.json 单一来源驱动；builder 与检查器无第二清单；测试绿。

- 读数（scoped gate）：`bash scripts/test.sh --for-task gap-host-skills-single-source --allow-thin` ⇒ EXIT=0，`tests 32 / pass 31 / fail 0 / skipped 1`（唯一 skip = QUAY_E2E_CODEX_ARTIFACT_DIR 未提供，具名前置，非绿）。
- 读数（anti-drift）：`anti-drift-touches-check.ts --task gap-host-skills-single-source --worktree <wt> --merge-target develop` ⇒ `ANTI-DRIFT OK: 12 actual file(s), all within declared Touches (13 glob(s))`，EXIT=0。

## Dark axis (ADR-007)

- L_D archguard: cycles=0, evaluated=true（package scope，snapshot 2026-12-07T05:54:36Z；本改动不新增 import 边——删除一份 JSON 清单、把两个既有读者指向另一份既有 JSON 声明）。

## Touches

- tasks/gap-host-skills-single-source.md
- plugin/hosts.json
- plugin/codex-skills.json
- plugin/scripts/codex-plugin-package.ts
- plugin/scripts/host-parity-check.ts
- plugin/scripts/capability-catalog-declarations.json
- plugin/scripts/publish-dist-branch.sh
- plugin/skills/loop-driver/SKILL.md
- plugin/skills/quay-task-to-plan/SKILL.md
- plugin/test/codex-plugin-package.test.mjs
- plugin/test/host-parity-check.test.mjs
- plugin/test/quay-recover-dispatch-contract.test.mjs
- plugin/test/helpers/codex-live-fixture.mjs
