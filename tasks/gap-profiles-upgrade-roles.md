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

- [x] `node --test plugin/test/profiles-upgrade-roles.test.mjs` exit 0；测试断言 upgrade 后两个 role 存在、用户已有 launcher/model/env 未变、重复执行幂等、缺 role 时 fail-closed 且错误点名 upgrade。
- [x] `node --experimental-strip-types plugin/scripts/profiles-role-coverage-check.ts --check --carrier <migrated-carrier> --json` 对每个已迁移消费者 exit 0。

## DoD

- [x] quay、plantuml-js、meta-cc、archguard、claudecodeui 的 `.quay/profiles.yml` 都含两个 role；`launchArgv("semantic-extractor")` / `launchArgv("report-synthesizer")` 均可解析。
- [x] 一个未迁移的 fixture workspace 得到具名 fail-closed 错误，不静默回退。
- [x] upgrade 前后现有 role 的 model/env 逐字不变；零真实模型调用。

## Touches

- packages/quay/src/init.ts
- packages/quay/src/cli/init.ts
- packages/quay/src/cli/help.ts
- packages/quay/src/core/profile-roles.ts
- plugin/scripts/profile-policy.ts
- plugin/scripts/profiles-role-coverage-check.ts
- plugin/test/profiles-upgrade-roles.test.mjs
- plugin/test/profiles-role-coverage-check.test.mjs
- .quay/profiles.yml
- plugin/.quay/profiles.yml
- tasks/gap-profiles-upgrade-roles.md

## Evidence

实现（机制，不是提醒）：`packages/quay/src/init.ts` 新增 comment-preserving carrier 升级
`upgradeProfilesContent` / `upgradeProfilesCarrier` —— 它只 ADD 缺失的 `llm-default`（逐字克隆该
workspace 自己的 `worker-default` 的 launcher/model/auth/env）与两个 batch-job role（前缀取自
现有 role 名），对原文做块末拼接而非 YAML round-trip，因此用户注释/取值逐字保留；carrier 形状
不可扩展时 fail-closed 点名原因且文件 byte-identical，绝不猜。写面挂在 `quay init` 的 closed-set
写路径上（create-if-absent 保留，仅当缺 role 时才追加），并新增窄入口 `quay init --profiles-only`
（不动 config/tasks/launch settings/branch model），使 LIVE consumer workspace 不必重跑整仓 init。

- AC1 读数：`node --test plugin/test/profiles-upgrade-roles.test.mjs` → tests 8 / pass 8 / fail 0，exit 0。
  含三个可达红：升级前 `launchArgv("semantic-extractor")` 必须 throw；空 role 键必须 refused；
  checker 的 `--carrier` 臂对旧 carrier 必须 exit 1。
- AC2 读数（命令原样，每个已迁移 carrier 各一次）：exit=0 ×5 ——
  `.quay/profiles.yml`（quay 自身）、plantuml-js、meta-cc、archguard、claudecodeui；
  每个 `carrierRoleCoverage[].missing == []`、`modelInvariantViolations == []`。
- DoD 读数：五个 carrier 的 `launchArgv` 两 role 均解析成功（名字分别为
  `quay-/plantuml-js-/meta-cc-/archguard-/claudecodeui-semantic-extractor|report-synthesizer`，
  launcher/model 分别为各 workspace 自己的 `worker-default` 取值）；migration diff 的删除/改写行数 = 0，
  二次执行 `--profiles-only` 输出 `unchanged (not rewritten)` 且文件 byte-identical。
- 未迁移 fixture 的 fail-closed 原文（实测）：
  `role not found: "semantic-extractor" — .quay/profiles.yml does not declare it. If this workspace predates the role, run quay init --profiles-only in the workspace root: it adds the missing roles while preserving every existing comment, launcher, model and env value.`
- 零真实模型调用：本次只读写 YAML 文本与 argv 解析，未 spawn 任何 launcher。

- L_G：该轴仍暗,理由:本 worktree 未建 .archguard 索引（.archguard/query 不存在），L_D/L_G 协作读数本轮未取；本任务只新增 carrier 升级路径与一个零依赖叶子常量，未改变模块依赖方向

## Blocker

**2026-12-20T07:05:43.735Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: AC-959: its goal_ac carrier task must be done for AC-967 [baseline A/B: HARD RED (changed-assertion) — the task's red set is NOT a subset of the develop baseline red set: added=- changed=plugin/test/throughput-ab.test.mjs]
- run_id：wk-prod-anchor
- session_id：dbcbe048-b1f7-4121-b796-b7c6dbcf94bf
