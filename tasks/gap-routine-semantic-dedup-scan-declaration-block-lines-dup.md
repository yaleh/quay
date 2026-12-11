---
id: gap-routine-semantic-dedup-scan-declaration-block-lines-dup
title: "semantic-dedup-scan: Identical hit-line-plus-contiguous-comment-block
  walk (skip blanks, continue on // * or #, stop on code) one exported and one
  private with no shared edge"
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
Identical hit-line-plus-contiguous-comment-block walk (skip blanks, continue on // * or #, stop on code) one exported and one private with no shared edge

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796952100026` · ts `2026-12-11T01:21:40.026Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|declaration-block-lines-dup`
- 观测符号：`declarationBlockLines`
- 涉及文件：
- `plugin/scripts/concurrency-literal-check.ts:282`
- `plugin/scripts/kernel-sibling-resolution-check.ts:352`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
merge onto a shared line-helpers module

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|declaration-block-lines-dup` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-11T01:21:40.026Z

## Disposition（处置结论：已修掉）

**结论：修掉。** `declarationBlockLines` 现在只存在于 `plugin/scripts/source-text-lib.ts` 一处，三个载体全部
import 它。

### 复核（finding 的报法对不对）

逐字比对两个被点名函数：命中行收集、`if (t === "") continue`（跳过空行）、`/^(\/\/|\*|#)/`（三条注释前缀）、
遇代码行 `break` —— 语义完全一致，差异只有大括号布局与注释。`kind: byte-identical-body` / `verdict:
real-duplication` 属实。

### 硬规则 5b 扫面（finding 只点了 2 个，实为 3 个）

以 `const block: string[] = [srcLines[<idx>]` 为谓词扫 `plugin/scripts/`，找到**第三份**同一 walk，内联在
`plugin/scripts/suite-slot-ssot-check.ts#carriesExceptionMarker` 里（无独立函数名 ⇒ 按名字的 dedup 扫不到它）。
三处一并上收，否则留下的那一份下一轮会被同一探针再次报出。

### 落点与保留边界

- 落点 = `plugin/scripts/source-text-lib.ts`（该模块已声明范围就是「PURE source-text primitives」，且已住着
  position/slice、comment-mask、marker-slice 三个同族）。
- ⛔ **不合并**的是三个 marker 谓词：`carriesFallbackMarker` / `isDefinitionPoint`
  （concurrency-literal-check.ts）与 `carriesExceptionMarker`（suite-slot-ssot-check.ts）。它们共用「往上走到
  命中块」这一步，但查的 token 不同、`isDefinitionPoint` 另外还要判 `process.env.QUAY_MAX_*` 的 READ —— 合并
  会把三个带不同豁免语义的 checker 融成一个（硬规则 3b：读错 token 的判定返回「合格」同形值）。
- 共享实现取 `?? ""` 的那一版（kernel / suite-slot 的拼法），不取裸下标版（concurrency 的拼法）：对每个
  in-range 命中两版完全一致，裸下标在越界时会把 `undefined` 交给 `.includes`/`.test` —— 取防御版是唯一
  **不新增**崩溃的选择。walk-up 同样补 `?? ""`，函数对任意下标全定义。

### 可核证据（三条命令，均可复跑）

- `grep -rn 'function declarationBlockLines' plugin/scripts/*.ts` ⇒ 唯一命中 `plugin/scripts/source-text-lib.ts`（声明 1 处，其余 0 处）。
- `node --no-warnings --experimental-strip-types --test plugin/test/source-text-lib.test.mjs` ⇒ `pass 38 / fail 0`，其中含本轮新增的
  ①行为测试（命中行 + 三形态注释、跳空行、遇代码行终止、越界下标）②**按位置**的回归哨兵（`plugin/scripts` 下任何文件
  再声明 `function declarationBlockLines(` 即红；三个载体必须 import 自 `./source-text-lib.ts`）。
- 三个载体的行为层：`concurrency-literal-check.test.mjs` pass 26 / `kernel-sibling-resolution-check.test.mjs` pass 27 /
  `suite-slot-ssot-check.test.mjs` pass 20，全 fail 0；三个 checker 各自 `--gate --root .` 均为 PASS（0 violations）；三个
  `checker-mutation-cases/*.sh` 均 exit 0（GREEN→INJECT→RED→RESTORE→GREEN 全链）。

### ADR-007 暗轴记录

- L_D: docLines=0, codeLines=181, ratio=0.000 (verdict=PASS, flagged=false) —— `git-lens-instrument.mjs ld` 读
  `git diff --numstat develop...HEAD`（5 文件，纯代码 + 测试，无 d​oc 行；读数可复跑）。
- 结构性 **L_G 本轮不可评估**（不是「0 cycles」）：`git-lens-instrument.mjs lg` 对 `.archguard/query/manifest.json`
  返回 `NOT-EVALUATED(scope-not-evaluated: … has no scope covering packages/quay/src)`，该 scope 缺失 ⇒ 目录级环
  读数取不到（硬规则 3 / 3b：读不到输入不等于读数合格）。本改动只是把三个纯文本 walk 上收，不新增模块间依赖边 ——
  `source-text-lib.ts` 仍是零 import 的叶子。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `declaration-block-lines-dup`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796952100026`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/concurrency-literal-check.ts`
- `plugin/scripts/kernel-sibling-resolution-check.ts`
- `plugin/scripts/suite-slot-ssot-check.ts`
- `plugin/scripts/source-text-lib.ts`
- `plugin/test/source-text-lib.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-declaration-block-lines-dup.md`
