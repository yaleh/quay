---
id: gap-routine-semantic-dedup-scan-strip-leading-frontmatter-pair
title: "semantic-dedup-scan: Byte-identical helper over a byte-identical
  FRONTMATTER_RE in two packages, and quay-native already imports quay source
  (store.ts imports from quay), so it can"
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
Byte-identical helper over a byte-identical FRONTMATTER_RE in two packages, and quay-native already imports quay source (store.ts imports from quay), so it can share the exported helper.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796740856889` · ts `2026-12-08T14:40:56.889Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`stripLeadingFrontmatter`
- 涉及文件：
- `packages/quay/src/core/frontmatter-store-base.ts:44`
- `packages/quay-native/src/store.ts:639`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-08T14:40:56.889Z

## Disposition

**已修复（extract）——不是「已注意到」。** 两份逐字副本删掉，单一实现留在 Core 的
`packages/quay/src/core/frontmatter-store-base.ts`，quay-native 的 store 改为 import 它：

- `frontmatter-store-base.ts`：`FRONTMATTER_RE` 由私有 `const` 改为 **`export const`**（随附说明：它是
  唯一行首锚定的拆分器；该正则无 `g`/`y` 标志 ⇒ 跨调用共享 `.exec()` 不携带 `lastIndex` 状态，共享安全）。
- `packages/quay-native/src/store.ts`：删掉本地 `const FRONTMATTER_RE = /^---…/` 与私有
  `function stripLeadingFrontmatter`，改为
  `import { FRONTMATTER_RE, stripLeadingFrontmatter } from "../../quay/src/core/frontmatter-store-base.ts"`；
  三处 `FRONTMATTER_RE.exec(...)`（`validateWrittenYaml` / `parse` / 依赖读取）与 `serialize()` 的剥离调用
  全部指向同一份实现，导出面与行为零变化。
- 「可以 import」不是推断而是被棘轮量到的：本仓库第六规则（provider 包只可依赖 ABI 表面 + 合法共享叶
  `kernel/*`、`core/*`，⛔ 不得进 `gate/*`）本轮读数为 `gateLayerChecked=true gateLayerViolations=0`；
  store.ts 此前已用同一相对路径 import 过 `task-parsing.ts` / `store-commit.ts` / `kernel/task-transition.ts`
  / `search-index.ts`，frontmatter 拆分器是同一类叶子。

**这个 concept 此前被检出 7 次、7 次都没变成代码改动**（下面是 `grep` 事实，不是印象）：携带
`stripLeadingFrontmatter` 符号的 finding 在 `.quay/routine-findings.jsonl` 里共 8 条（2026-10-30 → 2026-12-08）；
2026-10-30 / 11-04 / 11-06 / 11-07 / 12-04 / 12-05 六次被 `quality-dedup-rate` 的「3 个/窗口」限流拒掉，
2026-11-02 一次因 `suggestedAction="leave"` 被 action 闸拒掉（「a measurement, not work」），
今天的 `strip-leading-frontmatter-pair` 是它**第一次真正立案**。⇒ 本任务的价值就在把这条链走完：
代码真的改了，而不是又一次「已注意到」。

**⛔ 这不是「所有副本都已修完」的声明。** 同一正则字面量仍逐字存在于本任务 Touches 之外的载体：
`packages/quay-backlog/src/backlog-client.ts:43` 与 `plugin/scripts/task-double-frontmatter-check.ts:32`
（`const FRONTMATTER_RE = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/`，共 2 处非测试副本；另有测试文件自带的
第三处 `packages/quay-native/test/store.test.mjs:54`，是测试夹具不是产品副本）。例程对它们另有独立 finding
（`frontmatter-regex-literal-triplication` 2026-09-29、`frontmatter-regex-replicated` 2026-10-22，均
`real-duplication`），此前同样从未立案。本任务只处置 `strip-leading-frontmatter-pair` 点名的这对文件；
那两处留给它们自己的 finding/任务，⛔ 不在本任务里顺手改（会把 Touches 撑破、并可能与并发兄弟任务撞面）。

证据（本轮实跑，可复现）：

- 副本计数（**代码位置**，用 `plugin/scripts/source-text-lib.ts` 的 `codeOnlyText` 掩掉注释后统计，
  ⛔ 不是裸 grep）：
  `{"base_FRONTMATTER_RE_literals":1,"base_stripLeadingFrontmatter_defs":1,"base_exports_FRONTMATTER_RE":1,"store_FRONTMATTER_RE_literals":0,"store_stripLeadingFrontmatter_defs":0,"store_imports_both":1}`
- 负控制（同一谓词打修复前版本 `git show a56b67bd3^:packages/quay-native/src/store.ts`，证明谓词非恒零）：
  `{"negative_control_prefix_store_FRONTMATTER_RE_literals":1,"negative_control_prefix_store_stripLeadingFrontmatter_defs":1}`
- `node --test packages/quay-native/test/store.test.mjs`：22/22 pass（含 AC4「body 自带 frontmatter 时不产生
  第二个块」——剥离行为在共享实现下不变）
- `node --test packages/quay/test/frontmatter-store-base.test.mjs`：16/16 pass
- `for d in packages/*/; do npx tsc --noEmit -p "$d" || exit 1; done`：4/4 exit 0
- `worker-driver.ts --verify-run`：exitCode 0，classification green，wallMs 27064，mustFix []
- scoped 门 `bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-strip-leading-frontmatter-pair --allow-thin`：
  111 tests, 0 fail（exit 0）
- anti-drift Touches：`ANTI-DRIFT OK — 2 actual file(s), all within declared Touches`（exit 0）
- `task_check`：`ok:true acTotal:2 acChecked:2 dodTotal:2 dodChecked:2`
- Effect Prediction 读数：finding ts（2026-12-08T14:40:56.889Z）之后携带 `stripLeadingFrontmatter` 符号的记录数 = 0
  （对照：同一谓词在 ts 之前读到 7 条 ⇒ 谓词非恒零）。终判要等下一次 dedup 扫描，本读数只是「不早于修复的那一轮」。
- L_D import-graph-check: files=658 edges=1898 valueEdges=1732 typeEdges=166 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0

（L_G / archguard 本轮未评估：本机 PATH 上无 `archguard` 可执行文件，⛔ 不拿 0 冒充「无环」；
ADR-007 的记录由上面那条可复现的 L_D 读数履行。）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `strip-leading-frontmatter-pair`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796740856889`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/core/frontmatter-store-base.ts`
- `packages/quay-native/src/store.ts`
- `tasks/gap-routine-semantic-dedup-scan-strip-leading-frontmatter-pair.md`