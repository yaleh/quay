---
id: gap-dispatch-gap-slot-to-dispatch
title: P0 DISPATCH-GAP：slot 释放→派发延迟、50s 轮询/分支/Touches 阻塞分解
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/dispatch-gap-profile.test.mjs
depends_on:
  - gap-exec-profile-72h-critical-path
goal_ac: AC-958
---
## Proposal

量出 worker 可用 slot 出现到 dispatch record 产生的真实延迟，并把时间分到 50s fallback 轮询、错误 branch/root、候选为空、依赖、Touches 重叠和 selector。这里的 slot 是任务派发槽，不是 AC69 的 suite flock 槽。

统一对照：窗口使用 UTC 且逐字记录起止；主指标只计通过完整验收并落到目标分支的任务，单位 accepted landed tasks/h。按 changed-lines（0–50 / 51–200 / >200）、Touches 数（1–3 / 4–8 / >8）和测试层级匹配复杂度。任何行为变更必须相对同复杂度基线使 tasks/h 点估计至少 +10%，bootstrap 95% CI 下界 >0；首次落地率下降不得超过 2 个百分点，worker rounds/task 的 P50/P95 不得增加 >5%，回归和人工干预每 landed task 均不得增加 >1 个百分点。未达到则结论必须为 maintain 且不得切换生产默认。

<!-- dedup-ref -->旧 gap-ac69-suite-slot-full-should-queue-not-wait 已 done，结论是 suite gap 中位 123.4s 且维持；本任务对象是 worker dispatch spine，指标与修法均不同。无 open task 拥有相同机制。

粒度决定：新 profiler 与独立测试无 open peer；后续 EVENT-DISPATCH 依赖本读数，诊断与机制切换分开验收。

## Plan

1. 从 frozen 72h baseline 重建每次 slot-release、candidate-ready、selector-start/end、dispatch-write 的事件序列。
2. 将每个 gap 唯一归因到 poll wait / wrong branch or repo root / dependency / Touches / selector / unknown，并保留原始事件引用。
3. 对 50s 边界做直方图和反事实 replay；不在本任务引入新的唤醒机制。

## Artifacts and controls

- docs/analysis/dispatch-gap-72h.json：逐事件 gap、归因、P50/P95 与 unknown rate。
- docs/analysis/dispatch-gap-72h.md：AC69 区分、阻塞瀑布图和下一步阈值。
- 对照是同项目同复杂度、poll-tick 相位随机化 replay；unknown 不得并入 poll。

## Result

窗口 = 2026-12-08T00:30:00Z → 2026-12-11T00:30:00Z（UTC，72h，半开）。完整读数、逐事件 refs、输入指纹与 not-evaluated 面见 `docs/analysis/dispatch-gap-72h.json`（canonical sha256 = `a481d78b0b97…`，全文在 artifact 的 `canonicalSha256` 字段）。

口径（写在读之前，artifact 的 `definitions` 逐条复述）：一次 dispatch 与其**消耗**的 slot-release 配对（FIFO，每个 release 只配对一次）；gap = `dispatched_at − releaseAt`；再拆成 **supply**（候选还没 ready）与 **spine**（slot 与候选都就绪后的派发写入延迟）。窗口内落在 driver 停机（相邻 round 间隔 > 10min）或窗口起点哨兵上的样本单独计数并从百分位剔除。Touches 判定一律用生产 `checkTouchesPair`；依赖判定用生产 `judgeDeps` 在该 round 自己的时刻求值；百分位用 `dist-stats.quantile`。

- quay：n=44，P50=59.8m，P95=9.56h，>50s=100%，>100s=100%；归因覆盖 by-ms=99.2% / by-count=97.7%（1 个 unknown，逐事件 refs 在 artifact）。idle slot-hours 187.56h：depends-on 148.15h、no-ready-candidate 20.42h、touches 18.26h、selector 0.41h、poll-wait 0.13h。
- claudecodeui：n=125，P50=59.7m，P95=7.22h，>50s/>100s=100%；覆盖 100%/100%。idle 309.43h：depends-on 207.92h、no-ready-candidate 78.58h、touches 22.77h。
- meta-cc：n=1（**insufficient-sample**，n<20），gap=25.4m；idle 358.85h 中 358.80h 是 no-ready-candidate（窗口内该项目的 dispatch 供给近乎为零）。
- **结论**：50s 轮询**不是**瓶颈——poll-wait 仅占三个项目 gap 时间的 0.6% / 0.7% / 0.8%；spine（两个前提都成立后的延迟）P50 分别为 8.0m / 4.6m / 12.2s，其中大部分恰好是一个轮询周期。占主导的是 supply：task-not-ready（quay 60.0%、claudecodeui 48.6%）与 depends-on（22.8% / 19.9%），idle slot-hours 亦然。
- **DoD 的端到端链**：quay `gap-exec-profile-72h-critical-path` —— slot 释放 2026-12-10T09:11:03.964Z（`worker-outcome.jsonl:3911`），候选 ready 23:44:29.519Z，dispatch 写入 23:45:21.756Z（`:3916`）⇒ gap 52457.792s = supply 52405.555s（`task-not-ready`）+ spine 52.237s（`poll-wait`）；唯一归因 `task-not-ready`，每条 ref 可回到 raw 行。
- **阈值 / 是否进入 EVENT-DISPATCH**：按 Proposal 自己的门槛（tasks/h 点估计 ≥ +10% 且 bootstrap 95% CI 下界 >0），poll-zero 反事实只把 dispatch rate 提高 0.5%（CI 下界 0.1%），避免的 idle slot-hours 仅 ~2.3h/72h，理论 tasks/h 上限仅从 0.61→0.63（quay）⇒ **MAINTAIN**，不据此改生产默认（`counterfactual.productionDefaultChanged=false`，本仪器不写任何配置）。

## AC

- [x] `node --test plugin/test/dispatch-gap-profile.test.mjs` exit 0，至少覆盖 50s poll、wrong-root、depends_on、Touches 和 unknown 五类。
- [x] 三个项目每个给出 slot-release→dispatch 的 n、P50/P95、>50s 与 >100s 占比；n<20 时明示 insufficient-sample。
- [x] 归因覆盖率 ≥95%；剩余 ≤5% 必须逐事件保留 source refs，禁止用 `other=0` 隐去。
- [x] Touches 阻塞使用真实 `checkTouchesPair` 结果；wrong-root 用事件记录的 resolved root 与 task provider root 对比，不用 cwd 推测。
- [x] 50s 反事实 replay 输出避免的 idle slot-hours 与理论 tasks/h 上限，但不据此直接改生产默认。

## Dark axis (ADR-007)

- 该轴仍暗,理由: 本任务只新增一个只读叶子仪器（dispatch-gap-profile.ts + 其单测 + artifact），它 import 既有的 dist-stats / touches-orthogonality-check / concurrent-batch-scheduler / driver-filters / task-schema，且不被任何既有模块 import，结构上不新增依赖边、不改环数；本轮未取 archguard 的 L_D/L_G 数值读数。

## DoD

至少一个真实 slot-release→dispatch 链被端到端重放，并能从 raw event 定位到唯一归因；artifact 给出是否值得进入 EVENT-DISPATCH 的量化阈值。

## Touches

- plugin/scripts/dispatch-gap-profile.ts (new)
- plugin/test/dispatch-gap-profile.test.mjs (new)
- docs/analysis/dispatch-gap-72h.json (new)
- docs/analysis/dispatch-gap-72h.md (new)
- plugin/scripts/capability-catalog-declarations.json
- docs/proposals/quay-product-outline.md
- tasks/gap-dispatch-gap-slot-to-dispatch.md
