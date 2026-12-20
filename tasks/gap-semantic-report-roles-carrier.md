---
id: gap-semantic-report-roles-carrier
title: 新增 llm-default profile 与 semantic-extractor / report-synthesizer role，并让
  role coverage 看见常量 role
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-923
depends_on: []
goal_ac: AC-1013
---
## Proposal

GOAL-923 S1：新增 `llm-default` profile 与 `semantic-extractor` / `report-synthesizer` 两个 job role。当前 `profiles-role-coverage-check.ts:152` 只扫描 `launchArgv("…")` 字面量，而 `EXTRACTION_ROLE` / `REPORT_MODEL_ROLE` 是常量，新 role 会落在检查之外；shipped carrier 也可能漏掉它们而不红。本任务建立 role 名的单一来源，并让 shipped carrier、`quay init` 输出与 coverage checker 同时看到它们。Phase 1 不改模型：`llm-default` 的 launcher/model/DEFAULT_* 与目标 workspace 现有 `worker-default` 相同，行为应保持不变。

## Plan

1. 新增 `packages/quay/src/core/profile-roles.ts`，导出 `SEMANTIC_EXTRACTOR_ROLE = "semantic-extractor"`、`REPORT_SYNTHESIZER_ROLE = "report-synthesizer"` 与 `REQUESTED_PROFILE_ROLES`。
2. 在 `plugin/.quay/profiles.yml` 与 `packages/quay/src/init.ts` 的 `generateProfilesContent` 中加入 `llm-default` profile 与两个 role；保持两份字节一致；两个 role 只声明 `profile`/`name`，不新增权限。
3. 更新 `profiles-role-coverage-check.ts` 的 `requestedRoles()`：取「字面量扫描 ∪ `REQUESTED_PROFILE_ROLES`」，保留 A1/A2/A3 与反冗余报告。
4. 扩展 `plugin/test/profiles-role-coverage-check.test.mjs`：正臂两个 role 在 init 输出与 shipped carrier；负臂删掉任一 role 的模板声明会红；常量 role 必须被 checker 看见。
5. 不删除任何现有 role；不改任何 model/env 值；不新增 driver kind。

## Acceptance Criteria

- [ ] `node --test plugin/test/profiles-role-coverage-check.test.mjs` exit 0；测试断言 init 输出与 shipped carrier 都含 `semantic-extractor` / `report-synthesizer`，且删掉任一 role 的负臂会红。
- [ ] `node --experimental-strip-types plugin/scripts/profiles-role-coverage-check.ts --check --json` exit 0，输出里两个 role 同时在 requested 与 declared 集合中。
- [ ] `node -e "const fs=require('fs');const a=fs.readFileSync('plugin/.quay/profiles.yml','utf8');const b=fs.readFileSync('packages/quay/src/init.ts','utf8');if(!a.includes('semantic-extractor')||!a.includes('report-synthesizer')||!b.includes('semantic-extractor')||!b.includes('report-synthesizer'))process.exit(1)"` exit 0。

## DoD

- [ ] 真实 `quay init` 到一个临时目录，产出的 `.quay/profiles.yml` 含两个 role，且与 `plugin/.quay/profiles.yml` 字节一致（由测试断言）。
- [ ] coverage checker 的正臂与至少两个负臂（删 `semantic-extractor` / 删 `report-synthesizer`）都有读数；负臂 exit 1。
- [ ] 不删除任何现有 role，不改任何 model 值，不新增 driver kind。

## Touches

- packages/quay/src/core/profile-roles.ts
- packages/quay/src/init.ts
- plugin/.quay/profiles.yml
- plugin/scripts/profiles-role-coverage-check.ts
- plugin/test/profiles-role-coverage-check.test.mjs
- tasks/gap-semantic-report-roles-carrier.md