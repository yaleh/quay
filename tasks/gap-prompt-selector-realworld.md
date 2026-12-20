---
id: gap-prompt-selector-realworld
title: P2 PROMPT-SELECTOR-REALWORLD：AC-959/961/962/963 的真实生产 exposure 与效果
status: ready
labels:
  - gap
  - investigation
parent: null
children: []
extra:
  goal: GOAL-918
  priority: P2
  schema: execution
depends_on:
  - gap-opt-exposure-audit
goal_ac: AC-959
---
## Proposal

AC-959/961/962 的 selector/prompt/event-dispatch 改造需要真实生产 exposure：是否实际 opt-in、selector eligibility/decision latency/LLM 调用、prompt 真实 token/worker time/retry/quality、event→dispatch 的变化。若未启用，必须明确「无生产证据」，不能拿单元测试或代码存在当效果；不要擅自开 flag。AC-963 的 shell 排除性结论只附证据，不重复性能测试。

<!-- dedup-ref --> 已有 `gap-selector-fastpath-deterministic-replay`（AC-959）、`gap-prompt-compact-driver-retry-packet`/`gap-prompt-compact-pilot`/`gap-prompt-compact-real-retry-observation`（AC-961）、`gap-event-dispatch-wakeup-fallback`（AC-962）、`gap-shell-bench-bash-dash-direct-exec`（AC-963）、跨项目 selector dogfood 任务；本任务不重复改造，只做真实 exposure 与效果读数。

## Plan

1. 读取 `.quay/config.yml`、profiles、worker-round/outcome、selector/prompt/event 相关载体与日志，判断每个特性是否实际 opt-in。
2. 统计 selector eligibility、决策延迟、LLM 调用次数；prompt 真实 token、worker time、retry、质量（首轮落地/返工）；event→dispatch 延迟。
3. 若某特性 exposure=0，明确写 `no-production-evidence`，不得用代码/测试通过代替；不开启任何 flag。
4. AC-963 的 shell 排除性结论只复核证据与适用边界，不重复性能测试。
5. 产出 `docs/analysis/goal918-prompt-selector.json`；`scripts/analysis/goal918-prompt-selector.mjs --check` 校验 per-feature exposure、指标、n、覆盖、unknown。

## Acceptance Criteria

- [x] `node scripts/analysis/goal918-prompt-selector.mjs --check` exit 0；JSON 对 AC-959/961/962/963 每个特性给出 exposure（0 或实际值）、指标、n、单位、覆盖、unknown；exposure=0 时 `conclusion='no-production-evidence'`。
  - 实测 2026-12-20：`--check --carriers <main>/.quay --anchor-pid 4128772` ⇒ exit 0，`PASS — 4 features, every re-derivable reading agrees (no-production-evidence=4)`（每条读数值/n 都按**记录窗口**重算并逐条比对）。不带 `--carriers` 时同一命令 exit 0，但把 18 条读不到的读数逐条打成 `NOT-EVALUATED`（⛔ 不冒充通过）。
  - 四特性 exposure 全 0，conclusion 全 `no-production-evidence`：
    - AC-959：`QUAY_SELECTOR_FASTPATH` 在活驱动 env（pid 4128772）里 `unset`；落地后 449 条派发记录里 0 条 `selector_reason` 以 `fast-path/` 开头。覆盖：worker-outcome.jsonl 的 selector_reason 从 2026-08-23T07:54Z 起，早于落地 ⇒ 整个 post-landing 窗口有覆盖。
    - AC-961：`QUAY_WORKER_PROMPT_PACKET` / `_TASKS` 均 `unset` ⇒ `workerPacketEnabled()` 对所有 task 返回 false ⇒ 当前驱动代渲染 packet 数 = 0（n=4 次派发；该代起点 2026-12-20T11:05:03Z 取自 `/proc/4128772/stat` 的 starttime+btime，`.quay/anchor.json` 的 startedAt 作为第二意见一并记录）。⛔ 历史窗列为 unknown：prompt 形状无任何载体记录、`prompt-compact-pilot.json` 不存在。
    - AC-962：活驱动 argv 无 `--dispatch-wake-mode`（⇒ polling）；worker-round.jsonl 覆盖到的 2830 轮里 `dispatch_wake` 全部为 null（0 轮 event 模式）。覆盖起点 2026-12-15T10:38Z 晚于落地 2026-12-11T04:59Z ⇒ 该段窗口列为 unknown，⛔ 不读成 0。
    - AC-963：决策 artifact 复核 = 10 个调用点、candidates=0、maintain=10、`implementedCallSiteChanges=0`、`globalReplacementCount=0` ⇒ 生产执行路径改动的调用点数 = 0。
  - 每个特性都有 `exposure{state,value,n,unit,window,coverage,provenance}` 与 `metrics[{metric,state,value,n,unit,provenance,window,coverage,attribution}]`；`unknown[]` 由 state **派生**（measured 以外的条目 + 覆盖缺口 + `exposure.history`），不手工维护。
- [x] 不开启任何 flag；不重复 AC-963 的性能测试；无证据处不写成正向结论。
  - `controls`：`flagsActivatedByThisTask=[]`、`productionConfigChanged=false`、`thresholdsChanged=false`、`shellBenchRerun=false`、`highLoadExperimentStarted=false`。探针只读载体与 `/proc`，唯一写入是 artifact 自身；不 spawn benchmark。
  - `/proc/<pid>/environ` 含密钥 ⇒ 只记录门变量的 set/unset，从不记录值或其它变量；`--check` 有硬不变量：artifact 一旦出现 `sk-…`/`ANTHROPIC_API_KEY`/`DASHSCOPE_API_KEY`/`MESSAGING_TOKEN`/私钥块即 exit 1。
  - offline-replay / controlled-measurement 的读数一律 `attribution=none`，`--check` 拒绝把它们标成因果（负臂 `replay-attributed` 实测 exit 1）。

## DoD

- [x] 每个特性都有「是否在生产实际启用」的明确读数；未启用的特性不被算作收益。
  - 启用读数（gate）逐条：AC-959 env `unset`／AC-961 两个 env `unset`／AC-962 argv 无该 flag（`polling`）／AC-963 `implementedCallSiteChanges=0`。四条 `enabledInProduction=false`（state=measured）。
  - 未启用 ⇒ `benefitClaimed=false`（`--check` 对「conclusion≠production-exposure-observed 却 claim benefit」直接 exit 1，负臂 `benefit-true` 实测 exit 1）。
  - 效果读数（全部标 BASELINE / offline，不当收益）：prompt replay（estimator，n=80）old p50 1221→902 token（−26.13%）、p95 2099→1527（−27.25%），provenance=offline-replay；生产 baseline（exposure=0，attribution=none）worker wall n=425 p50=2,088,066ms p95=6,039,938ms、attempts/task n=289 p50=1 p95=3 max=10、first-landing 184/289=63.67%；event→dispatch 只有受控测量 n=3 p50=197ms p95=207ms（event→spawn n=9 p50=546ms p95=554ms），prompt token / selector eligibility / selector 决策时延 / 生产 event 时延均为显式 unknown。
- [x] 不改生产配置、不改阈值、不发起高负载实验；初步发现仅作待核对假设。
  - 本分支只新增两个文件（`scripts/analysis/goal918-prompt-selector.mjs`、`docs/analysis/goal918-prompt-selector.json`）；`.quay/`、`profiles.yml`、`goals/*.md`、历史 artifact 一律未动；未改任何阈值，未重跑 benchmark，未发起实验。
  - 本任务不产出新的结论性发现：解释性文字只出现在 offline-replay / controlled-measurement 条目里且带 `note` 与 `attribution=none`；读不到的量一律 unknown（不降级成 0）。

## Touches

- scripts/analysis/goal918-prompt-selector.mjs (new)
- docs/analysis/goal918-prompt-selector.json (new)
- tasks/gap-prompt-selector-realworld.md

## Evidence

**两张载体：** `docs/analysis/goal918-prompt-selector.json`（`--rebuild` 生成，4 特性 / 13 个 metric / 7 条显式 unknown）+ `scripts/analysis/goal918-prompt-selector.mjs`（同一脚本的 `--check` / `--rebuild` 两模式）。

**方法（可独立重跑）：**

- **exposure**：AC-959/962 读生产载体计数（selector_reason 前缀 / `dispatch_wake` 三态），AC-961 读活驱动 env 门（`workerPacketEnabled()` 在门未设时对所有 task 返回 false ⇒ 结构性 0，非抽样），AC-963 读决策 artifact 的已改调用点数。
- **窗口**：post-landing 窗口起点 = 该任务在 develop 上 done-flip 的提交时刻（`git log --reverse develop -- tasks/<id>.md` 中第一个 `status: done` blob）。
- **重算**：`--check` 按 artifact 记录的 `window.to` 重算（不是「算到此刻」），所以载体继续增长不会伪造成红；载体轮转导致窗口起点移动时打 `DRIFT` 而不是红或绿。

**落地时刻（逐条，UTC）：** AC-959 `2026-12-11T01:14:19Z`、AC-961 `2026-12-11T06:01:11Z`、AC-962 `2026-12-11T04:59:01Z`、AC-963 `2026-12-11T04:05:18Z`。

**负臂（逐臂 exit 1，每臂后 artifact 逐字节还原 `cmp` identical）：** 删一行（`missing required row AC-962`）／删一个 metric（`missing required metric p.prompt.retry`）／exposure 0→5（conclusion 必须是 `production-exposure-observed`）／改 measured 值（`recorded value ≠ re-derived`）／把 unknown 改成猜测值（`recorded state=measured but re-derived state=unknown`）／`benefitClaimed=true`（无生产证据不得算收益）／伪造 unknown 条目（`fabricated unknown`）／删 `unknown[]`（`state-derived unknown … is not listed`）／注入密钥（`leaks an API-key-shaped literal`）／gate=true 而 exposure=0（`contradictory readings`）／改 n（`recorded n=7 ≠ re-derived n=449`）／把 offline-replay 标成因果（`may not be attributed as an effect`）／exposure 未知却写数值（`an unknown is never 0`）。共 **13 臂**。

**已知边界（写进 artifact 的 `method.limits`，不藏）：** ①worker-round.jsonl 会轮转 ⇒ AC-962 的覆盖起点晚于落地，之前那段 post-landing 窗口无覆盖（unknown）；②prompt 形状无载体 ⇒ AC-961 的 0 只覆盖当前驱动代，更早的代无法重建（unknown）；③活进程 env/argv 是点读数；④`USER_HZ=100` 假设已连同 raw startTicks/btime 一并记录。

## ADR-007 dark axis

- 该轴仍暗,理由:本任务只新增一个只读叶子探针与其 JSON 产物（无既有模块 import 它、它只 import node 内建模块），未对 worktree 跑 archguard_analyze，故不冒充结构读数。
