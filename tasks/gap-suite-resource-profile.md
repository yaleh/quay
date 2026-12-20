---
id: gap-suite-resource-profile
title: P1 SUITE-RESOURCE-PROFILE：suite 内分片/跨 suite slot/多级并发的资源画像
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
goal_ac: AC-964
---
## Proposal

AC-964/965 的 suite 读数混在一起：suite 内分片、跨 suite slot、worker/项目/LLM 多级并发没有被拆开；AC-964 的 P50 421.873→323.684s（P95 774.887→689.327s）是小样本，AC-965 的短并发阶段不能推断吞吐。本任务做资源画像与口径复核，不做隔离 A/B、不改配置。

<!-- dedup-ref --> 已有 `gap-suite-parallel-shard-binding`（AC-964）、`gap-fleet-concurrency-resource-scan`（AC-965）、`gap-ac101-lane-concurrency-control-round`、`gap-ac69-suite-slot-full-should-queue-not-wait`、`gap-ci-self-hosted-runner-shares-fleet-host`、`gap-resource-gate-*`；本任务不重复实现分片/并发，只做分层资源读数与样本限制说明。

## Plan

1. 区分 suite 内分片并发、跨 suite slot 并发、worker/项目/LLM 多级并发；读取 `verification-round.jsonl`、`worker-round/outcome`、`quality-round`、suite 日志、PSI/CPU/OOM 载体。
2. 统计 wall time、CPU-seconds、IO PSI、OOM/内存峰值、测试通过/flake/infra abort、完成率；区分共享 host 与项目 cgroup。
3. 复核 AC-964 的 P50/P95 与小样本限制；复核 AC-965 短并发阶段不能推断吞吐的边界。
4. 产出 `docs/analysis/goal918-suite-resource.json`；`scripts/analysis/goal918-suite-resource.mjs --check` 校验分层、单位、n、覆盖、时区、限制说明。

## Acceptance Criteria

- [x] `node scripts/analysis/goal918-suite-resource.mjs --check` exit 0；JSON 含 suite 内/跨 suite/多级并发分层、wall/CPU-seconds/IO PSI/OOM/内存/通过/flake/infra abort/完成率、n、单位、共享 host vs cgroup。
- [x] AC-964 的 P50 421.873→323.684s、P95 774.887→689.327s 与小样本限制被逐项复核；AC-965 短并发阶段明确标注「不可推断吞吐」。

## DoD

- [x] 每个结论都带 n、分母/单位与样本限制；不把 suite 变快直接读成 landed/h 提升。
- [x] 不做隔离 A/B、不改配置、不发起高负载实验；初步发现仅作待核对假设。

## Touches

- scripts/analysis/goal918-suite-resource.mjs (new)
- docs/analysis/goal918-suite-resource.json (new)
- tasks/gap-suite-resource-profile.md

## Evidence

- **AC1**：`node scripts/analysis/goal918-suite-resource.mjs --check` → exit 0（worktree 内实跑，2026-12-20）；artifact 含三层 `suiteInternal` / `crossSuite` / `multiLevel`（各带 carrier scope：round cgroup vs host），14+8+3 个指标，每项都有 `n` / `unit` / `denominator` / `source`；共享 host 与项目 cgroup 分开记录（host 层：`concurrentSuitesRunning`、admission CPU PSI / MemAvailable / swap；cgroup 层：round 的 `phases[].psi_*`、`memory.peak`、`oomKill`）。live 臂 `--check --carriers /data/home/yale/work` 同时 exit 0（全部读数在实时载体上重算并逐标量 diff）。8 个变异臂全红（AC-964 p50、AC-965 `inferable`、删除指标、UTC+8 渲染、finding status、finding n、memory 矛盾翻转、seconds 渲染）。
- **AC2**：AC-964 由 `docs/analysis/suite-parallel-ab.json` 自身的 per-round 数组逐项重算：P50 421873→323684 ms（421.873→323.684 s，改善 23.27%）、P95 774887→689327 ms（774.887→689.327 s，改善 11.04%），与 artifact 记录值及任务体引用的两组数字一致。小样本限制逐条：n=5 ⇒ P95 即最小-秩最大值（`p95IsMax=true`）；无 CI（`ci=null`，并写明 AC 要求的 bootstrap 95% CI 在该 A/B 中不存在 ⇒ 门槛不可评估）；10 轮全部 exit 1（4–5 个红文件）⇒ 是 wall-time A/B 而非绿门 A/B；两臂跨 suite 并发不匹配（A 3/5 轮 `concurrentSuitesRunning=3`，B 2/5 轮 `=2`）；两臂最慢的两轮恰是高并发轮；A/B 无 host 并发控制。另量化混杂：runner=1 的匹配格 A 均值 345,844 ms（n=2）慢于 B 318,156 ms（n=3），高并发格 B 687,991 ms（n=2）慢于 A 651,364 ms（n=3）⇒ 池化 P50/P95 差距不能读成分片效应。AC-965 由 `docs/analysis/fleet-concurrency-scan.json` 重算：窗口 3,955.993 s（65.93 min）、3 档、每档 steady 覆盖 1,202,069 / 1,202,837 / 1,199,794 ms（第 3 档比 nominal 1,200,000 ms 少 206 ms，源数据 `partial=false`，按原值记录不四舍五入）、accepted per level {1,0,1}、仅 `test` 层受控而 project/worker/subagent/tool 四层未受控、每档 `unsafe`；artifact 写 `throughput.inferable=false` + `zh:"不可推断吞吐"` + `en:"cannot infer throughput"` + 理由与 5 条样本限制。
- **DoD**：6 条发现全部 `status:"hypothesis"`，每条带 n / unit / limits（F1 n=60 轮（0/部分/重度重叠 28/13/19）、F2 n=5+5、F3 n=60、F4 n=60+52,545、F5 n=60+38、F6 n=1,863+5）；`claims.landedThroughput.evaluated=false` 并写明 A/B 窗口没有 landed task，不报 0/通过；`claims.suiteFasterIsNotLandedFaster` 明写「suite 变快本身不改变 accepted landed tasks/h」。本任务未跑隔离 A/B、未改任何配置/阈值/驱动控制文件、未发起负载实验；读数全部来自盘上已有载体，陈旧/缺失维度（host OOM、LLM 并发、`full-suite.log` 停在 2026-12-06、`mem_peak_mb` 不可用）在 `notEvaluated` / `methodLimits` 中逐条写明。
- **Gates**：`worker-driver --verify-run` → exitCode 0 / classification green / mustFix []；`bash scripts/test.sh --for-task gap-suite-resource-profile --allow-thin` → exit 0（selector 选 0 个测试文件，thin allowed；全量在 fan-in 跑）；`anti-drift-touches-check` → OK（2 actual files，均在声明 Touches 内）；`registry-bare-filename-scan --check` → exit 0。

## ADR-007 dark axis

该轴仍暗,理由:本任务只新增一个只读分析脚本与一份 JSON 产物（只读 fs/path/crypto 内建），不新增包/模块间依赖边，L_D/L_G 无可测变化。
