---
id: gap-routine-semantic-dedup-scan-nonempty-string-or-null
title: 'semantic-dedup-scan: Three identical `typeof v === "string" && v.trim()
  !== "" ? v : null` bodies; the packages carrier declares LEAF DISCIPLINE
  (imports nothing), so this needs th'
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
Three identical `typeof v === "string" && v.trim() !== "" ? v : null` bodies; the packages carrier declares LEAF DISCIPLINE (imports nothing), so this needs the pinned-mirror treatment, not a one-way import.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797437202012` · ts `2026-12-16T16:06:42.012Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|nonempty-string-or-null`
- 观测符号：`str`、`asNonEmptyString`
- 涉及文件：
- `plugin/scripts/duration-report.ts:244`
- `plugin/scripts/relaxed-dispatch-ledger.ts:105`
- `packages/quay/src/serve/view/serve-binding.ts:77`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|nonempty-string-or-null` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-16T16:06:42.012Z

## Disposition
**修掉（requested action: extract），按 pinned-mirror 处置 —— 不是跨层单边 import。** 复核 finding 属实：三处函数体逐字相同。提交 `9c535ce04`。

- `plugin/scripts`：同一 shipped surface 只能有一份实现 —— `duration-report.ts` 导出 `asNonEmptyString`（原私有 `str`，调用点同改），`relaxed-dispatch-ledger.ts` 的私有 `asNonEmptyString` 删除并改为从 `./duration-report.ts` import。
- `packages/quay/src/serve/view/serve-binding.ts` 声明 LEAF DISCIPLINE（imports nothing），不能 import plugin 侧实现 ⇒ 保留叶副本。两侧写互指的 `⛔ MIRROR:` 注记（改一处必须改两处）。
- 新增钉死镜像的测试 `plugin/test/gap-routine-semantic-dedup-scan-nonempty-string-or-null.test.mjs`：① 同一组夹具上两处实现答案一致（经由各自真实公开面：`duration-report.ts::asNonEmptyString` 与 `resolveServeBinding`）；② 位置扫描 `plugin/scripts/` + `packages/*/src/`，携带该精确函数体的文件恰为这两个镜像家（第三份私有副本判红，已退役的 `relaxed-dispatch-ledger.ts` 再加断言指向共享家）；③ 负控 —— 退役函数体（改参数名/单引号/空白变体）必须被形状谓词命中，仿形（无 trim、`length`、返回 trim 后值、较大函数体内含该表达式）与注释提及必须不命中。
- `plugin/scripts/scan-scope-declarations.json`：把扫描型测试登记进 `plugin/scripts` 声明（`--scan-scope-audit` 否则报 unclassified）。
- 硬规则 5b 清扫：同一三元表达式还内联出现在更大函数体里 —— `packages/quay/src/core/config.ts:142`（`parseReleaseConfig`）、`packages/quay/src/serve/report-routes.ts:130`（`providerIdOf`）、`plugin/scripts/release-model-check.ts:101`（`parseReleaseConfig` twin）、`plugin/scripts/throughput-ab.ts:2683`（`readGoalAcCriterion`）；它们的归一化函数体与本 finding 的 `byte-identical-body` 单位不同（前两者还有独立的 declared twin 对），不在本刀范围，故保留，并在测试注释中记为不命中样本。

## Evidence
- `node --no-warnings --experimental-strip-types --test plugin/test/gap-routine-semantic-dedup-scan-nonempty-string-or-null.test.mjs` ⇒ tests 6 / pass 6（agreement / position / 负控全绿）。
- 回归面：`node --no-warnings --experimental-strip-types --test plugin/test/duration-report.test.mjs plugin/test/touches-relax-ledger.test.mjs plugin/test/touches-relax-auto-tighten.test.mjs plugin/test/touches-relax-live-predicate.test.mjs packages/quay/test/serve-binding.test.mjs` ⇒ tests 49 / pass 49。
- 位置判定（注释已 mask）：`plugin/scripts/relaxed-dispatch-ledger.ts` 不再含该函数体且从 `./duration-report.ts` import `asNonEmptyString`；两个镜像家携带 `⛔ MIRROR:` 互指注记。
- `node --no-warnings --experimental-strip-types plugin/scripts/select-tests-for-touches.ts --scan-scope-audit` ⇒ `OK: every scan-type test is declared or exempt`（declared 49 + exempt 4 = detected 53）。
- 复发面：plugin 侧三处已收敛为一处；packages 叶模块一处并已被镜像测试钉住；`concept_recurs_after_merge` 的终判归下一轮 routine 读数。

## Dark axis (ADR-007)
- 该轴仍暗,理由:纯谓词抽取/镜像收敛，`relaxed-dispatch-ledger.ts` 本就 import `duration-report.ts`（未新增模块边），`serve-binding.ts` 保持零 import 叶纪律，无可支付的 L_D/L_G 新读数。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `nonempty-string-or-null`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797437202012`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/duration-report.ts`
- `plugin/scripts/relaxed-dispatch-ledger.ts`
- `plugin/scripts/scan-scope-declarations.json`
- `plugin/test/gap-routine-semantic-dedup-scan-nonempty-string-or-null.test.mjs`
- `packages/quay/src/serve/view/serve-binding.ts`
- `tasks/gap-routine-semantic-dedup-scan-nonempty-string-or-null.md`
