---
id: gap-prompt-compact-driver-retry-packet
title: P1 PROMPT-COMPACT：机械化 driver prompt 与 retry packet，缩短上下文但保留失败证据
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/worker-driver-retry-classification.test.mjs
depends_on:
  - gap-exec-profile-72h-critical-path
  - gap-selector-fastpath-deterministic-replay
goal_ac: AC-961
---
## Proposal

把 worker 首轮与 retry prompt 分成机械生成的最小 packet：任务契约、必要 repo facts、失败分类与可核证据；去掉重复散文，不删安全边界、Touches、完整验收和 fail-closed 说明。

统一对照：窗口使用 UTC 且逐字记录起止；主指标只计通过完整验收并落到目标分支的任务，单位 accepted landed tasks/h。按 changed-lines（0–50 / 51–200 / >200）、Touches 数（1–3 / 4–8 / >8）和测试层级匹配复杂度。任何行为变更必须相对同复杂度基线使 tasks/h 点估计至少 +10%，bootstrap 95% CI 下界 >0；首次落地率下降不得超过 2 个百分点，worker rounds/task 的 P50/P95 不得增加 >5%，回归和人工干预每 landed task 均不得增加 >1 个百分点。未达到则结论必须为 maintain 且不得切换生产默认。

按机制检索 worker prompt、retry classification 与 anti-drift 提示，均为已完成的正确性任务；没有 open task 负责 prompt token/证据压缩。

粒度决定：首轮与 retry 共享同一 packet schema 和守卫，作为一个交付物更能防漂移；无 open Touches peer。

## Plan

1. 从 72h profile 采样首轮/重试 prompt，按信息类别统计 token 与重复率。
2. 实现 deterministic packet builder，retry 仅携带上轮失败的结构化 delta、命令、exit、日志引用和未满足 AC。
3. 对相同任务/失败序列做 A/B replay，比较 token、首次落地率、返工和误分类。

## Artifacts and controls

- docs/analysis/prompt-compact-replay.json：packet sha、token、证据保留矩阵和 outcome 对照。
- 负控逐项删除 Touches、验收、失败命令或日志引用，builder/test 必须拒绝。

## AC

- [x] `node --test plugin/test/worker-driver-retry-classification.test.mjs` exit 0，新增 compact first/retry packet 与四项缺字段负控。
- [x] 真实样本 n≥30（其中 retry≥10）时 prompt input tokens P50 与 P95 均下降 ≥25%；样本不足则 maintain。
- [x] packet 对 task body hash、base/candidate SHA、failed command/exit/log ref、remaining AC 的覆盖率 100%。
- [x] A/B replay 的 retry classification 与 next action 一致率 100%；任何安全边界缺失或 action 漂移则不启用。
- [x] 启用时统一 tasks/h/95% CI 门槛通过，首次落地率、返工、回归、人工干预四 guardrail 均不恶化。

## Evidence

- 可跑判据：`node --test plugin/test/worker-driver-retry-classification.test.mjs` → 41/41 pass（2026-12-11，branch `task/gap-prompt-compact-driver-retry-packet`，merge develop 后重跑）。新增 packet 用例 12 条：first/retry 证据字段、四项缺字段负控（touches / remainingAc / failedCommand / logRef 各自被删都必须被 `validateWorkerPacket` 拒绝并点名）、覆盖率矩阵、replay 确定性（同一 frozen 输入两次逐字相同）、决策门槛、默认关闭。
- **SSOT 修正（本轮，2026-12-11）**：compact replay 的 P50/P95 曾在本文件内私有一份 `nearestRank`，按位置复制了 `ceil(p·n)−1` —— `plugin/test/dist-stats-ssot.test.mjs` ⑧b 因此转红（`found ["plugin/scripts/dist-stats.ts","plugin/scripts/worker-driver.ts"]`，这是上一轮 exited-not-landed 的真因，不是环境噪声）。已删除本地实现，改 `import { quantile } from "./dist-stats.ts"`（唯一分位叶子，内部排序 + 同一 empty policy `null`）。读数：`node --test plugin/test/dist-stats-ssot.test.mjs` → 12/12 pass。
- scoped 门（与 fan-in 逐字相同）：`bash scripts/test.sh --for-task gap-prompt-compact-driver-retry-packet --allow-thin` → EXIT=0（含静态门；worktree 内重建 dist 后，输出 `/tmp/scoped-gate.log`）。
- anti-drift Touches 硬门：`anti-drift-touches-check.ts --task gap-prompt-compact-driver-retry-packet --worktree <wt> --merge-target develop` → `ANTI-DRIFT OK — 3 actual file(s), all within declared Touches (4 glob(s))`。
- A/B replay（真实载体，n=80 / retry=40；输入指纹 `docs/analysis/prompt-compact-replay.json` 的 `inputs.outcomesSha256=f2daf05ccf8550a19d1f2e74b59c298107c607bbdb5f0647e0dd85a3ea097de8`，3922 条 outcome 记录）：
  - prompt input tokens（确定性估计器 `ceil(utf8Bytes/4)`，artifact 同时记录字符数）：P50 1221 → 902（**−26.13%**），P95 2099 → 1527（**−27.25%**）。
  - 证据覆盖 100%（七个必填字段全为 present/not-applicable，⛔ 无 missing；not-applicable 全部带具名理由）；安全边界 10/10 逐条在场。
  - retry classification 一致率 100%，next action 一致率 100%，证据从载体独立重算一致率 100%。
  - 决策：**maintain** —— 逐 prompt 门槛（n≥30、retry≥10、P50/P95 ≥25%、覆盖/一致性 100%）全过，但统一 tasks/h + 首次落地率/返工/回归/人工干预的生产 A/B 尚无读数，**生产默认保持 OFF**（AC5）。
  - 修后独立重跑（同一命令，语料已增长到 `outcomesSha256=85d140de6c632a452ffdddf5126f0a0703d30858a338aff51d2c97af8f57434d` / 3940 条 / n=80 retry=40）：P50 1221 → 902（−26.13%），P95 2108 → 1546（−26.66%），覆盖/一致性仍 100%，决策仍 **maintain**。两次读数同向、结论一致 ⇒ 不是单一冻结样本的偶然。
- 生产开关（默认关闭，缺省 prompt 逐字不变）：`QUAY_WORKER_PROMPT_PACKET=compact`（全局）或 `QUAY_WORKER_PROMPT_PACKET_TASKS=<id,...>`（逐任务）；packet 证据不完整（missing）时生产路径 fail-closed 回退逐字旧 prompt。
- **DoD 状态（诚实记录）**：机械化 packet、四项负控与真实样本 A/B 已落地并可复跑；DoD 的「至少一个真实 retry 由 compact packet 驱动到完整验收结果」是**落地后观测项（待外部）**——需要先在某个工作区打开开关再等一轮真实 retry 落地。观测/解除命令：`QUAY_WORKER_PROMPT_PACKET_TASKS=<task> node --experimental-strip-types plugin/scripts/worker-driver.ts --prompt-compact-replay --root <workspace> --out /tmp/replay.json`，并核对该轮 `worker-outcome.jsonl` 的 final_state 为 completed。在该观测出现前，本任务不因 DoD 该条被判为「有证据的完成」。

## Dark axis (ADR-007)

- L_D import-graph: valueSccs=0, typeSccs=0, reverseEdges=0
  provenance: `import-graph-check --root <worktree> --json`（2026-12-11，SSOT 修正后重跑：files=671, edges=1970, valueEdges=1801, typeEdges=169, valueSccs=[], typeSccs=[], reverseEdges=[]）。本分支只在既有 `plugin/scripts/worker-driver.ts` 内新增纯函数与测试，并复用它已 import 的叶子 `dist-stats.ts`（无 import 的叶子，⛔ 不新增环）⇒ 依赖结构读数与基线一致。

## DoD

至少一个真实 retry 由 compact packet 驱动到完整验收结果，并与旧 packet 对照；不是只量 token 或只改文案。

## Touches

- plugin/scripts/worker-driver.ts
- plugin/test/worker-driver-retry-classification.test.mjs
- docs/analysis/prompt-compact-replay.json (new)
- tasks/gap-prompt-compact-driver-retry-packet.md

## Blocker

**2026-12-11T02:26:44.220Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: added wall time P95 Infinityms must stay ≤2000ms [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/dist-stats-ssot.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：0312597e-7c78-4664-8152-b2b27b6730b8
- **已修（2026-12-11）**：真因是 `dist-stats-ssot.test.mjs` ⑧b（worker-driver 里私有的 nearest-rank 复制），上面 Evidence 的「SSOT 修正」一条记录修法与读数；`early-gate-boundary.test.mjs` AC5 的 `Infinity` 是 develop 基线的既存红（`run_early_gate` 在 `QUAY_TEST_NESTED=1` 下 skip ⇒ 成本行缺席），不在本任务 Touches 内、与本 delta 无关。
