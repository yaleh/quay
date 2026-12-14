---
id: gap-routine-semantic-dedup-scan-fmtnum-sentinel-formatter-pair
title: "semantic-dedup-scan: fmtNum and fmt are the same NOT_EVALUATED sentinel
  formatter differing only by a default digit count (a parameter, not a
  behaviour); the psi pair is identical "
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
fmtNum and fmt are the same NOT_EVALUATED sentinel formatter differing only by a default digit count (a parameter, not a behaviour); the psi pair is identical modulo a leading-space fallback literal.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797254740574` · ts `2026-12-14T13:25:40.574Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|fmtnum-sentinel-formatter-pair`
- 观测符号：`fmtNum`、`fmt`
- 涉及文件：
- `plugin/scripts/relaxed-dispatch-ledger.ts:525`
- `plugin/scripts/touches-relax-tighten.ts:150`
- `plugin/scripts/psi-failure-correlation-check.ts:334`
- `plugin/scripts/psi-window-join.ts:183`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
merge the two sentinel formatters; leave the four fmtMs (four incompatible output ladders)

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|fmtnum-sentinel-formatter-pair` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-14T13:25:40.574Z

## Disposition

**结论：修掉 —— finding 列出的两对逐字相同的 format器 各自合并到一个单一归属；四个 `fmtMs` 按 `suggestedAction` 保持不动。**

### 1. NOT_EVALUATED sentinel formatter（finding 的 subject pair：`fmtNum` / `fmt`）

- 原状：`relaxed-dispatch-ledger.ts:525` 的 `fmtNum(v, digits = 1)` 与 `touches-relax-tighten.ts:150` 的
  `fmt(v, digits = 3)` 函数体逐字相同，**唯一差异是默认位数** —— 默认值是参数，不是行为。
- 现在：`plugin/scripts/duration-report.ts:579` 的 `fmtMaybeNum(v, digits)` 是唯一实现，`digits` **必填**，
  两个原调用方各传自己的精度（1 / 3），所以谁的输出都没有变。同一文件里 `relaxed-dispatch-ledger.ts:555`
  的内联 `v === NOT_EVALUATED ? NOT_EVALUATED : v.toFixed(3)`（非函数形态的同一个 format器）也改为调用该归属。
- 未动：四个 `fmtMs`（duration-report / execution-throughput-profile / dispatch-gap-profile /
  suite-evidence-report）是四条互不兼容的输出阶梯，按 `suggestedAction` 保留。

### 2. number-or-"n/a" formatter（同一 finding 的 psi pair）

- 原状：`psi-window-join.ts:183` 的 `"n/a"` 与 `psi-failure-correlation-check.ts:334` 的 `"  n/a"`，
  除 fallback 字面量的前导空格外逐字相同 —— 后者对每个格子做 `.padStart(8)` / `.padStart(14)` 定宽对齐。
- 现在：`plugin/scripts/psi-window-join.ts` 的 `fmtFixed2(n, notAvailable)` 是唯一实现，padding 作为
  **第二个参数**传入；两个调用方输出的字节与合并前完全一致。

### 可核（判据实跑，不是声明）

- 回归钉子：`node --no-warnings --experimental-strip-types --test plugin/test/gap-routine-semantic-dedup-scan-fmtnum-sentinel-formatter-pair.test.mjs`
  → `# pass 8` / `# fail 0`。
- 钉子能取假（两个方向都实跑过）：把任一对任一 retired body 粘回 `plugin/scripts/` ⇒ 对应 AC1 变红，
  失败消息点名「carried elsewhere by: <文件>」。
- 同类别其它适用点（硬规则 5b，`git grep develop` vs 工作树，`plugin/scripts/*.ts`）：
  - sentinel-formatter 类：6 行 → 4 行（1 个归属 + 3 个刻意保留的异阶梯：`defect-latency-pair` 的 null 策略 /
    fixed 1 dp、`fan-in-critical-path` 两处带 `%` 的内联阶梯）
  - number-or-"n/a" 类：2 行 → 0 行（唯一归属把 fallback 变成参数，字面量不再存在）
- 四个 `fmtMs` 的声明数在合并前后都是 4（未被本任务改动）。

## Dark axis (ADR-007)

L_G import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 files=687 edges=2083 gateLayerViolations=0（合并后工作树实跑，`node --experimental-strip-types plugin/scripts/import-graph-check.ts .`，exit 0）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `fmtnum-sentinel-formatter-pair`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797254740574`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/relaxed-dispatch-ledger.ts`
- `plugin/scripts/touches-relax-tighten.ts`
- `plugin/scripts/psi-failure-correlation-check.ts`
- `plugin/scripts/psi-window-join.ts`
- `plugin/scripts/duration-report.ts`
- `plugin/scripts/scan-scope-declarations.json`
- `plugin/test/gap-routine-semantic-dedup-scan-fmtnum-sentinel-formatter-pair.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-fmtnum-sentinel-formatter-pair.md`

## Blocker

**2026-12-14T14:20:56.440Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=validated-candidate-stale: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-routine-semantic-dedup-scan-fmtnum-sentinel-formatter-pair.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: VALIDATED CANDIDATE REFUSED (stale) — base-advanced: recorded e08ce0f558a9564ad886e1e6ab300ac41d4373c8 observed 82432e37e58a98ef92f84bfe5ceedc9e5eac720f. The pre-landing checks verified c0c777ba9da287a9b70e3823de8f98cf0fe7fde3 on base e08ce0f558a9564ad886e1e6ab300ac41d4373c8; develop is now 82432e37e58a98ef92f84bfe5ceedc9e5eac720f. NOT fast-forwarding: the old verification belongs to another tree and must NOT be reused. REBUILD the candidate from the new tip and re-run the pre-landing gates + suite (a fresh fan-in does exactly this).
candidate c0c777ba9da287a9b70e3823de8f98cf0fe7fde3 was verified on base e08ce0f558a9564ad886e1e6ab300ac41d4373c8; develop advanced before the CAS. The candidate is invalidated: rebuild it from the new tip and re-run the pre-landing gates + suite (the next fan-in does this); the previous verification is NOT reusable.
- run_id：wk-prod-anchor
- session_id：9f06996f-c723-401c-857d-06a9160b249f
