---
id: gap-routine-semantic-dedup-scan-hhmm-formatter-x3
title: "semantic-dedup-scan: Three byte-identical hhmm closures in three sibling
  render functions of one file plus inline hhmmss copies; no canonical HH:MM
  formatter exists, and only the s"
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
Three byte-identical hhmm closures in three sibling render functions of one file plus inline hhmmss copies; no canonical HH:MM formatter exists, and only the sparklineSvg copy is a documented toString-serialization exception.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797055050918` · ts `2026-12-12T05:57:30.918Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|hhmm-formatter-x3`
- 观测符号：`hhmm`、`pad2`
- 涉及文件：
- `packages/quay/src/serve/view/serve-live-cell.ts:231`
- `packages/quay/src/serve/view/serve-live-cell.ts:277`
- `packages/quay/src/serve/view/serve-live-cell.ts:386`
- `packages/quay/src/serve/view/serve-render.ts:1281`
- `packages/quay/src/serve/feat/serve-tests.ts:275`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
Add one hhmm (and hhmmss) to serve-live-format.ts and import it in the three render functions; leave the sparkline copy citing pad.ts:10-13.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|hhmm-formatter-x3` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-12T05:57:30.918Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `hhmm-formatter-x3`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797055050918`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/serve/view/serve-live-cell.ts`
- `packages/quay/src/serve/view/serve-live-format.ts`
- `packages/quay/src/serve/view/serve-render.ts`
- `packages/quay/src/serve/feat/serve-tests.ts`
- `packages/quay/src/serve/io/serve-git.ts`
- `packages/quay/test/serve-live-format-hhmm-single-source.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-hhmm-formatter-x3.md`

## Evidence

处置 = **修掉（extract）**，不是「已注意到」。

### 复核：先把历史读全（硬规则 12b）
`grep hhmm .quay/routine-findings.jsonl` 得同一 concept 的 6 条记录：

- 2026-10-03 `pad2-hhmm-dupes`、2026-10-08 `serve-dashboard-time-helpers`、2026-10-23 `hhmm-and-toepochseconds`、2026-12-04 `serve-live-cell-copies`、2026-12-09 `hhmm-clock-formatter-four-copies`：前 5 轮**全部**被 `quality-dedup-rate` 闸拒（reason: `3 routine-filed tasks this window ≥ cap 3`），**零任务立案**；
- 2026-12-12 `hhmm-formatter-x3`（本任务，runId `semantic-dedup-scan-1797055050918`）是**首次 actual filing**。

⇒ 结论：这不是「被忽视 5 次的复发缺陷」，而是「从未被立案过的稳定重复」；本次修复同时覆盖前几轮点名的**所有**载体（硬规则 5b 同族一并收敛），否则下一轮会以新的 pair 再次立案、本任务的 Effect Prediction 即被证伪。

### 收敛（一份实现 + 全部副本）
- **新正本**：`packages/quay/src/serve/view/serve-live-format.ts` 增加 `hhmm(t)` 与 `hhmmss(t)`。`pad2` 仍取自 core 叶 `packages/quay/src/pad.ts`，因此该模块对其它 serve 子包零 import —— 目录无环的前提不变。
- `serve-live-cell.ts`：3 个 render 函数内的 byte-identical `hhmm` 闭包（原 :231 / :277 / :386）删除，改为 import（`pad2` 的直接 import 一并移除）。
- `serve-tests.ts`：3 处 inline HH:MM:SS 拼写（load-curve point title、gantt end label、gantt xTicks）→ `hhmmss(...)`。
- `serve-git.ts`：`isoTime()` 的 `YYYY-MM-DD HH:MM:SS` 中时间半边 → `hhmmss(t * 1000)`（finding 未点名，按 5b 同族一并收敛）。
- ⛔ **保留** `serve-dashboard.ts` 的 `sparklineSvg` 内联副本：其源码经 `Function.prototype.toString()` 序列化进浏览器，必须自包含（`packages/quay/src/pad.ts:10-13`）。守卫测试把它作为**唯一**的具名例外断言，而不是静默放过。

### 处置结论可核（AC2）
守卫测试 `packages/quay/test/serve-live-format-hhmm-single-source.test.mjs`：

1. `hhmm` 声明点恰为 {canonical 叶, sparkline 例外}；
2. `hhmmss` 声明点恰为 {canonical 叶}；
3. 生产面 inline HH:MM / HH:MM:SS 模板体 **0 处**（谓词跑在 `source-text-lib.codeOnlyText` 上，注释里的旧拼写不算命中 —— 硬规则 2）；
4. 行为：零填充、24 小时制、秒位。

说明：第 3 条第一版曾把我自己写在正本里的**注释**当成命中（`serve-live-format.ts` 被判为违规）。修法不是放宽谓词，而是按硬规则 2 把判定移到 code 位置。

### 负控制（判据能取假，硬规则 4 推论三）
临时把 `hhmm` 闭包塞回 `serve-live-cell.ts`、把 inline `hhmmss` 塞回 `serve-tests.ts`：
断言 ①②③ 转红，`pass 2 / fail 3`；`git checkout --` 回退后恢复 `pass 5 / fail 0`。
⇒ 该测试在重复回归时确实会红，不是「与合格同形」的空转判据。

### 实跑
`node --experimental-strip-types --test packages/quay/test/serve-live-format-hhmm-single-source.test.mjs` → `tests 5 · pass 5 · fail 0`。
相关既有测试同跑绿：`directory-cycle` / `gap-dashboard-cards-layout-and-livecard-swimlane` / `gap-dashboard-visual-review-batch-fixes` / `gap-dashboard-fanin-panel-and-timeline-bars` → `tests 43 · pass 43 · fail 0`。

### ADR-007 暗轴
- L_D identity-replication-check: byteIdentical.count=0 pairs=[] pathConstants=0
- L_G archguard-runner: cycles=0 directoryCycleCount=0 evaluated=true (six scopes, exit=0)

## Blocker

**2026-12-12T06:41:23.317Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=spawn-mechanical-fan-in: fresh mechanical fan-in process failed: (node:486034) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///data/home/yale/work/quay-worktrees/gap-meta-computeworkerroundaction/plugin/scripts/worker-driver.ts is not specified and it doesn't parse as CommonJS.
Reparsing as ES module because module syntax was detected. This incurs a performance overhead.
To eliminate this warning, add "type": "module" to /data/home/yale/work/quay-worktrees/gap-meta-computeworkerroundaction/package.json.
(Use `node --trace-warnings ...` to show where the warning was created)

- run_id：wk-prod-anchor
