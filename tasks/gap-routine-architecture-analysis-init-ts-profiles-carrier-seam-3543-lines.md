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

### 处置：已修（extract），判据逐条实测
- AC1 ✅ 10 个符号移入 `packages/quay/src/init/profiles-carrier.ts`，函数体逐字一致 —— `git show develop:packages/quay/src/init.ts | sed -n '1803,2265p'` 与新文件对应区间 `diff` 为空；`init.ts` 只保留 `export { … } from "./init/profiles-carrier.ts"` façade，消费者（`packages/quay/test/init.test.mjs`、`plugin/test/profiles-upgrade-roles.test.mjs`、`plugin/test/profiles-role-coverage-check.test.mjs`）无 import 改动。四个内部 helper（isPlainMapping / profilesUpgradeRefused / insertAtEndOfTopLevelMapping / renderIndentedMapping）仍为 private，包表面不变。
- AC1 附带：`writeFileAtomic` 移到叶子 `packages/quay/src/init/atomic-write.ts`（init.ts 改为 import），因为阶段模块不能回 import `../init.ts`（那会闭合 `.` ↔ `init` 目录环）。
- AC2 ✅ `wc -l packages/quay/src/init.ts` = 3079（< 3200）；移出 463 行 + 8 行 helper。
- AC3 ✅ `node --test packages/quay/test/directory-cycle.test.mjs packages/quay/test/architecture-boundaries.test.mjs` → 19 tests, 19 pass, 0 fail（含 arm 1 真树无未知 SCC、arm 4 guard↔criterion 一致）。
- AC4 ✅ 负控制落地为常驻臂 `packages/quay/test/profiles-carrier.test.mjs` A5：把 `deriveProfilesProjectName` 从 seam 贴回 centre 副本 ⇒ `auditSeam` 报 `center-declares:deriveProfilesProjectName`；同文件 A5b（注释/字符串提及不算声明）、A5c（seam import `../init.ts` 报红）、A5d（façade 漏一个符号报红）、A6（空 seam = evaluated:false，不是 0 violations）。该文件 8/8 pass。
- AC5 ✅ archguard `detect_cycles(scope=src, granularity=package)`（projectRoot=本任务 worktree）→ `{"granularity":"package","evaluated":true,"cycles":[],"maxScc":1}`；新增的目录边只有 `"" → init`（specifier `./init/atomic-write.ts` 与 `./init/profiles-carrier.ts`），无回边。
- 回归面：`packages/quay/test/init.test.mjs` 106/106 pass；`plugin/test/profiles-upgrade-roles.test.mjs` 8/8 pass；`plugin/test/profiles-role-coverage-check.test.mjs` 15/15 pass（该文件的 reachable-red fixture 改为改 seam 副本，因为 shipped template 的正本已移入 seam）；`tsc -p tsconfig.json --noEmit` exit 0。

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|init-ts-profiles-carrier-seam-3543-lines` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-20T11:45:30.334Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `init-ts-profiles-carrier-seam-3543-lines`（routine `architecture-analysis`，runId `architecture-analysis-1797767130334`）所描述的问题被复核并处置 —— 复核：finding 的四段行区与符号清单与树一致；处置：抽 seam（见 Requested action 下「处置：已修」）。commit `69c3bb1e9`。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— 已修；AC1–AC5 的读数与命令都在上面的逐条结果里，负控制（AC4）是常驻测试臂而非一次性叙述。

## DoD
- [x] 上面的判据实跑通过 —— AC1 diff 为空、AC2 3079<3200、AC3 19/19、AC4 负控制臂 pass 且能报红、AC5 archguard cycles=[]；附带 tsc exit 0 与三个消费者测试全绿。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 本任务的抽取与验证全部在 worker 派发链的 worktree 内执行，例程未执行任何修复。

## Touches
- `packages/quay/src/init.ts`
- `packages/quay/src/init/carrier-env.ts`
- `packages/quay/src/init/profiles-carrier.ts`
- `packages/quay/src/init/atomic-write.ts`
- `packages/quay/test/profiles-carrier.test.mjs`
- `plugin/test/profiles-role-coverage-check.test.mjs`
- `tasks/gap-routine-architecture-analysis-init-ts-profiles-carrier-seam-3543-lines.md`

## ADR-007 dark-axis record
- L_D archguard: packages/quay/src detect_cycles(scope=src, granularity=package) cycles=0 (evaluated=true, maxScc=1)
