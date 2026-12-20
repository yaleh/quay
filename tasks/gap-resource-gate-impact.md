---
id: gap-resource-gate-impact
title: P1 RESOURCE-GATE-IMPACT：12/18 swap telemetry-not-veto 等变更前后影响
status: ready
labels:
  - gap
  - investigation
parent: null
children: []
extra:
  goal: GOAL-918
  priority: P1
  schema: execution
depends_on:
  - gap-opt-exposure-audit
goal_ac: AC-968
---
## Proposal

GOAL-918 期间资源门经历了 12/18 swap telemetry-not-veto 等变更；但没有同一口径的变更前后影响读数：veto 次数、被阻塞 slot-hours、压力/内存/OOM、dispatch 变化，以及实际门控判据是什么。本任务只做影响测量与判据核实，不改门控配置。

<!-- dedup-ref --> 已有 `gap-resource-gate-cpu-limit-override-retire-ordered`、`gap-resource-gate-host-psi-starves-idle-workspace`、`gap-resource-gate-no-single-flight-lock-two-suite-overlap`、`gap-resource-gate-psi-does-not-capture-load-flake-driver`、`gap-adaptive-concurrency-cap-tied-to-resource-gate`、`gap-cross-project-resource-gate-no-declarative-quota-or-shared-slot`；本任务不重复修 gate，只做前后影响与判据核实。

## Plan

1. 以 T1 manifest 为变更锚；读取资源门日志、worker-round/outcome、PSI/内存/OOM 载体、dispatch 记录。
2. 统计变更前后 veto 次数、被阻塞 slot-hours、压力/内存/OOM、dispatch 延迟/成功；给出 n、P50/P95、单位。
3. 核实实际门控判据（load/mem/PSI/CPU/磁盘）与配置声明是否一致；不一致处逐条列出。
4. 产出 `docs/analysis/goal918-resource-gate.json`；`scripts/analysis/goal918-resource-gate.mjs --check` 校验前后窗口、判据、读数、n/单位、覆盖。

## Acceptance Criteria

- [x] `node scripts/analysis/goal918-resource-gate.mjs --check` exit 0；JSON 含变更前后 veto、被阻塞 slot-hours、压力/内存/OOM、dispatch、实际判据、n/单位、UTC+8/UTC。
- [x] 12/18 swap telemetry-not-veto 等变更的 exposure 与前后读数逐项列出；不可识别处标 `unknown`。

## DoD

- [x] 能回答「资源门在哪些窗口、按什么判据阻塞了什么」以及前后差异；不把阻塞直接归因于单一变更。
- [x] 不改门控配置、不改阈值、不发起高负载实验；初步发现仅作待核对假设。

## Touches

- scripts/analysis/goal918-resource-gate.mjs (new)
- docs/analysis/goal918-resource-gate.json (new)
- tasks/gap-resource-gate-impact.md

## Evidence

仪器：`scripts/analysis/goal918-resource-gate.mjs`（只读；唯一写入是 `--rebuild` 产出的 `docs/analysis/goal918-resource-gate.json`）。载体：`.quay/archive/*` 轮转段 + `.quay/*` 活尾（promotion-round / worker-round / verification-round / suite-load-*）。

**AC1** — `node scripts/analysis/goal918-resource-gate.mjs --check` → exit 0（无 `--carriers` 时载体读数报 `not-evaluated`，不当 pass）；`--check --carriers /data/home/yale/work/quay/.quay` → exit 0 且 `carrier-reread-diff` 为空。产物含 `readings.{before,gap,after}`（vetoRounds / episodes / blockedSlotHours / dispatch / pressureAtVeto / memoryAtVeto / bandAttribution / suites.oomKills）、`criteria[5]`、`units`、`windows.*.utc` 与 `windows.*.utc8`、以及每个读数的 `n` 与单位。

窗口（半开 [start,end)，UTC）：

| 窗口 | UTC | 小时 | veto rounds | blocked slot-hours | dispatches |
|---|---|---|---|---|---|
| before（T1 冻结基线） | 2026-12-09T17:00Z .. 2026-12-12T17:00Z | 72 | 52（promotion 34 / worker 18） | 1.0604 | 135 |
| gap | 2026-12-12T17:00Z .. 2026-12-18T03:19:47Z | 130.33 | 0 | 0 | 343 |
| after（12/18 部署后） | 2026-12-18T03:19:47Z .. 2026-12-20T09:51:41Z | 54.53 | 0 | 0 | 186 |

before 窗口的 52 个 veto 全部落在 2026-12-11T12:55:42Z 之前；该时刻之后（capacity-available 判据期，regimes[1]）合计 212.93 小时覆盖内 0 个 veto —— 两个 driver 在整个区间内持续轮询（`regimes[1].rounds` = promotion 10,668 轮 / worker 5,993 轮），不是「没人跑所以没 veto」。

**AC2** — 8 个变更逐条列出（`changes[]`，含 `sha` / `kind` / `committedAt` / `deployedSha` / `deployedAt` / `exposureHours.{before,gap,after}`）：`9dbc45309` verdict-path、`8c04cc776` telemetry-only、`032e9611c` verdict-path、`a86d6aa1f` test-only、`4d4db9ebe` ratchet-only、`51c9e0b83` verdict-path、`afdb6778d`（本任务锚）telemetry-only、`4964b1852` ratchet-only。不可识别处进 `unknowns[]`（4 条，各带 reason）：driver 载体把 gate report 截断在 200 字符（`plugin/scripts/driver-shared.ts` `stdout.slice(0,200)`）⇒ veto 自身的 classification/verdict/cpu_wait/mem_wait/load_wait/swap_* 为 `unknown` 而非推断；swap 无生产边界穿越读数；`own_idle`/`own_psi` 被截断；suite 载体结构上不存在 WAIT 行。

**DoD1** — 判据与前后差异：`criteria[]` 五行（cpu-psi / mem-available / load-overload / swap / own-cgroup-idle）各带 declared 形态、verdictRole{before,after}、observed 与 difference。核心读数是**归因**而非差异：`bandAttribution` 在 before 窗口为 52/52 `cpuPsiOnly`（cpu_stall_avg10 P50 80.73/80.99 ≥ cpu_limit 60；mem_avail_mb ≥ 135148 ≫ mem_limit 2048；loadavg ≤ 77.55 < load_threshold 256），mem-only / load-only / multiple / noneInRange 全为 0。`sourceRules` 以源码谓词重derive：`032e9611c^` 处 CPU-PSI 规则为 `veto`，当前为 `band-only`，`flipped=true` —— 判据在 2026-12-11 就已翻转，早于 12/18 swap 变更一周；`afdb6778d` 自身 diff 为纯 telemetry。`findings[]` 4 条全部 `kind:"hypothesis"` 且各带 falsifier（校验器强制），未作单一归因。

**DoD2** — 未改门控配置、未改阈值、未起高负载实验：Touches 仅两个新文件；`git diff --stat` 无 `plugin/scripts/resource-gate.sh`、无 `.quay/config.yml`、无任何阈值行。仪器只读。

复跑：`node scripts/analysis/goal918-resource-gate.mjs --rebuild --carriers /data/home/yale/work/quay/.quay`；`--check` 的负臂已用 5 组突变实测（篡改 veto 计数 / utc8 漂移 / 删锚变更 / 去掉 unknown reason / 载体重读差异）各自 exit 1。

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只新增一个只读 `.mjs` 仪器与一个 JSON 产物，不改变任何生产代码路径；L_D/L_G（依赖结构、环、god-package）是代码库属性，而新增的叶子分析脚本从任何生产入口都不可达，其加入不可能移动这两个读数。本任务测的候选轴是 L_T（行为遥测），不属于 ADR-007 的四轴。