---
id: gap-routine-architecture-analysis-archguard-default-scope-returns-30d-stale-snapsh
title: "architecture-analysis: Unscoped, the tool falls back to
  manifest.globalScopeKey=b4f87b21 (parsed 2026-11-04T08:26:07Z, 30 days stale)
  and emits packages/quay/src fanIn=486/fanOut=4"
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
Unscoped, the tool falls back to manifest.globalScopeKey=b4f87b21 (parsed 2026-11-04T08:26:07Z, 30 days stale) and emits packages/quay/src fanIn=486/fanOut=424/entityCount=298 — byte-for-byte the metrics-history row at 2026-11-04T08:26:16.221Z and absent from the fresh scope 26b300e9 (2026-12-04T04:16Z), which instead emits `(root)` fanIn=0/fanOut=0; the response carries no scopeKey/generatedAt so staleness is invisible. Distinct from the filed root-bucket-0/0 task: that is the fan-metric computation, this is default-scope selection/freshness.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1796357739647` · ts `2026-12-04T04:15:39.647Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`resolveScopeWithManifest`、`resolveScope`、`buildTypeScriptGodPackageMetrics`
- 涉及文件：
- `.archguard/query/manifest.json:1`
- `.archguard/query/b4f87b21/arch.json:1`
- `.archguard/query/26b300e9/arch.json:1`
- `.archguard/metrics-history.jsonl:420`
- `/data/home/yale/work/archguard/src/cli/query/engine-loader.ts:288`
- `/data/home/yale/work/archguard/src/cli/mcp/tools/atlas-analytics-tools.ts:341`
- kind：`instrument-defect`
- verdict：`CONFIRMED — archguard_detect_god_packages called without `scope` returns a 2026-11-04 snapshot with no freshness marker`

## Requested action
In archguard resolveScopeWithManifest (engine-loader.ts:288-303) require an explicit scope or refuse the global fallback when globalScopeKey.generatedAt is older than the newest child scope; add {scopeKey, generatedAt, stale:boolean} to the god-packages response (atlas-analytics-tools.ts:341). AC: on this repo an unscoped call must not return fanIn=486 for packages/quay/src — it must return staleScope:true/evaluated:false (or the fresh `(root)` bucket), and a fixture with one stale global scope plus one fresh child scope must be reported stale.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-04T04:15:39.647Z

## 处置记录（本轮实证）

**复现（生产运行件 `@yalehwang/archguard@0.1.45`，无 `scope`）**：`archguard_detect_god_packages({projectRoot:"/data/home/yale/work/quay"})` → `{"applicable":true,"godPackages":[{"packageName":"packages/quay/src","fanIn":486,"fanOut":424,"fileCount":30,"entityCount":298, ...}]}`，整个 payload 无 `scopeKey`/`generatedAt`。

**根因（两处；第二处就是「已有机制在管、失败在哪一步」）**：
1. `resolveScopeWithManifest` 在无 `scope` 时无条件退回 `manifest.globalScopeKey`，即使该默认 scope 仍有更晚被重新分析的子 scope。
2. 既有机制 `scopeInfo.staleness`（archguard 任务 `gap-query-stale-snapshot-warning`，status done）比较的是 **`manifest.generatedAt`** —— 每次 partial `analyze` 都会改写它 —— 而不是**被选 scope 自己的 `generatedAt`**。所以一个 30 天前的快照被这条信号判成 `fresh`：机制在管，失败在「比较对象取错（manifest 级时间戳而非 scope 级时间戳）」。

**修复（archguard 仓库，分支 `task/quay-routine-default-scope-stale`，worktree `/data/home/yale/work/archguard-worktrees/default-scope-stale`，commit `07c5b2e3`）**：
- 新模块 `src/cli/query/scope-freshness.ts`：用 `scope-containment.computeParentScopeKeys`（与 manifest 写入方**同一套**包含关系，不另造路径启发式）求被选 scope 的后代，比较各自 `generatedAt`；三态 `staleScope: true|false|null`（时间戳缺失 = `null`，⛔ 不是 `false`）。
- `resolveScopeWithManifest`：隐式默认 scope 若 `staleScope===true` → `StaleDefaultScopeError`（点名使其过期的子 scope + 可显式改用的 scope 列表）；**显式 `scope` 永远作答**（调用方点名了那个快照）。
- `scopeInfo.generatedAt` 改用该 scope 自己的时间戳（`manifest.generatedAt` 仅在 legacy 缺字段时回退），既有 staleness 信号不再把旧快照报成 fresh。
- `atlas-analytics-tools.ts`：`detect_god_packages` / `get_package_fanin` / `get_package_fanout` 的答案带 `{scopeKey, generatedAt, staleScope, evaluated}`；拒绝时返回 `{evaluated:false, staleScope:true, availableScopes(newest-first), reason, hint}`，⛔ 不再输出过期数字（不是 `Error:` 字符串 —— 硬规则 3b）。

**真实数据验证（同一份 `/data/home/yale/work/quay/.archguard`，修复后 worktree build）**：
- 无 `scope` → `{"evaluated":false,"staleScope":true,"scopeKey":"b4f87b21","generatedAt":"2026-11-04T08:26:15.486Z","freshestDescendant":{"key":"2efc216b","generatedAt":"2026-12-05T15:53:32.630Z"}}` —— `fanIn=486` 不再出现。
- `scope=26b300e9` → `{"applicable":true,"evaluated":true,"scopeKey":"26b300e9","generatedAt":"2026-12-05T15:53:23.895Z","staleScope":false}` + 真实 godPackages（`core` fanIn=227）。
- `scope=b4f87b21`（显式点名旧 scope）→ `evaluated:true, staleScope:true` —— 显式请求被满足但被标记为过期，不再静默。

**夹具臂（可机械复跑）**：`tests/unit/cli/query/engine-loader.test.ts` 的 `default scope freshness`（7 例，含「一个过期 global + 一个新鲜 child ⇒ 拒绝」、显式作答、不相交的新鲜 scope 不误判、缺时间戳 = not-evaluated）；`tests/unit/cli/mcp/atlas-analytics-tools.test.ts` 断言拒绝体是 `evaluated:false/staleScope:true` 且**不含** `godPackages`；`tests/unit/cli/mcp/mcp-server.test.ts` 断言 MCP 面不静默作答。archguard `vitest run tests/unit/cli/query tests/unit/cli/mcp tests/unit/architecture` = 671 passed；`npm run type-check` 与 `eslint` 干净（未触碰 `mcp-server.ts`，hygiene ratchet 881 行不变）。

**落地缺口（⛔ 不许当成已生效）**：例程实际调用的 MCP runtime 是**已发布的 npm 包** `@yalehwang/archguard@0.1.45`（`~/.claude/plugins/npm-cache/node_modules/@yalehwang/archguard/dist/cli/index.js`，经 plugin `mcp-launcher.mjs` 解析），archguard 源码分支必须经它自己的 loop/fan-in + release + 插件更新才会替换掉该运行件 —— 本 worker 只做 quay 的 fan-in，⛔ 不合并另一个项目的 develop。在该发布发生之前，quay 侧的落地是探针控制面：`plugin/probes/architecture-analysis.md` 现在要求 (1) 必须显式传 `scope`，(2) `staleScope:true/evaluated:false` 视为拒绝而非「无 god package」，(3) 无 `scopeKey/generatedAt` 的答案记为 not-evaluated，⛔ 不把其数字当结构读数立案。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `archguard-default-scope-returns-30d-stale-snapshot`（routine `architecture-analysis`，runId `architecture-analysis-1796357739647`）所描述的问题被复核并处置 —— 复现 → 根因 → archguard 源修复 → 真实数据验证 → quay 探针控制面，见 `## 处置记录`
- [x] 处置结论可核：**修掉**（`resolveScopeWithManifest` 拒绝过期默认 scope，答案带 `scopeKey/generatedAt/staleScope`），并写明既有机制 `scopeInfo.staleness` 失败在哪一步：它比较 `manifest.generatedAt`（每次 partial analyze 都改写）而不是被选 scope 自己的 `generatedAt`
- [x] 真实数据（本仓库）：无 `scope` 的 `archguard_detect_god_packages` 不再返回 `packages/quay/src` fanIn=486，而返回 `staleScope:true`/`evaluated:false`（`scopeKey=b4f87b21`, `generatedAt=2026-11-04T08:26:15.486Z`）；显式 `scope=26b300e9` 正常作答且 `staleScope:false`
- [x] 夹具：一个过期 global scope + 一个新鲜 child scope 被报告为 stale 并拒绝（`tests/unit/cli/query/engine-loader.test.ts` `default scope freshness`；MCP 拒绝形状在 `tests/unit/cli/mcp/atlas-analytics-tools.test.ts`）

## DoD
- [x] 上面的判据实跑通过（真实 `/data/home/yale/work/quay/.archguard` 上的 MCP `tools/call`，以及 archguard 单测 671 passed + type-check + eslint）
- [x] ⛔ 探针只立案不执行：本任务的修复由派发链执行，例程未代跑

## ADR-007 暗轴记录
- 该轴仍暗,理由:本次修的是 scope 选择与新鲜度判定（读数来源），不新增/删除依赖边，L_D/L_G 无增量可测

## Touches
- `.archguard/query/manifest.json`
- `.archguard/query/b4f87b21/arch.json`
- `.archguard/query/26b300e9/arch.json`
- `.archguard/metrics-history.jsonl`
- `/data/home/yale/work/archguard/src/cli/query/engine-loader.ts`
- `/data/home/yale/work/archguard/src/cli/query/scope-freshness.ts`
- `/data/home/yale/work/archguard/src/cli/mcp/tools/atlas-analytics-tools.ts`
- `/data/home/yale/work/archguard/tests/unit/cli/query/engine-loader.test.ts`
- `/data/home/yale/work/archguard/tests/unit/cli/mcp/atlas-analytics-tools.test.ts`
- `/data/home/yale/work/archguard/tests/unit/cli/mcp/mcp-server.test.ts`
- `plugin/probes/architecture-analysis.md`
- `tasks/gap-routine-architecture-analysis-archguard-default-scope-returns-30d-stale-snapsh.md`
