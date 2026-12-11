---
id: gap-shell-bench-bash-dash-direct-exec
title: P1 SHELL-BENCH：bash/dash/direct exec 实测，按调用点决策且不做全局替换
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/shell-exec-bench.test.mjs
depends_on:
  - gap-exec-profile-72h-critical-path
goal_ac: AC-963
---
## Proposal

对高频 shell 调用点分别测 bash、dash 与 direct exec 的冷/热启动、CPU、RSS、退出语义和 quoting 正确性。只对证据通过且语义等价的具体调用点提出或实施变更，禁止全局 shell 替换。

统一对照：窗口使用 UTC 且逐字记录起止；主指标只计通过完整验收并落到目标分支的任务，单位 accepted landed tasks/h。按 changed-lines（0–50 / 51–200 / >200）、Touches 数（1–3 / 4–8 / >8）和测试层级匹配复杂度。任何行为变更必须相对同复杂度基线使 tasks/h 点估计至少 +10%，bootstrap 95% CI 下界 >0；首次落地率下降不得超过 2 个百分点，worker rounds/task 的 P50/P95 不得增加 >5%，回归和人工干预每 landed task 均不得增加 >1 个百分点。未达到则结论必须为 maintain 且不得切换生产默认。

历史 shell 收敛任务聚焦 TS 架构与脚本数量，没有 open task 对三种执行形态做真实 benchmark 和逐调用点决策。

粒度决定：bench harness 与决策 artifact 是一个独立实验，不触碰生产调用点即可并行；无 open Touches peer。

## Plan

1. 从 EXEC-PROFILE 选累计 shell wall time 前 10 个调用点，冻结 argv/env/cwd/exit fixture。
2. 每个调用点三种 runner 各 warmup≥10、measure≥100，交错顺序，记录 wall/cpu/RSS 与结果 hash。
3. 只对语义 hash 100% 相同且 P95 改善≥15%的调用点形成候选；其余明确 maintain。

## Artifacts and controls

- docs/analysis/shell-exec-bench.json：宿主信息、样本、置信区间、语义 hash 和逐点决策。
- 全局替换负控：artifact/schema 不允许 recommendation.scope=global。

## AC

- [x] `node --test plugin/test/shell-exec-bench.test.mjs` exit 0，覆盖 argv 空格/引号、pipefail 差异、signal、nonzero exit 和 global-scope 拒绝。
- [x] 真实宿主前 10 高频调用点每形态 warmup≥10、measure≥100；记录 Node/shell 版本、CPU governor、load 与 PSI。
- [x] 每点输出 wall P50/P95、user/sys CPU、max RSS、output+exit sha256；任一语义 hash 不同即 ineligible。
- [x] candidate 需 P95 改善≥15% 且 bootstrap 95% CI 下界>0；不达标逐点 maintain，不聚合后偷换。
- [x] artifact 中 global replacement count 必须为 0；若实施具体调用点变更，统一 tasks/h 与 guardrail 仍须通过。

## DoD

三种执行形态在真实宿主上实际运行真实调用 fixture，并形成逐调用点可复跑结论；不允许仅靠 microbenchmark 推出全局替换。

## Evidence

- **AC1**：`node --test plugin/test/shell-exec-bench.test.mjs` ⇒ `tests 17 / pass 17 / fail 0`（2026-12-11，worktree `gap-shell-bench-bash-dash-direct-exec`）。覆盖：argv 空格/引号/`$`/`*`/换行跨三形态逐字一致、`set -o pipefail` 的 bash 接受 vs dash 拒绝、SIGTERM（exit=null）与 exit 143 的 hash 可区分、`exit 7` 三形态一致、`globalReplacementCount≠0` / `scope:"global"` / `implementedCallSiteChanges≠0` 均被 `validateArtifact` 拒绝。
- **AC2**：artifact `method.warmup=10`、`method.measure=100`，10 个调用点 × 3 形态各 100 个有效样本（`forms[].samples.n=100`）。宿主读数：`node v24.21.0`、`GNU bash 5.2.21(1)-release`、`/bin/sh -> dash`（dash 0.5.12）、`cpuGovernor=null` + `cpuGovernorNote=NOT-EVALUATED: ...no cpufreq driver exposed`（⛔ 不写成「未知 governor」）、`loadBefore.load1=43.44 → loadavg1=71.81`（同时有别的 worker suite 在跑，故只作同窗口对照）、PSI `cpu avg10=1.43 / io 0.00 / memory 0.00`。
- **AC3**：每点每形态有 wall P50/P95、`userMs/sysMs/maxRssKb`（GNU time 单独一轮，5 次取中位）、`semantics.hash=sha256([exit,signal,stdout,stderr])`。10 个点的三形态 hash **全部相同**（`same:true`），无 form 因语义差异被排除；唯一被 normalise 的是 `(node:<pid>)` 进程号（`normalizeOutput`，其余字节不动）。
- **AC4**：`summary = {measured:10, candidates:0, maintain:10, ineligible:0, notEvaluated:0}`。最好的替代形态与当前形态的 P95 差都在 ±15.3% 以内且 bootstrap CI 下界全部 ≤0（例：merge-develop 当前 form=direct，bash −15.3%；threshold-scope-check 当前 dash，bash +9.2%），逐点 maintain，未做任何聚合计。决策规则另加一条更严的生产权重门：`(P95_base−P95_alt) ≥ 15% × 该点真实均值`（防 bounded fixture 造出假 candidate）。
- **AC5**：`globalReplacementCount=0`、`implementedCallSiteChanges=0`；`validateArtifact` 对任何 `scope:"global"` 与任何非零实现计数报错。⛔ 本轮**未实施**任何生产调用点变更（生产代码零改动），故「tasks/h + guardrail」条件本轮无对象；任何 future candidate 的落地都必须带自己的同复杂度基线对照。
- **选中口径（可复跑）**：排名由 artifact 内 `selection.ranked` 逐条给出（来源 = `docs/analysis/execution-throughput-profile-72h.json` 的冻结窗口 `2026-12-07T23:00Z → 2026-12-10T23:00Z` 内 `fan-in-step-trace.jsonl` 的 `step-end.durationMs` + `checker-cost.jsonl` 的 `ms`）。in-process 步骤（delta-shadow / dark-axis / ff / rerun / baseline-red / suite-*）不是 shell 调用点，排除。**三个排名更高但无法 110× 采样的点带探针记入 `selection.excluded`，未静默丢弃**：scoped-gate（真实均值 33.8s）与 doc-check（26.9s）跑 `bash -n`/`dash -n scripts/test.sh` ⇒ dash `exit 2 Syntax error: redirection unexpected`、bash `exit 0`（脚本是 bash 专用，换解释器在语义上不可行）；build-dist 在模块加载期就 `import * as esbuild` 并串行于共享 esbuild flock（每次调用、含 `--help`，都先起 `flock -n -x /run/user/<uid>/quay-esbuild-*.lock` 子进程），110× 采到的是并发 suite 的构锁调度而不是 shell 层。
- **复跑**：`node --experimental-strip-types plugin/scripts/shell-exec-bench.ts --select`（只看排名）/ `--run`（重生成 artifact）/ `--check`（形状门，含 global-scope 拒绝）。artifact 内 `generatedAt=2026-12-11T01:59:13.624Z`。
- **重做轮（2026-12-11，上一轮 exited-not-landed 的真红）**：上一轮 suite 的两条红已分别定性 ——
  ① **本任务引入的真红（已修）**：`plugin/test/gate-script-base-adoption.test.mjs` 的家族级棘轮（"no module-level parseArgs in plugin/scripts bypasses the shared parser"）报 `shell-exec-bench.ts`。该棘轮按**目录**扫描，新文件不需要出现在任何列表里，所以 delta-relatedness 的 `UNRELATED` 提示在这里是错的。修法不是改名绕开：改为声明 spec 并调用 `baseParseArgs`（`unknown:"reject"`），保持原输入语言（三选一 mode、`--sites id,id`、`--warmup/--measure` 数值校验、空值 value flag 报 `needs a value`）；该测试 26/26 通过。
  ② **与本 delta 无关的既有 develop 红（未改一字）**：`plugin/test/early-gate-boundary.test.mjs::AC5` 的 `P95 Infinity`。对照复现（硬规则 4 推论四）：`run_early_gate` 在 `QUAY_TEST_NESTED=1` 且 `QUAY_TEST_NESTED_ROOT === repo_root` 时**直接 return 0 且不写 cost 行**（runner-static-gate.ts:101），而 AC5 从固定路径 `../early-gate-cost-<basename>.jsonl` 读 `early-import-graph-check` 行 ⇒ suite 内行缺失即 `Infinity`；把该陈旧文件移走后，非 nested 单独跑也复现同一红。该条已在 `.quay/develop-red-set.json` 的已知 develop red 中（firstSeen 2026-12-11T01:04Z），故属基线红而非本任务红。

## Dark axis（ADR-007）

- L_G import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0（files=673, edges=1977, evaluated=true，`node --experimental-strip-types plugin/scripts/import-graph-check.ts --json`）—— 本刀只在 plugin/scripts 新增一个叶子脚本，它 import 既有的 repo-root.ts / dist-stats.ts / gate-script-base.ts，未新增跨层依赖、无反向边。

## Touches

- plugin/scripts/shell-exec-bench.ts (new)
- plugin/test/shell-exec-bench.test.mjs (new)
- docs/analysis/shell-exec-bench.json (new)
- plugin/scripts/capability-catalog-declarations.json
- plugin/scripts/task-file-bypass-check.ts
- docs/proposals/quay-product-outline.md
- tasks/gap-shell-bench-bash-dash-direct-exec.md

## Blocker

**2026-12-11T02:07:08.859Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: added wall time P95 Infinityms must stay ≤2000ms [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/gate-script-base-adoption.test.mjs changed=-]
- run_id：wk-prod-anchor
- 后续（2026-12-11 重做轮）：added 的 `gate-script-base-adoption` 已修（见 Evidence「重做轮」①）；`early-gate-boundary::AC5` 已定性为既有 develop 红（见 Evidence「重做轮」②）。
