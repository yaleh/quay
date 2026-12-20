---
id: gap-routine-architecture-analysis-init-ts-profiles-carrier-seam-3543-lines
title: "architecture-analysis: init.ts measures 3543 lines / 55 exports on HEAD
  01dbb7147 — +578 (+19.5%) over the 2965/50 the 2026-11-02 DIR-133 disposition
  cut it to; commit ad5902565 (G"
status: ready
labels:
  - gap
  - routine-filed
  - architecture-analysis
parent: null
children: []
extra: {}
---
## Finding
init.ts measures 3543 lines / 55 exports on HEAD 01dbb7147 — +578 (+19.5%) over the 2965/50 the 2026-11-02 DIR-133 disposition cut it to; commit ad5902565 (GOAL-923 S5) landed a self-contained YAML-carrier concern (+412/-7) at :1808-2240 plus a helper at :3114 that uses only node:fs/yaml/escapeRegExp and zero init-orchestration symbols, inside a file whose init/ subpackage already holds three extracted seams (carrier-env.ts, delivery-surface.ts, provider-maintenance.ts).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797767130334` · ts `2026-12-20T11:45:30.334Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|init-ts-profiles-carrier-seam-3543-lines`
- 观测符号：`upgradeProfilesCarrier`、`upgradeProfilesContent`、`renderIndentedMapping`、`insertAtEndOfTopLevelMapping`、`deriveProfilesProjectName`、`generateProfilesContent`、`profilesNamePrefix`、`isPlainMapping`、`profilesUpgradeRefused`、`ProfilesUpgradeReading`
- 涉及文件：
- `packages/quay/src/init.ts:1808`
- `packages/quay/src/init.ts:1984`
- `packages/quay/src/init.ts:2077`
- `packages/quay/src/init.ts:2220`
- `packages/quay/src/init.ts:3114`
- `packages/quay/src/init/carrier-env.ts`
- kind：`structural-drift`
- verdict：`confirmed`

## Requested action
extract packages/quay/src/init/profiles-carrier.ts (precedent init/carrier-env.ts), init.ts keeps a re-export facade; AC1 the 10 symbols move with identical bodies and no consumer edit; AC2 `wc -l packages/quay/src/init.ts` < 3200; AC3 directory-cycle.test.mjs + architecture-boundaries.test.mjs stay green (the 2026-11-02 attempt red-ed both via a root back-edge); AC4 negative control — paste one moved fn back into init.ts and a position criterion reds; AC5 archguard detect_cycles(package) inside packages/quay/src stays cycles=[].

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|init-ts-profiles-carrier-seam-3543-lines` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-20T11:45:30.334Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `init-ts-profiles-carrier-seam-3543-lines`（routine `architecture-analysis`，runId `architecture-analysis-1797767130334`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/init.ts`
- `packages/quay/src/init/carrier-env.ts`
- `tasks/gap-routine-architecture-analysis-init-ts-profiles-carrier-seam-3543-lines.md`