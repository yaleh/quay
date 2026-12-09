---
id: gap-routine-architecture-analysis-god-package-kernel-domain-vs-primitives-mix
title: "architecture-analysis: kernel/ is a pure sink (zero cross-package
  imports; only node:* and yaml) yet carries two responsibilities; this routine
  flagged it 2026-11-01 ('split the tr"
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
kernel/ is a pure sink (zero cross-package imports; only node:* and yaml) yet carries two responsibilities; this routine flagged it 2026-11-01 ('split the transition/event state machine from low-level primitives') and 2026-11-04 ('relocate leaf utils that do not belong in the shared kernel') with no task ever filed, and the 2026-10-29 split only separated task-transition into siblings that remain inside kernel/

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1796827766906` · ts `2026-12-09T14:49:26.906Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`TASK_STATUS_EVENT_SCHEMA`、`decideTransition`、`CONTROL_STATE_REL`、`serveControlPlane`、`stripTrailingFullWidthAnnotation`、`GateConfig`
- 涉及文件：
- `packages/quay/src/kernel/task-status-events.ts:1`
- `packages/quay/src/kernel/task-transition.ts:173`
- `packages/quay/src/kernel/control-state.ts:1`
- `packages/quay/src/kernel/control-plane-http.ts:59`
- `packages/quay/src/kernel/touches-annotation.ts:1`
- `packages/quay/src/kernel/gate-run-options.ts:27`
- kind：`god-package`
- verdict：`confirmed (composition): god-package fanIn=102 / fanOut=73, 26 files / 95 entities / 3498 lines — 2249 lines of task-lifecycle+control-plane domain modules vs 818 lines of generic primitives`

## Requested action
audit and relocate task-status-events / task-transition / control-state / control-plane-http / touches-annotation / gate-run-options into a sibling domain package, leaving kernel/ as primitives; cycle-safe because kernel/ has zero outgoing cross-package imports, and the AC must keep the AC-916 directory-cycle guard 7/7 green and detect_cycles(package) at 0

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-09T14:49:26.906Z

## Disposition

**结论：已修掉（relocate 完成），并留一条可执行守卫防回退。** 承载：commit `f48d7cbac`（分支 `task/gap-routine-architecture-analysis-god-package-kernel-domain-vs-primitives-mix`）。

改动枚举：
- 6 个 domain 模块 `git mv` 出 `kernel/`，进兄弟包 `packages/quay/src/domain/`：`task-status-events.ts`、`task-transition.ts`、`control-state.ts`、`control-plane-http.ts`、`touches-annotation.ts`、`gate-run-options.ts`。
- 全部 importer 的说明符改指 `domain/`：产品层（`cli/`、`core/`、`gate/`、`serve/`、`observation/`）、provider（`packages/quay-native/src`）、机制层（`plugin/scripts/*`）、测试，以及 `docs/carrier-registry.json` 的 `owner` 字段。
- `kernel/` 只剩通用原语（`fs-path`、`file-lock`、`write-json-atomic`、`extract-section`、`regex-escape`、`shape-sections`、`task-shape-artifacts`、`glob-expand` 等）。
- 新守卫 `packages/quay/test/domain-layer.test.mjs`。

同 HEAD 读数（命令可复跑）：

- L_G archguard-runner --root .（六个 scope）: directoryCycleCount=0 entitySccCount=0 directoryCyclesEvaluated=true verdict=PASS exit=0
- L_D phase-declare --ld-reading（develop..HEAD numstat）: docLines=54 codeLines=770 ratio=0.0701 flagged=false verdict=PASS
- 目录级组合（口径：`packages/quay/src` + `plugin/scripts` + `packages/quay-native/src` + `scripts` 的跨目录 module import 边）：`kernel/` 20 files / 1404 lines，fanIn=64，fanOut=0（纯 sink，只剩原语）；`domain/` 6 files / 2114 lines，fanIn=36，fanOut=4（四条全部指向 kernel/：control-state→fs-path、control-state→write-json-atomic、task-status-events→file-lock、task-transition→file-lock）。
- `node --test packages/quay/test/directory-cycle.test.mjs` ⇒ 7/7 pass（AC-916 守卫：0 个目录级 SCC，instrumentFailure=false）。
- `node --experimental-strip-types plugin/scripts/import-graph-check.ts --root . --json` ⇒ evaluated=true, kernelChecked=true, kernelViolations=[], valueSccs=[], typeSccs=[], reverseEdges=[]。
- `node --test packages/quay/test/domain-layer.test.mjs` ⇒ 5/5 pass：P1 六个模块只在 `domain/`（逐模块枚举，漂回即点名）；P2 domain 只 import `domain/`、`kernel/`、裸说明符；P3 `kernel/` 不 import `domain/`（反向边会让两目录成 2 节点 SCC）；另有两条取假臂 + 一条 instrument-failure 臂（零 domain 边 ⇒ `evaluated:false`，⛔ 不伪装成「0 违规」）。

为什么判据能取假（不是自证）：任一模块搬回 `kernel/` ⇒ P1 红；`domain/` 里 `import "../gate/…"` ⇒ P2 红；`kernel/` 里 `import "../domain/…"` ⇒ P3 红，且 AC-916 守卫会报出 `kernel`+`domain` 的 SCC。两条取假臂各用一个合成 fixture 证明了它们会咬。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `god-package-kernel-domain-vs-primitives-mix`（routine `architecture-analysis`，runId `architecture-analysis-1796827766906`）所描述的问题被复核并处置 —— 已按 finding 的 `suggestedAction` 完成 6 模块搬迁，读数与守卫见 `## Disposition`
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— 选择「修掉」：目录级组合、L_G/L_D 读数、AC-916 7/7 与新守卫 5/5 均可复跑

## DoD
- [x] 上面的判据实跑通过 —— `directory-cycle.test.mjs` 7/7、`domain-layer.test.mjs` 5/5、`archguard-runner.ts` 六 scope 0 环、`import-graph-check.ts` kernelViolations=[]
- [x] ⛔ 探针只立案不执行：本任务由派发链（worker-driver → 本 worker）执行，例程未代跑

## Touches
- `docs/carrier-registry.json`
- `goals/AC-336-结构与范围护栏-kernel-task-transition-ts-提供-decidetransition-且-life.md`
- `goals/AC-339-archguard-前后可比-同一-archguard-构建对分叉点与当前-tip-并入后为合并提交的两侧-做单根分析.md`
- `goals/AC-353-结构护栏-kernel-gate-run-options-ts-持有-4-函数-2-类型单一定义-gate-config.md`
- `goals/AC-354-before-after-边数读数-可证伪负对照-root-gate-config-边数-1-0-gate-factor.md`
- `goals/AC-355-post-merge-生产验证-develop-尖端持有本刀全部结构改动-七个受影响测试文件回归全绿.md`
- `packages/quay-native/src/mcp-server.ts`
- `packages/quay-native/src/store.ts`
- `packages/quay-native/test/store.test.mjs`
- `packages/quay/src/cli/gate.ts`
- `packages/quay/src/cli/goal.ts`
- `packages/quay/src/cli/help.ts`
- `packages/quay/src/cli/task-log.ts`
- `packages/quay/src/core/acceptance-runner.ts`
- `packages/quay/src/core/goal-store-checks.ts`
- `packages/quay/src/core/goal-store-sweep.ts`
- `packages/quay/src/core/goal-store.ts`
- `packages/quay/src/domain/control-plane-http.ts`
- `packages/quay/src/domain/control-state.ts`
- `packages/quay/src/domain/gate-run-options.ts`
- `packages/quay/src/domain/task-status-events.ts`
- `packages/quay/src/domain/task-transition.ts`
- `packages/quay/src/domain/touches-annotation.ts`
- `packages/quay/src/gate/config/index.ts`
- `packages/quay/src/gate/config/loader.ts`
- `packages/quay/src/gate/config/types.ts`
- `packages/quay/src/gate/engine.ts`
- `packages/quay/src/gate/factories/goal.ts`
- `packages/quay/src/gate/factories/utils.ts`
- `packages/quay/src/gate/lifecycle.ts`
- `packages/quay/src/gate/registry.ts`
- `packages/quay/src/kernel/json-escape.ts`
- `packages/quay/src/kernel/load-avg.ts`
- `packages/quay/src/observation/blocking.ts`
- `packages/quay/src/serve/serve.ts`
- `packages/quay/test/architecture-boundaries.test.mjs`
- `packages/quay/test/domain-layer.test.mjs`
- `packages/quay/test/goal-criterion-timeout-resolution.test.mjs`
- `packages/quay/test/goal-gate-verdict-mapping.test.mjs`
- `packages/quay/test/kernel-pure-judges.test.mjs`
- `packages/quay/test/task-log.test.mjs`
- `packages/quay/test/task-status-events-abi.test.mjs`
- `packages/quay/test/task-transition.test.mjs`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/scripts/driver-filters.ts`
- `plugin/scripts/driver-shared.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/scripts/ls-mutation-reading.ts`
- `plugin/scripts/precommit-guard.ts`
- `plugin/scripts/ready-pool-check.ts`
- `plugin/scripts/serve-binding-literal-check.ts`
- `plugin/scripts/task-ops.ts`
- `plugin/scripts/task-schema.ts`
- `plugin/scripts/task-status-events-reconcile.ts`
- `plugin/scripts/touches-one-entry-one-path-check.ts`
- `plugin/scripts/touches-parser.ts`
- `plugin/scripts/touches-relax-tighten.ts`
- `plugin/scripts/verify-deliver-coldstart.sh`
- `plugin/scripts/worker-driver.ts`
- `plugin/scripts/worker-fan-in.ts`
- `plugin/test/branch-selfhost-probe.test.mjs`
- `plugin/test/carrier-registry-completeness.test.mjs`
- `plugin/test/driver-runtime-control-plane.test.mjs`
- `plugin/test/meta-driver-replay-corpus.test.mjs`
- `plugin/test/open-semantic-discovery-routine.test.mjs`
- `plugin/test/ownership-active-loop.test.mjs`
- `plugin/test/promotion-driver-s08.test.mjs`
- `plugin/test/ready-pool-check-transition-writes.test.mjs`
- `plugin/test/touches-parser-help-surface.test.mjs`
- `plugin/test/touches-parser-parity.test.mjs`
- `plugin/test/touches-parser-rules-a.test.mjs`
- `scripts/branch-selfhost-probe.mjs`
- `tasks/gap-routine-architecture-analysis-god-package-kernel-domain-vs-primitives-mix.md`

## Blocker

**2026-12-09T15:52:04.288Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: goal criterion(s) name a .ts path that no longer exists — locate the carrier by what it EXPORTS (or by the production surface), do not re-pin the old directory:
- run_id：wk-prod-anchor
- session_id：76d420ef-0f54-44de-b34c-f987959b316f