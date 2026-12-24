---
id: gap-routine-architecture-analysis-god-module-driver-runtime-regressed-6671-lines
title: "architecture-analysis: plugin/scripts/driver-runtime.ts measured 5262
  lines at its 2026-12-05 finding (commit 5f79c25c) and is 6671 now — +1532 net
  over 18 commits since that extra"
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
plugin/scripts/driver-runtime.ts measured 5262 lines at its 2026-12-05 finding (commit 5f79c25c) and is 6671 now — +1532 net over 18 commits since that extraction task closed on 2026-12-07 — with export statements 213→263 and self-labelled section banners 39→58, so accretion outpaces the six-way extraction that already landed (driver-kinds/driver-pid-files/driver-kernel-paths/driver-anchor-state/driver-carrier-readings/driver-version-readings); the new growth sits in the anchor unit-type/lifecycle and anchor loop-generation regions (banner dated 2026-12-16 at :2316, block :5399–6512) rather than in the earlier implicated clusters.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798113199398` · ts `2026-12-24T11:53:19.398Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-module-driver-runtime-regressed-6671-lines`
- 观测符号：`serveKindControlPlane`、`resolveKernelSibling`、`writeAnchorExitRecord`、`readAnchorLoopLifecycle`、`AnchorLoopLifecycleReading`
- 涉及文件：
- `plugin/scripts/driver-runtime.ts:1`
- `plugin/scripts/driver-runtime.ts:2409`
- `plugin/scripts/driver-runtime.ts:5399`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
Extract the accreted anchor loop-generation block (:5399–6512, ~1113 lines, incl. readAnchorLoopLifecycle/AnchorLoopLifecycleReading) into driver-anchor-loop.ts with re-export shims so the 47 importer files keep one import surface; re-run plugin/scripts/import-graph-check.ts and archguard-runner.ts before landing (AC: valueSccs=typeSccs=0 and wc -l back to ≤ the 5262-line baseline at filing). Do NOT move the memory-envelope block (:2409–2900) — :2464 and :3369 record that extracting it closes a new driver-runtime→probe value SCC.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-module-driver-runtime-regressed-6671-lines` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-24T11:53:19.398Z

## Disposition（已修掉，不是「已注意到」）
请求的抽取已按 Requested action 落盘，⛔ 不是改写判据或记一条观察：

- `plugin/scripts/driver-runtime.ts`：**6671 → 4977 行**（≤ 立案基线 5262）。
- 新增三个叶子模块（逐字搬迁，硬规则 5b）：
  - `driver-anchor-loop.ts`：anchor.log 的逐 kind **循环代次**读侧（`readAnchorLoopLifecycle` / `readAnchorLoopEventsSince` / `readAnchorLoopDelta` / `anchorLoopStoppedSince` / `AnchorLoopLifecycleReading`）+ 遗留 supervisor/driver pair 拆除（`stopLegacyPair` / `legacyCarrierPids` / `rmCarrierUnlessForeignLive`）+ anchor 路径的 `stopKindViaAnchor` / `stopKind` / `drainKind` / `resumeKind` / `awaitAnchorLoopRestart` + 共用的 `requireFastActivationSafety`。
  - `driver-state-readings.ts`：`aliveness()` / 轮心跳三态 / 期望态与停机记录 / `.quay/anchor.json` 读侧 / `driverPidIsReadinessMarker` / `ts`（生命周期动词消费的读数原语）。
  - `driver-source-watch.ts`：被监视源码 import 闭包 + `/proc` 启动时刻 + supervisor 陈旧判定三态。
- `driver-runtime.ts` 保留**单一导入面**：三个模块的名字全部经它的 import + 再导出暴露，既有 47 个 import 文件与 driver-runtime 测试分片/harness 未改（唯一例外是下一条：一处**源码位置断言**必须跟实现走）。
- **位置判定的判据跟实现走（2026-12-24 二次落地补）**：`plugin/test/driver-runtime-s10.test.mjs` 的 AC3 是**源码位置**断言，原先把文件名钉死在 `driver-runtime.ts` 里的 `const loopStopped = (): boolean => { … readAnchorLoopDelta(root, kind, lifecycleStart)`；`stopKindViaAnchor`（含该判停函数）搬进 `driver-anchor-loop.ts` 后该断言**恒假**——这正是上一轮 fan-in 全量 suite 的未落地原因（AssertionError，判词「改后：stop 的确认路径必须调用新判据 readAnchorLoopDelta」）。改法不是放宽判据，而是让它**当场推导宿主模块**：枚举候选 `driver-anchor-loop.ts` / `driver-runtime.ts`，断言定义 `stopKindViaAnchor` 的模块恰好一个（硬规则 3，⛔ 布尔化的存在性检查），在该宿主上判「新判据在位 ∧ 旧 aliveness-only wait 清零」；另补一条「`driver-runtime.ts` 仍原样再导出 `readAnchorLoopDelta` / `anchorLoopStoppedSince`」守住单一导入面。⛔ 不把新文件名钉进判据（硬规则 4c：否则下一次模块搬家复现同一恒假）。负控制（改前原文 `PRE_FIX_STOP_WAIT` 必须命中谓词）原样保留。
- ⛔ **未移动**内存包络块（:2409–2900，含 sharedHostCeilingBytes / listSharedHostScopes）；`startKind` / `startKindViaAnchor` 留在 driver-runtime（它们依赖 `spawnAnchor` / `runEnvironmentSmoke` / `kernelSelfPath`，其闭包与内存包络/启动面焊在一起 ⇒ 搬动会产生新回边，这正是 Requested action 禁止的形态）。
- 新脚本已按仓库规矩登记在 `plugin/scripts/capability-catalog-declarations.json`（QUESTION / CADENCE / INVALIDATION / LAST_REAFFIRMED / MATCHING / CONSUMER）。

## Evidence（本轮实跑读数）
- **2026-12-24 二次落地（s10 重锚后、merge develop 后重跑）**：
  - `plugin/test/driver-runtime-s10.test.mjs` 单文件：改前 AC3 红（`AssertionError: 改后：stop 的确认路径必须调用新判据 readAnchorLoopDelta（明写在位置判定的对象里）`，actual=driver-runtime.ts 全文 ⇒ 判据钉死的对象里已无该调用点）；改后 `node --test` **10 pass / 0 fail**，AC3 判据在 `driver-anchor-loop.ts:658-659` 命中且负控制仍命中改前原文。
  - 分支内 `scripts/test.sh --for-task gap-routine-architecture-analysis-god-module-driver-runtime-regressed-6671-lines --allow-thin`（Touches 已含该 test 文件、已 merge develop）：**EXIT=0**，`tests 298 / pass 298 / fail 0`（比薄选择的 288 多出的 10 条正是 s10 —— 该文件确实被 scoped 门选中并跑绿）；`test-selection-thin … resolved tests for 1/7 Touches entries (0.14)`；早门 `import-graph-check` PASS（`valueSccs=0 typeSccs=0 reverseEdges=0`，files=797 edges=2583）；delta `registry-bare-filename-scan` PASS（scanned=5 refs=0，none in dead set，after=15）。
  - `anti-drift-touches-check --task <id> --worktree <wt> --merge-target develop`：**ANTI-DRIFT OK — 6 actual file(s), all within declared Touches (7 glob(s))**。
  - `scoped-gate cache`：由 `worker-driver.ts --write-scoped-gate-cache --task <id> --develop-sha <landing develop tip>` 机械写入（键 = `task\tdevelopSha`，只缓存绿 verdict）。
- 首轮读数（抽取本体，仍有效）：`wc -l`：`driver-runtime.ts 4977`、`driver-anchor-loop.ts 817`、`driver-state-readings.ts 722`、`driver-source-watch.ts 337`；`archguard-runner.ts --root .` PASS（六 scope `evaluated=true`、`entitySccCount=0`、`directoryCycleCount=0`）；`driver-anchor*` / `driver-runtime-s0*` / `driver-cli` / `driver-config` 等驱动测试族 EXIT=0。
- 轴读数（ADR-007）：
- L_D archguard: entitySccCount=0, directoryCycleCount=0; importGraph valueSccs=0, typeSccs=0
- L_G god-module: driver-runtime-lines=4977

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `god-module-driver-runtime-regressed-6671-lines`（routine `architecture-analysis`，runId `architecture-analysis-1798113199398`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/driver-runtime.ts`
- `plugin/scripts/driver-anchor-loop.ts`
- `plugin/scripts/driver-state-readings.ts`
- `plugin/scripts/driver-source-watch.ts`
- `plugin/test/driver-runtime-s10.test.mjs`
- `plugin/scripts/capability-catalog-declarations.json`
- `tasks/gap-routine-architecture-analysis-god-module-driver-runtime-regressed-6671-lines.md`
