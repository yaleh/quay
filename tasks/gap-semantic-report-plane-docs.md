---
id: gap-semantic-report-plane-docs
title: 补齐 semantic/report 两平面的 help、profiles 注释与 docs 正本指针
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
  - gap-semantic-extractor-role
  - gap-report-synthesizer-role
  - gap-model-batch-inventory
  - gap-report-promotion-single-rule
  - gap-profiles-upgrade-roles
  - gap-semantic-coldstart-plane-provenance
goal_ac: AC-1016
---
## Proposal

GOAL-923 S6：角色分离后需要一份可读的文档面，让 operator 知道 `semantic-extractor` / `report-synthesizer` 的定位、`semantic status` / `report status` / `driver status --all` 的控制面关系，以及「Phase 1 不合并、不 raw LLM」的边界。本任务只更新 help、profiles 注释与 `docs/references/`，⛔ 不把清单复制进 `CLAUDE.md`（该文件只放指针）。

## Plan

1. 更新 `packages/quay/src/cli/help.ts`：`quay semantic` 与 `quay report` 的帮助文本点名 `semantic-extractor` / `report-synthesizer`；`quay driver status --all` 说明 semantic/report 只读投影。
2. 更新 `plugin/.quay/profiles.yml` 与 `packages/quay/src/init.ts` 的注释：解释 `llm-default` 是 batch job profile，不是任务执行 profile；说明 Phase 1 不合并/不 raw。
3. 新增 `docs/references/semantic-report-planes.md`：两平面的 job/role/载体/控制面/晋升规则；引用正本文件，不复制命令清单。
4. 若新增 plugin script 需要声明，更新 `plugin/scripts/capability-catalog-declarations.json`；包内模块不需要。
5. ⛔ 不修改 `CLAUDE.md` 的清单；如必须加一句，只加指针。

## Acceptance Criteria

- [ ] `node -e "const fs=require('fs');const h=fs.readFileSync('packages/quay/src/cli/help.ts','utf8');for(const s of ['semantic status','report status','semantic-extractor','report-synthesizer'])if(!h.includes(s)){console.error('missing '+s);process.exit(1)}"` exit 0。
- [ ] `node -e "const fs=require('fs');const d=fs.readFileSync('docs/references/semantic-report-planes.md','utf8');for(const s of ['semantic-extractor','report-synthesizer','semantic status','report status'])if(!d.includes(s)){console.error('missing '+s);process.exit(1)}"` exit 0。

## DoD

- [ ] help、profiles 注释、`docs/references/semantic-report-planes.md` 三处都说明两个 job role 与控制面；没有把清单复制进 CLAUDE.md。
- [ ] 文档中的路径/命令都能在仓库里解析；没有与代码矛盾的 role 名。
- [ ] 不改变生产行为；不新增 driver kind；不引入 raw LLM。

## Touches

- packages/quay/src/cli/help.ts
- packages/quay/src/init.ts
- plugin/.quay/profiles.yml
- docs/references/semantic-report-planes.md
- plugin/scripts/capability-catalog-declarations.json
- tasks/gap-semantic-report-plane-docs.md

## Blocker

**2026-12-21T13:56:26.791Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: .quay/profiles.yml moved. [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/quay-init-characterization.test.mjs,plugin/test/quay-init-characterization.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：0e311576-bc95-45da-94d5-b203e7909a25
