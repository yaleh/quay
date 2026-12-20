---
id: gap-profiles-upgrade-roles
title: 已有 workspace 的 profiles 必须能 comment-preserving 地升级出新 role，缺 role 时 fail-closed
status: ready
labels:
  - gap
parent: null
children: []
extra:
  goal: GOAL-923
  schema: execution
depends_on:
  - gap-semantic-report-roles-carrier
goal_ac: AC-1018
---
## Proposal

GOAL-923 S5：`quay init` 对 `.quay/profiles.yml` 是 create-if-absent（`init.ts:1977`），已有 workspace 不会自动获得 `semantic-extractor` / `report-synthesizer`。本任务提供 comment-preserving 的 profiles upgrade，缺失 role 时 fail-closed 并点名 upgrade 命令，不静默回退到 `worker-default`。至少迁移 quay 自身、plantuml-js、meta-cc、archguard、claudecodeui 这些已知消费者。

## Plan

1. 在 `quay init` 的 upgrade 路径（或新增 `quay profiles upgrade`）中，对已有 `.quay/profiles.yml` 补齐缺失的 `llm-default` / `semantic-extractor` / `report-synthesizer`，保留用户已有 launcher/model/env/注释；重复执行幂等。
2. `launchArgv` 缺 role 的错误信息点名 upgrade 命令；`profiles-role-coverage-check` 对已有 workspace 可运行并报出缺失 role。
3. 新增 `plugin/test/profiles-upgrade-roles.test.mjs`：旧 carrier → upgrade → 两 role 存在且用户值未变；缺 role 的 workspace fail-closed；幂等。
4. 迁移 quay、plantuml-js、meta-cc、archguard、claudecodeui 的 `.quay/profiles.yml`；迁移前后用 coverage checker 与 `launchArgv` 解析各做一次读数。
5. 不改变任何现有 role 的 model/env；新 role 继承该 workspace 现有 `llm-default`（或 `worker-default`）的 launcher/model。

## Acceptance Criteria

- [ ] `node --test plugin/test/profiles-upgrade-roles.test.mjs` exit 0；测试断言 upgrade 后两个 role 存在、用户已有 launcher/model/env 未变、重复执行幂等、缺 role 时 fail-closed 且错误点名 upgrade。
- [ ] `node --experimental-strip-types plugin/scripts/profiles-role-coverage-check.ts --check --carrier <migrated-carrier> --json` 对每个已迁移消费者 exit 0。

## DoD

- [ ] quay、plantuml-js、meta-cc、archguard、claudecodeui 的 `.quay/profiles.yml` 都含两个 role；`launchArgv("semantic-extractor")` / `launchArgv("report-synthesizer")` 均可解析。
- [ ] 一个未迁移的 fixture workspace 得到具名 fail-closed 错误，不静默回退。
- [ ] upgrade 前后现有 role 的 model/env 逐字不变；零真实模型调用。

## Touches

- packages/quay/src/init.ts
- packages/quay/src/cli/help.ts
- plugin/scripts/profiles-role-coverage-check.ts
- .quay/profiles.yml
- plugin/.quay/profiles.yml
- plugin/test/profiles-upgrade-roles.test.mjs
- tasks/gap-profiles-upgrade-roles.md